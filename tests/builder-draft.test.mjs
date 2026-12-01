import test from "node:test";
import assert from "node:assert/strict";
import {
  BUILDER_DRAFT_STORAGE_KEY,
  clearBuilderDraft,
  readBuilderDraft,
  writeBuilderDraft
} from "../src/lib/forge/builder-draft.mjs";

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    values
  };
}

function validSnapshot() {
  return {
    starter: "cafe",
    paletteId: "machi",
    colors: { primary: "#123456" },
    form: { name: "Coffee House" },
    sections: ["header", "hero", "catalog", "footer"],
    orderedSections: ["header", "hero", "catalog", "footer"],
    sectionContent: { hero: { heading: "A good cup" } },
    sectionStyles: {},
    componentStyles: { hero: "split" },
    catalogText: "Coffee | Drinks | Freshly brewed | 100",
    integrations: { payments: { provider: "Not selected" } }
  };
}

test("builder drafts round-trip all editor data, integrations and wizard position", () => {
  const storage = createMemoryStorage();
  const snapshot = validSnapshot();
  assert.equal(writeBuilderDraft(storage, { snapshot, step: 3, activeSection: "catalog" }), true);

  const restored = readBuilderDraft(storage);
  assert.equal(restored.version, 1);
  assert.equal(restored.step, 3);
  assert.equal(restored.activeSection, "catalog");
  assert.deepEqual(restored.snapshot, snapshot);
  assert.ok(restored.savedAt);
});

test("builder drafts reject malformed data and unsupported versions", () => {
  const storage = createMemoryStorage();
  storage.setItem(BUILDER_DRAFT_STORAGE_KEY, "{bad json");
  assert.equal(readBuilderDraft(storage), null);

  storage.setItem(BUILDER_DRAFT_STORAGE_KEY, JSON.stringify({ version: 2, snapshot: validSnapshot() }));
  assert.equal(readBuilderDraft(storage), null);

  storage.setItem(BUILDER_DRAFT_STORAGE_KEY, JSON.stringify({ version: 1, snapshot: { starter: "cafe" } }));
  assert.equal(readBuilderDraft(storage), null);
});

test("builder drafts safely fall back for invalid navigation values", () => {
  const storage = createMemoryStorage();
  writeBuilderDraft(storage, { snapshot: validSnapshot(), step: 99, activeSection: "" });
  const restored = readBuilderDraft(storage);
  assert.equal(restored.step, 0);
  assert.equal(restored.activeSection, "hero");
});

test("builder draft storage failures return safe results", () => {
  const brokenStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("quota"); },
    removeItem() { throw new Error("blocked"); }
  };
  assert.equal(readBuilderDraft(brokenStorage), null);
  assert.equal(writeBuilderDraft(brokenStorage, { snapshot: validSnapshot() }), false);
  assert.equal(clearBuilderDraft(brokenStorage), false);
});

test("clearing a builder draft removes only the recovery record", () => {
  const storage = createMemoryStorage();
  writeBuilderDraft(storage, { snapshot: validSnapshot(), step: 2 });
  assert.equal(clearBuilderDraft(storage), true);
  assert.equal(readBuilderDraft(storage), null);
});
