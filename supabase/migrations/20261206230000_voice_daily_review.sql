-- One NEONTRIP workspace queue, service-only. No customer status mutations.
create table public.voice_daily_review (
 id boolean primary key default true check(id),
 revision bigint not null default 0,
 state jsonb not null default '{"active":null,"version":0,"job":null}',
 lease_id uuid,lease_until timestamptz,
 updated_at timestamptz not null default now()
);
insert into public.voice_daily_review(id) values(true);
alter table public.voice_daily_review enable row level security;
revoke all on public.voice_daily_review from public,anon,authenticated;
grant select on public.voice_daily_review to service_role;
create function public.cas_voice_daily_review(p_revision bigint,p_state jsonb,p_lease uuid default null)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.voice_daily_review set state=p_state,revision=revision+1,updated_at=now() where id and revision=p_revision and (p_lease is null or (lease_id=p_lease and lease_until>now()));
 return found;
end $$;
create function public.lease_voice_daily_review(p_lease uuid,p_release boolean default false)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_release then
 update public.voice_daily_review set lease_id=null,lease_until=null where id and lease_id=p_lease;
 else
 update public.voice_daily_review set lease_id=p_lease,lease_until=now()+interval '5 minutes'
 where id and (lease_until is null or lease_until<now() or lease_id=p_lease);
 end if;
 return found;
end $$;
create function public.claim_voice_lead_review(p_request uuid,p_customer uuid,p_lease uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare claimed uuid;
begin
 if not exists(select 1 from public.master_requests where id=p_request and customer_id=p_customer) then raise exception 'request_customer_mismatch'; end if;
 insert into public.voice_lead_assessments(request_id,customer_id,status,lease_id,lease_until)
 values(p_request,p_customer,'processing',p_lease,now()+interval '3 minutes')
 on conflict(request_id) do update set status='processing',lease_id=p_lease,lease_until=now()+interval '3 minutes',updated_at=now()
 where voice_lead_assessments.status<>'processing' or voice_lead_assessments.lease_until<now()
 returning request_id into claimed;
 return claimed is not null;
end $$;
revoke all on function public.cas_voice_daily_review(bigint,jsonb,uuid),public.lease_voice_daily_review(uuid,boolean),public.claim_voice_lead_review(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.cas_voice_daily_review(bigint,jsonb,uuid),public.lease_voice_daily_review(uuid,boolean),public.claim_voice_lead_review(uuid,uuid,uuid) to service_role;
