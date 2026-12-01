begin;
-- Explicit operator-approved exception for the launch day; never fabricate provider duration.
create table public.voice_manual_call_confirmations (
 id uuid primary key default gen_random_uuid(),
 source_note_id uuid not null unique,
 request_id text not null,
 customer_id uuid not null references public.master_customers(id),
 staff_id uuid not null references public.voice_staff(id)
  check(staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202'),
 called_at timestamptz not null check(called_at >= '2026-11-30T23:00:00Z' and called_at < '2026-12-01T23:00:00Z'),
 confirmed_by uuid not null references public.voice_staff(id),
 confirmed_at timestamptz not null default now(),
 confirmation_reason text not null check(length(confirmation_reason)>0),
 source_snapshot jsonb not null,
 revoked_at timestamptz
);
alter table public.voice_manual_call_confirmations enable row level security;
revoke all on public.voice_manual_call_confirmations from public,anon,authenticated;
grant select,insert,update on public.voice_manual_call_confirmations to service_role;
create index voice_manual_call_customer on public.voice_manual_call_confirmations(customer_id,called_at) where revoked_at is null;
comment on table public.voice_manual_call_confirmations is 'Rahim-approved 1 Dec 2026 launch-day exception for Fabienne. Source note timestamp is conservative call evidence, not measured duration. No automatic note ingestion.';

create or replace view public.voice_commission_attribution with(security_invoker=true) as
 select o.offer_id,o.request_id,o.customer_id,o.signed_at,o.sign_net_cents,o.extras_net_cents,o.review_reason,o.excluded,
 c.id qualifying_call_id,c.staff_id,c.answered_at,c.ended_at,c.talk_seconds,c.stage as call_stage,c.status_snapshot,
 to_char(o.signed_at at time zone 'Europe/Berlin','YYYY-MM') as commission_month,
 m.id manual_confirmation_id,
 case when c.id is not null then 'provider_confirmed' when m.id is not null then 'manually_confirmed' end as confirmation_source,
 coalesce(c.staff_id,m.staff_id) attributed_staff_id
 from public.voice_commission_offers o
 left join lateral (
 select v.* from public.voice_pilot_calls v
 where v.customer_id=o.customer_id and v.staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202'
 and v.direction='outbound' and v.state='ended' and v.duration_confirmed
 and v.talk_seconds>=60 and v.ended_at-v.answered_at>=interval '60 seconds'
 and v.created_at>='2026-12-01 00:00:00 Europe/Berlin'::timestamptz
 and v.answered_at>=v.created_at and v.ended_at<=o.signed_at
 and v.ended_at>=o.signed_at-interval '30 days'
 order by v.ended_at desc,v.id limit 1
 ) c on true
 left join lateral (
 select v.* from public.voice_manual_call_confirmations v
 where c.id is null and v.customer_id=o.customer_id and v.revoked_at is null
 and v.called_at<=o.signed_at and v.called_at>=o.signed_at-interval '30 days'
 order by v.called_at desc,v.id limit 1
 ) m on true;
revoke all on public.voice_commission_attribution from public,anon,authenticated;
grant select on public.voice_commission_attribution to service_role;

create function public.voice_commission_coverage(p_month text) returns jsonb
language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare month_start timestamptz; month_end timestamptz; result jsonb;
begin
 if p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_month<'2026-12' then raise exception 'invalid_month';end if;
 month_start:=(p_month||'-01')::timestamp at time zone 'Europe/Berlin';
 month_end:=((p_month||'-01')::date+interval '1 month') at time zone 'Europe/Berlin';
 with month_requests as (
  select distinct request_id from master_requests
  where created_at>=month_start and created_at<month_end and nullif(request_id,'') is not null
 ), calls as (
  select request_id,false manual from voice_pilot_calls
  where staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202' and direction='outbound'
  and created_at>=month_start and created_at<month_end and revision>0
  and (answered_at is not null or nullif(tracking_snapshot->>'agentChannel','') is not null)
  union all
  select request_id,true from voice_manual_call_confirmations
  where called_at>=month_start and called_at<month_end and revoked_at is null
 ), distinct_calls as (select request_id,bool_or(manual) manual from calls group by request_id)
 select jsonb_build_object(
  'totalRequests',(select count(*) from month_requests),
  'calledRequests',(select count(*) from month_requests r join distinct_calls c using(request_id)),
  'allCalledRequests',(select count(*) from distinct_calls),
  'manuallyConfirmedRequests',(select count(*) from distinct_calls where manual)
 ) into result;
 return result;
end $$;
revoke all on function public.voice_commission_coverage(text) from public,anon,authenticated;
grant execute on function public.voice_commission_coverage(text) to service_role;

-- Keep manual evidence visible in the existing customer history, distinctly labelled.
do $$
declare definition text;
begin
 select pg_get_viewdef('public.voice_customer_events'::regclass,true) into definition;
 execute 'create or replace view public.voice_customer_events with(security_invoker=true) as '||rtrim(definition,E';\n ')||$view$
 union all
 select m.customer_id,'manual-call:'||m.id,m.called_at,'call'::text,
 'Anruf manuell bestätigt'::text,
 'Fabienne · Ausgehend · Manuell bestätigt durch Rahim · Ausnahme 01.12.2026, Gesprächsdauer nicht gemessen'::text,
 m.request_id,null::uuid
 from public.voice_manual_call_confirmations m where m.revoked_at is null
 $view$;
end $$;
notify pgrst,'reload schema';
commit;
