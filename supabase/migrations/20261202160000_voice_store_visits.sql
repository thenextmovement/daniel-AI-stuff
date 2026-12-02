begin;
create table public.voice_store_visits (
 id uuid primary key,
 request_id text not null,
 customer_id uuid not null references public.master_customers(id),
 staff_id uuid not null references public.voice_staff(id) default '0f828912-0611-4c89-a8d5-89ff52a6c202' check(staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202'),
 visited_at timestamptz not null check(visited_at>='2026-11-30T23:00:00Z' and visited_at=date_trunc('minute',visited_at)),
 recorded_by uuid not null references public.voice_staff(id),
 recorded_at timestamptz not null default now(),
 revoked_at timestamptz,
 unique(request_id,staff_id,visited_at)
);
alter table public.voice_store_visits enable row level security;
revoke all on public.voice_store_visits from public,anon,authenticated;
grant select,insert,update on public.voice_store_visits to service_role;
create index voice_store_visit_customer on public.voice_store_visits(customer_id,visited_at) where revoked_at is null;
create function public.record_voice_store_visit(p_id uuid,p_request_id text,p_customer_id uuid,p_visited_at timestamptz,p_actor uuid) returns jsonb
language plpgsql security invoker set search_path=public,pg_temp as $$
declare customer uuid; saved voice_store_visits; actor_name text;
begin
 if p_id is null or p_visited_at is null or p_visited_at>now() or p_visited_at<'2026-11-30T23:00:00Z' or p_visited_at<>date_trunc('minute',p_visited_at) or p_actor is null or p_actor not in ('0f828912-0611-4c89-a8d5-89ff52a6c202','c618927b-6b4e-425d-917a-be72e7b905bf','0f828912-0611-4c89-a8d5-89ff52a6c201') then
  raise exception 'invalid_store_visit' using errcode='23514';
 end if;
 select min(customer_id::text)::uuid into customer from master_requests where request_id=p_request_id having count(distinct customer_id)=1;
 if customer is null or customer is distinct from p_customer_id then raise exception 'store_visit_request_mismatch' using errcode='23514';end if;
 select * into saved from voice_store_visits where id=p_id;
 if found then
  if saved.request_id is distinct from p_request_id or saved.customer_id is distinct from customer or saved.visited_at is distinct from p_visited_at or saved.revoked_at is not null then raise exception 'store_visit_key_conflict' using errcode='23514';end if;
  return jsonb_build_object('id',saved.id,'visitedAt',saved.visited_at);
 end if;
 insert into voice_store_visits(id,request_id,customer_id,visited_at,recorded_by)
 values(p_id,p_request_id,customer,p_visited_at,p_actor) on conflict(request_id,staff_id,visited_at) do nothing returning * into saved;
 if not found then
  select * into saved from voice_store_visits where request_id=p_request_id and staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202' and visited_at=p_visited_at;
  if saved.revoked_at is not null then raise exception 'store_visit_revoked' using errcode='23514';end if;
 else
  select display_name into actor_name from voice_staff where id=p_actor;
  insert into workflow_audit_log(document_id,workflow_name,action,status,metadata)
  values(p_request_id,'customer_records_console','customer_record_note','success',jsonb_build_object(
   'request_id',p_request_id,'note_kind','note','note_text','Fabienne: persönliche Beratung im Laden am '||to_char(p_visited_at at time zone 'Europe/Berlin','DD.MM.YYYY')||' um '||to_char(p_visited_at at time zone 'Europe/Berlin','HH24:MI')||' Uhr. Für die Provisionszuordnung erfasst.',
   'actor_label',actor_name,'store_visit_id',saved.id,'visited_at',p_visited_at,'recorded_by',p_actor));
 end if;
 return jsonb_build_object('id',saved.id,'visitedAt',saved.visited_at);
end $$;
revoke all on function public.record_voice_store_visit(uuid,text,uuid,timestamptz,uuid) from public,anon,authenticated;
grant execute on function public.record_voice_store_visit(uuid,text,uuid,timestamptz,uuid) to service_role;
create or replace view public.voice_commission_attribution with(security_invoker=true) as
 select o.offer_id,o.request_id,o.customer_id,o.signed_at,o.sign_net_cents,o.extras_net_cents,o.review_reason,o.excluded,
 c.id qualifying_call_id,c.staff_id,c.answered_at,c.ended_at,c.talk_seconds,c.stage as call_stage,c.status_snapshot,
 to_char(o.signed_at at time zone 'Europe/Berlin','YYYY-MM') as commission_month,
 m.id manual_confirmation_id,
 case when c.id is not null then 'provider_confirmed' when m.id is not null then 'manually_confirmed' when s.id is not null then 'store_visit' end as confirmation_source,
 coalesce(c.staff_id,m.staff_id,s.staff_id) attributed_staff_id,
 s.id store_visit_id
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
 ) m on true
 left join lateral (
 select v.* from public.voice_store_visits v
 where c.id is null and m.id is null and v.customer_id=o.customer_id and v.revoked_at is null
 and v.visited_at<=o.signed_at and v.visited_at>=o.signed_at-interval '30 days'
 order by v.visited_at desc,v.id limit 1
 ) s on true;
revoke all on public.voice_commission_attribution from public,anon,authenticated;
grant select on public.voice_commission_attribution to service_role;

notify pgrst,'reload schema';
commit;
