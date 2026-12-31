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
const entries = (await fs.readdir(projectsRoot, { withFileTypes: true }).catch(() => []))
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();
let slugs = entries;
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
if (!slugs.length) {
  console.error("No client projects found. Run npm run generate:demo-clients first.");
  process.exit(2);
}
const results = [];
for (const slug of slugs) {
  const clientDir = path.join(projectsRoot, slug);
  const packageJson = path.join(clientDir, "package.json");
  const lockFile = path.join(clientDir, "package-lock.json");
  try {
    await fs.access(packageJson);
    await fs.access(lockFile);
  } catch {
    results.push({ slug, status: "FAIL", reason: "package.json or package-lock.json missing" });
    continue;
  }
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  console.log(`\n=== Install isolated dependencies: ${slug} ===`);
  const install = spawnSync(npmCommand, ["ci", "--prefer-offline", "--no-audit", "--no-fund"], {
    cwd: clientDir,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    stdio: "inherit",
    windowsHide: true,
    shell: process.platform === "win32"
  });
  if (install.status !== 0) {
    results.push({ slug, status: "FAIL", stage: "install", exitCode: install.status ?? 1 });
    continue;
  }
  console.log(`\n=== Production build: ${slug} ===`);
  const result = spawnSync(npmCommand, ["run", "build"], {
    cwd: clientDir,
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" },
    stdio: "inherit",
    windowsHide: true,
    shell: process.platform === "win32"
  });
  results.push({ slug, status: result.status === 0 ? "PASS" : "FAIL", stage: "build", exitCode: result.status ?? 1 });
}
const report = { generatedAt: new Date().toISOString(), total: results.length, passed: results.filter((item) => item.status === "PASS").length, failed: results.filter((item) => item.status === "FAIL").length, results };
await fs.writeFile(path.join(root, "client-build-report.json"), JSON.stringify(report, null, 2) + "\n");
console.log(`\nClient build summary: ${report.passed}/${report.total} passed. Report: client-build-report.json`);
if (report.failed || results.some((item) => item.status === "SKIPPED")) process.exit(1);
