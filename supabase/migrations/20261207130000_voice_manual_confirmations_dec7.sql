begin;
-- Rahim approved the reviewed Fabienne notes through 7 December 2026, 12:35 Europe/Berlin.
alter table public.voice_manual_call_confirmations drop constraint voice_manual_call_confirmations_called_at_check;
alter table public.voice_manual_call_confirmations add constraint voice_manual_call_confirmations_called_at_check
 check(called_at >= '2026-11-30T23:00:00Z' and called_at < '2026-12-07T11:36:00Z');
comment on table public.voice_manual_call_confirmations is 'Rahim-approved 1-7 Dec 2026 through 12:35 Europe/Berlin exception for Fabienne. Source note timestamp is conservative call evidence, not measured duration. No automatic note ingestion.';
notify pgrst,'reload schema';
commit;
