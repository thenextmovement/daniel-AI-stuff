import assert from 'node:assert/strict';
import {build} from 'esbuild';import{createServer}from'node:http';import{chromium}from'playwright';
const lead={id:'22222222-2222-4222-8222-222222222222',customerId:'11111111-1111-4111-8111-111111111111',requestId:'33333333-3333-4333-8333-333333333333',canSchedule:true,stage:2,indicators:['not_reached','open','open'],displayName:'Petra Beispiel',company:'Lichtwerk Studio',phone:'+4930123456',sourceAt:'2026-12-01T10:00:00Z',requestCreatedAt:'2026-12-01T10:00:00Z',revision:0,firstSentAt:'2026-12-01T11:00:00Z',latestSentAt:null,amount:1240,currency:'EUR',offerNumber:'TEST-123',score:null,reasons:[],listStatus:'scheduled',dueDate:'2026-12-04',dueAt:'2026-12-04T10:30:00Z',buyer:{category:'B2B',label:'Agentur / Planer',emailType:'Private E-Mail',confirmed:true,highPotential:true},requestTitle:'LED-Schriftzug für den Empfang'};
const thumbnail='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="190"><rect width="400" height="190" fill="#2c251b"/><text x="60" y="130" font-family="cursive" font-style="italic" font-size="105" fill="#ffe8a6">hello</text></svg>');
const context={masterCustomerId:lead.customerId,requestId:lead.requestId,customer:{displayName:lead.displayName,company:lead.company,phone:lead.phone,email:'test@example.invalid'},request:{title:lead.requestTitle,productType:'LED',description:'Synthetische Anfrage',colors:[]},offer:{activity:{status:'ok',views:3,activeSeconds:125,lastActiveAt:'2026-12-04T10:00:00Z',pdfDownloads:1},thumbnailUrl:thumbnail,label:'hello',offerNumber:'TEST-123'},links:{offer:'https://example.invalid/angebot'},outlook:[],sourceStatus:{customerRecord:'ok',offer:'empty',outlook:'empty'}};
const built=await build({stdin:{contents:`import React,{useState} from'react';import{createRoot}from'react-dom/client';import{PhoneCentral}from'./src/app/ops/voice-copilot/phone-central';function App(){const[selected,setSelected]=useState(${JSON.stringify(context)});return <PhoneCentral selected={selected} onSelect={setSelected} operatorName="Testperson" onOperatorNameChange={()=>{}} busy={false} status="Bereit" workspace="prepare" onWorkspaceChange={()=>{}} hints={[]} settings={<p>Einstellungen</p>}>{null}</PhoneCentral>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/layout-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'synthetic-phone',setup(b){b.onResolve({filter:/^\.\/use-browser-phone$/},()=>({path:'phone',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`import {useEffect,useState} from 'react';export function useBrowserPhone(){const [call,setCall]=useState(null);useEffect(()=>{window.phoneMounts=(window.phoneMounts||0)+1;window.simulateCall=()=>setCall({id:'simulated',phone:'+4930123456',connected:true,state:'connected',transport:'browser',startedAt:new Date().toISOString(),customerId:'${lead.customerId}',requestId:'${lead.requestId}'});return()=>{window.phoneUnmounts=(window.phoneUnmounts||0)+1;};},[]);return {call,busy:!!call,allowed:true,registered:true,finish:()=>{window.phoneFinishes=(window.phoneFinishes||0)+1;setCall(null)},mute:()=>{},sendDigits:()=>{}}}`,resolveDir:process.cwd()}));}}]});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font-family:Arial}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const width of [1440,768,390]){
const page=await browser.newPage({viewport:{width,height:1000}});page.setDefaultTimeout(15000);let holdRefresh=false;const errors=[],writes=[],queries=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',async r=>{if(holdRefresh)await new Promise(resolve=>setTimeout(resolve,700));const req=r.request(),url=new URL(req.url());if(req.method()!=='GET'){writes.push(req.postDataJSON());return r.fulfill({json:{ok:true,state:{revision:1}}});}if(url.pathname.endsWith('/hot-leads'))queries.push(url.search);if(url.pathname.endsWith('/hot-leads'))return r.fulfill({json:{ok:true,results:[{...lead,listStatus:url.searchParams.get('filter')==='ignored'?'ignored':'scheduled'}],total:url.searchParams.get('filter')==='inquiries_overdue'?3:url.searchParams.get('filter')==='called_today'?0:1,nextOffset:null}});if(url.pathname==='/api/ops/voice-phone')return r.fulfill({json:{ok:true,enabled:true,team:[],profile:{id:'0f828912-0611-4c89-a8d5-89ff52a6c202',displayName:'Fabienne'},browserCallingAvailable:true}});if(url.pathname.endsWith('/overview'))return r.fulfill({json:{summary:'Warmweißes Neon-Schild für den Empfang. Lieferung in drei Wochen gewünscht. Entscheidung nach interner Abstimmung. '.repeat(12),latest:null,email:2,phone:1,notes:0}});if(url.pathname.endsWith('/context'))return r.fulfill({json:url.searchParams.has('history')?{entries:[{id:'sample-call',kind:'call',subject:'Anforderungen besprochen',detail:'Freigabe nach interner Abstimmung.',occurred_at:'2026-12-01T10:00:00Z'}],brief:[],nextOffset:null}:{ok:true,context}});if(url.pathname.endsWith('/links'))return r.fulfill({json:{links:{quentin:'https://example.invalid/quoting',inquiry:'https://example.invalid/anfrage',offer:'https://example.invalid/angebot'}}});if(url.pathname.endsWith('/notes'))return r.fulfill({json:{notes:[]}});return r.fulfill({status:503,json:{error:'Synthetisch nicht verfügbar'}})});
await page.clock.install({time:new Date('2026-12-04T12:00:00Z')});
await page.goto(`http://127.0.0.1:${server.address().port}`);

const inquiry=page.getByRole('button',{name:'Anfragen (1)',exact:true});
await inquiry.waitFor();
const hot=page.getByRole('button',{name:'Leads & Reminder',exact:true});
const book=page.getByRole('button',{name:'Telefonbuch öffnen',exact:true});
for(const tab of [inquiry,hot]){
 await tab.click();
 const a=await inquiry.boundingBox(),b=await hot.boundingBox(),c=await book.boundingBox();
 assert.ok(Math.abs(a.width-b.width)<1,'Tabs have equal width');
 assert.ok(Math.abs(a.y-b.y)<1&&Math.abs(a.y-c.y)<1,'All controls aligned');
 assert.equal(c.width,40,'Compact directory control');
 assert.equal(await tab.getAttribute('aria-pressed'),'true');
 if(tab===hot){await page.getByRole('region',{name:'Leads & Reminder',exact:true}).getByText('Rückruf vereinbart',{exact:true}).waitFor();await page.getByRole('region',{name:'Leads & Reminder',exact:true}).getByText('11:30 Uhr',{exact:false}).waitFor();}
 await page.getByLabel('Angebotsaktivität',{exact:true}).waitFor();
 await page.screenshot({path:'/tmp/contact-tabs-'+width+'-'+(tab===inquiry?'inquiries':'leads')+'.png',fullPage:true});
}
const notes=page.locator('textarea').first();await notes.fill('Nicht gespeicherter Gesprächsentwurf');
await page.evaluate(()=>window.simulateCall());
const countFilter=f=>queries.filter(q=>new URLSearchParams(q).get('filter')===f).length;
const initialInquiries=countFilter('inquiries'),initialLeads=countFilter('today');
await page.clock.fastForward(600_000);
await page.waitForFunction(()=>true);
await page.waitForTimeout(100);
assert.equal(countFilter('inquiries'),initialInquiries+1,'Hidden inquiries refresh after ten minutes');
assert.equal(countFilter('today'),initialLeads,'Hot leads do not poll every ten minutes');
assert.equal(await notes.inputValue(),'Nicht gespeicherter Gesprächsentwurf');
assert.equal(await hot.getAttribute('aria-pressed'),'true');
assert.equal(await page.evaluate(()=>window.phoneMounts),1);assert.equal(await page.evaluate(()=>window.phoneFinishes||0),0);
await page.clock.setSystemTime(new Date('2026-12-04T23:01:00Z'));
await page.clock.fastForward(60_000);await page.waitForTimeout(100);
assert.equal(countFilter('today'),initialLeads+1,'Hot leads reload at the Berlin day boundary');
await page.clock.fastForward(60_000);await page.waitForTimeout(100);
assert.equal(countFilter('today'),initialLeads+1,'Only once per Berlin day');
assert.equal(await notes.inputValue(),'Nicht gespeicherter Gesprächsentwurf');
assert.equal(await page.evaluate(()=>window.phoneMounts),1);
const before=queries.length;await inquiry.click();await hot.click();await inquiry.click();await page.waitForTimeout(100);assert.equal(queries.length,before);
const region=page.getByRole('region',{name:'Anfragen',exact:true});
await region.getByRole('checkbox',{name:'Überfällige Anfragen anzeigen'}).check();
await page.getByRole('button',{name:'Anfragen (3)',exact:true}).waitFor();
assert.equal(await region.getByRole('status').innerText(),'3 offene Anfragen');
await region.locator('summary').click();await region.getByRole('button',{name:'Heute angerufen',exact:true}).click();
await page.getByRole('button',{name:'Anfragen (0)',exact:true}).waitFor();
assert.equal(await region.getByRole('status').innerText(),'0 heute angerufene Vorgänge');
const listRequests=()=>queries.filter(q=>new URLSearchParams(q).has('filter')).length;const manualBefore=listRequests();await page.getByRole('button',{name:'Telefonzentrale aktualisieren',exact:true}).click();await page.waitForTimeout(100);assert.equal(listRequests(),manualBefore+2,'Manual refresh loads both lists');assert.equal(await notes.inputValue(),'Nicht gespeicherter Gesprächsentwurf');
assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);await page.close();console.log('PASS balanced tabs, filter counts, isolated 10-minute/day refresh, draft and call preserved',width);
}}finally{await browser.close();await new Promise(r=>server.close(r))}
