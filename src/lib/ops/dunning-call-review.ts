import {
  messageText,
  readable,
  mailOverview,
  signaturePhones,
  summarize,
} from "./dunning-call-brief";
import { createHash } from "node:crypto";
import { supabaseRequest } from "@/lib/quotes/supabase-rest";
import { microsoftGraphToken, requiredEnv } from "./arrival-labels/clients";
import type { DunningCaseSummary as Entry } from "./dunning";
import {
  reviewedInquiry,
  reviewedTerms,
  canClarifyByPhone,
  deliveryCheck,
  reminder,
} from "./dunning-calls";

export const digest = (v: unknown) =>
  createHash("sha256").update(JSON.stringify(v)).digest("hex");
type Address = { emailAddress?: { address?: string; name?: string } };
type Mail = {
  id: string;
  from: Address;
  toRecipients: Address[];
  ccRecipients: Address[];
  subject: string;
  sentDateTime: string;
  body: { content: string };
  isDraft: boolean;
  conversationId: string;
};
const own = (s: string) => /@(neon-?trip|daranova|dara-nova)\.de$/i.test(s);
const valid = (s: string) => /^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s);
const addr = (a?: Address) => a?.emailAddress?.address?.toLowerCase() || "";
export async function graph() {
  const box = requiredEnv("MICROSOFT_GRAPH_MAILBOX");
  if (!own(box)) throw Error("Postfach");
  const base =
    "https://graph.microsoft.com/v1.0/users/" + encodeURIComponent(box) + "/";
  const token = await microsoftGraphToken();
  return async (path: string, body?: unknown) => {
    const url = new URL(path, base);
    if (url.origin !== "https://graph.microsoft.com") throw Error("Graph");
    const r = await fetch(url, {
      headers: {
        Authorization: "Bearer " + token,
        Prefer: 'outlook.body-content-type="text"',
        "Content-Type": "application/json",
      },
      method: body ? "POST" : "GET",
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(18000),
    });
    if (!r.ok) throw Error("Postfach");
    return r;
  };
}

async function easy(path: string) {
  const r = await fetch("https://api.easybill.de/rest/v1/" + path, {
    headers: { Authorization: "Bearer " + requiredEnv("EASYBILL_API_KEY") },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error("Easybill");
  return r;
}
export async function invoicePDF(c: Entry) {
  const pdf = Buffer.from(
    await (
      await easy("documents/" + c.easybillDocumentId + "/pdf")
    ).arrayBuffer(),
  );
  if (pdf.length > 2800000 || !pdf.toString("ascii", 0, 5).startsWith("%PDF-"))
    throw Error("PDF");
  return pdf.toString("base64");
}

export async function review(c: Entry, brief = false, copyTo?: string) {
  const email = c.email?.trim().toLowerCase() || "";
  if (
    !valid(email) ||
    own(email) ||
    !/^NEONT\d+$/.test(c.key) ||
    !/^\d+$/.test(c.easybillDocumentId || "")
  )
    throw Error("Identität");
  const domain = email.split("@")[1];
  const doc = await (await easy("documents/" + c.easybillDocumentId)).json();
  const mismatch =
    Number(doc.amount) - Number(doc.paid_amount) !== c.amountCents;
  const inquiry = reviewedInquiry(c);
  const proforma = inquiry && doc.number?.startsWith("PF-");
  const due = doc.due_date || (proforma ? c.dueDate : null);
  const phoneOnly =
    inquiry ||
    (mismatch &&
      canClarifyByPhone(c, Number(doc.amount), Number(doc.paid_amount)));
  const inspectOnly =
    brief &&
    mismatch &&
    Number(doc.paid_amount) < 0 &&
    Number(doc.amount) === c.amountCents;
  if (
    String(doc.id) !== c.easybillDocumentId ||
    doc.number !== c.easybillInvoiceNumber ||
    (inquiry &&
      (mismatch ||
        doc.paid_amount !== 0 ||
        doc.cancel_id ||
        doc.is_archive ||
        Number(doc.amount) !== c.amountCents)) ||
    (proforma
      ? doc.type !== "PROFORMA_INVOICE" || doc.order_number !== "#" + c.key
      : String(doc.number).replace(/^#/, "") !== c.key ||
        doc.type !== "INVOICE") ||
    (copyTo && (doc.cancel_id || doc.is_archive)) ||
    doc.is_draft ||
    doc.paid_at ||
    doc.is_canceled ||
    doc.cancelled_at ||
    doc.currency !== "EUR" ||
    doc.paid_amount == null ||
    (mismatch && !inspectOnly && !phoneOnly) ||
    !due ||
    !(Date.parse(due) < Date.now()) ||
    !/^\d+$/.test(String(doc.customer_id))
  )
    throw Error("Saldo");
  const customer = await (await easy("customers/" + doc.customer_id)).json();
  const crm = await supabaseRequest<Record<string, unknown>[]>(
    "master_customers",
    {},
    {
      select:
        "email,original_email,billing_email,cc_emails,phone,original_phone",
      or:
        "(email.eq." +
        email +
        ",original_email.eq." +
        email +
        ",billing_email.eq." +
        email +
        ")",
    },
  );
  const [order] = await supabaseRequest<
    {
      phone: string;
      ship_address: { phone: string };
      bill_address: { phone: string };
      email: string;
      kunde_email: string;
    }[]
  >(
    "shopify_orders",
    {},
    {
      select: "phone,bill_address,ship_address,email,kunde_email",
      shopify_order_id: "eq." + c.shopifyOrderId,
    },
  );
  const emails = new Set([email]),
    phones = new Map<string, string>(),
    hints = new Set<string>();
  function phone(v: unknown) {
    const s = String(v || "").trim(),
      digits = s.replace(/\D/g, "").replace(/^00/, "").replace(/^0/, "49");
    if (/^[+\d ()\/.-]+$/.test(s) && /^\d{8,15}$/.test(digits))
      phones.set(digits, s);
  }
  for (const p of [
    c.phone,
    order?.phone,
    order?.bill_address?.phone,
    order?.ship_address?.phone,
    customer.phone_1,
    customer.phone_2,
    customer.mobile,
    ...crm.flatMap((x) => [x.phone, x.original_phone]),
  ])
    phone(p);
  for (const a of JSON.stringify([
    customer.emails,
    customer.email,
    order?.email,
    order?.kunde_email,
    crm,
  ]).match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) || [])
    if (!own(a) && valid(a)) emails.add(a.toLowerCase());
  const plans = await supabaseRequest<unknown[]>(
    "lead_followup_plans",
    {},
    {
      select: "id",
      customer_email: "eq." + email,
      contactability_status: "eq.do_not_contact",
      limit: 1,
    },
  );
  const api = await graph();
  const messages = new Map<string, Mail>();
  const company =
    c.company &&
    !/^(gmail|googlemail|web|hotmail|outlook|yahoo|icloud|gmx|t-online|aol|live|mail|protonmail|freenet)\./.test(
      domain,
    );
  for (const term of new Set([
    c.key,
    ...emails,
    ...(company ? [domain] : []),
  ])) {
    let path =
      "messages?" +
      new URLSearchParams({
        $search: '"' + term + '"',
        $top: "50",
        $select:
          "id,from,toRecipients,ccRecipients,subject,sentDateTime,body,isDraft,conversationId",
      });
    let count = 0;
    while (path) {
      const page = await (await api(path)).json();
      count += page.value.length;
      if (count >= 1000) throw Error("Suche unvollständig");
      for (const m of page.value as Mail[])
        if (!m.isDraft) messages.set(m.id, m);
      path = page["@odata.nextLink"] || "";
    }
  }
  let inquiryPhone = false;
  if (inquiry && c.key === "NEONT4581" && !phones.size) {
    for (const m of messages.values()) {
      if (
        !own(addr(m.from)) ||
        m.subject !== "Neue Anfrage (mit Design) - Google Ads" ||
        Date.parse(m.sentDateTime) !== Date.parse("2026-08-06T13:25:27Z")
      )
        continue;
      const lead = m.body.content
        .replace(/\s+/g, " ")
        .match(
          /E-Mail:\s*\|?\s*([^\s|]+)\s*\|?\s*Telefon:\s*\|?\s*([+\d ()\/.-]+)\s*\|?\s*Produkt:/i,
        );
      if (lead && lead[1].toLowerCase() === email) phone(lead[2]);
    }
    inquiryPhone = phones.size > 0;
  }
  const prior = c.pauseNote
    ?.match(/\[E-MAIL-PRUEFUNG [^\]]+\]([\s\S]*?)\[\/E-MAIL-PRUEFUNG\]/)?.[1]
    ?.trim();
  const billing = new Set<string>();
  const invoiceCopies = new Set<string>();
  for (const m of messages.values()) {
    if (
      !own(addr(m.from)) ||
      !new RegExp("^Rechnung[- ]+#?" + c.key + "(?:\\s|$)", "i").test(m.subject)
    )
      continue;
    for (const a of m.ccRecipients.map(addr)) {
      if (
        valid(a) &&
        !own(a) &&
        (emails.has(a) || (company && a.endsWith("@" + domain)))
      )
        invoiceCopies.add(a);
    }
    for (const person of m.toRecipients) {
      const a = addr(person);
      if (
        valid(a) &&
        !own(a) &&
        (emails.has(a) || (company && a.endsWith("@" + domain)))
      )
        billing.add(a);
    }
  }
  for (const a of [...billing, ...invoiceCopies]) emails.add(a);
  const threads = new Set(
    [...messages.values()]
      .filter(
        (m) =>
          m.conversationId &&
          [addr(m.from), ...m.toRecipients.map(addr)].some((a) =>
            emails.has(a),
          ) &&
          (m.subject + " " + m.body.content).toUpperCase().includes(c.key),
      )
      .map((m) => m.conversationId),
  );
  const related = [...messages.values()]
    .sort((a, b) => a.sentDateTime.localeCompare(b.sentDateTime))
    .filter((m) => {
      const people = [
        addr(m.from),
        ...m.toRecipients.map(addr),
        ...m.ccRecipients.map(addr),
      ];
      for (const a of people)
        if (company && a.endsWith("@" + domain) && valid(a) && !emails.has(a))
          hints.add(a);
      const direct =
        people.some((a) => emails.has(a)) &&
        (own(addr(m.from)) || emails.has(addr(m.from)));
      const sameThread =
        (threads.has(m.conversationId) ||
          (m.subject + " " + m.body.content)
            .toUpperCase()
            .match(/NEONT\d+/g)
            ?.includes(c.key)) &&
        !!company &&
        people.some((a) => a.endsWith("@" + domain));
      if (!direct && (sameThread || m.subject.toUpperCase().includes(c.key)))
        for (const a of people)
          if (valid(a) && !own(a) && !emails.has(a)) hints.add(a);
      return (
        direct ||
        (sameThread &&
          (own(addr(m.from)) || addr(m.from).endsWith("@" + domain)))
      );
    });
  const risks = new Set<string>(),
    events: string[] = [];
  if (inspectOnly && !phoneOnly) risks.add("Easybill-Saldo abweichend");
  const mails: {
    day: string;
    out: boolean;
    subject: string;
    text: string;
    party: string;
  }[] = [];
  const signatures = new Map<string, Set<string>>();
  const names = new Map<string, string>(),
    numbers = new Map<string, Set<string>>();
  const date = (v: string) =>
    new Date(v).toLocaleDateString("de-DE", {
      timeZone: "Europe/Berlin",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  for (const m of [...messages.values()].sort((a, b) =>
    a.sentDateTime.localeCompare(b.sentDateTime),
  )) {
    for (const a of [...m.toRecipients, ...m.ccRecipients, m.from]) {
      const address = addr(a),
        name = a.emailAddress?.name?.trim();
      if (
        name &&
        !name.includes("@") &&
        (emails.has(address) || hints.has(address))
      )
        names.set(address, name.slice(0, 100));
    }
    const from = addr(m.from);
    if (
      !own(from) &&
      (emails.has(from) || (company && from.endsWith("@" + domain)))
    ) {
      const found = numbers.get(from) ?? new Set<string>();
      for (const n of signaturePhones(m.body.content)) found.add(n);
      numbers.set(from, found);
    }
  }
  if (plans.length) risks.add("Kontaktsperre");
  const invoiceEmails: string[] =
    JSON.stringify([customer.emails, customer.email])
      .toLowerCase()
      .match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/g) || [];
  const to = [...billing].sort()[0] || email;
  const cc = [...new Set([email, ...billing, ...invoiceCopies])]
    .filter((a) => a !== to)
    .sort();
  for (const a of new Set([to, ...cc, ...(copyTo ? [copyTo] : [])])) {
    if (a === email) continue;
    const stop = await supabaseRequest<unknown[]>(
      "lead_followup_plans",
      {},
      {
        select: "id",
        customer_email: "eq." + a,
        contactability_status: "eq.do_not_contact",
        limit: 1,
      },
    );
    if (stop.length) risks.add("Kontaktsperre");
  }
  if (
    invoiceEmails.length &&
    !invoiceEmails.includes(to) &&
    !invoiceEmails.includes(email)
  )
    risks.add("Rechnungsempfänger prüfen");
  let reminders = 0;
  let paymentInquiries = 0;
  const dates: string[] = [];
  for (const m of related) {
    const out = own(addr(m.from));
    const other = m.subject.toUpperCase().match(/NEONT\d+/g);
    if (other && !other.includes(c.key)) continue;
    const content = m.body.content.split(
      /\n(?:Von:|From:|Am .+ schrieb|On .+ wrote:|--+Original)/i,
    )[0];
    const topic = m.subject + " " + content;
    if (
      out &&
      /zahlungserinnerung|freundliche Erinnerung|mahnung|zahlungsaufforderung/i.test(
        m.subject,
      ) &&
      topic.toUpperCase().includes(c.key) &&
      Date.now() - Date.parse(m.sentDateTime) < 7 * 86400000
    )
      risks.add("Kürzlich erinnert");
    if (!out && /unzustellbar|undeliverable/i.test(m.subject))
      risks.add("Zustellung prüfen");
    if (!out && !emails.has(addr(m.from))) hints.add(addr(m.from));
    if (out) {
      if (
        /mahnung|zahlungserinnerung|freundliche Erinnerung|zahlungsaufforderung/i.test(
          m.subject,
        ) &&
        topic.toUpperCase().includes(c.key)
      ) {
        reminders++;
        dates.push(date(m.sentDateTime));
      } else if (
        /^Kurze Rückfrage zu Ihrer Rechnung /i.test(m.subject) &&
        m.subject.toUpperCase().includes(c.key) &&
        /Betrag.+offen/i.test(content)
      ) {
        paymentInquiries++;
      }
      if (
        /Bevorstehendes Gerichtsverfahren/i.test(m.subject) &&
        topic.toUpperCase().includes(c.key)
      )
        risks.add("Gerichtshinweis bereits versandt");
    } else {
      for (const a of content.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) || [])
        if (valid(a) && !own(a) && !emails.has(a.toLowerCase()))
          hints.add(a.toLowerCase());
      if (
        /bezahlt|überwiesen|überweis|beglichen|gezahlt|zahlung erfolgt|zahlungsbeleg|ratenzahlung/i.test(
          topic,
        )
      )
        risks.add("Zahlungshinweis");
      if (
        // The June damage report concerns the stands before the separate August reshipment.
        !(
          inquiry &&
          c.key === "NEONT4586" &&
          Date.parse(m.sentDateTime) === Date.parse("2026-06-23T09:57:34Z") &&
          content.includes("Ständer komplett beschädigt")
        ) &&
        /reklam|widerruf|storn|widerspr|mangel|mängel|defekt|nicht erhalten|anwalt|insolven|nicht mehr kontaktieren/i.test(
          topic,
        )
      )
        risks.add("Einwand oder Kontaktsperre");
      if (
        Date.parse(m.sentDateTime) >
        Math.max(
          Date.parse(c.lastSentAt || c.invoiceDate || c.orderCreatedAt!),
          inquiry && c.key === "NEONT4586"
            ? Date.parse("2026-09-21T09:16:00Z")
            : 0,
        )
      )
        risks.add("Neue Antwort");
    }
    const party = out
      ? m.toRecipients
          .map(addr)
          .filter((a) => !own(a))
          .join(", ")
      : addr(m.from);
    const text = messageText(m.body.content);
    const day = date(m.sentDateTime);
    mails.push({ day, out, party, subject: m.subject, text });
    events.push(
      day + " · " + (out ? "An " : "Von ") + party + " · " + m.subject,
    );
  }
  const normalized = (v: string) =>
    v.replace(/\D/g, "").replace(/^00/, "").replace(/^0/, "49");
  // Prefer a labelled signature over the same number mentioned in another sender's message.
  const labelled = new Set<string>();
  for (const m of messages.values()) {
    if (!numbers.has(addr(m.from))) continue;
    const assigned = signatures.get(addr(m.from)) ?? new Set<string>();
    for (const n of signaturePhones(m.body.content, true)) {
      labelled.add(normalized(n));
      assigned.add(normalized(n));
    }
    signatures.set(addr(m.from), assigned);
  }
  const contacts = [...emails, ...hints]
    .filter((a) => valid(a) && !own(a))
    .map((a) => ({
      email: a,
      name: names.get(a) || (a === email ? c.customerName : ""),
      kind:
        a === email
          ? "Bestellung"
          : billing.has(a)
            ? "Rechnung"
            : emails.has(a)
              ? "Stammdaten"
              : numbers.has(a)
                ? "E-Mail-Kontakt"
                : "Weitere Adresse",
      phones: [...(numbers.get(a) || [])].filter(
        (n) =>
          !phones.has(normalized(n)) &&
          (!labelled.has(normalized(n)) ||
            signatures.get(a)?.has(normalized(n))),
      ),
      hint: !emails.has(a),
    }));
  for (const a of new Set([...emails, ...(copyTo ? [copyTo] : [])])) {
    const blocked = await supabaseRequest<unknown[]>(
      "followup_blacklist",
      {},
      {
        select: "id",
        or: "(email.eq." + a + ",domain.eq." + a.split("@")[1] + ")",
        limit: 1,
      },
    );
    if (blocked.length) risks.add("Kontaktsperre");
  }
  const delivery = deliveryCheck(
    c,
    [
      String(doc.text || ""),
      String(doc.text_prefix || ""),
      ...mails.map((m) =>
        inquiry && c.key === "NEONT4733" && m.out
          ? reviewedTerms(m.text)
          : m.text,
      ),
    ],
    Date.now(),
  );
  if (delivery === "check")
    risks.add("Zahlungsbedingungen und Lieferung prüfen");
  const data = {
    inquiryPhone,
    inquiry,
    phoneOnly,
    prepayment: delivery === "prepayment",
    emails: [...emails].sort(),
    phones: [...phones.values()].sort(),
    hints: [...hints].sort(),
    events,
    contacts,
    dates,
    prior,
    timeline: mails.map((m) => ({
      ...m,
      text: readable(m.text) || "Kein lesbarer Nachrichtentext",
    })),
    summary: mails.length
      ? mails.length + " E-Mails ausgewertet"
      : "Keine zugeordnete E-Mail gefunden",
    risks: [...risks],
    to,
    cc,
    ...reminder(c, reminders > 0, reminders + paymentInquiries > 1),
  };
  return {
    ...data,
    overview: brief ? mailOverview(mails) : null,
    brief: brief ? await summarize(c.key, digest([c.key, mails]), mails) : null,
    hash: digest([
      data,
      c.key,
      c.amountCents,
      doc.paid_amount,
      c.pauseSnapshotHash,
      c.easybillDocumentId,
      related.map((m) => m.id),
    ]),
  };
}
