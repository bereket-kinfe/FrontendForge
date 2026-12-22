import test from "node:test";
import assert from "node:assert/strict";
import { validateClientEditableConfig } from "../templates/client-runtime/src/lib/client-config-validation.mjs";

const base = {
  schemaVersion: 2,
  slug: "client-demo",
  brand: { name: "North House", tagline: "Live simply", description: "Furniture for good living", logoUrl: "/brand-logo.svg", heroImageUrl: "/images/hero.webp", galleryImages: [] },
  business: { address: "Bole, Addis Ababa", hours: "Mon-Sat 9-6", currency: "ETB", deliveryFee: 80, minimumOrderValue: 300, freeDeliveryThreshold: 1200, fulfillment: ["pickup", "delivery"], locale: "en-ET" },
  contact: { phone: "+251911123456", whatsapp: "+251911123456", email: "hello@north.example", website: "" },
  theme: { primary: "#58624F", secondary: "#E8E5DC", background: "#F5F3EE", surface: "#FFFEFA", text: "#202321", muted: "#77796F", accent: "#D9D5C8" },
  font: "Manrope + DM Sans",
  componentStyles: { header: "standard", hero: "split", catalog: "cards", buttons: "rounded" },
  products: [{ id: "mira-chair", name: "Mira Chair", category: "Seating", description: "An oak chair", price: 24900, image: "/images/chair.webp", alt: "Mira Chair", dimensions: "80 x 70 cm", materials: "Oak and linen", sizes: [{ id: "natural", label: "Natural oak", price: 0 }], addons: [], inStock: true }]
};

test("client editor accepts branding, palette, contact and catalog updates", () => {
  const incoming = structuredClone(base);
  incoming.brand.name = "North House Studio";
  incoming.theme.primary = "#324B3A";
  incoming.contact.email = "team@northhouse.example";
  incoming.products[0].price = 29900;
  const result = validateClientEditableConfig(base, incoming);
  assert.equal(result.ok, true);
  assert.equal(result.config.brand.name, "North House Studio");
  assert.equal(result.config.theme.primary, "#324B3A");
  assert.equal(result.config.products[0].price, 29900);
  assert.equal(result.config.slug, base.slug, "project slug must remain fixed by the editor");
});

test("client editor rejects unsafe asset URLs and invalid colors", () => {
  const incoming = structuredClone(base);
  incoming.brand.heroImageUrl = "javascript:alert(1)";
  incoming.theme.primary = "red";
  const result = validateClientEditableConfig(base, incoming);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((item) => item.includes("Primary color")));
  assert.ok(result.errors.some((item) => item.includes("primary must be a six-digit hex color")));
});

test("client editor rejects duplicate product ids and invalid prices", () => {
  const incoming = structuredClone(base);
  incoming.products.push({ ...incoming.products[0], name: "Another chair", price: -1 });
  const result = validateClientEditableConfig(base, incoming);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((item) => item.includes("duplicated")));
  assert.ok(result.errors.some((item) => item.includes("price must be a number")));
});

test("editor leaves integrations, order setting and project identity unchanged", () => {
  const current = { ...structuredClone(base), integrations: { payment: { provider: "Not selected", publicUrl: "" } }, orderEnabled: true, template: "furniture" };
  const incoming = structuredClone(current);
  incoming.slug = "another-client";
  incoming.orderEnabled = false;
  incoming.integrations.payment.provider = "Injected provider";
  const result = validateClientEditableConfig(current, incoming);
  assert.equal(result.ok, true);
  assert.equal(result.config.slug, "client-demo");
  assert.equal(result.config.orderEnabled, true);
  assert.equal(result.config.integrations.payment.provider, "Not selected");
});

test("client editor preserves structured variant SKU, full price, stock, enable state and delivery eligibility", () => {
  const current = structuredClone(base);
  const incoming = structuredClone(base);
  incoming.products[0] = {
    ...incoming.products[0],
    sku: "MIRA-001",
    deliveryEligible: false,
    variants: [
      { id: "natural-oak", label: "Natural oak", sku: "MIRA-001-OAK", price: 24900, stock: 3, enabled: true },
      { id: "black-oak", label: "Black oak", sku: "MIRA-001-BLK", price: 27900, stock: 0, enabled: false }
    ],
    options: [
      { id: "finish", name: "Finish", selection: "single", required: true, values: [
        { id: "matte", label: "Matte", price: 0 }, { id: "gloss", label: "Gloss", price: 900 }
      ] }
    ]
  };
  const result = validateClientEditableConfig(current, incoming);
  assert.equal(result.ok, true);
  const product = result.config.products[0];
  assert.equal(product.sku, "MIRA-001");
  assert.equal(product.deliveryEligible, false);
  assert.deepEqual(product.variants, incoming.products[0].variants);
  assert.equal(product.options[0].required, true);
  assert.equal(product.sizes[1].stock, 0);
  assert.equal(product.sizes[1].enabled, false);
  assert.equal(product.addons[1].price, 900);
  assert.equal("_variantsJsonError" in product, false);
  assert.equal("_optionsJsonError" in product, false);
});

test("client editor converts legacy sizes and addons into structured variants and option groups", () => {
  const incoming = structuredClone(base);
  delete incoming.products[0].variants;
  incoming.products[0].sizes = [{ id: "wide", label: "Wide", price: 1200 }];
  incoming.products[0].addons = [{ id: "extra-cushion", label: "Extra cushion", price: 800 }];
  const result = validateClientEditableConfig(base, incoming);
  assert.equal(result.ok, true);
  assert.equal(result.config.products[0].variants[0].price, 26100);
  assert.equal(result.config.products[0].options[0].id, "extras");
  assert.equal(result.config.products[0].options[0].values[0].id, "extra-cushion");
});

test("client editor rejects invalid structured stock, duplicate SKUs and invalid JSON edits", () => {
  const incoming = structuredClone(base);
  incoming.products[0].sku = "MIRA-001";
  incoming.products[0].variants = [
    { id: "oak", label: "Oak", sku: "MIRA-001-OAK", price: 24900, stock: -1 },
    { id: "dark", label: "Dark", sku: "MIRA-001-OAK", price: 25900, stock: 2 }
  ];
  const result = validateClientEditableConfig(base, incoming);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((item) => item.includes("Stock for Mira Chair")));
  assert.ok(result.errors.some((item) => item.includes("SKU \"MIRA-001-OAK\" is used more than once")));
  const invalidJson = structuredClone(base);
  invalidJson.products[0]._variantsJsonError = true;
  assert.equal(validateClientEditableConfig(base, invalidJson).ok, false);
});


test("client editor preserves delivery, minimum-order, free-delivery and fulfilment settings", () => {
  const incoming = structuredClone(base);
  incoming.business.deliveryFee = 95;
  incoming.business.minimumOrderValue = 450;
  incoming.business.freeDeliveryThreshold = 1500;
  incoming.business.storeSlug = "north-house";
  incoming.business.fulfillment = ["pickup"];
  const result = validateClientEditableConfig(base, incoming);
  assert.equal(result.ok, true);
  assert.equal(result.config.business.deliveryFee, 95);
  assert.equal(result.config.business.minimumOrderValue, 450);
  assert.equal(result.config.business.freeDeliveryThreshold, 1500);
  assert.equal(result.config.business.storeSlug, "north-house");
  assert.deepEqual(result.config.business.fulfillment, ["pickup"]);
});

test("client editor rejects negative order thresholds and an empty fulfilment selection", () => {
  const incoming = structuredClone(base);
  incoming.business.minimumOrderValue = -1;
  incoming.business.freeDeliveryThreshold = -10;
  incoming.business.fulfillment = [];
  const result = validateClientEditableConfig(base, incoming);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((item) => item.includes("Minimum order value")));
  assert.ok(result.errors.some((item) => item.includes("Free-delivery threshold")));
  assert.ok(result.errors.some((item) => item.includes("Choose at least one available fulfilment method")));
});
