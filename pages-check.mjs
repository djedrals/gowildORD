import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Script} from 'node:vm';
import {collect,render,preserve} from './build-pages.mjs';
const html=await readFile('docs/index.html','utf8');
const mock={
  async fetchCalendarWindow(code,direction,date){return [{date,priceDisplay:'$29'}]},
  async fetchFlightDay(code,direction,date){
    return {code,direction,date,checked:new Date().toISOString(),flights:[{flight:'F9123',departure:'15:30',arrival:'17:30',nonstop:true}]};
  }
};
const capture=await collect('2027-03-29',mock,async()=>{});
assert.equal(capture.flightDays.length,224);
assert.equal(capture.calendars.length,64);
assert.equal(render(html,null),html);
const page=render(html,capture);
assert(page.includes('Weekly snapshot')&&page.includes('2027-04-04'));
assert(!/EventSource|\/api\//.test(page));
const scripts=[...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length,5);
for(const [,script] of scripts) new Script(script);
await assert.rejects(collect('2027-03-29',{async fetchCalendarWindow(){throw Error('blocked')}},async()=>{}),/blocked/);
console.log('Snapshot, rollover, static page and provider failure checks passed.');

const refusal=Object.assign(Error('Not acceptable'),{upstreamStatus:406});
let attempts=0;
const partial=await collect('2027-03-29',{...mock,async fetchFlightDay(...args){
  attempts++;
  if(attempts===3) throw refusal;
  return mock.fetchFlightDay(...args);
}},async()=>{});
assert.equal(attempts,3);
assert.equal(partial.calendars.length,64);
assert.equal(partial.flightDays.length,2);
assert.equal(preserve(partial,html,'2027-03-29').flightDays.length,2);
const combined=preserve(partial,page,'2027-03-29');
assert.equal(combined.flightDays.length,224);
const updated=render(html,combined);
assert(updated.includes('Partial update')&&updated.includes('2/224 daily checks completed.'));
assert.throws(()=>preserve(partial,'invalid','2027-03-29'));
await assert.rejects(collect('2027-03-29',{async fetchCalendarWindow(){throw refusal}},async()=>{}),/Not acceptable/);
console.log('Partial refresh and previous snapshot checks passed.');

const focused=await collect('2027-01-30',mock,async()=>{},'MSY 2027-02 2027-03');
assert.deepEqual(focused.calendars.map(c=>[c.code,c.direction,c.month]),[['MSY','out','2027-02'],['MSY','back','2027-03']]);
assert.equal(focused.flightDays.length,56);
assert.equal(focused.flightDays[0].date,'2027-02-04');
await assert.rejects(collect('2027-01-30',mock,async()=>{},'INVALID 2027-02 2027-03'));
const move=html.match(/function movePlannerMonth[\s\S]*?\n}/)[0];
const months={out:new Date(2026,11,1),back:new Date(2026,11,1)};
const change=new Script('('+move+')').runInNewContext({months,render(){}});
change('out',new Date(2027,1,1));
assert.equal(+months.back,+months.out);
change('back',new Date(2027,3,1));
change('out',new Date(2027,2,1));
assert.equal(months.back.getMonth(),3);
console.log('Selected months and return navigation passed.');
