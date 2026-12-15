-- Isolated hot-lead fixture with intake_source, event_type and blacklist metadata.
begin;
do $$
declare c uuid:=gen_random_uuid(); r uuid:=gen_random_uuid();
begin
 insert into voice_customer_directory(id,email) values(c,'hello@example.test');
 insert into master_requests(id,customer_id,request_id,created_at,status,deal_status,intake_source)
 values(r,c,'inbound','2026-12-15 12:00Z','new','open','outlook_email');
 insert into followup_blacklist(domain,added_by,reason,created_at)
 values('example.test','codex_neontrip_problem_backfill_20260902_v1','Trello problem-sign exclusion: resolved','2026-09-02');
 assert (select not blocked and not contact_blocked from voice_hot_lead_candidates where id=r);
 update master_requests set intake_source='current_lp' where id=r;
 assert (select blocked and contact_blocked from voice_hot_lead_candidates where id=r);
 update master_requests set intake_source='outlook_email' where id=r;
 insert into followup_blacklist(email,reason) values('hello@example.test','opt-out');
 assert (select blocked and contact_blocked from voice_hot_lead_candidates where id=r);
 delete from followup_blacklist where reason='opt-out';
 insert into customer_case_state values('inbound','do_not_contact');
 assert (select blocked and contact_blocked from voice_hot_lead_candidates where id=r);
 delete from customer_case_state where request_id='inbound';
 insert into master_orders values(r,null);
 assert (select blocked and not contact_blocked from voice_hot_lead_candidates where id=r);
 insert into ops_offer_events(request_id,event_type) values('inbound','offer_sent');
 assert (select contact_blocked from voice_hot_lead_candidates where id=r);
end $$;
rollback;
