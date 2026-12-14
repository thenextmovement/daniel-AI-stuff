import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { patch } from './patch.mjs';
const source = JSON.parse(readFileSync(0,'utf8'));
const w = process.argv.includes('--live') ? source : patch(source);
const run = (name, data, refs={}) => {
  const code = w.nodes.find(n=>n.name===name).parameters.jsCode;
  const item = json=>({first:()=>({json})});
  return Function('$input','$','$json',code)(item(data),n=>item(refs[n]),data)[0]?.json;
};
const bank = {amount:100,status:'completed',side:'credit',currency:'EUR',counterparty_name:'Different payer',id:'tx'};
const extract = (reference,amount=100)=>run('Validate & Extract',{data:{...bank,reference,amount}});
for(const ref of ['PF-NEONT1234 vom 07.12.2026','Rechnung NEONT1234','NEON-T 1234 14.12.2026','Teilzahlung Rechnung NEONT1234','Rest Rechnung NEONT1234','Kundennummer NEONT7654 Rechnung NEONT1234 vom 07.12.2026']){
  const tx=extract(ref);
  assert.equal(tx.neonNumber,'NEONT1234',ref);
  assert.equal(tx.fuzzyMatch,false);
  assert.equal(tx.reference,ref);
}
for(const ref of ['NEONT12345','NEONT1234X','Kundennummer NEONT1234']) assert.notEqual(extract(ref).neonNumber,'NEONT1234');
const order={id:123,name:'#NEONT1234',total_price:'100.00',current_total_price:'100.00',currency:'EUR',financial_status:'pending',billing_address:{company:'Different company'}};
const validate=(tx,orders=[order])=>run('Validate Order',{}, {'Shopify: Find Order':{orders},'Not Duplicate?':tx});
const full=validate(extract('Rechnung NEONT1234'));
assert.equal(full.identityMatchType,'EXACT_REFERENCE_AND_AMOUNT');
assert.equal(validate(extract('Rechnung NEONT1234'),[{...order,cancelled_at:'2026-01-01'}]).stop,true);
const first=validate(extract('Teilzahlung Rechnung NEONT1234',20));
const last=validate(extract('Rest Rechnung NEONT1234',80));
assert.ok(first.partialPayment && last.partialPayment);
const billing=(data,tx)=>run('Validate Billing v2 Payment',data,{'Validate Order':tx});
const payment={id:'p',billingCaseId:'c',receivedCents:10000,invoiceGrossCents:10000,matchStatus:'MATCHED'};
for(const billingCaseStatus of ['INVOICE_PENDING','INVOICED']){
  const r=billing({ok:true,payment:{...payment,billingCaseStatus}},last);
  assert.ok(r.partialPaymentCompleted && !r.partialPayment && r.shopifyNeedsUpdate);
}
assert.equal(billing({ok:true,payment:{...payment,billingCaseStatus:'MANUAL_REVIEW',matchStatus:'PARTIAL',receivedCents:2000}},first).partialPayment,true);
const failed=billing({error:{code:'ERR_BAD_RESPONSE',message:'500 - {"error":"billing_payment_failed"}'}},full);
const classify=(statusCode,body,previous=failed)=>run('Legacy: Classify Missing Case',{statusCode,body},{'Validate Billing v2 Payment':previous});
assert.equal(classify(200,[]).billingFailureCode,'BILLING_CASE_NOT_FOUND');
assert.ok(!classify(200,[{id:'exists'}]).legacyCaseAbsenceVerified);
assert.ok(!classify(503,[]).legacyCaseAbsenceVerified);
assert.ok(!classify(200,[],{...failed,billingFailureStatus:403}).legacyCaseAbsenceVerified);
const row={id:'case',source_ref:'qonto:tx',incident_type:'payment_review',status:'open',metadata:{amount:20,currency:'EUR',possible_order:'NEONT1234'}};
const part={provider:'QONTO',currency:'EUR',match_status:'MATCHED',amount_cents:2000,easybill_projection_status:'DONE',shopify_projection_status:'PENDING'};
const c={paid_at:'2026-12-11',status:'INVOICED',shopify_order_name:order.name,currency:'EUR',total_gross_cents:10000,billing_payments:[part,{...part,amount_cents:8000,shopify_projection_status:'DONE'}]};
const p={...part,provider_transaction_id:'tx',billing_cases:c};
const daily=(payments,rows=[row],statusCode=200)=>run('Build Daily Payment Review',{statusCode,body:payments},{'Read Open Payment Reviews':{statusCode:200,body:rows}});
assert.equal(daily([p]),undefined);
assert.equal(daily([],[]),undefined);
assert.throws(()=>daily([], [row],503),/UNCONFIRMED/);
for(const change of [{paid_at:null},{status:'SYNC_BLOCKED'},{total_gross_cents:10100},{billing_payments:[part]},{cancelled_at:'today'},{shopify_order_name:'#NEONT9999'}]) assert.deepEqual(daily([{...p,billing_cases:{...c,...change}}]).caseIds,['case']);
for(const change of [{amount_cents:1},{easybill_projection_status:'FAILED'},{match_status:'PARTIAL'},{currency:'USD'},{provider_transaction_id:'other'}]) assert.deepEqual(daily([{...p,...change}]).caseIds,['case']);
assert.deepEqual(daily([p],[row,{...row,source_ref:'qonto:unknown',id:'open'}]).caseIds,['open']);
console.log('PASS: extraction, exact order, installments, legacy gates, daily reconciliation');
