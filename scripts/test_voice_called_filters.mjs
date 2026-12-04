import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
const ids={Rahim:'c618927b-6b4e-425d-917a-be72e7b905bf',Daniel:'0f828912-0611-4c89-a8d5-89ff52a6c201',Fabienne:'0f828912-0611-4c89-a8d5-89ff52a6c202',Other:'other'};
const built=await build({stdin:{contents:`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{HotLeads}from'./src/app/ops/voice-copilot/hot-leads';function App(){const [id,setId]=useState('${ids.Rahim}');return <><select aria-label='Mitarbeiter' value={id} onChange={e=>setId(e.target.value)}>{Object.entries(${JSON.stringify(ids)}).map(([name,id])=><option key={id} value={id}>{name}</option>)}</select><HotLeads staffId={id} onSelect={()=>{}} busy={false} revision={0} finishedCall={null}/></>}createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/called-filters',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<style>${css}</style><div id='root'></div><script src='/app.js'></script>`)});await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{
 const page=await browser.newPage(),requests=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/api/**',r=>{assert.equal(r.request().method(),'GET');requests.push(new URL(r.request().url()));return r.fulfill({json:{results:[],total:0,nextOffset:null}})});
 await page.goto('http://127.0.0.1:'+server.address().port);await page.waitForTimeout(100);
 for(const name of ['Rahim','Daniel']){
  await page.getByLabel('Mitarbeiter').selectOption(ids[name]);await page.locator('details').first().locator('summary').click();
  await page.getByRole('button',{name:'Heute von Fabienne angerufen',exact:true}).click();await page.waitForTimeout(100);
  assert.equal(requests.at(-1).searchParams.get('filter'),'called_today');assert.equal(requests.at(-1).searchParams.get('staffId'),ids.Fabienne);
  await page.getByText('Neueste Anrufe zuerst',{exact:true}).waitFor();
  await page.locator('details').first().locator('summary').click();await page.getByRole('button',{name:'Heute angerufen',exact:true}).click();await page.waitForTimeout(100);
  assert.equal(requests.at(-1).searchParams.get('staffId'),ids[name]);
 }
 await page.locator('details').first().locator('summary').click();await page.getByRole('button',{name:'Heute von Fabienne angerufen',exact:true}).click();
 for(const name of ['Fabienne','Other']){
  await page.getByLabel('Mitarbeiter').selectOption(ids[name]);await page.waitForTimeout(100);
  assert.equal(await page.getByRole('button',{name:'Heute von Fabienne angerufen',exact:true,includeHidden:true}).count(),0);
  assert.equal(await page.locator('details').first().locator('summary').innerText(),'Heute angerufen');
  assert.equal(requests.at(-1).searchParams.get('staffId'),ids[name]);
 }
 assert.deepEqual(errors,[]);console.log('PASS Rahim/Daniel: own + Fabienne; Fabienne/other: own only; profile change resets; read-only');
}finally{await browser.close();await new Promise(r=>server.close(r));}
