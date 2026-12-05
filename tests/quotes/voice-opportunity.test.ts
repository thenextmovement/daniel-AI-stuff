import test from 'node:test';
import assert from 'node:assert/strict';
import {salesOpportunity,type OpportunityInput,type CommunicationAssessment} from '../../src/lib/ops/voice-opportunity';
import {assessmentSources,validateAssessment,refreshLeadAssessments} from '../../src/lib/ops/voice-lead-assessment';
const now=new Date('2026-12-05T12:00:00Z');
const input:OpportunityInput={firstSentAt:'2026-12-03T12:00:00Z',requestCreatedAt:'2026-12-01T12:00:00Z',amount:1200,currency:'EUR',segment:'B2B',group:'Gesundheit, Fitness & Beauty',previousOrders:0,previousRequests:0,offerViews:0};
test('conditional horizons are finite, ordered and old offers do not dominate',()=>{
 const fresh=salesOpportunity(input,now),old=salesOpportunity({...input,firstSentAt:'2026-08-25T12:00:00Z',requestCreatedAt:'2026-08-23T12:00:00Z'},now);
 assert.deepEqual(fresh.days.map(x=>x.days),[1,3,5]);
 assert.ok(fresh.days.every(x=>Number.isFinite(x.probability)&&x.probability>0&&x.probability<1));
 assert.ok(fresh.days[0].probability<fresh.days[1].probability&&fresh.days[1].probability<fresh.days[2].probability);
 assert.ok(fresh.rank>old.rank);
});
test('unknown and future observations never invent a forecast or future interest',()=>{
 assert.deepEqual(salesOpportunity({...input,firstSentAt:null},now).days,[]);
 assert.deepEqual(salesOpportunity({...input,firstSentAt:'2026-12-06T12:00:00Z'},now).days,[]);
 assert.deepEqual(salesOpportunity({...input,firstViewedAt:'2026-12-06T12:00:00Z'},now).days,salesOpportunity(input,now).days);
 assert.ok(Number.isFinite(salesOpportunity({...input,amount:null,group:null,previousOrders:null},now).rank));
});
test('evidenced customer intent changes displayed chances and ranking together',()=>{
 const communication:CommunicationAssessment={status:'ready',intent:'buying',summary:'Kunde möchte freigeben.',confidence:.9,horizon:1,evidence:[{source:'E-Mail',at:now.toISOString(),quote:'Ich möchte heute freigeben.'}],assessedAt:now.toISOString(),limited:true};
 const base=salesOpportunity(input,now),buy=salesOpportunity({...input,communication},now),no=salesOpportunity({...input,communication:{...communication,intent:'declined'}},now);
 assert.ok(buy.rank>base.rank);assert.ok(no.rank<base.rank);assert.ok(buy.days.every((d,i)=>d.probability>base.days[i].probability));assert.ok(no.days.every((d,i)=>d.probability<base.days[i].probability));
 assert.equal(buy.rank,buy.days[0].probability*.5+buy.days[1].probability*.3+buy.days[2].probability*.2);
 assert.equal(salesOpportunity({...input,communication:{...communication,evidence:[]}},now).rank,base.rank);
 const stale=salesOpportunity({...input,communication:{...communication,evidence:[{...communication.evidence[0],at:'2026-01-01T12:00:00Z'}]}},now);
 assert.ok(stale.rank<buy.rank);
});
const target={id:'uuid-one',customerId:'customer-one',requestId:'request-one',title:'Fixture',offerNumber:'A/N 100',requestCreatedAt:'2026-12-01T00:00:00Z'};
test('sources are customer and request bound; missed calls and other deals excluded',()=>{
 const brief={customerId:target.customerId,sources:{anfragen:[{request_id:'request-one',status:'new',title:''},{request_id:'request-two',status:'new',title:''}],kommunikation:[
 {kind:'inbound',occurred_at:now.toISOString(),subject:null,detail:'Ich kaufe das.',request_ref:'request-one'},
 {kind:'inbound',occurred_at:now.toISOString(),subject:null,detail:'Anderer Vorgang.',request_ref:'request-two'},
 {kind:'inbound',occurred_at:now.toISOString(),subject:null,detail:'Nicht zugeordnet.',request_ref:null},
 {kind:'call',occurred_at:now.toISOString(),subject:null,detail:'Nicht erreicht.',request_ref:'request-one'}]}};
 const sources=assessmentSources(target,brief);assert.equal(sources.length,1);assert.equal(sources[0].text,'Ich kaufe das.');
 assert.throws(()=>assessmentSources(target,{...brief,customerId:'other'}),/mismatch/);
});
test('AI statements must cite exact customer evidence, never outgoing mail or invented quotes',()=>{
 const sources=[{id:'one',kind:'inbound',at:now.toISOString(),text:'Wir möchten das Angebot freigeben.'},{id:'two',kind:'outbound',at:now.toISOString(),text:'Bitte jetzt kaufen.'}];
 const value={intent:'buying',summary:'Kunde möchte freigeben.',confidence:.9,horizon:1,evidence:[{sourceId:'one',quote:'Angebot freigeben'}]};
 assert.equal(validateAssessment(value,sources,now.toISOString()).intent,'buying');
 assert.throws(()=>validateAssessment({...value,evidence:[{sourceId:'two',quote:'Bitte jetzt kaufen.'}]},sources,now.toISOString()),/ungrounded/);
 assert.throws(()=>validateAssessment({...value,evidence:[{sourceId:'one',quote:'Morgen kaufen wir garantiert.'}]},sources,now.toISOString()),/ungrounded/);
 assert.throws(()=>validateAssessment({...value,evidence:[]},sources,now.toISOString()),/missing/);
});

test('background assessment bounds requests, saves grounded output and records safe failures',async()=>{
 const originalFetch=globalThis.fetch;
 const keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OPS_OPENAI_API_KEY','VOICE_COPILOT_EXTRACTION_MODEL'] as const;
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',OPS_OPENAI_API_KEY:'fixture',VOICE_COPILOT_EXTRACTION_MODEL:'gpt-5'});
 const writes:Array<Record<string,unknown>>=[];let fail=false;
 globalThis.fetch=async(url,init)=>{
  assert.ok(init?.signal,'Every external request has a deadline');
  const path=String(url),body=init?.body?JSON.parse(String(init.body)):{};
  if(path.includes('claim_voice'))return Response.json(true);
  if(path.includes('voice_customer_brief_input'))return Response.json({customerId:target.customerId,sources:{kommunikation:[{kind:'inbound',occurred_at:'2026-01-01T10:00:00Z',subject:'',detail:'Wir möchten das Angebot freigeben.',request_ref:target.requestId}]}});
  if(path.includes('api.openai.com')){
   assert.equal(body.max_output_tokens,6000);assert.deepEqual(body.reasoning,{effort:'low'});
   if(fail)return new Response('Do not log customer or token data',{status:429});
   return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({intent:'buying',summary:'Kunde möchte freigeben.',confidence:.9,horizon:null,evidence:[{sourceId:'communication:0',quote:'Angebot freigeben'}]})}]}]});
  }
  if(init?.method==='PATCH'){writes.push(body);return new Response(null,{status:204});}
  return Response.json([]);
 };
 try{
  await refreshLeadAssessments([target]);
  assert.equal(writes[0].status,'ready');assert.equal((writes[0].assessment as CommunicationAssessment).intent,'buying');
  fail=true;await refreshLeadAssessments([target]);
  assert.equal(writes[1].status,'failed');assert.equal((writes[1].assessment as {errorCode:string}).errorCode,'lead_intent_http_429');
 }finally{globalThis.fetch=originalFetch;for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});

test('evidence failures identify the cause without retaining customer text',()=>{
 const sources=[{id:'one',kind:'inbound',at:now.toISOString(),text:'Wir möchten das Angebot freigeben.'},{id:'out',kind:'outbound',at:now.toISOString(),text:'Bitte jetzt kaufen.'}];
 const value={intent:'buying',summary:'Freigabe.',confidence:.9,horizon:null};
 for(const [item,reason] of [[null,'shape'],[{sourceId:'missing',quote:'Kaufen'},'source'],[{sourceId:'out',quote:'Bitte jetzt kaufen.'},'outbound'],[{sourceId:'one',quote:'x'.repeat(241)},'length'],[{sourceId:'one',quote:'Wir kaufen morgen.'},'quote']] as const){
  assert.throws(()=>validateAssessment({...value,evidence:[item]},sources,now.toISOString()),new RegExp('^Error: ungrounded_communication_assessment_'+reason+'$'));
 }
});
test('one evidence repair may save only a fully validated response; repeated errors stay excluded',async()=>{
 const originalFetch=globalThis.fetch;
 const keys=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OPS_OPENAI_API_KEY','VOICE_COPILOT_EXTRACTION_MODEL'] as const;
 const old=Object.fromEntries(keys.map(k=>[k,process.env[k]]));
 Object.assign(process.env,{SUPABASE_URL:'https://fixture.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',OPS_OPENAI_API_KEY:'fixture',VOICE_COPILOT_EXTRACTION_MODEL:'gpt-5'});
 let calls=0,repair=true;const writes:Array<Record<string,any>>=[];
 globalThis.fetch=async(url,init)=>{
  const path=String(url),body=init?.body?JSON.parse(String(init.body)):{};
  if(path.includes('claim_voice'))return Response.json(true);
  if(path.includes('voice_customer_brief_input'))return Response.json({customerId:target.customerId,sources:{kommunikation:[{kind:'inbound',occurred_at:'2026-01-01T10:00:00Z',subject:'',detail:'Wir möchten das Angebot freigeben.',request_ref:target.requestId}]}});
  if(path.includes('api.openai.com')){
   calls++;
   if(calls===2)assert.match(body.instructions,/ungrounded_communication_assessment_quote/);
   return Response.json({status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify({intent:'buying',summary:'Freigabe.',confidence:.9,horizon:null,evidence:[{sourceId:'communication:0',quote:calls===2&&repair?'Angebot freigeben':'Wir kaufen morgen.'}]})}]}]});
  }
  if(init?.method==='PATCH'){writes.push(body);return new Response(null,{status:204});}
  return Response.json([]);
 };
 try{
  await refreshLeadAssessments([target]);assert.equal(calls,2);assert.equal(writes[0].status,'ready');
  repair=false;calls=0;await refreshLeadAssessments([target]);assert.equal(calls,2);assert.equal(writes[1].status,'failed');assert.equal(writes[1].assessment.errorCode,'ungrounded_communication_assessment_quote');
 }finally{globalThis.fetch=originalFetch;for(const k of keys){if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k];}}
});

test('current offer activity changes chances; invalid or missing communication stays neutral',()=>{
 const base=salesOpportunity(input,now);
 const active=salesOpportunity({...input,offerViews:10,lastViewedAt:now.toISOString()},now);
 assert.ok(active.days.every((d,i)=>d.probability>base.days[i].probability));
 const c:CommunicationAssessment={status:'ready',intent:'buying',summary:'Freigabe.',confidence:.9,horizon:null,evidence:[{source:'Telefon',at:now.toISOString(),quote:'Bitte bestellen.'}],assessedAt:now.toISOString(),limited:true};
 for(const communication of [{...c,status:'pending' as const},{...c,confidence:.3},{...c,evidence:[]},{...c,evidence:[{...c.evidence[0],at:'2027-01-01'}]}])assert.deepEqual(salesOpportunity({...input,communication},now).days,base.days);
 for(const intent of ['buying','interested','neutral','objection','later','declined','unknown'] as const){
  const result=salesOpportunity({...input,offerViews:10000,lastViewedAt:now.toISOString(),communication:{...c,intent}},now);
  assert.ok(result.days.every(d=>Number.isFinite(d.probability)&&d.probability>=0&&d.probability<=1));
  assert.ok(result.days[0].probability<=result.days[1].probability&&result.days[1].probability<=result.days[2].probability);
 }
});

test('historical commitments receive materially more weight without confusing intent and timing',()=>{
 const communication:CommunicationAssessment={status:'ready',intent:'buying',summary:'Kunde nimmt das Angebot; Montagefrage offen.',confidence:.95,horizon:null,evidence:[{source:'E-Mail',at:now.toISOString(),quote:'Das Angebot nehmen wir.'}],assessedAt:now.toISOString(),limited:true};
 const base=salesOpportunity(input,now),buy=salesOpportunity({...input,communication},now);
 assert.ok(buy.days[0].probability>base.days[0].probability*3);
 assert.match(buy.purchaseIntent.label,/Kaufzusage/);
 assert.match(buy.purchaseIntent.explanation,/Montagefrage/);
 assert.match(buy.explanation!,/24 Stunden/);
 assert.ok(buy.purchaseIntent.historicalCases>=10);
 assert.equal(buy.rank,buy.days[0].probability*.5+buy.days[1].probability*.3+buy.days[2].probability*.2);
 for(const invalid of [{...communication,status:'pending' as const},{...communication,evidence:[{...communication.evidence[0],at:'2027-01-01'}]},{...communication,evidence:[{...communication.evidence[0],at:'2025-01-01'}]}]){
  assert.doesNotMatch(salesOpportunity({...input,communication:invalid},now).purchaseIntent.label,/Kaufzusage/);
 }
 const declined=salesOpportunity({...input,communication:{...communication,intent:'declined'}},now);
 assert.ok(declined.rank<base.rank);
 assert.doesNotMatch(declined.purchaseIntent.label,/Kaufzusage/);
});
