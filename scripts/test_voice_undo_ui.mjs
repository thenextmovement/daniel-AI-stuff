import assert from 'node:assert/strict';
import {build} from 'esbuild';import{createServer}from'node:http';import{chromium}from'playwright';
const built=await build({stdin:{contents:`import React,{useState} from'react';import{createRoot}from'react-dom/client';import{HotLeads,LeadPlanner}from'./src/app/ops/voice-copilot/hot-leads';import{LeadUndo}from'./src/app/ops/voice-copilot/lead-undo';function App(){const[action,setAction]=useState(null),[revision,setRevision]=useState(0);const refresh=()=>setRevision(n=>n+1);return <main><h1>Telefonzentrale</h1><LeadUndo action={action} onUndone={()=>{setAction(null);refresh();}}/><HotLeads mode="inquiries" onSelect={()=>{}} busy={false} revision={revision} finishedCall={null} onActionSaved={setAction} onChanged={refresh}/><LeadPlanner customerId="customer" requestId="request" revision={revision} callStartedAt={null} onRecorded={()=>{}} onSaved={refresh} onActionSaved={setAction}/></main>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/queue-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font-family:Arial}main{max-width:620px;margin:auto}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();

const lead={id:'id',customerId:'customer',requestId:'request',canSchedule:true,stage:1,indicators:['open','open','open'],displayName:'Testkontakt',company:null,phone:'+4930123456',requestCreatedAt:'2026-12-01T10:00:00Z',sourceAt:'2026-12-01T10:00:00Z',revision:0,firstSentAt:null,latestSentAt:null,amount:null,score:null,reasons:['Anfrage eingegangen'],listStatus:null};
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:900}}),writes=[],errors=[];
 let status=null,version=0,lastAction=null,conflict=false,previewConflict=false;
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',r=>{
  const req=r.request(),url=new URL(req.url());
  if(req.method()==='PATCH'){
   const data=req.postDataJSON();writes.push(data);
   if(data.action==='undo'){
    assert.equal(data.actionId,lastAction.actionId);
    if(conflict)return r.fulfill({status:409,json:{error:'Dieser Eintrag wurde inzwischen geändert.',issues:['revision_conflict']}});
    status=null;version++;return r.fulfill({json:{ok:true,state:{undone:true}}});
   }
   status=data.followup||data.status;version++;lastAction=data;
   return r.fulfill({json:{ok:true,state:{revision:version}}});
  }
  if(url.searchParams.has('undoActionId')){
   assert.equal(url.searchParams.get('undoActionId'),lastAction.actionId);
   if(previewConflict)return r.fulfill({status:409,json:{error:'Dieser Eintrag wurde inzwischen geändert.',issues:['revision_conflict']}});
   return r.fulfill({json:{ok:true,preview:{revision:version,action:lastAction.status,followup:lastAction.followup||null,previousStatus:'active',previousDueDate:null,previousDueAt:null}}});
  }
  const results=url.searchParams.has('customerIds')||!status?[{...lead,listStatus:status,revision:version}]:[];
  return r.fulfill({json:{ok:true,results,total:results.length,nextOffset:null}});
 });
 await page.goto('http://127.0.0.1:'+server.address().port);
 const trigger=page.getByRole('button',{name:'Letzten Schritt rückgängig',exact:true});
 assert.equal(await trigger.isDisabled(),true);
 const inquiry=page.getByRole('region',{name:'Anfragen',exact:true});
 await inquiry.getByRole('button',{name:'Ignorieren',exact:true}).click();
 await inquiry.getByRole('button',{name:'Ja, ignorieren',exact:true}).click();
 await inquiry.getByText('Keine offenen Einträge für diese Filter.').waitFor();
 await trigger.click();
 const popup=page.getByRole('dialog',{name:'Letzten Schritt rückgängig machen',exact:true});
 await popup.getByText('Testkontakt',{exact:true}).waitFor();
 assert.match(await popup.innerText(),/Ignorieren/);assert.match(await popup.innerText(),/wieder offen/);
 assert.equal(writes.length,1);
 await popup.getByRole('button',{name:'Abbrechen'}).click();assert.equal(writes.length,1);
 await trigger.click();await popup.getByText('Testkontakt',{exact:true}).waitFor();
 await page.keyboard.press('Escape');assert.equal(writes.length,1);
 await trigger.click();
 await popup.getByRole('button',{name:'Ja, rückgängig machen'}).click();
 await inquiry.getByRole('button',{name:'Ignorieren',exact:true}).waitFor();
 assert.equal(writes.length,2);assert.equal(await trigger.isDisabled(),true);
 const planner=page.getByRole('region',{name:'Nächsten Anruf planen',exact:true});
 await planner.locator('summary').click();await planner.getByRole('button',{name:'Erreicht',exact:true}).click();
 await trigger.click();await popup.getByText('Testkontakt',{exact:true}).waitFor();
 assert.match(await popup.innerText(),/Erreicht/);
 // Conflict after preview: do not claim success or clear undo.
 conflict=true;await popup.getByRole('button',{name:'Ja, rückgängig machen'}).click();
 await popup.getByRole('alert').waitFor();assert.equal(await popup.isVisible(),true);assert.equal(status,'reached');
 await popup.getByRole('button',{name:'Abbrechen'}).click();conflict=false;
 previewConflict=true;await trigger.click();await popup.getByRole('alert').waitFor();assert.equal(await popup.getByRole('button',{name:'Ja, rückgängig machen'}).isDisabled(),true);
 await popup.getByRole('button',{name:'Abbrechen'}).click();previewConflict=false;
 await trigger.click();await popup.getByRole('button',{name:'Ja, rückgängig machen'}).click();
 await popup.waitFor({state:'hidden'});
 await planner.getByRole('button',{name:'Nicht erreicht',exact:true}).click();
 await page.getByRole('dialog',{name:'Nicht erreicht – Wiedervorlage'}).getByRole('button',{name:'In 1 Tag',exact:true}).click();
 await trigger.click();await popup.getByText('Testkontakt',{exact:true}).waitFor();assert.match(await popup.innerText(),/Nicht erreicht \+ Wiedervorlage planen/);
 await page.screenshot({path:'/tmp/voice-undo-'+width+'.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
 await popup.getByRole('button',{name:'Ja, rückgängig machen'}).click();await popup.waitFor({state:'hidden'});assert.equal(await trigger.isDisabled(),true);
 await page.close();console.log('PASS confirmed undo, cancel, conflict and compound step',width);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
