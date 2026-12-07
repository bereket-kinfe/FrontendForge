import test from "node:test";
import assert from "node:assert/strict";
import { normalizeCatalogProducts, createEmptyCatalogProduct } from "../src/lib/forge/catalog-model.mjs";

test("normalizes product and variant SKUs, per-variant stock and delivery eligibility", () => {
  const [product] = normalizeCatalogProducts([{
    id: "cotton-shirt", name: "Cotton Shirt", sku: "shirt-001", price: 1200, deliveryEligible: false,
    variants: [
      { id: "black-m", label: "Black / M", sku: "shirt-001-black-m", price: 1250, stock: 4 },
      { id: "white-l", label: "White / L", sku: "shirt-001-white-l", price: 1300, stock: 0 }
    ]
  }]);
  assert.equal(product.sku, "SHIRT-001");
  assert.equal(product.deliveryEligible, false);
  assert.equal(product.variants[0].stock, 4);
  assert.equal(product.variants[1].stock, 0);
  assert.equal(product.sizes[0].sku, "SHIRT-001-BLACK-M");
  assert.equal(product.sizes[1].trackStock, true);
  assert.equal(product.inStock, true);
});

test("preserves required single-choice and multiple-choice product option groups", () => {
  const [product] = normalizeCatalogProducts([{
    name: "Gift Box", sku: "GIFT-01", price: 500,
    variants: [{ label: "Standard", sku: "GIFT-01-STD", price: 500 }],
    options: [
      { name: "Wrapping", selection: "single", required: true, values: [{ label: "Classic", price: 0 }, { label: "Premium", price: 75 }] },
      { name: "Extras", selection: "multiple", required: false, values: [{ label: "Card", price: 20 }] }
    ]
  }]);
  assert.equal(product.options.length, 2);
  assert.equal(product.options[0].selection, "single");
  assert.equal(product.options[0].required, true);
  assert.equal(product.options[1].selection, "multiple");
  assert.equal(product.addons.length, 3);
});

test("keeps legacy size and addon rows compatible with the structured catalog", () => {
  const [product] = normalizeCatalogProducts([{
    id: "latte", name: "Iced Latte", price: 180,
    sizes: [{ id: "regular", label: "Regular", price: 0 }, { id: "large", label: "Large", price: 45 }],
    addons: [{ id: "oat-milk", label: "Oat milk", price: 30 }]
  }]);
  assert.equal(product.variants.length, 2);
  assert.equal(product.variants[1].price, 225);
  assert.equal(product.options[0].name, "Optional extras");
  assert.equal(product.sizes[1].price, 45);
});

test("rejects duplicate product/variant SKUs, negative stock and empty option groups", () => {
  assert.throws(() => normalizeCatalogProducts([
    { name: "A", sku: "A-1", price: 10, variants: [{ label: "Standard", sku: "A-1", price: 10 }] }
  ]), /used more than once/);
  assert.throws(() => normalizeCatalogProducts([
    { name: "A", sku: "A-1", price: 10, variants: [{ label: "Standard", sku: "A-1-STD", price: 10, stock: -1 }] }
  ]), /stock must be a whole number/);
  assert.throws(() => normalizeCatalogProducts([
    { name: "A", sku: "A-1", price: 10, options: [{ name: "Choose", values: [] }] }
  ]), /needs at least one value/);
});

test("creates a valid starter product draft with independent product and variant SKUs", () => {
  const product = createEmptyCatalogProduct(2);
  assert.equal(product.sku, "ITEM-003");
  assert.equal(product.variants[0].sku, "ITEM-003-STD");
  assert.equal(product.variants[0].stock, null);
});

test("rejects duplicate variant IDs, option group IDs and option value IDs", () => {
  assert.throws(() => normalizeCatalogProducts([{
    name: "Chair", sku: "CHAIR-1", price: 100,
    variants: [
      { id: "oak", label: "Oak", sku: "CHAIR-1-OAK", price: 100 },
      { id: "oak", label: "Oak second", sku: "CHAIR-1-OAK-2", price: 110 }
    ]
  }]), /Variant ID "oak" is duplicated/);

  assert.throws(() => normalizeCatalogProducts([{
    name: "Chair", sku: "CHAIR-2", price: 100,
    options: [
      { id: "finish", name: "Finish", values: [{ id: "matte", label: "Matte" }] },
      { id: "finish", name: "Other finish", values: [{ id: "gloss", label: "Gloss" }] }
    ]
  }]), /Option group ID "finish" is duplicated/);

  assert.throws(() => normalizeCatalogProducts([{
    name: "Chair", sku: "CHAIR-3", price: 100,
    options: [
      { id: "finish", name: "Finish", values: [{ id: "matte", label: "Matte" }, { id: "matte", label: "Matte duplicate" }] }
    ]
  }]), /Option value ID "matte" is duplicated/);
});
