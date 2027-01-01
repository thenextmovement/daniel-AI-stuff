create role anon;
create role authenticated;
create role service_role bypassrls;
create table public.billing_cases(id int primary key,shopify_order_id text);
create table public.billing_events(billing_case_id int,idempotency_key text,source text,event_type text);
grant select on public.billing_cases, public.billing_events to service_role;
insert into public.billing_cases values (1,'gid://shopify/Order/42'),(2,'43');
insert into public.billing_events values (1,'shopify-universal:42:created','shopify-universal','INTAKE_REPLAY'),(1,'shopify-universal:42:paid','shopify-universal','BILLING_CASE_CREATED'),(2,'shopify-universal:44:paid','shopify-universal','INTAKE_REPLAY');
\i /tmp/markers.sql
set role service_role;
do $$
begin
  assert not has_function_privilege('anon','public.billing_read_shopify_markers(text[])','execute');
  assert not has_function_privilege('authenticated','public.billing_complete_shopify_marker(text)','execute');
  assert not has_table_privilege('authenticated','public.billing_shopify_intake_markers','select');
  assert not has_table_privilege('service_role','public.billing_shopify_intake_markers','delete');
  assert public.billing_read_shopify_markers(array['42'])->'completed'='{}'::jsonb;
  assert public.billing_complete_shopify_marker('42:created')->>'completed'='42:created';
  perform public.billing_complete_shopify_marker('42:created');
  assert (select count(*)=1 from public.billing_shopify_intake_markers);
  assert not (public.billing_read_shopify_markers(array['42'])->'completed' ? '42:paid');
  perform public.billing_complete_shopify_marker('42:paid');
  assert public.billing_read_shopify_markers(array['42'])->'completed' ?& array['42:paid','42:created'];
  assert public.billing_read_shopify_markers(array['43'])->'completed'='{}'::jsonb;
  begin
    perform public.billing_complete_shopify_marker('44:paid');
    assert false;
  exception when raise_exception then assert sqlerrm='missing_confirmed_shopify_intake'; end;
  begin
    perform public.billing_complete_shopify_marker(null);
    assert false;
  exception when raise_exception then assert sqlerrm='missing_confirmed_shopify_intake'; end;
end $$;
