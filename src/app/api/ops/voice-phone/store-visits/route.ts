import {NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi,readVoiceCopilotJson,voiceCopilotApiFailure} from "@/lib/ops/voice-copilot-api";
import {currentPhoneDevice} from "@/lib/ops/voice-phone-identity";
import {requireVoiceUuid} from "@/lib/ops/voice-platform-contract";
import {storeVisitTime} from "@/lib/ops/voice-store-visits";
import {supabaseRequest,SupabaseRestError} from "@/lib/quotes/supabase-rest";
export async function POST(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try {
  const identity=await currentPhoneDevice();
  if(!identity||!["0f828912-0611-4c89-a8d5-89ff52a6c202","c618927b-6b4e-425d-917a-be72e7b905bf","0f828912-0611-4c89-a8d5-89ff52a6c201"].includes(identity.staff.id))return NextResponse.json({error:"Bitte mit Fabiennes, Rahims oder Daniels persönlichem Profil anmelden."},{status:403});
  const input=await readVoiceCopilotJson(request);
  const result=await supabaseRequest("rpc/record_voice_store_visit",{method:"POST",signal:AbortSignal.timeout(12000),body:JSON.stringify({p_id:requireVoiceUuid(input.id,"Besuch"),p_request_id:requireVoiceUuid(input.requestId,"Anfrage"),p_customer_id:requireVoiceUuid(input.customerId,"Kunde"),p_visited_at:storeVisitTime(input.date,input.hour,input.minute),p_actor:identity.staff.id})});
  return NextResponse.json(result,{headers:{"cache-control":"no-store"}});
 }catch(error){
  if(error instanceof SupabaseRestError && /23514|23505/.test(String(error.details)))return NextResponse.json({error:"Besuch konnte dieser Anfrage nicht zugeordnet werden. Bitte Anfrage und Zeitpunkt prüfen."},{status:409});
  return voiceCopilotApiFailure(error,"store_visit_save");
 }
}
