import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { chapaApiRequest, fromChapaAmount, verifyChapaWebhookSignature } from "@/lib/server/chapa.mjs";
import { supabaseRequest } from "@/lib/server/supabase.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const json = (payload, status = 200) => NextResponse.json(payload, { status });

export async function POST(request) {
  const secret = process.env.CHAPA_WEBHOOK_SECRET;
  if (!secret) return json({ ok: false, error: "Webhook verification is not configured." }, 503);
  const length = Number(request.headers.get("content-length") || 0);
  if (length > 64_000) return json({ ok: false, error: "Webhook payload is too large." }, 413);
  const rawBody = await request.text();
  if (rawBody.length > 64_000) return json({ ok: false, error: "Webhook payload is too large." }, 413);
  let event;
  try { event = JSON.parse(rawBody); } catch { return json({ ok: false, error: "Webhook payload is invalid." }, 400); }
  const signatureValid = verifyChapaWebhookSignature(rawBody, request.headers, secret)
    || verifyChapaWebhookSignature(JSON.stringify(event), request.headers, secret);
  if (!signatureValid) return json({ ok: false, error: "Webhook signature is invalid." }, 401);

  const txRef = String(event.tx_ref || event.trx_ref || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(txRef)) return json({ ok: true, ignored: true });
  const type = String(event.event || "").toLowerCase();
  const status = String(event.status || "").toLowerCase();
  if (!type.startsWith("charge.")) return json({ ok: true, ignored: true });

  try {
    const digest = createHash("sha256").update(rawBody, "utf8").digest("hex");
    const verified = await chapaApiRequest("/transaction/verify/" + encodeURIComponent(txRef), {
      secretKey: process.env.CHAPA_SECRET_KEY
    });
    const data = verified?.data || {};
    const verifiedRef = String(data.tx_ref || data.trx_ref || "");
    const verifiedStatus = String(data.status || "").toLowerCase();
    if (verifiedRef !== txRef) return json({ ok: false, error: "Verified transaction reference mismatch." }, 409);

    if (verifiedStatus === "success" && status === "success" && type === "charge.success") {
      const amountMinor = fromChapaAmount(data.amount);
      const providerReference = String(data.reference || data.ref_id || "");
      if (amountMinor === null || !data.currency || !providerReference) return json({ ok: false, error: "Verified payment details are incomplete." }, 409);
      await supabaseRequest("/rest/v1/rpc/complete_store_payment", {
        method: "POST", admin: true,
        body: {
          p_merchant_reference: txRef,
          p_chapa_reference: providerReference,
          p_amount_minor: amountMinor,
          p_currency: String(data.currency).toUpperCase(),
          p_payment_method: String(data.payment_method || event.payment_method || ""),
          p_service_fee_minor: data.charge === undefined ? null : fromChapaAmount(data.charge),
          p_provider_payload: { event: type, status: data.status, currency: data.currency, amount: data.amount, tx_ref: verifiedRef, payment_method: data.payment_method || null },
          p_webhook_body_sha256: digest,
          p_event_name: type
        }
      });
      return json({ ok: true, processed: true });
    }

    if (["failed", "cancelled", "failed/cancelled"].includes(verifiedStatus) && type === "charge.failed/cancelled") {
      const mappedStatus = verifiedStatus === "cancelled" ? "cancelled" : "failed";
      await supabaseRequest("/rest/v1/rpc/fail_store_payment", {
        method: "POST", admin: true,
        body: {
          p_merchant_reference: txRef, p_status: mappedStatus,
          p_reason: String(event.failure_reason || "Chapa reported " + verifiedStatus).slice(0, 250),
          p_webhook_body_sha256: digest, p_event_name: type
        }
      });
      return json({ ok: true, processed: true });
    }

    if (["charge.refunded", "charge.reversed"].includes(type)) {
      const attempts = await supabaseRequest(
        "/rest/v1/store_payments?merchant_reference=eq." + encodeURIComponent(txRef)
          + "&provider=eq.chapa&select=amount_minor,currency,provider_reference&limit=1",
        { admin: true }
      );
      const payment = attempts?.[0];
      const refundAmountMinor = fromChapaAmount(data.amount);
      const providerReference = String(data.reference || data.ref_id || "");
      if (!payment || refundAmountMinor === null
          || refundAmountMinor !== Number(payment.amount_minor)
          || String(data.currency || "").toUpperCase() !== payment.currency
          || (payment.provider_reference && payment.provider_reference !== providerReference)) {
        return json({ ok: false, error: "Verified refund amount, currency or reference does not match the recorded payment." }, 409);
      }
      await supabaseRequest("/rest/v1/rpc/mark_store_payment_refund", {
        method: "POST", admin: true,
        body: {
          p_merchant_reference: txRef,
          p_status: type === "charge.refunded" ? "refunded" : "failed",
          p_reason: type
        }
      });
      return json({ ok: true, processed: true, requires_store_review: true });
    }

    return json({ ok: true, processed: false, pending: true });
  } catch {
    // Non-2xx responses let Chapa retry the event; SQL functions are idempotent.
    return json({ ok: false, error: "Webhook processing failed. Please retry delivery." }, 503);
  }
}
