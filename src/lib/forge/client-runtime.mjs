import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

const STATE_FILE = "frontendforge-runtime.json";
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

function compareVersions(left, right) {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  for (let index = 0; index < leftParts.length; index += 1) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] - rightParts[index];
  }
  return 0;
}

function normalizeRuntimePath(file) {
  if (typeof file !== "string" || !file || file.includes("\\") || path.posix.isAbsolute(file) ||
      path.posix.normalize(file) !== file || file.split("/").some((part) => part === ".." || part === ".")) {
    throw new Error(`Invalid client runtime path "${file}".`);
  }
  return file;
}

function resolveInside(root, relativePath) {
  const resolvedRoot = path.resolve(root);
  const target = path.resolve(resolvedRoot, ...normalizeRuntimePath(relativePath).split("/"));
  const relative = path.relative(resolvedRoot, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Client runtime path "${relativePath}" escapes its project.`);
  }
  return target;
}

async function hashFile(file) {
  return createHash("sha256").update(await fs.readFile(file)).digest("hex");
}

export async function readClientRuntimeManifest(runtimeRoot) {
  const manifestPath = path.join(runtimeRoot, "runtime-manifest.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8"));
  if (!VERSION_PATTERN.test(manifest.version) || !Array.isArray(manifest.files) || !manifest.files.length) {
    throw new Error("Client runtime manifest must declare a semantic version and at least one managed file.");
  }
  const files = manifest.files.map(normalizeRuntimePath);
  if (new Set(files).size !== files.length) throw new Error("Client runtime manifest contains duplicate file paths.");
  return { version: manifest.version, files };
}

export async function createClientRuntimeState(runtimeRoot, manifest) {
  const files = {};
  for (const relativePath of manifest.files) {
    files[relativePath] = await hashFile(resolveInside(runtimeRoot, relativePath));
  }
  return { schemaVersion: 1, version: manifest.version, files };
}

export async function upgradeClientRuntime(projectRoot, runtimeRoot) {
  const manifest = await readClientRuntimeManifest(runtimeRoot);
  const statePath = path.join(projectRoot, STATE_FILE);
  let installed;
  try {
    installed = JSON.parse(await fs.readFile(statePath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("This client has no runtime upgrade baseline. Regenerate it with the current FrontendForge version or resolve the runtime files manually.");
    }
    throw error;
  }
  if (installed.schemaVersion !== 1 || !VERSION_PATTERN.test(installed.version) || !installed.files || typeof installed.files !== "object") {
    throw new Error("The client's FrontendForge runtime state is invalid; no files were changed.");
  }
  if (installed.version === manifest.version) {
    return { status: "current", version: manifest.version, conflicts: [] };
  }
  if (compareVersions(manifest.version, installed.version) < 0) {
    throw new Error(`Client runtime downgrade from ${installed.version} to ${manifest.version} is not supported.`);
  }

  const nextFiles = new Set(manifest.files);
  const conflicts = [];
  const currentFiles = new Map();
  for (const relativePath of manifest.files) {
    const target = resolveInside(projectRoot, relativePath);
    try {
      currentFiles.set(relativePath, await fs.stat(target));
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      if (Object.hasOwn(installed.files, relativePath)) conflicts.push(`${relativePath} is missing from the client project.`);
    }
    if (currentFiles.has(relativePath)) {
      if (!Object.hasOwn(installed.files, relativePath)) {
        conflicts.push(`${relativePath} already exists but is not tracked by the previous runtime.`);
      } else if (await hashFile(target) !== installed.files[relativePath]) {
        conflicts.push(`${relativePath} was edited after runtime ${installed.version} was installed.`);
      }
    }
  }
  for (const [relativePath, previousHash] of Object.entries(installed.files)) {
    if (nextFiles.has(relativePath)) continue;
    const target = resolveInside(projectRoot, relativePath);
    try {
      if (await hashFile(target) !== previousHash) conflicts.push(`${relativePath} was edited and cannot be removed by the runtime update.`);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  if (conflicts.length) return { status: "conflict", version: installed.version, targetVersion: manifest.version, conflicts };

  const stagingRoot = await fs.mkdtemp(path.join(projectRoot, ".frontendforge-runtime-update-"));
  const backups = new Map();
  const changed = [];
  try {
    const nextState = await createClientRuntimeState(runtimeRoot, manifest);
    for (const relativePath of manifest.files) {
      const staged = resolveInside(stagingRoot, relativePath);
      await fs.mkdir(path.dirname(staged), { recursive: true });
      await fs.copyFile(resolveInside(runtimeRoot, relativePath), staged);
    }
    const stagedState = path.join(stagingRoot, STATE_FILE);
    await fs.writeFile(stagedState, `${JSON.stringify(nextState, null, 2)}\n`, "utf8");

    const updatePaths = [...new Set([...Object.keys(installed.files), ...manifest.files, STATE_FILE])];
    for (const relativePath of updatePaths) {
      const target = relativePath === STATE_FILE ? statePath : resolveInside(projectRoot, relativePath);
      try {
        const backup = resolveInside(stagingRoot, `backup/${relativePath}`);
        await fs.mkdir(path.dirname(backup), { recursive: true });
        await fs.copyFile(target, backup);
        backups.set(target, backup);
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      changed.push(target);
      if (relativePath === STATE_FILE || nextFiles.has(relativePath)) {
        const staged = relativePath === STATE_FILE ? stagedState : resolveInside(stagingRoot, relativePath);
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.copyFile(staged, target);
      } else {
        await fs.rm(target, { force: true });
      }
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const target of changed.reverse()) {
      try {
        const backup = backups.get(target);
        if (backup) await fs.copyFile(backup, target);
        else await fs.rm(target, { force: true });
      } catch (rollbackError) {
        rollbackErrors.push(rollbackError);
      }
    }
    if (rollbackErrors.length) {
      throw new AggregateError([error, ...rollbackErrors], "Runtime update failed and rollback was incomplete.");
    }
    throw error;
  } finally {
    await fs.rm(stagingRoot, { recursive: true, force: true });
  }
  return { status: "updated", previousVersion: installed.version, version: manifest.version, conflicts: [] };
}
