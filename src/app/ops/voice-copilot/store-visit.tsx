"use client";
import {useId,useRef,useState} from "react";
import {Store} from "lucide-react";
import {canViewFabienneCommission} from "@/lib/ops/voice-commission";
import styles from "./phone-central.module.css";
import visitStyles from "./store-visit.module.css";
const padded=(value:number)=>String(value).padStart(2,"0");
function berlinNow(){
 const parts=new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date());
 const get=(type:string)=>parts.find(p=>p.type===type)!.value;
 return {year:get("year"),month:get("month"),day:get("day"),hour:get("hour"),minute:get("minute")};
}
export function StoreVisit({requestId,customerId,staffId,onSaved}:{requestId:string;customerId:string;staffId?:string;onSaved:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),titleId=useId(),pending=useRef(false),key=useRef("");
 const [time,setTime]=useState(berlinNow),[saving,setSaving]=useState(false),[error,setError]=useState(""),[success,setSuccess]=useState("");
 if(!canViewFabienneCommission(staffId))return null;
 const days=new Date(Date.UTC(Number(time.year),Number(time.month),0)).getUTCDate();
 function field(name:keyof typeof time,value:string){setTime(old=>{const next={...old,[name]:value};next.day=padded(Math.min(Number(next.day),new Date(Date.UTC(Number(next.year),Number(next.month),0)).getUTCDate()));return next;});key.current=crypto.randomUUID();setError("");}
 async function save(event:React.FormEvent){
  event.preventDefault();if(pending.current)return;pending.current=true;setSaving(true);setError("");
  try{
   const response=await fetch("/api/ops/voice-phone/store-visits",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:key.current,requestId,customerId,date:`${time.year}-${time.month}-${time.day}`,hour:time.hour,minute:time.minute})});
   if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||"Speichern nicht bestätigt. Bitte mit denselben Angaben erneut versuchen.");}
   setSuccess("Ladenberatung für Fabienne gespeichert.");dialog.current?.close();onSaved();
  }catch(e){setError(e instanceof Error?e.message:"Speichern nicht bestätigt. Bitte erneut versuchen.");}finally{pending.current=false;setSaving(false);}
 }
 return <div className={visitStyles.wrapper}>
  <button type="button" className={styles.button} onClick={()=>{setTime(berlinNow());key.current=crypto.randomUUID();setError("");setSuccess("");dialog.current?.showModal();}}><Store size={17} aria-hidden="true"/> Ladenbesucher</button>
  {success&&<small role="status">{success}</small>}
  <dialog ref={dialog} className={styles.phoneDialog+" "+visitStyles.dialog} aria-labelledby={titleId} onCancel={e=>{if(saving)e.preventDefault();}}>
   <form onSubmit={save}>
    <h3 id={titleId}>Ladenberatung erfassen</h3>
    <p>Wann hat Fabienne diesen Kunden im Laden beraten?</p>
    <fieldset disabled={saving}><legend>Datum</legend><div className={visitStyles.date}>
     <label>Tag<select aria-label="Tag" value={time.day} onChange={e=>field("day",e.target.value)}>{Array.from({length:days},(_,i)=><option key={i} value={padded(i+1)}>{padded(i+1)}</option>)}</select></label>
     <label>Monat<select aria-label="Monat" value={time.month} onChange={e=>field("month",e.target.value)}>{Array.from({length:12},(_,i)=><option key={i} value={padded(i+1)}>{padded(i+1)}</option>)}</select></label>
     <label>Jahr<select aria-label="Jahr" value={time.year} onChange={e=>field("year",e.target.value)}>{Array.from({length:Math.max(1,Number(berlinNow().year)-2025)},(_,i)=><option key={i}>{2026+i}</option>)}</select></label>
    </div></fieldset>
    <fieldset disabled={saving}><legend>Uhrzeit · 24-Stunden-Format</legend><div className={visitStyles.time}>
     <label>Stunde<select aria-label="Stunde" value={time.hour} onChange={e=>field("hour",e.target.value)}>{Array.from({length:24},(_,i)=><option key={i}>{padded(i)}</option>)}</select></label>
     <label>Minute<select aria-label="Minute" value={time.minute} onChange={e=>field("minute",e.target.value)}>{Array.from({length:60},(_,i)=><option key={i}>{padded(i)}</option>)}</select></label>
    </div><small>Alle Zeiten in Berliner Zeit.</small></fieldset>
    <p className={visitStyles.hint}>Zählt für Fabiennes Provision wie ein Telefonat: Unterschreibt der Kunde innerhalb von 30 Tagen nach der Beratung, wird der Abschluss berücksichtigt. Jeder Abschluss zählt nur einmal.</p>
    {error&&<p role="alert">{error}</p>}
    <div className={styles.actions}><button type="button" className={styles.button} disabled={saving} onClick={()=>dialog.current?.close()}>Abbrechen</button><button className={styles.button+" "+styles.primary} disabled={saving}>{saving?"Wird gespeichert …":"Beratung speichern"}</button></div>
   </form>
  </dialog>
 </div>;
}
