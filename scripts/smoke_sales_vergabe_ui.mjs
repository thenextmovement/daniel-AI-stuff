import { chromium } from "playwright";
import { readFileSync } from "node:fs";

const now = "2026-06-15T10:00:00.000Z";

function baseUrl() {
  return String(process.env.SALES_VERGABE_UI_BASE_URL || process.argv[2] || "http://127.0.0.1:3107")
    .trim()
    .replace(/\/+$/, "");
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

function sale(overrides = {}) {
  const id = overrides.id || "sale-paid";
  return {
    id,
    saleKey: id,
    source: "qa",
    shopifyOrderId: `gid://shopify/Order/${id}`,
    shopifyOrderName: overrides.shopifyOrderName || `#QA-${id}`,
    shopifyOrderUrl: "https://admin.shopify.com/store/neontrip/orders/1",
    paymentLink: "https://pay.example/checkout",
    shopifyPaymentStatus: overrides.shopifyPaymentStatus || "paid",
    paymentDecisionStatus: overrides.paymentDecisionStatus || "paid_confirmed",
    paymentDueAt: null,
    lastPaymentReminderAt: null,
    paymentReminderCount: 0,
    offerId: "offer_qa",
    offerNumber: overrides.offerNumber || "NT-QA",
    documentReference: "DOC-QA",
    offerPublicUrl: "https://angebote.example/v/qa",
    finalPdfUrl: "https://angebote.example/qa.pdf",
    trelloCardId: "trello-source",
    sourceTrelloCardUrl: "https://trello.com/c/sourceqa",
    quentinTrelloBoardUrl: "https://trello.com/b/9QNAfkv4/quentin-neon-signs",
    quentinTrelloSearchUrl: "https://trello.com/search?q=%23QA%20board%3A62bae9b97705e7419ed64593",
    requestId: "request_qa",
    customerName: overrides.customerName || "QA Kunde",
    customerEmail: overrides.customerEmail || "qa@example.test",
    customerPhone: "+49 30 123",
    customerCompany: "QA GmbH",
    currency: "EUR",
    subtotalPrice: 420,
    totalPrice: 499,
    customerDueDate: "2026-06-20",
    supplierDueDate: overrides.supplierDueDate || "2026-06-18",
    dueDateSource: "customer",
    dueDateNote: null,
    recommendedSupplier: overrides.recommendedSupplier || "said",
    recommendationReasons: ["QA Regel"],
    assignedSupplier: overrides.assignedSupplier || null,
    specialSupplierName: overrides.specialSupplierName || null,
    assignmentStatus: overrides.assignmentStatus || "ready_to_assign",
    assignmentNote: null,
    assignedAt: null,
    assignedBy: null,
    productionConfirmedAt: null,
    productionConfirmedBy: null,
    manualShopifySupplierTagConfirmedAt: null,
    shopifyTagSyncStatus: overrides.shopifyTagSyncStatus || "not_started",
    shopifyTagValue: null,
    shopifyTagSyncedAt: null,
    shopifyTagError: overrides.shopifyTagError || null,
    trelloProjectionStatus: overrides.trelloProjectionStatus || "not_started",
    supplierTrelloCardId: null,
    supplierTrelloCardUrl: "https://trello.com/c/qa",
    trelloProjectionError: overrides.trelloProjectionError || null,
    taskSyncStatus: overrides.taskSyncStatus || "not_started",
    activeTaskId: null,
    taskSyncError: overrides.taskSyncError || null,
    productSummary: overrides.productSummary || "LED Neon Sign 120cm, Outdoor, warmweiss",
    primaryImageUrl: null,
    rushOrder: Boolean(overrides.rushOrder),
    rushOrderDetails: null,
    createdAt: now,
    updatedAt: now,
    items: [
      {
        id: `${id}-item`,
        saleId: id,
        lineItemKey: `${id}-line`,
        title: "LED Neon Sign",
        sku: "QA-LED",
        variantTitle: "120cm",
        description: "Freigegebene Kundenauswahl aus dem Angebots-Snapshot.",
        selectionDetails: ["Bereich: LED Neon", "Groesse: 120cm", "Farbe: warmweiss"],
        quantity: 1,
        productType: "LED Neon",
        imageUrl: null,
        requiresQuentin: false,
        ruleReasons: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    latestEvent: null,
    orderConfirmationEmail: null,
    postOrderReview: { status: "none", expiresAt: null, message: null },
    priorPaidCustomer: {
      hasPriorPaidOrder: false,
      paidOrderCount: 0,
      lastPaidAt: null,
      lastPaidOrderName: null,
      lastPaidOrderUrl: null,
      matchBasis: null,
    },
    ...overrides,
  };
}

const savedAssignmentNote = "Keep the white backplate. Supply longer standoffs so the transformer can be concealed behind it.\nCheck the required length and feasibility against the actual transformer dimensions before production.";
const paidSale = sale({ id: "sale-paid", offerNumber: "NT-PAID", customerName: "Bezahlter Kunde", assignmentNote: savedAssignmentNote });
paidSale.items.push({ ...paidSale.items[0], id: "paid-wall-mount", title: "Wandmontage-Set", productType: "Zusatzoptionen", selectionDetails: [] });
const configuratorSale = sale({
  id: "sale-configurator",
  offerNumber: "NT-CONFIGURATOR",
  customerName: "Konfigurator Sale",
  totalPrice: 1200,
  trelloCardId: null,
  sourceTrelloCardUrl: null,
  supplierTrelloCardId: null,
  supplierTrelloCardUrl: null,
  requestId: "nerdy-request-configurator",
  productSummary: "Neon Schriftzug Konfigurator",
  recommendedSupplier: "said",
  items: [
    {
      ...sale().items[0],
      id: "sale-configurator-item",
      saleId: "sale-configurator",
      lineItemKey: "sale-configurator-line",
      title: "Neon Schriftzug Konfigurator",
      sku: "Default_cpc_QA",
      quantity: 2,
      selectionDetails: ["Product Type: LED Neon Flex", "Color: Warm white", "Use: Indoor", "Wall mount: NO", "Hanging set: YES ❗"],
    },
  ],
});
const unpaidSale = sale({
  id: "sale-unpaid",
  offerNumber: "NT-UNPAID",
  customerName: "Offene Zahlung",
  customerEmail: "offen@example.test",
  shopifyPaymentStatus: "pending",
  paymentDecisionStatus: "pending",
  assignmentStatus: "payment_open",
  recommendedSupplier: "quentin",
});
const specialSale = sale({
  id: "sale-special",
  offerNumber: "NT-SPECIAL",
  customerName: "Sonder Supplier",
  recommendedSupplier: "special",
  specialSupplierName: "Laser Studio",
});
const rushSale = sale({
  id: "sale-rush",
  offerNumber: "NT-RUSH",
  customerName: "Express Kunde",
  productSummary: "Priorisierte Produktion 12 Tage",
  rushOrder: true,
  rushOrderDetails: { label: "Express", serviceDays: 12, orderedAt: now, deliveryDate: "2026-06-27" },
});
const openReviewSale = sale({
  id: "sale-open-review",
  offerNumber: "NT-OPEN-REVIEW",
  customerName: "24h Fenster",
  postOrderReview: {
    status: "open",
    signedAt: "2026-06-15T09:00:00.000Z",
    expiresAt: "2099-06-16T09:00:00.000Z",
    message: null,
    changeRequestedAt: null,
  },
});
const syncFailedSale = sale({
  id: "sale-sync-failed",
  offerNumber: "NT-SYNC",
  customerName: "Sync Fehler",
  assignmentStatus: "assigned",
  assignedSupplier: "said",
  shopifyTagSyncStatus: "failed",
  trelloProjectionStatus: "synced",
  taskSyncStatus: "failed",
  shopifyTagError: "tag failed",
  taskSyncError: "task failed",
});

const board = {
  items: [paidSale, configuratorSale, unpaidSale, specialSale, rushSale, openReviewSale, syncFailedSale],
  counts: {
    total: 7,
    paidUnassigned: 5,
    readyToAssign: 5,
    paymentOpen: 1,
    assigned: 1,
    dueSoon: 4,
    overdue: 0,
    rushOrders: 1,
    missingPaymentLinks: 0,
    quentinRecommended: 1,
    saidRecommended: 4,
    syncIssues: 1,
  },
  diagnostics: {
    ready: true,
    missing: [],
    items: [
      { key: "supabase", status: "ok", label: "Supabase", detail: "QA mock" },
      { key: "shopify", status: "ok", label: "Shopify", detail: "QA mock" },
      { key: "trello", status: "ok", label: "Trello", detail: "QA mock" },
      { key: "tasks", status: "ok", label: "Aufgaben", detail: "QA mock" },
    ],
  },
};

const institutionMarker = { domain: "verwaltung.uni-koeln.de", institution: "Universität zu Köln", matchBasis: "known_domain" };
const institutionSale = sale({ id: "sale-institution", customerEmail: "qa@verwaltung.uni-koeln.de", shopifyPaymentStatus: "pending", paymentDecisionStatus: "wait_for_payment", assignmentStatus: "payment_open", publicInstitution: institutionMarker });
const institutionCandidate = sale({ id: "sale-institution-candidate", shopifyPaymentStatus: "pending", paymentDecisionStatus: "pending", assignmentStatus: "payment_open", publicInstitution: { domain: "uni-beispiel.de", institution: "Mögliche Hochschule", matchBasis: "domain_pattern" } });
const institutionChange = sale({ ...institutionSale, id: "sale-institution-change", shopifyOrderName: "#QA-sale-institution-change", paymentDecisionStatus: "pending", postOrderReview: { status: "change_requested", message: "Design ändern", expiresAt: null } });
const institutionPaid = sale({ id: "sale-institution-paid", publicInstitution: institutionMarker });
const institutionAssigned = sale({ ...institutionSale, id: "sale-institution-assigned", shopifyOrderName: "#QA-sale-institution-assigned", assignedSupplier: "quentin", assignmentStatus: "assigned" });
board.items.push(institutionSale, institutionCandidate, institutionChange, institutionPaid, institutionAssigned);
board.items.push(sale({
  id: "sale-accessories-only",
  items: [{ ...sale().items[0], id: "accessory-hanging", title: "Drahtseil-Abhängeset", productType: null, selectionDetails: [] }],
}));
board.counts.total = board.items.length;

const taskPayload = {
  ok: true,
  tasks: [
    {
      id: "task-qa",
      sourceApp: "supplier_sales",
      sourceRef: "sale-unpaid",
      title: "QA Aufgabe pruefen",
      description: "Mock-Aufgabe",
      customerName: "Offene Zahlung",
      requestId: "request_qa",
      offerId: null,
      priority: "urgent",
      status: "open",
      assigneeLabel: "",
      dueAt: "2026-06-15T08:00:00.000Z",
      createdBy: "qa",
      completedAt: null,
      createdAt: now,
      updatedAt: now,
      metadata: {},
    },
  ],
};

function supplierSalesScopeResponse(page, scope) {
  return page.waitForResponse((response) => {
    if (!response.url().includes("/api/ops/supplier-sales")) return false;
    if (response.request().method() !== "GET") return false;
    return new URL(response.url()).searchParams.get("scope") === scope;
  });
}

function setupRoutes(page, posts) {
  return Promise.all([
    page.route("**/api/ops/tasks?**", async (route) => {
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(taskPayload) });
    }),
    page.route("**/api/ops/tasks/*", async (route) => {
      posts.push({ url: route.request().url(), method: route.request().method(), body: route.request().postDataJSON() });
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, task: { ...taskPayload.tasks[0], status: "done" } }),
      });
    }),
    page.route("**/api/ops/supplier-sales**", async (route) => {
      const request = route.request();
      if (request.method() !== "POST") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, board }) });
        return;
      }

      const body = request.postDataJSON();
      posts.push({ url: request.url(), method: request.method(), body });
      if (body.action === "create_deadline_tasks") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            board,
            deadlineTasks: { checked: 4, created: 1, skipped: 3, failed: 0, taskIds: ["task-new"], errors: [] },
          }),
        });
        return;
      }
      if (body.action === "diagnose_sales_flow") {
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ok: true,
            board,
            liveCheck: {
              status: "warning",
              checkedAt: now,
              offersFeed: { configured: true, checked: 2, failed: 0, warnings: [], errors: [] },
              latestCompletedOffers: [
                {
                  offerId: "offer-live-1",
                  offerNumber: "NT-LIVE-1",
                  documentReference: "AN-LIVE-1",
                  status: "COMPLETED",
                  acceptedAt: now,
                  updatedAt: now,
                  inVergabe: true,
                  supplierSale: {
                    saleId: "sale-paid",
                    source: "offers",
                    createdAt: now,
                    updatedAt: now,
                    assignmentStatus: "assigned",
                    shopifyTagSyncStatus: "synced",
                    shopifyOrderName: "#QA-sale-paid",
                  },
                },
                {
                  offerId: "offer-live-2",
                  offerNumber: "NT-LIVE-2",
                  documentReference: "AN-LIVE-2",
                  status: "COMPLETED",
                  acceptedAt: now,
                  updatedAt: now,
                  inVergabe: false,
                  supplierSale: null,
                },
              ],
              latestVergabeSales: [
                {
                  saleId: "sale-paid",
                  offerId: "offer-live-1",
                  offerNumber: "NT-LIVE-1",
                  documentReference: "AN-LIVE-1",
                  source: "offers",
                  createdAt: now,
                  updatedAt: now,
                  assignmentStatus: "assigned",
                  shopifyTagSyncStatus: "synced",
                  shopifyOrderName: "#QA-sale-paid",
                },
              ],
              missingOfferIds: ["offer-live-2"],
              sortCheck: {
                order: "created_at.desc,updated_at.desc",
                latestCompletedOfferId: "offer-live-1",
                newestVergabeOfferId: "offer-live-1",
                latestCompletedOfferInTopVergabe: true,
              },
            },
          }),
        });
        return;
      }

      const source = board.items.find((item) => item.id === body.saleId) || paidSale;
      const updatedSale = {
        ...source,
        assignedSupplier: body.supplier || source.assignedSupplier,
        assignmentStatus: body.action === "assign_supplier" ? "assigned" : source.assignmentStatus,
        paymentDecisionStatus: body.paymentDecisionStatus || source.paymentDecisionStatus,
        shopifyTagSyncStatus: body.action === "assign_supplier" ? "pending" : source.shopifyTagSyncStatus,
        trelloProjectionStatus: body.action === "assign_supplier" ? "synced" : source.trelloProjectionStatus,
        taskSyncStatus: body.action === "assign_supplier" ? "synced" : source.taskSyncStatus,
        orderConfirmationEmail: body.action === "send_order_confirmation_email"
          ? {
              status: "sent",
              recipientEmail: source.customerEmail,
              requestedAt: now,
              sentAt: now,
              requestedBy: body.operatorName || "QA",
              providerMessageId: "qa-outlook-message",
              error: null,
            }
          : source.orderConfirmationEmail || null,
      };
      // This scenario verifies the post-action GET, so its fixture must persist
      // the assignment rather than returning the original unpaid board again.
      if (source.publicInstitution && body.action === "assign_supplier") {
        board.items = board.items.map((item) => item.id === source.id ? updatedSale : item);
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          board,
          sale: updatedSale,
          orderConfirmationEmail: body.action === "send_order_confirmation_email"
            ? { status: "sent", recipientEmail: source.customerEmail, providerMessageId: "qa-outlook-message", error: null }
            : undefined,
        }),
      });
    }),
  ]);
}

function dialogHandler(dialogs, action, accept) {
  return async (dialog) => {
    dialogs.push({ action, message: dialog.message() });
    if (accept) await dialog.accept();
    else await dialog.dismiss();
  };
}

async function main() {
  const target = baseUrl();
  const browser = await chromium.launch({ headless: true });
  try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const posts = [];
  const dialogs = [];
  const pageErrors = [];
  const consoleErrors = [];

  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (msg) => {
    if (["error", "warning"].includes(msg.type())) consoleErrors.push(`${msg.type()}: ${msg.text()}`);
  });
  await setupRoutes(page, posts);

  await page.goto(`${target}/ops/sales-vergabe`, { waitUntil: "domcontentloaded" });
  await page.getByRole("heading", { name: "#QA-sale-unpaid" }).waitFor({ timeout: 10_000 });
  await page.getByText("Bezahlt offen").waitFor({ timeout: 10_000 });
  await page.getByText("Bezahlt - sofort vergeben").first().waitFor({ timeout: 10_000 });

  await Promise.all([
    supplierSalesScopeResponse(page, "ready"),
    page.getByRole("button", { name: "Bereite Sales anzeigen" }).click(),
  ]);
  await Promise.all([
    supplierSalesScopeResponse(page, "payment"),
    page.getByRole("button", { name: "Offene Zahlungen anzeigen" }).click(),
  ]);
  await Promise.all([
    supplierSalesScopeResponse(page, "assigned"),
    page.getByRole("button", { name: "Vergebene Sales anzeigen" }).click(),
  ]);
  await Promise.all([
    supplierSalesScopeResponse(page, "deadline"),
    page.getByRole("button", { name: "Deadline Sales anzeigen" }).click(),
  ]);
  await Promise.all([
    page.waitForResponse((response) => {
      if (!response.url().includes("/api/ops/supplier-sales")) return false;
      if (response.request().method() !== "GET") return false;
      return new URL(response.url()).searchParams.get("urgency") === "rush";
    }),
    page.getByRole("button", { name: "Eil- und Express-Auftraege anzeigen" }).click(),
  ]);
  await page.getByRole("heading", { name: "#QA-sale-rush" }).waitFor({ timeout: 10_000 });
  assert(await page.locator("article").filter({ hasText: "#QA-sale-rush" }).getByText("Express · 12 Tage", { exact: true }).isVisible(), "Gewählte priorisierte Lieferung zeigt Express und 12 Tage nicht an");
  await page.getByLabel("Dringlichkeit filtern").selectOption("all");

  await page.getByLabel("Sales suchen").fill("#QA-sale-paid");
  await page.keyboard.press("Enter");
  await Promise.all([
    supplierSalesScopeResponse(page, "sync"),
    page.getByLabel("Bereich filtern").selectOption("sync"),
  ]);
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/api/ops/supplier-sales") && new URL(response.url()).searchParams.get("supplier") === "quentin"),
    page.getByLabel("Supplier filtern").selectOption("quentin"),
  ]);
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/api/ops/supplier-sales") && new URL(response.url()).searchParams.get("payment") === "unpaid"),
    page.getByLabel("Zahlungsstatus filtern").selectOption("unpaid"),
  ]);
  await page.getByRole("heading", { name: "#QA-sale-unpaid" }).waitFor({ timeout: 10_000 });

  const paidCard = page.locator("article").filter({ hasText: "#QA-sale-paid" });
  const configuratorCard = page.locator("article").filter({ hasText: "#QA-sale-configurator" });
  const unpaidCard = page.locator("article").filter({ hasText: "#QA-sale-unpaid" });
  const specialCard = page.locator("article").filter({ hasText: "#QA-sale-special" });
  const openReviewCard = page.locator("article").filter({ hasText: "#QA-sale-open-review" });

  assert(await paidCard.count() === 1, "paid sale card fehlt");
  assert(await configuratorCard.count() === 1, "configurator sale card fehlt");
  assert(await unpaidCard.count() === 1, "unpaid sale card fehlt");
  assert(await specialCard.count() === 1, "special sale card fehlt");
  assert(await openReviewCard.count() === 1, "open-review sale card fehlt");
  const assignmentNotice = paidCard.getByRole("note", { name: "Gespeicherter Vergabehinweis" });
  assert(await assignmentNotice.isVisible(), "Gespeicherter Vergabehinweis fehlt direkt an der Sale");
  assert((await assignmentNotice.innerText()).includes(savedAssignmentNote), "Vergabehinweis ist unvollständig");
  assert(await paidCard.getByLabel("Additional Information (English)").inputValue() === savedAssignmentNote, "Gespeicherter Hinweis fehlt im Vergabefeld");
  assert(await unpaidCard.getByRole("note", { name: "Gespeicherter Vergabehinweis" }).count() === 0, "Hinweis wird auf eine fremde Sale übertragen");
  await page.reload({ waitUntil: "domcontentloaded" });
  await assignmentNotice.waitFor();
  assert(await paidCard.getByLabel("Additional Information (English)").inputValue() === savedAssignmentNote, "Hinweis geht beim Neuladen verloren");
  if (process.env.SALES_VERGABE_UI_NOTE_SCREENSHOT) {
    await assignmentNotice.screenshot({ path: process.env.SALES_VERGABE_UI_NOTE_SCREENSHOT });
  }
  assert(await openReviewCard.getByRole("button", { name: "Vergabe prüfen" }).isEnabled(), "Vergeben darf bei offenem 24h-Fenster nicht disabled sein");
  const mountingNotice = (card) => card.getByRole("note", { name: "Montage und Bohrungen mit dem Kunden klären" });
  const hangingNotice = mountingNotice(configuratorCard);
  assert(await hangingNotice.isVisible(), "Montagehinweis fehlt ohne gewähltes Wandmontageset");
  assert(await hangingNotice.getByText(/ausschließlich Bohrungen am oberen Rand/).isVisible(), "Rückfrage zum Abhängeset fehlt");
  assert(await mountingNotice(paidCard).count() === 0, "Montagehinweis erscheint trotz Wandmontageset");
  assert(await mountingNotice(openReviewCard).isVisible(), "Allgemeiner Montagehinweis ohne Montageset fehlt");
  assert(await mountingNotice(openReviewCard).getByText(/Drahtseil-Abhängeset ausgewählt/).count() === 0, "Abhängeset wird ohne Auswahl unterstellt");
  assert(await mountingNotice(page.locator("article").filter({ hasText: "#QA-sale-accessories-only" })).count() === 0, "Reine Zubehörbestellung zeigt Leuchtschildhinweis");
  assert(posts.length === 0, "Montagehinweis löst beim Anzeigen einen Schreibzugriff aus");
  assert(!(await configuratorCard.innerText()).includes("❗"), "Produktionsmarker wird als Emoji in der Kundenauswahl angezeigt");
  for (const [label, width] of [["mobile", 390], ["desktop", 1440]]) {
    await page.setViewportSize({ width, height: 1000 });
    assert(await hangingNotice.isVisible(), `Montagehinweis fehlt auf ${label}`);
    assert(!await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), `Montagehinweis läuft auf ${label} horizontal über`);
    if (process.env.SALES_VERGABE_UI_MOUNTING_SCREENSHOT) {
      await hangingNotice.screenshot({ path: `${process.env.SALES_VERGABE_UI_MOUNTING_SCREENSHOT}-${label}.png` });
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  assert(await configuratorCard.getByLabel("Supplier auswaehlen").inputValue() === "quentin", "Konfigurator-Sale startet nicht mit Quentin");
  assert(await configuratorCard.getByText("Standard: Quentin").isVisible(), "Quentin-Standard fehlt");
  assert(await configuratorCard.getByText("Kommt in Frage für SAID").isVisible(), "Bedingter SAID-Hinweis fehlt");
  assert(await configuratorCard.getByText(/Bestellt/).first().isVisible(), "Bestellzeitpunkt unter dem Produktbild fehlt");
  assert(await configuratorCard.getByText(/noch \d+ Tage|heute|überfällig/).first().isVisible(), "Lieferfrist-Anzeige fehlt");
  const multiQuantityLabel = configuratorCard.getByText("Menge").locator("..").filter({ hasText: "2x" });
  assert(await multiQuantityLabel.isVisible(), "Hervorgehobenes Mehrmengen-Label fehlt");
  assert((await multiQuantityLabel.getAttribute("class"))?.includes("bg-red-600"), "Mehrmengen-Label ist nicht rot hervorgehoben");
  assert((await multiQuantityLabel.getAttribute("class"))?.includes("text-base"), "Mehrmengen-Label ist nicht vergroessert");
  assert(await configuratorCard.getByRole("button", { name: "Vergabe prüfen" }).isEnabled(), "Konfigurator-Sale ist mit Quentin nicht vergebbar");
  assert(await paidCard.getByRole("link", { name: "Trello-Karte oeffnen" }).count() === 1, "Bekannte Trello-Karte wird nicht direkt verlinkt");
  assert(await paidCard.getByRole("link", { name: "Quentin-Suche" }).count() === 0, "Quentin-Suche bleibt trotz bekannter Trello-Karte sichtbar");
  assert(await configuratorCard.getByRole("link", { name: "Trello per Request-ID finden" }).count() === 1, "Request-ID-Fallback fehlt ohne bekannte Trello-Karte");
  await configuratorCard.getByRole("button", { name: "SAID auswählen" }).click();
  assert(await configuratorCard.getByLabel("Supplier auswaehlen").inputValue() === "said", "Saeid-Hinweis waehlt Saeid nicht bewusst aus");

  // Keep the legacy supplier/payment path covered beside the reviewed Quentin handoff.
  await unpaidCard.getByLabel("Supplier auswaehlen").selectOption("said");
  await unpaidCard.getByLabel("Zahlungsentscheidung").selectOption("wait_for_payment");
  assert(await unpaidCard.getByRole("button", { name: "Vergeben" }).isDisabled(), "Vergeben bleibt bei Warten nicht disabled");
  await unpaidCard.getByLabel("Zahlungsentscheidung").selectOption("manual_approved_unpaid");

  page.once("dialog", dialogHandler(dialogs, "dismiss-unpaid-assign", false));
  await unpaidCard.getByRole("button", { name: "Vergeben" }).click();
  assert(posts.length === 0, `Abgebrochene unbezahlte Vergabe sendet trotzdem POST: ${JSON.stringify({ posts, dialogs })}`);

  page.once("dialog", dialogHandler(dialogs, "accept-unpaid-assign", true));
  await unpaidCard.getByRole("button", { name: "Vergeben" }).click();
  assert(posts.length === 1 && posts[0].body.action === "assign_supplier", "Akzeptierte unbezahlte Vergabe sendet falsche Action");

  page.once("dialog", dialogHandler(dialogs, "dismiss-reminder", false));
  await unpaidCard.getByRole("button", { name: "Erinnerung" }).click();
  assert(posts.length === 1, "Abgebrochene Erinnerung sendet trotzdem POST");

  page.once("dialog", dialogHandler(dialogs, "accept-reminder", true));
  await unpaidCard.getByRole("button", { name: "Erinnerung" }).click();
  assert(posts.length === 2 && posts[1].body.action === "request_payment_reminder", "Akzeptierte Erinnerung sendet falsche Action");

  page.once("dialog", dialogHandler(dialogs, "dismiss-wait", false));
  await unpaidCard.getByRole("button", { name: "Warten" }).click();
  assert(posts.length === 2, "Abgebrochenes Warten sendet trotzdem POST");

  page.once("dialog", dialogHandler(dialogs, "accept-wait", true));
  await unpaidCard.getByRole("button", { name: "Warten" }).click();
  assert(posts.length === 3 && posts[2].body.action === "update_payment_decision", "Akzeptiertes Warten sendet falsche Action");

  await unpaidCard.locator('button[disabled]').filter({ hasText: /^Warten$/ }).waitFor({ state: "hidden" });
  await paidCard.getByLabel("Supplier auswaehlen").selectOption("said");
  page.once("dialog", dialogHandler(dialogs, "accept-paid-assign", true));
  await paidCard.getByRole("button", { name: "Vergeben" }).click();
  assert(posts.length === 4 && posts[3].body.action === "assign_supplier", "Bezahlte Vergabe sendet falsche Action");
  assert(posts[3].body.assignmentNote === savedAssignmentNote, "Vergabe überschreibt den gespeicherten Hinweis mit leerem Text");

  page.once("dialog", dialogHandler(dialogs, "dismiss-order-confirmation", false));
  await paidCard.getByRole("button", { name: "AB senden" }).click();
  assert(posts.length === 4, "Abgebrochene Auftragsbestaetigung sendet trotzdem POST");

  page.once("dialog", dialogHandler(dialogs, "accept-order-confirmation", true));
  await paidCard.getByRole("button", { name: "AB senden" }).click();
  assert(posts.length === 5 && posts[4].body.action === "send_order_confirmation_email", "Auftragsbestaetigung sendet falsche Action");

  // The response replaces board items and resets each card's supplier state.
  // Finish that render before changing the next card's supplier selection.
  await page.getByText(/^Auftragsbestaetigung wurde an /).waitFor();

  await specialCard.getByLabel("Supplier auswaehlen").selectOption("special");
  await specialCard.getByLabel("Name weiterer Supplier").waitFor();
  assert(await specialCard.getByLabel("Name weiterer Supplier").isVisible(), "Eingabe fuer weitere Supplier ist nicht sichtbar");
  assert(await specialCard.getByText("Bitte in Shopify den Supplier als Tag eintragen.").isVisible(), "Shopify-Tag-Hinweis fehlt");
  assert(await specialCard.getByRole("button", { name: "Vergeben" }).isDisabled(), "Weitere Supplier sind ohne Shopify-Tag-Bestaetigung vergebbar");
  await specialCard.getByLabel("Shopify-Supplier-Tag bestaetigt").check();
  assert(await specialCard.getByRole("button", { name: "Vergeben" }).isEnabled(), "Weitere Supplier bleiben trotz Shopify-Tag-Bestaetigung gesperrt");

  page.once("dialog", dialogHandler(dialogs, "dismiss-deadline", false));
  await page.getByRole("button", { name: "Deadline-Aufgaben pruefen" }).click();
  assert(posts.length === 5, "Abgebrochene Deadline-Pruefung sendet trotzdem POST");

  page.once("dialog", dialogHandler(dialogs, "accept-deadline", true));
  await page.getByRole("button", { name: "Deadline-Aufgaben pruefen" }).click();
  assert(posts.length === 6 && posts[5].body.action === "create_deadline_tasks", "Deadline-Pruefung sendet falsche Action");

  await page.getByRole("button", { name: "Live-Abgleich testen" }).click();
  await page.getByText("Live-Abgleich Angebote -> Produktion").waitFor();
  await page.getByText("AN-LIVE-2").waitFor();
  assert(posts.length === 7 && posts[6].body.action === "diagnose_sales_flow", "Live-Abgleich sendet falsche Action");

  await page.getByRole("button", { name: "Einrichtungen offen (3)" }).click();
  const institutionCard = page.locator("article").filter({ has: page.getByRole("heading", { name: "#QA-sale-institution", exact: true }) });
  const candidateCard = page.locator("article").filter({ has: page.getByRole("heading", { name: "#QA-sale-institution-candidate", exact: true }) });
  const changeCard = page.locator("article").filter({ has: page.getByRole("heading", { name: "#QA-sale-institution-change", exact: true }) });
  assert(await page.locator("article").count() === 3, "Einrichtungsfilter muss bezahlte, vergebene und private Sales ausschließen");
  await institutionCard.getByLabel("Supplier auswaehlen").selectOption("said");
  await changeCard.getByLabel("Supplier auswaehlen").selectOption("said");
  assert(await institutionCard.getByLabel("Zahlungsentscheidung").inputValue() === "wait_for_payment", "Gespeichertes Warten wurde zurückgesetzt");
  assert(await institutionCard.getByRole("button", { name: "Vergeben", exact: true }).isDisabled(), "Institutionsmarker umgeht Warten");
  assert(await institutionCard.getByText("Warten auf Zahlung ist ausgewählt", { exact: true }).isVisible(), "Warten-Hinweis fehlt");
  assert(await candidateCard.getByText("Mögliche öffentliche Einrichtung – prüfen", { exact: true }).isVisible(), "Unbestätigte Domain wird nicht getrennt angezeigt");
  assert(await candidateCard.getByText("Vor Zahlung vergeben", { exact: true }).count() === 0, "Domainmuster wird als bestätigte Einrichtung dargestellt");
  assert(await changeCard.getByText("Kunden-Änderung zuerst prüfen", { exact: true }).isVisible(), "Kundenänderung wird vom Institutionshinweis verdeckt");
  assert(await changeCard.getByRole("button", { name: "Vergeben", exact: true }).isDisabled(), "Institutionsmarker umgeht Kundenänderung");
  await institutionCard.getByLabel("Zahlungsentscheidung").selectOption("manual_approved_unpaid");
  assert(await institutionCard.getByText("Vor Zahlung vergeben", { exact: true }).isVisible(), "Vergabehinweis fehlt nach bewusster Auswahl");
  assert(await institutionCard.getByText(/E-Mail-Domain: verwaltung.uni-koeln.de/).isVisible(), "Erkennungsgrundlage fehlt");
  assert(posts.length === 7, "Markierung oder Filter hat einen Schreibaufruf erzeugt");
  page.once("dialog", dialogHandler(dialogs, "dismiss-institution-assign", false));
  await institutionCard.getByRole("button", { name: "Vergeben", exact: true }).click();
  assert(posts.length === 7, "Abgebrochene Institutionsvergabe sendet POST");
  assert(dialogs.at(-1).message.includes("Zahlungsziel geprüft?"), "Institutionsbestätigung erklärt Zahlungsziel nicht");

  const institutionScreenshot = process.env.SALES_VERGABE_UI_INSTITUTION_SCREENSHOT;
  if (institutionScreenshot) await institutionCard.screenshot({ path: institutionScreenshot });
  const mobileInstitutionOverflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert(!mobileInstitutionOverflow, "Institutionshinweis läuft mobil horizontal über");
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert(await institutionCard.getByText("Vor Zahlung vergeben", { exact: true }).isVisible(), "Institutionshinweis fehlt auf Desktop");
  assert(!await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), "Institutionshinweis läuft auf Desktop über");
  page.once("dialog", dialogHandler(dialogs, "accept-institution-assign", true));
  await Promise.all([
    page.waitForResponse((response) => response.url().includes("/api/ops/supplier-sales") && response.request().method() === "POST"),
    institutionCard.getByRole("button", { name: "Vergeben", exact: true }).click(),
  ]);
  assert(posts.length === 8 && posts[7].body.action === "assign_supplier" && posts[7].body.paymentDecisionStatus === "manual_approved_unpaid", "Institutionsvergabe verwendet nicht die vorhandene unbezahlte Freigabe");
  await institutionCard.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /Alle geladenen/ }).click();
  await institutionCard.waitFor();
  assert(await institutionCard.getByText("Vor Zahlung vergeben", { exact: true }).count() === 0, "Vergebener Sale fordert weiter zur Vergabe auf");
  assert(await institutionCard.getByText("offen", { exact: true }).isVisible(), "Vergabe hat offene Zahlung verdeckt");
  await page.setViewportSize({ width: 390, height: 844 });

  const mobileLayout = await page.evaluate(() => ({
    noHorizontalOverflow: document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert(mobileLayout.noHorizontalOverflow, `Mobile horizontal overflow: ${mobileLayout.scrollWidth} > ${mobileLayout.clientWidth}`);
  assert(pageErrors.length === 0, `Page errors: ${pageErrors.join(" | ")}`);

  const screenshotPath = process.env.SALES_VERGABE_UI_SCREENSHOT || "";
  if (screenshotPath) {
    await page.screenshot({ path: screenshotPath, fullPage: true });
  }

  // The reviewed Quentin path: source choice, file decision and explicit unpaid consent.
  const reviewPage = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  reviewPage.on("pageerror", error => pageErrors.push(error.message));
  const reviewedSale = sale({ id: "sale-review-ui", shopifyPaymentStatus: "pending", paymentDecisionStatus: "pending", recommendedSupplier: "quentin" });
  const reviewBoard = { ...board, items: [reviewedSale] };
  const prepared = {
    version: 1, id: "review-ui", saleId: reviewedSale.id, preparedAt: now,
    sourceHash: "fixture", orderHash: "fixture", mailHash: "fixture", cardHash: "fixture",
    orderName: reviewedSale.shopifyOrderName, customerName: "Testkundin", requestId: "request_qa",
    cardId: "fixture-card", cardUrl: "https://trello.com/c/fixture", originalTitle: "Original", originalDescription: "Cable Position: Bottom left", originalListId: "waiting", originalCoverId: null, originalPos: 1,
    products: [{ id: "product", title: "LED Neon Sign", quantity: 1, fields: [{ label: "Size", value: "80 cm" }, { label: "Cable Position", value: "Top right" }], imageUrl: "/neontrip-ops-logo.svg", imageId: "image", imageTitle: "Final design", imageHash: "fixture" }],
    accessories: [], sources: [{ id: "card", kind: "card", label: "Karte", text: "Cable Position: Bottom left", at: null, href: null }],
    analysis: { summary: "Kabelposition prüfen", threads: [], changes: [{ id: "cable", kind: "conflict", productId: "product", field: "Cable Position", value: "Bottom left", reason: "Kabelposition weicht ab", evidence: [{ sourceId: "card", quote: "Cable Position: Bottom left" }] }] },
    attachments: [{ id: "variant", name: "Variant.png", url: "https://trello.com/fixture", mimeType: "image/png", previewUrl: null, decision: "undecided", reason: "Datei prüfen", removable: true }],
    priority: "standard", mailCount: 1, blockers: [],
  };
  prepared.products.push({ ...prepared.products[0], id: "product-2", imageId: "image-2", imageTitle: "Second bought design" });
  prepared.analysis.changes.push({ id: "mapping", kind: "conflict", productId: null, field: "Additional Information", value: "", questionOnly: true,
    reason: 'Zuordnung der Texte zu den beiden Produkten klären: "A" und "B".', evidence: [{ sourceId: "card", quote: "Cable Position: Bottom left" }] });
  prepared.analysis.changes.push({ id: "human-question", kind: "conflict", productId: null, field: "Additional Information", value: "", questionOnly: true,
    reason: "KI-Rückfrage zur alten Referenz", evidence: [] });
  prepared.attachments.push({ ...prepared.attachments[0], id: "variant-2", name: "Variant-2.png" },
    { ...prepared.attachments[0], id: "document", name: "Delivery-note.pdf", mimeType: "application/pdf" });
  let preparation = null, reviewMissing = false;
  let reviewHandoff = null, reviewDraft = null, rejectNextAssignment = true, failNextReviewRead = false, failNextSave = false; const reviewPosts = [], draftSaves = [];
  await reviewPage.route("**/api/**", async route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      if (body.action === "save_production_review_draft") {
        draftSaves.push(body);
        if (failNextSave) { failNextSave = false; return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Speichern vorübergehend nicht möglich.", recoveryAction: "retry" }) }); }
        if (body.expectedRevision !== (reviewDraft?.revision || 0)) return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Eine andere Ansicht hat den Entwurf gespeichert. Bitte den neueren Stand ansehen.", code: "draft_conflict", recoveryAction: "load" }) });
        reviewDraft = { ...body.draft, version: 1, revision: (reviewDraft?.revision || 0) + 1, savedAt: new Date().toISOString(), savedBy: "QA", previousChoices: [] };
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, draft: reviewDraft }) });
      }
      reviewPosts.push(body);
      if (body.action === "prepare_production_review") {
        preparation = null; reviewMissing = false;
        prepared.id += "-new";
        if (reviewDraft) reviewDraft = { ...reviewDraft, approval: { ...reviewDraft.approval, reviewId: prepared.id }, revision: reviewDraft.revision + 1 };
      }
      if (body.action === "assign_supplier" && rejectNextAssignment) {
        rejectNextAssignment = false; failNextReviewRead = true;
        return route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Die Bestellung hat sich geändert. Bitte neu vorbereiten.", code: "sources_changed", recoveryAction: "prepare" }) });
      }
      if (body.action === "assign_supplier") reviewHandoff = { status: "synced", backups: [], verifiedAt: now };
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true, board: reviewBoard, sale: reviewedSale, review: prepared, draft: reviewDraft }) });
    }
    if (url.searchParams.get("action") === "production_review" && failNextReviewRead) {
      failNextReviewRead = false;
      return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ ok: false, error: "Test: status temporarily unavailable" }) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(url.searchParams.get("action") === "production_review" ? { ok: true, preparation, review: reviewMissing ? null : prepared, handoff: reviewHandoff, draft: reviewDraft } : { ok: true, board: reviewBoard, tasks: [] }) });
  });
  reviewedSale.offerId = null;
  await reviewPage.goto(`${target}/ops/sales-vergabe`);
  await reviewPage.getByRole("button", { name: "Manuell vergeben", exact: true }).waitFor();
  reviewedSale.offerId = "offer-review";
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  const panel = reviewPage.getByRole("region", { name: "Vorbereitete Produktionsvergabe" });
  const release = panel.getByRole("button", { name: "Geprüft – an Produktion freigeben", exact: true });
  await panel.getByRole("button", { name: "Produktionsvorschau schließen", exact: true }).click();
  preparation = { attemptId: "fixture-attempt", status: "running", mode: "automatic", startedAt: now, expiresAt: "2099-01-01T00:00:00Z", message: null };
  reviewMissing = true;
  reviewedSale.productionPreparation = preparation;
  await reviewPage.reload();
  await reviewPage.getByText("Vergabe wird vorbereitet. Du kannst später den Stand laden.", { exact: true }).waitFor();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText("Der Auftrag wird bereits vorbereitet. Bitte später Stand laden.", { exact: true }).waitFor();
  assert(!await panel.getByRole("button", { name: "Neu vorbereiten", exact: true }).isEnabled() && reviewPosts.length === 0, "Laufende Vorbereitung wird erneut gestartet");
  preparation = { ...preparation, status: "failed", message: "Test: Vorbereitung prüfen" };
  await panel.getByRole("button", { name: "Stand laden", exact: true }).click();
  await panel.getByText("Test: Vorbereitung prüfen", { exact: true }).waitFor();
  assert(await panel.getByRole("button", { name: "Neu vorbereiten", exact: true }).isEnabled() && reviewPosts.length === 0, "Fehlgeschlagene Vorbereitung wird automatisch wiederholt");
  await panel.getByRole("button", { name: "Neu vorbereiten", exact: true }).click();
  await release.waitFor();
  assert(reviewPosts.length === 1 && reviewPosts[0].action === "prepare_production_review", "Bewusste erneute Vorbereitung fehlt");
  reviewPosts.length = 0;
  reviewedSale.productionPreparation = null;
  await release.waitFor(); assert(!await release.isEnabled(), "Offene Entscheidungen erlauben Freigabe");
  const boughtSummary = panel.locator('[data-review-field="coverProductId"]');
  for (let i = 0; i < prepared.products.length; i++) {
    assert(await boughtSummary.getByText(`Produkt ${i + 1}`, { exact: true }).isVisible(), "Sichtbare Produktnummer fehlt am gekauften Design");
  }
  assert(await panel.getByRole("status").getByText("5 Prüfschritte offen", { exact: true }).count() === 1, "Status zählt die tatsächlich offenen menschlichen Entscheidungen nicht");
  await panel.getByRole("button", { name: "Vorschlag übernehmen", exact: true }).click();
  await panel.getByRole("button", { name: "Nach gekauften Designs produzieren", exact: true }).click();
  assert(await panel.getByRole("button", { name: "Gekaufte Designs bestätigt", exact: true }).getAttribute("aria-pressed") === "true", "Designvergleich nicht bestätigt");
  await panel.getByRole("button", { name: "Selbst geprüft – so lassen", exact: true }).click();
  assert(await panel.getByRole("button", { name: "Selbst geprüft – erledigt", exact: true }).getAttribute("aria-pressed") === "true", "Menschliche Entscheidung verlangt weiterhin Freitext");
  await panel.getByText(/^Weitere Dateien und Verlauf/).click();
  await panel.getByRole("button", { name: "2 Bilddateien sichern und entfernen", exact: true }).click();
  assert(await panel.getByLabel("Datei: Variant.png").inputValue() === "remove", "Bildpaket setzt erste Variante nicht");
  assert(await panel.getByLabel("Datei: Variant-2.png").inputValue() === "remove", "Bildpaket setzt zweite Variante nicht");
  assert(await panel.getByLabel("Datei: Delivery-note.pdf").inputValue() === "", "Bildpaket entscheidet einen ungeprüften Lieferschein");
  assert(!await release.isEnabled() && reviewPosts.length === 0, "Prüfentscheidungen lösen bereits Übergabe aus oder umgehen Dokumentprüfung");
  await panel.getByLabel("Datei: Delivery-note.pdf").selectOption("keep");
  assert((await panel.innerText()).includes("Cable Position: Bottom left"), "Auswahl aktualisiert die Produktionsvorschau nicht");
  assert(!await release.isEnabled(), "Unbezahlte Freigabe fehlt als ausdrückliche Inline-Bestätigung");
  const paymentConsent = panel.getByRole("checkbox", { name: /Ich gebe diesen Auftrag bewusst vor Zahlung frei/ });
  await panel.getByText(/^Gespeichert /).waitFor();
  await panel.getByRole("button", { name: "Produktionsvorschau schließen" }).click();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await panel.getByLabel("Datei: Delivery-note.pdf").inputValue() === "keep", "Schließen und Wiederöffnen verliert die Dateiauswahl");
  await reviewPage.getByLabel("Additional Information (English)").fill("Keep the purchased design.");
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await panel.isVisible() && (await panel.innerText()).includes("Keep the purchased design."), "Zusatztext schließt den Prüfbereich oder fehlt in der Vorschau");
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await reviewPage.getByLabel("Additional Information (English)").inputValue() === "Keep the purchased design.", "Neuladen verliert den Zusatztext");
  assert(await panel.getByLabel("Datei: Variant.png").inputValue() === "remove", "Neuladen verliert eine bestätigte Datei");
  await panel.getByTestId("review-evidence-details").locator("summary").first().click();
  await panel.getByText("Interne Prüfnote ergänzen", { exact: true }).click();
  const note = panel.getByLabel("Interne Prüfnote", { exact: true });
  await note.fill("x".repeat(4001));
  await panel.getByText(/^Gespeichert /).waitFor();
  assert((await panel.innerText()).includes("4001 / 4000 Zeichen") && (await panel.innerText()).includes("Angaben korrigieren"), "Textgrenze hat keine konkrete Feldhilfe");
  assert(!(await panel.innerText()).includes("0 Prüfschritte offen"), "Textfehler wird als 0 Entscheidungen versteckt");
  await note.fill(""); await panel.getByText(/^Gespeichert /).waitFor();
  failNextSave = true;
  await note.fill("Meine aktuelle Prüfung");
  await panel.getByRole("button", { name: "Speichern erneut versuchen" }).waitFor();
  await panel.getByRole("button", { name: "Produktionsvorschau schließen" }).click();
  assert(await panel.isVisible() && await note.inputValue() === "Meine aktuelle Prüfung", "Fehlgeschlagene Speicherung verwirft die Eingabe beim Schließen");
  await panel.getByRole("button", { name: "Speichern erneut versuchen" }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  reviewDraft = { ...reviewDraft, revision: reviewDraft.revision + 1, approval: { ...reviewDraft.approval, operatorNote: "Andere Mitarbeiterin" } };
  await note.fill("Meine konkurrierende Auswahl");
  await panel.getByRole("button", { name: "Neueren Stand ansehen" }).click();
  await panel.getByText("Gespeicherten Stand mit deiner Auswahl vergleichen", { exact: true }).waitFor();
  assert(await note.inputValue() === "Meine konkurrierende Auswahl", "Versionskonflikt überschreibt lokale Entscheidung");
  assert((await panel.innerText()).includes("Andere Mitarbeiterin"), "Konflikt zeigt die andere Auswahl nicht");
  await panel.getByRole("button", { name: "Meine Auswahl stattdessen speichern" }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(reviewDraft.approval.operatorNote === "Meine konkurrierende Auswahl", "Bewusste Konfliktentscheidung nicht gespeichert");
  // A preparation problem must not hide a draft conflict or authorize release.
  for (const status of ["running", "failed", "interrupted"]) for (const choice of ["remote", "local"]) {
    const remoteNote = `Andere Mitarbeiterin ${status} ${choice}`;
    const localNote = `Meine Auswahl ${status} ${choice}`;
    preparation = { attemptId: "fixture-conflict", status, mode: "manual", startedAt: now, expiresAt: now, message: `Vorbereitung prüfen: ${status}` };
    reviewDraft = { ...reviewDraft, revision: reviewDraft.revision + 1, approval: { ...reviewDraft.approval, operatorNote: remoteNote } };
    await note.fill(localNote);
    await panel.getByRole("button", { name: "Neueren Stand ansehen" }).click();
    await panel.getByText("Gespeicherten Stand mit deiner Auswahl vergleichen", { exact: true }).waitFor();
    assert(await note.inputValue() === localNote && (await panel.innerText()).includes(remoteNote), "Vorbereitungsstatus verbirgt eine der Entwurfsfassungen");
    await paymentConsent.check();
    assert(!await release.isEnabled(), "Vorbereitungsproblem wird durch Zahlungsbestätigung übergangen");
    await panel.getByRole("button", { name: choice === "remote" ? "Gespeicherten Stand übernehmen" : "Meine Auswahl stattdessen speichern", exact: true }).click();
    await panel.getByText(/^Gespeichert /).waitFor();
    assert(await note.inputValue() === (choice === "remote" ? remoteNote : localNote), "Bewusste Entwurfswahl ging verloren");
    assert(await panel.getByText(preparation.message, { exact: true }).isVisible(), "Entwurfswahl entfernt einen noch bestehenden Vorbereitungsfehler");
    await paymentConsent.check();
    assert(!await release.isEnabled(), "Entwurfswahl erteilt Freigabe trotz Vorbereitungsproblem");
    assert(await panel.getByRole("button", { name: "Neu vorbereiten", exact: true }).isEnabled() === (status !== "running"), "Neustart ignoriert laufenden Versuch oder bleibt nach Konfliktauflösung gesperrt");
    if (status === "running") {
      preparation = { ...preparation, status: "interrupted", message: "Vorbereitung unterbrochen" };
      await panel.getByRole("button", { name: "Stand laden", exact: true }).first().click();
      await panel.getByText("Vorbereitung unterbrochen", { exact: true }).waitFor();
    }
    await panel.getByRole("button", { name: "Neu vorbereiten", exact: true }).click();
    await panel.getByText(/^Gespeichert /).waitFor();
    assert(await note.inputValue() === (choice === "remote" ? remoteNote : localNote), "Bewusste Neuvorbereitung verliert die gewählte Entwurfsfassung");
  }
  assert(reviewPosts.length === 6 && reviewPosts.every(p => p.action === "prepare_production_review"), "Konfliktauflösung startet ungeplante Vorbereitung oder Freigabe");
  reviewPosts.length = 0;
  await paymentConsent.check();
  assert(await release.isEnabled(), "Belegte Auswahl verlangt unnötig Freitext");
  for (const width of [390, 1440]) {
    await reviewPage.setViewportSize({ width, height: 1000 });
    assert(!await reviewPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), "Prüfmaske läuft seitlich über");
  }
  const reviewDialogs = []; reviewPage.on("dialog", async dialog => { reviewDialogs.push(dialog.message()); await dialog.dismiss(); });
  await release.click();
  await panel.getByRole("alert").getByText(/Die Bestellung hat sich geändert\. Bitte neu vorbereiten\./).waitFor();
  assert(reviewPosts.length === 1 && !await release.isEnabled(), "Abgelehnter veralteter Entwurf wird erneut gesendet");
  assert((await panel.innerText()).includes("Übertragungsstand prüfen"), "Unklarer Rücklesestand ist nicht sichtbar");
  await panel.getByRole("button", { name: "Stand laden", exact: true }).first().click();
  await panel.getByRole("button", { name: "Neu vorbereiten – Entscheidungen abgleichen", exact: true }).waitFor();
  assert(await panel.getByLabel("Datei: Delivery-note.pdf").inputValue() === "keep" && reviewPosts.length === 1, "Lesende Statusprüfung verwirft Entscheidungen oder wiederholt Freigabe");
  assert(!(await panel.innerText()).includes("Die Freigabe wurde nicht bestätigt."), "Konkreter API-Fehler wird noch verborgen");
  assert(!(await panel.innerText()).includes("Erforderliche Angaben vollständig – abschließend prüfen"), "Fehlerzustand meldet gleichzeitig Freigabebereitschaft");
  await panel.getByRole("button", { name: "Neu vorbereiten", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await panel.getByLabel("Datei: Variant.png").inputValue() === "remove" && await panel.getByLabel("Datei: Delivery-note.pdf").inputValue() === "keep", "Neu vorbereiten verliert identische Entscheidungen");
  await panel.getByRole("button", { name: "KI-Rückfrage selbst geprüft – erledigt", exact: true }).click();
  assert(!await release.isEnabled(), "Neue Vorbereitung übernimmt eine alte Zahlungsbestätigung");
  await paymentConsent.check();
  await release.click();
  await panel.getByText(/Übergabe bestätigt/).waitFor();
  const finalReview = reviewPosts.at(-1).productionApproval;
  assert(reviewPosts.length === 3 && finalReview.confirmed === true, "Explizite Endfreigabe fehlt oder unerwartete Wiederholung");
  assert(finalReview.attachments.variant === "remove", "Dateientscheidung fehlt");
  assert(finalReview.attachments["variant-2"] === "remove", "Zweite Bilddateientscheidung fehlt");
  assert(finalReview.attachments.document === "keep", "Individuelle Dokumententscheidung fehlt");
  assert(finalReview.decisions.mapping.action === "reject" && finalReview.decisions.mapping.note === "", "Menschliche Zuordnung verlangt eine Begründung");
  assert(finalReview.decisions["human-question"].action === "reject" && finalReview.decisions["human-question"].note === "", "Menschliches Prüfergebnis wurde nicht übernommen");
  assert(finalReview.decisions.cable.note === "", "Belegte Auswahl fordert unnötige Begründung");
  assert(finalReview.title.includes("2 PCS - Two Pieces") && finalReview.description.includes("Two Pieces Shipped Together"), "Stückzahl fehlt in der freigegebenen Vorschau");
  assert(draftSaves.length > 0 && draftSaves.every(s => s.draft.approval.confirmed === false), "Speichern erteilt eine Produktionsfreigabe");
  assert(reviewPosts.at(-1).productionDraftRevision === reviewDraft.revision, "Freigabe verwendet nicht die gespeicherte Entwurfsversion");
  assert(reviewDialogs.length === 0, "Prüfablauf öffnet weiterhin zusätzliche Dialogfenster");
  // A complex historic card must stay readable without discarding decisions.
  const fixture = process.env.SALES_VERGABE_UI_COMPLEX_REVIEW_FIXTURE;
  const complex = fixture ? JSON.parse(readFileSync(fixture, "utf8")) : {
    ...prepared, id: "history-review", products: [prepared.products[0]],
    analysis: { summary: "Eine aktuelle Bestellung, fünf bisherige Kartenabschnitte.", threads: [], changes: Array.from({ length: 5 }, (_, i) => ({
      id: i ? `preserve-card-instructions-${i * 6}` : "preserve-card-instructions", kind: "conflict", productId: null,
      field: "Additional Information", value: `Frühere Variante ${i + 1}: Maße und Ausführung aus der Anfrage.\nZusätzliche Kartenangaben im ursprünglichen Zusammenhang prüfen.`,
      reason: "Vorhandenen Sonderhinweis beibehalten oder ausdrücklich verwerfen.", evidence: [{ sourceId: "card", quote: "Zusätzliche Kartenangaben" }],
    })) },
    attachments: Array.from({ length: 21 }, (_, i) => ({ ...prepared.attachments[0], id: `history-file-${i}`, name: `Variante-${i + 1}.png` })),
  };
  if (process.env.SALES_VERGABE_UI_PURCHASED_IMAGE) await reviewPage.route("**/clarity-purchased-design.png", route => route.fulfill({ path: process.env.SALES_VERGABE_UI_PURCHASED_IMAGE, contentType: "image/png" }));
  Object.assign(prepared, complex, { saleId: reviewedSale.id, orderName: reviewedSale.shopifyOrderName });
  reviewHandoff = null; reviewDraft = null; reviewPosts.length = 0;
  reviewedSale.shopifyPaymentStatus = "paid"; reviewedSale.paymentDecisionStatus = "paid_confirmed";
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  const history = panel.getByRole("region", { name: "Bisherige Kartenhinweise", exact: true });
  assert(await panel.getByText("Das wurde bestellt", { exact: true }).isVisible(), "Bestellgrundlage fehlt vor der Historie");
  assert(await history.getByText("5 Textabschnitte noch zu prüfen", { exact: true }).isVisible(), "Historie verliert offene Entscheidungen");
  assert(!await history.getByText(prepared.analysis.changes.find(c => c.id === "preserve-card-instructions").value, { exact: true }).isVisible(), "Historische Volltexte dominieren weiterhin die erste Ansicht");
  const filesHistory = panel.getByText(/^Weitere Dateien und Verlauf/);
  assert(await filesHistory.isVisible(), "Dateiverlauf ist nicht auffindbar");
  assert(!await panel.getByText(`Alle ${prepared.attachments.length} Dateien einzeln ansehen und entscheiden`, { exact: true }).isVisible(), "Dateihistorie ist nicht eingeklappt");
  assert(!await panel.getByText(/^KI-Vorschlag für/).isVisible(), "PDF-Sammelvorschläge dominieren die erste Ansicht");
  assert(!await panel.getByRole("button", { name: /Bilddateien behalten/ }).isVisible(), "Bildsammlung dominiert die erste Ansicht");
  assert(await panel.getByRole("button", { name: "Text anpassen", exact: true }).isVisible(), "Vollständige Abschlussvorschau fehlt");
  if (fixture) {
    const drawing = prepared.documents.find(d => d.role === "drawing" && d.recommendation === "manual" && !d.supersededById);
    assert(drawing && await panel.getByRole("region", { name: `PDF-Empfehlung: ${drawing.name}`, exact: true }).isVisible(), "Zu prüfende Zeichnung fehlt");
    assert(await panel.getByText("Abweichung in der Zeichnung", { exact: true }).isVisible(), "Offene Zeichnungsabweichung wird versteckt");
  }
  assert(!await release.isEnabled(), "Einklappen umgeht die Freigabeprüfung");
  if (fixture) assert(await panel.getByRole("status").getByText("4 Prüfschritte offen", { exact: true }).count() === 1, "Gebündelte Historie wird weiterhin als fünf Einzelentscheidungen gezählt");
  for (const width of [390, 1440]) {
    await reviewPage.setViewportSize({ width, height: 1000 });
    assert(!await reviewPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), "Komplexer Prüfstand läuft horizontal über");
    if (process.env.SALES_VERGABE_UI_CLARITY_SCREENSHOT) {
      await panel.screenshot({ path: process.env.SALES_VERGABE_UI_CLARITY_SCREENSHOT.replace(".png", `-${width}.png`) });
    }
  }
  // Loading an old automatic text must save the new rendering with fresh confirmation,
  // while all prior human choices remain intact (not mutate the stored comparison baseline).
  await panel.getByText(/^Gespeichert /).first().waitFor();
  await panel.getByRole("button", { name: "Produktionsvorschau schließen" }).click();
  const oldChoices = JSON.stringify([reviewDraft.approval.decisions, reviewDraft.approval.attachments]);
  reviewDraft.approval.description = "CHECK INFO\nLegacy automatic production text";
  reviewDraft.approval.confirmed = true;
  const oldRevision = reviewDraft.revision;
  const regenerated = reviewPage.waitForResponse(response => response.request().method() === "POST"
    && response.request().postDataJSON()?.action === "save_production_review_draft");
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await regenerated;
  await panel.getByText(/^Gespeichert /).first().waitFor();
  assert(reviewDraft.revision === oldRevision + 1 && !reviewDraft.approval.confirmed, "Neuer Automatiktext wird nicht gespeichert oder übernimmt eine alte Bestätigung");
  assert(!reviewDraft.approval.description.includes("Legacy automatic"), "Alter Automatiktext bleibt erhalten");
  assert(JSON.stringify([reviewDraft.approval.decisions, reviewDraft.approval.attachments]) === oldChoices, "Neues Textschema verändert menschliche Entscheidungen");
  const beforeExpanding = JSON.stringify(reviewDraft);
  await filesHistory.click();
  for (const attachment of prepared.attachments) {
    assert(await panel.locator(`[data-review-field="attachments.${attachment.id}"]`).isVisible(), "Eingeklappte Datei oder Auswahl verloren: " + attachment.id);
  }
  await filesHistory.click();
  assert(JSON.stringify(reviewDraft) === beforeExpanding && reviewPosts.length === 0, "Auf-/Zuklappen ändert den Entwurf oder startet eine Aktion");
  const beforeNextPoint = JSON.stringify(reviewDraft);
  await panel.getByRole("button", { name: "Nächsten offenen Punkt ansehen", exact: true }).click();
  const firstNote = history.locator('[data-review-field="decisions.preserve-card-instructions"]');
  await firstNote.waitFor({ state: "visible" });
  assert(JSON.stringify(reviewDraft) === beforeNextPoint && reviewPosts.length === 0, "Weg zum nächsten Punkt verändert den Entwurf oder startet Produktion");
  const beforeEvidence = JSON.stringify(reviewDraft);
  for (const change of prepared.analysis.changes.filter(c => /^preserve-card-instructions/.test(c.id))) {
    const note = history.locator(`[data-review-field="decisions.${change.id}"]`);
    const evidence = note.locator("details");
    assert(await evidence.getAttribute("open") === null, "Belege dominieren die eingeklappte Erstansicht");
    await evidence.getByText("Belege ansehen", { exact: true }).click();
    for (const e of change.evidence) {
      assert(await evidence.getByText(e.quote, { exact: true }).first().isVisible(), "Originalbeleg eines Kartenhinweises fehlt");
      const source = prepared.sources.find(source => source.id === e.sourceId);
      if (source?.href?.startsWith("https://")) {
        assert((await evidence.getByRole("link", { name: "Quelle öffnen", exact: true }).evaluateAll(links => links.map(link => link.getAttribute("href")))).includes(source.href), "Quellenlink des Originalbelegs fehlt");
      }
    }
    await evidence.getByText("Belege ansehen", { exact: true }).click();
  }
  assert(JSON.stringify(reviewDraft) === beforeEvidence && reviewPosts.length === 0, "Belegansicht verändert Entscheidungen oder startet eine Aktion");
  await history.getByRole("button", { name: "Diesen Abschnitt übernehmen", exact: true }).first().click();
  await panel.getByText(/^Gespeichert /).waitFor();
  await panel.getByRole("button", { name: "Text anpassen", exact: true }).click();
  const manualDescription = panel.getByLabel("Text für die Produktion (Englisch)");
  const retainedDescription = (await manualDescription.inputValue()) + "\nManually checked note.";
  await manualDescription.fill(retainedDescription);
  await panel.getByText(/^Gespeichert /).waitFor();
  await history.getByText("Offene Hinweise gemeinsam entscheiden", { exact: true }).click();
  await history.getByRole("button", { name: "Offene Hinweise nicht übernehmen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  const historyChanges = prepared.analysis.changes.filter(c => /^preserve-card-instructions/.test(c.id));
  assert(reviewDraft.approval.decisions[historyChanges[0].id].action === "accept", "Gemeinsame Entscheidung überschreibt die vorhandene Einzelentscheidung");
  assert(historyChanges.slice(1).every(c => reviewDraft.approval.decisions[c.id].action === "reject"), "Offene historische Abschnitte wurden nicht vollständig entschieden");
  assert(reviewDraft.edited === true && reviewDraft.manualTextNeedsReview === true && reviewDraft.approval.description === retainedDescription,
    "Gebündelte Entscheidung verliert den manuellen Text oder umgeht seinen erforderlichen Abgleich");
  assert(await panel.getByRole("button", { name: "Manuellen Kartentext abgeglichen", exact: true }).isVisible(), "Textabgleich ist nach der Sammelentscheidung nicht zugänglich");
  assert(reviewDraft.approval.confirmed === false && reviewPosts.length === 0 && !await release.isEnabled(), "Historienauswahl löst Vorbereitung oder Freigabe aus");
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await history.getByText("Alle Kartenhinweise entschieden", { exact: true }).isVisible(), "Neuladen verliert die gebündelte Historienentscheidung");
  // Missing or ambiguous drawing evidence must remain an explicit question.
  const originalDocuments = prepared.documents;
  prepared.documents = [];
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await panel.getByText("Eine passende Zeichnung ist noch nicht eindeutig ermittelt. Bitte die vorhandenen Dateien prüfen.", { exact: true }).isVisible(), "Fehlende Zeichnung wird als passende Zeichnung dargestellt");
  prepared.documents = prepared.attachments.slice(0, 2).map((a, i) => ({ id: `ambiguous-${i}`, name: `Zeichnung-${i}.pdf`, origin: "trello", href: a.url, attachmentId: a.id, status: "read", pages: 1, summary: "Zuordnung noch prüfen", role: "drawing", recommendation: "keep", findings: [], evidence: [], recipient: [], addressMatch: false }));
  const beforeAmbiguous = JSON.stringify(reviewDraft);
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await panel.getByText("Mehrere Zeichnungen kommen infrage. Welche gehört zur gekauften Ausführung?", { exact: true }).isVisible(), "Mehrere Zeichnungen werden stillschweigend eindeutig zugeordnet");
  assert(JSON.stringify(reviewDraft) === beforeAmbiguous && reviewPosts.length === 0, "Zeichnungskandidaten verändern die gespeicherte Auswahl");
  prepared.documents = originalDocuments;
  // A removed reference drawing must be reachable for explicit size reconfirmation.
  prepared.id += "-drawing-navigation";
  prepared.analysis = { summary: "Zeichnungsnavigation prüfen", threads: [], changes: [] };
  prepared.attachments = [{ id: "drawing-probe", name: "drawing.pdf", url: "https://example.test/drawing.pdf", mimeType: "application/pdf", previewUrl: null, decision: "undecided", reason: "Zeichnung prüfen", removable: true }];
  prepared.documents = [{ id: "drawing-probe-doc", name: "drawing.pdf", origin: "trello", href: "https://example.test/drawing.pdf", attachmentId: "drawing-probe", status: "read", sha256: "a".repeat(64), pages: 1, summary: "Größen abgleichen", role: "drawing", recommendation: "manual", findings: ["Maßangaben im PDF: 60 cm. Bestellt: 80 cm. Keine Rundung oder neue Produktzuordnung übernommen."], evidence: [{ page: 1, quote: "60 cm" }], recipient: [], addressMatch: false }];
  reviewDraft = null; reviewHandoff = null; reviewPosts.length = 0;
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  await panel.getByText("Bestellvergleich und Empfehlung im Detail", { exact: true }).click();
  await panel.getByRole("button", { name: "Maße bestätigen und Update vorbereiten", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  await panel.getByText(/^Weitere Dateien und Verlauf/).click();
  await panel.locator('[data-review-field="attachments.drawing-probe"]').selectOption("remove");
  await panel.getByText(/^Gespeichert /).waitFor();
  await panel.getByText("Bestellvergleich und Empfehlung im Detail", { exact: true }).click();
  const beforeProbe = JSON.stringify(reviewDraft);
  await panel.getByRole("button", { name: "Nächsten offenen Punkt ansehen", exact: true }).click();
  const reconfirmation = panel.locator('[data-review-field="decisions.drawing-size:drawing-probe-doc"]');
  await reviewPage.waitForFunction(() => document.activeElement?.getAttribute("data-review-field") === "decisions.drawing-size:drawing-probe-doc");
  assert(await reconfirmation.isVisible(), "Sprungziel zur erneuten Größenbestätigung bleibt verborgen");
  assert(JSON.stringify(reviewDraft) === beforeProbe && reviewPosts.length === 0, "Navigation verändert den Entwurf oder startet Produktion");
  assert(!await release.isEnabled(), "Entfernte Referenzzeichnung umgeht die Freigabesicherung");
  await reconfirmation.getByRole("button", { name: "Produktionsmaße bestätigt", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(reviewDraft.approval.attachments["drawing-probe"] === "keep", "Erneute Größenbestätigung behält die Referenzzeichnung nicht");
  assert(reviewDraft.approval.confirmed === false && reviewPosts.length === 0, "Größenbestätigung gibt Produktion frei");
  // Readable notes and drawing-first navigation must not modify the stored draft.
  // An optional local copy exercises the actual reported case without committing customer data.
  const overviewFixture = process.env.SALES_VERGABE_UI_OVERVIEW_FIXTURE;
  if (overviewFixture) {
    const state = JSON.parse(readFileSync(overviewFixture, "utf8"));
    Object.assign(prepared, state.review, { saleId: reviewedSale.id });
    prepared.products = prepared.products.map(p => ({ ...p, imageUrl: process.env.SALES_VERGABE_UI_PURCHASED_IMAGE ? "/clarity-purchased-design.png" : "/neontrip-ops-logo.svg" }));
    reviewDraft = structuredClone(state.draft);
  } else {
    prepared.attachments.unshift({ ...prepared.attachments[0], id: "older-image", name: "Historische_Fertigungszeichnung_mit_langem_ungetrenntem_Dateinamen_2026_Original.png", mimeType: "image/png" });
    reviewDraft = { ...reviewDraft, approval: { ...reviewDraft.approval, attachments: {}, decisions: {}, confirmed: false,
      operatorNote: "OFFEN:\n1. Maßbezug einschließlich Halterung klären.\n2. Pfeilkorpus statt Loose Letters.\n3. IP67 ausdrücklich bestätigen.\n\n" + "Interner Originalhinweis bleibt vollständig erhalten. ".repeat(12) }, edited: true };
  }
  reviewPosts.length = 0;
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  const overview = panel.getByRole("region", { name: "Prüfhinweise im Überblick", exact: true });
  const readableNote = panel.getByTestId("review-note-readable");
  const evidenceDetails = panel.getByTestId("review-evidence-details");
  const comparison = panel.getByTestId("review-comparison");
  const drawingSection = comparison.getByRole("region", { name: "Aktuelle Zeichnungsprüfung", exact: true });
  const snapshotBeforeNavigation = JSON.stringify(reviewDraft), savesBeforeNavigation = draftSaves.length;
  const expectedNote = reviewDraft.approval.operatorNote;
  await panel.getByTestId("review-next-action").evaluate(el => {
    const r = el.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) throw new Error("Nächste Aufgabe liegt beim Öffnen außerhalb des sichtbaren Bereichs");
  });
  assert(await readableNote.textContent() === expectedNote, "Lesbare Prüfnote verliert oder interpretiert Originaltext");
  const currentDrawing = prepared.documents.find(d => d.role === "drawing" && !d.supersededById && d.recommendation !== "remove");
  for (const finding of currentDrawing.findings) assert(await drawingSection.getByText(finding, { exact: true }).isVisible(), "Aktueller Zeichnungsbefund fehlt neben der Bestellung");
  const openNote = panel.getByTestId("review-note-open");
  const expectedOpen = expectedNote.split(/\r?\n[ \t]*\r?\n/).filter(s => /^OFFEN:[ \t]*\r?\n\S/i.test(s));
  assert(JSON.stringify(await openNote.allTextContents()) === JSON.stringify(expectedOpen), "Explizite offene Notizabschnitte verändert");
  assert(await openNote.first().isVisible(), "Offene Notizabschnitte sind versteckt");
  assert(!await readableNote.isVisible(), "Hintergrund verdeckt weiterhin die offenen Punkte");
  const nextAction = panel.getByTestId("review-next-action");
  assert(await nextAction.evaluate((el) => !!(el.compareDocumentPosition(document.querySelector('[data-testid="review-comparison"]')) & Node.DOCUMENT_POSITION_FOLLOWING)), "Nächste Aufgabe steht weiterhin nach dem Vergleich");
  assert(await panel.getByLabel("Produktionsliste", { exact: true }).inputValue() === reviewDraft.approval.priority, "Verschobene Produktionsliste verliert ihre Auswahl");
  assert(await panel.getByLabel(/^Datei: /).count() === prepared.attachments.length, "Dateigruppe verliert eine Dateiauswahl");
  const originalDrawingLink = drawingSection.getByRole("link", { name: `Originalzeichnung öffnen · ${currentDrawing.name}`, exact: true });
  assert(await originalDrawingLink.getAttribute("href") === currentDrawing.href, "Aktueller Zeichnungslink verändert");
  for (const old of prepared.documents.filter(d => d.supersededById)) assert(!(await drawingSection.innerText()).includes(old.name), "Ersetzte Zeichnung erscheint als aktueller Befund");
  assert(!await release.isEnabled(), "Lesbare Prüfnote umgeht offene Dateientscheidungen");
  assert(await panel.getByText("Noch erforderliche Angaben und Dateiauswahl", { exact: true }).isVisible(), "Pflichtliste bleibt irreführend beschriftet");
  for (const width of [390, 1440]) {
    await reviewPage.setViewportSize({ width, height: 1000 });
    const [boughtBox, drawingBox] = await Promise.all([comparison.locator("fieldset").boundingBox(), drawingSection.boundingBox()]);
    assert(width < 1024 ? drawingBox.y >= boughtBox.y + boughtBox.height : drawingBox.x >= boughtBox.x + boughtBox.width, "Vergleich folgt nicht der Bildschirmbreite");
    assert(!await reviewPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), "Prüfhinweise laufen horizontal über");
    if (process.env.SALES_VERGABE_UI_OVERVIEW_SCREENSHOT) await panel.screenshot({ path: process.env.SALES_VERGABE_UI_OVERVIEW_SCREENSHOT.replace(".png", `-${width}.png`) });
  }
  await panel.getByRole("button", { name: "Nächsten offenen Punkt ansehen", exact: true }).click();
  await reviewPage.waitForFunction(id => document.activeElement?.getAttribute("data-review-field") === `drawing.${id}`, currentDrawing.id);
  await panel.getByText("Vollständige Prüfnote und Hintergrund", { exact: true }).click();
  await readableNote.waitFor({ state: "visible" });
  assert(await readableNote.textContent() === expectedNote, "Aufklappen kürzt die ursprüngliche Prüfnote");
  for (const width of [390, 1440]) {
    await reviewPage.setViewportSize({ width, height: 1000 });
    assert(!await readableNote.evaluate(e => e.scrollHeight > e.clientHeight + 1), "Geöffnete Prüfnote verlangt inneres Scrollen");
    assert(!await reviewPage.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), "Geöffnete Prüfnote läuft horizontal über");
  }
  await panel.getByText("Prüfnote bearbeiten", { exact: true }).click();
  assert(await panel.getByLabel("Interne Prüfnote", { exact: true }).isVisible(), "Bestehender Notizeditor nicht erreichbar");
  assert(await panel.getByLabel("Interne Prüfnote", { exact: true }).inputValue() === expectedNote, "Bearbeiten öffnet nicht die bestehende Prüfnote");
  const productionDetails = panel.getByTestId("review-production-details");
  await panel.getByRole("button", { name: "Text anpassen", exact: true }).focus();
  assert(await panel.getByRole("button", { name: "Text anpassen", exact: true }).isVisible(), "Produktionsangaben sind nicht per Tastatur erreichbar");
  assert((await productionDetails.locator("pre").textContent()) === reviewDraft.approval.description, "Produktionsangaben verlieren den manuellen Text");
  assert(await panel.getByLabel("Produktionsliste", { exact: true }).isVisible(), "Produktionsliste ist nicht erreichbar");
  assert(await panel.getByRole("button", { name: "Automatische Vorschau wiederherstellen", exact: true }).isVisible(), "Wiederherstellung des automatischen Texts fehlt");
  await evidenceDetails.locator("summary").first().click();
  await evidenceDetails.getByText("Bisheriger Titel und Beschreibung", { exact: true }).click();
  assert(await evidenceDetails.getByText(prepared.originalDescription, { exact: true }).isVisible(), "Originalbeschreibung geht im Belegbereich verloren");
  await evidenceDetails.getByText("Geprüfte Korrespondenz und Zuordnung", { exact: true }).click();
  for (const source of prepared.sources.filter(source => prepared.analysis.threads.some(t => t.id === source.threadId))) {
    assert((await evidenceDetails.textContent()).includes(source.text), "Korrespondenz fehlt im Belegbereich");
  }
  await panel.getByRole("button", { name: /Liefertermin (ändern|ergänzen)/ }).click();
  await reviewPage.waitForFunction(() => document.activeElement?.getAttribute("aria-label") === "Lieferdatum");
  await panel.getByRole("button", { name: "Dateiauswahl ändern", exact: true }).click();
  await reviewPage.waitForFunction(() => document.activeElement?.getAttribute("data-review-field") === "file-history");
  for (const a of prepared.attachments) assert(await panel.locator(`[data-review-field="attachments.${a.id}"]`).isVisible(), "Dateiauswahl benötigt versteckten zweiten Öffnungsschritt");
  assert(await productionDetails.getByTestId("review-handoff-summary").getByRole("listitem").count() === prepared.attachments.length, "Abschlussprüfung verliert Dateientscheidung");
  assert(JSON.stringify(reviewDraft) === snapshotBeforeNavigation && draftSaves.length === savesBeforeNavigation && reviewPosts.length === 0, "Hinweis-/Zeichnungsnavigation schreibt den Entwurf oder startet Produktion");
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(JSON.stringify(reviewDraft) === snapshotBeforeNavigation && await readableNote.textContent() === expectedNote, "Neuladen verändert manuellen Text, Entscheidungen oder Prüfnote");
  // A quiet case must not acquire an empty warning or a new release prerequisite.
  prepared.analysis = { summary: "Keine zusätzlichen Rückfragen", threads: [], changes: [] };
  prepared.documents = [{ ...currentDrawing, recommendation: "keep", findings: [] }];
  reviewDraft = { ...reviewDraft, requestedDeliveryDate: "2026-06-18", manualTextNeedsReview: false, approval: { ...reviewDraft.approval, decisions: {},
    operatorNote: "", attachments: Object.fromEntries(prepared.attachments.map(a => [a.id, "keep"])) } };
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await readableNote.count() === 0, "Einfacher Fall zeigt eine leere Prüfnote");
  reviewDraft.approval.operatorNote = "Telefonisch bestätigt: Montage vor Ort noch abstimmen.\n\nKeine automatisch erfasste Frage.";
  await reviewPage.reload();
  await reviewPage.getByRole("button", { name: "Vergabe prüfen", exact: true }).click();
  await panel.getByText(/^Gespeichert /).waitFor();
  assert(await readableNote.isVisible() && await readableNote.textContent() === reviewDraft.approval.operatorNote, "Freie Prüfnote ohne OFFEN-Markierung wird versteckt oder gekürzt");
  assert(await panel.getByTestId("review-note-open").count() === 0, "Freie Prüfnote wird als offene Entscheidung interpretiert");
  assert(await release.isEnabled(), "Darstellungsfix fügt dem einfachen Fall eine Freigabesicherung hinzu");
  assert(reviewPosts.length === 0, "Oberflächentest löst eine Produktionsaktion aus");
  assert(pageErrors.length === 0, `Browser runtime errors: ${pageErrors.join(" | ")}`);
  await reviewPage.close();

  console.log(JSON.stringify({ ok: true, baseUrl: target, posts: posts.map((entry) => entry.body?.action || entry.method), dialogs: dialogs.length, mobileLayout, consoleErrors }, null, 2));
  } catch (error) {
    if (process.env.SALES_VERGABE_UI_FAILURE_SCREENSHOT) {
      const lastPage = browser.contexts().flatMap(context => context.pages()).at(-1);
      if (lastPage) await lastPage.screenshot({ path: process.env.SALES_VERGABE_UI_FAILURE_SCREENSHOT, fullPage: true });
    }
    throw error;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(`Sales-Vergabe UI Smoke fehlgeschlagen: ${error.stack || error.message}`);
  process.exit(1);
});
