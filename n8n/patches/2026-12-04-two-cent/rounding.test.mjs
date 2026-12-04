import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('./prepare-easybill-command.js',import.meta.url),'utf8');
function run(delta,quantity=2){
 const c={shopify_order_name:'#NEONT9999',customer_email:'qa@example.com',payment_method:'VORKASSE',tax_treatment:'DE_STANDARD',totals:{originalVatRate:19},total_gross_cents:239725+delta,subtotal_net_cents:201450,vat_cents:38275+delta,line_items:[{title:'A',normalizedQuantity:1,unitPriceGross:615.82,lineGross:615.82},{title:'Shipping',normalizedQuantity:1,unitPriceGross:35.70,lineGross:35.70},{title:'B',normalizedQuantity:quantity,unitPriceGross:1745.73/quantity,lineGross:1745.73}]};
 const before=JSON.stringify(c);
 const job={job_type:'CREATE_PROFORMA',payload:{documentNumber:'PF-NEONT9999',portalUrl:'https://rechnung.neontrip.de/TESTONLY'}};
 const result=new Function('$','$json',code)(()=>({first:()=>({json:{claimed:{job,billingCase:c}}})}),{})[0].json;
 assert.equal(JSON.stringify(c),before);
 return result;
}
for(const delta of [-2,-1,0,1,2]) test('accept and balance '+delta+' cents without changing source',()=>{
 const r=run(delta);assert.equal(Math.round(r.documentPayload.items.reduce((s,i)=>s+i.quantity*i.single_price_gross,0)),239725+delta);
 assert.equal(r.documentPayload.items.reduce((s,i)=>s+i.quantity,0),4);
 assert.ok(r.documentPayload.items.every(i=>i.single_price_gross>=0&&i.vat_percent===19));
});
for(const delta of [-100,-3,3,100])test('reject '+delta+' cents',()=>assert.throws(()=>run(delta),/billing_document_line_gross_total_mismatch/));
