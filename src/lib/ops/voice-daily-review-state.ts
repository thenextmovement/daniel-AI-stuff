import {Temporal} from '@js-temporal/polyfill';
import type {DailyList} from './voice-daily-list';
import type {AssessmentTarget} from './voice-lead-assessment';
export type ReviewJob={autoApplyAt?:string;id:string;day:string;status:'checking'|'ready'|'failed'|'applied';startedAt:string;finishedAt:string|null;targets:AssessmentTarget[]|null;done:string[];attempts:Record<string,number>;ranked:string[];error:string|null};
export type ReviewState={active:DailyList|null;version:number;job:ReviewJob|null;lastDay?:string};
export function startReview(state:ReviewState,day:string,id:string,at:string,autoApplyAt?:string):ReviewState{
 if(state.job?.status==='checking'||(state.job?.status==='ready'&&state.job.autoApplyAt&&Date.parse(at)<Date.parse(state.job.autoApplyAt)))return state;
 return {...state,...(autoApplyAt?{lastDay:day}:{}),job:{...(autoApplyAt?{autoApplyAt}:{}),id,day,status:'checking',startedAt:at,finishedAt:null,targets:null,done:[],attempts:{},ranked:[],error:null}};
}
export function reviewProgress(job:ReviewJob){return {done:job.done.length,total:job.targets?.length??0};}
export function applyReview(state:ReviewState,id:string,eligible:{id:string;callbackKind?:string}[]):ReviewState{
 if(state.job?.id!==id||state.job.status!=='ready')throw Error('review_not_ready');
 const available=new Map(eligible.map(x=>[x.id,x]));
 const callbacks=eligible.filter(x=>x.callbackKind==='agreed').map(x=>x.id);
 const ids=state.job.ranked.filter(id=>available.has(id)&&!callbacks.includes(id)).slice(0,20);
 return {...state,version:state.version+1,active:{day:state.job.day,ids,seen:ids,callbacks},job:{...state.job,status:'applied'}};
}

// Scheduled preparation and release use Berlin wall time, including DST changes.
export function scheduleMorningReview(state:ReviewState,now:Date,id:string):ReviewState{
 const local=Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO('Europe/Berlin');
 const day=local.toPlainDate().toString();
 if(local.hour*60+local.minute<450||state.lastDay===day)return state;
 const autoApplyAt=local.with({hour:8,minute:0,second:0,millisecond:0}).toInstant().toString();
 return startReview(state,day,id,now.toISOString(),autoApplyAt);
}
export function morningReviewDue(state:ReviewState,now=new Date()){
 return state.job?.status==='ready'&&!!state.job.autoApplyAt&&now.getTime()>=Date.parse(state.job.autoApplyAt);
}
export function applyMorningReview(state:ReviewState,eligible:{id:string;callbackKind?:string}[],now=new Date()):ReviewState{
 return morningReviewDue(state,now)?applyReview(state,state.job!.id,eligible):state;
}
