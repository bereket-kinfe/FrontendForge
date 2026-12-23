-- Phase 5: payment ledger, customer-owned order tracking and payment-aware fulfillment.
-- Apply after migrations 0001-0004. Chapa credentials remain server-side only.

alter table public.stores
  add column if not exists payment_methods jsonb not null default '["pay_at_pickup"]'::jsonb
    check (jsonb_typeof(payment_methods) = 'array');
grant select (payment_methods) on public.stores to anon, authenticated;

alter table public.orders
  add column if not exists payment_method text not null default 'pay_at_pickup'
    check (payment_method in ('chapa','pay_at_pickup','cash_on_delivery','bank_transfer')),
  add column if not exists payment_status text not null default 'unpaid'
    check (payment_status in ('unpaid','pending','paid','failed','refunded')),
  add column if not exists tracking_token_hash text,
  add column if not exists payment_reference text,
  add column if not exists paid_at timestamptz,
  add column if not exists fulfillment_issue text;

create unique index if not exists orders_tracking_token_hash_uidx
  on public.orders(tracking_token_hash) where tracking_token_hash is not null;
create index if not exists orders_store_payment_status_idx
  on public.orders(store_id, payment_status, created_at desc);

create table if not exists public.store_payments (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete restrict,
  order_id uuid not null references public.orders(id) on delete restrict,
  provider text not null check (provider in ('chapa','manual')),
  status text not null check (status in ('initiating','pending','paid','failed','cancelled','expired')),
  merchant_reference text not null unique,
  idempotency_key text not null unique,
  provider_reference text unique,
  amount numeric(12,2) not null check (amount >= 0),
  amount_minor bigint not null check (amount_minor >= 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  checkout_url text,
  expires_at timestamptz,
  payment_method text,
  service_fee numeric(12,2),
  failure_reason text,
  provider_payload jsonb not null default '{}'::jsonb check (jsonb_typeof(provider_payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  verified_at timestamptz
);
create index if not exists store_payments_order_created_idx
  on public.store_payments(order_id, created_at desc);
create unique index if not exists store_payments_one_active_chapa_per_order_uidx
  on public.store_payments(order_id)
  where provider = 'chapa' and status in ('initiating','pending');

create table if not exists public.store_payment_webhook_events (
  body_sha256 text primary key check (body_sha256 ~ '^[a-f0-9]{64}$'),
  merchant_reference text not null,
  event_name text not null,
  received_at timestamptz not null default now()
);

alter table public.store_payments enable row level security;
alter table public.store_payment_webhook_events enable row level security;
revoke all on public.store_payments from public, anon, authenticated;
revoke all on public.store_payment_webhook_events from public, anon, authenticated;
grant all on public.store_payments to service_role;
grant all on public.store_payment_webhook_events to service_role;

-- Store payment methods are explicit opt-ins. Existing stores keep pay-at-pickup.
create or replace function public.create_store_order_with_tracking(
  p_store_slug text,
  p_customer jsonb,
  p_items jsonb,
  p_tracking_token_hash text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_store public.stores%rowtype;
  v_payment_method text;
  v_order jsonb;
  v_order_id uuid;
begin
  if coalesce(p_tracking_token_hash,'') !~ '^[a-f0-9]{64}$' then
    raise exception 'A valid customer tracking token is required';
  end if;
  select * into v_store from public.stores where slug = p_store_slug and is_active = true;
  if not found then raise exception 'Store not found or inactive'; end if;

  v_payment_method := coalesce(nullif(p_customer->>'payment_method',''),'pay_at_pickup');
  if v_payment_method not in ('chapa','pay_at_pickup','cash_on_delivery','bank_transfer') then
    raise exception 'Unsupported payment method';
  end if;
  if not (coalesce(v_store.payment_methods,'["pay_at_pickup"]'::jsonb) ? v_payment_method) then
    raise exception 'This payment method is not enabled for the store';
  end if;

  v_order := public.create_store_order(p_store_slug, p_customer, p_items);
  v_order_id := (v_order->>'id')::uuid;
  update public.orders
    set tracking_token_hash = p_tracking_token_hash,
        payment_method = v_payment_method,
        payment_status = 'unpaid',
        updated_at = now()
    where id = v_order_id;
  return v_order || jsonb_build_object(
    'payment_method', v_payment_method,
    'payment_status', 'unpaid'
  );
end;
$$;
revoke all on function public.create_store_order_with_tracking(text,jsonb,jsonb,text) from public;
grant execute on function public.create_store_order_with_tracking(text,jsonb,jsonb,text) to anon, authenticated;
grant execute on function public.create_store_order_with_tracking(text,jsonb,jsonb,text) to service_role;

-- A single active Chapa attempt per order; repeated requests reuse the active session.
create or replace function public.reserve_store_payment(
  p_order_id uuid,
  p_merchant_reference text,
  p_idempotency_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.store_payments%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if v_order.status in ('cancelled','completed') then raise exception 'This order can no longer accept a payment'; end if;
  if v_order.payment_method <> 'chapa' then raise exception 'Chapa is not the selected payment method for this order'; end if;
  if v_order.payment_status = 'paid' then raise exception 'This order is already paid'; end if;

  select * into v_payment from public.store_payments
    where order_id = p_order_id and provider = 'chapa' and status in ('initiating','pending')
    order by created_at desc limit 1 for update;
  if found then
    if v_payment.status = 'pending' and v_payment.checkout_url is not null
       and (v_payment.expires_at is null or v_payment.expires_at > now()) then
      return jsonb_build_object(
        'id',v_payment.id,'status',v_payment.status,'checkout_url',v_payment.checkout_url,
        'merchant_reference',v_payment.merchant_reference,'provider_reference',v_payment.provider_reference,
        'amount',v_payment.amount,'amount_minor',v_payment.amount_minor,'currency',v_payment.currency,
        'reused',true
      );
    end if;
    if v_payment.status = 'initiating' and v_payment.created_at > now() - interval '3 minutes' then
      return jsonb_build_object(
        'id',v_payment.id,'status',v_payment.status,'merchant_reference',v_payment.merchant_reference,
        'amount',v_payment.amount,'amount_minor',v_payment.amount_minor,'currency',v_payment.currency,
        'reused',true
      );
    end if;
    update public.store_payments set status = 'expired', updated_at = now()
      where id = v_payment.id and status in ('initiating','pending');
  end if;

  if coalesce(p_merchant_reference,'') !~ '^[A-Z0-9_-]{8,20}$'
     or coalesce(p_idempotency_key,'') !~ '^[A-Za-z0-9_-]{8,80}$' then
    raise exception 'Invalid payment reference';
  end if;
  insert into public.store_payments(
    store_id,order_id,provider,status,merchant_reference,idempotency_key,
    amount,amount_minor,currency
  )
  values (
    v_order.store_id,v_order.id,'chapa','initiating',p_merchant_reference,p_idempotency_key,
    v_order.total,round(v_order.total * 100)::bigint,v_order.currency
  )
  returning * into v_payment;
  update public.orders set payment_status = 'pending', updated_at = now() where id = v_order.id;
  return jsonb_build_object(
    'id',v_payment.id,'status',v_payment.status,'merchant_reference',v_payment.merchant_reference,
    'amount',v_payment.amount,'amount_minor',v_payment.amount_minor,'currency',v_payment.currency,
    'reused',false
  );
end;
$$;
revoke all on function public.reserve_store_payment(uuid,text,text) from public, anon, authenticated;
grant execute on function public.reserve_store_payment(uuid,text,text) to service_role;

create or replace function public.mark_store_payment_initialized(
  p_payment_id uuid,
  p_checkout_url text,
  p_provider_reference text,
  p_expires_at timestamptz default null
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if coalesce(p_checkout_url,'') !~ '^https://checkout[.]chapa[.]co/checkout/payment/[A-Za-z0-9_-]+
    where id = p_payment_id and provider = 'chapa' and status = 'initiating';
  return found;
end;
$$; then
    raise exception 'Chapa returned an invalid checkout URL';
  end if;
  update public.store_payments
    set checkout_url = p_checkout_url, provider_reference = nullif(p_provider_reference,''),
        expires_at = coalesce(p_expires_at, now() + interval '60 minutes'),
        status = 'pending', updated_at = now()
    where id = p_payment_id and provider = 'chapa' and status = 'initiating';
  return found;
end;
$$;
revoke all on function public.mark_store_payment_initialized(uuid,text,text,timestamptz) from public, anon, authenticated;
grant execute on function public.mark_store_payment_initialized(uuid,text,text,timestamptz) to service_role;

create or replace function public.fail_store_payment_initialization(p_payment_id uuid, p_reason text)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order_id uuid;
begin
  update public.store_payments
    set status = 'failed', failure_reason = left(coalesce(p_reason,'Payment initialization failed'),300), updated_at = now()
    where id = p_payment_id and provider = 'chapa' and status = 'initiating'
    returning order_id into v_order_id;
  if v_order_id is null then return false; end if;
  update public.orders o
    set payment_status = 'failed', updated_at = now()
    where o.id = v_order_id and o.payment_status <> 'paid'
      and not exists(select 1 from public.store_payments p where p.order_id = o.id and p.status = 'paid');
  return true;
end;
$$;
revoke all on function public.fail_store_payment_initialization(uuid,text) from public, anon, authenticated;
grant execute on function public.fail_store_payment_initialization(uuid,text) to service_role;

-- Internal inventory operation. It validates all aggregate product and variant limits
-- before decrementing any row, then updates both levels in the same transaction.
create or replace function public.try_confirm_order_inventory(p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_item record;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
begin
  for v_item in
    select product_id, sum(quantity)::integer as quantity
    from public.order_items where order_id = p_order_id and product_id is not null
    group by product_id order by product_id
  loop
    select * into v_product from public.products where id = v_item.product_id for update;
    if not found then return false; end if;
    if v_product.stock is not null and v_product.stock < v_item.quantity then return false; end if;
  end loop;

  for v_item in
    select product_variant_id, sum(quantity)::integer as quantity
    from public.order_items where order_id = p_order_id and product_variant_id is not null
    group by product_variant_id order by product_variant_id
  loop
    select * into v_variant from public.product_variants where id = v_item.product_variant_id for update;
    if not found then return false; end if;
    if v_variant.stock is not null and v_variant.stock < v_item.quantity then return false; end if;
  end loop;

  for v_item in
    select product_id, sum(quantity)::integer as quantity
    from public.order_items where order_id = p_order_id and product_id is not null
    group by product_id order by product_id
  loop
    update public.products
      set stock = stock - v_item.quantity, updated_at = now()
      where id = v_item.product_id and stock is not null;
  end loop;

  for v_item in
    select product_variant_id, sum(quantity)::integer as quantity
    from public.order_items where order_id = p_order_id and product_variant_id is not null
    group by product_variant_id order by product_variant_id
  loop
    update public.product_variants
      set stock = stock - v_item.quantity, updated_at = now()
      where id = v_item.product_variant_id and stock is not null;
  end loop;
  return true;
end;
$$;
revoke all on function public.try_confirm_order_inventory(uuid) from public, anon, authenticated;

create or replace function public.confirm_store_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.is_store_member(v_order.store_id, array['owner','admin','staff']) then raise exception 'Not authorized'; end if;
  if v_order.status <> 'pending' then raise exception 'Only pending orders can be confirmed'; end if;
  if v_order.payment_method in ('chapa','bank_transfer') and v_order.payment_status <> 'paid' then
    raise exception 'Verify payment before confirming this order';
  end if;
  if not public.try_confirm_order_inventory(p_order_id) then
    raise exception 'Insufficient stock to confirm this order';
  end if;
  update public.orders set status = 'confirmed', fulfillment_issue = null, updated_at = now()
    where id = p_order_id returning * into v_order;
  return jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'status',v_order.status);
end;
$$;
revoke all on function public.confirm_store_order(uuid) from public, anon;
grant execute on function public.confirm_store_order(uuid) to authenticated;

create or replace function public.complete_store_payment(
  p_merchant_reference text,
  p_chapa_reference text,
  p_amount_minor bigint,
  p_currency text,
  p_payment_method text,
  p_service_fee_minor bigint default null,
  p_provider_payload jsonb default '{}'::jsonb,
  p_webhook_body_sha256 text default null,
  p_event_name text default 'payment.success'
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.store_payments%rowtype;
  v_order public.orders%rowtype;
  v_inserted integer;
  v_confirmed boolean := false;
begin
  if p_webhook_body_sha256 is not null then
    if p_webhook_body_sha256 !~ '^[a-f0-9]{64}$' then raise exception 'Invalid webhook digest'; end if;
  end if;
  select * into v_payment from public.store_payments
    where merchant_reference = p_merchant_reference and provider = 'chapa' for update;
  if not found then raise exception 'Payment attempt not found'; end if;

  select * into v_order from public.orders where id = v_payment.order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if p_amount_minor is distinct from v_payment.amount_minor or upper(coalesce(p_currency,'')) <> v_payment.currency then
    raise exception 'Verified payment amount or currency does not match this order';
  end if;
  if coalesce(p_chapa_reference,'') = '' then raise exception 'Chapa reference is required'; end if;
  if v_payment.status = 'paid' then
    return jsonb_build_object('ok',true,'already_paid',true,'order_number',v_order.order_number,'status',v_order.status);
  end if;
  if v_payment.provider_reference is not null and v_payment.provider_reference <> p_chapa_reference then
    raise exception 'Chapa reference does not match the initialized payment';
  end if;

  if p_webhook_body_sha256 is not null then
    insert into public.store_payment_webhook_events(body_sha256,merchant_reference,event_name)
    values (p_webhook_body_sha256,p_merchant_reference,coalesce(p_event_name,'payment.success'))
    on conflict do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 0 then
      return jsonb_build_object('ok',true,'duplicate_webhook',true,'order_number',v_order.order_number);
    end if;
  end if;

  if v_order.payment_status = 'paid' then
    -- A second, separately verified Chapa charge for the same order is retained
    -- in the ledger and flagged. It is not silently lost or treated as a fresh
    -- payment for the order; staff can reconcile/refund the extra charge.
    update public.store_payments
      set status = 'paid', provider_reference = p_chapa_reference,
          payment_method = nullif(left(coalesce(p_payment_method,''),60),''),
          service_fee = case when p_service_fee_minor is null then null else round(p_service_fee_minor::numeric / 100,2) end,
          provider_payload = case when jsonb_typeof(p_provider_payload) = 'object' then p_provider_payload else '{}'::jsonb end,
          verified_at = now(), updated_at = now(),
          failure_reason = 'Additional Chapa payment received for an already-paid order; review and refund if appropriate.'
      where id = v_payment.id;
    update public.orders
      set fulfillment_issue = 'An additional Chapa payment was received for this order. Review the payment ledger and reconcile a refund.',
          updated_at = now()
      where id = v_order.id;
    return jsonb_build_object('ok',true,'duplicate_payment',true,'order_number',v_order.order_number,
      'status',v_order.status,'payment_status','paid');
  end if;

  update public.store_payments
    set status = 'paid', provider_reference = p_chapa_reference,
        payment_method = nullif(left(coalesce(p_payment_method,''),60),''),
        service_fee = case when p_service_fee_minor is null then null else round(p_service_fee_minor::numeric / 100,2) end,
        provider_payload = case when jsonb_typeof(p_provider_payload) = 'object' then p_provider_payload else '{}'::jsonb end,
        verified_at = now(), updated_at = now(), failure_reason = null
    where id = v_payment.id;
  update public.orders
    set payment_status = 'paid', payment_reference = p_chapa_reference, paid_at = now(),
        fulfillment_issue = null, updated_at = now()
    where id = v_order.id;

  if v_order.status = 'pending' then
    v_confirmed := public.try_confirm_order_inventory(v_order.id);
    if v_confirmed then
      update public.orders set status = 'confirmed', fulfillment_issue = null, updated_at = now()
        where id = v_order.id;
    else
      update public.orders set fulfillment_issue = 'Payment received, but stock must be reviewed before fulfillment.', updated_at = now()
        where id = v_order.id;
    end if;
  end if;
  return jsonb_build_object('ok',true,'already_paid',false,'order_number',v_order.order_number,
    'status',case when v_confirmed then 'confirmed' else v_order.status end,'payment_status','paid');
end;
$$;
revoke all on function public.complete_store_payment(text,text,bigint,text,text,bigint,jsonb,text,text)
  from public, anon, authenticated;
grant execute on function public.complete_store_payment(text,text,bigint,text,text,bigint,jsonb,text,text)
  to service_role;

create or replace function public.fail_store_payment(
  p_merchant_reference text,
  p_status text,
  p_reason text,
  p_webhook_body_sha256 text default null,
  p_event_name text default 'payment.failed'
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_payment public.store_payments%rowtype;
  v_order public.orders%rowtype;
  v_inserted integer;
begin
  if p_status not in ('failed','cancelled','expired') then raise exception 'Invalid failed payment state'; end if;
  select * into v_payment from public.store_payments
    where merchant_reference = p_merchant_reference and provider = 'chapa' for update;
  if not found then return false; end if;
  if v_payment.status = 'paid' then return false; end if;
  if p_webhook_body_sha256 is not null then
    if p_webhook_body_sha256 !~ '^[a-f0-9]{64}$' then raise exception 'Invalid webhook digest'; end if;
    insert into public.store_payment_webhook_events(body_sha256,merchant_reference,event_name)
    values (p_webhook_body_sha256,p_merchant_reference,coalesce(p_event_name,'payment.failed'))
    on conflict do nothing;
    get diagnostics v_inserted = row_count;
    if v_inserted = 0 then return true; end if;
  end if;
  update public.store_payments
    set status = p_status, failure_reason = left(coalesce(p_reason,''),300), updated_at = now()
    where id = v_payment.id;
  select * into v_order from public.orders where id = v_payment.order_id for update;
  if v_order.payment_status <> 'paid' and not exists (
    select 1 from public.store_payments p where p.order_id = v_order.id and p.status = 'paid'
  ) then
    update public.orders set payment_status = 'failed', updated_at = now() where id = v_order.id;
  end if;
  return true;
end;
$$;
revoke all on function public.fail_store_payment(text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.fail_store_payment(text,text,text,text,text) to service_role;

create or replace function public.record_manual_store_payment(
  p_order_id uuid,
  p_reference text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_payment public.store_payments%rowtype;
  v_reference text;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.is_store_member(v_order.store_id, array['owner','admin','staff']) then raise exception 'Not authorized'; end if;
  if v_order.payment_method = 'chapa' then raise exception 'Online payments must be verified with Chapa'; end if;
  if v_order.payment_method not in ('pay_at_pickup','cash_on_delivery','bank_transfer') then
    raise exception 'This order does not use a manual payment method';
  end if;
  if v_order.status = 'cancelled' then raise exception 'Cancelled orders cannot be marked paid'; end if;
  if v_order.payment_status = 'paid' then
    return jsonb_build_object('ok',true,'already_paid',true,'order_number',v_order.order_number);
  end if;
  v_reference := 'MAN-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,16));
  insert into public.store_payments(
    store_id,order_id,provider,status,merchant_reference,idempotency_key,
    amount,amount_minor,currency,payment_method,provider_payload,verified_at
  )
  values (
    v_order.store_id,v_order.id,'manual','paid',v_reference,v_reference,
    v_order.total,round(v_order.total * 100)::bigint,v_order.currency,
    v_order.payment_method,
    jsonb_build_object('staff_reference',left(coalesce(p_reference,''),100),'recorded_by',auth.uid()),
    now()
  ) returning * into v_payment;
  update public.orders set payment_status = 'paid', payment_reference = v_reference, paid_at = now(), updated_at = now()
    where id = v_order.id returning * into v_order;
  return jsonb_build_object('ok',true,'already_paid',false,'order_number',v_order.order_number,
    'payment_reference',v_payment.merchant_reference,'payment_status',v_order.payment_status);
end;
$$;
revoke all on function public.record_manual_store_payment(uuid,text) from public, anon;
grant execute on function public.record_manual_store_payment(uuid,text) to authenticated;

-- A paid order cannot be cancelled until a separate refund is reconciled.
alter table public.store_payments drop constraint if exists store_payments_status_check;
alter table public.store_payments add constraint store_payments_status_check
  check (status in ('initiating','pending','paid','failed','cancelled','expired','refunded'));

create or replace function public.mark_store_payment_refund(
  p_merchant_reference text,
  p_status text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $
declare
  v_payment public.store_payments%rowtype;
  v_order public.orders%rowtype;
begin
  if p_status not in ('refunded','failed') then raise exception 'Invalid payment reversal state'; end if;
  select * into v_payment from public.store_payments
    where merchant_reference = p_merchant_reference and provider = 'chapa' for update;
  if not found then return jsonb_build_object('ok',false,'message','Payment not found'); end if;
  if v_payment.status = p_status then
    return jsonb_build_object('ok',true,'already_processed',true,'order_id',v_payment.order_id,'status',v_payment.status);
  end if;
  if v_payment.status <> 'paid' then raise exception 'Only a paid transaction can be refunded or reversed'; end if;
  update public.store_payments set status = p_status,
    failure_reason = left(coalesce(p_reason,''),300), updated_at = now()
    where id = v_payment.id;
  select * into v_order from public.orders where id = v_payment.order_id for update;
  if found then
    if exists (
      select 1 from public.store_payments p
      where p.order_id = v_order.id and p.id <> v_payment.id and p.status = 'paid'
    ) then
      update public.orders set payment_status = 'paid',
        fulfillment_issue = 'One payment was refunded or reversed, but another paid transaction remains. Review the payment ledger.',
        updated_at = now()
        where id = v_order.id;
    else
      update public.orders set payment_status = case when p_status = 'refunded' then 'refunded' else 'failed' end,
        fulfillment_issue = 'Payment was reversed or refunded. Review order fulfillment and inventory.',
        updated_at = now()
        where id = v_order.id;
    end if;
  end if;
  return jsonb_build_object('ok',true,'status',p_status,'order_number',v_order.order_number);
end;
$;
revoke all on function public.mark_store_payment_refund(text,text,text) from public, anon, authenticated;
grant execute on function public.mark_store_payment_refund(text,text,text) to service_role;

create or replace function public.cancel_store_order(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_item record;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.is_store_member(v_order.store_id, array['owner','admin','staff']) then raise exception 'Not authorized'; end if;
  if v_order.payment_status = 'pending' then raise exception 'An online payment is still pending. Verify, expire or fail the payment before cancelling.'; end if;
  if v_order.payment_status = 'paid' then raise exception 'This order is paid. Reconcile a refund before cancelling it.'; end if;
  if v_order.status in ('completed','cancelled') then raise exception 'Order cannot be cancelled from its current state'; end if;

  if v_order.status in ('confirmed','preparing','ready') then
    for v_item in select product_id, product_variant_id, quantity from public.order_items where order_id = p_order_id loop
      if v_item.product_variant_id is not null then
        select * into v_variant from public.product_variants where id = v_item.product_variant_id for update;
        if found and v_variant.stock is not null then
          update public.product_variants set stock = stock + v_item.quantity, updated_at = now() where id = v_variant.id;
        end if;
      end if;
      if v_item.product_id is not null then
        select * into v_product from public.products where id = v_item.product_id for update;
        if found and v_product.stock is not null then
          update public.products set stock = stock + v_item.quantity, updated_at = now() where id = v_product.id;
        end if;
      end if;
    end loop;
  end if;
  update public.orders set status = 'cancelled', updated_at = now() where id = p_order_id returning * into v_order;
  return jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'status',v_order.status);
end;
$$;
revoke all on function public.cancel_store_order(uuid) from public, anon;
grant execute on function public.cancel_store_order(uuid) to authenticated;

comment on table public.store_payments is
  'Server-only payment attempts and reconciliation ledger. Never expose directly to storefront clients.';
comment on table public.store_payment_webhook_events is
  'Server-only Chapa webhook idempotency ledger keyed by authenticated raw-body SHA-256 digest.';
comment on function public.create_store_order_with_tracking(text,jsonb,jsonb,text) is
  'Creates a server-priced order and stores only a hash of the customer tracking code.';

-- Payment-aware order progression. Bank transfer and online payments must be
-- reconciled before confirmation; all methods must be reconciled before completion.
create or replace function public.update_store_order_status(p_order_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_allowed text[];
begin
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'Order not found'; end if;
  if not public.is_store_member(v_order.store_id, array['owner','admin','staff']) then
    raise exception 'Not authorized';
  end if;
  if p_status = 'confirmed' then
    return public.confirm_store_order(p_order_id);
  elsif p_status = 'cancelled' then
    return public.cancel_store_order(p_order_id);
  end if;
  v_allowed := case v_order.status
    when 'confirmed' then array['preparing']
    when 'preparing' then array['ready']
    when 'ready' then array['completed']
    else array[]::text[]
  end;
  if not (p_status = any(v_allowed)) then
    raise exception 'Invalid order status transition from % to %', v_order.status, p_status;
  end if;
  if p_status = 'completed' and v_order.payment_status <> 'paid' then
    raise exception 'Record payment before completing this order';
  end if;
  update public.orders set status = p_status, updated_at = now()
    where id = p_order_id returning * into v_order;
  return jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'status',v_order.status);
end;
$$;
revoke all on function public.update_store_order_status(uuid,text) from public, anon;
grant execute on function public.update_store_order_status(uuid,text) to authenticated;
