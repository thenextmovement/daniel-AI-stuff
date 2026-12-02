-- Additional isolated fixture after test_voice_commission_fixture.sql and commission migrations.
create table workflow_audit_log(id uuid primary key default gen_random_uuid(),document_id text,workflow_name text not null,action text not null,status text default 'success',error_message text,metadata jsonb,created_at timestamptz default now());
grant select,insert on workflow_audit_log to service_role;
grant select on master_requests,voice_staff to service_role;
