import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
function harness(rows=new Map()){
 const handlers={},shown=[],requests=[],focused=[];
 const db={createObjectStore(){},transaction(){const tx={objectStore(){return {get(id){const r={};queueMicrotask(()=>{r.result=rows.get(id);r.onsuccess?.();queueMicrotask(()=>tx.oncomplete?.());});return r;},put(value,id){rows.set(id,value);}};}};return tx;}};
 const indexedDB={open(){const r={};queueMicrotask(()=>{r.result=db;r.onupgradeneeded?.();r.onsuccess?.();});return r;}};
 const self={registration:{showNotification:async(title,options)=>shown.push({title,...options}),getNotifications:async()=>[]},addEventListener:(type,fn)=>handlers[type]=fn,skipWaiting(){},clients:{claim(){},matchAll:async()=>[{url:'https://ops.neontrip.de/ops/voice-copilot',focus:async()=>focused.push(true),postMessage(){}}],openWindow:async()=>{}}};
 let incoming=[];
 vm.runInNewContext(readFileSync(new URL('../../public/ops-incoming-sw.js',import.meta.url),'utf8'),{indexedDB,self,URL,Date,fetch:async(url,options)=>{requests.push({url,options});return {ok:true,json:async()=>({incoming})};}});
 return {rows,shown,requests,focused,setIncoming:v=>incoming=v,async event(type,data){let promise;handlers[type]({...data,waitUntil:p=>promise=p});await promise;}};
}
const first={id:'11111111-1111-4111-8111-111111111111',phone:'+4915904209999',expiresAt:Date.now()+60000};
test('X suppresses this call across reloads, next ID shows silently; click focuses but never answers',async()=>{
 const h=harness();await h.event('message',{data:{type:'incoming-show',call:first},ports:[]});assert.equal(h.shown.length,1);assert.equal(h.shown[0].silent,true);
 await h.event('notificationclose',{notification:{data:{id:first.id}}});
 const restarted=harness(h.rows);await restarted.event('message',{data:{type:'incoming-show',call:first},ports:[]});assert.equal(restarted.shown.length,0);
 await h.event('message',{data:{type:'incoming-show',call:{...first,id:'22222222-2222-4222-8222-222222222222'}},ports:[]});assert.equal(h.shown.length,2);
 await h.event('notificationclick',{notification:{data:{id:first.id},close(){}}});assert.equal(h.focused.length,1);assert.equal(h.requests.length,0);
});
test('push rechecks ringing state and does not display ended calls',async()=>{
 const h=harness();await h.event('push',{data:{json:()=>first}});assert.equal(h.shown.length,0);
 h.setIncoming([first]);await h.event('push',{data:{json:()=>first}});assert.equal(h.shown.length,1);
 assert.ok(h.requests.every(r=>!r.options.method||r.options.method==='GET'));
});
