with source as (
 select r.id,r.customer_id,r.created_at inquiry_at,a.sent_at,a.accepted_at,a.viewed_at,a.total_value amount,a.currency,
 least(a.archived_at,'2026-12-05T00:00:00Z'::timestamptz) cutoff,'archive' origin
 from offer_history_archive a join master_requests r on r.request_id=a.request_id
 where a.sent_at is not null
 union all
 select r.id,r.customer_id,r.created_at,min(e.event_at),min(t.accepted_at),min(t.first_viewed_at),null,'EUR',
 '2026-12-05T00:00:00Z'::timestamptz,'tracking'
 from ops_offer_events e join master_requests r on r.request_id=e.request_id
 left join offer_tracking_rollups t on t.offer_id=e.offer_id
 where e.event_type='offer_sent' and e.event_at<'2026-12-05T00:00:00Z'
 and not exists(select 1 from offer_history_archive a where a.request_id=r.request_id and a.sent_at is not null)
 group by r.id,r.customer_id,r.created_at
), collapsed as (
 select id,customer_id,min(inquiry_at) inquiry_at,min(sent_at) sent_at,min(accepted_at) accepted_at,min(viewed_at) viewed_at,
 (array_agg(amount order by sent_at))[1] amount,(array_agg(currency order by sent_at))[1] currency,min(cutoff) cutoff,min(origin) origin
 from source group by id,customer_id
), clean as (
 select s.*,r.segment,r.segment_status,r.deal_status,c.email,
 exists(select 1 from customer_linked_shopify_orders o where o.customer_id=s.customer_id and not o.is_test and o.cancelled_at is null and o.current_total_price>0 and o.created_at<s.inquiry_at) repeat_buyer,
 exists(select 1 from master_requests p where p.customer_id=s.customer_id and p.id<>s.id and p.created_at<s.inquiry_at and p.status not in ('internal_test','legacy_ghost','duplicate_closed')) repeat_request
 from collapsed s join master_requests r on r.id=s.id left join master_customers c on c.id=s.customer_id
 where r.status not in ('internal_test','legacy_ghost','duplicate_closed') and s.currency='EUR' and s.sent_at<s.cutoff
 and (s.accepted_at is null or s.accepted_at>=s.sent_at)
 and not (s.accepted_at is null and (r.status='won' or r.deal_status='won'))
 and coalesce(c.email,'') !~* '@(neontrip.de|neon-trip.de|example.com|test.de)$'
 and coalesce(r.title,'') !~* '(^|[^a-z])(test|dummy|intern)([^a-z]|$)'
)
select md5(coalesce(customer_id::text,id::text)) split_key,origin,to_char(sent_at,'YYYY-MM-DD') sent_day,
 round(extract(epoch from (cutoff-sent_at))/86400,4)::float observed,
 case when accepted_at<=cutoff then round(extract(epoch from (accepted_at-sent_at))/86400,4)::float end win,
 case when viewed_at<=cutoff and viewed_at>=sent_at then round(extract(epoch from (viewed_at-sent_at))/86400,4)::float end viewed,
 case when amount>0 then amount::float end amount,
 case when inquiry_at<=sent_at then round(extract(epoch from (sent_at-inquiry_at))/86400,4)::float end lag,
 case when segment_status='accepted' then segment end segment,
 case when segment_status='accepted' and segment='NT-8' then 'Privat'
 when email is not null and split_part(lower(email),'@',2) not in ('gmail.com','googlemail.com','gmx.de','gmx.net','gmx.at','gmx.ch','web.de','yahoo.com','yahoo.de','yahoo.fr','yahoo.co.uk','hotmail.com','hotmail.de','outlook.com','outlook.de','live.com','live.de','icloud.com','me.com','mac.com','aol.com','aol.de','t-online.de','freenet.de','mail.de','email.de','posteo.de','mailbox.org','proton.me','protonmail.com','bluewin.ch','sunrise.ch','arcor.de','vodafone.de','online.de','onet.pl','wp.pl','o2online.de','unitybox.de') then 'B2B' end buyer,
 repeat_buyer,repeat_request from clean order by sent_at,id;
