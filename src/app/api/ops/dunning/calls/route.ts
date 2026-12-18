import {
  callFlag,
  flagAction,
  type FlagRow,
} from "@/lib/ops/dunning-call-flags";
import { excludedCases, type ReviewRecord } from "@/lib/ops/dunning-excluded";
import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  hasOpsSession,
  isOpsPortalBypassed,
  isOpsPortalConfigured,
  resolveOpsRequestActor,
} from "@/lib/ops/auth";
import {
  listDunningDashboard,
  recordDunningPhoneCall,
  recordDunningCourtNomination,
} from "@/lib/ops/dunning";
import { applyDunningPauseAction } from "@/lib/ops/dunning-pause";
import { callQueue, deadline, invoiceBlock, invoiceCopy, reminder } from "@/lib/ops/dunning-calls";
import {
  review,
  graph,
  invoicePDF,
  digest,
} from "@/lib/ops/dunning-call-review";
import { supabaseRequest } from "@/lib/quotes/supabase-rest";

export const dynamic = "force-dynamic";
const fail = (error: string, status = 409) =>
  NextResponse.json({ error }, { status });
export async function POST(req: NextRequest) {
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (
    !host ||
    !isOpsPortalConfigured(host) ||
    (!isOpsPortalBypassed(host) &&
      (req.headers.get("origin") !== "https://" + host ||
        !(await hasOpsSession(host, req.headers))))
  )
    return fail("Bitte bei OPS anmelden", 401);
  const actor = await resolveOpsRequestActor(host, req.headers);
  if (!actor) return fail("Anmeldung fehlt", 401);
  const p = await req.json().catch(() => null);
  if (
    !p ||
    !["list", "flag", "review", "note", "hold", "court", "send", "invoicePreview", "invoiceSend"].includes(
      p.action,
    )
  )
    return fail("Aktion ungültig", 400);
  let writing = false;
  try {
    const d = await listDunningDashboard();
    const queue = callQueue(d);
    if (p.action === "list" || p.action === "flag") {
      const current = new Map(queue.rows.map((c) => [c.key, c]));
      const excluded = new Set(Object.values(queue.excluded).flat());
      for (const entry of d.cases)
        if (excluded.has(entry.key)) current.set(entry.key, entry);
      // Internal review only. Never change a pause, create a nomination or use Graph.
      if (p.action === "flag") {
        const entry = current.get(p.key);
        if (
          !entry ||
          entry.amountCents !== p.cents ||
          entry.financialStatus === "paid" ||
          entry.courtNomination ||
          entry.courtEvents.length
        )
          return fail("Fall geändert. Bitte neu abgleichen.");
        const flag = callFlag(entry, actor, p.kind, p.note);
        if (!flag) return fail("Art oder Notiz prüfen.", 400);
        await supabaseRequest(
          "workflow_audit_log",
          {
            method: "POST",
            headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
            body: JSON.stringify(flag),
          },
          { on_conflict: "id" },
        );
        const [saved] = await supabaseRequest<FlagRow[]>(
          "workflow_audit_log",
          {},
          {
            select: "created_at,metadata",
            id: "eq." + flag.id,
            action: "eq." + flagAction,
          },
        );
        if (
          !saved ||
          saved.metadata.key !== entry.key ||
          saved.metadata.orderId !== flag.metadata.orderId ||
          saved.metadata.kind !== flag.metadata.kind
        )
          return fail("Speicherung unbestätigt. Bitte neu abgleichen.");
        return NextResponse.json(saved);
      }
      const flags = await supabaseRequest<FlagRow[]>(
        "workflow_audit_log",
        {},
        {
          select: "created_at,metadata",
          action: "eq." + flagAction,
          order: "created_at.desc",
          limit: 1000,
        },
      ).catch(() => null);
      let records: ReviewRecord[] = [];
      let reviewsUnavailable = false;
      if (queue.withheld) {
        try {
          records = await supabaseRequest<ReviewRecord[]>(
            "dunning_excluded_reviews",
          );
        } catch {
          reviewsUnavailable = true;
        }
      }
      return NextResponse.json({
        ...queue,
        flags:
          flags?.filter(
            ({ metadata: m }) =>
              current.has(m.key) &&
              (current.get(m.key)?.shopifyOrderId || "") === m.orderId,
          ) ?? null,
        reviewsUnavailable,
        hidden: excludedCases(d.cases, queue.excluded, records).map((item) => {
          const c = current.get(item.key)!;
          const draft =
            c.easybillInvoiceNumber &&
            c.currency === "EUR" &&
            Date.now() < deadline
              ? reminder(c, !!c.lastSentAt)
              : null;
          return {
            ...item,
            copyBlock: reviewsUnavailable || !flags ? "Prüfdaten fehlen" :
              flags.some(({ metadata: m }) => m.key === c.key && m.orderId === c.shopifyOrderId && m.kind !== "memo")
                ? "Vormerkung prüfen" : invoiceBlock(c, item.record?.review.objection),
            history: c.phoneCalls?.filter(x => x.note.startsWith("[Telefonaktion 12/26] Rechnung erneut geschickt") ||
              x.note.startsWith("[Telefonaktion 12/26] In Gesendete Elemente bestätigt · Ihre Rechnung")),
            preview: draft ? draft.subject + "\n\n" + draft.body : undefined,
          };
        }),
        rows: queue.rows.map((c) => ({
          key: c.key,
          name: c.company || c.customerName,
          contact: c.customerName,
          date: c.orderCreatedAt,
          cents: c.amountCents,
          invoice: c.easybillUrl,
          notes: c.phoneCalls,
          stage: c.currentStageLabel,
        })),
      });
    }
    const invoice = p.action === "invoicePreview" || p.action === "invoiceSend";
    const active = queue.rows.find((x) => x.key === p.key);
    const hidden = invoice && !active && Object.values(queue.excluded).flat().includes(p.key);
    const c = active || (hidden && d.cases.find(x => x.key === p.key));
    if (!c) return fail("Fall nicht mehr verfügbar. Bitte neu abgleichen.");
    if (invoice) {
      const flags = await supabaseRequest<FlagRow[]>("workflow_audit_log", {}, {
        select: "metadata", action: "eq." + flagAction, "metadata->>key": "eq." + c.key,
        "metadata->>orderId": "eq." + c.shopifyOrderId, "metadata->>kind": "in.(letter,clarify)",
      });
      if (flags.length) return fail("Vormerkung prüfen. Versand gesperrt.");
      const records = await supabaseRequest<ReviewRecord[]>("dunning_excluded_reviews", {}, {
        case_key: "eq." + c.key, shopify_order_id: "eq." + c.shopifyOrderId,
      });
      const block = invoiceBlock(c, records[0]?.review.objection);
      if (block) return fail("Rechnungsversand gesperrt · " + block);
    }
    const copy = invoice ? invoiceCopy(c, p.address) : null;
    if (invoice && !copy) return fail("Bitte eine gültige externe Adresse eintragen.", 400);
    const evidence = await review(c, p.action === "review" && p.brief === true, copy?.to);
    const r = copy ? { ...evidence, ...copy } : evidence;
    if (p.action === "review") return NextResponse.json(r);
    if (r.phoneOnly && !["note", "hold"].includes(p.action))
      return fail(
        "Betrag ungeklärt. Nur Gesprächsnotizen und Klärung möglich.",
      );
    if ((r.hash !== p.hash && !(hidden && p.action === "invoicePreview")) || r.risks.length || Date.now() >= deadline)
      return fail("Stand geändert oder gesperrt. Neu prüfen.");
    const note = String(p.note || "").trim();
    if (
      note.length > 360 ||
      (["note", "hold"].includes(p.action) && note.length < 3)
    )
      return fail("Bitte Gesprächsnotiz prüfen.");
    const sending = p.action === "send" || p.action === "invoiceSend";
    const pdf = sending || copy ? await invoicePDF(c) : null;
    if (copy) {
      const proof = digest([r.hash, copy, pdf]);
      if (p.action === "invoicePreview")
        return NextResponse.json({ ...copy, pdf, proof, hash: r.hash }, { headers: { "Cache-Control": "no-store" } });
      if (proof !== p.proof) return fail("Rechnung oder Empfänger geändert. Vorschau erneut öffnen.");
    }
    if (sending && p.confirm !== [r.to, ...r.cc].join(", "))
      return fail("Empfänger prüfen.");

    const id = randomUUID();
    const reason =
      (
        {
          court: "Gelber Brief vorgemerkt",
          hold: "Klärung erforderlich",
          note: "Gespräch dokumentiert",
          invoiceSend: "Rechnungskopie – Versand prüfen",
          send: "Letzte Mail – Versand prüfen",
        } as Record<string, string>
      )[p.action] +
      " · " +
      note;
    const orderNumber = c.orderNumber;
    // The existing pause RPC serializes competing operators and stops scheduled stages.
    writing = true;
    const paused = await applyDunningPauseAction({
      orderNumber,
      actor,
      reason,
      action: "pause",
      pauseMode: "manual",
      pauseUntil: null,
      expectedPauseVersion: c.pauseVersion,
      expectedUpdatedAt: c.pauseUpdatedAt,
      shopifyOrderId: c.shopifyOrderId,
      currentStage: c.currentStage,
      lastSentAt: c.lastSentAt,
      idempotencyKey: "ops-dunning-pause:" + id,
    });
    if (!paused.applied || !paused.paused)
      return fail("Bereits bearbeitet oder gesperrt. Neu laden.");
    let result = reason;
    if (p.action === "court")
      await recordDunningCourtNomination({ id, actor, orderNumber });
    if (sending && pdf) {
      const api = await graph();
      const key = digest(["Telefonaktion 12/26", c.shopifyOrderId])
        .slice(0, 32)
        .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
      const reserved = await supabaseRequest<{ id: string }[]>(
        "workflow_audit_log",
        {
          method: "POST",
          headers: {
            Prefer: "resolution=ignore-duplicates,return=representation",
          },
          body: JSON.stringify({
            id: key,
            workflow_name: "OPS Mahnwesen",
            action: "ops_dunning_december_reservation",
            status: "success",
            metadata: { order_number: orderNumber, actor, subject: r.subject, recipient: r.to },
          }),
        },
        { on_conflict: "id", select: "id" },
      );
      if (
        reserved.length !== 1 ||
        reserved[0].id !== key ||
        Date.now() >= deadline
      )
        throw Error("Reservierung");
      const response = await api("sendMail", {
        message: {
          subject: r.subject,
          body: { contentType: "HTML", content: r.html },
          ccRecipients: r.cc.map((address) => ({ emailAddress: { address } })),
          toRecipients: [{ emailAddress: { address: r.to } }],
          attachments: [
            {
              "@odata.type": "#microsoft.graph.fileAttachment",
              contentType: "application/pdf",
              name: c.key + ".pdf",
              contentBytes: pdf,
            },
          ],
        },
        saveToSentItems: true,
      });
      if (response.status !== 202) throw Error("Versand");
      let confirmed = "";
      for (const ms of [1000, 2500, 5000]) {
        await new Promise((resolve) => setTimeout(resolve, ms));
        const sent = await (
          await api(
            "mailFolders/sentitems/messages?" +
              new URLSearchParams({
                $filter: "subject eq '" + r.subject.replaceAll("'", "''") + "'",
                $select:
                  "toRecipients,ccRecipients,isDraft,hasAttachments,sentDateTime",
              }),
          )
        ).json();
        const match = sent.value.find(
            (m: {
              isDraft: boolean;
              hasAttachments: boolean;
              sentDateTime: string;
              ccRecipients: { emailAddress: { address: string } }[];
              toRecipients: { emailAddress: { address: string } }[];
            }) =>
              !m.isDraft &&
              m.hasAttachments &&
              Date.parse(m.sentDateTime) > Date.now() - 120000 &&
              m.ccRecipients
                .map((x) => x.emailAddress.address.toLowerCase())
                .sort()
                .join(",") === r.cc.join(",") &&
              m.toRecipients.length === 1 &&
              m.toRecipients[0]?.emailAddress.address.toLowerCase() === r.to,
          );
        if (match) {
          confirmed = match.sentDateTime;
          break;
        }
      }
      if (!confirmed) throw Error("Gesendet nicht bestätigt");
      result = copy
        ? "Rechnung erneut geschickt · " + new Date(confirmed).toLocaleString("de-DE", {
            timeZone: "Europe/Berlin", dateStyle: "medium", timeStyle: "medium",
          }) + " Uhr · an " + r.to + " · " + r.subject + " · " + note
        : "In Gesendete Elemente bestätigt · " + r.subject + " · " + r.to + " · " + note;
    }
    const saved = await recordDunningPhoneCall({
      id: randomUUID(),
      orderNumber,
      actor,
      note: ("[Telefonaktion 12/26] " + result).slice(0, 500),
    });
    if (saved.note !== ("[Telefonaktion 12/26] " + result).slice(0, 500).trim())
      throw Error("Speicherung unbestätigt");
    return NextResponse.json({ ok: true, result, saved });
  } catch {
    if (p.action === "flag")
      return fail("Speicherung unbestätigt. Bitte neu abgleichen.", 503);
    if (writing) {
      try {
        const api = await graph();
        await api("sendMail", {
          message: {
            subject: "OPS Telefonaktion – Vorgang prüfen",
            body: {
              contentType: "Text",
              content:
                "Status zu " +
                String(p.key).slice(0, 18) +
                " unbestätigt. Bitte OPS, Pause und gesendete Nachrichten vor weiterer Bearbeitung prüfen.",
            },
            toRecipients: [
              { emailAddress: { address: "support@neontrip.de" } },
            ],
          },
          saveToSentItems: true,
        });
      } catch {
        console.error("DUNNING_CALL_ALERT_UNCONFIRMED");
      }
    }
    return fail(
      writing
        ? "Aktion unbestätigt. Nicht wiederholen. Pause und Gesendet prüfen."
        : "Abgleich unvollständig. Keine Kontaktfreigabe.",
      503,
    );
  }
}
