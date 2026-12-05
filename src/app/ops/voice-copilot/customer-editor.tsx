"use client";
import {useRef,useState,useId} from "react";
import {Pencil,Plus,Trash2,Phone} from "lucide-react";
import type {CustomerEditorData} from "@/lib/ops/voice-customer-editor";
import {parsePhoneNumberFromString,type CountryCode} from "libphonenumber-js";
import {PhoneCountrySelect} from "./phone-country-select";
import {ContactCopyButton} from "./contact-copy-button";
import styles from "./phone-central.module.css";
const INDUSTRIES=["Arztpraxis","Zahnarztpraxis","Messebau","Ladenbau","Innenarchitektur","Werbeagentur","Werbetechnik","Eventagentur","Gastronomie","Hotellerie","Einzelhandel","Brautmoden","Fitness","Kosmetik","Friseur","Designstudio","Immobilien","Handwerk","Industrie","Software & IT","Bildung","Verein","Privat"];
type Form={industry:string;industryChoice:string;firstName:string;lastName:string;email:string;phone:string;emails:string[];phones:string[];organizationId:string;newOrganizationName:string;expectedUpdatedAt:string};
export function CustomerEditor({customerId,requestId,disabled,onSaved,onDial,trigger="name",count}:{customerId:string;requestId?:string;disabled:boolean;onSaved:(data:CustomerEditorData)=>Promise<void>;onDial?:(phone:string)=>void;count?:number;trigger?:"name"|"phone"|"email"}){
 const dialog=useRef<HTMLDialogElement>(null),titleId=useId();
 const [data,setData]=useState<CustomerEditorData|null>(null),[form,setForm]=useState<Form|null>(null);
 const primaryDialog=useRef<HTMLDialogElement>(null);
 const [primaryField,setPrimaryField]=useState<"email"|"phone"|null>(null);
 const [primaryEdits,setPrimaryEdits]=useState({email:false,phone:false});
 const [primaryCountry,setPrimaryCountry]=useState<CountryCode>("DE");
 const removalDialog=useRef<HTMLDialogElement>(null);
 const [removal,setRemoval]=useState<{kind:"emails"|"phones";index:number;code:string;value:string}|null>(null),[confirmation,setConfirmation]=useState("");
 const [phoneCountries,setPhoneCountries]=useState<CountryCode[]>([]);
 const [industryChanged,setIndustryChanged]=useState(false);
 const [working,setWorking]=useState(false),[error,setError]=useState("");
 async function read(response:Response){
 const body=await response.json();if(!response.ok)throw Error(response.status===502?"Die Kundendaten sind gerade nicht erreichbar.":body.error||"Speichern fehlgeschlagen.");return body as CustomerEditorData;
 }
 async function open(){
 dialog.current?.showModal();setWorking(true);setError("");setForm(null);setIndustryChanged(false);setPrimaryEdits({email:false,phone:false});
 try{
 const result=await read(await fetch("/api/ops/voice-copilot/customer?"+new URLSearchParams({customerId,...(requestId?{requestId}:{})}),{cache:"no-store",signal:AbortSignal.timeout(15000)}));
 setPrimaryCountry(parsePhoneNumberFromString(result.customer.phone||"")?.country||"DE");setData(result);setPhoneCountries(result.phones.map(phone=>parsePhoneNumberFromString(phone)?.country||"DE"));const c=result.customer;
 setForm({industry:result.industry||"",industryChoice:c.voice_industry?(INDUSTRIES.includes(c.voice_industry)?c.voice_industry:"other"):"",firstName:c.first_name||"",lastName:c.last_name||"",email:c.email,phone:c.phone||"",emails:result.emails,phones:result.phones,organizationId:c.customer_organization_id||"",newOrganizationName:"",expectedUpdatedAt:c.updated_at});
 }catch(e){setError(e instanceof Error?e.message:"Kunde konnte nicht geladen werden.");}finally{setWorking(false);}
 }
 async function save(){
 if(!form)return;setWorking(true);setError("");
 try{
 const result=await read(await fetch("/api/ops/voice-copilot/customer",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify({customerId,...form,industry:industryChanged?(form.industryChoice===""?null:form.industry):undefined,requestId,confirmPrimaryEmail:primaryEdits.email,confirmPrimaryPhone:primaryEdits.phone,phoneCountry:primaryCountry,emails:form.emails.map(email=>email.trim()).filter(Boolean),phones:form.phones.map((phone,i)=>({phone:phone.trim(),country:phoneCountries[i]||"DE"})).filter(entry=>entry.phone),organizationId:form.organizationId||null})}));
 // Only acknowledge after the server has read the saved customer back.
 await onSaved(result);dialog.current?.close();
 }catch(e){setError(e instanceof Error?e.message:"Speichern fehlgeschlagen.");}finally{setWorking(false);}
 }
 const field=(key:keyof Form,value:string)=>setForm(old=>old?{...old,[key]:value}:old);
 return <>
 <button type="button" className={trigger==="name"?styles.phonePlus:count?styles.contactCount:styles.orderSummary} disabled={disabled} onClick={()=>void open()} aria-label={count?`${count} E-Mails – Kundendaten bearbeiten`:"Kundendaten bearbeiten"}>
 {count?`(${count})`:trigger==="name"?<Pencil size={16}/>:trigger==="phone"?"Rufnummer ergänzen":"E-Mail ergänzen"}
 </button>
 <dialog ref={dialog} className={styles.phoneDialog+" "+styles.customerEditDialog} aria-labelledby={titleId} onCancel={e=>{if(working)e.preventDefault();}}>
 <h3 id={titleId}>Kundendaten bearbeiten</h3>
 <p>Hier kannst du Namen und Organisation bearbeiten sowie weitere Kontaktdaten ergänzen.</p>
 {working&&!form&&<p role="status">Kontaktdaten werden geladen …</p>}
 {error&&<p role="alert" className={styles.searchError}>{error}</p>}
 {form&&<form onSubmit={e=>{e.preventDefault();void save();}}>
 <fieldset disabled={working} className={styles.contactEditorFields}>
 <div className={styles.contactEditorGrid}>
 <label>Vorname<input value={form.firstName} maxLength={120} onChange={e=>field("firstName",e.target.value)}/></label>
 <label>Nachname<input value={form.lastName} maxLength={120} onChange={e=>field("lastName",e.target.value)}/></label>
 <label>Haupt-E-Mail<div className={styles.primaryContactRow}><input type="email" readOnly={!primaryEdits.email} required value={form.email} onChange={e=>field("email",e.target.value)}/><ContactCopyButton value={form.email} label="Haupt-E-Mail"/><button type="button" className={styles.contactAction} aria-label="Haupt-E-Mail bearbeiten" onClick={()=>{setPrimaryField("email");primaryDialog.current?.showModal();}}><Pencil size={16}/></button></div></label>
 <label>Hauptnummer<div className={styles.primaryContactRow}><input type="tel" readOnly={!primaryEdits.phone} value={form.phone} onChange={e=>field("phone",e.target.value)} placeholder="Nicht hinterlegt"/><ContactCopyButton value={form.phone} label="Hauptnummer"/><button type="button" className={styles.contactAction} aria-label="Hauptnummer bearbeiten" onClick={()=>{setPrimaryField("phone");primaryDialog.current?.showModal();}}><Pencil size={16}/></button>{form.phone&&onDial&&<button type="button" className={styles.contactAction} aria-label="Hauptnummer mit Placetel anrufen" title="Mit Placetel anrufen" disabled={form.phone!==data?.customer.phone} onClick={()=>{dialog.current?.close();onDial(form.phone);}}><Phone size={16}/></button>}</div></label>
 </div>
 {primaryEdits.phone&&<PhoneCountrySelect label="Land für Hauptnummer" value={primaryCountry} onChange={setPrimaryCountry}/>}
 <small>Hauptkontakte kannst du über den Stift nach Bestätigung bearbeiten. Änderungen werden erst mit „Änderungen speichern“ übernommen. Weitere Kontaktdaten kannst du unten hinzufügen.</small>
 {(["emails","phones"] as const).map(kind=><section key={kind} className={styles.contactEditorSection}>
 <h4>{kind==="emails"?"Zusätzliche E-Mails":"Zusätzliche Telefonnummern"} <small>{form[kind].length}/10</small></h4>
 {form[kind].map((value,index)=><div className={styles.contactEditorRow} key={index}>
 {kind==="phones"&&<PhoneCountrySelect label={"Land für Telefonnummer "+(index+1)} value={phoneCountries[index]||"DE"} onChange={country=>setPhoneCountries(old=>form.phones.map((_,i)=>i===index?country:old[i]||"DE"))}/>}
 <input aria-label={(kind==="emails"?"Zusätzliche E-Mail ":"Zusätzliche Telefonnummer ")+(index+1)} type={kind==="emails"?"email":"tel"} value={value} onChange={e=>setForm(old=>old?{...old,[kind]:old[kind].map((v,i)=>i===index?e.target.value:v)}:old)}/>
 <div className={styles.contactRowActions}>
 <ContactCopyButton value={value} label={(kind==="emails"?"E-Mail ":"Telefonnummer ")+(index+1)}/>
 {kind==="phones"&&onDial&&<button type="button" className={styles.contactAction} aria-label={"Telefonnummer "+(index+1)+" mit Placetel anrufen"} title={data?.phones.includes(value)?"Mit Placetel anrufen":"Neue oder geänderte Nummer bitte zuerst speichern"} disabled={!data?.phones.includes(value)} onClick={()=>{dialog.current?.close();onDial(value);}}><Phone size={16}/></button>}
 <button type="button" className={styles.contactDelete} aria-label={"Kontakt "+(index+1)+" entfernen"} title="Kontakt entfernen" onClick={()=>{setRemoval({kind,index,value,code:String(1000+crypto.getRandomValues(new Uint32Array(1))[0]%9000)});setConfirmation("");removalDialog.current?.showModal();}}><Trash2 size={14}/></button>
 </div>
 </div>)}
 <button type="button" className={styles.button} disabled={form[kind].length>=10||form[kind].some(value=>!value.trim())} onClick={()=>{if(kind==="phones")setPhoneCountries(old=>[...old,"DE"]);setForm(old=>old&&!old[kind].some(value=>!value.trim())?{...old,[kind]:[...old[kind],""]}:old);}}><Plus size={16}/> {kind==="emails"?"E-Mail hinzufügen":"Telefonnummer hinzufügen"}</button>
 </section>)}
 <label>Branche / Segment<select aria-label="Branche / Segment" value={form.industryChoice} onChange={e=>{setIndustryChanged(true);setForm(old=>old?{...old,industryChoice:e.target.value,industry:e.target.value==="other"?"":e.target.value}:old);}}>
 <option value="">{!data?.customer.voice_industry&&data?.industry?`${data.industry} (automatisch recherchiert)`:"Automatische Recherche verwenden"}</option>{INDUSTRIES.map(value=><option key={value} value={value}>{value}{form.industryChoice===value?" (manuell ausgewählt)":""}</option>)}<option value="other">Sonstiges …</option>
 </select></label>
 {form.industryChoice==="other"&&<label>Eigene Branche<input required maxLength={100} value={form.industry} onChange={e=>{setIndustryChanged(true);field("industry",e.target.value);}}/></label>}
 <small>{form.industryChoice?"Manuell ausgewählt":!data?.customer.voice_industry&&data?.industry?`${data.industry} – automatisch recherchiert und mit Website-Beleg geprüft`:"Automatische Recherche: Noch keine belegte Branche verfügbar"}. Eine eigene Auswahl bleibt für künftige Anfragen erhalten. Die Änderung wird mit Datum im Vorgang gespeichert.</small>
 <label>Organisation<select value={form.organizationId} onChange={e=>setForm(old=>old?{...old,organizationId:e.target.value,newOrganizationName:""}:old)}>
 <option value="">Keine Organisation</option>{data?.organizations.map(org=><option key={org.id} value={org.id}>{org.name}</option>)}
 </select></label>
 {!form.organizationId&&<label>Neue Organisation (optional)<input value={form.newOrganizationName} maxLength={200} onChange={e=>field("newOrganizationName",e.target.value)}/></label>}
 </fieldset>
 <div className={styles.actions}><button type="submit" disabled={working} className={styles.button+" "+styles.primary}>{working?"Wird gespeichert …":"Änderungen speichern"}</button><button type="button" disabled={working} className={styles.button} onClick={()=>dialog.current?.close()}>Abbrechen</button></div>
 </form>}
 {!form&&!working&&<div className={styles.actions}><button type="button" className={styles.button} onClick={()=>void open()}>Erneut versuchen</button><button type="button" className={styles.button} onClick={()=>dialog.current?.close()}>Schließen</button></div>}
 </dialog>
 <dialog ref={primaryDialog} className={styles.phoneDialog} aria-label="Hauptkontakt bearbeiten" onClose={()=>setPrimaryField(null)}>
 <h3>{primaryField==="email"?"Haupt-E-Mail-Adresse":"Hauptnummer"} ändern?</h3>
 <p>Möchtest du diesen Hauptkontakt wirklich ändern? Du kannst stattdessen einen zusätzlichen Kontakt hinzufügen.</p>
 <p>Die Änderung wird erst mit „Änderungen speichern“ übernommen.</p>
 <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>primaryDialog.current?.close()}>Abbrechen</button><button type="button" className={styles.button+" "+styles.primary} onClick={()=>{if(primaryField)setPrimaryEdits(old=>({...old,[primaryField]:true}));primaryDialog.current?.close();}}>Bearbeiten erlauben</button></div>
 </dialog>
 <dialog ref={removalDialog} className={styles.phoneDialog} aria-label="Kontakt entfernen" onClose={()=>setRemoval(null)}>
 <h3>Kontakt wirklich entfernen?</h3><p>{removal?.value || "Leeren Eintrag entfernen"}</p>
 <p>Gib zur Bestätigung <strong data-confirmation-code>{removal?.code}</strong> ein. Die Änderung wird erst mit „Änderungen speichern“ übernommen.</p>
 <label>Bestätigungscode<input autoFocus inputMode="numeric" autoComplete="off" maxLength={4} value={confirmation} onChange={e=>setConfirmation(e.target.value)}/></label>
 <div className={styles.actions}><button type="button" className={styles.button} onClick={()=>removalDialog.current?.close()}>Abbrechen</button><button type="button" className={styles.button} disabled={!removal||confirmation!==removal.code} onClick={()=>{
 if(!removal||confirmation!==removal.code)return;
 const {kind,index}=removal;
 if(kind==="phones")setPhoneCountries(old=>old.filter((_,i)=>i!==index));
 setForm(old=>old?{...old,[kind]:old[kind].filter((_,i)=>i!==index)}:old);
 removalDialog.current?.close();
 }}>Kontakt entfernen</button></div>
 </dialog></>;
}
