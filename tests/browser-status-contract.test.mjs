import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';

const source=readFileSync(new URL('../app/lib/status.ts',import.meta.url),'utf8');
async function browserModule(production=false,feedOverride=undefined){
 const code=stripTypeScriptTypes(source,{mode:'transform'}).replaceAll('import.meta.env.PROD',String(production)).replaceAll('import.meta.env.VITE_FEED_URL',JSON.stringify(feedOverride)??'undefined').replace(/import\.meta\.env\.VITE_[A-Z_]+/g,'undefined');
 return import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
}
const service={id:'api',name:'API'},generatedAt='2026-10-30T01:00:00Z';
const snapshot=()=>({schemaVersion:2,generatedAt,observations:[{serviceId:'api',status:'operational',checkedAt:generatedAt,latencyMs:1,message:'Synthetic observation',evidence:'direct'}],history:[],incidents:[]});
test('browser rejects observations/history that postdate their containing snapshot',async()=>{
 const {parseSnapshot}=await browserModule();let value=snapshot();value.observations[0].checkedAt='2026-10-30T01:00:10Z';
 assert.throws(()=>parseSnapshot(value,[service]),/invalid/);
 value=snapshot();value.history=[{serviceId:'api',date:'2026-10-31',status:'operational',checks:1,operationalChecks:1}];
 assert.throws(()=>parseSnapshot(value,[service]),/invalid/);
});
test('browser rejects impossible calendar dates and duplicate incident identities',async()=>{
 const {parseSnapshot}=await browserModule();let value=snapshot();value.history=[{serviceId:'api',date:'2026-02-30',status:'operational',checks:1,operationalChecks:1}];
 assert.throws(()=>parseSnapshot(value,[service]),/invalid/);
 const incident={id:'fixture',title:'Synthetic incident',status:'investigating',impact:'outage',serviceIds:['api'],startedAt:generatedAt,updates:[{at:generatedAt,message:'Synthetic update'}]};
 value=snapshot();value.incidents=[incident,{...incident}];assert.throws(()=>parseSnapshot(value,[service]),/invalid/);
});
test('production JSON download and RSS use the same public retained branch',async()=>{
 const {feedUrl,statusDownloadUrl}=await browserModule(true);
 assert.equal(feedUrl,'https://raw.githubusercontent.com/furriesph/status.furries.ph/status-data/feed.xml');
 assert.equal(new URL(feedUrl).pathname.replace('feed.xml','status.json'),new URL(statusDownloadUrl).pathname);
});
test('feed overrides retain safe URLs and reject credentialed/unsafe destinations',async()=>{
 assert.equal((await browserModule(true,'https://example.invalid/public.xml')).feedUrl,'https://example.invalid/public.xml');
 for(const unsafe of ['javascript:alert(1)','https://user:password@example.invalid/feed.xml'])assert.equal((await browserModule(true,unsafe)).feedUrl,'https://raw.githubusercontent.com/furriesph/status.furries.ph/status-data/feed.xml');
});
test('scheduled future maintenance and genuine leap dates remain valid',async()=>{
 const {parseSnapshot,activeIncident}=await browserModule();const value=snapshot();
 value.history=[{serviceId:'api',date:'2024-02-29',status:'operational',checks:1,operationalChecks:1}];
 const planned={id:'future-maintenance',title:'Synthetic planned maintenance',status:'scheduled',impact:'maintenance',serviceIds:['api'],startedAt:'2026-11-01T01:00:00Z',endsAt:'2026-11-01T02:00:00Z',updates:[{at:generatedAt,message:'Scheduled in advance'}]};
 value.incidents=[planned];assert.equal(parseSnapshot(value,[service]).incidents.length,1);
 assert.equal(activeIncident(planned,Date.parse(generatedAt)),false);assert.equal(activeIncident(planned,Date.parse('2026-11-01T01:30:00Z')),true);
});
test('valid current, stale and missing service evidence preserve honest health projection',async()=>{
 const {parseSnapshot,serviceStatus}=await browserModule();const value=snapshot();parseSnapshot(value,[service]);
 assert.equal(serviceStatus(service,value,Date.parse(generatedAt)),'operational');
 assert.equal(serviceStatus(service,value,Date.parse(generatedAt)+31*60_000),'unknown');
 assert.equal(serviceStatus({...service,id:'absent'},value,Date.parse(generatedAt)),'unknown');
});


test('browser incident lifecycle agrees with canonical validation at snapshot time',async()=>{
 const {parseSnapshot}=await browserModule();
 const {validateIncidents}=await import('../scripts/status-core.mjs');
 const base={id:'lifecycle',title:'Synthetic incident',status:'resolved',impact:'outage',serviceIds:['api'],startedAt:'2026-10-30T00:00:00Z',resolvedAt:'2026-10-30T00:30:00Z',updates:[{at:'2026-10-30T00:10:00Z',message:'Initial update'},{at:'2026-10-30T00:20:00Z',message:'Second update'}]};
 const invalid=[
  {...base,privateField:'unexpected'},
  {...base,updates:[{...base.updates[0],privateField:'unexpected'}]},
  {...base,resolvedAt:undefined},
  {...base,resolvedAt:'2026-10-29T23:00:00Z'},
  {...base,resolvedAt:'2026-10-30T01:00:01Z'},
  {...base,status:'monitoring'},
  {...base,serviceIds:['api','api']},
  {...base,status:'investigating',resolvedAt:undefined,startedAt:'2026-10-31T00:00:00Z'},
  {...base,updates:[...base.updates].reverse()},
  {...base,updates:[base.updates[0],base.updates[0]]},
  {...base,updates:[{at:'2026-10-29T23:59:59Z',message:'Before start'}]},
  {...base,updates:[{at:'2026-10-30T00:30:01Z',message:'After resolution'}]},
  {...base,status:'monitoring',resolvedAt:undefined,updates:[{at:'2026-10-30T01:00:01Z',message:'After snapshot'}]},
  {...base,status:'scheduled',resolvedAt:undefined,impact:'outage',endsAt:'2026-10-31T00:00:00Z'},
  {...base,status:'scheduled',resolvedAt:undefined,impact:'maintenance'},
  {...base,status:'scheduled',resolvedAt:undefined,impact:'maintenance',endsAt:base.startedAt},
  {...base,title:' '},
  {...base,updates:[{at:'2026-10-30T00:10:00Z',message:' '}]},
 ];
 for(const item of invalid){
  assert.throws(()=>validateIncidents([item],[service],Date.parse(generatedAt)));
  assert.throws(()=>parseSnapshot({...snapshot(),incidents:[item]},[service]),`browser accepted ${JSON.stringify(item)}`);
 }
 assert.equal(parseSnapshot({...snapshot(),incidents:[base]},[service]).incidents.length,1);
 assert.throws(()=>parseSnapshot({...snapshot(),generatedAt:null,observations:[],incidents:[base]},[service]));
});
