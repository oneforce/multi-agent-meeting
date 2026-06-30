import test from "node:test";
import assert from "node:assert/strict";
import { buildRuntime, compileTestManifest } from "./fixtures/build-runtime.js";
import { claimOutput } from "./fixtures/agent-output.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";
import { initialState } from "./fixtures/meeting-template.js";

test("17 Runtime Main Loop runs deterministic ticks until meeting completion", () => {
  const runtime = buildRuntime();
  const manifest = compileTestManifest(runtime.trace);
  runtime.mainLoop.agentGateway = () => claimOutput;
  const session = runtime.mainLoop.createSession({
    meeting_id: "meeting_test",
    meeting_type: "review",
    runtime_manifest: manifest,
    initial_state: initialState,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext
  });
  assert.equal(session.ok, true);

  const result = runtime.mainLoop.runUntilComplete({
    meeting_id: "meeting_test",
    max_ticks: 5
  });

  assert.equal(result.ok, true);
  assert.equal(result.runtime_decision, "completed");
  assert.ok(result.ticks.length >= 3);
  assert.equal(runtime.controller.getRecord("meeting_test").status, "completed");
});
