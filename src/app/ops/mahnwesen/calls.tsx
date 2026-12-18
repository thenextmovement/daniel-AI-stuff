"use client";
import {
  Phone,
  Mail,
  BookOpenText,
  UsersRound,
  ArrowLeft,
  ArrowRight,
  RefreshCw,
  MessageCircle,
  ExternalLink,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Excluded } from "./excluded";
import type { ExcludedCase } from "@/lib/ops/dunning-excluded";
import {ReviewActions,type ReviewControls} from "./review-actions";
import type {FlagRow} from "@/lib/ops/dunning-call-flags";
import type { review } from "@/lib/ops/dunning-call-review";
import { deadline } from "@/lib/ops/dunning-calls";

type InvoicePreview = {
  key: string;
  to: string;
  subject: string;
  html: string;
  cc: string[];
  pdf: string;
  proof: string;
  hash: string;
};
type Evidence = Awaited<ReturnType<typeof review>>;
type Row = {
  key: string;
  name: string;
  contact: string;
  date: string;
  cents: number;
  stage: string;
  invoice: string;
  notes: { note: string }[];
};
type List = {
  rows: Row[];
  flags:FlagRow[]|null;
  hidden: (ExcludedCase & {preview?:string; copyBlock:string|null; history?:{note:string;at:string}[]})[];
  reviewsUnavailable: boolean;
  withheld: number;
  bank: string;
};
async function request<T>(
  action: string,
  fields: Record<string, unknown> = {},
): Promise<T> {
  const response = await fetch("/api/ops/dunning/calls", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...fields }),
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok) throw Error(data.error);
  return data;
}
const button =
  "rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-semibold transition-colors hover:shadow-sm disabled:cursor-not-allowed disabled:opacity-50";
export function Calls() {
  const [hidden, setHidden] = useState(false);
  const [list, setList] = useState<List>();
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [generation, setGeneration] = useState(0);
  const [checks, setChecks] = useState<Record<string, Evidence | string>>({});
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState("");
  const [copy, setCopy] = useState<InvoicePreview>();
  const previewDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    let cancelled = false;
    setList(undefined);
    setError("");
    setChecks({});
    void (async () => {
      const data = await request<List>("list");
      if (cancelled) return;
      setList(data);
      for (const row of data.rows) {
        if (cancelled) return;
        const evidence = await request<Evidence>("review", {
          key: row.key,
          brief: true,
        }).catch(() => "Abgleich unvollständig");
        if (!cancelled) setChecks((old) => ({ ...old, [row.key]: evidence }));
      }
    })().catch(() => {
      if (!cancelled)
        setError(
          "Abgleich fehlgeschlagen. Bitte neu laden und Datenquellen prüfen.",
        );
    });
    return () => {
      cancelled = true;
    };
  }, [generation]);
  async function dial(key: string, r: Evidence, t: string) {
    if (busy) return;
    setBusy(true);
    try {
      const current = await request<Evidence>("review", { key });
      if (
        current.hash !== r.hash ||
        current.risks.length ||
        Date.now() >= deadline
      )
        throw Error();
      window.location.href = "tel:" + t.replace(/[^\d+]/g, "");
    } catch {
      setChecks((old) => ({
        ...old,
        [key]: "Geänderter Stand. Bitte erneut abgleichen.",
      }));
    } finally {
      setBusy(false);
    }
  }
  async function previewCopy(key: string, hash: string | undefined, address: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult("");
    try {
      const draft = await request<InvoicePreview>("invoicePreview", {
        key, address, hash,
      });
      if (!hidden && previewDialog.current?.dataset.order !== key) return;
      setCopy({ ...draft, key });

    } catch (e) {
      setError(e instanceof Error ? e.message : "Vorschau nicht verfügbar.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (copy && previewDialog.current?.dataset.order === copy.key) previewDialog.current.showModal();
  }, [copy]);
  async function act(action: string, key: string, r: Pick<Evidence, "hash" | "to" | "cc">) {
    if (busy) return;
    if (
      action === "court" &&
      !confirm(
        key +
          " nur vormerken und Mahnungen pausieren? Es wird kein Antrag erstellt.",
      )
    )
      return;
    const invoice = action === "invoiceSend";
    if (invoice && copy?.key !== key) return;
    if (
      (action === "send" || invoice) &&
      !confirm(
        "Einmalig an " +
          r.to +
          (r.cc.length ? " (CC: " + r.cc.join(", ") + ")" : "") +
          " mit Originalrechnung senden?",
      )
    )
      return;
    setBusy(true);
    setError("");
    setResult("");
    try {
      const data = await request<{ result: string; saved:{note:string;at:string} }>(action, {
        key,
        hash: r.hash,
        ...(invoice ? { address: r.to, proof: copy?.proof } : {}),
        note: hidden ? undefined : notes[key],
        confirm: [r.to, ...r.cc].join(", "),
      });
      setResult(key + " · " + data.result + " · Automatik pausiert");
      if (hidden) {
        setList(old => old && ({ ...old, hidden: old.hidden.map(item => item.key === key
          ? { ...item, copyBlock: "Bereits verschickt", history: [data.saved, ...(item.history || [])] } : item) }));
        return;
      }
      setSelected(rows[index + 1]?.key ?? rows[index - 1]?.key ?? "");
      setList(
        (old) =>
          old && { ...old, rows: old.rows.filter((row) => row.key !== key) },
      );
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Status unklar. Nicht wiederholen.",
      );
      setChecks((old) => ({ ...old, [key]: "Status prüfen" }));
    } finally {
      if (invoice) previewDialog.current?.close();
      setBusy(false);
    }
  }
  function copyForm(key: string, hash?: string) {
    const disabled = busy || Date.now() >= deadline;
    return (
      <form
        className="mx-4 mb-5 rounded-xl border border-teal-200 bg-teal-50 p-4 md:mx-7"
        onSubmit={(event) => {
          event.preventDefault();
          const address = String(new FormData(event.currentTarget).get("address") || "");
          void previewCopy(key, hash, address);
        }}
      >
        <label className="block font-semibold" htmlFor={hidden ? "copy-address-"+key : "copy-address"}>Rechnung erneut schicken</label>
        <p className="mb-3 text-sm text-slate-700">Nur an die im Gespräch bestätigte Adresse. Ohne Mahntext und ohne CC.</p>
        <div className="flex flex-wrap gap-2">
          <input id={hidden ? "copy-address-"+key : "copy-address"} name="address" type="email" required maxLength={254}
            autoComplete="off" disabled={disabled} placeholder="buchhaltung@firma.de"
            className="min-w-0 flex-auto rounded-lg border border-slate-300 bg-white px-3 py-2" />
          <button disabled={disabled} aria-haspopup="dialog" type="submit"
            className={button + " bg-teal-800 text-white hover:bg-teal-900"}>
            Rechnung mit PDF ansehen
          </button>
        </div>
      </form>
    );
  }
  function mailDialog(key: string, mail: Evidence | InvoicePreview, draft?: InvoicePreview) {
    const disabled = busy || Date.now() >= deadline;
    return (
      <dialog
        ref={previewDialog}
        onCancel={e => { if (busy) e.preventDefault(); }}
        data-order={key}
        onClose={() => setCopy(undefined)}
        aria-labelledby="mail-title"
        className="fixed inset-0 m-auto max-h-[92dvh] w-[min(94vw,48rem)] overflow-y-auto rounded-2xl bg-white text-slate-950 shadow-xl backdrop:bg-slate-950/60"
      >
        <div className="sticky top-0 flex items-center justify-between gap-2 border-b bg-white px-5 py-3">
          <h2 id="mail-title" className="font-bold">
            {draft ? "Rechnung ohne Mahnung" : "Mahnmail"} · #{key}
          </h2>
          <button
            type="button"
            className={button}
            disabled={busy}
            onClick={() => previewDialog.current?.close()}
          >
            Schließen
          </button>
        </div>
        <div className="space-y-4 p-5 [overflow-wrap:anywhere]">
          <p>
            <b>An</b> {mail.to}
            <br />
            <b>CC</b>{" "}
            {mail.cc.join(", ") ||
              "Keine weiteren bestätigten Empfänger"}
            <br />
            Originalrechnung {key}.pdf · Mika Zangane
          </p>
          {draft && (
            <a className="block font-medium text-teal-800 underline" download={key + ".pdf"}
              href={"data:application/pdf;base64," + draft.pdf}>
              Originalrechnung aus Easybill herunterladen
            </a>
          )}
          <strong>{mail.subject}</strong>
          <iframe
            sandbox=""
            title="E-Mail-Vorschau"
            className="h-[min(52dvh,540px)] w-full rounded-lg border"
            srcDoc={mail.html}
          />
          <button
            disabled={disabled}
            className={
              button +
              " bg-slate-900 hover:bg-slate-800 text-white"
            }
            onClick={() => void act(draft ? "invoiceSend" : "send", key, mail)}
          >
            {busy
              ? "Versand wird geprüft …"
              : draft ? "Rechnung schicken" : "Mahnmail jetzt senden"}
          </button>
        </div>
      </dialog>
    );
  }
  const controls:ReviewControls={
    flags:list?.flags??null,busy,
    async save(key,cents,kind,note){
      if(busy)return;
      setBusy(true);
      try{
        const saved=await request<FlagRow>("flag",{key,cents,kind,note});
        setList(old=>old&&({...old,flags:[saved,...(old.flags||[]).filter(row=>row.created_at!==saved.created_at||row.metadata.key!==key)]}));
      }finally{setBusy(false)}
    }
  };
  const marked=controls.flags?.filter(f=>f.metadata.kind==="letter")||[];
  const rows = list?.rows || [];
  const ready = rows.filter(({ key }) => {
    const r = checks[key];
    return r && typeof r !== "string" && !r.risks.length;
  });
  const waiting = rows.filter(({ key }) => !checks[key]);
  const held = rows.filter(
    (row) => !ready.includes(row) && !waiting.includes(row),
  );
  const index = Math.max(
    0,
    rows.findIndex((row) => row.key === selected),
  );
  const row = rows[index];
  const evidence = row && checks[row.key];
  function choose(key: string) {
    setSelected(key);
  }
  function phoneOnly(item: Row) {
    const r = checks[item.key];
    return typeof r !== "string" && r?.phoneOnly;
  }
  const clarify = ready.filter(phoneOnly).length;
  function status(item: Row) {
    return waiting.includes(item)
      ? "Prüfung läuft"
      : held.includes(item)
        ? "Nicht kontaktieren"
        : phoneOnly(item)
          ? "Nur Zahlung klären"
          : "Anruf bereit";
  }
  return (
    <main className="min-h-screen bg-[#f2f5f8] px-4 py-6 text-slate-900 sm:px-7">
      <div className="mx-auto max-w-[1216px] space-y-5">
        <a
          href="/ops/mahnwesen"
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:underline"
        >
          <ArrowLeft size={16} />
          Mahnwesen
        </a>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">
              Telefonaktion{" "}
              <span className="font-normal text-slate-500">/ Fabienne</span>
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Bestellungen über zwei Monate · neueste zuerst · ohne
              Gerichtsvorgänge
            </p>
          </div>
          <div className="space-y-1.5">
            <button
              className={
                button +
                " inline-flex items-center gap-2 bg-white hover:bg-slate-50"
              }
              disabled={busy || (!list && !error)}
              onClick={() => setGeneration((x) => x + 1)}
            >
              <RefreshCw size={16} />
              Zahlungen neu abgleichen
            </button>
            {list && (
              <p className="text-center text-xs text-slate-600">
                Bankstand{" "}
                {new Date(list.bank).toLocaleString("de-DE", {
                  dateStyle: "short",
                  timeStyle: "short",
                  timeZone: "Europe/Berlin",
                })}{" "}
                Uhr
              </p>
            )}
          </div>
        </header>
        {list && <nav aria-label="Telefonlisten" className="flex gap-1 border-b border-slate-300 text-sm font-semibold">
          {[false,true].map(value=><button key={String(value)} type="button" disabled={busy} aria-pressed={hidden===value}
            className={"px-3 py-3 border-b-2 "+(hidden===value?"border-teal-700 text-teal-800":"border-transparent text-slate-600 hover:bg-white")}
            onClick={()=>setHidden(value)}>{value?"Ausgeblendet":"Anrufliste"} ({value?list.withheld:rows.length})</button>)}
        </nav>}
        {marked.length>0&&<details className="rounded-xl border border-amber-200 bg-amber-50 p-4"><summary className="cursor-pointer font-semibold">Gelber Brief · interne Prüfung ({marked.length})</summary>
          {marked.map(({metadata:m})=><p className="mt-2" key={m.key}>#{m.key} · {m.actor} {m.note}</p>)}
        </details>}
        {error && (
          <p role="alert" className="sticky top-2 rounded-xl bg-red-100 p-4">
            {error}
          </p>
        )}
        {result && (
          <p
            role="status"
            className="sticky top-2 rounded-xl bg-emerald-100 p-4"
          >
            {result}
          </p>
        )}
        {hidden && list ? <>
          <Excluded controls={controls} items={list.hidden} unavailable={list.reviewsUnavailable}
            invoiceAction={key => copyForm(key)} />
          {copy && mailDialog(copy.key, copy, copy)}
        </> : <>
        {list ? (
          <div
            role="status"
            className="flex flex-wrap gap-3 text-sm font-medium"
          >
            <span className="rounded-full bg-teal-100 px-4 py-2 text-teal-900">
              {ready.length - clarify} reguläre Anrufe
            </span>
            <span className="rounded-full bg-sky-100 px-4 py-2 text-sky-950">
              {clarify} nur telefonisch klären
            </span>
            <span className="rounded-full bg-white px-4 py-2">
              {waiting.length} in Prüfung
            </span>
            <span className="rounded-full bg-slate-200 px-4 py-2">
              {held.length} nicht kontaktieren
            </span>
          </div>
        ) : (
          !error && (
            <p role="status">Prüfe Zahlungseingänge und Bestellungen …</p>
          )
        )}
        {list && !rows.length && <p>Keine weiteren Fälle in der Liste.</p>}
        {row && (
          <nav
            aria-label="Fall wechseln"
            className="flex flex-wrap items-center justify-between gap-2"
          >
            <button
              className={button + " inline-flex items-center gap-2 bg-white"}
              disabled={busy || !index}
              onClick={() => choose(rows[index - 1].key)}
            >
              <ArrowLeft size={17} /> Zurück
            </button>
            <div className="order-last flex w-full min-w-0 items-center justify-center gap-3 sm:order-none sm:w-auto sm:flex-1">
              <strong aria-live="polite" className="shrink-0 text-sm">
                Fall {index + 1} von {rows.length}
              </strong>
              <select
                aria-label="Fall auswählen"
                value={row.key}
                disabled={busy}
                onChange={(e) => choose(e.target.value)}
                className="min-w-0 max-w-md truncate rounded-lg border border-slate-200 bg-white p-2 text-sm"
              >
                {rows.map((item) => (
                  <option key={item.key} value={item.key}>
                    {status(item)} · #{item.key} · {item.name}
                  </option>
                ))}
              </select>
            </div>
            <button
              className={button + " inline-flex items-center gap-2 bg-white"}
              disabled={busy || index === rows.length - 1}
              onClick={() => choose(rows[index + 1].key)}
            >
              Nächster Fall <ArrowRight size={17} />
            </button>
          </nav>
        )}
        {row && !ready.includes(row) && (
          <article
            key={row.key}
            className="overflow-hidden rounded-2xl bg-white shadow-sm"
          >
            <header className="bg-amber-50 p-5 text-amber-950">
              <h2 className="text-xl font-bold">
                {row.name} · #{row.key}
              </h2>
              <p className="mt-2 font-semibold">
                {!evidence
                  ? "Bitte warten, der Abgleich läuft."
                  : "Nicht kontaktieren"}
              </p>
              {typeof evidence === "string" ? (
                <p>{evidence}</p>
              ) : (
                evidence?.risks.map((reason) => (
                  <p key={reason}>
                    {reason === "Easybill-Saldo abweichend"
                      ? "Der offene Betrag in Easybill weicht von OPS ab. Bitte zuerst die Buchungen prüfen."
                      : reason}
                  </p>
                ))
              )}
            </header>
            {evidence ? <ReviewActions key={row.key} controls={controls} caseKey={row.key} preview={typeof evidence!=="string" && Date.now()<deadline?evidence.subject+"\n\n"+evidence.body:undefined} cents={row.cents} note={notes[row.key]||""} setNote={note=>setNotes({...notes,[row.key]:note})}/> :
            <button disabled className={button+" m-4 bg-amber-200"}>Gelber Brief · Abgleich läuft</button>}
            {evidence && typeof evidence !== "string" && (
              <Briefing row={row} r={evidence} disabled />
            )}
          </article>
        )}
        {row &&
          evidence &&
          typeof evidence !== "string" &&
          !evidence.risks.length &&
          (() => {
            const key = row.key,
              r = evidence;
            const draft = copy?.key === key ? copy : undefined;
            const mail = draft || r;
            const disabled = busy || Date.now() >= deadline;
            return (
              <article
                key={key}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
              >
                <header className="flex flex-wrap items-center justify-between gap-4 bg-[#172c40] p-5 text-white md:px-7">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="text-sm font-semibold text-teal-200">
                      {status(row)} · #{key}
                      {r.prepayment && " · Vorkasse – Versand nach Zahlung"}
                    </p>
                    <h2 className="my-1 text-2xl font-bold tracking-tight">
                      {row.name}
                    </h2>
                    <p className="text-sm text-slate-200">
                      Bestellt am{" "}
                      {new Date(row.date).toLocaleDateString("de-DE", {
                        timeZone: "Europe/Berlin",
                      })}{" "}
                      · {row.stage}
                    </p>
                  </div>
                  <div className="sm:text-right">
                    <p className="text-xs uppercase tracking-widest text-slate-200">
                      {r.phoneOnly
                        ? "Bestellwert · Restbetrag ungeklärt"
                        : "Noch offen"}
                    </p>
                    <p className="text-3xl font-semibold tabular-nums">
                      {(row.cents / 100).toLocaleString("de-DE", {
                        style: "currency",
                        currency: "EUR",
                      })}
                    </p>
                    <a
                      href={row.invoice}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2 text-sm text-teal-200 hover:underline"
                    >
                      Rechnung öffnen
                      <ExternalLink size={14} />
                    </a>
                  </div>
                </header>
                <div className="flex flex-wrap gap-2 p-4 md:px-7">
                    {r.phoneOnly || Date.now() >= deadline ? <ReviewActions onlyLetter preview={Date.now()<deadline?r.subject+"\n\n"+r.body:undefined} key={key} controls={controls} caseKey={key} cents={row.cents} note={notes[key]||""} setNote={note=>setNotes({...notes,[key]:note})}/> : (
                      <>
                        <button
                          disabled={disabled}
                          className={
                            button + " bg-amber-200 hover:bg-amber-300"
                          }
                          onClick={() => void act("court", key, r)}
                        >
                          Gelber Brief · nur vormerken
                        </button>
                        <button
                          disabled={disabled}
                          className={
                            button +
                            " bg-slate-900 hover:bg-slate-800 text-white"
                          }
                          type="button"
                          aria-haspopup="dialog"
                          onClick={() => previewDialog.current?.showModal()}
                        >
                          Mahnmail ansehen
                        </button>
                      </>
                    )}
                  </div>
                {!r.phoneOnly && (
                  copyForm(key, r.hash)
                )}
                {r.phoneOnly && (
                  <p className="bg-sky-50 px-6 py-4 text-sky-950">
                    <strong>Nur Zahlung klären.</strong>{" "}
                    {r.inquiry
                      ? "Der Fall wurde für eine telefonische Rückfrage einzeln geprüft."
                      : "Easybill zeigt einen negativen Zahlungsbetrag."}{" "}
                    OPS hat keinen Zahlungseingang zugeordnet. Bitte nach
                    Zahlungsdatum und Verwendungszweck fragen. Keinen Betrag
                    anmahnen. Eine interne Vormerkung ist möglich.
                  </p>
                )}
                <Briefing
                  row={row}
                  r={r}
                  disabled={disabled}
                  call={(t) => void dial(key, r, t)}
                />
                <div className="space-y-3 border-t p-5 md:px-7">
                  <label className="block font-bold" htmlFor={key}>
                    Gesprächsnotiz
                  </label>
                  <textarea
                    id={key}
                    maxLength={360}
                    className="w-full rounded-xl border p-3"
                    aria-label={"Notiz " + key}
                    placeholder="Gesprächsnotiz, z. B. Zahlung innerhalb von 24 Stunden zugesagt"
                    value={notes[key] || ""}
                    onChange={(e) =>
                      setNotes({ ...notes, [key]: e.target.value })
                    }
                  />
                  <p className="text-xs">
                    Jeder Abschluss pausiert weitere automatische Mahnungen bis
                    zur manuellen Prüfung.
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      disabled={disabled || !(notes[key]?.trim().length >= 3)}
                      className={button}
                      onClick={() => void act("note", key, r)}
                    >
                      Notiz speichern & weiter
                    </button>
                    <button
                      disabled={disabled || !(notes[key]?.trim().length >= 3)}
                      className={button}
                      onClick={() => void act("hold", key, r)}
                    >
                      Zahlung / Einwand klären
                    </button>
                  </div>
                  {!r.phoneOnly && (
                    mailDialog(key, mail, draft)
                  )}
                </div>
              </article>
            );
          })()}
        </>}
      </div>
    </main>
  );
}
function Briefing({
  r,
  row,
  call,
  disabled,
}: {
  r: Evidence;
  row: Row;
  call?: (t: string) => void;
  disabled: boolean;
}) {
  const last = [...(r.timeline || [])].reverse().find((m) => !m.out);
  const b = r.brief;
  return (
    <div className="grid gap-6 p-5 md:p-7 lg:grid-cols-[1.42fr_1fr] [overflow-wrap:anywhere]">
      <section className="min-w-0 space-y-4">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <BookOpenText size={20} className="text-teal-700" />
          Vor dem Gespräch
        </h3>
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-800">
            {b
              ? "KI-Zusammenfassung"
              : r.overview?.story
                ? "Kurzüberblick aus dem Postfach"
                : last
                  ? "Letzte Rückmeldung · " + last.day
                  : "E-Mail-Stand"}
          </p>
          <p className="leading-7">
            {b?.story ||
              r.overview?.story ||
              last?.text.slice(0, 350) ||
              (r.events.length
                ? "Keine zugeordnete Kundenantwort gefunden."
                : r.summary)}
          </p>
          {!b && !!r.events.length && (
            <p className="text-sm text-amber-800">
              Automatischer Überblick ohne KI. Details im Verlauf prüfen.
            </p>
          )}
        </div>
        <div>
          <h4 className="font-bold">
            {r.phoneOnly
              ? "Was sagt der Mailverlauf zur Zahlung?"
              : "Warum ist die Rechnung offen?"}
          </h4>
          <p className="mt-1 text-slate-700">
            {b?.reason ||
              (b
                ? "Aus den E-Mails geht kein eindeutiger Grund hervor."
                : "Grund nicht verifiziert.")}
          </p>
          {b?.quote && (
            <blockquote className="mt-2 border-l-2 border-teal-400 pl-3 text-sm">
              „{b.quote}“ · {b.source}
            </blockquote>
          )}
        </div>
        <p className="text-sm text-slate-600">
          <b>Zahlungsaufforderungen im Postfach</b>
          <br />
          {r.dates?.join(" · ") || "Keine nachgewiesen"}
        </p>
        {call && (
          <div className="rounded-xl bg-teal-50 p-4 text-teal-950">
            <h4 className="mb-1 flex items-center gap-2 font-bold">
              <MessageCircle size={17} />
              Einstieg ins Gespräch
            </h4>
            „
            {r.phoneOnly
              ? "Können Sie mir sagen, ob die Rechnung schon überwiesen wurde? Falls ja, wann und mit welchem Verwendungszweck?"
              : b?.question ||
                r.overview?.question ||
                "Ist die Rechnung bei Ihnen angekommen und gibt es dazu noch offene Fragen?"}
            “
          </div>
        )}
        {r.prior && (
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              Frühere Prüfung in OPS
            </summary>
            <p className="whitespace-pre-line text-sm">{r.prior}</p>
          </details>
        )}
        {row.notes?.map((n, j) => (
          <p key={j} className="rounded-lg bg-amber-50 p-3 text-sm">
            <b>Gesprächsnotiz</b>
            <br />
            {n.note}
          </p>
        ))}
        {!!r.timeline?.length && (
          <details>
            <summary className="cursor-pointer font-semibold text-sm text-teal-800 hover:underline">
              {r.timeline.length} E-Mails nachlesen
            </summary>
            <div className="mt-3 max-h-96 divide-y overflow-auto pr-2">
              {[...r.timeline].reverse().map((m, j) => (
                <div key={j} className="py-3 text-sm">
                  <p className="font-semibold">
                    {m.day} · {m.out ? "An " : "Von "}
                    {m.party}
                  </p>
                  <p className="mb-1 text-xs text-slate-500">{m.subject}</p>
                  <p>{m.text}</p>
                </div>
              ))}
            </div>
          </details>
        )}
      </section>
      <section className="min-w-0 rounded-xl bg-slate-50 p-5 self-start">
        <h3 className="mb-3 flex items-center gap-2 text-lg font-bold">
          <UsersRound size={20} className="text-teal-700" />
          Ansprechpartner
        </h3>
        <p className="mb-2 text-sm text-slate-600">
          {r.inquiryPhone
            ? "Rufnummer aus der Anfrage vom 06.08.2026"
            : "Rufnummern aus den Stammdaten"}
        </p>
        <div className="mb-3 flex flex-wrap gap-2">
          {r.phones.length
            ? r.phones.map((t) =>
                call ? (
                  <button
                    key={t}
                    className={
                      button +
                      " inline-flex items-center gap-2 bg-teal-700 text-white hover:bg-teal-800"
                    }
                    disabled={disabled}
                    onClick={() => call(t)}
                  >
                    <Phone size={16} />
                    {t}
                  </button>
                ) : (
                  <span key={t}>{t}</span>
                ),
              )
            : "Keine hinterlegt"}
        </div>
        {[false, true].map((h) => {
          const people = r.contacts.filter((p) => p.hint === h);
          if (!people.length) return null;
          return (
            <div key={String(h)}>
              {h && (
                <p className="mt-4 border-t pt-4 text-sm text-amber-900">
                  <b>Weitere Kontakte aus E-Mails</b>
                  <br />
                  Zuordnung prüfen. Kein automatischer Versand.
                </p>
              )}
              {people.map((p) => (
                <div
                  key={p.email}
                  className="mt-2 border-t border-slate-200 pt-2.5 text-sm"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                    <strong className="text-base">
                      {p.name ||
                        (p.kind === "Rechnung" ? "Rechnungseingang" : "")}
                    </strong>
                    <span className="text-xs font-medium text-slate-600">
                      {p.email === r.to
                        ? "Empfänger der E-Mail"
                        : r.cc.includes(p.email)
                          ? "CC"
                          : p.kind}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 select-all text-slate-700">
                    <Mail size={15} className="shrink-0" />
                    {p.email}
                  </div>
                  {p.phones.map((t) => (
                    <p
                      className="mt-1 flex items-center gap-2 font-medium"
                      key={t}
                    >
                      <Phone size={14} />
                      <span className="select-all">{t}</span>
                      <small>Aus Mail · prüfen</small>
                    </p>
                  ))}
                </div>
              ))}
            </div>
          );
        })}
      </section>
    </div>
  );
}
