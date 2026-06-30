import { RuntimeModuleBase } from "../../core/module-base.js";

export class ResourceGovernor extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "ResourceGovernor", idPrefix: "resource", ...options });
    this.usage = new Map();
  }

  allocateResourceBudget({ meeting_id, limits = {} } = {}) {
    const budget = { resource_budget_id: this.idFactory("resource_budget"), meeting_id, limits: { tokens: 10000, invocations: 20, milliseconds: 60000, ...limits }, used: { tokens: 0, invocations: 0, milliseconds: 0 } };
    this.usage.set(meeting_id, budget);
    return this.result({ decision: "budget_allocated", normalized_object: budget, resource_budget: budget });
  }

  chargeUsage({ meeting_id, usage = {} } = {}) {
    const budget = this.usage.get(meeting_id);
    if (!budget) return this.result({ ok: false, decision: "budget_missing", instruction: "block", reason: "resource_budget_missing" });
    for (const [key, value] of Object.entries(usage)) budget.used[key] = (budget.used[key] ?? 0) + Number(value);
    const exceeded = Object.keys(budget.limits).filter((key) => (budget.used[key] ?? 0) > budget.limits[key]);
    this.usage.set(meeting_id, budget);
    return this.result({ ok: exceeded.length === 0, decision: exceeded.length ? "resource_exceeded" : "usage_charged", instruction: exceeded.length ? "degrade_or_pause" : "continue", reason: exceeded.length ? "resource_limit_exceeded" : "usage_within_budget", normalized_object: budget, resource_result: { exceeded } });
  }

  shouldThrottle({ meeting_id } = {}) {
    const budget = this.usage.get(meeting_id);
    if (!budget) return false;
    return Object.keys(budget.limits).some((key) => (budget.used[key] ?? 0) >= budget.limits[key]);
  }
}
