import { createIdFactory } from "./id.js";
import { deepClone, nowIso } from "./object.js";
import { runtimeInstruction } from "./result.js";
import { TraceReplayAudit } from "../modules/trace/index.js";

export class RuntimeModuleBase {
  constructor({ moduleName, trace = new TraceReplayAudit(), idPrefix, idFactory = createIdFactory(idPrefix ?? moduleName ?? "module"), clock } = {}) {
    this.moduleName = moduleName ?? this.constructor.name;
    this.trace = trace;
    this.idFactory = idFactory;
    this.clock = clock;
    this.records = new Map();
  }

  save(id, value) {
    this.records.set(id, deepClone(value));
    return deepClone(value);
  }

  get(id) {
    return deepClone(this.records.get(id));
  }

  list(filter = {}) {
    return [...this.records.values()].filter((record) => {
      return Object.entries(filter).every(([key, value]) => value === undefined || record[key] === value);
    }).map(deepClone);
  }

  result({ ok = true, decision = "accepted", instruction = "continue", reason = "accepted", normalized_object, trace_record, ...rest } = {}) {
    return {
      ok,
      runtime_decision: decision,
      controller_instruction: runtimeInstruction(instruction, reason),
      normalized_object,
      trace_record,
      ...rest
    };
  }

  traceRecord({ meeting_id, meeting_type, stage_id, turn_id, agent_id, record_type, phase, decision = "accepted", status = "accepted", input_refs = {}, output_refs = {}, payload = {}, errors = [], warnings = [], trace_context } = {}) {
    return this.trace.recordRuntimeFact({
      meeting_id,
      meeting_type,
      stage_id,
      turn_id,
      agent_id,
      record_type: record_type ?? `${this.moduleName}.record`,
      module: this.moduleName,
      phase: phase ?? this.moduleName,
      decision,
      status,
      input_refs,
      output_refs,
      payload,
      errors,
      warnings,
      trace_context,
      created_at: nowIso(this.clock)
    });
  }
}
