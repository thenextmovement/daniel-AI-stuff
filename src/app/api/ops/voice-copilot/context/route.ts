import { NextRequest, NextResponse } from "next/server";
import { authorizeVoiceCopilotApi, voiceCopilotApiFailure } from "@/lib/ops/voice-copilot-api";
import { getVoiceCustomerContext, searchVoiceCustomerContexts } from "@/lib/ops/voice-knowledge";

import { requireVoiceUuid } from "@/lib/ops/voice-platform-contract";
import { supabaseRequest } from "@/lib/quotes/supabase-rest";
import { listRecentPhoneCalls } from "@/lib/ops/voice-recent-calls";
import { listVoiceDirectory } from "@/lib/ops/voice-directory";

import { listPhoneHistoryNotes } from "@/lib/ops/customer-records";

export const dynamic = "force-dynamic";

type HistoryEvent = { id: string; session_id: string | null; occurred_at: string | null };
type PlacetelState = { provider_ended_at: string | null; dispatch_status: string; recording_status: string; dialed_at: string | null; reserved_at: string };
type PlacetelSession = { context_snapshot: {placetel_direct?:boolean}|null; id: string; created_at: string; voice_placetel_calls: PlacetelState | null };

export async function GET(request: NextRequest) {
  const authError = await authorizeVoiceCopilotApi(request);
  if (authError) return authError;
  try {
    if (request.nextUrl.searchParams.get("recentCalls") === "1") return NextResponse.json({ok:true,calls:await listRecentPhoneCalls()},{headers:{"cache-control":"no-store"}});
    if (request.nextUrl.searchParams.get("history") === "1") {
      const id = requireVoiceUuid(request.nextUrl.searchParams.get("customerId"), "Kunde");
      const offset = Number(request.nextUrl.searchParams.get("offset") || 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
        return NextResponse.json({ok:false,error:"invalid_offset"}, {status:400});
      const channel = request.nextUrl.searchParams.get("channel");
      const kinds = channel === "phone" ? "in.(call,transcript)" : channel === "email" ? "in.(inbound,outbound)" : null;
      const rows = await supabaseRequest<HistoryEvent[]>("voice_customer_events", {signal:AbortSignal.timeout(12000)}, {
        select:"id,occurred_at,kind,subject,detail,request_ref,session_id", customer_id:"eq."+id,
        ...(kinds ? {kind:kinds} : {}),
        order:"occurred_at.desc.nullslast,id.asc", offset, limit:21,
      });
      const ref = request.nextUrl.searchParams.get("requestId");
      const brief = offset === 0 && ref && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(ref)
        ? (await Promise.all(["inbound","outbound","transcript"].map(kind =>
          supabaseRequest<HistoryEvent[]>("voice_customer_events",{signal:AbortSignal.timeout(12000)},{
            select:"id,occurred_at,kind,subject,detail,request_ref,session_id",customer_id:"eq."+id,
            request_ref:"in.("+ref+","+ref.slice(0,8)+")",kind:"eq."+kind,order:"occurred_at.desc.nullslast,id.asc",limit:1,
          })))).flat() : [];
      const page = rows.slice(0,20);
      const ids = [...new Set([...page,...brief].flatMap(event => event.session_id ? [event.session_id] : []))];
      const sessions = ids.length ? await supabaseRequest<PlacetelSession[]>("voice_call_sessions", {signal:AbortSignal.timeout(12000)}, {
        select:"id,created_at,context_snapshot,voice_placetel_calls(provider_ended_at,dispatch_status,recording_status,dialed_at,reserved_at)",
        id:"in.("+ids.join(",")+")", idempotency_key:"like.placetel:*", "context_snapshot->>placetel_customer_id":"eq."+id,
      }) : [];
      const notes = channel === "phone" ? await listPhoneHistoryNotes(ids) : [];
      const byId = new Map(sessions.map(session => [session.id,session]));
      function withCallStatus(event: HistoryEvent) {
        const session = event.session_id && byId.get(event.session_id);
        const callNotes = notes.filter(note => note.callId === event.session_id);
        if (!session) return {...event, callNotes};
        const call = session.voice_placetel_calls;
        return { ...event, callNotes, occurred_at: event.occurred_at || call?.dialed_at || call?.reserved_at || session.created_at,
          placetel: { endedAt: call?.provider_ended_at ?? null, dispatch: call?.dispatch_status === "rejected" && call.recording_status === "expired" && !call.dialed_at
            ? "expired" : session.context_snapshot?.placetel_direct && call?.dispatch_status === "accepted" ? "softphone" : call?.dispatch_status ?? "unreserved", recording: call?.recording_status ?? "pending" } };
      }
      return NextResponse.json({ok:true,brief:brief.map(withCallStatus),entries:page.map(withCallStatus),nextOffset:rows.length>20?offset+20:null}, {headers:{"cache-control":"no-store"}});
    }
    if (request.nextUrl.searchParams.get("directory") === "1") {
      const directory = await listVoiceDirectory(
        request.nextUrl.searchParams.get("query") || "",
        Number(request.nextUrl.searchParams.get("offset") || 0),
        request.nextUrl.searchParams.get("customerId"),
      );
      return NextResponse.json({ ok: true, ...directory }, { headers: { "cache-control": "no-store" } });
    }
    const requestId = request.nextUrl.searchParams.get("requestId");
    if (requestId) {
      const context = await getVoiceCustomerContext(requestId, { customerId: request.nextUrl.searchParams.get("customerId"), offerId: request.nextUrl.searchParams.get("offerId"), overview: request.nextUrl.searchParams.get("overview") === "1", activity: request.nextUrl.searchParams.get("activity") === "1" });
      return NextResponse.json({ ok: true, context }, { headers: { "cache-control": "no-store" } });
    }
    const results = await searchVoiceCustomerContexts(request.nextUrl.searchParams.get("query"));
    return NextResponse.json({ ok: true, results }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return voiceCopilotApiFailure(error, "context-read");
  }
}
