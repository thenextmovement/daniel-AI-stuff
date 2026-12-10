begin;
alter table public.voice_pilot_calls alter column customer_id drop not null, alter column request_id drop not null;
alter table public.voice_pilot_calls drop constraint voice_pilot_calls_stage_check;
alter table public.voice_pilot_calls add constraint voice_pilot_calls_stage_check check(stage in ('request','offer','follow_up','free'));
alter table public.voice_pilot_calls add constraint voice_pilot_calls_binding_check check(
 (stage='free' and request_id is null) or
 (stage<>'free' and customer_id is not null and request_id is not null));
-- Customer-only calls have no invented request; expose their transcript in the customer's history.
do $$
declare definition text;
begin
 definition:=rtrim(pg_get_viewdef('public.voice_customer_events'::regclass,true),E'; \n');
 definition:=replace(definition,'WHEN ''request''::text THEN ''Anfrage''::text','WHEN ''free''::text THEN ''Freier Anruf''::text WHEN ''request''::text THEN ''Anfrage''::text');
 execute 'create or replace view public.voice_customer_events with(security_invoker=true) as '||definition||$view$
 union all
 select p.customer_id,'session:'||s.id,s.started_at,'transcript'::text,'Telefonat'::text,
 coalesce(nullif(s.summary,''),'Keine Zusammenfassung gespeichert.'),null::text,s.id
 from public.voice_pilot_calls p join public.voice_call_sessions s on s.id=p.transcript_session_id
 where p.stage='free' and p.customer_id is not null and s.bound_request_id is null
 and s.transcript_storage_enabled and s.mode<>'internal_test' and s.consent_status='confirmed'
 $view$;
end $$;
notify pgrst,'reload schema';
commit;
