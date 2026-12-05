-- Read-only extraction. Selection adjudicated from message previews before inspecting outcomes.
-- No customer text or addresses exported. See docs/voice-commitments-model.md.
with raw as (with messages as (select id,from_email,coalesce(received_at,sent_at) signal_at, substring(subject from 'A/N\s*([0-9]+)') number from customer_email_messages where md5(id::text) in ('b3d37987de5e70ce816c7eae4ec85e2c','47226c2b653c699e0c8fb61b1bafe7d9','3957829522bd7cd7f2004147e52877ff','63616efead8672df2b426cd14d59cb73','be5894edd1abb215aabc2a4025bebcae','ffade655e45e8e0ec11e48431d204ed5','97a47935ea1c62141b3881e4d0fdb098','c693b4775ba69a1d90ba17ed52c78172','c26efe7890e43f0e3f14cf93b06a9bdb','8a21a3c326e2fcaabc34851c15645375','4d85fd24de46a1ad95e776a4398010f6','97576746714f50b968df1a0e6dc8877c','26a735917831c21176800d409d5e1853','9203ac1f3e10e109699378bc5a835fae','f1419b5ad925a22e05632e289816ed2a','5a615db319567864bf2a624b45b8e9f2','eb49dc1df184a6cf749292b396d7e3ae','cc1d9fcc56566f301b99f8a74a63d39f','744eb55dc953f1b4c8ba7618e7bb17b8','0ea89f186d5b2d6f0214b729c7a619ec','a38ec3ace2c4a241082528203927cd6e','1dad40c81426f0c9aaf474e7de7f72fe','1daa0f6e2c9f73d831f05de47a9ef7f4','256b149aa96ea6732391ab6818b9a6e6','997193e8b7bb3a16268f5d413217fa94','ffaa4442d8ce60c80826fc61af5f06c5','3d63fa7ff65fb39f76f067b70774df98','2660342967322b0571d7f0658ed789dc','7049ce4db1810a111948a868ac31047c','415e5a6610e111f32f85304f8e10610f','eb9c2249da8f376d83d8ccfd15e25ce6','f7c350a398ce199d29497b0457da6a6a','631487ef737d6a631f9c1f1d35daddca','92e75261e4f73342340e5a4c02e4b876','59c5b46acbb7c5d79d04f66ac5a1fdc6')), matches as (
 select m.id message_id,m.signal_at,e.request_id,min(e.event_at) sent_at
 from messages m join ops_offer_events e on e.offer_number='A/N '||m.number and e.event_type='offer_sent' and lower(e.recipient_email)=lower(m.from_email)
 group by m.id,m.signal_at,e.request_id
), unique_match as (select *,count(*) over(partition by message_id) matches from matches), signals as (
 select request_id,min(signal_at) signal_at,(select min(se.event_at) from ops_offer_events se where se.request_id=unique_match.request_id and se.event_type='offer_sent') sent_at from unique_match where matches=1 group by request_id
)
select md5(s.request_id) key,s.sent_at,s.signal_at,min(e.event_at) filter(where e.event_type='offer_accepted') accepted_at,
r.status,r.deal_status,r.created_at inquiry_at,r.segment,r.segment_status,
r.estimated_value,
(select min(o.created_at) from customer_linked_shopify_orders o where o.customer_id=r.customer_id and not o.is_test and o.cancelled_at is null and o.current_total_price>0 and o.created_at>s.signal_at) possible_order_at,
(select min(v.first_viewed_at) from offer_tracking_rollups v join ops_offer_events ve on ve.offer_id=v.offer_id where ve.request_id=s.request_id) first_viewed_at,
exists(select 1 from customer_linked_shopify_orders o where o.customer_id=r.customer_id and not o.is_test and o.cancelled_at is null and o.current_total_price>0 and o.created_at<r.created_at) repeat_buyer,
exists(select 1 from master_requests p where p.customer_id=r.customer_id and p.id<>r.id and p.created_at<r.created_at and p.status not in ('internal_test','legacy_ghost','duplicate_closed')) repeat_request,
case when split_part(lower((select c.email from master_customers c where c.id=r.customer_id)),'@',2) not in ('gmail.com','gmx.de','web.de','hotmail.com','outlook.com','icloud.com','t-online.de') then 'B2B' end buyer,
md5(r.customer_id::text) customer_key
from signals s left join ops_offer_events e on e.request_id=s.request_id join master_requests r on r.request_id=s.request_id
group by s.request_id,s.sent_at,s.signal_at,r.id order by s.signal_at)
select key,
extract(epoch from (date_trunc('milliseconds',signal_at)-date_trunc('milliseconds',sent_at)))/86400::float elapsed,
extract(epoch from (date_trunc('milliseconds',sent_at)-date_trunc('milliseconds',inquiry_at)))/86400::float lag,
extract(epoch from (date_trunc('milliseconds',first_viewed_at)-date_trunc('milliseconds',sent_at)))/86400::float viewed,
least(30,extract(epoch from ('2026-12-05T00:00:00Z'::timestamptz-date_trunc('milliseconds',signal_at)))/86400::float) observed,
extract(epoch from (date_trunc('milliseconds',accepted_at)-date_trunc('milliseconds',signal_at)))/86400::float win,
case when segment_status='accepted' then segment end segment,buyer,
repeat_buyer "repeatBuyer",repeat_request "repeatRequest"
from raw where sent_at<=signal_at and (accepted_at is null or accepted_at>signal_at)
order by signal_at;
