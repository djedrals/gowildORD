import test from 'node:test';
import assert from 'node:assert/strict';
import {makeRefreshPlan,isRecent,CACHE_MS} from '../refresh-plan.mjs';
const now=Date.parse('2026-10-14T04:15:00Z');
const request={code:'DFW',outboundMonth:'2026-10',returnMonth:'2026-11',outboundDate:'2026-10-21',returnDate:'2026-11-04'};
test('monthly refresh only loads both generic calendars and never scans flight days',()=>{
 const plan=makeRefreshPlan(request,{calendars:[],flightDays:[]},'2026-10-13',now);
 assert.deepEqual(plan.calendars.map(x=>[x.direction,x.month]),[['out','2026-10'],['back','2026-11']]);
 assert.deepEqual(plan.flightDays,[]);assert.equal(plan.calendars[0].begin,'2026-10-13');assert.equal(plan.calendars[0].end,'2026-10-31');
});
test('reuses recent calendar prices without querying any exact dates',()=>{
 const checked=new Date(now-60000).toISOString();
 const state={calendars:[{code:'DFW',direction:'out',month:'2026-10',checked}],flightDays:[]};
 const plan=makeRefreshPlan(request,state,'2026-10-13',now);
 assert.equal(plan.reused,1);assert.equal(plan.calendars.length,1);assert.equal(plan.calendars[0].direction,'back');assert.deepEqual(plan.flightDays,[]);
});
test('exact-day cache excludes stale and future timestamps and accepts checked empty dates',()=>{
 assert.equal(isRecent({checked:new Date(now-1000).toISOString(),flights:[]},now),true);
 assert.equal(isRecent({checked:new Date(now-CACHE_MS).toISOString()},now),false);
 assert.equal(isRecent({checked:new Date(now+1000).toISOString()},now),false);
 assert.equal(isRecent({checked:'bad'},now),false);
});
test('the calendar in use is planned first',()=>{
 const plan=makeRefreshPlan({...request,first:'back'},{calendars:[],flightDays:[]},'2026-10-13',now);
 assert.deepEqual(plan.calendars.map(x=>x.direction),['back','out']);
});
