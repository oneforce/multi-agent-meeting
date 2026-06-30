import { createHash } from "node:crypto";

export function deepClone(value) {
  if (value === undefined) return undefined;
  return structuredClone(value);
}

export function nowIso(clock = () => new Date()) {
  return clock().toISOString();
}

export function arrayify(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

export function stableStringify(value) {
  return JSON.stringify(sortValue(value));
}

export function hashObject(value) {
  return createHash("sha256").update(stableStringify(value)).digest("hex");
}

export function pickDefined(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined));
}

export function sortValue(value) {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === "object") {
    return Object.keys(value)
      .sort()
      .reduce((acc, key) => {
        acc[key] = sortValue(value[key]);
        return acc;
      }, {});
  }
  return value;
}

export function compactSummary(value, maxLength = 240) {
  const text = typeof value === "string" ? value : stableStringify(value);
  return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
}
