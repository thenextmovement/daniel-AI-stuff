"use client";
import { useState } from "react";
import type { Flag, FlagRow } from "@/lib/ops/dunning-call-flags";

export type ReviewControls = {
  flags: FlagRow[] | null;
  busy: boolean;
  save: (
    key: string,
    cents: number,
    kind: Flag["kind"],
    note: string,
  ) => Promise<void>;
};
const style =
  "rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-60";
export function ReviewActions({
  caseKey,
  cents,
  controls,
  note,
  setNote,
  preview,
  onlyLetter = false,
}: {
  caseKey: string;
  cents: number;
  controls: ReviewControls;
  note: string;
  setNote: (value: string) => void;
  preview?: string;
  onlyLetter?: boolean;
}) {
  const [show, toggle] = useState(false);
  const [error, setError] = useState("");
  const rows = controls.flags?.filter((f) => f.metadata.key === caseKey) || [];
  const marked = rows.some((f) => f.metadata.kind === "letter");
  const disabled = controls.busy || !controls.flags;
  async function save(kind: Flag["kind"]) {
    if (
      kind === "letter" &&
      !confirm(
        "#" +
          caseKey +
          " für die Prüfung eines gelben Briefs vormerken? Alle Sperren bleiben bestehen. Kein Antrag, kein Versand.",
      )
    )
      return;
    setError("");
    try {
      await controls.save(caseKey, cents, kind, note);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Bitte erneut abgleichen.");
    }
  }
  return (
    <div className="space-y-2 rounded-xl bg-slate-50 p-4 text-slate-900">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={
            style + " border-amber-300 bg-amber-200 hover:bg-amber-300"
          }
          disabled={disabled || marked}
          onClick={() => void save("letter")}
        >
          {marked
            ? "✓ Gelber Brief · zur Prüfung vorgemerkt"
            : "Gelber Brief · zur Prüfung vormerken"}
        </button>
        <button
          type="button"
          className={style + " bg-white"}
          aria-expanded={show}
          onClick={() => toggle(!show)}
        >
          E-Mail-Vorschau · gesperrter Versand
        </button>
      </div>
      <p className="text-sm text-slate-600">
        Interne Prüfung vor dem nächsten Schritt. Keine Freigabe, kein Versand
        und kein Gerichtsantrag.
      </p>
      {show && (
        <div className="rounded-lg border bg-white p-3 text-sm">
          <strong>
            {preview
              ? "Entwurf · Angaben ungeprüft"
              : "Muster zur Klärung · kein Versand"}
          </strong>
          <p className="mt-2 whitespace-pre-wrap">
            {preview ||
              "Guten Tag,\\n\\nkönnen Sie uns bitte den aktuellen Stand zur Bestellung #" +
                caseKey +
                " mitteilen? Falls Sie bereits gezahlt haben, helfen uns das Zahlungsdatum und der Verwendungszweck bei der Zuordnung.\\n\\nMit freundlichen Grüßen\\nMika Zangane"}
          </p>
        </div>
      )}
      {!onlyLetter && (
        <>
          <textarea
            aria-label={"Notiz " + caseKey}
            maxLength={360}
            className="w-full rounded-lg border bg-white p-3"
            rows={2}
            placeholder="Interne Notiz oder Einwand …"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={style + " bg-white"}
              disabled={disabled || note.trim().length < 3}
              onClick={() => void save("memo")}
            >
              Notiz in OPS speichern
            </button>
            <button
              type="button"
              className={style + " bg-white"}
              disabled={disabled || note.trim().length < 3}
              onClick={() => void save("clarify")}
            >
              Zahlung / Einwand klären
            </button>
          </div>
        </>
      )}
      {!controls.flags && (
        <p role="alert">Vormerkungen nicht verfügbar. Bitte neu abgleichen.</p>
      )}
      {error && <p role="alert">{error}</p>}
      <div aria-live="polite">
        {rows.map(({ metadata: m, created_at: at }) => (
          <p className="text-sm" key={at + m.kind}>
            <b>
              {m.kind === "letter"
                ? "Gelber Brief zur Prüfung"
                : m.kind === "memo"
                  ? "Notiz"
                  : "Zahlung / Einwand klären"}
            </b>{" "}
            · {m.actor} · {new Date(at).toLocaleString("de-DE")} {m.note}
          </p>
        ))}
      </div>
    </div>
  );
}
