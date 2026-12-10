begin;
create or replace function public.save_voice_hot_lead_v2(p_request_id uuid,p_customer_id uuid,p_status text,p_source_at timestamptz,p_due_date date,p_due_at timestamptz,p_revision integer,p_stage smallint,p_action_id uuid,p_captured_at timestamptz)
returns public.voice_hot_lead_state language plpgsql security definer set search_path=public,pg_temp as $$
declare result public.voice_hot_lead_state;previous public.voice_hot_lead_actions; before_state jsonb;
begin
 if p_status is null or p_status not in ('ignored','reached','scheduled','not_reached','no_followup','active','called') or p_stage is null or p_stage not between 1 and 3 or p_action_id is null or p_source_at is null or p_captured_at is null or p_captured_at>now()+interval '1 minute' or p_revision is null or p_revision<0 then raise exception 'invalid_hot_lead_state'; end if;
 if (p_status='scheduled')<>(p_due_date is not null) or p_due_date<(now() at time zone 'Europe/Berlin')::date or (p_due_at is not null and (p_status<>'scheduled' or (p_due_at at time zone 'Europe/Berlin')::date<>p_due_date or p_due_at<now())) then raise exception 'invalid_hot_lead_date'; end if;
 perform 1 from public.master_requests where id=p_request_id and customer_id=p_customer_id for update;
 if not found then raise exception 'hot_lead_customer_mismatch'; end if;
 select * into result from public.voice_hot_lead_state where request_id=p_request_id;
 before_state:=case when result.request_id is null then '{}'::jsonb else to_jsonb(result) end;
 select * into previous from public.voice_hot_lead_actions where id=p_action_id;
 if found then
  if previous.request_id<>p_request_id or previous.customer_id<>p_customer_id or previous.action<>p_status or previous.stage<>p_stage or previous.due_date is distinct from p_due_date or previous.due_at is distinct from p_due_at then raise exception 'hot_lead_action_conflict'; end if;
  return result;
 end if;
 if coalesce(result.revision,0)<>p_revision then raise exception 'hot_lead_revision_conflict'; end if;
 -- Ignoring an inquiry does not dismiss an offer first sent afterwards.
 -- Check the persisted send event under the existing request lock; keep undo's original snapshot.
 -- Recording a new call outcome is independent of list dismissal. Keep planning guarded.
 if result.status in ('ignored','no_followup') and p_status not in ('active','reached','not_reached') and not coalesce(
  result.status='ignored' and result.stage=1 and p_stage=2 and
  (select min(e.event_at) from public.ops_offer_events e join public.master_requests r
   on e.request_id in (r.request_id,r.id::text)
   where r.id=p_request_id and e.event_type='offer_sent') > result.handled_at and
  exists(select 1 from public.ops_offer_events e join public.master_requests r
   on e.request_id in (r.request_id,r.id::text)
   where r.id=p_request_id and e.event_type='offer_sent' and e.event_at<=p_captured_at),false)
 then raise exception 'hot_lead_requires_reactivation'; end if;
 -- Start a new offer-call round only after a persisted, confirmed later send.
 -- Keep before_state intact so undo restores the completed earlier round exactly.
 if result.status='reached' and result.stage>=2 and p_stage=2 and p_source_at>result.handled_at and
  exists(select 1 from public.ops_offer_events e join public.master_requests r
   on e.request_id in (r.request_id,r.id::text)
   where r.id=p_request_id and e.event_type='offer_sent' and e.event_at>result.handled_at and e.event_at<=p_captured_at) then
  result.outcomes:=coalesce(result.outcomes,'{}'::jsonb)-'2'-'3';
 end if;
 insert into public.voice_hot_lead_state(request_id,customer_id,status,source_at,due_date,due_at,stage,outcomes,revision)
 values(p_request_id,p_customer_id,
 case when p_status in ('reached','not_reached') and result.status='scheduled' and result.stage is not null and result.handled_at>=p_captured_at then 'scheduled' else p_status end,p_source_at,
 case when p_status in ('reached','not_reached') and result.status='scheduled' and result.stage is not null and result.handled_at>=p_captured_at then result.due_date else p_due_date end,
 case when p_status in ('reached','not_reached') and result.status='scheduled' and result.stage is not null and result.handled_at>=p_captured_at then result.due_at else p_due_at end,
 case when p_status in ('reached','not_reached') and result.status='scheduled' and result.stage is not null and result.handled_at>=p_captured_at then greatest(result.stage,case when p_stage=2 then 3 else p_stage end) else p_stage end,
 case when p_status in ('reached','not_reached') then coalesce(result.outcomes,'{}'::jsonb)||jsonb_build_object(p_stage::text,p_status) else coalesce(result.outcomes,'{}'::jsonb) end,p_revision+1)
 on conflict(request_id) do update set status=excluded.status,source_at=excluded.source_at,due_date=excluded.due_date,due_at=excluded.due_at,stage=excluded.stage,outcomes=excluded.outcomes,handled_at=now(),revision=excluded.revision returning * into result;
 insert into public.voice_hot_lead_actions(id,request_id,customer_id,stage,action,due_date,due_at,stage_captured_at,revision,previous_state) values(p_action_id,p_request_id,p_customer_id,p_stage,p_status,p_due_date,p_due_at,p_captured_at,result.revision,before_state);
 return result;
end $$;
revoke all on function public.save_voice_hot_lead_v2(uuid,uuid,text,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.save_voice_hot_lead_v2(uuid,uuid,text,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz) to service_role;

notify pgrst,'reload schema';
commit;
