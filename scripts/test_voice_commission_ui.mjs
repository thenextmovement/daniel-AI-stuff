import assert from "node:assert/strict";
import {build} from "esbuild";import {createServer} from "node:http";import {chromium} from "playwright";
const built=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{CommissionPanel}from'./src/app/ops/voice-copilot/commission-panel';const staff=new URLSearchParams(location.search).has('other')?'other':'0f828912-0611-4c89-a8d5-89ff52a6c202';createRoot(document.getElementById('root')).render(<CommissionPanel staffId={staff}/>);`,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,outdir:"/tmp/commission-preview",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith(".js")).text,css=built.outputFiles.find(f=>f.path.endsWith(".css"))?.text||"";
const server=createServer((req,res)=>{res.setHeader("content-type",req.url==="/app.js"?"application/javascript":"text/html");res.end(req.url==="/app.js"?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch();
try{for(const width of [390,1440]){
const page=await browser.newPage({viewport:{width,height:1000}});let fail=false;
await page.route("**/api/ops/voice-phone/commission",r=>r.fulfill(fail?{status:503,json:{error:"Unavailable"}}:{json:{month:"2026-12",signNetCents:10000000,extrasNetCents:200000,creditedOffers:42,reviewOffers:1,commission:{totalCents:54000,signCents:52000,extraCents:2000},nextGoal:150000,tiers:[[60000,0],[100000,520],[150000,1420],[200000,2350]],updatedAt:"2026-12-02T12:00:00Z"}}));
await page.goto(`http://127.0.0.1:${server.address().port}`);await page.getByRole("button",{name:"Meine Provision & Ziele"}).click();
await page.getByText("540,00 €",{exact:true}).waitFor();assert.equal(await page.getByRole("dialog").isVisible(),true);
assert.ok(await page.getByRole("dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"no horizontal overflow");assert.ok(await page.getByRole("dialog").evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth}),"dialog fits viewport");
await page.screenshot({path:`/tmp/voice-commission-${width}.png`});
await page.keyboard.press("Escape");assert.equal(await page.getByRole("dialog").isVisible(),false);
fail=true;await page.getByRole("button",{name:"Meine Provision & Ziele"}).click();await page.getByRole("alert").waitFor();assert.equal(await page.getByText("540,00 €",{exact:true}).count(),1,"last confirmed value preserved");
await page.goto(`http://127.0.0.1:${server.address().port}?other`);assert.equal(await page.getByRole("button",{name:"Meine Provision & Ziele"}).count(),0);
await page.close();console.log("PASS commission popup",width);
}}finally{await browser.close();await new Promise(r=>server.close(r))}
