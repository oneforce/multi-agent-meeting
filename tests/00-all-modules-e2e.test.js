import test from "node:test";
import assert from "node:assert/strict";
import {
  TraceReplayAudit,
  MeetingTypeService,
  RuntimeManifestCompiler,
  RuntimePermissionCapability,
  ResourceGovernor,
  ContextBudgetManager,
  ArtifactObjectRegistry,
  ClaimEvidenceAssumptionStore,
  CandidateLifecycleManager,
  AgentInfluenceEngine,
  ContextRefreshManager,
  AgentInvocationScheduler,
  AgentInvocationGateway,
  AgentOutputNormalizer,
  AgentOutputProtocol,
  MessageSystem,
  MessageToEventConverter,
  EventService,
  EventInterruptPolicy,
  ActionStatePatchPipeline,
  StateTransactionManager,
  InMemoryStateStore,
  StageTurnOutputManager,
  MemoryCommitPipeline,
  RuntimePatchImpactAnalysis,
  QualityGateArbiter,
  IssueConflictDecisionRegistry,
  TimelineBranchManager,
  KnowledgeBoundaryManager,
  ConcurrencyLockManager,
  VisibilityPermissionRuntime,
  DebugReplayConsole,
  RuntimeKernel,
  MeetingController,
  RuntimeMainLoop
} from "../src/index.js";
import { meetingTypeTemplate, meetingInstanceConfig, agentRegistry, initialState } from "./fixtures/meeting-template.js";
import { testPermissionSnapshot, testTraceContext } from "./config/test-runtime-config.js";
import { actionIntentOutput } from "./fixtures/agent-output.js";

test("00 all runtime modules run through one deterministic integration chain", () => {
  const trace = new TraceReplayAudit();
  const permission = new RuntimePermissionCapability({ trace });
  const permissionSnapshot = permission.compilePermissionSnapshot({
    ...testPermissionSnapshot,
    actors: {
      ...testPermissionSnapshot.actors,
      agent_reviewer: {
        ...testPermissionSnapshot.actors.agent_reviewer,
        capabilities: [
          ...testPermissionSnapshot.actors.agent_reviewer.capabilities,
          "context.read",
          "visibility.read"
        ]
      }
    }
  }).permission_snapshot;

  const meetingType = new MeetingTypeService({
    trace,
    templates: [{
      ...meetingTypeTemplate,
      keywords: ["review", "评审", "campaign", "risk"],
      domain_tags: ["review", "risk"],
      object_types: ["campaign"]
    }]
  });
  const meetingTypeResult = meetingType.instantiateMeetingType({
    meeting_id: "meeting_test",
    user_input: {
      user_goal: "Review a campaign plan and identify risk.",
      raw_text: "Use review meeting type for campaign risk.",
      explicit_meeting_type: "review",
      object_type: "campaign"
    },
    trace_context: testTraceContext
  });
  assert.equal(meetingTypeResult.ok, true);
  assert.equal(meetingTypeResult.runtime_blueprint.meeting_type_template.meeting_type, "review");

  const compiler = new RuntimeManifestCompiler({ trace });
  const manifest = compiler.compileRuntimeManifest({
    meeting_id: "meeting_test",
    meeting_type: meetingTypeResult.recommendation.primary_meeting_type,
    meeting_type_template: meetingTypeResult.runtime_blueprint.meeting_type_template,
    registry_snapshots: { agent_registry: agentRegistry },
    permission_snapshot: permissionSnapshot,
    instance_overrides: meetingInstanceConfig,
    trace_context: testTraceContext
  }).runtime_manifest;

  const resource = new ResourceGovernor({ trace });
  assert.equal(resource.allocateResourceBudget({ meeting_id: "meeting_test", limits: { tokens: 1000, invocations: 5 } }).ok, true);
  assert.equal(resource.chargeUsage({ meeting_id: "meeting_test", usage: { tokens: 100, invocations: 1 } }).ok, true);

  const budget = new ContextBudgetManager({ trace });
  const budgetResult = budget.trimContext({ items: [{ message_id: "m1", priority: 10 }, { message_id: "m2", priority: 1 }], max_items: 1 });
  assert.equal(budgetResult.context_budget_result.selected_items.length, 1);

  const artifacts = new ArtifactObjectRegistry({ trace });
  const artifact = artifacts.registerArtifactCandidate({ meeting_id: "meeting_test", stage_id: "stage_review", artifact_type: "brief", content: initialState.brief });
  assert.equal(artifact.ok, true);

  const cea = new ClaimEvidenceAssumptionStore({ trace });
  const evidence = cea.registerEvidence({ meeting_id: "meeting_test", evidence: { artifact_ref: artifact.artifact_ref } });
  const claim = cea.registerClaim({ meeting_id: "meeting_test", stage_id: "stage_review", claim: "Brief exists", evidence_refs: [evidence.evidence_record.evidence_id] });
  assert.equal(cea.validateClaimSupport({ claim_id: claim.claim_record.claim_id, require_evidence: true }).status, "passed");

  const candidates = new CandidateLifecycleManager({ trace });
  const candidate = candidates.registerCandidate({ meeting_id: "meeting_test", stage_id: "stage_review", candidate: { title: "Option A" }, source_refs: [claim.claim_record.claim_id] });
  assert.equal(candidate.ok, true);

  const influence = new AgentInfluenceEngine({ trace });
  influence.registerInfluenceSignal({ meeting_id: "meeting_test", stage_id: "stage_review", source_agent_id: "agent_reviewer", target_agent_id: "agent_reviewer", weight: 1 });
  assert.equal(influence.computeInfluenceState({ meeting_id: "meeting_test" }).normalized_object.scores.agent_reviewer, 1);

  const context = new ContextRefreshManager({ trace });
  const contextView = context.buildContextView({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    state_snapshot: initialState,
    messages: [],
    artifacts: [{ artifact_id: artifact.artifact_ref }],
    permission_snapshot: permissionSnapshot,
    budget_rule: { max_items: 5 }
  }).current_context_view;
  assert.equal(context.auditContextView(contextView).status, "passed");

  const scheduler = new AgentInvocationScheduler({ trace });
  const invocationPlan = scheduler.scheduleStageInvocations({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    stage_manifest: manifest.stage_manifests[0],
    permission_snapshot: permissionSnapshot,
    context_view_refs: { agent_reviewer: contextView.context_view_id }
  }).invocation_plan;
  assert.equal(invocationPlan.dispatches.length, 1);

  const gateway = new AgentInvocationGateway({
    trace,
    agentAdapter: () => actionIntentOutput
  });
  const invocationRequest = gateway.buildInvocationRequest({ dispatch: invocationPlan.dispatches[0], context_view: contextView }).invocation_request;
  const gatewayOutput = gateway.invokeAgent({ invocation_request: invocationRequest, permission_snapshot: permissionSnapshot }).latest_agent_output;
  assert.equal(gatewayOutput.output_type, "action_intent");

  const normalizer = new AgentOutputNormalizer({ trace });
  const normalized = normalizer.normalizeRawOutput({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    raw_output: gatewayOutput,
    output_contract: manifest.stage_manifests[0].stage_contract.output_contract
  });
  assert.equal(normalized.ok, true);

  const boundary = new KnowledgeBoundaryManager({ trace });
  const boundaryContract = boundary.compileBoundary({ agent_id: "agent_reviewer", forbidden_terms: ["future"] }).boundary_contract;
  assert.equal(boundary.checkBoundary({ content: gatewayOutput, boundary_contract: boundaryContract }).ok, true);

  const outputProtocol = new AgentOutputProtocol({ trace });
  const protocolResult = outputProtocol.processAgentOutput({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    agent_role_type: "participant",
    invocation_reason: "stage_execution",
    current_state: initialState,
    current_state_version: 0,
    current_context_view: contextView,
    latest_agent_output: gatewayOutput,
    permission_snapshot: permissionSnapshot,
    trace_context: testTraceContext,
    output_contract: manifest.stage_manifests[0].stage_contract.output_contract
  });
  assert.equal(protocolResult.ok, true);

  const eventService = new EventService({ trace });
  const messageSystem = new MessageSystem({ trace, eventService });
  const message = messageSystem.buildMessage({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    normalized_object: protocolResult.normalized_object,
    permission_snapshot: permissionSnapshot,
    current_state: initialState,
    trace_context: testTraceContext
  });
  assert.equal(message.ok, true);

  const converter = new MessageToEventConverter({ trace });
  const converted = converter.convertMessageToEvents({ message: message.message });
  assert.equal(converted.event.event_type, "action.proposed");

  const eventResult = eventService.publish({ event: converted.event, permission_snapshot: permissionSnapshot, trace_context: testTraceContext });
  assert.equal(eventResult.ok, true);
  assert.ok(eventResult.action_proposal);

  const interrupt = new EventInterruptPolicy({ trace });
  assert.equal(interrupt.decideInterrupt({ event: converted.event }).runtime_decision, "continue");

  const locks = new ConcurrencyLockManager({ trace });
  const lock = locks.acquireLock({ owner_id: "tx", resources: ["/risk/items"] });
  assert.equal(lock.ok, true);

  const stateStore = new InMemoryStateStore({ meeting_test: { version: 0, state: initialState } });
  const transactionManager = new StateTransactionManager({ trace, stateStore });
  const pipeline = new ActionStatePatchPipeline({ trace, transactionManager });
  const actionResult = pipeline.processAction({
    meeting_id: "meeting_test",
    meeting_type: "review",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    current_state: initialState,
    current_state_version: 0,
    action_proposal: eventResult.action_proposal,
    permission_snapshot: permissionSnapshot,
    state_schema: manifest.state_manifest,
    trace_context: testTraceContext
  });
  assert.equal(actionResult.ok, true);
  locks.releaseLock({ lock_id: lock.lock_result.lock_id });

  const gate = new QualityGateArbiter({ trace });
  assert.equal(gate.evaluateGate({ object: { completed: true }, policy: { required_fields: ["completed"] } }).gate_result.status, "passed");

  const output = new StageTurnOutputManager({ trace });
  const turnOutput = output.createTurnOutput({ meeting_id: "meeting_test", stage_id: "stage_review", turn_id: "turn_1", message_refs: [message.message.message_id] }).turn_output;
  const stageOutput = output.createStageOutput({ meeting_id: "meeting_test", stage_id: "stage_review", turn_outputs: [turnOutput], payload: { completed: true }, output_contract: { required_fields: ["completed"] } });
  assert.equal(stageOutput.ok, true);

  const memory = new MemoryCommitPipeline({ trace });
  const memoryRequest = memory.createMemoryCommitRequest({ meeting_id: "meeting_test", stage_id: "stage_review", source_ref: stageOutput.stage_output.stage_output_id, content: stageOutput.stage_output.payload });
  assert.equal(memory.commitMemory({ request: memoryRequest.memory_commit_request }).ok, true);

  const patchImpact = new RuntimePatchImpactAnalysis({ trace });
  assert.equal(patchImpact.analyzeRuntimePatch({ runtime_patch: { operations: [{ op: "replace", path: "/runtime/foo", value: "bar" }] }, current_manifest: manifest }).impact_report.requires_context_refresh, true);

  const registry = new IssueConflictDecisionRegistry({ trace });
  const issue = registry.registerIssue({ meeting_id: "meeting_test", title: "Review evidence" });
  const decision = registry.registerDecision({ meeting_id: "meeting_test", decision: { selected: candidate.candidate_record.candidate_id }, rationale: "supported" });
  assert.equal(issue.ok, true);
  assert.equal(decision.ok, true);

  const timeline = new TimelineBranchManager({ trace });
  const timelineResult = timeline.createTimeline({ meeting_id: "meeting_test", root_state: stateStore.get("meeting_test").state });
  assert.ok(timelineResult.timeline_record.main_branch_id);

  const visibility = new VisibilityPermissionRuntime({ trace });
  assert.equal(visibility.redactObject({ subject_id: "agent_reviewer", object: { secret: "x" }, visibility_rule: { hidden_paths: ["/secret"] }, permission_snapshot: {} }).normalized_object.secret, "[redacted]");

  const kernel = new RuntimeKernel({ trace, transactionManager, eventService, messageSystem, outputProtocol, actionPipeline: pipeline });
  const controller = new MeetingController({ kernel, trace });
  const mainLoop = new RuntimeMainLoop({ controller, trace, agentGateway: () => ({ output_type: "claim", claim: "Loop claim", evidence_refs: ["e1"] }) });
  const loopSession = mainLoop.createSession({ meeting_id: "meeting_loop", meeting_type: "review", runtime_manifest: manifest, initial_state: initialState, permission_snapshot: permissionSnapshot, trace_context: testTraceContext });
  assert.equal(loopSession.ok, true);

  const replayPlan = trace.createReplayPlan({ meeting_id: "meeting_test" });
  const replayResult = trace.executeStrictReplay({ replay_plan: replayPlan });
  const debug = new DebugReplayConsole({ trace });
  const debugTimeline = debug.buildDebugTimeline({ trace_records: trace.queryTrace({}), meeting_id: "meeting_test" });
  const replayView = debug.createReplayConsoleView({ replay_plan: replayPlan, replay_result: replayResult });
  assert.ok(debugTimeline.debug_timeline.items.length > 0);
  assert.equal(replayView.replay_console_view.replay_status, replayResult.status);

  const allModuleSmoke = [
    meetingType,
    compiler,
    permission,
    resource,
    budget,
    artifacts,
    cea,
    candidates,
    influence,
    context,
    scheduler,
    gateway,
    normalizer,
    boundary,
    outputProtocol,
    messageSystem,
    converter,
    eventService,
    interrupt,
    locks,
    transactionManager,
    pipeline,
    gate,
    output,
    memory,
    patchImpact,
    registry,
    timeline,
    visibility,
    kernel,
    controller,
    mainLoop,
    debug
  ];
  assert.equal(allModuleSmoke.length, 33);
});
