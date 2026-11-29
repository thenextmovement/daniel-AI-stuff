# OPS Pilot Rahim

User-approved scope: dedicated Placetel endpoint3722821, browser audio and real termination, only +4915904209999 and Rahim staff c618927b-6b4e-425d-917a-be72e7b905bf. Existing phones/Notify API/routing unchanged.

## Architecture
Isolated Asterisk PJSIP/WebRTC gateway with server-only Placetel credentials. Browser calls a one-use UUID, never an arbitrary telephone number. Authenticated OPS creates a staff/device/customer/request-bound reservation before SIP invite. Controller uses Asterisk ARI channel IDs for both call legs, ends both on cancellation, persists actual answered/end events. No retry of uncertain origination. SIP transport terminates TLS through existing proxy; ARI and controller APIs remain private. Gateway journal persists pending writes across restart; Supabase projection required before claiming tracking complete.

## Tasks
1. Verify dedicated endpoint and existing server/ports (done).
2. Test durable reservations, allowlist/ownership, cancellation before/during origination, late answer, restart and talk-time boundaries. Implement controller.
3. Add Asterisk configuration generator and isolated container registration; test synthetic SIP without real numbers first.
4. Add authenticated OPS pilot endpoint and browser UI, preserving softphone for non-pilot use. Test permissions and double action.
5. Add idempotent Supabase tracking projection; no commissions calculated in pilot.
6. Review/rebase/PR/build/isolated preview; deploy exact reviewed main commit through Coolify and verify health.
7. Real selftest only Rahim: ringing cancel, connected hangup, remote hangup, >=60-second talk duration, no redial, stored staff/customer/stage evidence.

## Review focus
No hangup URI, no DELETE Placetel call records, no customer call without explicit user start, no false success on timeout, no generated provider timestamps, no credentials in logs/git/browser Placetel response, no direct public ARI, no other employee enabled. WebRTC user secret is restricted to one-use server authorizations and never permits arbitrary destinations. Fail closed on lost event connection. No recording/consent claims without actual implementation.
