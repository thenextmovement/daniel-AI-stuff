import {listVoiceDirectory} from "@/lib/ops/voice-directory";
import {exactIncomingCustomer} from "@/lib/ops/voice-phone-incoming";
import {parsePhoneNumberFromString} from "libphonenumber-js";
import {NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi,readVoiceCopilotJson,voiceCopilotApiFailure} from "@/lib/ops/voice-copilot-api";
import {currentPhoneDevice} from "@/lib/ops/voice-phone-identity";
import {phoneRequestIsSameOrigin} from "@/lib/ops/voice-phone-contract";
import {loadVoiceContextRecord} from "@/lib/ops/voice-context-record";
import {voiceDirectoryAmounts} from "@/lib/ops/voice-hot-leads";
import {customerPhones} from "@/lib/ops/voice-customer-phones";
import {requireVoiceUuid} from "@/lib/ops/voice-platform-contract";
import {pilotRequest,INBOUND_TEAM,incomingEligible,type PilotCall} from "@/lib/ops/voice-pilot";
import {supabaseRequest} from "@/lib/quotes/supabase-rest";
import {QuoteValidationError} from "@/lib/quotes/validation";
export const dynamic="force-dynamic";
const reply=(body:unknown)=>NextResponse.json(body,{headers:{"cache-control":"no-store"}});
const callerNames=new Map<string,{name:string;until:number}>();
async function callerName(phone:string){
 if(!phone)return "Unbekannte Rufnummer";
 const cached=callerNames.get(phone);if(cached&&cached.until>Date.now())return cached.name;
 try{const d=await listVoiceDirectory(phone);const customer=exactIncomingCustomer(phone,d.results,d.nextOffset);const name=customer?.displayName||customer?.company||"";
 if(callerNames.size>200)callerNames.clear();callerNames.set(phone,{name,until:Date.now()+60000});return name;}catch{return "";}
}
async function identity(){const current=await currentPhoneDevice();if(!current)throw new QuoteValidationError("Bitte verbinde diesen Laptop zuerst mit deinem persönlichen Telefonkonto.",["phone_identity_required"],403);return current;}
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  const current=await identity();
  if(process.env.OPS_PILOT_ENABLED!=="true")return reply({enabled:false});
  const id=request.nextUrl.searchParams.get("id");
  if(id){const {call}=await pilotRequest<{call:PilotCall}>("/calls/"+requireVoiceUuid(id,"Anruf"));if(call.staffId!==current.staff.id||call.deviceId!==current.device.id)throw new QuoteValidationError("Falsche Telefonzuordnung.",[],403);if(request.nextUrl.searchParams.has("context")){
    const directory=await listVoiceDirectory(call.customerId?"":call.phone,0,call.customerId||undefined);
    const contact=call.customerId?directory.results.find(c=>c.customerId===call.customerId):exactIncomingCustomer(call.phone,directory.results,directory.nextOffset);
    const requests=contact?(await voiceDirectoryAmounts([contact.customerId])).results:[];
    return reply({phone:call.phone,contact:contact?{...contact,requestId:null}:null,requests});
   }
   return reply({call});}
  if(request.nextUrl.searchParams.has("incoming")){
   if(!INBOUND_TEAM.includes(current.staff.id))return reply({incoming:[],receiving:false});
   const preference=await pilotRequest<{receiving:boolean}>("/incoming/preference?staffId="+current.staff.id);
   if(!preference.receiving)return reply({incoming:[],receiving:false});
   const {calls}=await pilotRequest<{calls:PilotCall[]}>("/calls");
   return reply({receiving:true,incoming:await Promise.all(calls.filter(c=>incomingEligible(c,current.staff.id)&&c.state==="ringing"&&(c.expiresAt||0)>Date.now()).map(async c=>({id:c.id,phone:c.phone,expiresAt:c.expiresAt,displayName:await callerName(c.phone)})))});
  }
  const config=await pilotRequest<{ready:boolean;sipUsername:string;sipPassword:string;incomingPublicKey:string}>("/config");
  const {calls}=await pilotRequest<{calls:PilotCall[]}>("/calls");
  return reply({enabled:true,...config,incomingEnabled:INBOUND_TEAM.includes(current.staff.id),active:calls.find(c=>c.state!=="ended"&&c.deviceId===current.device.id)||null});
 }catch(error){return voiceCopilotApiFailure(error,"pilot_status");}
}
export async function POST(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  if(!phoneRequestIsSameOrigin(request.headers.get("origin"),request.headers.get("x-forwarded-host")||request.headers.get("host"),request.headers.get("sec-fetch-site"),process.env.NODE_ENV==="production"))throw new QuoteValidationError("Unzulässige Telefonaktion.",[],403);
  const current=await identity();const input=await readVoiceCopilotJson(request);
  if(input.action==="receiving"){
   if(!INBOUND_TEAM.includes(current.staff.id)||typeof input.receiving!=="boolean")throw new QuoteValidationError("Unzulässige Anrufeinstellung.",[],403);
   return reply(await pilotRequest("/incoming/preference",{staffId:current.staff.id,receiving:input.receiving}));
  }
  if(input.action==="subscribe"){
   if(!INBOUND_TEAM.includes(current.staff.id))throw new QuoteValidationError("Eingehende Anrufe sind für dieses Telefonkonto nicht freigegeben.",[],403);
   return reply(await pilotRequest("/incoming/subscription",{staffId:current.staff.id,deviceId:current.device.id,expiresAt:current.device.expires_at,subscription:input.subscription}));
  }
  const id=requireVoiceUuid(input.id,"Anruf");
  if(input.action==="accept"||input.action==="associate"){
   if(!INBOUND_TEAM.includes(current.staff.id))throw new QuoteValidationError("Eingehender Test nicht freigegeben.",[],403);
   const {call}=await pilotRequest<{call:PilotCall}>("/calls/"+id);
   if(!incomingEligible(call,current.staff.id))throw new QuoteValidationError("Anruf nicht gefunden.",[],404);
   if(input.action==="associate"){
    if(call.staffId!==current.staff.id||call.deviceId!==current.device.id)throw new QuoteValidationError("Anruf gehört zu einem anderen Telefon.",[],403);
    const customerId=input.customerId===null?null:requireVoiceUuid(input.customerId,"Kunde");
    if(customerId&&!(await supabaseRequest<Array<{id:string}>>("master_customers",{},{select:"id",id:"eq."+customerId,limit:1})).length)throw new QuoteValidationError("Kunde nicht gefunden.",[],404);
    return reply(await pilotRequest("/calls/"+id+"/associate",{staffId:current.staff.id,deviceId:current.device.id,customerId}));
   }
   if(!["ringing","reserved"].includes(call.state)||(call.expiresAt||0)<=Date.now())throw new QuoteValidationError("Dieser Anruf ist nicht mehr verfügbar.",[],409);
   const preference=await pilotRequest<{receiving:boolean}>("/incoming/preference?staffId="+current.staff.id);
   if(!preference.receiving)throw new QuoteValidationError("Eingehende Anrufe sind ausgeschaltet.",[],409);
   // Insert-first ownership claim: the primary key prevents two devices accepting the same call.
   const existing=await supabaseRequest<Array<{device_id:string;staff_id:string;direction:string}>>("voice_pilot_calls",{},{select:"device_id,staff_id,direction",id:"eq."+id,limit:1});
   if(existing.length&&(existing[0].device_id!==current.device.id||existing[0].staff_id!==current.staff.id||existing[0].direction!=="inbound"))throw new QuoteValidationError("Der Anruf wird bereits auf einem anderen Telefon angenommen.",[],409);
   if(!existing.length)await supabaseRequest("voice_pilot_calls",{method:"POST",body:JSON.stringify({id,staff_id:current.staff.id,device_id:current.device.id,customer_id:null,request_id:null,phone:call.phone,stage:"free",direction:"inbound",created_at:new Date(call.createdAt).toISOString(),status_snapshot:{staffName:current.staff.display_name,incoming:true,customerAssociation:"none"}})});
   return reply(await pilotRequest("/calls/"+id+"/accept",{staffId:current.staff.id,deviceId:current.device.id}));
  }
  if(input.action==="stop"){
   const [row]=await supabaseRequest<Array<{id:string;staff_id:string;device_id:string;customer_id:string|null;request_id:string|null;stage:string;phone:string}>>("voice_pilot_calls",{},{select:"id,staff_id,device_id,customer_id,request_id,stage,phone",id:"eq."+id,staff_id:"eq."+current.staff.id,device_id:"eq."+current.device.id,limit:1});
   if(!row)throw new QuoteValidationError("Anrufzuordnung noch nicht bestätigt.",[],409);
   return reply(await pilotRequest("/calls/"+id+"/stop",{id,staffId:row.staff_id,deviceId:row.device_id,customerId:row.customer_id,requestId:row.request_id,stage:row.stage,phone:row.phone}));
  }
  if(process.env.OPS_PILOT_ENABLED!=="true")throw new QuoteValidationError("OPS-Telefonie ist nicht aktiviert.",[],503);
  if(input.action!=="start")throw new QuoteValidationError("Ungültiger Anruf.",[],422);
  const free=input.mode==="free";
  if(input.mode!==undefined&&!free)throw new QuoteValidationError("Ungültiger Anrufmodus.",[],422);
  const customerId=free&&(input.customerId===null||input.customerId===undefined)?null:requireVoiceUuid(input.customerId,"Kunde");
  if(free&&input.requestId)throw new QuoteValidationError("Freie Anrufe werden nur dem Kunden zugeordnet.",[],422);
  const record=free?null:await loadVoiceContextRecord(typeof input.requestId==="string"?input.requestId:"",customerId!);
  const requestId=record?.requestId||null;
  const parsed=typeof input.phone==="string"?parsePhoneNumberFromString(input.phone,"DE"):undefined;
  if(!parsed?.isValid()||parsed.ext)throw new QuoteValidationError("Bitte eine vollständige gültige Telefonnummer eingeben.",[],422);
  const phone=parsed.number;
  if(!free&&!(await customerPhones(customerId!,record!.phone)).includes(phone))throw new QuoteValidationError("Die Rufnummer gehört nicht zum ausgewählten Kunden.",[],403);
  if(free&&customerId){
   const customers=await supabaseRequest<Array<{id:string}>>("master_customers",{},{select:"id",id:"eq."+customerId,limit:1});
   if(!customers.length)throw new QuoteValidationError("Kunde nicht gefunden.",[],404);
  }
  const existing=await supabaseRequest<Array<{id:string;staff_id:string;device_id:string;customer_id:string|null;request_id:string|null;stage:string;phone:string}>>("voice_pilot_calls",{},{select:"id,staff_id,device_id,customer_id,request_id,stage,phone",id:"eq."+id,limit:1});
  if(existing[0]&&[existing[0].staff_id!==current.staff.id,existing[0].device_id!==current.device.id,existing[0].customer_id!==customerId,existing[0].request_id!==requestId,existing[0].phone!==phone,(existing[0].stage==="free")!==free].some(Boolean))throw new QuoteValidationError("Anrufkennung bereits vergeben.",[],409);
  const lead=existing.length||free?null:(await voiceDirectoryAmounts([customerId!])).results.find(item=>item.requestId===requestId);
  if(!free&&!existing.length&&!lead)throw new QuoteValidationError("Die aktuelle Anrufphase konnte nicht bestätigt werden. Bitte aktualisieren.",[],409);
  const stage=existing[0]?.stage||(free?"free":lead?.stage===3?"follow_up":lead?.stage===2?"offer":"request");
  const snapshot=record?{leadStage:lead?.stage,leadCapturedAt:lead?.capturedAt,firstSentAt:lead?.firstSentAt,request:record.request.status,quote:record.quote,offerId:record.offerTracking?.offerId||null,offerAvailable:record.optionalSources.offer}: {freeDial:true,customerAssociation:customerId?"explicit":"none"};
  if(!existing.length)await supabaseRequest("voice_pilot_calls",{method:"POST",body:JSON.stringify({id,staff_id:current.staff.id,device_id:current.device.id,customer_id:customerId,request_id:requestId,phone,stage,status_snapshot:{...snapshot,staffName:current.staff.display_name},direction:"outbound"})});
  return reply(await pilotRequest("/calls",{id,staffId:current.staff.id,deviceId:current.device.id,customerId,requestId,phone,stage}));
 }catch(error){return voiceCopilotApiFailure(error,"pilot_control");}
}
