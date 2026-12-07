import type {CommunicationAssessment} from './voice-opportunity';
export type ActivityEvent={event_type:string;created_at:string};
export type ActivityVisit={active_seconds:number;first_seen_at:string;last_seen_at:string};
export type LeadRanking={total:number;parts:{label:string;weight:number;points:number;detail:string}[];summary:string;penalty:string|null;version:string};
const DAY=86400000;
const bounded=(n:number)=>Number.isFinite(n)?Math.min(100,Math.max(0,n)):0;
export function freshness(at:string,now:Date){
 const age=now.getTime()-Date.parse(at);
 return !Number.isFinite(age)||age<0?0:age<=DAY?1:age<=2*DAY?.8:age<=3*DAY?.6:age<=7*DAY?.35:.1;
}
// Same customer activity components as Offers, with each event's own age.
// No amount points or call-attempt bonus here: those must not be counted twice.
export function activityScore(events:ActivityEvent[],visits:ActivityVisit[],now:Date){
 const weights=(type:string)=>events.filter(e=>e.event_type===type).map(e=>freshness(e.created_at,now)).filter(w=>w>0).sort((a,b)=>b-a);
 const marginal=(type:string,points:number[])=>weights(type).slice(0,points.length).reduce<number>((sum,w,i)=>sum+w*points[i],0);
 const one=(type:string,points:number)=> (weights(type)[0]??0)*points;
 const seconds=visits.reduce((sum,v)=>sum+(Number.isFinite(v.active_seconds)?Math.max(0,Math.min(v.active_seconds,86400)):0)*freshness(v.first_seen_at,now),0);
 const active=seconds>=420?14:seconds>=180?10:seconds>=60?6:seconds>=15?3:0;
 return bounded(marginal('offer_opened',[8,4,5,0,5])+marginal('pdf_downloaded',[7,2,2,1])+active+
 one('cta_clicked',8)+one('options_changed',10)+one('accept_started',18)+one('contact_sent',14)+one('offer_opened',8));
}
// Reproducible 30-day observed cohorts from voice_opportunity_cohort.sql, cutoff 2026-12-05.
// Counts include non-buyers; small groups shrink toward the overall rate (20 prior cases).
const all={n:2263,wins:314};
const groups:Record<string,{n:number;wins:number}>={
 'Agenturen & Eventdienstleister':{n:42,wins:16},
 'Messebau, Ladenbau & Raumgestaltung':{n:13,wins:2},
 'Gastronomie, Cafés, Bars & Hotellerie':{n:17,wins:2},
 'Gesundheit, Fitness & Beauty':{n:1,wins:1},
 'Institutionen, Bildung & Vereine':{n:3,wins:1},
 'Immobilien':{n:3,wins:1},
 'Privat':{n:6,wins:1}
};
const buyers={B2B:{n:1294,wins:262},Privat:{n:6,wins:1}};
function segmentScore(group:string|null,segment:'B2B'|'Privat'|null){
 const prior=all.wins/all.n;
 const rate=(s:{n:number;wins:number}|undefined)=>s?(s.wins+20*prior)/(s.n+20):prior;
 const cell=groups[segment==='Privat'?'Privat':group??''];
 return {score:bounded((.8*rate(cell)+.2*rate(segment?buyers[segment]:undefined))*250),n:cell?.n??0};
}
export function rankLead(input:{activity:number;amountNet:number|null;currency:string;segment:'B2B'|'Privat'|null;group:string|null;timing:number;communication:CommunicationAssessment|null;firstSentAt?:string|null},now=new Date()):LeadRanking{
 const c=input.communication;
 const evidence=c?.status==='ready'&&Number.isFinite(c.confidence)&&c.confidence>=.65&&c.confidence<=1
  ?c.evidence.filter(e=>e.quote.trim().length>=5&&Number.isFinite(Date.parse(e.at))&&Date.parse(e.at)<=+now&&
   (c.intent!=='buying'||!input.firstSentAt||Date.parse(e.at)>=Date.parse(input.firstSentAt))):[];
 const positive=evidence.length>0&&(c?.intent==='buying'||c?.intent==='interested');
 const age=evidence.length?Math.max(0,(+now-Math.max(...evidence.map(e=>Date.parse(e.at))))/DAY):0;
 const interest=positive?(c!.intent==='buying'?100:75)*c!.confidence*Math.exp(-age/30):0;
 const weights=positive?[40,20,15,15,10]:[50,20,15,0,15];
 const industry=segmentScore(input.group,input.segment);
 const value=input.currency==='EUR'&&input.amountNet!=null&&Number.isFinite(input.amountNet)?bounded(input.amountNet/5000*100):0;
 const scores=[bounded(input.activity),value,industry.score,interest,bounded(input.timing)];
 const labels=['Angebotsaktivität','Warenwert','Segment / Kundentyp','Belegtes Kundeninteresse','Abschlusszeitpunkt'];
 const details=[
 'Aufrufe und Aktionen einzeln nach Alter: bis 24 h 100 %, bis 48 h 80 %, bis 72 h 60 %, bis 7 Tage 35 %, danach 10 %. Kontaktversuche geben keine Punkte.',
 input.amountNet==null?'Nettowert fehlt; kein Betrag erfunden.':'EUR-Nettowert, linear bis 5.000 €; darüber keine zusätzlichen Punkte.',
 (input.group||'Branche unbekannt')+' · '+(input.segment||'Kundentyp unbekannt')+' · '+industry.n+' historisch mindestens 30 Tage beobachtete Branchenfälle. Kleine Gruppen werden zum Gesamtdurchschnitt hin geglättet.',
 positive?c!.summary:'Kein ausreichend belegtes Interesse: 10 Prozentpunkte gehen an Angebotsaktivität, 5 an Abschlusszeitpunkt. Keine Punkte für Anrufversuche oder bloße Anzahl von E-Mails.',
 'Zeitfenster relativ zum ersten Angebot für denselben Segment-/Betragsvergleich. Die allgemeine Branchen-Abschlussquote wird hier nicht erneut als Bonus vergeben.'
 ];
 const parts=labels.map((label,i)=>({label,weight:weights[i],points:scores[i]*weights[i]/100,detail:details[i]}));
 const penalties={declined:{factor:.05,text:'Belegte Absage: Priorität stark reduziert.'},later:{factor:.25,text:'Belegter Aufschub: Priorität reduziert.'},objection:{factor:.65,text:'Offener Einwand: Priorität reduziert.'}};
 const negative=evidence.length&&c?penalties[c.intent as keyof typeof penalties]:null;
 const total=parts.reduce((sum,p)=>sum+p.points,0)*(negative?.factor??1);
 const strongest=[...parts].sort((a,b)=>b.points-a.points).slice(0,2).map(p=>p.label.toLowerCase()).join(' und ');
 return {total,parts,penalty:negative?.text??null,summary:new Intl.NumberFormat('de-DE',{maximumFractionDigits:1}).format(total)+' von 100 Prioritätspunkten, vor allem durch '+strongest+'. '+(positive?'Belegtes Kundeninteresse ist berücksichtigt.':'Ohne belegtes Interesse zählen Angebotsaktivität und Zeitpunkt stärker.'),version:'2026-12-07-weights-v1'};
}
