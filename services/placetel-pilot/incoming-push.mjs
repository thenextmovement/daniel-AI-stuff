import webpush from 'web-push';
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs';
import {dirname} from 'node:path';
export const INBOUND_STAFF='0f828912-0611-4c89-a8d5-89ff52a6c202';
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
 receiving(){return this.data.receiving!==false;}
 setReceiving(staffId,enabled){if(staffId!==INBOUND_STAFF||typeof enabled!=="boolean")throw new Error("pilot_not_allowed");this.data.receiving=enabled;this.save();return {receiving:enabled};}
 publicKey(){return this.data.keys.publicKey;}
 subscribe({staffId,deviceId,expiresAt,subscription}){
  if(staffId!==INBOUND_STAFF||!(/^[a-f0-9-]{36}$/).test(deviceId)||!validSubscription(subscription)||!(Date.parse(expiresAt)>Date.now()))throw new Error('pilot_not_allowed');
  this.data.subscriptions[deviceId]={staffId,deviceId,expiresAt,subscription};this.save();return {ok:true};
 }
 async notify(call){
  if(!this.receiving()||call.direction!=='inbound'||call.state!=='ringing'||call.expiresAt<=Date.now())return;
  for(const entry of Object.values(this.data.subscriptions)){
   const key=call.id+':'+entry.deviceId;
   if(this.delivered.has(key)||Date.parse(entry.expiresAt)<=Date.now())continue;
   if(!await this.authorize(entry)){delete this.data.subscriptions[entry.deviceId];this.save();continue;}
   if(!this.receiving())return;
   try{
    await this.send(entry.subscription,JSON.stringify({id:call.id,phone:call.phone,expiresAt:call.expiresAt}),{TTL:Math.max(1,Math.floor((call.expiresAt-Date.now())/1000)),urgency:'high',timeout:8000,vapidDetails:{subject:'https://ops.neontrip.de',...this.data.keys}});
    this.delivered.add(key);
   }catch(e){if([404,410].includes(e.statusCode)){delete this.data.subscriptions[entry.deviceId];this.save();}else throw e;}
  }
 }
}
