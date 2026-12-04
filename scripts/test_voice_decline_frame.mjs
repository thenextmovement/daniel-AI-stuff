import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
const context={masterCustomerId:'22222222-2222-4222-8222-222222222222',requestId:'11111111-1111-4111-8111-111111111111',customer:{displayName:'Alexandra Beispiel-Langname',company:'Beispiel Lichtgestaltung GmbH',email:'alexandra.beispiel@example.test',phone:'+493012345678'},request:{title:'LED-Leuchtschild Empfang',description:'Warmes Weiß für den Empfangsbereich',status:'open',segment:'business',size:'120 cm',colors:['Warmweiß'],application:'Innenbereich',deliveryTime:null},offer:{source:'offers',offerId:'offer_test',offerNumber:'TEST-001',label:'LED-Leuchtschild',status:'SENT',viewedAt:null,acceptedAt:null,projectTitle:'Empfang',items:[],price:{amount:1190,currency:'EUR',taxBasis:'gross',asOf:null}},outlook:[],sourceStatus:{customerRecord:'ok',offer:'ok',outlook:'empty'}};
const built=await build({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import{PhoneCentral}from'./src/app/ops/voice-copilot/phone-central';createRoot(document.getElementById('root')).render(<PhoneCentral operatorName='Testmitarbeiter' onOperatorNameChange={()=>{}} selected={"+JSON.stringify(context)+"} onSelect={()=>{}} busy={true} status='' workspace='prepare' onWorkspaceChange={()=>{}} hints={[]} settings={null}><p>Gesprächsvorbereitung</p></PhoneCentral>);",resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/decline-frame',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:'<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}'+css+'</style><div id="root"></div><script src="/app.js"></script>')});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const width of [390,760,1100,1280,1440,1600]){
 const page=await browser.newPage({viewport:{width,height:1000}}),errors=[],writes=[];
 let lost=false,refreshes=0,queueReads=0,noteReads=0,overviewReads=0,failQueues=false;
 const clockStart=new Date("2026-12-04T12:00:00Z"); await page.clock.install({time:clockStart});
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.hostname!=='127.0.0.1')return r.abort();
  if(!u.pathname.startsWith('/api/'))return r.continue();
  if(u.pathname.endsWith('/decline')){
   if(r.request().method()==='POST'){writes.push(r.request().postDataJSON());lost=true;return r.fulfill({json:{ok:true,status:'LOST',queueCleanupConfirmed:true}});}
   return r.fulfill({json:{ok:true,offer:{offerId:'offer_test',offerNumber:'TEST-001',customerName:context.customer.company+' · '+context.customer.displayName,status:'SENT',updatedAt:'2026-12-03T10:00:00.000Z'}}});
  }
  assert.equal(r.request().method(),'GET','No unrelated writes');
  let data={ok:true,results:[],entries:[],brief:[],notes:[],calls:[],nextOffset:null,total:0};
  if(u.pathname.endsWith('/hot-leads')){if(u.searchParams.has('filter')){queueReads++;if(failQueues)return r.fulfill({status:503,json:{error:'Prüffehler'}});}if(lost)refreshes++;data={...data,total:0};}
  if(u.pathname.endsWith('/voice-phone'))data={ok:true,enabled:true,team:[],profile:{id:'0f828912-0611-4c89-a8d5-89ff52a6c202',displayName:'Fabienne Trapp',extension:'12'},browserCallingAvailable:false,mobileCallingAvailable:false};
  if(u.pathname.endsWith('/context')&&u.searchParams.get('overview')==='1')data={ok:true,context};
  if(u.pathname.endsWith('/notes')){noteReads++;data={notes:[{id:'note-test',note:noteReads>1?'Neue gemeinsame Notiz':'Vorherige Notiz',authorLabel:'Rahim • ops-session via example.test',createdAt:'2026-12-04T11:00:00Z'}]};}
  if(u.pathname.endsWith('/links'))data={links:{offer:'https://example.test/offer'}};
  if(u.pathname.endsWith('/orders'))data={count:0,totals:[],orders:[]};
  if(u.pathname.endsWith('/customer'))data={ok:true,customer:{customer_organization_id:'org',display_name:context.customer.displayName},organizations:[{id:'org',name:context.customer.company}],organizationManuallySet:false,emails:[],phones:[]};
  if(u.pathname.endsWith('/pilot'))data={enabled:false,ready:false,active:null};
  if(u.pathname.endsWith('/context')&&u.searchParams.get('history')==='1')data={...data,entries:[{id:'pending',kind:'call',occurred_at:'2026-12-04T11:00:00Z',subject:'Telefonat',placetel:{dispatch:'accepted',recording:'pending'}}]};
  if(u.pathname.endsWith('/overview')){overviewReads++;data={...data,summary:'Kunde interessiert sich für ein LED-Leuchtschild am Empfang. Angebot wurde versendet.',latest:null,email:0,phone:0};}
  return r.fulfill({json:data});
 });
 await page.goto('http://127.0.0.1:'+server.address().port);
 await page.waitForTimeout(500);assert.deepEqual(errors,[]);
 const initialReads=queueReads,initialOverviewReads=overviewReads;
 assert.equal(initialReads,2,"Initial staff identity must not restart the two queues");
 const headingBefore=await page.getByRole("heading",{name:"Telefonzentrale",exact:true}).boundingBox();
 const refreshBefore=await page.getByRole("button",{name:"Telefonzentrale aktualisieren",exact:true}).boundingBox();
 for(const name of ['Hot-Leads','Anfragen','Hot-Leads','Anfragen']){
  await page.getByRole('button',{name,exact:true}).click();
  await page.waitForTimeout(100);
  assert.equal(queueReads,initialReads,'Tab switch must retain queues: '+name);
 }
 await page.getByText('3 Tage',{exact:true}).waitFor();
 assert.ok(await page.getByRole("button",{name:"Anfragen",exact:true}).evaluate(el=>el.scrollWidth<=el.clientWidth+1),"Inquiry label fits its button");
 for(const [minutes,label] of [[5,'Vor 5 Min.'],[10,'Vor 10 Min.'],[15,'Vor 15 Min.'],[30,'Vor 30 Min.'],[61,'Über 1 Std.']]){
  await page.clock.setSystemTime(new Date(clockStart.getTime()+minutes*60_000+1000));
  await page.clock.runFor(30_000);
  await page.getByText(label,{exact:true}).waitFor();
  assert.equal(queueReads,initialReads,'Age display and phone identity polling must not fetch queues');
  assert.equal(overviewReads,initialOverviewReads,'Pending recording must not reload customer overview');
  const headingAfter=await page.getByRole('heading',{name:'Telefonzentrale',exact:true}).boundingBox();
  const refreshAfter=await page.getByRole('button',{name:'Telefonzentrale aktualisieren',exact:true}).boundingBox();
  assert.equal(headingAfter.y,headingBefore.y,'Heading remains fixed');assert.equal(refreshAfter.y,refreshBefore.y,'Refresh remains fixed');
  const labelBox=await page.getByText(label,{exact:true}).boundingBox();assert.ok(labelBox.x>=headingAfter.x+headingAfter.width&&labelBox.x+labelBox.width<=refreshAfter.x,'Hint stays between heading and button');
 }
 await page.screenshot({path:'/tmp/voice-refresh-age-'+width+'.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Age label overflow '+width);
 failQueues=true;
 await page.getByRole('button',{name:'Telefonzentrale aktualisieren',exact:true}).click();
 await page.waitForTimeout(200);
 await page.getByText('Über 1 Std.',{exact:true}).waitFor();
 assert.equal(queueReads,initialReads+2,'Manual refresh requests both queues');
 failQueues=false;
 await page.getByRole('button',{name:'Telefonzentrale aktualisieren',exact:true}).click();
 await page.waitForTimeout(200);
 assert.equal(queueReads,initialReads+4,'Retry refresh requests both queues');
 assert.equal(await page.getByText('Über 1 Std.',{exact:true}).count(),0,'Successful refresh resets age');
 const draft=page.getByRole('textbox',{name:'Gesprächsnotiz'});
 await draft.fill('Ungespeicherter Entwurf');
 const beforeCustomer=queueReads,beforeNotes=noteReads;
 await page.getByRole('button',{name:'Kundenakte aktualisieren',exact:true}).click();
 await page.waitForFunction(()=>document.body.innerText.includes('Neue gemeinsame Notiz'));
 await page.waitForTimeout(150);
 assert.equal(queueReads,beforeCustomer,'Customer refresh must not reload queues');
 assert.ok(noteReads>beforeNotes,'Customer refresh reloads notes');
 assert.equal(await draft.inputValue(),'Ungespeicherter Entwurf','Draft survives refresh');
 assert.ok(await page.getByRole('heading',{name:context.customer.displayName,exact:true}).count(),'Selected customer stays open');
 await page.getByText('Rahim ·', {exact:false}).first().waitFor();
 const button=page.getByRole('button',{name:'Kunde hat abgesagt',exact:true});await button.waitFor();
 await page.waitForTimeout(600);
 await page.screenshot({path:'/tmp/voice-decline-frame-'+width+'.png',fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Page overflow '+width);
 const box=await button.boundingBox();assert.ok(box&&box.x>=0&&box.x+box.width<=width,'Button in frame '+width);
 await button.click();const popup=page.getByRole('dialog',{name:'Absage bestätigen',exact:true});await popup.getByText('Angebot TEST-001').waitFor();
 assert.ok(await popup.locator('p').evaluateAll(ps=>ps.every(p=>parseFloat(getComputedStyle(p).fontSize)>=14)),'Readable dialog paragraphs');
 await popup.getByLabel('Absagegrund (optional)').fill('Kunde möchte das Projekt später fortsetzen.');
 await page.screenshot({path:'/tmp/voice-decline-dialog-'+width+'.png',fullPage:true});
 const bounds=await popup.boundingBox();assert.ok(bounds&&bounds.x>=0&&bounds.y>=0&&bounds.x+bounds.width<=width&&bounds.y+bounds.height<=1000,'Dialog in frame '+width);
 assert.ok(await popup.evaluate(d=>d.contains(document.activeElement)),'Focus inside dialog');
 await popup.getByRole('button',{name:'Absage bestätigen',exact:true}).evaluate(el=>{el.click();el.click();});
 await popup.waitFor({state:'hidden'});await page.waitForFunction(()=>document.body.innerText.includes('Angebot als verloren gespeichert.'));
 assert.equal(writes.length,1);assert.ok(refreshes>0,'Refresh canonical Hot Leads after confirmation');
 assert.deepEqual(errors,[]);await page.close();console.log('PASS full Telefonzentrale frame and decline',width);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
