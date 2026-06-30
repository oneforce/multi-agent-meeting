import { RuntimeModuleBase } from "../../core/module-base.js";

export class EventInterruptPolicy extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "EventInterruptPolicy", idPrefix: "interrupt", ...options });
  }

  classifyEvent(event = {}, policy = {}) {
    const hardInterruptTypes = policy.hard_interrupt_types ?? ["runtime.interrupt", "quality.gate.failed", "state.patch.conflict_detected"];
    const severity = event.payload?.severity ?? (hardInterruptTypes.includes(event.event_type) ? "high" : "normal");
    return {
      interrupt_required: hardInterruptTypes.includes(event.event_type) || severity === "critical",
      severity,
      event_type: event.event_type
    };
  }

  decideInterrupt({ event, runtime_state = {}, interrupt_policy = {}, trace_context } = {}) {
    const classification = this.classifyEvent(event, interrupt_policy);
    const decision = classification.interrupt_required
      ? (classification.severity === "critical" ? "terminate" : interrupt_policy.default_action ?? "pause")
      : "continue";
    const interrupt_request = classification.interrupt_required ? {
      interrupt_id: this.idFactory("interrupt"),
      event_ref: event.event_id,
      decision,
      runtime_status: runtime_state.status
    } : undefined;
    const trace_record = this.traceRecord({ meeting_id: event?.meeting_id, stage_id: event?.stage_id, record_type: "interrupt.decision", decision, output_refs: { interrupt_id: interrupt_request?.interrupt_id }, trace_context });
    return this.result({ decision, instruction: decision === "continue" ? "continue" : decision, reason: classification.interrupt_required ? "interrupt_policy_matched" : "no_interrupt", normalized_object: classification, interrupt_request, trace_record });
  }
}
