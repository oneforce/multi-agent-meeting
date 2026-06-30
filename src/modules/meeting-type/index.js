import { RuntimeModuleBase } from "../../core/module-base.js";
import { arrayify, deepClone, hashObject, nowIso } from "../../core/object.js";

const DEFAULT_CONFIG = {
  confidence_thresholds: {
    high: 0.85,
    medium: 0.65,
    low: 0.45
  },
  allow_hybrid_type: true,
  max_alternative_types: 3,
  max_auxiliary_types: 4,
  fallback_type: "general_roundtable_discussion",
  require_template_version: true
};

export class MeetingTypeService extends RuntimeModuleBase {
  constructor({ trace, idFactory, clock, config = {}, templates = [] } = {}) {
    super({ moduleName: "MeetingTypeService", trace, idPrefix: "meeting_type", idFactory, clock });
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      confidence_thresholds: {
        ...DEFAULT_CONFIG.confidence_thresholds,
        ...(config.confidence_thresholds ?? {})
      }
    };
    this.templates = new Map();
    for (const template of templates) {
      const result = this.registerMeetingTypeTemplate({ template });
      if (!result.ok) {
        throw new Error(`Invalid meeting type template: ${result.errors.join("; ")}`);
      }
    }
  }

  registerMeetingTypeTemplate({ template, source = "runtime_config", trace_context } = {}) {
    const normalized = this.normalizeTemplate(template);
    const validation = this.validateTemplate(normalized);
    if (!validation.valid) {
      const trace_record = this.traceRecord({
        meeting_type: normalized?.meeting_type,
        record_type: "meeting_type.template_invalid",
        phase: "template_register",
        decision: "rejected",
        status: "rejected",
        input_refs: { template_id: normalized?.template_id },
        errors: validation.errors,
        warnings: validation.warnings,
        trace_context
      });
      return this.result({
        ok: false,
        decision: "blocked",
        instruction: "block",
        reason: "template_schema_invalid",
        errors: validation.errors,
        warnings: validation.warnings,
        trace_record
      });
    }

    this.templates.set(normalized.template_id, deepClone(normalized));
    const trace_record = this.traceRecord({
      meeting_type: normalized.meeting_type,
      record_type: "meeting_type.template_registered",
      phase: "template_register",
      input_refs: { source },
      output_refs: { template_id: normalized.template_id, template_hash: normalized.template_hash },
      payload: {
        meeting_category: normalized.meeting_category,
        meeting_variant: normalized.meeting_variant,
        stage_count: normalized.stage_templates.length
      },
      trace_context
    });

    return this.result({
      decision: "registered",
      reason: "meeting_type_template_registered",
      normalized_object: normalized,
      meeting_type_template: normalized,
      template_ref: normalized.template_id,
      audit_result: validation,
      trace_record,
      event: {
        event_type: "MEETING_TYPE_TEMPLATE_REGISTERED",
        payload: {
          template_id: normalized.template_id,
          meeting_type: normalized.meeting_type
        }
      }
    });
  }

  validateTemplate(template = {}) {
    const errors = [];
    const warnings = [];
    if (!template || typeof template !== "object") errors.push("template must be an object");
    if (!template.template_id) errors.push("template_id is required");
    if (!template.meeting_type) errors.push("meeting_type is required");
    if (this.config.require_template_version && !template.template_version) warnings.push("template_version defaulted to 1.0.0");
    if (!arrayify(template.stage_templates).length) errors.push("stage_templates must include at least one stage");
    if (!template.default_output_contract && !template.output_contract) warnings.push("default_output_contract is recommended");

    for (const [index, stage] of arrayify(template.stage_templates).entries()) {
      if (!stage.stage_id && !stage.id) errors.push(`stage_templates[${index}].stage_id is required`);
      if (!stage.completion_criteria && !stage.completion) {
        warnings.push(`stage_templates[${index}] has no completion_criteria`);
      }
    }

    return {
      valid: errors.length === 0,
      status: errors.length ? "failed" : warnings.length ? "passed_with_warning" : "passed",
      errors,
      warnings
    };
  }

  parseIntent({ user_input = {}, context_input = {} } = {}) {
    const raw_text = [
      user_input.user_goal,
      user_input.raw_text,
      user_input.expected_output,
      ...arrayify(user_input.constraints)
    ].filter(Boolean).join(" ");
    const lowered = raw_text.toLowerCase();
    const detected_domain_tags = [
      ["risk", ["risk", "风险", "red team", "红队"]],
      ["decision", ["decision", "决策", "go/no-go", "取舍"]],
      ["review", ["review", "评审", "评价", "审查"]],
      ["brainstorm", ["brainstorm", "头脑风暴", "创意", "发散"]],
      ["story", ["novel", "story", "剧情", "小说", "角色"]]
    ].filter(([, keywords]) => keywords.some((keyword) => lowered.includes(keyword.toLowerCase())))
      .map(([tag]) => tag);

    return {
      intent_id: this.idFactory("intent"),
      user_goal: user_input.user_goal ?? "",
      raw_text: user_input.raw_text ?? "",
      explicit_meeting_type: user_input.explicit_meeting_type ?? null,
      expected_output: user_input.expected_output ?? null,
      constraints: arrayify(user_input.constraints),
      provided_material_refs: arrayify(user_input.provided_material_refs),
      detected_object_type: user_input.object_type ?? context_input.object_type ?? null,
      detected_domain_tags,
      detected_constraints: arrayify(user_input.constraints),
      detected_output_need: user_input.expected_output ?? null,
      raw_text_compact: lowered
    };
  }

  recommendMeetingType({ meeting_id = null, user_input = {}, context_input = {}, system_input = {}, trace_context } = {}) {
    const intent_profile = this.parseIntent({ user_input, context_input });
    const availableTemplateIds = arrayify(system_input.available_templates);
    const candidates = this.getAvailableTemplates(availableTemplateIds);
    const missing_inputs = [];
    if (!intent_profile.user_goal && !intent_profile.raw_text) missing_inputs.push("user_goal_or_raw_text");
    if (!candidates.length) missing_inputs.push("available_templates");

    if (!candidates.length) {
      const trace_record = this.traceRecord({
        meeting_id,
        record_type: "meeting_type.recommend_failed",
        phase: "recommendation",
        decision: "failed",
        status: "rejected",
        errors: ["NO_TEMPLATE_MATCH"],
        trace_context
      });
      return this.result({
        ok: false,
        decision: "failed",
        instruction: "block",
        reason: "no_template_match",
        errors: ["NO_TEMPLATE_MATCH"],
        intent_profile,
        trace_record
      });
    }

    const scored = candidates
      .map((template) => this.scoreTemplate({ template, intent_profile }))
      .sort((a, b) => b.confidence - a.confidence || a.template.template_id.localeCompare(b.template.template_id));

    const primary = scored[0];
    const alternatives = scored.slice(1, this.config.max_alternative_types + 1).map((item) => ({
      type: item.template.meeting_type,
      template_id: item.template.template_id,
      confidence: item.confidence,
      reason: item.reasons
    }));
    const auxiliary = this.config.allow_hybrid_type
      ? scored.slice(1)
        .filter((item) => item.confidence >= this.config.confidence_thresholds.low)
        .slice(0, this.config.max_auxiliary_types)
        .map((item) => ({
          type: item.template.meeting_type,
          template_id: item.template.template_id,
          role: this.inferAuxiliaryRole(item.template),
          injection_points: arrayify(item.template.auxiliary_injection_points ?? ["stage_blueprint"])
        }))
      : [];

    const confidence = primary.confidence;
    const status = missing_inputs.length
      ? "partial"
      : confidence < this.config.confidence_thresholds.low
        ? "degraded"
        : "success";
    const recommendation = {
      recommendation_id: this.idFactory("recommendation"),
      meeting_id,
      status,
      primary_meeting_type: primary.template.meeting_type,
      meeting_category: primary.template.meeting_category,
      meeting_variant: primary.template.meeting_variant ?? null,
      template_id: primary.template.template_id,
      alternative_meeting_types: alternatives,
      auxiliary_meeting_types: auxiliary,
      confidence,
      user_visible_reason: primary.reasons,
      internal_reason: [
        `matched_template=${primary.template.template_id}`,
        `score=${confidence}`,
        ...primary.debug
      ],
      missing_inputs,
      recommendation_method: "deterministic_rule_scoring",
      created_at: nowIso(this.clock)
    };

    const trace_record = this.traceRecord({
      meeting_id,
      meeting_type: recommendation.primary_meeting_type,
      record_type: "meeting_type.recommended",
      phase: "recommendation",
      decision: status,
      status: status === "success" || status === "partial" ? "accepted" : "degraded",
      input_refs: { intent_id: intent_profile.intent_id },
      output_refs: { recommendation_id: recommendation.recommendation_id, template_id: recommendation.template_id },
      payload: {
        confidence,
        alternatives: alternatives.map((item) => item.type),
        missing_inputs
      },
      trace_context
    });

    return this.result({
      decision: status,
      reason: "meeting_type_recommended",
      normalized_object: recommendation,
      recommendation,
      intent_profile,
      trace_record,
      event: {
        event_type: status === "degraded" ? "MEETING_TYPE_DEGRADED" : "MEETING_TYPE_RECOMMENDED",
        payload: {
          primary_type: recommendation.primary_meeting_type,
          confidence,
          reasons: recommendation.user_visible_reason,
          degraded_level: status === "success" ? "none" : status
        }
      },
      user_visible_summary: `${recommendation.primary_meeting_type} recommended with confidence ${confidence}.`
    });
  }

  resolveMeetingType({ meeting_id = null, recommendation, meeting_type, template_id, instance_input = {}, trace_context } = {}) {
    const selected = this.findTemplate({ recommendation, meeting_type, template_id });
    if (!selected) {
      const trace_record = this.traceRecord({
        meeting_id,
        meeting_type,
        record_type: "meeting_type.resolve_failed",
        phase: "template_resolution",
        decision: "failed",
        status: "rejected",
        errors: ["NO_TEMPLATE_MATCH"],
        trace_context
      });
      return this.result({
        ok: false,
        decision: "failed",
        instruction: "block",
        reason: "no_template_match",
        errors: ["NO_TEMPLATE_MATCH"],
        trace_record
      });
    }

    const validation = this.validateTemplate(selected);
    if (!validation.valid) {
      return this.result({
        ok: false,
        decision: "blocked",
        instruction: "block",
        reason: "template_schema_invalid",
        errors: validation.errors,
        warnings: validation.warnings,
        audit_result: validation
      });
    }

    const stage_blueprints = selected.stage_templates.map((stage, index) => this.buildStageBlueprint(stage, selected, index));
    const resolved_template = {
      resolved_template_id: this.idFactory("resolved_template"),
      meeting_id,
      template_id: selected.template_id,
      template_version: selected.template_version,
      meeting_category: selected.meeting_category,
      meeting_type: selected.meeting_type,
      meeting_variant: selected.meeting_variant ?? null,
      goal: instance_input.goal ?? selected.goal,
      stage_blueprints,
      agent_requirements: this.buildAgentRequirements(stage_blueprints),
      skill_requirements: this.buildSkillRequirements(stage_blueprints),
      output_contract: selected.output_contract ?? selected.default_output_contract ?? {},
      meeting_type_template: this.toRuntimeMeetingTypeTemplate(selected, stage_blueprints, instance_input),
      resolved_at: nowIso(this.clock)
    };
    resolved_template.resolved_template_hash = hashObject(resolved_template);
    this.save(resolved_template.resolved_template_id, resolved_template);

    const trace_record = this.traceRecord({
      meeting_id,
      meeting_type: selected.meeting_type,
      record_type: "meeting_type.resolved",
      phase: "template_resolution",
      input_refs: {
        recommendation_id: recommendation?.recommendation_id,
        template_id: selected.template_id
      },
      output_refs: {
        resolved_template_id: resolved_template.resolved_template_id,
        resolved_template_hash: resolved_template.resolved_template_hash
      },
      payload: {
        stage_blueprint_count: stage_blueprints.length,
        agent_requirement_count: resolved_template.agent_requirements.length
      },
      trace_context
    });

    return this.result({
      decision: "resolved",
      reason: "meeting_type_template_resolved",
      normalized_object: resolved_template,
      resolved_template,
      stage_blueprints,
      trace_record,
      audit_result: validation,
      event: {
        event_type: "MEETING_TYPE_RESOLVED",
        payload: {
          primary_type: selected.meeting_type,
          affected_stages: stage_blueprints.map((stage) => stage.stage_id)
        }
      }
    });
  }

  generateRuntimeBlueprint({ meeting_id = null, resolved_template, recommendation, trace_context } = {}) {
    if (!resolved_template?.meeting_type_template) {
      return this.result({
        ok: false,
        decision: "blocked",
        instruction: "block",
        reason: "resolved_template_required",
        errors: ["resolved_template.meeting_type_template is required"]
      });
    }

    const blueprint = {
      blueprint_id: this.idFactory("blueprint"),
      meeting_id,
      meeting_type: resolved_template.meeting_type,
      meeting_category: resolved_template.meeting_category,
      meeting_variant: resolved_template.meeting_variant,
      template_id: resolved_template.template_id,
      template_version: resolved_template.template_version,
      meeting_type_template: deepClone(resolved_template.meeting_type_template),
      stage_blueprints: deepClone(resolved_template.stage_blueprints),
      agent_requirements: deepClone(resolved_template.agent_requirements),
      skill_requirements: deepClone(resolved_template.skill_requirements),
      output_contract: deepClone(resolved_template.output_contract),
      controller_directives: {
        create_meeting_instance: true,
        use_template_id: resolved_template.template_id,
        initialize_stages: true,
        require_user_confirmation: recommendation?.status === "partial",
        degraded_execution_allowed: recommendation?.status === "partial" || recommendation?.status === "degraded",
        recommended_next_event: "MEETING_CREATE_REQUESTED"
      },
      state_patch_proposal: {
        patch_id: this.idFactory("meeting_type_patch"),
        patch_type: "meeting_type_resolution",
        action_ref: "meeting_type_resolve",
        base_version: 0,
        operations: [{
          op: "replace",
          path: "/runtime/meeting_type",
          value: {
            meeting_type: resolved_template.meeting_type,
            template_id: resolved_template.template_id,
            resolved_template_id: resolved_template.resolved_template_id
          }
        }],
        source: { type: "runtime", module: "MeetingTypeService" },
        required_capabilities: ["state.transaction.commit", "state.write.runtime"]
      },
      memory_write_proposal: {
        records: [{
          record_type: "type_recommendation",
          content: {
            recommendation_id: recommendation?.recommendation_id,
            meeting_type: resolved_template.meeting_type,
            template_id: resolved_template.template_id
          },
          visibility: "internal"
        }, {
          record_type: "template_usage",
          content: {
            template_id: resolved_template.template_id,
            template_version: resolved_template.template_version
          },
          visibility: "internal"
        }]
      },
      created_at: nowIso(this.clock)
    };
    blueprint.blueprint_hash = hashObject(blueprint);

    const trace_record = this.traceRecord({
      meeting_id,
      meeting_type: blueprint.meeting_type,
      record_type: "meeting_type.blueprint_generated",
      phase: "runtime_blueprint",
      input_refs: {
        recommendation_id: recommendation?.recommendation_id,
        resolved_template_id: resolved_template.resolved_template_id
      },
      output_refs: {
        blueprint_id: blueprint.blueprint_id,
        blueprint_hash: blueprint.blueprint_hash
      },
      payload: {
        stage_count: blueprint.stage_blueprints.length
      },
      trace_context
    });

    return this.result({
      decision: "blueprint_generated",
      reason: "runtime_blueprint_generated",
      normalized_object: blueprint,
      runtime_blueprint: blueprint,
      controller_directives: blueprint.controller_directives,
      state_patch_proposal: blueprint.state_patch_proposal,
      memory_write_proposal: blueprint.memory_write_proposal,
      trace_record
    });
  }

  instantiateMeetingType({ meeting_id = null, user_input = {}, context_input = {}, system_input = {}, instance_input = {}, trace_context } = {}) {
    const recommendationResult = this.recommendMeetingType({
      meeting_id,
      user_input,
      context_input,
      system_input,
      trace_context
    });
    if (!recommendationResult.ok) return recommendationResult;

    const resolveResult = this.resolveMeetingType({
      meeting_id,
      recommendation: recommendationResult.recommendation,
      instance_input,
      trace_context
    });
    if (!resolveResult.ok) return resolveResult;

    const blueprintResult = this.generateRuntimeBlueprint({
      meeting_id,
      resolved_template: resolveResult.resolved_template,
      recommendation: recommendationResult.recommendation,
      trace_context
    });

    const output = {
      request_id: this.idFactory("request"),
      meeting_id,
      status: recommendationResult.recommendation.status,
      recommendation: recommendationResult.recommendation,
      resolved_template: resolveResult.resolved_template,
      runtime_blueprint: blueprintResult.runtime_blueprint,
      controller_directives: blueprintResult.controller_directives,
      state_patch_proposal: blueprintResult.state_patch_proposal,
      memory_write_proposal: blueprintResult.memory_write_proposal
    };

    const trace_record = this.traceRecord({
      meeting_id,
      meeting_type: output.recommendation.primary_meeting_type,
      record_type: "meeting_type.instantiated",
      phase: "instantiate",
      input_refs: { recommendation_id: output.recommendation.recommendation_id },
      output_refs: {
        resolved_template_id: output.resolved_template.resolved_template_id,
        blueprint_id: output.runtime_blueprint.blueprint_id
      },
      payload: {
        status: output.status
      },
      trace_context
    });

    return this.result({
      decision: output.status,
      reason: "meeting_type_instantiated",
      normalized_object: output,
      meeting_type_result: {
        result_id: this.idFactory("result"),
        status: output.status,
        primary_type: output.recommendation.primary_meeting_type,
        resolved_template_id: output.resolved_template.resolved_template_id,
        stage_blueprint_count: output.resolved_template.stage_blueprints.length,
        confidence: output.recommendation.confidence,
        is_hybrid: output.recommendation.auxiliary_meeting_types.length > 0,
        degraded_reasons: output.recommendation.missing_inputs,
        next_action: {
          action_type: output.status === "partial" ? "ask_for_missing_input" : "create_meeting",
          payload: {
            template_id: output.resolved_template.template_id
          }
        }
      },
      ...output,
      trace_record
    });
  }

  validateTypeChange({ meeting_id = null, current_state = {}, requested_meeting_type, preserve_completed_stages = true, trace_context } = {}) {
    const completed = arrayify(current_state.completed_stage_ids);
    const targetTemplate = [...this.templates.values()].find((template) => template.meeting_type === requested_meeting_type);
    const errors = [];
    if (!requested_meeting_type) errors.push("requested_meeting_type is required");
    if (!targetTemplate) errors.push("requested meeting type is not registered");
    if (preserve_completed_stages && completed.length) errors.push("cannot change meeting type after completed stages without rebuilding");

    const decision = errors.length ? "blocked" : "allowed";
    const change_decision = {
      meeting_id,
      requested_meeting_type,
      decision,
      requires_rebuild: completed.length > 0,
      affected_stage_ids: completed,
      errors
    };
    const trace_record = this.traceRecord({
      meeting_id,
      meeting_type: requested_meeting_type,
      record_type: "meeting_type.change_validated",
      phase: "type_change",
      decision,
      status: errors.length ? "rejected" : "accepted",
      payload: change_decision,
      errors,
      trace_context
    });

    return this.result({
      ok: errors.length === 0,
      decision,
      instruction: errors.length ? "block" : "continue",
      reason: errors.length ? "meeting_type_change_blocked" : "meeting_type_change_allowed",
      normalized_object: change_decision,
      type_change_decision: change_decision,
      errors,
      trace_record
    });
  }

  getAvailableTemplates(availableTemplateIds = []) {
    const templates = [...this.templates.values()];
    if (!availableTemplateIds.length) return templates.map(deepClone);
    const available = new Set(availableTemplateIds);
    return templates.filter((template) => available.has(template.template_id) || available.has(template.meeting_type)).map(deepClone);
  }

  findTemplate({ recommendation, meeting_type, template_id } = {}) {
    const selectedTemplateId = template_id ?? recommendation?.template_id;
    if (selectedTemplateId && this.templates.has(selectedTemplateId)) return deepClone(this.templates.get(selectedTemplateId));
    const selectedType = meeting_type ?? recommendation?.primary_meeting_type;
    return deepClone([...this.templates.values()].find((template) => template.meeting_type === selectedType));
  }

  normalizeTemplate(template = {}) {
    const normalized = {
      ...deepClone(template),
      template_id: template.template_id ?? template.id,
      template_version: template.template_version ?? template.version ?? "1.0.0",
      meeting_category: template.meeting_category ?? template.category ?? "general",
      meeting_type: template.meeting_type ?? template.type,
      meeting_variant: template.meeting_variant ?? template.variant ?? null,
      stage_templates: arrayify(template.stage_templates ?? template.stages),
      default_output_contract: template.default_output_contract ?? template.output_contract ?? {},
      protocol: template.protocol ?? {},
      state: template.state ?? {},
      keywords: arrayify(template.keywords ?? template.applicability?.keywords),
      domain_tags: arrayify(template.domain_tags ?? template.applicability?.domain_tags),
      object_types: arrayify(template.object_types ?? template.applicability?.object_types)
    };
    normalized.template_hash = hashObject({ ...normalized, template_hash: undefined });
    return normalized;
  }

  scoreTemplate({ template, intent_profile }) {
    const haystack = [
      intent_profile.raw_text_compact,
      intent_profile.explicit_meeting_type,
      intent_profile.detected_object_type,
      ...intent_profile.detected_domain_tags,
      ...intent_profile.constraints
    ].filter(Boolean).join(" ").toLowerCase();
    let score = 0.2;
    const reasons = [];
    const debug = [];

    if (intent_profile.explicit_meeting_type) {
      if (intent_profile.explicit_meeting_type === template.meeting_type || intent_profile.explicit_meeting_type === template.template_id) {
        score += 0.65;
        reasons.push(`用户明确指定 ${template.meeting_type}`);
        debug.push("explicit_type_match");
      } else {
        score -= 0.1;
        debug.push("explicit_type_mismatch");
      }
    }

    for (const token of [template.meeting_type, template.meeting_category, template.meeting_variant].filter(Boolean)) {
      if (haystack.includes(String(token).toLowerCase())) {
        score += 0.18;
        reasons.push(`目标文本匹配 ${token}`);
        debug.push(`name_match:${token}`);
      }
    }

    const keywordMatches = arrayify(template.keywords).filter((keyword) => haystack.includes(String(keyword).toLowerCase()));
    if (keywordMatches.length) {
      score += Math.min(0.3, keywordMatches.length * 0.1);
      reasons.push(`命中关键词：${keywordMatches.join(", ")}`);
      debug.push(`keyword_matches:${keywordMatches.length}`);
    }

    const domainMatches = arrayify(template.domain_tags).filter((tag) => intent_profile.detected_domain_tags.includes(tag));
    if (domainMatches.length) {
      score += Math.min(0.2, domainMatches.length * 0.1);
      reasons.push(`匹配领域标签：${domainMatches.join(", ")}`);
      debug.push(`domain_matches:${domainMatches.length}`);
    }

    const objectMatches = arrayify(template.object_types).filter((type) => type === intent_profile.detected_object_type);
    if (objectMatches.length) {
      score += 0.12;
      reasons.push(`匹配任务对象：${objectMatches.join(", ")}`);
      debug.push("object_type_match");
    }

    if (!reasons.length) reasons.push(`使用可用模板 ${template.meeting_type}`);
    return {
      template,
      confidence: Number(Math.max(0.05, Math.min(0.99, score)).toFixed(2)),
      reasons,
      debug
    };
  }

  inferAuxiliaryRole(template) {
    const type = `${template.meeting_type} ${template.meeting_category} ${arrayify(template.domain_tags).join(" ")}`.toLowerCase();
    if (type.includes("risk") || type.includes("red")) return "risk_injection";
    if (type.includes("review") || type.includes("evaluation")) return "evaluation_injection";
    if (type.includes("context") || type.includes("story")) return "context_injection";
    return "output_injection";
  }

  buildStageBlueprint(stage, template, index) {
    const stage_id = stage.stage_id ?? stage.id ?? `stage_${index + 1}`;
    return {
      stage_id,
      stage_name: stage.stage_name ?? stage.name ?? stage.goal ?? stage_id,
      stage_mode: stage.stage_mode ?? stage.mode ?? stage.stage_type ?? "normal",
      stage_type: stage.stage_type ?? stage.mode ?? "normal",
      stage_goal: stage.stage_goal ?? stage.goal ?? template.goal,
      required_inputs: arrayify(stage.required_inputs ?? stage.input_contract?.required),
      required_agents: arrayify(stage.required_agents),
      required_skills: arrayify(stage.required_skills ?? stage.skills),
      completion_criteria: stage.completion_criteria ?? stage.completion ?? { type: "all_agents_invoked" },
      output_contract: stage.output_contract ?? template.default_output_contract ?? {},
      turn_policy: stage.turn_policy ?? stage.turn_manifest,
      visibility_rule: stage.visibility_rule ?? template.visibility_rule ?? {},
      context_budget: stage.context_budget ?? template.context_budget ?? { max_items: 50 },
      gates: arrayify(stage.gates ?? stage.quality_gates ?? ["stage_start", "agent_output", "stage_output"])
    };
  }

  buildAgentRequirements(stage_blueprints) {
    const byAgent = new Map();
    for (const stage of stage_blueprints) {
      for (const agent_id of stage.required_agents) {
        const current = byAgent.get(agent_id) ?? {
          agent_id,
          role_type: agent_id.includes("supervisor") || agent_id.includes("controller") ? "service" : "participant",
          stage_ids: [],
          required_capabilities: ["agent.invoke"]
        };
        current.stage_ids.push(stage.stage_id);
        byAgent.set(agent_id, current);
      }
    }
    return [...byAgent.values()];
  }

  buildSkillRequirements(stage_blueprints) {
    const skills = [];
    for (const stage of stage_blueprints) {
      for (const skill_id of stage.required_skills) {
        skills.push({
          skill_id,
          stage_id: stage.stage_id,
          required: true
        });
      }
    }
    return skills;
  }

  toRuntimeMeetingTypeTemplate(template, stage_blueprints, instance_input = {}) {
    return {
      template_id: template.template_id,
      template_version: template.template_version,
      meeting_category: template.meeting_category,
      meeting_type: template.meeting_type,
      meeting_variant: template.meeting_variant,
      goal: instance_input.goal ?? template.goal,
      default_output_contract: template.default_output_contract ?? template.output_contract ?? {},
      protocol: template.protocol ?? {},
      state: template.state ?? {},
      context: template.context ?? {},
      memory: template.memory ?? {},
      quality: template.quality ?? {},
      artifacts: template.artifacts ?? {},
      trace_policy: template.trace_policy ?? {},
      stage_templates: stage_blueprints.map((stage) => ({
        stage_id: stage.stage_id,
        stage_type: stage.stage_type,
        goal: stage.stage_goal,
        required_inputs: stage.required_inputs,
        required_agents: stage.required_agents,
        agent_slots: stage.agent_slots ?? [],
        skills: stage.required_skills,
        completion_criteria: stage.completion_criteria,
        output_contract: stage.output_contract,
        turn_policy: stage.turn_policy,
        visibility_rule: stage.visibility_rule,
        context_budget: stage.context_budget,
        gates: stage.gates
      }))
    };
  }
}
