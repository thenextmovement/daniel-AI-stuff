begin;
insert into voice_staff(id,display_name) values ('11111111-1111-4111-8111-111111111111','Testperson');
insert into voice_staff_devices(id) values ('22222222-2222-4222-8222-222222222222');
insert into master_customers(id,name) values ('33333333-3333-4333-8333-333333333333','Testkunde');
do $$
declare cid uuid; callid uuid; lease uuid; claimed jsonb; sid uuid;
begin
 foreach cid in array array[null::uuid,'33333333-3333-4333-8333-333333333333'::uuid] loop
  callid:=gen_random_uuid();lease:=gen_random_uuid();
  insert into voice_pilot_calls(id,staff_id,device_id,customer_id,request_id,phone,direction,stage,state,answered_at,ended_at,status_snapshot,tracking_snapshot)
  values(callid,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',cid,null,'+49301234567','outbound','free','ended',now()-interval '1 minute',now(),'{"staffName":"Testperson"}','{"recordingStatus":"ready","recordingChannels":{"operator":{"status":"ready"},"customer":{"status":"ready"}}}');
  claimed:=claim_pilot_transcription(callid,lease);sid:=(claimed->>'sessionId')::uuid;
  if claimed->>'operatorName'<>'Testperson' or claimed->>'customerName'<>(case when cid is null then 'Kunde' else 'Testkunde' end) then raise exception 'incorrect names';end if;
  perform finish_pilot_transcription(callid,lease,'[{"speaker":"operator","text":"Guten Tag","startMs":0,"endMs":1000}]','Testzusammenfassung',true);
  if not exists(select 1 from voice_call_sessions where id=sid and bound_request_id is null and capture_status='complete') then raise exception 'free transcript missing';end if;
  if cid is null and exists(select 1 from voice_customer_events where session_id=sid) then raise exception 'unexpected customer assignment';end if;
  if cid is not null and (select count(*) from voice_customer_events where session_id=sid and customer_id=cid)<>1 then raise exception 'customer history missing or duplicated';end if;
  perform finish_pilot_transcription(callid,lease,'[{"speaker":"operator","text":"Duplicate","startMs":0,"endMs":1000}]','Duplicate',true);
  if (select count(*) from voice_transcript_segments where session_id=sid)<>1 then raise exception 'duplicate transcript';end if;
 end loop;
 begin
  insert into voice_pilot_calls(id,staff_id,device_id,phone,direction,stage) values(gen_random_uuid(),'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','+49301234567','outbound','offer');
  raise exception 'unbound normal call accepted';
 exception when check_violation then null;end;
end $$;
rollback;
