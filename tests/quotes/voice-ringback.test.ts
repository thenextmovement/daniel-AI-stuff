import test from "node:test";
import assert from "node:assert/strict";
import {RingbackTone} from "../../src/app/ops/voice-copilot/ringback-tone";
test("ringback stays local, starts once and stops immediately on answer/cancel",async()=>{
 let started=0,stopped=0,closed=0,resumed=0;
 const context={state:"running",currentTime:0,destination:{},resume:async()=>{resumed++},close:async()=>{closed++},createOscillator:()=>({type:"",frequency:{value:0},connect:()=>{},start:()=>{started++},stop:()=>{stopped++},disconnect:()=>{}}),createGain:()=>({gain:{setValueAtTime:()=>{},linearRampToValueAtTime:()=>{}},connect:()=>{},disconnect:()=>{}})};
 const tone=new RingbackTone(()=>context as unknown as AudioContext);
 await tone.prepare();assert.equal(resumed,1);assert.equal(started,0);
 tone.start();tone.start();assert.equal(started,1);
 tone.stop();assert.equal(stopped,1);
 tone.stop();assert.equal(stopped,1);
 tone.start();assert.equal(started,2);
 tone.dispose();assert.equal(stopped,2);assert.equal(closed,1);
});
