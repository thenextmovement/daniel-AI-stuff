import test from "node:test";
import assert from "node:assert/strict";
import {processRecordings} from "./recordings.mjs";
const id="12345678-1234-4234-8234-123456789abc";
function fixture(extra={}){const row={id,state:"ended",endedAt:100,recordingStatus:"recording",...extra};return {row,list:()=>[structuredClone(row)],recording:(id,status)=>{row.recordingStatus=status;}};}
test("recovers a missed recording event and processes after browser closed",async()=>{
 const c=fixture();let sent=0;await processRecordings(c,async()=>({}),async()=>{sent++;return{done:true};},10000);
 assert.equal(sent,1);assert.equal(c.row.recordingStatus,"complete");
});
test("restart retries unfinished processing but never completed or historical calls",async()=>{
 for(const status of ["processing","complete",undefined]){
  const c=fixture({recordingStatus:status});let sent=0;
  await processRecordings(c,async()=>({}),async()=>{sent++;return{done:true};},10000);
  assert.equal(sent,status==="processing"?1:0);
 }
});
test("missing recording is visibly failed, not a fabricated transcript",async()=>{
 const c=fixture();await processRecordings(c,async()=>{throw Object.assign(Error(),{status:404});},async()=>assert.fail(),70000);
 assert.equal(c.row.recordingStatus,"failed");
});
test("live calls never start postprocessing",async()=>{
 const c=fixture({state:"connected"});await processRecordings(c,async()=>assert.fail(),async()=>assert.fail(),70000);
});
