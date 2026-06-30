import test from "node:test";
import assert from "node:assert/strict";
import {
  MessageToEventConverter,
  AgentInfluenceEngine,
  ContextRefreshManager,
  AgentInvocationScheduler,
  EventInterruptPolicy,
  RuntimePermissionCapability,
  StageTurnOutputManager,
  MemoryCommitPipeline,
  AgentInvocationGateway,
  AgentOutputNormalizer,
  ArtifactObjectRegistry,
  ClaimEvidenceAssumptionStore,
  ContextBudgetManager,
  RuntimePatchImpactAnalysis,
  QualityGateArbiter,
  IssueConflictDecisionRegistry,
  CandidateLifecycleManager,
  TimelineBranchManager,
  KnowledgeBoundaryManager,
  ConcurrencyLockManager,
  ResourceGovernor,
  VisibilityPermissionRuntime,
  DebugReplayConsole,
  InteractiveDebugger,
  TraceReplayAudit
} from "../src/index.js";
import { testPermissionSnapshot } from "./config/test-runtime-config.js";

test("21 Message-to-Event Converter converts message bundles", () => {
  const converter = new MessageToEventConverter();
  const result = converter.convertMessageToEvents({
    message: {
      message_id: "msg_1",
      meeting_id: "meeting_test",
      stage_id: "stage_review",
      message_type: "claim",
      payload: { claim: "A", evidence_refs: ["e1"] }
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.event.event_type, "claim.made");
});

test("23 Agent Influence Engine registers and computes influence", () => {
  const engine = new AgentInfluenceEngine();
  engine.registerInfluenceSignal({ meeting_id: "meeting_test", stage_id: "stage_review", source_agent_id: "a", target_agent_id: "b", weight: 2 });
  const result = engine.computeInfluenceState({ meeting_id: "meeting_test" });
  assert.equal(result.normalized_object.scores.b, 2);
  assert.ok(result.state_patch_proposal);
});

test("24 Context Refresh Manager builds visible context views", () => {
  const manager = new ContextRefreshManager();
  const result = manager.buildContextView({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    state_snapshot: { brief: "x" },
    messages: [{ message_id: "msg_1", payload: { claim: "x" } }],
    budget_rule: { max_items: 1 }
  });
  assert.equal(result.ok, true);
  assert.equal(result.current_context_view.message_refs.length, 1);
});

test("25 Agent Invocation Scheduler selects agents and builds dispatch plan", () => {
  const scheduler = new AgentInvocationScheduler();
  const result = scheduler.scheduleStageInvocations({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    stage_manifest: { invocation_manifest: { strategy: "sequential", agents: [{ agent_id: "agent_reviewer" }] } },
    permission_snapshot: {}
  });
  assert.equal(result.ok, true);
  assert.equal(result.invocation_plan.dispatches[0].agent_id, "agent_reviewer");
});

test("26 Event Interrupt Policy classifies high-risk events", () => {
  const policy = new EventInterruptPolicy();
  const result = policy.decideInterrupt({
    event: { event_id: "evt_1", event_type: "quality.gate.failed", payload: { severity: "high" } }
  });
  assert.equal(result.interrupt_request.decision, "pause");
});

test("27 Runtime Permission Capability checks capabilities", () => {
  const runtime = new RuntimePermissionCapability();
  const compiled = runtime.compilePermissionSnapshot(testPermissionSnapshot);
  const result = runtime.checkCapability({
    permission_snapshot: compiled.permission_snapshot,
    actor_id: "agent_reviewer",
    capability: "agent.invoke"
  });
  assert.equal(result.ok, true);
});

test("28 Stage/Turn Output Manager creates output patches", () => {
  const output = new StageTurnOutputManager();
  const turn = output.createTurnOutput({ meeting_id: "meeting_test", stage_id: "stage_review", turn_id: "turn_1", message_refs: ["msg_1"] });
  const stage = output.createStageOutput({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    turn_outputs: [turn.turn_output],
    output_contract: { required_fields: ["completed"] },
    payload: { completed: true }
  });
  assert.equal(stage.ok, true);
  assert.ok(stage.state_patch_proposal);
});

test("29 Memory Commit Pipeline commits valid memory", () => {
  const memory = new MemoryCommitPipeline();
  const request = memory.createMemoryCommitRequest({ meeting_id: "meeting_test", source_ref: "stage_output_1", content: { decision: "go" } });
  const commit = memory.commitMemory({ request: request.memory_commit_request });
  assert.equal(commit.memory_commit_result.status, "committed");
});

test("33 Agent Invocation Gateway invokes deterministic adapter", () => {
  const gateway = new AgentInvocationGateway();
  const request = gateway.buildInvocationRequest({
    dispatch: { dispatch_id: "d1", meeting_id: "meeting_test", stage_id: "stage_review", agent_id: "agent_reviewer", invocation_reason: "test", context_view_ref: "ctx_1" }
  });
  const result = gateway.invokeAgent({
    invocation_request: request.invocation_request,
    permission_snapshot: testPermissionSnapshot
  });
  assert.equal(result.ok, true);
  assert.ok(result.latest_agent_output.claim);
});

test("34 Agent Output Normalizer normalizes raw output", () => {
  const normalizer = new AgentOutputNormalizer();
  const result = normalizer.normalizeRawOutput({
    meeting_id: "meeting_test",
    stage_id: "stage_review",
    agent_id: "agent_reviewer",
    raw_output: { claim: "normalized", evidence_refs: ["e1"] },
    output_contract: { required_fields: { claim: ["claim"] } }
  });
  assert.equal(result.ok, true);
  assert.equal(result.normalized_object.output_type, "claim");
});

test("35 Artifact Registry stores artifacts and objects", () => {
  const registry = new ArtifactObjectRegistry();
  const artifact = registry.registerArtifactCandidate({ meeting_id: "meeting_test", artifact_type: "claim", content: { claim: "x" } });
  const promoted = registry.promoteArtifact({ artifact_id: artifact.artifact_ref });
  const object = registry.registerObject({ meeting_id: "meeting_test", object_type: "claim", object: { claim: "x" }, artifact_ref: artifact.artifact_ref });
  assert.equal(promoted.normalized_object.status, "promoted");
  assert.equal(registry.resolveObjectRef(object.object_ref).object.claim, "x");
});

test("36 Claim Evidence Assumption Store validates support", () => {
  const store = new ClaimEvidenceAssumptionStore();
  const evidence = store.registerEvidence({ meeting_id: "meeting_test", evidence: { source: "brief" } });
  const claim = store.registerClaim({ meeting_id: "meeting_test", claim: "x", evidence_refs: [evidence.evidence_record.evidence_id] });
  const audit = store.validateClaimSupport({ claim_id: claim.claim_record.claim_id, require_evidence: true });
  assert.equal(audit.status, "passed");
});

test("38 Context Budget Manager allocates and trims", () => {
  const budget = new ContextBudgetManager();
  const allocated = budget.allocateBudget({ max_tokens: 1000, categories: { messages: 2, memory: 1 } });
  const trimmed = budget.trimContext({ items: [{ priority: 1 }, { priority: 5 }], max_items: 1 });
  assert.equal(allocated.context_budget.available_tokens, 500);
  assert.equal(trimmed.context_budget_result.selected_items.length, 1);
});

test("39 Runtime Patch Impact Analysis rejects completed-stage impact", () => {
  const analysis = new RuntimePatchImpactAnalysis();
  const impact = analysis.analyzeRuntimePatch({
    runtime_patch: { operations: [{ op: "replace", path: "/stages/stage_done/name", value: "x" }] },
    current_state: { completed_stage_ids: ["stage_done"] },
    current_manifest: { meeting_contract: { meeting_id: "meeting_test" } }
  });
  assert.equal(impact.impact_report.affects_completed_stage, true);
});

test("40 Quality Gate Arbiter evaluates required evidence", () => {
  const gate = new QualityGateArbiter();
  const result = gate.evaluateGate({ object: { claim: "x" }, policy: { require_evidence: true } });
  assert.equal(result.gate_result.status, "degraded");
});

test("41 Issue Conflict Decision Registry tracks issues and decisions", () => {
  const registry = new IssueConflictDecisionRegistry();
  const issue = registry.registerIssue({ meeting_id: "meeting_test", title: "Missing evidence" });
  const decision = registry.registerDecision({ meeting_id: "meeting_test", decision: { selected: "A" }, rationale: "best score" });
  assert.equal(issue.issue_record.status, "open");
  assert.equal(decision.decision_record.status, "active");
});

test("42 Candidate Lifecycle Manager dedupes and selects", () => {
  const manager = new CandidateLifecycleManager();
  const first = manager.registerCandidate({ meeting_id: "meeting_test", candidate: { title: "A" } });
  const second = manager.registerCandidate({ meeting_id: "meeting_test", candidate: { title: "A" } });
  const selected = manager.selectCandidate({ candidate_id: first.candidate_record.candidate_id, reason: "best" });
  assert.equal(second.candidate_record.status, "duplicate");
  assert.equal(selected.normalized_object.status, "selected");
});

test("43 Timeline Branch Manager creates and merges branches", () => {
  const manager = new TimelineBranchManager();
  const timeline = manager.createTimeline({ meeting_id: "meeting_test", root_state: { value: 1 } });
  const branch = manager.createBranch({ meeting_id: "meeting_test", timeline_id: timeline.timeline_record.timeline_id, parent_branch_id: timeline.branch_record.branch_id });
  manager.appendTimelineEvent({ branch_id: branch.branch_record.branch_id, event: { event_id: "evt_1" } });
  const merged = manager.mergeBranch({ source_branch_id: branch.branch_record.branch_id, target_branch_id: timeline.branch_record.branch_id });
  assert.equal(merged.normalized_object.source.status, "merged");
});

test("44 Knowledge Boundary Manager detects forbidden terms", () => {
  const manager = new KnowledgeBoundaryManager();
  const boundary = manager.compileBoundary({ agent_id: "agent_reviewer", forbidden_terms: ["future"] });
  const result = manager.checkBoundary({ content: "future secret", boundary_contract: boundary.boundary_contract });
  assert.equal(result.ok, false);
});

test("45 Concurrency Lock Manager acquires and releases locks", () => {
  const locks = new ConcurrencyLockManager();
  const acquired = locks.acquireLock({ owner_id: "tx1", resources: ["/risk/items"] });
  const conflict = locks.acquireLock({ owner_id: "tx2", resources: ["/risk/items"] });
  const released = locks.releaseLock({ lock_id: acquired.lock_result.lock_id });
  assert.equal(acquired.ok, true);
  assert.equal(conflict.ok, false);
  assert.equal(released.ok, true);
});

test("46 Resource Governor enforces budgets", () => {
  const governor = new ResourceGovernor();
  governor.allocateResourceBudget({ meeting_id: "meeting_test", limits: { tokens: 10 } });
  const result = governor.chargeUsage({ meeting_id: "meeting_test", usage: { tokens: 12 } });
  assert.equal(result.ok, false);
  assert.equal(result.resource_result.exceeded[0], "tokens");
});

test("47 Visibility Permission Runtime redacts hidden fields", () => {
  const visibility = new VisibilityPermissionRuntime();
  const result = visibility.redactObject({
    subject_id: "agent_reviewer",
    object: { public: "ok", secret: "hide" },
    visibility_rule: { hidden_paths: ["/secret"] },
    permission_snapshot: {}
  });
  assert.equal(result.normalized_object.secret, "[redacted]");
});

test("48 Debug Replay Console builds timeline and replay view", () => {
  const trace = new TraceReplayAudit();
  trace.recordRuntimeFact({ meeting_id: "meeting_test", record_type: "x", decision: "ok" });
  const console = new DebugReplayConsole();
  const timeline = console.buildDebugTimeline({ trace_records: trace.queryTrace({ meeting_id: "meeting_test" }), meeting_id: "meeting_test" });
  const view = console.createReplayConsoleView({ replay_plan: { replay_plan_id: "rp", trace_record_refs: ["tr"] }, replay_result: { status: "replayed" } });
  assert.equal(timeline.debug_timeline.items.length, 1);
  assert.equal(view.replay_console_view.replay_status, "replayed");
});

test("48 Debug Replay Console builds runtime tree text", () => {
  const trace = new TraceReplayAudit();
  trace.recordRuntimeFact({ meeting_id: "meeting_tree", record_type: "meeting.started", decision: "running" });
  trace.recordRuntimeFact({ meeting_id: "meeting_tree", stage_id: "stage_frame", record_type: "stage.started", decision: "running" });
  trace.recordRuntimeFact({ meeting_id: "meeting_tree", stage_id: "stage_frame", turn_id: "turn_1", record_type: "turn.output.created", decision: "created" });
  trace.recordRuntimeFact({ meeting_id: "meeting_tree", stage_id: "stage_frame", turn_id: "turn_1", agent_id: "agent_facilitator", record_type: "agent.invoked", decision: "invoked" });
  trace.recordRuntimeFact({ meeting_id: "meeting_tree", stage_id: "stage_frame", turn_id: "turn_1", agent_id: "agent_facilitator", record_type: "message.created", decision: "created" });
  trace.recordRuntimeFact({ meeting_id: "meeting_tree", stage_id: "stage_converge", turn_id: "turn_1", agent_id: "agent_evaluator", record_type: "quality_gate.evaluated", decision: "passed" });

  const console = new DebugReplayConsole();
  const tree = console.buildRuntimeTree({
    trace_records: trace.queryTrace({ meeting_id: "meeting_tree" }),
    meeting_id: "meeting_tree",
    stage_order: ["stage_frame", "stage_converge"]
  }).debug_tree;
  const text = console.renderRuntimeTreeText({ debug_tree: tree }).tree_text;

  assert.equal(tree.record_count, 6);
  assert.equal(tree.root.children[0].label, "Runtime");
  assert.equal(tree.root.children[1].label, "Stage stage_frame");
  assert.equal(tree.root.children[1].children[1].label, "Turn turn_1");
  assert.equal(tree.root.children[1].children[1].children[1].label, "Agent agent_facilitator");
  assert.match(text, /Meeting meeting_tree（会议） \[6 records\]/);
  assert.match(text, /Stage stage_frame（阶段） \[4 records\]/);
  assert.match(text, /Turn turn_1（轮次） \[3 records\]/);
  assert.match(text, /Agent agent_facilitator（智能体） \[2 records\]/);
  assert.match(text, /TraceReplayAudit: agent.invoked（Agent 已调用） \[invoked\]/);
});

test("49 Interactive Debugger disables safely without TTY", async () => {
  const warnings = [];
  const debuggerRuntime = new InteractiveDebugger({
    input: { isTTY: false },
    output: { write() {} },
    log: () => {},
    warn: (message) => warnings.push(message)
  });

  assert.equal(debuggerRuntime.enabled, false);
  assert.deepEqual(warnings, ["[Debugger] Stdin is not a TTY. Interactive mode disabled."]);
  await assert.doesNotReject(debuggerRuntime.breakpoint("before_stage", { MEETING_ID: "meeting_test" }));
  assert.equal(debuggerRuntime.context.MEETING_ID, "meeting_test");
  assert.doesNotThrow(() => debuggerRuntime.close());
});
