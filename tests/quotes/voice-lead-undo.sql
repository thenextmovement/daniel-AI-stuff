\set ON_ERROR_STOP on
begin;
insert into master_customers(id) values('11111111-1111-4111-8111-111111111111');
insert into master_requests(id,customer_id) values('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111');
do $$
declare r uuid='22222222-2222-4222-8222-222222222222';c uuid='11111111-1111-4111-8111-111111111111';a uuid; b uuid; s voice_hot_lead_state; snapshot jsonb; preview jsonb; k text;
begin
 a:=gen_random_uuid();
 s:=save_voice_hot_lead_v2(r,c,'ignored',now(),null,null,0,1::smallint,a,now());
 preview:=undo_voice_hot_lead(a);
 assert preview->>'previousStatus'='active' and preview->>'action'='ignored';
 assert (select status from voice_hot_lead_state where request_id=r)='ignored','preview mutated state';
 perform undo_voice_hot_lead(a,true,1);
 select * into s from voice_hot_lead_state where request_id=r;
 assert s.status='active' and s.revision=2 and s.outcomes='{}';
 perform undo_voice_hot_lead(a,true,1);
 assert (select revision from voice_hot_lead_state where request_id=r)=2,'retry wrote twice';
 -- Exact restoration includes date, time, stage, outcomes and handled timestamp.
 s:=save_voice_hot_lead_v2(r,c,'scheduled',now(),current_date+3,(current_date+3)::timestamp at time zone 'Europe/Berlin',2,2::smallint,gen_random_uuid(),now());
 snapshot:=to_jsonb(s)-'revision';
 foreach k in array array['ignored','reached','not_reached','no_followup','scheduled'] loop
  a:=gen_random_uuid();
  s:=save_voice_hot_lead_v2(r,c,k,now(),case when k='scheduled' then current_date+5 else null end,null,s.revision,3::smallint,a,now());
  perform undo_voice_hot_lead(a,true,s.revision);
  select * into s from voice_hot_lead_state where request_id=r;
  assert to_jsonb(s)-'revision'=snapshot,'prior state was not exactly restored: '||k;
 end loop;
 -- Missed call + schedule is one atomic user step.
 a:=gen_random_uuid();
 s:=save_voice_hot_lead_followup(r,c,'not_reached',now(),current_date+4,null,s.revision,2::smallint,a,now(),'scheduled');
 preview:=undo_voice_hot_lead(a);
 assert preview->>'action'='not_reached' and preview->>'followup'='scheduled';
 perform undo_voice_hot_lead(a,true,s.revision);
 select * into s from voice_hot_lead_state where request_id=r;
 assert to_jsonb(s)-'revision'=snapshot,'compound undo lost prior state';
 a:=gen_random_uuid();
 s:=save_voice_hot_lead_followup(r,c,'not_reached',now(),null,null,s.revision,2::smallint,a,now(),'ignored');
 perform undo_voice_hot_lead(a,true,s.revision);
 select * into s from voice_hot_lead_state where request_id=r;
 assert to_jsonb(s)-'revision'=snapshot,'compound ignore undo lost prior state';
 -- A later writer must win, including after opening the preview.
 a:=gen_random_uuid();
 s:=save_voice_hot_lead_v2(r,c,'reached',now(),null,null,s.revision,2::smallint,a,now());
 preview:=undo_voice_hot_lead(a);
 b:=gen_random_uuid();
 s:=save_voice_hot_lead_v2(r,c,'scheduled',now(),current_date+6,null,s.revision,3::smallint,b,now());
 begin
  perform undo_voice_hot_lead(a,true,(preview->>'revision')::integer);
  raise exception 'stale undo accepted';
 exception when raise_exception then if sqlerrm<>'hot_lead_revision_conflict' then raise;end if;end;
 assert (select due_date from voice_hot_lead_state where request_id=r)=current_date+6;
 -- Pre-migration actions cannot be undone.
 update voice_hot_lead_actions set previous_state=null where id=b;
 begin
  perform undo_voice_hot_lead(b);
  raise exception 'missing snapshot accepted';
 exception when raise_exception then if sqlerrm<>'hot_lead_undo_unavailable' then raise;end if;end;
 assert not has_function_privilege('anon','undo_voice_hot_lead(uuid,boolean,integer)','execute');
 assert not has_function_privilege('authenticated','undo_voice_hot_lead(uuid,boolean,integer)','execute');
 assert (select count(*) from sales_call_results)=0;
end $$;
rollback;
