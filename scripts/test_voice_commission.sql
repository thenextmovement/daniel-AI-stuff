\set ON_ERROR_STOP on
begin;
insert into voice_pilot_calls(id,staff_id,device_id,customer_id,request_id,phone,direction,stage,created_at,answered_at,ended_at,state,talk_seconds,duration_confirmed)
values ('00000000-0000-4000-8000-000000000004','0f828912-0611-4c89-a8d5-89ff52a6c202','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','request','+4915111111111','outbound','offer','2026-11-30T23:00:00Z','2026-11-30T23:00:20Z','2026-11-30T23:00:30Z','ended',10,true);
insert into supplier_sales(source,offer_id,request_id,offer_snapshot) values ('neontrip-offers','offer-1','request',
'{"event":"offer.completed","offer":{"id":"offer-1","signedAt":"2026-12-02T12:00:00Z","currency":"EUR"},"totals":{"subtotalNet":1100},"lineItems":[{"section":"LED-Leuchtschild","lineNet":1000},{"section":"Versand","lineNet":100}]}');
do $$ begin
 if (select count(*) from voice_commission_attribution where qualifying_call_id is not null)<>1 then raise exception '10s call not credited';end if;
 if (select sign_net_cents from voice_commission_attribution where offer_id='offer-1')<>100000 then raise exception 'incorrect net split';end if;
end $$;
update voice_pilot_calls set talk_seconds=9;
do $$ begin if exists(select 1 from voice_commission_attribution where qualifying_call_id is not null) then raise exception '9s credited';end if;end $$;
update voice_pilot_calls set talk_seconds=10,ended_at=answered_at+interval '9 seconds';
do $$ begin if exists(select 1 from voice_commission_attribution where qualifying_call_id is not null) then raise exception 'inconsistent 9s timestamps credited';end if;end $$;
update voice_pilot_calls set ended_at=answered_at+interval '10 seconds',duration_confirmed=false;
do $$ begin if exists(select 1 from voice_commission_attribution where qualifying_call_id is not null) then raise exception 'unconfirmed credited';end if;end $$;
update voice_pilot_calls set duration_confirmed=true,created_at='2026-11-30T22:59:59Z';
do $$ begin if exists(select 1 from voice_commission_attribution where qualifying_call_id is not null) then raise exception 'pre-start call credited';end if;end $$;
update voice_pilot_calls set created_at='2026-11-30T23:00:00Z';
insert into voice_pilot_calls select '00000000-0000-4000-8000-000000000005', 'c618927b-6b4e-425d-917a-be72e7b905bf',device_id,customer_id,request_id,phone,direction,stage,status_snapshot,state,created_at+interval '1 hour',answered_at+interval '1 hour',ended_at+interval '1 hour',talk_seconds,duration_confirmed,revision,tracking_snapshot,updated_at from voice_pilot_calls limit 1;
do $$ begin if (select count(*) from voice_commission_attribution where qualifying_call_id='00000000-0000-4000-8000-000000000004')<>1 then raise exception 'other employee removed credit';end if;end $$;
update supplier_sales set offer_snapshot=jsonb_set(offer_snapshot,'{totals,subtotalNet}','9999');
do $$ begin if (select count(*) from voice_commission_offers)<>1 or (select sign_net_cents from voice_commission_offers)<>100000 then raise exception 'duplicate or mutable snapshot';end if;end $$;
update voice_pilot_calls set ended_at='2026-11-30T23:00:30Z' where staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202';
insert into supplier_sales(source,offer_id,request_id,offer_snapshot) values ('neontrip-offers','offer-late','request','{"event":"offer.completed","offer":{"id":"offer-late","signedAt":"2026-12-31T23:01:21Z","currency":"EUR"},"totals":{"subtotalNet":1000},"lineItems":[{"section":"LED-Leuchtschild","lineNet":1000}]}');
do $$ begin if exists(select 1 from voice_commission_attribution where offer_id='offer-late' and qualifying_call_id is not null) then raise exception 'outside 30 days credited';end if;end $$;
insert into supplier_sales(source,offer_id,request_id,offer_snapshot) values ('neontrip-offers','offer-review','request','{"event":"offer.completed","offer":{"id":"offer-review","signedAt":"2026-12-02T12:00:00Z","currency":"EUR"},"totals":{"subtotalNet":1000},"lineItems":[{"section":"unknown","lineNet":1000}]}');
do $$ begin if (select review_reason from voice_commission_offers where offer_id='offer-review') is null then raise exception 'unknown section silently credited';end if;end $$;
do $$ begin if (select count(*) from voice_customer_events where kind='call')<>2 then raise exception 'history missing or duplicate';end if;end $$;

-- Each signed offer counts independently across inquiries of the same customer.
insert into master_requests(id,request_id,customer_id) values
 ('00000000-0000-4000-8000-000000000088','second-request','00000000-0000-4000-8000-000000000002');
insert into supplier_sales(source,offer_id,request_id,offer_snapshot)
select source,'second-offer','second-request',
 jsonb_set(jsonb_set(offer_snapshot,'{offer,id}','"second-offer"'),'{totals,subtotalNet}','1100')
from supplier_sales where offer_id='offer-1';
do $$ begin
 if (select count(*) from voice_commission_attribution where offer_id in ('offer-1','second-offer') and qualifying_call_id='00000000-0000-4000-8000-000000000004' and review_reason is null)<>2
 then raise exception 'separate signed offers of one customer must both count';end if;
end $$;
-- Replayed completion must preserve the original snapshot and count only once.
insert into supplier_sales(source,offer_id,request_id,offer_snapshot)
select source,offer_id,request_id,offer_snapshot from supplier_sales where offer_id='second-offer';
do $$ begin
 if (select count(*) from voice_commission_attribution where offer_id='second-offer')<>1
 then raise exception 'completion replay counted twice';end if;
end $$;

rollback;
