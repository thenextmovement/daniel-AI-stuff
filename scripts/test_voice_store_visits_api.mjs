import assert from "node:assert/strict";
import {build} from "esbuild";
const state={staff:null,denied:false,writes:[]};globalThis.visitTest=state;
const mocks={
 "next/server":`export const NextResponse={json:(d,o)=>new Response(JSON.stringify(d),o)};`,
 "@/lib/ops/voice-copilot-api":`export async function authorizeVoiceCopilotApi(){return globalThis.visitTest.denied?new Response(null,{status:401}):null}export async function readVoiceCopilotJson(r){return r.json()}export function voiceCopilotApiFailure(e){return new Response(null,{status:e.status||500})}`,
 "@/lib/ops/voice-phone-identity":`export async function currentPhoneDevice(){return globalThis.visitTest.staff?{staff:{id:globalThis.visitTest.staff}}:null}`,
 "@/lib/quotes/supabase-rest":`export class SupabaseRestError extends Error{};export async function supabaseRequest(path,opts){globalThis.visitTest.writes.push({path,body:JSON.parse(opts.body)});return {id:JSON.parse(opts.body).p_id}}`
};
const built=await build({entryPoints:["src/app/api/ops/voice-phone/store-visits/route.ts"],bundle:true,write:false,platform:"node",format:"esm",plugins:[{name:"isolated",setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],loader:"js"}));}}]});
const {POST}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
const body={id:"00000000-0000-4000-8000-000000000080",requestId:"00000000-0000-4000-8000-000000000003",customerId:"00000000-0000-4000-8000-000000000002",date:"2026-12-01",hour:"14",minute:"30",staffId:"spoofed"};
const req=(data=body)=>({json:async()=>data});
state.denied=true;assert.equal((await POST(req())).status,401);state.denied=false;
assert.equal((await POST(req())).status,403);state.staff="other";assert.equal((await POST(req())).status,403);assert.equal(state.writes.length,0);
for(const staff of ["0f828912-0611-4c89-a8d5-89ff52a6c202","c618927b-6b4e-425d-917a-be72e7b905bf","0f828912-0611-4c89-a8d5-89ff52a6c201"]){state.staff=staff;const response=await POST(req());assert.equal(response.status,200);assert.equal(state.writes.at(-1).body.p_actor,staff);assert.equal(state.writes.at(-1).body.p_visited_at,"2026-12-01T13:30:00Z");assert.equal(state.writes.at(-1).body.p_staff_id,undefined);}
for(const data of [{...body,date:"2099-12-01"},{...body,requestId:"other"},{...body,hour:"24"},{...body,customerId:null},{...body,id:null}])assert.equal((await POST(req(data))).status,422);
assert.equal(state.writes.length,3);console.log("PASS store-visit auth, identity, precise time and validation before writes");
