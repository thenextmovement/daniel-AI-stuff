import assert from 'node:assert/strict';
import {build} from 'esbuild';import{createServer}from'node:http';import{chromium}from'playwright';
const built=await build({stdin:{contents:`import React,{useState} from'react';import{createRoot}from'react-dom/client';import{LeadPlanner}from'./src/app/ops/voice-copilot/hot-leads';function App(){const[revision,setRevision]=useState(0),[customer,setCustomer]=useState('one');return <main><button onClick={()=>setCustomer(customer==='one'?'two':'one')}>Kunde wechseln</button><LeadPlanner compact customerId={customer} requestId={customer} revision={revision} callStartedAt={null} onRecorded={()=>{}} onSaved={()=>setRevision(n=>n+1)}/></main>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/callback-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font-family:Arial}main{max-width:620px;margin:auto}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}}),writes=[],errors=[];
 let missed=true,conflict=false,version=2;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',r=>{
  const req=r.request(),url=new URL(req.url());
  if(req.method()==='PATCH'){
   const data=req.postDataJSON();writes.push(data);
   assert.equal(data.action,'received_callback');assert.equal(data.status,'reached');assert.equal(data.customerId,'one');
   if(conflict)return r.fulfill({status:409,json:{error:'Dieser Eintrag wurde inzwischen geändert. Bitte aktualisieren.'}});
   missed=false;version++;return r.fulfill({json:{ok:true,state:{status:'reached',revision:version}}});
  }
  const customer=url.searchParams.get('customerIds');
  return r.fulfill({json:{ok:true,results:[{id:customer,requestId:customer,customerId:customer,canSchedule:true,canReceiveCallback:customer==='one'&&missed,stage:3,indicators:['reached','not_reached','open'],listStatus:missed?'scheduled':'reached',revision:version,sourceAt:'2026-12-01T10:00:00Z',firstSentAt:'2026-12-01T10:00:00Z',requestCreatedAt:'2026-11-30T10:00:00Z'}]}});
 });
 const url='http://127.0.0.1:'+server.address().port;
 await page.goto(url);
 const button=page.getByRole('button',{name:'Rückruf erhalten',exact:true});
 await button.waitFor();await page.reload();await button.waitFor();
 await page.getByRole('button',{name:'Kunde wechseln'}).click();await button.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Kunde wechseln'}).click();await button.waitFor();
 await button.click();
 const popup=page.getByRole('dialog',{name:'Rückruf erhalten',exact:true});
 await popup.getByText('Hat das Gespräch mit dem Kunden stattgefunden?').waitFor();
 await popup.getByRole('button',{name:'Abbrechen'}).click();assert.equal(writes.length,0);
 await button.click();await page.keyboard.press('Escape');assert.equal(writes.length,0);
 conflict=true;await button.click();await popup.getByRole('button',{name:'Ja, Gespräch hat stattgefunden'}).click();
 await popup.getByRole('alert').waitFor();assert.equal(missed,true);
 await popup.getByRole('button',{name:'Abbrechen'}).click();conflict=false;
 await button.click();await page.screenshot({path:'/tmp/voice-callback-'+width+'.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await popup.getByRole('button',{name:'Ja, Gespräch hat stattgefunden'}).click();
 await popup.waitFor({state:'hidden'});await button.waitFor({state:'hidden'});
 await page.reload();await page.getByRole('button',{name:'Erreicht',exact:true}).waitFor();assert.equal(await button.count(),0);
 assert.equal(writes.length,2);assert.deepEqual(errors,[]);
 await page.close();console.log('PASS callback persistence, customer switch, confirmation, cancel, conflict and success',width);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
