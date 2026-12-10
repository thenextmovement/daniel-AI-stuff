\set ON_ERROR_STOP on
-- Disposable commission fixture plus workflow_audit_log fixture required.
begin;
insert into workflow_audit_log(id,document_id,workflow_name,action,status,metadata,created_at)
values ('00000000-0000-4000-8000-000000000031','request','customer_records_console','customer_record_note','success','{"request_id":"request","note_text":"Angebot besprochen","actor_label":"Daniel"}','2026-12-09T10:00Z');
do $$begin
 if (select count(*) from voice_manual_call_confirmations where source_note_id='00000000-0000-4000-8000-000000000031' and staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202' and called_at='2026-12-09T10:00Z' and source_snapshot->'metadata'->>'actor_label'='Daniel')<>1 then raise exception 'note must automatically credit Fabienne and preserve author/time';end if;
end $$;
select public.credit_fabienne_customer_note('00000000-0000-4000-8000-000000000031');
update voice_manual_call_confirmations set revoked_at=now() where source_note_id='00000000-0000-4000-8000-000000000031';
select public.credit_fabienne_customer_note('00000000-0000-4000-8000-000000000031');
do $$begin
 if (select count(*) from voice_manual_call_confirmations)<>1 or exists(select 1 from voice_manual_call_confirmations where revoked_at is null) then raise exception 'duplicate/revoked credit recreated';end if;
end $$;
insert into workflow_audit_log(document_id,workflow_name,action,status,metadata,created_at) values
 ('request','customer_records_console','customer_record_note','success','{"request_id":"request","note_text":"   "}','2026-12-09T10:01Z'),
 ('request','other','customer_record_note','success','{"request_id":"request","note_text":"text"}','2026-12-09T10:01Z'),
 ('request','customer_records_console','customer_record_update','success','{"request_id":"request","note_text":"text"}','2026-12-09T10:01Z'),
 ('request','customer_records_console','customer_record_note','error','{"request_id":"request","note_text":"text"}','2026-12-09T10:01Z'),
 ('request','customer_records_console','customer_record_note','success','{"request_id":"request","note_text":"old note"}','2026-11-30T12:00Z');
do $$begin
 if (select count(*) from voice_manual_call_confirmations)<>1 then raise exception 'non-note/blank/failed/old source credited';end if;
 begin
  insert into workflow_audit_log(document_id,workflow_name,action,status,metadata,created_at) values('unknown','customer_records_console','customer_record_note','success','{"request_id":"unknown","note_text":"text"}','2026-12-09T10:01Z');
  raise exception 'unresolved customer accepted';
 exception when foreign_key_violation then null;end;
 if has_function_privilege('authenticated','public.credit_fabienne_customer_note(uuid)','execute') or has_function_privilege('anon','public.credit_fabienne_customer_note(uuid)','execute') then raise exception 'public credit access';end if;
end $$;
insert into workflow_audit_log(id,document_id,workflow_name,action,status,metadata,created_at) values
 ('00000000-0000-4000-8000-000000000032','request','customer_records_console','customer_record_note','success','{"request_id":"request","note_text":"Another note"}','2026-12-09T11:00Z');
insert into voice_commission_offers(offer_id,request_id,customer_id,signed_at,sign_net_cents,extras_net_cents,source_snapshot) values
 ('after-note','request','00000000-0000-4000-8000-000000000002','2026-12-09T12:00Z',10000,0,'{}'),
 ('before-note','request','00000000-0000-4000-8000-000000000002','2026-12-09T09:00Z',10000,0,'{}');
do $$begin
 if (select attributed_staff_id from voice_commission_attribution where offer_id='after-note') is distinct from '0f828912-0611-4c89-a8d5-89ff52a6c202'::uuid then raise exception 'note not counted for commission';end if;
 if exists(select 1 from voice_commission_attribution where offer_id='before-note' and attributed_staff_id is not null) then raise exception 'retroactive sale credited without exception';end if;
 if exists(select 1 from voice_commission_attribution where qualifying_call_id is not null or talk_seconds is not null) then raise exception 'fabricated real call';end if;
end $$;
update voice_manual_call_confirmations set revoked_at=null;
do $$begin
 if (public.voice_commission_coverage('2026-12')->>'allCalledRequests')::integer<>1 then raise exception 'multiple notes inflated request counter';end if;
end $$;
insert into workflow_audit_log(document_id,workflow_name,action,status,metadata,created_at) values
 ('request','customer_records_console','customer_record_note','success','{"request_id":"request","note_text":"Previously missed afternoon note"}','2026-12-07T12:00Z');
do $$begin
 if (select count(*) from voice_manual_call_confirmations)<>3 then raise exception 'December gap not reconciled';end if;
 if (public.voice_commission_coverage('2026-12')->>'allCalledRequests')::integer<>1 then raise exception 'December backfill inflated counter';end if;
end $$;
update master_requests set title='Interner Test';
insert into workflow_audit_log(document_id,workflow_name,action,status,metadata,created_at) values
 ('request','customer_records_console','customer_record_note','success','{"request_id":"request","note_text":"Test note"}','2026-12-09T12:01Z');
do $$begin
 if (select count(*) from voice_manual_call_confirmations)<>3 then raise exception 'internal test credited';end if;
 if (public.voice_commission_coverage('2026-12')->>'allCalledRequests')::integer<>0 then raise exception 'internal test counted';end if;
end $$;
rollback;
