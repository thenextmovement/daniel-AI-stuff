import {readFileSync} from "node:fs";
import {QuoteValidationError} from "@/lib/quotes/validation";
export const PILOT_STAFF="c618927b-6b4e-425d-917a-be72e7b905bf";
export const INBOUND_STAFF="0f828912-0611-4c89-a8d5-89ff52a6c202";
export const INBOUND_TEAM=[INBOUND_STAFF,"0f828912-0611-4c89-a8d5-89ff52a6c201",PILOT_STAFF];
export function incomingEligible(call:Pick<PilotCall,"direction"|"createdAt">,staffId:string,now=Date.now()){
 return INBOUND_TEAM.includes(staffId)&&call.direction==="inbound"&&(staffId===INBOUND_STAFF||(Number.isFinite(call.createdAt)&&now>=call.createdAt+10000));
}
export const PILOT_PHONE="+4915904209999";
export type PilotCall={direction?:"inbound"|"outbound";expiresAt?:number;id:string;staffId:string;deviceId:string;customerId:string|null;requestId:string|null;phone:string;stage:string;state:string;createdAt:number;answeredAt:number|null;endedAt:number|null;talkSeconds:number;durationConfirmed:boolean;revision:number};
export function pilotToken():string|undefined {
 if(process.env.OPS_PILOT_SECRET_FILE){
  try {const value=JSON.parse(readFileSync(process.env.OPS_PILOT_SECRET_FILE,"utf8")).apiToken;return typeof value==="string"&&value.length>=32?value:undefined;}catch{return undefined;}
 }
 return process.env.OPS_PILOT_TOKEN;
}
export async function pilotRequest<T>(path:string,body?:unknown):Promise<T>{
 const token=pilotToken();
 if(process.env.OPS_PILOT_ENABLED!=="true"||!token)throw new QuoteValidationError("Der Telefonpilot ist noch nicht verfügbar.",["pilot_disabled"],503);
 const response=await fetch("http://ops-pilot-gateway:8766"+path,{method:body===undefined?"GET":"POST",headers:{authorization:"Bearer "+token,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",signal:AbortSignal.timeout(12000)});
 if(!response.ok)throw new QuoteValidationError("Telefonaktion noch nicht bestätigt. Bitte Status prüfen; nicht erneut wählen.",["pilot_unconfirmed"],503);
 return response.json() as Promise<T>;
}
