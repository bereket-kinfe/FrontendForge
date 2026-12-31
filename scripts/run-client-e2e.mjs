import fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseDemoSelection, selectDemoClients } from "./demo-registry.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const projectsRoot = path.join(root, "client-projects");
let selection;
try {
  selection = parseDemoSelection(process.argv.slice(2));
} catch (error) {
  console.error(error.message);
  process.exit(2);
}
const entries = (await fs.readdir(projectsRoot, { withFileTypes: true })).filter((entry) => entry.isDirectory());
let slugs = entries.map((entry) => entry.name);
if (selection.demo) {
  try {
    slugs = selectDemoClients(selection).map((client) => client.slug);
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
} else if (selection.slugs.length) {
  slugs = selection.slugs;
}
if (slugs.some((slug) => !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) {
  console.error("Client slugs must contain only lowercase letters, numbers and hyphens.");
  process.exit(2);
}
let failures = 0;
for (const [index, slug] of slugs.entries()) {
  const projectDir = path.join(projectsRoot, slug);
  const packageLock = path.join(projectDir, "package-lock.json");
  const clientConfig = path.join(projectDir, "playwright.config.mjs");
  try {
    await fs.access(path.join(projectDir, "src", "config", "client-project.json"));
    await fs.access(packageLock);
    await fs.access(clientConfig);
  }
  catch { console.error(`Client project not found: ${slug}`); failures++; continue; }
  const cli = path.join(projectDir, "node_modules", "@playwright", "test", "cli.js");
  try { await fs.access(cli); }
  catch {
    console.log(`\n=== Install isolated dependencies: ${slug} ===`);
    const install = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["ci", "--prefer-offline", "--no-audit", "--no-fund"], {
      cwd: projectDir,
      stdio: "inherit",
      windowsHide: true,
      shell: process.platform === "win32"
    });
    if (install.status !== 0) {
      console.error(`Dependency installation failed for ${slug}.`);
      failures++;
      continue;
    }
  }
  const port = String(3190 + index);
  console.log(`\n=== Browser QA: ${slug} (port ${port}) ===`);
  const result = spawnSync(process.execPath, [cli, "test", "--config", clientConfig], {
    cwd: projectDir,
    env: { ...process.env, CLIENT_PROJECT_DIR: projectDir, CLIENT_TEST_PORT: port },
    stdio: "inherit",
    windowsHide: true
  });
  if (result.status !== 0) failures++;
}
if (failures) {
  console.error(`\nBrowser QA finished with ${failures} client suite(s) failing or unavailable.`);
  process.exit(1);
}
console.log(`\nBrowser QA passed for ${slugs.length} client project(s), in desktop and mobile Chromium viewports.`);
