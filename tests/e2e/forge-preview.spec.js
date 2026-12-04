import { test, expect } from "@playwright/test";

test("actual generated client preview renders the saved brand in production output", async ({ page }, testInfo) => {
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  const response = await page.goto("/forge/preview/machi-coffee-demo");
  expect(response?.status()).toBe(200);
  const site = page.locator("main.client-project.client-project-brand-machi-coffee-demo");
  await expect(site).toBeVisible();
  await expect(site.locator(".client-project-header")).toContainText("MACHI Coffee");
  await expect(site.locator(".client-project-hero h1")).toContainText("A little more sunshine");
  await expect(page.locator(".forge-actual-preview-toolbar")).toContainText("LOCAL PREVIEW SESSION");
  expect(pageErrors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("actual-generated-site-preview.png"), fullPage: true, animations: "disabled" });
});

test("a second niche preview receives its own brand identity and contrast styling", async ({ page }) => {
  const response = await page.goto("/forge/preview/saffron-stone-demo");
  expect(response?.status()).toBe(200);
  const site = page.locator("main.client-project.client-project-brand-saffron-stone-demo");
  await expect(site).toBeVisible();
  await expect(site.locator(".client-project-header")).toContainText("Saffron & Stone");
  await expect(site.locator(".client-project-hero h1")).toBeVisible();
});


test("builder draft automatically restores brand details and the current step after refresh", async ({ page }) => {
  await page.goto("/");
  await page.locator(".forge-side-nav button").nth(1).click();
  await page.locator(".forge-v3-stepper button").nth(1).click();

  const brandName = page.getByLabel("Business / brand name *");
  await brandName.fill("Draft Recovery Demo");

  await page.waitForFunction(() => {
    const raw = localStorage.getItem("frontendforge:builder-draft:v1");
    if (!raw) return false;
    try {
      const draft = JSON.parse(raw);
      return draft.version === 1
        && draft.step === 1
        && draft.snapshot?.form?.name === "Draft Recovery Demo";
    } catch {
      return false;
    }
  });

  await page.reload();
  await expect(page.getByLabel("Business / brand name *")).toHaveValue("Draft Recovery Demo");
  await expect(page.locator(".forge-v3-stepper button").nth(1)).toHaveClass(/active/);
  await expect(page.locator(".forge-builder-draft-status")).toContainText("saved in this browser");
});


test("builder uploads client images and restores the image path after refresh", async ({ page }) => {
  await page.goto("/");
  await page.locator(".forge-side-nav button").nth(1).click();
  await page.locator(".forge-v3-stepper button").nth(1).click();

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4U8AAAAASUVORK5CYII=", "base64");
  await page.getByLabel("Upload logo image").setInputFiles({
    name: "client-brand-logo.png",
    mimeType: "image/png",
    buffer: png
  });

  const logoField = page.getByPlaceholder("/images/client-logo.svg");
  await expect(logoField).toHaveValue(new RegExp("^/images/forge-assets/machi-coffee/client-brand-logo-[a-f0-9]{8}\\.png$"));
  await expect(page.locator(".forge-builder-asset-preview img").first()).toBeVisible();
  await page.waitForFunction(() => {
    const raw = localStorage.getItem("frontendforge:builder-draft:v1");
    if (!raw) return false;
    try { return JSON.parse(raw).snapshot?.form?.logoUrl?.startsWith("/images/forge-assets/machi-coffee/") === true; }
    catch { return false; }
  });

  await page.reload();
  await expect(page.getByPlaceholder("/images/client-logo.svg")).toHaveValue(new RegExp("^/images/forge-assets/machi-coffee/client-brand-logo-[a-f0-9]{8}\\.png$"));
});


test("visual section inspector can upload a hero image", async ({ page }) => {
  await page.goto("/");
  await page.locator(".forge-side-nav button").nth(1).click();
  await page.locator(".forge-v3-stepper button").nth(2).click();

  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j4U8AAAAASUVORK5CYII=", "base64");
  await page.getByLabel("Upload hero image").setInputFiles({
    name: "section-hero.png",
    mimeType: "image/png",
    buffer: png
  });

  const heroField = page.getByPlaceholder("/images/hero.webp or https://…");
  await expect(heroField).toHaveValue(new RegExp("^/images/forge-assets/machi-coffee/section-hero-[a-f0-9]{8}\\.png$"));
  await expect(page.locator(".forge-section-inspector .forge-builder-asset-preview img")).toBeVisible();
});


test("actual client preview navigates through configured pages and displays a 404 state", async ({ page }) => {
  const response = await page.goto("/forge/preview/machi-coffee-demo?path=%2Fabout");
  expect(response?.status()).toBe(200);
  await expect(page.locator(".ff-multipage .ff-mp-hero h1")).toContainText("A little more about us");

  const aboutLink = page.locator(".ff-mp-header nav a").filter({ hasText: "Menu" });
  await aboutLink.click();
  await expect(page).toHaveURL(/path=%2Fmenu/);
  await expect(page.locator(".food-ordering .food-hero h1")).toContainText("A little more sunshine");

  await page.goto("/forge/preview/machi-coffee-demo?path=%2Funsupported-check");
  await expect(page.locator(".forge-preview-not-found")).toContainText("404");
  await expect(page.locator(".forge-preview-not-found")).toContainText("/unsupported-check");
});
