import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/server/origin.mjs";
import { chapaApiRequest, isSafeChapaCheckoutUrl, normalizeChapaPhone, splitCustomerName } from "@/lib/server/chapa.mjs";
import { hashOrderTrackingCode, isValidOrderTrackingCode } from "@/lib/server/order-tracking.mjs";
import { supabaseRequest } from "@/lib/server/supabase.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (payload, status = 200) => NextResponse.json(payload, { status });
const safeSlug = (value) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(value || ""));

export async function POST(request, { params }) {
  if (!assertSameOrigin(request)) return json({ ok: false, error: "This payment request origin is not allowed." }, 403);
  const { slug } = await params;
  if (!safeSlug(slug)) return json({ ok: false, error: "Store not found." }, 404);
  if (!process.env.CHAPA_SECRET_KEY || !process.env.CHAPA_WEBHOOK_SECRET) return json({ ok: false, error: "Online payments are not fully configured for this store." }, 503);

  let reservation = null;
  try {
    const body = await request.json();
    const orderNumber = String(body.order_number || "").trim().toUpperCase();
    const trackingCode = String(body.tracking_code || "");
    if (!/^[A-Z0-9]{10}$/.test(orderNumber) || !isValidOrderTrackingCode(trackingCode)) {
      return json({ ok: false, error: "Enter a valid order reference and tracking code." }, 400);
    }

    const stores = await supabaseRequest(
      "/rest/v1/stores?slug=eq." + encodeURIComponent(slug) + "&is_active=eq.true&select=id,slug,name,currency,payment_methods&limit=1",
      { admin: true }
    );
    const store = stores?.[0];
    if (!store) return json({ ok: false, error: "Store not found." }, 404);
    if (store.currency !== "ETB") return json({ ok: false, error: "Chapa checkout is currently configured for ETB stores only." }, 400);
    if (!(store.payment_methods || []).includes("chapa")) return json({ ok: false, error: "Online payment is not enabled for this store." }, 400);

    const tokenHash = hashOrderTrackingCode(trackingCode);
    const orders = await supabaseRequest(
      "/rest/v1/orders?store_id=eq." + store.id
        + "&order_number=eq." + encodeURIComponent(orderNumber)
        + "&tracking_token_hash=eq." + tokenHash
        + "&select=id,order_number,status,payment_method,payment_status,total,currency,customer_name,customer_email,customer_phone&limit=1",
      { admin: true }
    );
    const order = orders?.[0];
    if (!order) return json({ ok: false, error: "Order or tracking code not found." }, 404);
    if (order.payment_method !== "chapa") return json({ ok: false, error: "This order uses a different payment method." }, 400);
    if (order.payment_status === "paid") return json({ ok: true, already_paid: true, order_number: order.order_number, payment_status: "paid" });
    if (["cancelled", "completed"].includes(order.status)) return json({ ok: false, error: "This order is no longer accepting payment." }, 409);

    const merchantReference = "FF" + Date.now().toString(36).toUpperCase() + randomBytes(4).toString("hex").toUpperCase();
    const idempotencyKey = "CHAPA_" + randomBytes(16).toString("hex");
    reservation = await supabaseRequest("/rest/v1/rpc/reserve_store_payment", {
      method: "POST", admin: true,
      body: { p_order_id: order.id, p_merchant_reference: merchantReference, p_idempotency_key: idempotencyKey }
    });
    if (reservation?.status === "pending" && isSafeChapaCheckoutUrl(reservation.checkout_url)) {
      return json({
        ok: true, checkout_url: reservation.checkout_url,
        merchant_reference: reservation.merchant_reference,
        payment_status: "pending", reused: true
      });
    }
    if (reservation?.status === "initiating" && reservation.reused === true) {
      return json({ ok: false, error: "Your payment session is being prepared. Please try again in a few seconds." }, 409);
    }
    if (!reservation?.id || !reservation.merchant_reference) {
      return json({ ok: false, error: "A payment attempt could not be prepared. Please try again." }, 409);
    }

    const name = splitCustomerName(order.customer_name);
    const siteOrigin = process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin;
    const siteUrl = new URL(siteOrigin);
    if (!["https:", "http:"].includes(siteUrl.protocol) || siteUrl.username || siteUrl.password) {
      throw new Error("The public site URL is not configured correctly.");
    }
    if (process.env.NODE_ENV === "production" && siteUrl.protocol !== "https:") {
      throw new Error("The public site URL must use HTTPS for online payments.");
    }

    const payload = {
      amount: Number(reservation.amount).toFixed(2),
      currency: reservation.currency,
      tx_ref: reservation.merchant_reference,
      return_url: new URL("/payment-return?store=" + encodeURIComponent(slug), siteUrl).toString(),
      customization: {
        title: String(store.name || "Store order").slice(0, 80),
        description: "Payment for order " + order.order_number
      },
      meta: { order_number: order.order_number, store_slug: slug }
    };
    if (order.customer_email) payload.email = order.customer_email;
    const phone = normalizeChapaPhone(order.customer_phone);
    if (phone) payload.phone_number = phone;
    payload.first_name = name.first_name;
    payload.last_name = name.last_name;

    const initialized = await chapaApiRequest("/transaction/initialize", {
      secretKey: process.env.CHAPA_SECRET_KEY,
      method: "POST",
      body: payload
    });
    const checkoutUrl = initialized?.data?.checkout_url;
    if (!isSafeChapaCheckoutUrl(checkoutUrl)) throw new Error("Chapa returned an unexpected checkout address.");

    const marked = await supabaseRequest("/rest/v1/rpc/mark_store_payment_initialized", {
      method: "POST", admin: true,
      body: {
        p_payment_id: reservation.id,
        p_checkout_url: checkoutUrl,
        p_provider_reference: null,
        p_expires_at: null
      }
    });
    if (marked !== true) throw new Error("The payment session could not be saved. Please retry.");
    return json({
      ok: true, checkout_url: checkoutUrl,
      merchant_reference: reservation.merchant_reference,
      payment_status: "pending", reused: false
    }, 201);
  } catch (error) {
    if (reservation?.id && reservation.status === "initiating") {
      await supabaseRequest("/rest/v1/rpc/fail_store_payment_initialization", {
        method: "POST", admin: true,
        body: { p_payment_id: reservation.id, p_reason: error.providerMessage || error.message || "Chapa initialization failed" }
      }).catch(() => {});
    }
    return json({ ok: false, error: error.message || "Online payment could not be initialized." }, error.status || 502);
  }
}
