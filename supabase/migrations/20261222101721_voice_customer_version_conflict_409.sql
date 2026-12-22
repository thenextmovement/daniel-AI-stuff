-- A stale revision must be reloaded by the operator. SQLSTATE 40001 can make
-- PostgREST retry the identical request indefinitely. Keep the existing RPC,
-- permissions, version check, and message used by the Ops conflict handler.
DO $change$
DECLARE
  target regprocedure := 'public.save_voice_customer_v2(uuid,uuid,timestamptz,text,text,text,text,jsonb,jsonb,uuid,text,uuid,boolean,boolean)'::regprocedure;
  original text := pg_get_functiondef(target);
  old_guard constant text := $guard$raise exception 'customer_changed_reload' using errcode='40001'$guard$;
  new_guard constant text := $guard$raise exception 'customer_changed_reload' using errcode='PT409'$guard$;
BEGIN
  IF strpos(original, new_guard) > 0 AND strpos(original, old_guard) = 0 THEN
    RETURN;
  END IF;
  IF array_length(string_to_array(original, old_guard), 1) <> 2
     OR strpos(original, new_guard) > 0 THEN
    RAISE EXCEPTION 'Unexpected save_voice_customer_v2 conflict handler';
  END IF;
  EXECUTE replace(original, old_guard, new_guard);
  IF pg_get_functiondef(target) IS DISTINCT FROM replace(original, old_guard, new_guard) THEN
    RAISE EXCEPTION 'Unexpected change to save_voice_customer_v2';
  END IF;
END
$change$;
