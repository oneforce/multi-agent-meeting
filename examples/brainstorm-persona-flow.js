import { pathToFileURL } from "node:url";
import { loadMeetingInstanceConfig } from "../src/index.js";
import {
  loadExampleEnv,
  parseBrainstormCliInput,
  runBrainstormFullFlow
} from "./brainstorm-full-flow.js";

export const personaBrainstormMeetingInstance = loadMeetingInstanceConfig("brainstorm-personas");
export const personaBrainstormAgentIds = personaBrainstormMeetingInstance.participant_agent_ids;

export const defaultPersonaBrainstormInput = {
  user_goal: "围绕孩子学习、表达和家庭执行做一次头脑风暴。",
  raw_text: "请让四位不同背景的参与者分别从语文教学、跨文化语言学习、孩子真实体验、普通家庭执行角度提出想法。",
  audience: "孩子、家长和老师",
  expected_output: "多视角想法、可执行方案、风险和下一步",
  object_type: "education_brainstorm_topic",
  constraints: ["要听得懂", "普通家庭能执行", "不要只讲大道理"]
};

export async function runPersonaBrainstormFlow({
  userInput = {},
  ...options
} = {}) {
  return runBrainstormFullFlow({
    ...options,
    userInput: {
      ...defaultPersonaBrainstormInput,
      ...userInput
    },
    meetingInstance: personaBrainstormMeetingInstance
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadExampleEnv();
  await runPersonaBrainstormFlow({
    print: true,
    agentMode: process.env.BRAINSTORM_AGENT_MODE ?? "mock",
    userInput: parseBrainstormCliInput(process.argv.slice(2))
  });
}
