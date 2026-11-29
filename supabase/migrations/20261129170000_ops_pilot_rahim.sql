begin;
create table public.voice_pilot_calls (
 id uuid primary key,
 staff_id uuid not null references public.voice_staff(id),
 device_id uuid not null references public.voice_staff_devices(id),
 customer_id uuid not null references public.master_customers(id),
 request_id text not null,
 phone text not null check(phone='+4915904209999'),
 direction text not null check(direction='outbound'),
 stage text not null check(stage in ('request','offer','follow_up')),
 status_snapshot jsonb not null default '{}',
 state text not null default 'reserved' check(state in ('reserved','dialing','connected','stopping','ended')),
 created_at timestamptz not null default now(),
 answered_at timestamptz,
 ended_at timestamptz,
 talk_seconds integer not null default 0 check(talk_seconds>=0),
 duration_confirmed boolean not null default false,
 revision bigint not null default 0,
 tracking_snapshot jsonb not null default '{}',
 updated_at timestamptz not null default now(),
 check(staff_id='c618927b-6b4e-425d-917a-be72e7b905bf')
);
alter table public.voice_pilot_calls enable row level security;
revoke all on public.voice_pilot_calls from anon,authenticated;
grant select,insert,update on public.voice_pilot_calls to service_role;
comment on table public.voice_pilot_calls is 'Isolated Rahim outbound pilot. Real talk duration requires duration_confirmed; pilot calls do not award commission.';
commit;
