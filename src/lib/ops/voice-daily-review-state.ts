import type {DailyList} from './voice-daily-list';
import type {AssessmentTarget} from './voice-lead-assessment';
export type ReviewJob={id:string;day:string;status:'checking'|'ready'|'failed'|'applied';startedAt:string;finishedAt:string|null;targets:AssessmentTarget[]|null;done:string[];attempts:Record<string,number>;ranked:string[];error:string|null};
export type ReviewState={active:DailyList|null;version:number;job:ReviewJob|null;lastDay?:string};
export function startReview(state:ReviewState,day:string,id:string,at:string):ReviewState{
 if(state.job?.status==='checking')return state;
 return {...state,lastDay:day,job:{id,day,status:'checking',startedAt:at,finishedAt:null,targets:null,done:[],attempts:{},ranked:[],error:null}};
}
export function reviewProgress(job:ReviewJob){return {done:job.done.length,total:job.targets?.length??0};}
export function applyReview(state:ReviewState,id:string,eligible:{id:string;callbackKind?:string}[]):ReviewState{
 if(state.job?.id!==id||state.job.status!=='ready')throw Error('review_not_ready');
 const available=new Map(eligible.map(x=>[x.id,x]));
 const callbacks=eligible.filter(x=>x.callbackKind==='agreed').map(x=>x.id);
 const ids=state.job.ranked.filter(id=>available.has(id)&&!callbacks.includes(id)).slice(0,20);
 return {...state,version:state.version+1,active:{day:state.job.day,ids,seen:ids,callbacks},job:{...state.job,status:'applied'}};
}
