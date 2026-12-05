begin;
create or replace function public.paid_queue_candidates(p_after text default '',p_legacy_ids text[] default '{}') returns jsonb
language sql stable security invoker set search_path=public as $fn$
 with names as(
 select shopify_order_number as name from dunning_status where not paused or pause_mode='until_date'
 union select c.shopify_order_name from billing_jobs j join billing_cases c on c.id=j.billing_case_id
 where j.job_type='RECONCILE' and j.payload->>'scope'='MANUAL_SHOPIFY_PAID' and (j.status<>'DONE' or j.payload->'autoPaidClosure' is null)
 union select metadata#>>'{candidate_snapshot,shopify_order_name}' from workflow_audit_log
 where workflow_name='TICKET-248 Legacy Enrollment' and action='legacy_candidate_enrolled' and status='success'
 union select c.shopify_order_name from billing_incidents i join billing_cases c on c.id=i.billing_case_id
 where i.incident_key like 'payment-review:%' and i.status='OPEN'
 ), ids as(select distinct regexp_replace(s.shopify_order_id,'^gid://shopify/Order/','') id from names n join shopify_orders s on s.name=n.name union select unnest(p_legacy_ids)),
 batch as(select id from ids where id>coalesce(p_after,'') order by id limit 100),
 contexts as(select id,paid_queue_context(id) ctx from batch)
 select jsonb_build_object('candidates',coalesce(jsonb_agg(ctx order by id) filter(where ctx is not null),'[]'),
 'cursor',case when count(*)=100 then max(id) else '' end,'scanned',count(*)) from contexts;
$fn$;

commit;
