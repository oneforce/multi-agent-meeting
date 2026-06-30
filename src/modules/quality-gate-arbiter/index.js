import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify } from "../../core/object.js";

export class QualityGateArbiter extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "QualityGateArbiter", idPrefix: "gate", ...options });
  }

  evaluateGate({ gate_type = "generic", object = {}, policy = {}, trace_context, meeting_id, stage_id } = {}) {
    const issues = [];
    for (const field of arrayify(policy.required_fields)) {
      if (object?.[field] === undefined) issues.push({ code: `missing_${field}` });
    }
    if (policy.require_evidence && !arrayify(object.evidence_refs).length) issues.push({ code: "missing_evidence" });
    if (object.boundary_violation) issues.push({ code: "boundary_violation" });
    const hard = issues.some((issue) => arrayify(policy.block_on).includes(issue.code) || issue.code === "boundary_violation");
    const gate_result = {
      gate_result_id: this.idFactory("gate_result"),
      gate_type,
      status: issues.length ? (hard ? "blocked" : "degraded") : "passed",
      issues,
      repair_required: issues.length > 0 && !hard
    };
    const trace_record = this.traceRecord({ meeting_id, stage_id, record_type: "quality_gate.evaluated", decision: gate_result.status, output_refs: { gate_result_id: gate_result.gate_result_id }, trace_context });
    return this.result({ ok: gate_result.status !== "blocked", decision: gate_result.status, instruction: gate_result.status === "passed" ? "continue" : hard ? "block" : "repair_or_degrade", reason: `quality_gate_${gate_result.status}`, normalized_object: gate_result, gate_result, trace_record });
  }

  aggregateGateResults(results = []) {
    const status = results.some((item) => item.status === "blocked") ? "blocked" : results.some((item) => item.status === "degraded") ? "degraded" : "passed";
    return { status, results };
  }
}
