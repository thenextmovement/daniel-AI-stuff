/* Only the explicit Accept notification action requests authenticated OPS acceptance. */
const dbReady=new Promise((resolve,reject)=>{const r=indexedDB.open('ops-incoming-notifications',1);r.onupgradeneeded=()=>r.result.createObjectStore('calls');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
async function record(id,value,onlyIfAbsent=false){const db=await dbReady;return new Promise((resolve,reject)=>{const tx=db.transaction('calls','readwrite');const store=tx.objectStore('calls');let changed=true;const get=store.get(id);get.onsuccess=()=>{if(onlyIfAbsent&&get.result){changed=false;return;}store.put(value,id);};tx.oncomplete=()=>resolve(changed);tx.onerror=()=>reject(tx.error);});}
async function status(id){const db=await dbReady;return new Promise(resolve=>{const r=db.transaction('calls').objectStore('calls').get(id);r.onsuccess=()=>resolve(r.result);r.onerror=()=>resolve(null);});}
async function show(call){
 if(!call||!(/^[a-f0-9-]{36}$/).test(call.id)||call.expiresAt<=Date.now())return;
 if(!await record(call.id,'shown',true))return;
 await self.registration.showNotification('Eingehender Anruf · NEONTRIP',{body:call.displayName?[call.displayName,call.phone].filter(Boolean).join(' · '):call.phone||'Unbekannte Rufnummer',actions:[{action:'accept',title:'Annehmen'},{action:'ignore',title:'Ignorieren'}],tag:'ops-call-'+call.id,silent:true,requireInteraction:true,data:{id:call.id,expiresAt:call.expiresAt}});
}
self.addEventListener('install',()=>self.skipWaiting());
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
self.addEventListener('push',event=>event.waitUntil((async()=>{
 let payload;try{payload=event.data.json();}catch{return;}
 // Recheck authentication and current ringing state: no stale notification after hangup or logout.
 const response=await fetch('/api/ops/voice-phone/pilot?incoming=1',{credentials:'include',cache:'no-store'});
 if(!response.ok)return;const data=await response.json();const call=data.incoming?.find(c=>c.id===payload.id);if(call)await show(call);
})()));
self.addEventListener('notificationclose',event=>event.waitUntil(record(event.notification.data.id,'dismissed')));
self.addEventListener('notificationclick',event=>{event.notification.close();event.waitUntil((async()=>{
 const {id,expiresAt}=event.notification.data||{};
 if(event.action==='ignore'){await record(id,'dismissed');return;}
 const tabs=await self.clients.matchAll({type:'window',includeUncontrolled:true});
 const candidates=tabs.filter(c=>new URL(c.url).pathname==='/ops/voice-copilot'&&!new URL(c.url).searchParams.has('incomingContext'));
 const tab=candidates.find(c=>c.focused)||candidates[0];
 // A closed OPS tab must be opened first; it never auto-answers on page load.
 if(!tab){await self.clients.openWindow('/ops/voice-copilot');return;}
 await tab.focus();
 tab.postMessage({type:event.action==='accept'&&expiresAt>Date.now()?'incoming-accept':'incoming-focus',id});
})());});
self.addEventListener('message',event=>event.waitUntil((async()=>{
 const {type,call,id}=event.data||{};
 if(type==='incoming-show'){await show(call);event.ports[0]?.postMessage({dismissed:await status(call.id)==='dismissed'});}
 if(type==='incoming-dismiss'){await record(id,'dismissed');for(const n of await self.registration.getNotifications({tag:'ops-call-'+id}))n.close();}
 if(type==='incoming-close'){for(const n of await self.registration.getNotifications({tag:'ops-call-'+id}))n.close();}
})()));
