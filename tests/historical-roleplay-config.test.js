import test from "node:test";
import assert from "node:assert/strict";
import {
  buildAgentPrompt,
  createHistoricalAgentConfigMap,
  createHistoricalFigureAgentConfig,
  createHistoricalMeetingInstanceConfig,
  listHistoricalFigureConfigFiles,
  loadHistoricalFigureConfig,
  loadHistoricalFigureConfigMap,
  loadHistoricalFigureConfigs,
  loadMeetingInstanceConfig,
  loadMeetingTypeTemplate
} from "../src/index.js";

test("historical figure YAML configs can be listed and loaded", () => {
  const files = listHistoricalFigureConfigFiles().map((filePath) => filePath.split("/").at(-1));
  assert.deepEqual(files, [
    "caocao_208_chibi.yaml",
    "sunquan_208_chibi.yaml",
    "zhugeliang_208_chibi.yaml"
  ]);

  const configs = loadHistoricalFigureConfigs();
  assert.deepEqual(configs.map((config) => config.figure_id).sort(), [
    "caocao_208_chibi",
    "sunquan_208_chibi",
    "zhugeliang_208_chibi"
  ]);
  const caocao = loadHistoricalFigureConfig("caocao_208_chibi");
  assert.equal(caocao.agent_id, "agent_historical_caocao_208");
  assert.equal(caocao.persona.name, "曹操");
  assert.ok(caocao.knowledge_state.forbidden_future.includes("赤壁战败"));
});

test("historical roleplay meeting type keeps agents out of the type and in the instance", () => {
  const template = loadMeetingTypeTemplate("historical-roleplay");
  const instance = loadMeetingInstanceConfig("historical-chibi-roundtable");

  assert.equal(template.meeting_type, "historical_roleplay");
  assert.ok(template.stage_templates.every((stage) => !stage.agents && !stage.agent_ids));
  assert.deepEqual(instance.stage_agents.stage_roleplay_execution, [
    "agent_historical_caocao_208",
    "agent_historical_zhugeliang_208",
    "agent_historical_sunquan_208"
  ]);
});

test("historical figure configs generate participant agent configs and LLM persona payload", () => {
  const caocao = loadHistoricalFigureConfig("caocao_208_chibi");
  const agentConfig = createHistoricalFigureAgentConfig(caocao);
  const prompt = buildAgentPrompt({
    agent_config: agentConfig,
    invocation_request: {
      meeting_id: "meeting_test",
      stage_id: "stage_roleplay_execution",
      turn_id: "stage_roleplay_execution_turn_1",
      turn_index: 1,
      agent_id: "agent_historical_caocao_208",
      invocation_reason: "stage_execution"
    },
    context_view: { context_view_id: "ctx_test" },
    input: { state: { roleplay_outputs: [] } }
  });
  const userPayload = JSON.parse(prompt.messages[1].content);

  assert.equal(agentConfig.role_type, "participant");
  assert.equal(agentConfig.display_name, "曹操（赤壁前夕）");
  assert.match(prompt.messages[0].content, /公元208年赤壁前夕的曹操/);
  assert.equal(userPayload.runtime_instruction.agent_persona.historical_figure.figure_id, "caocao_208_chibi");
  assert.equal(userPayload.runtime_instruction.agent_persona.historical_figure.persona.position, "丞相");
  assert.ok(userPayload.runtime_instruction.agent_persona.historical_figure.knowledge_state.forbidden_future.includes("赤壁战败"));
  assert.match(JSON.stringify(userPayload.stage_policy), /水陆形势/);
});

test("historical meeting instance can be materialized with generated figure agent map", () => {
  const figures = Object.values(loadHistoricalFigureConfigMap());
  const instance = createHistoricalMeetingInstanceConfig({
    baseInstance: loadMeetingInstanceConfig("historical-chibi-roundtable"),
    figureConfigs: figures
  });
  const agentConfigs = createHistoricalAgentConfigMap({ figureConfigs: figures });

  assert.deepEqual(instance.participant_agent_ids, [
    "agent_historical_caocao_208",
    "agent_historical_sunquan_208",
    "agent_historical_zhugeliang_208"
  ]);
  assert.equal(agentConfigs.agent_historical_sunquan_208.historical_figure.persona.name, "孙权");
  assert.equal(agentConfigs.agent_historical_zhugeliang_208.role_type, "participant");
});
