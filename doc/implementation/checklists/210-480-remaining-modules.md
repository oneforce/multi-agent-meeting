# Remaining Runtime Modules Checklist

This file covers the modules completed after the initial 10-module batch. Each module is independently importable and is exercised by `tests/21-48-remaining-modules.test.js`; the full old+new runtime chain is exercised by `tests/00-all-modules-e2e.test.js`.

## 210 Message-to-Event Converter

Design document: `doc/设计/result/210_Message-to-Event转换规则设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Compile conversion rules | `compileConversionRule()` stores message type to event type mapping with required fields and priority | `tests/21-48-remaining-modules.test.js` |
| Validate message before conversion | `validateMessageForConversion()` checks message id, type, mapping, and required payload | `tests/21-48-remaining-modules.test.js` |
| Deterministic message-to-event conversion | `convertMessageToEvents()` emits event bundle from message payload and configured policy | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Trace conversion decisions | Conversion and rejection write trace records | `tests/00-all-modules-e2e.test.js` |

## 230 Agent Influence Engine

Design document: `doc/设计/result/230_Agent影响机制设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Register influence signal | `registerInfluenceSignal()` records source agent, target agent, signal type, weight, evidence refs | `tests/21-48-remaining-modules.test.js` |
| Compute influence state | `computeInfluenceState()` aggregates scores by target agent | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Patch impact into runtime state | `createInfluencePatch()` returns state patch proposal for influence state | `tests/21-48-remaining-modules.test.js` |
| Trace influence | Signal registration writes trace | `tests/00-all-modules-e2e.test.js` |

## 240 Context Refresh Manager

Design document: `doc/设计/result/240_Context_Refresh与Context_View更新设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Create refresh request | `createRefreshRequest()` returns structured refresh request with stage, agent, budget, visibility, object refs | `tests/21-48-remaining-modules.test.js` |
| Build Context View | `buildContextView()` builds state summary, visible message refs, memory refs, artifact refs, forbidden terms, budget | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Apply visibility/budget | Context view filters messages and applies max item budget | `tests/21-48-remaining-modules.test.js` |
| Audit Context View | `auditContextView()` detects missing id, missing visibility, and budget overflow | `tests/00-all-modules-e2e.test.js` |

## 250 Agent Invocation Scheduler

Design document: `doc/设计/result/250_Agent_Invocation_Scheduler设计.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Select invocable agents | `selectAgents()` filters stage agents through `agent.invoke` permission | `tests/21-48-remaining-modules.test.js` |
| Build invocation plan | `buildInvocationPlan()` creates dispatches with order, agent id, context ref, reason | `tests/21-48-remaining-modules.test.js` |
| Schedule stage invocations | `scheduleStageInvocations()` combines selection and plan generation | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Trace scheduling | Schedule writes invocation plan trace | `tests/00-all-modules-e2e.test.js` |

## 260 Event Interrupt Policy

Design document: `doc/设计/result/260_Event_Handling与Interrupt_Policy设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Classify interrupt events | `classifyEvent()` flags interrupt/gate/conflict/critical events | `tests/21-48-remaining-modules.test.js` |
| Decide interrupt action | `decideInterrupt()` returns continue/pause/terminate and interrupt request | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Preserve controller boundary | Returns instruction only; does not mutate controller state directly | `tests/21-48-remaining-modules.test.js` |
| Trace interrupt decision | Decision writes trace record | `tests/00-all-modules-e2e.test.js` |

## 270 Runtime Permission Capability

Design document: `doc/设计/result/270_Runtime_Permission与Capability设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Compile frozen permission snapshot | `compilePermissionSnapshot()` stores actors, roles, allowed, denied, frozen marker | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Capability check | `checkCapability()` checks one or more capabilities and returns permission result | `tests/21-48-remaining-modules.test.js` |
| Agent invocation permission | `canInvokeAgent()` checks `agent.invoke` plus required capabilities | Implementation in `src/modules/runtime-permission/index.js` |
| State write permission | `canWriteState()` checks `state.write.<plane>` | Implementation in `src/modules/runtime-permission/index.js` |

## 280 Stage/Turn Output Manager

Design document: `doc/设计/result/280_Stage_Output与Turn_Output设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Create Turn Output | `createTurnOutput()` records turn, messages, actions, summary, status | `tests/21-48-remaining-modules.test.js` |
| Create Stage Output | `createStageOutput()` aggregates turn outputs and messages, validates required payload fields | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Emit State Patch Proposal | Stage output emits `/stage_outputs/<stage_id>` patch proposal | `tests/21-48-remaining-modules.test.js` |
| Final output frame | `finalizeOutput()` creates final output object from stage output | Implementation in `src/modules/stage-turn-output/index.js` |

## 290 Memory Commit Pipeline

Design document: `doc/设计/result/290_Memory_Commit_Pipeline设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Create commit request | `createMemoryCommitRequest()` creates source ref, type, content, summary, policy | `tests/21-48-remaining-modules.test.js` |
| Validate request | `validateMemoryCommit()` checks meeting id, source ref, and quality policy | `tests/21-48-remaining-modules.test.js` |
| Commit memory | `commitMemory()` stores memory record and returns committed result | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Degrade on invalid memory | Invalid request returns rejected/degrade result, not state rollback | Implementation in `src/modules/memory-commit-pipeline/index.js` |

## 330 Agent Invocation Gateway

Design document: `doc/设计/result/330_Agent_Invocation_Gateway设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Build invocation request | `buildInvocationRequest()` creates invocation id, dispatch refs, agent, context, reason | `tests/21-48-remaining-modules.test.js` |
| Permission-gated invocation | `invokeAgent()` checks `agent.invoke` before calling adapter | `tests/21-48-remaining-modules.test.js` |
| Replaceable agent adapter | Constructor accepts `agentAdapter` for deterministic tests or real providers | `tests/00-all-modules-e2e.test.js` |
| Async LLM invocation | `invokeAgentAsync()` awaits Promise adapters and keeps the same permission/trace/result path | `tests/agent-config-and-llm-adapter.test.js`, `tests/brainstorm-example.test.js` |
| YAML Agent definitions | `config/agents/*.yaml` defines role, meeting types, capabilities, model config, prompt, and output contract | `tests/agent-config-and-llm-adapter.test.js` |
| LLM prompt compilation | `buildAgentPrompt()` combines agent YAML, invocation request, context view, state snapshot, stage objective, and output rules | `tests/agent-config-and-llm-adapter.test.js` |
| OpenAI-compatible client | `createOpenAIResponsesClient()` supports env API key/model selection and fake fetch testability | `tests/agent-config-and-llm-adapter.test.js` |
| End-to-end LLM agent mode | Brainstorm example can run with `agentMode: "llm"` and a fake LLM client through the full runtime pipeline | `tests/brainstorm-example.test.js` |
| Trace invocation | Invocation writes input/output refs to trace | `tests/00-all-modules-e2e.test.js` |

## 340 Agent Output Normalizer

Design document: `doc/设计/result/340_Agent_Output_Normalizer设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Infer output type | `normalizeRawOutput()` infers claim/risk/action/speech from raw output | `tests/21-48-remaining-modules.test.js` |
| Normalize payload | Produces normalized output id, output type, message type, payload, summary | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Contract warning | Reports missing required fields as repair/degrade warning | `tests/21-48-remaining-modules.test.js` |
| Text repair fallback | `repairToTextMessage()` converts unstructured output to speech message | Implementation in `src/modules/agent-output-normalizer/index.js` |

## 350 Artifact/Object Registry

Design document: `doc/设计/result/350_Artifact_Store与Object_Registry设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Register artifact candidate | `registerArtifactCandidate()` stores type, content hash, content, metadata, candidate status | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Register object | `registerObject()` stores object type, object data, artifact ref | `tests/21-48-remaining-modules.test.js` |
| Resolve object/artifact ref | `resolveObjectRef()` returns object or artifact by ref | `tests/21-48-remaining-modules.test.js` |
| Promote artifact | `promoteArtifact()` changes candidate to promoted with reason | `tests/21-48-remaining-modules.test.js` |

## 360 Claim/Evidence/Assumption Store

Design document: `doc/设计/result/360_Claim_Evidence_Assumption_Store设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Register evidence | `registerEvidence()` records evidence, source ref, quality | `tests/21-48-remaining-modules.test.js` |
| Register assumption | `registerAssumption()` records assumption and open status | Implementation in `src/modules/claim-evidence-store/index.js` |
| Register claim | `registerClaim()` links claim to evidence/assumptions/source and sets support status | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Validate claim support | `validateClaimSupport()` checks evidence or assumption requirements | `tests/21-48-remaining-modules.test.js` |

## 380 Context Budget Manager

Design document: `doc/设计/result/380_Context_Budget_Manager设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Estimate usage | `estimateBudgetUsage()` computes deterministic character-cost estimates | Implementation in `src/modules/context-budget-manager/index.js` |
| Allocate budget | `allocateBudget()` reserves tokens and allocates available budget by category weight | `tests/21-48-remaining-modules.test.js` |
| Trim context | `trimContext()` priority-sorts, limits item count, and compresses over-budget items | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Return dropped/compressed metadata | Result reports selected items and dropped count | `tests/21-48-remaining-modules.test.js` |

## 390 Runtime Patch Impact Analysis

Design document: `doc/设计/result/390_Runtime_Patch与Impact_Analysis设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Analyze patch impact | `analyzeRuntimePatch()` computes affected paths, planes, context refresh, recompile need, risk level | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Completed-stage protection | Flags patches touching completed stages as high risk | `tests/21-48-remaining-modules.test.js` |
| Compile manifest patch | `compileManifestPatch()` rejects completed-stage patch or returns apply instruction | Implementation in `src/modules/runtime-patch-impact/index.js` |
| Trace impact | Impact analysis writes trace | `tests/00-all-modules-e2e.test.js` |

## 400 Quality Gate Arbiter

Design document: `doc/设计/result/400_Quality_Gate_Arbiter设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Evaluate gate request | `evaluateGate()` checks required fields, evidence, and boundary violation | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Return pass/degrade/block | Gate result status maps to controller instruction | `tests/21-48-remaining-modules.test.js` |
| Repair required flag | Degraded non-hard issues set `repair_required` | `tests/21-48-remaining-modules.test.js` |
| Aggregate gate results | `aggregateGateResults()` produces worst status across gate results | Implementation in `src/modules/quality-gate-arbiter/index.js` |

## 410 Issue/Conflict/Decision Registry

Design document: `doc/设计/result/410_Issue_Conflict_Decision_Registry设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Register Issue | `registerIssue()` stores issue type, title, description, evidence refs, open status | `tests/21-48-remaining-modules.test.js` |
| Register Conflict | `registerConflict()` stores conflict refs, type, severity, open status | Implementation in `src/modules/issue-conflict-decision-registry/index.js` |
| Register Decision | `registerDecision()` stores decision, rationale, selected option, supersedes relation | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Resolve Issue | `resolveIssue()` marks issue resolved with resolution | Implementation in `src/modules/issue-conflict-decision-registry/index.js` |

## 420 Candidate Lifecycle Manager

Design document: `doc/设计/result/420_Candidate_Lifecycle_Manager设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Register Candidate | `registerCandidate()` stores candidate, tags, source refs, hash, status | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Duplicate detection | Same candidate hash is marked duplicate and linked to original | `tests/21-48-remaining-modules.test.js` |
| Candidate transition | `transitionCandidate()` changes lifecycle status with reason | `tests/21-48-remaining-modules.test.js` |
| Select Candidate | `selectCandidate()` transitions candidate to selected | `tests/21-48-remaining-modules.test.js` |

## 430 Timeline/Branch Manager

Design document: `doc/设计/result/430_Timeline与Branch_Manager设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Create Timeline | `createTimeline()` creates timeline and main branch from root state | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Create Branch | `createBranch()` creates branch with parent relation and active status | `tests/21-48-remaining-modules.test.js` |
| Append Timeline Event | `appendTimelineEvent()` appends event to branch timeline | `tests/21-48-remaining-modules.test.js` |
| Merge Branch | `mergeBranch()` appends source events to target and marks source merged | `tests/21-48-remaining-modules.test.js` |

## 440 Knowledge Boundary Manager

Design document: `doc/设计/result/440_Knowledge_Boundary_Manager设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Compile boundary | `compileBoundary()` stores agent, timeline anchor, allowed refs, forbidden terms, private scopes | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Check boundary | `checkBoundary()` detects forbidden terms in content/context | `tests/21-48-remaining-modules.test.js` |
| Return repair/block instruction | Violation returns `repair_or_block`; pass returns `continue` | `tests/21-48-remaining-modules.test.js` |
| Boundary result object | Result includes forbidden terms and boundary id | `tests/21-48-remaining-modules.test.js` |

## 450 Concurrency Lock Manager

Design document: `doc/设计/result/450_Concurrency_Lock_Manager设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Acquire lock | `acquireLock()` locks one or more resources for owner with TTL | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Detect lock conflict | Concurrent resource acquisition returns conflict and wait/retry instruction | `tests/21-48-remaining-modules.test.js` |
| Release lock | `releaseLock()` releases resources by lock id/owner | `tests/21-48-remaining-modules.test.js` |
| Deadlock placeholder | `detectDeadlocks()` returns pass/no cycles for MVP single-process lock graph | Implementation in `src/modules/concurrency-lock-manager/index.js` |

## 460 Resource Governor

Design document: `doc/设计/result/460_Resource_Governor设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Allocate resource budget | `allocateResourceBudget()` creates limits and used counters | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Charge usage | `chargeUsage()` increments used counters and reports exceeded resources | `tests/21-48-remaining-modules.test.js` |
| Throttle decision | `shouldThrottle()` returns whether any resource reached/exceeded limit | Implementation in `src/modules/resource-governor/index.js` |
| Degrade on limit exceeded | Exceeded budget returns `degrade_or_pause` instruction | `tests/21-48-remaining-modules.test.js` |

## 470 Visibility Permission Runtime

Design document: `doc/设计/result/470_Visibility_Permission_Runtime设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Evaluate visibility permission | `evaluateVisibility()` checks subject, hidden paths, and required capability | `tests/21-48-remaining-modules.test.js` |
| Redact object fields | `redactObject()` applies path-level redaction to hidden fields | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Block denied visibility | Denied capability returns block instruction and visibility result | Implementation in `src/modules/visibility-permission-runtime/index.js` |
| Support path-level policy | Uses JSON pointer-like hidden paths | `tests/21-48-remaining-modules.test.js` |

## 480 Debug Replay Console

Design document: `doc/设计/result/480_Debug_View与Replay_Console设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Build debug timeline | `buildDebugTimeline()` transforms trace records into structured timeline items | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| Build runtime tree | `buildRuntimeTree()` groups trace records as Meeting -> Runtime/Stage -> Turn -> Agent -> Record nodes | `tests/21-48-remaining-modules.test.js`, `tests/brainstorm-example.test.js` |
| Render text tree | `renderRuntimeTreeText()` emits a bilingual ASCII tree that can be printed during CLI/runtime execution | `tests/21-48-remaining-modules.test.js`, `tests/brainstorm-example.test.js` |
| Explain failures | `explainFailure()` summarizes rejected/error trace records or audit issues | Implementation in `src/modules/debug-replay-console/index.js` |
| Create replay view | `createReplayConsoleView()` returns replay status, diffs, and record count | `tests/21-48-remaining-modules.test.js`, `tests/00-all-modules-e2e.test.js` |
| JSON-first MVP | Module returns structured JSON for future UI instead of implementing frontend | `tests/21-48-remaining-modules.test.js` |
