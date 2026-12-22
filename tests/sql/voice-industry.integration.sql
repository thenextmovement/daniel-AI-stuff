-- Isolated fixtures only. Uses the real contact editor and its import guard.
insert into master_customers(id,email,organization_id) values('10000000-0000-0000-0000-000000000001','fixture@example.test','a0000000-0000-0000-0000-000000000001');
insert into master_requests(id,request_id,customer_id,organization_id) values('20000000-0000-0000-0000-000000000001','fixture-request','10000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000001');
do $$
declare c master_customers; result jsonb; n int;
begin
 select * into c from master_customers limit 1;
 result:=save_voice_customer_v3(c.id,c.organization_id,c.updated_at,'Fixture','Kontakt',c.email,c.phone,'[]','[]',null,null,null,false,false,'Messebau','fixture-request');
 assert (select voice_industry='Messebau' from master_customers where id=c.id),'manual value saved';
 assert (select count(*)=1 from voice_request_industry_history where industry='Messebau'),'deal snapshot saved';
 begin
  perform save_voice_customer_v3(c.id,c.organization_id,c.updated_at-'1 day'::interval,'Fixture','Kontakt',c.email,c.phone,'[]','[]',null,null,null,false,false,'Falsch','fixture-request');
  raise exception 'stale save was allowed';
 exception when sqlstate 'PT409' then
  if sqlerrm <> 'customer_changed_reload' then raise; end if;
 end;
 assert (select voice_industry='Messebau' from master_customers where id=c.id),'stale edit rolled back';
 select * into c from master_customers where id=c.id;
 begin
  perform save_voice_customer_v3(c.id,c.organization_id,c.updated_at,'Fixture','Kontakt',c.email,c.phone,'[]','[]',null,null,null,false,false,'Falsch','foreign-request');
  raise exception 'foreign request was allowed';
 exception when no_data_found then null;end;
 assert (select count(*)=1 from voice_request_industry_history),'failed saves add no history';
 perform save_voice_customer_v3(c.id,c.organization_id,c.updated_at,'Fixture','Kontakt',c.email,c.phone,'[]','[]',null,null,null,false,false,'Messebau','fixture-request');
 assert (select count(*)=1 from voice_request_industry_history),'unchanged industry is not duplicated';
 insert into master_requests(request_id,customer_id,organization_id) values('future-request',c.id,c.organization_id);
 assert (select count(*)=1 from voice_request_industry_history where source='inherited_manual' and industry='Messebau'),'future request inherits manual industry';
 select * into c from master_customers where id=c.id;
 perform save_voice_customer_v3(c.id,c.organization_id,c.updated_at,'Fixture','Kontakt',c.email,c.phone,'[]','[]',null,null,null,false,false,null,'fixture-request');
 assert (select voice_industry is null from master_customers where id=c.id),'automatic mode restored';
 assert (select count(*)=2 from voice_request_industry_history where industry is null),'reset is recorded for open deals';
 assert not has_function_privilege('authenticated','public.save_voice_customer_v3(uuid,uuid,timestamptz,text,text,text,text,jsonb,jsonb,uuid,text,uuid,boolean,boolean,text,text)','execute'),'not callable anonymously';
 assert not has_table_privilege('authenticated','public.voice_request_industry_history','select'),'history is private';
end $$;
