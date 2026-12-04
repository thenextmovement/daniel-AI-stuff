import json, os, pathlib, subprocess, time
root=pathlib.Path(__file__).resolve().parents[2]
container='neontrip-overpayment-test-'+str(os.getpid())
def run(args,**kw): return subprocess.run(args,text=True,capture_output=True,check=True,**kw)
def sql(s):
 try:return run(['docker','exec','-i',container,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres'],input=s).stdout.strip()
 except subprocess.CalledProcessError as e:raise RuntimeError(e.stderr) from e
try:
 run(['docker','run','-d','--pull=never','--name',container,'--network','none','--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17-alpine'])
 for _ in range(60):
  if subprocess.run(['docker','exec',container,'pg_isready','-h','127.0.0.1','-U','postgres'],capture_output=True).returncode==0:break
  time.sleep(.1)
 sql('create role anon; create role authenticated; create role service_role; create schema extensions; create extension pgcrypto with schema extensions;')
 for name in ['20260819170000_create_billing_cases.sql','20260819180000_create_billing_case_actions.sql','20260819183000_create_billing_job_worker.sql','20260819190000_create_billing_financial_events.sql','20260821153000_queue_billing_customer_delivery.sql']:
  sql((root/'supabase/migrations'/name).read_text())
 sql('alter table billing_cases add column payment_policy_code text, add column cash_allowance_percent numeric, add column cash_allowance_days int;')
 for f in json.loads((root/'artifacts/overpayment-paid/live-functions.json').read_text()):sql(f['definition'])
 migration=root/'supabase/migrations/20261204170000_billing_overpayment_paid.sql'
 if migration.exists():sql(migration.read_text())
 def case(i,invoice=False):
  cid=sql(f"insert into billing_cases(source_system,source_snapshot_hash,shopify_order_id,shopify_order_name,currency,subtotal_net_cents,vat_cents,total_gross_cents,tax_treatment,tax_review_status,status,portal_token_hash,final_invoice_at) values('TEST','test','{i}','#NEONT{i}','EUR',147322,0,147322,'DE_STANDARD','NOT_REQUIRED','PAYMENT_PENDING','{i}',{'now()' if invoice else 'null'}) returning id")
  if invoice:sql(f"insert into billing_documents(billing_case_id,document_type,document_number,status,easybill_document_id,payload_hash,amount_cents,currency) values('{cid}','INVOICE','#NEONT{i}','SENT','{i}','test',147322,'EUR')")
  return cid
 def pay(i,amount=151422,tx=None,**extra):
  evidence={'source':'NEONTRIP Qonto Webhook v2 Aktiv','referenceNeonNumber':f'NEONT{i}','rematched':False,'overpaymentAccepted':True,'customerIdentityMatchType':'EXACT_NORMALIZED',**extra}
  tx=tx or f'tx-{i}'
  return json.loads(sql(f"select billing_payment_ingest('{i}','QONTO','{tx}',{amount},'EUR',now(),'event-{tx}','{json.dumps(evidence)}')"))
 cid=case(9001,True);p=pay(9001)
 assert p['matchStatus']=='MATCHED',p
 assert sql(f"select amount_cents from billing_payments where id='{p['id']}'")=='151422'
 assert sql(f"select evidence->>'unallocatedCents' from billing_payments where id='{p['id']}'")=='4100'
 assert sql(f"select payload->>'amountCents' from billing_jobs where billing_case_id='{cid}' and job_type='PROJECT_PAYMENT_EASYBILL'")=='147322'
 assert sql(f"select count(*) from billing_incidents where billing_case_id='{cid}'")=='0'
 assert pay(9001)['duplicate'] is True
 count=sql(f"select count(*) from billing_jobs where billing_case_id='{cid}'")
 pay(9001,160000,'repeat-9001')
 assert sql(f"select count(*) from billing_jobs where billing_case_id='{cid}'")==count
 assert sql(f"select count(*) from billing_incidents where billing_case_id='{cid}'")=='0'
 print('PASS full actual receipt, capped projection, replay and distinct repeat')
 cid2=case(9002);p=pay(9002)
 assert p['matchStatus']=='MATCHED',p
 assert sql(f"select payload->>'customerEmailSuppressed' from billing_jobs where billing_case_id='{cid2}' and job_type='CREATE_INVOICE'")=='true'
 sql(f"insert into billing_documents(billing_case_id,document_type,document_number,status,easybill_document_id,payload_hash,amount_cents,currency) values('{cid2}','INVOICE','#NEONT9002','FINALIZED','9002','test',147322,'EUR')")
 assert sql(f"select count(*) from billing_jobs where billing_case_id='{cid2}' and job_type='SEND_CUSTOMER_DOCUMENT'")=='0'
 # A later finalization without an origin job still must stay silent.
 cid7=case(9007);pay(9007)
 sql(f"delete from billing_jobs where billing_case_id='{cid7}'")
 sql(f"insert into billing_documents(billing_case_id,document_type,document_number,status,easybill_document_id,payload_hash,amount_cents,currency) values('{cid7}','INVOICE','#NEONT9007','FINALIZED','9007','test',147322,'EUR')")
 assert sql(f"select count(*) from billing_jobs where billing_case_id='{cid7}' and job_type='SEND_CUSTOMER_DOCUMENT'")=='0'
 print('PASS final invoice created without customer delivery')
 case(9003);assert pay(9003,140000)['matchStatus']=='PARTIAL'
 case(9004);assert pay(9004,147322)['matchStatus']=='MATCHED'
 case(9005);assert pay(9005,overpaymentAccepted=False)['matchStatus']=='OVERPAID'
 case(9006);assert pay(9006,referenceNeonNumber='NEONT9999')['matchStatus']=='OVERPAID'
 print('PASS unchanged underpayment, exact payment and unmatched-overpayment safeguards')
finally:subprocess.run(['docker','rm','-f',container],capture_output=True)
