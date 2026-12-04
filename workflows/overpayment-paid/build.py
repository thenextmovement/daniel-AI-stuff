import json,pathlib,hashlib
root=pathlib.Path(__file__).resolve().parents[2]
ws=json.loads((root/'workflows/overpayment-paid/baseline.json').read_text())
def node(name):return next(n['parameters'] for w in ws for n in w['nodes'] if n['name']==name)
def replace(s,a,b):
 assert s.count(a)==1,(a,s.count(a))
 return s.replace(a,b)
p=node('Validate Order');s=p['jsCode']
anchor="    if (primary?.cancelled_at) {"
insert="""    // 2026-12-04: a uniquely referenced excess settles the invoice silently.
    // Keep actual bank amount; do not broaden amount-only rematching.
    if (exactPrimaryOrders.length === 1 && !primary.cancelled_at &&
        prevData.fuzzyMatch === false && primaryIdentity.score >= 85 &&
        !(Array.isArray(primary.refunds) && primary.refunds.length) &&
        cents(primary.current_total_price ?? primary.total_price) === settlement.orderCents &&
        Number.isSafeInteger(txCents) && settlement.orderCents > 0 && txCents > settlement.orderCents &&
        primary.currency === 'EUR' && prevData.raw_transaction?.currency === 'EUR' &&
        prevData.raw_transaction?.status === 'completed' && prevData.raw_transaction?.side === 'credit' &&
        ['pending','partially_paid','paid'].includes(String(primary.financial_status).toLowerCase())) {
      return {...success(primary, primaryIdentity, false, null), overpaymentAccepted:true,
        customerEmailSuppressed:true, unallocatedCents:txCents-settlement.orderCents};
    }

"""
p['jsCode']=replace(s,anchor,insert+anchor)
p=node('Billing v2: Record Payment');p['body']=replace(p['body'],'evidence:{reference:',"evidence:{overpaymentAccepted:$json.overpaymentAccepted===true,customerEmailSuppressed:$json.overpaymentAccepted===true,reference:")
p=node('Select Unique Qonto Payment');s=p['jsCode']
s=replace(s,' || amountCents > Number(ctx.amountCents)','')
s=replace(s,"let selected = [];","let overpaymentAccepted = false;\nlet selected = [];")
s=replace(s,"  if (exactTotal !== Number(ctx.amountCents)) {","  overpaymentAccepted = exactTotal > Number(ctx.amountCents) && exactReference.length === 1 &&\n    exactReference.every(row => row.refExact && !row.conflictingRef && row.identityStrong) && Number(ctx.easybillPaidCents || 0) === 0;\n  if (exactTotal !== Number(ctx.amountCents) && !overpaymentAccepted) {")
s=replace(s,"if (!toBook.length || toBookTotal !== remainingCents) {","if (!toBook.length || (toBookTotal !== remainingCents && !(overpaymentAccepted && toBook.length === 1 && toBookTotal > remainingCents && remainingCents === Number(ctx.amountCents)))) {")
s=replace(s,"return [{json:{...ctx,action:'CONTINUE',qonto:","return [{json:{...ctx,action:'CONTINUE',overpaymentAccepted,customerEmailSuppressed:overpaymentAccepted,qonto:")
p['jsCode']=s
p=node('Guard Legacy Transaction Ledger');p['jsCode']=replace(p['jsCode'],"    evidence:{","    evidence:{\n      overpaymentAccepted:ctx.overpaymentAccepted===true,\n      customerEmailSuppressed:ctx.overpaymentAccepted===true,\n      referenceNeonNumber:text(ctx.shopifyOrderName).replace(/^#/,''),\n      rematched:false,")
p=node('Prepare Exact Easybill Projection Job');s=p['jsCode']
s=replace(s,'  const amountCents = Number(qonto.amountCents);',"  const receivedCents = Number(qonto.amountCents);\n  const amountCents = ctx.overpaymentAccepted === true && qontos.length === 1 && Number(ctx.easybillPaidCents || 0) === 0\n    ? Math.min(receivedCents,Number(ctx.amountCents)) : receivedCents;")
s=replace(s,'Number(payment.amountCents ?? payment.amount_cents) !== amountCents','Number(payment.amountCents ?? payment.amount_cents) !== receivedCents')
p['jsCode']=s
p=node('Legacy: Prepare Existing Invoice Case');s=p['jsCode']
s=replace(s,"amountCents!==Number(previous.amountCents)||", "(amountCents!==Number(previous.amountCents)&&!(previous.overpaymentAccepted===true&&Number(previous.amountCents)>amountCents))||")
s=replace(s,"p_snapshot:{source:'qonto-legacy-existing-invoice'", "p_snapshot:{customerEmailSuppressed:previous.overpaymentAccepted===true,source:'qonto-legacy-existing-invoice'")
s=replace(s,"evidence:{reference:","evidence:{overpaymentAccepted:previous.overpaymentAccepted===true,customerEmailSuppressed:previous.overpaymentAccepted===true,reference:")
p['jsCode']=s
(root/'workflows/overpayment-paid/candidate.json').write_text(json.dumps(ws,indent=2)+'\n')
defs=json.loads((root/'artifacts/overpayment-paid/live-functions.json').read_text());original=next(f['definition'] for f in defs if f['proname']=='billing_payment_ingest');s=original
s=replace(s,'  v_repeat boolean;','  v_repeat boolean;\n  v_overpayment boolean := false;\n  v_allocated bigint;\n  v_previous bigint;')
s=replace(s,'  select coalesce(sum(amount_cents),0)+p_amount_cents into v_total',"  select coalesce(sum(coalesce((evidence->>'allocatedCents')::bigint,amount_cents)),0)+p_amount_cents into v_total")
anchor="  v_match := case"
s=replace(s,anchor,"""  v_previous := v_total-p_amount_cents;
  v_allocated := least(p_amount_cents,greatest(v_case.total_gross_cents-v_previous,0));
  v_overpayment := v_total > v_case.total_gross_cents and v_case.total_gross_cents > 0
    and p_provider='QONTO' and p_evidence->>'overpaymentAccepted'='true'
    and p_evidence->>'rematched'='false'
    and p_evidence->>'referenceNeonNumber'=trim(leading '#' from v_case.shopify_order_name)
    and p_evidence->>'source' in ('NEONTRIP Qonto Webhook v2 Aktiv','NEONTRIP Manual Shopify Paid Qonto Reconciliation v1','NEONTRIP Qonto Webhook v2 Aktiv legacy admission')
    and v_case.cancelled_at is null and v_case.refunded_at is null;

"""+anchor)
# Preserve old repeat handling, then extend only the newly verified overpayment path.
anchor="  v_payment_evidence := coalesce(p_evidence,'{}'::jsonb) || jsonb_build_object("
s=replace(s,anchor,"""  if v_overpayment then
    v_repeat := v_previous >= v_case.total_gross_cents and v_case.paid_at is not null;
    v_match := case when v_repeat then 'OVERPAID' else 'MATCHED' end;
  end if;
"""+anchor+"""
    'overpaymentAccepted',coalesce(v_overpayment,false),
    'customerEmailSuppressed',coalesce(v_overpayment,false),
    'allocatedCents',case when v_overpayment then v_allocated else p_amount_cents end,
    'unallocatedCents',case when v_overpayment then p_amount_cents-v_allocated else 0 end,""")
s=replace(s,"jsonb_build_object('documentNumber',v_case.shopify_order_name,'trigger','PAYMENT_RECEIVED')","jsonb_build_object('documentNumber',v_case.shopify_order_name,'trigger','PAYMENT_RECEIVED','customerEmailSuppressed',coalesce(v_overpayment,false))")
s=replace(s,"          'amountCents',v_total,","          'amountCents',case when v_overpayment then v_case.total_gross_cents else v_total end,")
s=replace(s,"        'amountCents',p_amount_cents,\n        'receivedCumulativeCents'","        'amountCents',case when v_overpayment then v_allocated else p_amount_cents end,\n        'receivedCumulativeCents'")
# The existing finalization trigger has an explicit per-job mail suppression gate.
anchor="    if v_case.tax_review_status<>'REVIEW_REQUIRED' and v_case.final_invoice_at is null then"
s=replace(s,anchor,"""    if v_overpayment then
      update public.billing_jobs set payload=payload||'{"customerEmailSuppressed":true}'::jsonb
      where billing_case_id=v_case.id and job_type='CREATE_INVOICE';
    end if;

"""+anchor)
# Guard exact live baseline; retain permissions/signature and untouched branches.
md5=hashlib.md5(original.encode()).hexdigest()
sql="-- Future, uniquely matched Qonto overpayments settle principal without customer contact.\n-- No historical data updates, refunds, or provider calls.\nDO $guard$ BEGIN\n IF md5(pg_get_functiondef('public.billing_payment_ingest(text,text,text,bigint,text,timestamptz,text,jsonb)'::regprocedure)) <> '"+md5+"' THEN RAISE EXCEPTION 'BILLING_OVERPAYMENT_FUNCTION_DRIFT'; END IF;\nEND $guard$;\n"+s+";\n"
(root/'supabase/migrations/20261204170000_billing_overpayment_paid.sql').write_text(sql)

original=next(f['definition'] for f in defs if f['proname']=='billing_case_ingest')
s=replace(original,"      'revision',0,","      'customerEmailSuppressed',coalesce(p_snapshot->>'customerEmailSuppressed','false')='true',\n      'revision',0,")
md5=hashlib.md5(original.encode()).hexdigest()
sql+="DO $guard$ BEGIN IF md5(pg_get_functiondef('public.billing_case_ingest(jsonb,jsonb,text,text,text)'::regprocedure)) <> '"+md5+"' THEN RAISE EXCEPTION 'BILLING_OVERPAYMENT_INTAKE_DRIFT'; END IF; END $guard$;\n"+s+";\n"
(root/'supabase/migrations/20261204170000_billing_overpayment_paid.sql').write_text(sql)
# Also suppress finalization after deferred tax review or a pre-existing invoice job.
original=next(f['definition'] for f in defs if f['proname']=='billing_queue_customer_document_after_finalize')
s=replace(original,"  v_recipient := lower(btrim(coalesce(","""  if new.document_type='INVOICE' and exists (
    select 1 from public.billing_payments p where p.billing_case_id=new.billing_case_id
      and p.evidence->>'overpaymentAccepted'='true'
      and p.evidence->>'customerEmailSuppressed'='true'
  ) then return new; end if;

  v_recipient := lower(btrim(coalesce(""")
md5=hashlib.md5(original.encode()).hexdigest()
sql+="DO $guard$ BEGIN IF md5(pg_get_functiondef('public.billing_queue_customer_document_after_finalize()'::regprocedure)) <> '"+md5+"' THEN RAISE EXCEPTION 'BILLING_OVERPAYMENT_DELIVERY_DRIFT'; END IF; END $guard$;\n"+s+";\n"
(root/'supabase/migrations/20261204170000_billing_overpayment_paid.sql').write_text(sql)
