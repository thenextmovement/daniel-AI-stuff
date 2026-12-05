import test from 'node:test';
import assert from 'node:assert/strict';
import {reminderTiming,reminderGroup} from '../../src/lib/ops/voice-reminder-timing';
import {compareLeadPriority,type VoiceHotLead} from '../../src/lib/ops/voice-hot-leads';
const sent='2026-12-01T10:00:00Z',now=new Date('2026-12-05T10:00:00Z');
const agency='Agenturen & Eventdienstleister';
test('three ordered empirical landmarks use confirmed segment and net band',()=>{
 const t=reminderTiming({group:agency,totalNet:1500,currency:'EUR',sentAt:sent},now)!;
 assert.equal(t.scope,'segment_amount');assert.equal(t.n,14);assert.equal(t.group,agency);
 assert.equal(t.marks.length,3);assert.deepEqual(t.marks.map(m=>m.percentile),[25,50,75]);
 assert.ok(t.marks[0].days<=t.marks[1].days&&t.marks[1].days<=t.marks[2].days);
 assert.ok(t.marks[1].days>1&&t.marks[1].days<1.1);
 assert.equal(Date.parse(t.marks[1].at),Date.parse(sent)+Math.round(t.marks[1].days*86400000));
 assert.ok(t.overdueDays>0);
});
test('sparse cells fall back to segment, unknown segments to general; no assumed VAT or FX',()=>{
 const sparse=reminderTiming({group:'Messebau, Ladenbau & Raumgestaltung',totalNet:2500,currency:'EUR',sentAt:sent},now)!;
 assert.equal(sparse.scope,'segment');assert.equal(sparse.cellN,1);assert.ok(sparse.n>=10);assert.match(sparse.fallbackReason!,/weniger als 10/);
 for(const input of [{group:null,totalNet:1500,currency:'EUR'},{group:agency,totalNet:null,currency:'EUR'},{group:agency,totalNet:1500,currency:'USD'}]){
  const t=reminderTiming({...input,sentAt:sent},now)!;
  assert.notEqual(t.scope,'segment_amount');assert.ok(t.fallbackReason);
 }
 assert.equal(reminderTiming({group:agency,totalNet:1000,currency:'EUR',sentAt:null},now),null);
 assert.equal(reminderTiming({group:agency,totalNet:1000,currency:'EUR',sentAt:'bad'},now),null);
 assert.equal(reminderTiming({group:agency,totalNet:1000,currency:'EUR',sentAt:'2026-12-06T00:00:00Z'},now),null);
});
test('amount boundaries are net EUR and milestones never reset urgency',()=>{
 const build=(amount:number,date:Date=now)=>reminderTiming({group:agency,totalNet:amount,currency:'EUR',sentAt:sent},date)!;
 assert.equal(build(999.99).n,28);assert.equal(build(1000).n,14);assert.equal(build(2000).scope,"segment");
 const t=build(1500);let last=-1;
 for(const m of t.marks){for(const offset of [-1,0,1]){const v=build(1500,new Date(Date.parse(m.at)+offset)).overdueDays;assert.ok(v>=last);last=v;}}
});
test('only confirmed buyer roles or evidenced industry choose a historical group',()=>{
 assert.equal(reminderGroup({confirmed:false,category:'B2B',label:'Messebauer',emailType:null,highPotential:false},null),null);
 assert.equal(reminderGroup({confirmed:true,category:'Privat',label:null,emailType:null,highPotential:false},'Messebau'),'Privat');
 assert.equal(reminderGroup(undefined,'Messebau und Ladenbau'),'Messebau, Ladenbau & Raumgestaltung');
 assert.equal(reminderGroup(undefined,'Arztpraxis'),'Gesundheit, Fitness & Beauty');
 for(const label of ['Adeel Ahmed','EverAfter','Beispiel GmbH','Design'])assert.equal(reminderGroup(undefined,label),null);
});
test('evidenced callbacks outrank statistical reminders; inquiry/offer priorities keep their previous meaning',()=>{
 const timing=reminderTiming({group:agency,totalNet:1500,currency:'EUR',sentAt:sent},now)!;
 const base={id:'a',stage:3,listStatus:'active',dueAt:null,overdueDays:0,reminderTiming:timing} as VoiceHotLead;
 const manual={...base,id:'manual',callbackKind:'agreed',listStatus:'scheduled',dueDate:'2026-12-05',dueAt:'2026-12-05T09:00:00Z'} as VoiceHotLead;
 assert.ok(compareLeadPriority(manual,base)<0);
 const young={...base,id:'b',reminderTiming:reminderTiming({group:agency,totalNet:1500,currency:'EUR',sentAt:'2026-12-05T09:59:00Z'},now)!};
 assert.ok(compareLeadPriority(base,young)<0);
 const inquiry={...base,id:'inquiry',stage:1,overdueDays:10,reminderTiming:undefined} as VoiceHotLead;
 assert.ok(compareLeadPriority(inquiry,base)<0);
 const offer={...inquiry,id:'offer',stage:2,overdueDays:11} as VoiceHotLead;
 assert.ok(compareLeadPriority(offer,inquiry)<0);
});

import {listVoiceHotLeads} from '../../src/lib/ops/voice-hot-leads';
test('evidenced research and net amounts rank the whole queue before pagination; missing evidence falls back without writes',async()=>{
 const original=globalThis.fetch,env={...process.env};
 const id=(i:number)=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const rows=Array.from({length:35},(_,i)=>({id:id(i),request_id:id(i),customer_id:id(i),offer_ids:['o'+i],trello_card_id:null,title:'Fixture',created_at:'2026-11-25T10:00:00Z',status:'new',deal_status:'open',name:'Fixture',company:null,company_name:null,email:'fixture@sample.test',phone:null,additional_phones:[],estimated_amount:null,list_status:'active',stage:3,outcomes:{2:'not_reached'},revision:0,blocked:false,callback_at:null}));
 const offers=rows.map((r,i)=>({id:'o'+i,trelloCardId:null,offerNumber:'TEST',status:'SENT',totalGross:1190,totalNet:i===34?1500:700,currency:'EUR',createdAt:'2026-11-25T10:00:00Z',sentAt:i===34?'2026-11-30T10:00:00Z':sent,viewedAt:null,closed:false}));
 let valid=true;const methods:string[]=[];
 try{
 Object.assign(process.env,{SUPABASE_URL:'https://db.invalid',SUPABASE_SERVICE_ROLE_KEY:'synthetic',NEONTRIP_OFFERS_BASE_URL:'https://offers.invalid',NEONTRIP_OFFERS_INTERNAL_API_KEY:'synthetic'});
 globalThis.fetch=async (input,init)=>{
  const u=new URL(String(input));methods.push(init?.method||'GET');
  if(u.hostname==='offers.invalid')return Response.json({results:offers,nextCursor:null});
  if(u.pathname.endsWith('/voice_hot_lead_candidates'))return Response.json(rows);
  if(u.pathname.endsWith('/request_segmentation_latest_classification'))return Response.json(rows.map(r=>({request_id:r.id,classification_id:r.id})));
  if(u.pathname.endsWith('/request_segment_classifications'))return Response.json(rows.map(r=>({request_id:r.id,status:'accepted',reasoning_short:'Fixture',firmographic_json:{industry:agency,email_domain:'sample.test'},evidence_json:[{type:'web_search',url:'https://sample.test/about'}],evidence_provenance_valid:valid,risk_flags:[]})));
  return Response.json([]);
 };
 const result=await listVoiceHotLeads('today','priority',0,now);
 assert.equal(result.total,35);assert.equal(result.results.length,30);
 assert.equal(result.results[0].id,id(34));assert.equal(result.results[0].reminderTiming?.n,14);
 assert.equal(result.results[0].reminderTiming?.scope,'segment_amount');
 valid=false;
 const fallback=await listVoiceHotLeads('today','priority',0,now);
 assert.equal(fallback.results[0].reminderTiming?.scope,'general');
 assert.ok(methods.every(m=>m==='GET'));
 }finally{globalThis.fetch=original;for(const k of Object.keys(process.env))if(!(k in env))delete process.env[k];Object.assign(process.env,env);}
});
