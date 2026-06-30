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
  assert.deepEqual(files, ["brainstorm.yaml", "decision.yaml", "review.yaml"]);

  const templates = loadMeetingTypeTemplates();
  assert.deepEqual(templates.map((template) => template.meeting_type).sort(), ["brainstorm", "decision", "review"]);
  assert.ok(templates.every((template) => template.config_ref.endsWith(`${template.meeting_type}.yaml`)));
  assert.ok(templates.every((template) => !template.default_agents?.length));
  assert.ok(templates.every((template) => template.stage_templates.every((stage) => !stage.agents && !stage.agent_ids)));
});

test("meeting instance YAML config files define stage agents independently", () => {
  const files = listMeetingInstanceConfigFiles().map((filePath) => filePath.split("/").at(-1));
  assert.deepEqual(files, [
    "brainstorm-default.yaml",
    "brainstorm-personas.yaml",
    "decision-default.yaml",
    "review-default.yaml"
  ]);

  const instances = loadMeetingInstanceConfigs();
  assert.deepEqual(instances.map((instance) => instance.meeting_instance_id).sort(), [
    "brainstorm-default",
    "brainstorm-personas",
    "decision-default",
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
