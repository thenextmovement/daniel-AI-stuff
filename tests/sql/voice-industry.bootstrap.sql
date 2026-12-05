create table crm_organizations(id uuid primary key,slug text);
insert into crm_organizations values('a0000000-0000-0000-0000-000000000001','neontrip');
alter table master_requests add primary key(id),add organization_id uuid,add status text default 'new';
