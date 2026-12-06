import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startReview,reviewProgress,applyReview,scheduleMorningReview,applyMorningReview} from '../../src/lib/ops/voice-daily-review-state';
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

test('morning review starts at 07:30 Berlin and persists an 08:00 release across restart',()=>{
 const old={active:{day:'2026-12-05',ids:['old'],seen:['old'],callbacks:[]},version:4,job:null};
 assert.equal(scheduleMorningReview(old,new Date('2026-12-06T06:29:59Z'),'morning'),old);
 const started=scheduleMorningReview(old,new Date('2026-12-06T06:30:00Z'),'morning');
 assert.equal(started.job?.day,'2026-12-06');
 assert.equal(started.job?.autoApplyAt,'2026-12-06T07:00:00Z');
 const ready=JSON.parse(JSON.stringify(started));ready.job.status='ready';ready.job.ranked=['b','a','closed'];
 assert.deepEqual(applyMorningReview(ready,[{id:'a'},{id:'b'}],new Date('2026-12-06T06:59:59Z')),ready);
 const applied=applyMorningReview(ready,[{id:'a'},{id:'b'},{id:'agreed',callbackKind:'agreed'}],new Date('2026-12-06T07:00:00Z'));
 assert.deepEqual(applied.active,{day:'2026-12-06',ids:['b','a'],seen:['b','a'],callbacks:['agreed']});
 assert.equal(applied.version,5);assert.equal(applied.job!.status,'applied');
 assert.equal(applyMorningReview(applied,[],new Date('2026-12-06T07:01:00Z')),applied);
 assert.equal(scheduleMorningReview(applied,new Date('2026-12-06T08:00:00Z'),'duplicate'),applied);
});
test('manual results never auto-apply or suppress the next morning run',()=>{
 const manual=startReview({active:null,version:0,job:null},'2026-12-05','manual','2026-12-06T06:00:00Z');
 manual.job!.status='ready';manual.job!.ranked=['a'];
 assert.equal(applyMorningReview(manual,[{id:'a'}],new Date('2026-12-06T09:00:00Z')),manual);
 const morning=scheduleMorningReview(manual,new Date('2026-12-06T06:30:00Z'),'morning');
 assert.equal(morning.job?.id,'morning');
 assert.equal(startReview(morning,'2026-12-06','another','2026-12-06T06:40:00Z'),morning);
 morning.job!.status='ready';
 assert.equal(startReview(morning,'2026-12-06','another','2026-12-06T06:40:00Z'),morning);
});
test('failed or incomplete mornings keep the current list; a late completion applies',()=>{
 const state=scheduleMorningReview({active:null,version:0,job:null},new Date('2026-12-06T06:30:00Z'),'morning');
 for(const status of ['checking','failed'] as const){state.job!.status=status;assert.equal(applyMorningReview(state,[],new Date('2026-12-06T07:20:00Z')),state);}
 state.job!.status='ready';state.job!.ranked=['a'];
 assert.deepEqual(applyMorningReview(state,[{id:'a'}],new Date('2026-12-06T07:20:00Z')).active?.ids,['a']);
});
test('Berlin summer time and DST change dates retain local 07:30/08:00',()=>{
 for(const [start,release,day] of [['2026-03-29T05:30:00Z','2026-03-29T06:00:00Z','2026-03-29'],['2026-10-25T06:30:00Z','2026-10-25T07:00:00Z','2026-10-25']]){
  const state=scheduleMorningReview({active:null,version:0,job:null},new Date(start),'morning');
  assert.equal(state.job?.day,day);assert.equal(state.job?.autoApplyAt,release);
 }
});
