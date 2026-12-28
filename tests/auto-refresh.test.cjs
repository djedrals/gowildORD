const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const coreSource=fs.readFileSync(path.join(__dirname,'../dist/data-core.js'),'utf8');
const source=fs.readFileSync(path.join(__dirname,'../dist/app.js'),'utf8');
const app=source.slice(0,source.indexOf("$('search').oninput="));
const sync=fs.readFileSync(path.join(__dirname,'../dist/data-sync.js'),'utf8');
const flush=async()=>{for(let i=0;i<10;i++)await new Promise(setImmediate);};

async function setup({fresh=false,retryAt=null,statusJob=null,rejectRefresh=null,calendars,deferStatus=false}={}){
 let now=Date.parse('2026-10-15T17:00:00Z'),timerId=0,jobId=0;
 const timers=new Map(),listeners={},nodes={},calls=[],storage=new Map(),statusWaiters=[];
 class ClockDate extends Date{constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
 const calendar=(direction,checked=new ClockDate(now-60000).toISOString(),code='DFW',month='2026-10')=>({code,direction,month,checked,fares:[{date:month+'-16',priceDisplay:'$79',available:true}]});
 const backend={provider:{available:true,message:'Monthly price service ready.',retryAt},job:statusJob,data:{version:1,calendars:calendars||(fresh?[calendar('out'),calendar('back')]:[]),flightDays:[]},rejectRefresh};
 function element(id){return nodes[id]||(nodes[id]={value:id==='pass'?'annual':'',dataset:{},disabled:false,textContent:'',innerHTML:'',events:{},classList:{toggle(){}},setAttribute(){},addEventListener(name,fn){this.events[name]=fn;},closest(){return element('label');},click(){}});}
 const box={initialFrontierData:backend.data,localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},document:{getElementById:element,querySelector:()=>element('bar'),querySelectorAll:()=>[],createElement:()=>element('anchor')},location:{protocol:'http:'},Date:ClockDate,Intl,Map,Set,Promise,URL,URLSearchParams,Blob,
  setTimeout(fn,delay=0){const id=++timerId;timers.set(id,{fn,at:now+Math.max(0,Number(delay)||0)});return id;},clearTimeout(id){timers.delete(id);},
  addEventListener:(name,fn)=>listeners[name]=fn,frontierCalendars:[],frontierFlights:[],scheduleSnapshots:[],
  EventSource:class{constructor(){box.stream=this;}addEventListener(name,fn){this[name]=fn;}close(){}},
  fetch:async(url,options={})=>{
   calls.push({url,options,at:now});
   if(url==='/api/frontier/day')throw new Error('Automatic refresh must never request exact flight days.');
   if(url==='/api/frontier/refresh'){
    if(backend.rejectRefresh){const failure=backend.rejectRefresh;backend.rejectRefresh=null;return {ok:false,status:failure.status,json:async()=>({error:failure.error,...(failure.retryAt?{retryAt:failure.retryAt}:{})})};}
    backend.job={id:'job-'+(++jobId),state:'running',message:'Loading price overviews',request:JSON.parse(options.body)};
    return {ok:true,status:202,json:async()=>({jobId:backend.job.id})};
   }
   if(url==='/api/status'&&deferStatus)return new Promise(resolve=>statusWaiters.push(()=>resolve({ok:true,status:200,json:async()=>({provider:backend.provider,job:backend.job})})));
   return {ok:true,status:200,json:async()=>url==='/api/data'?backend.data:{provider:backend.provider,job:backend.job}};
  }};
 box.window=box;const context=vm.createContext(box),run=code=>vm.runInContext(code,context);
 vm.runInContext(coreSource,context);vm.runInContext(sync,context);vm.runInContext(app,context);run("months={out:new Date(2026,9,1),back:new Date(2026,9,1)};mode='frontier';render();");listeners.DOMContentLoaded();await flush();
 const advance=async milliseconds=>{const end=now+milliseconds;for(let guard=0;guard<1000;guard++){const pending=[...timers].filter(([,timer])=>timer.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!pending)break;const [id,timer]=pending;timers.delete(id);now=timer.at;timer.fn();await flush();}now=end;await flush();};
 const posts=()=>calls.filter(call=>call.url==='/api/frontier/refresh');
 const payloads=()=>posts().map(call=>JSON.parse(call.options.body));
 const notify=async()=>{box.stream?.status?.();await flush();};
 const complete=async()=>{if(backend.job)backend.job={...backend.job,state:'completed',results:0,reused:2};await notify();};
 const releaseStatus=async()=>{deferStatus=false;for(const resolve of statusWaiters.splice(0))resolve();await flush();};
 return {box,run,nodes,calls,timers,backend,advance,posts,payloads,notify,complete,calendar,releaseStatus,now:()=>now};
}

test('initial view refreshes after status is ready and 350 ms, without exact-day requests',async()=>{
 const env=await setup();await env.advance(349);assert.equal(env.posts().length,0);await env.advance(1);
 assert.deepEqual(env.payloads(),[{code:'DFW',outboundMonth:'2026-10',returnMonth:'2026-10'}]);
 env.run("out='2026-10-16';render();$('pass').value='winter';render();render();");await env.notify();await env.advance(1000);
 assert.equal(env.posts().length,1);assert.equal(env.calls.filter(call=>call.url==='/api/frontier/day').length,0);
});

test('navigation waits for initial service status and starts only the latest view once ready',async()=>{
 const env=await setup({deferStatus:true});await env.advance(500);assert.equal(env.posts().length,0);
 env.run("selected=routes.find(route=>route.code==='DEN');months.back=new Date(2026,10,1);render();");await env.advance(500);assert.equal(env.posts().length,0);
 await env.releaseStatus();assert.deepEqual(env.payloads(),[{code:'DEN',outboundMonth:'2026-10',returnMonth:'2026-11'}]);
});

test('rapid route and month navigation debounces to the latest view only',async()=>{
 const env=await setup({fresh:true});await env.advance(1000);assert.equal(env.posts().length,0);
 env.run("selected=routes.find(route=>route.code==='DEN');months.out=new Date(2026,10,1);render();");await env.advance(100);
 env.run("selected=routes.find(route=>route.code==='LAS');months.out=new Date(2026,11,1);render();");await env.advance(100);
 env.run("selected=routes.find(route=>route.code==='PHX');months.back=new Date(2027,0,1);render();");await env.advance(349);assert.equal(env.posts().length,0);
 await env.advance(1);assert.deepEqual(env.payloads(),[{code:'PHX',outboundMonth:'2026-12',returnMonth:'2027-01'}]);
});

test('both displayed directions must have recent data to skip automatic refresh',async()=>{
 const fresh=await setup({fresh:true});await fresh.advance(1000);assert.equal(fresh.posts().length,0);
 const stale=await setup({calendars:[{code:'DFW',direction:'out',month:'2026-10',checked:'2026-10-15T16:59:00Z',fares:[]},{code:'DFW',direction:'back',month:'2026-10',checked:'2026-10-15T16:45:00Z',fares:[]}]});await stale.advance(350);assert.equal(stale.posts().length,1);
 const missing=await setup({calendars:[{code:'DFW',direction:'out',month:'2026-10',checked:'2026-10-15T16:59:00Z',fares:[]}]});await missing.advance(350);assert.equal(missing.posts().length,1);
 const futureStamp=await setup({calendars:[{code:'DFW',direction:'out',month:'2026-10',checked:'2026-10-15T17:01:00Z',fares:[]},{code:'DFW',direction:'back',month:'2026-10',checked:'2026-10-15T17:01:00Z',fares:[]}]});await futureStamp.advance(350);assert.equal(futureStamp.posts().length,1);
});

test('a view containing only past months does not start an empty refresh job',async()=>{
 const env=await setup();env.run("months={out:new Date(2026,8,1),back:new Date(2026,8,1)};render();");await env.advance(1000);assert.equal(env.posts().length,0);
});

test('an active job for another view does not hold up the open calendar',async()=>{
 const env=await setup();await env.advance(350);assert.equal(env.posts().length,1);
 env.run("selected=routes.find(route=>route.code==='DEN');render();");await env.advance(100);
 env.run("selected=routes.find(route=>route.code==='LAS');months.back=new Date(2026,11,1);render();");await env.advance(350);
 assert.deepEqual(env.payloads(),[{code:'DFW',outboundMonth:'2026-10',returnMonth:'2026-10'},{code:'LAS',outboundMonth:'2026-10',returnMonth:'2026-12'}]);
 await env.notify();await env.advance(1000);assert.equal(env.posts().length,2);
});

test('an active job for the same view is not started again',async()=>{
 const request={code:'DFW',outboundMonth:'2026-10',returnMonth:'2026-10'};
 const env=await setup({statusJob:{id:'other-tab',state:'running',message:'Loading',request}});await env.advance(1000);assert.equal(env.posts().length,0);
});

test('the calendar used last is requested first',async()=>{
 const env=await setup({fresh:true});await env.advance(1000);
 env.run("movePlannerMonth('back',new Date(2026,10,1));");await env.advance(350);
 assert.deepEqual(env.payloads(),[{code:'DFW',outboundMonth:'2026-10',returnMonth:'2026-11',first:'back'}]);
 await env.complete();env.run("movePlannerMonth('out',new Date(2026,10,1));");await env.advance(350);
 assert.equal(env.payloads()[1].first,undefined);
});

test('manual refresh consumes a pending automatic refresh for the same view',async()=>{
 const env=await setup();await env.nodes['refresh-frontier'].onclick();assert.equal(env.posts().length,1);
 await env.advance(1000);assert.equal(env.posts().length,1);
 await env.complete();env.run('render();');await env.advance(1000);assert.equal(env.posts().length,1);
});

test('cooldown and repeated status updates do not automatically retry the same view',async()=>{
 const retryAt='2026-10-15T17:10:00Z',env=await setup({retryAt});await env.advance(1000);assert.equal(env.posts().length,0);
 for(let i=0;i<3;i++){await env.notify();env.run('render();');await env.advance(500);}
 await env.advance(600000);await env.notify();env.run('render();');await env.advance(1000);assert.equal(env.posts().length,0);
});

test('a failed refresh is not retried by same-view renders and a new navigation can recover',async()=>{
 const env=await setup({rejectRefresh:{status:502,error:'Frontier did not allow this search.'}});await env.advance(350);assert.equal(env.posts().length,1);
 for(let i=0;i<3;i++){await env.notify();env.run('render();');await env.advance(500);}assert.equal(env.posts().length,1);
 env.run("selected=routes.find(route=>route.code==='DEN');render();");await env.advance(350);
 assert.equal(env.posts().length,2);assert.equal(env.payloads()[1].code,'DEN');
});

test('409 does not loop or leave the newest queued navigation permanently stuck',async()=>{
 const env=await setup({rejectRefresh:{status:409,error:'A monthly price refresh is already running.'}});await env.advance(350);assert.equal(env.posts().length,1);
 for(let i=0;i<3;i++){await env.notify();env.run('render();');await env.advance(500);}assert.equal(env.posts().length,1);
 env.backend.job={id:'other-job',state:'running',message:'Another monthly overview is loading'};await env.notify();
 env.run("selected=routes.find(route=>route.code==='PHL');months.back=new Date(2026,10,1);render();");await env.advance(400);assert.equal(env.posts().length,1);
 await env.complete();await env.advance(350);assert.equal(env.posts().length,2);assert.deepEqual(env.payloads()[1],{code:'PHL',outboundMonth:'2026-10',returnMonth:'2026-11'});
});
