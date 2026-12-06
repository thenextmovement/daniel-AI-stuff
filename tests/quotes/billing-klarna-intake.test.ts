import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../../workflows/klarna-intake-20261206/normalize.js',import.meta.url),'utf8');
const run=new Function('$input','$getWorkflowStaticData',code);
function order(gateway: string,status='paid') { return {id:123456,name:'#NEONT999999',created_at:'2026-12-05T12:16:38Z',updated_at:'2026-12-05T12:16:40Z',financial_status:status,payment_gateway_names:[gateway],email:'fixture@example.invalid',currency:'EUR',total_price:'480.00',total_tax:'76.64',billing_address:{first_name:'Test',last_name:'Fixture',address1:'Test 1',zip:'12345',city:'Berlin',country_code:'DE'},line_items:[{title:'Test sign',quantity:1,price:'480.00',tax_lines:[{price:'76.64'}]}]};}
function execute(o: ReturnType<typeof order>,state: {completed?: Record<string,string>; pendingOnlinePayments?: Record<string,{attempts:number}>}={}) {return {rows:run({all:()=>[{json:{orders:[o]}}]},()=>state),state};}
for(const gateway of ['Mollie - Klarna Pay Now.','Mollie - Klarna Pay Later.','Mollie - Klarna Slice It.','Klarna','PayPal','Mollie - Credit Card']){
 test('paid '+gateway+' creates online billing payload',()=>{const {rows}=execute(order(gateway));assert.equal(rows.length,1);const x=rows[0].json;assert.equal(x._ticket247Route,'PROCESS');assert.equal(x.paymentRoute,'ONLINE');assert.equal(x.manualShopifyPaidObserved,false);assert.equal(x.initialFinancialStatus,'paid');assert.equal(x.totals.totalGross,480);assert.equal(x.totals.vatAmount,76.64);assert.equal(x.sourceEventId,'shopify-universal:123456:paid');});
}
test('pending Klarna queues recheck without billing',()=>{const {rows,state}=execute(order('Mollie - Klarna Pay Now.','pending'));assert.equal(rows.length,0);assert.equal(state.pendingOnlinePayments?.['123456']?.attempts,0);});
test('unknown gateway still produces an alert',()=>{const {rows}=execute(order('Unverified Provider'));assert.equal(rows[0].json.alertType,'UNKNOWN_GATEWAY');});
test('mixed Klarna and unknown gateway stays blocked',()=>{const o=order('Mollie - Klarna Pay Now.');o.payment_gateway_names.push('Unverified Provider');assert.equal(execute(o).rows[0].json.alertType,'UNKNOWN_GATEWAY');});
test('manual paid remains Qonto proof route',()=>{assert.equal(execute(order('manual')).rows[0].json.manualShopifyPaidObserved,true);});
test('completed paid order never imports twice',()=>{assert.equal(execute(order('Mollie - Klarna Pay Now.'),{completed:{'123456:paid':'done'}}).rows.length,0);});
test('normalization failure still reaches alert',()=>{const o=order('Mollie - Klarna Pay Now.');o.email='';assert.equal(execute(o).rows[0].json.alertType,'ORDER_NORMALIZATION_FAILED');});
