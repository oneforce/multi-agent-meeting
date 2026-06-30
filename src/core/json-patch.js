import { deepClone } from "./object.js";

export function parsePath(path) {
  if (Array.isArray(path)) return path;
  if (path === "" || path === "/") return [];
  const text = String(path);
  if (text.startsWith("/")) {
    return text
      .slice(1)
      .split("/")
      .filter(Boolean)
      .map((part) => part.replace(/~1/g, "/").replace(/~0/g, "~"));
  }
  return text.split(".").filter(Boolean);
}

export function getAtPath(object, path) {
  return parsePath(path).reduce((current, part) => (current === undefined || current === null ? undefined : current[part]), object);
}

export function setAtPath(object, path, value) {
  const parts = parsePath(path);
  if (parts.length === 0) return value;
  let current = object;
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index];
    const nextPart = parts[index + 1];
    if (current[part] === undefined || current[part] === null) {
      current[part] = /^\d+$/.test(nextPart) ? [] : {};
    }
    current = current[part];
  }
  current[parts.at(-1)] = value;
  return object;
}

export function removeAtPath(object, path) {
  const parts = parsePath(path);
  if (parts.length === 0) return undefined;
  const parent = getAtPath(object, parts.slice(0, -1));
  if (parent && Object.prototype.hasOwnProperty.call(parent, parts.at(-1))) {
    delete parent[parts.at(-1)];
  }
  return object;
}

export function pathStartsWith(path, prefix) {
  const pathParts = parsePath(path);
  const prefixParts = parsePath(prefix);
  return prefixParts.every((part, index) => pathParts[index] === part);
}

export function applyPatchOperations(state, operations = []) {
  let nextState = deepClone(state ?? {});
  const diffs = [];

  for (const operation of operations) {
    const op = operation.op ?? "replace";
    const path = operation.path;
    const before = deepClone(getAtPath(nextState, path));
    if (op === "add" || op === "replace") {
      nextState = setAtPath(nextState, path, deepClone(operation.value));
    } else if (op === "remove") {
      nextState = removeAtPath(nextState, path);
    } else if (op === "merge") {
      const current = getAtPath(nextState, path) ?? {};
      nextState = setAtPath(nextState, path, { ...current, ...deepClone(operation.value ?? {}) });
    } else if (op === "append") {
      const current = getAtPath(nextState, path);
      const list = Array.isArray(current) ? current.slice() : [];
      list.push(deepClone(operation.value));
      nextState = setAtPath(nextState, path, list);
    } else if (op === "mark_degraded") {
      const current = getAtPath(nextState, path) ?? {};
      nextState = setAtPath(nextState, path, {
        ...current,
        degraded: true,
        degraded_reason: operation.reason ?? operation.value?.reason ?? "runtime_degraded"
      });
    } else {
      throw new Error(`Unsupported patch operation: ${op}`);
    }
    const after = deepClone(getAtPath(nextState, path));
    diffs.push({ op, path, before, after });
  }

  return { state: nextState, diffs };
}

export function collectWriteSet(operations = []) {
  return operations.map((operation) => operation.path).filter(Boolean);
}
