-- Run after the hot-leads fixture, stage migration and missed-followup migration in an isolated database.
truncate voice_hot_lead_actions,voice_hot_lead_state;
do $$
declare s voice_hot_lead_state; r uuid:='22222222-2222-4222-8222-222222222222'; c uuid:='11111111-1111-4111-8111-111111111111'; a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); t timestamptz:=now();
begin
 s:=save_voice_hot_lead_followup(r,c,'not_reached',t,current_date+1,null,0,2::smallint,a,t,'scheduled');
 assert s.status='scheduled' and s.stage=3 and s.outcomes->>'2'='not_reached' and s.revision=2;
 s:=save_voice_hot_lead_followup(r,c,'not_reached',t,current_date+1,null,0,2::smallint,a,t,'scheduled');
 assert s.revision=2 and (select count(*) from voice_hot_lead_actions)=2;
 begin
  perform save_voice_hot_lead_followup(r,c,'not_reached',t,current_date+2,null,0,2::smallint,a,t,'scheduled');
  raise exception 'changed choice accepted';
 exception when raise_exception then if sqlerrm<>'hot_lead_action_conflict' then raise; end if; end;
 begin
  perform save_voice_hot_lead_followup(r,c,'not_reached',t,current_date+1,null,0,3::smallint,b,t,'scheduled');
  raise exception 'stale revision accepted';
 exception when raise_exception then if sqlerrm<>'hot_lead_revision_conflict' then raise; end if; end;
 -- The first write is valid, the follow-up date invalid: both must roll back.
 begin
  perform save_voice_hot_lead_followup(r,c,'not_reached',t,current_date-1,null,2,3::smallint,b,t,'scheduled');
  raise exception 'past date accepted';
 exception when raise_exception then if sqlerrm<>'invalid_hot_lead_date' then raise; end if; end;
 assert (select revision=2 and not(outcomes?'3') from voice_hot_lead_state where request_id=r);
 assert not exists(select 1 from voice_hot_lead_actions where id=b);
 s:=save_voice_hot_lead_followup(r,c,'not_reached',t,null,null,2,3::smallint,b,t,'ignored');
 assert s.status='ignored' and s.outcomes->>'3'='not_reached' and s.revision=4;
 s:=save_voice_hot_lead_followup(r,c,'not_reached',t,null,null,2,3::smallint,b,t,'ignored');
 assert s.revision=4;
 assert not has_function_privilege('authenticated','save_voice_hot_lead_followup(uuid,uuid,text,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz,text)','execute');
 assert has_function_privilege('service_role','save_voice_hot_lead_followup(uuid,uuid,text,timestamptz,date,timestamptz,integer,smallint,uuid,timestamptz,text)','execute');
 s:=save_voice_hot_lead_v2(r,c,'active',t,null,null,4,1::smallint,gen_random_uuid(),t);
 s:=save_voice_hot_lead_v2(r,c,'called',t,null,null,5,1::smallint,gen_random_uuid(),t);
 assert s.status='called' and not(s.outcomes?'1');
 assert (select count(*) from sales_call_results)=0 and (select count(*) from sales_call_cadence_state)=0;
end $$;
insert into voice_customer_directory(id,name) values('11111111-1111-4111-8111-111111111111','Synthetic');
insert into voice_pilot_calls(request_id,customer_id,direction,revision,created_at,tracking_snapshot) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111','outbound',0,now(),'{}');
do $$ begin assert (select last_confirmed_call is null from voice_hot_lead_candidates); end $$;
update voice_pilot_calls set revision=1,tracking_snapshot='{"agentChannel":"synthetic"}';
do $$ begin assert (select last_confirmed_call is not null from voice_hot_lead_candidates); end $$;
delete from voice_pilot_calls;
insert into voice_manual_call_confirmations(request_id,customer_id,called_at) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111',now());
do $$ begin assert (select last_confirmed_call is not null from voice_hot_lead_candidates); end $$;
update voice_manual_call_confirmations set revoked_at=now();
do $$ begin assert (select last_confirmed_call is null from voice_hot_lead_candidates); end $$;
select 'PASS atomic missed follow-up, retries, rollback, access and confirmed call filtering';
