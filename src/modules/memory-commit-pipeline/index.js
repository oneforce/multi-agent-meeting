import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, compactSummary, deepClone } from "../../core/object.js";

export class MemoryCommitPipeline extends RuntimeModuleBase {
  constructor(options = {}) {
    super({ moduleName: "MemoryCommitPipeline", idPrefix: "memory", ...options });
  }

  createMemoryCommitRequest({ meeting_id, stage_id, source_ref, content, memory_type = "working", policy = {}, trace_context } = {}) {
    const request = {
      memory_commit_request_id: this.idFactory("memory_commit"),
      meeting_id,
      stage_id,
      source_ref,
      memory_type,
      content: deepClone(content),
      summary: compactSummary(content),
      policy,
      status: "pending"
    };
    const trace_record = this.traceRecord({ meeting_id, stage_id, record_type: "memory.commit.requested", output_refs: { memory_commit_request_id: request.memory_commit_request_id }, trace_context });
    return this.result({ decision: "memory_commit_requested", normalized_object: request, memory_commit_request: request, trace_record });
  }

  validateMemoryCommit(request = {}) {
    const errors = [];
    if (!request.meeting_id) errors.push("meeting_id is required");
    if (!request.source_ref) errors.push("source_ref is required");
    if (request.policy?.require_quality_pass && request.quality_status !== "passed") errors.push("quality_not_passed");
    return { valid: errors.length === 0, errors };
  }

  commitMemory({ request, memory_store } = {}) {
    const validation = this.validateMemoryCommit(request);
    if (!validation.valid) return this.result({ ok: false, decision: "rejected", instruction: "degrade", reason: "memory_commit_invalid", audit_result: { status: "failed", issues: validation.errors.map((code) => ({ code })) } });
    const memory_record = {
      memory_id: this.idFactory("memory"),
      meeting_id: request.meeting_id,
      stage_id: request.stage_id,
      memory_type: request.memory_type,
      source_ref: request.source_ref,
      summary: request.summary,
      content: request.content
    };
    this.save(memory_record.memory_id, memory_record);
    memory_store?.push?.(memory_record);
    return this.result({ decision: "committed", normalized_object: memory_record, memory_commit_result: { status: "committed", memory_id: memory_record.memory_id } });
  }
}
