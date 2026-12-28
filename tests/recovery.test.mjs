import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,readFile,readdir,writeFile,cp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';

// Run the production bridge in a temporary folder with a local provider double.
const source=new URL('../',import.meta.url);
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
async function start(t,saved){
 const directory=await mkdtemp(path.join(tmpdir(),'ord-recovery-'));let child;
 t.after(async()=>{if(child&&child.exitCode===null){child.kill('SIGTERM');await new Promise(resolve=>child.once('exit',resolve));}await rm(directory,{recursive:true,force:true});});
 await mkdir(path.join(directory,'dist'));await mkdir(path.join(directory,'.local-data'));
 for(const name of ['refresh-plan.mjs','dist/data-core.js'])await cp(new URL(name,source),path.join(directory,name));
 const bridge=await readFile(new URL('bridge.mjs',source),'utf8');
 const ephemeral=bridge.replace('let port=4180,origin=','let port=0,origin=').replace("server.on('listening'","server.on('listening',()=>{port=server.address().port;origin='http://127.0.0.1:'+port;});\nserver.on('listening'");
 assert.notEqual(ephemeral,bridge,'Bridge startup changed; update the test port fixture.');
 await writeFile(path.join(directory,'bridge.mjs'),ephemeral);
 await writeFile(path.join(directory,'frontier-provider.mjs'),`
export function daysInMonth(){return [];}
export async function fetchCalendarWindow(){throw new Error('unused');}
export async function fetchFlightDay(code,direction,date){if(code==='DEN')throw Object.assign(new Error('Frontier did not allow this search.'),{blocked:true});return {code,direction,date,checked:new Date().toISOString(),flights:[]};}
`);
 if(saved!==undefined)await writeFile(path.join(directory,'.local-data/frontier-captures.json'),saved);
 child=spawn(process.execPath,['bridge.mjs'],{cwd:directory,stdio:['ignore','pipe','ignore']});
 const base=await new Promise((resolve,reject)=>{let output='';const timer=setTimeout(()=>reject(new Error('Bridge did not start.')),5000);child.stdout.on('data',chunk=>{output+=chunk;const match=output.match(/http:\/\/127\.0\.0\.1:\d+/);if(match){clearTimeout(timer);resolve(match[0]);}});});
 const status=async()=>(await fetch(base+'/api/status')).json();
 const day=code=>fetch(base+'/api/frontier/day',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code,direction:'out',date:today})});
 return {status,day,folder:path.join(directory,'.local-data')};
}
test('a Frontier block page starts the ten-minute pause',{timeout:20000},async t=>{
 const {status,day}=await start(t),blocked=await day('DEN');assert.equal(blocked.status,502);
 const wait=Date.parse((await status()).provider.retryAt)-Date.now();assert.ok(wait>9*60000&&wait<=10*60000);
 assert.equal((await day('DFW')).status,429);
});
test('a damaged saved file is backed up and reported before new checks are saved',{timeout:20000},async t=>{
 for(const damaged of ['{"version":1,"calendars":[TRUNC','{"version":9}']){
  const {status,day,folder}=await start(t,damaged);
  const backup=(await readdir(folder)).find(name=>name.includes('damaged'));assert.ok(backup);
  assert.ok((await status()).storageNotice.includes(backup));
  assert.equal((await day('DFW')).status,200);
  assert.equal(await readFile(path.join(folder,backup),'utf8'),damaged);
  assert.equal(JSON.parse(await readFile(path.join(folder,'frontier-captures.json'),'utf8')).flightDays.length,1);
 }
});
test('first run and a readable saved file show no notice',{timeout:20000},async t=>{
 for(const saved of [undefined,'{"version":1,"calendars":[],"flightDays":[]}']){
  const {status,folder}=await start(t,saved);assert.equal((await status()).storageNotice,'');
  assert.ok(!(await readdir(folder)).some(name=>name.includes('damaged')));
 }
});
