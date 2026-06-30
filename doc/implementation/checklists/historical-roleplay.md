# Historical Roleplay Engineering Checklist

Design source: `/Users/admin/Downloads/chatgpt/归档/工程化设计/会议流程制定工具/result/prompt-历史人物扮演-result.md`

This checklist records the production-shaped implementation for historical figure roleplay. It is not an MVP demo: the flow is a full Meeting Type + Meeting Instance + Service Agent + generated Participant Agent + Runtime Pipeline implementation.

## Architecture Boundary

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Meeting Type is the workflow template, not the fixed agent roster | `config/meeting-types/historical-roleplay.yaml` defines stages, protocol, state schema, and gates without stage agents | `tests/meeting-type-config.test.js`, `tests/historical-roleplay-config.test.js` |
| Meeting Instance owns participant/service agents | `config/meeting-instances/historical-caocao-chibi.yaml` and `config/meeting-instances/historical-chibi-roundtable.yaml` configure different agent rosters for the same `historical_roleplay` type | `tests/meeting-type-config.test.js`, `tests/historical-roleplay-example.test.js` |
| Historical figures are independent data configs | `config/historical-figures/*.yaml` defines figure identity, persona, voice style, source policy, known history, forbidden future, and objectives | `tests/historical-roleplay-config.test.js` |
| Participant agents are generated from historical figure configs | `createHistoricalFigureAgentConfig()` turns a figure config into a participant agent with prompt, objective, output contract, and LLM persona payload | `tests/historical-roleplay-config.test.js` |
| Service agents remain reusable runtime agents | New historical service agents live under `config/agents/*.yaml`; generic agents such as context packager, anti-derailment, memory, and quality gate are extended to `historical_roleplay` | `tests/agent-config-and-llm-adapter.test.js` |

## Workflow Coverage

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Intake parses user task, figures, timeline, strictness, source requirement | `stage_historical_intake` writes `/historical_request` | `tests/historical-roleplay-example.test.js` |
| Timeline anchor and character knowledge boundary | `stage_timeline_anchor` writes `/timeline_anchor` and `/timeline_boundary`, including per-figure `forbidden_future` | `tests/historical-roleplay-example.test.js` |
| Historical context loading | `stage_context_load` writes `/historical_context` with political, military, geography, and source refs | `tests/historical-roleplay-example.test.js` |
| Source reliability classification | `stage_source_reliability` writes `/source_state` with official history, modern research, literary romance, folklore, user setting, and counterfactual tiers | `tests/historical-roleplay-example.test.js` |
| Figure state loading | `stage_figure_state_load` writes `/figure_states` and `/relationship_state` | `tests/historical-roleplay-example.test.js` |
| Meeting recommendation and simulation planning | `stage_simulation_plan` writes recommendation and `/roleplay_plan` | `tests/historical-roleplay-example.test.js` |
| Context packages with future-knowledge redaction | `stage_context_package` writes `/context_packages.service_context` and `/context_packages.figure_contexts` | `tests/historical-roleplay-example.test.js` |
| Turn-based historical figure invocation | `stage_roleplay_execution` runs in `turn_mode` with `max_turns: 2`; figure agents append `/roleplay_outputs` | `tests/historical-roleplay-example.test.js` |
| Supervisor gate | `stage_supervisor_evaluation` writes reports for era cognition, historical consistency, character voice, decision reasoning, and derailment | `tests/historical-roleplay-example.test.js` |
| Repair loop | `stage_repair` writes `/repair_requests` with repair status and actions | `tests/historical-roleplay-example.test.js` |
| Result structuring | `stage_result_structuring` writes `/structured_result` with transcript, positions, conflicts, consensus, boundary notes, source notes, and uncertainty notes | `tests/historical-roleplay-example.test.js` |
| Final output | `stage_final_output` writes `/final_output` with response/transcript, boundary notes, source notes, supervision summary, repair summary, and uncertainty notes | `tests/historical-roleplay-example.test.js` |
| Memory/state commit | `stage_memory_commit` writes `/memory_commit_log` and `/supervision_reports/final_gate`; every stage also commits runtime memory through `MemoryCommitPipeline` | `tests/historical-roleplay-example.test.js` |

## Runtime Pipeline Coverage

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Full runtime manifest compilation | `runHistoricalRoleplayFlow()` compiles `historical_roleplay` with instance stage-agent overrides | `tests/historical-roleplay-example.test.js` |
| Agent invocation is independent and replaceable | `createHistoricalAgentAdapter()` supports mock mode and LLM mode via injected client | `tests/historical-roleplay-example.test.js`, `tests/agent-config-and-llm-adapter.test.js` |
| LLM prompt contains historical persona | `buildAgentPrompt()` includes `historical_figure` in `agent_persona`, including timeline anchor, persona, knowledge boundary, objectives, and source policy | `tests/historical-roleplay-config.test.js` |
| Message system records each agent output | Each output creates a routed message with visible recipients | `tests/historical-roleplay-example.test.js` |
| Event system converts messages to events | `MessageToEventConverter` emits `action.proposed` for action intents | `tests/historical-roleplay-example.test.js` |
| Action/state patch pipeline applies changes | `ActionStatePatchPipeline` converts events to action proposals and commits patches through `StateTransactionManager` | `tests/historical-roleplay-example.test.js` |
| State changes affect downstream agents | Roundtable test verifies Cao Cao's `/roleplay_outputs` action becomes a message/state delta in Zhuge Liang and Sun Quan contexts | `tests/historical-roleplay-example.test.js` |
| Memory affects later contexts | Runtime memory records are visible as `Memory Delta` in later agent context views | `tests/historical-roleplay-example.test.js` |
| Trace and replay are available | `TraceReplayAudit` creates replay plan and strict replay returns `replayed` | `tests/historical-roleplay-example.test.js` |
| Live runtime tree logging | `HISTORICAL_EXECUTION_TREE=1 node examples/historical-roleplay-flow.js` streams bilingual tree logs step by step | `tests/historical-roleplay-example.test.js` |

## Config And Example Coverage

| Requirement feature | Implemented feature | Test evidence |
| --- | --- | --- |
| Single-figure historical QA example | `historical-caocao-chibi` invokes `agent_historical_caocao_208` for two turns | `tests/historical-roleplay-example.test.js` |
| Multi-figure historical roundtable example | `historical-chibi-roundtable` invokes Cao Cao, Zhuge Liang, and Sun Quan for two turns | `tests/historical-roleplay-example.test.js` |
| CLI user input | `parseHistoricalRoleplayCliInput()` supports `--instance`, `--question`, `--timeline-anchor`, `--task-type`, `--strictness`, `--source-requirement`, and `--figures` | `tests/historical-roleplay-example.test.js` |
| `.env` support for real LLM mode | `examples/historical-roleplay-flow.js` calls `loadExampleEnv()`; `HISTORICAL_AGENT_MODE=llm` uses DeepSeek when `DEEPSEEK_API_KEY` is present, otherwise OpenAI Responses | Existing client tests in `tests/agent-config-and-llm-adapter.test.js` |
| Independent test data/config | Historical figures, meeting instances, service agents, and tests live in independent files; tests use mock/fake clients and do not require network calls | `npm test` |

## Current Verification

| Command | Result |
| --- | --- |
| `npm test` | 68 tests passed |
| `HISTORICAL_EXECUTION_TREE=1 node examples/historical-roleplay-flow.js --question "曹操如何看待孙刘联盟？"` | Completed 13 stages, 20 state commits, 13 memory records, 2 roleplay outputs |

