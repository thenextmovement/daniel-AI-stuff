import { createHash } from "node:crypto";
import {
  addTrelloCardComment,
  createTrelloBoardCustomField,
  getTrelloCard,
  hasNoSizeLadderLabel,
  NO_SIZE_LADDER_TRELLO_LABEL,
  updateTrelloCustomField,
} from "@/lib/quotes/trello";
import type { CustomFieldMap, TrelloCardData, TrelloEditableCustomField } from "@/lib/quotes/types";
import { DEFAULT_PRICE_FACTOR, getFactorOverride, roundDownToFive } from "@/lib/quotes/pricing";
import { supabaseRequest } from "@/lib/quotes/supabase-rest";
import { QuoteValidationError } from "@/lib/quotes/validation";
import {
  getOfferById,
  getOfferByTrelloCardId,
  getOfferSourceDimensions,
  type OfferSourceDimensions,
  OpsOfferApiError,
  patchOfferById,
  patchOfferByTrelloCardId,
  type OpsOfferItem,
  type OpsOfferPatchInput,
  type OpsOfferPatchResult,
  type OpsOfferSnapshot,
} from "@/lib/ops/offers";

export const OFFER_SIZE_LADDER_CUSTOMER_FACTOR = DEFAULT_PRICE_FACTOR;
export const OFFER_SIZE_LADDER_MODEL_KEY = "anchored_offer_size_ladder";
export const OFFER_SIZE_LADDER_MODEL_VERSION = "anchored_offer_size_ladder_v1";
export const OFFER_SIZE_LADDER_MAX_OFFER_ITEMS = 300;
export const OFFER_SIZE_LADDER_MAX_OPTIONS = 300;
export const TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS = 16_384;
export const ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE = "ultra_thin_acrylic_lightbox_standard" as const;
export const ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_LONG_SIDE_CM = 150;
export const ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_ASPECT_RATIO = 4;
// Source: Ultra-Thin-Acrylic-Lightbox-Preisleiter.xlsx, Preisleiter!A9:G21
// (2026-08-27; 22 cases / 56 standard values). Total USD cost already includes
// supplier shipping. Corridors are review guidance, not supplier guarantees;
// 110–150 cm have sparse evidence / cautious modelling. No shape surcharge.
export const ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS = [
  { longSideCm: 30, totalSupplierCostUsd: 75, corridorMinUsd: 70, corridorMaxUsd: 80, evidence: "historical_high" },
  { longSideCm: 40, totalSupplierCostUsd: 100, corridorMinUsd: 95, corridorMaxUsd: 145, evidence: "historical_high" },
  { longSideCm: 50, totalSupplierCostUsd: 125, corridorMinUsd: 110, corridorMaxUsd: 165, evidence: "historical_high" },
  { longSideCm: 60, totalSupplierCostUsd: 155, corridorMinUsd: 150, corridorMaxUsd: 180, evidence: "historical_high" },
  { longSideCm: 70, totalSupplierCostUsd: 190, corridorMinUsd: 185, corridorMaxUsd: 190, evidence: "historical_medium" },
  { longSideCm: 80, totalSupplierCostUsd: 235, corridorMinUsd: 190, corridorMaxUsd: 305, evidence: "historical_medium" },
  { longSideCm: 90, totalSupplierCostUsd: 270, corridorMinUsd: 225, corridorMaxUsd: 355, evidence: "historical_medium" },
  { longSideCm: 100, totalSupplierCostUsd: 320, corridorMinUsd: 280, corridorMaxUsd: 380, evidence: "historical_high" },
  { longSideCm: 110, totalSupplierCostUsd: 395, corridorMinUsd: 300, corridorMaxUsd: 470, evidence: "modelled_medium" },
  { longSideCm: 120, totalSupplierCostUsd: 480, corridorMinUsd: 440, corridorMaxUsd: 520, evidence: "historical_medium" },
  { longSideCm: 130, totalSupplierCostUsd: 500, corridorMinUsd: 380, corridorMaxUsd: 595, evidence: "modelled_low_medium" },
  { longSideCm: 140, totalSupplierCostUsd: 555, corridorMinUsd: 420, corridorMaxUsd: 660, evidence: "modelled_low_medium" },
  { longSideCm: 150, totalSupplierCostUsd: 610, corridorMinUsd: 465, corridorMaxUsd: 730, evidence: "historical_low_medium" },
] as const;
const OFFER_SIZE_LADDER_NUMERIC_12_2_MAX_ABS = 10_000_000_000;
const OFFER_SIZE_LADDER_STORAGE_RANGE_ISSUE = "generated_price_out_of_supported_range";
export const OFFER_SIZE_LADDER_SAME_SIZE_VARIANT_ISSUE = "same_size_supplier_variants_require_manual_selection";

export type OfferSizeLadderCoreAnchorRole = "minimum" | "requested" | "max_250";
export type OfferSizeLadderAnchorRole = OfferSizeLadderCoreAnchorRole | `anchor_${number}`;
export type OfferSizeLadderProductModel =
  | "neonflex"
  | "uv_print"
  | "three_d"
  | "full_glow"
  | "outdoor"
  | "acryl_light_box"
  | "unsupported"
  | "unknown";
export type OfferSizeLadderReviewStatus = "auto_ok" | "needs_review" | "blocked";
export type OfferSizeLadderSetStatus = "draft" | "needs_review" | "approved" | "blocked" | "applied" | "superseded";

export type OfferSizeLadderAnchorInput = {
  role: OfferSizeLadderAnchorRole;
  widthCm: number;
  heightCm: number;
  productionPrice: number;
  shippingPrice: number;
  currency?: string | null;
  source?: "trello_ocr" | "manual" | "supplier_form" | "custom_fields";
  confidence?: number | null;
  rawText?: string | null;
};

export type OfferSizeLadderGenerateInput = {
  sourcePdf?: { attachmentId: string; sha256: string };
  trelloCardId: string;
  trelloCardUrl?: string | null;
  offerId?: string | null;
  offerItemId?: string | null;
  designId?: string | null;
  productModel?: OfferSizeLadderProductModel | null;
  pricingProfile?: typeof ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE | null;
  sourceText?: string | null;
  anchors: OfferSizeLadderAnchorInput[];
  stepCm?: number | null;
  maxLongSideCm?: number | null;
  customerFactor?: number | null;
  createdBy?: string | null;
  persist?: boolean;
};

export type OfferSizeLadderAnchor = Required<Pick<OfferSizeLadderAnchorInput, "role">> & {
  widthCm: number;
  heightCm: number;
  longSideCm: number;
  areaCm2: number;
  productionPrice: number;
  shippingPrice: number;
  supplierTotal: number;
  currency: string;
  source: "trello_ocr" | "manual" | "supplier_form" | "custom_fields";
  confidence: number | null;
  rawText: string | null;
};

export type OfferSizeLadderOption = {
  sizeLabel: string;
  widthCm: number;
  heightCm: number;
  longSideCm: number;
  areaCm2: number;
  productionPriceEstimated: number;
  shippingPriceEstimated: number;
  supplierTotalEstimated: number;
  customerFactor: number;
  customerUnitPriceNet: number;
  currency: string;
  customerCurrency: "EUR";
  modelKey: typeof OFFER_SIZE_LADDER_MODEL_KEY;
  modelVersion: typeof OFFER_SIZE_LADDER_MODEL_VERSION;
  confidence: number;
  reviewStatus: OfferSizeLadderReviewStatus;
  reviewReason: string | null;
  issues: string[];
  isDefault: boolean;
  sortOrder: number;
  metadata: Record<string, unknown>;
};

export type OfferSizeLadderResult = {
  sourcePdf?: { attachmentId: string; sha256: string };
  setKey: string;
  trelloCardId: string;
  trelloCardUrl: string | null;
  offerId: string | null;
  offerItemId: string | null;
  designId: string | null;
  productModel: OfferSizeLadderProductModel;
  pricingBasis: "new_supplier_direct_2_6";
  customerFactor: number;
  status: OfferSizeLadderSetStatus;
  confidence: number;
  issues: string[];
  warnings: string[];
  anchors: Record<OfferSizeLadderCoreAnchorRole, OfferSizeLadderAnchor>;
  anchorList: OfferSizeLadderAnchor[];
  options: OfferSizeLadderOption[];
  persisted?: {
    anchorSetId: string;
    optionCount: number;
    trelloProjection?: {
      written: boolean;
      fieldName: string;
      optionCount: number;
      createdField?: boolean;
      error?: string;
    };
  } | null;
};

type OfferSizeLadderAnchorSetRow = {
  id: string;
  set_key?: string;
  trello_card_id?: string;
  trello_card_url?: string | null;
  offer_id?: string | null;
  offer_item_id?: string | null;
  design_id?: string | null;
  product_model?: OfferSizeLadderProductModel;
  pricing_basis?: "new_supplier_direct_2_6" | "legacy_supplier_2_3" | "manual";
  customer_factor?: number | string;
  status?: OfferSizeLadderSetStatus;
  confidence?: number | string | null;
  issues?: string[] | null;
  warnings?: string[] | null;
  metadata?: Record<string, unknown> | null;
  created_by?: string | null;
  created_at?: string;
  updated_at?: string;
};

type OfferSizeLadderOptionRow = {
  id: string;
  anchor_set_id: string;
  offer_id: string | null;
  offer_item_id: string | null;
  size_label: string;
  width_cm: number | string;
  height_cm: number | string;
  long_side_cm: number | string;
  area_cm2: number | string;
  production_price_estimated: number | string;
  shipping_price_estimated: number | string;
  supplier_total_estimated: number | string;
  customer_factor: number | string;
  customer_unit_price_net: number | string;
  currency: string;
  customer_currency: "EUR";
  model_key: typeof OFFER_SIZE_LADDER_MODEL_KEY;
  model_version: typeof OFFER_SIZE_LADDER_MODEL_VERSION;
  confidence: number | string;
  review_status: OfferSizeLadderReviewStatus;
  review_reason: string | null;
  issues: string[] | null;
  is_default: boolean;
  sort_order: number;
  metadata: Record<string, unknown> | null;
};

export type OfferSizeLadderDraft = Omit<OfferSizeLadderResult, "anchors" | "anchorList" | "persisted" | "pricingBasis"> & {
  anchorSetId: string;
  anchorList?: OfferSizeLadderAnchor[];
  pricingBasis: "new_supplier_direct_2_6" | "legacy_supplier_2_3" | "manual";
  createdBy: string | null;
  createdAt: string | null;
  updatedAt: string | null;
};

export type OfferSizeLadderDraftLookupInput = {
  trelloCardId?: string | null;
  offerId?: string | null;
  offerItemId?: string | null;
  limit?: number | string | null;
};

export type OfferSizeLadderTrelloGenerateInput = Omit<OfferSizeLadderGenerateInput, "anchors" | "trelloCardId" | "trelloCardUrl"> & {
  trelloCard: string;
  optionOverrides?: OfferSizeLadderOptionOverrideInput[];
};

export type OfferSizeLadderOptionOverrideInput = {
  optionKey?: string | null;
  sizeLabel?: string | null;
  widthCm?: number | string | null;
  heightCm?: number | string | null;
  longSideCm?: number | string | null;
  customerUnitPriceNet?: number | string | null;
};

export type OfferSizeLadderTrelloAnchorExtraction = {
  anchors: OfferSizeLadderAnchorInput[];
  sourceText: string;
  warnings: string[];
};

export type OfferSizeLadderIndexedAnchorInput = OfferSizeLadderAnchorInput & {
  fieldIndex: number;
};

type OfferSizeLadderIndexedSizeInput = {
  fieldIndex: number;
  widthCm: number;
  heightCm: number;
  rawText: string;
};

export type QuoteReadySizeLadderPreflightStatus = "ready" | "needs_review" | "blocked";
export type QuoteReadyOfferStructureProductType =
  | "neon"
  | "three_d"
  | "ultra_thin"
  | "lightbox_double_sided"
  | "acrylic_lightbox"
  | "lightbox"
  | "marquee";

export type QuoteReadySizeLadderPreflightInput = Omit<OfferSizeLadderGenerateInput, "trelloCardId" | "trelloCardUrl" | "anchors"> & {
  trelloCard: string;
  projectToTrello?: boolean;
  commentToTrello?: boolean;
};

export type QuoteReadySizeLadderPreflightDesign = {
  designId: string;
  designIndex: number;
  sourceMockupName: string;
  sourceMockupNames: string[];
  anchorFieldIndexes: number[];
  anchorCount: number;
  productModel: OfferSizeLadderProductModel;
  sizeLadder: OfferSizeLadderResult;
};

export type QuoteReadySizeLadderPreflightResult = {
  status: QuoteReadySizeLadderPreflightStatus;
  skipReason?:
    | "trello_label_no_size_ladder"
    | "ultra_thin_non_standard_requires_manual_review"
    | "ultra_thin_size_over_150cm_requires_manual_review"
    | "ultra_thin_size_below_30cm_requires_manual_review"
    | "ultra_thin_unusual_format_requires_manual_review"
    | "ultra_thin_size_unreadable_requires_manual_review"
    | null;
  trelloCardId: string;
  trelloCardUrl: string | null;
  trelloCardName: string | null;
  structureProductType: QuoteReadyOfferStructureProductType;
  sourceMockupsPerDesign: 1 | 2;
  sourceMockupCountsByDesign?: Array<1 | 2>;
  sourceMockupCount: number;
  expectedDesignCount: number;
  anchorCount: number;
  anchorsPerDesign: number | null;
  issues: string[];
  warnings: string[];
  designs: QuoteReadySizeLadderPreflightDesign[];
  offerItemsJson: string | null;
  trelloComment: string;
  trelloProjection?: {
    written: boolean;
    fieldName: string;
    optionCount: number;
    createdField?: boolean;
    error?: string;
  } | null;
  commentProjection?: {
    written: boolean;
    skipped?: boolean;
    id?: string;
    error?: string;
  } | null;
};

export type ManualReleaseSizeLadderDecision = "ready" | "skipped" | "blocked";

export type ManualReleaseSizeLadderResult = {
  decision: ManualReleaseSizeLadderDecision;
  reason: string;
  manuallyApproved: true;
  trelloCardId: string;
  structureProductType: QuoteReadyOfferStructureProductType;
  productModels: OfferSizeLadderProductModel[];
  technicalIssues: string[];
  ignoredReviewWarnings: string[];
  offerItemsProjected: boolean;
  optionCount: number;
  quoteReadySizeLadder: QuoteReadySizeLadderPreflightResult;
};

export type OfferSizeLadderOfferApplyInput = OfferSizeLadderTrelloGenerateInput & {
  anchors?: OfferSizeLadderAnchorInput[];
  trelloCardId?: string | null;
  trelloCardUrl?: string | null;
  dryRun?: boolean;
  revisionReason?: string | null;
};

export type OfferSizeLadderOfferApplyResult = {
  dryRun: boolean;
  offer: OpsOfferSnapshot;
  diff: OpsOfferPatchResult["diff"];
  sizeLadder: OfferSizeLadderResult;
  applied: {
    targetItemId: string;
    targetItemTitle: string;
    optionCount: number;
    defaultSizeLabel: string;
    defaultUnitPriceNet: number;
    skippedBlockedOptions: number;
  };
};

function trimNullable(value: unknown) {
  const trimmed = String(value || "").trim();
  return trimmed || null;
}

function normalizeTrelloCardIdentifier(value: unknown) {
  const normalized = String(value || "").trim();
  if (!normalized) return null;
  const urlMatch = normalized.match(/trello\.com\/c\/([^/?#\s]+)/i);
  if (urlMatch?.[1]) return urlMatch[1];
  const prefixed = normalized.match(/^trello:([^/\s]+)$/i);
  if (prefixed?.[1]) return prefixed[1];
  if (/^[A-Za-z0-9]{6,32}$/.test(normalized)) return normalized;
  return null;
}

function normalizeFieldName(value: unknown) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ");
}

function compactFieldName(value: unknown) {
  return normalizeFieldName(value).replace(/[^a-z0-9]/g, "");
}

function customFieldEntries(customFields: CustomFieldMap) {
  return Object.entries(customFields || {})
    .map(([key, value]) => ({
      key,
      normalizedKey: normalizeFieldName(key),
      value: String(value || "").trim(),
    }))
    .filter((entry) => entry.value);
}

const DESCRIPTION_INDEXED_OFFER_FIELD_NAMES = new Set(["price", "size", "color", "backboard"]);

function currentOfferDescriptionContext(description: string | null | undefined) {
  const text = String(description || "").trim();
  if (!text) return "";
  const quotedMessageMarkers = [
    /^Original Nachricht\s*\(/im,
    /^Original Message\b/im,
    /^Urspruengliche Nachricht\b/im,
    /^Ursprüngliche Nachricht\b/im,
    /^Weitergeleitete Nachricht\b/im,
    /^Forwarded message\b/im,
    /^Von:\s/im,
    /^From:\s/im,
  ];
  const cutAt = quotedMessageMarkers.reduce<number | null>((earliest, marker) => {
    const match = marker.exec(text);
    if (!match) return earliest;
    return earliest === null ? match.index : Math.min(earliest, match.index);
  }, null);
  return cutAt === null ? text : text.slice(0, cutAt);
}

function indexedOfferFieldsFromDescription(description: string | null | undefined) {
  const fields: CustomFieldMap = {};

  for (const line of currentOfferDescriptionContext(description).split(/\r?\n/)) {
    for (const segment of line.split("|")) {
      const normalizedSegment = segment.trim().replace(/\\_/g, "_");
      const match = normalizedSegment.match(/^(price|size|color|backboard)_(\d+)\s*:\s*(.*)$/i);
      if (!match || !DESCRIPTION_INDEXED_OFFER_FIELD_NAMES.has(match[1]!.toLowerCase())) continue;

      const index = Number(match[2]);
      if (!Number.isSafeInteger(index) || index < 5 || index > 20) continue;

      const value = match[3]!.trim();
      const fieldName = `${match[1]!.toLowerCase()}_${index}`;
      if (!value) throw new QuoteValidationError(`${match[1]}_${index} darf nicht leer sein.`, [fieldName], 422);

      const existing = fields[fieldName];
      if (existing && existing !== value) {
        throw new QuoteValidationError(
          `${match[1]}_${index} ist in der Trello-Beschreibung widerspruechlich doppelt angegeben.`,
          [fieldName],
          422,
        );
      }
      fields[fieldName] = value;
    }
  }

  return fields;
}

function quoteReadyOfferFields(card: TrelloCardData): CustomFieldMap {
  const fields = { ...(card.customFields || {}) };
  const descriptionFields = indexedOfferFieldsFromDescription(card.desc);
  for (const [name, value] of Object.entries(descriptionFields)) {
    if (!readCustomFieldValue(fields, [name])) fields[name] = value;
  }
  const descriptionIndexes = Object.keys(descriptionFields)
    .map((name) => Number(name.match(/_(\d+)$/)?.[1]))
    .filter((index) => Number.isSafeInteger(index));
  if (descriptionIndexes.length) {
    const maxIndex = Math.max(...descriptionIndexes);
    for (let index = 1; index <= maxIndex; index += 1) {
      if (!readCustomFieldValue(fields, [`Price_${index}`]) || !readCustomFieldValue(fields, [`Size_${index}`])) {
        throw new QuoteValidationError(
          `Price_${index} und Size_${index} muessen fuer die positionsgetreue Angebotszuordnung vollstaendig sein.`,
          [`price_${index}`, `size_${index}`],
          422,
        );
      }
    }
  }
  return fields;
}

function findEditableCustomField(fields: TrelloEditableCustomField[] | undefined, names: string[]) {
  const wanted = new Set(names.map(normalizeFieldName));
  const compactWanted = new Set(names.map(compactFieldName));
  return (fields || []).find((field) => {
    const name = field.name || "";
    return wanted.has(normalizeFieldName(name)) || compactWanted.has(compactFieldName(name));
  }) || null;
}

function formatCmValue(value: number) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "");
}

function offerItemPatch(item: OpsOfferItem): NonNullable<OpsOfferPatchInput["items"]>[number] {
  return {
    id: item.id,
    section: item.section || "LED-Leuchtschild",
    title: item.title,
    description: item.description || null,
    quantity: item.quantity,
    unitPriceNet: item.unitPriceNet,
    listPriceNet: item.listPriceNet,
    discountLabel: item.discountLabel || null,
    selectable: item.selectable,
    selectedByDefault: item.selectedByDefault,
    quantityEditable: item.quantityEditable,
    minQuantity: item.minQuantity,
    maxQuantity: item.maxQuantity,
    sortOrder: item.sortOrder,
  };
}

function isLikelySignOfferItem(item: OpsOfferItem) {
  const haystack = `${item.section || ""}\n${item.title || ""}`.toLowerCase();
  if (/\b(tischgeraet|tischgerät|tabletop|aufsteller|fernbedienung|dimmer|netzteil|trafo|montage|versand|shipping|express)\b/i.test(haystack)) {
    return false;
  }
  return /\b(led|neon|leucht|schild|logo|wandschild)\b/i.test(haystack);
}

function offerItemCandidateLabel(item: OpsOfferItem) {
  const size = sizeLabelFromOfferItem(item);
  return [
    `${item.id}: ${item.title}`,
    size ? size : null,
    Number.isFinite(item.unitPriceNet) ? `${item.unitPriceNet} EUR netto` : null,
  ].filter(Boolean).join(" · ");
}

function resolveOfferTargetItem(offer: OpsOfferSnapshot, itemId?: string | null) {
  const explicitItemId = trimNullable(itemId);
  if (explicitItemId) {
    const item = offer.items.find((entry) => entry.id === explicitItemId);
    if (!item) throw new QuoteValidationError("Ausgewaehlte Angebotsposition wurde nicht gefunden.", [], 404);
    return item;
  }

  const candidates = offer.items.filter(isLikelySignOfferItem);
  if (candidates.length === 1) return candidates[0];
  if (candidates.length === 0 && offer.items.length === 1) return offer.items[0];
  if (candidates.length > 1) {
    const selectedCandidates = candidates.filter((item) => item.selectedByDefault === true);
    if (selectedCandidates.length === 1) return selectedCandidates[0];
  }
  if (candidates.length > 1) {
    throw new QuoteValidationError(
      "Mehrere moegliche Schildpositionen im Angebot gefunden. Bitte zuerst die Offer Item ID der Zielposition eintragen.",
      candidates.map(offerItemCandidateLabel),
      409,
    );
  }
  throw new QuoteValidationError("Keine passende Schildposition im Angebot gefunden.", [], 409);
}

function upsertSizeLine(description: string | null | undefined, sizeLabel: string) {
  const lines = String(description || "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const nextLine = `Größe: ${sizeLabel}`;
  const index = lines.findIndex((line) => /^gr(?:ö|oe|o)ße\s*:/i.test(line));
  if (index >= 0) lines[index] = nextLine;
  else lines.unshift(nextLine);
  return lines.join("\n");
}

const internalOfferLinePattern =
  /(^|\b)(request[-_\s]?id|nerdy[-_\s]?forms[-_\s]?id|activecampaign|trello|kartenbeschreibung|karten[-_\s]?titel|board|list|workflow|n8n|internal|intern|interne notiz|öffentliche notiz|oeffentliche notiz|designgruppe\s*:\s*single-design|check\s*info|mockup\s*(prüfen|pruefen)|fehler|support@neontrip\.de)\b/i;
const internalOfferTitlePattern =
  /(^|\b)(request[-_\s]?id|activecampaign|trello|kartenbeschreibung|karten[-_\s]?titel|workflow|n8n|check\s*info|mockup\s*(prüfen|pruefen)|fehler)\b/i;

function sanitizeSizeLadderOfferLine(value: string | null | undefined) {
  const cleaned = String(value || "")
    .replace(/[\uFE0E\uFE0F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || internalOfferLinePattern.test(cleaned)) return null;
  return cleaned;
}

function sanitizeSizeLadderOfferDescription(value: string | null | undefined) {
  const lines = String(value || "")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((line) => sanitizeSizeLadderOfferLine(line))
    .filter((line): line is string => Boolean(line));
  return lines.length ? lines.join("\n") : null;
}

function sanitizeSizeLadderOfferTitle(value: string | null | undefined) {
  const cleaned = titleWithoutSizeFragments(value);
  if (!cleaned || internalOfferTitlePattern.test(cleaned)) return "Leuchtschild Design";
  return cleaned;
}

function normalizedDescriptionWithoutSize(value: string | null | undefined) {
  return String(value || "")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((line) => line.trim().toLowerCase().replace(/\s+/g, " "))
    .filter(Boolean)
    .filter((line) => !/^(größe|groesse|grösse|size|maße|masse|abmessung|abmessungen|breite|höhe|hoehe|width|height)\s*:/i.test(line))
    .join("|");
}

function sizeLabelFromDescription(value: string | null | undefined) {
  const explicit = String(value || "")
    .replace(/\\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .find((line) => /^gr(?:ö|oe|o)ße\s*:/i.test(line));
  if (explicit) return explicit.replace(/^gr(?:ö|oe|o)ße\s*:\s*/i, "").trim();
  return null;
}

function hasSizeSignal(value: string | null | undefined) {
  const text = String(value || "");
  return /(\d+(?:[.,]\d+)?)\s*(?:x|\*|×|\/)\s*(\d+(?:[.,]\d+)?)\s*(?:cm)?/i.test(text) ||
    /\b\d+(?:[.,]\d+)?\s*cm\b/i.test(text);
}

function sizeLabelFromOfferItem(item: OpsOfferItem) {
  const explicit = sizeLabelFromDescription(item.description);
  if (explicit) return explicit;
  const parsed = parseSizeText(`${item.title}\n${item.description || ""}`);
  if (parsed) return `${formatCmValue(parsed.widthCm)} x ${formatCmValue(parsed.heightCm)}cm`;
  return null;
}

function titleWithoutSizeFragments(value: string | null | undefined) {
  const cleaned = String(value || "")
    .replace(/\b(?:\d+(?:[.,]\d+)?\s*\/\s*)+\d+(?:[.,]\d+)?\s*cm\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*(?:x|\*|×|\/)\s*\d+(?:[.,]\d+)?\s*(?:cm)?\b/gi, " ")
    .replace(/\b\d+(?:[.,]\d+)?\s*cm\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || String(value || "").trim();
}

function normalizedOfferItemTitle(value: string | null | undefined) {
  return titleWithoutSizeFragments(value)
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function isSameTitleSignItem(item: OpsOfferItem, normalizedTitle: string) {
  return isLikelySignOfferItem(item) && normalizedOfferItemTitle(item.title) === normalizedTitle;
}

function hasCompatibleVariantDescription(item: OpsOfferItem, targetSpec: string) {
  const itemSpec = normalizedDescriptionWithoutSize(item.description);
  if (itemSpec === targetSpec) return true;
  if (!targetSpec || !hasSizeSignal(`${item.title}\n${item.description || ""}`)) return false;
  if (!itemSpec) return true;
  return itemSpec.includes(targetSpec) || targetSpec.includes(itemSpec);
}

function sameDesignSizeVariantItems(offer: OpsOfferSnapshot, targetItem: OpsOfferItem) {
  const targetTitle = normalizedOfferItemTitle(targetItem.title);
  const targetSpec = normalizedDescriptionWithoutSize(targetItem.description);
  const exactOrCompatible = offer.items
    .filter((item) => {
      if (item.id === targetItem.id) return true;
      if (!isSameTitleSignItem(item, targetTitle)) return false;
      return hasCompatibleVariantDescription(item, targetSpec);
    })
    .sort((left, right) => left.sortOrder - right.sortOrder);
  const variantsById = new Map(exactOrCompatible.map((item) => [item.id, item]));
  const targetIndex = offer.items.findIndex((item) => item.id === targetItem.id);

  for (let index = targetIndex - 1; index >= 0; index -= 1) {
    const item = offer.items[index];
    if (!item || !isSameTitleSignItem(item, targetTitle) || !hasSizeSignal(`${item.title}\n${item.description || ""}`)) break;
    variantsById.set(item.id, item);
  }
  for (let index = targetIndex + 1; index < offer.items.length; index += 1) {
    const item = offer.items[index];
    if (!item || !isSameTitleSignItem(item, targetTitle) || !hasSizeSignal(`${item.title}\n${item.description || ""}`)) break;
    variantsById.set(item.id, item);
  }

  return Array.from(variantsById.values()).sort((left, right) => left.sortOrder - right.sortOrder);
}

function readCustomFieldValue(customFields: CustomFieldMap, names: string[]) {
  const entries = customFieldEntries(customFields);
  const wanted = new Set(names.map(normalizeFieldName));
  return entries.find((entry) => wanted.has(entry.normalizedKey))?.value || null;
}

function readCustomFieldByPattern(customFields: CustomFieldMap, patterns: RegExp[]) {
  return customFieldEntries(customFields).find((entry) => patterns.some((pattern) => pattern.test(entry.normalizedKey)))?.value || null;
}

function numericText(value: string) {
  return Number(String(value || "").replace(",", "."));
}

function parseSizeText(value: string | null | undefined) {
  const match = String(value || "").match(/(\d+(?:[.,]\d+)?)\s*(?:x|\*|×|\/)\s*(\d+(?:[.,]\d+)?)\s*(?:cm)?/i);
  if (!match) return null;
  const widthCm = numericText(match[1] || "");
  const heightCm = numericText(match[2] || "");
  if (!Number.isFinite(widthCm) || !Number.isFinite(heightCm) || widthCm <= 0 || heightCm <= 0) return null;
  return { widthCm, heightCm, raw: match[0] };
}

function parseMoneyNumber(value: string | null | undefined) {
  const match = String(value || "").match(/(?:us\$|\$|usd|eur)?\s*(\d+(?:[.,]\d+)?)/i);
  if (!match) return null;
  const parsed = numericText(match[1] || "");
  return Number.isFinite(parsed) ? parsed : null;
}

function parsePriceAfterLabels(text: string, labels: string[]) {
  for (const label of labels) {
    const pattern = new RegExp(`${label}\\s*(?:price|cost|preis)?\\s*:?\\s*(?:us\\$|\\$|usd|eur)?\\s*(\\d+(?:[.,]\\d+)?)`, "i");
    const match = text.match(pattern);
    if (match?.[1]) return numericText(match[1]);
  }
  return null;
}

function moneyNumbersAfterSize(text: string, sizeRaw?: string | null) {
  const withoutSize = sizeRaw ? text.replace(sizeRaw, " ") : text;
  return Array.from(withoutSize.matchAll(/(?:us\$|\$|usd|eur)?\s*(\d+(?:[.,]\d+)?)/gi))
    .map((match) => numericText(match[1] || ""))
    .filter((value) => Number.isFinite(value) && value > 0);
}

function splitTotalSupplierPrice(total: number) {
  const productionPrice = round2(total * 0.45);
  return {
    productionPrice,
    shippingPrice: round2(total - productionPrice),
  };
}

const CORE_ANCHOR_ROLES = ["minimum", "requested", "max_250"] as const;
const NOMINAL_MAX_ANCHOR_LONG_SIDE_CM = 250;
const NOMINAL_MAX_ANCHOR_TOLERANCE_CM = 0.5;

const ROLE_ALIASES: Record<OfferSizeLadderCoreAnchorRole, { index: number; names: string[] }> = {
  minimum: {
    index: 1,
    names: ["minimum", "min", "kleinst", "kleinstmoeglich", "kleinstmoglich", "smallest", "custom field 1", "field 1", "anker 1", "anchor 1"],
  },
  requested: {
    index: 2,
    names: ["kundenwunsch", "kunde", "requested", "customer request", "angefragt", "anfrage", "custom field 2", "field 2", "anker 2", "anchor 2"],
  },
  max_250: {
    index: 3,
    names: ["250", "250cm", "250 cm", "max 250", "maximum", "custom field 3", "field 3", "anker 3", "anchor 3"],
  },
};

function indexedFieldNames(index: number, kind: "size" | "production" | "shipping" | "total") {
  if (kind === "size") return [`Size_${index}`, `Size ${index}`, `Größe ${index}`, `Groesse ${index}`, `Mass ${index}`, `Maß ${index}`];
  if (kind === "production") return [`Production_${index}`, `Production ${index}`, `Production Price_${index}`, `Production Price ${index}`, `Prod_${index}`, `Prod ${index}`];
  if (kind === "shipping") return [`Shipping_${index}`, `Shipping ${index}`, `Shipping Cost_${index}`, `Shipping Cost ${index}`, `Ship_${index}`, `Ship ${index}`];
  return [`Price_${index}`, `Price ${index}`, `Preis ${index}`, `Total_${index}`, `Total ${index}`, `Supplier Total ${index}`];
}

function roleFieldNames(role: OfferSizeLadderCoreAnchorRole, kind: "size" | "production" | "shipping" | "total") {
  const { index, names } = ROLE_ALIASES[role];
  const suffixNames = indexedFieldNames(index, kind);
  const roleNames = names.flatMap((name) => {
    if (kind === "size") return [`${name} size`, `${name} groesse`, `${name} größe`, `${name} mass`, `${name} maß`];
    if (kind === "production") return [`${name} production`, `${name} production price`, `${name} prod`];
    if (kind === "shipping") return [`${name} shipping`, `${name} shipping cost`, `${name} ship`];
    return [`${name} price`, `${name} preis`, `${name} total`, `${name} supplier total`];
  });
  return [...suffixNames, ...roleNames];
}

function combinedRoleFieldValues(customFields: CustomFieldMap, role: OfferSizeLadderCoreAnchorRole) {
  const aliases = ROLE_ALIASES[role].names.map(normalizeFieldName);
  return customFieldEntries(customFields)
    .filter((entry) => aliases.some((alias) => entry.normalizedKey === alias || entry.normalizedKey.includes(alias)))
    .map((entry) => `${entry.key}: ${entry.value}`);
}

function parseAnchorFromText(role: OfferSizeLadderAnchorRole, text: string, warnings: string[]) {
  const size = parseSizeText(text);
  const productionPrice =
    parsePriceAfterLabels(text, ["production", "prod", "herstellung"]) ??
    null;
  const shippingPrice =
    parsePriceAfterLabels(text, ["shipping", "ship", "versand", "fracht"]) ??
    null;
  if (size && productionPrice !== null && shippingPrice !== null) {
    return {
      role,
      widthCm: size.widthCm,
      heightCm: size.heightCm,
      productionPrice,
      shippingPrice,
      currency: "USD",
      source: "custom_fields" as const,
      confidence: 0.9,
      rawText: text,
    };
  }

  const numbers = moneyNumbersAfterSize(text, size?.raw);
  if (size && numbers.length >= 2) {
    return {
      role,
      widthCm: size.widthCm,
      heightCm: size.heightCm,
      productionPrice: numbers[0]!,
      shippingPrice: numbers[1]!,
      currency: "USD",
      source: "custom_fields" as const,
      confidence: 0.72,
      rawText: text,
    };
  }

  if (size && numbers.length === 1) {
    warnings.push(`${role}_total_only_estimated_split`);
    return {
      role,
      widthCm: size.widthCm,
      heightCm: size.heightCm,
      ...splitTotalSupplierPrice(numbers[0]!),
      currency: "USD",
      source: "custom_fields" as const,
      confidence: 0.48,
      rawText: text,
    };
  }
  return null;
}

function customFieldIndexes(customFields: CustomFieldMap) {
  const indexes = new Set<number>();
  for (const entry of customFieldEntries(customFields)) {
    const match = entry.normalizedKey.match(/(?:^| )(?:size|groesse|production|production price|prod|shipping|shipping cost|ship|price|preis|total|supplier total) (\d+)(?:$| )/);
    const index = Number(match?.[1]);
    if (Number.isInteger(index) && index > 0 && index <= 20) indexes.add(index);
  }
  return Array.from(indexes).sort((a, b) => a - b);
}

function sortedAnchorRole(anchor: Pick<OfferSizeLadderAnchorInput, "widthCm" | "heightCm">, index: number): OfferSizeLadderAnchorRole {
  const longSideCm = Math.max(Number(anchor.widthCm), Number(anchor.heightCm));
  if (index === 0) return "minimum";
  if (Math.abs(longSideCm - NOMINAL_MAX_ANCHOR_LONG_SIDE_CM) <= NOMINAL_MAX_ANCHOR_TOLERANCE_CM) return "max_250";
  if (index === 1) return "requested";
  return `anchor_${index + 1}`;
}

function normalizeExtractedAnchorRoles<T extends OfferSizeLadderAnchorInput>(anchors: T[]): T[] {
  const sorted = [...anchors].sort((left, right) => {
    const leftLongSide = Math.max(Number(left.widthCm), Number(left.heightCm));
    const rightLongSide = Math.max(Number(right.widthCm), Number(right.heightCm));
    if (Math.abs(leftLongSide - rightLongSide) > 0.001) return leftLongSide - rightLongSide;
    return Number(left.widthCm) * Number(left.heightCm) - Number(right.widthCm) * Number(right.heightCm);
  });
  return sorted.map((anchor, index) => {
    const role = sortedAnchorRole(anchor, index);
    return { ...anchor, role } as T;
  });
}

function extractIndexedTrelloAnchors(customFields: CustomFieldMap, warnings: string[]): OfferSizeLadderIndexedAnchorInput[] {
  const anchors: OfferSizeLadderIndexedAnchorInput[] = [];
  for (const index of customFieldIndexes(customFields)) {
    const role = `anchor_${index}` as OfferSizeLadderAnchorRole;
    const sizeText = readCustomFieldValue(customFields, indexedFieldNames(index, "size"));
    const productionText = readCustomFieldValue(customFields, indexedFieldNames(index, "production"));
    const shippingText = readCustomFieldValue(customFields, indexedFieldNames(index, "shipping"));
    const totalText = readCustomFieldValue(customFields, indexedFieldNames(index, "total"));
    const size = parseSizeText(sizeText);
    if (!size) continue;

    const productionPrice = parseMoneyNumber(productionText);
    const shippingPrice = parseMoneyNumber(shippingText);
    if (productionPrice !== null && shippingPrice !== null) {
      anchors.push({
        role,
        fieldIndex: index,
        widthCm: size.widthCm,
        heightCm: size.heightCm,
        productionPrice,
        shippingPrice,
        currency: "USD",
        source: "custom_fields",
        confidence: 0.9,
        rawText: [sizeText, productionText, shippingText].filter(Boolean).join(" | "),
      });
      continue;
    }

    const totalPrice = parseMoneyNumber(totalText);
    if (totalPrice !== null) {
      warnings.push(`anchor_${index}_total_only_estimated_split`);
      anchors.push({
        role,
        fieldIndex: index,
        widthCm: size.widthCm,
        heightCm: size.heightCm,
        ...splitTotalSupplierPrice(totalPrice),
        currency: "USD",
        source: "custom_fields",
        confidence: 0.48,
        rawText: [sizeText, totalText].filter(Boolean).join(" | "),
      });
    }
  }
  return normalizeExtractedAnchorRoles(anchors);
}

function extractIndexedTrelloSizes(customFields: CustomFieldMap): OfferSizeLadderIndexedSizeInput[] {
  const sizes: OfferSizeLadderIndexedSizeInput[] = [];
  for (const index of customFieldIndexes(customFields)) {
    const sizeText = readCustomFieldValue(customFields, indexedFieldNames(index, "size"));
    const size = parseSizeText(sizeText);
    if (!size) continue;
    sizes.push({
      fieldIndex: index,
      widthCm: size.widthCm,
      heightCm: size.heightCm,
      rawText: String(sizeText || size.raw),
    });
  }
  return sizes.sort((left, right) => left.fieldIndex - right.fieldIndex);
}

function ultraThinTierConfidence(evidence: string) {
  if (evidence === "historical_high") return 0.9;
  if (evidence === "historical_medium") return 0.78;
  if (evidence === "historical_low_medium") return 0.68;
  return 0.64;
}

function configuredUltraThinAnchorsForSize(
  size: Pick<OfferSizeLadderIndexedSizeInput, "widthCm" | "heightCm">,
): OfferSizeLadderAnchorInput[] {
  const requestedLongSideCm = roundDimension(Math.max(size.widthCm, size.heightCm));
  const tierAnchors = ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS.map<OfferSizeLadderAnchorInput>((tier, index) => {
    const scale = tier.longSideCm / requestedLongSideCm;
    const supplierSplit = splitTotalSupplierPrice(tier.totalSupplierCostUsd);
    return {
      role: `anchor_${index + 1}`,
      widthCm: roundDimension(size.widthCm * scale),
      heightCm: roundDimension(size.heightCm * scale),
      ...supplierSplit,
      currency: "USD",
      source: "manual",
      confidence: ultraThinTierConfidence(tier.evidence),
      rawText: [
        `Ultra-Thin Standardkonfiguration ${tier.longSideCm} cm`,
        `Supplier Total inkl. Supplier-Shipping: ${tier.totalSupplierCostUsd} USD`,
        `Pruefkorridor: ${tier.corridorMinUsd}-${tier.corridorMaxUsd} USD`,
        `Evidenz: ${tier.evidence}`,
      ].join(" | "),
    };
  });
  const applicableAnchors = tierAnchors.filter((anchor) => Math.max(anchor.widthCm, anchor.heightCm) >= requestedLongSideCm);
  if (!applicableAnchors.length) return [];
  if (tierAnchors.some((anchor) => Math.abs(Math.max(anchor.widthCm, anchor.heightCm) - requestedLongSideCm) < 0.001)) {
    return applicableAnchors;
  }

  // Keep the entered size, just as Neon keeps non-grid supplier anchors.
  // Reuse its production/shipping interpolation and rounding, then its normal
  // 10-cm ladder. The split only partitions the total; no extra freight is added.
  const normalizedTiers = normalizeAnchorList(tierAnchors);
  const targetArea = round2(roundDimension(size.widthCm) * roundDimension(size.heightCm));
  const requestedAnchor: OfferSizeLadderAnchorInput = {
    role: "minimum",
    widthCm: size.widthCm,
    heightCm: size.heightCm,
    productionPrice: interpolatePrice(targetArea, normalizedTiers, "productionPrice"),
    shippingPrice: interpolatePrice(targetArea, normalizedTiers, "shippingPrice"),
    currency: "USD",
    source: "manual",
    confidence: 0.64,
    rawText: `Ultra-Thin Standardkonfiguration ${requestedLongSideCm} cm; bestehende Neon-Interpolation; Supplier Total inkl. Supplier-Shipping`,
  };
  return [requestedAnchor, ...applicableAnchors];
}

export function extractOfferSizeLadderAnchorsFromTrelloFields(customFields: CustomFieldMap): OfferSizeLadderTrelloAnchorExtraction {
  const warnings: string[] = [];
  const sourceText = customFieldEntries(customFields).map((entry) => `${entry.key}: ${entry.value}`).join("\n");
  const indexedAnchors = extractIndexedTrelloAnchors(customFields, warnings);
  if (indexedAnchors.length >= 1) return { anchors: indexedAnchors, sourceText, warnings };

  const anchors: OfferSizeLadderAnchorInput[] = [];
  for (const role of CORE_ANCHOR_ROLES) {
    const sizeText =
      readCustomFieldValue(customFields, roleFieldNames(role, "size")) ||
      readCustomFieldByPattern(customFields, [
        new RegExp(`(?:^| )size ${ROLE_ALIASES[role].index}(?:$| )`),
        new RegExp(`(?:^| )groesse ${ROLE_ALIASES[role].index}(?:$| )`),
      ]);
    const productionText = readCustomFieldValue(customFields, roleFieldNames(role, "production"));
    const shippingText = readCustomFieldValue(customFields, roleFieldNames(role, "shipping"));
    const totalText = readCustomFieldValue(customFields, roleFieldNames(role, "total"));
    const size = parseSizeText(sizeText);
    const productionPrice = parseMoneyNumber(productionText);
    const shippingPrice = parseMoneyNumber(shippingText);

    if (size && productionPrice !== null && shippingPrice !== null) {
      anchors.push({
        role,
        widthCm: size.widthCm,
        heightCm: size.heightCm,
        productionPrice,
        shippingPrice,
        currency: "USD",
        source: "custom_fields",
        confidence: 0.9,
        rawText: [sizeText, productionText, shippingText].filter(Boolean).join(" | "),
      });
      continue;
    }

    const totalPrice = parseMoneyNumber(totalText);
    if (size && totalPrice !== null) {
      warnings.push(`${role}_total_only_estimated_split`);
      anchors.push({
        role,
        widthCm: size.widthCm,
        heightCm: size.heightCm,
        ...splitTotalSupplierPrice(totalPrice),
        currency: "USD",
        source: "custom_fields",
        confidence: 0.48,
        rawText: [sizeText, totalText].filter(Boolean).join(" | "),
      });
      continue;
    }

    const combinedText = combinedRoleFieldValues(customFields, role).join("\n");
    const combinedAnchor = combinedText ? parseAnchorFromText(role, combinedText, warnings) : null;
    if (combinedAnchor) anchors.push(combinedAnchor);
  }

  if (anchors.length < 2) {
    const present = new Set(anchors.map((anchor) => anchor.role));
    for (const role of CORE_ANCHOR_ROLES) {
      if (!present.has(role)) warnings.push(`${role}_custom_field_anchor_missing`);
    }
  }

  return { anchors: normalizeExtractedAnchorRoles(anchors), sourceText, warnings };
}

function requiredPositiveNumber(name: string, value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new QuoteValidationError(`${name} muss groesser 0 sein.`);
  }
  return parsed;
}

function nonNegativeNumber(name: string, value: unknown) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new QuoteValidationError(`${name} darf nicht negativ sein.`);
  }
  return parsed;
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

function roundDimension(value: number, decimals = 1) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function roundConfidence(value: number) {
  return Math.max(0, Math.min(1, Math.round(value * 100) / 100));
}

function isPersistableNumeric12_2(value: number) {
  return Number.isFinite(value) && Math.abs(value) < OFFER_SIZE_LADDER_NUMERIC_12_2_MAX_ABS;
}

function hasOutOfRangeStoredPrice(option: OfferSizeLadderOption) {
  return [
    option.areaCm2,
    option.productionPriceEstimated,
    option.shippingPriceEstimated,
    option.supplierTotalEstimated,
    option.customerUnitPriceNet,
  ].some((value) => !isPersistableNumeric12_2(value));
}

function numberFromRow(value: number | string | null | undefined, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function stringArrayFromRow(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (item === null || item === undefined) return "";
      if (typeof item === "string") return item;
      if (typeof item === "number" || typeof item === "boolean") return String(item);
      if (typeof item === "object") {
        const record = item as Record<string, unknown>;
        const preferred = record.message || record.error || record.code || record.reason || record.text;
        if (preferred) return String(preferred);
        try {
          return JSON.stringify(record);
        } catch {
          return "unlesbarer_issue_eintrag";
        }
      }
      return String(item);
    })
    .filter(Boolean);
}

function defaultSizeLabel(widthCm: number, heightCm: number) {
  const width = String(round2(widthCm));
  const height = String(round2(heightCm));
  return `${width} x ${height}cm`;
}

function optionOverrideKey(option: Pick<OfferSizeLadderOption, "longSideCm" | "widthCm" | "heightCm" | "sizeLabel">) {
  return `${option.longSideCm}:${option.widthCm}:${option.heightCm}:${option.sizeLabel}`;
}

function optionOverrideInputKey(input: OfferSizeLadderOptionOverrideInput) {
  const explicit = trimNullable(input.optionKey);
  if (explicit) return explicit;
  const sizeLabel = trimNullable(input.sizeLabel);
  if (
    sizeLabel &&
    input.longSideCm !== null &&
    input.longSideCm !== undefined &&
    input.widthCm !== null &&
    input.widthCm !== undefined &&
    input.heightCm !== null &&
    input.heightCm !== undefined
  ) {
    return `${Number(input.longSideCm)}:${Number(input.widthCm)}:${Number(input.heightCm)}:${sizeLabel}`;
  }
  return null;
}

export function applyOfferSizeLadderOptionOverrides(
  result: OfferSizeLadderResult,
  overrides: OfferSizeLadderOptionOverrideInput[] | null | undefined,
) {
  if (!overrides?.length) return result;
  const overrideByKey = new Map<string, number>();
  for (const override of overrides) {
    const key = optionOverrideInputKey(override);
    if (!key) continue;
    const price = nonNegativeNumber("Manueller Angebotspreis", override.customerUnitPriceNet);
    if (price > 1_000_000) {
      throw new QuoteValidationError("Manueller Angebotspreis ist unplausibel hoch.", [key], 400);
    }
    overrideByKey.set(key, round2(price));
  }
  if (!overrideByKey.size) return result;

  let changedCount = 0;
  const options = result.options.map((option) => {
    const overridePrice = overrideByKey.get(optionOverrideKey(option));
    if (overridePrice === undefined) return option;
    const changed = Math.abs(overridePrice - option.customerUnitPriceNet) >= 0.01;
    if (!changed) return option;
    changedCount += 1;
    return {
      ...option,
      customerUnitPriceNet: overridePrice,
      reviewStatus: option.reviewStatus === "auto_ok" ? ("needs_review" as const) : option.reviewStatus,
      reviewReason: option.reviewReason || "manual_offer_price_override",
      issues: !option.issues.includes("manual_offer_price_override")
        ? [...option.issues, "manual_offer_price_override"]
        : option.issues,
      metadata: {
        ...option.metadata,
        manual_offer_price_override: true,
        calculated_customer_unit_price_net: option.customerUnitPriceNet,
      },
    };
  });
  if (!changedCount) return result;

  return {
    ...result,
    status: result.status === "draft" ? "needs_review" : result.status,
    warnings: result.warnings.includes("manual_offer_price_overrides")
      ? result.warnings
      : [...result.warnings, "manual_offer_price_overrides"],
    options,
  };
}

export function validateOfferItemsJsonProjection(value: string) {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new QuoteValidationError("Trello offer_items_json ist kein gültiges JSON.", ["offer_items_json"], 422);
  }
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new QuoteValidationError("Trello offer_items_json muss mindestens eine Angebotsposition enthalten.", ["offer_items_json"], 422);
  }
  if (parsed.length > OFFER_SIZE_LADDER_MAX_OFFER_ITEMS) {
    throw new QuoteValidationError(
      `Trello offer_items_json enthält ${parsed.length} Positionen, erlaubt sind maximal ${OFFER_SIZE_LADDER_MAX_OFFER_ITEMS}.`,
      ["offer_items_json"],
      422,
    );
  }

  const requireText = (item: Record<string, unknown>, index: number, field: "section" | "title") => {
    if (typeof item[field] !== "string" || !item[field].trim()) {
      throw new QuoteValidationError(
        `Angebotsposition ${index + 1}: ${field} fehlt.`,
        [`items.${index}.${field}`],
        422,
      );
    }
  };
  const optionalText = (item: Record<string, unknown>, index: number, field: "section") => {
    if (item[field] === undefined) return;
    requireText(item, index, field);
  };
  const optionalPositiveInt = (item: Record<string, unknown>, index: number, field: "minQuantity" | "maxQuantity") => {
    const fieldValue = item[field];
    if (fieldValue === undefined || fieldValue === null) return undefined;
    if (!Number.isInteger(fieldValue) || Number(fieldValue) < 1 || Number(fieldValue) > 999) {
      throw new QuoteValidationError(
        `Angebotsposition ${index + 1}: ${field} muss eine ganze Zahl zwischen 1 und 999 sein.`,
        [`items.${index}.${field}`],
        422,
      );
    }
    return Number(fieldValue);
  };

  parsed.forEach((rawItem, index) => {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
      throw new QuoteValidationError(
        `Angebotsposition ${index + 1} ist kein gültiges Objekt.`,
        [`items.${index}`],
        422,
      );
    }
    const item = rawItem as Record<string, unknown>;
    optionalText(item, index, "section");
    requireText(item, index, "title");
    const quantity = item.quantity === undefined ? 1 : item.quantity;
    if (!Number.isInteger(quantity) || Number(quantity) < 1 || Number(quantity) > 999) {
      throw new QuoteValidationError(
        `Angebotsposition ${index + 1}: quantity muss eine ganze Zahl zwischen 1 und 999 sein.`,
        [`items.${index}.quantity`],
        422,
      );
    }
    const unitPrice = item.customerUnitPriceNet ?? item.unitPriceNet;
    if (typeof unitPrice !== "number" || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000) {
      throw new QuoteValidationError(
        `Angebotsposition ${index + 1}: customerUnitPriceNet ist ungültig.`,
        [`items.${index}.customerUnitPriceNet`],
        422,
      );
    }
    for (const field of ["selectable", "selectedByDefault", "quantityEditable"] as const) {
      if (item[field] !== undefined && typeof item[field] !== "boolean") {
        throw new QuoteValidationError(
          `Angebotsposition ${index + 1}: ${field} muss boolean sein.`,
          [`items.${index}.${field}`],
          422,
        );
      }
    }
    const minQuantity = optionalPositiveInt(item, index, "minQuantity");
    const maxQuantity = optionalPositiveInt(item, index, "maxQuantity");
    if (minQuantity !== undefined && maxQuantity !== undefined && minQuantity > maxQuantity) {
      throw new QuoteValidationError(
        `Angebotsposition ${index + 1}: minQuantity darf nicht größer als maxQuantity sein.`,
        [`items.${index}.minQuantity`, `items.${index}.maxQuantity`],
        422,
      );
    }
  });

  return parsed as Array<Record<string, unknown>>;
}

function stringifyCompactOfferItemsForTrello(
  items: Array<Record<string, unknown>>,
  options: { omitFalseDefaults?: boolean } = {},
) {
  return JSON.stringify(items.map((item) => {
    const compact = { ...item };
    if (compact.section === "LED-Leuchtschild") delete compact.section;
    if (compact.quantity === 1) delete compact.quantity;
    if (compact.selectable === true) delete compact.selectable;
    if (options.omitFalseDefaults === true && compact.selectedByDefault === false) delete compact.selectedByDefault;
    if (compact.minQuantity === 1) delete compact.minQuantity;
    return compact;
  }));
}

function offerItemsJsonForTrelloProjection(card: TrelloCardData, result: OfferSizeLadderResult) {
  const options = result.options
    .filter((option) => option.reviewStatus !== "blocked")
    .sort((a, b) => a.sortOrder - b.sortOrder || a.longSideCm - b.longSideCm);
  if (!options.length) {
    throw new QuoteValidationError("Keine freigegebenen Größenoptionen für Trello offer_items_json vorhanden.", [], 409);
  }
  if (options.length > OFFER_SIZE_LADDER_MAX_OPTIONS) {
    throw new QuoteValidationError("Zu viele Größenoptionen für Trello offer_items_json.", [], 409);
  }

  const customFields = card.customFields || {};
  const color = readCustomFieldValue(customFields, ["Color_1", "Color", "Farbe_1", "Farbe", "Light_Color_1", "Leuchtfarbe_1"]);
  const backboard = readCustomFieldValue(customFields, ["Backboard_1", "Backboard", "Rueckplatte_1", "Rückplatte_1", "Rueckplatte", "Rückplatte"]);
  const usage = readCustomFieldValue(customFields, ["Usage_1", "Usage", "Einsatzort_1", "Einsatzort", "Einsatzbereich"]);
  const defaultOption = options.find((option) => option.isDefault) || options[0]!;

  return stringifyCompactOfferItemsForTrello(options.map((option) => ({
    section: "LED-Leuchtschild",
    title: "Leuchtschild Design",
    description: [
      `Größe: ${option.sizeLabel}`,
      color ? `Leuchtfarbe: ${color}` : null,
      backboard ? `Rückplatte: ${backboard}` : null,
      usage ? `Einsatzort: ${usage}` : null,
    ].filter(Boolean).join("\n"),
    quantity: 1,
    customerUnitPriceNet: option.customerUnitPriceNet,
    selectable: true,
    selectedByDefault: option === defaultOption,
    quantityEditable: true,
    minQuantity: 1,
  })));
}

export function assertTrelloCustomFieldTextFits(value: string) {
  if (value.length <= TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS) return;
  throw new QuoteValidationError(
    `Trello offer_items_json ist mit ${value.length} Zeichen zu groß; maximal ${TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS} Zeichen sind erlaubt.`,
    ["offer_items_json"],
    422,
  );
}

async function projectOfferSizeLadderToTrello(card: TrelloCardData, result: OfferSizeLadderResult) {
  let field = findEditableCustomField(card.editableFields, ["offer_items_json", "Offer Items JSON", "Offer_Items_JSON"]);
  let createdField = false;

  if (!field) {
    if (!card.idBoard) {
      return {
        written: false,
        fieldName: "offer_items_json",
        optionCount: result.options.filter((option) => option.reviewStatus !== "blocked").length,
        error: "trello_offer_items_json_board_missing",
      };
    }

    const created = await createTrelloBoardCustomField({
      boardId: card.idBoard,
      name: "offer_items_json",
      type: "text",
      pos: "bottom",
      displayCardFront: false,
    });
    field = {
      id: created.id,
      name: created.name || "offer_items_json",
      type: created.type || "text",
      value: null,
      displayValue: null,
      options: [],
    };
    createdField = true;
  }

  const value = offerItemsJsonForTrelloProjection(card, result);
  validateOfferItemsJsonProjection(value);
  assertTrelloCustomFieldTextFits(value);
  if (field.value === value) {
    return {
      written: true,
      skipped: true,
      fieldName: field.name,
      optionCount: JSON.parse(value).length,
      createdField,
    };
  }
  await updateTrelloCustomField({
    cardId: card.id,
    fieldId: field.id,
    type: field.type || "text",
    value,
  });
  return {
    written: true,
    fieldName: field.name,
    optionCount: JSON.parse(value).length,
    createdField,
  };
}

const QUOTE_READY_SIZE_LADDER_COMMENT_MARKER = "[NEONTRIP_SIZE_LADDER_PREFLIGHT]";
const mockupFilePattern = /^Mockup((?:\d+)|(?:(?:_\d+)+)(?:\.\d+)*)(?:_ai_(\d+))?\.(jpe?g|png|webp)$/i;

function trelloAttachmentName(attachment: { name?: string | null; fileName?: string | null }) {
  return String(attachment.name || attachment.fileName || "").trim();
}

function parseMockupName(name: string | null | undefined) {
  const match = String(name || "").trim().match(mockupFilePattern);
  if (!match) return null;
  const sourceToken = match[1] || "";
  const normalizedSourceToken = sourceToken.replace(/\./g, "_").toLowerCase();
  const aiIndex = match[2] ? Number(match[2]) : null;
  if (aiIndex !== null && (!Number.isFinite(aiIndex) || aiIndex < 1)) return null;
  return { sourceToken, normalizedSourceToken, aiIndex };
}

function isQuoteReadySourceMockupName(name: string | null | undefined) {
  const normalized = String(name || "").trim();
  if (!normalized) return false;
  if (/(?:^|[_\-\s])(?:ai|ki)(?:[_\-\s]|\d)/i.test(normalized)) return false;
  const parsed = parseMockupName(normalized);
  return Boolean(parsed && parsed.aiIndex === null);
}

function sourceMockupSortValue(name: string) {
  const parsed = parseMockupName(name);
  if (!parsed) return Number.POSITIVE_INFINITY;
  const numeric = Number(parsed.normalizedSourceToken.replace(/_/g, ""));
  return Number.isFinite(numeric) ? numeric : Number.POSITIVE_INFINITY;
}

function listQuoteReadySourceMockups(card: TrelloCardData) {
  const sources = (card.attachments || [])
    .map((attachment) => ({ name: trelloAttachmentName(attachment), attachment }))
    .filter((entry) => isQuoteReadySourceMockupName(entry.name))
    .sort((left, right) => sourceMockupSortValue(left.name) - sourceMockupSortValue(right.name) || left.name.localeCompare(right.name, "de"));
  const createdAt = (source: typeof sources[number]) => {
    const explicit = Date.parse(source.attachment.date || "");
    if (Number.isFinite(explicit)) return explicit;
    const id = source.attachment.id;
    return /^[0-9a-f]{24}$/i.test(id) ? parseInt(id.slice(0, 8), 16) * 1000 : null;
  };
  const times = sources.map(createdAt).filter((time): time is number => time !== null);
  if (!times.length) return sources;
  // Match the Offers import and mockup worker's 24-hour revision rule.
  // Undated sources and the newest source batch remain visible indefinitely.
  const cutoff = Math.max(...times) - 24 * 60 * 60 * 1000;
  return sources.filter(source => {
    const time = createdAt(source);
    return time === null || time >= cutoff;
  });
}

type QuoteReadyOfferStructure = {
  productType: QuoteReadyOfferStructureProductType;
  sourceMockupsPerDesign: 1 | 2;
};

function detectQuoteReadyProductType(text: string | null | undefined): QuoteReadyOfferStructureProductType | null {
  const normalized = String(text || "")
    .replace(/[\u2010-\u2015]/g, "-")
    .toLowerCase();
  if (!normalized.trim()) return null;

  if (/\bmarque+s?\b/.test(normalized)) return "marquee";
  const hasDoubleSidedMarker = /double\s*-?\s*sided|doppelseitig|zweiseitig|beidseitig/.test(normalized);
  const hasLightboxMarker = /light\s*-?\s*box|lightbox|lichtbox|lichtkasten|leuchtkasten|ultra\s*-?\s*thin[\s-]+acryl(?:ic)?/.test(normalized);
  if (/nasenschild/.test(normalized) || (hasDoubleSidedMarker && hasLightboxMarker)) {
    return "lightbox_double_sided";
  }
  if (
    /ultra\s*-?\s*thin[\s-]+(?:acryl(?:ic)?(?:[\s-]+(?:light\s*-?\s*box|lightbox|box))?|(?:light\s*-?\s*box|lightbox))\b|(?:led\s+)?leuchtkasten\s+slim|slim\s+led\s+lightbox/.test(normalized)
    || /^ultra\s*-?\s*thin$/.test(normalized.trim())
  ) {
    return "ultra_thin";
  }
  if (/acryl(?:ic)?\s*-?\s*(?:light\s*-?\s*box|lightbox)|(?:light\s*-?\s*box|lightbox)\s*-?\s*acryl(?:ic)?/.test(normalized)) {
    return "acrylic_lightbox";
  }
  if (/\b3\s*-?\s*d\b|front\s*-?\s*lit|front\s*beleuchtet|back\s*-?\s*lit|r(?:ü|ue|u)ck\s*beleuchtet|hinter\s*(?:be)?leuchtet|non\s*-?\s*lit|nonlit|unbeleuchtet|nicht\s*beleuchtet|full\s*-?\s*glow|fullglow/.test(normalized)) {
    return "three_d";
  }
  if (/\blight\s*-?\s*box\b|\blicht\s*-?\s*box\b|\blichtkasten\b|\bleuchtkasten\b/.test(normalized)) {
    return "lightbox";
  }
  if (/led\s*-?\s*neon|neon\s*flex|neonflex|led\s*flex|(?:led|neon)?\s*schriftzug/.test(normalized)) {
    return "neon";
  }
  return null;
}

function explicitQuoteReadyProductContext(customFields: CustomFieldMap) {
  return customFieldEntries(customFields)
    .filter(({ normalizedKey }) => /^(?:product|produkt|product type|produkttyp|produktart|template|offer template|angebot template|schildart|sign type)(?: \d+)?$/.test(normalizedKey))
    .map(({ value }) => value)
    .join("\n");
}

export function resolveQuoteReadyOfferStructure(card: TrelloCardData): QuoteReadyOfferStructure {
  const productType = detectQuoteReadyProductType(card.name)
    || detectQuoteReadyProductType(explicitQuoteReadyProductContext(card.customFields || {}))
    || "neon";
  return {
    productType,
    sourceMockupsPerDesign: productType === "neon" ? 1 : 2,
  };
}

function mixedQuoteReadyProductStructures(customFields: CustomFieldMap): QuoteReadyOfferStructure[] | null {
  // Match Offers' explicit Product 1 / Product 2 contract. Homogeneous cards
  // retain the existing source/anchor grouping, including multiple size anchors.
  const types = [1, 2].map((index) => detectQuoteReadyProductType(readCustomFieldValue(customFields, [
    `Product_${index}`, `Product ${index}`, `Produkt_${index}`, `Produkt ${index}`,
  ])));
  if (!types[0] || !types[1] || (types[0] === "neon") === (types[1] === "neon")) return null;
  return types.map((productType) => ({
    productType: productType!,
    sourceMockupsPerDesign: productType === "neon" ? 1 : 2,
  }));
}

function groupQuoteReadySourceMockups(
  sourceMockups: ReturnType<typeof listQuoteReadySourceMockups>,
  sourceMockupsPerDesign: 1 | 2,
) {
  const groups: Array<typeof sourceMockups> = [];
  for (let index = 0; index < sourceMockups.length; index += sourceMockupsPerDesign) {
    groups.push(sourceMockups.slice(index, index + sourceMockupsPerDesign));
  }
  return groups;
}

function productModelForQuoteReadyStructure(
  structure: QuoteReadyOfferStructure,
  sourceText: string,
): OfferSizeLadderProductModel {
  if (structure.productType === "three_d") {
    return /full\s*-?\s*glow|fullglow/i.test(sourceText) ? "full_glow" : "three_d";
  }
  if (structure.productType !== "neon") return "acryl_light_box";

  const normalized = sourceText.toLowerCase();
  if (/uv[\s-]*print|uvdruck|uv[\s-]*druck|print\s+on\s+acrylic/.test(normalized)) return "uv_print";
  if (/outdoor|aussen|außen|wasserdicht|wetterfest|ip65|ip67/.test(normalized)) return "outdoor";
  if (/neon\s*flex|neonflex|led\s*flex|led\s+logo|wandschild|led[\s-]*neon/.test(normalized)) return "neonflex";
  return "unknown";
}

function indexedDesignFieldValue(customFields: CustomFieldMap, index: number, kind: "color" | "backboard" | "usage" | "product") {
  if (kind === "color") {
    return readCustomFieldValue(customFields, [
      `Color_${index}`,
      `Color ${index}`,
      `Farbe_${index}`,
      `Farbe ${index}`,
      `Light_Color_${index}`,
      `Leuchtfarbe_${index}`,
      "Color",
      "Farbe",
      "Light_Color",
      "Leuchtfarbe",
    ]);
  }
  if (kind === "backboard") {
    return readCustomFieldValue(customFields, [
      `Backboard_${index}`,
      `Backboard ${index}`,
      `Rueckplatte_${index}`,
      `Rückplatte_${index}`,
      `Rueckplatte ${index}`,
      `Rückplatte ${index}`,
      "Backboard",
      "Rueckplatte",
      "Rückplatte",
    ]);
  }
  if (kind === "usage") {
    return readCustomFieldValue(customFields, [
      `Usage_${index}`,
      `Usage ${index}`,
      `Einsatzort_${index}`,
      `Einsatzort ${index}`,
      `Einsatzbereich_${index}`,
      "Usage",
      "Einsatzort",
      "Einsatzbereich",
    ]);
  }
  return readCustomFieldValue(customFields, [
    `Product_${index}`,
    `Product ${index}`,
    `Produkt_${index}`,
    `Produkt ${index}`,
    `Product Type_${index}`,
    `Product Type ${index}`,
    `Produkttyp_${index}`,
    `Produktart_${index}`,
    "Product",
    "Produkt",
    "Product Type",
    "Produkttyp",
    "Produktart",
  ]);
}

function sourceTextForAnchorGroup(params: {
  card: TrelloCardData;
  inputSourceText?: string | null;
  sourceMockupName: string;
  fieldIndexes: number[];
  anchors: OfferSizeLadderAnchorInput[];
}) {
  const { card, fieldIndexes } = params;
  const customFields = card.customFields || {};
  const indexedValues = fieldIndexes.flatMap((index) => [
    indexedDesignFieldValue(customFields, index, "product"),
    indexedDesignFieldValue(customFields, index, "color"),
    indexedDesignFieldValue(customFields, index, "backboard"),
    indexedDesignFieldValue(customFields, index, "usage"),
  ]);
  return [
    card.name,
    card.desc,
    params.inputSourceText,
    params.sourceMockupName,
    ...indexedValues,
    ...params.anchors.map((anchor) => anchor.rawText),
  ].filter(Boolean).join("\n");
}

function ultraThinManualReviewReason(
  card: TrelloCardData,
  inputSourceText: string | null | undefined,
  sizes: OfferSizeLadderIndexedSizeInput[],
): QuoteReadySizeLadderPreflightResult["skipReason"] {
  const productContext = [
    card.name,
    card.desc,
    inputSourceText,
    ...customFieldEntries(card.customFields || {}).map((entry) => `${entry.key}: ${entry.value}`),
  ].filter(Boolean).join("\n")
    // The form label lists both choices; only its value states the usage.
    .replace(/\bindoor\s*\/\s*outdoor\s*:/gi, "Einsatzort:");
  if (
    /\brgb[\w-]*\b|\boutdoor\b|aussen|außen|exterior|weatherproof|wetterfest|\bip\s*-?\s*\d{2}\b|sonder(?:konstruktion|ausf(?:u|ü)hrung|format|bau\w*)|special\s+(?:construction|build|format)|custom\s+(?:construction|build|format)|unusual\s+format|ungew(?:o|ö)hnliches?\s+format|update\s*-?\s*reihe|(?:back\s*-?\s*lit|backlit).{0,40}update|update.{0,40}(?:back\s*-?\s*lit|backlit)|neon\s*flex|neonflex|led\s*flex|full\s*-?\s*glow|fullglow|\b3\s*-?\s*d\b|marque+s?|double\s*-?\s*sided|doppelseitig|zweiseitig|beidseitig|nasenschild/i.test(productContext)
  ) {
    return "ultra_thin_non_standard_requires_manual_review";
  }
  if (!sizes.length) return "ultra_thin_size_unreadable_requires_manual_review";
  if (sizes.some((size) => Math.max(size.widthCm, size.heightCm) < ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS[0].longSideCm)) {
    return "ultra_thin_size_below_30cm_requires_manual_review";
  }
  if (sizes.some((size) => Math.max(size.widthCm, size.heightCm) > ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_LONG_SIDE_CM + 0.001)) {
    return "ultra_thin_size_over_150cm_requires_manual_review";
  }
  if (sizes.some((size) => (
    Math.max(size.widthCm, size.heightCm) / Math.min(size.widthCm, size.heightCm)
      > ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_ASPECT_RATIO + 0.001
  ))) {
    return "ultra_thin_unusual_format_requires_manual_review";
  }
  return null;
}

function distributeAnchorGroups<T extends { fieldIndex: number }>(anchors: T[], designCount: number) {
  const sorted = [...anchors].sort((left, right) => left.fieldIndex - right.fieldIndex);
  const base = Math.floor(sorted.length / designCount);
  const remainder = sorted.length % designCount;
  const groups: T[][] = [];
  let offset = 0;
  for (let index = 0; index < designCount; index += 1) {
    const size = base + (index < remainder ? 1 : 0);
    groups.push(sorted.slice(offset, offset + size));
    offset += size;
  }
  return groups;
}

function mixedLegacyBaseItems(fields: CustomFieldMap, productStructures: QuoteReadyOfferStructure[] | null) {
  if (!productStructures || readCustomFieldValue(fields, ["offer_items_json"])) return null;
  const discount = readCustomFieldValue(fields, ["discount_percent", "offer_discount_percent"]);
  const configuredDiscount = Number(discount?.replace("%", "").replace(",", "."));
  const validDiscount = Number.isFinite(configuredDiscount) && configuredDiscount > 0 && configuredDiscount < 100;
  const discountPercent = validDiscount ? configuredDiscount : 20;
  const items = productStructures.map((structure, index) => {
    const fieldIndex = index + 1;
    const size = readCustomFieldValue(fields, indexedFieldNames(fieldIndex, "size"));
    const price = readCustomFieldValue(fields, indexedFieldNames(fieldIndex, "total"));
    const color = indexedDesignFieldValue(fields, fieldIndex, "color");
    const backboard = indexedDesignFieldValue(fields, fieldIndex, "backboard");
    const usage = indexedDesignFieldValue(fields, fieldIndex, "usage");
    const name = readCustomFieldValue(fields, ["design", "title", "item_title", "position"].map(
      (label) => `${label}_${fieldIndex}`,
    ));
    const unitPriceNet = parseMoneyNumber(price);
    // Quantity tiers and individually specified price strings keep their
    // existing import path. They aren't plain size/price anchors.
    if (!size || !price || !/^\d+(?:[.,]\d+)?$/.test(price) || !unitPriceNet
      || /\b(?:stück|stueck|pcs|menge|qty|pieces)\b/i.test(backboard || "")) return null;
    return {
      structure,
      item: {
        title: `Design ${fieldIndex}${name ? ` · ${name}` : ""}`,
        description: [
          `Größe: ${size}`,
          color ? `Leuchtfarbe: ${color}` : null,
          backboard ? `Rückplatte: ${backboard}` : null,
        ].filter(Boolean).join("\n"),
        usage,
        unitPriceNet,
        discountPercent,
        ...(validDiscount && configuredDiscount === 20 ? { discountLabel: "20% Sonderrabatt" } : {}),
        quantityEditable: true,
      },
    };
  });
  return items.every((entry) => entry !== null) ? items : null;
}

function publicOfferItemsForLegacyMixedPreflight(
  baseItems: NonNullable<ReturnType<typeof mixedLegacyBaseItems>>,
  designs: QuoteReadySizeLadderPreflightDesign[],
) {
  const projection = baseItems.flatMap((entry, index) => {
    if (!entry) return [];
    const { structure, item } = entry;
    const ladder = designs.find((design) => design.designIndex === index + 1)?.sizeLadder;
    if (structure.productType !== "neon" || !ladder) return [item];
    return ladder.options.filter((option) => option.reviewStatus !== "blocked").map((option) => {
      if (option.isDefault) return item;
      const { unitPriceNet: _supplierPrice, ...specification } = item;
      return {
        ...specification,
        description: item.description.replace(/^Größe:[^\n]+/im, `Größe: ${option.sizeLabel}`),
        customerUnitPriceNet: option.customerUnitPriceNet,
        selectedByDefault: false,
      };
    });
  });
  return stringifyCompactOfferItemsForTrello(projection);
}

function publicOfferItemsForQuoteReadyPreflight(card: TrelloCardData, result: QuoteReadySizeLadderPreflightResult) {
  const items: Array<Record<string, unknown>> = [];
  const useHighDensityProjection = result.expectedDesignCount >= 5;
  const defaultUsage = readCustomFieldValue(card.customFields || {}, ["Usage", "Einsatzort", "Einsatzbereich"]);
  for (const design of result.designs) {
    const options = design.sizeLadder.options
      .filter((option) => option.reviewStatus !== "blocked")
      .sort((a, b) => a.sortOrder - b.sortOrder || a.longSideCm - b.longSideCm);
    if (!options.length) continue;

    const firstFieldIndex = design.anchorFieldIndexes[0] || design.designIndex;
    const customFields = card.customFields || {};
    const color = indexedDesignFieldValue(customFields, firstFieldIndex, "color");
    const backboard = indexedDesignFieldValue(customFields, firstFieldIndex, "backboard");
    const usage = indexedDesignFieldValue(customFields, firstFieldIndex, "usage");
    const defaultOption = options.find((option) => option.isDefault) || options[0]!;
    const titleBase = result.structureProductType === "ultra_thin" ? "LED Leuchtkasten Slim" : "Leuchtschild";
    const title = result.expectedDesignCount > 1
      ? `${useHighDensityProjection && result.structureProductType !== "ultra_thin" ? "" : `${titleBase} `}Design ${design.designIndex}`
      : `${titleBase} Design`;

    for (const option of options) {
      const description = useHighDensityProjection
        ? [
            `Größe: ${option.sizeLabel}`,
            color,
            backboard,
            !defaultUsage && usage ? `Usage: ${usage}` : null,
          ].filter(Boolean).join(" · ")
        : [
            `Größe: ${option.sizeLabel}`,
            color ? `Leuchtfarbe: ${color}` : null,
            backboard ? `Rückplatte: ${backboard}` : null,
            usage ? `Einsatzort: ${usage}` : null,
          ].filter(Boolean).join("\n");
      items.push({
        section: "LED-Leuchtschild",
        title,
        pricingProfile: result.structureProductType === "ultra_thin"
          ? ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE
          : undefined,
        description,
        quantity: 1,
        customerUnitPriceNet: option.customerUnitPriceNet,
        selectable: true,
        selectedByDefault: option === defaultOption,
        quantityEditable: true,
        minQuantity: 1,
      });
    }
  }

  if (!items.length) {
    throw new QuoteValidationError("Keine freigegebenen Größenoptionen für Trello offer_items_json vorhanden.", [], 409);
  }
  if (items.length > OFFER_SIZE_LADDER_MAX_OFFER_ITEMS) {
    throw new QuoteValidationError(
      `Quote-ready Groessenleiter erzeugt ${items.length} Angebotspositionen, erlaubt sind maximal ${OFFER_SIZE_LADDER_MAX_OFFER_ITEMS}.`,
      [],
      409,
    );
  }
  return stringifyCompactOfferItemsForTrello(items, { omitFalseDefaults: useHighDensityProjection });
}

function isOwnedUltraThinOfferItemsProjection(value: string | null | undefined) {
  if (!value) return false;
  try {
    const items = JSON.parse(value) as unknown;
    return Array.isArray(items)
      && items.length > 0
      && items.every((item) => Boolean(
        item
        && typeof item === "object"
        && (item as Record<string, unknown>).pricingProfile === ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE,
      ));
  } catch {
    return false;
  }
}

async function clearOwnedUltraThinOfferItemsProjection(card: TrelloCardData) {
  const field = findEditableCustomField(card.editableFields, ["offer_items_json", "Offer Items JSON", "Offer_Items_JSON"]);
  const currentValue = typeof field?.value === "string"
    ? field.value
    : readCustomFieldValue(card.customFields || {}, ["offer_items_json", "Offer Items JSON", "Offer_Items_JSON"]);
  if (!isOwnedUltraThinOfferItemsProjection(currentValue)) return null;
  if (!field) {
    throw new QuoteValidationError(
      "Die alte Ultra-Thin-Groessenleiter konnte nicht aus Trello entfernt werden.",
      ["trello_offer_items_json_field_not_editable"],
      409,
    );
  }
  await updateTrelloCustomField({
    cardId: card.id,
    fieldId: field.id,
    type: field.type || "text",
    value: "[]",
  });
  return {
    written: true,
    fieldName: field.name,
    optionCount: 0,
  };
}

async function supersedeOwnedUltraThinSizeLadderDrafts(trelloCardIds: string[]) {
  const cardIds = [...new Set(trelloCardIds.map((value) => String(value || "").trim()).filter(Boolean))];
  if (!cardIds.length) return 0;
  const rows = await supabaseRequest<OfferSizeLadderAnchorSetRow[]>("offer_size_quote_anchor_sets", undefined, {
    select: "id,metadata",
    trello_card_id: cardIds.length === 1 ? `eq.${cardIds[0]}` : `in.(${cardIds.join(",")})`,
    status: "neq.superseded",
  });
  const ownedIds = rows
    .filter((row) => row.metadata?.pricing_profile === ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE)
    .map((row) => row.id)
    .filter(Boolean);
  if (!ownedIds.length) return 0;

  await supabaseRequest("offer_size_quote_anchor_sets", {
    method: "PATCH",
    body: JSON.stringify({
      status: "superseded",
      updated_at: new Date().toISOString(),
    }),
    headers: { Prefer: "return=minimal" },
  }, {
    id: `in.(${ownedIds.join(",")})`,
  });
  return ownedIds.length;
}

async function retireOwnedUltraThinSizeLadderState(input: {
  card: TrelloCardData;
  trelloCardIds: string[];
  projectToTrello: boolean;
  persist: boolean;
}) {
  const field = findEditableCustomField(input.card.editableFields, ["offer_items_json", "Offer Items JSON", "Offer_Items_JSON"]);
  const currentValue = typeof field?.value === "string"
    ? field.value
    : readCustomFieldValue(input.card.customFields || {}, ["offer_items_json", "Offer Items JSON", "Offer_Items_JSON"]);
  // Do not add reads or writes to unrelated products' existing release paths.
  if (!isOwnedUltraThinOfferItemsProjection(currentValue)) return null;
  // Clear the customer-facing projection first. If either boundary fails, the
  // release remains blocked instead of allowing a stale Ultra-Thin ladder.
  const trelloProjection = input.projectToTrello
    ? await clearOwnedUltraThinOfferItemsProjection(input.card)
    : null;
  if (input.persist) {
    await supersedeOwnedUltraThinSizeLadderDrafts(input.trelloCardIds);
  }
  return trelloProjection;
}

async function projectQuoteReadySizeLadderToTrello(card: TrelloCardData, result: QuoteReadySizeLadderPreflightResult) {
  let field = findEditableCustomField(card.editableFields, ["offer_items_json", "Offer Items JSON", "Offer_Items_JSON"]);
  let createdField = false;

  if (!field) {
    if (!card.idBoard) {
      return {
        written: false,
        fieldName: "offer_items_json",
        optionCount: 0,
        error: "trello_offer_items_json_board_missing",
      };
    }
    const created = await createTrelloBoardCustomField({
      boardId: card.idBoard,
      name: "offer_items_json",
      type: "text",
      pos: "bottom",
      displayCardFront: false,
    });
    field = {
      id: created.id,
      name: created.name || "offer_items_json",
      type: created.type || "text",
      value: null,
      displayValue: null,
      options: [],
    };
    createdField = true;
  }

  const value = result.offerItemsJson || publicOfferItemsForQuoteReadyPreflight(card, result);
  validateOfferItemsJsonProjection(value);
  assertTrelloCustomFieldTextFits(value);
  if (field.value === value) {
    return {
      written: true,
      skipped: true,
      fieldName: field.name,
      optionCount: JSON.parse(value).length,
      createdField,
    };
  }
  if (typeof field.value === "string" && field.value && result.designs.length < result.expectedDesignCount) {
    const current = await getTrelloCard(card.id);
    const currentField = current.editableFields?.find((entry) => entry.id === field.id);
    if (currentField?.value === value) {
      return { written: true, skipped: true, fieldName: field.name, optionCount: JSON.parse(value).length, createdField };
    }
    if (currentField?.value !== field.value || hasNoSizeLadderLabel(current.labels)) {
      throw new QuoteValidationError("Das Trello-Angebot wurde während der Größenberechnung geändert.", ["offer_items_json_changed"], 409);
    }
  }
  await updateTrelloCustomField({
    cardId: card.id,
    fieldId: field.id,
    type: field.type || "text",
    value,
  });
  return {
    written: true,
    fieldName: field.name,
    optionCount: JSON.parse(value).length,
    createdField,
  };
}

function quoteReadyPreflightStatus(input: {
  issues: string[];
  warnings: string[];
  designs: QuoteReadySizeLadderPreflightDesign[];
}): QuoteReadySizeLadderPreflightStatus {
  if (input.issues.length || input.designs.some((design) => design.sizeLadder.status === "blocked")) return "blocked";
  if (input.warnings.length || input.designs.some((design) => design.sizeLadder.status === "needs_review")) return "needs_review";
  return "ready";
}

export function formatQuoteReadySizeLadderPreflightComment(result: QuoteReadySizeLadderPreflightResult) {
  const statusLabel = result.status === "ready" ? "READY" : result.status === "needs_review" ? "NEEDS REVIEW" : "BLOCKED";
  const inputLabel = result.structureProductType === "ultra_thin" ? "Groessenangaben" : "Supplier-Anker";
  const lines = [
    QUOTE_READY_SIZE_LADDER_COMMENT_MARKER,
    `Quote ready Groessenleiter: ${statusLabel}`,
    result.sourceMockupCountsByDesign
      ? `Regel je Produkt: ${result.sourceMockupCountsByDesign.map((count, index) => `${index + 1}. ${count} Ausgangsmockup${count === 1 ? "" : "s"}`).join(" | ")}`
      : `Produkttyp: ${result.structureProductType} | Regel: ${result.sourceMockupsPerDesign} Ausgangsmockup${result.sourceMockupsPerDesign === 1 ? "" : "s"} = 1 Design`,
    `Designs: ${result.expectedDesignCount} | Ausgangsmockups: ${result.sourceMockupCount} | ${inputLabel}: ${result.anchorCount}`,
    result.anchorsPerDesign ? `Anker pro Design: ${result.anchorsPerDesign}` : null,
    result.designs.length ? "" : null,
    ...result.designs.map((design) => {
      const defaultOption = design.sizeLadder.options.find((option) => option.isDefault) || design.sizeLadder.options[0];
      return [
        `Design ${design.designIndex}: ${design.anchorCount} Anker (${design.anchorFieldIndexes.join(", ")})`,
        defaultOption ? `Start: ${defaultOption.sizeLabel} / ${defaultOption.customerUnitPriceNet} EUR netto` : null,
        `Status: ${design.sizeLadder.status}, Modell: ${design.productModel}, Confidence: ${Math.round(design.sizeLadder.confidence * 100)}%`,
      ].filter(Boolean).join(" | ");
    }),
    result.issues.length ? "" : null,
    ...result.issues.map((issue) => `BLOCKER: ${issue}`),
    result.warnings.length ? "" : null,
    ...result.warnings.map((warning) => `CHECK: ${warning}`),
  ];
  return lines.filter((line): line is string => line !== null).join("\n");
}

export function bindSourceDimensionsToAnchors(
  groups: OfferSizeLadderIndexedAnchorInput[][],
  source: OfferSourceDimensions,
) {
  const owners = new Map<number, number>();
  return groups.map((group, designIndex) => group.map(anchor => {
    const current = parseSizeText(source.sizeFields[`size_${anchor.fieldIndex}`] || source.sizeFields[`size${anchor.fieldIndex}`]);
    if (!current || current.widthCm !== anchor.widthCm || current.heightCm !== anchor.heightCm) {
      throw new QuoteValidationError("Size-Feld hat sich während der PDF-Prüfung geändert.", ["pdf_size_source_changed"], 409);
    }
    const matches = source.drawings.flatMap((drawing, index) => {
      const direct = Math.max(Math.abs(anchor.widthCm - drawing.drawingWidthCm), Math.abs(anchor.heightCm - drawing.drawingHeightCm));
      const swapped = Math.max(Math.abs(anchor.heightCm - drawing.drawingWidthCm), Math.abs(anchor.widthCm - drawing.drawingHeightCm));
      return Math.min(direct, swapped) <= 1 + 1e-9 ? [{ drawing, index }] : [];
    });
    const sizeLabel = `Size_${anchor.fieldIndex} (${anchor.widthCm} × ${anchor.heightCm} cm)`;
    if (!matches.length) {
      throw new QuoteValidationError(
        `${sizeLabel}: Keine PDF-Zeichnung innerhalb von ±1 cm je Maß gefunden. Size-Feld und aktuelle PDF prüfen.`,
        ["pdf_size_assignment_ambiguous"], 422,
      );
    }
    const { drawing, index } = matches[0]!;
    // A single offered design only needs common dimensions, not a PDF variant
    // selection. Allow tiny PDF-coordinate noise (0.0001 mm), never the 1 cm
    // anchor tolerance, when comparing candidates. Preserve horizontal width.
    const sameDimensions = matches.every(({ drawing: candidate }) =>
      Math.abs(candidate.drawingWidthCm - drawing.drawingWidthCm) <= 1e-5
      && Math.abs(candidate.drawingHeightCm - drawing.drawingHeightCm) <= 1e-5,
    );
    if (matches.length > 1 && (groups.length !== 1 || !sameDimensions)) {
      throw new QuoteValidationError(
        `${sizeLabel}: ${matches.length} PDF-Zeichnungen passen innerhalb von ±1 cm je Maß; Maße oder Designzuordnung sind nicht eindeutig. Aktuelle PDF auf die angebotene Variante begrenzen.`,
        ["pdf_size_assignment_ambiguous"], 422,
      );
    }
    if (owners.has(index) && owners.get(index) !== designIndex) {
      throw new QuoteValidationError("Dieselbe PDF-Zeichnung passt zu mehreren Designs.", ["pdf_size_assignment_ambiguous"], 422);
    }
    owners.set(index, designIndex);
    // Width is always horizontal in the drawing. Keep the supplier price with
    // its original field/design and retain precision before growing the ladder.
    return { ...anchor, widthCm: drawing.drawingWidthCm, heightCm: drawing.drawingHeightCm };
  }));
}

// A manually numbered offer can mix Neon, 3D and special shapes on one card.
// Use the explicit groups and exact supplier anchors instead of inferring the
// product type for the entire card from its title or its first Product field.
async function buildExplicitMixedNeonLadders(
  card: TrelloCardData,
  input: Omit<QuoteReadySizeLadderPreflightInput, "trelloCard">,
  trelloCardUrl: string | null,
): Promise<QuoteReadySizeLadderPreflightResult | null> {
  const fields = card.customFields || {};
  const rawItems = readCustomFieldValue(fields, ["offer_items_json"]);
  if (!rawItems || !/\bDesign +#?\d+\b/i.test(rawItems)) return null;
  const parsed: unknown = JSON.parse(rawItems);
  if (!Array.isArray(parsed) || parsed.some((row) => !row || typeof row !== "object")) return null;
  const items = parsed as Array<Record<string, unknown>>;
  const groups = new Map<number, typeof items>();
  for (const item of items) {
    if (/zusatz|versand/i.test(String(item.section || ""))) continue;
    const index = Number(String(item.title).match(/\bDesign +#?(\d+)\b/i)?.[1]);
    if (!Number.isSafeInteger(index) || index < 1) return null;
    const variants = groups.get(index) || [];
    variants.push(item);
    groups.set(index, variants);
  }

  const indexedProducts = mixedQuoteReadyProductStructures(fields);
  const neonGroups = [...groups].filter(([index, variants]) => variants.every((item) => {
    const source = `${item.title}\n${item.description || ""}`;
    const type = detectQuoteReadyProductType(source) || indexedProducts?.[index - 1]?.productType;
    return !/\bneon[ -]+halo\b|^Größe:\s*[Ø⌀]/im.test(source) && type === "neon";
  }));
  if (!neonGroups.length || neonGroups.length === groups.size) return null;
  validateOfferItemsJsonProjection(rawItems);

  const sources = listQuoteReadySourceMockups(card);
  const warnings: string[] = [];
  const issues: string[] = [];
  const anchors = extractIndexedTrelloAnchors(fields, warnings);
  const designs: QuoteReadySizeLadderPreflightDesign[] = [];
  const additionsByGroup = new Map<typeof items[number], typeof items>();
  const claimedAnchors = new Set<number>();
  const customerFactor = getFactorOverride(fields) ?? input.customerFactor;
  for (const [designIndex, variants] of neonGroups) {
    const designId = `design_${designIndex}`;
    const description = String(variants[0]!.description || "");
    const sizeLine = /^Größe:\s*([^\n]+)/im;
    const sizes = variants.map((item) => parseSizeText(String(item.description || "").match(sizeLine)?.[1]));
    const hasSupplierPrices = variants.some((item) => item.unitPriceNet !== undefined);
    const matchesBySize = variants.map((item, index) => {
      const size = sizes[index];
      if (!size || (hasSupplierPrices && item.unitPriceNet === undefined)) return [];
      return anchors.filter((anchor) => (!indexedProducts || anchors.length !== 2 || anchor.fieldIndex === designIndex)
        && Math.abs(anchor.widthCm - size.widthCm) < 0.01
        && Math.abs(anchor.heightCm - size.heightCm) < 0.01
        && (item.unitPriceNet === undefined
          || Math.abs(anchor.productionPrice + anchor.shippingPrice - Number(item.unitPriceNet)) < 0.01));
    });
    const groupAnchors = matchesBySize.flat();
    const sameConfiguration = variants.every((item) => item.title === variants[0]!.title
      && (item.inheritDesignDescription === true
        || String(item.description || "").replace(sizeLine, "").trim() === description.replace(sizeLine, "").trim()));
    if (sizes.some((size) => !size) || !sameConfiguration || !groupAnchors.length
      || matchesBySize.some((matches, index) => matches.length > 1
        || (!matches.length && variants[index]!.unitPriceNet !== undefined))
      || new Set(groupAnchors).size !== groupAnchors.length
      || groupAnchors.some((anchor) => claimedAnchors.has(anchor.fieldIndex))) {
      issues.push(`${designId}:explicit_neon_supplier_anchors_ambiguous`);
      continue;
    }
    groupAnchors.forEach((anchor) => claimedAnchors.add(anchor.fieldIndex));
    const productModel = productModelForQuoteReadyStructure({ productType: "neon", sourceMockupsPerDesign: 1 }, description);
    const sizeLadder = await generateOfferSizeLadder({
      ...input,
      trelloCardId: card.id,
      trelloCardUrl,
      designId,
      productModel: productModel === "unknown" ? "neonflex" : productModel,
      customerFactor,
      anchors: normalizeExtractedAnchorRoles(groupAnchors),
      persist: input.persist === true,
    });
    const sourceMockupName = sources.length === groups.size ? sources[designIndex - 1]?.name || "" : "";
    designs.push({
      designId, designIndex, sourceMockupName, sourceMockupNames: sourceMockupName ? [sourceMockupName] : [],
      anchorFieldIndexes: groupAnchors.map((anchor) => anchor.fieldIndex),
      anchorCount: groupAnchors.length,
      productModel: sizeLadder.productModel,
      sizeLadder,
    });
    warnings.push(...sizeLadder.warnings.map((warning) => `${designId}:${warning}`));
    issues.push(...sizeLadder.issues.map((issue) => `${designId}:${issue}`));
    const { section, title, quantity, selectable, quantityEditable, minQuantity, maxQuantity, discountPercent } = variants[0]!;
    const added = sizeLadder.options.filter((option) => option.reviewStatus !== "blocked"
      && !sizes.some((size) => size && Math.abs(Math.max(size.widthCm, size.heightCm) - option.longSideCm) < 0.01))
      .map((option) => ({
        section, title, quantity, selectable, quantityEditable, minQuantity, maxQuantity, discountPercent,
        description: description.replace(sizeLine, `Größe: ${option.sizeLabel}`),
        customerUnitPriceNet: option.customerUnitPriceNet,
        selectedByDefault: false,
      }));
    if (added.length) additionsByGroup.set(variants[0]!, added);
  }

  // Explicit image slots can refer to an absolute row index. Their existing
  // rows keep those indexes; automatic image links use the numbered designs.
  const hasCustomImages = readCustomFieldValue(fields, ["offer_images_json", "ai_mockups_json", "ki_mockups_json", "mockups_json"]);
  const replacements = new Map<typeof items[number], typeof items>();
  if (!hasCustomImages) {
    for (const [, variants] of neonGroups) {
      const first = variants[0]!;
      const additions = additionsByGroup.get(first);
      if (!additions) continue;
      const longSide = (item: typeof first) => {
        const size = parseSizeText(String(item.description || "").match(/^Größe:\s*([^\n]+)/im)?.[1]);
        return size ? Math.max(size.widthCm, size.heightCm) : Infinity;
      };
      replacements.set(first, [...variants, ...additions].sort((a, b) => longSide(a) - longSide(b)));
      for (const variant of variants.slice(1)) replacements.set(variant, []);
    }
  }
  const expanded = hasCustomImages ? [...items, ...[...additionsByGroup.values()].flat()]
    : items.flatMap((item) => replacements.get(item) ?? [item]);
  const status = quoteReadyPreflightStatus({ issues, warnings, designs });
  let offerItemsJson = status === "blocked" ? null : expanded.length === items.length
    ? rawItems : stringifyCompactOfferItemsForTrello(expanded);
  if (offerItemsJson && offerItemsJson.length > TRELLO_CUSTOM_FIELD_TEXT_MAX_CHARS) {
    // Keep the full specification on the priced anchors and let the Offers
    // importer copy it to the generated sizes of the same numbered design.
    const originalItems = new Set(items);
    offerItemsJson = stringifyCompactOfferItemsForTrello(expanded.map((item) => {
      if (originalItems.has(item) || !String(item.description).includes("\n")) return item;
      return {
        ...item,
        description: String(item.description).match(/^Größe:[^\n]+/im)?.[0],
        inheritDesignDescription: true,
      };
    }));
  }
  if (offerItemsJson) {
    validateOfferItemsJsonProjection(offerItemsJson);
    assertTrelloCustomFieldTextFits(offerItemsJson);
  }
  const result: QuoteReadySizeLadderPreflightResult = {
    status,
    trelloCardId: card.id,
    trelloCardUrl,
    trelloCardName: trimNullable(card.name),
    structureProductType: "neon",
    sourceMockupsPerDesign: 1,
    sourceMockupCount: sources.length,
    expectedDesignCount: groups.size,
    anchorCount: claimedAnchors.size,
    anchorsPerDesign: null,
    issues,
    warnings,
    designs,
    offerItemsJson,
    trelloComment: "",
    trelloProjection: null,
    commentProjection: null,
  };
  result.trelloComment = formatQuoteReadySizeLadderPreflightComment(result);
  return result;
}

export async function buildQuoteReadySizeLadderPreflightFromTrelloCard(
  card: TrelloCardData,
  input: Omit<QuoteReadySizeLadderPreflightInput, "trelloCard"> & { trelloCard?: string | null } = {},
): Promise<QuoteReadySizeLadderPreflightResult> {
  const canonicalTrelloCardId = card.id || normalizeTrelloCardIdentifier(input.trelloCard) || "";
  if (!canonicalTrelloCardId) throw new QuoteValidationError("Trello Card ID fehlt.");

  const resolvedCard: TrelloCardData = {
    ...card,
    customFields: quoteReadyOfferFields(card),
  };

  const warnings: string[] = [];
  const issues: string[] = [];
  const structure = resolveQuoteReadyOfferStructure(resolvedCard);
  const trelloCardUrl = input.trelloCard && String(input.trelloCard).includes("trello.com/c/")
    ? String(input.trelloCard)
    : null;

  if (hasNoSizeLadderLabel(resolvedCard.labels)) {
    return {
      status: "ready",
      skipReason: "trello_label_no_size_ladder",
      trelloCardId: canonicalTrelloCardId,
      trelloCardUrl,
      trelloCardName: trimNullable(resolvedCard.name),
      structureProductType: structure.productType,
      sourceMockupsPerDesign: structure.sourceMockupsPerDesign,
      sourceMockupCount: 0,
      expectedDesignCount: 0,
      anchorCount: 0,
      anchorsPerDesign: null,
      issues: [],
      warnings: [],
      designs: [],
      offerItemsJson: null,
      trelloComment: [
        QUOTE_READY_SIZE_LADDER_COMMENT_MARKER,
        "Quote ready Groessenleiter: SKIPPED",
        `Grund: Trello-Label \"${NO_SIZE_LADDER_TRELLO_LABEL}\".`,
      ].join("\n"),
      trelloProjection: null,
      commentProjection: input.commentToTrello === true ? { written: false, skipped: true } : null,
    };
  }

  if (structure.productType !== "ultra_thin") {
    await retireOwnedUltraThinSizeLadderState({
      card,
      trelloCardIds: [canonicalTrelloCardId],
      projectToTrello: input.projectToTrello !== false,
      persist: input.persist === true,
    });
  }

  const explicitMixedLadders = await buildExplicitMixedNeonLadders(resolvedCard, input, trelloCardUrl);
  if (explicitMixedLadders) return finishQuoteReadySizeLadderPreflight(resolvedCard, input, explicitMixedLadders);

  const sourceMockups = listQuoteReadySourceMockups(resolvedCard);
  const productStructures = mixedQuoteReadyProductStructures(resolvedCard.customFields || {});
  const sourceCounts = productStructures?.map((product) => product.sourceMockupsPerDesign);
  const explicitSourceProducts = sourceMockups.map((source) => {
    const match = parseMockupName(source.name)?.normalizedSourceToken.match(/^_(1|2)_\d+$/);
    return match ? Number(match[1]) : null;
  });
  const hasExplicitSourceProducts = explicitSourceProducts.some((product) => product !== null);
  let sourceOffset = 0;
  const sourceMockupGroups = sourceCounts
    ? sourceCounts.map((count, index) => {
        if (hasExplicitSourceProducts) {
          return sourceMockups.filter((_source, sourceIndex) => explicitSourceProducts[sourceIndex] === index + 1);
        }
        const group = sourceMockups.slice(sourceOffset, sourceOffset + count);
        sourceOffset += count;
        return group;
      })
    : groupQuoteReadySourceMockups(sourceMockups, structure.sourceMockupsPerDesign);
  const expectedDesignCount = sourceMockupGroups.length;
  const indexedAnchors = structure.productType === "ultra_thin"
    ? []
    : extractIndexedTrelloAnchors(resolvedCard.customFields || {}, warnings);
  const indexedSizes = structure.productType === "ultra_thin"
    ? extractIndexedTrelloSizes(resolvedCard.customFields || {})
    : [];
  const ultraThinSkipReason = structure.productType === "ultra_thin"
    ? ultraThinManualReviewReason(resolvedCard, input.sourceText, indexedSizes)
    : null;

  if (ultraThinSkipReason) {
    const skippedResult: QuoteReadySizeLadderPreflightResult = {
      status: "ready",
      skipReason: ultraThinSkipReason,
      trelloCardId: canonicalTrelloCardId,
      trelloCardUrl,
      trelloCardName: trimNullable(card.name),
      structureProductType: structure.productType,
      sourceMockupsPerDesign: structure.sourceMockupsPerDesign,
      sourceMockupCount: sourceMockups.length,
      expectedDesignCount,
      anchorCount: indexedSizes.length,
      anchorsPerDesign: null,
      issues: [],
      warnings: [],
      designs: [],
      offerItemsJson: null,
      trelloComment: [
        QUOTE_READY_SIZE_LADDER_COMMENT_MARKER,
        "Quote ready Groessenleiter: SKIPPED",
        `Grund: ${ultraThinSkipReason}.`,
      ].join("\n"),
      trelloProjection: null,
      commentProjection: input.commentToTrello === true ? { written: false, skipped: true } : null,
    };
    skippedResult.trelloProjection = await retireOwnedUltraThinSizeLadderState({
      card,
      trelloCardIds: [canonicalTrelloCardId],
      projectToTrello: input.projectToTrello !== false,
      persist: input.persist === true,
    });
    return skippedResult;
  }

  const indexedInputs: Array<OfferSizeLadderIndexedAnchorInput | OfferSizeLadderIndexedSizeInput> = structure.productType === "ultra_thin"
    ? indexedSizes
    : indexedAnchors;
  const customerFactor = getFactorOverride(resolvedCard.customFields || {}) ?? input.customerFactor;

  if (!sourceMockups.length) issues.push("source_mockups_missing");
  if (sourceCounts
    ? sourceMockups.length !== sourceCounts.reduce<number>((sum, count) => sum + count, 0)
    : sourceMockups.length % structure.sourceMockupsPerDesign !== 0) {
    issues.push("source_mockup_pair_incomplete");
  }
  if (sourceCounts && (
    new Set(sourceMockups.map((source) => parseMockupName(source.name)?.normalizedSourceToken)).size !== sourceMockups.length
    || (hasExplicitSourceProducts && (
      explicitSourceProducts.some((product) => product === null)
      || sourceMockupGroups.some((group, index) => group.length !== sourceCounts[index])
    ))
  )) {
    issues.push("mixed_product_source_assignment_ambiguous");
  }
  if (!indexedInputs.length) issues.push(structure.productType === "ultra_thin" ? "size_fields_missing" : "supplier_anchor_fields_missing");
  if (expectedDesignCount && indexedInputs.length < expectedDesignCount) {
    issues.push(structure.productType === "ultra_thin" ? "size_count_below_design_count" : "anchor_count_below_design_count");
  }
  if (expectedDesignCount && indexedInputs.length > 0 && indexedInputs.length % expectedDesignCount !== 0) {
    warnings.push(structure.productType === "ultra_thin" ? "size_count_not_evenly_divisible_by_design_count" : "anchor_count_not_evenly_divisible_by_design_count");
  }
  if (productStructures && (
    indexedAnchors.length !== 2
    || ![1, 2].every((index) => indexedAnchors.some((anchor) => anchor.fieldIndex === index))
  )) {
    issues.push("mixed_product_anchor_assignment_ambiguous");
  }

  const designs: QuoteReadySizeLadderPreflightDesign[] = [];
  let anchorGroups = expectedDesignCount && indexedInputs.length >= expectedDesignCount
    ? distributeAnchorGroups(indexedInputs, expectedDesignCount)
    : [];

  let sourcePdf: OfferSizeLadderGenerateInput["sourcePdf"];
  const pdfs = (card.attachments || []).filter(a => /\.pdf$/i.test(a.name || ""));
  if (card.idBoard === "63d10c34105771f01ccf4296" && structure.productType === "neon"
    && !productStructures && anchorGroups.length && pdfs.length) {
    // Reuse Offers' authenticated, read-only PDF parser. The usual preflight
    // and customer send path remain unchanged. Unsupported PDFs retain review.
    let source: OfferSourceDimensions | undefined;
    try { source = await getOfferSourceDimensions(canonicalTrelloCardId); }
    catch(error) {
      if(error instanceof OpsOfferApiError && error.code === "SOURCE_DIMENSIONS_REVIEW_REQUIRED") {
        warnings.push("pdf_dimensions_require_review");
      } else throw error;
    }
    if (source) {
      const sorted = [...pdfs].sort((a, b) => Date.parse(b.date || "") - Date.parse(a.date || ""));
      if (source.sourceAttachmentId !== sorted[0]?.id || (sorted.length > 1
        && (sorted.some(a => !Number.isFinite(Date.parse(a.date || ""))) || Date.parse(sorted[0]!.date!) === Date.parse(sorted[1]!.date!)))) {
        throw new QuoteValidationError("Aktuelle PDF hat sich während der Maßprüfung geändert.", ["pdf_size_source_changed"], 409);
      }
      anchorGroups = bindSourceDimensionsToAnchors(anchorGroups as OfferSizeLadderIndexedAnchorInput[][], source);
      sourcePdf = { attachmentId: source.sourceAttachmentId, sha256: source.sourceSHA256 };
    }
  }

  const mixedBaseItems = mixedLegacyBaseItems(resolvedCard.customFields || {}, productStructures);
  for (let index = 0; index < anchorGroups.length; index += 1) {
    const group = anchorGroups[index] || [];
    const sourceMockupGroup = sourceMockupGroups[index] || [];
    const designStructure = productStructures?.[index] || structure;
    const sourceMockup = sourceMockupGroup[0];
    if (!sourceMockup || sourceMockupGroup.length !== designStructure.sourceMockupsPerDesign || !group.length) continue;
    const anchors = structure.productType === "ultra_thin"
      ? [...group]
          .sort((left, right) => Math.max(left.widthCm, left.heightCm) - Math.max(right.widthCm, right.heightCm))
          .flatMap((size, sizeIndex) => {
            const configured = configuredUltraThinAnchorsForSize(size);
            // Like Neon, keep further entered non-grid anchors as selectable sizes.
            return sizeIndex === 0 ? configured : configured.slice(0, 1);
          })
      : normalizeExtractedAnchorRoles(
        (group as OfferSizeLadderIndexedAnchorInput[]).map(({ fieldIndex: _fieldIndex, ...anchor }) => anchor),
      );
    if (!anchors.length) continue;
    const fieldIndexes = group.map((anchor) => anchor.fieldIndex);
    const sourceText = sourceTextForAnchorGroup({
      card: resolvedCard,
      inputSourceText: input.sourceText,
      sourceMockupName: sourceMockupGroup.map((mockup) => mockup.name).join("\n"),
      fieldIndexes,
      anchors,
    });
    const productSourceText = productStructures
      ? (["product", "backboard", "usage"] as const).map((kind) => indexedDesignFieldValue(
          resolvedCard.customFields || {}, index + 1, kind,
        )).filter(Boolean).join("\n")
      : sourceText;
    const productModel = structure.productType === "ultra_thin"
      ? "acryl_light_box"
      : (productStructures ? null : input.productModel)
      || productModelForQuoteReadyStructure(designStructure, productSourceText);
    const designId = `design_${index + 1}`;
    const sizeLadder = await generateOfferSizeLadder({
      sourcePdf,
      trelloCardId: canonicalTrelloCardId,
      trelloCardUrl: input.trelloCard && String(input.trelloCard).includes("trello.com/c/") ? String(input.trelloCard) : null,
      offerId: input.offerId,
      offerItemId: input.offerItemId,
      designId,
      productModel,
      pricingProfile: structure.productType === "ultra_thin" ? ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE : null,
      sourceText,
      stepCm: structure.productType === "ultra_thin"
        ? ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS[1].longSideCm - ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS[0].longSideCm
        : input.stepCm,
      maxLongSideCm: structure.productType === "ultra_thin"
        ? ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_LONG_SIDE_CM
        : input.maxLongSideCm,
      customerFactor,
      createdBy: input.createdBy,
      persist: input.persist === true && (!mixedBaseItems || designStructure.productType === "neon"),
      anchors,
    });
    designs.push({
      designId,
      designIndex: index + 1,
      sourceMockupName: sourceMockup.name,
      sourceMockupNames: sourceMockupGroup.map((mockup) => mockup.name),
      anchorFieldIndexes: fieldIndexes,
      anchorCount: anchors.length,
      productModel,
      sizeLadder,
    });
  }

  const ladderDesigns = mixedBaseItems
    ? designs.filter((design) => productStructures?.[design.designIndex - 1]?.productType === "neon")
    : designs;
  for (const design of ladderDesigns) {
    for (const warning of design.sizeLadder.warnings) {
      const scoped = `${design.designId}:${warning}`;
      if (!warnings.includes(scoped)) warnings.push(scoped);
    }
    for (const issue of design.sizeLadder.issues) {
      const scoped = `${design.designId}:${issue}`;
      if (!issues.includes(scoped)) issues.push(scoped);
    }
  }

  const status = quoteReadyPreflightStatus({ issues, warnings, designs: ladderDesigns });
  const result: QuoteReadySizeLadderPreflightResult = {
    status,
    skipReason: null,
    trelloCardId: canonicalTrelloCardId,
    trelloCardUrl,
    trelloCardName: trimNullable(resolvedCard.name),
    structureProductType: structure.productType,
    sourceMockupsPerDesign: structure.sourceMockupsPerDesign,
    ...(sourceCounts ? { sourceMockupCountsByDesign: sourceCounts } : {}),
    sourceMockupCount: sourceMockups.length,
    expectedDesignCount,
    anchorCount: indexedInputs.length,
    anchorsPerDesign: expectedDesignCount && indexedInputs.length >= expectedDesignCount
      ? Math.floor(indexedInputs.length / expectedDesignCount)
      : null,
    issues,
    warnings,
    designs,
    offerItemsJson: null,
    trelloComment: "",
    trelloProjection: null,
    commentProjection: null,
  };

  if (designs.length && status !== "blocked") {
    result.offerItemsJson = mixedBaseItems
      ? publicOfferItemsForLegacyMixedPreflight(mixedBaseItems, ladderDesigns)
      : publicOfferItemsForQuoteReadyPreflight(resolvedCard, result);
  }
  result.trelloComment = formatQuoteReadySizeLadderPreflightComment(result);

  return finishQuoteReadySizeLadderPreflight(resolvedCard, input, result);
}

async function finishQuoteReadySizeLadderPreflight(
  card: TrelloCardData,
  input: Omit<QuoteReadySizeLadderPreflightInput, "trelloCard">,
  result: QuoteReadySizeLadderPreflightResult,
) {
  if (result.structureProductType === "ultra_thin" && result.status === "blocked") {
    result.trelloProjection = await retireOwnedUltraThinSizeLadderState({
      card,
      trelloCardIds: [result.trelloCardId],
      projectToTrello: input.projectToTrello !== false,
      persist: input.persist === true,
    });
  }

  if (input.projectToTrello !== false && result.offerItemsJson && result.status !== "blocked") {
    try {
      result.trelloProjection = await projectQuoteReadySizeLadderToTrello(card, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Trello offer_items_json Projektion fehlgeschlagen.";
      result.trelloProjection = {
        written: false,
        fieldName: "offer_items_json",
        optionCount: 0,
        error: message,
      };
      result.warnings = [...result.warnings, "trello_offer_items_json_projection_failed"];
      result.status = result.status === "ready" ? "needs_review" : result.status;
      result.trelloComment = formatQuoteReadySizeLadderPreflightComment(result);
    }
  }

  if (input.commentToTrello === true) {
    const existingComment = (card.actions || []).some((action) => String(action.data?.text || "").includes(QUOTE_READY_SIZE_LADDER_COMMENT_MARKER));
    if (existingComment) {
      result.commentProjection = { written: false, skipped: true };
    } else {
      try {
        const comment = await addTrelloCardComment({ cardId: result.trelloCardId, text: result.trelloComment });
        result.commentProjection = { written: Boolean(comment?.id), id: comment?.id };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Trello Kommentar fehlgeschlagen.";
        result.commentProjection = { written: false, error: message };
        result.warnings = [...result.warnings, "trello_comment_projection_failed"];
        result.status = result.status === "ready" ? "needs_review" : result.status;
        result.trelloComment = formatQuoteReadySizeLadderPreflightComment(result);
      }
    }
  }

  return result;
}

export async function prepareQuoteReadySizeLadderPreflight(input: QuoteReadySizeLadderPreflightInput): Promise<QuoteReadySizeLadderPreflightResult> {
  const trelloCardId = normalizeTrelloCardIdentifier(input.trelloCard);
  if (!trelloCardId) throw new QuoteValidationError("Trello Card ID fehlt.");
  const card = await getTrelloCard(trelloCardId);
  return buildQuoteReadySizeLadderPreflightFromTrelloCard(card, input);
}

export function classifyManualReleaseSizeLadderPreflight(
  preflight: QuoteReadySizeLadderPreflightResult,
): Pick<ManualReleaseSizeLadderResult, "decision" | "reason" | "productModels" | "technicalIssues" | "ignoredReviewWarnings"> {
  const productModels = [...new Set(preflight.designs.map((design) => design.productModel))];
  if (preflight.skipReason) {
    return {
      decision: "skipped",
      reason: preflight.skipReason,
      productModels,
      technicalIssues: [],
      ignoredReviewWarnings: [],
    };
  }
  if (preflight.sourceMockupCountsByDesign) {
    const technicalIssues = preflight.issues.filter((issue) => {
      const match = issue.match(/^design_(\d+):/);
      return !match || preflight.sourceMockupCountsByDesign?.[Number(match[1]) - 1] === 1;
    });
    if (technicalIssues.length) {
      return {
        decision: "blocked",
        reason: "technical_size_ladder_validation_failed",
        productModels,
        technicalIssues,
        ignoredReviewWarnings: preflight.warnings,
      };
    }
  }
  const mixedNeonProjection = Boolean(preflight.sourceMockupCountsByDesign && preflight.offerItemsJson);
  if (!mixedNeonProjection && preflight.structureProductType !== "neon" && preflight.structureProductType !== "ultra_thin") {
    return {
      decision: "skipped",
      reason: "special_product_uses_existing_offer_flow",
      productModels,
      technicalIssues: [],
      ignoredReviewWarnings: preflight.warnings,
    };
  }
  const supportedModels: OfferSizeLadderProductModel[] = preflight.structureProductType === "ultra_thin"
    ? ["acryl_light_box"]
    : ["neonflex", "uv_print", "outdoor"];
  if (!mixedNeonProjection && productModels.some((model) => !supportedModels.includes(model))) {
    if (productModels.includes("unknown")) {
      return {
        decision: "blocked",
        reason: "technical_size_ladder_validation_failed",
        productModels,
        technicalIssues: ["product_model_unknown"],
        ignoredReviewWarnings: preflight.warnings.filter((warning) => warning !== "design_1:product_model_unknown"),
      };
    }
    return {
      decision: "skipped",
      reason: "non_standard_neon_product_uses_existing_offer_flow",
      productModels,
      technicalIssues: [],
      ignoredReviewWarnings: preflight.warnings,
    };
  }

  const technicalIssues = [...preflight.issues];
  if (
    preflight.expectedDesignCount > 1
    && (
      preflight.warnings.includes("anchor_count_not_evenly_divisible_by_design_count")
      || preflight.warnings.includes("size_count_not_evenly_divisible_by_design_count")
    )
  ) {
    technicalIssues.push(
      preflight.structureProductType === "ultra_thin"
        ? "size_count_not_evenly_divisible_by_design_count"
        : "anchor_count_not_evenly_divisible_by_design_count",
    );
  }
  for (const warning of preflight.warnings) {
    if (/larger_but_cheaper_than/i.test(warning)) technicalIssues.push(warning);
  }
  if (!preflight.designs.length && !technicalIssues.length) technicalIssues.push("size_ladder_designs_missing");
  if (!preflight.offerItemsJson && !technicalIssues.length) technicalIssues.push("offer_items_json_missing");

  if (technicalIssues.length) {
    return {
      decision: "blocked",
      reason: "technical_size_ladder_validation_failed",
      productModels,
      technicalIssues: [...new Set(technicalIssues)],
      ignoredReviewWarnings: preflight.warnings.filter((warning) => !technicalIssues.includes(warning)),
    };
  }

  return {
    decision: "ready",
    reason: preflight.status === "needs_review"
      ? "manual_move_approved_review_warnings"
      : "manual_move_approved",
    productModels,
    technicalIssues: [],
    ignoredReviewWarnings: preflight.warnings,
  };
}

export async function ensureManualReleaseSizeLadder(
  input: QuoteReadySizeLadderPreflightInput,
): Promise<ManualReleaseSizeLadderResult> {
  const trelloCardId = normalizeTrelloCardIdentifier(input.trelloCard);
  if (!trelloCardId) throw new QuoteValidationError("Trello Card ID fehlt.");
  const card = await getTrelloCard(trelloCardId);
  const quoteReadySizeLadder = await buildQuoteReadySizeLadderPreflightFromTrelloCard(card, {
    ...input,
    trelloCard: input.trelloCard,
    // Classify first. Unsupported or invalid ladders must not reach Supabase.
    persist: false,
    projectToTrello: false,
    commentToTrello: false,
  });
  const classification = classifyManualReleaseSizeLadderPreflight(quoteReadySizeLadder);
  const canonicalTrelloCardId = quoteReadySizeLadder.trelloCardId;
  let offerItemsProjected = false;
  let optionCount = 0;

  if (
    quoteReadySizeLadder.structureProductType !== "ultra_thin"
    || classification.decision !== "ready"
  ) {
    quoteReadySizeLadder.trelloProjection = await retireOwnedUltraThinSizeLadderState({
      card,
      trelloCardIds: [canonicalTrelloCardId, trelloCardId],
      projectToTrello: input.projectToTrello !== false,
      persist: input.persist !== false,
    });
  }

  if (classification.decision === "ready" && input.persist !== false) {
    for (const design of quoteReadySizeLadder.designs) {
      if (design.sizeLadder.status === "blocked") continue;
      design.sizeLadder.persisted = await persistOfferSizeLadder({
        trelloCardId: canonicalTrelloCardId,
        trelloCardUrl: quoteReadySizeLadder.trelloCardUrl,
        offerId: input.offerId,
        offerItemId: input.offerItemId,
        designId: design.designId,
        productModel: design.productModel,
        pricingProfile: quoteReadySizeLadder.structureProductType === "ultra_thin"
          ? ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE
          : null,
        sourceText: input.sourceText,
        anchors: design.sizeLadder.anchorList,
        stepCm: quoteReadySizeLadder.structureProductType === "ultra_thin"
          ? ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS[1].longSideCm - ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS[0].longSideCm
          : input.stepCm,
        maxLongSideCm: quoteReadySizeLadder.structureProductType === "ultra_thin"
          ? ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_LONG_SIDE_CM
          : input.maxLongSideCm,
        customerFactor: design.sizeLadder.customerFactor,
        createdBy: input.createdBy,
        persist: false,
      }, design.sizeLadder);
    }
  }

  if (classification.decision === "ready" && input.projectToTrello !== false) {
    try {
      const projection = await projectQuoteReadySizeLadderToTrello(card, quoteReadySizeLadder);
      quoteReadySizeLadder.trelloProjection = projection;
      offerItemsProjected = projection.written;
      optionCount = projection.optionCount;
      if (!projection.written) {
        classification.decision = "blocked";
        classification.reason = "trello_offer_items_json_projection_failed";
        classification.technicalIssues = [projection.error || "trello_offer_items_json_projection_failed"];
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Trello offer_items_json Projektion fehlgeschlagen.";
      quoteReadySizeLadder.trelloProjection = {
        written: false,
        fieldName: "offer_items_json",
        optionCount: 0,
        error: message,
      };
      classification.decision = "blocked";
      classification.reason = "trello_offer_items_json_projection_failed";
      classification.technicalIssues = [message];
    }
  } else if (classification.decision === "ready") {
    optionCount = quoteReadySizeLadder.offerItemsJson
      ? validateOfferItemsJsonProjection(quoteReadySizeLadder.offerItemsJson).length
      : 0;
  }

  return {
    ...classification,
    manuallyApproved: true,
    trelloCardId: canonicalTrelloCardId,
    structureProductType: quoteReadySizeLadder.structureProductType,
    offerItemsProjected,
    optionCount,
    quoteReadySizeLadder,
  };
}

export function detectOfferSizeLadderProductModel(text: string): OfferSizeLadderProductModel {
  const normalized = text.toLowerCase();
  if (/full\s*glow|vollflaechig|vollflächig/.test(normalized)) return "full_glow";
  if (/\b3d\b|3[\s-]*d|profilbuchstaben|channel\s*letter|buchstaben/.test(normalized)) return "three_d";
  if (/acryl[\s-]*light[\s-]*box|acrylbox|light[\s-]*box|leuchtkasten/.test(normalized)) return "acryl_light_box";
  if (/uv[\s-]*print|uvdruck|uv[\s-]*druck|print\s+on\s+acrylic/.test(normalized)) return "uv_print";
  if (/outdoor|aussen|außen|wasserdicht|wetterfest|ip65|ip67/.test(normalized)) return "outdoor";
  if (/non\s*-?\s*lit|ohne\s+neon|kein\s+neon/.test(normalized)) return "unsupported";
  if (/neon\s*flex|neonflex|led\s*flex|led\s+logo|wandschild|led[\s-]*neon/.test(normalized)) return "neonflex";
  return "unknown";
}

function normalizeAnchor(input: OfferSizeLadderAnchorInput, decimals = 1): OfferSizeLadderAnchor {
  const widthCm = roundDimension(requiredPositiveNumber(`${input.role} Breite`, input.widthCm), decimals);
  const heightCm = roundDimension(requiredPositiveNumber(`${input.role} Hoehe`, input.heightCm), decimals);
  const productionPrice = round2(nonNegativeNumber(`${input.role} Production`, input.productionPrice));
  const shippingPrice = round2(nonNegativeNumber(`${input.role} Shipping`, input.shippingPrice));
  if (productionPrice + shippingPrice <= 0) {
    throw new QuoteValidationError(`${input.role} Supplier Total muss groesser 0 sein.`);
  }
  return {
    role: input.role,
    widthCm,
    heightCm,
    longSideCm: roundDimension(Math.max(widthCm, heightCm), decimals),
    areaCm2: round2(widthCm * heightCm),
    productionPrice,
    shippingPrice,
    supplierTotal: round2(productionPrice + shippingPrice),
    currency: trimNullable(input.currency) || "USD",
    source: input.source || "manual",
    confidence: input.confidence === null || input.confidence === undefined ? null : roundConfidence(Number(input.confidence)),
    rawText: trimNullable(input.rawText),
  };
}

function normalizeAnchorList(inputs: OfferSizeLadderAnchorInput[], decimals = 1) {
  const normalized = inputs.map(input => normalizeAnchor(input, decimals)).sort((left, right) => {
    if (Math.abs(left.longSideCm - right.longSideCm) > 0.001) return left.longSideCm - right.longSideCm;
    return left.areaCm2 - right.areaCm2;
  });
  if (normalized.length < 1) {
    throw new QuoteValidationError("Mindestens ein Supplier-Anker ist fuer eine Groessenleiter erforderlich.");
  }
  const deduplicated = normalized.filter((anchor, index) => !normalized.slice(0, index).some((previous) => (
    sameAnchorGeometry(previous, anchor)
    && Math.abs(previous.productionPrice - anchor.productionPrice) < 0.01
    && Math.abs(previous.shippingPrice - anchor.shippingPrice) < 0.01
    && previous.currency === anchor.currency
  )));
  return deduplicated.map((anchor, index) => {
    const role = sortedAnchorRole(anchor, index);
    return { ...anchor, role };
  });
}

function sameAnchorGeometry(left: OfferSizeLadderAnchor, right: OfferSizeLadderAnchor) {
  const leftDimensions = [left.widthCm, left.heightCm].sort((a, b) => a - b);
  const rightDimensions = [right.widthCm, right.heightCm].sort((a, b) => a - b);
  return Math.abs(leftDimensions[0]! - rightDimensions[0]!) < 0.1
    && Math.abs(leftDimensions[1]! - rightDimensions[1]!) < 0.1;
}

function anchorsByRole(anchorList: OfferSizeLadderAnchor[]) {
  const minimum = anchorList[0];
  const requested = anchorList[1] || anchorList[0];
  const max = anchorList[anchorList.length - 1];
  if (!minimum || !requested || !max) {
    throw new QuoteValidationError("Mindestens ein Supplier-Anker ist fuer eine Groessenleiter erforderlich.");
  }
  return {
    minimum: { ...minimum, role: "minimum" as const },
    requested: { ...requested, role: "requested" as const },
    max_250: { ...max, role: "max_250" as const },
  };
}

function interpolateByArea(
  targetArea: number,
  lowerArea: number,
  lowerValue: number,
  upperArea: number,
  upperValue: number,
  mode: "log" | "linear",
  clamp = true,
) {
  if (Math.abs(upperArea - lowerArea) < 0.001) return round2(lowerValue);
  const bounded = clamp ? Math.max(Math.min(targetArea, upperArea), lowerArea) : targetArea;
  const t = (bounded - lowerArea) / (upperArea - lowerArea);
  if (mode === "log" && lowerValue > 0 && upperValue > 0 && lowerArea > 0 && upperArea > 0) {
    const logT = (Math.log(bounded) - Math.log(lowerArea)) / (Math.log(upperArea) - Math.log(lowerArea));
    return round2(Math.exp(Math.log(lowerValue) + logT * (Math.log(upperValue) - Math.log(lowerValue))));
  }
  return round2(lowerValue + t * (upperValue - lowerValue));
}

function estimateSingleAnchorPrice(targetArea: number, anchor: OfferSizeLadderAnchor, field: "productionPrice" | "shippingPrice") {
  if (Math.abs(anchor.areaCm2 - targetArea) < 1) return anchor[field];
  const areaRatio = Math.max(targetArea / anchor.areaCm2, 0.001);
  const exponent = field === "productionPrice" ? 0.82 : 0.78;
  return round2(anchor[field] * Math.pow(areaRatio, exponent));
}

function interpolatePrice(targetArea: number, sortedAnchors: OfferSizeLadderAnchor[], field: "productionPrice" | "shippingPrice") {
  const exact = sortedAnchors.find((anchor) => Math.abs(anchor.areaCm2 - targetArea) < 1);
  if (exact) return exact[field];
  if (sortedAnchors.length === 1) return estimateSingleAnchorPrice(targetArea, sortedAnchors[0]!, field);

  for (let index = 0; index < sortedAnchors.length - 1; index += 1) {
    const lower = sortedAnchors[index];
    const upper = sortedAnchors[index + 1];
    if (targetArea >= lower.areaCm2 && targetArea <= upper.areaCm2) {
      return interpolateByArea(
        targetArea,
        lower.areaCm2,
        lower[field],
        upper.areaCm2,
        upper[field],
        field === "productionPrice" ? "log" : "linear",
      );
    }
  }

  const lower = sortedAnchors[sortedAnchors.length - 2];
  const upper = sortedAnchors[sortedAnchors.length - 1];
  return interpolateByArea(
    targetArea,
    lower.areaCm2,
    lower[field],
    upper.areaCm2,
    upper[field],
    field === "productionPrice" ? "log" : "linear",
    false,
  );
}

function addAnchorConsistencyIssue(params: {
  issues: string[];
  warnings: string[];
  lower: OfferSizeLadderAnchor;
  upper: OfferSizeLadderAnchor;
}) {
  if (sameAnchorGeometry(params.lower, params.upper)) {
    const pricesDiffer = Math.abs(params.lower.productionPrice - params.upper.productionPrice) >= 0.01
      || Math.abs(params.lower.shippingPrice - params.upper.shippingPrice) >= 0.01
      || params.lower.currency !== params.upper.currency;
    if (pricesDiffer && !params.issues.includes(OFFER_SIZE_LADDER_SAME_SIZE_VARIANT_ISSUE)) {
      params.issues.push(OFFER_SIZE_LADDER_SAME_SIZE_VARIANT_ISSUE);
    }
    return;
  }
  const areaRatio = params.upper.areaCm2 / params.lower.areaCm2;
  const totalRatio = params.upper.supplierTotal / params.lower.supplierTotal;
  if (areaRatio > 1.03 && totalRatio < 0.98) {
    const problem = `${params.upper.role}_larger_but_cheaper_than_${params.lower.role}`;
    if (Math.abs(params.upper.longSideCm - NOMINAL_MAX_ANCHOR_LONG_SIDE_CM) <= NOMINAL_MAX_ANCHOR_TOLERANCE_CM) {
      params.issues.push(problem);
    } else {
      params.warnings.push(problem);
    }
  }
  if (areaRatio >= 1.75 && totalRatio < 1.18) {
    params.issues.push(`${params.upper.role}_area_increase_price_increase_too_low`);
  } else if (areaRatio >= 1.35 && totalRatio < 1.08) {
    params.warnings.push(`${params.upper.role}_area_increase_price_increase_low`);
  }
  if (params.upper.shippingPrice + 20 < params.lower.shippingPrice && areaRatio > 1.1) {
    params.warnings.push(`${params.upper.role}_shipping_drops_despite_larger_size`);
  }
}

function ladderLongSides(minLongSide: number, maxLongSide: number, stepCm: number, anchorLongSides: number[], decimals = 1) {
  const values = new Set<number>(anchorLongSides.map(value => roundDimension(value, decimals)));
  const firstStep = Math.ceil(minLongSide / stepCm) * stepCm;
  for (let value = firstStep; value <= maxLongSide + 0.001; value += stepCm) {
    if (value >= minLongSide - 0.001) values.add(roundDimension(value));
  }
  return Array.from(values).sort((a, b) => a - b);
}

function optionDimensionsForLongSide(anchor: OfferSizeLadderAnchor, longSideCm: number, decimals = 1) {
  const scale = longSideCm / anchor.longSideCm;
  return {
    widthCm: roundDimension(anchor.widthCm * scale, decimals),
    heightCm: roundDimension(anchor.heightCm * scale, decimals),
  };
}

function stableSetKey(input: { trelloCardId: string; offerId?: string | null; offerItemId?: string | null; anchors: OfferSizeLadderAnchor[] }) {
  const hash = createHash("sha256")
    .update(JSON.stringify({
      trelloCardId: input.trelloCardId,
      offerId: input.offerId || null,
      offerItemId: input.offerItemId || null,
      anchors: input.anchors.map((anchor) => [
        anchor.role,
        anchor.widthCm,
        anchor.heightCm,
        anchor.productionPrice,
        anchor.shippingPrice,
      ]),
      modelVersion: OFFER_SIZE_LADDER_MODEL_VERSION,
    }))
    .digest("hex")
    .slice(0, 20);
  return `offer-size-ladder:${input.trelloCardId}:${hash}`;
}

async function persistOfferSizeLadder(input: OfferSizeLadderGenerateInput, result: OfferSizeLadderResult) {
  if (result.options.some(hasOutOfRangeStoredPrice)) {
    throw new QuoteValidationError(
      "Groessenleiter enthaelt einen unplausiblen berechneten Preis und wurde nicht gespeichert.",
      [OFFER_SIZE_LADDER_STORAGE_RANGE_ISSUE],
      422,
    );
  }

  const existingRows = await supabaseRequest<OfferSizeLadderAnchorSetRow[]>("offer_size_quote_anchor_sets", undefined, {
    select: "id",
    set_key: `eq.${result.setKey}`,
    limit: 1,
  });
  const existing = existingRows[0] || null;
  const payload = {
    set_key: result.setKey,
    trello_card_id: result.trelloCardId,
    trello_card_url: result.trelloCardUrl,
    offer_id: result.offerId,
    offer_item_id: result.offerItemId,
    design_id: result.designId,
    product_model: result.productModel,
    pricing_basis: result.pricingBasis,
    customer_factor: result.customerFactor,
    min_long_side_cm: result.anchors.minimum.longSideCm,
    requested_long_side_cm: result.anchors.requested.longSideCm,
    max_long_side_cm: result.anchors.max_250.longSideCm,
    step_cm: input.stepCm || 10,
    status: result.status,
    confidence: result.confidence,
    issues: result.issues,
    warnings: result.warnings,
    source_text: trimNullable(input.sourceText),
    metadata: {
      model_key: OFFER_SIZE_LADDER_MODEL_KEY,
      model_version: OFFER_SIZE_LADDER_MODEL_VERSION,
      pricing_profile: input.pricingProfile || null,
      option_count: result.options.length,
      supplier_anchor_count: result.anchorList.length,
      supplier_anchor_roles: result.anchorList.map((anchor) => anchor.role),
      ...(result.sourcePdf ? { source_pdf: result.sourcePdf } : {}),
    },
    created_by: trimNullable(input.createdBy),
    updated_at: new Date().toISOString(),
  };

  const rows = await supabaseRequest<OfferSizeLadderAnchorSetRow[]>(
    "offer_size_quote_anchor_sets",
    {
      method: existing ? "PATCH" : "POST",
      body: JSON.stringify(payload),
      headers: { Prefer: "return=representation" },
    },
    existing ? { id: `eq.${existing.id}` } : undefined,
  );
  const anchorSetId = rows[0]?.id || existing?.id;
  if (!anchorSetId) throw new QuoteValidationError("Size-Ladder Anchor Set konnte nicht gespeichert werden.");

  await supabaseRequest("offer_size_options", {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  }, { anchor_set_id: `eq.${anchorSetId}` });
  await supabaseRequest("offer_size_quote_anchors", {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  }, { anchor_set_id: `eq.${anchorSetId}` });

  for (const anchor of result.anchorList) {
    await supabaseRequest("offer_size_quote_anchors", {
      method: "POST",
      body: JSON.stringify({
        anchor_set_id: anchorSetId,
        role: anchor.role,
        width_cm: anchor.widthCm,
        height_cm: anchor.heightCm,
        production_price: anchor.productionPrice,
        shipping_price: anchor.shippingPrice,
        currency: anchor.currency,
        source: anchor.source,
        confidence: anchor.confidence,
        raw_text: anchor.rawText,
      }),
      headers: { Prefer: "return=minimal" },
    });
  }

  await supabaseRequest("offer_size_options", {
    method: "POST",
    body: JSON.stringify(result.options.map((option) => ({
      anchor_set_id: anchorSetId,
      offer_id: result.offerId,
      offer_item_id: result.offerItemId,
      size_label: option.sizeLabel,
      width_cm: option.widthCm,
      height_cm: option.heightCm,
      long_side_cm: option.longSideCm,
      area_cm2: option.areaCm2,
      production_price_estimated: option.productionPriceEstimated,
      shipping_price_estimated: option.shippingPriceEstimated,
      supplier_total_estimated: option.supplierTotalEstimated,
      customer_factor: option.customerFactor,
      customer_unit_price_net: option.customerUnitPriceNet,
      currency: option.currency,
      customer_currency: option.customerCurrency,
      model_key: option.modelKey,
      model_version: option.modelVersion,
      confidence: option.confidence,
      review_status: option.reviewStatus,
      review_reason: option.reviewReason,
      issues: option.issues,
      is_default: option.isDefault,
      sort_order: option.sortOrder,
      metadata: option.metadata,
    }))),
    headers: { Prefer: "return=minimal" },
  });

  return { anchorSetId, optionCount: result.options.length };
}

function optionFromRow(row: OfferSizeLadderOptionRow): OfferSizeLadderOption {
  return {
    sizeLabel: row.size_label,
    widthCm: numberFromRow(row.width_cm),
    heightCm: numberFromRow(row.height_cm),
    longSideCm: numberFromRow(row.long_side_cm),
    areaCm2: numberFromRow(row.area_cm2),
    productionPriceEstimated: numberFromRow(row.production_price_estimated),
    shippingPriceEstimated: numberFromRow(row.shipping_price_estimated),
    supplierTotalEstimated: numberFromRow(row.supplier_total_estimated),
    customerFactor: numberFromRow(row.customer_factor, OFFER_SIZE_LADDER_CUSTOMER_FACTOR),
    customerUnitPriceNet: numberFromRow(row.customer_unit_price_net),
    currency: row.currency || "USD",
    customerCurrency: "EUR",
    modelKey: row.model_key || OFFER_SIZE_LADDER_MODEL_KEY,
    modelVersion: row.model_version || OFFER_SIZE_LADDER_MODEL_VERSION,
    confidence: numberFromRow(row.confidence),
    reviewStatus: row.review_status,
    reviewReason: row.review_reason,
    issues: stringArrayFromRow(row.issues),
    isDefault: row.is_default,
    sortOrder: Number(row.sort_order || 0),
    metadata: row.metadata || {},
  };
}

export async function listOfferSizeLadderDrafts(input: OfferSizeLadderDraftLookupInput): Promise<OfferSizeLadderDraft[]> {
  const trelloCardId = input.trelloCardId ? normalizeTrelloCardIdentifier(input.trelloCardId) : null;
  const offerId = trimNullable(input.offerId);
  const offerItemId = trimNullable(input.offerItemId);
  const limit = Math.min(Math.max(Number(input.limit || 5) || 5, 1), 20);

  if (!trelloCardId && !offerId) {
    throw new QuoteValidationError("Offer ID oder Trello Card ID fehlt.");
  }

  const query: Record<string, string | number | boolean | null> = {
    select: "id,set_key,trello_card_id,trello_card_url,offer_id,offer_item_id,design_id,product_model,pricing_basis,customer_factor,status,confidence,issues,warnings,metadata,created_by,created_at,updated_at",
    order: "updated_at.desc",
    limit,
    status: "neq.superseded",
  };
  if (trelloCardId) query.trello_card_id = `eq.${trelloCardId}`;
  if (offerId) query.offer_id = `eq.${offerId}`;
  if (offerItemId) query.offer_item_id = `eq.${offerItemId}`;

  const sets = await supabaseRequest<OfferSizeLadderAnchorSetRow[]>("offer_size_quote_anchor_sets", undefined, query);
  if (!sets.length) return [];

  const setIds = sets.map((set) => set.id).filter(Boolean);
  const optionRows = await supabaseRequest<OfferSizeLadderOptionRow[]>("offer_size_options", undefined, {
    select: "id,anchor_set_id,offer_id,offer_item_id,size_label,width_cm,height_cm,long_side_cm,area_cm2,production_price_estimated,shipping_price_estimated,supplier_total_estimated,customer_factor,customer_unit_price_net,currency,customer_currency,model_key,model_version,confidence,review_status,review_reason,issues,is_default,sort_order,metadata",
    anchor_set_id: `in.(${setIds.join(",")})`,
    order: "sort_order.asc",
  });

  const optionsBySet = new Map<string, OfferSizeLadderOption[]>();
  for (const row of optionRows) {
    const current = optionsBySet.get(row.anchor_set_id) || [];
    current.push(optionFromRow(row));
    optionsBySet.set(row.anchor_set_id, current);
  }

  return sets.map((set) => {
    const options = optionsBySet.get(set.id) || [];
    return {
      anchorSetId: set.id,
      setKey: String(set.set_key || ""),
      trelloCardId: String(set.trello_card_id || ""),
      trelloCardUrl: set.trello_card_url || null,
      offerId: set.offer_id || null,
      offerItemId: set.offer_item_id || null,
      designId: set.design_id || null,
      productModel: set.product_model || "unknown",
      pricingBasis: set.pricing_basis === "legacy_supplier_2_3" || set.pricing_basis === "manual"
        ? set.pricing_basis
        : "new_supplier_direct_2_6",
      customerFactor: numberFromRow(set.customer_factor, OFFER_SIZE_LADDER_CUSTOMER_FACTOR),
      status: set.status || "draft",
      confidence: numberFromRow(set.confidence),
      issues: stringArrayFromRow(set.issues),
      warnings: stringArrayFromRow(set.warnings),
      options,
      createdBy: set.created_by || null,
      createdAt: set.created_at || null,
      updatedAt: set.updated_at || null,
    };
  });
}

export async function generateOfferSizeLadder(input: OfferSizeLadderGenerateInput): Promise<OfferSizeLadderResult> {
  const trelloCardId = normalizeTrelloCardIdentifier(input.trelloCardId);
  if (!trelloCardId) throw new QuoteValidationError("Trello Card ID fehlt.");

  const isConfiguredUltraThin = input.pricingProfile === ULTRA_THIN_ACRYLIC_LIGHTBOX_STANDARD_PROFILE;
  const decimals = input.sourcePdf && !isConfiguredUltraThin ? 2 : 1;
  const allAnchors = normalizeAnchorList(input.anchors, decimals);
  const anchors = anchorsByRole(allAnchors);
  const sortedByArea = [...allAnchors].sort((a, b) => a.areaCm2 - b.areaCm2);
  const sourceText = [input.sourceText, ...allAnchors.map((anchor) => anchor.rawText)].filter(Boolean).join("\n");
  const productModel = input.productModel || detectOfferSizeLadderProductModel(sourceText);
  const stepCm = requiredPositiveNumber(
    "Schrittweite",
    isConfiguredUltraThin
      ? ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS[1].longSideCm - ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS[0].longSideCm
      : input.stepCm || 10,
  );
  const maxLongSideCm = requiredPositiveNumber(
    "Maximale Laengsseite",
    isConfiguredUltraThin ? ULTRA_THIN_ACRYLIC_LIGHTBOX_MAX_LONG_SIDE_CM : input.maxLongSideCm || 250,
  );
  const customerFactor = requiredPositiveNumber("Customer Faktor", input.customerFactor || OFFER_SIZE_LADDER_CUSTOMER_FACTOR);
  const issues: string[] = [];
  const warnings: string[] = [];

  if (Math.abs(customerFactor - OFFER_SIZE_LADDER_CUSTOMER_FACTOR) > 0.001) {
    warnings.push("customer_factor_differs_from_current_2_3_policy");
  }
  if (allAnchors.length === 1 && !isConfiguredUltraThin) {
    warnings.push("single_supplier_anchor_pricing_curve_low_confidence");
  }
  if (anchors.max_250.longSideCm < maxLongSideCm - 15) {
    warnings.push("largest_supplier_anchor_below_250cm_extrapolated");
  } else if (anchors.max_250.longSideCm > maxLongSideCm + 15) {
    warnings.push("largest_supplier_anchor_above_250cm");
  }
  if (new Set(allAnchors.map((anchor) => anchor.currency)).size > 1) warnings.push("anchor_currencies_differ");
  if (productModel === "uv_print" || productModel === "outdoor") warnings.push(`${productModel}_requires_manual_review`);
  if (isConfiguredUltraThin && productModel !== "acryl_light_box") {
    issues.push("ultra_thin_pricing_profile_product_model_mismatch");
  }
  if (["three_d", "full_glow", "unsupported"].includes(productModel) || (productModel === "acryl_light_box" && !isConfiguredUltraThin)) {
    issues.push(`${productModel}_not_supported_for_neonflex_ladder`);
  }
  if (productModel === "unknown") warnings.push("product_model_unknown");

  for (let index = 0; index < allAnchors.length - 1; index += 1) {
    addAnchorConsistencyIssue({ issues, warnings, lower: allAnchors[index]!, upper: allAnchors[index + 1]! });
  }

  const baseConfidence = (() => {
    let score = isConfiguredUltraThin ? 0.82 : productModel === "neonflex" ? 0.88 : productModel === "unknown" ? 0.62 : 0.52;
    const anchorConfidenceValues = allAnchors.map((anchor) => anchor.confidence).filter((value): value is number => Number.isFinite(value));
    if (anchorConfidenceValues.length) {
      score = Math.min(score, anchorConfidenceValues.reduce((sum, value) => sum + value, 0) / anchorConfidenceValues.length);
    }
    if (allAnchors.length === 1 && !isConfiguredUltraThin) score -= 0.22;
    score -= warnings.length * 0.05;
    score -= issues.length * 0.2;
    return roundConfidence(score);
  })();
  const largestSupplierAnchorLongSide = anchors.max_250.longSideCm;
  const longSides = ladderLongSides(anchors.minimum.longSideCm, maxLongSideCm, stepCm, allAnchors.map((anchor) => anchor.longSideCm), decimals);
  let options = longSides.map<OfferSizeLadderOption>((longSideCm, index) => {
    // Nearby entered sizes must not replace an exact configured price (149.9/150).
    const exactTolerance = isConfiguredUltraThin ? 0.001 : 0.5;
    const exactAnchor = allAnchors.find((anchor) => Math.abs(anchor.longSideCm - longSideCm) < exactTolerance);
    const configuredTier = isConfiguredUltraThin
      ? ULTRA_THIN_ACRYLIC_LIGHTBOX_PRICE_TIERS.find((tier) => Math.abs(tier.longSideCm - longSideCm) < 0.001) || null
      : null;
    const dimensions = exactAnchor || optionDimensionsForLongSide(anchors.minimum, longSideCm, decimals);
    const widthCm = roundDimension(dimensions.widthCm, decimals);
    const heightCm = roundDimension(dimensions.heightCm, decimals);
    const areaCm2 = round2(widthCm * heightCm);
    const production = exactAnchor?.productionPrice ?? interpolatePrice(areaCm2, sortedByArea, "productionPrice");
    const shipping = exactAnchor?.shippingPrice ?? interpolatePrice(areaCm2, sortedByArea, "shippingPrice");
    const supplierTotal = round2(production + shipping);
    const optionIssues = [...issues];
    const optionWarnings = [...warnings];
    if (longSideCm > 200) optionWarnings.push("long_side_over_200cm_requires_review");
    if (longSideCm > largestSupplierAnchorLongSide + 0.5) optionWarnings.push("extrapolated_beyond_largest_supplier_anchor");
    if (allAnchors.length === 1 && !exactAnchor && !isConfiguredUltraThin) optionWarnings.push("single_anchor_estimated_size");
    const reviewStatus: OfferSizeLadderReviewStatus = optionIssues.length
      ? "blocked"
      : optionWarnings.length
        ? "needs_review"
        : "auto_ok";
    const confidence = roundConfidence(baseConfidence - (longSideCm > 200 ? 0.12 : 0));
    return {
      sizeLabel: defaultSizeLabel(widthCm, heightCm),
      widthCm,
      heightCm,
      longSideCm,
      areaCm2,
      productionPriceEstimated: production,
      shippingPriceEstimated: shipping,
      supplierTotalEstimated: supplierTotal,
      customerFactor,
      customerUnitPriceNet: roundDownToFive(supplierTotal * customerFactor),
      currency: exactAnchor?.currency || anchors.minimum.currency,
      customerCurrency: "EUR",
      modelKey: OFFER_SIZE_LADDER_MODEL_KEY,
      modelVersion: OFFER_SIZE_LADDER_MODEL_VERSION,
      confidence,
      reviewStatus,
      reviewReason: optionIssues[0] || optionWarnings[0] || null,
      issues: optionIssues.length ? optionIssues : optionWarnings,
      isDefault: Math.abs(longSideCm - anchors.minimum.longSideCm) < exactTolerance,
      sortOrder: index,
      metadata: {
        exact_anchor_role: exactAnchor?.role || null,
        ...(input.sourcePdf ? { source_pdf: input.sourcePdf } : {}),
        supplier_anchor_count: allAnchors.length,
        single_anchor_estimate: allAnchors.length === 1 && !exactAnchor && !isConfiguredUltraThin,
        extrapolated_beyond_largest_anchor: longSideCm > largestSupplierAnchorLongSide + 0.5,
        pricing_basis: "new_supplier_direct_2_6",
        pricing_profile: input.pricingProfile || null,
        configured_supplier_total_usd: configuredTier?.totalSupplierCostUsd ?? null,
        configured_supplier_cost_corridor_usd: configuredTier
          ? [configuredTier.corridorMinUsd, configuredTier.corridorMaxUsd]
          : null,
        configured_evidence: configuredTier?.evidence ?? null,
        ...(isConfiguredUltraThin ? { configured_guidance_only: longSideCm > 100 } : {}),
        supplier_total_includes_supplier_shipping: isConfiguredUltraThin,
      },
    };
  });

  if (options.some(hasOutOfRangeStoredPrice)) {
    if (!issues.includes(OFFER_SIZE_LADDER_STORAGE_RANGE_ISSUE)) {
      issues.push(OFFER_SIZE_LADDER_STORAGE_RANGE_ISSUE);
    }
    options = options.map((option) => ({
      ...option,
      confidence: Math.min(option.confidence, 0.1),
      reviewStatus: "blocked",
      reviewReason: OFFER_SIZE_LADDER_STORAGE_RANGE_ISSUE,
      issues: [...new Set([...option.issues, OFFER_SIZE_LADDER_STORAGE_RANGE_ISSUE])],
    }));
  }

  const setStatus: OfferSizeLadderSetStatus = issues.length ? "blocked" : warnings.length ? "needs_review" : "draft";

  const result: OfferSizeLadderResult = {
    ...(input.sourcePdf ? { sourcePdf: input.sourcePdf } : {}),
    setKey: stableSetKey({ trelloCardId, offerId: input.offerId, offerItemId: input.offerItemId, anchors: allAnchors }),
    trelloCardId,
    trelloCardUrl: trimNullable(input.trelloCardUrl),
    offerId: trimNullable(input.offerId),
    offerItemId: trimNullable(input.offerItemId),
    designId: trimNullable(input.designId),
    productModel,
    pricingBasis: "new_supplier_direct_2_6",
    customerFactor,
    status: setStatus,
    confidence: baseConfidence,
    issues,
    warnings,
    anchors,
    anchorList: allAnchors,
    options,
    persisted: null,
  };

  if (input.persist) {
    result.persisted = await persistOfferSizeLadder(input, result);
  }

  return result;
}

export async function generateOfferSizeLadderFromTrello(input: OfferSizeLadderTrelloGenerateInput): Promise<OfferSizeLadderResult> {
  const trelloCardId = normalizeTrelloCardIdentifier(input.trelloCard);
  if (!trelloCardId) throw new QuoteValidationError("Trello Card ID fehlt.");

  const card = await getTrelloCard(trelloCardId);
  const canonicalTrelloCardId = card.id || trelloCardId;
  const extraction = extractOfferSizeLadderAnchorsFromTrelloFields(card.customFields || {});
  const customerFactor = getFactorOverride(card.customFields || {}) ?? input.customerFactor;
  if (extraction.anchors.length < 1) {
    throw new QuoteValidationError(
      "Mindestens ein Trello-Anker konnte nicht vollständig gelesen werden.",
      extraction.warnings,
      422,
    );
  }

  const sourceText = [
    card.name,
    card.desc,
    input.sourceText,
    extraction.sourceText,
    extraction.warnings.length ? `Warnings: ${extraction.warnings.join(", ")}` : null,
  ].filter(Boolean).join("\n");

  const generateInput = {
    ...input,
    persist: false,
    trelloCardId: canonicalTrelloCardId,
    trelloCardUrl: String(input.trelloCard || "").includes("trello.com/c/")
      ? String(input.trelloCard)
      : `https://trello.com/c/${trelloCardId}`,
    productModel: input.productModel || detectOfferSizeLadderProductModel(sourceText),
    sourceText,
    customerFactor,
    anchors: extraction.anchors,
  };
  const generated = await generateOfferSizeLadder(generateInput);
  const result = applyOfferSizeLadderOptionOverrides(generated, input.optionOverrides);

  if (input.persist) {
    result.persisted = await persistOfferSizeLadder(generateInput, result);
    try {
      result.persisted.trelloProjection = await projectOfferSizeLadderToTrello(card, result);
      if (!result.persisted.trelloProjection.written && !result.warnings.includes(result.persisted.trelloProjection.error || "")) {
        result.warnings = [...result.warnings, result.persisted.trelloProjection.error || "trello_offer_items_json_projection_skipped"];
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Trello offer_items_json Projektion fehlgeschlagen.";
      result.persisted.trelloProjection = {
        written: false,
        fieldName: "offer_items_json",
        optionCount: result.options.filter((option) => option.reviewStatus !== "blocked").length,
        error: message,
      };
      result.warnings = [...result.warnings, "trello_offer_items_json_projection_failed"];
    }
  }

  return result;
}

async function resolveOfferForSizeLadder(input: OfferSizeLadderOfferApplyInput, sizeLadder: OfferSizeLadderResult) {
  const offerId = trimNullable(input.offerId);
  if (offerId) {
    return {
      offer: await getOfferById(offerId),
      offerId,
      trelloCardId: sizeLadder.trelloCardId,
    };
  }

  const lookupIds = Array.from(new Set([
    sizeLadder.trelloCardId,
    normalizeTrelloCardIdentifier(input.trelloCard),
    normalizeTrelloCardIdentifier(input.trelloCardId),
    normalizeTrelloCardIdentifier(input.trelloCardUrl),
  ].filter((value): value is string => Boolean(value))));

  for (const trelloCardId of lookupIds) {
    try {
      return {
        offer: await getOfferByTrelloCardId(trelloCardId),
        offerId: null,
        trelloCardId,
      };
    } catch (error) {
      if (!(error instanceof OpsOfferApiError) || error.status !== 404) throw error;
    }
  }

  for (const lookupId of lookupIds) {
    const card = await getTrelloCard(lookupId).catch(() => null);
    if (!card?.id || lookupIds.includes(card.id)) continue;
    try {
      return {
        offer: await getOfferByTrelloCardId(card.id),
        offerId: null,
        trelloCardId: card.id,
      };
    } catch (fallbackError) {
      if (!(fallbackError instanceof OpsOfferApiError) || fallbackError.status !== 404) throw fallbackError;
    }
  }

  throw new QuoteValidationError(
    "Kein Angebot zu dieser Trello-Karte gefunden. Falls das Angebot schon existiert, bitte Trello neu laden oder die interne Offer-ID eintragen.",
    [],
    404,
  );
}

export function buildOfferSizeLadderOfferPatch(input: {
  offer: OpsOfferSnapshot;
  sizeLadder: OfferSizeLadderResult;
  offerItemId?: string | null;
  operatorName?: string | null;
  revisionReason?: string | null;
}) {
  const { offer, sizeLadder } = input;
  if (sizeLadder.status === "blocked") {
    throw new QuoteValidationError(
      "Diese Größenleiter ist blockiert und darf nicht ins Angebot übernommen werden.",
      sizeLadder.issues,
      409,
    );
  }
  if (!offer.lock.editable || offer.lock.lockLevel === "hard") {
    throw new QuoteValidationError(offer.lock.lockReason || "Dieses Angebot ist gesperrt und kann nicht aktualisiert werden.", [], 409);
  }

  const targetItem = resolveOfferTargetItem(offer, input.offerItemId || sizeLadder.offerItemId);
  const candidateOptions = sizeLadder.options.filter((option) => option.reviewStatus !== "blocked");
  if (!candidateOptions.length) throw new QuoteValidationError("Keine freigegebenen Größenoptionen vorhanden.", [], 409);
  if (candidateOptions.length > OFFER_SIZE_LADDER_MAX_OPTIONS) {
    throw new QuoteValidationError(
      `Zu viele Größenoptionen für ein Angebot. Erlaubt sind maximal ${OFFER_SIZE_LADDER_MAX_OPTIONS}.`,
      [],
      409,
    );
  }

  const defaultOption = candidateOptions.find((option) => option.isDefault) || candidateOptions[0]!;
  const existingVariants = sameDesignSizeVariantItems(offer, targetItem);
  const existingBySize = new Map(
    existingVariants
      .map((item) => [sizeLabelFromOfferItem(item), item] as const)
      .filter((entry): entry is [string, OpsOfferItem] => Boolean(entry[0])),
  );
  const usedExistingIds = new Set<string>();
  const newItemPrefix = `new-item-size-ladder-${sizeLadder.trelloCardId}-${createHash("sha1").update(sizeLadder.setKey).digest("hex").slice(0, 8)}`;
  const targetTitle = sanitizeSizeLadderOfferTitle(targetItem.title);
  const targetDescription = sanitizeSizeLadderOfferDescription(targetItem.description);

  const desiredVariants = candidateOptions.map((option, index) => {
    const sizeLabel = option.sizeLabel || `${formatCmValue(option.widthCm)} x ${formatCmValue(option.heightCm)}cm`;
    const existingByExactSize = existingBySize.get(sizeLabel) || null;
    const fallbackExisting = existingVariants.find((item) => !usedExistingIds.has(item.id)) || null;
    const baseItem = existingByExactSize || fallbackExisting || targetItem;
    if (existingByExactSize || fallbackExisting) usedExistingIds.add(baseItem.id);
    const itemId = existingByExactSize || fallbackExisting ? baseItem.id : `${newItemPrefix}-${index}`;
    return {
      ...offerItemPatch(baseItem),
      id: itemId,
      section: targetItem.section || baseItem.section || "LED-Leuchtschild",
      title: targetTitle,
      description: upsertSizeLine(targetDescription, sizeLabel),
      quantity: 1,
      unitPriceNet: option.customerUnitPriceNet,
      listPriceNet: null,
      discountLabel: null,
      selectable: true,
      selectedByDefault: option.sizeLabel === defaultOption.sizeLabel,
      quantityEditable: true,
      minQuantity: 1,
      maxQuantity: targetItem.maxQuantity,
    };
  });

  const existingVariantIds = new Set(existingVariants.map((item) => item.id));
  const targetIndex = offer.items.findIndex((item) => item.id === targetItem.id);
  const before = offer.items.slice(0, Math.max(targetIndex, 0)).filter((item) => !existingVariantIds.has(item.id));
  const after = offer.items.slice(Math.max(targetIndex, 0) + 1).filter((item) => !existingVariantIds.has(item.id));
  const nextItems = [...before, ...desiredVariants, ...after].map((item, index) => ({
    ...item,
    sortOrder: index,
  }));
  if (nextItems.length > OFFER_SIZE_LADDER_MAX_OFFER_ITEMS) {
    throw new QuoteValidationError(
      `Das Angebot hat nach der Größenleiter ${nextItems.length} Positionen, erlaubt sind maximal ${OFFER_SIZE_LADDER_MAX_OFFER_ITEMS}.`,
      [
        `${candidateOptions.length} Größenoptionen`,
        `${before.length + after.length} andere Angebotspositionen bleiben erhalten`,
        `${existingVariants.length} alte Größenvarianten werden ersetzt`,
      ],
      409,
    );
  }

  const actor = trimNullable(input.operatorName);
  if (!actor || ["ops", "ops_session", "local_bypass"].includes(actor.toLowerCase())) {
    throw new QuoteValidationError("Reviewer-Name fehlt. Bitte deinen Namen im Feld Reviewer eintragen.", [], 422);
  }

  const patch: OpsOfferPatchInput = {
    expectedUpdatedAt: offer.updatedAt,
    actor,
    reason: "offer_size_ladder_apply",
    revisionReason: offer.lock.requiresRevisionReason
      ? trimNullable(input.revisionReason) || "Größenleiter aus Schildpreis-Kalkulator übernommen."
      : undefined,
    items: nextItems,
  };

  return {
    patch,
    targetItem,
    defaultOption,
    appliedOptions: candidateOptions,
    skippedBlockedOptions: sizeLadder.options.length - candidateOptions.length,
  };
}

export async function applyOfferSizeLadderToOffer(input: OfferSizeLadderOfferApplyInput): Promise<OfferSizeLadderOfferApplyResult> {
  const directAnchors = Array.isArray(input.anchors) ? input.anchors : [];
  const hasDirectAnchors = new Set(directAnchors.map((anchor) => anchor.role)).size >= 3;
  const generatedSizeLadder = hasDirectAnchors
    ? await generateOfferSizeLadder({
        trelloCardId: input.trelloCardId || input.trelloCard,
        trelloCardUrl: input.trelloCardUrl || (String(input.trelloCard || "").startsWith("http") ? input.trelloCard : null),
        offerId: input.offerId,
        offerItemId: input.offerItemId,
        designId: input.designId,
        productModel: input.productModel,
        sourceText: input.sourceText,
        stepCm: input.stepCm,
        maxLongSideCm: input.maxLongSideCm,
        customerFactor: input.customerFactor,
        createdBy: input.createdBy,
        persist: false,
        anchors: directAnchors,
      })
    : await generateOfferSizeLadderFromTrello({
        ...input,
        persist: false,
      });
  const sizeLadder = applyOfferSizeLadderOptionOverrides(generatedSizeLadder, input.optionOverrides);
  const resolvedOffer = await resolveOfferForSizeLadder(input, sizeLadder);
  const sizeLadderForOffer = {
    ...sizeLadder,
    trelloCardId: resolvedOffer.trelloCardId || sizeLadder.trelloCardId,
    offerId: resolvedOffer.offerId || sizeLadder.offerId,
    offerItemId: trimNullable(input.offerItemId) || sizeLadder.offerItemId,
  };
  const { patch, targetItem, defaultOption, appliedOptions, skippedBlockedOptions } = buildOfferSizeLadderOfferPatch({
    offer: resolvedOffer.offer,
    sizeLadder: sizeLadderForOffer,
    offerItemId: input.offerItemId,
    operatorName: input.createdBy,
    revisionReason: input.revisionReason,
  });
  const patchResult = resolvedOffer.offerId
    ? await patchOfferById(resolvedOffer.offerId, patch, input.dryRun === true)
    : await patchOfferByTrelloCardId(resolvedOffer.trelloCardId, patch, input.dryRun === true);

  return {
    dryRun: patchResult.dryRun === true,
    offer: patchResult.offer,
    diff: patchResult.diff,
    sizeLadder: sizeLadderForOffer,
    applied: {
      targetItemId: targetItem.id,
      targetItemTitle: targetItem.title,
      optionCount: appliedOptions.length,
      defaultSizeLabel: defaultOption.sizeLabel,
      defaultUnitPriceNet: defaultOption.customerUnitPriceNet,
      skippedBlockedOptions,
    },
  };
}
