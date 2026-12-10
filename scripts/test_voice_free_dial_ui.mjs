import assert from 'node:assert/strict';
import {build} from 'esbuild';import{createServer}from'node:http';import{chromium}from'playwright';
const lead={id:'22222222-2222-4222-8222-222222222222',customerId:'11111111-1111-4111-8111-111111111111',requestId:'33333333-3333-4333-8333-333333333333',canSchedule:true,stage:2,indicators:['not_reached','open','open'],displayName:'Petra Beispiel',company:'Lichtwerk Studio',phone:'0301234567',sourceAt:'2026-12-01T10:00:00Z',requestCreatedAt:'2026-12-01T10:00:00Z',revision:0,firstSentAt:'2026-12-01T11:00:00Z',latestSentAt:null,amount:1240,currency:'EUR',offerNumber:'TEST-123',score:null,reasons:[],listStatus:null,requestTitle:'LED-Schriftzug für den Empfang'};
const thumbnail='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="190"><rect width="400" height="190" fill="#2c251b"/><text x="60" y="130" font-family="cursive" font-style="italic" font-size="105" fill="#ffe8a6">hello</text></svg>');
const context={masterCustomerId:lead.customerId,requestId:lead.requestId,customer:{displayName:lead.displayName,company:lead.company,phone:lead.phone,email:'test@example.invalid'},request:{title:lead.requestTitle,productType:'LED',description:'Synthetische Anfrage',colors:[]},offer:{thumbnailUrl:thumbnail,label:'hello',offerNumber:'TEST-123'},links:{offer:'https://example.invalid/angebot'},outlook:[],sourceStatus:{customerRecord:'ok',offer:'empty',outlook:'empty'}};
const built=await build({stdin:{contents:`import React,{useState} from'react';import{createRoot}from'react-dom/client';import{PhoneCentral}from'./src/app/ops/voice-copilot/phone-central';function App(){const[selected,setSelected]=useState(${JSON.stringify(context)});return <PhoneCentral selected={selected} onSelect={setSelected} operatorName="Testperson" onOperatorNameChange={()=>{}} busy={false} status="Bereit" workspace="prepare" onWorkspaceChange={()=>{}} hints={[]} settings={<p>Einstellungen</p>}>{null}</PhoneCentral>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/layout-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},plugins:[{name:'synthetic-sip',setup(b){b.onResolve({filter:/^sip.js/},()=>({path:'sip',namespace:'sipmock'}));b.onLoad({filter:/.*/,namespace:'sipmock'},()=>({loader:'js',contents:`export class SimpleUser{async connect(){}async disconnect(){}async hangup(){}async call(){window.sipCalls=(window.sipCalls||0)+1;}}`}));}},{name:'synthetic-phone',setup(b){b.onResolve({filter:/^\.\/use-browser-phone$/},()=>({path:'phone',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({loader:'js',contents:`import {useEffect,useState} from 'react';export function useBrowserPhone(){const [call,setCall]=useState(null);useEffect(()=>{window.phoneMounts=(window.phoneMounts||0)+1;window.simulateCall=()=>setCall({id:'simulated',phone:'+4930123456',connected:true,state:'connected',transport:'browser',startedAt:new Date().toISOString(),customerId:'${lead.customerId}',requestId:'${lead.requestId}'});return()=>{window.phoneUnmounts=(window.phoneUnmounts||0)+1;};},[]);return {call,busy:!!call,allowed:true,registered:true,finish:()=>{window.phoneFinishes=(window.phoneFinishes||0)+1;setCall(null)},mute:()=>{},sendDigits:()=>{}}}`,resolveDir:process.cwd()}));}}]});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font-family:Arial}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const width of [1440,390]){
 const page=await browser.newPage({viewport:{width,height:1000}});const errors=[],starts=[];let call=null;
 page.on('pageerror',e=>errors.push(e.message));
 await page.addInitScript(()=>{navigator.mediaDevices.getUserMedia=async()=>({getTracks:()=>[{stop(){}}]});});
 const contact={customerId:lead.customerId,requestId:lead.requestId,displayName:lead.displayName,company:lead.company,phone:'+4930987654',email:'synthetic@example.invalid'};
 await page.route('**/api/**',r=>{const req=r.request(),url=new URL(req.url());
  if(url.pathname.endsWith('/pilot')){
   if(req.method()==='POST'){const body=req.postDataJSON();if(body.action==='start')starts.push(body);call={...body,staffId:'synthetic',state:body.action==='stop'?'ended':'reserved',createdAt:Date.now(),answeredAt:null,talkSeconds:0};return r.fulfill({json:{call}});}
   return r.fulfill({json:url.search?{call}:{enabled:true,ready:true,sipUsername:'synthetic',sipPassword:'synthetic',active:null}});
  }
  if(url.pathname==='/api/ops/voice-phone')return r.fulfill({json:{ok:true,enabled:true,team:[],profile:{id:'synthetic',displayName:'Testperson'},browserCallingAvailable:false}});
  if(url.pathname.endsWith('/context')&&url.searchParams.has('directory'))return r.fulfill({json:{ok:true,results:[contact],nextOffset:null}});
  if(url.pathname.endsWith('/hot-leads'))return r.fulfill({json:{ok:true,results:[lead],total:1,nextOffset:null}});
  if(url.pathname.endsWith('/notes'))return r.fulfill({json:{notes:[]}});
  return r.fulfill({status:503,json:{error:'Synthetisch nicht verfügbar'}});
 });
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByRole('button',{name:'In OPS anrufen',exact:true}).waitFor();
 await page.getByRole('button',{name:'Wählen',exact:true}).click();
 const number=page.locator('input[type=tel]');await number.fill('030 1234567');
 await page.getByRole('button',{name:'In OPS anrufen',exact:true}).click();
 await page.waitForFunction(()=>window.sipCalls===1);
 assert.equal(starts[0].mode,'free');assert.equal(starts[0].customerId,null);assert.equal(starts[0].requestId,null);assert.equal(starts[0].phone,'+49301234567');
 assert.ok(await number.isDisabled());assert.ok(await page.getByRole('button',{name:'Kunden',exact:true}).isDisabled());
 await page.getByRole('button',{name:'Auflegen',exact:true}).click();
 await page.getByRole('textbox',{name:'Kunden suchen für Anrufzuordnung'}).fill('Petra');
 await page.getByRole('button',{name:/Petra Beispiel · Lichtwerk Studio/}).click();
 assert.equal(await number.inputValue(),'030 1234567');
 await page.screenshot({path:`/tmp/free-dial-${width}.png`,fullPage:true});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await page.getByRole('button',{name:'In OPS anrufen',exact:true}).click();
 await page.waitForFunction(()=>window.sipCalls===2);
 assert.equal(starts[1].customerId,lead.customerId);assert.equal(starts[1].requestId,null);assert.equal(starts[1].phone,'+49301234567');
 await page.getByRole('button',{name:'Auflegen',exact:true}).click();
 await page.getByRole('button',{name:'Zuordnung entfernen'}).click();
 await page.getByRole('button',{name:'Kunden',exact:true}).click();await page.getByRole('button',{name:'Wählen',exact:true}).click();
 assert.equal(await number.inputValue(),'');assert.equal(await page.getByRole('button',{name:'Zuordnung entfernen'}).count(),0);
 assert.deepEqual(errors,[]);await page.close();console.log('PASS free dial association, number isolation, active lock and reset',width);
}}finally{await browser.close();await new Promise(r=>server.close(r))}
