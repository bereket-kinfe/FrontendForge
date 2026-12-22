import fs from "node:fs";
import path from "node:path";
import { furnitureProducts } from "@/config/furniture-products";
import { getCanonicalSiteUrl } from "@/lib/site-url.mjs";
import { buildClientSitemapEntries } from "@/lib/site-sitemap.mjs";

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
