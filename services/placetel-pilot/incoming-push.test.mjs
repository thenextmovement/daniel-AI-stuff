import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {IncomingPush,validSubscription,INBOUND_STAFF} from './incoming-push.mjs';
const sub={endpoint:'https://fcm.googleapis.com/fcm/send/test',keys:{auth:'a'.repeat(22),p256dh:'a'.repeat(87)}};
test('push only for Fabienne, rejects arbitrary network targets',()=>{
 assert.equal(validSubscription(sub),true);
 for(const endpoint of ['http://fcm.googleapis.com/fcm/send/test','https://localhost/fcm/send/test','https://fcm.googleapis.com.evil.test/fcm/send/test','https://fcm.googleapis.com:444/fcm/send/test'])assert.equal(validSubscription({...sub,endpoint}),false);
});
test('one silent message per call/device, next call still arrives and revoked device excluded',async t=>{
 const dir=mkdtempSync(tmpdir()+'/incoming-');t.after(()=>rmSync(dir,{recursive:true,force:true}));
 let allowed=true;const sent=[];const p=new IncomingPush(dir+'/push.json',async()=>allowed,async(_s,payload)=>sent.push(JSON.parse(payload)));
 const entry={staffId:INBOUND_STAFF,deviceId:'11111111-1111-4111-8111-111111111111',expiresAt:new Date(Date.now()+60000).toISOString(),subscription:sub};
 assert.throws(()=>p.subscribe({...entry,staffId:'another'}));p.subscribe(entry);
 const call={id:'one',direction:'inbound',state:'ringing',phone:'',expiresAt:Date.now()+60000};
 await p.notify(call);await p.notify(call);await p.notify({...call,id:'two'});assert.deepEqual(sent.map(s=>s.id),['one','two']);
 allowed=false;await p.notify({...call,id:'three'});assert.equal(sent.length,2);
});
test('incoming switch persists, suppresses push, and re-enables future calls',async t=>{
 const dir=mkdtempSync(tmpdir()+'/incoming-switch-');t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const sent=[];const path=dir+'/push.json';const p=new IncomingPush(path,async()=>true,async()=>sent.push(1));
 p.subscribe({staffId:INBOUND_STAFF,deviceId:'11111111-1111-4111-8111-111111111111',expiresAt:new Date(Date.now()+60000).toISOString(),subscription:sub});
 assert.throws(()=>p.setReceiving('another',false));assert.throws(()=>p.setReceiving(INBOUND_STAFF,'false'));
 p.setReceiving(INBOUND_STAFF,false);
 const restored=new IncomingPush(path,async()=>true,async()=>sent.push(1));assert.equal(restored.receiving(),false);
 const call={id:'off-call',direction:'inbound',state:'ringing',expiresAt:Date.now()+60000};
 await restored.notify(call);assert.equal(sent.length,0);
 restored.setReceiving(INBOUND_STAFF,true);await restored.notify({...call,id:'on-call'});assert.equal(sent.length,1);
});
