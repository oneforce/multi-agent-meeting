import test from "node:test";
import assert from "node:assert/strict";
import { buildRuntime, compileTestManifest } from "./fixtures/build-runtime.js";
import { actionIntentOutput } from "./fixtures/agent-output.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";
import { initialState } from "./fixtures/meeting-template.js";

test("16 Meeting Controller initializes, schedules, handles output, and transitions stage", () => {
  const runtime = buildRuntime();
  const manifest = compileTestManifest(runtime.trace);
  const init = runtime.controller.initialize({
    meeting_id: "meeting_test",
    meeting_type: "review",
    runtime_manifest: manifest,
    initial_state: initialState,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext
  });
  assert.equal(init.ok, true);

  const start = runtime.controller.startMeeting("meeting_test");
  assert.equal(start.runtime_decision, "running");

  const dispatch = runtime.controller.scheduleAgentInvocation({
    meeting_id: "meeting_test",
    agent_id: "agent_reviewer"
  });
  assert.equal(dispatch.ok, true);
  assert.equal(dispatch.invocation_dispatch.agent_id, "agent_reviewer");

  const output = runtime.controller.handleAgentOutputReceived({
    meeting_id: "meeting_test",
    agent_id: "agent_reviewer",
    latest_agent_output: actionIntentOutput
  });
  assert.equal(output.ok, true);

  const complete = runtime.controller.completeStage({
    meeting_id: "meeting_test",
    stage_output_candidate: { completed: true }
  });
  assert.equal(complete.ok, true);
  assert.equal(complete.controller_instruction.instruction, "start_stage");
});
