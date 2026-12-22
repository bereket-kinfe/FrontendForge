import test from "node:test";
import assert from "node:assert/strict";
import { addCommerceItem, createCommerceCartLine, changeCommerceQuantity, commerceCartTotals, filterCommerceProducts } from "../src/lib/commerce-cart.mjs";

const chair = { id: "mira-chair", name: "Mira Chair", price: 12000, category: "Seating" };

test("retail cart adds products and increments an existing line", () => {
  const once = addCommerceItem([], chair);
  const twice = addCommerceItem(once, chair);
  assert.equal(twice.length, 1);
  assert.equal(twice[0].quantity, 2);
});

test("retail cart quantity changes remove zero-quantity lines", () => {
  const cart = addCommerceItem([], chair);
  assert.deepEqual(changeCommerceQuantity(cart, chair.id, -1), []);
});

test("retail cart totals count units and calculate subtotal", () => {
  const cart = addCommerceItem(addCommerceItem([], chair), { ...chair, id: "lamp", price: 5000, name: "Lamp" });
  assert.deepEqual(commerceCartTotals(cart), { count: 2, subtotal: 17000 });
});

test("retail filters apply category and case-insensitive search", () => {
  const products = [chair, { id: "lamp", name: "Table Lamp", price: 5000, category: "Lighting" }];
  assert.deepEqual(filterCommerceProducts(products, "Seating", "MIRA").map((p) => p.id), ["mira-chair"]);
});


test("quick-add uses the single variant SKU and price and carries delivery/stock metadata", () => {
  const product = { id: "mira-chair", name: "Mira Chair", price: 12000, inStock: true, deliveryEligible: false,
    sizes: [{ id: "oak", label: "Oak", sku: "MIRA-OAK", price: 1500, stock: 3, trackStock: true, enabled: true }] };
  const cart = addCommerceItem([], product);
  assert.equal(cart[0].sku, "MIRA-OAK");
  assert.equal(cart[0].price, 13500);
  assert.equal(cart[0].deliveryEligible, false);
  assert.equal(cart[0].trackStock, true);
  assert.equal(cart[0].stock, 3);
  assert.equal(addCommerceItem(cart, product)[0].quantity, 2);
  assert.equal(addCommerceItem(addCommerceItem(cart, product), product)[0].quantity, 3);
  assert.equal(addCommerceItem(addCommerceItem(addCommerceItem(cart, product), product), product)[0].quantity, 3);
});

test("retail cart prevents adding a sold-out single variant and caps quantity at available stock", () => {
  const soldOut = { ...chair, sizes: [{ id: "standard", label: "Standard", price: 0, stock: 0, trackStock: true }] };
  assert.deepEqual(addCommerceItem([], soldOut), []);
  const limited = { ...chair, sizes: [{ id: "standard", label: "Standard", price: 0, stock: 1, trackStock: true }] };
  const cart = addCommerceItem([], limited);
  assert.equal(changeCommerceQuantity(cart, cart[0].id, 1)[0].quantity, 1);
});


test("cart lines preserve selected variant keys, option IDs and option snapshots", () => {
  const product = {
    id: "product-uuid",
    name: "Cotton Shirt",
    sku: "SHIRT-001",
    price: 1200,
    sizes: [{ id: "black-m", label: "Black / M", sku: "SHIRT-001-BLK-M", price: 50, stock: 4, trackStock: true, enabled: true }],
    options: [{ id: "gift-wrap", name: "Gift wrap", selection: "single", required: true, values: [
      { id: "basic", label: "Basic", price: 0 }, { id: "premium", label: "Premium", price: 60 }
    ] }]
  };
  const line = createCommerceCartLine(product, { variantId: "black-m", options: { "gift-wrap": "premium" }, quantity: 2 });
  assert.equal(line.productId, "product-uuid");
  assert.equal(line.variantKey, "black-m");
  assert.deepEqual(line.options, { "gift-wrap": "premium" });
  assert.equal(line.price, 1310);
  assert.equal(line.sku, "SHIRT-001-BLK-M");
  assert.equal(line.quantity, 2);
  assert.deepEqual(line.selectedOptionSnapshot, [{ groupId: "gift-wrap", groupName: "Gift wrap", id: "premium", label: "Premium", price: 60 }]);
});

test("cart line validation rejects missing required options and insufficient variant stock", () => {
  const product = {
    id: "product-uuid", name: "Gift Box", price: 100,
    sizes: [{ id: "standard", label: "Standard", price: 0, stock: 1, trackStock: true }],
    options: [{ id: "wrap", name: "Wrapping", selection: "single", required: true, values: [{ id: "classic", label: "Classic", price: 0 }] }]
  };
  assert.throws(() => createCommerceCartLine(product, { variantId: "standard", options: {} }), /Choose an option/);
  assert.throws(() => createCommerceCartLine(product, { variantId: "standard", options: { wrap: "classic" }, quantity: 2 }), /does not have enough stock/);
});


test("product-level stock also caps each selected variant in the cart", () => {
  const product = {
    id: "shirt-uuid", name: "Cotton Shirt", price: 100,
    globalStock: 2,
    sizes: [{ id: "black-m", label: "Black / M", sku: "SHIRT-BLK-M", price: 0, stock: 5, trackStock: true }]
  };
  const cart = addCommerceItem([], product);
  assert.equal(cart[0].stock, 2);
  assert.equal(addCommerceItem(addCommerceItem(cart, product), product)[0].quantity, 2);
  assert.equal(changeCommerceQuantity(cart, cart[0].id, 2)[0].quantity, 2);
});


test("selected variant keys cannot fall back to the product base item", () => {
  const product = {
    id: "chair-uuid", name: "Chair", price: 100,
    sizes: [{ id: "oak", label: "Oak", price: 0, stock: null }]
  };
  assert.throws(() => createCommerceCartLine(product, { variantId: "retired-variant" }), /no longer available/);
});

test("global stock limits the selected variant even when the variant has more stock", () => {
  const product = {
    id: "shirt-uuid", name: "Cotton Shirt", price: 100, globalStock: 2,
    sizes: [{ id: "black-m", label: "Black / M", sku: "SHIRT-BLK-M", price: 0, stock: 5, trackStock: true }]
  };
  const line = createCommerceCartLine(product, { variantId: "black-m" });
  assert.equal(line.stock, 2);
  assert.equal(addCommerceItem(addCommerceItem([], product), product)[0].quantity, 2);
});
