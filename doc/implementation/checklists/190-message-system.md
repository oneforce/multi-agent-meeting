# 190 Message System Checklist

Design document: `doc/设计/result/190_Message_System设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Message Envelope | `createMessageEnvelope()` assigns unique ID, source, scope, payload, metadata, lifecycle, trace | `tests/19-message-system.test.js` |
| Message Contract validation | `validateMessageContract()` checks meeting/stage, type, payload fields, and blocks committed patch payloads | `tests/19-message-system.test.js` |
| Permission checks | `checkMessagePermission()` enforces create/claim/action-intent capabilities | `tests/19-message-system.test.js` |
| Routing resolution | `resolveMessageRouting()` supports `stage_scope`, `controller_only`, `agent_private`, `system_internal` | `tests/19-message-system.test.js` |
| Visibility snapshots | `resolveMessageVisibility()` creates per-recipient visible/redacted field snapshots | `tests/19-message-system.test.js` |
| Message lifecycle management | `emitMessageLifecycleEvent()` produces created/routed/blocked lifecycle events | `tests/19-message-system.test.js` |
| Message Quality Gate | `runMessageQualityGate()` flags empty payload, missing evidence, boundary violations | `tests/19-message-system.test.js` |
| Message Store persistence | `persistMessageRecord()` saves routed message in `InMemoryMessageStore` | `tests/19-message-system.test.js` |
| Message-to-Event handoff | `createEventHandoffRequest()` creates handoff for claim/risk/proposal/action-intent | `tests/19-message-system.test.js` |
| Message index State Patch Proposal | `buildMessage()` emits message index patch proposal without committing it | `tests/19-message-system.test.js` |
| Context Refresh request | `createContextRefreshRequest()` emits request after routing/visibility | `tests/19-message-system.test.js` |
| Trace record | `recordMessageTrace()` records validation, routing, visibility, handoff, permission and quality | `tests/19-message-system.test.js` |
| Lifecycle audit | `auditMessageLifecycle()` checks stored route and visibility evidence | Implemented in `src/modules/message-system/index.js` |

