import type { DunningCaseSummary } from "./dunning";

export type ReviewRecord = {
  shopify_order_id: string;
  case_key: string;
  reviewed_on: string;
  review: {
    why: string;
    story: string[];
    objection: string;
    refs: [string, string][];
    tag: string;
    pause: string;
    pay: string;
    shop: number;
    status: string;
    proof: string;
    amount: number;
    snapshot: string;
    link: string;
    offer: string;
    eb: string;
    inv: string;
    tr: string[];
    source: string;
    candidates?: string[];
  };
};

export function excludedCases(
  cases: DunningCaseSummary[],
  excluded: Record<string, string[]>,
  records: ReviewRecord[],
) {
  const reasons = new Map(
    Object.entries(excluded).flatMap(([reason, keys]) =>
      keys.map((key) => [key, reason] as const),
    ),
  );
  const reviews = new Map(records.map((r) => [r.shopify_order_id, r]));
  return cases
    .filter((c) => reasons.has(c.key))
    .map((c) => {
      const record = reviews.get(String(c.shopifyOrderId));
      return {
        key: c.key,
        reason: reasons.get(c.key)!,
        name: c.company || c.customerName || c.orderNumber,
        person: c.customerName,
        email: c.email,
        date: c.orderCreatedAt!,
        cents: c.amountCents,
        stage: c.currentStageLabel,
        note: c.paused ? c.pauseNote : c.paymentReviewNote,
        shopify: c.shopifyUrl,
        invoice: c.easybillUrl,
        offer: c.offerAdminUrl,
        record: record?.case_key === c.key ? record : undefined,
      };
    })
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}
export type ExcludedCase = ReturnType<typeof excludedCases>[number];
