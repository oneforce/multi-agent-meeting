import { createIdFactory } from "../../core/id.js";
import { hashObject, nowIso, pickDefined } from "../../core/object.js";
import { InMemoryTraceStore } from "../../core/stores.js";
import { runtimeInstruction } from "../../core/result.js";

const DEFAULT_REQUIRED_RECORD_TYPES = [
  "stage.started",
  "agent.invocation",
  "agent.output",
  "message.created",
  "event.created",
  "action.proposed",
  "patch.proposed",
  "transaction.committed"
];

export class TraceReplayAudit {
  constructor({ store = new InMemoryTraceStore(), idFactory = createIdFactory("trace"), clock } = {}) {
    this.store = store;
    this.idFactory = idFactory;
    this.clock = clock;
  }

  compileTraceContract({ meeting_type, runtime_manifest = {}, trace_policy = {} } = {}) {
    const contract = {
      trace_contract_id: this.idFactory("trace_contract"),
      meeting_type: meeting_type ?? runtime_manifest.meeting_contract?.meeting_type ?? "generic",
      record_types: trace_policy.record_types ?? DEFAULT_REQUIRED_RECORD_TYPES,
      retention: trace_policy.retention ?? { policy: "keep_for_audit", days: 365 },
      strict_transaction_trace: trace_policy.strict_transaction_trace ?? true,
      snapshot_policy: trace_policy.snapshot_policy ?? {
        state: "hash_and_ref",
        context: "hash_and_ref",
        permission: "hash_and_ref"
      },
      audit_invariants: trace_policy.audit_invariants ?? [
        "agent_output_must_not_write_state",
        "message_must_precede_event",
        "event_must_precede_action",
        "patch_must_have_action_and_permission",
        "transaction_must_have_patch"
      ]
    };

    return {
      controller_instruction: runtimeInstruction("continue", "trace_contract_compiled"),
      runtime_decision: "compiled",
      trace_contract: contract,
      trace_record: this.recordRuntimeFact({
        meeting_id: runtime_manifest.meeting_contract?.meeting_id,
        meeting_type: contract.meeting_type,
        record_type: "trace.contract.compiled",
        phase: "compile",
        payload: { trace_contract_id: contract.trace_contract_id },
        decision: "compiled",
        status: "accepted"
      })
    };
  }

  startTraceSpan({ trace_context = {}, runtime_phase, object_refs = {}, meeting_id, stage_id, parent_trace_id } = {}) {
    return this.recordRuntimeFact({
      meeting_id,
      stage_id,
      record_type: "trace.span.started",
      phase: runtime_phase,
      parent_trace_id: parent_trace_id ?? trace_context.parent_trace_id,
      correlation_id: trace_context.correlation_id,
      object_refs,
      decision: "span_started",
      status: "accepted"
    });
  }

  recordRuntimeFact(input = {}) {
    const record = {
      trace_id: input.trace_id ?? this.idFactory("tr"),
      parent_trace_id: input.parent_trace_id ?? input.trace_context?.parent_trace_id,
      correlation_id: input.correlation_id ?? input.trace_context?.correlation_id ?? input.trace_context?.trace_id,
      meeting_id: input.meeting_id,
      meeting_type: input.meeting_type,
      stage_id: input.stage_id,
      turn_id: input.turn_id,
      agent_id: input.agent_id,
      record_type: input.record_type ?? "runtime.fact",
      module: input.module ?? "TraceReplayAudit",
      phase: input.phase ?? "runtime",
      status: input.status ?? "accepted",
      decision: input.decision ?? input.runtime_decision ?? "recorded",
      input_refs: input.input_refs ?? {},
      output_refs: input.output_refs ?? {},
      object_refs: input.object_refs ?? {},
      payload: input.payload ?? {},
      snapshot_refs: input.snapshot_refs ?? {},
      permission_result: input.permission_result,
      quality_gate_result: input.quality_gate_result,
      transaction_result: input.transaction_result,
      errors: input.errors ?? [],
      warnings: input.warnings ?? [],
      created_at: nowIso(this.clock)
    };
    record.record_hash = hashObject({ ...record, record_hash: undefined });
    return this.store.append(pickDefined(record));
  }

  recordAgentInvocationTrace({ invocation_request = {}, context_ref, permission_ref, output_ref, trace_context = {} } = {}) {
    return this.recordRuntimeFact({
      ...invocation_request,
      record_type: "agent.invocation",
      module: "TraceReplayAudit",
      phase: "agent_invocation",
      input_refs: {
        context_ref,
        permission_ref,
        invocation_reason: invocation_request.invocation_reason
      },
      output_refs: {
        output_ref
      },
      trace_context,
      decision: "invocation_recorded"
    });
  }

  recordProtocolChainTrace({ meeting_id, stage_id, turn_id, agent_id, raw_output, normalized_output, message, event, action, patch, trace_context = {}, decision = "protocol_chain_recorded" } = {}) {
    const broken = [];
    if (action && !event) broken.push("action_without_event");
    if (patch && !action) broken.push("patch_without_action");
    return this.recordRuntimeFact({
      meeting_id,
      stage_id,
      turn_id,
      agent_id,
      record_type: "protocol.chain",
      module: "TraceReplayAudit",
      phase: "protocol",
      input_refs: {
        raw_output_ref: raw_output?.raw_output_id,
        normalized_output_ref: normalized_output?.normalized_output_id,
        message_ref: message?.message_id,
        event_ref: event?.event_id,
        action_ref: action?.action_id,
        patch_ref: patch?.patch_id
      },
      output_refs: {
        chain_hash: hashObject({ raw_output, normalized_output, message, event, action, patch })
      },
      trace_context,
      status: broken.length ? "audit_warning" : "accepted",
      decision,
      warnings: broken
    });
  }

  queryTrace(filter = {}) {
    return this.store.query(filter);
  }

  createReplayPlan({ meeting_id, stage_id, correlation_id, scope = "stage", mode = "strict" } = {}) {
    const trace_records = this.queryTrace({ meeting_id }).filter((record) => {
      if (stage_id && record.stage_id !== stage_id) return false;
      if (correlation_id && record.correlation_id !== correlation_id) return false;
      return true;
    });

    return {
      replay_plan_id: this.idFactory("replay"),
      meeting_id,
      stage_id,
      correlation_id,
      scope,
      mode,
      trace_record_refs: trace_records.map((record) => record.trace_id),
      trace_records,
      replayable: trace_records.length > 0,
      created_at: nowIso(this.clock)
    };
  }

  executeStrictReplay({ replay_plan, trace_ledger } = {}) {
    const records = trace_ledger ?? replay_plan?.trace_records ?? [];
    const diffs = [];
    const missingHashes = records.filter((record) => !record.record_hash).map((record) => record.trace_id);
    if (missingHashes.length) {
      diffs.push({ type: "missing_record_hash", trace_ids: missingHashes });
    }

    const sorted = records.slice().sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    const orderStable = sorted.every((record, index) => record.trace_id === records[index]?.trace_id);
    if (!orderStable) {
      diffs.push({ type: "causal_order_changed" });
    }

    return {
      replay_result_id: this.idFactory("replay_result"),
      replay_plan_id: replay_plan?.replay_plan_id,
      mode: replay_plan?.mode ?? "strict",
      status: diffs.length ? "diff_detected" : "replayed",
      replayed_record_count: records.length,
      diffs,
      controller_instruction: runtimeInstruction(diffs.length ? "human_review" : "continue", diffs.length ? "replay_diff_detected" : "strict_replay_passed")
    };
  }

  auditInvariants({ trace_records = [], policy_snapshot = {} } = {}) {
    const issues = [];
    const byType = new Map();
    for (const record of trace_records) {
      const list = byType.get(record.record_type) ?? [];
      list.push(record);
      byType.set(record.record_type, list);
    }

    for (const record of trace_records) {
      if (record.record_type === "transaction.committed") {
        const transaction = record.transaction_result ?? record.payload?.transaction ?? {};
        const patchRef = record.input_refs?.patch_ref ?? transaction.patch_ref ?? transaction.patch_id;
        if (!patchRef) issues.push(issue("transaction_missing_patch", record));
      }

      if (record.record_type === "patch.proposed" || record.record_type === "transaction.committed") {
        const actionRef = record.input_refs?.action_ref ?? record.payload?.action_ref ?? record.transaction_result?.action_ref;
        const permission = record.permission_result ?? record.payload?.permission_result ?? record.transaction_result?.permission_result;
        if (!actionRef) issues.push(issue("patch_missing_action_lineage", record));
        if (!permission || permission.allowed === false) issues.push(issue("patch_missing_permission_evidence", record));
      }

      if (record.record_type === "action.proposed") {
        const eventRef = record.input_refs?.event_ref ?? record.payload?.event_ref;
        if (!eventRef) issues.push(issue("action_missing_event_lineage", record));
      }

      if (record.record_type === "event.created") {
        const messageRef = record.input_refs?.message_ref ?? record.payload?.message_ref;
        const systemEvent = record.payload?.source_type === "runtime" || record.payload?.source?.type === "runtime";
        if (!messageRef && !systemEvent) issues.push(issue("event_missing_message_lineage", record));
      }
    }

    if (policy_snapshot.require_gate_before_final_output) {
      const finalRecords = trace_records.filter((record) => record.record_type === "final_output.created");
      const gateRecords = trace_records.filter((record) => record.record_type === "quality_gate.result");
      if (finalRecords.length && !gateRecords.length) {
        issues.push({ code: "final_output_missing_quality_gate", severity: "high" });
      }
    }

    return {
      audit_result_id: this.idFactory("audit"),
      status: issues.length ? "failed" : "passed",
      checked_invariants: [
        "agent_output_must_not_write_state",
        "message_must_precede_event",
        "event_must_precede_action",
        "patch_must_have_action_and_permission",
        "transaction_must_have_patch"
      ],
      issues,
      controller_instruction: runtimeInstruction(issues.length ? "degrade_or_human_review" : "continue", issues.length ? "audit_invariants_failed" : "audit_passed")
    };
  }

  auditTrace({ meeting_id, stage_id, policy_snapshot = {} } = {}) {
    const trace_records = this.queryTrace({ meeting_id }).filter((record) => !stage_id || record.stage_id === stage_id);
    return this.auditInvariants({ trace_records, policy_snapshot });
  }

  generateUserAuditSummary({ audit_result, redaction_policy = {} } = {}) {
    const issues = audit_result?.issues ?? [];
    if (!issues.length) return "Audit passed: runtime chain is traceable.";
    const visible = redaction_policy.hide_codes ? issues.length : issues.map((item) => item.code).join(", ");
    return `Audit found ${issues.length} issue(s): ${visible}.`;
  }
}

function issue(code, record, severity = "high") {
  return {
    code,
    severity,
    trace_id: record.trace_id,
    record_type: record.record_type
  };
}

export { InMemoryTraceStore };
