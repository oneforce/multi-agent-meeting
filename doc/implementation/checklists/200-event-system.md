# 200 Event System Checklist

Design document: `doc/设计/result/200_Event_System与Event_Service设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Event Schema Registry | Constructor accepts event types and defaults common runtime/message/action events | `tests/20-event-system.test.js` |
| Event normalization | `normalizeEvent()` builds event envelope from raw signal, message, gate result, or event input | `tests/20-event-system.test.js` |
| Event validation | `validateEvent()` checks type, source, scope, payload, and publish permission | `tests/20-event-system.test.js` |
| Message-to-Event conversion | `messageToEvents()` and `normalizeEvent()` map message types to event types | Covered through Message/Kernel tests |
| Event Queue management | `enqueueEvent()` stores priority-sorted queue items with optional dedupe | `tests/20-event-system.test.js` |
| Event Dispatch | `dispatchEvent()` matches subscriptions and invokes handlers | Implemented in `src/modules/event-system/index.js` |
| Event-to-Action compilation | `compileEventToAction()` emits action proposal from `action.proposed` or configured mapping | `tests/20-event-system.test.js` |
| Interrupt/dead-letter handling | `moveToDeadLetter()` isolates invalid events and writes trace | `tests/20-event-system.test.js` |
| Context/Quality/Memory requests | Dispatch handler results can return these request types and Event Service propagates them | Implemented in `src/modules/event-system/index.js` |
| Trace Event recording | `recordEventTrace()` records event source, message/action/patch refs, permission, decision | `tests/20-event-system.test.js` |
| Replay support | `replayEventTimeline()` returns ordered event replay result | Implemented in `src/modules/event-system/index.js` |
| Message/Event/Action separation | Event never commits state; only emits Action/Patch proposals or requests | `tests/20-event-system.test.js` |

