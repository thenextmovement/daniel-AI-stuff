begin;
-- Rahim explicitly confirmed all reviewed customer notes on 3 and 4 December as Fabienne's mobile calls.
alter table public.voice_manual_call_confirmations drop constraint voice_manual_call_confirmations_called_at_check;
alter table public.voice_manual_call_confirmations add constraint voice_manual_call_confirmations_called_at_check
 check(called_at >= '2026-11-30T23:00:00Z' and called_at < '2026-12-04T23:00:00Z');
comment on table public.voice_manual_call_confirmations is 'Rahim-approved 1-4 Dec 2026 exception for Fabienne. Source note timestamp is conservative call evidence, not measured duration. No automatic note ingestion.';
notify pgrst,'reload schema';
commit;
