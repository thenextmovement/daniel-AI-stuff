"use client";
import {useEffect,useRef,useState} from "react";
import {createPortal} from "react-dom";
import {PilotIncoming,IncomingCustomer} from "./pilot-incoming";
import type {DesktopIncomingCall} from "./desktop-bridge";
import {RingbackTone} from "./ringback-tone";
import type {SimpleUser} from "sip.js/lib/platform/web";
import type {PilotCall} from "@/lib/ops/voice-pilot";
import {liveTalkSeconds} from "@/lib/ops/voice-commission";
import styles from "./phone-central.module.css";
type Config={incomingEnabled?:boolean;incomingPublicKey?:string;enabled:boolean;ready:boolean;sipUsername:string;sipPassword:string;active:PilotCall|null};
const path="/api/ops/voice-phone/pilot";
async function request<T>(url:string,body?:unknown):Promise<T>{const response=await fetch(url,{method:body?"POST":"GET",credentials:"same-origin",headers:{"content-type":"application/json"},body:body?JSON.stringify(body):undefined,cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Telefonstatus nicht bestätigt.");return data;}
export function PilotPhone(props:{freeDial?:boolean;portalTarget?:HTMLElement|null;staffId:string|undefined;customerId:string|undefined;requestId:string;phone:string|null;disabled:boolean;onEnabled:(enabled:boolean)=>void;onBusy:(busy:boolean)=>void;onEnded?:()=>void;onStarted?:(customerId:string,requestId:string,startedAt:string)=>void;onIncomingFocus?:(call:DesktopIncomingCall)=>void}){
 const [config,setConfig]=useState<Config|null>(null);const [call,setCall]=useState<PilotCall|null>(null);const [error,setError]=useState("");const [starting,setStarting]=useState(false);
 const ringback=useRef<RingbackTone|null>(null);
 const audio=useRef<HTMLAudioElement>(null);const sip=useRef<SimpleUser|null>(null);const activeId=useRef<string|null>(null);const lock=useRef(false);const stopped=useRef(false);
 const allowed=Boolean(props.staffId);
 const eligible=Boolean(props.phone&&/^\+[1-9][0-9]{7,14}$/.test(props.phone)&&(props.freeDial||(props.customerId&&props.requestId)));
 const active=!!call&&call.state!=="ended";
 const [now,setNow]=useState(Date.now);
 useEffect(()=>{if(!active||!call?.answeredAt)return;setNow(Date.now());const tick=setInterval(()=>setNow(Date.now()),1000);return()=>clearInterval(tick);},[active,call?.answeredAt]);
 const seconds=liveTalkSeconds(call,now);const duration=Math.floor(seconds/60).toString().padStart(2,"0")+":"+(seconds%60).toString().padStart(2,"0");
 const reported=useRef<string|null>(null);
 const endedCallback=useRef(props.onEnded);endedCallback.current=props.onEnded;
 useEffect(()=>{if(call?.state!=="ended"||reported.current===call.id)return;reported.current=call.id;endedCallback.current?.();const timer=setTimeout(()=>endedCallback.current?.(),6500);return()=>clearTimeout(timer);},[call?.state,call?.id]);
 useEffect(()=>{let live=true;if(allowed){props.onEnabled(true);void request<Config>(path).then(c=>{if(!live)return;setConfig(c);props.onEnabled(c.enabled);if(c.active){setCall(c.active);activeId.current=c.active.id;}}).catch(()=>{if(live){props.onEnabled(true);setConfig({enabled:true,ready:false,sipUsername:"",sipPassword:"",active:null});setError("Telefonie derzeit nicht bereit. Bitte prüfe dein persönliches Telefonkonto und lade die Seite erneut.");}});}else{setConfig(null);props.onEnabled(false);}return()=>{live=false;};},[allowed,props.staffId,props.onEnabled]);
 useEffect(()=>{props.onBusy(active||starting);},[active,starting,props.onBusy]);
 useEffect(()=>{
  if(!call||call.state==="ended")return;
  let live=true,running=false;
  const poll=async()=>{if(running)return;running=true;try{const data=await request<{call:PilotCall}>(path+"?id="+call.id);if(live){setCall(data.call);if(data.call.state==="connected"||data.call.state==="ended"||data.call.state==="stopping")ringback.current?.stop();if(data.call.state==="ended"){activeId.current=null;await sip.current?.disconnect();sip.current=null;}}}catch{if(live)setError("Status derzeit nicht bestätigt. Nicht erneut wählen; Auflegen bleibt verfügbar.");}finally{running=false;}};
  const timer=setInterval(()=>void poll(),1500);return()=>{live=false;clearInterval(timer);};
 },[call?.id,call?.state]);
 useEffect(()=>()=>{ringback.current?.dispose();if(activeId.current)void fetch(path,{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify({action:"stop",id:activeId.current})});void sip.current?.hangup().catch(()=>{});void sip.current?.disconnect();},[]);
 async function stop(){ringback.current?.stop();stopped.current=true;setError("");const id=activeId.current;if(!id)return;
  // BYE/CANCEL and server cleanup run independently. Neither is treated as confirmation.
  void sip.current?.hangup().catch(()=>{});
  try{const result=await request<{call:PilotCall}>(path,{action:"stop",id});setCall(result.call);if(result.call.state==="ended"){activeId.current=null;const user=sip.current;sip.current=null;await user?.disconnect();}}catch{setError("Auflegen noch nicht bestätigt. Bitte erneut auf Auflegen drücken.");}
 }
 async function accept(id:string){
  if(lock.current||active||!config?.ready||!audio.current)throw new Error("Telefon ist noch nicht bereit.");
  lock.current=true;stopped.current=false;setStarting(true);setError("");
  try{
   const media=await navigator.mediaDevices.getUserMedia({audio:true});media.getTracks().forEach(t=>t.stop());
   if(stopped.current)throw new Error("Annahme abgebrochen.");
   const {SimpleUser}=await import("sip.js/lib/platform/web");
   const user=new SimpleUser("wss://ops.neontrip.de/ops-pilot/ws",{aor:"sip:ops-pilot@ops.neontrip.de",reconnectionAttempts:0,media:{constraints:{audio:true,video:false},remote:{audio:audio.current}},userAgentOptions:{authorizationUsername:config.sipUsername,authorizationPassword:config.sipPassword,logLevel:"error",logConfiguration:false},delegate:{onServerDisconnect:()=>{if(activeId.current)void stop();}}});
   sip.current=user;await user.connect();if(stopped.current){await user.disconnect();throw new Error("Annahme abgebrochen.");}
   const result=await request<{call:PilotCall}>(path,{action:"accept",id});
   activeId.current=id;setCall(result.call);
   if(stopped.current){await stop();throw new Error("Annahme abgebrochen.");}
   if(result.call.state!=="reserved")throw new Error("Anruf kann nicht mehr angenommen werden.");
   await user.call("sip:"+id+"@ops.neontrip.de");
  }catch(e){setError(e instanceof Error?e.message:"Annahme nicht bestätigt.");if(activeId.current)await stop();else{await sip.current?.disconnect();sip.current=null;}throw e;}
  finally{lock.current=false;setStarting(false);}
 }
 async function start(){
  if(lock.current||active||!config?.ready||!audio.current||!eligible)return;
  lock.current=true;stopped.current=false;setStarting(true);setError("");const id=crypto.randomUUID();
  try{
   ringback.current??=new RingbackTone();
   await ringback.current.prepare().catch(()=>setError("Der Freiton ist im Browser blockiert. Bitte die Audioausgabe prüfen."));
   // Ask for microphone access before reserving or sending any call.
   const media=await navigator.mediaDevices.getUserMedia({audio:true});media.getTracks().forEach(t=>t.stop());
   if(stopped.current)return;
   const {SimpleUser}=await import("sip.js/lib/platform/web");
   const user=new SimpleUser("wss://ops.neontrip.de/ops-pilot/ws",{aor:"sip:ops-pilot@ops.neontrip.de",reconnectionAttempts:0,media:{constraints:{audio:true,video:false},remote:{audio:audio.current}},userAgentOptions:{authorizationUsername:config.sipUsername,authorizationPassword:config.sipPassword,logLevel:"error",logConfiguration:false},delegate:{onCallAnswered:()=>ringback.current?.stop(),onCallHangup:()=>ringback.current?.stop(),onServerDisconnect:()=>{ringback.current?.stop();if(activeId.current)void stop();}}});
   sip.current=user;await user.connect();if(stopped.current){await user.disconnect();return;}
   activeId.current=id;
   setCall({id,staffId:props.staffId!,deviceId:"",customerId:props.customerId||null,requestId:props.freeDial?null:props.requestId,phone:props.phone!,stage:props.freeDial?"free":"request",state:"reserved",createdAt:Date.now(),answeredAt:null,endedAt:null,talkSeconds:0,durationConfirmed:false,revision:0});
   const result=await request<{call:PilotCall}>(path,{action:"start",id,...(props.freeDial?{mode:"free"}:{}),customerId:props.customerId||null,requestId:props.freeDial?null:props.requestId,phone:props.phone});setCall(result.call);if(result.call.customerId&&result.call.requestId)props.onStarted?.(result.call.customerId,result.call.requestId,new Date(result.call.createdAt).toISOString());
   if(stopped.current){await stop();return;}
   if(result.call.state!=="reserved")throw new Error("Der Anruf wurde bereits verarbeitet. Kein erneutes Wählen.");
   await user.call("sip:"+id+"@ops.neontrip.de",{}, {requestDelegate:{
    onProgress:response=>{if(stopped.current||activeId.current!==id)return;if(response.message.statusCode===180)ringback.current?.start();else if(response.message.statusCode===183&&response.message.body)ringback.current?.stop();},
    onReject:()=>ringback.current?.stop(),
   }});
  }catch(e){ringback.current?.stop();setError(e instanceof Error?e.message:"Anruf nicht bestätigt.");if(activeId.current){await stop();}else{await sip.current?.disconnect();sip.current=null;}}
  finally{lock.current=false;setStarting(false);}
 }
 if(!allowed||!config?.enabled)return null;
 const showControls=props.freeDial||props.customerId||active||starting;
 const controls=<div aria-label="OPS Telefon" style={props.freeDial?{display:"grid",gap:8}:undefined}><audio ref={audio} autoPlay/>
  {showControls&&<>
  {active||starting?<button type="button" className={styles.button} style={{background:"#b42318",color:"white"}} onClick={()=>void stop()}>Auflegen{call?.state==="stopping"?" · Bestätigung ausstehend":""}</button>:<button type="button" className={styles.button+" "+styles.primary} disabled={props.disabled||!config.ready||!eligible} onClick={()=>void start()}>In OPS anrufen</button>}
  {!eligible&&!active&&!starting&&<small role="status">{!props.phone?(props.freeDial?"Bitte eine vollständige Telefonnummer eingeben.":"Rufnummer fehlt oder ist nicht wählbar. Bitte über den Stift prüfen."):"Zum Anrufen bitte einen Vorgang auswählen."}</small>}
  {(starting||call||active)&&<small role="status">{starting?"Verbindung wird vorbereitet …":call?.state==="connected"?("Gespräch verbunden · "+duration):call?.state==="ended"?`Gespräch beendet · ${call.talkSeconds} Sekunden${call.durationConfirmed?" bestätigt":" · Dauer noch nicht bestätigt"}`:active?"Anruf wird aufgebaut …":""}</small>}
  {call?.answeredAt&&active&&<strong role="timer" aria-label="Gesprächsdauer" style={{display:"block",fontVariantNumeric:"tabular-nums",fontSize:"1.5rem"}}>{duration}</strong>}
  {call?.direction==="inbound"&&active&&<IncomingCustomer callId={call.id} customerId={call.customerId} onChange={setCall}/>}
  </>}
  {config.incomingEnabled&&config.incomingPublicKey&&<PilotIncoming staffId={props.staffId} publicKey={config.incomingPublicKey} busy={active||starting} onAccept={accept} onFocus={props.onIncomingFocus}/>}
  {error&&<p role="alert">{error}</p>}
 </div>;
 return props.portalTarget?createPortal(controls,props.portalTarget):controls;
}
