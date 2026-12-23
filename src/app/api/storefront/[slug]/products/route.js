import { NextResponse } from "next/server";
import { supabaseRequest } from "@/lib/server/supabase.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (payload, status = 200) => NextResponse.json(payload, { status });
const safeSlug = (value) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(value || ""));

export async function GET(_request, { params }) {
  const { slug } = await params;
  if (!safeSlug(slug)) return json({ ok: false, error: "Store not found." }, 404);
  try {
    const stores = await supabaseRequest(`/rest/v1/stores?slug=eq.${encodeURIComponent(slug)}&is_active=eq.true&select=id,slug,name,tagline,description,address,opening_hours,currency,delivery_fee,delivery_enabled,pickup_enabled,minimum_order_value,free_delivery_threshold,payment_methods,logo_url,hero_image_url,theme,contact&limit=1`);
    const store = stores?.[0];
    if (!store) return json({ ok: false, error: "Store not found." }, 404);
    store.payment_methods = (Array.isArray(store.payment_methods) ? store.payment_methods : ["pay_at_pickup"])
      .filter((method) => method !== "chapa" || (Boolean(process.env.CHAPA_SECRET_KEY) && Boolean(process.env.CHAPA_WEBHOOK_SECRET) && store.currency === "ETB"));
    const products = await supabaseRequest(`/rest/v1/products?store_id=eq.${store.id}&is_active=eq.true&select=id,slug,name,description,category,price,image_url,images,options,option_groups,delivery_eligible,stock,product_variants(id,variant_key,sku,label,price,stock,is_active,sort_order)&order=created_at.desc`);
    return json({ ok: true, store, products: products || [] }, 200);
  } catch (error) {
    return json({ ok: false, error: "The store catalog could not be loaded." }, error.status || 502);
  }
}
