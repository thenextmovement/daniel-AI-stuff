import assert from "node:assert/strict";
import {build} from "esbuild";
const state={coverage:{totalRequests:50,calledRequests:35,allCalledRequests:40,manuallyConfirmedRequests:17},staff:null,denied:false,rows:[],queries:[]};globalThis.commissionTest=state;
const mocks={
"@/lib/ops/voice-pilot-alert":`export async function pilotOperatorAlert(){}`,
"next/server":`export const NextResponse={json:(data,options)=>new Response(JSON.stringify(data),options)};`,
"@/lib/ops/voice-copilot-api":`export async function authorizeVoiceCopilotApi(){return globalThis.commissionTest.denied?new Response(null,{status:401}):null}export function voiceCopilotApiFailure(){return new Response(null,{status:503})}`,
"@/lib/ops/voice-phone-identity":`export async function currentPhoneDevice(){return {staff:{id:globalThis.commissionTest.staff}}}`,
"@/lib/quotes/supabase-rest":`export async function supabaseRequest(table,opts,q){const s=globalThis.commissionTest;if(table==="rpc/voice_commission_coverage"){if(JSON.parse(opts.body).p_month!=="2026-12")throw new Error("month");return s.coverage;}s.queries.push(q);return s.rows.slice(q.offset,q.offset+q.limit)}`
};
const built=await build({entryPoints:["src/app/api/ops/voice-phone/commission/route.ts"],bundle:true,write:false,platform:"node",format:"esm",plugins:[{name:"isolated",setup(b){b.onResolve({filter:/.*/},a=>mocks[a.path]?{path:a.path,namespace:"mock"}:null);b.onLoad({filter:/.*/,namespace:"mock"},a=>({contents:mocks[a.path],loader:"js"}));}}]});
const {GET}=await import("data:text/javascript;base64,"+Buffer.from(built.outputFiles[0].text).toString("base64"));
const req={nextUrl:new URL("https://ops.neontrip.de/api/ops/voice-phone/commission?month=2026-12")};
state.denied=true;assert.equal((await GET(req)).status,401);state.denied=false;
assert.equal((await GET(req)).status,403);assert.equal(state.queries.length,0);
state.staff="other";assert.equal((await GET(req)).status,403);
state.staff="0f828912-0611-4c89-a8d5-89ff52a6c202";
const row={offer_id:"offer",customer_id:"customer",signed_at:"2026-12-01T12:00:00Z",qualifying_call_id:"call",excluded:false,review_reason:null,sign_net_cents:50000,extras_net_cents:1000};
state.rows=Array.from({length:201},(_,i)=>({...row,offer_id:"offer-"+i}));
state.rows.push({...row,excluded:true},{...row,qualifying_call_id:null},{...row,review_reason:"amounts_need_review"});
const response=await GET(req),data=await response.json();
assert.equal(response.status,200);assert.equal(data.creditedOffers,201);assert.equal(data.reviewOffers,1);
assert.equal(data.signNetCents,10050000);assert.equal(data.commission.totalCents,54510);assert.equal(data.nextGoal,110000);
assert.deepEqual(state.queries.map(q=>q.offset),[0,200,204]);assert.match(response.headers.get("cache-control"),/no-store/);
assert.equal((await GET({nextUrl:new URL(req.nextUrl.origin+"?month=2026-11")})).status,422);
console.log("PASS commission authorization, pagination, exclusion, totals and month boundaries");
for(const staff of ["c618927b-6b4e-425d-917a-be72e7b905bf","0f828912-0611-4c89-a8d5-89ff52a6c201"]) {
 state.staff=staff;
 const result=await GET(req);
 assert.equal(result.status,200);
 assert.deepEqual((await result.json()).commission,data.commission,"viewers see identical Fabienne totals");
}
state.staff=null;assert.equal((await GET(req)).status,403);
console.log("PASS Rahim and Daniel read-only access; missing and other identities denied");

state.staff="0f828912-0611-4c89-a8d5-89ff52a6c202";
assert.deepEqual(data.callCoverage,{...state.coverage,percent:70});
state.rows=[{...row,qualifying_call_id:null,manual_confirmation_id:"manual"}];
let manual=await (await GET(req)).json();assert.equal(manual.creditedOffers,1);assert.equal(manual.nextGoal,60000);
state.rows=[{...row,manual_confirmation_id:"manual"}];assert.equal((await (await GET(req)).json()).creditedOffers,1);
state.rows=[];state.coverage={totalRequests:0,calledRequests:0,allCalledRequests:0,manuallyConfirmedRequests:0};
assert.equal((await (await GET(req)).json()).callCoverage.percent,0);
for(const [revenue,next] of [[6000000,70000],[7000000,80000],[9000000,100000],[20000000,null]]) {
 state.rows=[{...row,sign_net_cents:revenue}];assert.equal((await (await GET(req)).json()).nextGoal,next);
}
console.log("PASS manual qualification, no double credit, next tier boundaries and empty coverage");

state.rows=[{...row,qualifying_call_id:null,store_visit_id:"visit"}];assert.equal((await (await GET(req)).json()).creditedOffers,1);
state.rows=[{...row,manual_confirmation_id:"manual",store_visit_id:"visit"}];assert.equal((await (await GET(req)).json()).creditedOffers,1);
console.log("PASS store consultation qualification and no duplicate commission");
