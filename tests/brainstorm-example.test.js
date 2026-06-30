import test from "node:test";
import assert from "node:assert/strict";
import {
  parseBrainstormCliInput,
  createBrainstormMockOutput,
  resolveBrainstormExampleInput,
  renderBrainstormRuntimeExecutionTree,
  runBrainstormFullFlow
} from "../examples/brainstorm-full-flow.js";

const BRAINSTORM_SERVICE_STAGES = [
  "stage_intake",
  "stage_recommend",
  "stage_plan",
  "stage_frame",
  "stage_constraints",
  "stage_first_divergence",
  "stage_divergence_quality_check",
  "stage_second_divergence",
  "stage_structure",
  "stage_convergence_prepare",
  "stage_evaluate",
  "stage_select",
  "stage_synthesize",
  "stage_memory_commit"
];

const EXPECTED_LLM_CALLS = [
  "stage_intake:stage_intake_turn_1:agent_meeting_intake",
  "stage_recommend:stage_recommend_turn_1:agent_meeting_recommendation",
  "stage_plan:stage_plan_turn_1:agent_meeting_planner",
  "stage_frame:stage_frame_turn_1:agent_meeting_controller",
  "stage_frame:stage_frame_turn_1:agent_context_packager",
  "stage_constraints:stage_constraints_turn_1:agent_context_packager",
  "stage_first_divergence:stage_first_divergence_turn_1:agent_ideator_a",
  "stage_first_divergence:stage_first_divergence_turn_1:agent_ideator_b",
  "stage_first_divergence:stage_first_divergence_turn_2:agent_ideator_a",
  "stage_first_divergence:stage_first_divergence_turn_2:agent_ideator_b",
  "stage_divergence_quality_check:stage_divergence_quality_check_turn_1:agent_divergence_supervisor",
  "stage_divergence_quality_check:stage_divergence_quality_check_turn_1:agent_anti_derailment",
  "stage_divergence_quality_check:stage_divergence_quality_check_turn_1:agent_user_intervention_handler",
  "stage_divergence_quality_check:stage_divergence_quality_check_turn_1:agent_quality_gate",
  "stage_second_divergence:stage_second_divergence_turn_1:agent_ideator_a",
  "stage_second_divergence:stage_second_divergence_turn_1:agent_ideator_b",
  "stage_structure:stage_structure_turn_1:agent_idea_structuring",
  "stage_convergence_prepare:stage_convergence_prepare_turn_1:agent_convergence_supervisor",
  "stage_evaluate:stage_evaluate_turn_1:agent_creativity_quality_judge",
  "stage_select:stage_select_turn_1:agent_convergence_supervisor",
  "stage_synthesize:stage_synthesize_turn_1:agent_final_output",
  "stage_memory_commit:stage_memory_commit_turn_1:agent_memory_state_manager",
  "stage_memory_commit:stage_memory_commit_turn_1:agent_quality_gate"
];

test("brainstorm full-flow example runs service-agent workflow end to end", async () => {
  const summary = await runBrainstormFullFlow();

  assert.equal(summary.agent_mode, "mock");
  assert.equal(summary.meeting_type, "brainstorm");
  assert.deepEqual(summary.manifest.stages, BRAINSTORM_SERVICE_STAGES);
  assert.equal(summary.final_quality_gate, "passed");
  assert.equal(summary.stage_summaries.find((stage) => stage.stage_id === "stage_first_divergence").turns, 2);
  assert.equal(summary.final_state.meeting_plan.service_agents.length, 14);
  assert.equal(summary.final_state.ideas.raw.length, 6);
  assert.equal(summary.final_state.ideas.structured.length, 6);
  assert.equal(summary.final_state.ideas.clusters.length, 5);
  assert.equal(summary.final_state.ideas.evaluations.length, 6);
  assert.equal(summary.final_state.user_interventions[0].decision, "auto_continue");
  assert.equal(summary.final_state.final_candidates.length, 3);
  assert.equal(summary.final_state.final_output.selected_concepts[0].idea_id, "idea_team_sample_project");
  assert.ok(summary.stage_summaries.some((stage) => stage.agent_outputs.some((output) => output.agent_role_type === "service")));
  const firstIdeaOutput = summary.stage_summaries
    .find((stage) => stage.stage_id === "stage_first_divergence")
    .agent_outputs
    .find((output) => output.agent_id === "agent_ideator_a" && output.turn_index === 1);
  assert.equal(firstIdeaOutput.event.event_type, "action.proposed");
  assert.deepEqual(firstIdeaOutput.event.affected_agents, ["agent_ideator_b"]);
  assert.deepEqual(firstIdeaOutput.event.downstream_affected_agents, ["agent_ideator_b"]);
  assert.equal(firstIdeaOutput.action.action_type, "append_state");
  assert.equal(firstIdeaOutput.action.operations[0].path, "/ideas/raw");
  assert.equal(firstIdeaOutput.state_transaction.status, "committed");
  const secondIdeaOutput = summary.stage_summaries
    .find((stage) => stage.stage_id === "stage_first_divergence")
    .agent_outputs
    .find((output) => output.agent_id === "agent_ideator_b" && output.turn_index === 1);
  assert.equal(secondIdeaOutput.context.new_messages[0].source_agent_id, "agent_ideator_a");
  assert.equal(secondIdeaOutput.context.new_messages[0].target_path, "/ideas/raw");
  assert.equal(secondIdeaOutput.context.new_state_changes[0].agent_id, "agent_ideator_a");
  assert.deepEqual(secondIdeaOutput.context.new_state_changes[0].dirty_paths, ["/ideas/raw"]);
  const recommendOutput = summary.stage_summaries
    .find((stage) => stage.stage_id === "stage_recommend")
    .agent_outputs[0];
  assert.equal(recommendOutput.context.new_memories[0].stage_id, "stage_intake");
  assert.ok(summary.debug_tree_nodes > 0);
  assert.ok(summary.debug_tree_records > 0);
  assert.equal(summary.replay_status, "replayed");
});

test("brainstorm full-flow example exposes bilingual runtime debug tree text", async () => {
  const summary = await runBrainstormFullFlow({ debugTree: true });

  assert.match(summary.debug_tree_text, /Meeting meeting_brainstorm_demo/);
  assert.match(summary.debug_tree_text, /Stage stage_first_divergence（阶段）/);
  assert.match(summary.debug_tree_text, /Turn stage_first_divergence_turn_2（轮次）/);
  assert.match(summary.debug_tree_text, /Agent 🙋 agent_user_intervention_handler（智能体）/);
  assert.match(summary.debug_tree_text, /AgentInvocationGateway: agent.invoked（Agent 已调用）/);
});

test("brainstorm full-flow example renders event, action, state, and memory details", async () => {
  const summary = await runBrainstormFullFlow({ executionTree: true });
  const treeText = summary.execution_tree_text ?? renderBrainstormRuntimeExecutionTree(summary);

  assert.match(treeText, /Event（事件） type:action\.proposed/);
  assert.match(treeText, /Event Impact（事件影响） affected_agents:agent_ideator_b downstream:agent_ideator_b/);
  assert.match(treeText, /Message Delta（新增消息） .*from:agent_ideator_a.*target:\/ideas\/raw/);
  assert.match(treeText, /State Delta（新增状态） .*from:agent_ideator_a.*paths:\/ideas\/raw/);
  assert.match(treeText, /Memory Delta（新增记忆） .*stage:stage_intake/);
  assert.match(treeText, /Action（动作） type:append_state target:\/ideas\/raw/);
  assert.match(treeText, /Operation（操作） append \/ideas\/raw value:idea:idea_welcome_sprint/);
  assert.match(treeText, /State（状态事务） status:committed/);
  assert.match(treeText, /Memory（记忆提交） memory\.commit\.requested/);
});

test("brainstorm full-flow example streams live execution tree logs in print mode", async () => {
  const lines = [];
  const summary = await runBrainstormFullFlow({
    print: true,
    executionTree: true,
    logWriter: (line) => lines.push(line)
  });
  const logText = lines.join("\n");

  assert.equal(summary.execution_tree_text, undefined);
  assert.match(logText, /Meeting meeting_brainstorm_demo（会议启动）/);
  assert.match(logText, /Runtime Tree Stream（运行时树状日志） type:brainstorm mode:mock/);
  assert.match(logText, /Input（用户输入） goal:Run a brainstorm for activation ideas\./);
  assert.match(logText, /stage_first_divergence（阶段启动） turns:2/);
  assert.match(logText, /stage_first_divergence_turn_2（轮次启动） 2\/2/);
  assert.match(logText, /💡 agent_ideator_a（参与Agent）/);
  assert.match(logText, /Message Delta（新增消息） .*from:agent_ideator_a.*target:\/ideas\/raw/);
  assert.match(logText, /State Delta（新增状态） .*from:agent_ideator_a.*paths:\/ideas\/raw/);
  assert.match(logText, /Memory Delta（新增记忆） .*stage:stage_intake/);
  assert.match(logText, /Event（事件发布） type:action\.proposed/);
  assert.match(logText, /Event Impact（事件影响） affected_agents:agent_ideator_b downstream:agent_ideator_b/);
  assert.match(logText, /Action（动作执行） type:append_state target:\/ideas\/raw/);
  assert.match(logText, /Operation（操作） append \/ideas\/raw value:idea:idea_welcome_sprint/);
  assert.match(logText, /State（状态提交） status:committed/);
  assert.match(logText, /Memory（记忆提交） stage_intake id:/);
  assert.match(logText, /Meeting Complete（会议完成）/);
  assert.doesNotMatch(logText, /runtime_execution_tree（运行时执行树）/);
  assert.doesNotMatch(logText, /"execution_tree_text"/);
});

test("brainstorm full-flow example accepts real user input for the meeting brief", async () => {
  const cliInput = parseBrainstormCliInput([
    "--goal",
    "讨论如何提升企业知识库搜索体验",
    "--constraints",
    "两周内可上线,不增加客服人力"
  ]);
  const resolved = resolveBrainstormExampleInput({ userInput: cliInput, env: {} });
  const summary = await runBrainstormFullFlow({
    userInput: resolved,
    agentMode: "mock"
  });

  assert.equal(summary.meeting_input.user_goal, "讨论如何提升企业知识库搜索体验");
  assert.deepEqual(summary.meeting_input.constraints, ["两周内可上线", "不增加客服人力"]);
  assert.equal(summary.final_state.brief.challenge, "讨论如何提升企业知识库搜索体验");
  assert.equal(summary.final_state.brief.constraints[0], "两周内可上线");
});

test("brainstorm full-flow example runs service-agent workflow with llm agent mode", async () => {
  const calls = [];
  const fakeLLMClient = {
    async completeJson({ prompt }) {
      const payload = JSON.parse(prompt.messages[1].content);
      const instruction = payload.runtime_instruction;
      calls.push({
        agent_id: instruction.agent_id,
        stage_id: instruction.stage_id,
        turn_id: instruction.turn_id
      });

      const output = createBrainstormMockOutput({
        invocation_request: instruction,
        state: payload.state_snapshot,
        turnIndex: instruction.turn_index
      });
      return JSON.stringify(output ?? {
        output_type: "claim",
        claim: `${instruction.agent_id} completed ${instruction.stage_id}`,
        evidence_refs: ["context:test"]
      });
    }
  };

  const summary = await runBrainstormFullFlow({
    agentMode: "llm",
    llmClient: fakeLLMClient
  });

  assert.equal(summary.agent_mode, "llm");
  assert.equal(summary.final_quality_gate, "passed");
  assert.equal(summary.final_state.ideas.raw.length, 6);
  assert.equal(summary.final_state.final_output.selected_concepts[0].idea_id, "idea_team_sample_project");
  assert.equal(summary.replay_status, "replayed");
  assert.deepEqual(calls.map((call) => `${call.stage_id}:${call.turn_id}:${call.agent_id}`), EXPECTED_LLM_CALLS);
});
