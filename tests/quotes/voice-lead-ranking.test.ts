import test from 'node:test';
import assert from 'node:assert/strict';
import {rankLead,activityScore} from '../../src/lib/ops/voice-lead-ranking';
const now=new Date('2026-12-07T12:00:00Z');
const at=(hours:number)=>new Date(+now-hours*3600000).toISOString();
const base={activity:70,amountNet:1500,currency:'EUR',segment:'B2B' as const,group:'Agenturen & Eventdienstleister',timing:50,communication:null};
const signal={status:'ready' as const,intent:'interested' as const,summary:'Kunde fragt nach konkretem Entwurf.',confidence:.9,horizon:null,evidence:[{source:'E-Mail',at:at(1),quote:'Bitte schicken Sie mir den neuen Entwurf.'}],assessedAt:at(0),limited:false};
test('only evidenced interest earns communication points; attempts and missing evidence redistribute',()=>{
 const absent=rankLead(base,now);
 for(const c of [{...signal,intent:'neutral' as const},{...signal,intent:'unknown' as const},{...signal,evidence:[]},{...signal,confidence:.2},{...signal,evidence:[{...signal.evidence[0],at:at(-1)}]}])assert.deepEqual(rankLead({...base,communication:c},now).parts.map(x=>[x.weight,x.points]),absent.parts.map(x=>[x.weight,x.points]));
 assert.equal(absent.parts[0].weight,50);assert.equal(absent.parts[3].points,0);assert.equal(absent.parts[4].weight,15);
 const interested=rankLead({...base,communication:signal},now);
 assert.equal(interested.parts[0].weight,40);assert.ok(interested.parts[3].points>0);assert.equal(interested.parts[4].weight,10);
});
test('negative evidence is a penalty, not missing interest boosting the lead',()=>{
 for(const intent of ['declined','later','objection'] as const)assert.ok(rankLead({...base,communication:{...signal,intent}},now).total<rankLead(base,now).total);
});
test('a recent view does not rejuvenate old views; freshness windows do not overlap',()=>{
 const opened=(hours:number)=>({event_type:'offer_opened',created_at:at(hours)});
 const score=(hours:number)=>activityScore([opened(hours)],[],now);
 assert.ok(score(1)>score(25)&&score(25)>score(49)&&score(49)>score(73)&&score(73)>score(169));
 assert.ok(activityScore([opened(1),...Array(20).fill(opened(200))],[],now)<activityScore(Array(5).fill(opened(1)),[],now));
 assert.equal(activityScore([opened(-1)],[],now),0);
});
test('high value is capped and cannot dominate the activity block',()=>{
 const small=rankLead({...base,amountNet:100},now),large=rankLead({...base,amountNet:1000000},now);
 assert.ok(large.total-small.total<=20);assert.equal(large.parts[1].points,20);
 assert.ok(rankLead({...base,activity:100,amountNet:100},now).total>rankLead({...base,activity:0,amountNet:1000000},now).total);
});
