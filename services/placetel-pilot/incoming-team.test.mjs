import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {PilotCalls} from './calls.mjs';
import {INBOUND_TEAM,incomingEligible} from './incoming-team.mjs';
import {IncomingPush} from './incoming-push.mjs';
const [fabienne,daniel,rahim]=INBOUND_TEAM;
function journal(t){const dir=mkdtempSync(tmpdir()+'/incoming-team-');t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;}
test('same inbound call stays with Fabienne and adds both colleagues at ten seconds',t=>{
 let now=1000;const calls=new PilotCalls(journal(t)+'/calls.json',()=>now);const call=calls.receiveIncoming('provider','');
 for(const elapsed of [0,9999,10000,30000]){now=1000+elapsed;assert.equal(incomingEligible(call,fabienne,now),true);for(const staff of [daniel,rahim])assert.equal(incomingEligible(call,staff,now),elapsed>=10000);assert.equal(calls.receiveIncoming('provider','').id,call.id);}
 assert.equal(calls.get(call.id).state,'ringing');assert.equal(calls.get(call.id).answeredAt,null);
 assert.equal(incomingEligible(call,'unknown',now),false);
});
test('early acceptance blocked; first eligible employee owns call and recording association',t=>{
 let now=1000;const path=journal(t)+'/calls.json';const calls=new PilotCalls(path,()=>now);const call=calls.receiveIncoming('provider','');
 now=10999;assert.throws(()=>calls.acceptIncoming(call.id,rahim,'rahim-device'));
 now=11000;const accepted=calls.acceptIncoming(call.id,rahim,'rahim-device');assert.equal(accepted.staffId,rahim);assert.equal(accepted.answeredAt,null);
 assert.equal(calls.acceptIncoming(call.id,rahim,'rahim-device').id,call.id);
 for(const staff of [fabienne,daniel])assert.throws(()=>calls.acceptIncoming(call.id,staff,'another-device'));
 assert.throws(()=>calls.associateIncoming(call.id,fabienne,'rahim-device',null));
 assert.equal(new PilotCalls(path).get(call.id).staffId,rahim);
});
test('push delays colleagues, preserves first message, and preferences are independent and durable',async t=>{
 const path=journal(t)+'/push.json';const sent=[];const p=new IncomingPush(path,async()=>true,async(s)=>sent.push(s.endpoint));
 for(const [i,staffId] of INBOUND_TEAM.entries())p.subscribe({staffId,deviceId:`11111111-1111-4111-8111-11111111111${i}`,expiresAt:new Date(Date.now()+90000).toISOString(),subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/'+staffId,keys:{auth:'a'.repeat(22),p256dh:'a'.repeat(87)}}});
 const call={id:'shared',createdAt:Date.now(),direction:'inbound',state:'ringing',expiresAt:Date.now()+70000};
 await p.notify(call);assert.equal(sent.length,1);assert.ok(sent[0].endsWith(fabienne));
 p.setReceiving(daniel,false);await p.notify({...call,createdAt:Date.now()-10001});assert.equal(sent.length,2);assert.ok(sent[1].endsWith(rahim));
 const restored=new IncomingPush(path,async()=>true);assert.equal(restored.receiving(daniel),false);assert.equal(restored.receiving(fabienne),true);assert.equal(restored.receiving(rahim),true);
 const legacy=JSON.parse(readFileSync(path));delete legacy.receivingByStaff;legacy.receiving=false;writeFileSync(path,JSON.stringify(legacy));
 const migrated=new IncomingPush(path,async()=>true);assert.equal(migrated.receiving(fabienne),false);assert.equal(migrated.receiving(rahim),true);
});
