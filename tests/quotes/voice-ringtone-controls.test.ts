import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync('src/app/ops/voice-copilot/ringtone-controls.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
function harness({muted=false,volume=25,call=true,expired=false}={}){
 const effects:Function[]=[],intervals:Function[]=[],timeouts:Function[]=[];let plays=0,stops=0,state=0,ref=0,now=100;
 const player={play(){plays++;},stop(){stops++;}};
 const states=[{tone:'warm',volume,muted},true,true,'',false],refs=[null,player,()=>{},null];
 const mocks:any={react:{useState:()=>[states[state++],()=>{}],useRef:()=>({current:refs[ref++]}),useEffect:(fn:Function)=>effects.push(fn)},'react/jsx-runtime':{jsx:()=>null,jsxs:()=>null},'./ringtone-audio':{defaultRingSettings:states[0],ringtoneNames:{warm:'Warm'}}};
 const exports:any={};vm.runInNewContext(code,{exports,require:(name:string)=>mocks[name]||{default:{}},navigator:{},AbortController,Date:{now:()=>now},setInterval:(fn:Function,delay:number)=>{assert.equal(delay,4000);intervals.push(fn);return 1;},clearInterval(){intervals.length=0;},setTimeout:(fn:Function)=>{timeouts.push(fn);return 1;},clearTimeout(){timeouts.length=0;}});
 const stopRef={current:()=>{}};exports.RingtoneControls({staffId:'rahim',call:call?{id:'one',expiresAt:expired?99:10000}:undefined,stopRef});
 const cleanup=effects[2]();return {stopRef,cleanup,intervals,timeouts,plays:()=>plays,stops:()=>stops,expire:()=>{now=10001;}};
}
test('incoming ringtone repeats every four seconds and local dismissal stops repetition',()=>{
 const h=harness();assert.equal(h.plays(),1);h.intervals[0]();assert.equal(h.plays(),2);h.stopRef.current();assert.equal(h.intervals.length,0);assert.ok(h.stops()>0);
});
test('muted, zero-volume, absent and expired calls remain silent',()=>{
 for(const options of [{muted:true},{volume:0},{call:false},{expired:true}]){const h=harness(options);assert.equal(h.plays(),0);assert.equal(h.intervals.length,0);}
});
test('expired calls and effect cleanup stop ringtone',()=>{
 const h=harness();h.expire();h.intervals[0]();assert.equal(h.plays(),1);assert.equal(h.intervals.length,0);
 const other=harness();other.cleanup();assert.equal(other.intervals.length,0);assert.ok(other.stops()>0);
});
