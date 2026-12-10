import assert from 'node:assert/strict';
import {build} from 'esbuild';import{createServer}from'node:http';import{chromium}from'playwright';
const built=await build({stdin:{contents:`import React,{useState} from'react';import{createRoot}from'react-dom/client';import{LeadPlanner}from'./src/app/ops/voice-copilot/hot-leads';function App(){const[revision,setRevision]=useState(0),[customer,setCustomer]=useState('one');return <main><button onClick={()=>setCustomer(customer==='one'?'two':'one')}>Kunde wechseln</button><LeadPlanner compact={new URLSearchParams(location.search).get("compact")==="true"} customerId={customer} requestId={customer} revision={revision} callStartedAt={null} onRecorded={()=>{}} onSaved={()=>setRevision(n=>n+1)}/></main>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/callback-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font-family:Arial}main{max-width:620px;margin:auto}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const compact of [false,true])for(const status of ['active','ignored','no_followup']){
 const page=await browser.newPage({viewport:{width:390,height:900}}),writes=[];
 await page.route('**/api/**',r=>{
  if(r.request().method()==='PATCH'){writes.push(r.request().postDataJSON());return r.fulfill({json:{ok:true,state:{status:writes.at(-1).status}}});}
  return r.fulfill({json:{ok:true,results:[{id:'one',requestId:'one',customerId:'one',canSchedule:true,stage:2,indicators:['reached','open','open'],listStatus:status,revision:1,sourceAt:'2026-12-01T10:00:00Z',firstSentAt:'2026-12-01T10:00:00Z'}]}});
 });
 await page.goto('http://127.0.0.1:'+server.address().port+'/?compact='+compact);
 const reached=page.getByRole('button',{name:'Erreicht',exact:true});
 await reached.waitFor({timeout:3000});assert.equal(await reached.isVisible(),true);
 assert.equal(await page.locator('details[open]').count(),0);
 await reached.click();await page.getByRole('status').waitFor();
 assert.equal(writes.at(-1).status,'reached');
 await page.getByRole('button',{name:'Nicht erreicht',exact:true}).click();
 const dialog=page.getByRole('dialog',{name:'Nicht erreicht – Wiedervorlage'});
 await dialog.getByRole('button',{name:'In 1 Tag',exact:true}).click();await dialog.waitFor({state:'hidden'});
 assert.equal(writes.at(-1).status,'not_reached');assert.equal(writes.at(-1).followup,'scheduled');
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.screenshot({path:'/tmp/call-outcomes-'+status+'-'+compact+'.png',fullPage:true});
 await page.close();console.log('PASS visible and actionable outcomes',status,compact);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
