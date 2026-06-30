import test from "node:test";
import assert from "node:assert/strict";
import {
  personaBrainstormAgentIds,
  runPersonaBrainstormFlow
} from "../examples/brainstorm-persona-flow.js";

test("persona brainstorm example runs with four configured participant agents", async () => {
  const lines = [];
  const summary = await runPersonaBrainstormFlow({
    print: true,
    executionTree: true,
    agentMode: "mock",
    logWriter: (line) => lines.push(line),
    userInput: {
      user_goal: "讨论如何让孩子愿意写作文",
      raw_text: "孩子不喜欢写作文，家长想找一个不说教、能坚持的办法。",
      constraints: ["每天15分钟", "不要说教"]
    }
  });
  const logText = lines.join("\n");
  const firstDivergence = summary.stage_summaries.find((stage) => stage.stage_id === "stage_first_divergence");
  const secondDivergence = summary.stage_summaries.find((stage) => stage.stage_id === "stage_second_divergence");

  assert.deepEqual(summary.participant_agent_ids, personaBrainstormAgentIds);
  assert.deepEqual(summary.divergence_agent_ids, personaBrainstormAgentIds);
  assert.deepEqual(summary.final_state.stage_agents.stage_first_divergence, [...personaBrainstormAgentIds, "controller"]);
  assert.equal(firstDivergence.turns, 2);
  assert.deepEqual(firstDivergence.turn_summaries[0].agent_outputs.map((output) => output.agent_id), personaBrainstormAgentIds);
  assert.deepEqual(firstDivergence.turn_summaries[1].agent_outputs.map((output) => output.agent_id), personaBrainstormAgentIds);
  assert.deepEqual(secondDivergence.turn_summaries[0].agent_outputs.map((output) => output.agent_id), personaBrainstormAgentIds);
  assert.equal(summary.final_state.ideas.raw.length, 12);
  assert.match(logText, /📚 agent_chinese_teacher_10y（参与Agent）/);
  assert.match(logText, /🌎 agent_american_english_teacher_cn10y（参与Agent）/);
  assert.match(logText, /🧢 agent_eleven_year_old_boy（参与Agent）/);
  assert.match(logText, /🏠 agent_ordinary_father_40（参与Agent）/);
  assert.match(logText, /Input（用户输入） goal:讨论如何让孩子愿意写作文 constraints:每天15分钟,不要说教/);
  assert.match(logText, /Event Impact（事件影响） affected_agents:agent_american_english_teacher_cn10y,agent_eleven_year_old_boy,agent_ordinary_father_40/);
});
