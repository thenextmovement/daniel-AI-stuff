'use client';
import {useEffect,useRef,useState} from 'react';
import {Undo2} from 'lucide-react';
import {readPhoneCentralResponse} from './phone-central-data';
import styles from './phone-central.module.css';
export type UndoableLeadAction={actionId:string;customer:string};
type Preview={revision:number;action:string;followup:string|null;previousStatus:string;previousDueDate:string|null;previousDueAt:string|null};
const labels:Record<string,string>={ignored:'Ignorieren',reached:'Erreicht',not_reached:'Nicht erreicht',scheduled:'Wiedervorlage planen',no_followup:'Kein weiterer Anruf',active:'Wieder aufnehmen',called:'Angerufen'};
const priorLabels:Record<string,string>={ignored:'ignoriert',reached:'erreicht',not_reached:'nicht erreicht',scheduled:'Wiedervorlage geplant',no_followup:'kein weiterer Anruf',active:'offen',called:'angerufen'};
export function LeadUndo({action,onUndone,disabled=false}:{action:UndoableLeadAction|null;onUndone:()=>void;disabled?:boolean}){
 const dialog=useRef<HTMLDialogElement>(null),[preview,setPreview]=useState<Preview|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const currentAction=useRef(action?.actionId);currentAction.current=action?.actionId;
 useEffect(()=>{dialog.current?.close();setPreview(null);setError('');},[action?.actionId]);
 async function open(){
  if(!action||busy)return;
  const id=action.actionId;setBusy(true);setError('');setPreview(null);dialog.current?.showModal();
  try{
   const result=await readPhoneCentralResponse<{preview:Preview}>(await fetch('/api/ops/voice-copilot/hot-leads?'+new URLSearchParams({undoActionId:id}),{cache:'no-store'}),'Der letzte Schritt konnte nicht geprüft werden.');
   if(currentAction.current===id)setPreview(result.preview);
  }catch(e){if(currentAction.current===id)setError(e instanceof Error?e.message:'Prüfung fehlgeschlagen.');}
  finally{setBusy(false);}
 }
 async function undo(){
  if(!action||!preview||busy)return;setBusy(true);setError('');
  try{
   await readPhoneCentralResponse(await fetch('/api/ops/voice-copilot/hot-leads',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'undo',actionId:action.actionId,revision:preview.revision})}),'Rückgängig fehlgeschlagen.');
   dialog.current?.close();onUndone();
  }catch(e){setError(e instanceof Error?e.message:'Rückgängig fehlgeschlagen.');}
  finally{setBusy(false);}
 }
 return <div className={styles.undoStep}>
  <button type="button" className={styles.button} disabled={!action||busy||disabled} onClick={()=>void open()} title={action?'Letzte Statusänderung prüfen':'Noch keine Statusänderung in dieser Sitzung'}><Undo2 size={15}/>Letzten Schritt rückgängig</button>
  <dialog ref={dialog} className={styles.leadConfirm} aria-label="Letzten Schritt rückgängig machen" onCancel={e=>{if(busy)e.preventDefault();}}>
   <h3>Letzten Schritt rückgängig machen?</h3>
   {preview?<><p>Bei <strong>{action?.customer}</strong> wird „{labels[preview.action]||preview.action}{preview.followup?' + '+(labels[preview.followup]||preview.followup):''}“ zurückgenommen.</p>
    <p>Danach ist der Vorgang wieder <strong>{priorLabels[preview.previousStatus]||preview.previousStatus}</strong>{preview.previousDueDate?<> · {new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'medium',...(preview.previousDueAt?{timeStyle:'short' as const}:{})}).format(new Date(preview.previousDueAt||preview.previousDueDate+'T12:00:00Z'))}</>:null}.</p>
   </>:busy?<p role="status">Letzten Schritt prüfen …</p>:null}
   {error?<p role="alert">{error}</p>:null}
   <div className={styles.leadActions}><button type="button" autoFocus disabled={busy} onClick={()=>dialog.current?.close()}>Abbrechen</button><button type="button" disabled={busy||disabled||!preview} onClick={()=>void undo()}>Ja, rückgängig machen</button></div>
  </dialog>
 </div>;
}
