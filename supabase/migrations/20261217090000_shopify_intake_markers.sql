-- Completed HTTP intakes only. A billing event by itself does not prove that
-- observing the paid transition (a second transaction) also succeeded.
create table public.billing_shopify_intake_markers (
  fingerprint text primary key check (fingerprint ~ '^[0-9]{1,20}:(created|paid)$'),
  completed_at timestamptz not null default now()
);
alter table public.billing_shopify_intake_markers enable row level security;
revoke all on public.billing_shopify_intake_markers from public, anon, authenticated, service_role;
grant select, insert on public.billing_shopify_intake_markers to service_role;

create function public.billing_read_shopify_markers(p_ids text[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object('completed', coalesce(jsonb_object_agg(m.fingerprint, m.completed_at), '{}'::jsonb))
  from public.billing_shopify_intake_markers m
  where m.fingerprint in (
    select id || suffix from unnest(p_ids) id
    cross join (values (':created'), (':paid')) v(suffix)
    where id ~ '^[0-9]{1,20}$'
  );
$$;

create function public.billing_complete_shopify_marker(p_fingerprint text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.billing_events e join public.billing_cases c on c.id = e.billing_case_id
    where e.idempotency_key = 'shopify-universal:' || p_fingerprint
      and e.source = 'shopify-universal'
      and e.event_type in ('BILLING_CASE_CREATED','INTAKE_REPLAY')
      and regexp_replace(c.shopify_order_id, '^gid://shopify/Order/', '') = split_part(p_fingerprint, ':', 1)
  ) then
    raise exception 'missing_confirmed_shopify_intake';
  end if;
  insert into public.billing_shopify_intake_markers(fingerprint)
    values (p_fingerprint) on conflict (fingerprint) do nothing;
  return jsonb_build_object('completed', p_fingerprint);
end;
$$;
revoke all on function public.billing_read_shopify_markers(text[]), public.billing_complete_shopify_marker(text) from public, anon, authenticated;
grant execute on function public.billing_read_shopify_markers(text[]), public.billing_complete_shopify_marker(text) to service_role;
