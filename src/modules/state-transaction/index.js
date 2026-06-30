import { createIdFactory } from "../../core/id.js";
import { arrayify, deepClone, nowIso } from "../../core/object.js";
import { collectWriteSet, parsePath, pathStartsWith } from "../../core/json-patch.js";
import { evaluatePermissions } from "../../core/permissions.js";
import { InMemoryStateStore } from "../../core/stores.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";

const ALLOWED_PATCH_OPS = ["add", "replace", "remove", "merge", "append", "mark_degraded"];

export class StateTransactionManager {
  constructor({
    stateStore = new InMemoryStateStore(),
    trace = new TraceReplayAudit(),
    idFactory = createIdFactory("tx"),
    clock,
    transactionPolicy = {}
  } = {}) {
    this.stateStore = stateStore;
    this.trace = trace;
    this.idFactory = idFactory;
    this.clock = clock;
    this.transactionPolicy = {
      trace_policy: "loose",
      memory_commit_policy: "outbox",
      ...transactionPolicy
    };
    this.transactions = new Map();
    this.commitLog = [];
    this.rollbackLog = [];
  }

  createTransaction(request = {}) {
    const patch = request.state_patch_proposal;
    const transaction = {
      transaction_id: this.idFactory("tx"),
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      agent_id: request.agent_id ?? patch?.source?.agent_id,
      scope: request.transaction_scope ?? patch?.transaction_scope ?? "stage",
      status: "created",
      patch_set: patch ? [deepClone(patch)] : [],
      read_set: arrayify(patch?.read_set),
      write_set: collectWriteSet(patch?.operations ?? []),
      base_version: request.current_state_version ?? patch?.base_version,
      source_chain: {
        latest_agent_output: request.latest_agent_output?.raw_output_id ?? request.latest_agent_output,
        latest_message: request.latest_message?.message_id ?? request.latest_message,
        latest_event: request.latest_event?.event_id ?? request.latest_event,
        action_ref: request.action_proposal?.action_id ?? patch?.action_ref,
        patch_ref: patch?.patch_id
      },
      created_at: nowIso(this.clock)
    };
    this.transactions.set(transaction.transaction_id, transaction);
    return transaction;
  }

  validateStatePatchProposal(patch, state_schema = {}, stage_rule = {}) {
    const errors = [];
    const warnings = [];
    if (!patch || typeof patch !== "object") {
      return { valid: false, errors: ["state_patch_proposal is required"], warnings };
    }
    if (!patch.patch_id) errors.push("patch_id is required");
    if (!Array.isArray(patch.operations) || patch.operations.length === 0) {
      errors.push("operations must be a non-empty array");
    }

    for (const operation of patch.operations ?? []) {
      if (!ALLOWED_PATCH_OPS.includes(operation.op)) {
        errors.push(`unsupported patch op: ${operation.op}`);
      }
      if (!operation.path) errors.push("operation.path is required");
      for (const forbiddenPath of arrayify(state_schema.forbidden_paths)) {
        if (pathStartsWith(operation.path, forbiddenPath)) {
          errors.push(`target path ${operation.path} is forbidden by schema`);
        }
      }
      const allowedPaths = arrayify(state_schema.allowed_paths ?? stage_rule.allowed_paths);
      if (allowedPaths.length && !allowedPaths.some((allowed) => pathStartsWith(operation.path, allowed))) {
        errors.push(`target path ${operation.path} is outside allowed state scope`);
      }
      if ((operation.op === "add" || operation.op === "replace" || operation.op === "append" || operation.op === "merge") && operation.value === undefined) {
        errors.push(`operation.value is required for ${operation.op}`);
      }
    }

    if (!patch.action_ref) warnings.push("patch has no action_ref; audit may fail unless this is a runtime patch");
    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  bindPermissionSnapshot(transaction, permission_snapshot = {}) {
    const patch = transaction.patch_set[0];
    const actorId = transaction.agent_id ?? patch?.source?.agent_id ?? patch?.source?.service_id ?? "runtime";
    const required = patchRequiredCapabilities(patch);
    const permission_result = evaluatePermissions(permission_snapshot, actorId, required);
    transaction.permission_result = permission_result;
    transaction.status = permission_result.allowed ? "permission_bound" : "permission_denied";
    this.transactions.set(transaction.transaction_id, transaction);
    return permission_result;
  }

  detectStateWriteConflicts(transaction, current_state_version) {
    const expected = transaction.base_version ?? 0;
    const current = current_state_version ?? this.stateStore.get(transaction.meeting_id).version;
    const conflict = expected !== current;
    const conflict_result = {
      conflict,
      conflict_type: conflict ? "state_version_conflict" : undefined,
      expected_version: expected,
      current_version: current,
      write_set: transaction.write_set
    };
    transaction.conflict_result = conflict_result;
    transaction.status = conflict ? "conflicted" : "prepared";
    this.transactions.set(transaction.transaction_id, transaction);
    return conflict_result;
  }

  compileCommitPlan(transaction, validated_patches = transaction.patch_set) {
    const commit_plan = {
      commit_plan_id: this.idFactory("commit_plan"),
      transaction_id: transaction.transaction_id,
      meeting_id: transaction.meeting_id,
      base_version: transaction.base_version,
      operations: validated_patches.flatMap((patch) => patch.operations ?? []),
      patch_refs: validated_patches.map((patch) => patch.patch_id),
      write_set: transaction.write_set,
      created_at: nowIso(this.clock)
    };
    transaction.commit_plan = commit_plan;
    transaction.status = "commit_plan_compiled";
    this.transactions.set(transaction.transaction_id, transaction);
    return commit_plan;
  }

  requestPreCommitQualityGate(commit_plan, gate_policy = {}) {
    const highRisk = commit_plan.write_set.some((path) => {
      const first = parsePath(path)[0];
      return arrayify(gate_policy.high_risk_planes ?? ["final_output", "decision", "risk", "world_state"]).includes(first);
    });
    if (!highRisk || gate_policy.disabled) {
      return { status: "passed", gate_type: "pre_commit", skipped: !highRisk };
    }
    if (gate_policy.fail) {
      return { status: "failed", gate_type: "pre_commit", reason: gate_policy.fail_reason ?? "quality_gate_failed" };
    }
    return { status: "passed", gate_type: "pre_commit" };
  }

  commitStateTransaction(request = {}) {
    const transaction = this.createTransaction(request);
    const current = this.stateStore.ensure(request.meeting_id, request.current_state ?? {});
    transaction.base_version = transaction.base_version ?? current.version;

    const patch = request.state_patch_proposal;
    const validation = this.validateStatePatchProposal(patch, request.state_schema ?? {}, request.stage_rule ?? {});
    transaction.validation_result = validation;
    if (!validation.valid) {
      return this.rollbackPendingTransaction(transaction, "patch_validation_failed", { validation });
    }

    const permission_result = this.bindPermissionSnapshot(transaction, request.permission_snapshot ?? {});
    if (!permission_result.allowed) {
      return this.rollbackPendingTransaction(transaction, "permission_denied", { permission_result });
    }

    const conflict_result = this.detectStateWriteConflicts(transaction, current.version);
    if (conflict_result.conflict) {
      return this.rollbackPendingTransaction(transaction, "state_version_conflict", { conflict_result });
    }

    const commit_plan = this.compileCommitPlan(transaction);
    const gate_result = request.gate_result ?? this.requestPreCommitQualityGate(commit_plan, request.gate_policy ?? {});
    transaction.quality_gate_result = gate_result;
    if (gate_result.status === "failed" || gate_result.status === "blocked") {
      return this.rollbackPendingTransaction(transaction, "quality_gate_failed", { gate_result });
    }

    const commit = this.stateStore.commit(request.meeting_id, current.version, commit_plan.operations);
    if (!commit.committed) {
      return this.rollbackPendingTransaction(transaction, commit.reason ?? "commit_failed", { commit });
    }

    const commit_record = {
      commit_id: this.idFactory("commit"),
      transaction_id: transaction.transaction_id,
      meeting_id: request.meeting_id,
      stage_id: request.stage_id,
      patch_refs: commit_plan.patch_refs,
      action_ref: patch.action_ref,
      permission_result,
      state_diff: commit.diffs,
      previous_version: commit.previous_version,
      state_version: commit.state_version,
      committed_at: nowIso(this.clock)
    };
    transaction.status = "committed";
    transaction.commit_record = commit_record;
    this.transactions.set(transaction.transaction_id, transaction);
    this.commitLog.push(commit_record);

    const context_refresh_request = {
      request_id: this.idFactory("context_refresh"),
      reason: "state_committed",
      meeting_id: request.meeting_id,
      stage_id: request.stage_id,
      state_version: commit.state_version,
      dirty_paths: transaction.write_set
    };
    const memory_commit_request = {
      request_id: this.idFactory("memory_commit"),
      reason: "state_committed",
      meeting_id: request.meeting_id,
      stage_id: request.stage_id,
      commit_id: commit_record.commit_id,
      state_version: commit.state_version,
      status: "pending"
    };

    const trace_record = this.trace.recordRuntimeFact({
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      agent_id: request.agent_id,
      record_type: "transaction.committed",
      module: "StateTransactionManager",
      phase: "state_transaction",
      input_refs: {
        patch_ref: patch.patch_id,
        action_ref: patch.action_ref
      },
      output_refs: {
        commit_id: commit_record.commit_id,
        state_version: commit.state_version
      },
      permission_result,
      quality_gate_result: gate_result,
      transaction_result: commit_record,
      decision: "committed",
      trace_context: request.trace_context
    });

    return {
      ok: true,
      runtime_decision: "committed",
      controller_instruction: runtimeInstruction("continue", "state_transaction_committed", {
        transaction_id: transaction.transaction_id,
        commit_id: commit_record.commit_id
      }),
      normalized_object: transaction,
      state_patch_proposal: patch,
      commit_record,
      commit_result: commit_record,
      state_diff: commit.diffs,
      current_state: commit.state,
      current_state_version: commit.state_version,
      context_refresh_request,
      memory_commit_request,
      trace_record,
      audit_result: {
        status: "passed",
        checked: ["patch_schema", "permission", "conflict", "quality_gate", "commit_trace"]
      }
    };
  }

  rollbackPendingTransaction(transaction, reason, details = {}) {
    const rollback_record = {
      rollback_id: this.idFactory("rollback"),
      transaction_id: transaction.transaction_id,
      meeting_id: transaction.meeting_id,
      stage_id: transaction.stage_id,
      reason,
      status: "rolled_back",
      patch_refs: transaction.patch_set.map((patch) => patch.patch_id),
      details,
      rolled_back_at: nowIso(this.clock)
    };
    transaction.status = "rolled_back";
    transaction.rollback_record = rollback_record;
    this.transactions.set(transaction.transaction_id, transaction);
    this.rollbackLog.push(rollback_record);

    const trace_record = this.trace.recordRuntimeFact({
      meeting_id: transaction.meeting_id,
      stage_id: transaction.stage_id,
      agent_id: transaction.agent_id,
      record_type: "transaction.rolled_back",
      module: "StateTransactionManager",
      phase: "state_transaction",
      input_refs: {
        patch_ref: transaction.patch_set[0]?.patch_id,
        action_ref: transaction.patch_set[0]?.action_ref
      },
      output_refs: {
        rollback_id: rollback_record.rollback_id
      },
      permission_result: transaction.permission_result,
      quality_gate_result: transaction.quality_gate_result,
      transaction_result: rollback_record,
      decision: reason,
      status: "rejected",
      errors: [reason]
    });

    return {
      ok: false,
      runtime_decision: reason === "state_version_conflict" ? "conflicted" : "rolled_back",
      controller_instruction: runtimeInstruction(reason === "permission_denied" ? "block" : "degrade_or_repair", reason, {
        transaction_id: transaction.transaction_id,
        rollback_id: rollback_record.rollback_id
      }),
      normalized_object: transaction,
      rollback_record,
      rollback_result: rollback_record,
      context_refresh_request: {
        request_id: this.idFactory("context_refresh"),
        reason: "transaction_rolled_back",
        meeting_id: transaction.meeting_id,
        stage_id: transaction.stage_id,
        dirty_paths: []
      },
      trace_record,
      audit_result: {
        status: "failed",
        issues: [{ code: reason, severity: reason === "permission_denied" ? "high" : "medium" }]
      },
      ...details
    };
  }

  rollbackTransaction(transaction_id, reason = "manual_rollback") {
    const transaction = this.transactions.get(transaction_id);
    if (!transaction) {
      return {
        ok: false,
        runtime_decision: "not_found",
        controller_instruction: runtimeInstruction("human_review", "transaction_not_found", { transaction_id })
      };
    }
    if (transaction.status !== "committed") {
      return this.rollbackPendingTransaction(transaction, reason);
    }
    const compensating_patch = this.generateCompensatingPatch(transaction.commit_record, reason);
    return {
      ok: true,
      runtime_decision: "compensation_required",
      controller_instruction: runtimeInstruction("human_review", "committed_transaction_requires_compensation", {
        transaction_id,
        compensating_patch_id: compensating_patch.patch_id
      }),
      action_proposal: {
        action_id: this.idFactory("action"),
        action_type: "request_compensation",
        payload: { reason, transaction_id }
      },
      state_patch_proposal: compensating_patch
    };
  }

  generateCompensatingPatch(commit_record, reason = "compensate_commit") {
    const operations = (commit_record?.state_diff ?? []).slice().reverse().map((diff) => ({
      op: diff.before === undefined ? "remove" : "replace",
      path: diff.path,
      value: diff.before,
      reason
    }));
    return {
      patch_id: this.idFactory("comp_patch"),
      patch_type: "compensating_patch",
      action_ref: commit_record?.action_ref,
      base_version: commit_record?.state_version,
      operations,
      source: { type: "runtime", reason }
    };
  }

  auditStateTransaction(transaction_id) {
    const transaction = this.transactions.get(transaction_id);
    if (!transaction) {
      return { status: "failed", issues: [{ code: "transaction_not_found" }] };
    }
    const issues = [];
    if (transaction.status === "committed" && !transaction.commit_record) issues.push({ code: "missing_commit_record" });
    if (transaction.status === "rolled_back" && !transaction.rollback_record) issues.push({ code: "missing_rollback_record" });
    if (!transaction.permission_result) issues.push({ code: "missing_permission_binding" });
    return {
      status: issues.length ? "failed" : "passed",
      transaction_id,
      issues
    };
  }
}

function patchRequiredCapabilities(patch = {}) {
  const explicit = arrayify(patch.required_capabilities ?? patch.required_permissions);
  if (explicit.length) return explicit;
  const capabilities = new Set(["state.transaction.commit"]);
  for (const path of collectWriteSet(patch.operations ?? [])) {
    const plane = parsePath(path)[0] ?? "state";
    capabilities.add(`state.write.${plane}`);
  }
  return [...capabilities];
}

export { InMemoryStateStore };
