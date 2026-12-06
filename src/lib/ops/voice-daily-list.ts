import {Temporal} from '@js-temporal/polyfill';
export type DailyList={day:string;ids:string[];seen:string[];callbacks:string[]};
type Item={id:string;callbackKind?:string};
export function dailyListDay(now=new Date()){
 const local=Temporal.Instant.fromEpochMilliseconds(now.getTime()).toZonedDateTimeISO('Europe/Berlin');
 return (local.hour<8?local.toPlainDate().subtract({days:1}):local.toPlainDate()).toString();
}
export function updateDailyList(previous:DailyList|null,ranked:Item[],now=new Date(),fill=false):DailyList{
 const day=dailyListDay(now),fresh=previous?.day!==day;
 const old=fresh?{day,ids:[],seen:[],callbacks:[]}:previous!;
 const available=new Map(ranked.map(row=>[row.id,row]));
 const ids=old.ids.filter(id=>available.has(id)&&available.get(id)?.callbackKind!=='agreed');
 const seen=new Set(old.seen);
 const callbacks=(old.callbacks||[]).filter(id=>available.get(id)?.callbackKind==='agreed');
 for(const row of ranked)if(row.callbackKind==='agreed'&&!callbacks.includes(row.id))callbacks.push(row.id);
 // Seen IDs prevent handled or temporarily hidden items silently returning today.
 if(fresh||fill)for(const row of ranked){
  if(ids.length>=20)break;
  if(row.callbackKind==='agreed'||seen.has(row.id))continue;
  ids.push(row.id);seen.add(row.id);
 }
 return {day,ids,seen:[...seen],callbacks};
}
export function visibleDailyLeads<T extends Item>(state:DailyList,ranked:T[]):T[]{
 const byId=new Map(ranked.map(row=>[row.id,row]));
 return [...state.callbacks,...state.ids].flatMap(id=>byId.has(id)?[byId.get(id)!]:[]);
}
export function readDailyList(raw:string|null):DailyList|null{
 try{
  const value=JSON.parse(raw||'null');
  if(!value||typeof value.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value.day))return null;
  for(const key of ['ids','seen','callbacks'])if(!Array.isArray(value[key])||value[key].some((id:unknown)=>typeof id!=='string'))return null;
  if(value.ids.length>20)return null;
  return value;
 }catch{return null;}
}
export function isLeadTest(row:{status?:string|null;title?:string|null;company?:string|null;company_name?:string|null;name?:string|null}){
 if(['internal_test','legacy_ghost'].includes(row.status||''))return true;
 return [row.title,row.company,row.company_name,row.name].some(value=>!!value&&(/\bNTTEST[-_\d]/i.test(value)||/^\s*TEST\s*(?:[-–:]|NEONTRIP\b)/i.test(value)||/\b(?:interner|internal)\s+test\b/i.test(value)));
}
