import {createHash,randomBytes,randomUUID} from 'node:crypto';
import {mkdirSync,openSync,closeSync,writeFileSync,fsyncSync,readFileSync,renameSync,existsSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {z} from 'zod';
import {annotateDhlLabel} from './dhl-label.js';
import type {Draft,Offer,PreviewStore} from './dhl-preview.js';
const ascii=z.string().trim().min(1).regex(/^[\x20-\x7e]+$/);
export const bookingDetailsSchema=z.object({reference:ascii.max(35),description:ascii.max(70),customs:z.object({invoiceNumber:ascii.max(35),invoiceDate:z.iso.date(),exportReason:ascii.max(70),items:z.array(z.object({description:ascii.max(70),quantity:z.number().int().positive().max(99999),unitPrice:z.number().positive(),hsCode:z.string().regex(/^\d{6,10}$/),originCountry:z.string().regex(/^[A-Z]{2}$/),netWeightKg:z.number().positive()}).strict()).min(1).max(100)}).strict().optional()}).strict();
export type BookingDetails=z.infer<typeof bookingDetailsSchema>;
export const pickupPreferencesSchema=z.object({location:z.enum(['Frontdoor','Backdoor','Reception']).optional(),instructions:z.string().trim().max(75).refine(v=>!/[\u0000-\u001f\u007f]/u.test(v),'Kontrollzeichen sind nicht erlaubt.').optional()}).strict();
export const pickupSchema=pickupPreferencesSchema.extend({readyByTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),closeTime:z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)}).strict().refine(p=>p.readyByTime<p.closeTime);
export const bookingReviewSchema=z.object({previewId:z.uuid(),version:z.number().int().positive(),offerId:z.string().min(1).max(200),details:bookingDetailsSchema,pickup:pickupSchema.optional()}).strict();
export type ReviewArgs=z.infer<typeof bookingReviewSchema>;
export type ShipmentInput={draft:Draft;offer:Offer;details:BookingDetails;pickup?:ReviewArgs['pickup']};
type Document={typeCode:string;imageFormat:string;content:string};
export type ShipmentResponse={shipmentTrackingNumber?:string;dispatchConfirmationNumber?:string;documents?:Document[]};
type RecordEntry={owner:string;reference:string;status:'pending'|'booked'|'unknown';createdAt:string;trackingNumber?:string;pickupConfirmation?:string;documents?:Document[];failureNotification?:unknown;relabel?:Draft['relabel'];labelFailureNotification?:unknown};
type Dependencies={directory:string;previews:PreviewStore;rates:(draft:Draft)=>Promise<{offers:Offer[];warnings:string[]}>;validate:(input:ShipmentInput)=>Promise<void>;create:(input:ShipmentInput)=>Promise<ShipmentResponse>;tracking:(awb:string)=>Promise<unknown>;alert:(actionId:string,code:string)=>Promise<unknown>};
export function createBookingService(d:Dependencies){
 mkdirSync(d.directory,{recursive:true,mode:0o700});
 const probe=join(d.directory,'.writable-'+randomUUID());const probeFd=openSync(probe,'wx',0o600);try{writeFileSync(probeFd,'ok');fsyncSync(probeFd);}finally{closeSync(probeFd);unlinkSync(probe);}
 const syncDirectory=()=>{const fd=openSync(d.directory,'r');try{fsyncSync(fd);}finally{closeSync(fd);}};
 const path=(reference:string)=>join(d.directory,createHash('sha256').update(reference.trim().toUpperCase()).digest('hex')+'.json');
 const save=(entry:RecordEntry,exclusive=false)=>{const target=path(entry.reference),file=exclusive?target:target+'.'+randomUUID()+'.tmp';const fd=openSync(file,exclusive?'wx':'w',0o600);try{writeFileSync(fd,JSON.stringify(entry));fsyncSync(fd);}finally{closeSync(fd);}if(!exclusive)renameSync(file,target);syncDirectory();};
 const read=(owner:string,reference:string):RecordEntry=>{const e=JSON.parse(readFileSync(path(reference),'utf8')) as RecordEntry;if(e.owner!==owner)throw Error('Sendung für diesen Zugang nicht verfügbar.');return e;};
 const reviews=new Map<string,{owner:string;args:ReviewArgs;input:ShipmentInput;expiresAt:number}>();
 const same=(a:Offer,b:Offer)=>a.shippingDate===b.shippingDate&&a.productCode===b.productCode&&a.localProductCode===b.localProductCode&&a.amount===b.amount&&a.currency===b.currency&&a.environment===b.environment&&a.deliveryDate===b.deliveryDate;
 const current=(owner:string,args:ReviewArgs)=>{const p=d.previews.get(owner,args.previewId,args.version);const o=p.offers.find(x=>x.id===args.offerId);if(!o)throw Error('Tarif nicht mehr verfügbar.');return {p,o};};
 const fresh=async(input:ShipmentInput)=>{const r=await d.rates({...input.draft,shippingDates:[input.offer.shippingDate]});const offer=r.offers.find(o=>same(o,input.offer));if(!offer)throw Error('Tarif oder Liefertermin geändert. Bitte Preise neu abfragen und erneut bestätigen.');
  if(input.pickup){const w=offer.pickupWindow;const localNow=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(new Date()).replace(' ','T');
   if(!w?.available||input.pickup.readyByTime<w.earliest||input.pickup.closeTime>w.latest||w.cutoff&&localNow>=w.cutoff)throw Error('Abholfenster von DHL nicht verfügbar oder Annahmeschluss erreicht. Bitte einen anderen Termin wählen.');
  }};
 return {
  async review(owner:string,value:unknown){
   const args=bookingReviewSchema.parse(value);const {p,o}=current(owner,args);
   if(p.draft.relabel?.orderName&&p.draft.relabel.orderName.replace(/^#/,'').toUpperCase()!==args.details.reference.replace(/^#/,'').toUpperCase())throw Error('Alte DHL-Nummer gehört zu einer anderen Auftragsreferenz. Zuordnung prüfen.');
   if(!p.draft.bookingDetails||JSON.stringify(p.draft.bookingDetails)!==JSON.stringify(args.details))throw Error('Sendungsinhalt stimmt nicht mit der angezeigten Vorschau überein. Bitte im Chat neu vorbereiten.');
   if(existsSync(path(args.details.reference)))throw Error('Für diese Auftragsreferenz existiert bereits ein Buchungsversuch. Status prüfen; nicht mit anderer Referenz wiederholen.');
   if(Date.parse(o.shippingDate)<=Date.now())throw Error('Versandtermin liegt nicht mehr in der Zukunft.');
   const input:ShipmentInput={draft:p.draft,offer:o,details:args.details,...(args.pickup?{pickup:args.pickup}:{})};
   await fresh(input);await d.validate(input);current(owner,args);
   for(const [k,v] of reviews)if(v.expiresAt<=Date.now()||v.owner===owner&&v.args.previewId===args.previewId)reviews.delete(k);
   if(reviews.size>=100)throw Error('Zu viele offene Bestätigungen.');
   const confirmationToken=randomBytes(32).toString('hex'),expiresAt=Math.min(p.expiresAt,Date.now()+120000);
   reviews.set(confirmationToken,{owner,args,input,expiresAt});
   return {confirmationToken,expiresAt,...input,warning:'Kostenpflichtige Buchung. DHL-Preis ist eine Schätzung; nachträgliche Zuschläge und Einfuhrabgaben können hinzukommen.'};
  },
  async book(owner:string,token:string){
   const review=reviews.get(token);if(!review||review.owner!==owner||review.expiresAt<=Date.now())throw Error('Bestätigung fehlt oder ist abgelaufen. Bitte Maske erneut prüfen.');
   reviews.delete(token);current(owner,review.args);await fresh(review.input);current(owner,review.args);
   if(review.expiresAt<=Date.now())throw Error('Bestätigung abgelaufen.');
   const entry:RecordEntry={owner,reference:review.args.details.reference,status:'pending',createdAt:new Date().toISOString(),relabel:review.input.draft.relabel};
   save(entry,true); // Durable exclusive claim MUST precede the only external write. Never auto-retry.
   try{
    const result=await d.create(review.input);
    if(!result.shipmentTrackingNumber||!/^\d{10}$/.test(result.shipmentTrackingNumber))throw Error('missing_awb');
    entry.trackingNumber=result.shipmentTrackingNumber;entry.pickupConfirmation=result.dispatchConfirmationNumber;entry.documents=result.documents??[];entry.status='booked';save(entry);
    if(!entry.documents.some(x=>x.typeCode==='label')||(review.input.pickup&&!entry.pickupConfirmation)){entry.failureNotification=await d.alert(createHash('sha256').update(entry.reference).digest('hex'),'dhl_incomplete_result').catch(()=>({status:'unknown',deliveryConfirmed:false}));save(entry);}
    return {status:entry.status,booked:true,reference:entry.reference,trackingNumber:entry.trackingNumber,pickupConfirmation:entry.pickupConfirmation??null,labelCount:entry.documents.length};
   }catch{
    if(!entry.trackingNumber)entry.status='unknown';try{save(entry);}catch{/* original pending claim continues to block duplicates */}
    entry.failureNotification=await d.alert(createHash('sha256').update(entry.reference).digest('hex'),'dhl_booking_unconfirmed').catch(()=>({status:'unknown',deliveryConfirmed:false}));try{save(entry);}catch{}
    throw Error('Buchungsergebnis unklar. Nicht erneut buchen. Auftragsreferenz bei DHL prüfen; eine Wiederholung ist gesperrt.');
   }
  },
  get(owner:string,reference:string){const {documents,...e}=read(owner,reference);return {...e,labelCount:documents?.length??0};},
  async label(owner:string,reference:string,index:number){
   const e=read(owner,reference),doc=e.documents?.[index];
   if(e.status!=='booked'||!doc||doc.imageFormat.toUpperCase()!=='PDF'||!Buffer.from(doc.content,'base64').subarray(0,5).equals(Buffer.from('%PDF-')))throw Error('PDF nicht verfügbar. Keine erneute Buchung auslösen.');
   // Legacy bookings and commercial invoices keep their original documents.
   if(doc.typeCode!=='label'||!e.relabel)return doc;
   try{return {...doc,content:Buffer.from(await annotateDhlLabel(Buffer.from(doc.content,'base64'),e.relabel.incomingTrackingNumber)).toString('base64')};}
   catch{
    if(!e.labelFailureNotification){e.labelFailureNotification=await d.alert(createHash('sha256').update(e.reference).digest('hex'),'dhl_label_annotation_failed').catch(()=>({status:'unknown',deliveryConfirmed:false}));save(e);}
    throw Error('Sendung ist gebucht, aber der Label-Aufdruck ist fehlgeschlagen. Nicht erneut buchen oder ungeprüft drucken. Support muss das Original-Label prüfen.');
   }
  },
  async track(owner:string,reference:string){const e=read(owner,reference);if(!e.trackingNumber)throw Error('Noch keine bestätigte Sendungsnummer.');return d.tracking(e.trackingNumber);},
 };
}
export type BookingService=ReturnType<typeof createBookingService>;
