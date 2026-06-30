import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify } from "../../core/object.js";

export class KnowledgeBoundaryManager extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "KnowledgeBoundaryManager", idPrefix: "boundary", ...options });
  }

  compileBoundary({ agent_id, timeline_anchor, allowed_knowledge_refs = [], forbidden_terms = [], private_scopes = [] } = {}) {
    const boundary = { boundary_id: this.idFactory("boundary"), agent_id, timeline_anchor, allowed_knowledge_refs: arrayify(allowed_knowledge_refs), forbidden_terms: arrayify(forbidden_terms), private_scopes: arrayify(private_scopes) };
    this.save(boundary.boundary_id, boundary);
    return this.result({ decision: "boundary_compiled", normalized_object: boundary, boundary_contract: boundary });
  }

  checkBoundary({ content, boundary_contract = {}, context_view = {} } = {}) {
    const text = typeof content === "string" ? content : JSON.stringify(content ?? {});
    const forbidden = arrayify(boundary_contract.forbidden_terms ?? context_view.forbidden_terms).filter((term) => text.includes(term));
    const violation = { violated: forbidden.length > 0, forbidden_terms: forbidden, boundary_id: boundary_contract.boundary_id };
    return this.result({ ok: !violation.violated, decision: violation.violated ? "violated" : "passed", instruction: violation.violated ? "repair_or_block" : "continue", reason: violation.violated ? "knowledge_boundary_violation" : "knowledge_boundary_passed", normalized_object: violation, boundary_violation: violation });
  }
}
