import { loadMeetingInstanceConfig, loadMeetingTypeTemplate } from "../../src/index.js";

export const meetingTypeTemplate = loadMeetingTypeTemplate("review");
export const meetingInstanceConfig = loadMeetingInstanceConfig("review-default");

export const agentRegistry = {
  agent_reviewer: {
    role_type: "participant",
    capabilities: ["agent.invoke", "agent.output.claim", "agent.output.action_intent"]
  }
};

export const initialState = {
  brief: {
    title: "Launch plan"
  },
  stage_agents: {
    stage_review: ["agent_reviewer", "controller"],
    stage_final: ["agent_reviewer", "controller"]
  },
  runtime: {
    status: "created"
  }
};
