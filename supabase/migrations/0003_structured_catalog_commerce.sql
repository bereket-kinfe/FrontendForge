-- Phase 2: persist structured product variants and price customer selections on the server.
-- Apply after 0001_store_platform.sql and 0002_order_permissions.sql.

alter table public.stores
  add column if not exists pickup_enabled boolean not null default true,
  add column if not exists minimum_order_value numeric(12,2) not null default 0 check (minimum_order_value >= 0),
  add column if not exists free_delivery_threshold numeric(12,2) not null default 0 check (free_delivery_threshold >= 0);

alter table public.products
  add column if not exists delivery_eligible boolean not null default true,
  add column if not exists option_groups jsonb not null default '[]'::jsonb
    check (jsonb_typeof(option_groups) = 'array');

create table if not exists public.product_variants (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references public.products(id) on delete cascade,
  variant_key text not null check (variant_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sku text,
  label text not null,
  price numeric(12,2) not null check (price >= 0),
  stock integer check (stock is null or stock >= 0),
  is_active boolean not null default true,
  sort_order integer not null default 0 check (sort_order >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, variant_key),
  unique (product_id, sku)
);
create index if not exists product_variants_product_active_idx
  on public.product_variants(product_id, is_active, sort_order);

-- Existing products receive a standard variant using their current base price and stock.
insert into public.product_variants(product_id, variant_key, sku, label, price, stock, is_active, sort_order)
select p.id, 'standard', case when p.sku is null then null else p.sku || '-STD' end,
  'Standard', p.price, p.stock, p.is_active, 0
from public.products p
where not exists (select 1 from public.product_variants pv where pv.product_id = p.id)
on conflict (product_id, variant_key) do nothing;

alter table public.order_items
  add column if not exists product_variant_id uuid
    references public.product_variants(id) on delete set null,
  add column if not exists selected_option_snapshot jsonb not null default '{}'::jsonb
    check (jsonb_typeof(selected_option_snapshot) = 'object');

alter table public.product_variants enable row level security;
drop policy if exists product_variants_public_read on public.product_variants;
create policy product_variants_public_read on public.product_variants
  for select using (
    is_active = true and exists (
      select 1 from public.products p
      join public.stores s on s.id = p.store_id
      where p.id = product_id and p.is_active = true and s.is_active = true
    )
  );
grant select on public.product_variants to anon, authenticated;
revoke insert, update, delete on public.product_variants from anon, authenticated;
grant select (delivery_eligible, option_groups) on public.products to anon, authenticated;
grant select (pickup_enabled, minimum_order_value, free_delivery_threshold) on public.stores to anon, authenticated;

-- This privileged RPC replaces the variants for one product in a single transaction.
-- The HTTP admin route performs store-membership authorization before calling it.
create or replace function public.replace_store_product_catalog(p_product_id uuid, p_variants jsonb, p_option_groups jsonb, p_delivery_eligible boolean)
returns boolean
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_entry jsonb;
  v_key text;
  v_label text;
  v_sku text;
  v_price numeric(12,2);
  v_stock integer;
  v_enabled boolean;
  v_index integer := 0;
begin
  if jsonb_typeof(p_variants) is distinct from 'array' or jsonb_array_length(p_variants) < 1 or jsonb_array_length(p_variants) > 40 then
    raise exception 'A product must have between 1 and 40 variants';
  end if;
  if jsonb_typeof(p_option_groups) is distinct from 'array' or jsonb_array_length(p_option_groups) > 12 then
    raise exception 'A product can have up to 12 structured option groups';
  end if;
  if not exists (select 1 from public.products where id = p_product_id) then
    raise exception 'Product not found';
  end if;
  update public.products set option_groups = p_option_groups, delivery_eligible = coalesce(p_delivery_eligible, true), updated_at = now()
    where id = p_product_id;

  update public.product_variants set is_active = false, updated_at = now()
    where product_id = p_product_id
      and variant_key not in (select value->>'id' from jsonb_array_elements(p_variants));
  for v_entry in select value from jsonb_array_elements(p_variants) loop
    v_index := v_index + 1;
    v_key := lower(trim(coalesce(v_entry->>'id','')));
    v_label := trim(coalesce(v_entry->>'label',''));
    v_sku := nullif(upper(trim(coalesce(v_entry->>'sku',''))),'');
    if v_key !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_label) < 1 or length(v_label) > 70 then
      raise exception 'Variant % has an invalid ID or label', v_index;
    end if;
    if coalesce(v_entry->>'price','') !~ '^[0-9]+([.][0-9]{1,2})?$' then
      raise exception 'Variant % has an invalid price', v_index;
    end if;
    v_price := (v_entry->>'price')::numeric(12,2);
    if v_price < 0 then raise exception 'Variant price cannot be negative'; end if;
    if v_sku is not null and (length(v_sku) > 48 or v_sku !~ '^[A-Z0-9][A-Z0-9._/-]*$') then
      raise exception 'Variant SKU is invalid';
    end if;
    if nullif(v_entry->>'stock','') is null or v_entry->>'stock' = 'null' then
      v_stock := null;
    elsif (v_entry->>'stock') ~ '^[0-9]{1,10}$' then
      v_stock := (v_entry->>'stock')::integer;
    else
      raise exception 'Variant stock must be a non-negative whole number or null';
    end if;
    v_enabled := coalesce((v_entry->>'enabled')::boolean, true);
    insert into public.product_variants(product_id, variant_key, sku, label, price, stock, is_active, sort_order)
    values (p_product_id, v_key, v_sku, v_label, v_price, v_stock, v_enabled, v_index - 1)
    on conflict (product_id, variant_key) do update set
      sku = excluded.sku, label = excluded.label, price = excluded.price,
      stock = excluded.stock, is_active = excluded.is_active,
      sort_order = excluded.sort_order, updated_at = now();
  end loop;
  return true;
end;
$$;
revoke all on function public.replace_store_product_catalog(uuid,jsonb,jsonb,boolean) from public, anon, authenticated;
grant execute on function public.replace_store_product_catalog(uuid,jsonb,jsonb,boolean) to service_role;

-- Replace the original product-price-only checkout. Variant and option prices are
-- read from database rows/JSON; payload prices and totals are never accepted.
create or replace function public.create_store_order(p_store_slug text, p_customer jsonb, p_items jsonb)
returns jsonb
language plpgsql security definer
set search_path = public, pg_temp
as $$
declare
  v_store public.stores%rowtype;
  v_line jsonb;
  v_product public.products%rowtype;
  v_variant public.product_variants%rowtype;
  v_has_variant boolean;
  v_variant_key text;
  v_qty integer;
  v_subtotal numeric(12,2) := 0;
  v_delivery numeric(12,2) := 0;
  v_fulfillment text;
  v_unit_price numeric(12,2);
  v_product_counts jsonb := '{}'::jsonb;
  v_variant_counts jsonb := '{}'::jsonb;
  v_requested_quantity integer;
  v_selected_options jsonb;
  v_group jsonb;
  v_value jsonb;
  v_selected_item jsonb;
  v_candidate jsonb;
  v_group_snapshot jsonb;
  v_option_snapshot jsonb := '{}'::jsonb;
  v_selected jsonb;
  v_key text;
  v_found boolean;
  v_option_count integer;
  v_line_count integer := 0;
  v_order_lines jsonb := '[]'::jsonb;
  v_order public.orders%rowtype;
begin
  select * into v_store from public.stores where slug = p_store_slug and is_active = true;
  if not found then raise exception 'Store not found or inactive'; end if;

  if jsonb_typeof(p_customer) is distinct from 'object' then raise exception 'Customer details must be an object'; end if;
  if coalesce(length(trim(p_customer->>'name')),0) not between 2 and 120
     or coalesce(length(trim(p_customer->>'phone')),0) not between 5 and 40 then
    raise exception 'Customer name and phone are required';
  end if;
  if length(coalesce(p_customer->>'email','')) > 254
     or length(coalesce(p_customer->>'address','')) > 500
     or length(coalesce(p_customer->>'notes','')) > 1000 then
    raise exception 'Customer details exceed the allowed length';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then raise exception 'Order items must be an array'; end if;
  if jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 40 then
    raise exception 'Order must contain between 1 and 40 items';
  end if;

  v_fulfillment := case when p_customer->>'fulfillment' = 'delivery' then 'delivery' else 'pickup' end;
  if v_fulfillment = 'delivery' then
    if not v_store.delivery_enabled then raise exception 'Delivery is not available for this store'; end if;
    if coalesce(trim(p_customer->>'address'),'') = '' then raise exception 'Delivery address is required'; end if;
  elsif not v_store.pickup_enabled then
    raise exception 'Pickup is not available for this store';
  end if;

  for v_line in select value from jsonb_array_elements(p_items) loop
    v_line_count := v_line_count + 1;
    if jsonb_typeof(v_line) is distinct from 'object'
       or coalesce(v_line->>'product_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
       or coalesce(v_line->>'quantity','') !~ '^[0-9]{1,2}$' then
      raise exception 'An order item contains an invalid product or quantity';
    end if;
    v_qty := (v_line->>'quantity')::integer;
    if v_qty < 1 or v_qty > 99 then raise exception 'Item quantity must be between 1 and 99'; end if;
    v_selected_options := coalesce(v_line->'options','{}'::jsonb);
    v_option_snapshot := '{}'::jsonb;
    if jsonb_typeof(v_selected_options) is distinct from 'object' then raise exception 'Product options must be an object'; end if;

    select * into v_product from public.products
      where id = (v_line->>'product_id')::uuid and store_id = v_store.id and is_active = true
      for update;
    if not found then raise exception 'An item is unavailable'; end if;
    if v_fulfillment = 'delivery' and not v_product.delivery_eligible then
      raise exception 'Delivery is not available for %', v_product.name;
    end if;

    v_variant := null;
    v_has_variant := false;
    v_variant_key := nullif(lower(trim(coalesce(v_line->>'variant_key',''))),'');
    if v_variant_key is not null then
      select * into v_variant from public.product_variants
        where product_id = v_product.id and variant_key = v_variant_key and is_active = true
        for update;
      v_has_variant := found;
      if not v_has_variant then raise exception 'The selected variant for % is unavailable', v_product.name; end if;
    else
      select count(*) into v_option_count from public.product_variants
        where product_id = v_product.id and is_active = true;
      if v_option_count = 1 then
        select * into v_variant from public.product_variants
          where product_id = v_product.id and is_active = true
          order by sort_order limit 1 for update;
        v_has_variant := found;
      elsif v_option_count > 1 then
        raise exception 'Choose an available variant for %', v_product.name;
      end if;
    end if;

    v_unit_price := coalesce(v_variant.price, v_product.price);
    -- Count repeated lines in this same cart, and enforce both variant and
    -- product-wide limits before creating the pending order.
    if v_product.stock is not null then
      v_requested_quantity := coalesce((v_product_counts ->> (v_product.id::text))::integer, 0) + v_qty;
      v_product_counts := jsonb_set(v_product_counts, array[(v_product.id::text)], to_jsonb(v_requested_quantity), true);
      if v_product.stock < v_requested_quantity then
        raise exception 'Insufficient stock for %', v_product.name;
      end if;
    end if;
    if v_has_variant and v_variant.stock is not null then
      v_requested_quantity := coalesce((v_variant_counts ->> (v_variant.id::text))::integer, 0) + v_qty;
      v_variant_counts := jsonb_set(v_variant_counts, array[(v_variant.id::text)], to_jsonb(v_requested_quantity), true);
      if v_variant.stock < v_requested_quantity then
        raise exception 'Insufficient stock for variant %', v_variant.label;
      end if;
    end if;

    for v_key in select jsonb_object_keys(v_selected_options) loop
      if not exists (
        select 1 from jsonb_array_elements(coalesce(v_product.option_groups,'[]'::jsonb)) as option_group(value)
        where option_group.value->>'id' = v_key
      ) then
        raise exception 'An option group for % is no longer available', v_product.name;
      end if;
    end loop;

    for v_group in select value from jsonb_array_elements(coalesce(v_product.option_groups,'[]'::jsonb)) loop
      v_selected := v_selected_options -> (v_group->>'id');
      v_option_count := 0;
      v_group_snapshot := '[]'::jsonb;
      if coalesce(v_group->>'selection','multiple') = 'single' then
        if v_selected is null or v_selected = 'null'::jsonb then
          if coalesce((v_group->>'required')::boolean,false) then raise exception 'Choose an option for %: %', v_product.name, v_group->>'name'; end if;
        else
          if jsonb_typeof(v_selected) <> 'string' then raise exception 'Choose one value for option group %', v_group->>'name'; end if;
          v_found := false;
          for v_value in select value from jsonb_array_elements(coalesce(v_group->'values','[]'::jsonb)) loop
            if v_value->>'id' = (v_selected #>> '{}') then
              v_found := true;
              v_unit_price := v_unit_price + coalesce((v_value->>'price')::numeric,0);
              v_group_snapshot := v_group_snapshot || jsonb_build_array(jsonb_build_object(
                'id', v_value->>'id', 'label', v_value->>'label', 'price', coalesce((v_value->>'price')::numeric,0)
              ));
              v_option_count := 1;
            end if;
          end loop;
          if not v_found then raise exception 'An option for % is unavailable', v_product.name; end if;
        end if;
      else
        if v_selected is null or v_selected = 'null'::jsonb then
          if coalesce((v_group->>'required')::boolean,false) then raise exception 'Choose at least one option for %: %', v_product.name, v_group->>'name'; end if;
        else
          if jsonb_typeof(v_selected) <> 'array' or jsonb_array_length(v_selected) > 30 then raise exception 'Choose a valid list of options for %', v_product.name; end if;
          for v_selected_item in select value from jsonb_array_elements(v_selected) loop
            if jsonb_typeof(v_selected_item) <> 'string' then raise exception 'An option selection is invalid'; end if;
            if (select count(*) from jsonb_array_elements(v_selected) selected(value) where selected.value = v_selected_item) > 1 then
              raise exception 'An option value cannot be selected more than once';
            end if;
            v_found := false;
            for v_candidate in select value from jsonb_array_elements(coalesce(v_group->'values','[]'::jsonb)) loop
              if v_candidate->>'id' = (v_selected_item #>> '{}') then
                v_found := true;
                v_unit_price := v_unit_price + coalesce((v_candidate->>'price')::numeric,0);
                v_group_snapshot := v_group_snapshot || jsonb_build_array(jsonb_build_object(
                  'id', v_candidate->>'id', 'label', v_candidate->>'label', 'price', coalesce((v_candidate->>'price')::numeric,0)
                ));
                v_option_count := v_option_count + 1;
              end if;
            end loop;
            if not v_found then raise exception 'An option for % is unavailable', v_product.name; end if;
          end loop;
          if coalesce((v_group->>'required')::boolean,false) and v_option_count = 0 then
            raise exception 'Choose at least one option for %: %', v_product.name, v_group->>'name';
          end if;
        end if;
      end if;
      if v_option_count > 0 then
        v_option_snapshot := v_option_snapshot || jsonb_build_object(
          v_group->>'id',
          jsonb_build_object('name', v_group->>'name', 'values', v_group_snapshot)
        );
      end if;
    end loop;

    v_subtotal := v_subtotal + (v_unit_price * v_qty);
    v_order_lines := v_order_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'product_variant_id', case when v_has_variant then v_variant.id else null end,
      'product_snapshot', jsonb_build_object(
        'name',v_product.name,'slug',v_product.slug,'sku',case when v_has_variant then v_variant.sku else v_product.sku end,
        'category',v_product.category,'variant_key',case when v_has_variant then v_variant.variant_key else null end,
        'variant_label',case when v_has_variant then v_variant.label else null end,
        'unit_price',v_unit_price
      ),
      'selected_options',v_selected_options,
      'selected_option_snapshot',v_option_snapshot,
      'unit_price',v_unit_price,
      'quantity',v_qty,
      'line_total',v_unit_price * v_qty
    ));
  end loop;

  if v_subtotal < v_store.minimum_order_value then
    raise exception 'The minimum order value is % %', v_store.currency, v_store.minimum_order_value;
  end if;
  if v_fulfillment = 'delivery' then
    v_delivery := case
      when v_store.free_delivery_threshold > 0 and v_subtotal >= v_store.free_delivery_threshold then 0
      else v_store.delivery_fee
    end;
  end if;

  insert into public.orders(store_id, order_number, customer_name, customer_phone, customer_email, fulfillment, delivery_address, customer_notes, currency, subtotal, delivery_fee, total)
  values (v_store.id, upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)), trim(p_customer->>'name'), trim(p_customer->>'phone'), nullif(trim(p_customer->>'email'),''), v_fulfillment, nullif(trim(p_customer->>'address'),''), nullif(trim(p_customer->>'notes'),''), v_store.currency, v_subtotal, v_delivery, v_subtotal + v_delivery)
  returning * into v_order;

  insert into public.order_items(order_id, product_id, product_variant_id, product_snapshot, selected_options, selected_option_snapshot, unit_price, quantity, line_total)
  select v_order.id, (line->>'product_id')::uuid, nullif(line->>'product_variant_id','')::uuid,
    line->'product_snapshot', line->'selected_options', line->'selected_option_snapshot', (line->>'unit_price')::numeric,
    (line->>'quantity')::integer, (line->>'line_total')::numeric
  from jsonb_array_elements(v_order_lines) line;

  return jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'status',v_order.status,
    'currency',v_order.currency,'subtotal',v_order.subtotal,'delivery_fee',v_order.delivery_fee,'total',v_order.total);
end;
$$;
revoke all on function public.create_store_order(text,jsonb,jsonb) from public;
grant execute on function public.create_store_order(text,jsonb,jsonb) to anon, authenticated;

-- Variant-specific inventory is decremented/restored using the same atomic order transition.
create or replace function public.confirm_store_order(p_order_id uuid)
returns jsonb
language plpgsql security definer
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
  if v_order.status <> 'pending' then raise exception 'Only pending orders can be confirmed'; end if;

  for v_item in select product_id, product_variant_id, quantity from public.order_items where order_id = p_order_id loop
    if v_item.product_variant_id is not null then
      select * into v_variant from public.product_variants where id = v_item.product_variant_id for update;
      if found then
        if v_variant.stock is not null then
          if v_variant.stock < v_item.quantity then raise exception 'Insufficient variant stock for %', v_variant.label; end if;
          update public.product_variants set stock = stock - v_item.quantity, updated_at = now() where id = v_variant.id;
        end if;
        -- Keep the product-level count as an optional global inventory cap.
        select * into v_product from public.products where id = v_item.product_id for update;
        if found and v_product.stock is not null then
          if v_product.stock < v_item.quantity then raise exception 'Insufficient stock for %', v_product.name; end if;
          update public.products set stock = stock - v_item.quantity, updated_at = now() where id = v_product.id;
        end if;
      end if;
    elsif v_item.product_id is not null then
      select * into v_product from public.products where id = v_item.product_id for update;
      if found and v_product.stock is not null then
        if v_product.stock < v_item.quantity then raise exception 'Insufficient stock for %', v_product.name; end if;
        update public.products set stock = stock - v_item.quantity, updated_at = now() where id = v_product.id;
      end if;
    end if;
  end loop;
  update public.orders set status = 'confirmed', updated_at = now() where id = p_order_id returning * into v_order;
  return jsonb_build_object('id',v_order.id,'order_number',v_order.order_number,'status',v_order.status);
end;
$$;
revoke all on function public.confirm_store_order(uuid) from public;
grant execute on function public.confirm_store_order(uuid) to authenticated;

create or replace function public.cancel_store_order(p_order_id uuid)
returns jsonb
language plpgsql security definer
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
  if v_order.status in ('completed','cancelled') then raise exception 'Order cannot be cancelled from its current state'; end if;

  if v_order.status in ('confirmed','preparing','ready') then
    for v_item in select product_id, product_variant_id, quantity from public.order_items where order_id = p_order_id loop
      if v_item.product_variant_id is not null then
        select * into v_variant from public.product_variants where id = v_item.product_variant_id for update;
        if found then
          if v_variant.stock is not null then
            update public.product_variants set stock = stock + v_item.quantity, updated_at = now() where id = v_variant.id;
          end if;
          select * into v_product from public.products where id = v_item.product_id for update;
          if found and v_product.stock is not null then
            update public.products set stock = stock + v_item.quantity, updated_at = now() where id = v_product.id;
          end if;
        end if;
      elsif v_item.product_id is not null then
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
revoke all on function public.cancel_store_order(uuid) from public;
grant execute on function public.cancel_store_order(uuid) to authenticated;
