import { RuntimeModuleBase } from "../../core/module-base.js";
import { deepClone } from "../../core/object.js";

export class TimelineBranchManager extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "TimelineBranchManager", idPrefix: "timeline", ...options });
    this.branches = new Map();
  }

  createTimeline({ meeting_id, root_state = {} } = {}) {
    const timeline = { timeline_id: this.idFactory("timeline"), meeting_id, root_state: deepClone(root_state), main_branch_id: undefined };
    const branch = this.createBranch({ meeting_id, timeline_id: timeline.timeline_id, parent_branch_id: null, branch_name: "main", state: root_state }).branch_record;
    timeline.main_branch_id = branch.branch_id;
    this.save(timeline.timeline_id, timeline);
    return this.result({ decision: "timeline_created", normalized_object: timeline, timeline_record: timeline, branch_record: branch });
  }

  createBranch({ meeting_id, timeline_id, parent_branch_id, branch_name = "branch", state = {} } = {}) {
    const branch = { branch_id: this.idFactory("branch"), meeting_id, timeline_id, parent_branch_id, branch_name, state: deepClone(state), status: "active", events: [] };
    this.branches.set(branch.branch_id, branch);
    return this.result({ decision: "branch_created", normalized_object: branch, branch_record: branch });
  }

  appendTimelineEvent({ branch_id, event }) {
    const branch = this.branches.get(branch_id);
    if (!branch) return this.result({ ok: false, decision: "not_found", instruction: "block", reason: "branch_not_found" });
    branch.events.push(deepClone(event));
    this.branches.set(branch_id, branch);
    return this.result({ decision: "event_appended", normalized_object: branch });
  }

  mergeBranch({ source_branch_id, target_branch_id, strategy = "manual" } = {}) {
    const source = this.branches.get(source_branch_id);
    const target = this.branches.get(target_branch_id);
    if (!source || !target) return this.result({ ok: false, decision: "not_found", instruction: "block", reason: "branch_not_found" });
    target.events.push(...source.events.map(deepClone));
    source.status = "merged";
    source.merged_into = target_branch_id;
    this.branches.set(source_branch_id, source);
    this.branches.set(target_branch_id, target);
    return this.result({ decision: "branch_merged", normalized_object: { source, target, strategy } });
  }
}
