import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PilotCalls} from "./calls.mjs";
const staffId="c618927b-6b4e-425d-917a-be72e7b905bf";
const input={id:"cc956262-4bfc-4d5d-87bc-80344af66654",staffId,deviceId:"device",customerId:"customer",requestId:"request",stage:"request",phone:"+4915904209999"};
function setup(t){const dir=mkdtempSync(join(tmpdir(),"pilot-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));let now=100000; const path=join(dir,"calls.json");return {path,clock:()=>now,setNow:n=>{now=n},calls:new PilotCalls(path,()=>now)};}
test("rejects a different staff member or destination before reserving",t=>{const {calls}=setup(t);assert.throws(()=>calls.reserve({...input,phone:"+4915111111111"}));assert.throws(()=>calls.reserve({...input,staffId:"other"}));assert.equal(calls.list().length,0);});
test("reservation survives restart; idempotency cannot change its customer",t=>{const {calls,path,clock}=setup(t);calls.reserve(input);const again=new PilotCalls(path,clock);assert.equal(again.reserve(input).id,input.id);assert.throws(()=>again.reserve({...input,customerId:"other"}));});
test("second simultaneous call is blocked and SIP token can be claimed only once",t=>{const {calls}=setup(t);calls.reserve(input);assert.throws(()=>calls.reserve({...input,id:"ca956262-4bfc-4d5d-87bc-80344af66654"}));calls.claim(input.id,"browser-1");assert.throws(()=>calls.claim(input.id,"browser-2"));assert.equal(calls.get(input.id).agentChannel,"browser-1");});
test("cancelled or expired reservation never dispatches",t=>{const {calls,setNow}=setup(t);calls.reserve(input);calls.cancel(input.id);assert.throws(()=>calls.claim(input.id,"browser-1"));calls.ended(input.id);calls.reserve({...input,id:"ca956262-4bfc-4d5d-87bc-80344af66654"});setNow(200000);assert.throws(()=>calls.claim("ca956262-4bfc-4d5d-87bc-80344af66654","browser-2"));});
test("late answer after cancellation never reopens call or earns talk seconds",t=>{const {calls}=setup(t);calls.reserve(input);calls.claim(input.id,"browser-1");calls.cancel(input.id);assert.equal(calls.answer(input.id),false);calls.ended(input.id);assert.equal(calls.get(input.id).talkSeconds,0);assert.equal(calls.get(input.id).state,"ended");});
test("talk duration excludes ringing and duplicate end events cannot extend it",t=>{const {calls,setNow}=setup(t);calls.reserve(input);calls.claim(input.id,"browser-1");setNow(130000);assert.equal(calls.answer(input.id),true);setNow(190000);calls.ended(input.id);setNow(220000);calls.ended(input.id);assert.equal(calls.get(input.id).talkSeconds,60);assert.equal(calls.get(input.id).answeredAt,130000);assert.equal(calls.get(input.id).endedAt,190000);});
test("cleanup latency does not increase measured talk duration",t=>{const {calls,setNow}=setup(t);calls.reserve(input);calls.claim(input.id,"browser");setNow(130000);calls.answer(input.id);setNow(189000);calls.disconnected(input.id,189000);setNow(250000);calls.ended(input.id);assert.equal(calls.get(input.id).talkSeconds,59);assert.equal(calls.get(input.id).durationConfirmed,true);});
