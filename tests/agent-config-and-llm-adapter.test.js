import test from "node:test";
import assert from "node:assert/strict";
import {
  AgentInvocationGateway,
  buildAgentPrompt,
  createDeepSeekChatCompletionsClient,
  createLLMAgentAdapter,
  createOpenAIResponsesClient,
  listAgentConfigFiles,
  loadAgentConfig,
  loadAgentConfigMap,
  loadAgentConfigs
} from "../src/index.js";

const EXPECTED_AGENT_FILES = [
  "agent_american_english_teacher_cn10y.yaml",
  "agent_anti_derailment.yaml",
  "agent_busy_father_40.yaml",
  "agent_character_voice_supervisor.yaml",
  "agent_chinese_teacher_10y.yaml",
  "agent_chinese_teacher_20y.yaml",
  "agent_context_packager.yaml",
  "agent_convergence_supervisor.yaml",
  "agent_creativity_quality_judge.yaml",
  "agent_decision_facilitator.yaml",
  "agent_decision_reasoning_supervisor.yaml",
  "agent_divergence_supervisor.yaml",
  "agent_eleven_year_old_boy.yaml",
  "agent_era_cognitive_supervisor.yaml",
  "agent_evaluator.yaml",
  "agent_facilitator.yaml",
  "agent_final_output.yaml",
  "agent_historical_consistency_supervisor.yaml",
  "agent_historical_context_loader.yaml",
  "agent_historical_figure_state_manager.yaml",
  "agent_historical_final_output.yaml",
  "agent_historical_intake.yaml",
  "agent_historical_meeting_recommendation.yaml",
  "agent_historical_simulation_planner.yaml",
  "agent_idea_structuring.yaml",
  "agent_ideator_a.yaml",
  "agent_ideator_b.yaml",
  "agent_meeting_controller.yaml",
  "agent_meeting_intake.yaml",
  "agent_meeting_planner.yaml",
  "agent_meeting_recommendation.yaml",
  "agent_memory_state_manager.yaml",
  "agent_ordinary_father_40.yaml",
  "agent_quality_gate.yaml",
  "agent_regretful_youth_20.yaml",
  "agent_reviewer.yaml",
  "agent_roleplay_repair.yaml",
  "agent_roleplay_result_structuring.yaml",
  "agent_shanghai_boy_11y.yaml",
  "agent_source_reliability.yaml",
  "agent_timeline_boundary_manager.yaml",
  "agent_user_intervention_handler.yaml"
];

const EXPECTED_AGENT_IDS = EXPECTED_AGENT_FILES.map((fileName) => fileName.replace(/\.yaml$/, ""));

test("agent YAML config files can be listed and loaded", () => {
  const fileNames = listAgentConfigFiles().map((filePath) => filePath.split("/").at(-1));
  assert.deepEqual(fileNames, EXPECTED_AGENT_FILES);

  const configs = loadAgentConfigs();
  assert.deepEqual(configs.map((config) => config.agent_id).sort(), EXPECTED_AGENT_IDS);
  assert.equal(configs.filter((config) => config.emoji).length, EXPECTED_AGENT_IDS.length);
  assert.equal(new Set(configs.map((config) => config.emoji)).size, EXPECTED_AGENT_IDS.length);
  assert.equal(loadAgentConfig("agent_facilitator").llm.provider, "openai_responses");
  assert.equal(loadAgentConfig("agent_meeting_intake").role_type, "service");
});

test("LLM agent adapter builds prompt and returns structured agent output", async () => {
  const agentConfigs = loadAgentConfigMap();
  const fakeClient = {
    async completeJson({ prompt }) {
      assert.equal(prompt.messages[0].role, "system");
      assert.match(prompt.messages[1].content, /state_write_rule/);
      return JSON.stringify({
        output_type: "action_intent",
        action_type: "append_state",
        target: {
          state_plane: "ideas",
          path: "/ideas/raw"
        },
        path: "/ideas/raw",
        value: {
          idea_id: "idea_fake_llm",
          title: "Fake LLM idea"
        },
        evidence_refs: ["context:test"]
      });
    }
  };
  const adapter = createLLMAgentAdapter({ agentConfigs, llmClient: fakeClient });
  const gateway = new AgentInvocationGateway({ agentAdapter: adapter });
  const invocation_request = {
    invocation_id: "inv_test",
    meeting_id: "meeting_test",
    stage_id: "stage_first_divergence",
    turn_id: "stage_first_divergence_turn_1",
    turn_index: 1,
    agent_id: "agent_ideator_a",
    invocation_reason: "stage_execution",
    context_view_ref: "ctx_test"
  };

  const result = await gateway.invokeAgentAsync({
    invocation_request,
    permission_snapshot: {
      actors: {
        agent_ideator_a: {
          capabilities: ["agent.invoke"]
        }
      }
    },
    context_view: { context_view_id: "ctx_test" },
    input: { state: { ideas: { raw: [] } } }
  });

  assert.equal(result.ok, true);
  assert.equal(result.latest_agent_output.output_type, "action_intent");
  assert.equal(result.latest_agent_output.value.idea_id, "idea_fake_llm");
  assert.equal(result.latest_agent_output.agent_metadata.provider, "openai_responses");
});

test("agent prompt includes stage-specific objective", () => {
  const agentConfig = loadAgentConfig("agent_ideator_a");
  const prompt = buildAgentPrompt({
    agent_config: agentConfig,
    invocation_request: {
      meeting_id: "meeting_test",
      stage_id: "stage_first_divergence",
      agent_id: "agent_ideator_a",
      invocation_reason: "stage_execution"
    },
    context_view: { context_view_id: "ctx_test" },
    input: { state: { ideas: { raw: [] } } }
  });

  assert.match(prompt.messages[1].content, /generation_method/);
});

test("agent prompt includes participant persona in system and user payload", () => {
  const agentConfig = loadAgentConfig("agent_shanghai_boy_11y");
  const prompt = buildAgentPrompt({
    agent_config: agentConfig,
    invocation_request: {
      meeting_id: "meeting_test",
      stage_id: "stage_first_divergence",
      agent_id: "agent_shanghai_boy_11y",
      invocation_reason: "stage_execution"
    },
    context_view: { context_view_id: "ctx_test" },
    input: { state: { ideas: { raw: [] } } }
  });
  const userPayload = JSON.parse(prompt.messages[1].content);

  assert.match(prompt.messages[0].content, /11岁的中国上海男孩子/);
  assert.equal(userPayload.runtime_instruction.agent_persona.display_name, "11岁中国上海男孩子");
  assert.match(userPayload.runtime_instruction.agent_persona.system_identity, /平时喜欢玩游戏或看视频/);
  assert.match(userPayload.runtime_instruction.agent_persona.instruction.join(" "), /not as a generic assistant/);
});

test("OpenAI-compatible Responses client can be tested with fake fetch", async () => {
  let captured;
  const client = createOpenAIResponsesClient({
    apiKey: "test_key",
    model: "test_model",
    fetchFn: async (url, options) => {
      captured = { url, body: JSON.parse(options.body), headers: options.headers };
      return {
        ok: true,
        async json() {
          return { output_text: "{\"output_type\":\"claim\",\"claim\":\"ok\"}" };
        }
      };
    }
  });

  const text = await client.completeJson({
    agent_config: loadAgentConfig("agent_reviewer"),
    prompt: {
      messages: [{ role: "user", content: "Return JSON" }]
    }
  });

  assert.equal(JSON.parse(text).claim, "ok");
  assert.equal(captured.body.model, "test_model");
  assert.equal(captured.headers.authorization, "Bearer test_key");
});

test("DeepSeek Chat Completions client can be tested with fake fetch", async () => {
  let captured;
  const client = createDeepSeekChatCompletionsClient({
    apiKey: "deepseek_test_key",
    model: "deepseek-test-model",
    fetchFn: async (url, options) => {
      captured = { url, body: JSON.parse(options.body), headers: options.headers };
      return {
        ok: true,
        async json() {
          return {
            choices: [{
              message: {
                content: "{\"output_type\":\"claim\",\"claim\":\"deepseek ok\"}"
              }
            }]
          };
        }
      };
    }
  });

  const text = await client.completeJson({
    agent_config: loadAgentConfig("agent_ideator_a"),
    prompt: {
      messages: [{ role: "user", content: "Return JSON" }]
    }
  });

  assert.equal(JSON.parse(text).claim, "deepseek ok");
  assert.equal(captured.url, "https://api.deepseek.com/chat/completions");
  assert.equal(captured.body.model, "deepseek-test-model");
  assert.equal(captured.body.response_format.type, "json_object");
  assert.equal(captured.headers.authorization, "Bearer deepseek_test_key");
});
