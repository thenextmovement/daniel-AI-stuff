begin;
create function pg_temp.fixture() returns uuid language plpgsql as $$
declare c uuid;
begin
 delete from billing_jobs; delete from billing_documents; delete from billing_incidents; delete from billing_cases;
 delete from dunning_status; delete from workflow_audit_log; delete from dunning_pause_events; delete from shopify_orders;
 insert into shopify_orders(shopify_order_id,name,total_price) values('123','#NEONT123',100);
 insert into billing_cases(source_system,source_snapshot_hash,shopify_order_id,shopify_order_name,currency,subtotal_net_cents,vat_cents,total_gross_cents,tax_treatment,tax_review_status,status,portal_token_hash)
 values('test','snapshot','123','#NEONT123','EUR',10000,0,10000,'DE_STANDARD','NOT_REQUIRED','INVOICED','test') returning id into c;
 insert into billing_documents(billing_case_id,document_type,document_number,status,easybill_document_id,payload_hash,amount_cents,currency)
 values(c,'INVOICE','#NEONT123','SENT','456','snapshot',10000,'EUR');
 delete from billing_jobs;
 insert into billing_jobs(billing_case_id,idempotency_key,job_type,status,last_error,payload)
 values(c,'test-reconcile','RECONCILE','BLOCKED','LEASE_EXPIRED_REVIEW_REQUIRED','{"scope":"MANUAL_SHOPIFY_PAID"}');
 insert into dunning_status(shopify_order_number,paused,next_due_at)values('#NEONT123',false,now());
 insert into workflow_audit_log(document_id,workflow_name,action,status,metadata)
 values('123','TICKET-248 Legacy Enrollment','legacy_candidate_enrolled','success','{"candidate_snapshot":{"shopify_order_name":"#NEONT123"}}');
 return c;
end $$;
create function pg_temp.proof() returns jsonb language sql as $$
select '{"basis":"EXACT_INVOICE_PAID","executionId":"123","shopify":{"id":"123","name":"#NEONT123","status":"paid","outstandingCents":0,"amountCents":10000,"currency":"EUR","cancelledAt":null},"invoice":{"id":"456","number":"#NEONT123","type":"INVOICE","amountCents":10000,"paidCents":10000,"paidAt":"2026-12-05","currency":"EUR","isDraft":false,"cancelId":null},"payments":[]}'::jsonb||jsonb_build_object('checkedAt',to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'));
$$;
do $test$
declare c uuid; ctx jsonb; p jsonb; r jsonb; before_data jsonb; req jsonb; admitted jsonb; d uuid;
begin
 c:=pg_temp.fixture();ctx:=paid_queue_context('123');p:=pg_temp.proof();
 assert jsonb_array_length(paid_queue_candidates('','{}')->'candidates')=1,'candidate scan';
 select jsonb_build_object('cases',(select jsonb_agg(to_jsonb(x)) from billing_cases x),'invoices',(select jsonb_agg(to_jsonb(x)) from billing_documents x),'payments',(select jsonb_agg(to_jsonb(x)) from billing_payments x)) into before_data;
 r:=close_confirmed_paid_queue(ctx,p);
 assert r->>'status'='CLOSED','must close confirmed paid';
 assert (select paused and next_due_at is null and pause_mode='manual' from dunning_status);
 assert (select status='DONE' and last_error is null and payload->'autoPaidClosure' is not null from billing_jobs);
 assert (select action='legacy_candidate_closed_paid' from workflow_audit_log where workflow_name='TICKET-248 Legacy Enrollment');
 assert not exists(select 1 from billing_jobs where job_type like 'PROJECT_PAYMENT%'),'no financial effects';
 assert before_data=jsonb_build_object('cases',(select jsonb_agg(to_jsonb(x)) from billing_cases x),'invoices',(select jsonb_agg(to_jsonb(x)) from billing_documents x),'payments',(select jsonb_agg(to_jsonb(x)) from billing_payments x)),'financial records unchanged';
 assert close_confirmed_paid_queue(ctx,p)->>'status'='CHANGED','stale replay makes no writes';
 assert (select count(*)=1 from dunning_pause_events),'no duplicate pause';
 assert jsonb_array_length(paid_queue_candidates('','{}')->'candidates')=0,'removed from scan';
 -- Same canonical manual-paid handoff must not reopen an automatic closure.
 update billing_jobs set idempotency_key='billing:'||c||':reconcile:manual-shopify-paid:v1';
 req:=jsonb_build_object('scope','MANUAL_SHOPIFY_PAID','operation','admit','worker','isolated-auto-close','executionId','999','jobTypes',jsonb_build_array('RECONCILE'),
 'candidates',jsonb_build_array(jsonb_build_object('origin','handoff','shopifyOrderId','123','shopifyOrderName','#NEONT123','amountCents',10000,'currency','EUR',
 'sourceRevision',jsonb_build_object('updatedAt','2026-01-01T00:00:00Z','financialStatus','paid','cancelledAt',null,'refundCount',0,'manualPaidObserved',true,'paymentRoute','VORKASSE'))));
 admitted:=billing_manual_paid_claim(req);
 assert admitted#>>'{intake,0,result}'='FRESH_REUSED','unchanged paid confirmation remains terminal';
 assert (select status='DONE' from billing_jobs);
 update billing_cases set current_revision=current_revision+1 where id=c;
 admitted:=billing_manual_paid_claim(req||'{"executionId":"1000"}');
 assert (select status='PENDING' from billing_jobs),'changed invoice context rechecked';
 -- Historical DONE jobs also receive a live proof, so stale handoffs cannot reopen them.
 c:=pg_temp.fixture();update billing_jobs set status='DONE';
 update dunning_status set paused=true,pause_mode='manual',pause_reason='paid',paused_by='Rahim',paused_at=now(),next_due_at=null;
 update workflow_audit_log set action='legacy_candidate_closed_paid';
 assert jsonb_array_length(paid_queue_candidates('','{}')->'candidates')=1,'old DONE must gain terminal proof';
 ctx:=paid_queue_context('123');assert close_confirmed_paid_queue(ctx,pg_temp.proof())->>'status'='CLOSED';
 assert (select status='DONE' and payload->'autoPaidClosure' is not null from billing_jobs);
 assert jsonb_array_length(paid_queue_candidates('','{}')->'candidates')=0;
 -- Busy claim and concurrent state change are not overwritten.
 c:=pg_temp.fixture();update billing_jobs set status='PROCESSING';ctx:=paid_queue_context('123');
 assert close_confirmed_paid_queue(ctx,pg_temp.proof())->>'status'='BUSY';
 assert (select paused=false from dunning_status);
 update billing_jobs set status='BLOCKED';ctx:=paid_queue_context('123');
 update dunning_status set note='concurrent manual edit';
 assert close_confirmed_paid_queue(ctx,pg_temp.proof())->>'status'='CHANGED';
 -- Missing/partial/wrong provider proof and stale proof reject atomically.
 c:=pg_temp.fixture();ctx:=paid_queue_context('123');
 begin perform close_confirmed_paid_queue(ctx,jsonb_set(pg_temp.proof(),'{invoice,paidCents}','5000'));raise exception 'expected rejection';exception when others then assert SQLERRM='PAID_CLOSURE_PAYMENT_NOT_CONFIRMED';end;
 begin perform close_confirmed_paid_queue(ctx,jsonb_set(pg_temp.proof(),'{shopify,status}','"pending"'));raise exception 'expected rejection';exception when others then assert SQLERRM='PAID_CLOSURE_PROVIDER_MISMATCH';end;
 begin perform close_confirmed_paid_queue(ctx,pg_temp.proof()||'{"checkedAt":"2020-01-01T00:00:00Z"}');raise exception 'expected rejection';exception when others then assert SQLERRM='PAID_CLOSURE_STALE_PROOF';end;
 assert (select status='BLOCKED' from billing_jobs) and (select not paused from dunning_status),'reject leaves all queues untouched';
 -- Previously agreed permanent hold is preserved verbatim.
 update dunning_status set paused=true,pause_mode='manual',pause_reason='approved existing hold',paused_by='Rahim',paused_at=now(),note='keep history',next_due_at=null;
 ctx:=paid_queue_context('123');perform close_confirmed_paid_queue(ctx,pg_temp.proof());
 assert (select pause_reason='approved existing hold' and note='keep history' and paused_by='Rahim' from dunning_status),'preserve manual decision';
 -- Approved settlement closes with actual lower cash, no invented payments.
 c:=pg_temp.fixture();update billing_jobs set payload=payload||'{"manualSettlement":{"sourceTask":"approved","settlementType":"SKONTO","invoiceGrossCents":10000,"receivedCents":9700,"skontoCents":300}}';
 ctx:=paid_queue_context('123');p:=jsonb_set(pg_temp.proof(),'{invoice,paidCents}','9700')||'{"basis":"APPROVED_SETTLEMENT"}';
 assert close_confirmed_paid_queue(ctx,p)->>'status'='CLOSED';
 -- Approved discount reflected in Shopify is a matching settlement, not an unpaid difference.
 c:=pg_temp.fixture();update billing_jobs set payload=payload||'{"manualSettlement":{"sourceTask":"approved","settlementType":"SKONTO","invoiceGrossCents":10000,"receivedCents":9700,"skontoCents":300}}';
 ctx:=paid_queue_context('123');p:=jsonb_set(jsonb_set(pg_temp.proof(),'{invoice,paidCents}','9700'),'{shopify,amountCents}','9700')||'{"basis":"APPROVED_SETTLEMENT"}';
 begin perform close_confirmed_paid_queue(ctx,jsonb_set(p,'{shopify,amountCents}','9600'));raise exception 'expected rejection';exception when others then assert SQLERRM='PAID_CLOSURE_SHOPIFY_AMOUNT_NOT_CONFIRMED';end;
 begin perform close_confirmed_paid_queue(ctx,jsonb_set(p,'{shopify,amountCents}','null'));raise exception 'expected rejection';exception when others then assert SQLERRM='PAID_CLOSURE_SHOPIFY_AMOUNT_NOT_CONFIRMED';end;
 assert close_confirmed_paid_queue(ctx,p)->>'status'='CLOSED';
 update billing_jobs set idempotency_key='billing:'||c||':reconcile:manual-shopify-paid:v1';
 admitted:=billing_manual_paid_claim(jsonb_set(req,'{candidates,0,amountCents}','9700'));
 assert admitted#>>'{intake,0,result}'='FRESH_REUSED','adjusted settled Shopify total remains terminal';
 admitted:=billing_manual_paid_claim(req);
 assert admitted#>>'{intake,0,result}'='FRESH_REUSED','original approved gross representation also remains terminal';
 assert (select status='DONE' from billing_jobs);
 -- Fee-only residual closes from complete ledger; other negative entries don't.
 c:=pg_temp.fixture();ctx:=paid_queue_context('123');
 p:=jsonb_set(pg_temp.proof(),'{invoice,paidCents}','9500')||'{"basis":"BOOKED_PRINCIPAL","payments":[{"id":"1","documentId":"456","amount":10000,"isOverdueFee":false},{"id":"2","documentId":"456","amount":-500,"isOverdueFee":true}]}';
 assert close_confirmed_paid_queue(ctx,p)->>'status'='CLOSED';
 c:=pg_temp.fixture();ctx:=paid_queue_context('123');p:=jsonb_set(p,'{payments,1,isOverdueFee}','false');
 begin perform close_confirmed_paid_queue(ctx,p);raise exception 'expected rejection';exception when others then assert SQLERRM='PAID_CLOSURE_PAYMENT_NOT_CONFIRMED';end;
 assert not has_function_privilege('anon','close_confirmed_paid_queue(jsonb,jsonb)','execute');
 assert not has_function_privilege('authenticated','paid_queue_candidates(text,text[])','execute');
 raise notice 'PASS automatic closure, queue removal, no money/mail, idempotency, active-claim and concurrent-change guard, terminal reentry, changed-revision recheck, approved settlement, separate fees, ACL';
end $test$;
rollback;
