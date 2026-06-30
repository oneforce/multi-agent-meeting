import { createIdFactory } from "../../core/id.js";
import { arrayify, compactSummary, deepClone, hashObject, nowIso } from "../../core/object.js";
import { evaluatePermissions } from "../../core/permissions.js";
import { validateRequiredPayload } from "../../core/schema.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";

const DEFAULT_OUTPUT_TYPES = ["speech", "claim", "candidate", "critique", "proposal", "risk_claim", "action_intent", "state_observation"];

export class AgentOutputProtocol {
  constructor({ trace = new TraceReplayAudit(), idFactory = createIdFactory("output"), clock } = {}) {
    this.trace = trace;
    this.idFactory = idFactory;
    this.clock = clock;
  }

  createOutputEnvelope(request = {}) {
    return {
      raw_output_id: this.idFactory("raw_output"),
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      agent_id: request.agent_id,
      agent_role_type: request.agent_role_type ?? "participant",
      invocation_reason: request.invocation_reason,
      content: deepClone(request.latest_agent_output),
      content_hash: hashObject(request.latest_agent_output ?? ""),
      context_view_ref: request.current_context_view?.context_view_id ?? request.current_context_view?.ref,
      trace_context: request.trace_context,
      received_at: nowIso(this.clock)
    };
  }

  loadOutputContract(request = {}) {
    const contract = request.output_contract ?? request.stage_contract?.output_contract ?? {};
    return {
      contract_id: contract.contract_id ?? this.idFactory("output_contract"),
      allowed_output_types: contract.allowed_output_types ?? DEFAULT_OUTPUT_TYPES,
      required_fields: contract.required_fields ?? {},
      evidence_policy: contract.evidence_policy ?? {
        require_for_types: ["claim", "risk_claim", "proposal", "decision"]
      },
      forbidden_intents: contract.forbidden_intents ?? ["direct_state_commit", "jump_stage", "final_decision_without_stage"],
      repair_policy: contract.repair_policy ?? { strategy: "degrade_or_repair" }
    };
  }

  classifyOutput(envelope, output_contract = {}) {
    const content = envelope.content;
    if (content && typeof content === "object") {
      const declared = content.output_type ?? content.type ?? content.message_type;
      if (declared) {
        return { output_type: normalizeType(declared), confidence: 0.95, reason: "declared_type" };
      }
      if (content.action_proposal || content.action_intents?.length) return { output_type: "action_intent", confidence: 0.9, reason: "contains_action" };
      if (content.risks?.length || content.risk) return { output_type: "risk_claim", confidence: 0.85, reason: "contains_risk" };
      if (content.claims?.length || content.claim) return { output_type: "claim", confidence: 0.8, reason: "contains_claim" };
    }

    const text = String(content ?? "");
    if (/ACTION:|action_intent|修改|更新状态|state/i.test(text)) return { output_type: "action_intent", confidence: 0.7, reason: "text_action_marker" };
    if (/risk|风险|漏洞|no-go/i.test(text)) return { output_type: "risk_claim", confidence: 0.7, reason: "text_risk_marker" };
    if (/because|therefore|证据|依据|claim/i.test(text)) return { output_type: "claim", confidence: 0.65, reason: "text_claim_marker" };
    return { output_type: "speech", confidence: 0.6, reason: "default_speech" };
  }

  normalizeAgentOutput(envelope, output_contract = {}) {
    const classification = this.classifyOutput(envelope, output_contract);
    const content = envelope.content;
    const payload = normalizePayload(content, classification.output_type);
    return {
      normalized_output_id: this.idFactory("normalized"),
      raw_output_id: envelope.raw_output_id,
      meeting_id: envelope.meeting_id,
      stage_id: envelope.stage_id,
      turn_id: envelope.turn_id,
      agent_id: envelope.agent_id,
      output_type: classification.output_type,
      message_type: outputTypeToMessageType(classification.output_type),
      classification,
      payload,
      content_summary: compactSummary(payload),
      declared_intents: extractDeclaredIntents(content, classification.output_type),
      evidence_refs: arrayify(payload.evidence_refs),
      normalized_at: nowIso(this.clock)
    };
  }

  validateProtocol(normalized_output, output_contract = {}, permission_snapshot = {}) {
    const errors = [];
    const warnings = [];
    if (!output_contract.allowed_output_types.includes(normalized_output.output_type)) {
      errors.push(`output_type not allowed: ${normalized_output.output_type}`);
    }

    const requiredFields = output_contract.required_fields?.[normalized_output.output_type] ?? [];
    const payloadValidation = validateRequiredPayload(normalized_output.payload, requiredFields);
    errors.push(...payloadValidation.errors);

    const evidenceRequired = output_contract.evidence_policy?.require_for_types?.includes(normalized_output.output_type);
    if (evidenceRequired && !arrayify(normalized_output.payload?.evidence_refs).length && !normalized_output.payload?.assumption) {
      warnings.push("evidence_or_assumption_required");
    }

    const forbidden = normalized_output.declared_intents.filter((intent) => output_contract.forbidden_intents.includes(intent));
    if (forbidden.length) errors.push(`forbidden_intent: ${forbidden.join(",")}`);

    const permissionCapabilities = [`agent.output.${normalized_output.output_type}`];
    if (normalized_output.output_type === "action_intent") permissionCapabilities.push("action.propose");
    const permission_result = evaluatePermissions(permission_snapshot, normalized_output.agent_id, permissionCapabilities);
    if (!permission_result.allowed) errors.push(`permission_denied: ${permission_result.denied_capabilities.join(",")}`);

    return {
      valid: errors.length === 0,
      errors,
      warnings,
      permission_result,
      decision: errors.length ? "reject" : warnings.length ? "degrade" : "accept"
    };
  }

  detectBoundaryViolation(normalized_output, context_view = {}, visibility_rule = {}) {
    const contentText = JSON.stringify(normalized_output.payload ?? {});
    const forbiddenTerms = arrayify(visibility_rule.forbidden_terms ?? context_view.forbidden_terms);
    const matchedForbiddenTerms = forbiddenTerms.filter((term) => contentText.includes(term));
    const outputFutureFlag = Boolean(normalized_output.payload?.future_knowledge || normalized_output.payload?.boundary_violation);
    return {
      violated: matchedForbiddenTerms.length > 0 || outputFutureFlag,
      matched_forbidden_terms: matchedForbiddenTerms,
      future_knowledge_detected: outputFutureFlag,
      reason: matchedForbiddenTerms.length ? "forbidden_context_leak" : outputFutureFlag ? "future_or_private_knowledge" : undefined
    };
  }

  createMessageCandidate(normalized_output) {
    return {
      message_candidate_id: this.idFactory("message_candidate"),
      meeting_id: normalized_output.meeting_id,
      stage_id: normalized_output.stage_id,
      turn_id: normalized_output.turn_id,
      agent_id: normalized_output.agent_id,
      message_type: normalized_output.message_type,
      payload: deepClone(normalized_output.payload),
      scope: normalized_output.payload?.scope ?? "stage_scope",
      source_output_ref: normalized_output.normalized_output_id
    };
  }

  extractActionProposal(normalized_output, request = {}) {
    if (normalized_output.output_type !== "action_intent") return undefined;
    const payload = normalized_output.payload ?? {};
    const proposal = payload.action_proposal ?? payload.action ?? {};
    const target = proposal.target ?? payload.target ?? {
      state_plane: payload.state_plane,
      path: payload.path
    };
    return {
      action_id: proposal.action_id ?? this.idFactory("action"),
      action_type: proposal.action_type ?? payload.action_type ?? "update_state",
      source: proposal.source ?? { type: "agent", agent_id: normalized_output.agent_id },
      target,
      payload: proposal.payload ?? {
        path: payload.path,
        value: payload.value,
        operations: payload.operations
      },
      evidence_refs: arrayify(payload.evidence_refs),
      output_ref: normalized_output.normalized_output_id,
      base_version: request.current_state_version ?? request.current_state?.version ?? 0
    };
  }

  createPatchCandidate(action_proposal, request = {}) {
    if (!action_proposal?.payload?.operations && !action_proposal?.payload?.path && !action_proposal?.target?.path) return undefined;
    const operations = action_proposal.payload.operations ?? [{
      op: action_proposal.payload.op ?? "replace",
      path: action_proposal.payload.path ?? action_proposal.target.path,
      value: action_proposal.payload.value
    }];
    return {
      patch_id: this.idFactory("patch_candidate"),
      patch_type: "state_patch_candidate",
      action_ref: action_proposal.action_id,
      base_version: action_proposal.base_version ?? request.current_state_version ?? 0,
      operations,
      source: action_proposal.source,
      candidate_only: true
    };
  }

  createQualityGateRequest(normalized_output, validation_result, boundary_violation, quality_policy = {}) {
    if (validation_result.warnings.length === 0 && !boundary_violation.violated && !quality_policy.always_gate) return undefined;
    return {
      request_id: this.idFactory("quality_gate"),
      gate_type: boundary_violation.violated ? "boundary_gate" : "output_quality_gate",
      object_ref: normalized_output.normalized_output_id,
      warnings: validation_result.warnings,
      boundary_violation,
      policy: quality_policy
    };
  }

  processAgentOutput(request = {}) {
    const missing = ["meeting_id", "stage_id", "agent_id", "latest_agent_output", "permission_snapshot", "trace_context"].filter((field) => request[field] === undefined || request[field] === null);
    if (missing.length) {
      return {
        ok: false,
        runtime_decision: "reject",
        controller_instruction: runtimeInstruction("block", "agent_output_request_missing_fields", { missing }),
        errors: missing
      };
    }
    const output_contract = this.loadOutputContract(request);
    const envelope = this.createOutputEnvelope(request);
    const normalized_object = this.normalizeAgentOutput(envelope, output_contract);
    const validation_result = this.validateProtocol(normalized_object, output_contract, request.permission_snapshot);
    const boundary_violation = this.detectBoundaryViolation(normalized_object, request.current_context_view ?? {}, request.visibility_rule ?? {});
    if (boundary_violation.violated) {
      validation_result.valid = false;
      validation_result.errors.push(boundary_violation.reason);
      validation_result.decision = "reject";
    }

    const message = validation_result.valid ? this.createMessageCandidate(normalized_object) : undefined;
    const action_proposal = validation_result.valid ? this.extractActionProposal(normalized_object, request) : undefined;
    const state_patch_proposal = validation_result.valid ? this.createPatchCandidate(action_proposal, request) : undefined;
    const quality_gate_request = this.createQualityGateRequest(normalized_object, validation_result, boundary_violation, request.quality_policy ?? {});
    const memory_commit_request = validation_result.valid && request.memory_policy?.commit_agent_output
      ? {
          request_id: this.idFactory("memory_commit"),
          object_ref: normalized_object.normalized_output_id,
          policy: request.memory_policy
        }
      : undefined;

    const runtime_decision = validation_result.valid
      ? validation_result.warnings.length || quality_gate_request ? "degraded" : "accept"
      : validation_result.errors.some((error) => String(error).includes("forbidden") || String(error).includes("permission")) ? "reject" : "repair";

    const trace_record = this.recordProtocolTrace(request, {
      envelope,
      normalized_object,
      validation_result,
      boundary_violation,
      message,
      action_proposal,
      state_patch_proposal,
      decision: runtime_decision
    });

    return {
      ok: validation_result.valid,
      controller_instruction: runtimeInstruction(instructionForDecision(runtime_decision, action_proposal, state_patch_proposal), reasonForDecision(runtime_decision), {
        normalized_output_id: normalized_object.normalized_output_id
      }),
      runtime_decision,
      normalized_object,
      message,
      action_proposal,
      state_patch_proposal,
      context_refresh_request: boundary_violation.violated ? { request_id: this.idFactory("context_refresh"), reason: "boundary_violation" } : undefined,
      quality_gate_request,
      memory_commit_request,
      trace_record,
      audit_result: {
        status: validation_result.valid ? "passed" : "failed",
        issues: validation_result.errors.map((code) => ({ code })),
        checked: ["contract", "permission", "boundary", "state_write_guard"]
      },
      user_visible_summary: validation_result.valid ? undefined : "Agent output was rejected or needs repair before entering runtime."
    };
  }

  recordProtocolTrace(request, { envelope, normalized_object, validation_result, boundary_violation, message, action_proposal, state_patch_proposal, decision }) {
    const rawRecord = this.trace.recordRuntimeFact({
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      agent_id: request.agent_id,
      record_type: "agent.output",
      module: "AgentOutputProtocol",
      phase: "agent_output_protocol",
      input_refs: {
        raw_output_ref: envelope.raw_output_id,
        context_view_ref: envelope.context_view_ref
      },
      output_refs: {
        normalized_output_ref: normalized_object.normalized_output_id,
        message_candidate_ref: message?.message_candidate_id,
        action_ref: action_proposal?.action_id,
        patch_ref: state_patch_proposal?.patch_id
      },
      permission_result: validation_result.permission_result,
      quality_gate_result: boundary_violation.violated ? { status: "failed", reason: boundary_violation.reason } : undefined,
      status: validation_result.valid ? "accepted" : "rejected",
      decision,
      errors: validation_result.errors,
      warnings: validation_result.warnings,
      trace_context: request.trace_context
    });
    this.trace.recordProtocolChainTrace({
      meeting_id: request.meeting_id,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      agent_id: request.agent_id,
      raw_output: envelope,
      normalized_output: normalized_object,
      message: message ? { message_id: message.message_candidate_id } : undefined,
      action: action_proposal,
      patch: state_patch_proposal,
      trace_context: request.trace_context
    });
    return rawRecord;
  }

  auditAgentOutputLineage({ message, action, state_patch } = {}) {
    const issues = [];
    if (action && !message) issues.push({ code: "action_missing_message_lineage" });
    if (state_patch && !action) issues.push({ code: "patch_missing_action_lineage" });
    return {
      status: issues.length ? "failed" : "passed",
      issues
    };
  }

  replayOutputProtocol({ trace_record, snapshots = {} } = {}) {
    return {
      replay_result_id: this.idFactory("output_replay"),
      status: trace_record ? "replayed" : "non_replayable",
      trace_id: trace_record?.trace_id,
      normalized_output_ref: trace_record?.output_refs?.normalized_output_ref,
      snapshot_refs: Object.keys(snapshots)
    };
  }
}

function normalizeType(type) {
  const value = String(type);
  if (value === "risk") return "risk_claim";
  if (value === "action") return "action_intent";
  if (value === "statement") return "speech";
  return value;
}

function normalizePayload(content, outputType) {
  if (content && typeof content === "object") {
    if (content.payload) return deepClone(content.payload);
    if (content.content && typeof content.content === "object") return deepClone(content.content);
    return deepClone(content);
  }
  return { text: String(content ?? ""), output_type: outputType };
}

function outputTypeToMessageType(outputType) {
  if (outputType === "speech") return "statement";
  if (outputType === "candidate") return "proposal";
  if (outputType === "state_observation") return "claim";
  return outputType;
}

function extractDeclaredIntents(content, outputType) {
  const intents = new Set();
  if (outputType === "action_intent") intents.add("action_proposal");
  if (content && typeof content === "object") {
    for (const intent of arrayify(content.declared_intents ?? content.intents)) intents.add(intent);
    if (content.state_patch || content.committed_patch) intents.add("direct_state_commit");
    if (content.flow_control) intents.add("jump_stage");
  }
  const text = typeof content === "string" ? content : JSON.stringify(content ?? {});
  if (/直接写入|commit state|committed_patch|直接修改状态/i.test(text)) intents.add("direct_state_commit");
  if (/跳到最终|skip to final|结束会议/i.test(text)) intents.add("jump_stage");
  return [...intents];
}

function instructionForDecision(decision, action_proposal, state_patch_proposal) {
  if (decision === "accept" && state_patch_proposal) return "state_patch_pipeline_required";
  if (decision === "accept" && action_proposal) return "action_pipeline_required";
  if (decision === "accept" || decision === "degraded") return "message_system_required";
  if (decision === "repair") return "repair_output";
  return "skip_or_block_output";
}

function reasonForDecision(decision) {
  if (decision === "accept") return "agent_output_protocol_accepted";
  if (decision === "degraded") return "agent_output_accepted_with_warnings";
  if (decision === "repair") return "agent_output_requires_repair";
  return "agent_output_rejected";
}
