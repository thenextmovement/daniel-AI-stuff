import test from "node:test";
import assert from "node:assert/strict";
import {processRecordings} from "./recordings.mjs";
const id="12345678-1234-4234-8234-123456789abc";
function fixture(extra={}){const row={id,state:"ended",endedAt:100,recordingStatus:"recording",...extra};return {row,get:()=>structuredClone(row),recordingChannel:(_id,role,status)=>{row.recordingChannels[role]={...row.recordingChannels[role],status};},list:()=>[structuredClone(row)],recording:(id,status)=>{row.recordingStatus=status;}};}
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

test("recovers both separate roles after restart before transcription",async()=>{
 const c=fixture({recordingStatus:"ready",recordingChannels:{operator:{status:"recording",offsetMs:20},customer:{status:"recording",offsetMs:40}}});
 const paths=[];
 await processRecordings(c,async(_method,path)=>{paths.push(path);},async()=>{
  assert.equal(c.row.recordingChannels.operator.status,"ready");
  assert.equal(c.row.recordingChannels.customer.status,"ready");
  assert.equal(c.row.recordingChannels.customer.offsetMs,40);
  return{done:true};
 },10000);
 assert.equal(paths.length,2);assert.equal(c.row.recordingStatus,"complete");
});
test("waits for role recordings then falls back without inventing role evidence",async()=>{
 const c=fixture({recordingStatus:"ready",recordingChannels:{operator:{status:"recording",offsetMs:20},customer:{status:"recording",offsetMs:40}}});
 const missing=async()=>{throw Object.assign(Error(),{status:404});};
 await processRecordings(c,missing,async()=>assert.fail(),10000);
 assert.equal(c.row.recordingStatus,"ready");
 await processRecordings(c,missing,async()=>{
  assert.equal(c.row.recordingChannels.operator.status,"failed");
  assert.equal(c.row.recordingChannels.customer.status,"failed");
  return{done:true};
 },70000);
 assert.equal(c.row.recordingStatus,"complete");
});
