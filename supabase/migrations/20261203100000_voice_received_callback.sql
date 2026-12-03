begin;
alter table public.voice_hot_lead_actions add column callback_for_action_id uuid references public.voice_hot_lead_actions(id);
-- A callback is a new reached event; the original missed event remains intact.
create function public.receive_voice_hot_lead_callback(p_request_id uuid,p_customer_id uuid,p_revision integer,p_stage smallint,p_action_id uuid,p_captured_at timestamptz)
returns public.voice_hot_lead_state language plpgsql security definer set search_path=public,pg_temp as $$
declare s public.voice_hot_lead_state; missed public.voice_hot_lead_actions; previous public.voice_hot_lead_actions;
 before_state jsonb; keep_schedule boolean;
begin
 if p_revision is null or p_revision<0 or p_stage is null or p_stage not between 1 and 3 or p_action_id is null or p_captured_at is null or p_captured_at>now()+interval '1 minute' then raise exception 'invalid_hot_lead_state';end if;
 perform 1 from public.master_requests where id=p_request_id and customer_id=p_customer_id for update;
 if not found then raise exception 'hot_lead_customer_mismatch';end if;
 select * into s from public.voice_hot_lead_state where request_id=p_request_id;
 select * into previous from public.voice_hot_lead_actions where id=p_action_id;
 if found then
  if previous.request_id<>p_request_id or previous.customer_id<>p_customer_id or previous.callback_for_action_id is null or previous.stage<>p_stage or previous.undone_at is not null then raise exception 'hot_lead_action_conflict';end if;
  return s;
 end if;
 if s.revision is distinct from p_revision then raise exception 'hot_lead_revision_conflict';end if;
 select * into missed from public.voice_hot_lead_actions
 where request_id=p_request_id and customer_id=p_customer_id and action in ('reached','not_reached') and undone_at is null
 order by revision desc limit 1;
 if missed.action is distinct from 'not_reached' then raise exception 'hot_lead_callback_unavailable';end if;
 before_state:=to_jsonb(s);
 -- Only the atomic retry chosen in the missed dialog belongs to this missed call.
 -- A separately planned appointment is never consumed by a received callback.
 keep_schedule:=s.status='scheduled' and not exists(
  select 1 from public.voice_hot_lead_actions a
  where a.id=md5(missed.id::text||':missed-followup')::uuid and a.request_id=p_request_id
   and a.action='scheduled' and a.revision=s.revision and a.undone_at is null);
 update public.voice_hot_lead_state set
 status=case when keep_schedule then 'scheduled' else 'reached' end,
 due_date=case when keep_schedule then s.due_date end,
 due_at=case when keep_schedule then s.due_at end,
 stage=case when keep_schedule then greatest(s.stage,p_stage) else p_stage end,
 outcomes=s.outcomes||jsonb_build_object(p_stage::text,'reached'),
 handled_at=now(),revision=s.revision+1
 where request_id=p_request_id returning * into s;
 insert into public.voice_hot_lead_actions(id,request_id,customer_id,stage,action,stage_captured_at,revision,previous_state,callback_for_action_id)
 values(p_action_id,p_request_id,p_customer_id,p_stage,'reached',p_captured_at,s.revision,before_state,missed.id);
 return s;
end $$;
revoke all on function public.receive_voice_hot_lead_callback(uuid,uuid,integer,smallint,uuid,timestamptz) from public,anon,authenticated;
grant execute on function public.receive_voice_hot_lead_callback(uuid,uuid,integer,smallint,uuid,timestamptz) to service_role;
-- Extend existing projections without replacing unrelated mail/call sources.
do $$
declare definition text;
begin
 definition:=rtrim(pg_get_viewdef('public.voice_hot_lead_candidates'::regclass,true),E'; \n');
 execute 'create or replace view public.voice_hot_lead_candidates with(security_invoker=true) as select c.*, coalesce((select a.action=''not_reached'' from public.voice_hot_lead_actions a where a.request_id=c.id and a.undone_at is null and a.action in (''reached'',''not_reached'') order by a.revision desc limit 1),false) as can_receive_callback from ('||definition||') c';
 definition:=rtrim(pg_get_viewdef('public.voice_customer_events'::regclass,true),E'; \n');
 execute 'create or replace view public.voice_customer_events with(security_invoker=true) as '||definition||$view$
 union all
 select a.customer_id,'lead-outcome:'||a.id::text,a.created_at,'call'::text,
 case when a.callback_for_action_id is not null then 'Rückruf erhalten' else 'Nicht erreicht' end,
 case when a.undone_at is not null then 'Dieser Schritt wurde rückgängig gemacht.'
      when a.callback_for_action_id is not null then 'Kunde hat zurückgerufen. Gespräch als erreicht bestätigt.'
      else 'Anruf als nicht erreicht markiert.' end,
 a.request_id::text,null::uuid
 from public.voice_hot_lead_actions a
 where a.action='not_reached' or a.callback_for_action_id is not null
 $view$;
end $$;
notify pgrst,'reload schema';
commit;
