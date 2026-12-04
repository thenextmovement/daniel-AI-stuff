-- Run in an empty disposable database, with -v migration=<coverage function file>.
\set ON_ERROR_STOP on
create role anon;
create role authenticated;
create role service_role;
create table master_requests(request_id text, customer_id uuid, title text, created_at timestamptz);
create table voice_pilot_calls(request_id text,customer_id uuid,staff_id uuid,direction text,created_at timestamptz,revision int,answered_at timestamptz,tracking_snapshot jsonb);
create table voice_manual_call_confirmations(request_id text,customer_id uuid,called_at timestamptz,revoked_at timestamptz);
\i :migration
insert into master_requests values
 ('old',null,'Echter Kunde','2026-11-01'),
 ('new',null,'Testlabor Berlin','2026-12-01'),
 ('internal',null,'Interner Formulartest','2026-12-01'),
 ('test',null,'TEST NEONTRIP NTTEST-01','2026-12-01'),
 ('before',null,'Vor Monatsbeginn','2026-11-01'),
 ('after',null,'Nach Monatsende','2026-12-01'),
 ('revoked',null,'Widerrufen','2026-12-01'),
 ('testcustomer','de295af8-bbb0-4c68-b9be-0c7517b48866','Interner Kunde','2026-12-01');
insert into voice_manual_call_confirmations(request_id,customer_id,called_at) values
 ('old',null,'2026-11-30 23:00:00+00'),
 ('new',null,'2026-12-31 22:59:59+00'),
 ('new',null,'2026-12-04 12:00:00+00'),
 ('internal',null,'2026-12-04 12:00:00+00'),
 ('test',null,'2026-12-04 12:00:00+00'),
 ('testcustomer','de295af8-bbb0-4c68-b9be-0c7517b48866','2026-12-04 12:00:00+00'),
 ('before',null,'2026-11-30 22:59:59+00'),
 ('after',null,'2026-12-31 23:00:00+00');
insert into voice_manual_call_confirmations values ('revoked',null,'2026-12-04','2026-12-04');
insert into voice_pilot_calls values
 ('old',null,'0f828912-0611-4c89-a8d5-89ff52a6c202','outbound','2026-12-04',1,'2026-12-04','{}'),
 ('after',null,'00000000-0000-0000-0000-000000000001','outbound','2026-12-04',1,'2026-12-04','{}');
do $$declare result jsonb;begin
 result:=public.voice_commission_coverage('2026-12');
 if result<> '{"totalRequests":3,"calledRequests":1,"allCalledRequests":2,"manuallyConfirmedRequests":2}'::jsonb then
  raise exception 'Unexpected coverage: %',result;
 end if;
end $$;
