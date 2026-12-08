import {syncDailyReview,publicReview} from '@/lib/ops/voice-daily-review';
import {refreshLeadAssessments} from '@/lib/ops/voice-lead-assessment';
import {after,NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi,readVoiceCopilotJson,voiceCopilotApiFailure} from "@/lib/ops/voice-copilot-api";
import {phoneRequestIsSameOrigin} from "@/lib/ops/voice-phone-contract";
import {listVoiceHotLeads,saveVoiceHotLead,undoVoiceHotLead,voiceDirectoryAmounts} from "@/lib/ops/voice-hot-leads";
import {QuoteValidationError} from "@/lib/quotes/validation";
export const dynamic="force-dynamic";
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  const q=request.nextUrl.searchParams;
  if(q.has("undoActionId"))return NextResponse.json({ok:true,preview:await undoVoiceHotLead({actionId:q.get("undoActionId")})},{headers:{"cache-control":"no-store"}});
  const dailyWorkset=q.get('workset')==='1'&&!q.has('customerIds')&&(q.get('filter')||'today')==='today'&&(q.get('status')||'all')==='all'&&(q.get('sort')||'priority')==='priority'&&(q.get('score')||'all')==='all'&&(q.get('age')||'all')==='all'&&!q.get('staffId')&&Number(q.get('offset')||0)===0;
  const data=q.has("customerIds")?await voiceDirectoryAmounts(q.get("customerIds")!.split(",").filter(Boolean),q.get("offerId")):await listVoiceHotLeads(q.get("filter")||"today",q.get("sort")||"priority",Number(q.get("offset")||0),new Date(),q.get("status")||"all",q.get("score")||"all",q.get("age")||"all",q.get("staffId")||"",dailyWorkset,false,dailyWorkset);
  const {assessmentTargets,...publicData}=data as typeof data & {assessmentTargets?:Parameters<typeof refreshLeadAssessments>[0]};
  if(assessmentTargets?.length&&!dailyWorkset)after(()=>refreshLeadAssessments(assessmentTargets));
  const review=dailyWorkset&&'results' in publicData?publicReview(await syncDailyReview(publicData.results)):undefined;
  return NextResponse.json({ok:true,...publicData,review},{headers:{"cache-control":"no-store"}});
 }catch(error){return voiceCopilotApiFailure(error,"hot-leads-read");}
}
export async function PATCH(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  if(!phoneRequestIsSameOrigin(request.headers.get("origin"),request.headers.get("x-forwarded-host")||request.headers.get("host"),request.headers.get("sec-fetch-site"),process.env.NODE_ENV==="production"))throw new QuoteValidationError("Diese Aktion ist nicht erlaubt.",["invalid_origin"],403);
  const input=await readVoiceCopilotJson(request);
  if(!input||typeof input!=="object"||Array.isArray(input))throw new QuoteValidationError("Ungültige Eingabe.",["invalid_payload"],422);
  return NextResponse.json({ok:true,state:input.action==="undo"?await undoVoiceHotLead(input,true):await saveVoiceHotLead(input)},{headers:{"cache-control":"no-store"}});
 }catch(error){return voiceCopilotApiFailure(error,"hot-leads-save");}
}
