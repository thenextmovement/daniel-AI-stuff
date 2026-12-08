import test from "node:test";
import assert from "node:assert/strict";
import {recordedSegments} from "../../src/lib/ops/voice-pilot-transcription";
test("keeps both voices, time positions, and full text without guessing roles",()=>{
 const r=recordedSegments({segments:[{speaker:"A",text:"Guten Tag",start:0,end:1},{speaker:"B",text:"Hallo",start:1.5,end:2}]});
 assert.equal(r.complete,true);assert.equal(r.segments[1].speaker,"speaker_2");assert.equal(r.segments[1].startMs,1500);
});
test("single voice is not marked complete",()=>assert.equal(recordedSegments({segments:[{speaker:"A",text:"Hallo",start:0,end:1}]}).complete,false));
test("empty, malformed and ambiguous transcripts fail visibly",()=>{
 for(const data of [{segments:[]},{segments:[{speaker:"A",text:"Hallo",start:-1,end:1}]},{segments:["A","B","C"].map(speaker=>({speaker,text:"Hallo",start:0,end:1}))}])assert.throws(()=>recordedSegments(data));
});
