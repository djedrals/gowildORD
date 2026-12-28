'use strict';
window.flightDetailStates=window.flightDetailStates||new Map();
let importedData=GoWildData.empty();
try{if(typeof initialFrontierData!=='undefined')importedData=GoWildData.validate(initialFrontierData);}catch{}
try{importedData=GoWildData.merge(importedData,GoWildData.validate(JSON.parse(localStorage.getItem('ord-gowild-data')||'null')));}catch{}
function importedFlightDay(code,direction,date){return importedData.flightDays.find(x=>x.code===code&&x.direction===direction&&x.date===date);}
function importedCalendar(code,direction,month){return importedData.calendars.find(x=>x.code===code&&x.direction===direction&&x.month===month);}
function dataStatus(message,state='ready'){
 document.getElementById('sync-status').textContent=message;
 document.querySelector('.sync-bar').dataset.state=state;
}
function acceptData(data,renderPage=true){
 const clean=GoWildData.validate(data),next=GoWildData.merge(importedData,clean),changed=JSON.stringify(next)!==JSON.stringify(importedData);
 let persisted=true;try{localStorage.setItem('ord-gowild-data',JSON.stringify(next));}catch{persisted=false;}
 importedData=next;if(changed&&renderPage&&typeof render==='function')render();
 return {data:clean,persisted,changed};
}
window.addEventListener('DOMContentLoaded',()=>{
 const input=document.getElementById('data-file'),button=document.getElementById('refresh-frontier');
 let provider={available:false,message:''},job=null,statusAvailable=false,submitting=false;
 let request=null,requestError='',connectionError='',notice='',syncing=false,pending=false,stream=null;
 let cooldownTimer=null,cooldownDeadline=0;
 let autoTimer=null,pendingView=null,lastViewKey='';
 const exactRequests=new Map();
 const busyStates=new Set(['queued','pending','running','searching','fetching']);
 const completeStates=new Set(['complete','completed','succeeded','success','done']);
 const failedStates=new Set(['failed','error','cancelled']);
 const viewKey=view=>`${view.code}:${view.outboundMonth}:${view.returnMonth}`;
 const currentView=()=>({code:selected.code,outboundMonth:iso(months.out).slice(0,7),returnMonth:iso(months.back).slice(0,7)});
 // A running check for another view must not hold up the calendar that is open.
 const blocksView=view=>busyStates.has(job?.state)&&(!job.request||viewKey(job.request)===viewKey(view));
 function recentCalendar(direction,month,code){
  if(month<todayString.slice(0,7))return true;
  const checked=Date.parse(importedCalendar(code,direction,month)?.checked),age=Date.now()-checked;
  return Number.isFinite(age)&&age>=0&&age<15*60*1000;
 }
 window.ensureMonthlyPrices=function(code,outboundMonth,returnMonth){
  const view={code,outboundMonth,returnMonth},key=viewKey(view);
  if(key===lastViewKey)return;
  lastViewKey=key;pendingView=view;requestError='';notice='';
  if(autoTimer!==null)clearTimeout(autoTimer);
  if(!['http:','https:'].includes(location.protocol)){pendingView=null;return;}
  autoTimer=setTimeout(()=>{autoTimer=null;maybeAutoRefresh();paintStatus();},350);
  if(statusAvailable)paintStatus();
 };
 function maybeAutoRefresh(){
  if(!pendingView||autoTimer!==null||submitting||request?.awaitingStatus||!statusAvailable||connectionError)return;
  if(Date.parse(provider.retryAt||'')>Date.now()||provider.available!==true){pendingView=null;return;}
  if(blocksView(pendingView))return;
  if(pendingView.waitForChange&&(job?.id||'')===pendingView.waitAfterJobId)return;
  const view=pendingView;pendingView=null;
  if(viewKey(view)!==viewKey(currentView()))return;
  if(recentCalendar('out',view.outboundMonth,view.code)&&recentCalendar('back',view.returnMonth,view.code)){
   notice=view.outboundMonth<todayString.slice(0,7)&&view.returnMonth<todayString.slice(0,7)?'Past calendar months are not refreshed.':'Recent monthly prices are already loaded for this route and these months.';return;
  }
  startMonthlyRefresh(view,true);
 }
 const rowKey=(row,type)=>`${type}:${row.code}:${row.direction}:${type==='calendars'?row.month:row.date}`;
 function dataSummary(){
  const latest=[...importedData.calendars,...importedData.flightDays].sort((a,b)=>Date.parse(b.checked)-Date.parse(a.checked))[0];
  document.getElementById('sync-data-count').textContent=`Saved data: ${importedData.calendars.length} monthly calendars · ${importedData.flightDays.length} flight dates${latest?' · latest check '+new Date(latest.checked).toLocaleString():''}.`;
 }
 function hasNewRequestedData(data){
  if(!request)return false;
  for(const type of ['calendars'])for(const row of data[type]){
   const month=type==='calendars'?row.month:row.date.slice(0,7);
   const previous=request.before.get(rowKey(row,type)),entries=type==='calendars'?row.fares:row.flights;
   if(entries.length&&row.code===request.code&&month===request.months[row.direction]&&Date.parse(row.checked)>=request.startedAt-30000&&(!previous||Date.parse(row.checked)>Date.parse(previous)))return true;
  }
  return false;
 }
 function hasRequestedData(data){
  if(!request)return false;
  return ['calendars'].some(type=>data[type].some(row=>row.code===request.code&&(type==='calendars'?row.month:row.date.slice(0,7))===request.months[row.direction]));
 }
 function watchCooldown(deadline){
  if(deadline===cooldownDeadline)return;
  if(cooldownTimer!==null)clearTimeout(cooldownTimer);
  cooldownTimer=null;cooldownDeadline=deadline;
  if(deadline>Date.now())cooldownTimer=setTimeout(()=>{cooldownTimer=null;cooldownDeadline=0;sync();},Math.min(deadline-Date.now()+100,2147483647));
 }
 function paintStatus(){
  const retryAt=typeof provider.retryAt==='string'?Date.parse(provider.retryAt):NaN,paused=Number.isFinite(retryAt)&&retryAt>Date.now();
  watchCooldown(paused?retryAt:0);
  const busy=submitting||request?.awaitingStatus||busyStates.has(job?.state);
  button.disabled=paused||busy||!statusAvailable||provider.available!==true;
  button.textContent=busy?'Refreshing prices…':'Refresh monthly prices';
  button.setAttribute('aria-busy',String(busy));
  document.getElementById('sync-provider-status').textContent=provider.message||'';
  dataSummary();
  if(paused){pendingView=null;if(autoTimer!==null){clearTimeout(autoTimer);autoTimer=null;}const localTime=new Date(retryAt).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago',timeZoneName:'short'});dataStatus(`Frontier paused this check. Try again after ${localTime}; saved results are still shown.`,'error');return;}
  if(requestError){dataStatus(`Refresh failed: ${requestError} Saved snapshots are still shown.`,'error');return;}
  if(connectionError){dataStatus(`${connectionError} Saved snapshots are still shown.`,'offline');return;}
  if(submitting||request?.awaitingStatus){dataStatus('Loading Frontier monthly price overviews…','loading');return;}
  if(pendingView){dataStatus(busyStates.has(job?.state)?'Your open calendar will refresh next.':'Monthly prices will refresh automatically for your selected route and months.','loading');return;}
  if(busyStates.has(job?.state)){dataStatus(job.message||'Loading Frontier monthly price overviews…','loading');return;}
  if(notice){dataStatus(notice);return;}
  if(failedStates.has(job?.state)){dataStatus(`Refresh failed: ${job.error||job.message||'Frontier did not return verified data.'} Saved snapshots are still shown.`,'error');return;}
  if(request&&job?.id===request.jobId&&completeStates.has(job.state)){
   if(request.cachedData&&Number(job.results)===0&&Number(job.reused)>0){dataStatus('Recent monthly price overviews are already loaded. Checked data is reused for 15 minutes.');return;}
   dataStatus(request.newData?'Monthly price overviews updated. Click a date for exact nonstop regular and GoWild fares.':'Frontier check finished without new checked data. Saved snapshots are still shown.',request.newData?'ready':'error');return;
  }
  if(!statusAvailable){dataStatus('Data service is unavailable. Saved snapshots are still shown.','offline');return;}
  if(provider.available!==true){dataStatus('Frontier refresh is currently unavailable. Saved snapshots are still shown.','offline');return;}
  dataStatus('Refresh monthly price overviews, or select a date to check exact nonstop fares.');
 }
 async function jsonRequest(url,options={}){
  const res=await fetch(url,{cache:'no-store',...options});
  let value;try{value=await res.json();}catch{throw new Error('The data service returned an unreadable response.');}
  if(!res.ok){const error=new Error(value.error||'The data service did not respond.');error.retryAt=value.retryAt;error.status=res.status;throw error;}
  return value;
 }
 async function sync(){
  if(syncing){pending=true;return;}syncing=true;
  try{
   const results=await Promise.allSettled([jsonRequest('/api/status'),jsonRequest('/api/data')]);
   const statusResult=results[0],dataResult=results[1];
   if(statusResult.status==='fulfilled'){
    const status=statusResult.value;
    if(!status.provider||typeof status.provider.available!=='boolean')throw new Error('The data service did not provide a refresh status.');
    provider=status.provider;job=status.job||null;statusAvailable=true;
    const storage=document.getElementById('sync-storage-notice'),storageNotice=status.storageNotice||'';if(storage.textContent!==storageNotice)storage.textContent=storageNotice;
    // Another tab may already have replaced this job with a newer one.
    if(request?.jobId&&job&&(request.jobId===job.id||Date.parse(job.startedAt)>request.startedAt))request.awaitingStatus=false;
   }else statusAvailable=false;
   if(dataResult.status==='fulfilled'){
    const accepted=acceptData(dataResult.value,false);
    if(accepted.changed){if(exactRequests.size&&typeof renderCalendarViews==='function')renderCalendarViews();else if(typeof render==='function')render();}
    if(hasNewRequestedData(accepted.data))request.newData=true;
    if(request)request.cachedData=hasRequestedData(accepted.data);
   }
   connectionError=statusResult.status==='rejected'?'The data service is offline.':dataResult.status==='rejected'?'The latest data could not be loaded.':'';
  }catch(error){statusAvailable=false;connectionError=error.message;}
  finally{syncing=false;maybeAutoRefresh();paintStatus();if(pending){pending=false;sync();}}
 }
 function isCurrentDay(code,dir,date){return selected.code===code&&(dir==='out'?out:back)===date;}
 function paintDay(code,dir,date){if(isCurrentDay(code,dir,date)&&typeof flightTimes==='function')flightTimes(dir);}
 window.requestFlightDetails=function(code,direction,date){
  const key=`${code}:${direction}:${date}`;
  if(exactRequests.has(key)){paintDay(code,direction,date);return exactRequests.get(key);}
  const pause=Date.parse(provider.retryAt||'');
  if(pause>Date.now()){
   const localTime=new Date(pause).toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit',timeZone:'America/Chicago',timeZoneName:'short'});
   window.flightDetailStates.set(key,{state:'error',message:`Frontier paused fare checks. Try again after ${localTime}; saved fares and schedule times are still shown.`});paintDay(code,direction,date);return Promise.resolve();
  }
  window.flightDetailStates.set(key,{state:'loading'});paintDay(code,direction,date);
  const task=(async()=>{
   try{
    if(!['http:','https:'].includes(location.protocol))throw new Error('Open the running planner to check exact fares.');
    const response=await jsonRequest('/api/frontier/day',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,direction,date})});
    const clean=GoWildData.validate({version:1,calendars:[],flightDays:[response.flightDay]}),day=clean.flightDays[0];
    if(day.code!==code||day.direction!==direction||day.date!==date)throw new Error('Frontier returned a different route or date. Saved fares were kept.');
    acceptData(clean,false);window.flightDetailStates.set(key,{state:'ready',cached:response.cached===true});
   }catch(error){
    if(typeof error.retryAt==='string'&&Date.parse(error.retryAt)>Date.now()){provider={...provider,available:false,retryAt:error.retryAt};paintStatus();}
    window.flightDetailStates.set(key,{state:'error',message:`Fare check failed: ${error.message} Saved fares and schedule times are still shown.`});
   }finally{exactRequests.delete(key);if(selected.code===code&&typeof renderCalendarViews==='function')renderCalendarViews();paintDay(code,direction,date);dataSummary();}
  })();
  exactRequests.set(key,task);return task;
 };
 input.addEventListener('change',async()=>{
  try{
   const file=input.files[0];if(!file)return;
   if(file.size>2000000)throw new Error('Choose a JSON data file under 2 MB.');
   const result=acceptData(JSON.parse(await file.text()));
   notice=`Imported saved data.${result.persisted?'':' Browser storage is unavailable; this data will remain for this session.'}`;
   requestError='';dataSummary();dataStatus(notice);
  }catch(error){dataStatus('Import failed: '+error.message,'error');}
  finally{input.value='';}
 });
 input.closest('label').addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();input.click();}});
 document.getElementById('export-data').onclick=()=>{
  const blob=new Blob([JSON.stringify(importedData,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
  a.href=url;a.download='frontier-gowild-data.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 };
 async function startMonthlyRefresh(view,automatic=false){
  submitting=true;requestError='';notice='';
  const {code,outboundMonth,returnMonth}=view;
  const before=new Map();for(const type of ['calendars','flightDays'])for(const row of importedData[type])before.set(rowKey(row,type),row.checked);
  request={code,months:{out:outboundMonth,back:returnMonth},before,startedAt:Date.now(),newData:false,cachedData:false,jobId:null,awaitingStatus:true};
  // Outbound loads first unless the return calendar was the last one used.
  const payload={code,outboundMonth,returnMonth,...(activeCalendar==='back'?{first:'back'}:{})};
  paintStatus();
  try{
   const result=await jsonRequest('/api/frontier/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
   if(typeof result.jobId!=='string'||!result.jobId)throw new Error('The data service did not start a refresh.');
   request.jobId=result.jobId;
  }catch(error){
   request.awaitingStatus=false;
   if(typeof error.retryAt==='string'&&Date.parse(error.retryAt)>Date.now()){
    provider={...provider,retryAt:error.retryAt};pendingView=null;
   }
   if(automatic&&error.status===409){
    if(!pendingView&&viewKey(view)===viewKey(currentView()))pendingView={...view,waitForChange:true,waitAfterJobId:job?.id||''};
   }else requestError=error.message;
  }
  finally{submitting=false;await sync();paintStatus();}
 }
 button.onclick=async()=>{
  if(button.disabled)return;
  if(autoTimer!==null){clearTimeout(autoTimer);autoTimer=null;}
  pendingView=null;
  await startMonthlyRefresh(currentView());
 };
 window.ensureMonthlyPrices(selected.code,iso(months.out).slice(0,7),iso(months.back).slice(0,7));
 dataSummary();
 if(!['http:','https:'].includes(location.protocol)){
  connectionError='Open the running planner to use Frontier refresh.';paintStatus();return;
 }
 sync().then(()=>{
  if(!statusAvailable)return;
  stream=new EventSource('/api/events');
  stream.onmessage=sync;
  stream.addEventListener('status',sync);
  stream.addEventListener('data',sync);
  stream.onopen=()=>{connectionError='';sync();};
  stream.onerror=()=>{connectionError='Live updates are interrupted; reconnecting automatically.';paintStatus();};
 });
 window.addEventListener('pagehide',()=>{stream?.close();if(cooldownTimer!==null)clearTimeout(cooldownTimer);if(autoTimer!==null)clearTimeout(autoTimer);pendingView=null;});
});
