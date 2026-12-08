"use client";
import {useId,useRef,useState} from "react";
import styles from "./phone-central.module.css";
type Preview={offerId:string;offerNumber:string;updatedAt:string;status:string;customerName:string};
export function CustomerDeclined({customerId,requestId,offerId,disabled,onSaved}:{customerId:string;requestId:string;offerId:string;disabled?:boolean;onSaved:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),title=useId(),pending=useRef(false),key=useRef("");
 const [preview,setPreview]=useState<Preview|null>(null),[reason,setReason]=useState(""),[busy,setBusy]=useState(false),[error,setError]=useState(""),[success,setSuccess]=useState(""),[attempted,setAttempted]=useState(false);
 async function open(){
  if(pending.current)return;pending.current=true;setBusy(true);setError("");setSuccess("");setPreview(null);setReason("");setAttempted(false);
  dialog.current?.showModal();
  try{
   const r=await fetch("/api/ops/voice-copilot/decline?"+new URLSearchParams({customerId,requestId,offerId}),{cache:"no-store"});
   const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||"Angebot konnte nicht geprüft werden.");
   if(d.offer.offerId!==offerId)throw Error("Angebotszuordnung stimmt nicht.");setPreview(d.offer);key.current=crypto.randomUUID();
  }catch(e){setError(e instanceof Error?e.message:"Angebot konnte nicht geprüft werden.");}
  finally{pending.current=false;setBusy(false);}
 }
 async function save(e:React.FormEvent){
  e.preventDefault();if(!preview||pending.current)return;pending.current=true;setBusy(true);setError("");setAttempted(true);
  try{
   const r=await fetch("/api/ops/voice-copilot/decline",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({customerId,requestId,offerId:preview.offerId,expectedUpdatedAt:preview.updatedAt,idempotencyKey:key.current,reason,confirmed:true})});
   const d=await r.json();if(!r.ok && r.status>=400 && r.status<500)setAttempted(false);if(!r.ok||!d.ok||d.status!=="LOST")throw Error(d.error||"Absage nicht bestätigt. Bitte mit denselben Angaben erneut prüfen.");
   setSuccess(d.declineSync?.ok===false?"Absage im Angebot gespeichert. Übernahme des Grunds in die OPS-Auswertung noch nicht bestätigt; Prüfung erforderlich.":d.queueCleanupConfirmed?"Angebot als verloren gespeichert. Nachfass-E-Mails sind gestoppt.":"Angebot als verloren gespeichert. Nachfassen gesperrt; Queue-Bereinigung wird intern geprüft.");
   dialog.current?.close();onSaved();
  }catch(e){setError(e instanceof Error?e.message:"Absage nicht bestätigt. Bitte mit denselben Angaben erneut prüfen.");}
  finally{pending.current=false;setBusy(false);}
 }
 return <div>
  <button type="button" className={styles.button} disabled={disabled||busy||Boolean(success)} onClick={open}>Kunde hat abgesagt</button>
  {success&&<p role="status">{success}</p>}
  <dialog ref={dialog} className={styles.phoneDialog+" "+styles.declineDialog} aria-labelledby={title} onCancel={e=>{if(busy)e.preventDefault();}}>
   <form onSubmit={save}><h3 id={title}>Absage bestätigen</h3>
    {preview?<><p><strong>{preview.customerName}</strong><br/>Angebot {preview.offerNumber}</p>
     <p>Dieses Angebot wird in der Angebotssoftware als verloren markiert. Nachfass-E-Mails werden gestoppt für dieses Angebot. Andere offene Angebote bleiben erhalten. Es wird keine Kundenmail gesendet.</p>
     <label>Absagegrund (optional)<textarea className={styles.declineReason} value={reason} maxLength={1000} disabled={busy||attempted} onChange={e=>setReason(e.target.value)}/></label>
     {attempted&&!busy&&<p>Die Speicherung ist noch nicht bestätigt. Bitte zuerst mit denselben Angaben erneut prüfen, damit keine doppelte Absage entsteht.</p>}
    </>:busy?<p role="status">Angebot wird geprüft …</p>:null}
    {error&&<p role="alert">{error}</p>}
    <div className={styles.actions}><button type="button" className={styles.button} disabled={busy} onClick={()=>dialog.current?.close()}>Abbrechen</button>
     <button className={styles.button+" "+styles.primary} disabled={busy||!preview}>{busy?"Wird geprüft …":attempted?"Absage erneut bestätigen":"Absage bestätigen"}</button></div>
   </form>
  </dialog>
 </div>;
}
