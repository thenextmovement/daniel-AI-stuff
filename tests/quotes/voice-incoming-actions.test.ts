import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code=ts.transpileModule(readFileSync('src/app/ops/voice-copilot/pilot-incoming.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const id='11111111-1111-4111-8111-111111111111';
async function exercise({busy=false,receiving=true,ringing=true,type='incoming-accept',trusted=true}={}){
 const effects:Array<()=>unknown>=[],accepted:string[]=[],errors:unknown[]=[],listeners=new Map();let state=0,reads=0;
 const exports:any={};
 const react={useState:(initial:unknown)=>[state++===0?receiving:initial,(v:unknown)=>errors.push(v)],useRef:(v:unknown)=>({current:v}),useEffect:(fn:()=>unknown)=>effects.push(fn)};
 const navigator={serviceWorker:{addEventListener:(type:string,fn:unknown)=>listeners.set(type,fn),removeEventListener:()=>{}}};
 vm.runInNewContext(code,{exports,require:(name:string)=>name==='react'?react:name==='react-dom'?{createPortal:()=>null}:name==='react/jsx-runtime'?{jsx:()=>null,jsxs:()=>null}:{default:{}},navigator,URL,location:{origin:'https://ops.neontrip.de'},Date,fetch:async()=>{reads++;return {ok:true,json:async()=>({receiving,incoming:ringing?[{id,expiresAt:Date.now()+60000}]:[]})};}});
 exports.PilotIncoming({publicKey:'test',busy,onAccept:async(value:string)=>{accepted.push(value);}});
 // Run the effect that installs native action handling, without polling or subscribing.
 effects[3]();
 listeners.get('message')({data:{type,id},source:{scriptURL:trusted?'https://ops.neontrip.de/ops-incoming-sw.js':'https://ops.neontrip.de/other.js'}});
 await new Promise(resolve=>setImmediate(resolve));
 return {accepted,reads,errors};
}
test('native Accept rechecks eligibility and invokes the existing acceptance callback once',async()=>{
 const result=await exercise();assert.deepEqual(result.accepted,[id]);assert.equal(result.reads,1);
});
test('focus, untrusted messages, disabled reception and busy phones never accept',async()=>{
 for(const options of [{type:'incoming-focus'},{trusted:false},{receiving:false},{busy:true}]){
  const result=await exercise(options);assert.deepEqual(result.accepted,[]);assert.equal(result.reads,0);
 }
});
test('ended call cannot be accepted from a stale notification',async()=>{
 const result=await exercise({ringing:false});assert.deepEqual(result.accepted,[]);assert.equal(result.reads,1);assert.ok(result.errors.includes('Dieser Anruf ist nicht mehr verfügbar.'));
});
