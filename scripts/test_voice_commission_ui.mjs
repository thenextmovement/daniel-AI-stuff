import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const central=readFileSync("src/app/ops/voice-copilot/phone-central.tsx","utf8");
assert.match(central,/<CommissionPanel[^>]+\/>\s*<details ref={settingsRef}/);
import {build} from "esbuild";import {createServer} from "node:http";import {chromium} from "playwright";
const built=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{CommissionPanel}from'./src/app/ops/voice-copilot/commission-panel';const staff=new URLSearchParams(location.search).get('staff')||'0f828912-0611-4c89-a8d5-89ff52a6c202';createRoot(document.getElementById('root')).render(<CommissionPanel staffId={staff}/>);`,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,outdir:"/tmp/commission-preview",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith(".js")).text,css=built.outputFiles.find(f=>f.path.endsWith(".css"))?.text||"";
const server=createServer((req,res)=>{res.setHeader("content-type",req.url==="/app.js"?"application/javascript":"text/html");res.end(req.url==="/app.js"?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch();
try{for(const width of [390,1440]){
const page=await browser.newPage({viewport:{width,height:768}});let fail=false;
await page.route("**/api/ops/voice-phone/commission",r=>r.fulfill(fail?{status:503,json:{error:"Unavailable"}}:{json:{month:"2026-12",signNetCents:10000000,extrasNetCents:200000,creditedOffers:42,reviewOffers:1,commission:{totalCents:54000,signCents:52000,extraCents:2000},callCoverage:{totalRequests:50,calledRequests:35,allCalledRequests:40,manuallyConfirmedRequests:17,percent:70},nextGoal:110000,tiers:[[60000,0],[70000,75],[80000,150],[90000,225],[100000,520],[110000,620],[120000,720],[130000,820],[140000,920],[150000,1420],[160000,1520],[170000,1620],[180000,1720],[190000,1820],[200000,2350]],updatedAt:"2026-12-02T12:00:00Z"}}));
await page.goto(`http://127.0.0.1:${server.address().port}`);await page.getByRole("button",{name:"Meine Provision & Ziele"}).click();
await page.getByText("540,00 €",{exact:true}).waitFor();assert.equal(await page.getByRole("dialog").isVisible(),true);
assert.ok(await page.getByRole("dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"no horizontal overflow");assert.ok(await page.getByRole("dialog").evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth}),"dialog fits viewport");
assert.equal(await page.locator("tbody tr").count(),15);
assert.equal(await page.getByText("35 von 50 Anfragen angerufen",{exact:true}).count(),1);
assert.equal(await page.getByRole("progressbar",{name:"Anrufquote",exact:true}).getAttribute("aria-valuenow"),"70");
assert.equal(await page.getByText("17 davon manuell bestätigt · Ausnahme vom 01.12.2026",{exact:true}).count(),1);
assert.equal(await page.getByRole("region",{name:"Nächste Provisionsstufe",exact:true}).getByText("110.000,00 €",{exact:true}).count(),1);
assert.equal(await page.locator('tr[aria-current="step"]').count(),1);
assert.equal(await page.locator("details").getAttribute("open"),null);
assert.ok(await page.getByRole("dialog").evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}),"dialog fits height");
await page.screenshot({path:`/tmp/voice-commission-${width}.png`});
await page.keyboard.press("Escape");assert.equal(await page.getByRole("dialog").isVisible(),false);
fail=true;await page.getByRole("button",{name:"Meine Provision & Ziele"}).click();await page.getByRole("alert").waitFor();assert.equal(await page.getByText("540,00 €",{exact:true}).count(),1,"last confirmed value preserved");
await page.goto(`http://127.0.0.1:${server.address().port}?staff=other`);assert.equal(await page.getByRole("button",{name:"Meine Provision & Ziele"}).count(),0);
fail=false;
for(const staff of ["c618927b-6b4e-425d-917a-be72e7b905bf","0f828912-0611-4c89-a8d5-89ff52a6c201"]) {
 await page.goto(`http://127.0.0.1:${server.address().port}?staff=${staff}`);
 await page.getByRole("button",{name:"Fabiennes Provision & Ziele"}).click();
 await page.getByText("540,00 €",{exact:true}).waitFor();
 assert.equal(await page.getByRole("heading",{name:"Fabiennes Provision & Ziele"}).count(),1);
 await page.screenshot({path:`/tmp/fabienne-viewer-${width}.png`});
 await page.getByRole("button",{name:"Provisionsansicht schließen"}).click();
}
await page.close();console.log("PASS commission popup",width);
}}finally{await browser.close();await new Promise(r=>server.close(r))}
