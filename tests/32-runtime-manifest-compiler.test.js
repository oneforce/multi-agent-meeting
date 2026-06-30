import test from "node:test";
import assert from "node:assert/strict";
import { RuntimeManifestCompiler, TraceReplayAudit } from "../src/index.js";
import { meetingTypeTemplate, meetingInstanceConfig, agentRegistry } from "./fixtures/meeting-template.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";

test("32 Runtime Manifest Compiler compiles and freezes executable manifest", () => {
  const compiler = new RuntimeManifestCompiler({ trace: new TraceReplayAudit() });
  const result = compiler.compileRuntimeManifest({
    meeting_id: "meeting_test",
    meeting_type: "review",
    meeting_type_template: meetingTypeTemplate,
    registry_snapshots: {
      agent_registry: agentRegistry
    },
    permission_snapshot: testPermissionSnapshot,
    instance_overrides: meetingInstanceConfig,
    trace_context: testTraceContext
  });

  assert.equal(result.ok, true);
  assert.equal(result.runtime_manifest.status, "frozen");
  assert.equal(result.runtime_manifest.stage_manifests.length, 2);
  assert.deepEqual(result.runtime_manifest.stage_manifests[0].invocation_manifest.agents.map((agent) => agent.agent_id), ["agent_reviewer"]);
  assert.ok(result.runtime_manifest.protocol_manifest.message_to_event.action_intent);
  assert.ok(result.runtime_manifest.state_manifest.transaction_policy);
  assert.ok(result.runtime_manifest.trace_manifest.record_types.length);
});

test("32 Runtime Manifest Compiler rejects missing design-critical inputs", () => {
  const compiler = new RuntimeManifestCompiler();
  const result = compiler.compileRuntimeManifest({
    meeting_id: "meeting_test",
    meeting_type: "review",
    permission_snapshot: testPermissionSnapshot
  });
  assert.equal(result.ok, false);
  assert.equal(result.runtime_decision, "blocked");
});
