import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
const fakeSip=`export class SimpleUser{async connect(){} async call(){window.dials=(window.dials||0)+1}async hangup(){window.hangups=(window.hangups||0)+1}async disconnect(){}}`;
const output=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{PilotPhone}from'./src/app/ops/voice-copilot/pilot-phone';const noop=()=>{};createRoot(document.getElementById('root')).render(<PilotPhone staffId="c618927b-6b4e-425d-917a-be72e7b905bf" customerId="test" requestId="test" phone="+4915904209999" disabled={false} onEnabled={noop} onBusy={noop}/>);`,resolveDir:process.cwd(),loader:'tsx'},plugins:[{name:'isolated-sip',setup(b){b.onResolve({filter:/^sip\.js/},()=>({path:'sip',namespace:'mock'}));b.onLoad({filter:/.*/,namespace:'mock'},()=>({contents:fakeSip,loader:'js'}));}}],bundle:true,write:false,outdir:'/tmp/pilot-ui',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=output.outputFiles.find(f=>f.path.endsWith('.js')).text;const css=output.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/bundle.js'?'application/javascript':'text/html');res.end(req.url==='/bundle.js'?js:`<style>${css}</style><div id="root"></div><script src="/bundle.js"></script>`);});await new Promise(r=>server.listen(0,'127.0.0.1',r));
const browser=await chromium.launch({headless:true,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
try{for(const scenario of ['confirmed','unconfirmed','cancel-pending','timer']){
 const page=await browser.newPage();let row=null,starts=0,stops=0,release;
 await page.route('**/api/ops/voice-phone/pilot*',async route=>{
  const body=route.request().postDataJSON();
  if(body?.action==='start'){starts++;row={...body,staffId:'test',deviceId:'test',phone:'+4915904209999',stage:'request',state:'reserved',answeredAt:null,endedAt:null,talkSeconds:0,durationConfirmed:false,revision:1};if(scenario==='cancel-pending')await new Promise(r=>release=r);return route.fulfill({json:{call:row}});}
  if(body?.action==='stop'){stops++;if(scenario==='unconfirmed')return route.fulfill({status:503,json:{error:'Nicht bestätigt'}});row={...row,state:'ended',talkSeconds:61,durationConfirmed:true};release?.();return route.fulfill({json:{call:row}});}
  if(route.request().url().includes('?id='))return route.fulfill({json:{call:row}});
  return route.fulfill({json:{enabled:true,ready:true,sipUsername:'test',sipPassword:'test',active:null}});
 });
 await page.goto(`http://127.0.0.1:${server.address().port}`);await page.getByRole('button',{name:'In OPS anrufen',exact:true}).click();
 if(scenario!=='cancel-pending')await page.waitForFunction(()=>window.dials===1);
 else {for(let n=0;!release&&n<100;n++)await new Promise(r=>setTimeout(r,20));assert.ok(release,'start request is pending');}
 if(scenario==='timer'){row={...row,state:'connected',answeredAt:Date.now()-62000};await page.getByRole('timer').waitFor();const before=await page.getByRole('timer').textContent();await page.waitForFunction(previous=>document.querySelector('[role=timer]')?.textContent!==previous,before);assert.match(before,/^01:0[2-9]$/);}
 await page.getByRole('button',{name:/^Auflegen/}).click();
 if(scenario==='unconfirmed'){await page.getByRole('alert').waitFor();assert.equal(await page.getByText(/Gespräch beendet/).count(),0);assert.equal(await page.getByRole('button',{name:/^Auflegen/}).count(),1);}
 else await page.getByText(/Gespräch beendet · 61 Sekunden bestätigt/).waitFor();
 assert.equal(starts,1);assert.equal(stops,1);assert.equal(await page.evaluate(()=>window.dials||0),scenario==='cancel-pending'?0:1);
 console.log('PASS pilot UI',scenario);await page.close();
}}finally{await browser.close();await new Promise(r=>server.close(r));}
