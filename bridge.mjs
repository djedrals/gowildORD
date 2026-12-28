import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {readFile,writeFile,mkdir,rename,copyFile,constants} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
import {fetchCalendarWindow,fetchFlightDay} from './frontier-provider.mjs';
import {makeRefreshPlan,isRecent} from './refresh-plan.mjs';
const root=path.dirname(fileURLToPath(import.meta.url)),dist=path.join(root,'dist');
const core=createRequire(import.meta.url)('./dist/data-core.js');
const codes=new Set(['ATL','BWI','CUN','DFW','DEN','FLL','RSW','IAH','LAS','LAX','MCO','MSY','PHL','PHX','SJU','TPA']);
let port=4180,origin=`http://127.0.0.1:${port}`;
const statePath=path.join(root,'.local-data','frontier-captures.json'),limitsPath=path.join(root,'.local-data','frontier-limits.json');
let state=core.empty(),revision=0,saveQueue=Promise.resolve(),job=null,retryAt=0,frontierQueue=Promise.resolve(),previousSearch=0;
let storageNotice='',canSave=true;
try{state=core.validate(JSON.parse(await readFile(statePath,'utf8')));}catch(error){
 // A missing file is a first run. Anything else must be kept, never overwritten.
 if(error.code!=='ENOENT'){
  const backup=`frontier-captures.damaged-${new Date().toISOString().replace(/[:.]/g,'-')}.json`;
  try{await copyFile(statePath,path.join(root,'.local-data',backup),constants.COPYFILE_EXCL);storageNotice=`Your saved fares file could not be read. A copy was kept as .local-data/${backup}, and new checks are being saved to a fresh file.`;}
  catch{canSave=false;storageNotice='Your saved fares file could not be read or backed up, so it was left unchanged. New checks will be lost when the planner stops.';}
  console.warn(storageNotice);
 }
}
try{const value=JSON.parse(await readFile(limitsPath,'utf8'));retryAt=Date.parse(value.retryAt)||0;}catch{}
const clients=new Set(),dayPending=new Map();
const provider={available:true,message:'Monthly refresh checks the Frontier price overview. Exact regular and GoWild fares are checked only when you select a date.'};
const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(value));};
function push(kind='status'){for(const client of clients)client.write(`event: ${kind}\ndata: ${revision}\n\n`);}
function progress(owner,message){if(job!==owner)return;owner.message=message;push();}
async function persist(incoming,owner=null){
 const clean=core.validate(incoming);
 saveQueue=saveQueue.catch(()=>{}).then(async()=>{const next=core.merge(state,clean);if(canSave){await mkdir(path.dirname(statePath),{recursive:true});await writeFile(statePath+'.tmp',JSON.stringify(next));await rename(statePath+'.tmp',statePath);}state=next;revision++;push('data');});
 await saveQueue;if(owner)owner.results+=clean.calendars.length+clean.flightDays.length;
}
function pausedError(){const error=new Error('Frontier paused this check. Saved results are still shown.');error.status=429;error.retryAt=new Date(retryAt).toISOString();return error;}
async function recordDenial(error){
 if(!error.blocked&&![403,406,429].includes(error.upstreamStatus))return;
 retryAt=Date.now()+10*60*1000;
 await mkdir(path.dirname(limitsPath),{recursive:true});await writeFile(limitsPath,JSON.stringify({retryAt:new Date(retryAt).toISOString()}));push();
}
function checkFrontier(operation,needed=()=>true){
 const run=frontierQueue.catch(()=>{}).then(async()=>{
  if(!needed())return;
  if(retryAt>Date.now())throw pausedError();
  const gap=3000-(Date.now()-previousSearch);if(gap>0)await new Promise(resolve=>setTimeout(resolve,gap));
  if(!needed())return;
  if(retryAt>Date.now())throw pausedError();
  try{return await operation();}catch(error){await recordDenial(error);throw error;}finally{previousSearch=Date.now();}
 });
 frontierQueue=run;return run;
}
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const viewKey=view=>`${view.code}:${view.outboundMonth}:${view.returnMonth}`;
const savedCalendar=item=>state.calendars.find(x=>x.code===item.code&&x.direction===item.direction&&x.month===item.month);
async function runRefresh(owner){
 // A newer view replaces `job`. The replaced run keeps any result already on
 // its way, then stops, so the calendar that is open now goes next.
 const current=()=>job===owner;
 if(!current())return;
 owner.state='running';progress(owner,'Preparing both monthly price calendars…');
 try{
  const plan=makeRefreshPlan(owner.request,state,today());owner.reused=plan.reused;owner.total=plan.calendars.length;
  for(const item of plan.calendars){
   if(!current())break;
   progress(owner,`Loading ${item.direction==='out'?'outbound':'return'} monthly price overview…`);
   await checkFrontier(async()=>{
    const fares=await fetchCalendarWindow(item.code,item.direction,item.begin,item.end);
    // Save before releasing the queue so an overlapping view can reuse it.
    await persist({version:1,calendars:[{code:item.code,direction:item.direction,month:item.month,checked:new Date().toISOString(),source:'https://booking.flyfrontier.com/Flight/Select',fareType:'Overview',searchFareType:'GoWild',nonstopVerified:false,fares}],flightDays:[]},owner);
   },()=>{
    if(!current())return false;
    if(isRecent(savedCalendar(item))){owner.reused++;return false;}
    return true;
   });
  }
  if(!current()){owner.state='superseded';return;}
  owner.state='completed';progress(owner,owner.results?`Monthly price overview updated. Select a date to check exact fares.`:'Recent monthly price overviews are already loaded.');
 }catch(error){owner.state='failed';owner.error=error.message;progress(owner,retryAt>Date.now()?'Frontier paused this check. Saved monthly prices were kept.':error.message);}
 finally{owner.finishedAt=new Date().toISOString();push();}
}
function validateCode(value){if(!codes.has(value))throw new Error('Choose a listed ORD nonstop destination.');}
function validateMonth(value){
 const current=new Date(),start=new Date(Date.UTC(current.getUTCFullYear(),current.getUTCMonth()-1,1)),end=new Date(Date.UTC(current.getUTCFullYear()+1,current.getUTCMonth()+1,1));
 if(typeof value!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))throw new Error('Choose a valid calendar month.');
 const date=new Date(value+'-01T12:00:00Z');if(date<start||date>end)throw new Error('Checks support the current month and the next twelve months.');
}
function validateRequest(data){validateCode(data?.code);validateMonth(data.outboundMonth);validateMonth(data.returnMonth);if(data.first!==undefined&&!['out','back'].includes(data.first))throw new Error('Choose a valid calendar to refresh first.');return {code:data.code,outboundMonth:data.outboundMonth,returnMonth:data.returnMonth,first:data.first||'out'};}
function validateDay(data){
 validateCode(data?.code);
 if(!['out','back'].includes(data.direction)||typeof data.date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(data.date))throw new Error('Choose a valid flight date and direction.');
 const parsed=new Date(data.date+'T12:00:00Z');if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==data.date)throw new Error('Choose a valid flight date.');
 validateMonth(data.date.slice(0,7));if(data.date<today())throw new Error('Choose today or a future flight date.');
 return {code:data.code,direction:data.direction,date:data.date};
}
async function exactDay(request){
 const key=`${request.code}:${request.direction}:${request.date}`;
 const existing=state.flightDays.find(x=>x.code===request.code&&x.direction===request.direction&&x.date===request.date);
 if(isRecent(existing))return {flightDay:existing,cached:true};
 if(dayPending.has(key))return dayPending.get(key);
 const promise=checkFrontier(()=>fetchFlightDay(request.code,request.direction,request.date)).then(async day=>{await persist({version:1,calendars:[],flightDays:[day]});return {flightDay:day,cached:false};}).finally(()=>dayPending.delete(key));
 dayPending.set(key,promise);return promise;
}
async function jsonBody(req){
 if(!req.headers['content-type']?.startsWith('application/json')){const error=new Error('Use a JSON request.');error.status=415;throw error;}
 let bytes=0,chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>10000){const error=new Error('Request is too large.');error.status=413;throw error;}chunks.push(chunk);}
 return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function allowedOrigin(value){return !value||value===origin||value===`http://localhost:${port}`;}
const server=http.createServer(async(req,res)=>{
 try{
  if(![`127.0.0.1:${port}`,`localhost:${port}`].includes(req.headers.host)){send(res,403,{error:'Use the site’s local address.'});return;}
  if(!allowedOrigin(req.headers.origin)){send(res,403,{error:'Origin not allowed.'});return;}
  const url=new URL(req.url,origin);
  if(url.pathname==='/api/data'&&req.method==='GET'){send(res,200,{...state,revision});return;}
  if(url.pathname==='/api/status'&&req.method==='GET'){send(res,200,{provider:{...provider,retryAt:retryAt>Date.now()?new Date(retryAt).toISOString():null},storageNotice,job});return;}
  if(url.pathname==='/api/events'&&req.method==='GET'){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});res.write(`event: status\ndata: ${revision}\n\n`);clients.add(res);req.on('close',()=>clients.delete(res));return;}
  if(url.pathname==='/api/frontier/day'&&req.method==='POST'){
   const request=validateDay(await jsonBody(req));
   const result=await exactDay(request);send(res,200,result);return;
  }
  if(url.pathname==='/api/frontier/refresh'&&req.method==='POST'){
   const request=validateRequest(await jsonBody(req));
   if(job&&['queued','running'].includes(job.state)&&viewKey(job.request)===viewKey(request)){send(res,409,{error:'A monthly price refresh is already running.'});return;}
   if(retryAt>Date.now())throw pausedError();
   job={id:randomUUID(),state:'queued',message:'Preparing monthly price calendars…',results:0,startedAt:new Date().toISOString(),request};
   const owner=job;send(res,202,{jobId:owner.id});push();setImmediate(()=>runRefresh(owner));return;
  }
  if(url.pathname.startsWith('/api/')){send(res,404,{error:'Endpoint not found.'});return;}
  if(req.method!=='GET'){send(res,405,{error:'Method not supported.'});return;}
  const name=url.pathname==='/'?'index.html':decodeURIComponent(url.pathname).slice(1);
  const resolved=path.resolve(dist,name);if(!resolved.startsWith(dist+path.sep)){send(res,403,{error:'Not allowed.'});return;}
  const content=await readFile(resolved);const mime={'.html':'text/html','.js':'text/javascript','.css':'text/css','.md':'text/plain','.zip':'application/zip'}[path.extname(resolved)]||'application/octet-stream';res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(content);
 }catch(error){send(res,error.status||(error.retryAt?429:error.code==='ENOENT'?404:error.upstreamStatus||error.blocked?502:400),{error:error.code==='ENOENT'?'Not found':error.message,...(retryAt>Date.now()?{retryAt:new Date(retryAt).toISOString()}:{} )});}
});
const heartbeat=setInterval(()=>{for(const client of clients)client.write(': connected\n\n');},20000);heartbeat.unref();
server.on('error',error=>{if(error.code==='EADDRINUSE'&&port<4189){port++;origin=`http://127.0.0.1:${port}`;server.listen(port,'127.0.0.1');}else{console.error(error.message);process.exitCode=1;}});
server.on('listening',()=>console.log(`ORD GoWild: ${origin}\nMonthly overview prices; exact fares on date selection.`));
server.listen(port,'127.0.0.1');
process.on('SIGINT',()=>{for(const client of clients)client.end();server.close(()=>process.exit(0));});
