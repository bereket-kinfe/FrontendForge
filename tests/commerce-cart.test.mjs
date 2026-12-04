import test from "node:test";
import assert from "node:assert/strict";
import { addCommerceItem, changeCommerceQuantity, commerceCartTotals, filterCommerceProducts } from "../src/lib/commerce-cart.mjs";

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
  assert.equal(changeCommerceQuantity(cart, chair.id, 1)[0].quantity, 1);
});
