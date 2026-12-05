import {supabaseRequest} from '../quotes/supabase-rest';
import {QuoteValidationError} from '../quotes/validation';
export type DealEvent={id:string;at:string;label:string;source:string};
export function buildDealTimeline(createdAt:string,rows:DealEvent[]){
 const start=Date.parse(createdAt);if(!Number.isFinite(start))throw Error('Anfragezeitpunkt fehlt');
 let omitted=0;
 const unique=new Map<string,DealEvent>();
 for(const row of rows){const at=Date.parse(row.at);if(!Number.isFinite(at)||at<start){omitted++;continue;}unique.set(row.id,row);}
 const sorted=[{id:'inquiry',at:createdAt,label:'Anfrage eingegangen',source:'Gespeicherter Eingang'},...unique.values()].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at)||(a.id==='inquiry'?-1:b.id==='inquiry'?1:a.id.localeCompare(b.id)));
 return {omitted,events:sorted.map((event,i)=>({...event,elapsedSeconds:i?Math.round((Date.parse(event.at)-Date.parse(sorted[i-1].at))/1000):0,sinceInquirySeconds:Math.round((Date.parse(event.at)-start)/1000)}))};
}
export async function readDealAnalysis(customerId:string,requestId:string){
 const [tenant]=await supabaseRequest<{id:string}[]>('crm_organizations',{},{select:'id',slug:'eq.neontrip',limit:1});
 if(!tenant)throw new QuoteValidationError('Mandant nicht gefunden.',['tenant_not_found'],404);
 const requests=await supabaseRequest<{id:string;request_id:string;created_at:string;status:string;segment:string|null}[]>('master_requests',{},{select:'id,request_id,created_at,status,segment',customer_id:'eq.'+customerId,organization_id:'eq.'+tenant?.id,request_id:'eq.'+requestId,limit:2});
 if(!tenant||requests.length!==1)throw new QuoteValidationError('Vorgang nicht eindeutig gefunden.',['request_not_found'],404);
 const request=requests[0],refs=[request.id,request.request_id];
 async function pages<T>(table:string,select:string,filters:Record<string,string>,order='id.asc'){
  const all:T[]=[];for(let offset=0;offset<10000;offset+=500){const part=await supabaseRequest<T[]>(table,{signal:AbortSignal.timeout(10000)},{select,...filters,order,offset,limit:500});all.push(...part);if(part.length<500)return all;}throw Error('Verlauf zu groß');
 }
 const filters={request_id:'in.('+refs.join(',')+')'};
 const sources:[string,()=>Promise<DealEvent[]>][]=[
 ['Angebotsverlauf',async()=>{const rows=await pages<{id:string;event_type:string;event_at:string;offer_number:string|null}>('ops_offer_events','id,event_type,event_at,offer_number',filters);const names:Record<string,string>={offer_sent:'Angebot versendet',offer_viewed:'Angebot angesehen',offer_pdf_downloaded:'Angebot heruntergeladen',offer_accepted:'Angebot angenommen'};return rows.filter(r=>names[r.event_type]).map(r=>({id:'offer:'+r.id,at:r.event_at,label:names[r.event_type]+(r.offer_number?' · '+r.offer_number:''),source:'Angebotssystem'}));}],
 ['Bestätigte Anrufe',async()=>{const rows=await pages<{id:string;created_at:string;answered_at:string|null;revision:number;tracking_snapshot:{agentChannel?:unknown}|null}>('voice_pilot_calls','id,created_at,answered_at,revision,tracking_snapshot',{...filters,customer_id:'eq.'+customerId,direction:'eq.outbound',revision:'gt.0'});return rows.filter(r=>r.answered_at||r.tracking_snapshot?.agentChannel).map(r=>({id:'pilot:'+r.id,at:r.created_at,label:r.answered_at?'Telefonat · verbunden':'Anrufversuch · bestätigt',source:'Telefonanlage'}));}],
 ['Manuell bestätigte Anrufe',async()=>{const rows=await pages<{id:string;called_at:string}>('voice_manual_call_confirmations','id,called_at',{...filters,customer_id:'eq.'+customerId,revoked_at:'is.null'});return rows.map(r=>({id:'manual:'+r.id,at:r.called_at,label:'Anruf · manuell nachgetragen',source:'Einmalig bestätigte Notiz'}));}],
 ['Gespeicherte Gesprächsergebnisse',async()=>{const rows=await pages<{id:string;created_at:string;call_outcome:string;source:string}>('sales_call_results','id,created_at,call_outcome,source',{...filters,call_done:'eq.yes',superseded_at:'is.null'});return rows.map(r=>({id:'result:'+r.id,at:r.created_at,label:'Gesprächsergebnis gespeichert',source:'Manueller Eintrag · kein belegter Gesprächsbeginn'}));}],
 ['Placetel-Telefonate',async()=>{const sessions=await pages<{id:string;started_at:string}>('voice_call_sessions','id,started_at',{bound_request_id:'in.('+refs.join(',')+')','context_snapshot->>placetel_customer_id':'eq.'+customerId});if(!sessions.length)return [];const calls=await pages<{session_id:string;dialed_at:string|null;provider_ended_at:string}>('voice_placetel_calls','session_id,dialed_at,provider_ended_at',{session_id:'in.('+sessions.map(s=>s.id).join(',')+')',provider_ended_at:'not.is.null'},'session_id.asc');return calls.map(r=>({id:'placetel:'+r.session_id,at:r.dialed_at||r.provider_ended_at,label:r.dialed_at?'Telefonanruf · beendet':'Telefonanruf · Ende bestätigt',source:r.dialed_at?'Placetel · Verbindung zum Kunden nicht separat belegt':'Placetel · Startzeit fehlt'}));}],
 ['Branchenkorrekturen',async()=>{const rows=await pages<{id:string;created_at:string;industry:string|null;source:string}>('voice_request_industry_history','id,created_at,industry,source',{request_id:'eq.'+request.id,customer_id:'eq.'+customerId});return rows.map(r=>({id:'industry:'+r.id,at:r.created_at,label:r.industry?'Branche festgelegt: '+r.industry:'Manuelle Branche aufgehoben',source:r.source==='inherited_manual'?'Aus früherer Kundenkorrektur übernommen':'Manuelle Branchenkorrektur'}));}],
 ['Anrufplanung',async()=>{const rows=await pages<{id:string;created_at:string;action:string;due_at:string|null;due_date:string|null}>('voice_hot_lead_actions','id,created_at,action,due_at,due_date',{request_id:'eq.'+request.id,customer_id:'eq.'+customerId,undone_at:'is.null'});return rows.map(r=>({id:'action:'+r.id,at:r.created_at,label:({scheduled:'Rückruf geplant',reached:'Erreicht markiert',not_reached:'Nicht erreicht markiert',ignored:'Ignoriert'} as Record<string,string>)[r.action]||'Bearbeitung gespeichert',source:'Manueller Eintrag'}));}],
 ];
 const results=await Promise.allSettled(sources.map(([,read])=>read()));
 const unavailable=results.flatMap((r,i)=>r.status==='rejected'?[sources[i][0]]:[]);
 const timeline=buildDealTimeline(request.created_at,results.flatMap(r=>r.status==='fulfilled'?r.value:[]));
 return {requestId,createdAt:request.created_at,status:request.status,segment:request.segment,...timeline,unavailable,asOf:new Date().toISOString()};
}
export type DealAnalysis=Awaited<ReturnType<typeof readDealAnalysis>>;
