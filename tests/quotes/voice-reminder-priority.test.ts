import test from 'node:test';
import assert from 'node:assert/strict';
import {leadQueue} from '../../src/lib/ops/voice-hot-lead-rules';
import {listVoiceHotLeads} from '../../src/lib/ops/voice-hot-leads';
test('a scheduled inquiry retains its future appointment after the offer is sent',()=>{
 const q=leadQueue('2026-12-01T10:00:00Z','2026-12-04T08:00:00Z',{status:'scheduled',stage:1,dueDate:'2026-12-05',dueAt:'2026-12-05T13:30:00Z',outcomes:{},handledAt:'2026-12-03T10:00:00Z'},null,new Date('2026-12-04T10:00:00Z'));
 assert.equal(q.visible,false);assert.equal(q.dueAt,'2026-12-05T13:30:00Z');assert.equal(q.stage,2);
});
test('default queue puts old manual appointments before high score and never surfaces a future appointment',async()=>{
 const original=globalThis.fetch,env={...process.env};
 const base={request_id:'req',customer_id:'customer',trello_card_id:null,title:'Fixture',created_at:'2026-12-01T09:00:00Z',status:'new',deal_status:'open',name:'Fixture',company:null,company_name:null,email:null,phone:null,additional_phones:[],estimated_amount:null,list_status:null,revision:0,blocked:false,callback_at:null};
 const rows=[{...base,id:'hot',offer_ids:['hot']},{...base,id:'manual',created_at:'2026-01-01T09:00:00Z',list_status:'scheduled',due_date:'2026-12-04',due_at:'2026-12-04T09:30:00Z',stage:2,offer_ids:['manual']},{...base,id:'future',list_status:'scheduled',due_date:'2026-12-04',due_at:'2026-12-04T10:01:00Z',stage:2,offer_ids:['future']}];
 const offers=rows.map(row=>({id:row.id,trelloCardId:null,offerNumber:row.id,status:'SENT',totalGross:100,currency:'EUR',createdAt:'2026-12-01T09:00:00Z',sentAt:'2026-12-01T10:00:00Z',viewedAt:null,closed:false,priority:{score:row.id==='hot'?100:0,level:'cold',label:'',detail:''}}));
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async input=>{const url=new URL(String(input));if(url.hostname==='offers.invalid')return Response.json({results:offers,nextCursor:null});if(url.pathname.endsWith('/voice_hot_lead_candidates'))return Response.json(rows);return Response.json([]);};
 const result=await listVoiceHotLeads('today','priority',0,new Date('2026-12-04T10:00:00Z'));
 assert.deepEqual(result.results.map(r=>r.id),['manual','hot']);
 }finally{globalThis.fetch=original;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});

import {classifyReminder} from '../../src/lib/ops/voice-reminder-priority';
test('email type alone never claims a buyer segment and uncertain company labels never boost potential',()=>{
 assert.equal(classifyReminder({email:'p@gmail.com'}).category,null);
 assert.equal(classifyReminder({email:'p@company.de'}).category,null);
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
