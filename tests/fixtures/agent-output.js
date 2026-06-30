export const claimOutput = {
  output_type: "claim",
  claim: "The campaign needs stronger onboarding proof.",
  evidence_refs: ["brief:onboarding"]
};

export const actionIntentOutput = {
  output_type: "action_intent",
  action_type: "append_state",
  target: {
    state_plane: "risk",
    path: "/risk/items"
  },
  path: "/risk/items",
  value: {
    risk_id: "risk_001",
    severity: "medium",
    text: "Onboarding proof is thin."
  },
  evidence_refs: ["brief:onboarding"]
};

export const forbiddenOutput = {
  output_type: "action_intent",
  action_type: "update_state",
  declared_intents: ["direct_state_commit"],
  state_patch: {
    committed: true
  },
  path: "/final_output/decision",
  value: "approved"
};
