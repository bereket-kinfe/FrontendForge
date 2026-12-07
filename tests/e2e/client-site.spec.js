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
      await page.getByRole("button", { name: /add to enquiry bag/i }).click();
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
  await card.getByRole("link", { name: `View ${product.name}` }).click();
  await expect(page).toHaveURL(new RegExp(`/products/${product.slug || product.id}import { test, expect } from "@playwright/test";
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
      await page.getByRole("button", { name: /add to enquiry bag/i }).click();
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

test("mobile layout has no horizontal page overflow", async ({ page }) => {
  await page.goto("/");
  const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width + 1);
});

));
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
  test.skip(config.slug !== "beetle-home-demo", "Configured furniture order-rule demo.");
  const product = config.products[0];
  await page.goto("/");
  const card = page.locator(".furniture-product-card").filter({ hasText: product.name });
  await card.getByRole("link", { name: `View ${product.name}` }).click();
  await page.locator("#qty").fill("1");
  await page.getByRole("button", { name: /add to enquiry bag/i }).click();
  await page.getByRole("link", { name: /continue to enquiry/i }).click();

  const summary = page.locator(".furniture-checkout-summary");
  const deliveryRow = summary.locator(".sum-total").filter({ hasText: "Delivery fee" });
  await expect(summary).toContainText(/Minimum order:/i);
  await expect(deliveryRow).toContainText(/150/);

  const addOne = summary.getByRole("button", { name: `Add one ${product.name}` });
  await addOne.click();
  await expect(summary).not.toContainText(/Minimum order:/i);
  await expect(deliveryRow).toContainText(/150/);

  await addOne.click();
  await expect(summary).toContainText("Free delivery threshold reached.");
  await expect(deliveryRow).toContainText("Free");
});

test("generated furniture pickup-only products force showroom pickup", async ({ page }) => {
  test.skip(config.slug !== "beetle-home-demo", "Configured furniture pickup-only demo.");
  const product = config.products.find((item) => item.deliveryEligible === false);
  test.skip(!product, "No pickup-only furniture demo product is configured.");
  await page.goto(`/products/${encodeURIComponent(product.id)}`);
  await page.getByRole("button", { name: /add to enquiry bag/i }).click();
  await page.getByRole("link", { name: /continue to enquiry/i }).click();
  const fulfillment = page.locator('select[name="delivery"]');
  await expect(fulfillment).toHaveValue("Showroom pickup");
  await expect(fulfillment).toBeDisabled();
});

test("generated food checkout applies minimum order, delivery fee and free delivery", async ({ page }) => {
  test.skip(config.slug !== "foodie-kitchen-demo", "Configured food-order rules demo.");
  await page.goto(`/order/${encodeURIComponent(config.slug)}`);
  const fries = page.locator(".food-product-card").filter({ hasText: "Crispy Fries" });
  const burger = page.locator(".food-product-card").filter({ hasText: "Classic Smash Burger" });
  await fries.getByRole("button", { name: /add to order/i }).click();
  const panel = page.locator(".food-order-panel");
  await expect(panel).toContainText(/Minimum order:/i);
  await expect(panel.locator(".food-submit-order")).toBeDisabled();

  await burger.getByRole("button", { name: /add to order/i }).click();
  await expect(panel).not.toContainText(/Minimum order:/i);
  const deliveryRow = panel.locator(".food-totals > div").filter({ hasText: "Delivery fee" });
  await expect(deliveryRow).toContainText(/100/);

  await burger.getByRole("button", { name: /add to order/i }).click();
  await expect(panel).toContainText("Free delivery threshold reached.");
  await expect(deliveryRow).toContainText("Free");
});

test("generated food pickup-only item disables delivery", async ({ page }) => {
  test.skip(config.slug !== "foodie-kitchen-demo", "Configured food pickup-only demo.");
  await page.goto(`/order/${encodeURIComponent(config.slug)}`);
  const pickupOnly = page.locator(".food-product-card").filter({ hasText: "Grilled Chicken Wrap" });
  await expect(pickupOnly).toContainText("Pickup only");
  await pickupOnly.getByRole("button", { name: /add to order/i }).click();
  const panel = page.locator(".food-order-panel");
  await expect(panel.getByRole("button", { name: "Delivery" })).toBeDisabled();
  await expect(panel.getByRole("button", { name: "Pickup" })).toHaveClass(/active/);
  await expect(panel.getByLabel(/delivery address/i)).toHaveCount(0);
});

test("generated homepage follows its niche art direction and captures a visual regression screenshot", async ({ page }, testInfo) => {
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
