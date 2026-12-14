"use client";
import { useEffect, useState } from "react";
import type { review } from "@/lib/ops/dunning-call-review";
import { deadline } from "@/lib/ops/dunning-calls";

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
type List = { rows: Row[]; withheld: number; bank: string };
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
  "rounded-xl border px-4 py-2 text-sm font-semibold disabled:opacity-40";
export function Calls() {
  const [list, setList] = useState<List>();
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  const [generation, setGeneration] = useState(0);
  const [checks, setChecks] = useState<Record<string, Evidence | string>>({});
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState("");
  useEffect(() => {
    let cancelled = false;
    setList(undefined);
    setError("");
    setChecks({});
    setPreview("");
    void (async () => {
      const data = await request<List>("list");
      if (cancelled) return;
      setList(data);
      for (const row of data.rows) {
        if (cancelled) return;
        const evidence = await request<Evidence>("review", {
          key: row.key,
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
  async function act(action: string, key: string, r: Evidence) {
    if (busy) return;
    if (
      action === "court" &&
      !confirm(
        key +
          " nur vormerken und Mahnungen pausieren? Es wird kein Antrag erstellt.",
      )
    )
      return;
    if (
      action === "send" &&
      !confirm("Einmalig an " + r.to + " mit Originalrechnung senden?")
    )
      return;
    setBusy(true);
    setError("");
    setResult("");
    try {
      const data = await request<{ result: string }>(action, {
        key,
        hash: r.hash,
        note: notes[key],
        confirm: r.to,
      });
      setResult(key + " · " + data.result + " · Automatik pausiert");
      setList(
        (old) =>
          old && { ...old, rows: old.rows.filter((row) => row.key !== key) },
      );
      setPreview("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Status unklar. Nicht wiederholen.",
      );
      setChecks((old) => ({ ...old, [key]: "Status prüfen" }));
    } finally {
      setBusy(false);
    }
  }
  const done = Object.values(checks);
  return (
    <main className="min-h-screen bg-stone-100 px-4 py-8 text-stone-950">
      <div className="mx-auto max-w-5xl space-y-4">
        <a href="/ops/mahnwesen" className="text-sm underline">
          ← Mahnwesen
        </a>
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-semibold">Telefonaktion · Fabienne</h1>
            <p>
              Über zwei Monate · neueste Bestellung zuerst · ohne
              Gerichtsvorgänge
            </p>
          </div>
          <button
            className={button + " bg-white"}
            disabled={busy}
            onClick={() => setGeneration((x) => x + 1)}
          >
            Zahlungen neu abgleichen
          </button>
        </header>
        {list ? (
          <p role="status">
            {
              done.filter((r) => typeof r !== "string" && !r.risks.length)
                .length
            }{" "}
            freigegeben · {list.rows.length - done.length} in Prüfung ·{" "}
            {list.withheld +
              done.filter((r) => typeof r === "string" || r.risks.length)
                .length}{" "}
            zurückgestellt · Bankstand{" "}
            {new Date(list.bank).toLocaleString("de-DE")}
          </p>
        ) : (
          !error && <p>Prüfe Zahlungseingänge und Bestellungen …</p>
        )}
        {error && (
          <p role="alert" className="sticky top-2 bg-red-100 p-4">
            {error}
          </p>
        )}
        {result && (
          <p role="status" className="sticky top-2 bg-emerald-100 p-4">
            {result}
          </p>
        )}
        {list?.rows.map((row, i) => {
          const r = checks[row.key],
            key = row.key;
          if (!r || typeof r === "string" || r.risks.length)
            return (
              <p
                key={key}
                className="rounded-xl bg-white p-3 text-sm text-stone-600"
              >
                #{key} · {row.name} ·{" "}
                {!r
                  ? "Prüfung läuft"
                  : typeof r === "string"
                    ? r
                    : r.risks.join(", ")}{" "}
                · Kein Kontakt
                {r && typeof r !== "string" && (
                  <span className="block mt-2">{r.summary}</span>
                )}
              </p>
            );
          const disabled = busy || Date.now() >= deadline;
          return (
            <article
              key={key}
              className="space-y-4 rounded-2xl bg-white p-6 shadow-sm"
            >
              <div className="flex flex-wrap justify-between gap-2">
                <div>
                  <p className="text-sm text-stone-600">
                    {i + 1} / {list.rows.length} · #{key} ·{" "}
                    {new Date(row.date).toLocaleDateString("de-DE")} ·{" "}
                    {row.stage}
                  </p>
                  <h2 className="text-xl font-semibold">
                    {row.name}
                    {row.contact && row.contact !== row.name
                      ? " · " + row.contact
                      : ""}
                  </h2>
                </div>
                <a
                  href={row.invoice}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xl font-semibold underline"
                >
                  {(row.cents / 100).toLocaleString("de-DE", {
                    style: "currency",
                    currency: "EUR",
                  })}
                </a>
              </div>
              <div className="flex flex-wrap gap-2">
                {r.phones.length
                  ? r.phones.map((t) => (
                      <button
                        key={t}
                        disabled={disabled}
                        onClick={() => void dial(key, r, t)}
                        className={button + " bg-teal-50 text-teal-900"}
                      >
                        {t}
                      </button>
                    ))
                  : "Keine Telefonnummer gefunden"}
              </div>
              <p className="break-words">{r.emails.join(" · ")}</p>
              {!!r.hints.length && (
                <p className="break-words text-sm text-amber-900">
                  Weitere Hinweise, Zuordnung prüfen · {r.hints.join(" · ")}
                </p>
              )}
              <div className="rounded-xl bg-stone-50 p-4">
                <p>{r.summary}</p>
                <details>
                  <summary className="cursor-pointer text-sm">
                    Mailverlauf ({r.events.length})
                  </summary>
                  {r.events.map((e, j) => (
                    <p key={j} className="text-sm">
                      {e}
                    </p>
                  ))}
                </details>
                {row.notes?.map((n, j) => <p key={j}>{n.note}</p>)}
              </div>
              <textarea
                maxLength={360}
                className="w-full rounded-xl border p-3"
                aria-label={"Notiz " + key}
                placeholder="Gesprächsnotiz, z. B. Zahlung innerhalb von 24 Stunden zugesagt"
                value={notes[key] || ""}
                onChange={(e) => setNotes({ ...notes, [key]: e.target.value })}
              />
              <p className="text-xs">
                Jeder Abschluss pausiert weitere automatische Mahnungen bis zur
                manuellen Prüfung.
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
                <button
                  disabled={disabled}
                  className={button + " bg-amber-200"}
                  onClick={() => void act("court", key, r)}
                >
                  Gelber Brief · nur vormerken
                </button>
                <button
                  disabled={disabled}
                  className={button + " bg-stone-900 text-white"}
                  onClick={() => setPreview(preview === key ? "" : key)}
                >
                  E-Mail prüfen
                </button>
              </div>
              {preview === key && (
                <div className="space-y-4 rounded-xl border p-4">
                  <p>
                    An {r.to} · Originalrechnung {key}.pdf
                  </p>
                  <strong>{r.subject}</strong>
                  <p className="whitespace-pre-wrap">{r.body}</p>
                  <button
                    disabled={disabled}
                    className={button + " bg-stone-900 text-white"}
                    onClick={() => void act("send", key, r)}
                  >
                    E-Mail jetzt senden
                  </button>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </main>
  );
}
