import {supabaseRequest} from '../quotes/supabase-rest';
import type {VoiceHotLead} from './voice-hot-leads';
export type LeadIntelligence={industry:string|null;researchStatus:string;reason:string|null;sources:string[];previousOrders:number|null;previousRequests:number|null};
export type Research={request_id:string;status:string;reasoning_short:string|null;firmographic_json:{industry?:string;email_domain?:string}|null;evidence_json:Array<{type?:string;url?:string|null;used_for?:string;evidence_code?:string}>|null;classifier_json?:Record<string,unknown>|null;evidence_provenance_valid:boolean;risk_flags:string[]|null};
type HistoryRequest={id:string;customer_id:string;created_at:string;status:string};
type HistoryOrder={shopify_order_id:string;customer_id:string;created_at:string;is_test:boolean;cancelled_at:string|null;current_total_price:number};
// The legacy NT-9 sales-role gate additionally requires a first-party business
// declaration. Industry evidence is independent: bind it to the recorded v4
// research call and the exact customer domain, without accepting the sales role.
function hasWebsiteIndustryEvidence(research:Research,domain:string|undefined){
 const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
 const c=object(research.classifier_json),db=object(c.db_validation),facts=object(c.domain_facts),p=object(c.evidence_provenance);
 if(!domain||c.classifier_version!=='segment_classifier_v7_20260821_treatment_shadow'||c.prompt_version!=='segment_prompt_v7_20260821_treatment_shadow'||c.treatment_contract!=='treatment_focus_v2_20260821_always_on'||c.segment!=='NT-9'||c.decision!=='classified'||typeof c.confidence!=='number'||c.confidence<0.82||c.confidence>1||!Array.isArray(c.risk_flags)||c.risk_flags.length)return false;
 if(!['contract_match','mapping_integrity','input_hash_current','context_tags_valid','evidence_semantics_shape_valid'].every(key=>db[key]===true))return false;
 if(facts.email_domain!==domain||facts.is_valid_dns_host!==true||facts.is_freemail!==false||facts.is_shared_provider!==false||facts.domain_lookup_allowed!==true)return false;
 if(p.valid!==true||p.validator_version!=='n8n_cx8_validator_v4'||p.research_contract!=='segment_research_v2_20260820_domain_filter'||p.research_performed!==true||p.research_call_count!==1||p.research_call_status!=='completed'||p.classifier_tool_call_count!==0||p.research_query!==`site:${domain} Unternehmen Leistungen Kundenprojekte Standorte Impressum`||typeof p.research_call_id!=='string'||!p.research_call_id.startsWith('ws_')||typeof p.research_response_id!=='string'||!p.research_response_id.startsWith('resp_'))return false;
 if(!Array.isArray(p.validated_positive_evidence_codes)||p.validated_positive_evidence_codes.length!==1||p.validated_positive_evidence_codes[0]!=='verified_direct_business'||!Array.isArray(p.verified_sources)||!p.verified_sources.length||!Array.isArray(research.evidence_json))return false;
 const sources=p.verified_sources.map(object);
 const validUrl=(value:unknown)=>{
  if(typeof value!=='string'||value.length>2048)return false;
  try{const u=new URL(value);const host=u.hostname.replace(/^www\./,'');return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password&&(host===domain||host.endsWith('.'+domain));}catch{return false;}
 };
 if(!sources.every(source=>validUrl(source.url)&&source.source_type==='web_search_call'&&source.source_ref===p.research_call_id&&source.research_response_ref===p.research_response_id))return false;
 const external=research.evidence_json.filter(e=>e.type==='web_search');
 return external.length>0&&external.every(e=>validUrl(e.url)&&sources.some(source=>source.url===e.url))&&external.some(e=>e.used_for==='segment_role'&&e.evidence_code==='verified_direct_business'&&sources.some(source=>source.url===e.url&&Array.isArray(source.validated_positive_evidence_codes)&&source.validated_positive_evidence_codes.includes('verified_direct_business')));
}
function industryLabel(value:string|undefined){
 const industry=value?.trim().slice(0,100)||null;
 if(industry&&/zahnarzt|zahnmedizin/i.test(industry))return 'Zahnarztpraxis';
 if(industry&&/arztpraxis|augenheilkunde|augenarzt/i.test(industry))return 'Arztpraxis';
 return industry;
}
export function summarizeLeadIntelligence(lead:Pick<VoiceHotLead,'id'|'customerId'|'requestCreatedAt'|'email'>,research:Research|undefined,requests:HistoryRequest[],orders:HistoryOrder[]):LeadIntelligence{
 const emailDomain=lead.email?.split('@')[1]?.toLowerCase();
 const matching=research?.firmographic_json?.email_domain?.toLowerCase()===emailDomain;
 const sources=[...new Set((research?.evidence_json||[]).flatMap(e=>{
  if(e.type!=='web_search'||!e.url||!matching)return [];
  try{const u=new URL(e.url);const host=u.hostname.replace(/^www\./,'');if(!['https:','http:'].includes(u.protocol)||u.username||u.password||!emailDomain||!(host===emailDomain||host.endsWith('.'+emailDomain)))return [];u.search='';u.hash='';return [u.toString()];}catch{return [];}
 }))].slice(0,4);
 const usable=!!research&&research.request_id===lead.id&&['shadow','accepted'].includes(research.status)&&(research.evidence_provenance_valid||hasWebsiteIndustryEvidence(research,emailDomain))&&!(research.risk_flags||[]).length&&sources.length>0;
 const before=Date.parse(lead.requestCreatedAt||'');
 const previousOrders=new Set(orders.filter(o=>o.customer_id===lead.customerId&&!o.is_test&&!o.cancelled_at&&Number(o.current_total_price)>0&&Date.parse(o.created_at)<before).map(o=>o.shopify_order_id)).size;
 const previousRequests=new Set(requests.filter(r=>r.customer_id===lead.customerId&&r.id!==lead.id&&Date.parse(r.created_at)<before&&!['internal_test','legacy_ghost','duplicate_closed'].includes(r.status)).map(r=>r.id)).size;
 return {industry:usable?industryLabel(research.firmographic_json?.industry):null,researchStatus:usable?'KI-Recherche mit Website-Beleg':research?'Einordnung noch zu prüfen':'Noch keine Recherche verfügbar',reason:research?.reasoning_short?.slice(0,500)||null,sources,previousOrders:Number.isFinite(before)?previousOrders:null,previousRequests:Number.isFinite(before)?previousRequests:null};
}
// Enrich only the visible page. Research runs at intake, never on this request path.
export async function enrichVoiceLeads(leads:VoiceHotLead[],strict=false):Promise<VoiceHotLead[]>{
 if(!leads.length)return leads;
 const requestIds=[...new Set(leads.map(l=>l.id))],customerIds=[...new Set(leads.map(l=>l.customerId))];
 async function pages<T>(table:string,select:string,filter:Record<string,string>,order:string){
  const all:T[]=[];
  for(let offset=0;offset<10000;offset+=500){const page=await supabaseRequest<T[]>(table,{signal:AbortSignal.timeout(8000)},{select,...filter,order,offset,limit:500});if(!Array.isArray(page))throw Error('Invalid intelligence response');all.push(...page);if(page.length<500)return all;}
  throw Error('History paging limit exceeded');
 }
 const [manualResult]=await Promise.allSettled([
  pages<{id:string;voice_industry:string|null}>('master_customers','id,voice_industry',{id:'in.('+customerIds.join(',')+')'},'id.asc')
 ]);
 const [researchResult,historyResult]=await Promise.allSettled([
  (async()=>{const latest=await pages<{request_id:string;classification_id:string}>('request_segmentation_latest_classification','request_id,classification_id',{request_id:'in.('+requestIds.join(',')+')'},'request_id.asc');if(!latest.length)return [];return pages<Research>('request_segment_classifications','request_id,status,reasoning_short,firmographic_json,evidence_json,classifier_json,evidence_provenance_valid,risk_flags',{id:'in.('+latest.map(x=>x.classification_id).join(',')+')'},'id.asc');})(),
  Promise.all([pages<HistoryRequest>('master_requests','id,customer_id,created_at,status',{customer_id:'in.('+customerIds.join(',')+')'},'id.asc'),pages<HistoryOrder>('customer_linked_shopify_orders','shopify_order_id,customer_id,created_at,is_test,cancelled_at,current_total_price',{customer_id:'in.('+customerIds.join(',')+')'},'shopify_order_id.asc,customer_id.asc')])
 ]);
 if(strict)for(const result of [manualResult,researchResult,historyResult])if(result.status==='rejected')throw result.reason;
 const research=researchResult.status==='fulfilled'?researchResult.value:[];
 const history=historyResult.status==='fulfilled'?historyResult.value:null;
 return leads.map(lead=>{const intelligence=summarizeLeadIntelligence(lead,research.find(r=>r.request_id===lead.id),history?.[0]||[],history?.[1]||[]);const manual=manualResult.status==='fulfilled'?manualResult.value.find(row=>row.id===lead.customerId)?.voice_industry:null;if(manual){intelligence.industry=manual;intelligence.researchStatus='Manuell bestätigt';intelligence.reason='Branche in der Kundenakte festgelegt. Diese Auswahl hat Vorrang vor der KI.';intelligence.sources=[];}if(!history){intelligence.previousOrders=null;intelligence.previousRequests=null;}if(!manual&&researchResult.status==='rejected')intelligence.researchStatus='Recherche momentan nicht verfügbar';if(manualResult.status==='rejected'){intelligence.industry=null;intelligence.researchStatus='Manuelle Branchenzuordnung momentan nicht verfügbar';intelligence.reason=null;intelligence.sources=[];}return {...lead,segment:lead.segment||(intelligence.industry?"B2B":null),intelligence};});
}
