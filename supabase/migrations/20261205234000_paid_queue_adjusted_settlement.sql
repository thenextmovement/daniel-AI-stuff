begin;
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
 or s->>'currency' is distinct from 'EUR'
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
 if (s->'amountCents'=ctx->'amountCents' or (p_evidence->>'basis'='APPROVED_SETTLEMENT' and s->'amountCents'=st->'receivedCents')) is distinct from true then raise exception 'PAID_CLOSURE_SHOPIFY_AMOUNT_NOT_CONFIRMED'; end if;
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

CREATE OR REPLACE FUNCTION public.billing_manual_paid_claim(p_request jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public', 'extensions'
AS $function$
declare
  v_now timestamptz := clock_timestamp();
  v_candidate jsonb; v_observation jsonb; v_alert jsonb; v_alerts jsonb;
  v_intake jsonb := '[]'; v_legacy jsonb := null; v_claimed jsonb := null;
  v_case public.billing_cases; v_job public.billing_jobs; v_due public.billing_jobs;
  v_invoice jsonb; v_binding jsonb; v_hash text; v_key text; v_order text; v_name text;
  v_result text; v_count integer; v_generation integer; v_changed boolean;
  v_first timestamptz; v_next timestamptz; v_locked timestamptz; v_marked timestamptz;
  v_lease integer; v_exec text; v_operation text; v_cases uuid[];
  v_source jsonb; v_source_time timestamptz; v_eligible boolean; v_reused boolean;
begin
  if jsonb_typeof(p_request) is distinct from 'object' or p_request->>'scope' is distinct from 'MANUAL_SHOPIFY_PAID'
    or p_request->>'operation' not in ('admit','claim') or p_request->>'operation' is null
    or length(coalesce(p_request->>'worker','')) not between 3 and 120
    or coalesce(p_request->>'executionId','') !~ '^[0-9]{1,30}$'
    or p_request->'jobTypes' is distinct from '["RECONCILE"]'::jsonb
    or jsonb_typeof(p_request->'candidates') is distinct from 'array' then
    raise exception 'MANUAL_PAID_REQUEST_INVALID';
  end if;
  if jsonb_array_length(p_request->'candidates')>201 then raise exception 'MANUAL_PAID_CANDIDATE_LIMIT'; end if;
  if coalesce(p_request->>'leaseSeconds','120') !~ '^[0-9]{2,3}$' then raise exception 'MANUAL_PAID_LEASE_INVALID'; end if;
  v_lease := coalesce(p_request->>'leaseSeconds','120')::integer;
  if v_lease not between 30 and 600 then raise exception 'MANUAL_PAID_LEASE_INVALID'; end if;
  v_exec := p_request->>'executionId'; v_operation := p_request->>'operation';
  if (select count(*) from jsonb_array_elements(p_request->'candidates') c where c->>'origin'='handoff')>1
    or (select count(*) from jsonb_array_elements(p_request->'candidates') c where c->>'origin'='legacy_due')>200 then
    raise exception 'MANUAL_PAID_CANDIDATE_LIMIT';
  end if;
  if exists(select 1 from jsonb_array_elements(p_request->'candidates') c group by c->>'origin',c->>'shopifyOrderId' having count(*)>1) then
    raise exception 'MANUAL_PAID_DUPLICATE_CANDIDATE';
  end if;
  -- Same order is locked in the same order across admissions. Handoff wins over its legacy observation.
  for v_candidate in select value from jsonb_array_elements(p_request->'candidates')
    order by value->>'shopifyOrderId',case when value->>'origin'='legacy_due' then 0 else 1 end loop
    v_order := v_candidate->>'shopifyOrderId'; v_name := v_candidate->>'shopifyOrderName';
    if jsonb_typeof(v_candidate) is distinct from 'object' or coalesce(v_order,'') !~ '^[0-9]{1,30}$'
      or coalesce(v_name,'') !~ '^#NEONT[0-9]+$'
      or coalesce(v_candidate->>'origin','') not in ('handoff','legacy_due') then
      raise exception 'MANUAL_PAID_CANDIDATE_INVALID';
    end if;
    if v_candidate ? 'amountCents' and v_candidate->'amountCents'<>'null'::jsonb and
      (jsonb_typeof(v_candidate->'amountCents')<>'number' or v_candidate->>'amountCents' !~ '^[0-9]{1,15}$') then
      raise exception 'MANUAL_PAID_AMOUNT_INVALID';
    end if;
    if v_candidate ? 'currency' and v_candidate->'currency'<>'null'::jsonb and v_candidate->>'currency'<>'EUR' then
      raise exception 'MANUAL_PAID_CURRENCY_INVALID';
    end if;
    v_first:=v_now; v_next:=v_now; v_locked:=v_now;
    if v_candidate->>'origin'='legacy_due' then
      if coalesce(v_candidate->>'firstSeenAt','') !~ '^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$'
        or coalesce(v_candidate->>'nextAttemptAt','') !~ '^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$'
        or coalesce(v_candidate->>'lockedUntil','') !~ '^[0-9]{1,16}$' then
        raise exception 'MANUAL_PAID_LEGACY_TIME_INVALID';
      end if;
      v_first:=(v_candidate->>'firstSeenAt')::timestamptz;
      v_next:=(v_candidate->>'nextAttemptAt')::timestamptz;
      v_locked:=to_timestamp((v_candidate->>'lockedUntil')::numeric/1000);
    end if;
    if v_candidate ? 'legacyAlerts' and jsonb_typeof(v_candidate->'legacyAlerts')<>'array' then raise exception 'MANUAL_PAID_ALERT_INVALID'; end if;
    if jsonb_array_length(coalesce(v_candidate->'legacyAlerts','[]'))>200 then raise exception 'MANUAL_PAID_ALERT_LIMIT'; end if;
    v_alerts:='{}';
    for v_alert in select value from jsonb_array_elements(coalesce(v_candidate->'legacyAlerts','[]')) loop
      if left(coalesce(v_alert->>'key',''),length(v_order)+1)<>v_order||'|'
        or length(coalesce(v_alert->>'key',''))<=length(v_order)+1
        or length(v_alert->>'key')>160 or substring(v_alert->>'key' from length(v_order)+2) !~ '^[A-Za-z0-9_-]+$'
        or coalesce(v_alert->>'markedAt','') !~ '^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$' then raise exception 'MANUAL_PAID_ALERT_INVALID'; end if;
      v_marked:=(v_alert->>'markedAt')::timestamptz;
      if v_marked>v_now then raise exception 'MANUAL_PAID_ALERT_TIME_INVALID'; end if;
      v_alerts:=v_alerts||jsonb_build_object(v_alert->>'key',jsonb_build_object('markedAt',v_marked,'source','LEGACY_DEDUPE_MEMORY'));
    end loop;
    select array_agg(id) into v_cases from public.billing_cases
      where shopify_order_id in (v_order,'gid://shopify/Order/'||v_order);
    v_count:=coalesce(cardinality(v_cases),0);
    if v_count=0 then
      v_intake:=v_intake||jsonb_build_array(jsonb_build_object('origin',v_candidate->>'origin','shopifyOrderId',v_order,'result','UNMAPPED'));
      if (v_candidate->>'origin'='legacy_due' or not exists(select 1 from jsonb_array_elements(p_request->'candidates') c
          where c->>'origin'='legacy_due' and c->>'shopifyOrderId'=v_order)) and v_next<=v_now and v_locked<=v_now
        and (v_legacy is null or (v_next,v_first,v_order)<((v_legacy->>'nextAttemptAt')::timestamptz,(v_legacy->>'firstSeenAt')::timestamptz,v_legacy->>'shopifyOrderId')) then
        v_legacy:=v_candidate-'legacyAlerts';
        if v_candidate->>'origin'='handoff' then
          v_legacy:=v_legacy||jsonb_build_object('firstSeenAt',v_first,'nextAttemptAt',v_next,'lockedUntil',0);
        end if;
      end if;
      continue;
    end if;
    if v_count<>1 then
      v_intake:=v_intake||jsonb_build_array(jsonb_build_object('origin',v_candidate->>'origin','shopifyOrderId',v_order,'result','IDENTITY_MISMATCH'));
      continue;
    end if;
    select * into v_case from public.billing_cases where id=v_cases[1];
    if v_case.shopify_order_name<>v_name then
      v_intake:=v_intake||jsonb_build_array(jsonb_build_object('origin',v_candidate->>'origin','shopifyOrderId',v_order,'result','IDENTITY_MISMATCH'));
      continue;
    end if;
    v_observation:=jsonb_build_object('shopifyOrderId',v_order,'shopifyOrderName',v_name,
      'amountCents',v_candidate->'amountCents','currency',v_candidate->'currency','sourceRevision',v_candidate->'sourceRevision');
    v_hash:=encode(extensions.digest(v_observation::text,'sha256'),'hex');
    v_key:='billing:'||v_case.id::text||':reconcile:manual-shopify-paid:v1';
    insert into public.billing_jobs(billing_case_id,idempotency_key,job_type,payload,next_attempt_at)
      values(v_case.id,v_key,'RECONCILE',jsonb_build_object('scope','MANUAL_SHOPIFY_PAID','contractVersion',1,
        'firstSeenAt',v_first,'input',jsonb_build_object('generation',1,'fingerprint',v_hash,'observation',v_observation),
        'manualPaidAlerts',v_alerts),greatest(v_next,v_locked)) on conflict(idempotency_key) do nothing;
    select * into v_job from public.billing_jobs where idempotency_key=v_key for update;
    if v_job.job_type<>'RECONCILE' or v_job.billing_case_id<>v_case.id or v_job.payload->>'scope' is distinct from 'MANUAL_SHOPIFY_PAID' then
      raise exception 'MANUAL_PAID_JOB_IDENTITY_INVALID';
    end if;
    -- Existing proof always wins over imported dedupe memory.
    v_alerts:=v_alerts||coalesce(v_job.payload->'manualPaidAlerts','{}');
    if v_alerts is distinct from coalesce(v_job.payload->'manualPaidAlerts','{}') then
      update public.billing_jobs set payload=jsonb_set(payload,'{manualPaidAlerts}',v_alerts) where id=v_job.id returning * into v_job;
    end if;
    v_changed:=v_job.payload#>>'{input,fingerprint}' is distinct from v_hash;
    v_generation:=coalesce((v_job.payload#>>'{input,generation}')::integer,1);
    -- A stale legacy snapshot cannot replace an already admitted handoff or reopen DONE.
    if v_changed and v_candidate->>'origin'='handoff' and v_job.status<>'BLOCKED' then
      update public.billing_jobs set payload=jsonb_set(payload,'{input}',jsonb_build_object('generation',v_generation+1,'fingerprint',v_hash,'observation',v_observation)),
        next_attempt_at=case
          when status='PENDING' and payload#>>'{lastCheck,outcome}'='READ_RETRY_REQUIRED' and next_attempt_at>v_now then next_attempt_at
          when status='PENDING' then least(coalesce(next_attempt_at,v_now),v_now) else next_attempt_at end
        where id=v_job.id returning * into v_job;
    end if;
    v_reused:=false;
    if v_job.status='DONE' and v_candidate->>'origin'='handoff' then
      v_source:=v_observation->'sourceRevision'; v_source_time:=null;
      begin
        if jsonb_typeof(v_source->'updatedAt')='string' then v_source_time:=(v_source->>'updatedAt')::timestamptz; end if;
      exception when invalid_datetime_format or datetime_field_overflow then v_source_time:=null;
      end;
      v_eligible:=coalesce(jsonb_typeof(v_source)='object' and v_source_time is not null and v_source_time<=v_now
        and v_source->>'updatedAt' ~ '^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$'
        and v_source->>'financialStatus'='paid' and v_source->'cancelledAt'='null'::jsonb
        and v_source->'refundCount'='0'::jsonb and v_source->'manualPaidObserved'='true'::jsonb
        and v_source->>'paymentRoute'='VORKASSE' and v_observation->>'currency'='EUR'
        and jsonb_typeof(v_observation->'amountCents')='number' and v_observation->>'amountCents' ~ '^[1-9][0-9]{0,14}$',false);
      -- A dual-provider closure is terminal while the invoice/case identity and paid source remain unchanged.
      if v_eligible and v_job.payload->'autoPaidClosure' is not null then
        select * into v_case from public.billing_cases where id=v_job.billing_case_id for share;
        select to_jsonb(d) into v_invoice from public.billing_documents d where d.billing_case_id=v_case.id
          and d.document_type='INVOICE' and d.status in ('FINALIZED','SENT') order by created_at desc,id limit 1;
        v_reused:=coalesce(
          v_job.payload#>>'{autoPaidClosure,evidence,shopify,id}'=v_order
          and v_job.payload#>>'{autoPaidClosure,evidence,shopify,name}'=v_name
          and (v_job.payload#>'{autoPaidClosure,evidence,shopify,amountCents}'=v_observation->'amountCents'
            or (v_job.payload#>>'{autoPaidClosure,evidence,basis}'='APPROVED_SETTLEMENT'
                and v_job.payload#>'{manualSettlement,receivedCents}'=v_job.payload#>'{autoPaidClosure,evidence,invoice,paidCents}'
                and v_job.payload#>'{manualSettlement,invoiceGrossCents}'=v_job.payload#>'{autoPaidClosure,evidence,invoice,amountCents}'
                and (v_observation->'amountCents'=v_job.payload#>'{manualSettlement,receivedCents}'
                     or v_observation->'amountCents'=v_job.payload#>'{manualSettlement,invoiceGrossCents}')))
          and v_job.payload#>>'{autoPaidClosure,binding,caseId}'=v_case.id::text
          and v_job.payload#>>'{autoPaidClosure,binding,snapshotHash}'=v_case.source_snapshot_hash
          and v_job.payload#>>'{autoPaidClosure,binding,revision}'=v_case.current_revision::text
          and v_job.payload#>>'{autoPaidClosure,binding,invoiceId}'=v_invoice->>'easybill_document_id'
          and (v_case.total_gross_cents=(v_observation->>'amountCents')::bigint
            or (v_job.payload#>>'{autoPaidClosure,evidence,basis}'='APPROVED_SETTLEMENT'
                and v_job.payload#>'{manualSettlement,receivedCents}'=v_observation->'amountCents'
                and v_job.payload#>>'{manualSettlement,invoiceGrossCents}'=v_case.total_gross_cents::text))
          and v_case.currency='EUR',false);
      end if;
      if not v_reused and v_eligible and v_job.payload#>>'{lastCheck,outcome}'='EXACT_INVOICE_PAID'
        and v_job.payload#>>'{lastCheck,reusePolicy}'='2'
        and v_job.payload#>>'{lastCheck,inputFingerprint}'=v_hash
        and (v_job.payload#>>'{lastCheck,validUntil}')::timestamptz>clock_timestamp() then
        select * into v_case from public.billing_cases where id=v_job.billing_case_id for share;
        select to_jsonb(d) into v_invoice from public.billing_documents d where d.billing_case_id=v_case.id
          and d.document_type='INVOICE' and d.status in ('FINALIZED','SENT') order by created_at desc,id limit 1;
        v_binding:=jsonb_build_object('caseId',v_case.id,'orderId',v_case.shopify_order_id,'orderName',v_case.shopify_order_name,
          'snapshotHash',v_case.source_snapshot_hash,'revision',v_case.current_revision,'amountCents',v_case.total_gross_cents,'currency',v_case.currency,
          'invoiceId',v_invoice->'id','invoiceRevision',v_invoice->'revision','easybillDocumentId',v_invoice->'easybill_document_id');
        v_reused:=v_invoice is not null and encode(extensions.digest(v_binding::text,'sha256'),'hex')=v_job.payload#>>'{lastCheck,bindingFingerprint}'
          and (v_job.payload#>>'{lastCheck,validUntil}')::timestamptz>clock_timestamp();
      end if;
      if not v_reused then
        update public.billing_jobs set status='PENDING',next_attempt_at=v_now where id=v_job.id returning * into v_job;
      end if;
    end if;
    v_result:=case when v_reused then 'FRESH_REUSED' when v_job.status='BLOCKED' then 'BLOCKED' when v_job.status='PROCESSING' then 'BUSY'
      when v_job.status='PENDING' and v_job.next_attempt_at<=v_now then 'ACCEPTED'
      when v_job.status='PENDING' then 'NOT_DUE' else 'UNCHANGED' end;
    v_intake:=v_intake||jsonb_build_array(jsonb_build_object('origin',v_candidate->>'origin','shopifyOrderId',v_order,
      'result',v_result,'billingCaseId',v_case.id,'jobId',v_job.id,'nextAttemptAt',v_job.next_attempt_at));
  end loop;
  if v_operation='admit' then
    return public.billing_manual_paid_record_claim_receipt(p_request,jsonb_build_object('ok',true,'scope','MANUAL_SHOPIFY_PAID','intake',v_intake,'claimed',null,'legacySelected',null));
  end if;
  v_now:=clock_timestamp();
  -- Expiry never authorizes another attempt after a possibly effective request.
  with expired as (
    select id from public.billing_jobs where job_type='RECONCILE' and payload->>'scope'='MANUAL_SHOPIFY_PAID'
      and status='PROCESSING' and lease_expires_at<=v_now order by lease_expires_at,id for update skip locked limit 201
  ) update public.billing_jobs j set status='BLOCKED',next_attempt_at=null,last_error='LEASE_EXPIRED_REVIEW_REQUIRED'
    from expired e where j.id=e.id;
  select * into v_due from public.billing_jobs where job_type='RECONCILE' and payload->>'scope'='MANUAL_SHOPIFY_PAID'
    and status='PENDING' and next_attempt_at<=v_now
    order by next_attempt_at,coalesce((payload->>'firstSeenAt')::timestamptz,created_at),id for update skip locked limit 1;
  if v_legacy is not null and (v_due.id is null or
    ((v_legacy->>'nextAttemptAt')::timestamptz,(v_legacy->>'firstSeenAt')::timestamptz,v_legacy->>'shopifyOrderId')<
    (v_due.next_attempt_at,coalesce((v_due.payload->>'firstSeenAt')::timestamptz,v_due.created_at),v_due.payload#>>'{input,observation,shopifyOrderId}')) then
    return public.billing_manual_paid_record_claim_receipt(p_request,jsonb_build_object('ok',true,'scope','MANUAL_SHOPIFY_PAID','intake',v_intake,'claimed',null,'legacySelected',v_legacy));
  end if;
  if v_due.id is not null then
    select * into v_case from public.billing_cases where id=v_due.billing_case_id;
    select to_jsonb(d) into v_invoice from public.billing_documents d where d.billing_case_id=v_case.id
      and d.document_type='INVOICE' and d.status in ('FINALIZED','SENT') order by created_at desc,id limit 1;
    v_binding:=jsonb_build_object('caseId',v_case.id,'orderId',v_case.shopify_order_id,'orderName',v_case.shopify_order_name,
      'snapshotHash',v_case.source_snapshot_hash,'revision',v_case.current_revision,'amountCents',v_case.total_gross_cents,'currency',v_case.currency,
      'invoiceId',v_invoice->'id','invoiceRevision',v_invoice->'revision','easybillDocumentId',v_invoice->'easybill_document_id');
    update public.billing_jobs set status='PROCESSING',attempt_count=attempt_count+1,lease_token=gen_random_uuid()::text,
      lease_expires_at=v_now+make_interval(secs=>v_lease),last_error=null,
      payload=jsonb_set(payload,'{claim}',jsonb_build_object('executionId',v_exec,'inputGeneration',payload#>'{input,generation}',
        'inputFingerprint',payload#>'{input,fingerprint}','bindingFingerprint',encode(extensions.digest(v_binding::text,'sha256'),'hex'),'startedAt',v_now))
      where id=v_due.id returning * into v_job;
    v_claimed:=jsonb_build_object('job',to_jsonb(v_job),'billingCase',to_jsonb(v_case),'originalInvoice',v_invoice,'claimContext',v_job.payload->'claim');
  end if;
  return public.billing_manual_paid_record_claim_receipt(p_request,jsonb_build_object('ok',true,'scope','MANUAL_SHOPIFY_PAID','intake',v_intake,'claimed',v_claimed,'legacySelected',null));
end;
$function$

;
commit;
