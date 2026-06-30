import { RuntimeModuleBase } from "../../core/module-base.js";
import { deepClone, hashObject } from "../../core/object.js";

export class ArtifactObjectRegistry extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "ArtifactObjectRegistry", idPrefix: "artifact", ...options });
    this.objects = new Map();
  }

  registerArtifactCandidate({ meeting_id, stage_id, artifact_type = "object", content, metadata = {}, trace_context } = {}) {
    const artifact = {
      artifact_id: this.idFactory("artifact"),
      meeting_id,
      stage_id,
      artifact_type,
      content_hash: hashObject(content ?? {}),
      content: deepClone(content),
      metadata,
      status: "candidate"
    };
    this.save(artifact.artifact_id, artifact);
    const trace_record = this.traceRecord({ meeting_id, stage_id, record_type: "artifact.candidate_registered", output_refs: { artifact_id: artifact.artifact_id }, trace_context });
    return this.result({ decision: "registered", normalized_object: artifact, artifact_ref: artifact.artifact_id, trace_record });
  }

  registerObject({ meeting_id, object_type, object, artifact_ref } = {}) {
    const record = {
      object_id: this.idFactory("object"),
      meeting_id,
      object_type,
      artifact_ref,
      object: deepClone(object),
      status: "registered"
    };
    this.objects.set(record.object_id, record);
    return this.result({ decision: "object_registered", normalized_object: record, object_ref: record.object_id });
  }

  resolveObjectRef(ref) {
    return this.objects.get(ref) ?? this.records.get(ref);
  }

  promoteArtifact({ artifact_id, reason = "accepted" } = {}) {
    const artifact = this.get(artifact_id);
    if (!artifact) return this.result({ ok: false, decision: "not_found", instruction: "block", reason: "artifact_not_found" });
    artifact.status = "promoted";
    artifact.promote_reason = reason;
    this.save(artifact_id, artifact);
    return this.result({ decision: "promoted", normalized_object: artifact, artifact_ref: artifact_id });
  }
}
