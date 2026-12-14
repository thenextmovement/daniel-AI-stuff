create or replace view public.voice_commission_attribution with(security_invoker=true) as
 select o.offer_id,o.request_id,o.customer_id,o.signed_at,o.sign_net_cents,o.extras_net_cents,o.review_reason,o.excluded,
 c.id qualifying_call_id,c.staff_id,c.answered_at,c.ended_at,c.talk_seconds,c.stage as call_stage,c.status_snapshot,
 -- Rahim approved #NEONT4921 for the first commission month. Retain the November signature.
 case when m.source_snapshot->>'shopify_order'='#NEONT4921'
       and m.source_snapshot->>'commission_exception_offer_id'=o.offer_id
       and m.source_snapshot->>'commission_exception_month'='2026-11'
       and m.request_id=o.request_id
       and o.source_snapshot#>>'{offer,offerNumber}'='A/N 16152'
       and o.signed_at='2026-11-10T11:20:54.707Z'::timestamptz
      then '2026-12'
      else to_char(o.signed_at at time zone 'Europe/Berlin','YYYY-MM') end as commission_month,
 m.id manual_confirmation_id,
 case when c.id is not null then 'provider_confirmed' when m.id is not null then 'manually_confirmed' when s.id is not null then 'store_visit' end as confirmation_source,
 coalesce(c.staff_id,m.staff_id,s.staff_id) attributed_staff_id,
 s.id store_visit_id
 from public.voice_commission_offers o
 left join lateral (
 select v.* from public.voice_pilot_calls v
 where v.customer_id=o.customer_id and v.staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202'
 and v.direction='outbound' and v.state='ended' and v.duration_confirmed
 and v.talk_seconds>=10 and v.ended_at-v.answered_at>=interval '10 seconds'
 and v.created_at>='2026-12-01 00:00:00 Europe/Berlin'::timestamptz
 and v.answered_at>=v.created_at and v.ended_at<=o.signed_at
 and v.ended_at>=o.signed_at-interval '30 days'
 order by v.ended_at desc,v.id limit 1
 ) c on true
 left join lateral (
 select v.* from public.voice_manual_call_confirmations v
 where c.id is null and v.customer_id=o.customer_id and v.revoked_at is null
 and (
   (v.called_at<=o.signed_at and v.called_at>=o.signed_at-interval '30 days')
   or (
    v.confirmed_by='c618927b-6b4e-425d-917a-be72e7b905bf'::uuid
    and v.request_id=o.request_id
    and v.source_snapshot->>'commission_exception_offer_id'=o.offer_id
    and v.source_snapshot->>'commission_exception_month'=to_char(o.signed_at at time zone 'Europe/Berlin','YYYY-MM')
   )
 )
 order by v.called_at desc,v.id limit 1
 ) m on true
 left join lateral (
 select v.* from public.voice_store_visits v
 where c.id is null and m.id is null and v.customer_id=o.customer_id and v.revoked_at is null
 and v.visited_at<=o.signed_at
 order by v.visited_at desc,v.id limit 1
 ) s on true;
