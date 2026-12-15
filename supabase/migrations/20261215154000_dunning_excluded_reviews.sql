create table public.dunning_excluded_reviews (
  shopify_order_id text primary key check (shopify_order_id ~ '^[0-9]+$'),
  case_key text not null,
  reviewed_on date not null,
  review jsonb not null check (jsonb_typeof(review) = 'object' and jsonb_typeof(review->'story') = 'array' and jsonb_array_length(review->'story') = 4)
);
alter table public.dunning_excluded_reviews enable row level security;
revoke all on public.dunning_excluded_reviews from public, anon, authenticated, service_role;
grant select on public.dunning_excluded_reviews to service_role;
