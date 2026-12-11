import test from 'node:test';
import assert from 'node:assert/strict';
import {INBOUND_STAFF,INBOUND_TEAM,incomingEligible} from '../../src/lib/ops/voice-pilot';
test('incoming API authorizes the same team and delay as the gateway',async()=>{
 const gateway=await import('../../services/placetel-pilot/incoming-team.mjs');
 assert.deepEqual(INBOUND_TEAM,gateway.INBOUND_TEAM);
 for(const staff of [...INBOUND_TEAM,'outsider'])for(const now of [1000,10999,11000,50000]){
  const call={direction:'inbound' as const,createdAt:1000};
  assert.equal(incomingEligible(call,staff,now),gateway.incomingEligible(call,staff,now));
  assert.equal(incomingEligible(call,staff,now),INBOUND_TEAM.includes(staff)&&(staff===INBOUND_STAFF||now>=11000));
 }
 assert.equal(incomingEligible({direction:'outbound',createdAt:0},INBOUND_STAFF),false);
});
