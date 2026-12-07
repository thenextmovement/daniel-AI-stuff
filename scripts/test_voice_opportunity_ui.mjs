import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {rankLead} from '../src/lib/ops/voice-lead-ranking.ts';
const fixture={id:'fixture',customerId:'fixture',stage:3,listStatus:'active',firstSentAt:'2026-12-03T10:00:00Z',currency:'EUR',amount:1200,segment:'B2B',offerViews:12,intelligence:{industry:'Arztpraxis',researchStatus:'Automatisch recherchiert',previousOrders:1,previousRequests:2,sources:[]},opportunity:{days:[{days:1,probability:.09},{days:3,probability:.17},{days:5,probability:.24}],explanation:'9 % geschätzte Bestellchance in den nächsten 24 Stunden: Grundlage sind Branche, Betrag, Zeitverlauf und Kundenhistorie; belegte Kaufsignale erhöhen sie, frische Angebotsaufrufe erhöhen sie ebenfalls.',basis:'Kurze Zeitfenster und belegte Kaufabsicht zählen stärker.',factors:['Branche: Arztpraxis','Angebotsbetrag berücksichtigt'],limitations:['Statistische Schätzung, keine Zusage.'],communication:{status:'ready',summary:'Der Kunde möchte das Angebot nach der finalen Designfreigabe bestellen.',assessedAt:'2026-12-05T10:00:00Z',evidence:[{source:'E-Mail',at:'2026-12-04T10:00:00Z',quote:'Nach der letzten Designänderung möchten wir bestellen.'}]}}};
fixture.ranking=rankLead({activity:70,amountNet:1500,currency:'EUR',segment:'B2B',group:'Gesundheit, Fitness & Beauty',timing:50,communication:null});
const built=await build({stdin:{contents:`import React from'react';import{createRoot}from'react-dom/client';import{LeadInfo}from'./src/app/ops/voice-copilot/hot-leads';createRoot(document.getElementById('root')).render(<main><h1>Isolierte Vorschau</h1><LeadInfo lead={${JSON.stringify(fixture)}}/></main>);`,resolveDir:process.cwd(),loader:'tsx'},bundle:true,write:false,outdir:'/tmp/opportunity-preview',jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith('.js')).text,css=built.outputFiles.find(f=>f.path.endsWith('.css'))?.text||'';
const server=createServer((req,res)=>{res.setHeader('content-type',req.url==='/app.js'?'application/javascript':'text/html');res.end(req.url==='/app.js'?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font-family:Arial}${css}</style><div id="root"></div><script src="/app.js"></script>`);});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const browser=await chromium.launch();
try{for(const width of [390,1440]){
const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.goto('http://127.0.0.1:'+server.address().port);
const open=page.getByRole('button',{name:'Warum ist dieser Vorgang relevant?'}),dialog=page.getByRole('dialog',{name:'Warum dieser Vorgang?'});
await open.click();await dialog.getByText('So setzt sich die Priorität zusammen').waitFor();
await dialog.getByText('Angebotsaktivität · 50 %',{exact:true}).waitFor();await dialog.getByText('35 / 50 Punkte',{exact:true}).waitFor();await dialog.getByText('9 %',{exact:true}).waitFor();await dialog.getByText('In den nächsten 24 Stunden',{exact:true}).waitFor();await dialog.getByText(/9 % geschätzte Bestellchance/).waitFor();await dialog.getByText('B2B',{exact:true}).waitFor();
assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
await page.screenshot({path:'/tmp/voice-opportunity-'+width+'.png',fullPage:true});
await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
await open.click();await page.mouse.click(1,1);await dialog.waitFor({state:'hidden'});
await open.click();await dialog.getByText('Bewertung, Details & Quellen').click();
await dialog.getByText('Statistische Schätzung, keine Zusage.',{exact:true}).waitFor();
assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
await dialog.getByRole('button',{name:'Info schließen'}).click();await dialog.waitFor({state:'hidden'});
assert.deepEqual(errors,[]);await page.close();console.log('PASS opportunity popup: forecast, evidence, labels, no clipping, Escape/outside/close',width);
}}finally{await browser.close();await new Promise(r=>server.close(r));}
