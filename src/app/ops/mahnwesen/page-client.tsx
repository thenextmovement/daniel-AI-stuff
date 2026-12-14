"use client";
import { Calls } from "./calls";

import { nominationBlockers, courtNominationConfirmation } from "@/lib/ops/dunning-court-nomination";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
  type SetStateAction,
} from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  CirclePause,
  Clock3,
  ExternalLink,
  FileWarning,
  Filter,
  Gavel,
  MailCheck,
  MessageSquareReply,
  Phone,
  Play,
  ReceiptText,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  Truck,
  WalletCards,
  X,
} from "lucide-react";
import { OpsLoginCard } from "../ops-login-card";
import { OpsPageHeader } from "../ops-page-header";
import {
  OpsPageIntro,
  OpsStatCard,
  opsPageContainerClass,
  opsPageShellClass,
} from "../ops-design";
import type {
  DunningActionPreview,
  DunningCaseDetail,
  DunningCaseState,
  DunningCaseSummary,
  DunningDashboard,
} from "@/lib/ops/dunning";
import type { DunningCourtApplicationPreview } from "@/lib/ops/dunning-court-application";
import type {
  DunningCourtProfile,
  DunningCourtRepresentative,
} from "@/lib/ops/dunning-court";
import {
  DUNNING_CASE_STATE_LABELS,
  DUNNING_COURT_EVENT_LABELS,
} from "@/lib/ops/dunning-status";
import {
  hasCreatedDunningCourtApplication,
  matchesDunningBlockFilter,
  type DunningBlockFilter,
  matchesDunningOrderAge,
  matchesDunningOrderYear,
  matchesDunningStage,
  matchesDunningStatus,
  type DunningOrderAgeFilter,
  type DunningOrderYearFilter,
  type DunningStageFilter,
  type DunningStatusFilter,
} from "@/lib/ops/dunning-filter";
import {
  sortDunningCases,
  type DunningCaseSort,
} from "@/lib/ops/dunning-sort";

import { dunningPauseUntil, courtPreparationBlockers } from "@/lib/ops/dunning-operator-actions";

type Filters = {
  query: string;
  status: DunningStatusFilter;
  stage: DunningStageFilter;
  orderAge: DunningOrderAgeFilter;
  orderYear: DunningOrderYearFilter;
  hideCreatedCourtApplications: boolean;
  hideBlocked: boolean;
  blockFilter: DunningBlockFilter;
  hideCourtNominations: boolean;
  delivery: "all" | "fulfilled" | "tracking" | "delivered" | "evidence_missing";
  insolvency: "all" | "pending" | "checked" | "notice" | "review" | "failed";
  sort: DunningCaseSort;
};

const INITIAL_FILTERS: Filters = {
  query: "",
  status: "all",
  stage: "all",
  orderAge: "all",
  orderYear: "all",
  hideCreatedCourtApplications: true,
  hideBlocked: true,
  blockFilter: "all",
  hideCourtNominations: true,
  delivery: "all",
  insolvency: "all",
  sort: "overdue_asc",
};

function normalizedSearchValue(value: unknown) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("de-DE")
    .replace(/\s+/g, " ")
    .trim();
}

function caseMatchesQuery(entry: DunningCaseSummary, query: string) {
  const normalizedQuery = normalizedSearchValue(query);
  if (!normalizedQuery) return true;
  const corpus = normalizedSearchValue(
    [
      entry.orderNumber,
      entry.shopifyOrderId,
      entry.easybillInvoiceNumber,
      entry.easybillDocumentId,
      entry.customerName,
      entry.company,
      entry.email,
      entry.phone,
      entry.amountCents / 100,
      ...entry.shipments.flatMap((shipment) => [
        shipment.carrier,
        shipment.trackingNumber,
      ]),
      ...entry.courtEvents.flatMap((event) => [
        event.eventLabel,
        event.occurredOn,
        event.sourceReference,
      ]),
    ]
      .filter((value) => value !== null && value !== undefined)
      .join(" "),
  );
  const phoneDigits = String(entry.phone || "").replace(/\D/g, "");
  return normalizedQuery
    .split(" ")
    .filter(Boolean)
    .every((term) => {
      if (corpus.includes(term)) return true;
      const digits = term.replace(/\D/g, "");
      return digits.length >= 3 && phoneDigits.includes(digits);
    });
}

const stateTone: Record<DunningCaseState, string> = {
  action_required: "border-rose-200 bg-rose-50 text-rose-800",
  scheduled: "border-sky-200 bg-sky-50 text-sky-800",
  final_wait: "border-indigo-200 bg-indigo-50 text-indigo-800",
  reply_received: "border-amber-200 bg-amber-50 text-amber-900",
  paused: "border-stone-300 bg-stone-100 text-stone-700",
  court_review: "border-violet-200 bg-violet-50 text-violet-800",
  data_issue: "border-orange-200 bg-orange-50 text-orange-800",
  closed: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

function money(cents: number, currency = "EUR") {
  return new Intl.NumberFormat("de-DE", { style: "currency", currency }).format(
    Number(cents || 0) / 100,
  );
}

function dateLabel(value: string | null, withTime = false) {
  if (!value) return "Nicht belegt";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Nicht belegt";
  return new Intl.DateTimeFormat(
    "de-DE",
    withTime
      ? { dateStyle: "medium", timeStyle: "short" }
      : { dateStyle: "medium" },
  ).format(date);
}

function relativeDue(entry: DunningCaseSummary) {
  if (entry.daysOverdue === null)
    return entry.scheduledAt
      ? `Nächste Stufe ${dateLabel(entry.scheduledAt)}`
      : "Keine belegte Fälligkeit";
  if (entry.daysOverdue < 0)
    return `Fällig in ${Math.abs(entry.daysOverdue)} Tagen`;
  if (entry.daysOverdue === 0) return "Heute fällig";
  return `${entry.daysOverdue} Tage überfällig`;
}

function OrderLinks({ entry }: { entry: DunningCaseSummary }) {
  return <div className="grid justify-items-start gap-1">
    {entry.shopifyUrl ? <a href={entry.shopifyUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-stone-950 underline-offset-4 hover:underline" title="Bestellung in Shopify öffnen">{entry.orderNumber}</a> : <span className="font-semibold text-stone-950">{entry.orderNumber}</span>}
  </div>;
}

function OfferLink({ entry }: { entry: DunningCaseSummary }) {
  const href = entry.offerAdminUrl || entry.offerUrl;
  const label = entry.offerNumber ? `Angebot ${entry.offerNumber}` : "Angebot (Nummer fehlt)";
  return <p className="mt-1 text-xs text-stone-600">
    {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">{label}</a>
      : <span className="text-stone-400">{entry.offerNumber ? `${label} – Link fehlt` : "Kein Angebot zugeordnet"}</span>}
  </p>;
}

function applyFilters(cases: DunningCaseSummary[], filters: Filters) {
  const visible = cases.filter((entry) => {
    if (filters.hideCourtNominations && entry.courtNomination) return false;
    if (!matchesDunningBlockFilter(entry, filters.blockFilter, filters.hideBlocked)) return false;
    if (!caseMatchesQuery(entry, filters.query)) return false;
    if (!matchesDunningStatus(entry, filters.status)) return false;
    if (!matchesDunningStage(entry.currentStage, filters.stage)) return false;
    if (!matchesDunningOrderAge(entry.orderCreatedAt, filters.orderAge))
      return false;
    if (!matchesDunningOrderYear(entry.orderCreatedAt, filters.orderYear))
      return false;
    if (
      filters.hideCreatedCourtApplications &&
      hasCreatedDunningCourtApplication(entry.courtEvents)
    )
      return false;
    if (
      filters.delivery === "fulfilled" &&
      entry.fulfillmentStatus.toLowerCase() !== "fulfilled"
    )
      return false;
    if (filters.delivery === "tracking" && !entry.hasTracking) return false;
    if (filters.delivery === "delivered" && !entry.carrierDeliveryConfirmed)
      return false;
    if (
      filters.delivery === "evidence_missing" &&
      (entry.fulfillmentStatus.toLowerCase() !== "fulfilled" ||
        entry.carrierDeliveryConfirmed)
    )
      return false;
    if (filters.insolvency !== "all") {
      const check = entry.insolvencyCheck;
      const pending =
        entry.courtReview &&
        (!check || check.status === "checking" || check.status === "retryable");
      if (filters.insolvency === "pending" && !pending) return false;
      if (
        filters.insolvency === "checked" &&
        !(
          check?.status === "completed" &&
          check.resultCode === "no_public_notice_found"
        )
      )
        return false;
      if (
        filters.insolvency === "notice" &&
        check?.resultCode !== "public_notice_found"
      )
        return false;
      if (
        filters.insolvency === "review" &&
        !["ambiguous_match", "identity_incomplete"].includes(
          check?.resultCode || "",
        )
      )
        return false;
      if (
        filters.insolvency === "failed" &&
        !check?.status.match(/^(retryable|failed_final)$/)
      )
        return false;
    }
    return true;
  });
  return sortDunningCases(visible, filters.sort);
}

function SelectField({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <label className="grid min-w-0 gap-1.5 text-xs font-semibold text-stone-600">
      <span>{label}</span>
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 min-w-0 rounded-xl border border-stone-200 bg-white px-3 text-sm font-normal text-stone-800 outline-none focus:border-[#fa31a2] focus:ring-2 focus:ring-[#fa31a2]/15"
      >
        {children}
      </select>
    </label>
  );
}

function StatusBadge({ entry }: { entry: DunningCaseSummary }) {
  if (entry.state === "court_review" && entry.courtEvent)
    return <CourtStatusBadge entry={entry} />;
  return (
    <span
      className={`inline-flex w-fit items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${stateTone[entry.state]}`}
    >
      {entry.stateLabel}
    </span>
  );
}

function InsolvencyCheckButton({
  entry,
  onOpen,
}: {
  entry: DunningCaseSummary;
  onOpen?: (entry: DunningCaseSummary) => void;
}) {
  const check = entry.insolvencyCheck;
  if (!entry.courtReview && !check) return null;
  let label = "Prüfung ausstehend";
  let tone = "border-stone-300 bg-stone-50 text-stone-700";
  if (check?.status === "checking") label = "Prüfung läuft";
  else if (check?.status === "retryable") {
    label = "Wiederholung geplant";
    tone = "border-amber-200 bg-amber-50 text-amber-900";
  } else if (check?.status === "failed_final") {
    label = "Prüfung fehlgeschlagen";
    tone = "border-rose-200 bg-rose-50 text-rose-800";
  } else if (check?.resultCode === "public_notice_found") {
    label = "Insolvenzhinweis";
    tone = "border-rose-300 bg-rose-50 text-rose-900";
  } else if (check?.resultCode === "ambiguous_match") {
    label = "Treffer prüfen";
    tone = "border-amber-300 bg-amber-50 text-amber-900";
  } else if (check?.resultCode === "identity_incomplete") {
    label = "Schuldnerdaten fehlen";
    tone = "border-orange-300 bg-orange-50 text-orange-900";
  } else if (check?.resultCode === "no_public_notice_found") {
    label = "Daten geprüft";
    tone = "border-emerald-300 bg-emerald-50 text-emerald-800";
  }
  return (
    <button
      type="button"
      disabled={!check || !onOpen}
      onClick={(event) => {
        event.stopPropagation();
        if (check && onOpen) onOpen(entry);
      }}
      className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${tone} disabled:cursor-default`}
    >
      {check?.resultCode === "public_notice_found" ? (
        <AlertTriangle className="h-3.5 w-3.5" />
      ) : (
        <CheckCircle2 className="h-3.5 w-3.5" />
      )}
      {label}
    </button>
  );
}

function StageBadge({ entry }: { entry: DunningCaseSummary }) {
  return (
    <div>
      <span className="inline-flex rounded-lg bg-stone-950 px-2.5 py-1 text-xs font-semibold text-white">
        Stufe {entry.currentStage}
      </span>
      <p className="mt-1 max-w-[15rem] text-xs leading-4 text-stone-500">
        {entry.currentStageLabel}
      </p>
    </div>
  );
}

function CourtStatusBadge({ entry }: { entry: DunningCaseSummary }) {
  const event = entry.courtEvent;
  if (!event) return null;
  const isDraft = event.eventType === "application_draft_created";
  const tone = isDraft
    ? "border-amber-200 bg-amber-50 text-amber-900"
    : "border-violet-200 bg-violet-50 text-violet-900";
  return (
    <div className="max-w-[16rem]">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${tone}`}
      >
        <Gavel className="h-3.5 w-3.5 shrink-0" />
        {event.eventLabel}
      </span>
      <p className="mt-1 text-xs font-semibold text-stone-700">
        {dateLabel(event.occurredOn)}
      </p>
      {isDraft ? (
        <p className="mt-1 text-xs leading-4 text-amber-800">
          Noch nicht beim Gericht eingereicht
        </p>
      ) : null}
    </div>
  );
}

function FilterPanel({
  filters,
  setFilters,
  count,
  openCount,
  total,
}: {
  filters: Filters;
  setFilters: Dispatch<SetStateAction<Filters>>;
  count: number;
  openCount: number;
  total: number;
}) {
  const update = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));
  const advancedCount = [
    filters.status !== "all",
    filters.stage !== "all",
    filters.orderAge !== "all",
    filters.orderYear !== "all",
    filters.hideCreatedCourtApplications,
    filters.hideCourtNominations,
    filters.blockFilter !== "all" || filters.hideBlocked,
    filters.delivery !== "all",
    filters.insolvency !== "all",
  ].filter(Boolean).length;
  return (
    <section
      aria-label="Mahnfälle filtern"
      className="overflow-hidden rounded-[22px] border border-[#ded8d0] bg-[#fffdf9] shadow-[0_16px_44px_rgba(20,16,12,0.05)]"
    >
      <div className="flex flex-col gap-3 p-4 lg:flex-row lg:items-end">
        <label className="grid min-w-0 flex-1 gap-1.5 text-xs font-semibold text-stone-600">
          <span>Suche</span>
          <span className="relative block">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-stone-400" />
            <input
              value={filters.query}
              onChange={(event) => update("query", event.target.value)}
              placeholder="Name, Firma, E-Mail, Telefon, Bestellung, Rechnung oder Sendungsnummer"
              className="h-10 w-full rounded-xl border border-stone-200 bg-white pl-10 pr-3 text-sm font-normal text-stone-800 outline-none placeholder:text-stone-400 focus:border-[#fa31a2] focus:ring-2 focus:ring-[#fa31a2]/15"
            />
          </span>
        </label>
        <div className="w-full lg:w-[19rem]">
          <SelectField
            label="Sortieren"
            value={filters.sort}
            onChange={(value) => update("sort", value as DunningCaseSort)}
          >
            <option value="priority">Empfohlen: Priorität</option>
            <optgroup label="Offener Betrag">
              <option value="amount_desc">Höchster Betrag zuerst</option>
              <option value="amount_asc">Niedrigster Betrag zuerst</option>
            </optgroup>
            <optgroup label="Mahnstufe">
              <option value="stage_desc">Höchste Mahnstufe zuerst</option>
              <option value="stage_asc">Niedrigste Mahnstufe zuerst</option>
            </optgroup>
            <optgroup label="Nächste Aktion">
              <option value="next_action_asc">Früheste Aktion zuerst</option>
              <option value="next_action_desc">Späteste Aktion zuerst</option>
            </optgroup>
            <optgroup label="Überfälligkeit">
              <option value="overdue_desc">Meiste Tage überfällig</option>
              <option value="overdue_asc">Wenigste Tage überfällig</option>
            </optgroup>
            <optgroup label="Bestellalter">
              <option value="order_oldest">Älteste Bestellung zuerst</option>
              <option value="order_newest">Neueste Bestellung zuerst</option>
            </optgroup>
            <optgroup label="Letzte Aktivität">
              <option value="activity_desc">Neueste Aktivität zuerst</option>
              <option value="activity_asc">Älteste Aktivität zuerst</option>
            </optgroup>
            <optgroup label="Name / Firma">
              <option value="party_asc">Name / Firma: A–Z</option>
              <option value="party_desc">Name / Firma: Z–A</option>
            </optgroup>
          </SelectField>
        </div>
        <div className="flex items-center gap-2 text-sm text-stone-500">
          <Filter className="h-4 w-4" />
          <div role="status" aria-live="polite" aria-atomic="true">
            <p><strong className="text-stone-900">{openCount}</strong> offene {openCount === 1 ? "Forderung" : "Forderungen"} gefunden</p>
            <p className="text-xs">{count} von {total} Fällen angezeigt{count > openCount ? ` · zusätzlich ${count - openCount} ohne offenen Betrag zur Klärung` : ""}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setFilters(INITIAL_FILTERS)}
          className="h-10 rounded-xl border border-stone-300 bg-white px-3 text-sm font-semibold text-stone-700 transition hover:bg-stone-50"
        >
          Zurücksetzen
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-[#e6e0d8] px-4 py-3">
        {(
          [
            ["Aktion fällig", "action_required", Send],
            ["Antwort prüfen", "reply_received", MessageSquareReply],
            ["Solvenz/Gericht", "court_review", Gavel],
          ] as const
        ).map(([label, state, Icon]) => {
          const status = `work:${state}` as DunningStatusFilter;
          return (
            <button
              key={state}
              type="button"
              onClick={() =>
                update("status", filters.status === status ? "all" : status)
              }
              className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${filters.status === status ? "border-stone-950 bg-stone-950 text-white" : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"}`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          );
        })}
        <span className="ml-auto text-xs text-stone-500">
          Bezahlte Fälle sind ausgeblendet. Offene Buchungszuordnungen und
          Shopify-Ausnahmetags bleiben als Klärfälle sichtbar.
        </span>
      </div>
      <details className="border-t border-[#e6e0d8]">
        <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-sm font-semibold text-stone-700 marker:content-none">
          <Filter className="h-4 w-4" />
          Weitere Filter
          {advancedCount ? (
            <span className="rounded-full bg-stone-950 px-2 py-0.5 text-xs text-white">
              {advancedCount}
            </span>
          ) : null}
        </summary>
        <div className="grid gap-3 border-t border-[#eee8df] bg-[#faf7f2] p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <SelectField
            label="Bestelljahr"
            value={filters.orderYear}
            onChange={(value) =>
              update("orderYear", value as DunningOrderYearFilter)
            }
          >
            <option value="all">Alle Jahre</option>
            {Array.from({ length: new Date().getFullYear() - 2021 + 1 }, (_, index) => 2021 + index).map(
              (year) => (
                <option key={year} value={String(year)}>
                  {year}
                </option>
              ),
            )}
          </SelectField>
          <SelectField
            label="Status"
            value={filters.status}
            onChange={(value) =>
              update("status", value as DunningStatusFilter)
            }
          >
            <option value="all">Alle Status</option>
            <optgroup label="Mahnwesen">
              {Object.entries(DUNNING_CASE_STATE_LABELS).map(
                ([value, label]) => (
                  <option key={`work:${value}`} value={`work:${value}`}>
                    {label}
                  </option>
                ),
              )}
            </optgroup>
            <optgroup label="Gerichtliches Verfahren">
              {Object.entries(DUNNING_COURT_EVENT_LABELS).map(
                ([value, label]) => (
                  <option key={`court:${value}`} value={`court:${value}`}>
                    {label}
                  </option>
                ),
              )}
            </optgroup>
          </SelectField>
          <SelectField
            label="Mahnstufe"
            value={filters.stage}
            onChange={(value) => update("stage", value as DunningStageFilter)}
          >
            <option value="all">Alle Stufen</option>
            <optgroup label="Exakt">
              {Array.from({ length: 7 }, (_, stage) => (
                <option key={`exact-${stage}`} value={`exact:${stage}`}>
                  Exakt Stufe {stage}
                </option>
              ))}
            </optgroup>
            <optgroup label="Mindestens">
              {Array.from({ length: 6 }, (_, index) => index + 1).map(
                (stage) => (
                  <option key={`minimum-${stage}`} value={`minimum:${stage}`}>
                    Mindestens Stufe {stage}
                  </option>
                ),
              )}
            </optgroup>
          </SelectField>
          <SelectField
            label="Bestellalter"
            value={filters.orderAge}
            onChange={(value) =>
              update("orderAge", value as DunningOrderAgeFilter)
            }
          >
            <option value="all">Alle Bestellalter</option>
            <option value="1">Älter als 1 Monat</option>
            <option value="2">Älter als 2 Monate</option>
            <option value="3">Älter als 3 Monate</option>
          </SelectField>

          <SelectField
            label="Versandnachweis"
            value={filters.delivery}
            onChange={(value) =>
              update("delivery", value as Filters["delivery"])
            }
          >
            <option value="all">Alle Versandstatus</option>
            <option value="fulfilled">Fulfilled</option>
            <option value="tracking">Sendungsnummer vorhanden</option>
            <option value="delivered">Carrier-Zustellung bestätigt</option>
            <option value="evidence_missing">
              Fulfilled, Zustellbeleg fehlt
            </option>
          </SelectField>
          <SelectField
            label="Insolvenzprüfung"
            value={filters.insolvency}
            onChange={(value) =>
              update("insolvency", value as Filters["insolvency"])
            }
          >
            <option value="all">Alle Prüfstatus</option>
            <option value="pending">Prüfung ausstehend</option>
            <option value="checked">Daten geprüft – kein Hinweis</option>
            <option value="notice">Amtlicher Hinweis gefunden</option>
            <option value="review">Treffer oder Daten prüfen</option>
            <option value="failed">Technischer Fehler</option>
          </SelectField>
          <label className="flex items-center gap-2 rounded-xl border border-yellow-300 bg-yellow-50 px-3 py-2 text-xs font-semibold">
            <input type="checkbox" checked={filters.hideCourtNominations} onChange={event => update("hideCourtNominations", event.target.checked)} />
            Vorgemerkte gelbe Briefe ausblenden
          </label>
          <SelectField label="Sperren anzeigen" value={filters.blockFilter} onChange={value => update("blockFilter", value as DunningBlockFilter)}>
            <option value="all">Standardansicht</option>
            <option value="blocked">Nur gesperrte Fälle</option>
            <option value="shopify">Nur durch Shopify-Tag gesperrt</option>
          </SelectField>
          <label className="flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-3 py-2 text-xs font-semibold">
            <input type="checkbox" checked={filters.hideBlocked && filters.blockFilter === "all"} disabled={filters.blockFilter !== "all"} onChange={event => update("hideBlocked", event.target.checked)} />
            Gesperrte Fälle ausblenden
          </label>
          <label className="flex min-h-16 cursor-pointer items-center gap-3 rounded-xl border border-stone-200 bg-white px-3 py-2 sm:col-span-2 lg:col-span-3 xl:col-span-2">
            <input
              type="checkbox"
              checked={filters.hideCreatedCourtApplications}
              onChange={(event) =>
                update("hideCreatedCourtApplications", event.target.checked)
              }
              className="h-4 w-4 rounded border-stone-300 accent-stone-950"
            />
            <span className="grid gap-0.5">
              <span className="text-xs font-semibold text-stone-700">
                Erstellte/eingereichte Mahnanträge ausblenden
              </span>
              <span className="text-xs font-normal text-stone-500">
                Erstellte und bereits eingereichte Anträge aus der Liste nehmen.
              </span>
            </span>
          </label>
        </div>
      </details>
    </section>
  );
}

function NextActionSchedule({ entry }: { entry: DunningCaseSummary }) {
  if (!entry.nextActionAt)
    return (
      <p className="mt-1 text-xs text-stone-500">
        Kein automatischer Versand geplant
      </p>
    );
  return (
    <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-stone-600">
      <Clock3 className="h-3.5 w-3.5 shrink-0" />
      {entry.nextActionKind === "customer_email" ? "Geplant" : "Fällig"}:{" "}
      {dateLabel(entry.nextActionAt, true)}
    </p>
  );
}

function ShipmentSummary({ entry }: { entry: DunningCaseSummary }) {
  const shipment = entry.shipments[0];
  return (
    <div className="max-w-[17rem]">
      <div className="flex items-center gap-2 text-xs font-semibold text-stone-700">
        <Truck className="h-3.5 w-3.5 shrink-0 text-stone-400" />
        {entry.fulfillmentStatus}
      </div>
      {shipment?.trackingNumber ? (
        <div className="mt-2">
          {shipment.trackingUrl ? (
            <a
              href={shipment.trackingUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex max-w-full items-center gap-1 break-all text-xs font-semibold text-stone-800 underline decoration-stone-300 underline-offset-2"
            >
              {shipment.carrier.toUpperCase()} {shipment.trackingNumber}
              <ExternalLink className="h-3 w-3 shrink-0" />
            </a>
          ) : (
            <p className="break-all text-xs font-semibold text-stone-800">
              {shipment.carrier.toUpperCase()} {shipment.trackingNumber}
            </p>
          )}
          {shipment.deliveredAt ? (
            <p className="mt-1 flex items-center gap-1 text-xs font-semibold text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              Carrier-Zustellung {dateLabel(shipment.deliveredAt, true)}
            </p>
          ) : (
            <p className="mt-1 text-xs leading-4 text-amber-700">
              Tracking vorhanden, Zustellung noch nicht belegt
            </p>
          )}
          {entry.shipments.length > 1 ? (
            <p className="mt-1 text-xs text-stone-500">
              + {entry.shipments.length - 1} weitere Sendung(en)
            </p>
          ) : null}
        </div>
      ) : entry.fulfillmentStatus.toLowerCase() === "fulfilled" ? (
        <p className="mt-2 text-xs font-semibold leading-4 text-amber-700">
          Fulfilled, aber keine Sendungsnummer in der Versandakte
        </p>
      ) : (
        <p className="mt-2 text-xs text-stone-500">Noch keine Sendung</p>
      )}
    </div>
  );
}

function PhoneCopy({ phone }: { phone: string | null }) {
  const [feedback, setFeedback] = useState("");
  if (!phone) return <span>Keine Telefonnummer</span>;
  return <span className="inline-flex flex-wrap items-center gap-1">
    <button type="button" title="Telefonnummer kopieren" aria-label={`Telefonnummer ${phone} kopieren`}
      className="inline-flex items-center gap-1 rounded text-left underline decoration-dotted underline-offset-4 hover:text-stone-950 focus-visible:outline"
      onClick={async () => {
        try { await navigator.clipboard.writeText(phone); setFeedback("Kopiert"); }
        catch { setFeedback("Kopieren nicht möglich – Nummer bitte markieren"); }
      }}><Phone className="h-3.5 w-3.5" />{phone}</button>
    <span role="status" className="text-xs">{feedback}</span>
  </span>;
}

function QuickPauses({ entry, busy, onPause }: {
  entry: DunningCaseSummary; busy: boolean; onPause: (entry: DunningCaseSummary, weeks: 1 | 2) => void;
}) {
  const disabled = busy || entry.paused || entry.stopTag || entry.paymentException || entry.amountCents <= 0 || entry.state === "closed";
  return <div className="mt-2 flex flex-wrap gap-1">
    {([1, 2] as const).map(weeks => <button key={weeks} type="button" disabled={disabled}
      title={entry.paused || entry.stopTag ? "Bestehende Sperre bleibt erhalten" : `Mahnprozess für ${weeks} Woche${weeks === 1 ? "" : "n"} pausieren`}
      onClick={() => onPause(entry, weeks)}
      className="rounded-lg border border-amber-300 bg-amber-50 px-2 py-1.5 text-xs font-semibold text-amber-950 disabled:opacity-40">
      +{weeks} {weeks === 1 ? "Woche" : "Wochen"}
    </button>)}
  </div>;
}

function CaseTable({
  cases,
  onOpen,
  onInsolvencyOpen,
  loadingKey,
  actionBusy,
  onQuickPause,
  onOpenCourt,
}: {
  cases: DunningCaseSummary[];
  onOpenCourt: (entry: DunningCaseSummary) => void;
  onOpen: (entry: DunningCaseSummary) => void;
  onInsolvencyOpen: (entry: DunningCaseSummary) => void;
  loadingKey: string | null;
  actionBusy: boolean;
  onQuickPause: (entry: DunningCaseSummary, weeks: 1 | 2) => void;
}) {
  return (
    <section className="overflow-hidden rounded-[22px] border border-[#ded8d0] bg-white shadow-[0_16px_44px_rgba(20,16,12,0.05)]">
      <div className="hidden xl:block">
        <table className="w-full table-fixed border-collapse text-left text-sm [&_td]:break-words">
          <colgroup>{[10,16,8,11,10,12,12,10,11].map((width, i) => <col key={i} style={{width: `${width}%`}} />)}</colgroup>
          <thead className="bg-[#f5f1ea] text-[11px] font-semibold uppercase tracking-[0.12em] text-stone-500">
            <tr>
              <th className="px-3 py-3">Bestellung</th>
              <th className="px-3 py-3">Kunde</th>
              <th className="px-3 py-3">Offen</th>
              <th className="px-3 py-3">Versand / Zustellung</th>
              <th className="px-3 py-3">Mahnstufe</th>
              <th className="px-3 py-3">Nächste Aktion</th>
              <th className="px-3 py-3">Status</th>
              <th className="px-3 py-3">Anruf</th>
              <th className="px-3 py-3 text-left">Aktion</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-stone-100">
            {cases.map((entry) => (
              <tr
                key={entry.key}
                className="align-top transition hover:bg-[#fcfaf7]"
              >
                <td className="px-3 py-4">
                  <OrderLinks entry={entry} />
                  <p className="mt-1 text-xs text-stone-500">
                    {dateLabel(entry.orderCreatedAt)}
                  </p>
                  <p className="mt-1 text-xs font-medium text-stone-600">
                    Rechnung {entry.easybillInvoiceNumber || "nicht zugeordnet"}
                  </p>
                  <OfferLink entry={entry} />
                </td>
                <td className="max-w-[18rem] px-3 py-4">
                  <p className="truncate text-sm font-semibold text-stone-850">
                    {entry.company || entry.customerName || "Kunde unbekannt"}
                  </p>
                  {entry.company &&
                  entry.customerName &&
                  entry.customerName !== entry.company ? (
                    <p className="truncate text-xs text-stone-500">
                      {entry.customerName}
                    </p>
                  ) : null}
                  <p className="mt-1 truncate text-xs text-stone-500">
                    {entry.email || "Keine E-Mail"}
                  </p>
                  <p className="mt-1 flex items-center gap-1 truncate text-xs text-stone-500">
                    <PhoneCopy phone={entry.phone} />
                  </p>
                </td>
                <td className="px-3 py-4">
                  <p className="whitespace-nowrap text-sm font-semibold text-stone-950">
                    {money(entry.amountCents, entry.currency)}
                  </p>
                  <p className="mt-1 text-xs text-stone-500">
                    {relativeDue(entry)}
                  </p>
                  {entry.reviewedPaymentCents > 0 ? (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Zahlung {money(entry.reviewedPaymentCents, entry.currency)} aus geprüftem Abgleich berücksichtigt
                    </p>
                  ) : null}
                  {entry.bankPaymentsCents > 0 ? (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Bankzahlung {money(entry.bankPaymentsCents, entry.currency)} berücksichtigt
                    </p>
                  ) : null}
                </td>
                <td className="px-3 py-4">
                  <ShipmentSummary entry={entry} />
                  <div className="mt-2 flex items-center gap-2 text-xs text-stone-500">
                    <WalletCards className="h-3.5 w-3.5" />
                    {entry.financialStatus}
                  </div>
                </td>
                <td className="px-3 py-4">
                  <StageBadge entry={entry} />
                </td>
                <td className="px-3 py-4">
                  <p className="max-w-[16rem] text-xs font-semibold leading-5 text-stone-800">
                    {entry.nextActionLabel}
                  </p>
                  <NextActionSchedule entry={entry} />
                  <p className="mt-1 text-xs text-stone-500">
                    Letzter Kontakt {dateLabel(entry.lastContactAt, true)}
                  </p>
                </td>
                <td className="px-3 py-4">
                  <div className="mb-2">
                    <InsolvencyCheckButton
                      entry={entry}
                      onOpen={onInsolvencyOpen}
                    />
                  </div>
                  <StatusBadge entry={entry} />
                  {(entry.paused || entry.stopTag) ? <p className="mt-2 text-xs leading-5 text-rose-800">{entry.blockers.filter(reason => reason.startsWith("Gesperrt:")).join(" · ") || "Gesperrt – Grund bitte in der Fallakte prüfen"}</p> : null}
                  {entry.courtEvent && entry.state !== "court_review" ? (
                    <div className="mt-2">
                      <CourtStatusBadge entry={entry} />
                    </div>
                  ) : null}
                  {entry.customerReplied ? (
                    <p className="mt-2 flex items-center gap-1 text-xs font-semibold text-amber-800">
                      <MessageSquareReply className="h-3.5 w-3.5" /> Antwort
                      vorhanden
                    </p>
                  ) : null}
                  {entry.state === "data_issue" && entry.primaryBlocker ? (
                    <p className="mt-2 max-w-[14rem] text-xs leading-4 text-orange-800">
                      {entry.primaryBlocker}
                    </p>
                  ) : null}
                </td>
                <td className="px-3 py-4 text-xs">
                  {entry.phoneCalls?.[0] ? <><p className="font-semibold">Angerufen {dateLabel(entry.phoneCalls[0].at, true)}</p><p>{entry.phoneCalls[0].note}</p></> : "Noch kein Anruf erfasst"}
                  <button type="button" className="mt-2 block underline" onClick={() => onOpen(entry)}>Anruf erfassen</button>
                </td>
                <td className="px-3 py-4 text-left">
                  <button
                    onClick={() => onOpen(entry)}
                    disabled={loadingKey === entry.key}
                    className="inline-flex w-full items-center justify-between gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-800 transition hover:border-stone-500 disabled:opacity-50"
                  >
                    Details öffnen
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <QuickPauses entry={entry} busy={actionBusy} onPause={onQuickPause} />
                  <button type="button" onClick={() => onOpenCourt(entry)} title={nominationBlockers(entry).join(" ") || "Nur vormerken – kein Antrag und kein Versand"} disabled={actionBusy || Boolean(entry.courtNomination) || nominationBlockers(entry).length > 0} className="mt-2 rounded-lg border border-yellow-400 bg-yellow-50 px-2 py-1.5 text-xs font-semibold disabled:opacity-40">{entry.courtNomination ? "Vorgemerkt" : "Gelber Brief"}</button>
                  {entry.courtNomination ? <p className="mt-1 max-w-48 text-xs text-amber-800">Vorgemerkt – noch nicht erstellt/versandt<br />{dateLabel(entry.courtNomination.at, true)} · {entry.courtNomination.actor}</p> : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="divide-y divide-stone-100 xl:hidden">
        {cases.map((entry) => (
          <article key={entry.key} className="p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <OrderLinks entry={entry} />
                <p className="mt-1 text-sm text-stone-700">
                  {entry.company || entry.customerName || "Kunde unbekannt"}
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  {entry.email || "Keine E-Mail"}
                </p>
                <p className="mt-1 text-xs text-stone-500">
                  <PhoneCopy phone={entry.phone} />
                </p>
              </div>
              <div className="grid justify-items-end gap-2">
                <StatusBadge entry={entry} />
                  {(entry.paused || entry.stopTag) ? <p className="mt-2 text-xs leading-5 text-rose-800">{entry.blockers.filter(reason => reason.startsWith("Gesperrt:")).join(" · ") || "Gesperrt – Grund bitte in der Fallakte prüfen"}</p> : null}
                {entry.courtEvent && entry.state !== "court_review" ? (
                  <CourtStatusBadge entry={entry} />
                ) : null}
                <InsolvencyCheckButton
                  entry={entry}
                  onOpen={onInsolvencyOpen}
                />
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-stone-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                Nächste Aktion
              </p>
              <p className="mt-1 text-sm font-semibold text-stone-800">
                {entry.nextActionLabel}
              </p>
              <NextActionSchedule entry={entry} />
              <p className="mt-1 text-xs text-stone-500">
                Rechnung {entry.easybillInvoiceNumber || "nicht zugeordnet"}
              </p>
              <OfferLink entry={entry} />
            </div>
            <div className="mt-3 rounded-xl border border-stone-200 p-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                Versand / Zustellung
              </p>
              <div className="mt-2">
                <ShipmentSummary entry={entry} />
              </div>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[#f8f5f0] p-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  Offen
                </p>
                <p className="mt-1 font-semibold text-stone-950">
                  {money(entry.amountCents, entry.currency)}
                </p>
                {entry.reviewedPaymentCents > 0 ? (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Zahlung {money(entry.reviewedPaymentCents, entry.currency)} aus geprüftem Abgleich berücksichtigt
                    </p>
                  ) : null}
                  {entry.bankPaymentsCents > 0 ? (
                  <p className="mt-1 text-xs font-semibold text-emerald-700">
                    Bankzahlung berücksichtigt
                  </p>
                ) : null}
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-stone-400">
                  Stufe
                </p>
                <p className="mt-1 text-sm font-semibold text-stone-800">
                  {entry.currentStage}: {entry.currentStageLabel}
                </p>
              </div>
            </div>
            <button
              onClick={() => onOpen(entry)}
              className="mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-stone-950 px-4 py-2.5 text-sm font-semibold text-white"
            >
              Details öffnen
              <ChevronRight className="h-4 w-4" />
            </button>
            <QuickPauses entry={entry} busy={actionBusy} onPause={onQuickPause} />
            <p className="mt-2 text-xs">{entry.phoneCalls?.[0] ? `Angerufen ${dateLabel(entry.phoneCalls[0].at, true)}: ${entry.phoneCalls[0].note}` : "Noch kein Anruf erfasst"}</p>
            <button type="button" onClick={() => onOpenCourt(entry)} title={nominationBlockers(entry).join(" ") || "Nur vormerken – kein Antrag und kein Versand"} disabled={actionBusy || Boolean(entry.courtNomination) || nominationBlockers(entry).length > 0} className="mt-2 rounded-lg border border-yellow-400 bg-yellow-50 px-3 py-2 text-sm font-semibold">{entry.courtNomination ? "Vorgemerkt" : "Gelber Brief"}</button>
                  {entry.courtNomination ? <p className="mt-1 max-w-48 text-xs text-amber-800">Vorgemerkt – noch nicht erstellt/versandt<br />{dateLabel(entry.courtNomination.at, true)} · {entry.courtNomination.actor}</p> : null}
          </article>
        ))}
      </div>
      {!cases.length ? (
        <div className="p-10 text-center">
          <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-700" />
          <p className="mt-3 text-sm font-semibold text-stone-800">
            Keine Fälle für diese Filter
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Filter ändern oder zurücksetzen.
          </p>
        </div>
      ) : null}
    </section>
  );
}

function InsolvencyCheckModal({
  entry,
  onClose,
}: {
  entry: DunningCaseSummary;
  onClose: () => void;
}) {
  const check = entry.insolvencyCheck;
  if (!check) return null;
  const identityLabel =
    check.identity.kind === "company"
      ? check.identity.companyName
      : [check.identity.firstName, check.identity.lastName]
          .filter(Boolean)
          .join(" ");
  const warningTone =
    check.resultCode === "public_notice_found"
      ? "border-rose-200 bg-rose-50 text-rose-900"
      : check.resultCode === "no_public_notice_found"
        ? "border-emerald-200 bg-emerald-50 text-emerald-900"
        : "border-amber-200 bg-amber-50 text-amber-900";
  return (
    <div
      className="fixed inset-0 z-[70] grid place-items-center bg-stone-950/55 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="insolvency-check-title"
        className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-[24px] bg-white shadow-2xl"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-stone-200 bg-white/95 px-5 py-4 backdrop-blur">
          <div>
            <p className="text-xs font-semibold text-[#b91c73]">
              Amtliche Insolvenzprüfung
            </p>
            <h2
              id="insolvency-check-title"
              className="mt-1 text-xl font-semibold text-stone-950"
            >
              {entry.orderNumber} · {check.resultLabel}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Prüfdetails schließen"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-stone-300 text-stone-700"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="space-y-4 p-5">
          <div className={`rounded-2xl border p-4 ${warningTone}`}>
            <p className="font-semibold">{check.resultLabel}</p>
            <p className="mt-1 text-sm leading-6">
              {check.resultCode === "no_public_notice_found"
                ? "Zum Prüfzeitpunkt wurde unter den verwendeten Schuldnerdaten kein öffentlicher Insolvenzhinweis gefunden. Das beweist keine Zahlungsfähigkeit."
                : check.resultCode === "public_notice_found"
                  ? "Es wurde mindestens eine exakt zu Firma/Person und Ort passende amtliche Veröffentlichung gefunden. Vor jedem weiteren Schritt manuell prüfen."
                  : "Das Ergebnis ist nicht eindeutig oder konnte technisch nicht abschließend ermittelt werden. Keine gerichtliche Aktion automatisch auslösen."}
            </p>
          </div>
          <dl className="grid gap-3 rounded-2xl border border-stone-200 bg-stone-50 p-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                Geprüfte Schuldnerdaten
              </dt>
              <dd className="mt-1 font-semibold text-stone-900">
                {identityLabel || "Unvollständig"}
                {check.identity.locality ? ` · ${check.identity.locality}` : ""}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                Geprüft am
              </dt>
              <dd className="mt-1 font-semibold text-stone-900">
                {dateLabel(check.checkedAt || check.updatedAt, true)}
              </dd>
            </div>
          </dl>
          {check.matches.length ? (
            <div className="overflow-hidden rounded-2xl border border-stone-200">
              <div className="border-b border-stone-200 bg-stone-50 px-4 py-3 text-sm font-semibold text-stone-900">
                Amtliche Veröffentlichungen ({check.matchCount})
              </div>
              <div className="divide-y divide-stone-200">
                {check.matches.map((match) => (
                  <article
                    key={`${match.court}:${match.fileNumber}:${match.publicationDate}`}
                    className="grid gap-2 p-4 text-sm sm:grid-cols-2"
                  >
                    <p>
                      <strong>{match.subjectName}</strong>
                      <br />
                      {match.locality}
                    </p>
                    <p>
                      {match.court}
                      <br />
                      Az. {match.fileNumber}
                    </p>
                    <p>Veröffentlicht: {match.publicationDate}</p>
                    <p>{match.register || "Kein Registereintrag angegeben"}</p>
                  </article>
                ))}
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-stone-200 p-4">
            <p className="max-w-xl text-xs leading-5 text-stone-500">
              Quelle: deutsche Insolvenzgerichte. Veröffentlichungen werden nach
              gesetzlichen Fristen gelöscht; der Abruf ist deshalb keine
              vollständige Bonitätsauskunft. Es wurde weder ein Mahnantrag
              gestellt noch eine Kundenmail versendet.
            </p>
            <a
              href={check.sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold text-stone-800"
            >
              Amtliche Quelle <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </section>
    </div>
  );
}

const COURT_LEGAL_FORMS = [
  "GmbH",
  "UG (haftungsbeschränkt)",
  "AG",
  "eG",
  "GmbH & Co KG",
  "GmbH & Co OHG",
  "KG",
  "OHG",
  "Partnerschaft",
  "Partnerschaft mbB",
  "SE",
] as const;

const COURT_REPRESENTATIVE_FUNCTIONS: DunningCourtRepresentative["function"][] =
  [
    "Geschäftsführer",
    "Geschäftsführerin",
    "Geschäftsführender Gesellschafter",
    "Geschäftsführende Gesellschafterin",
    "Managing Director",
  ];

type CourtProfileForm = {
  legalName: string;
  legalForm: string;
  street: string;
  postalCode: string;
  city: string;
  representatives: DunningCourtRepresentative[];
  registerCourt: string;
  registerType: string;
  registerNumber: string;
  sourceUrl: string;
  communicationReviewed: boolean;
};

function courtProfileForm(
  profile: DunningCourtProfile | null,
): CourtProfileForm {
  return {
    legalName: profile?.legalName || "",
    legalForm: profile?.legalForm || "GmbH",
    street: profile?.street || "",
    postalCode: profile?.postalCode || "",
    city: profile?.city || "",
    representatives: profile?.representatives.length
      ? profile.representatives
      : [{ function: "Geschäftsführer", name: "" }],
    registerCourt: profile?.registerCourt || "",
    registerType: profile?.registerType || "HRB",
    registerNumber: profile?.registerNumber || "",
    sourceUrl: profile?.sourceUrl || "https://www.unternehmensregister.de/",
    communicationReviewed: false,
  };
}

function CourtProfileModal({
  detail,
  onClose,
  onSaved,
}: {
  detail: DunningCaseDetail;
  onClose: () => void;
  onSaved: (profile: DunningCourtProfile) => void;
}) {
  const [form, setForm] = useState(() => courtProfileForm(detail.courtProfile));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function updateRepresentative(
    index: number,
    patch: Partial<DunningCourtRepresentative>,
  ) {
    setForm((current) => ({
      ...current,
      representatives: current.representatives.map((entry, entryIndex) =>
        entryIndex === index ? { ...entry, ...patch } : entry,
      ),
    }));
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/ops/dunning/${encodeURIComponent(detail.case.key)}/court-profile`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "verify_profile",
            ...form,
            communicationReviewed: form.communicationReviewed || undefined,
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.error || "Gerichtsdaten konnten nicht gespeichert werden.",
        );
      onSaved(payload.profile);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Gerichtsdaten konnten nicht gespeichert werden.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center overflow-y-auto bg-stone-950/50 p-4 backdrop-blur-sm">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="court-profile-title"
        className="my-6 w-full max-w-3xl rounded-[24px] bg-[#f7f4ee] shadow-2xl"
      >
        <header className="flex items-start justify-between gap-4 border-b border-stone-200 p-5">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">
              Gerichtliche Vorbereitung
            </p>
            <h2 id="court-profile-title" className="mt-1 text-xl font-semibold">
              Schuldnerdaten amtlich prüfen
            </h2>
            <p className="mt-1 text-sm text-stone-600">
              {detail.case.orderNumber}: Firmenname ohne Rechtsform eingeben.
            </p>
          </div>
          <button
            onClick={onClose}
            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-300 bg-white"
            aria-label="Gerichtsdaten schließen"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="grid gap-5 p-5">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
            Übernimm Firma, Zustellanschrift und Vertretungsberechtigte aus dem
            aktuellen Handels- oder Unternehmensregister. Diese Prüfung ist
            Voraussetzung; der Button reicht noch nichts beim Gericht ein.
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm font-semibold text-stone-700">
              Firma ohne Rechtsform
              <input
                value={form.legalName}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    legalName: event.target.value,
                  }))
                }
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold text-stone-700">
              Rechtsform
              <select
                value={form.legalForm}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    legalForm: event.target.value,
                  }))
                }
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              >
                {COURT_LEGAL_FORMS.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold text-stone-700 sm:col-span-2">
              Zustellfähige Straße und Hausnummer
              <input
                value={form.street}
                onChange={(event) =>
                  setForm((current) => ({ ...current, street: event.target.value }))
                }
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold text-stone-700">
              PLZ
              <input
                value={form.postalCode}
                inputMode="numeric"
                maxLength={5}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    postalCode: event.target.value,
                  }))
                }
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold text-stone-700">
              Ort
              <input
                value={form.city}
                onChange={(event) =>
                  setForm((current) => ({ ...current, city: event.target.value }))
                }
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              />
            </label>
          </div>
          <div>
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-semibold">Vertretungsberechtigte</h3>
              <button
                type="button"
                disabled={form.representatives.length >= 6}
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    representatives: [
                      ...current.representatives,
                      { function: "Geschäftsführer", name: "" },
                    ],
                  }))
                }
                className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
              >
                Person hinzufügen
              </button>
            </div>
            <div className="mt-3 grid gap-3">
              {form.representatives.map((representative, index) => (
                <div
                  key={index}
                  className="grid gap-2 rounded-xl border border-stone-200 bg-white p-3 sm:grid-cols-[0.9fr_1.1fr_auto]"
                >
                  <select
                    aria-label={`Funktion Person ${index + 1}`}
                    value={representative.function}
                    onChange={(event) =>
                      updateRepresentative(index, {
                        function: event.target
                          .value as DunningCourtRepresentative["function"],
                      })
                    }
                    className="h-11 rounded-lg border border-stone-300 px-3 text-sm"
                  >
                    {COURT_REPRESENTATIVE_FUNCTIONS.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                  <input
                    aria-label={`Name Person ${index + 1}`}
                    value={representative.name}
                    onChange={(event) =>
                      updateRepresentative(index, { name: event.target.value })
                    }
                    placeholder="Vor- und Nachname"
                    className="h-11 rounded-lg border border-stone-300 px-3 text-sm"
                  />
                  <button
                    type="button"
                    aria-label={`Person ${index + 1} entfernen`}
                    disabled={form.representatives.length === 1}
                    onClick={() =>
                      setForm((current) => ({
                        ...current,
                        representatives: current.representatives.filter(
                          (_, entryIndex) => entryIndex !== index,
                        ),
                      }))
                    }
                    className="h-11 rounded-lg border border-stone-300 px-3 text-xs font-semibold disabled:opacity-40"
                  >
                    Entfernen
                  </button>
                </div>
              ))}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1 text-sm font-semibold text-stone-700">
              Registergericht
              <input
                value={form.registerCourt}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    registerCourt: event.target.value,
                  }))
                }
                placeholder="Amtsgericht Essen"
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              />
            </label>
            <label className="grid gap-1 text-sm font-semibold text-stone-700">
              Registerart
              <select
                value={form.registerType}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    registerType: event.target.value,
                  }))
                }
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              >
                {["HRB", "HRA", "GnR", "PR", "VR"].map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-semibold text-stone-700">
              Registernummer
              <input
                value={form.registerNumber}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    registerNumber: event.target.value,
                  }))
                }
                className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
              />
            </label>
          </div>
          <label className="grid gap-1 text-sm font-semibold text-stone-700">
            Amtlicher Register-Link
            <input
              type="url"
              value={form.sourceUrl}
              onChange={(event) =>
                setForm((current) => ({ ...current, sourceUrl: event.target.value }))
              }
              className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
            />
          </label>
          <label className="flex items-start gap-3 rounded-xl border border-stone-200 bg-white p-4 text-sm leading-6 text-stone-700">
            <input
              type="checkbox"
              checked={form.communicationReviewed}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  communicationReviewed: event.target.checked,
                }))
              }
              className="mt-1 h-4 w-4"
            />
            <span>
              Ich habe den vollständigen E-Mail-Verlauf und mögliche Einwände
              geprüft. Es gibt keinen ungeklärten Widerspruch zur Forderung.
            </span>
          </label>
          {error ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-3">
            <button
              onClick={onClose}
              className="h-11 rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold"
            >
              Abbrechen
            </button>
            <button
              onClick={() => void save()}
              disabled={busy || !form.communicationReviewed}
              className="h-11 rounded-xl bg-violet-800 px-4 text-sm font-semibold text-white disabled:opacity-40"
            >
              {busy ? "Prüfung wird gespeichert" : "Daten geprüft speichern"}
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}

function DetailDrawer({
  detail,
  preview,
  courtPreview,
  loading,
  actionBusy,
  sendConfigured,
  confirmation,
  courtConfirmation,
  note,
  error,
  notice,
  pauseAction,
  onClose,
  onPreview,
  onSend,
  onCourtProfileOpen,
  onCourtPreview,
  onCourtPrepare,
  onCourtInsolvency,
  onRecordCall,
  courtOpen,
  onInsolvencyOpen,
  onPauseOpen,
  onPauseCancel,
  onPauseSubmit,
  onQuickPause,
  setConfirmation,
  setCourtConfirmation,
  setNote,
  pauseReason,
  pauseMode,
  pauseUntil,
  setPauseReason,
  setPauseMode,
  setPauseUntil,
}: {
  detail: DunningCaseDetail;
  preview: DunningActionPreview | null;
  courtPreview: DunningCourtApplicationPreview | null;
  loading: boolean;
  actionBusy: boolean;
  sendConfigured: boolean;
  confirmation: string;
  courtConfirmation: string;
  note: string;
  error: string | null;
  notice: string | null;
  pauseAction: "pause" | "resume" | null;
  onClose: () => void;
  onPreview: () => void;
  onSend: () => void;
  onCourtProfileOpen: () => void;
  onCourtPreview: () => void;
  onCourtPrepare: () => void;
  onCourtInsolvency: () => void;
  onRecordCall: (note: string, id: string) => Promise<boolean>;
  courtOpen: boolean;
  onInsolvencyOpen: (entry: DunningCaseSummary) => void;
  onPauseOpen: (action: "pause" | "resume") => void;
  onPauseCancel: () => void;
  onPauseSubmit: () => void;
  onQuickPause: (entry: DunningCaseSummary, weeks: 1 | 2) => void;
  setConfirmation: (value: string) => void;
  setCourtConfirmation: (value: string) => void;
  setNote: (value: string) => void;
  pauseReason: string;
  pauseMode: "manual" | "until_date";
  pauseUntil: string;
  setPauseReason: (value: string) => void;
  setPauseMode: (value: "manual" | "until_date") => void;
  setPauseUntil: (value: string) => void;
}) {
  const entry = detail.case;
  const [courtChecksConfirmed, setCourtChecksConfirmed] = useState(false);
  const [callNote, setCallNote] = useState("");
  const [callId, setCallId] = useState(() => crypto.randomUUID());
  useEffect(() => { setCallNote(""); setCallId(crypto.randomUUID()); }, [entry.key]);
  useEffect(() => { if (courtOpen) document.getElementById("court-preparation")?.scrollIntoView({ block: "start" }); }, [courtOpen, entry.key]);
  useEffect(() => setCourtChecksConfirmed(false), [entry.key, courtPreview?.snapshotHash]);
  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/40 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.currentTarget === event.target) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="dunning-detail-title"
        className="h-full w-full max-w-3xl overflow-y-auto bg-[#f7f4ee] shadow-2xl"
      >
        <header className="sticky top-0 z-10 border-b border-stone-200 bg-[#f7f4ee]/95 px-5 py-4 backdrop-blur md:px-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-[#b91c73]">Mahnfall</p>
              <h2
                id="dunning-detail-title"
                className="mt-1 text-2xl font-semibold text-stone-950"
              >
                {entry.orderNumber}
              </h2>
              <p className="mt-1 text-sm text-stone-500">
                {entry.company || entry.customerName || "Kunde unbekannt"}
              </p>
            </div>
            <button
              onClick={onClose}
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-stone-300 bg-white text-stone-700"
              aria-label="Fall schließen"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </header>
        <div className="space-y-5 p-5 md:p-6">
          <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <p className="text-xs text-stone-500">Offener Betrag</p>
              <p className="mt-2 text-xl font-semibold">
                {money(entry.amountCents, entry.currency)}
              </p>
              {entry.reviewedPaymentCents > 0 ? (
                    <p className="mt-1 text-xs font-semibold text-emerald-700">
                      Zahlung {money(entry.reviewedPaymentCents, entry.currency)} aus geprüftem Abgleich berücksichtigt
                    </p>
                  ) : null}
                  {entry.bankPaymentsCents > 0 ? (
                <p className="mt-1 text-xs font-semibold text-emerald-700">
                  {money(entry.bankPaymentsCents, entry.currency)} Bankzahlung am{" "}
                  {dateLabel(entry.lastBankPaymentAt, true)} berücksichtigt
                </p>
              ) : null}
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <p className="text-xs text-stone-500">Aktuelle Stufe</p>
              <p className="mt-2 text-sm font-semibold">
                {entry.currentStage}: {entry.currentStageLabel}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <p className="text-xs text-stone-500">Fälligkeit</p>
              <p className="mt-2 text-sm font-semibold">
                {entry.dueDate ? dateLabel(entry.dueDate) : "Nicht belegt"}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200 bg-white p-4">
              <p className="text-xs text-stone-500">Aktueller Status</p>
              <div className="mt-2">
                <StatusBadge entry={entry} />
                  {(entry.paused || entry.stopTag) ? <p className="mt-2 text-xs leading-5 text-rose-800">{entry.blockers.filter(reason => reason.startsWith("Gesperrt:")).join(" · ") || "Gesperrt – Grund bitte in der Fallakte prüfen"}</p> : null}
              </div>
            </div>
          </section>
          <section className="grid gap-3 rounded-[22px] border border-stone-200 bg-white p-5 sm:grid-cols-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                Kunde und Kontakt
              </p>
              <p className="mt-2 text-sm font-semibold text-stone-950">
                {entry.company || "Keine Firma"}
              </p>
              <p className="mt-1 text-sm text-stone-600">
                {entry.customerName || "Keine Kontaktperson"}
              </p>
              <p className="mt-2 break-all text-sm text-stone-600">
                {entry.email || "Keine E-Mail"}
              </p>
              <p className="mt-1 text-sm text-stone-600">
                <PhoneCopy phone={entry.phone} />
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                Forderung und Fristen
              </p>
              <p className="mt-2 flex items-center gap-2 text-sm text-stone-700">
                <ReceiptText className="h-4 w-4 text-stone-400" />
                {entry.easybillInvoiceNumber || "Keine Rechnungsnummer"}
              </p>
              <p className="mt-2 text-sm text-stone-700">
                Lieferung: {entry.fulfillmentStatus} · Zahlung:{" "}
                {entry.financialStatus}
              </p>
              <p className="mt-2 text-sm font-semibold text-stone-900">
                {entry.nextActionLabel}
              </p>
              <NextActionSchedule entry={entry} />
              <p className="mt-1 text-xs text-stone-500">
                Letzter Kontakt {dateLabel(entry.lastContactAt, true)}
              </p>
            </div>
          </section>
          <section className="rounded-[22px] border border-stone-200 bg-white p-5">
            <h3 className="font-semibold">Telefonkontakt</h3>
            {entry.phoneCalls?.[0] ? <p className="mt-2 text-sm">Zuletzt angerufen {dateLabel(entry.phoneCalls[0].at, true)} · {entry.phoneCalls[0].actor}: {entry.phoneCalls[0].note}</p> : null}
            <label className="mt-3 grid gap-1 text-sm">Gesprächsnotiz
              <textarea maxLength={500} value={callNote} onChange={event => setCallNote(event.target.value)} className="rounded-xl border border-stone-300 p-3" placeholder="Ergebnis des Anrufs" />
            </label>
            <button type="button" disabled={actionBusy || callNote.trim().length < 3}
              onClick={async () => { if (await onRecordCall(callNote, callId)) { setCallNote(""); setCallId(crypto.randomUUID()); } }}
              className="mt-2 rounded-xl border border-stone-300 px-3 py-2 text-sm font-semibold disabled:opacity-40">Angerufen speichern</button>
            <p className="mt-2 text-xs text-stone-500">Der Eintrag dokumentiert den Anruf. Eine Pause setzt du mit +1 Woche oder +2 Wochen.</p>
          </section>
          <section className={`rounded-[22px] border p-5 ${entry.paused ? "border-amber-300 bg-amber-50" : "border-stone-200 bg-white"}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="max-w-xl">
                <p className="text-xs font-semibold uppercase tracking-wide text-stone-500">
                  Mahnprozess steuern
                </p>
                <h3 className="mt-1 flex items-center gap-2 text-lg font-semibold text-stone-950">
                  {entry.paused ? (
                    <CirclePause className="h-5 w-5 text-amber-700" />
                  ) : (
                    <Play className="h-5 w-5 text-emerald-700" />
                  )}
                  {entry.paused || entry.stopTag ? "Gesperrt" : "Mahnprozess steuern"}
                </h3>
                <p className="mt-2 text-sm leading-6 text-stone-600">
                  {entry.paused || entry.stopTag
                    ? entry.blockers.filter(reason => reason.startsWith("Gesperrt:")).join(" · ")
                    : "Eine Pause sperrt alle automatischen Mahn-E-Mails für diesen Fall."}
                </p>
              </div>
              {!entry.paymentException ? (
                <button
                  type="button"
                  onClick={() => onPauseOpen(entry.paused ? "resume" : "pause")}
                  disabled={actionBusy || pauseAction !== null}
                  className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${entry.paused ? "bg-emerald-800 text-white" : "border border-amber-300 bg-amber-50 text-amber-950"}`}
                >
                  {entry.paused ? (
                    <Play className="h-4 w-4" />
                  ) : (
                    <CirclePause className="h-4 w-4" />
                  )}
                  {entry.paused ? "Mahnprozess fortsetzen" : "Mahnprozess pausieren"}
                </button>
              ) : null}
            </div>
            <QuickPauses entry={entry} busy={actionBusy} onPause={onQuickPause} />
            <p className="mt-2 text-xs text-stone-500">Nach Ablauf prüft die Automatik Zahlung und Sperren erneut und führt berechtigte Fälle weiter.</p>
            {entry.paused ? (
              <dl className="mt-4 grid gap-3 rounded-xl border border-amber-200 bg-white/70 p-4 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-xs text-stone-500">Grund</dt>
                  <dd className="mt-1 font-semibold text-stone-900">
                    {entry.pauseNote || "Bestehende Pause ohne hinterlegten Grund"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Wiedervorlage</dt>
                  <dd className="mt-1 font-semibold text-stone-900">
                    {entry.pauseMode === "until_date" && entry.pauseUntil
                      ? dateLabel(entry.pauseUntil, true)
                      : "Nur durch manuelles Fortsetzen"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Pausiert durch</dt>
                  <dd className="mt-1 font-semibold text-stone-900">
                    {entry.pausedBy || "Altbestand / Automatik"}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-stone-500">Pausiert seit</dt>
                  <dd className="mt-1 font-semibold text-stone-900">
                    {dateLabel(entry.pausedAt || entry.pauseUpdatedAt, true)}
                  </dd>
                </div>
              </dl>
            ) : null}
            {pauseAction ? (
              <div className="mt-4 grid gap-4 rounded-2xl border border-stone-200 bg-white p-4">
                <div>
                  <h4 className="font-semibold text-stone-950">
                    {pauseAction === "pause"
                      ? "Pause festlegen"
                      : "Fortsetzung bestätigen"}
                  </h4>
                  <p className="mt-1 text-sm leading-6 text-stone-600">
                    {pauseAction === "pause"
                      ? "Die Sperre gilt sofort nach dem Speichern."
                      : "Es wird jetzt keine E-Mail verschickt. Der Fall geht zurück in den regulären Workflow und durchläuft vor jedem späteren Versand alle Live-Prüfungen."}
                  </p>
                </div>
                <label className="grid gap-1.5 text-sm font-semibold text-stone-700">
                  <span>
                    {pauseAction === "pause"
                      ? "Warum wird pausiert?"
                      : "Warum darf der Mahnprozess weiterlaufen?"}
                  </span>
                  <textarea
                    value={pauseReason}
                    onChange={(event) => setPauseReason(event.target.value)}
                    minLength={3}
                    maxLength={500}
                    rows={3}
                    autoFocus
                    className="rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal outline-none focus:border-[#fa31a2]"
                    placeholder="Kurze interne Begründung"
                  />
                </label>
                {pauseAction === "pause" ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1.5 text-sm font-semibold text-stone-700">
                      <span>Art der Pause</span>
                      <select
                        value={pauseMode}
                        onChange={(event) =>
                          setPauseMode(event.target.value as "manual" | "until_date")
                        }
                        className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
                      >
                        <option value="until_date">Automatisch wieder prüfen</option>
                        <option value="manual">Bis zur manuellen Freigabe</option>
                      </select>
                    </label>
                    {pauseMode === "until_date" ? (
                      <label className="grid gap-1.5 text-sm font-semibold text-stone-700">
                        <span>Wiedervorlage</span>
                        <input
                          type="datetime-local"
                          value={pauseUntil}
                          onChange={(event) => setPauseUntil(event.target.value)}
                          className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
                        />
                      </label>
                    ) : null}
                  </div>
                ) : null}
                <div className="flex flex-wrap justify-end gap-3">
                  <button
                    type="button"
                    onClick={onPauseCancel}
                    disabled={actionBusy}
                    className="h-11 rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold"
                  >
                    Abbrechen
                  </button>
                  <button
                    type="button"
                    onClick={onPauseSubmit}
                    disabled={actionBusy || pauseReason.trim().length < 3 || (pauseAction === "pause" && pauseMode === "until_date" && !pauseUntil)}
                    className={`inline-flex h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-40 ${pauseAction === "pause" ? "bg-amber-700" : "bg-emerald-800"}`}
                  >
                    {pauseAction === "pause" ? <CirclePause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                    {actionBusy
                      ? "Wird gespeichert"
                      : pauseAction === "pause"
                        ? "Pause jetzt aktivieren"
                        : "Sicher fortsetzen"}
                  </button>
                </div>
              </div>
            ) : null}
          </section>
          {entry.paymentReviewNote ? (
            <section className="rounded-[22px] border border-emerald-200 bg-emerald-50 p-5 text-emerald-950">
              <h3 className="font-semibold">Geprüfte Zahlungszuordnung</h3>
              <p className="mt-1 text-sm leading-6">{entry.paymentReviewNote}</p>
            </section>
          ) : null}
          {entry.paymentException ? (
            <section className="rounded-[22px] border border-amber-200 bg-amber-50 p-5 text-amber-950">
              <h3 className="font-semibold">{entry.paymentExceptionTag ? "Bezahlter Shopify-Ausnahmefall" : "Zahlung belegt – Buchung offen"}</h3>
              <p className="mt-1 text-sm leading-6">
                {entry.paymentExceptionTag
                  ? "Die Forderung ist ausgeglichen, aber der Tag „" + entry.paymentExceptionTag + "“ ist gesetzt."
                  : "Die Zahlung ist nachgewiesen und vom offenen Gesamtbetrag abgezogen. Die Zuordnung in Shopify/Abrechnung fehlt noch."}
                {" "}Der Fall bleibt zur Datenprüfung sichtbar; es wird keine weitere Mahn-E-Mail geplant.
              </p>
            </section>
          ) : null}
          <section className="rounded-[22px] border border-stone-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-stone-950">
                  Versand- und Zustellnachweis
                </h3>
                <p className="mt-1 max-w-xl text-sm leading-6 text-stone-500">
                  Eine Sendungsnummer belegt den Versandweg. Erst ein
                  gespeicherter Carrier-Zustellzeitpunkt belegt in dieser Akte
                  die Zustellung; ein separates POD-Dokument ist damit noch
                  nicht archiviert.
                </p>
              </div>
              <span
                className={`rounded-full border px-3 py-1 text-xs font-semibold ${entry.carrierDeliveryConfirmed ? "border-emerald-200 bg-emerald-50 text-emerald-800" : entry.hasTracking ? "border-amber-200 bg-amber-50 text-amber-800" : "border-stone-200 bg-stone-50 text-stone-600"}`}
              >
                {entry.carrierDeliveryConfirmed
                  ? "Carrier-Zustellung bestätigt"
                  : entry.hasTracking
                    ? "Nur Tracking vorhanden"
                    : "Kein Tracking hinterlegt"}
              </span>
            </div>
            {entry.shipments.length ? (
              <div className="mt-4 grid gap-3">
                {entry.shipments.map((shipment) => (
                  <article
                    key={shipment.id}
                    className="rounded-2xl border border-stone-200 bg-[#faf8f4] p-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">
                          {shipment.carrier}
                        </p>
                        {shipment.trackingNumber ? (
                          <p className="mt-1 break-all font-semibold text-stone-950">
                            {shipment.trackingNumber}
                          </p>
                        ) : (
                          <p className="mt-1 text-sm text-stone-600">
                            Keine Sendungsnummer
                          </p>
                        )}
                      </div>
                      {shipment.trackingUrl ? (
                        <a
                          href={shipment.trackingUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 rounded-xl border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-800"
                        >
                          Tracking öffnen{" "}
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : null}
                    </div>
                    <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                      <div>
                        <dt className="text-xs text-stone-500">Versandt</dt>
                        <dd className="mt-1 font-semibold text-stone-800">
                          {dateLabel(shipment.shippedAt, true)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-stone-500">Zugestellt</dt>
                        <dd className="mt-1 font-semibold text-stone-800">
                          {dateLabel(shipment.deliveredAt, true)}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-stone-500">
                          Letzter Carrier-Abgleich
                        </dt>
                        <dd className="mt-1 font-semibold text-stone-800">
                          {dateLabel(shipment.lastCarrierSyncAt, true)}
                        </dd>
                      </div>
                    </dl>
                  </article>
                ))}
              </div>
            ) : (
              <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                {entry.fulfillmentStatus.toLowerCase() === "fulfilled"
                  ? "Shopify meldet Fulfilled, aber in der Versandakte fehlt noch eine Sendungsnummer."
                  : "Für diese Bestellung ist noch keine Sendung in der Versandakte vorhanden."}
              </p>
            )}
            <p className="mt-4 text-xs leading-5 text-stone-500">
              Empfohlen für die nächste Ausbaustufe: Carrier-POD oder
              Zustell-PDF automatisch abrufen und dauerhaft an dieser Fallakte
              archivieren, bevor der Carrier-Link abläuft.
            </p>
          </section>
          {entry.courtEvent ? (
            <section className="rounded-[22px] border border-violet-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-600">
                    Offizielles gerichtliches Mahnverfahren
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-stone-950">
                    Aktueller Verfahrensstand
                  </h3>
                </div>
                <CourtStatusBadge entry={entry} />
              </div>
              {entry.courtEvent.eventType === "application_draft_created" ? (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-950">
                  Der amtliche Barcode-PDF-Antrag wurde erstellt. Er wurde noch
                  nicht beim Mahngericht eingereicht, noch nicht gerichtlich
                  geprüft und noch nicht als gelber Brief zugestellt.
                </p>
              ) : (
                <p className="mt-4 text-sm leading-6 text-stone-600">
                  Der Verfahrensstand wird getrennt von Mahnstufe,
                  Insolvenzprüfung und Kunden-E-Mails geführt. Dadurch wird ein
                  Entwurf niemals mit Einreichung oder Zustellung verwechselt.
                </p>
              )}
              <p className="mt-3 text-xs text-stone-500">
                Erfasst am {dateLabel(entry.courtEvent.occurredOn)}
                {entry.courtEvent.sourceReference
                  ? ` · Nachweis ${entry.courtEvent.sourceReference}`
                  : ""}
              </p>
              {entry.courtEvent.note ? (
                <p className="mt-1 text-xs leading-5 text-stone-500">
                  {entry.courtEvent.note}
                </p>
              ) : null}
            </section>
          ) : null}
          {entry.courtReview || entry.insolvencyCheck ? (
            <section className="rounded-[22px] border border-violet-200 bg-violet-50 p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-violet-950">
                    Amtliche Insolvenzprüfung
                  </h3>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-violet-800">
                    Beim Status „Gericht prüfen“ wird die kostenlose amtliche
                    Insolvenzbekanntmachung automatisch als Einzelabruf geprüft.
                    Das Ergebnis entscheidet nicht automatisch über einen
                    gerichtlichen Mahnantrag.
                  </p>
                </div>
                <InsolvencyCheckButton
                  entry={entry}
                  onOpen={onInsolvencyOpen}
                />
              </div>
            </section>
          ) : null}
          <details id="court-preparation" open={courtOpen || undefined} className="rounded-[22px] border border-violet-200 bg-white p-5">
            <summary className="cursor-pointer font-semibold text-violet-950">Gelber Brief – gerichtlichen Mahnantrag vorbereiten</summary>
            <section className="mt-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-violet-700">
                    Amtlicher Barcode-Antrag
                  </p>
                  <h3 className="mt-1 text-lg font-semibold text-stone-950">
                    Gerichtlichen Mahnantrag vorbereiten
                  </h3>
                  <p className="mt-1 max-w-xl text-sm leading-6 text-stone-600">
                    Der Ein-Klick-Ablauf füllt online-mahnantrag.de aus, prüft
                    die amtliche PDF und sendet sie ausschließlich intern zur
                    Unterschrift. Er reicht nichts beim Gericht ein und
                    versendet keine Kundenmail.
                  </p>
                </div>
                {!entry.courtEvent ? (
                  <button
                    onClick={onCourtProfileOpen}
                    disabled={actionBusy || courtPreparationBlockers(entry).length > 0}
                    className="rounded-xl border border-violet-300 bg-violet-50 px-4 py-2.5 text-sm font-semibold text-violet-900 disabled:opacity-50"
                  >
                    Gerichtsdaten prüfen
                  </button>
                ) : null}
              </div>
              <p className="mt-3 text-sm text-stone-600">Auch vor Stufe 6 möglich. Zuerst offene Forderung, Zahlungsfrist, Anschrift, Kundenverlauf und Insolvenz prüfen. Bestehende Sperren bleiben wirksam.</p>
              {courtPreparationBlockers(entry).length > 0 ? <ul className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                {courtPreparationBlockers(entry).map(reason => <li key={reason}>{reason}</li>)}
              </ul> : null}
              <button type="button" onClick={onCourtInsolvency}
                disabled={actionBusy || courtPreparationBlockers(entry).length > 0}
                className="mt-3 rounded-xl border border-violet-300 px-3 py-2 text-sm font-semibold disabled:opacity-40">Insolvenz aktuell prüfen</button>
              {entry.insolvencyCheck ? <p className="mt-2 text-sm">{entry.insolvencyCheck.resultLabel} · {dateLabel(entry.insolvencyCheck.checkedAt, true)}</p> : null}
              {detail.courtProfile ? (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950">
                  <p className="font-semibold">
                    Daten geprüft: {detail.courtProfile.legalName}{" "}
                    {detail.courtProfile.legalForm}
                  </p>
                  <p className="mt-1">
                    {detail.courtProfile.street}, {detail.courtProfile.postalCode}{" "}
                    {detail.courtProfile.city} · {detail.courtProfile.registerCourt}{" "}
                    {detail.courtProfile.registerType}{" "}
                    {detail.courtProfile.registerNumber}
                  </p>
                  <p className="mt-1 text-xs text-emerald-800">
                    Geprüft am {dateLabel(detail.courtProfile.verifiedAt, true)} ·{" "}
                    {detail.courtProfile.representatives
                      .map((person) => `${person.function} ${person.name}`)
                      .join("; ")}
                  </p>
                </div>
              ) : (
                <p className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                  Aktuelle Registeranschrift, Rechtsform und Vertretung sind
                  noch nicht als geprüft gespeichert.
                </p>
              )}
              {detail.courtDraftJob ? (
                <p className="mt-3 rounded-xl border border-stone-200 bg-stone-50 p-3 text-sm text-stone-700">
                  Letzter PDF-Auftrag: {detail.courtDraftJob.status} ·{" "}
                  {dateLabel(detail.courtDraftJob.updatedAt, true)}
                  {detail.courtDraftJob.pdfFilename
                    ? ` · ${detail.courtDraftJob.pdfFilename}`
                    : ""}
                </p>
              ) : null}
              {detail.courtProfile && !entry.courtEvent ? (
                <button
                  onClick={onCourtPreview}
                  disabled={actionBusy}
                  className="mt-4 inline-flex items-center gap-2 rounded-xl bg-violet-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  <Gavel className="h-4 w-4" />
                  {actionBusy
                    ? "Vorprüfung läuft"
                    : "Amtlichen Antrag vorbereiten"}
                </button>
              ) : null}
              {courtPreview ? (
                <div className="mt-4 grid gap-4 rounded-2xl border border-violet-200 bg-violet-50 p-4">
                  <div className="grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-xs text-violet-700">Antragsgegner</p>
                      <p className="mt-1 font-semibold">{courtPreview.debtorLabel}</p>
                    </div>
                    <div>
                      <p className="text-xs text-violet-700">Hauptforderung</p>
                      <p className="mt-1 font-semibold">
                        {money(courtPreview.amountCents, courtPreview.currency)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-violet-700">Rechnung</p>
                      <p className="mt-1 font-semibold">
                        {courtPreview.invoiceNumber} vom{" "}
                        {dateLabel(courtPreview.invoiceDate)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-violet-700">Interner Empfänger</p>
                      <p className="mt-1 break-all font-semibold">
                        {courtPreview.internalRecipient || "Nicht konfiguriert"}
                      </p>
                    </div>
                  </div>
                  {courtPreview.warnings.length ? (
                    <ul className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
                      {courtPreview.warnings.map((warning) => (
                        <li key={warning}>- {warning}</li>
                      ))}
                    </ul>
                  ) : null}
                  {courtPreview.blockers.length ? (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
                      <p className="font-semibold">Vorbereitung ist blockiert</p>
                      <ul className="mt-2 grid gap-1">
                        {courtPreview.blockers.map((blocker) => (
                          <li key={blocker}>- {blocker}</li>
                        ))}
                      </ul>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                      Vorprüfung bestanden. Nach Bestätigung wird ausschließlich
                      die amtliche PDF erzeugt und intern versendet.
                    </div>
                  )}
                  {courtPreview.allowed ? (
                    <div className="grid gap-3">
                      <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={courtChecksConfirmed} onChange={event => setCourtChecksConfirmed(event.target.checked)} />
                        Ich habe Forderung, Zahlung, Frist, Schuldneranschrift, Kundenverlauf und Insolvenzprüfung geprüft und möchte den Antrag zur Unterschrift erstellen lassen.
                      </label>
                      <label className="grid gap-1.5 text-sm font-semibold text-stone-700">
                        Zur Bestätigung exakt eingeben
                        <code className="w-fit rounded-lg bg-stone-950 px-2 py-1 text-xs text-white">
                          {courtPreview.confirmationPhrase}
                        </code>
                        <input
                          value={courtConfirmation}
                          onChange={(event) =>
                            setCourtConfirmation(event.target.value)
                          }
                          autoComplete="off"
                          className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal"
                        />
                      </label>
                      <button
                        onClick={onCourtPrepare}
                        disabled={
                          !courtChecksConfirmed ||
                          actionBusy ||
                          courtConfirmation !== courtPreview.confirmationPhrase
                        }
                        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-violet-900 px-4 text-sm font-semibold text-white disabled:opacity-40"
                      >
                        <MailCheck className="h-4 w-4" />
                        {actionBusy
                          ? "Amtliche PDF wird erstellt"
                          : "PDF erstellen und intern senden"}
                      </button>
                      <p className="text-xs leading-5 text-violet-800">
                        Danach: PDF prüfen, einseitig ausdrucken, unterschreiben
                        und per Post an das im Antrag genannte Amtsgericht Hagen
                        senden. Erst das Gericht kann den gelben Brief zustellen.
                      </p>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          </details>
          <section className="rounded-[22px] border border-stone-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-stone-950">
                  Nächste Aktion
                </h3>
                <p className="mt-1 text-sm text-stone-500">
                  Vor jedem Versand werden Shopify, Easybill, Sperren, Antworten
                  und der Einmal-Schlüssel erneut geprüft.
                </p>
              </div>
              {entry.nextStage && sendConfigured ? (
                <button
                  onClick={onPreview}
                  disabled={loading || actionBusy}
                  className="inline-flex items-center gap-2 rounded-xl bg-stone-950 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50"
                >
                  <ShieldAlert className="h-4 w-4" />
                  {loading
                    ? "Prüfung läuft"
                    : `Nächste Stufe prüfen (Stufe ${entry.nextStage})`}
                </button>
              ) : null}
            </div>
            <div
              className={`mt-4 rounded-xl border p-4 text-sm ${entry.legalReviewReady ? "border-violet-200 bg-violet-50 text-violet-900" : entry.finalReminderWaiting ? "border-indigo-200 bg-indigo-50 text-indigo-900" : "border-stone-200 bg-stone-50 text-stone-700"}`}
            >
              <p className="font-semibold">{entry.nextActionLabel}</p>
              <NextActionSchedule entry={entry} />
              {entry.legalReviewReady ? (
                <p className="mt-1">
                  Die letzte Mahnstufe liegt mindestens sieben Tage zurück. Die
                  amtliche Insolvenzbekanntmachung wird automatisch geprüft.
                  Zahlung, Forderungsbelege und der gerichtliche Mahnantrag
                  bleiben eine bewusste manuelle Entscheidung.
                </p>
              ) : entry.finalReminderWaiting ? (
                <p className="mt-1">
                  Die letzte Frist läuft bis{" "}
                  {dateLabel(entry.legalReviewDueAt, true)}. Bis dahin ist noch
                  keine gerichtliche Prüfung fällig.
                </p>
              ) : entry.nextStage ? (
                <p className="mt-1">
                  Der bestehende TICKET-099-Sender übernimmt die nächste Stufe
                  automatisch zum belegten Termin. Ein manueller Sonderversand
                  ist nur bei gesonderter Freischaltung möglich.
                </p>
              ) : (
                <p className="mt-1">
                  Für diesen Fall ist keine weitere automatische E-Mail-Stufe
                  bestimmbar. Sperren und Datenhinweise in der Fallakte prüfen.
                </p>
              )}
            </div>
            {preview ? (
              <div className="mt-4 space-y-4 rounded-2xl border border-stone-200 bg-[#faf8f4] p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <p className="text-xs text-stone-500">Nächster Schritt</p>
                    <p className="mt-1 font-semibold text-stone-900">
                      Stufe {preview.nextStage}: {preview.nextStageLabel}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500">Empfänger</p>
                    <p className="mt-1 break-all font-semibold text-stone-900">
                      {preview.recipient}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500">Geplanter Termin</p>
                    <p className="mt-1 font-semibold text-stone-900">
                      {dateLabel(preview.scheduledAt, true)}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-stone-500">Anlage</p>
                    <p className="mt-1 font-semibold text-stone-900">
                      {preview.attachmentRequired
                        ? "Easybill-Rechnung erforderlich"
                        : "Keine Anlage"}
                    </p>
                  </div>
                </div>
                {preview.blockers.length ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
                    <p className="text-sm font-semibold text-amber-900">
                      Versand ist blockiert
                    </p>
                    <ul className="mt-2 grid gap-1 text-sm text-amber-900">
                      {preview.blockers.map((blocker) => (
                        <li key={blocker}>- {blocker}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
                    Vorprüfung bestanden. Der Versand-Workflow prüft die
                    Live-Daten unmittelbar vor der E-Mail noch einmal.
                  </div>
                )}
                {preview.allowed ? (
                  <div className="grid gap-3">
                    <label className="grid gap-1.5 text-sm font-semibold text-stone-700">
                      <span>Optionale interne Notiz</span>
                      <textarea
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        maxLength={500}
                        rows={2}
                        className="rounded-xl border border-stone-300 bg-white px-3 py-2 font-normal outline-none focus:border-[#fa31a2]"
                        placeholder="Warum wird diese Stufe jetzt manuell angestoßen?"
                      />
                    </label>
                    <label className="grid gap-1.5 text-sm font-semibold text-stone-700">
                      <span>Zur Bestätigung exakt eingeben</span>
                      <code className="w-fit rounded-lg bg-stone-950 px-2 py-1 text-xs text-white">
                        {preview.confirmationPhrase}
                      </code>
                      <input
                        value={confirmation}
                        onChange={(event) =>
                          setConfirmation(event.target.value)
                        }
                        className="h-11 rounded-xl border border-stone-300 bg-white px-3 font-normal outline-none focus:border-[#fa31a2]"
                        autoComplete="off"
                      />
                    </label>
                    <button
                      onClick={onSend}
                      disabled={
                        actionBusy ||
                        confirmation !== preview.confirmationPhrase ||
                        !sendConfigured
                      }
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 text-sm font-semibold text-white transition hover:bg-rose-800 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Send className="h-4 w-4" />
                      {actionBusy
                        ? "Versand wird geprüft"
                        : `Stufe ${preview.nextStage} jetzt senden`}
                    </button>
                    {!sendConfigured ? (
                      <p className="text-xs leading-5 text-amber-800">
                        Der geschützte manuelle Versandkanal ist in dieser
                        Umgebung noch nicht freigeschaltet. Vorschau und alle
                        Prüfungen funktionieren bereits; ohne Freigabe kann
                        keine Kundenmail ausgelöst werden.
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
            {error ? (
              <p className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
                {error}
              </p>
            ) : null}
            {notice ? (
              <p
                aria-live="polite"
                className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800"
              >
                {notice}
              </p>
            ) : null}
          </section>
          <section className="rounded-[22px] border border-stone-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-semibold text-stone-950">
                  Fallakte
                </h3>
                <p className="mt-1 text-sm text-stone-500">
                  Chronologisch aus Shopify, Easybill, Outlook und
                  Mahnnachweisen.
                </p>
              </div>
              <div className="flex gap-2">
                {entry.shopifyUrl ? (
                  <a
                    href={entry.shopifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold"
                  >
                    Shopify
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
                {entry.easybillUrl ? (
                  <a
                    href={entry.easybillUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl border border-stone-300 px-3 py-2 text-xs font-semibold"
                  >
                    Easybill
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                ) : null}
              </div>
            </div>
            <ol className="mt-5 space-y-0">
              {detail.timeline.map((item, index) => (
                <li
                  key={item.id}
                  className="grid grid-cols-[1.25rem_minmax(0,1fr)] gap-3"
                >
                  <div className="flex flex-col items-center">
                    <span
                      className={`mt-1 h-3 w-3 rounded-full ${item.direction === "inbound" ? "bg-amber-500" : item.direction === "outbound" ? "bg-[#fa31a2]" : "bg-stone-400"}`}
                    />
                    {index < detail.timeline.length - 1 ? (
                      <span className="min-h-14 w-px flex-1 bg-stone-200" />
                    ) : null}
                  </div>
                  <div className="pb-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-stone-900">
                        {item.title}
                      </p>
                      <time className="text-xs text-stone-500">
                        {dateLabel(item.occurredAt, true)}
                      </time>
                    </div>
                    {item.detail ? (
                      <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-stone-600">
                        {item.detail}
                      </p>
                    ) : null}
                    <p className="mt-1 text-xs text-stone-400">
                      {item.source}
                      {item.stage ? ` - Stufe ${item.stage}` : ""}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            {!detail.timeline.length ? (
              <p className="mt-4 text-sm text-stone-500">
                Noch keine Verlaufseinträge.
              </p>
            ) : null}
          </section>
        </div>
      </section>
    </div>
  );
}

export function DunningOpsClient({
  initialHasSession,
  opsEnabled,
  localMode,
}: {
  initialHasSession: boolean;
  opsEnabled: boolean;
  localMode: boolean;
}) {
  const [calling, setCalling] = useState(false);
  useEffect(() => setCalling(new URLSearchParams(window.location.search).get("telefonaktion") === "1"), []);
  const [hasSession, setHasSession] = useState(initialHasSession);
  const [password, setPassword] = useState("");
  const dashboardRequest = useRef(0);
  const mutationPending = useRef(false);
  const [dashboard, setDashboard] = useState<DunningDashboard | null>(null);
  const [filters, setFilters] = useState<Filters>(INITIAL_FILTERS);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<DunningCaseDetail | null>(null);
  const [openingCase, setOpeningCase] = useState<DunningCaseSummary | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailRequest = useRef<AbortController | null>(null);
  useEffect(() => () => detailRequest.current?.abort(), []);
  const [insolvencyCase, setInsolvencyCase] =
    useState<DunningCaseSummary | null>(null);
  const [detailLoadingKey, setDetailLoadingKey] = useState<string | null>(null);
  const [preview, setPreview] = useState<DunningActionPreview | null>(null);
  const [courtPreview, setCourtPreview] =
    useState<DunningCourtApplicationPreview | null>(null);
  const [courtProfileOpen, setCourtProfileOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [courtConfirmation, setCourtConfirmation] = useState("");
  const [note, setNote] = useState("");
  const [courtOpen, setCourtOpen] = useState(false);
  const [pauseAction, setPauseAction] = useState<"pause" | "resume" | null>(null);
  const [pauseReason, setPauseReason] = useState("");
  const [pauseMode, setPauseMode] = useState<"manual" | "until_date">("until_date");
  const [pauseUntil, setPauseUntil] = useState("");

  useEffect(() => {
    if (hasSession || localMode) void loadDashboard();
  }, [hasSession, localMode]);
  useEffect(() => {
    const query = new URLSearchParams(window.location.search).get("q")?.trim();
    if (query) setFilters((current) => ({ ...current, query }));
  }, []);
  const visibleCases = useMemo(
    () => applyFilters(dashboard?.cases || [], filters),
    [dashboard, filters],
  );
  const liveSourcesFresh = Boolean(
    dashboard?.sourceHealth.intakeFresh &&
      dashboard?.sourceHealth.historicalFresh !== false &&
      dashboard?.sourceHealth.shopifyLive &&
      dashboard?.sourceHealth.shopifyMirrorFresh &&
      dashboard?.sourceHealth.bankFresh,
  );

  async function login() {
    setError(null);
    const response = await fetch("/api/ops/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: password }),
    });
    if (!response.ok) return setError("Ops-Login fehlgeschlagen.");
    setHasSession(true);
    setPassword("");
  }

  useEffect(() => {
    if (!hasSession && !localMode) return;
    const interval = window.setInterval(() => {
      void loadDashboard(true);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(interval);
  }, [hasSession, localMode]);

  async function loadDashboard(silent = false) {
    const requestId = ++dashboardRequest.current;
    if (!silent) { setLoading(true); setError(null); }
    try {
      const response = await fetch("/api/ops/dunning", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.error || "Mahnwesen konnte nicht geladen werden.",
        );
      if (requestId === dashboardRequest.current && !mutationPending.current) setDashboard(payload.dashboard);
    } catch (loadError) {
      if (requestId === dashboardRequest.current && !mutationPending.current) {
        const message = loadError instanceof Error ? loadError.message : "Unbekannter Fehler.";
        setError(current => silent && current ? current : message);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }

  function closeCase() {
    detailRequest.current?.abort();
    detailRequest.current = null;
    setOpeningCase(null);
    setSelected(null);
    setDetailLoadingKey(null);
    setDetailError(null);
    setPreview(null);
    setCourtPreview(null);
    setCourtProfileOpen(false);
    cancelPauseAction();
  }

  async function openCase(entry: DunningCaseSummary) {
    if (mutationPending.current) return;
    detailRequest.current?.abort();
    const request = new AbortController();
    detailRequest.current = request;
    setSelected(null);
    setOpeningCase(entry);
    setDetailError(null);
    setDetailLoadingKey(entry.key);
    setActionError(null);
    setNotice(null);
    setPreview(null);
    setCourtPreview(null);
    setCourtProfileOpen(false);
    setConfirmation("");
    setCourtConfirmation("");
    setNote("");
    setPauseAction(null);
    setPauseReason("");
    setPauseMode("until_date");
    setPauseUntil("");
    try {
      const response = await fetch(
        `/api/ops/dunning/${encodeURIComponent(entry.key)}`,
        { cache: "no-store", signal: request.signal },
      );
      const payload = await response.json();
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.error || "Fallakte konnte nicht geladen werden.",
        );
      if (request.signal.aborted) return;
      setSelected(payload.detail);
      setOpeningCase(null);
    } catch (detailError) {
      if (request.signal.aborted) return;
      setDetailError(
        detailError instanceof Error
          ? detailError.message
          : "Fallakte konnte nicht geladen werden.",
      );
    } finally {
      if (detailRequest.current === request) setDetailLoadingKey(null);
    }
  }

  async function previewNextStage() {
    if (!selected) return;
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    setConfirmation("");
    try {
      const response = await fetch(
        `/api/ops/dunning/${encodeURIComponent(selected.case.key)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "preview_next_stage" }),
        },
      );
      const payload = await response.json();
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.blockers?.join("; ") ||
            payload.error ||
            "Nächste Stufe konnte nicht geprüft werden.",
        );
      setPreview(payload.preview);
    } catch (previewError) {
      setActionError(
        previewError instanceof Error
          ? previewError.message
          : "Vorprüfung fehlgeschlagen.",
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function sendNextStage() {
    if (!selected || !preview) return;
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const idempotencyKey = `ops-dunning:${selected.case.shopifyOrderId}:S${preview.nextStage}:${crypto.randomUUID()}`;
      const response = await fetch(
        `/api/ops/dunning/${encodeURIComponent(selected.case.key)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "send_next_stage",
            confirmation,
            expectedStage: preview.nextStage,
            expectedSnapshotHash: preview.snapshotHash,
            idempotencyKey,
            note,
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.error || "Versand konnte nicht gestartet werden.",
        );
      setNotice(
        "Versandprüfung wurde angenommen. Die Live-Gates und der Versandnachweis laufen jetzt im Mahnworkflow.",
      );
      setPreview(null);
      setConfirmation("");
      setNote("");
      await Promise.all([loadDashboard(), openCase(selected.case)]);
    } catch (sendError) {
      setActionError(
        sendError instanceof Error
          ? sendError.message
          : "Versand fehlgeschlagen.",
      );
    } finally {
      setActionBusy(false);
    }
  }

  function openPauseAction(action: "pause" | "resume") {
    setPauseAction(action);
    setPauseReason("");
    setPauseMode("until_date");
    setPauseUntil("");
    setActionError(null);
    setNotice(null);
  }

  function cancelPauseAction() {
    setPauseAction(null);
    setPauseReason("");
    setPauseUntil("");
  }

  async function submitPauseAction(weeks?: 1 | 2, entry?: DunningCaseSummary) {
    const action = weeks ? "pause" : pauseAction;
    const selectedCase = entry || selected?.case;
    if (!selectedCase || !action || actionBusy) return;
    const reason = weeks ? `Manuell um ${weeks} Woche${weeks === 1 ? "" : "n"} verschoben` : pauseReason.trim();
    if (reason.length < 3) return;
    let pauseUntilIso: string | null = weeks ? dunningPauseUntil(weeks) : null;
    if (!weeks && action === "pause" && pauseMode === "until_date") {
      const timestamp = Date.parse(pauseUntil);
      if (!Number.isFinite(timestamp) || timestamp <= Date.now()) {
        setActionError("Die Wiedervorlage muss in der Zukunft liegen.");
        return;
      }
      pauseUntilIso = new Date(timestamp).toISOString();
    }
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    try {
      const response = await fetch(
        `/api/ops/dunning/${encodeURIComponent(selectedCase.key)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: action === "pause" ? "pause_dunning" : "resume_dunning",
            reason,
            pauseMode: action === "pause" ? (weeks ? "until_date" : pauseMode) : undefined,
            pauseUntil: action === "pause" ? pauseUntilIso : undefined,
            expectedPauseSnapshotHash: selectedCase.pauseSnapshotHash,
            idempotencyKey: `ops-dunning-pause:${selectedCase.orderNumber.slice(1)}:${action}:${crypto.randomUUID()}`,
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        if (payload.error === "DUNNING_PAUSE_SEND_IN_PROGRESS")
          throw new Error(
            "Für diesen Fall wird gerade eine E-Mail vorbereitet. Bitte warten Sie kurz, laden Sie die Fallakte neu und pausieren Sie dann erneut.",
          );
        if (["stale_preview", "dunning_pause_state_changed", "DUNNING_PAUSE_STALE", "DUNNING_PAUSE_STATE_CHANGED"].includes(payload.error))
          throw new Error("Der Pausenstatus wurde inzwischen geändert. Die Fallakte wird neu geladen.");
        throw new Error(payload.error || "Pausenstatus konnte nicht gespeichert werden.");
      }
      setPauseAction(null);
      setPauseReason("");
      setPauseUntil("");
      await Promise.all([loadDashboard(), openCase(selectedCase)]);
      setNotice(
        action === "pause"
          ? "Der Mahnprozess ist pausiert. Für diesen Fall wird keine automatische Kundenmail versendet."
          : "Der Mahnprozess ist wieder freigegeben. Vor einem späteren Versand prüft der Workflow Zahlung, Restbetrag, Antworten und Sperren erneut.",
      );
    } catch (pauseError) {
      const message =
        pauseError instanceof Error
          ? pauseError.message
          : "Pausenstatus konnte nicht gespeichert werden.";
      await Promise.all([loadDashboard(), openCase(selectedCase)]);
      setActionError(message);
    } finally {
      setActionBusy(false);
    }
  }

  async function nominateCourt(entry: DunningCaseSummary) {
    if (actionBusy || mutationPending.current || entry.courtNomination) return;
    if (!window.confirm(courtNominationConfirmation(entry.orderNumber, entry.orderCreatedAt))) return;
    mutationPending.current = true;
    ++dashboardRequest.current;
    setActionBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch(`/api/ops/dunning/${encodeURIComponent(entry.key)}/actions`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "nominate_court", confirmation: `VORMERKEN ${entry.orderNumber}`, idempotencyKey: crypto.randomUUID() }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.blockers?.join(" ") || payload.error || "Vormerkung konnte nicht gespeichert werden.");
      setDashboard(current => current ? { ...current, cases: current.cases.map(item => item.key === entry.key ? { ...item, courtNomination: payload.nomination } : item) } : current);
      setSelected(current => current?.case.key === entry.key ? { ...current, case: { ...current.case, courtNomination: payload.nomination } } : current);
      setNotice(`${entry.orderNumber}: Gelber Brief vorgemerkt am ${dateLabel(payload.nomination.at, true)} · ${payload.nomination.actor}. Noch nicht erstellt oder versandt.`);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Vormerkung konnte nicht bestätigt werden. Bitte neu laden.");
    } finally { mutationPending.current = false; setActionBusy(false); void loadDashboard(true); }
  }

  async function previewCourtApplication() {
    if (!selected) return;
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    setCourtConfirmation("");
    try {
      const response = await fetch(
        `/api/ops/dunning/${encodeURIComponent(selected.case.key)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "preview_court_application" }),
        },
      );
      const payload = await response.json();
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.error || "Gerichtlicher Antrag konnte nicht geprüft werden.",
        );
      setCourtPreview(payload.preview);
    } catch (previewError) {
      setActionError(
        previewError instanceof Error
          ? previewError.message
          : "Gerichtliche Vorprüfung fehlgeschlagen.",
      );
    } finally {
      setActionBusy(false);
    }
  }

  async function recordCall(note: string, id: string): Promise<boolean> {
    if (!selected || actionBusy || mutationPending.current) return false;
    const entry = selected.case;
    mutationPending.current = true; ++dashboardRequest.current;
    setActionBusy(true); setActionError(null); setNotice(null);
    try {
      const response = await fetch(`/api/ops/dunning/${encodeURIComponent(entry.key)}/actions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "record_phone_call", note, idempotencyKey: id }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.error || "Anruf konnte nicht gespeichert werden");
      const updateEntry = (item: DunningCaseSummary) => item.key === entry.key ? { ...item, phoneCalls: [payload.call, ...(item.phoneCalls || []).filter(call => call.id !== payload.call.id)] } : item;
      setDashboard(current => current ? { ...current, cases: current.cases.map(updateEntry) } : current);
      setSelected(current => current?.case.key === entry.key ? { ...current, case: updateEntry(current.case) } : current);
      setNotice(`${entry.orderNumber}: Anruf gespeichert am ${dateLabel(payload.call.at, true)} · ${payload.call.actor}.`); return true;
    } catch (error) { setActionError(error instanceof Error ? error.message : "Speichern fehlgeschlagen"); return false; }
    finally { mutationPending.current = false; setActionBusy(false); void loadDashboard(true); }
  }

  async function checkCourtInsolvency() {
    if (!selected || actionBusy) return;
    const entry = selected.case;
    setActionBusy(true); setActionError(null); setNotice(null); setCourtPreview(null);
    try {
      const response = await fetch(`/api/ops/dunning/${encodeURIComponent(entry.key)}/actions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "check_court_insolvency" }),
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) throw new Error(payload.blockers?.join(" · ") || payload.error || "Insolvenzprüfung fehlgeschlagen");
      await Promise.all([loadDashboard(), openCase(entry)]);
      setNotice(payload.result.action === "skipped"
        ? "Kein neuer Prüflauf gestartet. Bitte den vorhandenen Prüfstatus und die verbleibenden Blockaden in der Fallakte beachten."
        : payload.result.resultCode === "technical_error"
          ? "Insolvenzprüfung technisch fehlgeschlagen. Antrag bleibt gesperrt; bitte später erneut prüfen."
          : "Prüflauf abgeschlossen. Das Ergebnis und verbleibende Blockaden stehen in der Fallakte.");
    } catch (error) { setActionError(error instanceof Error ? error.message : "Insolvenzprüfung fehlgeschlagen"); }
    finally { setActionBusy(false); }
  }

  async function prepareCourtApplication() {
    if (!selected || !courtPreview) return;
    setActionBusy(true);
    setActionError(null);
    setNotice(null);
    const selectedCase = selected.case;
    try {
      const idempotencyKey = `ops-court:${selectedCase.shopifyOrderId || selectedCase.orderNumber}:${crypto.randomUUID()}`;
      const response = await fetch(
        `/api/ops/dunning/${encodeURIComponent(selectedCase.key)}/actions`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "prepare_court_application",
            confirmation: courtConfirmation,
            expectedSnapshotHash: courtPreview.snapshotHash,
            idempotencyKey,
          }),
        },
      );
      const payload = await response.json();
      if (!response.ok || !payload.ok)
        throw new Error(
          payload.error || "Amtliche PDF konnte nicht vorbereitet werden.",
        );
      setCourtPreview(null);
      setCourtConfirmation("");
      await Promise.all([loadDashboard(), openCase(selectedCase)]);
      setNotice(
        "Die amtliche Barcode-PDF wurde intern zur Unterschrift versendet. Sie ist noch nicht beim Gericht eingereicht.",
      );
    } catch (prepareError) {
      setActionError(
        prepareError instanceof Error
          ? prepareError.message
          : "Amtliche PDF konnte nicht vorbereitet werden.",
      );
    } finally {
      setActionBusy(false);
    }
  }

  if (calling && opsEnabled && (hasSession || localMode)) return <Calls />;
  if (!opsEnabled)
    return (
      <main className="min-h-screen bg-stone-100 p-8 text-stone-700">
        Ops Portal ist nicht konfiguriert.
      </main>
    );
  if (!hasSession && !localMode)
    return (
      <OpsLoginCard
        eyebrow="Mahnwesen"
        title="Forderungsmanagement anmelden"
        description="Melde dich mit deinem internen Zugang an. Mahnaktionen werden serverseitig geprüft und protokolliert."
        activeApp="dunning"
        showOperatorName={false}
        password={password}
        error={error}
        buttonLabel="Einloggen"
        onPasswordChange={setPassword}
        onSubmit={login}
      />
    );

  return (
    <main className={`${opsPageShellClass} px-4 py-6 md:px-6`}>
      <div className={`mx-auto w-full max-w-[1920px] space-y-6`}>
        <div className={`${opsPageContainerClass} space-y-6`}>
        <OpsPageHeader active="dunning" label="Forderungsmanagement" />
        {notice ? <div className="fixed bottom-5 left-1/2 z-[80] flex w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 items-start gap-3 rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-950 shadow-lg">
          <p role="status" className="flex-1">{notice}</p>
          <button type="button" onClick={() => setNotice(null)} aria-label="Bestätigung schließen" className="shrink-0 rounded px-2 py-1 hover:bg-emerald-100">✕</button>
        </div> : null}
        {actionBusy ? <p role="status" className="fixed bottom-5 left-1/2 z-[70] -translate-x-1/2 rounded-xl bg-stone-900 px-4 py-3 text-sm text-white">Aktion wird geprüft und gespeichert …</p> : null}
        <OpsPageIntro
          eyebrow="Mahnwesen"
          title="Offene Forderungen vom ersten Hinweis bis zum Gericht"
          description="Shopify-Saldo, Easybill-Fälligkeit, E-Mail-Verlauf und Versandnachweise werden je Bestellung in einer Fallakte zusammengeführt."
        >
          <a className="rounded-full bg-amber-200 px-4 py-2 font-semibold text-stone-950" href="/ops/mahnwesen?telefonaktion=1">Telefonaktion</a>
          <button
            onClick={() => void loadDashboard()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold text-stone-950 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Aktualisieren
          </button>
        </OpsPageIntro>
        </div>
        {dashboard ? (
          <>
            <div className={`${opsPageContainerClass} space-y-6`}>
            <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
              <OpsStatCard
                label="Offene Fälle"
                value={dashboard.stats.open}
                icon={<WalletCards className="h-5 w-5" />}
                detail={money(dashboard.stats.totalOutstandingCents)}
              />
              <OpsStatCard
                label="Versand fällig"
                value={dashboard.stats.actionRequired}
                tone={dashboard.stats.actionRequired ? "danger" : "success"}
                icon={<Send className="h-5 w-5" />}
              />
              <OpsStatCard
                label="Antworten"
                value={dashboard.stats.replies}
                tone={dashboard.stats.replies ? "warning" : "neutral"}
                icon={<MessageSquareReply className="h-5 w-5" />}
              />
              <OpsStatCard
                label="Letzte Frist"
                value={dashboard.stats.finalReminderWaiting}
                tone={dashboard.stats.finalReminderWaiting ? "info" : "neutral"}
                icon={<Clock3 className="h-5 w-5" />}
              />
              <OpsStatCard
                label="Solvenz/Gericht"
                value={dashboard.stats.courtReview}
                tone={dashboard.stats.courtReview ? "info" : "neutral"}
                icon={<Gavel className="h-5 w-5" />}
              />
              <OpsStatCard
                label="Pausiert"
                value={dashboard.stats.paused}
                tone="neutral"
                icon={<CirclePause className="h-5 w-5" />}
              />
              <OpsStatCard
                label="Daten prüfen"
                value={dashboard.stats.dataIssues}
                tone={dashboard.stats.dataIssues ? "warning" : "success"}
                icon={<FileWarning className="h-5 w-5" />}
              />
            </section>
            <section
              className={`flex flex-col gap-3 rounded-[18px] border px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between ${liveSourcesFresh ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}
            >
              <div className="flex items-start gap-2">
                {liveSourcesFresh ? (
                  <MailCheck className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div>
                  <p className="font-semibold">
                    {liveSourcesFresh
                      ? "Shopify-, Bank- und Mahndaten vollständig und aktuell"
                      : !dashboard.sourceHealth.bankFresh
                        ? "Bankabgleich nicht vollständig aktuell – Gesamtsumme vorläufig"
                      : !dashboard.sourceHealth.shopifyMirrorFresh
                        ? "Shopify-Spiegel nicht vollständig aktuell – Gesamtsumme vorläufig"
                      : !dashboard.sourceHealth.shopifyLive
                        ? "Shopify-Live-Abgleich ist nicht vollständig"
                        : "Versand bleibt wegen nicht frischer Mahndaten blockiert"}
                  </p>
                  <p className="mt-0.5 text-xs opacity-75">
                    Seite aktualisiert {dateLabel(dashboard.generatedAt, true)} ·
                    Shopify {dateLabel(dashboard.sourceHealth.shopifyObservedAt, true)} ·
                    Bankstand {dateLabel(dashboard.sourceHealth.bankObservedAt, true)} ({dashboard.sourceHealth.bankCount} Buchungen) ·
                    Shopify-Spiegel {dashboard.sourceHealth.shopifyMirrorCount} Bestellungen ·
                    Gesamtabgleich {dateLabel(dashboard.sourceHealth.historicalObservedAt || null, true)} ·
                    {dashboard.sourceHealth.candidateCount} Automatik-Kandidaten
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold">
                Manueller Sonderversand:{" "}
                {dashboard.sendConfigured ? "freigeschaltet" : "gesperrt"}
              </span>
            </section>
            </div>
            <FilterPanel
              filters={filters}
              setFilters={setFilters}
              count={visibleCases.length}
              openCount={visibleCases.filter((entry) => entry.amountCents > 0).length}
              total={dashboard.cases.length}
            />
            <CaseTable
              actionBusy={actionBusy}
              onQuickPause={(entry, weeks) => void submitPauseAction(weeks, entry)}
              cases={visibleCases}
              onOpen={(entry) => { setCourtOpen(false); void openCase(entry); }}
              onOpenCourt={(entry) => { void nominateCourt(entry); }}
              onInsolvencyOpen={setInsolvencyCase}
              loadingKey={detailLoadingKey}
            />
          </>
        ) : null}
        {loading && !dashboard ? (
          <section className="grid gap-3">
            <div className="h-24 animate-pulse rounded-[22px] bg-stone-200" />
            <div className="h-96 animate-pulse rounded-[22px] bg-stone-200" />
          </section>
        ) : null}
        {error ? (
          <p className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
            {error}
          </p>
        ) : null}
        {openingCase ? (
          <div className="fixed inset-0 z-50 flex justify-end bg-stone-950/40 backdrop-blur-sm" onMouseDown={event => { if (event.currentTarget === event.target) closeCase(); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="dunning-loading-title" aria-busy={!detailError} className="h-full w-full max-w-3xl overflow-y-auto bg-[#f7f4ee] p-5 shadow-2xl md:p-6">
              <header className="flex items-start justify-between gap-4">
                <div><p className="text-xs font-semibold text-[#b91c73]">Mahnfall</p><h2 id="dunning-loading-title" className="mt-1 text-2xl font-semibold">{openingCase.orderNumber}</h2><p className="mt-1 text-sm text-stone-500">{openingCase.company || openingCase.customerName}</p></div>
                <button type="button" aria-label="Fall schließen" onClick={closeCase} className="rounded-xl border border-stone-300 bg-white p-2"><X className="h-5 w-5" /></button>
              </header>
              {detailError ? <div role="alert" className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4"><p>{detailError}</p><button type="button" className="mt-3 rounded-lg border bg-white px-3 py-2" onClick={() => void openCase(openingCase)}>Erneut laden</button></div> : <div role="status" className="mt-6"><p>Aktuelle Fallakte wird geladen …</p><p className="mt-2 text-sm text-stone-500">Zahlungsstand, Sperren und Verlauf werden geprüft.</p><div className="mt-5 h-32 animate-pulse rounded-2xl bg-stone-200" /></div>}
            </section>
          </div>
        ) : null}
        {selected ? (
          <DetailDrawer
            detail={selected}
            preview={preview}
            courtPreview={courtPreview}
            loading={actionBusy}
            actionBusy={actionBusy}
            sendConfigured={Boolean(dashboard?.sendConfigured)}
            confirmation={confirmation}
            courtConfirmation={courtConfirmation}
            note={note}
            error={actionError}
            notice={notice}
            pauseAction={pauseAction}
            onClose={closeCase}
            onInsolvencyOpen={setInsolvencyCase}
            onPreview={() => void previewNextStage()}
            onSend={() => void sendNextStage()}
            onPauseOpen={openPauseAction}
            onPauseCancel={cancelPauseAction}
            onPauseSubmit={() => void submitPauseAction()}
            onQuickPause={(entry, weeks) => void submitPauseAction(weeks, entry)}
            pauseReason={pauseReason}
            pauseMode={pauseMode}
            pauseUntil={pauseUntil}
            setPauseReason={setPauseReason}
            setPauseMode={setPauseMode}
            setPauseUntil={setPauseUntil}
            onCourtProfileOpen={() => setCourtProfileOpen(true)}
            onCourtPreview={() => void previewCourtApplication()}
            onCourtPrepare={() => void prepareCourtApplication()}
            onCourtInsolvency={() => void checkCourtInsolvency()}
            onRecordCall={recordCall}
            courtOpen={courtOpen}
            setConfirmation={setConfirmation}
            setCourtConfirmation={setCourtConfirmation}
            setNote={setNote}
          />
        ) : null}
        {selected && courtProfileOpen ? (
          <CourtProfileModal
            detail={selected}
            onClose={() => setCourtProfileOpen(false)}
            onSaved={(profile) => {
              setSelected((current) =>
                current ? { ...current, courtProfile: profile } : current,
              );
              setCourtProfileOpen(false);
              setCourtPreview(null);
              setCourtConfirmation("");
              setNotice(
                "Gerichtsdaten und E-Mail-Prüfung wurden für diesen Fall gespeichert.",
              );
            }}
          />
        ) : null}
        {insolvencyCase ? (
          <InsolvencyCheckModal
            entry={insolvencyCase}
            onClose={() => setInsolvencyCase(null)}
          />
        ) : null}
      </div>
    </main>
  );
}
