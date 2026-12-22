import test from "node:test";
import assert from "node:assert/strict";
import { isAllowedRequestOrigin } from "../src/lib/server/origin.mjs";
import { isLocalForgeRequest } from "../src/lib/forge/local-only.mjs";
import { normalizePublicOrderPayload } from "../src/lib/server/order-validation.mjs";

const originalNodeEnv = process.env.NODE_ENV;

function request(url, { host, origin } = {}) {
  const headers = new Headers();
  if (host) headers.set("host", host);
  if (origin) headers.set("origin", origin);
  return { url, headers };
}

test("local Forge filesystem routes require loopback hosts and an explicit production QA opt-in", () => {
  const originalPreviewFlag = process.env.FORGE_LOCAL_PREVIEW;
  try {
    process.env.NODE_ENV = "development";
    delete process.env.FORGE_LOCAL_PREVIEW;
    assert.equal(isLocalForgeRequest(request("http://localhost:3000", { host: "localhost:3000", origin: "http://localhost:3000" })), true);
    assert.equal(isLocalForgeRequest(request("http://127.0.0.1:3000", { host: "127.0.0.1:3000" })), true);
    assert.equal(isLocalForgeRequest(request("https://example.com", { host: "example.com" })), false);
    assert.equal(isLocalForgeRequest(request("http://localhost:3000", { host: "localhost:3000", origin: "https://evil.example" })), false);

    process.env.NODE_ENV = "production";
    assert.equal(isLocalForgeRequest(request("http://localhost:3000", { host: "localhost:3000" })), false);
    process.env.FORGE_LOCAL_PREVIEW = "1";
    assert.equal(isLocalForgeRequest(request("http://localhost:3000", { host: "localhost:3000" })), true);
    assert.equal(isLocalForgeRequest(request("https://example.com", { host: "example.com" })), false);
    assert.equal(isLocalForgeRequest(request("http://localhost:3000", { host: "localhost:3000", origin: "https://evil.example" })), false);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = originalNodeEnv;
    if (originalPreviewFlag === undefined) delete process.env.FORGE_LOCAL_PREVIEW; else process.env.FORGE_LOCAL_PREVIEW = originalPreviewFlag;
  }
});

test("admin/storefront mutations require an approved same origin", () => {
  const previous = process.env.PUBLIC_SITE_ORIGINS;
  delete process.env.PUBLIC_SITE_ORIGINS;
  assert.equal(isAllowedRequestOrigin(request("https://shop.example/api/orders", { origin: "https://shop.example" })), true);
  assert.equal(isAllowedRequestOrigin(request("https://shop.example/api/orders", { origin: "https://evil.example" })), false);
  assert.equal(isAllowedRequestOrigin(request("https://shop.example/api/orders")), false);
  process.env.PUBLIC_SITE_ORIGINS = "https://www.shop.example,https://admin.shop.example";
  assert.equal(isAllowedRequestOrigin(request("https://shop.example/api/orders", { origin: "https://admin.shop.example" })), true);
  if (previous === undefined) delete process.env.PUBLIC_SITE_ORIGINS; else process.env.PUBLIC_SITE_ORIGINS = previous;
});

test("public order payload normalizes valid details and ignores browser totals", () => {
  const result = normalizePublicOrderPayload({
    customer: { name: "  Demo Customer ", phone: "+251 911 000 000", email: "demo@example.com", fulfillment: "pickup" },
    items: [{ product_id: "123e4567-e89b-42d3-a456-426614174000", quantity: 2, options: { material: "Oak" }, price: 0.01 }],
    total: 0.01
  });
  assert.equal(result.ok, true);
  assert.equal(result.customer.name, "Demo Customer");
  assert.deepEqual(result.items, [{ product_id: "123e4567-e89b-42d3-a456-426614174000", quantity: 2, options: { material: "Oak" } }]);
  assert.equal("total" in result, false);
});

test("public order validation rejects missing customer, unsafe email and invalid quantities", () => {
  const validId = "123e4567-e89b-42d3-a456-426614174000";
  assert.equal(normalizePublicOrderPayload({ customer: {}, items: [{ product_id: validId, quantity: 1 }] }).ok, false);
  assert.equal(normalizePublicOrderPayload({ customer: { name: "Test Person", phone: "12345", email: "not-email" }, items: [{ product_id: validId, quantity: 1 }] }).error, "Enter a valid email address.");
  assert.equal(normalizePublicOrderPayload({ customer: { name: "Test Person", phone: "12345" }, items: [{ product_id: validId, quantity: 100 }] }).ok, false);
  assert.equal(normalizePublicOrderPayload({ customer: { name: "Test Person", phone: "12345" }, items: [{ product_id: "not-a-uuid", quantity: 1 }] }).ok, false);
});

test("delivery checkout requires an address and caps order length", () => {
  const validId = "123e4567-e89b-42d3-a456-426614174000";
  const base = { customer: { name: "Demo Customer", phone: "12345", fulfillment: "delivery" }, items: [{ product_id: validId, quantity: 1 }] };
  assert.equal(normalizePublicOrderPayload(base).error, "A delivery address is required.");
  assert.equal(normalizePublicOrderPayload({ customer: { name: "Demo Customer", phone: "12345" }, items: Array.from({ length: 41 }, () => ({ product_id: validId, quantity: 1 })) }).ok, false);
});

test("product asset URLs allow local paths and safe HTTP URLs only", async () => {
  const { normalizeSafeAssetUrl, normalizeSafeAssetList } = await import("../src/lib/server/safe-assets.mjs");
  assert.equal(normalizeSafeAssetUrl("/images/chair.webp"), "/images/chair.webp");
  assert.match(normalizeSafeAssetUrl("https://cdn.example.com/chair.webp"), /^https:\/\//);
  assert.equal(normalizeSafeAssetUrl("//evil.example/chair.webp"), "");
  assert.equal(normalizeSafeAssetUrl("javascript:alert(1)"), "");
  assert.equal(normalizeSafeAssetUrl("https://user:pass@example.com/image.png"), "");
  assert.deepEqual(normalizeSafeAssetList(["/a.webp", "https://cdn.example.com/b.webp"]), ["/a.webp", "https://cdn.example.com/b.webp"]);
  assert.equal(normalizeSafeAssetList(["/a.webp", "javascript:alert(1)"]), null);
});

test("database migrations expose public catalog but protect orders and define stock-aware workflows", async () => {
  const fs = await import("node:fs/promises");
  const migration1 = await fs.readFile(new URL("../supabase/migrations/0001_store_platform.sql", import.meta.url), "utf8");
  const migration2 = await fs.readFile(new URL("../supabase/migrations/0002_order_permissions.sql", import.meta.url), "utf8");
  const migration3 = await fs.readFile(new URL("../supabase/migrations/0003_structured_catalog_commerce.sql", import.meta.url), "utf8");
  const migration4 = await fs.readFile(new URL("../supabase/migrations/0004_atomic_catalog_updates.sql", import.meta.url), "utf8");
  assert.match(migration1, /create or replace function public\.create_store_order/);
  assert.match(migration1, /v_product\.price \* v_qty/);
  assert.match(migration1, /v_product\.stock < v_qty/);
  assert.match(migration1, /enable row level security/);
  assert.match(migration2, /revoke insert, update, delete on public\.orders from anon, authenticated/i);
  assert.match(migration2, /create or replace function public\.update_store_order_status/);
  assert.match(migration2, /grant execute on function public\.update_store_order_status\(uuid,text\) to authenticated/i);
  assert.match(migration3, /create table if not exists public\.product_variants/i);
  assert.match(migration3, /replace_store_product_catalog/i);
  assert.match(migration3, /v_variant\.price/);
  assert.match(migration3, /v_store\.minimum_order_value/);
  assert.match(migration3, /v_store\.free_delivery_threshold/);
  assert.match(migration3, /v_product\.delivery_eligible/);
  assert.match(migration3, /product_variant_id/);
  assert.match(migration3, /selected_option_snapshot/);
  assert.match(migration3, /v_product_counts/);
  assert.match(migration3, /v_variant_counts/);
  assert.match(migration4, /create or replace function public\.update_store_product_catalog/i);
  assert.match(migration4, /perform public\.replace_store_product_catalog/i);
  assert.match(migration4, /create trigger order_items_require_active_variant/i);
  assert.match(migration4, /choose an available variant/i);
  assert.match(migration4, /for update/i);
  assert.ok(migration4.includes("jsonb_object_keys(p_product_updates) as keys(update_key)"));
});

test("public order validation accepts a safe variant key and structured option selections but ignores prices", () => {
  const validId = "123e4567-e89b-42d3-a456-426614174000";
  const result = normalizePublicOrderPayload({
    customer: { name: "Demo Customer", phone: "12345" },
    items: [{
      product_id: validId, variant_key: "natural-oak", quantity: 2,
      options: { finish: "matte", extras: ["gift-wrap", "engraving"] },
      unit_price: 0.01, line_total: 0.02
    }],
    total: 0.02
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.items, [{
    product_id: validId, quantity: 2, options: { finish: "matte", extras: ["gift-wrap", "engraving"] }, variant_key: "natural-oak"
  }]);
  assert.equal("total" in result, false);
  assert.equal(normalizePublicOrderPayload({
    customer: { name: "Demo Customer", phone: "12345" },
    items: [{ product_id: validId, variant_key: "../bad", quantity: 1 }]
  }).ok, false);
  assert.equal(normalizePublicOrderPayload({
    customer: { name: "Demo Customer", phone: "12345" },
    items: [{ product_id: validId, quantity: 1, options: { finish: { price: 0 } } }]
  }).ok, false);
});

test("admin product API preserves inactive variants so catalog edits cannot silently recreate a default variant", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../src/app/api/admin/products/route.js", import.meta.url), "utf8");
  assert.ok(route.includes("return json({ ok: true, products: products || [] });"));
  assert.ok(!route.includes("product_variants: (product.product_variants || []).filter"));
  assert.ok(!route.includes("saved.product_variants = (saved.product_variants || []).filter"));
  assert.ok(!route.includes("existing.product_variants = (existing.product_variants || []).filter"));
  assert.ok(route.includes("existingVariantPayload(existing.product_variants || [])"));
});

test("admin product API persists catalog and core product edits through one atomic database RPC", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../src/app/api/admin/products/route.js", import.meta.url), "utf8");
  assert.match(route, /catalogChanged = .*"sku"/);
  assert.match(route, /update_store_product_catalog/);
  assert.ok(route.includes("p_product_updates: productUpdates"));
  assert.ok(route.includes("p_store_id: access.store.id"));
  assert.match(route, /updatedRows = await supabaseRequest/);
  const rpcIndex = route.indexOf("/rest/v1/rpc/update_store_product_catalog");
  const restPatchIndex = route.indexOf('method: "PATCH"');
  assert.ok(rpcIndex >= 0 && restPatchIndex > rpcIndex);
});

test("admin product API writes normalized variants, option groups and delivery eligibility", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../src/app/api/admin/products/route.js", import.meta.url), "utf8");
  assert.match(route, /replace_store_product_catalog/);
  assert.match(route, /p_variants:\s*variantPayload\(catalog\.variants\)/);
  assert.match(route, /p_option_groups:\s*catalog\.options/);
  assert.match(route, /p_delivery_eligible:\s*deliveryEligible/);
  assert.match(route, /product_variants\(id,variant_key,sku,label,price,stock,is_active,sort_order\)/);
});

test("admin store API exposes pickup, minimum order and free delivery settings", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../src/app/api/admin/store/route.js", import.meta.url), "utf8");
  for (const field of ["pickup_enabled", "minimum_order_value", "free_delivery_threshold"]) assert.ok(route.includes(field));
});

test("store admin exposes the structured catalog and fulfillment rule controls", async () => {
  const fs = await import("node:fs/promises");
  const workspace = await fs.readFile(new URL("../src/components/admin/AdminWorkspace.js", import.meta.url), "utf8");
  for (const field of ["minimum_order_value", "free_delivery_threshold", "pickup_enabled", "delivery_enabled"]) {
    assert.ok(workspace.includes(field), `Admin workspace should expose ${field}`);
  }
  assert.match(workspace, /Variants JSON/);
  assert.match(workspace, /Option groups JSON/);
  assert.match(workspace, /delivery_eligible/);
});

test("generated client admin session can refresh and restore from secure cookies", async () => {
  const fs = await import("node:fs/promises");
  const login = await fs.readFile(new URL("../src/app/api/admin/auth/login/route.js", import.meta.url), "utf8");
  const logout = await fs.readFile(new URL("../src/app/api/admin/auth/logout/route.js", import.meta.url), "utf8");
  const session = await fs.readFile(new URL("../src/app/api/admin/auth/session/route.js", import.meta.url), "utf8");
  const workspace = await fs.readFile(new URL("../src/components/admin/AdminWorkspace.js", import.meta.url), "utf8");
  assert.ok(login.includes("refreshCookieName()"));
  assert.ok(logout.includes("refreshCookieName()"));
  assert.ok(session.includes("grant_type=refresh_token"));
  assert.ok(session.includes("httpOnly: true"));
  assert.ok(workspace.includes("/api/admin/auth/session"));
});
test("generated client asset uploads verify image signatures before writing files", async () => {
  const fs = await import("node:fs/promises");
  const route = await fs.readFile(new URL("../templates/client-runtime/src/app/api/client-assets/route.js", import.meta.url), "utf8");
  assert.ok(route.includes("imageType.signature(bytes)"));
  assert.ok(route.includes("The image content does not match its file type."));
  assert.ok(route.includes('["image/png", { extension: "png"'));
});
