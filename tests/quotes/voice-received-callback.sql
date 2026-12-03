\set ON_ERROR_STOP on
begin;
insert into master_customers(id) values('11111111-1111-4111-8111-111111111111');
insert into master_requests(id,customer_id) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111');
do $$
declare r uuid='22222222-2222-4222-8222-222222222222';c uuid='11111111-1111-4111-8111-111111111111';a uuid; b uuid; s voice_hot_lead_state; snapshot jsonb;
begin
 a:=gen_random_uuid(); b:=gen_random_uuid();
 s:=save_voice_hot_lead_followup(r,c,'not_reached',now(),current_date+1,null,0,2::smallint,a,now(),'scheduled');
 snapshot:=to_jsonb(s)-'revision';
 s:=receive_voice_hot_lead_callback(r,c,2,3::smallint,b,now());
 assert s.status='reached' and s.due_date is null and s.outcomes->>'3'='reached','missed retry not resolved';
 assert (select action from voice_hot_lead_actions where id=a)='not_reached','missed event overwritten';
 assert (select callback_for_action_id from voice_hot_lead_actions where id=b)=a;
 s:=receive_voice_hot_lead_callback(r,c,2,3::smallint,b,now());
 assert s.revision=3,'retry duplicated callback';
 perform undo_voice_hot_lead(b,true,3);
 select * into s from voice_hot_lead_state where request_id=r;
 assert to_jsonb(s)-'revision'=snapshot,'undo did not restore missed retry';
 -- A separate followup added later remains.
 s:=save_voice_hot_lead_v2(r,c,'scheduled',now(),current_date+7,null,s.revision,3::smallint,gen_random_uuid(),now());
 b:=gen_random_uuid();
 s:=receive_voice_hot_lead_callback(r,c,s.revision,3::smallint,b,now());
 assert s.status='scheduled' and s.due_date=current_date+7 and s.outcomes->>'3'='reached','independent followup lost';
 begin
  perform receive_voice_hot_lead_callback(r,c,s.revision,3::smallint,gen_random_uuid(),now());
  raise exception 'duplicate outcome accepted';
 exception when raise_exception then if sqlerrm<>'hot_lead_callback_unavailable' then raise;end if;end;
 -- Ignoring the retry in missed dialog also permits callback.
 a:=gen_random_uuid();
 s:=save_voice_hot_lead_followup(r,c,'not_reached',now(),null,null,s.revision,3::smallint,a,now(),'ignored');
 begin
  perform receive_voice_hot_lead_callback(r,c,s.revision-1,3::smallint,gen_random_uuid(),now());
  raise exception 'stale revision accepted';
 exception when raise_exception then if sqlerrm<>'hot_lead_revision_conflict' then raise;end if;end;
 begin
  perform receive_voice_hot_lead_callback(r,gen_random_uuid(),s.revision,3::smallint,gen_random_uuid(),now());
  raise exception 'wrong customer accepted';
 exception when raise_exception then if sqlerrm<>'hot_lead_customer_mismatch' then raise;end if;end;
 s:=receive_voice_hot_lead_callback(r,c,s.revision,3::smallint,gen_random_uuid(),now());
 assert s.status='reached' and s.due_date is null;
 assert not has_function_privilege('anon','receive_voice_hot_lead_callback(uuid,uuid,integer,smallint,uuid,timestamptz)','execute');
 assert not has_function_privilege('authenticated','receive_voice_hot_lead_callback(uuid,uuid,integer,smallint,uuid,timestamptz)','execute');
 assert (select count(*) from sales_call_results)=0;
end $$;
rollback;
