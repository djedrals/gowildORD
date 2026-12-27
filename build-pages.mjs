import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import data from './dist/data-core.js';
import * as frontier from './frontier-provider.mjs';

const routes = 'ATL BWI CUN DFW DEN FLL RSW IAH LAS LAX MCO MSY PHL PHX SJU TPA'.split(' ');
export async function collect(start, provider=frontier, pause=wait, view='') {
  const result=data.empty();
  const days=Array.from({length:7},(_,i)=>new Date(Date.parse(start+'T12:00Z')+i*86400000).toISOString().slice(0,10));
  const calendars=[], checks=[];
  const [airport,outMonth,backMonth,...extra]=view.trim().split(/\s+/);
  if(view&&(!routes.includes(airport)||extra.length||![outMonth,backMonth].every(m=>/^\d{4}-(0[1-9]|1[0-2])$/.test(m)))) throw Error('Use destination and two months, e.g. ATL 2027-02 2027-03');
  for(const code of routes){
    if(view&&airport!==code) continue;
    for(const direction of ['out','back']){
      const candidates=view?frontier.daysInMonth(direction==='out'?outMonth:backMonth,start):days;
      const dates=candidates.filter(d=>code!=='MSY'||d>='2027-02-04');
      for(const month of new Set(dates.map(d=>d.slice(0,7)))){
        const range=frontier.daysInMonth(month,dates[0]);
        calendars.push({code,direction,month,begin:range[0],end:range.at(-1)});
      }
      for(const date of dates) checks.push({code,direction,date});
    }
  }
  // Collect broad previews first, then cover each date across all routes.
  checks.sort((a,b)=>a.date.localeCompare(b.date));
  let current;
  try{
    for(const {code,direction,month,begin,end} of calendars){
      current=[code,direction,month].join(' ');
      const fares=await provider.fetchCalendarWindow(code,direction,begin,end);
      if(!fares.length) throw Error('Empty calendar for '+code);
      result.calendars.push({code,direction,month,fares,checked:new Date().toISOString()});
      await pause(3500);
    }
    for(const {code,direction,date} of checks){
      current=[code,direction,date].join(' ');
      const day=await provider.fetchFlightDay(code,direction,date);
      if(day.code!==code||day.direction!==direction||day.date!==date) throw Error('Unexpected flight response');
      result.flightDays.push(day);
      await pause(3500);
    }
  }catch(error){
    const status=error.upstreamStatus;
    const useful=result.calendars.some(c=>c.fares.some(f=>f.available!==false&&f.priceDisplay)) || result.flightDays.some(d=>d.flights.length);
    if(![403,406,429].includes(status)||!useful) throw error;
    const message='HTTP '+status+' on '+current+'. Collected '+result.calendars.length+'/'+calendars.length+' calendars and '+result.flightDays.length+'/'+checks.length+' daily checks.';
    console.warn('::warning::'+message);
    return {...data.validate(result),partial:result.flightDays.length+'/'+checks.length+' daily checks completed.'};
  }
  if(!result.flightDays.some(d=>d.flights.length)&&!result.calendars.some(c=>c.fares.some(f=>f.priceDisplay))) throw Error('No flights found. Retaining previous deployment.');
  return {...data.validate(result),focused:Boolean(view)};
}

const marker='const initialFrontierData = ';
export function preserve(capture, previousPage, today){
  // Read the deployed JSON only. Never evaluate downloaded scripts.
  const index=previousPage.indexOf(marker);
  const raw=previousPage.slice(index+marker.length,previousPage.indexOf('</script>',index)).trim().replace(/;$/,'');
  if(index<0||!raw) throw Error('No saved snapshot found');
  const prior=data.validate(JSON.parse(raw));
  prior.flightDays=prior.flightDays.filter(d=>d.date>=today);
  prior.calendars=prior.calendars.filter(c=>c.month>=today.slice(0,7));
  return {...data.merge(prior,capture),partial:capture.partial,focused:capture.focused};
}

export function render(html, capture) {
  if (!capture) return html;
  const i=html.indexOf(marker);
  if(i<0) throw Error('Missing snapshot marker');
  const latest=[...capture.calendars,...capture.flightDays].map(r=>r.checked).sort().at(-1)?.slice(0,16).replace('T',' ');
  const json=JSON.stringify(data.validate(capture)).replaceAll('<','\\u003c');
  const end=html.indexOf('</script>',i);
  if(end<0) throw Error('Missing script end');
  return (html.slice(0,i)+marker+json+';'+html.slice(end))
    .replace('Offline copy',capture.partial?'Partial update':capture.republished?'Saved data':capture.focused?'Selected months':'Weekly snapshot')
    .replace('Saved schedules only. Import a backup or check current fares on Frontier.', (capture.partial?capture.partial+' Older data may remain. ':'')+(latest?'Latest check '+latest+' UTC. ':'')+'Confirm current fares on Frontier.');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const html=await readFile('docs/index.html','utf8');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
  const view=(process.env.PLANNER_VIEW||'').trim();
  const republish=process.argv.includes('--republish');
  let snapshot=process.argv.includes('--refresh')?await collect(today,frontier,wait,view):republish?data.empty():null;
  if(snapshot){
    const res=await fetch('https://djedrals.github.io/gowildORD/',{redirect:'error',signal:AbortSignal.timeout(20000)});
    if(!res.ok) throw Error('Previous snapshot unavailable. Keeping current site.');
    snapshot=preserve(snapshot,await res.text(),today);
  }
  if(republish&&snapshot) snapshot.republished=true;
  const page=render(html,snapshot);
  await mkdir('_site',{recursive:true});
  await writeFile('_site/index.html',page);
  const groups=new Map();
  for(const type of ['calendars','flightDays']) for(const row of snapshot?.[type]||[]){
    const name=row.code+'-'+row.direction+'-'+(row.month||row.date.slice(0,7));
    if(!groups.has(name))groups.set(name,data.empty());
    groups.get(name)[type].push(row);
  }
  for(const [name,rows] of groups)await writeFile('_site/'+name+'.json',JSON.stringify(rows));
}
