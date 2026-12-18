const test=require('node:test');
const assert=require('node:assert/strict');
const core=require('../dist/data-core.js');
const stamp='2026-10-13T23:00:00.000Z';
function fixture(){return {version:1,calendars:[{code:'DFW',direction:'out',month:'2026-10',checked:stamp,fares:[{date:'2026-10-14',priceDisplay:'$16',available:true},{date:'2026-10-15',priceDisplay:null,available:false}]}],flightDays:[{code:'DFW',direction:'back',date:'2026-10-14',checked:stamp,flights:[{flight:'F9 3244',departure:'21:52',arrival:'00:26',arrivalDay:1,priceDisplay:'$15.41',regularPriceDisplay:'$163.98',available:true,nonstop:true}]}]};}
test('preserves both price totals, overnight arrival, and explicitly unavailable dates',()=>{
 const clean=core.validate(fixture()),flight=clean.flightDays[0].flights[0];
 assert.equal(flight.flight,'F93244');assert.equal(flight.priceDisplay,'$15.41');assert.equal(flight.regularPriceDisplay,'$163.98');assert.equal(flight.arrivalDay,1);assert.equal(clean.calendars[0].fares[1].available,false);assert.equal(clean.calendars[0].fares[1].priceDisplay,null);
});
test('unknown fields are stripped at every stored level and source is fixed to Frontier',()=>{
 const input=fixture();input.sessionToken='discard';input.flightDays[0].sessionToken='discard';input.flightDays[0].source='https://other.example';input.flightDays[0].flights[0].sessionToken='discard';input.flightDays[0].flights[0].extra='discard';input.calendars[0].extra='discard';input.calendars[0].fares[0].extra='discard';
 const clean=core.validate(input);assert.equal(JSON.stringify(clean).includes('discard'),false);assert.equal(clean.flightDays[0].source,'https://booking.flyfrontier.com/Flight/Select');assert.equal(clean.flightDays[0].flights[0].source,clean.flightDays[0].source);
});
test('older calendar and flight snapshots cannot overwrite newer records',()=>{
 const latest=core.validate(fixture()),older=fixture();older.calendars[0].checked='2026-10-12T23:00:00Z';older.flightDays[0].checked='2026-10-12T23:00:00Z';older.calendars[0].fares[0].priceDisplay='$99';older.flightDays[0].flights[0].regularPriceDisplay='$999';
 const merged=core.merge(latest,core.validate(older));assert.equal(merged.calendars[0].fares[0].priceDisplay,'$16');assert.equal(merged.flightDays[0].flights[0].regularPriceDisplay,'$163.98');
 const newer=fixture();newer.flightDays[0].checked='2026-10-13T23:05:00Z';newer.flightDays[0].flights=[];assert.equal(core.merge(merged,core.validate(newer)).flightDays[0].flights.length,0);
});
test('missing comparison price remains unknown without a fallback',()=>{
 const input=fixture();delete input.flightDays[0].flights[0].regularPriceDisplay;assert.equal(core.validate(input).flightDays[0].flights[0].regularPriceDisplay,null);
});
test('rejects invalid fares, connections, invalid local times, and mismatched calendar dates',()=>{
 let input=fixture();input.flightDays[0].flights[0].regularPriceDisplay='$-1';assert.throws(()=>core.validate(input),/Invalid fare/);
 input=fixture();input.flightDays[0].flights[0].nonstop=false;assert.throws(()=>core.validate(input),/nonstop/);
 input=fixture();input.flightDays[0].flights[0].departure='26:30';assert.throws(()=>core.validate(input),/valid local times/);
 input=fixture();input.calendars[0].fares[0].date='2026-11-14';assert.throws(()=>core.validate(input),/Calendar dates/);
});
