import fs from "node:fs/promises";

const base = new URL("../supabase/migrations/", import.meta.url);
const files = [
  "0001_store_platform.sql",
  "0002_order_permissions.sql",
  "0003_structured_catalog_commerce.sql",
  "0004_atomic_catalog_updates.sql",
  "0005_payment_tracking.sql"
];
const migrations = await Promise.all(files.map((file) => fs.readFile(new URL(file, base), "utf8")));
const content = migrations.join("\n");
const latestMigration = migrations.at(-1);

const required = [
  "create table if not exists public.stores",
  "create table if not exists public.store_members",
  "create table if not exists public.products",
  "create table if not exists public.orders",
  "create table if not exists public.order_items",
  "enable row level security",
  "create_store_order",
  "confirm_store_order",
  "cancel_store_order",
  "update_store_order_status",
  "revoke insert, update, delete on public.orders from anon, authenticated",
  "grant execute on function public.update_store_order_status(uuid,text) to authenticated",
  "create table if not exists public.product_variants",
  "replace_store_product_catalog",
  "update_store_product_catalog",
  "ensure_order_item_variant_is_active",
  "order_items_require_active_variant",
  "minimum_order_value",
  "free_delivery_threshold",
  "product_variant_id",
  "variant_key",
  "option_groups",
  "selected_option_snapshot",
  "v_product_counts",
  "v_variant_counts",
  "create table if not exists public.store_payments",
  "create table if not exists public.store_payment_webhook_events",
  "alter table public.store_payments enable row level security",
  "revoke all on public.store_payments from public, anon, authenticated",
  "grant all on public.store_payments to service_role",
  "create_store_order_with_tracking",
  "grant execute on function public.create_store_order_with_tracking(text,jsonb,jsonb,text) to service_role",
  "tracking_token_hash",
  "reserve_store_payment",
  "complete_store_payment",
  "record_manual_store_payment",
  "mark_store_payment_refund",
  "try_confirm_order_inventory"
];
const missing = required.filter((fragment) => !content.toLowerCase().includes(fragment.toLowerCase()));

const uniqueFunctions = [
  "confirm_store_order",
  "complete_store_payment",
  "record_manual_store_payment",
  "mark_store_payment_refund",
  "update_store_order_status"
];
const duplicateFunctions = uniqueFunctions.filter((name) => {
  const matches = latestMigration.match(new RegExp("create\\s+or\\s+replace\\s+function\\s+public\\." + name + "\\b", "gi")) || [];
  return matches.length !== 1;
});

if (missing.length || duplicateFunctions.length) {
  console.error("Supabase migration check failed:", [
    ...missing.map((item) => "missing: " + item),
    ...duplicateFunctions.map((item) => "missing or duplicated payment RPC: " + item)
  ].join(", "));
  process.exit(1);
}

console.log(`Supabase migration structure check passed (${required.length} requirements across ${files.length} migrations; payment RPC uniqueness verified).`);
