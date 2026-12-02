import test from 'node:test';
import assert from 'node:assert/strict';
import {storeVisitTime} from '../../src/lib/ops/voice-store-visits';
test('Berlin visit date is precise, past-only and rejects invalid calendar/DST times',()=>{
 const now=new Date('2027-12-02T15:00:00Z');
 assert.equal(storeVisitTime('2026-12-02','14','30',now),'2026-12-02T13:30:00Z');
 assert.equal(storeVisitTime('2027-07-02','14','05',now),'2027-07-02T12:05:00Z');
 for(const [d,h,m] of [['2026-11-30','12','00'],['2027-02-31','12','00'],['2027-03-28','02','30'],['2027-10-31','02','30'],['2027-12-03','12','00'],['2026-12-02','24','00'],['2026-12-02','12','60']]) assert.throws(()=>storeVisitTime(d,h,m,now));
});
