import test from "node:test";
import assert from "node:assert/strict";
import {listVoiceHotLeads} from "../../src/lib/ops/voice-hot-leads";
test("called today includes handled contacts, uses selected employee, Berlin day and latest evidence per request",async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const staff="0f828912-0611-4c89-a8d5-89ff52a6c202",customer="11111111-1111-4111-8111-111111111111";
 const base={customer_id:customer,trello_card_id:null,offer_ids:[],title:null,created_at:"2026-01-01T10:00:00Z",status:"won",deal_status:"won",name:"Test",company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:"reached",source_at:null,handled_at:null,due_date:null,revision:0,blocked:false,callback_at:null};
 const rows=[{...base,id:"a",request_id:"a"},{...base,id:"b",request_id:"b"}];
 try{
 Object.assign(process.env,{SUPABASE_URL:"https://db.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic",NEONTRIP_OFFERS_BASE_URL:"https://offers.invalid",NEONTRIP_OFFERS_INTERNAL_API_KEY:"synthetic"});
 globalThis.fetch=async input=>{
  const u=new URL(String(input));
  if(u.hostname==='offers.invalid')return Response.json({results:[],nextCursor:null});
  if(u.pathname.endsWith('voice_hot_lead_candidates'))return Response.json(rows);
  assert.equal(u.searchParams.get('staff_id'),'eq.'+staff);
  if(u.pathname.endsWith('voice_manual_call_confirmations')){
   assert.equal(u.searchParams.get('revoked_at'),'is.null');
   assert.equal(u.searchParams.get('and'),'(called_at.gte.2026-12-03T23:00:00Z,called_at.lt.2026-12-04T23:00:00Z)');
   return Response.json([{request_id:'a',customer_id:customer,called_at:'2026-12-04T08:00:00Z'},{request_id:'a',customer_id:customer,called_at:'2026-12-04T11:00:00Z'},{request_id:'b',customer_id:customer,called_at:'2026-12-04T09:00:00Z'}]);
  }
  if(u.pathname.endsWith('voice_pilot_calls')){assert.equal(u.searchParams.get('direction'),'eq.outbound');return Response.json([{request_id:'b',customer_id:customer,created_at:'2026-12-04T12:00:00Z'}]);}
  if(u.pathname.endsWith('voice_phone_calls')){assert.equal(u.searchParams.get('direction'),'eq.outbound');return Response.json([{request_id:'unrelated',customer_id:customer,created_at:'2026-12-04T12:30:00Z'}]);}
  if(u.pathname.endsWith('voice_placetel_calls'))return Response.json([{dialed_at:'2026-12-04T13:00:00Z',voice_call_sessions:{bound_request_id:'a',context_snapshot:{placetel_customer_id:customer}}}]);
  return Response.json([]);
 };
 const data=await listVoiceHotLeads('called_today','priority',0,new Date('2026-12-04T12:00:00Z'),'all','all','all',staff);
 assert.equal(data.total,2);
 assert.deepEqual(data.results.map(x=>x.requestId),['a','b']);
 assert.equal(data.results[0].calledAt,'2026-12-04T13:00:00Z');
 assert.equal(data.results[1].calledAt,'2026-12-04T12:00:00Z');
 await assert.rejects(()=>listVoiceHotLeads('called_today','priority',0,new Date(),'all','all','all','invalid'));
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});
