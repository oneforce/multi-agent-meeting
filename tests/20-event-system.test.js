import test from "node:test";
import assert from "node:assert/strict";
import { EventService, TraceReplayAudit } from "../src/index.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";

test("20 Event System normalizes, queues, dispatches, and emits action proposals", () => {
  const trace = new TraceReplayAudit();
  const service = new EventService({ trace });
  const result = service.publish({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    event_type: "action.proposed",
    source: { type: "runtime", runtime_id: "runtime" },
    scope: { type: "stage", id: "stage_review" },
    payload: {
      action_proposal: {
        action_id: "action_evt_001",
        action_type: "append_state",
        source: { type: "agent", agent_id: "agent_reviewer" },
        target: { state_plane: "risk", path: "/risk/items" },
        payload: { path: "/risk/items", value: { risk_id: "event_risk" } }
      }
    },
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext
  });

  assert.equal(result.ok, true);
  assert.equal(result.runtime_decision, "emit_action_proposal");
  assert.equal(result.action_proposal.action_id, "action_evt_001");
  assert.equal(service.queue.length, 1);
});

test("20 Event System moves invalid events to dead letter", () => {
  const service = new EventService();
  const result = service.publish({
    event_type: "unknown.event",
    source: { type: "runtime", runtime_id: "runtime" },
    scope: { type: "meeting", id: "meeting_test" },
    payload: {},
    permission_snapshot: { actors: { runtime: { capabilities: ["event.publish"] } } }
  });
  assert.equal(result.ok, false);
  assert.equal(result.runtime_decision, "dead_letter");
});
