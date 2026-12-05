alter table public.voice_hot_lead_actions
 add column agreement_channel text check (agreement_channel in ('phone','email','note')),
 add column agreement_evidence text check (length(agreement_evidence) between 5 and 1000);

-- Keep the existing atomic write/undo/revision contract. The operator explicitly
-- records a customer agreement; a missed-call retry never calls this function.
create function public.save_voice_agreed_callback(
 p_request_id uuid,p_customer_id uuid,p_source_at timestamptz,p_due_date date,p_due_at timestamptz,
 p_revision integer,p_stage smallint,p_action_id uuid,p_captured_at timestamptz,
 p_channel text,p_evidence text
) returns public.voice_hot_lead_state language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.voice_hot_lead_state; a public.voice_hot_lead_actions;
begin
 if p_channel is null or p_channel not in ('phone','email','note') or p_evidence is null or length(trim(p_evidence)) not between 5 and 1000 then raise exception 'invalid_callback_evidence'; end if;
 perform 1 from public.master_requests where id=p_request_id and customer_id=p_customer_id for update;
 if not found then raise exception 'hot_lead_customer_mismatch'; end if;
 select * into a from public.voice_hot_lead_actions where id=p_action_id;
 if found and (a.agreement_channel is distinct from p_channel or a.agreement_evidence is distinct from trim(p_evidence) or a.undone_at is not null) then raise exception 'hot_lead_action_conflict'; end if;
 s:=public.save_voice_hot_lead_v2(p_request_id,p_customer_id,'scheduled',p_source_at,p_due_date,p_due_at,p_revision,p_stage,p_action_id,p_captured_at);
 update public.voice_hot_lead_actions set agreement_channel=p_channel,agreement_evidence=trim(p_evidence) where id=p_action_id;
 return s;
end $$;
revoke all on function public.save_voice_agreed_callback(uuid,uuid,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz,text,text) from public,anon,authenticated;
grant execute on function public.save_voice_agreed_callback(uuid,uuid,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz,text,text) to service_role;

create view public.voice_callback_provenance with (security_invoker=true) as
select s.request_id,
 case when missed.id is not null then 'retry'
      when a.agreement_channel is not null and length(trim(a.agreement_evidence))>=5 then 'agreed'
      else 'unknown' end as kind,
 a.agreement_channel as channel,a.agreement_evidence as evidence,missed.created_at as missed_at,missed.stage as missed_stage
from public.voice_hot_lead_state s
left join lateral (
 select a.* from public.voice_hot_lead_actions a
 where a.request_id=s.request_id and a.customer_id=s.customer_id and a.action='scheduled' and a.undone_at is null
 and a.revision<=s.revision and a.due_date is not distinct from s.due_date and a.due_at is not distinct from s.due_at
 order by a.revision desc limit 1
) a on true
left join public.voice_hot_lead_actions missed on missed.request_id=s.request_id
 and missed.action='not_reached' and missed.undone_at is null
 and a.id=md5(missed.id::text||':missed-followup')::uuid
where s.status='scheduled';
revoke all on public.voice_callback_provenance from public,anon,authenticated;
grant select on public.voice_callback_provenance to service_role;
