export const COMMISSION_STAFF = "0f828912-0611-4c89-a8d5-89ff52a6c202";
// Read access never changes the employee whose sales receive commission.
export function canViewFabienneCommission(staffId?:string|null) {
 return !!staffId && [
  COMMISSION_STAFF,
  "c618927b-6b4e-425d-917a-be72e7b905bf", // Rahim
  "0f828912-0611-4c89-a8d5-89ff52a6c201", // Daniel
 ].includes(staffId);
}
export const COMMISSION_START = "2026-11-30T23:00:00.000Z";
// Each achieved monthly bonus is added once; amounts below are cents.
export const COMMISSION_BONUSES = [[7000000,10000],[8000000,10000],[9000000,10000],[10000000,10000],[15000000,50000],[20000000,50000]] as const;
export const COMMISSION_TIERS = [
 [60000,0],[70000,200],[80000,400],[90000,600],[100000,800],
 [110000,900],[120000,1000],[130000,1100],[140000,1200],[150000,1800],
 [160000,1900],[170000,2000],[180000,2100],[190000,2200],[200000,2800],
] as const;
export function commissionBreakdown(signCents:number, extrasCents:number) {
 if (![signCents,extrasCents].every(n=>Number.isSafeInteger(n)&&n>=0)) throw new Error("invalid_commission_amount");
 // Turnover and results are cents. Round the continuous component only once.
 const baseCents=Math.round(Math.max(0,signCents-6000000)*0.01);
 const bonusCents=COMMISSION_BONUSES.reduce((sum,[threshold,bonus])=>sum+(signCents>=threshold?bonus:0),0);
 const extraCents=signCents>=6000000?Math.round(extrasCents/100):0;
 return {baseCents,bonusCents,extraCents};
}
export function commissionTotal(signCents:number, extrasCents:number) {
 const {baseCents,bonusCents,extraCents}=commissionBreakdown(signCents,extrasCents);
 const signCentsResult=baseCents+bonusCents;
 return {signCents:signCentsResult,extraCents,totalCents:signCentsResult+extraCents};
}
export function liveTalkSeconds(call:{answeredAt:number|null;endedAt:number|null;state:string;talkSeconds:number}|null,now:number) {
 if(!call?.answeredAt)return 0;
 if(call.state==="ended")return call.talkSeconds;
 return Math.max(0,Math.floor(((call.endedAt??now)-call.answeredAt)/1000));
}


export type CommissionSale = {offerId:string;customerName:string;offerNumber:string;signedAt:string;signNetCents:number;shopifyOrders:{id:string;name:string;url:string}[]};
export type CommissionSaleSource = {offer_id:string;customer_name:string|null;offer_number:string|null;shopify_order_id:string|null;shopify_order_name:string|null};
export function commissionSales(rows:{offer_id:string;signed_at:string;sign_net_cents:number|null}[],sources:CommissionSaleSource[]):CommissionSale[] {
 return rows.map(row=>{
  const matches=sources.filter(source=>source.offer_id===row.offer_id);
  const orders=new Map<string,CommissionSale["shopifyOrders"][number]>();
  for(const source of matches){
   const id=source.shopify_order_id?.replace(/^gid:\/\/shopify\/Order\//,"");
   if(id&&/^\d+$/.test(id))orders.set(id,{id,name:source.shopify_order_name||id,url:"https://galaxybuzzdk.myshopify.com/admin/orders/"+id});
  }
  return {offerId:row.offer_id,customerName:matches.find(source=>source.customer_name)?.customer_name||"Kunde nicht hinterlegt",offerNumber:matches.find(source=>source.offer_number)?.offer_number||row.offer_id,signedAt:row.signed_at,signNetCents:Number(row.sign_net_cents),shopifyOrders:[...orders.values()]};
 });
}
