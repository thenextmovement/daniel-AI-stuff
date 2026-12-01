\set ON_ERROR_STOP on
begin;
update master_customers set email='Customer@Example.test';
insert into supplier_sales(source,offer_id,offer_snapshot) values ('neontrip-offers','email-offer','{"event":"offer.completed","offer":{"id":"email-offer","signedAt":"2026-12-01T14:00:00Z","currency":"EUR"},"customer":{"email":" customer@example.test "},"totals":{"subtotalNet":1000},"lineItems":[{"section":"LED-Leuchtschild","lineNet":1000}]}');
do $$ begin if not exists(select 1 from voice_commission_offers where offer_id='email-offer' and customer_id='00000000-0000-4000-8000-000000000002' and review_reason is null and customer_mapping_basis='unique_customer_email') then raise exception 'unique email not mapped';end if;end $$;
insert into master_customers(id,email) values ('00000000-0000-4000-8000-000000000099','customer@example.test');
insert into supplier_sales(source,offer_id,offer_snapshot) select source,'duplicate-email',jsonb_set(offer_snapshot,'{offer,id}','"duplicate-email"') from supplier_sales;
do $$ begin if not exists(select 1 from voice_commission_offers where offer_id='duplicate-email' and customer_id is null and review_reason='customer_mapping_missing') then raise exception 'ambiguous email mapped';end if;end $$;
delete from master_customers where id='00000000-0000-4000-8000-000000000099';
insert into supplier_sales(source,offer_id,request_id,offer_snapshot) select source,'bad-request','unmatched',jsonb_set(offer_snapshot,'{offer,id}','"bad-request"') from supplier_sales where offer_id='email-offer';
do $$ begin if not exists(select 1 from voice_commission_offers where offer_id='bad-request' and customer_id is null) then raise exception 'explicit request overridden';end if;end $$;
rollback;
