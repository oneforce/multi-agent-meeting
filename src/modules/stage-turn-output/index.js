import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, deepClone } from "../../core/object.js";

export class StageTurnOutputManager extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "StageTurnOutputManager", idPrefix: "output", ...options });
  }

  createTurnOutput({ meeting_id, stage_id, turn_id, message_refs = [], action_refs = [], summary, trace_context } = {}) {
    const output = {
      turn_output_id: this.idFactory("turn_output"),
      meeting_id,
      stage_id,
      turn_id,
      message_refs: arrayify(message_refs),
      action_refs: arrayify(action_refs),
      summary: summary ?? `Turn ${turn_id} output`,
      status: "candidate"
    };
    this.save(output.turn_output_id, output);
    const trace_record = this.traceRecord({ meeting_id, stage_id, turn_id, record_type: "turn.output.created", output_refs: { turn_output_id: output.turn_output_id }, trace_context });
    return this.result({ decision: "turn_output_created", normalized_object: output, turn_output: output, trace_record });
  }

  createStageOutput({ meeting_id, stage_id, turn_outputs = [], message_refs = [], output_contract = {}, payload = {}, trace_context } = {}) {
    const missing = arrayify(output_contract.required_fields).filter((field) => payload[field] === undefined);
    const output = {
      stage_output_id: this.idFactory("stage_output"),
      meeting_id,
      stage_id,
      turn_output_refs: turn_outputs.map((item) => item.turn_output_id ?? item),
      message_refs: arrayify(message_refs),
      payload: deepClone(payload),
      degraded: missing.length > 0,
      missing_fields: missing,
      status: missing.length ? "partial" : "ready"
    };
    this.save(output.stage_output_id, output);
    const patch = {
      patch_id: this.idFactory("patch"),
      patch_type: "stage_output_patch",
      action_ref: "stage_output_created",
      base_version: 0,
      operations: [{ op: "replace", path: `/stage_outputs/${stage_id}`, value: output }],
      source: { type: "runtime", module: "StageTurnOutputManager" }
    };
    const trace_record = this.traceRecord({ meeting_id, stage_id, record_type: "stage.output.created", decision: output.status, output_refs: { stage_output_id: output.stage_output_id }, trace_context });
    return this.result({ ok: missing.length === 0, decision: output.status, instruction: missing.length ? "repair_or_degrade" : "continue", reason: missing.length ? "stage_output_missing_fields" : "stage_output_ready", normalized_object: output, stage_output: output, state_patch_proposal: patch, trace_record });
  }

  finalizeOutput({ meeting_id, stage_output, final_contract = {} } = {}) {
    const output = {
      final_output_id: this.idFactory("final_output"),
      meeting_id,
      source_stage_output_ref: stage_output?.stage_output_id,
      payload: stage_output?.payload ?? {},
      degraded: Boolean(stage_output?.degraded),
      status: "finalized"
    };
    return this.result({ decision: "finalized", instruction: "complete_meeting", reason: "final_output_ready", normalized_object: output, final_output: output });
  }
}
