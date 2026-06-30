# 370 State Transaction Checklist

Design document: `doc/设计/result/370_State_Transaction与Rollback设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Transaction boundary creation | `createTransaction()` assigns transaction ID, scope, patch set, read/write set, base version, source chain | `tests/37-state-transaction.test.js` |
| Patch committability validation | `validateStatePatchProposal()` checks patch ID, operations, op type, path, allowed/forbidden state scope, values | `tests/37-state-transaction.test.js` |
| Permission snapshot binding | `bindPermissionSnapshot()` binds actor capabilities to transaction | `tests/37-state-transaction.test.js` |
| Conflict detection | `detectStateWriteConflicts()` blocks stale `base_version` writes | `tests/37-state-transaction.test.js` |
| Commit Plan compilation | `compileCommitPlan()` creates patch refs, operations, write set, and base version | `tests/37-state-transaction.test.js` |
| Pre-commit Quality Gate | `requestPreCommitQualityGate()` gates high-impact planes with configurable result | Implemented in `src/modules/state-transaction/index.js` |
| Atomic commit | `commitStateTransaction()` applies all operations through `InMemoryStateStore.commit()` with expected version | `tests/37-state-transaction.test.js` |
| Rollback pending transaction | `rollbackPendingTransaction()` creates rollback record on validation, permission, conflict, gate, or commit failure | `tests/37-state-transaction.test.js` |
| Compensation for committed transaction | `rollbackTransaction()` generates compensating patch for committed transaction | Implemented in `src/modules/state-transaction/index.js` |
| Checkpoint-style versioning | `InMemoryStateStore` keeps monotonic state version and rejects version mismatch | `tests/37-state-transaction.test.js` |
| Context Refresh trigger | Commit and rollback results include context refresh request | `tests/37-state-transaction.test.js` |
| Memory Commit outbox | Commit result includes memory commit request and does not roll back state for memory absence | `tests/37-state-transaction.test.js` |
| Transaction Trace | Commit/rollback writes `transaction.committed` or `transaction.rolled_back` records | `tests/37-state-transaction.test.js` |
| Transaction audit | `auditStateTransaction()` checks commit/rollback and permission evidence | Implemented in `src/modules/state-transaction/index.js` |

