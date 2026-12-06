import {test} from 'node:test';
import assert from 'node:assert/strict';
import {assess} from '../../src/lib/ops/voice-lead-assessment';
const target={id:'00000000-0000-0000-0000-000000000001',customerId:'00000000-0000-0000-0000-000000000002',requestId:'00000000-0000-0000-0000-000000000001',title:null,offerNumber:null,requestCreatedAt:'2026-01-01T00:00:00Z'};
test('explicit review reads current sources and only completes after confirmed persistence',async()=>{
 const original=global.fetch;
 process.env.SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic';
 let reads=0,patches=0;
 global.fetch=async(input,init)=>{
  const path=new URL(String(input)).pathname;
  if(path.endsWith('claim_voice_lead_review'))return Response.json(true);
  if(path.endsWith('voice_customer_brief_input')){reads++;return Response.json({customerId:target.customerId,sources:{}});}
  if(path.endsWith('voice_lead_assessments')&&init?.method==='PATCH'){patches++;return Response.json([]);}
  if(path.endsWith('voice_lead_assessments'))return Response.json([]);
  throw Error('unexpected fixture request');
 };
 try{await assert.rejects(assess(target,true));assert.equal(reads,1);assert.ok(patches>=1);}finally{global.fetch=original;}
});
test('busy assessment is not counted as reviewed',async()=>{
 const original=global.fetch;
 process.env.SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic';
 global.fetch=async()=>Response.json(false);
 try{assert.equal(await assess(target,true),false);}finally{global.fetch=original;}
});
