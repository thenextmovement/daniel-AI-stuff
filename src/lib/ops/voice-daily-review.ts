import {randomUUID} from 'node:crypto';
import {supabaseRequest,supabaseRpc} from '@/lib/quotes/supabase-rest';
import {dailyListDay,updateDailyList} from './voice-daily-list';
import {startReview,applyReview,scheduleMorningReview,morningReviewDue,applyMorningReview,type ReviewState} from './voice-daily-review-state';
import {listVoiceHotLeads} from './voice-hot-leads';
import {assess} from './voice-lead-assessment';
const empty:ReviewState={active:null,version:0,job:null};
export async function readDailyReview(){
 const rows=await supabaseRequest<{revision:number;state:ReviewState}[]>('voice_daily_review',{signal:AbortSignal.timeout(10000)},{select:'revision,state',id:'eq.true'});
 if(!rows[0])throw Error('daily_review_store_unavailable');
 return rows[0];
}
async function mutate(fn:(s:ReviewState)=>ReviewState,lease:string|null=null){
 for(let attempt=0;attempt<12;attempt++){
  const row=await readDailyReview(),next=fn(row.state);
  if(next===row.state)return next;
  if(await supabaseRpc<boolean>('cas_voice_daily_review',{p_revision:row.revision,p_state:next,p_lease:lease}))return next;
 }
 throw Error('daily_review_conflict');
}
export async function rankedDailyLeads(reviewAll=false){
 const data=await listVoiceHotLeads('today','priority',0,new Date(),'all','all','all','',true,reviewAll,true);
 return {...data,assessmentTargets:'assessmentTargets' in data?data.assessmentTargets:[]};
}
export function publicReview(state:ReviewState){
 const job=state.job;
 return {active:state.active,version:state.version,job:job?{id:job.id,status:job.status,autoApplyAt:job.autoApplyAt??null,startedAt:job.startedAt,finishedAt:job.finishedAt,done:job.done.length,total:job.targets?.length??0,error:job.error}:null};
}
export async function syncDailyReview(results:{id:string;callbackKind?:string}[],fill=false){
 return mutate(state=>{
  const previous=state.active;
  const now=previous?new Date(previous.day+'T12:00:00+01:00'):new Date();
  const active=updateDailyList(previous,results,now,fill);
  return JSON.stringify(active)===JSON.stringify(previous)?state:{...state,active,version:state.version+1};
 });
}
export async function dailyReviewAction(action:string,jobId?:string){
 if(action==='start')return mutate(state=>startReview(state,dailyListDay(),randomUUID(),new Date().toISOString()));
 if(action==='retry')return mutate(state=>{
  if(state.job?.status!=='failed'||state.job.id!==jobId)throw Error('review_not_failed');
  return {...state,job:{...state.job,status:'checking',error:null,attempts:{}}};
 });
 if(action==='apply'||action==='fill'||action==='sync'){
  const data=await rankedDailyLeads();
  return mutate(state=>{
   if(action==='apply'){
    if(state.job?.autoApplyAt&&Date.now()<Date.parse(state.job.autoApplyAt))throw Error('morning_review_waiting_for_0800');
    return applyReview(state,jobId||'',data.results);
   }
   // Ordinary refresh never resets a day or adds unseen IDs. Only explicit fill does.
   const previous=state.active;
   const now=previous?new Date(previous.day+'T12:00:00+01:00'):new Date();
   const active=updateDailyList(previous,data.results,now,action==='fill');
   if(JSON.stringify(active)===JSON.stringify(previous))return state;
   return {...state,active,version:state.version+1};
  });
 }
 throw Error('invalid_daily_review_action');
}
let ticking=false;
export async function tickDailyReview(){
 if(ticking)return;ticking=true;
 const lease=randomUUID();
 let acquired=false,jobId:string|undefined;
 try{
  acquired=await supabaseRpc<boolean>('lease_voice_daily_review',{p_lease:lease});
  if(!acquired)return;
  let state=(await readDailyReview()).state||empty;
  // Prepare from 07:30; publish the complete morning result from 08:00 only.
  state=await mutate(s=>scheduleMorningReview(s,new Date(),randomUUID()),lease);
  if(morningReviewDue(state)){
   const readyId=state.job!.id;
   const data=await rankedDailyLeads();
   await mutate(s=>s.job?.id===readyId?applyMorningReview(s,data.results):s,lease);
   return;
  }
  if(state.job?.status!=='checking')return;
  jobId=state.job.id;
  const checkpoint=async (fn:(s:NonNullable<ReviewState['job']>)=>NonNullable<ReviewState['job']>)=>{
   state=await mutate(s=>s.job&&s.job.id===jobId&&s.job.status==='checking'?{...s,job:fn(s.job)}:s,lease);
  };
  if(!state.job.targets){
   const data=await rankedDailyLeads(true);
   await checkpoint(j=>({...j,targets:data.assessmentTargets||[]}));
  }
  const job=state.job!;
  const pending=(job.targets||[]).filter(t=>!job.done.includes(t.id)).slice(0,3);
  await Promise.all(pending.map(async target=>{
   try{
    if(await assess(target,true))await checkpoint(j=>({...j,done:[...new Set([...j.done,target.id])]}));
   }catch{
    await checkpoint(j=>{
     const attempts={...j.attempts,[target.id]:(j.attempts[target.id]||0)+1};
     return {...j,attempts,...(attempts[target.id]>=3?{status:'failed' as const,error:'Ein Vorgang konnte nach drei Versuchen nicht geprüft werden. Verbindung und Quellen prüfen, dann Prüfung fortsetzen.'}:{})};
    });
   }
  }));
  state=(await readDailyReview()).state;
  if(state.job?.id!==jobId||state.job.status!=='checking')return;
  if(state.job.targets&&state.job.done.length===state.job.targets.length){
   // Reload offer states/views and all scores after communication processing.
   const data=await rankedDailyLeads();
   const extra=(data.assessmentTargets||[]).filter(t=>!state.job!.targets!.some(x=>x.id===t.id));
   if(extra.length){await checkpoint(j=>({...j,targets:[...j.targets!,...extra]}));return;}
   await checkpoint(j=>({...j,status:'ready',ranked:data.results.map(x=>x.id),finishedAt:new Date().toISOString(),error:null}));
  }
 }catch{
  console.error('ops_voice_internal_alert','daily_review_failed','Zentrale Tageslistenprüfung unterbrochen; Datenverbindungen prüfen.');
  if(jobId&&await supabaseRpc<boolean>('lease_voice_daily_review',{p_lease:lease}).catch(()=>false))await mutate(s=>s.job&&s.job.id===jobId&&s.job.status==='checking'?{...s,job:{...s.job,status:'failed',error:'Die Prüfung wurde unterbrochen. Der gespeicherte Fortschritt bleibt erhalten. Bitte erneut versuchen.'}}:s).catch(()=>{});
 }finally{
  if(acquired)await supabaseRpc('lease_voice_daily_review',{p_lease:lease,p_release:true}).catch(()=>{});
  ticking=false;
 }
}
let timer:ReturnType<typeof setInterval>|undefined;
export function startDailyReviewWorker(){
 if(timer)return;
 timer=setInterval(()=>void tickDailyReview(),2000);timer.unref();
 void tickDailyReview();
}
