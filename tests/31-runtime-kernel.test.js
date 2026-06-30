import test from "node:test";
import assert from "node:assert/strict";
import { buildRuntime, compileTestManifest } from "./fixtures/build-runtime.js";
import { actionIntentOutput } from "./fixtures/agent-output.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";
import { initialState } from "./fixtures/meeting-template.js";

test("31 Runtime Kernel enforces stage start and full agent output pipeline", () => {
  const runtime = buildRuntime();
  const manifest = compileTestManifest(runtime.trace);

  const start = runtime.kernel.handleHook({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    hook: "before_stage_start",
    runtime_manifest: manifest,
    current_state: initialState,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext
  });
  assert.equal(start.ok, true);
  assert.equal(start.controller_instruction.instruction, "start_stage");

  const output = runtime.kernel.handleHook({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    hook: "after_agent_output",
    runtime_manifest: manifest,
    current_state: initialState,
    current_state_version: 0,
    current_context_view: { context_view_id: "ctx_kernel" },
    latest_agent_output: actionIntentOutput,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext
  });

  assert.equal(output.ok, true);
  assert.equal(output.runtime_decision, "committed");
  assert.ok(output.message.message_id);
  assert.ok(output.action_proposal.action_id);
  assert.ok(output.commit_result.commit_id);
});
