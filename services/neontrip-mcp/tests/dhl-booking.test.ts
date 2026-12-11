import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createPreviewStore} from '../src/dhl-preview.js';
import {createBookingService} from '../src/dhl-booking.js';
import {draft,offer} from './fixtures/dhl-preview.js';
const details={reference:'ORDER-123',description:'LED sign'};
function setup(){
 const directory=mkdtempSync(join(tmpdir(),'dhl-test-')); const previews=createPreviewStore();
 const p=previews.put('fabienne',{...draft,bookingDetails:details,shippingDates:[new Date(Date.now()+86400000).toISOString()]});
 const o={...offer,shippingDate:p.draft.shippingDates[0]!};previews.setOffers('fabienne',p.id,1,[o],[]);
 let calls=0,fail=false,price=42.5;
 const deps={directory,previews,rates:async()=>({offers:[{...o,amount:price}],warnings:[]}),validate:async()=>{},create:async()=>{calls++;if(fail)throw Error('timeout');return {shipmentTrackingNumber:'1234567890',documents:[{typeCode:'label',imageFormat:'PDF',content:Buffer.from('%PDF-1.4 test').toString('base64')}]};},tracking:async()=>({shipments:[]}),alert:async()=>({status:'provider_accepted'})};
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
 assert.throws(()=>restarted.get('other',details.reference));assert.match(restarted.label('fabienne',details.reference,0).content,/^JVBER/);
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
