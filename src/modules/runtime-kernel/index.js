import { createIdFactory } from "../../core/id.js";
import { arrayify, nowIso } from "../../core/object.js";
import { getAtPath } from "../../core/json-patch.js";
import { evaluatePermissions } from "../../core/permissions.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";
import { RuntimeManifestCompiler } from "../runtime-manifest-compiler/index.js";
import { AgentOutputProtocol } from "../agent-output-protocol/index.js";
import { MessageSystem } from "../message-system/index.js";
import { EventService } from "../event-system/index.js";
import { ActionStatePatchPipeline } from "../action-state-patch-pipeline/index.js";
import { StateTransactionManager } from "../state-transaction/index.js";

export class RuntimeKernel {
  constructor({
    trace = new TraceReplayAudit(),
    manifestCompiler,
    outputProtocol,
    messageSystem,
    eventService,
    actionPipeline,
    transactionManager,
    idFactory = createIdFactory("kernel"),
    clock
  } = {}) {
    this.trace = trace;
    this.transactionManager = transactionManager ?? new StateTransactionManager({ trace });
    this.eventService = eventService ?? new EventService({ trace });
    this.messageSystem = messageSystem ?? new MessageSystem({ trace, eventService: this.eventService });
    this.outputProtocol = outputProtocol ?? new AgentOutputProtocol({ trace });
    this.actionPipeline = actionPipeline ?? new ActionStatePatchPipeline({ trace, transactionManager: this.transactionManager });
    this.manifestCompiler = manifestCompiler ?? new RuntimeManifestCompiler({ trace });
    this.idFactory = idFactory;
    this.clock = clock;
  }

  handleHook(request = {}) {
    const envelopeValidation = this.validateRuntimeEnvelope(request);
    if (!envelopeValidation.valid) {
      return {
        ok: false,
        runtime_decision: "blocked",
        controller_instruction: runtimeInstruction("block", "runtime_envelope_invalid", envelopeValidation),
        trace_record: this.recordTrace(request, "kernel.envelope.invalid", "blocked", envelopeValidation.errors)
      };
    }

    const hook = request.hook;
    if (hook === "before_stage_start") return this.evaluateStageStart(request);
    if (hook === "before_agent_invocation") return this.guardAgentInvocation(request);
    if (hook === "after_agent_output") return this.intakeAgentOutput(request);
    if (hook === "after_message_created") return this.admitMessage(request);
    if (hook === "after_event_created") return this.admitEvent(request);
    if (hook === "after_action_proposed") return this.admitAction(request);
    if (hook === "before_state_patch_commit") return this.commitStatePatch(request);
    if (hook === "before_final_output") return this.finalizeOutput(request);

    return {
      ok: false,
      runtime_decision: "unsupported_hook",
      controller_instruction: runtimeInstruction("block", "unsupported_kernel_hook", { hook }),
      trace_record: this.recordTrace(request, "kernel.hook.unsupported", "unsupported_hook", [`unsupported hook: ${hook}`])
    };
  }

  validateRuntimeEnvelope(request) {
    const missing = ["meeting_id", "hook", "trace_context"].filter((field) => request[field] === undefined || request[field] === null);
    return {
      valid: missing.length === 0,
      errors: missing.map((field) => `${field} is required`)
    };
  }

  evaluateStageStart(request = {}) {
    const stage = request.stage_manifest ?? findStage(request.runtime_manifest, request.stage_id);
    if (!stage) {
      return this.block(request, "stage_manifest_missing");
    }
    const missingInputs = arrayify(stage.stage_contract?.required_inputs).filter((path) => getAtPath(request.current_state ?? {}, path) === undefined);
    const allowPartial = stage.stage_contract?.allow_partial;
    const decision = missingInputs.length && !allowPartial ? "blocked" : missingInputs.length ? "degraded" : "accepted";
    const trace_record = this.recordTrace(request, "stage.start.evaluated", decision, missingInputs);
    return {
      ok: decision !== "blocked",
      runtime_decision: decision,
      controller_instruction: runtimeInstruction(decision === "blocked" ? "block_stage" : "start_stage", decision === "blocked" ? "stage_required_inputs_missing" : "stage_start_allowed", {
        stage_id: stage.stage_id,
        missing_inputs: missingInputs
      }),
      normalized_object: stage,
      event: {
        event_type: decision === "blocked" ? "stage.blocked" : "stage.started",
        stage_id: stage.stage_id
      },
      trace_record,
      audit_result: {
        status: decision === "blocked" ? "failed" : "passed",
        checked: ["stage_contract", "required_inputs", "gate_manifest"]
      }
    };
  }

  guardAgentInvocation(request = {}) {
    const stage = request.stage_manifest ?? findStage(request.runtime_manifest, request.stage_id);
    const agent = request.agent ?? stage?.invocation_manifest?.agents?.find((item) => item.agent_id === request.agent_id);
    if (!agent) return this.block(request, "agent_not_declared_for_stage");
    const permission_result = evaluatePermissions(request.permission_snapshot ?? {}, request.agent_id, ["agent.invoke", ...arrayify(agent.required_capabilities)]);
    const hasContext = Boolean(request.current_context_view || request.context_view_ref || request.allow_missing_context);
    if (!permission_result.allowed || !hasContext) {
      const reason = !permission_result.allowed ? "agent_invocation_permission_denied" : "context_view_missing";
      return {
        ok: false,
        runtime_decision: "blocked",
        controller_instruction: runtimeInstruction("block_invocation", reason, { agent_id: request.agent_id }),
        permission_result,
        context_refresh_request: !hasContext ? this.createContextRefreshRequest(request, "before_agent_invocation") : undefined,
        trace_record: this.recordTrace(request, "agent.invocation.guard", "blocked", [reason], { permission_result })
      };
    }
    return {
      ok: true,
      runtime_decision: "accepted",
      controller_instruction: runtimeInstruction("invoke_agent", "agent_invocation_allowed", { agent_id: request.agent_id }),
      context_refresh_request: request.current_context_view ? undefined : this.createContextRefreshRequest(request, "before_agent_invocation"),
      permission_result,
      trace_record: this.recordTrace(request, "agent.invocation.guard", "accepted", [], { permission_result })
    };
  }

  intakeAgentOutput(request = {}) {
    const stage = request.stage_manifest ?? findStage(request.runtime_manifest, request.stage_id);
    const protocolResult = this.outputProtocol.processAgentOutput({
      ...request,
      output_contract: request.output_contract ?? stage?.stage_contract?.output_contract
    });
    if (!protocolResult.ok) {
      return {
        ...protocolResult,
        trace_record: protocolResult.trace_record
      };
    }

    const messageResult = this.messageSystem.buildMessage({
      ...request,
      normalized_object: protocolResult.normalized_object,
      message_type: protocolResult.message?.message_type,
      payload: protocolResult.message?.payload,
      source: { type: "agent", agent_id: request.agent_id, invocation_reason: request.invocation_reason },
      message_contract: request.message_contract ?? request.runtime_manifest?.protocol_manifest?.message_schema,
      conversion_policy: {
        message_to_event: request.runtime_manifest?.protocol_manifest?.message_to_event
      }
    });
    if (!messageResult.ok) {
      return {
        ok: false,
        runtime_decision: "message_blocked",
        controller_instruction: messageResult.controller_instruction,
        normalized_object: protocolResult.normalized_object,
        message: messageResult.message,
        trace_record: messageResult.trace_record,
        audit_result: messageResult.audit_result
      };
    }

    const eventResult = messageResult.event_handoff_request
      ? this.messageSystem.handoffToEventService(messageResult, request)
      : undefined;
    const action = eventResult?.action_proposal ?? protocolResult.action_proposal;
    const actionResult = action
      ? this.actionPipeline.processAction({
          ...request,
          latest_message: messageResult.message,
          latest_event: eventResult?.event,
          action_proposal: action,
          state_schema: request.runtime_manifest?.state_manifest ?? request.state_schema,
          current_state_version: request.current_state_version ?? request.current_state?.version ?? 0
        })
      : undefined;

    const trace_record = this.recordTrace(request, "kernel.agent_output.intake", actionResult?.ok === false ? "degraded" : "accepted", [], {
      protocol_ref: protocolResult.trace_record?.trace_id,
      message_ref: messageResult.message?.message_id,
      event_ref: eventResult?.event?.event_id,
      action_ref: action?.action_id,
      commit_id: actionResult?.commit_result?.commit_id
    });

    return {
      ok: actionResult ? actionResult.ok : true,
      runtime_decision: actionResult ? actionResult.runtime_decision : "accepted",
      controller_instruction: actionResult?.controller_instruction ?? runtimeInstruction("continue", "agent_output_processed"),
      normalized_object: protocolResult.normalized_object,
      message: messageResult.message,
      event: eventResult?.event ?? messageResult.event,
      action_proposal: action,
      state_patch_proposal: actionResult?.state_patch_proposal ?? protocolResult.state_patch_proposal,
      context_refresh_request: actionResult?.context_refresh_request ?? messageResult.context_refresh_request,
      quality_gate_request: protocolResult.quality_gate_request ?? messageResult.quality_gate_request ?? actionResult?.quality_gate_request,
      memory_commit_request: actionResult?.memory_commit_request ?? protocolResult.memory_commit_request,
      commit_result: actionResult?.commit_result,
      trace_record,
      audit_result: {
        status: actionResult?.audit_result?.status ?? "passed",
        checked: ["output_protocol", "message_system", "event_service", "action_patch_pipeline"]
      }
    };
  }

  admitMessage(request = {}) {
    return this.messageSystem.buildMessage(request);
  }

  admitEvent(request = {}) {
    return this.eventService.publish(request);
  }

  admitAction(request = {}) {
    return this.actionPipeline.processAction(request);
  }

  commitStatePatch(request = {}) {
    return this.transactionManager.commitStateTransaction(request);
  }

  triggerQualityGate(request = {}) {
    const result = request.gate_result ?? { status: "passed", gate_type: request.gate_type ?? "runtime_gate" };
    return {
      ok: result.status === "passed",
      runtime_decision: result.status,
      controller_instruction: runtimeInstruction(result.status === "passed" ? "continue" : "repair_or_degrade", `quality_gate_${result.status}`),
      quality_gate_request: request.quality_gate_request,
      gate_result: result,
      trace_record: this.recordTrace(request, "quality_gate.result", result.status, result.status === "passed" ? [] : [result.reason ?? "gate_failed"])
    };
  }

  finalizeOutput(request = {}) {
    const output = request.output_candidate ?? request.final_output_candidate ?? {};
    const required = arrayify(request.output_contract?.required_fields ?? request.runtime_manifest?.gate_manifest?.final_output_required_fields ?? []);
    const missing = required.filter((field) => getAtPath(output, field) === undefined);
    const hasDegradedMarker = Boolean(output.degraded || output.degraded_flags?.length);
    const decision = missing.length ? "blocked" : hasDegradedMarker ? "degraded" : "accepted";
    return {
      ok: decision !== "blocked",
      runtime_decision: decision,
      controller_instruction: runtimeInstruction(decision === "blocked" ? "repair_output" : "finalize_output", decision === "blocked" ? "final_output_missing_required_fields" : "final_output_allowed", { missing }),
      trace_record: this.recordTrace(request, "final_output.guard", decision, missing),
      audit_result: {
        status: decision === "blocked" ? "failed" : "passed",
        checked: ["final_output_contract", "degraded_marker"]
      }
    };
  }

  createContextRefreshRequest(request, reason) {
    return {
      request_id: this.idFactory("context_refresh"),
      reason,
      meeting_id: request.meeting_id,
      stage_id: request.stage_id,
      agent_id: request.agent_id
    };
  }

  block(request, reason) {
    return {
      ok: false,
      runtime_decision: "blocked",
      controller_instruction: runtimeInstruction("block", reason),
      trace_record: this.recordTrace(request, "kernel.blocked", "blocked", [reason])
    };
  }

  recordTrace(request, record_type, decision, errors = [], extra = {}) {
    return this.trace.recordRuntimeFact({
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      agent_id: request.agent_id,
      record_type,
      module: "RuntimeKernel",
      phase: request.hook ?? "kernel",
      status: errors.length ? "rejected" : "accepted",
      decision,
      errors,
      payload: extra,
      trace_context: request.trace_context,
      created_at: nowIso(this.clock)
    });
  }
}

function findStage(runtime_manifest, stage_id) {
  if (!runtime_manifest) return undefined;
  return runtime_manifest.stage_manifests?.find((stage) => stage.stage_id === stage_id)
    ?? runtime_manifest.stage_manifests?.[0];
}
