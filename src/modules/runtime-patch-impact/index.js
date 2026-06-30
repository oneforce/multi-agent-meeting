import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify } from "../../core/object.js";
import { parsePath } from "../../core/json-patch.js";

export class RuntimePatchImpactAnalysis extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "RuntimePatchImpactAnalysis", idPrefix: "impact", ...options });
  }

  analyzeRuntimePatch({ runtime_patch = {}, current_manifest = {}, current_state = {}, trace_context } = {}) {
    const operations = arrayify(runtime_patch.operations);
    const affected_paths = operations.map((operation) => operation.path).filter(Boolean);
    const affected_planes = [...new Set(affected_paths.map((path) => parsePath(path)[0]))];
    const completedStages = current_state.completed_stage_ids ?? current_state.stage_cursor?.completed_stage_ids ?? [];
    const affectedCompleted = affected_paths.filter((path) => completedStages.some((stageId) => path.includes(stageId)));
    const impact_report = {
      impact_report_id: this.idFactory("impact"),
      patch_type: runtime_patch.patch_type ?? "runtime_patch",
      affected_paths,
      affected_planes,
      affects_completed_stage: affectedCompleted.length > 0,
      requires_manifest_recompile: affected_planes.includes("runtime_manifest") || affected_planes.includes("stages"),
      requires_context_refresh: affected_planes.length > 0,
      risk_level: affectedCompleted.length ? "high" : affected_planes.includes("final_output") ? "high" : "normal"
    };
    const trace_record = this.traceRecord({ meeting_id: current_manifest.meeting_contract?.meeting_id, record_type: "runtime_patch.impact_analyzed", output_refs: { impact_report_id: impact_report.impact_report_id }, trace_context });
    return this.result({ decision: impact_report.risk_level === "high" ? "needs_review" : "impact_analyzed", instruction: impact_report.risk_level === "high" ? "human_review" : "continue", reason: "runtime_patch_analyzed", normalized_object: impact_report, impact_report, trace_record });
  }

  compileManifestPatch({ runtime_patch, impact_report } = {}) {
    if (impact_report?.affects_completed_stage) return this.result({ ok: false, decision: "rejected", instruction: "block", reason: "cannot_patch_completed_stage" });
    return this.result({ decision: "compiled", instruction: "apply_manifest_patch", reason: "manifest_patch_compiled", manifest_patch: runtime_patch });
  }
}
