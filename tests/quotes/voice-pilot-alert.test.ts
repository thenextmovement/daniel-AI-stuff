import assert from "node:assert/strict";
import {test} from "node:test";
import {pilotOperatorAlert} from "../../src/lib/ops/voice-pilot-alert";

test("telephone and commission faults stay internal even when email is configured",async(t)=>{
 const codes=["decline_unconfirmed","commission_review","commission_unavailable","phone_unavailable","hangup_unconfirmed","tracking_unconfirmed"];
 let networkCalls=0;
 const logs:unknown[][]=[];
 t.mock.method(globalThis,"fetch",async()=>{networkCalls++;throw new Error("network forbidden");});
 t.mock.method(console,"error",(...args:unknown[])=>{logs.push(args);});
 let now=Date.UTC(2026,11,1,16);
 t.mock.method(Date,"now",()=>now);
 const previous=process.env.OPS_PILOT_ALERT_EMAIL;
 process.env.OPS_PILOT_ALERT_EMAIL="configured@example.invalid";
 try {
  for(const code of codes){await pilotOperatorAlert(code);await pilotOperatorAlert(code);}
  assert.equal(networkCalls,0);
  assert.equal(logs.length,codes.length);
  assert.deepEqual(logs.map(row=>row[1]),codes);
  assert.ok(logs.every(row=>row[0]==="ops_voice_internal_alert"));
  now+=3600000;
  delete process.env.OPS_PILOT_ALERT_EMAIL;
  for(const code of codes)await pilotOperatorAlert(code);
  assert.equal(logs.length,codes.length*2);
  assert.equal(networkCalls,0);
  await assert.rejects(pilotOperatorAlert("unknown"),/invalid_pilot_alert/);
 } finally {
  if(previous===undefined)delete process.env.OPS_PILOT_ALERT_EMAIL;
  else process.env.OPS_PILOT_ALERT_EMAIL=previous;
 }
});
