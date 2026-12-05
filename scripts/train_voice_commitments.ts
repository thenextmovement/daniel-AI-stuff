import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {opportunityFeatures} from '../src/lib/ops/voice-opportunity';
import baseline from '../src/lib/ops/voice-opportunity-model.json';
export type Exposure={offset:number;recency:number;closed:number};
export function fitCommitmentLift(rows:Exposure[],penalty=1){
 if(!rows.length)throw new Error('Empty commitment cohort');
 // One regularized coefficient, with baseline log-odds as a fixed offset.
 let lo=-20,hi=20;
 for(let i=0;i<100;i++){
  const b=(lo+hi)/2;
  const gradient=rows.reduce((s,r)=>s+r.recency*(1/(1+Math.exp(-(r.offset+b*r.recency)))-r.closed),penalty*b);
  if(gradient>0)hi=b;else lo=b;
 }
 return (lo+hi)/2;
}
export function commitmentObservations(cohort:{cases:Array<{key:string;elapsed:number;lag:number;viewed:number|null;observed:number;win:number|null;buyer:'B2B'|'Privat'|null;repeatBuyer:boolean;repeatRequest:boolean}>}){
 const observations:Exposure[]=[];
 const DAY=86400000,anchor=Date.parse('2026-01-01T00:00:00Z');
 const seen=new Set<string>();
 for(const r of cohort.cases){
  if(seen.has(r.key))throw new Error('Duplicate request');
  seen.add(r.key);
  if(r.elapsed<0||r.observed<=0||r.win!==null&&r.win<0)throw new Error('Invalid observation');
  for(let d=0;d<Math.min(30,Math.ceil(r.observed));d++){
   const closed=r.win!==null&&r.win>=d&&r.win<d+1&&r.win<=r.observed;
   // A censored fraction of a day is not an observed non-close.
   if(!closed&&d+1>r.observed||r.win!==null&&r.win<d)break;
   const now=new Date(anchor+(r.elapsed+d)*DAY);
   const x=opportunityFeatures({firstSentAt:new Date(anchor).toISOString(),requestCreatedAt:new Date(anchor-r.lag*DAY).toISOString(),amount:null,currency:'EUR',segment:r.buyer,group:null,previousOrders:Number(r.repeatBuyer),previousRequests:Number(r.repeatRequest),firstViewedAt:r.viewed!==null&&r.viewed<=r.elapsed?new Date(anchor+r.viewed*DAY).toISOString():null},r.elapsed+d,now);
   observations.push({offset:x.reduce((s,v,i)=>s+v*baseline.coefficients[i],0),recency:Math.exp(-d/30),closed:Number(closed)});
  }
 }
 return observations;
}
if(process.argv[1]?.endsWith('/train_voice_commitments.ts')){
 const raw=readFileSync(process.argv[2],'utf8'),cohort=JSON.parse(raw);
 const observations=commitmentObservations(cohort);
 const result={version:'2026-12-05-commitments-v1',baselineVersion:baseline.version,cutoff:cohort.cutoff,cases:cohort.cases.length,closes:observations.reduce((s,r)=>s+r.closed,0),personDays:observations.length,logOddsLift:fitCommitmentLift(observations),penalty:1,sourceSha256:createHash('sha256').update(raw).digest('hex'),method:'Single ridge log-odds lift on fixed baseline; day-level survival to 30 days after evidenced purchase intent; incomplete non-event days censored; existing 30-day signal decay retained.',limitations:['Small manually adjudicated email-preview cohort, not an independent calibration or complete purchase history.','Only exact offer-number and sender-to-recipient matches; one first signal per request; post-acceptance messages excluded.','Tracked offer acceptance is the endpoint; off-system purchases may be missing.','No reliable segment, amount or phone-specific commitment effect can be learned from this sample.','No causal claim about calls; confidence and view-count adjustments remain heuristic.']};
 writeFileSync(process.argv[3],JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}
