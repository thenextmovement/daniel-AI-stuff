import test from 'node:test';
import assert from 'node:assert/strict';
import {salesOpportunity,type OpportunityInput,type CommunicationAssessment} from '../../src/lib/ops/voice-opportunity';
import {assessmentSources,validateAssessment} from '../../src/lib/ops/voice-lead-assessment';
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
test('evidenced customer intent changes ranking, not uncalibrated displayed probabilities',()=>{
 const communication:CommunicationAssessment={status:'ready',intent:'buying',summary:'Kunde möchte freigeben.',confidence:.9,horizon:1,evidence:[{source:'E-Mail',at:now.toISOString(),quote:'Ich möchte heute freigeben.'}],assessedAt:now.toISOString(),limited:true};
 const base=salesOpportunity(input,now),buy=salesOpportunity({...input,communication},now),no=salesOpportunity({...input,communication:{...communication,intent:'declined'}},now);
 assert.ok(buy.rank>base.rank);assert.ok(no.rank<base.rank);assert.deepEqual(buy.days,base.days);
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
