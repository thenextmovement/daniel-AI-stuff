import {contactSegment} from './voice-hot-lead-rules';
import {getKnownCustomerSegmentOption,isConfirmedCustomerSegmentAuthority} from './customer-segments';
type BuyerInput={email?:string|null;company?:string|null;segment?:string|null;segmentStatus?:string|null;segmentSource?:string|null;taxonomyVersion?:string|null};
export type ReminderBuyer={category:'B2B'|'Privat'|null;label:string|null;emailType:string|null;confirmed:boolean;highPotential:boolean};
export function classifyReminder(input:BuyerInput):ReminderBuyer{
 const email=contactSegment(input.email??null);
 const emailType=email==='Privat'?'Private E-Mail':email==='B2B'?'Firmen-Domain':null;
 const confirmed=isConfirmedCustomerSegmentAuthority({segment:input.segment,status:input.segmentStatus,source:input.segmentSource,taxonomyVersion:input.taxonomyVersion});
 const option=confirmed?getKnownCustomerSegmentOption(input.segment):null;
 if(option)return {category:option.segment==='NT-8'?'Privat':'B2B',label:option.cx8Label||option.legacyLabel,emailType,confirmed:true,highPotential:['NT-1','NT-4','NT-5','NT-6'].includes(option.segment)};
 // Company hints are visibly uncertain; neither product text nor the email domain proves buyer role.
 const company=input.company?.trim()||'';
 const business=/\b(gmbh|ohg|kg|ag|ug|restaurant|gastronomie|hotel|café|cafe|agentur|werbetechnik|messebau|ladenbau|architekt|immobilien)\b/i.test(company);
 return {category:business?'B2B':null,label:business?'Geschäftskunde (Hinweis)':null,emailType,confirmed:false,highPotential:false};
}
