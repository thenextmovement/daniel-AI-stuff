import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
const code=ts.transpileModule(readFileSync('src/app/api/ops/voice-phone/pilot/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
const id='11111111-1111-4111-8111-111111111111';
async function context({owned=true,matched=true,requests=[{requestId:'one'},{requestId:'two'}]}={}){
 const exports:any={};let directoryReads=0;
 const contact={customerId:'customer',displayName:'Test',requestId:'latest'};
 const mocks:Record<string,unknown>={
  'next/server':{NextResponse:{json:(body:unknown)=>body}},
  '@/lib/ops/voice-copilot-api':{authorizeVoiceCopilotApi:async()=>null,voiceCopilotApiFailure:()=>({denied:true})},
  '@/lib/ops/voice-phone-identity':{currentPhoneDevice:async()=>({staff:{id:'staff'},device:{id:'device'}})},
  '@/lib/ops/voice-platform-contract':{requireVoiceUuid:(value:unknown)=>value},
  '@/lib/ops/voice-pilot':{pilotRequest:async()=>({call:{id,phone:'+49123456789',staffId:owned?'staff':'other',deviceId:'device',customerId:null}})},
  '@/lib/ops/voice-directory':{listVoiceDirectory:async()=>{directoryReads++;return {results:matched?[contact]:[],nextOffset:null};}},
  '@/lib/ops/voice-phone-incoming':{exactIncomingCustomer:(_phone:unknown,results:any[])=>results[0]||null},
  '@/lib/ops/voice-hot-leads':{voiceDirectoryAmounts:async()=>({results:requests})},
  '@/lib/quotes/validation':{QuoteValidationError:Error},
 };
 vm.runInNewContext(code,{exports,require:(name:string)=>mocks[name]||{},process:{env:{OPS_PILOT_ENABLED:'true'}}});
 const result=await exports.GET({nextUrl:new URL('https://ops.neontrip.de/api/ops/voice-phone/pilot?id='+id+'&context=1')});
 return {result,directoryReads};
}
test('context requires call ownership before looking up customers',async()=>{
 const {result,directoryReads}=await context({owned:false});assert.equal(result.denied,true);assert.equal(directoryReads,0);
});
test('context offers all matching requests without assuming the latest is the right one',async()=>{
 const {result}=await context();assert.equal(result.contact.requestId,null);assert.equal(result.requests.length,2);
});
test('unknown caller remains unassigned',async()=>{
 const {result}=await context({matched:false});assert.equal(result.contact,null);assert.equal(result.requests.length,0);
});
