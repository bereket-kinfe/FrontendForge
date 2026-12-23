import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/server/origin.mjs";
import { hashOrderTrackingCode, isValidOrderTrackingCode } from "@/lib/server/order-tracking.mjs";
import { supabaseRequest } from "@/lib/server/supabase.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (payload, status = 200) => NextResponse.json(payload, { status });

export async function POST(request, { params }) {
  if (!assertSameOrigin(request)) return json({ ok: false, error: "This tracking request origin is not allowed." }, 403);
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(slug || ""))) return json({ ok: false, error: "Store not found." }, 404);
  try {
    const body = await request.json();
    const orderNumber = String(body.order_number || "").trim().toUpperCase();
    const trackingCode = String(body.tracking_code || "");
    if (!/^[A-Z0-9]{10}$/.test(orderNumber) || !isValidOrderTrackingCode(trackingCode)) {
      return json({ ok: false, error: "Enter a valid order reference and 32-character tracking code." }, 400);
    }
    const stores = await supabaseRequest(
      "/rest/v1/stores?slug=eq." + encodeURIComponent(slug) + "&is_active=eq.true&select=id&limit=1",
      { admin: true }
    );
    const store = stores?.[0];
    if (!store) return json({ ok: false, error: "Store not found." }, 404);
    const hash = hashOrderTrackingCode(trackingCode);
    const orders = await supabaseRequest(
      "/rest/v1/orders?store_id=eq." + store.id
        + "&order_number=eq." + encodeURIComponent(orderNumber)
        + "&tracking_token_hash=eq." + hash
        + "&select=id,order_number,status,payment_method,payment_status,payment_reference,paid_at,fulfillment,created_at,subtotal,delivery_fee,total,currency,fulfillment_issue,order_items(id,product_snapshot,selected_option_snapshot,unit_price,quantity,line_total)&limit=1",
      { admin: true }
    );
    const order = orders?.[0];
    if (!order) return json({ ok: false, error: "Order or tracking code not found." }, 404);
    return json({ ok: true, order });
  } catch (error) {
    return json({ ok: false, error: "Order tracking could not be loaded." }, error.status || 502);
  }
}
