import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createClientRuntimeState, readClientRuntimeManifest, upgradeClientRuntime } from "../src/lib/forge/client-runtime.mjs";

async function listFiles(directory, prefix = "") {
  const files = [];
  for (const entry of await fs.readdir(path.join(directory, prefix), { withFileTypes: true })) {
    const relative = path.posix.join(prefix.replaceAll(path.sep, "/"), entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(directory, relative));
    else if (relative !== "runtime-manifest.json") files.push(relative);
  }
  return files;
}

async function createFixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "frontendforge-runtime-"));
  const runtimeRoot = path.join(root, "runtime");
  const projectRoot = path.join(root, "client");
  const runtimeFile = "src/app/studio/page.js";
  await fs.mkdir(path.join(runtimeRoot, "src", "app", "studio"), { recursive: true });
  await fs.mkdir(path.join(projectRoot, "src", "app", "studio"), { recursive: true });
  const writeManifest = async (version, files = [runtimeFile]) =>
    fs.writeFile(path.join(runtimeRoot, "runtime-manifest.json"), JSON.stringify({ version, files }));
  await writeManifest("1.0.0");
  await fs.writeFile(path.join(runtimeRoot, runtimeFile), "runtime-v1");
  const state = await createClientRuntimeState(runtimeRoot, { version: "1.0.0", files: [runtimeFile] });
  await fs.writeFile(path.join(projectRoot, runtimeFile), "runtime-v1");
  await fs.writeFile(path.join(projectRoot, "frontendforge-runtime.json"), JSON.stringify(state));
  return { root, runtimeRoot, projectRoot, runtimeFile, writeManifest };
}

test("runtime manifest tracks every source file that is copied to clients", async () => {
  const runtimeRoot = new URL("../templates/client-runtime/", import.meta.url);
  const runtimePath = await fs.realpath(runtimeRoot);
  const manifest = await readClientRuntimeManifest(runtimePath);
  const sourceFiles = (await listFiles(runtimePath)).sort();
  assert.deepEqual([...manifest.files].sort(), sourceFiles);
});

test("runtime upgrade updates an unchanged client runtime and records the new version", async () => {
  const fixture = await createFixture();
  try {
    await fs.writeFile(path.join(fixture.runtimeRoot, fixture.runtimeFile), "runtime-v2");
    await fixture.writeManifest("1.1.0");
    const result = await upgradeClientRuntime(fixture.projectRoot, fixture.runtimeRoot);
    assert.equal(result.status, "updated");
    assert.equal(result.previousVersion, "1.0.0");
    assert.equal(result.version, "1.1.0");
    assert.equal(await fs.readFile(path.join(fixture.projectRoot, fixture.runtimeFile), "utf8"), "runtime-v2");
    const state = JSON.parse(await fs.readFile(path.join(fixture.projectRoot, "frontendforge-runtime.json"), "utf8"));
    assert.equal(state.version, "1.1.0");
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("runtime upgrade preserves client-edited files and reports a conflict without partial changes", async () => {
  const fixture = await createFixture();
  try {
    await fs.writeFile(path.join(fixture.projectRoot, fixture.runtimeFile), "client customization");
    await fs.writeFile(path.join(fixture.runtimeRoot, fixture.runtimeFile), "runtime-v2");
    await fixture.writeManifest("1.1.0");
    const result = await upgradeClientRuntime(fixture.projectRoot, fixture.runtimeRoot);
    assert.equal(result.status, "conflict");
    assert.match(result.conflicts[0], /was edited/);
    assert.equal(await fs.readFile(path.join(fixture.projectRoot, fixture.runtimeFile), "utf8"), "client customization");
    const state = JSON.parse(await fs.readFile(path.join(fixture.projectRoot, "frontendforge-runtime.json"), "utf8"));
    assert.equal(state.version, "1.0.0");
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});

test("runtime upgrade refuses legacy projects without a tracked baseline", async () => {
  const fixture = await createFixture();
  try {
    await fs.rm(path.join(fixture.projectRoot, "frontendforge-runtime.json"));
    await fixture.writeManifest("1.1.0");
    await assert.rejects(upgradeClientRuntime(fixture.projectRoot, fixture.runtimeRoot), /no runtime upgrade baseline/);
    assert.equal(await fs.readFile(path.join(fixture.projectRoot, fixture.runtimeFile), "utf8"), "runtime-v1");
  } finally {
    await fs.rm(fixture.root, { recursive: true, force: true });
  }
});
