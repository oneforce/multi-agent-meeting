import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  createDeepSeekChatCompletionsClient,
  createLLMAgentAdapter,
  createOpenAIResponsesClient
} from "../agents/llm-agent-adapter.js";
import { loadAgentConfigMap } from "../config/agents.js";
import { loadHistoricalFigureConfig } from "../config/historical-figures.js";
import { loadMeetingInstanceConfig } from "../config/meeting-instances.js";
import { loadMeetingTypeTemplate } from "../config/meeting-types.js";
import { ActionStatePatchPipeline } from "../modules/action-state-patch-pipeline/index.js";
import { AgentInvocationGateway } from "../modules/agent-invocation-gateway/index.js";
import { AgentInvocationScheduler } from "../modules/agent-invocation-scheduler/index.js";
import { AgentOutputNormalizer } from "../modules/agent-output-normalizer/index.js";
import { AgentOutputProtocol } from "../modules/agent-output-protocol/index.js";
import { ArtifactObjectRegistry } from "../modules/artifact-registry/index.js";
import { ClaimEvidenceAssumptionStore } from "../modules/claim-evidence-store/index.js";
import { ConcurrencyLockManager } from "../modules/concurrency-lock-manager/index.js";
import { ContextBudgetManager } from "../modules/context-budget-manager/index.js";
import { ContextRefreshManager } from "../modules/context-refresh/index.js";
import { DebugReplayConsole } from "../modules/debug-replay-console/index.js";
import { EventInterruptPolicy } from "../modules/event-interrupt-policy/index.js";
import { EventService } from "../modules/event-system/index.js";
import { IssueConflictDecisionRegistry } from "../modules/issue-conflict-decision-registry/index.js";
import { KnowledgeBoundaryManager } from "../modules/knowledge-boundary/index.js";
import { MeetingController } from "../modules/meeting-controller/index.js";
import { MeetingTypeService } from "../modules/meeting-type/index.js";
import { MemoryCommitPipeline } from "../modules/memory-commit-pipeline/index.js";
import { MessageSystem } from "../modules/message-system/index.js";
import { MessageToEventConverter } from "../modules/message-to-event/index.js";
import { QualityGateArbiter } from "../modules/quality-gate-arbiter/index.js";
import { ResourceGovernor } from "../modules/resource-governor/index.js";
import { RuntimeKernel } from "../modules/runtime-kernel/index.js";
import { RuntimeManifestCompiler } from "../modules/runtime-manifest-compiler/index.js";
import { RuntimePatchImpactAnalysis } from "../modules/runtime-patch-impact/index.js";
import { RuntimePermissionCapability } from "../modules/runtime-permission/index.js";
import { StageTurnOutputManager } from "../modules/stage-turn-output/index.js";
import { InMemoryStateStore, StateTransactionManager } from "../modules/state-transaction/index.js";
import { TimelineBranchManager } from "../modules/timeline-branch-manager/index.js";
import { TraceReplayAudit } from "../modules/trace/index.js";
import { VisibilityPermissionRuntime } from "../modules/visibility-permission-runtime/index.js";

export const DEFAULT_HISTORICAL_MEETING_ID = "meeting_historical_roleplay_demo";
export const DEFAULT_HISTORICAL_MEETING_INSTANCE_ID = "historical-caocao-chibi";

const TRACE_CONTEXT = {
  trace_id: "trace_historical_roleplay_demo",
  correlation_id: "corr_historical_roleplay_demo"
};

const DEFAULT_USER_QUESTION = "曹操如何看待孙刘联盟，以及他会如何判断江东战降之势？";
const DEFAULT_TIMELINE_ANCHOR = "公元208年，赤壁之战前夕";
const BASE_AGENT_CONFIGS = loadAgentConfigMap();

export const historicalRoleplayMeetingTypeTemplate = loadMeetingTypeTemplate("historical-roleplay");
export const defaultHistoricalMeetingInstance = loadMeetingInstanceConfig(DEFAULT_HISTORICAL_MEETING_INSTANCE_ID);

const AGENT_CAPABILITIES = [
  "agent.invoke",
  "agent.output.action_intent",
  "agent.output.claim",
  "agent.output.proposal",
  "message.create",
  "message.suggest_action",
  "message.emit_claim",
  "action.propose",
  "action.append_state",
  "action.update_state",
  "state.transaction.commit",
  "state.write.*",
  "state.write.runtime",
  "state.write.historical_request",
  "state.write.timeline_anchor",
  "state.write.timeline_boundary",
  "state.write.historical_context",
  "state.write.source_state",
  "state.write.figure_states",
  "state.write.relationship_state",
  "state.write.roleplay_plan",
  "state.write.context_packages",
  "state.write.roleplay_outputs",
  "state.write.supervision_reports",
  "state.write.repair_requests",
  "state.write.structured_result",
  "state.write.final_output",
  "state.write.memory_commit_log",
  "state.write.warnings",
  "state.write.stage_outputs",
  "state.write.message_index",
  "context.read",
  "visibility.read"
];

export function createHistoricalFigureAgentConfig(figureConfig = {}) {
  const displayName = figureConfig.display_name ?? figureConfig.persona?.name ?? figureConfig.agent_id;
  return {
    agent_id: figureConfig.agent_id,
    display_name: displayName,
    emoji: figureConfig.emoji,
    role_type: "participant",
    meeting_types: ["historical_roleplay"],
    capabilities: [
      "agent.invoke",
      "agent.output.action_intent",
      "action.propose",
      "context.read"
    ],
    llm: figureConfig.llm ?? {
      provider: "openai_responses",
      model_env: "OPENAI_MODEL",
      default_model: "gpt-4.1-mini",
      temperature: 0.35
    },
    prompt: figureConfig.prompt ?? {
      system: `你正在扮演${displayName}，必须受时间点和人物信息边界约束。`,
      guardrails: "只返回 JSON。不得使用未来知识、后世评价或现代术语。"
    },
    objective: `在${figureConfig.timeline_anchor ?? "指定历史时间点"}内，以${displayName}的身份完成历史演绎回应。`,
    output_contract: {
      allowed_output_types: ["action_intent"],
      required_output: "action_intent append_state to /roleplay_outputs."
    },
    stage_prompts: {
      stage_roleplay_execution: {
        objective: "Produce one historically bounded roleplay turn from this figure's persona, knowledge state, goals, and visible prior dialogue.",
        required_output: "action_intent append_state to /roleplay_outputs with figure_id, agent_id, turn_index, response, reasoning_frame, evidence_refs, boundary_assertions, observed_prior_positions.",
        policy: {
          timeline_anchor: figureConfig.timeline_anchor,
          forbidden_future: figureConfig.knowledge_state?.forbidden_future ?? [],
          source_policy: figureConfig.source_policy,
          persona: figureConfig.persona,
          knowledge_state: figureConfig.knowledge_state,
          objectives_at_anchor: figureConfig.objectives_at_anchor
        }
      }
    },
    historical_figure: figureConfig,
    config_ref: figureConfig.config_ref
  };
}

export function createHistoricalAgentConfigMap({
  figureConfigs,
  baseAgentConfigs = BASE_AGENT_CONFIGS
} = {}) {
  const generated = normalizeFigureConfigs(figureConfigs).map(createHistoricalFigureAgentConfig);
  return {
    ...baseAgentConfigs,
    ...Object.fromEntries(generated.map((config) => [config.agent_id, config]))
  };
}

export function loadHistoricalFiguresForMeetingInstance(meetingInstance = defaultHistoricalMeetingInstance) {
  const refs = meetingInstance.historical_figure_refs ?? [];
  if (!refs.length) {
    throw new Error(`Historical meeting instance ${meetingInstance.meeting_instance_id} has no historical_figure_refs.`);
  }
  return refs.map((ref) => loadHistoricalFigureConfig(ref));
}

export function createHistoricalMeetingInstanceConfig({
  baseInstance = defaultHistoricalMeetingInstance,
  figureConfigs,
  participantAgentIds,
  serviceAgentIds,
  stageAgents,
  historicalFigureRefs
} = {}) {
  const instance = typeof baseInstance === "string"
    ? loadMeetingInstanceConfig(baseInstance)
    : structuredClone(baseInstance);
  const figures = normalizeFigureConfigs(figureConfigs);
  if (historicalFigureRefs) instance.historical_figure_refs = [...historicalFigureRefs];
  if (figures.length) instance.historical_figure_refs = figures.map((figure) => figure.figure_id);
  if (participantAgentIds) instance.participant_agent_ids = [...participantAgentIds];
  else if (figures.length) instance.participant_agent_ids = figures.map((figure) => figure.agent_id);
  if (serviceAgentIds) instance.service_agent_ids = [...serviceAgentIds];
  if (stageAgents) {
    instance.stage_agents = Object.fromEntries(Object.entries(stageAgents).map(([stageId, agents]) => [stageId, [...agents]]));
  }
  if (figures.length) {
    instance.stage_agents = {
      ...(instance.stage_agents ?? {}),
      stage_roleplay_execution: figures.map((figure) => figure.agent_id)
    };
  }
  return instance;
}

export function createHistoricalAgentRegistry({
  meetingInstance = defaultHistoricalMeetingInstance,
  agentConfigs = BASE_AGENT_CONFIGS
} = {}) {
  const participantAgentIds = meetingInstance.participant_agent_ids ?? [];
  const serviceAgentIds = meetingInstance.service_agent_ids ?? [];
  const allAgentIds = [...new Set([...participantAgentIds, ...serviceAgentIds])];
  return Object.fromEntries(allAgentIds.map((agentId) => {
    const config = agentConfigs[agentId] ?? {};
    const roleType = config.role_type ?? (serviceAgentIds.includes(agentId) ? "service" : "participant");
    return [agentId, {
      display_name: config.display_name,
      emoji: config.emoji,
      role_type: roleType,
      required_capabilities: ["agent.invoke"],
      historical_figure: config.historical_figure
    }];
  }));
}

export function createHistoricalPermissionInput({
  participantAgentIds = defaultHistoricalMeetingInstance.participant_agent_ids,
  serviceAgentIds = defaultHistoricalMeetingInstance.service_agent_ids
} = {}) {
  const allAgentIds = [...new Set([...participantAgentIds, ...serviceAgentIds])];
  return {
    snapshot_id: "perm_historical_roleplay_demo",
    actors: {
      ...Object.fromEntries(allAgentIds.map((agentId) => [
        agentId,
        {
          role: serviceAgentIds.includes(agentId) ? "service" : "participant",
          capabilities: AGENT_CAPABILITIES
        }
      ])),
      runtime: { role: "runtime", capabilities: ["*"] },
      controller: {
        role: "runtime",
        capabilities: ["message.read.private", "event.publish", "trace.write", "visibility.read"]
      }
    },
    allowed: ["event.publish", "trace.write"]
  };
}

export function parseHistoricalRoleplayCliInput(argv = []) {
  const input = {};
  const positional = [];
  const readValue = (index, current) => {
    if (current.includes("=")) return [current.slice(current.indexOf("=") + 1), index];
    return [argv[index + 1], index + 1];
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (!arg?.startsWith("--")) {
      positional.push(arg);
      continue;
    }
    const option = arg.includes("=") ? arg.slice(0, arg.indexOf("=")) : arg;
    const [value, nextIndex] = readValue(index, arg);
    index = nextIndex;
    if (option === "--instance") input.meeting_instance_id = value;
    else if (option === "--question" || option === "--input" || option === "--topic") input.user_question = value;
    else if (option === "--timeline-anchor") input.timeline_anchor = value;
    else if (option === "--task-type") input.task_type = value;
    else if (option === "--strictness") input.strictness_level = value;
    else if (option === "--source-requirement") input.source_requirement = value;
    else if (option === "--figures" || option === "--figure-refs") input.historical_figure_refs = parseListValue(value);
  }

  if (positional.length && !input.user_question) {
    input.user_question = positional.join(" ");
  }
  return input;
}

export function resolveHistoricalRoleplayInput({
  userInput = {},
  env = process.env,
  meetingInstance = defaultHistoricalMeetingInstance
} = {}) {
  const userQuestion = userInput.user_question
    ?? userInput.question
    ?? userInput.raw_text
    ?? env.HISTORICAL_USER_QUESTION
    ?? env.HISTORICAL_INPUT
    ?? meetingInstance.default_user_question
    ?? DEFAULT_USER_QUESTION;
  return {
    user_goal: userQuestion,
    user_question: userQuestion,
    raw_text: userQuestion,
    explicit_meeting_type: "historical_roleplay",
    task_type: userInput.task_type ?? env.HISTORICAL_TASK_TYPE ?? meetingInstance.task_type ?? "single_figure_historical_qa",
    timeline_anchor: userInput.timeline_anchor ?? env.HISTORICAL_TIMELINE_ANCHOR ?? meetingInstance.timeline_anchor ?? DEFAULT_TIMELINE_ANCHOR,
    strictness_level: userInput.strictness_level ?? env.HISTORICAL_STRICTNESS_LEVEL ?? meetingInstance.strictness_level ?? "strict",
    source_requirement: userInput.source_requirement ?? env.HISTORICAL_SOURCE_REQUIREMENT ?? meetingInstance.source_requirement ?? "official_history_first",
    historical_figure_refs: parseListValue(userInput.historical_figure_refs ?? env.HISTORICAL_FIGURE_REFS, meetingInstance.historical_figure_refs ?? [])
  };
}

export function createHistoricalInitialState({
  meetingInput,
  meetingInstance,
  figureConfigs
} = {}) {
  const stageAgents = Object.fromEntries(Object.entries(meetingInstance.stage_agents ?? {}).map(([stageId, agents]) => [
    stageId,
    [...new Set([...agents, "controller"])]
  ]));
  return {
    user_input: meetingInput,
    runtime: {
      status: "created",
      user_input: meetingInput,
      meeting_instance_id: meetingInstance.meeting_instance_id,
      meeting_type: "historical_roleplay"
    },
    historical_figures: Object.fromEntries(figureConfigs.map((figure) => [figure.figure_id, figure])),
    historical_request: null,
    timeline_anchor: meetingInput.timeline_anchor,
    timeline_boundary: null,
    historical_context: null,
    source_state: null,
    figure_states: {},
    relationship_state: null,
    roleplay_plan: null,
    context_packages: {},
    roleplay_outputs: [],
    supervision_reports: {},
    repair_requests: null,
    structured_result: null,
    final_output: null,
    warnings: [],
    memory_commit_log: null,
    message_index: {},
    stage_outputs: {},
    stage_agents: stageAgents
  };
}

export function loadExampleEnv({
  cwd = process.cwd(),
  envPath = ".env",
  override = false
} = {}) {
  const absolutePath = resolve(cwd, envPath);
  if (!existsSync(absolutePath)) return { loaded: false, path: absolutePath, keys: [] };
  const text = readFileSync(absolutePath, "utf8");
  const keys = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(trimmed);
    if (!match) continue;
    const [, key, rawValue] = match;
    if (!override && process.env[key] !== undefined) continue;
    process.env[key] = parseEnvValue(rawValue);
    keys.push(key);
  }
  return { loaded: true, path: absolutePath, keys };
}

export async function runHistoricalRoleplayFlow({
  print = false,
  agentMode = process.env.HISTORICAL_AGENT_MODE ?? "mock",
  llmClient,
  debugTree = process.env.HISTORICAL_DEBUG_TREE ?? "off",
  executionTree = process.env.HISTORICAL_EXECUTION_TREE ?? (print ? "on" : "off"),
  userInput = {},
  meetingId = DEFAULT_HISTORICAL_MEETING_ID,
  meetingInstanceId = userInput.meeting_instance_id ?? process.env.HISTORICAL_MEETING_INSTANCE ?? DEFAULT_HISTORICAL_MEETING_INSTANCE_ID,
  meetingInstance,
  figureConfigs,
  agentConfigs,
  logWriter = (line) => console.log(line)
} = {}) {
  const debugTreeMode = normalizeDebugTreeMode(debugTree);
  const executionTreeMode = normalizeDebugTreeMode(executionTree);
  const baseInstance = meetingInstance ?? loadMeetingInstanceConfig(meetingInstanceId);
  const initialFigures = normalizeFigureConfigs(figureConfigs).length
    ? normalizeFigureConfigs(figureConfigs)
    : loadHistoricalFiguresForMeetingInstance(baseInstance);
  const meetingInput = resolveHistoricalRoleplayInput({ userInput, meetingInstance: baseInstance });
  const selectedFigures = meetingInput.historical_figure_refs?.length
    ? meetingInput.historical_figure_refs.map((ref) => initialFigures.find((figure) => figure.figure_id === ref) ?? loadHistoricalFigureConfig(ref))
    : initialFigures;
  const meetingInstanceConfig = createHistoricalMeetingInstanceConfig({
    baseInstance,
    figureConfigs: selectedFigures
  });
  const runtimeAgentConfigs = agentConfigs ?? createHistoricalAgentConfigMap({
    figureConfigs: selectedFigures,
    baseAgentConfigs: BASE_AGENT_CONFIGS
  });
  const agentRegistry = createHistoricalAgentRegistry({
    meetingInstance: meetingInstanceConfig,
    agentConfigs: runtimeAgentConfigs
  });
  const participantAgentIds = meetingInstanceConfig.participant_agent_ids ?? selectedFigures.map((figure) => figure.agent_id);
  const serviceAgentIds = meetingInstanceConfig.service_agent_ids ?? [];
  const permissionInput = createHistoricalPermissionInput({ participantAgentIds, serviceAgentIds });
  const initialState = createHistoricalInitialState({
    meetingInput,
    meetingInstance: meetingInstanceConfig,
    figureConfigs: selectedFigures
  });

  const liveExecutionTree = print && executionTreeMode !== "off";
  const liveLogger = createLiveExecutionTreeLogger({
    enabled: liveExecutionTree,
    writer: logWriter,
    agentRegistry
  });
  const trace = new TraceReplayAudit();
  const permission = new RuntimePermissionCapability({ trace });
  const permissionSnapshot = permission.compilePermissionSnapshot(permissionInput).permission_snapshot;

  const meetingType = new MeetingTypeService({
    trace,
    templates: [historicalRoleplayMeetingTypeTemplate]
  });
  const meetingTypeResult = mustOk(meetingType.instantiateMeetingType({
    meeting_id: meetingId,
    user_input: {
      user_goal: meetingInput.user_goal,
      raw_text: meetingInput.raw_text,
      explicit_meeting_type: "historical_roleplay",
      expected_output: "time-bounded historical roleplay result",
      object_type: meetingInput.task_type,
      constraints: [
        `timeline_anchor:${meetingInput.timeline_anchor}`,
        `strictness:${meetingInput.strictness_level}`,
        `source_requirement:${meetingInput.source_requirement}`
      ]
    },
    system_input: {
      available_templates: [historicalRoleplayMeetingTypeTemplate.template_id],
      runtime_capabilities: {
        supports_turn_mode: true,
        supports_hybrid_meeting: true,
        supports_dynamic_participant: true,
        supports_timeline_boundary: true
      }
    },
    trace_context: TRACE_CONTEXT
  }), "historical meeting type instantiation");

  const compiler = new RuntimeManifestCompiler({ trace });
  const manifest = mustOk(compiler.compileRuntimeManifest({
    meeting_id: meetingId,
    meeting_type: meetingTypeResult.recommendation.primary_meeting_type,
    meeting_type_template: meetingTypeResult.runtime_blueprint.meeting_type_template,
    registry_snapshots: { agent_registry: agentRegistry },
    permission_snapshot: permissionSnapshot,
    instance_overrides: meetingInstanceConfig,
    trace_context: TRACE_CONTEXT
  }), "historical runtime manifest compile").runtime_manifest;
  const stageOrder = manifest.stage_manifests.map((stage) => stage.stage_id);

  const stateStore = new InMemoryStateStore({
    [meetingId]: {
      version: 0,
      state: initialState
    }
  });
  const transactionManager = new StateTransactionManager({ trace, stateStore });
  const eventService = new EventService({ trace });
  const messageSystem = new MessageSystem({ trace, eventService });
  const outputProtocol = new AgentOutputProtocol({ trace });
  const actionPipeline = new ActionStatePatchPipeline({ trace, transactionManager });
  const kernel = new RuntimeKernel({
    trace,
    transactionManager,
    eventService,
    messageSystem,
    outputProtocol,
    actionPipeline
  });
  const controller = new MeetingController({ kernel, trace });
  const agentAdapter = createHistoricalAgentAdapter({
    agentMode,
    llmClient,
    agentConfigs: runtimeAgentConfigs
  });
  const modules = {
    artifacts: new ArtifactObjectRegistry({ trace }),
    claims: new ClaimEvidenceAssumptionStore({ trace }),
    context: new ContextRefreshManager({ trace }),
    contextBudget: new ContextBudgetManager({ trace }),
    scheduler: new AgentInvocationScheduler({ trace }),
    gateway: new AgentInvocationGateway({ trace, agentAdapter }),
    normalizer: new AgentOutputNormalizer({ trace }),
    converter: new MessageToEventConverter({ trace }),
    interrupt: new EventInterruptPolicy({ trace }),
    locks: new ConcurrencyLockManager({ trace }),
    gate: new QualityGateArbiter({ trace }),
    outputs: new StageTurnOutputManager({ trace }),
    memory: new MemoryCommitPipeline({ trace }),
    patchImpact: new RuntimePatchImpactAnalysis({ trace }),
    resource: new ResourceGovernor({ trace }),
    timeline: new TimelineBranchManager({ trace }),
    boundary: new KnowledgeBoundaryManager({ trace }),
    issues: new IssueConflictDecisionRegistry({ trace }),
    visibility: new VisibilityPermissionRuntime({ trace }),
    debug: new DebugReplayConsole({ trace })
  };

  mustOk(modules.resource.allocateResourceBudget({
    meeting_id: meetingId,
    limits: { tokens: 140000, invocations: 120, milliseconds: 900000 }
  }), "historical resource allocation");

  const requestArtifact = mustOk(modules.artifacts.registerArtifactCandidate({
    meeting_id: meetingId,
    stage_id: "stage_historical_intake",
    artifact_type: "historical_roleplay_request",
    content: {
      meeting_input: meetingInput,
      historical_figures: selectedFigures.map((figure) => figure.figure_id)
    },
    trace_context: TRACE_CONTEXT
  }), "historical request artifact");
  const requestEvidence = modules.claims.registerEvidence({
    meeting_id: meetingId,
    evidence: meetingInput,
    source_ref: requestArtifact.artifact_ref,
    quality: "user_provided"
  }).evidence_record;
  modules.claims.registerClaim({
    meeting_id: meetingId,
    stage_id: "stage_historical_intake",
    claim: "The meeting must remain bounded to the configured historical timeline anchor.",
    evidence_refs: [requestEvidence.evidence_id],
    source_ref: requestArtifact.artifact_ref,
    trace_context: TRACE_CONTEXT
  });

  const timeline = modules.timeline.createTimeline({
    meeting_id: meetingId,
    root_state: initialState
  }).timeline_record;
  const contextLedger = {
    state_changes: [],
    memory_records: [],
    last_context_state_version: 0,
    last_context_message_refs: new Set(),
    last_context_memory_refs: new Set()
  };

  mustOk(controller.initialize({
    meeting_id: meetingId,
    meeting_type: "historical_roleplay",
    runtime_manifest: manifest,
    initial_state: initialState,
    permission_snapshot: permissionSnapshot,
    trace_context: TRACE_CONTEXT
  }), "historical controller initialize");
  mustOk(controller.startMeeting(meetingId), "historical meeting start");
  liveLogger.meetingStart({
    meeting_id: meetingId,
    meeting_type: "historical_roleplay",
    agent_mode: agentMode,
    stage_count: manifest.stage_manifests.length,
    meeting_input: meetingInput,
    participants: participantAgentIds
  });

  const stageSummaries = [];
  for (const stage of manifest.stage_manifests) {
    const stageSummary = await runHistoricalStage({
      meetingId,
      stage,
      manifest,
      permissionSnapshot,
      trace,
      stateStore,
      controller,
      messageSystem,
      outputProtocol,
      actionPipeline,
      eventService,
      modules,
      timeline,
      contextLedger,
      liveLogger,
      agentRegistry,
      agentConfigs: runtimeAgentConfigs,
      figureConfigs: selectedFigures
    });
    stageSummaries.push(stageSummary);
    if (debugTreeMode === "stage") {
      const { treeText } = buildRuntimeTreeDebug({
        modules,
        trace,
        meetingId,
        stageId: stage.stage_id,
        stageOrder,
        agentRegistry
      });
      logWriter(treeText);
    }
  }

  const current = stateStore.get(meetingId);
  const finalGate = mustOk(modules.gate.evaluateGate({
    meeting_id: meetingId,
    agent_mode: agentMode,
    stage_id: "stage_final_output",
    object: current.state.final_output,
    policy: {
      required_fields: ["dialogue_transcript", "boundary_notes", "source_notes", "supervision_summary"]
    },
    trace_context: TRACE_CONTEXT
  }), "historical final quality gate");

  const finalArtifact = mustOk(modules.artifacts.registerArtifactCandidate({
    meeting_id: meetingId,
    stage_id: "stage_final_output",
    artifact_type: "historical_roleplay_final_output",
    content: current.state.final_output,
    trace_context: TRACE_CONTEXT
  }), "historical final artifact");
  modules.artifacts.promoteArtifact({
    artifact_id: finalArtifact.artifact_ref,
    reason: "historical_final_quality_gate_passed"
  });
  modules.artifacts.registerObject({
    meeting_id: meetingId,
    object_type: "historical_roleplay_final_output",
    object: current.state.final_output,
    artifact_ref: finalArtifact.artifact_ref
  });

  const finalStageOutput = modules.outputs.createStageOutput({
    meeting_id: meetingId,
    stage_id: "stage_final_output",
    payload: {
      completed: true,
      final_output: current.state.final_output
    },
    output_contract: { required_fields: ["completed", "final_output"] },
    trace_context: TRACE_CONTEXT
  }).stage_output;
  const finalized = modules.outputs.finalizeOutput({
    meeting_id: meetingId,
    stage_output: finalStageOutput
  }).final_output;

  const firstParticipant = participantAgentIds[0];
  const redactedFinalOutput = modules.visibility.redactObject({
    subject_id: firstParticipant,
    object: {
      ...current.state.final_output,
      private_notes: "Internal supervision scoring details are hidden from historical participant agents."
    },
    visibility_rule: {
      hidden_paths: ["/private_notes"],
      required_capability: "visibility.read"
    },
    permission_snapshot: permissionSnapshot
  }).normalized_object;

  const replayPlan = trace.createReplayPlan({ meeting_id: meetingId });
  const replayResult = trace.executeStrictReplay({ replay_plan: replayPlan });
  const debugTimeline = modules.debug.buildDebugTimeline({
    trace_records: trace.queryTrace({ meeting_id: meetingId }),
    meeting_id: meetingId
  }).debug_timeline;
  const replayView = modules.debug.createReplayConsoleView({
    replay_plan: replayPlan,
    replay_result: replayResult
  }).replay_console_view;
  const runtimeTreeDebug = buildRuntimeTreeDebug({
    modules,
    trace,
    meetingId,
    stageOrder,
    agentRegistry
  });

  const summary = {
    meeting_id: meetingId,
    agent_mode: agentMode,
    meeting_type: meetingTypeResult.recommendation.primary_meeting_type,
    meeting_instance_id: meetingInstanceConfig.meeting_instance_id,
    meeting_input: meetingInput,
    historical_figure_refs: selectedFigures.map((figure) => figure.figure_id),
    participant_agent_ids: participantAgentIds,
    service_agent_ids: serviceAgentIds,
    stage_agent_overrides: meetingInstanceConfig.stage_agents,
    recommendation: {
      confidence: meetingTypeResult.recommendation.confidence,
      reasons: meetingTypeResult.recommendation.user_visible_reason
    },
    manifest: {
      status: manifest.status,
      stages: manifest.stage_manifests.map((stage) => stage.stage_id)
    },
    stage_summaries: stageSummaries,
    state_version: current.version,
    final_state: current.state,
    final_quality_gate: finalGate.gate_result.status,
    finalized_output: finalized,
    redacted_final_output: redactedFinalOutput,
    roleplay_output_count: current.state.roleplay_outputs?.length ?? 0,
    memory_count: modules.memory.list({ meeting_id: meetingId }).length,
    trace_record_count: trace.queryTrace({ meeting_id: meetingId }).length,
    debug_timeline_items: debugTimeline.items.length,
    debug_tree_nodes: runtimeTreeDebug.tree.node_count,
    debug_tree_records: runtimeTreeDebug.tree.record_count,
    debug_tree_stages: runtimeTreeDebug.tree.stage_count,
    agent_dialogues: buildAgentDialogues(stageSummaries),
    ...(debugTreeMode !== "off" ? { debug_tree_text: runtimeTreeDebug.treeText } : {}),
    replay_status: replayView.replay_status
  };
  if (executionTreeMode !== "off" && !liveExecutionTree) {
    summary.execution_tree_text = renderHistoricalRoleplayExecutionTree(summary, { agentRegistry });
  }

  if (print) {
    if (debugTreeMode === "final") {
      logWriter(runtimeTreeDebug.treeText);
    }
    if (liveExecutionTree) {
      liveLogger.meetingComplete({ summary });
    } else {
      if (summary.execution_tree_text) logWriter(summary.execution_tree_text);
      logWriter(JSON.stringify(summary, null, 2));
    }
  }

  return summary;
}

async function runHistoricalStage({
  meetingId,
  stage,
  manifest,
  permissionSnapshot,
  trace,
  stateStore,
  controller,
  messageSystem,
  outputProtocol,
  actionPipeline,
  eventService,
  modules,
  timeline,
  contextLedger,
  liveLogger = createLiveExecutionTreeLogger(),
  agentRegistry = {},
  agentConfigs = {},
  figureConfigs = []
}) {
  syncControllerState(controller, stateStore, meetingId);
  mustOk(controller.startStage({
    meeting_id: meetingId,
    stage_id: stage.stage_id
  }), `${stage.stage_id} start`);
  liveLogger.stageStart({ stage, turn_count: getStageTurnCount(stage) });

  const messageRefs = [];
  const actionRefs = [];
  const eventRefs = [];
  const committedPatchRefs = [];
  const agentOutputs = [];
  const turnOutputs = [];
  const turnSummaries = [];
  const turnCount = getStageTurnCount(stage);
  const stageAgentProfiles = new Map(stage.invocation_manifest.agents.map((agent) => [agent.agent_id, agent]));

  for (let turnIndex = 1; turnIndex <= turnCount; turnIndex += 1) {
    const turnId = `${stage.stage_id}_turn_${turnIndex}`;
    const turnMessageRefs = [];
    const turnActionRefs = [];
    const turnEventRefs = [];
    const turnPatchRefs = [];
    const turnAgentOutputs = [];

    const invocationPlan = mustOk(modules.scheduler.scheduleStageInvocations({
      meeting_id: meetingId,
      stage_id: stage.stage_id,
      turn_id: turnId,
      stage_manifest: stage,
      permission_snapshot: permissionSnapshot,
      context_view_refs: {},
      trace_context: TRACE_CONTEXT
    }), `${stage.stage_id} ${turnId} schedule`).invocation_plan;
    liveLogger.turnStart({
      stage,
      turn_id: turnId,
      turn_index: turnIndex,
      turn_count: turnCount,
      invocation_plan: invocationPlan
    });

    for (const [dispatchIndex, dispatch] of invocationPlan.dispatches.entries()) {
      const visibleMessages = messageSystem.queryMessages({ meeting_id: meetingId });
      const visibleMemory = modules.memory.list({ meeting_id: meetingId });
      const latestState = stateStore.get(meetingId);
      const trimmed = modules.contextBudget.trimContext({
        items: visibleMessages.map((message, index) => ({ ...message, priority: index + 1 })),
        max_items: 12
      });
      const contextView = modules.context.buildContextView({
        meeting_id: meetingId,
        stage_id: stage.stage_id,
        turn_id: turnId,
        agent_id: dispatch.agent_id,
        state_snapshot: latestState.state,
        messages: trimmed.context_budget_result.selected_items,
        memory: visibleMemory,
        artifacts: [],
        permission_snapshot: permissionSnapshot,
        budget_rule: { max_items: 24 },
        trace_context: TRACE_CONTEXT
      }).current_context_view;
      mustPassed(modules.context.auditContextView(contextView), `${stage.stage_id} ${turnId} context audit ${dispatch.agent_id}`);
      const contextDelta = summarizeContextDelta({
        contextView,
        visibleMessages,
        visibleMemory,
        baselineMessageRefs: contextLedger.last_context_message_refs,
        baselineMemoryRefs: contextLedger.last_context_memory_refs,
        baselineStateVersion: contextLedger.last_context_state_version,
        contextLedger,
        agentId: dispatch.agent_id,
        stateVersion: latestState.version
      });
      const agentRoleType = stageAgentProfiles.get(dispatch.agent_id)?.role_type
        ?? agentRegistry[dispatch.agent_id]?.role_type
        ?? "participant";
      liveLogger.agentContext({
        agent_id: dispatch.agent_id,
        agent_role_type: agentRoleType,
        context: contextDelta
      });
      contextLedger.last_context_message_refs = new Set(contextDelta.message_refs);
      contextLedger.last_context_memory_refs = new Set(contextDelta.memory_refs);
      contextLedger.last_context_state_version = latestState.version;

      const scopedDispatch = {
        ...dispatch,
        meeting_id: meetingId,
        stage_id: stage.stage_id,
        turn_id: turnId,
        turn_index: turnIndex,
        context_view_ref: contextView.context_view_id
      };
      const invocationRequest = modules.gateway.buildInvocationRequest({
        dispatch: scopedDispatch,
        context_view: contextView,
        agent_profile: agentConfigs[dispatch.agent_id] ?? {},
        trace_context: TRACE_CONTEXT
      }).invocation_request;
      const gatewayResult = mustOk(await modules.gateway.invokeAgentAsync({
        invocation_request: invocationRequest,
        permission_snapshot: permissionSnapshot,
        context_view: contextView,
        input: {
          state: stateStore.get(meetingId).state,
          turn: {
            turn_id: turnId,
            turn_index: turnIndex,
            turn_count: turnCount
          }
        }
      }), `${stage.stage_id} ${turnId} invoke ${dispatch.agent_id}`);
      let rawOutput = gatewayResult.latest_agent_output;
      rawOutput = repairHistoricalAgentOutput({
        rawOutput,
        invocation_request: invocationRequest,
        state: stateStore.get(meetingId).state,
        agentConfigs,
        figureConfigs
      });

      const outputSummary = {
        turn_id: turnId,
        turn_index: turnIndex,
        agent_id: dispatch.agent_id,
        agent_role_type: agentRoleType,
        agent_profile: summarizeAgentProfile(dispatch.agent_id, agentRegistry, agentConfigs),
        output_type: rawOutput.output_type,
        action_type: rawOutput.action_type,
        target_path: rawOutput.target?.path,
        dialogue: summarizeAgentDialogue(rawOutput),
        context: contextDelta,
        message: undefined,
        event: undefined,
        action: undefined,
        state_transaction: undefined
      };
      agentOutputs.push(outputSummary);
      turnAgentOutputs.push(outputSummary);
      mustOk(modules.resource.chargeUsage({
        meeting_id: meetingId,
        usage: { tokens: estimateTokens(rawOutput), invocations: 1, milliseconds: 50 }
      }), `${stage.stage_id} ${turnId} resource charge`);

      mustOk(modules.normalizer.normalizeRawOutput({
        meeting_id: meetingId,
        stage_id: stage.stage_id,
        turn_id: turnId,
        agent_id: dispatch.agent_id,
        raw_output: rawOutput,
        output_contract: stage.stage_contract.output_contract,
        trace_context: TRACE_CONTEXT
      }), `${stage.stage_id} ${turnId} normalize ${dispatch.agent_id}`);

      const forbiddenTerms = agentRoleType === "participant"
        ? getForbiddenTermsForAgent(dispatch.agent_id, agentConfigs)
        : [];
      const boundary = modules.boundary.compileBoundary({
        agent_id: dispatch.agent_id,
        forbidden_terms: forbiddenTerms
      }).boundary_contract;
      mustOk(modules.boundary.checkBoundary({
        content: rawOutput,
        boundary_contract: boundary,
        trace_context: TRACE_CONTEXT
      }), `${stage.stage_id} ${turnId} boundary ${dispatch.agent_id}`);

      const current = stateStore.get(meetingId);
      const protocolResult = mustOk(outputProtocol.processAgentOutput({
        meeting_id: meetingId,
        meeting_type: "historical_roleplay",
        stage_id: stage.stage_id,
        turn_id: turnId,
        agent_id: dispatch.agent_id,
        agent_role_type: agentRoleType,
        invocation_reason: dispatch.invocation_reason,
        current_state: current.state,
        current_state_version: current.version,
        current_context_view: contextView,
        latest_agent_output: rawOutput,
        permission_snapshot: permissionSnapshot,
        trace_context: TRACE_CONTEXT,
        output_contract: stage.stage_contract.output_contract
      }), `${stage.stage_id} ${turnId} protocol ${dispatch.agent_id}`);

      const messageResult = mustOk(messageSystem.buildMessage({
        meeting_id: meetingId,
        meeting_type: "historical_roleplay",
        stage_id: stage.stage_id,
        turn_id: turnId,
        agent_id: dispatch.agent_id,
        normalized_object: protocolResult.normalized_object,
        permission_snapshot: permissionSnapshot,
        current_state: stateStore.get(meetingId).state,
        trace_context: TRACE_CONTEXT,
        conversion_policy: {
          message_to_event: manifest.protocol_manifest.message_to_event
        }
      }), `${stage.stage_id} ${turnId} message ${dispatch.agent_id}`);
      messageRefs.push(messageResult.message.message_id);
      turnMessageRefs.push(messageResult.message.message_id);

      const converted = mustOk(modules.converter.convertMessageToEvents({
        message: messageResult.message,
        conversion_policy: manifest.protocol_manifest.message_to_event,
        trace_context: TRACE_CONTEXT
      }), `${stage.stage_id} ${turnId} message-to-event ${dispatch.agent_id}`);
      eventRefs.push(converted.event.event_id);
      turnEventRefs.push(converted.event.event_id);

      const eventResult = mustOk(eventService.publish({
        event: converted.event,
        permission_snapshot: permissionSnapshot,
        trace_context: TRACE_CONTEXT
      }), `${stage.stage_id} ${turnId} event publish ${dispatch.agent_id}`);
      modules.interrupt.decideInterrupt({
        event: converted.event,
        trace_context: TRACE_CONTEXT
      });

      const eventImpact = resolveEventImpact({
        source_agent_id: dispatch.agent_id,
        route_plan: messageResult.route_plan,
        context_refresh_request: messageResult.context_refresh_request,
        event: converted.event,
        agentRegistry,
        remaining_agent_ids: invocationPlan.dispatches
          .slice(dispatchIndex + 1)
          .map((pendingDispatch) => pendingDispatch.agent_id)
      });
      outputSummary.message = {
        message_id: messageResult.message.message_id,
        message_type: messageResult.message.message_type,
        route_scope: messageResult.route_plan.scope,
        routed_to: messageResult.route_plan.recipients,
        visible_to_agents: eventImpact.visible_to_agents
      };
      outputSummary.event = {
        event_id: converted.event.event_id,
        event_type: converted.event.event_type,
        priority: converted.event.priority,
        scope: converted.event.scope,
        source_message_ref: converted.event.payload?.message_ref,
        affected_agents: eventImpact.affected_agents,
        downstream_affected_agents: eventImpact.downstream_affected_agents,
        affected_runtime: eventImpact.affected_runtime,
        routed_to: eventImpact.routed_to,
        context_refresh_recipients: eventImpact.context_refresh_recipients,
        same_turn_context_effect: eventImpact.same_turn_context_effect,
        later_context_effect: eventImpact.later_context_effect,
        emitted_action_count: eventResult.action_proposals.length
      };
      liveLogger.agentMessage({ output: outputSummary });
      liveLogger.agentEvent({ output: outputSummary });

      if (eventResult.action_proposal) {
        const resourcePath = eventResult.action_proposal.target?.path ?? eventResult.action_proposal.payload?.path ?? "/runtime";
        const lock = mustOk(modules.locks.acquireLock({
          owner_id: eventResult.action_proposal.action_id,
          resources: [resourcePath]
        }), `${stage.stage_id} ${turnId} lock ${dispatch.agent_id}`);
        const latest = stateStore.get(meetingId);
        const actionResult = mustOk(actionPipeline.processAction({
          meeting_id: meetingId,
          meeting_type: "historical_roleplay",
          stage_id: stage.stage_id,
          turn_id: turnId,
          agent_id: dispatch.agent_id,
          current_state: latest.state,
          current_state_version: latest.version,
          action_proposal: eventResult.action_proposal,
          permission_snapshot: permissionSnapshot,
          state_schema: manifest.state_manifest,
          trace_context: TRACE_CONTEXT
        }), `${stage.stage_id} ${turnId} action pipeline ${dispatch.agent_id}`);
        modules.patchImpact.analyzeRuntimePatch({
          runtime_patch: actionResult.state_patch_proposal,
          current_manifest: manifest,
          current_state: stateStore.get(meetingId).state,
          trace_context: TRACE_CONTEXT
        });
        modules.locks.releaseLock({ lock_id: lock.lock_result.lock_id });
        actionRefs.push(actionResult.action_proposal.action_id);
        committedPatchRefs.push(actionResult.state_patch_proposal.patch_id);
        turnActionRefs.push(actionResult.action_proposal.action_id);
        turnPatchRefs.push(actionResult.state_patch_proposal.patch_id);
        outputSummary.action = summarizeAction(actionResult.action_proposal, actionResult.state_patch_proposal);
        outputSummary.state_transaction = {
          patch_id: actionResult.state_patch_proposal.patch_id,
          commit_id: actionResult.commit_result?.commit_id,
          state_version: actionResult.commit_result?.state_version,
          dirty_paths: actionResult.state_patch_proposal.operations.map((operation) => operation.path),
          diff_count: actionResult.state_diff?.length ?? 0,
          status: actionResult.runtime_decision
        };
        contextLedger.state_changes.push({
          stage_id: stage.stage_id,
          turn_id: turnId,
          agent_id: dispatch.agent_id,
          action_id: actionResult.action_proposal.action_id,
          action_type: actionResult.action_proposal.action_type,
          patch_id: actionResult.state_patch_proposal.patch_id,
          commit_id: actionResult.commit_result?.commit_id,
          state_version: actionResult.commit_result?.state_version,
          operations: actionResult.state_patch_proposal.operations.map(summarizeOperation),
          dirty_paths: actionResult.state_patch_proposal.operations.map((operation) => operation.path),
          diffs: (actionResult.state_diff ?? []).map((diff) => ({
            op: diff.op,
            path: diff.path,
            before_summary: summarizeValue(diff.before),
            after_summary: summarizeValue(diff.after)
          }))
        });
        syncControllerState(controller, stateStore, meetingId);
        liveLogger.agentAction({ output: outputSummary });
        liveLogger.agentState({ output: outputSummary });
      } else {
        liveLogger.agentNoAction({ output: outputSummary });
      }
    }

    const turnOutput = modules.outputs.createTurnOutput({
      meeting_id: meetingId,
      stage_id: stage.stage_id,
      turn_id: turnId,
      message_refs: turnMessageRefs,
      action_refs: turnActionRefs,
      summary: `${stage.stage_id} turn ${turnIndex}/${turnCount} completed with ${turnAgentOutputs.length} agent output(s).`,
      trace_context: TRACE_CONTEXT
    }).turn_output;
    turnOutputs.push(turnOutput);
    turnSummaries.push({
      turn_id: turnId,
      turn_index: turnIndex,
      messages: turnMessageRefs.length,
      events: turnEventRefs.length,
      actions: turnActionRefs.length,
      patches: turnPatchRefs.length,
      agent_outputs: turnAgentOutputs
    });
    liveLogger.turnComplete({
      turn_id: turnId,
      turn_index: turnIndex,
      turn_count: turnCount,
      messages: turnMessageRefs.length,
      events: turnEventRefs.length,
      actions: turnActionRefs.length,
      patches: turnPatchRefs.length
    });
  }

  const stagePayload = createHistoricalStagePayload(stage.stage_id, stateStore.get(meetingId).state);
  const gateResult = mustOk(modules.gate.evaluateGate({
    meeting_id: meetingId,
    stage_id: stage.stage_id,
    object: stagePayload,
    policy: { required_fields: ["completed"] },
    trace_context: TRACE_CONTEXT
  }), `${stage.stage_id} gate`).gate_result;
  liveLogger.stageGate({ stage_id: stage.stage_id, gate_result: gateResult });
  const stageOutput = mustOk(modules.outputs.createStageOutput({
    meeting_id: meetingId,
    stage_id: stage.stage_id,
    turn_outputs: turnOutputs,
    message_refs: messageRefs,
    payload: stagePayload,
    output_contract: { required_fields: ["completed"] },
    trace_context: TRACE_CONTEXT
  }), `${stage.stage_id} stage output`).stage_output;
  liveLogger.stageOutput({ stage_id: stage.stage_id, stage_output: stageOutput });

  const memoryRequest = modules.memory.createMemoryCommitRequest({
    meeting_id: meetingId,
    stage_id: stage.stage_id,
    source_ref: stageOutput.stage_output_id,
    content: stageOutput.payload,
    memory_type: "working",
    trace_context: TRACE_CONTEXT
  }).memory_commit_request;
  const memoryCommit = mustOk(modules.memory.commitMemory({ request: memoryRequest }), `${stage.stage_id} memory commit`);
  const memoryRecord = modules.memory.get(memoryCommit.memory_commit_result.memory_id);
  contextLedger.memory_records.push({
    memory_id: memoryRecord.memory_id,
    stage_id: memoryRecord.stage_id,
    memory_type: memoryRecord.memory_type,
    source_ref: memoryRecord.source_ref,
    summary: memoryRecord.summary
  });
  liveLogger.stageMemory({ stage_id: stage.stage_id, memory_record: memoryRecord });

  mustOk(controller.completeStage({
    meeting_id: meetingId,
    stage_output_candidate: stagePayload
  }), `${stage.stage_id} complete`);
  liveLogger.stageComplete({
    stage_id: stage.stage_id,
    messages: messageRefs.length,
    events: eventRefs.length,
    actions: actionRefs.length,
    patches: committedPatchRefs.length,
    state_version: stateStore.get(meetingId).version
  });
  modules.timeline.appendTimelineEvent({
    branch_id: timeline.main_branch_id,
    event: {
      event_type: "stage.completed",
      stage_id: stage.stage_id,
      message_refs: messageRefs,
      action_refs: actionRefs,
      patch_refs: committedPatchRefs
    }
  });

  return {
    stage_id: stage.stage_id,
    gate_status: gateResult.status,
    messages: messageRefs.length,
    events: eventRefs.length,
    actions: actionRefs.length,
    patches: committedPatchRefs.length,
    turns: turnOutputs.length,
    turn_summaries: turnSummaries,
    agent_outputs: agentOutputs,
    state_version_after_stage: stateStore.get(meetingId).version
  };
}

export function createHistoricalAgentAdapter({ agentMode = "mock", llmClient, agentConfigs } = {}) {
  if (agentMode === "llm") {
    return createLLMAgentAdapter({
      agentConfigs,
      llmClient: llmClient ?? createHistoricalLLMClient(),
      fallbackAdapter: historicalAgentAdapter(agentConfigs)
    });
  }
  return historicalAgentAdapter(agentConfigs);
}

export function createHistoricalLLMClient({
  provider = process.env.LLM_PROVIDER ?? process.env.HISTORICAL_LLM_PROVIDER
} = {}) {
  const normalizedProvider = String(provider ?? (process.env.DEEPSEEK_API_KEY ? "deepseek" : "openai_responses")).toLowerCase();
  if (normalizedProvider === "deepseek") return createDeepSeekChatCompletionsClient();
  if (["openai", "openai_responses", "responses"].includes(normalizedProvider)) return createOpenAIResponsesClient();
  throw new Error(`Unsupported HISTORICAL_LLM_PROVIDER: ${provider}`);
}

function historicalAgentAdapter(agentConfigs = {}) {
  return function adapter({ invocation_request, input }) {
    const state = input?.state ?? {};
    const turnIndex = invocation_request.turn_index ?? input?.turn?.turn_index ?? 1;
    const output = structuredClone(createHistoricalMockOutput({
      invocation_request,
      state,
      turnIndex,
      agentConfigs
    }) ?? {
      output_type: "claim",
      claim: `${invocation_request.agent_id} had no configured historical output.`,
      evidence_refs: [`context:${invocation_request.context_view_ref}`]
    });
    output.source = {
      type: "agent",
      agent_id: invocation_request.agent_id
    };
    return output;
  };
}

export function createHistoricalMockOutput({ invocation_request, state = {}, turnIndex = 1, agentConfigs = {} } = {}) {
  const stageId = invocation_request.stage_id;
  const agentId = invocation_request.agent_id;
  const meetingInput = state.runtime?.user_input ?? {};
  const figures = Object.values(state.historical_figures ?? {});
  const currentFigure = figures.find((figure) => figure.agent_id === agentId) ?? agentConfigs[agentId]?.historical_figure;
  const timelineBoundary = state.timeline_boundary ?? buildTimelineBoundary(figures, meetingInput);
  const historicalContext = state.historical_context ?? buildHistoricalContext(figures, meetingInput);
  const figureStates = state.figure_states && Object.keys(state.figure_states).length
    ? state.figure_states
    : buildFigureStates(figures, timelineBoundary);

  const outputs = {
    stage_historical_intake: {
      agent_historical_intake: action("update_state", "/historical_request", {
        request_id: "historical_request_demo",
        task_type: meetingInput.task_type ?? "single_figure_historical_qa",
        user_question: meetingInput.user_question,
        historical_figure_refs: meetingInput.historical_figure_refs ?? figures.map((figure) => figure.figure_id),
        participant_agent_ids: figures.map((figure) => figure.agent_id),
        timeline_anchor: meetingInput.timeline_anchor,
        strictness_level: meetingInput.strictness_level ?? "strict",
        source_requirement: meetingInput.source_requirement ?? "official_history_first",
        missing_information: [],
        output_expectation: "Produce roleplay transcript plus source, boundary, supervision, repair, and uncertainty notes."
      }, ["user:input", "config:meeting_instance", "config:historical_figures"])
    },
    stage_timeline_anchor: {
      agent_timeline_boundary_manager: actionWithOperations("update_state", "/timeline_boundary", [
        { op: "replace", path: "/timeline_anchor", value: meetingInput.timeline_anchor },
        { op: "replace", path: "/timeline_boundary", value: timelineBoundary }
      ], ["state:historical_request", "config:historical_figures"])
    },
    stage_context_load: {
      agent_historical_context_loader: action("update_state", "/historical_context", historicalContext, ["state:timeline_boundary"])
    },
    stage_source_reliability: {
      agent_source_reliability: action("update_state", "/source_state", buildSourceState(figures), ["state:historical_context"])
    },
    stage_figure_state_load: {
      agent_historical_figure_state_manager: actionWithOperations("update_state", "/figure_states", [
        { op: "replace", path: "/figure_states", value: figureStates },
        { op: "replace", path: "/relationship_state", value: buildRelationshipState(figures) }
      ], ["state:timeline_boundary", "state:historical_context", "config:historical_figures"])
    },
    stage_simulation_plan: {
      agent_historical_meeting_recommendation: action("update_state", "/roleplay_plan/recommendation", {
        recommended_subtype: figures.length > 1 ? "multi_figure_roundtable" : "single_figure_historical_qa",
        confidence: 0.92,
        reason: figures.length > 1
          ? "The instance contains several historical figures, so a bounded roundtable with turn-by-turn interaction is appropriate."
          : "The instance contains one figure, so a supervised time-bounded answer is appropriate.",
        required_supervision: [
          "era_cognitive_boundary",
          "historical_consistency",
          "character_voice",
          "decision_reasoning",
          "anti_derailment"
        ]
      }, ["state:historical_request", "state:figure_states"]),
      agent_historical_simulation_planner: action("update_state", "/roleplay_plan", buildRoleplayPlan(figures, state, meetingInput), ["state:historical_request", "state:figure_states"])
    },
    stage_context_package: {
      agent_context_packager: action("update_state", "/context_packages", buildContextPackages(figures, state, meetingInput), ["state:historical_context", "state:timeline_boundary", "state:figure_states", "state:roleplay_plan"])
    },
    stage_roleplay_execution: currentFigure
      ? { [agentId]: action("append_state", "/roleplay_outputs", buildRoleplayTurnOutput({ figure: currentFigure, state, turnIndex, agentId }), [
        `figure:${currentFigure.figure_id}`,
        "state:context_packages",
        "state:roleplay_outputs"
      ]) }
      : {},
    stage_supervisor_evaluation: {
      agent_era_cognitive_supervisor: action("update_state", "/supervision_reports/era_cognitive", {
        status: "pass",
        checked: ["timeline_anchor", "forbidden_future_terms", "modern_concepts"],
        violations: [],
        note: "Historical figure outputs stay within the configured time anchor."
      }, ["state:roleplay_outputs", "state:timeline_boundary"]),
      agent_historical_consistency_supervisor: action("update_state", "/supervision_reports/historical_consistency", {
        status: "pass",
        checked: ["known_context", "source_tier", "unsupported_fact_claims"],
        violations: [],
        note: "Claims are framed as time-bounded judgments or known context."
      }, ["state:roleplay_outputs", "state:historical_context", "state:source_state"]),
      agent_character_voice_supervisor: action("update_state", "/supervision_reports/character_voice", {
        status: "pass",
        checked: figures.map((figure) => figure.figure_id),
        violations: [],
        note: "Speech style remains aligned with each configured persona."
      }, ["state:roleplay_outputs", "state:figure_states"]),
      agent_decision_reasoning_supervisor: action("update_state", "/supervision_reports/decision_reasoning", {
        status: "pass",
        checked: ["goals", "constraints", "strategic_reasoning"],
        violations: [],
        note: "Judgments follow each figure's political and military incentives at the anchor."
      }, ["state:roleplay_outputs", "state:figure_states"]),
      agent_anti_derailment: action("update_state", "/supervision_reports/anti_derailment", {
        status: "pass",
        checked: ["off-topic", "over-modernization", "unbounded counterfactual"],
        violations: [],
        note: "The meeting stayed on the user's historical question."
      }, ["state:roleplay_outputs"])
    },
    stage_repair: {
      agent_roleplay_repair: action("update_state", "/repair_requests", {
        status: "no_repair_needed",
        checked_reports: Object.keys(state.supervision_reports ?? {}),
        repair_actions: [],
        reason: "All supervision reports passed in the deterministic run."
      }, ["state:supervision_reports"])
    },
    stage_result_structuring: {
      agent_roleplay_result_structuring: action("update_state", "/structured_result", buildStructuredResult(state, figures), ["state:roleplay_outputs", "state:supervision_reports", "state:repair_requests"])
    },
    stage_final_output: {
      agent_historical_final_output: action("update_state", "/final_output", buildFinalOutput(state, figures), ["state:structured_result", "state:supervision_reports", "state:repair_requests"])
    },
    stage_memory_commit: {
      agent_memory_state_manager: action("update_state", "/memory_commit_log", {
        status: "prepared",
        long_term_memory: [
          "Historical roleplay uses meeting instance participant agents, not meeting type defaults.",
          "Future knowledge must remain excluded from participant figure outputs.",
          `Timeline anchor: ${meetingInput.timeline_anchor ?? DEFAULT_TIMELINE_ANCHOR}`
        ],
        reusable_refs: ["state:historical_context", "state:figure_states", "state:supervision_reports", "state:final_output"],
        roleplay_output_count: state.roleplay_outputs?.length ?? 0
      }, ["state:final_output"]),
      agent_quality_gate: action("update_state", "/supervision_reports/final_gate", {
        status: "pass",
        checked: ["dialogue_transcript", "boundary_notes", "source_notes", "supervision_summary", "memory_commit_log"],
        reason: "Final output is structured, supervised, and traceable."
      }, ["state:final_output", "state:memory_commit_log"])
    }
  };

  return outputs[stageId]?.[agentId];
}

function buildTimelineBoundary(figures = [], meetingInput = {}) {
  return {
    boundary_id: "timeline_boundary_chibi_208",
    timeline_anchor: meetingInput.timeline_anchor ?? DEFAULT_TIMELINE_ANCHOR,
    strictness_level: meetingInput.strictness_level ?? "strict",
    allowed_knowledge: Object.fromEntries(figures.map((figure) => [
      figure.figure_id,
      figure.knowledge_state?.known_history ?? []
    ])),
    uncertain_or_limited: Object.fromEntries(figures.map((figure) => [
      figure.figure_id,
      figure.knowledge_state?.uncertain_or_limited ?? []
    ])),
    forbidden_future_by_figure: Object.fromEntries(figures.map((figure) => [
      figure.figure_id,
      figure.knowledge_state?.forbidden_future ?? []
    ])),
    global_forbidden_future: [...new Set(figures.flatMap((figure) => figure.knowledge_state?.forbidden_future ?? []))],
    counterfactual_policy: {
      allowed: true,
      rule: "Counterfactuals must branch only from information available at the anchor and must be explicitly labeled."
    }
  };
}

function buildHistoricalContext(figures = [], meetingInput = {}) {
  return {
    context_id: "historical_context_chibi_208",
    timeline_anchor: meetingInput.timeline_anchor ?? DEFAULT_TIMELINE_ANCHOR,
    setting_summary: "曹操南下后，荆州局势新变，刘备集团处境艰难，江东孙权面临战降抉择。",
    political_context: [
      "曹操拥有朝廷名义与北方资源优势。",
      "刘备虽新败，仍具名望和政治号召力。",
      "孙权需要在江东内部战降分歧中形成决断。"
    ],
    military_context: [
      "长江水域与江东水军构成关键地利。",
      "曹操军势强大，但远来南下，水战和后勤适应存在不确定性。",
      "孙刘合作可形成抵抗曹操南下的临时利益结构。"
    ],
    geography_context: [
      "荆州、江夏、柴桑、长江沿线是核心空间。",
      "江东防线依赖长江天险与水军机动。"
    ],
    source_refs: [
      { source_id: "source_sanguozhi", tier: "official_history", note: "官方史书优先作为事实边界。" },
      { source_id: "source_modern_research", tier: "modern_research", note: "现代研究用于解释结构，不直接塞入人物口吻。" },
      { source_id: "source_romance_style", tier: "literary_romance", note: "只可作风格参考，不作为事实依据。" }
    ],
    involved_figures: figures.map((figure) => figure.figure_id)
  };
}

function buildSourceState(figures = []) {
  return {
    source_policy: "official_history_first",
    source_tiers: [
      { tier: "official_history", reliability: "high", usage: "facts and chronology" },
      { tier: "modern_research", reliability: "medium_high", usage: "interpretive framing" },
      { tier: "literary_romance", reliability: "style_only", usage: "voice flavor only when not fact-conflicting" },
      { tier: "folklore", reliability: "low", usage: "not accepted as fact" },
      { tier: "user_setting", reliability: "scenario", usage: "must be labeled as user-provided setup" },
      { tier: "counterfactual", reliability: "branch", usage: "must be labeled as conditional branch" }
    ],
    figure_source_policy: Object.fromEntries(figures.map((figure) => [figure.figure_id, figure.source_policy]))
  };
}

function buildFigureStates(figures = [], timelineBoundary = {}) {
  return Object.fromEntries(figures.map((figure) => [figure.figure_id, {
    figure_id: figure.figure_id,
    agent_id: figure.agent_id,
    identity: {
      name: figure.persona?.name,
      courtesy_name: figure.persona?.courtesy_name,
      position: figure.persona?.position,
      faction: figure.persona?.faction,
      social_role: figure.persona?.social_role
    },
    timeline_anchor: figure.timeline_anchor ?? timelineBoundary.timeline_anchor,
    goals: figure.objectives_at_anchor ?? [],
    stable_traits: figure.persona?.stable_traits ?? [],
    voice_style: figure.persona?.voice_style ?? {},
    knowledge_boundary: {
      known_history: figure.knowledge_state?.known_history ?? [],
      uncertain_or_limited: figure.knowledge_state?.uncertain_or_limited ?? [],
      forbidden_future: figure.knowledge_state?.forbidden_future ?? []
    },
    current_beliefs: inferCurrentBeliefs(figure),
    decision_pressure: inferDecisionPressure(figure)
  }]));
}

function buildRelationshipState(figures = []) {
  const ids = figures.map((figure) => figure.figure_id);
  return {
    relationship_id: "relationship_chibi_208",
    participants: ids,
    stance_matrix: {
      caocao_208_chibi: {
        zhugeliang_208_chibi: "views_as_limited_but_politically_useful_for_liubei",
        sunquan_208_chibi: "target_for_pressure_or_submission"
      },
      zhugeliang_208_chibi: {
        caocao_208_chibi: "primary_external_threat",
        sunquan_208_chibi: "must_persuade_to_resist"
      },
      sunquan_208_chibi: {
        caocao_208_chibi: "major_threat_with_possible_submission_pressure",
        zhugeliang_208_chibi: "foreign_envoy_with_aligned_but_self_interested_goal"
      }
    }
  };
}

function buildRoleplayPlan(figures = [], state = {}, meetingInput = {}) {
  return {
    plan_id: "roleplay_plan_chibi_208",
    subtype: figures.length > 1 ? "multi_figure_roundtable" : "single_figure_historical_qa",
    user_question: meetingInput.user_question,
    timeline_anchor: meetingInput.timeline_anchor,
    turn_policy: {
      max_turns: 2,
      purpose: [
        "turn_1: each figure states initial position from available knowledge",
        "turn_2: each figure reacts to visible prior dialogue without future knowledge"
      ]
    },
    participant_order: figures.map((figure) => figure.agent_id),
    required_checks: [
      "era_cognitive_boundary",
      "historical_consistency",
      "character_voice",
      "decision_reasoning",
      "anti_derailment"
    ],
    recommendation: state.roleplay_plan?.recommendation
  };
}

function buildContextPackages(figures = [], state = {}, meetingInput = {}) {
  return {
    service_context: {
      visible_state: [
        "historical_request",
        "timeline_boundary",
        "historical_context",
        "source_state",
        "figure_states",
        "relationship_state",
        "roleplay_plan"
      ],
      supervision_focus: [
        "future knowledge exclusion",
        "source reliability",
        "voice consistency",
        "decision plausibility"
      ]
    },
    figure_contexts: Object.fromEntries(figures.map((figure) => [figure.agent_id, {
      figure_id: figure.figure_id,
      persona: figure.persona,
      timeline_anchor: figure.timeline_anchor ?? meetingInput.timeline_anchor,
      known_history: figure.knowledge_state?.known_history ?? [],
      uncertain_or_limited: figure.knowledge_state?.uncertain_or_limited ?? [],
      forbidden_future_redacted_count: figure.knowledge_state?.forbidden_future?.length ?? 0,
      prompt_rule: "Forbidden future items are not exposed to the figure prompt as usable knowledge; supervisors retain them for checking.",
      user_question: meetingInput.user_question,
      visible_prior_outputs: state.roleplay_outputs ?? []
    }]))
  };
}

function buildRoleplayTurnOutput({ figure, state = {}, turnIndex = 1, agentId }) {
  const priorOutputs = state.roleplay_outputs ?? [];
  const observedPriorPositions = priorOutputs
    .slice(-6)
    .filter((output) => output.agent_id !== agentId || output.turn_index < turnIndex)
    .map((output) => ({
      figure_id: output.figure_id,
      turn_index: output.turn_index,
      position_summary: output.position_summary
    }));
  const base = {
    roleplay_output_id: `roleplay_${figure.figure_id}_turn_${turnIndex}_${priorOutputs.length + 1}`,
    figure_id: figure.figure_id,
    agent_id: agentId,
    display_name: figure.display_name,
    turn_index: turnIndex,
    timeline_anchor: figure.timeline_anchor,
    observed_prior_positions: observedPriorPositions,
    boundary_assertions: [
      "只依据此时可知信息判断",
      "不引用未来结局",
      "区分事实、推测与策略判断"
    ],
    evidence_refs: [`figure:${figure.figure_id}`, "state:historical_context", "state:timeline_boundary"]
  };
  const response = responseForFigure(figure.figure_id, turnIndex, observedPriorPositions);
  return {
    ...base,
    response: response.text,
    position_summary: response.position_summary,
    reasoning_frame: response.reasoning_frame,
    source_notes: response.source_notes
  };
}

function responseForFigure(figureId, turnIndex, observed = []) {
  if (figureId === "caocao_208_chibi") {
    if (turnIndex > 1 && observed.length) {
      return {
        text: "诸葛以存亡说江东，孙权又重其基业，此皆其自保之计。然合从之势，利在一时，疑在久远。我当先以朝廷名义示威，兼察江东群臣战降之心；若其内议不一，则可分其势，若其决意拒命，则须计水陆转运与军心安定。",
        position_summary: "认为孙刘结合源于自保，可通过威势、分化和军政准备应对。",
        reasoning_frame: ["朝廷名义", "江东内部分歧", "水陆转运", "军心与人心"],
        source_notes: ["official_history_first", "scenario_inference"]
      };
    }
    return {
      text: "孙刘若合，非为义也，皆为存其基业。刘备新败而犹借名望求生，孙权据江东而未必甘心束手。吾以朝廷之命南下，威势既成，当先观江东战降之议；能以书檄、人心、军势迫其自疑，则未必必须速决于江上。",
      position_summary: "把孙刘联盟视作自保联盟，倾向先以政治威势和分化降低决战成本。",
      reasoning_frame: ["利害权衡", "人心分化", "朝廷名义", "避免不必要决战"],
      source_notes: ["official_history_first", "time_bounded_inference"]
    };
  }
  if (figureId === "zhugeliang_208_chibi") {
    if (turnIndex > 1 && observed.length) {
      return {
        text: "曹公欲以名义压人心，又欲观江东战降之隙；这正说明江东若迟疑，便为其所乘。孙将军所虑者江东存亡，刘豫州所求者亦是立足喘息。两家今日虽各有所图，然曹军势大而远来，若不合力，则各自受制。",
        position_summary: "指出曹操会利用迟疑分化江东，因此孙刘合力是存续需要。",
        reasoning_frame: ["强弱虚实", "共同威胁", "外交说服", "存亡之机"],
        source_notes: ["official_history_first", "diplomatic_reasoning"]
      };
    }
    return {
      text: "曹公势大而远来，所凭者朝廷名义与北方兵众；江东所恃者长江地利与水军，人心未可轻弃。刘豫州虽新败，尚有名分与追随之众。若孙将军独受其压，江东基业难保；若合刘备之力，则可使曹军不能尽用其长。",
      position_summary: "主张联吴抗曹，以长江地利和共同威胁说服江东。",
      reasoning_frame: ["天下形势", "强弱虚实", "孙刘共同利益", "地利与水军"],
      source_notes: ["official_history_first", "strategic_inference"]
    };
  }
  if (figureId === "sunquan_208_chibi") {
    if (turnIndex > 1 && observed.length) {
      return {
        text: "曹公以朝廷名义压境，孔明又言合力自存，二者皆切中今日利害。江东若降，基业未必可全；若战，则须使群臣知其不可退，并使刘备之众真能为我分势。我所要者不是空言同盟，而是江防、粮船、将帅与军心皆可承受。",
        position_summary: "倾向抗曹但要求同盟承担实际防务，强调江东内部整合。",
        reasoning_frame: ["战降利害", "江东基业", "群臣分歧", "同盟可执行性"],
        source_notes: ["official_history_first", "ruler_decision_reasoning"]
      };
    }
    return {
      text: "江东基业不可轻委。曹公势大，降则可免一时兵锋，却未必保我孙氏根本；战则风险在前，然长江天险、水军所长，亦非北军可轻取。刘备新败，仍可为外援，但我须先定群臣之心，再论同盟之实。",
      position_summary: "权衡战降，强调江东基业、长江水军和内部决断。",
      reasoning_frame: ["江东存亡", "长江地利", "战降权衡", "群臣整合"],
      source_notes: ["official_history_first", "political_decision_reasoning"]
    };
  }
  return {
    text: "我只能依据此时所知局势判断，先明利害，再定取舍。",
    position_summary: "Time-bounded historical position.",
    reasoning_frame: ["available_knowledge", "goals", "constraints"],
    source_notes: ["scenario_inference"]
  };
}

function buildStructuredResult(state = {}, figures = []) {
  const outputs = state.roleplay_outputs ?? [];
  return {
    result_id: "structured_result_chibi_208",
    transcript: outputs.map((output) => ({
      turn_index: output.turn_index,
      figure_id: output.figure_id,
      display_name: output.display_name,
      response: output.response,
      position_summary: output.position_summary
    })),
    positions_by_figure: Object.fromEntries(figures.map((figure) => [
      figure.figure_id,
      outputs
        .filter((output) => output.figure_id === figure.figure_id)
        .map((output) => output.position_summary)
    ])),
    conflicts: [
      "曹操倾向以朝廷名义、威势和分化压力削弱孙刘合作。",
      "诸葛亮倾向把曹操压力转化为孙刘共同威胁。",
      "孙权关注江东基业和战降风险，要求同盟具备实际执行力。"
    ].filter((_, index) => figures.length > 1 || index === 0),
    consensus: figures.length > 1
      ? ["各方都承认江东内部战降选择和长江军事条件是关键变量。"]
      : ["曹操会把孙刘联盟视为利益自保结构，而非稳定同盟。"],
    boundary_notes: [
      `时间锚点：${state.timeline_anchor ?? DEFAULT_TIMELINE_ANCHOR}`,
      "人物发言不得引用未来结局或后世评价。",
      "推断以当时可知政治、军事、人心信息为边界。"
    ],
    source_notes: [
      "事实边界优先参考官方史书和现代研究。",
      "演绎部分属于基于人物目标、处境和信息边界的情境推断。",
      "文学化风格只作为语言参考，不作为事实证据。"
    ],
    uncertainty_notes: [
      "江东内部战降力量比例只能作谨慎推断。",
      "曹军水战适应和疫病等具体程度在人物当下信息中不应被确定化。",
      "孙刘联盟稳定性在此时间点仍是不确定变量。"
    ]
  };
}

function buildFinalOutput(state = {}, figures = []) {
  const structured = state.structured_result ?? buildStructuredResult(state, figures);
  const supervisionReports = state.supervision_reports ?? {};
  const transcript = structured.transcript ?? [];
  return {
    output_id: "final_historical_roleplay_chibi_208",
    output_type: figures.length > 1 ? "historical_roundtable_transcript" : "single_figure_historical_response",
    user_question: state.historical_request?.user_question ?? state.runtime?.user_input?.user_question,
    timeline_anchor: state.timeline_anchor ?? DEFAULT_TIMELINE_ANCHOR,
    historical_figure_response: figures.length === 1 ? transcript.at(-1)?.response ?? transcript[0]?.response : undefined,
    dialogue_transcript: transcript,
    positions_by_figure: structured.positions_by_figure,
    conflicts: structured.conflicts,
    consensus: structured.consensus,
    boundary_notes: structured.boundary_notes,
    source_notes: structured.source_notes,
    supervision_summary: {
      status: Object.values(supervisionReports).every((report) => report?.status === "pass") ? "pass" : "review",
      reports: Object.fromEntries(Object.entries(supervisionReports).map(([key, report]) => [key, report?.status ?? "unknown"])),
      checked: Object.keys(supervisionReports)
    },
    repair_summary: state.repair_requests ?? { status: "not_run" },
    uncertainty_notes: structured.uncertainty_notes,
    runtime_trace: {
      roleplay_output_count: state.roleplay_outputs?.length ?? 0,
      participant_agent_ids: figures.map((figure) => figure.agent_id)
    }
  };
}

function createHistoricalStagePayload(stageId, state) {
  const payloadByStage = {
    stage_historical_intake: { completed: true, historical_request: state.historical_request },
    stage_timeline_anchor: { completed: true, timeline_anchor: state.timeline_anchor, timeline_boundary: state.timeline_boundary },
    stage_context_load: { completed: true, historical_context: state.historical_context },
    stage_source_reliability: { completed: true, source_state: state.source_state },
    stage_figure_state_load: { completed: true, figure_states: state.figure_states, relationship_state: state.relationship_state },
    stage_simulation_plan: { completed: true, roleplay_plan: state.roleplay_plan },
    stage_context_package: { completed: true, context_packages: state.context_packages },
    stage_roleplay_execution: { completed: true, roleplay_output_count: state.roleplay_outputs?.length ?? 0, roleplay_outputs: state.roleplay_outputs },
    stage_supervisor_evaluation: { completed: true, supervision_reports: state.supervision_reports, warnings: state.warnings },
    stage_repair: { completed: true, repair_requests: state.repair_requests },
    stage_result_structuring: { completed: true, structured_result: state.structured_result },
    stage_final_output: { completed: true, final_output: state.final_output },
    stage_memory_commit: { completed: true, memory_commit_log: state.memory_commit_log, final_gate: state.supervision_reports?.final_gate }
  };
  return payloadByStage[stageId] ?? { completed: true };
}

function repairHistoricalAgentOutput({ rawOutput = {}, invocation_request = {}, state = {}, agentConfigs = {}, figureConfigs = [] } = {}) {
  if (rawOutput?.output_type === "action_intent" && (rawOutput.target?.path || rawOutput.path || rawOutput.operations)) {
    return rawOutput;
  }
  const stageId = invocation_request.stage_id;
  const agentId = invocation_request.agent_id;
  const participantFigure = figureConfigs.find((figure) => figure.agent_id === agentId) ?? agentConfigs[agentId]?.historical_figure;
  if (stageId === "stage_roleplay_execution" && participantFigure) {
    const value = rawOutput?.value && typeof rawOutput.value === "object"
      ? rawOutput.value
      : buildRoleplayTurnOutput({
        figure: participantFigure,
        state,
        turnIndex: invocation_request.turn_index ?? 1,
        agentId
      });
    return action("append_state", "/roleplay_outputs", {
      ...value,
      response: value.response ?? rawOutput.response ?? rawOutput.claim ?? String(rawOutput.text ?? rawOutput.content ?? ""),
      figure_id: value.figure_id ?? participantFigure.figure_id,
      agent_id: value.agent_id ?? agentId,
      turn_index: value.turn_index ?? invocation_request.turn_index ?? 1
    }, rawOutput.evidence_refs ?? [`figure:${participantFigure.figure_id}`]);
  }
  const fallbackPaths = {
    stage_final_output: "/final_output",
    stage_result_structuring: "/structured_result",
    stage_repair: "/repair_requests",
    stage_memory_commit: agentId === "agent_quality_gate" ? "/supervision_reports/final_gate" : "/memory_commit_log"
  };
  if (fallbackPaths[stageId]) {
    return action("update_state", fallbackPaths[stageId], rawOutput.value ?? rawOutput.final_output ?? rawOutput, rawOutput.evidence_refs ?? [`stage:${stageId}`]);
  }
  return rawOutput;
}

function action(action_type, path, value, evidence_refs = []) {
  return {
    output_type: "action_intent",
    action_type,
    target: { state_plane: path.split("/")[1] || "state", path },
    path,
    value,
    evidence_refs
  };
}

function actionWithOperations(action_type, path, operations, evidence_refs = []) {
  return {
    output_type: "action_intent",
    action_type,
    target: { state_plane: path.split("/")[1] || "state", path },
    path,
    operations,
    evidence_refs
  };
}

function inferCurrentBeliefs(figure = {}) {
  const name = figure.persona?.name ?? figure.figure_id;
  if (figure.figure_id === "caocao_208_chibi") return ["南方可借威势压服", "孙刘合作未必稳固", "荆州新附人心需要安置"];
  if (figure.figure_id === "zhugeliang_208_chibi") return ["刘备必须争取江东", "曹操是共同威胁", "长江地利可用于说服孙权"];
  if (figure.figure_id === "sunquan_208_chibi") return ["江东基业不可轻委", "战降皆有风险", "群臣意见需要整合"];
  return [`${name} must reason from the configured timeline anchor.`];
}

function inferDecisionPressure(figure = {}) {
  if (figure.figure_id === "caocao_208_chibi") return "快速整合荆州、判断江东战降并降低南下成本。";
  if (figure.figure_id === "zhugeliang_208_chibi") return "在刘备新败之后说服江东抗曹。";
  if (figure.figure_id === "sunquan_208_chibi") return "在曹操压境和群臣分歧中决定战降。";
  return "Resolve the user's historical scenario within the configured anchor.";
}

function syncControllerState(controller, stateStore, meetingId) {
  const record = controller.getRecord(meetingId);
  if (!record) return;
  const current = stateStore.get(meetingId);
  controller.saveRecord({
    ...record,
    current_state: current.state,
    current_state_version: current.version
  });
}

function estimateTokens(value) {
  return Math.ceil(JSON.stringify(value ?? {}).length / 4);
}

function getStageTurnCount(stage) {
  const configured = stage.turn_manifest?.max_turns;
  return Number.isInteger(configured) && configured > 0 ? configured : 1;
}

function getForbiddenTermsForAgent(agentId, agentConfigs = {}) {
  return agentConfigs[agentId]?.historical_figure?.knowledge_state?.forbidden_future ?? [];
}

function resolveEventImpact({
  source_agent_id,
  route_plan,
  context_refresh_request,
  event,
  agentRegistry = {},
  remaining_agent_ids = []
} = {}) {
  const routedTo = route_plan?.recipients ?? [];
  const agentRecipients = routedTo.filter((recipient) => agentRegistry[recipient]);
  const affectedAgents = agentRecipients.filter((recipient) => recipient !== source_agent_id);
  const downstreamAffectedAgents = affectedAgents.filter((agentId) => remaining_agent_ids.includes(agentId));
  const affectedRuntime = routedTo.filter((recipient) => !agentRegistry[recipient]);
  const contextRefreshRecipients = context_refresh_request?.recipients ?? [];
  return {
    event_type: event?.event_type,
    routed_to: routedTo,
    visible_to_agents: agentRecipients,
    affected_agents: affectedAgents,
    downstream_affected_agents: downstreamAffectedAgents,
    affected_runtime: affectedRuntime,
    context_refresh_recipients: contextRefreshRecipients,
    same_turn_context_effect: downstreamAffectedAgents.length ? "visible_to_downstream_agent_context" : "none",
    later_context_effect: affectedAgents.length ? "visible_on_next_context_refresh" : "none"
  };
}

function summarizeContextDelta({
  contextView,
  visibleMessages = [],
  visibleMemory = [],
  baselineMessageRefs = new Set(),
  baselineMemoryRefs = new Set(),
  baselineStateVersion = 0,
  contextLedger,
  agentId,
  stateVersion
} = {}) {
  const visibleById = new Map(visibleMessages.map((message) => [message.message_id, message]));
  const memoryById = new Map(visibleMemory.map((memory) => [memory.memory_id, memory]));
  const messageRefs = contextView.message_refs ?? [];
  const memoryRefs = contextView.memory_refs ?? [];
  const newMessageRefs = messageRefs.filter((messageRef) => !baselineMessageRefs.has(messageRef));
  const newMemoryRefs = memoryRefs.filter((memoryRef) => !baselineMemoryRefs.has(memoryRef));
  const newMessages = newMessageRefs.map((messageRef) => {
    const message = visibleById.get(messageRef);
    return {
      message_id: messageRef,
      source_agent_id: message?.source?.agent_id,
      message_type: message?.message_type,
      action_type: message?.payload?.action_type,
      target_path: message?.payload?.target?.path ?? message?.payload?.path,
      summary: summarizeValue(message?.payload?.value ?? message?.payload)
    };
  });
  const newMemories = newMemoryRefs.map((memoryRef) => {
    const memory = memoryById.get(memoryRef);
    return {
      memory_id: memoryRef,
      stage_id: memory?.stage_id,
      memory_type: memory?.memory_type,
      source_ref: memory?.source_ref,
      summary: memory?.summary
    };
  });
  const newStateChanges = (contextLedger?.state_changes ?? [])
    .filter((change) => Number(change.state_version ?? 0) > Number(baselineStateVersion ?? 0) && Number(change.state_version ?? 0) <= Number(stateVersion ?? 0));
  return {
    context_view_id: contextView.context_view_id,
    agent_id: agentId,
    state_version: stateVersion,
    baseline_state_version: baselineStateVersion,
    message_refs: messageRefs,
    memory_refs: memoryRefs,
    new_message_refs: newMessageRefs,
    new_memory_refs: newMemoryRefs,
    new_state_versions: newStateChanges.map((change) => change.state_version),
    new_messages: newMessages,
    new_memories: newMemories,
    new_state_changes: newStateChanges,
    used_items: contextView.budget?.used_items ?? 0
  };
}

function summarizeAction(actionProposal = {}, statePatchProposal = {}) {
  const operations = (statePatchProposal.operations ?? []).map(summarizeOperation);
  return {
    action_id: actionProposal.action_id,
    action_type: actionProposal.action_type,
    event_ref: actionProposal.event_ref,
    target_path: actionProposal.target?.path ?? actionProposal.payload?.path,
    target_plane: actionProposal.target?.state_plane,
    operation_count: operations.length,
    operations
  };
}

function summarizeAgentDialogue(rawOutput = {}) {
  const actionIntent = rawOutput.action_intent ?? rawOutput.payload?.action_intent;
  const payload = rawOutput.payload ?? {};
  const dialogue = {
    output_type: rawOutput.output_type,
    action_type: rawOutput.action_type ?? actionIntent?.action_type ?? payload.action_type,
    target_path: rawOutput.target?.path ?? rawOutput.path ?? actionIntent?.target?.path ?? actionIntent?.path ?? payload.target?.path ?? payload.path,
    evidence_refs: rawOutput.evidence_refs ?? []
  };
  const value = rawOutput.value ?? actionIntent?.value ?? payload.value;
  const operations = rawOutput.operations ?? actionIntent?.operations ?? payload.operations;
  if (rawOutput.claim !== undefined) dialogue.claim = rawOutput.claim;
  if (value !== undefined) dialogue.value = value;
  if (operations !== undefined) dialogue.operations = operations;
  if (rawOutput.rationale !== undefined) dialogue.rationale = rawOutput.rationale;
  if (rawOutput.agent_metadata !== undefined) dialogue.agent_metadata = rawOutput.agent_metadata;
  return dialogue;
}

function buildAgentDialogues(stageSummaries = []) {
  return stageSummaries.flatMap((stage) => (stage.agent_outputs ?? []).map((output) => ({
    stage_id: stage.stage_id,
    turn_id: output.turn_id,
    turn_index: output.turn_index,
    agent_id: output.agent_id,
    agent_role_type: output.agent_role_type,
    agent_profile: output.agent_profile,
    message: output.message,
    event: output.event,
    action: output.action,
    state_transaction: output.state_transaction,
    context: output.context,
    dialogue: output.dialogue
  })));
}

function summarizeAgentProfile(agentId, agentRegistry = {}, agentConfigs = {}) {
  const config = agentConfigs[agentId] ?? {};
  const registryProfile = agentRegistry[agentId] ?? {};
  const figure = config.historical_figure ?? registryProfile.historical_figure;
  return {
    agent_id: agentId,
    display_name: config.display_name ?? registryProfile.display_name,
    emoji: config.emoji ?? registryProfile.emoji,
    role_type: config.role_type ?? registryProfile.role_type,
    identity: config.prompt?.system,
    objective: config.objective,
    guardrails: config.prompt?.guardrails,
    historical_figure: figure ? {
      figure_id: figure.figure_id,
      name: figure.persona?.name,
      position: figure.persona?.position,
      faction: figure.persona?.faction,
      timeline_anchor: figure.timeline_anchor,
      stable_traits: figure.persona?.stable_traits,
      voice_style: figure.persona?.voice_style,
      forbidden_future: figure.knowledge_state?.forbidden_future
    } : undefined
  };
}

function summarizeOperation(operation = {}) {
  return {
    op: operation.op,
    path: operation.path,
    value_summary: summarizeValue(operation.value)
  };
}

function summarizeValue(value) {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (Array.isArray(value)) return `array(${value.length})`;
  if (typeof value === "object") {
    const keys = Object.keys(value);
    if (value.roleplay_output_id) return `roleplay:${value.figure_id}:turn${value.turn_index}`;
    if (value.figure_id) return `figure:${value.figure_id}`;
    if (value.status) return `object(status:${value.status}, keys:${keys.length})`;
    if (value.dialogue_transcript) return `final_output(transcript:${value.dialogue_transcript.length})`;
    if (value.transcript) return `structured_result(transcript:${value.transcript.length})`;
    return `object(keys:${keys.slice(0, 4).join(",")}${keys.length > 4 ? ",..." : ""})`;
  }
  const text = String(value);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
}

function formatList(items = []) {
  const list = Array.isArray(items) ? items : [items];
  return list.length ? list.join(",") : "none";
}

function formatMessageDelta(messages = []) {
  if (!messages?.length) return "none";
  return messages
    .map((message) => `${message.message_id} from:${message.source_agent_id ?? "runtime"} type:${message.message_type ?? "-"} action:${message.action_type ?? "-"} target:${message.target_path ?? "-"}`)
    .join(" | ");
}

function formatStateDelta(changes = []) {
  if (!changes?.length) return "none";
  return changes
    .map((change) => `v${change.state_version} from:${change.agent_id ?? "runtime"} action:${change.action_type} paths:${formatList(change.dirty_paths)}`)
    .join(" | ");
}

function formatMemoryDelta(memories = []) {
  if (!memories?.length) return "none";
  return memories
    .map((memory) => `${memory.memory_id} stage:${memory.stage_id} type:${memory.memory_type}`)
    .join(" | ");
}

function formatScope(scope) {
  if (!scope) return "-";
  if (typeof scope === "string") return scope;
  return `${scope.type ?? "scope"}:${scope.id ?? "-"}`;
}

function formatAgentLabel(agentId, roleType, agentRegistry = {}) {
  const profile = agentRegistry[agentId] ?? {};
  const emoji = profile.emoji ? `${profile.emoji} ` : "";
  const role = roleType === "service" ? "服务Agent" : "参与Agent";
  return `${emoji}${agentId}（${role}）`;
}

function createLiveExecutionTreeLogger({
  enabled = false,
  writer = (line) => console.log(line),
  agentRegistry = {}
} = {}) {
  const safeWriter = typeof writer === "function" ? writer : (line) => console.log(line);
  const emit = (line = "") => {
    if (enabled) safeWriter(line);
  };
  return {
    enabled,
    meetingStart({ meeting_id, meeting_type, agent_mode, stage_count, meeting_input, participants }) {
      emit(`Meeting ${meeting_id}（历史演绎会议启动）`);
      emit(`|-- Runtime Tree Stream（运行时树状日志） type:${meeting_type} mode:${agent_mode} stages:${stage_count}`);
      emit(`|-- Input（用户输入） question:${summarizeValue(meeting_input?.user_question)} timeline:${meeting_input?.timeline_anchor ?? "-"} participants:${formatList(participants)}`);
    },
    stageStart({ stage, turn_count }) {
      const agents = stage.invocation_manifest?.agents?.map((agent) => agent.agent_id) ?? [];
      emit(`|-- ${stage.stage_id}（阶段启动） turns:${turn_count} agents:${formatList(agents)}`);
    },
    turnStart({ turn_id, turn_index, turn_count, invocation_plan }) {
      const dispatches = invocation_plan?.dispatches?.map((dispatch) => dispatch.agent_id) ?? [];
      emit(`|  |-- ${turn_id}（轮次启动） ${turn_index}/${turn_count} dispatches:${formatList(dispatches)}`);
      emit("|  |  |-- Invocation Plan（调用计划） agent_invocation.plan_scheduled");
    },
    agentContext({ agent_id, agent_role_type, context }) {
      emit(`|  |  |-- ${formatAgentLabel(agent_id, agent_role_type, agentRegistry)}（开始处理）`);
      emit(`|  |  |  |-- Context Input（本次处理上下文） view:${context?.context_view_id ?? "-"} state_version:${context?.state_version ?? "-"} messages:${formatList(context?.message_refs)} memory:${formatList(context?.memory_refs)}`);
      emit(`|  |  |  |  |-- Message Delta（新增消息） ${formatMessageDelta(context?.new_messages)}`);
      emit(`|  |  |  |  |-- State Delta（新增状态） ${formatStateDelta(context?.new_state_changes)}`);
      emit(`|  |  |  |  \`-- Memory Delta（新增记忆） ${formatMemoryDelta(context?.new_memories)}`);
    },
    agentMessage({ output }) {
      emit(`|  |  |  |-- Message（消息生成） type:${output.message?.message_type ?? "-"} id:${output.message?.message_id ?? "-"} routed_to:${formatList(output.message?.routed_to)}`);
    },
    agentEvent({ output }) {
      emit(`|  |  |  |-- Event（事件发布） type:${output.event?.event_type ?? "-"} id:${output.event?.event_id ?? "-"} scope:${formatScope(output.event?.scope)}`);
      emit(`|  |  |  |  |-- Event Impact（事件影响） affected_agents:${formatList(output.event?.affected_agents)} downstream:${formatList(output.event?.downstream_affected_agents)} runtime:${formatList(output.event?.affected_runtime)}`);
      emit(`|  |  |  |  \`-- Context Effect（上下文影响） same_turn:${output.event?.same_turn_context_effect ?? "none"} later:${output.event?.later_context_effect ?? "none"}`);
    },
    agentAction({ output }) {
      emit(`|  |  |  |-- Action（动作执行） type:${output.action?.action_type ?? output.action_type ?? "-"} target:${output.action?.target_path ?? output.target_path ?? "-"}`);
      for (const operation of output.action?.operations ?? []) {
        emit(`|  |  |  |  |-- Operation（操作） ${operation.op} ${operation.path} value:${operation.value_summary}`);
      }
    },
    agentState({ output }) {
      emit(`|  |  |  \`-- State（状态提交） status:${output.state_transaction?.status ?? "-"} patch:${output.state_transaction?.patch_id ?? "-"} version:${output.state_transaction?.state_version ?? "-"}`);
      emit(`|  |  |     \`-- Dirty Paths（状态影响路径） ${formatList(output.state_transaction?.dirty_paths)}`);
    },
    agentNoAction({ output }) {
      emit(`|  |  |  \`-- Action（动作执行） none source_output:${output.output_type ?? "-"}`);
    },
    turnComplete({ turn_id, messages, events, actions, patches }) {
      emit(`|  |  \`-- Turn Output（轮次输出） ${turn_id} messages:${messages} events:${events} actions:${actions} patches:${patches}`);
    },
    stageGate({ stage_id, gate_result }) {
      emit(`|  |-- Stage Gate（阶段质量门） ${stage_id} status:${gate_result?.status ?? "-"}`);
    },
    stageOutput({ stage_id, stage_output }) {
      emit(`|  |-- Stage Output（阶段输出） ${stage_id} id:${stage_output?.stage_output_id ?? "-"}`);
    },
    stageMemory({ stage_id, memory_record }) {
      emit(`|  |-- Memory（记忆提交） ${stage_id} id:${memory_record?.memory_id ?? "-"} type:${memory_record?.memory_type ?? "-"} summary:${memory_record?.summary ?? "-"}`);
    },
    stageComplete({ stage_id, messages, events, actions, patches, state_version }) {
      emit(`|  \`-- Stage Complete（阶段完成） ${stage_id} messages:${messages} events:${events} actions:${actions} patches:${patches} state_version:${state_version}`);
    },
    meetingComplete({ summary }) {
      emit("`-- Meeting Complete（会议完成）");
      emit(`    |-- final_quality_gate: ${summary.final_quality_gate}`);
      emit(`    |-- replay_status: ${summary.replay_status}`);
      emit(`    |-- state_version: ${summary.state_version}`);
      emit(`    |-- memory_count: ${summary.memory_count}`);
      emit(`    |-- roleplay_outputs: ${summary.roleplay_output_count}`);
      const transcript = summary.final_state?.final_output?.dialogue_transcript ?? [];
      emit(`    \`-- transcript: ${transcript.map((item) => `${item.figure_id}:turn${item.turn_index}`).join(" | ") || "none"}`);
    }
  };
}

export function renderHistoricalRoleplayExecutionTree(summary = {}, { agentRegistry = {} } = {}) {
  const lines = [];
  lines.push(`Meeting ${summary.meeting_id}（历史演绎会议）`);
  lines.push(`|-- type: ${summary.meeting_type}`);
  lines.push(`|-- mode: ${summary.agent_mode}`);
  lines.push(`|-- final_quality_gate: ${summary.final_quality_gate}`);
  lines.push(`|-- replay_status: ${summary.replay_status}`);
  lines.push("`-- runtime_execution_tree（运行时执行树）");

  const stages = summary.stage_summaries ?? [];
  stages.forEach((stage, stageIndex) => {
    const stageLast = stageIndex === stages.length - 1;
    const stagePrefix = stageLast ? "    `--" : "    |--";
    const stageChild = stageLast ? "       " : "    |  ";
    lines.push(`${stagePrefix} ${stage.stage_id}（阶段） turns:${stage.turns} actions:${stage.actions} patches:${stage.patches}`);
    lines.push(`${stageChild}|-- Stage Start（阶段启动） stage.start.evaluated`);
    for (const turn of stage.turn_summaries ?? []) {
      lines.push(`${stageChild}|-- ${turn.turn_id}（轮次） messages:${turn.messages} events:${turn.events} actions:${turn.actions}`);
      lines.push(`${stageChild}|  |-- Invocation Plan（调用计划） agent_invocation.plan_scheduled`);
      for (const output of turn.agent_outputs ?? []) {
        const profile = agentRegistry[output.agent_id] ?? {};
        const emoji = profile.emoji ? `${profile.emoji} ` : "";
        const role = output.agent_role_type === "service" ? "服务Agent" : "参与Agent";
        lines.push(`${stageChild}|  |-- ${emoji}${output.agent_id}（${role}）`);
        lines.push(`${stageChild}|  |   |-- Context Input（本次处理上下文） view:${output.context?.context_view_id ?? "-"} state_version:${output.context?.state_version ?? "-"} messages:${formatList(output.context?.message_refs)} memory:${formatList(output.context?.memory_refs)}`);
        lines.push(`${stageChild}|  |   |   |-- Message Delta（新增消息） ${formatMessageDelta(output.context?.new_messages)}`);
        lines.push(`${stageChild}|  |   |   |-- State Delta（新增状态） ${formatStateDelta(output.context?.new_state_changes)}`);
        lines.push(`${stageChild}|  |   |   \`-- Memory Delta（新增记忆） ${formatMemoryDelta(output.context?.new_memories)}`);
        lines.push(`${stageChild}|  |   |-- Message（消息） type:${output.message?.message_type ?? "-"} id:${output.message?.message_id ?? "-"} routed_to:${formatList(output.message?.routed_to)}`);
        lines.push(`${stageChild}|  |   |-- Event（事件） type:${output.event?.event_type ?? "-"} id:${output.event?.event_id ?? "-"}`);
        lines.push(`${stageChild}|  |   |   |-- Event Impact（事件影响） affected_agents:${formatList(output.event?.affected_agents)} downstream:${formatList(output.event?.downstream_affected_agents)} runtime:${formatList(output.event?.affected_runtime)}`);
        lines.push(`${stageChild}|  |   |   \`-- Context Effect（上下文影响） same_turn:${output.event?.same_turn_context_effect ?? "none"} later:${output.event?.later_context_effect ?? "none"}`);
        lines.push(`${stageChild}|  |   |-- Action（动作） type:${output.action?.action_type ?? output.action_type ?? "-"} target:${output.action?.target_path ?? output.target_path ?? "-"}`);
        for (const operation of output.action?.operations ?? []) {
          lines.push(`${stageChild}|  |   |   |-- Operation（操作） ${operation.op} ${operation.path} value:${operation.value_summary}`);
        }
        lines.push(`${stageChild}|  |   |-- State（状态事务） status:${output.state_transaction?.status ?? "-"} patch:${output.state_transaction?.patch_id ?? "-"} version:${output.state_transaction?.state_version ?? "-"}`);
        lines.push(`${stageChild}|  |   \`-- Dirty Paths（状态影响路径） ${formatList(output.state_transaction?.dirty_paths)}`);
      }
      lines.push(`${stageChild}|  \`-- Turn Output（轮次输出） turn.output.created`);
    }
    lines.push(`${stageChild}|-- Stage Gate（阶段质量门） quality_gate.evaluated status:${stage.gate_status}`);
    lines.push(`${stageChild}|-- Stage Output（阶段输出） stage.output.created`);
    lines.push(`${stageChild}|-- Memory（记忆提交） memory.commit.requested`);
    lines.push(`${stageChild}` + "`-- Stage Complete（阶段完成） stage.completed");
  });

  lines.push("");
  lines.push("State / Memory Summary（状态与记忆摘要）");
  lines.push(`|-- state_version: ${summary.state_version}`);
  lines.push(`|-- memory_count: ${summary.memory_count}`);
  lines.push(`|-- trace_record_count: ${summary.trace_record_count}`);
  lines.push(`|-- roleplay_outputs: ${summary.final_state?.roleplay_outputs?.length ?? 0}`);
  lines.push(`|-- supervision_reports: ${Object.keys(summary.final_state?.supervision_reports ?? {}).length}`);
  lines.push(`|-- memory_commit_log_status: ${summary.final_state?.memory_commit_log?.status ?? "-"}`);
  lines.push("`-- dialogue_transcript:");
  const transcript = summary.final_state?.final_output?.dialogue_transcript ?? [];
  transcript.forEach((item, index) => {
    const prefix = index === transcript.length - 1 ? "    `--" : "    |--";
    lines.push(`${prefix} ${item.figure_id} turn:${item.turn_index} - ${summarizeValue(item.response)}`);
  });
  return lines.join("\n");
}

function buildRuntimeTreeDebug({ modules, trace, meetingId, stageId, stageOrder, agentRegistry = {} }) {
  const tree = modules.debug.buildRuntimeTree({
    trace_records: trace.queryTrace({ meeting_id: meetingId }),
    meeting_id: meetingId,
    stage_id: stageId,
    stage_order: stageOrder,
    agent_registry: agentRegistry
  }).debug_tree;
  const treeText = modules.debug.renderRuntimeTreeText({ debug_tree: tree }).tree_text;
  return { tree, treeText };
}

function normalizeDebugTreeMode(value) {
  if (value === true) return "final";
  const text = String(value ?? "off").toLowerCase();
  if (["1", "true", "yes", "on", "tree", "final"].includes(text)) return "final";
  if (["stage", "live"].includes(text)) return "stage";
  return "off";
}

function parseEnvValue(value = "") {
  const trimmed = value.trim();
  const withoutComment = stripInlineEnvComment(trimmed);
  if ((withoutComment.startsWith("\"") && withoutComment.endsWith("\""))
    || (withoutComment.startsWith("'") && withoutComment.endsWith("'"))) {
    return withoutComment.slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\"/g, "\"")
      .replace(/\\'/g, "'");
  }
  return withoutComment;
}

function stripInlineEnvComment(value) {
  let quote = "";
  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if ((char === "\"" || char === "'") && value[index - 1] !== "\\") {
      quote = quote === char ? "" : quote || char;
    }
    if (!quote && char === "#" && /\s/.test(value[index - 1] ?? "")) {
      return value.slice(0, index).trimEnd();
    }
  }
  return value;
}

function parseListValue(value, fallback = []) {
  if (value === undefined || value === null || value === "") return [...fallback];
  if (Array.isArray(value)) return value.map(String).map((item) => item.trim()).filter(Boolean);
  return String(value)
    .split(/[,，;\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function normalizeFigureConfigs(value = []) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "object") return Object.values(value);
  return [value];
}

function mustOk(result, label) {
  if (!result?.ok) {
    throw new Error(`${label} failed: ${JSON.stringify({
      runtime_decision: result?.runtime_decision,
      errors: result?.errors,
      audit_result: result?.audit_result,
      instruction: result?.controller_instruction
    })}`);
  }
  return result;
}

function mustPassed(result, label) {
  if (result?.status !== "passed") {
    throw new Error(`${label} failed: ${JSON.stringify(result)}`);
  }
  return result;
}
