import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify } from "../../core/object.js";

export class AgentInfluenceEngine extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "AgentInfluenceEngine", idPrefix: "influence", ...options });
  }

  registerInfluenceSignal({ meeting_id, stage_id, source_agent_id, target_agent_id, signal_type = "claim_support", weight = 1, evidence_refs = [], trace_context } = {}) {
    const signal = {
      influence_signal_id: this.idFactory("influence_signal"),
      meeting_id,
      stage_id,
      source_agent_id,
      target_agent_id,
      signal_type,
      weight,
      evidence_refs: arrayify(evidence_refs),
      status: "registered"
    };
    this.save(signal.influence_signal_id, signal);
    const trace_record = this.traceRecord({ meeting_id, stage_id, agent_id: source_agent_id, record_type: "agent_influence.signal_registered", output_refs: { influence_signal_id: signal.influence_signal_id }, trace_context });
    return this.result({ decision: "registered", normalized_object: signal, trace_record });
  }

  computeInfluenceState({ meeting_id, stage_id } = {}) {
    const signals = this.list({ meeting_id }).filter((signal) => !stage_id || signal.stage_id === stage_id);
    const scores = {};
    for (const signal of signals) {
      const key = signal.target_agent_id ?? "stage";
      scores[key] = (scores[key] ?? 0) + Number(signal.weight ?? 0);
    }
    const influence_state = {
      influence_state_id: this.idFactory("influence_state"),
      meeting_id,
      stage_id,
      scores,
      signal_refs: signals.map((signal) => signal.influence_signal_id)
    };
    return this.result({ decision: "computed", normalized_object: influence_state, state_patch_proposal: this.createInfluencePatch(influence_state) });
  }

  createInfluencePatch(influence_state) {
    return {
      patch_id: this.idFactory("patch"),
      patch_type: "agent_influence_state_patch",
      action_ref: "agent_influence_compute",
      base_version: 0,
      operations: [{ op: "replace", path: `/agent_influence/${influence_state.stage_id ?? "meeting"}`, value: influence_state }],
      source: { type: "runtime", module: "AgentInfluenceEngine" }
    };
  }
}
