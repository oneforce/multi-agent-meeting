import { createIdFactory } from "../../core/id.js";
import { arrayify, deepClone, hashObject, nowIso } from "../../core/object.js";
import { runtimeInstruction } from "../../core/result.js";
import { TraceReplayAudit } from "../trace/index.js";

export class RuntimeManifestCompiler {
  constructor({ trace = new TraceReplayAudit(), idFactory = createIdFactory("manifest"), clock } = {}) {
    this.trace = trace;
    this.idFactory = idFactory;
    this.clock = clock;
  }

  compileRuntimeManifest(request = {}) {
    const errors = [];
    const warnings = [];
    if (!request.meeting_id) errors.push("meeting_id is required");
    if (!request.meeting_type) errors.push("meeting_type is required");
    if (!request.meeting_type_template) errors.push("meeting_type_template is required");
    if (!request.permission_snapshot) errors.push("permission_snapshot is required");

    const template = request.meeting_type_template ?? {};
    const overrides = normalizeInstanceOverrides(request.instance_overrides ?? request.meeting_instance ?? {});
    const stage_templates = overrides.stage_templates ?? template.stage_templates ?? template.stages ?? [];
    const registry = request.registry_snapshots ?? {};

    const stage_manifests = stage_templates.map((stage, index) => this.compileStageManifest(stage, {
      index,
      template,
      registry,
      overrides
    }));

    for (const stage of stage_manifests) {
      const stageValidation = this.validateStageManifest(stage);
      errors.push(...stageValidation.errors);
      warnings.push(...stageValidation.warnings);
    }

    const protocol_manifest = this.compileProtocolManifest(template.protocol ?? request.protocol_config ?? {});
    const permission_manifest = this.compilePermissionManifest(request.permission_snapshot ?? {}, registry.capability_registry ?? {});
    const state_manifest = this.compileStateManifest(template.state ?? request.state_schema ?? {});
    const trace_compile = this.trace.compileTraceContract({
      meeting_type: request.meeting_type,
      trace_policy: template.trace_policy ?? request.trace_policy ?? {},
      runtime_manifest: {
        meeting_contract: { meeting_id: request.meeting_id, meeting_type: request.meeting_type }
      }
    });

    const draft = {
      manifest_id: this.idFactory("manifest"),
      manifest_version: request.manifest_version ?? "1.0.0",
      meeting_contract: {
        meeting_id: request.meeting_id,
        meeting_type: request.meeting_type,
        goal: overrides.goal ?? template.goal,
        stage_order: stage_manifests.map((stage) => stage.stage_id)
      },
      stage_manifests,
      protocol_manifest,
      permission_manifest,
      context_manifest: this.compileContextManifest(template.context ?? request.context_policy ?? {}),
      state_manifest,
      memory_manifest: this.compileMemoryManifest(template.memory ?? request.memory_config ?? {}),
      gate_manifest: this.compileGateManifest(template.quality ?? request.quality_policy ?? {}, stage_manifests),
      artifact_manifest: this.compileArtifactManifest(template.artifacts ?? request.artifact_schema ?? {}),
      trace_manifest: trace_compile.trace_contract,
      compile_report: undefined,
      status: "draft",
      compiled_at: nowIso(this.clock)
    };
    draft.manifest_hash = hashObject({ ...draft, compile_report: undefined, status: undefined });

    const validation_report = this.validateRuntimeManifest(draft);
    errors.push(...validation_report.errors);
    warnings.push(...validation_report.warnings);

    const runtime_decision = errors.length
      ? "blocked"
      : warnings.length
        ? "compiled_with_warning"
        : "compiled";
    draft.status = errors.length ? "blocked" : "frozen";
    draft.compile_report = {
      report_id: this.idFactory("compile_report"),
      status: runtime_decision,
      errors,
      warnings,
      checked: [
        "meeting_template",
        "stage_contracts",
        "turn_policy",
        "agent_invocation",
        "protocol_mapping",
        "permission",
        "context",
        "state",
        "quality_gate",
        "trace"
      ],
      generated_at: nowIso(this.clock)
    };

    const trace_record = this.trace.recordRuntimeFact({
      meeting_id: request.meeting_id,
      meeting_type: request.meeting_type,
      record_type: errors.length ? "manifest.compile_failed" : "manifest.compiled",
      module: "RuntimeManifestCompiler",
      phase: "manifest_compile",
      input_refs: {
        template_ref: template.template_id,
        permission_snapshot_ref: request.permission_snapshot?.snapshot_id
      },
      output_refs: {
        manifest_id: draft.manifest_id,
        manifest_hash: draft.manifest_hash
      },
      decision: runtime_decision,
      status: errors.length ? "rejected" : "accepted",
      errors,
      warnings,
      trace_context: request.trace_context
    });

    return {
      ok: errors.length === 0,
      runtime_decision,
      controller_instruction: runtimeInstruction(errors.length ? "block" : "start_meeting", errors.length ? "manifest_compile_failed" : "manifest_compiled", {
        manifest_id: draft.manifest_id
      }),
      runtime_manifest: draft,
      normalized_object: draft,
      event: {
        event_type: errors.length ? "manifest.compile_failed" : "manifest.compiled",
        manifest_id: draft.manifest_id
      },
      state_patch_proposal: {
        patch_id: this.idFactory("manifest_patch"),
        patch_type: "manifest_ref_update",
        action_ref: "runtime_manifest_compile",
        base_version: request.current_state_version ?? 0,
        operations: [{
          op: "replace",
          path: "/runtime/manifest_ref",
          value: {
            manifest_id: draft.manifest_id,
            manifest_hash: draft.manifest_hash,
            status: draft.status
          }
        }],
        source: { type: "runtime", module: "RuntimeManifestCompiler" },
        required_capabilities: ["state.transaction.commit", "state.write.runtime"]
      },
      trace_record,
      audit_result: validation_report,
      user_visible_summary: errors.length ? `Runtime Manifest blocked: ${errors.join("; ")}` : "Runtime Manifest compiled."
    };
  }

  compileStageManifest(stage = {}, { index = 0, template = {}, registry = {}, overrides = {} } = {}) {
    const stage_id = stage.stage_id ?? stage.id ?? `stage_${index + 1}`;
    const mode = stage.mode ?? stage.stage_type ?? "normal";
    const agent_ids = overrides.stage_agents?.[stage_id]
      ?? stage.agent_ids
      ?? stage.agents
      ?? template.default_agents
      ?? [];
    return {
      stage_id,
      stage_index: index,
      stage_type: mode,
      stage_goal: stage.goal ?? stage.stage_goal ?? template.goal,
      stage_contract: {
        required_inputs: stage.required_inputs ?? stage.input_contract?.required ?? [],
        allow_partial: stage.allow_partial ?? false,
        output_contract: stage.output_contract ?? template.default_output_contract ?? {
          allowed_output_types: ["speech", "claim", "proposal", "risk_claim", "action_intent"],
          required_fields: {}
        },
        completion_criteria: stage.completion_criteria ?? stage.completion ?? { type: "all_agents_invoked" },
        failure_policy: stage.failure_policy ?? { missing_input: "block", gate_failed: "degrade_or_repair" }
      },
      turn_manifest: mode === "turn_mode" ? this.compileTurnManifest(stage.turn_policy ?? stage.turn_manifest ?? {}) : undefined,
      invocation_manifest: this.compileInvocationManifest(agent_ids, registry.agent_registry ?? registry.agents ?? {}, stage),
      context_manifest: {
        visibility_rule: stage.visibility_rule ?? template.visibility_rule ?? {},
        budget: stage.context_budget ?? template.context_budget ?? { max_items: 50 },
        forbidden_scopes: stage.forbidden_scopes ?? []
      },
      gate_manifest: {
        gates: stage.gates ?? stage.quality_gates ?? ["stage_start", "agent_output", "stage_output"],
        failure_strategy: stage.gate_failure_strategy ?? "degrade_or_repair"
      },
      output_contract: stage.output_contract ?? template.default_output_contract ?? {},
      memory_manifest: {
        commit_on_stage_complete: stage.commit_memory ?? true
      },
      status: "compiled"
    };
  }

  compileTurnManifest(turn_policy = {}) {
    return {
      max_turns: turn_policy.max_turns ?? 1,
      stop_condition: turn_policy.stop_condition ?? (turn_policy.max_turns ? "max_turns_reached" : undefined),
      convergence_strategy: turn_policy.convergence_strategy ?? "bounded_rounds",
      per_turn_output_contract: turn_policy.per_turn_output_contract ?? {}
    };
  }

  compileInvocationManifest(agent_ids = [], agent_registry = {}, stage = {}) {
    const agents = arrayify(agent_ids).map((agent_id) => {
      const profile = agent_registry[agent_id] ?? {};
      return {
        agent_id,
        role_type: profile.role_type ?? profile.type ?? "participant",
        required_capabilities: profile.required_capabilities ?? profile.capabilities ?? ["agent.invoke"],
        output_protocol: stage.output_protocol ?? "agent_output_protocol_v1",
        timeout_ms: profile.timeout_ms ?? stage.timeout_ms ?? 30000
      };
    });
    return {
      strategy: stage.invocation_strategy ?? "sequential",
      agents,
      required_service_capabilities: stage.required_service_capabilities ?? ["normalizer", "trace"]
    };
  }

  compileProtocolManifest(protocol_config = {}) {
    return {
      output_protocol: protocol_config.output_protocol ?? {
        normalizer: "default_normalizer",
        forbidden_direct_state_write: true
      },
      message_schema: protocol_config.message_schema ?? {
        allowed_message_types: ["statement", "claim", "proposal", "risk_claim", "action_intent", "system_notice"]
      },
      message_to_event: protocol_config.message_to_event ?? {
        claim: "claim.made",
        risk_claim: "risk.identified",
        proposal: "proposal.created",
        action_intent: "action.proposed"
      },
      event_to_action: protocol_config.event_to_action ?? {},
      action_to_patch: protocol_config.action_to_patch ?? {
        default_compiler: "deterministic_patch_compiler_v1"
      }
    };
  }

  compilePermissionManifest(permission_snapshot = {}, capability_registry = {}) {
    return {
      snapshot_id: permission_snapshot.snapshot_id ?? this.idFactory("perm_snapshot"),
      allowed: permission_snapshot.allowed ?? [],
      denied: permission_snapshot.denied ?? [],
      actors: permission_snapshot.actors ?? permission_snapshot.agents ?? {},
      roles: permission_snapshot.roles ?? {},
      capability_registry
    };
  }

  compileContextManifest(context_policy = {}) {
    return {
      visibility_rule: context_policy.visibility_rule ?? {},
      budget_rule: context_policy.budget_rule ?? { max_items: 50 },
      refresh_triggers: context_policy.refresh_triggers ?? ["stage_start", "message_routed", "state_committed"],
      forbidden_scopes: context_policy.forbidden_scopes ?? ["system_internal_unless_allowed"]
    };
  }

  compileStateManifest(state_schema = {}) {
    return {
      state_schema,
      allowed_paths: state_schema.allowed_paths ?? [
        "/runtime",
        "/stages",
        "/stage_outputs",
        "/message_index",
        "/decision",
        "/risk",
        "/final_output"
      ],
      forbidden_paths: state_schema.forbidden_paths ?? ["/agent_private"],
      transaction_policy: state_schema.transaction_policy ?? {
        conflict_strategy: "block_on_version_mismatch",
        rollback_policy: "rollback_pending_or_compensate_committed"
      }
    };
  }

  compileMemoryManifest(memory_config = {}) {
    return {
      read_policy: memory_config.read_policy ?? "stage_scoped",
      commit_policy: memory_config.commit_policy ?? "commit_after_state_commit",
      ttl: memory_config.ttl ?? "meeting_lifecycle"
    };
  }

  compileGateManifest(quality_policy = {}, stage_manifests = []) {
    return {
      gates: quality_policy.gates ?? ["stage_start", "agent_output", "message", "patch", "final_output"],
      stage_gate_map: Object.fromEntries(stage_manifests.map((stage) => [stage.stage_id, stage.gate_manifest.gates])),
      failure_strategy: quality_policy.failure_strategy ?? "degrade_or_repair"
    };
  }

  compileArtifactManifest(artifact_schema = {}) {
    return {
      object_types: artifact_schema.object_types ?? ["claim", "evidence", "assumption", "decision", "risk", "candidate"],
      store_large_objects_by_ref: artifact_schema.store_large_objects_by_ref ?? true
    };
  }

  validateStageManifest(stage) {
    const errors = [];
    const warnings = [];
    if (!stage.stage_id) errors.push("stage_id is required");
    if (!stage.stage_goal) warnings.push(`${stage.stage_id} has no stage_goal`);
    if (!stage.stage_contract?.completion_criteria) errors.push(`${stage.stage_id} missing completion_criteria`);
    if (!stage.output_contract && !stage.stage_contract?.output_contract) errors.push(`${stage.stage_id} missing output_contract`);
    if (!stage.gate_manifest?.gates?.length) errors.push(`${stage.stage_id} missing gate_manifest`);
    if (stage.stage_type === "turn_mode" && !stage.turn_manifest?.max_turns && !stage.turn_manifest?.stop_condition) {
      errors.push(`${stage.stage_id} turn_mode requires max_turns or stop_condition`);
    }
    if (!stage.invocation_manifest?.agents?.length) warnings.push(`${stage.stage_id} has no invocation agents`);
    return { valid: errors.length === 0, errors, warnings };
  }

  validateRuntimeManifest(manifest) {
    const errors = [];
    const warnings = [];
    if (!manifest.stage_manifests?.length) errors.push("runtime manifest must contain at least one stage");
    if (!manifest.protocol_manifest?.message_to_event) errors.push("protocol_manifest.message_to_event is required");
    if (!manifest.state_manifest?.transaction_policy) errors.push("state_manifest.transaction_policy is required");
    if (!manifest.trace_manifest?.record_types?.length) warnings.push("trace_manifest has no record_types");
    return {
      status: errors.length ? "failed" : "passed",
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  applyRuntimeManifestPatch({ current_manifest, runtime_patch_request, completed_stage_ids = [] } = {}) {
    if (!current_manifest) {
      return {
        ok: false,
        runtime_decision: "manifest_patch_rejected",
        controller_instruction: runtimeInstruction("block", "current_manifest_required")
      };
    }
    const patch = runtime_patch_request ?? {};
    const affectedStages = arrayify(patch.affected_stage_ids);
    const completedIntersection = affectedStages.filter((stageId) => completed_stage_ids.includes(stageId));
    if (completedIntersection.length) {
      return {
        ok: false,
        runtime_decision: "manifest_patch_rejected",
        controller_instruction: runtimeInstruction("continue", "manifest_patch_rejected_completed_stage", { completed_stage_ids: completedIntersection })
      };
    }
    const next = deepClone(current_manifest);
    if (patch.add_agent_to_stage) {
      const stage = next.stage_manifests.find((item) => item.stage_id === patch.add_agent_to_stage.stage_id);
      if (!stage) {
        return {
          ok: false,
          runtime_decision: "manifest_patch_rejected",
          controller_instruction: runtimeInstruction("block", "stage_not_found")
        };
      }
      stage.invocation_manifest.agents.push({
        agent_id: patch.add_agent_to_stage.agent_id,
        role_type: patch.add_agent_to_stage.role_type ?? "participant",
        required_capabilities: patch.add_agent_to_stage.required_capabilities ?? ["agent.invoke"],
        output_protocol: "agent_output_protocol_v1"
      });
    }
    next.manifest_version = `${current_manifest.manifest_version}+patch.${Date.now()}`;
    next.manifest_hash = hashObject(next);
    next.status = "frozen";
    return {
      ok: true,
      runtime_decision: "manifest_patch_applied",
      controller_instruction: runtimeInstruction("continue", "manifest_patch_applied"),
      runtime_manifest: next,
      manifest_patch: patch
    };
  }
}

function normalizeInstanceOverrides(overrides = {}) {
  const stageAgents = overrides.stage_agents ?? overrides.stage_agent_overrides ?? overrides.agents_by_stage ?? {};
  return {
    ...overrides,
    stage_agents: Object.fromEntries(Object.entries(stageAgents).map(([stageId, agents]) => [stageId, arrayify(agents)]))
  };
}
