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

-- Check stock and save the whole order in one transaction. The advisory lock lets one checkout at a time
-- through, so two buyers cannot both take the last hamper.
-- Returns null when saved, otherwise the hamper id that is short, or 'total'.
create or replace function public.create_order_reserved(p_order jsonb, p_addresses jsonb, p_caps jsonb, p_total_cap integer)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_order_id uuid := (p_order->>'id')::uuid;
  v_short text;
  v_wanted bigint;
  v_held bigint;
  v_address jsonb;
  v_position bigint;
  v_address_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('esp_hamper_stock'));

  select w.hamper into v_short
  from (
    select i.value->>'hamper' as hamper, sum((i.value->>'quantity')::integer) as qty
    from jsonb_array_elements(p_addresses) a, jsonb_array_elements(a.value->'items') i
    group by 1
  ) w
  left join reserved_stock() h on h.hamper = w.hamper
  where coalesce(h.qty, 0) + w.qty > coalesce((p_caps->>w.hamper)::integer, 0)
  limit 1;
  if v_short is not null then return v_short; end if;

  select coalesce(sum((i.value->>'quantity')::integer), 0) into v_wanted
  from jsonb_array_elements(p_addresses) a, jsonb_array_elements(a.value->'items') i;
  select coalesce(sum(r.qty), 0) into v_held from reserved_stock() r;
  if v_held + v_wanted > p_total_cap then return 'total'; end if;

  insert into orders (id, status, customer_type, company_name, contact_name, contact_email, contact_phone,
    age_confirmed, product_total, delivery_total, total)
  values (v_order_id, 'pending_payment', p_order->>'customer_type', coalesce(p_order->>'company_name', ''),
    p_order->>'contact_name', p_order->>'contact_email', p_order->>'contact_phone',
    (p_order->>'age_confirmed')::boolean, (p_order->>'product_total')::integer,
    (p_order->>'delivery_total')::integer, (p_order->>'total')::integer);

  for v_address, v_position in select value, ordinality from jsonb_array_elements(p_addresses) with ordinality loop
    insert into order_addresses (order_id, position, recipient_name, recipient_phone, delivery_company, address,
      suburb, postcode, delivery_km, delivery_fee, preferred_date, preferred_time, delivery_notes, gift_message, allergies)
    values (v_order_id, v_position, v_address->>'recipient_name', v_address->>'recipient_phone',
      coalesce(v_address->>'delivery_company', ''), v_address->>'address', v_address->>'suburb', v_address->>'postcode',
      (v_address->>'delivery_km')::numeric, (v_address->>'delivery_fee')::integer, (v_address->>'preferred_date')::date,
      v_address->>'preferred_time', coalesce(v_address->>'delivery_notes', ''),
      coalesce(v_address->>'gift_message', ''), coalesce(v_address->>'allergies', ''))
    returning id into v_address_id;

    insert into order_items (order_id, order_address_id, hamper, quantity, unit_price)
    select v_order_id, v_address_id, i.value->>'hamper', (i.value->>'quantity')::integer, (i.value->>'unit_price')::integer
    from jsonb_array_elements(v_address->'items') i;
  end loop;

  return null;
end
$$;
revoke all on function public.create_order_reserved(jsonb, jsonb, jsonb, integer) from public, anon, authenticated;
grant execute on function public.create_order_reserved(jsonb, jsonb, jsonb, integer) to service_role;
