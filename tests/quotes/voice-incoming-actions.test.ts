import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const code=ts.transpileModule(readFileSync('src/app/ops/voice-copilot/pilot-incoming.tsx','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const id='11111111-1111-4111-8111-111111111111';
async function exercise({busy=false,receiving=true,ringing=true,type='incoming-accept',trusted=true,fail=false,blocked=false}={}){
 const effects:Array<()=>unknown>=[],accepted:string[]=[],errors:unknown[]=[],listeners=new Map();let state=0,reads=0;const opened:any[]=[];const tab={location:{href:"about:blank"},closed:false,focus(){},close(){this.closed=true;}};
 const exports:any={};
 const react={useState:(initial:unknown)=>[state++===0?receiving:initial,(v:unknown)=>errors.push(v)],useRef:(v:unknown)=>({current:v}),useEffect:(fn:()=>unknown)=>effects.push(fn)};
 const navigator={serviceWorker:{addEventListener:(type:string,fn:unknown)=>listeners.set(type,fn),removeEventListener:()=>{}}};
 vm.runInNewContext(code,{exports,require:(name:string)=>name==='react'?react:name==='react-dom'?{createPortal:()=>null}:name==='react/jsx-runtime'?{jsx:()=>null,jsxs:()=>null}:{default:{}},window:{open:(...args:unknown[])=>{opened.push(args);return blocked?null:tab;}},navigator,URL,location:{origin:'https://ops.neontrip.de'},Date,fetch:async()=>{reads++;return {ok:true,json:async()=>({receiving,incoming:ringing?[{id,expiresAt:Date.now()+60000}]:[]})};}});
 exports.PilotIncoming({publicKey:'test',busy,onAccept:async(value:string)=>{accepted.push(value);if(fail)throw new Error("Unavailable");}});
 // Run the effect that installs native action handling, without polling or subscribing.
 effects[3]();
 listeners.get('message')({data:{type,id},source:{scriptURL:trusted?'https://ops.neontrip.de/ops-incoming-sw.js':'https://ops.neontrip.de/other.js'}});
 await new Promise(resolve=>setImmediate(resolve));
 return {accepted,reads,errors,opened,tab};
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

test('accepted call opens a separate context tab; failed acceptance closes the reserved tab',async()=>{
 const ok=await exercise();assert.equal(ok.opened.length,1);assert.equal(ok.tab.location.href,'/ops/voice-copilot?incomingContext='+id);
 const failed=await exercise({fail:true});assert.equal(failed.tab.closed,true);assert.equal(failed.tab.location.href,'about:blank');
 const blocked=await exercise({blocked:true});assert.deepEqual(blocked.accepted,[id]);assert.ok(blocked.errors.includes('/ops/voice-copilot?incomingContext='+id));
});
test('in-page Ignore and Reject only dismiss locally and never call acceptance or an API',async()=>{
 for(const label of ['Ignorieren','Ablehnen']){
  const exports:any={},nodes:any[]=[],stored:any[]=[],accepted:any[]=[];let state=0;
  const jsx=(type:unknown,props:any)=>{const node={type,props};nodes.push(node);return node;};
  const react={useState:(initial:unknown)=>[state===0?(state++,true):state++===3?[{id,phone:'Test',expiresAt:Date.now()+60000}]:initial,()=>{}],useRef:(v:unknown)=>({current:v}),useEffect:()=>{}};
  vm.runInNewContext(code,{exports,require:(name:string)=>name==='react'?react:name==='react-dom'?{createPortal:(v:unknown)=>v}:name==='react/jsx-runtime'?{jsx,jsxs:jsx}:{default:{}},document:{body:{}},localStorage:{setItem:(...args:unknown[])=>stored.push(args)},fetch:()=>{throw new Error('No network action allowed');}});
  exports.PilotIncoming({publicKey:'test',busy:false,onAccept:async()=>accepted.push(id)});
  const button=nodes.find(n=>n.type==='button'&&n.props.children===label);assert.ok(button);button.props.onClick();
  assert.deepEqual(stored,[['ops-dismissed-'+id,'1']]);assert.equal(accepted.length,0);
 }
});
