import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
const built=await build({stdin:{contents:"import React from 'react';import styles from './src/app/ops/voice-copilot/phone-central.module.css';import{createRoot}from'react-dom/client';import{CustomerDeclined}from'./src/app/ops/voice-copilot/customer-declined';createRoot(document.getElementById('root')).render(<div className={styles.shell}><CustomerDeclined customerId='customer' requestId='request' offerId='offer' onSaved={()=>document.getElementById('saved').textContent='saved'}/></div>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/decline-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:'<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font-family:Arial}'+css+'</style><div id="root"></div><output id="saved"></output><script src="/app.js"></script>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}}),writes=[],errors=[];
 let ambiguous=false,fail=true;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',r=>{
  if(r.request().method()==='POST'){writes.push(r.request().postDataJSON());return r.fulfill(fail?{status:503,json:{error:'Ergebnis noch nicht bestätigt.'}}:{json:{ok:true,status:'LOST',queueCleanupConfirmed:true}});}
  return r.fulfill(ambiguous?{status:409,json:{error:'Angebot ist nicht eindeutig zugeordnet.'}}:{json:{ok:true,offer:{offerId:'offer',offerNumber:'TEST-001',customerName:'Testkunde Beispiel',status:'SENT',updatedAt:'2026-12-03T10:00:00.000Z'}}});
 });
 await page.goto('http://127.0.0.1:'+server.address().port);
 const button=page.getByRole('button',{name:'Kunde hat abgesagt',exact:true}),popup=page.getByRole('dialog',{name:'Absage bestätigen',exact:true});
 await button.click();await popup.getByText('Angebot TEST-001').waitFor();
 await popup.getByRole('button',{name:'Abbrechen'}).click();assert.equal(writes.length,0);
 await button.click();await popup.getByText('Angebot TEST-001').waitFor();await page.keyboard.press('Escape');assert.equal(writes.length,0);
 ambiguous=true;await button.click();await popup.getByRole('alert').waitFor();assert.equal(await popup.getByRole('button',{name:'Absage bestätigen',exact:true}).isDisabled(),true);
 await popup.getByRole('button',{name:'Abbrechen'}).click();ambiguous=false;
 await button.click();await popup.getByLabel('Absagegrund (optional)').fill('Projekt verschoben');
 await page.screenshot({path:'/tmp/voice-decline-'+width+'.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await popup.getByRole('button',{name:'Absage bestätigen',exact:true}).click();
 await popup.getByRole('alert').waitFor();assert.equal(await popup.getByLabel('Absagegrund (optional)').isDisabled(),true);
 assert.equal(await page.locator('#saved').textContent(),'');fail=false;
 await popup.getByRole('button',{name:'Absage erneut bestätigen'}).click();await popup.waitFor({state:'hidden'});
 assert.equal(await page.locator('#saved').textContent(),'saved');assert.equal(await button.isDisabled(),true);
 assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1]);assert.equal(writes[0].reason,'Projekt verschoben');assert.equal(writes[0].confirmed,true);assert.ok(writes[0].idempotencyKey);
 assert.deepEqual(errors,[]);await page.close();console.log('PASS decline confirmation, cancel, ambiguity, retry and refresh',width);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
