import {QuoteValidationError} from '../quotes/validation';
import {supabaseRequest} from '../quotes/supabase-rest';
import {summarizeLeadIntelligence,type Research} from './voice-lead-intelligence';
export function validateIndustry(value:unknown):string|null{
 if(value===null)return null;
 if(typeof value!=='string'||!value.trim()||value.length>100||/[\u0000-\u001f\u007f]/.test(value))throw new QuoteValidationError('Bitte eine Branche auswählen oder unter Sonstiges eintragen.',['invalid_industry'],422);
 return value.trim();
}
export async function readIndustry(customer:{id:string;email:string;organization_id:string;voice_industry?:string|null},requestId?:string){
 if(!requestId)return {industry:customer.voice_industry||null,industrySource:customer.voice_industry?'Manuell bestätigt':null};
 const rows=await supabaseRequest<{id:string;created_at:string}[]>('master_requests',{},{select:'id,created_at',customer_id:'eq.'+customer.id,organization_id:'eq.'+customer.organization_id,request_id:'eq.'+requestId,limit:2});
 if(rows.length!==1)throw new QuoteValidationError('Vorgang gehört nicht eindeutig zu diesem Kunden.',['request_not_found'],404);
 if(customer.voice_industry)return {industry:customer.voice_industry,industrySource:'Manuell bestätigt'};
 try{
 const [latest]=await supabaseRequest<{classification_id:string}[]>('request_segmentation_latest_classification',{},{select:'classification_id',request_id:'eq.'+rows[0].id,limit:1});
 if(!latest)return {industry:null,industrySource:null};
 const [research]=await supabaseRequest<Research[]>('request_segment_classifications',{},{select:'request_id,status,reasoning_short,firmographic_json,evidence_json,classifier_json,evidence_provenance_valid,risk_flags',id:'eq.'+latest.classification_id,limit:1});
 const info=summarizeLeadIntelligence({id:rows[0].id,customerId:customer.id,requestCreatedAt:rows[0].created_at,email:customer.email},research,[],[]);
 return {industry:info.industry,industrySource:info.industry?info.researchStatus:null};
 }catch{return {industry:null,industrySource:'Branchenrecherche momentan nicht verfügbar'};}
}
