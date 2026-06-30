import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, deepClone } from "../../core/object.js";

export class ClaimEvidenceAssumptionStore extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "ClaimEvidenceAssumptionStore", idPrefix: "cea", ...options });
  }

  registerClaim({ meeting_id, stage_id, claim, evidence_refs = [], assumption_refs = [], source_ref, trace_context } = {}) {
    const record = {
      claim_id: this.idFactory("claim"),
      meeting_id,
      stage_id,
      claim,
      evidence_refs: arrayify(evidence_refs),
      assumption_refs: arrayify(assumption_refs),
      source_ref,
      status: arrayify(evidence_refs).length ? "supported" : arrayify(assumption_refs).length ? "assumption_backed" : "unsupported"
    };
    this.save(record.claim_id, record);
    const trace_record = this.traceRecord({ meeting_id, stage_id, record_type: "claim.registered", output_refs: { claim_id: record.claim_id }, trace_context });
    return this.result({ decision: "claim_registered", normalized_object: record, claim_record: record, trace_record });
  }

  registerEvidence({ meeting_id, evidence, source_ref, quality = "unverified" } = {}) {
    const record = { evidence_id: this.idFactory("evidence"), meeting_id, evidence: deepClone(evidence), source_ref, quality, status: "registered" };
    this.save(record.evidence_id, record);
    return this.result({ decision: "evidence_registered", normalized_object: record, evidence_record: record });
  }

  registerAssumption({ meeting_id, assumption, source_ref } = {}) {
    const record = { assumption_id: this.idFactory("assumption"), meeting_id, assumption, source_ref, status: "open" };
    this.save(record.assumption_id, record);
    return this.result({ decision: "assumption_registered", normalized_object: record, assumption_record: record });
  }

  validateClaimSupport({ claim_id, require_evidence = false } = {}) {
    const claim = this.get(claim_id);
    if (!claim) return { status: "failed", issues: [{ code: "claim_not_found" }] };
    const issues = [];
    if (require_evidence && !claim.evidence_refs.length) issues.push({ code: "claim_missing_evidence" });
    if (!claim.evidence_refs.length && !claim.assumption_refs.length) issues.push({ code: "claim_missing_evidence_or_assumption" });
    return { status: issues.length ? "failed" : "passed", claim_id, issues };
  }
}
