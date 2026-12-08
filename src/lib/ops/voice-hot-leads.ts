import {rankLead,activityScore,type LeadRanking,type ActivityEvent,type ActivityVisit} from './voice-lead-ranking';
import {isLeadTest} from './voice-daily-list';
import {salesOpportunity,type SalesOpportunity} from './voice-opportunity';
import {readLeadAssessments,type AssessmentTarget} from './voice-lead-assessment';
import {reminderGroup,reminderTiming,type ReminderTiming} from "./voice-reminder-timing";
import {enrichVoiceLeads,summarizeLeadIntelligence,type Research,type LeadIntelligence} from './voice-lead-intelligence';
import {classifyReminder,type ReminderBuyer} from "./voice-reminder-priority";
import {Temporal} from "@js-temporal/polyfill";
import {getOfferById} from "./offers";
import {supabaseRequest,supabaseRpc,SupabaseRestError} from "@/lib/quotes/supabase-rest";
import {QuoteValidationError} from "@/lib/quotes/validation";
import {requireVoiceUuid} from "./voice-platform-contract";
import {berlinDate,shiftLeadDate,leadQueue,type HotLeadState,type LeadStage,type LeadProgress} from "./voice-hot-lead-rules";
import type {VoiceDirectoryContact} from "./voice-directory";
type Offer={id:string;trelloCardId:string|null;offerNumber:string|null;status:string;totalGross:number;totalNet?:number;currency:string;createdAt:string;sentAt:string|null;latestSentAt?:string|null;viewedAt:string|null;closed:boolean;priority?:{score:number;level:string;label:string;detail:string}|null};
type CallbackEvidence={request_id:string;kind:"retry"|"agreed"|"unknown";channel:"phone"|"email"|"note"|null;evidence:string|null;missed_at:string|null;missed_stage?:LeadStage|null};
type Candidate={contact_blocked?:boolean;callbackEvidence?:CallbackEvidence;timingGroup?:string|null;buyer?:ReminderBuyer;alias_cards?:string[];can_receive_callback?:boolean;stage?:LeadStage|null;due_at?:string|null;outcomes?:LeadProgress["outcomes"];offer_ids?:string[];id:string;request_id:string;customer_id:string;trello_card_id:string|null;title:string|null;created_at:string;status:string;deal_status:string|null;name:string|null;company:string|null;company_name:string|null;email:string|null;phone:string|null;additional_phones:string[];estimated_amount:number|null;list_status:LeadProgress["status"];source_at:string|null;handled_at:string|null;due_date:string|null;revision:number;last_confirmed_call:string|null;blocked:boolean;callback_at:string|null};
export type VoiceHotLead=VoiceDirectoryContact & {ranking?:LeadRanking;amountNet?:number|null;activityPoints?:number;opportunity?:SalesOpportunity;firstViewedAt?:string|null;lastViewedAt?:string|null;callbackKind?:"retry"|"agreed"|"unknown";callbackEvidence?:string|null;missedAt?:string|null;priorityStage?:LeadStage;priorityOverdueDays?:number;offerId?:string;offerViews?:number|null;callbackSource?:string;reminderTiming?:ReminderTiming|null;intelligence?:LeadIntelligence;buyer?:ReminderBuyer;calledAt?:string;canReceiveCallback?:boolean;firstSentAt:string|null;latestSentAt?:string|null;stage:LeadStage;indicators:ReturnType<typeof leadQueue>["indicators"];overdueDays:number;needsPlanning:boolean;dueAt:string|null;listStatus:LeadProgress["status"];score:Offer["priority"]|null;capturedAt:string;purchaseCompleted?:boolean;canSchedule:boolean;id:string;amount:number|null;currency:string;segment:"B2B"|"Privat"|null;sourceAt:string;offerNumber:string|null;reasons:string[];priority:number;revision:number;dueDate:string|null};
const invalid=(message:string)=>new QuoteValidationError(message,["invalid_hot_lead"],422);
// Keep independent batches concurrent, with a fixed limit and stable result order.
async function inBatches<T,R>(items:T[],read:(batch:T[])=>Promise<R[]>,concurrency=4){
 const results:R[]=[];
 for(let i=0;i<items.length;i+=100*concurrency){
  const pending:Promise<R[]>[]=[];
  for(let j=i;j<Math.min(i+100*concurrency,items.length);j+=100)pending.push(read(items.slice(j,j+100)));
  const settled=await Promise.allSettled(pending);
  for(const result of settled){if(result.status==='rejected')throw result.reason;results.push(...result.value);}
 }
 return results;
}
async function candidates(filter:Record<string,string>,includeAliases=true):Promise<Candidate[]>{
 const all:Candidate[]=[];
 for(let offset=0;offset<10000;offset+=500){
  const page=await supabaseRequest<Candidate[]>("voice_hot_lead_candidates",{signal:AbortSignal.timeout(15000)},{select:"*",...filter,order:"id.asc",offset,limit:500});
  if(!Array.isArray(page))throw Error("Invalid lead response");
  all.push(...page);if(page.length<500)return includeAliases?withOfferAliases(all):all;
 }
 throw Error("Lead result exceeds safe paging limit");
}
async function withOfferAliases(rows:Candidate[]){
 const refs=[...new Set(rows.map(r=>r.request_id))].filter(id=>/^[a-f0-9-]{36}$/i.test(id));
 const byRequest=new Map<string,string[]>();
 const aliases=await inBatches(refs,batch=>supabaseRequest<Array<{request_id:string;alias_trello_card_id:string}>>("trello_card_aliases",{signal:AbortSignal.timeout(15000)},{select:"request_id,alias_trello_card_id",request_id:"in.("+batch.join(",")+")",limit:10000}));
 for(const a of aliases)if(refs.includes(a.request_id)&&/^[a-f0-9]{24}$/.test(a.alias_trello_card_id)){
  byRequest.set(a.request_id,[...(byRequest.get(a.request_id)||[]),a.alias_trello_card_id]);
 }
 return rows.map(row=>({...row,alias_cards:byRequest.get(row.request_id)||[]}));
}
async function withBuyers(rows:Candidate[],strict=false){
 const ids=rows.map(row=>row.id).filter(id=>/^[a-f0-9-]{36}$/i.test(id));
 type BuyerRow={id:string;segment:string|null;segment_status:string|null;segment_source:string|null;segment_taxonomy_version:string|null};
 const records=await inBatches(ids,batch=>supabaseRequest<BuyerRow[]>("master_requests",{signal:AbortSignal.timeout(15000)},{select:"id,segment,segment_status,segment_source,segment_taxonomy_version",id:"in.("+batch.join(",")+")",limit:100}));
 const byId=new Map(records.map(row=>[row.id,row]));
 const industries=await inBatches([...new Set(rows.map(row=>row.customer_id))],batch=>supabaseRequest<{id:string;voice_industry:string|null}[]>("master_customers",{signal:AbortSignal.timeout(8000)},{select:"id,voice_industry",id:"in.("+batch.join(",")+")",limit:100}));
 const manualIndustry=new Map(industries.map(row=>[row.id,row.voice_industry]));
 // Load existing evidence in batches before global ranking; never start research or load customer history here.
 let research:Research[]=[];
 try{
  const researchIds=rows.map(row=>row.id).filter(id=>/^[a-f0-9-]{36}$/i.test(id));
  const latest=await inBatches(researchIds,batch=>supabaseRequest<Array<{request_id:string;classification_id:string}>>("request_segmentation_latest_classification",{signal:AbortSignal.timeout(8000)},{select:"request_id,classification_id",request_id:"in.("+batch.join(",")+")",limit:100}));
  research=await inBatches([...new Set(latest.map(x=>x.classification_id))],batch=>supabaseRequest<Research[]>("request_segment_classifications",{signal:AbortSignal.timeout(8000)},{select:"request_id,status,reasoning_short,firmographic_json,evidence_json,classifier_json,evidence_provenance_valid,risk_flags",id:"in.("+batch.join(",")+")",limit:100}));
 }catch(e){if(strict)throw e; /* Missing evidence uses the explicit broader-cohort fallback. */ }
 const researchById=new Map(research.map(row=>[row.request_id,row]));
 return rows.map(row=>{const record=byId.get(row.id);const buyer=classifyReminder({email:row.email,company:row.company||row.company_name,segment:record?.segment,segmentStatus:record?.segment_status,segmentSource:record?.segment_source,taxonomyVersion:record?.segment_taxonomy_version});const info=summarizeLeadIntelligence({id:row.id,customerId:row.customer_id,requestCreatedAt:row.created_at,email:row.email},researchById.get(row.id),[],[]);return {...row,buyer,timingGroup:reminderGroup(manualIndustry.get(row.customer_id)?undefined:buyer,manualIndustry.get(row.customer_id)||info.industry)};});
}
async function withCallbackEvidence(rows:Candidate[]){
 const ids=rows.filter(r=>r.list_status==='scheduled').map(r=>r.id).filter(id=>/^[a-f0-9-]{36}$/i.test(id));
 const evidence=await inBatches(ids,batch=>supabaseRequest<CallbackEvidence[]>("voice_callback_provenance",{signal:AbortSignal.timeout(8000)},{select:"*",request_id:"in.("+batch.join(",")+")",limit:100}));
 const byId=new Map(evidence.map(e=>[e.request_id,e]));
 return rows.map(row=>({...row,callbackEvidence:byId.get(row.id)}));
}
async function withOfferViews(rows:VoiceHotLead[],strict=false){
 const ids=[...new Set(rows.flatMap(r=>r.offerId?[r.offerId]:[]))];
 if(!ids.length)return rows;
 try{
  const counts=await inBatches(ids,batch=>supabaseRequest<{offer_id:string;view_count:number;first_viewed_at:string|null;last_viewed_at:string|null}[]>("offer_tracking_rollups",{signal:AbortSignal.timeout(5000)},{select:"offer_id,view_count,first_viewed_at,last_viewed_at",offer_id:"in.("+batch.join(",")+")",limit:100}));
  const byId=new Map(counts.map(r=>[r.offer_id,r]));
  return rows.map(r=>{const tracking=r.offerId?byId.get(r.offerId):null;return {...r,offerViews:tracking?.view_count??null,firstViewedAt:tracking?.first_viewed_at??null,lastViewedAt:tracking?.last_viewed_at??null};});
 }catch(e){if(strict)throw e;return rows.map(r=>({...r,offerViews:null}));}
}
async function withActivityScores(rows:VoiceHotLead[],now:Date){
 const ids=[...new Set(rows.flatMap(r=>r.offerId?[r.offerId]:[]))];
 async function read<T>(table:string,select:string){
  return inBatches(ids,async batch=>{
   const all:T[]=[];
   for(let offset=0;offset<50000;offset+=500){
    const page=await supabaseRequest<T[]>(table,{signal:AbortSignal.timeout(10000)},{select,offer_id:'in.('+batch.join(',')+')',order:'id.asc',offset,limit:500});
    if(!Array.isArray(page))throw Error('Invalid activity data');
    all.push(...page);if(page.length<500)return all;
   }
   throw Error('Offer activity exceeds safe paging limit');
  },2);
 }
 const [events,visits]=await Promise.all([
  read<ActivityEvent&{offer_id:string}>('offer_tracking_events','offer_id,event_type,created_at'),
  read<ActivityVisit&{offer_id:string}>('offer_tracking_visits','offer_id,active_seconds,first_seen_at,last_seen_at')
 ]);
 return rows.map(lead=>({...lead,activityPoints:activityScore(events.filter(e=>e.offer_id===lead.offerId),visits.filter(v=>v.offer_id===lead.offerId),now)}));
}
function offerCards(row:Candidate){return [...(row.trello_card_id?[row.trello_card_id]:[]),...(row.alias_cards||[])];}
async function offers(filter:{since:string}|{cardIds:string}|{ids:string}){
 const base=process.env.NEONTRIP_OFFERS_BASE_URL?.replace(/\/+$/,"");
 const key=process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY;
 if(!base||!key)throw Error("Offers connection unavailable");
 const all:Offer[]=[];let cursor:string|null=null;
 for(let page=0;page<100;page++){
  const query=new URLSearchParams({...filter,...(cursor?{cursor}:{})});
  const response=await fetch(base+"/api/internal/offers/voice-leads?"+query,{cache:"no-store",headers:{Authorization:"Bearer "+key},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error("Offers feed unavailable");
  const data=await response.json() as {results:Offer[];nextCursor:string|null};
  if(!Array.isArray(data.results)||data.results.some(x=>! /^[a-zA-Z0-9_-]{1,100}$/.test(x.id)|| (x.trelloCardId!==null&&!/^[a-f0-9]{24}(?::special:[0-9]{13})?$/.test(x.trelloCardId)) || !/^[A-Z]{3}$/.test(x.currency)||!Number.isFinite(x.totalGross)||(x.totalNet!=null&&(!Number.isFinite(x.totalNet)||x.totalNet<0))||!Number.isFinite(Date.parse(x.createdAt))||(x.sentAt!==null&&!Number.isFinite(Date.parse(x.sentAt)))||(x.latestSentAt!=null&&!Number.isFinite(Date.parse(x.latestSentAt)))||(x.priority!=null&&(!Number.isFinite(x.priority.score)||x.priority.score<0||x.priority.score>100||typeof x.priority.level!=="string"||typeof x.priority.label!=="string"))))throw Error("Invalid offers feed");
  all.push(...data.results);if(!data.nextCursor)return all;
  if(data.nextCursor===cursor)throw Error("Invalid offer cursor");cursor=data.nextCursor;
 }
 throw Error("Offers feed exceeds safe paging limit");
}
async function offersForRows(rows:Candidate[]){
 const cards=[...new Set(rows.flatMap(offerCards))].filter(x=>/^[a-f0-9]{24}$/.test(x));
 const ids=[...new Set(rows.flatMap(r=>r.offer_ids||[]))].filter(x=>/^[a-zA-Z0-9_-]{1,100}$/.test(x));
 const all=await inBatches(cards,batch=>offers({cardIds:batch.join(",")}));
 const missing=ids.filter(id=>!all.some(o=>o.id===id));
 all.push(...await inBatches(missing,batch=>offers({ids:batch.join(",")})));
 return [...new Map(all.map(o=>[o.id,o])).values()];
}
export function rowOffer(row:Candidate,all:Offer[],selectedId?:string|null){
 const matching=all.filter(o=>row.offer_ids?.includes(o.id)||(o.trelloCardId&&offerCards(row).includes(o.trelloCardId)));
 // Sent dates, activity and value belong to this offer, never to its siblings.
 if(selectedId)return matching.find(o=>o.id===selectedId);
 return matching.sort((a,b)=>Number(a.closed)-Number(b.closed)||Date.parse(b.createdAt)-Date.parse(a.createdAt))[0];
}
export function offerCanBeScheduled(row:Candidate,offer:Offer|undefined){
 const openOffer=Boolean(offer&&!offer.closed);
 const blocked=row.blocked&&!(openOffer&&row.contact_blocked===false);
 return !blocked&&!offer?.closed&&!['lost','closed','duplicate_closed','internal_test','legacy_ghost'].includes(row.status)
  &&!['lost','closed'].includes(row.deal_status||'')&&(!(row.status==='won'||row.deal_status==='won')||(openOffer&&row.contact_blocked===false));
}
// A later confirmed send starts another offer call without rewriting the previous audit.
function hasNewOfferCycle(row:Candidate,offer:Offer|undefined){
 return row.list_status==='reached'&&row.stage!=null&&row.stage>=2&&Boolean(row.handled_at&&offer?.sentAt&&offer.latestSentAt&&Date.parse(offer.sentAt)<=Date.parse(row.handled_at)&&Date.parse(offer.latestSentAt)>Date.parse(row.handled_at));
}
// Only an inquiry dismissal predating the first confirmed offer is superseded.
// This is a read projection: keep the original audit, revision and terminal gates.
function effectiveListStatus(row:Candidate,offer:Offer|undefined):Candidate['list_status']{
 if(hasNewOfferCycle(row,offer))return 'active';
 return row.list_status==='ignored'&&row.stage===1&&row.handled_at&&offer?.sentAt&&Date.parse(offer.sentAt)>Date.parse(row.handled_at)?'active':row.list_status;
}
function toLead(row:Candidate,offer:Offer|undefined,now=new Date()):VoiceHotLead{
 const queue=queueFor(row,offer,now);
 const sourceAt=[row.created_at,offer?.createdAt,offer?.sentAt,...(hasNewOfferCycle(row,offer)?[offer?.latestSentAt]:[])].filter((x):x is string=>Boolean(x)).sort((a,b)=>Date.parse(b)-Date.parse(a))[0];
 const phones=[...new Set([row.phone,...(row.additional_phones||[])].filter((p):p is string=>Boolean(p)))];
 const reasons=[...(row.due_date?["Wiedervorlage"]:[]),...(offer?.viewedAt?["Angebot angesehen"]:offer?["Angebot erstellt"]:["Neue Anfrage"])];
 return {...queue,amountNet:offer?.totalNet??null,priorityStage:row.callbackEvidence?.kind==="retry"?(row.outcomes?.[2]==='not_reached'?2:row.callbackEvidence.missed_stage??queue.stage):queue.stage,offerId:offer?.id,priorityOverdueDays:Math.max(0,Temporal.PlainDate.from(berlinDate(new Date(offer?.sentAt||row.created_at))).until(Temporal.PlainDate.from(berlinDate(now))).days),callbackKind:row.callbackEvidence?.kind??'unknown',callbackEvidence:row.callbackEvidence?.evidence,missedAt:row.callbackEvidence?.missed_at,callbackSource:row.callbackEvidence?.kind==='agreed'?({phone:'Telefon',email:'E-Mail',note:'Notiz'}[row.callbackEvidence.channel!]):row.callbackEvidence?.kind==='retry'?'Nicht erreicht':'Anlass nicht dokumentiert',reminderTiming:queue.stage===3?reminderTiming({group:row.timingGroup??null,totalNet:offer?.totalNet,currency:offer?.currency||"EUR",sentAt:offer?.sentAt??null},now):null,buyer:row.buyer??classifyReminder({email:row.email,company:row.company||row.company_name}),canReceiveCallback:row.can_receive_callback===true,firstSentAt:offer?.sentAt??null,latestSentAt:offer?.latestSentAt??offer?.sentAt??null,score:offer?.priority??null,listStatus:effectiveListStatus(row,offer),capturedAt:now.toISOString(),canSchedule:offerCanBeScheduled(row,offer),id:row.id,customerId:row.customer_id,requestId:row.request_id,displayName:row.name,company:row.company||row.company_name,email:row.email,phone:phones[0]||null,phoneNumbers:phones,requestTitle:row.title,requestCreatedAt:row.created_at,amount:offer?.totalGross??(row.estimated_amount==null?null:Number(row.estimated_amount)),currency:offer?.currency||"EUR",segment:(row.buyer??classifyReminder({email:row.email,company:row.company||row.company_name})).category,sourceAt,offerNumber:offer?.offerNumber||null,reasons,priority:(offer?.viewedAt?40:offer?25:10),revision:row.revision,dueDate:queue.dueDate};
}
function queueFor(row:Candidate,offer:Offer|undefined,now:Date){
 const fresh=hasNewOfferCycle(row,offer);
 return leadQueue(row.created_at,(fresh?offer?.latestSentAt:offer?.sentAt)??null,{status:effectiveListStatus(row,offer),stage:fresh?2:row.stage??null,dueDate:fresh?null:row.due_date,dueAt:fresh?null:row.due_at??null,outcomes:fresh?(row.outcomes?.[1]?{1:row.outcomes[1]}:{}):row.outcomes??{},handledAt:row.handled_at},row.callback_at,now);
}
// Promises precede commercial ranking. Only visible/due items reach this comparator.
export function compareLeadPriority(a:VoiceHotLead,b:VoiceHotLead){
 const promised=(lead:VoiceHotLead)=>lead.callbackKind==='agreed'&&(lead.listStatus==='scheduled'||Boolean(lead.dueAt));
 const aPromise=promised(a),bPromise=promised(b);
 if(aPromise!==bPromise)return aPromise?-1:1;
 if(aPromise&&bPromise){
  const due=(lead:VoiceHotLead)=>lead.dueAt?Date.parse(lead.dueAt):Temporal.ZonedDateTime.from(`${lead.dueDate}T00:00[Europe/Berlin]`).epochMilliseconds;
  return due(a)-due(b)||a.id.localeCompare(b.id);
 }
 return (b.ranking?.total??0)-(a.ranking?.total??0)||a.id.localeCompare(b.id);
}
export async function listVoiceHotLeads(filter:string,sort:string,offset:number,now=new Date(),status="all",score="all",age="all",staffId="",workset=false,reviewAll=false,strict=false){
 if(!["all","1","3","5","7","14","30","60","90"].includes(age)||!["called_today","today","recent","inquiries","inquiries_overdue","offers_today","offers_3days","offers_7days","ignored"].includes(filter)||!["priority","amount","newest","overdue","sent"].includes(sort)||!Number.isSafeInteger(offset)||offset<0||offset>10000||!["all","inquiry","offer","reminder"].includes(status)||!["all","very_hot","hot","warm_plus","warm","cold","low_intent","problem","paused","unknown"].includes(score))throw invalid("Ungültiger Listenfilter.");
 if(filter==="called_today")return listCalledToday(staffId,offset,now);
 const today=berlinDate(now);
 // Fixed rollout baseline: preserve the existing three-week workset, never age out its overdue items.
 const since="2026-11-02T00:00:00+01:00";
 const [candidateResult,offerResult]=await Promise.allSettled([
  candidates({or:`(created_at.gte.${since},list_status.not.is.null)`},false),
  offers({since}),
 ]);
 if(candidateResult.status==='rejected')throw candidateResult.reason;
 if(offerResult.status==='rejected')throw offerResult.reason;
 const rows=candidateResult.value,recentOffers=offerResult.value;
 const cards=[...new Set(recentOffers.flatMap(o=>o.trelloCardId&&/^[a-f0-9]{24}$/.test(o.trelloCardId)?[o.trelloCardId]:[]))];
 rows.push(...await inBatches(cards,batch=>candidates({trello_card_id:"in.("+batch.join(",")+")"},false)));
 const ids=recentOffers.map(o=>o.id);
 rows.push(...await inBatches(ids,batch=>candidates({offer_ids:"ov.{"+batch.join(",")+"}"},false)));
 const unique=await withOfferAliases([...new Map(rows.map(r=>[r.id,r])).values()].filter(r=>!isLeadTest(r)&&(!r.blocked||r.contact_blocked===false)&&r.list_status!=="no_followup"&&!["lost","closed","duplicate_closed","internal_test","legacy_ghost"].includes(r.status)));
 const [allOffers,buyerRows]=await Promise.all([offersForRows(unique),withBuyers(unique,strict).then(withCallbackEvidence)]);
 let results=buyerRows.flatMap(row=>{
  const offer=rowOffer(row,allOffers),lead=toLead(row,offer,now);
  if(filter==="ignored"?lead.listStatus!=="ignored":lead.listStatus==="ignored")return [];
  if(!lead.canSchedule||!row.request_id||(!reviewAll&&filter!=="ignored"&&!queueFor(row,offer,now).visible))return [];
  // Historical reached entries have no reliable stage: preserve dismissal without inventing outcomes.
  if(row.list_status==='reached'&&!row.stage&&row.source_at&&Date.parse(lead.sourceAt)<=Date.parse(row.source_at))return [];
  if(filter==='inquiries'||filter==='inquiries_overdue'){
   const created=berlinDate(new Date(row.created_at));
   if(lead.stage!==1||created>today||created<(filter==='inquiries'?today:shiftLeadDate(today,-3))||row.outcomes?.[1]||row.list_status==='not_reached'||row.last_confirmed_call)return [];
  }
  if(['offers_today','offers_3days','offers_7days'].includes(filter)){
   const sentDay=lead.latestSentAt?berlinDate(new Date(lead.latestSentAt)):null;
   const days=filter==='offers_today'?1:filter==='offers_3days'?3:7;
   if(!sentDay||sentDay>today||sentDay<shiftLeadDate(today,1-days))return [];
  }
  if(status!=="all"&&lead.stage!==({inquiry:1,offer:2,reminder:3} as Record<string,number>)[status])return [];
  if(score!=="all"&&(lead.score?.level??"unknown")!==score)return [];
  if(age!=="all"){
   const elapsed=lead.firstSentAt?now.getTime()-Date.parse(lead.firstSentAt):NaN;
   if(!Number.isFinite(elapsed)||elapsed<0||elapsed>Number(age)*86400000)return [];
  }
  lead.reasons=[lead.stage===1?"Anfrage eingegangen":lead.stage===2?"Erstes Angebot gesendet":"Reminder",...(lead.needsPlanning?["Nachfassen noch planen"]:[])];
  return [lead];
 });
 // Ranking inputs must cover the entire filtered queue, not only the first page.
 const assessments=await readLeadAssessments(results.map(r=>r.id),strict);
 results=await withOfferViews(await inBatches(results,batch=>enrichVoiceLeads(batch,strict),2),strict);
 results=await withActivityScores(results,now);
 results=results.map(lead=>{
  const input={firstSentAt:lead.firstSentAt,requestCreatedAt:lead.requestCreatedAt,amount:lead.amount,currency:lead.currency,segment:lead.segment,group:reminderGroup(lead.buyer,lead.intelligence?.industry??null),previousOrders:lead.intelligence?.previousOrders??null,previousRequests:lead.intelligence?.previousRequests??null,firstViewedAt:lead.firstViewedAt,lastViewedAt:lead.lastViewedAt,offerViews:lead.offerViews,communication:assessments.get(lead.id)??null};
  const opportunity=salesOpportunity(input,now);
  // Compare the same segment/value case at its current age and first send.
  // This removes the absolute segment propensity and communication/activity bonuses from timing.
  const baseline={...input,communication:null,firstViewedAt:null,lastViewedAt:null,offerViews:0};
  const current=salesOpportunity(baseline,now).days[0]?.probability??0;
  const initial=lead.firstSentAt?salesOpportunity(baseline,new Date(lead.firstSentAt)).days[0]?.probability??0:0;
  const ranking=rankLead({activity:lead.activityPoints??0,amountNet:lead.amountNet??null,currency:lead.currency,segment:lead.segment,group:input.group,timing:initial>0?100*current/initial:0,communication:input.communication,firstSentAt:lead.firstSentAt},now);
  return {...lead,opportunity,ranking};
 });
 const assessmentTargets:AssessmentTarget[]=results.map(lead=>({id:lead.id,customerId:lead.customerId,requestId:lead.requestId!,title:lead.requestTitle??null,offerNumber:lead.offerNumber,requestCreatedAt:lead.requestCreatedAt??null}));
 results.sort((a,b)=>(filter==="inquiries"||filter==="inquiries_overdue"?Date.parse(a.requestCreatedAt||a.sourceAt)-Date.parse(b.requestCreatedAt||b.sourceAt):sort==="amount"?(b.currency==="EUR"?b.amount??-1:-1)-(a.currency==="EUR"?a.amount??-1:-1):sort==="priority"?compareLeadPriority(a,b):sort==="overdue"?(b.priorityOverdueDays??b.overdueDays)-(a.priorityOverdueDays??a.overdueDays):sort==="sent"?Date.parse(b.latestSentAt||"1970-01-01")-Date.parse(a.latestSentAt||"1970-01-01"):Date.parse(b.sourceAt)-Date.parse(a.sourceAt))||a.id.localeCompare(b.id));
 return {results:workset?results:results.slice(offset,offset+30),assessmentTargets,nextOffset:!workset&&results.length>offset+30?offset+30:null,total:results.length,today};
}
// Call history deliberately includes handled/closed requests; it is not the active work queue.
async function listCalledToday(staffId:string,offset:number,now:Date){
 requireVoiceUuid(staffId,"Mitarbeiter");
 const today=berlinDate(now),start=Temporal.ZonedDateTime.from(`${today}T00:00[Europe/Berlin]`);
 const from=start.toInstant().toString(),until=start.add({days:1}).toInstant().toString();
 type Evidence={request_id:string|null;customer_id:string|null;called_at?:string;created_at?:string;dialed_at?:string;voice_call_sessions?:{bound_request_id:string|null;context_snapshot:{placetel_customer_id?:string}|null}};
 async function evidence(table:string,time:string,select:string,extra:Record<string,string>,order:string){
  const all:Evidence[]=[];
  for(let page=0;page<10000;page+=500){
   const rows=await supabaseRequest<Evidence[]>(table,{signal:AbortSignal.timeout(15000)},{select,staff_id:'eq.'+staffId,and:`(${time}.gte.${from},${time}.lt.${until})`,...extra,order,offset:page,limit:500});
   if(!Array.isArray(rows))throw Error('Invalid call history response');
   all.push(...rows);if(rows.length<500)return all;
  }
  throw Error('Call history exceeds safe paging limit');
 }
 const sources=await Promise.all([
  evidence('voice_manual_call_confirmations','called_at','request_id,customer_id,called_at',{revoked_at:'is.null'},'called_at.desc,id.asc'),
  evidence('voice_pilot_calls','created_at','request_id,customer_id,created_at',{direction:'eq.outbound',revision:'gt.0',or:'(answered_at.not.is.null,tracking_snapshot->>agentChannel.not.is.null)'},'created_at.desc,id.asc'),
  evidence('voice_phone_calls','created_at','request_id,customer_id,created_at',{direction:'eq.outbound',or:'(customer_status_rank.gt.0,customer_joined.eq.true)'},'created_at.desc,id.asc'),
  evidence('voice_placetel_calls','dialed_at','dialed_at,voice_call_sessions!inner(bound_request_id,context_snapshot)',{dispatch_status:'neq.rejected'},'dialed_at.desc,session_id.asc'),
 ]);
 const calls=sources.flat().map(c=>({requestId:c.request_id??c.voice_call_sessions?.bound_request_id,customerId:c.customer_id??c.voice_call_sessions?.context_snapshot?.placetel_customer_id,time:c.called_at??c.dialed_at??c.created_at}));
 const customerIds=[...new Set(calls.flatMap(c=>c.customerId&&/^[a-f0-9-]{36}$/i.test(c.customerId)?[c.customerId]:[]))];
 const rows:Candidate[]=[];
 for(let i=0;i<customerIds.length;i+=100)rows.push(...await candidates({customer_id:'in.('+customerIds.slice(i,i+100).join(',')+')'}));
 const matched=rows.flatMap(row=>{
  const call=calls.filter(c=>c.customerId===row.customer_id&&(c.requestId===row.request_id||c.requestId===row.id)&&c.time).sort((a,b)=>Date.parse(b.time!)-Date.parse(a.time!))[0];
  return call?[{row,time:call.time!}]:[];
 });
 const allOffers=await offersForRows(matched.map(x=>x.row));
 const results=matched.map(({row,time})=>({...toLead(row,rowOffer(row,allOffers),now),calledAt:time})).sort((a,b)=>Date.parse(b.calledAt)-Date.parse(a.calledAt)||a.id.localeCompare(b.id));
 return {results:await withOfferViews(await enrichVoiceLeads(results.slice(offset,offset+30))),nextOffset:results.length>offset+30?offset+30:null,total:results.length,today};
}
export async function voiceDirectoryAmounts(customerIds:string[],selectedOfferId?:string|null){
 if(customerIds.length>100)throw invalid("Zu viele Kontakte.");
 const ids=customerIds.map(id=>requireVoiceUuid(id,"Kunde"));
 if(!ids.length)return {results:[]};
 const rows=await withCallbackEvidence(await candidates({customer_id:"in.("+ids.join(",")+")"}));
 const allOffers=await offersForRows(rows);
 const refs=[...new Set(rows.map(r=>r.request_id))].filter(id=>/^[a-f0-9-]{36}$/i.test(id));
 const purchased=await inBatches(refs,batch=>supabaseRequest<Array<{request_id:string}>>("sales_call_cadence_state",{}, {select:"request_id",request_id:"in.("+batch.join(",")+")",purchase_signal:"eq.true",cadence_finished:"eq.true",limit:100}));
 const purchasedIds=new Set(purchased.map(r=>r.request_id));
 return {results:await withOfferViews(rows.map(r=>{const offer=rowOffer(r,allOffers,selectedOfferId);return {...toLead(r,offer),canSchedule:(!selectedOfferId||Boolean(offer))&&offerCanBeScheduled(r,offer),purchaseCompleted:offer?["ACCEPTED","COMPLETED","DOWNLOADED"].includes(offer.status):purchasedIds.has(r.request_id)||r.status==='won'||r.deal_status==='won'};}).sort((a,b)=>Date.parse(b.sourceAt)-Date.parse(a.sourceAt)))};
}
export async function saveVoiceHotLead(input:Record<string,unknown>){
 const requestId=requireVoiceUuid(input.id,"Anfrage"),customerId=requireVoiceUuid(input.customerId,"Kunde");
 if(!["ignored","reached","called","scheduled","not_reached","no_followup","active"].includes(String(input.status))||!Number.isSafeInteger(input.revision)||Number(input.revision)<0)throw invalid("Ungültiger Listenstatus.");
 if(typeof input.sourceAt!=="string"||!Number.isFinite(Date.parse(input.sourceAt))||Date.parse(input.sourceAt)>Date.now()+60000)throw invalid("Ungültiger Anfragestand.");
 let dueDate:null|string=null;
 const agreement=input.agreementChannel!=null;
 if(agreement&&(input.status!=='scheduled'||!['phone','email','note'].includes(String(input.agreementChannel))||typeof input.agreementEvidence!=='string'||input.agreementEvidence.trim().length<5||input.agreementEvidence.trim().length>1000))throw invalid("Bitte die Kundenabsprache mit Quelle und kurzem Inhalt dokumentieren.");
 const callback=input.action==='received_callback';
 if(callback&&input.status!=='reached')throw invalid("Ungültiger Rückrufstatus.");
 const followup=input.status==='not_reached'?input.followup:null;
 if(followup!=null&&!['scheduled','ignored'].includes(String(followup)))throw invalid("Ungültige Wiedervorlage.");
 if(input.status==="scheduled"||followup==='scheduled'){
  try{if(typeof input.dueDate!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate))throw Error();dueDate=shiftLeadDate(input.dueDate,0);}catch{throw invalid("Bitte ein gültiges Datum wählen.");}
  if(dueDate<berlinDate())throw invalid("Das Datum darf nicht in der Vergangenheit liegen.");
 }
 const actionId=requireVoiceUuid(input.actionId,"Aktion");
 if(![1,2,3].includes(Number(input.stage))||typeof input.capturedAt!=="string"||!Number.isFinite(Date.parse(input.capturedAt))||Date.parse(input.capturedAt)>Date.now()+60000)throw invalid("Ungültige Anrufstufe.");
 let dueAt:string|null=null;
 if(input.dueAt!=null){
  if(input.status!=="scheduled"||typeof input.dueAt!=="string"||!Number.isFinite(Date.parse(input.dueAt))||Date.parse(input.dueAt)<=Date.now()||berlinDate(new Date(input.dueAt))!==dueDate)throw invalid("Ungültiger Rückruftermin.");
  dueAt=input.dueAt;
 }
 const row=(await candidates({id:"eq."+requestId,customer_id:"eq."+customerId}))[0];
 if(!row)throw invalid("Vorgang nicht gefunden.");
 const offer=rowOffer(row,await offersForRows([row]),typeof input.offerId==="string"?input.offerId:null);
 if(input.offerId&&!offer)throw invalid("Das ausgewählte Angebot gehört nicht zu diesem Vorgang.");
 if(!toLead(row,offer).canSchedule)throw invalid("Dieser Vorgang ist bereits abgeschlossen oder gesperrt.");
 // A captured inquiry call may finish after the first send; never reclassify it.
 const captured=Date.parse(input.capturedAt);
 if(Number(input.stage)===1&&offer?.sentAt&&Date.parse(offer.sentAt)<=captured)throw invalid("Anrufstufe veraltet. Bitte aktualisieren.");
 if(Number(input.stage)>1&&(!offer?.sentAt||Date.parse(offer.sentAt)>captured))throw invalid("Das Angebot war zu diesem Zeitpunkt noch nicht gesendet.");
 try{
  if(callback)return await supabaseRpc("receive_voice_hot_lead_callback",{p_request_id:requestId,p_customer_id:customerId,p_revision:input.revision,p_stage:Number(input.stage),p_action_id:actionId,p_captured_at:input.capturedAt});
  if(agreement)return await supabaseRpc("save_voice_agreed_callback",{p_request_id:requestId,p_customer_id:customerId,p_source_at:input.sourceAt,p_due_date:dueDate,p_due_at:dueAt,p_revision:input.revision,p_stage:Number(input.stage),p_action_id:actionId,p_captured_at:input.capturedAt,p_channel:input.agreementChannel,p_evidence:String(input.agreementEvidence).trim()});
  return await supabaseRpc(followup?"save_voice_hot_lead_followup":"save_voice_hot_lead_v2",{...(followup?{p_followup:followup}:{}),p_request_id:requestId,p_customer_id:customerId,p_status:input.status,p_source_at:input.sourceAt,p_due_date:dueDate,p_due_at:dueAt,p_revision:input.revision,p_stage:Number(input.stage),p_action_id:actionId,p_captured_at:input.capturedAt});}
 catch(error){
  if(error instanceof SupabaseRestError&&String(error.details).includes("callback_unavailable"))throw invalid("Dieser Rückruf wurde bereits erfasst oder es gibt keinen offenen Anrufversuch. Bitte aktualisieren.");
  if(error instanceof SupabaseRestError&&String(error.details).includes("revision_conflict")){
   // Another operator may already have saved this exact outcome. Re-read, never replay a write.
   if(input.status==='reached'&&!callback){
    const latest=(await candidates({id:"eq."+requestId,customer_id:"eq."+customerId}))[0];
    if(latest?.list_status==='reached'&&latest.stage===Number(input.stage)&&latest.outcomes?.[Number(input.stage) as LeadStage]==='reached'&&latest.source_at&&Date.parse(latest.source_at)===Date.parse(input.sourceAt)){
     return {status:'reached',revision:latest.revision,alreadySaved:true};
    }
   }
   throw new QuoteValidationError("Dieser Eintrag wurde inzwischen geändert. Bitte aktualisieren.",["revision_conflict"],409);
  }
  throw error;
 }
}

export async function undoVoiceHotLead(input:Record<string,unknown>,apply=false){
 const actionId=requireVoiceUuid(input.actionId,"Aktion");
 if(apply&&(!Number.isSafeInteger(input.revision)||Number(input.revision)<1))throw invalid("Ungültiger Stand.");
 try{return await supabaseRpc("undo_voice_hot_lead",{p_action_id:actionId,p_apply:apply,p_revision:apply?input.revision:null});}
 catch(error){
  if(error instanceof SupabaseRestError&&String(error.details).includes("revision_conflict"))throw new QuoteValidationError("Dieser Eintrag wurde inzwischen geändert. Rückgängig ist nicht mehr möglich.",["revision_conflict"],409);
  if(error instanceof SupabaseRestError&&String(error.details).includes("undo_unavailable"))throw invalid("Dieser Schritt kann nicht mehr rückgängig gemacht werden.");
  throw error;
 }
}

export async function getVoiceDeclineOffer(customerId:string,requestId:string,offerId:string,allowLost=false){
 requireVoiceUuid(customerId,"Kunde");
 if(!requestId||requestId.length>160||/[\u0000-\u001f]/.test(requestId)||!/^[a-zA-Z0-9_-]{1,100}$/.test(offerId))throw invalid("Wähle einen eindeutigen Kundenvorgang mit Angebot.");
 const rows=await candidates({customer_id:"eq."+customerId,request_id:"eq."+requestId});
 if(rows.length!==1||rows[0].customer_id!==customerId||rows[0].request_id!==requestId)throw invalid("Kunde und Vorgang sind nicht eindeutig zugeordnet.");
 const row=rows[0],all=await offersForRows(rows);
 const matching=all.filter(o=>row.offer_ids?.includes(o.id)||(row.trello_card_id&&o.trelloCardId===row.trello_card_id));
 if(!matching.some(offer=>offer.id===offerId))throw invalid("Das Angebot ist nicht eindeutig zugeordnet. Bitte im Angebotsystem prüfen.");
 const offer=await getOfferById(offerId);
 const referenceRequest=offer.documentReference?.match(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0].toLowerCase();
 const sameCard=Boolean(row.trello_card_id&&offer.trelloCardId===row.trello_card_id);
 const explicitlyLinked=row.offer_ids?.includes(offerId)===true;
 const linkedVariant=explicitlyLinked&&Boolean(row.trello_card_id&&offer.trelloCardId?.startsWith(row.trello_card_id+":special:"));
 if(offer.offerId!==offerId || (referenceRequest&&referenceRequest!==requestId.toLowerCase())
  || (row.trello_card_id&&offer.trelloCardId!==row.trello_card_id&&!linkedVariant)
  || (!referenceRequest&&!sameCard&&!explicitlyLinked))throw invalid("Die Angebotszuordnung wurde geändert.");
 if(offer.acceptance||offer.acceptedAt||!["DRAFT","SENT","VIEWED",...(allowLost?["LOST"]:[])].includes(offer.status))
  throw new QuoteValidationError("Dieses Angebot ist bereits abgeschlossen oder angenommen.",["offer_closed"],409);
 return offer;
}
