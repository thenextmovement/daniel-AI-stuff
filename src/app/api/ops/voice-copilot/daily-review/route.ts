import {NextRequest,NextResponse} from 'next/server';
import {authorizeVoiceCopilotApi,readVoiceCopilotJson,voiceCopilotApiFailure} from '@/lib/ops/voice-copilot-api';
import {phoneRequestIsSameOrigin} from '@/lib/ops/voice-phone-contract';
import {dailyReviewAction,publicReview,readDailyReview} from '@/lib/ops/voice-daily-review';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{return NextResponse.json({ok:true,...publicReview((await readDailyReview()).state)},{headers:{'cache-control':'no-store'}});}
 catch(e){return voiceCopilotApiFailure(e,'daily-review-read');}
}
export async function POST(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 if(!phoneRequestIsSameOrigin(request.headers.get('origin'),request.headers.get('x-forwarded-host')||request.headers.get('host'),request.headers.get('sec-fetch-site'),process.env.NODE_ENV==='production'))return NextResponse.json({ok:false},{status:403});
 try{
  const input=await readVoiceCopilotJson(request);
  if(!input||!['start','retry','apply','fill','sync'].includes(String(input.action)))return NextResponse.json({ok:false},{status:422});
  return NextResponse.json({ok:true,...publicReview(await dailyReviewAction(String(input.action),typeof input.jobId==='string'?input.jobId:undefined))},{headers:{'cache-control':'no-store'}});
 }catch(e){return voiceCopilotApiFailure(e,'daily-review-action');}
}
