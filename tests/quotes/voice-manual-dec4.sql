\set ON_ERROR_STOP on
begin;
insert into voice_manual_call_confirmations(source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot)
values ('00000000-0000-4000-8000-000000000021','request','00000000-0000-4000-8000-000000000002','0f828912-0611-4c89-a8d5-89ff52a6c202','2026-12-04T22:59:59Z','c618927b-6b4e-425d-917a-be72e7b905bf','Explicitly confirmed note','{}');
do $$begin
 begin update voice_manual_call_confirmations set called_at='2026-12-04T23:00:00Z'; raise exception 'future day accepted'; exception when check_violation then null;end;
 begin update voice_manual_call_confirmations set called_at='2026-11-30T22:59:59Z'; raise exception 'before window accepted'; exception when check_violation then null;end;
 begin update voice_manual_call_confirmations set staff_id='c618927b-6b4e-425d-917a-be72e7b905bf'; raise exception 'wrong employee accepted'; exception when check_violation then null;end;
 if has_table_privilege('authenticated','voice_manual_call_confirmations','select') then raise exception 'public access';end if;
end $$;
insert into voice_manual_call_confirmations(source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot)
select source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot from voice_manual_call_confirmations on conflict(source_note_id) do nothing;
do $$begin if (select count(*) from voice_manual_call_confirmations)<>1 then raise exception 'duplicate';end if;end $$;
rollback;
