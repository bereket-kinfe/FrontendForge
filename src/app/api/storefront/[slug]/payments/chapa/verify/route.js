import { NextResponse } from "next/server";
import { assertSameOrigin } from "@/lib/server/origin.mjs";
import { fromChapaAmount, chapaApiRequest } from "@/lib/server/chapa.mjs";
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
  try {
    const body = await request.json();
    const orderNumber = String(body.order_number || "").trim().toUpperCase();
    const trackingCode = String(body.tracking_code || "");
    if (!/^[A-Z0-9]{10}$/.test(orderNumber) || !isValidOrderTrackingCode(trackingCode)) {
      return json({ ok: false, error: "Enter a valid order reference and tracking code." }, 400);
    }
    const stores = await supabaseRequest(
      "/rest/v1/stores?slug=eq." + encodeURIComponent(slug) + "&is_active=eq.true&select=id&limit=1",
      { admin: true }
    );
    const store = stores?.[0];
    if (!store) return json({ ok: false, error: "Store not found." }, 404);
    const tokenHash = hashOrderTrackingCode(trackingCode);
    const orders = await supabaseRequest(
      "/rest/v1/orders?store_id=eq." + store.id
        + "&order_number=eq." + encodeURIComponent(orderNumber)
        + "&tracking_token_hash=eq." + tokenHash
        + "&select=id,order_number,status,payment_status,payment_method,total,currency&limit=1",
      { admin: true }
    );
    const order = orders?.[0];
    if (!order) return json({ ok: false, error: "Order or tracking code not found." }, 404);
    if (order.payment_status === "paid") return json({ ok: true, payment_status: "paid", order });
    if (order.payment_method !== "chapa") return json({ ok: true, payment_status: order.payment_status, order, message: "This order is not using online Chapa checkout." });

    const attempts = await supabaseRequest(
      "/rest/v1/store_payments?order_id=eq." + order.id + "&provider=eq.chapa&select=id,merchant_reference,amount_minor,currency,status&order=created_at.desc&limit=1",
      { admin: true }
    );
    const payment = attempts?.[0];
    if (!payment) return json({ ok: true, payment_status: "unpaid", order, message: "No Chapa payment attempt has been started." });
    if (payment.status === "paid") return json({ ok: true, payment_status: "paid", order });

    const verified = await chapaApiRequest("/transaction/verify/" + encodeURIComponent(payment.merchant_reference), {
      secretKey: process.env.CHAPA_SECRET_KEY
    });
    const data = verified?.data || {};
    const status = String(data.status || "").toLowerCase();
    const txRef = String(data.tx_ref || data.trx_ref || "");
    if (txRef !== payment.merchant_reference) {
      return json({ ok: false, error: "Chapa returned a transaction reference that does not match this order." }, 409);
    }
    const amountMinor = fromChapaAmount(data.amount);
    if (amountMinor === null || amountMinor !== Number(payment.amount_minor) || String(data.currency || "").toUpperCase() !== payment.currency) {
      return json({ ok: false, error: "The verified Chapa amount or currency does not match the order." }, 409);
    }
    if (status === "success") {
      const result = await supabaseRequest("/rest/v1/rpc/complete_store_payment", {
        method: "POST", admin: true,
        body: {
          p_merchant_reference: payment.merchant_reference,
          p_chapa_reference: String(data.reference || data.ref_id || ""),
          p_amount_minor: amountMinor,
          p_currency: String(data.currency || "").toUpperCase(),
          p_payment_method: String(data.payment_method || ""),
          p_service_fee_minor: data.charge === undefined ? null : fromChapaAmount(data.charge),
          p_provider_payload: { status: data.status, currency: data.currency, amount: data.amount, tx_ref: txRef, payment_method: data.payment_method || null }
        }
      });
      return json({ ok: true, payment_status: "paid", result });
    }
    if (["failed", "cancelled", "reversed"].includes(status)) {
      const mapped = status === "cancelled" ? "cancelled" : "failed";
      await supabaseRequest("/rest/v1/rpc/fail_store_payment", {
        method: "POST", admin: true,
        body: { p_merchant_reference: payment.merchant_reference, p_status: mapped, p_reason: "Chapa reported " + status }
      });
      return json({ ok: true, payment_status: mapped, message: "Chapa did not confirm this payment." });
    }
    return json({ ok: true, payment_status: "pending", message: "Payment is still being processed. Check again shortly." });
  } catch (error) {
    return json({ ok: false, error: error.message || "Payment verification could not be completed." }, error.status || 502);
  }
}
