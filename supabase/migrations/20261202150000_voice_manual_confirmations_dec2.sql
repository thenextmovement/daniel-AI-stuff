begin;
-- Explicit Rahim approval for the reviewed notes on 1 and 2 December only.
alter table public.voice_manual_call_confirmations drop constraint voice_manual_call_confirmations_called_at_check;
alter table public.voice_manual_call_confirmations add constraint voice_manual_call_confirmations_called_at_check
 check(called_at >= '2026-11-30T23:00:00Z' and called_at < '2026-12-02T23:00:00Z');
comment on table public.voice_manual_call_confirmations is 'Rahim-approved 1-2 Dec 2026 exception for Fabienne. Source note timestamp is conservative call evidence, not measured duration. No automatic note ingestion.';
do $$
declare definition text;
begin
 select pg_get_viewdef('public.voice_customer_events'::regclass,true) into definition;
 if position('Ausnahme 01.12.2026, Gesprächsdauer nicht gemessen' in definition)=0 then
  raise exception 'Expected manual history label missing';
 end if;
 definition:=replace(definition,'Ausnahme 01.12.2026, Gesprächsdauer nicht gemessen','Manuelle Ausnahme, Gesprächsdauer nicht gemessen');
 execute 'create or replace view public.voice_customer_events with(security_invoker=true) as '||definition;
end $$;
notify pgrst,'reload schema';
commit;
