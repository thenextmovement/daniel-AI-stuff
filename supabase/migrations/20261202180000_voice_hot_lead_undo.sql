begin;
alter table public.voice_hot_lead_actions add column previous_state jsonb,add column undone_at timestamptz,add column undo_revision integer;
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
 if result.status in ('ignored','no_followup') and p_status<>'active' then raise exception 'hot_lead_requires_reactivation'; end if;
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


-- Only the newest action (or its atomic missed-call follow-up) may be undone.
create function public.undo_voice_hot_lead(p_action_id uuid,p_apply boolean default false,p_revision integer default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.voice_hot_lead_actions; companion public.voice_hot_lead_actions;
 current_state public.voice_hot_lead_state; prior public.voice_hot_lead_state; expected integer;
begin
 select * into a from public.voice_hot_lead_actions where id=p_action_id;
 if not found or a.previous_state is null then raise exception 'hot_lead_undo_unavailable';end if;
 perform 1 from public.master_requests where id=a.request_id and customer_id=a.customer_id for update;
 if not found then raise exception 'hot_lead_undo_unavailable';end if;
 -- Re-read under the same lock as normal status writes.
 select * into a from public.voice_hot_lead_actions where id=p_action_id;
 select * into current_state from public.voice_hot_lead_state where request_id=a.request_id;
 if a.undo_revision is not null then
  if p_apply and current_state.revision=a.undo_revision then return jsonb_build_object('undone',true);end if;
  raise exception 'hot_lead_revision_conflict';
 end if;
 select * into companion from public.voice_hot_lead_actions where id=md5(p_action_id::text||':missed-followup')::uuid and request_id=a.request_id and customer_id=a.customer_id and revision=a.revision+1;
 expected:=coalesce(companion.revision,a.revision);
 if current_state.revision is distinct from expected or (p_apply and p_revision is distinct from expected) then raise exception 'hot_lead_revision_conflict';end if;
 prior:=jsonb_populate_record(null::public.voice_hot_lead_state,a.previous_state);
 if not p_apply then
  return jsonb_build_object('revision',expected,'action',a.action,'followup',companion.action,
   'previousStatus',coalesce(prior.status,'active'),'previousDueDate',prior.due_date,'previousDueAt',prior.due_at);
 end if;
 update public.voice_hot_lead_state set
 status=coalesce(prior.status,'active'),source_at=coalesce(prior.source_at,current_state.source_at),
 handled_at=coalesce(prior.handled_at,now()),due_date=prior.due_date,due_at=prior.due_at,
 stage=prior.stage,outcomes=coalesce(prior.outcomes,'{}'::jsonb),revision=expected+1
 where request_id=a.request_id;
 update public.voice_hot_lead_actions set undone_at=now(),undo_revision=expected+1
 where id in (a.id,companion.id);
 return jsonb_build_object('undone',true);
end $$;
revoke all on function public.undo_voice_hot_lead(uuid,boolean,integer) from public,anon,authenticated;
grant execute on function public.undo_voice_hot_lead(uuid,boolean,integer) to service_role;
notify pgrst,'reload schema';
commit;
