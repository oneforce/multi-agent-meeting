import test from "node:test";
import assert from "node:assert/strict";
import {
  createHistoricalMockOutput,
  parseHistoricalRoleplayCliInput,
  renderHistoricalRoleplayExecutionTree,
  resolveHistoricalRoleplayInput,
  runHistoricalRoleplayFlow
} from "../src/index.js";

const HISTORICAL_STAGES = [
  "stage_historical_intake",
  "stage_timeline_anchor",
  "stage_context_load",
  "stage_source_reliability",
  "stage_figure_state_load",
  "stage_simulation_plan",
  "stage_context_package",
  "stage_roleplay_execution",
  "stage_supervisor_evaluation",
  "stage_repair",
  "stage_result_structuring",
  "stage_final_output",
  "stage_memory_commit"
];

test("historical roleplay flow runs single-figure supervised workflow end to end", async () => {
  const summary = await runHistoricalRoleplayFlow({
    agentMode: "mock",
    userInput: {
      user_question: "曹操如何看待孙刘联盟？"
    }
  });

  assert.equal(summary.agent_mode, "mock");
  assert.equal(summary.meeting_type, "historical_roleplay");
  assert.equal(summary.meeting_instance_id, "historical-caocao-chibi");
  assert.deepEqual(summary.manifest.stages, HISTORICAL_STAGES);
  assert.deepEqual(summary.participant_agent_ids, ["agent_historical_caocao_208"]);
  assert.equal(summary.final_quality_gate, "passed");
  assert.equal(summary.replay_status, "replayed");
  assert.equal(summary.final_state.timeline_boundary.global_forbidden_future.includes("赤壁战败"), true);
  assert.equal(summary.final_state.roleplay_outputs.length, 2);
  assert.equal(summary.final_state.roleplay_outputs.some((output) => output.response.includes("赤壁战败")), false);
  assert.equal(summary.final_state.supervision_reports.era_cognitive.status, "pass");
  assert.equal(summary.final_state.supervision_reports.final_gate.status, "pass");
  assert.equal(summary.final_state.final_output.dialogue_transcript.length, 2);
  assert.ok(summary.final_state.final_output.boundary_notes.length > 0);
  assert.ok(summary.final_state.final_output.source_notes.length > 0);
  assert.equal(summary.memory_count, HISTORICAL_STAGES.length);

  const profile = summary.agent_dialogues.find((dialogue) => dialogue.agent_id === "agent_historical_caocao_208").agent_profile;
  assert.equal(profile.historical_figure.name, "曹操");
  assert.ok(profile.historical_figure.forbidden_future.includes("赤壁战败"));
});

test("historical roundtable shows message, event, action, memory, and state impact across participant agents", async () => {
  const summary = await runHistoricalRoleplayFlow({
    agentMode: "mock",
    meetingInstanceId: "historical-chibi-roundtable",
    executionTree: true,
    userInput: {
      user_question: "围绕是否联吴抗曹、江东是否应战，请曹操、诸葛亮、孙权分别表达各自立场。"
    }
  });
  const roleplayStage = summary.stage_summaries.find((stage) => stage.stage_id === "stage_roleplay_execution");
  const firstCao = roleplayStage.agent_outputs.find((output) => output.agent_id === "agent_historical_caocao_208" && output.turn_index === 1);
  const firstZhuge = roleplayStage.agent_outputs.find((output) => output.agent_id === "agent_historical_zhugeliang_208" && output.turn_index === 1);
  const firstSun = roleplayStage.agent_outputs.find((output) => output.agent_id === "agent_historical_sunquan_208" && output.turn_index === 1);

  assert.equal(summary.meeting_instance_id, "historical-chibi-roundtable");
  assert.equal(summary.final_state.roleplay_outputs.length, 6);
  assert.equal(roleplayStage.turns, 2);
  assert.equal(firstCao.event.event_type, "action.proposed");
  assert.deepEqual(firstCao.event.downstream_affected_agents, [
    "agent_historical_zhugeliang_208",
    "agent_historical_sunquan_208"
  ]);
  assert.equal(firstCao.action.action_type, "append_state");
  assert.equal(firstCao.action.operations[0].path, "/roleplay_outputs");
  assert.equal(firstCao.state_transaction.status, "committed");
  assert.equal(firstZhuge.context.new_messages[0].source_agent_id, "agent_historical_caocao_208");
  assert.equal(firstZhuge.context.new_messages[0].target_path, "/roleplay_outputs");
  assert.equal(firstZhuge.context.new_state_changes[0].agent_id, "agent_historical_caocao_208");
  assert.deepEqual(firstZhuge.context.new_state_changes[0].dirty_paths, ["/roleplay_outputs"]);
  assert.equal(firstZhuge.dialogue.value.observed_prior_positions[0].figure_id, "caocao_208_chibi");
  assert.equal(firstSun.dialogue.value.observed_prior_positions.some((position) => position.figure_id === "zhugeliang_208_chibi"), true);
  assert.equal(firstCao.context.new_memories.some((memory) => memory.stage_id === "stage_context_package"), true);

  const treeText = summary.execution_tree_text ?? renderHistoricalRoleplayExecutionTree(summary);
  assert.match(treeText, /Event（事件） type:action\.proposed/);
  assert.match(treeText, /Event Impact（事件影响） affected_agents:agent_historical_zhugeliang_208,agent_historical_sunquan_208/);
  assert.match(treeText, /Message Delta（新增消息） .*from:agent_historical_caocao_208.*target:\/roleplay_outputs/);
  assert.match(treeText, /State Delta（新增状态） .*from:agent_historical_caocao_208.*paths:\/roleplay_outputs/);
  assert.match(treeText, /Memory Delta（新增记忆） .*stage:stage_context_package/);
  assert.match(treeText, /Action（动作） type:append_state target:\/roleplay_outputs/);
  assert.match(treeText, /State（状态事务） status:committed/);
});

test("historical roleplay flow streams live execution tree logs in print mode", async () => {
  const lines = [];
  const summary = await runHistoricalRoleplayFlow({
    agentMode: "mock",
    meetingInstanceId: "historical-chibi-roundtable",
    print: true,
    executionTree: true,
    logWriter: (line) => lines.push(line)
  });
  const logText = lines.join("\n");

  assert.equal(summary.execution_tree_text, undefined);
  assert.match(logText, /Meeting meeting_historical_roleplay_demo（历史演绎会议启动）/);
  assert.match(logText, /Runtime Tree Stream（运行时树状日志） type:historical_roleplay mode:mock/);
  assert.match(logText, /stage_roleplay_execution（阶段启动） turns:2/);
  assert.match(logText, /⚔️ agent_historical_caocao_208（参与Agent）/);
  assert.match(logText, /🪶 agent_historical_zhugeliang_208（参与Agent）/);
  assert.match(logText, /🏯 agent_historical_sunquan_208（参与Agent）/);
  assert.match(logText, /Message Delta（新增消息） .*from:agent_historical_caocao_208.*target:\/roleplay_outputs/);
  assert.match(logText, /State Delta（新增状态） .*from:agent_historical_caocao_208.*paths:\/roleplay_outputs/);
  assert.match(logText, /Memory Delta（新增记忆） .*stage:stage_context_package/);
  assert.match(logText, /Event（事件发布） type:action\.proposed/);
  assert.match(logText, /Action（动作执行） type:append_state target:\/roleplay_outputs/);
  assert.match(logText, /State（状态提交） status:committed/);
  assert.match(logText, /Meeting Complete（会议完成）/);
});

test("historical roleplay CLI input and mock output are independently testable", () => {
  const cliInput = parseHistoricalRoleplayCliInput([
    "--instance",
    "historical-chibi-roundtable",
    "--question",
    "江东应该如何判断战降？",
    "--figures",
    "sunquan_208_chibi,zhugeliang_208_chibi"
  ]);
  const resolved = resolveHistoricalRoleplayInput({
    userInput: cliInput,
    env: {},
    meetingInstance: {
      default_user_question: "fallback",
      historical_figure_refs: ["caocao_208_chibi"]
    }
  });
  const output = createHistoricalMockOutput({
    invocation_request: {
      stage_id: "stage_roleplay_execution",
      agent_id: "agent_historical_sunquan_208",
      turn_index: 1
    },
    state: {
      runtime: { user_input: resolved },
      historical_figures: {
        sunquan_208_chibi: {
          figure_id: "sunquan_208_chibi",
          agent_id: "agent_historical_sunquan_208",
          display_name: "孙权（赤壁前夕）",
          timeline_anchor: "公元208年，赤壁之战前夕",
          persona: { name: "孙权" },
          knowledge_state: { forbidden_future: ["赤壁之战胜利"] }
        }
      },
      roleplay_outputs: []
    },
    turnIndex: 1
  });

  assert.equal(cliInput.meeting_instance_id, "historical-chibi-roundtable");
  assert.deepEqual(resolved.historical_figure_refs, ["sunquan_208_chibi", "zhugeliang_208_chibi"]);
  assert.equal(output.output_type, "action_intent");
  assert.equal(output.action_type, "append_state");
  assert.equal(output.target.path, "/roleplay_outputs");
  assert.equal(output.value.figure_id, "sunquan_208_chibi");
});
