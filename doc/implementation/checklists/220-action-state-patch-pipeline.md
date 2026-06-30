# 220 Action & State Patch Pipeline Checklist

Design document: `doc/设计/result/220_Action与State_Patch_Pipeline设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Action Proposal intake | `receiveActionProposal()` creates intake record with event ref and trace context | `tests/22-action-state-patch-pipeline.test.js` |
| Action schema validation | `validateActionProposal()` checks action type, source, target, payload, idempotency | `tests/22-action-state-patch-pipeline.test.js` |
| Permission/Capability check | `checkActionPermission()` checks `action.propose`, action type capability, and target state plane write | `tests/22-action-state-patch-pipeline.test.js` |
| Action-to-Patch compilation | `compileActionToPatch()` supports operations, update/append/degrade/message-index/candidate-evaluation actions | `tests/22-action-state-patch-pipeline.test.js` |
| Patch impact analysis | `analyzePatchImpact()` detects state planes, dirty paths, context refresh, memory commit, quality gate need | `tests/22-action-state-patch-pipeline.test.js` |
| Patch validation | Pipeline calls `StateTransactionManager.validateStatePatchProposal()` before commit | `tests/22-action-state-patch-pipeline.test.js` |
| Quality Gate trigger | High-impact planes produce `quality_gate_request` before/alongside commit | Implemented in `src/modules/action-state-patch-pipeline/index.js` |
| Transaction Commit | Pipeline delegates formal state write to State Transaction Manager | `tests/22-action-state-patch-pipeline.test.js` |
| Rollback/Reject handling | Invalid or unauthorized action returns reject instruction and trace | `tests/22-action-state-patch-pipeline.test.js` |
| Context Refresh request | Commit result propagates context refresh request from transaction layer | `tests/22-action-state-patch-pipeline.test.js` |
| Memory Commit request | Commit result propagates memory commit request from transaction layer | `tests/22-action-state-patch-pipeline.test.js` |
| Trace Record generation | `recordPipelineTrace()` records event/message/action/patch/commit lineage | `tests/22-action-state-patch-pipeline.test.js` |
| Replayability audit | `auditStatePatchReplayability()` checks action ref and state diff/commit evidence | Implemented in `src/modules/action-state-patch-pipeline/index.js` |

