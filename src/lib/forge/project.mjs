import { getNichePages, getNicheNavigation } from "./niche-pages.mjs";
import { slugify } from "./slug.mjs";
import { normalizeSectionContent, normalizeSectionStyles } from "./editor-config.mjs";
import { normalizeCatalogProducts } from "./catalog-model.mjs";
export { slugify } from "./slug.mjs";
export const STARTERS = {
  ecommerce: { route: "/templates/ecommerce", label: "Ecommerce storefront", businessType: "shop" },
  restaurant: { route: "/templates/restaurant", label: "Restaurant website", businessType: "food" },
  cafe: { route: "/templates/cafe", label: "Cafe & bakery", businessType: "food" },
  foodDelivery: { route: "/templates/food-delivery", label: "Food delivery & takeaway", businessType: "food" },
  grocery: { route: "/templates/grocery", label: "Grocery storefront", businessType: "shop" },
  furniture: { route: "/templates/furniture", label: "Furniture & home store", businessType: "shop" }
};

export const SECTION_IDS = [
  "header", "hero", "catalog", "collections", "roomInspiration", "about", "gallery", "testimonials", "faq", "location", "booking", "contact", "footer"
];

const INTEGRATION_KEYS = ["booking", "ordering", "payment", "delivery", "inventory", "contact"];
const HEX = /^#[0-9a-fA-F]{6}$/;

function safeText(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function safeUrl(value) {
  const url = safeText(value, 1000);
  if (!url) return "";
  if (url.startsWith("/")) return url.startsWith("//") ? "" : url;
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol) || parsed.username || parsed.password) return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

function parseOptionList(value) {
  return String(value || "").split(",").map((part, index) => {
    const [labelPart, pricePart = "0"] = part.split(":");
    const label = safeText(labelPart, 60);
    const price = Number(pricePart.trim());
    if (!label) return null;
    return { id: slugify(label) || `option-${index + 1}`, label, price: Number.isFinite(price) ? Math.max(0, price) : 0 };
  }).filter(Boolean);
}

export function parseCatalogText(text = "") {
  const legacyProducts = String(text).split(/\r?\n/).map((line) => line.trim()).filter(Boolean).slice(0, 60).map((line, index) => {
    const [namePart, categoryPart = "Featured", descriptionPart = "", pricePart = "0", sizesPart = "Regular:0", addonsPart = "", imagePart = ""] = line.split("|");
    const name = safeText(namePart, 90);
    const price = Number(String(pricePart).replace(/[^\d.]/g, ""));
    if (!name || !Number.isFinite(price) || price < 0) return null;
    return {
      id: slugify(name) || `item-${index + 1}`,
      name,
      category: safeText(categoryPart, 50) || "Featured",
      description: safeText(descriptionPart, 220),
      price,
      emoji: "🍽️",
      sizes: parseOptionList(sizesPart),
      addons: parseOptionList(addonsPart),
      image: safeUrl(imagePart),
      alt: name,
      deliveryEligible: true
    };
  }).filter(Boolean);
  return normalizeCatalogProducts(legacyProducts);
}

export function normalizeForgePayload(input = {}) {
  const template = safeText(input.template, 40);
  if (!STARTERS[template]) throw new Error("Choose one of the available website starters.");

  const brandInput = input.brand || {};
  const businessInput = input.business || {};
  const contactInput = input.contact || {};
  const name = safeText(brandInput.name, 80);
  if (name.length < 2) throw new Error("Enter a business or brand name (at least 2 characters).");
  const slug = slugify(brandInput.slug || name);
  if (!slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error("Enter a valid project folder name using letters, numbers and hyphens.");

  const themeInput = input.theme || {};
  const theme = {};
  for (const key of ["primary", "secondary", "background", "surface", "text", "muted", "accent"]) {
    const value = safeText(themeInput[key], 7);
    if (!HEX.test(value)) throw new Error(`Choose a valid ${key} color.`);
    theme[key] = value;
  }

  const sections = [...new Set((Array.isArray(input.sections) ? input.sections : []).filter((item) => SECTION_IDS.includes(item)))];
  if (!sections.includes("header")) sections.unshift("header");
  if (!sections.includes("hero")) sections.unshift("hero");
  if (!sections.includes("footer")) sections.push("footer");

  const incomingIntegrations = input.integrations || {};
  const integrations = {};
  for (const key of INTEGRATION_KEYS) {
    const entry = incomingIntegrations[key] || {};
    integrations[key] = {
      provider: safeText(entry.provider, 100) || "Not selected",
      publicUrl: safeUrl(entry.publicUrl ?? entry.url),
      notes: safeText(entry.notes, 300),
      status: "planned"
    };
  }

  const incomingProducts = Array.isArray(input.products)
    ? input.products
    : parseCatalogText(input.catalogText || "");
  const products = normalizeCatalogProducts(incomingProducts).map((product) => ({
    ...product,
    image: safeUrl(product.image),
    alt: safeText(product.alt || product.name, 90)
  }));
  if (sections.includes("catalog") && products.length === 0) {
    throw new Error("Add at least one product or menu item, or turn off the catalog section.");
  }

  const orderedSections = Array.isArray(input.orderedSections) && input.orderedSections.length
    ? [...new Set(input.orderedSections.filter((item) => SECTION_IDS.includes(item)))]
    : [...sections];
  if (!orderedSections.includes("header")) orderedSections.unshift("header");
  if (!orderedSections.includes("hero")) {
    const headerIdx = orderedSections.indexOf("header");
    orderedSections.splice(headerIdx + 1, 0, "hero");
  }
  if (!orderedSections.includes("footer")) orderedSections.push("footer");

  const contact = {
    phone: safeText(contactInput.phone, 40),
    whatsapp: safeText(contactInput.whatsapp, 40),
    email: safeText(contactInput.email, 120),
    website: safeUrl(contactInput.website)
  };
  const orderingProvider = integrations.ordering.provider;
  const databaseOrderingEnabled = orderingProvider === "FrontendForge Store Orders (Supabase)";
  if (databaseOrderingEnabled && !["ecommerce", "grocery"].includes(template)) {
    throw new Error("FrontendForge Store Orders (Supabase) is currently supported for Ecommerce and Grocery storefronts.");
  }
  const storeSlug = safeText(businessInput.storeSlug, 70).toLowerCase();
  if (databaseOrderingEnabled && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(storeSlug)) {
    throw new Error("Enter the existing Supabase store slug before enabling FrontendForge Store Orders (Supabase).");
  }
  if (databaseOrderingEnabled && products.length === 0) {
    throw new Error("Add at least one product before enabling database storefront orders.");
  }
  const orderEnabled = orderingProvider === "FrontendForge WhatsApp ordering" && products.length > 0;
  if (orderEnabled && !String(contact.whatsapp || contact.phone).replace(/\D/g, "")) {
    throw new Error("Add the client's WhatsApp or phone number before enabling FrontendForge WhatsApp ordering.");
  }

  return {
    schemaVersion: 2,
    engine: "FrontendForge Universal White-Label Engine",
    engineVersion: "3.5.0",
    starterVersion: "3.5.0",
    sourceVersion: "3.5.0",
    createdAt: new Date().toISOString(),
    template,
    templateLabel: STARTERS[template].label,
    businessType: STARTERS[template].businessType,
    slug,
    brand: {
      name,
      tagline: safeText(brandInput.tagline, 150),
      description: safeText(brandInput.description, 600),
      logoUrl: safeUrl(brandInput.logoUrl),
      heroImageUrl: safeUrl(brandInput.heroImageUrl),
      galleryImages: String(brandInput.galleryImages || "").split(/\r?\n|,/).map(safeUrl).filter(Boolean).slice(0, 8)
    },
    business: {
      address: safeText(businessInput.address, 250),
      hours: safeText(businessInput.hours, 250),
      currency: safeText(businessInput.currency, 8).toUpperCase() || "ETB",
      deliveryFee: Math.max(0, Number(businessInput.deliveryFee) || 0),
      minimumOrderValue: Math.max(0, Number(businessInput.minimumOrderValue) || 0),
      freeDeliveryThreshold: Math.max(0, Number(businessInput.freeDeliveryThreshold) || 0),
      storeSlug: databaseOrderingEnabled ? storeSlug : "",
      fulfillment: !incomingIntegrations.delivery?.provider || incomingIntegrations.delivery.provider === "Not selected" || incomingIntegrations.delivery.provider === "Pickup only" ? ["pickup"] : ["pickup", "delivery"],
      locale: safeText(businessInput.locale, 20) || "en-ET"
    },
    contact,
    theme,
    font: safeText(input.font, 80) || "Manrope + DM Sans",
    componentStyles: {
      header: ["standard", "centered", "bold"].includes(input.componentStyles?.header) ? input.componentStyles.header : "standard",
      hero: ["split", "centered", "photo-led"].includes(input.componentStyles?.hero) ? input.componentStyles.hero : "split",
      catalog: ["cards", "list", "editorial"].includes(input.componentStyles?.catalog) ? input.componentStyles.catalog : "cards",
      buttons: ["pill", "rounded", "square"].includes(input.componentStyles?.buttons) ? input.componentStyles.buttons : "pill"
    },
    sections,
    orderedSections,
    sectionContent: normalizeSectionContent(input.sectionContent),
    sectionStyles: normalizeSectionStyles(input.sectionStyles),
    products,
    integrations,
    orderEnabled,
    pageRoutes: getNichePages(template).map(({ slug, label, title, type }) => ({ slug, label, title, type })),
    navigation: getNicheNavigation(template)
  };
}

export function makeIntegrationPlan(config) {
  const lines = [
    `# Integration plan — ${config.brand.name}`,
    "",
    `Starter: ${config.templateLabel}`,
    `Project slug: ${config.slug}`,
    ...(config.business.storeSlug ? [`Connected Supabase store slug: ${config.business.storeSlug}`] : []),
    "",
    "Selections below are setup requirements, not live connections. Approved public hosted URLs may be shown as links; never enter private API endpoints or credentials here. Add credentials only in a private local .env file or your hosting provider's secret manager.",
    "",
    "| Area | Selected tool | Status | Approved public link | Notes |",
    "|---|---|---|---|---|"
  ];
  for (const [key, item] of Object.entries(config.integrations)) {
    lines.push(`| ${key} | ${item.provider.replaceAll("|", "\\|")} | ${item.provider === "Not selected" ? "Not selected" : "Planned — credentials/setup required"} | ${item.publicUrl || "—"} | ${item.notes.replaceAll("|", "\\|")} |`);
  }
  if (config.integrations.ordering.provider === "FrontendForge Store Orders (Supabase)") {
    lines.push("", "## Live Supabase storefront orders", "", `- Store slug: \`${config.business.storeSlug}\``, "- The generated ecommerce/grocery catalog reads active products from `/api/storefront/[slug]/products`.", "- Checkout submits product IDs, variant keys, option IDs and quantities to the public order endpoint. Database prices, stock, required options, delivery eligibility and order totals are revalidated by the `create_store_order_with_tracking` SQL function (which calls the server-priced order RPC).", "- Customers receive a one-time 32-character tracking code; only its SHA-256 hash is stored. Keep the raw code private to use the track-order page.", "- Store Admin supports Chapa online checkout, pay at pickup, cash on delivery and bank transfer. Chapa is enabled only for ETB stores and uses its hosted v1 initialize/verify API. Configure CHAPA_SECRET_KEY and CHAPA_WEBHOOK_SECRET as server-only secrets, and register https://<client-domain>/api/webhooks/chapa in the Chapa dashboard. Chapa payments are marked paid only after server verification of reference, amount and currency. The hosted checkout shows methods enabled on the merchant account; Telebirr availability depends on that account. Offline payments are reconciled by Store Admin; refunds must be initiated with the provider.", "- Configure the Supabase server environment variables and apply migrations 0001–0005 before enabling the storefront in production.", "");
  }
  lines.push(
    "",
    "## Before launch",
    "",
    "- [ ] Confirm provider accounts, ownership and approval with the client.",
    "- [ ] Obtain API documentation and credentials from the client/provider.",
    "- [ ] Add secrets to local `.env.local` or the deployment secret manager; never commit secrets.",
    "- [ ] Implement and test the provider adapter and webhook verification where applicable.",
    "- [ ] Test success, failure, duplicate, cancellation and refund paths as appropriate.",
    "- [ ] Confirm privacy, retention, consent, tax and consumer-protection requirements.",
    "",
    "## Environment variable placeholders",
    "",
    "See `.env.client.example`. These are placeholders only; provider-specific names may differ.",
    ""
  );
  return lines.join("\n");
}

export function makeClientReadme(config) {
  const primaryCatalogRoute = ["furniture", "ecommerce", "grocery"].includes(config.template) ? "shop" : "menu";
  const databaseStoreOrders = config.integrations?.ordering?.provider === "FrontendForge Store Orders (Supabase)";
  return `# ${config.brand.name} — Client Website

Generated by FrontendForge Universal White-Label Engine from the **${config.templateLabel}** starter.

## Run locally

\`\`\`bash
npm ci
npm run dev
\`\`\`

Open http://localhost:3000.

## Generated customer routes

- \`/\` — branded homepage
- \`/${primaryCatalogRoute}\` — product catalog or food menu
- \`/about\`, \`/contact\`, \`/faq\` — business information and customer support
- \`/products/[slug]\` — data-driven product or menu item detail pages
- \`/collections\` and \`/collections/[slug]\` — collection and category browsing where supported
- \`/delivery\`, \`/visit\`, \`/reservations\`, \`/shipping-returns\` or \`/care-guide\` — niche-specific pages when relevant
- \`/cart\` and \`/checkout\` — persistent cart and ${databaseStoreOrders ? "live Supabase order submission" : "customer enquiry flow"} where supported
- ${databaseStoreOrders ? "/track-order and /payment-return — private order tracking and payment verification" : "Database order tracking is enabled when a store-backed checkout is configured"}
- \`/order\` and \`/order/${config.slug}\` — ordering handoff when enabled

Only pages relevant to the selected niche are generated. Master demo routes and Studio-only routes are excluded. All generated pages use the same client configuration, navigation, theme and business data.

## Edit this client website locally

Run \`npm run dev\` and open \`http://localhost:3000/studio\`. The local Client Website Editor lets you update brand copy, logo and hero images, palette, typography, layout styles, contact information, business hours, currency, delivery fee, minimum order, free-delivery threshold, product variants, SKUs, variant stock, option groups and delivery eligibility. Saving writes to \`src/config/client-project.json\`. The editor and API are local-development-only and are disabled in production.

Use the image upload controls (JPG, PNG, WebP or AVIF; maximum 8 MB) or place image files inside \`public/\` and use paths such as \`/images/hero.webp\`. Uploaded assets are stored in \`public/images/client-assets/\`.

## Client configuration

Edit \`src/config/client-project.json\` to update:
- Brand name, logo, tagline, description and images
- Primary, secondary, background, surface, text, muted and accent colors
- Typography and reusable header, hero, catalog and button styles
- Selected page sections and their display order
- Products/menu items, prices, categories, options, descriptions and images
- Contact details, business address, hours, currency, locale and delivery fee
- Approved hosted integration links

Place local images inside \`public/\` and reference them with paths such as \`/images/hero.webp\`. Remote images should use approved HTTPS URLs.

## Front-end functionality and optional integrations

The customer-facing website is a standalone front-end project. It runs locally without a database, payment gateway, hosted domain or external API credentials. Product catalogs, search, category browsing, product details, browser cart, variant and option selection, delivery and pickup choices, order summaries, contact forms and enquiry handoffs are included in the generated project.

When WhatsApp ordering is enabled, the order page prepares a message for the customer to review and send in WhatsApp. This is an enquiry handoff, not a payment or a confirmed server-side order. When no ordering provider is selected, customers can still browse the site and use its contact pages.

${databaseStoreOrders ? `When **FrontendForge Store Orders (Supabase)** is selected, the ecommerce/grocery storefront reads products from the connected store slug \`${config.business.storeSlug}\`. Product selections and customer details are submitted to the secure order endpoint. Prices, required options, delivery rules, stock and totals are recalculated by the database. Customers receive a one-time 32-character tracking code; only its SHA-256 hash is stored. The Store Admin supports Chapa online checkout, pay at pickup, cash on delivery and bank transfer. Chapa uses its hosted v1 API; server-side verification checks the transaction reference, amount and currency before marking an order paid. Configure CHAPA_SECRET_KEY and CHAPA_WEBHOOK_SECRET as server-only environment variables, and register /api/webhooks/chapa in the Chapa dashboard. The hosted page shows payment methods enabled on the merchant account; Telebirr availability depends on that account. Offline payments are reconciled by Store Admin staff. Refunds must be initiated with the provider; signed refund/reversal notifications flag the order for staff review.` : ""}

${databaseStoreOrders ? "This export is configured for a connected Supabase store. It requires the client Supabase migrations, server credentials and membership setup before live order management can operate. Chapa additionally requires merchant credentials, a registered webhook and sandbox-to-live verification." : "Database, admin and provider scaffolding is optional future integration work. It is not required to run, edit locally, build or hand over this front-end website."} See \`docs/INTEGRATION-PLAN.md\` only when the client is ready to scope those extensions. Never place private API keys in browser code or \`src/config/client-project.json\`.

## Optional deployment when the client is ready

This folder is a standalone Next.js application. It does not call the FrontendForge Studio at runtime. Deploy this project from its own repository or hosting project, and connect its own domain.

1. Create a separate Git repository for this customer project and push this folder (do not include \`.env.local\` or private keys).
2. Create a separate hosting project using this repository. Set the build command to \`npm run build\` and the start command to \`npm run start\` (or use the hosting provider's Next.js preset).
3. Configure the customer's domain and HTTPS in that hosting project.
4. If persistent catalog, orders and admin operations are required, provision a dedicated Supabase project for this customer, apply migrations 0001–0005, create the owner in Supabase Auth and add that user to \`store_members\` for this store.
5. Set \`SUPABASE_URL\`, \`SUPABASE_ANON_KEY\`, \`SUPABASE_SERVICE_ROLE_KEY\`, \`NEXT_PUBLIC_SITE_URL\` and \`PUBLIC_SITE_ORIGINS\` in the hosting provider's server environment. Never expose the service-role key in a \`NEXT_PUBLIC_\` variable.
6. Verify the public storefront, \`/admin\`, order API and product API on the deployed domain.

Each customer can use a separate hosting project, domain, and Supabase project. The included schema also supports multiple stores in one Supabase project, but use that only when you intentionally operate a shared multi-store backend and have reviewed tenant isolation.

## Browser QA

Install the locked client dependencies with \`npm ci\`, install Chromium once with \`npm run install:e2e\`, then run \`npm run test:e2e\`. Desktop and mobile tests cover the homepage, configured pages, product details, ordering, retail checkout and mobile overflow. Browser tests require Chromium.

## FrontendForge runtime updates

This project records the version and file hashes of its managed local-editor runtime in \`frontendforge-runtime.json\`. From the FrontendForge master project, run \`npm run upgrade:client-runtime -- ${config.slug}\` after a runtime release. The updater only replaces unchanged managed files; if a client edited one, it reports a conflict and leaves the project untouched. Legacy projects without a runtime baseline need a manual review or regeneration before they can be upgraded automatically.

## Before deployment

1. Replace sample copy, images, product data, prices, phone numbers, addresses and hours with client-approved information.
2. Confirm image licenses, image paths and accessible alt text.
3. Test every navigation link, product detail route, form and action.
4. Test cart/order handoff and all selected provider integrations end to end.
5. Test keyboard navigation, focus visibility, color contrast and mobile layouts.
6. Run \`npm run audit:client\`, \`npm run test:e2e\` and \`npm run build\`; complete \`docs/CLIENT-QA-CHECKLIST.md\`.
7. Add legal pages, privacy information, analytics and domain settings as agreed with the client.

`;
}

export function makeClientHandoverDoc(config) {
  return `# ${config.brand.name} — Project Handover Package

Generated: ${new Date().toISOString().split("T")[0]}
Starter: **${config.templateLabel}** (v${config.starterVersion || "3.2.0"})
Project slug: \`${config.slug}\`

---

## 1. Executive Summary & Deliverables

This website was built for **${config.brand.name}** as an independent application. It contains all client-configured branding, color tokens, responsive page sections, catalog data, and operational integration handoffs.

### Key Deliverables:
- Standalone Next.js application codebase with no dependencies on the master builder.
- Configured client theme using the client's brand palette (\`${config.theme.primary}\` / \`${config.theme.secondary}\`).
- Product/Menu catalog containing ${config.products.length} sample/configured item(s); client approval is required before publication.
- Pre-flight automated quality audit and verification report.
- Standalone front-end setup, local editing and customer handover documentation.
- Optional integration notes for future database, payment and provider work.
- Local-only Client Website Editor for brand, theme, content and catalog updates.
- Desktop/mobile browser QA scaffold and release/handover instructions.
- Live database provisioning, payment processing and a deployed domain are not included in this front-end milestone.

---

## 2. Brand & Asset Configuration

All editable brand information is centralized in:
\`\`\`text
src/config/client-project.json
\`\`\`

| Field | Configured Value |
|---|---|
| Business Name | ${config.brand.name} |
| Tagline | ${config.brand.tagline || "—"} |
| Primary Color | \`${config.theme.primary}\` |
| Typography | ${config.font} |
| Phone | ${config.contact.phone || "—"} |
| WhatsApp | ${config.contact.whatsapp || "—"} |
| Email | ${config.contact.email || "—"} |
| Address | ${config.business.address || "—"} |
| Currency | ${config.business.currency} |

---

## 3. Operational Integrations

See \`docs/INTEGRATION-PLAN.md\` for the full integration checklist.
- Ordering status: ${config.orderEnabled ? "WhatsApp Order Handoff enabled" : "Not enabled / Link-out only"}
- Environment configuration: Copy \`.env.client.example\` to \`.env.local\` to store server credentials securely.

---

## 4. Pre-Launch Quality & Verification Sign-Off

Run the client audit suite, browser QA and production build before launch:
\`\`\`bash
npm run audit:client
npm run test:e2e
npm run build
\`\`\`

The /studio editor is local-development-only and must not be exposed as a production admin interface.

Verify all items in \`docs/CLIENT-QA-CHECKLIST.md\`:
- [ ] Brand name, logo, and favicon checked.
- [ ] All placeholder text replaced with client-verified copy.
- [ ] Contact numbers and WhatsApp links tested on real devices.
- [ ] Catalog prices, currencies, and descriptions signed off by client.
- [ ] Responsive navigation and contrast verified at mobile and desktop sizes.
- [ ] Production build succeeds without warnings or console errors.
`;
}
