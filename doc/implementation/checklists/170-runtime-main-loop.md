# 170 Runtime Main Loop Checklist

Design document: `doc/设计/result/170_Runtime执行主循环设计-prompt-result.md`

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Runtime Session initialization | `createSession()` initializes Controller and stores session metadata | `tests/17-runtime-main-loop.test.js` |
| Deterministic Runtime Tick | `runTick()` creates tick records with stage, actions, decision, and trace ref | `tests/17-runtime-main-loop.test.js` |
| Stage start phase | Each running tick calls Controller `startStage()` | `tests/17-runtime-main-loop.test.js` |
| Stage mode planning | Tick calls `planStageExecution()` and uses returned stage execution plan | `tests/17-runtime-main-loop.test.js` |
| Agent invocation phase | Tick schedules each stage agent through Controller dispatch | `tests/17-runtime-main-loop.test.js` |
| Agent Output Protocol phase | Agent gateway output is handed to Controller, then Kernel pipeline | `tests/17-runtime-main-loop.test.js` |
| Message/Event/Action/Patch orchestration | Tick records the composite output handling results from Controller/Kernel | `tests/17-runtime-main-loop.test.js` |
| State Transaction coordination | Kernel/Controller path commits patches when agent output contains action intent | Covered by `tests/31-runtime-kernel.test.js`; loop path covers claim-only completion |
| Stage completion phase | Tick calls `completeStage()` and advances until no stages remain | `tests/17-runtime-main-loop.test.js` |
| Termination judgment | `runUntilComplete()` stops on completed/degraded/terminated or tick limit | `tests/17-runtime-main-loop.test.js` |
| Trace/Audit recording | `recordTickTrace()` writes session and tick trace records | `tests/17-runtime-main-loop.test.js` |
| Replaceable Agent Gateway | Constructor accepts `agentGateway`; default gateway is deterministic | `tests/17-runtime-main-loop.test.js` |

