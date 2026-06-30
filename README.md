# Multi-Agent Meeting Runtime

Node implementation for the requested runtime modules:

- 06 Meeting Type
- 31 Runtime Kernel
- 32 Runtime Manifest Compiler
- 16 Meeting Controller
- 17 Runtime Main Loop
- 18 Agent Output Protocol
- 19 Message System
- 20 Event System
- 22 Action & State Patch Pipeline
- 37 State Transaction
- 30 Trace Replay Audit
- 21 Message-to-Event Converter
- 23 Agent Influence Engine
- 24 Context Refresh Manager
- 25 Agent Invocation Scheduler
- 26 Event Interrupt Policy
- 27 Runtime Permission Capability
- 28 Stage/Turn Output Manager
- 29 Memory Commit Pipeline
- 33 Agent Invocation Gateway
- 34 Agent Output Normalizer
- 35 Artifact/Object Registry
- 36 Claim/Evidence/Assumption Store
- 38 Context Budget Manager
- 39 Runtime Patch Impact Analysis
- 40 Quality Gate Arbiter
- 41 Issue/Conflict/Decision Registry
- 42 Candidate Lifecycle Manager
- 43 Timeline/Branch Manager
- 44 Knowledge Boundary Manager
- 45 Concurrency Lock Manager
- 46 Resource Governor
- 47 Visibility Permission Runtime
- 48 Debug Replay Console

## Run Tests

```bash
npm test
```

Test data is isolated under `tests/fixtures/`.
Test configuration is isolated under `tests/config/`.

## Run Brainstorm Example

```bash
npm run example:brainstorm
```

The runnable example is `examples/brainstorm-full-flow.js`. It demonstrates a full brainstorm flow: Meeting Type recommendation, manifest compilation, controller startup, context refresh, agent invocation, output normalization, message-to-event conversion, action/patch/state transaction, stage output, memory commit, final quality gate, visibility redaction, and debug replay.

By default the example uses deterministic mock agent outputs. To route agent calls through the LLM adapter:

```bash
OPENAI_API_KEY=... OPENAI_MODEL=... BRAINSTORM_AGENT_MODE=llm npm run example:brainstorm
```

For DeepSeek, copy `.env.example` to `.env`, fill in `DEEPSEEK_API_KEY`, then run:

```bash
npm run example:brainstorm
```

Minimal `.env`:

```bash
BRAINSTORM_AGENT_MODE=llm
LLM_PROVIDER=deepseek
DEEPSEEK_API_KEY=sk-your-deepseek-key
DEEPSEEK_MODEL=deepseek-chat
BRAINSTORM_USER_GOAL=为我的真实问题做一次头脑风暴
BRAINSTORM_RAW_TEXT=把这里改成你要讨论的问题、背景、目标、限制条件和期望输出。
BRAINSTORM_CONSTRAINTS=不要泛泛而谈,优先给可执行方案,说明风险
BRAINSTORM_EXECUTION_TREE=1
```

You can also pass the discussion topic from the command line:

```bash
BRAINSTORM_AGENT_MODE=llm LLM_PROVIDER=deepseek npm run example:brainstorm -- --goal "讨论如何提升知识库搜索体验" --constraints "两周内可上线,不增加人力"
```

There is also a persona brainstorm example with these participant agents:

- `📚 agent_chinese_teacher_10y`: 10年初中教龄的语文老师
- `🌎 agent_american_english_teacher_cn10y`: 来中国10年的美国英语老师
- `🧢 agent_eleven_year_old_boy`: 11岁的男孩
- `🏠 agent_ordinary_father_40`: 40岁普通父亲

Run it with mock agents:

```bash
BRAINSTORM_EXECUTION_TREE=1 npm run example:brainstorm:personas -- --goal "讨论如何让孩子愿意写作文" --constraints "每天15分钟，不要说教"
```

Run it with DeepSeek:

```bash
BRAINSTORM_AGENT_MODE=llm LLM_PROVIDER=deepseek npm run example:brainstorm:personas -- --goal "讨论如何让孩子愿意写作文" --constraints "每天15分钟，不要说教"
```

To print the runtime debug tree:

```bash
BRAINSTORM_DEBUG_TREE=1 npm run example:brainstorm
```

For a per-stage tree while the meeting is running:

```bash
BRAINSTORM_DEBUG_TREE=stage npm run example:brainstorm
```

The debug tree is bilingual and groups runtime records as Meeting -> Stage -> Turn -> Agent -> Record. Agent nodes display the unique emoji from `config/agents/*.yaml`. In the brainstorm example, `stage_first_divergence` runs two turns.

To print the example execution tree with Message, Event, Event Impact, Action, State Transaction, and Memory details:

```bash
BRAINSTORM_EXECUTION_TREE=1 npm run example:brainstorm
```

The execution tree uses just-in-time per-agent context refresh. When one agent's message is routed to a downstream agent in the same turn, the downstream agent shows it under `Context Delta（新增可见消息）`.

## Meeting Type Config

Meeting types are YAML files under `config/meeting-types/`:

- `config/meeting-types/brainstorm.yaml`
- `config/meeting-types/review.yaml`
- `config/meeting-types/decision.yaml`

Meeting type templates define stage flow, state schema, protocol, gates, and output contracts only. They do not bind concrete agents.

Load them through the config loader:

```js
import { loadMeetingTypeTemplate } from "./src/index.js";

const template = loadMeetingTypeTemplate("brainstorm");
```

## Meeting Instance Config

Concrete meetings bind agents through YAML files under `config/meeting-instances/`:

- `config/meeting-instances/brainstorm-default.yaml`
- `config/meeting-instances/brainstorm-personas.yaml`
- `config/meeting-instances/review-default.yaml`
- `config/meeting-instances/decision-default.yaml`

Two meetings can share the same `meeting_type` but use different `stage_agents`.

```js
import { loadMeetingInstanceConfig } from "./src/index.js";

const instance = loadMeetingInstanceConfig("brainstorm-personas");
```

## Agent Config

Agent definitions are YAML files under `config/agents/`:

- `agent_anti_derailment.yaml`
- `agent_context_packager.yaml`
- `agent_convergence_supervisor.yaml`
- `agent_creativity_quality_judge.yaml`
- `agent_decision_facilitator.yaml`
- `agent_divergence_supervisor.yaml`
- `agent_evaluator.yaml`
- `agent_facilitator.yaml`
- `agent_final_output.yaml`
- `agent_idea_structuring.yaml`
- `agent_ideator_a.yaml`
- `agent_ideator_b.yaml`
- `agent_meeting_controller.yaml`
- `agent_meeting_intake.yaml`
- `agent_meeting_planner.yaml`
- `agent_meeting_recommendation.yaml`
- `agent_memory_state_manager.yaml`
- `agent_quality_gate.yaml`
- `agent_reviewer.yaml`
- `agent_user_intervention_handler.yaml`

Load them through the config loader:

```js
import { createLLMAgentAdapter, loadAgentConfigMap } from "./src/index.js";

const agentAdapter = createLLMAgentAdapter({
  agentConfigs: loadAgentConfigMap(),
  llmClient
});
```

## Import Modules Independently

```js
import { RuntimeKernel } from "./src/modules/runtime-kernel/index.js";
import { MeetingTypeService } from "./src/modules/meeting-type/index.js";
import { RuntimeManifestCompiler } from "./src/modules/runtime-manifest-compiler/index.js";
import { MeetingController } from "./src/modules/meeting-controller/index.js";
import { RuntimeMainLoop } from "./src/modules/runtime-main-loop/index.js";
import { AgentOutputProtocol } from "./src/modules/agent-output-protocol/index.js";
import { MessageSystem } from "./src/modules/message-system/index.js";
import { EventService } from "./src/modules/event-system/index.js";
import { ActionStatePatchPipeline } from "./src/modules/action-state-patch-pipeline/index.js";
import { StateTransactionManager } from "./src/modules/state-transaction/index.js";
import { TraceReplayAudit } from "./src/modules/trace/index.js";
import { MessageToEventConverter } from "./src/modules/message-to-event/index.js";
import { ContextRefreshManager } from "./src/modules/context-refresh/index.js";
import { QualityGateArbiter } from "./src/modules/quality-gate-arbiter/index.js";
```

Or use the package barrel:

```js
import {
  MeetingTypeService,
  RuntimeKernel,
  RuntimeManifestCompiler,
  MeetingController,
  RuntimeMainLoop,
  AgentOutputProtocol,
  MessageSystem,
  EventService,
  ActionStatePatchPipeline,
  StateTransactionManager,
  TraceReplayAudit
} from "./src/index.js";
```

## Implementation Docs

- Design document map: `doc/implementation/module-design-map.md`
- Ambiguity log: `doc/implementation/AMBIGUITIES.md`
- Per-module requirement/implementation/test checklists: `doc/implementation/checklists/`
