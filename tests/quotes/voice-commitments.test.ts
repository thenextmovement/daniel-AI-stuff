import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {commitmentObservations,fitCommitmentLift} from '../../scripts/train_voice_commitments';
import model from '../../src/lib/ops/voice-commitments-model.json';
const row={key:'fixture',elapsed:2,lag:1,viewed:null,observed:2.4,win:null as number|null,buyer:'B2B' as const,repeatBuyer:false,repeatRequest:false};
test('censoring excludes incomplete failure days but includes observed partial-day closes',()=>{
 assert.equal(commitmentObservations({cases:[row]}).length,2);
 const closed=commitmentObservations({cases:[{...row,win:2.2}]});
 assert.equal(closed.length,3);assert.equal(closed.at(-1)?.closed,1);
 assert.equal(commitmentObservations({cases:[{...row,win:.2}]}).length,1);
 assert.throws(()=>commitmentObservations({cases:[row,row]}),/Duplicate/);
 assert.throws(()=>commitmentObservations({cases:[{...row,win:-1}]}),/Invalid/);
});
test('historical successes and non-successes both influence the fitted lift',()=>{
 const yes={offset:-4,recency:1,closed:1},no={...yes,closed:0};
 assert.ok(fitCommitmentLift([yes,no])>0);
 assert.ok(fitCommitmentLift([yes,no,no,no])<fitCommitmentLift([yes,no]));
 assert.ok(fitCommitmentLift([no,no])<0);
});
test('published coefficient reproduces exactly from the anonymized cohort',()=>{
 const raw=readFileSync(new URL('../../scripts/voice-commitments-cohort.json',import.meta.url),'utf8');
 const cohort=JSON.parse(raw),observations=commitmentObservations(cohort);
 assert.equal(createHash('sha256').update(raw).digest('hex'),model.sourceSha256);
 assert.equal(cohort.cases.length,model.cases);
 assert.equal(observations.length,model.personDays);
 assert.equal(observations.reduce((s,r)=>s+r.closed,0),model.closes);
 assert.equal(fitCommitmentLift(observations),model.logOddsLift);
});
