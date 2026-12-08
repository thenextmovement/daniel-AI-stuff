// Run only in the network-isolated Asterisk test container with synthetic credentials.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import WebSocket from "ws";
assert.match(execFileSync("asterisk", ["-rx", "module show like chan_sip.so"], {encoding:"utf8"}), /0 modules loaded/, "legacy chan_sip must not own browser WebSockets");
assert.match(execFileSync("asterisk", ["-rx", "module show like res_pjsip_transport_websocket.so"], {encoding:"utf8"}), /1 modules loaded/, "PJSIP must own browser WebSockets");
const base="http://127.0.0.1:8088/ari";
const headers={authorization:"Basic "+Buffer.from("ops-pilot:isolated-test").toString("base64")};
async function api(method,path,query={}){const u=new URL(base+path);Object.entries(query).forEach(([k,v])=>u.searchParams.set(k,v));return fetch(u,{method,headers});}
const events=[];
const ws=new WebSocket(base.replace("http","ws")+"/events?app=pilot-integration&subscribeAll=true",{headers});
await new Promise((resolve,reject)=>{ws.once("open",resolve);ws.once("error",reject);});ws.on("message",raw=>events.push(JSON.parse(String(raw))));
async function until(predicate){const deadline=Date.now()+5000;while(!predicate()){assert.ok(Date.now()<deadline,"event timeout");await new Promise(r=>setTimeout(r,50));}}
try{
 await api("DELETE","/channels/pilot-integration");
 await api("DELETE","/bridges/recording-test");
 // No SIP/provider network is present. Local channel is a synthetic answering peer.
 const create=await api("POST","/channels/create",{channelId:"pilot-integration",endpoint:"Local/echo@pilot-test",app:"pilot-integration",formats:"ulaw"});
 assert.equal(create.status,200);await until(()=>events.some(e=>e.type==="StasisStart"));
 assert.equal(events.find(e=>e.type==="StasisStart").channel.state,"Down");
 assert.equal((await api("POST","/channels/pilot-integration/dial",{timeout:"3"})).status,204);
 await until(()=>events.some(e=>e.type==="ChannelStateChange"&&e.channel.id==="pilot-integration"&&e.channel.state==="Up"));
 assert.equal((await api("POST","/bridges/recording-test",{type:"mixing,proxy_media"})).status,200);
 assert.equal((await api("POST","/bridges/recording-test/record",{name:"recording-test",format:"wav",ifExists:"overwrite",beep:"false",terminateOn:"none"})).status,201);
 const snoop=await api("POST","/channels/pilot-integration/snoop/role-integration",{spy:"in",whisper:"none",app:"pilot-integration"});
 assert.equal(snoop.status,200);
 assert.equal((await api("POST","/channels/role-integration/record",{name:"role-integration",format:"wav",ifExists:"overwrite",beep:"false",terminateOn:"none"})).status,201);
 assert.equal((await api("POST","/bridges/recording-test/addChannel",{channel:"pilot-integration"})).status,204);
 await new Promise(r=>setTimeout(r,1500));
 assert.equal((await api("DELETE","/channels/pilot-integration")).status,204);
 assert.equal((await api("DELETE","/bridges/recording-test")).status,204);
 await until(()=>events.some(e=>e.type==="RecordingFinished"&&e.recording.name==="recording-test"));
 await api("DELETE","/channels/role-integration");
 await until(()=>events.some(e=>e.type==="RecordingFinished"&&e.recording.name==="role-integration"));
 const roleAudio=await api("GET","/recordings/stored/role-integration/file");
 assert.equal(roleAudio.status,200);assert.ok((await roleAudio.arrayBuffer()).byteLength>1000,"incoming channel recording must retain media while the source is bridged");
 const audio=await api("GET","/recordings/stored/recording-test/file");
 assert.equal(audio.status,200);assert.ok((await audio.arrayBuffer()).byteLength>1000,"bridge audio must contain media");
 await until(()=>events.some(e=>e.type==="ChannelDestroyed"&&e.channel.id==="pilot-integration"));
 assert.equal((await api("GET","/channels/pilot-integration")).status,404);
 assert.ok(events.find(e=>e.type==="ChannelDestroyed"&&e.channel.id==="pilot-integration").timestamp);
 console.log("PASS: real Asterisk allocate, dial, answer, hangup, destroyed timestamp 404 confirmation and recorded bridge media");
}finally{await api("DELETE","/channels/pilot-integration");await api("DELETE","/bridges/recording-test");ws.close();}
