"use client";
import {useEffect,useRef,useState} from "react";
import {COMMISSION_STAFF,canViewFabienneCommission,commissionTotal} from "@/lib/ops/voice-commission";
import {ArrowUpRight, ChevronDown, CircleAlert, Target, Wallet, X} from "lucide-react";
import styles from "./commission-panel.module.css";
type Data={month:string;signNetCents:number;extrasNetCents:number;creditedOffers:number;reviewOffers:number;commission:{totalCents:number;signCents:number;extraCents:number};tiers:[number,number][];nextGoal:number|null;callCoverage:{totalRequests:number;calledRequests:number;allCalledRequests:number;manuallyConfirmedRequests:number;percent:number};updatedAt:string};
const money=(cents:number)=>new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR"}).format(cents/100);
function CommissionPlanner() {
 const [sign,setSign]=useState("60000"),[extras,setExtras]=useState("5000");
 const cents=(value:string)=>{const amount=Number(value);return value.trim()!==""&&Number.isFinite(amount)&&amount>=0&&amount<=1000000000?Math.round(amount*100):null;};
 const signCents=cents(sign),extrasCents=cents(extras);
 const result=signCents!==null&&extrasCents!==null?commissionTotal(signCents,extrasCents):null;
 return <section className={styles.planner} aria-labelledby="commission-planner">
  <div className={styles.sectionHeading}><h3 id="commission-planner">Deine Provision planen</h3><span>Beispielrechnung</span></div>
  <p className={styles.tableHint}>Monatliche Netto-Umsätze frei eingeben oder mit den Pfeilen um 5.000 € ändern.</p>
  <div className={styles.plannerGrid}>
   <div className={styles.plannerInputs}>{[{id:"sign",label:"Schildumsatz netto",value:sign,set:setSign},{id:"extras",label:"Zusatzoptionen & Versand netto",value:extras,set:setExtras}].map(field=><div key={field.id}>
    <label htmlFor={"commission-plan-"+field.id}>{field.label}</label>
    <div className={styles.plannerInput}><input id={"commission-plan-"+field.id} type="number" inputMode="decimal" min="0" max="1000000000" step="5000" value={field.value} onChange={event=>field.set(event.target.value)} aria-invalid={cents(field.value)===null} aria-describedby="commission-plan-hint"/><span>€</span>
     <div><button type="button" aria-label={field.label+" um 5.000 Euro erhöhen"} disabled={cents(field.value)===null||Number(field.value)>=1000000000} onClick={()=>field.set(String(Math.min(1000000000,Number(field.value)+5000)))}>↑</button><button type="button" aria-label={field.label+" um 5.000 Euro senken"} disabled={cents(field.value)===null||Number(field.value)<=0} onClick={()=>field.set(String(Math.max(0,Number(field.value)-5000)))}>↓</button></div>
    </div>
   </div>)}</div>
   <div className={styles.planResult} role="status" aria-live="polite" aria-label="Beispielprovision">
    <span className={styles.cardLabel}>Voraussichtliche Provision · brutto</span>
    <strong className={styles.planAmount}>{result?money(result.totalCents):"–"}</strong>
    {result?<div className={styles.breakdown}><span>Schilder <b>{money(result.signCents)}</b></span><span>Zusatzoptionen & Versand <b>{money(result.extraCents)}</b></span></div>:<p>Bitte zwei gültige, nicht negative Beträge eingeben.</p>}
   </div>
  </div>
  <p id="commission-plan-hint" className={styles.planHint}>{signCents!==null&&signCents>=6000000?"1 % auf Zusatzoptionen & Versand freigeschaltet.":"1 % auf Zusatzoptionen & Versand erst ab 60.000 € Schildumsatz netto."} Die Schildprovision richtet sich nach der erreichten Stufe; Zwischenbeträge erhöhen sie nicht anteilig.</p>
  <p className={styles.planHint}>Es gelten die Bedingungen unten: nur zugeordnete, provisionsfähige Abschlüsse. Diese Beispielwerte verändern weder erfasste Umsätze noch die aktuelle Provision.</p>
 </section>;
}
export function CommissionPanel({staffId}:{staffId?:string}) {
 const dialog=useRef<HTMLDialogElement>(null);const [open,setOpen]=useState(false);const [data,setData]=useState<Data|null>(null);const [error,setError]=useState("");const [loading,setLoading]=useState(false);
 const allowed=canViewFabienneCommission(staffId);const own=staffId===COMMISSION_STAFF;
 useEffect(()=>{if(!allowed){dialog.current?.close();setOpen(false);setData(null);}},[allowed]);
 useEffect(()=>{
  if(!open||!allowed)return;
  let live=true;const controller=new AbortController();let running=false;
  const read=async()=>{if(running)return;running=true;setLoading(true);try {
   const response=await fetch("/api/ops/voice-phone/commission",{cache:"no-store",signal:controller.signal});
   const result=await response.json();if(!response.ok)throw new Error(result.error||"Provision derzeit nicht bestätigt.");
   if(live){setData(result);setError("");}
  }catch{if(live)setError("Die aktuelle Provision konnte nicht bestätigt werden. Bitte erneut öffnen.");}finally{running=false;if(live)setLoading(false);}};
  void read();const timer=setInterval(()=>void read(),30000);return()=>{live=false;controller.abort();clearInterval(timer);};
 },[open,allowed]);
 if(!allowed)return null;
 const currentTier=data?data.tiers.reduce((last,[revenue],i)=>data.signNetCents>=revenue*100?i:last,-1):-1;
 const month=data?new Intl.DateTimeFormat("de-DE",{month:"long",year:"numeric",timeZone:"Europe/Berlin"}).format(new Date(data.month+"-01T12:00:00Z")):"";
 const goalAmount=data?.tiers.find(([revenue])=>revenue===data.nextGoal)?.[1]??0;
 const progress=data?.nextGoal?Math.min(100,Math.max(0,data.signNetCents/(data.nextGoal*100)*100)):100;
 return <>
 <div className={styles.entry}>
  <button type="button" className={styles.trigger} onClick={()=>{dialog.current?.showModal();setOpen(true);}}>
   <Wallet size={18} aria-hidden="true"/><span>{own?"Meine Provision & Ziele":"Fabiennes Provision & Ziele"}</span><ArrowUpRight size={17} aria-hidden="true"/>
  </button>
 </div>
 <dialog ref={dialog} onClose={()=>setOpen(false)} aria-labelledby="commission-title" className={styles.dialog}>
  <header className={styles.header}>
   <div><p className={styles.eyebrow}>Telefonverkauf · {month||"Provision & Ziele"}</p><h2 id="commission-title">{own?"Deine Provision & Ziele":"Fabiennes Provision & Ziele"}</h2></div>
   <button type="button" className={styles.close} onClick={()=>dialog.current?.close()} aria-label="Provisionsansicht schließen"><X size={20} aria-hidden="true"/></button>
  </header>
  <div className={styles.body}>
   {loading&&!data&&<p role="status" className={styles.notice}>Provision wird geladen …</p>}
   {error&&<p role="alert" className={styles.notice}>{error}</p>}
   {data&&<>
    <div className={styles.overview}>
     <section className={styles.total} aria-label="Aktuelle Provision">
      <span className={styles.cardLabel}>Vorläufige Provision · brutto</span>
      <strong className={styles.amount}>{money(data.commission.totalCents)}</strong>
      <div className={styles.breakdown}><span>Schilder <b>{money(data.commission.signCents)}</b></span><span>Zubehör & Versand <b>{money(data.commission.extraCents)}</b></span></div>
     </section>
     <section className={styles.goal} aria-label="Nächste Provisionsstufe">
      <span className={styles.cardLabel}><Target size={16} aria-hidden="true"/>{data.nextGoal?"Nächste Provisionsstufe":"Höchste Stufe erreicht"}</span>
      {data.nextGoal?<><strong className={styles.goalAmount}>{money(data.nextGoal*100)}</strong><span className={styles.goalCaption}>Schildumsatz netto · {money(goalAmount*100)} Provision auf Schilder</span>
       <div className={styles.progress} role="progressbar" aria-label="Fortschritt zur nächsten Provisionsstufe" aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}><span style={{width:progress+"%"}}/></div>
       <div className={styles.goalRemaining}><span>Noch <b>{money(Math.max(0,data.nextGoal*100-data.signNetCents))}</b></span><b>{Math.round(progress)} %</b></div></>:<><strong className={styles.goalAmount}>Geschafft.</strong><p>Die höchste hinterlegte Zielmarke ist erreicht.</p></>}
     </section>
    </div>
    <section className={styles.coverage} aria-label="Anrufquote im aktuellen Monat">
     <div className={styles.sectionHeading}><h3>Anfragen · {month}</h3><span>{data.callCoverage.percent} % angerufen</span></div>
     <strong className={styles.coverageCount}>{data.callCoverage.calledRequests} von {data.callCoverage.totalRequests} Anfragen angerufen</strong>
     <div className={styles.progress} role="progressbar" aria-label="Anrufquote" aria-valuenow={data.callCoverage.percent} aria-valuemin={0} aria-valuemax={100}><span style={{width:data.callCoverage.percent+"%"}}/></div>
     <p>Neue Anfragen dieses Monats, von Fabienne angerufen. Jede Anfrage zählt einmal, auch bei mehreren Versuchen.</p>
     <p><b>{data.callCoverage.allCalledRequests} Anfragen insgesamt diesen Monat angerufen</b> · einschließlich älterer Vorgänge.</p>
     {data.callCoverage.manuallyConfirmedRequests>0&&<p className={styles.manualConfirmation}>{data.callCoverage.manuallyConfirmedRequests} davon manuell bestätigt · Ausnahme vom 01.12.2026</p>}
    </section>
    <dl className={styles.metrics}>
     <div><dt>Schildumsatz netto</dt><dd>{money(data.signNetCents)}</dd></div>
     <div><dt>Zubehör & Versand netto</dt><dd>{money(data.extrasNetCents)}</dd></div>
     <div><dt>Zugeordnete Abschlüsse</dt><dd>{data.creditedOffers}</dd></div>
    </dl>
    {data.reviewOffers>0&&<div className={styles.review} role="status"><CircleAlert size={18} aria-hidden="true"/><div><strong>{data.reviewOffers} {data.reviewOffers===1?"Abschluss noch in Prüfung":"Abschlüsse noch in Prüfung"}</strong><p>Zuordnung oder Betrag sind noch offen. Diese Abschlüsse sind nicht eingerechnet.</p></div></div>}
    <section aria-labelledby="commission-tiers">
     <div className={styles.sectionHeading}><h3 id="commission-tiers">Provisionsstufen</h3><span>{currentTier>=0?"Aktuelle Stufe markiert":"Erste Stufe ab "+money(data.tiers[0][0]*100)}</span></div>
     <p className={styles.tableHint}>Monatlicher Schildumsatz netto → gesamte Provision auf Schilder, brutto</p>
     <p className={styles.thresholdNote}><strong>Ab genau 60.000 € freigeschaltet:</strong> 1 % auf Zusatzoptionen und Versand. Die 0 € in der ersten Zeile betreffen nur Schilder; deren erste feste Provision beträgt 75 € ab 70.000 €.</p>
     <table className={styles.tiers}><thead><tr><th>Schildumsatz ab</th><th><span className={styles.srOnly}>Fortschritt und Zielmarken</span></th><th>Provision auf Schilder</th></tr></thead>
      <tbody>{data.tiers.map(([revenue,amount],i)=>{
       const current=i===currentTier, reached=data.signNetCents>=revenue*100, goal=[100000,150000,200000].includes(revenue);
       return <tr key={revenue} className={current?styles.current:reached?styles.reached:undefined} aria-current={current?"step":undefined}>
        <th scope="row">{money(revenue*100)}{current&&<span className={styles.badge}>Aktuell</span>}</th>
        <td><div className={styles.tierTrack}><span className={goal?styles.milestone:undefined} style={{width:(revenue/data.tiers[data.tiers.length-1][0]*100)+"%"}}/></div>{goal&&<span className={styles.goalTag}>Ziel</span>}</td>
        <td>{money(amount*100)}</td>
       </tr>;
      })}</tbody>
     </table>
    </section>
    <CommissionPlanner/>
    <details className={styles.rules}><summary>So wird die Provision berechnet<ChevronDown size={17} aria-hidden="true"/></summary><div>
     <p>Dezember 2026 ist der Testmonat. Es zählen Fabiennes bestätigte ausgehende Gespräche ab 1. Dezember: mindestens 60 Sekunden und eine Unterschrift innerhalb von 30 Tagen danach.</p>
     <p>Einmalige Ausnahme: Rahims manuell bestätigte Anrufnotizen vom 01.12.2026 zählen ohne gemessene Mindestdauer. Die Anrufquote zählt auch Wählversuche; diese allein begründen keine Provision.</p>
     <p>Ab 60.000 € Schildumsatz kommen 1 % auf Zubehör und Versand hinzu. Ein Abschluss wird einmal gezählt. Spätere Anrufe anderer Mitarbeiter ändern Fabiennes Zuordnung nicht.</p>
    </div></details>
   </>}
  </div>
  <footer className={styles.footer}><span>Vorläufige Berechnung · keine Auszahlung</span>{data&&<span>Stand: {new Date(data.updatedAt).toLocaleString("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</span>}</footer>
 </dialog></>;
}
