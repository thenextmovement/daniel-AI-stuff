"use client";

import { useState } from "react";
import { ArrowRight, Eye, EyeOff, LockKeyhole, ShieldCheck, UserRound } from "lucide-react";
import { OpsAppSwitcher, type OpsAppKey } from "./ops-app-switcher";

type OpsLoginCardProps = {
  title: string;
  eyebrow?: string;
  description?: string;
  activeApp?: OpsAppKey;
  operatorName?: string;
  password: string;
  error?: string | null;
  buttonLabel?: string;
  onOperatorNameChange?: (value: string) => void;
  showOperatorName?: boolean;
  compact?: boolean;
  onPasswordChange: (value: string) => void;
  onSubmit: () => void | Promise<void>;
};

export function OpsLoginCard({
  title,
  eyebrow = "NEONTRIP Ops",
  description = "Melde dich mit deinem internen Zugang an. Die Sitzung wird als sicherer Cookie gespeichert.",
  activeApp = "records",
  operatorName = "",
  password,
  error,
  buttonLabel = "Anmelden",
  onOperatorNameChange = () => {},
  showOperatorName = true,
  compact = false,
  onPasswordChange,
  onSubmit,
}: OpsLoginCardProps) {
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  return (
    <div className="min-h-screen bg-[#f7f4ef] px-6 py-10 text-stone-950">
      <div className={`mx-auto flex w-full items-center justify-center ${compact ? "min-h-[calc(100vh-5rem)] max-w-xl" : "min-h-[calc(100vh-5rem)] max-w-6xl"}`}>
        <div className={`grid min-w-0 w-full overflow-hidden rounded-[2rem] border border-black/10 bg-white shadow-2xl shadow-stone-900/10 ${compact ? "" : "lg:grid-cols-[0.9fr_1.1fr]"}`}>
          {!compact && <div className="hidden bg-stone-950 p-10 text-white lg:flex lg:flex-col lg:justify-between">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-medium text-stone-200">
                <ShieldCheck className="h-4 w-4" />
                Interner Bereich
              </div>
              <h1 className="mt-8 text-4xl font-semibold tracking-tight">NEONTRIP Kommandozentrale</h1>
              <p className="mt-5 max-w-sm text-sm leading-7 text-stone-300">
                Kundenakte, Company Brain, Anrufe, Aufgaben, Angebote, Produktion, Versand und Wareneingang bleiben geschützt. Änderungen werden serverseitig geprüft und protokolliert.
              </p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-stone-300">
              Zugriff nur für interne Nutzung. Teile Zugangsdaten nicht außerhalb des Teams.
            </div>
          </div>}

          <form
            className={compact ? "min-w-0 p-8 sm:p-12" : "min-w-0 p-7 sm:p-10"}
            onSubmit={(event) => {
              event.preventDefault();
              void onSubmit();
            }}
          >
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-stone-400">{compact ? "NEONTRIP Telefonie" : eyebrow}</p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h2>
            <p className="mt-4 max-w-xl text-sm leading-7 text-stone-600">{description}</p>
            {!compact && <div className="mt-5 min-w-0">
              <OpsAppSwitcher active={activeApp} tone="light" />
            </div>}

            <div className="mt-8 grid gap-4">
              {showOperatorName ? <label className="grid gap-2">
                <span className="text-sm font-medium text-stone-800">Name</span>
                <span className="relative block">
                  <UserRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    value={operatorName}
                    onChange={(event) => onOperatorNameChange(event.target.value)}
                    className="h-12 w-full rounded-2xl border border-stone-300 bg-white pl-11 pr-4 text-sm outline-none transition placeholder:text-stone-400 focus:border-stone-950"
                    placeholder="Dein Name"
                    autoComplete="username"
                  />
                </span>
              </label> : null}

              <div className="grid gap-2">
                <label htmlFor="ops-password" className="text-sm font-medium text-stone-800">
                  Passwort
                </label>
                <span className="relative block">
                  <LockKeyhole className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                  <input
                    id="ops-password"
                    value={password}
                    onChange={(event) => onPasswordChange(event.target.value)}
                    className="h-12 w-full rounded-2xl border border-stone-300 bg-white pl-11 pr-12 text-sm outline-none transition placeholder:text-stone-400 focus:border-stone-950"
                    placeholder="Internes Passwort"
                    type={isPasswordVisible ? "text" : "password"}
                    autoComplete="current-password"
                  />
                  <button
                    type="button"
                    onClick={() => setIsPasswordVisible((visible) => !visible)}
                    className="absolute right-2 top-1/2 inline-flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-xl text-stone-500 transition hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-950 focus-visible:ring-offset-2"
                    aria-label={isPasswordVisible ? "Passwort verbergen" : "Passwort anzeigen"}
                    aria-pressed={isPasswordVisible}
                  >
                    {isPasswordVisible ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </span>
              </div>
            </div>

            {error ? <p className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}

            <button
              type="submit"
              className="mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-2xl bg-stone-950 px-5 text-sm font-medium text-white transition hover:bg-stone-800"
            >
              {buttonLabel}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
