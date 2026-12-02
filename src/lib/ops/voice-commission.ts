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
export const COMMISSION_TIERS = [
 [60000,0],[70000,75],[80000,150],[90000,225],[100000,520],
 [110000,620],[120000,720],[130000,820],[140000,920],[150000,1420],
 [160000,1520],[170000,1620],[180000,1720],[190000,1820],[200000,2350],
] as const;
export function commissionBreakdown(signCents:number, extrasCents:number) {
 if (![signCents,extrasCents].every(n=>Number.isSafeInteger(n)&&n>=0)) throw new Error("invalid_commission_amount");
 // Turnover and results are cents. Round the continuous component only once.
 const baseCents=Math.round(Math.max(0,Math.min(signCents,10000000)-6000000)*0.0075+Math.max(0,signCents-10000000)*0.01);
 const bonusCents=(signCents>=10000000?22000:0)+(signCents>=15000000?40000:0)+(signCents>=20000000?43000:0);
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
