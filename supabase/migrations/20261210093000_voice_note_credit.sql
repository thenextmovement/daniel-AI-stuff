begin;
-- Rahim authorizes ongoing note-based administrative credits on 10 December.
-- Preserve the previously reviewed windows; new evidence must carry this policy.
alter table public.voice_manual_call_confirmations drop constraint voice_manual_call_confirmations_called_at_check;
alter table public.voice_manual_call_confirmations add constraint voice_manual_call_confirmations_called_at_check check (
 (called_at >= '2026-11-30T23:00:00Z' and called_at < '2026-12-07T11:36:00Z')
 or (called_at >= '2026-12-07T23:00:00Z' and called_at <= '2026-12-08T15:15:16.788765Z')
 or (called_at > '2026-12-08T15:15:16.788765Z' and coalesce(source_snapshot->>'credit_policy'='fabienne_customer_notes_20261210',false))
);
create or replace function public.credit_fabienne_customer_note(p_note_id uuid) returns boolean
language plpgsql set search_path=public,pg_temp as $$
declare a public.workflow_audit_log%rowtype; r public.master_requests%rowtype; matches integer; inserted integer;
begin
 select * into a from public.workflow_audit_log where id=p_note_id;
 if not found or a.workflow_name is distinct from 'customer_records_console'
  or a.action is distinct from 'customer_record_note' or a.status is distinct from 'success'
  or a.created_at is null or a.created_at <= '2026-12-08T15:15:16.788765Z'
  or nullif(btrim(a.metadata->>'note_text'),'') is null then return false;end if;
 select count(*) into matches from public.master_requests where request_id=a.metadata->>'request_id';
 if matches<>1 then raise exception 'Fabienne note credit: request missing or ambiguous' using errcode='23503';end if;
 select * into r from public.master_requests where request_id=a.metadata->>'request_id';
 if r.customer_id is null then raise exception 'Fabienne note credit: customer missing' using errcode='23503';end if;
 if r.customer_id='de295af8-bbb0-4c68-b9be-0c7517b48866'::uuid
  or r.title ~* '^(test([[:space:]]|$)|interne[rns]?[[:space:]].*test|smoke[[:space:]]test)' then return false;end if;
 insert into public.voice_manual_call_confirmations(source_note_id,request_id,customer_id,staff_id,called_at,confirmed_by,confirmation_reason,source_snapshot)
 values(a.id,r.request_id,r.customer_id,'0f828912-0611-4c89-a8d5-89ff52a6c202',a.created_at,'c618927b-6b4e-425d-917a-be72e7b905bf',
 'Auf Rahims Anweisung vom 10.12.2026: Kundennotiz zählt für Fabienne als angerufen und für die Provisionszuordnung. Kein Nachweis einer gemessenen Gesprächsdauer.',
 jsonb_build_object('source','workflow_audit_log','source_note_id',a.id,'metadata',a.metadata,'note_created_at',a.created_at,'administrative_credit',true,'credit_policy','fabienne_customer_notes_20261210'))
 on conflict(source_note_id) do nothing;
 get diagnostics inserted=row_count;
 return inserted=1;
end $$;
revoke all on function public.credit_fabienne_customer_note(uuid) from public,anon,authenticated;
grant execute on function public.credit_fabienne_customer_note(uuid) to service_role;
create or replace function public.project_fabienne_customer_note_credit() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin
 perform public.credit_fabienne_customer_note(new.id);
 return new;
end $$;
revoke all on function public.project_fabienne_customer_note_credit() from public,anon,authenticated;
create trigger trg_fabienne_customer_note_credit after insert on public.workflow_audit_log
for each row when(new.workflow_name='customer_records_console' and new.action='customer_record_note' and new.status='success')
execute function public.project_fabienne_customer_note_credit();
comment on table public.voice_manual_call_confirmations is 'Rahim-approved administrative Fabienne call credits. From policy 10 December 2026, successful customer notes automatically create an idempotent credit with original author/time. No measured call or duration is fabricated. Explicit offer exceptions remain individually scoped.';
notify pgrst,'reload schema';
commit;
