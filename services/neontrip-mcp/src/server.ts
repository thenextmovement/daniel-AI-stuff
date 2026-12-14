import {readFileSync} from "node:fs";
import {createBookingService} from "./dhl-booking.js";
import {createDhlShippingApi} from "./dhl-shipping-api.js";
import {createPreviewStore} from "./dhl-preview.js";
import {fetchDhlRates} from "./dhl-rates.js";
import type {DhlPreviewContext} from "./dhl-preview-mcp.js";
import { createServer, type Server as HttpServer } from "node:http";
import { pathToFileURL } from "node:url";
import type { NextFunction, Request, Response } from "express";
import { createMcpExpressApp, getOAuthProtectedResourceMetadataUrl, requireBearerAuth } from "@modelcontextprotocol/express";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { jsonAuditSink, type AuditSink } from "./audit.js";
import { HashedTokenVerifier, QuotingOAuthVerifier } from "./auth.js";
import { loadConfig, missingRequiredServices, type GatewayConfig } from "./config.js";
import { createNeontripMcpServer } from "./mcp.js";
import { NeontripApi } from "./upstream.js";

type RateEntry = { windowStartedAt: number; count: number };

function rateLimiter(requestsPerMinute: number) {
  const buckets = new Map<string, RateEntry>();
  return (request: Request, response: Response, next: NextFunction) => {
    const now = Date.now();
    const key = request.auth?.clientId || request.ip || "unknown";
    const current = buckets.get(key);
    const entry = !current || now - current.windowStartedAt >= 60_000
      ? { windowStartedAt: now, count: 0 }
      : current;
    entry.count += 1;
    buckets.set(key, entry);
    if (entry.count > requestsPerMinute) {
      response.setHeader("Retry-After", "60");
      response.status(429).json({ error: "rate_limit_exceeded" });
      return;
    }
    if (buckets.size > 1_000) {
      for (const [bucketKey, bucket] of buckets) {
        if (now - bucket.windowStartedAt >= 60_000) buckets.delete(bucketKey);
      }
    }
    next();
  };
}

export function createGatewayApp(options: {
  config: GatewayConfig;
  fetchImpl?: typeof fetch;
  audit?: AuditSink;
  dhlPreview?: DhlPreviewContext;
}) {
  const { config } = options;
  const dhlPreview: DhlPreviewContext = options.dhlPreview ?? {store:createPreviewStore(), rates: async (draft: import("./dhl-preview.js").Draft) => {
    if (!config.dhl) return {offers:[],warnings:["DHL-API-Zugang fehlt. Keine echten Tarife verfügbar."]};
    return fetchDhlRates(draft,config.dhl,options.fetchImpl);
  }};
  const app = createMcpExpressApp({
    host: config.host,
    allowedHosts: config.allowedHosts,
    // The SDK enables its default Origin guard only for loopback binds.
    // Production containers bind 0.0.0.0, so supply an explicit allowlist.
    allowedOrigins: config.allowedOrigins.length ? config.allowedOrigins : [config.publicUrl.hostname],
    jsonLimit: "28mb",
  });
  app.disable("x-powered-by");
  app.use((_request, response, next) => {
    response.setHeader("Cache-Control", "no-store");
    response.setHeader("X-Content-Type-Options", "nosniff");
    response.setHeader("Referrer-Policy", "no-referrer");
    next();
  });

  app.get("/health/live", (_request, response) => response.json({ ok: true, commit: config.releaseCommit || "unknown", ...(dhlPreview.booking?{dhlBookingEnabled:true}:{}) }));
  app.get("/health/ready", (_request, response) => {
    const missing = missingRequiredServices(config);
    response.status(missing.length ? 503 : 200).json({ ok: missing.length === 0 });
  });

  const oauthVerifier = config.quotingOAuth && new QuotingOAuthVerifier(config.quotingOAuth, config.publicUrl);
  const verifier = new HashedTokenVerifier(config.identities, config.publicUrl, oauthVerifier);
  const resourceMetadataUrl = config.quotingOAuth && getOAuthProtectedResourceMetadataUrl(config.publicUrl);
  if (config.quotingOAuth && resourceMetadataUrl) {
    const issuer = config.quotingOAuth.issuer.href.replace(/\/$/, "");
    app.get(new URL(resourceMetadataUrl).pathname, (_request, response) => response.json({
      resource: config.publicUrl.href,
      authorization_servers: [issuer],
      scopes_supported: ["quoting:read"],
      bearer_methods_supported: ["header"],
    }));
  }
  const api = new NeontripApi(config, options.fetchImpl);
  if(config.dhlBookingDirectory){
    if(config.env==="production"&&!readFileSync("/proc/self/mountinfo","utf8").split("\n").some(line=>line.split(" ")[4]===config.dhlBookingDirectory))throw Error("Dauerhafter DHL-Speicher ist nicht gemountet; Buchung gesperrt.");
    if(!config.dhl)throw Error("DHL-Zugang fehlt für Buchung.");
    dhlPreview.booking=createBookingService({directory:config.dhlBookingDirectory,previews:dhlPreview.store,rates:dhlPreview.rates,...createDhlShippingApi(config.dhl,options.fetchImpl),alert:(actionId,code)=>api.notifyWriteFailure({tool:"ops_dhl_book_shipment",actionId,code:"MCP_"+code.toUpperCase()})});
  }
  const handler = createMcpHandler(
    async ({ authInfo }) => {
      let nativeOffersCatalog: Record<string, unknown>[] = [];
      let nativeOffersError: string | undefined;
      if (authInfo?.extra?.role === "operator" && authInfo.scopes.includes("offers:full")) {
        try {
          let cursor: string | undefined;
          const cursors = new Set<string>();
          do {
            const catalog = await api.nativeOffers(authInfo.token, "tools/list", cursor ? {cursor} : {});
            if (!Array.isArray(catalog.tools)) throw new Error("invalid_catalog");
            nativeOffersCatalog.push(...catalog.tools);
            cursor = typeof catalog.nextCursor === "string" ? catalog.nextCursor : undefined;
            if (cursor && (cursors.has(cursor) || cursors.size >= 20)) throw new Error("invalid_catalog_pagination");
            if (cursor) cursors.add(cursor);
          } while (cursor);
        } catch { nativeOffersCatalog = []; nativeOffersError = "Der persönliche native Angebotszugang ist nicht verfügbar; vollständige Angebotsfunktionen sind nicht einsatzbereit."; }
      }
      return createNeontripMcpServer({
      config,
      dhlPreview,
      authInfo,
      api,
      audit: options.audit || jsonAuditSink, nativeOffersCatalog, nativeOffersError,
    });
    },
    {
      legacy: "stateless",
      responseMode: "json",
      onerror: (error) => process.stderr.write(`${JSON.stringify({ event: "mcp_protocol_error", message: error.message })}\n`),
    },
  );
  const nodeHandler = toNodeHandler(handler, {
    onerror: (error) => process.stderr.write(`${JSON.stringify({ event: "mcp_adapter_error", message: error.message })}\n`),
  });

  app.all(
    "/mcp",
    rateLimiter(config.requestsPerMinute * 4),
    requireBearerAuth({ verifier, resourceMetadataUrl }),
    rateLimiter(config.requestsPerMinute),
    (request, response, next) => {
      void nodeHandler(request, response, request.body).catch(next);
    },
  );

  app.use((error: unknown, _request: Request, response: Response, _next: NextFunction) => {
    if (response.headersSent) return;
    const type = error && typeof error === "object" && "type" in error ? error.type : null;
    if (type === "entity.parse.failed") response.status(400).json({ error: "invalid_json" });
    else if (type === "entity.too.large") response.status(413).json({ error: "request_too_large" });
    else response.status(500).json({ error: "internal_error" });
  });
  return { app, close: handler.close };
}

export function startGateway(config = loadConfig()): HttpServer {
  const { app, close } = createGatewayApp({ config });
  const server = createServer(app);
  server.listen(config.port, config.host, () => {
    process.stdout.write(`${JSON.stringify({ event: "mcp_started", host: config.host, port: config.port })}\n`);
  });
  const shutdown = () => {
    server.close(() => void close().finally(() => process.exit(0)));
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) startGateway();
