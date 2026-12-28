import test from 'node:test';
import assert from 'node:assert/strict';
import {parseTrip,daysInMonth,availabilityCheck} from '../frontier-provider.mjs';
const checked='2026-10-14T04:00:00.000Z';
function fixture(){return {stopCount:0,isGoWildFareEnabled:true,goWildFare:15.41,goWildFareKey:'0~GW~X~F9~GW01PRNW~WILD',standardFare:163.98,discountDenFare:162.98,legs:[{carrierCode:'F9',flightNumber:3244,departureStation:'DFW',arrivalStation:'ORD',departureDate:'2026-10-14 21:52:00',arrivalDate:'2026-10-15 00:26:00'}]};}
test('keeps local midnight arrival and compares ordinary cash total with explicit GoWild total',()=>{
 const value=parseTrip(fixture(),'DFW','back','2026-10-14',checked);
 assert.equal(value.flight,'F93244');assert.equal(value.departure,'21:52');assert.equal(value.arrival,'00:26');assert.equal(value.arrivalDay,1);assert.equal(value.priceDisplay,'$15.41');assert.equal(value.regularPriceDisplay,'$163.98');assert.equal(value.available,true);
});
test('does not replace unavailable GoWild fares with ordinary or Discount Den prices',()=>{
 for(const row of [{...fixture(),isGoWildFareEnabled:false},{...fixture(),goWildFareKey:''},{...fixture(),goWildFare:-1}]){
  const value=parseTrip(row,'DFW','back','2026-10-14',checked);assert.equal(value.priceDisplay,null);assert.equal(value.available,false);assert.equal(value.regularPriceDisplay,'$163.98');
 }
});
test('rejects connections, unknown stop counts, other airlines, wrong route, and wrong date',()=>{
 for(const row of [{...fixture(),stopCount:1},{...fixture(),stopCount:null},{...fixture(),legs:[...fixture().legs,...fixture().legs]},{...fixture(),legs:[{...fixture().legs[0],carrierCode:'Y4'}]},{...fixture(),legs:[{...fixture().legs[0],departureStation:'DEN'}]}])assert.equal(parseTrip(row,'DFW','back','2026-10-14',checked),null);
 assert.equal(parseTrip(fixture(),'DFW','back','2026-10-15',checked),null);
});
test('missing regular cash fare stays unknown',()=>assert.equal(parseTrip({...fixture(),standardFare:null},'DFW','back','2026-10-14',checked).regularPriceDisplay,null));
test('month dates respect the user-facing current date and leap years',()=>{
 const dates=daysInMonth('2026-10','2026-10-13');assert.equal(dates.length,19);assert.equal(dates[0],'2026-10-13');assert.equal(dates.at(-1),'2026-10-31');assert.equal(daysInMonth('2028-02','2028-02-01').length,29);assert.deepEqual(daysInMonth('2026-09','2026-10-13'),[]);
});
test('malformed dates produce a validation error before any Frontier request',()=>{
 for(const date of ['2026-13-01','2026-02-30','not-a-date'])assert.throws(()=>daysInMonth('2026-10',date),error=>error.message==='Choose a valid calendar month.'&&!(error instanceof RangeError));
});
test('upstream denial preserves its status and is never automatically retried',async()=>{
 const original=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return new Response('Request denied',{status:406});};
 try{await assert.rejects(availabilityCheck(),error=>error.upstreamStatus===406&&/saved results were kept/.test(error.message));assert.equal(calls,1);}finally{globalThis.fetch=original;}
});
test('captcha and access-denied pages are marked as blocks whatever their status',async()=>{
 const original=globalThis.fetch;
 try{for(const [body,status] of [['<title>Access Denied</title>',200],['<script src="https://geo.captcha-delivery.com/c.js"></script>',200],['<title>Captcha</title>',503]]){
  globalThis.fetch=async()=>new Response(body,{status});await assert.rejects(availabilityCheck(),error=>error.blocked===true);
 }
 globalThis.fetch=async()=>new Response('Server error',{status:500});await assert.rejects(availabilityCheck(),error=>!error.blocked);
 }finally{globalThis.fetch=original;}
});
