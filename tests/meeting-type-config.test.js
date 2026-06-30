import test from "node:test";
import assert from "node:assert/strict";
import {
  listMeetingInstanceConfigFiles,
  listMeetingTypeTemplateFiles,
  loadMeetingInstanceConfig,
  loadMeetingInstanceConfigs,
  loadMeetingTypeTemplate,
  loadMeetingTypeTemplates,
  MeetingTypeService
} from "../src/index.js";

test("meeting type YAML config files can be listed and loaded", () => {
  const files = listMeetingTypeTemplateFiles().map((filePath) => filePath.split("/").at(-1));
  assert.deepEqual(files, ["brainstorm.yaml", "decision.yaml", "historical-roleplay.yaml", "review.yaml"]);

  const templates = loadMeetingTypeTemplates();
  assert.deepEqual(templates.map((template) => template.meeting_type).sort(), ["brainstorm", "decision", "historical_roleplay", "review"]);
  assert.ok(templates.every((template) => template.config_ref.endsWith(template.meeting_type === "historical_roleplay" ? "historical-roleplay.yaml" : `${template.meeting_type}.yaml`)));
  assert.ok(templates.every((template) => !template.default_agents?.length));
  assert.ok(templates.every((template) => template.stage_templates.every((stage) => !stage.agents && !stage.agent_ids)));
});

test("meeting instance YAML config files define stage agents independently", () => {
  const files = listMeetingInstanceConfigFiles().map((filePath) => filePath.split("/").at(-1));
  assert.deepEqual(files, [
    "brainstorm-custom-personas.yaml",
    "brainstorm-default.yaml",
    "brainstorm-personas.yaml",
    "decision-default.yaml",
    "historical-caocao-chibi.yaml",
    "historical-chibi-roundtable.yaml",
    "review-default.yaml"
  ]);

  const instances = loadMeetingInstanceConfigs();
  assert.deepEqual(instances.map((instance) => instance.meeting_instance_id).sort(), [
    "brainstorm-custom-personas",
    "brainstorm-default",
    "brainstorm-personas",
    "decision-default",
    "historical-caocao-chibi",
    "historical-chibi-roundtable",
    "review-default"
  ]);
  const persona = loadMeetingInstanceConfig("brainstorm-personas");
  assert.equal(persona.meeting_type, "brainstorm");
  assert.deepEqual(persona.stage_agents.stage_first_divergence, [
    "agent_chinese_teacher_10y",
    "agent_american_english_teacher_cn10y",
    "agent_eleven_year_old_boy",
    "agent_ordinary_father_40"
  ]);
  const customPersona = loadMeetingInstanceConfig("brainstorm-custom-personas");
  assert.equal(customPersona.meeting_type, "brainstorm");
  assert.deepEqual(customPersona.stage_agents.stage_first_divergence, [
    "agent_chinese_teacher_20y",
    "agent_shanghai_boy_11y",
    "agent_regretful_youth_20",
    "agent_busy_father_40"
  ]);
  assert.deepEqual(customPersona.stage_agents.stage_second_divergence, [
    "agent_chinese_teacher_20y",
    "agent_shanghai_boy_11y",
    "agent_regretful_youth_20",
    "agent_busy_father_40"
  ]);
  const historical = loadMeetingInstanceConfig("historical-chibi-roundtable");
  assert.equal(historical.meeting_type, "historical_roleplay");
  assert.deepEqual(historical.historical_figure_refs, [
    "caocao_208_chibi",
    "zhugeliang_208_chibi",
    "sunquan_208_chibi"
  ]);
  assert.deepEqual(historical.stage_agents.stage_roleplay_execution, [
    "agent_historical_caocao_208",
    "agent_historical_zhugeliang_208",
    "agent_historical_sunquan_208"
  ]);
});

test("decision meeting type YAML registers and resolves", () => {
  const decisionTemplate = loadMeetingTypeTemplate("decision");
  const service = new MeetingTypeService({ templates: [decisionTemplate] });

  const result = service.instantiateMeetingType({
    meeting_id: "meeting_decision_test",
    user_input: {
      user_goal: "Help us make a go/no-go decision.",
      raw_text: "We need to compare options and select one.",
      explicit_meeting_type: "decision",
      object_type: "option_set"
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.recommendation.primary_meeting_type, "decision");
  assert.equal(result.runtime_blueprint.meeting_type_template.stage_templates.length, 3);
});
