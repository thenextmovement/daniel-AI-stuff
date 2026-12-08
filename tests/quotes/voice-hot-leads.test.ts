import test from "node:test";
import assert from "node:assert/strict";
import {berlinDate,shiftLeadDate,contactSegment} from "../../src/lib/ops/voice-hot-lead-rules";
test("Berlin day and week shifts cross DST and month boundaries correctly",()=>{
 assert.equal(berlinDate(new Date("2026-11-22T23:30:00Z")),"2026-11-23");
 assert.equal(shiftLeadDate("2026-10-24",1),"2026-10-25");
 assert.equal(shiftLeadDate("2026-12-28",7),"2027-01-04");
});
test("domain indicator has unknown for missing email and handles private domains",()=>{
 assert.equal(contactSegment("Test@GMAIL.com"),"Privat");
 assert.equal(contactSegment("test@company.de"),"B2B");
 assert.equal(contactSegment(null),null);
});

import {listVoiceHotLeads,saveVoiceHotLead} from "../../src/lib/ops/voice-hot-leads";
test("feed binds exact request, sorts globally and excludes closed, blocked and future callbacks, without interpreting call end as reached",async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const base={request_id:"request",customer_id:"customer",trello_card_id:null,title:"Synthetic",created_at:"2026-11-22T09:00:00Z",status:"new",deal_status:"open",name:"Test",company:null,company_name:null,email:"test@gmail.com",phone:null,additional_phones:["+4930123456"],estimated_amount:100,list_status:null,source_at:null,handled_at:null,due_date:null,revision:0,last_confirmed_call:null,blocked:false,callback_at:null};
 const rows=[{...base,id:"eligible"},{...base,id:"won",status:"won"},{...base,id:"blocked",blocked:true},{...base,id:"called",last_confirmed_call:"2026-11-22T10:00:00Z"},{...base,id:"callback",callback_at:"2026-11-23T10:00:00Z"},{...base,id:"expensive",estimated_amount:1000},{...base,id:"old-due",created_at:"2026-09-01T00:00:00Z",list_status:"scheduled",source_at:"2026-09-01T00:00:00Z",handled_at:"2026-11-21T10:00:00Z",due_date:"2026-11-22",revision:1}];
 const calls:string[]=[];
 try{
  process.env.SUPABASE_URL="https://db.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="synthetic";process.env.NEONTRIP_OFFERS_BASE_URL="https://offers.invalid";process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY="synthetic";
  globalThis.fetch=async(input,init)=>{const url=new URL(String(input));calls.push(url.pathname);assert.equal(init?.method||"GET","GET");return Response.json(url.hostname==="offers.invalid"?{results:[],nextCursor:null}:url.pathname==="/rest/v1/voice_hot_lead_candidates"?rows:[]);};
  const data=await listVoiceHotLeads("today","amount",0,new Date("2026-11-22T12:00:00Z"));
  assert.deepEqual(data.results.map(x=>x.id),["expensive","called","eligible","old-due"]);
  assert.equal(data.results[0].phone,"+4930123456");
  assert.equal(data.results.find(x=>x.id==="old-due")?.callbackSource,"Anlass nicht dokumentiert");
  assert.ok(calls.every(p=>["/rest/v1/voice_lead_assessments","/api/internal/offers/voice-leads","/rest/v1/voice_hot_lead_candidates","/rest/v1/request_segmentation_latest_classification","/rest/v1/master_requests","/rest/v1/master_customers","/rest/v1/customer_linked_shopify_orders"].includes(p)));
  assert.equal(data.results[0].intelligence?.previousOrders,0);
  assert.equal(data.results[0].intelligence?.researchStatus,"Noch keine Recherche verfügbar");
  globalThis.fetch=async()=>new Response("failure",{status:502});
  await assert.rejects(()=>listVoiceHotLeads("today","priority",0));
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});
test("invalid state writes are rejected before any database call",async()=>{
 await assert.rejects(()=>saveVoiceHotLead({id:"invalid"}));
 await assert.rejects(()=>saveVoiceHotLead({id:"11111111-1111-4111-8111-111111111111",customerId:"22222222-2222-4222-8222-222222222222",status:"scheduled",revision:0,sourceAt:"2026-01-01T00:00:00Z",dueDate:"2026-02-30"}));
});

for (const offerCard of ["bbbbbbbbbbbbbbbbbbbbbbbb", "bbbbbbbbbbbbbbbbbbbbbbbb:special:1795193649198"]) test("canonical offer ID links an offer including special import: "+offerCard,async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const inquiryCard="aaaaaaaaaaaaaaaaaaaaaaaa";
 const offer={id:"offer_123",trelloCardId:offerCard,offerNumber:"123",status:"SENT",totalGross:2584.93,currency:"EUR",createdAt:"2026-11-22T09:00:00Z",sentAt:null,viewedAt:null,closed:false};
 const row={id:"request-internal",request_id:"external",customer_id:"customer",trello_card_id:inquiryCard,offer_ids:["offer_123"],title:"Synthetic",created_at:"2026-11-01T09:00:00Z",status:"new",deal_status:"open",name:"Test",company:null,company_name:null,email:"test@gmail.com",phone:null,additional_phones:[],estimated_amount:null,list_status:null,source_at:null,handled_at:null,due_date:null,revision:0,last_confirmed_call:null,blocked:false,callback_at:null};
 const queried:string[]=[];
 try{
  process.env.SUPABASE_URL="https://db.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="synthetic";process.env.NEONTRIP_OFFERS_BASE_URL="https://offers.invalid";process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY="synthetic";
  globalThis.fetch=async(input)=>{
   const url=new URL(String(input));queried.push(url.search);
   if(url.hostname==="db.invalid" && url.searchParams.has("trello_card_id"))assert.equal(url.searchParams.get("trello_card_id")?.includes(":special:"),false);
   return Response.json(url.hostname==="offers.invalid"?{results:url.searchParams.has("cardIds")?[]:[offer],nextCursor:null}:[row]);
  };
  const data=await listVoiceHotLeads("today","amount",0,new Date("2026-11-22T12:00:00Z"));
  assert.equal(data.results.length,1);assert.equal(data.results[0].amount,2584.93);
  assert.equal(data.results[0].requestId,"external");assert.equal(data.results[0].offerNumber,"123");
  assert.ok(queried.some(q=>q.includes("ids=offer_123")));
  offer.currency="invalid";
  await assert.rejects(()=>listVoiceHotLeads("today","amount",0,new Date("2026-11-22T12:00:00Z")),/Invalid offers feed/);
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

test("offer age uses confirmed first send, filters before pagination and accepts inclusive limits",async()=>{
 const oldFetch=globalThis.fetch,env={...process.env},now=new Date("2026-11-23T12:00:00Z");
 const ages=[...Array(31).fill(10),1,3,5,7,14,30,60,90,90.01,null,-1];
 const rows=ages.map((_,i)=>({id:`r${i}`,request_id:`request${i}`,customer_id:`customer${i}`,offer_ids:[`o${i}`],trello_card_id:null,title:"Synthetic",created_at:"2026-11-22T09:00:00Z",status:"new",deal_status:"open",name:"Test",company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:null,source_at:null,handled_at:null,due_date:null,revision:0,blocked:false,callback_at:null}));
 const offers=ages.map((days,i)=>({id:`o${i}`,trelloCardId:null,offerNumber:`${i}`,status:"SENT",totalGross:100,currency:"EUR",createdAt:"2026-08-01T09:00:00Z",sentAt:days===null?null:new Date(now.getTime()-days*86400000).toISOString(),viewedAt:null,closed:false}));
 try{
  process.env.SUPABASE_URL="https://db.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="synthetic";process.env.NEONTRIP_OFFERS_BASE_URL="https://offers.invalid";process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY="synthetic";
  globalThis.fetch=async input=>Response.json(new URL(String(input)).hostname==='offers.invalid'?{results:offers,nextCursor:null}:rows);
  for(const days of [1,3,5,7,14,30,60,90]){
   const data=await listVoiceHotLeads('today','amount',0,now,'all','all',String(days));
   assert.equal(data.total,ages.filter(age=>age!==null&&age>=0&&age<=days).length);
   assert.equal(data.results.length,Math.min(30,data.total));
   assert.ok(data.results.every(lead=>lead.firstSentAt&&now.getTime()-Date.parse(lead.firstSentAt)<=days*86400000));
  }
  const page=await listVoiceHotLeads('today','amount',30,now,'all','all','90');
  assert.equal(page.results.length,9);assert.equal(page.nextOffset,null);
  const inquiry=await listVoiceHotLeads('today','amount',0,now,'inquiry','all','90');assert.equal(inquiry.total,0);
  await assert.rejects(()=>listVoiceHotLeads('today','amount',0,now,'all','all','91'));
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

test('today inquiry queue uses Berlin dates; optional overdue is only three days; handled calls stay out',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const base={request_id:'req',customer_id:'customer',trello_card_id:null,title:'Test',status:'new',deal_status:'open',name:'Test',company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:null,revision:0,blocked:false,callback_at:null};
 const rows=[{...base,id:'today',created_at:'2026-11-30T23:30:00Z'},{...base,id:'yesterday',created_at:'2026-11-30T12:00:00Z'},{...base,id:'three',created_at:'2026-11-28T12:00:00Z'},{...base,id:'four',created_at:'2026-11-27T12:00:00Z'},{...base,id:'future',created_at:'2026-12-02T12:00:00Z'},{...base,id:'called',created_at:'2026-12-01T10:00:00Z',last_confirmed_call:'2026-12-01T11:00:00Z'},{...base,id:'missed',created_at:'2026-12-01T10:00:00Z',outcomes:{1:'not_reached'}}];
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>Response.json(new URL(String(input)).hostname==='offers.invalid'?{results:[],nextCursor:null}:rows);
 assert.deepEqual((await listVoiceHotLeads('inquiries','newest',0,new Date('2026-12-01T12:00:00Z'))).results.map(x=>x.id),['today']);
 assert.deepEqual((await listVoiceHotLeads('inquiries_overdue','newest',0,new Date('2026-12-01T12:00:00Z'))).results.map(x=>x.id),['three','yesterday','today']);
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
test('each offer keeps its own first sent date and today includes the newly sent sibling',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const base={request_id:'req',customer_id:'customer',trello_card_id:null,title:'Test',status:'new',deal_status:'open',name:'Test',company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:null,revision:0,blocked:false,callback_at:null,created_at:'2026-11-20T12:00:00Z'};
 const rows=[{...base,id:'newVersion',offer_ids:['old','new']},{...base,id:'other',offer_ids:['other']}];
 const offer={trelloCardId:null,offerNumber:'TEST',status:'SENT',totalGross:100,currency:'EUR',viewedAt:null,closed:false};
 const offers=[{...offer,id:'old',createdAt:'2026-11-20T12:00:00Z',sentAt:'2026-11-20T13:00:00Z'},{...offer,id:'new',createdAt:'2026-11-21T12:00:00Z',sentAt:'2026-12-01T11:00:00Z'},{...offer,id:'other',createdAt:'2026-11-29T12:00:00Z',sentAt:'2026-11-30T13:00:00Z'}];
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>Response.json(new URL(String(input)).hostname==='offers.invalid'?{results:offers,nextCursor:null}:rows);
 const result=await listVoiceHotLeads('today','sent',0,new Date('2026-12-01T12:00:00Z'));
 assert.deepEqual(result.results.map(x=>x.id),['newVersion','other']);assert.equal(result.results[0].firstSentAt,'2026-12-01T11:00:00Z');
 assert.deepEqual((await listVoiceHotLeads('offers_today','sent',0,new Date('2026-12-01T12:00:00Z'))).results.map(x=>x.id),['newVersion']);
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

// Manual list completion must not fabricate a reached outcome.
test('called inquiry disappears while a later offer remains actionable',async()=>{
 const {leadQueue}=await import('../../src/lib/ops/voice-hot-lead-rules');
 const state={status:'called' as const,stage:1 as const,dueDate:null,dueAt:null,outcomes:{},handledAt:'2026-12-01T10:00:00Z'};
 const now=new Date('2026-12-01T12:00:00Z');
 assert.equal(leadQueue('2026-12-01T09:00:00Z',null,state,null,now).visible,false);
 const afterOffer=leadQueue('2026-12-01T09:00:00Z','2026-12-01T11:00:00Z',state,null,now);
 assert.equal(afterOffer.visible,true);assert.equal(afterOffer.stage,2);assert.notEqual(afterOffer.indicators[0],'reached');
});
test('missed-call API writes one atomic command and rejects invalid follow-up before a write',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const id='22222222-2222-4222-8222-222222222222',customerId='11111111-1111-4111-8111-111111111111',now=new Date().toISOString();
 const input={id,customerId,status:'not_reached',revision:0,sourceAt:now,stage:1,capturedAt:now,actionId:'33333333-3333-4333-8333-333333333333',followup:'scheduled',dueDate:shiftLeadDate(berlinDate(),1)};
 const writes:{path:string;body:Record<string,unknown>}[]=[];
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic'});
 globalThis.fetch=async(url,init)=>{
  const path=new URL(String(url)).pathname;
  if(init?.method==='POST'){writes.push({path,body:JSON.parse(String(init.body))});return Response.json({revision:2});}
  return Response.json([{id,request_id:'req',customer_id:customerId,created_at:now,status:'new',blocked:false,list_status:null,revision:0,additional_phones:[],offer_ids:[]}]);
 };
 await saveVoiceHotLead(input);assert.equal(writes.length,1);assert.equal(writes[0].path,'/rest/v1/rpc/save_voice_hot_lead_followup');assert.equal(writes[0].body.p_followup,'scheduled');assert.equal(writes[0].body.p_due_date,input.dueDate);
 await assert.rejects(()=>saveVoiceHotLead({...input,followup:'invalid'}));
 await assert.rejects(()=>saveVoiceHotLead({...input,dueDate:'2026-02-30'}));assert.equal(writes.length,1);
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});


test('ignored filter retrieves old dismissed inquiries without reopening closed or blocked leads',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const base={request_id:'req',customer_id:'customer',trello_card_id:null,title:'Test',status:'new',deal_status:'open',name:'Test',additional_phones:[],list_status:'ignored',revision:1,blocked:false,callback_at:null,created_at:'2026-09-01T10:00:00Z'};
 const rows=[{...base,id:'ignored'},{...base,id:'active',list_status:'active'},{...base,id:'closed',status:'closed'},{...base,id:'blocked',blocked:true},{...base,id:'no-followup',list_status:'no_followup'}];
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>Response.json(new URL(String(input)).hostname==='offers.invalid'?{results:[],nextCursor:null}:rows);
 assert.deepEqual((await listVoiceHotLeads('ignored','newest',0,new Date('2026-12-01T12:00:00Z'))).results.map(x=>x.id),['ignored']);
 assert.ok(!(await listVoiceHotLeads('today','newest',0,new Date('2026-12-01T12:00:00Z'))).results.some(x=>x.id==='ignored'));
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

test('concurrent identical reached result succeeds without a second write; schedules still conflict',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const id='22222222-2222-4222-8222-222222222222',customerId='11111111-1111-4111-8111-111111111111',now=new Date().toISOString();
 const input={id,customerId,status:'reached',revision:0,sourceAt:now,stage:1,capturedAt:now,actionId:'33333333-3333-4333-8333-333333333333'};
 let writes=0,reads=0,latestStatus='reached';
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic'});
 globalThis.fetch=async(url,init)=>{
  if(init?.method==='POST'){writes++;return Response.json({message:'hot_lead_revision_conflict'},{status:400});}
  reads++;
  return Response.json([{id,request_id:'req',customer_id:customerId,created_at:now,source_at:now,status:'new',blocked:false,list_status:reads%2===0?latestStatus:null,stage:1,outcomes:{1:'reached'},revision:reads%2===0?1:0,additional_phones:[],offer_ids:[]}]);
 };
 await assert.doesNotReject(()=>saveVoiceHotLead(input));assert.equal(writes,1);
 latestStatus='scheduled';
 await assert.rejects(()=>saveVoiceHotLead(input),/inzwischen geändert/);assert.equal(writes,2);
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

test("undo preview and apply validate identifiers/revisions and map stale state to conflict",async()=>{
 const {undoVoiceHotLead}=await import("../../src/lib/ops/voice-hot-leads");
 const oldFetch=globalThis.fetch,env={...process.env};const calls:Array<Record<string,unknown>>=[];
 try{
  process.env.SUPABASE_URL="https://db.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="synthetic";
  globalThis.fetch=async(input,init)=>{assert.equal(new URL(String(input)).pathname,"/rest/v1/rpc/undo_voice_hot_lead");calls.push(JSON.parse(String(init?.body)));return Response.json({revision:4,previousStatus:"active"});};
  await assert.rejects(()=>undoVoiceHotLead({actionId:"bad"}));
  const actionId="11111111-1111-4111-8111-111111111111";
  await assert.rejects(()=>undoVoiceHotLead({actionId},true));assert.equal(calls.length,0);
  await undoVoiceHotLead({actionId});assert.deepEqual(calls[0],{p_action_id:actionId,p_apply:false,p_revision:null});
  await undoVoiceHotLead({actionId,revision:4},true);assert.deepEqual(calls[1],{p_action_id:actionId,p_apply:true,p_revision:4});
  globalThis.fetch=async()=>Response.json({message:"hot_lead_revision_conflict"},{status:400});
  await assert.rejects(()=>undoVoiceHotLead({actionId,revision:4},true),/inzwischen geändert/);
  globalThis.fetch=async()=>Response.json({message:"hot_lead_undo_unavailable"},{status:400});
  await assert.rejects(()=>undoVoiceHotLead({actionId}),/nicht mehr rückgängig/);
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

test("received callback uses atomic RPC, rejects closed leads and does not hide revision conflicts",async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const id="22222222-2222-4222-8222-222222222222",customerId="11111111-1111-4111-8111-111111111111",now=new Date().toISOString();
 const input={id,customerId,status:"reached",action:"received_callback",revision:2,sourceAt:now,stage:1,capturedAt:now,actionId:"33333333-3333-4333-8333-333333333333"};
 let blocked=false,error="";const writes:Record<string,unknown>[]=[];
 try{
 Object.assign(process.env,{SUPABASE_URL:"https://db.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic"});
 globalThis.fetch=async(url,init)=>{
  if(init?.method==="POST"){
   assert.equal(new URL(String(url)).pathname,"/rest/v1/rpc/receive_voice_hot_lead_callback");writes.push(JSON.parse(String(init.body)));
   return error?Response.json({message:error},{status:400}):Response.json({status:"reached",revision:3});
  }
  return Response.json([{id,request_id:"req",customer_id:customerId,created_at:now,status:"new",blocked,list_status:"scheduled",revision:2,additional_phones:[],offer_ids:[]}]);
 };
 await saveVoiceHotLead(input);assert.equal(writes.length,1);assert.equal(writes[0].p_revision,2);
 await assert.rejects(()=>saveVoiceHotLead({...input,status:"ignored"}));assert.equal(writes.length,1);
 blocked=true;await assert.rejects(()=>saveVoiceHotLead(input),/abgeschlossen oder gesperrt/);assert.equal(writes.length,1);blocked=false;
 error="hot_lead_revision_conflict";await assert.rejects(()=>saveVoiceHotLead(input),/inzwischen geändert/);
 error="hot_lead_callback_unavailable";await assert.rejects(()=>saveVoiceHotLead(input),/bereits erfasst/);
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});


test('new offer supersedes an earlier inquiry dismissal but preserves offer dismissals and terminal gates',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const base={request_id:'req',customer_id:'customer',trello_card_id:null,title:'Test',status:'new',deal_status:'open',name:'Test',additional_phones:[],list_status:'ignored',stage:1,handled_at:'2026-12-02T09:00:00Z',revision:4,blocked:false,callback_at:null,created_at:'2026-12-01T10:00:00Z',offer_ids:['sent']};
 const rows=[{...base,id:'new-offer'},{...base,id:'offer-ignored',stage:2},{...base,id:'ignored-after-send',handled_at:'2026-12-03T12:00:00Z'},{...base,id:'no-contact',list_status:'no_followup'},{...base,id:'closed',status:'closed'},{...base,id:'blocked',blocked:true},{...base,id:'reached',list_status:'reached',stage:2},{...base,id:'missing-time',handled_at:null}];
 const offer={id:'sent',trelloCardId:null,offerNumber:'TEST',status:'SENT',totalGross:100,currency:'EUR',createdAt:'2026-12-02T10:00:00Z',sentAt:'2026-12-03T10:00:00Z',viewedAt:null,closed:false};
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>Response.json(new URL(String(input)).hostname==='offers.invalid'?{results:[offer],nextCursor:null}:rows);
 const result=await listVoiceHotLeads('today','sent',0,new Date('2026-12-04T12:00:00Z'));
 assert.deepEqual(result.results.map(x=>x.id),['new-offer']);
 assert.equal(result.results[0].listStatus,'active');assert.equal(result.results[0].stage,2);assert.equal(result.results[0].revision,4);
 const ignored=await listVoiceHotLeads('ignored','sent',0,new Date('2026-12-04T12:00:00Z'));
 assert.ok(!ignored.results.some(x=>x.id==='new-offer'));
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
test('recent sent filters use latest confirmed resend and inclusive Berlin calendar days',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const times=['2026-12-04T09:00:00Z','2026-12-01T23:00:00Z','2026-12-01T22:59:59Z','2026-11-28T23:00:00Z'];
 const rows=times.map((_,i)=>({id:'r'+i,request_id:'req'+i,customer_id:'customer',trello_card_id:null,title:'Test',status:'new',deal_status:'open',name:'Test',additional_phones:[],list_status:null,revision:0,blocked:false,callback_at:null,created_at:'2026-11-20T10:00:00Z',offer_ids:['o'+i]}));
 const offers=times.map((t,i)=>({id:'o'+i,trelloCardId:null,offerNumber:'TEST',status:'SENT',totalGross:100,currency:'EUR',createdAt:'2026-11-20T10:00:00Z',sentAt:'2026-11-21T10:00:00Z',latestSentAt:t,viewedAt:null,closed:false}));
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>Response.json(new URL(String(input)).hostname==='offers.invalid'?{results:offers,nextCursor:null}:rows);
 const now=new Date('2026-12-04T12:00:00Z');
 assert.deepEqual((await listVoiceHotLeads('offers_today','sent',0,now)).results.map(x=>x.id),['r0']);
 assert.deepEqual((await listVoiceHotLeads('offers_3days','sent',0,now)).results.map(x=>x.id),['r0','r1']);
 assert.deepEqual((await listVoiceHotLeads('offers_7days','sent',0,now)).results.map(x=>x.id),['r0','r1','r2','r3']);
 assert.equal((await listVoiceHotLeads('offers_today','sent',0,now)).results[0].firstSentAt,'2026-11-21T10:00:00Z');
 }finally{globalThis.fetch=oldFetch;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

test('new confirmed send after an earlier reached offer opens a fresh offer call, preserving protected states',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const first='2026-12-02T09:00:00Z',handled='2026-12-03T12:00:00Z',latest='2026-12-04T10:46:00Z';
 const base={request_id:'request',customer_id:'customer',trello_card_id:null,offer_ids:['offer'],title:'Synthetic',created_at:first,status:'new',deal_status:'open',name:'Test',company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:'reached',stage:3,outcomes:{1:'reached',2:'not_reached',3:'reached'},source_at:first,handled_at:handled,due_date:null,revision:7,blocked:false,callback_at:null};
 const rows=[{...base,id:'new-cycle'},{...base,id:'already-called',handled_at:'2026-12-04T11:00:00Z'},...['ignored','no_followup','scheduled'].map(s=>({...base,id:s,list_status:s,due_date:'2026-12-05'})),{...base,id:'closed',deal_status:'won'},{...base,id:'blocked',blocked:true},{...base,id:'callback',callback_at:'2026-12-05T10:00:00Z'}];
 const offer={id:'offer',trelloCardId:null,offerNumber:'16405',status:'SENT',totalGross:100,currency:'EUR',createdAt:first,sentAt:first,latestSentAt:latest,viewedAt:null,closed:false};
 try{
  process.env.SUPABASE_URL='https://db.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic';process.env.NEONTRIP_OFFERS_BASE_URL='https://offers.invalid';process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY='synthetic';
  globalThis.fetch=async input=>Response.json(new URL(String(input)).hostname==='offers.invalid'?{results:[offer],nextCursor:null}:rows);
  const data=await listVoiceHotLeads('offers_today','sent',0,new Date('2026-12-04T12:00:00Z'));
  assert.deepEqual(data.results.map(x=>x.id),['new-cycle']);
  const lead=data.results[0];assert.equal(lead.stage,2);assert.deepEqual(lead.indicators,['reached','open','open']);assert.equal(lead.listStatus,'active');assert.equal(lead.sourceAt,latest);assert.equal(lead.firstSentAt,first);assert.equal(lead.revision,7);
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

test("confirmed Trello alias links an existing offer to the inquiry phase",async()=>{
 const original=globalThis.fetch,env={...process.env};
 const requestId="11111111-1111-4111-8111-111111111111",card="aaaaaaaaaaaaaaaaaaaaaaaa",alias="bbbbbbbbbbbbbbbbbbbbbbbb";
 const row={id:requestId,request_id:requestId,customer_id:"22222222-2222-4222-8222-222222222222",trello_card_id:card,offer_ids:[],created_at:"2026-11-18T10:00:00Z",status:"new",deal_status:"open",list_status:"reached",stage:1,outcomes:{1:"reached"},handled_at:"2026-12-04T11:00:00Z",additional_phones:[],revision:1,blocked:false};
 const offer={id:"alias_offer",trelloCardId:alias,offerNumber:"TEST",status:"SENT",totalGross:100,currency:"EUR",createdAt:"2026-11-19T10:00:00Z",sentAt:"2026-11-20T10:00:00Z",viewedAt:null,closed:false};
 try{
  Object.assign(process.env,{SUPABASE_URL:"https://db.invalid",SUPABASE_SERVICE_ROLE_KEY:"test",NEONTRIP_OFFERS_BASE_URL:"https://offers.invalid",NEONTRIP_OFFERS_INTERNAL_API_KEY:"test"});
  globalThis.fetch=async input=>{
   const url=new URL(String(input));
   if(url.pathname.endsWith("/trello_card_aliases"))return Response.json([{request_id:requestId,alias_trello_card_id:alias},{request_id:"foreign",alias_trello_card_id:"cccccccccccccccccccccccc"}]);
   if(url.hostname==="offers.invalid")return Response.json({results:url.searchParams.get("cardIds")?.includes(alias)?[offer]:[],nextCursor:null});
   return Response.json([row]);
  };
  const data=await listVoiceHotLeads("today","priority",0,new Date("2026-12-04T12:00:00Z"));
  assert.equal(data.results[0].stage,2);
  assert.equal(data.results[0].offerNumber,"TEST");
  assert.equal(data.results[0].firstSentAt,offer.sentAt);
 }finally{globalThis.fetch=original;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

test("queue batches stay complete and bounded, hydrate aliases once, and reject partial failures",async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const now=new Date("2026-12-04T12:00:00Z");
 const rows=Array.from({length:401},(_,i)=>({id:String(i),request_id:`11111111-1111-4111-8111-${String(i).padStart(12,'0')}`,customer_id:"customer",trello_card_id:i.toString(16).padStart(24,'0'),offer_ids:[`offer_${i}`],title:"Synthetic",created_at:"2026-12-04T09:00:00Z",status:"new",deal_status:"open",name:"Test",company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:null,source_at:null,handled_at:null,due_date:null,revision:0,last_confirmed_call:null,blocked:false,callback_at:null}));
 const feed=rows.map((r,i)=>({id:`offer_${i}`,trelloCardId:r.trello_card_id,offerNumber:String(i),status:"SENT",totalGross:i,currency:"EUR",createdAt:r.created_at,sentAt:r.created_at,viewedAt:null,closed:false}));
 let active=0,peak=0,aliasReads=0,fail=false;
 try{
  process.env.SUPABASE_URL="https://db.invalid";process.env.SUPABASE_SERVICE_ROLE_KEY="synthetic";process.env.NEONTRIP_OFFERS_BASE_URL="https://offers.invalid";process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY="synthetic";
  globalThis.fetch=async input=>{
   const u=new URL(String(input)),q=u.searchParams;active++;peak=Math.max(peak,active);
   try{
    await new Promise(resolve=>setTimeout(resolve,2));
    if(u.hostname==='offers.invalid'){
     const selected=q.has('cardIds')?feed.filter(o=>q.get('cardIds')!.split(',').includes(o.trelloCardId)):feed;
     return Response.json({results:selected,nextCursor:null});
    }
    if(u.pathname.endsWith('/trello_card_aliases')){aliasReads++;return Response.json([]);}
    if(fail&&q.has('offer_ids'))return new Response('unavailable',{status:503});
    const selected=q.has('trello_card_id')?rows.filter(r=>q.get('trello_card_id')!.includes(r.trello_card_id)):q.has('offer_ids')?rows.filter(r=>q.get('offer_ids')!.slice(4,-1).split(',').includes(r.offer_ids[0])):rows;
    return Response.json(selected);
   }finally{active--;}
  };
  const result=await listVoiceHotLeads('offers_today','amount',0,now);
  assert.equal(result.total,401);assert.equal(result.nextOffset,30);
  assert.deepEqual(result.results.map(r=>r.amount),Array.from({length:30},(_,i)=>400-i));
  assert.equal(aliasReads,5,'Each unique request is hydrated once, after candidate deduplication');
  assert.ok(peak>=4&&peak<=8,'Two independent batch readers overlap, each capped at four requests');
  fail=true;await assert.rejects(()=>listVoiceHotLeads('offers_today','amount',0,now));
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

test('daily workset returns all ranked candidates in one read and removes explicit tests before totals',async()=>{
 const oldFetch=globalThis.fetch,env={...process.env};
 const base={request_id:'request',customer_id:'customer',trello_card_id:null,title:'Customer inquiry',created_at:'2026-12-01T09:00:00Z',status:'new',deal_status:'open',name:'Customer',company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:100,list_status:null,source_at:null,handled_at:null,due_date:null,revision:0,blocked:false,callback_at:null};
 const rows=[...Array.from({length:45},(_,i)=>({...base,id:'row'+i})),...['TEST NEONTRIP – bitte löschen','TEST - BITTE NICHT BEARBEITEN','NTTEST-20261117-04'].map((title,i)=>({...base,id:'test'+i,title}))];
 try{
  process.env.SUPABASE_URL='https://db.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic';process.env.NEONTRIP_OFFERS_BASE_URL='https://offers.invalid';process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY='synthetic';
  globalThis.fetch=async input=>{const url=new URL(String(input));return Response.json(url.hostname==='offers.invalid'?{results:[],nextCursor:null}:url.pathname==='/rest/v1/voice_hot_lead_candidates'?rows:[]);};
  const all=await listVoiceHotLeads('today','priority',0,new Date('2026-12-06T09:00:00Z'),'all','all','all','',true);
  assert.equal(all.total,45);assert.equal(all.results.length,45);assert.equal(all.nextOffset,null);
  assert.ok(all.results.every(r=>!r.id.startsWith('test')));
  const page=await listVoiceHotLeads('today','priority',0,new Date('2026-12-06T09:00:00Z'));
  assert.equal(page.results.length,30);assert.equal(page.nextOffset,30);
 }finally{globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

test('directory explains a confirmed purchase without treating other blocked requests as bought',async()=>{
 const {voiceDirectoryAmounts}=await import('../../src/lib/ops/voice-hot-leads');
 const oldFetch=globalThis.fetch,env={...process.env};
 const customer='22222222-2222-4222-8222-222222222222',purchased='11111111-1111-4111-8111-111111111111',blocked='33333333-3333-4333-8333-333333333333';
 const base={customer_id:customer,created_at:'2026-12-01T10:00:00Z',status:'new',deal_status:'open',blocked:true,additional_phones:[],offer_ids:[],revision:0};
 try {
  Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
  globalThis.fetch=async input=>{const url=new URL(String(input));
   if(url.pathname.endsWith('/voice_hot_lead_candidates'))return Response.json([{...base,id:purchased,request_id:purchased},{...base,id:blocked,request_id:blocked}]);
   if(url.pathname.endsWith('/sales_call_cadence_state')){assert.equal(url.searchParams.get('purchase_signal'),'eq.true');assert.equal(url.searchParams.get('cadence_finished'),'eq.true');return Response.json([{request_id:purchased}]);}
   return Response.json(url.hostname==='offers.invalid'?{results:[],nextCursor:null}:[]);
  };
  const {results}=await voiceDirectoryAmounts([customer]);
  assert.equal(results.find(r=>r.id===purchased)?.purchaseCompleted,true);
  assert.equal(results.find(r=>r.id===blocked)?.purchaseCompleted,false);
  assert.ok(results.every(r=>!r.canSchedule));
 } finally {globalThis.fetch=oldFetch;for(const key of Object.keys(process.env))if(!(key in env))delete process.env[key];Object.assign(process.env,env);}
});

import {rowOffer,offerCanBeScheduled} from "../../src/lib/ops/voice-hot-leads";
test("accepted sibling neither hides nor lends dates to the selected open offer; contact gates remain closed",()=>{
 const row={offer_ids:["open","bought"],blocked:true,contact_blocked:false,status:"new",deal_status:"open"} as Parameters<typeof rowOffer>[0];
 const open={id:"open",closed:false,status:"SENT",createdAt:"2026-12-01T10:00:00Z",sentAt:"2026-12-02T10:00:00Z",latestSentAt:"2026-12-02T10:00:00Z"} as Parameters<typeof rowOffer>[1][number];
 const bought={...open,id:"bought",closed:true,status:"COMPLETED",createdAt:"2026-12-03T10:00:00Z",sentAt:"2026-11-01T10:00:00Z"};
 assert.equal(rowOffer(row,[bought,open])?.id,"open");
 assert.equal(rowOffer(row,[bought,open])?.sentAt,open.sentAt);
 assert.equal(rowOffer(row,[bought,open],"bought")?.id,"bought");
 assert.equal(rowOffer(row,[bought,open],"foreign"),undefined);
 assert.equal(offerCanBeScheduled(row,open),true);
 assert.equal(offerCanBeScheduled(row,bought),false);
 assert.equal(offerCanBeScheduled({...row,contact_blocked:true},open),false);
 assert.equal(offerCanBeScheduled({...row,contact_blocked:undefined},open),false);
 assert.equal(offerCanBeScheduled({...row,status:"lost"},open),false);
});
