\set ON_ERROR_STOP on
begin;
do $$ begin
 if to_regclass('public.voice_store_visits') is null then raise exception 'Missing store-visit evidence and commission support';end if;
end $$;
select public.record_voice_store_visit('00000000-0000-4000-8000-000000000080','request','00000000-0000-4000-8000-000000000002','2026-12-01T10:00:00Z','0f828912-0611-4c89-a8d5-89ff52a6c202');
select public.record_voice_store_visit('00000000-0000-4000-8000-000000000080','request','00000000-0000-4000-8000-000000000002','2026-12-01T10:00:00Z','0f828912-0611-4c89-a8d5-89ff52a6c202');
select public.record_voice_store_visit('00000000-0000-4000-8000-000000000081','request','00000000-0000-4000-8000-000000000002','2026-12-01T10:00:00Z','c618927b-6b4e-425d-917a-be72e7b905bf');
insert into voice_commission_offers(offer_id,request_id,customer_id,signed_at,sign_net_cents,extras_net_cents,source_snapshot) values
 ('store-offer','request','00000000-0000-4000-8000-000000000002','2026-12-01T10:00:00Z',10000,0,'{}');
do $$ begin
 if (select count(*) from voice_store_visits)<>1 or (select count(*) from workflow_audit_log where action='customer_record_note')<>1 then raise exception 'duplicate visit/note';end if;
 if (select confirmation_source from voice_commission_attribution) is distinct from 'store_visit' then raise exception 'visit not credited at inclusive signature boundary';end if;
 if exists(select 1 from voice_commission_attribution where qualifying_call_id is not null or talk_seconds is not null) then raise exception 'fabricated call';end if;
 if has_function_privilege('anon','record_voice_store_visit(uuid,text,uuid,timestamptz,uuid)','execute') or has_table_privilege('authenticated','voice_store_visits','select') then raise exception 'public access';end if;
 begin perform record_voice_store_visit(gen_random_uuid(),'unknown','00000000-0000-4000-8000-000000000002',now(),'0f828912-0611-4c89-a8d5-89ff52a6c202');raise exception 'unknown request accepted';exception when check_violation then null;end;
 begin perform record_voice_store_visit(gen_random_uuid(),'request','00000000-0000-4000-8000-000000000002',now()+interval '1 day','0f828912-0611-4c89-a8d5-89ff52a6c202');raise exception 'future accepted';exception when check_violation then null;end;
 begin perform record_voice_store_visit(gen_random_uuid(),'request','00000000-0000-4000-8000-000000000002',now(),'00000000-0000-4000-8000-000000000002');raise exception 'wrong actor accepted';exception when check_violation then null;end;
 begin perform record_voice_store_visit('00000000-0000-4000-8000-000000000080','request','00000000-0000-4000-8000-000000000002','2026-12-01T11:00:00Z','0f828912-0611-4c89-a8d5-89ff52a6c202');raise exception 'key reused with different payload';exception when check_violation then null;end;
end $$;
update voice_commission_offers set signed_at='2026-12-31T10:00:00Z';
do $$begin if (select store_visit_id from voice_commission_attribution) is null then raise exception '30 day boundary';end if;end $$;
update voice_commission_offers set signed_at='2026-12-31T10:00:01Z';
do $$begin if (select store_visit_id from voice_commission_attribution) is null then raise exception 'visit must remain eligible after 30 days';end if;end $$;
update voice_commission_offers set signed_at='2028-12-01T10:00:00Z';
do $$begin if (select store_visit_id from voice_commission_attribution) is null then raise exception 'visit must not expire';end if;end $$;
update voice_commission_offers set signed_at='2026-12-01T09:59:59Z';
do $$begin if (select store_visit_id from voice_commission_attribution) is not null then raise exception 'signature before visit';end if;end $$;
update voice_commission_offers set signed_at='2026-12-02T10:00:00Z';
update voice_store_visits set revoked_at=now();
do $$begin if (select store_visit_id from voice_commission_attribution) is not null then raise exception 'revoked visit';end if;end $$;
update voice_store_visits set revoked_at=null;
insert into voice_pilot_calls(id,staff_id,device_id,customer_id,request_id,phone,direction,stage,created_at,answered_at,ended_at,state,talk_seconds,duration_confirmed)
values ('00000000-0000-4000-8000-000000000004','0f828912-0611-4c89-a8d5-89ff52a6c202','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','request','+4915111111111','outbound','offer','2026-12-01T11:00:00Z','2026-12-01T11:00:20Z','2026-12-01T11:01:20Z','ended',60,true);
do $$begin
 if (select count(*) from voice_commission_attribution)<>1 or (select confirmation_source from voice_commission_attribution)<>'provider_confirmed' then raise exception 'duplicate credit with phone and visit';end if;
 begin perform record_voice_store_visit(gen_random_uuid(),'request','00000000-0000-4000-8000-000000000099','2026-12-01T10:00:00Z','0f828912-0611-4c89-a8d5-89ff52a6c202');raise exception 'wrong customer accepted';exception when check_violation then null;end;
end $$;
rollback;
