-- Run once in the Supabase SQL editor. All access is via the Vercel API using the service-role key.
-- RLS is enabled with NO policies, so the public anon key can read or write nothing.

create table if not exists public.orders (
  id uuid primary key,
  status text not null default 'pending_payment'
    check (status in ('pending_payment','paid','expired','cancelled')),
  customer_type text not null,
  company_name text not null default '',
  contact_name text not null,
  contact_email text not null,
  contact_phone text not null,
  age_confirmed boolean not null default false,
  product_total integer not null,      -- AUD dollars
  delivery_total integer not null,
  total integer not null,
  stripe_session_id text unique,
  stripe_payment_intent text,
  paid_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.order_addresses (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  position integer not null,
  recipient_name text not null,
  recipient_phone text not null,
  delivery_company text not null default '',
  address text not null,
  suburb text not null,
  postcode text not null,
  delivery_km numeric,
  delivery_fee integer not null default 0,
  preferred_date date not null,
  preferred_time text not null,
  delivery_notes text not null default '',
  gift_message text not null default '',
  allergies text not null default ''
);

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_address_id uuid not null references public.order_addresses(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  hamper text not null check (hamper in ('festive-joy','scent-and-sweet','grand-celebration')),
  quantity integer not null check (quantity > 0),
  unit_price integer not null
);

create index if not exists orders_status_created_idx on public.orders (status, created_at);
create index if not exists order_items_order_idx on public.order_items (order_id);

alter table public.orders enable row level security;
alter table public.order_addresses enable row level security;
alter table public.order_items enable row level security;

-- Stock already taken: paid orders, plus unpaid orders whose Stripe session is still open (35 min).
create or replace function public.reserved_stock()
returns table (hamper text, qty bigint)
language sql security definer set search_path = public as $$
  select i.hamper, sum(i.quantity)::bigint
  from order_items i join orders o on o.id = i.order_id
  where o.status = 'paid' or (o.status = 'pending_payment' and o.created_at > now() - interval '35 minutes')
  group by i.hamper
$$;
revoke all on function public.reserved_stock() from public, anon, authenticated;
