import {NextRequest,NextResponse} from 'next/server';
import {authorizeVoiceCopilotApi} from '@/lib/ops/voice-copilot-api';
import {findShippingOrders} from '@/lib/ops/dhl-shopify-orders';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest){
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try{
  const q=request.nextUrl.searchParams;
  if([...q.keys()].some(k=>!['reference','limit','after'].includes(k)))throw Error('invalid_order_search');
  return NextResponse.json(await findShippingOrders({reference:q.get('reference')??undefined,limit:q.get('limit')??undefined,after:q.get('after')??undefined}),{headers:{'cache-control':'no-store'}});
 }catch(error){
  const code=error instanceof Error&&['invalid_order_search','shopify_not_configured','shopify_read_failed'].includes(error.message)?error.message:'shopify_read_failed';
  return NextResponse.json({ok:false,error:code},{status:code==='invalid_order_search'?422:503,headers:{'cache-control':'no-store'}});
 }
}
