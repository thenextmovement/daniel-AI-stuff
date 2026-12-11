-- TanieKasetony pricing supplied by Fabienne, 2026-11-19.
create table if not exists quoting.supplier_lightbox_prices (
  supplier text not null,
  price_list_date date not null,
  shape text not null check (shape in ('square', 'rectangular', 'round')),
  width_cm numeric not null check (width_cm > 0),
  height_cm numeric not null check (height_cm > 0),
  execution text not null check (execution = 'double_sided'),
  variant text not null check (variant in ('standard', 'thin_acrylic', 'budget_polycarbonate')),
  production_pln numeric(10,2),
  production_eur numeric(10,2) not null check (production_eur >= 0),
  production_eur_at_10 numeric(10,2),
  print_both_sides_eur numeric(10,2),
  shipping_min_eur numeric(10,2) not null,
  shipping_max_eur numeric(10,2) not null check (shipping_max_eur >= shipping_min_eur),
  source_url text not null,
  primary key (supplier, price_list_date, shape, width_cm, height_cm, execution, variant)
);

comment on table quoting.supplier_lightbox_prices is
  'Dated supplier list prices, net per item; shipping is Fabienne’s estimate per shipment. NULL print prices are unknown.';

alter table quoting.supplier_lightbox_prices enable row level security;
revoke all on quoting.supplier_lightbox_prices from public, anon, authenticated;
grant select on quoting.supplier_lightbox_prices to quoting_price_reader;

drop policy if exists supplier_lightbox_reader on quoting.supplier_lightbox_prices;
create policy supplier_lightbox_reader on quoting.supplier_lightbox_prices
  for select to quoting_price_reader using (true);

insert into quoting.supplier_lightbox_prices (
  supplier, price_list_date, shape, width_cm, height_cm, execution, variant,
  production_pln, production_eur, production_eur_at_10, print_both_sides_eur,
  shipping_min_eur, shipping_max_eur, source_url
)
select 'TanieKasetony', d::date, shape, w, h, 'double_sided', variant, pln, eur, at_10, print, 70, 100,
  'https://outlook.office365.com/owa/?ItemID=AAMkADZlYTRmMzdjLTE2YzYtNDliNC1hMzI1LTc5YmYyYWI5ZjZkYQBGAAAAAAD0ifHJSBrVT7Zi%2BVLOlDtkBwDrKRiGFbKcT4wszOze7HIcAAAAAAE%2FAADrKRiGFbKcT4wszOze7HIcAADqZt47AAA%3D&exvsurl=1&viewmodel=ReadMessageItem'
from (values
  ('2026-11-13', 'round', 40, 40, 'standard', 882, 199.92, null, null),
  ('2026-11-13', 'round', 45, 45, 'standard', 892, 202.19, null, null),
  ('2026-11-13', 'round', 50, 50, 'standard', 932, 211.25, 196.46, 17.91),
  ('2026-11-13', 'round', 55, 55, 'standard', 942, 213.52, null, null),
  ('2026-11-13', 'round', 60, 60, 'standard', 1057, 239.58, null, null),
  ('2026-11-13', 'round', 65, 65, 'standard', 1097, 248.65, null, null),
  ('2026-11-13', 'round', 70, 70, 'standard', 1167, 264.52, null, null),
  ('2026-11-13', 'round', 75, 75, 'standard', 1227, 278.12, null, null),
  ('2026-11-13', 'round', 80, 80, 'standard', 1267, 287.18, null, null),
  ('2026-11-13', 'round', 85, 85, 'standard', 1317, 298.52, null, null),
  ('2026-11-13', 'round', 90, 90, 'standard', 1367, 309.85, null, null),
  ('2026-11-13', 'round', 95, 95, 'standard', 1427, 323.45, null, null),
  ('2026-11-13', 'round', 100, 100, 'standard', 1497, 339.32, null, null),
  ('2026-11-13', 'square', 50, 50, 'standard', 645, 146.20, 135.96, 17.00),
  ('2026-11-13', 'square', 75, 75, 'standard', 851, 192.89, null, null),
  ('2026-11-13', 'square', 100, 100, 'standard', 1031, 233.69, null, null),
  ('2026-11-13', 'rectangular', 75, 50, 'standard', 731, 165.69, null, null),
  ('2026-11-06', 'rectangular', 100, 50, 'standard', null, 237.32, 220.71, 33.77),
  ('2026-11-06', 'square', 50, 50, 'budget_polycarbonate', null, 132.83, 123.53, 17.91),
  ('2026-11-06', 'round', 50, 50, 'thin_acrylic', null, 206.95, null, null),
  ('2026-11-06', 'square', 50, 50, 'thin_acrylic', null, 137.36, null, null),
  ('2026-11-06', 'rectangular', 100, 50, 'thin_acrylic', null, 214.88, null, null)
) as v(d, shape, w, h, variant, pln, eur, at_10, print)
on conflict (supplier, price_list_date, shape, width_cm, height_cm, execution, variant) do nothing;
