import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, deepClone } from "../../core/object.js";

export class IssueConflictDecisionRegistry extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "IssueConflictDecisionRegistry", idPrefix: "icd", ...options });
  }

  registerIssue({ meeting_id, stage_id, issue_type = "issue", title, description, evidence_refs = [] } = {}) {
    const issue = { issue_id: this.idFactory("issue"), meeting_id, stage_id, issue_type, title, description, evidence_refs: arrayify(evidence_refs), status: "open" };
    this.save(issue.issue_id, issue);
    return this.result({ decision: "issue_registered", normalized_object: issue, issue_record: issue });
  }

  registerConflict({ meeting_id, stage_id, object_refs = [], conflict_type = "state_conflict", severity = "medium" } = {}) {
    const conflict = { conflict_id: this.idFactory("conflict"), meeting_id, stage_id, object_refs: arrayify(object_refs), conflict_type, severity, status: "open" };
    this.save(conflict.conflict_id, conflict);
    return this.result({ decision: "conflict_registered", normalized_object: conflict, conflict_record: conflict });
  }

  registerDecision({ meeting_id, stage_id, decision, rationale, selected_option_ref, supersedes } = {}) {
    const record = { decision_id: this.idFactory("decision"), meeting_id, stage_id, decision: deepClone(decision), rationale, selected_option_ref, supersedes, status: "active" };
    if (supersedes) {
      const prev = this.get(supersedes);
      if (prev) this.save(supersedes, { ...prev, status: "superseded" });
    }
    this.save(record.decision_id, record);
    return this.result({ decision: "decision_registered", normalized_object: record, decision_record: record });
  }

  resolveIssue({ issue_id, resolution }) {
    const issue = this.get(issue_id);
    if (!issue) return this.result({ ok: false, decision: "not_found", instruction: "block", reason: "issue_not_found" });
    issue.status = "resolved";
    issue.resolution = resolution;
    this.save(issue_id, issue);
    return this.result({ decision: "issue_resolved", normalized_object: issue });
  }
}
