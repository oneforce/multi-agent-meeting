import test from "node:test";
import assert from "node:assert/strict";
import { AgentOutputProtocol, TraceReplayAudit } from "../src/index.js";
import { claimOutput, actionIntentOutput, forbiddenOutput } from "./fixtures/agent-output.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";

test("18 Agent Output Protocol normalizes valid output into message candidate", () => {
  const protocol = new AgentOutputProtocol({ trace: new TraceReplayAudit() });
  const result = protocol.processAgentOutput({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    agent_role_type: "participant",
    invocation_reason: "stage_execution",
    current_state: {},
    current_context_view: { context_view_id: "ctx_1" },
    latest_agent_output: claimOutput,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext,
    output_contract: {
      allowed_output_types: ["claim", "action_intent"],
      required_fields: {
        claim: ["claim"],
        action_intent: ["action_type"]
      },
      evidence_policy: { require_for_types: ["claim"] }
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.normalized_object.output_type, "claim");
  assert.equal(result.message.message_type, "claim");
  assert.ok(result.trace_record.trace_id);
});

test("18 Agent Output Protocol creates action and patch candidates but rejects direct state commits", () => {
  const protocol = new AgentOutputProtocol();
  const action = protocol.processAgentOutput({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    agent_role_type: "participant",
    invocation_reason: "stage_execution",
    current_state: {},
    current_state_version: 0,
    current_context_view: { context_view_id: "ctx_1" },
    latest_agent_output: actionIntentOutput,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext,
    output_contract: {
      allowed_output_types: ["action_intent"],
      required_fields: { action_intent: ["action_type"] }
    }
  });
  assert.equal(action.ok, true);
  assert.equal(action.action_proposal.action_type, "append_state");
  assert.equal(action.state_patch_proposal.candidate_only, true);

  const forbidden = protocol.processAgentOutput({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    agent_role_type: "participant",
    invocation_reason: "stage_execution",
    current_state: {},
    current_context_view: { context_view_id: "ctx_1" },
    latest_agent_output: forbiddenOutput,
    permission_snapshot: testPermissionSnapshot,
    trace_context: testTraceContext,
    output_contract: {
      allowed_output_types: ["action_intent"],
      required_fields: { action_intent: ["action_type"] }
    }
  });
  assert.equal(forbidden.ok, false);
  assert.match(forbidden.audit_result.issues[0].code, /forbidden_intent|direct/);
});
