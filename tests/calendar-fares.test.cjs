const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync(require('node:path').join(__dirname,'../dist/app.js'),'utf8');
const source=code.slice(code.indexOf('function calendarFare('),code.indexOf('function recordedTimes('));
let day=null,calendar={available:true,priceDisplay:'$198'};
const context={selected:{code:'DFW'},importedFlightDay:()=>day,frontierFare:()=>calendar};vm.createContext(context);vm.runInContext(source,context);
test('checked nonstop fares replace overview prices for the same date',()=>{
 const fare=()=>context.calendarFare('back','2026-12-25');
 calendar.priceDisplay='$88';
 assert.equal(fare().display,'$88');
 day={checked:new Date().toISOString(),flights:[{available:false,regularPriceDisplay:'$139.98',priceDisplay:null}]};
 assert.equal(fare().display,'$139.98');assert.equal(fare().status,'Regular');
 day.flights.push({available:true,priceDisplay:'$15.41',regularPriceDisplay:'$79'});
 assert.equal(fare().display,'$15.41');assert.equal(fare().status,'GoWild');
 day.flights=[];assert.equal(fare().display,'');
 day=null;
});
test('missing and zero calendar prices are never invented',()=>{
 for(const value of [null,{available:false,priceDisplay:null},{available:true,priceDisplay:'$0'},{available:true,priceDisplay:'$bad'}]){calendar=value;assert.equal(context.calendarFare('out','2026-10-16').display,'');}
});
