# FrontendForge business logic and domain rules

**Status:** implementation-aligned domain specification  
**Applies to:** FrontendForge Studio, generated client websites, and the optional Supabase store-order backend  
**Source of truth:** the current generator and schema migrations. This document describes what the repository implements; it does not imply that a client's database, merchant account, hosting or external provider has already been provisioned.

## 1. Product purpose and operating model

FrontendForge is a local website-production studio for freelancers and small-business website projects. An operator selects a niche starter, applies a client's brand and business information, configures pages and catalog data, generates an independent website project, and audits/builds that project for handover.

The system has three distinct layers:

1. **Studio layer:** the local application used to configure, preview, generate and manage client projects.
2. **Generated-site layer:** a standalone Next.js website copied for one client. It reads that client's normalized configuration and must not depend on future edits to the master project.
3. **Optional store-operations layer:** a client-owned Supabase/Postgres store, authenticated admin workspace, order APIs, inventory rules and payment reconciliation. This layer becomes operational only after the client provisions a Supabase project, applies the migrations, creates the store and owner, configures secrets, and tests the deployment.

A generated website is not automatically a live transactional business. A catalog, local cart, WhatsApp enquiry or public provider link must not be represented as a completed order, payment, reservation or delivery booking.

## 2. Actors and permissions

| Actor | Responsibilities | Boundaries |
|---|---|---|
| Studio operator / freelancer | Select starters, configure client websites, create project copies, audit, build and package handovers | Works in the local Studio. Creating a project does not provision a client's external services. |
| Store owner | Owns the business store and can manage store configuration, catalog and team access | Must be an authenticated Supabase user attached to the store with the owner role. |
| Store admin | Manages store settings and catalog; can review and progress orders | Actions are limited to stores where the user has an authorized membership. |
| Store staff | Reviews orders, records eligible manual payments and progresses fulfillment | Does not receive owner-only catalog/settings permissions. |
| Storefront customer | Browses public catalog, submits an order and checks its status with private tracking credentials | Cannot read the private payment ledger or other customers' orders. |
| External provider | Hosts checkout or receives a customer handoff | A selected provider or saved public URL is not proof of a live integration. |

The store database recognizes the roles `owner`, `admin` and `staff`. Owner/admin permissions are required for product and store administration. Owner/admin/staff membership is used for order review and order progression. Server APIs must authenticate the user and check membership for the target store on every protected operation; database policies and restricted RPC grants provide an additional enforcement layer.

## 3. Studio project-creation rules

### 3.1 Starter selection

A project must use one of the registered starters:

- `ecommerce`
- `restaurant`
- `cafe`
- `foodDelivery`
- `grocery`
- `furniture`

The starter registry determines the starter route, business type, niche page set and primary navigation. Page definitions are not freely invented from user-entered text; they come from the niche-page registry. Only supported page routes should be generated.

### 3.2 Client identity and slug

- A brand/business name is required and must contain at least two characters.
- The project slug is derived from the supplied slug or brand name and normalized to lowercase letters, numbers and hyphens.
- A slug identifies the local project folder and the client's configuration namespace.
- A project folder that already exists must not be overwritten by a new generation request. The operator must use a new slug or deliberately manage the existing project through the supported project-management workflow.
- Client generation runs from the local development server and uses a staging/copy process. It excludes secrets, Git history, dependencies, build output and other client-project folders.
- The master Studio and its starter source remain unchanged when a client project is generated.

### 3.3 Brand, theme and content

The generated site's visible identity comes from its client configuration: business name, tagline, description, logo, brand copy, contact details, approved images, typography, theme tokens and component variants.

The normalized theme uses the supported color tokens: `primary`, `secondary`, `background`, `surface`, `text`, `muted` and `accent`. Each configured color must be a valid six-digit hexadecimal color.

Page sections are selected from the supported section registry. The header, hero and footer are mandatory in a generated homepage. Unsupported section identifiers are discarded during normalization. Section content and visual settings are normalized before the project is written, rather than accepting arbitrary values from the editor.

### 3.4 Builder draft and design history

- The active builder session is the current working draft.
- Undo/redo operates on an in-memory history with a maximum of 50 snapshots.
- Automatic draft recovery is stored in the current browser's local storage.
- Named design versions are stored in that browser's local storage, up to 20 versions per client slug.
- These draft and version records are not cloud-synchronized, are not shared across devices and are not automatically included in the client handover ZIP.
- The generated-site preview is the fidelity check for the saved client configuration. The editor canvas is a draft editing surface, not a replacement for testing the generated project itself.

## 4. Catalog and product rules

The Studio supports legacy pipe-delimited catalog rows for compatibility, but new/normalized data should use structured product records.

### 4.1 Product identity and availability

A product carries its identity, name, description, category, images, SKU, base price, active state, delivery eligibility and optional structured variants/options. A product must belong to the store whose catalog is being queried or ordered from.

Only active products from an active store are publicly visible. An inactive product cannot be selected for a new database-backed order.

### 4.2 Variants and stock

- A product can have structured variants with their own stable variant key, SKU, label, price, active state and stock.
- A product may have between 1 and 40 variants when its structured variant catalog is saved.
- Variant keys use lowercase letters, numbers and hyphens. Variant labels and SKUs are validated; SKUs must be unique within their defined product/catalog constraints.
- A configured product with multiple active variants requires the customer to select an available variant. A single active variant can be selected by the server when the request omits the variant key.
- If a product has configured variant records, an order line must resolve to an active variant belonging to that exact product. An inactive or cross-product variant must be rejected.
- A legacy product with no variant records can use its base product price. This is a compatibility fallback, not the preferred model for new catalog entries.
- **Stock `null` means not tracked. Stock `0` means tracked and sold out.** A non-negative integer is a tracked quantity.
- Product-wide stock and variant stock are both enforced where present. The system must not treat an untracked stock value as zero.

### 4.3 Product options and price adjustments

A product may define structured option groups, such as size, finish, toppings or add-ons. Each group defines allowed values, whether selection is required, and whether one or multiple values may be chosen. Option values may add to the unit price.

The customer submits option identifiers, not trusted prices. The server validates each selection against the configured option groups, enforces required selections and calculates the option adjustments from the stored catalog. A browser-supplied unit price, line total or order total is never authoritative.

### 4.4 Fulfillment and order thresholds

Store-level rules include accepted payment methods, whether delivery and pickup are enabled, delivery fee, minimum order value and free-delivery threshold. Product-level `delivery_eligible = false` means that product cannot be fulfilled through delivery.

For a database-backed order, the server validates the requested fulfillment method, required delivery address, store delivery/pickup availability and every product's delivery eligibility. It applies the configured minimum order and free-delivery rules.

The order calculation is conceptually:

```text
line total       = quantity × (selected variant/base price + valid option adjustments)
subtotal         = sum of all line totals
delivery fee     = configured fee, subject to fulfillment and free-delivery rules
order total      = subtotal + delivery fee
```

No tax, courier charge or discount should be invented by the frontend. Such rules require explicit implementation and configuration.

## 5. Generated website customer journeys

### 5.1 Retail and grocery

The normal browsing journey is:

```text
Shop / collection → product detail → cart → checkout / enquiry
```

Product and category routes are generated from the niche page registry and the client's catalog. Cart and wishlist behavior in the standard frontend starter is browser-local and scoped to that client. The enquiry flow prepares a WhatsApp or email message using the chosen products and quantities. The customer still reviews and sends the message, and the business must confirm availability and terms.

### 5.2 Furniture

The furniture storefront supports product details such as material, finish/color, size and quantity. Different variants are separate cart lines. The standard furniture checkout is an enquiry handoff to WhatsApp; its local demo product/stock editor is not a secure shared admin system.

### 5.3 Cafe, restaurant and food delivery

The food journey supports category browsing, product sizes and add-ons, quantity changes, cart totals, pickup/delivery choice and an order message prepared for WhatsApp. The customer must send the message and the business must confirm the order. Reservation and catering calls-to-action are contact/enquiry paths unless a separately integrated booking provider is actually configured and tested.

### 5.4 Important distinction: frontend demo versus database order

The browser-local cart and WhatsApp/email handoff are not a persisted server order. They do not reserve inventory, collect payment, notify staff automatically or confirm delivery. Database-backed ordering is a separate, optional path that requires the generated site to be explicitly configured to use the client's provisioned store API.

## 6. Database-backed store order lifecycle

### 6.1 Provisioning prerequisite

Each client business must have its own configured store in the client's Supabase project. The operator/client must apply all five migrations in order, configure Supabase environment variables, create an owner through Supabase Auth, attach that user to the store, and test the API and deployment. Project generation alone does none of these tasks.

### 6.2 Public catalog access

The public catalog endpoint exposes active catalog data for an active store. Public access is restricted to the columns and relationships needed by the storefront. Private store records, credentials, staff data and payment ledger rows are not public catalog data.

### 6.3 Order submission and server-side pricing

A customer order request must contain customer details, a supported fulfillment choice, a permitted payment method and one or more product/variant selections with valid quantities and options.

The server/database must:

1. Resolve the store by its active public slug.
2. Validate customer name and phone, enforce input-size limits and require an address for delivery.
3. Validate that the order contains 1–40 lines and each quantity is between 1 and 99.
4. Confirm each product is active and belongs to that store.
5. Validate product/variant availability, option identifiers and delivery eligibility.
6. Recalculate variant price, option adjustments, subtotal, delivery fee and total from database configuration.
7. Enforce store minimum-order and free-delivery settings.
8. Confirm that the requested payment method is enabled for that store.
9. Create a pending order and its immutable item/option snapshots.

Browser-provided amounts are ignored. Invalid or unavailable selections cause the order to be rejected rather than silently substituted.

### 6.4 Tracking privacy

When the database-backed order endpoint creates an order, the customer receives a one-time private tracking code. Only its SHA-256 hash is stored with the order. The customer must supply both the order reference and tracking code to retrieve the limited tracking summary. This code is not a staff login, payment credential or public order identifier and must not be placed in public URLs or analytics.

### 6.5 Order and inventory states

The normal order progression is:

```text
pending → confirmed → preparing → ready → completed
    └──────────────────────────────→ cancelled (when cancellation rules allow)
```

- A pending order does **not** reserve stock.
- Confirmation rechecks product and variant stock under database locks and decrements tracked quantities atomically.
- A stock conflict must stop confirmation; it must not silently oversell.
- Cancellation of a confirmed/preparing/ready unpaid order restores tracked product and variant stock.
- Completed and already-cancelled orders cannot be cancelled again.
- A paid order cannot be cancelled through the normal cancellation action. Refund/reversal reconciliation must happen first.
- A verified online payment can arrive when stock is no longer sufficient. In that case the payment remains recorded as paid and the order is flagged for staff review; staff must resolve fulfillment/refund rather than pretending the transaction did not happen.

Allowed status changes are enforced by the database RPCs, not just by hiding buttons in the interface. Staff can progress an authorized order through the allowed sequence, but cannot skip arbitrary states.

## 7. Payment and reconciliation rules

Supported payment method identifiers are:

- `chapa`
- `pay_at_pickup`
- `cash_on_delivery`
- `bank_transfer`

The store must explicitly enable the method. Chapa is enabled only for an ETB store with both server-side `CHAPA_SECRET_KEY` and `CHAPA_WEBHOOK_SECRET` configured.

### 7.1 Chapa hosted checkout

- The server initializes Chapa hosted checkout and stores a payment attempt in the private payment ledger.
- The customer is redirected to the checkout URL returned by Chapa. A browser return/redirect alone does not prove payment.
- Verification must check the provider transaction reference, amount and currency against the stored order/payment before the system marks it paid.
- Webhook signatures must be checked against the raw request body using the configured webhook secret. Critical transaction details are verified with Chapa before updating the ledger.
- Webhook events are processed idempotently. Duplicate deliveries must not double-confirm an order or decrement stock twice.
- One active Chapa attempt is reused for repeated initialization requests where applicable.
- An additional independently verified charge for an already-paid order is retained in the ledger and flagged for staff reconciliation; it must not trigger a second stock decrement.
- Chapa hosted checkout only exposes rails enabled on the merchant account. Telebirr availability depends on that account; this is not a direct Telebirr charge API integration.

### 7.2 Offline/manual payment

Pay-at-pickup, cash-on-delivery and bank transfer are reconciled by authorized store staff. The system records a manual payment reference and the staff user identity. A manual payment record must not be used to mark a Chapa order paid.

Bank-transfer and Chapa orders require payment reconciliation before confirmation. Pay-at-pickup and cash-on-delivery orders may be prepared before payment, but no order can be completed until payment is recorded as paid.

### 7.3 Refunds and reversals

Paid orders cannot be cancelled until a refund or reversal is reconciled. Provider refunds must be initiated with the provider; signed refund/reversal notifications update the relevant payment state and flag the order for fulfillment/inventory review. When another paid transaction still exists for the same order, the order must not be treated as fully unpaid merely because one payment was reversed.

Partial-refund workflows require explicit staff/provider reconciliation; do not assume that the current full-payment state model automatically handles every partial-refund scenario.

## 8. Integration, security and deployment boundaries

- A provider selection in the Builder is a setup record with status `planned`; it is not proof of an API integration.
- An approved public provider URL may be rendered as a customer-facing link. It does not send order totals, authenticate a callback or synchronize availability.
- API credentials belong in server-only environment variables or the hosting provider's secret manager. Never place service-role, Chapa or other private keys in browser code, client configuration JSON, committed files or `NEXT_PUBLIC_` variables.
- Admin API routes must authenticate the user, verify membership/role for the requested store, validate input and only then use privileged server-side database access.
- Payment ledger and webhook-idempotency tables are private server-side data. Storefront customers and ordinary authenticated users must not query them directly.
- Use HTTPS in production. Verify provider callbacks and transaction data. Test success, failure, retries, duplicate events, cancellation, refunds and inventory conflicts before launch.
- The application does not automatically provision a Supabase project, create users, create DNS records, deploy a website, create merchant accounts or arrange couriers.

## 9. Release and handover logic

A client project should move through these gates:

1. **Brief complete:** business identity, page scope, content, product data, contacts, policies and integration needs are approved.
2. **Configured:** starter, brand, theme, routes, sections, catalog and supported integration choices are normalized.
3. **Generated:** an isolated client project is created without overwriting an existing folder.
4. **Audited:** required files, project structure, client configuration and security boundaries pass the client audit.
5. **Built:** the client project completes its production build.
6. **Verified:** real client routes, mobile layouts, forms, cart/order path, external links and integrations are tested.
7. **Packaged:** an audit-checked, secret-free handover is created. A package is not proof of deployment or live third-party integration.
8. **Launched:** deployment, DNS, environment secrets, database migrations, provider callbacks, backups and client acceptance are confirmed separately.

A failed gate must be reported honestly. A generated project, a successful package operation or a passing local test must not be described as a deployed production service.

## 10. Core invariants

These rules must remain true as the project evolves:

1. One generated client project has one client identity/configuration and is isolated from every other client project.
2. Generating a client never mutates the master starter or overwrites an existing client folder.
3. Normalized configuration and the canonical starter/page registries define generated content; UI labels are not a second source of truth.
4. The server/database is authoritative for persisted order prices, availability, payment status and inventory.
5. Product, variant and option IDs must belong to the store/product being ordered.
6. Tracked inventory is changed only through atomic, server-side order operations.
7. Duplicate payment events cannot create duplicate fulfillment or inventory effects.
8. Customer tracking credentials and payment data remain private.
9. Enquiry messages, public provider links, local carts and demo admin screens are never presented as confirmed transactions.
10. External integrations are called live only after credentials, provider callbacks and end-to-end behavior have been verified.

## 11. Definition of done for a business workflow

A workflow is complete only when:

- its inputs and required fields are validated;
- the correct client/store boundary is enforced;
- the server/database is authoritative for any persisted or financial state;
- success, failure, duplicate and retry behavior are defined;
- unauthorized and unavailable cases fail safely;
- its UI clearly communicates the actual state;
- automated tests cover the rules; and
- its documentation states any required client provisioning or manual action.

When implementing a new feature, update the relevant domain module, database migration (when persistent state changes), API contract, tests and this specification together.
