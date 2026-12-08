"use client";
import {visibleDailyLeads,type DailyList} from "@/lib/ops/voice-daily-list";
import {COMMISSION_STAFF,canViewFabienneCommission} from "@/lib/ops/voice-commission";
import {useEffect,useRef,useState} from "react";
import {ChevronDown,SlidersHorizontal,ArrowDownWideNarrow,Info} from "lucide-react";
import {Temporal} from "@js-temporal/polyfill";
import type {VoiceDirectoryContact} from "@/lib/ops/voice-directory";
import type {VoiceHotLead} from "@/lib/ops/voice-hot-leads";
import {berlinDate,shiftLeadDate,stageAtCallStart} from "@/lib/ops/voice-hot-lead-rules";
import {readPhoneCentralResponse} from "./phone-central-data";
import type {UndoableLeadAction} from "./lead-undo";
import styles from "./phone-central.module.css";
export function leadAmount(lead:Pick<VoiceHotLead,"amount"|"currency">){return lead.amount===null?null:new Intl.NumberFormat("de-DE",{style:"currency",currency:lead.currency}).format(lead.amount);}
export function LeadStages({lead}:{lead:VoiceHotLead}){
 const steps=[{label:"Anfrage",done:!!lead.requestCreatedAt,detail:"Anfrage eingegangen"},{label:"Angebot",done:!!lead.firstSentAt,detail:"Angebot verschickt"},{label:"Nachfassen",done:lead.indicators?.[2]==="reached",detail:"Nachfassgespräch erreicht"}];
 return <ol className={styles.leadStages} aria-label="Vorgangsphasen">{steps.map((step,i)=><li key={step.label} data-state={step.done?"reached":"open"} aria-current={lead.canSchedule&&lead.stage===i+1?'step':undefined} title={step.done?step.detail:"Noch offen"}><span aria-hidden="true">{i+1}</span><span>{step.label}</span>{step.done?<span aria-hidden="true">✓</span>:null}<span className={styles.srOnly}>{step.done?'erledigt':'offen'}</span></li>)}</ol>;
}
export function LeadScore({lead}:{lead:VoiceHotLead}){return <span className={styles.leadScore} data-tone={!lead.score?'unknown':lead.score.score>=55?'green':lead.score.score>=22?'amber':'red'} aria-label={lead.score?`Angebots-Score ${lead.score.score} von 100`:'Score nicht verfügbar'} title={lead.score?`Angebots-Score: ${lead.score.score}/100. Grün ab 55, Gelb ab 22, Rot unter 22. Keine Abschlusswahrscheinlichkeit.`:'Score nicht verfügbar'}>{lead.score?lead.score.score:'–'}</span>;}
export function LeadInfo({lead}:{lead:VoiceHotLead}){
 const info=lead.intelligence,timing=lead.reminderTiming,opportunity=lead.opportunity;
 const communication=opportunity?.communication;
 const days=(n:number)=>new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(n);
 const date=(at:string)=>new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(at));
 const popup=useRef<HTMLDialogElement>(null);
 const planned=lead.listStatus==='scheduled'||!!lead.dueAt;
 const agreed=planned&&lead.callbackKind==='agreed';
 const reason=agreed?'Der mit dem Kunden vereinbarte Rückruf ist fällig und hat Vorrang.':lead.ranking?lead.ranking.summary:lead.stage===1?'Diese Anfrage wartet auf ihren ersten Anruf.':'Für diesen Vorgang fehlen noch Daten für eine Abschlussprognose.';
 return <span className={styles.leadInfo}>
  <button type="button" className={styles.leadInfoTrigger} onClick={()=>popup.current?.showModal()} aria-label="Warum ist dieser Vorgang relevant?"><Info size={17} aria-hidden="true"/></button>
  <dialog ref={popup} className={styles.leadInfoDialog} aria-label="Warum dieser Vorgang?" onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.currentTarget.close();}}}>
   <header className={styles.leadInfoHeader}><div><small>Einordnung & Priorität</small><h3>Warum dieser Vorgang?</h3></div><button type="button" autoFocus aria-label="Info schließen" onClick={()=>popup.current?.close()}>×</button></header>
   <div className={styles.leadInfoBody}>
   <p className={styles.leadInfoReason} data-tone={agreed?'agreed':planned?'retry':'normal'}>{reason}</p>
   {lead.ranking?<section aria-label="Prioritätspunkte">
    <h4>So setzt sich die Priorität zusammen</h4>
    <dl className={styles.leadInfoCriteria}>{lead.ranking.parts.map(part=><div key={part.label}><dt>{part.label} · {part.weight} %</dt><dd><strong>{days(part.points)} / {part.weight} Punkte</strong><small>{part.detail}</small></dd></div>)}</dl>
    {lead.ranking.penalty?<p>{lead.ranking.penalty}</p>:null}
    <p className={styles.leadPlanningHint}>Prioritätspunkte bestimmen die Reihenfolge bei der Zusammenstellung. Sie sind keine Abschlusswahrscheinlichkeit. Die feste Tagesliste bleibt danach stabil; vereinbarte fällige Rückrufe haben Vorrang.</p>
   </section>:null}
   {opportunity?.days.length?<section aria-label="Geschätzte Verkaufschance">
    <h4>Kaufabsicht</h4>
    <p><strong>{opportunity.purchaseIntent?.label||'Kaufabsicht wird geprüft'}</strong></p>
    <p>{opportunity.purchaseIntent?.explanation||communication?.summary}</p>
    <h4>Wann kommt die Bestellung?</h4>
    <div className={styles.opportunityWindows}>{opportunity.days.map(window=><div key={window.days}><small>{window.days===1?'In den nächsten 24 Stunden':`In den nächsten ${window.days} Tagen`}</small><strong>{new Intl.NumberFormat('de-DE',{style:'percent',maximumFractionDigits:1}).format(window.probability)}</strong></div>)}</div>
    <p>{opportunity.explanation}</p>
    <p className={styles.leadPlanningHint}>Eine Kaufzusage bedeutet noch keinen festen Bestelltermin. Die Prozentzahl schätzt, ob dieser noch offene Vorgang bis dahin bestellt wird – nicht, ob der nächste Anruf erfolgreich ist. 3 und 5 Tage enthalten die kürzeren Zeiträume. Modellgestützte Schätzung, keine Zusage.</p>
   </section>:null}
   <section aria-label="Kundenkommunikation">
    <h4>Was sagt der Kunde?</h4>
    <p>{communication?.summary||'Die KI-Auswertung wird im Hintergrund vorbereitet. Bis dahin zählt die statistische Einschätzung; fehlende Kommunikation ist kein negatives Signal.'}</p>
    {communication?.evidence.map((e,i)=><blockquote className={styles.opportunityEvidence} key={i}><small>{e.source} · {date(e.at)}</small><p>„{e.quote}“</p></blockquote>)}
    {communication?.assessedAt?<p className={styles.leadPlanningHint}>Geprüft am {date(communication.assessedAt)} · eindeutig zugeordnete, verfügbare E-Mails, Gesprächszusammenfassungen und Notizen.</p>:null}
   </section>
   <dl className={styles.leadInfoCriteria}>
    <div><dt>Termin</dt><dd>{planned?appointmentText(lead):'Kein vereinbarter Rückruf'}</dd></div>
    {planned?<div><dt>Grund / Quelle</dt><dd>{lead.callbackSource||'Anlass nicht dokumentiert'}{lead.callbackEvidence?<p>{lead.callbackEvidence}</p>:null}</dd></div>:null}
    <div><dt>Kundentyp</dt><dd>{lead.segment||'Noch nicht belegt'}</dd></div>
    <div><dt>Branche</dt><dd>{info?.industry||'Noch nicht belegt'}<small>{info?.researchStatus}</small></dd></div>
    <div><dt>Angebot</dt><dd>{leadAmount(lead)||'Betrag nicht verfügbar'}{lead.firstSentAt?<small>Erstmals versendet am {date(lead.firstSentAt)}</small>:null}</dd></div>
    <div><dt>Interesse</dt><dd>{lead.offerViews==null?'Aufrufe nicht verfügbar':lead.offerViews+'× Angebot geöffnet'}<small>{lead.score?'Angebots-Score '+lead.score.score+'/100':'Noch kein Angebots-Score'}</small></dd></div>
    <div><dt>Historie</dt><dd>{info?.previousOrders?info.previousOrders+' frühere Bestellung(en)':info?.previousOrders===0?'Keine frühere Bestellung gefunden':'Noch nicht verfügbar'}{info?.previousRequests?<small>{info.previousRequests} frühere Anfrage(n)</small>:null}</dd></div>
   </dl>
   <details className={styles.leadInfoDetails}><summary>Bewertung, Details & Quellen</summary>
   {opportunity?<section><h4>So entsteht die Reihenfolge</h4><p>{opportunity.basis}</p><ul>{opportunity.factors.map(f=><li key={f}>{f}</li>)}</ul><h4>Datengrundlage & Grenzen</h4>{opportunity.limitations.map(l=><p key={l}>{l}</p>)}</section>:null}
   {timing?<section aria-label="Zeitmarken für den Reminder">
    <strong>Historische Abschlusszeitpunkte</strong>
    <p>{timing.group||'Allgemeiner Vergleich'}{timing.valueBand?` · ${timing.valueBand}`:''}. {timing.n} vergleichbare Abschlüsse.</p>
    {timing.fallbackReason?<p>{timing.fallbackReason}</p>:null}
    <ul>{timing.marks.map((mark,i)=><li key={mark.percentile}>{['Früh','Mitte','Spät'][i]} : {days(mark.days)} Tage · {date(mark.at)}</li>)}</ul>
    <p>Aktuell: {{before:'vor dem frühen Fenster',early:'frühes Nachfassfenster',middle:'mittleres Nachfassfenster',late:'spätes Nachfassfenster'}[timing.window]}. Ab dem ersten belegten Angebotsversand, in Kalendertagen. Drei Orientierungspunkte für denselben Reminder, keine zusätzlichen Anrufe.</p>
    <details><summary>Wie wurden die Termine berechnet?</summary><p>P25/P50/P75: Bis dahin erfolgten 25/50/75 % der beobachteten Unterschriften. Keine Abschlusswahrscheinlichkeit und kein bewiesener optimaler Anruftag.</p>
    <p>Bereinigte Daten bis 03.12.2026; nur bestätigte Branchen und eindeutige Abschlussdokumente. Historische endgültige Netto-Bestellwerte, verglichen mit dem aktuellen Netto-Angebot. {timing.n<30?'Kleine Vergleichsgruppe; vorsichtige Orientierung.':''}</p></details>
   </section>:lead.stage===3?<p>Zeitmarken nicht verfügbar: kein verwendbarer Angebotsversand.</p>:null}
   <p>{lead.score?`Angebots-Score ${lead.score.score}/100: ${lead.score.detail||lead.score.label||"Keine zusätzliche Begründung vorhanden."}`:'Kein Angebots-Score vorhanden.'}</p>
   <p>{info?.previousOrders==null?'Bestellhistorie nicht verfügbar.':info.previousOrders>0?`${info.previousOrders} frühere Bestellung(en) dieses Kunden vor dieser Anfrage. Tests und Stornos ausgeschlossen.`:'Keine frühere Bestellung in der verknüpften Kundenhistorie gefunden.'} {info?.previousRequests!=null?`${info.previousRequests} frühere Anfrage(n).`:''}</p>
   <p>{info?.researchStatus||'Noch keine Recherche verfügbar'}. {info?.reason|| (lead.buyer?.label?'Branchenhinweis aus der vorhandenen Kundeneinordnung.':'Branche noch nicht belegt.')}</p>
   {info?.sources.map(url=><a key={url} href={url} target="_blank" rel="noreferrer">{new URL(url).hostname}</a>)}
   </details></div>
  </dialog>
 </span>;
}
export function appointmentText(lead:VoiceHotLead){
 const day=(at:string)=>new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin"}).format(new Date(at));
 const due=lead.dueAt?new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"}).format(new Date(lead.dueAt))+" Uhr":lead.dueDate===berlinDate()?"heute":lead.dueDate?day(lead.dueDate+"T12:00:00+01:00"):"Termin prüfen";
 if(lead.callbackKind==="agreed")return "Rückruf vereinbart · "+due+" ("+(lead.callbackSource||"Quelle prüfen")+")";
 if(lead.callbackKind==="retry"){
  const missed=lead.missedAt?berlinDate(new Date(lead.missedAt)):null;
  const when=missed===shiftLeadDate(berlinDate(),-1)?"Gestern":missed===berlinDate()?"Heute":lead.missedAt?"Am "+day(lead.missedAt):"";
  return (when?when+" nicht erreicht":"Nicht erreicht")+" · auf "+due+" verschoben";
 }
 return "Wiedervorlage · "+due+" (Anlass nicht dokumentiert)";
}
function LeadPreview({lead}:{lead:VoiceHotLead}){
 const ref=useRef<HTMLSpanElement>(null),[url,setUrl]=useState<string|null>(null);
 useEffect(()=>{
  const requestId=lead.requestId;setUrl(null);
  if(!lead.offerNumber||!requestId||!ref.current)return;
  const controller=new AbortController();
  const observer=new IntersectionObserver(entries=>{
   if(!entries.some(entry=>entry.isIntersecting))return;
   observer.disconnect();
   void fetch('/api/ops/voice-copilot/context?'+new URLSearchParams({overview:'1',customerId:lead.customerId,requestId}),{signal:controller.signal})
    .then(r=>readPhoneCentralResponse<{context:{requestId:string;offer?:{thumbnailUrl?:string|null}}}>(r,'Bild nicht verfügbar'))
    .then(r=>{if(!controller.signal.aborted&&r.context.requestId===lead.requestId)setUrl(r.context.offer?.thumbnailUrl||null);}).catch(()=>{});
  },{rootMargin:'100px'});
  observer.observe(ref.current);return()=>{observer.disconnect();controller.abort();};
 },[lead.customerId,lead.requestId,lead.offerNumber]);
 return lead.offerNumber?<span ref={ref} className={styles.leadThumbnail}>{url?<img src={url} alt="Angebotsvorschau" loading="lazy" onError={()=>setUrl(null)}/>:<span aria-label="Keine Angebotsvorschau">◇</span>}</span>:null;
}
export function HotLeads({staffId,onSelect,busy,revision,mode="leads",onChanged,overdue=false,onTotalChange,onOverdueChange,onLoadingChange,onLoaded,onActionSaved}:{staffId?:string;onActionSaved?:(action:UndoableLeadAction)=>void;onLoadingChange?:(loading:boolean)=>void;onLoaded?:(loadedAt:number)=>void;overdue?:boolean;onTotalChange?:(total:number|null)=>void;onOverdueChange?:(value:boolean)=>void;onChanged?:()=>void;mode?:"leads"|"inquiries";finishedCall?:{customerId:string;requestId:string;callId:string}|null;onSelect:(contact:VoiceDirectoryContact)=>void;busy:boolean;revision:number}){
 const [selectedStatus,setStatus]=useState("all"),[age,setAge]=useState("all"),[sort,setSort]=useState("priority"),[refresh,setRefresh]=useState(0),[offset,setOffset]=useState(0);
 const [data,setData]=useState<{results:VoiceHotLead[];nextOffset:number|null;total:number}|null>(null);
 useEffect(()=>{onTotalChange?.(data?.total??null);},[data,onTotalChange]);
 const [loading,setLoading]=useState(false),[error,setError]=useState("");
 const [ignored,setIgnored]=useState(false),[savingId,setSavingId]=useState<string|null>(null);
 useEffect(()=>{onLoadingChange?.(loading);return()=>onLoadingChange?.(false);},[loading,onLoadingChange]);
 const ignoreDialog=useRef<HTMLDialogElement>(null),[pendingIgnore,setPendingIgnore]=useState<VoiceHotLead|null>(null);
 const filterToolbar=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const closeOutside=(event:Event)=>{filterToolbar.current?.querySelectorAll<HTMLDetailsElement>("details[open]").forEach(menu=>{if(!menu.contains(event.target as Node))menu.open=false;});};
  document.addEventListener("pointerdown",closeOutside);document.addEventListener("focusin",closeOutside);
  return()=>{document.removeEventListener("pointerdown",closeOutside);document.removeEventListener("focusin",closeOutside);};
 },[]);
 const canViewFabienne=canViewFabienneCommission(staffId)&&staffId!==COMMISSION_STAFF;
 const status=selectedStatus==="fabienne_called_today"&&!canViewFabienne?"called_today":selectedStatus;
 const fabienneCalledToday=status==="fabienne_called_today";
 const todayOffers=status.startsWith("offers_"),calledToday=status==="called_today"||fabienneCalledToday;
 const callStaffId=calledToday?(fabienneCalledToday?COMMISSION_STAFF:staffId):null;
 useEffect(()=>{if(!canViewFabienne&&selectedStatus==="fabienne_called_today")setStatus("called_today");},[canViewFabienne,selectedStatus]);
 useEffect(()=>{setOffset(0);},[staffId]);
 const title=mode==="inquiries"?"Anfragen":"Leads & Reminder";
 const dailyScope=mode==='leads'&&!calledToday&&!ignored&&!todayOffers&&status==='all'&&age==='all'&&sort==='priority';
 const [showAll,setShowAll]=useState(false),[daily,setDaily]=useState<DailyList|null>(null);
 type Review={active:DailyList|null;version:number;job:null|{id:string;status:string;autoApplyAt?:string|null;done:number;total:number;startedAt:string;finishedAt:string|null;error:string|null}};
 const [review,setReview]=useState<Review|null>(null),[reviewSaving,setReviewSaving]=useState(false);
 const appliedVersion=useRef(-1);
 async function reviewAction(action:string){
  if(reviewSaving||((action==='apply'||action==='fill')&&busyRef.current))return;
  setReviewSaving(true);setError('');
  try{
   const response=await fetch('/api/ops/voice-copilot/daily-review',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action,jobId:review?.job?.id})});
   const next=await readPhoneCentralResponse<Review>(response,'Prüfung konnte nicht aktualisiert werden.');
   setReview(next);
   if(action==='apply'||action==='fill')setRefresh(n=>n+1);
  }catch(e){setError(e instanceof Error?e.message:'Prüfung nicht verfügbar.');}
  finally{setReviewSaving(false);}
 }
 useEffect(()=>{
  if(!dailyScope)return;
  const controller=new AbortController();let pending=false;
  async function poll(){
   if(pending)return;pending=true;
   try{
    const response=await fetch('/api/ops/voice-copilot/daily-review',{cache:'no-store',signal:controller.signal});
    const next=await readPhoneCentralResponse<Review>(response,'Prüfstatus konnte nicht geladen werden.');
    if(controller.signal.aborted)return;
    setReview(next);
    if(appliedVersion.current>=0&&next.version!==appliedVersion.current){
     if(busyRef.current)deferred.current=true;
     else loadRef.current?.();
    }
   }catch{if(!controller.signal.aborted)setError('Prüfstatus momentan nicht erreichbar. Die Prüfung läuft serverseitig weiter.');}
   finally{pending=false;}
  }
  void poll();const timer=setInterval(()=>void poll(),5000);
  return()=>{clearInterval(timer);controller.abort();};
 },[dailyScope]);
 const busyRef=useRef(busy),deferred=useRef(false);
 const loadRef=useRef<(()=>void)|null>(null);
 busyRef.current=busy;
 useEffect(()=>{if(!busy&&deferred.current){deferred.current=false;loadRef.current?.();}},[busy]);
 const shown=dailyScope&&!showAll?(daily&&data?visibleDailyLeads(daily,data.results):[]):data?.results||[];

 useEffect(()=>{
  const controller=new AbortController();
  let inFlight=false;
  async function load(background=false){
   if(inFlight||controller.signal.aborted)return;
   if(busyRef.current){deferred.current=true;return;}
   if(calledToday&&!callStaffId){setData(null);setLoading(false);setError("Bitte einen Mitarbeiter auswählen.");return;}
   inFlight=true;
   if(!background){setLoading(true);setError("");}
   try{
    const response=await fetch("/api/ops/voice-copilot/hot-leads?"+new URLSearchParams({filter:calledToday?"called_today":mode==="inquiries"?(overdue?"inquiries_overdue":"inquiries"):(ignored?"ignored":calledToday?"called_today":todayOffers?status:"today"),status:calledToday?"all":mode==="inquiries"?"inquiry":(ignored||todayOffers||calledToday?"all":status),sort:mode==="inquiries"?"newest":sort,age:mode==="inquiries"?"all":age,offset:String(offset),...(dailyScope?{workset:"1"}:{}),...(calledToday?{staffId:callStaffId!}:{})}),{cache:"no-store",signal:controller.signal});
    const result=await readPhoneCentralResponse<NonNullable<typeof data>&{review?:Review}>(response,"Liste konnte nicht aktualisiert werden. Bitte erneut versuchen.");
    if(!controller.signal.aborted){
     if(busyRef.current){deferred.current=true;return;}
     setError('');
     if(dailyScope){
      if(!result.review?.active)throw Error('Zentrale Tagesliste konnte nicht geladen werden.');
      setDaily(result.review.active);setReview(result.review);appliedVersion.current=result.review.version;
     }
     setData(result);onLoaded?.(Date.now());
    }
   }catch(e){if(!controller.signal.aborted){setError(e instanceof Error?e.message:"Liste konnte nicht aktualisiert werden.");}}
   finally{inFlight=false;if(!background&&!controller.signal.aborted)setLoading(false);}
  }
  loadRef.current=()=>void load();
  void load();
  // Refresh only this list: never reset the selected customer, notes or phone state.
  const timer=setInterval(()=>{
   if(mode==="inquiries")void load(true);
  },mode==="inquiries"?600_000:15_000);
  return ()=>{clearInterval(timer);controller.abort();};
 },[status,sort,age,offset,refresh,revision,mode,overdue,todayOffers,ignored,calledToday,callStaffId,onLoaded,dailyScope]);
 const statusOptions=mode==="inquiries"?{all:"Offene Anfragen",called_today:"Heute angerufen",...(canViewFabienne?{fabienne_called_today:"Heute von Fabienne angerufen"}:{})}:{all:"Alle",inquiry:"Anfrage",offer:"Angebot",reminder:"Reminder",offers_today:"Heute verschickte Angebote",offers_3days:"Versendet: letzte 3 Tage",offers_7days:"Versendet: letzte 7 Tage",called_today:"Heute angerufen",...(canViewFabienne?{fabienne_called_today:"Heute von Fabienne angerufen"}:{}),ignored:"Ignorierte"};
 const sortOptions={priority:"Empfohlene Reihenfolge",overdue:"Fälligkeit",amount:"Betrag",sent:"Angebotsversand"};
 async function complete(lead:VoiceHotLead,status:'ignored'|'active'){
  if(savingId)return;setSavingId(lead.id);setError('');
  const actionId=crypto.randomUUID();
  try{await readPhoneCentralResponse(await fetch('/api/ops/voice-copilot/hot-leads',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:lead.id,customerId:lead.customerId,status,sourceAt:lead.sourceAt,revision:lead.revision,stage:lead.stage,capturedAt:new Date().toISOString(),actionId,dueDate:null,dueAt:null})}),'Speichern fehlgeschlagen.');onActionSaved?.({actionId,customer:lead.company||lead.displayName||'Kontakt'});setOffset(0);if(onChanged)onChanged();else setRefresh(n=>n+1);ignoreDialog.current?.close();setPendingIgnore(null);}catch(e){setError(e instanceof Error?e.message:'Speichern fehlgeschlagen.');}finally{setSavingId(null);}
 }
 return <section aria-label={title} className={styles.hotLeads}>
  <div ref={filterToolbar} className={styles.leadToolbar}>
   <details name={`voice-${mode}-filter`} className={styles.leadMenu} onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus();}}}>
    <summary title={statusOptions[status as keyof typeof statusOptions]}><SlidersHorizontal size={14}/><span>{statusOptions[status as keyof typeof statusOptions]}</span><ChevronDown size={12}/></summary>
    <div className={styles.leadMenuOptions} aria-label="Status filtern">{Object.entries(statusOptions).map(([value,label])=><button type="button" key={value} disabled={busy} aria-pressed={status===value} onClick={e=>{setStatus(value);setIgnored(value==='ignored');if(value.startsWith('offers_')){setSort('sent');setAge('all');}if(value==='ignored'||value==='called_today'||value==='fabienne_called_today')setAge('all');if(value==='all'){setSort('priority');setAge('all');}setOffset(0);e.currentTarget.closest('details')?.removeAttribute('open');}}>{label}</button>)}</div>
   </details>
   {mode==="inquiries"&&onOverdueChange&&<label className={styles.overdueToggle} title="Heute und die drei vorherigen Kalendertage · noch unbearbeitete Anfragen"><input type="checkbox" aria-label="Überfällige Anfragen anzeigen" checked={overdue} onChange={e=>onOverdueChange(e.target.checked)}/><span>+ 3 Tage</span></label>}
   {calledToday?<span className={styles.leadPlanningHint}>Neueste Anrufe zuerst</span>:mode==='leads'?<>
   <details name={`voice-${mode}-filter`} className={styles.leadMenu} onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus();}}}>
    <summary title={sortOptions[sort as keyof typeof sortOptions]}><ArrowDownWideNarrow size={14}/><span>{sortOptions[sort as keyof typeof sortOptions]}</span><ChevronDown size={12}/></summary>
    <div className={styles.leadMenuOptions} aria-label="Sortieren">{Object.entries(sortOptions).map(([value,label])=><button type="button" key={value} disabled={busy} aria-pressed={sort===value} onClick={e=>{setSort(value);setOffset(0);e.currentTarget.closest('details')?.removeAttribute('open');}}>{label}{value==='overdue'?' · älteste zuerst':value==='sent'?' · neueste zuerst':value==='priority'?'':' · absteigend'}</button>)}</div>
   </details>
   <details name={`voice-${mode}-filter`} className={styles.leadMenu} onKeyDown={e=>{if(e.key==='Escape'){e.currentTarget.open=false;e.currentTarget.querySelector('summary')?.focus();}}}>
    <summary title="Alter ab bestätigtem Angebotsversand"><span>{age==='all'?'Angebotsalter':`≤ ${age} ${age==='1'?'Tag':'Tage'}`}</span><ChevronDown size={12}/></summary>
    <div className={styles.leadMenuOptions} aria-label="Angebotsalter filtern">{['all','1','3','5','7','14','30','60','90'].map(value=><button type="button" key={value} disabled={busy} aria-pressed={age===value} onClick={e=>{setAge(value);setOffset(0);e.currentTarget.closest('details')?.removeAttribute('open');}}>{value==='all'?'Alle':`Bis ${value} ${value==='1'?'Tag':'Tage'}`}</button>)}</div>
   </details>
   </>:null}
  </div>
  {error?<p role="alert" className={styles.searchError}>{error}</p>:null}
  <div className={styles.leadCount}><span role="status">{data?(dailyScope&&!showAll&&daily?`${daily.ids.length} von 20 Leads für heute${daily.callbacks.length?` + ${daily.callbacks.length} vereinbarte Rückrufe`:""}`:data.total+(calledToday?" heute angerufene Vorgänge":mode==="inquiries"?" offene Anfragen":ignored?" ignorierte Einträge":todayOffers?" anzurufende Angebote":" fällige Einträge")):""}</span></div>
  {!loading&&data&&!shown.length?<p>{calledToday?"Heute noch keine Anrufe für diesen Mitarbeiter erfasst.":dailyScope&&!showAll?"Deine Tagesliste ist leer. Neue Leads kommen erst mit „Auf 20 auffüllen“ oder mit einer bewusst übernommenen neuen Tagesliste hinzu.":"Keine offenen Einträge für diese Filter."}</p>:null}
  <div className={styles.leadResults}>{shown.map(lead=><article key={lead.id} className={styles.leadCard}>
   <LeadStages lead={lead}/>
   <div className={styles.result}>{mode==="leads"?<span className={styles.leadVisual}><LeadPreview lead={lead}/><LeadScore lead={lead}/></span>:<LeadPreview lead={lead}/>}<div className={styles.resultContent}><button type="button" className={styles.leadContact} disabled={busy} onClick={()=>onSelect(lead)}><span className={styles.leadHeading}><strong>{lead.displayName||lead.company||"Kontakt"}</strong>{lead.segment?<small className={styles.leadBadge}>{lead.segment}</small>:null}</span>{lead.company&&lead.company!==lead.displayName?<span>{lead.company}</span>:null}<span>{lead.requestTitle}</span><span>{lead.phone||"Rufnummer fehlt"}</span><span>{lead.email}</span></button><div className={styles.leadAmountInfo}>{leadAmount(lead)?<strong>{lead.offerNumber?"Angebot "+lead.offerNumber+": ":"Anfrage: "}{leadAmount(lead)}</strong>:<span>Einordnung</span>}<LeadInfo lead={lead}/></div>{mode==="inquiries"?<><span>Anfrage eingegangen{lead.requestCreatedAt?<> am <time dateTime={lead.requestCreatedAt}>{new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin"}).format(new Date(lead.requestCreatedAt))}</time></>:null}</span>{lead.reasons.filter(reason=>reason!=="Anfrage eingegangen").length?<span>{lead.reasons.filter(reason=>reason!=="Anfrage eingegangen").join(" · ")}</span>:null}</>:<>{lead.latestSentAt||lead.firstSentAt?<span>Angebot gesendet am (<time dateTime={lead.latestSentAt||lead.firstSentAt!}>{new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:false}).format(new Date(lead.latestSentAt||lead.firstSentAt!))} Uhr</time>)</span>:lead.requestCreatedAt?<span>Anfrage vom <time dateTime={lead.requestCreatedAt}>{new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin"}).format(new Date(lead.requestCreatedAt))}</time></span>:null}{lead.reasons.filter(reason=>reason!=="Erstes Angebot gesendet").length?<span>{lead.reasons.filter(reason=>reason!=="Erstes Angebot gesendet").join(" · ")}</span>:null}</>}</div></div>
   {calledToday&&lead.calledAt?<p className={styles.leadPlanningHint}>Angerufen um <time dateTime={lead.calledAt}>{new Intl.DateTimeFormat("de-DE",{timeZone:"Europe/Berlin",hour:"2-digit",minute:"2-digit"}).format(new Date(lead.calledAt))}</time></p>:null}
   {lead.listStatus==='scheduled'||lead.dueAt?<p className={styles.leadAppointment} data-kind={lead.callbackKind||'unknown'}>{appointmentText(lead)}</p>:null}
   {calledToday?null:ignored?<div className={styles.leadActions}><button type="button" disabled={busy||savingId!==null} onClick={()=>void complete(lead,'active')}>Wieder aufnehmen</button></div>:<div className={styles.leadActions}><button type="button" disabled={busy||savingId!==null} onClick={()=>{setPendingIgnore(lead);setError('');ignoreDialog.current?.showModal();}}>Ignorieren</button></div>}
   {lead.offerViews!=null||lead.intelligence?.industry||lead.intelligence?.previousOrders||lead.intelligence?.previousRequests||lead.buyer?.label||lead.buyer?.highPotential?<div className={styles.leadLabels} aria-label="Kundeneinordnung">{lead.offerViews!=null?<span className={styles.leadLabel}>{lead.offerViews}× Angebot geöffnet</span>:null}{lead.intelligence?.industry?<span className={styles.leadLabel} title={lead.intelligence.researchStatus==="Manuell bestätigt"?"Manuell bestätigte Branche":"KI-Einordnung aus Domain-Recherche; Belege im Info-Icon"}>{lead.intelligence.industry}</span>:lead.buyer?.label?<span className={styles.leadLabel} title={lead.buyer.confirmed?"Bestätigte Kundeneinordnung":"Branchenhinweis aus dem Firmennamen; nicht bestätigt"}>{lead.buyer.label}</span>:null}{(lead.intelligence?.previousOrders||0)>0?<span className={styles.leadLabel} title="Für diesen Kunden ist mindestens eine frühere Bestellung vor dieser Anfrage belegt.">Bestehender Kunde</span>:(lead.intelligence?.previousRequests||0)>0?<span className={styles.leadLabel} title="Dieser Kunde hat vor diesem Vorgang bereits bei uns angefragt. Ein früherer Kauf ist damit nicht belegt.">Schon angefragt</span>:null}{lead.buyer?.highPotential?<span className={styles.leadLabel}>Folgegeschäft-Potenzial</span>:null}</div>:null}
  </article>)}</div>
  {!dailyScope&&data&&data.total>30?<div className={styles.leadActions}><button type="button" disabled={busy||loading||offset===0} onClick={()=>setOffset(Math.max(0,offset-30))}>Zurück</button><button type="button" disabled={busy||loading||data.nextOffset===null} onClick={()=>setOffset(data.nextOffset!)}>Weitere Leads</button></div>:null}
  {calledToday?<p className={styles.leadPlanningHint}>{fabienneCalledToday?"Anrufe von Fabienne":"Anrufe des ausgewählten Mitarbeiters"} · neueste zuerst. Manuell bestätigte Handy-Anrufe sind enthalten.</p>:null}
  {mode==='leads'&&!calledToday&&!ignored&&!todayOffers&&sort==='priority'?<p className={styles.leadPlanningHint}>Vereinbarte Rückrufe zuerst, danach Prioritätspunkte aus aktueller Angebotsaktivität, Warenwert, Segment, belegtem Kundeninteresse und Abschlusszeitpunkt. Die Tagesliste bleibt bis zur nächsten Übernahme stabil. „Nicht erreicht“ gibt keine Zusatzpunkte.</p>:null}
  {todayOffers?<p className={styles.leadPlanningHint}>Nach letztem bestätigten Versand · Zeitraum einschließlich heute. Bereits erledigte, ignorierte und später vorgemerkte Anrufe sind ausgeblendet.</p>:null}
 {dailyScope&&data&&daily?<div className={styles.leadActions}>
  {!showAll&&daily.ids.length<20?<button type="button" disabled={busy||loading} onClick={()=>void reviewAction('fill')}>Auf 20 auffüllen</button>:null}
  <button type="button" disabled={busy||loading} onClick={()=>setShowAll(value=>!value)}>{showAll?'Zur Tagesliste':`Alle anzeigen (${data.total})`}</button>
 </div>:null}
 {dailyScope?<section className={styles.dailyReview} aria-label="Gemeinsame Tageslistenprüfung">
  <strong>Tagesliste für alle</strong>
  <p>Morgens ab 07:30 Uhr prüfen, ab 08:00 Uhr automatisch übernehmen, sobald alles geprüft ist. Manuelle Prüfungen übernimmst du selbst. Während eines Telefonats bleibt deine Ansicht stabil.</p>
  {review?.job?.status==='checking'?<>
   <p role="status">{review.job.total?review.job.done+' von '+review.job.total+' Vorgängen geprüft':'Aktuelle Vorgänge werden geladen …'}</p>
   <progress aria-label="Prüffortschritt" value={review.job.done} max={review.job.total||1}/>
   <p>Du kannst normal weiterarbeiten. Auch nach Neuladen bleibt der Fortschritt erhalten.</p>
  </>:null}
  {review?.job?.finishedAt?<p>Prüfung abgeschlossen in {Math.max(1,Math.round((Date.parse(review.job.finishedAt)-Date.parse(review.job.startedAt))/1000))} Sekunden · {review.job.done} Vorgänge geprüft.</p>:null}
  {review?.job?.error?<p role="alert">{review.job.error}</p>:null}
  <div className={styles.leadActions}>
   {review?.job?.status==='ready'&&review.job.autoApplyAt?<p role="status">Morgenliste fertig · automatische Übernahme ab 08:00 Uhr.</p>
    :review?.job?.status==='ready'?<button type="button" disabled={busy||reviewSaving} onClick={()=>void reviewAction('apply')}>Neue Tagesliste übernehmen</button>
    :review?.job?.status==='failed'?<button type="button" disabled={reviewSaving} onClick={()=>void reviewAction('retry')}>Prüfung fortsetzen</button>
    :<button type="button" disabled={reviewSaving||review?.job?.status==='checking'} onClick={()=>void reviewAction('start')}>{review?.job?.status==='checking'?'Prüfung läuft …':'Tagesliste neu prüfen'}</button>}
  </div>
  {busy&&review?.job?.status==='ready'&&!review.job.autoApplyAt?<p>Übernahme nach dem Telefonat möglich.</p>:null}
 </section>:null}
 <dialog ref={ignoreDialog} className={styles.leadConfirm} aria-label="Vorgang ignorieren" onCancel={e=>{if(savingId)e.preventDefault();else setPendingIgnore(null);}}>
  <h3>Vorgang ignorieren?</h3><p>{pendingIgnore?.company||pendingIgnore?.displayName||"Dieser Vorgang"} wird aus der aktiven Liste ausgeblendet. Du kannst den Vorgang unter „Ignorierte“ wieder aufnehmen. Der Kunde bleibt gespeichert.</p>
  {error?<p role="alert">{error}</p>:null}
  <div className={styles.leadActions}><button type="button" autoFocus disabled={savingId!==null} onClick={()=>{ignoreDialog.current?.close();setPendingIgnore(null);}}>Abbrechen</button><button type="button" disabled={busy||savingId!==null||!pendingIgnore} onClick={()=>{if(pendingIgnore)void complete(pendingIgnore,'ignored');}}>Ja, ignorieren</button></div>
 </dialog>
 </section>;
}

export function LeadPlanner({customerId,requestId,offerId,revision,callStartedAt,onRecorded,onSaved,onLeadChange,compact=false,onActionSaved}:{onActionSaved?:(action:UndoableLeadAction)=>void;compact?:boolean;offerId?:string|null;customerId:string;requestId:string;revision:number;callStartedAt:string|null;onRecorded:()=>void;onSaved:()=>void;onLeadChange?:(lead:VoiceHotLead|null)=>void}){
 const [lead,setLead]=useState<VoiceHotLead|null>(null),[error,setError]=useState(''),[notice,setNotice]=useState(''),[saving,setSaving]=useState(false),[refresh,setRefresh]=useState(0);
 useEffect(()=>{onLeadChange?.(lead);},[lead,onLeadChange]);
 const [date,setDate]=useState(''),[time,setTime]=useState(''),[agreementChannel,setAgreementChannel]=useState(''),[agreementEvidence,setAgreementEvidence]=useState('');
 const frozen=useRef<(Pick<VoiceHotLead,'stage'|'capturedAt'> & {baseline:VoiceHotLead['stage']})|null>(null);
 const confirm=useRef<HTMLDialogElement>(null),ignoreMissed=useRef(false);
 const missed=useRef<HTMLDialogElement>(null),callbackDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{setLead(null);setAgreementChannel('');setAgreementEvidence('');frozen.current=null;setError('');setNotice('');callbackDialog.current?.close();missed.current?.close();confirm.current?.close();},[customerId,requestId,offerId]);
 useEffect(()=>{if(callStartedAt&&lead){const baseline=frozen.current?.capturedAt===callStartedAt?frozen.current.baseline:lead.stage;frozen.current={stage:stageAtCallStart(baseline,lead.firstSentAt,callStartedAt),baseline,capturedAt:callStartedAt};}},[callStartedAt,lead]);
 useEffect(()=>{
  const controller=new AbortController();
  void fetch('/api/ops/voice-copilot/hot-leads?'+new URLSearchParams({customerIds:customerId,...(offerId?{offerId}:{})}),{cache:'no-store',signal:controller.signal})
   .then(r=>readPhoneCentralResponse<{results:VoiceHotLead[]}>(r,'Anrufplanung konnte nicht geladen werden.'))
   .then(r=>{if(!controller.signal.aborted)setLead(r.results.find(x=>x.requestId===requestId||x.id===requestId)??null);})
   .catch(e=>{if(!controller.signal.aborted){setLead(null);setError(e.message);}});
  return()=>controller.abort();
 },[customerId,requestId,offerId,revision,refresh]);
 async function save(status:'reached'|'not_reached'|'scheduled'|'ignored'|'no_followup'|'active',day:string|null=null,clock='',followup?:'scheduled'|'ignored',callback=false,agreement=false){
  if(!lead||saving)return;setSaving(true);setError('');setNotice('');
  const actionId=crypto.randomUUID();
  try{
   const captured=!callback&&(status==='reached'||status==='not_reached')?frozen.current:null;
   const dueAt=day&&clock?Temporal.ZonedDateTime.from(`${day}T${clock}[Europe/Berlin]`,{disambiguation:'reject'}).toInstant().toString():null;
   const result=await readPhoneCentralResponse<{state?:{alreadySaved?:boolean;status?:string}}>(await fetch('/api/ops/voice-copilot/hot-leads',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({...(agreement&&agreementChannel?{agreementChannel,agreementEvidence}:{}),...(callback?{action:'received_callback'}:{}),id:lead.id,customerId:lead.customerId,offerId:lead.offerId,status,sourceAt:lead.sourceAt,revision:lead.revision,stage:captured?.stage??lead.stage,capturedAt:captured?.capturedAt??new Date().toISOString(),actionId,followup,dueDate:day,dueAt})}),'Speichern fehlgeschlagen. Bitte aktualisieren.');
   if(!result.state?.alreadySaved)onActionSaved?.({actionId,customer:lead.company||lead.displayName||'Kontakt'});
   if(['reached','not_reached','ignored','no_followup'].includes(status)){frozen.current=null;onRecorded();}
   missed.current?.close();confirm.current?.close();callbackDialog.current?.close();
   setNotice(callback?(result.state?.status==='scheduled'?'Rückruf gespeichert. Der separat geplante Anruf bleibt bestehen.':'Rückruf gespeichert. Erreicht – der erneute Anrufversuch ist erledigt.'):followup==='scheduled'?`Nicht erreicht · Wiedervorlage: ${day}`:followup==='ignored'?'Nicht erreicht · Vorgang ignoriert.':status==='scheduled'?`Wiedervorlage: ${day}${clock?' um '+clock:''}`:status==='ignored'?'Aus Leads & Reminder entfernt. Im Verzeichnis weiterhin vorhanden.':status==='not_reached'?'Nicht erreicht gespeichert. Bitte nächsten Versuch planen.':status==='reached'?'Erreicht gespeichert. Aus der aktuellen Anrufliste entfernt.':status==='active'?'Wieder aufgenommen.':'Kein weiterer Anruf geplant.');
   setRefresh(n=>n+1);onSaved();
  }catch(e){setError(e instanceof Error?e.message:'Speichern fehlgeschlagen.');setRefresh(n=>n+1);}finally{setSaving(false);}
 }
 if(!lead)return error?<p role="alert">{error}</p>:null;
 if(!lead.canSchedule)return lead.purchaseCompleted?<p className={styles.leadPlanningHint} role="status">Bereits gekauft – Nachfassen abgeschlossen</p>:null;
 const removed=['ignored','no_followup'].includes(lead.listStatus||'');
 const outcomes = <div className={styles.leadActions}><button type="button" disabled={saving} title="Speichert den Anruf als erreicht und entfernt den Kontakt aus der aktuellen Anrufliste. Einen weiteren Anruf kannst du separat planen." onClick={()=>void save('reached')}>Erreicht</button><button type="button" disabled={saving} title="Nicht erreicht: Erinnerung wählen oder Vorgang ignorieren." onClick={()=>missed.current?.showModal()}>Nicht erreicht</button></div>;
 return <section className={styles.leadPlanner} aria-label="Nächsten Anruf planen">{compact && !removed && outcomes}{compact&&error?<p role="alert" className={styles.searchError}>{error}</p>:null}{compact&&notice?<p role="status">{notice}</p>:null}{lead.canReceiveCallback?<button type="button" className={styles.button} disabled={saving} onClick={()=>callbackDialog.current?.showModal()}>Rückruf erhalten</button>:null}<details><summary className={styles.leadPlannerHead}>Nächsten Anruf planen<ChevronDown size={16}/></summary><LeadStages lead={lead}/>
 {!compact&&error?<p role="alert" className={styles.searchError}>{error}</p>:null}{!compact&&notice?<p role="status">{notice}</p>:null}
 {removed?<button type="button" className={styles.button} disabled={saving} onClick={()=>void save('active')}>Wieder in Leads & Reminder aufnehmen</button>:<>
 {!compact && outcomes}
 {lead.needsPlanning?<p className={styles.leadPlanningHint}>Nächsten Versuch planen:</p>:null}
 <div className={`${styles.leadActions} ${styles.leadQuickDays}`} aria-label="Wiedervorlage in Kalendertagen"><small>Ohne Kundenabsprache · in Tagen</small>{[1,2,3,4,5,6,7].map(n=><button key={n} type="button" title={n===1?"Morgen (Europe/Berlin)":`In ${n} Kalendertagen (Europe/Berlin)`} disabled={saving} onClick={()=>void save('scheduled',shiftLeadDate(berlinDate(),n))}>+{n}</button>)}</div>
 <div className={styles.leadAgreement}><label>Art der Planung<select value={agreementChannel} onChange={e=>setAgreementChannel(e.target.value)}><option value="">Wiedervorlage ohne Kundenabsprache</option><option value="phone">Rückruf vereinbart · Telefon</option><option value="email">Rückruf vereinbart · E-Mail</option><option value="note">Rückruf vereinbart · Notiz</option></select></label>{agreementChannel?<label>Kundenabsprache dokumentieren<textarea required minLength={5} maxLength={1000} value={agreementEvidence} onChange={e=>setAgreementEvidence(e.target.value)} placeholder="Wann und was wurde vereinbart? Bei E-Mail oder Notiz bitte Datum und Bezug angeben."/></label>:null}</div>
 <form className={styles.leadCalendar} onSubmit={e=>{e.preventDefault();void save('scheduled',date,time,undefined,false,true);}}><label>Datum<input type="date" required min={berlinDate()} value={date} onChange={e=>setDate(e.target.value)}/></label><label>Uhrzeit (optional)<input type="time" value={time} onChange={e=>setTime(e.target.value)}/></label><button className={styles.button} disabled={saving||!date||!!agreementChannel&&agreementEvidence.trim().length<5}>Planen</button></form>
 <div className={`${styles.leadActions} ${styles.leadDismissActions}`}><button type="button" disabled={saving} onClick={()=>void save('no_followup')}>Kein weiterer Anruf</button><button type="button" disabled={saving} onClick={()=>{ignoreMissed.current=false;confirm.current?.showModal();}}>Ignorieren</button></div>

 </>}
 </details>
 <dialog ref={confirm} className={styles.leadConfirm} aria-label="Vorgang ignorieren" onCancel={e=>{if(saving)e.preventDefault();}}>
  <h3>Vorgang ignorieren?</h3><p>Dieser Vorgang wird aus der aktiven Liste ausgeblendet. Du kannst ihn unter „Ignorierte“ wieder aufnehmen. Der Kunde bleibt gespeichert.</p>
  {error?<p role="alert">{error}</p>:null}
  <div className={styles.leadActions}><button type="button" autoFocus disabled={saving} onClick={()=>confirm.current?.close()}>Abbrechen</button><button type="button" disabled={saving} onClick={()=>void (ignoreMissed.current?save('not_reached',null,'','ignored'):save('ignored'))}>Ja, ignorieren</button></div>
 </dialog>
 <dialog ref={callbackDialog} className={styles.leadConfirm} aria-label="Rückruf erhalten" onCancel={e=>{if(saving)e.preventDefault();}}>
  <h3>Rückruf erhalten</h3><p>Hat das Gespräch mit dem Kunden stattgefunden?</p>
  <p>Der Kunde wird als erreicht markiert. Die Erinnerung für den erfolglosen Anruf wird erledigt. Ein separat geplanter Termin bleibt bestehen.</p>
  {error?<p role="alert">{error}</p>:null}
  <div className={styles.leadActions}><button type="button" autoFocus disabled={saving} onClick={()=>callbackDialog.current?.close()}>Abbrechen</button><button type="button" disabled={saving} onClick={()=>void save('reached',null,'',undefined,true)}>Ja, Gespräch hat stattgefunden</button></div>
 </dialog>
 <dialog ref={missed} className={styles.leadConfirm} aria-label="Nicht erreicht – Wiedervorlage" onCancel={e=>{if(saving)e.preventDefault();}}>
  <h3>Nicht erreicht</h3><p>Wann möchtest du es erneut versuchen?</p>
  {error?<p role="alert">{error}</p>:null}
  <div className={styles.leadActions}>{[1,2,3,7,14,30].map(n=><button type="button" key={n} disabled={saving} onClick={()=>void save('not_reached',shiftLeadDate(berlinDate(),n),'','scheduled')}>{n===1?'In 1 Tag':`In ${n} Tagen`}</button>)}</div>
  <div className={styles.leadActions}><button type="button" disabled={saving} onClick={()=>{ignoreMissed.current=true;confirm.current?.showModal();}}>Ignorieren</button><button type="button" disabled={saving} onClick={()=>missed.current?.close()}>Abbrechen</button></div>
 </dialog>
 </section>;
}
