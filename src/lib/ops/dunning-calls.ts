import { MIKA_INSTALLATION_SIGNATURE_HTML } from "./shipping-installation-signature";
import type { DunningCaseSummary as Entry, DunningDashboard } from "./dunning";

// Keep the individually approved callback exceptions on their original expiry.
const callbackDeadline = Date.parse("2026-12-17T23:00:00Z");
export const deadline = Date.parse("2026-12-31T23:00:00Z");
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
  const excluded: Record<string, string[]> = {};
  const rows = remaining
    .filter((c) => {
      const reason = exclusion(c, now);
      if (!reason) return true;
      (excluded[reason] ??= []).push(c.key);
      return false;
    })
    .sort(
      (a, b) =>
        Date.parse(b.orderCreatedAt!) - Date.parse(a.orderCreatedAt!) ||
        b.key.localeCompare(a.key),
    );
  return {
    rows,
    excluded,
    withheld: remaining.length - rows.length,
    bank: h.bankObservedAt,
  };
}

export function reminder(c: Entry, hasReminder: boolean, multiple = false) {
  const subject = !hasReminder
    ? "Zahlungserinnerung zu Ihrer Rechnung " + c.orderNumber
    : "Bevorstehendes Gerichtsverfahren – Letzte Zahlungsaufforderung – " +
      c.orderNumber;
  const amount = (c.amountCents / 100).toLocaleString("de-DE", {
    style: "currency",
    currency: "EUR",
  });
  const body = [
    "Guten Tag,",
    (hasReminder && multiple
      ? "Trotz unserer mehrfachen Zahlungserinnerungen sind für die Rechnung "
      : hasReminder
        ? "Trotz unserer Zahlungserinnerung sind für die Rechnung "
        : "Für die Rechnung ") +
      c.easybillInvoiceNumber +
      (hasReminder ? " noch " : " sind noch ") +
      amount +
      " offen." +
      (hasReminder
        ? "\n\nBitte nutzen Sie diese letzte Gelegenheit, die Sache direkt mit uns zu klären. Am nächsten Werktag prüfen wir die Übergabe an ein Inkassounternehmen oder die gerichtliche Geltendmachung, sofern wir bis dahin weder eine Zahlung noch eine Rückmeldung von Ihnen erhalten haben. Dadurch können Ihnen erhebliche zusätzliche Kosten entstehen, etwa Gerichtskosten, Anwaltskosten und bei einer späteren Zwangsvollstreckung auch Gerichtsvollzieherkosten."
        : " Bitte prüfen Sie die beigefügte Rechnung."),
    (hasReminder
      ? "Wir möchten diesen Schritt gerne vermeiden und bitten Sie daher, den offenen Betrag sofort zu überweisen und uns möglichst einen Zahlungsnachweis per E-Mail zu senden."
      : "Bitte überweisen Sie den offenen Betrag umgehend.") +
      " Die Originalrechnung finden Sie im Anhang.",
    "Empfänger: DARA NOVA GmbH\nIBAN: DE67 1001 0123 0447 0043 41\nBetrag: " +
      amount +
      "\nVerwendungszweck: " +
      c.orderNumber,
    "Falls Sie bereits bezahlt haben oder Einwände bestehen, melden Sie sich bitte umgehend bei uns, damit wir das gemeinsam klären können. Sie erreichen mich telefonisch unter +49 211 54257240 oder per Antwort auf diese E-Mail.",
    "Mit freundlichen Grüßen\nMika Zangane\nDARA NOVA GmbH",
  ].join("\n\n");
  return formatMail(subject, body);
}

export function invoiceCopy(c: Entry, address: unknown) {
  const to = typeof address === "string" ? address.trim().toLowerCase() : "";
  if (
    to.length > 254 ||
    !/^(?=.{1,64}@)[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(to) ||
    /@(neon-?trip|dara-?nova)\.de$/.test(to)
  ) return null;
  const mail = formatMail("Ihre Rechnung " + c.easybillInvoiceNumber, [
    "Guten Tag,",
    "wie besprochen erhalten Sie Ihre Rechnung im Anhang. Bitte überweisen Sie den offenen Betrag umgehend.",
    "Bei Fragen erreichen Sie mich unter +49 211 54257240 oder per Antwort auf diese E-Mail.",
    "Mit freundlichen Grüßen\nMika Zangane\nDARA NOVA GmbH",
  ].join("\n\n"));
  return { ...mail, to, cc: [] as string[] };
}

function formatMail(subject: string, body: string) {
  const html =
    body
      .split("\n\n")
      .map(
        (p) =>
          '<p style="font:15px/1.5 Arial,sans-serif;margin:0 0 16px">' +
          p
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll("\n", "<br>") +
          "</p>",
      )
      .join("") + MIKA_INSTALLATION_SIGNATURE_HTML;
  return { subject, body, html };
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

// The conditional in our acknowledgement does not itself grant deferred payment.
export function reviewedTerms(text: string) {
  return text
    .replace(/\s+/g, " ")
    .replace(
      "Zahlbar sofort. Falls wir Ihnen schriftlich eine Zahlung nach Zustellung bestätigt haben, gilt stattdessen diese Vereinbarung.",
      "Zahlbar sofort.",
    );
}

// Individually reviewed on 14 Dec. Only for phone clarification in this campaign.
const callbacks: Record<string, [string, string, string, number, number]> = {
  NEONT4581: ["8439288856843", "3645119203", "#NEONT4581", 134232, 2],
  NEONT4586: ["8442136297739", "3647234356", "#NEONT4586", 4760, 0],
  NEONT4705: ["8527572336907", "3682069637", "PF-NEONT4705-1", 161483, 0],
  NEONT4733: ["8557073563915", "3691838145", "PF-NEONT4733", 117572, 0],
};
export function reviewedInquiry(c: Entry, now = Date.now()) {
  const match = callbacks[c.key];
  if (!match || now >= callbackDeadline || !c.preliminaryOnly) return false;
  const [order, doc, number, amount, version] = match;
  const final = c.key === "NEONT4581";
  const expected = final
    ? [
        "Automatik ausgeschlossen: final_stage_review",
        "Keine weitere E-Mail-Stufe vorgesehen",
      ]
    : [
        "Versand blockiert: Bestandskundenschutz: bezahlter Vorauftrag derselben Firma",
        "Automatischer Versand blockiert; letzten Prüfgrund prüfen",
      ];
  return (
    c.shopifyOrderId === order &&
    c.easybillDocumentId === doc &&
    c.easybillInvoiceNumber === number &&
    c.amountCents === amount &&
    c.orderTotalCents === amount &&
    c.pauseVersion === version &&
    c.state === (final ? "court_review" : "data_issue") &&
    c.blockers.length === expected.length &&
    expected.every((b) => c.blockers.includes(b)) &&
    c.financialStatus === "pending" &&
    c.bankPaymentsCents === 0 &&
    c.reviewedPaymentCents === 0 &&
    !c.lastBankPaymentAt &&
    !c.paymentReviewNote
  );
}
export function invoiceBlock(c: Entry, objection?: string) {
  if (objection && objection !== "Kein ausdrückliches Bestreiten der Forderung dokumentiert")
    return "Einwand prüfen";
  if (c.financialStatus !== "pending" || c.bankPaymentsCents || c.reviewedPaymentCents || c.lastBankPaymentAt)
    return "Zahlungsstand prüfen";
  return exclusion(c, Date.now(), true);
}

function exclusion(c: Entry, now: number, copy = false) {
  if (c.stopTag)
    return c.blockers.some(
      (b) => b.includes("Shopify-Tag") && b.includes("Inkasso"),
    )
      ? "Inkasso in Shopify vermerkt"
      : "Kontaktsperre in Shopify";
  if (c.paused || c.state === "paused") return "In OPS pausiert";
  if (
    c.insolvencyCheck?.matchCount ||
    (c.insolvencyCheck &&
      c.insolvencyCheck.resultCode !== "no_public_notice_found")
  )
    return "Insolvenzprüfung klären";
  if (
    c.paymentException ||
    c.blockers.some((b) => /Zahlungszuordnung|Mögliche Zahlung/.test(b))
  )
    return "Zahlung oder Teilzahlung zuordnen";
  if (c.customerReplied) return "Kundenantwort prüfen";
  const inquiry = reviewedInquiry(c, now);
  if (c.preliminaryOnly && !inquiry && (!copy || c.blockers.some(b => b.includes("Bestandskundenschutz"))))
    return c.blockers.some((b) => b.includes("Bestandskundenschutz"))
      ? "Bestandskundenschutz"
      : "Mahnstufe manuell prüfen";
  if (!c.easybillDocumentId) return "Easybill-Beleg fehlt";
  if (!c.shopifyOrderId || c.currency !== "EUR")
    return "Bestellung oder Währung prüfen";
  if (!((c.daysOverdue || 0) > 0) || (!copy && c.finalReminderWaiting))
    return "Frist noch offen oder Fälligkeit unklar";
  if (c.phoneCalls?.some((p) => p.note.startsWith("[Telefonaktion 12/26]")))
    return "In dieser Telefonaktion bearbeitet";
  if (inquiry) return copy ? "Nur telefonische Klärung" : null;
  if (
    !(copy && ["data_issue", "final_wait"].includes(c.state)) &&
    !["action_required", "court_review", "scheduled"].includes(c.state) ||
    !["pending", "partially_paid"].includes(c.financialStatus) ||
    !c.blockers.every((b) =>
      [
        "Nicht im aktuellen Shopify-/Easybill-Live-Kandidatenbestand",
        "Keine weitere E-Mail-Stufe vorgesehen",
        "Letzter Versandnachweis für die automatische Fortsetzung fehlt",
        "Nächste Mahnstufe ist nicht bestimmbar",
        ...(copy ? [
          "Automatik ausgeschlossen: final_stage_review",
          "Nächste Stufe ist noch nicht fällig",
          "Fälligkeit der nächsten Stufe ist nicht belegbar",
          "Versanddatum der letzten Mahnung fehlt",
          "Alt- und Neuverlauf haben unterschiedliche Mahnstufen",
        ] : []),
      ].includes(b),
    )
  )
    return "Status im Mahnwesen prüfen";
  return null;
}

export function canClarifyByPhone(c: Entry, amount: number, paid: number) {
  return (
    Number.isSafeInteger(paid) &&
    paid < 0 &&
    amount === c.amountCents &&
    amount === c.orderTotalCents &&
    c.financialStatus === "pending" &&
    c.bankPaymentsCents === 0 &&
    c.reviewedPaymentCents === 0 &&
    !c.lastBankPaymentAt &&
    !c.paymentReviewNote
  );
}
