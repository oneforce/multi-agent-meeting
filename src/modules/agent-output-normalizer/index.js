import { RuntimeModuleBase } from "../../core/module-base.js";
import { compactSummary, deepClone } from "../../core/object.js";

export class AgentOutputNormalizer extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "AgentOutputNormalizer", idPrefix: "normalizer", ...options });
  }

  normalizeRawOutput({ raw_output, output_contract = {}, meeting_id, stage_id, turn_id, agent_id, trace_context } = {}) {
    const outputType = raw_output?.output_type ?? raw_output?.type ?? inferType(raw_output);
    const normalized = {
      normalized_output_id: this.idFactory("normalized"),
      meeting_id,
      stage_id,
      turn_id,
      agent_id,
      output_type: outputType,
      message_type: outputType === "speech" ? "statement" : outputType,
      payload: raw_output?.payload ? deepClone(raw_output.payload) : deepClone(raw_output ?? {}),
      summary: compactSummary(raw_output)
    };
    
    if (normalized.output_type === "action_intent" && normalized.payload && typeof normalized.payload.action_type === 'string') {
      const match = normalized.payload.action_type.match(/^(update_state|append_state|replace_state)\s+(?:to|for|with\s+target\.path)?\s*([^\s]+)/i);
      if (match) {
        normalized.payload.action_type = match[1].toLowerCase();
        if (!normalized.payload.path) {
          normalized.payload.path = match[2].replace(/[。\.]$/, '');
        }
      }
    }

    const missing = (output_contract.required_fields?.[outputType] ?? []).filter((field) => normalized.payload?.[field] === undefined);
    const trace_record = this.traceRecord({ meeting_id, stage_id, turn_id, agent_id, record_type: "agent_output.normalized", output_refs: { normalized_output_id: normalized.normalized_output_id }, warnings: missing.map((field) => `missing:${field}`), trace_context });
    return this.result({ ok: missing.length === 0, decision: missing.length ? "normalized_with_warning" : "normalized", instruction: missing.length ? "repair_or_degrade" : "continue", reason: missing.length ? "normalized_output_missing_fields" : "output_normalized", normalized_object: normalized, trace_record, audit_result: { status: missing.length ? "warning" : "passed", missing_fields: missing } });
  }

  repairToTextMessage({ raw_output, meeting_id, stage_id, agent_id } = {}) {
    return this.normalizeRawOutput({ raw_output: { output_type: "speech", text: String(raw_output ?? "") }, meeting_id, stage_id, agent_id });
  }
}

function inferType(raw) {
  if (raw?.action_type || raw?.action_proposal) return "action_intent";
  if (raw?.risk) return "risk_claim";
  if (raw?.claim) return "claim";
  return "speech";
}
