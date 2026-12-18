import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import http from 'node:http';
const core=createRequire(import.meta.url)('../dist/data-core.js');
const base=process.env.BASE_URL||'http://127.0.0.1:4184';
const request=(route,options={})=>fetch(base+route,{...options,signal:AbortSignal.timeout(5000)});
test('serves planner and current provider status without extension pairing',async()=>{
 const page=await request('/');assert.equal(page.status,200);assert.match(page.headers.get('content-type'),/text\/html/);const html=await page.text();assert.match(html,/Refresh monthly prices/);assert.doesNotMatch(html,/id="pair-code"/);
 const response=await request('/api/status');assert.equal(response.status,200);const status=await response.json();assert.equal(status.provider.available,true);assert.equal(typeof status.provider.message,'string');assert.ok(status.job===null||typeof status.job.state==='string');
 for(const route of ['/api/pair-code','/api/capture'])assert.equal((await request(route)).status,404);
});
test('current data is valid and preserves comparison prices where loaded',async()=>{
 const response=await request('/api/data');assert.equal(response.status,200);assert.match(response.headers.get('cache-control'),/no-store/);const payload=await response.json();assert.equal(Number.isInteger(payload.revision),true);const clean=core.validate(payload);assert.equal(clean.calendars.length,payload.calendars.length);assert.equal(clean.flightDays.length,payload.flightDays.length);
 for(const day of clean.flightDays)for(const flight of day.flights){assert.equal(flight.nonstop,true);assert.ok(flight.regularPriceDisplay===null||/^\$\d/.test(flight.regularPriceDisplay));}
});
test('blocks unrelated origins and invalid host headers',async()=>{
 assert.equal((await request('/api/data',{headers:{Origin:'https://unrelated.example'}})).status,403);
 const status=await new Promise((resolve,reject)=>{const call=http.request(new URL('/api/data',base),{headers:{Host:'unrelated.example'},timeout:5000},response=>{response.resume();response.on('end',()=>resolve(response.statusCode));});call.on('error',reject);call.on('timeout',()=>call.destroy(new Error('Host-header check timed out.')));call.end();});
 assert.equal(status,403);
});
test('rejects invalid refresh requests without scheduling Frontier traffic',async()=>{
 const options={method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:'INVALID',outboundMonth:'invalid',returnMonth:'invalid'})};const response=await request('/api/frontier/refresh',options);assert.ok([400,409].includes(response.status));const result=await response.json();assert.equal(typeof result.error,'string');
 assert.equal((await request('/api/frontier/refresh',{...options,headers:{'Content-Type':'application/json',Origin:'https://unrelated.example'}})).status,403);
});
test('sends a live status event immediately, then closes the test stream',async()=>{
 const controller=new AbortController(),response=await fetch(base+'/api/events',{signal:controller.signal});assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/text\/event-stream/);const reader=response.body.getReader();try{const first=await reader.read();const text=new TextDecoder().decode(first.value);assert.match(text,/event: status/);assert.match(text,/data: \d+/);}finally{await reader.cancel();controller.abort();}
});
