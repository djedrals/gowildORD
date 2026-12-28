import {daysInMonth} from './frontier-provider.mjs';
export const CACHE_MS=15*60*1000;
export function isRecent(record,now=Date.now()){
 const checked=Date.parse(record?.checked);
 return Number.isFinite(checked)&&now>=checked&&now-checked<CACHE_MS;
}
export function makeRefreshPlan(request,state,today,now=Date.now()){
 const calendars=[];let reused=0;
 const views=[['out',request.outboundMonth],['back',request.returnMonth]];if(request.first==='back')views.reverse();
 for(const [direction,month] of views){
  const days=daysInMonth(month,today);if(!days.length)continue;
  const existing=state.calendars.find(x=>x.code===request.code&&x.direction===direction&&x.month===month);
  if(isRecent(existing,now))reused++;else calendars.push({code:request.code,direction,month,begin:days[0],end:days.at(-1)});
 }
 return {calendars,flightDays:[],reused};
}
