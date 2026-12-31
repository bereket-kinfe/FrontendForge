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
const entries = (await fs.readdir(projectsRoot, { withFileTypes: true }))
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
  console.error("No client projects were found in client-projects/.");
  process.exit(2);
}

let failed = 0;
for (const slug of slugs) {
  console.log(`\n=== Preparing handover: ${slug} ===`);
  const result = spawnSync(process.execPath, [path.join(root, "scripts", "package-client.mjs"), slug], {
    cwd: root,
    stdio: "inherit",
    windowsHide: true
  });
  if (result.status !== 0) failed++;
}
console.log(`\nHandover packaging finished. Successful: ${slugs.length - failed}; failed: ${failed}.`);
if (failed) process.exit(1);
