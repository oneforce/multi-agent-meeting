下面先统一一下你提供资料里的**重复、冲突与概念不清点**，再给出完整设计。

你提供的资料本质上混合了三类东西：

1. **会议流程模板**：例如决策会议 11 个 Stage、沙盘推演 17 个 Stage、圆桌会议 11 个 Stage。
2. **Stage 运行逻辑**：例如 Stage 前构建 Context、Stage 后做监督检查、失败后 repair、partial/degraded 标记。
3. **具体业务型服务 Agent**：例如 Risk Assessor、Campaign Understanding、Cognitive Boundary Supervisor 等。

为了工程实现，需要统一成：

```text
Meeting Type Template
  ↓
Stage Flow Module 生成 / 解释 / 校验 Stage Plan
  ↓
Meeting Controller 按 Stage Plan 执行
  ↓
Stage Runtime 产生 Stage Result
  ↓
State / Memory / Event / Output 系统消费结果
```

关键统一原则：

```text
1. Stage Template 是配置层概念。
2. Stage Instance 是某次会议运行时的 Stage。
3. Stage Plan 是一组 Stage Instance 的有序执行计划。
4. Turn 不是独立于 Stage 的顶层概念，而是 Stage 的一种运行模式。
5. Repair / Supervision 不是本模块亲自执行，而是本模块定义何时触发、触发谁、如何修改流程。
6. State 写入由 State Management Agent 执行，本模块只生成 state_write_plan。
7. Memory 写入由 Memory System 执行，本模块只生成 memory_commit_plan。
8. Output 生成由 Output Generator 执行，本模块只定义每个 Stage 的输出契约和最终输出输入。
```

---

# 1. 模块一句话定义

```text
流程与Stage设计 模块是一个用于将不同 Meeting Type 的业务目标转化为可执行 Stage Plan、Stage Template、Stage Runtime Rule 和 Stage Output Contract 的通用服务模块，它负责定义会议流程结构、阶段边界、执行顺序、完成条件、降级策略、上下文需求和状态写入计划。
```

它不是具体的会议执行器，而是**会议流程的设计器、解释器、校验器和运行时流程策略提供者**。

---

# 2. 模块在系统中的位置

该模块位于：

```text
配置 / 策略层
  + Meeting 管理层
  + Runtime 控制层之间
```

更准确地说，它是：

```text
Meeting Type Template
  与
Meeting Controller Runtime
  之间的流程编排服务模块
```

它不直接等同于 Controller，也不直接等同于 Agent，而是 Controller 调用的一个**流程策略组件**。

## 2.1 所属层级

| 层级                 | 是否属于 | 说明                                                 |
| ------------------ | ---: | -------------------------------------------------- |
| Meeting 管理层        |    是 | 负责把 Meeting Type 转成 Stage Plan                     |
| Runtime 控制层        |    是 | 提供 Stage 顺序、Turn 规则、跳转规则、终止规则                      |
| Agent 服务层          | 部分相关 | 不设计具体 Agent，但声明每个 Stage 需要哪些 Service Agent / Skill |
| 监督 / 评估层           | 部分相关 | 不执行监督，但声明监督 Gate、Repair Rule、Degrade Rule          |
| Memory / Context 层 | 部分相关 | 定义 Stage 需要读什么 Context，输出后写什么 State / Memory       |
| Output / Report 层  | 部分相关 | 定义 Stage Output Contract 和 Final Output Input      |
| 配置 / 策略层           |    是 | 核心职责之一就是让流程配置化、模板化、可复用                             |

## 2.2 和核心对象的关系

| 对象                     | 关系                                                                          |
| ---------------------- | --------------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用本模块生成、读取、修正 Stage Plan；Controller 负责真正执行                       |
| Meeting Type Template  | 本模块读取模板中的 stage_templates、policies、rules、default_flow                       |
| Meeting Instance       | 本模块根据 Instance 的 goal、constraints、runtime_state 生成 Stage Instance           |
| Stage                  | 本模块定义 Stage 的输入、输出、完成条件、降级规则、上下文规则                                          |
| Turn                   | Turn 是 Stage 的一种 mode，例如 `turn_loop`、`round_robin_turn`、`actor_action_turn` |
| Participant Agent      | 本模块不设计具体 Participant Agent，只声明某 Stage 需要哪些 agent_selector_rule              |
| Service Agent          | 本模块声明需要调用哪些服务型 Agent，例如 Context Builder、Risk Assessor、Supervisor            |
| Message System         | 本模块定义 Stage 允许接收和产生哪些 Message Type                                          |
| Event Queue            | 本模块定义何时发布 StageStarted、StageCompleted、StageDegraded 等 Event                 |
| Memory System          | 本模块定义哪些 Stage Output 可以进入 Memory Commit Plan                                |
| State Management Agent | 本模块不直接改 State，只生成 state_update_plan，由 State Management Agent 执行             |
| Output Generator       | 本模块定义最终报告需要聚合哪些 Stage Output                                                |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

没有流程与 Stage 设计模块，会出现这些问题：

| 问题       | 表现                                                         |
| -------- | ---------------------------------------------------------- |
| 会议流程不可控  | Agent 随机发散，无法保证输入解析、评估、收敛、输出完整发生                           |
| 会议类型难以复用 | 决策会议、头脑风暴、剧情推演都要单独硬编码                                      |
| 用户目标容易漂移 | 没有 Stage Goal 和 Anti-Derailment Gate，讨论会偏离原始目标             |
| 结果不可解释   | 不知道某个结论来自哪个阶段、哪个判断、哪个风险分析                                  |
| 状态污染     | 不同阶段的临时推理、候选结果、正式结论混在一起                                    |
| 上下文污染    | 所有 Agent 拿到相同上下文，导致角色越界、信息泄露、输出失真                          |
| 降级不可控    | 输入不足、信息缺失、冲突未解决时没有统一处理方式                                   |
| 无法中途干预   | 用户修改目标、添加约束、提前收敛时，系统不知道如何 patch 流程                         |
| 无法审计     | 没有 Stage Trace、Decision Trace、State Diff、Supervisor Report |
| 最终输出不稳定  | 每次会议输出格式、粒度、质量都不一致                                         |

## 3.2 工程角度

该模块需要独立出来，是因为：

| 工程原因              | 说明                                             |
| ----------------- | ---------------------------------------------- |
| 降低 Controller 复杂度 | Controller 只执行，不内置每种会议类型的流程知识                  |
| 避免流程逻辑散落          | Stage 顺序、完成条件、降级规则不应分散在多个 Agent Prompt 里       |
| 支持配置化             | 新增 Meeting Type 时只新增 template，不重写 Controller   |
| 支持多会议类型复用         | 输入解析、上下文构建、发散、评估、收敛、输出等 Stage 可复用              |
| 支持状态隔离            | 每个 Stage 有明确 input/output/state scope          |
| 支持日志和回放           | Stage Plan + Stage Result + Event Trace 可以重放会议 |
| 支持动态流程            | 可根据输入缺失、用户干预、监督结果插入、跳过、重跑 Stage                |
| 支持调试              | 可以清楚看到卡在 Stage 规划、执行、监督、写入还是输出                 |
| 支持扩展              | 后续增加红队、沙盘、角色模拟、宣发评估，只扩展 Stage Archetype 和 Rule |

---

# 4. 模块核心职责

| 职责                  | 说明                                                      | 输入                                              | 输出                         | 触发时机           |
| ------------------- | ------------------------------------------------------- | ----------------------------------------------- | -------------------------- | -------------- |
| Meeting Flow 解析     | 读取 Meeting Type Template，理解默认流程结构                       | meeting_type_template、meeting_goal、constraints  | parsed_flow_spec           | Meeting 创建后    |
| Stage Plan 生成       | 将模板流程转成某次会议的可执行 Stage Plan                              | parsed_flow_spec、meeting_instance、state_summary | stage_plan                 | Meeting 初始化时   |
| Stage Template 规范化  | 统一不同会议类型中的 Stage 字段、输入、输出、规则                            | raw_stage_templates                             | normalized_stage_templates | 模板加载时          |
| Stage Instance 创建   | 为每个 Stage 生成运行时实例                                       | stage_template、meeting_instance                 | stage_instance             | Stage Plan 生成时 |
| Stage 依赖分析          | 判断每个 Stage 依赖哪些前置输出、State、Memory                        | stage_templates、state_schema                    | dependency_graph           | Stage Plan 生成时 |
| Stage 输入契约定义        | 明确每个 Stage 需要哪些输入，缺失如何处理                                | stage_template、input_rule                       | stage_input_contract       | Stage 执行前      |
| Stage 输出契约定义        | 明确 Stage 必须产出什么结构化结果                                    | stage_template、output_rule                      | stage_output_contract      | Stage 执行前      |
| Stage 完成条件定义        | 定义 Stage 何时算完成、partial、degraded、failed                  | completion_rule、degrade_rule                    | stage_completion_policy    | Stage 执行前      |
| Stage 模式选择          | 决定 Stage 是 normal、turn_loop、branch、gate、repair 等        | stage_template、meeting_state                    | stage_runtime_mode         | Stage 执行前      |
| 上下文需求声明             | 声明 Stage 需要读取哪些 Context、State、Memory                    | context_rule、visibility_rule                    | context_requirements       | Stage 执行前      |
| Agent / Skill 需求声明  | 声明该 Stage 需要哪些 Service Agent、Participant Selector、Skill | stage_goal、stage_type                           | agent_skill_requirements   | Stage 执行前      |
| Stage 跳转规则          | 决定下一个 Stage、是否跳过、是否插入 repair stage                      | stage_result、event、policy                       | next_stage_decision        | Stage 完成后      |
| 降级策略生成              | 输入不足、输出不合规、监督失败时生成 degrade plan                         | error、stage_result、state                        | degradation_plan           | 异常发生时          |
| 用户干预 Patch          | 将用户中途干预转成 Runtime Patch                                 | user_intervention_message、meeting_state         | flow_patch                 | 用户干预时          |
| State 写入计划          | 声明 Stage Output 哪些字段写入哪个 State Layer                    | stage_result、state_write_rule                   | state_write_plan           | Stage 完成后      |
| Memory 写入计划         | 声明哪些结果需要长期保存                                            | final_result、memory_rule                        | memory_commit_plan         | Final Stage 后  |
| Trace 生成            | 记录 Stage 执行链路和决策依据                                      | stage_events、stage_results                      | stage_trace、decision_trace | 全流程持续          |
| Final Output 聚合输入准备 | 为 Output Generator 准备最终报告输入                             | all_stage_results、state                         | final_output_context       | Final Stage 前  |

---

# 5. 模块不负责什么

```text
该模块不负责：
1. 不负责执行具体 Agent 的推理。
2. 不负责设计 CEO、产品经理、历史人物、小说人物、NPC 等与会人员 Agent。
3. 不负责亲自生成最终用户报告。
4. 不负责直接修改 Meeting State、Stage State、Memory。
5. 不负责判断某个具体角色该说什么。
6. 不负责执行具体监督检查，只负责声明监督 Gate 和触发规则。
7. 不负责工具调用细节，例如搜索、计算、数据库查询。
8. 不负责消息底层投递，只定义 Stage 级消息契约。
9. 不负责长期记忆策略本身，只定义哪些产物适合提交给 Memory。
10. 不负责 UI 展示，只提供用户可见 / 不可见字段标记。
```

## 和其他模块边界

| 模块                     | 边界                                                  |
| ---------------------- | --------------------------------------------------- |
| Meeting Controller     | Controller 执行流程；本模块定义流程                             |
| Participant Agent      | Participant Agent 负责角色立场、发言、行动；本模块只定义何时调用           |
| Service Agent          | Service Agent 执行解析、评估、监督、整理；本模块只声明需要哪些服务            |
| Memory System          | Memory System 负责存储和检索；本模块只提供 memory_commit_plan     |
| State Management Agent | State Agent 负责状态写入和校验；本模块只提供 state_write_plan       |
| Output Generator       | Output Generator 负责渲染报告；本模块只定义 final_output_context |
| Judge / Supervisor     | Supervisor 负责质量检查；本模块只定义何时调用、失败如何影响 Stage           |

---

# 6. 核心概念抽象

| 概念                    | 定义                                             | 作用                                         | 是否入 State | 是否入 Memory | 是否用户可见 |
| --------------------- | ---------------------------------------------- | ------------------------------------------ | --------: | ---------: | -----: |
| Meeting Flow          | 一个 Meeting Type 的完整流程结构                        | 定义会议如何从输入走到输出                              |         是 |         可选 |     部分 |
| Stage Template        | 某类 Stage 的配置模板                                 | 复用输入、输出、规则、Agent、Skill                     |      是，引用 |      是，模板库 |      否 |
| Stage Instance        | 某次会议中的具体 Stage                                 | 记录运行时状态、输入、输出、状态                           |         是 |       可选摘要 |     部分 |
| Stage Plan            | 一组 Stage Instance 的有序计划                        | Controller 执行依据                            |         是 |         可选 |     部分 |
| Stage Archetype       | Stage 的抽象类型，如 intake、context、evaluate、converge | 跨会议类型复用                                    |         是 |          否 |      否 |
| Stage Mode            | Stage 的执行模式，如 normal、turn_loop、branch、gate     | 决定 Controller 如何执行                         |         是 |          否 |      否 |
| Turn                  | Stage 内部的一轮或多轮执行单元                             | 支持沙盘、圆桌、头脑风暴轮次                             |         是 |       可选摘要 |     部分 |
| Stage Input Contract  | Stage 必须具备的输入要求                                | 防止输入缺失导致错误执行                               |         是 |          否 |      否 |
| Stage Output Contract | Stage 必须产出的结构化结果                               | 保证后续 Stage 可消费                             |         是 |          否 |     部分 |
| Completion Rule       | Stage 完成判断规则                                   | 判断 completed / partial / degraded / failed |         是 |          否 |      否 |
| Degrade Rule          | 输入不足或失败时的降级规则                                  | 保证会议不中断或可解释中断                              |         是 |       可选摘要 |     部分 |
| Skip Rule             | Stage 是否可跳过                                    | 支持简化流程和动态裁剪                                |         是 |          否 |      否 |
| Insert Rule           | 是否插入补充 Stage / Repair Stage                    | 支持动态流程修正                                   |         是 |          否 |      否 |
| Repair Policy         | 输出不合规时如何修复                                     | 触发 repair stage 或重新执行                      |         是 |       可选摘要 |     部分 |
| Context Requirement   | Stage 需要读取哪些上下文                                | 驱动 Context Builder                         |         是 |          否 |      否 |
| Visibility Rule       | Stage 输出和上下文对谁可见                               | 防止信息泄露和角色越界                                |         是 |          否 |      否 |
| Agent Requirement     | Stage 需要哪些 Agent 类型                            | Controller 调用 Agent 的依据                    |         是 |          否 |      否 |
| Skill Requirement     | Stage 需要哪些 Skill                               | Skill Selector 的依据                         |         是 |          否 |      否 |
| Stage Result          | Stage 执行后的正式结果                                 | 后续 Stage、State、Output 的输入                  |         是 |       可选摘要 |     部分 |
| Stage Trace           | Stage 执行过程摘要                                   | 调试、审计、回放                                   |         是 |         可选 |      否 |
| State Write Plan      | Stage Output 如何写入 State                        | 解耦流程模块和 State Manager                      |         是 |          否 |      否 |
| Memory Commit Plan    | 哪些结果进入长期记忆                                     | 控制 Memory 污染                               |         是 |          是 |     部分 |
| Flow Patch            | 用户干预或异常导致的流程修改                                 | 支持运行时调整                                    |         是 |       可选摘要 |     部分 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
flow_stage_module_config:
  module_name: "flow_stage_design"
  enabled: true
  version: "1.0.0"

  # 系统生成：模块运行策略
  runtime_mode:
    planning_mode: "template_first" 
    dynamic_planning_enabled: true
    allow_stage_insertion: true
    allow_stage_skipping: true
    allow_stage_replanning: true

  # 系统生成：默认 Stage 类型
  stage_archetypes:
    - intake
    - framing
    - context_building
    - planning
    - generation
    - collection
    - evaluation
    - supervision
    - repair
    - convergence
    - final_output
    - memory_commit

  # 系统生成：默认执行模式
  supported_stage_modes:
    - normal
    - turn_loop
    - branch_generation
    - gate_check
    - repair_loop
    - parallel_evaluation
    - convergence

  policies:
    default_completion_policy: "contract_based"
    default_degradation_policy: "partial_continue"
    default_context_policy: "stage_relevant_minimal_context"
    default_visibility_policy: "stage_scope"
    default_memory_policy: "final_summary_only"
    default_state_write_policy: "stage_output_to_stage_state"
    default_user_intervention_policy: "patch_current_or_future_stage"
    default_repair_policy: "repair_once_then_degrade"

  limits:
    max_stages: 30
    max_turns_per_stage: 5
    max_repair_attempts: 1
    max_dynamic_insertions: 3
    timeout_policy: "stage_timeout_then_partial"

  observability:
    enable_stage_trace: true
    enable_decision_trace: true
    enable_debug_snapshot: true
    expose_trace_to_user: false
```

## 7.2 Module State

```yaml
flow_stage_module_state:
  meeting_id: string                    # 系统生成
  module_status: "idle|planning|running|patched|completed|failed"

  active_flow:
    flow_id: string                     # 系统生成
    meeting_type: string                # 系统生成 / 模板提供
    flow_version: string
    source_template_id: string

  stage_plan:
    plan_id: string
    status: "draft|active|patched|completed|terminated"
    stages:
      - stage_instance_id: string
        stage_template_id: string
        stage_name: string
        stage_archetype: string
        stage_mode: string
        order_index: integer
        status: "pending|ready|running|completed|partial|degraded|skipped|blocked|failed"
        required_inputs: list
        produced_outputs: list
        dependencies: list
        next_stage_rules: list

  current_stage:
    stage_instance_id: string
    turn_id: string|null
    started_at: string|null
    status: string

  stage_results:
    - stage_instance_id: string
      result_ref: string
      result_status: string
      output_contract_status: string
      degradation_status: string|null

  flow_patches:
    - patch_id: string
      source: "user|controller|supervisor|system_error"
      patch_type: string
      affected_stages: list
      applied: boolean
      reason: string

  warnings:
    - warning_id: string
      stage_instance_id: string|null
      severity: "low|medium|high|critical"
      message: string
      user_visible: boolean

  trace_refs:
    stage_trace_ref: string
    decision_trace_ref: string
```

## 7.3 Module Input

```yaml
flow_stage_module_input:
  # 用户提供
  user_request:
    raw_text: string
    attachments_ref: list|null
    explicit_goal: string|null
    constraints: list|null
    expected_output: string|null

  # 模板提供
  meeting_type_template:
    template_id: string
    meeting_type: string
    default_flow: object
    stage_templates: list
    policies: object

  # Meeting Instance 提供
  meeting_instance:
    meeting_id: string
    selected_meeting_type: string
    meeting_goal: string|null
    meeting_constraints: list
    participant_agent_refs: list
    service_agent_refs: list

  # State 提供
  state_snapshot:
    meeting_state_ref: string
    stage_state_refs: list
    domain_state_refs: list
    user_intervention_state_ref: string|null

  # Memory 提供
  memory_context:
    relevant_memory_refs: list
    reusable_flow_patterns: list|null

  # Event 输入
  triggering_event:
    event_id: string
    event_type: string
    payload: object
```

## 7.4 Module Output

```yaml
flow_stage_module_output:
  output_type: "stage_plan|stage_decision|flow_patch|degradation_plan|final_flow_summary"

  stage_plan:
    plan_id: string
    stages: list
    dependency_graph: object
    execution_rules: object

  controller_instructions:
    next_action: "start_stage|continue_stage|skip_stage|insert_stage|repair_stage|terminate_meeting"
    target_stage_id: string|null
    reason: string
    priority: integer

  state_write_plan:
    writes:
      - target_state_layer: "meeting|stage|domain|temporary|debug"
        target_key: string
        source_output_ref: string
        write_mode: "append|replace|merge|reference_only"

  memory_commit_plan:
    commit_required: boolean
    memory_items:
      - source_ref: string
        memory_type: "meeting_summary|final_decision|reusable_pattern|user_preference|state_delta"
        retention_policy: string
        user_visible: boolean

  events_to_emit:
    - event_type: string
      payload: object
      priority: integer

  user_visible_summary:
    enabled: boolean
    summary: string|null
```

## 7.5 Module Event

```yaml
flow_stage_event:
  event_id: string
  meeting_id: string
  stage_instance_id: string|null
  event_type:
    - FlowPlanCreated
    - StageReady
    - StageStarted
    - StageCompleted
    - StagePartial
    - StageDegraded
    - StageSkipped
    - StageBlocked
    - StageFailed
    - StageRepairRequested
    - StageInserted
    - StageReplanned
    - FlowTerminated
    - FinalStageReady
  timestamp: string
  payload: object
  user_visible: boolean
  debug_visible: boolean
```

## 7.6 Module Message

```yaml
flow_stage_message:
  message_id: string
  meeting_id: string
  stage_instance_id: string|null

  message_type:
    - stage_instruction
    - stage_context_request
    - agent_requirement_request
    - skill_requirement_request
    - supervision_request
    - repair_instruction
    - state_write_request
    - memory_commit_request
    - flow_patch_notice

  sender: "flow_stage_module"
  receiver:
    target_type: "controller|service_agent|state_manager|memory_system|output_generator|event_queue"
    target_id: string|null

  payload:
    instruction: string
    structured_contract: object|null
    required_response_schema: object|null

  visibility:
    user_visible: false
    participant_visible: false
    service_visible: true
```

## 7.7 Module Result

```yaml
flow_stage_module_result:
  result_id: string
  meeting_id: string
  result_type: "planning_result|stage_transition_result|patch_result|degradation_result"

  status: "success|partial|degraded|failed"

  summary:
    current_stage: string|null
    next_stage: string|null
    flow_status: string
    reason: string

  artifacts:
    stage_plan_ref: string|null
    flow_patch_ref: string|null
    state_write_plan_ref: string|null
    memory_commit_plan_ref: string|null

  trace:
    decision_basis:
      - rule_id: string
        matched: boolean
        effect: string
    warnings: list
    errors: list
```

## 7.8 Module Error / Degraded State

```yaml
flow_stage_error:
  error_id: string
  meeting_id: string
  stage_instance_id: string|null

  error_type:
    - missing_required_input
    - invalid_stage_output
    - dependency_not_met
    - rule_conflict
    - state_conflict
    - memory_retrieval_failed
    - agent_unavailable
    - timeout
    - supervision_blocked
    - user_intervention_conflict

  severity: "low|medium|high|critical"

  handling:
    action:
      - mark_partial
      - degrade_stage
      - skip_stage
      - insert_repair_stage
      - replan_future_stages
      - terminate_meeting
    user_visible: boolean
    write_to_log: boolean
    write_to_state: boolean

  degraded_state:
    degradation_status: "none|partial|degraded|blocked|terminated"
    reason: string
    affected_outputs: list
    recommended_next_step: string|null
```

---

# 8. 输入与输出设计

## 8.1 输入

| 输入来源                | 输入内容                                                           | 用途                             |
| ------------------- | -------------------------------------------------------------- | ------------------------------ |
| 用户输入                | 原始需求、目标、约束、期望输出、干预消息                                           | 生成会议目标、判断流程路径、处理 Runtime Patch |
| Meeting Template 输入 | stage_templates、default_flow、policies、rules                    | 生成标准 Stage Plan                |
| Meeting Instance 输入 | meeting_id、meeting_goal、selected_type、agents、constraints       | 生成运行时 Stage Instance           |
| Stage 输入            | previous_stage_output、required_inputs、stage_state              | 判断 Stage 是否 ready              |
| Agent Message 输入    | Agent 输出、结构化消息、异常消息                                            | 判断 Stage 输出是否满足 contract       |
| Memory 输入           | 历史会议摘要、用户偏好、可复用流程模式                                            | 复用流程策略，补充上下文                   |
| State 输入            | Meeting State、Stage State、Domain State、User Intervention State | 判断当前流程状态                       |
| Event 输入            | StageCompleted、SupervisorFailed、UserInterventionReceived 等     | 触发跳转、修复、降级、重规划                 |

## 8.2 输出

| 输出对象               | 输出内容                                                                   | 是否用户可见 |
| ------------------ | ---------------------------------------------------------------------- | -----: |
| 给 Controller       | Stage Plan、next_stage_decision、repair_instruction、termination_decision |      否 |
| 给 Stage            | stage_input_contract、stage_output_contract、completion_rule             |      否 |
| 给 Agent            | agent_requirement、context_requirement、task_instruction schema          |      否 |
| 给 Memory           | memory_commit_plan、reusable_pattern、final_summary refs                 |     部分 |
| 给 State            | state_write_plan、stage_result_ref、degradation_status                   |      否 |
| 给 Output Generator | final_output_context、stage_result_refs、trace_refs                      |     部分 |
| 给用户                | 流程摘要、partial/degraded 说明、阶段进度摘要                                        |      是 |
| 系统内部               | debug_trace、dependency_graph、rule_match_log                            |      否 |

---

# 9. 运行流程设计

## Step 1：接收输入

触发条件：

```text
MeetingCreated
MeetingTypeSelected
UserInterventionReceived
StageCompleted
SupervisorFailed
```

处理逻辑：

1. 读取 Meeting Type Template。
2. 读取 Meeting Instance。
3. 读取当前 Meeting State。
4. 判断是初始化规划、Stage 跳转、流程修复还是用户干预。

产物：

```yaml
flow_stage_module_input
```

失败 / 降级：

```text
如果没有 Meeting Type Template：
- 使用 generic_meeting_flow
- 标记 low_confidence_flow
```

---

## Step 2：解析当前 Meeting / Stage 状态

处理逻辑：

1. 判断当前会议是否刚开始。
2. 判断是否已有 Stage Plan。
3. 判断当前 Stage 是否完成。
4. 判断是否存在 pending error、pending intervention、pending supervisor issue。
5. 判断当前流程是否需要 patch。

产物：

```yaml
flow_context_snapshot:
  current_stage:
  completed_stages:
  pending_events:
  pending_errors:
  intervention_state:
```

失败 / 降级：

```text
如果 Stage State 缺失：
- 使用 Meeting State 中的 stage_result_ref 重建最小状态
- 标记 stage_state_reconstructed
```

---

## Step 3：生成或修正 Stage Plan

初始化时：

```text
Meeting Type Template
  + Meeting Goal
  + Constraints
  + Domain State
  → Stage Plan
```

运行中：

```text
Current Stage Result
  + Supervisor Report
  + Event
  → Next Stage Decision / Flow Patch
```

产物：

```yaml
stage_plan:
  stages:
  dependency_graph:
  execution_policy:
  completion_policy:
```

失败 / 降级：

```text
如果动态规划失败：
- 回退到 default_stage_flow
- 禁用 dynamic_stage_insertion
```

---

## Step 4：准备 Stage 执行契约

每个 Stage 执行前，本模块输出：

```yaml
stage_execution_contract:
  stage_goal:
  required_inputs:
  required_context:
  required_agents:
  required_skills:
  output_schema:
  completion_rule:
  degrade_rule:
  visibility_rule:
  state_write_rule:
```

失败 / 降级：

```text
如果 required_inputs 不完整：
- 根据 input_missing_policy 决定：
  - continue_as_partial
  - insert_clarification_stage
  - skip_optional_stage
  - terminate_if_critical
```

---

## Step 5：Controller 执行 Stage

本模块不执行 Agent，只提供执行规则。

Controller 根据契约：

1. 构建 Context Package。
2. 调用 Service Agent。
3. 调用 Participant Agent。
4. 收集 Message。
5. 形成 Stage Output。
6. 交给本模块判断完成状态。

产物：

```yaml
raw_stage_result
```

---

## Step 6：校验 Stage Result

本模块检查：

1. 输出 schema 是否满足。
2. 必填字段是否存在。
3. completion_rule 是否满足。
4. 是否需要 Supervisor Gate。
5. 是否需要 Repair。
6. 是否允许进入下一 Stage。

产物：

```yaml
stage_transition_result:
  stage_status:
  output_contract_status:
  next_stage_decision:
  degradation_status:
```

失败 / 降级：

```text
输出不合规：
- 轻微：补字段或标记 partial
- 中等：触发 repair_stage
- 严重：block 当前 Stage 或 terminate meeting
```

---

## Step 7：生成 State / Memory 写入计划

处理逻辑：

1. 判断哪些 Stage Output 进入 Stage State。
2. 判断哪些进入 Meeting State。
3. 判断哪些只是 Temporary Context。
4. 判断哪些进入 Debug Trace。
5. 判断 Final Output 后是否写 Memory。

产物：

```yaml
state_write_plan
memory_commit_plan
```

失败 / 降级：

```text
State 写入冲突：
- 生成 state_conflict_event
- 交给 State Management Agent 处理
- 当前 Stage 标记 degraded
```

---

## Step 8：发布 Event

典型事件：

```text
StageCompleted
StagePartial
StageDegraded
StageRepairRequested
StageInserted
StageSkipped
FinalStageReady
FlowTerminated
```

产物：

```yaml
events_to_emit
```

---

## Step 9：向 Controller 返回结果

Controller 根据返回结果决定：

```text
继续下一个 Stage
重跑当前 Stage
插入 Repair Stage
跳过可选 Stage
重规划后续 Stage
终止会议
```

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                | 需要增强的能力                                                       | 典型输入            | 典型输出                                             |
| ------ | ------------------------------------- | ------------------------------------------------------------- | --------------- | ------------------------------------------------ |
| 创意推进   | 生成发散、聚类、评估、收敛、输出流程                    | divergence / convergence rule、二次发散、创意去重                       | 创意、领域、目标、约束     | idea_pool、clustered_ideas、top_candidates         |
| 方案评审   | 生成理解、维度推荐、材料检查、评审、风险、建议、报告流程          | Review Lens、材料完整性、Go/No-Go 收敛                                 | 方案文本、目标、背景、限制   | review_report、risk_matrix、action_items           |
| 红队挑战会议 | 生成攻击面识别、假设挑战、漏洞挖掘、防守修复、风险排序流程         | adversarial stage、attack-defense loop、severity scoring        | 方案、系统、策略、目标     | red_team_findings、critical_risks、mitigation_plan |
| 剧情推演   | 生成上下文构建、候选剧情、监督检查、评分、收敛、输出流程          | causal chain、canon consistency、cognitive boundary             | 剧情背景、角色状态、世界状态  | selected_plot_path、state_changes、next_hooks      |
| 决策会议   | 生成问题定义、方案整理、标准构建、评估、风险、假设、共识、决策流程     | criteria weighting、tradeoff、conflict mapping                  | 决策问题、候选方案、约束    | final_decision_result、decision_trace             |
| 历史人物扮演 | 生成时间锚点、史实上下文、人物状态、扮演、监督、修复、输出流程       | timeline boundary、source reliability、era cognitive boundary   | 历史时期、人物、事件、风格约束 | roleplay_result、source_warnings、boundary_report  |
| 沙盒推演   | 生成场景、参与方引用、初始状态、规则、回合、行动、后果、状态更新、终止流程 | turn_loop、action validation、state diff、consequence evaluation | 局势、参与方、目标、规则    | final_simulation_report、turn_trace、state_diff    |
| 头脑风暴   | 生成目标解析、发散、二次发散、聚类、评估、收敛、输出流程          | idea diversity check、anti-derailment、top-N selection          | 主题、目标、限制、期望输出   | structured_ideas、final_candidates                |
| 小说人物模拟 | 生成章节上下文、人物状态、关系、认知边界、模拟、监督、修复、输出流程    | character state retrieval、relationship state、plot consistency | 小说名、章节、人物、场景    | simulation_result、character_state_delta          |
| 宣发方案评价 | 生成方案理解、标准构建、多维评价、风险合规、差异化、收敛、报告流程     | campaign criteria、brand consistency、compliance gate           | 宣发方案、目标用户、渠道、预算 | campaign_evaluation_report、optimization_plan     |

---

# 11. 需要的 Skill 设计

| Skill                              | 作用                               | 输入                                | 输出                        | 适用场景         | 可复用性 |
| ---------------------------------- | -------------------------------- | --------------------------------- | ------------------------- | ------------ | ---- |
| Stage Template Normalization Skill | 将不同会议类型的 Stage 配置统一格式            | raw_stage_template                | normalized_stage_template | 所有会议         | 高    |
| Stage Plan Generation Skill        | 根据模板生成 Stage Plan                | template、meeting_goal、constraints | stage_plan                | 所有会议         | 高    |
| Stage Dependency Analysis Skill    | 分析 Stage 前后依赖                    | stage_templates                   | dependency_graph          | 复杂流程         | 高    |
| Stage Input Contract Skill         | 定义 Stage 必须输入                    | stage_goal、state_schema           | input_contract            | 所有会议         | 高    |
| Stage Output Contract Skill        | 定义 Stage 输出 schema               | stage_type、meeting_type           | output_contract           | 所有会议         | 高    |
| Completion Rule Design Skill       | 生成完成条件                           | stage_goal、output_contract        | completion_rule           | 所有会议         | 高    |
| Degradation Rule Design Skill      | 生成 partial / degraded 策略         | input_contract、risk_level         | degrade_rule              | 所有会议         | 高    |
| Stage Mode Selection Skill         | 判断 normal / turn / branch / gate | stage_type、meeting_goal           | stage_mode                | 沙盘、圆桌、头脑风暴   | 高    |
| Context Requirement Skill          | 声明上下文需求                          | stage_input、visibility_policy     | context_requirement       | 所有会议         | 高    |
| Visibility Rule Mapping Skill      | 映射上下文可见性                         | stage、agent_type、message_scope    | visibility_rule           | 角色模拟、沙盘、历史扮演 | 高    |
| Agent Requirement Mapping Skill    | 声明需要哪些 Agent                     | stage_goal、stage_type             | agent_requirements        | 所有会议         | 高    |
| Skill Requirement Mapping Skill    | 声明需要哪些 Skill                     | stage_goal、archetype              | skill_requirements        | 所有会议         | 高    |
| Stage Transition Decision Skill    | 判断下一阶段                           | stage_result、rules、events         | next_stage_decision       | 所有会议         | 高    |
| Flow Patch Skill                   | 根据干预或异常修改流程                      | intervention、stage_plan           | flow_patch                | 用户干预、异常处理    | 高    |
| Repair Stage Planning Skill        | 生成修复 Stage 或修复指令                 | supervisor_report、stage_result    | repair_plan               | 监督失败         | 高    |
| Turn Policy Design Skill           | 定义轮次结构和停止条件                      | meeting_type、stage_goal           | turn_policy               | 沙盘、圆桌、头脑风暴   | 中高   |
| Branch Flow Planning Skill         | 设计多分支生成与收敛                       | goal、candidate_count              | branch_flow               | 剧情推演、创意推进    | 中高   |
| State Write Planning Skill         | 生成 State 写入计划                    | stage_result、state_policy         | state_write_plan          | 所有会议         | 高    |
| Memory Commit Planning Skill       | 生成 Memory 写入计划                   | final_result、memory_policy        | memory_commit_plan        | 所有会议         | 高    |
| Trace Composition Skill            | 生成流程轨迹                           | events、stage_results              | stage_trace               | 审计、回放        | 高    |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: on_meeting_created
    event: MeetingCreated
    action: generate_stage_plan

  - rule_id: on_stage_completed
    event: StageCompleted
    action: evaluate_transition

  - rule_id: on_supervisor_failed
    event: SupervisorFailed
    action: generate_repair_or_degrade_plan

  - rule_id: on_user_intervention
    event: UserInterventionReceived
    action: generate_flow_patch
```

## 12.2 Stage 选择规则

```yaml
stage_selection_rules:
  - condition: "meeting_type == decision"
    base_flow: decision_standard_flow

  - condition: "meeting_type == brainstorm and goal_unclear == true"
    insert_stage_before: divergence
    inserted_stage: goal_framing

  - condition: "meeting_type == sandbox and actors_missing == true"
    inserted_stage: actor_reference_completion

  - condition: "input_complexity == low"
    action: collapse_optional_evaluation_stages
```

## 12.3 优先级规则

```yaml
priority_rules:
  order:
    - safety_and_hard_constraints
    - cognitive_or_visibility_boundary
    - required_input_contract
    - meeting_goal_alignment
    - stage_completion_rule
    - user_intervention
    - optimization_preference
    - output_format_preference
```

## 12.4 冲突处理规则

```yaml
conflict_rules:
  - conflict: user_goal_vs_hard_constraint
    action: preserve_hard_constraint
    status: degraded

  - conflict: stage_output_vs_supervisor_report
    action: require_repair_or_mark_warning

  - conflict: memory_context_vs_current_input
    action: prefer_current_input
    log: true

  - conflict: two_stage_rules_disagree
    action: choose_higher_priority_rule
    fallback: controller_decision
```

## 12.5 降级规则

```yaml
degradation_rules:
  - condition: missing_required_input_noncritical
    action: continue_as_partial

  - condition: missing_required_input_critical
    action: insert_clarification_or_setup_stage

  - condition: agent_unavailable
    action: use_fallback_service_agent

  - condition: output_contract_failed
    action: repair_once_then_degrade

  - condition: all_candidates_invalid
    action: terminate_with_partial_result
```

## 12.6 完成判断规则

```yaml
completion_rules:
  default:
    required:
      - output_schema_valid
      - required_fields_present
      - no_blocking_error
      - state_write_plan_generated

  decision_stage:
    required:
      - decision_question_defined
      - criteria_or_default_criteria_available

  sandbox_turn_stage:
    required:
      - actions_collected_or_defaulted
      - consequences_evaluated
      - state_diff_generated
```

## 12.7 可见性规则

```yaml
visibility_rules:
  - scope: internal_only
    visible_to:
      user: false
      participant_agent: false
      service_agent: true

  - scope: stage_scope
    visible_to:
      user: false
      participant_agent: conditional
      service_agent: true

  - scope: user_visible_summary
    visible_to:
      user: true
      participant_agent: false
      service_agent: true
```

## 12.8 写入 State 规则

```yaml
state_write_rules:
  - output_type: stage_result
    target: stage_state
    mode: replace

  - output_type: final_result
    target: meeting_state
    mode: merge

  - output_type: temporary_context
    target: temporary_state
    mode: ttl

  - output_type: debug_trace
    target: debug_state
    mode: append
```

## 12.9 写入 Memory 规则

```yaml
memory_write_rules:
  - condition: final_stage_completed
    commit:
      - meeting_summary
      - final_decision_or_result
      - reusable_patterns

  - condition: stage_partial_or_failed
    commit:
      - failure_summary
    exclude:
      - raw_agent_logs
      - invalid_actions
      - temporary_candidates
```

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  - intervention_type: add_constraint
    allowed: true
    effect: patch_current_and_future_stages

  - intervention_type: change_goal
    allowed: conditional
    effect: replan_future_stages

  - intervention_type: add_participant_agent
    allowed: true
    effect: update_agent_selection_rule

  - intervention_type: change_meeting_type
    allowed: conditional
    effect: replan_from_safe_checkpoint

  - intervention_type: change_past_stage_result
    allowed: false
    effect: create_new_stage_patch_instead
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Controller 在这些时刻调用：

```text
1. Meeting 创建后
2. Meeting Type 确定后
3. 每个 Stage 执行前
4. 每个 Stage 执行后
5. Supervisor 返回阻塞问题后
6. 用户中途干预后
7. Agent 输出不合规后
8. Final Output 前
9. Meeting 终止前
```

## 13.2 Controller 给它什么输入

```yaml
controller_to_flow_module:
  meeting_instance:
  meeting_type_template:
  current_state_snapshot:
  current_stage_result:
  pending_events:
  supervisor_reports:
  user_intervention:
```

## 13.3 它返回什么结果

```yaml
flow_module_to_controller:
  stage_plan:
  stage_execution_contract:
  next_stage_decision:
  repair_plan:
  degradation_plan:
  state_write_plan:
  memory_commit_plan:
  events_to_emit:
```

## 13.4 Controller 如何解释它的结果

| 返回结果                   | Controller 行为                                |
| ---------------------- | -------------------------------------------- |
| `start_stage`          | 开始指定 Stage                                   |
| `continue_stage`       | 当前 Stage 继续执行                                |
| `skip_stage`           | 跳过可选 Stage                                   |
| `insert_stage`         | 插入 Clarification / Repair / Validation Stage |
| `repair_stage`         | 触发修复流程                                       |
| `replan_future_stages` | 重规划后续 Stage                                  |
| `terminate_meeting`    | 结束会议并输出 partial / failed report              |

## 13.5 它是否能主动触发 Event

可以，但通过 Event Queue 发布，不直接执行。

```yaml
events_to_emit:
  - StageReady
  - StageRepairRequested
  - StageDegraded
  - StageInserted
  - FlowTerminated
```

## 13.6 它是否能修改 State

不直接修改。

它只生成：

```text
state_write_plan
```

由 State Management Agent 执行。

## 13.7 它是否能影响 Stage 流程

可以。它可以建议：

```text
跳过 Stage
插入 Stage
重跑 Stage
合并 Stage
重规划后续 Stage
终止会议
```

最终执行权在 Meeting Controller。

## 13.8 它是否能终止 / 暂停 / 降级会议

它可以返回：

```yaml
controller_instructions:
  next_action: terminate_meeting
  reason: "critical_required_input_missing"
```

但真正终止由 Controller 执行。

---

# 14. 和 Memory / State 的关系

## 14.1 需要读哪些 State

| State                   | 用途                              |
| ----------------------- | ------------------------------- |
| Meeting State           | 读取目标、约束、当前状态、会议类型               |
| Stage State             | 读取已完成 Stage 的输出                 |
| Temporary State         | 读取当前 Context Package、临时候选、未确认结果 |
| Domain State            | 读取决策问题、剧情状态、沙盘状态、方案状态等          |
| User Intervention State | 判断用户是否修改目标、约束、输出格式              |
| Debug State             | 调试流程错误和规则冲突                     |

## 14.2 需要写哪些 State

本模块不直接写，但生成写入计划：

| 目标 State        | 写入内容                                         |
| --------------- | -------------------------------------------- |
| Meeting State   | stage_plan_ref、flow_status、final_stage_ref   |
| Stage State     | stage_contract、stage_status、stage_result_ref |
| Temporary State | context_requirement、candidate_flow_patch     |
| Domain State    | 仅通过 state_write_plan 间接写入                    |
| Debug State     | rule_match_log、dependency_graph、trace_ref    |

## 14.3 需要读哪些 Memory

| Memory                      | 用途                   |
| --------------------------- | -------------------- |
| Meeting Type Pattern Memory | 复用历史流程模板             |
| User Preference Memory      | 例如用户偏好快速结论、严格史实、开放发散 |
| Domain Knowledge Memory     | 补充某类会议的上下文引用         |
| Prior Meeting Summary       | 延续上次会议结论             |

## 14.4 需要写哪些 Memory

| Memory 类型             | 何时写            |
| --------------------- | -------------- |
| meeting_summary       | 会议结束           |
| final_result_summary  | Final Stage 完成 |
| reusable_flow_pattern | 某流程效果好且可复用     |
| user_preference       | 用户明确表达长期偏好     |
| failure_summary       | 流程失败或严重降级时     |

## 14.5 临时上下文

```text
Context Package
raw candidate outputs
temporary rankings
repair drafts
debug-only dependency graph
```

这些默认不进入长期 Memory。

## 14.6 长期保存内容

```text
最终结果
关键决策轨迹
用户确认的偏好
可复用流程配置
重要状态变化摘要
```

## 14.7 只作为调试记录

```text
Agent 原始调用日志
规则匹配日志
Stage retry 细节
输出 schema 校验错误
Supervisor 原始报告
```

## 14.8 可以暴露给用户

```text
当前处于哪个阶段
为什么降级
哪些信息缺失
最终采用了哪些流程
哪些分歧或风险未解决
```

---

# 15. 失败、异常和降级机制

| 异常情况              | 处理方式                                                           |      是否中断会议 | 是否标记 partial | 是否写入日志 |
| ----------------- | -------------------------------------------------------------- | ----------: | -----------: | -----: |
| 输入缺失              | 判断 critical / noncritical；非关键继续，关键插入 clarification/setup Stage |       通常不中断 |            是 |      是 |
| 输出不合规             | repair once；仍失败则 degraded                                      |         不一定 |            是 |      是 |
| 状态冲突              | 生成 StateConflictEvent，交给 State Manager 校验；必要时回滚当前 Stage        |        视严重度 |            是 |      是 |
| Agent 无响应         | 使用 fallback Service Agent 或跳过非必要 Agent                         |       通常不中断 |            是 |      是 |
| Memory 检索失败       | 使用当前输入和 State 继续，标记 memory_unavailable                         |           否 |            是 |      是 |
| 规则冲突              | 按 priority_rules 解决，无法解决交给 Controller                          |         不一定 |          视情况 |      是 |
| 超时                | 当前 Stage 标记 partial，进入下一个可执行 Stage 或终止                         | 视 Stage 关键性 |            是 |      是 |
| Supervisor 阻塞     | 触发 repair_stage；修复失败则候选拒绝或 Stage degraded                      |         不一定 |            是 |      是 |
| 用户干预冲突            | 生成 flow_patch，无法应用则记录未采纳原因                                     |           否 |          视情况 |      是 |
| 所有候选无效            | 输出 unable_to_decide / no_valid_candidate                       |        可能中断 |            是 |      是 |
| Stage 依赖缺失        | 插入补充 Stage 或跳过依赖 Stage                                         |         不一定 |            是 |      是 |
| Final Output 输入不足 | 输出 Partial Final Result，列出缺失项                                  |           否 |            是 |      是 |

---

# 16. MVP 版本设计

## 16.1 最小可用能力

MVP 只需要支持：

```text
1. 从 Meeting Type Template 读取固定 Stage 列表
2. 生成 Stage Plan
3. 每个 Stage 有：
   - stage_id
   - stage_name
   - stage_goal
   - required_inputs
   - output_schema
   - required_service_agents
   - required_skills
   - completion_rule
   - degrade_rule
4. Controller 可以按顺序执行 Stage
5. Stage 完成后记录 status
6. 支持 partial / degraded / completed 三种状态
7. 支持最终 Stage 聚合前面 Stage Output
```

## 16.2 MVP 不做哪些高级能力

```text
1. 不做复杂动态规划。
2. 不做自动 Stage 插入。
3. 不做多分支流程。
4. 不做复杂 Turn Policy。
5. 不做自动流程学习。
6. 不做可视化流程编辑器。
7. 不做复杂用户干预重规划。
8. 不做多 Supervisor Gate 编排。
```

## 16.3 最少配置

```yaml
stage_template:
  stage_id: string
  stage_name: string
  stage_goal: string
  required_inputs: list
  output_schema: object
  service_agents: list
  skills: list
  completion_rule: object
  degrade_rule: object
```

## 16.4 最少数据结构

```yaml
stage_plan:
  meeting_id: string
  stages:
    - stage_instance_id: string
      stage_template_id: string
      status: pending
```

```yaml
stage_result:
  stage_instance_id: string
  status: completed|partial|degraded|failed
  output: object
  warnings: list
```

## 16.5 最少接入模块

```text
1. Meeting Controller
2. Meeting Type Template
3. State Management Agent
4. Message System
5. Output Generator
```

Memory System 可以 MVP 后再接入。

## 16.6 MVP 成功验证

MVP 成功标准：

```text
1. 同一个 Controller 可以跑至少 3 种 Meeting Type。
2. 每种 Meeting Type 都能从固定模板生成 Stage Plan。
3. 每个 Stage 有明确输入和输出。
4. Stage Output 可以被后续 Stage 引用。
5. 输入缺失时不会系统崩溃，而是 partial。
6. 最终输出能追踪到各 Stage Result。
```

---

# 17. 完整版本设计

完整版本应支持：

## 17.1 高级配置

```text
1. Stage Archetype Library
2. Meeting Type Flow Template
3. Dynamic Stage Insertion Rule
4. Stage Collapse Rule
5. Turn Policy
6. Branch Policy
7. Repair Policy
8. Supervisor Gate Policy
9. Memory Commit Policy
10. User Intervention Policy
```

## 17.2 多会议类型适配

支持：

```text
决策型流程
评审型流程
发散型流程
对抗型流程
推演型流程
角色模拟型流程
多轮沙盘型流程
评价报告型流程
```

## 17.3 复杂策略

```text
1. 根据输入完整度裁剪流程
2. 根据监督结果插入修复 Stage
3. 根据用户干预重规划未来 Stage
4. 根据 Agent 输出质量调整回合数
5. 根据收敛程度提前结束
6. 根据风险等级强制加入 Risk Stage
```

## 17.4 监督能力

```text
1. Stage Output Contract Check
2. Goal Alignment Check
3. Context Visibility Check
4. Supervisor Gate Integration
5. Repair Loop Management
6. Degraded Result Propagation
```

## 17.5 自动纠偏能力

```text
1. Anti-Derailment 后插入 Repair Stage
2. 发散不足后插入 Secondary Divergence Stage
3. 决策分歧未解决后插入 Conflict Clarification Stage
4. 剧情冲突后插入 Consistency Repair Stage
5. 沙盘行动非法后插入 Action Adjustment Stage
```

## 17.6 可解释性

```text
1. 每个 Stage 有 reason
2. 每次跳转有 rule_match
3. 每次降级有 degradation_reason
4. 最终报告包含 decision_trace / stage_trace
```

## 17.7 可回放

```text
1. Stage Plan 可重放
2. Stage Result 可重放
3. Event Trace 可重放
4. State Diff 可重放
5. Flow Patch 可重放
```

## 17.8 可观测性

```text
1. Stage 状态监控
2. Stage 耗时
3. Agent 调用次数
4. Repair 次数
5. Partial / Degraded 比例
6. Supervisor 阻塞率
7. Memory Commit 成功率
```

## 17.9 可扩展性

```text
1. 新增 Meeting Type 只需新增 Template
2. 新增 Stage Archetype 进入 Stage Library
3. 新增 Policy 不影响 Controller
4. 新增 Supervisor 通过 Gate 配置挂载
```

---

# 18. 配置示例

下面是一个可以被工程实现参考的 YAML 配置示例。

```yaml
meeting_type_template:
  template_id: "brainstorm_v1"
  type: "brainstorm"
  display_name: "头脑风暴会议"
  version: "1.0.0"

  modules:
    flow_stage_design:
      enabled: true
      strategy: "template_first_dynamic_patch"

      policies:
        planning_policy: "static_base_flow_with_runtime_patch"
        completion_policy: "contract_based"
        degradation_policy: "partial_continue"
        repair_policy: "repair_once_then_degrade"
        context_policy: "stage_relevant_minimal_context"
        visibility_policy: "stage_scope"
        memory_policy: "final_summary_only"
        user_intervention_policy: "patch_current_or_future_stage"

      limits:
        max_stages: 12
        max_turns_per_stage: 3
        max_repair_attempts: 1
        max_dynamic_insertions: 2

      default_flow:
        flow_id: "brainstorm_default_flow"
        stages:
          - "intake"
          - "goal_framing"
          - "context_building"
          - "divergence"
          - "idea_structuring"
          - "divergence_quality_check"
          - "evaluation"
          - "convergence"
          - "final_output"
          - "memory_commit"

      stage_templates:
        - stage_template_id: "intake"
          stage_name: "输入解析阶段"
          archetype: "intake"
          mode: "normal"
          order: 1
          user_visible_name: "理解需求"

          goal: "解析用户输入，明确头脑风暴主题、目标、约束和期望输出。"

          input_contract:
            required:
              - source: "user_request.raw_text"
                field: "topic"
                missing_policy: "infer_or_mark_partial"
            optional:
              - source: "user_request.constraints"
                field: "constraints"
              - source: "user_request.expected_output"
                field: "expected_output"

          context_requirement:
            read_state:
              - "meeting_state"
            read_memory:
              - "user_preference_memory"
            visibility: "internal_only"

          agent_requirements:
            service_agents:
              - agent_role: "Input Analyzer Agent"
                required: true
              - agent_role: "Meeting Type Recommender Agent"
                required: false
            participant_agents: []

          skill_requirements:
            - "Request Parsing Skill"
            - "Goal Extraction Skill"
            - "Constraint Extraction Skill"
            - "Missing Information Detection Skill"

          output_contract:
            schema:
              intake_package:
                topic: "string|required"
                goal: "string|optional"
                constraints: "list|optional"
                missing_inputs: "list|required"
                confidence: "number|required"
                partial_flag: "boolean|required"

          completion_rule:
            required:
              - "intake_package.topic exists"
              - "intake_package.confidence >= 0.5"
            partial_allowed: true

          degrade_rule:
            - condition: "goal missing"
              action: "mark_partial"
              reason: "goal_unclear"
            - condition: "topic missing"
              action: "block_stage"
              reason: "topic_required"

          state_write_rule:
            writes:
              - target_state_layer: "stage_state"
                target_key: "intake_package"
                source: "stage_output.intake_package"
                mode: "replace"
              - target_state_layer: "meeting_state"
                target_key: "meeting_goal"
                source: "stage_output.intake_package.goal"
                mode: "merge"

        - stage_template_id: "divergence"
          stage_name: "创意发散阶段"
          archetype: "generation"
          mode: "turn_loop"
          order: 4
          user_visible_name: "生成创意"

          goal: "围绕主题生成多方向创意，避免过早收敛。"

          turn_policy:
            min_turns: 1
            max_turns: 3
            stop_conditions:
              - "idea_count >= 20"
              - "diversity_score >= 0.75"
              - "max_turns_reached"

          input_contract:
            required:
              - source: "stage_state.intake_package.topic"
                field: "topic"
              - source: "meeting_state.meeting_goal"
                field: "goal"
                missing_policy: "use_topic_as_goal"

          agent_requirements:
            service_agents:
              - agent_role: "Divergence Supervisor Agent"
                required: true
              - agent_role: "Anti-Derailment Agent"
                required: true
            participant_selector:
              strategy: "by_tags"
              required_tags:
                - "creative"
              min_agents: 1

          skill_requirements:
            - "Idea Generation Skill"
            - "Divergent Thinking Skill"
            - "Dimension Expansion Skill"

          output_contract:
            schema:
              idea_pool:
                ideas: "list|required"
                dimensions: "list|required"
                duplicate_groups: "list|optional"
                diversity_score: "number|required"
                warnings: "list|optional"

          completion_rule:
            required:
              - "idea_pool.ideas length >= 5"
              - "no blocking derailment"
            partial_allowed: true

          supervisor_gates:
            - gate_id: "anti_derailment"
              agent_role: "Anti-Derailment Agent"
              blocking_on: ["critical"]
            - gate_id: "divergence_quality"
              agent_role: "Divergence Supervisor Agent"
              blocking_on: []

          repair_rule:
            - condition: "diversity_score < 0.5"
              action: "insert_stage"
              inserted_stage_template_id: "secondary_divergence"
              reason: "divergence_insufficient"

          state_write_rule:
            writes:
              - target_state_layer: "domain_state"
                target_key: "idea_pool"
                source: "stage_output.idea_pool"
                mode: "merge"

        - stage_template_id: "convergence"
          stage_name: "创意收敛阶段"
          archetype: "convergence"
          mode: "normal"
          order: 8

          goal: "从结构化创意中选择最有价值的候选方案。"

          input_contract:
            required:
              - source: "domain_state.idea_pool"
                field: "idea_pool"
              - source: "stage_state.evaluation_result"
                field: "evaluation_result"
                missing_policy: "continue_as_partial"

          agent_requirements:
            service_agents:
              - agent_role: "Convergence Supervisor Agent"
                required: true
              - agent_role: "Output Synthesizer Agent"
                required: true

          skill_requirements:
            - "Candidate Selection Skill"
            - "Trade-off Analysis Skill"
            - "Top-N Ranking Skill"

          output_contract:
            schema:
              final_candidates:
                candidates: "list|required"
                ranking_reason: "string|required"
                rejected_ideas_summary: "list|required"
                confidence: "number|required"

          completion_rule:
            required:
              - "final_candidates.candidates length >= 1"
            partial_allowed: true

          state_write_rule:
            writes:
              - target_state_layer: "meeting_state"
                target_key: "final_candidates"
                source: "stage_output.final_candidates"
                mode: "replace"

      transition_rules:
        - from: "divergence"
          to: "idea_structuring"
          condition: "stage_status in ['completed','partial']"

        - from: "divergence"
          to: "secondary_divergence"
          condition: "diversity_score < 0.5"

        - from: "convergence"
          to: "final_output"
          condition: "final_candidates.candidates length >= 1"

      memory_commit_rules:
        - condition: "final_output.completed"
          commit:
            - source: "meeting_state.final_candidates"
              memory_type: "reusable_idea_pattern"
            - source: "final_output.summary"
              memory_type: "meeting_summary"
```

---

# 19. 工程落地建议

## 19.1 应该设计成什么

建议设计成：

```text
Runtime Component + Service
```

而不是普通 Agent。

推荐命名：

```text
FlowStageService
StagePlanService
StageRuntimePolicyEngine
```

内部可以由多个子组件组成：

```text
FlowStageService
  ├── TemplateLoader
  ├── StageNormalizer
  ├── StagePlanBuilder
  ├── DependencyAnalyzer
  ├── StageContractBuilder
  ├── TransitionResolver
  ├── DegradationPlanner
  ├── FlowPatchResolver
  ├── StateWritePlanner
  └── TraceBuilder
```

## 19.2 是否需要独立 API

需要。

建议 API：

```text
POST /flow-stage/plan
POST /flow-stage/stage-contract
POST /flow-stage/transition
POST /flow-stage/patch
POST /flow-stage/degrade
POST /flow-stage/finalize
```

## 19.3 是否需要异步执行

本模块本身大部分可以同步执行。

但这些场景适合异步：

```text
1. 大型 Stage Plan 生成
2. 多会议类型组合规划
3. 复杂依赖分析
4. 大规模回放分析
5. 可视化调试图生成
```

## 19.4 是否需要事件驱动

需要。

至少需要消费：

```text
MeetingCreated
StageStarted
StageCompleted
StageFailed
SupervisorFailed
UserInterventionReceived
StateUpdated
```

至少需要发布：

```text
FlowPlanCreated
StageReady
StageDegraded
StageRepairRequested
StageInserted
FinalStageReady
```

## 19.5 是否需要持久化

需要持久化：

```text
Stage Plan
Stage Instance Status
Stage Result Ref
Flow Patch
Stage Trace
Degradation Record
```

不建议持久化：

```text
全部原始 Agent 思考过程
全部临时候选
全部上下文包全文
```

## 19.6 是否需要日志

需要，而且要分层：

```text
product_log:
  - 当前阶段
  - 是否 partial
  - 用户可见进度

debug_log:
  - rule matched
  - dependency status
  - contract validation

audit_log:
  - Stage Plan
  - Stage Result
  - Flow Patch
  - State Diff Ref
```

## 19.7 是否需要可视化调试

完整版本非常需要。

可视化对象：

```text
1. Stage DAG
2. 当前 Stage 状态
3. Stage 输入 / 输出契约
4. Stage Result 状态
5. Flow Patch 历史
6. Degradation 传播链
7. Final Output Trace
```

## 19.8 是否适合配置化

非常适合。

应该配置化的内容：

```text
Stage 顺序
Stage 输入契约
Stage 输出契约
Stage Agent Requirement
Stage Skill Requirement
Completion Rule
Degrade Rule
Supervisor Gate
Transition Rule
Memory Commit Rule
Visibility Rule
```

不建议完全配置化的内容：

```text
Controller 的底层执行循环
State Manager 的一致性写入逻辑
Message Queue 的底层投递逻辑
```

## 19.9 和其他模块的依赖关系

```text
FlowStageService
  depends_on:
    - MeetingTypeTemplateRegistry
    - MeetingInstanceStore
    - StateSnapshotReader
    - PolicyEngine
    - EventQueue
    - MessageSystem

  produces_for:
    - MeetingController
    - ContextBuilder
    - AgentScheduler
    - StateManagementAgent
    - MemorySystem
    - OutputGenerator
```

---

# 20. 最终总结

```text
流程与Stage设计 模块的本质是：
把不同 Meeting Type 的会议目标、流程模板和运行策略，转化为可执行、可检查、可降级、可追踪的 Stage Plan。

它解决的核心问题是：
让 Multi-Agent Meeting 不再是多个 Agent 随机聊天，而是按照明确阶段、输入契约、输出契约、完成条件、监督规则和状态写入计划运行。

它最重要的输入是：
Meeting Type Template、Meeting Instance、用户目标、当前 State、Stage Result、Event、用户干预。

它最重要的输出是：
Stage Plan、Stage Execution Contract、Next Stage Decision、Flow Patch、Degradation Plan、State Write Plan、Memory Commit Plan。

它和 Controller 的关系是：
Controller 是执行器，本模块是流程设计与流程策略提供者；Controller 根据本模块返回的 Stage Plan 和 Stage Decision 调用 Agent、推进 Stage、处理异常。

它和 Memory / State 的关系是：
本模块读取 State / Memory 来判断流程上下文，但不直接写入；它生成 state_write_plan 和 memory_commit_plan，由 State Management Agent 和 Memory System 执行。

MVP 应该先实现：
固定 Stage Template、Stage Plan 生成、Stage 输入/输出契约、Stage 状态流转、partial/degraded 标记、Final Stage 聚合。

后续可以扩展：
动态 Stage 插入、Turn Mode、Branch Flow、Repair Loop、Supervisor Gate、用户干预 Patch、可视化调试、流程回放、多会议类型组合编排。
```
