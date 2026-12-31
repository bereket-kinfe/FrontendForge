import path from "node:path";
import { fileURLToPath } from "node:url";
import { upgradeClientRuntime } from "../src/lib/forge/client-runtime.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const slug = process.argv[2] || "";
if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
  console.error("Usage: npm run upgrade:client-runtime -- <client-slug>");
  process.exit(2);
}

const projectRoot = path.join(root, "client-projects", slug);
try {
  const result = await upgradeClientRuntime(projectRoot, path.join(root, "templates", "client-runtime"));
  if (result.status === "conflict") {
    console.error(`Runtime update to ${result.targetVersion} stopped; client changes need manual review:`);
    result.conflicts.forEach((conflict) => console.error(`- ${conflict}`));
    process.exit(1);
  }
  if (result.status === "current") console.log(`Client runtime ${result.version} is already current.`);
  else console.log(`Client runtime updated from ${result.previousVersion} to ${result.version}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not update client runtime.");
  process.exit(1);
}
