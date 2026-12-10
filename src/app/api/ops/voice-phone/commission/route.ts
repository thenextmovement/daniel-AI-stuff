import {NextRequest,NextResponse} from "next/server";
import {authorizeVoiceCopilotApi,voiceCopilotApiFailure} from "@/lib/ops/voice-copilot-api";
import {pilotOperatorAlert} from "@/lib/ops/voice-pilot-alert";
import {currentPhoneDevice} from "@/lib/ops/voice-phone-identity";
import {supabaseRequest} from "@/lib/quotes/supabase-rest";
import {canViewFabienneCommission,COMMISSION_TIERS,commissionTotal,commissionSales,type CommissionSaleSource} from "@/lib/ops/voice-commission";
export const dynamic="force-dynamic";
type Row={offer_id:string;signed_at:string;sign_net_cents:number|null;extras_net_cents:number|null;review_reason:string|null;excluded:boolean;qualifying_call_id:string|null;manual_confirmation_id:string|null;store_visit_id:string|null;customer_id:string|null};
export async function GET(request:NextRequest) {
 const denied=await authorizeVoiceCopilotApi(request);if(denied)return denied;
 try {
  const identity=await currentPhoneDevice();
  if(!canViewFabienneCommission(identity?.staff.id))return NextResponse.json({error:"Diese Provisionsansicht ist für deine persönliche Anmeldung nicht freigeschaltet."},{status:403});
  const current=new Intl.DateTimeFormat("sv-SE",{timeZone:"Europe/Berlin",year:"numeric",month:"2-digit"}).format(new Date());
  const month=request.nextUrl.searchParams.get("month")|| (current<"2026-12"?"2026-12":current);
  if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)||month<"2026-12"||month>(current<"2026-12"?"2026-12":current))return NextResponse.json({error:"Ungültiger Provisionsmonat."},{status:422});
  const rows:Row[]=[];const signal=AbortSignal.timeout(12000);
  for(let offset=0;;){
   const batch=await supabaseRequest<Row[]>("voice_commission_attribution",{signal},{select:"offer_id,signed_at,sign_net_cents,extras_net_cents,review_reason,excluded,qualifying_call_id,manual_confirmation_id,store_visit_id,customer_id",commission_month:"eq."+month,order:"signed_at.asc,offer_id.asc",limit:200,offset});
   if(!batch.length)break;rows.push(...batch);offset+=batch.length;
  }
  const credited:Row[]=[];
  let signNetCents=0,extrasNetCents=0,creditedOffers=0,reviewOffers=0;
  for(const row of rows) {
   if(row.excluded)continue;
   if(!row.customer_id){reviewOffers++;continue;}
   if(!row.qualifying_call_id&&!row.manual_confirmation_id&&!row.store_visit_id)continue;
   if(row.review_reason||row.sign_net_cents===null||row.extras_net_cents===null){reviewOffers++;continue;}
   credited.push(row);
   signNetCents+=Number(row.sign_net_cents);extrasNetCents+=Number(row.extras_net_cents);creditedOffers++;
  }
  const sources:CommissionSaleSource[]=[];
  for(let index=0;index<credited.length;index+=100){
   const ids=credited.slice(index,index+100).map(row=>JSON.stringify(row.offer_id));
   for(let offset=0;;){
    const batch=await supabaseRequest<CommissionSaleSource[]>("supplier_sales",{signal},{select:"offer_id,customer_name,offer_number,shopify_order_id,shopify_order_name",offer_id:"in.("+ids.join(",")+")",order:"id.asc",limit:200,offset});
    sources.push(...batch);if(batch.length<200)break;offset+=batch.length;
   }
  }
  const sales=commissionSales(credited,sources);
  if(reviewOffers)await pilotOperatorAlert("commission_review").catch(()=>console.error("commission_review_alert_unconfirmed"));
  const commission=commissionTotal(signNetCents,extrasNetCents);
  const nextGoal=COMMISSION_TIERS.find(([goal])=>signNetCents<goal*100)?.[0]??null;
  const coverage=await supabaseRequest<{totalRequests:number;calledRequests:number;allCalledRequests:number;manuallyConfirmedRequests:number}>("rpc/voice_commission_coverage",{method:"POST",signal,body:JSON.stringify({p_month:month})});
  const callCoverage={...coverage,percent:coverage.totalRequests?Math.round(coverage.calledRequests/coverage.totalRequests*100):0};
  return NextResponse.json({month,signNetCents,extrasNetCents,creditedOffers,sales,reviewOffers,commission,tiers:COMMISSION_TIERS,nextGoal,callCoverage,updatedAt:new Date().toISOString()},{headers:{"cache-control":"no-store"}});
 }catch(error){await pilotOperatorAlert("commission_unavailable").catch(()=>console.error("commission_error_alert_unconfirmed"));return voiceCopilotApiFailure(error,"commission_read");}
}
