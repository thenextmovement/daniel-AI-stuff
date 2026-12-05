"use client";
import {useEffect,useState} from 'react';
import type {DealAnalysis} from '@/lib/ops/voice-deal-analysis';
import {fetchPhoneRead} from './phone-central-data';
import styles from './phone-central.module.css';
function duration(seconds:number){const minutes=Math.floor(seconds/60),days=Math.floor(minutes/1440),hours=Math.floor(minutes%1440/60);return days?`${days} Tage ${hours} Std.`:hours?`${hours} Std. ${minutes%60} Min.`:`${minutes} Min.`;}
export function DealAnalysisPanel({customerId,requestId,revision}:{customerId:string;requestId:string;revision:number}){
 const [data,setData]=useState<DealAnalysis|null>(null),[error,setError]=useState(false),[retry,setRetry]=useState(0);
 useEffect(()=>{const controller=new AbortController();setData(null);setError(false);
 void fetchPhoneRead<DealAnalysis>('/api/ops/voice-copilot/analysis?'+new URLSearchParams({customerId,requestId}),controller.signal,30000).then(result=>{if(!controller.signal.aborted)setData(result);}).catch(()=>{if(!controller.signal.aborted)setError(true);});return()=>controller.abort();},[customerId,requestId,revision,retry]);
 if(error)return <p role="alert">Analyse konnte nicht geladen werden. <button className={styles.link} onClick={()=>setRetry(x=>x+1)}>Erneut versuchen</button></p>;
 if(!data)return <p role="status">Verlauf wird geladen …</p>;
 const format=(at:string)=>new Intl.DateTimeFormat('de-DE',{timeZone:'Europe/Berlin',dateStyle:'short',timeStyle:'short'}).format(new Date(at));
 return <div aria-label="Analyse dieses Vorgangs">
 <p>Nur gespeicherte Ereignisse dieses Vorgangs. Zeiten in Deutschland.</p>
 {data.unavailable.length>0&&<p role="alert">Unvollständig: {data.unavailable.join(', ')} derzeit nicht verfügbar.</p>}
 {data.omitted>0&&<p>{data.omitted} Ereignis(se) mit fehlendem oder widersprüchlichem Zeitpunkt nicht eingerechnet.</p>}
 <ol className={styles.dealTimeline}>{data.events.map((event,i)=><li key={event.id}>
 {i>0&&<small className={styles.timelineElapsed}>↓ {duration(event.elapsedSeconds)} später</small>}
 <strong>{event.label}</strong><time dateTime={event.at}>{format(event.at)}</time><small>{event.source}</small>
 {i>0&&<small>{duration(event.sinceInquirySeconds)} seit Anfrage</small>}
 </li>)}</ol>
 {!data.events.some(event=>event.label.startsWith('Angebot versendet'))&&<p>Kein belegter Angebotsversand gespeichert.</p>}
 {!data.events.some(event=>event.label.startsWith('Angebot angenommen'))&&<p>Kein Annahmezeitpunkt im Angebotsverlauf gespeichert.</p>}
 <small>Stand {format(data.asOf)}. Ein geplanter Rückruf oder eine Notiz zählt hier nicht automatisch als geführtes Gespräch.</small>
 </div>;
}
