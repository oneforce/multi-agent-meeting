export function runtimeInstruction(instruction, reason, details = {}) {
  return {
    instruction,
    reason,
    details
  };
}

export function successResult(overrides = {}) {
  return {
    ok: true,
    runtime_decision: "accepted",
    controller_instruction: runtimeInstruction("continue", "accepted"),
    warnings: [],
    errors: [],
    ...overrides
  };
}

export function failureResult(runtime_decision, instruction, reason, details = {}) {
  return {
    ok: false,
    runtime_decision,
    controller_instruction: runtimeInstruction(instruction, reason, details),
    warnings: [],
    errors: [reason],
    ...details
  };
}

export function validationResult({ valid, errors = [], warnings = [], details = {} }) {
  return {
    valid,
    errors,
    warnings,
    details
  };
}
