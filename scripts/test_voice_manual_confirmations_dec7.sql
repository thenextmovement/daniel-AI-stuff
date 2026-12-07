\set ON_ERROR_STOP on
-- Isolated PostgreSQL only. Existing approvals survive, the exact new minute is bounded.
create table public.voice_manual_call_confirmations(
 called_at timestamptz not null constraint voice_manual_call_confirmations_called_at_check
 check(called_at >= '2026-11-30T23:00:00Z' and called_at < '2026-12-04T23:00:00Z')
);
insert into voice_manual_call_confirmations values ('2026-11-30T23:00:00Z'),('2026-12-04T22:59:59Z');
\ir ../supabase/migrations/20261207130000_voice_manual_confirmations_dec7.sql
begin;
insert into voice_manual_call_confirmations values ('2026-12-07T08:34:33Z'),('2026-12-07T11:35:59.999999Z');
do $$begin
 if (select count(*) from voice_manual_call_confirmations)<>4 then raise exception 'existing approvals lost';end if;
 begin
  insert into voice_manual_call_confirmations values ('2026-12-07T11:36:00Z');
  raise exception 'post cutoff accepted';
 exception when check_violation then null;end;
 begin
  insert into voice_manual_call_confirmations values ('2026-11-30T22:59:59Z');
  raise exception 'pre launch accepted';
 exception when check_violation then null;end;
end $$;
rollback;
