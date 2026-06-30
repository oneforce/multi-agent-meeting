import { createIdFactory } from "../../core/id.js";
import { arrayify, compactSummary, deepClone, nowIso } from "../../core/object.js";
import { evaluatePermissions } from "../../core/permissions.js";
import { validateRequiredPayload } from "../../core/schema.js";
import { InMemoryMessageStore } from "../../core/stores.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";
import { EventService } from "../event-system/index.js";

const DEFAULT_MESSAGE_TYPES = [
  "statement",
  "claim",
  "risk_claim",
  "proposal",
  "critique",
  "question",
  "vote",
  "action_intent",
  "system_notice"
];

const DEFAULT_EVENT_HANDOFF_TYPES = ["claim", "risk_claim", "proposal", "action_intent", "critique"];

export class MessageSystem {
  constructor({
    store = new InMemoryMessageStore(),
    trace = new TraceReplayAudit(),
    eventService = new EventService({ trace }),
    idFactory = createIdFactory("message"),
    clock
  } = {}) {
    this.store = store;
    this.trace = trace;
    this.eventService = eventService;
    this.idFactory = idFactory;
    this.clock = clock;
  }

  createMessageEnvelope(request = {}) {
    const normalized = request.normalized_object ?? request.latest_agent_output ?? {};
    const messageType = request.message_type ?? normalized.message_type ?? normalized.output_type ?? "statement";
    return {
      message_id: request.message_id ?? this.idFactory("msg"),
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      stage_id: request.stage_id,
      turn_id: request.turn_id,
      source: request.source ?? {
        type: request.agent_id ? "agent" : "runtime",
        agent_id: request.agent_id,
        invocation_reason: request.invocation_reason
      },
      scope: request.scope ?? normalized.scope ?? "stage_scope",
      message_type: messageType,
      payload: deepClone(request.payload ?? normalized.payload ?? normalized.content ?? normalized),
      metadata: {
        output_ref: normalized.normalized_output_id,
        raw_output_ref: normalized.raw_output_id,
        created_by: "MessageSystem",
        ...request.metadata
      },
      lifecycle: "draft",
      trace: {
        trace_id: request.trace_context?.trace_id,
        correlation_id: request.trace_context?.correlation_id
      },
      created_at: nowIso(this.clock)
    };
  }

  validateMessageContract(message, contract = {}) {
    const errors = [];
    const allowedTypes = contract.allowed_message_types ?? DEFAULT_MESSAGE_TYPES;
    if (!message.meeting_id) errors.push("meeting_id is required");
    if (!message.stage_id) errors.push("stage_id is required");
    if (!allowedTypes.includes(message.message_type)) errors.push(`message_type not allowed: ${message.message_type}`);
    if (!message.source?.type) errors.push("message source is required");
    if (message.payload?.state_patch || message.payload?.committed_patch) {
      errors.push("message payload cannot contain committed state patch");
    }
    const requiredFields = contract.required_payload_fields?.[message.message_type] ?? contract.required_fields ?? [];
    const payloadResult = validateRequiredPayload(message.payload, requiredFields);
    errors.push(...payloadResult.errors);
    return {
      valid: errors.length === 0,
      errors,
      warnings: message.payload?.evidence_refs?.length ? [] : evidenceWarning(message.message_type)
    };
  }

  checkMessagePermission(message, permission_snapshot = {}) {
    const actorId = message.source?.agent_id ?? message.source?.service_id ?? "runtime";
    const required = ["message.create"];
    if (message.message_type === "action_intent") required.push("message.suggest_action");
    if (message.message_type === "risk_claim" || message.message_type === "claim") required.push("message.emit_claim");
    return evaluatePermissions(permission_snapshot, actorId, required);
  }

  resolveMessageRouting(message, routing_policy = {}, state_snapshot = {}) {
    const scope = message.scope ?? "stage_scope";
    let recipients = [];
    if (scope === "controller_only") {
      recipients = ["controller"];
    } else if (scope === "agent_private") {
      recipients = [message.source?.agent_id].filter(Boolean);
    } else if (scope === "system_internal") {
      recipients = ["runtime", "controller"];
    } else {
      recipients = routing_policy.stage_recipients
        ?? routing_policy.default_recipients
        ?? state_snapshot?.stage_agents?.[message.stage_id]
        ?? state_snapshot?.agents
        ?? ["controller"];
    }

    const route_plan = {
      route_plan_id: this.idFactory("route"),
      message_id: message.message_id,
      scope,
      recipients: [...new Set(arrayify(recipients))],
      delivery_mode: routing_policy.delivery_mode ?? "context_candidate",
      created_at: nowIso(this.clock)
    };
    return route_plan;
  }

  resolveMessageVisibility(message, route_plan, permission_snapshot = {}, visibility_rule = {}) {
    const visibleFields = visibility_rule.visible_fields ?? ["message_id", "message_type", "payload", "source", "created_at"];
    const privateFields = visibility_rule.private_fields ?? ["metadata", "trace"];
    return route_plan.recipients.map((recipient) => {
      const canReadPrivate = evaluatePermissions(permission_snapshot, recipient, ["message.read.private"]).allowed;
      const fields = canReadPrivate ? [...new Set([...visibleFields, ...privateFields])] : visibleFields;
      return {
        visibility_snapshot_id: this.idFactory("visibility"),
        message_id: message.message_id,
        recipient,
        visible_fields: fields,
        redacted_fields: canReadPrivate ? [] : privateFields,
        summary: compactSummary(message.payload, visibility_rule.summary_length ?? 240)
      };
    });
  }

  runMessageQualityGate(message, quality_policy = {}) {
    const issues = [];
    if (message.payload === undefined || message.payload === null || message.payload === "") issues.push("empty_payload");
    if (quality_policy.require_evidence_for?.includes(message.message_type) && !arrayify(message.payload?.evidence_refs).length) {
      issues.push("missing_evidence");
    }
    if (message.payload?.boundary_violation) issues.push("boundary_violation");
    const severity = issues.includes("boundary_violation") ? "high" : "medium";
    return {
      status: issues.length ? (quality_policy.block_on?.some((item) => issues.includes(item)) ? "blocked" : "degraded") : "passed",
      issues,
      severity
    };
  }

  persistMessageRecord(message, route_plan, visibility, trace_context = {}) {
    const record = {
      ...message,
      lifecycle: "routed",
      routing: route_plan,
      visibility,
      trace: {
        ...message.trace,
        trace_id: trace_context.trace_id ?? message.trace?.trace_id,
        correlation_id: trace_context.correlation_id ?? message.trace?.correlation_id
      }
    };
    return this.store.save(record);
  }

  emitMessageLifecycleEvent(message, lifecycle_state) {
    return {
      event_id: this.idFactory("message_event"),
      event_type: lifecycle_state === "blocked" ? "message.blocked" : lifecycle_state === "routed" ? "message.routed" : "message.created",
      message_id: message.message_id,
      lifecycle_state,
      created_at: nowIso(this.clock)
    };
  }

  createEventHandoffRequest(message, conversion_policy = {}) {
    const allowed = conversion_policy.handoff_message_types ?? DEFAULT_EVENT_HANDOFF_TYPES;
    if (!allowed.includes(message.message_type)) return undefined;
    return {
      handoff_id: this.idFactory("handoff"),
      message_ref: message.message_id,
      message_type: message.message_type,
      target_service: "EventService",
      conversion_policy: conversion_policy.message_to_event ?? {},
      created_at: nowIso(this.clock)
    };
  }

  createContextRefreshRequest(message_ref, route_plan, visibility) {
    return {
      request_id: this.idFactory("context_refresh"),
      reason: "message_routed",
      message_ref,
      recipients: route_plan.recipients,
      visibility_snapshot_refs: visibility.map((snapshot) => snapshot.visibility_snapshot_id)
    };
  }

  buildMessage(request = {}) {
    const message = request.latest_message?.message_id ? request.latest_message : this.createMessageEnvelope(request);
    const validation_result = this.validateMessageContract(message, request.message_contract ?? {});
    const permission_result = this.checkMessagePermission(message, request.permission_snapshot ?? {});
    if (!validation_result.valid || !permission_result.allowed) {
      return this.blockMessage(request, message, validation_result, permission_result);
    }

    const quality_result = this.runMessageQualityGate(message, request.quality_policy ?? {});
    if (quality_result.status === "blocked") {
      return this.blockMessage(request, message, validation_result, permission_result, quality_result);
    }

    const route_plan = this.resolveMessageRouting(message, request.routing_policy ?? {}, request.current_state ?? {});
    if (route_plan.recipients.length === 0) {
      return this.blockMessage(request, message, { valid: false, errors: ["route_plan_empty"], warnings: [] }, permission_result);
    }
    const visibility = this.resolveMessageVisibility(message, route_plan, request.permission_snapshot ?? {}, request.visibility_rule ?? {});
    const message_ref = this.persistMessageRecord(message, route_plan, visibility, request.trace_context ?? {});
    const lifecycle_events = [
      this.emitMessageLifecycleEvent(message, "created"),
      this.emitMessageLifecycleEvent(message, "routed")
    ];
    const event_handoff_request = this.createEventHandoffRequest(message, request.conversion_policy ?? {});
    const state_patch_proposal = {
      patch_id: this.idFactory("patch"),
      patch_type: "message_index_patch",
      action_ref: request.action_proposal?.action_id ?? "runtime_message_index",
      base_version: request.current_state_version ?? request.current_state?.version ?? 0,
      operations: [{
        op: "append",
        path: `/message_index/${message.stage_id}`,
        value: message.message_id
      }],
      source: { type: "runtime", module: "MessageSystem" },
      required_capabilities: ["state.transaction.commit", "state.write.message_index"]
    };
    const context_refresh_request = this.createContextRefreshRequest(message_ref.message_ref, route_plan, visibility);
    const trace_record = this.recordMessageTrace(request, {
      message,
      route_plan,
      visibility,
      permission_result,
      quality_result,
      event_handoff_request,
      decision: quality_result.status === "degraded" ? "degraded" : "accepted"
    });

    return {
      ok: true,
      runtime_decision: event_handoff_request ? "accepted_with_event_handoff" : "accepted",
      controller_instruction: runtimeInstruction(event_handoff_request ? "handoff_to_event_service" : "continue", event_handoff_request ? "message_ready_for_event_handoff" : "message_routed"),
      normalized_object: message,
      message,
      message_ref,
      route_plan,
      visibility,
      event: lifecycle_events,
      event_handoff_request,
      state_patch_proposal,
      context_refresh_request,
      trace_record,
      audit_result: {
        status: "passed",
        checked: ["message_contract", "routing", "visibility", "event_handoff"]
      },
      user_visible_summary: quality_result.status === "degraded" ? "Message accepted with degraded quality." : undefined
    };
  }

  handoffToEventService(result, request = {}) {
    if (!result?.event_handoff_request) return undefined;
    return this.eventService.publish({
      meeting_id: result.message.meeting_id,
      meeting_type: result.message.meeting_type,
      stage_id: result.message.stage_id,
      turn_id: result.message.turn_id,
      latest_message: result.message,
      conversion_policy: result.event_handoff_request.conversion_policy,
      permission_snapshot: request.permission_snapshot ?? { allowed: ["event.publish", "trace.write"] },
      trace_context: request.trace_context
    });
  }

  blockMessage(request, message, validation_result, permission_result, quality_result) {
    const lifecycle_event = this.emitMessageLifecycleEvent(message, "blocked");
    const trace_record = this.recordMessageTrace(request, {
      message,
      permission_result,
      quality_result,
      decision: "blocked",
      errors: [...(validation_result.errors ?? []), ...(permission_result.allowed ? [] : permission_result.denied_capabilities)]
    });
    return {
      ok: false,
      runtime_decision: "blocked",
      controller_instruction: runtimeInstruction("repair_or_skip", "message_blocked"),
      normalized_object: message,
      message,
      event: [lifecycle_event],
      trace_record,
      audit_result: {
        status: "failed",
        issues: [...(validation_result.errors ?? []), ...(permission_result.allowed ? [] : permission_result.denied_capabilities)].map((code) => ({ code }))
      },
      user_visible_summary: "Message blocked by contract, permission, or quality gate."
    };
  }

  recordMessageTrace(request, { message, route_plan, visibility, permission_result, quality_result, event_handoff_request, decision, errors = [] }) {
    return this.trace.recordRuntimeFact({
      meeting_id: message.meeting_id,
      meeting_type: message.meeting_type,
      stage_id: message.stage_id,
      turn_id: message.turn_id,
      agent_id: message.source?.agent_id,
      record_type: "message.created",
      module: "MessageSystem",
      phase: "message",
      input_refs: {
        normalized_output_ref: request.normalized_object?.normalized_output_id,
        raw_output_ref: request.normalized_object?.raw_output_id
      },
      output_refs: {
        message_ref: message.message_id,
        route_plan_ref: route_plan?.route_plan_id,
        visibility_refs: visibility?.map((snapshot) => snapshot.visibility_snapshot_id),
        event_handoff_ref: event_handoff_request?.handoff_id
      },
      permission_result,
      quality_gate_result: quality_result,
      status: errors.length ? "rejected" : "accepted",
      decision,
      errors,
      trace_context: request.trace_context
    });
  }

  getMessage(message_id) {
    return this.store.get(message_id);
  }

  queryMessages(filter = {}) {
    return this.store.query(filter);
  }

  auditMessageLifecycle(message_id) {
    const message = this.getMessage(message_id);
    if (!message) return { status: "failed", issues: [{ code: "message_not_found" }] };
    const issues = [];
    if (!message.routing) issues.push({ code: "missing_route_plan" });
    if (!message.visibility) issues.push({ code: "missing_visibility_snapshot" });
    return {
      status: issues.length ? "failed" : "passed",
      message_id,
      issues
    };
  }
}

function evidenceWarning(messageType) {
  return ["claim", "risk_claim", "proposal"].includes(messageType) ? ["message has no evidence_refs"] : [];
}

export { InMemoryMessageStore };
