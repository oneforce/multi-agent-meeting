import { pathToFileURL } from "node:url";
import { loadMeetingInstanceConfig } from "../src/index.js";
import {
  loadExampleEnv,
  parseBrainstormCliInput,
  runBrainstormFullFlow
} from "./brainstorm-full-flow.js";

export const customPersonaBrainstormMeetingInstance = loadMeetingInstanceConfig("brainstorm-custom-personas");
export const customPersonaBrainstormAgentIds = customPersonaBrainstormMeetingInstance.participant_agent_ids;

export const defaultCustomPersonaBrainstormInput = {
  user_goal: "如何培养一个11岁孩子的专注力",
  raw_text: "孩子11岁，目前在上小学高年级。写作业时容易走神，经常做小动作，对非屏幕类活动缺乏耐心。需要一套能在家庭环境中落地、不引起强烈反弹的方案。",
  audience: "11岁孩子及其家庭",
  expected_output: "多视角的家庭干预方案、可执行习惯培养计划、风险和下一步",
  object_type: "educational_strategy",
  constraints: ["不要说教化", "必须贴近现代家庭生活", "优先给大人容易执行的方案"]
};

export async function runCustomPersonaBrainstormFlow({
  userInput = {},
  ...options
} = {}) {
  return runBrainstormFullFlow({
    ...options,
    userInput: {
      ...defaultCustomPersonaBrainstormInput,
      ...userInput
    },
    meetingInstance: customPersonaBrainstormMeetingInstance
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadExampleEnv();
  await runCustomPersonaBrainstormFlow({
    print: true,
    agentMode: process.env.BRAINSTORM_AGENT_MODE ?? "mock",
    userInput: parseBrainstormCliInput(process.argv.slice(2))
  });
}
