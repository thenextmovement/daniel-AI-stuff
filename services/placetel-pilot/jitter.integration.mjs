// Run only in a network-isolated Asterisk container. Synthetic RTP, no telephone calls.
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import {readFileSync} from 'node:fs';
import WebSocket from 'ws';
const buffer=readFileSync('/etc/asterisk/extensions.conf','utf8').match(/Set\(JITTERBUFFER\(adaptive\)=(\d+,\d+,\d+)\)/)?.[1];
assert.ok(buffer,'generated browser dialplan must configure the jitter buffer');
const base='http://127.0.0.1:8088/ari';
const headers={authorization:'Basic '+Buffer.from('ops-pilot:isolated-test').toString('base64')};
async function api(method,path,query={}) {const u=new URL(base+path);for(const [k,v] of Object.entries(query))u.searchParams.set(k,v);const r=await fetch(u,{method,headers});if(!r.ok)throw Error(`${method} ${path}: ${r.status} ${await r.text()}`);return r;}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const ws=new WebSocket(base.replace('http','ws')+'/events?app=jitter-test',{headers});
await new Promise((r,j)=>{ws.once('open',r);ws.once('error',j);});
async function run(buffered) {
 const id=buffered?'buffered':'unbuffered';
 let timer; const socket=dgram.createSocket('udp4');await new Promise(r=>socket.bind(0,'127.0.0.1',r));
 try {
 await api('POST','/channels/externalMedia',{channelId:id,app:'jitter-test',external_host:`127.0.0.1:${socket.address().port}`,format:'ulaw'});
 if(buffered)await api('POST',`/channels/${id}/variable`,{variable:'JITTERBUFFER(adaptive)',value:buffer});
 const port=Number((await(await api('GET',`/channels/${id}/variable`,{variable:'UNICASTRTP_LOCAL_PORT'})).json()).value);
 await api('POST',`/bridges/${id}`,{type:'mixing,proxy_media'});
 await api('POST',`/bridges/${id}/record`,{name:id,format:'wav',ifExists:'overwrite',beep:'false',terminateOn:'none'});
 await api('POST',`/bridges/${id}/addChannel`,{channel:id});
 await api('POST','/channels/externalMedia',{channelId:id+'-peer',app:'jitter-test',external_host:`127.0.0.1:${socket.address().port}`,format:'ulaw'});
 const peerPort=Number((await(await api('GET',`/channels/${id}-peer/variable`,{variable:'UNICASTRTP_LOCAL_PORT'})).json()).value);
 await api('POST',`/bridges/${id}/addChannel`,{channel:id+'-peer'});
 let peerSeq=0;timer=setInterval(()=>{const p=Buffer.alloc(172,0xff);p[0]=0x80;p[1]=0;p.writeUInt16BE(peerSeq,2);p.writeUInt32BE(peerSeq++*160,4);p.writeUInt32BE(2345,8);socket.send(p,peerPort,'127.0.0.1');},20);
 // 6 seconds of continuous synthetic audio. Every third 100 ms batch arrives
 // 60 ms late; RTP timestamps retain the correct 20 ms cadence, with no loss.
 const start=Date.now();
 for(let batch=0;batch<60;batch++) {
  await wait(Math.max(0,start+batch*100+(batch%3===1?60:0)-Date.now()));
  for(let n=0;n<5;n++) {const seq=batch*5+n;const p=Buffer.alloc(172,0x80);p[0]=0x80;p[1]=0;p.writeUInt16BE(seq,2);p.writeUInt32BE(seq*160,4);p.writeUInt32BE(1234,8);socket.send(p,port,'127.0.0.1');}
 }
 await wait(400);clearInterval(timer);await api('DELETE',`/channels/${id}-peer`);await api('DELETE',`/bridges/${id}`);await api('DELETE',`/channels/${id}`);await wait(250);
 const wav=Buffer.from(await(await api('GET',`/recordings/stored/${id}/file`)).arrayBuffer());
 let offset=12,data;while(offset+8<wav.length){const size=wav.readUInt32LE(offset+4);if(wav.toString('ascii',offset,offset+4)==='data'){data=wav.subarray(offset+8,offset+8+size);break;}offset+=8+size+(size%2);}
 assert.ok(data?.length>60000,'recording must contain the test audio');
 let silent=0,total=0;for(let i=16000;i<Math.min(data.length-8000,88000);i+=2){total++;if(Math.abs(data.readInt16LE(i))<100)silent++;}
 return {silentFraction:silent/total,samples:total};
 }finally{clearInterval(timer);socket.close();}
}
try {const before=await run(false),after=await run(true);console.log(JSON.stringify({before,after}));assert.ok(before.silentFraction>.1,'unbuffered test must reproduce dropouts');assert.ok(after.silentFraction<.05,'adaptive buffer must preserve continuous speech');assert.ok(after.silentFraction<before.silentFraction/3,'buffer must materially reduce gaps');}finally{ws.close();}
