\set ON_ERROR_STOP on
begin;
insert into master_customers(id) values('11111111-1111-4111-8111-111111111111');
insert into master_requests(id,customer_id,request_id) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','external-request');
insert into ops_offer_events values('external-request','old-offer','offer_sent',now()-interval '3 days'),('external-request','new-offer','offer_sent',now()-interval '1 hour'+interval '1 second');
do $$
declare r uuid='22222222-2222-4222-8222-222222222222';c uuid='11111111-1111-4111-8111-111111111111';a uuid;s voice_hot_lead_state;k text;snap jsonb;
begin
 s:=save_voice_hot_lead_v2(r,c,'reached',now()-interval '3 days',null,null,0,3::smallint,gen_random_uuid(),now()-interval '2 days');
 update voice_hot_lead_state set handled_at=now()-interval '2 days',outcomes='{"1":"reached","2":"not_reached","3":"reached"}' where request_id=r;
 select to_jsonb(v)-'revision' into snap from voice_hot_lead_state v where request_id=r;
 foreach k in array array['reached','not_reached','ignored','scheduled'] loop
  a:=gen_random_uuid();
  s:=save_voice_hot_lead_v2(r,c,k,now()-interval '1 hour',case when k='scheduled' then current_date+1 else null end,null,s.revision,2::smallint,a,now());
  assert not s.outcomes ? '3','old reminder result leaked into fresh call';
  assert s.outcomes->>'1'='reached','inquiry history lost';
  assert s.outcomes->>'2' is not distinct from case when k in ('reached','not_reached') then k else null end;
  perform save_voice_hot_lead_v2(r,c,k,now()-interval '1 hour',case when k='scheduled' then current_date+1 else null end,null,s.revision-1,2::smallint,a,now());
  assert (select revision from voice_hot_lead_state where request_id=r)=s.revision;
  perform undo_voice_hot_lead(a,true,s.revision);
  select * into s from voice_hot_lead_state where request_id=r;
  assert to_jsonb(s)-'revision'=snap,'undo lost previous completed call';
 end loop;
 a:=gen_random_uuid();
 s:=save_voice_hot_lead_followup(r,c,'not_reached',now()-interval '1 hour',current_date+1,null,s.revision,2::smallint,a,now(),'scheduled');
 assert not s.outcomes ? '3' and s.outcomes->>'2'='not_reached';
 perform undo_voice_hot_lead(a,true,s.revision);
 select * into s from voice_hot_lead_state where request_id=r;
 assert to_jsonb(s)-'revision'=snap,'combined action undo lost prior round';
 -- A stale page/action without the newer source cannot erase earlier outcomes.
 s:=save_voice_hot_lead_v2(r,c,'reached',now()-interval '3 days',null,null,s.revision,2::smallint,gen_random_uuid(),now());
 assert s.outcomes->>'3'='reached';
end $$;
rollback;
