import fs from "node:fs";
import path from "node:path";
import { furnitureProducts } from "@/config/furniture-products";
import { getCanonicalSiteUrl } from "@/lib/site-url.mjs";

function categorySlug(value) {
  return String(value || "Featured").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function buildClientSitemapEntries(config, siteUrl, now = new Date()) {
  if (!config || !siteUrl) return [];
  const base = siteUrl instanceof URL ? siteUrl : new URL(siteUrl);
  const routes = new Set(["/"]);
  const pageRoutes = Array.isArray(config.pageRoutes) ? config.pageRoutes : [];
  const products = Array.isArray(config.products) ? config.products : [];

  for (const page of pageRoutes) {
    if (page && typeof page.slug === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(page.slug)) routes.add("/" + page.slug);
  }
  for (const product of products) {
    if (product && product.id) routes.add("/products/" + encodeURIComponent(String(product.id)));
  }
  if (pageRoutes.some((page) => page?.slug === "collections")) {
    routes.add("/collections");
    for (const product of products) {
      const slug = categorySlug(product?.category);
      if (slug) routes.add("/collections/" + encodeURIComponent(slug));
    }
  }
  if (config.orderEnabled && config.slug) routes.add("/order/" + encodeURIComponent(String(config.slug)));

  return [...routes].map((route) => ({
    url: new URL(route, base).toString(),
    lastModified: now,
    changeFrequency: route === "/" ? "weekly" : "monthly",
    priority: route === "/" ? 1 : route.startsWith("/products/") ? 0.7 : 0.6
  }));
}

export default function sitemap() {
  const siteUrl = getCanonicalSiteUrl();
  if (!siteUrl) return [];
  const configPath = path.join(process.cwd(), "src", "config", "client-project.json");
  if (fs.existsSync(configPath)) {
    try {
      const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
      return buildClientSitemapEntries(config, siteUrl);
    } catch {
      return [{ url: new URL("/", siteUrl).toString(), lastModified: new Date(), priority: 1 }];
    }
  }
  const routes = ["/", "/templates/ecommerce", "/templates/restaurant", "/templates/cafe", "/templates/food-delivery", "/templates/grocery", "/templates/furniture", ...furnitureProducts.map((product) => "/templates/furniture/products/" + product.slug)];
  return routes.map((route) => ({
    url: new URL(route, siteUrl).toString(),
    lastModified: new Date(),
    changeFrequency: route === "/" ? "weekly" : "monthly",
    priority: route === "/" ? 1 : 0.7
  }));
}
