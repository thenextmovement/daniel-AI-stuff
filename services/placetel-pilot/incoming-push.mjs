import webpush from 'web-push';
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {dirname} from 'node:path';
import {INBOUND_STAFF,INBOUND_TEAM,incomingEligible} from "./incoming-team.mjs";
export {INBOUND_STAFF} from "./incoming-team.mjs";
export function validSubscription(s){
 try{const u=new URL(s.endpoint);return u.protocol==='https:'&&u.hostname==='fcm.googleapis.com'&&!u.port&&!u.username&&!u.password&&u.pathname.startsWith('/fcm/send/')&&typeof s.keys?.auth==='string'&&/^[\w-]{20,30}$/.test(s.keys.auth)&&typeof s.keys?.p256dh==='string'&&/^[\w-]{80,100}$/.test(s.keys.p256dh);}catch{return false;}
}
export class IncomingPush {
 constructor(path,authorize,send=webpush.sendNotification.bind(webpush)){
  this.path=path;this.authorize=authorize;this.send=send;
  this.data=existsSync(path)?JSON.parse(readFileSync(path,'utf8')):{keys:webpush.generateVAPIDKeys(),subscriptions:{}};
  this.save();this.delivered=new Set();
 }
 save(){mkdirSync(dirname(this.path),{recursive:true,mode:0o700});writeFileSync(this.path+'.tmp',JSON.stringify(this.data),{mode:0o600});renameSync(this.path+'.tmp',this.path);}
 receiving(staffId=INBOUND_STAFF){return INBOUND_TEAM.includes(staffId)&&(this.data.receivingByStaff?.[staffId]??(staffId===INBOUND_STAFF?this.data.receiving:true))!==false;}
 setReceiving(staffId,enabled){if(!INBOUND_TEAM.includes(staffId)||typeof enabled!=="boolean")throw new Error("pilot_not_allowed");this.data.receivingByStaff ||= {};this.data.receivingByStaff[staffId]=enabled;this.save();return {receiving:enabled};}
 publicKey(){return this.data.keys.publicKey;}
 subscribe({staffId,deviceId,expiresAt,subscription}){
  if(!INBOUND_TEAM.includes(staffId)||!(/^[a-f0-9-]{36}$/).test(deviceId)||!validSubscription(subscription)||!(Date.parse(expiresAt)>Date.now()))throw new Error('pilot_not_allowed');
  this.data.subscriptions[deviceId]={staffId,deviceId,expiresAt,subscription};this.save();return {ok:true};
 }
 async notify(call){
  if(call.direction!=='inbound'||call.state!=='ringing'||call.expiresAt<=Date.now())return;
  for(const entry of Object.values(this.data.subscriptions)){
   const key=call.id+':'+entry.deviceId;
   if(!incomingEligible(call,entry.staffId)||!this.receiving(entry.staffId)||this.delivered.has(key)||Date.parse(entry.expiresAt)<=Date.now())continue;
   if(!await this.authorize(entry)){delete this.data.subscriptions[entry.deviceId];this.save();continue;}
   if(!this.receiving(entry.staffId))continue;
   try{
    await this.send(entry.subscription,JSON.stringify({id:call.id,phone:call.phone,expiresAt:call.expiresAt}),{TTL:Math.max(1,Math.floor((call.expiresAt-Date.now())/1000)),urgency:'high',timeout:8000,vapidDetails:{subject:'https://ops.neontrip.de',...this.data.keys}});
    this.delivered.add(key);
   }catch(e){if([404,410].includes(e.statusCode)){delete this.data.subscriptions[entry.deviceId];this.save();}else throw e;}
  }
 }
}
