import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify } from "../../core/object.js";
import { evaluatePermissions } from "../../core/permissions.js";

export class AgentInvocationScheduler extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "AgentInvocationScheduler", idPrefix: "scheduler", ...options });
  }

  selectAgents({ stage_manifest = {}, candidate_agents = [], permission_snapshot = {}, invocation_reason = "stage_execution" } = {}) {
    const declared = stage_manifest.invocation_manifest?.agents ?? candidate_agents;
    const selected = arrayify(declared).filter((agent) => {
      const agentId = typeof agent === "string" ? agent : agent.agent_id;
      return evaluatePermissions(permission_snapshot, agentId, ["agent.invoke"]).allowed || Object.keys(permission_snapshot).length === 0;
    }).map((agent, index) => typeof agent === "string" ? { agent_id: agent, order: index } : { ...agent, order: index });
    return this.result({ decision: selected.length ? "agents_selected" : "no_agent_selected", instruction: selected.length ? "schedule_invocations" : "degrade_or_block", reason: selected.length ? "agents_available" : "no_agent_available", normalized_object: { selected_agents: selected, invocation_reason } });
  }

  buildInvocationPlan({ meeting_id, stage_id, turn_id, selected_agents = [], strategy = "sequential", context_view_refs = {} } = {}) {
    const plan = {
      invocation_plan_id: this.idFactory("invocation_plan"),
      meeting_id,
      stage_id,
      turn_id,
      strategy,
      dispatches: selected_agents.map((agent, index) => ({
        dispatch_id: this.idFactory("dispatch"),
        agent_id: agent.agent_id,
        order: agent.order ?? index,
        turn_id,
        context_view_ref: context_view_refs[agent.agent_id],
        invocation_reason: agent.invocation_reason ?? "stage_execution"
      }))
    };
    this.save(plan.invocation_plan_id, plan);
    return this.result({ decision: "invocation_plan_built", normalized_object: plan, invocation_plan: plan });
  }

  scheduleStageInvocations(input = {}) {
    const selection = this.selectAgents(input);
    const plan = this.buildInvocationPlan({ ...input, selected_agents: selection.normalized_object.selected_agents, strategy: input.stage_manifest?.invocation_manifest?.strategy ?? input.strategy });
    const trace_record = this.traceRecord({ meeting_id: input.meeting_id, stage_id: input.stage_id, turn_id: input.turn_id, record_type: "agent_invocation.plan_scheduled", output_refs: { invocation_plan_id: plan.invocation_plan.invocation_plan_id }, trace_context: input.trace_context });
    return { ...plan, trace_record };
  }
}
