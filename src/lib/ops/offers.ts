export type OpsOfferLock = {
  editable: boolean;
  lockLevel: "none" | "soft" | "hard";
  lockReason: string | null;
  requiresRevisionReason: boolean;
};

export type OpsOfferItem = {
  id: string;
  section: string | null;
  title: string;
  description: string | null;
  quantity: number;
  unitPriceNet: number;
  listPriceNet: number | null;
  discountLabel: string | null;
  selectable: boolean;
  selectedByDefault: boolean;
  selectedFinal: boolean | null;
  quantityEditable: boolean;
  minQuantity: number | null;
  maxQuantity: number | null;
  sortOrder: number;
};

export type OpsOfferImage = {
  id: string;
  sourceUrl: string;
  localUrl: string | null;
  title: string | null;
  enabled: boolean;
  sortOrder: number;
  kind: string;
  importStatus: string;
  trelloAttachmentId: string | null;
  linkedItemIndex: number | null;
  linkedItemTitle: string | null;
};

export type OpsOfferSnapshot = {
  offerId: string;
  requestId?: string | null;
  request_id?: string | null;
  offerNumber: string;
  documentReference: string;
  trelloCardId: string | null;
  publicUrl: string;
  status: string;
  updatedAt: string;
  viewedAt: string | null;
  acceptedAt: string | null;
  acceptance: { id: string; signedAt: string } | null;
  lock: OpsOfferLock;
  offer: {
    customerCompany: string | null;
    customerFirstName: string | null;
    customerLastName: string | null;
    customerEmail: string | null;
    customerPhone: string | null;
    validUntil: string | null;
    productionTime: string | null;
    notes: string | null;
    discountText: string | null;
    projectTitle: string | null;
    currency: string;
    vatRate: number;
  };
  items: OpsOfferItem[];
  images: OpsOfferImage[];
  totals: Record<string, unknown>;
};

export type OpsOfferSearchMatchType = "exact" | "contact" | "fuzzy";

export type OpsOfferSearchResult = {
  offerId: string;
  offerNumber: string | null;
  documentReference: string;
  trelloCardId: string | null;
  publicUrl: string;
  status: string;
  updatedAt: string;
  customerCompany: string | null;
  customerFirstName: string | null;
  customerLastName: string | null;
  customerEmail: string | null;
  lock: OpsOfferLock;
  matchType: OpsOfferSearchMatchType;
  matchReasons: string[];
};

export type OpsOfferSearchPayload = {
  query: string;
  results: OpsOfferSearchResult[];
};

export type OpsOfferPatchInput = {
  expectedUpdatedAt: string;
  actor: string;
  reason?: string;
  revisionReason?: string;
  offer?: {
    customerEmail?: string;
    validUntil?: string | null;
    productionTime?: string | null;
    notes?: string | null;
    discountText?: string | null;
    projectTitle?: string | null;
  };
  items?: Array<Partial<Omit<OpsOfferItem, "selectedFinal">> & { id: string }>;
  images?: Array<Partial<Pick<OpsOfferImage, "sourceUrl" | "title" | "enabled" | "sortOrder">> & { id: string }>;
};

export type OpsOfferPatchResult = {
  offer: OpsOfferSnapshot;
  dryRun?: boolean;
  diff?: {
    changedKeys: string[];
    before?: unknown;
    after?: unknown;
  };
};

export type OpsOfferSendInput = {
  recipientEmail: string;
  cc: string[];
  subject: string;
  message: string;
  actor: string;
  reason: string;
  idempotencyKey: string;
};

export type OpsOfferSendResult = {
  sent: boolean;
  duplicate: boolean;
  eventId: string;
  opsSync?: { ok: boolean; error?: string; skipped?: boolean } | null;
};

export class OpsOfferApiError extends Error {
  constructor(
    message: string,
    public status = 500,
    public code = "offer_api_error",
    public issues?: string[],
  ) {
    super(message);
  }
}

function normalizeOfferApiText(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed && trimmed !== "[object Object]" ? trimmed : null;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) {
    const normalized = value.map(normalizeOfferApiText).filter(Boolean);
    return normalized.length ? normalized.join(", ") : null;
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    const preferred =
      normalizeOfferApiText(record.message) ||
      normalizeOfferApiText(record.error) ||
      normalizeOfferApiText(record.details) ||
      normalizeOfferApiText(record.reason) ||
      normalizeOfferApiText(record.hint) ||
      normalizeOfferApiText(record.code);
    if (preferred) return preferred;
    try {
      return JSON.stringify(record);
    } catch {
      return null;
    }
  }
  return String(value);
}

function normalizeOfferApiCode(value: unknown) {
  const code = normalizeOfferApiText(value);
  return code || "offer_api_error";
}

function normalizeOfferApiIssues(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const issues = value.map(normalizeOfferApiText).filter((issue): issue is string => Boolean(issue));
  return issues.length ? issues : undefined;
}

function getOffersBaseUrl() {
  const baseUrl = String(process.env.NEONTRIP_OFFERS_BASE_URL || "").trim().replace(/\/+$/, "");
  if (!baseUrl) throw new OpsOfferApiError("NEONTRIP_OFFERS_BASE_URL fehlt.", 503, "offers_not_configured");
  return baseUrl;
}

function getOffersApiKey() {
  const apiKey = String(process.env.NEONTRIP_OFFERS_INTERNAL_API_KEY || "").trim();
  if (!apiKey) throw new OpsOfferApiError("NEONTRIP_OFFERS_INTERNAL_API_KEY fehlt.", 503, "offers_not_configured");
  return apiKey;
}

async function parseOfferResponse(response: Response) {
  const payload = (await response.json().catch(() => null)) as {
    ok?: boolean;
    offer?: OpsOfferSnapshot;
    sourceDimensions?: OfferSourceDimensions;
    error?: unknown;
    message?: unknown;
    code?: unknown;
    issues?: unknown;
    sent?: boolean;
    duplicate?: boolean;
    eventId?: string;
    opsSync?: { ok: boolean; error?: string; skipped?: boolean } | null;
    diff?: OpsOfferPatchResult["diff"];
    dryRun?: boolean;
  } | null;

  if (!response.ok) {
    const errorRecord = typeof payload?.error === "object" && payload.error !== null
      ? payload.error as Record<string, unknown>
      : null;
    throw new OpsOfferApiError(
      normalizeOfferApiText(payload?.error) ||
        normalizeOfferApiText(payload?.message) ||
        normalizeOfferApiText(errorRecord?.message) ||
        `Offers API antwortete mit ${response.status}.`,
      response.status,
      normalizeOfferApiCode(payload?.code || errorRecord?.code),
      normalizeOfferApiIssues(payload?.issues),
    );
  }
  return payload || {};
}

async function offerFetch(path: string, init?: RequestInit) {
  const response = await fetch(`${getOffersBaseUrl()}${path}`, {
    ...init,
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${getOffersApiKey()}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  return parseOfferResponse(response);
}

export async function getOfferByTrelloCardId(trelloCardId: string) {
  const payload = await offerFetch(`/api/internal/offers/by-trello/${encodeURIComponent(trelloCardId)}`, {
    method: "GET",
  });
  if (!payload.offer) throw new OpsOfferApiError("Angebot nicht gefunden.", 404, "offer_not_found");
  return payload.offer;
}

export type OfferSourceDimensions = {
  status: "checked";
  cardId: string;
  sourceAttachmentId: string;
  sourceSHA256: string;
  sizeFields: Record<string, string>;
  drawings: Array<{ sourceSHA256: string; drawingWidthCm: number; drawingHeightCm: number; aspectRatio: number }>;
};

export async function getOfferSourceDimensions(trelloCardId: string): Promise<OfferSourceDimensions> {
  const payload = await offerFetch("/api/internal/trello-offer/preflight", {
    method: "POST",
    body: JSON.stringify({ cardIdOrUrl: trelloCardId, purpose: "source_dimensions" }),
    signal: AbortSignal.timeout(20_000),
  });
  const source = payload.sourceDimensions as OfferSourceDimensions | undefined;
  if (!source || source.status !== "checked" || source.cardId !== trelloCardId
    || typeof source.sourceAttachmentId !== "string" || !/^[a-f0-9]{64}$/.test(source.sourceSHA256)
    || !source.sizeFields || Array.isArray(source.sizeFields) || typeof source.sizeFields !== "object"
    || !Array.isArray(source.drawings) || !source.drawings.length || source.drawings.length > 20
    || source.drawings.some(d => d.sourceSHA256 !== source.sourceSHA256
      || ![d.drawingWidthCm, d.drawingHeightCm, d.aspectRatio].every(n => Number.isFinite(n) && n > 0)
      || Math.abs(d.drawingHeightCm / d.drawingWidthCm - d.aspectRatio) > 1e-8)) {
    throw new OpsOfferApiError("PDF-Maßprüfung liefert keine gültigen Quelldaten.", 502, "source_dimensions_invalid");
  }
  return source;
}

export async function getOfferById(offerId: string) {
  const payload = await offerFetch(`/api/internal/offers/${encodeURIComponent(offerId)}`, {
    method: "GET",
  });
  if (!payload.offer) throw new OpsOfferApiError("Angebot nicht gefunden.", 404, "offer_not_found");
  return payload.offer;
}

export async function searchOffers(query: string, limit = 10) {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  const payload = await offerFetch(`/api/internal/offers/search?${params.toString()}`, {
    method: "GET",
  });
  const results = Array.isArray((payload as { results?: unknown }).results)
    ? ((payload as { results: OpsOfferSearchResult[] }).results)
    : [];
  return {
    query: String((payload as { query?: string }).query || query),
    results,
  } satisfies OpsOfferSearchPayload;
}

export async function patchOfferByTrelloCardId(trelloCardId: string, input: OpsOfferPatchInput, dryRun = false) {
  const payload = await offerFetch(`/api/internal/offers/by-trello/${encodeURIComponent(trelloCardId)}${dryRun ? "?dryRun=true" : ""}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  if (!payload.offer) throw new OpsOfferApiError("Angebot konnte nicht aktualisiert werden.", 502, "offer_update_failed");
  return {
    offer: payload.offer,
    dryRun: payload.dryRun,
    diff: payload.diff,
  } satisfies OpsOfferPatchResult;
}

export async function patchOfferById(offerId: string, input: OpsOfferPatchInput, dryRun = false) {
  const payload = await offerFetch(`/api/internal/offers/${encodeURIComponent(offerId)}${dryRun ? "?dryRun=true" : ""}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
  if (!payload.offer) throw new OpsOfferApiError("Angebot konnte nicht aktualisiert werden.", 502, "offer_update_failed");
  return {
    offer: payload.offer,
    dryRun: payload.dryRun,
    diff: payload.diff,
  } satisfies OpsOfferPatchResult;
}

export async function sendOfferUpdateMail(offerId: string, input: OpsOfferSendInput) {
  const payload = await offerFetch(`/api/internal/offers/${encodeURIComponent(offerId)}/send`, {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (!payload.sent || !payload.eventId) throw new OpsOfferApiError("Angebotsmail wurde nicht versendet.", 502, "offer_send_failed");
  return {
    sent: payload.sent,
    duplicate: Boolean(payload.duplicate),
    eventId: payload.eventId,
    opsSync: payload.opsSync || null,
  } satisfies OpsOfferSendResult;
}

export async function declineOfferById(offerId:string,input:{expectedUpdatedAt:string;idempotencyKey:string;reason:string;actor:string}){
 const response=await fetch(getOffersBaseUrl()+"/api/internal/offers/"+encodeURIComponent(offerId)+"/decline",{
  method:"POST",cache:"no-store",headers:{Authorization:"Bearer "+getOffersApiKey(),"Content-Type":"application/json"},
  body:JSON.stringify(input),signal:AbortSignal.timeout(30000),
 });
 const payload=await response.json().catch(()=>null);
 if(!response.ok)throw new OpsOfferApiError(normalizeOfferApiText(payload?.error)||"Absage nicht bestätigt.",response.status,normalizeOfferApiCode(payload?.code));
 if(payload?.ok!==true||payload.offerId!==offerId||payload.status!=="LOST"||payload.followupsStopped!==true)
  throw new OpsOfferApiError("Absage nicht bestätigt. Bitte den Angebotsstatus prüfen.",502,"decline_unconfirmed");
 return {offerId,status:"LOST" as const,queueCleanupConfirmed:payload.queueCleanupConfirmed===true,declineSync:payload.declineSync?.ok===true?{ok:true}:payload.declineSync?.ok===false?{ok:false}:null};
}
