import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {PilotCalls,PILOT_PHONE,PILOT_STAFF} from "./calls.mjs";
import {PilotController} from "./controller.mjs";
function setup(t){const dir=mkdtempSync(join(tmpdir(),"pilot-"));t.after(()=>rmSync(dir,{recursive:true,force:true}));const calls=new PilotCalls(join(dir,"calls.json"));const row=calls.reserve({id:"cc956262-4bfc-4d5d-87bc-80344af66654",staffId:PILOT_STAFF,deviceId:"device",customerId:"customer",requestId:"request",stage:"request",phone:PILOT_PHONE});return {calls,row};}
test("unknown call cannot trigger outbound originate",async t=>{const {calls}=setup(t);const actions=[];const control=new PilotController(calls,async(...a)=>actions.push(a));control.ready=true;await control.event({type:"StasisStart",args:["unknown"],channel:{id:"rogue",name:"PJSIP/ops-pilot-1"}});assert.deepEqual(actions,[["DELETE","/channels/rogue"]]);});
test("cancel during originate cleans late-created legs and never originates twice",async t=>{
 const {calls,row}=setup(t);let release;const gate=new Promise(r=>release=r);const channels=new Set(["browser"]);let originates=0;
 const control=new PilotController(calls,async(method,path,query)=>{
  if(method==="POST"&&query?.endpoint){originates++;await gate;channels.add(row.customerChannel);return {};}
  if(method==="DELETE"){channels.delete(path.split("/").pop());return {};}
  if(method==="GET"&&!channels.has(path.split("/").pop()))throw Object.assign(new Error("missing"),{status:404});return {};
 });control.ready=true;
 const start=control.event({type:"StasisStart",args:[row.id],channel:{id:"browser",name:"PJSIP/ops-pilot-1"}});
 await new Promise(r=>setImmediate(r));await control.stop(row.id);assert.equal(calls.get(row.id).state,"stopping");release();await start;
 assert.equal(channels.size,0);assert.equal(originates,1);assert.equal(calls.get(row.id).state,"ended");
});
test("provider failure does not falsely confirm hangup",async t=>{const {calls,row}=setup(t);calls.claim(row.id,"browser");const control=new PilotController(calls,async()=>{throw new Error("unavailable");});await control.stop(row.id);assert.equal(calls.get(row.id).state,"stopping");assert.equal(calls.get(row.id).endedAt,null);});
test("a cancellation while channel allocation is pending must never dial",async t=>{
 const {calls,row}=setup(t);let release;const gate=new Promise(r=>release=r);const actions=[];
 const control=new PilotController(calls,async(method,path)=>{actions.push([method,path]);if(path==="/channels/create")await gate;if(method==="GET")throw Object.assign(new Error("missing"),{status:404});return {};});control.ready=true;
 const start=control.event({type:"StasisStart",args:[row.id],channel:{id:"browser",name:"PJSIP/ops-pilot-1"}});
 await new Promise(r=>setImmediate(r));await control.stop(row.id);release();await start;
 assert.equal(actions.some(([,path])=>path.endsWith("/dial")),false);
 assert.equal(actions.some(([,path])=>path==="/channels/create"),true);
});
test("an allocated customer channel is not an answered conversation",async t=>{
 const {calls,row}=setup(t);calls.claim(row.id,"browser");const control=new PilotController(calls,async()=>({}));control.ready=true;
 await control.event({type:"StasisStart",args:[row.id,"customer"],channel:{id:row.customerChannel,state:"Down"}});
 assert.equal(calls.get(row.id).answeredAt,null);assert.equal(calls.get(row.id).state,"dialing");
});
test("outbound pilot sends the verified identity before dialing",async t=>{
 const {calls,row}=setup(t);const actions=[];
 const control=new PilotController(calls,async(...args)=>{actions.push(args);return {};});control.ready=true;
 await control.event({type:"StasisStart",args:[row.id],channel:{id:"browser",name:"PJSIP/ops-pilot-1"}});
 const dial=actions.findIndex(([,path])=>path.endsWith("/dial"));
 for(const header of ["P-Preferred-Identity","P-Asserted-Identity"]){
  const index=actions.findIndex(([method,path,q])=>method==="POST"&&path==="/channels/"+row.customerChannel+"/variable"&&q?.variable==="PJSIP_HEADER(add,"+header+")"&&q.value==="<sip:021154257240@fpbx.de>");
  assert.ok(index>=0&&index<dial,header+" must be set before dial");
 }
});
test("cancel while identity is being set never dials",async t=>{
 const {calls,row}=setup(t);let release;const gate=new Promise(r=>release=r);const actions=[];
 const control=new PilotController(calls,async(method,path)=>{actions.push([method,path]);if(path.endsWith("/variable"))await gate;if(method==="GET")throw Object.assign(new Error("missing"),{status:404});return {};});control.ready=true;
 const start=control.event({type:"StasisStart",args:[row.id],channel:{id:"browser",name:"PJSIP/ops-pilot-1"}});
 await new Promise(r=>setImmediate(r));await control.stop(row.id);release();await start;
 assert.equal(actions.some(([,path])=>path.endsWith("/dial")),false);
 assert.equal(calls.get(row.id).state,"ended");
});
test("answered call records the mixed bridge before joining either party",async t=>{
 const {calls,row}=setup(t);calls.claim(row.id,"browser");const actions=[];
 const control=new PilotController(calls,async(...a)=>{actions.push(a);return {};});
 await control.event({type:"ChannelStateChange",channel:{id:row.customerChannel,state:"Up"}});
 const recording=actions.findIndex(([,p])=>p.endsWith("/record")),join=actions.findIndex(([,p])=>p.endsWith("/addChannel"));
 assert.ok(recording>=0&&recording<join);
 assert.equal(actions[recording][2].name,"pilot-"+row.id);
 assert.equal(calls.get(row.id).recordingStatus,"recording");
 await control.event({type:"RecordingFinished",recording:{name:"pilot-"+row.id,duration:12}});
 assert.equal(calls.get(row.id).recordingStatus,"ready");
});
test("recording failure remains visible without breaking the conversation",async t=>{
 const {calls,row}=setup(t);calls.claim(row.id,"browser");let joined=false;
 const control=new PilotController(calls,async(_m,p)=>{if(p.endsWith("/record"))throw new Error("disk_full");if(p.endsWith("/addChannel"))joined=true;return {};});
 await control.event({type:"ChannelStateChange",channel:{id:row.customerChannel,state:"Up"}});
 assert.equal(joined,true);assert.equal(calls.get(row.id).state,"connected");assert.equal(calls.get(row.id).recordingStatus,"failed");
});
test("caller number and allowed presentation are set before provider dial",async t=>{
 const {calls,row}=setup(t);const actions=[];const control=new PilotController(calls,async(...a)=>{actions.push(a);return {};});control.ready=true;
 await control.event({type:"StasisStart",args:[row.id],channel:{id:"browser",name:"PJSIP/ops-pilot-1"}});
 for(const [variable,value] of [["CALLERID(num)","021154257240"],["CALLERID(num-pres)","allowed_not_screened"],["CONNECTEDLINE(all,i)","NEONTRIP <021154257240>"],["CONNECTEDLINE(pres,i)","allowed_not_screened"]])assert.ok(actions.some(([,p,q])=>p.endsWith("/variable")&&q.variable===variable&&q.value===value));
});
test("isolated participant recordings bind the incoming audio to each call leg",async t=>{
 const {calls,row}=setup(t);calls.claim(row.id,"browser");const actions=[];
 const control=new PilotController(calls,async(...a)=>{actions.push(a);return {};});
 await control.event({type:"ChannelStateChange",channel:{id:row.customerChannel,state:"Up"}});
 for(const [role,channel] of [["operator","browser"],["customer",row.customerChannel]]){
  assert.ok(actions.some(([m,p,q])=>m==="POST"&&p===`/channels/${channel}/snoop/role-${role}-${row.id}`&&q.spy==="in"&&q.whisper==="none"));
  assert.ok(actions.some(([m,p,q])=>m==="POST"&&p===`/channels/role-${role}-${row.id}/record`&&q.name===`pilot-${row.id}-${role}`));
  assert.equal(calls.get(row.id).recordingChannels[role].status,"recording");
 }
 await control.event({type:"RecordingFinished",recording:{name:`pilot-${row.id}-operator`,duration:12}});
 assert.equal(calls.get(row.id).recordingChannels.operator.status,"ready");
 assert.equal(calls.get(row.id).recordingChannels.customer.status,"recording");
});
test("owned snoop entering Stasis is retained without claiming or dialing a second call",async t=>{
 const {calls,row}=setup(t);calls.claim(row.id,"browser");calls.answer(row.id);const actions=[];
 const control=new PilotController(calls,async(...a)=>{actions.push(a);return {};});
 await control.event({type:"StasisStart",args:[row.id,"recording","operator"],channel:{id:`role-operator-${row.id}`,name:"Snoop/browser"}});
 assert.equal(actions.length,0);assert.equal(calls.get(row.id).state,"connected");
});
test("incoming call stays unanswered until explicit Fabienne acceptance and browser media",async t=>{
 const {calls}=setup(t);const actions=[];const control=new PilotController(calls,async(...a)=>{actions.push(a);return {};});control.ready=true;
 await control.event({type:"StasisStart",args:["incoming"],channel:{id:"provider-in",name:"PJSIP/placetel-1",caller:{number:"+4915904209999"}}});
 const row=calls.list().find(r=>r.direction==="inbound");assert.ok(row);assert.equal(row.state,"ringing");
 assert.equal(actions.some(([,p])=>p.endsWith("/answer")),false);
 assert.throws(()=>calls.acceptIncoming(row.id,"wrong-staff","device"));
 calls.acceptIncoming(row.id,"0f828912-0611-4c89-a8d5-89ff52a6c202","fabienne-device");
 assert.equal(actions.some(([,p])=>p.endsWith("/answer")),false);
 await control.event({type:"StasisStart",args:[row.id],channel:{id:"browser-in",name:"PJSIP/ops-pilot-1"}});
 assert.ok(actions.some(([,p])=>p==="/channels/provider-in/answer"));
 assert.equal(actions.some(([,p])=>p==="/channels/create"),false);
 await control.event({type:"ChannelStateChange",channel:{id:"provider-in",state:"Up"}});
 assert.equal(actions.filter(([,p])=>p==="/channels/browser-in/answer").length,1);
 assert.equal(calls.get(row.id).state,"connected");
 assert.throws(()=>calls.associateIncoming(row.id,row.staffId,"other-device",null));
 calls.associateIncoming(row.id,row.staffId,"fabienne-device","11111111-1111-4111-8111-111111111111");
 assert.equal(calls.get(row.id).customerId,"11111111-1111-4111-8111-111111111111");
 calls.associateIncoming(row.id,row.staffId,"fabienne-device",null);
 assert.equal(calls.get(row.id).customerId,null);
});
test("incoming retries preserve identity and an expired call cannot be accepted",async t=>{
 const {calls}=setup(t);let now=1000;calls.clock=()=>now;
 const row=calls.receiveIncoming("provider-in","");
 assert.equal(calls.receiveIncoming("provider-in","").id,row.id);
 now=100000;
 assert.throws(()=>calls.acceptIncoming(row.id,"0f828912-0611-4c89-a8d5-89ff52a6c202","device"));
 assert.equal(calls.get(row.id).answeredAt,null);
});
test("a browser cannot impersonate the carrier inbound leg",async t=>{
 const {calls}=setup(t);const actions=[];const control=new PilotController(calls,async(...a)=>{actions.push(a);return {};});control.ready=true;
 await control.event({type:"StasisStart",args:["incoming"],channel:{id:"rogue",name:"PJSIP/ops-pilot-1",caller:{number:"+4915904209999"}}});
 assert.equal(calls.list().some(r=>r.direction==="inbound"),false);
 assert.deepEqual(actions,[["DELETE","/channels/rogue"]]);
});
