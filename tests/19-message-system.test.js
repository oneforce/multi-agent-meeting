import test from "node:test";
import assert from "node:assert/strict";
import { MessageSystem, EventService, TraceReplayAudit } from "../src/index.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";
import { claimOutput } from "./fixtures/agent-output.js";
import { initialState } from "./fixtures/meeting-template.js";

test("19 Message System builds routed visible message and event handoff", () => {
  const trace = new TraceReplayAudit();
  const eventService = new EventService({ trace });
  const messages = new MessageSystem({ trace, eventService });
  const result = messages.buildMessage({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    normalized_object: {
      normalized_output_id: "norm_claim_001",
      output_type: "claim",
      message_type: "claim",
      payload: claimOutput
    },
    current_state: initialState,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext
  });

  assert.equal(result.ok, true);
  assert.equal(result.message.message_type, "claim");
  assert.ok(result.message_ref.message_ref);
  assert.ok(result.route_plan.recipients.includes("agent_reviewer"));
  assert.ok(result.event_handoff_request);
  assert.equal(messages.getMessage(result.message.message_id).message_id, result.message.message_id);
});

test("19 Message System blocks direct committed patch payloads", () => {
  const messages = new MessageSystem();
  const result = messages.buildMessage({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    message_type: "claim",
    payload: { committed_patch: { path: "/risk/items" } },
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext
  });
  assert.equal(result.ok, false);
  assert.equal(result.runtime_decision, "blocked");
});
