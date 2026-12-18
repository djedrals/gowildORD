const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const core=require('../dist/data-core.js');
const app=fs.readFileSync(path.join(__dirname,'../dist/app.js'),'utf8');
const appDefinitions=app.slice(0,app.indexOf("$('search').oninput="));
const sync=fs.readFileSync(path.join(__dirname,'../dist/data-sync.js'),'utf8');
const empty=()=>({version:1,calendars:[],flightDays:[]});
// Keep the dated flight fixtures in their original planning window.
const fixtureNow=Date.parse('2026-10-13T17:00:00Z');
class PlannerDate extends Date {constructor(...args){super(...(args.length?args:[fixtureNow]));}static now(){return fixtureNow;}}
const stamp=()=>new PlannerDate().toISOString();
const flush=async()=>{for(let i=0;i<8;i++)await new Promise(setImmediate);};
async function setup({retryAt}={}){
 const nodes={},listeners={},calls=[],pending=[],writes=[],storage=new Map();
 function element(id){if(!nodes[id]){let html='';nodes[id]={value:id==='pass'?'annual':'',dataset:{},disabled:false,textContent:'',events:{},classList:{toggle(){}},setAttribute(){},addEventListener(k,f){this.events[k]=f;},closest(){return element('label');},click(){},get innerHTML(){return html;},set innerHTML(v){html=v;writes.push([id,v]);}};}return nodes[id];}
 const calendar={code:'DFW',direction:'out',month:'2026-10',checked:stamp(),fares:[{date:'2026-10-16',priceDisplay:'$198',available:true},{date:'2026-10-17',priceDisplay:'$79',available:true}]};
 const backend={provider:{available:true,message:'Monthly price service ready.',retryAt},job:null,data:{version:1,calendars:[calendar],flightDays:[{code:'DFW',direction:'out',date:'2026-10-16',checked:stamp(),flights:[{flight:'F9111',departure:'07:00',arrival:'09:00',nonstop:true,available:false,priceDisplay:null,regularPriceDisplay:'$79'},{flight:'F9222',departure:'18:00',arrival:'20:00',nonstop:true,available:true,priceDisplay:'$16',regularPriceDisplay:'$79'}]}]}};
 const box={GoWildData:core,initialFrontierData:backend.data,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},document:{getElementById:element,querySelector:()=>element('bar'),createElement:()=>element('anchor'),querySelectorAll:selector=>{if(selector!=='[data-date]')return [];return [...element('calendars').innerHTML.matchAll(/data-date="([^"]+)" data-dir="([^"]+)"/g)].map(m=>{const n=element('day-'+m[2]+'-'+m[1]);n.dataset={date:m[1],dir:m[2]};return n;});}},location:{protocol:'http:'},Date:PlannerDate,Intl,Map,Set,Promise,URL,URLSearchParams,Blob,setTimeout:()=>1,clearTimeout(){},addEventListener:(k,f)=>listeners[k]=f,frontierCalendars:[],frontierFlights:[],scheduleSnapshots:[],EventSource:class{constructor(){box.stream=this;}addEventListener(k,f){this[k]=f;}close(){}},fetch:async(url,options={})=>{
  calls.push([url,options]);
  if(url==='/api/frontier/day')return new Promise(resolve=>pending.push({resolve,body:JSON.parse(options.body)}));
  if(url==='/api/frontier/refresh'){backend.job={id:'monthly',state:'running',message:'Loading price overviews'};return {ok:true,json:async()=>({jobId:'monthly'})};}
  return {ok:true,json:async()=>url==='/api/data'?backend.data:{provider:backend.provider,job:backend.job}};
 }};
 box.window=box;const context=vm.createContext(box);vm.runInContext(sync,context);vm.runInContext(appDefinitions,context);vm.runInContext("months={out:new Date(2026,9,1),back:new Date(2026,9,1)};mode='frontier';render();",context);listeners.DOMContentLoaded();await flush();
 const run=s=>vm.runInContext(s,context);
 const reply=(request,flights=[])=>request.resolve({ok:true,json:async()=>({flightDay:{...request.body,checked:stamp(),flights},cached:false})});
 return {box,nodes,calls,pending,writes,storage,backend,run,reply};
}
test('saved Frontier times appear without exact-day requests on initial load, browsing, or monthly refresh',async()=>{
 const env=await setup();assert.ok(env.calls.every(c=>!c[0].startsWith('/api/schedule')));assert.equal(env.box.remoteScheduleSnapshots,undefined);assert.equal(env.calls.filter(c=>c[0]==='/api/frontier/day').length,0);assert.match(env.nodes.calendars.innerHTML,/7:00 AM/);assert.match(env.nodes.calendars.innerHTML,/6:00 PM/);assert.doesNotMatch(env.nodes.calendars.innerHTML,/\+\d+ more/);assert.match(env.nodes.calendars.innerHTML,/Click for times/);env.run("months.out=new Date(2026,10,1);render();months.out=new Date(2026,9,1);render();");assert.equal(env.pending.length,0);
 await env.nodes['refresh-frontier'].onclick();assert.deepEqual(JSON.parse(env.calls.find(c=>c[0]==='/api/frontier/refresh')[1].body),{code:'DFW',outboundMonth:'2026-10',returnMonth:'2026-10'});assert.equal(env.pending.length,0);
 env.nodes['day-out-2026-10-16'].onclick();assert.equal(env.pending.length,1);assert.match(env.nodes['flight-details-out'].innerHTML,/Checking regular and GoWild fares/);assert.match(env.nodes['flight-details-out'].innerHTML,/7:00 AM/);
 env.reply(env.pending[0],[{flight:'F9111',departure:'07:05',arrival:'09:15',nonstop:true,priceDisplay:null,regularPriceDisplay:'$166.98',available:false},{flight:'F9222',departure:'18:05',arrival:'20:15',nonstop:true,priceDisplay:'$16',regularPriceDisplay:'$79',available:true}]);await flush();
 assert.match(env.nodes['flight-details-out'].innerHTML,/Unavailable/);assert.match(env.nodes['flight-details-out'].innerHTML,/Save \$63 with GoWild/);assert.doesNotMatch(env.nodes.calendars.innerHTML,/\$198/);assert.match(env.nodes.calendars.innerHTML,/GoWild \$16/);assert.doesNotMatch(env.nodes.calendars.innerHTML,/GW unavailable/);assert.match(env.nodes.calendars.innerHTML,/7:05 AM/);assert.match(env.nodes.calendars.innerHTML,/6:05 PM/);
});
test('exact-day requests deduplicate, and an old response cannot overwrite another selected date',async()=>{
 const env=await setup();env.run("out='2026-10-16';render();");const first=env.box.requestFlightDetails('DFW','out','2026-10-16');env.box.requestFlightDetails('DFW','out','2026-10-16');assert.equal(env.pending.length,1);
 env.run("out='2026-10-17';render();");const second=env.box.requestFlightDetails('DFW','out','2026-10-17');assert.equal(env.pending.length,2);const before=env.writes.filter(w=>w[0]==='flight-details-out').length;
 env.reply(env.pending[0]);await first;assert.equal(env.writes.filter(w=>w[0]==='flight-details-out').length,before);
 env.reply(env.pending[1]);await second;assert.match(env.nodes['flight-details-out'].innerHTML,/Frontier returned no nonstop flights/);
});
test('Frontier cooldown preserves saved results and never starts an automatic retry',async()=>{
 const env=await setup();env.nodes['day-out-2026-10-16'].onclick();const request=env.pending[0];request.resolve({ok:false,json:async()=>({error:'Frontier paused this check',retryAt:new Date(Date.now()+600000).toISOString()})});await flush();assert.equal(env.nodes['refresh-frontier'].disabled,true);assert.match(env.nodes['sync-status'].textContent,/Frontier paused this check/);assert.match(env.nodes['flight-details-out'].innerHTML,/Fare check failed/);assert.match(env.nodes['flight-details-out'].innerHTML,/7:00 AM/);await env.box.requestFlightDetails('DFW','out','2026-10-17');assert.equal(env.pending.length,1);assert.ok(env.calls.every(c=>!c[0].startsWith('/api/schedule')));
});
