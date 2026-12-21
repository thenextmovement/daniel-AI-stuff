"use client";
import {openCustomerTab} from "./customer-tabs";
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {RingtoneControls} from './ringtone-controls';
import {closeDesktopIncomingCall,isMacPilot,notifyDesktopIncomingCall,subscribeDesktopIncomingCall,type DesktopIncomingCall} from './desktop-bridge';
const isMacPilotSafe=()=>typeof isMacPilot==='function'&&isMacPilot();
import styles from './phone-central.module.css';
type Incoming={id:string;phone:string;expiresAt:number;displayName?:string};
export function PilotIncoming({publicKey,busy,onAccept,onFocus,staffId}:{staffId?:string;publicKey:string;busy:boolean;onAccept:(id:string)=>Promise<void>;onFocus?:(call:DesktopIncomingCall)=>void}){
 const [receiving,setReceiving]=useState<boolean|null>(null);const [saving,setSaving]=useState(false);const [target,setTarget]=useState<HTMLElement|null>(null);const changing=useRef(false);const revision=useRef(0);
 const [incoming,setIncoming]=useState<Incoming[]>([]);const [enabled,setEnabled]=useState(false);const [error,setError]=useState('');
 const [contextLink,setContextLink]=useState('');const ringtoneStop=useRef<()=>void>(()=>{});const nativeSeen=useRef(new Set<string>());
 const worker=useRef<ServiceWorkerRegistration|null>(null);const dismissed=useRef(new Set<string>());const prior=useRef<string[]>([]);
 async function enable(ask:boolean){
  if(isMacPilotSafe()){setEnabled(true);setError('');return;}
  if(!('serviceWorker' in navigator)||!('Notification' in window)){setError('Dieser Browser unterstützt keine Anrufmeldungen. Bitte Chrome verwenden.');return;}
  if(ask&&Notification.permission==='default')await Notification.requestPermission();
  if(Notification.permission!=='granted'){if(ask)setError('Bitte Benachrichtigungen für OPS in Chrome und macOS zulassen.');return;}
  try{
   const registration=await navigator.serviceWorker.register('/ops-incoming-sw.js',{scope:'/'});await navigator.serviceWorker.ready;worker.current=registration;
   const bytes=Uint8Array.from(atob(publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
   const subscription=await registration.pushManager.getSubscription()||await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});
   const response=await fetch('/api/ops/voice-phone/pilot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'subscribe',subscription})});
   if(!response.ok)throw new Error();setEnabled(true);setError('');
  }catch{setError('Anrufmeldungen noch nicht aktiviert. Bitte erneut versuchen.');}
 }
 useEffect(()=>{setTarget(document.getElementById("ops-incoming-switch"));},[]);
 useEffect(()=>{if(receiving)void enable(false);},[publicKey,receiving]);
 async function toggle(){
  changing.current=true;revision.current++;setSaving(true);setError('');
  try{const response=await fetch('/api/ops/voice-phone/pilot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'receiving',receiving:!receiving})});if(!response.ok)throw new Error();const data=await response.json();setReceiving(data.receiving);if(!data.receiving){ringtoneStop.current();setIncoming([]);const registration=worker.current||await navigator.serviceWorker?.getRegistration('/');for(const n of await registration?.getNotifications()||[])if(n.tag.startsWith('ops-call-'))n.close();}}catch{setError('Einstellung nicht gespeichert. Bitte erneut versuchen.');}finally{changing.current=false;setSaving(false);}
 }
 useEffect(()=>{
  let live=true,running=false;
  const poll=async()=>{
   if(running)return;running=true;const version=revision.current;
   try{
    const response=await fetch('/api/ops/voice-phone/pilot?incoming=1',{cache:'no-store'});if(!response.ok)throw new Error();const data=await response.json();if(!live||changing.current||version!==revision.current)return;
    setReceiving(data.receiving===true);
    if(!data.receiving){for(const n of await worker.current?.getNotifications()||[])if(n.tag.startsWith('ops-call-'))n.close();}
    const calls:Incoming[]=data.receiving?data.incoming||[]:[];
    for(const id of prior.current.filter(id=>!calls.some(c=>c.id===id))){worker.current?.active?.postMessage({type:'incoming-close',id});closeDesktopIncomingCall(id);}
    prior.current=calls.map(c=>c.id);
    for(const call of calls){
     if(isMacPilotSafe()&&!nativeSeen.current.has(call.id)){nativeSeen.current.add(call.id);notifyDesktopIncomingCall(call);}
     if(localStorage.getItem('ops-dismissed-'+call.id))dismissed.current.add(call.id);
     if(enabled&&worker.current?.active){const channel=new MessageChannel();channel.port1.onmessage=e=>{if(e.data.dismissed){dismissed.current.add(call.id);setIncoming(current=>current.filter(c=>c.id!==call.id));}channel.port1.close();};worker.current.active.postMessage({type:'incoming-show',call},[channel.port2]);}
    }
    setIncoming(calls.filter(c=>!dismissed.current.has(c.id)));
   }catch{if(live)setError('Eingehende Anrufe können gerade nicht geprüft werden.');}finally{running=false;}
  };
  void poll();const timer=setInterval(()=>void poll(),2500);
  const focus=()=>void poll();window.addEventListener('focus',focus);
  return()=>{live=false;clearInterval(timer);window.removeEventListener('focus',focus);};
 },[enabled]);
 // Native notification actions use the same microphone/claim/SIP flow as the OPS button.
 useEffect(()=>{
  if(!('serviceWorker' in navigator))return;
  let live=true;
  const message=(event:MessageEvent)=>{
   if(event.data?.type!=='incoming-accept'||busy||receiving!==true)return;
   const source=event.source as ServiceWorker|null;
   if(source?.scriptURL!==new URL('/ops-incoming-sw.js',location.origin).href)return;
   const id=event.data.id;
   if(typeof id!=='string'||!(/^[a-f0-9-]{36}$/).test(id))return;
   void (async()=>{
    try{
     const response=await fetch('/api/ops/voice-phone/pilot?incoming=1',{cache:'no-store'});
     if(!response.ok)throw new Error();
     const data=await response.json();
     if(!live)return;
     if(!data.receiving||!data.incoming?.some((c:Incoming)=>c.id===id&&c.expiresAt>Date.now())){setError('Dieser Anruf ist nicht mehr verfügbar.');return;}
     await acceptWithContext(id);
    }catch{if(live)setError('Annahme nicht bestätigt. Bitte den Anruf in OPS prüfen.');}
   })();
  };
  navigator.serviceWorker.addEventListener('message',message);
  return()=>{live=false;navigator.serviceWorker.removeEventListener('message',message);};
 },[busy,receiving,onAccept]);
 useEffect(()=>subscribeDesktopIncomingCall(call=>{
   if(!isMacPilotSafe()||!call.id||!/^[a-f0-9-]{36}$/.test(call.id))return;
   onFocus?.(call);
 }),[onFocus]);
 async function acceptWithContext(id:string){
  ringtoneStop.current();
  // Reserve the window during the explicit click; audio remains in this phone tab.
  const tab=window.open('about:blank','ops-call-context-'+id);
  try{
   await onAccept(id);
   const url='/ops/voice-copilot?incomingContext='+encodeURIComponent(id);
   if(tab&&!tab.closed){tab.location.href=url;tab.focus();}else setContextLink(url);
   closeDesktopIncomingCall(id);
   worker.current?.active?.postMessage({type:'incoming-close',id});
   setIncoming(current=>current.filter(c=>c.id!==id));
  }catch{tab?.close();setError('Annahme nicht bestätigt. Bitte den Anruf in OPS prüfen.');}
 }
 function dismiss(id:string){ringtoneStop.current();dismissed.current.add(id);localStorage.setItem('ops-dismissed-'+id,'1');worker.current?.active?.postMessage({type:'incoming-dismiss',id});setIncoming(current=>current.filter(c=>c.id!==id));}
 const first=receiving?incoming[0]:undefined;
 const control=<div className={styles.phoneSettingsControl}><RingtoneControls staffId={staffId} call={!busy?first:undefined} stopRef={ringtoneStop}>
  <div className={styles.phoneReceivingRow}><div><strong>Eingehende Anrufe</strong><small>{receiving?'Meldungen für dein Telefonkonto':'Ausgehend weiter möglich'}</small></div><button type="button" className={styles.button} role="switch" aria-checked={receiving===true} aria-label="Eingehende Anrufe" disabled={saving||receiving===null} onClick={()=>void toggle()}>{saving?'Speichert …':receiving===null?'Lädt …':receiving?'An':'Aus'}</button></div>
  {receiving&&!enabled&&!isMacPilotSafe()&&<button type="button" className={styles.button} onClick={()=>void enable(true)}>Anrufmeldungen zulassen</button>}
 </RingtoneControls>{error&&<p role="status" className={styles.phoneSettingsError}>{error}</p>}{contextLink&&<a href={contextLink} target="_blank" rel="noopener">Kundenübersicht öffnen</a>}</div>;
 return <>
  {target?createPortal(control,target):control}
  {first&&typeof document!=='undefined'&&createPortal(<section role="dialog" aria-label="Eingehender Anruf" style={{position:'fixed',bottom:24,right:24,zIndex:10000,background:'white',border:'1px solid #c9d7cf',borderRadius:18,boxShadow:'0 12px 48px #0003',padding:24,width:'min(380px,calc(100vw - 48px))',color:'#22372d',fontFamily:'-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',boxSizing:'border-box'}}>
   <button type="button" aria-label="Diesen Anruf ausblenden" onClick={()=>dismiss(first.id)} style={{float:'right',background:'none',border:0,fontSize:24,cursor:'pointer'}}>×</button>
   <strong>Eingehender Anruf</strong><p style={{fontSize:20,fontWeight:600}}>{first.displayName||first.phone||'Unbekannte Rufnummer'}</p>
   {first.displayName&&<p>{first.phone}</p>}<p>Erst mit „Annehmen“ wird verbunden.</p>
   <div style={{display:'flex',gap:8,flexWrap:'wrap'}}>
    <button type="button" className={styles.button+' '+styles.primary} style={{background:'#21714d',color:'#fff',border:'1px solid #21714d',font:'inherit'}} disabled={busy} onClick={()=>void acceptWithContext(first.id)}>Annehmen</button>
    <button type="button" className={styles.button} onClick={()=>openCustomerTab(first.phone||"")}>Kunde öffnen</button>
    <button type="button" className={styles.button} onClick={()=>dismiss(first.id)}>Ignorieren</button>
    <button type="button" className={styles.button} onClick={()=>dismiss(first.id)}>Ablehnen</button>
   </div>
   <small style={{display:'block',marginTop:12}}>Ignorieren, Ablehnen und × blenden diesen Anruf nur bei dir aus. Andere können weiterhin annehmen.</small>
  </section>,document.body)}
 </>;
}
export function IncomingCustomer({callId,customerId,onChange,open=false}:{callId:string;customerId:string|null;onChange:(call:import('@/lib/ops/voice-pilot').PilotCall)=>void;open?:boolean}){
 const [query,setQuery]=useState('');const [results,setResults]=useState<Array<{customerId:string;displayName:string;email?:string;company?:string}>>([]);const [selected,setSelected]=useState('');const [error,setError]=useState('');const [saving,setSaving]=useState(false);
 useEffect(()=>{if(query.trim().length<2){setResults([]);return;}const abort=new AbortController();const timer=setTimeout(()=>{void fetch('/api/ops/voice-copilot/context?directory=1&query='+encodeURIComponent(query),{signal:abort.signal,cache:'no-store'}).then(async r=>{if(!r.ok)throw new Error();return r.json();}).then(data=>setResults(data.results||[])).catch(()=>{if(!abort.signal.aborted)setError('Kundensuche momentan nicht verfügbar.');});},300);return()=>{clearTimeout(timer);abort.abort();};},[query]);
 async function assign(id:string|null,name=''){setSaving(true);setError('');try{const r=await fetch('/api/ops/voice-phone/pilot',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'associate',id:callId,customerId:id})});if(!r.ok)throw new Error();onChange((await r.json()).call);setSelected(name);setQuery('');}catch{setError('Zuordnung nicht gespeichert. Bitte erneut versuchen.');}finally{setSaving(false);}}
 return <details open={open}><summary>Kunde zuordnen (optional)</summary><p>{customerId?'Zugeordnet: '+(selected||'Kunde'):'Ohne Kundenzuordnung'}</p>{customerId&&<button type="button" disabled={saving} onClick={()=>void assign(null)}>Zuordnung entfernen</button>}<input aria-label="Kunde für eingehendes Gespräch suchen" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Name, E-Mail oder Rufnummer …"/>{results.map(c=><button type="button" key={c.customerId} disabled={saving} style={{display:'block',marginTop:8}} onClick={()=>void assign(c.customerId,c.displayName)}>{c.displayName}{c.company?' · '+c.company:''}</button>)}{error&&<p role="alert">{error}</p>}</details>;
}
