import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startReview,reviewProgress,applyReview} from '../../src/lib/ops/voice-daily-review-state';
test('one shared review survives serialization and repeated starts',()=>{
 const state={active:{day:'2026-12-06',ids:['old'],seen:['old'],callbacks:[]},version:1,job:null};
 const first=startReview(state,'2026-12-06','run-1','2026-12-06T10:00:00Z');
 const resumed=startReview(JSON.parse(JSON.stringify(first)),'2026-12-06','run-2','2026-12-06T10:01:00Z');
 assert.equal(resumed.job!.id,'run-1');assert.deepEqual(resumed.active,state.active);
 assert.deepEqual(reviewProgress({...first.job!,targets:[{id:'a'},{id:'b'}] as any,done:['a']}),{done:1,total:2});
});
test('only ready exact run applies and eligibility is rechecked',()=>{
 const state=startReview({active:null,version:0,job:null},'2026-12-06','run','2026-12-06T10:00:00Z');
 assert.throws(()=>applyReview(state,'run',[]));
 state.job!.status='ready';state.job!.ranked=['closed','b','a'];
 const next=applyReview(state,'run',[{id:'a'},{id:'b'},{id:'promise',callbackKind:'agreed'}]);
 assert.deepEqual(next.active!.ids,['b','a']);assert.deepEqual(next.active!.callbacks,['promise']);assert.equal(next.version,1);
 assert.throws(()=>applyReview(next,'different',[]));
});
