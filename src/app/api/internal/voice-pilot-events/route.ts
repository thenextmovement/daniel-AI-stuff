import {QuoteValidationError} from "@/lib/quotes/validation";
import {getPhoneRuntimeDevice} from "@/lib/ops/voice-phone-identity";
import {INBOUND_TEAM} from "@/lib/ops/voice-pilot";
import {pilotOperatorAlert} from "@/lib/ops/voice-pilot-alert";
import {NextRequest,NextResponse} from "next/server";
import {timingSafeEqual} from "node:crypto";
import {supabaseRequest} from "@/lib/quotes/supabase-rest";
import {pilotToken,type PilotCall} from "@/lib/ops/voice-pilot";
import {readVoiceCopilotJson} from "@/lib/ops/voice-copilot-api";
export async function POST(request:NextRequest){
 const token=pilotToken();const got=Buffer.from(request.headers.get("authorization")||"");const expected=Buffer.from("Bearer "+token);
 if(!token||got.length!==expected.length||!timingSafeEqual(got,expected))return NextResponse.json({error:"unauthorized"},{status:401});
 try{
  const input=await readVoiceCopilotJson(request);
  if(input.kind==="alert"){await pilotOperatorAlert(String(input.code));return NextResponse.json({ok:true});}
  if(input.kind==="push_authorize"){
   if(!INBOUND_TEAM.includes(String(input.staffId)))return NextResponse.json({allowed:false});
   try{await getPhoneRuntimeDevice(input.deviceId,input.staffId);return NextResponse.json({allowed:true});}catch(error){if(error instanceof QuoteValidationError)return NextResponse.json({allowed:false});throw error;}
  }
  const r=input as unknown as PilotCall;
  if(!/^[a-f0-9-]{36}$/.test(r.id)||!(/^[a-f0-9-]{36}$/).test(r.staffId)||!(r.direction==="inbound"&&r.phone==="")&&!(/^\+[1-9][0-9]{7,14}$/).test(r.phone)||!Number.isSafeInteger(r.revision)||r.revision<1||!Number.isSafeInteger(r.talkSeconds)||r.talkSeconds<0||!["reserved","dialing","connected","stopping","ended"].includes(r.state))throw new Error("invalid_event");
  const rows=await supabaseRequest<Array<{revision:number}>>("voice_pilot_calls",{},{select:"revision",id:"eq."+r.id,staff_id:"eq."+r.staffId,device_id:"eq."+r.deviceId,...(r.direction==="inbound"?{}:{customer_id:r.customerId===null?"is.null":"eq."+r.customerId}),request_id:r.requestId===null?"is.null":"eq."+r.requestId,phone:"eq."+r.phone,direction:"eq."+(r.direction||"outbound"),limit:1});
  if(!rows.length)throw new Error("binding_not_found");
  if(rows[0].revision<r.revision)await supabaseRequest("voice_pilot_calls",{method:"PATCH",body:JSON.stringify({...(r.direction==="inbound"?{customer_id:r.customerId}:{}),state:r.state,answered_at:r.answeredAt===null?null:new Date(r.answeredAt).toISOString(),ended_at:r.endedAt===null?null:new Date(r.endedAt).toISOString(),talk_seconds:r.talkSeconds,duration_confirmed:r.durationConfirmed===true,revision:r.revision,tracking_snapshot:r,updated_at:new Date().toISOString()})},{id:"eq."+r.id,revision:"lt."+r.revision});
  return NextResponse.json({ok:true});
 }catch{console.error("OPS pilot tracking event unconfirmed");return NextResponse.json({error:"tracking_unconfirmed"},{status:503});}
}
