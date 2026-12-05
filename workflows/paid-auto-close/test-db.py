#!/usr/bin/env python3
"""Isolated PostgreSQL only. No network, production fixture or credentials."""
import os,subprocess,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2]
NAME='paid-auto-close-test-'+str(os.getpid())
def sql(text):
 p=subprocess.run(['docker','exec','-i',NAME,'psql','-XAtq','-v','ON_ERROR_STOP=1','-U','postgres'],input=text,text=True,capture_output=True)
 if p.returncode:raise RuntimeError(p.stderr)
 if p.stderr:print(p.stderr.strip())
try:
 subprocess.run(['docker','run','-d','--pull=never','--name',NAME,'--network','none','--tmpfs','/var/lib/postgresql/data','-e','POSTGRES_HOST_AUTH_METHOD=trust','postgres:17-alpine'],check=True,capture_output=True)
 for _ in range(50):
  if subprocess.run(['docker','exec',NAME,'pg_isready','-h','127.0.0.1','-U','postgres'],capture_output=True).returncode==0:break
  time.sleep(.1)
 sql('create role anon;create role authenticated;create role service_role;create schema extensions;create extension pgcrypto with schema extensions;grant usage on schema public,extensions to service_role;')
 for p in sorted((ROOT/'supabase/migrations').glob('*.sql')):
  if ('billing' in p.name or 'sync_vat_decision_to_shopify_before_proforma' in p.name) and '_rollback' not in p.name and p.name!='20261204170000_billing_overpayment_paid.sql':sql(p.read_text())
 for f in ['20260909163454_manual_paid_reconciliation_state.sql','20260909170545_manual_paid_reconciliation_reuse.sql','20261020101455_manual_paid_read_rate_limit.sql','20261025220000_manual_paid_claim_receipts.sql']:sql((ROOT/'supabase/migrations'/f).read_text())
 sql("""create table email_locks(request_id text primary key,status text,lease_until timestamptz);create table shopify_orders(shopify_order_id text primary key,name text,total_price numeric);
 create table workflow_audit_log(id uuid primary key default gen_random_uuid(),document_id text,workflow_name text,action text,status text,metadata jsonb,created_at timestamptz default now());
 create table dunning_status(shopify_order_number text primary key,mahnstufe int default 0,last_sent_at timestamptz,next_due_at timestamptz,paused boolean default false,note text,updated_by text,updated_at timestamptz default now());""")
 sql((ROOT/'supabase/migrations/20260909143000_add_dunning_pause_controls.sql').read_text())
 for f in ['20261205230000_paid_queue_auto_close.sql','20261205230100_paid_queue_reentry_guard.sql','20261205232500_paid_queue_batch_budget.sql','20261205234000_paid_queue_adjusted_settlement.sql']:sql((ROOT/'supabase/migrations'/f).read_text())
 sql((ROOT/'workflows/paid-auto-close/closure.test.sql').read_text())
 print('PASS isolated PostgreSQL integration')
finally:subprocess.run(['docker','rm','-f',NAME],capture_output=True)
