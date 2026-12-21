"use client";
import {useEffect,useState} from "react";
import {createPortal} from "react-dom";
import type {VoiceDirectoryContact} from "@/lib/ops/voice-directory";
import type {VoiceCustomerContext} from "@/lib/ops/voice-knowledge";
import {dialPhoneNumber,fetchPhoneDirectory} from "./phone-central-data";
import {CustomerBrief} from "./customer-brief";
import styles from "./customer-tabs.module.css";

type Contact=VoiceDirectoryContact & {offerId?:string};
type Page={results:Contact[];nextOffset:number|null};
type Target=Contact|string;
const eventName="ops:preview-customer";
export function openCustomerTab(target:Target){
  window.dispatchEvent(new CustomEvent(eventName,{detail:target}));
}
const keyOf=(c:Contact)=>[c.customerId,c.requestId,c.offerId].join(":");
const label=(c:Contact)=>c.company||c.displayName||c.phone||"Kunde";

export function exactCaller(phone:string,page:Page){
  const number=dialPhoneNumber(phone);
  if(!number||page.nextOffset!=null||page.results.length!==1)return;
  const c=page.results[0];
  if([c.phone,...(c.phoneNumbers||[])].some(n=>n&&dialPhoneNumber(n)===number))return c;
}

function RecordView({contact:c,revision}:{contact:Contact;revision:number}){
  const [context,setContext]=useState<VoiceCustomerContext|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!c.requestId)return;
    const controller=new AbortController();
    const params=new URLSearchParams({overview:"1",activity:"1",customerId:c.customerId,requestId:c.requestId});
    if(c.offerId)params.set("offerId",c.offerId);
    setFailed(false);
    fetchPhoneDirectory<{context:VoiceCustomerContext}>("/api/ops/voice-copilot/context?"+params,controller.signal)
      .then(({context})=>{
        if(context.requestId!==c.requestId)throw new Error();
        if(!controller.signal.aborted)setContext(context);
      }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
    return ()=>controller.abort();
  },[c,revision]);
  return <>
    <h3>{label(c)}</h3>
    <p>{[c.company&&c.displayName,c.phone,c.email].filter(Boolean).join(" · ")}</p>
    {c.requestTitle&&<strong>{c.requestTitle}</strong>}
    {failed&&<p role="alert">Vorgang konnte nicht geladen werden.</p>}
    <CustomerBrief id={c.customerId} requestId={c.requestId||""} context={context} revision={revision}/>
  </>;
}

export function CustomerTabs({revision}:{revision:number}){
  const [tabs,setTabs]=useState<Contact[]>([]);
  const [active,setActive]=useState("");
  const [search,setSearch]=useState<{query:string;caller:boolean;offset:number}|null>(null);
  const [page,setPage]=useState<Page|null>(null);
  const [error,setError]=useState("");
  function show(c:Contact){
    setTabs(prev=>prev.some(item=>keyOf(item)===keyOf(c))?prev:[...prev,c]);
    setActive(keyOf(c));setSearch(null);
  }
  function find(query:string,caller=false,offset=0){
    setPage(null);setError("");setSearch({query,caller,offset});setActive("search");
  }
  useEffect(()=>{
    function open(event:Event){
      const target=(event as CustomEvent<Target>).detail;
      if(typeof target==="string")find(target,true);
      else show(target);
    }
    window.addEventListener(eventName,open);
    return ()=>window.removeEventListener(eventName,open);
  },[]);
  useEffect(()=>{
    if(!search||search.query.trim().length<2)return;
    const controller=new AbortController();
    const {query,caller,offset}=search;
    const timer=setTimeout(()=>{
      const params=new URLSearchParams({directory:"1",query:query.trim(),offset:String(offset)});
      fetchPhoneDirectory<Page>("/api/ops/voice-copilot/context?"+params,controller.signal)
        .then(data=>{
          if(controller.signal.aborted)return;
          const match=caller&&exactCaller(query,data);
          if(match)show(match);else setPage(data);
        }).catch(()=>{if(!controller.signal.aborted)setError("Suche fehlgeschlagen. Bitte erneut suchen.");});
    },caller?0:250);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[search]);
  function switchTo(id:string){setSearch(null);setActive(id);}
  return <>
    <button type="button" className={styles.launch} onClick={()=>find("")}>＋ Kundentab</button>
    {(active||tabs.length>0)&&createPortal(<aside aria-label="Kundentabs" className={styles.dock}
      onKeyDown={e=>{if(e.key==="Escape")switchTo("");}}>
      <div className={styles.bar}>
        <button type="button" onClick={()=>switchTo("")} aria-pressed={!active}>Telefon</button>
        <div className={styles.tabs}>{tabs.map(c=><span key={keyOf(c)}>
          <button type="button" title={c.requestTitle||label(c)} aria-pressed={active===keyOf(c)} onClick={()=>switchTo(keyOf(c))}>{label(c)}</button>
          <button type="button" aria-label={label(c)+" schließen"} onClick={()=>{
            setTabs(prev=>prev.filter(item=>keyOf(item)!==keyOf(c)));
            if(active===keyOf(c))switchTo("");
          }}>×</button>
        </span>)}</div>
        <button type="button" aria-label="Weiteren Kunden suchen" onClick={()=>find("")}>＋</button>
      </div>
      {search&&<div className={styles.body}>
        <input autoFocus aria-label="Kundensuche" placeholder="Name, E-Mail oder Telefonnummer" value={search.query} onChange={e=>find(e.target.value)}/>
        <p role="status">{error||(search.query.trim().length<2?"Mindestens zwei Zeichen eingeben":!page?"Suche läuft …":!page.results.length?"Kein Treffer. Bitte Suche anpassen.":"Kunden auswählen")}</p>
        {page?.results.map(c=><button type="button" className={styles.hit} key={keyOf(c)} onClick={()=>show(c)}>{label(c)} · {c.phone} · {c.requestTitle||c.email}</button>)}
        {page?.nextOffset!=null&&<button type="button" onClick={()=>find(search.query,false,page.nextOffset!)}>Weitere Treffer →</button>}
      </div>}
      {tabs.map(c=><div key={keyOf(c)} hidden={active!==keyOf(c)} className={styles.body}><RecordView contact={c} revision={revision}/></div>)}
    </aside>,document.body)}
  </>;
}
