// Isolated browser test of the actual component. All API traffic is synthetic.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir=await mkdtemp(path.join(tmpdir(),'voice-daily-ui-'));
await build({stdin:{contents:`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{HotLeads}from'./src/app/ops/voice-copilot/hot-leads';function App(){const[busy,B]=useState(false),[revision,R]=useState(0);return <><button onClick={()=>B(!busy)}>Toggle call</button><button onClick={()=>R(x=>x+1)}>Refresh fixture</button><div style={{maxWidth:440}}><HotLeads busy={busy} revision={revision} onSelect={()=>{}}/></div></>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,jsx:'automatic',outfile:path.join(dir,'app.js'),define:{'process.env.NODE_ENV':'"production"'}});
const server=createServer(async(req,res)=>{try{if(req.url==='/app.js'||req.url==='/app.css'){res.setHeader('content-type',req.url.endsWith('css')?'text/css':'text/javascript');res.end(await readFile(path.join(dir,req.url.slice(1))));}else{res.setHeader('content-type','text/html');res.end('<html><head><link rel="stylesheet" href="/app.css"></head><body><div id="root"></div><script src="/app.js"></script></body></html>');}}catch{res.statusCode=500;res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true});
try{
 const context=await browser.newContext({viewport:{width:1100,height:900}});
 const page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install({time:new Date('2026-12-06T09:00:00Z')});
 const base={customerId:'customer',requestId:'request',displayName:'Fixture',company:null,email:'fixture@example.invalid',phone:null,phoneNumbers:[],requestTitle:'Synthetic inquiry',firstSentAt:null,requestCreatedAt:'2026-12-01T10:00:00Z',amount:100,currency:'EUR',segment:'B2B',sourceAt:'2026-12-01T10:00:00Z',offerNumber:null,reasons:[],priority:1,revision:0,dueDate:null,stage:1,indicators:['open','open','open'],overdueDays:1,needsPlanning:false,dueAt:null,listStatus:null,score:null,canSchedule:true,callbackKind:'unknown'};
 const all=Array.from({length:45},(_,i)=>({...base,id:String(i),displayName:'Lead '+i}));
 const callback={...base,id:'agreed',displayName:'Agreed callback',callbackKind:'agreed',listStatus:'scheduled',dueDate:'2026-12-06',callbackSource:'Telefon'};
 let rows=[...all,callback],requests=0;
 let active={day:'2026-12-06',ids:all.slice(0,20).map(x=>x.id),seen:all.slice(0,20).map(x=>x.id),callbacks:['agreed']},version=1,job=null;
 const current=()=>({active,version,job});
 function sync(fill=false){
  active.ids=active.ids.filter(id=>rows.some(r=>r.id===id));
  active.callbacks=rows.filter(r=>r.callbackKind==='agreed').map(r=>r.id);
  if(fill)for(const r of rows)if(active.ids.length<20&&!active.seen.includes(r.id)&&r.callbackKind!=='agreed'){active.ids.push(r.id);active.seen.push(r.id);}
 }
 await page.context().route('**/api/**',async route=>{
  const req=route.request();
  if(req.url().includes('daily-review')){
   if(req.method()==='POST'){
    const action=req.postDataJSON().action;
    if(action==='start'&&job?.status!=='checking')job={id:'shared-run',status:'checking',startedAt:'2026-12-06T09:00:00Z',finishedAt:null,done:0,total:180,error:null};
    if(action==='fill'){sync(true);version++;}
    if(action==='apply'){assert.equal(job.status,'ready');active={...active,ids:rows.filter(r=>r.callbackKind!=='agreed').slice(0,20).map(r=>r.id)};version++;job={...job,status:'applied'};}
   }
   await route.fulfill({json:{ok:true,...current()}});return;
  }
  requests++;sync();await route.fulfill({json:{ok:true,results:rows,total:rows.length,nextOffset:null,review:current()}});
 });
 await page.goto('http://127.0.0.1:'+server.address().port);
 const cards=page.locator('article'),fill=page.getByRole('button',{name:'Auf 20 auffüllen',exact:true});
 await page.getByText('20 von 20 Leads für heute + 1 vereinbarte Rückrufe',{exact:true}).waitFor();
 assert.equal(await cards.count(),21);assert.match(await cards.first().innerText(),/Agreed callback/);assert.equal(await fill.count(),0);
 rows=[...all.slice(1),callback];await page.getByText('Refresh fixture',{exact:true}).click();await fill.waitFor();assert.equal(await cards.count(),20);
 rows=[...all.slice(5).reverse(),callback];await page.getByText('Refresh fixture',{exact:true}).click();await page.getByText('15 von 20 Leads für heute + 1 vereinbarte Rückrufe',{exact:true}).waitFor();
 assert.match(await cards.nth(1).innerText(),/Lead 5\b/);
 const bottom=await fill.evaluate(el=>({button:el.getBoundingClientRect().top,last:document.querySelector('article:last-child').getBoundingClientRect().bottom}));assert.ok(bottom.button>=bottom.last);
 await fill.click();await page.getByText('20 von 20 Leads für heute + 1 vereinbarte Rückrufe',{exact:true}).waitFor();assert.equal(await cards.count(),21);assert.equal(await fill.count(),0);
 await page.getByRole('button',{name:/Alle anzeigen/}).click();assert.equal(await cards.count(),41);await page.getByText('Zur Tagesliste',{exact:true}).click();assert.equal(await cards.count(),21);
 await page.reload();await page.getByText('20 von 20 Leads für heute + 1 vereinbarte Rückrufe',{exact:true}).waitFor();assert.match(await cards.nth(1).innerText(),/Lead 5\b/);

 await page.getByRole('button',{name:'Tagesliste neu prüfen',exact:true}).click();
 await page.getByText('0 von 180 Vorgängen geprüft',{exact:true}).waitFor();
 job={...job,done:95};
 await page.reload();await page.getByText('95 von 180 Vorgängen geprüft',{exact:true}).waitFor();
 assert.match(await cards.nth(1).innerText(),/Lead 5\b/);
 const second=await page.context().newPage();
 await second.goto('http://127.0.0.1:'+server.address().port);
 await second.getByText('95 von 180 Vorgängen geprüft',{exact:true}).waitFor();
 const before=await cards.allTextContents();
 rows=[...all].reverse();
 job={...job,status:'ready',done:180,finishedAt:'2026-12-06T09:04:00Z'};
 await page.getByText('Toggle call',{exact:true}).click();
 await page.clock.fastForward(6000);
 const apply=page.getByRole('button',{name:'Neue Tagesliste übernehmen',exact:true});
 await apply.waitFor();assert.equal(await apply.isDisabled(),true);
 assert.deepEqual(await cards.allTextContents(),before);
 await second.reload();
 await second.getByRole('button',{name:'Neue Tagesliste übernehmen',exact:true}).click();
 await second.getByText('20 von 20 Leads für heute',{exact:true}).waitFor();
 await page.clock.fastForward(6000);
 assert.deepEqual(await cards.allTextContents(),before);
 await page.getByText('Toggle call',{exact:true}).click();
 await page.getByText('20 von 20 Leads für heute',{exact:true}).waitFor();
 assert.match(await cards.first().innerText(),/Lead 44\b/);

 // A completed morning job waits without an apply button. Server release also
 // keeps an already active call frozen until the call ends.
 const beforeMorning=await cards.allTextContents();
 job={...job,id:'morning',status:'ready',autoApplyAt:'2026-12-07T07:00:00Z'};
 await page.getByText('Toggle call',{exact:true}).click();
 await page.clock.fastForward(6000);
 await page.getByText('Morgenliste fertig · automatische Übernahme ab 08:00 Uhr.',{exact:true}).waitFor();
 assert.equal(await apply.count(),0);
 assert.deepEqual(await cards.allTextContents(),beforeMorning);
 rows=all;active={day:'2026-12-07',ids:all.slice(0,20).map(r=>r.id),seen:all.slice(0,20).map(r=>r.id),callbacks:[]};version++;job={...job,status:'applied'};
 await page.clock.fastForward(6000);
 assert.deepEqual(await cards.allTextContents(),beforeMorning);
 await page.getByText('Toggle call',{exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('article')?.textContent.includes('Lead 0'));
 assert.match(await cards.first().innerText(),/Lead 0\b/);
 await second.close();
 rows=[];await page.getByText('Refresh fixture',{exact:true}).click();await page.getByText('0 von 20 Leads für heute',{exact:true}).waitFor();assert.equal(await cards.count(),0);await fill.waitFor();
 rows=all;await page.getByText('Refresh fixture',{exact:true}).click();await page.clock.fastForward(1000);assert.equal(await cards.count(),0);
 await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 assert.deepEqual(errors,[]);
 console.log('PASS actual UI: button hidden at20/shown at19;15+5;callbacks;order;all view;reload;call freeze;shared progress;reload at95;explicit apply;second user apply during call;morning pending;automatic release frozen during call;empty list;mobile width');
}finally{await browser.close();await new Promise(r=>server.close(r));await rm(dir,{recursive:true,force:true});}
