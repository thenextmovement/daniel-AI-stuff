import { Temporal } from "@js-temporal/polyfill";
import type {
  DhlMailEvidence,
  ExistingDpdEvidence,
  ShopifyFinancialStatus,
  ShopifyOrderEvidence,
  TrelloCardEvidence,
} from "./domain";
import {
  ARRIVAL_LABEL_DEFAULT_TRELLO_BOARD_ID,
  ARRIVAL_LABEL_TIMEZONE,
  normalizeHumanText,
  orderNameFromTrelloCard,
  houseNumberFromAddressSupplement,
  assessShopifyAutomationGate,
  assessDestinationGate,
} from "./domain";

import { deriveReplacementRound, type ShipmentAction } from "./shipment-round";
import { resolveCardDhlTracking } from "./tracking";

type JsonRecord = Record<string, unknown>;
type OutlookGraphMessage = {
  id?: string;
  subject?: string;
  body?: { content?: string; contentType?: string };
  receivedDateTime?: string;
  from?: { emailAddress?: { address?: string; name?: string } };
};
type OutlookGraphPage = { value?: OutlookGraphMessage[]; "@odata.nextLink"?: string };

export const ARRIVAL_LABEL_OUTLOOK_MAX_PAGES = 50;
export const ARRIVAL_LABEL_SHOPIFY_MAX_PAGES = 20;

export type ExistingArrivalCaseEvidence = {
  caseId: string;
  idempotencyKey: string;
  trackingNumber: string;
  status: string;
  existingDpdTracking: string | null;
  shopifyOrderId: string | null;
  shopifyOrderName: string | null;
};

export type ArrivalDataClients = {
  outlook: { listMessagesForLocalDate(localDate: string): Promise<DhlMailEvidence[]> };
  trello: { listQuentinCards(): Promise<TrelloCardEvidence[]> };
  shopify: { listRecentOrders(localDate: string, cards?: TrelloCardEvidence[]): Promise<ShopifyOrderEvidence[]> };
  existingLabels: {
    findForOrders(orderIds: string[]): Promise<Map<string, ExistingDpdEvidence[]>>;
    findHandledCasesForIncomingTrackings?(
      trackingNumbers: string[],
    ): Promise<Map<string, ExistingArrivalCaseEvidence>>;
  };
};

export class ArrivalIntegrationError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = "ArrivalIntegrationError";
  }
}

export function requiredEnv(name: string) {
  const value = String(process.env[name] || "").trim();
  if (!value) throw new ArrivalIntegrationError(`${name} ist nicht konfiguriert.`, "configuration_missing");
  return value;
}

function cleanBaseUrl(value: string) {
  const normalized = value.trim().replace(/\/+$/, "");
  if (!/^https:\/\//i.test(normalized)) throw new ArrivalIntegrationError("Externe API-Basis-URL muss HTTPS verwenden.", "insecure_api_url");
  return normalized;
}

async function delay(milliseconds: number) {
  await new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export async function fetchWithRetry(
  url: string,
  init: RequestInit,
  options?: { attempts?: number; timeoutMs?: number; integration?: string },
) {
  const attempts = Math.min(Math.max(options?.attempts || 3, 1), 4);
  const integration = String(options?.integration || "external_api").replace(/[^a-z0-9_-]/gi, "_");
  let lastError: unknown = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(url, {
        ...init,
        cache: "no-store",
        signal: AbortSignal.timeout(options?.timeoutMs || 15_000),
      });
      if (response.ok) return response;
      if (![429, 502, 503, 504].includes(response.status) || attempt === attempts - 1) {
        throw new ArrivalIntegrationError(
          `${integration}: Externe API antwortete mit HTTP ${response.status}.`,
          `${integration}_http_error`,
          [429, 502, 503, 504].includes(response.status),
        );
      }
    } catch (error) {
      lastError = error;
      if (error instanceof ArrivalIntegrationError && !error.retryable) throw error;
      if (attempt === attempts - 1) break;
    }
    await delay(250 * (2 ** attempt));
  }
  if (lastError instanceof Error) throw lastError;
  throw new ArrivalIntegrationError(
    `${integration}: Externe API konnte nicht erreicht werden.`,
    `${integration}_transport_error`,
    true,
  );
}

export function berlinDayBounds(localDate: string) {
  const date = Temporal.PlainDate.from(localDate);
  const start = date.toZonedDateTime({ timeZone: ARRIVAL_LABEL_TIMEZONE, plainTime: Temporal.PlainTime.from("00:00") });
  const end = date.add({ days: 1 }).toZonedDateTime({ timeZone: ARRIVAL_LABEL_TIMEZONE, plainTime: Temporal.PlainTime.from("00:00") });
  return { startUtc: start.toInstant().toString(), endUtc: end.toInstant().toString() };
}

export async function microsoftGraphToken() {
  const tenantId = requiredEnv("MICROSOFT_GRAPH_TENANT_ID");
  const clientId = String(process.env.MICROSOFT_GRAPH_CLIENT_ID_NEXT || "").trim()
    || requiredEnv("MICROSOFT_GRAPH_CLIENT_ID");
  const clientSecret = String(process.env.MICROSOFT_GRAPH_CLIENT_SECRET_NEXT || "").trim()
    || requiredEnv("MICROSOFT_GRAPH_CLIENT_SECRET");
  const body = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    scope: "https://graph.microsoft.com/.default",
    grant_type: "client_credentials",
  });
  const response = await fetchWithRetry(`https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body,
  }, { integration: "microsoft_graph_token" });
  const payload = await response.json() as { access_token?: string };
  if (!payload.access_token) throw new ArrivalIntegrationError("Microsoft Graph lieferte kein Access Token.", "graph_token_missing");
  return payload.access_token;
}

function validatedGraphInboxMessagesUrl(value: string, initialUrl: string) {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ArrivalIntegrationError("Microsoft Graph lieferte einen ungueltigen Seitenlink.", "graph_outlook_next_link_invalid");
  }
  const mailbox = (link: URL) => {
    const match = /^\/v1[.]0\/users\/([^/]+)\/mailFolders(?:\/inbox|\('inbox'\))\/messages$/i.exec(link.pathname);
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]);
    } catch {
      return null;
    }
  };
  const expected = mailbox(new URL(initialUrl));
  if (
    url.origin !== "https://graph.microsoft.com"
    || url.username || url.password
    || !expected || expected.includes("/")
    || mailbox(url) !== expected
  ) {
    throw new ArrivalIntegrationError("Microsoft Graph lieferte einen nicht freigegebenen Seitenlink.", "graph_outlook_next_link_invalid");
  }
  return url.toString();
}

export async function collectDhlOutlookMessages(
  initialUrl: string,
  token: string,
  options: {
    allowedDomains: string[];
    maxPages?: number;
    fetchPage?: (url: string, init: RequestInit) => Promise<Response>;
  },
) {
  const allowedDomains = options.allowedDomains.map((value) => value.trim().toLowerCase()).filter(Boolean);
  if (allowedDomains.length === 0) {
    throw new ArrivalIntegrationError("Keine DHL-Express-Absenderdomain freigegeben.", "graph_outlook_sender_domains_missing");
  }
  const maxPages = options.maxPages || ARRIVAL_LABEL_OUTLOOK_MAX_PAGES;
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > 100) {
    throw new ArrivalIntegrationError("Outlook-Seitenlimit ist ungueltig.", "graph_outlook_page_limit_invalid");
  }
  const fetchPage = options.fetchPage || ((url: string, init: RequestInit) => fetchWithRetry(
    url,
    init,
    { integration: "microsoft_graph_outlook" },
  ));
  const messages: DhlMailEvidence[] = [];
  let nextUrl: string | null = validatedGraphInboxMessagesUrl(initialUrl, initialUrl);
  let page = 0;
  while (nextUrl) {
    if (page >= maxPages) {
      throw new ArrivalIntegrationError(
        `Outlook-Zeitfenster ueberschreitet das Sicherheitslimit von ${maxPages * 100} Nachrichten.`,
        "graph_outlook_page_limit_exceeded",
      );
    }
    const response = await fetchPage(nextUrl, { headers: { Authorization: `Bearer ${token}` } });
    const payload = await response.json() as OutlookGraphPage;
    for (const message of payload.value || []) {
      const senderAddress = String(message.from?.emailAddress?.address || "");
      const senderName = String(message.from?.emailAddress?.name || "");
      const rawBody = String(message.body?.content || "");
      const bodyText = message.body?.contentType?.toLowerCase() === "html"
        ? rawBody.replace(/<style\b[\s\S]*?<\/style>/gi, " ").replace(/<script\b[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ")
        : rawBody;
      const searchable = `${senderAddress} ${senderName} ${message.subject || ""} ${bodyText}`;
      if (!/dhl/i.test(searchable)) continue;
      const senderDomain = senderAddress.split("@").pop()?.toLowerCase() || "";
      if (!allowedDomains.some((domain) => senderDomain === domain || senderDomain.endsWith(`.${domain}`))) continue;
      if (!message.id || !message.receivedDateTime) continue;
      messages.push({
        messageId: message.id,
        receivedAt: message.receivedDateTime,
        senderAddress: `${senderName} <${senderAddress}>`,
        subject: String(message.subject || ""),
        bodyText: bodyText.replace(/\s+/g, " ").trim(),
      });
    }
    page += 1;
    nextUrl = payload["@odata.nextLink"] ? validatedGraphInboxMessagesUrl(payload["@odata.nextLink"], initialUrl) : null;
  }
  return messages;
}

export function createOutlookClient(): ArrivalDataClients["outlook"] {
  return {
    async listMessagesForLocalDate(localDate) {
      const mailbox = requiredEnv("MICROSOFT_GRAPH_MAILBOX");
      const token = await microsoftGraphToken();
      const bounds = berlinDayBounds(localDate);
      const lookback = berlinDayBounds(Temporal.PlainDate.from(localDate).subtract({ days: 2 }).toString());
      const filter = `receivedDateTime ge ${lookback.startUtc} and receivedDateTime lt ${bounds.endUtc}`;
      const initial = new URL(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(mailbox)}/mailFolders/inbox/messages`);
      initial.searchParams.set("$select", "id,subject,body,receivedDateTime,from");
      initial.searchParams.set("$filter", filter);
      initial.searchParams.set("$orderby", "receivedDateTime desc");
      initial.searchParams.set("$top", "100");
      const allowedDomains = String(process.env.DHL_EXPRESS_SENDER_DOMAINS || "dhl.com,dpdhl.com,dhl.de").split(",");
      return collectDhlOutlookMessages(initial.toString(), token, { allowedDomains });
    },
  };
}

export function createTrelloClient(): ArrivalDataClients["trello"] {
  return {
    async listQuentinCards() {
      const apiKey = requiredEnv("TRELLO_API_KEY");
      const token = requiredEnv("TRELLO_TOKEN");
      const boardId = String(process.env.ARRIVAL_LABEL_TRELLO_BOARD_ID || ARRIVAL_LABEL_DEFAULT_TRELLO_BOARD_ID).trim();
      if (!/^[a-f0-9]{24}$/i.test(boardId)) throw new ArrivalIntegrationError("Quentin Trello Board-ID ist ungueltig.", "trello_board_invalid");
      const cardsUrl = new URL(`https://api.trello.com/1/boards/${boardId}/cards`);
      cardsUrl.searchParams.set("key", apiKey);
      cardsUrl.searchParams.set("token", token);
      cardsUrl.searchParams.set("fields", "id,name,url,desc,idBoard,idList,closed,dateLastActivity");
      cardsUrl.searchParams.set("filter", "open");
      cardsUrl.searchParams.set("customFieldItems", "true");
      const listsUrl = new URL(`https://api.trello.com/1/boards/${boardId}/lists`);
      listsUrl.searchParams.set("key", apiKey);
      listsUrl.searchParams.set("token", token);
      listsUrl.searchParams.set("fields", "id,name");
      listsUrl.searchParams.set("filter", "all");
      const fieldsUrl = new URL(`https://api.trello.com/1/boards/${boardId}/customFields`);
      fieldsUrl.searchParams.set("key", apiKey);
      fieldsUrl.searchParams.set("token", token);
      const [cardsResponse, listsResponse, fieldsResponse] = await Promise.all([
        fetchWithRetry(cardsUrl.toString(), { headers: { Accept: "application/json" } }, { integration: "trello_cards" }),
        fetchWithRetry(listsUrl.toString(), { headers: { Accept: "application/json" } }, { integration: "trello_lists" }),
        fetchWithRetry(fieldsUrl.toString(), { headers: { Accept: "application/json" } }, { integration: "trello_custom_fields" }),
      ]);
      const cards = await cardsResponse.json() as Array<{
        id?: string;
        name?: string;
        url?: string;
        desc?: string;
        idBoard?: string;
        idList?: string;
        closed?: boolean;
        dateLastActivity?: string;
        customFieldItems?: Array<{idCustomField:string;value?:{text?:string;number?:string}}>;
      }>;
      const lists = await listsResponse.json() as Array<{ id?: string; name?: string }>;
      const fields = await fieldsResponse.json() as Array<{id:string;name:string}>;
      const trackingFields = fields.filter(field => field.name.toLowerCase().replace(/[^a-z0-9]/g, "") === "trackingnumber");
      if (trackingFields.length !== 1) throw new ArrivalIntegrationError("Tracking field missing or ambiguous", "tracking_field_ambiguous");
      const trackingFieldId = trackingFields[0].id;
      const listNames = new Map(lists.filter((list) => list.id && list.name).map((list) => [list.id as string, list.name as string]));
      const evidence: TrelloCardEvidence[] = cards
        .filter((card) => !card.closed && card.id && card.name && card.url)
        .map((card) => ({
          id: card.id as string,
          name: card.name as string,
          url: card.url as string,
          description: card.desc || null,
          boardId: card.idBoard || null,
          listId: card.idList || null,
          listName: card.idList ? listNames.get(card.idList) || null : null,
          dateLastActivity: card.dateLastActivity || null,
          trackingField: (card.customFieldItems || []).filter(item => item.idCustomField === trackingFieldId).map(item => item.value?.text ?? item.value?.number ?? "").join(" / ") || null,
        }));
      for (const card of evidence) {
        if (resolveCardDhlTracking(card.name, card.trackingField).trackingNumbers.length < 2) continue;
        try {
          const actions: ShipmentAction[] = [];
          const seen = new Set<string>();
          let before: string | null = null;
          do {
            const url = new URL(`https://api.trello.com/1/cards/${card.id}/actions`);
            url.searchParams.set("key", apiKey); url.searchParams.set("token", token);
            url.searchParams.set("filter", "updateCard:idList,updateCustomFieldItem");
            url.searchParams.set("limit", "1000");
            if (before) url.searchParams.set("before", before);
            const response = await fetchWithRetry(url.toString(), { headers: { Accept: "application/json" } }, { integration: "trello_shipment_history" });
            const page = await response.json() as ShipmentAction[];
            if (!Array.isArray(page) || page.some(a => !a.id || !a.data || seen.has(a.id))) throw new Error("Invalid shipment history page");
            for (const action of page) { seen.add(action.id); actions.push(action); }
            before = page.length === 1000 ? page[page.length - 1].id : null;
          } while (before);
          card.replacementRound = deriveReplacementRound(card, actions, trackingFieldId);
        } catch {
          // Fail only this card closed. The DHL planner reports its unavailable history.
          card.trackingHistoryError = true;
        }
      }
      return evidence;
    },
  };
}

function shopifyConfig() {
  const domain = requiredEnv("SHOPIFY_SHOP_DOMAIN").replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  const token = requiredEnv("SHOPIFY_ADMIN_API_ACCESS_TOKEN");
  const version = requiredEnv("SHOPIFY_ADMIN_API_VERSION");
  if (!/^[a-z0-9-]+[.]myshopify[.]com$/i.test(domain)) throw new ArrivalIntegrationError("Shopify Shop-Domain ist ungueltig.", "shopify_domain_invalid");
  if (!/^\d{4}-\d{2}$/.test(version)) throw new ArrivalIntegrationError("Shopify API-Version ist ungueltig.", "shopify_version_invalid");
  return { domain, token, version };
}

const ARRIVAL_ORDERS_QUERY = `
  query ArrivalLabelOrders($first: Int!, $query: String!, $after: String) {
    orders(first: $first, query: $query, after: $after, sortKey: CREATED_AT, reverse: true) {
      nodes {
        id
        name
        displayFinancialStatus
        displayFulfillmentStatus
        note
        tags
        customAttributes { key value }
        customer { displayName }
        shippingAddress {
          name
          company
          address1
          address2
          zip
          city
          provinceCode
          country
          countryCodeV2
        }
        lineItems(first: 100) { nodes { id title quantity } }
        shippingLines(first: 20) { nodes { title code } }
        fulfillments(first: 20) {
          id
          status
          trackingInfo(first: 20) { company number url }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

export type ShopifyOrdersPage = {
  nodes: JsonRecord[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

export async function collectShopifyOrderNodes(
  query: string,
  fetchPage: (query: string, after: string | null) => Promise<ShopifyOrdersPage>,
  maxPages = ARRIVAL_LABEL_SHOPIFY_MAX_PAGES,
) {
  if (!Number.isSafeInteger(maxPages) || maxPages < 1 || maxPages > 40) {
    throw new ArrivalIntegrationError("Shopify-Seitenlimit ist ungueltig.", "shopify_page_limit_invalid");
  }
  const nodes: JsonRecord[] = [];
  const seenCursors = new Set<string>();
  let after: string | null = null;
  for (let page = 0; page < maxPages; page += 1) {
    const result = await fetchPage(query, after);
    nodes.push(...result.nodes);
    if (!result.pageInfo.hasNextPage) return nodes;
    const cursor = result.pageInfo.endCursor;
    if (!cursor || seenCursors.has(cursor)) {
      throw new ArrivalIntegrationError("Shopify lieferte einen ungueltigen Seitenzeiger.", "shopify_cursor_invalid");
    }
    seenCursors.add(cursor);
    after = cursor;
  }
  throw new ArrivalIntegrationError(
    `Shopify-Suchfenster ueberschreitet das Sicherheitslimit von ${maxPages * 250} Bestellungen.`,
    "shopify_page_limit_exceeded",
  );
}

export function createShopifyClient(): ArrivalDataClients["shopify"] {
  return {
    async listRecentOrders(localDate, cards = []) {
      const config = shopifyConfig();
      const executePage = async (query: string, after: string | null): Promise<ShopifyOrdersPage> => {
        for (let attempt = 0; ; attempt += 1) {
          const response = await fetchWithRetry(`https://${config.domain}/admin/api/${config.version}/graphql.json`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": config.token },
            body: JSON.stringify({ query: ARRIVAL_ORDERS_QUERY, variables: { first: 250, query, after } }),
          }, { integration: "shopify_admin_graphql" });
          const payload = await response.json() as JsonRecord;
          const errors = Array.isArray(payload.errors) ? payload.errors : [];
          if (errors.length) {
            // Shopify can throttle GraphQL reads with HTTP 200. Retry only that
            // explicit condition, on the same page; never accept partial data.
            const throttled = errors.every(error => error?.extensions?.code === "THROTTLED");
            if (!throttled) throw new ArrivalIntegrationError("Shopify GraphQL lieferte Fehler.", "shopify_graphql_error");
            if (attempt >= 3) throw new ArrivalIntegrationError(
              "Shopify-Abfrage bleibt gedrosselt; Labelvorbereitung spaeter erneut versuchen.",
              "shopify_graphql_throttled", true,
            );
            const cost = (payload.extensions as JsonRecord | undefined)?.cost as JsonRecord | undefined;
            const throttle = cost?.throttleStatus as JsonRecord | undefined;
            const requested = cost?.requestedQueryCost;
            const available = throttle?.currentlyAvailable;
            const restoreRate = throttle?.restoreRate;
            const waitMs = typeof requested === "number" && Number.isFinite(requested) && requested > 0
              && typeof available === "number" && Number.isFinite(available) && available >= 0
              && typeof restoreRate === "number" && Number.isFinite(restoreRate) && restoreRate > 0
              ? Math.ceil(Math.max(0, requested - available) / restoreRate * 1000) + 250
              : 1000 * (2 ** attempt);
            await delay(Math.min(10_000, Math.max(1000, waitMs)));
            continue;
          }
          const data = payload.data as JsonRecord | undefined;
          const orders = data?.orders as JsonRecord | undefined;
          const nodes = orders?.nodes;
          const pageInfo = orders?.pageInfo as JsonRecord | undefined;
          return {
            nodes: Array.isArray(nodes) ? nodes as JsonRecord[] : [],
            pageInfo: {
              hasNextPage: pageInfo?.hasNextPage === true,
              endCursor: typeof pageInfo?.endCursor === "string" ? pageInfo.endCursor : null,
            },
          };
        }
      };

      const explicitNames = [...new Set(cards.map((card) => orderNameFromTrelloCard(card.name)).filter((value): value is string => Boolean(value)))]
        .map((value) => value.replace(/^#/, ""));
      const queries = [`created_at:>=${Temporal.PlainDate.from(localDate).subtract({ days: 120 }).toString()}`];
      for (let index = 0; index < explicitNames.length; index += 25) {
        queries.push(explicitNames.slice(index, index + 25).map((value) => `name:${value}`).join(" OR "));
      }
      // Each search reserves its requested cost before Shopify refunds unused
      // points. Concurrent windows can exhaust the bucket even for few matches.
      const rawOrders: JsonRecord[] = [];
      for (const query of queries) rawOrders.push(...await collectShopifyOrderNodes(query, executePage));
      const mapped = rawOrders.map((raw) => mapShopifyOrder(raw as JsonRecord, config.domain)).filter((order): order is ShopifyOrderEvidence => Boolean(order));
      return [...new Map(mapped.map((order) => [order.id, order])).values()];
    },
  };
}

// Runs only for an owned, pre-dispatch purchase claim, before the worker opens
// EasyDPD. Correct the canonical source instead of only a stale case snapshot.
export async function correctShopifyShippingHouseNumber(
  id: string,
  beforeWrite: (change: { before: { address1: string | null; address2: string | null }; after: { address1: string; address2: string } }) => Promise<void>,
) {
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(id)) throw new ArrivalIntegrationError("Shopify-Bestellkennung fehlt.", "shopify_order_invalid");
  const config = shopifyConfig();
  if (config.domain !== "galaxybuzzdk.myshopify.com") throw new ArrivalIntegrationError("NEONTRIP-Produktionsshop ist nicht konfiguriert.", "shopify_store_mismatch");
  const endpoint = `https://${config.domain}/admin/api/${config.version}/graphql.json`;
  const headers = { "Content-Type": "application/json", "X-Shopify-Access-Token": config.token };
  const fields = `id name cancelledAt displayFinancialStatus displayFulfillmentStatus note tags customAttributes { key value }
    shippingLines(first: 100) { nodes { title code } }
    shippingAddress { name company address1 address2 zip city provinceCode country countryCodeV2 }`;
  const read = async () => {
    const response = await fetchWithRetry(endpoint, {method:"POST", headers,
      body:JSON.stringify({query:`query ArrivalShippingAddress($id: ID!) { order(id: $id) { ${fields} } }`,variables:{id}}),
    }, {integration:"shopify_shipping_address_read",attempts:1,timeoutMs:10_000});
    const payload = await response.json();
    const raw = payload?.data?.order;
    if (payload?.errors?.length || !raw || raw.id !== id || !raw.shippingAddress
      || typeof raw.name !== "string" || !raw.name
      || !(raw.note === null || typeof raw.note === "string")
      || !Array.isArray(raw.tags) || !raw.tags.every((tag: unknown) => typeof tag === "string")
      || !Array.isArray(raw.customAttributes) || !raw.customAttributes.every((attribute: JsonRecord) =>
        attribute && typeof attribute.key === "string" && typeof attribute.value === "string")
      || !["name","company","address1","address2","zip","city","provinceCode","country","countryCodeV2"].every(key =>
        Object.hasOwn(raw.shippingAddress,key) && (raw.shippingAddress[key] === null || typeof raw.shippingAddress[key] === "string"))) {
      throw new ArrivalIntegrationError("Aktuelle Lieferadresse ist nicht vollstaendig belegt.", "shipping_address_evidence_missing");
    }
    return raw;
  };
  const raw = await read();
  const order = mapShopifyOrder(raw,config.domain);
  const correction = houseNumberFromAddressSupplement(order?.shippingAddress || null);
  if (!correction) return false;
  if (!order || raw.cancelledAt !== null || !["UNFULFILLED","PARTIALLY_FULFILLED"].includes(raw.displayFulfillmentStatus)
    || assessShopifyAutomationGate(order).blocked || assessDestinationGate(order,null).blocked) {
    throw new ArrivalIntegrationError("Lieferadresse darf fuer diesen Auftrag nicht automatisch korrigiert werden.", "shipping_address_order_held");
  }
  // Reserve the audit evidence (including the original field split) before any
  // provider write. No change to customer master data, billing or other fields.
  await beforeWrite({before:{address1:raw.shippingAddress.address1,address2:raw.shippingAddress.address2},after:correction});
  try {
    // Never retry a mutation after an ambiguous response. Reconcile by reading.
    await fetchWithRetry(endpoint,{method:"POST",headers,body:JSON.stringify({
      query:`mutation ArrivalShippingAddressCorrection($input: OrderInput!) { orderUpdate(input: $input) { order { id } userErrors { field message } } }`,
      variables:{input:{id,shippingAddress:correction}},
    })},{integration:"shopify_shipping_address_correction",attempts:1,timeoutMs:10_000});
  } catch {
    // A timeout can follow a persisted correction. The fresh read below decides.
  }
  const after = await read();
  const expected = {...raw.shippingAddress,...correction};
  if (!Object.keys(expected).every(key => after.shippingAddress[key] === expected[key])
    || after.cancelledAt !== null || !["UNFULFILLED","PARTIALLY_FULFILLED"].includes(after.displayFulfillmentStatus)) {
    throw new ArrivalIntegrationError("Adresskorrektur ist nicht sicher bestaetigt; kein Labelkauf.", "shipping_address_correction_unconfirmed");
  }
  return true;
}

// Fetch by immutable ID, never by a bounded recent-order search or cached snapshot.
export async function fetchShopifyDispatchEvidence(id: string): Promise<ShopifyOrderEvidence> {
  if (!/^gid:\/\/shopify\/Order\/\d+$/.test(id)) throw new ArrivalIntegrationError("Shopify-Bestellkennung fehlt.", "shopify_order_invalid");
  const config = shopifyConfig();
  if (config.domain !== "galaxybuzzdk.myshopify.com") throw new ArrivalIntegrationError("NEONTRIP-Produktionsshop ist nicht konfiguriert.", "shopify_store_mismatch");
  const response = await fetchWithRetry(`https://${config.domain}/admin/api/${config.version}/graphql.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": config.token },
    body: JSON.stringify({ query: `query ArrivalDispatchOrder($id: ID!) {
      order(id: $id) {
        id name displayFinancialStatus note tags customAttributes { key value }
        shippingAddress { name company address1 address2 zip city provinceCode country countryCodeV2 }
        shippingLines(first: 100) { nodes { title code } pageInfo { hasNextPage } }
      }
    }`, variables: { id } }),
  }, { integration: "shopify_dispatch_check", attempts: 1, timeoutMs: 10_000 });
  const payload = await response.json();
  const raw = payload?.data?.order;
  const lines = raw?.shippingLines;
  const validAttributes = Array.isArray(raw?.customAttributes) && raw.customAttributes.every((attribute: JsonRecord) =>
    attribute && typeof attribute.key === "string" && typeof attribute.value === "string");
  if (payload?.errors?.length || !raw || raw.id !== id || typeof raw.name !== "string" || !raw.name
    || typeof raw.displayFinancialStatus !== "string" || !raw.displayFinancialStatus
    || !(raw.note === null || typeof raw.note === "string")
    || !Array.isArray(raw.tags) || !raw.tags.every((tag: unknown) => typeof tag === "string")
    || !validAttributes || !Array.isArray(lines?.nodes) || lines?.pageInfo?.hasNextPage !== false
    || !lines.nodes.every((line: JsonRecord) => line && typeof line.title === "string" && (line.code === null || typeof line.code === "string"))) {
    throw new ArrivalIntegrationError("Aktuelle Shopify-Versandhinweise sind nicht vollstaendig belegt.", "shopify_dispatch_evidence_missing");
  }
  const order = mapShopifyOrder(raw, config.domain);
  if (!order) throw new ArrivalIntegrationError("Shopify-Bestellung fehlt.", "shopify_order_missing");
  return order;
}

function mapShopifyOrder(raw: JsonRecord, shopDomain: string): ShopifyOrderEvidence | null {
  const id = String(raw.id || "");
  const name = String(raw.name || "");
  const numericId = id.match(/^gid:\/\/shopify\/Order\/(\d+)$/)?.[1];
  if (!id || !name || !numericId) return null;
  const customer = raw.customer as JsonRecord | null | undefined;
  const shippingAddress = raw.shippingAddress as JsonRecord | null | undefined;
  const lineItems = ((raw.lineItems as JsonRecord | undefined)?.nodes || []) as JsonRecord[];
  const shippingLines = ((raw.shippingLines as JsonRecord | undefined)?.nodes || []) as JsonRecord[];
  const fulfillments = Array.isArray(raw.fulfillments) ? raw.fulfillments as JsonRecord[] : [];
  const financialStatus = normalizeFinancialStatus(raw.displayFinancialStatus);
  return {
    id,
    name,
    adminUrl: `https://${shopDomain}/admin/orders/${numericId}`,
    customerName: customer ? String(customer.displayName || "").trim() || null : null,
    financialStatus,
    fulfillmentStatus: typeof raw.displayFulfillmentStatus === "string" ? raw.displayFulfillmentStatus : undefined,
    note: String(raw.note || "").trim() || null,
    shippingAddress: shippingAddress ? {
      name: String(shippingAddress.name || "").trim() || null,
      company: String(shippingAddress.company || "").trim() || null,
      address1: String(shippingAddress.address1 || "").trim() || null,
      address2: String(shippingAddress.address2 || "").trim() || null,
      zip: String(shippingAddress.zip || "").trim() || null,
      city: String(shippingAddress.city || "").trim() || null,
      provinceCode: String(shippingAddress.provinceCode || "").trim() || null,
      country: String(shippingAddress.country || "").trim() || null,
      countryCodeV2: String(shippingAddress.countryCodeV2 || "").trim().toUpperCase() || null,
    } : null,
    customAttributes: Array.isArray(raw.customAttributes)
      ? (raw.customAttributes as JsonRecord[]).map((attribute) => ({
        key: String(attribute.key || "").trim(),
        value: String(attribute.value || "").trim(),
      }))
      : [],
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
    lineItems: lineItems.map((item) => ({ ...(typeof item.id === "string" ? { id: item.id } : {}), title: String(item.title || ""), quantity: Number(item.quantity || 0) })),
    shippingLines: shippingLines.map((line) => ({ title: String(line.title || ""), code: String(line.code || "").trim() || null })),
    fulfillments: fulfillments.flatMap((fulfillment) => {
      const trackingInfo = Array.isArray(fulfillment.trackingInfo) ? fulfillment.trackingInfo as JsonRecord[] : [];
      if (!trackingInfo.length) {
        return [{
          id: String(fulfillment.id || ""),
          status: String(fulfillment.status || "").trim() || null,
          trackingCompany: null,
          trackingNumber: null,
          trackingUrl: null,
        }];
      }
      return trackingInfo.map((tracking) => ({
        id: String(fulfillment.id || ""),
        status: String(fulfillment.status || "").trim() || null,
        trackingCompany: String(tracking.company || "").trim() || null,
        trackingNumber: String(tracking.number || "").replace(/\s+/g, "") || null,
        trackingUrl: String(tracking.url || "").trim() || null,
      }));
    }),
  };
}

function normalizeFinancialStatus(value: unknown): ShopifyFinancialStatus {
  const normalized = String(value || "").trim().toLowerCase();
  if ([
    "paid",
    "pending",
    "authorized",
    "partially_paid",
    "partially_refunded",
    "refunded",
    "voided",
    "expired",
  ].includes(normalized)) return normalized as ShopifyFinancialStatus;
  return "unknown";
}

export function customerNameHintsFromCard(card: TrelloCardEvidence) {
  const generic = /^(?:card\s+\d+|led\s+flex|\d+\s+designs?|check\s+info|3d|nonlit|letters?|signs?)$/i;
  const hints = card.name
    .replace(/#NEONT\d+/gi, " ")
    .replace(new RegExp(card.id, "gi"), " ")
    .split("|")
    .map((part) => part.replace(/\b\d+(?:[.,]\d+)?\s*x\s*\d+(?:[.,]\d+)?\s*cm\b/gi, " ").trim())
    .map((part) => part.replace(/\b(check\s+info|\d+\s+designs?|led\s+flex)\b/gi, " ").trim())
    .filter((part) => /[a-zA-ZÀ-ž]{3}/.test(part) && !generic.test(part))
    .filter((part) => !/\b(rgb|red|blue|green|white|orange|yellow|gold|acrylic|outdoor|table|cut|shape|uv|print)\b/i.test(part));
  return [...new Set(hints.map((hint) => hint.replace(/\s+/g, " ").trim()).filter((hint) => normalizeHumanText(hint).length >= 4))];
}

export function createNoopExistingLabelClient(): ArrivalDataClients["existingLabels"] {
  return { async findForOrders() { return new Map(); } };
}

export function createRuntimeClients(): ArrivalDataClients {
  return {
    outlook: createOutlookClient(),
    trello: createTrelloClient(),
    shopify: createShopifyClient(),
    existingLabels: createNoopExistingLabelClient(),
  };
}
