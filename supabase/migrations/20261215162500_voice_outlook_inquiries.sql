create or replace view public.voice_hot_lead_candidates with(security_invoker=true) as
select r.id,r.request_id,r.customer_id,r.trello_card_id,r.title,r.created_at,r.status,r.deal_status,
 array(select distinct e.offer_id from public.ops_offer_events e where e.request_id in (r.request_id,r.id::text) and e.offer_id is not null) as offer_ids,
 c.name,c.company,c.company_name,c.email,c.phone,c.additional_phones,
 coalesce(r.final_value,r.estimated_value) as estimated_amount,
 s.status as list_status,s.source_at,s.handled_at,s.due_date,coalesce(s.revision,0) as revision,
 greatest(
  (select max(coalesce(pc.ended_at,pc.answered_at,pc.created_at)) from public.voice_pilot_calls pc where pc.request_id in (r.request_id,r.id::text) and pc.customer_id=r.customer_id and pc.direction='outbound' and pc.revision>0 and (pc.answered_at is not null or nullif(pc.tracking_snapshot->>'agentChannel','') is not null)),
  (select max(mc.called_at) from public.voice_manual_call_confirmations mc where mc.request_id in (r.request_id,r.id::text) and mc.customer_id=r.customer_id and mc.revoked_at is null),
  (select max(x.created_at) from public.sales_call_results x where x.request_id in (r.request_id,r.id::text) and x.call_done='yes' and x.superseded_at is null),
  (select max(pc.provider_ended_at) from public.voice_placetel_calls pc join public.voice_call_sessions vs on vs.id=pc.session_id where vs.bound_request_id in (r.request_id,r.id::text) and vs.context_snapshot->>'placetel_customer_id'=r.customer_id::text)
 ) as last_confirmed_call,
 (exists(select 1 from public.master_orders o where o.request_id::text in (r.id::text,r.request_id) and o.cancelled_at is null)
  or gate.contact_blocked) as blocked,
 (select max(cs.pending_callback_at) from public.sales_call_cadence_state cs where cs.request_id in (r.request_id,r.id::text)) as callback_at, s.stage, s.due_at, s.outcomes,
 coalesce((select a.action='not_reached' from public.voice_hot_lead_actions a
           where a.request_id=r.id and a.undone_at is null and a.action in ('reached','not_reached')
           order by a.revision desc limit 1),false) as can_receive_callback,
 gate.contact_blocked
from public.master_requests r join public.voice_customer_directory c on c.id=r.customer_id
left join public.voice_hot_lead_state s on s.request_id=r.id
cross join lateral (select (exists(select 1 from public.customer_case_state cs where cs.request_id in (r.request_id,r.id::text) and cs.state in ('handled','closed','do_not_contact'))
  or exists(select 1 from public.sales_call_cadence_state cs where cs.request_id in (r.request_id,r.id::text) and cs.blocked)
  or exists(select 1 from public.lead_followup_plans p where p.request_id in (r.request_id,r.id::text) and p.contactability_status='do_not_contact')
  or exists(select 1 from public.followup_blacklist b where (lower(b.email)=lower(c.email) or lower(b.domain)=lower(split_part(c.email,'@',2))) and (b.expires_at is null or b.expires_at>now())
     -- Only the historic Trello problem import can yield to a fresh inbound inquiry.
     -- Keep every other block, including concurrent opt-outs and later sales stages.
     and (b.added_by='codex_neontrip_problem_backfill_20260902_v1'
          and b.reason like 'Trello problem%'
          and b.created_at < r.created_at
          and r.intake_source='outlook_email' and r.status='new' and r.deal_status='open'
          and r.created_at >= timestamptz '2026-12-15 00:00:00 Europe/Berlin'
          and s.status is null
          and not exists(select 1 from public.ops_offer_events e
                         where e.request_id in (r.request_id,r.id::text)
                           and e.event_type in ('offer_sent','offer_viewed','offer_pdf_downloaded','offer_accept_started','offer_accepted'))
         ) is not true)) as contact_blocked) gate;
