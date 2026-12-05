import {NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi,voiceCopilotApiFailure} from "@/lib/ops/voice-copilot-api";
import {requireVoiceUuid} from "@/lib/ops/voice-platform-contract";
import {readDealAnalysis} from "@/lib/ops/voice-deal-analysis";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{return NextResponse.json({ok:true,...await readDealAnalysis(requireVoiceUuid(request.nextUrl.searchParams.get("customerId"),"Kunde"),requireVoiceUuid(request.nextUrl.searchParams.get("requestId"),"Vorgang"))},{headers:{"cache-control":"no-store"}});}
 catch(error){return voiceCopilotApiFailure(error,"deal-analysis-read");}
}
