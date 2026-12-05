-- Request-bound, service-only cache. No customer status, notes or call records are changed.
create table public.voice_lead_assessments (
 request_id uuid primary key references public.master_requests(id) on delete cascade,
 customer_id uuid not null references public.master_customers(id),
 status text not null check(status in ('processing','ready','failed')),
 lease_id uuid not null, lease_until timestamptz not null,
 source_hash text, assessment jsonb, model text,
 assessed_at timestamptz, updated_at timestamptz not null default now(),
 check(assessment is null or jsonb_typeof(assessment)='object')
);
alter table public.voice_lead_assessments enable row level security;
revoke all on public.voice_lead_assessments from public,anon,authenticated;
grant select,insert,update,delete on public.voice_lead_assessments to service_role;
create function public.claim_voice_lead_assessment(p_request uuid,p_customer uuid,p_lease uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare claimed uuid;
begin
 if not exists(select 1 from public.master_requests where id=p_request and customer_id=p_customer) then raise exception 'request_customer_mismatch'; end if;
 insert into public.voice_lead_assessments(request_id,customer_id,status,lease_id,lease_until)
 values(p_request,p_customer,'processing',p_lease,now()+interval '3 minutes')
 on conflict(request_id) do update set status='processing',lease_id=p_lease,lease_until=now()+interval '3 minutes',updated_at=now()
 where voice_lead_assessments.lease_until<now()
 returning request_id into claimed;
 return claimed is not null;
end $$;
revoke all on function public.claim_voice_lead_assessment(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_voice_lead_assessment(uuid,uuid,uuid) to service_role;

