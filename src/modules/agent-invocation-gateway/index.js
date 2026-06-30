import { RuntimeModuleBase } from "../../core/module-base.js";
import { evaluatePermissions } from "../../core/permissions.js";

export class AgentInvocationGateway extends RuntimeModuleBase {
  constructor({ agentAdapter, ...options } = {}) {
    super({ moduleName: "AgentInvocationGateway", idPrefix: "gateway", ...options });
    this.agentAdapter = agentAdapter ?? defaultAgentAdapter;
  }

  buildInvocationRequest({ dispatch, context_view, agent_profile = {}, trace_context } = {}) {
    const request = {
      invocation_id: this.idFactory("invocation"),
      dispatch_id: dispatch?.dispatch_id,
      meeting_id: dispatch?.meeting_id,
      stage_id: dispatch?.stage_id,
      turn_id: dispatch?.turn_id,
      turn_index: dispatch?.turn_index,
      agent_id: dispatch?.agent_id,
      invocation_reason: dispatch?.invocation_reason,
      context_view_ref: context_view?.context_view_id ?? dispatch?.context_view_ref,
      agent_profile,
      trace_context
    };
    return this.result({ decision: "invocation_request_built", normalized_object: request, invocation_request: request });
  }

  invokeAgent({ invocation_request, permission_snapshot = {}, context_view, input } = {}) {
    const permission = evaluatePermissions(permission_snapshot, invocation_request.agent_id, ["agent.invoke"]);
    if (!permission.allowed) return this.result({ ok: false, decision: "blocked", instruction: "block_invocation", reason: "agent_invoke_permission_denied", permission_result: permission });
    const raw_output = this.agentAdapter({ invocation_request, context_view, input });
    if (raw_output?.then) {
      throw new Error("agentAdapter returned a Promise; use invokeAgentAsync for async LLM adapters");
    }
    return this.completeInvocation({ invocation_request, raw_output });
  }

  async invokeAgentAsync({ invocation_request, permission_snapshot = {}, context_view, input } = {}) {
    const permission = evaluatePermissions(permission_snapshot, invocation_request.agent_id, ["agent.invoke"]);
    if (!permission.allowed) return this.result({ ok: false, decision: "blocked", instruction: "block_invocation", reason: "agent_invoke_permission_denied", permission_result: permission });
    const raw_output = await this.agentAdapter({ invocation_request, context_view, input });
    return this.completeInvocation({ invocation_request, raw_output });
  }

  completeInvocation({ invocation_request, raw_output } = {}) {
    const output_ref = this.idFactory("agent_output");
    const trace_record = this.traceRecord({ meeting_id: invocation_request.meeting_id, stage_id: invocation_request.stage_id, turn_id: invocation_request.turn_id, agent_id: invocation_request.agent_id, record_type: "agent.invoked", input_refs: { invocation_id: invocation_request.invocation_id, context_view_ref: invocation_request.context_view_ref }, output_refs: { output_ref }, trace_context: invocation_request.trace_context });
    return this.result({ decision: "invoked", instruction: "process_agent_output", reason: "agent_invoked", normalized_object: { output_ref, raw_output }, latest_agent_output: raw_output, trace_record });
  }
}

function defaultAgentAdapter({ invocation_request }) {
  return {
    output_type: "claim",
    claim: `${invocation_request.agent_id} responded to ${invocation_request.invocation_reason}.`,
    evidence_refs: [`context:${invocation_request.context_view_ref}`]
  };
}
