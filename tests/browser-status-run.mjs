import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {createServer} from 'vite';
import tailwindcss from '@tailwindcss/vite';
const require=createRequire(import.meta.url),{chromium}=require(process.argv[2]??'playwright');
// Browser plugin not available. Actual status page; only the public feed is
// synthetic. No collector credentials, providers or live collection are used.
const services=JSON.parse(await readFile('config/services.json','utf8'));
const output=resolve('output/browser-integrity');await mkdir(output,{recursive:true});
const server=await createServer({configFile:false,root:resolve('.'),cacheDir:resolve('node_modules/.vite-browser-integrity'),optimizeDeps:{entries:['tests/browser-status-fixture.tsx']},appType:'custom',logLevel:'error',esbuild:{jsx:'automatic'},define:{'import.meta.env.VITE_STATUS_URL':JSON.stringify('/status.json')},server:{host:'127.0.0.1',port:0,watch:null},plugins:[tailwindcss(),{name:'integrity',configureServer(s){s.middlewares.use((req,res,next)=>{if(req.url!=='/__status-integrity')return next();res.setHeader('Content-Type','text/html');res.end('<!doctype html><html lang="en"><head><title>Local synthetic status integrity</title><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><div id="root"></div><script type="module" src="/tests/browser-status-fixture.tsx"></script></body></html>');});}}]});
let browser;const results=[];
try{
 await server.listen();const origin=`http://127.0.0.1:${server.httpServer.address().port}`;browser=await chromium.launch({channel:'chrome',headless:true});
 for(const width of [1440,390]){
  let valid=false,invalidIncident=false;const forbidden=[],errors=[];const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage();
  page.on('pageerror',error=>errors.push(error.message));
  await context.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==origin){forbidden.push(url.pathname);return route.abort();}
   if(url.pathname==='/status.json'){
    const now=Date.now(),generatedAt=new Date(now).toISOString();
    const observations=services.map(service=>({serviceId:service.id,status:'operational',checkedAt:generatedAt,latencyMs:1,evidence:'direct',message:'Synthetic local transport fixture'}));
    if(!valid&&!invalidIncident)observations[0].checkedAt=new Date(now+10_000).toISOString();
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({schemaVersion:2,generatedAt,observations,history:[],incidents:invalidIncident?[{id:'invalid-resolution',title:'Synthetic invalid resolution',status:'resolved',impact:'outage',serviceIds:[services[0].id],startedAt:generatedAt,updates:[{at:generatedAt,message:'Resolution timestamp absent'}]}]:[]})});
   }return route.continue();
  });
  await page.goto(`${origin}/__status-integrity`,{waitUntil:'domcontentloaded',timeout:120000});
  await page.getByRole('heading',{name:'Platform status',exact:true}).waitFor();
  await page.getByText('Monitoring failure: status updates unavailable',{exact:true}).waitFor();
  assert.equal(await page.getByText('All monitored services operational',{exact:true}).count(),0);
  valid=true;await page.getByRole('button',{name:'Refresh',exact:true}).click();await page.getByText('All monitored services operational',{exact:true}).waitFor();
  valid=false;await page.getByRole('button',{name:'Refresh',exact:true}).click();await page.getByText('Monitoring failure: status updates unavailable',{exact:true}).waitFor();
  assert.equal(await page.getByText('All monitored services operational',{exact:true}).count(),0);
  await page.screenshot({path:resolve(output,`rejected-future-observation-${width}.png`)});
  valid=true;await page.getByRole('button',{name:'Refresh',exact:true}).click();await page.getByText('All monitored services operational',{exact:true}).waitFor();
  invalidIncident=true;await page.getByRole('button',{name:'Refresh',exact:true}).click();await page.getByText('Monitoring failure: status updates unavailable',{exact:true}).waitFor();
  assert.equal(await page.getByText('All monitored services operational',{exact:true}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:resolve(output,`rejected-invalid-resolution-${width}.png`)});
  assert.deepEqual(errors,[]);assert.deepEqual(forbidden,[]);results.push({width,checks:['invalid feed is unknown','valid refresh recovers','later corruption invalidates previous healthy view','invalid resolved incident invalidates healthy view','no overflow']});await context.close();
 }
 await writeFile(resolve(output,'receipt.json'),JSON.stringify(results,null,2));console.log(JSON.stringify({results,liveCollection:false,providerRequests:0}));
}finally{await browser?.close();await server.close();}
