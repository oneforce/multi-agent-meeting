import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, deepClone, hashObject } from "../../core/object.js";

export class CandidateLifecycleManager extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "CandidateLifecycleManager", idPrefix: "candidate", ...options });
  }

  registerCandidate({ meeting_id, stage_id, candidate, source_refs = [], tags = [] } = {}) {
    const duplicate = this.list({ meeting_id }).find((item) => item.content_hash === hashObject(candidate ?? {}));
    const record = {
      candidate_id: this.idFactory("candidate"),
      meeting_id,
      stage_id,
      candidate: deepClone(candidate),
      content_hash: hashObject(candidate ?? {}),
      source_refs: arrayify(source_refs),
      tags: arrayify(tags),
      status: duplicate ? "duplicate" : "proposed",
      duplicate_of: duplicate?.candidate_id
    };
    this.save(record.candidate_id, record);
    return this.result({ ok: !duplicate, decision: duplicate ? "duplicate" : "candidate_registered", instruction: duplicate ? "skip_or_merge" : "continue", reason: duplicate ? "candidate_duplicate" : "candidate_registered", normalized_object: record, candidate_record: record });
  }

  transitionCandidate({ candidate_id, to_status, reason } = {}) {
    const candidate = this.get(candidate_id);
    if (!candidate) return this.result({ ok: false, decision: "not_found", instruction: "block", reason: "candidate_not_found" });
    candidate.status = to_status;
    candidate.transition_reason = reason;
    this.save(candidate_id, candidate);
    return this.result({ decision: "candidate_transitioned", normalized_object: candidate });
  }

  selectCandidate(input = {}) {
    return this.transitionCandidate({ ...input, to_status: "selected" });
  }
}
