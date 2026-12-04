import assert from 'node:assert/strict';
import {build} from 'esbuild';import{createServer}from'node:http';import{chromium}from'playwright';
const built=await build({stdin:{contents:`import React,{useState} from'react';import{createRoot}from'react-dom/client';import{HotLeads,LeadPlanner}from'./src/app/ops/voice-copilot/hot-leads';function App(){const[overdue,setOverdue]=useState(false);return <main><input aria-label="Überfällige Anfragen anzeigen" type="checkbox" checked={overdue} onChange={e=>setOverdue(e.target.checked)}/><HotLeads overdue={overdue} mode="inquiries" onSelect={()=>{}} busy={false} revision={0} finishedCall={null}/><HotLeads staffId='0f828912-0611-4c89-a8d5-89ff52a6c202' onSelect={()=>{}} busy={false} revision={0} finishedCall={null}/><LeadPlanner customerId="customer" requestId="request" revision={0} callStartedAt={null} onRecorded={()=>{}} onSaved={()=>{}}/></main>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/queue-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font-family:Arial}main{max-width:620px;margin:auto}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
const lead={id:'id',customerId:'customer',requestId:'request',canSchedule:true,stage:1,indicators:['open','open','open'],displayName:'Testkontakt',company:null,phone:'+4930123456',requestCreatedAt:'2026-11-29T10:00:00Z',sourceAt:'2026-12-01T10:00:00Z',revision:0,firstSentAt:null,latestSentAt:null,amount:null,score:null,reasons:["Anfrage eingegangen"],listStatus:null};
try{for(const width of [390,1440]){
const page=await browser.newPage({viewport:{width,height:900}});const writes=[],queries=[],errors=[];let fail=false;
page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',r=>{const req=r.request(),url=new URL(req.url());if(req.method()==='PATCH'){writes.push(req.postDataJSON());return r.fulfill(fail?{status:409,json:{error:'Bitte aktualisieren'}}:{json:{ok:true,state:{revision:1}}});}if(url.pathname.endsWith("/hot-leads"))queries.push(url.searchParams.toString());return r.fulfill({json:{ok:true,results:[url.searchParams.get("filter")?.startsWith("inquiries")?lead:{...lead,offerNumber:"A/N TEST",firstSentAt:"2026-12-04T10:35:00Z",latestSentAt:"2026-12-04T11:35:00Z",reasons:["Erstes Angebot gesendet"],score:{score:55}}],total:1,nextOffset:null}})});
await page.clock.install();
await page.goto(`http://127.0.0.1:${server.address().port}`);
const inquiry=page.getByRole('region',{name:'Anfragen',exact:true});await inquiry.getByRole('button',{name:'Ignorieren',exact:true}).waitFor();assert.equal(await inquiry.getByRole('button',{name:'Angerufen',exact:true}).count(),0);assert.equal(await inquiry.locator('time').innerText(),'29.11.2026');assert.equal(await inquiry.locator('time').count(),1);assert.equal(await inquiry.getByText('Anfrage eingegangen am 29.11.2026',{exact:true}).count(),1);assert.equal(await inquiry.locator('[aria-label="Score nicht verfügbar"]').count(),0);assert.equal(await inquiry.getByText('Anfrage vom:',{exact:true}).count(),0);
const beforeIdle=queries.length;await page.clock.runFor(125000);await page.evaluate(()=>{window.dispatchEvent(new Event("focus"));document.dispatchEvent(new Event("visibilitychange"));});await page.waitForTimeout(100);assert.equal(queries.length,beforeIdle,"No periodic or focus-triggered queue reload");
await inquiry.screenshot({path:`/tmp/voice-inquiry-compact-${width}.png`});
assert.equal(await page.getByRole('checkbox',{name:'Überfällige Anfragen anzeigen'}).isChecked(),false);assert.ok(queries.some(q=>new URLSearchParams(q).get('filter')==='inquiries'));
await Promise.all([page.waitForResponse(r=>r.url().includes('inquiries_overdue')),page.getByRole('checkbox',{name:'Überfällige Anfragen anzeigen'}).check()]);

const hot=page.getByRole('region',{name:'Hot-Leads',exact:true});
await hot.getByText('Angebot gesendet am (04.12.2026, 12:35 Uhr)',{exact:true}).waitFor();
assert.equal(await hot.getByText('AN gesendet am:',{exact:true}).count(),0);
assert.equal(await hot.getByText('Erstes Angebot gesendet',{exact:true}).count(),0);
const scoreBox=await hot.getByLabel('Angebots-Score 55 von 100',{exact:true}).boundingBox();
const imageBox=await hot.getByLabel('Keine Angebotsvorschau',{exact:true}).locator('..').boundingBox();
assert.ok(scoreBox.y>=imageBox.y+imageBox.height);assert.ok(Math.abs(scoreBox.x-imageBox.x)<2);
await hot.screenshot({path:`/tmp/voice-compact-offer-${width}.png`});
const menus=hot.locator('details'),summaries=hot.locator('summary');
await summaries.nth(0).click();await summaries.nth(1).click();assert.equal(await hot.locator('details[open]').count(),1);
assert.equal(await menus.nth(0).getAttribute('open'),null);
await inquiry.getByRole('status').click();assert.equal(await hot.locator('details[open]').count(),0);
await summaries.nth(2).focus();await page.keyboard.press('Enter');assert.equal(await hot.locator('details[open]').count(),1);
await page.keyboard.press('Escape');assert.equal(await hot.locator('details[open]').count(),0);assert.equal(await summaries.nth(2).evaluate(el=>el===document.activeElement),true);
await summaries.nth(0).click();await hot.getByRole('button',{name:'Heute verschickte Angebote',exact:true}).click();
await summaries.nth(1).click();
assert.equal(await hot.getByRole('button',{name:'Angebotsversand · neueste zuerst',exact:true}).evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
await hot.screenshot({path:`/tmp/voice-filters-${width}.png`});
const boxes=await summaries.evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return {top:r.top,height:r.height};}));
assert.equal(new Set(boxes.map(r=>r.top)).size,1);assert.equal(new Set(boxes.map(r=>r.height)).size,1);
await inquiry.getByRole('status').click();
for(const list of [inquiry,hot]){
 assert.equal(await list.getByRole('button',{name:'Angerufen',exact:true}).count(),0);
 const confirmation=list.getByRole('dialog',{name:'Vorgang ignorieren'}),before=writes.length;
 await list.getByRole('button',{name:'Ignorieren',exact:true}).click();await confirmation.waitFor();assert.equal(writes.length,before);
 await confirmation.getByRole('button',{name:'Abbrechen',exact:true}).click();assert.equal(writes.length,before);
 await list.getByRole('button',{name:'Ignorieren',exact:true}).click();await page.keyboard.press('Escape');assert.equal(writes.length,before);
 await list.getByRole('button',{name:'Ignorieren',exact:true}).click();await confirmation.getByRole('button',{name:'Ja, ignorieren',exact:true}).click();await confirmation.waitFor({state:'hidden'});assert.equal(writes.length,before+1);assert.equal(writes.at(-1).status,'ignored');
}
fail=true;await inquiry.getByRole('button',{name:'Ignorieren',exact:true}).click();const failedConfirm=inquiry.getByRole('dialog',{name:'Vorgang ignorieren'});await failedConfirm.getByRole('button',{name:'Ja, ignorieren',exact:true}).click();await failedConfirm.getByRole('alert').waitFor();assert.equal(await failedConfirm.isVisible(),true);await failedConfirm.getByRole('button',{name:'Abbrechen',exact:true}).click();fail=false;
await hot.locator('summary').first().click();await hot.getByRole('button',{name:'Heute verschickte Angebote',exact:true}).click();await page.waitForTimeout(100);assert.ok(queries.some(q=>new URLSearchParams(q).get('filter')==='offers_today'&&new URLSearchParams(q).get('sort')==='sent'));
for(const [label,filter] of [['Versendet: letzte 3 Tage','offers_3days'],['Versendet: letzte 7 Tage','offers_7days'],['Alle','today']]){
 await hot.locator('summary').first().click();
 await Promise.all([page.waitForResponse(r=>new URL(r.url()).searchParams.get('filter')===filter),hot.getByRole('button',{name:label,exact:true}).click()]);
 const q=new URLSearchParams(queries.at(-1));assert.equal(q.get('filter'),filter);assert.equal(q.get('status'),'all');assert.equal(q.get('age'),'all');
}
await hot.locator('summary').first().click();
await Promise.all([page.waitForResponse(r=>new URL(r.url()).searchParams.get('filter')==='called_today'),hot.getByRole('button',{name:'Heute angerufen',exact:true}).click()]);
await hot.getByText('1 heute angerufene Vorgänge',{exact:true}).waitFor();
assert.equal(new URLSearchParams(queries.at(-1)).get('staffId'),'0f828912-0611-4c89-a8d5-89ff52a6c202');
assert.equal(await hot.locator('summary').count(),1);
assert.equal(await hot.getByRole('button',{name:'Ignorieren',exact:true}).count(),0);
assert.equal(await hot.getByText('Neueste Anrufe zuerst',{exact:true}).count(),1);
await hot.screenshot({path:`/tmp/voice-called-today-${width}.png`});
await hot.locator('summary').first().click();
await Promise.all([page.waitForResponse(r=>new URL(r.url()).searchParams.get('filter')==='today'),hot.getByRole('button',{name:'Alle',exact:true}).click()]);
assert.equal(new URLSearchParams(queries.at(-1)).get('sort'),'priority');
const planner=page.getByRole('region',{name:'Nächsten Anruf planen',exact:true});assert.equal(await planner.locator('details').getAttribute('open'),null);await planner.locator('summary').click();
await planner.getByRole('button',{name:'Nicht erreicht',exact:true}).click();const popup=page.getByRole('dialog',{name:'Nicht erreicht – Wiedervorlage'});await popup.waitFor();assert.equal(writes.length,3);
await popup.getByRole('button',{name:'Abbrechen'}).click();assert.equal(writes.length,3);
for(const n of [1,2,3,7,14,30]){await planner.getByRole('button',{name:'Nicht erreicht',exact:true}).click();await popup.getByRole('button',{name:n===1?'In 1 Tag':`In ${n} Tagen`,exact:true}).click();await popup.waitFor({state:'hidden'});assert.equal(writes.at(-1).status,'not_reached');assert.equal(writes.at(-1).followup,'scheduled');assert.ok(writes.at(-1).dueDate);}
await planner.getByRole('button',{name:'Nicht erreicht',exact:true}).click();await popup.getByRole('button',{name:'Ignorieren',exact:true}).click();
const confirm=planner.getByRole('dialog',{name:'Vorgang ignorieren'}),beforeIgnore=writes.length;await confirm.waitFor();assert.equal(writes.length,beforeIgnore);
await confirm.getByRole('button',{name:'Abbrechen',exact:true}).click();assert.equal(writes.length,beforeIgnore);assert.equal(await popup.isVisible(),true);
await popup.getByRole('button',{name:'Ignorieren',exact:true}).click();await confirm.getByRole('button',{name:'Ja, ignorieren',exact:true}).click();await popup.waitFor({state:'hidden'});assert.equal(writes.length,beforeIgnore+1);assert.equal(writes.at(-1).followup,'ignored');
await planner.getByRole('button',{name:'Ignorieren',exact:true}).click();await confirm.waitFor();const beforeDirect=writes.length;await confirm.getByRole('button',{name:'Abbrechen',exact:true}).click();assert.equal(writes.length,beforeDirect);
await planner.getByRole('button',{name:'Ignorieren',exact:true}).click();await confirm.getByRole('button',{name:'Ja, ignorieren',exact:true}).click();await confirm.waitFor({state:'hidden'});assert.equal(writes.length,beforeDirect+1);assert.equal(writes.at(-1).status,'ignored');
fail=true;await planner.getByRole('button',{name:'Nicht erreicht',exact:true}).click();await popup.getByRole('button',{name:'In 1 Tag',exact:true}).click();await popup.getByRole('alert').waitFor();assert.equal(await popup.isVisible(),true);assert.equal(await popup.getByRole('button',{name:'In 1 Tag'}).isEnabled(),true);
await page.screenshot({path:`/tmp/voice-queue-${width}.png`,fullPage:true});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);await page.close();console.log('PASS queue filters and missed popup',width);
}}finally{await browser.close();await new Promise(r=>server.close(r))}
