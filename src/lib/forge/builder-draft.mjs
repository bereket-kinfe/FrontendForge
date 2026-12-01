const DEFAULT_DRAFT_KEY = "frontendforge:builder-draft:v1";
const DRAFT_VERSION = 1;

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidSnapshot(snapshot) {
  return isRecord(snapshot)
    && typeof snapshot.starter === "string"
    && typeof snapshot.paletteId === "string"
    && isRecord(snapshot.colors)
    && isRecord(snapshot.form)
    && Array.isArray(snapshot.sections)
    && Array.isArray(snapshot.orderedSections)
    && typeof snapshot.catalogText === "string";
}

export function readBuilderDraft(storage, key = DEFAULT_DRAFT_KEY) {
  if (!storage || typeof storage.getItem !== "function") return null;

  try {
    const raw = storage.getItem(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.version !== DRAFT_VERSION || !isValidSnapshot(parsed.snapshot)) {
      return null;
    }

    return {
      version: DRAFT_VERSION,
      savedAt: typeof parsed.savedAt === "string" ? parsed.savedAt : null,
      snapshot: parsed.snapshot,
      step: Number.isInteger(parsed.step) && parsed.step >= 0 && parsed.step <= 4 ? parsed.step : 0,
      activeSection: typeof parsed.activeSection === "string" && parsed.activeSection
        ? parsed.activeSection
        : "hero"
    };
  } catch {
    return null;
  }
}

export function writeBuilderDraft(storage, draft, key = DEFAULT_DRAFT_KEY) {
  if (!storage || typeof storage.setItem !== "function" || !isValidSnapshot(draft?.snapshot)) {
    return false;
  }

  try {
    storage.setItem(key, JSON.stringify({
      version: DRAFT_VERSION,
      savedAt: new Date().toISOString(),
      snapshot: draft.snapshot,
      step: Number.isInteger(draft.step) && draft.step >= 0 && draft.step <= 4 ? draft.step : 0,
      activeSection: typeof draft.activeSection === "string" && draft.activeSection
        ? draft.activeSection
        : "hero"
    }));
    return true;
  } catch {
    return false;
  }
}

export function clearBuilderDraft(storage, key = DEFAULT_DRAFT_KEY) {
  if (!storage || typeof storage.removeItem !== "function") return false;

  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export { DEFAULT_DRAFT_KEY as BUILDER_DRAFT_STORAGE_KEY };
