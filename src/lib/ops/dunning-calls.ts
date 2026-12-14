import type { DunningCaseSummary as Entry, DunningDashboard } from "./dunning";

export const deadline = Date.parse("2026-12-17T23:00:00Z");
const berlin = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" });
export function olderThanTwoMonths(created: string | null, now: number) {
  if (!created || !Number.isFinite(Date.parse(created))) return false;
  const [y, m, d] = berlin.format(new Date(created)).split("-").map(Number);
  const anniversary = new Date(
    Date.UTC(
      y,
      m + 1,
      Math.min(d, new Date(Date.UTC(y, m + 2, 0)).getUTCDate()),
    ),
  );
  return anniversary.toISOString().slice(0, 10) < berlin.format(now);
}
export function callQueue(d: DunningDashboard, now = Date.now()) {
  const h = d.sourceHealth;
  if (
    !(
      h.bankComplete &&
      h.bankFresh &&
      h.shopifyLive &&
      h.shopifyMirrorFresh &&
      h.intakeComplete &&
      h.intakeFresh &&
      h.historicalFresh
    )
  )
    throw Error("Abgleich unvollständig");
  const remaining = d.cases.filter(
    (c) =>
      !c.courtEvents.length &&
      !c.courtEvent &&
      !c.courtNomination &&
      c.amountCents > 0 &&
      olderThanTwoMonths(c.orderCreatedAt, now) &&
      c.state !== "closed" &&
      !["paid", "voided", "refunded"].includes(c.financialStatus),
  );
  const rows = remaining
    .filter(
      (c) =>
        ["action_required", "court_review", "scheduled"].includes(c.state) &&
        c.shopifyOrderId &&
        c.easybillDocumentId &&
        c.currency === "EUR" &&
        (c.daysOverdue || 0) > 0 &&
        !c.paused &&
        !c.stopTag &&
        !c.paymentException &&
        !c.customerReplied &&
        !c.preliminaryOnly &&
        !c.finalReminderWaiting &&
        !c.insolvencyCheck?.matchCount &&
        (!c.insolvencyCheck ||
          c.insolvencyCheck.resultCode === "no_public_notice_found") &&
        ["pending", "partially_paid"].includes(c.financialStatus) &&
        c.blockers.every((b) =>
          [
            "Nicht im aktuellen Shopify-/Easybill-Live-Kandidatenbestand",
            "Keine weitere E-Mail-Stufe vorgesehen",
            "Letzter Versandnachweis für die automatische Fortsetzung fehlt",
            "Nächste Mahnstufe ist nicht bestimmbar",
          ].includes(b),
        ) &&
        !c.phoneCalls?.some((p) => p.note.startsWith("[Telefonaktion 12/26]")),
    )
    .sort(
      (a, b) =>
        Date.parse(b.orderCreatedAt!) - Date.parse(a.orderCreatedAt!) ||
        b.key.localeCompare(a.key),
    );
  return {
    rows,
    withheld: remaining.length - rows.length,
    bank: h.bankObservedAt,
  };
}

export function reminder(c: Entry, hasReminder: boolean) {
  const subject = !hasReminder
    ? "Zahlungserinnerung zu Ihrer Rechnung " + c.orderNumber
    : "Bevorstehendes Gerichtsverfahren – Letzte Zahlungsaufforderung bis 17.12.2026 – " +
      c.orderNumber;
  const amount = (c.amountCents / 100).toLocaleString("de-DE", {
    style: "currency",
    currency: "EUR",
  });
  const body = [
    "Guten Tag,",
    (hasReminder
      ? "Trotz unserer Zahlungserinnerung ist noch ein Betrag offen. "
      : "") +
      "Für die Rechnung " +
      c.easybillInvoiceNumber +
      " sind noch " +
      amount +
      " offen." +
      (hasReminder
        ? " Bleibt die Zahlung bis zum 17.12.2026 aus, werden wir den Vorgang am Freitag, 18.12.2026, zur gerichtlichen Geltendmachung prüfen. Dadurch können Ihnen erhebliche zusätzliche Kosten entstehen."
        : " Bitte prüfen Sie die beigefügte Rechnung."),
    "Bitte überweisen Sie den offenen Betrag spätestens bis zum 17.12.2026. Die Originalrechnung finden Sie im Anhang.",
    "Empfänger: DARA NOVA GmbH\nIBAN: DE67 1001 0123 0447 0043 41\nBetrag: " +
      amount +
      "\nVerwendungszweck: " +
      c.orderNumber,
    "Falls Sie bereits bezahlt haben oder Einwände bestehen, melden Sie sich bitte umgehend bei uns, damit wir das gemeinsam klären können.",
    "Mit freundlichen Grüßen\nIhr NEONTRIP-Team\nDARA NOVA GmbH",
  ].join("\n\n");
  return { subject, body };
}

// Confirmed advance-payment terms apply only to this December phone campaign.
export function deliveryCheck(
  c: Pick<Entry, "fulfillmentStatus" | "carrierDeliveryConfirmed">,
  terms: string[],
  now: number,
) {
  if (c.fulfillmentStatus === "fulfilled" || c.carrierDeliveryConfirmed)
    return "delivered";
  if (
    now >= deadline ||
    terms.some((t) =>
      /auf\s+rechnung|(?:zahl\w*|überweis\w*|rechnung|begleich\w*|fällig).{0,55}nach\s+(?:(?:dem|der)\s+)?(?:erhalt|lieferung|zustellung|wareneingang)|zahlungsziel|nachnahme/i.test(
        t.replace(/\s+/g, " "),
      ),
    )
  )
    return "check";
  return "prepayment";
}
