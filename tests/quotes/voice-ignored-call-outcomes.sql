\set ON_ERROR_STOP on
begin;
insert into master_customers(id) values('11111111-1111-4111-8111-111111111111');
insert into master_requests(id,customer_id,request_id) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','external-request');
insert into ops_offer_events values('external-request','offer','offer_sent',now()-interval '1 hour');
do $$
declare r uuid='22222222-2222-4222-8222-222222222222';c uuid='11111111-1111-4111-8111-111111111111';s voice_hot_lead_state;a uuid;k text;outcome text;snap jsonb;
begin
 foreach k in array array['ignored','no_followup'] loop
  foreach outcome in array array['reached','not_reached'] loop
   delete from voice_hot_lead_actions;delete from voice_hot_lead_state;
   s:=save_voice_hot_lead_v2(r,c,k,now(),null,null,0,2::smallint,gen_random_uuid(),now());
   snap:=to_jsonb(s)-'revision';a:=gen_random_uuid();
   if outcome='reached' then
    s:=save_voice_hot_lead_v2(r,c,outcome,now(),null,null,s.revision,2::smallint,a,now());
    assert s.status='reached' and s.outcomes->>'2'='reached';
    perform save_voice_hot_lead_v2(r,c,outcome,now(),null,null,1,2::smallint,a,now());
   else
    s:=save_voice_hot_lead_followup(r,c,outcome,now(),current_date+1,null,s.revision,2::smallint,a,now(),'scheduled');
    assert s.status='scheduled' and s.outcomes->>'2'='not_reached';
    perform save_voice_hot_lead_followup(r,c,outcome,now(),current_date+1,null,1,2::smallint,a,now(),'scheduled');
   end if;
   assert (select revision from voice_hot_lead_state where request_id=r)=s.revision,'retry duplicated';
   begin
    perform save_voice_hot_lead_v2(r,c,'reached',now(),null,null,0,2::smallint,gen_random_uuid(),now());
    raise exception 'stale write accepted';
   exception when raise_exception then if sqlerrm<>'hot_lead_revision_conflict' then raise;end if;end;
   perform undo_voice_hot_lead(a,true,s.revision);
   select * into s from voice_hot_lead_state where request_id=r;
   assert to_jsonb(s)-'revision'=snap,'undo did not restore ignored state';
  end loop;
 end loop;
 assert (select count(*) from sales_call_results)=0;
end $$;
rollback;
