import test from "node:test";
import assert from "node:assert/strict";
import { loadMeetingTypeTemplate, MeetingTypeService, TraceReplayAudit } from "../src/index.js";
import { meetingTypeTemplate } from "./fixtures/meeting-template.js";
import { testTraceContext } from "./config/test-runtime-config.js";

const reviewTemplate = {
  ...meetingTypeTemplate,
  keywords: ["review", "评审", "campaign", "risk"],
  domain_tags: ["review", "risk"],
  object_types: ["campaign"]
};

const brainstormTemplate = loadMeetingTypeTemplate("brainstorm");

test("06 Meeting Type registers, recommends, resolves, and generates runtime blueprint", () => {
  const service = new MeetingTypeService({
    trace: new TraceReplayAudit(),
    templates: [reviewTemplate, brainstormTemplate]
  });

  const result = service.instantiateMeetingType({
    meeting_id: "meeting_test",
    user_input: {
      user_goal: "评审 campaign launch plan and identify risk",
      raw_text: "Need a review meeting for campaign risk.",
      explicit_meeting_type: "review",
      expected_output: "risk list",
      object_type: "campaign"
    },
    system_input: {
      available_templates: ["template_review_test", "template_brainstorm_full_flow"],
      runtime_capabilities: {
        supports_turn_mode: true,
        supports_hybrid_meeting: true,
        supports_dynamic_participant: false
      }
    },
    trace_context: testTraceContext
  });

  assert.equal(result.ok, true);
  assert.equal(result.recommendation.primary_meeting_type, "review");
  assert.equal(result.resolved_template.stage_blueprints.length, 2);
  assert.equal(result.runtime_blueprint.meeting_type_template.meeting_type, "review");
  assert.equal(result.runtime_blueprint.controller_directives.create_meeting_instance, true);
  assert.equal(result.state_patch_proposal.operations[0].path, "/runtime/meeting_type");
  assert.equal(result.memory_write_proposal.records[0].record_type, "type_recommendation");
});

test("06 Meeting Type blocks invalid templates", () => {
  const service = new MeetingTypeService();
  const result = service.registerMeetingTypeTemplate({
    template: {
      template_id: "template_invalid"
    }
  });

  assert.equal(result.ok, false);
  assert.equal(result.runtime_decision, "blocked");
  assert.ok(result.errors.includes("meeting_type is required"));
});

test("06 Meeting Type blocks unsafe type changes after completed stages", () => {
  const service = new MeetingTypeService({ templates: [reviewTemplate] });
  const result = service.validateTypeChange({
    meeting_id: "meeting_test",
    requested_meeting_type: "review",
    current_state: {
      completed_stage_ids: ["stage_review"]
    }
  });

  assert.equal(result.ok, false);
  assert.equal(result.type_change_decision.decision, "blocked");
  assert.equal(result.type_change_decision.requires_rebuild, true);
});
