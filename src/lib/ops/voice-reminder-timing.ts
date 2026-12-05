import cohort from './voice-reminder-cohort.json';
import type {ReminderBuyer} from './voice-reminder-priority';
type Stats={n:number;days:number[]};
type Group={all:Stats;bands:Record<string,Stats>};
const groups:Record<string,Group>=cohort.groups;
const DAY=86400000;
export type ReminderTiming={scope:'segment_amount'|'segment'|'general';group:string|null;valueBand:string|null;totalNet:number|null;n:number;cellN:number;fallbackReason:string|null;marks:{percentile:number;days:number;at:string}[];window:'before'|'early'|'middle'|'late';overdueDays:number;version:string};
// Only callers with verified website evidence may supply industry. Names/product text are never inputs.
export function reminderGroup(buyer:ReminderBuyer|undefined,industry:string|null):string|null{
 if(buyer?.confirmed&&buyer.category==='Privat')return 'Privat';
 const label=industry|| (buyer?.confirmed?buyer.label:null);
 if(!label)return null;
 if(groups[label])return label;
 const rules:[RegExp,string][]=[
  [/\b(messebau|messebauer|ladenbau|ladenbauer|raumgestaltung|innenarchitektur)\b/i,'Messebau, Ladenbau & Raumgestaltung'],
  [/\b(werbetechnik|druckerei|merchandise|druck)\b/i,'Werbetechnik, Druck & Merchandise'],
  [/\b(werbeagentur|agentur|agenturen|eventdienstleister|eventagentur)\b/i,'Agenturen & Eventdienstleister'],
  [/\b(gastronomie|restaurant|caf[eé]|bar|hotellerie|hotel)\b/i,'Gastronomie, Cafés, Bars & Hotellerie'],
  [/\b(arztpraxis|zahnarzt|gesundheit|medizin|fitness|beauty|kosmetik|friseur)\b/i,'Gesundheit, Fitness & Beauty'],
  [/\b(institution|bildung|schule|universit[aä]t|verein|beh[oö]rde)\b/i,'Institutionen, Bildung & Vereine'],
  [/\b(einzelhandel|großhandel|grosshandel|retail|handel)\b/i,'Handel & Marken'],
  [/\b(software|it-dienstleistung|informationstechnologie)\b/i,'Software & IT'],
  [/\b(immobilien|immobilienwirtschaft)\b/i,'Immobilien'],
  [/\b(logistik|mobilit[aä]t|spedition)\b/i,'Mobilität & Logistik'],
  [/\b(handwerk|bauunternehmen|energietechnik|elektrotechnik)\b/i,'Handwerk, Bau & Energietechnik'],
  [/\b(industrie|hersteller|forschung|maschinenbau)\b/i,'Industrie, Hersteller & Forschung'],
  [/\b(beratung|finanzen|versicherung|steuerberatung)\b/i,'Dienstleistungen, Beratung & Finanzen'],
  [/\b(medienproduktion|filmproduktion|musik|kreativwirtschaft|designstudio)\b/i,'Medien, Musik & Kreativwirtschaft'],
  [/\b(tourismus|freizeit|reiseveranstalter)\b/i,'Freizeit & Tourismus'],
 ];
 // Ambiguous cross-industry evidence falls back instead of choosing the first keyword.
 const matches=[...new Set(rules.filter(([pattern])=>pattern.test(label)).map(([,group])=>group))];
 return matches.length===1?matches[0]:null;
}
export function reminderTiming(input:{group:string|null;totalNet:number|null|undefined;currency:string;sentAt:string|null},now=new Date()):ReminderTiming|null{
 const sent=Date.parse(input.sentAt||'');
 if(!Number.isFinite(sent)||!Number.isFinite(now.getTime())||sent>now.getTime())return null;
 const net=input.currency==='EUR'&&typeof input.totalNet==='number'&&Number.isFinite(input.totalNet)&&input.totalNet>0?input.totalNet:null;
 const band=net===null?null:net<1000?'under1000':net<2000?'1000to2000':'from2000';
 const valueBand=band===null?null:band==='under1000'?'unter 1.000 € netto':band==='1000to2000'?'1.000 bis unter 2.000 € netto':'ab 2.000 € netto';
 const group=input.group&&groups[input.group]?input.group:null;
 const segment=group?groups[group]:null,cell=band?segment?.bands[band]:null;
 let stats:Stats=cohort.all,scope:ReminderTiming['scope']='general';
 if(cell&&cell.n>=cohort.minimumSample){stats=cell;scope='segment_amount';}
 else if(segment&&segment.all.n>=cohort.minimumSample){stats=segment.all;scope='segment';}
 const fallbackReason=scope==='segment_amount'?null:[!group?'Branche nicht eindeutig zugeordnet.':null,net===null?'Kein vergleichbarer EUR-Nettobetrag verfügbar.':null,group&&net!==null?`Segment/Betrag: ${cell?.n??0} Fälle, weniger als 10.`:null,scope==='general'&&group?`Segment insgesamt: ${segment?.all.n??0} Fälle, weniger als 10.`:null,scope==='segment'?'Vergleich mit dem gesamten Segment.':'Allgemeiner Vergleich aus der bereinigten Kohorte.'].filter(Boolean).join(' ');
 const marks=stats.days.map((days,i)=>({percentile:[25,50,75][i],days,at:new Date(sent+Math.round(days*DAY)).toISOString()}));
 const elapsed=(now.getTime()-sent)/DAY;
 return {scope,group,valueBand,totalNet:net,n:stats.n,cellN:cell?.n??0,fallbackReason,marks,window:elapsed>=stats.days[2]?'late':elapsed>=stats.days[1]?'middle':elapsed>=stats.days[0]?'early':'before',overdueDays:Math.max(0,Math.floor(elapsed-stats.days[0])),version:cohort.version};
}
