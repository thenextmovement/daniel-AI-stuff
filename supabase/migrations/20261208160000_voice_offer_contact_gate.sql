-- Separate an order on a sibling offer from an actual contact restriction.
-- Preserve the existing view and its request/call history columns unchanged.
do $$
declare definition text;
begin
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='voice_hot_lead_candidates' and column_name='contact_blocked') then return; end if;
 definition:=rtrim(pg_get_viewdef('public.voice_hot_lead_candidates'::regclass,true),E'; \n');
 execute 'create or replace view public.voice_hot_lead_candidates with(security_invoker=true) as select c.*,
 (exists(select 1 from public.customer_case_state s where s.request_id in(c.request_id,c.id::text) and s.state in(''handled'',''closed'',''do_not_contact''))
 or exists(select 1 from public.sales_call_cadence_state s where s.request_id in(c.request_id,c.id::text) and s.blocked)
 or exists(select 1 from public.lead_followup_plans p where p.request_id in(c.request_id,c.id::text) and p.contactability_status=''do_not_contact'')
 or exists(select 1 from public.followup_blacklist b where (lower(b.email)=lower(c.email) or lower(b.domain)=lower(split_part(c.email,''@'',2))) and (b.expires_at is null or b.expires_at>now()))) as contact_blocked
 from ('||definition||') c';
end $$;
revoke all on public.voice_hot_lead_candidates from public,anon,authenticated;
grant select on public.voice_hot_lead_candidates to service_role;
