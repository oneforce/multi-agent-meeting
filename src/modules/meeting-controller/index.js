import { createIdFactory } from "../../core/id.js";
import { arrayify, deepClone, nowIso } from "../../core/object.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";
import { RuntimeKernel } from "../runtime-kernel/index.js";

export class MeetingController {
  constructor({ kernel = new RuntimeKernel(), trace = kernel.trace ?? new TraceReplayAudit(), idFactory = createIdFactory("controller"), clock } = {}) {
    this.kernel = kernel;
    this.trace = trace;
    this.idFactory = idFactory;
    this.clock = clock;
    this.records = new Map();
  }

  initialize({ meeting_id, meeting_type, runtime_manifest, initial_state = {}, trace_context = {}, permission_snapshot = {} } = {}) {
    if (!meeting_id || !runtime_manifest) {
      return {
        ok: false,
        runtime_decision: "blocked",
        controller_instruction: runtimeInstruction("block", "meeting_id_and_runtime_manifest_required")
      };
    }
    const firstStage = runtime_manifest.stage_manifests?.[0];
    const record = {
      controller_id: this.idFactory("controller"),
      meeting_id,
      meeting_type: meeting_type ?? runtime_manifest.meeting_contract?.meeting_type,
      status: "created",
      stage_cursor: {
        current_stage_id: firstStage?.stage_id,
        current_stage_index: 0,
        completed_stage_ids: []
      },
      turn_cursor: undefined,
      runtime_manifest: deepClone(runtime_manifest),
      current_state: deepClone(initial_state),
      current_state_version: initial_state.version ?? 0,
      permission_snapshot,
      degraded_markers: [],
      trace_context,
      created_at: nowIso(this.clock),
      updated_at: nowIso(this.clock)
    };
    this.records.set(meeting_id, record);
    const trace_record = this.trace.recordRuntimeFact({
      meeting_id,
      meeting_type: record.meeting_type,
      record_type: "controller.initialized",
      module: "MeetingController",
      phase: "controller",
      output_refs: { controller_id: record.controller_id },
      decision: "initialized",
      trace_context
    });
    return {
      ok: true,
      runtime_decision: "initialized",
      controller_instruction: runtimeInstruction("start_meeting", "controller_initialized", { controller_id: record.controller_id }),
      normalized_object: record,
      event: { event_type: "controller.initialized", controller_id: record.controller_id },
      trace_record
    };
  }

  startMeeting(meeting_id) {
    const record = this.getRecord(meeting_id);
    if (!record) return notFound(meeting_id);
    record.status = "running";
    record.updated_at = nowIso(this.clock);
    this.records.set(meeting_id, record);
    return {
      ok: true,
      runtime_decision: "running",
      controller_instruction: runtimeInstruction("start_stage", "meeting_running", {
        stage_id: record.stage_cursor.current_stage_id
      }),
      event: { event_type: "meeting.started", meeting_id },
      trace_record: this.recordTrace(record, "meeting.started", "running")
    };
  }

  getRecord(meeting_id) {
    const record = this.records.get(meeting_id);
    return record ? deepClone(record) : undefined;
  }

  saveRecord(record) {
    record.updated_at = nowIso(this.clock);
    this.records.set(record.meeting_id, deepClone(record));
    return record;
  }

  getCurrentStage(record) {
    return record.runtime_manifest.stage_manifests?.[record.stage_cursor.current_stage_index];
  }

  startStage({ meeting_id, stage_id } = {}) {
    const record = this.getRecord(meeting_id);
    if (!record) return notFound(meeting_id);
    const stage = stage_id
      ? record.runtime_manifest.stage_manifests.find((item) => item.stage_id === stage_id)
      : this.getCurrentStage(record);
    if (!stage) return this.terminate(record, "stage_not_found");

    const result = this.kernel.handleHook({
      meeting_id,
      meeting_type: record.meeting_type,
      stage_id: stage.stage_id,
      hook: "before_stage_start",
      runtime_manifest: record.runtime_manifest,
      stage_manifest: stage,
      current_state: record.current_state,
      permission_snapshot: record.permission_snapshot,
      trace_context: record.trace_context
    });
    if (result.ok) {
      record.status = "running";
      record.stage_cursor.current_stage_id = stage.stage_id;
      this.saveRecord(record);
    }
    return result;
  }

  planStageExecution({ meeting_id, stage_id } = {}) {
    const record = this.getRecord(meeting_id);
    if (!record) return notFound(meeting_id);
    const stage = stage_id
      ? record.runtime_manifest.stage_manifests.find((item) => item.stage_id === stage_id)
      : this.getCurrentStage(record);
    if (!stage) return this.terminate(record, "stage_not_found");
    return {
      ok: true,
      runtime_decision: "stage_plan_ready",
      controller_instruction: runtimeInstruction("execute_stage", "stage_execution_plan_ready", { stage_id: stage.stage_id }),
      stage_execution_plan: {
        stage_id: stage.stage_id,
        mode: stage.stage_type,
        agents: stage.invocation_manifest?.agents ?? [],
        gates: stage.gate_manifest?.gates ?? [],
        output_contract: stage.output_contract
      },
      trace_record: this.recordTrace(record, "stage.plan.compiled", "stage_plan_ready", { stage_id: stage.stage_id })
    };
  }

  scheduleAgentInvocation({ meeting_id, stage_id, agent_id, invocation_reason = "stage_execution", current_context_view } = {}) {
    const record = this.getRecord(meeting_id);
    if (!record) return notFound(meeting_id);
    const stage = stage_id
      ? record.runtime_manifest.stage_manifests.find((item) => item.stage_id === stage_id)
      : this.getCurrentStage(record);
    const agent = agent_id
      ? stage?.invocation_manifest?.agents?.find((item) => item.agent_id === agent_id)
      : stage?.invocation_manifest?.agents?.[0];
    if (!agent) return this.terminate(record, "agent_not_found");
    const context = current_context_view ?? this.createDefaultContextView(record, stage, agent);
    const result = this.kernel.handleHook({
      meeting_id,
      meeting_type: record.meeting_type,
      stage_id: stage.stage_id,
      agent_id: agent.agent_id,
      agent,
      invocation_reason,
      hook: "before_agent_invocation",
      runtime_manifest: record.runtime_manifest,
      stage_manifest: stage,
      current_state: record.current_state,
      current_state_version: record.current_state_version,
      current_context_view: context,
      permission_snapshot: record.permission_snapshot,
      trace_context: record.trace_context
    });
    return {
      ...result,
      invocation_dispatch: result.ok
        ? {
            dispatch_id: this.idFactory("dispatch"),
            meeting_id,
            stage_id: stage.stage_id,
            agent_id: agent.agent_id,
            invocation_reason,
            context_view_ref: context.context_view_id,
            output_protocol: agent.output_protocol,
            timeout_ms: agent.timeout_ms
          }
        : undefined
    };
  }

  handleAgentOutputReceived({ meeting_id, stage_id, agent_id, latest_agent_output, current_context_view, invocation_reason = "stage_execution" } = {}) {
    const record = this.getRecord(meeting_id);
    if (!record) return notFound(meeting_id);
    const stage = stage_id
      ? record.runtime_manifest.stage_manifests.find((item) => item.stage_id === stage_id)
      : this.getCurrentStage(record);
    const result = this.kernel.handleHook({
      meeting_id,
      meeting_type: record.meeting_type,
      stage_id: stage.stage_id,
      agent_id,
      invocation_reason,
      hook: "after_agent_output",
      runtime_manifest: record.runtime_manifest,
      stage_manifest: stage,
      current_state: record.current_state,
      current_state_version: record.current_state_version,
      current_context_view: current_context_view ?? this.createDefaultContextView(record, stage, { agent_id }),
      latest_agent_output,
      permission_snapshot: record.permission_snapshot,
      trace_context: record.trace_context
    });

    if (result.commit_result?.state_version !== undefined) {
      record.current_state_version = result.commit_result.state_version;
    }
    if (result.commit_result?.state_diff) {
      record.last_state_diff = result.commit_result.state_diff;
    }
    if (result.runtime_decision === "degraded" || result.runtime_decision === "rolled_back" || result.runtime_decision === "conflicted") {
      record.degraded_markers.push({ reason: result.runtime_decision, stage_id: stage.stage_id, at: nowIso(this.clock) });
    }
    this.saveRecord(record);
    return result;
  }

  completeStage({ meeting_id, stage_output_candidate = {} } = {}) {
    const record = this.getRecord(meeting_id);
    if (!record) return notFound(meeting_id);
    const stage = this.getCurrentStage(record);
    const required = arrayify(stage?.stage_contract?.completion_criteria?.required_output_fields);
    const missing = required.filter((field) => stage_output_candidate[field] === undefined);
    if (missing.length) {
      record.degraded_markers.push({ reason: "stage_output_missing_fields", missing, stage_id: stage.stage_id, at: nowIso(this.clock) });
      this.saveRecord(record);
      return {
        ok: false,
        runtime_decision: "degraded",
        controller_instruction: runtimeInstruction("repair_or_degrade_stage", "stage_output_missing_fields", { missing }),
        trace_record: this.recordTrace(record, "stage.completion.blocked", "degraded", { missing })
      };
    }
    record.stage_cursor.completed_stage_ids.push(stage.stage_id);
    record.stage_cursor.current_stage_index += 1;
    const nextStage = this.getCurrentStage(record);
    record.stage_cursor.current_stage_id = nextStage?.stage_id;
    record.status = nextStage ? "running" : record.degraded_markers.length ? "degraded" : "completed";
    this.saveRecord(record);
    return {
      ok: true,
      runtime_decision: nextStage ? "transition" : record.status,
      controller_instruction: runtimeInstruction(nextStage ? "start_stage" : "finalize_meeting", nextStage ? "stage_completed_next_stage" : "meeting_ready_to_finish", {
        completed_stage_id: stage.stage_id,
        next_stage_id: nextStage?.stage_id
      }),
      event: { event_type: "stage.completed", stage_id: stage.stage_id },
      memory_commit_request: stage?.memory_manifest?.commit_on_stage_complete ? {
        request_id: this.idFactory("memory_commit"),
        reason: "stage_completed",
        stage_id: stage.stage_id
      } : undefined,
      trace_record: this.recordTrace(record, "stage.completed", "completed", { stage_id: stage.stage_id })
    };
  }

  runNext({ meeting_id } = {}) {
    const record = this.getRecord(meeting_id);
    if (!record) return notFound(meeting_id);
    if (record.status === "created") return this.startMeeting(meeting_id);
    if (record.status === "running") return this.startStage({ meeting_id });
    return {
      ok: true,
      runtime_decision: record.status,
      controller_instruction: runtimeInstruction("no_op", "meeting_not_running", { status: record.status })
    };
  }

  terminate(record, reason) {
    record.status = "terminated";
    this.saveRecord(record);
    return {
      ok: false,
      runtime_decision: "terminated",
      controller_instruction: runtimeInstruction("terminate", reason),
      trace_record: this.recordTrace(record, "meeting.terminated", reason)
    };
  }

  createDefaultContextView(record, stage, agent) {
    return {
      context_view_id: this.idFactory("context_view"),
      meeting_id: record.meeting_id,
      stage_id: stage?.stage_id,
      agent_id: agent?.agent_id,
      visible_refs: [],
      forbidden_terms: stage?.context_manifest?.forbidden_scopes ?? []
    };
  }

  recordTrace(record, record_type, decision, payload = {}) {
    return this.trace.recordRuntimeFact({
      meeting_id: record.meeting_id,
      meeting_type: record.meeting_type,
      stage_id: payload.stage_id ?? record.stage_cursor?.current_stage_id,
      record_type,
      module: "MeetingController",
      phase: "controller",
      decision,
      payload,
      trace_context: record.trace_context
    });
  }
}

function notFound(meeting_id) {
  return {
    ok: false,
    runtime_decision: "not_found",
    controller_instruction: runtimeInstruction("block", "controller_record_not_found", { meeting_id })
  };
}
