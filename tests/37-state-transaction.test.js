import test from "node:test";
import assert from "node:assert/strict";
import { StateTransactionManager, InMemoryStateStore, TraceReplayAudit } from "../src/index.js";
import { testPermissionSnapshot, testStateSchema, testTraceContext } from "./config/test-runtime-config.js";
import { initialState } from "./fixtures/meeting-template.js";
import { riskPatch } from "./fixtures/patches.js";

test("37 State Transaction commits valid patches and rolls back conflicts", () => {
  const trace = new TraceReplayAudit();
  const stateStore = new InMemoryStateStore({
    meeting_test: { version: 0, state: initialState }
  });
  const manager = new StateTransactionManager({ trace, stateStore });

  const commit = manager.commitStateTransaction({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    current_state: initialState,
    current_state_version: 0,
    state_patch_proposal: riskPatch,
    permission_snapshot: testPermissionSnapshot,
    state_schema: testStateSchema,
    trace_context: testTraceContext
  });

  assert.equal(commit.ok, true);
  assert.equal(commit.runtime_decision, "committed");
  assert.equal(commit.current_state_version, 1);
  assert.equal(stateStore.get("meeting_test").state.risk.items[0].risk_id, "risk_001");
  assert.ok(commit.context_refresh_request);
  assert.ok(commit.memory_commit_request);

  const conflict = manager.commitStateTransaction({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    current_state: stateStore.get("meeting_test").state,
    current_state_version: 0,
    state_patch_proposal: { ...riskPatch, patch_id: "patch_risk_002", base_version: 0 },
    permission_snapshot: testPermissionSnapshot,
    state_schema: testStateSchema,
    trace_context: testTraceContext
  });

  assert.equal(conflict.ok, false);
  assert.equal(conflict.runtime_decision, "conflicted");
  assert.equal(conflict.rollback_record.reason, "state_version_conflict");
});
