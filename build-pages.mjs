import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import data from './dist/data-core.js';
import * as frontier from './frontier-provider.mjs';

const routes = 'ATL BWI CUN DFW DEN FLL RSW IAH LAS LAX MCO MSY PHL PHX SJU TPA'.split(' ');
export async function collect(start, provider=frontier, pause=wait) {
  const result=data.empty();
  const days=Array.from({length:7},(_,i)=>new Date(Date.parse(start+'T12:00Z')+i*86400000).toISOString().slice(0,10));
  for (const code of routes) {
    const dates=days.filter(d=>code!=='MSY'||d>='2027-02-04');
    for (const direction of ['out','back']) {
      for (const month of new Set(dates.map(d=>d.slice(0,7)))) {
        const range=frontier.daysInMonth(month,dates[0]);
        const fares=await provider.fetchCalendarWindow(code,direction,range[0],range.at(-1));
        if (!fares.length) throw Error('Empty calendar for '+code);
        result.calendars.push({code,direction,month,fares,checked:new Date().toISOString()});
        await pause(3500);
      }
      for (const date of dates) {
        const day=await provider.fetchFlightDay(code,direction,date);
        if(day.code!==code||day.direction!==direction||day.date!==date) throw Error('Unexpected flight response');
        result.flightDays.push(day);
        await pause(3500);
      }
    }
  }
  if(!result.flightDays.some(d=>d.flights.length)) throw Error('No flights found. Retaining previous deployment.');
  return data.validate(result);
}
export function render(html, capture) {
  if (!capture) return html;
  const marker='const initialFrontierData = ';
  const i=html.indexOf(marker);
  if(i<0) throw Error('Missing snapshot marker');
  const latest=new Date().toISOString().slice(0,16).replace('T',' ');
  const json=JSON.stringify(data.validate(capture)).replaceAll('<','\\u003c');
  const end=html.indexOf('</script>',i);
  if(end<0) throw Error('Missing script end');
  return (html.slice(0,i)+marker+json+';'+html.slice(end))
    .replace('Offline copy','Weekly snapshot')
    .replace('Saved schedules only. Import a backup or check current fares on Frontier.', 'Updated '+latest+' UTC. Fares can change. Confirm on Frontier.');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href){
  const html=await readFile('docs/index.html','utf8');
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago'}).format(new Date());
  const snapshot=process.argv.includes('--refresh')?await collect(today):null;
  const page=render(html,snapshot);
  await mkdir('_site',{recursive:true});
  await writeFile('_site/index.html',page);
}
