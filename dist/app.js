'use strict';
const routes=[
 ['ATL','Atlanta','Georgia','domestic'],['BWI','Baltimore','Maryland','domestic'],['CUN','Cancún','Mexico','international'],['DFW','Dallas–Fort Worth','Texas','domestic'],['DEN','Denver','Colorado','domestic'],['FLL','Fort Lauderdale','Florida','domestic'],['RSW','Fort Myers','Florida','domestic'],['IAH','Houston','Texas','domestic'],['LAS','Las Vegas','Nevada','domestic'],['LAX','Los Angeles','California','domestic'],['MCO','Orlando','Florida','domestic'],['MSY','New Orleans','Louisiana · starts Feb 4, 2027','domestic'],['PHL','Philadelphia','Pennsylvania','domestic'],['PHX','Phoenix','Arizona','domestic'],['SJU','San Juan','Puerto Rico · seasonal','domestic'],['TPA','Tampa','Florida','domestic']
].map(([code,name,region,type])=>({code,name,region,type}));
const blackouts={'2026-10':[8,9,11,12],'2026-11':[24,25,28,29,30],'2026-12':[19,20,21,22,23,24,26,27,28,29,30,31],'2027-01':[1,2,3,14,15,18],'2027-02':[11,12,15],'2027-03':[12,13,14,19,20,21,26,27,28,29],'2027-04':[2,3,4]};
const $=id=>document.getElementById(id);
const iso=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parse=s=>new Date(`${s}T12:00:00`);
const todayString=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const today=parse(todayString);
let selected=routes.find(r=>r.code==='DFW'),filter='all',mode='plan',out=null,back=null,activeCalendar='out';
let months={out:new Date(today.getFullYear(),today.getMonth(),1),back:new Date(today.getFullYear(),today.getMonth(),1)};
let records=[];try{records=JSON.parse(localStorage.getItem('ord-gowild-checks')||'[]');if(!Array.isArray(records))records=[];records=records.filter(r=>r&&routes.some(x=>x.code===r.code)&&['out','back'].includes(r.direction)&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)&&['available','unavailable'].includes(r.status)&&Number.isFinite(Date.parse(r.checked)));}catch{}
function persist(){try{localStorage.setItem('ord-gowild-checks',JSON.stringify(records));return true;}catch{$('check-feedback').textContent='Browser storage is unavailable. This check will stay only until you close the page.';return false;}}
function rule(date){const key=date.slice(0,7);if(!(key in blackouts))return 'unknown';const p=$('pass').value;const start=p==='annual'?'2026-05-01':'2026-08-04',end=p==='annual'?'2027-04-30':'2027-02-28';if(date<start||date>end)return 'outside';return blackouts[key].includes(Number(date.slice(-2)))?'blackout':'eligible';}
function ruleLabel(date){return {unknown:'Rules not published here',outside:'Outside selected pass period',blackout:'Listed blackout date',eligible:'No listed blackout; seats unverified'}[rule(date)];}
function windowDate(date){const d=parse(date);d.setDate(d.getDate()-(selected.type==='international'?10:1));return iso(d);}
function pretty(date){return parse(date).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});}
function getRecord(dir,date){return records.find(r=>r.code===selected.code&&r.direction===dir&&r.date===date);}
const airportZones={ORD:'America/Chicago',ATL:'America/New_York',BWI:'America/New_York',CUN:'America/Cancun',DFW:'America/Chicago',DEN:'America/Denver',FLL:'America/New_York',RSW:'America/New_York',IAH:'America/Chicago',LAS:'America/Los_Angeles',LAX:'America/Los_Angeles',MCO:'America/New_York',MSY:'America/Chicago',PHL:'America/New_York',PHX:'America/Phoenix',SJU:'America/Puerto_Rico',TPA:'America/New_York'};
function zoneLabel(code,date){return new Intl.DateTimeFormat('en-US',{timeZone:airportZones[code],timeZoneName:'short'}).formatToParts(new Date(date+'T12:00:00Z')).find(x=>x.type==='timeZoneName').value;}
function clock(time){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(time||''))return 'Not recorded';const [h,m]=time.split(':').map(Number);return `${h%12||12}:${String(m).padStart(2,'0')} ${h<12?'AM':'PM'}`;}
function escapeText(value){return String(value||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
function snapshot(dir){return scheduleSnapshots.find(x=>x.code===selected.code&&x.direction===dir);}
function calendarFlightsOn(dir,date){
 const live=importedFlightDay(selected.code,dir,date);if(live)return live.flights;
 return frontierFlights.filter(x=>x.code===selected.code&&x.direction===dir&&x.date===date);
}
function flightsOn(dir,date){
 const live=importedFlightDay(selected.code,dir,date);if(live)return live.flights;
 const official=frontierFlights.filter(x=>x.code===selected.code&&x.direction===dir&&x.date===date);
 return official.length?official:(snapshot(dir)?.entries||[]).filter(x=>x.date===date);
}
function frontierMonth(dir,month){return importedCalendar(selected.code,dir,month)||frontierCalendars.find(x=>x.code===selected.code&&x.direction===dir&&x.month===month);}
function frontierFare(dir,date){return frontierMonth(dir,date.slice(0,7))?.fares.find(f=>f.date===date);}
function calendarFare(dir,date){
 const day=importedFlightDay(selected.code,dir,date);
 if(day){
  let best=null;
  for(const flight of day.flights){
   for(const [status,value] of [['GoWild',flight.available!==false && flight.priceDisplay],['Regular',flight.regularPriceDisplay]]){
    if(!/^\$\d+(?:\.\d{1,2})?$/.test(value))continue;
    const cents=Math.round(Number(value.slice(1))*100);
    if(cents>0&&(!best||cents<best.cents||(cents===best.cents&&status==='GoWild')))best={cents,status};
   }
  }
  if(!best)return {display:'',status:'',label:day.flights.length?'Nonstop fare not recorded':'No nonstop flights found'};
  const display='$'+(best.cents/100).toFixed(best.cents%100?2:0);
  return {display,status:best.status,label:`Lowest checked nonstop fare: ${best.status} ${display}. Checked ${new Date(day.checked).toLocaleString()}.`};
 }
 const fare=frontierFare(dir,date),valid=typeof fare?.priceDisplay==='string'&&/^\$\d+(?:\.\d{1,2})?$/.test(fare.priceDisplay)&&Number(fare.priceDisplay.slice(1))>0;
 if(fare?.available&&valid)return {label:'Frontier calendar overview minimum '+fare.priceDisplay+'; regular or connecting fares may be included. Exact nonstop GoWild availability is checked in flight details.',display:fare.priceDisplay,status:'Overview'};
 return {label:fare?'No price in the Frontier calendar overview; click this date to check exact nonstop fares.':'No Frontier calendar overview loaded; click this date to check exact nonstop fares.',display:'',status:''};
}
function recordedTimes(rec){if(!rec||(!rec.departure&&!rec.arrival&&!rec.flight))return '';const from=rec.direction==='out'?'ORD':rec.code,to=rec.direction==='out'?rec.code:'ORD',arrivalDate=parse(rec.date);arrivalDate.setDate(arrivalDate.getDate()+Number(rec.arrivalDay||0));return `<div class="saved-times"><b>${escapeText(rec.flight)||'Your flight'}</b><br>Departs ${clock(rec.departure)} ${zoneLabel(from,rec.date)} · ${from}<br>Arrives ${clock(rec.arrival)} ${zoneLabel(to,iso(arrivalDate))} · ${to}${rec.arrivalDay?` · +${Number(rec.arrivalDay)} day(s)`:''}</div>`;}
function flightTimes(onlyDirection){
 function fareCents(value){
  if(typeof value!=='string')return null;
  const match=/^\$(\d{1,5})(?:\.(\d{1,2}))?$/.exec(value);
  if(!match)return null;
  const cents=Number(match[1])*100+Number((match[2]||'').padEnd(2,'0'));
  return cents>0?cents:null;
 }
 function money(cents){return new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',maximumFractionDigits:cents%100?2:0}).format(cents/100);}
 function fareComparison(f){
  const regular=fareCents(f.regularPriceDisplay),gowild=f.available===false?null:fareCents(f.priceDisplay);
  let comparison='';
  if(regular!==null&&gowild!==null){
   const difference=regular-gowild;
   comparison=difference>0?`Save ${money(difference)} with GoWild`:difference===0?'Same price':`GoWild costs ${money(-difference)} more`;
  }
  return `<div class="flight-fares"><div class="fare-option"><small>Regular</small><b>${regular!==null?money(regular):'Not checked'}</b></div><div class="fare-option gowild"><small>GoWild</small><b>${f.available===false?'Unavailable':gowild!==null?money(gowild):'Not checked'}</b></div>${comparison?`<p class="fare-comparison ${regular>gowild?'fare-saving':''}">${comparison}</p>`:''}</div>`;
 }
 function flightRow(f,from,to,date){
  const dayOffset=Number(f.arrivalDay||0),arrivalDate=parse(date);arrivalDate.setDate(arrivalDate.getDate()+dayOffset);
  const dayLabel=dayOffset===1?'Next day (+1)':dayOffset>1?`${dayOffset} days later (+${dayOffset})`:dayOffset===-1?'Previous day (−1)':dayOffset<0?`${-dayOffset} days earlier (${dayOffset})`:'';
  return `<div class="flight-option"><div class="flight-row"><span><b>${escapeText(f.flight)||'Frontier flight'}</b><small>Nonstop</small></span><span><b>${clock(f.departure)}</b><small>Departure · ${zoneLabel(from,date)}</small></span><span><b>${f.arrival?clock(f.arrival):'Not provided'}</b><small>Arrival · ${f.arrival?zoneLabel(to,iso(arrivalDate)):'check Frontier'}${dayLabel?`<span class="arrival-day">${dayLabel}</span>`:''}</small></span></div>${fareComparison(f)}</div>`;
 }
 function direction(dir,date){
  const from=dir==='out'?'ORD':selected.code,to=dir==='out'?selected.code:'ORD',snap=snapshot(dir),flights=date?flightsOn(dir,date):[],rec=date?getRecord(dir,date):null,day=date?importedFlightDay(selected.code,dir,date):null;
  const status=date?window.flightDetailStates?.get(`${selected.code}:${dir}:${date}`):null;
  const statusCopy=status?.state==='loading'?'Checking regular and GoWild fares on Frontier…':status?.state==='error'?status.message:status?.state==='ready'?(status.cached?'Recent Frontier fare check reused (within 15 minutes).':'Exact nonstop fares checked on Frontier.'):date?'Click this date to check regular and GoWild fares.':'';
  const checked=day?.checked||flights.find(f=>f.checked)?.checked;
  const sourceNote=checked?'Flight times and fares were checked on Frontier for this date. Recheck before booking.':snap?`Partial dated fallback schedule: ${pretty(snap.start)}–${pretty(snap.end)}. Checked ${/^\d{4}-\d{2}-\d{2}$/.test(snap.checked)?pretty(snap.checked):new Date(snap.checked).toLocaleString()}. It does not confirm current flights or GoWild availability.`:'No departure times are loaded; selecting a date checks Frontier.';

  return `<h3>${from} → ${to}</h3><p>${date?pretty(date):'Select a date in the calendar'}</p>${statusCopy?`<p class="detail-status ${status?.state==='error'?'detail-error':status?.state==='loading'?'detail-loading':''}" role="status">${escapeText(statusCopy)}</p>`:''}${flights.length?flights.map(f=>flightRow(f,from,to,date)).join(''):`<p class="time-empty">${date&&day?'Frontier returned no nonstop flights for this date.':date?'No times loaded for this date. Frontier checks its exact fares and times when you select a day.':'Choose a date to see its flight options.'}</p>`}${checked?`<p class="snapshot-note">Saved Frontier fares and times: ${new Date(checked).toLocaleString()}. Prices and availability can change.</p>`:''}${recordedTimes(rec)}${date?`<button class="quiet" data-check-fares="${dir}" ${status?.state==='loading'?'disabled':''}>${status?.state==='error'?'Try fare check again':'Check fares again'}</button>`:''}<p class="snapshot-note schedule-coverage">${escapeText(sourceNote)}</p>${date?`<a class="schedule-link" href="${escapeText(bookingUrl(dir,date))}" target="_blank" rel="noopener">View flights on Frontier</a>`:snap?`<a class="schedule-link" href="${escapeText(snap.source)}" target="_blank" rel="noopener">Dated fallback source ↗</a> <button class="quiet" data-snapshot="${dir}">Show dated snapshot</button>`:''}`;
 }
 if(onlyDirection&&$(`flight-details-${onlyDirection}`))$(`flight-details-${onlyDirection}`).innerHTML=direction(onlyDirection,onlyDirection==='out'?out:back);
 else $('flight-times').innerHTML=`<div class="eyebrow">Selected dates</div><h3>Flight details</h3><p>Exact fares for one adult, one way. Regular excludes Discount Den. Times are local to each airport; bags and seats may cost extra.</p><div class="times-grid"><article id="flight-details-out">${direction('out',out)}</article><article id="flight-details-back">${direction('back',back)}</article></div>`;
 document.querySelectorAll('[data-snapshot]').forEach(b=>b.onclick=()=>{const dir=b.dataset.snapshot,d=parse(snapshot(dir).start);movePlannerMonth(dir,new Date(d.getFullYear(),d.getMonth(),1));});
 document.querySelectorAll('[data-check-fares]').forEach(b=>b.onclick=()=>{const dir=b.dataset.checkFares,date=dir==='out'?out:back;if(date&&window.requestFlightDetails)window.requestFlightDetails(selected.code,dir,date);});
}

function routeList(){const query=$('search').value.trim().toLowerCase();const list=routes.filter(r=>(filter==='all'||filter===r.type)&&`${r.code} ${r.name} ${r.region}`.toLowerCase().includes(query));$('count').textContent=`${list.length} routes`;$('routes').innerHTML=list.length?list.map(r=>`<button class="route ${r.code===selected.code?'selected':''}" data-code="${r.code}" aria-pressed="${r.code===selected.code}"><span class="airport">${r.code}</span><span class="route-info"><b>${r.name}</b><small>${r.region}</small></span><span class="route-arrow">↗</span></button>`).join(''):'<p class="source-note">No destinations match. Try a city or airport code.</p>';document.querySelectorAll('[data-code]').forEach(b=>b.onclick=()=>{selected=routes.find(r=>r.code===b.dataset.code);out=back=null;activeCalendar='out';render();});}
function calendar(dir){const month=months[dir],y=month.getFullYear(),m=month.getMonth(),days=new Date(y,m+1,0).getDate();let cells=['S','M','T','W','T','F','S'].map(d=>`<span class="weekday">${d}</span>`).join('');cells+='<span></span>'.repeat(month.getDay());for(let n=1;n<=days;n++){const date=iso(new Date(y,m,n)),state=rule(date),record=getRecord(dir,date),picked=(dir==='out'?out:back)===date,past=date<todayString,before=dir==='back'&&out&&date<out;const dayFlights=calendarFlightsOn(dir,date),checkedDay=importedFlightDay(selected.code,dir,date),fare=calendarFare(dir,date);let text=mode==='frontier'?fare.label:mode==='seats'?(record?(record.status==='available'?'Seat seen':'No seat seen'):'Not checked'):ruleLabel(date);cells+=`<button class="day ${state==='outside'?'unknown':state} ${past?'past':''} ${record?'recorded':''} ${picked?'chosen':''}" data-date="${date}" data-dir="${dir}" aria-pressed="${picked}" aria-label="${pretty(date)}. ${text}${dayFlights.length?'. Departures '+dayFlights.map(f=>clock(f.departure)).join(', '):''}${before?'. Before outbound date':''}" title="${text}${record?'; saved '+new Date(record.checked).toLocaleString():''}" ${past||before?'disabled':''}><span class="day-number">${n}</span>${mode==='frontier'&&fare.display?`<span class="day-fare ${fare.status==='Overview'?'':'exact-fare'}">${fare.display}</span>`:''}${mode==='frontier'&&fare.status&&!past?`<span class="day-fare-status">${fare.status}</span>`:''}${dayFlights.length?`<span class="day-times">${dayFlights.map(f=>`<span class="day-time">${clock(f.departure)}</span>`).join('')}</span>`:(!past?`<span class="day-unloaded">${checkedDay?'No nonstop flights':'Click for times'}</span>`:'')}</button>`;}
return `<section class="calendar"><div class="cal-top"><div><span class="direction">${dir==='out'?'↗ FLY OUT · ORD → '+selected.code:'↙ FLY HOME · '+selected.code+' → ORD'}</span><b>${month.toLocaleDateString('en-US',{month:'long',year:'numeric'})}</b><small class="calendar-zone">Checked Frontier departures · ${dir==='out'?'ORD':selected.code} local time</small></div><div class="month-nav"><button data-move="-1" data-dir="${dir}" aria-label="Previous ${dir==='out'?'outbound':'return'} month">‹</button><button data-move="1" data-dir="${dir}" aria-label="Next ${dir==='out'?'outbound':'return'} month">›</button></div></div><div class="grid">${cells}</div></section>`;}
function bookingUrl(dir,date){
 const from=dir==='out'?'ORD':selected.code,to=dir==='out'?selected.code:'ORD';
 const query=new URLSearchParams({o1:from,d1:to,dd1:pretty(date),ADT:'1',mon:'true',ftype:'GW',promo:''});
 return 'https://booking.flyfrontier.com/Flight/InternalSelect?'+query;
}
function summary(){
 const booking=document.getElementById('booking');
 booking.href=bookingUrl('out',out||todayString);
 booking.textContent=out?'Book outbound on Frontier':'Search Frontier today';
 booking.title='ORD → '+selected.code+' · '+pretty(out||todayString);
if(!out){$('summary').innerHTML='<h3>No dates selected</h3><p>Select an outbound date, then a return date to compare nonstop flights.</p>';return;}
function leg(dir,date){const from=dir==='out'?'ORD':selected.code,to=dir==='out'?selected.code:'ORD';if(!date)return '<div><h3>Return date</h3><p>Select a date in the return calendar.</p></div>';const wd=windowDate(date),rec=getRecord(dir,date);return `<div><h3>${from} → ${to} · ${pretty(date)}</h3><p>${ruleLabel(date)}</p><p>Standard window: ${pretty(wd)} ${wd<=todayString?'(date reached; check seats)':''}</p>${rec?`<p>Your check: ${rec.status==='available'?'seat seen':'no seat seen'} · ${new Date(rec.checked).toLocaleString()}</p>${recordedTimes(rec)}`:''}<a class="primary" href="${escapeText(bookingUrl(dir,date))}" target="_blank" rel="noopener">Book ${dir==='out'?'outbound':'return'} on Frontier</a><p>Confirm nonstop and GoWild after signing in.</p></div>`;}
$('summary').innerHTML=`${back?`<h3>${Math.round((parse(back)-parse(out))/86400000)} nights · ${selected.name}</h3>`:''}<div class="summary-grid">${leg('out',out)}${leg('back',back)}</div><p>Each link opens a separate one-way search for one adult. If Frontier resets the search, use the route and date above.</p>`;}
function checks(){const current=records.filter(r=>r.code===selected.code).sort((a,b)=>b.checked.localeCompare(a.checked));$('checks').innerHTML=current.length?current.map((r,i)=>`<div class="check-row"><span><b>${r.direction==='out'?'ORD → '+r.code:r.code+' → ORD'}</b> · ${pretty(r.date)}<br>${r.status==='available'?'Seat seen':'No seat seen'} · ${new Date(r.checked).toLocaleString()} · Manual check${recordedTimes(r)}</span><button data-delete="${i}">Remove</button></div>`).join(''):'<p>No saved seat checks for this route.</p>';document.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{const r=current[Number(b.dataset.delete)];records=records.filter(x=>x!==r);persist();render();});}
function movePlannerMonth(dir,month){
 activeCalendar=dir;
 months[dir]=month;
 if(dir==='out'&&months.back<months.out)months.back=new Date(months.out.getTime());
 render();
}
function renderCalendarViews(){$('calendars').innerHTML=calendar('out')+calendar('back');document.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>{const dir=b.dataset.dir,m=months[dir];movePlannerMonth(dir,new Date(m.getFullYear(),m.getMonth()+Number(b.dataset.move),1));});document.querySelectorAll('[data-date]').forEach(b=>b.onclick=()=>{const d=b.dataset.date,dir=b.dataset.dir;activeCalendar=dir;if(dir==='out'){out=d;if(back&&back<out)back=null;if(months.back<new Date(parse(out).getFullYear(),parse(out).getMonth(),1))months.back=new Date(parse(out).getFullYear(),parse(out).getMonth(),1);}else{if(!out){$('check-feedback').textContent='Choose an outbound date first.';return;}back=d;}$('check-direction').value=dir;$('check-date').value=d;const saved=getRecord(dir,d);$('check-flight').value=saved?.flight||'';$('check-departure').value=saved?.departure||'';$('check-arrival').value=saved?.arrival||'';$('check-arrival-day').value=String(saved?.arrivalDay||0);render();if(window.requestFlightDetails)window.requestFlightDetails(selected.code,dir,d);});const coverage=['out','back'].map(dir=>{const snap=frontierMonth(dir,iso(months[dir]).slice(0,7));return `${dir==='out'?'Outbound':'Return'}: ${snap?'Frontier snapshot checked '+new Date(snap.checked).toLocaleString():'no Frontier snapshot for this month'}`;});$('fare-coverage').textContent=mode==='frontier'?coverage.join(' · ')+'. Overview may include connections. Regular and GoWild show the lowest nonstop fare at the last check.':'';}

function render(){routeList();$('destination').textContent=selected.name;$('route-detail').textContent=`ORD ↔ ${selected.code} · Frontier · ${selected.type==='international'?'International · 10-day standard window':'Domestic · day-before standard window'}${selected.code==='SJU'?' · Seasonal service':selected.code==='MSY'?' · Service starts Feb 4, 2027':''}`;renderCalendarViews();summary();flightTimes();checks();if(window.ensureMonthlyPrices)window.ensureMonthlyPrices(selected.code,iso(months.out).slice(0,7),iso(months.back).slice(0,7));}
$('help-link').onclick=()=>{$('guide').open=true;};$('search').oninput=routeList;document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;document.querySelectorAll('[data-filter]').forEach(x=>x.classList.toggle('active',x===b));routeList();});$('pass').onchange=render;$('reset').onclick=()=>{out=back=null;activeCalendar='out';months.out=new Date(today.getFullYear(),today.getMonth(),1);months.back=new Date(today.getFullYear(),today.getMonth(),1);render();};
function setMode(value){mode=value;$('frontier-tab').classList.toggle('active',mode==='frontier');$('frontier-tab').setAttribute('aria-pressed',mode==='frontier');$('plan-tab').classList.toggle('active',mode==='plan');$('seat-tab').classList.toggle('active',mode==='seats');$('plan-tab').setAttribute('aria-pressed',mode==='plan');$('seat-tab').setAttribute('aria-pressed',mode==='seats');document.querySelector('.calendar-note').textContent=mode==='frontier'?'Overview prices may include connections. Select a date to see the lowest checked nonstop fare in the calendar and compare all flights below.':mode==='seats'?'Blue outlines mark your saved checks. Hover or select a day for the dated result. This is not live inventory; recheck on Frontier.':'Select an outbound day, then a return day. A day without a blackout does not confirm a flight or GoWild seat.';render();}
$('frontier-tab').onclick=()=>setMode('frontier');$('plan-tab').onclick=()=>setMode('plan');$('seat-tab').onclick=()=>setMode('seats');$('check-form').onsubmit=e=>{e.preventDefault();const date=$('check-date').value,direction=$('check-direction').value;if(!date||isNaN(parse(date)))return;records=records.filter(r=>!(r.code===selected.code&&r.direction===direction&&r.date===date));records.push({code:selected.code,date,direction,status:$('check-status').value,checked:new Date().toISOString(),flight:$('check-flight').value.trim().toUpperCase(),departure:$('check-departure').value,arrival:$('check-arrival').value,arrivalDay:Number($('check-arrival-day').value)});if(persist())$('check-feedback').textContent='Saved in this browser. Recheck before booking.';render();};$('check-date').value=todayString;setMode('frontier');
