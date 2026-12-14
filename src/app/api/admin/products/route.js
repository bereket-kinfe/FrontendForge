import { normalizeCatalogProducts } from "@/lib/forge/catalog-model.mjs";
import { normalizeSafeAssetUrl, normalizeSafeAssetList } from "@/lib/server/safe-assets.mjs";
import { assertSameOrigin } from "@/lib/server/origin.mjs";
import { NextResponse } from "next/server";
import { authorizeStore, supabaseRequest } from "@/lib/server/supabase.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (payload, status = 200) => NextResponse.json(payload, { status });
const text = (value, max = 500) => String(value ?? "").trim().slice(0, max);
const slugify = (value) => text(value, 120).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);

function normalizeProduct(product, fallback = {}) {
  const name = text(product.name ?? fallback.name, 120);
  const price = Number(product.price ?? fallback.price);
  if (name.length < 2 || !Number.isFinite(price) || price < 0) {
    throw new Error("Product name and price are invalid.");
  }
  const [catalog] = normalizeCatalogProducts([{
    id: product.slug || fallback.slug || name,
    name,
    sku: product.sku ?? fallback.sku,
    price,
    image: product.image_url ?? product.image ?? fallback.image_url ?? "",
    variants: Array.isArray(product.variants) ? product.variants : fallback.variants,
    sizes: Array.isArray(product.sizes) ? product.sizes : fallback.sizes,
    options: Array.isArray(product.option_groups) ? product.option_groups
      : Array.isArray(product.options) ? product.options
      : Array.isArray(fallback.option_groups) ? fallback.option_groups : [],
    addons: Array.isArray(product.addons) ? product.addons : [],
    deliveryEligible: product.delivery_eligible ?? product.deliveryEligible ?? fallback.delivery_eligible ?? true
  }]);
  return catalog;
}

function variantPayload(variants) {
  return variants.map((variant) => ({
    id: variant.id,
    sku: variant.sku,
    label: variant.label,
    price: variant.price,
    stock: variant.stock,
    enabled: variant.enabled
  }));
}

function existingVariantPayload(variants = []) {
  return variants.map((variant) => ({
    id: variant.variant_key,
    sku: variant.sku,
    label: variant.label,
    price: variant.price,
    stock: variant.stock,
    enabled: variant.is_active !== false
  }));
}

const PRODUCT_SELECT = "id,slug,sku,name,description,category,price,stock,is_active,image_url,images,options,option_groups,delivery_eligible,product_variants(id,variant_key,sku,label,price,stock,is_active,sort_order),created_at,updated_at";

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const access = await authorizeStore(request, searchParams.get("storeSlug"));
  if (!access.ok) return json({ ok: false, error: access.error }, access.status);
  try {
    const products = await supabaseRequest(`/rest/v1/products?store_id=eq.${access.store.id}&select=${PRODUCT_SELECT}&order=created_at.desc`, { admin: true });
    return json({ ok: true, products: (products || []).map((product) => ({ ...product, product_variants: (product.product_variants || []).filter((variant) => variant.is_active !== false) })) });
  } catch (error) { return json({ ok: false, error: error.message }, error.status || 502); }
}

export async function POST(request) {
  if (!assertSameOrigin(request)) return NextResponse.json({ ok: false, error: "This request origin is not allowed." }, { status: 403 });
  try {
    const body = await request.json();
    const access = await authorizeStore(request, body.storeSlug, ["owner", "admin"]);
    if (!access.ok) return json({ ok: false, error: access.error }, access.status);
    const product = body.product || {};
    const catalog = normalizeProduct(product);
    const name = catalog.name;
    const price = Number(catalog.price);
    const stock = product.stock === null || product.stock === "" || product.stock === undefined ? null : Number(product.stock);
    if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 2000000000)) return json({ ok: false, error: "Product stock must be a non-negative whole number up to 2,000,000,000 or blank." }, 400);
    const imageUrl = product.image_url ? normalizeSafeAssetUrl(product.image_url) : normalizeSafeAssetUrl(catalog.image);
    const images = product.images === undefined ? [] : normalizeSafeAssetList(product.images);
    if ((product.image_url && !imageUrl) || (catalog.image && !imageUrl) || images === null) return json({ ok: false, error: "Product images must use a local path or a safe HTTP(S) URL." }, 400);
    const productSlug = slugify(product.slug || name);
    if (productSlug.length < 1) return json({ ok: false, error: "Product slug is invalid." }, 400);
    const legacyOptions = product.options && typeof product.options === "object" && !Array.isArray(product.options) ? product.options : {};
    if (JSON.stringify(legacyOptions).length > 16000 || JSON.stringify(catalog.options).length > 16000) {
      return json({ ok: false, error: "Product options are too large." }, 400);
    }
    const created = await supabaseRequest("/rest/v1/products", {
      method: "POST", admin: true, prefer: "return=representation",
      body: {
        store_id: access.store.id, name, slug: productSlug, sku: catalog.sku,
        description: text(product.description, 2000), category: text(product.category, 80) || "Featured",
        price, stock, is_active: product.is_active !== false,
        image_url: imageUrl || null, images, options: legacyOptions
      }
    });
    const row = created?.[0];
    if (!row?.id) return json({ ok: false, error: "The product could not be created." }, 502);
    const deliveryEligible = catalog.deliveryEligible !== false;
    try {
      await supabaseRequest("/rest/v1/rpc/replace_store_product_catalog", {
        method: "POST", admin: true,
        body: {
          p_product_id: row.id,
          p_variants: variantPayload(catalog.variants),
          p_option_groups: catalog.options,
          p_delivery_eligible: deliveryEligible
        }
      });
    } catch (error) {
      await supabaseRequest(`/rest/v1/products?id=eq.${row.id}&store_id=eq.${access.store.id}`, { method: "DELETE", admin: true }).catch(() => {});
      throw error;
    }
    return json({
      ok: true,
      product: { ...row, option_groups: catalog.options, delivery_eligible: deliveryEligible,
        product_variants: catalog.variants.map((variant, index) => ({ ...variant, variant_key: variant.id, is_active: variant.enabled, sort_order: index })) }
    }, 201);
  } catch (error) { return json({ ok: false, error: error.message }, error.status || 400); }
}

export async function PATCH(request) {
  if (!assertSameOrigin(request)) return NextResponse.json({ ok: false, error: "This request origin is not allowed." }, { status: 403 });
  try {
    const body = await request.json();
    const access = await authorizeStore(request, body.storeSlug, ["owner", "admin"]);
    if (!access.ok) return json({ ok: false, error: access.error }, access.status);
    const productId = text(body.productId, 80);
    if (!/^[0-9a-f-]{36}$/i.test(productId)) return json({ ok: false, error: "Invalid product ID." }, 400);

    const rows = await supabaseRequest(`/rest/v1/products?id=eq.${productId}&store_id=eq.${access.store.id}&select=${PRODUCT_SELECT}&limit=1`, { admin: true });
    const existing = rows?.[0];
    if (!existing) return json({ ok: false, error: "Product not found." }, 404);
    existing.product_variants = (existing.product_variants || []).filter((variant) => variant.is_active !== false);
    const input = body.updates || {};
    const updates = {};
    if ("name" in input) updates.name = text(input.name, 90);
    if ("description" in input) updates.description = text(input.description, 2000);
    if ("category" in input) updates.category = text(input.category, 80) || "Featured";
    if ("sku" in input) updates.sku = text(input.sku, 48).toUpperCase() || existing.sku || null;
    if ("image_url" in input) {
      const imageUrl = input.image_url ? normalizeSafeAssetUrl(input.image_url) : "";
      if (input.image_url && !imageUrl) return json({ ok: false, error: "Product image must use a local path or a safe HTTP(S) URL." }, 400);
      updates.image_url = imageUrl || null;
    }
    if ("price" in input) {
      const price = Number(input.price);
      if (!Number.isFinite(price) || price < 0) return json({ ok: false, error: "Price must be zero or greater." }, 400);
      updates.price = price;
    }
    if ("stock" in input) {
      const stock = input.stock === null || input.stock === "" ? null : Number(input.stock);
      if (stock !== null && (!Number.isInteger(stock) || stock < 0 || stock > 2000000000)) return json({ ok: false, error: "Stock must be a non-negative whole number up to 2,000,000,000 or blank." }, 400);
      updates.stock = stock;
    }
    if ("is_active" in input) updates.is_active = Boolean(input.is_active);
    if ("images" in input) {
      const images = normalizeSafeAssetList(input.images);
      if (images === null) return json({ ok: false, error: "Product images must use a local path or a safe HTTP(S) URL." }, 400);
      updates.images = images;
    }

    const catalogChanged = ["variants", "option_groups", "delivery_eligible", "deliveryEligible", "price", "sku"].some((key) => key in input) || Array.isArray(input.options);
    let catalog = null;
    let deliveryEligible = existing.delivery_eligible !== false;
    if (catalogChanged) {
      let variantInput = Array.isArray(input.variants) ? input.variants : existingVariantPayload(existing.product_variants || []);
      if (!Array.isArray(input.variants) && "price" in input) {
        const priceDelta = Number(input.price) - Number(existing.price || 0);
        variantInput = variantInput.map((variant) => ({
          ...variant,
          price: Math.round((Number(variant.price) + priceDelta) * 100) / 100
        }));
      }
      const optionsInput = Array.isArray(input.option_groups) ? input.option_groups
        : Array.isArray(input.options) ? input.options
        : existing.option_groups || [];
      deliveryEligible = input.delivery_eligible ?? input.deliveryEligible ?? deliveryEligible;
      if (typeof deliveryEligible !== "boolean") return json({ ok: false, error: "Delivery eligibility must be true or false." }, 400);
      catalog = normalizeProduct({
        name: input.name ?? existing.name,
        slug: existing.slug,
        sku: input.sku ?? existing.sku,
        price: input.price ?? existing.price,
        variants: variantInput,
        option_groups: optionsInput,
        delivery_eligible: deliveryEligible
      }, existing);
      if (JSON.stringify(catalog.options).length > 16000) return json({ ok: false, error: "Product option groups are too large." }, 400);
      if ("name" in updates) updates.name = catalog.name;
      if ("sku" in updates || "sku" in input) updates.sku = catalog.sku;
      if ("price" in updates) updates.price = catalog.price;
    }

    if (!Object.keys(updates).length && !catalogChanged) return json({ ok: false, error: "No supported product fields were provided." }, 400);
    let saved = existing;
    if (catalogChanged && catalog) {
      const productUpdates = { ...updates };
      await supabaseRequest("/rest/v1/rpc/update_store_product_catalog", {
        method: "POST", admin: true,
        body: {
          p_product_id: productId,
          p_store_id: access.store.id,
          p_product_updates: productUpdates,
          p_variants: variantPayload(catalog.variants),
          p_option_groups: catalog.options,
          p_delivery_eligible: deliveryEligible
        }
      });
      const updatedRows = await supabaseRequest(`/rest/v1/products?id=eq.${productId}&store_id=eq.${access.store.id}&select=${PRODUCT_SELECT}&limit=1`, { admin: true });
      saved = updatedRows?.[0];
      if (!saved) return json({ ok: false, error: "Product was updated but could not be reloaded." }, 502);
      saved.product_variants = (saved.product_variants || []).filter((variant) => variant.is_active !== false);
    } else if (Object.keys(updates).length) {
      updates.updated_at = new Date().toISOString();
      const rowsUpdated = await supabaseRequest(`/rest/v1/products?id=eq.${productId}&store_id=eq.${access.store.id}`, {
        method: "PATCH", admin: true, prefer: "return=representation", body: updates
      });
      if (!rowsUpdated?.length) return json({ ok: false, error: "Product not found." }, 404);
      saved = rowsUpdated[0];
    }
    return json({ ok: true, product: saved });
  } catch (error) { return json({ ok: false, error: error.message }, error.status || 400); }
}
