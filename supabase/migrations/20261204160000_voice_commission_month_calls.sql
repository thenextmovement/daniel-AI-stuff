create or replace function public.voice_commission_coverage(p_month text) returns jsonb
language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare month_start timestamptz; month_end timestamptz; result jsonb;
begin
 if p_month !~ '^20[0-9]{2}-(0[1-9]|1[0-2])$' or p_month<'2026-12' then raise exception 'invalid_month';end if;
 month_start:=(p_month||'-01')::timestamp at time zone 'Europe/Berlin';
 month_end:=((p_month||'-01')::date+interval '1 month') at time zone 'Europe/Berlin';
 with test_requests as (
  -- Explicit internal/test titles and the existing commission test customer only.
  -- Do not match arbitrary customer text such as Testlabor or product test notes.
  select distinct request_id from master_requests
  where customer_id='de295af8-bbb0-4c68-b9be-0c7517b48866'::uuid
   or title ~* '^(test([[:space:]]|$)|interne[rns]?[[:space:]].*test|smoke[[:space:]]test)'
 ), month_requests as (
  select distinct request_id from master_requests
  where created_at>=month_start and created_at<month_end and nullif(request_id,'') is not null
  and not exists (select 1 from test_requests t where t.request_id=master_requests.request_id)
 ), calls as (
  select request_id,customer_id,false manual from voice_pilot_calls
  where staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202' and direction='outbound'
  and created_at>=month_start and created_at<month_end and revision>0
  and (answered_at is not null or nullif(tracking_snapshot->>'agentChannel','') is not null)
  union all
  select request_id,customer_id,true from voice_manual_call_confirmations
  where called_at>=month_start and called_at<month_end and revoked_at is null
 ), distinct_calls as (select request_id,bool_or(manual) manual from calls
  where nullif(request_id,'') is not null
   and customer_id is distinct from 'de295af8-bbb0-4c68-b9be-0c7517b48866'::uuid
   and not exists (select 1 from test_requests t where t.request_id=calls.request_id)
  group by request_id)
 select jsonb_build_object(
  'totalRequests',(select count(*) from month_requests),
  'calledRequests',(select count(*) from month_requests r join distinct_calls c using(request_id)),
  'allCalledRequests',(select count(*) from distinct_calls),
  'manuallyConfirmedRequests',(select count(*) from distinct_calls where manual)
 ) into result;
 return result;
end $$;
revoke all on function public.voice_commission_coverage(text) from public,anon,authenticated;
grant execute on function public.voice_commission_coverage(text) to service_role;
