-- Future, uniquely matched Qonto overpayments settle principal without customer contact.
-- No historical data updates, refunds, or provider calls.
DO $guard$ BEGIN
 IF md5(pg_get_functiondef('public.billing_payment_ingest(text,text,text,bigint,text,timestamptz,text,jsonb)'::regprocedure)) <> 'f0510e5be861dd2ed3820d301a99c24a' THEN RAISE EXCEPTION 'BILLING_OVERPAYMENT_FUNCTION_DRIFT'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.billing_payment_ingest(p_shopify_order_id text, p_provider text, p_provider_transaction_id text, p_amount_cents bigint, p_currency text, p_booked_at timestamp with time zone, p_source_event_id text, p_evidence jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_case public.billing_cases;
  v_payment public.billing_payments;
  v_total bigint;
  v_match text;
  v_repeat boolean;
  v_overpayment boolean := false;
  v_allocated bigint;
  v_previous bigint;
  v_is_skonto boolean := false;
  v_skonto_cents bigint := 0;
  v_expected_skonto_payment_cents bigint := 0;
  v_skonto_deadline timestamptz;
  v_invoice_document_id text;
  v_payment_evidence jsonb;
begin
  select * into v_case
  from public.billing_cases
  where shopify_order_id=p_shopify_order_id
     or shopify_order_id='gid://shopify/Order/'||p_shopify_order_id
  for update;

  if not found then raise exception 'BILLING_CASE_NOT_FOUND'; end if;

  select * into v_payment
  from public.billing_payments
  where provider=p_provider and provider_transaction_id=p_provider_transaction_id;

  if found then
    return jsonb_build_object(
      'id',v_payment.id,
      'duplicate',true,
      'matchStatus',v_payment.match_status,
      'billingCaseId',v_case.id,
      'billingCaseStatus',v_case.status,
      'settlementType',coalesce(v_payment.evidence->>'settlementType','FULL'),
      'skontoCents',coalesce((v_payment.evidence->>'skontoCents')::bigint,0)
    );
  end if;

  if p_amount_cents<=0 or upper(p_currency)<>v_case.currency then
    raise exception 'BILLING_PAYMENT_INVALID';
  end if;


  -- BEGIN manual partial projection guard
  if p_evidence->>'projectionPolicy' = 'EXACT_EXISTING_INVOICE_REMAINDER' then
    if p_provider <> 'QONTO'
       or p_evidence->>'source' is distinct from 'NEONTRIP Manual Shopify Paid Qonto Reconciliation v1'
       or v_case.final_invoice_at is null
       or coalesce(p_evidence->>'manualShopifyTransactionId','') !~ '^[0-9]+$'
       or coalesce(p_evidence->>'easybillPaidCentsBefore','') !~ '^[0-9]+$'
       or coalesce(p_evidence->>'easybillRemainingCentsBefore','') !~ '^[0-9]+$'
       or (p_evidence->>'easybillPaidCentsBefore')::bigint <= 0
       or (p_evidence->>'easybillRemainingCentsBefore')::bigint <= 0
       or (p_evidence->>'easybillPaidCentsBefore')::bigint
          + (p_evidence->>'easybillRemainingCentsBefore')::bigint <> v_case.total_gross_cents
       or jsonb_typeof(p_evidence->'qontoTransactionIds') is distinct from 'array'
       or not coalesce((p_evidence->'qontoTransactionIds') ? p_provider_transaction_id,false)
       or not exists (
         select 1 from public.billing_documents d
         where d.billing_case_id=v_case.id and d.document_type='INVOICE'
           and d.status in ('FINALIZED','SENT')
           and d.easybill_document_id=p_evidence->>'easybillDocumentId'
           and d.amount_cents=v_case.total_gross_cents and d.currency=v_case.currency
       ) then
      raise exception 'BILLING_MANUAL_PARTIAL_PROJECTION_EVIDENCE_INVALID';
    end if;
  end if;
  -- END manual partial projection guard

  select coalesce(sum(coalesce((evidence->>'allocatedCents')::bigint,amount_cents)),0)+p_amount_cents into v_total
  from public.billing_payments
  where billing_case_id=v_case.id and match_status in ('MATCHED','PARTIAL');

  if v_case.payment_policy_code='UMDASCH_3PCT_30D'
     and v_case.cash_allowance_percent is not null
     and v_case.cash_allowance_days is not null
     and v_case.final_invoice_at is not null then
    v_skonto_cents := round(v_case.total_gross_cents * v_case.cash_allowance_percent / 100.0)::bigint;
    v_expected_skonto_payment_cents := v_case.total_gross_cents - v_skonto_cents;
    v_skonto_deadline := (
      (
        (v_case.final_invoice_at at time zone 'Europe/Berlin')::date
        + v_case.cash_allowance_days
        + 1
      )::timestamp at time zone 'Europe/Berlin'
    ) - interval '1 microsecond';
    v_is_skonto := v_total = v_expected_skonto_payment_cents and p_booked_at <= v_skonto_deadline;
  end if;

  v_previous := v_total-p_amount_cents;
  v_allocated := least(p_amount_cents,greatest(v_case.total_gross_cents-v_previous,0));
  v_overpayment := v_total > v_case.total_gross_cents and v_case.total_gross_cents > 0
    and p_provider='QONTO' and p_evidence->>'overpaymentAccepted'='true'
    and p_evidence->>'rematched'='false'
    and p_evidence->>'referenceNeonNumber'=trim(leading '#' from v_case.shopify_order_name)
    and p_evidence->>'source' in ('NEONTRIP Qonto Webhook v2 Aktiv','NEONTRIP Manual Shopify Paid Qonto Reconciliation v1','NEONTRIP Qonto Webhook v2 Aktiv legacy admission')
    and v_case.cancelled_at is null and v_case.refunded_at is null;

  v_match := case
    when v_total=v_case.total_gross_cents then 'MATCHED'
    when v_is_skonto then 'MATCHED'
    when v_total<v_case.total_gross_cents then 'PARTIAL'
    else 'OVERPAID'
  end;

  -- A distinct Qonto credit repeating an already settled full payment.
  v_repeat := v_match='OVERPAID' and p_provider='QONTO'
    and p_evidence->>'source'='NEONTRIP Qonto Webhook v2 Aktiv'
    and p_evidence->>'rematched'='false'
    and p_evidence->>'referenceNeonNumber'=trim(leading '#' from v_case.shopify_order_name)
    and p_amount_cents=v_case.total_gross_cents and v_case.paid_at is not null
    and v_case.status in ('PAID','INVOICED','DELIVERED','INVOICE_PENDING')
    and v_case.cancelled_at is null and v_case.refunded_at is null
    and exists(select 1 from public.billing_payments p where p.billing_case_id=v_case.id
      and p.provider='QONTO' and p.match_status='MATCHED' and p.amount_cents=p_amount_cents
      and p.currency=upper(p_currency) and p.booked_at<=p_booked_at);
  if v_overpayment then
    v_repeat := v_previous >= v_case.total_gross_cents and v_case.paid_at is not null;
    v_match := case when v_repeat then 'OVERPAID' else 'MATCHED' end;
  end if;
  v_payment_evidence := coalesce(p_evidence,'{}'::jsonb) || jsonb_build_object(
    'overpaymentAccepted',coalesce(v_overpayment,false),
    'customerEmailSuppressed',coalesce(v_overpayment,false),
    'allocatedCents',case when v_overpayment then v_allocated else p_amount_cents end,
    'unallocatedCents',case when v_overpayment then p_amount_cents-v_allocated else 0 end,
    'settlementType',case when v_repeat then 'CONFIRMED_REPEAT' when v_is_skonto then 'SKONTO' else case when v_match='MATCHED' then 'FULL' else v_match end end,
    'invoiceGrossCents',v_case.total_gross_cents,
    'receivedCumulativeCents',v_total,
    'skontoCents',case when v_is_skonto then v_skonto_cents else 0 end,
    'cashAllowancePercent',case when v_is_skonto then v_case.cash_allowance_percent else null end,
    'cashAllowanceDays',case when v_is_skonto then v_case.cash_allowance_days else null end,
    'cashAllowanceDeadline',case when v_is_skonto then v_skonto_deadline else null end
  );

  insert into public.billing_payments (
    billing_case_id,provider,provider_transaction_id,amount_cents,currency,booked_at,
    match_status,raw_reference,evidence
  ) values (
    v_case.id,p_provider,p_provider_transaction_id,p_amount_cents,upper(p_currency),p_booked_at,
    v_match,p_evidence->>'reference',v_payment_evidence
  ) returning * into v_payment;

  insert into public.billing_events (
    billing_case_id,idempotency_key,event_type,source,actor,correlation_id,payload
  ) values (
    v_case.id,p_source_event_id,
    case when v_is_skonto then 'PAYMENT_INGESTED_WITH_SKONTO' else 'PAYMENT_INGESTED' end,
    p_provider,'system',p_provider_transaction_id,to_jsonb(v_payment)
  ) on conflict (idempotency_key) do nothing;

  if v_repeat then
    update public.billing_payments set shopify_projection_status='NOT_REQUIRED',
      easybill_projection_status='NOT_REQUIRED' where id=v_payment.id;
  elsif v_match='MATCHED' then
    update public.billing_payments
    set match_status='MATCHED',updated_at=now()
    where billing_case_id=v_case.id and match_status='PARTIAL';

    update public.billing_cases
    set paid_at=coalesce(paid_at,p_booked_at),
        status=case
          when tax_review_status='REVIEW_REQUIRED' then 'MANUAL_REVIEW'
          when final_invoice_at is null then 'INVOICE_PENDING'
          else 'INVOICED'
        end,
        lock_version=lock_version+1
    where id=v_case.id
    returning * into v_case;

    if v_overpayment then
      update public.billing_jobs set payload=payload||'{"customerEmailSuppressed":true}'::jsonb
      where billing_case_id=v_case.id and job_type='CREATE_INVOICE';
    end if;

    if v_case.tax_review_status<>'REVIEW_REQUIRED' and v_case.final_invoice_at is null then
      insert into public.billing_jobs (billing_case_id,idempotency_key,job_type,payload)
      values (
        v_case.id,'billing:'||v_case.id::text||':invoice','CREATE_INVOICE',
        jsonb_build_object('documentNumber',v_case.shopify_order_name,'trigger','PAYMENT_RECEIVED','customerEmailSuppressed',coalesce(v_overpayment,false))
      ) on conflict (idempotency_key) do nothing;
    elsif v_case.final_invoice_at is not null and coalesce(p_evidence->>'projectionPolicy','') <> 'EXACT_EXISTING_INVOICE_REMAINDER' then
      select easybill_document_id into v_invoice_document_id
      from public.billing_documents
      where billing_case_id=v_case.id
        and document_type='INVOICE'
        and status in ('FINALIZED','SENT')
      order by created_at desc
      limit 1;

      if v_invoice_document_id is null then
        raise exception 'BILLING_FINAL_INVOICE_DOCUMENT_MISSING';
      end if;

      insert into public.billing_jobs (billing_case_id,idempotency_key,job_type,payload)
      values (
        v_case.id,
        'billing:'||v_case.id::text||':project-payment-easybill',
        'PROJECT_PAYMENT_EASYBILL',
        jsonb_build_object(
          'paymentId',v_payment.id,
          'documentId',v_invoice_document_id,
          'amountCents',case when v_overpayment then v_case.total_gross_cents else v_total end,
          'paidAt',p_booked_at,
          'markPaid',v_is_skonto,
          'settlementType',case when v_is_skonto then 'SKONTO' else 'FULL' end,
          'skontoCents',case when v_is_skonto then v_skonto_cents else 0 end,
          'invoiceGrossCents',v_case.total_gross_cents
        )
      ) on conflict (idempotency_key) do nothing;
    end if;

    insert into public.billing_jobs (billing_case_id,idempotency_key,job_type,payload)
    values (
      v_case.id,
      'payment:'||v_payment.id::text||':shopify',
      'PROJECT_PAYMENT_SHOPIFY',
      jsonb_build_object(
        'paymentId',v_payment.id,
        'amountCents',case when v_overpayment then v_allocated else p_amount_cents end,
        'receivedCumulativeCents',v_total,
        'bookedAt',p_booked_at,
        'settlementType',case when v_is_skonto then 'SKONTO' else 'FULL' end,
        'skontoCents',case when v_is_skonto then v_skonto_cents else 0 end,
        'invoiceGrossCents',v_case.total_gross_cents
      )
    ) on conflict (idempotency_key) do nothing;
  else
    update public.billing_cases
    set status='MANUAL_REVIEW',lock_version=lock_version+1
    where id=v_case.id
    returning * into v_case;

    insert into public.billing_incidents (
      billing_case_id,incident_key,severity,title,summary,details
    ) values (
      v_case.id,'payment-review:'||v_payment.id::text,'WARNING',
      case when v_match='PARTIAL' then 'Teilzahlung manuell prüfen' else 'Überzahlung manuell prüfen' end,
      case
        when v_case.payment_policy_code='UMDASCH_3PCT_30D' and v_total=v_expected_skonto_payment_cents and v_case.final_invoice_at is null
          then 'Der Skontobetrag ging vor der finalen Rechnung ein und wird deshalb nicht automatisch abgeschlossen.'
        when v_case.payment_policy_code='UMDASCH_3PCT_30D' and v_total=v_expected_skonto_payment_cents and p_booked_at>coalesce(v_skonto_deadline,p_booked_at)
          then 'Der Skontobetrag ging nach Ablauf der 30-Tage-Frist ein und wird deshalb nicht automatisch abgeschlossen.'
        else 'Teil- oder Überzahlungen erzeugen nicht automatisch eine finale Rechnung.'
      end,
      jsonb_build_object(
        'paymentId',v_payment.id,
        'amountCents',p_amount_cents,
        'cumulativeCents',v_total,
        'expectedCents',v_case.total_gross_cents,
        'expectedSkontoPaymentCents',case when v_case.payment_policy_code='UMDASCH_3PCT_30D' then v_expected_skonto_payment_cents else null end,
        'skontoDeadline',v_skonto_deadline
      )
    ) on conflict (incident_key) do nothing;
  end if;

  return jsonb_build_object(
    'id',v_payment.id,
    'duplicate',false,
    'matchStatus',v_match,
    'billingCaseId',v_case.id,
    'billingCaseStatus',v_case.status,
    'settlementType',case when v_repeat then 'CONFIRMED_REPEAT' when v_is_skonto then 'SKONTO' else case when v_match='MATCHED' then 'FULL' else v_match end end,
    'skontoCents',case when v_is_skonto then v_skonto_cents else 0 end,
    'receivedCents',v_total,
    'invoiceGrossCents',v_case.total_gross_cents
  );
end;
$function$
;
DO $guard$ BEGIN IF md5(pg_get_functiondef('public.billing_case_ingest(jsonb,jsonb,text,text,text)'::regprocedure)) <> '9af935d633d7e5b346be1654ac047f0c' THEN RAISE EXCEPTION 'BILLING_OVERPAYMENT_INTAKE_DRIFT'; END IF; END $guard$;
CREATE OR REPLACE FUNCTION public.billing_case_ingest(p_case jsonb, p_snapshot jsonb, p_snapshot_hash text, p_source_event_id text, p_portal_token_hash text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_case public.billing_cases;
  v_conflict boolean := false;
  v_universal_replay boolean := false;
  v_initial_type text := upper(coalesce(nullif(p_case->>'initial_document_type',''),'PROFORMA'));
  v_job_type text;
  v_job_key text;
  v_document_number text;
  v_is_umdasch boolean := false;
begin
  if v_initial_type not in ('PROFORMA','INVOICE') then
    raise exception 'BILLING_INITIAL_DOCUMENT_TYPE_INVALID';
  end if;

  v_is_umdasch :=
    lower(coalesce(p_case->>'customer_email','')) ~ '@([a-z0-9-]+\.)*umdasch\.[a-z]{2,}$'
    or lower(coalesce(p_case->'customer'->>'email','')) ~ '@([a-z0-9-]+\.)*umdasch\.[a-z]{2,}$'
    or lower(coalesce(p_case->'billing_address'->>'email','')) ~ '@([a-z0-9-]+\.)*umdasch\.[a-z]{2,}$'
    or lower(coalesce(p_case->'billing_address'->>'invoiceEmail','')) ~ '@([a-z0-9-]+\.)*umdasch\.[a-z]{2,}$'
    or position('umdasch' in lower(coalesce(p_case->'customer'->>'company',''))) > 0
    or position('umdasch' in lower(coalesce(p_case->'billing_address'->>'company',''))) > 0
    or position('umdasch' in lower(coalesce(p_case->'delivery_address'->>'company',''))) > 0;

  select * into v_case
  from public.billing_cases
  where replace(shopify_order_id,'gid://shopify/Order/','') =
        replace(p_case->>'shopify_order_id','gid://shopify/Order/','')
  for update;

  if found then
    v_universal_replay := p_case->>'source_system' = 'shopify-universal';
    v_conflict := not v_universal_replay and v_case.source_snapshot_hash <> p_snapshot_hash;

    insert into public.billing_events (
      billing_case_id,idempotency_key,event_type,source,actor,correlation_id,payload
    ) values (
      v_case.id,
      p_source_event_id,
      case when v_conflict then 'INTAKE_SNAPSHOT_CONFLICT' else 'INTAKE_REPLAY' end,
      coalesce(p_case->>'source_system','unknown'),
      'system',
      p_source_event_id,
      jsonb_build_object(
        'incomingHash',p_snapshot_hash,
        'storedHash',v_case.source_snapshot_hash,
        'universalReplay',v_universal_replay
      )
    ) on conflict (idempotency_key) do nothing;

    if v_conflict then
      update public.billing_cases
      set status='SYNC_BLOCKED',lock_version=lock_version+1
      where id=v_case.id
      returning * into v_case;

      insert into public.billing_incidents (
        billing_case_id,incident_key,severity,title,summary,details
      ) values (
        v_case.id,
        'intake-conflict:'||v_case.id::text||':'||p_snapshot_hash,
        'URGENT',
        'Shopify/Ops-Auftragssnapshot weicht ab',
        'Ein bekannter Shopify-Auftrag wurde mit abweichenden Finanz- oder Steuerdaten erneut übergeben.',
        jsonb_build_object('incomingHash',p_snapshot_hash,'storedHash',v_case.source_snapshot_hash)
      ) on conflict (incident_key) do nothing;
    end if;

    return jsonb_build_object(
      'id',v_case.id,
      'created',false,
      'conflict',v_conflict,
      'status',v_case.status,
      'paymentPolicyCode',v_case.payment_policy_code,
      'cashAllowancePercent',v_case.cash_allowance_percent,
      'cashAllowanceDays',v_case.cash_allowance_days
    );
  end if;

  insert into public.billing_cases (
    source_system,source_offer_id,source_acceptance_id,source_snapshot_hash,
    shopify_order_id,shopify_order_name,customer,customer_email,project_number,
    billing_address,delivery_address,line_items,totals,currency,
    subtotal_net_cents,vat_cents,total_gross_cents,payment_method,payment_terms_days,
    payment_policy_code,cash_allowance_percent,cash_allowance_days,
    tax_treatment,tax_review_status,tax_exempt,vat_id,vat_validation,status,
    portal_token_hash,accepted_at,paid_at
  ) values (
    p_case->>'source_system',nullif(p_case->>'source_offer_id',''),nullif(p_case->>'source_acceptance_id',''),p_snapshot_hash,
    p_case->>'shopify_order_id',p_case->>'shopify_order_name',coalesce(p_case->'customer','{}'::jsonb),
    nullif(p_case->>'customer_email',''),nullif(p_case->>'project_number',''),
    coalesce(p_case->'billing_address','{}'::jsonb),coalesce(p_case->'delivery_address','{}'::jsonb),
    coalesce(p_case->'line_items','[]'::jsonb),coalesce(p_case->'totals','{}'::jsonb),p_case->>'currency',
    (p_case->>'subtotal_net_cents')::bigint,(p_case->>'vat_cents')::bigint,(p_case->>'total_gross_cents')::bigint,
    case when v_is_umdasch then 'KAUF_AUF_RECHNUNG' else p_case->>'payment_method' end,
    case when v_is_umdasch then 30 else nullif(p_case->>'payment_terms_days','')::integer end,
    case when v_is_umdasch then 'UMDASCH_3PCT_30D' else null end,
    case when v_is_umdasch then 3.00 else null end,
    case when v_is_umdasch then 30 else null end,
    p_case->>'tax_treatment',p_case->>'tax_review_status',(p_case->>'tax_exempt')::boolean,
    nullif(p_case->>'vat_id',''),p_case->'vat_validation',p_case->>'status',p_portal_token_hash,
    nullif(p_case->>'accepted_at','')::timestamptz,nullif(p_case->>'paid_at','')::timestamptz
  ) returning * into v_case;

  insert into public.billing_case_versions (
    billing_case_id,revision,snapshot_hash,snapshot,source,actor,reason
  ) values (
    v_case.id,0,p_snapshot_hash,
    p_snapshot || case when v_is_umdasch then jsonb_build_object(
      'paymentPolicy',jsonb_build_object('code','UMDASCH_3PCT_30D','cashAllowancePercent',3,'cashAllowanceDays',30,'paymentTermsDays',30)
    ) else '{}'::jsonb end,
    v_case.source_system,'system','INITIAL_INTAKE'
  );

  insert into public.billing_events (
    billing_case_id,idempotency_key,event_type,source,actor,correlation_id,payload
  ) values (
    v_case.id,p_source_event_id,'BILLING_CASE_CREATED',v_case.source_system,'system',p_source_event_id,
    p_snapshot || case when v_is_umdasch then jsonb_build_object(
      'paymentPolicy',jsonb_build_object('code','UMDASCH_3PCT_30D','cashAllowancePercent',3,'cashAllowanceDays',30,'paymentTermsDays',30)
    ) else '{}'::jsonb end
  );

  if v_initial_type = 'INVOICE' then
    v_job_type := 'CREATE_INVOICE';
    v_job_key := 'billing:'||v_case.id::text||':invoice';
    v_document_number := v_case.shopify_order_name;
  else
    v_job_type := 'CREATE_PROFORMA';
    v_job_key := 'billing:'||v_case.id::text||':proforma:0';
    v_document_number := 'PF-'||replace(v_case.shopify_order_name,'#','');
  end if;

  insert into public.billing_jobs (
    billing_case_id,idempotency_key,job_type,payload
  ) values (
    v_case.id,
    v_job_key,
    v_job_type,
    jsonb_build_object(
      'customerEmailSuppressed',coalesce(p_snapshot->>'customerEmailSuppressed','false')='true',
      'revision',0,
      'documentNumber',v_document_number,
      'trigger',case when v_initial_type='INVOICE' then 'SHOPIFY_ALREADY_PAID' else 'SHOPIFY_ORDER_CREATED' end
    )
  );

  if v_case.tax_review_status='REVIEW_REQUIRED' then
    insert into public.billing_incidents (
      billing_case_id,incident_key,severity,title,summary,details
    ) values (
      v_case.id,'vat-review:'||v_case.id::text,'WARNING',
      'Umsatzsteuer-ID passt nicht eindeutig zur Firma',
      'Bestellung und Produktion bleiben möglich. Bitte USt-ID, Firmenname und Anschrift vor der finalen Nettorechnung prüfen.',
      jsonb_build_object('vatId',v_case.vat_id,'validation',v_case.vat_validation)
    ) on conflict (incident_key) do nothing;

    insert into public.billing_jobs (
      billing_case_id,idempotency_key,job_type,payload
    ) values (
      v_case.id,'billing:'||v_case.id::text||':verify-vat','VERIFY_VAT',
      jsonb_build_object('vatId',v_case.vat_id,'validation',v_case.vat_validation)
    ) on conflict (idempotency_key) do nothing;
  end if;

  return jsonb_build_object(
    'id',v_case.id,
    'created',true,
    'conflict',false,
    'status',v_case.status,
    'paymentPolicyCode',v_case.payment_policy_code,
    'cashAllowancePercent',v_case.cash_allowance_percent,
    'cashAllowanceDays',v_case.cash_allowance_days
  );
end;
$function$
;
DO $guard$ BEGIN IF md5(pg_get_functiondef('public.billing_queue_customer_document_after_finalize()'::regprocedure)) <> '63f200db76f6a9caae3efd15453cac5d' THEN RAISE EXCEPTION 'BILLING_OVERPAYMENT_DELIVERY_DRIFT'; END IF; END $guard$;
CREATE OR REPLACE FUNCTION public.billing_queue_customer_document_after_finalize()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_case public.billing_cases;
  v_origin_payload jsonb := '{}'::jsonb;
  v_initial_payload jsonb := '{}'::jsonb;
  v_recipient text;
  v_recipient_source text;
  v_delivery_kind text;
  v_portal_url text;
begin
  if new.status <> 'FINALIZED'
    or (tg_op = 'UPDATE' and old.status = 'FINALIZED') then
    return new;
  end if;

  select * into v_case
  from public.billing_cases
  where id = new.billing_case_id;

  if not found then
    return new;
  end if;

  -- A proforma can finish after payment even if it was claimed beforehand.
  -- Keep the provider document as evidence, without queuing a payment demand.
  if new.document_type = 'PROFORMA'
    and (v_case.paid_at is not null or v_case.final_invoice_at is not null) then
    return new;
  end if;

  if new.document_type='INVOICE' and exists (
    select 1 from public.billing_payments p where p.billing_case_id=new.billing_case_id
      and p.evidence->>'overpaymentAccepted'='true'
      and p.evidence->>'customerEmailSuppressed'='true'
  ) then return new; end if;

  v_recipient := lower(btrim(coalesce(
    nullif(v_case.billing_address->>'invoiceEmail', ''),
    nullif(v_case.customer_email, ''),
    nullif(v_case.customer->>'email', ''),
    ''
  )));
  v_recipient_source := case
    when nullif(btrim(v_case.billing_address->>'invoiceEmail'), '') is not null then 'INVOICE_EMAIL'
    when nullif(btrim(v_case.customer_email), '') is not null then 'BILLING_CASE_EMAIL'
    when nullif(btrim(v_case.customer->>'email'), '') is not null then 'CUSTOMER_EMAIL_FALLBACK'
    else 'MISSING'
  end;

  select coalesce(j.payload, '{}'::jsonb) into v_origin_payload
  from public.billing_jobs j
  where j.billing_case_id = new.billing_case_id
    and j.job_type = case new.document_type
      when 'PROFORMA' then 'CREATE_PROFORMA'
      when 'INVOICE' then 'CREATE_INVOICE'
      when 'CREDIT' then 'CREATE_CREDIT'
      when 'CANCELLATION' then 'CREATE_CANCELLATION'
    end
    and j.payload->>'documentNumber' = new.document_number
  order by j.created_at desc
  limit 1;

  if new.document_type in ('INVOICE', 'PROFORMA')
    and lower(coalesce(v_origin_payload->>'customerEmailSuppressed', 'false')) = 'true' then
    return new;
  end if;

  select coalesce(j.payload, '{}'::jsonb) into v_initial_payload
  from public.billing_jobs j
  where j.billing_case_id = new.billing_case_id
    and j.job_type = 'CREATE_PROFORMA'
    and coalesce((j.payload->>'revision')::integer, 0) = 0
  order by j.created_at asc
  limit 1;

  v_portal_url := coalesce(nullif(v_origin_payload->>'portalUrl', ''), nullif(v_initial_payload->>'portalUrl', ''));
  if v_portal_url !~ '^https://rechnung\.neontrip\.de/[A-Za-z0-9_-]+$' then
    raise exception 'BILLING_CUSTOMER_DELIVERY_PORTAL_URL_INVALID';
  end if;

  v_delivery_kind := case new.document_type
    when 'PROFORMA' then case when new.revision = 0 then 'ORDER_CONFIRMATION_PROFORMA' else 'PROFORMA_UPDATE' end
    when 'INVOICE' then 'INVOICE'
    when 'CREDIT' then 'CREDIT'
    when 'CANCELLATION' then 'CANCELLATION'
  end;

  insert into public.billing_jobs (billing_case_id, idempotency_key, job_type, payload)
  values (
    new.billing_case_id,
    'send-customer-document:' || new.id::text,
    'SEND_CUSTOMER_DOCUMENT',
    jsonb_build_object(
      'billingDocumentId', new.id,
      'easybillDocumentId', new.easybill_document_id,
      'documentNumber', new.document_number,
      'documentType', new.document_type,
      'deliveryKind', v_delivery_kind,
      'recipient', v_recipient,
      'recipientSource', v_recipient_source,
      'portalUrl', v_portal_url,
      'shopifyOrderName', v_case.shopify_order_name,
      'sourceOfferId', v_case.source_offer_id,
      'projectNumber', v_case.project_number
    )
  )
  on conflict (idempotency_key) do nothing;

  return new;
end;
$function$
;
