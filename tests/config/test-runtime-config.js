export const testPermissionSnapshot = {
  snapshot_id: "perm_test_001",
  actors: {
    agent_reviewer: {
      role: "participant",
      capabilities: [
        "agent.invoke",
        "agent.output.speech",
        "agent.output.claim",
        "agent.output.risk_claim",
        "agent.output.proposal",
        "agent.output.action_intent",
        "message.create",
        "message.emit_claim",
        "message.suggest_action",
        "action.propose",
        "action.update_state",
        "action.append_state",
        "state.transaction.commit",
        "state.write.stage_outputs",
        "state.write.risk",
        "state.write.message_index"
      ]
    },
    runtime: {
      role: "runtime",
      capabilities: [
        "*"
      ]
    },
    controller: {
      role: "runtime",
      capabilities: [
        "message.read.private",
        "event.publish",
        "trace.write"
      ]
    }
  },
  allowed: [
    "event.publish",
    "trace.write"
  ]
};

export const testTraceContext = {
  trace_id: "trace_test_root",
  correlation_id: "corr_test_root"
};

export const testStateSchema = {
  allowed_paths: [
    "/runtime",
    "/stages",
    "/stage_outputs",
    "/message_index",
    "/risk",
    "/decision",
    "/final_output"
  ],
  forbidden_paths: [
    "/agent_private"
  ]
};
