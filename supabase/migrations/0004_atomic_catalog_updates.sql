-- Phase 2 hardening: atomic product/catalog updates and strict variant availability.
-- Apply after 0001_store_platform.sql, 0002_order_permissions.sql and
-- 0003_structured_catalog_commerce.sql.

-- Keep product fields and their structured catalog in one database transaction.
-- The API performs role/membership authorization before invoking this service-role
-- RPC; this function independently constrains the product to the supplied store.
create or replace function public.update_store_product_catalog(
  p_product_id uuid,
  p_store_id uuid,
  p_product_updates jsonb,
  p_variants jsonb,
  p_option_groups jsonb,
  p_delivery_eligible boolean
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_product public.products%rowtype;
  v_stock numeric;
begin
  if p_product_updates is null or jsonb_typeof(p_product_updates) is distinct from 'object' then
    raise exception 'Product updates must be a JSON object';
  end if;

  if exists (
    select 1
    from jsonb_object_keys(p_product_updates) as keys(update_key)
    where keys.update_key not in (
      'name','description','category','sku','image_url',
      'price','stock','is_active','images'
    )
  ) then
    raise exception 'Product updates contain an unsupported field';
  end if;

  select * into v_product
  from public.products
  where id = p_product_id and store_id = p_store_id
  for update;
  if not found then
    raise exception 'Product not found in this store';
  end if;

  if p_product_updates ? 'name' and (
    jsonb_typeof(p_product_updates->'name') is distinct from 'string'
    or length(trim(p_product_updates->>'name')) not between 2 and 120
  ) then
    raise exception 'Product name must contain between 2 and 120 characters';
  end if;
  if p_product_updates ? 'description' and (
    jsonb_typeof(p_product_updates->'description') is distinct from 'string'
    or length(p_product_updates->>'description') > 2000
  ) then
    raise exception 'Product description is invalid';
  end if;
  if p_product_updates ? 'category' and (
    jsonb_typeof(p_product_updates->'category') is distinct from 'string'
    or length(trim(p_product_updates->>'category')) > 80
  ) then
    raise exception 'Product category is invalid';
  end if;
  if p_product_updates ? 'sku' and p_product_updates->'sku' <> 'null'::jsonb and (
    jsonb_typeof(p_product_updates->'sku') is distinct from 'string'
    or length(p_product_updates->>'sku') > 48
  ) then
    raise exception 'Product SKU is invalid';
  end if;
  if p_product_updates ? 'image_url' and
     jsonb_typeof(p_product_updates->'image_url') not in ('string','null') then
    raise exception 'Product image URL is invalid';
  end if;
  if p_product_updates ? 'price' then
    if coalesce(p_product_updates->>'price','') !~ '^[0-9]+([.][0-9]{1,2})?$' then
      raise exception 'Product price must be a non-negative amount with up to two decimal places';
    end if;
  end if;
  if p_product_updates ? 'stock' then
    if jsonb_typeof(p_product_updates->'stock') <> 'null' then
      if coalesce(p_product_updates->>'stock','') !~ '^[0-9]{1,10}$' then
        raise exception 'Product stock must be a non-negative whole number or null';
      end if;
      v_stock := (p_product_updates->>'stock')::numeric;
      if v_stock > 2000000000 then
        raise exception 'Product stock exceeds the supported limit';
      end if;
    end if;
  end if;
  if p_product_updates ? 'is_active' and
     jsonb_typeof(p_product_updates->'is_active') is distinct from 'boolean' then
    raise exception 'Product active state must be true or false';
  end if;
  if p_product_updates ? 'images' and
     jsonb_typeof(p_product_updates->'images') is distinct from 'array' then
    raise exception 'Product images must be a JSON array';
  end if;

  update public.products
  set
    name = case when p_product_updates ? 'name' then p_product_updates->>'name' else name end,
    description = case when p_product_updates ? 'description' then p_product_updates->>'description' else description end,
    category = case when p_product_updates ? 'category' then coalesce(nullif(trim(p_product_updates->>'category'),''),'Featured') else category end,
    sku = case when p_product_updates ? 'sku' then nullif(upper(trim(p_product_updates->>'sku')),'') else sku end,
    image_url = case when p_product_updates ? 'image_url' then nullif(p_product_updates->>'image_url','') else image_url end,
    price = case when p_product_updates ? 'price' then (p_product_updates->>'price')::numeric(12,2) else price end,
    stock = case when p_product_updates ? 'stock'
      then case when jsonb_typeof(p_product_updates->'stock') = 'null' then null else (p_product_updates->>'stock')::integer end
      else stock end,
    is_active = case when p_product_updates ? 'is_active' then (p_product_updates->>'is_active')::boolean else is_active end,
    images = case when p_product_updates ? 'images' then p_product_updates->'images' else images end,
    updated_at = now()
  where id = p_product_id and store_id = p_store_id;

  -- This call and the parent-row update commit or roll back together.
  perform public.replace_store_product_catalog(
    p_product_id, p_variants, p_option_groups, p_delivery_eligible
  );
  return true;
end;
$$;

revoke all on function public.update_store_product_catalog(uuid,uuid,jsonb,jsonb,jsonb,boolean)
  from public, anon, authenticated;
grant execute on function public.update_store_product_catalog(uuid,uuid,jsonb,jsonb,jsonb,boolean)
  to service_role;

-- Enforce the variant/product relationship on every inserted order item, not
-- only through the HTTP route. This also blocks an omitted variant when all
-- configured variants have been disabled.
create or replace function public.ensure_order_item_variant_is_active()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_has_variants boolean;
  v_variant_active boolean;
begin
  if new.product_id is null then
    return new;
  end if;

  select exists (
    select 1 from public.product_variants
    where product_id = new.product_id
  ) into v_has_variants;

  if new.product_variant_id is null then
    if v_has_variants then
      raise exception 'Choose an available variant for this product';
    end if;
    return new;
  end if;

  select is_active into v_variant_active
  from public.product_variants
  where id = new.product_variant_id
    and product_id = new.product_id
  for update;

  if not found or v_variant_active is distinct from true then
    raise exception 'The selected product variant is unavailable or does not belong to this product';
  end if;

  return new;
end;
$$;

drop trigger if exists order_items_require_active_variant on public.order_items;
create trigger order_items_require_active_variant
before insert on public.order_items
for each row execute function public.ensure_order_item_variant_is_active();

comment on function public.update_store_product_catalog(uuid,uuid,jsonb,jsonb,jsonb,boolean)
  is 'Atomically updates allowed product fields and its structured variants/options after server-side store authorization.';
comment on function public.ensure_order_item_variant_is_active()
  is 'Rejects order lines with missing, disabled or cross-product variants when a product has a configured variant catalog.';
