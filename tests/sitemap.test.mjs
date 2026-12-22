import test from "node:test";
import assert from "node:assert/strict";
import { buildClientSitemapEntries } from "../src/lib/site-sitemap.mjs";

const date = new Date("2026-12-22T00:00:00.000Z");

test("client sitemap includes all configured niche pages, products and collections", () => {
  const config = {
    slug: "harvest-market",
    template: "grocery",
    pageRoutes: [{ slug: "shop" }, { slug: "collections" }, { slug: "about" }, { slug: "delivery" }, { slug: "contact" }],
    products: [{ id: "seasonal-strawberries", category: "Fresh produce" }, { id: "wildflower-honey", category: "Pantry staples" }],
    orderEnabled: true
  };
  const entries = buildClientSitemapEntries(config, "https://harvest.example", date);
  const urls = new Set(entries.map((entry) => new URL(entry.url).pathname));
  for (const route of ["/", "/shop", "/collections", "/about", "/delivery", "/contact", "/products/seasonal-strawberries", "/products/wildflower-honey", "/collections/fresh-produce", "/collections/pantry-staples", "/order/harvest-market"]) {
    assert.ok(urls.has(route), "missing sitemap route: " + route);
  }
  assert.equal(entries.every((entry) => entry.lastModified === date), true);
});

test("client sitemap excludes disabled ordering, cart and checkout URLs", () => {
  const config = {
    slug: "cafe-demo",
    pageRoutes: [{ slug: "menu" }, { slug: "about" }, { slug: "contact" }],
    products: [{ id: "latte", category: "Coffee" }],
    orderEnabled: false
  };
  const urls = buildClientSitemapEntries(config, "https://cafe.example").map((entry) => new URL(entry.url).pathname);
  assert.ok(urls.includes("/products/latte"));
  assert.ok(!urls.includes("/order/cafe-demo"));
  assert.ok(!urls.includes("/cart"));
  assert.ok(!urls.includes("/checkout"));
});
