\set ON_ERROR_STOP on
begin;
update master_requests set created_at='2026-11-30T23:00:00Z';
insert into master_requests values('00000000-0000-4000-8000-000000000010','old-request','00000000-0000-4000-8000-000000000002','2026-11-30T22:59:59Z');
insert into master_requests values('00000000-0000-4000-8000-000000000011','new-request','00000000-0000-4000-8000-000000000002','2026-12-31T22:59:59Z');
insert into master_requests values('00000000-0000-4000-8000-000000000012','january','00000000-0000-4000-8000-000000000002','2026-12-31T23:00:00Z');
insert into voice_manual_call_confirmations(id,source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot)
values ('00000000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000021','request','00000000-0000-4000-8000-000000000002','0f828912-0611-4c89-a8d5-89ff52a6c202','2026-12-01T10:00:00Z','c618927b-6b4e-425d-917a-be72e7b905bf','Rahim approved launch day exception','{"note":"angerufen"}');
insert into voice_manual_call_confirmations(source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot)
select '00000000-0000-4000-8000-000000000022',request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot from voice_manual_call_confirmations;
insert into voice_manual_call_confirmations(source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot)
select source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot from voice_manual_call_confirmations on conflict(source_note_id) do nothing;
insert into voice_commission_offers(offer_id,request_id,customer_id,signed_at,sign_net_cents,extras_net_cents,source_snapshot)
values ('manual-offer','request','00000000-0000-4000-8000-000000000002','2026-12-02T10:00:00Z',10000,0,'{}');
do $$ declare c jsonb;begin
 if (select count(*) from voice_manual_call_confirmations)<>2 then raise exception 'idempotency';end if;
 if (select confirmation_source from voice_commission_attribution) is distinct from 'manually_confirmed' then raise exception 'manual qualification';end if;
 if exists(select 1 from voice_commission_attribution where talk_seconds is not null or qualifying_call_id is not null) then raise exception 'fabricated provider duration';end if;
 c:=voice_commission_coverage('2026-12');
 if c<> '{"totalRequests":2,"calledRequests":1,"allCalledRequests":1,"manuallyConfirmedRequests":1}'::jsonb then raise exception 'coverage/dedup/boundary %',c;end if;
 if (select count(*) from voice_customer_events where subject='Anruf manuell bestätigt')<>2 then raise exception 'manual history';end if;
 begin update voice_manual_call_confirmations set called_at='2026-12-03T23:00:00Z';raise exception 'date accepted';exception when check_violation then null;end;
 begin update voice_manual_call_confirmations set staff_id='c618927b-6b4e-425d-917a-be72e7b905bf';raise exception 'wrong staff accepted';exception when check_violation then null;end;
 if has_function_privilege('anon','voice_commission_coverage(text)','execute') or has_table_privilege('authenticated','voice_manual_call_confirmations','select') then raise exception 'public access';end if;
end $$;
update voice_manual_call_confirmations set called_at='2026-12-02T22:59:59Z';
update voice_commission_offers set signed_at='2026-12-02T23:00:00Z';
do $$begin
 if (select confirmation_source from voice_commission_attribution) is distinct from 'manually_confirmed' then raise exception 'Dec2 not qualified';end if;
 if exists(select 1 from voice_customer_events where detail like '%Ausnahme 01.12.2026%') then raise exception 'stale history date';end if;
 begin update voice_manual_call_confirmations set called_at='2026-11-30T22:59:59Z';raise exception 'pre-window accepted';exception when check_violation then null;end;
end $$;
update voice_manual_call_confirmations set called_at='2026-12-03T22:59:59Z';
update voice_commission_offers set signed_at='2026-12-03T23:00:00Z';
do $$begin
 if (select confirmation_source from voice_commission_attribution) is distinct from 'manually_confirmed' then raise exception 'Dec3 not qualified';end if;
end $$;
update voice_manual_call_confirmations set called_at='2026-12-01T10:00:00Z';
update voice_commission_offers set signed_at='2026-12-01T09:59:59Z';
do $$begin if exists(select 1 from voice_commission_attribution where manual_confirmation_id is not null) then raise exception 'precall signature';end if;end $$;
update voice_commission_offers set signed_at='2026-12-31T10:00:01Z';
do $$begin if exists(select 1 from voice_commission_attribution where manual_confirmation_id is not null) then raise exception 'outside30days';end if;end $$;
update voice_commission_offers set signed_at='2026-12-02T10:00:00Z';
insert into voice_pilot_calls(id,staff_id,device_id,customer_id,request_id,phone,direction,stage,created_at,answered_at,ended_at,state,talk_seconds,duration_confirmed,revision)
values ('00000000-0000-4000-8000-000000000004','0f828912-0611-4c89-a8d5-89ff52a6c202','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','request','+4915111111111','outbound','offer','2026-12-01T11:00:00Z','2026-12-01T11:00:20Z','2026-12-01T11:01:20Z','ended',60,true,3);
do $$begin
 if (select count(*) from voice_commission_attribution)<>1 or (select confirmation_source from voice_commission_attribution) is distinct from 'provider_confirmed' then raise exception 'double award/provider priority';end if;
 if voice_commission_coverage('2026-12')->>'calledRequests'<>'1' then raise exception 'real/manual double coverage';end if;
end $$;
update voice_manual_call_confirmations set revoked_at=now();
update voice_pilot_calls set talk_seconds=9;
do $$begin if exists(select 1 from voice_commission_attribution where qualifying_call_id is not null or manual_confirmation_id is not null) then raise exception 'revoked or9s qualifies';end if;end $$;
rollback;
