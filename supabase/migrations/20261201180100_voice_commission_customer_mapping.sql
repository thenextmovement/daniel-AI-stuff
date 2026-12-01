begin;
alter table public.voice_commission_offers add column if not exists customer_mapping_basis text not null default 'request_id';
create or replace function public.capture_voice_commission_offer() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare p jsonb; offer_key text; signed_time timestamptz; customer uuid; signs numeric:=0; extras numeric:=0; amount numeric; item jsonb; section text; reason text; total numeric; mapping_basis text:='request_id';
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
 -- Only an absent request binding permits exact-email fallback. Ambiguous emails stay in review.
 if customer is null and nullif(new.request_id,'') is null then
  select min(id::text)::uuid into customer from master_customers
  where nullif(lower(btrim(email)),'')=nullif(lower(btrim(p->'customer'->>'email')),'')
  having count(*)=1;
  if customer is not null then mapping_basis:='unique_customer_email';end if;
 end if;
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
 insert into voice_commission_offers(offer_id,request_id,customer_id,signed_at,sign_net_cents,extras_net_cents,review_reason,excluded,source_snapshot,customer_mapping_basis)
 values(offer_key,new.request_id,customer,signed_time,round(signs*100)::bigint,round(extras*100)::bigint,reason,
  coalesce(customer='de295af8-bbb0-4c68-b9be-0c7517b48866'::uuid,false) or coalesce(p->>'isTest','false')='true',p,mapping_basis)
 on conflict(offer_id) do nothing;
 return new;
end $$;
notify pgrst,'reload schema';
commit;
