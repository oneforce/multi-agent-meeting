import { arrayify } from "./object.js";

export function requireFields(object, fields, label = "object") {
  const missing = arrayify(fields).filter((field) => getByPath(object, field) === undefined || getByPath(object, field) === null);
  return {
    valid: missing.length === 0,
    missing,
    errors: missing.map((field) => `${label}.${field} is required`)
  };
}

export function validateEnum(value, allowed, field) {
  if (!allowed || allowed.length === 0) return { valid: true, errors: [] };
  return allowed.includes(value)
    ? { valid: true, errors: [] }
    : { valid: false, errors: [`${field} must be one of: ${allowed.join(", ")}`] };
}

export function validateRequiredPayload(payload, requiredFields = []) {
  return requireFields(payload ?? {}, requiredFields, "payload");
}

export function getByPath(object, path) {
  if (!path) return object;
  const parts = String(path).split(".");
  let current = object;
  for (const part of parts) {
    if (current === undefined || current === null) return undefined;
    current = current[part];
  }
  return current;
}

export function validateContractObject(object, contract = {}) {
  const errors = [];
  const warnings = [];
  const required = requireFields(object, contract.required ?? [], contract.label ?? "object");
  errors.push(...required.errors);

  for (const [field, allowed] of Object.entries(contract.enums ?? {})) {
    const enumResult = validateEnum(getByPath(object, field), allowed, field);
    errors.push(...enumResult.errors);
  }

  for (const [field, type] of Object.entries(contract.types ?? {})) {
    const value = getByPath(object, field);
    if (value !== undefined && typeof value !== type) {
      errors.push(`${field} must be ${type}`);
    }
  }

  if (contract.warn_if_missing) {
    const warn = requireFields(object, contract.warn_if_missing, contract.label ?? "object");
    warnings.push(...warn.missing.map((field) => `${field} is recommended`));
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}
