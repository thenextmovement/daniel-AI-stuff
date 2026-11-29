"use client";
import {useEffect,useRef,useState} from "react";
import type {SimpleUser} from "sip.js/lib/platform/web";
import type {PilotCall} from "@/lib/ops/voice-pilot";
import styles from "./phone-central.module.css";
type Config={enabled:boolean;ready:boolean;sipUsername:string;sipPassword:string;active:PilotCall|null};
const path="/api/ops/voice-phone/pilot";
async function request<T>(url:string,body?:unknown):Promise<T>{const response=await fetch(url,{method:body?"POST":"GET",credentials:"same-origin",headers:{"content-type":"application/json"},body:body?JSON.stringify(body):undefined,cache:"no-store"});const data=await response.json();if(!response.ok)throw new Error(data.error||"Telefonstatus nicht bestätigt.");return data;}
export function PilotPhone(props:{staffId:string|undefined;customerId:string|undefined;requestId:string;phone:string|null;disabled:boolean;onEnabled:(enabled:boolean)=>void;onBusy:(busy:boolean)=>void}){
 const [config,setConfig]=useState<Config|null>(null);const [call,setCall]=useState<PilotCall|null>(null);const [error,setError]=useState("");const [starting,setStarting]=useState(false);
 const audio=useRef<HTMLAudioElement>(null);const sip=useRef<SimpleUser|null>(null);const activeId=useRef<string|null>(null);const lock=useRef(false);const stopped=useRef(false);
 const allowed=props.staffId==="c618927b-6b4e-425d-917a-be72e7b905bf";
 const eligible=props.phone?.replace(/[\s()-]/g,"")==="+4915904209999";
 const active=!!call&&call.state!=="ended";
 useEffect(()=>{let live=true;if(allowed)void request<Config>(path).then(c=>{if(!live)return;setConfig(c);props.onEnabled(c.enabled);if(c.active){setCall(c.active);activeId.current=c.active.id;}}).catch(()=>{});else{setConfig(null);props.onEnabled(false);}return()=>{live=false;};},[allowed,props.onEnabled]);
 useEffect(()=>{props.onBusy(active||starting);},[active,starting,props.onBusy]);
 useEffect(()=>{
  if(!call||call.state==="ended")return;
  let live=true,running=false;
  const poll=async()=>{if(running)return;running=true;try{const data=await request<{call:PilotCall}>(path+"?id="+call.id);if(live){setCall(data.call);if(data.call.state==="ended"){activeId.current=null;await sip.current?.disconnect();sip.current=null;}}}catch{if(live)setError("Status derzeit nicht bestätigt. Nicht erneut wählen; Auflegen bleibt verfügbar.");}finally{running=false;}};
  const timer=setInterval(()=>void poll(),1500);return()=>{live=false;clearInterval(timer);};
 },[call?.id,call?.state]);
 useEffect(()=>()=>{if(activeId.current)void fetch(path,{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify({action:"stop",id:activeId.current})});void sip.current?.hangup().catch(()=>{});void sip.current?.disconnect();},[]);
 async function stop(){stopped.current=true;setError("");const id=activeId.current;if(!id)return;
  // BYE/CANCEL and server cleanup run independently. Neither is treated as confirmation.
  void sip.current?.hangup().catch(()=>{});
  try{const result=await request<{call:PilotCall}>(path,{action:"stop",id});setCall(result.call);if(result.call.state==="ended"){activeId.current=null;const user=sip.current;sip.current=null;await user?.disconnect();}}catch{setError("Auflegen noch nicht bestätigt. Bitte erneut auf Auflegen drücken.");}
 }
 async function start(){
  if(lock.current||active||!config?.ready||!audio.current||!eligible||!props.customerId)return;
  lock.current=true;stopped.current=false;setStarting(true);setError("");const id=crypto.randomUUID();
  try{
   // Ask for microphone access before reserving or sending any call.
   const media=await navigator.mediaDevices.getUserMedia({audio:true});media.getTracks().forEach(t=>t.stop());
   if(stopped.current)return;
   const {SimpleUser}=await import("sip.js/lib/platform/web");
   const user=new SimpleUser("wss://ops.neontrip.de/ops-pilot/ws",{aor:"sip:ops-pilot@ops.neontrip.de",reconnectionAttempts:0,media:{constraints:{audio:true,video:false},remote:{audio:audio.current}},userAgentOptions:{authorizationUsername:config.sipUsername,authorizationPassword:config.sipPassword,logLevel:"error",logConfiguration:false},delegate:{onServerDisconnect:()=>{if(activeId.current)void stop();}}});
   sip.current=user;await user.connect();if(stopped.current){await user.disconnect();return;}
   activeId.current=id;
   setCall({id,staffId:props.staffId!,deviceId:"",customerId:props.customerId,requestId:props.requestId,phone:"+4915904209999",stage:"request",state:"reserved",createdAt:Date.now(),answeredAt:null,endedAt:null,talkSeconds:0,durationConfirmed:false,revision:0});
   const result=await request<{call:PilotCall}>(path,{action:"start",id,customerId:props.customerId,requestId:props.requestId});setCall(result.call);
   if(stopped.current){await stop();return;}
   if(result.call.state!=="reserved")throw new Error("Der Anruf wurde bereits verarbeitet. Kein erneutes Wählen.");
   await user.call("sip:"+id+"@ops.neontrip.de");
  }catch(e){setError(e instanceof Error?e.message:"Anruf nicht bestätigt.");if(activeId.current){await stop();}else{await sip.current?.disconnect();sip.current=null;}}
  finally{lock.current=false;setStarting(false);}
 }
 if(!allowed||!config?.enabled||(!eligible&&!active&&!starting))return null;
 return <div aria-label="OPS Pilot Rahim"><audio ref={audio} autoPlay/>
  {active||starting?<button type="button" className={styles.button} style={{background:"#b42318",color:"white"}} onClick={()=>void stop()}>Auflegen{call?.state==="stopping"?" · Bestätigung ausstehend":""}</button>:<button type="button" className={styles.button+" "+styles.primary} disabled={props.disabled||!config.ready} onClick={()=>void start()}>Mit OPS Pilot Rahim anrufen</button>}
  <small role="status">{starting?"Verbindung wird vorbereitet …":call?.state==="connected"?"Gespräch verbunden":call?.state==="ended"?`Gespräch beendet · ${call.talkSeconds} Sekunden${call.durationConfirmed?" bestätigt":" · Dauer noch nicht bestätigt"}`:active?"Anruf wird aufgebaut …":"Nur deine Testnummer · Audio über diesen Browser"}</small>
  {error&&<p role="alert">{error}</p>}
 </div>;
}
