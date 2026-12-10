import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PilotCalls,PILOT_STAFF,PILOT_PHONE} from "./calls.mjs";
const staffId="c618927b-6b4e-425d-917a-be72e7b905bf";
const input={id:"cc956262-4bfc-4d5d-87bc-80344af66654",staffId,deviceId:"device",customerId:"customer",requestId:"request",stage:"request",phone:"+4915904209999"};
function setup(t){const dir=mkdtempSync(join(tmpdir(),"pilot-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));let now=100000; const path=join(dir,"calls.json");return {path,clock:()=>now,setNow:n=>{now=n},calls:new PilotCalls(path,()=>now)};}
test("rejects invalid staff identity or destination before reserving",t=>{const {calls}=setup(t);assert.throws(()=>calls.reserve({...input,phone:"sip:invalid"}));assert.throws(()=>calls.reserve({...input,staffId:"other"}));assert.equal(calls.list().length,0);});
test("reservation survives restart; idempotency cannot change its customer",t=>{const {calls,path,clock}=setup(t);calls.reserve(input);const again=new PilotCalls(path,clock);assert.equal(again.reserve(input).id,input.id);assert.throws(()=>again.reserve({...input,customerId:"other"}));});
test("second simultaneous call is blocked and SIP token can be claimed only once",t=>{const {calls}=setup(t);calls.reserve(input);assert.throws(()=>calls.reserve({...input,id:"ca956262-4bfc-4d5d-87bc-80344af66654"}));calls.claim(input.id,"browser-1");assert.throws(()=>calls.claim(input.id,"browser-2"));assert.equal(calls.get(input.id).agentChannel,"browser-1");});
test("cancelled or expired reservation never dispatches",t=>{const {calls,setNow}=setup(t);calls.reserve(input);calls.cancel(input.id);assert.throws(()=>calls.claim(input.id,"browser-1"));calls.ended(input.id);calls.reserve({...input,id:"ca956262-4bfc-4d5d-87bc-80344af66654"});setNow(200000);assert.throws(()=>calls.claim("ca956262-4bfc-4d5d-87bc-80344af66654","browser-2"));});
test("late answer after cancellation never reopens call or earns talk seconds",t=>{const {calls}=setup(t);calls.reserve(input);calls.claim(input.id,"browser-1");calls.cancel(input.id);assert.equal(calls.answer(input.id),false);calls.ended(input.id);assert.equal(calls.get(input.id).talkSeconds,0);assert.equal(calls.get(input.id).state,"ended");});
test("talk duration excludes ringing and duplicate end events cannot extend it",t=>{const {calls,setNow}=setup(t);calls.reserve(input);calls.claim(input.id,"browser-1");setNow(130000);assert.equal(calls.answer(input.id),true);setNow(190000);calls.ended(input.id);setNow(220000);calls.ended(input.id);assert.equal(calls.get(input.id).talkSeconds,60);assert.equal(calls.get(input.id).answeredAt,130000);assert.equal(calls.get(input.id).endedAt,190000);});
test("cleanup latency does not increase measured talk duration",t=>{const {calls,setNow}=setup(t);calls.reserve(input);calls.claim(input.id,"browser");setNow(130000);calls.answer(input.id);setNow(189000);calls.disconnected(input.id,189000);setNow(250000);calls.ended(input.id);assert.equal(calls.get(input.id).talkSeconds,59);assert.equal(calls.get(input.id).durationConfirmed,true);});
test("quality observations survive call completion without retaining network addresses",()=>{
 const dir=mkdtempSync(join(tmpdir(),"quality-"));
 try{
  const file=join(dir,"calls.json"),calls=new PilotCalls(file);
  const row=calls.reserve({id:"cc956262-4bfc-4d5d-87bc-80344af66654",staffId:PILOT_STAFF,deviceId:"device",customerId:"customer",requestId:"request",stage:"request",phone:PILOT_PHONE});
  calls.quality(row.id,"operator",{rxcount:200,rxploss:4,rxjitter:0.03,rtt:0.15,remote_address:"omit",txjitter:NaN});
  calls.quality(row.id,"operator",{rxcount:400,rxploss:4,rxjitter:0.01,rtt:0.1});
  calls.ended(row.id);
  const q=new PilotCalls(file).get(row.id).audioQuality.operator;
  assert.equal(q.rxcount,400);assert.equal(q.peakRxJitter,0.03);assert.equal(q.remote_address,undefined);assert.equal(q.txjitter,undefined);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("free dial persists without a customer and cannot be rebound on retry",t=>{
 const {calls,path,clock}=setup(t);const free={...input,customerId:null,requestId:null,stage:"free"};
 calls.reserve(free);const restarted=new PilotCalls(path,clock);
 assert.equal(restarted.reserve(free).customerId,null);
 assert.equal(restarted.get(input.id).phone,"+4915904209999");
 assert.throws(()=>restarted.reserve({...free,customerId:"customer"}),/binding_conflict/);
});
test("free dial can bind only a customer without inventing a request",t=>{
 const {calls}=setup(t);const row=calls.reserve({...input,requestId:null,stage:"free"});
 assert.equal(row.customerId,"customer");assert.equal(row.requestId,null);
});
test("missing binding remains forbidden for lead calls and free calls cannot invent a phase",t=>{
 const {calls}=setup(t);
 assert.throws(()=>calls.reserve({...input,customerId:null,requestId:null}));
 assert.throws(()=>calls.reserve({...input,stage:"free"}));
 assert.equal(calls.list().length,0);
});
