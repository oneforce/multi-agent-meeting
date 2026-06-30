import test from "node:test";
import assert from "node:assert/strict";
import { ActionStatePatchPipeline, StateTransactionManager, InMemoryStateStore, TraceReplayAudit } from "../src/index.js";
import { testPermissionSnapshot, testStateSchema, testTraceContext } from "./config/test-runtime-config.js";
import { initialState } from "./fixtures/meeting-template.js";

test("22 Action and State Patch Pipeline validates action, compiles patch, and commits", () => {
  const trace = new TraceReplayAudit();
  const stateStore = new InMemoryStateStore({
    meeting_test: { version: 0, state: initialState }
  });
  const transactionManager = new StateTransactionManager({ trace, stateStore });
  const pipeline = new ActionStatePatchPipeline({ trace, transactionManager });

  const result = pipeline.processAction({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    current_state: initialState,
    current_state_version: 0,
    action_proposal: {
      action_id: "action_001",
      action_type: "append_state",
      source: { type: "agent", agent_id: "agent_reviewer" },
      target: { state_plane: "risk", path: "/risk/items" },
      payload: {
        path: "/risk/items",
        value: { risk_id: "risk_pipeline" }
      }
    },
    permission_snapshot: testPermissionSnapshot,
    state_schema: testStateSchema,
    trace_context: testTraceContext
  });

  assert.equal(result.ok, true);
  assert.equal(result.runtime_decision, "committed");
  assert.equal(result.state_patch_proposal.operations[0].op, "append");
  assert.equal(stateStore.get("meeting_test").state.risk.items[0].risk_id, "risk_pipeline");
});

test("22 Action and State Patch Pipeline rejects invalid actions", () => {
  const pipeline = new ActionStatePatchPipeline();
  const result = pipeline.processAction({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    action_proposal: {
      action_type: "unknown",
      source: { type: "agent", agent_id: "agent_reviewer" },
      target: { state_plane: "risk", path: "/risk/items" },
      payload: {}
    },
    permission_snapshot: testPermissionSnapshot
  });
  assert.equal(result.ok, false);
  assert.equal(result.runtime_decision, "rejected");
});
