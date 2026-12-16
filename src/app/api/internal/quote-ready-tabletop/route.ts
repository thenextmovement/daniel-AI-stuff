import { NextResponse } from "next/server";
import { isInternalRequestAuthorized } from "@/lib/ops/seventeen-track";
import {
  MAX_TABLETOP_ARTWORK_BYTES,
  renderTabletopArtwork,
  TabletopArtworkError,
} from "@/lib/ops/tabletop-render";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const error = (code: string, status: number) => NextResponse.json({ error: code }, { status, headers });

  if (!isInternalRequestAuthorized(request.headers)) return error("unauthorized", 401);
  if (!request.body) return error("artwork_missing", 422);
  if (Number(request.headers.get("content-length")) > MAX_TABLETOP_ARTWORK_BYTES) {
    return error("artwork_too_large", 413);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      size += part.value.byteLength;
      if (size > MAX_TABLETOP_ARTWORK_BYTES) {
        await reader.cancel();
        return error("artwork_too_large", 413);
      }
      chunks.push(part.value);
    }

    const header = request.headers.get("x-tabletop-light") ?? "";
    if (header.length > 720) return error("invalid_light", 400);
    let requested: string;
    try {
      requested = decodeURIComponent(header);
    } catch {
      return error("invalid_light", 400);
    }
    const fromMockup = request.headers.get("x-tabletop-source") === "mockup";
    const { png, shape } = await renderTabletopArtwork(Buffer.concat(chunks, size), requested, fromMockup);
    return NextResponse.json({ data: [{ b64_json: png.toString("base64") }], tabletopShape: shape }, { headers });
  } catch (cause) {
    if (cause instanceof TabletopArtworkError) return error(cause.message, 422);
    console.error("Quote Ready tabletop rendering failed", cause instanceof Error ? cause.name : "unknown");
    return error("tabletop_render_failed", 500);
  } finally {
    reader.releaseLock();
  }
}
