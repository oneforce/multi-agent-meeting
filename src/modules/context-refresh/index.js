import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, compactSummary, deepClone } from "../../core/object.js";
import { evaluatePermissions } from "../../core/permissions.js";

export class ContextRefreshManager extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "ContextRefreshManager", idPrefix: "context", ...options });
  }

  createRefreshRequest(input = {}) {
    const request = {
      request_id: this.idFactory("context_refresh"),
      reason: input.reason ?? "agent_invocation",
      meeting_id: input.meeting_id,
      stage_id: input.stage_id,
      turn_id: input.turn_id,
      agent_id: input.agent_id,
      visibility_rule: input.visibility_rule ?? {},
      budget_rule: input.budget_rule ?? { max_items: 20 },
      object_refs: arrayify(input.object_refs)
    };
    this.save(request.request_id, request);
    return this.result({ decision: "refresh_requested", normalized_object: request, context_refresh_request: request });
  }

  buildContextView({ meeting_id, stage_id, turn_id, agent_id, state_snapshot = {}, messages = [], memory = [], artifacts = [], visibility_rule = {}, permission_snapshot = {}, budget_rule = {}, trace_context } = {}) {
    const maxItems = budget_rule.max_items ?? 20;
    const forbiddenTerms = arrayify(visibility_rule.forbidden_terms);
    const visibleMessages = messages.filter((message) => {
      const recipientAllowed = !message.visibility || message.visibility.some?.((snapshot) => snapshot.recipient === agent_id || snapshot.recipient === "controller");
      const hasPermission = evaluatePermissions(permission_snapshot, agent_id, ["context.read"]).allowed || Object.keys(permission_snapshot).length === 0;
      return recipientAllowed && hasPermission;
    }).slice(0, maxItems);
    const selectedMemory = memory.slice(0, Math.max(0, maxItems - visibleMessages.length));
    const context_view = {
      context_view_id: this.idFactory("context_view"),
      meeting_id,
      stage_id,
      turn_id,
      agent_id,
      state_summary: compactSummary(state_snapshot),
      message_refs: visibleMessages.map((message) => message.message_id),
      memory_refs: selectedMemory.map((item) => item.memory_id ?? item.id),
      memory_summaries: selectedMemory.map((item) => ({
        memory_id: item.memory_id ?? item.id,
        stage_id: item.stage_id,
        memory_type: item.memory_type,
        source_ref: item.source_ref,
        summary: item.summary
      })),
      artifact_refs: artifacts.slice(0, maxItems).map((item) => item.artifact_id ?? item.id),
      forbidden_terms: forbiddenTerms,
      budget: { max_items: maxItems, used_items: visibleMessages.length },
      visibility_applied: true
    };
    this.save(context_view.context_view_id, context_view);
    const trace_record = this.traceRecord({ meeting_id, stage_id, turn_id, agent_id, record_type: "context.view_built", output_refs: { context_view_id: context_view.context_view_id }, payload: { budget: context_view.budget }, trace_context });
    return this.result({ decision: "context_view_built", normalized_object: context_view, current_context_view: deepClone(context_view), trace_record });
  }

  auditContextView(context_view = {}) {
    const issues = [];
    if (!context_view.context_view_id) issues.push({ code: "missing_context_view_id" });
    if (!context_view.visibility_applied) issues.push({ code: "visibility_not_applied" });
    if (context_view.budget?.used_items > context_view.budget?.max_items) issues.push({ code: "context_budget_exceeded" });
    return { status: issues.length ? "failed" : "passed", issues };
  }
}
