-- Finite sentinel keeps existing JS date checks and short-lived call tokens intact.
alter table public.voice_staff_devices drop constraint voice_staff_devices_check,
 add constraint voice_staff_devices_check check (expires_at > created_at and
 (expires_at <= created_at + interval '30 days' or expires_at = timestamptz '9999-12-31 00:00:00+00'));

-- Do not restore logged-out, disabled, expired or reassigned devices.
update public.voice_staff_devices d set expires_at = timestamptz '9999-12-31 00:00:00+00'
from public.voice_staff s where d.staff_id=s.id and s.enabled and d.revoked_at is null
 and d.expires_at>clock_timestamp() and (d.enrolled_via='single_use_invite' or d.access_email=s.access_email);

create or replace function public.enroll_voice_staff_device(
 p_device_hash text,p_label text,p_invite_hash text default null,p_access_email text default null
) returns table(device_id uuid,staff_id uuid,expires_at timestamptz)
language plpgsql security definer set search_path='' as $$
declare v_staff public.voice_staff%rowtype;v_invite public.voice_staff_invites%rowtype;v_device public.voice_staff_devices%rowtype;
begin
 if p_device_hash is null or p_device_hash !~ '^[a-f0-9]{64}$' or p_label is null or length(trim(p_label)) not between 2 and 80 or
  (p_invite_hash is null)=(p_access_email is null) then raise exception 'invalid_device_enrollment' using errcode='22023';end if;
 if p_invite_hash is not null then
  select * into v_invite from public.voice_staff_invites where token_hash=p_invite_hash;
  if not found then raise exception 'enrollment_unavailable' using errcode='22023';end if;
  select * into v_staff from public.voice_staff where id=v_invite.staff_id and enabled for update;
  if not found then raise exception 'enrollment_unavailable' using errcode='22023';end if;
  select * into v_invite from public.voice_staff_invites where token_hash=p_invite_hash and voice_staff_invites.staff_id=v_staff.id
   and consumed_at is null and revoked_at is null and voice_staff_invites.expires_at>now() for update;
  if not found then raise exception 'enrollment_unavailable' using errcode='22023';end if;
 else
  select * into v_staff from public.voice_staff where access_email=lower(trim(p_access_email)) and enabled for update;
  if not found then raise exception 'enrollment_unavailable' using errcode='22023';end if;
 end if;
 if (select count(*) from public.voice_staff_devices where voice_staff_devices.staff_id=v_staff.id and revoked_at is null and voice_staff_devices.expires_at>now())>=8
  then raise exception 'device_limit_reached' using errcode='22023';end if;
 insert into public.voice_staff_devices(staff_id,token_hash,label,enrolled_via,access_email,invite_id,expires_at)
  values(v_staff.id,p_device_hash,trim(p_label),case when p_invite_hash is null then 'personal_access' else 'single_use_invite' end,
   case when p_invite_hash is null then v_staff.access_email end,v_invite.id,timestamptz '9999-12-31 00:00:00+00') returning * into v_device;
 if v_invite.id is not null then update public.voice_staff_invites set consumed_at=now() where id=v_invite.id;end if;
 return query select v_device.id,v_staff.id,v_device.expires_at;
end $$;

alter table public.voice_staff_invites drop constraint voice_staff_invites_check,
 add constraint voice_staff_invites_check check (expires_at > created_at and
 (expires_at <= created_at + interval '24 hours' or expires_at = timestamptz '9999-12-31 00:00:00+00'));

-- Preserve all management permissions and rotation logic. Fail closed on drift.
do $migration$
declare
 definition text := pg_get_functiondef('public.manage_voice_staff_as_actor(uuid,text,uuid,jsonb,uuid,text,integer,text)'::regprocedure);
 previous text := $old$values(s.id,p_token_hash,now()+interval '15 minutes',actor.id::text)$old$;
 replacement text := $new$values(s.id,p_token_hash,timestamptz '9999-12-31 00:00:00+00',actor.id::text)$new$;
begin
 if array_length(string_to_array(definition,previous),1) is distinct from 2 then
  raise exception 'Unexpected voice invite issuer';
 end if;
 execute replace(definition,previous,replacement);
end $migration$;

update public.voice_staff_invites set expires_at=timestamptz '9999-12-31 00:00:00+00'
where consumed_at is null and revoked_at is null and expires_at>clock_timestamp();
