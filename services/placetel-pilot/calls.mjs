import {incomingEligible} from "./incoming-team.mjs";
import {parsePhoneNumberFromString} from "libphonenumber-js";
import {randomUUID} from "node:crypto";
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync,openSync,fsyncSync,closeSync} from "node:fs";
import {dirname} from "node:path";
export const PILOT_STAFF="c618927b-6b4e-425d-917a-be72e7b905bf";
export const PILOT_PHONE="+4915904209999";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
// One gateway process owns this durable journal. No call is sent before its reservation is durable.
export class PilotCalls {
 constructor(path,clock=Date.now){this.path=path;this.clock=clock;this.rows=existsSync(path)?JSON.parse(readFileSync(path,"utf8")):{};}
 save(){for(const r of Object.values(this.rows))r.revision=(r.revision||0)+1;mkdirSync(dirname(this.path),{recursive:true,mode:0o700});const tmp=this.path+".tmp";writeFileSync(tmp,JSON.stringify(this.rows),{mode:0o600});const fd=openSync(tmp,"r");try{fsyncSync(fd);}finally{closeSync(fd);}renameSync(tmp,this.path);const dir=openSync(dirname(this.path),"r");try{fsyncSync(dir);}finally{closeSync(dir);}}
 list(){return Object.values(this.rows).map(r=>structuredClone(r));}
 get(id){const r=this.rows[id];if(!r)throw new Error("call_missing");return structuredClone(r);}
 reserve(input){
  const identifier=value=>typeof value==="string"&&value.length>0&&value.length<=100;
  const binding=input.stage==="free"?input.requestId===null&&(input.customerId===null||identifier(input.customerId)):identifier(input.customerId)&&identifier(input.requestId);
  if(!uuid.test(input.id)||!(/^[a-f0-9-]{36}$/).test(input.staffId)||!(/^\+[1-9][0-9]{7,14}$/).test(input.phone)||!["request","offer","follow_up","free"].includes(input.stage)||!identifier(input.deviceId)||!binding)throw new Error("pilot_not_allowed");
  const fields=["id","staffId","phone","deviceId","customerId","requestId","stage"];
  if(this.rows[input.id]){if(fields.some(k=>this.rows[input.id][k]!==input[k]))throw new Error("call_binding_conflict");return this.get(input.id);}
  if(this.list().some(r=>r.state!=="ended"&&r.staffId===input.staffId))throw new Error("call_already_active");
  this.rows[input.id]={...Object.fromEntries(fields.map(k=>[k,input[k]])),state:"reserved",direction:"outbound",createdAt:this.clock(),expiresAt:this.clock()+90000,agentChannel:null,customerChannel:"pilot-"+input.id,answeredAt:null,disconnectedAt:null,durationConfirmed:false,endedAt:null,talkSeconds:0,cancelRequestedAt:null,trackingSynced:false};this.save();return this.get(input.id);
 }
 receiveIncoming(channel,phone){
  const existing=this.list().find(r=>r.customerChannel===channel);if(existing)return existing;
  if(typeof channel!=="string"||!channel||channel.length>150)throw new Error("invalid_channel");
  const id=randomUUID();
  const parsed=typeof phone==="string"?parsePhoneNumberFromString(phone,"DE"):undefined;
  this.rows[id]={id,staffId:"0f828912-0611-4c89-a8d5-89ff52a6c202",deviceId:null,customerId:null,requestId:null,stage:"free",phone:parsed?.isValid()?parsed.number:"",direction:"inbound",state:"ringing",createdAt:this.clock(),expiresAt:this.clock()+70000,agentChannel:null,customerChannel:channel,answeredAt:null,disconnectedAt:null,durationConfirmed:false,endedAt:null,talkSeconds:0,cancelRequestedAt:null,trackingSynced:false};
  this.save();return this.get(id);
 }
 acceptIncoming(id,staffId,deviceId){
  const r=this.rows[id];
  if(!r||!incomingEligible(r,staffId,this.clock())||typeof deviceId!=="string"||!deviceId||deviceId.length>100)throw new Error("pilot_not_allowed");
  if(r.state==="reserved"&&r.staffId===staffId&&r.deviceId===deviceId&&this.clock()<r.expiresAt)return this.get(id);
  if(r.state!=="ringing"||this.clock()>=r.expiresAt)throw new Error("call_not_dispatchable");
  if(this.list().some(other=>other.id!==id&&other.staffId===staffId&&!["ringing","ended"].includes(other.state)))throw new Error("call_already_active");
  r.staffId=staffId;r.deviceId=deviceId;r.state="reserved";r.expiresAt=Math.min(r.expiresAt,this.clock()+20000);this.save();return this.get(id);
 }
 associateIncoming(id,staffId,deviceId,customerId){
  const r=this.rows[id];if(!r||r.direction!=="inbound"||r.staffId!==staffId||r.deviceId!==deviceId||!["reserved","dialing","connected"].includes(r.state)||(customerId!==null&&!(/^[a-f0-9-]{36}$/).test(customerId)))throw new Error("pilot_not_allowed");
  r.customerId=customerId;this.save();return this.get(id);
 }
 recording(id,status,duration){const r=this.rows[id];if(!r)throw new Error("call_missing");if(r.recordingStatus==="complete"||(["ready","processing"].includes(r.recordingStatus)&&["starting","recording"].includes(status)))return;r.recordingStatus=status;if(Number.isFinite(duration))r.recordingSeconds=duration;this.save();}
 recordingChannel(id,role,status,offsetMs){
  if(!["operator","customer"].includes(role))throw new Error("invalid_role");
  const r=this.rows[id];if(!r)throw new Error("call_missing");
  r.recordingChannels ||= {};const current=r.recordingChannels[role];
  if(current?.status==="ready"&&status!=="failed")return;
  r.recordingChannels[role]={...current,status,...(Number.isFinite(offsetMs)?{offsetMs}:{})};this.save();
 }
 quality(id,role,stats){
  const r=this.rows[id];if(!r||r.state==="ended"||!["operator","customer"].includes(role))return;
  const values=Object.fromEntries(["rxcount","txcount","rxploss","txploss","rxjitter","txjitter","rtt"].filter(k=>Number.isFinite(stats?.[k])&&stats[k]>=0).map(k=>[k,stats[k]]));
  if(!Object.keys(values).length)return;
  r.audioQuality ||= {};const old=r.audioQuality[role]||{};
  r.audioQuality[role]={...old,...values,sampledAt:this.clock(),samples:(old.samples||0)+1,peakRxJitter:Math.max(old.peakRxJitter||0,values.rxjitter||0),peakRtt:Math.max(old.peakRtt||0,values.rtt||0)};
  // Persist with the next call state change, not with disk writes on the audio sampling path.
 }
 claim(id,agentChannel){const r=this.rows[id];if(!r||r.state!=="reserved"||this.clock()>=r.expiresAt)throw new Error("call_not_dispatchable");r.state="dialing";r.agentChannel=agentChannel;this.save();return this.get(id);}
 cancel(id){const r=this.rows[id];if(!r)throw new Error("call_missing");if(r.state!=="ended"){r.cancelRequestedAt??=this.clock();r.state="stopping";this.save();}return this.get(id);}
 answer(id){const r=this.rows[id];if(!r||r.state!=="dialing"||r.cancelRequestedAt!==null)return false;r.answeredAt=this.clock();r.state="connected";this.save();return true;}
 disconnected(id,at){const r=this.rows[id];if(!r)return;if(!Number.isFinite(at)||at<r.createdAt||at>this.clock()+5000)return;r.disconnectedAt=r.disconnectedAt===null?at:Math.min(r.disconnectedAt,at);r.durationConfirmed=true;if(r.state==="ended"){r.endedAt=r.disconnectedAt;r.talkSeconds=r.answeredAt===null?0:Math.max(0,Math.floor((r.endedAt-r.answeredAt)/1000));}this.save();}
 ended(id){const r=this.rows[id];if(!r)throw new Error("call_missing");if(r.state!=="ended"){r.endedAt=r.disconnectedAt??this.clock();r.talkSeconds=r.answeredAt===null?0:Math.max(0,Math.floor((r.endedAt-r.answeredAt)/1000));r.state="ended";r.trackingSynced=false;this.save();}return this.get(id);}
}
