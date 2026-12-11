-- The gateway uses a dedicated login. Provision its password separately.
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'quoting_price_reader') then
    create role quoting_price_reader login;
  end if;
end
$$;

alter role quoting_price_reader set default_transaction_read_only = on;
alter role quoting_price_reader set statement_timeout = '6s';
grant usage on schema quoting to quoting_price_reader;
grant select on quoting.offers, quoting.offer_positions to quoting_price_reader;
