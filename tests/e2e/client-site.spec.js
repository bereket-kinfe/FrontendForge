import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const projectDir = path.resolve(process.env.CLIENT_PROJECT_DIR || process.cwd());
const config = JSON.parse(fs.readFileSync(path.join(projectDir, "src/config/client-project.json"), "utf8"));

 test("branded homepage loads with no runtime errors", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const response = await page.goto("/");
  expect(response?.ok()).toBeTruthy();
  await expect(page.locator(".client-project-hero")).toBeVisible();
  await expect(page.locator(".client-project-hero h1")).toContainText(config.brand.tagline || config.brand.name);
  await expect(page).toHaveTitle(new RegExp(config.brand.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
  expect(pageErrors).toEqual([]);
});

test("local client editor loads the matching brand and editable workspace", async ({ page }) => {
  const response = await page.goto("/studio");
  expect(response?.ok()).toBeTruthy();
  await expect(page.getByRole("heading", { name: /make this website/i })).toBeVisible();
  await expect(page.getByText(config.brand.name, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /brand & content/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /products \/ menu/i })).toBeVisible();
  await page.getByRole("button", { name: /colors & layout/i }).click();
  await expect(page.locator('input[type="color"]')).toHaveCount(7);
});

test("homepage section links point to sections that exist", async ({ page }) => {
  await page.goto("/");
  const missingTargets = await page.locator('a[href^="#"]').evaluateAll((links) => links
    .map((link) => link.getAttribute("href"))
    .filter((href) => href && href.length > 1 && !document.querySelector(href)));
  expect(missingTargets).toEqual([]);
});

test("every configured niche page loads and shows the client's brand", async ({ page }) => {
  for (const definition of config.pageRoutes || []) {
    const response = await page.goto(`/${encodeURIComponent(definition.slug)}`);
    expect(response?.ok(), `${definition.slug} should return a successful response`).toBeTruthy();
    await expect(page.locator("body")).toContainText(config.brand.name);
  }
});

test("collection index and category detail pages resolve for catalog starters", async ({ page }) => {
  test.skip(!(config.pageRoutes || []).some((item) => item.slug === "collections"), "This niche does not use collections.");
  const indexResponse = await page.goto("/collections");
  expect(indexResponse?.ok()).toBeTruthy();
  const firstCategory = config.products?.[0]?.category;
  test.skip(!firstCategory, "No product categories are configured.");
  const categorySlug = firstCategory.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const detailResponse = await page.goto(`/collections/${encodeURIComponent(categorySlug)}`);
  expect(detailResponse?.ok()).toBeTruthy();
});

test("first catalog item has a working product detail route", async ({ page }) => {
  test.skip(!config.products?.length, "This client has no catalog items.");
  const product = config.products[0];
  const response = await page.goto(`/products/${encodeURIComponent(product.id)}`);
  expect(response?.ok()).toBeTruthy();
  await expect(page.getByRole("heading", { name: product.name })).toBeVisible();
});

test("enabled ordering route opens for the configured brand", async ({ page }) => {
  test.skip(!config.orderEnabled, "Ordering is not enabled for this client.");
  const response = await page.goto(`/order/${encodeURIComponent(config.slug)}`);
  expect(response?.ok()).toBeTruthy();
  await expect(page.locator("body")).toContainText(config.brand.name);
});

test("food product detail adds to the same menu order cart", async ({ page }) => {
  test.skip(!["cafe", "restaurant", "foodDelivery"].includes(config.template) || !config.orderEnabled, "Food ordering detail flow is enabled for food starters with ordering.");
  const product = config.products[0];
  await page.goto(`/products/${encodeURIComponent(product.id)}`);
  await page.getByRole("button", { name: /add to order/i }).click();
  await page.getByRole("link", { name: /view your order/i }).click();
  await expect(page).toHaveURL(new RegExp(`/order/${config.slug}$`));
  await expect(page.locator(".food-order-panel")).toContainText(product.name);
});

test("retail and furniture add-to-bag controls respond", async ({ page }) => {
  test.skip(!["ecommerce", "grocery", "furniture"].includes(config.template), "This starter uses a food menu / enquiry layout.");
  await page.goto("/");
  const addButton = page.locator(".ff-commerce-card button", { hasText: "Add to bag" }).first();
  if (config.template === "furniture") {
    const product = config.products[0];
    const card = page.locator(".furniture-product-card").filter({ hasText: product.name });
    const chooseOptions = card.getByRole("link", { name: /choose variant \/ options/i });
    if (await chooseOptions.count()) {
      await chooseOptions.click();
      await expect(page.getByRole("heading", { name: product.name })).toBeVisible();
      await page.getByRole("button", { name: /add to enquiry bag/i }).first().click();
      await page.getByRole("link", { name: /continue to enquiry/i }).click();
      await expect(page).toHaveURL(/\/checkout$/);
      await expect(page.locator(".furniture-checkout")).toContainText(product.name);
    } else {
      await expect(card.getByRole("button", { name: /add to enquiry bag/i })).toBeVisible();
      await card.getByRole("button", { name: /add to enquiry bag/i }).click();
      await expect(page.locator(".furniture-cart-panel")).toContainText(product.name);
    }
  } else {
    await expect(addButton).toBeVisible();
    await addButton.click();
    await expect(page.locator(".ff-commerce-notice")).toContainText("added to your bag");
  }
});

test("retail checkout keeps the selected item across routes", async ({ page }) => {
  test.skip(!["ecommerce", "grocery"].includes(config.template), "Retail storefront checkout journey.");
  const product = config.products[0];
  await page.goto("/shop");
  const card = page.locator(".ff-commerce-card").filter({ hasText: product.name });
  await card.getByRole("button", { name: /add to bag/i }).click();
  await page.goto("/cart");
  await expect(page.locator("body")).toContainText(product.name);
  await page.goto("/checkout");
  await expect(page.locator("body")).toContainText(product.name);
});

test("grocery checkout applies minimum order, delivery fee and free-delivery threshold", async ({ page }) => {
  test.skip(config.template !== "grocery" || !config.business.minimumOrderValue ||
    config.business.freeDeliveryThreshold <= config.business.minimumOrderValue, "This grocery demo does not configure checkout thresholds.");
  const product = config.products.find((item) => item.deliveryEligible !== false && item.price < config.business.minimumOrderValue);
  test.skip(!product, "No eligible product is priced below the minimum order.");
  await page.goto("/shop");
  const card = page.locator(".ff-commerce-card").filter({ hasText: product.name });
  await card.getByRole("button", { name: /add to bag/i }).click();
  await page.goto("/cart");
  await expect(page.locator(".ff-checkout-rule-alert")).toContainText(/minimum order/i);
  const increase = page.getByRole("button", { name: "Increase " + product.name });
  const minimumQuantity = Math.ceil(config.business.minimumOrderValue / product.price);
  const freeDeliveryQuantity = Math.ceil(config.business.freeDeliveryThreshold / product.price);
  for (let quantity = 1; quantity < minimumQuantity; quantity += 1) await increase.click();
  await expect(page.locator(".ff-checkout-rule-alert")).toHaveCount(0);
  await expect(page.locator(".ff-checkout-form-wrap .ff-checkout-total").first()).toContainText("ETB");
  await expect(page.locator(".ff-checkout-rule-note")).toContainText("free delivery");
  for (let quantity = minimumQuantity; quantity < freeDeliveryQuantity; quantity += 1) await increase.click();
  await expect(page.locator(".ff-checkout-form-wrap .ff-checkout-total").first()).toContainText("Free");
});

test("grocery pickup-only products force pickup and remove delivery charges", async ({ page }) => {
  test.skip(config.template !== "grocery" || !config.business.deliveryFee, "Grocery pickup-only regression flow.");
  const product = config.products.find((item) => item.deliveryEligible === false);
  test.skip(!product, "No pickup-only grocery product is configured.");
  await page.goto("/shop");
  const card = page.locator(".ff-commerce-card").filter({ hasText: product.name });
  await card.getByRole("button", { name: /add to bag/i }).click();
  await page.goto("/cart");
  const fulfillment = page.locator('select[name="fulfillment"]');
  await expect(fulfillment).toHaveValue("Pickup");
  await expect(fulfillment).toBeDisabled();
  await expect(page.locator(".ff-checkout-rule-note")).toContainText("pickup-only");
  await expect(page.locator(".ff-checkout-form-wrap .ff-checkout-total").first()).toContainText("ETB");
  await expect(page.locator(".ff-checkout-form-wrap .ff-checkout-total").first()).not.toContainText("Free");
});

test("mobile layout has no horizontal page overflow", async ({ page }) => {
  await page.goto("/");
  const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width + 1);
});

test("furniture product variants remain in the same client enquiry cart through checkout", async ({ page }) => {
  test.skip(config.template !== "furniture", "Furniture-specific client checkout flow.");
  const product = config.products[0];
  await page.goto("/");
  const card = page.locator(".furniture-product-card").filter({ hasText: product.name });
  await card.getByRole("link", { name: "View " + product.name }).click();
  await expect(page).toHaveURL(new RegExp("/products/" + (product.slug || product.id) + "$"));
  await expect(page.getByRole("heading", { name: product.name })).toBeVisible();
  const material = page.locator("#material");
  if (await material.count()) await material.selectOption({ index: 0 });
  const color = page.locator("#color");
  if (await color.count()) await color.selectOption({ index: 0 });
  const size = page.locator("#size");
  if (await size.count()) await size.selectOption({ index: 0 });
  await page.locator("#qty").fill("2");
  await page.getByRole("button", { name: /add to enquiry bag/i }).click();
  await page.getByRole("link", { name: /continue to enquiry/i }).click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect(page.locator(".furniture-checkout")).toContainText(product.name);
  await expect(page.locator(".furniture-checkout")).toContainText("Estimated subtotal");
});

test("generated furniture checkout enforces minimum order, delivery fee and free-delivery threshold", async ({ page }) => {
  test.skip(config.template !== "furniture" || !config.business.minimumOrderValue ||
    config.business.freeDeliveryThreshold <= config.business.minimumOrderValue, "This furniture demo does not configure checkout thresholds.");
  const product = config.products[0];
  await page.goto("/");
  const card = page.locator(".furniture-product-card").filter({ hasText: product.name });
  await card.getByRole("link", { name: "View " + product.name }).click();
  await page.locator("#qty").fill("1");
  await page.getByRole("button", { name: /add to enquiry bag/i }).first().click();
  await page.getByRole("link", { name: /continue to enquiry/i }).click();

  const summary = page.locator(".furniture-checkout-summary");
  const deliveryRow = summary.locator(".sum-total").filter({ hasText: "Delivery fee" });
  await expect(summary).toContainText(/Minimum order:/i);
  await expect(deliveryRow).toContainText(String(config.business.deliveryFee));

  const addOne = summary.getByRole("button", { name: "Increase " + product.name });
  const minimumQuantity = Math.ceil(config.business.minimumOrderValue / product.price);
  const freeDeliveryQuantity = Math.ceil(config.business.freeDeliveryThreshold / product.price);
  for (let quantity = 1; quantity < minimumQuantity; quantity += 1) await addOne.click();
  await expect(summary).not.toContainText(/Minimum order:/i);
  await expect(deliveryRow).toContainText(String(config.business.deliveryFee));

  for (let quantity = minimumQuantity; quantity < freeDeliveryQuantity; quantity += 1) await addOne.click();
  await expect(summary).toContainText(/Free delivery threshold reached\./i);
  await expect(deliveryRow).toContainText("Free");
});

test("generated furniture pickup-only products force showroom pickup", async ({ page }) => {
  test.skip(config.template !== "furniture", "Furniture pickup-only regression flow.");
  const product = config.products.find((item) => item.deliveryEligible === false);
  test.skip(!product, "No pickup-only furniture demo product is configured.");
  await page.goto("/products/" + encodeURIComponent(product.id));
  await page.getByRole("button", { name: /add to enquiry bag/i }).click();
  await page.getByRole("link", { name: /continue to enquiry/i }).click();
  const fulfillment = page.locator('select[name="delivery"]');
  await expect(fulfillment).toHaveValue("Showroom pickup");
  await expect(fulfillment).toBeDisabled();
});

test("generated food checkout applies minimum order, delivery fee and free delivery", async ({ page }) => {
  const productsByPrice = [...(config.products || [])].sort((left, right) => left.price - right.price);
  const firstProduct = productsByPrice[0];
  const secondProduct = productsByPrice.at(-1);
  test.skip(!["cafe", "restaurant", "foodDelivery"].includes(config.template) || !config.orderEnabled ||
    !config.business.minimumOrderValue || config.business.freeDeliveryThreshold <= config.business.minimumOrderValue ||
    !firstProduct || firstProduct.price >= config.business.minimumOrderValue ||
    firstProduct.price + secondProduct.price >= config.business.freeDeliveryThreshold,
  "This food demo does not configure order thresholds with suitable products.");
  await page.goto("/order/" + encodeURIComponent(config.slug));
  const firstCard = page.locator(".food-product-card").filter({ hasText: firstProduct.name });
  const secondCard = page.locator(".food-product-card").filter({ hasText: secondProduct.name });
  await firstCard.getByRole("button", { name: /add to order/i }).click();
  const panel = page.locator(".food-order-panel");
  await expect(panel).toContainText(/Minimum order:/i);
  await expect(panel.locator(".food-submit-order")).toBeDisabled();

  // On narrow screens the order panel overlays the menu; close it before adding
  // the next item, then it reopens so the totals remain observable.
  const closeMobilePanel = panel.getByRole("button", { name: "Close order panel" });
  if (await closeMobilePanel.isVisible()) await closeMobilePanel.click();
  await secondCard.getByRole("button", { name: /add to order/i }).click();
  await expect(panel).not.toContainText(/Minimum order:/i);
  const deliveryRow = panel.locator(".food-totals > div").filter({ hasText: "Delivery fee" });
  await expect(deliveryRow).toContainText(String(config.business.deliveryFee));

  if (await closeMobilePanel.isVisible()) await closeMobilePanel.click();
  await secondCard.getByRole("button", { name: /add to order/i }).click();
  await expect(panel).toContainText("Free delivery threshold reached.");
  await expect(deliveryRow).toContainText("Free");
});

test("generated food pickup-only item disables delivery", async ({ page }) => {
  test.skip(!["cafe", "restaurant", "foodDelivery"].includes(config.template) || !config.orderEnabled, "Food pickup-only regression flow.");
  const pickupOnlyProduct = config.products.find((item) => item.deliveryEligible === false);
  test.skip(!pickupOnlyProduct, "No pickup-only food item is configured.");
  await page.goto("/order/" + encodeURIComponent(config.slug));
  const pickupOnly = page.locator(".food-product-card").filter({ hasText: pickupOnlyProduct.name });
  await expect(pickupOnly).toContainText("Pickup only");
  await pickupOnly.getByRole("button", { name: /add to order/i }).click();
  const panel = page.locator(".food-order-panel");
  await expect(panel.getByRole("button", { name: "Delivery" })).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Pickup" })).toHaveClass(/active/);
  await expect(panel.getByLabel(/delivery address/i)).toHaveCount(0);
});

test("generated homepage follows its niche art direction and captures screenshot evidence", async ({ page }, testInfo) => {
  const response = await page.goto("/");
  expect(response?.ok()).toBeTruthy();
  const site = page.locator("main.client-project.client-project-" + config.template);
  await expect(site).toBeVisible();
  await expect(site.locator(".client-project-header")).toBeVisible();
  await expect(site.locator(".client-project-hero")).toBeVisible();
  const primary = await site.evaluate((element) => getComputedStyle(element).getPropertyValue("--client-primary").trim());
  expect(primary.toLowerCase()).toBe(config.theme.primary.toLowerCase());
  await page.screenshot({ path: testInfo.outputPath("niche-homepage.png"), fullPage: true, animations: "disabled" });
});

test("mobile visitors can open the niche navigation menu", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "mobile-chromium", "Mobile navigation is tested in the mobile Chromium viewport.");
  await page.goto("/");
  const menu = page.locator(".client-project-mobile-menu");
  await expect(menu).toBeVisible();
  await menu.locator("summary").click();
  await expect(menu.locator("nav[aria-label='Mobile navigation']")).toBeVisible();
  expect(await menu.locator("nav a").count()).toBeGreaterThanOrEqual(3);
});


test("store-backed clients expose private order tracking and payment return pages", async ({ page }) => {
  test.skip(config.integrations?.ordering?.provider !== "FrontendForge Store Orders (Supabase)", "This demo client does not use a live Supabase store.");
  const tracking = await page.goto("/track-order");
  expect(tracking?.ok()).toBeTruthy();
  await expect(page.getByRole("heading", { name: /track your order/i })).toBeVisible();
  const paymentReturn = await page.goto("/payment-return");
  expect(paymentReturn?.ok()).toBeTruthy();
  await expect(page.getByRole("heading", { name: /payment status|checking payment/i })).toBeVisible();
});
