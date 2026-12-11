import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPreviewStore} from '../src/dhl-preview.js';
import {createBookingService} from '../src/dhl-booking.js';
import {PDFDocument} from 'pdf-lib';
async function testPdf(){const p=await PDFDocument.create();p.addPage([841.89,595.28]).drawText('Original label');return p.save();}
import {draft,offer} from './fixtures/dhl-preview.js';
const details={reference:'NEONT123',description:'LED sign'};
function setup(){
 const directory=mkdtempSync(join(tmpdir(),'dhl-test-')); const previews=createPreviewStore();
 const p=previews.put('fabienne',{...draft,relabel:{shopifyOrderId:'gid://shopify/Order/123',orderName:'#NEONT123',incomingTrackingNumber:'1234500012',source:'user'},bookingDetails:details,shippingDates:[new Date(Date.now()+86400000).toISOString()]});
 const o={...offer,pickupWindow:{earliest:"00:00",latest:"23:59",available:true},shippingDate:p.draft.shippingDates[0]!};previews.setOffers('fabienne',p.id,1,[o],[]);
 let calls=0,fail=false,price=42.5;
 const deps={directory,previews,rates:async()=>({offers:[{...o,amount:price}],warnings:[]}),validate:async()=>{},create:async()=>{calls++;if(fail)throw Error('timeout');return {shipmentTrackingNumber:'1234567890',documents:[{typeCode:'label',imageFormat:'PDF',content:Buffer.from(await testPdf()).toString('base64')}]};},tracking:async()=>({shipments:[]}),alert:async()=>({status:'provider_accepted'})};
 return {directory,previews,p,deps,service:createBookingService(deps),args:{previewId:p.id,version:1,offerId:o.id,details},calls:()=>calls,fail:()=>{fail=true;},changePrice:()=>{price=99;}};
}
test('booking requires current owner-bound review; persists success and prevents duplicate after restart',async()=>{
 const s=setup();try{
 await assert.rejects(()=>s.service.book('fabienne','invented'));assert.equal(s.calls(),0);
 await assert.rejects(()=>s.service.review('fabienne',{...s.args,details:{...details,description:'Changed content'}}));
 const review=await s.service.review('fabienne',s.args);
 await assert.rejects(()=>s.service.book('other',review.confirmationToken));assert.equal(s.calls(),0);
 const results=await Promise.allSettled([s.service.book('fabienne',review.confirmationToken),s.service.book('fabienne',review.confirmationToken)]);
 assert.equal(s.calls(),1);assert.equal(results[0]!.status,'fulfilled');
 const restarted=createBookingService(s.deps);assert.equal(restarted.get('fabienne',details.reference).trackingNumber,'1234567890');
 await assert.rejects(()=>restarted.review('fabienne',s.args));assert.equal(s.calls(),1);
 assert.throws(()=>restarted.get('other',details.reference));assert.match((await restarted.label('fabienne',details.reference,0)).content,/^JVBER/);
 }finally{rmSync(s.directory,{recursive:true,force:true});}
});
test('price changes, draft edits and ambiguous upstream failures never cause automatic booking retries',async()=>{
 for(const mode of ['price','edit','timeout']){const s=setup();try{
 const r=await s.service.review('fabienne',s.args);
 if(mode==='price')s.changePrice();
 if(mode==='edit')s.previews.put('fabienne',draft,{id:s.p.id,version:1});
 if(mode==='timeout')s.fail();
 await assert.rejects(()=>s.service.book('fabienne',r.confirmationToken));
 assert.equal(s.calls(),mode==='timeout'?1:0);
 await assert.rejects(()=>s.service.book('fabienne',r.confirmationToken));
 if(mode==='timeout'){const restarted=createBookingService(s.deps);assert.equal(restarted.get('fabienne',details.reference).status,'unknown');assert.deepEqual(restarted.get('fabienne',details.reference).failureNotification,{status:'provider_accepted'});await assert.rejects(()=>restarted.review('fabienne',s.args));}
 }finally{rmSync(s.directory,{recursive:true,force:true});}}
});

test('pickup review preserves editable location and empty instructions and rejects invalid input',async()=>{
 const {bookingReviewSchema}=await import('../src/dhl-booking.js');
 const s=setup();try{
  const pickup={readyByTime:'10:00',closeTime:'18:00',location:'Backdoor' as const,instructions:''};
  const review=await s.service.review('fabienne',{...s.args,pickup});assert.deepEqual(review.pickup,pickup);assert.equal(s.calls(),0);
  assert.equal(bookingReviewSchema.safeParse({...s.args,pickup:{...pickup,location:'invalid'}}).success,false);
  assert.equal(bookingReviewSchema.safeParse({...s.args,pickup:{...pickup,instructions:'x'.repeat(76)}}).success,false);
 }finally{rmSync(s.directory,{recursive:true,force:true});}
});

test('all operators can book without old DHL number; original PDF survives restart unchanged',async()=>{
 for(const owner of ['dhl-preview-rahim','dhl-preview-fabian','dhl-preview-daniel']){
 const s=setup();try{
  const original=Buffer.from(await testPdf()).toString('base64');
  s.deps.create=async()=>({shipmentTrackingNumber:'1234567890',documents:[{typeCode:'label',imageFormat:'PDF',content:original}]});
  const p=s.previews.put(owner,{...s.p.draft,relabel:undefined});s.previews.setOffers(owner,p.id,1,[{...offer,shippingDate:p.draft.shippingDates[0]!}],[]);
  const service=createBookingService(s.deps),r=await service.review(owner,{...s.args,previewId:p.id});
  assert.ok(r.confirmationToken);assert.equal(s.calls(),0);
  await service.book(owner,r.confirmationToken);
  const restarted=createBookingService(s.deps);assert.equal((await restarted.label(owner,details.reference,0)).content,original);
 }finally{rmSync(s.directory,{recursive:true,force:true});}}
});
test('provided old DHL association must still match the order',async()=>{
 const s=setup();try{
  const p=s.previews.put('fabienne',{...s.p.draft,relabel:{...s.p.draft.relabel!,orderName:'#NEONT999'}});s.previews.setOffers('fabienne',p.id,1,[{...offer,shippingDate:p.draft.shippingDates[0]!}],[]);
  await assert.rejects(()=>s.service.review('fabienne',{...s.args,previewId:p.id}),/andere.*Auftragsreferenz/);assert.equal(s.calls(),0);
 }finally{rmSync(s.directory,{recursive:true,force:true});}
});
test('all operator identities retain old suffix after restart; original storage and invoices remain unchanged',async()=>{
 const {pageStreams}=await import('./dhl-label.test.js');
 for(const owner of ['dhl-preview-rahim','dhl-preview-fabian','dhl-preview-daniel']){
 const s=setup();try{
  const p=s.previews.put(owner,s.p.draft);s.previews.setOffers(owner,p.id,1,[{...offer,shippingDate:p.draft.shippingDates[0]!}],[]);
  const r=await s.service.review(owner,{...s.args,previewId:p.id});await s.service.book(owner,r.confirmationToken);
  const service=createBookingService(s.deps);const label=await service.label(owner,details.reference,0);
  const stream=(await pageStreams(Buffer.from(label.content,'base64')))[0]!;
  assert.ok(stream.includes(Buffer.from('...00012').toString('hex').toUpperCase()));
  assert.equal((stream.match(/2E2E2E3030303132/g)||[]).length,1);
  assert.equal((await service.label(owner,details.reference,0)).content,label.content);
  assert.equal(service.get(owner,details.reference).trackingNumber,'1234567890');assert.equal(s.calls(),1);
 }finally{rmSync(s.directory,{recursive:true,force:true});}}
});

test('annotation failure alerts once, leaves booking confirmed and never rebooks; invoices and legacy PDFs pass through',async()=>{
 const s=setup();try{
  const bad=await PDFDocument.create();bad.addPage([300,600]).drawText('Unsupported');const content=Buffer.from(await bad.save()).toString('base64');
  let alerts=0;s.deps.alert=async()=>{alerts++;return {status:'provider_accepted'};};
  s.deps.create=async()=>({shipmentTrackingNumber:'1234567890',documents:[{typeCode:'label',imageFormat:'PDF',content},{typeCode:'invoice',imageFormat:'PDF',content}]});
  const service=createBookingService(s.deps),r=await service.review('fabienne',s.args);await service.book('fabienne',r.confirmationToken);
  for(let i=0;i<2;i++)await assert.rejects(()=>service.label('fabienne',details.reference,0),/Sendung ist gebucht/);
  assert.equal(alerts,1);assert.equal(service.get('fabienne',details.reference).status,'booked');
  assert.equal((await service.label('fabienne',details.reference,1)).content,content);
  const {readdirSync,readFileSync,writeFileSync}=await import('node:fs');
  const file=join(s.directory,readdirSync(s.directory).find(f=>f.endsWith('.json'))!);const entry=JSON.parse(readFileSync(file,'utf8'));delete entry.relabel;writeFileSync(file,JSON.stringify(entry));
  assert.equal((await service.label('fabienne',details.reference,0)).content,content);
 }finally{rmSync(s.directory,{recursive:true,force:true});}
});

test('booking review rejects pickup outside refreshed DHL bounds and after cutoff without creating a shipment',async()=>{
 for(const pickupWindow of [{earliest:'10:00',latest:'18:30',available:true},{earliest:'10:00',latest:'23:59',available:true,cutoff:'2020-01-01T16:00:00'},{earliest:'10:00',latest:'23:59',available:false}]){
  const s=setup();try{
   const rates=s.deps.rates;s.deps.rates=async()=>{const r=await rates();return {...r,offers:r.offers.map(o=>({...o,pickupWindow}))};};
   await assert.rejects(()=>s.service.review('fabienne',{...s.args,pickup:{readyByTime:'10:00',closeTime:'23:30'}}),/Abholfenster/);assert.equal(s.calls(),0);
  }finally{rmSync(s.directory,{recursive:true,force:true});}
 }
});
