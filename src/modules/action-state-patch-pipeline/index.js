import { createIdFactory } from "../../core/id.js";
import { arrayify, deepClone, nowIso } from "../../core/object.js";
import { evaluatePermissions } from "../../core/permissions.js";
import { requireFields } from "../../core/schema.js";
import { parsePath } from "../../core/json-patch.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";
import { StateTransactionManager } from "../state-transaction/index.js";

const DEFAULT_ACTION_TYPES = [
  "update_state",
  "append_state",
  "mark_degraded",
  "record_message_index",
  "append_candidate_evaluation",
  "request_repair",
  "request_human_review",
  "request_rollback"
];

export class ActionStatePatchPipeline {
  constructor({
    transactionManager = new StateTransactionManager(),
    trace = new TraceReplayAudit(),
    idFactory = createIdFactory("pipeline"),
    clock,
    actionRegistry = DEFAULT_ACTION_TYPES
  } = {}) {
    this.transactionManager = transactionManager;
    this.trace = trace;
    this.idFactory = idFactory;
    this.clock = clock;
    this.actionRegistry = new Set(actionRegistry);
  }

  receiveActionProposal(action_proposal, request = {}) {
    return {
      intake_id: this.idFactory("action_intake"),
      action_proposal: deepClone(action_proposal),
      event_ref: request.latest_event?.event_id ?? request.latest_event,
      trace_context: request.trace_context,
      received_at: nowIso(this.clock)
    };
  }

  validateActionProposal(action_proposal, action_contract = {}) {
    const errors = [];
    const required = requireFields(action_proposal ?? {}, ["action_type", "source", "target", "payload"], "action_proposal");
    errors.push(...required.errors);

    const allowedTypes = action_contract.allowed_action_types ?? [...this.actionRegistry];
    if (action_proposal?.action_type && allowedTypes.length && !allowedTypes.includes(action_proposal.action_type)) {
      errors.push(`unsupported action_type: ${action_proposal.action_type}`);
    }
    if (action_proposal?.idempotency_key === "") errors.push("idempotency_key cannot be empty");

    return {
      valid: errors.length === 0,
      errors,
      warnings: action_proposal?.action_id ? [] : ["action_id missing; runtime id will be assigned"]
    };
  }

  checkActionPermission(action_proposal, permission_snapshot = {}) {
    const actorId = action_proposal?.source?.agent_id ?? action_proposal?.source?.service_id ?? action_proposal?.source?.runtime_id ?? "runtime";
    const targetPlane = action_proposal?.target?.state_plane ?? action_proposal?.target?.plane ?? parsePath(action_proposal?.target?.path ?? "")[0] ?? "state";
    const required = action_proposal?.required_capabilities ?? [
      "action.propose",
      `action.${action_proposal?.action_type}`,
      `state.write.${targetPlane}`
    ];
    return evaluatePermissions(permission_snapshot, actorId, required);
  }

  compileActionToPatch(action_proposal, { meeting_id, stage_id, current_state, patch_policy = {} } = {}) {
    if (!action_proposal?.action_id) {
      action_proposal = { ...action_proposal, action_id: this.idFactory("action") };
    }
    const actionType = action_proposal.action_type;
    const payload = action_proposal.payload ?? {};
    const target = action_proposal.target ?? {};
    const baseVersion = action_proposal.base_version ?? current_state?.version ?? current_state?.state_version ?? 0;
    let operations = [];

    if (Array.isArray(payload.operations)) {
      operations = payload.operations;
    } else if (payload.patch?.operations) {
      operations = payload.patch.operations;
    } else if (actionType === "update_state") {
      operations = [{ op: "replace", path: target.path ?? payload.path, value: payload.value }];
    } else if (actionType === "append_state") {
      operations = [{ op: "append", path: target.path ?? payload.path, value: payload.value }];
    } else if (actionType === "mark_degraded") {
      operations = [{ op: "mark_degraded", path: target.path ?? payload.path ?? `/stages/${stage_id}`, value: { reason: payload.reason } }];
    } else if (actionType === "record_message_index") {
      operations = [{
        op: "append",
        path: `/message_index/${stage_id}`,
        value: payload.message_ref ?? payload.message_id
      }];
    } else if (actionType === "append_candidate_evaluation") {
      operations = [{
        op: "append",
        path: `/stage_outputs/${stage_id}/evaluations`,
        value: {
          candidate_id: payload.candidate_id,
          score: payload.score,
          rationale: payload.rationale,
          evidence_refs: payload.evidence_refs ?? []
        }
      }];
    } else {
      operations = payload.path ? [{ op: payload.op ?? "replace", path: payload.path, value: payload.value }] : [];
    }

    const patch = {
      patch_id: this.idFactory("patch"),
      patch_type: patch_policy.patch_type ?? "state_patch",
      meeting_id,
      stage_id,
      action_ref: action_proposal.action_id,
      base_version: baseVersion,
      operations,
      source: deepClone(action_proposal.source),
      required_capabilities: patch_policy.required_capabilities,
      required_gates: patch_policy.required_gates ?? [],
      created_at: nowIso(this.clock)
    };

    return patch;
  }

  analyzePatchImpact(state_patch_proposal, state_index = {}) {
    const planes = [...new Set((state_patch_proposal?.operations ?? []).map((operation) => parsePath(operation.path)[0] ?? "state"))];
    const highImpactPlanes = arrayify(state_index.high_impact_planes ?? ["final_output", "decision", "risk", "world_state", "runtime"]);
    return {
      impact_report_id: this.idFactory("impact"),
      state_planes: planes,
      write_paths: (state_patch_proposal?.operations ?? []).map((operation) => operation.path),
      requires_context_refresh: planes.length > 0,
      requires_memory_commit: planes.some((plane) => ["final_output", "decision", "risk", "stage_outputs"].includes(plane)),
      requires_quality_gate: planes.some((plane) => highImpactPlanes.includes(plane)),
      generated_at: nowIso(this.clock)
    };
  }

  processAction(request = {}) {
    const action = request.action_proposal;
    const intake = this.receiveActionProposal(action, request);
    const action_validation_result = this.validateActionProposal(action, request.action_contract ?? {});
    if (!action_validation_result.valid) {
      console.error("DEBUG action_schema_invalid:", JSON.stringify(action_validation_result, null, 2));
      console.error("DEBUG action_proposal:", JSON.stringify(action, null, 2));
      return this.rejectAction(request, "action_schema_invalid", { intake, action_validation_result });
    }

    const permission_result = this.checkActionPermission(action, request.permission_snapshot ?? {});
    if (!permission_result.allowed) {
      return this.rejectAction(request, "permission_denied", { intake, action_validation_result, permission_result });
    }

    const state_patch_proposal = request.state_patch_proposal ?? this.compileActionToPatch(action, {
      meeting_id: request.meeting_id,
      stage_id: request.stage_id,
      current_state: request.current_state,
      patch_policy: request.patch_policy
    });

    const impact_report = this.analyzePatchImpact(state_patch_proposal, request.state_index ?? {});
    const patch_validation_result = this.transactionManager.validateStatePatchProposal(
      state_patch_proposal,
      request.state_schema ?? {},
      request.stage_rule ?? {}
    );
    if (!patch_validation_result.valid) {
      return this.rejectAction(request, "patch_schema_invalid", {
        intake,
        action_validation_result,
        permission_result,
        state_patch_proposal,
        impact_report,
        patch_validation_result
      });
    }

    const quality_gate_request = impact_report.requires_quality_gate
      ? {
          request_id: this.idFactory("quality_gate"),
          gate_type: "patch_impact_gate",
          object_ref: state_patch_proposal.patch_id,
          state_planes: impact_report.state_planes,
          policy: request.gate_policy ?? {}
        }
      : undefined;

    if (request.auto_commit === false) {
      const trace_record = this.recordPipelineTrace(request, {
        decision: "patch_ready",
        action,
        state_patch_proposal,
        permission_result,
        impact_report
      });
      return {
        ok: true,
        runtime_decision: "patch_ready",
        controller_instruction: runtimeInstruction("commit_state_patch", "patch_ready_for_transaction"),
        normalized_object: { action, state_patch_proposal, impact_report },
        action_proposal: action,
        state_patch_proposal,
        quality_gate_request,
        context_refresh_request: impact_report.requires_context_refresh ? createContextRefreshRequest(this, request, impact_report) : undefined,
        trace_record
      };
    }

    const commit_result = this.transactionManager.commitStateTransaction({
      ...request,
      state_patch_proposal,
      permission_snapshot: request.permission_snapshot,
      gate_policy: request.gate_policy ?? {},
      action_proposal: action
    });
    const trace_record = this.recordPipelineTrace(request, {
      decision: commit_result.ok ? "committed" : "rejected",
      action,
      state_patch_proposal,
      permission_result,
      impact_report,
      commit_result
    });

    return {
      ok: commit_result.ok,
      runtime_decision: commit_result.ok ? "committed" : commit_result.runtime_decision,
      controller_instruction: commit_result.controller_instruction,
      normalized_object: { action, state_patch_proposal, impact_report },
      action_proposal: action,
      state_patch_proposal,
      commit_result: commit_result.commit_result,
      rollback_result: commit_result.rollback_result,
      state_diff: commit_result.state_diff,
      context_refresh_request: commit_result.context_refresh_request,
      memory_commit_request: commit_result.memory_commit_request,
      quality_gate_request,
      trace_record,
      audit_result: commit_result.audit_result,
      user_visible_summary: commit_result.ok ? "State patch committed." : `Action rejected: ${commit_result.runtime_decision}.`
    };
  }

  rejectAction(request, reason, details = {}) {
    const action = request.action_proposal;
    const trace_record = this.recordPipelineTrace(request, {
      decision: reason,
      action,
      permission_result: details.permission_result,
      errors: [reason]
    });
    return {
      ok: false,
      runtime_decision: "rejected",
      controller_instruction: runtimeInstruction(reason === "permission_denied" ? "block" : "repair_or_skip", reason),
      normalized_object: { action },
      action_proposal: action,
      trace_record,
      audit_result: {
        status: "failed",
        issues: [{ code: reason, severity: reason === "permission_denied" ? "high" : "medium" }]
      },
      user_visible_summary: `Action rejected: ${reason}.`,
      ...details
    };
  }

  recordPipelineTrace(request, { decision, action, state_patch_proposal, permission_result, impact_report, commit_result, errors = [] } = {}) {
    const record_type = state_patch_proposal ? "patch.proposed" : "action.proposed";
    return this.trace.recordRuntimeFact({
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      agent_id: request.agent_id ?? action?.source?.agent_id,
      record_type,
      module: "ActionStatePatchPipeline",
      phase: "action_state_patch_pipeline",
      input_refs: {
        event_ref: request.latest_event?.event_id ?? request.latest_event,
        message_ref: request.latest_message?.message_id ?? request.latest_message,
        action_ref: action?.action_id
      },
      output_refs: {
        patch_ref: state_patch_proposal?.patch_id,
        impact_report_id: impact_report?.impact_report_id,
        commit_id: commit_result?.commit_result?.commit_id
      },
      permission_result,
      transaction_result: commit_result?.commit_result ?? commit_result?.rollback_result,
      status: errors.length ? "rejected" : "accepted",
      decision,
      errors,
      trace_context: request.trace_context
    });
  }

  auditStatePatchReplayability({ trace_record, state_diff } = {}) {
    const issues = [];
    if (!trace_record?.input_refs?.action_ref) issues.push({ code: "missing_action_ref" });
    if (!state_diff && !trace_record?.output_refs?.commit_id) issues.push({ code: "missing_state_diff_or_commit" });
    return {
      status: issues.length ? "failed" : "passed",
      issues,
      controller_instruction: runtimeInstruction(issues.length ? "degrade_or_human_review" : "continue", issues.length ? "patch_not_replayable" : "patch_replayable")
    };
  }
}

function createContextRefreshRequest(service, request, impact_report) {
  return {
    request_id: service.idFactory("context_refresh"),
    reason: "patch_ready_or_committed",
    meeting_id: request.meeting_id,
    stage_id: request.stage_id,
    dirty_paths: impact_report.write_paths
  };
}
