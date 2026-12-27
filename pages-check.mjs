import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {Script} from 'node:vm';
import {collect,render} from './build-pages.mjs';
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
assert(!/fetch\(|EventSource|\/api\//.test(page));
const scripts=[...page.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length,5);
for(const [,script] of scripts) new Script(script);
await assert.rejects(collect('2027-03-29',{async fetchCalendarWindow(){throw Error('blocked')}},async()=>{}),/blocked/);
console.log('Snapshot, rollover, static page and provider failure checks passed.');
