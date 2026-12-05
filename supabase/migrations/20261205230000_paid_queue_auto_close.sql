begin;
-- Narrow operational closure state. Provider calls remain in the existing n8n workflow.
create or replace function public.paid_queue_context(p_order_id text) returns jsonb
language plpgsql stable security invoker set search_path=public,extensions as $fn$
declare s jsonb; c jsonb; d jsonb; j jsonb; h jsonb; e jsonb; i jsonb; n integer; result jsonb;
begin
 if p_order_id !~ '^[0-9]{1,30}$' then return null; end if;
 select count(*),min(to_jsonb(x)::text)::jsonb into n,s from shopify_orders x
 where regexp_replace(x.shopify_order_id,'^gid://shopify/Order/','')=p_order_id;
 if n<>1 then return null; end if;
 select count(*),min(to_jsonb(x)::text)::jsonb into n,c from billing_cases x
 where x.shopify_order_id in(p_order_id,'gid://shopify/Order/'||p_order_id);
 if n>1 or (n=1 and c->>'shopify_order_name'<>s->>'name') then return null; end if;
 select to_jsonb(x) into d from billing_documents x where x.billing_case_id=(c->>'id')::uuid
 and x.document_type='INVOICE' and x.status in('FINALIZED','SENT') order by x.created_at desc,x.id limit 1;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into j from billing_jobs x
 where x.billing_case_id=(c->>'id')::uuid and x.job_type='RECONCILE' and x.payload->>'scope'='MANUAL_SHOPIFY_PAID';
 select to_jsonb(x) into h from dunning_status x where x.shopify_order_number=s->>'name';
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into e from workflow_audit_log x
 where x.workflow_name='TICKET-248 Legacy Enrollment' and x.action='legacy_candidate_enrolled' and x.status='success' and x.document_id=p_order_id;
 select coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]') into i from billing_incidents x
 where x.billing_case_id=(c->>'id')::uuid and x.incident_key like 'payment-review:%' and x.status='OPEN';
 result:=jsonb_build_object('orderId',p_order_id,'orderName',s->>'name',
 'amountCents',coalesce((c->>'total_gross_cents')::bigint,round((s->>'total_price')::numeric*100)::bigint),
 'invoiceId',d->>'easybill_document_id','invoiceNumber',coalesce(d->>'document_number',s->>'name'),
 'settlement',(select x#>'{payload,manualSettlement}' from jsonb_array_elements(j) x where x#>'{payload,manualSettlement}' is not null limit 1),
 'binding',jsonb_build_object('caseId',c->>'id','snapshotHash',c->>'source_snapshot_hash','revision',c->'current_revision','invoiceId',d->>'easybill_document_id'),
 'token',encode(extensions.digest(jsonb_build_object('case',c,'invoice',d,'jobs',j,'hold',h,'enrollments',e,'incidents',i)::text,'sha256'),'hex'));
 return result;
end $fn$;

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
 batch as(select id from ids where id>coalesce(p_after,'') order by id limit 200),
 contexts as(select id,paid_queue_context(id) ctx from batch)
 select jsonb_build_object('candidates',coalesce(jsonb_agg(ctx order by id) filter(where ctx is not null),'[]'),
 'cursor',case when count(*)=200 then max(id) else '' end,'scanned',count(*)) from contexts;
$fn$;

create or replace function public.close_confirmed_paid_queue(p_context jsonb,p_evidence jsonb) returns jsonb
language plpgsql security invoker set search_path=public,extensions as $fn$
declare ctx jsonb; s jsonb:=p_evidence->'shopify'; inv jsonb:=p_evidence->'invoice'; st jsonb;
 oid text:=p_context->>'orderId'; nm text:=p_context->>'orderName'; cid uuid;
 oldhold dunning_status; changed integer:=0; n integer; principal bigint; fees bigint; net bigint; valid boolean;
 reason text:='Automatisch abgeschlossen: Shopify und Easybill bestaetigen die bezahlte Hauptforderung. Keine weiteren Mahnungen.';
begin
 if coalesce(oid,'') !~ '^[0-9]{1,30}$' or coalesce(nm,'') !~ '^#NEONT?[0-9]{1,12}$'
 or jsonb_typeof(p_evidence) is distinct from 'object'
 or coalesce(p_evidence->>'executionId','') !~ '^[0-9]{1,30}$'
 or coalesce(p_evidence->>'checkedAt','') !~ '^\d{4}-\d\d-\d\dT.*Z$'
 then raise exception 'PAID_CLOSURE_INVALID'; end if;
 if (p_evidence->>'checkedAt')::timestamptz < clock_timestamp()-interval '10 minutes'
 or (p_evidence->>'checkedAt')::timestamptz>clock_timestamp() then raise exception 'PAID_CLOSURE_STALE_PROOF'; end if;
 perform pg_advisory_xact_lock(hashtextextended('paid-queue:'||oid,0));
 perform 1 from billing_cases where shopify_order_id in(oid,'gid://shopify/Order/'||oid) for share;
 select id into cid from billing_cases where shopify_order_id in(oid,'gid://shopify/Order/'||oid);
 perform 1 from billing_jobs where billing_case_id=cid and job_type='RECONCILE' and payload->>'scope'='MANUAL_SHOPIFY_PAID' order by id for update;
 if exists(select 1 from billing_jobs where billing_case_id=cid and job_type='RECONCILE' and payload->>'scope'='MANUAL_SHOPIFY_PAID' and status='PROCESSING')
 then return jsonb_build_object('status','BUSY','orderId',oid); end if;
 select * into oldhold from dunning_status where shopify_order_number=nm for update;
 perform 1 from workflow_audit_log where workflow_name='TICKET-248 Legacy Enrollment' and document_id=oid and action='legacy_candidate_enrolled' for update;
 perform 1 from billing_incidents where billing_case_id=cid and incident_key like 'payment-review:%' and status='OPEN' for update;
 ctx:=paid_queue_context(oid);
 if ctx is null or ctx is distinct from p_context then return jsonb_build_object('status','CHANGED','orderId',oid); end if;
 if s->>'id' is distinct from oid or s->>'name' is distinct from nm or s->>'status' is distinct from 'paid'
 or s->'outstandingCents' is distinct from '0'::jsonb or s->'cancelledAt' is distinct from 'null'::jsonb
 or s->>'currency' is distinct from 'EUR' or s->'amountCents' is distinct from ctx->'amountCents'
 or inv->>'currency' is distinct from 'EUR' or inv->>'type' is distinct from 'INVOICE'
 or inv->'isDraft' is distinct from 'false'::jsonb or inv->'cancelId' is distinct from 'null'::jsonb
 or inv->>'number' is distinct from ctx->>'invoiceNumber'
 or coalesce(inv->>'id','') !~ '^[0-9]+$'
 or (ctx->>'invoiceId' is not null and inv->>'id' is distinct from ctx->>'invoiceId')
 or inv->'amountCents' is distinct from ctx->'amountCents'
 or coalesce(inv->>'amountCents','') !~ '^[1-9][0-9]{0,14}$'
 or coalesce(inv->>'paidCents','') !~ '^[0-9]{1,15}$'
 then raise exception 'PAID_CLOSURE_PROVIDER_MISMATCH'; end if;
 valid:=false;
 if p_evidence->>'basis'='EXACT_INVOICE_PAID' then
 valid:=coalesce(inv->>'paidAt','') ~ '^\d{4}-\d\d-\d\d$' and (inv->>'paidCents')::bigint >= (inv->>'amountCents')::bigint;
 elsif p_evidence->>'basis'='APPROVED_SETTLEMENT' then
 st:=ctx->'settlement';
 valid:=coalesce(inv->>'paidAt','') ~ '^\d{4}-\d\d-\d\d$' and st->>'settlementType' in('SKONTO','WAIVER')
 and length(st->>'sourceTask')>0 and st->'invoiceGrossCents'=inv->'amountCents' and st->'receivedCents'=inv->'paidCents'
 and (st->>'receivedCents')::bigint+coalesce(st->>'allowanceCents',st->>'skontoCents')::bigint=(inv->>'amountCents')::bigint
 and coalesce(st->>'allowanceCents',st->>'skontoCents')::bigint>=0
 and (st->>'easybillDocumentId' is null or st->>'easybillDocumentId'=inv->>'id')
 and (st->>'shopifyOrderId' is null or st->>'shopifyOrderId'=oid);
 elsif p_evidence->>'basis'='BOOKED_PRINCIPAL' and jsonb_typeof(p_evidence->'payments')='array' then
 select count(*),sum((x->>'amount')::bigint) filter(where x->'isOverdueFee'='false'),
 -sum((x->>'amount')::bigint) filter(where x->'isOverdueFee'='true'),sum((x->>'amount')::bigint),
 bool_and(x->>'documentId'=inv->>'id' and x->>'id' ~ '^[0-9]+$' and
 ((x->'isOverdueFee'='false' and (x->>'amount')::bigint>0) or (x->'isOverdueFee'='true' and (x->>'amount')::bigint<0)))
 and count(*)=count(distinct x->>'id') into n,principal,fees,net,valid from jsonb_array_elements(p_evidence->'payments') x;
 valid:=valid and n>1 and principal=(inv->>'amountCents')::bigint and fees>0 and net=(inv->>'paidCents')::bigint;
 end if;
 if valid is distinct from true then raise exception 'PAID_CLOSURE_PAYMENT_NOT_CONFIRMED'; end if;
 -- Preserve manual holds/reasons; convert only unpaused or temporary holds to permanent.
 if oldhold.shopify_order_number is not null then
 if not oldhold.paused or oldhold.pause_mode='until_date' then
 if nm ~ '^#NEONT[0-9]{1,12}$' then
 insert into dunning_pause_events(shopify_order_number,action,actor,reason,pause_mode,pause_until,previous_paused,new_paused,previous_pause_version,new_pause_version,previous_note,idempotency_key)
 values(nm,'pause','n8n:confirmed-paid-closure',reason,'manual',null,oldhold.paused,true,oldhold.pause_version,oldhold.pause_version+1,oldhold.note,'ops-dunning-pause:auto-paid-closure:'||oid||':'||oldhold.pause_version);
 end if;
 update dunning_status set paused=true,pause_mode='manual',pause_until=null,pause_reason=reason,paused_at=now(),paused_by='n8n:confirmed-paid-closure',
 pause_version=pause_version+1,next_due_at=null,updated_by='n8n:confirmed-paid-closure',updated_at=now() where shopify_order_number=nm;
 changed:=changed+1;
 elsif oldhold.next_due_at is not null then
 update dunning_status set next_due_at=null where shopify_order_number=nm;changed:=changed+1;
 end if;
 end if;
 update billing_jobs set status='DONE',next_attempt_at=null,lease_token=null,lease_expires_at=null,last_error=null,updated_at=now(),
 payload=payload||jsonb_build_object('autoPaidClosure',jsonb_build_object('evidence',p_evidence,'binding',ctx->'binding','closedAt',now(),'previousStatus',status,'previousError',last_error,'previousLastCheck',payload->'lastCheck'))
 where billing_case_id=cid and job_type='RECONCILE' and payload->>'scope'='MANUAL_SHOPIFY_PAID' and (status in('PENDING','BLOCKED','FAILED') or (status='DONE' and payload->'autoPaidClosure' is null));
 get diagnostics n=row_count;changed:=changed+n;
 update workflow_audit_log set action='legacy_candidate_closed_paid',metadata=metadata||jsonb_build_object('autoPaidClosure',p_evidence)
 where workflow_name='TICKET-248 Legacy Enrollment' and document_id=oid and action='legacy_candidate_enrolled' and status='success';
 get diagnostics n=row_count;changed:=changed+n;
 update billing_incidents set status='RESOLVED',resolved_by='n8n:confirmed-paid-closure',resolved_at=now(),updated_at=now(),
 details=coalesce(details,'{}')||jsonb_build_object('autoPaidClosure',p_evidence)
 where billing_case_id=cid and incident_key like 'payment-review:%' and status='OPEN';
 get diagnostics n=row_count;changed:=changed+n;
 if changed>0 then
 insert into workflow_audit_log(document_id,workflow_name,action,status,metadata)
 values(oid,'NEONTRIP Confirmed Paid Closure','paid_queue_closed','success',
 jsonb_build_object('evidence',p_evidence,'context',ctx,'previousHold',to_jsonb(oldhold),'changed',changed,'no_customer_contact',true,'no_payment_writes',true));
 end if;
 return jsonb_build_object('status','CLOSED','orderId',oid,'changed',changed);
end $fn$;
revoke all on function public.paid_queue_context(text),public.paid_queue_candidates(text,text[]),public.close_confirmed_paid_queue(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.paid_queue_context(text),public.paid_queue_candidates(text,text[]),public.close_confirmed_paid_queue(jsonb,jsonb) to service_role;
commit;
