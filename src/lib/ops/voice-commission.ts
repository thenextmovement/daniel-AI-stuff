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
export const COMMISSION_BONUSES = [[7000000,10000],[9000000,10000],[15000000,40000],[20000000,43000]] as const;
export const COMMISSION_TIERS = [
 [60000,0],[70000,200],[80000,300],[90000,500],[100000,600],
 [110000,700],[120000,800],[130000,900],[140000,1000],[150000,1500],
 [160000,1600],[170000,1700],[180000,1800],[190000,1900],[200000,2430],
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
