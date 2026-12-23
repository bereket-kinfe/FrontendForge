import { createHash, randomBytes } from "node:crypto";

export function createOrderTrackingCode() {
  return randomBytes(24).toString("base64url");
}

export function hashOrderTrackingCode(code) {
  const token = String(code || "");
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) throw new Error("A valid customer tracking code is required.");
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isValidOrderTrackingCode(code) {
  return /^[A-Za-z0-9_-]{32}$/.test(String(code || ""));
}
