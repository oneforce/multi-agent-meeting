import { RuntimeModuleBase } from "../../core/module-base.js";
import { compactSummary, deepClone } from "../../core/object.js";

export class ContextBudgetManager extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "ContextBudgetManager", idPrefix: "budget", ...options });
  }

  estimateBudgetUsage(items = []) {
    return items.map((item) => ({ item, cost: JSON.stringify(item ?? "").length }));
  }

  allocateBudget({ max_tokens = 4000, reserve_tokens = 500, categories = {} } = {}) {
    const available = Math.max(0, max_tokens - reserve_tokens);
    const weights = Object.values(categories).reduce((sum, value) => sum + Number(value), 0) || 1;
    const allocation = Object.fromEntries(Object.entries(categories).map(([key, weight]) => [key, Math.floor(available * Number(weight) / weights)]));
    const budget = { budget_id: this.idFactory("budget"), max_tokens, reserve_tokens, available_tokens: available, allocation };
    return this.result({ decision: "allocated", normalized_object: budget, context_budget: budget });
  }

  trimContext({ items = [], max_items = 20, max_chars, priority = (item) => item.priority ?? 0 } = {}) {
    const sorted = items.slice().sort((a, b) => priority(b) - priority(a));
    let selected = sorted.slice(0, max_items).map(deepClone);
    if (max_chars) {
      let used = 0;
      selected = selected.map((item) => {
        const text = JSON.stringify(item);
        if (used + text.length <= max_chars) {
          used += text.length;
          return item;
        }
        const summary = compactSummary(item, Math.max(20, max_chars - used));
        used = max_chars;
        return { summary, compressed: true };
      });
    }
    return this.result({ decision: "trimmed", normalized_object: { selected_items: selected, dropped_count: Math.max(0, items.length - selected.length) }, context_budget_result: { selected_items: selected } });
  }
}
