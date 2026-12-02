import test from "node:test";
import assert from "node:assert/strict";
import {commissionTotal, liveTalkSeconds} from "../../src/lib/ops/voice-commission";
test("fixed tier, accessory threshold and booster boundaries",()=>{
 assert.deepEqual(commissionTotal(5999999,100000),{signCents:0,extraCents:0,totalCents:0});
 assert.equal(commissionTotal(6000000,905610).totalCents,9056);
 assert.equal(commissionTotal(10000000,0).totalCents,52000);
 assert.equal(commissionTotal(14999999,0).totalCents,92000);
 assert.equal(commissionTotal(15000000,0).totalCents,142000);
 assert.equal(commissionTotal(20000000,0).totalCents,235000);
});
test("live timer excludes ringing, advances while connected and freezes when ended",()=>{
 const base={answeredAt:null,endedAt:null,state:"dialing",talkSeconds:0};
 assert.equal(liveTalkSeconds(base,90000),0);
 assert.equal(liveTalkSeconds({...base,state:"connected",answeredAt:30000},90500),60);
 assert.equal(liveTalkSeconds({...base,state:"ended",answeredAt:30000,endedAt:91000,talkSeconds:61},999000),61);
 assert.equal(liveTalkSeconds({...base,state:"connected",answeredAt:30000},20000),0);
});

test("planning examples use exact inclusive thresholds and fixed sign tiers",()=>{
 assert.deepEqual(commissionTotal(5999999,500000),{signCents:0,extraCents:0,totalCents:0});
 assert.deepEqual(commissionTotal(6000000,500000),{signCents:0,extraCents:5000,totalCents:5000});
 assert.equal(commissionTotal(6500000,500000).totalCents,5000);
 assert.equal(commissionTotal(7000000,500000).totalCents,12500);
 assert.equal(commissionTotal(10000000,1000000).totalCents,62000);
});
