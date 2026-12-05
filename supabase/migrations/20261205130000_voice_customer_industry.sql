-- Manual industry is independent of the authoritative NT buyer/cadence segment.
alter table public.master_customers add column if not exists voice_industry text
 check (voice_industry is null or (length(btrim(voice_industry)) between 1 and 100 and voice_industry !~ '[[:cntrl:]]'));
create table public.voice_request_industry_history (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null references public.master_requests(id),
 customer_id uuid not null references public.master_customers(id),
 industry text,
 source text not null check(source in ('manual','inherited_manual')),
 actor uuid,
 created_at timestamptz not null default clock_timestamp()
);
create index on public.voice_request_industry_history(request_id,created_at,id);
alter table public.voice_request_industry_history enable row level security;
revoke all on public.voice_request_industry_history from public,anon,authenticated;
grant select,insert on public.voice_request_industry_history to service_role;
create function public.capture_voice_request_industry() returns trigger language plpgsql security definer set search_path='' as $$
declare branch text;
begin
 select voice_industry into branch from public.master_customers where id=new.customer_id and organization_id=new.organization_id;
 if branch is not null then
  insert into public.voice_request_industry_history(request_id,customer_id,industry,source) values(new.id,new.customer_id,branch,'inherited_manual');
 end if;
 return new;
end $$;
revoke all on function public.capture_voice_request_industry() from public,anon,authenticated;
create trigger voice_request_industry_snapshot after insert on public.master_requests for each row execute function public.capture_voice_request_industry();
create function public.save_voice_customer_v3(
 p_customer_id uuid, p_tenant_id uuid, p_expected_updated_at timestamptz,
 p_first_name text, p_last_name text, p_email text, p_phone text,
 p_emails jsonb, p_phones jsonb, p_customer_organization_id uuid,
 p_new_organization_name text, p_actor uuid, p_confirm_email boolean, p_confirm_phone boolean,
 p_industry text, p_request_id text
) returns jsonb language plpgsql security definer set search_path='' set statement_timeout='10s' as $$
declare result jsonb; old_industry text; req_id uuid;
begin
 if not exists(select 1 from public.crm_organizations where id=p_tenant_id and slug='neontrip') then raise exception 'invalid_tenant'; end if;
 if p_industry is not null and (length(btrim(p_industry)) not between 1 and 100 or p_industry ~ '[[:cntrl:]]') then raise exception 'invalid_industry'; end if;
 select voice_industry into old_industry from public.master_customers where id=p_customer_id and organization_id=p_tenant_id for update;
 if not found then raise exception 'customer_not_found'; end if;
 if p_request_id is not null then
  select id into strict req_id from public.master_requests where request_id=p_request_id and customer_id=p_customer_id and organization_id=p_tenant_id;
 end if;
 result:=public.save_voice_customer_v2(p_customer_id,p_tenant_id,p_expected_updated_at,p_first_name,p_last_name,p_email,p_phone,p_emails,p_phones,p_customer_organization_id,p_new_organization_name,p_actor,p_confirm_email,p_confirm_phone);
 if old_industry is distinct from nullif(btrim(p_industry),'') then
  update public.master_customers set voice_industry=nullif(btrim(p_industry),'') where id=p_customer_id;
  -- Retain a timestamped history on every current open deal, including the selected deal.
  insert into public.voice_request_industry_history(request_id,customer_id,industry,source,actor)
  select id,p_customer_id,nullif(btrim(p_industry),''),'manual',p_actor from public.master_requests
  where customer_id=p_customer_id and organization_id=p_tenant_id
  and (id=req_id or status not in ('won','lost','closed','duplicate_closed','internal_test','legacy_ghost'));
 end if;
 return result;
end $$;
revoke all on function public.save_voice_customer_v3(uuid,uuid,timestamptz,text,text,text,text,jsonb,jsonb,uuid,text,uuid,boolean,boolean,text,text) from public,anon,authenticated;
grant execute on function public.save_voice_customer_v3(uuid,uuid,timestamptz,text,text,text,text,jsonb,jsonb,uuid,text,uuid,boolean,boolean,text,text) to service_role;
