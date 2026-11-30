begin;
alter table public.voice_pilot_calls drop constraint voice_pilot_calls_phone_check;
alter table public.voice_pilot_calls drop constraint voice_pilot_calls_staff_id_check;
alter table public.voice_pilot_calls add constraint voice_pilot_calls_phone_check check(phone ~ '^\+[1-9][0-9]{7,14}$');
create index voice_pilot_calls_commission_lookup on public.voice_pilot_calls(customer_id,ended_at,staff_id) where state='ended' and duration_confirmed and talk_seconds>=60;
comment on table public.voice_pilot_calls is 'Server-confirmed outbound OPS browser calls; immutable staff/device/customer binding and provider-confirmed talk duration.';

create table public.voice_commission_offers(
 offer_id text primary key,
 request_id text,
 customer_id uuid references public.master_customers(id),
 signed_at timestamptz,
 sign_net_cents bigint,
 extras_net_cents bigint,
 review_reason text,
 excluded boolean not null default false,
 source_snapshot jsonb not null,
 recorded_at timestamptz not null default now()
);
alter table public.voice_commission_offers enable row level security;
revoke all on public.voice_commission_offers from anon,authenticated;
grant select,insert,update on public.voice_commission_offers to service_role;
comment on table public.voice_commission_offers is 'First completed offer snapshot, frozen for commission audit. Excluded permits explicit test/cancellation corrections. No payout instructions.';
create function public.capture_voice_commission_offer() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare p jsonb; offer_key text; signed_time timestamptz; customer uuid; signs numeric:=0; extras numeric:=0; amount numeric; item jsonb; section text; reason text; total numeric;
begin
 if new.source is distinct from 'neontrip-offers' or new.offer_snapshot->>'event' is distinct from 'offer.completed' then return new;end if;
 p:=new.offer_snapshot;offer_key:=p->'offer'->>'id';
 if offer_key is null or offer_key='' then return new;end if;
 if exists(select 1 from voice_commission_offers where offer_id=offer_key) then return new;end if;
 begin signed_time:=coalesce(nullif(p->'offer'->>'signedAt',''),nullif(p->'offer'->>'acceptedAt',''))::timestamptz;
 exception when others then signed_time:=null;end;
 if signed_time<'2026-12-01 00:00:00 Europe/Berlin'::timestamptz then return new;end if;
 select min(customer_id::text)::uuid into customer from master_requests where request_id=new.request_id
 having count(distinct customer_id)=1;
 if signed_time is null then reason:='signature_missing';
 elsif customer is null then reason:='customer_mapping_missing';
 elsif coalesce(p->'offer'->>'currency','')<>'EUR' then reason:='unsupported_currency';
 end if;
 begin
  if jsonb_typeof(p->'lineItems')<>'array' or jsonb_array_length(p->'lineItems')=0 then raise exception 'missing_items';end if;
  total:=(p->'totals'->>'subtotalNet')::numeric;
  if total is null or total<0 then raise exception 'invalid_total';end if;
  for item in select * from jsonb_array_elements(p->'lineItems') loop
   amount:=(item->>'lineNet')::numeric;section:=item->>'section';
   if amount is null or amount<0 or amount<>round(amount,2) then raise exception 'invalid_line';end if;
   if section in ('Zusatzoptionen','Versand') then extras:=extras+amount;
   elsif section in ('LED-Leuchtschild','LED-Neonschild','3D-Leuchtschild','Full Glow','Lightbox','Lightbox Double Sided','Ultra Thin Lichtbox','Leuchtschild – Ausführungsalternativen') then signs:=signs+amount;
   else raise exception 'unknown_section';end if;
  end loop;
  if abs(signs+extras-total)>0.01 then raise exception 'net_total_mismatch';end if;
 exception when others then reason:=coalesce(reason,'amounts_need_review');signs:=null;extras:=null;end;
 insert into voice_commission_offers(offer_id,request_id,customer_id,signed_at,sign_net_cents,extras_net_cents,review_reason,excluded,source_snapshot)
 values(offer_key,new.request_id,customer,signed_time,round(signs*100)::bigint,round(extras*100)::bigint,reason,
  coalesce(customer='de295af8-bbb0-4c68-b9be-0c7517b48866'::uuid,false) or coalesce(p->>'isTest','false')='true',p)
 on conflict(offer_id) do nothing;
 return new;
end $$;
revoke all on function public.capture_voice_commission_offer() from public,anon,authenticated;
create trigger capture_voice_commission_offer after insert or update of offer_snapshot on public.supplier_sales for each row execute function public.capture_voice_commission_offer();

create view public.voice_commission_attribution with(security_invoker=true) as
 select o.offer_id,o.request_id,o.customer_id,o.signed_at,o.sign_net_cents,o.extras_net_cents,o.review_reason,o.excluded,
 c.id qualifying_call_id,c.staff_id,c.answered_at,c.ended_at,c.talk_seconds,c.stage as call_stage,c.status_snapshot,
 to_char(o.signed_at at time zone 'Europe/Berlin','YYYY-MM') as commission_month
 from public.voice_commission_offers o
 left join lateral (
 select v.* from public.voice_pilot_calls v
 where v.customer_id=o.customer_id and v.staff_id='0f828912-0611-4c89-a8d5-89ff52a6c202'
 and v.direction='outbound' and v.state='ended' and v.duration_confirmed
 and v.talk_seconds>=60 and v.ended_at-v.answered_at>=interval '60 seconds'
 and v.created_at>='2026-12-01 00:00:00 Europe/Berlin'::timestamptz
 and v.answered_at>=v.created_at and v.ended_at<=o.signed_at
 and v.ended_at>=o.signed_at-interval '30 days'
 order by v.ended_at desc,v.id limit 1
 ) c on true;
revoke all on public.voice_commission_attribution from public,anon,authenticated;
grant select on public.voice_commission_attribution to service_role;

-- Extend the existing history without replacing or changing any existing source.
do $$
declare definition text;
begin
 select pg_get_viewdef('public.voice_customer_events'::regclass,true) into definition;
 execute 'create or replace view public.voice_customer_events as '||rtrim(definition,E';\n ')||$view$
 union all
 select p.customer_id,'ops-call:'||p.id,p.created_at,'call'::text,
 case when p.state='ended' then 'OPS-Anruf beendet' when p.state='connected' then 'OPS-Gespräch verbunden' else 'OPS-Wählversuch' end,
 coalesce(s.display_name,'Mitarbeiter')||' · Ausgehend · Phase: '||
 case p.stage when 'request' then 'Anfrage' when 'offer' then 'Angebot' else 'Nachfassen' end||' · '||
 case when p.state='ended' and p.duration_confirmed then p.talk_seconds||' Sekunden bestätigt'
 when p.state='ended' then 'Gesprächsdauer noch nicht bestätigt'
 when p.state='connected' then 'Gespräch läuft' else 'Noch keine Gesprächsverbindung bestätigt' end,
 p.request_id,null::uuid
 from public.voice_pilot_calls p join public.voice_staff s on s.id=p.staff_id
 $view$;
end $$;
commit;
