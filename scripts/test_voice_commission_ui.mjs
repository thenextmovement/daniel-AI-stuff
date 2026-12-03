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
const page=await browser.newPage({viewport:{width,height:768}});let fail=false;let reads=0;const writes=[],errors=[];page.on("request",r=>{if(r.method()!=="GET")writes.push(r.method());});page.on("pageerror",e=>errors.push(e.message));
await page.route("**/api/ops/voice-phone/commission",r=>{reads++;return r.fulfill(fail?{status:503,json:{error:"Unavailable"}}:{json:{month:"2026-12",signNetCents:10000000,extrasNetCents:200000,creditedOffers:42,reviewOffers:1,commission:{totalCents:62000,signCents:60000,extraCents:2000},callCoverage:{totalRequests:50,calledRequests:35,allCalledRequests:40,manuallyConfirmedRequests:17,percent:70},nextGoal:110000,tiers:[[60000,0],[70000,200],[80000,300],[90000,500],[100000,600],[110000,700],[120000,800],[130000,900],[140000,1000],[150000,1500],[160000,1600],[170000,1700],[180000,1800],[190000,1900],[200000,2430]],updatedAt:"2026-12-02T12:00:00Z"}});});
await page.goto(`http://127.0.0.1:${server.address().port}`);await page.getByRole("button",{name:"Meine Provision & Ziele"}).click();
await page.getByText("620,00 €",{exact:true}).waitFor();assert.equal(await page.getByRole("dialog").isVisible(),true);
assert.ok(await page.getByRole("dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"no horizontal overflow");assert.ok(await page.getByRole("dialog").evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth}),"dialog fits viewport");
assert.equal(await page.locator("tbody tr").count(),0);
assert.equal(await page.getByText("40 unterschiedliche Anfragen angerufen",{exact:true}).count(),1);
assert.equal(await page.getByText("35 neue Anfragen aus diesem Monat + 5 ältere Anfragen.",{exact:true}).count(),1);
assert.equal(await page.getByText("Von den 50 neu eingegangenen Anfragen dieses Monats hast du 35 angerufen.",{exact:true}).count(),1);
assert.equal(await page.getByRole("progressbar",{name:"Anrufquote",exact:true}).getAttribute("aria-valuenow"),"70");
assert.equal(await page.getByText("17 davon manuell bestätigt · Ausnahme vom 01.–03.12.2026",{exact:true}).count(),1);
assert.equal(await page.getByRole("region",{name:"Nächste Provisionsstufe",exact:true}).getByText("110.000,00 €",{exact:true}).count(),1);

assert.equal(await page.getByText("Beispiel-Provision berechnen",{exact:true}).evaluate(el=>el.parentElement.open),false);
assert.ok(await page.getByRole("dialog").evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}),"dialog fits height");
await page.screenshot({path:`/tmp/voice-commission-${width}.png`});
const planner=page.getByRole("region",{name:"Deine Provision planen"}),result=planner.getByRole("status",{name:"Beispielprovision"});
const sign=planner.getByRole("spinbutton",{name:"Schildumsatz netto",exact:true}),extras=planner.getByRole("spinbutton",{name:"Zusatzoptionen & Versand netto",exact:true});
assert.equal(await planner.isVisible(),false);
await page.getByText("Beispiel-Provision berechnen",{exact:true}).click();
assert.equal(await planner.isVisible(),true);
assert.equal(await result.getByText("440,00 €",{exact:false}).count(),1);
await sign.fill("84000");assert.equal(await result.getByText("390,00 €",{exact:false}).count(),1);
assert.equal(await result.getByText("1 % von 24.000,00 € über der Startschwelle",{exact:true}).count(),1);
assert.equal(await planner.getByText("90.000,00 € Schildumsatz",{exact:true}).count(),1);
await sign.fill("59999.99");assert.equal((await result.locator("strong").first().innerText()).replaceAll("\u00a0"," "),"0,00 € brutto");
await sign.fill("60000");assert.equal(await result.getByText("50,00 €",{exact:false}).count(),2);
await planner.getByRole("button",{name:"Schildumsatz netto um 1.000 Euro erhöhen",exact:true}).click();assert.equal(await sign.inputValue(),"61000");
await sign.fill("89123.45");await extras.fill("5123.45");assert.equal((await result.locator("strong").first().innerText()).replaceAll("\u00a0"," "),"442,46 € brutto");
await sign.blur();assert.equal(await sign.inputValue(),"89123.45","manual amount stays exact after blur");
await page.getByText("Beispiel-Provision berechnen",{exact:true}).click();await page.getByText("Beispiel-Provision berechnen",{exact:true}).click();assert.equal(await sign.inputValue(),"89123.45","collapse preserves plan");
const slider=planner.getByRole("slider",{name:"Schildumsatz netto planen",exact:true});assert.equal(await slider.getAttribute("step"),"1000");
await slider.fill("89000");await extras.fill("5000");assert.equal(await sign.inputValue(),"89000");
await slider.focus();await page.keyboard.press("ArrowRight");assert.equal(await sign.inputValue(),"90000");
await sign.fill("100000");await extras.fill("10000");assert.equal(await result.getByText("700,00 €",{exact:false}).count(),1);
await extras.fill("-1");assert.equal(await extras.getAttribute("aria-invalid"),"true");assert.equal((await result.locator("strong").first().innerText()).replaceAll("\u00a0"," "),"– brutto");
await extras.fill("");assert.equal((await result.locator("strong").first().innerText()).replaceAll("\u00a0"," "),"– brutto");
await extras.fill("500");await planner.getByRole("button",{name:"Zusatzoptionen & Versand netto um 1.000 Euro senken",exact:true}).click();assert.equal(await extras.inputValue(),"0");
await extras.fill("5000");await sign.fill("89000");
await planner.scrollIntoViewIfNeeded();
assert.ok(await page.getByRole("dialog").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"planner has no horizontal overflow");
await page.screenshot({path:`/tmp/voice-commission-planner-${width}.png`});
assert.equal(await page.getByRole("region",{name:"Aktuelle Provision",exact:true}).getByText("620,00 €",{exact:true}).count(),1,"simulation never changes actual commission");

await page.keyboard.press("Escape");assert.equal(await page.getByRole("dialog").isVisible(),false);
const readsBeforeReopen=reads;fail=true;await page.getByRole("button",{name:"Meine Provision & Ziele"}).click();await page.getByRole("alert").waitFor();assert.ok(reads>readsBeforeReopen,"reopening fetches fresh data");assert.equal(await page.getByText("620,00 €",{exact:true}).count(),1,"last confirmed value preserved");
await page.goto(`http://127.0.0.1:${server.address().port}?staff=other`);assert.equal(await page.getByRole("button",{name:"Meine Provision & Ziele"}).count(),0);
fail=false;
for(const staff of ["c618927b-6b4e-425d-917a-be72e7b905bf","0f828912-0611-4c89-a8d5-89ff52a6c201"]) {
 await page.goto(`http://127.0.0.1:${server.address().port}?staff=${staff}`);
 await page.getByRole("button",{name:"Fabiennes Provision & Ziele"}).click();
 await page.getByText("620,00 €",{exact:true}).waitFor();
 assert.equal(await page.getByRole("heading",{name:"Fabiennes Provision & Ziele"}).count(),1);
 await page.screenshot({path:`/tmp/fabienne-viewer-${width}.png`});
 await page.getByRole("button",{name:"Provisionsansicht schließen"}).click();
}
assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);await page.close();console.log("PASS commission popup",width);
}}finally{await browser.close();await new Promise(r=>server.close(r))}
