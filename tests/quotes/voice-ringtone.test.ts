import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRingtonePlayer,readRingSettings} from '../../src/app/ops/voice-copilot/ringtone-audio';
function audio(){
 const notes:any[]=[];const gain={setTargetAtTime(){},setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}};
 const context={state:'running',currentTime:0,destination:{},createGain:()=>({gain,connect(){},disconnect(){}}),createOscillator(){const n={frequency:{value:0},connect(){},disconnect(){},start(t:number){this.startAt=t;},stop(t?:number){this.stopAt=t;},startAt:0,stopAt:undefined as number|undefined};notes.push(n);return n;},close:async()=>{}};
 return {context:context as unknown as AudioContext,notes};
}
test('ringtone preferences handle missing/corrupt data, clamp volume and preserve mute',()=>{
 assert.deepEqual(readRingSettings(null),{tone:'warm',volume:25,muted:false});
 assert.deepEqual(readRingSettings('{'),readRingSettings(null));
 assert.deepEqual(readRingSettings('{"tone":"fake","volume":999,"muted":true}'),{tone:'warm',volume:100,muted:true});
 assert.deepEqual(readRingSettings('{"tone":"bell","volume":-1,"muted":false}'),{tone:'bell',volume:0,muted:false});
});
test('warm melody has eight low notes and over two seconds silence in four second cycle',()=>{
 const {context,notes}=audio();createRingtonePlayer(context).play('warm',25);
 assert.equal(notes.length,8);assert.ok(notes.every(n=>n.frequency.value>=196&&n.frequency.value<300));
 assert.ok(4-Math.max(...notes.map(n=>n.stopAt))>2);
});
test('zero volume and suspended audio cannot start notes; stopping cancels scheduled notes',()=>{
 const {context,notes}=audio();const player=createRingtonePlayer(context);
 player.play('warm',0);assert.equal(notes.length,0);
 Object.assign(context,{state:'suspended'});player.play('warm',25);assert.equal(notes.length,0);
 Object.assign(context,{state:'running'});player.play('warm',25);player.stop();assert.ok(notes.every(n=>n.stopAt===undefined));
});
test('all selectable tones generate a finite phrase shorter than the repeat interval',()=>{
 for(const tone of ['warm','double','bell','pling'] as const){const {context,notes}=audio();createRingtonePlayer(context).play(tone,25);assert.ok(notes.length>2);assert.ok(notes.every(n=>n.stopAt<4));}
});
