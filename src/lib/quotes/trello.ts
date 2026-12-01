import { setTimeout as delay } from "node:timers/promises";
import type {
  CustomFieldMap,
  TrelloAction,
  TrelloAttachment,
  TrelloCardData,
  TrelloCustomFieldOption,
  TrelloEditableCustomField,
} from "./types";

export type TrelloCustomField = {
  id: string;
  name: string;
  type?: string;
  options?: Array<{
    id: string;
    value?: {
      text?: string;
    };
  }>;
};

type TrelloCustomFieldItem = {
  idCustomField: string;
  idValue?: string;
  value?: {
    text?: string;
    number?: string;
    checked?: string;
    date?: string;
  };
};

export const NO_SIZE_LADDER_TRELLO_LABEL = "Keine Größenleiter";

function normalizeControlLabel(value: unknown) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/g, "ss")
    .toLocaleLowerCase("de-DE")
    .replace(/[‐‑‒–—_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function hasNoSizeLadderLabel(labels: TrelloCardData["labels"]) {
  return (labels || []).some((label) => {
    const normalized = normalizeControlLabel(label?.name);
    return normalized === "keine grossenleiter" || normalized === "keine groessenleiter";
  });
}

function trelloConfig() {
  const key = process.env.TRELLO_API_KEY;
  const token = process.env.TRELLO_TOKEN;
  if (!key || !token) throw new Error("Trello API-Konfiguration fehlt.");
  return { key, token };
}

async function trelloFetch<T>(path: string, signal?: AbortSignal) {
  const { key, token } = trelloConfig();
  const url = new URL(`https://api.trello.com/1${path}`);
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);

  let response: Response | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    response = await fetch(url.toString(), { cache: "no-store", ...(signal ? { signal } : {}) });
    if (response.status !== 429 || attempt === 2) break;

    const retryAfter = Number(response.headers.get("retry-after"));
    const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 750 * (attempt + 1);
    await delay(retryAfterMs, undefined, { signal });
  }

  if (!response) throw new Error("Trello Anfrage fehlgeschlagen: keine Antwort.");
  if (!response.ok) throw new Error(`Trello Anfrage fehlgeschlagen: ${response.status}`);
  return (await response.json()) as T;
}

export type TrelloCardSearchResult = {
  id: string;
  name?: string;
  idBoard?: string;
  url?: string;
};

export type TrelloBoardList = {
  id: string;
  name?: string;
  closed?: boolean;
  pos?: number;
};

export type TrelloListCard = {
  id: string;
  name?: string;
  idBoard?: string;
  idList?: string;
  url?: string;
  shortUrl?: string;
  closed?: boolean;
};

export type TrelloBoardSearchCard = {
  id: string;
  name: string;
  desc: string;
  idBoard: string;
  url: string | null;
  closed: boolean;
  dateLastActivity: string | null;
  customFieldValues: string[];
};

export type CreatedTrelloCard = {
  id: string;
  idBoard?: string;
  name?: string;
  url?: string;
  shortUrl?: string;
};

export type TrelloFailureContextAction = {
  id: string;
  type: string | null;
  date: string | null;
  text: string | null;
  fromListId: string | null;
  fromListName: string | null;
  toListId: string | null;
  toListName: string | null;
};

export type TrelloFailureContextCard = {
  id: string;
  shortLink: string | null;
  name: string | null;
  desc: string | null;
  idBoard: string | null;
  idList: string | null;
  currentListName: string | null;
  url: string | null;
  shortUrl: string | null;
  closed: boolean;
  dateLastActivity: string | null;
  createdAt: string | null;
  customFields: CustomFieldMap;
  attachmentsCount: number;
  labels?: Array<{
    id: string;
    name: string | null;
    color: string | null;
  }>;
};

export type TrelloFailureContext = {
  card: TrelloFailureContextCard;
  actions: TrelloFailureContextAction[];
};

function customFieldValue(item: TrelloCustomFieldItem) {
  const value = item.value || {};
  return value.text ?? value.number ?? value.checked ?? value.date ?? "";
}

function fieldOptions(field: TrelloCustomField): TrelloCustomFieldOption[] {
  return (field.options || [])
    .map((option) => ({
      id: option.id,
      text: String(option.value?.text || "").trim(),
    }))
    .filter((option) => option.text);
}

function editableFieldValue(field: TrelloCustomField, item?: TrelloCustomFieldItem): TrelloEditableCustomField {
  const options = fieldOptions(field);
  if (!item) {
    return {
      id: field.id,
      name: field.name,
      type: field.type || "text",
      value: null,
      displayValue: null,
      options,
    };
  }

  if (field.type === "checkbox") {
    const checked = item.value?.checked === "true";
    return {
      id: field.id,
      name: field.name,
      type: field.type,
      value: checked,
      displayValue: checked ? "Ja" : "Nein",
      options,
    };
  }

  if (field.type === "list") {
    const selected = options.find((option) => option.id === item.idValue) || null;
    return {
      id: field.id,
      name: field.name,
      type: field.type,
      value: item.idValue || null,
      displayValue: selected?.text || null,
      options,
    };
  }

  const raw = item.value?.text ?? item.value?.number ?? item.value?.date ?? null;
  return {
    id: field.id,
    name: field.name,
    type: field.type || "text",
    value: raw,
    displayValue: raw ? String(raw) : null,
    options,
  };
}

function trelloCardCreatedAt(cardId: string) {
  const prefix = String(cardId || "").slice(0, 8);
  if (!/^[0-9a-f]{8}$/i.test(prefix)) return null;
  const timestamp = Number.parseInt(prefix, 16) * 1000;
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function mapFailureContextAction(action: TrelloAction): TrelloFailureContextAction {
  return {
    id: action.id,
    type: action.type || null,
    date: action.date || null,
    text: action.data?.text || null,
    fromListId: action.data?.listBefore?.id || null,
    fromListName: action.data?.listBefore?.name || null,
    toListId: action.data?.listAfter?.id || action.data?.list?.id || null,
    toListName: action.data?.listAfter?.name || action.data?.list?.name || null,
  };
}

export async function getTrelloCard(cardId: string, signal?: AbortSignal): Promise<TrelloCardData> {
  const card = await trelloFetch<{
    id: string;
    closed?: boolean;
    name?: string;
    desc?: string;
    idBoard: string;
    idList?: string;
    labels?: TrelloCardData["labels"];
    customFieldItems?: TrelloCustomFieldItem[];
    attachments?: TrelloAttachment[];
    actions?: TrelloAction[];
  }>(
    `/cards/${encodeURIComponent(cardId)}?fields=id,name,desc,idBoard,idList,labels,closed&labels=all&customFieldItems=true&attachments=true&actions=commentCard&actions_limit=50&action_fields=date,data`, signal,
  );
  const fields = await trelloFetch<TrelloCustomField[]>(
    `/boards/${encodeURIComponent(card.idBoard)}/customFields`, signal,
  );
  const fieldById = new Map(fields.map((field) => [field.id, field]));
  const customFieldItemById = new Map((card.customFieldItems || []).map((item) => [item.idCustomField, item]));
  const customFields: CustomFieldMap = {};

  for (const item of card.customFieldItems || []) {
    const field = fieldById.get(item.idCustomField);
    if (!field) continue;
    // Dropdowns carry only idValue; the board definition owns their text.
    // Preserve the explicit product choice for downstream size/offer grouping.
    customFields[field.name] = field.type === "list"
      ? editableFieldValue(field, item).displayValue || ""
      : customFieldValue(item);
  }

  return {
    id: card.id,
    idBoard: card.idBoard,
    idList: card.idList,
    closed: Boolean(card.closed),
    name: card.name,
    desc: card.desc,
    createdAt: trelloCardCreatedAt(card.id),
    labels: card.labels || [],
    customFields,
    attachments: card.attachments || [],
    actions: card.actions || [],
    editableFields: fields.map((field) => editableFieldValue(field, customFieldItemById.get(field.id))),
  };
}

export async function getTrelloCardVisuals(cardId: string) {
  return trelloFetch<{
    id: string;
    name?: string;
    url?: string;
    attachments?: TrelloAttachment[];
  }>(`/cards/${encodeURIComponent(cardId)}?fields=id,name,url&attachments=true`);
}

export async function getTrelloFailureContext(cardId: string): Promise<TrelloFailureContext> {
  const card = await trelloFetch<{
    id: string;
    idShort?: number;
    shortLink?: string;
    name?: string;
    desc?: string;
    idBoard?: string;
    idList?: string;
    url?: string;
    shortUrl?: string;
    closed?: boolean;
    dateLastActivity?: string;
    customFieldItems?: TrelloCustomFieldItem[];
    attachments?: TrelloAttachment[];
    actions?: TrelloAction[];
    labels?: Array<{
      id: string;
      name?: string | null;
      color?: string | null;
    }>;
  }>(
    `/cards/${encodeURIComponent(cardId)}?fields=id,idShort,shortLink,name,desc,idBoard,idList,url,shortUrl,closed,dateLastActivity&customFieldItems=true&attachments=true&labels=all&actions=updateCard,commentCard,createCard&actions_limit=80&action_fields=id,type,date,data`,
  );
  const fields = card.idBoard
    ? await trelloFetch<TrelloCustomField[]>(`/boards/${encodeURIComponent(card.idBoard)}/customFields`)
    : [];
  const currentList = card.idList
    ? await trelloFetch<{ id: string; name?: string }>(`/lists/${encodeURIComponent(card.idList)}?fields=id,name`).catch(() => null)
    : null;
  const fieldNameById = new Map(fields.map((field) => [field.id, field.name]));
  const customFields: CustomFieldMap = {};

  for (const item of card.customFieldItems || []) {
    const name = fieldNameById.get(item.idCustomField);
    if (name) customFields[name] = customFieldValue(item);
  }

  return {
    card: {
      id: card.id,
      shortLink: card.shortLink || null,
      name: card.name || null,
      desc: card.desc || null,
      idBoard: card.idBoard || null,
      idList: card.idList || null,
      currentListName: currentList?.name || null,
      url: card.url || null,
      shortUrl: card.shortUrl || null,
      closed: Boolean(card.closed),
      dateLastActivity: card.dateLastActivity || null,
      createdAt: trelloCardCreatedAt(card.id),
      customFields,
      attachmentsCount: card.attachments?.length || 0,
      labels: (card.labels || []).map((label) => ({
        id: label.id,
        name: label.name || null,
        color: label.color || null,
      })),
    },
    actions: (card.actions || []).map(mapFailureContextAction),
  };
}

export async function searchTrelloCards(query: string, boardIds: string[] = [], signal?: AbortSignal) {
  const normalizedQuery = String(query || "").trim();
  if (!normalizedQuery) return [] as TrelloCardSearchResult[];

  const search = new URLSearchParams();
  search.set("query", normalizedQuery);
  search.set("modelTypes", "cards");
  search.set("cards_limit", "20");
  search.set("card_fields", "id,name,idBoard,url");
  if (boardIds.length) {
    search.set("idBoards", boardIds.join(","));
  }

  const response = await trelloFetch<{ cards?: TrelloCardSearchResult[] }>(`/search?${search.toString()}`, signal);
  return response.cards || [];
}

export async function getTrelloAttachment(cardId: string, attachmentId: string): Promise<TrelloAttachment> {
  return trelloFetch<TrelloAttachment>(
    `/cards/${encodeURIComponent(cardId)}/attachments/${encodeURIComponent(attachmentId)}?fields=id,name,fileName,url,mimeType,previews`,
  );
}

export async function downloadTrelloAttachment(attachment: TrelloAttachment) {
  const { key, token } = trelloConfig();
  const source = attachment.url;
  if (!source) throw new Error("Trello Attachment URL fehlt.");
  const response = await fetch(source, {
    cache: "no-store",
    headers: {
      Authorization: `OAuth oauth_consumer_key="${key}", oauth_token="${token}"`,
    },
  });
  if (!response.ok) throw new Error(`Trello Attachment Download fehlgeschlagen: ${response.status}`);
  return {
    contentType: response.headers.get("content-type") || attachment.mimeType || "application/octet-stream",
    body: await response.arrayBuffer(),
  };
}

export async function updateTrelloCustomField(params: {
  cardId: string;
  fieldId: string;
  type: string;
  value: string | boolean | null;
}) {
  const { cardId, fieldId, type, value } = params;

  const payload: Record<string, unknown> = {};
  if (type === "list") {
    payload.idValue = value ? String(value) : "";
  } else if (type === "checkbox") {
    payload.value = { checked: value ? "true" : "false" };
  } else if (type === "number") {
    payload.value = value === null || value === "" ? "" : { number: String(value) };
  } else if (type === "date") {
    payload.value = value ? { date: String(value) } : "";
  } else {
    payload.value = value ? { text: String(value) } : "";
  }

  const { key, token } = trelloConfig();
  const url = new URL(
    `https://api.trello.com/1/cards/${encodeURIComponent(cardId)}/customField/${encodeURIComponent(fieldId)}/item`,
  );
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);

  const response = await fetch(url.toString(), {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Custom Field Update fehlgeschlagen: ${response.status}`);
  }
}

export async function createTrelloBoardCustomField(input: {
  boardId: string;
  name: string;
  type: "text" | "number" | "checkbox" | "date" | "list";
  pos?: string | number;
  displayCardFront?: boolean;
}) {
  const { key, token } = trelloConfig();
  const url = new URL("https://api.trello.com/1/customFields");
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);

  const response = await fetch(url.toString(), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      idModel: input.boardId,
      modelType: "board",
      name: input.name,
      type: input.type,
      pos: input.pos ?? "bottom",
      display_cardFront: input.displayCardFront ?? false,
    }),
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Custom Field konnte nicht erstellt werden: ${response.status}`);
  }

  return (await response.json()) as TrelloCustomField;
}

export async function createTrelloCard(input: {
  listId: string;
  name: string;
  desc?: string | null;
}) {
  const { key, token } = trelloConfig();
  const url = new URL("https://api.trello.com/1/cards");
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  url.searchParams.set("idList", input.listId);
  url.searchParams.set("name", input.name);
  if (input.desc) url.searchParams.set("desc", input.desc);

  const response = await fetch(url.toString(), {
    method: "POST",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Karte konnte nicht erstellt werden: ${response.status}`);
  }

  return (await response.json()) as CreatedTrelloCard;
}

export async function copyTrelloCard(input: {
  sourceCardId: string;
  listId: string;
  name?: string | null;
  desc?: string | null;
  keepFromSource?: "all" | string;
}) {
  const { key, token } = trelloConfig();
  const url = new URL("https://api.trello.com/1/cards");
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  url.searchParams.set("idList", input.listId);
  url.searchParams.set("idCardSource", input.sourceCardId);
  url.searchParams.set("keepFromSource", input.keepFromSource || "all");
  if (input.name !== undefined && input.name !== null) url.searchParams.set("name", input.name);
  if (input.desc !== undefined && input.desc !== null) url.searchParams.set("desc", input.desc);

  const response = await fetch(url.toString(), {
    method: "POST",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Karte konnte nicht kopiert werden: ${response.status}`);
  }

  return (await response.json()) as CreatedTrelloCard;
}

export async function archiveTrelloCard(cardId: string) {
  const { key, token } = trelloConfig();
  const url = new URL(`https://api.trello.com/1/cards/${encodeURIComponent(cardId)}`);
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  url.searchParams.set("closed", "true");

  const response = await fetch(url.toString(), {
    method: "PUT",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Karten-Rollback fehlgeschlagen: ${response.status}`);
  }
}

export async function addTrelloCardAttachment(input: {
  cardId: string;
  url?: string;
  file?: { bytes: Uint8Array; contentType: string; fileName: string };
  name?: string | null;
  setCover?: boolean;
}) {
  const { key, token } = trelloConfig();
  const sourceUrl = String(input.url || "").trim();
  if (!sourceUrl && !input.file) throw new Error("Trello Attachment URL oder Datei fehlt.");

  const url = new URL(`https://api.trello.com/1/cards/${encodeURIComponent(input.cardId)}/attachments`);
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  if (!input.file) url.searchParams.set("url", sourceUrl);
  if (input.name) url.searchParams.set("name", input.name);
  if (input.setCover !== undefined) url.searchParams.set("setCover", String(input.setCover));

  const form = input.file ? new FormData() : undefined;
  if (form && input.file) form.append("file", new Blob([Buffer.from(input.file.bytes)], { type: input.file.contentType }), input.file.fileName);
  const response = await fetch(url.toString(), {
    method: "POST",
    body: form,
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });

  if (!response.ok) {
    throw new Error(`Trello Attachment konnte nicht angehaengt werden: ${response.status}`);
  }

  return (await response.json()) as TrelloAttachment;
}

export async function deleteTrelloCardAttachment(input: {
  cardId: string;
  attachmentId: string;
}) {
  const { key, token } = trelloConfig();
  const url = new URL(
    `https://api.trello.com/1/cards/${encodeURIComponent(input.cardId)}/attachments/${encodeURIComponent(input.attachmentId)}`,
  );
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);

  const response = await fetch(url.toString(), {
    method: "DELETE",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Attachment konnte nicht entfernt werden: ${response.status}`);
  }
}

export async function renameTrelloCardAttachment(input: {
  cardId: string;
  attachmentId: string;
  name: string;
}) {
  const { key, token } = trelloConfig();
  const nextName = String(input.name || "").trim();
  if (!nextName) throw new Error("Trello Attachment-Name fehlt.");

  const url = new URL(
    `https://api.trello.com/1/cards/${encodeURIComponent(input.cardId)}/attachments/${encodeURIComponent(input.attachmentId)}`,
  );
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  url.searchParams.set("name", nextName);

  const response = await fetch(url.toString(), {
    method: "PUT",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Attachment konnte nicht umbenannt werden: ${response.status}`);
  }

  return (await response.json()) as TrelloAttachment;
}

export async function addTrelloCardComment(input: {
  cardId: string;
  text: string;
}) {
  const { key, token } = trelloConfig();
  const text = String(input.text || "").trim();
  if (!text) return null;

  const url = new URL(`https://api.trello.com/1/cards/${encodeURIComponent(input.cardId)}/actions/comments`);
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  url.searchParams.set("text", text);

  const response = await fetch(url.toString(), {
    method: "POST",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Kommentar konnte nicht erstellt werden: ${response.status}`);
  }

  return (await response.json()) as { id: string };
}

export type TrelloBoardLabel = {
  id: string;
  name?: string | null;
  color?: string | null;
};

export async function getTrelloBoardLabels(boardId: string) {
  return trelloFetch<TrelloBoardLabel[]>(
    `/boards/${encodeURIComponent(boardId)}/labels?fields=id,name,color&limit=1000`,
  );
}

export async function addTrelloCardLabel(input: {
  cardId: string;
  labelId: string;
}) {
  const { key, token } = trelloConfig();
  const url = new URL(`https://api.trello.com/1/cards/${encodeURIComponent(input.cardId)}/idLabels`);
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  url.searchParams.set("value", input.labelId);

  const response = await fetch(url.toString(), {
    method: "POST",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Label konnte nicht gesetzt werden: ${response.status}`);
  }

  return (await response.json().catch(() => ({}))) as { id?: string };
}

export async function getTrelloBoardCustomFields(boardId: string, signal?: AbortSignal) {
  return trelloFetch<TrelloCustomField[]>(`/boards/${encodeURIComponent(boardId)}/customFields`, signal);
}

function customFieldNameKey(name: string) {
  return name.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

export async function findTrelloCustomFieldByName(boardId: string, names: string[]) {
  const wanted = new Set(names.map((name) => name.trim().toLowerCase()).filter(Boolean));
  const wantedKeys = new Set(names.map(customFieldNameKey).filter(Boolean));
  const fields = await getTrelloBoardCustomFields(boardId);
  return (
    fields.find((field) => wanted.has(String(field.name || "").trim().toLowerCase())) ||
    fields.find((field) => wantedKeys.has(customFieldNameKey(String(field.name || "")))) ||
    null
  );
}

export async function getTrelloBoardLists(boardId: string) {
  const lists = await trelloFetch<TrelloBoardList[]>(
    `/boards/${encodeURIComponent(boardId)}/lists?fields=id,name,closed,pos`,
  );
  return (lists || []).filter((list) => !list.closed);
}

export async function getTrelloBoardSearchCards(boardId: string, signal?: AbortSignal): Promise<TrelloBoardSearchCard[]> {
  const [cards, fields] = await Promise.all([
    trelloFetch<Array<{
      id: string;
      name?: string;
      desc?: string;
      idBoard?: string;
      url?: string;
      shortUrl?: string;
      closed?: boolean;
      dateLastActivity?: string;
      customFieldItems?: TrelloCustomFieldItem[];
    }>>(
      `/boards/${encodeURIComponent(boardId)}/cards/open?fields=id,name,desc,idBoard,url,shortUrl,closed,dateLastActivity&customFieldItems=true&limit=1000`, signal,
    ),
    getTrelloBoardCustomFields(boardId, signal),
  ]);
  const fieldsById = new Map(fields.map((field) => [field.id, field]));

  return (cards || [])
    .filter((card) => !card.closed && card.idBoard === boardId)
    .map((card) => ({
      id: card.id,
      name: String(card.name || ""),
      desc: String(card.desc || ""),
      idBoard: String(card.idBoard || ""),
      url: card.url || card.shortUrl || null,
      closed: Boolean(card.closed),
      dateLastActivity: card.dateLastActivity || null,
      customFieldValues: (card.customFieldItems || []).map((item) => {
        const field = fieldsById.get(item.idCustomField);
        if (item.idValue) {
          return fieldOptions(field || { id: item.idCustomField, name: "" })
            .find((option) => option.id === item.idValue)?.text || "";
        }
        return customFieldValue(item);
      }).filter(Boolean),
    }));
}

export async function getTrelloList(listId: string) {
  return trelloFetch<TrelloBoardList>(
    `/lists/${encodeURIComponent(listId)}?fields=id,name,closed,pos`,
  );
}

export async function getTrelloListCards(listId: string) {
  const cards = await trelloFetch<TrelloListCard[]>(
    `/lists/${encodeURIComponent(listId)}/cards?fields=id,name,idBoard,idList,url,shortUrl,closed`,
  );
  return (cards || []).filter((card) => !card.closed);
}

export async function updateTrelloCard(
  cardId: string,
  patch: {
    name?: string | null;
    desc?: string | null;
    idAttachmentCover?: string;
    idList?: string;
    pos?: "top";
  },
) {
  const { key, token } = trelloConfig();
  const url = new URL(`https://api.trello.com/1/cards/${encodeURIComponent(cardId)}`);
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);

  if (patch.name !== undefined) {
    url.searchParams.set("name", patch.name || "");
  }
  if (patch.desc !== undefined) {
    url.searchParams.set("desc", patch.desc || "");
  }
  if (patch.idAttachmentCover !== undefined) url.searchParams.set("idAttachmentCover", patch.idAttachmentCover);
  if (patch.idList !== undefined) url.searchParams.set("idList", patch.idList);
  if (patch.pos !== undefined) url.searchParams.set("pos", patch.pos);

  const response = await fetch(url.toString(), {
    method: "PUT",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Karten-Update fehlgeschlagen: ${response.status}`);
  }
}

export type ProductionTrelloCard = {
  id: string; idBoard: string; idList: string; name: string; desc: string;
  pos: number; closed: boolean; idAttachmentCover: string | null;
  attachments: Array<TrelloAttachment & { bytes?: number; isUpload?: boolean; date?: string }>;
};

export async function readProductionTrelloCard(cardId: string, signal?: AbortSignal): Promise<ProductionTrelloCard> {
  return trelloFetch<ProductionTrelloCard>(
    `/cards/${encodeURIComponent(cardId)}?fields=id,idBoard,idList,name,desc,pos,closed,idAttachmentCover&attachments=true&attachment_fields=id,name,fileName,url,mimeType,previews,bytes,isUpload,date`, signal,
  );
}

export async function readProductionListCards(listId: string) {
  return trelloFetch<Array<{ id: string; pos: number }>>(`/lists/${encodeURIComponent(listId)}/cards?fields=id,pos`);
}

/** Only a real uploaded Trello file; arbitrary attachment links never receive credentials. */
export async function downloadProductionAttachment(cardId: string, attachment: ProductionTrelloCard["attachments"][number], fetcher: typeof fetch = fetch) {
  if (!attachment.isUpload || !attachment.url || !/^[a-f0-9]{24}$/i.test(cardId) || !/^[a-f0-9]{24}$/i.test(attachment.id)) {
    throw new Error("Dieser Anhang ist keine sicher herunterladbare Trello-Datei. Bitte behalten.");
  }
  const { key, token } = trelloConfig();
  const name = attachment.fileName || attachment.name || "attachment";
  const endpoint = `https://api.trello.com/1/cards/${cardId}/attachments/${attachment.id}/download/${encodeURIComponent(name)}`;
  const response = await fetcher(endpoint, {
    headers: { Authorization: `OAuth oauth_consumer_key="${key}", oauth_token="${token}"` },
    cache: "no-store", signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Trello-Datei konnte nicht gesichert werden (HTTP ${response.status}).`);
  const { readBoundedResponseBytes } = await import("@/lib/ops/arrival-labels/printing");
  const bytes = await readBoundedResponseBytes(response, 25 * 1024 * 1024);
  if (attachment.bytes && attachment.bytes !== bytes.byteLength) throw new Error("Dateigröße stimmt nicht mit Trello überein.");
  return { bytes, contentType: response.headers.get("content-type")?.split(";")[0] || attachment.mimeType || "application/octet-stream" };
}

export async function moveTrelloCardToList(cardId: string, listId: string) {
  const { key, token } = trelloConfig();
  const url = new URL(`https://api.trello.com/1/cards/${encodeURIComponent(cardId)}`);
  url.searchParams.set("key", key);
  url.searchParams.set("token", token);
  url.searchParams.set("idList", listId);

  const response = await fetch(url.toString(), {
    method: "PUT",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Trello Kartenverschiebung fehlgeschlagen: ${response.status}`);
  }
}

export async function getTrelloCardLocation(cardId:string):Promise<{idBoard:string;url:string}> {
 if(!/^[a-zA-Z0-9]{8,24}$/.test(cardId))throw new Error("invalid_card_id");
 const {key,token}=trelloConfig();
 const url=new URL("https://api.trello.com/1/cards/"+cardId);
 url.search=new URLSearchParams({key,token,fields:"idBoard,url"}).toString();
 const response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(4000),redirect:"error"});
 if(!response.ok)throw new Error("trello_card_unavailable");
 return response.json();
}
