import test from "node:test";
import assert from "node:assert/strict";
import {Window,type HTMLButtonElement,type HTMLInputElement,type HTMLSelectElement,type HTMLElement as HappyHTMLElement} from "happy-dom";
import {mountPreview} from "../src/ui/dhl-preview-view.js";
import {draft,offer} from "./fixtures/dhl-preview.js";
test.beforeEach(t=>{(t as import("node:test").TestContext).mock.timers.enable({apis:["Date"],now:new Date("2026-11-27T08:00:00Z")});});
import type {Preview} from "../src/dhl-preview.js";
test("form renders address as text, requires selection, confirms only versioned ID and clears on update",async()=>{
 const window=new Window();const doc=window.document;const root=doc.createElement("main");doc.body.append(root);
 const calls:unknown[]=[];
 const view=mountPreview(root as unknown as HTMLElement,async(args)=>{calls.push(args);return {status:"preview_confirmed",booked:false}});
 const p:Preview={id:"p1",version:1,expiresAt:Date.now()+600000,mode:"preview",draft:{...draft,receiver:{...draft.receiver,name:"<img src=x onerror=alert(1)>"}},offers:[offer],warnings:[]};
 view.render(p);
 assert.equal(root.querySelector("img"),null);
 assert.ok(root.textContent.includes("<img src=x onerror=alert(1)>"));
 assert.ok(root.textContent.includes("40 × 30 × 20 cm"));
 const button=root.querySelector<HTMLButtonElement>(".confirm-preview")!;assert.equal(button.disabled,true);
 const radio=root.querySelector('input[type="radio"]')! as any;
 radio.click(); assert.equal(button.disabled,false);button.click();
 await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls,[{previewId:"p1",version:1,offerId:"fixture-offer",pickup:{readyByTime:"10:00",closeTime:"18:30",location:"Frontdoor",instructions:"Bitte mit LKW"}}]);
 assert.ok(root.textContent.includes("Test bestätigt, nichts gebucht"));
 view.render({...p,version:2,offers:[]});assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 assert.equal(root.querySelectorAll('input[type="radio"]:checked').length,0);
 view.dispose(); window.happyDOM.abort();
});
test("stale errors, expired rates and impossible success do not appear confirmed",async()=>{
 const w=new Window();const root=w.document.createElement("main");
 const view=mountPreview(root as unknown as HTMLElement,async()=>({booked:true}));
 view.render({id:"x",version:1,expiresAt:Date.now()+60000,mode:"preview",draft,offers:[offer],warnings:[]});
 (root.querySelector('input[type="radio"]') as any).click();root.querySelector<HTMLButtonElement>(".confirm-preview")!.click();
 await new Promise(r=>setImmediate(r));
 assert.ok(!root.textContent.includes("Test bestätigt, nichts gebucht"));
 view.render({id:"x",version:2,expiresAt:0,mode:"preview",draft,offers:[offer],warnings:[]});
 (root.querySelector('input[type="radio"]') as any).click();assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 view.dispose(); w.happyDOM.abort();
});
test("DHL destination-local delivery time is preserved independently of browser timezone",()=>{
 const w=new Window();const root=w.document.createElement("main");
 const view=mountPreview(root as unknown as HTMLElement,async()=>({booked:false,status:"preview_confirmed"}));
 view.render({id:"p",version:1,expiresAt:Date.now()+10000,mode:"preview",draft,offers:[{...offer,deliveryDate:"2026-11-30T09:00:00"}],warnings:[]});
 assert.equal(root.querySelector(".delivery-day")!.textContent,"Montag, 30.11.");
 assert.equal(root.querySelector(".delivery-time")!.textContent,"bis 09:00 Uhr");
 view.dispose();w.happyDOM.abort();
});

test("pickup window validates order and can be omitted when the driver already comes",async(t)=>{
 const w=new Window();const root=w.document.createElement("main");w.document.body.append(root);const calls:any[]=[];
 const view=mountPreview(root as unknown as HTMLElement,async args=>{calls.push(args);return {booked:false,status:"preview_confirmed"};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});
 view.render({id:"p",version:1,expiresAt:Date.now()+60000,mode:"preview",draft,offers:[{...offer,deliveryDate:"2026-11-30T23:59:00"}],warnings:[]});
 assert.equal(root.querySelector(".delivery-time")!.textContent,"Tagesende");
 (root.querySelector('input[type="radio"]') as any).click();
 const selects=root.querySelectorAll<HTMLSelectElement>('select[aria-label^="Abholzeit"]');selects[1]!.value="09:00";selects[1]!.dispatchEvent(new w.Event("change"));
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 (root.querySelector('input[type="checkbox"]') as any).click();
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,false);assert.equal(selects[1]!.disabled,true);
 root.querySelector<HTMLButtonElement>(".confirm-preview")!.click();await new Promise(r=>setImmediate(r));assert.equal(calls[0].pickup,undefined);
 view.dispose();w.happyDOM.abort();
});

test("inline editors reprice changed data and discard the previous selection; cancel and errors preserve draft",async(t)=>{
 const w=new Window();const root=w.document.createElement("main");w.document.body.append(root);
 const calls:any[]=[];let fail=false;
 const p:Preview={id:"edit",version:1,expiresAt:Date.now()+60000,mode:"preview",draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>({booked:false,status:"preview_confirmed"}),async args=>{calls.push(args);if(fail)throw Error("DHL nicht erreichbar");return {...p,version:2,draft:args.draft,offers:[{...offer,id:"new-offer"}]};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 (root.querySelector('input[type="radio"]') as any).click();
 (root.querySelector('[aria-label="Lieferadresse bearbeiten"]') as any).click();
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 assert.equal(root.querySelector<HTMLInputElement>('input[type="radio"]')!.disabled,true);
 root.querySelector<HTMLInputElement>('[name="city"]')!.value="Potsdam";
 root.querySelector(".card:not(.relabel-reference) form")!.dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));await new Promise(r=>setImmediate(r));
 assert.equal(calls[0].draft.receiver.city,"Potsdam");assert.deepEqual(calls[0].previous,{previewId:"edit",version:1});
 assert.equal(draft.receiver.city,"Berlin");assert.equal(root.querySelector(".card:not(.relabel-reference) form"),null);
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 assert.equal(root.querySelector<HTMLInputElement>('input[type="radio"]')!.value,"new-offer");
 (root.querySelector('[aria-label="Paketdaten bearbeiten"]') as any).click();
 root.querySelector<HTMLInputElement>('[name="0-lengthCm"]')!.value="120";
 root.querySelector<HTMLInputElement>('[name="0-weightKg"]')!.value="9.5";
 fail=true;root.querySelector(".card:not(.relabel-reference) form")!.dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));await new Promise(r=>setImmediate(r));
 assert.equal(calls[1].draft.parcels[0].lengthCm,120);assert.equal(calls[1].draft.parcels[0].weightKg,9.5);
 assert.ok(root.textContent.includes("DHL nicht erreichbar"));assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 const cancel=Array.from(root.querySelectorAll("button")).find(b=>b.textContent==="Abbrechen"&&!b.hidden)!;cancel.click();
 assert.equal(root.querySelector(".card:not(.relabel-reference) form"),null);assert.ok(root.textContent.includes("40 × 30 × 20 cm"));
});
test('live booking needs separate human confirmation showing price; review alone never books',async()=>{
 const w=new Window();const root=w.document.createElement('main');w.document.body.append(root);let booked=0,reviewed=0;const downloads:any[]=[];
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('preview only');},undefined,{
 review:async()=>{reviewed++;return {confirmationToken:'secret',expiresAt:Date.now()+60000,offer,warning:'Kostenpflichtige Buchung'};},
 book:async()=>{booked++;return {booked:true,trackingNumber:'1234567890',reference:'ORDER-1',labelCount:2};},label:async(reference,index)=>{downloads.push({reference,index});if(index===1)throw Error('download failed');},track:async()=>({}),
 });
 view.render({id:'p',version:1,expiresAt:Date.now()+60000,mode:'preview',bookingEnabled:true,draft:{...draft,bookingDetails:{reference:'ORDER-1',description:'LED sign'}},offers:[offer],warnings:[]});
 (root.querySelector('input[type="radio"]') as any).click();root.querySelector<HTMLButtonElement>('.confirm-preview')!.click();await new Promise(r=>setImmediate(r));
 assert.equal(reviewed,1);assert.equal(booked,0);assert.equal(downloads.length,0);assert.ok(root.textContent.includes('42,50'));assert.ok(root.textContent.includes('Versanddaten bestätigen'));
 const approve=root.querySelector<HTMLButtonElement>('.booking-review .confirm-preview')!;approve.click();approve.click();await new Promise(r=>setImmediate(r));assert.equal(booked,1);assert.ok(root.textContent.includes('1234567890'));assert.ok(root.textContent.includes('PDF herunterladen'));
 assert.deepEqual(downloads,[{reference:'ORDER-1',index:0},{reference:'ORDER-1',index:1}]);
 assert.match(root.textContent,/Download an Codex übergeben/);assert.match(root.textContent,/Download nicht bestätigt/);
 Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(b=>b.textContent==='PDF herunterladen 2')!.click();await new Promise(r=>setImmediate(r));
 assert.equal(downloads.length,3);assert.equal(booked,1);
 view.dispose();w.happyDOM.abort();
});

test("pickup defaults to today; changing date and start reprices before confirmation",async(t)=>{
 const w=new Window();const root=w.document.createElement("main");w.document.body.append(root);
 const calls:any[]=[];const confirms:any[]=[];
 const p:Preview={id:"schedule",version:1,expiresAt:Date.now()+600000,mode:"preview",bookingEnabled:true,draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async args=>{confirms.push(args);return {booked:false,status:"preview_confirmed"};},async args=>{
  calls.push(args);return {...p,version:2,draft:args.draft,offers:[{...offer,id:"repriced",shippingDate:args.draft.shippingDates[0]}]};
 });t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 assert.equal(root.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked,true);
 const date=root.querySelector<HTMLSelectElement>('[aria-label="Abholdatum"]');assert.ok(date);assert.equal(date.value,"2026-11-27");
 const dates=root.querySelector<HTMLSelectElement>('select[aria-label="Abholdatum"]')!;
 assert.equal(dates.options.length,14);assert.equal(dates.options[13].value,"2026-12-10");
 assert.match(dates.options[0].textContent!,/Fr.*27\.11\.2026/);
 assert.match(dates.options[3].textContent!,/Mo.*30\.11\.2026/);
 assert.match(dates.options[4].textContent!,/Di.*01\.12\.2026/);
 (root.querySelector('input[type="radio"]') as any).click();
 date.value="2026-11-30";date.dispatchEvent(new w.Event("change"));await new Promise(r=>setImmediate(r));
 const start=root.querySelector('[aria-label="Abholzeit von"]') as any;start.value="11:30";start.dispatchEvent(new w.Event("change"));
 const end=root.querySelector('[aria-label="Abholzeit bis"]') as any;end.value="17:30";end.dispatchEvent(new w.Event("change"));
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,2);
 assert.equal(root.querySelector<HTMLInputElement>('input[type="radio"]')!.disabled,false);
 assert.deepEqual(calls[1].draft.shippingDates,["2026-11-30T11:30:00+01:00"]);
 assert.deepEqual(calls[0].previous,{previewId:"schedule",version:1});
 assert.equal((root.querySelector('[aria-label="Abholdatum"]') as any).value,"2026-11-30");
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 (root.querySelector('input[type="radio"]') as any).click();
 root.querySelector<HTMLButtonElement>(".confirm-preview")!.click();await new Promise(r=>setImmediate(r));
 assert.deepEqual(confirms[0].pickup,{readyByTime:"11:30",closeTime:"17:30",location:"Frontdoor",instructions:"Bitte mit LKW"});
});
test("opening selects the earliest DHL-reported available pickup including Saturday",async(t)=>{
 t.mock.timers.setTime(new Date("2026-11-27T17:00:00Z").getTime());
 const w=new Window(),root=w.document.createElement("main");w.document.body.append(root);let calls=0;
 const saturday={...offer,id:"sat",shippingDate:"2026-11-28T10:00:00+01:00",pickupWindow:{earliest:"10:00",latest:"14:30",cutoff:"2026-11-28T12:00:00",available:true}};
 const monday={...saturday,id:"mon",shippingDate:"2026-11-30T10:00:00+01:00",pickupWindow:{...saturday.pickupWindow,cutoff:"2026-11-30T16:00:00"}};
 const p:Preview={id:"future",version:1,expiresAt:Date.now()+600000,mode:"preview",draft:{...draft,shippingDates:[saturday.shippingDate,monday.shippingDate]},offers:[monday,offer,saturday],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error("no confirmation");},async()=>{calls++;throw Error("No refresh needed");});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);await new Promise(r=>setImmediate(r));
 assert.equal(calls,0);assert.equal(root.querySelector<HTMLSelectElement>('[aria-label="Abholdatum"]')!.value,"2026-11-28");
 assert.equal(root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!.value,"10:00");
 assert.equal(root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit bis"]')!.value,"14:30");
 assert.equal(root.querySelector<HTMLInputElement>('input[type="radio"]')!.disabled,false);
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
});

test("failed repricing blocks stale confirmation and allows retry without booking",async(t)=>{
 const w=new Window();const root=w.document.createElement("main");w.document.body.append(root);let fail=true;let booked=0;
 const p:Preview={id:"failure",version:1,expiresAt:Date.now()+60000,mode:"preview",draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{booked++;return {};},async args=>{if(fail)throw Error("DHL nicht erreichbar");return {...p,version:2,draft:args.draft,offers:[{...offer,id:"retry",shippingDate:args.draft.shippingDates[0]}]};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 (root.querySelector('input[type="radio"]') as any).click();
 const start=root.querySelector('[aria-label="Abholzeit von"]') as any;start.value="11:00";start.dispatchEvent(new w.Event("change"));
 root.querySelector<HTMLButtonElement>(".refresh-rates")!.click();await new Promise(r=>setImmediate(r));
 assert.match(root.textContent,/DHL nicht erreichbar/);assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 assert.equal(root.querySelector<HTMLInputElement>('input[type="radio"]')!.disabled,true);assert.equal(booked,0);
 fail=false;root.querySelector<HTMLButtonElement>(".refresh-rates")!.click();await new Promise(r=>setImmediate(r));
 assert.equal(root.querySelector<HTMLInputElement>('input[type="radio"]')!.value,"retry");assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,false);
});
test("late opening keeps today instead of silently scheduling tomorrow",async(t)=>{
 t.mock.timers.setTime(new Date("2026-11-27T22:50:00Z").getTime());
 const w=new Window();const root=w.document.createElement("main");let calls=0;
 const view=mountPreview(root as unknown as HTMLElement,async()=>({}),async()=>{calls++;throw Error("must not refresh invalid window");});
 t.after(()=>{view.dispose();w.happyDOM.abort();});
 view.render({id:"late",version:1,expiresAt:Date.now()+60000,mode:"preview",draft,offers:[offer],warnings:[]});await new Promise(r=>setImmediate(r));
 assert.equal((root.querySelector('[aria-label="Abholdatum"]') as any).value,"2026-11-27");assert.equal(calls,0);
 assert.equal(root.querySelector<HTMLButtonElement>(".refresh-rates")!.disabled,true);
});

test("delivery date filters earlier, later and unknown offers and explicitly adopts alternative pickup",async(t)=>{
 const w=new Window();const root=w.document.createElement('main');w.document.body.append(root);const calls:any[]=[];const confirms:any[]=[];
 const p:Preview={id:'deadline',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async a=>{confirms.push(a);return {booked:false,status:'preview_confirmed'};},async a=>{calls.push(a);return {...p,version:2,draft:a.draft,offers:a.draft.shippingDates.flatMap((date:string,i:number)=>[{...offer,id:date,shippingDate:date,deliveryDate:'2026-12-02T23:59:00'},{...offer,id:'early'+i,shippingDate:date,deliveryDate:'2026-12-01T23:59:00'},{...offer,id:'late'+i,shippingDate:date,deliveryDate:'2026-12-10T09:00:00'},{...offer,id:'unknown'+i,shippingDate:date}])};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const deadline=root.querySelector<HTMLInputElement>('[aria-label="Zustellung am"]');assert.ok(deadline);
 deadline.value='2026-12-02';deadline.dispatchEvent(new w.Event('change'));
 root.querySelector<HTMLButtonElement>('.refresh-rates')!.click();await new Promise(r=>setImmediate(r));
 assert.equal(calls.length,1);assert.equal(calls[0].draft.shippingDates.length,3);
 assert.equal(root.querySelectorAll('input[type="radio"]').length,3);
 assert.equal((root.querySelector('[aria-label="Abholdatum"]') as any).value,'2026-11-27');
 assert.match(root.textContent,/Andere Abholung nötig/);
 const choices=root.querySelectorAll<HTMLInputElement>('input[type="radio"]');choices[2]!.click();
 assert.equal((root.querySelector('[aria-label="Abholdatum"]') as any).value,'2026-12-01');
 assert.match(root.textContent,/Abholung geändert/);
 root.querySelector<HTMLButtonElement>('.confirm-preview')!.click();await new Promise(r=>setImmediate(r));
 assert.equal(confirms[0].offerId,'2026-12-01T10:00:00+01:00');
 deadline.value='2026-11-28';deadline.dispatchEvent(new w.Event('change'));
 assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,true);
});

test("deadline comparison errors keep confirmation blocked and empty results never change pickup",async(t)=>{
 const w=new Window();const root=w.document.createElement('main');let fail=true;let confirms=0;
 const p:Preview={id:'deadline-error',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[{...offer,deliveryDate:'2026-11-28T12:00:00'}],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{confirms++;return {};},async a=>{if(fail)throw Error('DHL nicht erreichbar');return {...p,version:2,draft:a.draft,offers:[]};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const deadline=root.querySelector<HTMLInputElement>('[aria-label="Zustellung am"]')!;deadline.value='2026-12-01';deadline.dispatchEvent(new w.Event('change'));
 root.querySelector<HTMLButtonElement>('.refresh-rates')!.click();await new Promise(r=>setImmediate(r));
 assert.equal(root.querySelectorAll('input[type="radio"]').length,0);
 assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,true);assert.equal(confirms,0);
 fail=false;root.querySelector<HTMLButtonElement>('.refresh-rates')!.click();await new Promise(r=>setImmediate(r));
 assert.equal(root.querySelectorAll('input[type="radio"]').length,0);assert.match(root.textContent,/Kein Angebot/);
 assert.equal((root.querySelector('[aria-label="Abholdatum"]') as any).value,'2026-11-27');
 assert.equal(deadline.value,'2026-12-01');
});

test("delivery date button beside heading opens calendar and selection automatically refreshes prices",async(t)=>{
 const w=new Window();const root=w.document.createElement('main');w.document.body.append(root);let calls=0;
 const p:Preview={id:'calendar',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('must not confirm');},async a=>{calls++;return {...p,version:2,draft:a.draft,offers:[{...offer,amount:19.95,deliveryDate:'2026-11-30T12:00:00'}]};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const button=Array.from(root.querySelectorAll<HTMLButtonElement>('legend button')).find(b=>b.textContent==='Zustelldatum ändern');assert.ok(button);assert.equal(root.querySelector('legend')!.firstElementChild,button);button.click();
 (root.querySelector('[aria-label="Nächster Monat"]') as any).click();assert.match(root.querySelector('.calendar-heading')!.textContent,/Dezember 2026/);
 (root.querySelector('[aria-label="Vorheriger Monat"]') as any).click();assert.match(root.querySelector('.calendar-heading')!.textContent,/November 2026/);
 const calendar=root.querySelector<HappyHTMLElement>('.delivery-calendar')!;assert.equal(calendar.hidden,false);
 (calendar.querySelector('[data-date="2026-11-30"]') as any).click();await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);assert.equal(root.querySelector<HappyHTMLElement>('.delivery-calendar')!.hidden,true);
 assert.match(root.textContent,/19,95/);assert.match(root.textContent,/30.11.2026/);
});

test('pickup defaults are editable, clearing survives repricing and chat can override them',async(t)=>{
 const w=new Window();const root=w.document.createElement('main');w.document.body.append(root);let updated:any;let confirmed:any;
 const p:Preview={id:'pickup-details',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async a=>{confirmed=a;return {booked:false,status:'preview_confirmed'};},async a=>{updated={...p,version:2,draft:a.draft};return updated;});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const location=root.querySelector<HTMLSelectElement>('[aria-label="Abholort"]')!;const instructions=root.querySelector<HTMLInputElement>('[aria-label="Abholhinweis"]')!;
 assert.equal(location.value,'Frontdoor');assert.equal(instructions.value,'Bitte mit LKW');
 location.value='Backdoor';instructions.value='';root.querySelector<HTMLButtonElement>('.refresh-rates')!.click();await new Promise(r=>setImmediate(r));
 assert.deepEqual(updated.draft.pickupPreferences,{location:'Backdoor',instructions:''});assert.equal(instructions.value,'');assert.equal(location.value,'Backdoor');
 root.querySelector<HTMLInputElement>('input[name="offer"]')!.click();root.querySelector<HTMLButtonElement>('.confirm-preview')!.click();await new Promise(r=>setImmediate(r));
 assert.equal(confirmed.pickup.instructions,'');assert.equal(confirmed.pickup.location,'Backdoor');
 view.render({...updated,version:3,draft:{...updated.draft,pickupPreferences:{location:'Reception',instructions:'Bitte klingeln'}}});
 assert.equal(location.value,'Reception');assert.equal(instructions.value,'Bitte klingeln');
});

test("sender editor updates only the sender and requires a fresh tariff selection",async(t)=>{
 const w=new Window();const root=w.document.createElement("main");w.document.body.append(root);
 const calls:any[]=[];const p:Preview={id:"sender",version:1,expiresAt:Date.now()+60000,mode:"preview",draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error("Must not book");},async args=>{calls.push(args);return {...p,version:2,draft:args.draft};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 root.querySelector<HTMLInputElement>('input[type="radio"]')!.click();
 const edit=root.querySelector<HTMLButtonElement>('[aria-label="Absender bearbeiten"]');assert.ok(edit);edit.click();
 root.querySelector<HTMLInputElement>('[name="line0"]')!.value="Andere Straße 12";
 root.querySelector(".card:not(.relabel-reference) form")!.dispatchEvent(new w.Event("submit",{bubbles:true,cancelable:true}));await new Promise(r=>setImmediate(r));
 assert.deepEqual(calls[0].draft.shipper.addressLines,["Andere Straße 12"]);
 assert.deepEqual(calls[0].draft.receiver,draft.receiver);
 assert.equal(root.querySelector<HTMLButtonElement>(".confirm-preview")!.disabled,true);
 assert.ok(root.textContent.includes("Andere Straße 12"));
});

test('incoming DHL suffix and Shopify association remain visible after automatic time repricing',async(t)=>{
 const w=new Window();const root=w.document.createElement('main');let booked=0;
 const p:Preview={id:'relabel',version:1,expiresAt:Date.now()+600000,mode:'preview',draft:{...draft,relabel:{shopifyOrderId:'gid://shopify/Order/1',orderName:'#NEONT1',incomingTrackingNumber:'1234500012',source:'photo'}},offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{booked++;return {};},async args=>({...p,version:2,draft:args.draft,offers:[{...offer,shippingDate:args.draft.shippingDates[0]!}]}));
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 assert.match(root.querySelector('.relabel-reference')!.textContent,/#NEONT1/);
 const start=root.querySelector('[aria-label="Abholzeit von"]') as any;start.value='14:00';start.dispatchEvent(new w.Event('change'));await new Promise(r=>setImmediate(r));
 assert.match(root.querySelector('.relabel-reference')!.textContent,/Aufdruck: \.\.\.00012/);
 assert.equal(root.querySelector<HTMLInputElement>('input[type="radio"]')!.disabled,false);assert.equal(booked,0);
});

test('optional Trello DHL field is prefilled, editable and clearable with versioned updates and no booking',async(t)=>{
 const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);let fail=false;const calls:any[]=[];
 const p:Preview={id:'optional',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('No confirmation expected');},async args=>{calls.push(args);if(fail)throw Error('Testfehler');return {...p,version:(args.previous?.version??0)+1,draft:args.draft};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const input=()=>root.querySelector<HTMLInputElement>('[aria-label="Trello-DHL-Nummer"]')!;
 const save=()=>root.querySelector<HTMLButtonElement>('.relabel-reference button[type=submit]')!;
 const change=(value:string)=>{input().value=value;input().dispatchEvent(new w.Event('input'));};
 const submit=async()=>{root.querySelector('.relabel-reference form')!.dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setImmediate(r));};
 assert.equal(input().value,'');assert.equal(input().required,false);
 change('123');assert.equal(save().disabled,true);assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,true);
 change('1234500012');assert.equal(input().disabled,false);await submit();
 assert.equal(calls[0].draft.relabel.incomingTrackingNumber,'1234500012');assert.equal(calls[0].draft.relabel.source,'user');assert.equal(input().value,'1234500012');
 assert.match(root.textContent,/Aufdruck: \.\.\.00012/);
 fail=true;change('1234500099');await submit();assert.match(root.textContent,/Testfehler/);assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,true);
 fail=false;await submit();assert.equal(input().value,'1234500099');
 change('');await submit();assert.equal(calls.at(-1).draft.relabel,undefined);assert.equal(input().value,'');assert.match(root.textContent,/ohne zusätzlichen Aufdruck/);
 (root.querySelector('input[type=radio]') as any).click();assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,false);
});

test('correcting the pickup end time resumes repricing and makes cards selectable',async(t)=>{
 const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);let calls=0;
 const p:Preview={id:'window-recovery',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('No booking expected');},async args=>{calls++;return {...p,version:2,draft:args.draft,offers:[{...offer,id:'updated-window',shippingDate:args.draft.shippingDates[0]!}]};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const start=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!,end=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit bis"]')!;
 end.value='18:00';start.value='18:00';start.dispatchEvent(new w.Event('change'));await new Promise(r=>setImmediate(r));
 assert.equal(calls,0);assert.match(root.querySelector('.status')!.textContent,/Abholzeit bis muss nach/);
 end.value='18:30';end.dispatchEvent(new w.Event('change'));await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);const radio=root.querySelector<HTMLInputElement>('input[type=radio]')!;assert.equal(radio.disabled,false);radio.click();assert.equal(radio.checked,true);assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,false);
});

test('changing pickup end from 18 to 16 preserves valid selection and recovers from an empty window',async(t)=>{
 const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);let calls=0;
 const p:Preview={id:'end-change',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('No booking expected');},async args=>{calls++;return {...p,version:2,draft:args.draft,offers:[{...offer,shippingDate:args.draft.shippingDates[0]!}]};});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const start=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!,end=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit bis"]')!;
 end.value='16:00';end.dispatchEvent(new w.Event('change'));
 let radio=root.querySelector<HTMLInputElement>('input[type=radio]')!;radio.click();assert.equal(radio.checked,true);assert.equal(calls,0);
 start.value='16:00';start.dispatchEvent(new w.Event('change'));await new Promise(r=>setImmediate(r));assert.equal(radio.disabled,true);assert.match(root.querySelector('.status')!.textContent,/Endzeit später/);
 end.value='18:00';end.dispatchEvent(new w.Event('change'));await new Promise(r=>setImmediate(r));assert.equal(calls,1);
 radio=root.querySelector<HTMLInputElement>('input[type=radio]')!;radio.click();assert.equal(radio.checked,true);assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,false);
});

test('empty tariff retries show loading and completion, then recover with selectable offers',async(t)=>{
 const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);let calls=0;let finish:(value:Preview)=>void=()=>{};let pending:any;
 const p:Preview={id:'empty-retry',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('Must not book');},async args=>{calls++;pending=args;return new Promise<Preview>(resolve=>{finish=resolve;});});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const refresh=()=>root.querySelector<HTMLButtonElement>('.refresh-rates')!;
 for(let i=0;i<3;i++){
  refresh().click();assert.match(refresh().textContent,/werden geladen/);assert.equal(refresh().disabled,true);
  finish({...p,version:i+2,draft:pending.draft,offers:i===2?[offer]:[],warnings:i===2?[]:['DHL bietet für diesen Termin keine Versandprodukte an.']});await new Promise(r=>setImmediate(r));
  assert.equal(refresh().disabled,false);
  assert.match(root.querySelector('.status')!.textContent,i===2?/Tarife aktualisiert/:/Abfrage abgeschlossen.*keine Versandprodukte/);
 }
 assert.equal(calls,3);const radio=root.querySelector<HTMLInputElement>('input[type=radio]')!;radio.click();assert.equal(radio.checked,true);
});

test('pickup choices exclude elapsed times and respect actual DHL bounds, cutoff and missing capabilities',async(t)=>{
 t.mock.timers.setTime(new Date('2026-11-27T12:15:00Z').getTime());
 const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('No booking');});t.after(()=>{view.dispose();w.happyDOM.abort();});
 const p:Preview={id:'bounds',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[{...offer,shippingDate:'2026-11-27T13:30:00+01:00'}],warnings:[]};view.render(p);
 const values=(label:string)=>Array.from(root.querySelector<HTMLSelectElement>('[aria-label="'+label+'"]')!.options).map(o=>o.value);
 assert.equal(values('Abholzeit von')[0],'13:30');assert.equal(values('Abholzeit von').at(-1),'18:00');assert.equal(values('Abholzeit bis').at(-1),'18:30');assert.ok(!values('Abholzeit bis').includes('23:30'));
 const start=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!;start.focus();start.blur();root.querySelector<HTMLInputElement>('input[type=radio]')!.click();assert.equal(root.querySelector<HTMLInputElement>('input[type=radio]')!.checked,true);
 t.mock.timers.setTime(new Date('2026-11-27T15:00:00Z').getTime());view.render({...p,version:2});assert.deepEqual(values('Abholzeit von'),['']);assert.match(root.textContent,/kein verfügbares Abholfenster/);
 view.render({...p,version:3,offers:[{...offer,pickupWindow:undefined}]});assert.deepEqual(values('Abholzeit von'),['']);
});

test('after today cutoff a new pickup day loads actual windows and cards recover',async(t)=>{
 t.mock.timers.setTime(new Date('2026-11-27T16:00:00Z').getTime());
 const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);let calls=0;
 const p:Preview={id:'next-day',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('No booking');},async args=>{calls++;return {...p,version:2,draft:args.draft,offers:[{...offer,shippingDate:args.draft.shippingDates[0]!,pickupWindow:{earliest:'10:00',latest:'18:30',cutoff:'2026-11-30T16:00:00',available:true}}]};});t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const date=root.querySelector<HTMLSelectElement>('[aria-label="Abholdatum"]')!;date.value='2026-11-30';date.dispatchEvent(new w.Event('change'));await new Promise(r=>setImmediate(r));
 assert.equal(calls,1);assert.equal(root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!.value,'10:00');
 const radio=root.querySelector<HTMLInputElement>('input[type=radio]')!;assert.equal(radio.disabled,false);radio.click();assert.equal(radio.checked,true);
});

test('time repricing preserves only an unchanged DHL offer and blocks confirmation while pending',async(t)=>{
 for(const changed of ['none','amount','deliveryDate','productCode'] as const){
  const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);
  const p:Preview={id:'preserve-'+changed,version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]};
  let finish:(value:Preview)=>void=()=>{};let updatedDraft=draft;
  const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('Must not book');},async args=>{updatedDraft=args.draft;return new Promise(resolve=>{finish=resolve;});});
  t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
  root.querySelector<HTMLInputElement>('input[type=radio]')!.click();
  const start=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!;start.value='11:00';start.dispatchEvent(new w.Event('change'));await new Promise(r=>setImmediate(r));
  assert.equal(root.querySelector<HTMLInputElement>('input[type=radio]')!.checked,true);
  assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,true);
  finish({...p,version:2,draft:updatedDraft,offers:[{...offer,id:'new-id',shippingDate:updatedDraft.shippingDates[0]!,...(changed==='amount'?{amount:offer.amount+1}:changed==='deliveryDate'?{deliveryDate:'2026-11-30T18:00:00+01:00'}:changed==='productCode'?{productCode:'X'}:{})}]});await new Promise(r=>setImmediate(r));
  assert.equal(root.querySelector<HTMLInputElement>('input[type=radio]')!.checked,changed==='none');
  assert.equal(root.querySelector<HTMLButtonElement>('.confirm-preview')!.disabled,changed!=='none');
 }
});

test('pickup dropdowns disable incompatible start and end combinations',t=>{
 const w=new Window(),root=w.document.createElement('main');w.document.body.append(root);
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error('Must not book');});t.after(()=>{view.dispose();w.happyDOM.abort();});
 view.render({id:'pairs',version:1,expiresAt:Date.now()+600000,mode:'preview',draft,offers:[offer],warnings:[]});
 const start=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!,end=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit bis"]')!;
 end.value='16:00';end.dispatchEvent(new w.Event('change'));
 assert.ok(Array.from(start.options).filter(o=>o.value>='16:00').every(o=>o.disabled));
 assert.ok(Array.from(end.options).filter(o=>o.value<=start.value).every(o=>o.disabled));
});

test("date switch shows pending pickup times until DHL responds and recovers after an empty date",async(t)=>{
 const w=new Window(),root=w.document.createElement("main");w.document.body.append(root);
 const p:Preview={id:"pending-date",version:1,expiresAt:Date.now()+600000,mode:"preview",draft,offers:[offer],warnings:[]};
 let finish!:(p:Preview)=>void;let requested:any;
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error("must not confirm");},async a=>{requested=a.draft;return new Promise<Preview>(resolve=>{finish=resolve;});});
 t.after(()=>{view.dispose();w.happyDOM.abort();});view.render(p);
 const date=root.querySelector<HTMLSelectElement>('[aria-label="Abholdatum"]')!;
 const start=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!;
 const end=root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit bis"]')!;
 date.value="2026-11-30";date.dispatchEvent(new w.Event("change"));await new Promise(r=>setImmediate(r));
 assert.match(start.textContent,/geladen/i);assert.match(end.textContent,/geladen/i);
 assert.equal(start.selectedIndex,0);assert.equal(end.selectedIndex,0);
 assert.equal(start.value,"");assert.equal(start.disabled,true);
 assert.doesNotMatch(root.textContent,/kein verfügbares Abholfenster/);
 finish({...p,version:2,draft:requested,offers:[{...offer,shippingDate:"2026-11-30T10:00:00+01:00"}]});await new Promise(r=>setImmediate(r));
 assert.equal(start.value,"10:00");assert.equal(end.value,"18:30");assert.equal(start.disabled,false);
 date.value="2026-11-29";date.dispatchEvent(new w.Event("change"));await new Promise(r=>setImmediate(r));
 finish({...p,version:3,draft:requested,offers:[]});await new Promise(r=>setImmediate(r));
 assert.match(start.textContent,/Keine bestätigten Zeiten/);assert.equal(start.value,"");
 assert.match(end.textContent,/Keine bestätigten Zeiten/);
 date.value="2026-11-30";date.dispatchEvent(new w.Event("change"));await new Promise(r=>setImmediate(r));
 finish({...p,version:4,draft:requested,offers:[{...offer,shippingDate:"2026-11-30T10:00:00+01:00"}]});await new Promise(r=>setImmediate(r));
 assert.equal(start.value,"10:00");assert.equal(end.value,"18:30");assert.equal(start.disabled,false);
});

test("date switching does not depend on structuredClone in the embedded browser",async(t)=>{
 const w=new Window(),root=w.document.createElement("main");w.document.body.append(root);
 const p:Preview={id:"embedded-date",version:1,expiresAt:Date.now()+600000,mode:"preview",draft,offers:[offer],warnings:[]};
 let requested:any;
 const view=mountPreview(root as unknown as HTMLElement,async()=>{throw Error("must not confirm");},async args=>{requested=args.draft;return {...p,version:2,draft:args.draft,offers:[{...offer,shippingDate:args.draft.shippingDates[0]!}]};});
 const original=globalThis.structuredClone;
 t.after(()=>{globalThis.structuredClone=original;view.dispose();w.happyDOM.abort();});
 view.render(p);
 globalThis.structuredClone=undefined as any;
 const date=root.querySelector<HTMLSelectElement>('[aria-label="Abholdatum"]')!;
 date.value="2026-11-30";date.dispatchEvent(new w.Event("change"));await new Promise(r=>setImmediate(r));
 assert.equal(requested?.shippingDates[0],"2026-11-30T10:00:00+01:00");
 assert.notEqual(requested,p.draft);assert.deepEqual(p.draft,draft);
 assert.equal(root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!.value,"10:00");
 assert.equal(root.querySelector<HTMLSelectElement>('[aria-label="Abholzeit von"]')!.disabled,false);
});
