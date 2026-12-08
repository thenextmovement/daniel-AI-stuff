import test from "node:test";
import assert from "node:assert/strict";
import {recordedSegments,channelSegments} from "../../src/lib/ops/voice-pilot-transcription";
test("keeps both voices, time positions, and full text without guessing roles",()=>{
 const r=recordedSegments({segments:[{speaker:"A",text:"Guten Tag",start:0,end:1},{speaker:"B",text:"Hallo",start:1.5,end:2}]});
 assert.equal(r.complete,true);assert.equal(r.segments[1].speaker,"speaker_2");assert.equal(r.segments[1].startMs,1500);
});
test("single voice is not marked complete",()=>assert.equal(recordedSegments({segments:[{speaker:"A",text:"Hallo",start:0,end:1}]}).complete,false));
test("empty, malformed and ambiguous transcripts fail visibly",()=>{
 for(const data of [{segments:[]},{segments:[{speaker:"A",text:"Hallo",start:-1,end:1}]},{segments:["A","B","C"].map(speaker=>({speaker,text:"Hallo",start:0,end:1}))}])assert.throws(()=>recordedSegments(data));
});

test("channel identity is independent of speaking order and anonymous diarization labels",()=>{
 const customer=channelSegments({segments:[{speaker:"B",text:"Ich möchte bestellen",start:0,end:1}]},"customer",250);
 const operator=channelSegments({segments:[{speaker:"A",text:"Gern",start:1,end:2}]},"operator",100);
 assert.equal(customer[0].speaker,"customer");assert.equal(customer[0].startMs,250);
 assert.equal(operator[0].speaker,"operator");assert.equal(operator[0].startMs,1100);
});
test("a silent leg is empty without manufacturing a second voice",()=>{
 assert.deepEqual(channelSegments({segments:[]},"operator",0),[]);
 assert.throws(()=>channelSegments({segments:[]},"operator",-1));
});
