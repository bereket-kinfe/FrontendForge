import test from "node:test";
import assert from "node:assert/strict";
import { normalizeStorefrontProducts, buildStorefrontOrderPayload } from "../src/lib/commerce-storefront.mjs";
import { normalizePublicOrderPayload } from "../src/lib/server/order-validation.mjs";

const productId = "123e4567-e89b-42d3-a456-426614174000";
const row = {
  id: productId, slug: "cotton-shirt", name: "Cotton Shirt", sku: "SHIRT-001",
  category: "Clothing", description: "Soft cotton shirt", price: 1200,
  image_url: "/images/shirt.webp", images: ["/images/shirt.webp"],
  delivery_eligible: false, stock: null, is_active: true,
  product_variants: [
    { id: "variant-1", variant_key: "black-m", label: "Black / M", sku: "SHIRT-001-BLK-M", price: 1250, stock: 4, is_active: true, sort_order: 1 },
    { id: "variant-2", variant_key: "white-l", label: "White / L", sku: "SHIRT-001-WHT-L", price: 1300, stock: 0, is_active: true, sort_order: 2 },
    { id: "variant-3", variant_key: "archived", label: "Archived", sku: "SHIRT-001-OLD", price: 1000, stock: 20, is_active: false, sort_order: 3 }
  ],
  option_groups: [{ id: "gift-wrap", name: "Gift wrap", selection: "single", required: true, values: [
    { id: "basic", label: "Basic", price: 0 }, { id: "premium", label: "Premium", price: 60 }
  ] }]
};

test("maps live database products into the canonical storefront catalog without losing IDs", () => {
  const [product] = normalizeStorefrontProducts([row]);
  assert.equal(product.id, productId);
  assert.equal(product.slug, "cotton-shirt");
  assert.equal(product.name, "Cotton Shirt");
  assert.equal(product.image, "/images/shirt.webp");
  assert.equal(product.deliveryEligible, false);
  assert.equal(product.variants.length, 2, "inactive variants must not be selectable");
  assert.equal(product.sizes[0].id, "black-m");
  assert.equal(product.sizes[0].sku, "SHIRT-001-BLK-M");
  assert.equal(product.sizes[0].price, 50);
  assert.equal(product.sizes[1].stock, 0);
  assert.equal(product.options[0].required, true);
});

test("builds a secure checkout payload with IDs and quantities but no browser prices", () => {
  const payload = buildStorefrontOrderPayload([
    { productId, variantKey: "black-m", quantity: 2, price: 1310, options: { "gift-wrap": "premium" } }
  ], {
    name: "Customer Name", phone: "+251911123456", email: "customer@example.com",
    address: "Bole, Addis Ababa", notes: "Call on arrival", fulfillment: "Delivery"
  });
  assert.deepEqual(payload.customer, {
    name: "Customer Name", phone: "+251911123456", email: "customer@example.com",
    address: "Bole, Addis Ababa", notes: "Call on arrival", fulfillment: "delivery"
  });
  assert.deepEqual(payload.items, [{
    product_id: productId, quantity: 2, options: { "gift-wrap": "premium" }, variant_key: "black-m"
  }]);
  assert.equal(JSON.stringify(payload).includes("1310"), false);
  const serverValidated = normalizePublicOrderPayload(payload);
  assert.equal(serverValidated.ok, true);
  assert.deepEqual(serverValidated.items[0], payload.items[0]);
  assert.throws(() => buildStorefrontOrderPayload([], {}), /cart is empty/);
  assert.throws(() => buildStorefrontOrderPayload([{ productId, quantity: 0 }], {}), /invalid quantity/);
});
