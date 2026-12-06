import test from 'node:test';
import assert from 'node:assert/strict';
import {dailyListDay,updateDailyList,isLeadTest,visibleDailyLeads} from '../../src/lib/ops/voice-daily-list';
const rows=Array.from({length:45},(_,i)=>({id:String(i),callbackKind:'unknown' as const}));
const at=new Date('2026-12-06T09:00:00Z');
test('Berlin working day changes at 08:00 including DST, not midnight',()=>{
 for(const [stamp,day] of [['2026-12-06T06:59:59Z','2026-12-05'],['2026-12-06T07:00:00Z','2026-12-06'],['2026-03-29T05:59:59Z','2026-03-28'],['2026-03-29T06:00:00Z','2026-03-29'],['2026-10-25T06:59:59Z','2026-10-24'],['2026-10-25T07:00:00Z','2026-10-25']])assert.equal(dailyListDay(new Date(stamp)),day);
});
test('refresh preserves order and shrinks without refilling; explicit fill adds only five',()=>{
 const first=updateDailyList(null,rows,at);
 assert.equal(first.ids.length,20);
 const available=rows.slice(5).reverse();
 const shrunk=updateDailyList(first,available,at);
 assert.deepEqual(shrunk.ids,rows.slice(5,20).map(r=>r.id));
 const filled=updateDailyList(shrunk,available,at,true);
 assert.deepEqual(filled.ids,[...rows.slice(5,20),...rows.slice(40).reverse()].map(r=>r.id));
 const empty=updateDailyList(filled,[],at);
 assert.deepEqual(empty.ids,[]);
 assert.deepEqual(updateDailyList(empty,rows,at).ids,[]);
 assert.equal(updateDailyList(empty,rows,at,true).ids.length,20);
 assert.ok(updateDailyList(empty,rows,at,true).ids.every(id=>!filled.seen.includes(id)));
});
test('agreed callbacks are additional and first, retries use ordinary slots; next morning resets',()=>{
 const queue=[...rows,{id:'agreed',callbackKind:'agreed' as const},{id:'retry',callbackKind:'retry' as const}];
 const state=updateDailyList(null,queue,at);
 assert.equal(state.ids.length,20);
 assert.equal(visibleDailyLeads(state,queue)[0].id,'agreed');
 assert.equal(visibleDailyLeads(state,queue).length,21);
 const next=updateDailyList(state,[...rows].reverse(),new Date('2026-12-07T07:00:00Z'));
 assert.equal(next.ids[0],'44');
});
test('explicit internal test markers are excluded without matching real businesses or product tests',()=>{
 for(const title of ['TEST NEONTRIP – bitte löschen','TEST - BITTE NICHT BEARBEITEN','NTTEST-20261117-04'])assert.equal(isLeadTest({title}),true);
 for(const title of ['Leuchtschild für Testlabor','Materialtest beim Kunden','Latest Design'])assert.equal(isLeadTest({title}),false);
 assert.equal(isLeadTest({status:'internal_test'}),true);
});
