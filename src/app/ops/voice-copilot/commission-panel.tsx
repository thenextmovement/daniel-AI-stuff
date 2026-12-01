"use client";
import {useEffect,useRef,useState} from "react";
import {COMMISSION_STAFF,canViewFabienneCommission} from "@/lib/ops/voice-commission";
import styles from "./phone-central.module.css";
type Data={month:string;signNetCents:number;extrasNetCents:number;creditedOffers:number;reviewOffers:number;commission:{totalCents:number;signCents:number;extraCents:number};tiers:[number,number][];nextGoal:number|null;updatedAt:string};
const money=(cents:number)=>new Intl.NumberFormat("de-DE",{style:"currency",currency:"EUR"}).format(cents/100);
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
 return <>
 <button type="button" className={styles.button} onClick={()=>{dialog.current?.showModal();setOpen(true);}}>{own?"Meine Provision & Ziele":"Fabiennes Provision & Ziele"}</button>
 <dialog ref={dialog} onClose={()=>setOpen(false)} aria-labelledby="commission-title" style={{boxSizing:"border-box",width:"min(680px,92vw)",maxHeight:"85vh",overflow:"auto",border:"1px solid #d9dfdc",borderRadius:20,padding:24,color:"#202523"}}>
  <div style={{display:"flex",justifyContent:"space-between",gap:16,alignItems:"center"}}><h2 id="commission-title">{own?"Deine Provision & Ziele":"Fabiennes Provision & Ziele"}</h2><button type="button" className={styles.button} onClick={()=>dialog.current?.close()} aria-label="Provisionsansicht schließen">Schließen</button></div>
  <p>Dezember startet als Testmonat. Es zählen Fabiennes bestätigte ausgehende Gespräche ab 1. Dezember: mindestens 60 Sekunden und eine Unterschrift innerhalb von 30 Tagen danach.</p>
  {loading&&!data&&<p role="status">Provision wird geladen …</p>}
  {error&&<p role="alert">{error}</p>}
  {data&&<><p>Abrechnungsmonat: {data.month} · {data.creditedOffers} zugeordnete Abschlüsse</p>
   <div style={{background:"#202523",color:"white",borderRadius:14,padding:22}}><span>{own?"Deine vorläufige Provision brutto":"Fabiennes vorläufige Provision brutto"}</span><div style={{fontSize:"2.5rem",fontWeight:700}}>{money(data.commission.totalCents)}</div><small>Schilder {money(data.commission.signCents)} · Zubehör & Versand {money(data.commission.extraCents)}</small></div>
   <p>Schildumsatz netto: <strong>{money(data.signNetCents)}</strong><br/>Zubehör & Versand netto: {money(data.extrasNetCents)}</p>
   {data.nextGoal?<div style={{background:"#fff2dc",borderRadius:14,padding:20}}><strong>Nächstes Ziel: {money(data.nextGoal*100)} Schildumsatz</strong><p>Noch {money(data.nextGoal*100-data.signNetCents)} · dann {money((data.tiers.find(t=>t[0]===data.nextGoal)?.[1]||0)*100)} Provision auf Schilder</p><progress aria-label="Fortschritt zum nächsten Ziel" value={data.signNetCents} max={data.nextGoal*100} style={{width:"100%"}}/></div>:<p>Alle hinterlegten Ziele erreicht.</p>}
   {data.reviewOffers>0&&<p role="status">{data.reviewOffers} Abschlüsse benötigen noch eine Zuordnungs- oder Betragsprüfung und sind nicht eingerechnet.</p>}
   <h3>Provisionsstufen</h3><table style={{width:"100%",borderCollapse:"collapse"}}><thead><tr><th align="left" style={{paddingRight:12}}>Schildumsatz netto ab</th><th align="right">Provision brutto</th></tr></thead><tbody>{data.tiers.map(([revenue,amount],i)=><tr key={revenue} style={{background:data.signNetCents>=revenue*100&&(i===data.tiers.length-1||data.signNetCents<data.tiers[i+1][0]*100)?"#e7f1e9":undefined}}><td style={{padding:6}}>{money(revenue*100)}</td><td align="right">{money(amount*100)}</td></tr>)}</tbody></table>
   <p>Ab 60.000 € Schildumsatz kommen 1 % auf Zubehör und Versand hinzu. Ein Abschluss wird einmal gezählt. Spätere Anrufe anderer Mitarbeiter ändern Fabiennes Zuordnung nicht.</p>
   <small>Stand: {new Date(data.updatedAt).toLocaleString("de-DE",{timeZone:"Europe/Berlin"})}. Vorläufige Berechnung, keine Auszahlung.</small>
  </>}
 </dialog></>;
}
