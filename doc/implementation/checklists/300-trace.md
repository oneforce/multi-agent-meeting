# 300 Trace Replay Audit Checklist

Design document: `doc/设计/result/300_Trace_Replay_Audit设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Trace Contract compilation | `compileTraceContract()` creates record types, retention, snapshot policy, audit invariants | Covered by manifest compiler in `tests/32-runtime-manifest-compiler.test.js` |
| Runtime Fact recording | `recordRuntimeFact()` appends hashed records to an append-only in-memory ledger | `tests/30-trace.test.js` |
| Causal chain recording | `recordProtocolChainTrace()` links raw output, normalized output, message, event, action, patch refs | Covered indirectly in protocol/kernel tests |
| Snapshot/reference support | Trace records include `input_refs`, `output_refs`, `object_refs`, `snapshot_refs` | `tests/30-trace.test.js` |
| Agent Invocation trace | `recordAgentInvocationTrace()` records invocation, context, permission, output refs | Implemented in `src/modules/trace/index.js` |
| Protocol Chain trace | `recordProtocolChainTrace()` warns on action-without-event or patch-without-action | Implemented in `src/modules/trace/index.js` |
| Trace query | `queryTrace()` filters records by meeting/stage/correlation fields | `tests/30-trace.test.js` |
| Replay Plan generation | `createReplayPlan()` selects ordered records for meeting/stage/correlation scope | `tests/30-trace.test.js` |
| Strict Replay | `executeStrictReplay()` checks hash presence and causal ordering without LLM calls | `tests/30-trace.test.js` |
| Audit Invariant checks | `auditInvariants()` checks patch/action/permission/transaction lineage | `tests/30-trace.test.js` |
| User audit summary | `generateUserAuditSummary()` redacts or reports audit issue count/codes | Implemented in `src/modules/trace/index.js` |
| Trace Store adapter | `InMemoryTraceStore` supports append/query/get/all and is constructor-injectable | `tests/30-trace.test.js` |

