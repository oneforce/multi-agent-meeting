import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, deepClone } from "../../core/object.js";

const DEFAULT_MAPPING = {
  statement: "claim.made",
  claim: "claim.made",
  risk_claim: "risk.identified",
  proposal: "proposal.created",
  action_intent: "action.proposed",
  question: "question.raised",
  vote: "vote.cast"
};

export class MessageToEventConverter extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "MessageToEventConverter", idPrefix: "m2e", ...options });
    this.mapping = { ...DEFAULT_MAPPING, ...(options.mapping ?? {}) };
  }

  compileConversionRule({ message_type, event_type, payload_map, required_fields = [], priority = 50 } = {}) {
    const rule = {
      rule_id: this.idFactory("m2e_rule"),
      message_type,
      event_type: event_type ?? this.mapping[message_type],
      payload_map: payload_map ?? {},
      required_fields,
      priority
    };
    this.save(rule.rule_id, rule);
    return this.result({ normalized_object: rule, event: { event_type: "message_to_event.rule_compiled", rule_id: rule.rule_id } });
  }

  validateMessageForConversion(message = {}, rule = {}) {
    const errors = [];
    if (!message.message_id) errors.push("message_id is required");
    if (!message.message_type) errors.push("message_type is required");
    if (!this.mapping[message.message_type] && !rule.event_type) errors.push(`no event mapping for ${message.message_type}`);
    for (const field of arrayify(rule.required_fields)) {
      if (message.payload?.[field] === undefined) errors.push(`payload.${field} is required`);
    }
    return { valid: errors.length === 0, errors };
  }

  convertMessageToEvents({ message, conversion_policy = {}, trace_context } = {}) {
    const eventType = conversion_policy[message?.message_type] ?? this.mapping[message?.message_type];
    const validation = this.validateMessageForConversion(message, { event_type: eventType });
    if (!validation.valid) {
      const trace_record = this.traceRecord({
        meeting_id: message?.meeting_id,
        stage_id: message?.stage_id,
        record_type: "message_to_event.rejected",
        decision: "rejected",
        status: "rejected",
        errors: validation.errors,
        trace_context
      });
      return this.result({ ok: false, decision: "rejected", instruction: "skip_or_repair", reason: "message_to_event_invalid", trace_record, audit_result: { status: "failed", issues: validation.errors.map((code) => ({ code })) } });
    }
    const event = {
      event_id: this.idFactory("evt"),
      event_type: eventType,
      meeting_id: message.meeting_id,
      meeting_type: message.meeting_type,
      stage_id: message.stage_id,
      turn_id: message.turn_id,
      source: { type: "message", message_id: message.message_id },
      scope: { type: message.stage_id ? "stage" : "meeting", id: message.stage_id ?? message.meeting_id },
      priority: conversion_policy.priority ?? 50,
      payload: {
        message_ref: message.message_id,
        message_type: message.message_type,
        ...deepClone(message.payload ?? {})
      }
    };
    const trace_record = this.traceRecord({
      meeting_id: message.meeting_id,
      stage_id: message.stage_id,
      record_type: "message_to_event.converted",
      input_refs: { message_ref: message.message_id },
      output_refs: { event_ref: event.event_id },
      trace_context
    });
    return this.result({
      decision: "converted",
      instruction: "enqueue_event",
      reason: "message_converted_to_event",
      normalized_object: { events: [event] },
      event,
      event_bundle: { bundle_id: this.idFactory("event_bundle"), events: [event] },
      trace_record,
      audit_result: { status: "passed", checked: ["message_schema", "conversion_rule"] }
    });
  }
}
