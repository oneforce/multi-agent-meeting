# 160 Meeting Controller Checklist

Design document: `doc/设计/result/160_Meeting_Controller设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Meeting lifecycle state machine | `initialize()`, `startMeeting()`, `completeStage()`, and `terminate()` manage `created/running/completed/degraded/terminated` | `tests/16-meeting-controller.test.js` |
| Stage start control | `startStage()` calls Runtime Kernel `before_stage_start` instead of inlining rules | `tests/16-meeting-controller.test.js` |
| Stage execution plan | `planStageExecution()` returns mode, agents, gates, and output contract | `tests/16-meeting-controller.test.js` |
| Agent invocation scheduling | `scheduleAgentInvocation()` builds dispatch only after Kernel guard passes | `tests/16-meeting-controller.test.js` |
| Agent output handoff | `handleAgentOutputReceived()` calls Kernel `after_agent_output`, not direct state mutation | `tests/16-meeting-controller.test.js` |
| Message/Event/Action flow advancement | Controller receives Kernel outputs including message, event, action, patch, commit, refresh | `tests/16-meeting-controller.test.js` |
| Action/Patch commit coordination | Controller records commit version/diff from Kernel results | `tests/16-meeting-controller.test.js` |
| Context Refresh trigger | Controller creates default context view and propagates Kernel context refresh requests | `tests/16-meeting-controller.test.js` |
| Stage completion judgment | `completeStage()` checks completion criteria, advances cursor, or marks degraded | `tests/16-meeting-controller.test.js` |
| Memory Commit trigger | `completeStage()` emits stage memory commit request when configured | Implemented in `src/modules/meeting-controller/index.js` |
| Trace recording | Controller writes initialization, meeting, stage plan, completion, termination traces | `tests/16-meeting-controller.test.js` |
| Lightweight boundary | Controller delegates protocol, permission, quality, and state rules to Kernel/modules | Covered by `tests/16-meeting-controller.test.js` and `tests/31-runtime-kernel.test.js` |

