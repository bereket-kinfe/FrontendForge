import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  toChapaMinorUnits,
  fromChapaAmount,
  normalizeChapaPhone,
  splitCustomerName,
  isSafeChapaCheckoutUrl,
  chapaApiRequest,
  verifyChapaWebhookSignature
} from "../src/lib/server/chapa.mjs";
import {
  createOrderTrackingCode,
  hashOrderTrackingCode,
  isValidOrderTrackingCode
} from "../src/lib/server/order-tracking.mjs";
import { normalizePublicOrderPayload } from "../src/lib/server/order-validation.mjs";

test("Chapa amount conversion uses ETB minor units without trusting string noise", () => {
  assert.equal(toChapaMinorUnits(120.25), 12025);
  assert.equal(fromChapaAmount("120.25"), 12025);
  assert.equal(fromChapaAmount("not-a-number"), null);
  assert.throws(() => toChapaMinorUnits(-1), /non-negative/);
});

test("Chapa customer details follow documented Ethiopian phone format", () => {
  assert.equal(normalizeChapaPhone("+251 911 234 567"), "0911234567");
  assert.equal(normalizeChapaPhone("0911234567"), "0911234567");
  assert.equal(normalizeChapaPhone("911234567"), "0911234567");
  assert.equal(normalizeChapaPhone("12345"), "");
  assert.deepEqual(splitCustomerName("  Bereket  Haile Kinfe "), { first_name: "Bereket", last_name: "Haile Kinfe" });
  assert.deepEqual(splitCustomerName(""), { first_name: "Customer", last_name: "Customer" });
});

test("Chapa checkout URLs accept only the documented HTTPS checkout host and path", () => {
  assert.equal(isSafeChapaCheckoutUrl("https://checkout.chapa.co/checkout/payment/aBc123"), true);
  assert.equal(isSafeChapaCheckoutUrl("http://checkout.chapa.co/checkout/payment/aBc123"), false);
  assert.equal(isSafeChapaCheckoutUrl("https://checkout.chapa.co.evil.example/checkout/payment/aBc123"), false);
  assert.equal(isSafeChapaCheckoutUrl("https://evil.example/checkout/payment/aBc123"), false);
  assert.equal(isSafeChapaCheckoutUrl("javascript:alert(1)"), false);
});

test("Chapa webhook verifies the exact raw body with the x-chapa-signature HMAC", () => {
  const secret = "a-long-test-webhook-secret";
  const raw = JSON.stringify({ event: "charge.success", tx_ref: "FF12345678" });
  const signature = createHmac("sha256", secret).update(raw).digest("hex");
  const headers = new Headers({ "x-chapa-signature": signature });
  assert.equal(verifyChapaWebhookSignature(raw, headers, secret), true);
  assert.equal(verifyChapaWebhookSignature(raw + " ", headers, secret), false);
  assert.equal(verifyChapaWebhookSignature(raw, new Headers({ "x-chapa-signature": "00" }), secret), false);
  assert.equal(verifyChapaWebhookSignature(raw, new Headers(), secret), false);
});

test("Chapa webhook accepts the documented chapa-signature secret hash header", () => {
  const secret = "a-long-test-webhook-secret";
  const signature = createHmac("sha256", secret).update(secret).digest("hex");
  assert.equal(verifyChapaWebhookSignature("{}", new Headers({ "chapa-signature": signature }), secret), true);
});

test("order tracking codes are high entropy, URL safe and stored only as hashes", () => {
  const code = createOrderTrackingCode();
  assert.equal(isValidOrderTrackingCode(code), true);
  assert.equal(code.length, 32);
  assert.match(hashOrderTrackingCode(code), /^[a-f0-9]{64}$/);
  assert.notEqual(hashOrderTrackingCode(code), code);
  assert.notEqual(createOrderTrackingCode(), code);
  assert.equal(isValidOrderTrackingCode("short"), false);
  assert.throws(() => hashOrderTrackingCode("short"), /tracking code/);
});

test("public order payload accepts only the supported payment methods", () => {
  const id = "123e4567-e89b-42d3-a456-426614174000";
  const base = { customer: { name: "Demo Customer", phone: "0911234567" }, items: [{ product_id: id, quantity: 1 }] };
  for (const method of ["chapa", "pay_at_pickup", "cash_on_delivery", "bank_transfer"]) {
    const result = normalizePublicOrderPayload({ ...base, customer: { ...base.customer, payment_method: method } });
    assert.equal(result.ok, true, method);
    assert.equal(result.customer.payment_method, method);
  }
  assert.equal(normalizePublicOrderPayload({ ...base, customer: { ...base.customer, payment_method: "untrusted-provider" } }).ok, false);
});


test("Chapa webhook HMAC can be verified against canonical JSON serialization", () => {
  const secret = "another-long-webhook-secret";
  const event = { event: "charge.success", tx_ref: "FF12345678", status: "success" };
  const canonical = JSON.stringify(event);
  const signature = createHmac("sha256", secret).update(canonical).digest("hex");
  assert.equal(verifyChapaWebhookSignature(canonical, new Headers({ "x-chapa-signature": signature }), secret), true);
  assert.notEqual(verifyChapaWebhookSignature(canonical + " ", new Headers({ "x-chapa-signature": signature }), secret), true);
});


test("Chapa API helper always uses the documented v1 API path and bearer authentication", async () => {
  const previousFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, options) => {
    captured = { url: String(url), options };
    return new Response(JSON.stringify({ status: "success", data: { checkout_url: "https://checkout.chapa.co/checkout/payment/test" } }), {
      status: 200, headers: { "Content-Type": "application/json" }
    });
  };
  try {
    const result = await chapaApiRequest("/transaction/initialize", {
      secretKey: "CHASECK_TEST",
      method: "POST",
      body: { amount: "125.00", currency: "ETB" }
    });
    assert.equal(new URL(captured.url).origin, "https://api.chapa.co");
    assert.equal(new URL(captured.url).pathname, "/v1/transaction/initialize");
    assert.equal(captured.options.headers.Authorization, "Bearer CHASECK_TEST");
    assert.deepEqual(JSON.parse(captured.options.body), { amount: "125.00", currency: "ETB" });
    assert.equal(result.status, "success");
  } finally {
    globalThis.fetch = previousFetch;
  }
});
