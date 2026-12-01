create role anon; create role authenticated; create role service_role;
create table voice_staff(id uuid primary key,display_name text);
create table voice_staff_devices(id uuid primary key);
create table master_customers(id uuid primary key);
create table master_requests(id uuid primary key,request_id text,customer_id uuid);
create table supplier_sales(id uuid primary key default gen_random_uuid(),source text,offer_id text,request_id text,offer_snapshot jsonb);
create view voice_customer_events as select null::uuid customer_id,null::text id,null::timestamptz occurred_at,null::text kind,null::text subject,null::text detail,null::text request_ref,null::uuid session_id where false;
insert into voice_staff values ('0f828912-0611-4c89-a8d5-89ff52a6c202','Fabienne'),('c618927b-6b4e-425d-917a-be72e7b905bf','Rahim');
insert into voice_staff_devices values ('00000000-0000-4000-8000-000000000001');
insert into master_customers values ('00000000-0000-4000-8000-000000000002');
insert into master_requests values ('00000000-0000-4000-8000-000000000003','request', '00000000-0000-4000-8000-000000000002');

alter table master_requests add column created_at timestamptz not null default now();
alter table master_customers add column email text;
