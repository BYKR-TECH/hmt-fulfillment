-- Separate dealer identities and orders; never grant dealer access to Ops users.
create table public.dropship_dealers (
 id uuid primary key default gen_random_uuid(),
 auth_user_id uuid unique not null references auth.users(id),
 business_name text not null,
 billing jsonb not null default '{}',
 active boolean not null default true,
 payment_terms text not null check (payment_terms in ('prepaid','pay_later')),
 credit_days integer not null default 0 check (credit_days between 0 and 365),
 price_16k_paise bigint not null check (price_16k_paise > 0),
 price_19k_paise bigint not null check (price_19k_paise > 0),
 created_at timestamptz not null default now()
);
create table public.dropship_catalog_rules (
 woo_product_id bigint primary key,
 enabled boolean not null default true,
 category text not null check (category in ('16k','19k','accessory')),
 accessory_price_paise bigint,
 check (category <> 'accessory' or (accessory_price_paise is not null and accessory_price_paise > 0))
);
create table public.dropship_orders (
 id uuid primary key default gen_random_uuid(),
 order_number bigint generated always as identity unique,
 dealer_id uuid not null references public.dropship_dealers(id),
 billing jsonb not null,
 shipping jsonb not null,
 items jsonb not null,
 currency text not null default 'INR',
 subtotal_paise bigint not null check (subtotal_paise >= 0),
 tax_paise bigint not null check (tax_paise >= 0),
 shipping_paise bigint not null default 0 check (shipping_paise >= 0),
 total_paise bigint generated always as (subtotal_paise + tax_paise + shipping_paise) stored,
 payment_terms text not null check (payment_terms in ('prepaid','pay_later')),
 credit_days integer not null default 0,
 payment_status text not null default 'unpaid' check (payment_status in ('unpaid','review','paid')),
 shipment_status text not null default 'unshipped' check (shipment_status in ('unshipped','shipped','delivered','cancelled')),
 due_at timestamptz,
 paid_at timestamptz,
 verified_by uuid references auth.users(id),
 shipped_at timestamptz,
 tracking_number text,
 courier text,
 woo_order_id bigint unique,
 woo_sync_status text not null default 'pending' check (woo_sync_status in ('pending','sending','synced','review')),
 request_id uuid not null,
 created_at timestamptz not null default now(),
 unique (dealer_id, request_id),
 check (payment_terms <> 'prepaid' or shipment_status not in ('shipped','delivered') or payment_status = 'paid')
);
create table public.dropship_payment_submissions (
 id uuid primary key default gen_random_uuid(),
 order_id uuid not null references public.dropship_orders(id),
 reference text not null,
 amount_paise bigint not null check (amount_paise > 0),
 proof_path text,
 status text not null default 'pending' check (status in ('pending','accepted','rejected')),
 created_at timestamptz not null default now(),
 reviewed_at timestamptz,
 reviewed_by uuid references auth.users(id)
);
create index dropship_orders_dealer_idx on public.dropship_orders(dealer_id,created_at desc);
create index dropship_payment_order_idx on public.dropship_payment_submissions(order_id);
alter table public.dropship_dealers enable row level security;
alter table public.dropship_catalog_rules enable row level security;
alter table public.dropship_orders enable row level security;
alter table public.dropship_payment_submissions enable row level security;
revoke all on public.dropship_dealers, public.dropship_catalog_rules, public.dropship_orders, public.dropship_payment_submissions from anon, authenticated;
grant all on public.dropship_dealers, public.dropship_catalog_rules, public.dropship_orders, public.dropship_payment_submissions to service_role;
grant usage, select on sequence public.dropship_orders_order_number_seq to service_role;
insert into storage.buckets (id,name,public) values ('dropship-payment-proofs','dropship-payment-proofs',false) on conflict (id) do nothing;
