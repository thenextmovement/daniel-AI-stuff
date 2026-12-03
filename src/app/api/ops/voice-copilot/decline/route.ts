import {pilotOperatorAlert} from "@/lib/ops/voice-pilot-alert";
import {NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi,readVoiceCopilotJson,voiceCopilotApiFailure} from "@/lib/ops/voice-copilot-api";
import {currentPhoneDevice} from "@/lib/ops/voice-phone-identity";
import {phoneRequestIsSameOrigin} from "@/lib/ops/voice-phone-contract";
import {getVoiceDeclineOffer} from "@/lib/ops/voice-hot-leads";
import {declineOfferById,OpsOfferApiError} from "@/lib/ops/offers";
import {QuoteValidationError} from "@/lib/quotes/validation";
export const dynamic="force-dynamic";
function failure(error:unknown){
 if(error instanceof OpsOfferApiError)return NextResponse.json({ok:false,error:error.message},{status:error.status});
 return voiceCopilotApiFailure(error,"offer-decline");
}
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  const q=request.nextUrl.searchParams;
  const offer=await getVoiceDeclineOffer(q.get("customerId")||"",q.get("requestId")||"",q.get("offerId")||"");
  return NextResponse.json({ok:true,offer:{offerId:offer.offerId,offerNumber:offer.offerNumber,
   updatedAt:offer.updatedAt,status:offer.status,customerName:[offer.offer.customerCompany,offer.offer.customerFirstName,offer.offer.customerLastName].filter(Boolean).join(" ")}},{headers:{"cache-control":"no-store"}});
 }catch(e){return failure(e);}
}
export async function POST(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  if(!phoneRequestIsSameOrigin(request.headers.get("origin"),request.headers.get("x-forwarded-host")||request.headers.get("host"),request.headers.get("sec-fetch-site"),process.env.NODE_ENV==="production"))
   throw new QuoteValidationError("Diese Aktion ist nicht erlaubt.",["invalid_origin"],403);
  const current=await currentPhoneDevice();if(!current)throw new QuoteValidationError("Melde dein Telefonprofil an.",["phone_identity_required"],403);
  const input=await readVoiceCopilotJson(request);
  if(!input||Array.isArray(input)||typeof input.customerId!=="string"||typeof input.requestId!=="string"||typeof input.offerId!=="string"
   ||typeof input.expectedUpdatedAt!=="string"||!Number.isFinite(Date.parse(input.expectedUpdatedAt))
   ||typeof input.idempotencyKey!=="string"||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.idempotencyKey)
   ||typeof input.reason!=="string"||input.reason.length>1000||input.confirmed!==true)
   throw new QuoteValidationError("Ungültige Absagebestätigung.",["invalid_payload"],422);
  const offer=await getVoiceDeclineOffer(input.customerId,input.requestId,input.offerId,true);
  const result=await declineOfferById(offer.offerId,{expectedUpdatedAt:input.expectedUpdatedAt,idempotencyKey:input.idempotencyKey,reason:input.reason.trim(),actor:current.staff.id});
  return NextResponse.json({ok:true,...result},{headers:{"cache-control":"no-store"}});
 }catch(e){
  if(!(e instanceof QuoteValidationError)&&(!(e instanceof OpsOfferApiError)||e.status>=500))
   await pilotOperatorAlert("decline_unconfirmed");
  return failure(e);
 }
}
