import assert from "node:assert/strict";
import {build} from "esbuild";import {createServer} from "node:http";import {chromium} from "playwright";
const built=await build({stdin:{contents:`import React from "react";import{createRoot}from"react-dom/client";import styles from "./src/app/ops/voice-copilot/phone-central.module.css";import{StoreVisit}from"./src/app/ops/voice-copilot/store-visit";createRoot(document.getElementById("root")).render(<div className={styles.shell}><StoreVisit requestId="00000000-0000-4000-8000-000000000003" customerId="00000000-0000-4000-8000-000000000002" staffId={new URLSearchParams(location.search).get("staff")||"0f828912-0611-4c89-a8d5-89ff52a6c202"} onSaved={()=>window.saved=(window.saved||0)+1}/></div>);`,resolveDir:process.cwd(),loader:"tsx"},bundle:true,write:false,outdir:"/tmp/store-visit-preview",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'}});
const js=built.outputFiles.find(f=>f.path.endsWith(".js")).text,css=built.outputFiles.find(f=>f.path.endsWith(".css"))?.text||"";
const server=createServer((req,res)=>{res.setHeader("content-type",req.url==="/app.js"?"application/javascript":"text/html");res.end(req.url==="/app.js"?js:`<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font-family:Arial}${css}</style><div id="root"></div><script src="/app.js"></script>`)});await new Promise(r=>server.listen(0,"127.0.0.1",r));
const browser=await chromium.launch();
try{for(const width of [390,1440]){
 const page=await browser.newPage({viewport:{width,height:800}}),writes=[],errors=[];let fail=true;page.on("pageerror",e=>errors.push(e.message));
 await page.route("**/api/ops/customer-records/notes?*",r=>r.fulfill({json:{notes:[]}}));
 await page.route("**/api/ops/voice-phone/store-visits",r=>{writes.push(r.request().postDataJSON());return r.fulfill(fail?{status:503,json:{error:"Speichern unbestätigt"}}:{json:{id:writes.at(-1).id}})});
 await page.goto(`http://127.0.0.1:${server.address().port}`);
 await page.getByRole("button",{name:"Ladenbesucher",exact:true}).click();
 const dialog=page.getByRole("dialog",{name:"Ladenberatung erfassen"});await dialog.waitFor();assert.equal(await dialog.getByText(/30 Tagen|Jeder Abschluss/).count(),0);
 assert.equal(await dialog.getByLabel("Stunde",{exact:true}).locator("option").count(),24);
 assert.equal(await dialog.getByLabel("Minute",{exact:true}).locator("option").count(),60);
 await dialog.getByLabel("Jahr",{exact:true}).selectOption("2026");await dialog.getByLabel("Monat",{exact:true}).selectOption("12");await dialog.getByLabel("Tag",{exact:true}).selectOption("01");await dialog.getByLabel("Stunde",{exact:true}).selectOption("14");await dialog.getByLabel("Minute",{exact:true}).selectOption("05");
 assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));assert.ok(await dialog.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth}));
 await page.screenshot({path:`/tmp/store-visit-${width}.png`});
 await dialog.getByRole("button",{name:"Beratung speichern",exact:true}).click();await dialog.getByRole("alert").waitFor();fail=false;
 await dialog.getByRole("button",{name:"Beratung speichern",exact:true}).click();await page.getByRole("status").waitFor();assert.equal(await dialog.isVisible(),false);
 assert.equal(writes.length,2);assert.deepEqual(writes[0],writes[1],"retry uses same key/payload");assert.equal(writes[0].date,"2026-12-01");assert.equal(writes[0].hour,"14");assert.equal(writes[0].minute,"05");assert.equal(await page.evaluate(()=>window.saved),1);
 await page.getByRole("button",{name:"Ladenbesucher",exact:true}).click();await page.keyboard.press("Escape");assert.equal(await dialog.isVisible(),false);
 await page.goto(`http://127.0.0.1:${server.address().port}?staff=other`);assert.equal(await page.getByRole("button",{name:"Ladenbesucher",exact:true}).count(),0);assert.deepEqual(errors,[]);await page.close();console.log("PASS visit popup",width);
}}finally{await browser.close();await new Promise(r=>server.close(r))}
