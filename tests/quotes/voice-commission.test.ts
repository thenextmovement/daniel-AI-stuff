import test from "node:test";
import assert from "node:assert/strict";
import {commissionTotal, commissionBreakdown, COMMISSION_TIERS, liveTalkSeconds} from "../../src/lib/ops/voice-commission";
test("continuous commission, accessory threshold and booster boundaries",()=>{
 assert.deepEqual(commissionTotal(5999999,100000),{signCents:0,extraCents:0,totalCents:0});
 assert.equal(commissionTotal(6000000,905610).totalCents,9056);
 assert.equal(commissionTotal(10000000,0).totalCents,80000);
 assert.equal(commissionTotal(14999999,0).totalCents,130000);
 assert.equal(commissionTotal(15000000,0).totalCents,180000);
 assert.equal(commissionTotal(20000000,0).totalCents,280000);
});
test("live timer excludes ringing, advances while connected and freezes when ended",()=>{
 const base={answeredAt:null,endedAt:null,state:"dialing",talkSeconds:0};
 assert.equal(liveTalkSeconds(base,90000),0);
 assert.equal(liveTalkSeconds({...base,state:"connected",answeredAt:30000},90500),60);
 assert.equal(liveTalkSeconds({...base,state:"ended",answeredAt:30000,endedAt:91000,talkSeconds:61},999000),61);
 assert.equal(liveTalkSeconds({...base,state:"connected",answeredAt:30000},20000),0);
});

test("planning examples use exact inclusive thresholds and continuous sign commission",()=>{
 assert.deepEqual(commissionTotal(5999999,500000),{signCents:0,extraCents:0,totalCents:0});
 assert.deepEqual(commissionTotal(6000000,500000),{signCents:0,extraCents:5000,totalCents:5000});
 assert.equal(commissionTotal(6500000,500000).totalCents,10000);
 assert.equal(commissionTotal(7000000,500000).totalCents,25000);
 assert.equal(commissionTotal(10000000,1000000).totalCents,90000);
});

test("intermediate amounts, cents and cumulative bonuses",()=>{
 for(const [revenue,expected] of [[8100000,46000],[8500000,50000],[8900000,54000],[8550000,50500],[8912345,54123],[21000000,295000]]) {
  assert.equal(commissionTotal(revenue,500000).totalCents,expected);
 }
 assert.equal(commissionTotal(10000000,0).signCents,80000);
 assert.equal(commissionTotal(15000000,0).signCents,180000);
 assert.equal(commissionTotal(20000000,0).signCents,280000);
 for(const n of [-1,NaN,Infinity,1.5])assert.throws(()=>commissionTotal(n,0));
});

test("approved target totals and exact new bonus boundaries",()=>{
 for(const [revenue,expected] of [[6000000,0],[6999999,10000],[7000000,20000],[8000000,40000],[8999999,50000],[9000000,60000],[9999999,70000],[10000000,80000],[10000001,80000]])assert.equal(commissionTotal(revenue,0).signCents,expected);
 assert.equal(commissionTotal(8400000,500000).totalCents,49000);
});

test("each of the six monthly bonuses starts exactly at its threshold",()=>{
 for(const [threshold,before,at] of [[7000000,0,10000],[8000000,10000,20000],[9000000,20000,30000],[10000000,30000,40000],[15000000,40000,90000],[20000000,90000,140000]]) {
  assert.equal(commissionBreakdown(threshold-1,0).bonusCents,before);
  assert.equal(commissionBreakdown(threshold,0).bonusCents,at);
  assert.equal(commissionBreakdown(threshold+1,0).bonusCents,at);
 }
 for(const [turnover,total] of COMMISSION_TIERS)assert.equal(commissionTotal(turnover*100,0).signCents,total*100);
});


test("sale breakdown preserves credited totals and only links exact Shopify orders", async()=>{
 const {commissionSales}=await import("../../src/lib/ops/voice-commission");
 const rows=[{offer_id:"one",signed_at:"2026-12-01T10:00:00Z",sign_net_cents:12345},{offer_id:"two",signed_at:"2026-12-02T10:00:00Z",sign_net_cents:6789}];
 const match={offer_id:"one",customer_name:"Testkunde",offer_number:"A/N TEST",shopify_order_id:"123456",shopify_order_name:"#123"};
 const sales=commissionSales(rows,[match,match,{...match,offer_id:"other",shopify_order_id:"999"},{...match,offer_id:"two",shopify_order_id:"javascript:bad"}]);
 assert.equal(sales.length,2);
 assert.equal(sales.reduce((sum,sale)=>sum+sale.signNetCents,0),19134);
 assert.equal(sales[0].shopifyOrders.length,1);
 assert.equal(sales[0].shopifyOrders[0].url,"https://galaxybuzzdk.myshopify.com/admin/orders/123456");
 assert.equal(sales[1].shopifyOrders.length,0);
});
