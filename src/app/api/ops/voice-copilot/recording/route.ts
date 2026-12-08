import {NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi} from "@/lib/ops/voice-copilot-api";
import {supabaseRequest} from "@/lib/quotes/supabase-rest";
import {pilotToken} from "@/lib/ops/voice-pilot";
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 const id=request.nextUrl.searchParams.get("sessionId");
 if(!id||!(/^[a-f0-9-]{36}$/).test(id))return NextResponse.json({error:"invalid_session"},{status:400});
 const rows=await supabaseRequest<Array<{id:string}>>("voice_pilot_calls",{}, {select:"id",transcript_session_id:"eq."+id,state:"eq.ended",limit:1});
 if(!rows.length)return NextResponse.json({error:"not_found"},{status:404});
 const sessions=await supabaseRequest<Array<{id:string}>>("voice_call_sessions",{}, {select:"id",id:"eq."+id,consent_status:"eq.confirmed",transcript_storage_enabled:"eq.true",limit:1});
 if(!sessions.length)return NextResponse.json({error:"not_found"},{status:404});
 const token=pilotToken();if(!token)return NextResponse.json({error:"unavailable"},{status:503});
 const audio=await fetch("http://ops-pilot-gateway:8766/calls/"+rows[0].id+"/audio",{headers:{authorization:"Bearer "+token},signal:AbortSignal.timeout(180000),cache:"no-store"});
 if(!audio.ok)return NextResponse.json({error:"recording_unavailable"},{status:503});
 return new Response(audio.body,{headers:{"content-type":"audio/mpeg","cache-control":"private, no-store","content-disposition":"inline"}});
}
