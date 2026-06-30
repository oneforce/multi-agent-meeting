import { createIdFactory } from "../../core/id.js";
import { arrayify, deepClone, nowIso } from "../../core/object.js";
import { evaluatePermissions } from "../../core/permissions.js";
import { requireFields } from "../../core/schema.js";
import { InMemoryEventStore } from "../../core/stores.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";

const DEFAULT_EVENT_TYPES = [
  "stage.started",
  "stage.completed",
  "agent.output.generated",
  "message.created",
  "message.routed",
  "claim.made",
  "risk.identified",
  "proposal.created",
  "action.proposed",
  "quality.gate.failed",
  "state.patch.conflict_detected",
  "transaction.committed",
  "runtime.interrupt",
  "runtime.signal",
  "trace.recorded"
];

const DEFAULT_MESSAGE_TO_EVENT = {
  claim: "claim.made",
  risk_claim: "risk.identified",
  proposal: "proposal.created",
  action_intent: "action.proposed",
  critique: "claim.made",
  statement: "claim.made"
};

export class EventService {
  constructor({
    store = new InMemoryEventStore(),
    trace = new TraceReplayAudit(),
    idFactory = createIdFactory("event"),
    clock,
    eventTypes = DEFAULT_EVENT_TYPES,
    subscriptions = [],
    handlers = {}
  } = {}) {
    this.store = store;
    this.trace = trace;
    this.idFactory = idFactory;
    this.clock = clock;
    this.eventTypes = new Set(eventTypes);
    this.subscriptions = subscriptions;
    this.handlers = handlers;
    this.queue = [];
  }

  validateEvent(raw_event, contract = {}, permission_snapshot = {}) {
    const errors = [];
    const required = requireFields(raw_event ?? {}, ["event_type", "source", "scope", "payload"], "event");
    errors.push(...required.errors);
    const allowedTypes = contract.allowed_event_types ?? [...this.eventTypes];
    if (raw_event?.event_type && allowedTypes.length && !allowedTypes.includes(raw_event.event_type)) {
      errors.push(`event_type not registered: ${raw_event.event_type}`);
    }

    const actorId = raw_event?.source?.agent_id ?? raw_event?.source?.service_id ?? raw_event?.source?.runtime_id ?? "runtime";
    const permission = evaluatePermissions(permission_snapshot, actorId, raw_event?.required_capabilities ?? ["event.publish"]);
    if (!permission.allowed) errors.push(`permission denied: ${permission.denied_capabilities.join(",")}`);

    return {
      valid: errors.length === 0,
      errors,
      permission_result: permission
    };
  }

  normalizeEvent(raw_event_input = {}, trace_context = {}) {
    const message = raw_event_input.message ?? raw_event_input.latest_message;
    const gate = raw_event_input.gate_result ?? raw_event_input.quality_gate_result;
    const event_type = raw_event_input.event_type
      ?? raw_event_input.raw_signal
      ?? (message ? (raw_event_input.conversion_policy?.[message.message_type] ?? DEFAULT_MESSAGE_TO_EVENT[message.message_type] ?? "message.created") : undefined)
      ?? (gate?.status === "failed" ? "quality.gate.failed" : undefined)
      ?? "runtime.signal";

    return {
      event_id: raw_event_input.event_id ?? this.idFactory("evt"),
      event_type,
      meeting_id: raw_event_input.meeting_id ?? message?.meeting_id,
      meeting_type: raw_event_input.meeting_type,
      stage_id: raw_event_input.stage_id ?? message?.stage_id,
      turn_id: raw_event_input.turn_id ?? message?.turn_id,
      source: raw_event_input.source ?? {
        type: message ? "message_system" : "runtime",
        module: raw_event_input.source_module ?? "EventService"
      },
      scope: raw_event_input.scope ?? {
        type: raw_event_input.stage_id || message?.stage_id ? "stage" : "meeting",
        id: raw_event_input.stage_id ?? message?.stage_id ?? raw_event_input.meeting_id
      },
      priority: raw_event_input.priority ?? defaultPriority(event_type),
      payload: raw_event_input.payload ?? buildPayloadFromInput(raw_event_input, message, gate),
      correlation: {
        correlation_id: trace_context.correlation_id ?? raw_event_input.correlation_id ?? message?.trace?.correlation_id,
        message_ref: message?.message_id,
        action_ref: raw_event_input.action_proposal?.action_id,
        patch_ref: raw_event_input.state_patch_proposal?.patch_id
      },
      trace_context,
      created_at: nowIso(this.clock)
    };
  }

  enqueueEvent(normalized_event, priority_policy = {}) {
    const dedupeKey = priority_policy.dedupe_key
      ? normalized_event.payload?.[priority_policy.dedupe_key]
      : normalized_event.event_id;
    if (priority_policy.dedupe && this.queue.some((item) => item.dedupe_key === dedupeKey)) {
      return { queued: false, reason: "deduplicated", queue_ref: undefined };
    }
    const queueItem = {
      queue_ref: this.idFactory("queue"),
      dedupe_key: dedupeKey,
      event: deepClone(normalized_event),
      priority: normalized_event.priority ?? 50,
      enqueued_at: nowIso(this.clock)
    };
    this.queue.push(queueItem);
    this.queue.sort((a, b) => b.priority - a.priority || String(a.enqueued_at).localeCompare(String(b.enqueued_at)));
    this.store.append(normalized_event);
    return {
      queued: true,
      queue_ref: queueItem.queue_ref,
      queue_size: this.queue.length
    };
  }

  dispatchEvent(event, subscriptions = this.subscriptions) {
    const matched = subscriptions.filter((subscription) => matchSubscription(event, subscription));
    const handler_results = [];
    const action_proposals = [];
    const context_refresh_requests = [];
    const quality_gate_requests = [];
    const memory_commit_requests = [];

    for (const subscription of matched) {
      const handler = this.handlers[subscription.handler] ?? subscription.handler_fn;
      if (typeof handler === "function") {
        const result = handler(event);
        handler_results.push(result);
        if (result?.action_proposal) action_proposals.push(result.action_proposal);
        if (result?.context_refresh_request) context_refresh_requests.push(result.context_refresh_request);
        if (result?.quality_gate_request) quality_gate_requests.push(result.quality_gate_request);
        if (result?.memory_commit_request) memory_commit_requests.push(result.memory_commit_request);
      }
    }

    const compiledAction = this.compileEventToAction(event, {});
    if (compiledAction) action_proposals.push(compiledAction);

    return {
      event_id: event.event_id,
      matched_subscriptions: matched.map((subscription) => subscription.subscription_id ?? subscription.event_type),
      handler_results,
      action_proposals,
      context_refresh_requests,
      quality_gate_requests,
      memory_commit_requests
    };
  }

  compileEventToAction(event, action_policy = {}) {
    const mapping = action_policy.event_to_action ?? {};
    const configured = mapping[event.event_type];
    if (configured === false) return undefined;

    if (event.event_type === "action.proposed" && event.payload?.action_proposal) {
      return {
        ...deepClone(event.payload.action_proposal),
        event_ref: event.event_id
      };
    }

    if (event.event_type === "action.proposed") {
      return {
        action_id: this.idFactory("action"),
        action_type: event.payload?.action_type ?? "update_state",
        source: event.payload?.source ?? { type: "event", event_id: event.event_id },
        target: event.payload?.target ?? {
          state_plane: event.payload?.state_plane,
          path: event.payload?.path
        },
        payload: event.payload?.payload ?? {
          path: event.payload?.path,
          value: event.payload?.value,
          operations: event.payload?.operations
        },
        event_ref: event.event_id,
        evidence_refs: event.payload?.evidence_refs ?? []
      };
    }

    if (configured) {
      return {
        action_id: this.idFactory("action"),
        action_type: configured.action_type,
        source: configured.source ?? { type: "event", event_id: event.event_id },
        target: configured.target ?? event.payload?.target,
        payload: configured.payload ?? event.payload,
        event_ref: event.event_id
      };
    }

    if (event.payload?.target_state_patch) {
      return {
        action_id: this.idFactory("action"),
        action_type: "update_state",
        source: { type: "event", event_id: event.event_id },
        target: event.payload.target_state_patch.target,
        payload: event.payload.target_state_patch.payload,
        event_ref: event.event_id
      };
    }

    return undefined;
  }

  publish(input = {}) {
    const event = input.event?.event_id ? input.event : this.normalizeEvent(input, input.trace_context ?? {});
    const validation = this.validateEvent(event, input.event_contract ?? {}, input.permission_snapshot ?? { allowed: ["event.publish", "trace.write"] });
    if (!validation.valid) {
      return this.moveToDeadLetter(event, validation.errors.join("; "), { validation });
    }
    const queue_ref = this.enqueueEvent(event, input.priority_policy ?? {});
    const dispatch_result = input.dispatch === false ? undefined : this.dispatchEvent(event, input.subscriptions ?? this.subscriptions);
    const action_proposal = dispatch_result?.action_proposals?.[0];
    const trace_record = this.recordEventTrace(event, dispatch_result ?? { queued: true }, validation.permission_result, input.trace_context);
    return {
      ok: true,
      runtime_decision: action_proposal ? "emit_action_proposal" : "accepted",
      controller_instruction: runtimeInstruction(action_proposal ? "run_action_pipeline" : "continue", action_proposal ? "event_emitted_action_proposal" : "event_accepted"),
      normalized_object: event,
      event,
      queue_ref,
      dispatch_result,
      action_proposal,
      action_proposals: dispatch_result?.action_proposals ?? [],
      context_refresh_request: dispatch_result?.context_refresh_requests?.[0],
      quality_gate_request: dispatch_result?.quality_gate_requests?.[0],
      memory_commit_request: dispatch_result?.memory_commit_requests?.[0],
      trace_record,
      audit_result: {
        status: "passed",
        checked: ["event_schema", "event_source", "queue", "dispatch"]
      }
    };
  }

  drainQueue({ limit = Infinity } = {}) {
    const processed = [];
    while (this.queue.length && processed.length < limit) {
      const item = this.queue.shift();
      processed.push(this.dispatchEvent(item.event));
    }
    return processed;
  }

  messageToEvents({ message, conversion_policy = {}, trace_context = {} } = {}) {
    const eventType = conversion_policy[message?.message_type] ?? DEFAULT_MESSAGE_TO_EVENT[message?.message_type];
    if (!eventType) return [];
    return [this.normalizeEvent({ latest_message: message, event_type: eventType }, trace_context)];
  }

  recordEventTrace(event, handler_result = {}, permission_result, trace_context = {}) {
    return this.trace.recordRuntimeFact({
      meeting_id: event.meeting_id,
      meeting_type: event.meeting_type,
      stage_id: event.stage_id,
      turn_id: event.turn_id,
      record_type: "event.created",
      module: "EventService",
      phase: "event",
      input_refs: {
        message_ref: event.correlation?.message_ref,
        action_ref: event.correlation?.action_ref,
        patch_ref: event.correlation?.patch_ref
      },
      output_refs: {
        event_ref: event.event_id,
        action_ref: handler_result.action_proposals?.[0]?.action_id
      },
      payload: {
        event_type: event.event_type,
        source_type: event.source?.type
      },
      permission_result,
      decision: handler_result.action_proposals?.length ? "event_to_action" : "event_recorded",
      trace_context
    });
  }

  moveToDeadLetter(event, failure_reason, details = {}) {
    const deadLetter = {
      dead_letter_id: this.idFactory("dead"),
      event,
      failure_reason,
      details,
      created_at: nowIso(this.clock)
    };
    const dead_letter_ref = this.store.appendDeadLetter(deadLetter);
    const trace_record = this.trace.recordRuntimeFact({
      meeting_id: event?.meeting_id,
      stage_id: event?.stage_id,
      record_type: "event.dead_letter",
      module: "EventService",
      phase: "event",
      output_refs: dead_letter_ref,
      decision: "dead_letter",
      status: "rejected",
      errors: [failure_reason]
    });
    return {
      ok: false,
      runtime_decision: "dead_letter",
      controller_instruction: runtimeInstruction("degrade_or_repair", "event_dead_letter", { failure_reason }),
      normalized_object: event,
      event,
      dead_letter_ref,
      trace_record,
      audit_result: {
        status: "failed",
        issues: [{ code: "event_dead_letter", reason: failure_reason }]
      }
    };
  }

  replayEventTimeline({ event_log, state_snapshot } = {}) {
    return {
      replay_result_id: this.idFactory("event_replay"),
      status: "replayed",
      event_count: event_log?.length ?? 0,
      state_snapshot_ref: state_snapshot?.snapshot_id ?? state_snapshot?.state_version,
      events: event_log ?? []
    };
  }
}

function defaultPriority(eventType) {
  if (eventType?.includes("interrupt") || eventType?.includes("failed") || eventType?.includes("conflict")) return 100;
  if (eventType?.includes("action")) return 80;
  if (eventType?.includes("stage")) return 70;
  return 50;
}

function buildPayloadFromInput(input, message, gate) {
  if (message) {
    return {
      message_ref: message.message_id,
      message_type: message.message_type,
      payload: message.payload,
      action_proposal: message.payload?.action_proposal
    };
  }
  if (gate) return { gate_result: gate };
  return input.payload ?? {};
}

function matchSubscription(event, subscription) {
  if (!subscription) return false;
  const eventTypes = arrayify(subscription.event_type ?? subscription.event_types);
  if (eventTypes.length && !eventTypes.includes(event.event_type) && !eventTypes.includes("*")) return false;
  if (subscription.scope_type && subscription.scope_type !== event.scope?.type) return false;
  return true;
}

export { InMemoryEventStore };
