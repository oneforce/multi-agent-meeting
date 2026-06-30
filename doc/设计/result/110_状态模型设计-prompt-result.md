下面是聚合、抽象和规范化后的「状态模型设计模块」设计文档。

# 状态模型设计模块：通用 Multi-Agent Meeting System 模块设计文档

## 0. 统一前的问题与规范化处理

你提供的材料覆盖了决策会议、创意推进、剧情推演、历史人物扮演、圆桌会议、头脑风暴、宣发方案评价、小说人物模拟、方案评审、沙盒推演、红队挑战会议等多个会议类型。整体方向清晰，但存在一些需要统一的地方。

### 0.1 概念重复

不同会议类型中反复出现以下概念，但命名不同：

| 原始概念   | 不同叫法                                                             | 统一命名                                   |
| ------ | ---------------------------------------------------------------- | -------------------------------------- |
| 会议运行状态 | meeting_state、simulation_state、campaign_state、creative_state     | `meeting_state`                        |
| 当前阶段状态 | stage_status、current_stage、stage_state                           | `stage_state`                          |
| 当前上下文包 | context_package、character_context_package、actor_visible_context  | `context_package`                      |
| 业务领域状态 | campaign_request、creative_request、decision_problem、plot、scenario | `domain_state`                         |
| 监督状态   | warnings、quality_reports、consistency_checks、risk_reports         | `supervision_state`                    |
| 候选与评分  | option_set、idea_pool、candidate_actions、evaluation_results        | `candidate_state` / `evaluation_state` |
| 长期记忆提交 | memory_commit、memory_commit_log、long_term_memory                 | `memory_commit_plan`                   |
| 用户干预   | user_interventions、runtime_patch                                 | `intervention_state`                   |

统一后，状态模型模块不再为每种会议单独写一套完全独立 State，而是采用：

```text
Base State Schema + Meeting Type State Extension + Stage View + Agent View
```

---

### 0.2 Controller 与 State Manager 写入职责存在冲突

你提供的材料中，有些地方写“Controller 更新 current_stage / stage_status”，有些地方又写“State Manager 是唯一正式写入状态的组件”。

统一规则如下：

```text
Controller 拥有流程决策权，但不直接持久化业务状态。
State Management Agent / State Store 是唯一正式写入者。
Controller 通过 State Patch / Action Proposal 请求状态变更。
```

也就是说：

```text
Controller decides.
State Manager writes.
State Model validates.
Memory decides what persists long-term.
```

---

### 0.3 Message / Event / Action 需要统一

红队挑战会议中已经清晰区分：

```text
Message = 语义信息
Event = 流程触发信号
Action = 状态更新入口
```

这个规则应提升为全系统规则。

统一后：

```text
Agent 产生 Message 或 Action Proposal
Controller / Rule Engine 产生 Event
State Manager 执行 Action
状态模型模块定义哪些状态可以被哪些 Action 修改
```

---

### 0.4 可见性规则需要统一成 View 模型

目前材料中出现：

```text
与会 Agent 可见
后台 Agent 可见
Service Agent 可见
Supervisor 可见
Controller Only
Character Agent Visible
Actor Visible
```

统一为 5 类 Context View：

```yaml
context_views:
  user_visible_view:
  participant_agent_view:
  service_agent_view:
  supervisor_view:
  controller_internal_view:
```

其中，小说人物、历史人物、沙盒 actor 都是特殊的 `participant_agent_view`，但具有更严格的认知边界过滤。

---

### 0.5 Memory 写入规则需要统一

不同会议类型对 rejected ideas、rejected campaigns、failed options 是否入长期记忆的规则不完全一致。

统一规则：

```text
默认不把中间候选、临时评分、低置信度推断写入长期 Memory。
只有最终结果、用户确认偏好、重复风险、高价值失败经验、可复用上下文才允许进入长期 Memory。
```

---

# 1. 模块一句话定义

```text
状态模型设计模块是一个用于定义、校验、裁剪、演化和持久化 Multi-Agent Meeting 运行状态的通用服务模块，它负责把不同会议类型中的流程状态、业务状态、Agent 可见上下文、监督状态、Memory 提交规则统一成可配置、可追踪、可复用的状态模型。
```

---

# 2. 模块在系统中的位置

状态模型设计模块位于：

```text
Runtime 控制层 + Memory / Context 层 + 配置 / 策略层之间
```

它不是单纯的数据结构，也不是单个 Agent，而是一个支撑 Runtime 执行的状态建模与状态治理模块。

## 2.1 所属层级

| 系统层                | 是否相关 | 说明                                                          |
| ------------------ | ---: | ----------------------------------------------------------- |
| Meeting 管理层        |    是 | 定义 Meeting State、Meeting Instance State、会议生命周期状态            |
| Runtime 控制层        |    是 | 支持 Stage 切换、Turn 运行、partial / degraded 标记                   |
| Agent 服务层          |    是 | 为不同 Agent 生成裁剪后的 Context View                               |
| 监督 / 评估层           |    是 | 保存 warnings、risk_reports、quality_reports、consistency_checks |
| Memory / Context 层 |    是 | 决定哪些状态进入长期 Memory，哪些仅为临时上下文                                 |
| Output / Report 层  |    是 | 为最终报告提供结构化状态来源                                              |
| 配置 / 策略层           |    是 | 通过 Meeting Type Template 配置状态字段、可见性、写入规则                    |

---

## 2.2 与核心对象的关系

| 对象                     | 关系                                                                               |
| ---------------------- | -------------------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用状态模型模块读取当前状态、生成 Context、校验 State Patch、判断 partial / degraded        |
| Meeting Type Template  | Template 定义该会议类型的 State Extension、required fields、visibility rules、memory policy |
| Meeting Instance       | Instance 保存实际运行中的状态快照、状态索引、状态版本                                                  |
| Stage                  | Stage 读取 Stage View，写入 Stage Output，并触发状态更新                                      |
| Turn                   | Turn 使用当前 Turn State 和 Actor / Agent View 进行局部状态推进                               |
| Participant Agent      | 只能看到经过状态模型裁剪后的 Participant Context View                                          |
| Service Agent          | 看到与当前职责相关的 Service Context View                                                  |
| Message System         | Message 携带语义结果，状态模型模块负责解析其可写入状态的部分                                               |
| Event Queue            | 状态变化、缺失、冲突、风险会产生 Event，进入 Event Queue                                            |
| Memory System          | 状态模型模块生成 memory_commit_plan，Memory System 决定最终写入                                 |
| State Management Agent | State Manager 是唯一正式写入状态的执行者，状态模型模块提供 Schema 和校验规则                                |
| Output Generator       | Output Generator 从 Final State View 中生成用户可见输出                                    |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

没有状态模型设计模块，会出现以下问题：

| 问题         | 具体表现                             |
| ---------- | -------------------------------- |
| 会议流程不可控    | 不知道当前处于哪个 Stage、哪个 Turn、哪些任务已完成  |
| Agent 输出发散 | Agent 看到的上下文不一致，导致目标漂移、重复发言、越权推断 |
| 信息无法复用     | 创意、风险、决策、用户偏好无法沉淀为结构化 Memory     |
| 决策不可追踪     | 不知道结论来自哪个阶段、哪个证据、哪个候选方案          |
| 上下文污染      | 角色 Agent 可能看到未来信息、其他分支、内部评分或监督报告 |
| 结果无法解释     | 最终输出缺少状态链路、理由、证据、置信度和版本记录        |
| 多会议类型难以复用  | 每个会议类型都独立设计状态，系统难以扩展和维护          |
| 用户干预难以处理   | 用户中途修改目标、约束、角色、输出格式时无法局部重算       |

---

## 3.2 工程角度

状态模型必须模块化，因为它可以：

| 工程收益              | 说明                                                             |
| ----------------- | -------------------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 不需要理解每个业务字段，只负责调度和状态变更请求                            |
| 避免状态逻辑散落          | required fields、visibility、memory policy、patch validation 统一配置 |
| 支持多会议类型复用         | Base Schema 复用，Meeting Type Extension 扩展                       |
| 支持状态隔离            | 临时状态、Stage 状态、Meeting 状态、长期 Memory 分层                          |
| 支持日志与回放           | State Snapshot + State Patch + Event Log 可重建会议过程               |
| 支持调试              | 可以观察每个 Agent 实际看到的 Context View                                |
| 支持扩展              | 新增会议类型只需扩展 domain_state_schema 和规则                             |
| 支持降级运行            | 缺失字段时能明确标记 partial / degraded，而不是直接失败                          |

---

# 4. 模块核心职责

| 职责                    | 说明                                                                                  | 输入                                          | 输出                      | 触发时机                       |
| --------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------- | -------------------------- |
| State Schema 注册       | 注册通用 Base State 和会议类型扩展 State                                                       | Meeting Type Template                       | State Schema Registry   | Meeting Type 加载时           |
| 必填字段校验                | 判断当前会议 / Stage 是否具备运行所需字段                                                           | module_input、current_state、required_fields  | validation_result       | Meeting 创建、Stage 开始前       |
| 状态分层建模                | 区分 Meeting State、Stage State、Turn State、Domain State、Supervision State、Memory State | Template 配置、运行状态                            | normalized_state        | Meeting 创建时                |
| Context Package 生成    | 为 Stage / Agent / Supervisor 构造裁剪后的上下文                                              | current_state、visibility_rule、stage_goal    | context_package         | Stage 开始、Agent 调用前         |
| Agent View 裁剪         | 根据 Agent 类型、角色、认知边界生成可见上下文                                                          | context_package、agent_ref、visibility_policy | agent_context_view      | 每次调用 Agent 前               |
| State Patch 校验        | 校验 Action / Patch 是否允许写入目标状态                                                        | state_patch、write_policy、schema             | patch_validation_result | Agent 输出 Action Proposal 后 |
| 状态冲突检测                | 检查新状态与已有状态是否矛盾                                                                      | current_state、patch、conflict_policy         | conflict_report         | Patch 写入前                  |
| partial / degraded 标记 | 根据缺失、冲突、超时、质量问题标记状态等级                                                               | validation_result、runtime_error             | degraded_state          | Stage 前、中、后                |
| Memory Commit 规划      | 判断哪些状态应进入长期 Memory                                                                  | final_state、memory_policy、user_preference   | memory_commit_plan      | Stage 完成、Meeting 完成        |
| 状态版本管理                | 记录状态快照、patch、版本号、来源                                                                 | state_patch、snapshot_policy                 | state_version_record    | 每次状态变更后                    |
| 用户干预映射                | 把用户中途修改解析成 Runtime Patch                                                            | user_intervention、current_state             | intervention_patch_plan | 用户干预时                      |
| 输出状态视图生成              | 为 Output Generator 提供最终结构化状态                                                        | final_state、output_view_policy              | final_output_state_view | Final Stage                |

---

# 5. 模块不负责什么

该模块不负责：

1. 不负责决定会议下一步执行哪个 Stage。
   这是 Meeting Controller 的职责。

2. 不负责生成 Agent 的业务发言。
   Participant Agent 和 Service Agent 负责生成内容。

3. 不负责判断某个观点是否“好”。
   Judge / Supervisor / Evaluation Service 负责评价，状态模型只保存评价结果。

4. 不负责直接写入长期 Memory。
   它只生成 `memory_commit_plan`，最终写入由 Memory System 执行。

5. 不负责直接持久化数据库。
   它定义状态结构和校验规则，实际落库由 State Store / State Management Agent 完成。

6. 不负责最终报告写作。
   Output Generator 使用状态模型提供的 Final State View 生成报告。

7. 不负责安全策略的最终裁决。
   安全 / 合规 Supervisor 负责裁决，状态模型负责记录安全状态和暴露边界。

8. 不负责具体与会人员 Agent 的人格、技能、世界观、专业背景设计。
   它只决定这些 Agent 能看到哪些状态、能否写入状态、输出如何进入状态链路。

---

# 6. 核心概念抽象

| 概念                  | 定义               | 作用                                           |     是否入 State |   是否入 Memory |    是否用户可见 |
| ------------------- | ---------------- | -------------------------------------------- | ------------: | -----------: | --------: |
| Base State          | 所有会议类型共享的基础状态结构  | 支撑统一 Runtime                                 |             是 |         摘要可入 |      部分可见 |
| Domain State        | 某类会议的业务状态扩展      | 表达决策、创意、剧情、沙盒等领域内容                           |             是 |          视策略 |      部分可见 |
| Meeting State       | 会议级运行状态          | 保存 meeting_id、type、goal、status、current_stage |             是 |         摘要可入 |         是 |
| Stage State         | 阶段级状态            | 保存 Stage 输入、输出、状态、完成标准                       |             是 |         通常不入 |      部分可见 |
| Turn State          | 回合级状态            | 保存当前回合、参与方行动、回合结果                            |             是 |         摘要可入 |      部分可见 |
| Context Package     | 当前调用所需上下文包       | 给 Stage / Agent / Supervisor 使用              | 临时入 State Ref |           不入 |     裁剪后可见 |
| Context View        | 面向不同对象的上下文视图     | 防止上下文污染和权限泄露                                 |       可记录 Ref |           不入 |       视类型 |
| Visibility Rule     | 字段可见性规则          | 控制 Agent 能看到什么                               |             是 |  可入配置 Memory |         否 |
| Required Field Rule | 必填字段规则           | 决定 partial / degraded                        |             是 |           不入 | 可在问题提示中展示 |
| State Patch         | 状态变更请求           | 唯一状态更新入口                                     |             是 | Patch Log 可存 |     通常不可见 |
| State Snapshot      | 某一时刻状态快照         | 支持回放、调试、恢复                                   |             是 |       可长期存索引 |         否 |
| Candidate State     | 候选方案 / 创意 / 行动集合 | 支持发散、评估、收敛                                   |             是 |      仅高价值候选入 |      部分可见 |
| Evaluation State    | 评分、判断、理由、证据      | 支持决策和解释                                      |             是 |        校准后可入 |      最终可见 |
| Supervision State   | 风险、警告、一致性检查      | 支持监督和纠偏                                      |             是 |      高价值风险可入 |     通常不可见 |
| Intervention State  | 用户中途干预记录         | 支持 Runtime Patch                             |             是 |       重要偏好可入 |         是 |
| Memory Commit Plan  | 长期记忆提交计划         | 防止污染长期记忆                                     |             是 |            是 |      部分可见 |
| Degraded State      | 降级状态             | 标记输入缺失、冲突、超时、低置信度                            |             是 |         摘要可入 |         是 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
state_model_module_config:
  module_name: "state_model_design"
  enabled: true
  version: "1.0.0"

  schema_policy:
    base_schema_required: true
    allow_meeting_type_extension: true
    allow_custom_domain_state: true
    strict_schema_validation: true

  state_layers:
    - meeting_state
    - stage_state
    - turn_state
    - domain_state
    - candidate_state
    - evaluation_state
    - supervision_state
    - intervention_state
    - memory_state
    - debug_state

  visibility_policy:
    default_view: "stage_relevant_minimal"
    supported_views:
      - user_visible_view
      - participant_agent_view
      - service_agent_view
      - supervisor_view
      - controller_internal_view

  patch_policy:
    state_write_mode: "patch_only"
    controller_direct_write_allowed: false
    require_patch_validation: true
    conflict_check_required: true

  memory_policy:
    default_commit_mode: "selective"
    persist_final_output: true
    persist_user_preferences: true
    persist_high_risk_patterns: true
    persist_raw_messages: false
    persist_intermediate_scores: false

  degradation_policy:
    missing_required_field: "partial"
    schema_violation: "blocked"
    state_conflict: "degraded"
    memory_retrieval_failure: "degraded"
    timeout: "partial"

  audit_policy:
    snapshot_enabled: true
    patch_log_enabled: true
    context_view_log_enabled: true
    agent_visible_context_trace_enabled: true
```

---

## 7.2 Module State

```yaml
state_model_module_state:
  module_status:
    status: "active | disabled | degraded"
    last_validation_at: datetime
    last_error:

  schema_registry:
    base_schema_ref: string
    meeting_type_schema_refs:
      - meeting_type: string
        schema_ref: string
        version: string

  active_meeting_state_index:
    meeting_id: string
    current_state_version: string
    current_stage_id: string
    current_turn_id: string

  validation_records:
    - validation_id: string
      target: "meeting | stage | patch | context_view"
      status: "passed | partial | degraded | blocked"
      missing_fields: list
      conflict_fields: list
      created_at: datetime

  context_view_records:
    - view_id: string
      consumer_type: "participant_agent | service_agent | supervisor | output_generator"
      consumer_id: string
      source_state_version: string
      visible_fields: list
      hidden_fields: list
      created_at: datetime

  patch_records:
    - patch_id: string
      source: string
      target_path: string
      operation: "set | append | merge | replace | mark_resolved | mark_invalid"
      validation_status: "passed | rejected | downgraded"
      applied: boolean
      created_at: datetime

  degradation_records:
    - degraded_id: string
      reason: string
      severity: "low | medium | high | critical"
      affected_stage: string
      recoverable: boolean
      user_visible: boolean
```

---

## 7.3 Module Input

```yaml
state_model_module_input:
  request_id: string
  source: "controller | stage | agent | memory | event_queue | output_generator"
  operation:
    type: "validate | build_context | slice_view | validate_patch | plan_memory_commit | mark_degraded"

  meeting_ref:
    meeting_id: string
    meeting_type: string
    meeting_instance_id: string

  stage_ref:
    stage_id: string
    stage_name: string
    stage_goal: string
    stage_mode: "normal | turn"

  turn_ref:
    turn_id: string
    current_round: integer
    current_actor_or_agent: string

  consumer_ref:
    consumer_type: "participant_agent | service_agent | supervisor | controller | output_generator"
    consumer_id: string
    role_tags: list

  input_payload:
    user_input: object
    template_config: object
    current_state: object
    agent_message: object
    event: object
    memory_results: object
    state_patch: object
```

字段来源：

| 字段                                     | 来源                                    |
| -------------------------------------- | ------------------------------------- |
| `user_input`                           | 用户提供                                  |
| `template_config`                      | Meeting Type Template 提供              |
| `current_state`                        | State Store 提供                        |
| `agent_message`                        | Message System 提供                     |
| `event`                                | Event Queue 提供                        |
| `memory_results`                       | Memory System 提供                      |
| `state_patch`                          | Controller / Agent Action Proposal 提供 |
| `request_id`、`meeting_ref`、`stage_ref` | 系统生成                                  |

---

## 7.4 Module Output

```yaml
state_model_module_output:
  request_id: string
  status: "success | partial | degraded | blocked | failed"

  validation_result:
    passed: boolean
    missing_required_fields: list
    optional_missing_fields: list
    schema_errors: list
    conflict_reports: list

  context_package:
    context_package_id: string
    view_type: string
    visible_payload: object
    hidden_field_summary: list
    evidence_refs: list
    token_budget_report:
      estimated_tokens: integer
      compression_applied: boolean

  patch_validation_result:
    patch_id: string
    allowed: boolean
    reason: string
    normalized_patch: object
    required_review: boolean

  memory_commit_plan:
    should_commit: boolean
    commit_items: list
    excluded_items: list
    reasons: list

  generated_events:
    - event_type: string
      priority: "P0 | P1 | P2 | P3"
      payload: object

  degradation:
    degraded: boolean
    level: "none | partial | degraded | blocked"
    reason: string
    user_visible_summary: string
```

---

## 7.5 Module Event

```yaml
state_model_event:
  event_id: string
  event_type: string
  source: "state_model_module"
  meeting_id: string
  stage_id: string
  priority: "P0 | P1 | P2 | P3"
  payload:
    target_state_path: string
    reason: string
    affected_components: list
  created_at: datetime
```

典型事件：

```yaml
state_model_events:
  - RequiredStateMissingEvent
  - StateSchemaViolationEvent
  - StateConflictDetectedEvent
  - ContextViewBuiltEvent
  - ContextVisibilityViolationEvent
  - StatePatchRejectedEvent
  - StatePatchAppliedEvent
  - MemoryCommitPlanGeneratedEvent
  - MeetingStateDegradedEvent
  - StageMarkedPartialEvent
```

---

## 7.6 Module Message

```yaml
state_model_message:
  message_id: string
  message_type: string
  source: "state_model_module"
  target_scope: "controller | stage | memory | output_generator | supervisor"
  payload:
    summary: string
    details: object
    recommended_action: string
  safety_status: "unchecked | passed | downgraded | blocked"
  created_at: datetime
```

典型 Message：

```yaml
messages:
  - StateValidationPassedMessage
  - StateValidationFailedMessage
  - ContextPackageReadyMessage
  - AgentViewReadyMessage
  - PatchValidationFailedMessage
  - MemoryCommitRecommendedMessage
  - DegradedStateNoticeMessage
```

---

## 7.7 Module Result

```yaml
state_model_result:
  result_id: string
  operation_type: string
  meeting_id: string
  stage_id: string
  status: "success | partial | degraded | blocked | failed"
  primary_output_ref: string
  generated_events: list
  generated_messages: list
  state_patch_proposals: list
  audit_refs:
    validation_record_ref: string
    context_view_record_ref: string
    patch_record_ref: string
```

---

## 7.8 Module Error / Degraded State

```yaml
degraded_state:
  degraded_id: string
  level: "partial | degraded | blocked"
  reason_type:
    - missing_required_field
    - schema_violation
    - state_conflict
    - memory_failure
    - visibility_violation
    - timeout
    - agent_output_invalid
  affected_state_paths: list
  affected_stage: string
  recoverable: boolean
  user_visible: boolean
  repair_action:
    action_type: "request_user_input | skip_optional_field | use_summary | block_stage | trigger_supervisor"
    payload: object
```

---

# 8. 输入与输出设计

## 8.1 输入

| 输入来源                | 输入内容                                                        | 用途                               |
| ------------------- | ----------------------------------------------------------- | -------------------------------- |
| 用户输入                | user_goal、constraints、background、intervention               | 初始化 Domain State、更新用户干预          |
| Meeting Template 输入 | state schema、required fields、visibility rules、memory policy | 定义会议类型状态结构                       |
| Meeting Instance 输入 | meeting_id、selected_template、runtime_params                 | 绑定实际会议实例                         |
| Stage 输入            | stage_goal、stage_mode、required_inputs、completion_criteria   | 构造 Stage State 和 Context Package |
| Agent Message 输入    | findings、ideas、risks、scores、actions                         | 提取可写入状态的结构化结果                    |
| Memory 输入           | historical summaries、user preferences、reusable context      | 补充 Context Package               |
| State 输入            | current_state、state_version、patch_log                       | 校验、裁剪、生成视图                       |
| Event 输入            | missing info、high risk、stage completed 等事件                  | 触发状态校验或降级                        |

---

## 8.2 输出

| 输出对象               | 输出内容                                                                | 说明                               |
| ------------------ | ------------------------------------------------------------------- | -------------------------------- |
| 给 Controller       | validation_result、degraded_status、generated_events                  | Controller 决定是否继续、暂停、降级或切换 Stage |
| 给 Stage            | stage_context_package、required_input_status                         | Stage 根据上下文运行                    |
| 给 Agent            | participant_agent_view、service_agent_view、supervisor_view           | 每个 Agent 获取裁剪后的上下文               |
| 给 Memory           | memory_commit_plan                                                  | Memory System 选择性写入长期记忆          |
| 给 Output Generator | final_state_view、evidence_refs、warnings_summary                     | 支持最终报告生成                         |
| 给用户可见              | partial / degraded summary、missing info summary、final visible state | 只暴露必要信息                          |
| 系统内部               | patch_log、snapshot_ref、visibility_trace、schema_errors               | 调试、回放、审计使用                       |

---

# 9. 运行流程设计

## Step 1：接收输入

触发条件：

```text
Meeting 创建、Stage 开始、Agent 调用前、Agent 输出后、用户干预、Memory 写入前、Final Output 前
```

处理逻辑：

1. 接收 Controller 或 Stage 的状态请求。
2. 识别操作类型：validate、build_context、slice_view、validate_patch、commit_memory。
3. 加载 Meeting Type Template 中的状态配置。

产物：

```yaml
module_input_normalized:
  operation_type:
  meeting_ref:
  stage_ref:
  current_state_ref:
  template_state_policy:
```

异常处理：

| 情况           | 处理                          |
| ------------ | --------------------------- |
| 缺 meeting_id | blocked                     |
| 缺 template   | degraded，使用 default schema  |
| 缺 stage_ref  | partial，仅做 meeting-level 校验 |

---

## Step 2：解析当前 Meeting / Stage 状态

处理逻辑：

1. 读取当前 Meeting State。
2. 读取当前 Stage State。
3. 判断是否存在 Turn State。
4. 合并 domain_state、supervision_state、memory_context。
5. 确定当前 required fields。

产物：

```yaml
current_state_analysis:
  state_version:
  active_layers:
  required_fields:
  optional_fields:
  missing_fields:
```

失败 / 降级：

| 情况       | 处理          |
| -------- | ----------- |
| 必填字段缺失   | 标记 partial  |
| 关键运行状态缺失 | blocked     |
| 可选字段缺失   | warning，不阻断 |

---

## Step 3：执行核心判断

核心判断包括：

```text
Schema Validation
Required Field Check
Visibility Rule Resolution
Context Compression
Patch Permission Check
Conflict Detection
Memory Commit Eligibility
```

产物：

```yaml
state_model_decision:
  can_continue: boolean
  should_degrade: boolean
  required_repair: boolean
  context_view_policy:
  patch_policy_result:
```

异常处理：

| 情况                 | 处理           |
| ------------------ | ------------ |
| visibility rule 冲突 | 采用最小可见原则     |
| patch 写入目标非法       | reject patch |
| 状态冲突但可运行           | degraded     |
| 状态冲突不可运行           | blocked      |

---

## Step 4：生成模块结果

根据调用目的生成不同结果：

| 操作                 | 结果                      |
| ------------------ | ----------------------- |
| validate           | validation_result       |
| build_context      | context_package         |
| slice_view         | agent_context_view      |
| validate_patch     | patch_validation_result |
| plan_memory_commit | memory_commit_plan      |
| mark_degraded      | degraded_state          |

---

## Step 5：写入 State / Memory

状态模型模块本身不直接写库，而是生成：

```yaml
state_patch_proposal:
  target_path:
  operation:
  value:
  evidence:
  confidence:
  source_module: "state_model_design"
```

然后交给 State Management Agent 执行。

Memory 写入也不是直接执行，而是生成：

```yaml
memory_commit_plan:
  should_commit:
  commit_items:
  excluded_items:
  reasons:
  required_user_confirmation:
```

---

## Step 6：向 Controller 返回结果

返回内容包括：

```yaml
controller_result:
  status:
  can_continue:
  should_pause:
  should_repair:
  should_trigger_user_input:
  generated_events:
  degraded_summary:
```

Controller 根据结果决定：

```text
继续当前 Stage
进入 partial 模式
触发补充信息
调用 Supervisor
进入 Repair Loop
暂停或终止会议
```

---

## Step 7：必要时触发后续 Event

典型触发：

| 条件             | Event                           |
| -------------- | ------------------------------- |
| 必填字段缺失         | RequiredStateMissingEvent       |
| 状态冲突           | StateConflictDetectedEvent      |
| 高风险字段出现        | HighRiskStateDetectedEvent      |
| 上下文可见性违规       | ContextVisibilityViolationEvent |
| Stage 可运行但信息不足 | StageMarkedPartialEvent         |
| Memory 可写入项已生成 | MemoryCommitPlanGeneratedEvent  |

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                                  | 需要增强的能力                                    | 典型输入                                    | 典型输出                                                |
| ------ | ------------------------------------------------------- | ------------------------------------------ | --------------------------------------- | --------------------------------------------------- |
| 创意推进   | 管理 idea_pool、evaluation_state、convergence_state         | 候选创意状态、发散/收敛状态、Rejected Idea Memory Policy | raw_idea、constraints、target_users       | top_candidates、rejected_ideas、memory_commit_plan    |
| 方案评审   | 管理 Scheme State、Review State、Risk State、Decision State  | 证据链、风险状态、问题归类、评审覆盖率                        | scheme_text、review_goal、constraints     | findings、risks、recommendations、decision_state       |
| 红队挑战会议 | 管理风险、威胁模型、安全降级状态                                        | 安全状态、敏感信息写入控制、Action Safety Review         | challenge_object、safety_boundary        | risk_items、mitigation_summary、blocked_details       |
| 剧情推演   | 管理 plot、timeline、world、character refs                   | 时间线锚点、未来信息隔离、剧情一致性                         | current_plot_point、constraints          | candidate_plot_paths、warnings、final_plot_result     |
| 决策会议   | 管理 decision_problem、options、criteria、discussion_state   | 选项集、评价准则、冲突与共识状态                           | decision_question、options、criteria      | ranked_options、decision_reasoning、consensus         |
| 历史人物扮演 | 管理 historical_context、timeline_state、figure_states      | 史实证据、时代认知边界、source reliability             | period、figure、timeline_anchor           | character_context_view、source_notes、roleplay_output |
| 沙盒推演   | 管理 scenario、actor_refs、world、resources、turn_state       | 回合制状态、资源状态、行动后果、隐藏信息                       | scenario、actors、resources               | turn_result、state_changes、causal_warnings           |
| 头脑风暴   | 管理 idea_pool、quality_reports、final_candidates           | 发散质量、重复检测、收敛状态                             | user_goal、constraints、expected_output   | structured_ideas、final_candidates、quality_reports   |
| 小说人物模拟 | 管理 story_state、character_states、cognitive_boundaries    | 章节证据、人物认知边界、推演分支状态                         | story_id、chapter、target_characters      | candidate_actions、behavior_scores、rendered_output   |
| 宣发方案评价 | 管理 campaign_understanding、evaluation_results、risk_state | 多维评分、品牌一致性、受众匹配、风险否决                       | campaign_brief、target_audience、channels | score_matrix、risk_list、required_changes             |

---

# 11. 需要的 Skill 设计

| Skill                              | 作用                                | 输入                                 | 输出                      | 适用场景               | 可复用性 |
| ---------------------------------- | --------------------------------- | ---------------------------------- | ----------------------- | ------------------ | ---- |
| State Schema Normalization Skill   | 把不同会议类型状态统一映射到 Base + Extension   | raw_state_schema、meeting_type      | normalized_schema       | 所有会议类型             | 高    |
| Required Field Validation Skill    | 校验必填字段是否完整                        | current_state、required_fields      | validation_result       | Stage 开始前          | 高    |
| Context Package Builder Skill      | 构造当前 Stage 所需上下文                  | state、stage_goal、template_rule     | context_package         | Agent 调用前          | 高    |
| Visibility Slicing Skill           | 按 Agent / Supervisor / User 裁剪上下文 | context_package、consumer_ref       | context_view            | 所有 Agent 调用        | 高    |
| Cognitive Boundary Filtering Skill | 过滤角色不可知信息                         | timeline_state、character_knowledge | filtered_view           | 历史人物、小说人物、剧情、沙盒    | 中高   |
| State Patch Validation Skill       | 校验状态更新是否合法                        | patch、schema、write_policy          | patch_validation_result | Agent 输出后          | 高    |
| State Conflict Detection Skill     | 检查新旧状态矛盾                          | current_state、patch                | conflict_report         | 写入前                | 高    |
| State Compression Skill            | 压缩历史状态和长上下文                       | full_state、token_budget            | compressed_state        | 长会议、多轮推演           | 高    |
| Memory Commit Planning Skill       | 判断哪些状态进入长期 Memory                 | final_state、memory_policy          | memory_commit_plan      | Stage / Meeting 完成 | 高    |
| Evidence Binding Skill             | 为结论、评分、风险绑定证据                     | finding、evidence_refs              | evidence_bound_record   | 评审、决策、宣发、历史        | 高    |
| Degraded State Marking Skill       | 生成 partial / degraded 状态          | error、current_state                | degraded_state          | 异常时                | 高    |
| State Versioning Skill             | 生成快照和 Patch 链路                    | state、patch                        | state_version_record    | 所有写入后              | 高    |
| User Intervention Patch Skill      | 将用户干预转为 Runtime Patch             | user_intervention、state            | patch_plan              | 用户中途修改             | 高    |
| Final State View Skill             | 为最终输出生成结构化视图                      | final_state、output_policy          | final_state_view        | Final Stage        | 高    |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "on_meeting_created"
    trigger: "MeetingCreatedEvent"
    action: "initialize_base_state"

  - rule_id: "before_stage_start"
    trigger: "StageWillStartEvent"
    action: "validate_required_fields_and_build_stage_context"

  - rule_id: "before_agent_call"
    trigger: "AgentInvocationRequestedEvent"
    action: "slice_agent_context_view"

  - rule_id: "after_agent_output"
    trigger: "AgentOutputReceivedEvent"
    action: "validate_patch_and_update_state"

  - rule_id: "before_memory_commit"
    trigger: "MeetingCompletedEvent"
    action: "generate_memory_commit_plan"
```

---

## 12.2 优先级规则

```yaml
priority_rules:
  P0:
    - visibility_violation
    - unsafe_state_patch
    - hard_constraint_conflict
    - forbidden_future_knowledge_leak
    - blocking_issue_detected

  P1:
    - missing_required_field
    - state_conflict
    - high_risk_detected
    - low_review_coverage

  P2:
    - stage_completed
    - context_ready
    - memory_commit_ready

  P3:
    - debug_log
    - optional_field_missing
```

---

## 12.3 冲突处理规则

```yaml
conflict_resolution_rules:
  - conflict_type: "schema_conflict"
    action: "reject_patch"

  - conflict_type: "business_state_conflict"
    action: "mark_degraded_and_trigger_supervisor"

  - conflict_type: "visibility_rule_conflict"
    action: "use_most_restrictive_visibility"

  - conflict_type: "memory_policy_conflict"
    action: "do_not_commit_by_default"

  - conflict_type: "user_goal_vs_hard_constraint"
    action: "pause_or_request_clarification"
```

---

## 12.4 降级规则

```yaml
degradation_rules:
  missing_required_field:
    result: "partial"
    continue_allowed: true
    user_visible: true

  missing_critical_runtime_state:
    result: "blocked"
    continue_allowed: false
    user_visible: true

  optional_field_missing:
    result: "warning"
    continue_allowed: true
    user_visible: false

  memory_retrieval_failed:
    result: "degraded"
    continue_allowed: true
    user_visible: false

  visibility_violation:
    result: "blocked"
    continue_allowed: false
    user_visible: false

  low_confidence_evaluation:
    result: "degraded"
    continue_allowed: true
    user_visible: true
```

---

## 12.5 可见性规则

```yaml
visibility_rules:
  default:
    participant_agent_view:
      include:
        - meeting_state.meeting_goal
        - stage_state.stage_goal
        - domain_state.relevant_summary
        - constraints.hard_constraints
      exclude:
        - controller_internal_state
        - supervision_state.internal_reports
        - other_agent_private_reasoning
        - hidden_system_task
        - memory_commit_plan

    service_agent_view:
      include:
        - meeting_state
        - stage_state
        - relevant_domain_state
        - relevant_supervision_state
      exclude:
        - unrelated_raw_history

    supervisor_view:
      include:
        - meeting_state
        - stage_state
        - full_domain_state
        - supervision_state
        - patch_log
      exclude:
        - none_by_default

    user_visible_view:
      include:
        - meeting_goal
        - current_stage_summary
        - final_output
        - degraded_summary
      exclude:
        - internal_policy
        - hidden_task
        - raw_agent_reasoning
        - private_context_views
```

---

## 12.6 Memory 写入规则

```yaml
memory_commit_rules:
  should_commit:
    - final_output
    - user_confirmed_preferences
    - final_selected_candidates
    - calibrated_scores
    - high_risk_patterns
    - reusable_domain_context
    - approved_or_rejected_reason_if_high_value

  should_not_commit:
    - raw_agent_messages
    - temporary_warnings
    - intermediate_scores
    - low_confidence_guesses
    - unvalidated_outputs
    - hidden_system_reasoning

  conditional_commit:
    rejected_candidates:
      commit_when:
        - user_explicitly_rejected
        - repeated_invalid_direction
        - high_risk_avoidance_value
        - useful_rework_direction_exists
```

---

## 12.7 State 写入规则

```yaml
state_write_rules:
  write_mode: "patch_only"

  allowed_writers:
    controller:
      can_propose:
        - meeting_state.current_stage
        - stage_state.status
        - intervention_state
      direct_write: false

    service_agent:
      can_propose:
        - domain_state
        - candidate_state
        - evaluation_state
        - supervision_state
      direct_write: false

    state_manager:
      can_apply_patch: true
      direct_write: true

    participant_agent:
      can_propose:
        - message_derived_candidate
      direct_write: false
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Controller 在以下时机调用状态模型模块：

1. Meeting 创建后：初始化 Base State。
2. Stage 开始前：校验 required fields。
3. Stage 开始时：生成 Stage Context Package。
4. Agent 调用前：生成 Agent Context View。
5. Agent 输出后：校验 Message / Action Proposal 是否可写入状态。
6. 用户干预时：生成 Runtime Patch Plan。
7. Stage 完成后：更新 Stage Output、Stage Status。
8. Meeting 完成前：生成 Final State View。
9. Meeting 完成后：生成 Memory Commit Plan。
10. 异常发生时：生成 partial / degraded / blocked 状态。

---

## 13.2 Controller 给它什么输入

```yaml
controller_to_state_model:
  meeting_ref:
  stage_ref:
  current_state_ref:
  operation_type:
  consumer_ref:
  template_rules:
  event:
  agent_output:
  user_intervention:
```

---

## 13.3 它返回什么结果

```yaml
state_model_to_controller:
  status:
  validation_result:
  context_package_ref:
  agent_context_view_ref:
  patch_validation_result:
  memory_commit_plan_ref:
  degradation_status:
  generated_events:
  recommended_controller_action:
```

---

## 13.4 Controller 如何解释它的结果

| 返回结果                   | Controller 行为             |
| ---------------------- | ------------------------- |
| success                | 正常推进                      |
| partial                | 允许继续，但标记 Stage partial    |
| degraded               | 继续运行，但触发 Supervisor 或质量提示 |
| blocked                | 暂停或终止当前 Stage             |
| visibility_violation   | 立即阻断 Agent 调用             |
| missing_required_field | 请求补充或进入 partial 模式        |
| patch_rejected         | 不写入状态，记录日志                |
| memory_commit_ready    | 调用 Memory System          |

---

## 13.5 是否能主动触发 Event

可以，但它不直接调度流程，而是把 Event 放入 Event Queue。

```text
状态模型模块可以生成 Event。
Meeting Controller 决定如何处理 Event。
```

---

## 13.6 是否能修改 State

不能直接修改业务 State。

它可以：

```text
生成 State Patch Proposal
校验 State Patch
标记 patch 是否允许
```

最终写入由 State Management Agent 执行。

---

## 13.7 是否能影响 Stage 流程

可以间接影响。

例如：

| 状态模型结果                   | Stage 影响            |
| ------------------------ | ------------------- |
| required field missing   | Stage partial       |
| visibility violation     | 阻止 Agent 调用         |
| state conflict           | 触发 Repair Stage     |
| low confidence           | 增加 Evaluation Stage |
| hard constraint conflict | 暂停或终止               |

---

## 13.8 是否能终止 / 暂停 / 降级会议

状态模型模块不能直接终止会议，但可以返回：

```yaml
recommended_controller_action:
  - continue
  - continue_as_partial
  - degrade
  - pause
  - terminate
  - trigger_repair
  - request_user_input
```

Controller 负责最终执行。

---

# 14. 和 Memory / State 的关系

## 14.1 需要读哪些 State

```yaml
read_state:
  - meeting_state
  - stage_state
  - turn_state
  - domain_state
  - candidate_state
  - evaluation_state
  - supervision_state
  - intervention_state
  - memory_state_index
  - debug_state_refs
```

---

## 14.2 需要写哪些 State

它本身不直接写 State，但会生成以下 Patch：

```yaml
state_patch_proposals:
  - update_stage_validation_status
  - mark_partial_or_degraded
  - record_context_view
  - record_patch_validation
  - record_memory_commit_plan
  - record_visibility_violation
```

---

## 14.3 需要读哪些 Memory

```yaml
read_memory:
  - user_preferred_output_format
  - user_preferred_meeting_types
  - reusable_constraints
  - reusable_domain_context
  - previous_final_outputs
  - repeated_risk_patterns
  - approved_or_rejected_reason_history
```

---

## 14.4 需要写哪些 Memory

状态模型模块不直接写 Memory，只生成：

```yaml
memory_commit_plan:
  commit_items:
    - final_output_summary
    - selected_candidates
    - user_confirmed_preferences
    - reusable_context
    - high_value_risk_patterns
```

---

## 14.5 临时上下文

```yaml
temporary_context:
  - context_package
  - agent_context_view
  - temporary_scores
  - temporary_warnings
  - raw_agent_outputs
  - stage_scratchpad
  - repair_attempts
```

---

## 14.6 长期保存内容

```yaml
long_term_persistent_state:
  - final_output
  - decision_state
  - selected_candidates
  - calibrated_evaluation_summary
  - user_confirmed_preferences
  - reusable_domain_context
  - high_risk_avoidance_rules
```

---

## 14.7 调试记录

```yaml
debug_records:
  - state_snapshot_ref
  - patch_log
  - context_view_trace
  - validation_record
  - schema_error_log
  - event_trace
  - degraded_reason_log
```

---

## 14.8 可暴露给用户的内容

```yaml
user_visible:
  - meeting_goal
  - current_stage_summary
  - missing_required_information
  - partial_or_degraded_summary
  - final_output
  - evidence_summary
  - selected_memory_commit_summary_if_needed
```

不可暴露：

```yaml
user_hidden:
  - hidden_system_task
  - controller_internal_policy
  - raw_agent_private_reasoning
  - internal_supervision_report
  - unsafe_red_team_details
  - forbidden_future_knowledge
  - private_agent_context
```

---

# 15. 失败、异常和降级机制

| 异常情况         | 处理方式                                         | 是否中断会议 |  是否标记 partial | 是否写入日志 |
| ------------ | -------------------------------------------- | -----: | ------------: | -----: |
| 输入缺失         | 检查是否为 required field；关键缺失则 partial 或 blocked | 视字段重要性 |             是 |      是 |
| 输出不合规        | 拒绝 Patch，触发格式修复或 Supervisor                  |  通常不中断 |            可选 |      是 |
| 状态冲突         | 生成 conflict_report，采用最小变更原则或触发 Repair        |  严重时中断 |             是 |      是 |
| Agent 无响应    | 保留当前状态，Stage 标记 partial，Controller 决定是否跳过    |  通常不中断 |             是 |      是 |
| Memory 检索失败  | 使用当前 Meeting State 继续，标记 degraded            |      否 | 否，标记 degraded |      是 |
| 规则冲突         | 采用更严格规则；visibility 冲突时最小可见                   |  严重时中断 |            可选 |      是 |
| 超时           | 保存已完成部分，标记 partial                           |  通常不中断 |             是 |      是 |
| 可见性违规        | 阻断 Context View 输出，触发 P0 Event               |      是 |     否，blocked |      是 |
| Patch 目标非法   | reject patch，不写状态                            |      否 |             否 |      是 |
| Memory 写入高风险 | 标记 requires_review，不自动写入                     |      否 |             否 |      是 |
| 证据缺失         | 结论标记低置信度或 unsupported                        |      否 |            可选 |      是 |

---

# 16. MVP 版本设计

## 16.1 最小可用能力

MVP 只需要实现以下能力：

1. Base Meeting State。
2. Stage State。
3. Domain State Extension。
4. Required Field Validation。
5. Context Package Builder。
6. Participant / Service / Supervisor 三类 View 裁剪。
7. Patch-only 写入规则。
8. partial / degraded 标记。
9. Final Output State View。
10. 简单 Memory Commit Plan。

---

## 16.2 MVP 不做哪些高级能力

暂不实现：

1. 复杂状态冲突自动修复。
2. 多版本状态分支合并。
3. 高级认知边界推理。
4. 精细 Token Budget 优化。
5. 全量可视化调试。
6. 自动重跑受影响 Stage。
7. 多会议之间的状态迁移。
8. 复杂安全策略编排。
9. 多 Supervisor 分层审计。

---

## 16.3 最少配置

```yaml
state_model_mvp_config:
  enabled: true
  required_fields:
    meeting_state:
      - meeting_id
      - meeting_type
      - meeting_goal
      - current_stage
    stage_state:
      - stage_id
      - stage_goal
      - status
  visibility:
    participant_agent_view:
      include:
        - meeting_goal
        - stage_goal
        - relevant_domain_summary
        - hard_constraints
    service_agent_view:
      include:
        - meeting_state
        - stage_state
        - domain_state
    supervisor_view:
      include:
        - full_state
  patch_policy:
    write_mode: "patch_only"
  memory_policy:
    persist_final_output: true
    persist_raw_messages: false
```

---

## 16.4 最少数据结构

```yaml
meeting_state:
  meeting_id:
  meeting_type:
  meeting_goal:
  meeting_status:
  current_stage:
  created_at:

stage_state:
  stage_id:
  stage_goal:
  status:
  input_snapshot:
  output:
  partial:
  degraded_reason:

domain_state:
  type:
  payload:

supervision_state:
  warnings:
  risks:

memory_commit_plan:
  should_commit:
  items:
```

---

## 16.5 最少接入模块

MVP 需要接入：

1. Meeting Controller。
2. State Management Agent。
3. Message System。
4. Stage Runtime。
5. Output Generator。
6. 简单 Memory System。

---

## 16.6 MVP 成功标准

| 验证项           | 成功标准                                    |
| ------------- | --------------------------------------- |
| 多会议类型复用       | 至少支持 brainstorm、decision、campaign 三种会议  |
| State 校验      | 缺 required field 能正确标记 partial          |
| Context 裁剪    | Participant Agent 看不到 supervision_state |
| Patch 写入      | 非法 patch 被拒绝                            |
| Final Output  | 能从 final_state_view 生成结构化输出             |
| Memory Commit | 只提交 final_output 和用户偏好，不提交 raw messages |

---

# 17. 完整版本设计

完整版本应支持：

## 17.1 高级配置

```text
每个 Meeting Type 可定义独立 State Extension、Field Policy、Visibility Policy、Memory Policy、Patch Policy。
```

## 17.2 多会议类型适配

支持：

1. 发散型会议：创意推进、头脑风暴。
2. 评价型会议：方案评审、宣发方案评价。
3. 决策型会议：决策会议、圆桌会议。
4. 推演型会议：剧情推演、沙盒推演。
5. 角色模拟型会议：历史人物扮演、小说人物模拟。
6. 安全挑战型会议：红队挑战会议。

## 17.3 复杂策略

包括：

1. 多层 Context Compression。
2. 认知边界过滤。
3. 隐藏信息控制。
4. Evidence Binding。
5. State Conflict Resolution。
6. Runtime Patch Diff。
7. Branch State Management。
8. Memory Pollution Prevention。

## 17.4 监督能力

支持：

1. 状态一致性监督。
2. 可见性违规检测。
3. 证据缺失检测。
4. 评分异常检测。
5. 未来信息泄露检测。
6. 用户目标偏离检测。
7. 高风险状态写入检测。

## 17.5 自动纠偏能力

支持：

```text
检测问题 → 生成 Repair Patch → Controller 触发 Repair Stage → State Manager 写入修复结果
```

## 17.6 可解释性

每个重要结论应能追踪：

```text
Final Output → Decision State → Evaluation State → Candidate State → Stage Output → Agent Message → Evidence Ref
```

## 17.7 可回放

通过：

```text
State Snapshot + Patch Log + Event Log + Context View Trace
```

重建会议执行过程。

## 17.8 可观测性

提供：

1. 当前状态树。
2. State Diff。
3. Agent 可见上下文预览。
4. Patch 审计。
5. Memory Commit 预览。
6. degraded / partial 原因面板。

## 17.9 可扩展性

新增会议类型时，只需新增：

```text
Meeting Type State Extension
Required Field Rule
Visibility Rule
Memory Commit Rule
Patch Policy
Output State View
```

---

# 18. 配置示例

```yaml
meeting_type_template:
  type: "brainstorm"
  name: "头脑风暴会议"
  version: "1.0.0"

  modules:
    state_model_design_module:
      enabled: true
      strategy: "base_state_with_domain_extension"

      base_state:
        required_layers:
          - meeting_state
          - stage_state
          - domain_state
          - candidate_state
          - supervision_state
          - memory_state

      domain_state_extension:
        domain_state_name: "brainstorm_state"
        schema:
          idea_pool:
            raw_ideas: list
            structured_ideas: list
            merged_ideas: list
            rejected_ideas: list
          evaluation_state:
            criteria: list
            results: list
          final_candidates:
            type: list

      required_fields:
        meeting_state:
          - meeting_id
          - meeting_type
          - meeting_goal
          - current_stage
        stage_state:
          - stage_id
          - stage_goal
          - status
        domain_state:
          - idea_pool
          - constraints

      optional_fields:
        domain_state:
          - evaluation_state
          - rejected_ideas
          - quality_reports

      visibility_rules:
        participant_agent_view:
          include:
            - meeting_state.meeting_goal
            - stage_state.stage_goal
            - domain_state.constraints.hard_constraints
            - domain_state.idea_pool.visible_ideas
          exclude:
            - supervision_state
            - evaluation_state.raw_scores
            - memory_state.memory_commit_plan
            - controller_internal_state

        service_agent_view:
          include:
            - meeting_state
            - stage_state
            - domain_state
            - supervision_state.relevant_reports
          exclude:
            - raw_private_reasoning

        supervisor_view:
          include:
            - meeting_state
            - stage_state
            - domain_state
            - candidate_state
            - evaluation_state
            - supervision_state
            - patch_log

        user_visible_view:
          include:
            - meeting_state.meeting_goal
            - stage_state.status
            - domain_state.final_candidates
            - supervision_state.user_visible_warnings
          exclude:
            - controller_internal_state
            - raw_agent_messages
            - hidden_system_task

      context_compression_rules:
        stage_relevance:
          keep_only_fields_needed_by_current_stage: true
        agent_visibility:
          slice_context_by_agent_role: true
        state_reference:
          use_refs_instead_of_full_history: true
        summary_first:
          pass_summary_before_raw_evidence: true
        conflict_sensitive:
          hide_early_scores_during_independent_evaluation: true

      patch_policy:
        write_mode: "patch_only"
        controller_direct_write_allowed: false
        validate_patch_schema: true
        validate_write_permission: true
        conflict_check_required: true

      memory_policy:
        persist:
          - final_output
          - final_candidates
          - user_confirmed_preferences
          - successful_brainstorm_patterns
        do_not_persist:
          - raw_agent_messages
          - temporary_warnings
          - intermediate_scores
          - discarded_ideas
        conditional_persist:
          rejected_ideas:
            when:
              - user_explicitly_rejected
              - repeated_invalid_direction
              - high_risk_direction

      degradation_policy:
        missing_required_field:
          level: "partial"
          continue_allowed: true
          event: "RequiredStateMissingEvent"
        schema_violation:
          level: "blocked"
          continue_allowed: false
          event: "StateSchemaViolationEvent"
        state_conflict:
          level: "degraded"
          continue_allowed: true
          event: "StateConflictDetectedEvent"

      output_state_view:
        final_output_generator:
          include:
            - meeting_state.meeting_goal
            - domain_state.final_candidates
            - evaluation_state.calibrated_summary
            - supervision_state.user_visible_warnings
            - memory_state.memory_commit_summary
```

---

# 19. 工程落地建议

## 19.1 应设计成什么形态

建议设计成：

```text
Runtime Component + Service + Policy Engine
```

不建议设计成单纯 Agent。

原因：

1. 它是系统基础设施，不是普通推理参与者。
2. 它需要稳定、可测试、可配置。
3. 它需要处理 Schema、权限、Patch、版本、状态引用。
4. 它应被 Controller 高频调用。

推荐工程形态：

```text
StateModelService
StateSchemaRegistry
ContextPackageBuilder
VisibilityResolver
PatchValidator
MemoryCommitPlanner
StateVersionManager
```

---

## 19.2 是否需要独立 API

需要。

推荐 API：

```yaml
apis:
  - validate_state(input) -> validation_result
  - build_context_package(input) -> context_package
  - slice_context_view(input) -> context_view
  - validate_patch(input) -> patch_validation_result
  - generate_memory_commit_plan(input) -> memory_commit_plan
  - mark_degraded(input) -> degraded_state
  - diff_state(before, after) -> state_diff
```

---

## 19.3 是否需要异步执行

核心校验应同步执行。

以下可以异步：

1. 大型状态压缩。
2. Memory Commit 规划。
3. 长上下文 Evidence Binding。
4. Debug Snapshot 写入。
5. 可视化 trace 生成。

---

## 19.4 是否需要事件驱动

需要。

状态模型模块应监听：

```text
MeetingCreatedEvent
StageWillStartEvent
AgentInvocationRequestedEvent
AgentOutputReceivedEvent
UserInterventionEvent
StageCompletedEvent
MeetingCompletedEvent
```

并生成：

```text
RequiredStateMissingEvent
ContextViewBuiltEvent
StatePatchRejectedEvent
StateConflictDetectedEvent
MemoryCommitPlanGeneratedEvent
MeetingStateDegradedEvent
```

---

## 19.5 是否需要持久化

需要，但分层持久化：

| 内容                 | 持久化策略                |
| ------------------ | -------------------- |
| Meeting State      | 必须持久化                |
| Stage State        | 必须持久化摘要              |
| Context Package    | 可存 Ref，不一定存全文        |
| Agent Context View | Debug 模式存 Ref / Hash |
| Patch Log          | 必须持久化                |
| Snapshot           | 按策略持久化               |
| Raw Agent Output   | 默认不长期持久化             |
| Final Output       | 必须持久化                |
| Memory Commit Plan | 必须持久化                |

---

## 19.6 是否需要日志

需要。

日志至少包括：

1. State Validation Log。
2. Context View Log。
3. Patch Validation Log。
4. Visibility Violation Log。
5. Degraded State Log。
6. Memory Commit Log。
7. State Diff Log。

---

## 19.7 是否需要可视化调试

完整版本需要。

建议调试界面包括：

1. 当前 State Tree。
2. Stage State Timeline。
3. Agent 可见上下文预览。
4. Hidden Fields 列表。
5. Patch Diff。
6. Memory Commit Preview。
7. partial / degraded 原因链。
8. Event Timeline。

---

## 19.8 是否适合配置化

非常适合。

应配置化的内容：

1. Required Fields。
2. Optional Fields。
3. Visibility Rules。
4. Memory Policy。
5. Patch Policy。
6. Degradation Policy。
7. Context Compression Rules。
8. Output State View。
9. Meeting Type State Extension。

---

## 19.9 和其他模块的依赖关系

```text
Meeting Controller
  ↓ calls
State Model Service
  ↓ uses
State Schema Registry
Visibility Resolver
Context Package Builder
Patch Validator
Memory Commit Planner
State Store
Event Queue
Message System
Memory System
Output Generator
```

---

# 20. 最终总结

```text
状态模型设计模块的本质是：
把 Multi-Agent Meeting System 中分散、动态、跨 Agent、跨 Stage、跨会议类型的状态，统一建模为可校验、可裁剪、可追踪、可持久化、可扩展的运行时状态系统。

它解决的核心问题是：
让会议过程可控、上下文不污染、Agent 可见信息可管理、状态变更可追踪、结果可解释、Memory 不被中间噪声污染，并支持不同会议类型复用同一套状态治理机制。

它最重要的输入是：
Meeting Type Template、Meeting Instance、Current State、Stage Goal、Agent Message、User Intervention、Memory Retrieval Result、Event。

它最重要的输出是：
Validated State、Context Package、Agent Context View、Patch Validation Result、Degraded State、Memory Commit Plan、Final State View。

它和 Controller 的关系是：
Controller 负责流程决策和调度，状态模型模块负责告诉 Controller 当前状态是否完整、是否可继续、应给 Agent 什么上下文、Patch 是否能写入、是否需要 partial / degraded / repair。

它和 Memory / State 的关系是：
State Manager 是唯一正式写入者，状态模型模块定义状态结构、校验规则、可见性规则和 Patch 规则；Memory System 负责长期记忆写入，状态模型模块只生成 memory_commit_plan，防止中间噪声污染长期记忆。

MVP 应该先实现：
Base Meeting State、Stage State、Domain State Extension、Required Field Validation、Context Package Builder、三类 Context View、Patch-only 写入、partial / degraded 标记、Final State View、简单 Memory Commit Plan。

后续可以扩展：
多会议类型状态扩展、复杂可见性策略、认知边界过滤、状态冲突检测、自动 Repair、State Snapshot / Patch 回放、Agent Context Trace、Memory 污染防护、可视化调试和完整可观测性。
```
