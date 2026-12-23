import { createHmac, timingSafeEqual } from "node:crypto";

const CHAPA_ORIGIN = "https://api.chapa.co";

export function toChapaMinorUnits(amount) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value < 0) throw new Error("Payment amount must be a non-negative number.");
  return Math.round((value + Number.EPSILON) * 100);
}

export function fromChapaAmount(amount) {
  const value = Number(String(amount ?? "").trim());
  if (!Number.isFinite(value) || value < 0) return null;
  return toChapaMinorUnits(value / 1);
}

export function normalizeChapaPhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (/^(09|07)\d{8}$/.test(digits)) return digits;
  if (/^251(9|7)\d{8}$/.test(digits)) return "0" + digits.slice(3);
  if (/^(9|7)\d{8}$/.test(digits)) return "0" + digits;
  return "";
}

export function splitCustomerName(value) {
  const parts = String(value ?? "").trim().split(/\s+/).filter(Boolean);
  return {
    first_name: parts.shift() || "Customer",
    last_name: parts.join(" ") || "Customer"
  };
}

export function isSafeChapaCheckoutUrl(value) {
  try {
    const url = new URL(String(value || ""));
    return url.protocol === "https:"
      && url.hostname === "checkout.chapa.co"
      && url.pathname.startsWith("/checkout/payment/")
      && !url.username && !url.password;
  } catch {
    return false;
  }
}

function signatureMatches(rawBody, signature, secret) {
  const supplied = String(signature || "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(supplied) || !secret) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  const actualBytes = Buffer.from(supplied, "hex");
  const expectedBytes = Buffer.from(expected, "hex");
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

/** Verify either documented Chapa signature header using the exact raw request body. */
export function verifyChapaWebhookSignature(rawBody, headers, secret) {
  if (!secret || typeof rawBody !== "string") return false;
  const xSignature = headers?.get?.("x-chapa-signature") || headers?.["x-chapa-signature"];
  const chapaSignature = headers?.get?.("chapa-signature") || headers?.["chapa-signature"];
  return signatureMatches(rawBody, xSignature, secret)
    || signatureMatches(secret, chapaSignature, secret);
}

export async function chapaApiRequest(path, { secretKey, method = "GET", body } = {}) {
  if (!secretKey) throw new Error("CHAPA_SECRET_KEY is not configured on the server.");
  const endpoint = String(path || "").replace(/^\/+/, "");
  if (!/^[A-Za-z0-9_%/-]+$/.test(endpoint) || endpoint.includes("..")) throw new Error("Invalid Chapa API path.");
  const url = new URL("/v1/" + endpoint, CHAPA_ORIGIN);
  if (url.origin !== CHAPA_ORIGIN || !url.pathname.startsWith("/v1/")) throw new Error("Invalid Chapa API path.");
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer " + secretKey,
      ...(body === undefined ? {} : { "Content-Type": "application/json" })
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(12000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data?.status !== "success") {
    const error = new Error("Chapa did not accept the request.");
    error.status = response.status;
    error.providerMessage = String(data?.message || "").slice(0, 240);
    throw error;
  }
  return data;
}

export async function verifyChapaTransaction(txRef, secretKey) {
  const reference = String(txRef || "");
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(reference)) throw new Error("Invalid Chapa transaction reference.");
  return chapaApiRequest("/transaction/verify/" + encodeURIComponent(reference), { secretKey });
}
