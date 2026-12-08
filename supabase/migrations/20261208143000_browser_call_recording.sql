begin;
alter table public.voice_pilot_calls add column transcript_session_id uuid references public.voice_call_sessions(id),
 add column transcription_lease uuid, add column transcription_lease_until timestamptz,
 add column transcription_completed_at timestamptz;
create function public.claim_pilot_transcription(p_id uuid,p_lease uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare c voice_pilot_calls; sid uuid;
begin
 if p_id is null or p_lease is null then raise exception 'invalid_lease';end if;
 select * into c from voice_pilot_calls where id=p_id for update;
 if not found or c.state<>'ended' or c.answered_at is null or
 coalesce(c.tracking_snapshot->>'recordingStatus','') not in ('ready','processing','complete') then raise exception 'recording_not_ready';end if;
 if c.transcription_completed_at is not null then return jsonb_build_object('done',true);end if;
 if c.transcription_lease_until>now() then return jsonb_build_object('busy',true);end if;
 sid:=c.transcript_session_id;
 if sid is null then
  sid:=gen_random_uuid();
  insert into voice_call_sessions(id,idempotency_key,operator_name,mode,bound_request_id,bound_offer_id,consent_status,transcript_storage_enabled,status,context_snapshot,started_at,ended_at,capture_status)
  values(sid,'browser-call:'||c.id,coalesce(c.status_snapshot->>'staffName','Mitarbeiter'),
   case when c.stage='request' then 'lead_qualification' else 'follow_up' end,c.request_id,c.status_snapshot->>'offerId','confirmed',true,'completed',
   jsonb_build_object('interaction_mode','browser_phone','pilot_call_id',c.id,'recording_status','processing'),c.answered_at,c.ended_at,'capturing');
 end if;
 if not exists(select 1 from voice_call_sessions where id=sid and consent_status='confirmed' and transcript_storage_enabled) then raise exception 'recording_not_authorized';end if;
 update voice_call_sessions set capture_status='capturing',context_snapshot=context_snapshot||jsonb_build_object('recording_status','processing') where id=sid;
 update voice_pilot_calls set transcript_session_id=sid,transcription_lease=p_lease,transcription_lease_until=now()+interval '20 minutes' where id=p_id;
 return jsonb_build_object('sessionId',sid,'done',false);
end;$$;
create function public.finish_pilot_transcription(p_id uuid,p_lease uuid,p_segments jsonb,p_summary text,p_complete boolean) returns boolean
language plpgsql security definer set search_path=public as $$
declare c voice_pilot_calls; s jsonb; n integer:=0;
begin
 if p_id is null or p_lease is null then raise exception 'invalid_lease';end if;
 select * into c from voice_pilot_calls where id=p_id for update;
 if not found then raise exception 'call_missing';end if;
 if c.transcription_completed_at is not null then return true;end if;
 if c.transcription_lease is distinct from p_lease or c.transcription_lease_until<=now() or c.transcript_session_id is null then raise exception 'invalid_lease';end if;
 if not exists(select 1 from voice_call_sessions where id=c.transcript_session_id and consent_status='confirmed' and transcript_storage_enabled) then raise exception 'recording_not_authorized';end if;
 if p_segments is null or jsonb_typeof(p_segments)<>'array' or jsonb_array_length(p_segments)<1 or jsonb_array_length(p_segments)>20000 then raise exception 'invalid_segments';end if;
 for s in select value from jsonb_array_elements(p_segments) loop
  n:=n+1;
  if s->>'speaker' is null or s->>'text' is null or s->>'startMs' is null or s->>'endMs' is null or s->>'speaker' not in ('speaker_1','speaker_2') or length(trim(s->>'text')) not between 1 and 16000
   or (s->>'endMs')::int>86400000 or (s->>'startMs')::int<0 or (s->>'endMs')::int<(s->>'startMs')::int then raise exception 'invalid_segment';end if;
  insert into voice_transcript_segments(session_id,source_item_id,speaker,text,revision,is_final,start_ms,end_ms)
   values(c.transcript_session_id,'browser:'||n,s->>'speaker',s->>'text',1,true,(s->>'startMs')::int,(s->>'endMs')::int);
 end loop;
 update voice_call_sessions set capture_status=case when p_complete then 'complete' else 'interrupted' end,
 summary=nullif(left(p_summary,12000),''),summary_source='browser_recording',summary_updated_at=now(),
 context_snapshot=context_snapshot||jsonb_build_object('recording_status','complete'),updated_at=now() where id=c.transcript_session_id;
 update voice_pilot_calls set transcription_completed_at=now(),transcription_lease=null,transcription_lease_until=null where id=p_id;
 return true;
end;$$;
create function public.retry_pilot_transcription(p_id uuid,p_lease uuid) returns void
language plpgsql security definer set search_path=public as $$
declare sid uuid;
begin
 update voice_pilot_calls set transcription_lease_until=now()+interval '60 seconds'
 where id=p_id and transcription_lease=p_lease and transcription_completed_at is null
 returning transcript_session_id into sid;
 if sid is not null then
  update voice_call_sessions set capture_status='interrupted',context_snapshot=context_snapshot||jsonb_build_object('recording_status','retrying') where id=sid;
 end if;
end;$$;
revoke all on function public.retry_pilot_transcription(uuid,uuid) from public,anon,authenticated;
grant execute on function public.retry_pilot_transcription(uuid,uuid) to service_role;
revoke all on function public.claim_pilot_transcription(uuid,uuid),public.finish_pilot_transcription(uuid,uuid,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.claim_pilot_transcription(uuid,uuid),public.finish_pilot_transcription(uuid,uuid,jsonb,text,boolean) to service_role;
commit;
