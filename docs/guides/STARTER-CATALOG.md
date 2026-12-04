# FrontendForge full website starter catalog

Each starter is a complete designed multi-section website route included in the master project. The Forge card's **Preview full site** link opens the actual route; choosing a starter also sets the generated client's business layout, starter identity and sample catalog structure.

| Starter | Preview route | Designed page sections | Reusable interactions |
|---|---|---|---|
| Ecommerce storefront | `/templates/ecommerce` | Header, editorial hero, collections, product grid, brand story, contact and footer | Search and category filters, persistent wishlist/cart, quantity controls, subtotal and WhatsApp/email enquiry |
| Restaurant website | `/templates/restaurant` | Dark photographic hero, restaurant story, menu highlights, visit details, reservation CTA and footer | Shared layout, buttons, section headings, reservation/contact links |
| Cafe & bakery | `/templates/cafe` | MACHI hero, drink favorites, story, lifestyle photography, visit details and footer | Shared buttons/badges, drink cards, branded online ordering experience |
| Food delivery & takeaway | `/templates/food-delivery` | Food hero, menu, how-it-works, contact and footer | Shared menu items, add-to-cart actions, browser-local demo cart |
| Grocery storefront | `/templates/grocery` | Fresh-market hero, categories, product grid, store promise, contact and footer | Shared product cards, categories and browser-local demo cart |
| Furniture & home store | `/templates/furniture` | Editorial chair hero, shop-by-room categories, product grid, room inspiration, brand story, showroom contact and footer | Category filters, local enquiry bag, quantity controls and WhatsApp enquiry handoff |

## Shared system

The complete starter system also includes:

- Reusable UI: buttons, badges, cards, breadcrumbs, category pills, price display, forms, notices, promo banners, FAQs, business hours, image captions, product cards and menu items.
- Food ordering experience: product categories, size variants, add-ons, cart quantities, item removal, pickup/delivery choice, delivery fee calculation and WhatsApp order handoff.
- Client website generator: brand configuration, logo/photo paths, colors, typography, page section toggles, component layout variants, product/menu data and a separate client project folder.
- QA and delivery documentation: integration plan, privacy/security reminders, accessibility and responsiveness checklist, launch checklist and client setup instructions.

## Structured product catalog and order rules

The Studio builder's **Components** stage includes a structured catalog editor. Each product can have:
- A unique product SKU and a unique SKU for every sellable variant.
- Variant-level selling price, active/inactive status and stock quantity.
- Stock left blank to mean not tracked, or set to `0` to mark that variant sold out.
- Product option groups with either a single choice or multiple choices, required or optional, and per-choice price adjustments.
- A delivery-eligibility toggle for pickup-only products.

Business-wide order settings include a delivery fee, a minimum order value and a free-delivery threshold. These are saved in the generated `src/config/client-project.json` file. Retail cart and checkout screens show the relevant basket messages and stop checkout below the configured minimum; pickup-only products prevent a delivery request.

Existing pipe-delimited starter rows remain readable for backwards compatibility and are converted into the structured product format when a client project is generated.

## Important demo boundaries

The included carts and wishlists are browser-local demonstrations. WhatsApp order handoff prepares a message for the customer to review and send. It does not store orders on a server, charge a payment method, confirm inventory or arrange a courier. Real production flows need the client's selected provider, server-side integration and end-to-end verification.

Replace demo product copy, prices, remote photos, contact details, addresses, policies and testimonials with client-approved content before launch.

## Furniture & home store

Route: `/templates/furniture`

A calm, editorial furniture storefront inspired by the supplied Beetle Pro reference: neutral materials, a chair-led hero, shop-by-room categories, featured products, room inspiration, brand story and showroom contact. The product area includes category filters and a local enquiry bag that prepares a WhatsApp enquiry; it is not a payment checkout or stock system. Replace the sample brand, ETB prices, imagery, WhatsApp number, showroom address and opening hours before launch.
