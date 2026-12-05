import test from 'node:test';
import assert from 'node:assert/strict';
import * as analysis from '../../src/lib/ops/voice-deal-analysis';
test('timeline keeps real chronology, deduplicates source IDs and measures elapsed time across DST',()=>{
 const result=analysis.buildDealTimeline('2026-10-25T00:30:00Z',[
 {id:'offer:1',at:'2026-10-25T02:30:00Z',label:'Angebot versendet',source:'Angebotssystem'},
 {id:'call:1',at:'2026-10-25T01:30:00Z',label:'Anruf',source:'Telefon'},
 {id:'call:1',at:'2026-10-25T01:30:00Z',label:'Anruf',source:'Telefon'},
 {id:'bad',at:'invalid',label:'Falsch',source:'Test'}]);
 assert.equal(result.events.length,3);assert.equal(result.events[1].id,'call:1');assert.equal(result.events[1].elapsedSeconds,3600);assert.equal(result.events[2].sinceInquirySeconds,7200);assert.equal(result.omitted,1);
});
test('timeline flags pre-inquiry evidence rather than showing negative durations',()=>{
 const result=analysis.buildDealTimeline('2026-12-05T10:00:00Z',[{id:'early',at:'2026-12-04T10:00:00Z',label:'Angebot',source:'Angebotssystem'}]);
 assert.equal(result.omitted,1);assert.equal(result.events.length,1);
});

test('loader isolates the deal, reports source failure and does not turn unconfirmed attempts into calls',async()=>{
 const original=globalThis.fetch,env={url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY};
 process.env.SUPABASE_URL='https://example.test';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture';let foreign=false,sourceReads=0;
 globalThis.fetch=async input=>{const u=new URL(String(input)),table=u.pathname.split('/').at(-1);let data:unknown=[];
 if(table==='crm_organizations')data=[{id:'tenant'}];
 else if(table==='master_requests'){assert.equal(u.searchParams.get('customer_id'),'eq.customer');assert.equal(u.searchParams.get('organization_id'),'eq.tenant');data=foreign?[]:[{id:'id',request_id:'ref',created_at:'2026-12-05T10:00:00Z',status:'new',segment:null}];}
 else {sourceReads++;
 if(table==='ops_offer_events'){assert.equal(u.searchParams.get('request_id'),'in.(id,ref)');data=[{id:'offer',event_at:'2026-12-05T11:00:00Z',event_type:'offer_sent',offer_number:'TEST'}];}
 if(table==='voice_pilot_calls')data=[{id:'unconfirmed',created_at:'2026-12-05T10:01:00Z',revision:1,answered_at:null,tracking_snapshot:null}];
 if(table==='voice_manual_call_confirmations')return new Response('unavailable',{status:500});
 if(table==='voice_call_sessions')assert.equal(u.searchParams.get('context_snapshot->>placetel_customer_id'),'eq.customer');
 }
 return new Response(JSON.stringify(data));};
 try{const data=await analysis.readDealAnalysis('customer','ref');assert.equal(data.events.length,2);assert.equal(data.events[1].label,'Angebot versendet · TEST');assert.deepEqual(data.unavailable,['Manuell bestätigte Anrufe']);foreign=true;const before=sourceReads;await assert.rejects(analysis.readDealAnalysis('customer','ref'));assert.equal(sourceReads,before,'foreign request reads no history');}
 finally{globalThis.fetch=original;if(env.url===undefined)delete process.env.SUPABASE_URL;else process.env.SUPABASE_URL=env.url;if(env.key===undefined)delete process.env.SUPABASE_SERVICE_ROLE_KEY;else process.env.SUPABASE_SERVICE_ROLE_KEY=env.key;}
});
