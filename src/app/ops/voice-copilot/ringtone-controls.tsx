"use client";
import {useEffect,useRef,useState,type ReactNode,type MutableRefObject} from 'react';
import {createRingtonePlayer,defaultRingSettings,readRingSettings,ringtoneNames,type RingSettings,type Ringtone} from './ringtone-audio';
import {createPortal} from 'react-dom';
import {Settings, X} from 'lucide-react';
import styles from './phone-central.module.css';
export function RingtoneControls({staffId,call,stopRef,children}:{children?:ReactNode;staffId?:string;call?:{id:string;expiresAt:number};stopRef:MutableRefObject<()=>void>}){
 const key='ops-ringtone-'+(staffId||'browser');
 const [settings,setSettings]=useState<RingSettings>(defaultRingSettings),[loaded,setLoaded]=useState(false),[ready,setReady]=useState(false),[error,setError]=useState(''),[preview,setPreview]=useState(false);
 const audio=useRef<AudioContext|null>(null),player=useRef<ReturnType<typeof createRingtonePlayer>|null>(null),cancel=useRef<()=>void>(()=>{}),previewTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
 function stop(){cancel.current();player.current?.stop();if(previewTimer.current)clearTimeout(previewTimer.current);setPreview(false);}
 stopRef.current=stop;
 async function unlock(){try{if(!audio.current){audio.current=new AudioContext();player.current=createRingtonePlayer(audio.current);audio.current.onstatechange=()=>setReady(audio.current?.state==='running');}await audio.current.resume();setReady(audio.current.state==='running');return audio.current.state==='running';}catch{setError('Klingelton konnte nicht aktiviert werden. Bitte Tonfreigabe in Chrome prüfen.');return false;}}
 useEffect(()=>{
  try{setSettings(readRingSettings(localStorage.getItem(key)));}catch{setError('Toneinstellung kann in diesem Browser nicht gespeichert werden.');}setLoaded(true);
  const sync=(event:StorageEvent)=>{if(event.key===key){stop();setSettings(readRingSettings(event.newValue));}};
  window.addEventListener('storage',sync);return()=>window.removeEventListener('storage',sync);
 // The preference belongs to this phone profile on this browser.
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[key]);
 useEffect(()=>{
  const gesture=()=>{void unlock();};window.addEventListener('pointerdown',gesture,{once:true});window.addEventListener('keydown',gesture,{once:true});
  return()=>{window.removeEventListener('pointerdown',gesture);window.removeEventListener('keydown',gesture);cancel.current();if(previewTimer.current)clearTimeout(previewTimer.current);if(audio.current)audio.current.onstatechange=null;player.current?.dispose();player.current=null;audio.current=null;stopRef.current=()=>{};};
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[]);
 function update(next:RingSettings){stop();setSettings(next);try{localStorage.setItem(key,JSON.stringify(next));setError('');}catch{setError('Einstellung gilt aktuell, konnte aber nicht gespeichert werden.');}if(!next.muted)void unlock();}
 useEffect(()=>{
  if(!loaded||!ready||!call||settings.muted||settings.volume===0||call.expiresAt<=Date.now())return;
  const abort=new AbortController();
  let cancelled=false,timer:ReturnType<typeof setInterval>|undefined,expiry:ReturnType<typeof setTimeout>|undefined,release:(()=>void)|undefined;
  const cleanup=()=>{cancelled=true;abort.abort();clearInterval(timer);clearTimeout(expiry);player.current?.stop();release?.();};cancel.current=cleanup;
  const ring=async()=>{if(cancelled||Date.now()>=call.expiresAt)return;const tick=()=>{if(cancelled||Date.now()>=call.expiresAt){cleanup();return;}player.current?.play(settings.tone,settings.volume);};tick();timer=setInterval(tick,4000);expiry=setTimeout(cleanup,Math.max(0,call.expiresAt-Date.now()));await new Promise<void>(resolve=>{release=resolve;});};
  // Only one OPS tab rings at a time; all tabs still show the call.
  if(navigator.locks)void navigator.locks.request('ops-incoming-ringtone',{signal:abort.signal},ring).catch(()=>{if(!cancelled)setError('Klingelton konnte nicht gestartet werden. Bitte OPS neu laden.');});else void ring();
  return cleanup;
 },[call?.id,call?.expiresAt,loaded,ready,settings]);
 const [open,setOpen]=useState(false);
 const dialog=useRef<HTMLDialogElement|null>(null);
 useEffect(()=>{if(open)dialog.current?.showModal();},[open]);
 // Keep the incoming-call controls accessible above the settings modal.
 useEffect(()=>{if(call?.id){dialog.current?.close();setOpen(false);}},[call?.id]);
 function closeSettings(){if(preview){player.current?.stop();if(previewTimer.current)clearTimeout(previewTimer.current);setPreview(false);}dialog.current?.close();setOpen(false);}
 async function listen(){stop();if(await unlock()){player.current?.play(settings.tone,settings.volume);setPreview(true);previewTimer.current=setTimeout(()=>{player.current?.stop();setPreview(false);},1900);}}
 return <><button type="button" className={styles.phoneSettingsButton} aria-label="Telefoneinstellungen öffnen" title="Telefoneinstellungen" aria-haspopup="dialog" onClick={()=>setOpen(true)}><Settings size={19}/></button>
 {open&&createPortal(<dialog ref={dialog} className={styles.phoneSettingsDialog} aria-labelledby="phone-settings-title" onCancel={event=>{event.preventDefault();closeSettings();}} onClick={event=>{if(event.target===event.currentTarget)closeSettings();}}>
 <div className={styles.phoneSettingsPanel}><header><div><h2 id="phone-settings-title">Telefoneinstellungen</h2><p>Empfang und Klingelton</p></div><button type="button" className={styles.phoneSettingsButton} aria-label="Telefoneinstellungen schließen" onClick={closeSettings}><X size={20}/></button></header>
 <div className={styles.phoneSettingsFields}>{children}<h3>Klingelton</h3>
  <label>Ton<select aria-label="Klingelton auswählen" value={settings.tone} disabled={!loaded} onChange={event=>update({...settings,tone:event.target.value as Ringtone})} style={{display:'block',width:'100%',padding:8}}>{Object.entries(ringtoneNames).map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
  <label>Lautstärke: {settings.volume} %<input aria-label="Klingelton-Lautstärke" type="range" min="0" max="100" value={settings.volume} disabled={!loaded} onChange={event=>update({...settings,volume:Number(event.target.value)})} style={{display:'block',width:'100%'}}/></label>
  <label><input type="checkbox" checked={settings.muted} disabled={!loaded} onChange={event=>update({...settings,muted:event.target.checked})}/> Ton aus · Meldungen bleiben sichtbar</label>
  <button type="button" className={styles.button} disabled={!!call||settings.volume===0} onClick={()=>preview?stop():void listen()}>{preview?'Hörprobe stoppen':'Ton probehören'}</button>
  <small>Alle 4 Sekunden · Für dieses Telefon in diesem Browser gespeichert.</small>
  {!ready&&!settings.muted&&<button type="button" className={styles.button} onClick={()=>void unlock()}>Klingelton in Chrome aktivieren</button>}
  {error&&<p role="status">{error}</p>}
 </div></div></dialog>,document.body)}</>;
}
