begin;
alter table public.voice_pilot_calls drop constraint voice_pilot_calls_direction_check;
alter table public.voice_pilot_calls add constraint voice_pilot_calls_direction_check check(direction in ('outbound','inbound'));
alter table public.voice_pilot_calls drop constraint voice_pilot_calls_phone_check;
alter table public.voice_pilot_calls add constraint voice_pilot_calls_phone_check check(phone ~ '^\+[1-9][0-9]{7,14}$' or (direction='inbound' and phone=''));
notify pgrst,'reload schema';
commit;
