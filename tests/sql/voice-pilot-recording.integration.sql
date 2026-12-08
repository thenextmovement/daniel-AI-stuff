\set ON_ERROR_STOP on
begin;
do $$
declare cid uuid:=gen_random_uuid();did uuid:=gen_random_uuid();uid uuid:=gen_random_uuid();lease uuid:=gen_random_uuid();sid uuid;r jsonb;
seg jsonb:='[{"speaker":"speaker_1","text":"Guten Tag","startMs":0,"endMs":500},{"speaker":"speaker_2","text":"Hallo","startMs":600,"endMs":1000}]';
begin
 assert not has_function_privilege('authenticated','claim_pilot_transcription(uuid,uuid)','execute');
 assert has_function_privilege('service_role','finish_pilot_transcription(uuid,uuid,jsonb,text,boolean)','execute');
 insert into voice_staff(id) values('c618927b-6b4e-425d-917a-be72e7b905bf');
 insert into voice_staff_devices(id) values(did);insert into master_customers(id,first_name,last_name) values(uid,'Fixture','Customer');
 insert into voice_pilot_calls(id,staff_id,device_id,customer_id,request_id,phone,direction,stage,state,answered_at,ended_at,status_snapshot,tracking_snapshot)
 values(cid,'c618927b-6b4e-425d-917a-be72e7b905bf',did,uid,'fixture-browser-recording','+4915904209999','outbound','offer','ended',now()-interval '1 minute',now(),'{"staffName":"Fixture Operator","offerId":"fixture-offer"}','{"recordingStatus":"ready"}');
 r:=claim_pilot_transcription(cid,lease);sid:=(r->>'sessionId')::uuid;
 assert (select operator_name='Fixture Operator' and bound_request_id='fixture-browser-recording' and bound_offer_id='fixture-offer' and capture_status='capturing' from voice_call_sessions where id=sid);
 assert claim_pilot_transcription(cid,gen_random_uuid())->>'busy'='true';
 begin
  perform finish_pilot_transcription(cid,gen_random_uuid(),seg,'Wrong lease',true);raise exception 'wrong lease accepted';
 exception when raise_exception then assert sqlerrm='invalid_lease';end;
 begin
  perform finish_pilot_transcription(cid,lease,null,'Empty',true);raise exception 'null accepted';
 exception when raise_exception then assert sqlerrm='invalid_segments';end;
 begin
  perform finish_pilot_transcription(cid,lease,'[{}]','Invalid',true);raise exception 'invalid accepted';
 exception when raise_exception then assert sqlerrm='invalid_segment';end;
 perform retry_pilot_transcription(cid,lease);
 assert (select context_snapshot->>'recording_status'='retrying' from voice_call_sessions where id=sid);
 update voice_pilot_calls set transcription_lease_until=now()-interval '1 second' where id=cid;
 lease:=gen_random_uuid();r:=claim_pilot_transcription(cid,lease);assert (r->>'sessionId')::uuid=sid;
 begin
  perform finish_pilot_transcription(cid,lease,'[{"speaker":"operator","text":"Hallo","startMs":0,"endMs":100}]','No channel evidence',true);
  raise exception 'unverified role accepted';
 exception when raise_exception then assert sqlerrm='unverified_speaker_roles';end;
 update voice_pilot_calls set tracking_snapshot=tracking_snapshot||'{"recordingChannels":{"operator":{"status":"ready"},"customer":{"status":"ready"}}}'::jsonb where id=cid;
 seg:='[{"speaker":"customer","text":"Guten Tag","startMs":0,"endMs":500},{"speaker":"operator","text":"Hallo","startMs":600,"endMs":1000}]';
 assert (select context_snapshot->>'customer_name'='Fixture Customer' from voice_call_sessions where id=sid);
 assert finish_pilot_transcription(cid,lease,seg,'Begrüßung',true);
 assert finish_pilot_transcription(cid,lease,seg,'Duplicate',true);
 assert (select count(*)=2 from voice_transcript_segments where session_id=sid);
 assert (select capture_status='complete' and summary='Begrüßung' from voice_call_sessions where id=sid);
 assert claim_pilot_transcription(cid,gen_random_uuid())->>'done'='true';
end $$;
rollback;
