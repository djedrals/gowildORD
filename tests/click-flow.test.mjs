import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,writeFile,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Run the production bridge against local provider doubles. No upstream
// network requests are made, and all captures live in a temporary folder.
test('calendar overviews and selected-day fare checks stay separate', {timeout:60000}, async t=>{
 const source=new URL('../',import.meta.url),directory=await mkdtemp(path.join(tmpdir(),'ord-click-flow-'));
 let child;
 t.after(async()=>{if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}await rm(directory,{recursive:true,force:true});});
 await mkdir(path.join(directory,'dist'));
 await cp(new URL('refresh-plan.mjs',source),path.join(directory,'refresh-plan.mjs'));
 // Alter only startup binding for this fixture: ask the OS for an ephemeral
 // loopback port, then let production host/origin validation use that port.
 const bridge=await readFile(new URL('bridge.mjs',source),'utf8');
 assert.ok(bridge.includes('let port=4180,origin=')&&bridge.includes("server.on('listening'"),'Bridge startup changed; update the test port fixture.');
 const ephemeral=bridge.replace('let port=4180,origin=','let port=0,origin=').replace("server.on('listening'","server.on('listening',()=>{port=server.address().port;origin='http://127.0.0.1:'+port;});\nserver.on('listening'");
 await writeFile(path.join(directory,'bridge.mjs'),ephemeral);
 await cp(new URL('dist/data-core.js',source),path.join(directory,'dist/data-core.js'));
 await writeFile(path.join(directory,'dist/index.html'),'<!doctype html><title>Bridge test</title>');
 const log=path.join(directory,'calls.jsonl');
 const logger=`import {appendFile} from 'node:fs/promises';\nconst call=async(type,args)=>appendFile(${JSON.stringify(log)},JSON.stringify({type,args})+'\\n');\n`;
 await writeFile(path.join(directory,'frontier-provider.mjs'),logger+`
export function daysInMonth(month,today){const dates=[];const d=new Date(month+'-01T12:00:00Z');while(d.toISOString().slice(0,7)===month){const day=d.toISOString().slice(0,10);if(day>=today)dates.push(day);d.setUTCDate(d.getUTCDate()+1);}return dates;}
export async function fetchCalendarWindow(code,direction,begin,end){await call('calendar',{code,direction,begin,end});await new Promise(resolve=>setTimeout(resolve,300));return [{date:begin,priceDisplay:'$79',available:true}];}
export async function fetchFlightDay(code,direction,date){await call('day',{code,direction,date});await new Promise(resolve=>setTimeout(resolve,80));if(code==='DEN'){const error=new Error('Frontier returned HTTP 403. Your saved results were kept.');error.upstreamStatus=403;throw error;}const checked=new Date().toISOString();return {code,direction,date,checked,flights:[{flight:'F91341',departure:'08:30',arrival:'11:17',arrivalDay:0,priceDisplay:'$15.41',regularPriceDisplay:'$163.98',available:true,nonstop:true}]};}
`);
 let output='';
 child=spawn(process.execPath,[path.join(directory,'bridge.mjs')],{cwd:directory,env:{...process.env},stdio:['ignore','pipe','pipe']});
 const base=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Mock bridge did not start.')),5000);child.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/ORD GoWild: (http:\/\/127\.0\.0\.1:\d+)/);if(match){clearTimeout(timer);resolve(match[1]);}});child.stderr.on('data',chunk=>{output+=chunk;});child.once('exit',code=>{clearTimeout(timer);reject(new Error('Mock bridge exited with '+code+': '+output));});});
 const request=(route,options={})=>fetch(base+route,{...options,signal:AbortSignal.timeout(20000)});
 const post=(route,body,headers={})=>request(route,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
 const calls=async()=>{try{return (await readFile(log,'utf8')).trim().split('\n').filter(Boolean).map(JSON.parse);}catch(error){if(error.code==='ENOENT')return [];throw error;}};
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()),month=today.slice(0,7),payload={code:'DFW',outboundMonth:month,returnMonth:month};

 await t.test('invalid or unrelated-origin requests make no provider calls',async()=>{
  assert.equal((await post('/api/frontier/day',{code:'DFW',direction:'out',date:'2026-02-30'})).status,400);
  assert.equal((await post('/api/frontier/refresh',payload,{Origin:'https://unrelated.example'})).status,403);
  assert.deepEqual(await calls(),[]);
 });
 await t.test('monthly refresh checks two overview windows and no exact flight dates',async()=>{
  const start=await post('/api/frontier/refresh',payload);assert.equal(start.status,202);
  assert.equal((await post('/api/frontier/refresh',payload)).status,409);
  const deadline=Date.now()+15000;let status;
  do{await new Promise(resolve=>setTimeout(resolve,30));status=await (await request('/api/status')).json();}while(['queued','running'].includes(status.job.state)&&Date.now()<deadline);
  assert.equal(status.job.state,'completed');assert.equal(status.job.results,2);
  const entries=await calls();assert.equal(entries.filter(x=>x.type==='calendar').length,2);assert.equal(entries.filter(x=>x.type==='day').length,0);
  const saved=await (await request('/api/data')).json();assert.equal(saved.calendars.length,2);assert.equal(saved.flightDays.length,0);
 });
 await t.test('recent overview windows are reused without making new provider requests',async()=>{
  const count=(await calls()).length,response=await post('/api/frontier/refresh',payload);assert.equal(response.status,202);
  const deadline=Date.now()+2000;let status;
  do{await new Promise(resolve=>setTimeout(resolve,20));status=await (await request('/api/status')).json();}while(['queued','running'].includes(status.job.state)&&Date.now()<deadline);
  assert.equal(status.job.state,'completed');assert.equal(status.job.results,0);assert.equal(status.job.reused,2);assert.equal((await calls()).length,count);
 });
 await t.test('switching calendars mid-refresh loads the open view next and drops the rest of the old one',async()=>{
  const count=(await calls()).length,next=new Date(month+'-01T12:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);const nextMonth=next.toISOString().slice(0,7);
  assert.equal((await post('/api/frontier/refresh',{...payload,first:'sideways'})).status,400);
  assert.equal((await post('/api/frontier/refresh',{code:'LAS',outboundMonth:month,returnMonth:month})).status,202);
  const started=Date.now()+10000;while((await calls()).length===count&&Date.now()<started)await new Promise(resolve=>setTimeout(resolve,20));
  const open=await post('/api/frontier/refresh',{code:'LAS',outboundMonth:month,returnMonth:nextMonth,first:'back'});assert.equal(open.status,202);
  const {jobId}=await open.json(),deadline=Date.now()+15000;let status;
  do{await new Promise(resolve=>setTimeout(resolve,30));status=await (await request('/api/status')).json();}while(['queued','running'].includes(status.job.state)&&Date.now()<deadline);
  assert.equal(status.job.id,jobId);assert.equal(status.job.state,'completed');assert.equal(status.job.results,1);assert.equal(status.job.reused,1);
  assert.deepEqual((await calls()).slice(count).map(x=>[x.args.code,x.args.direction,x.args.begin.slice(0,7)]),[['LAS','out',month],['LAS','back',nextMonth]]);
 });
 await t.test('one selected date is deduped and reused; another day is not prefetched',async()=>{
  const selected={code:'DFW',direction:'out',date:today};
  const replies=await Promise.all([post('/api/frontier/day',selected),post('/api/frontier/day',selected)]);
  assert.deepEqual(replies.map(reply=>reply.status),[200,200]);const first=await replies[0].json();assert.equal(first.flightDay.date,today);assert.equal(first.flightDay.flights[0].regularPriceDisplay,'$163.98');
  const again=await (await post('/api/frontier/day',selected)).json();assert.equal(again.cached,true);
  const entries=await calls();assert.deepEqual(entries.filter(x=>x.type==='day').map(x=>x.args),[selected]);
 });
 await t.test('upstream denial pauses new searches and preserves prior checked data',async()=>{
  const denied=await post('/api/frontier/day',{code:'DEN',direction:'out',date:today});assert.equal(denied.status,502);
  const failure=await denied.json();assert.match(failure.error,/403/);assert.ok(Date.parse(failure.retryAt)>Date.now());
  const count=(await calls()).length,paused=await post('/api/frontier/day',{code:'DEN',direction:'out',date:today});assert.equal(paused.status,429);assert.equal((await calls()).length,count);
  const data=await (await request('/api/data')).json();assert.equal(data.calendars.length,4);assert.equal(data.flightDays.length,1);assert.equal(data.flightDays[0].code,'DFW');
  const cached=await (await post('/api/frontier/day',{code:'DFW',direction:'out',date:today})).json();assert.equal(cached.cached,true);assert.equal((await calls()).length,count);
  const status=await (await request('/api/status')).json();assert.ok(Date.parse(status.provider.retryAt)>Date.now());
 });
});
