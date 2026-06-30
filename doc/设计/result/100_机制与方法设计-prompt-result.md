下面先统一你提供材料中的重复、冲突和概念边界，然后给出完整模块设计。

## 0. 先统一几个概念问题

你提供的信息里有 5 类内容混在一起：

| 原始概念                              | 问题                                             | 统一后的概念                                     |
| --------------------------------- | ---------------------------------------------- | ------------------------------------------ |
| 决策会议、圆桌会议里的“轮流发言、反方优先、专家优先、收敛发言”  | 这些不是具体方法，而是控制互动秩序的机制                           | Interaction Mechanism / Speaking Mechanism |
| 创意推进里的 SCAMPER、第一性原理、痛点扩展         | 这些是创意生成方法，不是 Agent                             | Generation Method                          |
| 方案评审、宣发方案里的 Lens / AIDA / 风险合规    | 这些是评价维度或评估方法                                   | Evaluation Method / Review Lens            |
| 剧情推演、历史人物、小说人物里的 BDI / OODA / 因果链 | 这些是内部推演框架，不应直接暴露完整思维过程                         | Reasoning Method                           |
| Supervisor、控制 Agent、Skill 混杂      | Supervisor 是质量约束；Skill 是执行能力；控制 Agent 是调用者或执行器 | Policy / Skill / Service Executor 分离       |

统一后，本模块不直接“开会”，也不直接“生成最终答案”，而是为 Stage 和 Controller 提供：

```text
当前这个阶段应该使用什么机制、什么方法、什么 Lens、什么推演框架、什么监督规则、什么输出结构。
```

---

# 1. 模块一句话定义

```text
机制与方法设计 模块是一个用于为不同 Meeting Type、Stage 和 Turn 动态选择、配置、执行和约束互动机制、推理方法、评估 Lens 与生成方法的通用服务模块，它负责把“会议要怎么进行、Agent 要按什么方法工作、结果要按什么结构产出”转化为可执行的 Method Plan / Mechanism Plan / Evaluation Plan。
```

---

# 2. 模块在系统中的位置

该模块不是单一层，而是跨越三层：

| 所属层                 | 说明                                                     |
| ------------------- | ------------------------------------------------------ |
| 配置 / 策略层            | 保存 Method、Mechanism、Lens、Policy、Rule 的模板定义             |
| Runtime 控制层         | 在每个 Stage / Turn 开始前，为 Controller 生成可执行计划              |
| Agent 服务层           | 为 Service Agent 和 Participant Agent 提供方法调用约束、输入切片和输出格式 |
| 监督 / 评估层            | 指定需要启用哪些 Supervisor、Gate、Quality Check                 |
| Output / Report 支撑层 | 定义结构化结果格式、证据要求、不确定性表达方式                                |

它不是 Memory 层，也不是 Output Generator 层，但会读写与方法执行相关的 State，并向 Output Generator 提供可解释结构。

## 2.1 和系统对象的关系

| 对象                     | 关系                                                                           |
| ---------------------- | ---------------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用本模块生成 Stage Method Plan、Speaking Mechanism Plan、Evaluation Plan |
| Meeting Type Template  | Template 引用本模块中的 Method Catalog、Mechanism Catalog、Policy Set                 |
| Meeting Instance       | Instance 保存本次会议实际选择过的方法、机制、降级状态、执行轨迹                                         |
| Stage                  | 每个 Stage 可绑定默认 method_profile，也可由本模块动态选择                                     |
| Turn                   | Turn 内的发言顺序、行动顺序、同时行动、秘密行动等由 Mechanism Plan 控制                               |
| Participant Agent      | 不由本模块设计，但本模块会为其提供 method instruction、visibility scope、output schema          |
| Service Agent          | 本模块可调用或约束 Service Agent，例如 Scheduler、Risk Assessor、Consensus Builder         |
| Message System         | 本模块定义某些机制下的 message type、routing rule、visibility rule                        |
| Event Queue            | 本模块可产生 MethodSelected、MechanismPlanReady、MethodDegraded 等事件                  |
| Memory System          | 本模块读取历史方法效果、会议类型偏好、成功案例；写入方法执行摘要                                             |
| State Management Agent | 本模块不直接修改全局状态，而是提交 state_patch 请求                                             |
| Output Generator       | 本模块提供结构化中间结果、证据链、评分、风险、少数意见等输出素材                                             |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

没有这个模块，系统会出现这些问题：

| 问题         | 表现                                       |
| ---------- | ---------------------------------------- |
| 会议流程不可控    | 所有会议都变成普通聊天，没有独立评估、反方挑战、收敛、分支推演等差异       |
| Agent 输出发散 | Agent 不知道该用 SCAMPER、BDI、OODA、AIDA 还是风险矩阵 |
| 结果不可解释     | 用户只能看到结论，看不到使用了什么评价维度、什么方法、什么依据          |
| 会议类型难以复用   | 方案评审、宣发评价、决策会议都会重复定义一套类似方法               |
| 上下文污染      | 历史人物或小说人物可能使用超出认知边界的信息                   |
| 决策不可追踪     | 无法知道某个结论来自哪个 Lens、哪个策略、哪个 Stage          |
| 少数意见被压制    | 没有机制保留 dissent、risk、alternative branch   |
| 创意质量不稳定    | 头脑风暴会变成随机发散，缺少方法驱动和质量检查                  |

## 3.2 工程角度

它应该独立模块化，因为：

| 工程收益              | 说明                                                  |
| ----------------- | --------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 只负责调度，不内置所有方法和策略                         |
| 避免逻辑散落            | BDI、OODA、AIDA、SCAMPER、轮流发言不应散落在不同 Agent Prompt 中    |
| 支持配置化             | Meeting Type Template 可以通过 YAML 引用方法组合              |
| 支持多会议类型复用         | BDI 可用于历史人物、小说人物、剧情推演；风险评估可用于决策、评审、宣发               |
| 支持状态隔离            | method_trace、hidden_reasoning、public_summary 可以分开保存 |
| 支持调试回放            | 可记录每次方法选择原因、降级原因、输出 schema 校验结果                     |
| 支持扩展              | 新增一个方法只需要注册 Method Template，不需要改 Controller 主循环     |

---

# 4. 模块核心职责

| 职责           | 说明                                                          | 输入                                        | 输出                         | 触发时机                      |
| ------------ | ----------------------------------------------------------- | ----------------------------------------- | -------------------------- | ------------------------- |
| 方法目录管理       | 管理 SCAMPER、BDI、OODA、AIDA、风险矩阵等 Method Template              | Method Catalog Config                     | 可查询的 Method Registry       | 系统启动、Template 加载          |
| 机制目录管理       | 管理轮流发言、独立评估、同时行动、秘密行动、反方优先等互动机制                             | Mechanism Catalog Config                  | Mechanism Registry         | 系统启动、Template 加载          |
| 方法选择         | 根据 meeting_type、stage_goal、输入完整性、风险等级选择方法                   | Stage Context、State、Template Policy       | Method Selection Result    | Stage 开始前                 |
| 机制选择         | 选择本 Stage / Turn 的发言、行动、回应、收敛机制                             | Stage Goal、Participant Set、Conflict Map   | Mechanism Plan             | Stage / Turn 开始前          |
| 输入要求校验       | 检查方法所需输入是否满足                                                | Method Input Requirements、当前 State、Memory | valid / partial / degraded | 方法执行前                     |
| Context 切片   | 按方法和可见性规则生成 Agent Context                                   | State、Memory、Visibility Rule              | context_package            | Agent 调用前                 |
| 输出 Schema 约束 | 规定每种方法的结构化输出                                                | Method Template、Stage Output Rule         | output_schema              | Agent / Service Agent 调用前 |
| 监督规则绑定       | 为方法绑定 Supervisor / Gate / Quality Check                     | Method Template、Risk Policy               | Supervisor Plan            | 方法执行前                     |
| 方法执行编排       | 调用 Service Agent 或给 Participant Agent 注入 method instruction | Method Plan、Agent Set                     | Method Execution Result    | Stage 执行中                 |
| 结果聚合         | 聚合多 Agent、多 Lens、多分支、多轮输出                                   | Agent Messages、Method Results             | Aggregated Method Result   | Stage 结束前                 |
| 降级处理         | 输入缺失、规则冲突、超时、Agent 无响应时生成降级方案                               | Error、State、Policy                        | degraded_result            | 异常发生时                     |
| 可解释记录        | 记录方法选择原因、使用规则、输出质量、降级原因                                     | Execution Trace                           | method_trace、debug_log     | 全流程                       |

---

# 5. 模块不负责什么

```text
该模块不负责：
1. 不负责创建 Meeting Instance；这是 Meeting Controller / Meeting Manager 的职责。
2. 不负责推进 Stage 主循环；它只给 Controller 返回 Method Plan / Mechanism Plan。
3. 不负责设计具体 Participant Agent，例如 CEO、专家、历史人物、小说人物。
4. 不负责替 Participant Agent 生成完整业务发言；它只提供方法约束、上下文切片和输出 schema。
5. 不负责最终报告写作；Output Generator 负责最终呈现。
6. 不负责直接修改全局 State；它只能提交 state_patch，由 State Management Agent 应用。
7. 不负责长期记忆存储策略；Memory System 决定如何持久化。
8. 不负责所有质量判断；Judge / Supervisor 类模块执行一致性、风险、合规、时间线等检查。
9. 不负责处理底层消息投递；Message System 负责 routing、visibility、delivery。
10. 不负责 Event Queue 调度；它只能产生建议事件或待入队事件。
```

## 5.1 和关键模块边界

| 模块                     | 边界                                               |
| ---------------------- | ------------------------------------------------ |
| Meeting Controller     | Controller 决定何时调用、是否采纳、是否推进；本模块只生成机制与方法计划        |
| Participant Agent      | Agent 负责根据自身角色输出；本模块只约束“用什么方法、看什么上下文、按什么格式输出”    |
| Service Agent          | Service Agent 可执行具体分析；本模块负责选择和编排 Service Agent   |
| Memory System          | Memory 负责检索和存储；本模块负责声明需要什么记忆、写入什么摘要              |
| State Management Agent | State Agent 负责应用状态变更；本模块只生成 state_patch proposal |
| Output Generator       | Output Generator 负责最终用户可读表达；本模块提供结构化材料           |
| Supervisor             | Supervisor 负责判断是否合规；本模块负责绑定需要哪些 Supervisor       |

---

# 6. 核心概念抽象

| 概念                     | 定义                               | 作用                     | 是否入 State | 是否入 Memory | 是否用户可见     |
| ---------------------- | -------------------------------- | ---------------------- | --------- | ---------- | ---------- |
| Method                 | 一种内部处理方法，如 BDI、OODA、SCAMPER、AIDA | 约束推理、生成、评价过程           | 是         | 可选摘要       | 通常只显示名称和摘要 |
| Mechanism              | 一种互动控制机制，如轮流发言、独立评估、同时行动         | 控制 Agent 发言 / 行动顺序与可见性 | 是         | 可选         | 可见部分说明     |
| Lens                   | 一种评审维度，如目标一致性、用户价值、风险合规          | 用于方案评审、宣发评价、决策评估       | 是         | 可写入评审结果    | 用户可见       |
| Policy                 | 选择、优先级、降级、冲突处理规则                 | 决定何时选什么方法              | 是         | 否，除非复盘     | 通常不可见      |
| Rule                   | 可执行条件规则                          | 触发方法、机制、降级、监督          | 是         | 否          | 不直接可见      |
| Method Plan            | 某个 Stage 实际选中的方法执行计划             | Controller 执行依据        | 是         | 可写摘要       | 部分可见       |
| Mechanism Plan         | 某个 Turn / Stage 的发言或行动计划         | 控制互动秩序                 | 是         | 可选         | 部分可见       |
| Method Trace           | 方法执行轨迹和选择原因                      | 调试、回放、解释               | 是         | 调试型持久化     | 默认不可见      |
| Public Rationale       | 面向用户的简化解释                        | 说明结果依据，不暴露私有推理         | 是         | 可写入报告      | 可见         |
| Hidden Reasoning Trace | 内部推演结构，不展示完整推理链                  | 控制 BDI/OODA 等内部计算      | 临时 / 调试   | 默认不长期保存    | 不可见        |
| Quality Check          | 方法输出质量检查项                        | 防止空泛、越界、表面化            | 是         | 可写摘要       | 可见结论       |
| Supervisor Binding     | 当前方法需要调用哪些监督器                    | 控制一致性、认知边界、时间线、风险      | 是         | 否          | 不直接可见      |
| Degraded State         | 方法无法完整执行时的降级状态                   | 保证流程不中断或明确 partial     | 是         | 是          | 可见摘要       |
| Method Catalog         | 所有可用方法的注册表                       | 支持配置化复用                | 配置态       | 否          | 不直接可见      |
| Domain Adapter         | 不同会议类型对通用方法的适配                   | 解决共性方法在不同领域的差异         | 配置态       | 否          | 不直接可见      |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
mechanism_method_module_config:
  module_name: mechanism_method_module          # required, system generated
  enabled: true                                # required, template provided
  version: "1.0.0"                             # required, system generated

  default_visibility:
    expose_method_name_to_user: true           # optional, template provided
    expose_internal_trace_to_user: false       # required, system default
    expose_scores_to_user: true                # optional

  catalogs:
    method_catalog_refs:                       # required, template provided
      - common_reasoning_methods
      - creative_generation_methods
      - review_lens_methods
    mechanism_catalog_refs:                    # required
      - speaking_mechanisms
      - action_mechanisms
      - convergence_mechanisms
    lens_catalog_refs:                         # optional
      - product_review_lenses
      - campaign_evaluation_lenses

  selection_policies:
    method_selection_policy: stage_goal_based  # required
    mechanism_selection_policy: stage_mode_based
    lens_selection_policy: template_plus_dynamic
    conflict_policy: priority_then_merge
    degraded_policy: fallback_to_simple_method

  execution_policies:
    allow_parallel_method_execution: true
    allow_multi_lens_execution: true
    max_methods_per_stage: 3
    max_lenses_per_stage: 8
    max_mechanisms_per_stage: 2
    timeout_ms: 60000

  supervision_policies:
    required_supervisors:
      - output_schema_supervisor
    conditional_supervisors:
      - when: "domain == plot"
        supervisors: [canon_consistency_supervisor, timeline_supervisor]
      - when: "requires_cognitive_boundary == true"
        supervisors: [cognitive_boundary_supervisor]

  state_write_policy:
    write_method_plan_to_stage_state: true
    write_execution_result_to_stage_state: true
    write_summary_to_meeting_state: true
    write_hidden_trace_to_debug_log: true
    write_hidden_trace_to_memory: false

  memory_policy:
    read_prior_method_effectiveness: true
    write_method_effectiveness_summary: true
    write_user_visible_method_summary: true
```

## 7.2 Module State

```yaml
mechanism_method_module_state:
  meeting_id: string                           # required, system generated
  stage_id: string                             # required, system generated
  turn_id: string | null                       # optional

  active_method_plan:
    plan_id: string
    selected_methods:
      - method_id: string
        method_type: reasoning | generation | evaluation | review_lens
        selection_reason: string
        required_inputs_status: complete | partial | missing
        visibility: public_name_only | public_summary | internal_only

  active_mechanism_plan:
    plan_id: string
    mechanism_id: string
    mechanism_type: speaking | action | reaction | convergence | visibility
    actor_scope:
      participant_refs: [string]
      service_agent_refs: [string]
    execution_mode: sequential | parallel | simultaneous | conditional
    visibility_policy_ref: string

  active_lens_plan:
    plan_id: string
    lenses:
      - lens_id: string
        weight: number
        required: boolean
        output_schema_ref: string

  degraded_state:
    is_degraded: boolean
    degraded_level: none | minor | major | critical
    reasons: [string]
    affected_methods: [string]
    fallback_used: string | null

  trace_refs:
    method_trace_id: string | null
    debug_log_id: string | null
```

## 7.3 Module Input

```yaml
mechanism_method_module_input:
  request_id: string                           # required, system generated
  meeting_id: string                           # required
  stage_id: string                             # required
  turn_id: string | null                       # optional

  call_purpose:                                # required
    type: select_plan | validate_input | build_context | execute_method | aggregate_result | degrade
    requested_by: meeting_controller | stage_controller | service_agent

  meeting_context:
    meeting_type: string                       # required
    meeting_goal: string | null
    meeting_status: string
    domain: creative | review | decision | plot | historical | sandbox | campaign | generic

  stage_context:
    stage_type: normal | turn_mode             # required
    stage_goal: string                         # required
    stage_required_outputs: [string]
    stage_input_refs: [string]
    stage_constraints: object

  participant_context:
    participant_refs: [string]
    participant_tags: [string]
    available_service_agents: [string]

  state_refs:
    meeting_state_ref: string
    stage_state_ref: string
    world_state_ref: string | null
    character_state_refs: [string]

  memory_refs:
    retrieved_memory_refs: [string]

  incoming_messages:
    - message_id: string
      sender_ref: string
      message_type: string
      content_ref: string
```

## 7.4 Module Output

```yaml
mechanism_method_module_output:
  request_id: string
  status: success | partial | degraded | failed

  method_plan: object | null
  mechanism_plan: object | null
  lens_plan: object | null

  agent_instructions:
    - target_agent_ref: string
      instruction_type: method_instruction | output_schema_instruction | context_visibility_instruction
      content: object
      visibility: internal | agent_visible | user_visible

  supervisor_plan:
    supervisors:
      - supervisor_id: string
        trigger_stage: before_execution | during_execution | after_execution
        input_refs: [string]

  output_contract:
    schema_ref: string
    required_fields: [string]
    optional_fields: [string]
    validation_policy: strict | tolerant

  state_patch_proposal:
    patch_id: string
    target_state: stage_state | meeting_state | debug_state
    patch: object

  events_to_emit:
    - event_type: string
      payload: object

  user_visible_summary:
    method_used: [string]
    rationale: string
    limitations: [string]
```

## 7.5 Module Event

```yaml
module_event:
  event_id: string
  event_type:
    - MethodPlanRequested
    - MethodSelected
    - MechanismSelected
    - LensSelected
    - MethodInputMissing
    - MethodExecutionStarted
    - MethodExecutionCompleted
    - MethodExecutionDegraded
    - MethodOutputInvalid
    - MethodTraceRecorded
  source_module: mechanism_method_module
  meeting_id: string
  stage_id: string
  turn_id: string | null
  payload: object
  visibility: internal | debug | user_visible_summary
  created_at: datetime
```

## 7.6 Module Message

```yaml
module_message:
  message_id: string
  message_type:
    - method_instruction_message
    - mechanism_instruction_message
    - lens_execution_request
    - supervisor_binding_message
    - output_schema_constraint_message
    - method_result_message
    - degraded_notice_message

  sender: mechanism_method_module
  receiver:
    type: controller | service_agent | participant_agent | supervisor | output_generator
    ref: string

  content:
    method_id: string | null
    mechanism_id: string | null
    instruction: object
    required_output_schema: object | null

  visibility:
    agent_visible: boolean
    user_visible: boolean
    memory_writable: boolean
```

## 7.7 Module Result

```yaml
module_result:
  result_id: string
  meeting_id: string
  stage_id: string

  selected:
    methods: [string]
    mechanisms: [string]
    lenses: [string]

  execution_summary:
    completed_methods: [string]
    skipped_methods: [string]
    failed_methods: [string]
    fallback_methods: [string]

  aggregated_outputs:
    evaluations: [object]
    generated_ideas: [object]
    reasoning_summaries: [object]
    action_plans: [object]
    risk_items: [object]
    dissent_items: [object]

  public_explanation:
    method_summary: string
    evidence_summary: string
    uncertainty: string
    limitations: [string]

  internal_trace_ref: string | null
```

## 7.8 Module Error / Degraded State

```yaml
module_error:
  error_id: string
  error_type:
    - input_missing
    - method_not_found
    - mechanism_not_applicable
    - output_schema_invalid
    - supervisor_failed
    - memory_unavailable
    - state_conflict
    - timeout
    - agent_no_response
    - rule_conflict

  severity: low | medium | high | critical
  recoverable: boolean
  fallback_action:
    type: use_default_method | skip_optional_lens | simplify_mechanism | mark_partial | terminate_stage
    target: string

  degraded_state_patch:
    is_degraded: true
    degraded_level: minor | major | critical
    reason: string
```

---

# 8. 输入与输出设计

## 8.1 输入

| 输入来源                | 输入内容                                                                 | 用途                 |
| ------------------- | -------------------------------------------------------------------- | ------------------ |
| 用户输入                | 议题、方案、剧情点、目标、约束、候选方案、背景材料                                            | 作为方法选择和 Lens 选择的基础 |
| Meeting Template 输入 | 默认方法、默认机制、适用会议类型、禁用方法、输出结构                                           | 规定该会议类型的默认能力       |
| Meeting Instance 输入 | 本次会议目标、参与者、已选配置、用户覆盖参数                                               | 实例级适配              |
| Stage 输入            | Stage Goal、Stage Type、required_output、completion_rule                | 决定当前阶段用什么方法        |
| Agent Message 输入    | Agent 发言、评分、行动、反对意见、风险项                                              | 聚合、触发冲突机制、触发收敛     |
| Memory 输入           | 历史会议方法效果、相似案例、用户偏好、领域知识                                              | 辅助方法选择和上下文构建       |
| State 输入            | Meeting State、Stage State、World State、Character State、Conflict State | 约束方法是否可用           |
| Event 输入            | ConflictDetected、RiskHigh、StageStarted、TurnStarted、InputMissing      | 触发动态选择、降级或监督       |

## 8.2 输出

| 输出对象               | 输出内容                                                                      |
| ------------------ | ------------------------------------------------------------------------- |
| 给 Controller       | Method Plan、Mechanism Plan、Lens Plan、Supervisor Plan、State Patch Proposal |
| 给 Stage            | Stage Method Binding、Stage Output Contract、Completion Support             |
| 给 Agent            | method_instruction、context_package、output_schema、visibility_constraints   |
| 给 Memory           | method_execution_summary、method_effectiveness、public_explanation          |
| 给 Output Generator | 结构化结果、评分、证据、风险、少数意见、限制说明                                                  |
| 给用户可见              | 使用了哪些方法、关键依据、评价维度、结论限制                                                    |
| 仅系统内部              | hidden_trace、selection_policy_result、debug_log、完整内部推演结构                   |

---

# 9. 运行流程设计

## Step 1：接收调用请求

**触发条件：**

* StageStarted
* TurnStarted
* Controller 请求选择方法
* 输入发生变化
* 发现冲突 / 高风险 / 输出不合规

**处理逻辑：**

* 读取 meeting_type、stage_goal、stage_type、available_agents、state_refs。
* 判断本次调用目的：选择、执行、校验、聚合或降级。

**产物：**

```yaml
module_input_normalized:
  meeting_type:
  stage_goal:
  candidate_methods:
  candidate_mechanisms:
  candidate_lenses:
```

**失败 / 降级：**

* 缺少 stage_goal：使用 Meeting Template 默认 Stage Goal，并标记 partial。
* 缺少 meeting_type：回退 generic_meeting_method_profile。

---

## Step 2：解析当前 Meeting / Stage 状态

**触发条件：**

* 输入规范化完成。

**处理逻辑：**

* 读取 Stage 当前目标。
* 读取已执行方法，避免重复。
* 读取 Conflict State、Risk State、Dissent State。
* 读取可见性约束，尤其是小说、历史、沙盒类会议。

**产物：**

```yaml
stage_method_context:
  current_phase:
  unresolved_conflicts:
  risk_level:
  available_information_scope:
  output_need:
```

**失败 / 降级：**

* State 读取失败：仅使用当前用户输入和 Template 默认配置，标记 degraded。
* Memory 读取失败：不阻断会议，只标记 memory_unavailable。

---

## Step 3：选择 Method / Mechanism / Lens

**触发条件：**

* Stage Context 已解析。

**处理逻辑：**

* 根据 meeting_type 过滤方法。
* 根据 stage_goal 选择 method_type。
* 根据输入完整性过滤不可执行方法。
* 根据风险等级添加 supervisor。
* 根据 Stage Mode 选择 speaking/action mechanism。

**产物：**

```yaml
method_selection_result:
  selected_methods:
  selected_mechanisms:
  selected_lenses:
  rejected_candidates:
  selection_reason:
```

**失败 / 降级：**

* 无可用方法：回退 simple_structured_discussion。
* Lens 过多：按 required、risk、template_weight 排序裁剪。
* 机制冲突：按 priority_rule 选择主机制，其他作为子机制。

---

## Step 4：生成可执行计划

**触发条件：**

* 方法选择完成。

**处理逻辑：**

* 生成 Method Plan。
* 生成 Agent Instruction。
* 生成 Output Contract。
* 绑定 Supervisor。
* 生成 Visibility Rule。
* 生成 State Write Rule。

**产物：**

```yaml
stage_execution_plan:
  method_plan:
  mechanism_plan:
  lens_plan:
  agent_instructions:
  supervisor_plan:
  output_contract:
```

**失败 / 降级：**

* Output Schema 缺失：使用 method 默认 schema。
* Supervisor 不可用：执行方法但标记 supervision_degraded。

---

## Step 5：执行方法或下发方法约束

**触发条件：**

* Controller 采纳 Method Plan。

**处理逻辑：**

* 对 Service Agent：发出 lens_execution_request 或 method_execution_request。
* 对 Participant Agent：注入 method_instruction、context_package、output_schema。
* 对 Message System：设置 routing 和 visibility。
* 对 Event Queue：提交执行开始事件。

**产物：**

```yaml
method_execution_started:
  agent_calls:
  service_calls:
  message_constraints:
```

**失败 / 降级：**

* Agent 无响应：按 Agent response policy 处理，可跳过或补空。
* 并行执行失败：保留成功部分，标记 partial。

---

## Step 6：聚合和校验结果

**触发条件：**

* Agent / Service Agent 返回结果。

**处理逻辑：**

* 按 method_id 聚合。
* 按 lens_id 聚合评分。
* 检查 schema。
* 检查 evidence。
* 调用 Supervisor 检查认知边界、时间线、风险、合规。
* 生成 public_rationale。

**产物：**

```yaml
aggregated_method_result:
  scores:
  risks:
  conflicts:
  candidate_outputs:
  public_summary:
  internal_trace_ref:
```

**失败 / 降级：**

* 输出不合规：尝试 schema repair；失败则保留 raw summary 并标记 degraded。
* Supervisor 失败：不直接通过，交给 Controller 决定重跑、降级或进入修复 Stage。

---

## Step 7：写入 State / Memory，并返回 Controller

**触发条件：**

* 聚合完成。

**处理逻辑：**

* 写入 Stage State：method_plan、method_result、degraded_state。
* 写入 Meeting State：方法摘要、关键风险、未解决问题。
* 写入 Memory：仅写可复用摘要，不写完整隐藏推理。
* 返回 Controller。

**产物：**

```yaml
module_result:
  status:
  method_result:
  state_patch_proposal:
  memory_write_proposal:
  events_to_emit:
```

**失败 / 降级：**

* State 写入冲突：提交 conflict_patch，由 State Management Agent 处理。
* Memory 写入失败：不阻断 Stage，但写 debug log。

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                   | 需要增强的能力                   | 典型输入                                  | 典型输出                                            |
| ------ | ---------------------------------------- | ------------------------- | ------------------------------------- | ----------------------------------------------- |
| 创意推进   | 选择 SCAMPER、第一性原理、痛点扩展、类比迁移、反向创意等生成方法     | 创意生成、发散控制、新颖性检查、可行性初筛     | base_idea、target_user、constraints     | idea_variants、opportunity_directions、mvp_plan   |
| 方案评审   | 选择目标一致性、用户价值、技术可行性、风险、成本、指标等 Review Lens | 多 Lens 评分、证据映射、风险矩阵、行动项生成 | proposal、goal、constraints、resources   | review_report、risk_items、score_matrix           |
| 红队挑战会议 | 选择反方优先、漏洞挖掘、攻击面分析、假设挑战、失败路径推演            | 强反方机制、风险升级、缓解方案强制生成       | target_plan、assumptions、risk_scope    | challenge_report、failure_modes、mitigations      |
| 剧情推演   | 选择单线因果、多分支、角色行为、冲突升级、世界状态、剧情修复           | 因果链、时间线、设定一致性、分支质量控制      | plot_state、characters、world_rules     | plot_branches、causal_chain、repair_plan          |
| 决策会议   | 选择独立评估、静默打分、反方优先、专家优先、收敛式发言              | 评分隔离、标准统一、少数意见保留、决策解释     | options、criteria、constraints          | decision_matrix、recommendation、dissent          |
| 历史人物扮演 | 选择 BDI、OODA、利益-风险-行动、时代价值观、架空分支          | 认知边界、时代概念转译、史实一致性         | figure_state、time_anchor、known_events | likely_position、historical_response、uncertainty |
| 沙盒推演   | 选择轮流行动、同时行动、先手权、反应行动、秘密行动、自动事件           | 可见性控制、行动封存、冲突解析、状态变更      | actors、world_state、turn_rules         | action_bundle、reaction_plan、state_effects       |
| 头脑风暴   | 选择自由抢答、轮流发散、类比迁移、反向创意、组合机制               | 发散控制、重复检测、新颖性评分、收敛机制      | topic、constraints、idea_count          | idea_pool、clustered_ideas、shortlist             |
| 小说人物模拟 | 选择 BDI、OODA、动机-冲突-选择、关系驱动、压力-反应-后果       | 人物状态约束、关系状态更新、原著一致性       | character_state、scene、relationship    | likely_action、relationship_delta、plot_impact    |
| 宣发方案评价 | 选择 AIDA、漏斗、品牌一致性、用户匹配、创意质量、合规、竞品差异       | 多维评价、品牌风险、转化路径、舆情风险       | campaign、audience、brand、channel       | campaign_score、weak_points、optimization_actions |

---

# 11. 需要的 Skill 设计

| Skill                         | 作用                   | 输入                                    | 输出                           | 适用场景          | 可复用性 |
| ----------------------------- | -------------------- | ------------------------------------- | ---------------------------- | ------------- | ---- |
| Method Selection Skill        | 根据会议类型和 Stage 目标选择方法 | meeting_type、stage_goal、state         | selected_methods             | 所有会议          | 高    |
| Mechanism Selection Skill     | 选择发言 / 行动 / 收敛机制     | stage_type、participants、risk、conflict | mechanism_plan               | 圆桌、决策、沙盒、头脑风暴 | 高    |
| Input Requirement Check Skill | 校验方法输入是否完整           | method_requirements、state、memory      | complete / partial / missing | 所有会议          | 高    |
| Context Slicing Skill         | 按方法和可见性切上下文          | state、memory、visibility_rule          | context_package              | 历史、小说、沙盒、决策   | 高    |
| Output Schema Binding Skill   | 绑定输出结构               | method_template、stage_output_rule     | output_contract              | 所有会议          | 高    |
| Independent Evaluation Skill  | 防止从众，独立评分            | options、criteria、context              | individual_evaluations       | 决策、评审         | 高    |
| Silent Scoring Skill          | 静默打分后讨论              | options、criteria                      | scores + explanations        | 决策、评审         | 高    |
| Devil’s Advocate Skill        | 反方挑战                 | proposal、assumptions                  | objections、failure_modes     | 红队、决策、评审      | 高    |
| Consensus Extraction Skill    | 提取共识和分歧              | messages、scores、risks                 | consensus、dissent            | 决策、圆桌         | 高    |
| Dissent Preservation Skill    | 保留少数意见               | conflict_items、minority_views         | dissent_record               | 决策、评审         | 高    |
| Causal Chain Analysis Skill   | 构建因果链                | events、state、constraints              | causal_chain                 | 剧情、历史、沙盒      | 高    |
| Branch Generation Skill       | 生成多个分支               | current_state、branch_constraints      | branches                     | 剧情、沙盒、创意      | 中高   |
| BDI Reasoning Skill           | 基于信念、欲望、意图推演行动       | belief、desire、constraints             | likely_action                | 历史、小说、剧情      | 高    |
| OODA Reasoning Skill          | 高压或战术决策推演            | observable_scene、pressure、options     | chosen_action                | 历史、小说、沙盒      | 高    |
| Cognitive Boundary Skill      | 检查角色是否使用越界信息         | character_known_info、output           | boundary_report              | 历史、小说、剧情      | 高    |
| SCAMPER Generation Skill      | 对已有创意做变体             | base_idea                             | idea_variants                | 创意推进、头脑风暴     | 中    |
| First Principles Skill        | 回到问题本质重构方案           | problem、user、constraints              | rebuilt_directions           | 创意、产品、创业      | 中高   |
| Pain Point Expansion Skill    | 分析用户痛点和机会            | target_user、scenario                  | pain_map、opportunities       | 创意、方案评审       | 高    |
| AIDA Evaluation Skill         | 评价传播链路               | campaign_material、audience            | aida_score                   | 宣发评价          | 中    |
| Funnel Evaluation Skill       | 评价转化漏斗               | campaign、metrics                      | funnel_report                | 宣发、增长方案       | 中高   |
| Review Lens Execution Skill   | 执行方案评审 Lens          | proposal、lens_config                  | lens_result                  | 方案评审、决策       | 高    |
| Risk Assessment Skill         | 识别风险和缓解措施            | plan、constraints、assumptions          | risk_matrix                  | 全部正式会议        | 高    |
| Visibility Control Skill      | 控制信息可见范围             | actor_visibility、hidden_state         | visible_context              | 沙盒、小说、历史      | 高    |
| Action Validation Skill       | 校验行动合法性              | action、state、rules                    | valid / invalid              | 沙盒、剧情、小说      | 高    |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: on_stage_started
    when:
      event_type: StageStarted
    action:
      call_module: select_plan

  - rule_id: on_turn_started
    when:
      event_type: TurnStarted
      stage_type: turn_mode
    action:
      call_module: select_mechanism

  - rule_id: on_conflict_detected
    when:
      event_type: ConflictDetected
    action:
      prefer_mechanisms:
        - alternating_conflict_turns
        - clarification_round

  - rule_id: on_high_risk_detected
    when:
      risk_level: high
    action:
      add_methods:
        - risk_assessment
        - devil_advocate
      add_supervisors:
        - risk_supervisor
```

## 12.2 选择规则

```yaml
selection_rules:
  method_selection:
    priority:
      - stage_explicit_config
      - meeting_type_default
      - stage_goal_match
      - input_completeness
      - risk_requirement
      - historical_effectiveness

  mechanism_selection:
    priority:
      - stage_mode_required
      - visibility_constraint
      - conflict_state
      - fairness_requirement
      - convergence_need
```

## 12.3 优先级规则

```yaml
priority_rules:
  method_priority:
    mandatory_lens_over_optional_lens: true
    risk_methods_override_creative_methods_when_high_risk: true
    cognitive_boundary_methods_override_generation_methods: true

  mechanism_priority:
    secret_action_over_public_discussion: true
    simultaneous_action_over_turn_taking_when_hidden_information_required: true
    convergence_over_free_speaking_when_stage_is_final: true
```

## 12.4 冲突处理规则

```yaml
conflict_resolution_rules:
  - conflict_type: method_conflict
    example: [free_brainstorming, strict_scoring]
    resolution: split_into_substeps

  - conflict_type: visibility_conflict
    example: [secret_action, public_output]
    resolution: preserve_hidden_trace_and_output_public_effect_only

  - conflict_type: lens_overlap
    example: [success_criteria_review, metrics_review]
    resolution: merge_outputs_keep_separate_scores
```

## 12.5 降级规则

```yaml
degraded_rules:
  - condition: required_input_missing
    action:
      mark_partial: true
      fallback_method: simple_structured_analysis

  - condition: method_execution_timeout
    action:
      keep_completed_results: true
      skip_optional_methods: true
      mark_degraded: true

  - condition: supervisor_unavailable
    action:
      continue_with_warning: true
      mark_supervision_degraded: true
```

## 12.6 完成判断规则

```yaml
completion_rules:
  method_execution_complete:
    required:
      - all_required_methods_completed_or_degraded
      - output_schema_valid_or_repaired
      - required_supervisors_completed_or_degraded

  stage_support_complete:
    required:
      - method_result_available
      - public_summary_available
      - unresolved_risks_recorded
```

## 12.7 可见性规则

```yaml
visibility_rules:
  hidden_reasoning:
    user_visible: false
    memory_writable: false
    debug_log_writable: true

  method_name:
    user_visible: true
    condition: expose_method_name_to_user == true

  secret_action:
    user_visible: false
    agent_visible: only_if_actor_has_visibility

  evaluation_lens_result:
    user_visible: true
    unless: lens_result_is_internal_only
```

## 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  write:
    - method_effectiveness_summary
    - final_public_method_summary
    - reusable_lens_result
    - unresolved_risk_summary

  do_not_write:
    - complete_hidden_reasoning_trace
    - private_character_reasoning
    - invalid_action
    - dropped_message
```

## 12.9 写入 State 规则

```yaml
state_write_rules:
  stage_state:
    - active_method_plan
    - active_mechanism_plan
    - method_execution_result
    - degraded_state

  meeting_state:
    - selected_method_history
    - major_risk_summary
    - unresolved_conflict_refs
    - final_method_summary

  debug_state:
    - selection_trace
    - schema_validation_log
    - fallback_reason
```

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  allowed:
    - override_method_preference_before_stage
    - request_more_branches
    - request_more_strict_review
    - request_public_explanation

  restricted:
    - expose_hidden_reasoning_trace
    - force_character_to_use_unavailable_knowledge
    - bypass_required_safety_supervisor

  runtime_effect:
    user_override_creates_event: UserMethodPreferenceChanged
    controller_must_reselect_plan: true
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

| 时机          | 调用目的                                      |
| ----------- | ----------------------------------------- |
| Meeting 创建后 | 根据 Meeting Type Template 初始化可用方法和机制       |
| Stage 开始前   | 选择当前 Stage 的 Method Plan / Mechanism Plan |
| Turn 开始前    | 选择 Turn 内发言或行动机制                          |
| Agent 调用前   | 生成 method_instruction 和 context_package   |
| Agent 返回后   | 聚合结果并校验 output schema                     |
| 发现冲突 / 风险时  | 动态添加反方、风险评估、冲突澄清机制                        |
| Stage 结束前   | 生成 method_result 和 public_rationale       |
| 发生异常时       | 生成降级方案                                    |

## 13.2 Controller 给它什么输入

```yaml
controller_to_module:
  meeting_type:
  meeting_goal:
  stage_goal:
  stage_type:
  participant_refs:
  service_agent_refs:
  state_refs:
  memory_refs:
  incoming_messages:
  template_method_config:
  runtime_constraints:
```

## 13.3 它返回什么结果

```yaml
module_to_controller:
  status:
  method_plan:
  mechanism_plan:
  lens_plan:
  supervisor_plan:
  agent_instructions:
  output_contract:
  state_patch_proposal:
  events_to_emit:
  degraded_state:
```

## 13.4 Controller 如何解释它的结果

| 模块返回                 | Controller 行为                                  |
| -------------------- | ---------------------------------------------- |
| success              | 按计划执行 Stage                                    |
| partial              | 继续执行，但在 Stage State 标记 partial                 |
| degraded             | 执行 fallback，并在最终输出说明限制                         |
| failed               | 根据 Stage failure policy 决定终止 Stage 或终止 Meeting |
| events_to_emit       | Controller 审核后写入 Event Queue                   |
| state_patch_proposal | 交给 State Management Agent 应用                   |
| supervisor_plan      | 调用对应 Supervisor                                |

## 13.5 它是否能主动触发 Event

可以生成事件建议，但不直接控制 Event Queue。

```text
本模块可以提出 events_to_emit，但最终入队由 Controller 决定。
```

## 13.6 它是否能修改 State

不能直接修改全局 State。

```text
本模块只能生成 state_patch_proposal，由 State Management Agent 校验并写入。
```

## 13.7 它是否能影响 Stage 流程

可以影响：

1. Stage 使用什么方法。
2. 是否需要额外 Turn。
3. 是否进入冲突澄清。
4. 是否进入收敛。
5. 是否标记 partial / degraded。
6. 是否要求 Supervisor 复核。

但最终流程控制权仍在 Controller。

## 13.8 它是否能终止 / 暂停 / 降级会议

| 动作       | 权限                                  |
| -------- | ----------------------------------- |
| 终止会议     | 不能直接终止，只能建议                         |
| 暂停会议     | 不能直接暂停，只能触发 pause_requested         |
| 降级会议     | 可以返回 degraded_state，由 Controller 采纳 |
| 终止 Stage | 可以建议 terminate_stage                |
| 跳过方法     | 可以在本模块内部跳过 optional method          |

---

# 14. 和 Memory / State 的关系

## 14.1 需要读取的 State

| State            | 读取内容                              |
| ---------------- | --------------------------------- |
| Meeting State    | meeting_type、goal、当前阶段、历史方法选择     |
| Stage State      | stage_goal、输入完整性、已执行输出、partial 状态 |
| Turn State       | 当前轮次、发言顺序、行动窗口                    |
| Agent State      | Agent 可用性、标签、能力、上下文权限             |
| Conflict State   | 当前冲突、分歧双方、conflict_id             |
| Risk State       | 当前风险等级、风险类别                       |
| World State      | 沙盒、剧情、历史、小说中的世界规则                 |
| Character State  | 历史人物 / 小说人物的认知、目标、关系、状态           |
| Visibility State | 秘密行动、可见信息、隐藏信息                    |

## 14.2 需要写入的 State

| State          | 写入内容                                                      |
| -------------- | --------------------------------------------------------- |
| Stage State    | active_method_plan、mechanism_plan、lens_plan、method_result |
| Meeting State  | selected_method_history、risk_summary、dissent_summary      |
| Turn State     | turn_mechanism、speaker_order、action_window                |
| Debug State    | selection_trace、fallback_reason、schema_error              |
| Degraded State | partial/degraded 标记、影响范围、原因                               |

## 14.3 需要读取的 Memory

| Memory                      | 用途                  |
| --------------------------- | ------------------- |
| Meeting Type Memory         | 某类会议过去常用方法和效果       |
| Method Effectiveness Memory | 哪些方法在相似任务中表现好       |
| Domain Memory               | 领域知识、历史设定、品牌设定、产品背景 |
| User Preference Memory      | 用户偏好严格评审、更多分支、少建议等  |
| Prior Stage Output Memory   | 前面阶段的结论、风险、候选方案     |

## 14.4 需要写入的 Memory

| 内容                | 是否长期保存     |
| ----------------- | ---------- |
| 方法使用摘要            | 是          |
| 方法效果评分            | 是          |
| 最终用户可见方法说明        | 是          |
| 关键风险和未解决问题        | 是          |
| 完整隐藏推理 trace      | 默认否        |
| Debug log         | 可按系统策略短期保存 |
| 无效 Action / 被丢弃消息 | 否          |

## 14.5 临时上下文、长期保存、调试记录、用户可见

| 类型    | 内容                                                               |
| ----- | ---------------------------------------------------------------- |
| 临时上下文 | method_instruction、agent_context_package、hidden_reasoning_buffer |
| 长期保存  | method_summary、lens_result、risk_summary、decision_basis           |
| 调试记录  | selection_trace、schema_validation_error、fallback_reason          |
| 用户可见  | 方法名称、评价维度、评分、依据摘要、不确定性、限制说明                                      |

---

# 15. 失败、异常和降级机制

| 异常情况           | 处理方式                                                                    | 是否中断会议      | 是否标记 partial | 是否写入日志 |
| -------------- | ----------------------------------------------------------------------- | ----------- | ------------ | ------ |
| 输入缺失           | 检查是否为 required；required 缺失则使用 fallback_method 或请求 Controller 标记 partial | 通常不中断       | 是            | 是      |
| 输出不合规          | 尝试 schema repair；失败则保留摘要并降级                                             | 不一定         | 是            | 是      |
| 状态冲突           | 生成 state_conflict_report，交给 State Management Agent                      | 严重时暂停 Stage | 是            | 是      |
| Agent 无响应      | 跳过 optional Agent；required Agent 缺失则使用 Service Agent 补充或标记 degraded     | 通常不中断       | 是            | 是      |
| Memory 检索失败    | 使用当前 State 和 Template 默认配置                                              | 否           | 可选           | 是      |
| 规则冲突           | 按 priority_rule 解决；无法解决则回退默认方法                                          | 否           | 是            | 是      |
| 超时             | 保留已完成方法，跳过 optional 方法                                                  | 否           | 是            | 是      |
| Method 不存在     | 回退 simple_structured_analysis                                           | 否           | 是            | 是      |
| Supervisor 不可用 | 执行但标记 supervision_degraded；高风险场景可建议暂停                                   | 视风险         | 是            | 是      |
| 机制不适用          | 选择 fallback mechanism，例如轮流发言或简单结构化讨论                                    | 否           | 可选           | 是      |
| 隐藏信息泄露风险       | 阻断输出，触发 visibility repair                                               | 可能暂停 Stage  | 是            | 是      |

---

# 16. MVP 版本设计

## 16.1 最小可用能力

MVP 只需要实现：

1. Method Catalog 注册。
2. Mechanism Catalog 注册。
3. Stage 级方法选择。
4. Stage 级机制选择。
5. 输入完整性检查。
6. Agent Instruction 生成。
7. Output Schema 绑定。
8. 简单降级机制。
9. Stage State 写入。
10. 用户可见 method_summary。

## 16.2 MVP 不做哪些高级能力

```text
MVP 不做：
1. 不做复杂多方法自动组合。
2. 不做历史方法效果学习。
3. 不做自动方法评分。
4. 不做复杂 Supervisor 编排。
5. 不做完整回放可视化。
6. 不做多层隐藏信息推演。
7. 不做复杂冲突动态重规划。
8. 不做跨会议类型自动迁移学习。
```

## 16.3 最少配置

```yaml
minimum_config:
  enabled: true
  default_method: simple_structured_analysis
  default_mechanism: turn_taking
  fallback_method: simple_summary
  expose_method_name_to_user: true
```

## 16.4 最少数据结构

```yaml
minimum_state:
  active_method_id: string
  active_mechanism_id: string
  method_result: object
  degraded:
    is_degraded: boolean
    reason: string | null
```

## 16.5 最少接入模块

| 模块                 | 是否必须 |
| ------------------ | ---- |
| Meeting Controller | 必须   |
| Stage State        | 必须   |
| Message System     | 必须   |
| Agent Runtime      | 必须   |
| Memory System      | 可选   |
| Supervisor         | 可选   |
| Output Generator   | 必须   |

## 16.6 MVP 成功标准

```text
MVP 成功标准：
1. 不同 Meeting Type 能选择不同默认方法。
2. 同一 Stage 能生成明确 Method Plan。
3. Agent 输出能被结构化约束。
4. 输入不足时能标记 partial，而不是静默失败。
5. 最终输出能说明使用了什么方法和有什么限制。
6. Controller 不需要硬编码 SCAMPER、BDI、OODA、AIDA 等方法逻辑。
```

---

# 17. 完整版本设计

完整版本应具备：

## 17.1 高级配置

* 多方法组合。
* 多 Lens 权重。
* Stage 级覆盖。
* Instance 级覆盖。
* 用户干预覆盖。
* Method 黑白名单。
* 风险场景强制方法。

## 17.2 多会议类型适配

* 创意类使用 Generation Method。
* 评审类使用 Review Lens。
* 决策类使用 Evaluation + Speaking Mechanism。
* 推演类使用 Reasoning Method + Consistency Gate。
* 沙盒类使用 Action Mechanism + Visibility Control。
* 历史 / 小说类使用 Cognitive Boundary + BDI/OODA。

## 17.3 复杂策略

* 方法冲突自动拆分子阶段。
* 高风险自动插入 Red Team Round。
* 分歧过大自动进入 Conflict Clarification。
* 过早收敛自动触发 Dissent Preservation。
* 创意重复自动触发 Analogy Transfer 或 Reverse Creativity。

## 17.4 监督能力

* Output Schema Supervisor。
* Risk Supervisor。
* Cognitive Boundary Supervisor。
* Timeline Supervisor。
* Canon Consistency Supervisor。
* Brand Safety Supervisor。
* Evidence Quality Supervisor。

## 17.5 自动纠偏能力

* 输出缺字段自动修复。
* 方法不适配自动换方法。
* Lens 过多自动裁剪。
* 信息越界自动重建 Context。
* 发散失控自动切换收敛机制。

## 17.6 可解释性

* 方法选择理由。
* Lens 权重。
* 评分依据。
* 风险来源。
* 降级原因。
* 少数意见保留。

## 17.7 可回放

* 记录 MethodSelected。
* 记录 MechanismSelected。
* 记录 Agent Instruction。
* 记录 Schema Validation。
* 记录 Degraded Decision。
* 支持按 Stage 回放方法执行。

## 17.8 可观测性

* 每个方法耗时。
* 成功 / 失败率。
* 输出合规率。
* Supervisor 拦截率。
* 降级率。
* 用户覆盖率。

## 17.9 可扩展性

* 新增 Method Template。
* 新增 Lens。
* 新增 Mechanism。
* 新增 Policy。
* 新增 Domain Adapter。
* 新增 Supervisor Binding。

---

# 18. 配置示例

下面示例展示 Meeting Type Template 如何引用本模块。

```yaml
meeting_type_template:
  type: decision_meeting
  version: "1.0.0"
  display_name: 决策会议

  modules:
    mechanism_method_module:
      enabled: true
      version: "1.0.0"

      catalogs:
        method_catalog_refs:
          - common_reasoning_methods
          - decision_evaluation_methods
          - risk_analysis_methods
        mechanism_catalog_refs:
          - speaking_mechanisms
          - convergence_mechanisms
        lens_catalog_refs:
          - decision_review_lenses

      defaults:
        default_method: weighted_option_evaluation
        default_mechanism: silent_scoring_then_discussion
        fallback_method: simple_structured_decision
        fallback_mechanism: turn_taking

      stage_bindings:
        - stage_id: option_understanding
          methods:
            - method_id: criteria_normalization
              required: true
          mechanisms:
            - mechanism_id: round_robin
              required: true
          output_contract:
            schema_ref: option_understanding_output

        - stage_id: independent_evaluation
          methods:
            - method_id: independent_evaluation
              required: true
            - method_id: silent_scoring
              required: true
          mechanisms:
            - mechanism_id: independent_private_response
              required: true
          supervisors:
            - output_schema_supervisor
          output_contract:
            schema_ref: individual_evaluation_message

        - stage_id: risk_challenge
          trigger:
            when:
              risk_level: medium_or_above
          methods:
            - method_id: devil_advocate
              required: true
            - method_id: risk_assessment
              required: true
          mechanisms:
            - mechanism_id: objection_first
              required: true
          supervisors:
            - risk_supervisor
          output_contract:
            schema_ref: challenge_messages

        - stage_id: convergence
          methods:
            - method_id: consensus_extraction
              required: true
            - method_id: dissent_preservation
              required: true
          mechanisms:
            - mechanism_id: convergence_turns
              required: true
          output_contract:
            schema_ref: final_decision_summary

      selection_policies:
        method_selection_policy:
          type: priority_rule
          priority:
            - stage_explicit_config
            - required_by_risk_level
            - meeting_type_default
            - input_completeness
            - historical_effectiveness

        mechanism_selection_policy:
          type: stage_mode_rule
          rules:
            - when:
                stage_id: independent_evaluation
              use: independent_private_response
            - when:
                unresolved_conflict_count_gt: 0
              use: alternating_conflict_turns
            - when:
                stage_id: convergence
              use: convergence_turns

      visibility_policies:
        expose_method_name_to_user: true
        expose_lens_result_to_user: true
        expose_hidden_reasoning_to_user: false
        private_scoring_until_all_submitted: true

      degraded_policies:
        on_required_input_missing:
          action: mark_partial_and_use_fallback
          fallback_method: simple_structured_decision

        on_agent_no_response:
          action: keep_completed_and_mark_partial

        on_output_schema_invalid:
          action: attempt_schema_repair_then_degrade

      memory_policies:
        read:
          - prior_decision_patterns
          - prior_method_effectiveness
        write:
          - selected_method_summary
          - decision_basis_summary
          - unresolved_risk_summary
        do_not_write:
          - hidden_reasoning_trace
          - private_raw_scoring_before_reveal

      state_policies:
        write_to_stage_state:
          - active_method_plan
          - active_mechanism_plan
          - active_lens_plan
          - method_execution_result
          - degraded_state

        write_to_meeting_state:
          - method_history
          - major_risks
          - dissent_items
          - final_decision_basis

method_catalog:
  common_reasoning_methods:
    - method_id: bdi_reasoning
      method_type: reasoning
      suitable_for:
        - character_action_prediction
        - intention_analysis
      required_inputs:
        - belief_state
        - current_goals
        - constraints
      output_schema_ref: bdi_reasoning_summary
      user_visibility: public_summary_only
      supervisor_bindings:
        - cognitive_boundary_supervisor

    - method_id: ooda_reasoning
      method_type: reasoning
      suitable_for:
        - crisis
        - tactical_decision
        - high_pressure_scene
      required_inputs:
        - observable_scene
        - available_options
        - pressure_state
      output_schema_ref: ooda_reasoning_summary
      user_visibility: public_summary_only

  creative_generation_methods:
    - method_id: scamper
      method_type: generation
      suitable_for:
        - existing_idea_variation
        - product_variant
      required_inputs:
        - base_idea
      output_schema_ref: scamper_variant_ideas
      quality_checks:
        - not_surface_rewording
        - mechanism_change_required
        - user_value_change_required

  campaign_evaluation_methods:
    - method_id: aida_evaluation
      method_type: evaluation
      suitable_for:
        - ad_effectiveness
        - short_video_script
      required_inputs:
        - campaign_material
        - target_audience
      output_schema_ref: aida_score_report

mechanism_catalog:
  speaking_mechanisms:
    - mechanism_id: turn_taking
      mechanism_type: speaking
      suitable_for:
        - initial_discussion
        - normal_roundtable
      required_inputs:
        - participant_refs
        - active_question
      output_schema_ref: ordered_messages
      risks:
        - mechanical_discussion
        - influence_by_prior_speaker
      safeguards:
        - rotate_order
        - limit_message_length

    - mechanism_id: independent_private_response
      mechanism_type: speaking
      suitable_for:
        - independent_evaluation
        - silent_scoring
      required_inputs:
        - participant_refs
        - criteria
      output_schema_ref: private_individual_evaluations
      visibility:
        reveal_after_all_submitted: true
      safeguards:
        - no_cross_agent_context_before_submit

    - mechanism_id: convergence_turns
      mechanism_type: convergence
      suitable_for:
        - final_decision
        - summary_stage
      required_inputs:
        - evaluation_results
        - risk_items
        - dissent_items
      output_schema_ref: convergence_messages
      safeguards:
        - preserve_minority_opinions
        - force_risk_check
```

---

# 19. 工程落地建议

## 19.1 应该设计成什么形态

建议设计为：

```text
Runtime Component + Configurable Service + Method Plugin Registry
```

不建议做成单一 Agent。原因是：

1. 它需要稳定、可测试、可配置。
2. 它要被 Controller 高频调用。
3. 它包含大量规则判断，不适合完全交给 LLM。
4. 它需要注册 Method、Mechanism、Lens、Policy。
5. 它需要可观测、可回放、可调试。

## 19.2 推荐工程结构

```text
mechanism_method_module/
  registry/
    method_registry.py
    mechanism_registry.py
    lens_registry.py
  selector/
    method_selector.py
    mechanism_selector.py
    lens_selector.py
  planner/
    method_plan_builder.py
    mechanism_plan_builder.py
    supervisor_plan_builder.py
  executor/
    service_method_executor.py
    agent_instruction_builder.py
  validator/
    input_requirement_validator.py
    output_schema_validator.py
    visibility_validator.py
  policy/
    selection_policy.py
    conflict_policy.py
    degraded_policy.py
    memory_policy.py
  state/
    module_state.py
    state_patch_builder.py
  events/
    event_factory.py
  schemas/
    method_template.schema.yaml
    mechanism_template.schema.yaml
    module_config.schema.yaml
```

## 19.3 是否需要独立 API

建议需要内部 API，不一定对用户开放。

```text
POST /internal/method-module/select-plan
POST /internal/method-module/build-agent-instruction
POST /internal/method-module/aggregate-result
POST /internal/method-module/degrade
GET  /internal/method-module/catalogs
```

## 19.4 是否需要异步执行

| 场景            | 是否异步 |
| ------------- | ---- |
| 方法选择          | 通常同步 |
| 多 Lens 执行     | 可以异步 |
| 多 Agent 独立评估  | 应异步  |
| Supervisor 检查 | 可异步  |
| Memory 写入     | 可异步  |
| Debug log 写入  | 异步   |

## 19.5 是否需要事件驱动

需要。

核心事件包括：

```text
MethodPlanRequested
MethodSelected
MechanismSelected
MethodExecutionStarted
MethodExecutionCompleted
MethodExecutionDegraded
SupervisorRequired
OutputSchemaInvalid
MethodTraceRecorded
```

## 19.6 是否需要持久化

需要分层持久化：

| 内容                   | 持久化策略       |
| -------------------- | ----------- |
| Method Catalog       | 长期配置        |
| Mechanism Catalog    | 长期配置        |
| Stage Method Plan    | 会议期间持久      |
| Method Result        | 会议期间和最终报告需要 |
| Method Trace         | 调试持久，默认短期   |
| Hidden Reasoning     | 默认不长期保存     |
| Method Effectiveness | 可长期保存       |

## 19.7 是否需要日志

需要，至少包括：

1. 方法选择日志。
2. 机制选择日志。
3. 输入缺失日志。
4. 输出 schema 校验日志。
5. Supervisor 绑定日志。
6. 降级日志。
7. 用户干预日志。

## 19.8 是否需要可视化调试

建议完整版本支持：

```text
Stage → Selected Method → Agent Instruction → Agent Output → Supervisor Check → Aggregated Result → Final Output
```

这可以帮助调试为什么某次会议走向某个结论。

## 19.9 是否适合配置化

非常适合。

配置化对象包括：

* method_catalog
* mechanism_catalog
* lens_catalog
* selection_policy
* degraded_policy
* output_contract
* supervisor_binding
* visibility_policy
* state_write_policy
* memory_policy

## 19.10 和其他模块依赖关系

| 依赖模块                   | 依赖程度 |
| ---------------------- | ---- |
| Meeting Controller     | 强依赖  |
| Stage Runtime          | 强依赖  |
| Agent Runtime          | 强依赖  |
| Message System         | 强依赖  |
| State Management Agent | 强依赖  |
| Memory System          | 中依赖  |
| Supervisor System      | 中高依赖 |
| Output Generator       | 中依赖  |
| Event Queue            | 强依赖  |
| Config System          | 强依赖  |

---

# 20. 最终总结

```text
机制与方法设计 模块的本质是：把不同会议类型中的“讨论机制、推理方法、创意方法、评估 Lens、行动规则、监督约束”抽象成可配置、可选择、可执行、可追踪的 Runtime Method / Mechanism 系统。

它解决的核心问题是：让 Multi-Agent Meeting 不再只是多个 Agent 自由聊天，而是能够在不同 Stage 中使用合适的方法、机制和规则，保证过程可控、结果可解释、会议类型可复用。

它最重要的输入是：Meeting Type、Stage Goal、Stage State、Participant / Service Agent 引用、用户输入、Template 配置、Memory 检索结果、当前风险和冲突状态。

它最重要的输出是：Method Plan、Mechanism Plan、Lens Plan、Agent Instruction、Output Contract、Supervisor Plan、Method Result、Degraded State 和 Public Rationale。

它和 Controller 的关系是：Controller 是调度者和决策者，本模块是机制与方法规划服务；本模块返回计划和建议，Controller 决定是否执行、如何推进 Stage、是否入队事件、是否应用状态变更。

它和 Memory / State 的关系是：它读取 State 和 Memory 来选择方法，向 Stage State 写入执行计划和结果，向 Meeting State 写入摘要和风险，向 Memory 写入可复用的公开摘要与方法效果，不默认保存完整隐藏推理链。

MVP 应该先实现：Method Catalog、Mechanism Catalog、Stage 级方法选择、输入完整性检查、Agent Instruction 生成、Output Schema 绑定、简单降级和 Stage State 写入。

后续可以扩展：多会议类型动态适配、多方法组合、多 Lens 权重、复杂 Supervisor 编排、自动纠偏、隐藏信息可见性控制、方法效果学习、回放调试和可观测性系统。
```
