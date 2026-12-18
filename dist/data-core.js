(function(root){
'use strict';
const codes=new Set(['ATL','BWI','CUN','DFW','DEN','FLL','RSW','IAH','LAS','LAX','MCO','MSY','PHL','PHX','SJU','TPA']);
const source='https://booking.flyfrontier.com/Flight/Select';
function fail(message){throw new Error(message);}
function dateOK(s){return typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;}
function timeOK(s){return typeof s==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s);}
function route(r){if(!r||!codes.has(r.code)||!['out','back'].includes(r.direction))fail('Unsupported ORD nonstop route.');}
function checked(s){if(typeof s!=='string'||!Number.isFinite(Date.parse(s))||Date.parse(s)>Date.now()+300000)fail('Invalid capture timestamp.');return new Date(s).toISOString();}
function price(s){if(s===null||s===undefined)return null;if(typeof s!=='string'||!/^\$\d{1,5}(\.\d{1,2})?$/.test(s))fail('Invalid fare.');return s;}
function validate(input){
 if(!input||input.version!==1||!Array.isArray(input.calendars)||!Array.isArray(input.flightDays))fail('Choose a Frontier Capture data file.');
 if(input.calendars.length>500||input.flightDays.length>5000)fail('Capture is too large.');
 const calendars=input.calendars.map(r=>{route(r);if(typeof r.month!=='string'||!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)||!Array.isArray(r.fares)||r.fares.length>31)fail('Invalid monthly calendar.');const seen=new Set();const fares=r.fares.map(f=>{if(!dateOK(f.date)||!f.date.startsWith(r.month+'-')||seen.has(f.date))fail('Calendar dates do not match the month.');seen.add(f.date);return {date:f.date,priceDisplay:price(f.priceDisplay),available:f.available!==false};});return {code:r.code,direction:r.direction,month:r.month,checked:checked(r.checked),source,fareType:'Overview',searchFareType:'GoWild',nonstopVerified:false,fares};});
 const flightDays=input.flightDays.map(r=>{route(r);if(!dateOK(r.date)||!Array.isArray(r.flights)||r.flights.length>50)fail('Invalid flight date.');const stamp=checked(r.checked);const flights=r.flights.map(f=>{if(f.nonstop!==true||!timeOK(f.departure)||!timeOK(f.arrival)||![0,1,2].includes(f.arrivalDay||0))fail('Capture must contain nonstop flights with valid local times.');const flight=String(f.flight||'').replace(/\s/g,'');if(flight&&!/^F9\d{1,5}$/.test(flight))fail('Invalid Frontier flight number.');return {code:r.code,direction:r.direction,date:r.date,flight,departure:f.departure,arrival:f.arrival,arrivalDay:f.arrivalDay||0,priceDisplay:price(f.priceDisplay),regularPriceDisplay:price(f.regularPriceDisplay),available:f.available!==false,nonstop:true,checked:stamp,source};});return {code:r.code,direction:r.direction,date:r.date,checked:stamp,source,flights};});
 return {version:1,calendars,flightDays};
}
function merge(base,next){const combined={version:1,calendars:[...base.calendars],flightDays:[...base.flightDays]};for(const type of ['calendars','flightDays'])for(const row of next[type]){const field=type==='calendars'?'month':'date';const i=combined[type].findIndex(x=>x.code===row.code&&x.direction===row.direction&&x[field]===row[field]);if(i<0)combined[type].push(row);else if(Date.parse(row.checked)>=Date.parse(combined[type][i].checked))combined[type][i]=row;}return combined;}
const api={validate,merge,empty:()=>({version:1,calendars:[],flightDays:[]})};root.GoWildData=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
