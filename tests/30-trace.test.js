import test from "node:test";
import assert from "node:assert/strict";
import { TraceReplayAudit } from "../src/index.js";

test("30 Trace records, queries, replays, and audits runtime facts", () => {
  const trace = new TraceReplayAudit();
  const record = trace.recordRuntimeFact({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    record_type: "message.created",
    input_refs: { normalized_output_ref: "norm_1" },
    output_refs: { message_ref: "msg_1" },
    decision: "accepted"
  });

  assert.equal(record.record_type, "message.created");
  assert.equal(trace.queryTrace({ meeting_id: "meeting_test" }).length, 1);

  const patchTrace = trace.recordRuntimeFact({
    meeting_id: "meeting_test",
    record_type: "patch.proposed",
    input_refs: { event_ref: "evt_1" },
    output_refs: { patch_ref: "patch_1" },
    decision: "patch_proposed"
  });
  assert.equal(patchTrace.status, "accepted");

  const audit = trace.auditTrace({ meeting_id: "meeting_test" });
  assert.equal(audit.status, "failed");
  assert.ok(audit.issues.some((issue) => issue.code === "patch_missing_action_lineage"));

  const plan = trace.createReplayPlan({ meeting_id: "meeting_test", stage_id: "stage_review" });
  const replay = trace.executeStrictReplay({ replay_plan: plan });
  assert.equal(replay.status, "replayed");
  assert.equal(replay.replayed_record_count, 1);
});
