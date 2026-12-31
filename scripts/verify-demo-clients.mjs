import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runClientAudit } from "./audit-client.mjs";
import { demoTemplates, selectDemoClients } from "./demo-registry.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const clientsRoot = path.join(root, "client-projects");
const expected = selectDemoClients();
const errors = [];
const seenColors = new Set();
for (const client of expected) {
  const folder = path.join(clientsRoot, client.slug);
  const configPath = path.join(folder, "src", "config", "client-project.json");
  if (!fs.existsSync(configPath)) { errors.push(`${client.slug}: missing client-project.json`); continue; }
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  if (config.slug !== client.slug || config.brand.name !== client.name || config.template !== client.template) errors.push(`${client.slug}: client identity/template mismatch`);
  if (!fs.existsSync(path.join(folder, "src", "app", "page.js"))) errors.push(`${client.slug}: missing generated homepage`);
  if (!fs.existsSync(path.join(folder, "src", "components", "commerce", "ClientCommerceExperience.js"))) errors.push(`${client.slug}: missing reusable commerce engine`);
  if (!fs.existsSync(path.join(folder, "public", "brand-logo.svg"))) errors.push(`${client.slug}: missing client logo`);
  if (config.brand.logoUrl !== "/brand-logo.svg") errors.push(`${client.slug}: configured logo does not point to the generated client logo`);
  for (const required of [
    "src/app/studio/page.js",
    "src/components/client/ClientConfigEditor.js",
    "src/app/api/client-config/route.js",
    "src/app/api/client-assets/route.js",
    "src/app/sitemap.js",
    "src/app/robots.js",
    "src/lib/site-sitemap.mjs",
    "src/lib/client-config-validation.mjs",
    "src/lib/client-config.mjs",
    "playwright.config.mjs",
    "tests/e2e/client-site.spec.js",
    "frontendforge-runtime.json",
    "package-lock.json"
  ]) {
    if (!fs.existsSync(path.join(folder, required))) errors.push(`${client.slug}: missing generated client feature ${required}`);
  }
  if (fs.existsSync(path.join(folder, "src", "app", "forge"))) errors.push(`${client.slug}: internal Forge dashboard leaked into client project`);
  if (fs.existsSync(path.join(folder, ".env.local")) || fs.existsSync(path.join(folder, ".git"))) errors.push(`${client.slug}: private environment or Git history leaked into client copy`);
  if (seenColors.has(config.theme.primary)) errors.push(`${client.slug}: duplicate primary color palette`);
  seenColors.add(config.theme.primary);
  const audit = runClientAudit(folder);
  if (!audit.ok) errors.push(`${client.slug}: release audit failed — ${audit.issues.join("; ")}`);
}
if (errors.length) {
  console.error("Demo client verification failed:");
  errors.forEach((error) => console.error(`- ${error}`));
  process.exit(1);
}
console.log(`Verified ${expected.length} independent demo clients across ${demoTemplates.length} starters using the shared registry: unique identities and palettes, generated routes, client editor, isolated dependency lockfiles, runtime upgrade metadata, clean project boundaries and release audits.`);
