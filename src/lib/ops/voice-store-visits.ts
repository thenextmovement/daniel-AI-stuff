import {Temporal} from "@js-temporal/polyfill";
import {QuoteValidationError} from "../quotes/validation";
export function storeVisitTime(date:unknown,hour:unknown,minute:unknown,now=new Date()):string {
 try {
  if(typeof date!=="string"||!/^20\d{2}-\d{2}-\d{2}$/.test(date)||typeof hour!=="string"||!/^([01]\d|2[0-3])$/.test(hour)||typeof minute!=="string"||! /^[0-5]\d$/.test(minute))throw Error();
  const [year,month,day]=date.split("-").map(Number);
  const instant=Temporal.ZonedDateTime.from({timeZone:"Europe/Berlin",year,month,day,hour:Number(hour),minute:Number(minute)},{overflow:"reject",disambiguation:"reject"}).toInstant();
  if(instant.epochMilliseconds<Date.parse("2026-11-30T23:00:00Z")||instant.epochMilliseconds>now.getTime())throw Error();
  return instant.toString();
 }catch{throw new QuoteValidationError("Bitte wähle einen gültigen Zeitpunkt ab dem 01.12.2026, der nicht in der Zukunft liegt (Berliner Zeit).",["invalid_visit_time"],422);}
}
