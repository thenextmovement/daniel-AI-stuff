import model from './voice-opportunity-model.json';
import commitments from './voice-commitments-model.json';
export type CommunicationAssessment={status:'ready'|'pending'|'unavailable';intent:'buying'|'interested'|'neutral'|'objection'|'later'|'declined'|'unknown';summary:string;confidence:number;horizon:1|3|5|null;evidence:Array<{source:string;at:string;quote:string}>;assessedAt:string|null;limited:boolean};
export type SalesOpportunity={purchaseIntent:{label:string;explanation:string;historicalCases:number};days:Array<{days:number;probability:number}>;rank:number;explanation?:string;basis:string;factors:string[];limitations:string[];version:string;communication:CommunicationAssessment|null};
export type OpportunityInput={firstSentAt:string|null;requestCreatedAt?:string|null;amount:number|null;currency:string;segment:'B2B'|'Privat'|null;group:string|null;previousOrders:number|null;previousRequests:number|null;firstViewedAt?:string|null;lastViewedAt?:string|null;offerViews?:number|null;communication?:CommunicationAssessment|null};
const DAY=86400000;
export function opportunityFeatures(input:OpportunityInput,elapsed:number,now:Date){
 const age=Math.log1p(Math.min(Math.max(0,elapsed),180));
 const amount=input.currency==='EUR'&&input.amount!=null&&Number.isFinite(input.amount)&&input.amount>0?input.amount:null;
 const price=amount===null?0:Math.log(Math.max(1,amount)/1000);
 const sent=Date.parse(input.firstSentAt||''),inquiry=Date.parse(input.requestCreatedAt||'');
 const lag=Number.isFinite(inquiry)&&inquiry<=sent?Math.log1p(Math.min((sent-inquiry)/DAY,180)):null;
 const view=Date.parse(input.firstViewedAt||''),viewed=Number.isFinite(view)&&view>=sent&&view<=now.getTime();
 const group=input.segment==='Privat'?'Privat':input.group;
 return [1,age,age*age,price,Number(amount===null),lag??0,Number(lag===null),Number(input.segment==='B2B'),Number(input.segment==='Privat'),Number((input.previousOrders??0)>0),Number((input.previousRequests??0)>0),Number(viewed),Number(viewed&&now.getTime()-view<=3*DAY),...model.groups.map(g=>Number(g===group)),...model.groups.map(g=>g===group?price:0)];
}
export function salesOpportunity(input:OpportunityInput,now=new Date()):SalesOpportunity{
 const sent=Date.parse(input.firstSentAt||''),elapsed=(now.getTime()-sent)/DAY;
 const limits=['Modellgestützte Schätzung, keine Zusage: Historische Abschlussdaten bilden die Basis. Der Zuschlag für Kaufzusagen wird aus früheren Zusagen und später erfassten Angebotsannahmen geschätzt; sonstige Kommunikation, Belegsicherheit und aktuelle Aufrufe werden regelbasiert gewichtet. Diese kombinierte Schätzung ist noch nicht an späteren Abschlüssen kalibriert.'];
 if(!input.group)limits.push('Branche unklar: breiterer historischer Vergleich.');
 if(input.currency!=='EUR'||input.amount==null)limits.push('Kein vergleichbarer Angebotsbetrag.');
 if(input.previousOrders===null||input.previousRequests===null)limits.push('Kundenhistorie teilweise nicht verfügbar; kein negativer Befund.');
 limits.push('Betragsdaten stammen aus älteren Angeboten. Segment/Betrag-Vergleiche sind dünn besetzt und werden vorsichtig gewichtet.');
 const communication=input.communication??null;
 const validEvidence=communication?.status==='ready'&&Number.isFinite(communication.confidence)&&communication.confidence>=.65&&communication.confidence<=1
  ?communication.evidence.filter(e=>e.quote.trim().length>=5&&Number.isFinite(Date.parse(e.at))&&(communication.intent!=='buying'||Date.parse(e.at)>=sent)&&Date.parse(e.at)<=now.getTime()):[];
 const evidenced=validEvidence.length>0;
 const buying=evidenced&&communication?.intent==='buying';
 const purchaseIntent={label:buying?'Kaufzusage belegt':evidenced?({interested:'Interesse belegt',objection:'Einwand noch offen',later:'Kauf aufgeschoben',declined:'Absage belegt',neutral:'Keine klare Kaufzusage',unknown:'Kaufabsicht noch unklar',buying:'Kaufzusage belegt'}[communication!.intent]):'Kaufabsicht noch nicht belegt',
  explanation:evidenced?communication!.summary:'Noch keine ausreichend belegte aktuelle Kaufabsicht. Das ist keine Absage.',
  historicalCases:buying?commitments.cases:0};
 if(buying)limits.push('Kaufzusagen-Vergleich: '+commitments.cases+' eindeutig zugeordnete E-Mail-Fälle, davon '+commitments.closes+' mit später erfasster Angebotsannahme. Kleine, manuell geprüfte Stichprobe; keine unabhängig validierte Prozentkalibrierung. Nicht erfasste Bestellungen können fehlen. Der Effekt ist nicht separat nach Branche, Betrag oder Telefonaten belegbar.');

 const factors=[input.segment?'Kundentyp: '+input.segment:'Kundentyp noch offen',input.group?'Branche: '+input.group:'Allgemeiner Branchenvergleich',input.amount!=null?'Angebotsbetrag berücksichtigt':'Angebotsbetrag unbekannt',input.requestCreatedAt?'Zeit seit Anfrage und Erstversand berücksichtigt':'Anfragedatum unbekannt',input.previousOrders?input.previousOrders+' frühere Bestellung(en)':input.previousOrders===0?'Keine frühere Bestellung gefunden':'Bestellhistorie unbekannt',input.previousRequests?input.previousRequests+' frühere Anfrage(n)':'Keine frühere Anfrage belegt'];
 if(!Number.isFinite(elapsed)||elapsed<0)return {purchaseIntent,days:[],rank:0,basis:'Noch kein belegter Angebotsversand: keine belastbare Abschlussprognose.',factors,limitations:limits,version:model.version+'-'+commitments.version,communication};
 // Purchase intent uses a historical fitted odds lift; other evidence keeps its existing weights.
 // Derive every horizon and rank
 // from the same hazards. These are model-assisted estimates, not calibrated probabilities.
 // Missed calls, reminder age and the legacy score remain excluded.
 let communicationWeight=1;
 if(evidenced&&communication){
  const signalAt=(buying?Math.min:Math.max)(...validEvidence.map(e=>Date.parse(e.at)));
  const recency=Number.isFinite(signalAt)?Math.exp(-Math.max(0,now.getTime()-signalAt)/(30*DAY)):0;
  const impact={buying:1.5,interested:.6,neutral:0,objection:-.45,later:-.75,declined:-.95,unknown:0}[communication.intent];
  communicationWeight=buying&&commitments.baselineVersion===model.version?Math.exp(commitments.logOddsLift*communication.confidence*recency):1+impact*communication.confidence*recency;
  if(recency>0)factors.push(communication.summary);
 }
 const viewed=Date.parse(input.lastViewedAt||'');
 const activity=Number.isFinite(viewed)&&viewed<=now.getTime()?Math.exp(-(now.getTime()-viewed)/(7*DAY)):0;
 const views=Number.isFinite(input.offerViews)?Math.max(0,input.offerViews??0):0;
 const activityWeight=1+Math.min(.5,Math.log1p(views)*.12)*activity;
 factors.push(input.offerViews==null?'Angebotsaufrufe unbekannt':input.offerViews+' Angebotsaufrufe; aktuelle Aktivität zählt stärker');
 let survival=1;const days:SalesOpportunity['days']=[];
 for(let d=0;d<5;d++){
  const knownInput={...input,firstViewedAt:Date.parse(input.firstViewedAt||'')<=now.getTime()?input.firstViewedAt:null};
  const x=opportunityFeatures(knownInput,elapsed+d,new Date(now.getTime()+d*DAY));
  const dailyCommunicationWeight=buying&&commitments.baselineVersion===model.version?Math.pow(communicationWeight,Math.exp(-d/30)):communicationWeight;
  const z=x.reduce((s,v,i)=>s+v*model.coefficients[i],0)+Math.log(dailyCommunicationWeight*activityWeight);
  const hazard=1/(1+Math.exp(-Math.max(-30,Math.min(30,z))));
  survival*=1-hazard;
  if([1,3,5].includes(d+1))days.push({days:d+1,probability:1-survival});
 }
 if(elapsed>180)limits.push('Angebot älter als der modellierte Zeitraum; vorsichtige Randbereichsschätzung.');
 const rank=days[0].probability*.5+days[1].probability*.3+days[2].probability*.2;
 const signal=communicationWeight>1?(buying?'die belegte Kaufzusage erhöht sie anhand früherer Zusagen deutlich':'belegte Kaufsignale erhöhen sie'):communicationWeight<1?({objection:'belegte Einwände senken sie',later:'ein belegter Aufschub senkt sie',declined:'eine belegte Absage senkt sie'}[communication!.intent as 'objection'|'later'|'declined']):'die Kommunikation verändert sie derzeit nicht';
 const explanation=new Intl.NumberFormat('de-DE',{style:'percent',maximumFractionDigits:1}).format(days[0].probability)+' geschätzte Bestellchance in den nächsten 24 Stunden: Grundlage sind Branche, Betrag, Zeitverlauf und Kundenhistorie; '+signal+(activityWeight>1?', frische Angebotsaufrufe erhöhen sie ebenfalls.':'.');
 return {purchaseIntent,days,rank,explanation,basis:'Die angezeigten Chancen für 24 Stunden, 3 und 5 Tage sind Modellschätzungen. Die Reihenfolge verwendet die separat ausgewiesenen Prioritätspunkte. Branche, Betrag, Anfrage- und Versandzeitpunkt, Kundenhistorie, belegte E-Mails, Gesprächszusammenfassungen, Notizen und Angebotsaktivität fließen bereits in diese Werte ein. Vereinbarte fällige Rückrufe haben unabhängig davon Vorrang; Nicht-erreicht-Wiedervorlagen verändern die Chance nicht.',factors,limitations:limits,version:model.version+'-'+commitments.version,communication};
}

