import fs from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import ClientProjectHome from "@/components/client/ClientProjectHome";
import ClientMultiPage from "@/components/client/ClientMultiPage";
import ClientSimpleProductDetail from "@/components/commerce/ClientSimpleProductDetail";
import ClientFoodProductDetail from "@/components/food/ClientFoodProductDetail";
import FurnitureProductDetail from "@/components/furniture/FurnitureProductDetail";
import FoodBusinessExperience from "@/components/food/FoodBusinessExperience";
import { normalizeFurnitureClientProduct } from "@/lib/furniture-store.mjs";
import { getNicheNavigation, getNichePages } from "@/lib/forge/niche-pages.mjs";
import ClientPreviewNavigation from "@/components/forge/builder/ClientPreviewNavigation";
import { isLocalForgeRequest } from "@/lib/forge/local-only.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const metadata = { robots: { index: false, follow: false } };

function makeFoodBusiness(config) {
  const { brand, business, contact, theme, products, slug, template } = config;
  return {
    slug,
    name: brand.name,
    descriptor: config.templateLabel.toUpperCase(),
    tagline: brand.tagline,
    intro: brand.description,
    currency: business.currency,
    locale: business.locale,
    whatsapp: contact.whatsapp,
    phone: contact.phone,
    email: contact.email,
    address: business.address,
    hours: business.hours,
    fulfillment: business.fulfillment,
    deliveryFee: business.deliveryFee,
    deliveryLabel: "Delivery fee",
    theme: {
      background: theme.background,
      surface: theme.surface,
      text: theme.text,
      muted: theme.muted,
      primary: theme.primary,
      primaryText: "#ffffff",
      accent: theme.accent,
      soft: theme.secondary,
      line: "#e5e5e5",
      hero: theme.primary
    },
    categories: ["All", ...new Set(products.map((item) => item.category))],
    products,
    siteLinks: getNicheNavigation(template),
    orderMode: template === "cafe" ? "cafe" : "food"
  };
}

function safePreviewPath(value) {
  const raw = typeof value === "string" && value.trim() ? value.trim() : "/";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  try {
    const parsed = new URL(raw, "https://preview.frontendforge.local");
    return parsed.origin === "https://preview.frontendforge.local" ? parsed.pathname : "/";
  } catch {
    return "/";
  }
}

function NotFoundPreview({ route }) {
  return (
    <main className="forge-preview-not-found">
      <div>
        <span>404 · PREVIEW ROUTE NOT FOUND</span>
        <h1>This page is not part of this client website.</h1>
        <p>The route <code>{route}</code> does not match a generated page or product.</p>
        <Link href="/">Return to the homepage ↗</Link>
      </div>
    </main>
  );
}

function renderPreviewRoute(config, route) {
  const { slug, template, brand, business, contact } = config;
  if (route === "/") return <ClientProjectHome config={config}/>;

  if (route === "/cart" || route === "/checkout") {
    if (["ecommerce", "grocery", "furniture"].includes(template)) {
      return <ClientMultiPage config={config} page={route.slice(1)}/>;
    }
    if (config.orderEnabled && ["cafe", "restaurant", "foodDelivery"].includes(template)) {
      return <FoodBusinessExperience business={makeFoodBusiness(config)}/>;
    }
    return <NotFoundPreview route={route}/>;
  }

  if (route === "/order" || route === `/order/${slug}`) {
    if (config.orderEnabled && ["cafe", "restaurant", "foodDelivery"].includes(template)) {
      return <FoodBusinessExperience business={makeFoodBusiness(config)}/>;
    }
    return <NotFoundPreview route={route}/>;
  }

  const segments = route.split("/").filter(Boolean);
  if (segments.length === 2 && segments[0] === "products") {
    const product = (config.products || []).find((item) => item.id === segments[1] || item.slug === segments[1]);
    if (!product) return <NotFoundPreview route={route}/>;

    if (["cafe", "restaurant", "foodDelivery"].includes(template)) {
      return <ClientFoodProductDetail product={product} config={config} navigation={getNicheNavigation(template)}/>;
    }
    if (template === "furniture") {
      return (
        <FurnitureProductDetail
          product={normalizeFurnitureClientProduct(product)}
          currency={business.currency}
          locale={business.locale}
          cartStorageKey={`frontendforge:furniture-cart:${slug}`}
          adminStorageKey={`frontendforge:furniture-admin:${slug}`}
          checkoutPath="/checkout"
          productBasePath=""
          brandName={brand.name}
        />
      );
    }
    return <ClientSimpleProductDetail product={product} config={config}/>;
  }

  if (segments.length === 2 && segments[0] === "collections") {
    return <ClientMultiPage config={config} page="collection-detail" categorySlug={segments[1]}/>;
  }

  const pageSlug = segments.length === 1 ? segments[0] : "";
  const pageDefinition = getNichePages(template).find((page) => page.slug === pageSlug);
  if (pageDefinition) return <ClientMultiPage config={config} page={pageSlug}/>;

  return <NotFoundPreview route={route}/>;
}

export default async function ActualClientWebsitePreview({ params, searchParams }) {
  const requestHeaders = await headers();
  if (!isLocalForgeRequest({ headers: requestHeaders })) notFound();

  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug || "")) notFound();

  const configPath = path.join(process.cwd(), "client-projects", slug, "src", "config", "client-project.json");
  let config;
  try {
    config = JSON.parse(await fs.readFile(configPath, "utf8"));
  } catch {
    notFound();
  }

  const query = await searchParams;
  const route = safePreviewPath(query?.path);
  const brandName = config.brand?.name || slug;
  const brandColor = config.theme?.primary || "#5b58df";

  return (
    <div className="forge-actual-preview-page">
      <div className="forge-actual-preview-toolbar">
        <div className="forge-actual-preview-toolbar-brand">
          <span style={{ background: brandColor }}>{brandName.slice(0, 1).toUpperCase()}</span>
          <div><strong>{brandName}</strong><small>Multi-page client preview · {slug} · {route}</small></div>
        </div>
        <div className="forge-actual-preview-toolbar-meta">
          <span><i/>LOCAL PREVIEW SESSION</span>
          <a href="/" target="_blank" rel="noreferrer">Return to Forge Studio ↗</a>
        </div>
      </div>
      <ClientPreviewNavigation slug={slug}>
        {renderPreviewRoute(config, route)}
      </ClientPreviewNavigation>
    </div>
  );
}
