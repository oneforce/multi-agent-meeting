# 310 Runtime Kernel Checklist

Design document: `doc/设计/result/310_Runtime_Kernel设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Unified `RuntimeKernelRequest` envelope and hook handling | `RuntimeKernel.handleHook()` validates `meeting_id`, `hook`, and `trace_context` before dispatch | `tests/31-runtime-kernel.test.js` |
| Stage Contract Enforcement | `evaluateStageStart()` checks stage manifest, required inputs, partial policy, and returns `start_stage` or `block_stage` | `tests/31-runtime-kernel.test.js` |
| Agent Invocation Guard | `guardAgentInvocation()` verifies stage-declared agent, `agent.invoke` permissions, and context view existence | Covered through controller dispatch in `tests/16-meeting-controller.test.js` |
| Agent Output Intake | `intakeAgentOutput()` forces raw output through Agent Output Protocol before Message/Event/Action/Patch | `tests/31-runtime-kernel.test.js` |
| Message/Event bridge | Agent output result is passed to Message System, then Event Service when handoff exists | `tests/31-runtime-kernel.test.js` |
| Action Admission Control | Kernel delegates action to `ActionStatePatchPipeline.processAction()` | `tests/31-runtime-kernel.test.js` |
| State Patch Transaction Gate | Kernel delegates patch commit to `StateTransactionManager.commitStateTransaction()` | `tests/31-runtime-kernel.test.js` |
| Context Refresh orchestration | Kernel returns context refresh requests from invocation guard, message routing, and commits | `tests/31-runtime-kernel.test.js` |
| Quality Gate trigger/result handling | `triggerQualityGate()` returns flow instruction and trace; downstream gate requests are propagated | Covered indirectly in message/output/patch tests |
| Trace Record Assembly | `recordTrace()` writes kernel-level trace for every hook branch | `tests/31-runtime-kernel.test.js` |
| Output Finalization Guard | `finalizeOutput()` validates final output required fields and degraded markers | Implemented in `src/modules/runtime-kernel/index.js`; no separate final-output module test yet |
| Runtime degradation/block semantics | Kernel returns `blocked`, `degraded`, `message_blocked`, `committed`, or `accepted` decisions | `tests/31-runtime-kernel.test.js` |

