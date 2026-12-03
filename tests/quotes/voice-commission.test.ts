import test from "node:test";
import assert from "node:assert/strict";
import {commissionTotal, liveTalkSeconds} from "../../src/lib/ops/voice-commission";
test("continuous commission, accessory threshold and booster boundaries",()=>{
 assert.deepEqual(commissionTotal(5999999,100000),{signCents:0,extraCents:0,totalCents:0});
 assert.equal(commissionTotal(6000000,905610).totalCents,9056);
 assert.equal(commissionTotal(10000000,0).totalCents,60000);
 assert.equal(commissionTotal(14999999,0).totalCents,110000);
 assert.equal(commissionTotal(15000000,0).totalCents,150000);
 assert.equal(commissionTotal(20000000,0).totalCents,243000);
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
 assert.equal(commissionTotal(10000000,1000000).totalCents,70000);
});

test("intermediate amounts, cents and cumulative bonuses",()=>{
 for(const [revenue,expected] of [[8100000,36000],[8500000,40000],[8900000,44000],[8550000,40500],[8912345,44123],[21000000,258000]]) {
  assert.equal(commissionTotal(revenue,500000).totalCents,expected);
 }
 assert.equal(commissionTotal(10000000,0).signCents,60000);
 assert.equal(commissionTotal(15000000,0).signCents,150000);
 assert.equal(commissionTotal(20000000,0).signCents,243000);
 for(const n of [-1,NaN,Infinity,1.5])assert.throws(()=>commissionTotal(n,0));
});

test("approved target totals and exact new bonus boundaries",()=>{
 for(const [revenue,expected] of [[6000000,0],[6999999,10000],[7000000,20000],[8000000,30000],[8999999,40000],[9000000,50000],[9999999,60000],[10000000,60000],[10000001,60000]])assert.equal(commissionTotal(revenue,0).signCents,expected);
 assert.equal(commissionTotal(8400000,500000).totalCents,39000);
});
