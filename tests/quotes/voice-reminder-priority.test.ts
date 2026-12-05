import test from 'node:test';
import assert from 'node:assert/strict';
import {leadQueue} from '../../src/lib/ops/voice-hot-lead-rules';
import {listVoiceHotLeads} from '../../src/lib/ops/voice-hot-leads';
test('a scheduled inquiry retains its future appointment after the offer is sent',()=>{
 const q=leadQueue('2026-12-01T10:00:00Z','2026-12-04T08:00:00Z',{status:'scheduled',stage:1,dueDate:'2026-12-05',dueAt:'2026-12-05T13:30:00Z',outcomes:{},handledAt:'2026-12-03T10:00:00Z'},null,new Date('2026-12-04T10:00:00Z'));
 assert.equal(q.visible,false);assert.equal(q.dueAt,'2026-12-05T13:30:00Z');assert.equal(q.stage,2);
});
test('unproven manual schedules get no boost and future schedules stay hidden',async()=>{
 const original=globalThis.fetch,env={...process.env};
 const base={request_id:'req',customer_id:'customer',trello_card_id:null,title:'Fixture',created_at:'2026-12-01T09:00:00Z',status:'new',deal_status:'open',name:'Fixture',company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:null,revision:0,blocked:false,callback_at:null};
 const rows=[{...base,id:'hot',offer_ids:['hot']},{...base,id:'manual',created_at:'2026-12-01T09:00:00Z',list_status:'scheduled',due_date:'2026-12-04',due_at:'2026-12-04T09:30:00Z',stage:2,offer_ids:['manual']},{...base,id:'future',list_status:'scheduled',due_date:'2026-12-04',due_at:'2026-12-04T10:01:00Z',stage:2,offer_ids:['future']}];
 const offers=rows.map(row=>({id:row.id,trelloCardId:null,offerNumber:row.id,status:'SENT',totalGross:100,currency:'EUR',createdAt:'2026-12-01T09:00:00Z',sentAt:'2026-12-01T10:00:00Z',viewedAt:null,closed:false,priority:{score:row.id==='hot'?100:0,level:'cold',label:'',detail:''}}));
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>{const url=new URL(String(input));if(url.hostname==='offers.invalid')return Response.json({results:offers,nextCursor:null});if(url.pathname.endsWith('/voice_hot_lead_candidates'))return Response.json(rows);return Response.json([]);};
 const result=await listVoiceHotLeads('today','priority',0,new Date('2026-12-04T10:00:00Z'));
 assert.deepEqual(result.results.map(r=>r.id),['hot','manual']);
 }finally{globalThis.fetch=original;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

import {classifyReminder} from '../../src/lib/ops/voice-reminder-priority';
test('business domain identifies customer type without inventing an industry or potential',()=>{
 assert.equal(classifyReminder({email:'p@gmail.com'}).category,null);
 assert.equal(classifyReminder({email:'p@company.de'}).category,'B2B');
 assert.equal(classifyReminder({email:'p@company.de'}).label,null);
 const restaurant=classifyReminder({company:'Restaurant Sonne',email:'p@gmail.com'});
 assert.equal(restaurant.category,'B2B');assert.equal(restaurant.emailType,'Private E-Mail');assert.equal(restaurant.highPotential,false);
 assert.equal(classifyReminder({company:'Muster Messebau GmbH'}).highPotential,false);
});
test('confirmed buyer role beats company name and product text; unapproved shadow classification stays uncertain',()=>{
 const confirmed={segment:'NT-8',segmentStatus:'accepted',segmentSource:'manual_ops',taxonomyVersion:'nt_taxonomy_v2_20260819_cx8'};
 assert.equal(classifyReminder({...confirmed,company:'Design GmbH'}).category,'Privat');
 const agency=classifyReminder({...confirmed,segment:'NT-4'});
 assert.equal(agency.highPotential,true);assert.equal(agency.confirmed,true);
 assert.equal(classifyReminder({...confirmed,segment:'NT-4',segmentSource:'shadow'}).highPotential,false);
});

test('industry labels describe explicit business roles, never names or email providers',()=>{
 for(const company of ['Adeel Ahmed','EverAfter','Beispiel GmbH'])assert.equal(classifyReminder({company,email:'p@gmail.com'}).label,null);
 for(const [company,label] of [['Muster Messebau GmbH','Messebauer'],['Muster Ladenbau','Ladenbauer'],['Arztpraxis Dr. Beispiel','Arztpraxis'],['Restaurant Sonne','Gastronomie']]){
  const buyer=classifyReminder({company});assert.equal(buyer.label,label);assert.equal(buyer.category,'B2B');assert.equal(buyer.confirmed,false);assert.equal(buyer.highPotential,false);
 }
 const privateBuyer=classifyReminder({company:'Arztpraxis Beispiel',segment:'NT-8',segmentStatus:'accepted',segmentSource:'manual_ops',taxonomyVersion:'nt_taxonomy_v2_20260819_cx8'});
 assert.equal(privateBuyer.category,'Privat');assert.equal(privateBuyer.label,null);
});

import {compareLeadPriority,type VoiceHotLead} from '../../src/lib/ops/voice-hot-leads';
test('only evidenced agreements outrank relevance; retry dates have no ranking weight',()=>{
 const normal={id:'normal',opportunity:{rank:.2},stage:2,listStatus:'active',overdueDays:5,priorityOverdueDays:5,score:{score:80}} as VoiceHotLead;
 const retry={...normal,stage:3,priorityStage:2,reminderTiming:{overdueDays:900},id:'retry',opportunity:{rank:.1},listStatus:'scheduled',callbackKind:'retry',dueDate:'2026-01-01',overdueDays:300,score:{score:10}} as VoiceHotLead;
 const unknown={...retry,id:'unknown',callbackKind:'unknown'} as VoiceHotLead;
 const agreed={...retry,id:'agreed',callbackKind:'agreed',dueAt:'2026-12-05T10:00:00Z'} as VoiceHotLead;
 assert.ok(compareLeadPriority(normal,retry)<0);
 assert.ok(compareLeadPriority(normal,unknown)<0);
 assert.ok(compareLeadPriority(agreed,normal)<0);
 assert.equal(compareLeadPriority(normal,retry),compareLeadPriority(normal,{...retry,dueDate:'2026-12-05',overdueDays:0}));
});

test('provenance and view counts join exact requests/offers before priority pagination',async()=>{
 const original=globalThis.fetch,env={...process.env};
 const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
 const rows=ids.map((id,i)=>({id,request_id:id,customer_id:'customer',created_at:'2026-12-01T09:00:00Z',status:'new',deal_status:'open',name:'Fixture',email:null,phone:null,additional_phones:[],list_status:i===0?null:'scheduled',due_date:'2026-12-04',stage:i===1?3:2,outcomes:i===1?{2:'not_reached'}:{},revision:1,blocked:false,callback_at:null,offer_ids:[id]}));
 const offers=ids.map((id,i)=>({id,trelloCardId:null,viewedAt:null,offerNumber:id,status:'SENT',totalGross:100,currency:'EUR',createdAt:'2026-12-01T09:00:00Z',sentAt:'2026-12-01T10:00:00Z',closed:false,priority:{score:i===0?80:10,level:'cold',label:'',detail:''}}));
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>{const u=new URL(String(input));if(u.hostname==='offers.invalid')return Response.json({results:offers,nextCursor:null});if(u.pathname.endsWith('/voice_hot_lead_candidates'))return Response.json(rows);if(u.pathname.endsWith('/voice_callback_provenance'))return Response.json([{request_id:ids[1],kind:'retry',missed_stage:2,missed_at:'2026-12-03T10:00:00Z'},{request_id:ids[2],kind:'agreed',channel:'email',evidence:'Customer agreed by email'}]);if(u.pathname.endsWith('/offer_tracking_rollups'))return Response.json([{offer_id:ids[0],view_count:7},{offer_id:ids[2],view_count:0}]);return Response.json([]);};
 const result=await listVoiceHotLeads('today','priority',0,new Date('2026-12-05T10:00:00Z'));
 assert.deepEqual(result.results.map(r=>r.id),[ids[2],ids[0],ids[1]]);
 assert.equal(result.results[0].callbackSource,'E-Mail');
 assert.equal(result.results[0].offerViews,0);
 assert.equal(result.results[1].offerViews,7);
 assert.equal(result.results[2].offerViews,null);
 assert.equal(result.results[2].priorityStage,2);
 }finally{globalThis.fetch=original;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
