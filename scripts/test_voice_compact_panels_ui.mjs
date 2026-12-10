import assert from 'node:assert/strict';
import {build} from 'esbuild';import{createServer}from'node:http';import{chromium}from'playwright';
const lead={id:'22222222-2222-4222-8222-222222222222',customerId:'11111111-1111-4111-8111-111111111111',requestId:'33333333-3333-4333-8333-333333333333',canSchedule:true,stage:2,indicators:['not_reached','open','open'],displayName:'Petra Beispiel',company:'Lichtwerk Studio',phone:'0301234567',sourceAt:'2026-12-01T10:00:00Z',requestCreatedAt:'2026-12-01T10:00:00Z',revision:0,firstSentAt:'2026-12-01T11:00:00Z',latestSentAt:null,amount:1240,currency:'EUR',offerNumber:'TEST-123',score:null,reasons:[],listStatus:null,requestTitle:'LED-Schriftzug für den Empfang'};
const thumbnail='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="190"><rect width="400" height="190" fill="#2c251b"/><text x="60" y="130" font-family="cursive" font-style="italic" font-size="105" fill="#ffe8a6">hello</text></svg>');
const context={masterCustomerId:lead.customerId,requestId:lead.requestId,customer:{displayName:lead.displayName,company:lead.company,phone:lead.phone,email:'test@example.invalid'},request:{title:lead.requestTitle,productType:'LED',description:'Synthetische Anfrage',colors:[]},offer:{thumbnailUrl:thumbnail,label:'hello',offerNumber:'TEST-123'},links:{offer:'https://example.invalid/angebot'},outlook:[],sourceStatus:{customerRecord:'ok',offer:'empty',outlook:'empty'}};
const built=await build({stdin:{contents:`import React,{useState} from'react';import{createRoot}from'react-dom/client';import{PhoneCentral}from'./src/app/ops/voice-copilot/phone-central';function App(){const[selected,setSelected]=useState(${JSON.stringify(context)});return <PhoneCentral selected={selected} onSelect={setSelected} operatorName="Testperson" onOperatorNameChange={()=>{}} busy={false} status="Bereit" workspace="prepare" onWorkspaceChange={()=>{}} hints={[]} settings={<p>Einstellungen</p>}>{null}</PhoneCentral>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/layout-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'synthetic-phone',setup(b){b.onResolve({filter:/^\.\/use-browser-phone$/},()=>({path:'phone',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`import {useEffect,useState} from 'react';export function useBrowserPhone(){const [call,setCall]=useState(null);useEffect(()=>{window.phoneMounts=(window.phoneMounts||0)+1;window.simulateCall=()=>setCall({id:'simulated',phone:'+4930123456',connected:true,state:'connected',transport:'browser',startedAt:new Date().toISOString(),customerId:'${lead.customerId}',requestId:'${lead.requestId}'});return()=>{window.phoneUnmounts=(window.phoneUnmounts||0)+1;};},[]);return {call,busy:!!call,allowed:true,registered:true,finish:()=>{window.phoneFinishes=(window.phoneFinishes||0)+1;setCall(null)},mute:()=>{},sendDigits:()=>{}}}`,resolveDir:process.cwd()}));}}]});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font-family:Arial}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const width of [1440,390]){
const page=await browser.newPage({viewport:{width,height:1000}});page.setDefaultTimeout(15000);let holdRefresh=false;const errors=[],writes=[],queries=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/api/**',async r=>{if(holdRefresh)await new Promise(resolve=>setTimeout(resolve,700));const req=r.request(),url=new URL(req.url());if(req.method()!=='GET'){writes.push(req.postDataJSON());return r.fulfill({json:{ok:true,state:{revision:1}}});}if(url.pathname.endsWith('/hot-leads'))queries.push(url.search);if(url.pathname.endsWith('/hot-leads'))return r.fulfill({json:{ok:true,results:[{...lead,listStatus:url.searchParams.get('filter')==='ignored'?'ignored':null}],total:1,nextOffset:null}});if(url.pathname==='/api/ops/voice-phone')return r.fulfill({json:{ok:true,enabled:true,team:[],profile:{id:'0f828912-0611-4c89-a8d5-89ff52a6c202',displayName:'Fabienne'},browserCallingAvailable:true}});if(url.pathname.endsWith('/pilot'))return r.fulfill({json:{enabled:true,ready:true,active:null,sipUsername:'',sipPassword:''}});if(url.pathname.endsWith('/overview'))return r.fulfill({json:{summary:'Warmweißes Neon-Schild für den Empfang. Lieferung in drei Wochen gewünscht. Entscheidung nach interner Abstimmung. '.repeat(12),latest:null,email:2,phone:1,notes:0}});if(url.pathname.endsWith('/context'))return r.fulfill({json:url.searchParams.has('history')?{entries:[{id:'sample-call',kind:'call',subject:'Anforderungen besprochen',detail:'Freigabe nach interner Abstimmung.',occurred_at:'2026-12-01T10:00:00Z'}],brief:[],nextOffset:null}:{ok:true,context}});if(url.pathname.endsWith('/links'))return r.fulfill({json:{links:{quentin:'https://example.invalid/quoting',inquiry:'https://example.invalid/anfrage',offer:'https://example.invalid/angebot'}}});if(url.pathname.endsWith('/notes'))return r.fulfill({json:{notes:[]}});return r.fulfill({status:503,json:{error:'Synthetisch nicht verfügbar'}})});
await page.goto(`http://127.0.0.1:${server.address().port}`);
await page.getByRole('button',{name:'In OPS anrufen',exact:true}).waitFor();
await page.getByRole('textbox',{name:'Gesprächsnotiz'}).fill('Ungespeicherte Notiz bleibt erhalten');
assert.equal(await page.getByRole('group',{name:'Ansicht vergleichen'}).count(),0);
await page.getByRole('img',{name:'Angebotsvorschau hello'}).waitFor();
await page.getByRole('button',{name:'Nicht erreicht',exact:true}).waitFor();
assert.equal(await page.locator('[data-header-design]').getAttribute('data-header-design'),'salbei');
assert.equal(await page.locator('[data-compact-panels=true]').count(),1);
await page.getByRole('heading',{name:'E-Mail- und Telefonverlauf'}).waitFor();
const overview=page.getByRole('complementary',{name:'Kundenübersicht'});
assert.ok(await overview.evaluate(el=>el.scrollHeight<=el.clientHeight+1),'Summary/history must not be clipped inside its card');
assert.ok(await overview.evaluate(el=>el.getBoundingClientRect().height>510),'Long summary expands the card');
const visitButton=page.getByRole('button',{name:'Ladenbesucher',exact:true});
await visitButton.waitFor();
assert.ok(await visitButton.evaluate(el=>el.getBoundingClientRect().top>document.querySelector('[class*=leadPlanner]').getBoundingClientRect().bottom),'Rare store visit action follows the call planner');
await page.screenshot({path:`/tmp/voice-compact-panels-ready-${width}.png`,fullPage:true});
if(width===1440){
 const heights={};
 for(const w of [1601,1600,1551,1550,1440,1280,1200,1199,1100]){
  await page.setViewportSize({width:w,height:1000});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Responsive overflow '+w);
  heights[w]=await page.locator('section[class*="callhead"]').evaluate(el=>el.getBoundingClientRect().height);
 }
 assert.ok(Math.abs(heights[1550]-heights[1551])<10,'No header jump at old 1550px breakpoint');
 assert.ok(heights[1280]<240,'Compact desktop customer header');
 await page.setViewportSize({width,height:1000});
 console.log('PASS responsive header',heights);
}
await page.evaluate(()=>{window.noteNode=document.querySelector('#voice-call-note');window.simulateCall()});
await page.getByRole('button',{name:'Auflegen',exact:true}).waitFor();
{
const id='compact';
assert.equal(await page.getByRole('textbox',{name:'Gesprächsnotiz'}).inputValue(),'Ungespeicherte Notiz bleibt erhalten');
assert.ok(await page.evaluate(()=>window.noteNode===document.querySelector('#voice-call-note')));
assert.equal(await page.getByRole('button',{name:'Auflegen',exact:true}).count(),1);
assert.equal(await page.evaluate(()=>window.phoneMounts),1);assert.equal(await page.evaluate(()=>window.phoneUnmounts||0),0);
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`Overflow ${id}/${width}`);
await page.screenshot({path:`/tmp/voice-compact-panels-${id}-${width}.png`,fullPage:true});
}
assert.equal(writes.length,0,'Rendering compact panels causes no writes');
await page.getByRole('button',{name:'Auflegen',exact:true}).click();assert.equal(await page.evaluate(()=>window.phoneFinishes),1);

await page.reload();
assert.equal(await page.getByRole('group',{name:'Ansicht vergleichen'}).count(),0);
await page.getByRole('button',{name:'Leads & Reminder',exact:true}).click();
const hot=page.getByRole('region',{name:'Leads & Reminder',exact:true});
await hot.locator('summary').first().click();
await hot.getByRole('button',{name:'Ignorierte',exact:true}).click();
await page.getByRole('button',{name:'Wieder aufnehmen',exact:true}).waitFor();

await hot.locator('article').first().scrollIntoViewIfNeeded();await hot.getByRole('img',{name:'Angebotsvorschau',exact:true}).waitFor();
const before=queries.length;
await page.getByRole('button',{name:/^Anfragen \(/}).click();
await page.getByRole('button',{name:'Leads & Reminder',exact:true}).click();
await page.waitForTimeout(150);
assert.equal(queries.length,before,'Tab switches must not refetch lists');
assert.ok((await hot.locator('summary').first().innerText()).includes('Ignorierte'));
assert.equal(await page.getByRole('button',{name:/aktualisieren/i}).count(),1);
await page.getByRole('textbox',{name:'Gesprächsnotiz'}).fill('Entwurf beim Aktualisieren');
holdRefresh=true;
const refresh=page.getByRole('button',{name:'Telefonzentrale aktualisieren'});
await refresh.click();
await page.locator('[class*="centralRefresh"]').getByRole('status').waitFor();
assert.equal(await refresh.getAttribute('aria-busy'),'true');
assert.equal(await refresh.isDisabled(),true);
assert.ok(await refresh.locator('svg').evaluate(el=>getComputedStyle(el).animationName!=='none'));
assert.equal(await hot.getByText('Wird aktualisiert …',{exact:true}).count(),0);
assert.equal(await hot.getByRole('status').innerText(),'1 ignorierte Einträge');
assert.equal(await page.getByRole('region',{name:'Anfragen',exact:true,includeHidden:true}).getByRole('status',{includeHidden:true}).innerText(),'1 offene Anfragen');
await page.screenshot({path:`/tmp/voice-refresh-${width}.png`,fullPage:true});
await page.waitForFunction(()=>document.querySelector('[aria-label="Telefonzentrale aktualisieren"]')?.getAttribute('aria-busy')==='false');
holdRefresh=false;assert.equal(await refresh.isEnabled(),true);
assert.equal(await page.locator('[class*="centralRefresh"]').getByRole('status').count(),0);
assert.equal(await page.getByRole('textbox',{name:'Gesprächsnotiz'}).inputValue(),'Entwurf beim Aktualisieren');
await page.getByRole('button',{name:/^Anfragen \(/}).click();
assert.equal(await page.getByRole('heading',{name:'Anfragen',exact:true}).count(),0);
const checkbox=page.getByRole('checkbox',{name:'Überfällige Anfragen anzeigen'});
assert.equal(await checkbox.isChecked(),false);
const tabBox=await page.getByRole('button',{name:/^Anfragen \(/}).boundingBox(),checkBox=await checkbox.boundingBox();
assert.ok(checkBox.x>=tabBox.x+tabBox.width&&Math.abs(checkBox.y-tabBox.y)<40,'Overdue checkbox is next to inquiry tab');
await Promise.all([page.waitForResponse(r=>r.url().includes('inquiries_overdue')),checkbox.check()]);
await page.screenshot({path:'/tmp/voice-list-controls-'+width+'.png',fullPage:true});
assert.deepEqual(errors,[]);await page.close();console.log('PASS classic header, compact panels, draft identity, call lifecycle, no writes',width);
 }
// The existing pilot controls and timer still work in the compact panel layout.
const page=await browser.newPage({viewport:{width:1440,height:1000}});const writes=[];const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const pilot={id:'44444444-4444-4444-8444-444444444444',staffId:'pilot-test',customerId:lead.customerId,requestId:lead.requestId,phone:lead.phone,state:'connected',createdAt:Date.now()-10000,answeredAt:Date.now()-5000,endedAt:null,talkSeconds:0,durationConfirmed:false,revision:0};
await page.route('**/api/**',r=>{const req=r.request(),url=new URL(req.url());
 if(req.method()!=='GET'){writes.push(req.postDataJSON());return r.fulfill({json:{call:{...pilot,state:'ended',endedAt:Date.now(),talkSeconds:6,durationConfirmed:true}}});}
 if(url.pathname==='/api/ops/voice-phone')return r.fulfill({json:{ok:true,enabled:true,team:[],profile:{id:'pilot-test',displayName:'Fabienne'},browserCallingAvailable:false}});
 if(url.pathname==='/api/ops/voice-phone/pilot')return r.fulfill({json:url.searchParams.has('id')?{call:pilot}:{enabled:true,ready:true,sipUsername:'synthetic',sipPassword:'synthetic',active:pilot}});
 if(url.pathname.endsWith('/hot-leads'))return r.fulfill({json:{ok:true,results:[lead],total:1,nextOffset:null}});
 if(url.pathname.endsWith('/notes'))return r.fulfill({json:{notes:[]}});
 return r.fulfill({status:503,json:{error:'Synthetisch nicht verfügbar'}});
});
await page.goto(`http://127.0.0.1:${server.address().port}`);
await page.getByRole('timer',{name:'Gesprächsdauer'}).waitFor();
await page.evaluate(()=>window.pilotAudio=document.querySelector('audio'));
{
 assert.ok(await page.evaluate(()=>window.pilotAudio===document.querySelector('audio')));
 assert.equal(await page.getByRole('button',{name:'Auflegen',exact:true}).count(),1);
 assert.equal(await page.getByRole('timer',{name:'Gesprächsdauer'}).count(),1);
}
assert.equal(writes.length,0,'Pilot switch must not stop or start a call');
await page.getByRole('button',{name:'Auflegen',exact:true}).click();
await page.getByText(/Gespräch beendet/).waitFor();
assert.deepEqual(writes.map(x=>x.action),['stop']);assert.deepEqual(errors,[]);
await page.close();console.log('PASS production pilot audio identity, active timer and exactly one explicit stop');
}finally{await browser.close();await new Promise(r=>server.close(r))}
