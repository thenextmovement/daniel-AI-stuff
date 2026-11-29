import {NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi,readVoiceCopilotJson,voiceCopilotApiFailure} from "@/lib/ops/voice-copilot-api";
import {currentPhoneDevice} from "@/lib/ops/voice-phone-identity";
import {phoneRequestIsSameOrigin} from "@/lib/ops/voice-phone-contract";
import {loadVoiceContextRecord} from "@/lib/ops/voice-context-record";
import {customerPhones} from "@/lib/ops/voice-customer-phones";
import {requireVoiceUuid} from "@/lib/ops/voice-platform-contract";
import {PILOT_STAFF,PILOT_PHONE,pilotRequest,type PilotCall} from "@/lib/ops/voice-pilot";
import {supabaseRequest} from "@/lib/quotes/supabase-rest";
import {QuoteValidationError} from "@/lib/quotes/validation";
export const dynamic="force-dynamic";
const reply=(body:unknown)=>NextResponse.json(body,{headers:{"cache-control":"no-store"}});
async function identity(){const current=await currentPhoneDevice();if(current?.staff.id!==PILOT_STAFF)throw new QuoteValidationError("Dieser Pilot ist nur für Rahim freigeschaltet.",["pilot_not_allowed"],403);return current;}
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  const current=await identity();
  if(process.env.OPS_PILOT_ENABLED!=="true")return reply({enabled:false});
  const id=request.nextUrl.searchParams.get("id");
  if(id){const {call}=await pilotRequest<{call:PilotCall}>("/calls/"+requireVoiceUuid(id,"Anruf"));if(call.staffId!==current.staff.id||call.deviceId!==current.device.id)throw new QuoteValidationError("Falsche Telefonzuordnung.",[],403);return reply({call});}
  const config=await pilotRequest<{ready:boolean;sipUsername:string;sipPassword:string}>("/config");
  const {calls}=await pilotRequest<{calls:PilotCall[]}>("/calls");
  return reply({enabled:true,...config,active:calls.find(c=>c.state!=="ended"&&c.deviceId===current.device.id)||null});
 }catch(error){return voiceCopilotApiFailure(error,"pilot_status");}
}
export async function POST(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  if(!phoneRequestIsSameOrigin(request.headers.get("origin"),request.headers.get("x-forwarded-host")||request.headers.get("host"),request.headers.get("sec-fetch-site"),process.env.NODE_ENV==="production"))throw new QuoteValidationError("Unzulässige Telefonaktion.",[],403);
  const current=await identity();const input=await readVoiceCopilotJson(request);const id=requireVoiceUuid(input.id,"Anruf");
  if(input.action==="stop"){
   const [row]=await supabaseRequest<Array<{id:string;staff_id:string;device_id:string;customer_id:string;request_id:string;stage:string}>>("voice_pilot_calls",{},{select:"id,staff_id,device_id,customer_id,request_id,stage",id:"eq."+id,staff_id:"eq."+current.staff.id,device_id:"eq."+current.device.id,limit:1});
   if(!row)throw new QuoteValidationError("Anrufzuordnung noch nicht bestätigt.",[],409);
   return reply(await pilotRequest("/calls/"+id+"/stop",{id,staffId:row.staff_id,deviceId:row.device_id,customerId:row.customer_id,requestId:row.request_id,stage:row.stage,phone:PILOT_PHONE}));
  }
  if(input.action!=="start"||typeof input.requestId!=="string")throw new QuoteValidationError("Ungültiger Anruf.",[],422);
  const customerId=requireVoiceUuid(input.customerId,"Kunde");const record=await loadVoiceContextRecord(input.requestId,customerId);
  if(!(await customerPhones(customerId,record.phone)).includes(PILOT_PHONE))throw new QuoteValidationError("Es ist ausschließlich Rahims Testnummer freigegeben.",[],403);
  const existing=await supabaseRequest<Array<{id:string;staff_id:string;device_id:string;customer_id:string;request_id:string;stage:string}>>("voice_pilot_calls",{},{select:"id,staff_id,device_id,customer_id,request_id,stage",id:"eq."+id,limit:1});
  if(existing[0]&&[existing[0].staff_id!==current.staff.id,existing[0].device_id!==current.device.id,existing[0].customer_id!==customerId,existing[0].request_id!==record.requestId].some(Boolean))throw new QuoteValidationError("Anrufkennung bereits vergeben.",[],409);
  const stage=existing[0]?.stage||(record.quote?"offer":"request");
  if(!existing.length)await supabaseRequest("voice_pilot_calls",{method:"POST",body:JSON.stringify({id,staff_id:current.staff.id,device_id:current.device.id,customer_id:customerId,request_id:record.requestId,phone:PILOT_PHONE,stage,status_snapshot:{request:record.request.status,quote:record.quote},direction:"outbound"})});
  return reply(await pilotRequest("/calls",{id,staffId:current.staff.id,deviceId:current.device.id,customerId,requestId:record.requestId,phone:PILOT_PHONE,stage}));
 }catch(error){return voiceCopilotApiFailure(error,"pilot_control");}
}
