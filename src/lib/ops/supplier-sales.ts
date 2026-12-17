import { isConfiguratorSale } from "./supplier-selection";
import { supplierProductionKey, supplierProductionValue } from "./supplier-production-text";
import { orderConfirmationFromBillingCase, orderConfirmationFromSnapshot, orderConfirmationFileName, renderOrderConfirmation } from "@/lib/ops/order-confirmation";
import { normalizeOpsListPage } from "@/lib/ops/list-pagination";
import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { analyzeProductionReview } from "./supplier-sale-review-ai";
import { readSupplierSaleMail, readSupplierSaleMailPdfs } from "./supplier-sale-mail";
import { prepareSupplierSaleDocuments, mailDocumentSourcesMatch } from "./supplier-sale-documents";
import { backupSupplierFile, checkSupplierFileStorage, readSupplierFileBackup, type SupplierFileBackup } from "./supplier-sale-files";
import { executeProductionHandoff, type ProductionHandoff } from "./supplier-sale-handoff";
import {
  QUENTIN_REVIEW_BOARD, PRODUCTION_LISTS, reviewApprovalProblems, productionPriorityFromDeliveryTitles, isPrioritizedDeliveryTitle, type ProductionReview, type ReviewApproval,
  reviewDraftInputIssues, reviewDraftContent, reviewApprovalContent, migrateReviewDraft, type ReviewDraft, type ReviewDraftInput, type ReviewProblem, type ReviewRecoveryAction,
  type ReviewProduct, type ReviewSource, type ReviewPreparation,
} from "./supplier-sale-review";
import { createOpsInternalTask, listOpsInternalTasks, type OpsInternalTaskActor } from "@/lib/ops/internal-tasks";
import {
  supplierSaleReadyForProduction,
  supplierSaleShopifyConfirmed,
  supplierSaleTrelloConfirmed,
  supplierSaleVisibleInActiveOverview,
} from "@/lib/ops/supplier-sale-completion";
export {
  SUPPLIER_SALE_COMPLETION_HOLD_MS,
  supplierSaleCompletionHideAt,
  supplierSaleReadyForProduction,
  supplierSaleShopifyConfirmed,
  supplierSaleTrelloConfirmed,
  supplierSaleVisibleInActiveOverview,
} from "@/lib/ops/supplier-sale-completion";
import {
  addTrelloCardAttachment,
  createTrelloCard,
  getTrelloBoardSearchCards,
  getTrelloCard,
  searchTrelloCards,
  updateTrelloCard,
  readProductionTrelloCard,
  readProductionListCards,
  downloadProductionAttachment,
  deleteTrelloCardAttachment,
  type ProductionTrelloCard,
  type TrelloBoardSearchCard,
} from "@/lib/quotes/trello";
import { SupabaseRestError, supabaseRequest } from "@/lib/quotes/supabase-rest";
import { QuoteValidationError } from "@/lib/quotes/validation";
import {
  restoreKeyCustomerTrelloPrefix,
  splitKeyCustomerTrelloTitle,
} from "@/lib/ops/trello-card-title";

export const SUPPLIER_SALE_SUPPLIERS = ["quentin", "said", "special"] as const;
export const SUPPLIER_RECOMMENDATIONS = ["quentin", "said", "special", "manual_review", "unknown"] as const;
export const SUPPLIER_PAYMENT_STATUSES = [
  "unknown",
  "pending",
  "authorized",
  "paid",
  "partially_paid",
  "partially_refunded",
  "refunded",
  "voided",
  "expired",
] as const;
export const SUPPLIER_PAYMENT_DECISIONS = [
  "pending",
  "wait_for_payment",
  "manual_approved_unpaid",
  "paid_confirmed",
  "canceled",
  "refunded",
] as const;
export const SUPPLIER_ASSIGNMENT_STATUSES = [
  "needs_review",
  "payment_open",
  "ready_to_assign",
  "assigned",
  "in_production",
  "blocked",
  "completed",
  "canceled",
] as const;
export const SUPPLIER_SYNC_STATUSES = ["not_started", "pending", "synced", "failed", "skipped"] as const;

export type SupplierSaleSupplier = (typeof SUPPLIER_SALE_SUPPLIERS)[number];
export type SupplierSaleRecommendation = (typeof SUPPLIER_RECOMMENDATIONS)[number];
export type SupplierSalePaymentStatus = (typeof SUPPLIER_PAYMENT_STATUSES)[number];
export type SupplierSalePaymentDecision = (typeof SUPPLIER_PAYMENT_DECISIONS)[number];
export type SupplierSaleAssignmentStatus = (typeof SUPPLIER_ASSIGNMENT_STATUSES)[number];
export type SupplierSaleSyncStatus = (typeof SUPPLIER_SYNC_STATUSES)[number];
export type SupplierSaleUrgencyFilter = "all" | "rush" | "standard";

export const SUPPLIER_RULE_VERSION = "supplier_rules_v2_20260722";

type JsonRecord = Record<string, unknown>;

type MasterRequestTrelloRow = {
  request_id?: string | null;
  trello_card_id?: string | null;
  trello_card_url?: string | null;
  updated_at?: string | null;
};

type ShopifyOrderMatchRow = {
  shopify_order_id?: string | null;
  shopify_order_number?: string | number | null;
  shopify_order_name?: string | null;
  order_number?: string | number | null;
  name?: string | null;
  email?: string | null;
  kunde_email?: string | null;
  customer_name?: string | null;
  customer_email?: string | null;
  financial_status?: string | null;
  total_price?: number | string | null;
  match_text?: string | null;
  created_at?: string | null;
  shopify_created_at?: string | null;
};

export type SupplierSaleRow = {
  id: string;
  sale_key: string;
  source: string;
  shopify_order_id: string | null;
  shopify_order_name: string | null;
  shopify_order_url: string | null;
  shopify_payment_status: SupplierSalePaymentStatus;
  payment_decision_status: SupplierSalePaymentDecision;
  payment_due_at: string | null;
  last_payment_reminder_at: string | null;
  payment_reminder_count: number;
  offer_id: string | null;
  offer_number: string | null;
  document_reference: string | null;
  offer_public_url: string | null;
  final_pdf_url: string | null;
  trello_card_id: string | null;
  quentin_trello_card_id?: string | null;
  quentin_trello_card_url?: string | null;
  request_id: string | null;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_company: string | null;
  currency: string;
  subtotal_price: number | string | null;
  total_price: number | string | null;
  customer_due_date: string | null;
  supplier_due_date: string | null;
  due_date_source: string | null;
  due_date_note: string | null;
  recommended_supplier: SupplierSaleRecommendation;
  recommendation_reasons: string[];
  assigned_supplier: SupplierSaleSupplier | null;
  special_supplier_name: string | null;
  assignment_status: SupplierSaleAssignmentStatus;
  assignment_note: string | null;
  assigned_at: string | null;
  assigned_by: string | null;
  shopify_tag_sync_status: SupplierSaleSyncStatus;
  shopify_tag_value: string | null;
  shopify_tag_synced_at: string | null;
  shopify_tag_error: string | null;
  trello_projection_status: SupplierSaleSyncStatus;
  supplier_trello_card_id: string | null;
  supplier_trello_card_url: string | null;
  trello_projection_error: string | null;
  task_sync_status: SupplierSaleSyncStatus;
  active_task_id: string | null;
  task_sync_error: string | null;
  product_summary: string | null;
  primary_image_url: string | null;
  raw_shopify: JsonRecord;
  offer_snapshot: JsonRecord;
  metadata: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type SupplierSaleItemRow = {
  id: string;
  sale_id: string;
  line_item_key: string;
  title: string;
  sku: string | null;
  variant_title: string | null;
  quantity: number;
  product_type: string | null;
  image_url: string | null;
  requires_quentin: boolean;
  rule_reasons: string[];
  raw_line_item: JsonRecord;
  created_at: string;
  updated_at: string;
};

export type SupplierSaleEventRow = {
  id: string;
  sale_id: string | null;
  event_type: string;
  actor: string | null;
  idempotency_key: string;
  payload: JsonRecord;
  created_at: string;
};

export type SupplierSalePostOrderReview = {
  status: "open" | "closed" | "change_requested" | "unknown";
  signedAt: string | null;
  expiresAt: string | null;
  changeRequestedAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  reviewNote: string | null;
  message: string | null;
  eventId: string | null;
};

export type SupplierSalePriorPaidCustomer = {
  hasPriorPaidOrder: boolean;
  paidOrderCount: number;
  lastPaidAt: string | null;
  lastPaidOrderName: string | null;
  lastPaidOrderUrl: string | null;
  matchBasis: "exact_email" | "company_domain" | "customer_name" | null;
};

export type SupplierSalePublicInstitution = {
  domain: string;
  institution: string;
  matchBasis: "known_domain" | "domain_pattern";
};

// Ownership sources and extension policy: docs/agents/sales-vergabe/PUBLIC-INSTITUTIONS.md.
// This is an operator hint, never proof of payment or automatic unpaid approval.
const PUBLIC_INSTITUTION_DOMAINS: Record<string, string> = {
  "memmingen.de": "Stadt Memmingen",
  "sandersdorf-brehna.de": "Stadt Sandersdorf-Brehna",
  "solingen.de": "Stadt Solingen",
  "wernigerode.de": "Stadt Wernigerode",
  "fraunhofer.de": "Fraunhofer-Gesellschaft",
  "uni-koeln.de": "Universität zu Köln",
  "hu-berlin.de": "Humboldt-Universität zu Berlin",
  "tu-berlin.de": "Technische Universität Berlin",
  "tum.de": "Technische Universität München",
};

export function detectSupplierSalePublicInstitution(email: string | null | undefined): SupplierSalePublicInstitution | null {
  if (!email) return null;
  const normalized = email.trim().toLowerCase();
  if (normalized.length > 254 || !/^[^\s@<>]+@[^\s@<>]+$/.test(normalized)) return null;
  const domain = normalized.split("@")[1];
  const labels = domain.split(".");
  if (labels.length < 2 || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
  for (const [knownDomain, institution] of Object.entries(PUBLIC_INSTITUTION_DOMAINS)) {
    if (domain === knownDomain || domain.endsWith(`.${knownDomain}`)) {
      return { domain, institution, matchBasis: "known_domain" };
    }
  }
  // Only the registrable-looking DACH domain, never a local part or a lookalike
  // subdomain such as uni-koeln.de.example.com. Patterns remain unverified hints.
  const rootDomain = labels.slice(-2).join(".");
  if (/^(?:uni|univ|universitaet|hochschule|hs|fh|tu|th)-[a-z0-9-]+\.(?:de|at|ch)$/.test(rootDomain)) {
    return { domain, institution: "Mögliche Hochschule", matchBasis: "domain_pattern" };
  }
  if (/^(?:stadt|gemeinde|landkreis|landratsamt|kreis)-[a-z0-9-]+\.(?:de|at|ch)$/.test(rootDomain)
    || /(?:^|\.)(?:gov\.de|gv\.at|admin\.ch)$/.test(domain)) {
    return { domain, institution: "Mögliche öffentliche Verwaltung", matchBasis: "domain_pattern" };
  }
  if (/^(?:institut|forschungsinstitut)-[a-z0-9-]+\.(?:de|at|ch)$/.test(rootDomain)) {
    return { domain, institution: "Mögliche Forschungseinrichtung", matchBasis: "domain_pattern" };
  }
  return null;
}

export type SupplierSale = {
  id: string;
  saleKey: string;
  source: string;
  shopifyOrderId: string | null;
  shopifyOrderName: string | null;
  shopifyOrderUrl: string | null;
  paymentLink: string | null;
  shopifyPaymentStatus: SupplierSalePaymentStatus;
  paymentDecisionStatus: SupplierSalePaymentDecision;
  paymentDueAt: string | null;
  lastPaymentReminderAt: string | null;
  paymentReminderCount: number;
  offerId: string | null;
  offerNumber: string | null;
  documentReference: string | null;
  offerPublicUrl: string | null;
  finalPdfUrl: string | null;
  trelloCardId: string | null;
  sourceTrelloCardUrl: string | null;
  quentinTrelloCardId: string | null;
  quentinTrelloCardUrl: string | null;
  quentinTrelloBoardUrl: string | null;
  quentinTrelloSearchUrl: string | null;
  requestId: string | null;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  customerCompany: string | null;
  currency: string;
  subtotalPrice: number | null;
  totalPrice: number | null;
  customerDueDate: string | null;
  supplierDueDate: string | null;
  dueDateSource: string | null;
  dueDateNote: string | null;
  recommendedSupplier: SupplierSaleRecommendation;
  recommendationReasons: string[];
  assignedSupplier: SupplierSaleSupplier | null;
  specialSupplierName: string | null;
  assignmentStatus: SupplierSaleAssignmentStatus;
  assignmentNote: string | null;
  assignedAt: string | null;
  assignedBy: string | null;
  productionConfirmedAt: string | null;
  productionReviewStatus?: string | null;
  productionPreparation?: ReviewPreparation | null;
  manualTrelloHandoffAt?: string | null;
  productionConfirmedBy: string | null;
  manualShopifySupplierTagConfirmedAt: string | null;
  shopifyTagSyncStatus: SupplierSaleSyncStatus;
  shopifyTagValue: string | null;
  shopifyTagSyncedAt: string | null;
  shopifyTagError: string | null;
  trelloProjectionStatus: SupplierSaleSyncStatus;
  supplierTrelloCardId: string | null;
  supplierTrelloCardUrl: string | null;
  trelloProjectionError: string | null;
  taskSyncStatus: SupplierSaleSyncStatus;
  activeTaskId: string | null;
  taskSyncError: string | null;
  productSummary: string | null;
  primaryImageUrl: string | null;
  rushOrder: boolean;
  rushOrderDetails: {
    label: "Express" | "Eilauftrag";
    serviceDays: number | null;
    orderedAt: string;
    deliveryDate: string | null;
  } | null;
  orderPlacedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  items: SupplierSaleItem[];
  latestEvent: SupplierSaleEvent | null;
  orderConfirmationEmail: SupplierOrderConfirmationEmailState | null;
  postOrderReview: SupplierSalePostOrderReview;
  priorPaidCustomer: SupplierSalePriorPaidCustomer;
  publicInstitution?: SupplierSalePublicInstitution | null;
};

export type SupplierSaleItem = {
  id: string;
  saleId: string;
  lineItemKey: string;
  title: string;
  sku: string | null;
  variantTitle: string | null;
  description: string | null;
  selectionDetails: string[];
  quantity: number;
  productType: string | null;
  imageUrl: string | null;
  imageIsItemSpecific: boolean;
  requiresQuentin: boolean;
  ruleReasons: string[];
  createdAt: string;
  updatedAt: string;
};

export type SupplierSaleEvent = {
  id: string;
  saleId: string | null;
  eventType: string;
  actor: string | null;
  idempotencyKey: string;
  payload: JsonRecord;
  createdAt: string;
};

export type SupplierSaleBoard = {
  items: SupplierSale[];
  counts: {
    total: number;
    paidUnassigned: number;
    readyToAssign: number;
    paymentOpen: number;
    assigned: number;
    dueSoon: number;
    overdue: number;
    rushOrders: number;
    priorPaidCustomerOpen: number;
    missingPaymentLinks: number;
    quentinRecommended: number;
    saidRecommended: number;
    syncIssues: number;
  };
  diagnostics: SupplierSalesDiagnostics;
  pagination?: { limit: number; offset: number; total: number; nextOffset: number | null; countsScope: "non_completed_matching_filters"; priorPaidHistory: "best_effort" };
};

export type SupplierSalesDiagnosticStatus = "ok" | "warning" | "missing";

export type SupplierSalesDiagnostic = {
  key: string;
  status: SupplierSalesDiagnosticStatus;
  label: string;
  detail: string;
};

export type SupplierSalesDiagnostics = {
  ready: boolean;
  items: SupplierSalesDiagnostic[];
  missing: string[];
};

export type SupplierLineItemInput = {
  lineItemKey?: string | null;
  title?: string | null;
  sku?: string | null;
  variantTitle?: string | null;
  quantity?: number | string | null;
  productType?: string | null;
  imageUrl?: string | null;
  section?: string | null;
  description?: string | null;
  rawLineItem?: JsonRecord;
};

export type SupplierSaleInput = {
  saleKey: string;
  source?: string | null;
  shopifyOrderId?: string | number | null;
  shopifyOrderName?: string | number | null;
  shopifyOrderUrl?: string | null;
  shopifyPaymentStatus?: string | null;
  paymentDueAt?: string | null;
  offerId?: string | null;
  offerNumber?: string | null;
  documentReference?: string | null;
  offerPublicUrl?: string | null;
  finalPdfUrl?: string | null;
  trelloCardId?: string | null;
  requestId?: string | null;
  customerName?: string | null;
  customerEmail?: string | null;
  customerPhone?: string | null;
  customerCompany?: string | null;
  currency?: string | null;
  subtotalPrice?: number | string | null;
  totalPrice?: number | string | null;
  customerDueDate?: string | null;
  supplierDueDate?: string | null;
  dueDateSource?: string | null;
  dueDateNote?: string | null;
  productSummary?: string | null;
  primaryImageUrl?: string | null;
  rawShopify?: JsonRecord;
  offerSnapshot?: JsonRecord;
  metadata?: JsonRecord;
  idempotencyKey?: string | null;
  lineItems: SupplierLineItemInput[];
};

export type SupplierSaleActor = OpsInternalTaskActor & {
  host?: string | null;
  mode?: "local_bypass" | "ops_session";
  userAgent?: string | null;
};

export type SupplierSalePayloadParseResult = {
  sale: SupplierSaleInput;
  warnings: string[];
};

export type SupplierSaleAssignInput = {
  saleId: string;
  supplier: SupplierSaleSupplier;
  requestedDeliveryDate: string;
  specialSupplierName?: string | null;
  shopifySupplierTagConfirmed?: boolean;
  assignmentNote?: string | null;
  paymentDecisionStatus?: SupplierSalePaymentDecision | null;
  operatorName?: string | null;
  assigneeLabel?: string | null;
  productionApproval?: ReviewApproval | null;
  productionDraftRevision?: number;
  manualTrelloHandoff?: { card: string; confirmed: boolean } | null;
};

export type SupplierSaleProductionInput = {
  saleId: string;
  operatorName?: string | null;
};

export type SupplierSaleTrelloRetryInput = {
  saleId: string;
  operatorName?: string | null;
};

export type SupplierSaleTrelloDescriptionInput = {
  saleId: string;
  prependText: string;
  operatorName?: string | null;
};

export type SupplierSaleApprovedDesignInput = {
  saleId: string;
  operatorName?: string | null;
};

export type SupplierSaleApprovedDesign = {
  itemId: string;
  lineItemKey: string;
  title: string;
  imageUrl: string;
  attachmentName: string;
};

export type SupplierSaleApprovedDesignSelection = {
  designs: SupplierSaleApprovedDesign[];
  issue: string | null;
};

export type SupplierSaleApprovedDesignUploadResult = {
  cardId: string;
  cardUrl: string;
  uploaded: number;
  alreadyPresent: number;
  attachments: Array<{
    attachmentId: string;
    name: string;
    itemId: string;
    status: "uploaded" | "already_present";
  }>;
  verifiedAt: string;
};

export type SupplierSaleTrelloCardInput = {
  saleId: string;
  trelloCard: string;
  operatorName?: string | null;
};

export type SupplierSaleTrelloCandidate = {
  cardId: string;
  cardUrl: string;
  cardName: string;
  lastActivity: string | null;
  matchBasis: "request_id" | "customer_name" | "order_number";
};

export type SupplierSaleTrelloDescriptionSnapshot = {
  cardId: string;
  cardUrl: string;
  cardName: string | null;
  description: string;
  suggestedPrependText: string;
  approvedDesigns: SupplierSaleApprovedDesign[];
  approvedDesignIssue: string | null;
  fetchedAt: string;
};

export type SupplierSalePostOrderReviewInput = {
  saleId: string;
  operatorName?: string | null;
  reviewNote?: string | null;
};

export type SupplierPaymentReminderInput = {
  saleId: string;
  requestedBy?: string | null;
  recipientEmail?: string | null;
  paymentLink?: string | null;
  message?: string | null;
  operatorName?: string | null;
  idempotencyKey?: string | null;
};

export type SupplierOrderConfirmationEmailStatus = "sent" | "failed" | "skipped";

export type SupplierOrderConfirmationEmailState = {
  status: SupplierOrderConfirmationEmailStatus;
  recipientEmail: string | null;
  requestedAt: string | null;
  sentAt: string | null;
  requestedBy: string | null;
  providerMessageId: string | null;
  error: string | null;
};

export type SupplierOrderConfirmationEmailInput = {
  saleId: string;
  requestedBy?: string | null;
  recipientEmail?: string | null;
  operatorName?: string | null;
  idempotencyKey?: string | null;
};

export type SupplierOrderConfirmationEmailResult = {
  sale: SupplierSale;
  status: SupplierOrderConfirmationEmailStatus;
  recipientEmail: string | null;
  providerMessageId: string | null;
  error: string | null;
};

export type SupplierShopifyTagRetryInput = {
  saleId: string;
  operatorName?: string | null;
};

export type SupplierNoPaymentReminderTagInput = {
  saleId: string;
  operatorName?: string | null;
};

export type SupplierDeadlineTaskResult = {
  checked: number;
  created: number;
  skipped: number;
  failed: number;
  taskIds: string[];
  errors: Array<{ saleId: string; error: string }>;
};

export type SupplierCompletedOffersSyncResult = {
  status: "synced" | "partial" | "skipped" | "failed";
  checked: number;
  upserted: number;
  failed: number;
  errors: Array<{ offerId: string | null; error: string }>;
  warnings: string[];
  watchdogAlerts: SupplierShopifyMismatchWatchdogAlert[];
  sources?: {
    completedOffers: { checked: number; upserted: number; failed: number };
    shopifyOrders: {
      checked: number;
      upserted: number;
      failed: number;
      skipped: boolean;
      skippedExisting?: number;
      skippedSupplierTagged?: number;
      skippedInternal?: number;
      pagesChecked?: number;
      daysBack?: number;
      truncated?: boolean;
    };
    activeShopifyRows?: { checked: number; upserted: number; failed: number; skipped: boolean; candidates?: number; remaining?: number; truncated?: boolean };
    unlinkedActiveShopifyRows?: { checked: number; upserted: number; failed: number; skipped: boolean; watchdogAlertCount: number };
  };
};

export type SupplierShopifyMismatchWatchdogAlert = {
  code: "supplier_shopify_impossible_link";
  severity: "critical";
  saleId: string;
  offerId: string | null;
  offerNumber: string | null;
  documentReference: string | null;
  shopifyOrderId: string | null;
  shopifyOrderName: string | null;
  offerAcceptedAt: string;
  shopifyCreatedAt: string;
  offerTotal: number;
  shopifyTotal: number;
  orderPredatesAcceptance: true;
  customerMismatch: true;
  totalMismatch: true;
};

export type SupplierSalesLiveCheckResult = {
  status: "ok" | "warning" | "failed" | "skipped";
  checkedAt: string;
  offersFeed: {
    configured: boolean;
    checked: number;
    failed: number;
    warnings: string[];
    errors: Array<{ offerId: string | null; error: string }>;
  };
  latestCompletedOffers: Array<{
    offerId: string | null;
    offerNumber: string | null;
    documentReference: string | null;
    status: string | null;
    acceptedAt: string | null;
    updatedAt: string | null;
    inVergabe: boolean;
    supplierSale: {
      saleId: string;
      source: string;
      createdAt: string;
      updatedAt: string;
      assignmentStatus: SupplierSaleAssignmentStatus;
      shopifyTagSyncStatus: SupplierSaleSyncStatus;
      shopifyOrderName: string | null;
    } | null;
  }>;
  latestVergabeSales: Array<{
    saleId: string;
    offerId: string | null;
    offerNumber: string | null;
    documentReference: string | null;
    source: string;
    createdAt: string;
    updatedAt: string;
    assignmentStatus: SupplierSaleAssignmentStatus;
    shopifyTagSyncStatus: SupplierSaleSyncStatus;
    shopifyOrderName: string | null;
  }>;
  missingOfferIds: string[];
  sortCheck: {
    order: "created_at.desc,updated_at.desc";
    latestCompletedOfferId: string | null;
    newestVergabeOfferId: string | null;
    latestCompletedOfferInTopVergabe: boolean | null;
  };
};

export type SupplierAssignmentTaskCleanupResult = {
  archivedDedicatedTasks: number;
  closedFallbackTasks: number;
  clearedSales: number;
};

export type SupplierShopifyTagActionResult = {
  status: SupplierSaleSyncStatus;
  tagValue: string | null;
  error: string | null;
};

export type SupplierOrderConfirmationPdf = {
  fileName: string;
  bytes: Uint8Array;
};

type CompletedOfferFeedEntry = {
  offerId: string | null;
  offerNumber: string | null;
  documentReference: string | null;
  status: string | null;
  acceptedAt: string | null;
  updatedAt: string | null;
  payload: unknown;
};

type CompletedOfferFeedResult = {
  status: "synced" | "skipped" | "failed";
  configured: boolean;
  sales: CompletedOfferFeedEntry[];
  checked: number;
  failed: number;
  errors: Array<{ offerId: string | null; error: string }>;
  warnings: string[];
};

type SupplierRecommendationResult = {
  recommendedSupplier: SupplierSaleRecommendation;
  recommendationReasons: string[];
  lineItems: Array<SupplierLineItemInput & { requiresQuentin: boolean; ruleReasons: string[] }>;
};

function jsonRecord(value: unknown): JsonRecord {
  return value && typeof value === "object" && !Array.isArray(value) ? value as JsonRecord : {};
}

function arrayRecords(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.map(jsonRecord).filter((entry) => Object.keys(entry).length > 0) : [];
}

function cleanText(value: unknown, maxLength = 500) {
  const text = String(value ?? "").trim();
  return text ? text.slice(0, maxLength) : "";
}

function nullableText(value: unknown, maxLength = 500) {
  const text = cleanText(value, maxLength);
  return text || null;
}

function lowerNullable(value: unknown, maxLength = 500) {
  return nullableText(value, maxLength)?.toLowerCase() || null;
}

function numericValue(value: unknown) {
  if (value === null || value === undefined || value === "") return null;
  const number = typeof value === "number" ? value : Number(String(value).replace(",", "."));
  return Number.isFinite(number) ? number : null;
}

function intValue(value: unknown, fallback = 1) {
  const number = numericValue(value);
  return number && number > 0 ? Math.round(number) : fallback;
}

function encodeFilterValue(value: string) {
  return encodeURIComponent(value);
}

function hashPayload(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex").slice(0, 16);
}

function compactErrorMessage(error: unknown, fallback: string) {
  if (error instanceof SupabaseRestError) {
    const detail = typeof error.details === "string" ? error.details : JSON.stringify(error.details || "");
    const parsed = (() => {
      try {
        return jsonRecord(JSON.parse(detail));
      } catch {
        return {};
      }
    })();
    const parts = [
      error.message,
      `HTTP ${error.status}`,
      recordString(parsed, ["code"], 80),
      recordString(parsed, ["message"], 240),
      recordString(parsed, ["details"], 240),
      recordString(parsed, ["hint"], 240),
    ].filter(Boolean);
    return cleanText(parts.join(" | "), 900) || error.message;
  }
  return error instanceof Error ? error.message : fallback;
}

function normalizedTag(value: unknown) {
  return cleanText(value, 120)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function supplierTagKey(value: unknown) {
  return cleanText(value, 120).toLowerCase();
}

function upsertPath(path: string, conflictColumn: string) {
  return `${path}?on_conflict=${encodeURIComponent(conflictColumn)}`;
}

function inList(values: string[]) {
  return `in.(${values.map(encodeFilterValue).join(",")})`;
}

function priorPaidFilterValue(value: string) {
  return value.replace(/[(),{}"]+/g, "");
}

function priorPaidInList(values: string[]) {
  return `in.(${values.map(priorPaidFilterValue).join(",")})`;
}

function recordString(record: JsonRecord, keys: string[], maxLength = 500) {
  for (const key of keys) {
    const text = nullableText(record[key], maxLength);
    if (text) return text;
  }
  return null;
}

function nestedString(record: JsonRecord, path: string[], maxLength = 500): string | null {
  let cursor: unknown = record;
  for (const key of path) {
    cursor = jsonRecord(cursor)[key];
  }
  return nullableText(cursor, maxLength);
}

function dateOnlyFromParts(year: number, month: number, day: number) {
  if (year < 2020 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return date.toISOString().slice(0, 10);
}

export function normalizeDateOnly(value: unknown) {
  const text = cleanText(value, 80);
  if (!text) return null;

  const isoDate = text.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoDate) return dateOnlyFromParts(Number(isoDate[1]), Number(isoDate[2]), Number(isoDate[3]));

  const germanDate = text.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (germanDate) return dateOnlyFromParts(Number(germanDate[3]), Number(germanDate[2]), Number(germanDate[1]));

  const parsed = new Date(text);
  if (Number.isFinite(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

function normalizeIsoTimestamp(value: unknown, label: string) {
  const text = cleanText(value, 80);
  if (!text) return null;
  const date = new Date(text);
  if (!Number.isFinite(date.getTime())) {
    throw new QuoteValidationError(`${label} ist ungueltig.`, [`${label} ist ungueltig.`], 422);
  }
  return date.toISOString();
}

export function normalizeShopifyPaymentStatus(value: unknown): SupplierSalePaymentStatus {
  const text = cleanText(value, 80).toLowerCase().replace(/[\s-]+/g, "_");
  if (SUPPLIER_PAYMENT_STATUSES.includes(text as SupplierSalePaymentStatus)) return text as SupplierSalePaymentStatus;
  if (text === "pending_payment" || text === "payment_pending" || text === "unpaid") return "pending";
  if (text === "partiallypaid") return "partially_paid";
  if (text === "partiallyrefunded") return "partially_refunded";
  if (text === "cancelled" || text === "canceled") return "voided";
  return "unknown";
}

export function derivePaymentDecisionStatus(
  paymentStatus: SupplierSalePaymentStatus,
  current?: SupplierSalePaymentDecision | null,
): SupplierSalePaymentDecision {
  if (paymentStatus === "paid") return "paid_confirmed";
  if (paymentStatus === "refunded" || paymentStatus === "partially_refunded") return "refunded";
  if (paymentStatus === "voided" || paymentStatus === "expired") return "canceled";
  if (current === "manual_approved_unpaid" || current === "wait_for_payment") return current;
  return "pending";
}

export function deriveAssignmentStatus(input: {
  paymentDecisionStatus: SupplierSalePaymentDecision;
  assignedSupplier?: SupplierSaleSupplier | null;
  currentStatus?: SupplierSaleAssignmentStatus | null;
  completedOfferSource?: boolean;
}): SupplierSaleAssignmentStatus {
  if (input.paymentDecisionStatus === "canceled" || input.paymentDecisionStatus === "refunded") return "canceled";
  if (input.assignedSupplier) {
    if (input.currentStatus === "in_production" || input.currentStatus === "completed" || input.currentStatus === "blocked") {
      return input.currentStatus;
    }
    return "assigned";
  }
  if (input.paymentDecisionStatus === "paid_confirmed" || input.paymentDecisionStatus === "manual_approved_unpaid") {
    return "ready_to_assign";
  }
  if (input.completedOfferSource && input.paymentDecisionStatus === "pending") return "ready_to_assign";
  if (input.paymentDecisionStatus === "wait_for_payment" || input.paymentDecisionStatus === "pending") return "payment_open";
  return "needs_review";
}

function lineItemText(item: SupplierLineItemInput) {
  return [
    item.title,
    item.variantTitle,
    item.sku,
    item.productType,
    item.section,
    item.description,
    item.rawLineItem ? JSON.stringify(item.rawLineItem) : null,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

const RUSH_ORDER_PATTERN = /\b(express|eilauftrag|eilproduktion|eilbestellung|eilig|rush|urgent|priority|asap|sofort|dringend|schnellstmoeglich|schnellstmoglich)\b|(^|\s)eilt(\s|$)/;

function searchableSignalText(value: unknown, maxLength = 16000) {
  let text = "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    text = String(value);
  } else if (value && typeof value === "object") {
    try {
      text = JSON.stringify(value);
    } catch {
      text = "";
    }
  }
  return cleanText(text, maxLength)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss");
}

function hasRushOrderSignal(text: string) {
  return RUSH_ORDER_PATTERN.test(text);
}

function isNonProductionLine(item: SupplierLineItemInput) {
  const text = lineItemText(item);
  return /versand|shipping|lieferung|rabatt|discount|anzahlung|restzahlung|zahlung|payment|montage|installation/.test(text);
}

function isStandardNeonFlex(text: string) {
  if (/ohne\s+neon|kein\s+neon|nicht\s+neon|non[\s-]*neon/.test(text)) return false;
  return /led[\s-]*neon|neon[\s-]*flex|neonflex|neonschild|neon\s+sign|standard.*neon|\bneon\b/.test(text);
}

function quentinReasonsForItem(item: SupplierLineItemInput) {
  const text = lineItemText(item);
  const reasons: string[] = [];
  if (/uv[\s-]*print|uvdruck|uv[\s-]*druck/.test(text)) reasons.push("uv_print");
  if (/vollflaechig|vollflachig|vollflachig beleuchtet|vollflaechig beleuchtet/.test(text)) reasons.push("full_surface_lit_letters");
  if (/\b3d\b|3[\s-]*d|3d[\s-]*buchstaben|profilbuchstaben|buchstaben/.test(text)) reasons.push("three_d_letters");
  if (/rueckbeleuchtet|rueckleucht|backlit|halo[\s-]*lit|hinterleuchtet/.test(text)) reasons.push("backlit_letters");
  if (/acryl[\s-]*light[\s-]*box|acrylbox|light[\s-]*box|leuchtkasten|acryl[\s-]*kasten/.test(text)) reasons.push("acryl_light_box");
  if (/aussen|outdoor|wasserdicht|wetterfest|ip65|ip67|fuer aussen|fur aussen/.test(text)) reasons.push("outdoor");
  if (!reasons.length && !isNonProductionLine(item) && !isStandardNeonFlex(text)) reasons.push("non_standard_neon");
  return Array.from(new Set(reasons));
}

export function deriveSupplierRecommendation(items: SupplierLineItemInput[]): SupplierRecommendationResult {
  const productionItems = items.filter((item) => !isNonProductionLine(item));
  const decorated = items.map((item) => {
    const ruleReasons = quentinReasonsForItem(item);
    return {
      ...item,
      requiresQuentin: ruleReasons.length > 0,
      ruleReasons,
    };
  });

  const reasons = Array.from(new Set(decorated.flatMap((item) => item.ruleReasons)));
  if (reasons.length) {
    return {
      recommendedSupplier: "quentin",
      recommendationReasons: [`${SUPPLIER_RULE_VERSION}:quentin`, ...reasons],
      lineItems: decorated,
    };
  }

  if (productionItems.length && productionItems.every((item) => isStandardNeonFlex(lineItemText(item)))) {
    return {
      recommendedSupplier: "quentin",
      recommendationReasons: [`${SUPPLIER_RULE_VERSION}:quentin_default`, "standard_neon_flex"],
      lineItems: decorated,
    };
  }

  return {
    recommendedSupplier: productionItems.length ? "manual_review" : "unknown",
    recommendationReasons: [`${SUPPLIER_RULE_VERSION}:manual_review`],
    lineItems: decorated,
  };
}

function paymentLinkFromPayload(payload: JsonRecord) {
  return (
    recordString(payload, [
      "payment_url",
      "paymentUrl",
      "payment_link",
      "paymentLink",
      "invoice_url",
      "invoiceUrl",
      "invoiceUrlForCustomer",
      "checkout_url",
      "checkoutUrl",
      "checkout_web_url",
      "checkoutWebUrl",
      "order_status_url",
      "orderStatusUrl",
      "status_page_url",
      "statusPageUrl",
      "status_url",
      "statusUrl",
    ], 1000) ||
    nestedString(payload, ["order", "payment_url"], 1000) ||
    nestedString(payload, ["order", "payment_link"], 1000) ||
    nestedString(payload, ["order", "invoice_url"], 1000) ||
    nestedString(payload, ["order", "checkout_url"], 1000) ||
    nestedString(payload, ["order", "order_status_url"], 1000) ||
    nestedString(payload, ["order", "status_page_url"], 1000) ||
    nestedString(payload, ["order", "statusPageUrl"], 1000) ||
    nestedString(payload, ["order", "status_url"], 1000) ||
    nestedString(payload, ["checkout", "web_url"], 1000) ||
    nestedString(payload, ["checkout", "webUrl"], 1000) ||
    nestedString(payload, ["invoice", "url"], 1000) ||
    null
  );
}

function shopifyFulfillmentStatusFromPayload(payload: JsonRecord) {
  return normalizedTag(
    recordString(payload, ["fulfillment_status", "fulfillmentStatus", "displayFulfillmentStatus"], 120) ||
      recordString(jsonRecord(payload.order), ["fulfillment_status", "fulfillmentStatus", "displayFulfillmentStatus"], 120) ||
      recordString(jsonRecord(payload.fulfillment), ["status", "shipment_status", "shipmentStatus"], 120) ||
      recordString(jsonRecord(payload.shipping), ["status", "shipment_status", "shipmentStatus"], 120),
  );
}

function shopifyCancellationFromPayload(payload: JsonRecord) {
  const order = jsonRecord(payload.order);
  return {
    cancelledAt:
      recordString(payload, ["cancelled_at", "cancelledAt"], 80) ||
      recordString(order, ["cancelled_at", "cancelledAt"], 80),
    cancelReason:
      recordString(payload, ["cancel_reason", "cancelReason"], 120) ||
      recordString(order, ["cancel_reason", "cancelReason"], 120),
  };
}

function isCompletedShopifyFulfillmentStatus(value: unknown) {
  const status = normalizedTag(value);
  return [
    "fulfilled",
    "shipped",
    "delivered",
    "complete",
    "completed",
  ].includes(status);
}

function envConfigured(...keys: string[]) {
  return keys.some((key) => Boolean(nullableText(process.env[key], 1000)));
}

function supplierSalesAutomationToken() {
  return nullableText(
    process.env.SUPPLIER_SALES_AGENT_API_TOKEN ||
      process.env.QUOTE_INTERNAL_API_TOKEN ||
      process.env.OPS_INTERNAL_API_KEY ||
      process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY,
    1000,
  );
}

function offersAppBaseUrl() {
  return nullableText(
    process.env.NEONTRIP_OFFERS_BASE_URL ||
      process.env.OFFERS_BASE_URL ||
      process.env.NEXT_PUBLIC_OFFERS_BASE_URL ||
      "https://angebote.neontrip.de",
    1000,
  )?.replace(/\/+$/, "");
}

function offersInternalApiKeys() {
  const candidates = [
    process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY,
    process.env.OFFERS_INTERNAL_API_KEY,
    process.env.QUOTE_INTERNAL_API_TOKEN,
    process.env.OPS_INTERNAL_API_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
  ]
    .map((value) => nullableText(value, 1000))
    .filter((value): value is string => Boolean(value));
  return [...new Set(candidates)];
}

function shopifyAdminToken() {
  return nullableText(
    process.env.SHOPIFY_ADMIN_API_ACCESS_TOKEN ||
      process.env.SHOPIFY_ADMIN_TOKEN ||
      process.env.SHOPIFY_ADMIN_API_TOKEN ||
      process.env.SHOPIFY_ACCESS_TOKEN,
    500,
  );
}

function shopifyShopDomain() {
  return nullableText(
    process.env.SHOPIFY_SHOP_DOMAIN ||
      process.env.SHOPIFY_STORE_DOMAIN ||
      process.env.SHOPIFY_SHOP ||
      "neontrip.myshopify.com",
    260,
  )?.replace(/^https?:\/\//, "").replace(/\/+$/, "");
}

function diagnostic(
  key: string,
  status: SupplierSalesDiagnosticStatus,
  label: string,
  detail: string,
): SupplierSalesDiagnostic {
  return { key, status, label, detail };
}

export function buildSupplierSalesDiagnostics(): SupplierSalesDiagnostics {
  const items: SupplierSalesDiagnostic[] = [];

  const incomingTokenReady = Boolean(supplierSalesAutomationToken());
  const incomingSignatureReady = envConfigured("SUPPLIER_SALES_WEBHOOK_SECRET", "SHOPIFY_SALE_WEBHOOK_SECRET", "N8N_SHOPIFY_SALE_WEBHOOK_SECRET");
  items.push(diagnostic(
    "incoming_sales_auth",
    incomingTokenReady || incomingSignatureReady ? "ok" : "missing",
    "Offer-/Shopify-Import",
    incomingTokenReady || incomingSignatureReady
      ? "Automatische Sales koennen serverseitig authentifiziert in die Produktion schreiben."
      : "SUPPLIER_SALES_AGENT_API_TOKEN, ein interner Ops/Offers-Key oder SUPPLIER_SALES_WEBHOOK_SECRET fehlt. Neue Sales koennen nicht automatisiert importiert werden.",
  ));

  const completedOffersPullReady = Boolean(offersAppBaseUrl() && offersInternalApiKeys().length);
  items.push(diagnostic(
    "completed_offers_pull",
    completedOffersPullReady ? "ok" : "missing",
    "Completed-Offers Pull",
    completedOffersPullReady
      ? "Ops kann abgeschlossene Angebote aktiv aus der Angebote-App nachziehen."
      : "NEONTRIP_OFFERS_INTERNAL_API_KEY muss in Ops und Angebote-App gleich gesetzt sein. Sonst kann Ops Completed Offers nicht aktiv nachziehen.",
  ));

  const shopifyAdminReady = Boolean(shopifyAdminToken() && shopifyShopDomain());
  items.push(diagnostic(
    "shopify_admin_api",
    shopifyAdminReady ? "ok" : "missing",
    "Shopify Admin API",
    shopifyAdminReady
      ? "Shopify Admin API ist konfiguriert; Shopify-Sales und Supplier-Tags koennen abgeglichen werden."
      : "SHOPIFY_ADMIN_API_ACCESS_TOKEN/SHOPIFY_ADMIN_TOKEN plus SHOPIFY_SHOP_DOMAIN muessen in Coolify gesetzt sein. Keine Secrets committen.",
  ));

  const quentinTagReady = Boolean(supplierTagValue("quentin"));
  const saidTagReady = Boolean(supplierTagValue("said"));
  const specialTagReady = Boolean(supplierTagValue("special"));
  const requiredSupplierTagsReady = quentinTagReady && saidTagReady;
  items.push(diagnostic(
    "shopify_supplier_tags",
    shopifyAdminReady && requiredSupplierTagsReady ? "ok" : requiredSupplierTagsReady ? "warning" : "missing",
    "Shopify-Tags",
    shopifyAdminReady && requiredSupplierTagsReady
      ? `Quentin/Saeid Tags sind konfiguriert${specialTagReady ? ", Weitere Supplier ebenfalls." : "."}`
      : requiredSupplierTagsReady
        ? "Quentin/Saeid Tags sind vorbereitet; fuer den Shopify-Abgleich fehlt noch die Shopify Admin API."
      : "Shopify Admin API plus SUPPLIER_TAG_QUENTIN und SUPPLIER_TAG_SAID muessen gesetzt sein, damit Vergaben in Shopify getaggt werden.",
  ));

  const trelloAuthReady = envConfigured("TRELLO_API_KEY") && envConfigured("TRELLO_TOKEN");
  items.push(diagnostic(
    "trello_api_key",
    trelloAuthReady ? "ok" : "missing",
    "Trello API Key",
    trelloAuthReady
      ? "TRELLO_API_KEY und TRELLO_TOKEN sind konfiguriert."
      : "TRELLO_API_KEY und TRELLO_TOKEN fehlen oder sind unvollstaendig. Trello bleibt Projektion, nicht Source of Truth.",
  ));

  const quentinListReady = Boolean(supplierTrelloListId("quentin"));
  const saidListReady = Boolean(supplierTrelloListId("said"));
  const specialListReady = Boolean(supplierTrelloListId("special"));
  const supplierTrelloEnabled = supplierTrelloProjectionEnabled();
  items.push(diagnostic(
    "supplier_trello_projection",
    !supplierTrelloEnabled || (trelloAuthReady && quentinListReady && saidListReady) ? "ok" : "warning",
    "Supplier-Trello",
    !supplierTrelloEnabled
      ? "Supplier-Trello-Projektion ist deaktiviert; bei Vergaben werden keine Supplier-Karten erstellt."
      : trelloAuthReady && quentinListReady && saidListReady
        ? `Quentin/Saeid Listen sind konfiguriert${specialListReady ? ", Weitere Supplier ebenfalls." : "."}`
        : "Trello-Projektion wird uebersprungen, bis TRELLO_API_KEY/TRELLO_TOKEN und die Supplier-Listen-IDs gesetzt sind.",
  ));

  const reminderWebhookReady = Boolean(paymentReminderWebhookUrl());
  items.push(diagnostic(
    "payment_reminders",
    reminderWebhookReady ? "ok" : "warning",
    "Zahlungserinnerungen",
    reminderWebhookReady
      ? "Zahlungserinnerungen koennen an den konfigurierten Workflow uebergeben werden."
      : "Kein Reminder-Webhook gesetzt. Die Software erstellt stattdessen interne Aufgaben, damit nichts verloren geht.",
  ));

  const missing = items.filter((item) => item.status === "missing").map((item) => item.key);
  return {
    ready: missing.length === 0,
    items,
    missing,
  };
}

function noteAttributeValue(payload: JsonRecord, keys: string[]) {
  const normalizedKeys = new Set(keys.map((key) => key.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const candidates = [
    ...arrayRecords(payload.note_attributes),
    ...arrayRecords(payload.noteAttributes),
    ...arrayRecords(jsonRecord(payload.order).note_attributes),
    ...arrayRecords(jsonRecord(payload.order).noteAttributes),
  ];
  for (const candidate of candidates) {
    const name = cleanText(candidate.name || candidate.key || candidate.label, 120).toLowerCase().replace(/[^a-z0-9]/g, "");
    if (normalizedKeys.has(name)) return candidate.value;
  }
  return null;
}

function noteAttributeString(payload: JsonRecord, keys: string[], maxLength = 500) {
  return cleanText(noteAttributeValue(payload, keys), maxLength);
}

function shopifyNoteText(payload: JsonRecord) {
  const order = jsonRecord(payload.order);
  const attributes = [
    ...arrayRecords(payload.note_attributes),
    ...arrayRecords(payload.noteAttributes),
    ...arrayRecords(order.note_attributes),
    ...arrayRecords(order.noteAttributes),
  ]
    .map((attribute) => `${cleanText(attribute.name || attribute.key || attribute.label, 120)}: ${cleanText(attribute.value, 1000)}`.trim())
    .filter(Boolean);
  return [
    recordString(payload, ["note", "notes", "note_text", "noteText"], 5000),
    recordString(order, ["note", "notes", "note_text", "noteText"], 5000),
    ...attributes,
  ].filter(Boolean).join("\n");
}

function shopifyNoteMatch(payload: JsonRecord, pattern: RegExp, maxLength = 500) {
  const match = shopifyNoteText(payload).match(pattern);
  return match ? cleanText(match[1], maxLength) : null;
}

function shopifyOfferReferences(payload: JsonRecord) {
  const noteText = shopifyNoteText(payload);
  const offerNumberPattern = /(A\/N\s*\d+)/i;
  return {
    offerId:
      noteAttributeString(payload, ["NEONTRIP Offer ID", "Offer ID", "offer_id", "offerId"], 180) ||
      shopifyNoteMatch(payload, /NEONTRIP\s+Offer\s+ID\s*:?\s*([a-z0-9_-]+)/i, 180),
    offerNumber:
      noteAttributeString(payload, ["NEONTRIP Offer Number", "NEONTRIP Angebot", "Offer Number", "offer_number", "offerNumber"], 120) ||
      shopifyNoteMatch(payload, /NEONTRIP\s+Offer\s+Number\s*:?\s*(A\/N\s*\d+)/i, 120) ||
      shopifyNoteMatch(payload, /NEONTRIP\s+Angebot\s*:?\s*(A\/N\s*\d+)/i, 120) ||
      cleanText(noteText.match(offerNumberPattern)?.[1], 120),
    offerPublicUrl:
      noteAttributeString(payload, ["NEONTRIP Offer URL", "Angebotslink", "Offer URL", "offer_public_url", "offerPublicUrl"], 1000) ||
      shopifyNoteMatch(payload, /(?:NEONTRIP\s+Offer\s+URL|Angebotslink)\s*:?\s*(https?:\/\/\S+)/i, 1000),
    finalPdfUrl:
      noteAttributeString(payload, ["NEONTRIP PDF Snapshot", "PDF Snapshot", "final_pdf_url", "finalPdfUrl"], 1000) ||
      shopifyNoteMatch(payload, /(?:NEONTRIP\s+PDF\s+Snapshot|PDF\s+Snapshot)\s*:?\s*(https?:\/\/\S+)/i, 1000),
    trelloCardId:
      noteAttributeString(payload, ["Trello Card ID", "trello_card_id", "trelloCardId"], 160) ||
      shopifyNoteMatch(payload, /Trello\s+Card\s+ID\s*:?\s*([0-9a-f]{24})/i, 160),
    requestId:
      noteAttributeString(payload, [
        "Nerdy-Forms_ID",
        "Nerdy Forms ID",
        "NerdyForms ID",
        "nerdy_forms_id",
        "nerdyforms_id",
        "nerdyform_id",
        "request_id",
        "requestId",
        "Unique Identifier Code",
      ], 160) ||
      shopifyNoteMatch(payload, /(?:Nerdy[-_\s]*Forms(?:[_\s-]*ID)?|nerdy[_\s-]*forms[_\s-]*id|request[_\s-]*id|unique\s+identifier\s+code)\s*:?\s*([a-z0-9_-]+)/i, 160),
    idempotencyKey:
      noteAttributeString(payload, ["Idempotency Key", "idempotency_key", "idempotencyKey"], 260) ||
      shopifyNoteMatch(payload, /Idempotency\s+Key\s*:?\s*([^\s]+)/i, 260),
  };
}

function extractDueDate(payload: JsonRecord) {
  const keys = [
    "deadline",
    "due_date",
    "duedate",
    "customer_due_date",
    "customerDueDate",
    "supplier_due_date",
    "supplierDueDate",
    "requested_delivery_date",
    "requestedDeliveryDate",
    "deliveryDateIso",
    "delivery_date",
    "deliveryDate",
    "lieferdatum",
    "liefertermin",
    "wunschdatum",
    "benoetigt_bis",
    "needed_by",
    "estimated_delivery_date",
    "estimatedDeliveryDate",
  ];
  const direct =
    recordString(payload, keys, 120) ||
    recordString(jsonRecord(payload.order), keys, 120) ||
    nestedString(payload, ["delivery", "requestedDate"], 120) ||
    nestedString(payload, ["delivery", "date"], 120) ||
    nestedString(payload, ["shipping", "requestedDate"], 120);
  const noteValue = noteAttributeValue(payload, keys);
  const due = normalizeDateOnly(direct || noteValue);
  return {
    date: due,
    source: due ? (direct ? "payload" : "shopify_note_attribute") : null,
    note: due ? cleanText(direct || noteValue, 200) : null,
  };
}

function customerNameFromParts(parts: Array<unknown>) {
  const values = parts.map((part) => cleanText(part, 120)).filter(Boolean);
  const fullName = values.find((value) => /\s/.test(value));
  if (fullName) return fullName;
  const uniqueParts = [...new Set(values.map((value) => value.trim()).filter(Boolean))];
  const text = uniqueParts.join(" ").trim();
  return text || null;
}

function firstImageUrlFromValue(value: unknown, depth = 0): string | null {
  if (depth > 5) return null;
  if (typeof value === "string") {
    const text = nullableText(value, 1000);
    if (text && /^https?:\/\//i.test(text) && /\.(?:avif|gif|jpe?g|png|webp)(?:[?#].*)?$/i.test(text)) return text;
    return null;
  }
  if (Array.isArray(value)) {
    for (const entry of value) {
      const image = firstImageUrlFromValue(entry, depth + 1);
      if (image) return image;
    }
    return null;
  }
  const record = jsonRecord(value);
  if (!Object.keys(record).length) return null;
  const direct = recordString(record, [
    "imageUrl",
    "image_url",
    "sourceUrl",
    "source_url",
    "localUrl",
    "local_url",
    "previewUrl",
    "preview_url",
    "posterUrl",
    "poster_url",
    "previewVideoPosterUrl",
    "src",
    "url",
  ], 1000);
  if (direct && /^https?:\/\//i.test(direct) && !/\.pdf(?:[?#].*)?$/i.test(direct)) return direct;
  for (const key of ["image", "images", "mockups", "media", "preview", "thumbnail", "asset", "file"]) {
    const image = firstImageUrlFromValue(record[key], depth + 1);
    if (image) return image;
  }
  return null;
}

function selectedImageFromOfferItem(item: JsonRecord) {
  // Never stamp a generic offer-level thumbnail onto every line item. The
  // Approved Design workflow must be able to distinguish the purchased item.
  return firstImageUrlFromValue(item);
}

function selectedImageFromOfferPayload(payload: JsonRecord) {
  const media = jsonRecord(payload.media);
  const mockups = arrayRecords(media.mockups);
  return (
    recordString(mockups[0] || {}, ["url", "sourceUrl", "localUrl"], 1000) ||
    recordString(media, ["posterUrl", "previewVideoPosterUrl"], 1000) ||
    firstImageUrlFromValue(payload.images) ||
    firstImageUrlFromValue(jsonRecord(payload.offer).images) ||
    firstImageUrlFromValue(payload.lineItems) ||
    firstImageUrlFromValue(media)
  );
}

function parseOfferCompletedPayload(payload: JsonRecord): SupplierSalePayloadParseResult | null {
  if (recordString(payload, ["source"]) !== "neontrip-offers" || recordString(payload, ["event"]) !== "offer.completed") return null;

  const offer = jsonRecord(payload.offer);
  const customer = jsonRecord(payload.customer);
  const totals = jsonRecord(payload.totals);
  const lineItems = arrayRecords(payload.lineItems).map((item, index): SupplierLineItemInput => ({
    lineItemKey: recordString(item, ["id"], 120) || `offer-line:${index + 1}`,
    title: recordString(item, ["title"], 500) || "Angebotsposition",
    sku: recordString(item, ["sku"], 120),
    variantTitle: recordString(item, ["variantTitle"], 500),
    quantity: numericValue(item.quantity) || numericValue(item.normalizedQuantity) || 1,
    productType: recordString(item, ["section"], 120),
    imageUrl: selectedImageFromOfferItem(item),
    section: recordString(item, ["section"], 120),
    description: recordString(item, ["description"], 4000),
    rawLineItem: item,
  }));

  const due = extractDueDate(payload);
  const offerId = recordString(offer, ["id"], 160);
  const idempotencyKey = recordString(payload, ["idempotencyKey"], 260);
  const saleKey = offerId ? `offer:${offerId}` : idempotencyKey || `offer-payload:${hashPayload(payload)}`;
  const totalGross = numericValue(totals.totalGross);
  const subtotalNet = numericValue(totals.subtotalNet);

  return {
    warnings: due.date ? [] : ["Kein Lieferdatum im Angebots-Payload gefunden."],
    sale: {
      saleKey,
      source: "neontrip-offers",
      shopifyOrderId: recordString(payload, ["shopifyOrderId", "orderId"], 120),
      shopifyOrderName: recordString(payload, ["shopifyOrderName", "orderName"], 120),
      shopifyOrderUrl: recordString(payload, ["shopifyOrderUrl", "orderUrl"], 1000),
      shopifyPaymentStatus: recordString(payload, ["financial_status", "financialStatus", "paymentStatus"], 80) || "unknown",
      offerId,
      offerNumber: recordString(offer, ["offerNumber"], 120),
      documentReference: recordString(offer, ["documentReference"], 160),
      offerPublicUrl: recordString(offer, ["publicUrl"], 1000),
      finalPdfUrl: recordString(offer, ["finalPdfUrl"], 1000),
      trelloCardId: recordString(offer, ["trelloCardId"], 160),
      requestId: recordString(offer, ["requestId", "nerdyFormsId"], 160),
      customerName: customerNameFromParts([
        customer.firstName,
        customer.lastName,
        customer.signerName,
        jsonRecord(payload.billingAddress).name,
        jsonRecord(payload.deliveryAddress).name,
      ]),
      customerEmail: recordString(customer, ["email", "signerEmail"], 260),
      customerPhone: recordString(customer, ["phone"], 120),
      customerCompany: recordString(customer, ["company"], 260),
      currency: recordString(offer, ["currency"], 12) || "EUR",
      subtotalPrice: subtotalNet,
      totalPrice: totalGross,
      customerDueDate: due.date,
      supplierDueDate: due.date,
      dueDateSource: due.source,
      dueDateNote: due.note,
      productSummary: lineItems.map((item) => cleanText(item.title, 120)).filter(Boolean).slice(0, 3).join(", ") || null,
      primaryImageUrl: selectedImageFromOfferPayload(payload),
      rawShopify: {},
      offerSnapshot: payload,
      metadata: {
        source_event: "offer.completed",
        accepted_at: recordString(offer, ["acceptedAt"], 80),
        signed_at: recordString(offer, ["signedAt"], 80),
        tax_exempt: Boolean(totals.taxExempt),
        payment_link: paymentLinkFromPayload(payload),
        post_order_review: jsonRecord(payload.postOrderReview),
      },
      idempotencyKey,
      lineItems,
    },
  };
}

function lineItemImage(item: JsonRecord) {
  return (
    nestedString(item, ["image", "src"], 1000) ||
    nestedString(item, ["image", "url"], 1000) ||
    nestedString(item, ["variant", "image", "src"], 1000) ||
    nestedString(item, ["variant", "image", "url"], 1000) ||
    recordString(item, ["image_url", "imageUrl"], 1000)
  );
}

function parseShopifyOrderPayload(payload: JsonRecord): SupplierSalePayloadParseResult {
  const order = jsonRecord(payload.order);
  const source = Object.keys(order).length ? order : payload;
  const lineItems = [
    ...arrayRecords(source.line_items),
    ...arrayRecords(source.lineItems),
  ].map((item, index): SupplierLineItemInput => ({
    lineItemKey: recordString(item, ["id", "admin_graphql_api_id", "lineItemKey"], 180) || `shopify-line:${index + 1}`,
    title: recordString(item, ["title", "name"], 500) || "Shopify-Position",
    sku: recordString(item, ["sku"], 120),
    variantTitle: recordString(item, ["variant_title", "variantTitle"], 500),
    quantity: numericValue(item.quantity) || 1,
    productType: recordString(item, ["product_type", "productType"], 160),
    imageUrl: lineItemImage(item),
    description: [
      recordString(item, ["name"], 500),
      recordString(item, ["vendor"], 160),
      JSON.stringify(item.properties || item.customAttributes || []),
    ].filter(Boolean).join(" "),
    rawLineItem: item,
  }));

  const due = extractDueDate(source);
  const shopifyOrderId = recordString(source, ["id", "order_id", "shopify_order_id"], 160);
  const shopifyGraphqlId = recordString(source, ["admin_graphql_api_id", "adminGraphqlApiId"], 260);
  const shopifyOrderName = recordString(source, ["name", "order_number", "shopify_order_number", "shopify_order_name"], 160);
  const customer = jsonRecord(source.customer);
  const billing = jsonRecord(source.billing_address || source.billingAddress);
  const shipping = jsonRecord(source.shipping_address || source.shippingAddress);
  const references = shopifyOfferReferences(source);
  const saleKey = shopifyOrderId || shopifyGraphqlId || shopifyOrderName
    ? `shopify:order:${shopifyOrderId || shopifyGraphqlId || shopifyOrderName}`
    : `shopify-payload:${hashPayload(payload)}`;

  return {
    warnings: due.date ? [] : ["Kein Lieferdatum im Shopify-Payload gefunden."],
    sale: {
      saleKey,
      source: "shopify",
      shopifyOrderId: shopifyOrderId || shopifyGraphqlId,
      shopifyOrderName,
      shopifyOrderUrl: recordString(source, ["admin_url", "adminUrl", "order_status_url", "orderStatusUrl"], 1000),
      shopifyPaymentStatus: recordString(source, ["financial_status", "financialStatus", "payment_status", "paymentStatus"], 80) || "unknown",
      offerId: recordString(source, ["offer_id", "offerId", "quote_id", "quoteId"], 160) || references.offerId,
      offerNumber: recordString(source, ["offer_number", "offerNumber", "quote_number", "quoteNumber"], 120) || references.offerNumber,
      documentReference: recordString(source, ["document_reference", "documentReference"], 160),
      offerPublicUrl: recordString(source, ["offer_public_url", "offerPublicUrl"], 1000) || references.offerPublicUrl,
      finalPdfUrl: recordString(source, ["final_pdf_url", "finalPdfUrl"], 1000) || references.finalPdfUrl,
      trelloCardId: recordString(source, ["trello_card_id", "trelloCardId"], 160) || references.trelloCardId,
      requestId: recordString(source, ["request_id", "requestId", "nerdy_forms_id", "nerdyforms_id", "Nerdy-Forms_ID"], 160) || references.requestId,
      customerName:
        recordString(source, ["customer_name", "customerName"], 260) ||
        customerNameFromParts([customer.first_name, customer.firstName, customer.last_name, customer.lastName]) ||
        recordString(billing, ["name"], 260) ||
        recordString(shipping, ["name"], 260),
      customerEmail:
        recordString(source, ["email", "contact_email", "customer_email", "customerEmail"], 260) ||
        recordString(customer, ["email"], 260) ||
        recordString(billing, ["email"], 260) ||
        recordString(shipping, ["email"], 260),
      customerPhone:
        recordString(source, ["phone", "customer_phone", "customerPhone"], 120) ||
        recordString(customer, ["phone"], 120) ||
        recordString(billing, ["phone"], 120) ||
        recordString(shipping, ["phone"], 120),
      customerCompany: recordString(source, ["customer_company", "customerCompany"], 260) || recordString(billing, ["company"], 260) || recordString(shipping, ["company"], 260),
      currency: recordString(source, ["currency", "currency_code", "currencyCode"], 12) || "EUR",
      subtotalPrice: numericValue(source.subtotal_price || source.current_subtotal_price || source.subtotalPrice),
      totalPrice: numericValue(source.total_price || source.current_total_price || source.totalPrice),
      customerDueDate: due.date,
      supplierDueDate: due.date,
      dueDateSource: due.source,
      dueDateNote: due.note,
      productSummary: lineItems.map((item) => cleanText(item.title, 120)).filter(Boolean).slice(0, 3).join(", ") || null,
      primaryImageUrl: lineItems.map((item) => nullableText(item.imageUrl, 1000)).find(Boolean) || null,
      rawShopify: source,
      offerSnapshot: {},
      metadata: {
        source_event: recordString(payload, ["event"], 120) || "shopify_order",
        payment_link: paymentLinkFromPayload(source),
        admin_graphql_api_id: shopifyGraphqlId,
        fulfillment_status: shopifyFulfillmentStatusFromPayload(source) || null,
        shopify_cancelled_at: shopifyCancellationFromPayload(source).cancelledAt,
        shopify_cancel_reason: shopifyCancellationFromPayload(source).cancelReason,
        idempotency_key: references.idempotencyKey,
      },
      idempotencyKey: recordString(payload, ["idempotencyKey", "idempotency_key"], 260) || recordString(source, ["idempotencyKey", "idempotency_key"], 260) || references.idempotencyKey,
      lineItems,
    },
  };
}

export function buildSupplierSaleInputFromPayload(payload: unknown): SupplierSalePayloadParseResult {
  const record = jsonRecord(payload);
  if (!Object.keys(record).length) {
    throw new QuoteValidationError("Sale-Payload fehlt.", ["Sale-Payload fehlt."], 422);
  }
  const offerCompleted = parseOfferCompletedPayload(record);
  if (offerCompleted) return offerCompleted;
  if (recordString(record, ["source"]) === "neontrip-offers") {
    throw new QuoteValidationError(
      "Nur offer.completed Events koennen als Produktion importiert werden.",
      ["Unsupported neontrip-offers event."],
      422,
    );
  }
  return parseShopifyOrderPayload(record);
}

function itemDetailLine(label: string, value: unknown, maxLength = 220) {
  const text = nullableText(value, maxLength);
  return text ? `${label}: ${text}` : null;
}

function optionDetailLines(value: unknown) {
  const records = arrayRecords(value);
  return records.map((entry) => {
    const name = recordString(entry, ["name", "label", "title", "key"], 80);
    const optionValue = recordString(entry, ["value", "text", "selected", "option"], 180);
    if (!name && !optionValue) return null;
    return name && optionValue ? `${name}: ${optionValue}` : name || optionValue;
  }).filter((line): line is string => Boolean(line));
}

const SUPPLIER_PRODUCTION_LABELS: Record<string, string> = {
  produktart: "Product Type",
  producttype: "Product Type",
  schildart: "Product Type",
  groesse: "Size",
  grosse: "Size",
  size: "Size",
  breite: "Size",
  width: "Size",
  farbe: "Color",
  color: "Color",
  leuchtfarbe: "Color",
  lightcolor: "Color",
  einsatzort: "Use",
  einsatzbereich: "Use",
  indooroutdoor: "Use",
  nutzung: "Use",
  use: "Use",
  outdoor: "Use",
  rueckwand: "Backboard",
  ruckwand: "Backboard",
  rueckplatte: "Backboard",
  ruckplatte: "Backboard",
  backboard: "Backboard",
  hintergrund: "Backboard",
  backing: "Backboard",
  zuschnitt: "Cut",
  cut: "Cut",
  cuttype: "Cut",
  hintergrundzuschnitt: "Cut",
  schriftart: "Font",
  font: "Font",
  text: "Text",
  beleuchtungsart: "Lighting",
  lighting: "Lighting",
  klebeset: "Adhesive mounting kit",
  adhesivemountingkit: "Adhesive mounting kit",
  haengeset: "Hanging set",
  hangeset: "Hanging set",
  hangingset: "Hanging set",
  hangingkit: "Hanging set",
  stromstecker: "Power plug",
  powerplug: "Power plug",
  countryplug: "Power plug",
  adhesivecommandstrips: "Adhesive mounting kit",
  montage: "Mounting",
  mounting: "Mounting",
  wallmount: "Wall mount",
  material: "Material",
  inklusive: "Included",
  included: "Included",
  oberflaechegehaeusefarbe: "Surface color",
  oberflachegehausefarbe: "Surface color",
  surfacecolor: "Surface color",
  acryliccolor: "Backboard color",
  uv: "UV print",
  waterproof: "Waterproof",
  waterproofwaterproofpowersupply: "Waterproof",
  remote: "Remote",
  kabelabgang: "Cable Position",
  cableexit: "Cable Position",
  cableposition: "Cable Position",
  kabelfarbe: "Cable color",
  cablecolor: "Cable color",
};

const SUPPLIER_PRODUCTION_IGNORED_LABELS = new Set([
  "bereich",
  "variante",
  "variant",
  "sku",
  "price",
  "preis",
  "sonderangebot",
  "style",
  "hoehe",
  "hohe",
  "height",
]);


function productionTypeForItem(row: SupplierSaleItemRow) {
  const raw = jsonRecord(row.raw_line_item);
  const explicitType = supplierProductionKey(nullableText(row.product_type, 160) || "");
  const explicitTitle = supplierProductionKey(nullableText(row.title, 160) || "");
  if (
    ["leuchtschilddesign", "leuchtschilder", "productionitem", "product"].includes(explicitType) &&
    ["leuchtschilddesign", "leuchtschild", "schild", "product"].includes(explicitTitle)
  ) return "Production item";
  const text = searchableSignalText([
    row.title,
    row.product_type,
    row.variant_title,
    raw.description,
    raw.properties,
    raw.options,
  ]);
  const is3d = /\b3d\b|3d[- ]?buchstaben|profilbuchstaben/.test(text);
  if (is3d && /backlit|rueckbeleuchtet|ruckbeleuchtet|hinterleuchtet|halo[- ]?lit/.test(text)) return "3D Backlit";
  if (is3d && /frontlit|frontbeleuchtet|vorderseitig beleuchtet/.test(text)) return "3D Frontlit";
  if (/non[- ]?lit|unbeleuchtet|nicht beleuchtet|ohne beleuchtung/.test(text)) return "Non-Lit";
  if (/led[- ]?neon|neon[- ]?flex|neonschild|neon schriftzug|\bneon\b/.test(text)) return "LED Neon Flex";
  if (/led[- ]?leuchtschild|leuchtschild/.test(text)) return "LED Sign";
  if (/light[- ]?box|leuchtkasten|acrylbox/.test(text)) return "Light Box";
  return nullableText(row.product_type, 160) || nullableText(row.title, 160) || "Production item";
}

function descriptionDetailLines(value: unknown) {
  const text = nullableText(value, 4000);
  if (!text) return [];
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.includes(":"));
}

function embeddedDescriptionDetailLines(value: unknown) {
  return arrayRecords(value).flatMap((entry) => {
    const name = supplierProductionKey(recordString(entry, ["name", "label", "title", "key"], 80) || "");
    if (!["beschreibung", "description", "details"].includes(name)) return [];
    return descriptionDetailLines(entry.value ?? entry.text ?? entry.selected ?? entry.option);
  });
}

function normalizeSupplierProductionDetails(row: SupplierSaleItemRow, details: string[]) {
  const normalized = new Map<string, string>();
  normalized.set("Product Type", productionTypeForItem(row));
  for (const detail of details) {
    const [rawLabel, ...rest] = detail.split(":");
    const rawValue = rest.join(":").trim();
    const key = supplierProductionKey(rawLabel || "");
    if (!rawValue || key.startsWith("_") || SUPPLIER_PRODUCTION_IGNORED_LABELS.has(key)) continue;
    const label = SUPPLIER_PRODUCTION_LABELS[key];
    if (!label || label === "Product Type") continue;
    const value = supplierProductionValue(label, rawValue);
    if (!value) continue;
    normalized.set(label, value);
  }
  return [...normalized.entries()].map(([label, value]) => `${label}: ${value}`);
}

function itemSelectionDetails(row: SupplierSaleItemRow) {
  const raw = jsonRecord(row.raw_line_item);
  const details = [
    itemDetailLine("Bereich", row.product_type || raw.section || raw.category),
    itemDetailLine("Variante", row.variant_title || raw.variantTitle),
    itemDetailLine("SKU", row.sku || raw.sku),
    itemDetailLine("Groesse", raw.size || raw.format || raw.dimensions),
    itemDetailLine("Breite", raw.width),
    itemDetailLine("Hoehe", raw.height),
    itemDetailLine("Farbe", raw.color || raw.lightColor || raw.ledColor),
    itemDetailLine("Zuschnitt", raw.cut || raw.cutType || raw.contourCut || raw.shape || raw.form),
    itemDetailLine("Rueckwand", raw.backboard || raw.backing || raw.acrylic),
    itemDetailLine("Montage", raw.mounting || raw.installation),
    itemDetailLine("Outdoor", raw.outdoor),
    ...optionDetailLines(raw.options),
    ...optionDetailLines(raw.properties),
    ...optionDetailLines(raw.selectedOptions),
    ...embeddedDescriptionDetailLines(raw.options),
    ...embeddedDescriptionDetailLines(raw.properties),
    ...embeddedDescriptionDetailLines(raw.selectedOptions),
    ...descriptionDetailLines(raw.description),
  ].filter((line): line is string => Boolean(line));

  return normalizeSupplierProductionDetails(row, [...new Set(details)]);
}

function mapItem(row: SupplierSaleItemRow): SupplierSaleItem {
  const raw = jsonRecord(row.raw_line_item);
  const rawItemImage = firstImageUrlFromValue(raw);
  return {
    id: row.id,
    saleId: row.sale_id,
    lineItemKey: row.line_item_key,
    title: row.title,
    sku: row.sku,
    variantTitle: row.variant_title,
    description: recordString(raw, ["description", "summary", "details"], 1000),
    selectionDetails: itemSelectionDetails(row),
    quantity: Number(row.quantity || 1),
    productType: row.product_type,
    imageUrl: row.image_url,
    imageIsItemSpecific: Boolean(row.image_url && rawItemImage && safeApprovedDesignUrl(row.image_url) === safeApprovedDesignUrl(rawItemImage)),
    requiresQuentin: Boolean(row.requires_quentin),
    ruleReasons: row.rule_reasons || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapEvent(row: SupplierSaleEventRow): SupplierSaleEvent {
  return {
    id: row.id,
    saleId: row.sale_id,
    eventType: row.event_type,
    actor: row.actor,
    idempotencyKey: row.idempotency_key,
    payload: row.payload || {},
    createdAt: row.created_at,
  };
}

function mapOrderConfirmationEmailState(metadata: JsonRecord): SupplierOrderConfirmationEmailState | null {
  const raw = jsonRecord(metadata.order_confirmation_email);
  const status = cleanText(raw.status, 40) as SupplierOrderConfirmationEmailStatus;
  if (!["sent", "failed", "skipped"].includes(status)) return null;
  return {
    status,
    recipientEmail: lowerNullable(raw.recipient_email ?? raw.recipientEmail, 260),
    requestedAt: nullableText(raw.requested_at ?? raw.requestedAt, 80),
    sentAt: nullableText(raw.sent_at ?? raw.sentAt, 80),
    requestedBy: nullableText(raw.requested_by ?? raw.requestedBy, 120),
    providerMessageId: nullableText(raw.provider_message_id ?? raw.providerMessageId, 260),
    error: nullableText(raw.error, 1000),
  };
}

function paymentLinkFromSaleRow(row: SupplierSaleRow, latestEvent: SupplierSaleEvent | null) {
  return (
    nullableText(row.metadata?.payment_link, 1000) ||
    nullableText(row.metadata?.paymentLink, 1000) ||
    nullableText(latestEvent?.payload?.payment_link, 1000) ||
    nullableText(latestEvent?.payload?.paymentLink, 1000) ||
    paymentLinkFromPayload(row.raw_shopify || {}) ||
    paymentLinkFromPayload(jsonRecord(row.raw_shopify?.order)) ||
    paymentLinkFromPayload(row.offer_snapshot || {}) ||
    paymentLinkFromPayload(jsonRecord(row.offer_snapshot?.order)) ||
    paymentLinkFromPayload(jsonRecord(row.offer_snapshot?.shopifyOrder)) ||
    null
  );
}

function postOrderReviewFromRow(row: SupplierSaleRow): SupplierSalePostOrderReview {
  const metadataReview = jsonRecord(row.metadata?.post_order_review);
  const snapshotReview = jsonRecord(row.offer_snapshot?.postOrderReview);
  const review = Object.keys(metadataReview).length ? metadataReview : snapshotReview;
  const signedAt = nullableText(review.signedAt, 80);
  const expiresAt = nullableText(review.expiresAt, 80);
  const changeRequestedAt = nullableText(review.changeRequestedAt, 80);
  const reviewedAt = nullableText(review.reviewedAt, 80);
  const reviewedBy = nullableText(review.reviewedBy, 120);
  const reviewNote = nullableText(review.reviewNote, 1000);
  const message = nullableText(review.message, 2000);
  const eventId = nullableText(review.eventId, 160);
  const rawStatus = nullableText(review.status, 60);
  const expiresMs = expiresAt ? new Date(expiresAt).getTime() : NaN;
  const status: SupplierSalePostOrderReview["status"] =
    rawStatus === "closed"
      ? "closed"
      : rawStatus === "change_requested" || Boolean(message || changeRequestedAt)
      ? "change_requested"
      : Number.isFinite(expiresMs)
        ? Date.now() < expiresMs ? "open" : "closed"
        : rawStatus === "open" || rawStatus === "closed"
          ? rawStatus
          : "unknown";

  return { status, signedAt, expiresAt, changeRequestedAt, reviewedAt, reviewedBy, reviewNote, message, eventId };
}

function priorPaidCustomerFromRow(row: SupplierSaleRow): SupplierSalePriorPaidCustomer {
  const marker = jsonRecord(row.metadata?.prior_paid_customer);
  const paidOrderCount = Number(marker.paid_order_count || marker.paidOrderCount || 0);
  const matchBasis = nullableText(marker.match_basis || marker.matchBasis, 40);
  return {
    hasPriorPaidOrder: Boolean(marker.has_prior_paid_order || marker.hasPriorPaidOrder),
    paidOrderCount: Number.isFinite(paidOrderCount) ? paidOrderCount : 0,
    lastPaidAt: nullableText(marker.last_paid_at || marker.lastPaidAt, 80),
    lastPaidOrderName: nullableText(marker.last_paid_order_name || marker.lastPaidOrderName, 120),
    lastPaidOrderUrl: nullableText(marker.last_paid_order_url || marker.lastPaidOrderUrl, 1000),
    matchBasis: matchBasis === "exact_email" || matchBasis === "company_domain" || matchBasis === "customer_name" ? matchBasis : null,
  };
}

const QUENTIN_NEON_BOARD_URL = "https://trello.com/b/9QNAfkv4/quentin-neon-signs";
const QUENTIN_NEON_BOARD_ID = "62bae9b97705e7419ed64593";

function trelloCardUrlFromId(value: unknown) {
  const cardId = trelloCardIdFromValue(value);
  return cardId ? `https://trello.com/c/${encodeURIComponent(cardId)}` : null;
}

function supplierSaleTrelloSearchUrl(row: SupplierSaleRow) {
  const query = nullableText(
    row.request_id ||
      row.customer_name ||
      row.shopify_order_name ||
      row.offer_number ||
      row.document_reference ||
      row.offer_id ||
      row.sale_key,
    180,
  );
  if (!query) return QUENTIN_NEON_BOARD_URL;
  return `https://trello.com/search?q=${encodeURIComponent(`${query} board:${QUENTIN_NEON_BOARD_ID}`)}`;
}

function normalizeTrelloMatchText(value: unknown) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function exactTrelloPhrase(haystack: string, value: unknown) {
  const phrase = normalizeTrelloMatchText(value);
  return phrase.length >= 3 && ` ${haystack} `.includes(` ${phrase} `);
}

function trelloCardTimestamp(card: TrelloBoardSearchCard) {
  const timestamp = card.dateLastActivity ? new Date(card.dateLastActivity).getTime() : NaN;
  return Number.isFinite(timestamp) ? timestamp : 0;
}

function trelloCardSearchableText(card: TrelloBoardSearchCard) {
  return normalizeTrelloMatchText([
    card.name,
    card.desc,
    ...card.customFieldValues,
  ].join(" "));
}

function trelloCandidate(card: TrelloBoardSearchCard, matchBasis: SupplierSaleTrelloCandidate["matchBasis"]): SupplierSaleTrelloCandidate {
  return {
    cardId: card.id,
    cardUrl: `https://trello.com/c/${card.id}`,
    cardName: card.name || "Quentin-Karte",
    lastActivity: card.dateLastActivity || null,
    matchBasis,
  };
}

function trelloBoardSearchCardFromFullCard(card: Awaited<ReturnType<typeof getTrelloCard>>): TrelloBoardSearchCard {
  return {
    id: card.id,
    name: String(card.name || ""),
    desc: String(card.desc || ""),
    idBoard: String(card.idBoard || ""),
    url: `https://trello.com/c/${card.id}`,
    closed: Boolean(card.closed),
    dateLastActivity: card.createdAt || null,
    customFieldValues: Object.values(card.customFields || {}).map((value) => String(value || "")),
  };
}

async function directQuentinTrelloCandidates(row: SupplierSaleRow, signal?: AbortSignal) {
  const searches: Array<{ query: string; basis: SupplierSaleTrelloCandidate["matchBasis"] }> = [];
  const requestId = nullableText(row.request_id, 180);
  const customerName = nullableText(row.customer_name, 180);
  const orderName = nullableText(row.shopify_order_name, 180);
  if (orderName) searches.push({ query: orderName, basis: "order_number" });
  if (requestId) searches.push({ query: requestId, basis: "request_id" });
  if (customerName) searches.push({ query: customerName, basis: "customer_name" });

  for (const search of searches) {
    const searchResults = await searchTrelloCards(search.query, [QUENTIN_NEON_BOARD_ID], signal).catch(() => []);
    const cards = (await Promise.all(
      searchResults
        .filter((card) => card.idBoard === QUENTIN_NEON_BOARD_ID)
        .map((card) => getTrelloCard(card.id, signal).catch(() => null)),
    ))
      .filter((card): card is Awaited<ReturnType<typeof getTrelloCard>> => Boolean(card))
      .map(trelloBoardSearchCardFromFullCard);
    const exactMatches = supplierSaleQuentinTrelloCandidates(
      { ...row, shopify_order_name: search.basis === "order_number" ? orderName : null,
        request_id: search.basis === "request_id" ? requestId : null,
        customer_name: search.basis === "customer_name" ? customerName : null },
      cards,
    );
    if (exactMatches.length) return exactMatches;
  }
  return [] as SupplierSaleTrelloCandidate[];
}

export function supplierSaleQuentinTrelloCandidates(
  row: SupplierSaleRow,
  cards: TrelloBoardSearchCard[],
): SupplierSaleTrelloCandidate[] {
  const boardCards = cards.filter((card) => !card.closed && card.idBoard === QUENTIN_NEON_BOARD_ID);
  const orderName = normalizeTrelloMatchText(row.shopify_order_name);
  const orderMatches = orderName
    ? boardCards.filter(card => exactTrelloPhrase(normalizeTrelloMatchText(card.name), orderName)) : [];
  const requestId = normalizeTrelloMatchText(row.request_id);
  const requestMatches = requestId.length >= 3
    ? boardCards.filter((card) => exactTrelloPhrase(trelloCardSearchableText(card), requestId))
    : [];

  let matchBasis: SupplierSaleTrelloCandidate["matchBasis"] = orderMatches.length ? "order_number" : "request_id";
  let matches = orderMatches.length ? orderMatches : requestMatches;
  if (!matches.length) {
    const customerName = normalizeTrelloMatchText(row.customer_name);
    const nameParts = customerName.split(" ").filter(Boolean);
    if (nameParts.length >= 2) {
      const forward = nameParts.join(" ");
      const reverse = [...nameParts].reverse().join(" ");
      matches = boardCards.filter((card) => {
        const searchable = trelloCardSearchableText(card);
        return exactTrelloPhrase(searchable, forward) || exactTrelloPhrase(searchable, reverse);
      });
    }
    matchBasis = "customer_name";
  }

  return matches
    .sort((left, right) => trelloCardTimestamp(right) - trelloCardTimestamp(left))
    .map((card) => trelloCandidate(card, matchBasis));
}

function uniqueBestQuentinCard(row: SupplierSaleRow, cards: TrelloBoardSearchCard[]) {
  const boardCards = cards.filter((card) => !card.closed && card.idBoard === QUENTIN_NEON_BOARD_ID);
  const knownIds = [row.quentin_trello_card_id, row.supplier_trello_card_id, row.trello_card_id]
    .map(trelloCardIdFromValue)
    .filter((cardId): cardId is string => Boolean(cardId));
  for (const cardId of knownIds) {
    const exact = boardCards.find((card) => card.id === cardId);
    if (exact) return exact;
  }

  const candidates = supplierSaleQuentinTrelloCandidates(row, boardCards);
  if (candidates.length !== 1) return null;
  return boardCards.find((card) => card.id === candidates[0]?.cardId) || null;
}

export function enrichSupplierSalesFromQuentinBoard(
  saleRows: SupplierSaleRow[],
  cards: TrelloBoardSearchCard[],
) {
  return saleRows.map((row) => {
    const card = uniqueBestQuentinCard(row, cards);
    if (!card) return row;
    return {
      ...row,
      quentin_trello_card_id: card.id,
      quentin_trello_card_url: `https://trello.com/c/${card.id}`,
    };
  });
}

function selectedPrioritizedDeliveryTitles(row: SupplierSaleRow): string[] {
  // Imported offer lineItems are the accepted selection, unlike free text or offer alternatives.
  const lines = Array.isArray(row.offer_snapshot.lineItems) ? row.offer_snapshot.lineItems : [];
  return lines.flatMap(value => {
    const line = jsonRecord(value);
    const title = String(line.title || "");
    return line.selected !== false && line.selectedFinal !== false && Number(line.quantity) > 0
      && /^(versand|lieferung|delivery|shipping)$/i.test(String(line.section || ""))
      && isPrioritizedDeliveryTitle(title) ? [title] : [];
  });
}

function supplierSaleHasRushSignal(row: SupplierSaleRow, items: SupplierSaleItem[] = []) {
  if (selectedPrioritizedDeliveryTitles(row).length) return true;
  const rowText = searchableSignalText([
    row.product_summary,
    row.due_date_note,
    row.metadata,
    row.raw_shopify,
    row.offer_snapshot,
  ]);
  if (hasRushOrderSignal(rowText)) return true;
  return items.some((item) =>
    hasRushOrderSignal(searchableSignalText([
      item.title,
      item.variantTitle,
      item.sku,
      item.productType,
      item.ruleReasons,
    ])),
  );
}

function supplierSaleRushDetails(row: SupplierSaleRow, items: SupplierSaleItem[] = []) {
  const prioritizedTitles = selectedPrioritizedDeliveryTitles(row);
  const text = searchableSignalText([
    row.product_summary,
    row.due_date_note,
    row.metadata,
    row.raw_shopify,
    row.offer_snapshot,
    ...items.flatMap((item) => [item.title, item.variantTitle, item.productType, item.description, item.selectionDetails]),
  ]);
  if (!prioritizedTitles.length && !hasRushOrderSignal(text)) return null;

  const rawDelivery = jsonRecord(row.raw_shopify.delivery);
  const offerDelivery = jsonRecord(row.offer_snapshot.delivery);
  const explicitDays = [
    rawDelivery.requestedDays,
    rawDelivery.days,
    offerDelivery.requestedDays,
    offerDelivery.days,
    row.metadata.requested_days,
    row.metadata.requestedDays,
    row.metadata.delivery_days,
    row.metadata.deliveryDays,
  ]
    .map(numericValue)
    .find((value): value is number => Boolean(value && value > 0 && value <= 120));
  const textDays = text.match(/(?:express|eilauftrag|eilproduktion|rush|urgent)[^0-9]{0,50}(\d{1,3})\s*(?:werk(?:tags?|tage)|arbeits(?:tags?|tage)|tage|days?)/i);
  const prioritizedDays = prioritizedTitles.join(" ").match(/(\d{1,3})\s*(?:werktage|arbeitstage|tage|days?)\b/i);
  const parsedTextDays = prioritizedDays ? Number(prioritizedDays[1]) : textDays ? Number(textDays[1]) : null;
  const serviceDays = explicitDays || (parsedTextDays && parsedTextDays > 0 && parsedTextDays <= 120 ? parsedTextDays : null);
  const orderedAt =
    nullableText(row.raw_shopify.created_at, 80) ||
    nullableText(row.raw_shopify.processed_at, 80) ||
    nullableText(row.offer_snapshot.acceptedAt, 80) ||
    nullableText(row.offer_snapshot.signedAt, 80) ||
    row.created_at;
  return {
    label: prioritizedTitles.length || /\bexpress\b/.test(text) ? "Express" as const : "Eilauftrag" as const,
    serviceDays,
    orderedAt,
    deliveryDate: row.customer_due_date || row.supplier_due_date,
  };
}

function supplierSaleOrderPlacedAt(row: SupplierSaleRow) {
  const metadata = jsonRecord(row.metadata);
  const rawOrder = jsonRecord(row.raw_shopify.order);
  const snapshotOrder = jsonRecord(row.offer_snapshot.order);
  const snapshotOffer = jsonRecord(row.offer_snapshot.offer);
  return (
    nullableText(row.raw_shopify.created_at ?? row.raw_shopify.createdAt, 80) ||
    nullableText(row.raw_shopify.processed_at ?? row.raw_shopify.processedAt, 80) ||
    nullableText(rawOrder.created_at ?? rawOrder.createdAt, 80) ||
    nullableText(rawOrder.processed_at ?? rawOrder.processedAt, 80) ||
    nullableText(metadata.accepted_at ?? metadata.acceptedAt, 80) ||
    nullableText(metadata.signed_at ?? metadata.signedAt, 80) ||
    nullableText(row.offer_snapshot.acceptedAt ?? row.offer_snapshot.accepted_at, 80) ||
    nullableText(row.offer_snapshot.signedAt ?? row.offer_snapshot.signed_at, 80) ||
    nullableText(snapshotOffer.acceptedAt ?? snapshotOffer.accepted_at, 80) ||
    nullableText(snapshotOffer.signedAt ?? snapshotOffer.signed_at, 80) ||
    nullableText(snapshotOrder.created_at ?? snapshotOrder.createdAt, 80) ||
    row.created_at
  );
}

function mapSale(row: SupplierSaleRow, items: SupplierSaleItem[] = [], latestEvent: SupplierSaleEvent | null = null): SupplierSale {
  const itemImage = items.map((item) => nullableText(item.imageUrl, 1000)).find(Boolean) || null;
  const metadata = jsonRecord(row.metadata);
  return {
    id: row.id,
    saleKey: row.sale_key,
    source: row.source,
    shopifyOrderId: row.shopify_order_id,
    shopifyOrderName: row.shopify_order_name,
    shopifyOrderUrl: row.shopify_order_url,
    paymentLink: paymentLinkFromSaleRow(row, latestEvent),
    shopifyPaymentStatus: row.shopify_payment_status,
    paymentDecisionStatus: row.payment_decision_status,
    paymentDueAt: row.payment_due_at,
    lastPaymentReminderAt: row.last_payment_reminder_at,
    paymentReminderCount: Number(row.payment_reminder_count || 0),
    offerId: row.offer_id,
    offerNumber: row.offer_number,
    documentReference: row.document_reference,
    offerPublicUrl: row.offer_public_url,
    finalPdfUrl: row.final_pdf_url,
    trelloCardId: row.trello_card_id,
    sourceTrelloCardUrl: trelloCardUrlFromId(row.trello_card_id),
    quentinTrelloCardId: trelloCardIdFromValue(row.quentin_trello_card_id),
    quentinTrelloCardUrl: nullableText(row.quentin_trello_card_url, 1000),
    quentinTrelloBoardUrl: QUENTIN_NEON_BOARD_URL,
    quentinTrelloSearchUrl: supplierSaleTrelloSearchUrl(row),
    requestId: row.request_id,
    customerName: row.customer_name,
    customerEmail: row.customer_email,
    customerPhone: row.customer_phone,
    customerCompany: row.customer_company,
    currency: row.currency || "EUR",
    subtotalPrice: numericValue(row.subtotal_price),
    totalPrice: numericValue(row.total_price),
    customerDueDate: row.customer_due_date,
    supplierDueDate: row.supplier_due_date,
    dueDateSource: row.due_date_source,
    dueDateNote: row.due_date_note,
    recommendedSupplier: row.recommended_supplier,
    recommendationReasons: row.recommendation_reasons || [],
    assignedSupplier: row.assigned_supplier,
    specialSupplierName: row.special_supplier_name,
    assignmentStatus: row.assignment_status,
    assignmentNote: row.assignment_note,
    assignedAt: row.assigned_at,
    assignedBy: row.assigned_by,
    productionConfirmedAt: nullableText(metadata.production_confirmed_at, 80),
    productionReviewStatus: supplierProductionReviewStatus(metadata),
    productionPreparation: reviewPreparationStatus(metadata),
    manualTrelloHandoffAt: nullableText(jsonRecord(metadata.manual_trello_handoff).confirmed_at, 80),
    productionConfirmedBy: nullableText(metadata.production_confirmed_by, 120),
    manualShopifySupplierTagConfirmedAt: nullableText(metadata.shopify_supplier_tag_confirmed_at, 80),
    shopifyTagSyncStatus: row.shopify_tag_sync_status,
    shopifyTagValue: row.shopify_tag_value,
    shopifyTagSyncedAt: row.shopify_tag_synced_at,
    shopifyTagError: row.shopify_tag_error,
    trelloProjectionStatus: row.trello_projection_status,
    supplierTrelloCardId: row.supplier_trello_card_id,
    supplierTrelloCardUrl: row.supplier_trello_card_url,
    trelloProjectionError: row.trello_projection_error,
    taskSyncStatus: row.task_sync_status,
    activeTaskId: row.active_task_id,
    taskSyncError: row.task_sync_error,
    productSummary: row.product_summary,
    primaryImageUrl: row.primary_image_url || itemImage,
    rushOrder: supplierSaleHasRushSignal(row, items),
    rushOrderDetails: supplierSaleRushDetails(row, items),
    orderPlacedAt: supplierSaleOrderPlacedAt(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items,
    latestEvent,
    orderConfirmationEmail: mapOrderConfirmationEmailState(row.metadata || {}),
    postOrderReview: postOrderReviewFromRow(row),
    priorPaidCustomer: priorPaidCustomerFromRow(row),
    publicInstitution: detectSupplierSalePublicInstitution(row.customer_email),
  };
}

function assignmentPriority(row: SupplierSaleRow) {
  if (row.assignment_status === "ready_to_assign") return 0;
  if (row.assignment_status === "payment_open") return 1;
  if (row.assignment_status === "needs_review") return 2;
  if (row.assignment_status === "assigned") return 3;
  return 4;
}

function paidUnassignedPriority(row: SupplierSaleRow) {
  if (row.shopify_payment_status !== "paid") return false;
  if (hasExternalSupplierAssignmentSignal(row) || hasCompletedShopifyFulfillmentSignal(row)) return false;
  return !["assigned", "in_production", "completed", "canceled"].includes(row.assignment_status);
}

function hasPaidCustomerSignal(row: SupplierSaleRow) {
  return row.shopify_payment_status === "paid" || row.payment_decision_status === "paid_confirmed";
}

function priorPaidCustomerPriority(row: SupplierSaleRow) {
  if (hasPaidCustomerSignal(row)) return false;
  if (hasExternalSupplierAssignmentSignal(row) || hasCompletedShopifyFulfillmentSignal(row)) return false;
  if (["assigned", "in_production", "completed", "canceled"].includes(row.assignment_status)) return false;
  return priorPaidCustomerFromRow(row).hasPriorPaidOrder;
}

function openAssignmentPriority(row: SupplierSaleRow) {
  if (paidUnassignedPriority(row)) return 0;
  if (priorPaidCustomerPriority(row)) return 1;
  return 2;
}

function missingPaymentLinkPriority(row: SupplierSaleRow) {
  if (row.shopify_payment_status === "paid") return false;
  if (hasExternalSupplierAssignmentSignal(row) || hasCompletedShopifyFulfillmentSignal(row)) return false;
  if (["assigned", "in_production", "completed", "canceled"].includes(row.assignment_status)) return false;
  return !paymentLinkFromSaleRow(row, null);
}

function dateTimeMs(value: unknown) {
  const text = nullableText(value, 80);
  if (!text) return null;
  const timestamp = new Date(text).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function saleRecencyMs(row: SupplierSaleRow) {
  const metadata = jsonRecord(row.metadata);
  const snapshot = jsonRecord(row.offer_snapshot);
  const offer = jsonRecord(snapshot.offer);
  return (
    dateTimeMs(metadata.accepted_at) ||
    dateTimeMs(metadata.acceptedAt) ||
    dateTimeMs(metadata.signed_at) ||
    dateTimeMs(metadata.signedAt) ||
    dateTimeMs(offer.acceptedAt) ||
    dateTimeMs(offer.signedAt) ||
    dateTimeMs(snapshot.acceptedAt) ||
    dateTimeMs(snapshot.signedAt) ||
    dateTimeMs(row.raw_shopify?.created_at) ||
    dateTimeMs(row.raw_shopify?.processed_at) ||
    dateTimeMs(row.created_at) ||
    dateTimeMs(row.updated_at) ||
    0
  );
}

const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "web.de",
  "gmx.de",
  "gmx.net",
  "gmx.at",
  "gmx.ch",
  "yahoo.com",
  "yahoo.de",
  "hotmail.com",
  "hotmail.de",
  "outlook.com",
  "outlook.de",
  "live.com",
  "live.de",
  "msn.com",
  "aol.com",
  "t-online.de",
  "freenet.de",
  "proton.me",
  "protonmail.com",
  "mailbox.org",
  "posteo.de",
  "zoho.com",
  "yandex.com",
  "yandex.ru",
  "icloud.de",
]);

type PriorPaidMatchBasis = NonNullable<SupplierSalePriorPaidCustomer["matchBasis"]>;

function emailDomain(value: unknown) {
  const email = lowerNullable(value, 260);
  const domain = email?.split("@")[1]?.trim() || null;
  return domain && domain.includes(".") ? domain : null;
}

function businessEmailDomain(value: unknown) {
  const domain = emailDomain(value);
  if (!domain || PERSONAL_EMAIL_DOMAINS.has(domain)) return null;
  return domain;
}

function normalizedCustomerName(value: unknown) {
  const text = nullableText(value, 260);
  if (!text) return null;
  const normalized = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (normalized.length < 5) return null;
  return normalized;
}

function shopifyAdminOrderUrl(input: { orderId?: unknown; orderName?: unknown; orderUrl?: unknown }) {
  const directUrl = nullableText(input.orderUrl, 1000);
  if (directUrl) return directUrl;
  const domain = shopifyShopDomain();
  if (!domain) return null;
  const gid = shopifyOrderGidFromId(input.orderId);
  const numericId = shopifyOrderNumericId(gid) || nullableText(input.orderId, 120)?.match(/^\d+$/)?.[0] || null;
  if (numericId) return `https://${domain}/admin/orders/${numericId}`;
  const orderName = nullableText(input.orderName, 120);
  if (orderName) return `https://${domain}/admin/orders?query=${encodeURIComponent(orderName)}`;
  return null;
}

function paidHistoryRow(input: {
  id: string;
  source: string;
  orderId?: string | number | null;
  orderName?: string | null;
  orderUrl?: string | null;
  customerEmail?: string | null;
  customerName?: string | null;
  financialStatus?: string | null;
  createdAt?: string | null;
}): SupplierSaleRow | null {
  if (normalizeShopifyPaymentStatus(input.financialStatus || "unknown") !== "paid") return null;
  const createdAt = input.createdAt || new Date(0).toISOString();
  return {
    id: input.id,
    sale_key: `${input.source}:${input.id}`,
    source: input.source,
    shopify_order_id: nullableText(input.orderId, 180),
    shopify_order_name: nullableText(input.orderName, 120),
    shopify_order_url: shopifyAdminOrderUrl(input),
    customer_email: lowerNullable(input.customerEmail, 260),
    customer_name: nullableText(input.customerName, 260),
    shopify_payment_status: "paid",
    payment_decision_status: "paid_confirmed",
    created_at: createdAt,
    updated_at: createdAt,
    metadata: {},
    raw_shopify: {},
    offer_snapshot: {},
  } as SupplierSaleRow;
}

function shopifyHistoryOrderName(row: ShopifyOrderMatchRow) {
  return nullableText(row.order_number || row.name || row.shopify_order_name || row.shopify_order_number || row.shopify_order_id, 120);
}

function addPaidRow(map: Map<string, Array<{ row: SupplierSaleRow; basis: PriorPaidMatchBasis }>>, key: string | null, row: SupplierSaleRow, basis: PriorPaidMatchBasis) {
  if (!key) return;
  const list = map.get(key) || [];
  list.push({ row, basis });
  map.set(key, list);
}

function uniquePriorPaidMatches(matches: Array<{ row: SupplierSaleRow; basis: PriorPaidMatchBasis }>, currentRow: SupplierSaleRow) {
  const currentMs = saleRecencyMs(currentRow);
  const seen = new Set<string>();
  return matches
    .filter(({ row }) => {
      if (row.id === currentRow.id || seen.has(row.id)) return false;
      if (row.source === "shopify_orders") {
        if (!currentMs || (row.shopify_order_name && row.shopify_order_name === currentRow.shopify_order_name)) return false;
        const gid = shopifyOrderGidFromId(row.shopify_order_id);
        if (gid && gid === shopifyOrderGidFromId(currentRow.shopify_order_id)) return false;
      }
      seen.add(row.id);
      const paidMs = saleRecencyMs(row);
      return !currentMs || !paidMs || paidMs < currentMs;
    })
    .sort((left, right) => saleRecencyMs(right.row) - saleRecencyMs(left.row));
}

function markPriorPaidCustomers(saleRows: SupplierSaleRow[], paidHistoryRows: SupplierSaleRow[], onlyMissing = false) {
  if (!saleRows.length || !paidHistoryRows.length) return saleRows;
  const paidRowsByEmail = new Map<string, Array<{ row: SupplierSaleRow; basis: PriorPaidMatchBasis }>>();
  const paidRowsByBusinessDomain = new Map<string, Array<{ row: SupplierSaleRow; basis: PriorPaidMatchBasis }>>();
  const paidRowsByName = new Map<string, Array<{ row: SupplierSaleRow; basis: PriorPaidMatchBasis }>>();
  for (const row of paidHistoryRows) {
    if (!hasPaidCustomerSignal(row)) continue;
    const email = lowerNullable(row.customer_email, 260);
    addPaidRow(paidRowsByEmail, email, row, "exact_email");
    addPaidRow(paidRowsByBusinessDomain, businessEmailDomain(email), row, "company_domain");
    addPaidRow(paidRowsByName, normalizedCustomerName(row.customer_name), row, "customer_name");
  }

  return saleRows.map((row) => {
    if (onlyMissing && priorPaidCustomerFromRow(row).hasPriorPaidOrder) return row;
    if (hasPaidCustomerSignal(row) || ["assigned", "in_production", "completed", "canceled"].includes(row.assignment_status)) return row;
    const email = lowerNullable(row.customer_email, 260);
    const businessDomain = businessEmailDomain(email);
    const nameKey = normalizedCustomerName(row.customer_name);
    const matches = uniquePriorPaidMatches([
      ...(email ? paidRowsByEmail.get(email) || [] : []),
      ...(businessDomain ? paidRowsByBusinessDomain.get(businessDomain) || [] : []),
      ...(nameKey ? paidRowsByName.get(nameKey) || [] : []),
    ], row);
    if (!matches.length) return row;
    const latestPaid = matches[0].row;
    const latestPaidOrderName = latestPaid.shopify_order_name || latestPaid.offer_number || latestPaid.document_reference || null;
    return {
      ...row,
      metadata: {
        ...jsonRecord(row.metadata),
        prior_paid_customer: {
          has_prior_paid_order: true,
          paid_order_count: matches.length,
          last_paid_at: latestPaid.created_at || latestPaid.updated_at || null,
          last_paid_order_name: latestPaidOrderName,
          last_paid_order_url: shopifyAdminOrderUrl({
            orderId: latestPaid.shopify_order_id || latestPaid.metadata?.admin_graphql_api_id || latestPaid.raw_shopify?.admin_graphql_api_id,
            orderName: latestPaidOrderName,
            orderUrl: latestPaid.shopify_order_url,
          }),
          match_basis: matches[0].basis,
        },
      },
    };
  });
}

function assertSupplierPaidHistoryBudget(rows: number, signal: AbortSignal) {
  signal.throwIfAborted();
  if (rows > 100000) throw new QuoteValidationError("Zahlungshistorie konnte nicht vollstaendig gelesen werden.", ["sales_history_incomplete"], 422);
}

async function fetchPriorPaidCustomerHistory(saleRows: SupplierSaleRow[], signal: AbortSignal) {
  signal.throwIfAborted();
  const { emails, domains, names } = priorPaidLookupKeys(saleRows);
  if (!emails.length && !domains.length && !names.length) return [];
  const select = [
    "id",
    "customer_email",
    "customer_name",
    "shopify_order_id",
    "shopify_order_name",
    "shopify_order_url",
    "offer_number",
    "document_reference",
    "shopify_payment_status",
    "payment_decision_status",
    "assignment_status",
    "created_at",
    "updated_at",
    "metadata",
    "raw_shopify",
    "offer_snapshot",
  ].join(",");
  const rows: SupplierSaleRow[] = [];
  let fetchedRows = 0;

  for (const batch of batchesOf(emails, 75)) {
    signal.throwIfAborted();
    const emailRows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", { signal }, {
      select,
      customer_email: priorPaidInList(batch),
      or: "(shopify_payment_status.eq.paid,payment_decision_status.eq.paid_confirmed)",
      order: "created_at.desc,updated_at.desc",
      limit: Math.min(Math.max(batch.length * 20, 100), 1500),
    });
    fetchedRows += emailRows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    rows.push(...emailRows);
  }

  for (const batch of batchesOf(domains, 50)) {
    signal.throwIfAborted();
    const or = ilikeAnyFilter("customer_email", batch, (domain) => `*${priorPaidFilterValue(`@${domain}`)}`);
    if (!or) continue;
    const domainRows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", { signal }, {
      select,
      or,
      order: "created_at.desc,updated_at.desc",
      limit: Math.min(Math.max(batch.length * 30, 100), 1500),
    });
    fetchedRows += domainRows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    rows.push(...domainRows.filter(hasPaidCustomerSignal));
  }

  for (const batch of batchesOf(names, 50)) {
    signal.throwIfAborted();
    const or = exactIlikeAnyFilter("customer_name", batch);
    if (!or) continue;
    const nameRows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", { signal }, {
      select,
      or,
      order: "created_at.desc,updated_at.desc",
      limit: Math.min(Math.max(batch.length * 20, 100), 1500),
    });
    fetchedRows += nameRows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    rows.push(...nameRows.filter(hasPaidCustomerSignal));
  }

  const deduped = new Map<string, SupplierSaleRow>();
  for (const row of rows) deduped.set(row.id, row);
  return Array.from(deduped.values());
}

function priorPaidLookupKeys(saleRows: SupplierSaleRow[]) {
  const openRows = saleRows.filter((row) => !hasPaidCustomerSignal(row) && !["assigned", "in_production", "completed", "canceled"].includes(row.assignment_status));
  return {
    emails: Array.from(new Set(openRows.map((row) => lowerNullable(row.customer_email, 260)).filter((value): value is string => Boolean(value)))),
    domains: Array.from(new Set(openRows.map((row) => businessEmailDomain(row.customer_email)).filter((value): value is string => Boolean(value)))),
    names: Array.from(new Set(openRows.map((row) => nullableText(row.customer_name, 260)).filter((value): value is string => Boolean(normalizedCustomerName(value))))),
  };
}

function batchesOf<T>(values: T[], size: number) {
  const batches: T[][] = [];
  for (let index = 0; index < values.length; index += size) {
    batches.push(values.slice(index, index + size));
  }
  return batches;
}

function ilikeAnyFilter(column: string, values: string[], mapper: (value: string) => string) {
  if (!values.length) return null;
  return `(${values.map((value) => `${column}.ilike.${mapper(value)}`).join(",")})`;
}

function exactIlikeAnyFilter(column: string, values: string[]) {
  return ilikeAnyFilter(column, values, priorPaidFilterValue);
}

async function safePriorPaidHistoryRequest<T>(source: string, request: () => Promise<T[]>, signal: AbortSignal) {
  signal.throwIfAborted();
  try {
    return await request();
  } catch (error) {
    signal.throwIfAborted();
    console.warn("[supplier-sales] prior paid customer history source unavailable", {
      source,
      error: compactErrorMessage(error, "Historische Zahlungsquelle konnte nicht gelesen werden."),
    });
    return [];
  }
}

// Older Shopify orders can predate both the supplier ledger and the CRM/master imports.
async function fetchMissingShopifyPaidHistory(saleRows: SupplierSaleRow[], signal: AbortSignal) {
  const { emails, domains } = priorPaidLookupKeys(saleRows.filter((row) => !priorPaidCustomerFromRow(row).hasPriorPaidOrder));
  const patterns = [
    ...domains.map((domain) => `*@${domain}`),
    ...emails.filter((email) => !businessEmailDomain(email)),
  ];
  const history = new Map<string, SupplierSaleRow>();
  let fetched = 0;
  for (const batch of batchesOf(patterns, 40)) {
    const or = ilikeAnyFilter("email", batch, priorPaidFilterValue);
    for (let offset = 0; ; offset += 500) {
      const orders = await safePriorPaidHistoryRequest("shopify_orders:paid", () =>
        supabaseRequest<(ShopifyOrderMatchRow & { is_test: boolean; cancelled_at: string | null })[]>("shopify_orders", { signal }, {
          select: "shopify_order_id,name,email,financial_status,created_at,is_test,cancelled_at",
          financial_status: "eq.paid", is_test: "eq.false", cancelled_at: "is.null",
          or, order: "created_at.desc,shopify_order_id.asc", limit: 500, offset,
        }), signal);
      fetched += orders.length;
      assertSupplierPaidHistoryBudget(fetched, signal);
      for (const order of orders) {
        if (!order.shopify_order_id || order.is_test !== false || order.cancelled_at !== null || !dateTimeMs(order.created_at)) continue;
        const row = paidHistoryRow({
          id: `shopify_orders:${order.shopify_order_id}`,
          source: "shopify_orders",
          orderId: order.shopify_order_id,
          orderName: order.name,
          customerEmail: order.email,
          financialStatus: order.financial_status,
          createdAt: order.created_at,
        });
        if (row) history.set(row.id, row);
      }
      if (orders.length < 500) break;
    }
  }
  return Array.from(history.values());
}

async function fetchShopifyProjectionPaidCustomerHistory(saleRows: SupplierSaleRow[], signal: AbortSignal) {
  signal.throwIfAborted();
  const { emails, domains, names } = priorPaidLookupKeys(saleRows);
  if (!emails.length && !domains.length && !names.length) return [];
  const historyRows: SupplierSaleRow[] = [];
  let fetchedRows = 0;
  const orderSelect = "email,order_number,total_price,financial_status,created_at";
  const crmSelect = "id,shopify_order_id,shopify_order_number,shopify_order_name,financial_status,customer_name,customer_email,total_price,shopify_created_at,created_at";

  for (const batch of batchesOf(emails, 75)) {
    const rows = await safePriorPaidHistoryRequest("v_orders_by_email:exact_email", () => supabaseRequest<ShopifyOrderMatchRow[]>("v_orders_by_email", { signal }, {
      select: orderSelect,
      email: priorPaidInList(batch),
      order: "created_at.desc",
      limit: Math.min(Math.max(batch.length * 10, 100), 1000),
    }), signal);
    fetchedRows += rows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    for (const row of rows) {
      const history = paidHistoryRow({
        id: `v_orders_by_email:${row.order_number || row.email || hashPayload(row)}`,
        source: "shopify_projection",
        orderId: row.shopify_order_id,
        orderName: shopifyHistoryOrderName(row),
        customerEmail: row.email,
        financialStatus: row.financial_status,
        createdAt: row.created_at,
      });
      if (history) historyRows.push(history);
    }
  }

  for (const batch of batchesOf(domains, 50)) {
    const or = ilikeAnyFilter("email", batch, (domain) => `*${priorPaidFilterValue(`@${domain}`)}`);
    if (!or) continue;
    const rows = await safePriorPaidHistoryRequest("v_orders_by_email:company_domain", () => supabaseRequest<ShopifyOrderMatchRow[]>("v_orders_by_email", { signal }, {
      select: orderSelect,
      or,
      order: "created_at.desc",
      limit: Math.min(Math.max(batch.length * 20, 100), 1000),
    }), signal);
    fetchedRows += rows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    for (const row of rows) {
      const history = paidHistoryRow({
        id: `v_orders_by_email:${row.order_number || row.email || hashPayload(row)}`,
        source: "shopify_projection",
        orderId: row.shopify_order_id,
        orderName: shopifyHistoryOrderName(row),
        customerEmail: row.email,
        financialStatus: row.financial_status,
        createdAt: row.created_at,
      });
      if (history) historyRows.push(history);
    }
  }

  for (const batch of batchesOf(emails, 75)) {
    const rows = await safePriorPaidHistoryRequest("crm_sales:exact_email", () => supabaseRequest<ShopifyOrderMatchRow[]>("crm_sales", { signal }, {
      select: crmSelect,
      customer_email: priorPaidInList(batch),
      order: "shopify_created_at.desc,created_at.desc",
      limit: Math.min(Math.max(batch.length * 10, 100), 1000),
    }), signal);
    fetchedRows += rows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    for (const row of rows) {
      const history = paidHistoryRow({
        id: `crm_sales:${row.shopify_order_id || row.shopify_order_name || row.shopify_order_number || hashPayload(row)}`,
        source: "shopify_crm_sales",
        orderId: row.shopify_order_id,
        orderName: shopifyHistoryOrderName(row),
        customerEmail: row.customer_email,
        customerName: row.customer_name,
        financialStatus: row.financial_status,
        createdAt: row.shopify_created_at || row.created_at,
      });
      if (history) historyRows.push(history);
    }
  }

  for (const batch of batchesOf(domains, 50)) {
    const or = ilikeAnyFilter("customer_email", batch, (domain) => `*${priorPaidFilterValue(`@${domain}`)}`);
    if (!or) continue;
    const rows = await safePriorPaidHistoryRequest("crm_sales:company_domain", () => supabaseRequest<ShopifyOrderMatchRow[]>("crm_sales", { signal }, {
      select: crmSelect,
      or,
      order: "shopify_created_at.desc,created_at.desc",
      limit: Math.min(Math.max(batch.length * 20, 100), 1000),
    }), signal);
    fetchedRows += rows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    for (const row of rows) {
      const history = paidHistoryRow({
        id: `crm_sales:${row.shopify_order_id || row.shopify_order_name || row.shopify_order_number || hashPayload(row)}`,
        source: "shopify_crm_sales",
        orderId: row.shopify_order_id,
        orderName: shopifyHistoryOrderName(row),
        customerEmail: row.customer_email,
        customerName: row.customer_name,
        financialStatus: row.financial_status,
        createdAt: row.shopify_created_at || row.created_at,
      });
      if (history) historyRows.push(history);
    }
  }

  for (const batch of batchesOf(names, 50)) {
    const or = exactIlikeAnyFilter("customer_name", batch);
    if (!or) continue;
    const rows = await safePriorPaidHistoryRequest("crm_sales:customer_name", () => supabaseRequest<ShopifyOrderMatchRow[]>("crm_sales", { signal }, {
      select: crmSelect,
      or,
      order: "shopify_created_at.desc,created_at.desc",
      limit: Math.min(Math.max(batch.length * 10, 100), 1000),
    }), signal);
    fetchedRows += rows.length;
    assertSupplierPaidHistoryBudget(fetchedRows, signal);
    for (const row of rows) {
      const history = paidHistoryRow({
        id: `crm_sales:${row.shopify_order_id || row.shopify_order_name || row.shopify_order_number || hashPayload(row)}`,
        source: "shopify_crm_sales",
        orderId: row.shopify_order_id,
        orderName: shopifyHistoryOrderName(row),
        customerEmail: row.customer_email,
        customerName: row.customer_name,
        financialStatus: row.financial_status,
        createdAt: row.shopify_created_at || row.created_at,
      });
      if (history) historyRows.push(history);
    }
  }

  const deduped = new Map<string, SupplierSaleRow>();
  for (const row of historyRows) deduped.set(row.id, row);
  return Array.from(deduped.values());
}

function buildSupplierSaleCountsFromRows(saleRows: SupplierSaleRow[], now = new Date()): SupplierSaleBoard["counts"] {
  const today = now.toISOString().slice(0, 10);
  const dueSoonLimit = new Date(now);
  dueSoonLimit.setUTCDate(dueSoonLimit.getUTCDate() + 7);
  const dueSoon = dueSoonLimit.toISOString().slice(0, 10);
  const activeRows = saleRows.filter((row) => !hasExternalSupplierAssignmentSignal(row) && !hasCompletedShopifyFulfillmentSignal(row));
  return {
    total: saleRows.length,
    paidUnassigned: activeRows.filter((row) => paidUnassignedPriority(row)).length,
    readyToAssign: activeRows.filter((row) => row.assignment_status === "ready_to_assign").length,
    paymentOpen: activeRows.filter((row) => row.assignment_status === "payment_open").length,
    assigned: saleRows.filter((row) => ["assigned", "in_production"].includes(row.assignment_status)).length,
    dueSoon: saleRows.filter((row) => {
      const dueDate = row.supplier_due_date || row.customer_due_date;
      return Boolean(dueDate && dueDate >= today && dueDate <= dueSoon && !["completed", "canceled"].includes(row.assignment_status));
    }).length,
    overdue: saleRows.filter((row) => {
      const dueDate = row.supplier_due_date || row.customer_due_date;
      return Boolean(dueDate && dueDate < today && !["completed", "canceled"].includes(row.assignment_status));
    }).length,
    rushOrders: saleRows.filter((row) => supplierSaleHasRushSignal(row)).length,
    priorPaidCustomerOpen: activeRows.filter((row) => priorPaidCustomerPriority(row)).length,
    missingPaymentLinks: activeRows.filter((row) => missingPaymentLinkPriority(row)).length,
    quentinRecommended: saleRows.filter((row) => row.recommended_supplier === "quentin").length,
    saidRecommended: saleRows.filter((row) => row.recommended_supplier === "said").length,
    syncIssues: saleRows.filter((row) => {
      if (["completed", "canceled"].includes(row.assignment_status)) return false;
      return [row.shopify_tag_sync_status, row.trello_projection_status, row.task_sync_status].includes("failed");
    }).length,
  };
}

function compareSupplierSaleRows(left: SupplierSaleRow, right: SupplierSaleRow, sortMode: "newest" | "deadline") {
  if (sortMode === "deadline") {
    const rank = assignmentPriority(left) - assignmentPriority(right);
    if (rank !== 0) return rank;
    const leftDue = left.supplier_due_date ? new Date(left.supplier_due_date).getTime() : Number.POSITIVE_INFINITY;
    const rightDue = right.supplier_due_date ? new Date(right.supplier_due_date).getTime() : Number.POSITIVE_INFINITY;
    if (leftDue !== rightDue) return leftDue - rightDue;
  } else {
    const rank = openAssignmentPriority(left) - openAssignmentPriority(right);
    if (rank !== 0) return rank;
  }
  const recency = saleRecencyMs(right) - saleRecencyMs(left);
  if (recency !== 0) return recency;
  return new Date(right.updated_at).getTime() - new Date(left.updated_at).getTime() || left.id.localeCompare(right.id);
}

export function buildSupplierSaleBoardFromRows(
  saleRows: SupplierSaleRow[],
  itemRows: SupplierSaleItemRow[],
  eventRows: SupplierSaleEventRow[] = [],
  now = new Date(),
  sortMode: "newest" | "deadline" = "newest",
  countsOverride?: SupplierSaleBoard["counts"],
): SupplierSaleBoard {
  const itemsBySale = new Map<string, SupplierSaleItem[]>();
  for (const row of itemRows) {
    const list = itemsBySale.get(row.sale_id) || [];
    list.push(mapItem(row));
    itemsBySale.set(row.sale_id, list);
  }

  const latestEventBySale = new Map<string, SupplierSaleEvent>();
  for (const row of eventRows) {
    if (!row.sale_id) continue;
    const event = mapEvent(row);
    const existing = latestEventBySale.get(row.sale_id);
    if (!existing || new Date(event.createdAt).getTime() > new Date(existing.createdAt).getTime()) {
      latestEventBySale.set(row.sale_id, event);
    }
  }

  const rowsById = new Map(saleRows.map((row) => [row.id, row]));
  const items = saleRows.map((row) => mapSale(row, itemsBySale.get(row.id) || [], latestEventBySale.get(row.id) || null));
  items.sort((left, right) => compareSupplierSaleRows(rowsById.get(left.id) || rowFromSale(left), rowsById.get(right.id) || rowFromSale(right), sortMode));

  return {
    items,
    counts: countsOverride || buildSupplierSaleCountsFromRows(saleRows, now),
    diagnostics: buildSupplierSalesDiagnostics(),
  };
}

export function supplierSaleNeedsDeadlineTask(row: SupplierSaleRow, now = new Date()) {
  const dueDate = row.supplier_due_date || row.customer_due_date;
  if (!dueDate) return false;
  if (["completed", "canceled"].includes(row.assignment_status)) return false;
  const today = now.toISOString().slice(0, 10);
  if (dueDate > today) return false;
  const metadata = jsonRecord(row.metadata);
  if (nullableText(metadata.deadline_task_id, 120)) return false;
  return true;
}

function rowFromSale(sale: SupplierSale): SupplierSaleRow {
  return {
    id: sale.id,
    sale_key: sale.saleKey,
    source: sale.source,
    shopify_order_id: sale.shopifyOrderId,
    shopify_order_name: sale.shopifyOrderName,
    shopify_order_url: sale.shopifyOrderUrl,
    shopify_payment_status: sale.shopifyPaymentStatus,
    payment_decision_status: sale.paymentDecisionStatus,
    payment_due_at: sale.paymentDueAt,
    last_payment_reminder_at: sale.lastPaymentReminderAt,
    payment_reminder_count: sale.paymentReminderCount,
    offer_id: sale.offerId,
    offer_number: sale.offerNumber,
    document_reference: sale.documentReference,
    offer_public_url: sale.offerPublicUrl,
    final_pdf_url: sale.finalPdfUrl,
    trello_card_id: sale.trelloCardId,
    request_id: sale.requestId,
    customer_name: sale.customerName,
    customer_email: sale.customerEmail,
    customer_phone: sale.customerPhone,
    customer_company: sale.customerCompany,
    currency: sale.currency,
    subtotal_price: sale.subtotalPrice,
    total_price: sale.totalPrice,
    customer_due_date: sale.customerDueDate,
    supplier_due_date: sale.supplierDueDate,
    due_date_source: sale.dueDateSource,
    due_date_note: sale.dueDateNote,
    recommended_supplier: sale.recommendedSupplier,
    recommendation_reasons: sale.recommendationReasons,
    assigned_supplier: sale.assignedSupplier,
    special_supplier_name: sale.specialSupplierName,
    assignment_status: sale.assignmentStatus,
    assignment_note: sale.assignmentNote,
    assigned_at: sale.assignedAt,
    assigned_by: sale.assignedBy,
    shopify_tag_sync_status: sale.shopifyTagSyncStatus,
    shopify_tag_value: sale.shopifyTagValue,
    shopify_tag_synced_at: sale.shopifyTagSyncedAt,
    shopify_tag_error: sale.shopifyTagError,
    trello_projection_status: sale.trelloProjectionStatus,
    supplier_trello_card_id: sale.supplierTrelloCardId,
    supplier_trello_card_url: sale.supplierTrelloCardUrl,
    trello_projection_error: sale.trelloProjectionError,
    task_sync_status: sale.taskSyncStatus,
    active_task_id: sale.activeTaskId,
    task_sync_error: sale.taskSyncError,
    product_summary: sale.productSummary,
    primary_image_url: sale.primaryImageUrl,
    raw_shopify: {},
    offer_snapshot: {},
    metadata: {
      ...(sale.paymentLink ? { payment_link: sale.paymentLink } : {}),
      ...(sale.productionConfirmedAt
        ? {
            production_confirmed_at: sale.productionConfirmedAt,
            production_confirmed_by: sale.productionConfirmedBy,
          }
        : {}),
      ...(sale.manualShopifySupplierTagConfirmedAt
        ? { shopify_supplier_tag_confirmed_at: sale.manualShopifySupplierTagConfirmedAt }
        : {}),
      ...(sale.priorPaidCustomer.hasPriorPaidOrder
        ? {
            prior_paid_customer: {
              has_prior_paid_order: true,
              paid_order_count: sale.priorPaidCustomer.paidOrderCount,
              last_paid_at: sale.priorPaidCustomer.lastPaidAt,
              last_paid_order_name: sale.priorPaidCustomer.lastPaidOrderName,
              last_paid_order_url: sale.priorPaidCustomer.lastPaidOrderUrl,
              match_basis: sale.priorPaidCustomer.matchBasis,
            },
          }
        : {}),
    },
    created_at: sale.createdAt,
    updated_at: sale.updatedAt,
  };
}

async function fetchSaleRowById(saleId: string, signal?: AbortSignal) {
  const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", signal ? { signal } : undefined, {
    select: "*",
    id: `eq.${saleId}`,
    limit: 1,
  });
  return rows[0] || null;
}

function sameShopifyOrder(left: unknown, right: unknown) {
  const normalize = (value: unknown) => cleanText(value, 180).replace(/^gid:\/\/shopify\/Order\//, "");
  return Boolean(normalize(left) && normalize(left) === normalize(right));
}

async function fetchExistingSaleRow(input: SupplierSaleInput) {
  const shopifyOrderId = nullableText(input.shopifyOrderId, 180);
  if (shopifyOrderId) {
    const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*",
      shopify_order_id: `eq.${shopifyOrderId}`,
      limit: 1,
    });
    if (rows[0]) return rows[0];
    const alternateId = shopifyOrderId.startsWith("gid://shopify/Order/")
      ? shopifyOrderId.replace("gid://shopify/Order/", "")
      : `gid://shopify/Order/${shopifyOrderId}`;
    const alternateRows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*", shopify_order_id: `eq.${alternateId}`, limit: 1,
    });
    if (alternateRows[0]) return alternateRows[0];
  }

  const offerId = nullableText(input.offerId, 180);
  if (offerId) {
    const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*",
      offer_id: `eq.${offerId}`,
      limit: 1,
    });
    if (rows[0]) return rows[0];
  }

  const documentReference = nullableText(input.documentReference, 180);
  if (documentReference) {
    const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*",
      document_reference: `eq.${documentReference}`,
      limit: 2,
    });
    if (rows.length === 1) return rows[0];
  }

  const offerNumber = nullableText(input.offerNumber, 120);
  if (offerNumber) {
    const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*",
      offer_number: `eq.${offerNumber}`,
      limit: 2,
    });
    if (rows.length === 1) return rows[0];
  }

  const source = nullableText(input.source, 80);
  const customerEmail = lowerNullable(input.customerEmail, 260);
  const totalPrice = numericValue(input.totalPrice);
  if (source === "shopify" && customerEmail && totalPrice !== null) {
    const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*",
      source: "eq.neontrip-offers",
      shopify_order_id: "is.null",
      customer_email: `eq.${customerEmail}`,
      total_price: `eq.${totalPrice}`,
      order: "created_at.desc",
      limit: 2,
    });
    if (rows.length === 1) return rows[0];
  }

  const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
    select: "*",
    sale_key: `eq.${input.saleKey}`,
    limit: 1,
  });
  return rows[0] || null;
}

async function fetchItemsForSale(saleId: string, signal?: AbortSignal) {
  return supabaseRequest<SupplierSaleItemRow[]>("supplier_sale_items", signal ? { signal } : undefined, {
    select: "*",
    sale_id: `eq.${saleId}`,
    order: "created_at.asc",
    limit: 500,
  });
}

async function fetchLatestEventForSale(saleId: string) {
  const rows = await supabaseRequest<SupplierSaleEventRow[]>("supplier_sale_events", undefined, {
    select: "*",
    sale_id: `eq.${saleId}`,
    order: "created_at.desc",
    limit: 1,
  });
  return rows[0] || null;
}

export async function getSupplierSale(saleId: string) {
  const id = nullableText(saleId, 120);
  if (!id) throw new QuoteValidationError("Sale-ID fehlt.", ["Sale-ID fehlt."], 422);
  const row = await fetchSaleRowById(id);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  const [items, latestEvent] = await Promise.all([fetchItemsForSale(row.id), fetchLatestEventForSale(row.id)]);
  return mapSale(row, items.map(mapItem), latestEvent ? mapEvent(latestEvent) : null);
}

async function patchSaleRow(saleId: string, patch: Partial<SupplierSaleRow>) {
  if (patch.metadata) {
    // These entries belong to the production handoff. Legacy metadata writers
    // must not erase them with a stale full-JSON replacement, even when the
    // first reservation appears only after this read. Always fence metadata writes.
    const current = await fetchSaleRowById(saleId);
    if (current) {
      const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
        method: "PATCH", headers: { Prefer: "return=representation" },
        body: JSON.stringify({ ...patch, metadata: {
          ...patch.metadata,
          production_review: current.metadata.production_review,
          production_preparation: current.metadata.production_preparation,
          production_handoff: current.metadata.production_handoff,
          ...(current.metadata.production_review_draft ? { production_review_draft: current.metadata.production_review_draft } : {}),
          ...(current.metadata.manual_trello_handoff ? { manual_trello_handoff: current.metadata.manual_trello_handoff } : {}),
        } }),
      }, { id: `eq.${saleId}`, updated_at: `eq.${current.updated_at}`, select: "*" });
      if (!rows[0]) throw new QuoteValidationError("Die Vergabe wurde gleichzeitig geändert. Bitte neu laden.", [], 409);
      return rows[0];
    }
  }
  const rows = await supabaseRequest<SupplierSaleRow[]>(
    "supplier_sales",
    {
      method: "PATCH",
      body: JSON.stringify(patch),
      headers: { Prefer: "return=representation" },
    },
    {
      id: `eq.${saleId}`,
      select: "*",
      limit: 1,
    },
  );
  if (!rows[0]) throw new QuoteValidationError("Sale wurde nicht aktualisiert.", ["Sale wurde nicht aktualisiert."], 404);
  return rows[0];
}

async function insertEvent(input: {
  saleId?: string | null;
  eventType: SupplierSaleEventRow["event_type"];
  actor?: SupplierSaleActor | null;
  idempotencyKey: string;
  payload?: JsonRecord;
}) {
  try {
    const inserted = await supabaseRequest<Array<{ id: string }>>("supplier_sale_events", {
      method: "POST",
      body: JSON.stringify({
        sale_id: input.saleId || null,
        event_type: input.eventType,
        actor: input.actor?.operatorName || input.actor?.mode || null,
        idempotency_key: input.idempotencyKey,
        payload: input.payload || {},
      }),
      headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    }, { on_conflict: "idempotency_key", select: "id" });
    // An ignored duplicate is not a new reservation. Email/task callers rely
    // on false here to prevent repeating external side effects.
    return Array.isArray(inserted) && inserted.length === 1;
  } catch {
    // A failed/unknown insert must never authorize a reserved side effect.
    return false;
  }
}

function shopifyTagsFromInput(input: SupplierSaleInput) {
  const rawTags = [
    input.rawShopify?.tags,
    jsonRecord(input.rawShopify?.order).tags,
    input.metadata?.shopify_tags,
  ];
  const tags: string[] = [];
  for (const value of rawTags) {
    if (Array.isArray(value)) tags.push(...value.map((entry) => cleanText(entry, 120)).filter(Boolean));
    else if (typeof value === "string") tags.push(...value.split(",").map((entry) => cleanText(entry, 120)).filter(Boolean));
  }
  return [...new Set(tags)];
}

function hasConfiguredSupplierTag(tags: Set<string>, candidates: Array<string | null | undefined>) {
  return candidates.some((candidate) => {
    const tag = supplierTagKey(candidate);
    return Boolean(tag && tags.has(tag));
  });
}

function supplierTagCandidates(supplier: SupplierSaleSupplier) {
  const configured = supplierTagValue(supplier);
  if (supplier === "quentin") {
    return [configured, "Quentin (schon bezahlt)", "Quentin (noch bezahlen)", "Quentin (noch zahlen)"];
  }
  if (supplier === "said") {
    return [configured, "Saeid (schon bezahlt)", "Saeid", "Said", "Saed"];
  }
  return [configured];
}

function assignedSupplierFromShopifyTags(input: SupplierSaleInput): SupplierSaleSupplier | null {
  const tags = new Set(shopifyTagsFromInput(input).map(supplierTagKey));
  if (!tags.size) return null;
  if (hasConfiguredSupplierTag(tags, supplierTagCandidates("quentin"))) return "quentin";
  if (hasConfiguredSupplierTag(tags, supplierTagCandidates("said"))) return "said";
  if (hasConfiguredSupplierTag(tags, supplierTagCandidates("special"))) return "special";
  return null;
}

const NON_PRODUCTION_SHOPIFY_TAGS = new Set([
  "do_not_fulfill",
  "incident_placeholder",
  "internal_only",
  "order_gap_repair",
].map(supplierTagKey));

function hasNonProductionShopifyTags(tags: string[]) {
  return tags.some((tag) => NON_PRODUCTION_SHOPIFY_TAGS.has(supplierTagKey(tag)));
}

function isNonProductionShopifyInput(input: SupplierSaleInput) {
  return hasNonProductionShopifyTags(shopifyTagsFromInput(input));
}

function supplierTagsFromRow(row: SupplierSaleRow) {
  const rawTags = [
    row.shopify_tag_value,
    row.raw_shopify?.tags,
    jsonRecord(row.raw_shopify?.order).tags,
    row.metadata?.shopify_tags,
  ];
  const tags: string[] = [];
  for (const value of rawTags) {
    if (Array.isArray(value)) tags.push(...value.map((entry) => cleanText(entry, 120)).filter(Boolean));
    else if (typeof value === "string") tags.push(...value.split(",").map((entry) => cleanText(entry, 120)).filter(Boolean));
  }
  return [...new Set(tags)];
}

function assignedSupplierFromRowTags(row: SupplierSaleRow): SupplierSaleSupplier | null {
  const tags = new Set(supplierTagsFromRow(row).map(supplierTagKey));
  if (!tags.size) return null;
  if (hasConfiguredSupplierTag(tags, supplierTagCandidates("quentin"))) return "quentin";
  if (hasConfiguredSupplierTag(tags, supplierTagCandidates("said"))) return "said";
  if (hasConfiguredSupplierTag(tags, supplierTagCandidates("special"))) return "special";
  return null;
}

function isNonProductionShopifyRow(row: SupplierSaleRow) {
  return hasNonProductionShopifyTags(supplierTagsFromRow(row));
}

function hasExternalSupplierAssignmentSignal(row: SupplierSaleRow) {
  return Boolean(row.assigned_supplier || assignedSupplierFromRowTags(row));
}

function hasCompletedShopifyFulfillmentSignal(row: SupplierSaleRow) {
  return [
    row.metadata?.fulfillment_status,
    row.metadata?.fulfillmentStatus,
    row.raw_shopify?.fulfillment_status,
    row.raw_shopify?.fulfillmentStatus,
    row.raw_shopify?.displayFulfillmentStatus,
    jsonRecord(row.raw_shopify?.order).fulfillment_status,
    jsonRecord(row.raw_shopify?.order).fulfillmentStatus,
    jsonRecord(row.raw_shopify?.order).displayFulfillmentStatus,
  ].some(isCompletedShopifyFulfillmentStatus);
}

function buildSalePayload(input: SupplierSaleInput, existing?: SupplierSaleRow | null) {
  const lineItems = input.lineItems || [];
  if (!input.saleKey) throw new QuoteValidationError("Sale-Key fehlt.", ["Sale-Key fehlt."], 422);
  if (!lineItems.length) throw new QuoteValidationError("Sale braucht mindestens eine Position.", ["Sale braucht mindestens eine Position."], 422);

  const recommendation = deriveSupplierRecommendation(lineItems);
  const source = nullableText(input.source, 80) || "shopify";
  const completedOfferSource = source === "neontrip-offers" && recordString(input.metadata || {}, ["source_event"], 80) === "offer.completed";
  const rawShopify = Object.keys(input.rawShopify || {}).length ? input.rawShopify || {} : existing?.raw_shopify || {};
  const incomingCancellation = shopifyCancellationFromPayload(rawShopify);
  const existingCancellation = shopifyCancellationFromPayload(existing?.raw_shopify || {});
  const shopifyCancelledAt =
    incomingCancellation.cancelledAt ||
    nullableText(input.metadata?.shopify_cancelled_at, 80) ||
    nullableText(existing?.metadata?.shopify_cancelled_at, 80) ||
    existingCancellation.cancelledAt;
  const shopifyCancelReason =
    incomingCancellation.cancelReason ||
    nullableText(input.metadata?.shopify_cancel_reason, 120) ||
    nullableText(existing?.metadata?.shopify_cancel_reason, 120) ||
    existingCancellation.cancelReason;
  const shopifyCanceled = Boolean(shopifyCancelledAt || shopifyCancelReason);
  // A completed offer is an acceptance snapshot, not fresh payment evidence.
  // Once linked, only Shopify reconciliation may replace that order's status.
  const preserveShopifyPayment = completedOfferSource && Boolean(existing?.shopify_order_id);
  const paymentStatus = preserveShopifyPayment ? existing!.shopify_payment_status : normalizeShopifyPaymentStatus(input.shopifyPaymentStatus);
  const paymentDecision = shopifyCanceled
    ? "canceled"
    : preserveShopifyPayment ? existing!.payment_decision_status : derivePaymentDecisionStatus(paymentStatus, existing?.payment_decision_status);
  const taggedSupplier = assignedSupplierFromShopifyTags(input);
  const assignedSupplier = existing?.assigned_supplier || taggedSupplier || null;
  const detectedTagValue = taggedSupplier ? supplierTagValue(taggedSupplier) : null;
  const existingTagStatus = existing?.shopify_tag_sync_status;
  const fulfillmentCompleted = isCompletedShopifyFulfillmentStatus(shopifyFulfillmentStatusFromPayload(rawShopify));
  const assignmentStatus = shopifyCanceled
    ? "canceled"
    : fulfillmentCompleted && source === "shopify"
      ? "completed"
      : deriveAssignmentStatus({
        paymentDecisionStatus: paymentDecision,
        assignedSupplier,
        currentStatus: existing?.assignment_status,
        completedOfferSource,
      });

  return {
    sale_key: cleanText(input.saleKey, 260),
    source,
    shopify_order_id: nullableText(input.shopifyOrderId, 180) || existing?.shopify_order_id || null,
    shopify_order_name: nullableText(input.shopifyOrderName, 120) || existing?.shopify_order_name || null,
    shopify_order_url: nullableText(input.shopifyOrderUrl, 1000) || existing?.shopify_order_url || null,
    shopify_payment_status: paymentStatus,
    payment_decision_status: paymentDecision,
    payment_due_at: normalizeIsoTimestamp(input.paymentDueAt, "Zahlungsfrist") || existing?.payment_due_at || null,
    // Copied offer attributes are provenance, not the identity of another order.
    // Keep the original offer's unique row so offer.completed replays cannot
    // overwrite a replacement or either half of a split Shopify order.
    offer_id: input.metadata?.source_offer_reference || existing?.metadata?.source_offer_reference
      ? null
      : nullableText(input.offerId, 180) || existing?.offer_id || null,
    offer_number: nullableText(input.offerNumber, 120) || existing?.offer_number || null,
    document_reference: nullableText(input.documentReference, 160) || existing?.document_reference || null,
    offer_public_url: nullableText(input.offerPublicUrl, 1000) || existing?.offer_public_url || null,
    final_pdf_url: nullableText(input.finalPdfUrl, 1000) || existing?.final_pdf_url || null,
    trello_card_id: nullableText(input.trelloCardId, 160) || existing?.trello_card_id || null,
    request_id: nullableText(input.requestId, 160) || existing?.request_id || null,
    customer_name: nullableText(input.customerName, 260) || existing?.customer_name || null,
    customer_email: lowerNullable(input.customerEmail, 260) || existing?.customer_email || null,
    customer_phone: nullableText(input.customerPhone, 120) || existing?.customer_phone || null,
    customer_company: nullableText(input.customerCompany, 260) || existing?.customer_company || null,
    currency: (nullableText(input.currency, 12) || existing?.currency || "EUR").toUpperCase(),
    subtotal_price: numericValue(input.subtotalPrice) ?? numericValue(existing?.subtotal_price),
    total_price: numericValue(input.totalPrice) ?? numericValue(existing?.total_price),
    customer_due_date: normalizeDateOnly(input.customerDueDate) || existing?.customer_due_date || null,
    supplier_due_date: normalizeDateOnly(input.supplierDueDate) || normalizeDateOnly(input.customerDueDate) || existing?.supplier_due_date || null,
    due_date_source: nullableText(input.dueDateSource, 80) || existing?.due_date_source || null,
    due_date_note: nullableText(input.dueDateNote, 500) || existing?.due_date_note || null,
    recommended_supplier: recommendation.recommendedSupplier,
    recommendation_reasons: recommendation.recommendationReasons,
    assigned_supplier: assignedSupplier,
    special_supplier_name: existing?.special_supplier_name || null,
    assignment_status: assignmentStatus,
    shopify_tag_value: detectedTagValue || existing?.shopify_tag_value || null,
    shopify_tag_sync_status: detectedTagValue
      ? "synced"
      : existingTagStatus || "not_started",
    shopify_tag_synced_at: existing?.shopify_tag_synced_at || (detectedTagValue ? new Date().toISOString() : null),
    shopify_tag_error: detectedTagValue ? null : existing?.shopify_tag_error || null,
    product_summary: nullableText(input.productSummary, 600) || lineItems.map((item) => cleanText(item.title, 120)).filter(Boolean).slice(0, 3).join(", ") || existing?.product_summary || null,
    primary_image_url: nullableText(input.primaryImageUrl, 1000) || lineItems.map((item) => nullableText(item.imageUrl, 1000)).find(Boolean) || existing?.primary_image_url || null,
    raw_shopify: rawShopify,
    offer_snapshot: Object.keys(input.offerSnapshot || {}).length ? input.offerSnapshot : existing?.offer_snapshot || {},
    metadata: {
      ...(existing?.metadata || {}),
      ...(input.metadata || {}),
      ...(existing?.metadata.production_preparation ? { production_preparation: existing.metadata.production_preparation } : {}),
      ...(existing?.metadata.production_review_draft ? { production_review_draft: existing.metadata.production_review_draft } : {}),
      supplier_rule_version: SUPPLIER_RULE_VERSION,
      fulfillment_status: shopifyFulfillmentStatusFromPayload(rawShopify) || nullableText(input.metadata?.fulfillment_status, 120) || nullableText(existing?.metadata?.fulfillment_status, 120) || null,
      shopify_cancelled_at: shopifyCancelledAt || null,
      shopify_cancel_reason: shopifyCancelReason || null,
    },
  };
}

async function replaceSaleItems(
  saleId: string,
  lineItems: Array<SupplierLineItemInput & { requiresQuentin: boolean; ruleReasons: string[] }>,
) {
  await supabaseRequest("supplier_sale_items", {
    method: "DELETE",
    headers: { Prefer: "return=minimal" },
  }, {
    sale_id: `eq.${saleId}`,
  });

  if (!lineItems.length) return [];
  const rows = await supabaseRequest<SupplierSaleItemRow[]>("supplier_sale_items", {
    method: "POST",
    body: JSON.stringify(lineItems.map((item, index) => ({
      sale_id: saleId,
      line_item_key: nullableText(item.lineItemKey, 180) || `line:${index + 1}`,
      title: nullableText(item.title, 500) || "Position",
      sku: nullableText(item.sku, 120),
      variant_title: nullableText(item.variantTitle, 500),
      quantity: intValue(item.quantity),
      product_type: nullableText(item.productType || item.section, 160),
      image_url: nullableText(item.imageUrl, 1000),
      requires_quentin: item.requiresQuentin,
      rule_reasons: item.ruleReasons,
      raw_line_item: item.rawLineItem || {},
    }))),
    headers: { Prefer: "return=representation" },
  });
  return rows;
}

function trelloConfigured() {
  return Boolean(process.env.TRELLO_API_KEY && process.env.TRELLO_TOKEN);
}

function trelloCardIdFromValue(value: unknown) {
  const text = nullableText(value, 1000);
  if (!text) return null;
  const fromUrl =
    text.match(/trello\.com\/c\/([a-z0-9]+)/i)?.[1] ||
    text.match(/\/cards\/([a-z0-9]{8,24})/i)?.[1];
  const cardId = fromUrl || text;
  return /^[a-z0-9_-]{6,32}$/i.test(cardId) ? cardId : null;
}

function normalizeShopifyOrderTitlePrefix(value: unknown) {
  const text = nullableText(value, 120)?.replace(/\s+/g, " ");
  if (!text) return null;
  return text.startsWith("#") ? text : `#${text}`;
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function removeLeadingShopifyOrderTitlePrefix(title: string, prefix: string) {
  const exactPrefix = new RegExp(`^${escapeRegExp(prefix)}\\s*(?:[-:|]\\s*)?`, "i");
  const withoutExact = title.replace(exactPrefix, "").trim();
  if (withoutExact !== title.trim()) return withoutExact;
  return title.replace(/^#(?:NEON[-\s]?T|NT)?\d+\s*(?:[-:|]\s*)?/i, "").trim();
}

export function buildShopifyOrderTrelloTitle(currentTitle: unknown, shopifyOrderName: unknown) {
  const prefix = normalizeShopifyOrderTitlePrefix(shopifyOrderName);
  if (!prefix) return null;
  const keyCustomerParts = splitKeyCustomerTrelloTitle(currentTitle);
  const title = keyCustomerParts.hasKeyCustomerPrefix
    ? keyCustomerParts.titleWithoutKeyCustomerPrefix
    : cleanText(currentTitle, 1000);
  const baseTitle = removeLeadingShopifyOrderTitlePrefix(title, prefix);
  const orderTitle = baseTitle ? `${prefix} | ${baseTitle}` : prefix;
  const composed = restoreKeyCustomerTrelloPrefix(orderTitle, keyCustomerParts.hasKeyCustomerPrefix);
  return keyCustomerParts.hasKeyCustomerPrefix ? composed : composed.slice(0, 500);
}

async function listRequestTrelloCardIds(requestId: string | null, fallbackCardId: string | null) {
  const ids = new Set<string>();
  if (fallbackCardId) ids.add(fallbackCardId);
  if (!requestId) return [...ids];

  const rows = await supabaseRequest<MasterRequestTrelloRow[]>("master_requests", undefined, {
    select: "request_id,trello_card_id,trello_card_url,updated_at",
    request_id: `eq.${encodeFilterValue(requestId)}`,
    order: "updated_at.desc",
    limit: 500,
  });

  for (const row of rows) {
    const cardId = trelloCardIdFromValue(row.trello_card_id) || trelloCardIdFromValue(row.trello_card_url);
    if (cardId) ids.add(cardId);
  }
  return [...ids];
}

export function enrichSupplierSalesWithUniqueRequestTrelloCards(
  saleRows: SupplierSaleRow[],
  masterRows: Array<{
    request_id?: string | null;
    trello_card_id?: string | null;
    trello_card_url?: string | null;
  }>,
) {
  const cardsByRequest = new Map<string, Set<string>>();
  for (const masterRow of masterRows) {
    const requestId = nullableText(masterRow.request_id, 160);
    const cardId = trelloCardIdFromValue(masterRow.trello_card_id) || trelloCardIdFromValue(masterRow.trello_card_url);
    if (!requestId || !cardId) continue;
    const cardIds = cardsByRequest.get(requestId) || new Set<string>();
    cardIds.add(cardId);
    cardsByRequest.set(requestId, cardIds);
  }

  return saleRows.map((row) => {
    if (trelloCardIdFromValue(row.trello_card_id)) return row;
    const requestId = nullableText(row.request_id, 160);
    if (!requestId) return row;
    const cardIds = cardsByRequest.get(requestId);
    if (!cardIds || cardIds.size !== 1) return row;
    return { ...row, trello_card_id: [...cardIds][0] };
  });
}

async function syncShopifyOrderNumberToSourceTrelloCards(row: SupplierSaleRow, actor?: SupplierSaleActor | null) {
  const orderPrefix = normalizeShopifyOrderTitlePrefix(row.shopify_order_name);
  if (!orderPrefix || !trelloConfigured()) return;

  const requestId = nullableText(row.request_id, 160);
  const fallbackCardId = trelloCardIdFromValue(row.trello_card_id);
  if (!requestId && !fallbackCardId) return;

  try {
    const cardIds = await listRequestTrelloCardIds(requestId, fallbackCardId);
    if (!cardIds.length) return;

    const updated: Array<{ cardId: string; previousName: string | null; nextName: string }> = [];
    const skipped: Array<{ cardId: string; reason: string }> = [];
    const failed: Array<{ cardId: string; error: string }> = [];

    for (const cardId of cardIds) {
      try {
        const card = await getTrelloCard(cardId);
        const nextName = buildShopifyOrderTrelloTitle(card.name || "", orderPrefix);
        if (!nextName) {
          skipped.push({ cardId, reason: "missing_order_name" });
          continue;
        }
        if (nextName === cleanText(card.name, 1000)) {
          skipped.push({ cardId, reason: "already_current" });
          continue;
        }
        await updateTrelloCard(cardId, { name: nextName });
        updated.push({ cardId, previousName: nullableText(card.name, 500), nextName });
      } catch (error) {
        failed.push({ cardId, error: error instanceof Error ? error.message : "unknown_error" });
      }
    }

    await insertEvent({
      saleId: row.id,
      eventType: failed.length ? "source_trello_order_title_sync_failed" : "source_trello_order_title_synced",
      actor,
      idempotencyKey: `supplier-sale:${row.id}:source-trello-order-title:${hashPayload({
        orderPrefix,
        cardIds,
        failed: failed.map((entry) => entry.cardId),
      })}`,
      payload: {
        request_id: requestId,
        shopify_order_name: orderPrefix,
        updated,
        skipped,
        failed,
      },
    });
  } catch (error) {
    await insertEvent({
      saleId: row.id,
      eventType: "source_trello_order_title_sync_failed",
      actor,
      idempotencyKey: `supplier-sale:${row.id}:source-trello-order-title:error:${hashPayload({
        orderPrefix,
        requestId,
        message: error instanceof Error ? error.message : "unknown_error",
      })}`,
      payload: {
        request_id: requestId,
        shopify_order_name: orderPrefix,
        error: error instanceof Error ? error.message : "unknown_error",
      },
    });
  }
}

export async function upsertSupplierSale(input: SupplierSaleInput, actor?: SupplierSaleActor | null) {
  let existing: SupplierSaleRow | null = await fetchExistingSaleRow(input);
  const differentOrder = input.source === "shopify" && input.shopifyOrderId && existing?.shopify_order_id
    && !sameShopifyOrder(input.shopifyOrderId, existing.shopify_order_id);
  if (differentOrder && existing) {
    const sourceRow = existing;
    input = {
      ...input,
      offerId: null,
      metadata: {
        ...input.metadata,
        source_offer_reference: {
          offer_id: input.offerId || sourceRow.offer_id,
          sale_id: sourceRow.id,
          shopify_order_id: sourceRow.shopify_order_id,
          shopify_order_name: sourceRow.shopify_order_name,
        },
        post_order_review: {
          status: "change_requested",
          eventId: `shopify-order-reference:${input.shopifyOrderId}`,
          message: `Diese Shopify-Bestellung verwendet dieselbe Angebotsreferenz wie ${sourceRow.shopify_order_name || sourceRow.offer_number}. Vor der Vergabe bitte aktuelle Positionen, Mengen, Liefertermin und Designs dieser Bestellung pruefen.`,
        },
      },
      idempotencyKey: `supplier-sale:shopify-order:${input.shopifyOrderId}:import`,
    };
    existing = null;
  } else if (existing?.metadata?.source_offer_reference && input.source === "shopify") {
    input = { ...input, offerId: null, idempotencyKey: `supplier-sale:shopify-order:${input.shopifyOrderId}:import` };
  }
  const payload = buildSalePayload(input, existing);
  const recommendation = deriveSupplierRecommendation(input.lineItems);
  const rows = existing
    ? await supabaseRequest<SupplierSaleRow[]>(
        "supplier_sales",
        {
          method: "PATCH",
          body: JSON.stringify(payload),
          headers: { Prefer: "return=representation" },
        },
        { id: `eq.${existing.id}`, updated_at: `eq.${existing.updated_at}`, select: "*", limit: 1 },
      )
    : await supabaseRequest<SupplierSaleRow[]>(
        upsertPath("supplier_sales", "sale_key"),
        {
          method: "POST",
          body: JSON.stringify(payload),
          headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        },
      );

  const saleRow = rows[0];
  if (!saleRow) throw new QuoteValidationError("Die Vergabe wurde gleichzeitig geändert; der Import wurde nicht übernommen.", [], 409);
  const items = await replaceSaleItems(saleRow.id, recommendation.lineItems);
  await insertEvent({
    saleId: saleRow.id,
    eventType: existing ? "sale_updated" : "sale_upserted",
    actor,
    idempotencyKey: nullableText(input.idempotencyKey, 260) || `supplier-sale:${saleRow.sale_key}:upsert:${hashPayload({
      payment: saleRow.shopify_payment_status,
      total: saleRow.total_price,
      items: items.length,
    })}`,
    payload: {
      sale_key: saleRow.sale_key,
      shopify_order_id: saleRow.shopify_order_id,
      recommended_supplier: saleRow.recommended_supplier,
      payment_status: saleRow.shopify_payment_status,
    },
  });

  // Multiple real orders may share the source card. Do not alternate its title.
  if (!saleRow.metadata?.source_offer_reference) await syncShopifyOrderNumberToSourceTrelloCards(saleRow, actor);

  if (saleRow.assignment_status === "ready_to_assign" && !saleRow.active_task_id && supplierAssignmentTasksEnabled()) {
    await ensureSupplierAssignmentTask(saleRow.id, actor || undefined).catch(async (error) => {
      await patchSaleRow(saleRow.id, {
        task_sync_status: "failed",
        task_sync_error: error instanceof Error ? error.message : "Aufgabe konnte nicht erstellt werden.",
      });
    });
  } else if (saleRow.assignment_status === "ready_to_assign" && !supplierAssignmentTasksEnabled()) {
    await patchSaleRow(saleRow.id, {
      active_task_id: null,
      task_sync_status: "skipped",
      task_sync_error: null,
    }).catch(() => null);
  }

  return getSupplierSale(saleRow.id);
}

export async function upsertSupplierSaleFromPayload(payload: unknown, actor?: SupplierSaleActor | null) {
  const parsed = buildSupplierSaleInputFromPayload(payload);
  const sale = await upsertSupplierSale(parsed.sale, actor);
  return { sale, warnings: parsed.warnings };
}

async function mergeShopifyOrderIntoExistingSale(row: SupplierSaleRow, order: JsonRecord, domain: string, actor?: SupplierSaleActor | null) {
  const parsed = buildSupplierSaleInputFromPayload(shopifyOrderPayloadFromGraphql(order, domain));
  const input = parsed.sale;
  const recommendation = deriveSupplierRecommendation(input.lineItems);
  const basePayload = buildSalePayload(input, row);
  const mergedMetadata = {
    ...jsonRecord(basePayload.metadata),
  };
  delete mergedMetadata.shopify_link_guard;
  const payload = {
    ...basePayload,
    metadata: mergedMetadata,
    sale_key: row.sale_key,
    source: row.source || "neontrip-offers",
    offer_id: row.offer_id,
    offer_number: row.offer_number || input.offerNumber || null,
    document_reference: row.document_reference || input.documentReference || null,
  } as Omit<ReturnType<typeof buildSalePayload>, "metadata"> & { metadata: JsonRecord };
  const shopifyOrderId = nullableText(payload.shopify_order_id, 180);
  if (shopifyOrderId) {
    const duplicateRows = await supabaseRequest<Array<{ id: string; shopify_order_id: string | null }>>("supplier_sales", undefined, {
      select: "id,shopify_order_id",
      shopify_order_id: `eq.${shopifyOrderId}`,
      limit: 2,
    });
    const duplicate = duplicateRows.find((candidate) => candidate.id !== row.id);
    if (duplicate) {
      payload.shopify_order_id = row.shopify_order_id || null;
      payload.metadata = {
        ...jsonRecord(payload.metadata),
        merged_shopify_order_id: shopifyOrderId,
        merged_shopify_sale_id: duplicate.id,
      };
    }
  }
  const rows = await supabaseRequest<SupplierSaleRow[]>(
    "supplier_sales",
    {
      method: "PATCH",
      body: JSON.stringify(payload),
      headers: { Prefer: "return=representation" },
    },
    { id: `eq.${row.id}`, updated_at: `eq.${row.updated_at}`, select: "*", limit: 1 },
  );
  const saleRow = rows[0];
  if (!saleRow) throw new Error("Bestehende Vergabezeile konnte nicht mit Shopify-Daten aktualisiert werden.");
  await replaceSaleItems(saleRow.id, recommendation.lineItems);
  await insertEvent({
    saleId: saleRow.id,
    eventType: "sale_updated",
    actor,
    idempotencyKey: `supplier-sale:${saleRow.id}:merge-shopify:${input.shopifyOrderId || input.shopifyOrderName || hashPayload(order)}`,
    payload: {
      sale_key: saleRow.sale_key,
      shopify_order_id: saleRow.shopify_order_id,
      recommended_supplier: saleRow.recommended_supplier,
      payment_status: saleRow.shopify_payment_status,
      merge_source: "unlinked_active_shopify_reconciliation",
    },
  });
  return { sale: await getSupplierSale(saleRow.id), warnings: parsed.warnings };
}

function buildSupplierShopifyMismatchWatchdogAlert(
  row: SupplierSaleRow,
  order: JsonRecord,
): SupplierShopifyMismatchWatchdogAlert | null {
  const offerSnapshot = jsonRecord(row.offer_snapshot);
  const offer = jsonRecord(offerSnapshot.offer);
  const snapshotCustomer = jsonRecord(offerSnapshot.customer);
  const shopifyCustomer = jsonRecord(order.customer);
  const offerAcceptedAt = nullableText(offer.acceptedAt, 80);
  const shopifyCreatedAt = recordString(order, ["createdAt", "created_at"], 80);
  if (!offerAcceptedAt || !shopifyCreatedAt) return null;

  const offerAcceptedMs = Date.parse(offerAcceptedAt);
  const shopifyCreatedMs = Date.parse(shopifyCreatedAt);
  if (!Number.isFinite(offerAcceptedMs) || !Number.isFinite(shopifyCreatedMs)) return null;
  const orderPredatesAcceptance = shopifyCreatedMs < offerAcceptedMs - 60 * 60 * 1000;
  if (!orderPredatesAcceptance) return null;

  const offerEmail = lowerNullable(
    row.customer_email || recordString(snapshotCustomer, ["email", "signerEmail"], 260),
    260,
  );
  const shopifyEmails = [
    lowerNullable(recordString(order, ["email"], 260), 260),
    lowerNullable(recordString(shopifyCustomer, ["email"], 260), 260),
  ].filter((value): value is string => Boolean(value));
  const customerMismatch = Boolean(offerEmail && shopifyEmails.length && !shopifyEmails.includes(offerEmail));
  if (!customerMismatch) return null;

  const offerTotal = numericValue(row.total_price);
  const shopifyTotal = numericValue(
    shopifyMoneyAmount(order.totalPriceSet) || recordString(order, ["totalPrice", "total_price"], 80),
  );
  const totalMismatch = offerTotal !== null && shopifyTotal !== null && Math.abs(offerTotal - shopifyTotal) >= 0.05;
  if (!totalMismatch || offerTotal === null || shopifyTotal === null) return null;

  return {
    code: "supplier_shopify_impossible_link",
    severity: "critical",
    saleId: row.id,
    offerId: row.offer_id,
    offerNumber: row.offer_number,
    documentReference: row.document_reference,
    shopifyOrderId: shopifyOrderNumericId(order.id),
    shopifyOrderName: recordString(order, ["name"], 120),
    offerAcceptedAt,
    shopifyCreatedAt,
    offerTotal,
    shopifyTotal,
    orderPredatesAcceptance: true,
    customerMismatch: true,
    totalMismatch: true,
  };
}

function supplierShopifyLinkGuardFingerprint(alert: SupplierShopifyMismatchWatchdogAlert) {
  return [
    alert.code,
    alert.saleId,
    alert.shopifyOrderId || alert.shopifyOrderName || "unknown-order",
    alert.offerAcceptedAt,
  ].join(":");
}

async function persistSupplierShopifyLinkGuard(
  row: SupplierSaleRow,
  alert: SupplierShopifyMismatchWatchdogAlert,
) {
  const fingerprint = supplierShopifyLinkGuardFingerprint(alert);
  const existingGuard = jsonRecord(jsonRecord(row.metadata).shopify_link_guard);
  if (nullableText(existingGuard.fingerprint, 500) === fingerprint) return false;

  await patchSaleRow(row.id, {
    metadata: {
      ...jsonRecord(row.metadata),
      shopify_link_guard: {
        code: alert.code,
        fingerprint,
        blocked: true,
        candidate_order_id: alert.shopifyOrderId,
        candidate_order_name: alert.shopifyOrderName,
        offer_accepted_at: alert.offerAcceptedAt,
        order_created_at: alert.shopifyCreatedAt,
        detected_at: new Date().toISOString(),
      },
    },
  });
  return true;
}

function shopifyOrderNumericId(gid: unknown) {
  const text = nullableText(gid, 260);
  return text?.match(/\/Order\/(\d+)$/)?.[1] || null;
}

function shopifyMoneyAmount(value: unknown) {
  return recordString(jsonRecord(jsonRecord(value).shopMoney), ["amount"], 80);
}

function shopifyAddressPayload(value: unknown) {
  const address = jsonRecord(value);
  return {
    name: recordString(address, ["name"], 260),
    company: recordString(address, ["company"], 260),
    email: recordString(address, ["email"], 260),
    phone: recordString(address, ["phone"], 120),
    address1: recordString(address, ["address1"], 260),
    address2: recordString(address, ["address2"], 260),
    city: recordString(address, ["city"], 160),
    zip: recordString(address, ["zip"], 80),
    country: recordString(address, ["country", "countryCodeV2"], 120),
  };
}

function shopifyCustomAttributes(value: unknown) {
  return arrayRecords(value).map((attribute) => ({
    name: recordString(attribute, ["key", "name"], 120),
    value: recordString(attribute, ["value"], 500),
  })).filter((attribute) => attribute.name || attribute.value);
}

function shopifyOrderPayloadFromGraphql(order: JsonRecord, domain: string) {
  const orderGid = recordString(order, ["id"], 260);
  const numericId = shopifyOrderNumericId(orderGid);
  const customer = jsonRecord(order.customer);
  const currency = nestedString(order, ["totalPriceSet", "shopMoney", "currencyCode"], 12) || "EUR";
  return {
    id: numericId || orderGid,
    admin_graphql_api_id: orderGid,
    name: recordString(order, ["name"], 120),
    admin_url: numericId ? `https://${domain}/admin/orders/${numericId}` : null,
    order_status_url: recordString(order, ["statusPageUrl"], 1000),
    cancelled_at: recordString(order, ["cancelledAt"], 80),
    cancel_reason: recordString(order, ["cancelReason"], 120),
    financial_status: recordString(order, ["displayFinancialStatus"], 80)?.toLowerCase(),
    fulfillment_status: recordString(order, ["displayFulfillmentStatus"], 120)?.toLowerCase(),
    tags: Array.isArray(order.tags) ? order.tags.map((tag) => cleanText(tag, 120)).filter(Boolean) : [],
    created_at: recordString(order, ["createdAt"], 80),
    processed_at: recordString(order, ["processedAt"], 80),
    currency,
    email: recordString(order, ["email"], 260) || recordString(customer, ["email"], 260),
    phone: recordString(order, ["phone"], 120) || recordString(customer, ["phone"], 120),
    total_price: shopifyMoneyAmount(order.totalPriceSet),
    subtotal_price: shopifyMoneyAmount(order.subtotalPriceSet),
    customer: {
      first_name: recordString(customer, ["firstName"], 120),
      last_name: recordString(customer, ["lastName"], 120),
      email: recordString(customer, ["email"], 260),
      phone: recordString(customer, ["phone"], 120),
    },
    billing_address: shopifyAddressPayload(order.billingAddress),
    shipping_address: shopifyAddressPayload(order.shippingAddress),
    note_attributes: shopifyCustomAttributes(order.customAttributes),
    line_items: arrayRecords(jsonRecord(order.lineItems).nodes).map((item) => ({
      id: recordString(item, ["id"], 260),
      title: recordString(item, ["title", "name"], 500),
      sku: recordString(item, ["sku"], 120),
      variant_title: recordString(item, ["variantTitle"], 500),
      quantity: numericValue(item.quantity) || 1,
      product_type: nestedString(item, ["product", "productType"], 160),
      image: { src: nestedString(item, ["image", "url"], 1000) || nestedString(item, ["variant", "image", "url"], 1000) },
      properties: shopifyCustomAttributes(item.customAttributes),
    })),
    idempotencyKey: orderGid ? `shopify-order:${orderGid}:supplier-sales:v1` : undefined,
  };
}

function shopifyReconcileDays(daysBack?: number | string | null) {
  const requested = Number(daysBack || process.env.SHOPIFY_SUPPLIER_SALES_RECONCILE_DAYS || 90);
  return Number.isFinite(requested) ? Math.min(Math.max(requested, 1), 365) : 90;
}

function shopifyReconcileSince(daysBack?: number | string | null) {
  const days = shopifyReconcileDays(daysBack);
  const since = new Date();
  since.setUTCDate(since.getUTCDate() - days);
  return since.toISOString().slice(0, 10);
}

function completedOfferFeedEntry(entry: JsonRecord): CompletedOfferFeedEntry {
  return {
    offerId: recordString(entry, ["offerId"], 180),
    offerNumber: recordString(entry, ["offerNumber"], 180),
    documentReference: recordString(entry, ["documentReference"], 180),
    status: recordString(entry, ["status"], 80),
    acceptedAt: recordString(entry, ["acceptedAt"], 80),
    updatedAt: recordString(entry, ["updatedAt"], 80),
    payload: entry.payload,
  };
}

async function fetchCompletedOffersFeed(options?: { limit?: number }): Promise<CompletedOfferFeedResult> {
  const baseUrl = offersAppBaseUrl();
  const tokens = offersInternalApiKeys();
  if (!baseUrl || !tokens.length) {
    return {
      status: "skipped",
      configured: false,
      sales: [],
      checked: 0,
      failed: 0,
      errors: [],
      warnings: ["Completed-Offers Pull ist nicht konfiguriert."],
    };
  }

  const url = new URL("/api/internal/offers/completed-sales", baseUrl);
  url.searchParams.set("limit", String(Math.min(Math.max(Number(options?.limit || 50), 1), 100)));
  let response: Response | null = null;
  let body: unknown = null;
  let authFallbacks = 0;
  try {
    for (const [index, token] of tokens.entries()) {
      response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(15_000)
      });
      body = await response.json().catch(() => null);
      if (response.ok && jsonRecord(body).ok) break;
      if ((response.status === 401 || response.status === 403) && index < tokens.length - 1) {
        authFallbacks += 1;
        continue;
      }
      break;
    }
  } catch (error) {
    return {
      status: "failed",
      configured: true,
      sales: [],
      checked: 0,
      failed: 1,
      errors: [{ offerId: null, error: error instanceof Error ? error.message : "Completed-Offers Feed konnte nicht aufgerufen werden." }],
      warnings: [],
    };
  }

  if (!response) {
    return {
      status: "failed",
      configured: true,
      sales: [],
      checked: 0,
      failed: 1,
      errors: [{ offerId: null, error: "Completed-Offers Feed konnte nicht aufgerufen werden." }],
      warnings: [],
    };
  }
  if (!response.ok || !jsonRecord(body).ok) {
    const message = recordString(jsonRecord(body), ["error", "message", "code"], 240) || `Completed-Offers Feed HTTP ${response.status}`;
    return {
      status: "failed",
      configured: true,
      sales: [],
      checked: 0,
      failed: 1,
      errors: [{ offerId: null, error: message }],
      warnings: [],
    };
  }

  const sales = arrayRecords(jsonRecord(body).sales).map(completedOfferFeedEntry);
  return {
    status: "synced",
    configured: true,
    sales,
    checked: sales.length,
    failed: 0,
    errors: [],
    warnings: authFallbacks > 0
      ? ["Completed-Offers Pull nutzt einen alternativen internen Server-Key. NEONTRIP_OFFERS_INTERNAL_API_KEY sollte in Ops und Angebote-App angeglichen werden."]
      : [],
  };
}

async function syncRecentShopifyOrdersFromAdmin(
  actor?: SupplierSaleActor | null,
  options?: { daysBack?: number | string | null; maxPages?: number },
) {
  const daysBack = shopifyReconcileDays(options?.daysBack);
  const config = shopifyConfig();
  if (!config) {
    return {
      status: "skipped" as const,
      checked: 0,
      upserted: 0,
      skippedExisting: 0,
      skippedSupplierTagged: 0,
      skippedInternal: 0,
      pagesChecked: 0,
      daysBack,
      truncated: false,
      failed: 0,
      errors: [] as Array<{ offerId: string | null; error: string }>,
      warnings: ["Shopify Admin API ist nicht konfiguriert; Shopify-Fallback wurde uebersprungen."],
    };
  }

  const pageSize = 100;
  const maxPages = Math.min(Math.max(Number(options?.maxPages || 50), 1), 50);
  const since = shopifyReconcileSince(daysBack);
  const errors: Array<{ offerId: string | null; error: string }> = [];
  const warnings: string[] = [];
  let checked = 0;
  let upserted = 0;
  let skippedExisting = 0;
  let skippedSupplierTagged = 0;
  let skippedInternal = 0;
  let pagesChecked = 0;
  let afterCursor: string | null = null;
  let hasNextPage = true;

  while (hasNextPage && pagesChecked < maxPages) {
    let response: Response;
    try {
      response = await fetch(`https://${config.domain}/admin/api/${config.version}/graphql.json`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Shopify-Access-Token": config.token,
        },
        body: JSON.stringify({
          query: `
            query SupplierSalesRecentOrders($first: Int!, $after: String, $query: String!) {
              orders(first: $first, after: $after, query: $query, sortKey: CREATED_AT, reverse: true) {
                nodes {
                  id
                  name
                  email
                  phone
                  tags
                  statusPageUrl
                  createdAt
                  processedAt
                  cancelledAt
                  cancelReason
                  displayFinancialStatus
                  displayFulfillmentStatus
                  customAttributes { key value }
                  totalPriceSet { shopMoney { amount currencyCode } }
                  subtotalPriceSet { shopMoney { amount currencyCode } }
                  customer { firstName lastName email phone }
                  billingAddress { name company phone address1 address2 city zip country countryCodeV2 }
                  shippingAddress { name company phone address1 address2 city zip country countryCodeV2 }
                  lineItems(first: 50) {
                    nodes {
                      id
                      title
                      sku
                      quantity
                      variantTitle
                      customAttributes { key value }
                      image { url }
                      variant { image { url } }
                      product { productType }
                    }
                  }
                }
                pageInfo { hasNextPage endCursor }
              }
            }
          `,
          variables: { first: pageSize, after: afterCursor, query: `created_at:>=${since}` },
        }),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (error) {
      errors.push({
        offerId: null,
        error: error instanceof Error ? error.message : "Shopify Orders-Fallback konnte nicht aufgerufen werden.",
      });
      break;
    }

    const body = await response.json().catch(() => null) as JsonRecord | null;
    if (!response.ok) {
      errors.push({ offerId: null, error: `Shopify Orders-Fallback HTTP ${response.status}` });
      break;
    }
    const graphErrors = arrayRecords(body?.errors);
    if (graphErrors.length) {
      errors.push({
        offerId: null,
        error: graphErrors.map((error) => cleanText(error.message || JSON.stringify(error), 200)).filter(Boolean).join("; ") || "Shopify Orders-Fallback fehlgeschlagen.",
      });
      break;
    }

    pagesChecked += 1;
    const connection = jsonRecord(jsonRecord(body?.data).orders);
    const orders = arrayRecords(connection.nodes);
    checked += orders.length;
    for (const order of orders) {
      try {
        const parsed = buildSupplierSaleInputFromPayload(shopifyOrderPayloadFromGraphql(order, config.domain));
        if (isNonProductionShopifyInput(parsed.sale)) {
          skippedInternal += 1;
          continue;
        }
        const existing = await fetchExistingSaleRow(parsed.sale);
        const sameOrder = existing && sameShopifyOrder(existing.shopify_order_id, parsed.sale.shopifyOrderId);
        if ((!existing || (existing.shopify_order_id && !sameOrder)) && assignedSupplierFromShopifyTags(parsed.sale)) {
          skippedSupplierTagged += 1;
          continue;
        }
        if (existing?.shopify_order_id && sameOrder) {
          skippedExisting += 1;
          continue;
        }
        if (existing?.shopify_order_id && parsed.sale.lineItems.every((item) => {
          // Classify the position itself. A sign's description may include
          // "Montageschablone" or shipping instructions without becoming a surcharge.
          const sections = arrayRecords(item.rawLineItem?.properties || item.rawLineItem?.customAttributes)
            .filter(p => /^(bereich|section|category|product type)$/i.test(String(p.name || p.key)));
          return isNonProductionLine({ ...item, description: null, rawLineItem: { properties: sections } })
            || /^(aufpreis|liefertermin)\b/i.test(cleanText(item.title, 500));
        })) {
          // A separately invoiced shipping/payment surcharge is not a new sign.
          skippedExisting += 1;
          continue;
        }
        await upsertSupplierSale(parsed.sale, actor);
        upserted += 1;
      } catch (error) {
        errors.push({
          offerId: recordString(order, ["name", "id"], 160),
          error: error instanceof Error ? error.message : "Shopify Order konnte nicht synchronisiert werden.",
        });
      }
    }

    const pageInfo = jsonRecord(connection.pageInfo);
    hasNextPage = pageInfo.hasNextPage === true;
    afterCursor = recordString(pageInfo, ["endCursor"], 500);
    if (hasNextPage && !afterCursor) {
      errors.push({
        offerId: null,
        error: "Shopify meldet eine weitere Seite, aber keinen Cursor. Der Abgleich kann sicher wiederholt werden.",
      });
      break;
    }
  }

  const truncated = hasNextPage && pagesChecked >= maxPages;
  if (truncated) {
    const warning = `Shopify-Abgleich nach ${maxPages} Seiten abgebrochen; das ${daysBack}-Tage-Fenster ist noch nicht vollstaendig.`;
    warnings.push(warning);
    errors.push({ offerId: null, error: warning });
  }

  return {
    status: errors.length ? "failed" as const : "synced" as const,
    checked,
    upserted,
    skippedExisting,
    skippedSupplierTagged,
    skippedInternal,
    pagesChecked,
    daysBack,
    truncated,
    failed: errors.length,
    errors,
    warnings,
  };
}

async function fetchShopifyOrderByGid(config: NonNullable<ReturnType<typeof shopifyConfig>>, orderGid: string) {
  const response = await fetch(`https://${config.domain}/admin/api/${config.version}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": config.token,
    },
    body: JSON.stringify({
      query: `
        query SupplierSalesOrderById($id: ID!) {
          node(id: $id) {
            ... on Order {
              id
              name
              email
              phone
              tags
              statusPageUrl
              createdAt
              processedAt
              cancelledAt
              cancelReason
              displayFinancialStatus
              displayFulfillmentStatus
              customAttributes { key value }
              totalPriceSet { shopMoney { amount currencyCode } }
              subtotalPriceSet { shopMoney { amount currencyCode } }
              customer { firstName lastName email phone }
              billingAddress { name company phone address1 address2 city zip country countryCodeV2 }
              shippingAddress { name company phone address1 address2 city zip country countryCodeV2 }
              lineItems(first: 50) {
                nodes {
                  id
                  title
                  sku
                  quantity
                  variantTitle
                  customAttributes { key value }
                  image { url }
                  variant { image { url } }
                  product { productType }
                }
              }
            }
          }
        }
      `,
      variables: { id: orderGid },
    }),
    signal: AbortSignal.timeout(12_000),
  });
  const body = await response.json().catch(() => null) as JsonRecord | null;
  if (!response.ok) return { order: null as JsonRecord | null, error: `Shopify Order-Abgleich HTTP ${response.status}` };
  const graphErrors = arrayRecords(body?.errors);
  if (graphErrors.length) {
    return {
      order: null as JsonRecord | null,
      error: graphErrors.map((error) => cleanText(error.message || JSON.stringify(error), 200)).filter(Boolean).join("; ") || "Shopify Order-Abgleich fehlgeschlagen.",
    };
  }
  const order = jsonRecord(jsonRecord(body?.data).node);
  return { order: Object.keys(order).length ? order : null, error: null as string | null };
}

async function syncActiveSupplierSalesFromShopifyAdmin(
  actor?: SupplierSaleActor | null,
  options?: { limit?: number; complete?: boolean; deadline?: number },
) {
  const config = shopifyConfig();
  if (!config) {
    return {
      status: "skipped" as const,
      checked: 0,
      candidates: 0,
      remaining: 0,
      truncated: false,
      upserted: 0,
      failed: 0,
      errors: [] as Array<{ offerId: string | null; error: string }>,
      warnings: ["Shopify Admin API ist nicht konfiguriert; aktiver Vergabe-Abgleich wurde uebersprungen."],
    };
  }

  const limit = Math.min(Math.max(Number(options?.limit || 50), 1), 100);
  // The scheduled recovery must cover every candidate, independently of the
  // Offers feed limit. Snapshot all pages before writes change eligibility/order.
  const readCandidates = async (filters: Record<string, string>, pageSize: number) => {
    if (!options?.complete) return supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*", ...filters, shopify_order_id: "not.is.null",
      order: "updated_at.desc,created_at.desc", limit: pageSize,
    });
    const rows: SupplierSaleRow[] = [];
    const signal = AbortSignal.timeout(25_000);
    let cursor: string | null = null;
    while (true) {
      signal.throwIfAborted();
      const page: SupplierSaleRow[] = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", { signal }, {
        select: "*", ...filters, shopify_order_id: "not.is.null",
        order: "id.asc", limit: pageSize, ...(cursor ? { id: `gt.${cursor}` } : {}),
      });
      // Do not infer completion from a short page: the server may cap its size.
      if (!page.length) return rows;
      for (const row of page) {
        if (!row.id || (cursor !== null && row.id <= cursor)) {
          throw new Error("Aktive Shopify-Vergabezeilen konnten nicht vollstaendig und eindeutig gelesen werden.");
        }
        rows.push(row);
        cursor = row.id;
      }
    }
  };
  const staleAssignedRows = await readCandidates({
    assignment_status: "eq.assigned", shopify_tag_sync_status: "not.eq.synced",
  }, limit);
  const remainingLimit = options?.complete ? limit : Math.max(limit - staleAssignedRows.length, 0);
  const unassignedRows = remainingLimit > 0 ? await readCandidates({
    assignment_status: "not.in.(assigned,in_production,completed,canceled)",
  }, remainingLimit) : [];
  const activeRows = [...staleAssignedRows, ...unassignedRows];
  if (new Set(activeRows.map(row => row.id)).size !== activeRows.length) {
    throw new Error("Eine Vergabe hat waehrend der Kandidatensuche ihren Status gewechselt. Der Abgleich wurde nicht gestartet.");
  }

  const errors: Array<{ offerId: string | null; error: string }> = [];
  const warnings: string[] = [];
  let upserted = 0;
  let checked = 0;
  let remaining = 0;
  for (const row of activeRows) {
    // Stop only between records; never abort a partially written row/items pair.
    if (options?.complete && Date.now() >= (options.deadline ?? Infinity)) {
      remaining = activeRows.length - checked;
      errors.push({ offerId: null, error: `Zeitbudget erreicht: ${remaining} von ${activeRows.length} aktiven Shopify-Vergabezeilen noch nicht geprueft.` });
      break;
    }
    checked += 1;
    try {
      const orderGid = shopifyOrderGid(row);
      if (!orderGid) {
        throw new Error("Shopify Order-ID fehlt oder ist ungueltig; kein Abgleich moeglich.");
      }
      const fetched = await fetchShopifyOrderByGid(config, orderGid);
      if (!fetched.order) {
        throw new Error(fetched.error || "Shopify-Bestellung wurde nicht gefunden; Vergabe blieb unveraendert.");
      }
      await mergeShopifyOrderIntoExistingSale(row, fetched.order, config.domain, actor);
      upserted += 1;
    } catch (error) {
      errors.push({
        offerId: row.offer_id || row.offer_number || row.sale_key,
        error: compactErrorMessage(error, "Aktive Vergabe konnte nicht mit Shopify abgeglichen werden."),
      });
    }
  }

  return {
    status: errors.length ? "failed" as const : "synced" as const,
    checked,
    candidates: activeRows.length,
    remaining,
    truncated: remaining > 0,
    upserted,
    failed: errors.length,
    errors,
    warnings,
  };
}

async function syncUnlinkedActiveSupplierSalesFromShopifyAdmin(
  actor?: SupplierSaleActor | null,
  options?: { limit?: number },
) {
  const config = shopifyConfig();
  if (!config) {
    return {
      status: "skipped" as const,
      checked: 0,
      upserted: 0,
      failed: 0,
      errors: [] as Array<{ offerId: string | null; error: string }>,
      warnings: ["Shopify Admin API ist nicht konfiguriert; unverknuepfte aktive Vergabezeilen wurden nicht abgeglichen."],
      watchdogAlerts: [] as SupplierShopifyMismatchWatchdogAlert[],
    };
  }

  const limit = Math.min(Math.max(Number(options?.limit || 20), 1), 50);
  const activeRows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
    select: "*",
    assignment_status: "not.in.(assigned,in_production,completed,canceled)",
    shopify_order_id: "is.null",
    order: "updated_at.desc,created_at.desc",
    limit,
  });

  const errors: Array<{ offerId: string | null; error: string }> = [];
  const warnings: string[] = [];
  const watchdogAlerts: SupplierShopifyMismatchWatchdogAlert[] = [];
  let upserted = 0;
  for (const row of activeRows) {
    try {
      const localLookup = await findLocalShopifyOrderGid(row);
      const lookup = localLookup.orderGid ? localLookup : await findShopifyOrderGid(config, row);
      if (!lookup.orderGid) {
        if (warnings.length < 5) warnings.push(`${row.offer_number || row.document_reference || row.sale_key}: ${lookup.error || "Keine eindeutige Shopify Order gefunden."}`);
        continue;
      }
      const fetched = await fetchShopifyOrderByGid(config, lookup.orderGid);
      if (!fetched.order) {
        if (fetched.error) errors.push({ offerId: row.offer_id || row.offer_number || row.sale_key, error: fetched.error });
        continue;
      }
      const watchdogAlert = buildSupplierShopifyMismatchWatchdogAlert(row, fetched.order);
      if (watchdogAlert) {
        const newlyBlocked = await persistSupplierShopifyLinkGuard(row, watchdogAlert);
        if (newlyBlocked) watchdogAlerts.push(watchdogAlert);
        continue;
      }
      await mergeShopifyOrderIntoExistingSale(row, fetched.order, config.domain, actor);
      upserted += 1;
    } catch (error) {
      errors.push({
        offerId: row.offer_id || row.offer_number || row.sale_key,
        error: compactErrorMessage(error, "Unverknuepfte aktive Vergabezeile konnte nicht mit Shopify abgeglichen werden."),
      });
    }
  }

  return {
    status: errors.length ? "failed" as const : "synced" as const,
    checked: activeRows.length,
    upserted,
    failed: errors.length,
    errors,
    warnings,
    watchdogAlerts,
  };
}

export async function syncSupplierSalesShopifyTags(
  actor?: SupplierSaleActor | null,
  options?: { limit?: number },
) {
  return syncActiveSupplierSalesFromShopifyAdmin(actor, {
    limit: Math.min(Math.max(Number(options?.limit || 50), 1), 100),
  });
}

export async function syncCompletedOffersFromOffersApp(
  actor?: SupplierSaleActor | null,
  options?: { limit?: number },
): Promise<SupplierCompletedOffersSyncResult> {
  const limit = Math.min(Math.max(Number(options?.limit || 50), 1), 100);
  const errors: Array<{ offerId: string | null; error: string }> = [];
  const warnings: string[] = [];
  let completedChecked = 0;
  let completedUpserted = 0;
  let completedFailed = 0;
  // The live caller allows 180 seconds; leave headroom for the in-flight
  // record and the unchanged unlinked-row check. This is not a write abort.
  const activeReconcileDeadline = Date.now() + 2 * 60_000;
  const feed = await fetchCompletedOffersFeed({ limit });
  warnings.push(...feed.warnings);
  if (feed.status === "failed") {
    completedFailed += feed.failed;
    errors.push(...feed.errors);
  } else if (feed.status === "skipped") {
    // Keep the Shopify fallback active even when the offers pull is not configured.
  } else {
    completedChecked = feed.sales.length;
    for (const entry of feed.sales) {
      try {
        const result = await upsertSupplierSaleFromPayload(entry.payload, actor);
        completedUpserted += 1;
        warnings.push(...result.warnings.map((warning) => `${entry.offerId || "offer"}: ${warning}`));
      } catch (error) {
        completedFailed += 1;
        errors.push({
          offerId: entry.offerId,
          error: error instanceof Error ? error.message : "Completed Offer konnte nicht synchronisiert werden."
        });
      }
    }
  }

  const shopify = await syncRecentShopifyOrdersFromAdmin(actor, { daysBack: 90 }).catch((error) => ({
    status: "failed" as const,
    checked: 0,
    upserted: 0,
    skippedExisting: 0,
    skippedSupplierTagged: 0,
    skippedInternal: 0,
    pagesChecked: 0,
    daysBack: 90,
    truncated: false,
    failed: 1,
    errors: [{ offerId: null, error: error instanceof Error ? error.message : "Shopify Orders-Fallback fehlgeschlagen." }],
    warnings: [] as string[],
  }));
  errors.push(...shopify.errors);
  warnings.push(...shopify.warnings);

  const activeShopify = await syncActiveSupplierSalesFromShopifyAdmin(actor, { limit, complete: true, deadline: activeReconcileDeadline }).catch((error) => ({
    status: "failed" as const,
    checked: 0,
    candidates: 0,
    remaining: 0,
    truncated: true,
    upserted: 0,
    failed: 1,
    errors: [{ offerId: null, error: error instanceof Error ? error.message : "Aktive Shopify-Vergabezeilen konnten nicht abgeglichen werden." }],
    warnings: [] as string[],
  }));
  errors.push(...activeShopify.errors);
  warnings.push(...activeShopify.warnings);

  const unlinkedShopify = await syncUnlinkedActiveSupplierSalesFromShopifyAdmin(actor, { limit }).catch((error) => ({
    status: "failed" as const,
    checked: 0,
    upserted: 0,
    failed: 1,
    errors: [{ offerId: null, error: error instanceof Error ? error.message : "Unverknuepfte aktive Vergabezeilen konnten nicht abgeglichen werden." }],
    warnings: [] as string[],
    watchdogAlerts: [] as SupplierShopifyMismatchWatchdogAlert[],
  }));
  errors.push(...unlinkedShopify.errors);
  warnings.push(...unlinkedShopify.warnings);
  const checked = completedChecked + shopify.checked + activeShopify.checked + unlinkedShopify.checked;
  const upserted = completedUpserted + shopify.upserted + activeShopify.upserted + unlinkedShopify.upserted;
  const failed = completedFailed + shopify.failed + activeShopify.failed + unlinkedShopify.failed;
  const completedConfigured = feed.configured;
  const shopifySkipped = shopify.status === "skipped";
  const activeShopifySkipped = activeShopify.status === "skipped";
  const unlinkedShopifySkipped = unlinkedShopify.status === "skipped";
  const status = failed
    ? (upserted > 0 || checked > failed ? "partial" : "failed")
    : (!completedConfigured && shopifySkipped && activeShopifySkipped && unlinkedShopifySkipped ? "skipped" : "synced");
  return {
    status,
    checked,
    upserted,
    failed,
    errors,
    warnings,
    watchdogAlerts: unlinkedShopify.watchdogAlerts,
    sources: {
      completedOffers: { checked: completedChecked, upserted: completedUpserted, failed: completedFailed },
      shopifyOrders: {
        checked: shopify.checked,
        upserted: shopify.upserted,
        failed: shopify.failed,
        skipped: shopifySkipped,
        skippedExisting: shopify.skippedExisting,
        skippedSupplierTagged: shopify.skippedSupplierTagged,
        skippedInternal: shopify.skippedInternal,
        pagesChecked: shopify.pagesChecked,
        daysBack: shopify.daysBack,
        truncated: shopify.truncated,
      },
      activeShopifyRows: {
        checked: activeShopify.checked, upserted: activeShopify.upserted, failed: activeShopify.failed, skipped: activeShopifySkipped,
        candidates: activeShopify.candidates, remaining: activeShopify.remaining, truncated: activeShopify.truncated,
      },
      unlinkedActiveShopifyRows: {
        checked: unlinkedShopify.checked,
        upserted: unlinkedShopify.upserted,
        failed: unlinkedShopify.failed,
        skipped: unlinkedShopifySkipped,
        watchdogAlertCount: unlinkedShopify.watchdogAlerts.length,
      },
    },
  };
}

function supplierSaleLiveSummary(row: SupplierSaleRow) {
  return {
    saleId: row.id,
    offerId: row.offer_id,
    offerNumber: row.offer_number,
    documentReference: row.document_reference,
    source: row.source,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    assignmentStatus: row.assignment_status,
    shopifyTagSyncStatus: row.shopify_tag_sync_status,
    shopifyOrderName: row.shopify_order_name,
  };
}

export async function runSupplierSalesLiveCheck(options?: { limit?: number }): Promise<SupplierSalesLiveCheckResult> {
  const limit = Math.min(Math.max(Number(options?.limit || 10), 1), 25);
  const checkedAt = new Date().toISOString();
  const feed = await fetchCompletedOffersFeed({ limit });
  const latestVergabeRows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
    select: "*",
    order: "created_at.desc,updated_at.desc",
    limit,
  });
  const offerIds = feed.sales.map((entry) => entry.offerId).filter((value): value is string => Boolean(value));
  const matchedRows = offerIds.length
    ? await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
      select: "*",
      offer_id: inList(offerIds),
      order: "created_at.desc,updated_at.desc",
      limit: Math.max(limit, offerIds.length),
    })
    : [];
  const saleByOfferId = new Map(matchedRows.map((row) => [row.offer_id, row]));
  const latestCompletedOffers = feed.sales.map((entry) => {
    const sale = entry.offerId ? saleByOfferId.get(entry.offerId) || null : null;
    return {
      offerId: entry.offerId,
      offerNumber: entry.offerNumber,
      documentReference: entry.documentReference,
      status: entry.status,
      acceptedAt: entry.acceptedAt,
      updatedAt: entry.updatedAt,
      inVergabe: Boolean(sale),
      supplierSale: sale ? {
        saleId: sale.id,
        source: sale.source,
        createdAt: sale.created_at,
        updatedAt: sale.updated_at,
        assignmentStatus: sale.assignment_status,
        shopifyTagSyncStatus: sale.shopify_tag_sync_status,
        shopifyOrderName: sale.shopify_order_name,
      } : null,
    };
  });
  const missingOfferIds = latestCompletedOffers
    .filter((entry) => entry.offerId && !entry.inVergabe)
    .map((entry) => entry.offerId as string);
  const latestVergabeSales = latestVergabeRows.map(supplierSaleLiveSummary);
  const latestCompletedOfferId = latestCompletedOffers[0]?.offerId || null;
  const newestVergabeOfferId = latestVergabeSales[0]?.offerId || null;
  const latestCompletedOfferInTopVergabe = latestCompletedOfferId
    ? latestVergabeSales.some((sale) => sale.offerId === latestCompletedOfferId)
    : null;
  const status = feed.status === "skipped"
    ? "skipped"
    : feed.status === "failed"
      ? "failed"
      : missingOfferIds.length || latestCompletedOfferInTopVergabe === false
        ? "warning"
        : "ok";
  return {
    status,
    checkedAt,
    offersFeed: {
      configured: feed.configured,
      checked: feed.checked,
      failed: feed.failed,
      warnings: feed.warnings,
      errors: feed.errors,
    },
    latestCompletedOffers,
    latestVergabeSales,
    missingOfferIds,
    sortCheck: {
      order: "created_at.desc,updated_at.desc",
      latestCompletedOfferId,
      newestVergabeOfferId,
      latestCompletedOfferInTopVergabe,
    },
  };
}

// The visibility/rush rules use JSON signals, so every SQL-matching row must be
// inspected before applying the client page or publishing board counts.
async function fetchSupplierBoardRows<T extends { id: string }>(table: "supplier_sales" | "supplier_sale_items" | "supplier_sale_events", query: Record<string, string | number | boolean | null>, signal: AbortSignal) {
  const result: T[] = [];
  const seen = new Set<string>();
  for (let offset = 0; offset < 100000; ) {
    signal.throwIfAborted();
    const rows = await supabaseRequest<T[]>(table, { signal }, { ...query, limit: 500, offset });
    if (!rows.length) return result;
    for (const row of rows) {
      if (seen.has(row.id)) throw new QuoteValidationError("Sales-Daten haben sich waehrend des Lesens geaendert. Bitte neu laden.", ["sales_list_changed"], 409);
      seen.add(row.id);
    }
    result.push(...rows);
    offset += rows.length;
  }
  throw new QuoteValidationError("Sales-Liste konnte nicht vollstaendig gelesen werden.", ["sales_list_incomplete"], 422);
}

export async function listSupplierSalesBoard(options?: {
  scope?: "active" | "ready" | "payment" | "assigned" | "deadline" | "sync" | "all";
  supplier?: SupplierSaleSupplier | SupplierSaleRecommendation | "all" | null;
  payment?: SupplierSalePaymentStatus | "unpaid" | "all" | null;
  urgency?: SupplierSaleUrgencyFilter | null;
  query?: string | null;
  limit?: number;
  offset?: number;
}): Promise<SupplierSaleBoard> {
  const scope = options?.scope || "active";
  const { limit: requestedLimit, offset } = normalizeOpsListPage(options || {}, 50, 500);
  const supplier = options?.supplier;
  if (supplier && supplier !== "all" && !(SUPPLIER_RECOMMENDATIONS as readonly string[]).includes(supplier)) throw new QuoteValidationError("Supplier-Filter ist ungueltig.", ["invalid_supplier"], 422);
  const search = nullableText(options?.query, 160)?.toLowerCase();
  const filters: string[] = [];
  if (supplier && supplier !== "all") filters.push(`or(assigned_supplier.eq.${supplier},recommended_supplier.eq.${supplier})`);
  // A literal alphanumeric token is a safe SQL prefilter even when q contains PostgREST
  // operators or wildcard characters. The complete literal substring check remains below.
  const searchToken = search?.match(/[\p{L}\p{N}]+/gu)?.sort((a, b) => b.length - a.length)[0];
  if (searchToken) filters.push(`or(${["customer_name", "customer_email", "shopify_order_name", "offer_number", "document_reference", "request_id", "product_summary"].map((field) => `${field}.ilike.${JSON.stringify(`%${searchToken}%`)}`).join(",")})`);
  const now = new Date();
  const dueSoonLimit = new Date(now);
  dueSoonLimit.setUTCDate(dueSoonLimit.getUTCDate() + 7);
  const dueSoon = dueSoonLimit.toISOString().slice(0, 10);
  const query: Record<string, string | number | boolean | null> = {
    select: "*",
    order: scope === "deadline" ? "supplier_due_date.asc.nullslast,updated_at.desc,id.asc" : "updated_at.desc,created_at.desc,id.asc",
    ...(filters.length ? { and: `(${filters.join(",")})` } : {}),
  };
  if (scope === "ready") query.assignment_status = "eq.ready_to_assign";
  else if (scope === "payment") query.assignment_status = "eq.payment_open";
  else if (scope === "assigned") query.assignment_status = "in.(assigned,in_production)";
  else if (scope === "deadline") {
    query.assignment_status = "not.in.(completed,canceled)";
    query.or = `(supplier_due_date.lte.${dueSoon},and(supplier_due_date.is.null,customer_due_date.lte.${dueSoon}))`;
  }
  else if (scope === "active") query.assignment_status = "not.in.(completed,canceled)";
  else if (scope !== "all") query.assignment_status = "not.in.(completed,canceled)";

  const payment = options?.payment;
  if (payment && payment !== "all") {
    query.shopify_payment_status = payment === "unpaid" ? "not.eq.paid" : `eq.${payment}`;
  }

  const statsQuery: Record<string, string | number | boolean | null> = {
    select: [
      "id",
      "assignment_status",
      "shopify_payment_status",
      "payment_decision_status",
      "supplier_due_date",
      "customer_due_date",
      "recommended_supplier",
      "assigned_supplier",
      "shopify_tag_sync_status",
      "shopify_tag_value",
      "trello_projection_status",
      "task_sync_status",
      "product_summary",
      "due_date_note",
      "raw_shopify",
      "offer_snapshot",
      "metadata",
      "customer_name",
      "customer_email",
      "shopify_order_id",
      "shopify_order_name",
      "offer_number",
      "document_reference",
      "request_id",
      "created_at",
      "updated_at",
    ].join(","),
    assignment_status: "not.in.(completed,canceled)",
    order: "created_at.desc,updated_at.desc,id.asc",
    ...(filters.length ? { and: `(${filters.join(",")})` } : {}),
  };
  if (payment && payment !== "all") {
    statsQuery.shopify_payment_status = payment === "unpaid" ? "not.eq.paid" : `eq.${payment}`;
  }

  const signal = AbortSignal.timeout(25000);
  let statsRows = await fetchSupplierBoardRows<SupplierSaleRow>("supplier_sales", statsQuery, signal);
  let saleRows = await fetchSupplierBoardRows<SupplierSaleRow>("supplier_sales", query, signal);
  statsRows = statsRows.filter((row) => !isNonProductionShopifyRow(row));
  saleRows = saleRows.filter((row) => !isNonProductionShopifyRow(row));
  if (scope === "active") {
    saleRows = saleRows.filter((row) => {
      if (row.assignment_status === "assigned" || row.assignment_status === "in_production") {
        if (row.assignment_status === "assigned" && assignedSupplierFromRowTags(row) && !row.metadata.production_handoff && !row.metadata.production_review) return false;
        const productionConfirmedAt = nullableText(jsonRecord(row.metadata).production_confirmed_at, 80);
        return supplierSaleVisibleInActiveOverview({
          assignmentStatus: row.assignment_status,
          assignedSupplier: row.assigned_supplier,
          shopifyTagSyncStatus: row.shopify_tag_sync_status,
          trelloProjectionStatus: row.trello_projection_status,
          supplierTrelloCardId: row.supplier_trello_card_id,
          supplierTrelloCardUrl: row.supplier_trello_card_url,
          productionConfirmedAt,
          productionReviewStatus: supplierProductionReviewStatus(row.metadata),
          manualShopifySupplierTagConfirmedAt: nullableText(jsonRecord(row.metadata).shopify_supplier_tag_confirmed_at, 80),
        }, now);
      }
      return !hasExternalSupplierAssignmentSignal(row) && !hasCompletedShopifyFulfillmentSignal(row);
    });
  } else if (scope === "ready" || scope === "payment") {
    saleRows = saleRows.filter((row) => !hasExternalSupplierAssignmentSignal(row) && !hasCompletedShopifyFulfillmentSignal(row));
  }
  if (scope === "sync") {
    saleRows = saleRows.filter((row) => {
      if (["completed", "canceled"].includes(row.assignment_status)) return false;
      return [row.shopify_tag_sync_status, row.trello_projection_status, row.task_sync_status].includes("failed");
    });
  } else if (scope === "deadline") {
    saleRows = saleRows.filter((row) => {
      const dueDate = row.supplier_due_date || row.customer_due_date;
      return Boolean(dueDate && dueDate <= dueSoon && !["completed", "canceled"].includes(row.assignment_status));
    });
  }
  if (supplier && supplier !== "all") {
    saleRows = saleRows.filter((row) => row.assigned_supplier === supplier || row.recommended_supplier === supplier);
    statsRows = statsRows.filter((row) => row.assigned_supplier === supplier || row.recommended_supplier === supplier);
  }
  if (search) {
    const matchesSearch = (row: SupplierSaleRow) => [
      row.customer_name,
      row.customer_email,
      row.shopify_order_name,
      row.offer_number,
      row.document_reference,
      row.request_id,
      row.product_summary,
    ].some((value) => String(value || "").toLowerCase().includes(search));
    saleRows = saleRows.filter(matchesSearch);
    statsRows = statsRows.filter(matchesSearch);
  }
  const urgency = options?.urgency || "all";
  if (urgency !== "all") {
    const matchesUrgency = (row: SupplierSaleRow) => supplierSaleHasRushSignal(row) === (urgency === "rush");
    saleRows = saleRows.filter(matchesUrgency);
    statsRows = statsRows.filter(matchesUrgency);
  }
  const [supplierPaidHistoryRows, shopifyPaidHistoryRows] = await Promise.all([
    fetchPriorPaidCustomerHistory([...statsRows, ...saleRows], signal),
    fetchShopifyProjectionPaidCustomerHistory([...statsRows, ...saleRows], signal),
  ]);
  signal.throwIfAborted();
  const priorPaidHistoryRows = [...supplierPaidHistoryRows, ...shopifyPaidHistoryRows];
  statsRows = markPriorPaidCustomers(statsRows, priorPaidHistoryRows);
  saleRows = markPriorPaidCustomers(saleRows, priorPaidHistoryRows);
  const fallbackHistory = await fetchMissingShopifyPaidHistory([...statsRows, ...saleRows], signal);
  if (fallbackHistory.length) {
    statsRows = markPriorPaidCustomers(statsRows, fallbackHistory, true);
    saleRows = markPriorPaidCustomers(saleRows, fallbackHistory, true);
  }
  saleRows.sort((left, right) => compareSupplierSaleRows(left, right, scope === "deadline" ? "deadline" : "newest"));
  const total = saleRows.length;
  saleRows = saleRows.slice(offset, offset + requestedLimit);
  const pagination: NonNullable<SupplierSaleBoard["pagination"]> = { limit: requestedLimit, offset, total, nextOffset: offset + saleRows.length < total ? offset + saleRows.length : null, countsScope: "non_completed_matching_filters", priorPaidHistory: "best_effort" };
  const unresolvedRequestIds = [...new Set(saleRows
    .filter((row) => !trelloCardIdFromValue(row.trello_card_id))
    .map((row) => nullableText(row.request_id, 160))
    .filter((requestId): requestId is string => Boolean(requestId)))];
  if (unresolvedRequestIds.length) {
    const masterRows = await supabaseRequest<MasterRequestTrelloRow[]>("master_requests", undefined, {
      select: "request_id,trello_card_id,trello_card_url,updated_at",
      request_id: inList(unresolvedRequestIds),
      order: "updated_at.desc",
      limit: Math.min(Math.max(unresolvedRequestIds.length * 4, 100), 1000),
    }).catch(() => []);
    saleRows = enrichSupplierSalesWithUniqueRequestTrelloCards(saleRows, masterRows);
  }
  if (trelloConfigured() && saleRows.length) {
    const quentinCards = await getTrelloBoardSearchCards(QUENTIN_NEON_BOARD_ID).catch(() => []);
    saleRows = enrichSupplierSalesFromQuentinBoard(saleRows, quentinCards);
  }
  const counts = buildSupplierSaleCountsFromRows(statsRows, now);
  if (!saleRows.length) return { ...buildSupplierSaleBoardFromRows([], [], [], now, scope === "deadline" ? "deadline" : "newest", counts), pagination };
  const saleIds = saleRows.map((row) => row.id);
  const [itemRows, eventRows] = await Promise.all([
    fetchSupplierBoardRows<SupplierSaleItemRow>("supplier_sale_items", {
      select: "*",
      sale_id: inList(saleIds),
      order: "created_at.asc,id.asc",
    }, signal),
    fetchSupplierBoardRows<SupplierSaleEventRow>("supplier_sale_events", {
      select: "*",
      sale_id: inList(saleIds),
      order: "created_at.desc,id.asc",
    }, signal),
  ]);
  return { ...buildSupplierSaleBoardFromRows(saleRows, itemRows, eventRows, now, scope === "deadline" ? "deadline" : "newest", counts), pagination };
}

function supplierLabel(supplier: SupplierSaleSupplier, specialSupplierName?: string | null) {
  if (supplier === "quentin") return "Quentin";
  if (supplier === "said") return "Saeid";
  return nullableText(specialSupplierName, 120) || "Weitere Supplier";
}

function supplierTagValue(supplier: SupplierSaleSupplier) {
  const values: Record<SupplierSaleSupplier, string | undefined> = {
    quentin: process.env.SUPPLIER_TAG_QUENTIN || process.env.SHOPIFY_SUPPLIER_TAG_QUENTIN || "Quentin (noch bezahlen)",
    said: process.env.SUPPLIER_TAG_SAID || process.env.SHOPIFY_SUPPLIER_TAG_SAID || "Saeid (schon bezahlt)",
    special: process.env.SUPPLIER_TAG_SPECIAL || process.env.SHOPIFY_SUPPLIER_TAG_SPECIAL,
  };
  const value = nullableText(values[supplier], 80);
  if (supplier === "quentin" && supplierTagKey(value) === supplierTagKey("Quentin (schon bezahlt)")) {
    return "Quentin (noch bezahlen)";
  }
  return value;
}

function noPaymentReminderTagValue() {
  return nullableText(
    process.env.SHOPIFY_NO_PAYMENT_REMINDER_TAG ||
      process.env.SUPPLIER_NO_PAYMENT_REMINDER_TAG ||
      "Keine Zahlungserinnerung n8n",
    120,
  );
}

function supplierTrelloListId(supplier: SupplierSaleSupplier) {
  const values: Record<SupplierSaleSupplier, string | undefined> = {
    quentin: process.env.SUPPLIER_TRELLO_QUENTIN_LIST_ID || process.env.OPS_SUPPLIER_TRELLO_QUENTIN_LIST_ID,
    said: process.env.SUPPLIER_TRELLO_SAID_LIST_ID || process.env.OPS_SUPPLIER_TRELLO_SAID_LIST_ID,
    special: process.env.SUPPLIER_TRELLO_SPECIAL_LIST_ID || process.env.OPS_SUPPLIER_TRELLO_SPECIAL_LIST_ID,
  };
  return nullableText(values[supplier], 180);
}

function supplierTrelloProjectionEnabled() {
  return String(process.env.SUPPLIER_TRELLO_PROJECTION_ENABLED || "")
    .trim()
    .toLowerCase() === "true";
}

const MAX_TRELLO_DESCRIPTION_CHARS = 16_000;
const MAX_TRELLO_PREPEND_CHARS = 5_000;

function validatedTrelloPrependText(value: unknown) {
  const text = String(value || "").replace(/\r\n/g, "\n").trim();
  if (!text) {
    throw new QuoteValidationError("Trello-Text fehlt.", ["Bitte den Text eintragen, der oben hinzugefuegt werden soll."], 422);
  }
  if (text.length > MAX_TRELLO_PREPEND_CHARS) {
    throw new QuoteValidationError("Trello-Text ist zu lang.", [`Maximal ${MAX_TRELLO_PREPEND_CHARS} Zeichen sind erlaubt.`], 422);
  }
  return text;
}

function prependWithoutDeletingExistingDescription(existingDescription: unknown, prependText: unknown) {
  const existing = String(existingDescription || "").replace(/\r\n/g, "\n");
  const prefix = validatedTrelloPrependText(prependText);
  if (existing === prefix || existing.startsWith(`${prefix}\n\n`)) {
    return { description: existing, changed: false, prefix };
  }
  const description = existing ? `${prefix}\n\n${existing}` : prefix;
  if (description.length > MAX_TRELLO_DESCRIPTION_CHARS) {
    throw new QuoteValidationError("Trello-Description waere zu lang.", [
      "Der vorhandene Text bleibt geschuetzt. Bitte den neuen Block kuerzen.",
    ], 422);
  }
  return { description, changed: true, prefix };
}

async function lookupExactQuentinCard(row: SupplierSaleRow, signal?: AbortSignal) {
  const candidateIds = [row.quentin_trello_card_id, row.supplier_trello_card_id, row.trello_card_id]
    .map(trelloCardIdFromValue)
    .filter((cardId): cardId is string => Boolean(cardId))
    .filter((cardId, index, values) => values.indexOf(cardId) === index);
  let rejectedForeignBoard = false;
  for (const cardId of candidateIds) {
    const card = await getTrelloCard(cardId, signal).catch(() => null);
    if (!card) continue;
    if (card.idBoard === QUENTIN_NEON_BOARD_ID && !card.closed) return { cardId, card, candidates: [] as SupplierSaleTrelloCandidate[], rejectedForeignBoard };
    if (card.idBoard !== QUENTIN_NEON_BOARD_ID) rejectedForeignBoard = true;
  }

  // The Quentin board contains more than Trello's 1,000-card board endpoint limit.
  // Search the board directly first so recent cards outside that truncated batch are found.
  let candidates = await directQuentinTrelloCandidates(row, signal);
  if (!candidates.length) {
    const cards = await getTrelloBoardSearchCards(QUENTIN_NEON_BOARD_ID, signal).catch(() => []);
    candidates = supplierSaleQuentinTrelloCandidates(row, cards);
  }
  if (candidates.length === 1) {
    const cardId = candidates[0].cardId;
    const card = await getTrelloCard(cardId, signal);
    if (card.idBoard === QUENTIN_NEON_BOARD_ID && !card.closed) return { cardId, card, candidates, rejectedForeignBoard };
  }

  return { cardId: null, card: null, candidates, rejectedForeignBoard };
}

async function readExactQuentinCard(row: SupplierSaleRow) {
  const lookup = await lookupExactQuentinCard(row);
  if (lookup.cardId && lookup.card) return { cardId: lookup.cardId, card: lookup.card };

  if (lookup.rejectedForeignBoard) {
    throw new QuoteValidationError("Die bisher verknuepfte Trello-Karte gehoert nicht zum Quentin-Board.", [
      "Es wurde keine eindeutige Ersatzkarte auf dem Quentin-Board gefunden. Aus Sicherheitsgruenden wurde nichts gelesen oder geaendert.",
    ], 422);
  }
  throw new QuoteValidationError("Keine eindeutige Quentin-Karte gefunden.", [
    "Die Description kann erst ausgelesen werden, wenn genau eine Karte auf dem Quentin-Board zugeordnet ist.",
  ], 422);
}

function trelloDescriptionSnapshot(
  row: SupplierSaleRow,
  items: SupplierSaleItemRow[],
  cardId: string,
  card: Awaited<ReturnType<typeof getTrelloCard>>,
): SupplierSaleTrelloDescriptionSnapshot {
  const approvedDesignSelection = saleApprovedDesignSelection(row, items);
  return {
    cardId,
    cardUrl: `https://trello.com/c/${cardId}`,
    cardName: nullableText(card.name, 500),
    description: String(card.desc || ""),
    suggestedPrependText: supplierProductionDescription(items.map(mapItem), row.assignment_note),
    approvedDesigns: approvedDesignSelection.designs,
    approvedDesignIssue: approvedDesignSelection.issue,
    fetchedAt: new Date().toISOString(),
  };
}

export async function readSupplierSaleTrelloDescription(saleId: string) {
  const row = await fetchSaleRowById(saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  const items = await fetchItemsForSale(row.id);
  const { cardId, card } = await readExactQuentinCard(row);
  return trelloDescriptionSnapshot(row, items, cardId, card);
}

export async function lookupSupplierSaleTrelloDescription(saleId: string) {
  const row = await fetchSaleRowById(saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  const items = await fetchItemsForSale(row.id);
  const lookup = await lookupExactQuentinCard(row);
  if (lookup.cardId && lookup.card) {
    return {
      trelloDescription: trelloDescriptionSnapshot(row, items, lookup.cardId, lookup.card),
      trelloCandidates: [] as SupplierSaleTrelloCandidate[],
    };
  }
  if (lookup.candidates.length) {
    return {
      trelloDescription: null,
      trelloCandidates: lookup.candidates,
    };
  }
  if (lookup.rejectedForeignBoard) {
    throw new QuoteValidationError("Die bisher verknuepfte Trello-Karte gehoert nicht zum Quentin-Board.", [
      "Es wurde keine passende Ersatzkarte anhand Request-ID oder Kundenname gefunden. Aus Sicherheitsgruenden wurde nichts gelesen oder geaendert.",
    ], 422);
  }
  throw new QuoteValidationError("Keine passende Quentin-Karte gefunden.", [
    "Es wurde keine offene Karte mit passender Request-ID oder passendem Kundennamen gefunden.",
  ], 422);
}

export async function setSupplierSaleQuentinTrelloCard(
  input: SupplierSaleTrelloCardInput,
  actor?: SupplierSaleActor | null,
) {
  const row = await fetchSaleRowById(input.saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  if (row.assigned_supplier && row.assigned_supplier !== "quentin") {
    throw new QuoteValidationError("Die Sale ist einem anderen Supplier zugeordnet.", [
      "Die Quentin-Trello-Karte kann nur fuer unzugeordnete oder Quentin-Sales geaendert werden.",
    ], 409);
  }
  if (["completed", "canceled"].includes(row.assignment_status)) {
    throw new QuoteValidationError("Die Trello-Zuordnung ist gesperrt.", [
      "Abgeschlossene oder stornierte Sales koennen nicht neu zugeordnet werden.",
    ], 409);
  }

  const cardId = trelloCardIdFromValue(input.trelloCard);
  if (!cardId) {
    throw new QuoteValidationError("Trello-Link oder Card-ID ist ungueltig.", [
      "Bitte eine Trello-Karten-URL wie https://trello.com/c/... oder eine gueltige Card-ID eintragen.",
    ], 422);
  }

  let card: Awaited<ReturnType<typeof getTrelloCard>>;
  try {
    card = await getTrelloCard(cardId);
  } catch {
    throw new QuoteValidationError("Trello-Karte konnte nicht geladen werden.", [
      "Bitte Link beziehungsweise Card-ID pruefen. Die bisherige Zuordnung blieb unveraendert.",
    ], 422);
  }
  if (card.idBoard !== QUENTIN_NEON_BOARD_ID) {
    throw new QuoteValidationError("Die Trello-Karte gehoert nicht zum Quentin-Board.", [
      "Aus Sicherheitsgruenden wurde die bisherige Zuordnung nicht geaendert.",
    ], 422);
  }

  const items = await fetchItemsForSale(row.id);
  const previousCardId = trelloCardIdFromValue(row.supplier_trello_card_id);
  if (previousCardId === cardId) {
    return {
      sale: await getSupplierSale(row.id),
      trelloDescription: trelloDescriptionSnapshot(row, items, cardId, card),
      changed: false,
    };
  }

  const now = new Date().toISOString();
  const operatorName = nullableText(input.operatorName || actor?.operatorName, 120);
  await patchSaleRow(row.id, {
    supplier_trello_card_id: cardId,
    supplier_trello_card_url: `https://trello.com/c/${cardId}`,
    trello_projection_status: "not_started",
    trello_projection_error: null,
    metadata: {
      ...jsonRecord(row.metadata),
      trello_description_confirmed_at: null,
      trello_description_confirmed_by: null,
      trello_description_confirmed_card_id: null,
      trello_description_prepend_hash: null,
      trello_description_previous_hash: null,
      trello_card_manually_linked_at: now,
      trello_card_manually_linked_by: operatorName,
    },
  });
  await insertEvent({
    saleId: row.id,
    eventType: "supplier_trello_card_relinked",
    actor: actor || { operatorName },
    idempotencyKey: `supplier-sale:${row.id}:trello-card:${cardId}`,
    payload: {
      previous_trello_card_id: previousCardId,
      trello_card_id: cardId,
      board_id: QUENTIN_NEON_BOARD_ID,
    },
  });

  const freshRow = await fetchSaleRowById(row.id);
  if (!freshRow) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  return {
    sale: await getSupplierSale(row.id),
    trelloDescription: trelloDescriptionSnapshot(freshRow, items, cardId, card),
    changed: true,
  };
}

export async function prependSupplierSaleTrelloDescription(
  input: SupplierSaleTrelloDescriptionInput,
  actor?: SupplierSaleActor | null,
) {
  const row = await fetchSaleRowById(input.saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  const items = await fetchItemsForSale(row.id);

  // Trello is deliberately re-read immediately before every write. The latest
  // existing description is always appended unchanged behind the new block.
  const { cardId, card } = await readExactQuentinCard(row);
  const next = prependWithoutDeletingExistingDescription(card.desc, input.prependText);
  if (next.changed) await updateTrelloCard(cardId, { desc: next.description });

  const verifiedCard = await getTrelloCard(cardId);
  if (verifiedCard.idBoard !== QUENTIN_NEON_BOARD_ID || String(verifiedCard.desc || "") !== next.description) {
    throw new QuoteValidationError("Trello-Bestaetigung konnte nicht verifiziert werden.", [
      "Bitte die Karte erneut auslesen. Die Vergabe bleibt sichtbar und unbestaetigt.",
    ], 409);
  }

  const now = new Date().toISOString();
  const operatorName = nullableText(input.operatorName || actor?.operatorName, 120);
  await patchProductionMetadata(row.id, {
    trello_description_confirmed_at: now,
    trello_description_confirmed_by: operatorName,
    trello_description_confirmed_card_id: cardId,
    trello_description_prepend_hash: hashPayload(next.prefix),
    trello_description_previous_hash: hashPayload(String(card.desc || "")),
  }, {
    trello_projection_status: "synced",
    supplier_trello_card_id: cardId,
    supplier_trello_card_url: `https://trello.com/c/${cardId}`,
    trello_projection_error: null,
  }, row);
  await insertEvent({
    saleId: row.id,
    eventType: "supplier_trello_description_confirmed",
    actor: actor || { operatorName },
    idempotencyKey: `supplier-sale:${row.id}:trello-description:${cardId}:${hashPayload(next.prefix)}`,
    payload: {
      trello_card_id: cardId,
      changed: next.changed,
      prepend_length: next.prefix.length,
      previous_description_length: String(card.desc || "").length,
    },
  });

  const freshRow = await fetchSaleRowById(row.id);
  if (!freshRow) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  return {
    sale: await getSupplierSale(row.id),
    trelloDescription: trelloDescriptionSnapshot(freshRow, items, cardId, verifiedCard),
  };
}

export async function uploadSupplierSaleApprovedDesign(
  input: SupplierSaleApprovedDesignInput,
  actor?: SupplierSaleActor | null,
) {
  const row = await fetchSaleRowById(input.saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  if (row.assigned_supplier && row.assigned_supplier !== "quentin") {
    throw new QuoteValidationError("Die Sale ist einem anderen Supplier zugeordnet.", [
      "Approved Designs duerfen nur an die Quentin-Produktionskarte geladen werden.",
    ], 409);
  }
  if (["completed", "canceled"].includes(row.assignment_status)) {
    throw new QuoteValidationError("Der Design-Upload ist gesperrt.", [
      "Abgeschlossene oder stornierte Sales koennen nicht mehr veraendert werden.",
    ], 409);
  }

  const items = await fetchItemsForSale(row.id);
  const selection = saleApprovedDesignSelection(row, items);
  if (selection.issue || !selection.designs.length) {
    throw new QuoteValidationError("Approved Design ist nicht eindeutig zugeordnet.", [
      selection.issue || "Kein geeignetes Produktbild gefunden.",
      "Es wurde nichts an Trello geschrieben.",
    ], 422);
  }

  // Re-read immediately before every write. Only this verified production card
  // may receive attachments; the Anfrage Management source card stays untouched.
  const { cardId, card } = await readExactQuentinCard(row);
  const storedAttachments = arrayRecords(jsonRecord(row.metadata).approved_design_attachments);
  const plans = selection.designs.map((design) => {
    const sourceHash = createHash("sha256").update(design.imageUrl).digest("hex");
    const recorded = storedAttachments.find((entry) =>
      entry.card_id === cardId && entry.source_hash === sourceHash && entry.item_id === design.itemId
    );
    const recordedAttachmentId = nullableText(recorded?.attachment_id, 120);
    const recordedAttachment = recordedAttachmentId
      ? card.attachments.find((attachment) => attachment.id === recordedAttachmentId)
      : null;
    const exactExisting = card.attachments.find((attachment) =>
      String(attachment.name || attachment.fileName || "").trim() === design.attachmentName &&
      safeApprovedDesignUrl(attachment.url) === design.imageUrl
    );
    const conflictingName = card.attachments.find((attachment) =>
      String(attachment.name || attachment.fileName || "").trim() === design.attachmentName &&
      attachment.id !== exactExisting?.id && attachment.id !== recordedAttachment?.id
    );
    return { design, sourceHash, existing: recordedAttachment || exactExisting || null, conflictingName };
  });

  const conflict = plans.find((plan) => plan.conflictingName);
  if (conflict) {
    throw new QuoteValidationError(`${conflict.design.attachmentName} ist bereits mit einem anderen Bild belegt.`, [
      "Bitte den vorhandenen Trello-Anhang pruefen. Aus Sicherheitsgruenden wurde kein weiteres Bild hochgeladen.",
    ], 409);
  }

  const uploaded: SupplierSaleApprovedDesignUploadResult["attachments"] = [];
  for (const plan of plans) {
    if (plan.existing) {
      uploaded.push({
        attachmentId: plan.existing.id,
        name: plan.design.attachmentName,
        itemId: plan.design.itemId,
        status: "already_present",
      });
      continue;
    }
    const attachment = await addTrelloCardAttachment({
      cardId,
      url: plan.design.imageUrl,
      name: plan.design.attachmentName,
      setCover: false,
    });
    uploaded.push({
      attachmentId: attachment.id,
      name: plan.design.attachmentName,
      itemId: plan.design.itemId,
      status: "uploaded",
    });
  }

  let verifiedCard = await readProductionTrelloCard(cardId);
  const verifiedIds = new Set(verifiedCard.attachments.map((attachment) => attachment.id));
  if (verifiedCard.closed || verifiedCard.idBoard !== QUENTIN_NEON_BOARD_ID || uploaded.some((entry) => !verifiedIds.has(entry.attachmentId))) {
    throw new QuoteValidationError("Approved-Design-Upload konnte nicht verifiziert werden.", [
      "Bitte die Quentin-Karte erneut auslesen. Ein erneuter Upload setzt dank Idempotenz nur fehlende Anhaenge fort.",
    ], 409);
  }

  // Keep an existing cover among these purchased designs; otherwise use the first
  // purchased design. Reviewed handoffs retain their explicit employee selection.
  const coverId = uploaded.find(entry => entry.attachmentId === verifiedCard.idAttachmentCover)?.attachmentId
    || uploaded[0].attachmentId;
  if (verifiedCard.idAttachmentCover !== coverId) {
    await updateTrelloCard(cardId, { idAttachmentCover: coverId });
    verifiedCard = await readProductionTrelloCard(cardId);
  }
  if (verifiedCard.closed || verifiedCard.idBoard !== QUENTIN_NEON_BOARD_ID
    || verifiedCard.idAttachmentCover !== coverId
    || uploaded.some(entry => !verifiedCard.attachments.some(a => a.id === entry.attachmentId))) {
    throw new QuoteValidationError("Das Approved Design konnte nicht als Titelbild bestätigt werden.", [
      "Bitte den Kartenstand prüfen. Bereits vorhandene Designs werden bei einer Fortsetzung wiederverwendet.",
    ], 409);
  }

  const verifiedAt = new Date().toISOString();
  const operatorName = nullableText(input.operatorName || actor?.operatorName, 120);
  const metadataAttachments = plans.map((plan, index) => ({
    card_id: cardId,
    item_id: plan.design.itemId,
    line_item_key: plan.design.lineItemKey,
    source_hash: plan.sourceHash,
    attachment_id: uploaded[index].attachmentId,
    attachment_name: plan.design.attachmentName,
  }));
  await patchProductionMetadata(row.id, {
    approved_design_attachments: metadataAttachments,
    approved_design_uploaded_at: verifiedAt,
    approved_design_uploaded_by: operatorName,
    approved_design_card_id: cardId,
  }, {}, row);
  await insertEvent({
    saleId: row.id,
    eventType: "supplier_approved_design_confirmed",
    actor: actor || { operatorName },
    idempotencyKey: `supplier-sale:${row.id}:approved-design:${cardId}:${hashPayload(metadataAttachments.map((entry) => entry.source_hash))}`,
    payload: {
      trello_card_id: cardId,
      uploaded: uploaded.filter((entry) => entry.status === "uploaded").length,
      already_present: uploaded.filter((entry) => entry.status === "already_present").length,
      attachment_ids: uploaded.map((entry) => entry.attachmentId),
    },
  });

  return {
    sale: await getSupplierSale(row.id),
    approvedDesignUpload: {
      cardId,
      cardUrl: `https://trello.com/c/${cardId}`,
      uploaded: uploaded.filter((entry) => entry.status === "uploaded").length,
      alreadyPresent: uploaded.filter((entry) => entry.status === "already_present").length,
      attachments: uploaded,
      verifiedAt,
    } satisfies SupplierSaleApprovedDesignUploadResult,
  };
}

function supplierAssignmentTasksEnabled() {
  return String(process.env.SUPPLIER_ASSIGNMENT_TASKS_ENABLED || "")
    .trim()
    .toLowerCase() === "true";
}

function shopifyConfig() {
  const token = shopifyAdminToken();
  const domain = shopifyShopDomain();
  const version = nullableText(process.env.SHOPIFY_ADMIN_API_VERSION, 40) || "2026-01";
  if (!token || !domain) return null;
  return { token, domain, version };
}

function shopifyOrderGid(row: SupplierSaleRow) {
  const rawGid = nullableText(row.metadata?.admin_graphql_api_id, 260) || nullableText(row.raw_shopify?.admin_graphql_api_id, 260) || nullableText(row.shopify_order_id, 260);
  if (!rawGid) return null;
  if (rawGid.startsWith("gid://shopify/Order/")) return rawGid;
  if (/^\d+$/.test(rawGid)) return `gid://shopify/Order/${rawGid}`;
  return null;
}

function shopifySearchTerm(value: unknown) {
  return nullableText(value, 180)?.replace(/["\\]/g, " ").trim() || null;
}

function shopifyOrderGidFromId(value: unknown) {
  const id = nullableText(value, 260);
  if (!id) return null;
  if (id.startsWith("gid://shopify/Order/")) return id;
  if (/^\d+$/.test(id)) return `gid://shopify/Order/${id}`;
  return null;
}

function shopifyLocalSearchTerm(value: unknown) {
  return nullableText(value, 160)
    ?.toLowerCase()
    .replace(/["\\(),*]/g, " ")
    .replace(/\s+/g, "-")
    .trim() || null;
}

function isStrongLocalShopifyMatch(row: SupplierSaleRow, order: ShopifyOrderMatchRow) {
  const rowTotal = numericValue(row.total_price);
  const orderTotal = numericValue(order.total_price);
  const totalMatches = rowTotal !== null && orderTotal !== null && Math.abs(rowTotal - orderTotal) < 0.05;
  const rowEmail = lowerNullable(row.customer_email, 260);
  const orderEmails = [lowerNullable(order.email, 260), lowerNullable(order.kunde_email, 260)].filter(Boolean);
  const emailMatches = Boolean(rowEmail && orderEmails.includes(rowEmail));
  return totalMatches || emailMatches;
}

async function findLocalShopifyOrderGid(row: SupplierSaleRow) {
  const directTerms = [
    shopifyLocalSearchTerm(row.document_reference),
    shopifyLocalSearchTerm(row.offer_number),
  ].filter((value): value is string => Boolean(value && value.length >= 5));

  for (const term of directTerms) {
    const rows = await supabaseRequest<ShopifyOrderMatchRow[]>("shopify_orders", undefined, {
      select: "shopify_order_id,name,email,kunde_email,total_price,match_text,created_at",
      match_text: `ilike.*${encodeFilterValue(term)}*`,
      order: "created_at.desc",
      limit: 4,
    });
    const strong = rows.filter((order) => isStrongLocalShopifyMatch(row, order));
    if (strong.length === 1) {
      const gid = shopifyOrderGidFromId(strong[0].shopify_order_id);
      if (gid) return { orderGid: gid, error: null as string | null };
    }
    if (strong.length > 1) return { orderGid: null, error: `Lokale Shopify Order-Suche ist nicht eindeutig fuer ${term}.` };
  }

  const customerEmail = lowerNullable(row.customer_email, 260);
  const totalPrice = numericValue(row.total_price);
  if (customerEmail && totalPrice !== null) {
    const rows = await supabaseRequest<ShopifyOrderMatchRow[]>("shopify_orders", undefined, {
      select: "shopify_order_id,name,email,kunde_email,total_price,match_text,created_at",
      total_price: `eq.${totalPrice}`,
      or: `(email.eq.${encodeFilterValue(customerEmail)},kunde_email.eq.${encodeFilterValue(customerEmail)})`,
      order: "created_at.desc",
      limit: 3,
    });
    if (rows.length === 1) {
      const gid = shopifyOrderGidFromId(rows[0].shopify_order_id);
      if (gid) return { orderGid: gid, error: null as string | null };
    }
    if (rows.length > 1) return { orderGid: null, error: `Lokale Shopify Order-Suche ist nicht eindeutig fuer ${customerEmail}/${totalPrice}.` };
  }

  return { orderGid: null, error: null as string | null };
}

async function findShopifyOrderGid(config: NonNullable<ReturnType<typeof shopifyConfig>>, row: SupplierSaleRow) {
  const candidates = [
    shopifySearchTerm(row.document_reference),
    shopifySearchTerm(row.offer_number),
  ].filter((value): value is string => Boolean(value));
  for (const query of candidates) {
    const response = await fetch(`https://${config.domain}/admin/api/${config.version}/graphql.json`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Shopify-Access-Token": config.token,
      },
      body: JSON.stringify({
        query: `
          query SupplierSalesOrderLookup($query: String!) {
            orders(first: 3, query: $query, sortKey: CREATED_AT, reverse: true) {
              nodes { id name email tags }
            }
          }
        `,
        variables: { query },
      }),
      signal: AbortSignal.timeout(12_000),
    });
    const body = await response.json().catch(() => null) as JsonRecord | null;
    if (!response.ok) return { orderGid: null, error: `Shopify Order-Suche HTTP ${response.status}` };
    const errors = arrayRecords(body?.errors);
    if (errors.length) {
      return {
        orderGid: null,
        error: errors.map((error) => cleanText(error.message || JSON.stringify(error), 200)).filter(Boolean).join("; ") || "Shopify Order-Suche fehlgeschlagen.",
      };
    }
    const orders = arrayRecords(jsonRecord(jsonRecord(body?.data).orders).nodes);
    if (orders.length === 1) {
      const id = recordString(orders[0], ["id"], 260);
      if (id?.startsWith("gid://shopify/Order/")) return { orderGid: id, error: null };
    }
    if (orders.length > 1) return { orderGid: null, error: `Shopify Order-Suche ist nicht eindeutig fuer ${query}.` };
  }
  return { orderGid: null, error: "Shopify Order-ID fehlt; keine eindeutige Shopify Order zur Angebotsreferenz gefunden." };
}

async function syncShopifyOrderTag(row: SupplierSaleRow, tagValue: string | null, missingMessage: string) {
  if (!tagValue) return { status: "skipped" as const, error: missingMessage, orderGid: null };
  const config = shopifyConfig();
  if (!config) return { status: "skipped" as const, error: "Shopify Admin API ist nicht konfiguriert.", orderGid: null };
  const localOrderGid = shopifyOrderGid(row);
  const lookup = localOrderGid ? { orderGid: localOrderGid, error: null } : await findShopifyOrderGid(config, row);
  const orderGid = lookup.orderGid;
  if (!orderGid) return { status: "failed" as const, error: lookup.error || "Shopify Order-ID fehlt.", orderGid: null };

  const response = await fetch(`https://${config.domain}/admin/api/${config.version}/graphql.json`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Shopify-Access-Token": config.token,
    },
    body: JSON.stringify({
      query: `
        mutation SupplierTagsAdd($id: ID!, $tags: [String!]!) {
          tagsAdd(id: $id, tags: $tags) {
            node { id }
            userErrors { field message }
          }
        }
      `,
      variables: { id: orderGid, tags: [tagValue] },
    }),
    signal: AbortSignal.timeout(12_000),
  });

  const body = await response.json().catch(() => null) as JsonRecord | null;
  if (!response.ok) return { status: "failed" as const, error: `Shopify TagsAdd HTTP ${response.status}`, orderGid };
  const errors = arrayRecords(jsonRecord(body?.data).tagsAdd ? jsonRecord(jsonRecord(body?.data).tagsAdd).userErrors : body?.errors);
  if (errors.length) {
    return {
      status: "failed" as const,
      error: errors.map((error) => cleanText(error.message || JSON.stringify(error), 200)).filter(Boolean).join("; ") || "Shopify Tag konnte nicht gesetzt werden.",
      orderGid,
    };
  }
  return { status: "synced" as const, error: null, orderGid };
}

async function syncShopifySupplierTag(row: SupplierSaleRow, tagValue: string | null) {
  return syncShopifyOrderTag(row, tagValue, "Supplier-Tag ist nicht konfiguriert.");
}

function trelloCardName(row: SupplierSaleRow, supplier: SupplierSaleSupplier, deliveryDate: string, specialSupplierName?: string | null) {
  const label = supplierLabel(supplier, specialSupplierName);
  const order = row.shopify_order_name || row.offer_number || row.document_reference || row.sale_key;
  return `${label} | ${order} | ${deliveryDate}`.slice(0, 180);
}

function supplierProductionItemKind(item: SupplierSaleItem) {
  const text = [item.title, item.productType, item.variantTitle]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (/(liefer|versand|delivery|termin|priorisierte? produktion|prioritized production|eilproduktion|express production|rush production)/.test(text)) return "delivery";
  if (/(zusatz|extra|addon|option|dimmer|rgb|wandmontage|netzteil|kabel|fernbedienung|garantie|klebe|adhesive|haengeset|hanging set|power plug|stromstecker|deckenabhaeng|deckenabhäng|drahtseil|outdoor|ip67|wasserfest|waterproof|uv[- ]?(druck|print))/.test(text)) return "addon";
  return "product";
}

function safeApprovedDesignUrl(value: unknown) {
  const raw = nullableText(value, 1000);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const hostname = url.hostname.toLowerCase();
    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      /^127\./.test(hostname) ||
      /^10\./.test(hostname) ||
      /^192\.168\./.test(hostname) ||
      /^169\.254\./.test(hostname) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname) ||
      hostname === "::1"
    ) return null;
    return url.toString();
  } catch {
    return null;
  }
}

/** Preview and upload share the accepted item/image mapping used by the review. */
function saleApprovedDesignSelection(row: SupplierSaleRow, items: SupplierSaleItemRow[]): SupplierSaleApprovedDesignSelection {
  if (isConfiguratorSale({ productSummary: row.product_summary, items: items.map(mapItem) })) {
    return { designs: [], issue: "Konfigurator-Auftrag: Das Platzhalterbild wird nicht als Approved Design übertragen." };
  }
  if (!arrayRecords(row.offer_snapshot.lineItems).length) return supplierApprovedDesignSelection(items.map(mapItem));
  try {
    const accepted = productionReviewItems(row.offer_snapshot, items);
    return supplierApprovedDesignSelection(accepted.map((item, index) => {
      const imageUrl = safeApprovedDesignUrl(item.raw_line_item.purchasedImageUrl || item.raw_line_item.imageUrl);
      return { ...mapItem(item), id: items[index].id, imageUrl,
        imageIsItemSpecific: Boolean(item.raw_line_item.purchasedImageId && imageUrl) };
    }));
  } catch (error) {
    if (error instanceof QuoteValidationError) return { designs: [], issue: error.message };
    throw error;
  }
}

export function supplierApprovedDesignSelection(items: SupplierSaleItem[]): SupplierSaleApprovedDesignSelection {
  const products = items.filter((item) => supplierProductionItemKind(item) === "product");
  if (!products.length) {
    return { designs: [], issue: "Kein echtes Schildprodukt mit eindeutigem Design gefunden." };
  }
  if (products.length > 12) {
    return { designs: [], issue: "Mehr als 12 Schildprodukte koennen nicht sicher automatisch zugeordnet werden." };
  }

  const missing = products.filter((item) => !item.imageIsItemSpecific || !safeApprovedDesignUrl(item.imageUrl));
  if (missing.length) {
    return {
      designs: [],
      issue: `Fuer ${missing.map((item) => item.title).join(", ")} fehlt ein eindeutiges HTTPS-Produktbild.`,
    };
  }

  const urls = products.map((item) => safeApprovedDesignUrl(item.imageUrl) as string);
  if (products.length > 1 && new Set(urls).size !== urls.length) {
    return {
      designs: [],
      issue: "Mehrere Schildprodukte teilen dasselbe Bild. Die gekauften Designs sind deshalb nicht eindeutig zugeordnet.",
    };
  }

  return {
    designs: products.map((item, index) => ({
      itemId: item.id,
      lineItemKey: item.lineItemKey,
      title: item.title,
      imageUrl: urls[index],
      attachmentName: products.length === 1 ? "Approved Design" : `Approved Design ${index + 1}`,
    })),
    issue: null,
  };
}

type SupplierAccessoryLine = {
  key: "adhesive" | "hanging" | "cable" | "mounting" | "rgb" | "outdoor" | "uv_print" | "power_supply";
  line: string;
  trailing?: boolean;
};

function supplierItemSignal(item: SupplierSaleItem) {
  return [item.title, item.productType, item.variantTitle, ...item.selectionDetails]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ß/g, "ss");
}

function supplierAccessoryLine(item: SupplierSaleItem): SupplierAccessoryLine | null {
  const text = supplierItemSignal(item);
  const quantityPrefix = item.quantity > 1 ? `${item.quantity}x ` : "";
  if (/dimmer|fernbedienung|remote control/.test(text)) return null;
  if (/klebe|adhesive|command strip/.test(text)) {
    return { key: "adhesive", line: `${quantityPrefix}Adhesive Strips ❗` };
  }
  if (/haenge|hange|hanging set|hanging kit|deckenabhaeng|drahtseil/.test(text)) {
    return { key: "hanging", line: `${quantityPrefix}Hanging Set ❗` };
  }
  if (/kabelabgang|cable exit|cable position/.test(text)) {
    const explicit = item.selectionDetails.find((detail) => /^Cable Position:/i.test(detail));
    const rawPosition = explicit?.split(":").slice(1).join(":").trim().replace(/\s*❗$/, "")
      || item.title.replace(/.*?(kabelabgang|cable exit|cable position)\s*[:\-]?\s*/i, "").trim();
    const value = supplierProductionValue("Cable Position", rawPosition);
    if (supplierProductionKey(value || "") === "anyposition") return null;
    return value ? { key: "cable", line: `Cable Position: ${value}` } : null;
  }
  if (/wandmontage|wall mount|mounting kit/.test(text)) {
    return { key: "mounting", line: `${quantityPrefix}Wall Mounting Set ❗` };
  }
  if (/\brgb\b/.test(text)) return { key: "rgb", line: "Color: RGB ❗" };
  if (/outdoor|ip67|wasserfest|waterproof/.test(text)) return { key: "outdoor", line: "Use: Outdoor IP67 ❗" };
  if (/uv[- ]?(druck|print)/.test(text)) return { key: "uv_print", line: "UV Print: YES ❗" };
  if (/netzteil|power supply/.test(text)) {
    if (/weiss|white/.test(text)) return { key: "power_supply", line: "Power Supply: White", trailing: true };
    if (/schwarz|black/.test(text)) return { key: "power_supply", line: "Power Supply: Black", trailing: true };
    return null;
  }
  return null;
}

function productionDescriptionDetail(
  detail: string,
  priority: Map<SupplierAccessoryLine["key"], string>,
  trailing: Map<SupplierAccessoryLine["key"], string>,
) {
  const [rawLabel, ...rest] = detail.split(":");
  const label = rawLabel.trim();
  const value = rest.join(":").trim();
  const normalizedLabel = supplierProductionKey(label);
  const normalizedValue = supplierProductionKey(value);
  if (normalizedLabel === "producttype" && /^(leuchtschilddesign|leuchtschilder|productionitem|products?)$/.test(normalizedValue)) return null;
  if (normalizedLabel === "adhesivemountingkit") {
    priority.set("adhesive", "Adhesive Strips ❗");
    return null;
  }
  if (normalizedLabel === "hangingset") {
    priority.set("hanging", "Hanging Set ❗");
    return null;
  }
  if (normalizedLabel === "cableposition") {
    const englishValue = supplierProductionValue("Cable Position", value)?.replace(/\s*❗$/, "");
    if (supplierProductionKey(englishValue || "") === "anyposition") return null;
    if (englishValue) priority.set("cable", `Cable Position: ${englishValue} ❗`);
    return null;
  }
  if (normalizedLabel === "powersupply") {
    trailing.set("power_supply", `Power Supply: ${value}`);
    return null;
  }
  if (normalizedLabel === "color" && normalizedValue === "rgb") {
    priority.set("rgb", "Color: RGB ❗");
    return null;
  }
  if (normalizedLabel === "use" && /outdoor|aussen|draussen|ip67|wasserfest|waterproof/.test(normalizedValue)) {
    const englishValue = /ip67/.test(normalizedValue) ? "Outdoor IP67" : "Outdoor";
    priority.set("outdoor", `Use: ${englishValue} ❗`);
    return null;
  }
  if (normalizedLabel === "backboard" && /uv(druck|print)/.test(normalizedValue)) {
    const englishValue = supplierProductionValue("Backboard", value);
    if (englishValue) priority.set("uv_print", `Backboard: ${englishValue} ❗`);
    return null;
  }
  const englishValue = supplierProductionValue(label, value);
  return englishValue ? `${label}: ${englishValue}` : null;
}

export function supplierProductionDescription(items: SupplierSaleItem[], note?: string | null) {
  const products = items.filter((item) => supplierProductionItemKind(item) === "product");
  const addons = items.filter((item) => supplierProductionItemKind(item) === "addon");
  const priority = new Map<SupplierAccessoryLine["key"], string>();
  const trailing = new Map<SupplierAccessoryLine["key"], string>();
  const lines: string[] = [];

  const productBlocks = products.map((item) => {
    const details = item.selectionDetails
      .map((detail) => productionDescriptionDetail(detail, priority, trailing))
      .filter((detail): detail is string => Boolean(detail));
    const sizes = details
      .filter((detail) => /^Size\s*:/i.test(detail))
      .map((detail) => `${detail.replace(/\s*❗\s*$/, "")} ❗`);
    const remainingDetails = details.filter((detail) => !/^Size\s*:/i.test(detail));
    if (item.quantity > 1) remainingDetails.push(`Quantity: ${item.quantity} Pieces`);
    return { sizes, details: remainingDetails };
  }).filter((block) => block.sizes.length > 0 || block.details.length > 0);

  for (const item of addons) {
    const accessory = supplierAccessoryLine(item);
    if (!accessory) continue;
    (accessory.trailing ? trailing : priority).set(accessory.key, accessory.line);
  }

  productBlocks.forEach((block, index) => {
    lines.push(...block.sizes.map((size) => productBlocks.length > 1 ? `Product ${index + 1} ${size}` : size));
  });
  const priorityOrder: SupplierAccessoryLine["key"][] = [
    "cable",
    "adhesive",
    "hanging",
    "mounting",
    "rgb",
    "outdoor",
    "uv_print",
  ];
  lines.push(...priorityOrder.map((key) => priority.get(key)).filter((line): line is string => Boolean(line)));
  productBlocks.forEach((block, index) => {
    if (productBlocks.length > 1 && block.details.length) lines.push(`Product ${index + 1}`);
    lines.push(...block.details);
  });

  const cleanNote = nullableText(note, 1000);
  if (cleanNote) {
    const likelyGerman = /\b(?:aber|achtung|au(?:ss|ß)en|bitte|darf|drinnen|fuer|für|innen|ist|kabel|mit|muss|nicht|netzteil|oder|ohne|schild|soll|teilen|und|wichtig)\b/i.test(cleanNote);
    if (likelyGerman) {
      throw new QuoteValidationError("Additional Information must be written in English.", [
        "Translate the assignment note into English before saving it to Trello.",
      ], 422);
    }
    lines.push(`Additional Information:\n${cleanNote.replace(/\bPower Supplys\b/gi, "Power Supplies")}`);
  }
  lines.push(...trailing.values());
  return lines.filter((line, index) => line !== "" || lines[index - 1] !== "").join("\n").trim();
}

function assignmentDescription(row: SupplierSaleRow, supplier: SupplierSaleSupplier, deliveryDate: string, note?: string | null) {
  return [
    `Supplier: ${supplierLabel(supplier, row.special_supplier_name)}`,
    `Lieferdatum Kunde: ${deliveryDate}`,
    `Kunde: ${row.customer_name || "-"}${row.customer_company ? ` / ${row.customer_company}` : ""}`,
    `E-Mail: ${row.customer_email || "-"}`,
    `Shopify: ${row.shopify_order_name || row.shopify_order_id || "-"}`,
    row.shopify_order_url ? `Shopify-Link: ${row.shopify_order_url}` : null,
    row.offer_public_url ? `Angebot: ${row.offer_public_url}` : null,
    row.final_pdf_url ? `Finaler Snapshot: ${row.final_pdf_url}` : null,
    row.supplier_trello_card_url ? `Supplier-Trello-Karte: ${row.supplier_trello_card_url}` : null,
    row.trello_card_id ? `Ursprungs-Trello-ID: ${row.trello_card_id}` : null,
    row.product_summary ? `Produkt: ${row.product_summary}` : null,
    row.recommendation_reasons?.length ? `Regeln: ${row.recommendation_reasons.join(", ")}` : null,
    note ? `Notiz: ${note}` : null,
    `Supplier Sale: ${row.id}`,
  ].filter(Boolean).join("\n");
}

async function projectSupplierTrelloCard(
  row: SupplierSaleRow,
  items: SupplierSaleItem[],
  supplier: SupplierSaleSupplier,
  deliveryDate: string,
  note?: string | null,
) {
  const metadata = jsonRecord(row.metadata);
  const confirmedCardId = trelloCardIdFromValue(metadata.trello_description_confirmed_card_id);
  if (supplier === "quentin") {
    const { cardId, card } = await readExactQuentinCard(row);
    if (confirmedCardId && confirmedCardId === cardId) {
      return {
        status: "synced" as const,
        cardId,
        cardUrl: `https://trello.com/c/${cardId}`,
        error: null,
        existingDescription: String(card.desc || ""),
      };
    }
    const verified = await getTrelloCard(cardId);
    if (verified.idBoard !== QUENTIN_NEON_BOARD_ID) {
      throw new QuoteValidationError("Trello-Aktualisierung konnte nicht verifiziert werden.", [
        "Die Vergabe bleibt sichtbar. Bitte die Quentin-Karte pruefen und den Vorgang erneut ausfuehren.",
      ], 409);
    }
    return {
      status: "synced" as const,
      cardId,
      cardUrl: `https://trello.com/c/${cardId}`,
      error: null,
      existingDescription: String(verified.desc || ""),
    };
  }

  if (!supplierTrelloProjectionEnabled()) {
    return {
      status: "skipped" as const,
      cardId: null,
      cardUrl: null,
      error: "Supplier-Trello-Projektion ist deaktiviert; es wird keine Supplier-Karte erstellt.",
    };
  }
  const listId = supplierTrelloListId(supplier);
  if (!listId) return { status: "skipped" as const, cardId: null, cardUrl: null, error: "Supplier-Trello-Liste ist nicht konfiguriert." };
  const card = await createTrelloCard({
    listId,
    name: trelloCardName(row, supplier, deliveryDate, row.special_supplier_name),
    desc: supplierProductionDescription(items, note),
  });
  return { status: "synced" as const, cardId: card.id, cardUrl: card.url || card.shortUrl || null, error: null };
}

async function ensureSupplierAssignmentTask(saleId: string, actor?: SupplierSaleActor | null, assigneeLabel?: string | null) {
  if (!supplierAssignmentTasksEnabled()) return { taskId: null, created: false };
  const row = await fetchSaleRowById(saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  if (row.active_task_id) return { taskId: row.active_task_id, created: false };
  const taskSupplier: SupplierSaleSupplier = row.assigned_supplier || (row.recommended_supplier === "quentin" ? "quentin" : "said");

  const sourceRef = `supplier_sale:${row.id}`;
  const existingTasks = await listOpsInternalTasks({ includeDone: false, requestId: row.request_id, limit: 150 });
  const existing = existingTasks.find((task) => task.sourceRef === sourceRef || task.description?.includes(`Supplier Sale: ${row.id}`));
  if (existing) {
    await patchSaleRow(row.id, { active_task_id: existing.id, task_sync_status: "synced", task_sync_error: null });
    return { taskId: existing.id, created: false };
  }

  const dueAt = row.supplier_due_date
    ? new Date(`${row.supplier_due_date}T09:00:00.000Z`).toISOString()
    : new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const task = await createOpsInternalTask(
    {
      title: `Sale ${row.shopify_order_name || row.offer_number || row.document_reference || row.sale_key} vergeben`,
      description: assignmentDescription(row, taskSupplier, row.supplier_due_date || row.customer_due_date || "offen", row.assignment_note),
      category: "admin",
      priority: row.supplier_due_date && row.supplier_due_date <= new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) ? "high" : "normal",
      assigneeLabel: nullableText(assigneeLabel, 120) || nullableText(process.env.SUPPLIER_ASSIGNMENT_TASK_ASSIGNEE, 120) || "Fabienne",
      dueAt,
      requestId: row.request_id,
      customerName: row.customer_name,
      customerEmail: row.customer_email,
      trelloCardId: row.supplier_trello_card_id || row.trello_card_id,
      sourceApp: "supplier_sales",
      sourceRef,
      metadata: {
        supplier_sale_id: row.id,
        shopify_order_id: row.shopify_order_id,
        offer_id: row.offer_id,
        supplier: row.assigned_supplier || row.recommended_supplier,
      },
    },
    actor || undefined,
  );
  await patchSaleRow(row.id, { active_task_id: task.id, task_sync_status: "synced", task_sync_error: null });
  return { taskId: task.id, created: true };
}

export async function cleanupSupplierAssignmentTasks(): Promise<SupplierAssignmentTaskCleanupResult> {
  const dedicatedRows = await supabaseRequest<Array<{ id: string }>>("ops_internal_tasks", undefined, {
    select: "id",
    source_app: "eq.supplier_sales",
    source_ref: "like.supplier_sale:%",
    status: "in.(open,in_progress,waiting)",
    limit: 1000,
  }).catch((error) => {
    if (
      error instanceof SupabaseRestError &&
      (String(error.details || "").includes("ops_internal_tasks") || String(error.message || "").includes("ops_internal_tasks"))
    ) {
      return [] as Array<{ id: string }>;
    }
    throw error;
  });

  let archivedDedicatedTasks = 0;
  if (dedicatedRows.length) {
    await supabaseRequest("ops_internal_tasks", {
      method: "PATCH",
      body: JSON.stringify({
        status: "archived",
        completed_at: new Date().toISOString(),
        completed_by: "supplier-sales-cleanup",
        updated_by: "supplier-sales-cleanup",
      }),
      headers: { Prefer: "return=minimal" },
    }, {
      id: inList(dedicatedRows.map((row) => row.id)),
    });
    archivedDedicatedTasks = dedicatedRows.length;
  }

  const fallbackRows = await supabaseRequest<Array<{ id: string }>>("sales_tasks", undefined, {
    select: "id",
    source: "eq.ops_internal",
    source_ref: "like.supplier_sale:%",
    status: "in.(open,waiting,blocked)",
    limit: 1000,
  }).catch((error) => {
    if (
      error instanceof SupabaseRestError &&
      (String(error.details || "").includes("sales_tasks") || String(error.message || "").includes("sales_tasks"))
    ) {
      return [] as Array<{ id: string }>;
    }
    throw error;
  });

  let closedFallbackTasks = 0;
  if (fallbackRows.length) {
    await supabaseRequest("sales_tasks", {
      method: "PATCH",
      body: JSON.stringify({
        status: "closed",
        completed_at: new Date().toISOString(),
      }),
      headers: { Prefer: "return=minimal" },
    }, {
      id: inList(fallbackRows.map((row) => row.id)),
    });
    closedFallbackTasks = fallbackRows.length;
  }

  const saleRows = await supabaseRequest<Array<{ id: string }>>("supplier_sales", undefined, {
    select: "id",
    active_task_id: "not.is.null",
    limit: 1000,
  });

  let clearedSales = 0;
  if (saleRows.length) {
    await supabaseRequest("supplier_sales", {
      method: "PATCH",
      body: JSON.stringify({
        active_task_id: null,
        task_sync_status: "skipped",
        task_sync_error: null,
      }),
      headers: { Prefer: "return=minimal" },
    }, {
      id: inList(saleRows.map((row) => row.id)),
    });
    clearedSales = saleRows.length;
  }

  return { archivedDedicatedTasks, closedFallbackTasks, clearedSales };
}

export async function generateSupplierOrderConfirmationPdf(saleId: string): Promise<SupplierOrderConfirmationPdf> {
  const row = await fetchSaleRowById(saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  if (row.shopify_order_id) {
    const orderId = row.shopify_order_id.replace(/^gid:\/\/shopify\/Order\//, "");
    if (!/^\d+$/.test(orderId)) throw new Error("order_confirmation_order_id_invalid");
    const cases = await supabaseRequest<import("./billing/repository").BillingCaseRow[]>("billing_cases", undefined, {
      select: "*", shopify_order_id: `in.(${orderId},gid://shopify/Order/${orderId})`, limit: 2,
    });
    if (cases.length > 1) throw new Error("order_confirmation_billing_case_ambiguous");
    if (cases[0]) {
      const input = orderConfirmationFromBillingCase(cases[0], row);
      return { fileName: orderConfirmationFileName(row.document_reference || input.reference), bytes: await renderOrderConfirmation(input) };
    }
  }
  const itemRows = await fetchItemsForSale(row.id);
  const snapshot = jsonRecord(row.offer_snapshot);
  const input = orderConfirmationFromSnapshot(snapshot, {
    reference: row.shopify_order_name || row.document_reference || row.offer_number || row.sale_key,
    offerNumber: row.offer_number,
    acceptedAt: recordString(snapshot, ["acceptedAt", "signedAt"], 80) || row.created_at,
    currency: row.currency || "EUR",
    customerName: row.customer_name, customerCompany: row.customer_company,
    subtotal: numericValue(row.subtotal_price), total: numericValue(row.total_price),
    fallbackItems: itemRows.map(item => ({ title: item.title || "Position", description: recordString(item.raw_line_item, ["description"], 4000) || "", quantity: Number(item.quantity || 1), unitPrice: null, total: null })),
  });
  if (["paid", "partially_refunded"].includes(row.shopify_payment_status) || row.payment_decision_status === "paid_confirmed") {
    input.paymentTerms = "Der Gesamtbetrag ist vollständig bezahlt. Es ist keine weitere Zahlung erforderlich.";
  }
  return { fileName: orderConfirmationFileName(row.document_reference || row.offer_number || input.reference), bytes: await renderOrderConfirmation(input) };
}

function orderConfirmationEmailWebhookUrl() {
  return nullableText(
    process.env.SUPPLIER_ORDER_CONFIRMATION_WEBHOOK_URL ||
      process.env.N8N_SUPPLIER_ORDER_CONFIRMATION_WEBHOOK_URL ||
      process.env.ORDER_CONFIRMATION_WEBHOOK_URL,
    1000,
  );
}

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function orderConfirmationReference(row: SupplierSaleRow) {
  return row.document_reference || row.offer_number || row.shopify_order_name || row.sale_key;
}

function orderConfirmationSubject(row: SupplierSaleRow) {
  return `Auftragsbestätigung ${orderConfirmationReference(row)}`;
}

function customerGreeting(row: SupplierSaleRow) {
  const name = nullableText(row.customer_name, 120);
  return name ? `Guten Tag ${name},` : "Guten Tag,";
}

function orderConfirmationEmailText(row: SupplierSaleRow) {
  const reference = orderConfirmationReference(row);
  return [
    customerGreeting(row),
    "",
    `anbei erhalten Sie die Auftragsbestätigung zu ${reference}.`,
    "",
    "Viele Grüße",
    "Fabienne",
    "NEONTRIP",
  ].join("\n");
}

function orderConfirmationEmailHtml(row: SupplierSaleRow) {
  const reference = escapeHtml(orderConfirmationReference(row));
  return [
    `<p>${escapeHtml(customerGreeting(row))}</p>`,
    `<p>anbei erhalten Sie die Auftragsbestätigung zu <strong>${reference}</strong>.</p>`,
    "<p>Viele Grüße<br>Fabienne<br>NEONTRIP</p>",
  ].join("");
}

async function sendOrderConfirmationEmailWebhook(input: {
  row: SupplierSaleRow;
  pdf: SupplierOrderConfirmationPdf;
  recipientEmail: string;
  idempotencyKey: string;
  requestedBy: string | null;
  pdfHash: string;
}) {
  const url = orderConfirmationEmailWebhookUrl();
  if (!url) {
    return {
      status: "failed" as const,
      providerMessageId: null,
      error: "Auftragsbestaetigung-Webhook ist nicht konfiguriert.",
    };
  }

  const payload = {
    kind: "supplier_order_confirmation",
    saleId: input.row.id,
    saleKey: input.row.sale_key,
    source: input.row.source,
    documentReference: input.row.document_reference,
    offerNumber: input.row.offer_number,
    shopifyOrderName: input.row.shopify_order_name,
    recipientEmail: input.recipientEmail,
    customerName: input.row.customer_name,
    customerCompany: input.row.customer_company,
    subject: orderConfirmationSubject(input.row),
    text: orderConfirmationEmailText(input.row),
    html: orderConfirmationEmailHtml(input.row),
    signature: "fabienne_neontrip",
    requestedBy: input.requestedBy,
    idempotencyKey: input.idempotencyKey,
    attachment: {
      filename: input.pdf.fileName,
      contentType: "application/pdf",
      contentBase64: Buffer.from(input.pdf.bytes).toString("base64"),
      sha256: input.pdfHash,
    },
  };

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await response.json().catch(() => null) as JsonRecord | null;
  if (!response.ok) {
    return {
      status: "failed" as const,
      providerMessageId: null,
      error: `Auftragsbestaetigung-Webhook HTTP ${response.status}`,
    };
  }
  return {
    status: "sent" as const,
    providerMessageId: recordString(body || {}, ["providerMessageId", "messageId", "id"], 260),
    error: null,
  };
}

export async function sendSupplierOrderConfirmationEmail(
  input: SupplierOrderConfirmationEmailInput,
  actor?: SupplierSaleActor | null,
): Promise<SupplierOrderConfirmationEmailResult> {
  const sale = await getSupplierSale(input.saleId);
  const row = await fetchSaleRowById(sale.id);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);

  const recipientEmail = lowerNullable(input.recipientEmail || row.customer_email, 260);
  if (!recipientEmail) throw new QuoteValidationError("Empfaenger-E-Mail fehlt.", ["Empfaenger-E-Mail fehlt."], 422);

  const requestedBy = nullableText(input.requestedBy || input.operatorName || actor?.operatorName, 120);
  const now = new Date().toISOString();
  const pdf = await generateSupplierOrderConfirmationPdf(row.id);
  const pdfHash = createHash("sha256").update(Buffer.from(pdf.bytes)).digest("hex");
  const idempotencyKey = nullableText(input.idempotencyKey, 260)
    || `supplier-sale:${row.id}:order-confirmation-email:${hashPayload({
      recipient_email: recipientEmail,
      pdf_sha256: pdfHash,
    })}`;

  const webhookReady = Boolean(orderConfirmationEmailWebhookUrl());
  if (!webhookReady) {
    const updated = await patchSaleRow(row.id, {
      metadata: {
        ...(row.metadata || {}),
        order_confirmation_email: {
          status: "failed",
          recipient_email: recipientEmail,
          requested_at: now,
          sent_at: null,
          requested_by: requestedBy,
          provider_message_id: null,
          error: "Auftragsbestaetigung-Webhook ist nicht konfiguriert.",
          idempotency_key: idempotencyKey,
          pdf_file_name: pdf.fileName,
          pdf_sha256: pdfHash,
        },
      },
    });
    await insertEvent({
      saleId: row.id,
      eventType: "manual_note",
      actor: actor || { operatorName: input.operatorName || null },
      idempotencyKey: `${idempotencyKey}:config-missing`,
      payload: { kind: "order_confirmation_email", status: "failed", recipient_email: recipientEmail, error: "webhook_missing" },
    });
    return {
      sale: mapSale(updated, sale.items, sale.latestEvent),
      status: "failed",
      recipientEmail,
      providerMessageId: null,
      error: "Auftragsbestaetigung-Webhook ist nicht konfiguriert.",
    };
  }

  const reserved = await insertEvent({
    saleId: row.id,
    eventType: "manual_note",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey,
    payload: {
      kind: "order_confirmation_email_reserved",
      recipient_email: recipientEmail,
      requested_by: requestedBy,
      pdf_file_name: pdf.fileName,
      pdf_sha256: pdfHash,
    },
  });
  if (!reserved) {
    return {
      sale,
      status: sale.orderConfirmationEmail?.status || "skipped",
      recipientEmail,
      providerMessageId: sale.orderConfirmationEmail?.providerMessageId || null,
      error: sale.orderConfirmationEmail?.error || "Auftragsbestaetigung wurde fuer diesen PDF-Stand bereits verarbeitet.",
    };
  }

  const webhook = await sendOrderConfirmationEmailWebhook({
    row,
    pdf,
    recipientEmail,
    idempotencyKey,
    requestedBy,
    pdfHash,
  });

  const receipt = {
    status: webhook.status,
    recipient_email: recipientEmail,
    requested_at: now,
    sent_at: webhook.status === "sent" ? new Date().toISOString() : null,
    requested_by: requestedBy,
    provider_message_id: webhook.providerMessageId,
    error: webhook.error,
    idempotency_key: idempotencyKey,
    pdf_file_name: pdf.fileName,
    pdf_sha256: pdfHash,
  };
  // Retain the known provider result before updating the independently changing sale.
  const resultRecorded = await insertEvent({
    saleId: row.id,
    eventType: "manual_note",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: `${idempotencyKey}:result`,
    payload: { kind: "order_confirmation_email", ...receipt },
  });
  let updated: SupplierSaleRow;
  try {
    // Retry only this metadata merge on a row-version conflict, never the webhook.
    updated = await patchProductionMetadata(row.id, { order_confirmation_email: receipt });
  } catch {
    throw new QuoteValidationError(resultRecorded
      ? "Das Versandergebnis wurde protokolliert, konnte aber noch nicht an der Vergabe gespeichert werden. Bitte den Versandstatus prüfen; nicht erneut senden."
      : "Das Versandergebnis konnte nicht sicher gespeichert werden. Bitte den Versandstatus prüfen; nicht erneut senden.", [], 409);
  }

  return {
    sale: mapSale(updated, sale.items, sale.latestEvent),
    status: webhook.status,
    recipientEmail,
    providerMessageId: webhook.providerMessageId,
    error: webhook.error,
  };
}

async function ensureSupplierDeadlineTask(row: SupplierSaleRow, actor?: SupplierSaleActor | null, now = new Date()) {
  if (!supplierSaleNeedsDeadlineTask(row, now)) return { taskId: nullableText(row.metadata?.deadline_task_id, 120), created: false };

  const dueDate = row.supplier_due_date || row.customer_due_date;
  const sourceRef = `supplier_deadline:${row.id}`;
  const existingTasks = await listOpsInternalTasks({ includeDone: false, requestId: row.request_id, limit: 150 });
  const existing = existingTasks.find((task) => task.sourceRef === sourceRef || task.description?.includes(`Supplier Deadline Sale: ${row.id}`));
  if (existing) {
    await patchSaleRow(row.id, {
      metadata: {
        ...(row.metadata || {}),
        deadline_task_id: existing.id,
        deadline_task_created_at: row.metadata?.deadline_task_created_at || existing.createdAt,
      },
      task_sync_error: null,
    });
    return { taskId: existing.id, created: false };
  }

  const eventKey = `supplier-sale:${row.id}:deadline-task:${dueDate}`;
  const reserved = await insertEvent({
    saleId: row.id,
    eventType: "manual_note",
    actor,
    idempotencyKey: eventKey,
    payload: {
      kind: "deadline_task_reserved",
      due_date: dueDate,
      assignment_status: row.assignment_status,
    },
  });
  if (!reserved) return { taskId: null, created: false };

  let task;
  try {
    task = await createOpsInternalTask(
      {
        title: `Deadline erreicht: ${row.shopify_order_name || row.offer_number || row.document_reference || row.sale_key}`,
        description: [
          `Supplier Deadline Sale: ${row.id}`,
          `Deadline: ${dueDate || "-"}`,
          `Status: ${row.assignment_status}`,
          `Kunde: ${row.customer_name || "-"}`,
          `E-Mail: ${row.customer_email || "-"}`,
          row.customer_phone ? `Telefon: ${row.customer_phone}` : null,
          row.total_price !== null ? `Wert: ${row.total_price} ${row.currency || "EUR"}` : null,
          row.assigned_supplier ? `Supplier: ${supplierLabel(row.assigned_supplier, row.special_supplier_name)}` : null,
          row.shopify_order_url ? `Shopify: ${row.shopify_order_url}` : null,
          row.offer_public_url ? `Angebot: ${row.offer_public_url}` : null,
          row.supplier_trello_card_url ? `Supplier-Karte: ${row.supplier_trello_card_url}` : null,
        ].filter(Boolean).join("\n"),
        category: "problem",
        priority: "urgent",
        assigneeLabel: nullableText(process.env.SUPPLIER_DEADLINE_TASK_ASSIGNEE, 120) || "Fabienne",
        dueAt: now.toISOString(),
        requestId: row.request_id,
        customerName: row.customer_name,
        customerEmail: row.customer_email,
        trelloCardId: row.supplier_trello_card_id || row.trello_card_id,
        sourceApp: "supplier_sales",
        sourceRef,
        metadata: {
          supplier_sale_id: row.id,
          shopify_order_id: row.shopify_order_id,
          offer_id: row.offer_id,
          deadline: dueDate,
          assignment_status: row.assignment_status,
          kind: "supplier_deadline_reached",
        },
      },
      actor || undefined,
    );
  } catch (error) {
    await supabaseRequest("supplier_sale_events", {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    }, {
      idempotency_key: `eq.${eventKey}`,
    }).catch(() => null);
    throw error;
  }

  await patchSaleRow(row.id, {
    metadata: {
      ...(row.metadata || {}),
      deadline_task_id: task.id,
      deadline_task_created_at: now.toISOString(),
      deadline_task_due_date: dueDate,
    },
    task_sync_error: null,
  });
  return { taskId: task.id, created: true };
}

export async function createSupplierDeadlineTasks(actor?: SupplierSaleActor | null, now = new Date()): Promise<SupplierDeadlineTaskResult> {
  const today = now.toISOString().slice(0, 10);
  const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", undefined, {
    select: "*",
    assignment_status: "not.in.(completed,canceled)",
    or: `(supplier_due_date.lte.${today},and(supplier_due_date.is.null,customer_due_date.lte.${today}))`,
    order: "supplier_due_date.asc.nullslast,updated_at.desc",
    limit: 100,
  });

  const candidates = rows.filter((row) => supplierSaleNeedsDeadlineTask(row, now));
  const result: SupplierDeadlineTaskResult = {
    checked: rows.length,
    created: 0,
    skipped: rows.length - candidates.length,
    failed: 0,
    taskIds: [],
    errors: [],
  };

  for (const row of candidates) {
    try {
      const task = await ensureSupplierDeadlineTask(row, actor, now);
      if (task.created) result.created += 1;
      else result.skipped += 1;
      if (task.taskId) result.taskIds.push(task.taskId);
    } catch (error) {
      result.failed += 1;
      const message = error instanceof Error ? error.message : "Deadline-Aufgabe konnte nicht erstellt werden.";
      result.errors.push({ saleId: row.id, error: message });
      await patchSaleRow(row.id, {
        task_sync_status: "failed",
        task_sync_error: message,
      }).catch(() => null);
    }
  }

  return result;
}

function assertSupplier(value: unknown): SupplierSaleSupplier {
  const supplier = cleanText(value, 40) as SupplierSaleSupplier;
  if (!SUPPLIER_SALE_SUPPLIERS.includes(supplier)) {
    throw new QuoteValidationError("Supplier ist ungueltig.", ["Bitte Quentin, Saeid oder Weitere Supplier waehlen."], 422);
  }
  return supplier;
}

function assertPaymentDecision(value: unknown): SupplierSalePaymentDecision {
  const decision = cleanText(value, 80) as SupplierSalePaymentDecision;
  if (!SUPPLIER_PAYMENT_DECISIONS.includes(decision)) {
    throw new QuoteValidationError("Zahlungsentscheidung ist ungueltig.", ["Bitte Zahlungsentscheidung pruefen."], 422);
  }
  return decision;
}

export async function updateSupplierSalePaymentDecision(input: {
  saleId: string;
  paymentDecisionStatus: SupplierSalePaymentDecision;
  paymentDueAt?: string | null;
  operatorName?: string | null;
}, actor?: SupplierSaleActor | null) {
  const sale = await getSupplierSale(input.saleId);
  const decision = assertPaymentDecision(input.paymentDecisionStatus);
  const updated = await patchSaleRow(sale.id, {
    payment_decision_status: decision,
    payment_due_at: normalizeIsoTimestamp(input.paymentDueAt, "Zahlungsfrist"),
    assignment_status: deriveAssignmentStatus({
      paymentDecisionStatus: decision,
      assignedSupplier: sale.assignedSupplier,
      currentStatus: sale.assignmentStatus,
    }),
  });
  await insertEvent({
    saleId: sale.id,
    eventType: "payment_status_changed",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: `supplier-sale:${sale.id}:payment-decision:${decision}:${Date.now()}`,
    payload: { decision },
  });
  return mapSale(updated, sale.items, sale.latestEvent);
}

export async function acknowledgeSupplierSalePostOrderChange(input: SupplierSalePostOrderReviewInput, actor?: SupplierSaleActor | null) {
  const id = nullableText(input.saleId, 120);
  if (!id) throw new QuoteValidationError("Sale-ID fehlt.", ["Sale-ID fehlt."], 422);
  const row = await fetchSaleRowById(id);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);

  const currentReview = jsonRecord(row.metadata?.post_order_review);
  const snapshotReview = jsonRecord(row.offer_snapshot?.postOrderReview);
  const review = Object.keys(currentReview).length ? currentReview : snapshotReview;
  const now = new Date().toISOString();
  const operatorName = nullableText(input.operatorName || actor?.operatorName, 120);
  const reviewNote = nullableText(input.reviewNote, 1000);
  const metadata = {
    ...jsonRecord(row.metadata),
    post_order_review: {
      ...review,
      status: "closed",
      reviewedAt: now,
      reviewedBy: operatorName,
      reviewNote,
    },
  };

  const updated = await patchSaleRow(row.id, { metadata });
  await insertEvent({
    saleId: row.id,
    eventType: "post_order_change_acknowledged",
    actor: actor || { operatorName },
    idempotencyKey: `supplier-sale:${row.id}:post-order-change-ack:${Date.now()}`,
    payload: {
      reviewed_at: now,
      reviewed_by: operatorName,
      review_note: reviewNote,
      previous_status: postOrderReviewFromRow(row).status,
    },
  });

  const [items, latestEvent] = await Promise.all([fetchItemsForSale(updated.id), fetchLatestEventForSale(updated.id)]);
  return mapSale(updated, items.map(mapItem), latestEvent ? mapEvent(latestEvent) : null);
}

async function reserveSupplierAssignmentAttempt(input: {
  saleId: string;
  attemptKey: string;
  supplier: SupplierSaleSupplier;
  operatorName: string | null;
  requestedDeliveryDate: string;
  assignmentNote: string | null;
  paymentDecisionStatus: SupplierSalePaymentDecision;
  tagValue: string | null;
  assigneeLabel: string | null;
  specialSupplierName: string | null;
  shopifySupplierTagConfirmed: boolean;
  metadata?: JsonRecord;
}) {
  try {
    await supabaseRequest("supplier_assignment_attempts", {
      method: "POST",
      body: JSON.stringify({
        sale_id: input.saleId,
        attempt_key: input.attemptKey,
        supplier: input.supplier,
        operator_name: input.operatorName,
        requested_delivery_date: input.requestedDeliveryDate,
        assignment_note: input.assignmentNote,
        payment_decision_status: input.paymentDecisionStatus,
        status: "pending",
        shopify_tag_value: input.tagValue,
        metadata: {
          ...input.metadata,
          assignee_label: input.assigneeLabel,
          special_supplier_name: input.specialSupplierName,
          shopify_supplier_tag_confirmed: input.shopifySupplierTagConfirmed,
        },
      }),
      headers: { Prefer: "return=minimal" },
    });
    return true;
  } catch (error) {
    if (error instanceof SupabaseRestError && error.status === 409) return false;
    throw error;
  }
}

/** Structured recovery stays scoped to the reviewed production path. */
export class ProductionReviewError extends QuoteValidationError {
  constructor(public readonly code: string, message: string, public readonly recoveryAction: ReviewRecoveryAction,
    public readonly problems: ReviewProblem[] = [], status = 409) {
    super(message, problems.map(p => p.message), status);
  }
}

export async function saveSupplierSaleReviewDraft(saleId: string, value: unknown, expectedRevision: number, actor?: SupplierSaleActor | null): Promise<ReviewDraft> {
  const invalid = reviewDraftInputIssues(value);
  if (invalid.length || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new ProductionReviewError("draft_format", invalid[0] || "Die Entwurfsversion fehlt. Bitte den aktuellen Stand laden.", "edit", [], 422);
  const input = reviewDraftContent(value as ReviewDraftInput);
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await fetchSaleRowById(saleId);
    const review = row?.metadata.production_review as ProductionReview | undefined;
    if (!row || !review) throw new ProductionReviewError("review_missing", "Für diesen Auftrag fehlt der Prüfentwurf. Bitte neu vorbereiten.", "prepare");
    if (review.id !== input.approval.reviewId) throw new ProductionReviewError("review_changed", "Der Prüfentwurf wurde inzwischen erneuert. Deine lokale Auswahl bleibt sichtbar; bitte den aktuellen Stand laden.", "load");
    const handoff = row.metadata.production_handoff as ProductionHandoff | undefined;
    if (row.metadata.manual_trello_handoff || ["completed", "canceled", "in_production"].includes(row.assignment_status)
      || handoff?.status === "pending" || handoff?.releaseAttempted || (handoff && handoff.reviewId === review.id)) {
      throw new ProductionReviewError("handoff_locked", "Die Übergabe wurde bereits gestartet. Bitte ihren Stand laden; der freigegebene Entwurf wird nicht überschrieben.", "status");
    }
    const current = row.metadata.production_review_draft as ReviewDraft | undefined;
    // A lost save acknowledgement can be retried without creating another revision.
    if (current?.approval.reviewId === review.id && productionHash(reviewDraftContent(current)) === productionHash(input)) return current;
    if ((current?.revision || 0) !== expectedRevision) throw new ProductionReviewError("draft_conflict", "Dieser Prüfentwurf wurde in einer anderen Ansicht gespeichert. Deine lokale Auswahl wurde nicht überschrieben. Bitte den neueren Stand ansehen.", "load");
    const draft: ReviewDraft = { ...input, version: 1, revision: expectedRevision + 1, savedAt: new Date().toISOString(),
      savedBy: nullableText(actor?.operatorName, 120), previousChoices: current?.previousChoices || [] };
    const saved = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
      method: "PATCH", headers: { Prefer: "return=representation" }, body: JSON.stringify({ metadata: { ...row.metadata, production_review_draft: draft } }),
    }, { id: `eq.${row.id}`, updated_at: `eq.${row.updated_at}`, select: "id" });
    if (saved[0]) return draft;
  }
  throw new ProductionReviewError("draft_busy", "Der Auftrag wird gerade gleichzeitig aktualisiert. Deine Auswahl ist noch nicht gespeichert. Bitte Speichern erneut versuchen.", "retry");
}

function productionHash(value: unknown) {
  return createHash("sha256").update(JSON.stringify(value)).digest("hex");
}

function supplierProductionReviewStatus(metadata: JsonRecord) {
  // Retain an unused AI draft as history, without presenting it as an unfinished handoff.
  if (jsonRecord(metadata.manual_trello_handoff).confirmed_at) return null;
  return nullableText(jsonRecord(metadata.production_handoff).status, 30) || (metadata.production_review ? "prepared" : null);
}

function validateProductionCardIdentity(row: SupplierSaleRow, card: ProductionTrelloCard, requireMatch = false, configuratorItems?: SupplierSaleItemRow[]) {
  if (card.closed) throw new QuoteValidationError("Diese Trello-Karte ist archiviert. Bitte die aktuelle Produktionskarte auswählen.", [], 409);
  if (card.idBoard !== QUENTIN_REVIEW_BOARD) throw new QuoteValidationError("Diese Karte liegt nicht auf dem Quentin-Board.", [], 409);
  const requestMarkers = [...card.desc.matchAll(/Request[- ]ID\s*:\s*([a-f0-9-]{36})/gi)].map(m => m[1].toLowerCase());
  const orderMarkers = [...card.name.matchAll(/#NEONT\d+\b/gi)].map(m => m[0].toUpperCase());
  const request = row.request_id?.toLowerCase();
  const order = row.shopify_order_name?.toUpperCase();
  // Configurator cards carry stable Shopify order/line IDs instead of a Request-ID.
  // Only the manual handoff supplies current items; other approval paths stay unchanged.
  const configMarkers = configuratorItems ? [...card.desc.matchAll(/\[SHOPIFY-CONFIGURATOR:([1-9]\d*):([1-9]\d*)\]/g)] : [];
  const shopifyOrderId = row.shopify_order_id?.replace(/^gid:\/\/shopify\/Order\//, "");
  const lineIds = (configuratorItems || []).filter(item => Number(item.quantity) > 0)
    .map(item => item.line_item_key.replace(/^gid:\/\/shopify\/LineItem\//, ""));
  if (configMarkers.some(marker => marker[1] !== shopifyOrderId || !lineIds.includes(marker[2]))) {
    throw new QuoteValidationError("Die Karte enthält eine widersprechende Auftragszuordnung. Bitte die richtige Karte auswählen.", [], 409);
  }
  // One item-specific card must not mark a multi-item order as fully handed over.
  const configMatch = configuratorItems?.length === 1 && lineIds.length === 1 && configMarkers.length === 1;
  if ((request && requestMarkers.some(id => id !== request)) || (order && orderMarkers.some(id => id !== order))) {
    throw new QuoteValidationError("Die Karte enthält eine widersprechende Auftragszuordnung. Bitte die richtige Karte auswählen.", [], 409);
  }
  if (requireMatch && !(order && orderMarkers.includes(order)) && !(request && requestMarkers.includes(request)) && !configMatch) {
    throw new QuoteValidationError("Die Karte ist diesem Auftrag nicht eindeutig zugeordnet. Bitte Auftragsnummer im Kartentitel oder Request-ID prüfen.", [], 409);
  }
}
/** Shopify preserves this ID even when the import replaces the database rows. */
function acceptedItemId(item: SupplierSaleItemRow) {
  const property = arrayRecords(item.raw_line_item.properties).find(p => p.name === "Offer Item ID");
  return String(property?.value || item.raw_line_item.id || item.line_item_key);
}

// Shopify may split a single offer position between two adjacent cent prices.
// Only normalize the review input. Keep the original rows for order hashes and uploads.
export function preparationItems(snapshot: JsonRecord, items: SupplierSaleItemRow[]) {
  const groups = new Map<string, SupplierSaleItemRow[]>();
  for (const item of items) {
    const id = acceptedItemId(item);
    const group = groups.get(id) || [];
    group.push(item);
    groups.set(id, group);
  }
  const combined = [...groups.entries()].flatMap(([id, rows]) => {
    if (rows.length !== 2) return rows;
    const quantity = rows[0].quantity + rows[1].quantity;
    const allocation = "_NEONTRIP Cent Allocation";
    const parts = rows.map(row => {
      const raw = row.raw_line_item;
      const properties = arrayRecords(raw.properties);
      const one = (name: string) => {
        const values = properties.filter(p => p.name === name);
        return values.length === 1 ? values[0].value : undefined;
      };
      if (!/^gid:\/\/shopify\/LineItem\/[1-9]\d*$/.test(row.line_item_key) || raw.id !== row.line_item_key
        || !Number.isSafeInteger(row.quantity) || row.quantity <= 0 || raw.quantity !== row.quantity
        || !Array.isArray(raw.properties) || properties.length !== raw.properties.length
        || one("Offer Item ID") !== id || one("_NEONTRIP Source Quantity") !== String(quantity)) return null;
      const product = { ...raw, id: undefined, quantity, properties: properties.filter(p => p.name !== allocation) };
      return { part: one(allocation), product, fields: [row.sale_id, row.title, row.sku, row.variant_title,
        row.product_type, row.image_url, row.requires_quentin] };
    });
    const lower = parts.find(p => p?.part === "lower");
    const upper = parts.find(p => p?.part === "upper");
    if (!lower || !upper || rows[0].line_item_key === rows[1].line_item_key
      || !isDeepStrictEqual(lower.fields, upper.fields) || !isDeepStrictEqual(lower.product, upper.product)) return rows;
    return [{ ...rows[0], quantity, raw_line_item: lower.product }];
  });
  return productionReviewItems(snapshot, combined);
}

export function productionReviewItems(snapshot: JsonRecord, items: SupplierSaleItemRow[]): SupplierSaleItemRow[] {
  const accepted = arrayRecords(snapshot.lineItems);
  const seen = new Set<string>();
  const mapped = items.map(item => {
    const id = acceptedItemId(item);
    const matches = accepted.filter(a => a.id === id);
    if (matches.length !== 1 || seen.has(id)) throw new QuoteValidationError("Bestellung und angenommenes Angebot lassen sich nicht eindeutig über die Positions-ID zuordnen. Bitte die geänderten Positionen prüfen.", [], 422);
    seen.add(id);
    const original = matches[0];
    if (!Number.isFinite(Number(item.quantity)) || Number(item.quantity) <= 0 || Number(original.quantity) !== Number(item.quantity)) throw new QuoteValidationError(`Die Menge von „${item.title}“ fehlt oder wurde nach Angebotsannahme geändert. Bitte zuerst den Bestellabgleich klären.`, [], 422);
    const description = arrayRecords(item.raw_line_item.properties).find(p => /^(beschreibung|description)$/i.test(String(p.name)))?.value;
    return { ...item, id, product_type: item.product_type || String(original.section || ""),
      raw_line_item: { ...original, ...item.raw_line_item,
        // Only the accepted selection supplies the image; current Shopify content remains visible.
        purchasedImageId: original.purchasedImageId, purchasedImageUrl: original.purchasedImageUrl,
        purchasedImageTitle: original.purchasedImageTitle, imageUrl: original.imageUrl,
        description: description || item.raw_line_item.description || original.description,
      },
    };
  });
  if (seen.size !== accepted.length) throw new QuoteValidationError("Seit Angebotsannahme wurden Positionen entfernt. Bitte zuerst den Bestellabgleich klären.", [], 422);
  return mapped;
}

export function productionOrderHash(row: SupplierSaleRow, items: SupplierSaleItemRow[]) {
  return productionHash({
    offer: row.offer_id, order: row.shopify_order_id, name: row.shopify_order_name,
    email: row.customer_email, request: row.request_id, customerDueDate: row.customer_due_date,
    snapshot: row.offer_snapshot, items: items.map(i => ({ id: acceptedItemId(i), title: i.title, type: i.product_type, quantity: i.quantity, raw: i.raw_line_item })).sort((a, b) => a.id.localeCompare(b.id)),
    change: jsonRecord(row.metadata.post_order_review),
  });
}
function productionCardHash(card: ProductionTrelloCard) {
  return productionHash({
    id: card.id, board: card.idBoard, list: card.idList, name: card.name, desc: card.desc,
    cover: card.idAttachmentCover, closed: card.closed,
    attachments: card.attachments.map(a => ({ id: a.id, name: a.name, url: a.url, bytes: a.bytes })).sort((a, b) => a.id.localeCompare(b.id)),
  });
}
async function patchProductionMetadata(
  saleId: string, metadataPatch: JsonRecord, patch: Partial<SupplierSaleRow> = {},
  expectedCardRow?: SupplierSaleRow,
) {
  // Optimistic compare-and-swap preserves metadata written by a concurrent Offers/Shopify sync.
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await fetchSaleRowById(saleId);
    if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", [], 404);
    // A receipt for the previously verified card must not rebind a newer card.
    if (expectedCardRow && (["supplier_trello_card_id", "quentin_trello_card_id", "trello_card_id"] as const)
      .some(key => row[key] !== expectedCardRow[key])) {
      throw new QuoteValidationError("Die Kartenverknüpfung wurde gleichzeitig geändert. Die Trello-Aktion wurde bereits ausgeführt; bitte den Kartenstand prüfen.", [], 409);
    }
    if (patch.assignment_status && ["completed", "canceled"].includes(row.assignment_status)) throw new QuoteValidationError("Die Sale wurde zwischenzeitlich abgeschlossen oder storniert.", [], 409);
    const rows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...patch, metadata: { ...jsonRecord(row.metadata), ...metadataPatch } }),
    }, { id: `eq.${saleId}`, updated_at: `eq.${row.updated_at}`, select: "*" });
    if (rows[0]) return rows[0];
  }
  throw new QuoteValidationError("Die Sale wurde gleichzeitig geändert. Bitte neu laden.", [], 409);
}

async function productionReviewCard(row: SupplierSaleRow, signal?: AbortSignal) {
  const lookup = await lookupExactQuentinCard(row, signal);
  if (!lookup.cardId || !lookup.card) throw new QuoteValidationError("Bitte die Quentin-Karte über den vorhandenen Kartenlink eindeutig zuordnen.", [], 422);
  const card = await readProductionTrelloCard(lookup.cardId, signal);
  const bound = [row.supplier_trello_card_id, row.quentin_trello_card_id, row.trello_card_id].includes(card.id);
  if (!bound && (lookup.candidates.length !== 1 || !["request_id", "order_number"].includes(lookup.candidates[0].matchBasis))) {
    throw new QuoteValidationError("Die Kartensuche ist nicht eindeutig. Bitte zuerst den Kartenlink bestätigen.", [], 409);
  }
  validateProductionCardIdentity(row, card);
  return card;
}
async function readPurchasedProductionImage(urlValue: string, fetcher: typeof fetch = fetch) {
  let url = new URL(urlValue);
  const storageHost = new URL(process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || "https://invalid.example").hostname;
  const allowed = (url: URL) => !(url.protocol !== "https:" || url.username || url.password
    || !(url.hostname === "angebote.neontrip.de" || (url.hostname === storageHost && url.pathname.startsWith("/storage/v1/object/public/"))));
  let response: Response | null = null;
  for (let redirects = 0; redirects <= 3; redirects++) {
    if (!allowed(url)) throw new QuoteValidationError("Das gekaufte Bild stammt nicht aus der vorhandenen Offers-/Supabase-Anbindung.", [], 422);
    response = await fetcher(url.toString(), { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(30_000) });
    if (![301, 302, 303, 307, 308].includes(response.status)) break;
    const location = response.headers.get("location");
    if (!location || redirects === 3) throw new Error("Das gekaufte Bild konnte nicht eindeutig aufgelöst werden.");
    url = new URL(location, url);
  }
  if (!response) throw new Error("Das gekaufte Bild fehlt.");
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) throw new Error("Das gekaufte Angebotsbild konnte nicht vollständig gelesen werden.");
  const { readBoundedResponseBytes } = await import("./arrival-labels/printing");
  const bytes = await readBoundedResponseBytes(response, 25 * 1024 * 1024);
  return { bytes, contentType: response.headers.get("content-type")!.split(";")[0], hash: createHash("sha256").update(bytes).digest("hex") };
}

const REVIEW_PREPARATION_MAX_MS = { automatic: 150_000, manual: 180_000 } as const;

export function reviewPreparationStatus(metadata: JsonRecord): ReviewPreparation | null {
  const value = metadata.production_preparation as ReviewPreparation | undefined;
  if (!value?.attemptId || !["running", "prepared", "failed"].includes(value.status)) return null;
  if (value.status === "running" && (!Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= Date.now())) return {
    ...value, status: "interrupted", message: "Die Vorbereitung wurde nicht bestätigt. Bitte Stand laden und bei Bedarf bewusst neu vorbereiten.",
  };
  return value;
}

function automaticReviewCandidate(row: SupplierSaleRow, ownsPreparation = false) {
  return row.assignment_status === "ready_to_assign" && row.payment_decision_status === "paid_confirmed"
    && row.shopify_payment_status === "paid" && row.recommended_supplier === "quentin" && !row.assigned_supplier
    && Boolean(row.offer_id) && !row.metadata.production_review && !row.metadata.production_review_draft
    && !row.metadata.production_handoff && !row.metadata.manual_trello_handoff
    && (ownsPreparation || !row.metadata.production_preparation)
    && postOrderReviewFromRow(row).status !== "change_requested"
    && !hasExternalSupplierAssignmentSignal(row) && !hasCompletedShopifyFulfillmentSignal(row);
}

async function claimReviewPreparation(saleId: string, automatic: boolean): Promise<ReviewPreparation> {
  const signal = AbortSignal.timeout(25_000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await fetchSaleRowById(saleId, signal);
    if (!row || row.metadata.manual_trello_handoff || ["completed", "canceled", "in_production"].includes(row.assignment_status)
      || (row.assigned_supplier && row.assigned_supplier !== "quentin") || jsonRecord(row.metadata.production_handoff).releaseAttempted
      || ["pending", "synced"].includes(String(jsonRecord(row.metadata.production_handoff).status))) {
      throw new ProductionReviewError("prepare_locked", "Die Vergabe ist gesperrt oder bereits übergeben. Bitte Stand laden.", "status");
    }
    if (reviewPreparationStatus(row.metadata)?.status === "running") throw new ProductionReviewError("prepare_running", "Dieser Auftrag wird bereits vorbereitet. Bitte später Stand laden.", "load");
    // A natural run never regenerates an existing review or retries an uncertain attempt.
    if (automatic && !automaticReviewCandidate(row)) throw new ProductionReviewError("prepare_ineligible", "Der Auftrag ist nicht mehr für die automatische Vorbereitung geeignet.", "load");
    const now = Date.now();
    const preparation: ReviewPreparation = { attemptId: randomUUID(), status: "running", mode: automatic ? "automatic" : "manual",
      startedAt: new Date(now).toISOString(), expiresAt: new Date(now + REVIEW_PREPARATION_MAX_MS[automatic ? "automatic" : "manual"]).toISOString(), message: null };
    const saved = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
      method: "PATCH", signal, headers: { Prefer: "return=representation" },
      body: JSON.stringify({ metadata: { ...row.metadata, production_preparation: preparation } }),
    }, { id: `eq.${saleId}`, updated_at: `eq.${row.updated_at}`, select: "id" });
    if (saved[0]) return preparation;
  }
  throw new ProductionReviewError("prepare_busy", "Der Auftrag wird gerade geändert. Bitte später Stand laden.", "load");
}

async function finishFailedReviewPreparation(saleId: string, preparation: ReviewPreparation, message: string) {
  const signal = AbortSignal.timeout(10_000);
  for (let attempt = 0; attempt < 3; attempt++) {
    const row = await fetchSaleRowById(saleId, signal);
    if (!row || jsonRecord(row.metadata.production_preparation).attemptId !== preparation.attemptId) return;
    const saved = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
      method: "PATCH", signal, headers: { Prefer: "return=representation" },
      body: JSON.stringify({ metadata: { ...row.metadata, production_preparation: { ...preparation, status: "failed", message } } }),
    }, { id: `eq.${saleId}`, updated_at: `eq.${row.updated_at}`, select: "id" });
    if (saved[0]) return;
  }
  // An unconfirmed write stays running/interrupted and is never automatically retried.
}

/** One server-selected paid Offers/Quentin candidate; no caller-selected sale or approval. */
export async function prepareNextSupplierSaleProductionReview() {
  let cursor: string | null = null;
  const signal = AbortSignal.timeout(25_000);
  while (true) {
    const rows: SupplierSaleRow[] = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", { signal }, {
      select: "*", assignment_status: "eq.ready_to_assign", payment_decision_status: "eq.paid_confirmed",
      shopify_payment_status: "eq.paid", recommended_supplier: "eq.quentin", offer_id: "not.is.null",
      order: "id.asc", limit: 20, ...(cursor ? { id: `gt.${cursor}` } : {}),
    });
    if (!rows.length) return { status: "idle" as const, prepared: 0, failed: 0 };
    for (const row of rows) {
      if (!row.id || (cursor && row.id <= cursor)) throw new QuoteValidationError("Vorbereitungskandidaten konnten nicht eindeutig gelesen werden.", [], 409);
      cursor = row.id;
      if (!automaticReviewCandidate(row)) continue;
      try {
        await prepareSupplierSaleProductionReview(row.id, { automatic: true });
        return { status: "prepared" as const, saleId: row.id, prepared: 1, failed: 0 };
      } catch (error) {
        const busy = error instanceof ProductionReviewError && ["prepare_running", "prepare_busy", "prepare_ineligible"].includes(error.code);
        return { status: busy ? "skipped" as const : "failed" as const, saleId: row.id, prepared: 0, failed: busy ? 0 : 1,
          message: error instanceof QuoteValidationError ? error.message : "Vorbereitung nicht abgeschlossen. Den gespeicherten Stand in Sales-Vergabe prüfen." };
      }
    }
  }
}

export async function prepareSupplierSaleProductionReview(saleId: string, options?: { automatic?: boolean }) {
  const row = await fetchSaleRowById(saleId, AbortSignal.timeout(25_000));
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", [], 404);
  const previous = jsonRecord(row.metadata.production_handoff);
  if (row.metadata.manual_trello_handoff || previous.status === "pending" || previous.status === "synced" || previous.releaseAttempted || ["completed", "canceled", "in_production"].includes(row.assignment_status)
    || (row.assigned_supplier && row.assigned_supplier !== "quentin")) {
    throw new QuoteValidationError("Diese Vergabe ist gesperrt oder bereits in Produktion.", [], 409);
  }
  if (!row.offer_id) throw new QuoteValidationError("Für diese Shopify-Bestellung liegt kein angenommenes Offers-Angebot vor. Bitte den bestehenden manuellen Vergabeweg verwenden.", [], 422);
  const preparation = await claimReviewPreparation(row.id, Boolean(options?.automatic));
  const deadline = Date.parse(preparation.expiresAt);
  const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
  const assertTime = () => { if (Date.now() >= deadline || signal.aborted) throw new ProductionReviewError("prepare_timeout", "Die Vorbereitung hat zu lange gedauert. Der bisherige Entwurf bleibt erhalten. Bitte bewusst neu vorbereiten.", "prepare"); };
  const fetcher: typeof fetch = (input, init) => {
    assertTime();
    return fetch(input, { ...init, signal: AbortSignal.any([signal, ...(init?.signal ? [init.signal] : [])]) });
  };
  try {
  const currentItemRows = await fetchItemsForSale(row.id, signal);
  const itemRows = preparationItems(row.offer_snapshot, currentItemRows);
  const items = itemRows.map(mapItem);
  const productRows = itemRows.filter(i => Boolean(jsonRecord(i.raw_line_item).purchasedImageId));
  const missingProductImage = itemRows.some(i => !jsonRecord(i.raw_line_item).purchasedImageId && !/^(zusatzoptionen|zubehör|accessories|versand|lieferung|delivery|shipping)$/i.test(i.product_type || ""));
  if (missingProductImage || !productRows.length || productRows.length > 12) throw new QuoteValidationError("Die gespeicherte Angebotsannahme enthält keine vollständige Zuordnung der gekauften Designs.", [], 422);
  // Products are selected from the accepted item snapshot, never from a keyword in the whole offer.
  const products: ReviewProduct[] = [];
  const productImages: string[] = [];
  for (const productRow of productRows) {
    const raw = jsonRecord(productRow.raw_line_item);
    const item = items.find(i => i.id === productRow.id)!;
    const imageUrl = safeApprovedDesignUrl(raw.purchasedImageUrl || raw.imageUrl);
    if (!imageUrl || item.quantity <= 0) throw new QuoteValidationError("Gekauftes Bild oder Menge fehlt.", [], 422);
    const purchasedImage = await readPurchasedProductionImage(imageUrl, fetcher);
    productImages.push(`data:${purchasedImage.contentType};base64,${Buffer.from(purchasedImage.bytes).toString("base64")}`);
    products.push({
      id: item.id, title: /lightbox|leuchtbox|leuchtkasten/i.test(item.productType || item.title) ? "Lightbox" : /3d/i.test(item.productType || item.title) ? "3D Sign" : "LED Neon Sign",
      quantity: item.quantity, orderTitle: item.title,
      fields: item.selectionDetails.map(detail => {
        const [label, ...rest] = detail.replace(/[\u2757\uFE0F]/g, "").split(":");
        return { label: label.trim(), value: rest.join(":").trim() };
      }).filter(f => f.value && !/^(Product Type|Section|SKU)$/i.test(f.label)),
      imageUrl, imageId: String(raw.purchasedImageId), imageTitle: String(raw.purchasedImageTitle || "Gekauftes Design"),
      imageHash: purchasedImage.hash,
    });
  }
  assertTime();
  const card = await productionReviewCard(row, signal);
  if (Object.values(PRODUCTION_LISTS).some(list => list.id === card.idList)) throw new QuoteValidationError("Die Karte liegt bereits in einer Produktionsliste. Den bestehenden Produktionsstand manuell prüfen.", [], 409);
  const mails = await readSupplierSaleMail({ email: row.customer_email || "", requestId: row.request_id }, { fetch: fetcher });
  const storage = await checkSupplierFileStorage(fetcher);
  const deliveryRows = itemRows.filter(i => /^(versand|lieferung|delivery|shipping)$/i.test(i.product_type || String(i.raw_line_item.section || "")));
  const priority = productionPriorityFromDeliveryTitles(deliveryRows.map(i => i.title));
  const accessories = items.filter(i => !products.some(p => p.id === i.id) && !deliveryRows.some(d => d.id === i.id)).map(i => {
    const known = supplierAccessoryLine(i)?.line.replace(/[\u2757\uFE0F]/g, "").trim();
    const label = /klebe|adhesive/i.test(i.title) ? "Adhesive mounting set"
      : /dimmer/i.test(i.title) ? "Dimmer with Bluetooth and remote control"
      : /kabel|cable/i.test(i.title) ? i.title.replace(/zusätzliche?/gi, "Additional").replace(/meter/gi, "m").replace(/kabellänge/gi, "cable length")
      : known?.replace(/^\d+x\s*/, "") || i.title;
    return `${i.quantity}x ${label}`;
  });
  const sources: ReviewSource[] = [
    ...itemRows.map(i => ({
      id: `order:${i.id}`, kind: "order" as const, label: i.title,
      text: [i.title, `Quantity: ${i.quantity}`, String(i.raw_line_item.description || ""), ...items.find(item => item.id === i.id)!.selectionDetails].join("\n"),
      at: row.created_at, href: null,
    })),
    { id: "card", kind: "card", label: "Aktuelle Quentin-Karte", text: `${card.name}\n${card.desc}`, at: null, href: `https://trello.com/c/${card.id}` },
    ...mails.map(m => ({ id: `mail:${m.id}`, kind: "mail" as const, label: `${m.direction === "inbound" ? "Eingang" : "Ausgang"}: ${m.subject}${m.hasAttachments ? " (mit Anhängen; deren Inhalte wurden nicht gelesen)" : ""}`, text: m.body, at: m.at, href: m.href, threadId: m.threadId })),
  ];
  const analysis = await analyzeProductionReview({ products, sources, orderReference: row.shopify_order_name || row.offer_number || row.sale_key, offerReference: row.offer_number, requestId: row.request_id }, fetcher);
  const documents = await prepareSupplierSaleDocuments({ card, mails, analysis, products, productImages, accessories, address: jsonRecord(row.offer_snapshot.deliveryAddress) }, fetcher);
  assertTime();
  for (const source of sources.filter(s => documents.some(d => d.origin === "mail" && d.status === "read" && d.mailId && `mail:${d.mailId}` === s.id))) {
    source.label = source.label.replace("mit Anhängen; deren Inhalte wurden nicht gelesen", "mit Anhängen; gelesene PDFs siehe Dokumentprüfung");
  }
  const deliveryCheck = analysis.changes.find(c => c.id === "check-delivery-note");
  if (deliveryCheck && documents.some(d => d.origin === "mail" && d.role === "delivery_note" && d.status === "read")) {
    deliveryCheck.reason = "Kunden-Lieferschein: ausgewerteten Anhang, Empfänger und Lieferadresse unten prüfen. Beilage zum Versand separat bereitstellen.";
  }
  const vectorFiles = card.attachments.filter(a => /\.(eps|ai|dxf|svg)$/i.test(a.name || a.fileName || ""));
  const soleVector = vectorFiles.length === 1 && !/\b(old|alt|draft|entwurf)\b/i.test(vectorFiles[0].name || "") ? vectorFiles[0].id : null;
  const knownApproved = arrayRecords(row.metadata.approved_design_attachments).filter(a => a.card_id === card.id);
  const orderHash = productionOrderHash(row, currentItemRows);
  const mailHash = productionHash(mails);
  const cardHash = productionCardHash(card);
  const review: ProductionReview = {
    version: 1, id: randomUUID(), saleId: row.id, preparedAt: new Date().toISOString(),
    sourceHash: productionHash([orderHash, mailHash, cardHash]), orderHash, mailHash, cardHash,
    orderName: row.shopify_order_name || row.offer_number || row.sale_key, customerName: row.customer_name || row.customer_company || "Customer",
    requestId: row.request_id, cardId: card.id, cardUrl: `https://trello.com/c/${card.id}`,
    originalTitle: card.name, originalDescription: card.desc, originalListId: card.idList,
    originalCoverId: card.idAttachmentCover || null, originalPos: card.pos,
    products, accessories, sources, analysis, documents, priority, mailCount: mails.length,
    blockers: [
      ...(!mails.length || analysis.threads.every(t => t.relevance === "unrelated") ? ["Keine auftragsbezogene Korrespondenz gefunden. Mailzuordnung prüfen."] : []),
      ...(!deliveryRows.length ? ["Die bestellte Lieferleistung ist nicht eindeutig im Annahme-Snapshot enthalten."] : []),
      ...(products.some(p => !p.fields.length) ? ["Mindestens einem Produkt fehlen Produktionsmerkmale."] : []),
    ],
    attachments: card.attachments.map(a => ({
      id: a.id, name: a.name || a.fileName || "Datei", url: a.url || "", mimeType: a.mimeType || "",
      previewUrl: a.previews?.find(p => p.width && p.width >= 200)?.url || null,
      removable: Boolean(a.isUpload) && (!a.bytes || a.bytes <= Math.min(storage.file_size_limit || Infinity, 25 * 1024 * 1024)),
      decision: !a.isUpload || a.id === soleVector || (a.bytes || 0) > Math.min(storage.file_size_limit || Infinity, 25 * 1024 * 1024) || knownApproved.some(k => k.attachment_id === a.id && products.some(p => p.id === k.item_id && createHash("sha256").update(p.imageUrl).digest("hex") === k.source_hash)) ? "keep" : "undecided",
      reason: !a.isUpload ? "Verknüpfte Datei: keine gesicherte Entfernung möglich; behalten."
        : a.bytes && a.bytes > Math.min(storage.file_size_limit || Infinity, 25 * 1024 * 1024) ? "Zu groß für die bestehende Sicherung; behalten."
        : a.id === soleVector ? "Einzige Vektordatei: zum Behalten vorausgewählt. Inhalt zusammen mit der Vorschau prüfen."
        : "Variante oder Referenz prüfen: behalten oder gesichert entfernen.",
    })),
  };
  let stored = false;
  for (let attempt = 0; attempt < 3; attempt++) {
    assertTime();
    const latest = await fetchSaleRowById(row.id, signal);
    if (jsonRecord(latest?.metadata.production_preparation).attemptId !== preparation.attemptId) throw new ProductionReviewError("prepare_replaced", "Eine andere Vorbereitung hat übernommen. Bitte Stand laden.", "load");
    if (options?.automatic && (!latest || !automaticReviewCandidate(latest, true))) throw new ProductionReviewError("prepare_changed", "Der Auftrag wurde während der Vorbereitung geändert. Bitte manuell prüfen.", "load");
    const handoff = jsonRecord(latest?.metadata.production_handoff);
    if (!latest || latest.metadata.manual_trello_handoff || ["completed", "canceled", "in_production"].includes(latest.assignment_status)
      || handoff.status === "pending" || handoff.status === "synced" || handoff.releaseAttempted
      || productionOrderHash(latest, await fetchItemsForSale(row.id, signal)) !== orderHash) throw new ProductionReviewError("sources_changed", "Die Bestellung wurde während der Vorbereitung geändert. Bitte erneut prüfen.", "prepare");
    const oldReview = latest.metadata.production_review as ProductionReview | undefined;
    if (oldReview?.id !== (row.metadata.production_review as ProductionReview | undefined)?.id) throw new ProductionReviewError("review_changed", "Eine andere Ansicht hat bereits einen neuen Prüfentwurf erstellt. Bitte den aktuellen Stand laden.", "load");
    const oldDraft = latest.metadata.production_review_draft as ReviewDraft | undefined;
    const draft = oldReview && oldDraft?.approval.reviewId === oldReview.id ? {
      ...migrateReviewDraft(oldReview, review, oldDraft), version: 1, revision: oldDraft.revision + 1,
      savedAt: new Date().toISOString(), savedBy: oldDraft.savedBy,
    } : null;
    assertTime();
    const saved = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
      method: "PATCH", signal, headers: { Prefer: "return=representation" },
      body: JSON.stringify({ metadata: { ...latest.metadata, production_review: review, production_review_draft: draft, production_preparation: { ...preparation, status: "prepared", message: null } } }),
    }, { id: `eq.${row.id}`, updated_at: `eq.${latest.updated_at}`, select: "id" });
    if (saved[0]) { stored = true; break; }
  }
  if (!stored) throw new ProductionReviewError("draft_busy", "Der Auftrag wird gleichzeitig aktualisiert. Der bisherige Entwurf bleibt erhalten. Bitte die Vorbereitung erneut versuchen.", "prepare");
  return review;
  } catch (error) {
    const message = error instanceof QuoteValidationError ? error.message.slice(0, 500) : "Quellen oder KI-Auswertung konnten nicht vollständig geprüft werden. Bitte den Auftrag öffnen und bewusst neu vorbereiten.";
    await finishFailedReviewPreparation(row.id, preparation, message).catch(() => undefined);
    throw error;
  }
}

export async function readSupplierSaleProductionReview(saleId: string) {
  const row = await fetchSaleRowById(saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", [], 404);
  const handoff = row.metadata.production_handoff as ProductionHandoff | undefined;
  const attempt = handoff ? (await supabaseRequest<Array<{ metadata: JsonRecord }>>("supplier_assignment_attempts", undefined, {
    select: "metadata", attempt_key: `eq.${handoff.attemptKey}`, sale_id: `eq.${row.id}`, limit: 1,
  }))[0] : null;
  return { preparation: reviewPreparationStatus(row.metadata), review: row.metadata.production_review || null, handoff: handoff || null, draft: row.metadata.production_review_draft || null,
    approval: handoff?.reviewId === (row.metadata.production_review as ProductionReview | undefined)?.id ? attempt?.metadata.approval || null : null };
}
export async function downloadSupplierSaleFileBackup(saleId: string, attachmentId: string) {
  const row = await fetchSaleRowById(saleId);
  const backups = (jsonRecord(row?.metadata.production_handoff).backups || []) as SupplierFileBackup[];
  const backup = backups.find(b => b.attachmentId === attachmentId);
  if (!backup) throw new QuoteValidationError("Dateisicherung wurde nicht gefunden.", [], 404);
  return { backup, bytes: await readSupplierFileBackup(backup) };
}

async function assignReviewedSupplierSale(input: SupplierSaleAssignInput, decision: SupplierSalePaymentDecision, deliveryDate: string, actor?: SupplierSaleActor | null) {
  let row = await fetchSaleRowById(input.saleId);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", [], 404);
  if (["completed", "canceled"].includes(row.assignment_status)) throw new QuoteValidationError("Diese Sale ist abgeschlossen oder storniert.", [], 409);
  if (row.metadata.manual_trello_handoff) throw new QuoteValidationError("Die manuelle Trello-Vergabe wurde bereits übernommen.", [], 409);
  const review = row.metadata.production_review as ProductionReview | undefined;
  const approval = input.productionApproval!;
  if (!review) throw new QuoteValidationError("Bitte zuerst Vergabe prüfen.", [], 409);
  const problems = reviewApprovalProblems(review, approval, input.assignmentNote || "");
  if (problems.length) throw new ProductionReviewError(problems[0].code, "Die Vorbereitung benötigt noch eine Entscheidung.", problems[0].action, problems, 422);
  const checkDraft = (current: SupplierSaleRow) => {
    const draft = current.metadata.production_review_draft as ReviewDraft | undefined;
    if (draft && (draft.revision !== input.productionDraftRevision
      || productionHash(reviewApprovalContent(draft.approval)) !== productionHash(reviewApprovalContent(approval))
      || draft.assignmentNote !== (input.assignmentNote || "") || draft.requestedDeliveryDate !== deliveryDate)) {
      throw new ProductionReviewError("draft_conflict", "Die Freigabe passt nicht zum zuletzt gespeicherten Entwurf. Bitte den aktuellen Stand laden.", "load");
    }
    if (draft?.manualTextNeedsReview) throw new ProductionReviewError("manual_text_review", "Bitte den manuell bearbeiteten Kartentext mit den geänderten Angaben abgleichen und bestätigen.", "edit");
  };
  checkDraft(row);
  const approvalHash = productionHash(reviewApprovalContent(approval));
  const legacyApprovalHash = productionHash(approval);
  const prior = row.metadata.production_handoff as ProductionHandoff | undefined;
  if (prior?.status === "synced") {
    if ([approvalHash, legacyApprovalHash].includes(prior.approvalHash)) return getSupplierSale(row.id);
    const completed = (await supabaseRequest<Array<{ sale_id: string; metadata: { approval?: ReviewApproval } }>>("supplier_assignment_attempts", undefined,
      { select: "sale_id,metadata", attempt_key: `eq.${prior.attemptKey}`, limit: 1 }))[0];
    if (completed?.sale_id === row.id && completed.metadata.approval
      && productionHash(reviewApprovalContent(completed.metadata.approval)) === approvalHash) return getSupplierSale(row.id);
    throw new QuoteValidationError("Diese Vergabe wurde bereits freigegeben.", [], 409);
  }
  if (prior?.status === "pending") throw new ProductionReviewError("handoff_pending", "Eine Freigabe läuft bereits oder benötigt nach einem Abbruch eine Prüfung. Bitte Stand laden; nicht erneut auslösen.", "status");
  const checkSources = async () => {
    const current = await fetchSaleRowById(input.saleId);
    if (!current || ["completed", "canceled"].includes(current.assignment_status) || postOrderReviewFromRow(current).status === "change_requested"
      || (current.payment_decision_status === "wait_for_payment" && row!.payment_decision_status !== "wait_for_payment")
      || productionOrderHash(current, await fetchItemsForSale(input.saleId)) !== review.orderHash) throw new ProductionReviewError("sources_changed", "Die Bestellung hat sich geändert. Bitte neu vorbereiten.", "prepare");
    const mails = await readSupplierSaleMail({ email: current.customer_email || "", requestId: current.request_id });
    if (productionHash(mails) !== review.mailHash) throw new ProductionReviewError("mail_changed", "Neue oder geänderte E-Mail gefunden. Bitte neu vorbereiten und prüfen.", "prepare");
    for (const mailId of new Set((review.documents || []).filter(d => d.origin === "mail" && d.status === "read").map(d => d.mailId))) {
      const mail = mails.find(m => m.id === mailId);
      if (!mail) throw new ProductionReviewError("document_changed", "Die Dokumentquelle fehlt. Bitte neu vorbereiten.", "prepare");
      const currentPdfs = await readSupplierSaleMailPdfs(mail);
      const previousPdfs = review.documents!.filter(d => d.origin === "mail" && d.mailId === mailId);
      if (!mailDocumentSourcesMatch(previousPdfs, currentPdfs)) {
        throw new ProductionReviewError("document_changed", "Die Mailanhänge haben sich geändert oder sind nicht mehr lesbar. Bitte neu vorbereiten.", "prepare");
      }
    }
  };
  await checkSources();
  if (!prior || prior.reviewId !== review.id) {
    const currentCard = await readProductionTrelloCard(review.cardId);
    if (productionCardHash(currentCard) !== review.cardHash) throw new ProductionReviewError("card_changed", "Die Karte hat sich geändert. Bitte neu vorbereiten.", "prepare");
  }
  const attemptKey = prior?.attemptKey || `supplier-sale:${row.id}:assign:quentin:${deliveryDate}`;
  const previousAttempt = prior ? (await supabaseRequest<Array<{ sale_id: string; requested_delivery_date: string; status: string; metadata: JsonRecord }>>("supplier_assignment_attempts", undefined, {
    select: "sale_id,requested_delivery_date,status,metadata", attempt_key: `eq.${attemptKey}`, limit: 1,
  }))[0] : null;
  if (prior && (!previousAttempt || previousAttempt.sale_id !== row.id || previousAttempt.status !== "partial" || previousAttempt.requested_delivery_date !== deliveryDate)) {
    throw new QuoteValidationError("Der bestehende Vergabeversuch muss mit seinem bestätigten Lieferdatum fortgesetzt werden.", [], 409);
  }
  if (prior?.reviewId === review.id && ![approvalHash, legacyApprovalHash].includes(prior.approvalHash)
    && (!previousAttempt?.metadata.approval || productionHash(reviewApprovalContent(previousAttempt.metadata.approval as ReviewApproval)) !== approvalHash)) {
    throw new ProductionReviewError("handoff_changed", "Für geänderte Entscheidungen bitte zuerst neu vorbereiten.", "prepare");
  }
  const previousProducts = (previousAttempt?.metadata.production_review as ProductionReview | undefined)?.products || [];
  const state: ProductionHandoff = {
    reviewId: review.id, attemptKey, approvalHash, status: "pending", error: null,
    uploads: Object.fromEntries(Object.entries(prior?.uploads || {}).filter(([id]) => review.products.some(p => p.id === id && previousProducts.some(old => old.id === id && old.imageHash === p.imageHash)))),
    backups: prior?.backups || [],
    releaseAttempted: prior?.releaseAttempted || false, verifiedAt: null,
  };
  const operatorName = nullableText(input.operatorName || actor?.operatorName, 120);
  // Refresh after slow read-only checks. Harmless metadata writes do not invalidate the source review.
  // Each retry still compares content, draft revision and the handoff before an atomic claim.
  let claimed: SupplierSaleRow | undefined;
  const priorHash = productionHash(prior || null);
  for (let attempt = 0; attempt < 3; attempt++) {
    const current = await fetchSaleRowById(input.saleId);
    if (!current || current.metadata.manual_trello_handoff || ["completed", "canceled", "in_production"].includes(current.assignment_status)
      || productionOrderHash(current, await fetchItemsForSale(input.saleId)) !== review.orderHash
      || (current.payment_decision_status === "wait_for_payment" && row.payment_decision_status !== "wait_for_payment")) {
      throw new ProductionReviewError("sources_changed", "Die Bestellung hat sich geändert. Bitte neu vorbereiten.", "prepare");
    }
    if ((current.metadata.production_review as ProductionReview | undefined)?.id !== review.id) throw new ProductionReviewError("review_changed", "Der Prüfentwurf wurde inzwischen erneuert. Bitte den aktuellen Stand laden.", "load");
    if (productionHash(current.metadata.production_handoff || null) !== priorHash) throw new ProductionReviewError("handoff_pending", "Eine andere Ansicht hat die Übergabe aktualisiert. Bitte zuerst Stand laden.", "status");
    checkDraft(current);
    const claimRows = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ metadata: { ...current.metadata, production_handoff: state } }),
    }, { id: `eq.${current.id}`, updated_at: `eq.${current.updated_at}`, select: "*" });
    if (claimRows[0]) { claimed = claimRows[0]; break; }
  }
  if (!claimed) throw new ProductionReviewError("concurrent_update", "Eine andere Prüfung oder Aktualisierung hat den Auftrag geändert. Dein Entwurf bleibt gespeichert. Bitte Stand laden.", "load");
  row = claimed;
  const tag = supplierTagValue("quentin");
  let ownsAttempt = Boolean(previousAttempt);
  const save = async (next: ProductionHandoff) => {
    await supabaseRequest("supplier_assignment_attempts", {
      method: "PATCH", headers: { Prefer: "return=minimal" },
      body: JSON.stringify({
        status: next.status, error: next.error, trello_card_id: review.cardId, trello_card_url: review.cardUrl,
        completed_at: next.status === "pending" ? null : new Date().toISOString(),
        metadata: { ...jsonRecord(previousAttempt?.metadata), production_review: review, approval, handoff: next, original_snapshot: previousAttempt?.metadata.original_snapshot || review },
      }),
    }, { attempt_key: `eq.${attemptKey}` });
    await patchProductionMetadata(input.saleId, { production_handoff: next, ...(next.status === "synced" ? { production_confirmed_at: next.verifiedAt, production_confirmed_by: operatorName } : {}) }, {
      assignment_status: next.status === "synced" ? "in_production" : "assigned",
      assigned_supplier: "quentin", assigned_by: operatorName, assigned_at: row!.assigned_at || new Date().toISOString(),
      supplier_due_date: deliveryDate, payment_decision_status: decision, assignment_note: input.assignmentNote || null,
      supplier_trello_card_id: review.cardId, supplier_trello_card_url: review.cardUrl,
      trello_projection_status: next.status === "synced" ? "synced" : next.status === "partial" ? "failed" : "pending",
      trello_projection_error: next.error,
    });
  };
  try {
    if (!prior) {
      const reserved = await reserveSupplierAssignmentAttempt({
        saleId: row.id, attemptKey, supplier: "quentin", operatorName, requestedDeliveryDate: deliveryDate,
        assignmentNote: input.assignmentNote || null, paymentDecisionStatus: decision, tagValue: tag,
        assigneeLabel: input.assigneeLabel || null, specialSupplierName: null, shopifySupplierTagConfirmed: false,
        metadata: { production_review: review, approval, handoff: state, original_snapshot: review },
      });
      if (!reserved) throw new Error("Für diesen Liefertermin besteht bereits ein Vergabeversuch. Bitte den vorhandenen Vorgang prüfen.");
      ownsAttempt = true;
    }
    await save(state);
    await executeProductionHandoff(review, approval, state, {
      readCard: () => readProductionTrelloCard(review.cardId),
      upload: async (url, name) => {
        const file = await readPurchasedProductionImage(url);
        if (!review.products.some(p => p.imageUrl === url && p.imageHash === file.hash)) throw new Error("Das gekaufte Bild wurde nach der Vorschau geändert.");
        return addTrelloCardAttachment({ cardId: review.cardId, name, setCover: false, file: { ...file, fileName: `${name}.${file.contentType === "image/jpeg" ? "jpg" : file.contentType.split("/")[1] || "png"}` } });
      },
      readFile: attachment => downloadProductionAttachment(review.cardId, attachment),
      backup: async attachment => {
        const file = await downloadProductionAttachment(review.cardId, attachment);
        return backupSupplierFile({ saleId: input.saleId, cardId: review.cardId, attachmentId: attachment.id, name: attachment.name || "Datei", ...file });
      },
      verifyBackup: backup => readSupplierFileBackup(backup),
      update: patch => updateTrelloCard(review.cardId, patch),
      remove: attachmentId => deleteTrelloCardAttachment({ cardId: review.cardId, attachmentId }),
      checkSources,
      isTop: async (listId, cardId) => {
        const cards = await readProductionListCards(listId);
        return cards.some(c => c.id === cardId) && cards.every(c => c.id === cardId || c.pos > (cards.find(c => c.id === cardId)?.pos ?? Infinity));
      },
      verifyShopify: async () => {
        const current = await fetchSaleRowById(input.saleId);
        const config = shopifyConfig();
        const gid = current && shopifyOrderGid(current);
        if (!current || !config || !gid || !tag) throw new Error("Eine eindeutige Shopify-Bestellung und Supplier-Kennzeichnung fehlen.");
        let live = await fetchShopifyOrderByGid(config, gid);
        if (!live.order || live.order.cancelledAt || ["REFUNDED", "VOIDED"].includes(String(live.order.displayFinancialStatus))) throw new Error("Shopify-Bestellung ist nicht für die Produktion bestätigt.");
        if (decision === "paid_confirmed" && live.order.displayFinancialStatus !== "PAID") throw new Error("Shopify bestätigt die Zahlung nicht mehr.");
        if (!(Array.isArray(live.order.tags) && live.order.tags.includes(tag))) {
          const synced = await syncShopifySupplierTag(current, tag);
          if (synced.status !== "synced") throw new Error(synced.error || "Shopify-Supplier-Kennzeichnung fehlt.");
          live = await fetchShopifyOrderByGid(config, gid);
        }
        if (!live.order || !(Array.isArray(live.order.tags) && live.order.tags.includes(tag))) throw new Error("Shopify-Supplier-Kennzeichnung konnte nicht zurückgelesen werden.");
        await patchSaleRow(input.saleId, { shopify_tag_sync_status: "synced", shopify_tag_value: tag, shopify_tag_error: null, shopify_tag_synced_at: new Date().toISOString() });
        if (supplierAssignmentTasksEnabled()) await ensureSupplierAssignmentTask(input.saleId, actor, input.assigneeLabel);
        else await patchSaleRow(input.saleId, { task_sync_status: "skipped", task_sync_error: null });
      },
      save,
    });
    await insertEvent({
      saleId: input.saleId, eventType: "assignment_confirmed", actor, idempotencyKey: attemptKey,
      payload: { review_id: review.id, approval_hash: approvalHash, production_verified_at: state.verifiedAt },
    });
  } catch (error) {
    if (!ownsAttempt) {
      await patchProductionMetadata(input.saleId, { production_handoff: prior || null });
      throw new QuoteValidationError("Der vorhandene Vergabeversuch wurde nicht verändert.", [error instanceof Error ? error.message : "Reservierung fehlgeschlagen."], 409);
    }
    if (state.status !== "partial") {
      state.status = "partial"; state.error = error instanceof Error ? error.message : "Vergabe unvollständig.";
      await save(state);
    }
    if (error instanceof ProductionReviewError) throw error;
    throw new ProductionReviewError("handoff_partial", "Produktionsübergabe ist noch nicht vollständig. " + (state.error || "Bitte Stand laden."), "status");
  }
  return getSupplierSale(input.saleId);
}

export async function assignSupplierSale(input: SupplierSaleAssignInput, actor?: SupplierSaleActor | null) {
  const supplier = assertSupplier(input.supplier);
  const requestedDeliveryDate = normalizeDateOnly(input.requestedDeliveryDate);
  if (!requestedDeliveryDate) {
    throw new QuoteValidationError("Lieferdatum fehlt.", ["Bitte bestaetigen, wann geliefert werden soll."], 422);
  }
  const sale = await getSupplierSale(input.saleId);
  if (sale.postOrderReview.status === "change_requested") {
    throw new QuoteValidationError("Kunden-Aenderung muss geprueft werden.", [
      "Der Kunde hat nach der Bestellung eine Abweichung gemeldet. Bitte vor der Vergabe pruefen und dokumentieren.",
    ], 422);
  }
  const decision = input.paymentDecisionStatus
    ? assertPaymentDecision(input.paymentDecisionStatus)
    : sale.paymentDecisionStatus;
  if (decision !== "paid_confirmed" && decision !== "manual_approved_unpaid") {
    throw new QuoteValidationError("Unbezahlte Vergabe braucht Freigabe.", [
      "Bei unbezahlten Sales bitte 'trotz offener Zahlung vergeben' bestaetigen oder auf Zahlung warten.",
    ], 422);
  }
  if (supplier === "special" && !nullableText(input.specialSupplierName, 120)) {
    throw new QuoteValidationError("Weiterer Supplier fehlt.", ["Bitte Namen des weiteren Suppliers eintragen."], 422);
  }
  if (supplier === "special" && input.shopifySupplierTagConfirmed !== true) {
    throw new QuoteValidationError("Shopify-Supplier-Tag ist nicht bestaetigt.", [
      "Bitte den Supplier als Tag in Shopify eintragen und die Bestaetigung aktivieren.",
    ], 422);
  }

  if (input.productionApproval && input.manualTrelloHandoff) throw new QuoteValidationError("Bitte genau einen Vergabeweg wählen.", [], 422);
  if (input.productionApproval) {
    if (supplier !== "quentin") throw new QuoteValidationError("Diese Vorbereitung gehört zu Quentin.", [], 422);
    if (isConfiguratorSale(sale)) throw new QuoteValidationError("Konfigurator-Aufträge bitte über den bestehenden manuellen Vergabeweg bestätigen. Das Platzhalterbild wird nicht übertragen.", [], 422);
    return assignReviewedSupplierSale(input, decision, requestedDeliveryDate, actor);
  }
  const reviewRow = await fetchSaleRowById(sale.id);
  if (reviewRow?.metadata.manual_trello_handoff) return getSupplierSale(sale.id);
  if (!input.manualTrelloHandoff && (reviewRow?.metadata?.production_review || reviewRow?.metadata?.production_handoff)) {
    throw new QuoteValidationError("Bitte die vorbereitete Produktionsvergabe prüfen und freigeben.", [], 409);
  }

  const now = new Date().toISOString();
  const tagValue = supplier === "special" ? null : supplierTagValue(supplier);
  const attemptKey = `supplier-sale:${sale.id}:assign:${supplier}:${requestedDeliveryDate}`;
  const operatorName = nullableText(input.operatorName || actor?.operatorName, 120);
  const assignmentNote = nullableText(input.assignmentNote, 1000);
  const specialSupplierName = supplier === "special" ? nullableText(input.specialSupplierName, 120) : null;
  const currentRow = await fetchSaleRowById(sale.id);
  if (!currentRow) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  if (currentRow.metadata.manual_trello_handoff) return getSupplierSale(sale.id);
  if (!input.manualTrelloHandoff && (currentRow.metadata.production_review || currentRow.metadata.production_handoff)) {
    throw new QuoteValidationError("Bitte die vorbereitete Produktionsvergabe prüfen und freigeben.", [], 409);
  }
  let manualCard: ProductionTrelloCard | null = null;
  if (input.manualTrelloHandoff) {
    if (supplier !== "quentin" || input.manualTrelloHandoff.confirmed !== true) {
      throw new QuoteValidationError("Bitte die bereits erfolgte manuelle Übergabe an Quentin bestätigen.", [], 422);
    }
    if (currentRow.assigned_supplier || ["assigned", "in_production", "completed", "canceled"].includes(currentRow.assignment_status)
      || currentRow.metadata.production_handoff) {
      throw new QuoteValidationError("Es besteht bereits eine Vergabe. Bitte den vorhandenen Vorgang prüfen.", [], 409);
    }
    if (["refunded", "voided"].includes(currentRow.shopify_payment_status)
      || (decision === "paid_confirmed" && currentRow.shopify_payment_status !== "paid")
      || postOrderReviewFromRow(currentRow).status === "change_requested") {
      throw new QuoteValidationError("Zahlung oder Kundenänderung ist noch nicht bestätigt. Bitte den aktuellen Stand prüfen.", [], 409);
    }
    const attempts = await supabaseRequest<Array<{ attempt_key: string }>>("supplier_assignment_attempts", undefined, {
      sale_id: `eq.${sale.id}`, select: "attempt_key", limit: 1,
    });
    if (attempts.length) throw new QuoteValidationError("Es besteht bereits ein Vergabeversuch. Bitte den vorhandenen Vorgang prüfen.", [], 409);
    const cardId = trelloCardIdFromValue(input.manualTrelloHandoff.card);
    if (!cardId) throw new QuoteValidationError("Bitte den Link der bereits vergebenen Quentin-Karte eintragen.", [], 422);
    manualCard = await readProductionTrelloCard(cardId);
    const configuratorItems = isConfiguratorSale(sale) ? await fetchItemsForSale(sale.id) : undefined;
    validateProductionCardIdentity(currentRow, manualCard, true, configuratorItems);
  }
  const manualConfirmation = manualCard ? {
    confirmed_at: now, confirmed_by: operatorName, card_id: manualCard.id,
    card_url: `https://trello.com/c/${manualCard.id}`, list_id: manualCard.idList,
    card_name: manualCard.name, card_hash: productionCardHash(manualCard),
  } : null;
  const trelloProjectionEnabled = supplierTrelloProjectionEnabled();
  const trelloListId = supplierTrelloListId(supplier);
  const reserved = await reserveSupplierAssignmentAttempt({
    saleId: sale.id,
    attemptKey,
    supplier,
    operatorName,
    requestedDeliveryDate,
    assignmentNote,
    paymentDecisionStatus: decision,
    tagValue,
    assigneeLabel: nullableText(input.assigneeLabel, 120),
    specialSupplierName: nullableText(input.specialSupplierName, 120),
    shopifySupplierTagConfirmed: supplier === "special" && input.shopifySupplierTagConfirmed === true,
    ...(manualConfirmation ? { metadata: { manual_trello_handoff: manualConfirmation } } : {}),
  });
  if (!reserved) {
    if (manualCard) throw new QuoteValidationError("Es besteht bereits ein Vergabeversuch. Bitte neu laden.", [], 409);
    return getSupplierSale(sale.id);
  }

  const basePatch: Partial<SupplierSaleRow> = {
    assigned_supplier: supplier,
    special_supplier_name: specialSupplierName,
    assignment_status: "assigned",
    assignment_note: assignmentNote,
    assigned_at: now,
    assigned_by: operatorName,
    supplier_due_date: requestedDeliveryDate,
    customer_due_date: sale.customerDueDate || requestedDeliveryDate,
    due_date_source: sale.dueDateSource || "operator_confirmed",
    payment_decision_status: decision,
    shopify_tag_value: tagValue,
    shopify_tag_sync_status: tagValue ? "pending" : "skipped",
    shopify_tag_error: supplier === "special" ? null : tagValue ? null : "Supplier-Tag ist nicht konfiguriert.",
    trello_projection_status: trelloProjectionEnabled && trelloListId ? "pending" : "skipped",
    trello_projection_error: trelloProjectionEnabled
      ? trelloListId ? null : "Supplier-Trello-Liste ist nicht konfiguriert."
      : "Supplier-Trello-Projektion ist deaktiviert; es wird keine Supplier-Karte erstellt.",
    task_sync_status: supplierAssignmentTasksEnabled() ? "pending" : "skipped",
    task_sync_error: null,
    metadata: {
      ...jsonRecord(currentRow.metadata),
      ...(manualConfirmation ? { manual_trello_handoff: manualConfirmation } : {}),
      ...(supplier === "special"
        ? {
            shopify_supplier_tag_confirmed_at: now,
            shopify_supplier_tag_confirmed_by: operatorName,
          }
        : {}),
    },
  };

  let row: SupplierSaleRow;
  try {
    // Use the same row claim as reviewed assignments, including different-date tabs.
    const claimed = await supabaseRequest<SupplierSaleRow[]>("supplier_sales", {
      method: "PATCH", headers: { Prefer: "return=representation" },
      body: JSON.stringify({ ...basePatch, ...(manualCard ? {
        supplier_trello_card_id: manualCard.id, supplier_trello_card_url: `https://trello.com/c/${manualCard.id}`,
        trello_projection_status: "synced", trello_projection_error: null,
      } : {}) }),
    }, { id: `eq.${sale.id}`, updated_at: `eq.${currentRow.updated_at}`, select: "*" });
    if (!claimed[0]) throw new QuoteValidationError("Eine andere Prüfung hat die Sale geändert. Bitte neu laden.", [], 409);
    row = claimed[0];
  } catch (error) {
    await supabaseRequest("supplier_assignment_attempts", {
      method: "DELETE",
      headers: { Prefer: "return=minimal" },
    }, {
      attempt_key: `eq.${attemptKey}`,
    }).catch(() => null);
    throw error;
  }

  await insertEvent({
    saleId: sale.id,
    eventType: "assignment_confirmed",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: attemptKey,
    payload: {
      supplier,
      requested_delivery_date: requestedDeliveryDate,
      payment_decision_status: decision,
      shopify_supplier_tag_confirmed: supplier === "special" && input.shopifySupplierTagConfirmed === true,
      ...(manualConfirmation ? { manual_trello_handoff: manualConfirmation } : {}),
    },
  });

  if (supplier !== "special") {
    try {
      const tagSync = await syncShopifySupplierTag(row, tagValue);
      row = await patchSaleRow(sale.id, {
        shopify_order_id: row.shopify_order_id || tagSync.orderGid || null,
        shopify_tag_sync_status: tagSync.status,
        shopify_tag_synced_at: tagSync.status === "synced" ? new Date().toISOString() : null,
        shopify_tag_error: tagSync.error,
      });
    } catch (error) {
      row = await patchSaleRow(sale.id, {
        shopify_tag_sync_status: "failed",
        shopify_tag_error: error instanceof Error ? error.message : "Shopify Tag-Sync fehlgeschlagen.",
      });
    }
  }

  if (!manualCard) try {
    const trello = await projectSupplierTrelloCard(row, sale.items, supplier, requestedDeliveryDate, input.assignmentNote);
    row = await patchSaleRow(sale.id, {
      trello_projection_status: trello.status,
      supplier_trello_card_id: trello.cardId,
      supplier_trello_card_url: trello.cardUrl,
      trello_projection_error: trello.error,
    });
    if (supplier === "quentin" && trello.status === "synced" && !isConfiguratorSale(sale)) {
      await uploadSupplierSaleApprovedDesign({ saleId: sale.id, operatorName }, actor);
      row = (await fetchSaleRowById(sale.id)) || row;
    }
  } catch (error) {
    row = await patchSaleRow(sale.id, {
      trello_projection_status: "failed",
      trello_projection_error: error instanceof Error ? error.message : "Trello-Projektion fehlgeschlagen.",
    });
  }

  if (supplierAssignmentTasksEnabled()) {
    try {
      await ensureSupplierAssignmentTask(sale.id, actor, input.assigneeLabel);
    } catch (error) {
      row = await patchSaleRow(sale.id, {
        task_sync_status: "failed",
        task_sync_error: error instanceof Error ? error.message : "Aufgabe konnte nicht erstellt werden.",
      });
    }
  } else {
    row = await patchSaleRow(sale.id, {
      active_task_id: null,
      task_sync_status: "skipped",
      task_sync_error: null,
    });
  }

  let fresh = await getSupplierSale(sale.id);
  if (manualCard && supplierSaleReadyForProduction(fresh)) {
    fresh = await markSupplierSaleInProduction({ saleId: sale.id, operatorName }, actor);
  }
  await supabaseRequest("supplier_assignment_attempts", {
    method: "PATCH",
    body: JSON.stringify({
      status: [fresh.shopifyTagSyncStatus, fresh.trelloProjectionStatus, fresh.taskSyncStatus].includes("failed") ? "partial" : "synced",
      trello_card_id: fresh.supplierTrelloCardId,
      trello_card_url: fresh.supplierTrelloCardUrl,
      task_id: fresh.activeTaskId,
      completed_at: new Date().toISOString(),
    }),
    headers: { Prefer: "return=minimal" },
  }, {
    attempt_key: `eq.${attemptKey}`,
  }).catch(() => null);
  return fresh;
}

export async function retrySupplierSaleTrelloProjection(
  input: SupplierSaleTrelloRetryInput,
  actor?: SupplierSaleActor | null,
) {
  const sale = await getSupplierSale(input.saleId);
  if (sale.productionReviewStatus) throw new QuoteValidationError("Bitte den bestehenden geprüften Vergabeversuch öffnen und fortsetzen.", [], 409);
  if (!sale.assignedSupplier || !["assigned", "in_production"].includes(sale.assignmentStatus)) {
    throw new QuoteValidationError("Sale ist noch nicht vergeben.", [
      "Die Trello-Karte kann erst nach einer gespeicherten Supplier-Vergabe aktualisiert werden.",
    ], 422);
  }
  const row = await fetchSaleRowById(sale.id);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  const deliveryDate = sale.supplierDueDate || sale.customerDueDate;
  if (!deliveryDate) {
    throw new QuoteValidationError("Lieferdatum fehlt.", ["Ohne Lieferdatum kann die Trello-Karte nicht aktualisiert werden."], 422);
  }

  await patchSaleRow(sale.id, { trello_projection_status: "pending", trello_projection_error: null });
  try {
    const trello = await projectSupplierTrelloCard(row, sale.items, sale.assignedSupplier, deliveryDate, sale.assignmentNote);
    await patchSaleRow(sale.id, {
      trello_projection_status: trello.status,
      supplier_trello_card_id: trello.cardId,
      supplier_trello_card_url: trello.cardUrl,
      trello_projection_error: trello.error,
    });
    if (sale.assignedSupplier === "quentin" && trello.status === "synced" && !isConfiguratorSale(sale)) {
      await uploadSupplierSaleApprovedDesign({ saleId: sale.id, operatorName: input.operatorName }, actor);
    }
  } catch (error) {
    await patchSaleRow(sale.id, {
      trello_projection_status: "failed",
      trello_projection_error: error instanceof Error ? error.message : "Trello-Projektion fehlgeschlagen.",
    });
  }

  const fresh = await getSupplierSale(sale.id);
  await insertEvent({
    saleId: sale.id,
    eventType: fresh.trelloProjectionStatus === "synced" ? "assignment_side_effect_synced" : "assignment_side_effect_failed",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: `supplier-sale:${sale.id}:trello-retry:${new Date().toISOString()}`,
    payload: {
      kind: "trello_projection_retry",
      status: fresh.trelloProjectionStatus,
      trello_card_id: fresh.supplierTrelloCardId,
    },
  });
  return fresh;
}

export async function markSupplierSaleInProduction(
  input: SupplierSaleProductionInput,
  actor?: SupplierSaleActor | null,
) {
  const sale = await getSupplierSale(input.saleId);
  if (sale.assignmentStatus === "in_production" && sale.productionConfirmedAt) return sale;
  if (!supplierSaleReadyForProduction(sale)) {
    const issues = [
      !sale.assignedSupplier ? "Supplier-Vergabe fehlt." : null,
      !supplierSaleShopifyConfirmed(sale) ? "Shopify-Supplier-Kennzeichnung ist nicht bestaetigt." : null,
      !supplierSaleTrelloConfirmed(sale) ? "Trello-Karte wurde noch nicht erfolgreich gefunden und aktualisiert." : null,
    ].filter((issue): issue is string => Boolean(issue));
    throw new QuoteValidationError("Produktion kann noch nicht bestaetigt werden.", issues, 422);
  }

  const row = await fetchSaleRowById(sale.id);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);
  const now = new Date().toISOString();
  const operatorName = nullableText(input.operatorName || actor?.operatorName, 120);
  await patchSaleRow(sale.id, {
    assignment_status: "in_production",
    metadata: {
      ...jsonRecord(row.metadata),
      production_confirmed_at: now,
      production_confirmed_by: operatorName,
      production_confirmation_version: 1,
    },
  });
  await insertEvent({
    saleId: sale.id,
    eventType: "status_changed",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: `supplier-sale:${sale.id}:in-production:${sale.assignedAt || sale.updatedAt}`,
    payload: {
      from: sale.assignmentStatus,
      to: "in_production",
      production_confirmed_at: now,
    },
  });
  return getSupplierSale(sale.id);
}

export async function retrySupplierSaleShopifyTag(input: SupplierShopifyTagRetryInput, actor?: SupplierSaleActor | null) {
  const sale = await getSupplierSale(input.saleId);
  if (!sale.assignedSupplier) {
    throw new QuoteValidationError("Sale ist noch nicht vergeben.", ["Shopify-Tag kann erst nach Supplier-Vergabe gesetzt werden."], 422);
  }

  const row = await fetchSaleRowById(sale.id);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);

  const configuredTagValue = supplierTagValue(sale.assignedSupplier);
  const rowTagValue = nullableText(row.shopify_tag_value, 80);
  const tagValue = sale.assignedSupplier === "quentin" && supplierTagKey(rowTagValue) === supplierTagKey("Quentin (schon bezahlt)")
    ? configuredTagValue
    : rowTagValue || configuredTagValue;
  let updated: SupplierSaleRow;
  try {
    await patchSaleRow(sale.id, {
      shopify_tag_value: tagValue,
      shopify_tag_sync_status: tagValue ? "pending" : "skipped",
      shopify_tag_error: tagValue ? null : "Supplier-Tag ist nicht konfiguriert.",
    });
    const tagSync = await syncShopifySupplierTag({ ...row, shopify_tag_value: tagValue }, tagValue);
    updated = await patchSaleRow(sale.id, {
      shopify_order_id: row.shopify_order_id || tagSync.orderGid || null,
      shopify_tag_value: tagValue,
      shopify_tag_sync_status: tagSync.status,
      shopify_tag_synced_at: tagSync.status === "synced" ? new Date().toISOString() : null,
      shopify_tag_error: tagSync.error,
    });
  } catch (error) {
    updated = await patchSaleRow(sale.id, {
      shopify_tag_sync_status: "failed",
      shopify_tag_error: error instanceof Error ? error.message : "Shopify Tag-Sync fehlgeschlagen.",
    });
  }

  await insertEvent({
    saleId: sale.id,
    eventType: "shopify_tag_retry",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: `supplier-sale:${sale.id}:shopify-tag-retry:${Date.now()}`,
    payload: {
      assigned_supplier: sale.assignedSupplier,
      shopify_tag_sync_status: updated.shopify_tag_sync_status,
      shopify_tag_error: updated.shopify_tag_error,
    },
  });

  return getSupplierSale(sale.id);
}

export async function applyNoPaymentReminderShopifyTag(
  input: SupplierNoPaymentReminderTagInput,
  actor?: SupplierSaleActor | null,
): Promise<{ sale: SupplierSale; tag: SupplierShopifyTagActionResult }> {
  const sale = await getSupplierSale(input.saleId);
  const row = await fetchSaleRowById(sale.id);
  if (!row) throw new QuoteValidationError("Sale wurde nicht gefunden.", ["Sale wurde nicht gefunden."], 404);

  const tagValue = noPaymentReminderTagValue();
  const tagSync = await syncShopifyOrderTag(row, tagValue, "Keine-Zahlungserinnerung-Tag ist nicht konfiguriert.");
  const metadata = {
    ...(row.metadata || {}),
    no_payment_reminder_tag_value: tagValue,
    no_payment_reminder_tag_status: tagSync.status,
    no_payment_reminder_tag_error: tagSync.error,
    no_payment_reminder_tag_synced_at: tagSync.status === "synced" ? new Date().toISOString() : null,
  };
  await patchSaleRow(sale.id, {
    shopify_order_id: row.shopify_order_id || tagSync.orderGid || null,
    metadata,
  });
  await insertEvent({
    saleId: sale.id,
    eventType: "manual_note",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: `supplier-sale:${sale.id}:no-payment-reminder-tag:${Date.now()}`,
    payload: {
      tag_value: tagValue,
      status: tagSync.status,
      error: tagSync.error,
    },
  });

  return {
    sale: await getSupplierSale(sale.id),
    tag: {
      status: tagSync.status,
      tagValue,
      error: tagSync.error,
    },
  };
}

function paymentReminderWebhookUrl() {
  return nullableText(process.env.SUPPLIER_PAYMENT_REMINDER_WEBHOOK_URL || process.env.N8N_SUPPLIER_PAYMENT_REMINDER_WEBHOOK_URL, 1000);
}

function buildPaymentReminderKey(input: {
  saleId: string;
  recipientEmail: string;
  paymentLink: string | null;
  message: string | null;
  idempotencyKey?: string | null;
  now?: Date;
}) {
  const explicit = nullableText(input.idempotencyKey, 260);
  if (explicit) return explicit;
  const date = (input.now || new Date()).toISOString().slice(0, 10);
  return `supplier-sale:${input.saleId}:payment-reminder:${hashPayload({
    date,
    recipient_email: input.recipientEmail,
    payment_link: input.paymentLink || "",
    message: input.message || "",
  })}`;
}

async function reserveSupplierPaymentReminder(input: {
  saleId: string;
  reminderKey: string;
  requestedBy: string | null;
  recipientEmail: string;
  paymentLink: string | null;
  message: string | null;
}) {
  try {
    await supabaseRequest("supplier_payment_reminders", {
      method: "POST",
      body: JSON.stringify({
        sale_id: input.saleId,
        reminder_key: input.reminderKey,
        status: "pending",
        requested_by: input.requestedBy,
        recipient_email: input.recipientEmail,
        payment_link: input.paymentLink,
        metadata: {
          message: input.message,
          webhook_configured: Boolean(paymentReminderWebhookUrl()),
        },
      }),
      headers: { Prefer: "return=minimal" },
    });
    return true;
  } catch (error) {
    if (error instanceof SupabaseRestError && error.status === 409) return false;
    throw error;
  }
}

async function sendPaymentReminderWebhook(input: {
  sale: SupplierSale;
  recipientEmail: string;
  paymentLink: string | null;
  message: string | null;
  reminderKey: string;
}) {
  const url = paymentReminderWebhookUrl();
  if (!url) return { status: "skipped" as const, providerMessageId: null, error: "Payment-Reminder-Webhook ist nicht konfiguriert." };
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(12_000),
  });
  const body = await response.json().catch(() => null) as JsonRecord | null;
  if (!response.ok) return { status: "failed" as const, providerMessageId: null, error: `Reminder-Webhook HTTP ${response.status}` };
  return {
    status: "sent" as const,
    providerMessageId: recordString(body || {}, ["providerMessageId", "messageId", "id"], 260),
    error: null,
  };
}

export async function requestSupplierPaymentReminder(input: SupplierPaymentReminderInput, actor?: SupplierSaleActor | null) {
  const sale = await getSupplierSale(input.saleId);
  const saleRow = await fetchSaleRowById(sale.id);
  const recipientEmail = lowerNullable(input.recipientEmail || sale.customerEmail, 260);
  if (!recipientEmail) throw new QuoteValidationError("Empfaenger-E-Mail fehlt.", ["Empfaenger-E-Mail fehlt."], 422);
  const paymentLink = nullableText(input.paymentLink, 1000)
    || nullableText(sale.latestEvent?.payload?.payment_link, 1000)
    || nullableText(saleRow?.metadata?.payment_link, 1000)
    || sale.shopifyOrderUrl;
  const message = nullableText(input.message, 2000);
  const requestedBy = nullableText(input.requestedBy || input.operatorName || actor?.operatorName, 120);
  const reminderKey = buildPaymentReminderKey({
    saleId: sale.id,
    recipientEmail,
    paymentLink,
    message,
    idempotencyKey: input.idempotencyKey,
  });
  const reserved = await reserveSupplierPaymentReminder({
    saleId: sale.id,
    reminderKey,
    requestedBy,
    recipientEmail,
    paymentLink,
    message,
  });
  if (!reserved) return getSupplierSale(sale.id);

  const webhook = await sendPaymentReminderWebhook({
    sale,
    recipientEmail,
    paymentLink,
    message,
    reminderKey,
  });

  await supabaseRequest("supplier_payment_reminders", {
    method: "PATCH",
    body: JSON.stringify({
      status: webhook.status,
      provider_message_id: webhook.providerMessageId,
      error: webhook.error,
      metadata: {
        message,
        webhook_configured: Boolean(paymentReminderWebhookUrl()),
      },
      sent_at: webhook.status === "sent" ? new Date().toISOString() : null,
    }),
    headers: { Prefer: "return=minimal" },
  }, {
    reminder_key: `eq.${reminderKey}`,
  });

  const updated = await patchSaleRow(sale.id, {
    last_payment_reminder_at: new Date().toISOString(),
    payment_reminder_count: sale.paymentReminderCount + 1,
    payment_decision_status: sale.paymentDecisionStatus === "paid_confirmed" ? "paid_confirmed" : "wait_for_payment",
    assignment_status: sale.assignmentStatus === "assigned" ? "assigned" : "payment_open",
  });

  if (webhook.status === "skipped") {
    await createOpsInternalTask({
      title: `Zahlungserinnerung vorbereiten: ${sale.shopifyOrderName || sale.offerNumber || sale.saleKey}`,
      description: [
        `Kunde: ${sale.customerName || "-"}`,
        `E-Mail: ${recipientEmail}`,
        paymentLink ? `Bezahl-Link: ${paymentLink}` : "Bezahl-Link fehlt.",
        `Sale: ${sale.id}`,
      ].join("\n"),
      category: "admin",
      priority: "normal",
      assigneeLabel: nullableText(process.env.SUPPLIER_PAYMENT_TASK_ASSIGNEE, 120) || "Fabienne",
      requestId: sale.requestId,
      customerName: sale.customerName,
      customerEmail: recipientEmail,
      sourceApp: "supplier_sales",
      sourceRef: `supplier_payment_reminder:${sale.id}`,
      metadata: { supplier_sale_id: sale.id, reminder_key: reminderKey },
    }, actor || undefined).catch(() => null);
  }

  await insertEvent({
    saleId: sale.id,
    eventType: "payment_reminder_requested",
    actor: actor || { operatorName: input.operatorName || null },
    idempotencyKey: reminderKey,
    payload: { recipient_email: recipientEmail, payment_link: paymentLink, status: webhook.status },
  });

  return mapSale(updated, sale.items, sale.latestEvent);
}
