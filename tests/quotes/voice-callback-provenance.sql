-- Isolated database only, after queue migrations and callback provenance.
begin;
insert into master_customers(id) values('11111111-1111-4111-8111-111111111111');
insert into master_requests(id,customer_id,created_at) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',now());
do $$
declare r uuid:='22222222-2222-4222-8222-222222222222'; c uuid:='11111111-1111-4111-8111-111111111111'; a uuid:='33333333-3333-4333-8333-333333333333'; b uuid:='44444444-4444-4444-8444-444444444444'; d uuid:='55555555-5555-4555-8555-555555555555'; s voice_hot_lead_state;
begin
 s:=save_voice_hot_lead_followup(r,c,'not_reached',now(),current_date+1,null,0,2::smallint,a,now(),'scheduled');
 assert (select kind='retry' and missed_stage=2 from voice_callback_provenance where request_id=r);
 assert (select count(*)=2 from voice_hot_lead_actions);
 s:=save_voice_agreed_callback(r,c,now(),current_date+2,null,s.revision,3::smallint,b,now(),'email','Customer agreed tomorrow by email.');
 assert (select kind='agreed' and channel='email' from voice_callback_provenance where request_id=r);
 s:=save_voice_agreed_callback(r,c,now(),current_date+2,null,s.revision-1,3::smallint,b,now(),'email','Customer agreed tomorrow by email.');
 assert (select count(*)=3 from voice_hot_lead_actions);
 begin
  perform save_voice_agreed_callback(r,c,now(),current_date+2,null,s.revision,3::smallint,b,now(),'phone','Different claim');
  raise exception 'conflicting replay accepted';
 exception when raise_exception then assert sqlerrm='hot_lead_action_conflict';end;
 begin
  perform save_voice_agreed_callback(r,c,now(),current_date+2,null,s.revision,3::smallint,d,now(),'email','');
  raise exception 'empty evidence accepted';
 exception when raise_exception then assert sqlerrm='invalid_callback_evidence';end;
 perform undo_voice_hot_lead(b,true,s.revision);
 assert (select kind='retry' from voice_callback_provenance where request_id=r);
 select * into s from voice_hot_lead_state where request_id=r;
 s:=save_voice_hot_lead_v2(r,c,'scheduled',now(),current_date+3,null,s.revision,3::smallint,d,now());
 assert (select kind='unknown' from voice_callback_provenance where request_id=r);
 assert not has_table_privilege('authenticated','voice_callback_provenance','select');
 assert not has_function_privilege('anon','save_voice_agreed_callback(uuid,uuid,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz,text,text)','execute');
 assert (select count(*)=0 from sales_call_results);
end $$;
rollback;