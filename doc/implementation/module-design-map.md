# Module Design Map

All requested modules have matching design documents under `doc/设计/result/`.

| Requested module | Design document | Implementation entry | Test file |
| --- | --- | --- | --- |
| 06 Meeting Type | `doc/设计/result/060_MeetingType设计-prompt-result.md` | `src/modules/meeting-type/index.js` | `tests/06-meeting-type.test.js` |
| 31 Runtime Kernel | `doc/设计/result/310_Runtime_Kernel设计-prompt-result.md` | `src/modules/runtime-kernel/index.js` | `tests/31-runtime-kernel.test.js` |
| 32 Runtime Manifest Compiler | `doc/设计/result/320_Runtime_Manifest_Compiler设计-prompt-result.md` | `src/modules/runtime-manifest-compiler/index.js` | `tests/32-runtime-manifest-compiler.test.js` |
| 16 Meeting Controller | `doc/设计/result/160_Meeting_Controller设计-prompt-result.md` | `src/modules/meeting-controller/index.js` | `tests/16-meeting-controller.test.js` |
| 17 Runtime 主循环 | `doc/设计/result/170_Runtime执行主循环设计-prompt-result.md` | `src/modules/runtime-main-loop/index.js` | `tests/17-runtime-main-loop.test.js` |
| 18 Agent Output Protocol | `doc/设计/result/180_Agent_Output_Protocol设计-prompt-result.md` | `src/modules/agent-output-protocol/index.js` | `tests/18-agent-output-protocol.test.js` |
| 19 Message System | `doc/设计/result/190_Message_System设计-prompt-result.md` | `src/modules/message-system/index.js` | `tests/19-message-system.test.js` |
| 20 Event System | `doc/设计/result/200_Event_System与Event_Service设计-prompt-result.md` | `src/modules/event-system/index.js` | `tests/20-event-system.test.js` |
| 22 Action & State Patch Pipeline | `doc/设计/result/220_Action与State_Patch_Pipeline设计-prompt-result.md` | `src/modules/action-state-patch-pipeline/index.js` | `tests/22-action-state-patch-pipeline.test.js` |
| 37 State Transaction | `doc/设计/result/370_State_Transaction与Rollback设计-prompt-result.md` | `src/modules/state-transaction/index.js` | `tests/37-state-transaction.test.js` |
| 30 Trace | `doc/设计/result/300_Trace_Replay_Audit设计-prompt-result.md` | `src/modules/trace/index.js` | `tests/30-trace.test.js` |
| 21 Message-to-Event Converter | `doc/设计/result/210_Message-to-Event转换规则设计-prompt-result.md` | `src/modules/message-to-event/index.js` | `tests/21-48-remaining-modules.test.js` |
| 23 Agent Influence Engine | `doc/设计/result/230_Agent影响机制设计-prompt-result.md` | `src/modules/agent-influence/index.js` | `tests/21-48-remaining-modules.test.js` |
| 24 Context Refresh Manager | `doc/设计/result/240_Context_Refresh与Context_View更新设计-prompt-result.md` | `src/modules/context-refresh/index.js` | `tests/21-48-remaining-modules.test.js` |
| 25 Agent Invocation Scheduler | `doc/设计/result/250_Agent_Invocation_Scheduler设计.md` | `src/modules/agent-invocation-scheduler/index.js` | `tests/21-48-remaining-modules.test.js` |
| 26 Event Interrupt Policy | `doc/设计/result/260_Event_Handling与Interrupt_Policy设计-prompt-result.md` | `src/modules/event-interrupt-policy/index.js` | `tests/21-48-remaining-modules.test.js` |
| 27 Runtime Permission Capability | `doc/设计/result/270_Runtime_Permission与Capability设计-prompt-result.md` | `src/modules/runtime-permission/index.js` | `tests/21-48-remaining-modules.test.js` |
| 28 Stage/Turn Output Manager | `doc/设计/result/280_Stage_Output与Turn_Output设计-prompt-result.md` | `src/modules/stage-turn-output/index.js` | `tests/21-48-remaining-modules.test.js` |
| 29 Memory Commit Pipeline | `doc/设计/result/290_Memory_Commit_Pipeline设计-prompt-result.md` | `src/modules/memory-commit-pipeline/index.js` | `tests/21-48-remaining-modules.test.js` |
| 33 Agent Invocation Gateway | `doc/设计/result/330_Agent_Invocation_Gateway设计-prompt-result.md` | `src/modules/agent-invocation-gateway/index.js` | `tests/21-48-remaining-modules.test.js` |
| 34 Agent Output Normalizer | `doc/设计/result/340_Agent_Output_Normalizer设计-prompt-result.md` | `src/modules/agent-output-normalizer/index.js` | `tests/21-48-remaining-modules.test.js` |
| 35 Artifact/Object Registry | `doc/设计/result/350_Artifact_Store与Object_Registry设计-prompt-result.md` | `src/modules/artifact-registry/index.js` | `tests/21-48-remaining-modules.test.js` |
| 36 Claim/Evidence/Assumption Store | `doc/设计/result/360_Claim_Evidence_Assumption_Store设计-prompt-result.md` | `src/modules/claim-evidence-store/index.js` | `tests/21-48-remaining-modules.test.js` |
| 38 Context Budget Manager | `doc/设计/result/380_Context_Budget_Manager设计-prompt-result.md` | `src/modules/context-budget-manager/index.js` | `tests/21-48-remaining-modules.test.js` |
| 39 Runtime Patch Impact Analysis | `doc/设计/result/390_Runtime_Patch与Impact_Analysis设计-prompt-result.md` | `src/modules/runtime-patch-impact/index.js` | `tests/21-48-remaining-modules.test.js` |
| 40 Quality Gate Arbiter | `doc/设计/result/400_Quality_Gate_Arbiter设计-prompt-result.md` | `src/modules/quality-gate-arbiter/index.js` | `tests/21-48-remaining-modules.test.js` |
| 41 Issue/Conflict/Decision Registry | `doc/设计/result/410_Issue_Conflict_Decision_Registry设计-prompt-result.md` | `src/modules/issue-conflict-decision-registry/index.js` | `tests/21-48-remaining-modules.test.js` |
| 42 Candidate Lifecycle Manager | `doc/设计/result/420_Candidate_Lifecycle_Manager设计-prompt-result.md` | `src/modules/candidate-lifecycle/index.js` | `tests/21-48-remaining-modules.test.js` |
| 43 Timeline/Branch Manager | `doc/设计/result/430_Timeline与Branch_Manager设计-prompt-result.md` | `src/modules/timeline-branch-manager/index.js` | `tests/21-48-remaining-modules.test.js` |
| 44 Knowledge Boundary Manager | `doc/设计/result/440_Knowledge_Boundary_Manager设计-prompt-result.md` | `src/modules/knowledge-boundary/index.js` | `tests/21-48-remaining-modules.test.js` |
| 45 Concurrency Lock Manager | `doc/设计/result/450_Concurrency_Lock_Manager设计-prompt-result.md` | `src/modules/concurrency-lock-manager/index.js` | `tests/21-48-remaining-modules.test.js` |
| 46 Resource Governor | `doc/设计/result/460_Resource_Governor设计-prompt-result.md` | `src/modules/resource-governor/index.js` | `tests/21-48-remaining-modules.test.js` |
| 47 Visibility Permission Runtime | `doc/设计/result/470_Visibility_Permission_Runtime设计-prompt-result.md` | `src/modules/visibility-permission-runtime/index.js` | `tests/21-48-remaining-modules.test.js` |
| 48 Debug Replay Console | `doc/设计/result/480_Debug_View与Replay_Console设计-prompt-result.md` | `src/modules/debug-replay-console/index.js` | `tests/21-48-remaining-modules.test.js` |

End-to-end all-module test: `tests/00-all-modules-e2e.test.js`.

Missing design documents: none.
