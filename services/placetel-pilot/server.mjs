import {IncomingPush} from "./incoming-push.mjs";
import {recordingAudio,processRecordings} from "./recordings.mjs";
import http from "node:http";
import {readFileSync} from "node:fs";
import {timingSafeEqual} from "node:crypto";
import WebSocket from "ws";
import {PilotCalls} from "./calls.mjs";
import {PilotController} from "./controller.mjs";
const secret=JSON.parse(readFileSync(process.env.PILOT_SECRET_FILE||"/run/secrets/pilot.json","utf8"));
const ariBase=process.env.ARI_URL||"http://asterisk:8088/ari";
const calls=new PilotCalls(process.env.PILOT_JOURNAL||"/data/calls.json");
async function ari(method,path,query={}){
 const u=new URL(ariBase+path);for(const [k,v]of Object.entries(query))u.searchParams.set(k,String(v));
 const response=await fetch(u,{method,headers:{authorization:"Basic "+Buffer.from("ops-pilot:"+secret.ariPassword).toString("base64")},signal:AbortSignal.timeout(50000)});
 if(!response.ok)throw Object.assign(new Error("ari_request_failed"),{status:response.status});
 return response.status===204?null:response.json();
}
const controller=new PilotController(calls,ari);
const incomingPush=new IncomingPush("/data/incoming-push.json",async entry=>{
 const response=await fetch("https://ops.neontrip.de/api/internal/voice-pilot-events",{method:"POST",headers:{authorization:"Bearer "+secret.apiToken,"content-type":"application/json"},body:JSON.stringify({kind:"push_authorize",staffId:entry.staffId,deviceId:entry.deviceId}),signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new Error("push_identity_unconfirmed");return (await response.json()).allowed===true;
});
let connecting=false;
function connect(){
 if(connecting)return;connecting=true;
 const url=new URL(ariBase.replace(/^http/,"ws")+"/events");url.searchParams.set("app","ops-pilot");url.searchParams.set("subscribeAll","true");
 const ws=new WebSocket(url,{headers:{authorization:"Basic "+Buffer.from("ops-pilot:"+secret.ariPassword).toString("base64")}});
 ws.on("open",async()=>{
  // Never resume a dial after restart or event loss. Close any surviving pilot legs first.
  for(const r of calls.list().filter(r=>r.state!=="ended"))await controller.stop(r.id).catch(()=>{});
  controller.ready=ws.readyState===WebSocket.OPEN;
 });
 ws.on("message",raw=>{try{void controller.event(JSON.parse(String(raw))).catch(()=>console.error("pilot_event_failed"));}catch{console.error("pilot_event_invalid");}});
 ws.on("error",()=>{});
 ws.on("close",()=>{controller.ready=false;connecting=false;setTimeout(connect,3000);});
}
function auth(req){const got=Buffer.from(req.headers.authorization||"");const expected=Buffer.from("Bearer "+secret.apiToken);return got.length===expected.length&&timingSafeEqual(got,expected);}
const server=http.createServer(async(req,res)=>{
 res.setHeader("content-type","application/json");res.setHeader("cache-control","no-store");
 const reply=(status,body)=>{res.writeHead(status);res.end(JSON.stringify(body));};
 if(req.url==="/health")return reply(controller.ready?200:503,{ready:controller.ready});
 if(!auth(req))return reply(401,{error:"unauthorized"});
 try{
  if(req.method==="GET"&&req.url==="/config")return reply(200,{ready:controller.ready,sipUsername:"ops-pilot",sipPassword:secret.sipPassword,incomingPublicKey:incomingPush.publicKey()});
  if(req.method==="GET"&&req.url==="/calls")return reply(200,{calls:calls.list()});
  if(req.method==="POST"&&req.url==="/calls"){
   if(!controller.ready)return reply(503,{error:"phone_unavailable"});
   let body="";for await(const chunk of req){body+=chunk;if(body.length>8000)throw new Error("payload_too_large");}
   return reply(200,{call:calls.reserve(JSON.parse(body))});
  }
  if(req.method==="GET"&&new URL(req.url,"http://localhost").pathname==="/incoming/preference")return reply(200,{receiving:incomingPush.receiving(new URL(req.url,"http://localhost").searchParams.get("staffId")||undefined)});
  if(req.method==="POST"&&req.url==="/incoming/preference"){
   let body="";for await(const chunk of req){body+=chunk;if(body.length>8000)throw new Error("payload_too_large");}
   const input=JSON.parse(body);return reply(200,incomingPush.setReceiving(input.staffId,input.receiving));
  }
  if(req.method==="POST"&&req.url==="/incoming/subscription"){
   let body="";for await(const chunk of req){body+=chunk;if(body.length>8000)throw new Error("payload_too_large");}
   return reply(200,incomingPush.subscribe(JSON.parse(body)));
  }
  const incoming=req.url?.match(/^\/calls\/([a-f0-9-]{36})\/(accept|associate)$/);
  if(incoming&&req.method==="POST"){
   if(!controller.ready)throw new Error("phone_unavailable");
   let body="";for await(const chunk of req){body+=chunk;if(body.length>8000)throw new Error("payload_too_large");}
   const input=JSON.parse(body);
   if(incoming[2]==="accept"&&!incomingPush.receiving(input.staffId))throw new Error("incoming_disabled");
   return reply(200,{call:incoming[2]==="accept"?calls.acceptIncoming(incoming[1],input.staffId,input.deviceId):calls.associateIncoming(incoming[1],input.staffId,input.deviceId,input.customerId)});
  }
  const audio=req.url?.match(/^\/calls\/([a-f0-9-]{36})\/audio(?:\/(operator|customer))?$/);
  if(audio&&req.method==="GET") {
   const call=calls.get(audio[1]);
   if(call.state!=="ended"||!["ready","processing","complete"].includes(call.recordingStatus))return reply(409,{error:"recording_not_ready"});
   if(audio[2]&&call.recordingChannels?.[audio[2]]?.status!=="ready")return reply(409,{error:"recording_role_not_ready"});
   const body=await recordingAudio(call.id,name=>fetch(ariBase+"/recordings/stored/"+name+"/file",{headers:{authorization:"Basic "+Buffer.from("ops-pilot:"+secret.ariPassword).toString("base64")},signal:AbortSignal.timeout(60000)}),"/data/audio",audio[2]||null);
   res.setHeader("content-type","audio/mpeg");res.setHeader("content-length",body.length);res.end(body);return;
  }
  const match=req.url?.match(/^\/calls\/([a-f0-9-]{36})(\/stop)?$/);
  if(match){if(match[2]&&req.method==="POST"){
    try{calls.get(match[1]);}catch{
     let body="";for await(const chunk of req){body+=chunk;if(body.length>8000)throw new Error("payload_too_large");}
     const reservation=JSON.parse(body);if(reservation.id!==match[1])throw new Error("call_binding_conflict");calls.reserve(reservation);
    }
    return reply(200,{call:await controller.stop(match[1])});
   }if(!match[2]&&req.method==="GET")return reply(200,{call:calls.get(match[1])});}
  reply(404,{error:"not_found"});
 }catch(e){reply(409,{error:["call_missing","call_binding_conflict","call_already_active","pilot_not_allowed"].includes(e.message)?e.message:"pilot_operation_unconfirmed"});}
});
// Only the SIP WebSocket is public. ARI and call control require the private server token.
server.on("upgrade",(req,socket,head)=>{
 if(req.url!=="/ops-pilot/ws"||req.headers.origin!=="https://ops.neontrip.de"||req.headers["sec-websocket-protocol"]!=="sip"||!controller.ready){socket.destroy();return;}
 const base=new URL(ariBase);const upstream=http.request({hostname:base.hostname,port:base.port,path:"/ws",headers:{...req.headers,host:base.host},method:"GET"});
 upstream.on("upgrade",(response,remote,remoteHead)=>{
  upstream.setTimeout(0);
  socket.write("HTTP/1.1 101 Switching Protocols\r\n"+Object.entries(response.headers).map(([k,v])=>k+": "+v).join("\r\n")+"\r\n\r\n");
  if(head.length)remote.write(head);if(remoteHead.length)socket.write(remoteHead);remote.pipe(socket);socket.pipe(remote);
  socket.on("error",()=>remote.destroy());remote.on("error",()=>socket.destroy());socket.on("close",()=>remote.destroy());remote.on("close",()=>socket.destroy());
 });upstream.on("response",response=>{response.resume();socket.destroy();});upstream.setTimeout(10000,()=>upstream.destroy());upstream.on("error",()=>socket.destroy());upstream.end();
});
let ticking=false;setInterval(async()=>{if(ticking)return;ticking=true;try{await controller.reconcile();}catch{console.error("pilot_reconciliation_unconfirmed");}finally{ticking=false;}},2000);
server.listen(Number(process.env.PORT||8766),"0.0.0.0");connect();

// Retry durable snapshots independently of the browser. A failed acknowledgement never drops data.
const synced=new Map();let syncing=false;
setInterval(async()=>{if(syncing)return;syncing=true;try{
 for(const row of calls.list().filter(r=>r.deviceId)){
  if(synced.get(row.id)===row.revision)continue;
  try{const response=await fetch("https://ops.neontrip.de/api/internal/voice-pilot-events",{method:"POST",headers:{authorization:"Bearer "+secret.apiToken,"content-type":"application/json"},body:JSON.stringify(row),signal:AbortSignal.timeout(8000)});if(!response.ok)throw new Error();synced.set(row.id,row.revision);}catch{console.error("pilot_tracking_sync_unconfirmed",row.id);}
 }
}finally{syncing=false;}},5000);

const faultSince=new Map(),noticeAt=new Map();let alerting=false;
setInterval(async()=>{
 if(alerting)return;alerting=true;
 try{
  const faults=new Set();
  if(!controller.ready)faults.add("phone_unavailable");
  if(calls.list().some(r=>r.state==="stopping"&&Date.now()-r.cancelRequestedAt>=30000))faults.add("hangup_unconfirmed");
  if(calls.list().some(r=>r.deviceId&&synced.get(r.id)!==r.revision&&Date.now()-r.createdAt>=30000))faults.add("tracking_unconfirmed");
  if(calls.list().some(r=>r.recordingStatus==="failed"||(r.state==="ended"&&["ready","processing"].includes(r.recordingStatus)&&Date.now()-r.endedAt>600000)))faults.add("recording_unconfirmed");
  for(const code of ["phone_unavailable","hangup_unconfirmed","tracking_unconfirmed","recording_unconfirmed"]){
   if(!faults.has(code)){faultSince.delete(code);continue;}
   if(!faultSince.has(code))faultSince.set(code,Date.now());
   if(Date.now()-faultSince.get(code)<30000||Date.now()-(noticeAt.get(code)||0)<3600000)continue;
   try{
    const response=await fetch("https://ops.neontrip.de/api/internal/voice-pilot-events",{method:"POST",headers:{authorization:"Bearer "+secret.apiToken,"content-type":"application/json"},body:JSON.stringify({kind:"alert",code}),signal:AbortSignal.timeout(20000)});
    if(!response.ok)throw new Error();noticeAt.set(code,Date.now());
   }catch{console.error("pilot_operator_alert_unconfirmed",code);}
  }
 }finally{alerting=false;}
},10000);


let processingRecording=false;
setInterval(async()=>{
 if(processingRecording)return;processingRecording=true;
 try{await processRecordings(calls,ari,async id=>{
  const response=await fetch("https://ops.neontrip.de/api/internal/voice-pilot-recording",{method:"POST",headers:{authorization:"Bearer "+secret.apiToken,"content-type":"application/json"},body:JSON.stringify({id}),signal:AbortSignal.timeout(600000)});
  if(!response.ok)throw new Error("transcription_unconfirmed");return response.json();
 });}catch{console.error("pilot_recording_worker_unconfirmed");}finally{processingRecording=false;}
},20000);

// Read-only media diagnostics are independent of dialing, recording and hangup.
let samplingQuality=false;
setInterval(async()=>{
 if(samplingQuality)return;samplingQuality=true;
 try{
  await Promise.all(calls.list().filter(r=>r.state==="connected").flatMap(r=>[["operator",r.agentChannel],["customer",r.customerChannel]].map(async([role,channel])=>{
   try{const stats=await ari("GET","/channels/"+encodeURIComponent(channel)+"/rtp_statistics");calls.quality(r.id,role,stats);}catch{/* Missing samples are not a healthy measurement. */}
  })));
 }finally{samplingQuality=false;}
},5000);

let pushing=false;setInterval(async()=>{if(pushing)return;pushing=true;try{for(const r of calls.list())await incomingPush.notify(r);}catch{console.error("incoming_notification_unconfirmed");}finally{pushing=false;}},2000);
