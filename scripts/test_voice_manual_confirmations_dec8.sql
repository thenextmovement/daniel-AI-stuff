\set ON_ERROR_STOP on
-- Run after the commission fixture and migrations in a disposable database.
begin;
insert into voice_manual_call_confirmations(source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot)
values ('00000000-0000-4000-8000-000000000021','request','00000000-0000-4000-8000-000000000002','0f828912-0611-4c89-a8d5-89ff52a6c202','2026-12-08T15:15:16.788765Z','c618927b-6b4e-425d-917a-be72e7b905bf','Administrative credit, not a measured call','{"commission_exception_offer_id":"approved-offer","commission_exception_month":"2026-12"}');
insert into voice_commission_offers(offer_id,request_id,customer_id,signed_at,sign_net_cents,extras_net_cents,source_snapshot)
values ('approved-offer','request','00000000-0000-4000-8000-000000000002','2026-12-08T08:35Z',730874,3000,'{}'),('other-offer','request','00000000-0000-4000-8000-000000000002','2026-12-08T08:35Z',10000,0,'{}');
do $$begin
 if (select count(*) from voice_commission_attribution where manual_confirmation_id is not null)<>1 then raise exception 'exception must credit exactly one offer';end if;
 if (select attributed_staff_id from voice_commission_attribution where offer_id='approved-offer') is distinct from '0f828912-0611-4c89-a8d5-89ff52a6c202'::uuid then raise exception 'wrong attribution';end if;
 if exists(select 1 from voice_commission_attribution where talk_seconds is not null or qualifying_call_id is not null) then raise exception 'fabricated call';end if;
 begin update voice_manual_call_confirmations set called_at='2026-12-08T15:15:16.788766Z';raise exception 'post cutoff accepted';exception when check_violation then null;end;
 begin update voice_manual_call_confirmations set called_at='2026-12-07T12:00Z';raise exception 'unapproved gap accepted';exception when check_violation then null;end;
end $$;
update voice_manual_call_confirmations set confirmed_by='0f828912-0611-4c89-a8d5-89ff52a6c202';
do $$begin if exists(select 1 from voice_commission_attribution where manual_confirmation_id is not null) then raise exception 'unapproved operator exception';end if;end $$;
update voice_manual_call_confirmations set confirmed_by='c618927b-6b4e-425d-917a-be72e7b905bf',request_id='other-request';
do $$begin if exists(select 1 from voice_commission_attribution where manual_confirmation_id is not null) then raise exception 'wrong request qualifies';end if;end $$;
update voice_manual_call_confirmations set request_id='request';
do $$begin
 if has_table_privilege('authenticated','voice_manual_call_confirmations','insert') or has_table_privilege('anon','voice_commission_attribution','select') then raise exception 'public access';end if;
end $$;
update voice_manual_call_confirmations set source_snapshot=jsonb_set(source_snapshot,'{commission_exception_month}','"2026-11"');
do $$begin if exists(select 1 from voice_commission_attribution where manual_confirmation_id is not null) then raise exception 'wrong month qualifies';end if;end $$;
update voice_manual_call_confirmations set source_snapshot=jsonb_set(source_snapshot,'{commission_exception_month}','"2026-12"'),revoked_at=now();
do $$begin if exists(select 1 from voice_commission_attribution where manual_confirmation_id is not null) then raise exception 'revoked exception qualifies';end if;end $$;
update voice_manual_call_confirmations set revoked_at=null,source_snapshot='{}',called_at='2026-12-08T08:00Z';
do $$begin if (select count(*) from voice_commission_attribution where manual_confirmation_id is not null)<>2 then raise exception 'regular prior-call attribution regressed';end if;end $$;
rollback;
