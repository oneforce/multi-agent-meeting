import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { InteractiveDebugger } from "../src/modules/debug-interactive/index.js";
import {
  ActionStatePatchPipeline,
  AgentInvocationGateway,
  AgentInvocationScheduler,
  AgentOutputNormalizer,
  AgentOutputProtocol,
  ArtifactObjectRegistry,
  CandidateLifecycleManager,
  ClaimEvidenceAssumptionStore,
  ConcurrencyLockManager,
  ContextBudgetManager,
  ContextRefreshManager,
  createDeepSeekChatCompletionsClient,
  DebugReplayConsole,
  EventInterruptPolicy,
  EventService,
  createLLMAgentAdapter,
  createOpenAIResponsesClient,
  InMemoryStateStore,
  IssueConflictDecisionRegistry,
  KnowledgeBoundaryManager,
  loadAgentConfigMap,
  loadMeetingInstanceConfig,
  loadMeetingTypeTemplate,
  MeetingController,
  MeetingTypeService,
  MemoryCommitPipeline,
  MessageSystem,
  MessageToEventConverter,
  QualityGateArbiter,
  ResourceGovernor,
  RuntimeKernel,
  RuntimeManifestCompiler,
  RuntimePatchImpactAnalysis,
  RuntimePermissionCapability,
  StageTurnOutputManager,
  StateTransactionManager,
  TimelineBranchManager,
  TraceReplayAudit,
  VisibilityPermissionRuntime
} from "../src/index.js";

const MEETING_ID = "meeting_brainstorm_demo";
const TRACE_CONTEXT = {
  trace_id: "trace_brainstorm_demo",
  correlation_id: "corr_brainstorm_demo"
};

export const brainstormMeetingTypeTemplate = loadMeetingTypeTemplate("brainstorm");
export const defaultBrainstormMeetingInstance = loadMeetingInstanceConfig("brainstorm-default");

const PARTICIPANT_AGENT_IDS = [
  "agent_facilitator",
  "agent_ideator_a",
  "agent_ideator_b",
  "agent_evaluator"
];

const DEFAULT_DIVERGENCE_AGENT_IDS = [
  "agent_ideator_a",
  "agent_ideator_b"
];

const SERVICE_AGENT_IDS = [
  "agent_meeting_intake",
  "agent_meeting_recommendation",
  "agent_meeting_planner",
  "agent_meeting_controller",
  "agent_context_packager",
  "agent_divergence_supervisor",
  "agent_convergence_supervisor",
  "agent_creativity_quality_judge",
  "agent_anti_derailment",
  "agent_idea_structuring",
  "agent_final_output",
  "agent_memory_state_manager",
  "agent_user_intervention_handler",
  "agent_quality_gate"
];

const ALL_AGENT_IDS = [...PARTICIPANT_AGENT_IDS, ...SERVICE_AGENT_IDS];
const AGENT_CONFIGS = loadAgentConfigMap();

const DEFAULT_BRAINSTORM_INPUT = {
  user_goal: "Run a brainstorm for activation ideas.",
  raw_text: "We need a practical brainstorm with divergent ideas, clustering, evaluation, and a final action plan.",
  expected_output: "selected concepts and next experiments",
  object_type: "growth_campaign",
  audience: "New team admins at small companies.",
  constraints: ["No discounting", "Ship a lightweight experiment first"],
  explicit_meeting_type: "brainstorm"
};

export function createBrainstormAgentRegistry({
  participantAgentIds = PARTICIPANT_AGENT_IDS,
  serviceAgentIds = SERVICE_AGENT_IDS,
  agentConfigs = AGENT_CONFIGS
} = {}) {
  const allAgentIds = [...new Set([...participantAgentIds, ...serviceAgentIds])];
  return Object.fromEntries(allAgentIds.map((agentId) => [
    agentId,
    {
      display_name: agentConfigs[agentId]?.display_name,
      emoji: agentConfigs[agentId]?.emoji,
      role_type: agentConfigs[agentId]?.role_type ?? (serviceAgentIds.includes(agentId) ? "service" : "participant"),
      required_capabilities: ["agent.invoke"]
    }
  ]));
}

export function createBrainstormMeetingInstanceConfig({
  baseInstance = defaultBrainstormMeetingInstance,
  participantAgentIds,
  serviceAgentIds,
  divergenceAgentIds,
  stageAgents
} = {}) {
  const instance = structuredClone(baseInstance);
  if (participantAgentIds) instance.participant_agent_ids = [...participantAgentIds];
  if (serviceAgentIds) instance.service_agent_ids = [...serviceAgentIds];
  if (stageAgents) instance.stage_agents = Object.fromEntries(Object.entries(stageAgents).map(([stageId, agents]) => [stageId, [...agents]]));
  if (divergenceAgentIds) {
    instance.stage_agents.stage_first_divergence = [...divergenceAgentIds];
    instance.stage_agents.stage_second_divergence = [...divergenceAgentIds];
    instance.participant_agent_ids = [...divergenceAgentIds];
  }
  return instance;
}

export const brainstormAgentRegistry = createBrainstormAgentRegistry();

export const brainstormInitialState = {
  brief: {
    challenge: DEFAULT_BRAINSTORM_INPUT.user_goal,
    raw_text: DEFAULT_BRAINSTORM_INPUT.raw_text,
    audience: DEFAULT_BRAINSTORM_INPUT.audience,
    expected_output: DEFAULT_BRAINSTORM_INPUT.expected_output,
    object_type: DEFAULT_BRAINSTORM_INPUT.object_type,
    constraints: DEFAULT_BRAINSTORM_INPUT.constraints
  },
  ideas: {
    raw: [],
    structured: [],
    clusters: [],
    evaluations: []
  },
  intake: null,
  recommendation: null,
  meeting_plan: null,
  constraints: null,
  context_packages: {},
  quality_reports: {},
  evaluation_criteria: null,
  final_candidates: [],
  warnings: [],
  user_interventions: [],
  decision: {},
  final_output: null,
  memory_commit_log: null,
  message_index: {},
  stage_outputs: {},
  stage_agents: {
    stage_intake: ["agent_meeting_intake", "controller"],
    stage_recommend: ["agent_meeting_recommendation", "controller"],
    stage_plan: ["agent_meeting_planner", "controller"],
    stage_frame: ["agent_meeting_controller", "agent_context_packager", "controller"],
    stage_constraints: ["agent_context_packager", "controller"],
    stage_first_divergence: ["agent_ideator_a", "agent_ideator_b", "controller"],
    stage_divergence_quality_check: ["agent_divergence_supervisor", "agent_anti_derailment", "agent_user_intervention_handler", "agent_quality_gate", "controller"],
    stage_second_divergence: ["agent_ideator_a", "agent_ideator_b", "controller"],
    stage_structure: ["agent_idea_structuring", "controller"],
    stage_convergence_prepare: ["agent_convergence_supervisor", "controller"],
    stage_evaluate: ["agent_creativity_quality_judge", "controller"],
    stage_select: ["agent_convergence_supervisor", "controller"],
    stage_synthesize: ["agent_final_output", "controller"],
    stage_memory_commit: ["agent_memory_state_manager", "agent_quality_gate", "controller"]
  },
  runtime: {
    status: "created"
  }
};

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
  "state.write.ideas",
  "state.write.decision",
  "state.write.final_output",
  "state.write.stage_outputs",
  "state.write.message_index",
  "context.read",
  "visibility.read"
];

export function createBrainstormPermissionInput({
  participantAgentIds = PARTICIPANT_AGENT_IDS,
  serviceAgentIds = SERVICE_AGENT_IDS
} = {}) {
  const allAgentIds = [...new Set([...participantAgentIds, ...serviceAgentIds])];
  return {
    snapshot_id: "perm_brainstorm_demo",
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

export const brainstormPermissionInput = createBrainstormPermissionInput();

export function loadExampleEnv({
  cwd = process.cwd(),
  envPath = ".env",
  override = false
} = {}) {
  const absolutePath = resolve(cwd, envPath);
  if (!existsSync(absolutePath)) {
    return { loaded: false, path: absolutePath, keys: [] };
  }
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

export function parseBrainstormCliInput(argv = []) {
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
    if (option === "--goal" || option === "--user-goal") input.user_goal = value;
    else if (option === "--input" || option === "--raw-text" || option === "--topic") input.raw_text = value;
    else if (option === "--audience") input.audience = value;
    else if (option === "--expected-output") input.expected_output = value;
    else if (option === "--object-type") input.object_type = value;
    else if (option === "--constraints") input.constraints = parseListValue(value);
    else if (option === "--constraint") input.constraints = [...(input.constraints ?? []), value].filter(Boolean);
  }

  if (positional.length && !input.raw_text && !input.user_goal) {
    input.raw_text = positional.join(" ");
    input.user_goal = input.raw_text;
  }
  return input;
}

export function resolveBrainstormExampleInput({
  userInput = {},
  env = process.env
} = {}) {
  const customRawText = userInput.raw_text
    ?? userInput.rawText
    ?? env.BRAINSTORM_RAW_TEXT
    ?? env.BRAINSTORM_INPUT;
  const rawText = customRawText ?? DEFAULT_BRAINSTORM_INPUT.raw_text;
  const userGoal = userInput.user_goal
    ?? userInput.goal
    ?? env.BRAINSTORM_USER_GOAL
    ?? customRawText
    ?? DEFAULT_BRAINSTORM_INPUT.user_goal;
  const constraints = parseListValue(userInput.constraints ?? env.BRAINSTORM_CONSTRAINTS, DEFAULT_BRAINSTORM_INPUT.constraints);
  return {
    user_goal: userGoal,
    raw_text: rawText,
    explicit_meeting_type: userInput.explicit_meeting_type ?? env.BRAINSTORM_MEETING_TYPE ?? DEFAULT_BRAINSTORM_INPUT.explicit_meeting_type,
    expected_output: userInput.expected_output ?? env.BRAINSTORM_EXPECTED_OUTPUT ?? DEFAULT_BRAINSTORM_INPUT.expected_output,
    object_type: userInput.object_type ?? env.BRAINSTORM_OBJECT_TYPE ?? DEFAULT_BRAINSTORM_INPUT.object_type,
    audience: userInput.audience ?? env.BRAINSTORM_AUDIENCE ?? DEFAULT_BRAINSTORM_INPUT.audience,
    constraints
  };
}

export function createBrainstormInitialState(input = DEFAULT_BRAINSTORM_INPUT, {
  stageAgents,
  divergenceAgentIds = DEFAULT_DIVERGENCE_AGENT_IDS
} = {}) {
  const state = structuredClone(brainstormInitialState);
  state.brief = {
    challenge: input.user_goal,
    raw_text: input.raw_text,
    audience: input.audience,
    expected_output: input.expected_output,
    object_type: input.object_type,
    constraints: input.constraints
  };
  state.runtime = {
    ...state.runtime,
    user_input: {
      user_goal: input.user_goal,
      raw_text: input.raw_text,
      expected_output: input.expected_output,
      object_type: input.object_type,
      constraints: input.constraints
    }
  };
  if (stageAgents) {
    for (const [stageId, agents] of Object.entries(stageAgents)) {
      state.stage_agents[stageId] = [...agents, "controller"];
    }
  } else {
    state.stage_agents.stage_first_divergence = [...divergenceAgentIds, "controller"];
    state.stage_agents.stage_second_divergence = [...divergenceAgentIds, "controller"];
  }
  return state;
}

export async function runBrainstormFullFlow({
  print = false,
  agentMode = process.env.BRAINSTORM_AGENT_MODE ?? "mock",
  llmClient,
  debugTree = process.env.BRAINSTORM_DEBUG_TREE ?? "off",
  executionTree = process.env.BRAINSTORM_EXECUTION_TREE ?? (print ? "on" : "off"),
  userInput = {},
  meetingInstance = defaultBrainstormMeetingInstance,
  participantAgentIds,
  divergenceAgentIds,
  stageAgents,
  agentConfigs = AGENT_CONFIGS,
  logWriter = (line) => console.log(line)
} = {}) {
  const debugTreeMode = normalizeDebugTreeMode(debugTree);
  const executionTreeMode = normalizeDebugTreeMode(executionTree);
  const meetingInput = resolveBrainstormExampleInput({ userInput });
  const meetingInstanceConfig = createBrainstormMeetingInstanceConfig({
    baseInstance: meetingInstance,
    participantAgentIds,
    divergenceAgentIds,
    stageAgents
  });
  const configuredStageAgentIds = [...new Set(Object.values(meetingInstanceConfig.stage_agents).flat())];
  const effectiveServiceAgentIds = meetingInstanceConfig.service_agent_ids;
  const effectiveParticipantAgentIds = [...new Set([
    ...meetingInstanceConfig.participant_agent_ids,
    ...configuredStageAgentIds.filter((agentId) => !effectiveServiceAgentIds.includes(agentId))
  ])];
  const effectiveDivergenceAgentIds = meetingInstanceConfig.stage_agents.stage_first_divergence ?? DEFAULT_DIVERGENCE_AGENT_IDS;
  const agentRegistry = createBrainstormAgentRegistry({
    participantAgentIds: effectiveParticipantAgentIds,
    serviceAgentIds: effectiveServiceAgentIds,
    agentConfigs
  });
  const permissionInput = createBrainstormPermissionInput({
    participantAgentIds: effectiveParticipantAgentIds,
    serviceAgentIds: effectiveServiceAgentIds
  });
  const initialState = createBrainstormInitialState(meetingInput, { stageAgents: meetingInstanceConfig.stage_agents });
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
    templates: [brainstormMeetingTypeTemplate]
  });
  const meetingTypeResult = mustOk(meetingType.instantiateMeetingType({
    meeting_id: MEETING_ID,
    user_input: {
      user_goal: meetingInput.user_goal,
      raw_text: meetingInput.raw_text,
      explicit_meeting_type: meetingInput.explicit_meeting_type,
      expected_output: meetingInput.expected_output,
      object_type: meetingInput.object_type,
      constraints: meetingInput.constraints
    },
    system_input: {
      available_templates: ["template_brainstorm_full_flow"],
      runtime_capabilities: {
        supports_turn_mode: true,
        supports_hybrid_meeting: true,
        supports_dynamic_participant: true
      }
    },
    trace_context: TRACE_CONTEXT
  }), "meeting type instantiation");

  const compiler = new RuntimeManifestCompiler({ trace });
  const manifest = mustOk(compiler.compileRuntimeManifest({
    meeting_id: MEETING_ID,
    meeting_type: meetingTypeResult.recommendation.primary_meeting_type,
    meeting_type_template: meetingTypeResult.runtime_blueprint.meeting_type_template,
    registry_snapshots: { agent_registry: agentRegistry },
    permission_snapshot: permissionSnapshot,
    instance_overrides: meetingInstanceConfig,
    trace_context: TRACE_CONTEXT
  }), "runtime manifest compile").runtime_manifest;
  const stageOrder = manifest.stage_manifests.map((stage) => stage.stage_id);

  const stateStore = new InMemoryStateStore({
    [MEETING_ID]: {
      version: 0,
      state: initialState
    }
  });
  const transactionManager = new StateTransactionManager({ trace, stateStore });
  const eventService = new EventService({ trace });
  const messageSystem = new MessageSystem({ trace, eventService });
  const outputProtocol = new AgentOutputProtocol({ trace });
  const interactiveDebugger = process.env.DEBUG_MODE === "interactive" ? new InteractiveDebugger() : null;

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

  const agentAdapter = createBrainstormAgentAdapter({ agentMode, llmClient, agentConfigs });
  const modules = {
    artifacts: new ArtifactObjectRegistry({ trace }),
    candidates: new CandidateLifecycleManager({ trace }),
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
    meeting_id: MEETING_ID,
    limits: { tokens: 100000, invocations: 80, milliseconds: 600000 }
  }), "resource allocation");

  const briefArtifact = mustOk(modules.artifacts.registerArtifactCandidate({
    meeting_id: MEETING_ID,
    stage_id: "stage_frame",
    artifact_type: "brief",
    content: initialState.brief,
    trace_context: TRACE_CONTEXT
  }), "brief artifact");
  const evidence = modules.claims.registerEvidence({
    meeting_id: MEETING_ID,
    evidence: initialState.brief,
    source_ref: briefArtifact.artifact_ref,
    quality: "provided"
  }).evidence_record;
  modules.claims.registerClaim({
    meeting_id: MEETING_ID,
    stage_id: "stage_frame",
    claim: "The brainstorm challenge is constrained to first-week activation without discounting.",
    evidence_refs: [evidence.evidence_id],
    source_ref: briefArtifact.artifact_ref,
    trace_context: TRACE_CONTEXT
  });

  const timeline = modules.timeline.createTimeline({
    meeting_id: MEETING_ID,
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
    meeting_id: MEETING_ID,
    meeting_type: "brainstorm",
    runtime_manifest: manifest,
    initial_state: initialState,
    permission_snapshot: permissionSnapshot,
    trace_context: TRACE_CONTEXT
  }), "controller initialize");
  mustOk(controller.startMeeting(MEETING_ID), "meeting start");
  liveLogger.meetingStart({
    meeting_id: MEETING_ID,
    meeting_type: "brainstorm",
    agent_mode: agentMode,
    stage_count: manifest.stage_manifests.length,
    meeting_input: meetingInput
  });

  const stageSummaries = [];
  for (const stage of manifest.stage_manifests) {
    const stageSummary = await runBrainstormStage({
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
      interactiveDebugger
    });
    stageSummaries.push(stageSummary);
    if (debugTreeMode === "stage") {
      const { treeText } = buildRuntimeTreeDebug({
        modules,
        trace,
        meetingId: MEETING_ID,
        stageId: stage.stage_id,
        stageOrder,
        agentRegistry
      });
      logWriter(treeText);
    }
  }

  const current = stateStore.get(MEETING_ID);
  const finalGate = mustOk(modules.gate.evaluateGate({
    meeting_id: MEETING_ID,
    agent_mode: agentMode,
    stage_id: "stage_synthesize",
    object: current.state.final_output,
    policy: {
      required_fields: ["selected_concepts", "next_steps"]
    },
    trace_context: TRACE_CONTEXT
  }), "final quality gate");

  const finalArtifact = mustOk(modules.artifacts.registerArtifactCandidate({
    meeting_id: MEETING_ID,
    stage_id: "stage_synthesize",
    artifact_type: "brainstorm_final_output",
    content: current.state.final_output,
    trace_context: TRACE_CONTEXT
  }), "final artifact");
  modules.artifacts.promoteArtifact({
    artifact_id: finalArtifact.artifact_ref,
    reason: "final_quality_gate_passed"
  });
  modules.artifacts.registerObject({
    meeting_id: MEETING_ID,
    object_type: "brainstorm_final_output",
    object: current.state.final_output,
    artifact_ref: finalArtifact.artifact_ref
  });

  let selectedCandidate;
  const selectedIdea = current.state.final_output?.selected_concepts?.[0];
  if (selectedIdea) {
    selectedCandidate = modules.candidates.list({ meeting_id: MEETING_ID })
      .find((candidate) => candidate.candidate.idea_id === selectedIdea.idea_id);
    if (selectedCandidate) {
      modules.candidates.selectCandidate({
        candidate_id: selectedCandidate.candidate_id,
        reason: "highest impact-feasibility balance"
      });
    }
  }

  const finalStageOutput = modules.outputs.createStageOutput({
    meeting_id: MEETING_ID,
    stage_id: "stage_synthesize",
    payload: {
      completed: true,
      final_output: current.state.final_output
    },
    output_contract: { required_fields: ["completed", "final_output"] },
    trace_context: TRACE_CONTEXT
  }).stage_output;
  const finalized = modules.outputs.finalizeOutput({
    meeting_id: MEETING_ID,
    stage_output: finalStageOutput
  }).final_output;

  const visibilitySubjectId = effectiveParticipantAgentIds[0] ?? DEFAULT_DIVERGENCE_AGENT_IDS[0];
  const redactedFinalOutput = modules.visibility.redactObject({
    subject_id: visibilitySubjectId,
    object: {
      ...current.state.final_output,
      private_notes: "Internal scoring notes are hidden from participant agents."
    },
    visibility_rule: {
      hidden_paths: ["/private_notes"],
      required_capability: "visibility.read"
    },
    permission_snapshot: permissionSnapshot
  }).normalized_object;

  const replayPlan = trace.createReplayPlan({ meeting_id: MEETING_ID });
  const replayResult = trace.executeStrictReplay({ replay_plan: replayPlan });
  const debugTimeline = modules.debug.buildDebugTimeline({
    trace_records: trace.queryTrace({ meeting_id: MEETING_ID }),
    meeting_id: MEETING_ID
  }).debug_timeline;
  const replayView = modules.debug.createReplayConsoleView({
    replay_plan: replayPlan,
    replay_result: replayResult
  }).replay_console_view;
  const runtimeTreeDebug = buildRuntimeTreeDebug({
    modules,
    trace,
    meetingId: MEETING_ID,
    stageOrder,
    agentRegistry
  });

  const summary = {
    meeting_id: MEETING_ID,
    agent_mode: agentMode,
    meeting_type: meetingTypeResult.recommendation.primary_meeting_type,
    meeting_instance_id: meetingInstanceConfig.meeting_instance_id,
    meeting_input: meetingInput,
    participant_agent_ids: effectiveParticipantAgentIds,
    service_agent_ids: effectiveServiceAgentIds,
    stage_agent_overrides: meetingInstanceConfig.stage_agents,
    divergence_agent_ids: effectiveDivergenceAgentIds,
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
    selected_candidate_id: selectedCandidate?.candidate_id,
    candidate_count: modules.candidates.list({ meeting_id: MEETING_ID }).length,
    memory_count: modules.memory.list({ meeting_id: MEETING_ID }).length,
    trace_record_count: trace.queryTrace({ meeting_id: MEETING_ID }).length,
    debug_timeline_items: debugTimeline.items.length,
    debug_tree_nodes: runtimeTreeDebug.tree.node_count,
    debug_tree_records: runtimeTreeDebug.tree.record_count,
    debug_tree_stages: runtimeTreeDebug.tree.stage_count,
    agent_dialogues: buildAgentDialogues(stageSummaries),
    ...(debugTreeMode !== "off" ? { debug_tree_text: runtimeTreeDebug.treeText } : {}),
    replay_status: replayView.replay_status
  };
  if (executionTreeMode !== "off" && !liveExecutionTree) {
    summary.execution_tree_text = renderBrainstormRuntimeExecutionTree(summary, { agentRegistry });
  }

  if (print) {
    if (debugTreeMode === "final") {
      logWriter(runtimeTreeDebug.treeText);
    }
    if (liveExecutionTree) {
      liveLogger.meetingComplete({ summary });
    } else {
      if (summary.execution_tree_text) {
        logWriter(summary.execution_tree_text);
      }
      logWriter(JSON.stringify(summary, null, 2));
    }
  }

  if (interactiveDebugger) {
    interactiveDebugger.close();
  }

  return summary;
}

async function runBrainstormStage({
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
  agentRegistry = brainstormAgentRegistry,
  interactiveDebugger
}) {
  if (interactiveDebugger) {
    await interactiveDebugger.breakpoint("before_stage", { 
      MEETING_ID, 
      stage, 
      stateStore,
      messageSystem,
      agentRegistry,
      modules,
      trace,
      manifest
    });
  }

  syncControllerState(controller, stateStore);
  mustOk(controller.startStage({
    meeting_id: MEETING_ID,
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
      meeting_id: MEETING_ID,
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
      const visibleMessages = messageSystem.queryMessages({ meeting_id: MEETING_ID });
      const visibleMemory = modules.memory.list({ meeting_id: MEETING_ID });
      const latestState = stateStore.get(MEETING_ID);
      const trimmed = modules.contextBudget.trimContext({
        items: visibleMessages.map((message, index) => ({ ...message, priority: index + 1 })),
        max_items: 8
      });
      const contextView = modules.context.buildContextView({
        meeting_id: MEETING_ID,
        stage_id: stage.stage_id,
        turn_id: turnId,
        agent_id: dispatch.agent_id,
        state_snapshot: latestState.state,
        messages: trimmed.context_budget_result.selected_items,
        memory: visibleMemory,
        artifacts: [],
        permission_snapshot: permissionSnapshot,
        budget_rule: { max_items: 16 },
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
        meeting_id: MEETING_ID,
        stage_id: stage.stage_id,
        turn_id: turnId,
        turn_index: turnIndex,
        context_view_ref: contextView.context_view_id
      };
      const invocationRequest = modules.gateway.buildInvocationRequest({
        dispatch: scopedDispatch,
        context_view: contextView,
        trace_context: TRACE_CONTEXT
      }).invocation_request;

      if (interactiveDebugger) {
        await interactiveDebugger.breakpoint("before_agent", { agent_id: dispatch.agent_id });
      }

      const gatewayResult = mustOk(await modules.gateway.invokeAgentAsync({
        invocation_request: invocationRequest,
        permission_snapshot: permissionSnapshot,
        context_view: contextView,
        input: {
          state: stateStore.get(MEETING_ID).state,
          turn: {
            turn_id: turnId,
            turn_index: turnIndex,
            turn_count: turnCount
          },
          _debugger: interactiveDebugger
        }
      }), `${stage.stage_id} ${turnId} invoke ${dispatch.agent_id}`);
      let rawOutput = gatewayResult.latest_agent_output;
      rawOutput = repairBrainstormAgentOutput({
        rawOutput,
        invocation_request: invocationRequest,
        state: stateStore.get(MEETING_ID).state
      });
      const outputSummary = {
        turn_id: turnId,
        turn_index: turnIndex,
        agent_id: dispatch.agent_id,
        agent_role_type: agentRoleType,
        agent_profile: summarizeAgentProfile(dispatch.agent_id, agentRegistry),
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
        meeting_id: MEETING_ID,
        usage: { tokens: estimateTokens(rawOutput), invocations: 1, milliseconds: 50 }
      }), `${stage.stage_id} ${turnId} resource charge`);

      const normalized = mustOk(modules.normalizer.normalizeRawOutput({
        meeting_id: MEETING_ID,
        stage_id: stage.stage_id,
        turn_id: turnId,
        agent_id: dispatch.agent_id,
        raw_output: rawOutput,
        output_contract: stage.stage_contract.output_contract,
        trace_context: TRACE_CONTEXT
      }), `${stage.stage_id} ${turnId} normalize ${dispatch.agent_id}`).normalized_object;

      const boundary = modules.boundary.compileBoundary({
        agent_id: dispatch.agent_id,
        forbidden_terms: ["leak_private_context"]
      }).boundary_contract;
      mustOk(modules.boundary.checkBoundary({
        content: rawOutput,
        boundary_contract: boundary,
        trace_context: TRACE_CONTEXT
      }), `${stage.stage_id} ${turnId} boundary ${dispatch.agent_id}`);

      const current = stateStore.get(MEETING_ID);
      const protocolResult = mustOk(outputProtocol.processAgentOutput({
        meeting_id: MEETING_ID,
        meeting_type: "brainstorm",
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
        meeting_id: MEETING_ID,
        meeting_type: "brainstorm",
        stage_id: stage.stage_id,
        turn_id: turnId,
        agent_id: dispatch.agent_id,
        normalized_object: protocolResult.normalized_object,
        permission_snapshot: permissionSnapshot,
        current_state: stateStore.get(MEETING_ID).state,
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
        const latest = stateStore.get(MEETING_ID);
        const actionResult = mustOk(actionPipeline.processAction({
          meeting_id: MEETING_ID,
          meeting_type: "brainstorm",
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
          current_state: stateStore.get(MEETING_ID).state,
          trace_context: TRACE_CONTEXT
        });
        modules.locks.releaseLock({
          lock_id: lock.lock_result.lock_id
        });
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
        syncControllerState(controller, stateStore);
        liveLogger.agentAction({ output: outputSummary });
        liveLogger.agentState({ output: outputSummary });
      } else {
        liveLogger.agentNoAction({ output: outputSummary });
      }

      if (rawOutput.value?.idea_id) {
        modules.candidates.registerCandidate({
          meeting_id: MEETING_ID,
          stage_id: stage.stage_id,
          candidate: rawOutput.value,
          source_refs: [messageResult.message.message_id],
          tags: [stage.stage_id, turnId, rawOutput.value.theme].filter(Boolean)
        });
      }
      if (rawOutput.value?.selected_concepts?.length) {
        modules.issues.registerDecision({
          meeting_id: MEETING_ID,
          decision: {
            selected_concepts: rawOutput.value.selected_concepts.map((idea) => idea.idea_id)
          },
          rationale: rawOutput.value.rationale
        });
      }
    }

    const turnOutput = modules.outputs.createTurnOutput({
      meeting_id: MEETING_ID,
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

  const stagePayload = createStagePayload(stage.stage_id, stateStore.get(MEETING_ID).state);
  const gateResult = mustOk(modules.gate.evaluateGate({
    meeting_id: MEETING_ID,
    stage_id: stage.stage_id,
    object: stagePayload,
    policy: { required_fields: ["completed"] },
    trace_context: TRACE_CONTEXT
  }), `${stage.stage_id} gate`).gate_result;
  liveLogger.stageGate({ stage_id: stage.stage_id, gate_result: gateResult });
  const stageOutput = mustOk(modules.outputs.createStageOutput({
    meeting_id: MEETING_ID,
    stage_id: stage.stage_id,
    turn_outputs: turnOutputs,
    message_refs: messageRefs,
    payload: stagePayload,
    output_contract: { required_fields: ["completed"] },
    trace_context: TRACE_CONTEXT
  }), `${stage.stage_id} stage output`).stage_output;
  liveLogger.stageOutput({ stage_id: stage.stage_id, stage_output: stageOutput });

  const memoryRequest = modules.memory.createMemoryCommitRequest({
    meeting_id: MEETING_ID,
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
    meeting_id: MEETING_ID,
    stage_output_candidate: stagePayload
  }), `${stage.stage_id} complete`);
  liveLogger.stageComplete({
    stage_id: stage.stage_id,
    messages: messageRefs.length,
    events: eventRefs.length,
    actions: actionRefs.length,
    patches: committedPatchRefs.length,
    state_version: stateStore.get(MEETING_ID).version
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
    state_version_after_stage: stateStore.get(MEETING_ID).version
  };
}

export function createBrainstormAgentAdapter({ agentMode = "mock", llmClient, agentConfigs = AGENT_CONFIGS } = {}) {
  if (agentMode === "llm") {
    return createLLMAgentAdapter({
      agentConfigs,
      llmClient: llmClient ?? createBrainstormLLMClient(),
      fallbackAdapter: brainstormAgentAdapter
    });
  }
  return brainstormAgentAdapter;
}

export function createBrainstormLLMClient({ provider = process.env.LLM_PROVIDER ?? process.env.BRAINSTORM_LLM_PROVIDER } = {}) {
  const normalizedProvider = String(provider ?? (process.env.DEEPSEEK_API_KEY ? "deepseek" : "openai_responses")).toLowerCase();
  if (normalizedProvider === "deepseek") {
    return createDeepSeekChatCompletionsClient();
  }
  if (["openai", "openai_responses", "responses"].includes(normalizedProvider)) {
    return createOpenAIResponsesClient();
  }
  throw new Error(`Unsupported LLM_PROVIDER: ${provider}`);
}

function brainstormAgentAdapter({ invocation_request, input }) {
  const state = input?.state ?? {};
  const turnIndex = invocation_request.turn_index ?? input?.turn?.turn_index ?? 1;
  const output = structuredClone(createBrainstormMockOutput({ invocation_request, state, turnIndex }) ?? {
    output_type: "claim",
    claim: `${invocation_request.agent_id} had no configured brainstorm output.`,
    evidence_refs: [`context:${invocation_request.context_view_ref}`]
  });
  output.source = {
    type: "agent",
    agent_id: invocation_request.agent_id
  };
  return output;
}

export function createBrainstormMockOutput({ invocation_request, state, turnIndex }) {
  const stageId = invocation_request.stage_id;
  const agentId = invocation_request.agent_id;
  const brief = state.brief ?? {};
  const briefConstraints = Array.isArray(brief.constraints) && brief.constraints.length
    ? brief.constraints
    : DEFAULT_BRAINSTORM_INPUT.constraints;
  const hardConstraints = briefConstraints.slice(0, 1);
  const softConstraints = briefConstraints.slice(1);
  const challenge = brief.challenge ?? DEFAULT_BRAINSTORM_INPUT.user_goal;
  const audience = brief.audience ?? DEFAULT_BRAINSTORM_INPUT.audience;
  const expectedOutput = brief.expected_output ?? DEFAULT_BRAINSTORM_INPUT.expected_output;
  const rawIdeas = state.ideas?.raw ?? [];
  const structuredIdeas = buildStructuredIdeas(rawIdeas);
  const evaluations = buildEvaluations(rawIdeas);
  const candidates = buildFinalCandidates(evaluations);
  const outputs = {
    stage_intake: {
      agent_meeting_intake: action("update_state", "/intake", {
        goal: challenge,
        target_audience: audience,
        expected_output: expectedOutput,
        constraints: {
          hard_constraints: hardConstraints,
          soft_constraints: softConstraints,
          implicit_constraints: ["Prefer ideas that directly serve the current brief"],
          conflict_constraints: []
        },
        missing_information: []
      }, ["brief:challenge"])
    },
    stage_recommend: {
      agent_meeting_recommendation: action("update_state", "/recommendation", {
        primary_type: "free_divergence_brainstorm",
        secondary_type: "decision_convergence_brainstorm",
        confidence: 0.92,
        recommendation_reason: "The user needs generation first, then clustering, scoring, and action planning."
      }, ["state:intake"])
    },
    stage_plan: {
      agent_meeting_planner: action("update_state", "/meeting_plan", {
        plan_id: "plan_brainstorm_service_agent_demo",
        stages: [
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
        ],
        quality_gates: ["divergence_quality", "convergence_readiness", "final_output_actionability"],
        service_agents: SERVICE_AGENT_IDS
      }, ["state:recommendation"])
    },
    stage_frame: {
      agent_meeting_controller: action("update_state", "/ideas/problem_frame", {
        prompt: `How might we address: ${challenge}`,
        success_metric: expectedOutput,
        boundaries: briefConstraints,
        stage_policy: "Diverge before judging; preserve low-cost and high-risk/high-reward options."
      }, ["state:meeting_plan"]),
      agent_context_packager: action("update_state", "/context_packages/stage_frame", {
        package_id: "context_stage_frame",
        visible_state: ["brief", "intake", "recommendation", "meeting_plan"],
        hidden_state: ["agent_private", "future_stage_scores"],
        max_items: 8
      }, ["state:meeting_plan"])
    },
    stage_constraints: {
      agent_context_packager: action("update_state", "/constraints", {
        hard_constraints: hardConstraints,
        soft_constraints: softConstraints,
        implicit_constraints: ["Must stay grounded in the current brief", "Should produce action-ready outputs"],
        opportunity_spaces: [
          "Find the smallest useful first experiment",
          "Expose hidden assumptions and risks",
          "Make next actions concrete"
        ]
      }, ["state:intake", "state:ideas.problem_frame"])
    },
    stage_first_divergence: createDivergenceOutputs(turnIndex),
    stage_divergence_quality_check: {
      agent_divergence_supervisor: action("update_state", "/quality_reports/divergence_report", {
        idea_count: rawIdeas.length,
        unique_idea_count: rawIdeas.length,
        duplicate_rate: 0,
        dimension_count: new Set(rawIdeas.map((idea) => idea.theme)).size,
        novelty_distribution: { practical: 3, differentiated: 1 },
        missing_dimensions: ["contrarian_ideas", "low_cost_ideas"],
        recommendation: {
          status: "introduce_new_perspective",
          next_method: "perspective_switching",
          reason: "The first pool is relevant but should add contrarian and low-cost variants before convergence."
        }
      }, ["state:ideas.raw"]),
      agent_anti_derailment: action("append_state", "/warnings", {
        warning_id: "warning_divergence_coverage",
        type: "premature_convergence",
        severity: "low",
        source_agent: "agent_anti_derailment",
        message: "Do not converge before adding a low-cost and contrarian angle.",
        correction_action: { action_type: "switch_method", instruction: "Run a perspective-shift divergence pass." }
      }, ["state:ideas.raw"]),
      agent_user_intervention_handler: action("append_state", "/user_interventions", {
        intervention_id: "intervention_divergence_gate_001",
        trigger: "divergence_gate_partial",
        decision: "auto_continue",
        user_visible_message: "当前创意池方向正确，但还缺少反向视角和低成本视角；系统将自动追加一轮发散。",
        resume_stage: "stage_second_divergence"
      }, ["state:quality_reports.divergence_report"]),
      agent_quality_gate: action("update_state", "/quality_reports/divergence_gate", {
        status: "partial",
        checked: ["idea_count", "dimension_count", "duplicate_rate", "missing_dimensions"],
        next_stage: "stage_second_divergence",
        reason: "Enough useful ideas exist, but missing dimensions should be covered."
      }, ["state:quality_reports.divergence_report"])
    },
    stage_second_divergence: createSecondDivergenceOutputs(),
    stage_structure: {
      agent_idea_structuring: actionWithOperations("update_state", "/ideas", [
        { op: "replace", path: "/ideas/structured", value: structuredIdeas },
        { op: "replace", path: "/ideas/clusters", value: buildClusters(rawIdeas) }
      ], ["state:ideas.raw"])
    },
    stage_convergence_prepare: {
      agent_convergence_supervisor: action("update_state", "/evaluation_criteria", {
        criteria: [
          { name: "novelty", weight: 0.2, description: "Meaningfully different from common onboarding ideas." },
          { name: "user_value", weight: 0.25, description: "Helps admins and teammates reach first value." },
          { name: "feasibility", weight: 0.2, description: "Can ship as a small experiment." },
          { name: "impact", weight: 0.25, description: "Likely to increase first-week activation." },
          { name: "risk", weight: 0.1, description: "Avoids brand, UX, or delivery risks." }
        ],
        convergence_readiness: {
          status: "pass",
          reason: "Ideas are structured, constraints are mapped, and candidates are comparable."
        }
      }, ["state:ideas.structured"])
    },
    stage_evaluate: {
      agent_creativity_quality_judge: action("update_state", "/ideas/evaluations", evaluations, ["state:ideas.structured", "state:evaluation_criteria"])
    },
    stage_select: {
      agent_convergence_supervisor: actionWithOperations("update_state", "/final_candidates", [
        { op: "replace", path: "/final_candidates", value: candidates },
        {
          op: "replace",
          path: "/decision",
          value: {
            selected_concepts: candidates.map((candidate) => candidate.idea_id),
            rationale: "Selected by impact, feasibility, and activation fit."
          }
        }
      ], ["state:ideas.evaluations"])
    },
    stage_synthesize: {
      agent_final_output: action("update_state", "/final_output", {
        selected_concepts: candidates.map((candidate) => ({
          idea_id: candidate.idea_id,
          title: candidate.title,
          why_selected: candidate.reason
        })),
        next_steps: [
          "Create sample project templates for the two most common admin jobs.",
          "Add a contextual invite nudge after first task creation.",
          "Run an A/B test against empty-project onboarding.",
          "Measure teammate invites and first completed task within 7 days."
        ],
        rationale: "The selected concepts combine seeded collaboration context, timely invitation, and measurable activation behavior.",
        risks: [
          "Sample templates may feel irrelevant if role detection is weak.",
          "Invite nudges can feel noisy if they trigger before clear user intent.",
          "Activation gains may depend on email deliverability and team readiness."
        ],
        output_format: "top_concepts_with_action_plan"
      }, ["state:final_candidates", "state:ideas.evaluations"])
    },
    stage_memory_commit: {
      agent_memory_state_manager: action("update_state", "/memory_commit_log", {
        status: "prepared",
        long_term_memory: [
          "User prefers action-ready brainstorm output.",
          "No-discount activation ideas are reusable constraints.",
          "Seeded collaboration context performed best in this brainstorm."
        ],
        ephemeral_memory: [
          "Intermediate warnings",
          "Raw stage messages",
          "Temporary scoring details"
        ],
        replay_refs: ["state:final_output", "state:final_candidates", "state:quality_reports"]
      }, ["state:final_output"]),
      agent_quality_gate: action("update_state", "/quality_reports/final_gate", {
        status: "pass",
        checked: ["selected_concepts", "next_steps", "risks", "memory_commit_log"],
        reason: "Final output is action-ready and traceable to scored candidates."
      }, ["state:final_output"])
    }
  };

  const configuredOutput = outputs[stageId]?.[agentId];
  if (configuredOutput) return configuredOutput;
  if (stageId === "stage_first_divergence" || stageId === "stage_second_divergence") {
    return createGenericDivergenceOutput({ agentId, stageId, state, turnIndex });
  }
  return undefined;
}

function createGenericDivergenceOutput({ agentId, stageId, state, turnIndex }) {
  const brief = state.brief ?? {};
  const profile = AGENT_CONFIGS[agentId] ?? {};
  const roleName = profile.display_name ?? agentId;
  const challenge = brief.challenge ?? brief.raw_text ?? DEFAULT_BRAINSTORM_INPUT.user_goal;
  const safeAgent = agentId.replace(/^agent_/, "").replace(/[^a-z0-9]+/gi, "_").toLowerCase();
  const stageToken = stageId === "stage_second_divergence" ? "shift" : `round_${turnIndex}`;
  const personaTheme = inferPersonaTheme(agentId);
  return action("append_state", "/ideas/raw", {
    idea_id: `idea_${safeAgent}_${stageToken}`,
    title: `${roleName}视角方案`,
    theme: personaTheme,
    generation_method: stageId === "stage_second_divergence" ? "perspective_switching" : "persona_brainstorming",
    description: `${roleName}围绕「${challenge}」提出一个贴近自身经验的方案：先找一个低成本切入点，再用真实反馈判断是否继续扩大。`,
    expected_impact: "medium",
    effort: "low",
    source_persona: roleName
  }, ["state:ideas.problem_frame", "state:constraints", `agent:${agentId}`]);
}

function inferPersonaTheme(agentId) {
  if (agentId.includes("chinese_teacher")) return "language_teacher_perspective";
  if (agentId.includes("american") || agentId.includes("english_teacher")) return "cross_cultural_language_perspective";
  if (agentId.includes("boy")) return "child_user_perspective";
  if (agentId.includes("father")) return "ordinary_family_perspective";
  return "participant_perspective";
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

function repairBrainstormAgentOutput({ rawOutput = {}, invocation_request = {}, state = {} } = {}) {
  if (invocation_request.stage_id !== "stage_synthesize" || invocation_request.agent_id !== "agent_final_output") {
    return rawOutput;
  }
  const output = structuredClone(rawOutput);
  const targetPath = output.target?.path ?? output.path ?? output.payload?.path ?? "/final_output";
  const candidateValue = output.value
    ?? output.final_output
    ?? output.payload?.value
    ?? output.payload?.final_output
    ?? {};
  const repaired = {
    ...output,
    output_type: "action_intent",
    action_type: "update_state",
    target: { state_plane: "final_output", path: targetPath === "/final_output" ? targetPath : "/final_output" },
    path: "/final_output",
    value: normalizeFinalOutputValue(candidateValue, state),
    evidence_refs: output.evidence_refs ?? ["state:final_candidates", "state:ideas.evaluations"]
  };
  delete repaired.operations;
  if (repaired.payload?.operations) {
    repaired.payload = { ...repaired.payload, operations: undefined, value: repaired.value, path: "/final_output" };
  }
  return repaired;
}

function normalizeFinalOutputValue(value = {}, state = {}) {
  const source = value && typeof value === "object" && !Array.isArray(value) ? structuredClone(value) : {};
  const candidates = Array.isArray(state.final_candidates) ? state.final_candidates : [];
  const selectedInput = Array.isArray(source.selected_concepts) && source.selected_concepts.length
    ? source.selected_concepts
    : candidates;
  const selected_concepts = selectedInput.map((concept, index) => {
    const candidate = resolveFinalCandidate(concept, candidates);
    const objectConcept = concept && typeof concept === "object" ? concept : {};
    return {
      idea_id: objectConcept.idea_id ?? candidate?.idea_id ?? `selected_concept_${index + 1}`,
      title: objectConcept.title ?? candidate?.title ?? String(concept ?? `Selected concept ${index + 1}`),
      why_selected: objectConcept.why_selected ?? objectConcept.reason ?? candidate?.reason ?? "Selected by the convergence stage.",
      next_action: objectConcept.next_action ?? candidate?.next_action
    };
  });
  const next_steps = normalizeStringList(
    source.next_steps
      ?? source.overall_next_steps
      ?? source.action_plan
      ?? candidates.map((candidate) => candidate.next_action).filter(Boolean),
    [
      "与孩子一起选择1-2个最愿意尝试的方案。",
      "把规则写成可见的小卡片，先试行一周。",
      "每天用1-2分钟复盘感受和完成情况，再微调规则。"
    ]
  );
  const risks = normalizeStringList(
    source.risks ?? source.risk_notes ?? source.overall_risks,
    [
      "奖励过强可能让孩子只关注外部奖赏。",
      "规则太复杂会增加家长执行成本。",
      "如果孩子没有参与选择，容易产生抵触。"
    ]
  );
  return {
    ...source,
    selected_concepts,
    next_steps,
    rationale: source.rationale ?? source.overall_rationale ?? "Selected concepts balance child acceptance, family feasibility, and short-cycle feedback.",
    risks,
    output_format: source.output_format ?? "top_concepts_with_action_plan"
  };
}

function resolveFinalCandidate(concept, candidates = []) {
  if (!concept || typeof concept !== "object") {
    return candidates.find((candidate) => candidate.idea_id === concept || candidate.title === concept);
  }
  return candidates.find((candidate) => candidate.idea_id === concept.idea_id || candidate.title === concept.title);
}

function normalizeStringList(value, fallback = []) {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") return item.step ?? item.action ?? item.description ?? item.title ?? JSON.stringify(item);
        return String(item ?? "");
      })
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof value === "string" && value.trim()) return [value.trim()];
  return [...fallback];
}

function createDivergenceOutputs(turnIndex) {
  const ideas = turnIndex === 2
    ? {
        agent_ideator_a: {
          idea_id: "idea_invite_moment_nudge",
          title: "Invite moment nudge",
          theme: "guided_activation",
          generation_method: "perspective_switching",
          description: "Detect when an admin creates the first real task and prompt them to invite the teammate who should own it.",
          expected_impact: "medium",
          effort: "low"
        },
        agent_ideator_b: {
          idea_id: "idea_admin_success_digest",
          title: "Admin success digest",
          theme: "activation_feedback",
          generation_method: "constraint_expansion",
          description: "Send admins a day-two digest showing setup progress, missing collaborators, and the next highest-value action.",
          expected_impact: "medium",
          effort: "medium"
        }
      }
    : {
        agent_ideator_a: {
          idea_id: "idea_welcome_sprint",
          title: "Welcome sprint checklist",
          theme: "guided_activation",
          generation_method: "divergent_thinking",
          description: "Create a 10-minute guided checklist that ends with inviting two teammates and completing one project template.",
          expected_impact: "high",
          effort: "medium"
        },
        agent_ideator_b: {
          idea_id: "idea_team_sample_project",
          title: "Team sample project",
          theme: "collaborative_context",
          generation_method: "divergent_thinking",
          description: "Auto-create a sample project with role-specific tasks so admins can invite teammates into something concrete.",
          expected_impact: "high",
          effort: "low"
        }
      };
  return Object.fromEntries(Object.entries(ideas).map(([agentId, idea]) => [
    agentId,
    action("append_state", "/ideas/raw", idea, ["state:ideas.problem_frame", "state:constraints"])
  ]));
}

function createSecondDivergenceOutputs() {
  return {
    agent_ideator_a: action("append_state", "/ideas/raw", {
      idea_id: "idea_reverse_empty_project",
      title: "Reverse empty project",
      theme: "contrarian",
      generation_method: "reverse_brainstorming",
      description: "Instead of hiding the empty state, make the empty project a visible risk checklist that the admin resolves with teammates.",
      expected_impact: "medium",
      effort: "medium"
    }, ["state:quality_reports.divergence_report"]),
    agent_ideator_b: action("append_state", "/ideas/raw", {
      idea_id: "idea_low_cost_activation_recipe",
      title: "Low-cost activation recipe",
      theme: "low_cost",
      generation_method: "constraint_expansion",
      description: "Offer a one-click recipe with three tasks, one owner, and one due date so admins experience collaboration without setup burden.",
      expected_impact: "medium",
      effort: "low"
    }, ["state:quality_reports.divergence_report"])
  };
}

function buildStructuredIdeas(rawIdeas = []) {
  return rawIdeas.map((idea) => ({
    idea_id: idea.idea_id,
    title: idea.title,
    core_idea: idea.description,
    category: idea.theme,
    target_user: "New team admins",
    problem_addressed: "First-week activation and teammate invitation",
    value_proposition: idea.expected_impact === "high" ? "High activation leverage" : "Useful supporting activation path",
    execution_note: idea.effort === "low" ? "Can be tested with lightweight product changes." : "Needs product and lifecycle design.",
    risk_note: idea.theme === "contrarian" ? "Could feel negative if framed poorly." : "Requires relevance and timing.",
    constraints_matched: ["No discounting", "Lightweight experiment"],
    status: "structured",
    source_stage: "brainstorm_divergence",
    generation_method: idea.generation_method
  }));
}

function buildClusters(rawIdeas = []) {
  const groups = new Map();
  for (const idea of rawIdeas) {
    const list = groups.get(idea.theme) ?? [];
    list.push(idea.idea_id);
    groups.set(idea.theme, list);
  }
  return [...groups.entries()].map(([theme, idea_ids], index) => ({
    cluster_id: `cluster_${String(index + 1).padStart(2, "0")}_${theme}`,
    theme,
    idea_ids,
    summary: `Ideas focused on ${theme.replace(/_/g, " ")}.`
  }));
}

function buildEvaluations(rawIdeas = []) {
  const baseScores = {
    idea_team_sample_project: { novelty: 7, relevance: 9, feasibility: 8, impact: 9, risk: 7, business_value: 8, total_score: 8.2 },
    idea_invite_moment_nudge: { novelty: 6, relevance: 8, feasibility: 9, impact: 7, risk: 8, business_value: 7, total_score: 7.5 },
    idea_welcome_sprint: { novelty: 6, relevance: 8, feasibility: 7, impact: 8, risk: 7, business_value: 7, total_score: 7.2 },
    idea_low_cost_activation_recipe: { novelty: 6, relevance: 7, feasibility: 9, impact: 6, risk: 8, business_value: 6, total_score: 7.0 },
    idea_admin_success_digest: { novelty: 5, relevance: 7, feasibility: 7, impact: 6, risk: 7, business_value: 6, total_score: 6.4 },
    idea_reverse_empty_project: { novelty: 8, relevance: 6, feasibility: 6, impact: 6, risk: 5, business_value: 6, total_score: 6.2 }
  };
  return rawIdeas.map((idea) => ({
    idea_id: idea.idea_id,
    title: idea.title,
    scores: baseScores[idea.idea_id] ?? { novelty: 5, relevance: 5, feasibility: 5, impact: 5, risk: 5, business_value: 5, total_score: 5 },
    judge_reason: `${idea.title} is evaluated against activation impact, feasibility, risk, and user value.`,
    risk_summary: idea.theme === "contrarian" ? "Needs careful framing." : "Manage timing and relevance.",
    recommendation: ["idea_team_sample_project", "idea_invite_moment_nudge", "idea_welcome_sprint"].includes(idea.idea_id) ? "candidate" : "backup"
  }));
}

function buildFinalCandidates(evaluations = []) {
  return evaluations
    .slice()
    .sort((left, right) => right.scores.total_score - left.scores.total_score)
    .slice(0, 3)
    .map((evaluation, index) => ({
      idea_id: evaluation.idea_id,
      title: evaluation.title,
      rank: index + 1,
      reason: index === 0
        ? "Best balance of activation impact, feasibility, and fast experiment readiness."
        : "Strong supporting concept for the selected activation path.",
      scores: evaluation.scores,
      next_action: index === 0 ? "Prototype first." : "Keep as follow-up or paired experiment."
    }));
}

function createStagePayload(stageId, state) {
  const payloadByStage = {
    stage_intake: {
      completed: true,
      intake: state.intake
    },
    stage_recommend: {
      completed: true,
      recommendation: state.recommendation
    },
    stage_plan: {
      completed: true,
      meeting_plan: state.meeting_plan
    },
    stage_frame: {
      completed: true,
      problem_frame: state.ideas.problem_frame,
      context_package: state.context_packages.stage_frame
    },
    stage_constraints: {
      completed: true,
      constraints: state.constraints
    },
    stage_first_divergence: {
      completed: true,
      raw_idea_count: state.ideas.raw?.length || 0,
      raw_ideas: state.ideas.raw
    },
    stage_divergence_quality_check: {
      completed: true,
      divergence_report: state.quality_reports.divergence_report,
      divergence_gate: state.quality_reports.divergence_gate,
      warnings: state.warnings,
      user_interventions: state.user_interventions
    },
    stage_second_divergence: {
      completed: true,
      raw_idea_count: state.ideas.raw?.length || 0,
      raw_ideas: state.ideas.raw
    },
    stage_structure: {
      completed: true,
      structured_idea_count: state.ideas.structured?.length || 0,
      cluster_count: state.ideas.clusters?.length || 0,
      structured_ideas: state.ideas.structured,
      clusters: state.ideas.clusters
    },
    stage_convergence_prepare: {
      completed: true,
      evaluation_criteria: state.evaluation_criteria
    },
    stage_evaluate: {
      completed: true,
      evaluation_count: state.ideas.evaluations?.length || 0,
      evaluations: state.ideas.evaluations
    },
    stage_select: {
      completed: true,
      final_candidate_count: state.final_candidates?.length || 0,
      final_candidates: state.final_candidates,
      decision: state.decision
    },
    stage_synthesize: {
      completed: true,
      final_output: state.final_output
    },
    stage_memory_commit: {
      completed: true,
      memory_commit_log: state.memory_commit_log,
      final_gate: state.quality_reports.final_gate
    }
  };
  return payloadByStage[stageId] ?? { completed: true };
}

function syncControllerState(controller, stateStore) {
  const record = controller.getRecord(MEETING_ID);
  if (!record) return;
  const current = stateStore.get(MEETING_ID);
  controller.saveRecord({
    ...record,
    current_state: current.state,
    current_state_version: current.version
  });
}

function estimateTokens(value) {
  return Math.ceil(JSON.stringify(value ?? {}).length / 4);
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

function getStageTurnCount(stage) {
  const configured = stage.turn_manifest?.max_turns;
  return Number.isInteger(configured) && configured > 0 ? configured : 1;
}

function resolveEventImpact({
  source_agent_id,
  route_plan,
  context_refresh_request,
  event,
  agentRegistry = brainstormAgentRegistry,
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

function summarizeAgentProfile(agentId, agentRegistry = brainstormAgentRegistry) {
  const config = AGENT_CONFIGS[agentId] ?? {};
  const registryProfile = agentRegistry[agentId] ?? {};
  return {
    agent_id: agentId,
    display_name: config.display_name ?? registryProfile.display_name,
    emoji: config.emoji ?? registryProfile.emoji,
    role_type: config.role_type ?? registryProfile.role_type,
    identity: config.prompt?.system,
    objective: config.objective,
    guardrails: config.prompt?.guardrails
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
    if (value.idea_id) return `idea:${value.idea_id}`;
    if (value.status) return `object(status:${value.status}, keys:${keys.length})`;
    if (value.selected_concepts) return `final_output(selected:${value.selected_concepts.length})`;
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

function formatAgentLabel(agentId, roleType, agentRegistry = brainstormAgentRegistry) {
  const profile = agentRegistry[agentId] ?? {};
  const emoji = profile.emoji ? `${profile.emoji} ` : "";
  const role = roleType === "service" ? "服务Agent" : "参与Agent";
  return `${emoji}${agentId}（${role}）`;
}

function createLiveExecutionTreeLogger({
  enabled = false,
  writer = (line) => console.log(line),
  agentRegistry = brainstormAgentRegistry
} = {}) {
  const safeWriter = typeof writer === "function" ? writer : (line) => console.log(line);
  const emit = (line = "") => {
    if (enabled) safeWriter(line);
  };
  return {
    enabled,
    meetingStart({ meeting_id, meeting_type, agent_mode, stage_count, meeting_input }) {
      emit(`Meeting ${meeting_id}（会议启动）`);
      emit(`|-- Runtime Tree Stream（运行时树状日志） type:${meeting_type} mode:${agent_mode} stages:${stage_count}`);
      emit(`|-- Input（用户输入） goal:${summarizeValue(meeting_input?.user_goal)} constraints:${formatList(meeting_input?.constraints)}`);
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
      emit(`    |-- raw_ideas: ${summary.final_state?.ideas?.raw?.length ?? 0}`);
      emit(`    |-- structured_ideas: ${summary.final_state?.ideas?.structured?.length ?? 0}`);
      emit(`    |-- final_candidates: ${summary.final_state?.final_candidates?.length ?? 0}`);
      const selected = summary.final_state?.final_output?.selected_concepts ?? [];
      emit(`    \`-- selected_concepts: ${selected.map((concept) => `${concept.idea_id}:${concept.title}`).join(" | ") || "none"}`);
    }
  };
}

export function renderBrainstormRuntimeExecutionTree(summary = {}, { agentRegistry = brainstormAgentRegistry } = {}) {
  const lines = [];
  lines.push(`Meeting ${summary.meeting_id}（会议）`);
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

    (stage.turn_summaries ?? []).forEach((turn) => {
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
    });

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
  lines.push(`|-- raw_ideas: ${summary.final_state?.ideas?.raw?.length ?? 0}`);
  lines.push(`|-- structured_ideas: ${summary.final_state?.ideas?.structured?.length ?? 0}`);
  lines.push(`|-- clusters: ${summary.final_state?.ideas?.clusters?.length ?? 0}`);
  lines.push(`|-- evaluations: ${summary.final_state?.ideas?.evaluations?.length ?? 0}`);
  lines.push(`|-- final_candidates: ${summary.final_state?.final_candidates?.length ?? 0}`);
  lines.push(`|-- memory_commit_log_status: ${summary.final_state?.memory_commit_log?.status ?? "-"}`);
  lines.push("`-- selected_concepts:");
  const selected = summary.final_state?.final_output?.selected_concepts ?? [];
  selected.forEach((concept, index) => {
    const prefix = index === selected.length - 1 ? "    `--" : "    |--";
    lines.push(`${prefix} ${concept.idea_id} - ${concept.title}`);
  });
  return lines.join("\n");
}

function buildRuntimeTreeDebug({ modules, trace, meetingId, stageId, stageOrder, agentRegistry = brainstormAgentRegistry }) {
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadExampleEnv();
  await runBrainstormFullFlow({
    print: true,
    agentMode: process.env.BRAINSTORM_AGENT_MODE ?? "mock",
    userInput: parseBrainstormCliInput(process.argv.slice(2))
  });
}
