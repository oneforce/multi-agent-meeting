export const riskPatch = {
  patch_id: "patch_risk_001",
  patch_type: "state_patch",
  action_ref: "action_risk_001",
  base_version: 0,
  operations: [
    {
      op: "append",
      path: "/risk/items",
      value: {
        risk_id: "risk_001",
        severity: "medium"
      }
    }
  ],
  source: {
    type: "agent",
    agent_id: "agent_reviewer"
  }
};
