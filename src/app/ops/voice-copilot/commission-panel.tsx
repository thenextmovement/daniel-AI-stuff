"use client";
import {useEffect,useRef,useState} from "react";
import {COMMISSION_BONUSES,COMMISSION_STAFF,canViewFabienneCommission,commissionBreakdown,type CommissionSale} from "@/lib/ops/voice-commission";
import {ArrowUpRight, ChevronDown, CircleAlert, Target, Wallet, X} from "lucide-react";
import styles from "./commission-panel.module.css";
type Data={sales:CommissionSale[];month:string;signNetCents:number;extrasNetCents:number;creditedOffers:number;reviewOffers:number;commission:{totalCents:number;signCents:number;extraCents:number};tiers:[number,number][];nextGoal:number|null;callCoverage:{totalRequests:number;calledRequests:number;allCalledRequests:number;manuallyConfirmedRequests:number;percent:number};updatedAt:string};
const money=(cents:number)=>new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR"}).format(cents/100);
function CommissionPlanner() {
 const [sign,setSign]=useState("89000"),[extras,setExtras]=useState("5000");
 const cents=(value:string)=>{const amount=Number(value);return value.trim()!==""&&Number.isFinite(amount)&&amount>=0&&amount<=1000000000?Math.round(amount*100):null;};
 const signCents=cents(sign),extrasCents=cents(extras);
 const result=signCents!==null&&extrasCents!==null?commissionBreakdown(signCents,extrasCents):null;
 const eligible=signCents===null?0:Math.max(0,signCents-6000000);
 const next=signCents===null?null:signCents<6000000?[6000000,0]:COMMISSION_BONUSES.find(([threshold])=>signCents<threshold)??null;
 return <section className={styles.planner} aria-labelledby="commission-planner">
  <div className={styles.sectionHeading}><h3 id="commission-planner">Deine Provision planen</h3><span>Beispielrechnung · getrennt vom aktuellen Monat</span></div>
  <p className={styles.tableHint}>Stell deinen möglichen Monatsumsatz ein. Hier siehst du, was für dich dazukommt.</p>
  <div className={styles.plannerGrid}>
   <div className={styles.plannerInputs}>{[{id:"sign",title:"Schilder",label:"Schildumsatz netto",value:sign,set:setSign,max:200000},{id:"extras",title:"Extras & Versand",label:"Zusatzoptionen & Versand netto",value:extras,set:setExtras,max:50000}].map(field=>{
    const value=cents(field.value),rangeMax=Math.max(field.max,Math.ceil((value??0)/100000)*1000);
    const change=(delta:number)=>field.set(String(Math.min(1000000000,Math.max(0,(value??0)/100+delta))));
    return <div key={field.id} className={styles.planField}>
     <label htmlFor={"commission-plan-"+field.id}>{field.title}<small>Umsatz ohne Mehrwertsteuer</small></label>
     <div className={styles.plannerInput}><input id={"commission-plan-"+field.id} aria-label={field.label} type="number" inputMode="decimal" min="0" max="1000000000" step="any" value={field.value} onChange={event=>field.set(event.target.value)} aria-invalid={value===null} aria-describedby="commission-plan-hint"/><span>€</span>
      <div><button type="button" aria-label={field.label+" um 1.000 Euro erhöhen"} disabled={value===null||Number(field.value)>=1000000000} onClick={()=>change(1000)}>↑</button><button type="button" aria-label={field.label+" um 1.000 Euro senken"} disabled={value===null||Number(field.value)<=0} onClick={()=>change(-1000)}>↓</button></div>
     </div>
     <input className={styles.planSlider} type="range" aria-label={field.label+" planen"} min="0" max={rangeMax} step="1000" value={(value??0)/100} onChange={event=>field.set(event.target.value)}/>
     <div className={styles.rangeLabels}><span>0 €</span><span>Schritte von 1.000 €</span><span>{money(rangeMax*100)}</span></div>
     {field.id==="sign"?<>
      <p className={styles.planExplain}>{signCents===null?"Bitte einen gültigen Schildumsatz eingeben.":signCents<6000000?<><strong>Noch {money(6000000-signCents)} bis zum Start.</strong><br/>Unter 60.000 € Schildumsatz gibt es noch keine Provision.</>:signCents===6000000?<><strong>Startschwelle erreicht.</strong><br/>Extras & Versand zählen jetzt. Jeder weitere Euro Schildumsatz bringt dir Schildprovision.</>:<><strong>{money(signCents)} verkauft. Davon zählen {money(eligible)} für deine Schildprovision.</strong><br/>Die ersten 60.000 € sind die Startschwelle.</>}</p>
      <div className={styles.planSegments} aria-hidden="true"><span style={{width:signCents?Math.min(signCents,6000000)/signCents*100+"%":"100%"}}/><span style={{width:signCents?eligible/signCents*100+"%":"0%"}}/></div>
      <div className={styles.planLegend}><span><b>Erste 60.000 €</b>Startschwelle · keine Schildprovision</span><span><b>{money(eligible)}</b>Umsatz über der Startschwelle</span></div>
     </>:<p className={styles.planExplain}>{signCents!==null&&signCents>=6000000?<><strong>Je 1.000 € bekommst du 10 € Provision.</strong><br/>{result?<>Hier: {money(extrasCents!)} × 1 % = {money(result.extraCents)}.</>:"Bitte einen gültigen Betrag eingeben."}</>:<><strong>Ab 60.000 € Schildumsatz gibt es hier 1 %.</strong><br/>Vorher erhältst du auch für Extras & Versand keine Provision.</>}</p>}
    </div>;
   })}
   <details className={styles.planDetails}><summary>Wie steigt die Schildprovision?</summary><p>Du bekommst 1 % auf deinen Schildumsatz über 60.000 €: je weitere 1.000 € Umsatz bringen dir 10 € Provision. Auch kleinere Beträge zählen anteilig.</p><p>Zusätzlich gibt es einmal pro Monat: je 100 € bei 70.000 €, 80.000 €, 90.000 € und 100.000 €, weitere 500 € bei 150.000 € und weitere 500 € bei 200.000 €. Erreichte Boni bleiben bei höherem Umsatz enthalten.</p></details>
   </div>
   <div>
    <div className={styles.planResult} role="status" aria-live="polite" aria-label="Beispielprovision">
     <span className={styles.cardLabel}>Das kommt für dich dazu</span>
     <strong className={styles.planAmount}>{result?money(result.baseCents+result.bonusCents+result.extraCents):"–"} <small>brutto</small></strong>
     <p className={styles.planSubtitle}>Zusätzlich zu deinem Grundgehalt</p>
     {result?<div className={styles.planParts}>
      <div><span>Schildprovision<small>{"1 % von "+money(eligible)+" über der Startschwelle"}</small></span><b>{money(result.baseCents)}</b></div>
      <div><span>Erreichte Zielboni<small>{result.bonusCents?COMMISSION_BONUSES.filter(([threshold])=>signCents!>=threshold).map(([threshold,bonus])=>money(bonus)+" bei "+money(threshold)).join(" + "):"Noch keine Zielmarke erreicht"}</small></span><b>{money(result.bonusCents)}</b></div>
      <div><span>Extras & Versand<small>{signCents!>=6000000?"1 % von "+money(extrasCents!):"Ab 60.000 € Schildumsatz freigeschaltet"}</small></span><b>{money(result.extraCents)}</b></div>
     </div>:<p>Bitte zwei gültige, nicht negative Beträge eingeben.</p>}
    </div>
    {signCents!==null&&<div className={styles.planGoal}>
     <h4>{next?(next[1]?"Dein nächster Zielbonus":"Dein erstes Ziel"):"Alle sechs Zielboni erreicht"}</h4>
     <strong className={styles.goalAmount}>{money(next?next[0]:20000000)} Schildumsatz</strong>
     <span className={styles.planBonus}>{next?(next[1]?"+"+money(next[1])+" extra brutto":"Provision freischalten"):"1.400 € Zielboni enthalten"}</span>
     <p>{next?(next[1]?"Sobald du diese Umsatzmarke im Monat erreichst, kommen "+money(next[1])+" zusätzlich dazu. Der Bonus wird einmal für diesen Monat eingerechnet.":"Ab dieser Marke bekommst du 1 % auf Extras & Versand. Für Schildumsatz oberhalb dieser Marke beginnt deine laufende Provision."):"Die vier Boni von je 100 € und die zwei Boni von je 500 € sind oben bereits eingerechnet."}</p>
     <div className={styles.progress} aria-hidden="true"><span style={{width:(next?Math.min(100,signCents/next[0]*100):100)+"%"}}/></div>
     <p><b>{next?"Noch "+money(next[0]-signCents)+" Schildumsatz bis dahin.":"Alle erreichten Boni sind in deiner Summe enthalten."}</b></p>
    </div>}
   </div>
  </div>
  <p id="commission-plan-hint" className={styles.planHint}>Eigene Beträge werden centgenau übernommen. Nur zum Ausprobieren: Dein tatsächlicher Umsatz bleibt unverändert. Alle Provisionen sind brutto – vor Abzug von Steuern und Sozialabgaben.</p>
  <p className={styles.planHint}>Es gelten die Bedingungen unten: nur zugeordnete, provisionsfähige Abschlüsse.</p>
 </section>;
}
export function CommissionPanel({staffId}:{staffId?:string}) {
 const salesDialog=useRef<HTMLDialogElement>(null);
 const dialog=useRef<HTMLDialogElement>(null);const [open,setOpen]=useState(false);const [data,setData]=useState<Data|null>(null);const [error,setError]=useState("");const [loading,setLoading]=useState(false);
 const allowed=canViewFabienneCommission(staffId);const own=staffId===COMMISSION_STAFF;
 useEffect(()=>{if(!allowed){salesDialog.current?.close();dialog.current?.close();setOpen(false);setData(null);}},[allowed]);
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
 const month=data?new Intl.DateTimeFormat("de-DE",{month:"long",year:"numeric",timeZone:"Europe/Berlin"}).format(new Date(data.month+"-01T12:00:00Z")):"";
 const goalAmount=data?.tiers.find(([revenue])=>revenue===data.nextGoal)?.[1]??0;
 const progress=data?.nextGoal?Math.min(100,Math.max(0,data.signNetCents/(data.nextGoal*100)*100)):100;
 return <>
 <div className={styles.entry}>
  <button type="button" className={styles.trigger} onClick={()=>{dialog.current?.showModal();setOpen(true);}}>
   <Wallet size={18} aria-hidden="true"/><span>{own?"Meine Provision & Ziele":"Fabiennes Provision & Ziele"}</span><ArrowUpRight size={17} aria-hidden="true"/>
  </button>
 </div>
 <dialog ref={dialog} onClose={()=>{salesDialog.current?.close();setOpen(false);}} aria-labelledby="commission-title" className={styles.dialog}>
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
    <section className={styles.coverage} aria-label="Anrufe im aktuellen Monat">
     <div className={styles.sectionHeading}><h3>Deine Anrufe · {month}</h3><span>{loading?"Wird aktualisiert …":"Automatisch alle 30 Sekunden aktualisiert"}</span></div>
     <strong className={styles.coverageCount}>{data.callCoverage.allCalledRequests} unterschiedliche Anfragen angerufen</strong>
     <p>Gezählt werden Anrufe aus diesem Monat – auch zu älteren Anfragen. Jede Anfrage zählt einmal. Testvorgänge sind ausgeschlossen.</p>
     {data.callCoverage.manuallyConfirmedRequests>0&&<p className={styles.manualConfirmation}>{data.callCoverage.manuallyConfirmedRequests} davon manuell bestätigt</p>}
    </section>
    <dl className={styles.metrics}>
     <div><dt><button type="button" className={styles.salesTrigger} aria-label="Schildumsatz netto – Verkäufe anzeigen" onClick={()=>salesDialog.current?.showModal()}>Schildumsatz netto <ArrowUpRight size={14} aria-hidden="true"/></button></dt><dd><button type="button" className={styles.salesTrigger} aria-label="Verkäufe zum Schildumsatz anzeigen" onClick={()=>salesDialog.current?.showModal()}>{money(data.signNetCents)}</button></dd></div>
     <div><dt>Zubehör & Versand netto</dt><dd>{money(data.extrasNetCents)}</dd></div>
     <div><dt>Zugeordnete Abschlüsse</dt><dd>{data.creditedOffers}</dd></div>
    </dl>
    {data.reviewOffers>0&&<div className={styles.review} role="status"><CircleAlert size={18} aria-hidden="true"/><div><strong>{data.reviewOffers} {data.reviewOffers===1?"Abschluss noch in Prüfung":"Abschlüsse noch in Prüfung"}</strong><p>Zuordnung oder Betrag sind noch offen. Diese Abschlüsse sind nicht eingerechnet.</p></div></div>}
    <details className={styles.plannerDisclosure}><summary>Beispiel-Provision berechnen<ChevronDown size={17} aria-hidden="true"/></summary><CommissionPlanner/></details>
    <details className={styles.rules}><summary>So wird die Provision berechnet<ChevronDown size={17} aria-hidden="true"/></summary><div>
     <p>Dezember 2026 ist der Testmonat. Es zählen Fabiennes bestätigte ausgehende Gespräche ab 1. Dezember: mindestens 10 Sekunden und eine Unterschrift innerhalb von 30 Tagen danach.</p>
     <p>Erfasste Ladenberatungen durch Fabienne zählen ebenfalls: Unterschreibt der Kunde nach dem Besuch, wird der Abschluss berücksichtigt – ohne zeitliche Begrenzung. Der Besuch wird mit Datum und Uhrzeit beim Vorgang gespeichert.</p>
     <p>Einmalige Ausnahme: Rahims manuell bestätigte Anrufnotizen zählen ohne gemessene Mindestdauer. Die Anrufübersicht zählt auch Wählversuche; diese allein begründen keine Provision.</p>
     <p>Ab 60.000 € Schildumsatz kommen 1 % auf Zubehör und Versand hinzu. Ein Abschluss wird einmal gezählt. Spätere Anrufe anderer Mitarbeiter ändern Fabiennes Zuordnung nicht.</p>
    </div></details>
   </>}
  </div>
  <footer className={styles.footer}><span>Vorläufige Berechnung · keine Auszahlung</span>{loading?<span role="status">Wird aktualisiert …</span>:data&&<span>Stand: {new Date(data.updatedAt).toLocaleString("de-DE",{timeZone:"Europe/Berlin",day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"})}</span>}</footer>
 </dialog>
 <dialog ref={salesDialog} className={styles.dialog} aria-labelledby="commission-sales-title" onClick={event=>{if(event.target===event.currentTarget){const r=event.currentTarget.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)salesDialog.current?.close();}}}>
  <header className={styles.header}><div><p className={styles.eyebrow}>{month}</p><h2 id="commission-sales-title">Verkäufe · Schildumsatz netto</h2></div><button type="button" className={styles.close} aria-label="Verkaufsliste schließen" onClick={()=>salesDialog.current?.close()}><X size={20}/></button></header>
  <div className={styles.body}>
   <p>Alle Abschlüsse, die in Fabiennes Schildumsatz für diesen Monat eingerechnet sind. Die Beträge enthalten nur die Schilder, ohne Mehrwertsteuer, Zubehör und Versand.</p>
   {error&&<p role="alert" className={styles.notice}>{error}</p>}
   <ul className={styles.salesList}>{data?.sales.map(sale=><li key={sale.offerId}>
    <div><strong>{sale.customerName}</strong><span>{sale.offerNumber} · {new Date(sale.signedAt).toLocaleDateString("de-DE",{timeZone:"Europe/Berlin"})}</span></div>
    <strong>{money(sale.signNetCents)}</strong>
    <div className={styles.saleLinks}>{sale.shopifyOrders.length?sale.shopifyOrders.map(order=><a key={order.id} href={order.url} target="_blank" rel="noopener noreferrer">Shopify {order.name} <ArrowUpRight size={14}/></a>):<span>Shopify-Bestellung noch nicht verknüpft</span>}</div>
   </li>)}</ul>
   {data?.sales.length===0&&<p>Noch keine zugeordneten Verkäufe in diesem Monat.</p>}
  </div>
  <footer className={styles.footer}><span>{data?.creditedOffers??0} zugeordnete Abschlüsse</span><strong>Summe netto: {money(data?.signNetCents??0)}</strong></footer>
 </dialog></>;
}
