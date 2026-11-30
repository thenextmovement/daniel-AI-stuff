import assert from "node:assert/strict";
import {build} from "esbuild";
const state={revision:0,patches:[],queries:[],found:true};
globalThis.pilotTestState=state;
const modules={
 "@/lib/ops/voice-pilot-alert":`export async function pilotOperatorAlert(){throw new Error("no mail in isolated test");}`,
 "@/lib/quotes/supabase-rest":`export async function supabaseRequest(table,options,query){const s=globalThis.pilotTestState;s.queries.push(query);if(options.method==="PATCH"){s.patches.push(JSON.parse(options.body));s.revision=s.patches.at(-1).revision;return [];}return s.found?[{revision:s.revision}]:[];}`,
 "@/lib/ops/voice-pilot":`export const PILOT_STAFF="c618927b-6b4e-425d-917a-be72e7b905bf",PILOT_PHONE="+4915904209999";export function pilotToken(){return "test-token";}`,
 "@/lib/ops/voice-copilot-api":`export async function readVoiceCopilotJson(req){return req.json();}`,
 "next/server":`export const NextResponse={json:(data,options)=>new Response(JSON.stringify(data),options)};`
};
const built=await build({entryPoints:["src/app/api/internal/voice-pilot-events/route.ts"],bundle:true,write:false,platform:"node",format:"esm",plugins:[{name:"isolated",setup(b){b.onResolve({filter:/^(next\/server|@\/)/},args=>modules[args.path]?{path:args.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},args=>({contents:modules[args.path],loader:"js"}));}}]});
const {POST}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
const event={id:"00000000-0000-4000-8000-000000000003",staffId:"c618927b-6b4e-425d-917a-be72e7b905bf",deviceId:"device",customerId:"customer",requestId:"request",phone:"+4915904209999",revision:3,talkSeconds:61,durationConfirmed:true,state:"ended",answeredAt:100000,endedAt:161000};
const req=(body,token="test-token")=>new Request("https://ops.neontrip.de/api/internal/voice-pilot-events",{method:"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:JSON.stringify(body)});
assert.equal((await POST(req(event,"wrong"))).status,401);assert.equal(state.queries.length,0);
assert.equal((await POST(req(event))).status,200);assert.equal(state.patches.length,1);assert.equal(state.patches[0].talk_seconds,61);
assert.equal(state.queries[0].device_id,"eq.device");assert.equal(state.queries[0].phone,"eq."+event.phone);assert.equal(state.queries[1].revision,"lt.3");
await POST(req({...event,revision:2,talkSeconds:0}));await POST(req(event));assert.equal(state.patches.length,1);
assert.equal((await POST(req({...event,staffId:"0f828912-0611-4c89-a8d5-89ff52a6c202",revision:4}))).status,200);assert.equal(state.patches.length,2);
state.found=false;assert.equal((await POST(req({...event,revision:5}))).status,503);assert.equal(state.patches.length,2);
assert.equal((await POST(req({...event,phone:"+49123456789"}))).status,503);
console.log("PASS tracking authentication, immutable binding, stale/duplicate events and wrong destination");

