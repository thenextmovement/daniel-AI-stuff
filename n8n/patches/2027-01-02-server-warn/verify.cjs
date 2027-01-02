const assert=require('node:assert/strict');
const patch=require('./changes.json');
const {before,after,report}=JSON.parse(require('fs').readFileSync(0,'utf8'));
const exec=(code,items,ref={},s={})=>new Function('$input','$','$getWorkflowStaticData',code)({all:()=>items,first:()=>items[0]},()=>({first:()=>ref}),()=>s);
const pick=page=>exec(patch.select,[{json:page}]);
const trim=(x,q)=>exec(patch.compact,[{json:x}],q)[0];
const current=new Date(Date.now()-60000).toISOString();
const make=(id,name='Demo',msg='429 rate limit')=>({id:String(id),workflowId:'abc',startedAt:current,status:'error',workflowData:{name,nodes:['not retained']},data:{resultData:{lastNodeExecuted:'fetch',error:{message:msg},runData:{large:'x'.repeat(100000)}}}});
const errors=[make(1),make(2),make(3,'NEONTRIP Billing v2','timeout'),make(4,'TEST','401'),make(5,'Demo','typeerror')];
const page={data:errors,nextCursor:'more'};
const wanted=pick(page);
assert.equal(wanted.length,5);
assert.deepEqual(pick({data:[]}),[]);
assert.deepEqual(pick({data:[{...errors[0],startedAt:'2026-01-01T00:00:00Z'}]}),[]);
for(const x of [{},{data:[{}]},{data:[{...errors[0],id:'../'}]}]) assert.throws(()=>pick(x));
assert.throws(()=>trim(errors[1],wanted[0]));
assert.throws(()=>trim({...errors[0],data:{}},wanted[0]));
const compact=errors.map((e,i)=>trim(e,wanted[i]));
assert.ok(JSON.stringify(compact).length<2500);
assert.ok(!JSON.stringify(compact).includes('runData'));
const old=exec(before,[{json:page}])[0].json;
const result=exec(after,compact)[0].json;
assert.deepEqual(result,old);
assert.equal(result.distinctIssueCount,4);
assert.equal(result.criticalCount,2);
assert.ok(result.emailBody.includes('Weitere Einträge'));
const state={};
const run=()=>exec(after,compact.slice(0,2),{},state)[0].json;
assert.equal(run().sendDigest,true);
assert.equal(run().sendDigest,false);
state.compactDigestV2.sentAt-=8*86400000;
assert.equal(run().sendDigest,true);
const hundred=pick({data:Array.from({length:100},(_,i)=>make(i))});
assert.equal(hundred.length,100);
assert.equal(exec(after,hundred.map((q,i)=>trim(make(i),q)))[0].json.errorCount,100);
assert.ok(report.includes('local.weekday === 3 && local.hour === 12 && local.minute < 15'));
assert.ok(report.includes('minutes: 15'));
assert.ok(report.includes('90 * 60 * 1000'));
assert.deepEqual(patch.report,['0 * * * *','30 8-17 * * 1-5']);
let runs=0,weekly=0;
for(let d=1;d<=7;d++)for(let h=0;h<24;h++)for(let m=0;m<60;m++){
 const fire=m===0||(m===30&&d<=5&&h>=8&&h<18);
 if(fire){runs++;if(d===3&&h===12&&m<15)weekly++;}
}
assert.equal(weekly,1);assert.equal(runs,218);
assert.equal(patch.digest,'17 5 * * *');
console.log('PASS digest parity, invalid responses, retention, deduplication, 100 errors, weekly window and schedule');
const {DateTime}=require('luxon');
function check(at,age=55,stale=0,broken=false){
 const now=DateTime.fromISO(at,{zone:'Europe/Berlin'});
 const observed=now.minus({minutes:age});
 const intake={workflow_name:'TICKET-099 Existing Ledger Intake',action:'future_candidate_snapshot',status:'success',metadata:{run_id:'r1',schema:'t099.intake.snapshot.v2',observed_at:observed.toISO(),fresh_until:observed.plus({minutes:90}).toISO(),source_complete:true,sources:{shopify:{complete:true},easybill:{complete:true}},candidates_truncated:false,cutover_at:'2026-08-05T17:30:00+02:00',union:{rows:[],key_count:0,candidate_count:0},candidates:[]}};
 const ref=name=>{
 let body=name.startsWith('Read Latest')?[intake]:name.startsWith('Report Existing')&&stale?[{request_id:'e936881a-fe32-4d94-aa1d-eaffcf4a75be:T099:PAYMENT_COLLECTION:SAMPLE:S1',status:'processing',updated_at:now.minus({minutes:stale}).toISO()}]:[];
 let item={json:{body,statusCode:broken&&name.startsWith('Report Recent Audit')?503:200,headers:{'content-range':body.length?'0-0/1':'*/0'}}};
 return {first:()=>item,all:()=>[item]};
 };
 const out=new Function('$','$now','DateTime',report)(ref,now,DateTime);
 return out.map(x=>x.json.kind);
}
for (const date of ['2027-01-06','2027-07-07']){
 assert.ok(check(date+'T12:00').includes('weekly_report'));
 assert.ok(!check(date+'T12:30').includes('weekly_report'));
 assert.ok(check(date+'T12:00',91).includes('source_alert'));
 assert.ok(check(date+'T12:00',55,0,true).includes('source_alert'));
 assert.ok(check(date+'T12:00',55,16).includes('evidence_gap'));
 assert.ok(!check(date+'T12:00',55,14).includes('evidence_gap'));
}
console.log('PASS winter/summer weekly report, stale snapshot, bad sources and lock age boundaries');
