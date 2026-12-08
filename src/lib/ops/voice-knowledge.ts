import { normalizeOpsListPage, type OpsListPageOptions } from "@/lib/ops/list-pagination";
import { loadVoiceContextRecord } from "@/lib/ops/voice-context-record";
import { listVoiceHistory, getVoiceTranscript } from "@/lib/ops/voice-history";
import { createHash, randomUUID } from "node:crypto";
import { searchCustomerRecords, type CustomerSearchResult } from "@/lib/ops/customer-records";
import { getOfferById, getOfferByTrelloCardId, type OpsOfferSnapshot } from "@/lib/ops/offers";
import { fetchOutlookGraphEvidenceForBoundCustomer } from "@/lib/ops/company-brain";
import { supabaseRequest, supabaseRpc } from "@/lib/quotes/supabase-rest";
import { QuoteValidationError } from "@/lib/quotes/validation";
import type { VoiceCopilotInteractionMode, VoiceCopilotMode } from "@/lib/ops/voice-copilot";

export type VoiceKnowledgeStatus = "draft" | "review" | "approved" | "retired";
export type VoiceKnowledgeRiskClass = "standard" | "sensitive" | "restricted";
export type VoiceKnowledgeReviewDecision = "approve" | "request_changes" | "retire";
export type VoiceKnowledgeCandidateDecision = "promote" | "rejected";
export type VoiceKnowledgeAllowedMode = VoiceCopilotMode | "email_drafting";
export type EmailKnowledgeReviewStatus = "pending" | "approved" | "rejected" | "retired";

export type VoiceKnowledgeSourceRef = {
  label: string;
  url?: string | null;
};

export type VoiceKnowledgeEntry = {
  articleId: string;
  versionId: string;
  slug: string;
  versionNumber: number;
  title: string;
  content: string;
  status: VoiceKnowledgeStatus;
  allowedModes: VoiceKnowledgeAllowedMode[];
  riskClass: VoiceKnowledgeRiskClass;
  sourceRefs: VoiceKnowledgeSourceRef[];
  authoredBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  emailReviewStatus: EmailKnowledgeReviewStatus;
  emailReviewedBy: string | null;
  emailReviewedAt: string | null;
  emailReviewNote: string | null;
  updatedAt: string;
};

export type VoiceKnowledgeMatch = {
  articleId: string;
  versionId: string;
  chunkId: string;
  title: string;
  content: string;
  sourceRefs: VoiceKnowledgeSourceRef[];
  rank: number;
};

export type VoiceKnowledgeCandidate = {
  id: string;
  sourceType: "call_summary" | "operator_note" | "email_pattern";
  sourceRef: string | null;
  requestId: string | null;
  proposedStatement: string;
  evidenceRefs: VoiceKnowledgeSourceRef[];
  confidence: number | null;
  status: "pending" | "approved" | "rejected" | "merged";
  proposedBy: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
};

export type VoiceCustomerContext = {
  masterCustomerId?: string;
  requestId: string;
  customer: {
    displayName: string | null;
    company: string | null;
    email?: string | null;
    phone?: string | null;
  };
  links?: { offer: string | null; trello: string | null };
  recentCalls?: Array<{ id: string; startedAt: string | null; summary: string | null; excerpt: string; incomplete: boolean; sourceUrl: string }>;
  historyStatus?: "ok" | "unavailable";
  request: {
    productType?: string | null;
    title: string | null;
    description: string | null;
    status: string | null;
    segment: string | null;
    size: string | null;
    colors: string[];
    application: string | null;
    deliveryTime: string | null;
  };
  offers?: Array<NonNullable<VoiceCustomerContext["offer"]>>;
  offersComplete?: boolean;
  offer: {
    activity?: {status: "ok" | "unavailable"; views: number; activeSeconds: number; lastActiveAt: string | null; pdfDownloads: number};
    thumbnailUrl?: string | null;
    source: "offers" | "archive";
    offerId: string | null;
    offerNumber: string | null;
    label: string;
    status: string;
    viewedAt: string | null;
    acceptedAt: string | null;
    projectTitle: string | null;
    price?: { amount: number; currency: string; taxBasis: "gross" | "net" | "unspecified"; asOf: string | null } | null;
    items: Array<{ title: string; description: string | null; quantity: number; selected?: boolean }>;
  } | null;
  outlook: Array<{
    direction: string | null;
    subject: string;
    preview: string | null;
    occurredAt: string | null;
    scope?: "contact" | "organization";
  }>;
  outlookMatchCount?: number;
  outlookOrganizationMatchCount?: number;
  sourceStatus: {
    customerRecord: "ok";
    offer: "ok" | "not_linked" | "unavailable";
    outlook: "ok" | "empty" | "unavailable";
  };
};

type VoiceKnowledgeVersionRow = {
  id: string;
  article_id: string;
  version_number: number;
  title: string;
  content: string;
  status: VoiceKnowledgeStatus;
  allowed_modes: VoiceKnowledgeAllowedMode[];
  risk_class: VoiceKnowledgeRiskClass;
  source_refs: unknown;
  authored_by: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  slug?: string;
  email_review_status?: EmailKnowledgeReviewStatus | null;
  email_reviewed_by?: string | null;
  email_reviewed_at?: string | null;
  email_review_note?: string | null;
  updated_at: string;
};

type VoiceKnowledgeCandidateRow = {
  id: string;
  source_type: VoiceKnowledgeCandidate["sourceType"];
  source_ref?: string | null;
  request_id?: string | null;
  proposed_statement: string;
  evidence_refs: unknown;
  confidence?: number | string | null;
  status: VoiceKnowledgeCandidate["status"];
  proposed_by: string;
  reviewed_by?: string | null;
  reviewed_at?: string | null;
  review_note?: string | null;
  created_at: string;
};

const ALLOWED_MODES = new Set<VoiceCopilotMode>(["internal_test", "lead_qualification", "follow_up"]);
const ALLOWED_KNOWLEDGE_MODES = new Set<VoiceKnowledgeAllowedMode>([
  "internal_test",
  "lead_qualification",
  "follow_up",
  "email_drafting",
]);
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function cleanText(value: unknown, maxLength = 500) {
  return String(value || "").replace(/\u0000/g, "").trim().slice(0, maxLength);
}

function requiredText(value: unknown, label: string, maxLength: number, minLength = 1) {
  const text = cleanText(value, maxLength);
  if (text.length < minLength) {
    throw new QuoteValidationError(`${label} fehlt oder ist zu kurz.`, [`invalid_${label.toLowerCase()}`], 422);
  }
  return text;
}

function requireUuid(value: unknown, label: string) {
  const id = cleanText(value, 60);
  if (!UUID_PATTERN.test(id)) throw new QuoteValidationError(`${label} ist ungueltig.`, [`invalid_${label.toLowerCase()}`], 422);
  return id;
}

function normalizeModes(value: unknown): VoiceKnowledgeAllowedMode[] {
  const values = Array.isArray(value) ? value : [];
  const modes = Array.from(new Set(values.map((entry) => cleanText(entry, 40) as VoiceKnowledgeAllowedMode)))
    .filter((mode) => ALLOWED_KNOWLEDGE_MODES.has(mode));
  if (!modes.length) throw new QuoteValidationError("Mindestens ein erlaubter Modus ist erforderlich.", ["invalid_allowed_modes"], 422);
  return modes;
}

function normalizeSourceRefs(value: unknown): VoiceKnowledgeSourceRef[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 12).map((entry) => {
    const record = entry && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const label = requiredText(record.label, "Quelle", 160);
    const url = cleanText(record.url, 500) || null;
    if (url && !/^https:\/\//i.test(url)) {
      throw new QuoteValidationError("Quellen-URLs muessen HTTPS verwenden.", ["invalid_source_url"], 422);
    }
    return { label, url };
  });
}

function parseSourceRefs(value: unknown): VoiceKnowledgeSourceRef[] {
  try {
    return normalizeSourceRefs(value);
  } catch {
    return [];
  }
}

function slugify(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function isVoiceKnowledgeEnabled() {
  return String(process.env.VOICE_COPILOT_KNOWLEDGE_ENABLED || "").trim().toLowerCase() === "true";
}

export function chunkVoiceKnowledge(contentInput: unknown) {
  const content = requiredText(contentInput, "Inhalt", 12000, 20);
  const paragraphs = content.split(/\n{2,}/).map((entry) => entry.trim()).filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  for (const paragraph of paragraphs) {
    const parts: string[] = [];
    let offset = 0;
    while (offset < paragraph.length) {
      let end = Math.min(offset + 1600, paragraph.length);
      if (end < paragraph.length) {
        const wordBoundary = paragraph.lastIndexOf(" ", end);
        if (wordBoundary > offset + 800) end = wordBoundary;
      }
      const part = paragraph.slice(offset, end).trim();
      if (part) parts.push(part);
      offset = end;
      while (paragraph[offset] === " ") offset += 1;
    }
    for (const part of parts) {
      const candidate = current ? `${current}\n\n${part}` : part;
      if (candidate.length <= 1800) {
        current = candidate;
      } else {
        if (current) chunks.push(current);
        current = part.slice(0, 1800);
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, 20);
}

function mapKnowledgeVersion(row: VoiceKnowledgeVersionRow): VoiceKnowledgeEntry {
  return {
    articleId: row.article_id,
    versionId: row.id,
    slug: row.slug || "unknown",
    versionNumber: Number(row.version_number),
    title: row.title,
    content: row.content,
    status: row.status,
    allowedModes: row.allowed_modes || [],
    riskClass: row.risk_class,
    sourceRefs: parseSourceRefs(row.source_refs),
    authoredBy: row.authored_by,
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    emailReviewStatus: row.email_review_status || "pending",
    emailReviewedBy: row.email_reviewed_by || null,
    emailReviewedAt: row.email_reviewed_at || null,
    emailReviewNote: row.email_review_note || null,
    updatedAt: row.updated_at,
  };
}

export async function listVoiceKnowledge(status?: string | null, options: OpsListPageOptions = {}) {
  const page = normalizeOpsListPage(options, 100, 100);
  if (status && !["all", "draft", "review", "approved", "retired"].includes(status)) throw new QuoteValidationError("Wissensstatus ist ungueltig.", ["invalid_status"], 422);
  const rows = await supabaseRequest<VoiceKnowledgeVersionRow[]>("voice_knowledge_review_overview", undefined, {
    select: "id,article_id,slug,version_number,title,content,status,allowed_modes,risk_class,source_refs,authored_by,reviewed_by,reviewed_at,updated_at,email_review_status,email_reviewed_by,email_reviewed_at,email_review_note",
    ...(status && status !== "all" ? { status: `eq.${status}` } : {}),
    order: "updated_at.desc,id.asc",
    ...page,
  });
  return rows.map(mapKnowledgeVersion);
}

export async function createVoiceKnowledgeDraft(input: {
  title?: unknown;
  content?: unknown;
  slug?: unknown;
  allowedModes?: unknown;
  riskClass?: unknown;
  sourceRefs?: unknown;
  author?: unknown;
}) {
  const title = requiredText(input.title, "Titel", 180, 4);
  const content = requiredText(input.content, "Inhalt", 12000, 20);
  const slug = cleanText(input.slug, 80) || slugify(title);
  if (!/^[a-z0-9][a-z0-9-]{2,79}$/.test(slug)) {
    throw new QuoteValidationError("Der Wissens-Slug ist ungueltig.", ["invalid_slug"], 422);
  }
  const allowedModes = normalizeModes(input.allowedModes);
  const riskClass = cleanText(input.riskClass, 20) as VoiceKnowledgeRiskClass;
  if (!["standard", "sensitive", "restricted"].includes(riskClass)) {
    throw new QuoteValidationError("Risikoklasse ist ungueltig.", ["invalid_risk_class"], 422);
  }
  const sourceRefs = normalizeSourceRefs(input.sourceRefs);
  const author = requiredText(input.author, "Autor", 120, 2);
  const contentHash = createHash("sha256").update(JSON.stringify({ title, content, allowedModes, riskClass, sourceRefs })).digest("hex");
  const chunks = chunkVoiceKnowledge(content);

  const rows = await supabaseRpc<Array<{ article_id: string; version_id: string; version_number: number }>>(
    "create_voice_knowledge_draft",
    {
      p_slug: slug,
      p_title: title,
      p_content: content,
      p_allowed_modes: allowedModes,
      p_risk_class: riskClass,
      p_source_refs: sourceRefs,
      p_author: author,
      p_content_hash: contentHash,
      p_chunks: chunks,
    },
  );
  const result = rows[0];
  if (!result) throw new Error("Voice knowledge draft RPC returned no result.");
  return { articleId: result.article_id, versionId: result.version_id, versionNumber: Number(result.version_number) };
}

export async function reviewVoiceKnowledgeVersion(input: {
  versionId?: unknown;
  decision?: unknown;
  reviewer?: unknown;
  reviewNote?: unknown;
  idempotencyKey?: unknown;
}) {
  const versionId = requireUuid(input.versionId, "Version-ID");
  const decision = cleanText(input.decision, 40) as VoiceKnowledgeReviewDecision;
  if (!["approve", "request_changes", "retire"].includes(decision)) {
    throw new QuoteValidationError("Review-Entscheidung ist ungueltig.", ["invalid_review_decision"], 422);
  }
  const reviewer = requiredText(input.reviewer, "Reviewer", 120, 2);
  const reviewNote = requiredText(input.reviewNote, "Review-Notiz", 2000, 8);
  const idempotencyKey = requireUuid(input.idempotencyKey, "Idempotenz-ID");
  const rows = await supabaseRpc<Array<{
    version_id: string;
    article_id: string;
    status: VoiceKnowledgeStatus;
    audit_id: string;
    idempotent_replay: boolean;
  }>>(
    "review_voice_knowledge_version_v2",
    {
      p_version_id: versionId,
      p_decision: decision,
      p_reviewer: reviewer,
      p_note: reviewNote,
      p_idempotency_key: idempotencyKey,
    },
  );
  const result = rows[0];
  if (!result) throw new QuoteValidationError("Wissensversion wurde nicht gefunden.", ["version_not_found"], 404);
  return {
    versionId: result.version_id,
    articleId: result.article_id,
    status: result.status,
    auditId: result.audit_id,
    idempotentReplay: result.idempotent_replay,
  };
}

export async function reviewEmailSupportKnowledge(input: {
  versionId?: unknown;
  decision?: unknown;
  reviewer?: unknown;
  reviewNote?: unknown;
  idempotencyKey?: unknown;
}) {
  const versionId = requireUuid(input.versionId, "Version-ID");
  const decision = cleanText(input.decision, 40);
  if (!["approve", "reject", "retire"].includes(decision)) {
    throw new QuoteValidationError("E-Mail-Wissensentscheidung ist ungueltig.", ["invalid_email_review_decision"], 422);
  }
  const reviewer = requiredText(input.reviewer, "Reviewer", 120, 2);
  const reviewNote = requiredText(input.reviewNote, "Review-Notiz", 2000, 8);
  const idempotencyKey = requireUuid(input.idempotencyKey, "Idempotenz-ID");
  return supabaseRpc<{
    updated: boolean;
    idempotent_replay: boolean;
    version_id: string;
    email_review_status: EmailKnowledgeReviewStatus;
    audit_id: string;
  }>("review_email_support_knowledge_v1", {
    p_version_id: versionId,
    p_decision: decision,
    p_reviewer: reviewer,
    p_note: reviewNote,
    p_idempotency_key: idempotencyKey,
  });
}

export async function searchApprovedVoiceKnowledge(query: unknown, mode: unknown, limit = 4) {
  const searchQuery = requiredText(query, "Suchbegriff", 240, 2);
  const normalizedMode = cleanText(mode, 40) as VoiceCopilotMode;
  if (!ALLOWED_MODES.has(normalizedMode)) throw new QuoteValidationError("Voice-Modus ist ungueltig.", ["invalid_mode"], 422);
  const rows = await supabaseRpc<Array<{
    article_id: string;
    version_id: string;
    chunk_id: string;
    title: string;
    content: string;
    source_refs: unknown;
    rank: number | string;
  }>>("search_approved_voice_knowledge", {
    p_query: searchQuery,
    p_mode: normalizedMode,
    p_limit: Math.max(1, Math.min(Number(limit) || 4, 8)),
  });
  return rows.map((row) => ({
    articleId: row.article_id,
    versionId: row.version_id,
    chunkId: row.chunk_id,
    title: row.title,
    content: cleanText(row.content, 1800),
    sourceRefs: parseSourceRefs(row.source_refs),
    rank: Number(row.rank || 0),
  } satisfies VoiceKnowledgeMatch));
}

function mapCandidate(row: VoiceKnowledgeCandidateRow): VoiceKnowledgeCandidate {
  return {
    id: row.id,
    sourceType: row.source_type,
    sourceRef: row.source_ref || null,
    requestId: row.request_id || null,
    proposedStatement: row.proposed_statement,
    evidenceRefs: parseSourceRefs(row.evidence_refs),
    confidence: row.confidence === null || row.confidence === undefined ? null : Number(row.confidence),
    status: row.status,
    proposedBy: row.proposed_by,
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    reviewNote: row.review_note || null,
    createdAt: row.created_at,
  };
}

export async function listVoiceKnowledgeCandidates(status: string = "pending", options: OpsListPageOptions = {}) {
  const page = normalizeOpsListPage(options, 100, 100);
  if (!["all", "pending", "approved", "rejected", "merged"].includes(status)) throw new QuoteValidationError("Kandidatenstatus ist ungueltig.", ["invalid_status"], 422);
  const rows = await supabaseRequest<VoiceKnowledgeCandidateRow[]>("voice_knowledge_candidates", undefined, {
    select: "id,source_type,source_ref,request_id,proposed_statement,evidence_refs,confidence,status,proposed_by,reviewed_by,reviewed_at,review_note,created_at",
    ...(status !== "all" ? { status: `eq.${status}` } : {}),
    order: "created_at.desc,id.asc",
    ...page,
  });
  return rows.map(mapCandidate);
}

export async function createVoiceKnowledgeCandidate(input: {
  sourceType?: unknown;
  sourceRef?: unknown;
  requestId?: unknown;
  proposedStatement?: unknown;
  evidenceRefs?: unknown;
  confidence?: unknown;
  proposedBy?: unknown;
}) {
  const sourceType = cleanText(input.sourceType, 30) as VoiceKnowledgeCandidate["sourceType"];
  if (!["call_summary", "operator_note", "email_pattern"].includes(sourceType)) {
    throw new QuoteValidationError("Kandidatenquelle ist ungueltig.", ["invalid_candidate_source"], 422);
  }
  const sourceRef = cleanText(input.sourceRef, 200) || null;
  const requestId = cleanText(input.requestId, 160) || null;
  const proposedStatement = requiredText(input.proposedStatement, "Vorschlag", 2000, 20);
  const evidenceRefs = normalizeSourceRefs(input.evidenceRefs);
  const proposedBy = requiredText(input.proposedBy, "Autor", 120, 2);
  const confidenceValue = input.confidence === null || input.confidence === undefined ? null : Number(input.confidence);
  if (confidenceValue !== null && (!Number.isFinite(confidenceValue) || confidenceValue < 0 || confidenceValue > 1)) {
    throw new QuoteValidationError("Konfidenz ist ungueltig.", ["invalid_confidence"], 422);
  }
  const idempotencyKey = createHash("sha256")
    .update(JSON.stringify({ sourceType, sourceRef, requestId, proposedStatement }))
    .digest("hex");
  const rows = await supabaseRequest<VoiceKnowledgeCandidateRow[]>("voice_knowledge_candidates", {
    method: "POST",
    headers: { Prefer: "resolution=ignore-duplicates,return=representation" },
    body: JSON.stringify({
      source_type: sourceType,
      source_ref: sourceRef,
      request_id: requestId,
      proposed_statement: proposedStatement,
      evidence_refs: evidenceRefs,
      confidence: confidenceValue,
      idempotency_key: idempotencyKey,
      proposed_by: proposedBy,
    }),
  });
  return rows[0] ? mapCandidate(rows[0]) : { duplicate: true as const, idempotencyKey };
}

export async function decideVoiceKnowledgeCandidate(input: {
  candidateId?: unknown;
  decision?: unknown;
  reviewer?: unknown;
  reviewNote?: unknown;
}) {
  const candidateId = requireUuid(input.candidateId, "Kandidat-ID");
  const decision = cleanText(input.decision, 20) as VoiceKnowledgeCandidateDecision;
  if (!["promote", "rejected"].includes(decision)) {
    throw new QuoteValidationError("Kandidatenentscheidung ist ungueltig.", ["invalid_candidate_decision"], 422);
  }
  const reviewer = requiredText(input.reviewer, "Reviewer", 120, 2);
  const reviewNote = cleanText(input.reviewNote, 800) || null;
  if (decision === "promote") {
    const [candidate] = await supabaseRequest<VoiceKnowledgeCandidateRow[]>("voice_knowledge_candidates", undefined, {
      select: "id,source_type,source_ref,request_id,proposed_statement,evidence_refs,confidence,status,proposed_by,reviewed_by,reviewed_at,review_note,created_at",
      id: `eq.${candidateId}`,
      status: "eq.pending",
      limit: 1,
    });
    if (!candidate) throw new QuoteValidationError("Kandidat wurde bereits bearbeitet oder nicht gefunden.", ["candidate_not_pending"], 409);
    const title = cleanText(candidate.proposed_statement, 160);
    const slug = `candidate-${candidateId.slice(0, 8)}`;
    const contentHash = createHash("sha256").update(candidate.proposed_statement).digest("hex");
    const rows = await supabaseRpc<Array<{ candidate_id: string; article_id: string; version_id: string }>>(
      "promote_voice_knowledge_candidate",
      {
        p_candidate_id: candidateId,
        p_slug: slug,
        p_title: title,
        p_reviewer: reviewer,
        p_content_hash: contentHash,
      },
    );
    if (!rows[0]) throw new QuoteValidationError("Kandidat konnte nicht uebernommen werden.", ["candidate_promote_failed"], 409);
    return { ...rows[0], status: "merged" as const };
  }
  const rows = await supabaseRequest<VoiceKnowledgeCandidateRow[]>("voice_knowledge_candidates", {
    method: "PATCH",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({ status: "rejected", reviewed_by: reviewer, reviewed_at: new Date().toISOString(), review_note: reviewNote }),
  }, {
    id: `eq.${candidateId}`,
    status: "eq.pending",
  });
  if (!rows[0]) throw new QuoteValidationError("Kandidat wurde bereits bearbeitet oder nicht gefunden.", ["candidate_not_pending"], 409);
  return mapCandidate(rows[0]);
}

function mapCustomerSummary(record: CustomerSearchResult) {
  return {
    requestId: record.requestId,
    displayName: record.displayName,
    company: record.company,
    email: record.email,
    phone: record.phone,
    offerNumber: record.offerTracking?.offerNumber || null,
    requestTitle: record.request?.title || null,
    requestStatus: record.request?.status || null,
    offerId: record.offerTracking?.offerId || record.quote?.quoteId || null,
  };
}

export async function searchVoiceCustomerContexts(query: unknown) {
  const normalized = requiredText(query, "Suche", 160, 2);
  const records = await searchCustomerRecords(normalized);
  const boundRecords = records.filter((record) => cleanText(record.requestId, 160));
  return [...new Map(boundRecords.map((record) => [record.requestId, record])).values()].slice(0, 8).map(mapCustomerSummary);
}

function voicePriceAmount(value: unknown): number | null {
  if (typeof value !== "number" && (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value))) return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}
function offerThumbnail(offer: OpsOfferSnapshot) {
  const origin = process.env.NEONTRIP_OFFERS_BASE_URL || offer.publicUrl;
  for (const image of [...(offer.images || [])].filter(image => image.enabled).sort((a,b) => a.sortOrder - b.sortOrder)) {
    for (const value of [image.localUrl, image.sourceUrl]) {
      if (!value) continue;
      try {
        const url = new URL(value, origin);
        if (url.protocol === "https:" && !url.username && !url.password &&
            (url.origin === new URL(origin).origin || url.hostname === "offers.neontrip.de" ||
             url.origin === (process.env.SUPABASE_URL && new URL(process.env.SUPABASE_URL).origin))) return url.href;
      } catch { continue; }
    }
  }
  return null;
}

function mapOfferForVoice(offer: OpsOfferSnapshot | null): VoiceCustomerContext["offer"] {
  if (!offer) return null;
  return {
    thumbnailUrl: offerThumbnail(offer),
    source: "offers",
    offerId: offer.offerId,
    offerNumber: offer.offerNumber,
    label: offer.offerNumber || offer.documentReference || "Angebot",
    status: offer.status,
    viewedAt: offer.viewedAt,
    acceptedAt: offer.acceptedAt,
    projectTitle: offer.offer.projectTitle,
    price: (() => {
      const amount = voicePriceAmount(offer.totals.totalGross ?? offer.totals.total_gross);
      const currency = cleanText(offer.offer.currency, 3).toUpperCase();
      return amount !== null && /^[A-Z]{3}$/.test(currency)
        ? { amount, currency, taxBasis: "gross" as const, asOf: offer.updatedAt || null } : null;
    })(),
    items: offer.items.slice(0, 12).map((item) => ({
      title: cleanText(item.title, 180),
      description: cleanText(item.description, 500) || null,
      quantity: Number(item.quantity || 0),
      selected: !item.selectable || (item.selectedFinal ?? item.selectedByDefault),
    })),
  };
}

type VoiceOfferRecord = {
  requestId: string;
  request: Pick<NonNullable<CustomerSearchResult["request"]>, "title" | "trelloCardId"> | null;
  offerTracking: Pick<NonNullable<CustomerSearchResult["offerTracking"]>, "offerId"> | null;
  quote: CustomerSearchResult["quote"];
};
type VoiceOfferTrelloAliasRow = {
  request_id?: string | null;
  alias_trello_card_id?: string | null;
};
type VoiceOfferLoaders = {
  byId: (offerId: string) => Promise<OpsOfferSnapshot>;
  byTrelloCardId: (trelloCardId: string) => Promise<OpsOfferSnapshot>;
  trelloAliases?: (requestId: string) => Promise<string[]>;
};

function uniqueVoiceTrelloCardIds(values: Array<string | null | undefined>) {
  return [...new Set(values.map((value) => cleanText(value, 160)).filter(Boolean))];
}

async function loadVoiceOfferTrelloAliases(requestId: string) {
  const rows = await supabaseRequest<VoiceOfferTrelloAliasRow[]>("trello_card_aliases", undefined, {
    select: "request_id,alias_trello_card_id",
    request_id: `eq.${encodeURIComponent(requestId)}`,
    order: "updated_at.desc",
    limit: 20,
  });
  return uniqueVoiceTrelloCardIds(
    rows
      .filter((row) => cleanText(row.request_id, 160) === requestId)
      .map((row) => row.alias_trello_card_id),
  );
}

const defaultVoiceOfferLoaders: VoiceOfferLoaders = {
  byId: getOfferById,
  byTrelloCardId: getOfferByTrelloCardId,
  trelloAliases: loadVoiceOfferTrelloAliases,
};

export function isVoiceOfferBoundToRecord(
  record: Pick<VoiceOfferRecord, "requestId" | "request">,
  offer: OpsOfferSnapshot,
  allowedTrelloCardIds: string[] = [],
) {
  const offerRequestId = cleanText(offer.requestId || offer.request_id, 160);
  const offerTrelloCardId = cleanText(offer.trelloCardId, 160);
  if (offerRequestId && offerRequestId !== record.requestId) return false;
  const requestTrelloCardIds = new Set(uniqueVoiceTrelloCardIds([
    record.request?.trelloCardId,
    ...allowedTrelloCardIds,
  ]));
  return Boolean(
    (offerRequestId && offerRequestId === record.requestId) ||
    (offerTrelloCardId && requestTrelloCardIds.has(offerTrelloCardId)),
  );
}

export function mapArchivedOfferForVoice(record: Pick<VoiceOfferRecord, "requestId" | "request" | "quote">): VoiceCustomerContext["offer"] {
  if (!record.quote) return null;
  return {
    source: "archive",
    offerId: record.quote.quoteId || null,
    offerNumber: null,
    label: "Archiviertes Angebot",
    status: record.quote.status || "unknown",
    viewedAt: record.quote.viewedAt,
    acceptedAt: record.quote.signedAt,
    projectTitle: record.request?.title || null,
    price: (() => {
      const amount = voicePriceAmount(record.quote.totalValue);
      const currency = cleanText(record.quote.currency, 3).toUpperCase();
      return amount !== null && /^[A-Z]{3}$/.test(currency)
        ? { amount, currency, taxBasis: "unspecified" as const, asOf: record.quote.sentAt || null } : null;
    })(),
    items: [],
  };
}

export async function resolveVoiceOffer(
  record: VoiceOfferRecord,
  loaders: VoiceOfferLoaders = defaultVoiceOfferLoaders,
): Promise<{ offer: VoiceCustomerContext["offer"]; status: VoiceCustomerContext["sourceStatus"]["offer"] }> {
  let modernOfferUnavailable = false;
  const canonicalTrelloCardId = cleanText(record.request?.trelloCardId, 160);
  let trelloCardIds = uniqueVoiceTrelloCardIds([canonicalTrelloCardId]);
  if (loaders.trelloAliases) {
    try {
      trelloCardIds = uniqueVoiceTrelloCardIds([
        ...trelloCardIds,
        ...await loaders.trelloAliases(record.requestId),
      ]);
    } catch (error) {
      console.warn("voice copilot Trello alias lookup unavailable", { requestId: record.requestId, error });
    }
  }

  const offerId = record.offerTracking?.offerId || null;
  if (offerId) {
    try {
      const offer = await loaders.byId(offerId);
      if (isVoiceOfferBoundToRecord(record, offer, trelloCardIds)) return { offer: mapOfferForVoice(offer), status: "ok" };
      modernOfferUnavailable = true;
      console.warn("voice copilot rejected mismatched offer binding", { requestId: record.requestId, offerId });
    } catch (error) {
      modernOfferUnavailable = true;
      console.warn("voice copilot bound offer unavailable", { requestId: record.requestId, offerId, error });
    }
  }

  for (const trelloCardId of trelloCardIds) {
    try {
      const offer = await loaders.byTrelloCardId(trelloCardId);
      if (isVoiceOfferBoundToRecord(record, offer, trelloCardIds)) return { offer: mapOfferForVoice(offer), status: "ok" };
      modernOfferUnavailable = true;
      console.warn("voice copilot rejected mismatched Trello offer binding", { requestId: record.requestId, trelloCardId });
    } catch (error) {
      modernOfferUnavailable = true;
      console.warn("voice copilot Trello-bound offer unavailable", { requestId: record.requestId, trelloCardId, error });
    }
  }

  const legacyOffer = mapArchivedOfferForVoice(record);
  if (legacyOffer) return { offer: legacyOffer, status: "ok" };
  return { offer: null, status: modernOfferUnavailable ? "unavailable" : "not_linked" };
}

export function selectVoiceMirrorOutlook(
  record: Pick<CustomerSearchResult, "communications" | "outlookCommunications">,
): VoiceCustomerContext["outlook"] {
  const entries = record.outlookCommunications?.length
    ? record.outlookCommunications
    : record.communications.filter((entry) => entry.source === "customer_email_messages");
  return entries.slice(0, 30).map((entry) => ({
    direction: cleanText(entry.direction, 30) || null,
    subject: cleanText(entry.title, 240),
    preview: cleanText(entry.body || entry.preview, 600) || null,
    occurredAt: entry.occurredAt || null,
    scope: entry.classification === "organization_domain" ? "organization" : "contact",
  }));
}

function mergeVoiceOutlookMessages(messages: VoiceCustomerContext["outlook"]) {
  const seen = new Set<string>();
  return messages
    .sort((left, right) => new Date(right.occurredAt || 0).getTime() - new Date(left.occurredAt || 0).getTime())
    .filter((message) => {
      const key = [message.direction, message.subject.toLowerCase(), message.occurredAt || ""].join("|");
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

// Called only after resolveVoiceOffer has verified the selected request binding.
export async function loadVoiceOfferActivity(offerId:string):Promise<NonNullable<NonNullable<VoiceCustomerContext["offer"]>["activity"]>> {
  try {
    const rows = await supabaseRequest<Array<{view_count:number;total_active_seconds:number;last_event_at:string|null;pdf_download_count:number}>>("offer_tracking_rollups", {signal:AbortSignal.timeout(3000)}, {
      select:"view_count,total_active_seconds,last_event_at,pdf_download_count",offer_id:"eq."+offerId,limit:1,
    });
    const row=rows[0];
    return {status:"ok",views:row?.view_count??0,activeSeconds:row?.total_active_seconds??0,lastActiveAt:row?.last_event_at??null,pdfDownloads:row?.pdf_download_count??0};
  } catch { return {status:"unavailable",views:0,activeSeconds:0,lastActiveAt:null,pdfDownloads:0}; }
}

export async function getVoiceCustomerContext(requestIdInput: unknown, options?: { customerId?: string | null; mailQuestion?: string; overview?: boolean; activity?: boolean; offerId?: string | null }): Promise<VoiceCustomerContext> {
  const requestId = requiredText(requestIdInput, "Request-ID", 160, 3);
  const record = await loadVoiceContextRecord(requestId, options?.customerId);
  if (record.requestId !== requestId) {
    throw new QuoteValidationError("Request-ID konnte nicht eindeutig gebunden werden.", ["request_binding_mismatch"], 409);
  }
  const boundOffer = await resolveVoiceOffer(record);
  const offerChoices: Array<NonNullable<VoiceCustomerContext["offer"]>> = boundOffer.offer ? [boundOffer.offer] : [];
  let offersComplete = true;
  try {
    const rows = await supabaseRequest<Array<{offer_ids: string[]}>>("voice_hot_lead_candidates", undefined, {
      select:"offer_ids",request_id:"eq."+encodeURIComponent(record.requestId),customer_id:"eq."+record.masterCustomerId,limit:2,
    });
    if (rows.length !== 1) throw Error("offer_list_binding_unconfirmed");
    const ids = [...new Set(rows[0].offer_ids || [])];
    if (ids.length > 100) throw Error("too_many_offers");
    for (let offset=0;offset<ids.length;offset+=5) {
      const results = await Promise.allSettled(ids.slice(offset,offset+5).filter(id=>!offerChoices.some(o=>o.offerId===id)).map(async id=>{
        const snapshot=await getOfferById(id);
        const foreignRequest=snapshot.requestId || snapshot.request_id;
        if(snapshot.offerId!==id || (foreignRequest && foreignRequest!==record.requestId)) throw Error("offer_binding_mismatch");
        const choice=mapOfferForVoice(snapshot);
        if(choice)offerChoices.push(choice);
      }));
      if(results.some(result=>result.status==="rejected"))offersComplete=false;
    }
  } catch { offersComplete=false; }
  offerChoices.sort((a,b)=>(a.offerNumber || a.label).localeCompare(b.offerNumber || b.label,"de",{numeric:true}));
  if(options?.offerId) {
    const selected=offerChoices.find(offer=>offer.offerId===options.offerId);
    if(!selected)throw new QuoteValidationError("Das ausgewählte Angebot konnte nicht sicher geladen werden.",["offer_binding_mismatch"],409);
    boundOffer.offer=selected;
  } else {
    // An accepted sibling must not hide an offer that is still open.
    const openOffers=offerChoices.filter(offer=>["DRAFT","SENT","VIEWED"].includes(offer.status));
    boundOffer.offer=(boundOffer.offer && openOffers.includes(boundOffer.offer) ? boundOffer.offer : openOffers.at(-1)) || boundOffer.offer;
  }
  if(boundOffer.offer)boundOffer.status="ok";
  if (options?.activity && boundOffer.offer?.source === "offers" && boundOffer.offer.offerId)
    boundOffer.offer.activity = await loadVoiceOfferActivity(boundOffer.offer.offerId);
  const mirrorOutlook = selectVoiceMirrorOutlook(record);
  const [archiveRows, liveOutlook] = await Promise.all([
    options?.overview ? [] : supabaseRpc<Array<{ direction: string; subject: string; preview: string; occurred_at: string }>>(
      "voice_customer_mail_evidence", { p_customer_id: record.masterCustomerId, p_question: options?.mailQuestion || "" },
    ).catch(() => []),
    options?.overview ? {evidence: [], diagnostic: {ok: true}} : fetchOutlookGraphEvidenceForBoundCustomer({
      requestId: record.requestId,
      customerEmail: record.email || null,
      offerNumber: boundOffer.offer?.offerNumber || null,
    }),
  ]);
  const archive = archiveRows.map(row => ({ direction: row.direction, subject: cleanText(row.subject, 240),
    preview: cleanText(row.preview, 600), occurredAt: row.occurred_at, scope: "contact" as const }));
  const outlookMatches = mergeVoiceOutlookMessages([
    ...archive,
    ...liveOutlook.evidence.map((entry) => ({
      direction: entry.direction,
      subject: cleanText(entry.title.replace(/^Live-Outlook(?: Treffer)?:\s*/i, ""), 240),
      preview: cleanText(entry.detail, 600) || null,
      occurredAt: entry.occurredAt,
      scope: "contact" as const,
    })),
    ...mirrorOutlook,
  ]);
  // A matching older email must survive the six-message model context limit.
  const outlook = options?.mailQuestion && archive.length
    ? [...archive, ...outlookMatches.filter(message => !archive.some(row => row.subject === message.subject && row.occurredAt === message.occurredAt && row.direction === message.direction))].slice(0, 6)
    : outlookMatches.slice(0, 6);
  let recentCalls: NonNullable<VoiceCustomerContext["recentCalls"]> = [];
  let historyStatus: VoiceCustomerContext["historyStatus"] = "ok";
  try {
    const history = options?.overview ? {entries:[]} : await listVoiceHistory(requestId);
    recentCalls = await Promise.all(history.entries.slice(0, 3).map(async (entry) => {
      const transcript = await getVoiceTranscript(entry.id, 0, true);
      return { id: entry.id, startedAt: entry.startedAt, summary: entry.summary,
        excerpt: transcript.segments.map(segment => segment.speaker + ": " + segment.text).join("\n").slice(-6000),
        incomplete: entry.captureStatus !== "complete" || transcript.nextOffset !== null,
        sourceUrl: entry.sourceUrl };
    }));
  } catch { historyStatus = "unavailable"; }
  const trelloUrl = record.request?.trelloCardUrl || null;
  const safeTrelloUrl = trelloUrl && /^https:\/\/trello\.com\/c\/[a-zA-Z0-9]+(?:[/?#]|$)/.test(trelloUrl) ? trelloUrl : null;

  return {
    requestId: record.requestId, masterCustomerId: record.masterCustomerId,
    customer: { displayName: record.displayName, company: record.company, email: record.email, phone: record.phone },
    links: {
      offer: boundOffer.offer?.offerId ? "/api/ops/customer-records/offers/" + encodeURIComponent(boundOffer.offer.offerId) + "/admin" : null,
      trello: safeTrelloUrl,
    },
    recentCalls, historyStatus,
    request: {
      productType: record.request?.productType || null,
      title: record.request?.title || null,
      description: cleanText(record.request?.description, 1200) || null,
      status: record.request?.status || null,
      segment: record.request?.segment || null,
      size: record.request?.size || null,
      colors: record.request?.colors.slice(0, 8) || [],
      application: record.request?.application || null,
      deliveryTime: record.request?.deliveryTime || null,
    },
    offer: boundOffer.offer, offers: offerChoices, offersComplete,
    outlook,
    outlookMatchCount: outlookMatches.length,
    outlookOrganizationMatchCount: outlookMatches.filter((message) => message.scope === "organization").length,
    sourceStatus: {
      customerRecord: "ok",
      offer: boundOffer.status === "not_linked" && !record.optionalSources.offer ? "unavailable" : boundOffer.status,
      outlook: outlook.length ? "ok" : liveOutlook.diagnostic?.ok === true && record.optionalSources.outlook ? "empty" : "unavailable",
    },
  };
}

export function buildVoiceKnowledgeQuery(context: VoiceCustomerContext | null, _mode: VoiceCopilotMode) {
  // Initial retrieval uses controlled product topics. Combining a customer's name,
  // dimensions and campaign wording with AND previously excluded every article.
  const text = [context?.request.title, context?.request.application,
    ...(context?.offer?.items || []).map(item => item.title)].filter(Boolean).join(" ").toLowerCase();
  const topics = new Set(["Produktgruppen"]);
  if (/\bled\b|\bneon(?:schild|flex|design)/.test(text)) topics.add("LED");
  if (/montage|aufhäng|aufhaeng|befestig/.test(text)) {
    topics.add("Montage"); topics.add("Befestigung"); topics.add("Aufhängung");
  }
  if (/zuschnitt|acryl|rückseite|rueckseite/.test(text)) topics.add("Zuschnitt");
  if (/lieferumfang|netzteil|dimmer/.test(text)) topics.add("Lieferumfang");
  return [...topics].map(topic => `"${topic}"`).join(" OR ");
}

export async function createVoiceCallSession(input: {
  operatorName?: unknown;
  mode: VoiceCopilotMode;
  context: (Pick<VoiceCustomerContext, "requestId" | "offer"> & Partial<Pick<VoiceCustomerContext, "sourceStatus">>) | null;
  placetel?: { requestKey: string; staffId: string; customerId: string; phone: string; direct?: boolean };
  knowledgeMatches: VoiceKnowledgeMatch[];
  consentStatus?: unknown;
  interactionMode?: VoiceCopilotInteractionMode;
  transcriptWriteTokenHash?: string;
  consentEvidence?: {
    method: "operator_attestation";
    confirmedBy?: string;
    wordingVersion: string;
    confirmedAt: string;
  } | null;
}) {
  const operatorName = requiredText(input.operatorName, "Operator", 120, 2);
  const consentStatus = input.mode === "internal_test"
    ? (input.transcriptWriteTokenHash ? "confirmed" : "not_required_internal")
    : cleanText(input.consentStatus, 30);
  if (!["not_required_internal", "pending", "confirmed", "declined"].includes(consentStatus)) {
    throw new QuoteValidationError("Ein gueltiger Einwilligungsstatus ist erforderlich.", ["invalid_consent_status"], 422);
  }
  if (input.mode !== "internal_test" && !input.context) {
    throw new QuoteValidationError("Kundenmodi benoetigen eine gebundene Request-ID.", ["missing_bound_request"], 422);
  }

  const idempotencyKey = input.placetel ? `placetel:${input.placetel.requestKey}` : `voice-session:${randomUUID()}`;
  const rows = await supabaseRequest<Array<{ id: string }>>("voice_call_sessions", {
    method: "POST",
    headers: { Prefer: "return=representation" },
    body: JSON.stringify({
      idempotency_key: idempotencyKey,
      operator_name: operatorName,
      mode: input.mode,
      bound_request_id: input.context?.requestId || null,
      bound_offer_id: input.context?.offer?.offerId || null,
      consent_status: consentStatus,
      transcript_storage_enabled: Boolean(input.transcriptWriteTokenHash),
      ...(input.transcriptWriteTokenHash ? { transcript_write_token_hash: input.transcriptWriteTokenHash } : {}),
      status: "created",
      ...(input.placetel ? { started_at: new Date().toISOString() } : {}),
      knowledge_version_ids: Array.from(new Set(input.knowledgeMatches.map((match) => match.versionId))),
      context_snapshot: {
        interaction_mode: input.interactionMode || "voice_agent",
        ...(input.placetel ? { placetel_staff_id: input.placetel.staffId, placetel_customer_id: input.placetel.customerId, placetel_phone: input.placetel.phone, placetel_direct: input.placetel.direct === true } : {}),
        consent_evidence: input.consentEvidence || null,
        request_id: input.context?.requestId || null,
        offer_id: input.context?.offer?.offerId || null,
        source_status: input.context?.sourceStatus || null,
        knowledge_chunk_ids: input.knowledgeMatches.map((match) => match.chunkId),
      },
    }),
  });
  if (!rows[0]) throw new Error("Voice call session could not be created.");
  return rows[0].id;
}

export async function getVoiceCallSessionBinding(sessionIdInput: unknown) {
  const sessionId = requireUuid(sessionIdInput, "Session-ID");
  const rows = await supabaseRequest<Array<{
    id: string;
    operator_name: string;
    mode: VoiceCopilotMode;
    bound_request_id?: string | null;
    consent_status: string;
    status: string;
    context_snapshot: Record<string, unknown>;
  }>>("voice_call_sessions", undefined, {
    select: "id,operator_name,mode,bound_request_id,consent_status,status,context_snapshot",
    id: `eq.${sessionId}`,
    limit: 1,
  });
  const row = rows[0];
  if (!row) throw new QuoteValidationError("Voice-Session wurde nicht gefunden.", ["voice_session_not_found"], 404);
  if (row.status !== "live") {
    throw new QuoteValidationError("Voice-Session ist nicht live.", ["voice_session_not_live"], 409);
  }
  if (row.context_snapshot?.interaction_mode !== "live_copilot") {
    throw new QuoteValidationError("Voice-Session ist kein Live-Copilot.", ["invalid_voice_session_type"], 409);
  }
  if (row.mode !== "internal_test" && row.consent_status !== "confirmed") {
    throw new QuoteValidationError("Einwilligung fuer Live-Transkription fehlt.", ["live_transcription_consent_required"], 409);
  }
  return {
    id: row.id,
    operatorName: row.operator_name,
    mode: row.mode,
    requestId: row.bound_request_id || null,
    consentStatus: row.consent_status,
  };
}

export async function updateVoiceCallSessionStatus(
  sessionIdInput: unknown,
  status: "live" | "completed" | "failed" | "cancelled",
) {
  const sessionId = requireUuid(sessionIdInput, "Session-ID");
  const timestamp = new Date().toISOString();
  await supabaseRequest("voice_call_sessions", {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({
      status,
      ...(status === "live" ? { started_at: timestamp } : { ended_at: timestamp }),
    }),
  }, { id: `eq.${sessionId}` });
}
