"use client";
import { ReviewActions, type ReviewControls } from "./review-actions";
import { useState } from "react";
import type { ExcludedCase } from "@/lib/ops/dunning-excluded";

const euro = (n: number) =>
  (n / 100).toLocaleString("de-DE", { style: "currency", currency: "EUR" });
const date = (v: string) =>
  new Date(v).toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" });
function link(label: string, url?: string | null) {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (
      u.protocol !== "https:" ||
      ![
        "admin.shopify.com",
        "trello.com",
        "ops.neontrip.de",
        "c496191.easybill.de",
        "outlook.office365.com",
      ].includes(u.hostname)
    )
      return null;
  } catch {
    return null;
  }
  return (
    <a
      key={label + url}
      className="inline-block max-w-full rounded-lg border border-teal-200 bg-white px-3 py-2 text-sm font-medium text-teal-800 hover:underline"
      target="_blank"
      rel="noopener noreferrer"
      href={url}
    >
      {label} ↗
    </a>
  );
}

type Mark = { note?: string; done?: boolean };
const storage = "ops:neontrip:excluded:v1";
export function Excluded({
  invoiceAction,
  controls,
  items,
  unavailable,
}: {
  invoiceAction: (key:string) => React.ReactNode;
  controls: ReviewControls;
  items: (ExcludedCase & { preview?: string; copyBlock:string|null; history?:{note:string;at:string}[] })[];
  unavailable: boolean;
}) {
  const [query, search] = useState("");
  const [reason, filter] = useState("");
  const [todo, pending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [marks, setMarks] = useState<Record<string, Mark>>(() => {
    try {
      return JSON.parse(localStorage.getItem(storage) || "{}") || {};
    } catch {
      return {};
    }
  });
  function mark(key: string, change: Mark) {
    const next = { ...marks, [key]: { ...marks[key], ...change } };
    setMarks(next);
    try {
      localStorage.setItem(storage, JSON.stringify(next));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }
  const rows = items.filter(
    (c) =>
      (!todo || !marks[c.key]?.done) &&
      (!reason || reason === c.reason) &&
      JSON.stringify(c)
        .toLocaleLowerCase()
        .includes(query.trim().replace(/^#/, "").toLocaleLowerCase()),
  );
  return (
    <section className="space-y-4">
      <div className="rounded-2xl bg-[#172d40] p-5 text-white">
        <h2 className="text-xl font-semibold">
          Ausgeblendete Fälle · {rows.length} von {items.length}
        </h2>
        <p className="my-2 text-sm text-slate-200">
          Anrufe und Mahnmails bleiben gesperrt. Rechnungskopien sind nach Prüfung möglich. Vormerkungen und
          gespeicherte Notizen sind im Team sichtbar. Häkchen und Entwürfe
          bleiben lokal.
        </p>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <input
            type="search"
            aria-label="Fälle durchsuchen"
            className="min-w-0 flex-1 basis-64 rounded-lg bg-white p-3 text-slate-900"
            placeholder="Kunde, Nummer, Einwand oder Tag …"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select
            aria-label="Ausblendgrund"
            className="max-w-full rounded-lg bg-white p-3 text-slate-900"
            value={reason}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">Alle Gründe</option>
            {Array.from(new Set(items.map((c) => c.reason)))
              .sort()
              .map((v) => (
                <option key={v} value={v}>
                  {v} ({items.filter((c) => c.reason === v).length})
                </option>
              ))}
          </select>
          <label>
            <input
              type="checkbox"
              checked={todo}
              onChange={(e) => pending(e.target.checked)}
            />{" "}
            Nur ungeprüfte
          </label>
        </div>
      </div>
      {unavailable && (
        <p role="alert">
          Prüfliste konnte nicht geladen werden. Bitte erneut abgleichen.
        </p>
      )}
      {failed && <p role="alert">Lokales Speichern fehlgeschlagen.</p>}
      {!rows.length && <p>Keine passenden Fälle.</p>}
      {rows.map((c) => {
        const r = c.record?.review;
        return (
          <article
            key={c.key}
            className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm [overflow-wrap:anywhere] sm:p-7"
          >
            <header className="flex flex-wrap justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-teal-800">
                  #{c.key} · Bestellung vom {date(c.date)}
                </p>
                <h3 className="text-xl font-bold">{c.name}</h3>
                <p className="text-sm text-slate-600">
                  {[c.person !== c.name && c.person, c.email]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
              <div>
                <strong className="text-xl">{euro(c.cents)}</strong>
                <p className="text-sm text-slate-600">OPS-Rest · {c.stage}</p>
              </div>
            </header>
            {c.history?.map(h => <p key={h.at} className="rounded-lg bg-teal-50 p-3 break-words">
              {h.note.replace("[Telefonaktion 12/26] ", "")}
              {!h.note.includes("Rechnung erneut geschickt") && " · " + new Date(h.at).toLocaleString("de-DE")}
            </p>)}
            {c.copyBlock || !controls.flags || controls.flags.some(f => f.metadata.key === c.key && f.metadata.kind !== "memo")
              ? <p className="text-sm font-medium">Rechnung erneut schicken · gesperrt · {c.copyBlock || "Freigabe prüfen"}</p>
              : invoiceAction(c.key)}
            <ReviewActions
              controls={controls}
              caseKey={c.key}
              preview={c.preview}
              cents={c.cents}
              note={marks[c.key]?.note || ""}
              setNote={(note) => mark(c.key, { note })}
            />
            <div className="rounded-xl bg-amber-50 p-4 text-amber-950">
              <p className="text-sm">
                Ausgeblendet wegen · <strong>{c.reason}</strong>
              </p>
              {c.note && <p className="mt-1 text-sm">OPS-Vermerk · {c.note}</p>}
              {r && (
                <>
                  <h4 className="mt-2 text-lg font-semibold">{r.story[0]}</h4>
                  <p className="text-sm">
                    {r.objection} · Prüfung vom {date(c.record!.reviewed_on)}
                  </p>
                  {r.why !== c.reason && (
                    <p>
                      Damals ausgeblendet wegen „{r.why}“. Grund hat sich
                      geändert.
                    </p>
                  )}
                </>
              )}
            </div>
            {r ? (
              <div className="grid gap-5 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className="space-y-3 leading-relaxed">
                  {[
                    "Was passiert ist",
                    "Was danach geschah",
                    "Jetzt klären",
                  ].map((title, i) => (
                    <div
                      key={title}
                      className={
                        i === 2 ? "rounded-xl bg-teal-50 p-4 text-teal-950" : ""
                      }
                    >
                      <h4 className="font-semibold">{title}</h4>
                      <p>{r.story[i + 1]}</p>
                    </div>
                  ))}
                </div>
                <aside className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed">
                  <h4 className="font-semibold">
                    Prüfstand vom {date(c.record!.reviewed_on)}
                  </h4>
                  <p>{r.pause}</p>
                  <p>Shopify-Tag · {r.tag || "Kein Sperrtag dokumentiert"}</p>
                  <p className="border-t pt-3 font-semibold">{r.pay}</p>
                  <p>
                    Shopify · {r.status} · {euro(r.shop)}
                  </p>
                  <p>
                    Qonto · {r.proof || "Keine eindeutige Referenzzuordnung"}
                  </p>
                  {!!r.amount && (
                    <p>Weitere reine Betragstreffer · {r.amount}</p>
                  )}
                  <p>
                    Easybill · {r.snapshot || "Kein historischer Zahlungswert"}
                  </p>
                </aside>
              </div>
            ) : (
              <p>Für diesen Fall liegt hier noch keine Einzelprüfung vor.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {link("Shopify", r?.link || c.shopify)}
              {r?.tr.length
                ? r.tr.map((u, i) =>
                    link(
                      (r.source === "Kartentitel"
                        ? "Trello"
                        : "Trello · Anfrage") +
                        (r.tr.length > 1 ? " " + (i + 1) : ""),
                      u,
                    ),
                  )
                : link(
                    "Trello-Suche",
                    "https://trello.com/search?q=" +
                      encodeURIComponent(c.person || c.key),
                  )}
              {r?.candidates?.map((u, i) =>
                link("Mögliche Karte " + (i + 1), u),
              )}
              {link("Easybill " + (r?.inv || ""), r?.eb || c.invoice)}
              {link("Angebot", r?.offer || c.offer)}
            </div>
            {!!r?.refs.length && (
              <details>
                <summary className="cursor-pointer font-semibold">
                  Mailbelege ({r.refs.length})
                </summary>
                <div className="mt-2 grid justify-items-start gap-2">
                  {r.refs.map(([title, url]) => link(title, url))}
                </div>
              </details>
            )}
            <div className="flex flex-wrap items-center gap-3 border-t pt-4">
              <label>
                <input
                  type="checkbox"
                  checked={!!marks[c.key]?.done}
                  onChange={(e) => mark(c.key, { done: e.target.checked })}
                />{" "}
                Geprüft
              </label>
            </div>
          </article>
        );
      })}
    </section>
  );
}
