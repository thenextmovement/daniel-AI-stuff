\set ON_ERROR_STOP on
begin;
insert into master_customers(id) values('11111111-1111-4111-8111-111111111111');
insert into master_requests(id,customer_id,request_id) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','external-request');
insert into ops_offer_events values('external-request','offer','offer_sent',now()-interval '1 hour');
do $$
declare r uuid='22222222-2222-4222-8222-222222222222';c uuid='11111111-1111-4111-8111-111111111111';a uuid; s voice_hot_lead_state;k text; snap jsonb;
begin
 s:=save_voice_hot_lead_v2(r,c,'ignored',now()-interval '3 hours',null,null,0,1::smallint,gen_random_uuid(),now()-interval '3 hours');
 update voice_hot_lead_state set handled_at=now()-interval '2 hours' where request_id=r;
 select to_jsonb(v)-'revision' into snap from voice_hot_lead_state v where request_id=r;
 foreach k in array array['reached','not_reached','ignored','scheduled'] loop
  a:=gen_random_uuid();
  s:=save_voice_hot_lead_v2(r,c,k,now()-interval '1 hour',case when k='scheduled' then current_date+1 else null end,null,s.revision,2::smallint,a,now());
  assert s.status=k and s.stage=2;
  perform save_voice_hot_lead_v2(r,c,k,now()-interval '1 hour',case when k='scheduled' then current_date+1 else null end,null,s.revision-1,2::smallint,a,now());
  assert (select revision from voice_hot_lead_state where request_id=r)=s.revision,'retry duplicated';
  perform undo_voice_hot_lead(a,true,s.revision);
  select * into s from voice_hot_lead_state where request_id=r;
  assert to_jsonb(s)-'revision'=snap,'undo lost ignored inquiry';
 end loop;
 a:=gen_random_uuid();
 s:=save_voice_hot_lead_followup(r,c,'not_reached',now(),current_date+1,null,s.revision,2::smallint,a,now(),'scheduled');
 perform undo_voice_hot_lead(a,true,s.revision);
 select * into s from voice_hot_lead_state where request_id=r;
 assert to_jsonb(s)-'revision'=snap,'followup undo lost snapshot';
 foreach k in array array['no_followup','offer_ignored','late_ignore','missing_send','early_send'] loop
  update voice_hot_lead_state set status=case when k='no_followup' then k else 'ignored' end,stage=case when k='offer_ignored' then 2 else 1 end,handled_at=case when k='late_ignore' then now() else now()-interval '2 hours' end where request_id=r;
  if k='missing_send' then delete from ops_offer_events;end if;
  if k='early_send' then insert into ops_offer_events values('external-request','offer','offer_sent',now()-interval '3 hours');end if;
  begin
   perform save_voice_hot_lead_v2(r,c,'scheduled',now(),current_date+1,null,s.revision,2::smallint,gen_random_uuid(),now());
   raise exception 'protected state accepted: %',k;
  exception when raise_exception then if sqlerrm<>'hot_lead_requires_reactivation' then raise;end if;end;
 end loop;
 assert not has_function_privilege('anon','save_voice_hot_lead_v2(uuid,uuid,text,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz)','execute');
 assert (select count(*) from sales_call_results)=0;
end $$;
rollback;
