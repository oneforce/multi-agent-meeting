下面是把你提供的「决策会议 / 剧情推演 / 圆桌会议 / 沙盒推演」中的 Stage / Turn 执行逻辑统一后的通用模块设计文档。

# Stage执行循环 模块设计文档

## 0. 统一前需要先澄清的问题

你提供的资料中存在几类重复、差异和潜在冲突，需要先统一：

### 0.1 Stage Loop 与 Turn Loop 的关系不统一

在决策会议、圆桌会议、剧情推演中，核心执行单元是 `Stage`；在沙盒推演中，核心执行单元是 `Turn`。

统一后：

```text
Stage 是会议流程的主执行单元。
Turn 是某些 Stage 内部的子循环单元。
```

也就是说：

```text
Meeting
  └── Stage
        ├── Normal Stage
        └── Turn Mode Stage
              └── Turn 1 / Turn 2 / Turn N
```

Stage执行循环模块需要同时支持：

1. 单次 Stage 执行。
2. Stage 内多轮 Turn 执行。
3. Turn 结果聚合为 Stage Output。

---

### 0.2 Controller 与 Stage执行循环模块职责有重叠

你提供的伪代码中，`controller.invoke`、`controller.check_stage_completion`、`controller.resolve_next_stage` 等逻辑和 Stage 执行逻辑混在一起。

统一后：

```text
Meeting Controller 负责会议级调度。
Stage执行循环模块负责执行一个 Stage。
```

边界如下：

| 对象                     | 负责                             |
| ---------------------- | ------------------------------ |
| Meeting Controller     | 决定何时进入哪个 Stage、是否终止会议、是否进入最终输出 |
| Stage执行循环模块            | 执行当前 Stage，返回 StageResult      |
| State Management Agent | 校验并应用 State Diff               |
| Output Generator       | 渲染用户可见结果                       |
| Supervisor / Judge 类模块 | 提供监督检查，不直接控制 Stage 生命周期        |

---

### 0.3 降级、失败、重试策略不统一

有些资料中提到 `retry`，有些资料中强调「降级不是失败」，还有些资料中说 `blocked` 进入修复或终止。

统一后：

```text
默认策略：不自动重试，优先 partial / degraded / blocked 标记。
retry 是可选高级策略，由 Meeting Type Template 显式开启。
```

MVP 中建议不实现自动重试，只实现：

1. completed
2. partial
3. degraded
4. blocked
5. failed

---

### 0.4 State 写入与 Memory 写入需要分层

你提供的资料中有些 Stage 直接写 State，有些先生成 `state_diff`，有些提到最终阶段后才写 Memory。

统一后：

```text
Stage执行循环模块不直接写长期 Memory。
它生成 State Diff 和 Memory Commit Candidate。
```

真正执行写入的是：

| 内容               | 负责模块                     |
| ---------------- | ------------------------ |
| Stage State      | State Management Agent   |
| Meeting State 引用 | State Management Agent   |
| Runtime Trace    | Execution Trace / Logger |
| Long-term Memory | Memory System            |
| 用户报告             | Output Generator         |

---

## 1. 模块一句话定义

```text
Stage执行循环 模块是一个用于在 Multi-Agent Meeting System 中标准化执行单个 Stage 或 Stage 内 Turn 循环的通用 Runtime 服务模块，它负责上下文构建、Agent 调度、消息收集、监督检查、结果合成、完成判断、降级处理、State Diff 生成和下一步决策建议。
```

---

## 2. 模块在系统中的位置

Stage执行循环模块属于：

| 层级                 | 是否属于 | 说明                                               |
| ------------------ | ---: | ------------------------------------------------ |
| Meeting 管理层        | 部分属于 | 它不管理整个 Meeting，但执行 Meeting Controller 指派的 Stage  |
| Runtime 控制层        |    是 | 它是 Stage Runtime 的核心执行器                          |
| Agent 服务层          | 部分属于 | 它调用 Participant Agent 和 Service Agent，但不定义 Agent |
| 监督 / 评估层           |   协作 | 它调用 Supervisor / Evaluator，不替代它们                 |
| Memory / Context 层 |   协作 | 它读取上下文，生成 Memory 候选，不直接长期写入                      |
| Output / Report 层  |   协作 | 它生成结构化 Stage Output，不负责最终报告美化                    |
| 配置 / 策略层           |    是 | 它根据 Stage Template 和 Policy 执行不同策略               |

---

### 2.1 和核心对象的关系

| 对象                     | 关系                                                            |
| ---------------------- | ------------------------------------------------------------- |
| Meeting Controller     | Controller 调用 Stage执行循环模块执行当前 Stage，并根据返回结果决定下一阶段             |
| Meeting Type Template  | 提供 Stage 列表、Stage 类型、完成规则、降级规则、可见性规则、Agent 选择规则               |
| Meeting Instance       | 提供当前会议状态、用户目标、已选 Agent、运行时参数                                  |
| Stage                  | Stage执行循环模块的主执行对象                                             |
| Turn                   | Turn Mode Stage 内部的子执行对象                                      |
| Participant Agent      | 被模块按发言计划或行动计划调用                                               |
| Service Agent          | 被模块按 Stage 需求调用，用于评估、监督、解析、合成                                 |
| Message System         | 接收、记录、路由 Agent Message                                        |
| Event Queue            | 接收 StageStarted、AgentInvoked、StageCompleted、StageDegraded 等事件 |
| Memory System          | 提供历史上下文，接收 Memory Commit Candidate                            |
| State Management Agent | 校验并应用 Stage Output 产生的 State Diff                             |
| Output Generator       | 接收 Stage Output，用于生成阶段摘要或最终用户报告                               |

---

## 3. 为什么需要这个模块

## 3.1 产品角度

如果没有 Stage执行循环模块，会出现以下问题：

| 问题         | 具体表现                               |
| ---------- | ---------------------------------- |
| 会议流程不可控    | 每个 Agent 自由发散，会议无法按 Stage 推进       |
| Agent 输出发散 | 不同 Agent 的输出格式、粒度、依据不一致            |
| 信息无法复用     | 每个会议类型都重复实现上下文构建、发言调度、监督检查         |
| 决策不可追踪     | 无法知道某个结论来自哪个 Stage、哪些消息、哪些检查       |
| 上下文污染      | 后续 Agent 可能提前看到不该看到的信息、评分或隐藏行动     |
| 结果无法解释     | 用户只能看到结论，看不到 Stage 内的依据、风险、分歧和降级原因 |
| 多会议类型难以复用  | 决策、推演、头脑风暴、评审都要重复写执行逻辑             |
| 降级不可控      | 输入不足、Agent 无响应、状态冲突时无法稳定产出         |

---

## 3.2 工程角度

Stage执行循环模块应该独立成为模块，原因是：

| 工程原因              | 说明                                            |
| ----------------- | --------------------------------------------- |
| 降低 Controller 复杂度 | Controller 不需要处理每个 Stage 的内部细节                |
| 避免逻辑散落            | 上下文构建、Agent 调用、监督、降级、State Diff 不应散落在 Agent 内 |
| 支持配置化             | 不同 Meeting Type 可以通过 Template 配置执行策略          |
| 支持多会议类型复用         | 同一套 Loop 可适配决策、评审、推演、沙盒等会议                    |
| 支持状态隔离            | 临时上下文、Stage State、Meeting State、Memory 分层处理   |
| 支持日志和回放           | 每个 Stage 的输入、输出、事件、消息、状态变化都可追踪                |
| 支持扩展              | 后续可增加 Retry、并行 Agent 调用、秘密行动、自动纠偏等能力          |
| 支持测试              | 可以单独测试一个 Stage 的执行是否符合完成规则                    |

---

## 4. 模块核心职责

| 职责               | 说明                                                            | 输入                                              | 输出                        | 触发时机                    |
| ---------------- | ------------------------------------------------------------- | ----------------------------------------------- | ------------------------- | ----------------------- |
| Stage 执行初始化      | 创建 Stage Runtime Session，加载配置、状态、规则                           | stage_id、meeting_state、stage_template           | stage_execution_context   | Controller 请求执行 Stage 时 |
| 上下文构建            | 从 State、Memory、Stage 输入中构建当前 Stage 可用上下文                      | meeting_state、stage_input_rule、memory_refs      | stage_context             | Stage 开始前               |
| 上下文压缩            | 根据 token budget 和可见性规则压缩上下文                                   | stage_context、compression_policy                | compressed_context        | Agent 调用前               |
| Agent 匹配         | 根据 Stage Template 匹配 Participant Agent 和 Service Agent        | stage、agent_registry、meeting_type               | matched_agents            | Stage 计划生成前             |
| Skill 选择         | 根据 Stage 类型、任务、上下文选择需要的 Skill                                 | stage、context、skill_registry                    | skill_bundle              | Agent 调用前               |
| 前置检查             | 检查必需输入、状态、规则是否满足                                              | stage、context、meeting_state                     | pre_check_report          | Agent 调用前               |
| 发言 / 行动计划生成      | 生成 Agent 调用顺序、可见上下文、指令                                        | stage、context、speaking_policy                   | execution_plan            | 前置检查通过后                 |
| Agent 调用         | 调用 Participant Agent 或 Service Agent 生成消息 / 行动                | agent、visible_context、instruction、skills        | raw_message / raw_action  | 每个 plan step            |
| 消息记录与监控          | 记录 Agent 输出，并进行格式、质量、风险检查                                     | raw_message、stage、context                       | monitor_report            | 每次 Agent 输出后            |
| 领域任务处理           | 执行评估、风险分析、冲突检测、共识构建、后果评估等                                     | messages、context、stage flags                    | domain_reports            | Agent 输出收集后             |
| 结果合成             | 合成结构化 Stage Output 或 Turn Output                              | messages、reports、quality_check                  | stage_output              | Stage 末尾                |
| 完成判断             | 判断 Stage 是否 completed / partial / degraded / blocked / failed | stage_output、completion_rule、supervisor_reports | completion_result         | 结果合成后                   |
| 降级处理             | 在输入不足、输出不合规、监督失败时生成降级输出                                       | completion_result、stage_output、policy           | degraded_output           | completion 不满足时         |
| State Diff 生成    | 根据 Stage Output 生成状态变更草案                                      | stage_output、old_state、state_rule               | state_diff                | Stage Output 生成后        |
| State 更新申请       | 请求 State Management Agent 校验并应用 State Diff                    | state_diff、meeting_state                        | state_update_result       | State Diff 生成后          |
| Memory 候选生成      | 抽取可进入长期记忆的关键内容                                                | stage_output、memory_rule                        | memory_commit_candidate   | Stage 完成或 Final 阶段后     |
| 事件发布             | 向 Event Queue 发布 StageStarted、StageCompleted 等事件              | execution_result                                | events                    | Stage 生命周期各节点           |
| 返回 Controller 结果 | 将执行结果、状态、下一步建议返回 Controller                                   | stage_result                                    | controller_decision_input | Stage 执行结束              |

---

## 5. 模块不负责什么

该模块不负责：

1. 不负责决定整个 Meeting 的生命周期。

   * 这是 Meeting Controller 的职责。

2. 不负责设计具体与会人员 Agent。

   * Participant Agent 的人格、角色、专业能力由 Agent 模块定义。

3. 不负责 Service Agent 的内部推理。

   * 它只调用 Service Agent，不实现每个 Service Agent 的逻辑。

4. 不负责长期 Memory 的最终写入。

   * 它只生成 Memory Commit Candidate，最终由 Memory System 判断和写入。

5. 不负责直接修改全局 State。

   * 它只生成 State Diff，真正写入由 State Management Agent 执行。

6. 不负责最终用户报告的排版和表达。

   * 它输出结构化 Stage Output，最终渲染由 Output Generator 完成。

7. 不负责替代 Supervisor / Judge。

   * 它调用监督模块，消费监督结果，但不把所有监督逻辑内置。

8. 不负责 Meeting Type 推荐。

   * 会议类型选择由 Meeting Recommendation 模块负责。

---

## 6. 核心概念抽象

| 概念                      | 定义                     | 作用                                         |       是否入 State |    是否入 Memory | 是否用户可见 |
| ----------------------- | ---------------------- | ------------------------------------------ | --------------: | ------------: | -----: |
| Stage Execution Session | 一次 Stage 执行的运行时会话      | 追踪 Stage 执行全过程                             | 是，Runtime State |             否 |      否 |
| Stage Context           | 当前 Stage 可用的上下文包       | 给 Agent、Service、Supervisor 使用              |        临时 State |             否 |      否 |
| Agent Visible Context   | 某个 Agent 可见的上下文切片      | 防止上下文污染和信息越权                               |        临时 State |             否 |      否 |
| Execution Plan          | Stage 内 Agent 调用计划     | 决定谁在何时以什么指令执行                              |   是，Stage State |             否 | 可选摘要可见 |
| Speaking Step           | 发言计划中的单个执行步骤           | 调用一个 Agent 产生消息                            |         是，Trace |             否 |      否 |
| Action Step             | 沙盒推演中的行动步骤             | 调用角色产生行动                                   |         是，Trace |             否 |      否 |
| Raw Message             | Agent 原始输出             | 供监控、解析、合成使用                                |            临时记录 |           默认否 |    通常否 |
| Parsed Message          | 结构化后的消息                | 进入后续分析和输出合成                                |               是 |        重要内容可入 |   部分可见 |
| Monitor Report          | 对单条消息的质量 / 风险检查        | 判断是否修正、降级、阻断                               |         是，Trace | 重大 warning 可入 |   部分可见 |
| Domain Report           | 领域分析结果，如风险、假设、冲突、共识    | 支撑 Stage Output                            |               是 |        重要结果可入 |      是 |
| Stage Output            | 当前 Stage 的结构化产物        | 提供给 Controller、State、Output                |               是 |        重要字段可入 |      是 |
| Completion Result       | Stage 完成判断结果           | 决定 continue / partial / degraded / blocked |               是 |             否 |   部分可见 |
| Degradation Record      | 降级原因和影响范围              | 保证结果可解释                                    |               是 |        重要降级可入 |      是 |
| State Diff              | Stage Output 产生的状态变更草案 | 交给 State Manager 校验和应用                     |               是 |         视结果而定 |      否 |
| Memory Commit Candidate | 可进入长期 Memory 的候选内容     | 交给 Memory System 处理                        |               是 |             是 |      否 |
| Stage Event             | Stage 执行过程中的事件         | 支持调试、回放、异步处理                               |         是，Trace |             否 |      否 |
| Turn Output             | Turn Mode 中单轮执行结果      | 聚合为 Stage Output                           |               是 |    关键 Turn 可入 |   部分可见 |
| Convergence Report      | Turn 是否继续的判断结果         | 控制多轮推演是否继续                                 |               是 |          最终可入 |   部分可见 |

---

## 7. 数据结构设计

## 7.1 Module Config

```yaml
stage_execution_loop_config:
  module_name: "stage_execution_loop" # required, system-generated
  enabled: true # required, template-defined

  execution_mode: "normal" # required, enum: normal | turn_mode | hybrid

  policies:
    context_policy: "default_stage_context" # required
    compression_policy: "token_budget_v1" # optional
    agent_selection_policy: "stage_template_match" # required
    skill_selection_policy: "stage_required_skill_match" # required
    speaking_policy: "stage_speaking_strategy" # required
    supervision_policy: "standard_pre_and_post_check" # required
    completion_policy: "template_completion_rule" # required
    degradation_policy: "safe_degrade_v1" # required
    state_write_policy: "state_diff_only" # required
    memory_write_policy: "memory_candidate_only" # required
    retry_policy: "disabled" # optional, enum: disabled | limited_retry | repair_then_retry

  runtime_limits:
    max_agent_calls_per_stage: 20 # optional
    max_turns_per_stage: 5 # optional
    max_revision_per_message: 1 # optional
    timeout_seconds_per_agent: 60 # optional
    timeout_seconds_per_stage: 600 # optional
    token_budget_per_agent: 8000 # optional

  visibility:
    default_visibility_scope: "stage_scope" # required
    allow_hidden_context: true # optional
    allow_secret_actions: false # optional

  output:
    stage_output_schema: "default_stage_output" # required
    include_raw_messages: false # required
    include_quality_report: true # optional
    include_degradation_report: true # required

  trace:
    record_agent_calls: true # required
    record_raw_outputs: true # optional
    record_context_slices: false # optional
    record_state_diff: true # required
```

字段来源说明：

| 字段             | 来源                                     |
| -------------- | -------------------------------------- |
| module_name    | 系统生成                                   |
| enabled        | Meeting Type Template                  |
| execution_mode | Stage Template                         |
| policies       | Meeting Type Template / Stage Template |
| runtime_limits | System Default / Template Override     |
| visibility     | Stage Template                         |
| output         | Stage Template / Output Rule           |
| trace          | System Runtime Config                  |

---

## 7.2 Module State

```yaml
stage_execution_loop_state:
  execution_id: "stage_exec_001" # required, system-generated
  meeting_id: "meeting_001" # required, system-generated
  stage_id: "stage_003" # required, system-generated
  stage_status: "running" # required, enum: pending | running | completed | partial | degraded | blocked | failed

  current_step_index: 2 # optional
  current_turn_index: 1 # optional

  context_status:
    context_built: true
    context_compressed: true
    missing_required_context:
      - "evaluation_criteria"

  agent_execution_status:
    planned_agent_calls: 6
    completed_agent_calls: 4
    failed_agent_calls: 0
    skipped_agent_calls: 1

  supervision_status:
    pre_check_status: "passed"
    blocking_issue_count: 0
    warning_count: 2

  output_status:
    raw_messages_collected: true
    stage_output_generated: false
    completion_checked: false

  state_update_status:
    state_diff_generated: false
    state_diff_committed: false
    state_update_error: null

  degradation:
    degraded: false
    mode: null
    reason: null
    affected_fields: []
    reliability_impact: null

  trace_refs:
    event_ids: []
    message_ids: []
    state_diff_ids: []
```

---

## 7.3 Module Input

```yaml
stage_execution_input:
  meeting_id: "meeting_001" # required, system-generated
  meeting_type: "decision_meeting" # required, template-defined
  meeting_instance_ref: "meeting_instance_001" # required

  stage:
    stage_id: "stage_003" # required
    stage_type: "risk_analysis" # required
    execution_mode: "normal" # required
    required_inputs:
      - "options"
      - "criteria"
    required_outputs:
      - "risk_report"

  meeting_state_ref: "state_version_015" # required
  stage_state_ref: "stage_state_003" # optional
  memory_refs:
    - "memory_summary_001" # optional

  runtime_overrides:
    max_agent_calls_per_stage: 10 # optional
    allow_partial: true # optional

  triggering_event:
    event_id: "evt_stage_start_003" # optional
    event_type: "StageStartRequested" # optional
```

---

## 7.4 Module Output

```yaml
stage_execution_output:
  execution_id: "stage_exec_001" # required
  meeting_id: "meeting_001" # required
  stage_id: "stage_003" # required

  status: "completed" # required, enum: completed | partial | degraded | blocked | failed

  stage_output:
    output_id: "stage_output_003" # required
    schema_version: "1.0" # required
    summary: "本阶段完成了方案风险分析。" # required
    structured_result: {} # required
    evidence_refs: [] # optional
    warnings: [] # optional
    degraded: false # required

  reports:
    pre_check_report: {} # optional
    monitor_reports: [] # optional
    supervisor_reports: [] # optional
    quality_report: {} # optional
    convergence_report: {} # optional

  state_diff:
    diff_id: "state_diff_003" # optional
    diff_status: "pending_validation" # optional
    patch: {} # optional

  memory_commit_candidate:
    candidate_id: "mem_candidate_003" # optional
    items: [] # optional

  next_step_recommendation:
    action: "continue" # required, enum: continue | skip | insert_stage | retry | terminate | finalize | pause
    next_stage_id: "stage_004" # optional
    reason: "当前 Stage 已满足完成条件。" # required

  trace_refs:
    event_ids: []
    message_ids: []
    log_ids: []
```

---

## 7.5 Module Event

```yaml
stage_execution_event:
  event_id: "evt_001" # required
  event_type: "StageStarted" # required
  meeting_id: "meeting_001" # required
  stage_id: "stage_003" # required
  execution_id: "stage_exec_001" # required
  timestamp: "2026-06-29T12:00:00+08:00" # required
  payload: {} # optional
  visibility: "system_only" # required, enum: system_only | user_visible_summary
```

常见事件类型：

```yaml
event_types:
  - StageStartRequested
  - StageStarted
  - ContextBuilt
  - PreCheckCompleted
  - ExecutionPlanCreated
  - AgentInvocationStarted
  - AgentInvocationCompleted
  - AgentInvocationFailed
  - MessageRecorded
  - SupervisorCheckCompleted
  - StageOutputComposed
  - CompletionChecked
  - StageDegraded
  - StageBlocked
  - StateDiffGenerated
  - StateDiffCommitted
  - MemoryCandidateGenerated
  - StageCompleted
  - StageFailed
```

---

## 7.6 Module Message

```yaml
stage_execution_message:
  message_id: "msg_001" # required
  meeting_id: "meeting_001" # required
  stage_id: "stage_003" # required
  sender_ref: "agent_ref_001" # required
  sender_type: "participant_agent" # required, enum: participant_agent | service_agent | system
  message_type: "opinion" # required
  base_message_type: "agent_output" # required

  content:
    text: "我认为方案 A 的最大风险是..." # required
    structured_payload: {} # optional

  visibility:
    scope: "stage_scope" # required
    visible_to:
      - "controller"
      - "service_agents"
    hidden_from:
      - "other_participant_agents"

  metadata:
    turn_index: null # optional
    step_index: 2 # optional
    confidence: 0.78 # optional
    requires_follow_up: false # optional
    monitor_status: "passed" # optional

  trace:
    raw_output_ref: "raw_001" # optional
    context_slice_ref: "ctx_slice_001" # optional
```

---

## 7.7 Module Result

```yaml
stage_execution_result:
  execution_id: "stage_exec_001"
  status: "completed"

  completion_result:
    completed: true
    status: "completed"
    missing_outputs: []
    blocking_issues: []
    quality_score: 0.82
    confidence: 0.76

  controller_action:
    recommended_action: "continue"
    next_stage_id: "stage_004"
    can_continue: true
    should_pause_for_user: false
    should_finalize: false
    should_terminate: false

  artifacts:
    stage_output_ref: "stage_output_003"
    state_diff_ref: "state_diff_003"
    memory_candidate_ref: "mem_candidate_003"
```

---

## 7.8 Module Error / Degraded State

```yaml
stage_execution_degraded_state:
  degraded: true
  mode: "partial" # enum: partial | uncertain | conditional | pilot_first | delayed_decision | blocked
  reason: "缺少完整的评价标准，无法生成确定性评分。"
  affected_fields:
    - "evaluation_score"
    - "ranking"
  reliability_impact: "结果只能作为初步判断，不能作为最终决策依据。"

  fallback_output:
    summary: "基于已有信息生成条件性分析。"
    usable_fields:
      - "risk_notes"
      - "assumption_list"
    unavailable_fields:
      - "final_score"

  required_recovery_inputs:
    - "evaluation_criteria"
    - "criteria_weight"

  log_level: "warning"
```

---

## 8. 输入与输出设计

## 8.1 输入

### 用户输入

用户输入不直接进入 Stage执行循环模块，而是经过 Meeting Controller 和 Template 解析后进入。

典型包括：

1. 用户目标。
2. 背景材料。
3. 约束条件。
4. 参与 Agent 配置。
5. 会议类型选择。
6. 运行时用户干预。

---

### Meeting Template 输入

来自 Meeting Type Template：

1. Stage 列表。
2. Stage 类型。
3. Stage 输入规则。
4. Stage 输出规则。
5. Agent 匹配规则。
6. Speaking Strategy。
7. Visibility Rule。
8. Completion Rule。
9. Degradation Rule。
10. Memory Write Rule。

---

### Meeting Instance 输入

来自当前会议实例：

1. meeting_id。
2. meeting_type。
3. 当前 Stage。
4. 当前 Meeting Goal。
5. 当前 Agent 列表。
6. 当前运行配置。
7. 当前状态版本。
8. 用户运行时干预记录。

---

### Stage 输入

来自 Stage Template 和 Stage State：

1. stage_id。
2. stage_type。
3. stage_goal。
4. required_inputs。
5. required_outputs。
6. stage_mode：normal / turn_mode。
7. completion_rule。
8. stage_context_rule。
9. stage_output_schema。

---

### Agent Message 输入

来自 Message System：

1. Participant Agent 发言。
2. Service Agent 分析结果。
3. 修订消息。
4. 行动消息。
5. 反应消息。
6. Supervisor warning。
7. 用户插入消息。

---

### Memory 输入

来自 Memory System：

1. 历史阶段摘要。
2. 已确认事实。
3. 历史决策。
4. 角色 / 世界 / 方案状态引用。
5. 关键未解决问题。
6. 重要风险和约束。
7. 可复用模式。

---

### State 输入

来自 State Management Agent：

1. Meeting State。
2. Stage State。
3. Agent State。
4. Topic State。
5. Decision State。
6. Conflict State。
7. Simulation State。
8. Plot State。
9. Timeline State。
10. Runtime Trace State。

---

### Event 输入

来自 Event Queue：

1. StageStartRequested。
2. UserInterventionReceived。
3. AgentTimeout。
4. StateUpdateFailed。
5. SupervisorBlockingIssue。
6. TurnContinueRequested。
7. FinalizeRequested。

---

## 8.2 输出

### 给 Controller 的输出

1. StageExecutionResult。
2. Stage status。
3. Completion Result。
4. Next Step Recommendation。
5. 是否可继续。
6. 是否需要暂停。
7. 是否需要终止。
8. 是否需要进入 Final Stage。

---

### 给 Stage 的输出

1. Stage Output。
2. Completion Result。
3. Degradation Record。
4. Stage Trace。
5. Stage State Diff。

---

### 给 Agent 的输出

通常不是最终输出，而是下一次调用时的上下文切片：

1. Agent Visible Context。
2. Speaking Instruction。
3. Revision Instruction。
4. Turn Brief。
5. Action Instruction。
6. Hidden / Visible Boundary。

---

### 给 Memory 的输出

1. Memory Commit Candidate。
2. 重要 Stage Summary。
3. 关键结论。
4. 关键风险。
5. 关键未验证假设。
6. 被拒绝候选及原因。
7. unresolved_conflicts。
8. pending_events。

---

### 给 Output Generator 的输出

1. Stage Output。
2. Quality Report。
3. Degradation Record。
4. Evidence References。
5. Conflict Report。
6. Consensus Draft。
7. Action Items。
8. Final Result Candidate。

---

### 给用户可见的输出

1. 阶段摘要。
2. 当前阶段结论。
3. 降级原因。
4. 关键风险。
5. 关键分歧。
6. 条件性结论。
7. 最终输出中的 Stage 来源。

---

### 仅系统内部使用的输出

1. raw_messages。
2. context_slice。
3. service_agent_internal_outputs。
4. execution_trace。
5. supervisor_internal_notes。
6. invalid_action_detail。
7. hidden_action_trace。
8. state_diff_validation_detail。

---

## 9. 运行流程设计

## Step 1：接收 Stage 执行请求

### 触发条件

Meeting Controller 发出：

```text
StageStartRequested
```

### 处理逻辑

模块读取：

1. 当前 Stage。
2. 当前 Meeting State。
3. Stage Template。
4. Runtime Config。
5. 上一个 Stage Output。

### 产物

```text
Stage Execution Session
```

### 异常处理

| 情况                | 处理                           |
| ----------------- | ---------------------------- |
| Stage 不存在         | failed                       |
| Stage Template 缺失 | blocked                      |
| State 版本不可用       | blocked                      |
| 配置缺失              | 使用 system default，记录 warning |

---

## Step 2：构建 Stage Context

### 触发条件

Stage Execution Session 创建成功。

### 处理逻辑

Context Builder 聚合：

1. 用户目标。
2. Stage required inputs。
3. Meeting State。
4. Stage State。
5. Memory 摘要。
6. 上一阶段输出。
7. 可见性规则。
8. 当前 Event。

### 产物

```text
Stage Context
```

### 降级处理

| 情况                | 处理                |
| ----------------- | ----------------- |
| 可选 Memory 缺失      | 继续，标记 memory_gap  |
| required input 缺失 | partial 或 blocked |
| 上下文过长             | 执行 compress       |
| 可见性冲突             | 使用更严格规则           |

---

## Step 3：执行前置检查

### 触发条件

Context 构建完成。

### 处理逻辑

Supervisor / Guard 检查：

1. required_inputs 是否满足。
2. 是否存在不可继续的状态冲突。
3. 是否违反 Stage 前置条件。
4. 是否需要用户补充信息。
5. 是否存在安全或合规阻断。

### 产物

```text
PreCheckReport
```

### 降级处理

| 结果              | 处理                              |
| --------------- | ------------------------------- |
| passed          | 继续执行                            |
| warning         | 继续执行，写入 warning                 |
| partial_allowed | 降级为 partial 执行                  |
| blocked         | 生成 blocked output，返回 Controller |
| failed          | 终止该 Stage 执行                    |

---

## Step 4：生成 Execution Plan

### 触发条件

PreCheck 不阻断。

### 处理逻辑

根据 Stage Template 生成：

1. Participant Agent 调用计划。
2. Service Agent 调用计划。
3. Speaking Strategy。
4. Turn Policy。
5. Visibility Scope。
6. Skill Bundle。
7. Revision Policy。

### 产物

```text
Execution Plan
```

### 降级处理

| 情况           | 处理                       |
| ------------ | ------------------------ |
| 没有匹配 Agent   | 使用 fallback service path |
| 个别 Agent 不可用 | skip 并记录                 |
| Skill 缺失     | 降级为 basic reasoning      |
| 策略冲突         | 使用 Stage Template 优先     |

---

## Step 5：执行 Agent 调用

### 触发条件

Execution Plan 创建完成。

### 处理逻辑

对每个 step：

1. 构建 Agent Visible Context。
2. 注入 Speaking Instruction。
3. 注入 Skill。
4. 调用 Agent。
5. 接收 Message。
6. 记录 Message。
7. 执行 Message Monitor。

### 产物

```text
Raw Messages
Monitor Reports
Parsed Messages
```

### 降级处理

| 情况        | 处理                                 |
| --------- | ---------------------------------- |
| Agent 无响应 | skip / fallback / degraded         |
| 输出格式不合规   | 尝试结构化修复                            |
| 输出质量低     | 标记 low_quality                     |
| 输出越权      | 标记 boundary_violation，必要时 rejected |
| 输出包含阻断错误  | request_revision 或 blocked         |

---

## Step 6：执行领域处理

### 触发条件

Agent 输出收集完成。

### 处理逻辑

根据 Stage 类型选择执行：

| Stage 类型 | 领域处理                                                               |
| -------- | ------------------------------------------------------------------ |
| 决策       | option_evaluation、risk_analysis、assumption_check、tradeoff_analysis |
| 圆桌       | topic_route、opinion_extract、conflict_detect、consensus_build        |
| 剧情推演     | causal_chain_check、timeline_check、plot_candidate_filter            |
| 沙盒推演     | action_parse、action_validate、reaction_resolve、consequence_evaluate |
| 头脑风暴     | idea_cluster、novelty_check、feasibility_filter                      |
| 红队       | attack_surface_detect、weakness_extract、defense_gap_check           |

### 产物

```text
Domain Reports
```

### 降级处理

| 情况       | 处理                               |
| -------- | -------------------------------- |
| 风险分析无法完成 | 输出 risk_gap                      |
| 冲突无法解决   | 输出 unresolved_conflict           |
| 假设无法验证   | 输出 unverified_assumption         |
| 行动无效     | 写入 rejected_or_invalid_actions   |
| 无法形成共识   | 输出 disagreement-preserved result |

---

## Step 7：执行后置监督检查

### 触发条件

领域处理完成。

### 处理逻辑

Supervisor 检查：

1. 输出是否符合 Stage 目标。
2. 是否满足 required_outputs。
3. 是否存在阻断 warning。
4. 是否存在证据不足。
5. 是否存在状态冲突。
6. 是否存在上下文污染。
7. 是否满足最终阶段前置要求。

### 产物

```text
Quality Report
Supervisor Reports
```

### 降级处理

| 结果       | 处理                 |
| -------- | ------------------ |
| passed   | 继续                 |
| warning  | 继续并写入 warning      |
| degraded | 生成 degraded output |
| blocked  | 返回 blocked         |
| failed   | 返回 failed          |

---

## Step 8：合成 Stage Output

### 触发条件

后置监督完成。

### 处理逻辑

Output Synthesizer 汇总：

1. messages。
2. domain reports。
3. monitor reports。
4. supervisor reports。
5. quality report。
6. degradation record。
7. evidence refs。
8. unresolved items。

### 产物

```text
Stage Output
```

### 降级处理

| 情况            | 处理                    |
| ------------- | --------------------- |
| 必填字段缺失        | partial output        |
| 输出 schema 不合规 | 修复或 blocked           |
| 置信度不足         | degraded              |
| 结论过强          | 改为 conditional output |

---

## Step 9：判断 Stage 完成状态

### 触发条件

Stage Output 生成。

### 处理逻辑

Completion Checker 判断：

```yaml
completion_check:
  required_outputs_exist: true
  required_state_updated: true
  quality_warnings_below_threshold: true
  no_blocking_veto_unresolved: true
  no_required_context_missing: true
```

返回：

```text
completed | partial | degraded | blocked | failed
```

### 产物

```text
Completion Result
```

---

## Step 10：生成 State Diff

### 触发条件

Stage Output 可用。

### 处理逻辑

生成 State Diff，但不直接写 State：

```yaml
state_diff:
  stage_state_updates: {}
  meeting_state_updates: {}
  domain_state_updates: {}
  runtime_trace_updates: {}
```

### 产物

```text
State Diff
```

### 降级处理

| 情况              | 处理                       |
| --------------- | ------------------------ |
| State Diff 无法验证 | rollback_or_hold         |
| 状态冲突            | 交给 State Manager resolve |
| 仅候选更新           | 写入 candidate state       |
| blocked output  | 只写入 trace，不提交业务状态        |

---

## Step 11：生成 Memory Commit Candidate

### 触发条件

Stage Output 完成或部分完成。

### 处理逻辑

根据 Memory Rule 抽取：

1. 关键结论。
2. 关键风险。
3. 已确认状态变化。
4. 被拒方案及原因。
5. unresolved_conflict。
6. pending_events。
7. 高价值少数意见。
8. 可复用上下文摘要。

### 产物

```text
Memory Commit Candidate
```

### 处理原则

不写入：

1. 原始冗长发言。
2. 临时评分草稿。
3. 已修正错误判断。
4. 内部调度日志。
5. Service Agent 内部推理过程。

---

## Step 12：返回 Controller

### 触发条件

State Diff 和 Memory Candidate 生成完成。

### 处理逻辑

返回：

1. StageExecutionResult。
2. Completion Result。
3. Stage Output。
4. State Diff。
5. Memory Candidate。
6. Next Step Recommendation。

### 产物

```text
StageExecutionResult
```

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                            | 需要增强的能力               | 典型输入           | 典型输出                           |
| ------ | --------------------------------- | --------------------- | -------------- | ------------------------------ |
| 创意推进   | 执行创意理解、发散、聚类、收敛、方案化 Stage         | 发散控制、创意聚类、新颖性判断、可行性过滤 | 初始创意、目标用户、约束   | 创意簇、候选方向、优先方案、风险               |
| 方案评审   | 执行方案解析、标准构建、多维评审、风险检查 Stage       | 评价矩阵、证据检查、反例分析、改进项提取  | 方案、评审标准、业务约束   | 评分、问题清单、优化建议、是否通过              |
| 红队挑战会议 | 执行攻击面识别、弱点挑战、防御建议 Stage           | 对抗式推理、漏洞分类、严重性评级      | 被挑战方案、系统目标、约束  | 攻击路径、薄弱点、防御建议                  |
| 剧情推演   | 执行剧情状态读取、候选发展、因果检查、状态更新 Stage     | 时间线检查、因果链检查、角色认知边界监督  | 当前剧情、角色状态、世界规则 | 候选剧情、因果链、状态更新建议                |
| 决策会议   | 执行问题定义、方案整理、标准构建、风险、取舍、最终决策 Stage | 评价标准、权重、否决规则、假设检查     | 决策问题、候选方案、偏好   | 决策结论、理由、风险、行动项                 |
| 历史人物扮演 | 执行历史背景解析、时代边界、人物认知检查 Stage        | 史实一致性、时代知识边界、语言风格监督   | 历史时期、人物、场景     | 合规回应、史实警告、角色状态更新               |
| 沙盒推演   | 执行 Turn Mode：行动收集、冲突解析、后果评估、状态提交  | 同时行动、秘密行动、资源冲突、状态回滚   | 初始局势、参与方、规则    | Turn Output、后果、State Diff、收敛判断 |
| 头脑风暴   | 执行发散、补充、组合、筛选、收敛 Stage            | 多样性控制、重复检测、创意评分       | 主题、目标、约束       | 点子池、聚类、优先创意                    |
| 小说人物模拟 | 执行人物状态读取、认知边界检查、行为推演 Stage        | 人物状态管理、认知边界、叙事一致性     | 章节状态、人物状态、当前场景 | 人物行为、对话、后续剧情建议                 |
| 宣发方案评价 | 执行传播目标解析、用户匹配、品牌一致性、风险评估 Stage    | 品牌检查、用户画像匹配、传播效果预估    | 宣发方案、品牌定位、目标人群 | 评价报告、风险、优化建议                   |

---

## 11. 需要的 Skill 设计

| Skill                             | 作用                         | 输入                            | 输出                    | 适用场景           | 可复用性 |
| --------------------------------- | -------------------------- | ----------------------------- | --------------------- | -------------- | ---- |
| context_building_skill            | 构建 Stage Context           | Stage、State、Memory            | Stage Context         | 所有会议           | 高    |
| context_compression_skill         | 压缩上下文                      | Stage Context、token budget    | Compressed Context    | 长上下文会议         | 高    |
| visibility_slicing_skill          | 生成 Agent 可见上下文             | Context、Agent、Visibility Rule | Agent Visible Context | 沙盒、角色扮演、决策独立评分 | 高    |
| agent_matching_skill              | 匹配参与 Agent / Service Agent | Stage、Agent Registry          | Agent List            | 所有会议           | 高    |
| skill_selection_skill             | 为 Stage 选择 Skill           | Stage、Context、Skill Registry  | Skill Bundle          | 所有会议           | 高    |
| speaking_plan_skill               | 生成发言计划                     | Stage、Agents、Speaking Policy  | Execution Plan        | 圆桌、头脑风暴、决策     | 高    |
| turn_plan_skill                   | 生成 Turn 行动计划               | Turn、Simulation State         | Action Plan           | 沙盒推演、剧情推演      | 中高   |
| message_monitoring_skill          | 检查 Agent 输出质量              | Message、Stage Context         | Monitor Report        | 所有会议           | 高    |
| output_structuring_skill          | 将原始输出结构化                   | Raw Output、Schema             | Parsed Output         | 所有会议           | 高    |
| option_evaluation_skill           | 评价候选方案                     | Options、Criteria、Messages     | Evaluation Report     | 决策、方案评审        | 高    |
| risk_analysis_skill               | 分析风险                       | Options、Context               | Risk Report           | 决策、评审、宣发、红队    | 高    |
| assumption_check_skill            | 检查关键假设                     | Options、Context               | Assumption Report     | 决策、方案评审        | 高    |
| conflict_detection_skill          | 检测观点 / 行动冲突                | Messages、Reports              | Conflict Report       | 圆桌、沙盒、决策       | 高    |
| consensus_building_skill          | 构建共识草案                     | Opinions、Conflicts            | Consensus Draft       | 圆桌、决策          | 高    |
| tradeoff_analysis_skill           | 分析取舍代价                     | Options、Criteria、Risks        | Tradeoff Report       | 决策、评审          | 高    |
| action_interpretation_skill       | 解析行动消息                     | Raw Actions、Rules             | Parsed Actions        | 沙盒推演           | 中    |
| action_validation_skill           | 校验行动是否合法                   | Parsed Actions、State、Rules    | Validation Report     | 沙盒推演           | 中    |
| consequence_evaluation_skill      | 评估行动后果                     | Valid Actions、Reactions、State | Consequence Report    | 沙盒、剧情推演        | 中    |
| state_diff_generation_skill       | 生成状态差异                     | Stage Output、Old State        | State Diff            | 所有会议           | 高    |
| completion_check_skill            | 判断 Stage 完成                | Stage Output、Rules            | Completion Result     | 所有会议           | 高    |
| degradation_handling_skill        | 生成降级结果                     | Error、Policy、Stage Output     | Degraded Output       | 所有会议           | 高    |
| memory_candidate_extraction_skill | 抽取长期记忆候选                   | Stage Output、Memory Rule      | Memory Candidate      | 所有会议           | 高    |
| trace_recording_skill             | 记录执行轨迹                     | Events、Messages、Reports       | Trace                 | 所有会议           | 高    |

---

## 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "trigger_on_stage_start_requested"
    when:
      event_type: "StageStartRequested"
    then:
      action: "start_stage_execution"

  - rule_id: "trigger_on_turn_continue"
    when:
      event_type: "TurnContinueRequested"
    then:
      action: "run_next_turn"
```

---

## 12.2 选择规则

```yaml
selection_rules:
  agent_selection:
    default: "match_by_stage_template"
    fallback: "match_by_capability_tag"

  skill_selection:
    default: "match_required_stage_capabilities"
    fallback: "basic_reasoning_skill"

  speaking_strategy_selection:
    priority:
      - "stage_template_override"
      - "meeting_type_default"
      - "system_default"
```

---

## 12.3 优先级规则

```yaml
priority_rules:
  config_priority:
    - "runtime_override"
    - "stage_template"
    - "meeting_type_template"
    - "system_default"

  safety_priority:
    - "blocking_supervision_issue"
    - "state_integrity"
    - "visibility_boundary"
    - "stage_completion"
    - "output_quality"
```

---

## 12.4 冲突处理规则

```yaml
conflict_rules:
  state_conflict:
    action: "generate_conflict_report_and_hold_commit"

  message_conflict:
    action: "preserve_disagreement"

  action_conflict:
    action: "resolve_by_time_resource_capability_priority"

  rule_conflict:
    action: "use_more_restrictive_rule"

  visibility_conflict:
    action: "use_minimum_visibility"
```

---

## 12.5 降级规则

```yaml
degradation_rules:
  input_missing:
    if: "missing_required_input and allow_partial == true"
    then: "partial"

  evidence_gap:
    if: "required_evidence_missing"
    then: "uncertain"

  decision_not_safe:
    if: "risk_high_or_assumption_unverified"
    then: "conditional"

  validation_required:
    if: "cannot_decide_without_external_validation"
    then: "pilot_first"

  blocking_missing_input:
    if: "critical_input_missing and allow_partial == false"
    then: "blocked"

  output_invalid:
    if: "stage_output_schema_invalid"
    then: "degraded_or_blocked"
```

---

## 12.6 完成判断规则

```yaml
completion_rules:
  required:
    - "required_outputs_exist"
    - "stage_output_schema_valid"
    - "state_diff_generated"
    - "no_unresolved_blocking_issue"

  optional:
    - "quality_score_above_threshold"
    - "confidence_above_min_confidence"
    - "next_stage_input_ready"

  status_mapping:
    completed:
      condition: "all_required_passed"
    partial:
      condition: "required_output_partial_but_allow_partial"
    degraded:
      condition: "output_usable_but_quality_or_confidence_low"
    blocked:
      condition: "blocking_issue_unresolved"
    failed:
      condition: "system_exception_or_unrecoverable_error"
```

---

## 12.7 可见性规则

```yaml
visibility_rules:
  default_scope: "stage_scope"

  scopes:
    system_only:
      visible_to:
        - "controller"
        - "service_agents"

    stage_scope:
      visible_to:
        - "controller"
        - "stage_participants"
        - "service_agents"

    agent_private:
      visible_to:
        - "target_agent"
        - "controller"
        - "service_agents"

    hidden_action:
      visible_to:
        - "controller"
        - "state_manager"
        - "supervisor"

  fallback:
    if_visibility_missing: "stage_scope"
    if_visibility_conflict: "minimum_visibility"
```

---

## 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  include:
    - "final_decision"
    - "decision_question"
    - "confirmed_state_change"
    - "selected_option"
    - "rejected_option_reason"
    - "major_risk"
    - "key_unverified_assumption"
    - "high_value_minority_opinion"
    - "unresolved_conflict"
    - "pending_event"
    - "review_trigger_condition"

  exclude:
    - "raw_long_messages"
    - "temporary_score_draft"
    - "corrected_wrong_intermediate_judgment"
    - "internal_scheduling_log"
    - "service_agent_internal_reasoning"
    - "temporary_context_slice"
```

---

## 12.9 写入 State 规则

```yaml
state_write_rules:
  write_mode: "state_diff_only"

  allowed_state_targets:
    - "stage_state"
    - "meeting_state_refs"
    - "domain_state"
    - "trace_state"

  forbidden_direct_write:
    - "long_term_memory"
    - "global_state_without_validation"

  commit_policy:
    state_manager_validation_required: true
    commit_only_if_valid: true
    invalid_diff_action: "rollback_or_hold"
```

---

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  allowed_interventions:
    - "pause_stage"
    - "resume_stage"
    - "add_participant_agent"
    - "provide_missing_input"
    - "request_finalization"
    - "adjust_runtime_parameter"

  not_allowed_during_stage:
    - "modify_hidden_task"
    - "directly_edit_stage_output"
    - "bypass_supervision"
    - "directly_mutate_state"

  handling:
    if_safe: "apply_runtime_patch"
    if_affects_current_stage: "record_and_rebuild_context"
    if_conflicts_with_stage_rule: "reject_or_delay"
```

---

## 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Controller 在以下场景调用 Stage执行循环模块：

1. Meeting 创建后进入第一个 Stage。
2. 当前 Stage 完成，需要进入下一个 Stage。
3. 用户恢复暂停的会议。
4. 插入新的 Stage。
5. Turn Mode Stage 需要执行下一轮。
6. Final Stage 需要执行最终输出前的结构化处理。

---

## 13.2 Controller 给它什么输入

Controller 提供：

1. meeting_id。
2. meeting_instance_ref。
3. meeting_state_ref。
4. current_stage。
5. stage_template。
6. runtime_config。
7. triggering_event。
8. user_intervention_patch。
9. previous_stage_output_ref。

---

## 13.3 它返回什么结果

模块返回：

1. StageExecutionResult。
2. Stage Output。
3. Completion Result。
4. Degradation Record。
5. State Diff。
6. Memory Commit Candidate。
7. Next Step Recommendation。
8. Trace References。

---

## 13.4 Controller 如何解释它的结果

| 返回状态      | Controller 行为               |
| --------- | --------------------------- |
| completed | 进入下一 Stage                  |
| partial   | 进入下一 Stage，但携带 partial_flag |
| degraded  | 进入下一 Stage，但最终输出必须展示降级原因    |
| blocked   | 进入修复 Stage、暂停或终止            |
| failed    | 终止 Meeting 并生成失败报告          |
| finalize  | 进入最终输出                      |
| terminate | 结束会议                        |

---

## 13.5 它是否能主动触发 Event

可以。

但它触发的是 Stage 运行时事件，不直接改变会议生命周期。

例如：

1. StageStarted。
2. AgentInvocationCompleted。
3. StageDegraded。
4. StateDiffGenerated。
5. StageCompleted。
6. StageBlocked。

---

## 13.6 它是否能修改 State

不能直接修改最终 State。

它只能：

```text
生成 State Diff → 交给 State Management Agent → State Manager 校验并提交
```

---

## 13.7 它是否能影响 Stage 流程

可以。

它可以影响：

1. 当前 Stage 是否完成。
2. 当前 Stage 是否降级。
3. 是否建议跳过某 Stage。
4. 是否建议插入修复 Stage。
5. Turn 是否继续。
6. 是否建议进入 Final Stage。

但最终决策由 Meeting Controller 执行。

---

## 13.8 它是否能终止 / 暂停 / 降级会议

它不能直接终止整个 Meeting。

它可以返回：

```yaml
next_step_recommendation:
  action: "terminate" | "pause" | "degrade" | "continue"
  reason: "..."
```

Controller 根据该建议执行会议级控制。

---

## 14. 和 Memory / State 的关系

## 14.1 需要读取的 State

1. Meeting State。
2. Stage State。
3. Agent State。
4. Topic State。
5. Decision State。
6. Conflict State。
7. Consensus State。
8. Simulation State。
9. Plot State。
10. Timeline State。
11. Runtime Trace State。

---

## 14.2 需要写入的 State

通过 State Diff 写入：

1. Stage Output。
2. Stage Completion Status。
3. Domain Reports。
4. Warnings。
5. Conflict Report。
6. Consensus Draft。
7. Action Items。
8. Turn Output。
9. State Update Candidate。
10. Degradation Record。

---

## 14.3 需要读取的 Memory

1. 历史决策。
2. 已确认事实。
3. 被拒方案及原因。
4. 关键风险。
5. 角色 / 世界 / 方案长期状态。
6. 历史 unresolved_conflict。
7. 可复用推演模式。
8. 复盘触发条件。

---

## 14.4 需要写入的 Memory

只生成候选，由 Memory System 决定是否提交：

1. 最终决策。
2. 核心阶段结论。
3. 关键状态变化。
4. 重大风险。
5. 关键假设。
6. 高价值少数意见。
7. 未解决冲突。
8. 后续行动项。
9. 可复用上下文摘要。

---

## 14.5 临时上下文

以下只作为临时上下文：

1. Agent Visible Context。
2. Context Slice。
3. Raw Messages。
4. 临时评分草稿。
5. 中间解析草稿。
6. Supervisor 内部过程。
7. 隐藏行动详情。
8. 未验证状态更新。

---

## 14.6 长期保存内容

长期保存内容必须满足：

1. 对后续会议有复用价值。
2. 已通过监督或 State 校验。
3. 影响最终结论。
4. 影响后续状态。
5. 对复盘有价值。

---

## 14.7 调试记录

调试记录包括：

1. Event Trace。
2. Agent Call Trace。
3. Message Trace。
4. State Diff Trace。
5. Supervisor Report。
6. Completion Result。
7. Degradation Record。

默认用户不可见，但可用于开发调试和回放。

---

## 14.8 用户可见内容

用户可以看到：

1. Stage 摘要。
2. 阶段结论。
3. 关键依据。
4. 降级原因。
5. 风险提示。
6. 未解决冲突。
7. 条件性结论。
8. 最终报告中的阶段来源。

用户不应看到：

1. 内部调度日志。
2. Service Agent 内部推理。
3. 原始冗长上下文切片。
4. 隐藏行动详情。
5. 未经校验的中间草稿。

---

## 15. 失败、异常和降级机制

| 异常情况                      | 处理方式                                   | 是否中断会议 | 是否标记 partial | 是否写入日志 |
| ------------------------- | -------------------------------------- | -----: | -----------: | -----: |
| 输入缺失                      | 如果允许 partial，则基于已有输入继续；否则 blocked      |    不一定 |            是 |      是 |
| 输出不合规                     | 尝试结构化修复；失败则 degraded 或 blocked         |    不一定 |          视情况 |      是 |
| 状态冲突                      | 生成 conflict report，State Diff hold，不提交 |    不一定 |            是 |      是 |
| Agent 无响应                 | skip、fallback 或 degraded               |    不一定 |            是 |      是 |
| Memory 检索失败               | 使用当前 State 继续，标记 memory_gap            |      否 |            是 |      是 |
| 规则冲突                      | 使用更严格规则或 Stage Template 优先             |      否 |            否 |      是 |
| 超时                        | 停止当前 Agent 调用，保留已完成输出                  |    不一定 |            是 |      是 |
| Supervisor blocking issue | 进入 repair_or_degrade；严重时 blocked       |     可能 |            是 |      是 |
| State Diff 校验失败           | rollback_or_hold，生成 degraded output    |    不一定 |            是 |      是 |
| Completion Rule 不满足       | 根据 allow_partial 判断 partial / blocked  |    不一定 |            是 |      是 |
| Context 超长                | 压缩上下文；失败则减少可选 Memory                   |      否 |           可能 |      是 |
| Visibility 冲突             | 使用最小可见性规则                              |      否 |            否 |      是 |
| Secret Action 泄露          | 拒绝该输出，回滚相关状态                           |     可能 |            是 |      是 |
| 无法形成共识                    | 输出 disagreement-preserved result       |      否 |            是 |      是 |

---

## 16. MVP 版本设计

## 16.1 MVP 最小可用能力

MVP 只需要实现：

1. 执行单个 Normal Stage。
2. 构建 Stage Context。
3. 匹配 Participant Agent。
4. 顺序调用 Agent。
5. 收集 Message。
6. 简单监督检查。
7. 合成 Stage Output。
8. 判断 completed / partial / blocked。
9. 生成 State Diff。
10. 返回 Controller。
11. 记录基础 Trace。

---

## 16.2 MVP 不做的高级能力

MVP 暂不实现：

1. Turn Mode。
2. Secret Action。
3. 同时行动解析。
4. 自动 Retry。
5. 多 Supervisor 协作。
6. 高级冲突合并。
7. 自动修复复杂状态。
8. 复杂 Memory 写入策略。
9. 并行 Agent 调用。
10. 可视化回放。

---

## 16.3 MVP 最少配置

```yaml
stage_execution_loop:
  enabled: true
  execution_mode: "normal"

  policies:
    context_policy: "basic"
    speaking_policy: "sequential"
    completion_policy: "required_outputs"
    degradation_policy: "partial_or_blocked"
    state_write_policy: "state_diff_only"

  runtime_limits:
    max_agent_calls_per_stage: 10
    timeout_seconds_per_agent: 60

  output:
    include_raw_messages: false
    include_degradation_report: true
```

---

## 16.4 MVP 最少数据结构

1. StageExecutionInput。
2. StageContext。
3. ExecutionPlan。
4. AgentMessage。
5. StageOutput。
6. CompletionResult。
7. StateDiff。
8. StageExecutionResult。

---

## 16.5 MVP 最少接入模块

1. Meeting Controller。
2. Stage Template。
3. Agent Registry。
4. Context Builder。
5. Message System。
6. State Management Agent。
7. Output Synthesizer。
8. Basic Supervisor。
9. Event Queue。

---

## 16.6 MVP 成功验证

MVP 成功标准：

1. 一个 Meeting 可以按多个 Stage 顺序运行。
2. 每个 Stage 都能产出结构化 Stage Output。
3. Stage Output 能写入 Stage State。
4. 输入缺失时能 partial 或 blocked。
5. Agent 输出不合规时不会导致整个系统崩溃。
6. Controller 能根据 StageExecutionResult 进入下一 Stage。
7. 最终输出能引用各 Stage 的结果。
8. Trace 能还原 Stage 执行过程。

---

## 17. 完整版本设计

完整版本应支持：

## 17.1 高级配置

1. Stage Template Override。
2. Meeting Type Override。
3. Runtime Override。
4. 多 Speaking Strategy。
5. 多 Completion Rule。
6. 多 Degradation Mode。
7. 多 Memory Write Policy。
8. 多 State Commit Policy。

---

## 17.2 多会议类型适配

支持：

1. 决策会议。
2. 圆桌会议。
3. 沙盒推演。
4. 剧情推演。
5. 历史人物扮演。
6. 小说人物模拟。
7. 头脑风暴。
8. 红队挑战。
9. 方案评审。
10. 宣发方案评价。

---

## 17.3 复杂策略

1. 独立评分防偏见。
2. 隐藏上下文。
3. 秘密行动。
4. 同时行动。
5. 分组讨论。
6. Agent Readiness。
7. Dynamic Speaking Selector。
8. Turn Convergence。
9. 条件性 Finalize。
10. 插入修复 Stage。

---

## 17.4 监督能力

1. Pre-check。
2. Message-level check。
3. Post-check。
4. Evidence check。
5. Conflict check。
6. State consistency check。
7. Timeline check。
8. Role cognition boundary check。
9. Risk check。
10. Output schema check。

---

## 17.5 自动纠偏能力

1. Request revision。
2. Output repair。
3. State Diff repair。
4. Degrade output。
5. Insert repair stage。
6. Rollback state update。
7. Hold candidate update。
8. Preserve disagreement。

---

## 17.6 可解释性

完整版本需要解释：

1. 为什么调用这些 Agent。
2. 为什么使用该 Speaking Strategy。
3. 为什么 Stage 完成。
4. 为什么降级。
5. 哪些输入缺失。
6. 哪些结论依赖哪些证据。
7. 哪些状态被更新。
8. 哪些内容写入 Memory。

---

## 17.7 可回放

需要支持：

1. Stage Replay。
2. Turn Replay。
3. Agent Call Replay。
4. Message Replay。
5. State Diff Replay。
6. Supervisor Report Replay。
7. Completion Decision Replay。

---

## 17.8 可观测性

需要记录：

1. 每个 Stage 耗时。
2. 每个 Agent 调用耗时。
3. token 使用量。
4. warning 数量。
5. degraded 比例。
6. blocked 比例。
7. State Diff 失败率。
8. Memory 写入候选数量。
9. Completion Rule 命中情况。

---

## 18. 配置示例

下面示例展示 Stage执行循环模块如何被 Meeting Type Template 引用。

```yaml
meeting_type_template:
  type: "decision_meeting"
  name: "决策会议"
  version: "1.0"

  modules:
    stage_execution_loop:
      enabled: true
      execution_mode: "normal"

      policies:
        context_policy: "decision_stage_context_v1"
        compression_policy: "stage_token_budget_v1"
        agent_selection_policy: "match_by_stage_required_roles"
        skill_selection_policy: "match_by_stage_capabilities"
        speaking_policy: "independent_then_discussion"
        supervision_policy: "decision_pre_post_check_v1"
        completion_policy: "decision_stage_completion_v1"
        degradation_policy: "decision_safe_degrade_v1"
        state_write_policy: "state_diff_only"
        memory_write_policy: "decision_memory_candidate_v1"
        retry_policy: "disabled"

      runtime_limits:
        max_agent_calls_per_stage: 12
        max_revision_per_message: 1
        timeout_seconds_per_agent: 60
        timeout_seconds_per_stage: 600
        token_budget_per_agent: 8000

      visibility:
        default_visibility_scope: "stage_scope"
        allow_hidden_context: true
        allow_secret_actions: false
        anti_bias:
          independent_evaluation_before_discussion: true
          hide_other_scores_until_scoring_complete: true
          require_baseline_option: true
          require_rejected_option_reason: true
          require_risk_stage_before_final_decision: true
          require_assumption_check_before_final_decision: true
          require_conflict_report_before_consensus: true

      completion_defaults:
        required_outputs_exist: true
        required_state_updated: true
        quality_warnings_below_threshold: true
        no_blocking_veto_unresolved: true
        no_required_context_missing: true
        allow_partial: true
        min_confidence: 0.7

      degradation_modes:
        partial:
          meaning: "输入不足，但可以继续有限分析"
          allowed_to_continue: true
        uncertain:
          meaning: "信息不足，不能给确定评分"
          allowed_to_continue: true
        conditional:
          meaning: "只能给条件性结论"
          allowed_to_continue: true
        pilot_first:
          meaning: "需要先验证再决策"
          allowed_to_continue: true
        delayed_decision:
          meaning: "当前不能决策，需要更多信息"
          allowed_to_continue: false
        blocked:
          meaning: "关键输入缺失，无法继续该 Stage"
          allowed_to_continue: false

      state_write:
        mode: "state_diff"
        validate_before_commit: true
        rollback_on_invalid_diff: true
        write_targets:
          - "stage_state"
          - "decision_state"
          - "conflict_state"
          - "trace_state"

      memory_write:
        mode: "candidate_only"
        include:
          - "final_decision"
          - "decision_question"
          - "selected_criteria"
          - "rejected_option_reason"
          - "major_risk"
          - "key_unverified_assumption"
          - "high_value_minority_opinion"
          - "review_trigger_condition"
        exclude:
          - "raw_long_messages"
          - "temporary_score_draft"
          - "corrected_wrong_intermediate_judgment"
          - "internal_scheduling_log"
          - "service_agent_internal_reasoning"

      trace:
        record_agent_calls: true
        record_raw_outputs: true
        record_context_slices: false
        record_state_diff: true
        user_visible_trace_summary: true

  stages:
    - stage_id: "stage_001"
      stage_type: "decision_problem_definition"
      execution_mode: "normal"
      stage_execution_loop:
        policies:
          speaking_policy: "sequential"
        required_inputs:
          - "user_goal"
          - "background"
        required_outputs:
          - "decision_question"
        completion_rule:
          required_outputs:
            - "decision_question"
          allow_partial: false

    - stage_id: "stage_002"
      stage_type: "option_evaluation"
      execution_mode: "normal"
      stage_execution_loop:
        policies:
          speaking_policy: "independent_parallel"
        required_inputs:
          - "options"
          - "criteria"
        required_outputs:
          - "evaluation_report"
        completion_rule:
          required_outputs:
            - "evaluation_report"
          min_confidence: 0.7
          allow_partial: true

    - stage_id: "stage_003"
      stage_type: "risk_and_assumption_check"
      execution_mode: "normal"
      stage_execution_loop:
        required_inputs:
          - "options"
          - "evaluation_report"
        required_outputs:
          - "risk_report"
          - "assumption_report"
        completion_rule:
          required_outputs:
            - "risk_report"
            - "assumption_report"
          allow_partial: true

    - stage_id: "stage_004"
      stage_type: "final_decision"
      execution_mode: "normal"
      stage_execution_loop:
        required_inputs:
          - "decision_question"
          - "options"
          - "criteria"
          - "evaluation_report"
          - "risk_report"
          - "assumption_report"
        required_outputs:
          - "final_decision"
          - "reasoning_summary"
          - "action_items"
        completion_rule:
          required_outputs:
            - "final_decision"
            - "reasoning_summary"
            - "action_items"
          require_no_blocking_risk: true
          allow_partial: false
```

---

## 19. 工程落地建议

## 19.1 应该设计成什么形态

Stage执行循环模块适合设计成：

```text
Runtime Component + Service Class + Policy Plugin System
```

不建议设计成一个普通 Agent。

原因是：

1. 它需要稳定、可控、可测试。
2. 它要处理状态、事件、消息、配置。
3. 它不能像普通 Agent 一样自由生成。
4. 它应当是 Runtime 的确定性控制组件。

---

## 19.2 推荐工程结构

```text
StageExecutionLoop
  ├── StageExecutionService
  ├── StageContextBuilder
  ├── ExecutionPlanBuilder
  ├── AgentInvocationRunner
  ├── MessageCollector
  ├── SupervisorRunner
  ├── DomainProcessorRouter
  ├── StageOutputSynthesizer
  ├── CompletionChecker
  ├── DegradationHandler
  ├── StateDiffBuilder
  ├── MemoryCandidateExtractor
  └── StageExecutionTraceRecorder
```

---

## 19.3 是否需要独立 API

需要。

建议提供内部 API：

```python
run_stage(input: StageExecutionInput) -> StageExecutionResult
run_turn(input: TurnExecutionInput) -> TurnExecutionResult
check_completion(input: CompletionCheckInput) -> CompletionResult
degrade(input: DegradationInput) -> DegradedStageOutput
```

---

## 19.4 是否需要异步执行

完整版本需要。

原因：

1. Agent 调用可能耗时。
2. 多 Agent 可以并行执行。
3. Supervisor 可以异步检查。
4. Event Queue 可以解耦 Runtime。
5. 用户可能中途干预。

MVP 可以先同步执行。

---

## 19.5 是否需要事件驱动

需要。

至少需要把以下节点事件化：

1. StageStarted。
2. AgentInvocationStarted。
3. AgentInvocationCompleted。
4. MessageRecorded。
5. SupervisorCheckCompleted。
6. StageOutputGenerated。
7. CompletionChecked。
8. StateDiffGenerated。
9. StageCompleted。
10. StageDegraded。
11. StageBlocked。

---

## 19.6 是否需要持久化

需要分层持久化：

| 内容                   | 是否持久化 | 存储位置                 |
| -------------------- | ----: | -------------------- |
| Stage Output         |     是 | Stage State          |
| Completion Result    |     是 | Stage State          |
| State Diff           |     是 | Trace / State Log    |
| Raw Message          |    可选 | Trace Store          |
| Context Slice        |   默认否 | Debug Store          |
| Memory Candidate     |     是 | Memory Pending Queue |
| Internal Logs        |     是 | Observability Log    |
| User-visible Summary |     是 | Output Store         |

---

## 19.7 是否需要日志

需要。

日志分为：

1. Runtime Log。
2. Agent Call Log。
3. Message Log。
4. State Diff Log。
5. Completion Log。
6. Degradation Log。
7. Error Log。

---

## 19.8 是否需要可视化调试

完整版本需要。

可视化对象包括：

1. Stage Timeline。
2. Agent Call Graph。
3. Message Flow。
4. State Diff。
5. Completion Rule 命中情况。
6. Degradation 原因。
7. Event Queue。
8. Memory Candidate。

---

## 19.9 是否适合配置化

非常适合。

应该配置化的内容包括：

1. Stage Execution Mode。
2. Speaking Strategy。
3. Completion Rule。
4. Degradation Rule。
5. Agent Match Rule。
6. Skill Selection Rule。
7. Visibility Rule。
8. Memory Write Rule。
9. State Write Rule。
10. Runtime Limit。

---

## 19.10 和其他模块的依赖关系

```text
StageExecutionLoop
  depends on:
    - Meeting Controller
    - Meeting Type Template
    - Stage Template
    - Agent Registry
    - Skill Registry
    - Context Builder
    - Message System
    - Event Queue
    - Supervisor Runner
    - State Management Agent
    - Memory System
    - Output Generator
    - Trace Logger
```

---

## 20. 最终总结

```text
Stage执行循环 模块的本质是：把一个抽象的 Stage Template 转换成一次可执行、可监督、可追踪、可降级、可写入状态的 Runtime 执行过程。

它解决的核心问题是：让不同会议类型中的 Stage 都能按照统一机制完成上下文构建、Agent 调用、消息收集、监督检查、输出合成、完成判断和状态更新，而不是让流程逻辑散落在 Controller 或 Agent 内部。

它最重要的输入是：当前 Stage、Meeting State、Stage Template、Agent Registry、Memory Context、Runtime Config 和触发 Event。

它最重要的输出是：StageExecutionResult，其中包括 Stage Output、Completion Result、State Diff、Memory Commit Candidate、Degradation Record 和 Next Step Recommendation。

它和 Controller 的关系是：Controller 负责选择和调度 Stage，Stage执行循环模块负责执行 Stage，并把执行结果返回给 Controller，由 Controller 决定进入下一阶段、暂停、终止或最终输出。

它和 Memory / State 的关系是：它读取 State 和 Memory 构建上下文，生成 State Diff 和 Memory Commit Candidate，但不直接修改最终 State，也不直接写入长期 Memory。

MVP 应该先实现：Normal Stage 的顺序执行、上下文构建、Agent 调用、消息收集、基础监督、Stage Output 合成、完成判断、State Diff 生成和 Controller 返回结果。

后续可以扩展：Turn Mode、并行 Agent 调用、秘密行动、同时行动、复杂冲突解析、自动纠偏、可回放 Trace、多会议类型高级适配、可视化调试和完整可观测性。
```
