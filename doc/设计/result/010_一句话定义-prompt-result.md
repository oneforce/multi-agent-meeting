下面先做概念统一，然后给出完整模块设计。你提供的信息本质上不是某一个具体会议类型，而是在抽象一个所有会议类型都需要复用的 **会议工作流运行时模块**。

---

# 0. 前置统一：重复、冲突与概念修正

你给出的材料里有几个需要先统一的问题：

1. **“一句话定义 模块”目前是占位名**
   你提供的是 10 类会议流程的一句话定义，而不是某个模块的一句话定义。
   我将其统一抽象为：

   ```text
   会议工作流运行时模块
   Meeting Workflow Runtime Module
   ```

2. **“圆桌会议”出现在资料中，但不在最初 10 类列表里**
   圆桌会议更像通用讨论型会议模板，可以作为基础 Meeting Type，而不是本模块本身。

3. **“沙盒推演 / 沙盘推演”命名不一致**
   建议统一为：

   ```text
   沙盒 / 沙盘推演会议
   Simulation Meeting
   ```

4. **“宣发方案 / 宣传方案评价”命名不一致**
   建议统一为：

   ```text
   宣发方案评价会议
   Campaign Evaluation Meeting
   ```

5. **本模块不是 Meeting Controller 本身**
   Controller 负责会议生命周期、主循环、事件调度。
   本模块负责把某个 Meeting Type Template 转换成可执行的 Stage Runtime，并生成 Agent 调用、状态更新、质量检查、输出协议等。

---

# 1. 模块一句话定义

```text
会议工作流运行时模块是一个用于把不同 Meeting Type Template 统一编排成可执行 Stage / Turn / Agent 调用 / State 更新 / Memory 写入 / Output 生成流程的通用服务模块，它负责让多种会议类型以一致的运行时协议被创建、执行、监督、降级、追踪和复用。
```

更短版本：

```text
会议工作流运行时模块是 Multi-Agent Meeting System 中负责“把会议模板变成可执行会议流程”的通用 Runtime 服务模块。
```

---

# 2. 模块在系统中的位置

## 2.1 所属层级

该模块主要位于：

| 系统层级               | 是否属于 | 说明                                                  |
| ------------------ | ---: | --------------------------------------------------- |
| Meeting 管理层        | 部分属于 | 它参与会议实例初始化，但不负责整个会议生命周期                             |
| Runtime 控制层        | 核心属于 | 它负责编排 Stage、Turn、Agent 调用和执行结果                      |
| Agent 服务层          | 部分属于 | 它不扮演与会人员，但会调度 Service Agent                         |
| 监督 / 评估层           | 部分属于 | 它会触发 Quality Gate、Degraded 检查、规则校验                  |
| Memory / Context 层 | 协作关系 | 它读取 Memory，生成 Memory Commit，但不直接管理 Memory           |
| Output / Report 层  | 协作关系 | 它生成结构化 Result Contract，Output Generator 负责最终表达      |
| 配置 / 策略层           | 核心属于 | 它强依赖 Meeting Type Template、Policy、Rule、Stage Config |

## 2.2 与核心对象的关系

| 对象                     | 关系                                                     |
| ---------------------- | ------------------------------------------------------ |
| Meeting Controller     | Controller 调用本模块，本模块返回执行计划、Stage 结果、状态补丁、后续事件          |
| Meeting Type Template  | 本模块读取模板，解析该会议类型的 Stage、Rule、Policy、Service Agent Slot  |
| Meeting Instance       | 本模块基于实例状态执行当前会议，不创建业务意义上的会议目标                          |
| Stage                  | 本模块以 Stage 为核心执行单元                                     |
| Turn                   | 本模块在 Turn Mode 下负责 Turn 输入、Turn 输出、停止条件和收敛策略           |
| Participant Agent      | 本模块不设计具体与会 Agent，只为其构建调用上下文和接收消息                       |
| Service Agent          | 本模块调度 Service Agent 执行理解、评估、监督、收敛、修复等后台任务              |
| Message System         | 本模块消费 Agent Message，生成 Module Message 或 Event          |
| Event Queue            | 本模块可以请求 Controller 投递 Event，但不直接抢占 Event Queue         |
| Memory System          | 本模块读取历史上下文，生成 Memory Commit Proposal                   |
| State Management Agent | 本模块不直接改状态，而是生成 State Patch，由 State Management Agent 应用 |
| Output Generator       | 本模块输出结构化结果，Output Generator 负责面向用户的报告表达                |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

如果没有这个模块，会出现以下问题：

| 问题         | 表现                                        |
| ---------- | ----------------------------------------- |
| 会议流程不可控    | 不同会议类型都变成自由聊天，缺少阶段、停止条件和产物标准              |
| Agent 输出发散 | Agent 各说各话，无法形成结构化结果                      |
| 会议类型难以复用   | 头脑风暴、决策会议、红队会议各自写一套流程，无法共享 Runtime        |
| 信息无法复用     | 每次会议都从零开始，历史结论、约束、风险、状态无法沉淀               |
| 决策不可追踪     | 无法知道某个结论来自哪个 Stage、哪个 Agent、哪条证据          |
| 上下文污染      | 所有 Agent 共享过多上下文，导致角色越界、历史穿越、剧情失真         |
| 结果无法解释     | 最终报告只有结论，没有过程、依据、分歧、风险和降级说明               |
| 用户难以干预     | 用户只能中断聊天，不能对 Stage、Goal、Agent、Rule 做结构化干预 |

## 3.2 工程角度

它应该被独立模块化，因为：

| 工程原因              | 说明                                                            |
| ----------------- | ------------------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 不应该内置所有会议类型的细节流程                                   |
| 避免逻辑散落            | Stage 规则、Agent 调用、Quality Gate、Memory 写入不能散落在各 Agent Prompt 中 |
| 支持配置化             | 不同 Meeting Type 只需要配置 Stage、Policy、Rule，而不是重写 Runtime         |
| 支持多会议类型复用         | 决策、评审、推演、头脑风暴可以共享执行协议                                         |
| 支持状态隔离            | 临时状态、Stage 状态、Meeting 状态、Memory 可以分层管理                        |
| 支持日志与回放           | 每次 Stage 执行、Agent 调用、Rule 命中都可记录                              |
| 支持扩展              | 后续可以增加新会议类型、新 Skill、新 Quality Gate、新发言策略                      |

---

# 4. 模块核心职责

| 职责                     | 说明                                               | 输入                                             | 输出                               | 触发时机                |
| ---------------------- | ------------------------------------------------ | ---------------------------------------------- | -------------------------------- | ------------------- |
| 会议类型运行时绑定              | 将 Meeting Type Template 绑定到当前 Meeting Instance   | meeting_type、template、instance                 | runtime_profile                  | Meeting 创建后         |
| Stage 执行计划生成           | 根据当前 Stage 配置生成执行步骤、Agent 调用顺序、Quality Gate      | stage_config、state、memory                      | stage_execution_plan             | Stage 开始前           |
| Stage Context 构建       | 为当前 Stage 构造最小必要上下文                              | user_input、state、memory、previous_outputs       | stage_context_package            | Stage 执行前           |
| Service Agent 调度       | 调用理解、评估、监督、收敛、风险检查等 Service Agent                | execution_plan、context                         | service_agent_tasks              | Stage 执行中           |
| Participant Agent 调用准备 | 为与会 Agent 生成调用上下文，但不定义其人格或业务能力                   | participant_match_rule、context_visibility_rule | agent_call_context               | 需要 Participant 发言时  |
| Message 归一化            | 将 Agent 输出转为统一 Module Message / Action Candidate | raw_agent_message                              | normalized_message               | Agent 返回后           |
| Quality Gate 检查        | 检查输出是否满足 Stage Output Rule、证据要求、边界约束             | stage_output、rules                             | pass / partial / degraded / fail | Stage 结束前           |
| State Patch 生成         | 根据 Stage 结果生成状态更新提案                              | messages、stage_result                          | state_patch_proposal             | Stage 结束后           |
| Memory Commit 生成       | 判断哪些内容需要写入长期或会议级 Memory                          | stage_result、memory_policy                     | memory_commit_proposal           | Stage 结束后或会议结束时     |
| Event 发射请求             | 生成后续事件，如进入下一 Stage、触发修复、触发用户确认                   | rule_result、stage_result                       | event_emit_request               | 规则命中后               |
| Result Contract 生成     | 生成给 Controller / Output Generator 使用的结构化结果       | stage_result、quality_status                    | module_result                    | Stage / Meeting 结束时 |
| Degraded 处理            | 在输入缺失、Agent 无响应、规则冲突等情况下生成降级结果                   | error、state、policy                             | degraded_record、fallback_result  | 异常发生时               |

---

# 5. 模块不负责什么

```text
该模块不负责：

1. 不负责设计具体与会人员 Agent
   例如 CEO Agent、专家 Agent、历史人物 Agent、小说人物 Agent、NPC Agent。

2. 不负责决定用户真正想要什么
   用户意图解析可以由 Intake / Request Understanding Agent 完成，本模块只消费解析结果。

3. 不负责 Meeting Controller 的主循环
   Controller 负责会议生命周期、事件队列、暂停、恢复、终止。

4. 不直接修改全局 State
   本模块只生成 State Patch Proposal，由 State Management Agent 校验并写入。

5. 不直接写入 Memory
   本模块只生成 Memory Commit Proposal，由 Memory System 执行去重、压缩、持久化。

6. 不负责最终自然语言报告渲染
   它输出结构化 Result Contract，Output Generator 负责最终报告。

7. 不替代 Judge / Supervisor 类模块
   它可以触发监督、消费监督结果，但不一定亲自完成所有评判。

8. 不负责底层 LLM 调用细节
   LLM 调用由 Agent Runtime / Model Gateway / Tool Runtime 负责。
```

边界关系：

| 模块                     | 边界                             |
| ---------------------- | ------------------------------ |
| Meeting Controller     | Controller 调用本模块；本模块不拥有主循环     |
| Participant Agent      | 本模块只调度和包装上下文，不定义角色             |
| Service Agent          | 本模块调度 Service Agent，不把所有服务能力写死 |
| Memory System          | 本模块提出写入建议，不做最终 Memory 管理       |
| State Management Agent | 本模块生成状态补丁，不直接应用状态              |
| Output Generator       | 本模块生成结构化数据，不负责最终文案             |
| Judge / Supervisor     | 本模块调用监督能力，不替代全部监督逻辑            |

---

# 6. 核心概念抽象

| 概念                     | 定义                             | 作用                                 | 是否入 State | 是否入 Memory |  是否用户可见 |
| ---------------------- | ------------------------------ | ---------------------------------- | --------: | ---------: | ------: |
| Runtime Profile        | 某会议类型在当前实例中的运行时配置快照            | 固定本次会议执行规则                         |         是 |          否 |    部分可见 |
| Stage Execution Plan   | 当前 Stage 的执行计划                 | 决定调用哪些 Agent、规则和 Skill             |         是 |          否 |      内部 |
| Stage Context Package  | 当前 Stage 给 Agent / Skill 的上下文包 | 控制上下文最小化与可见性                       |         是 |          否 |      内部 |
| Service Agent Slot     | 模板中声明的服务能力槽位                   | 解耦具体 Agent 和能力需求                   |         是 |          否 |      内部 |
| Participant Match Rule | 当前 Stage 如何选择与会 Agent          | 控制哪些与会者参与                          |         是 |          否 | 内部或调试可见 |
| Quality Gate           | Stage 输出是否达标的检查机制              | 保证输出质量                             |         是 |         部分 |    部分可见 |
| Degraded Record        | 降级、缺失、异常记录                     | 让最终结果可解释                           |         是 |         部分 |       是 |
| State Patch Proposal   | 状态更新提案                         | 交给 State Management Agent 应用       |         是 |          否 |      内部 |
| Memory Commit Proposal | 记忆写入提案                         | 交给 Memory System 持久化               |         是 |          是 |    部分可见 |
| Event Emit Request     | 后续事件触发请求                       | 驱动下一步流程                            |         是 |          否 |      内部 |
| Result Contract        | 模块输出的结构化结果协议                   | 给 Controller 和 Output Generator 使用 |         是 |          是 |       是 |
| Trace Record           | 执行轨迹记录                         | 调试、回放、审计                           |         是 |         可选 |    调试可见 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
module_config:
  module_id: meeting_workflow_runtime              # 必填，系统生成
  module_name: Meeting Workflow Runtime Module     # 必填，系统生成
  version: "1.0.0"                                 # 必填，系统生成
  enabled: true                                    # 必填，模板配置

  supported_meeting_types:                         # 必填，模板配置
    - creative_development
    - proposal_review
    - red_team_challenge
    - plot_simulation
    - decision_meeting
    - historical_roleplay
    - sandbox_simulation
    - brainstorm
    - novel_character_simulation
    - campaign_evaluation

  execution_mode: stage_driven                     # 必填，可选：stage_driven / event_driven / hybrid

  policies:
    stage_selection_policy: template_order         # 必填
    agent_invocation_policy: slot_based            # 必填
    context_policy: minimal_required_context       # 必填
    quality_policy: gate_before_stage_commit       # 必填
    degraded_policy: partial_continue              # 必填
    state_write_policy: patch_proposal_only        # 必填
    memory_write_policy: commit_proposal_only      # 必填
    event_emit_policy: controller_mediated         # 必填

  rules:
    trigger_rules: []                              # 可选，系统或模板配置
    completion_rules: []                           # 必填，模板配置
    visibility_rules: []                           # 必填，模板配置
    conflict_rules: []                             # 可选
    fallback_rules: []                             # 可选
    user_intervention_rules: []                    # 可选

  service_slots:
    - slot_id: request_understanding               # 必填
      required: true
      capability: understand_meeting_request
      fallback: simple_parser

    - slot_id: quality_gate
      required: true
      capability: evaluate_stage_output
      fallback: schema_validation_only

  persistence:
    persist_stage_plan: true                       # 必填
    persist_quality_result: true                   # 必填
    persist_degraded_record: true                  # 必填
    persist_trace: true                            # 可选
```

## 7.2 Module State

```yaml
module_state:
  module_run_id: string                            # 必填，系统生成
  meeting_id: string                               # 必填，系统生成
  meeting_type: string                             # 必填，系统生成
  current_stage_id: string                         # 可选，系统生成
  current_turn_id: string                          # 可选，系统生成

  lifecycle_status:                                # 必填，系统生成
    status: initialized                            # initialized / running / waiting / completed / degraded / failed
    reason: string                                 # 可选

  active_runtime_profile:
    template_id: string                            # 必填
    template_version: string                       # 必填
    policy_snapshot_ref: string                    # 必填

  stage_cursor:
    current_index: 0                               # 必填
    completed_stage_ids: []                        # 必填
    pending_stage_ids: []                          # 必填
    skipped_stage_ids: []                          # 可选

  context_refs:
    user_input_ref: string                         # 必填
    state_snapshot_ref: string                     # 必填
    memory_snapshot_refs: []                       # 可选
    previous_stage_output_refs: []                 # 可选

  execution_records:
    agent_call_refs: []                            # 系统生成
    message_refs: []                               # 系统生成
    event_refs: []                                 # 系统生成
    tool_call_refs: []                             # 系统生成

  quality_status:
    current_gate_status: unchecked                 # unchecked / pass / partial / degraded / fail
    failed_rules: []                               # 可选
    warnings: []                                   # 可选

  degraded_records: []                             # 系统生成
  state_patch_refs: []                             # 系统生成
  memory_commit_refs: []                           # 系统生成
```

## 7.3 Module Input

```yaml
module_input:
  input_id: string                                 # 必填，系统生成
  source: controller                               # 必填，controller / event / stage / message

  user_input:
    raw_request: string                            # 可选，用户提供
    goal: string                                   # 可选，用户提供或系统生成
    constraints: []                                # 可选，用户提供
    materials: []                                  # 可选，用户提供

  meeting_template:
    template_id: string                            # 必填，系统提供
    meeting_type: string                           # 必填，系统提供
    stages: []                                     # 必填，模板配置
    policies: {}                                   # 必填，模板配置

  meeting_instance:
    meeting_id: string                             # 必填，系统生成
    status: string                                 # 必填，系统生成
    participant_agent_refs: []                     # 可选
    service_agent_refs: []                         # 必填

  stage_input:
    stage_id: string                               # 可选
    stage_goal: string                             # 可选
    required_inputs: []                            # 可选
    previous_outputs: []                           # 可选

  state_input:
    meeting_state_ref: string                      # 必填
    stage_state_ref: string                        # 可选
    domain_state_ref: string                       # 可选

  memory_input:
    memory_query_results: []                       # 可选
    memory_refs: []                                # 可选

  event_input:
    event_id: string                               # 可选
    event_type: string                             # 可选
    payload: {}                                    # 可选
```

## 7.4 Module Output

```yaml
module_output:
  output_id: string                                # 必填，系统生成
  module_run_id: string                            # 必填
  meeting_id: string                               # 必填
  stage_id: string                                 # 可选

  controller_directive:
    action: continue                               # continue / wait / retry / skip_stage / degrade / pause / terminate
    reason: string                                 # 可选
    next_stage_id: string                          # 可选

  stage_package:
    stage_execution_plan_ref: string               # 可选
    stage_context_ref: string                      # 可选
    stage_result_ref: string                       # 可选

  agent_requests:
    - request_id: string                           # 系统生成
      target_agent_ref: string                     # 系统生成
      agent_type: service                          # service / participant
      context_ref: string                          # 系统生成
      expected_output_schema_ref: string           # 系统生成

  state_patches:
    - patch_id: string                             # 系统生成
      patch_type: update_stage_state
      target_state_layer: stage_state
      payload: {}

  memory_commits:
    - commit_id: string                            # 系统生成
      memory_type: meeting_summary
      visibility: internal
      payload: {}

  events_to_emit:
    - event_type: stage_completed
      priority: normal
      payload: {}

  result_payload:
    status: pass                                   # pass / partial / degraded / failed
    summary: string
    structured_result: {}
    evidence_refs: []
    warnings: []

  user_visible_output:
    visible: true
    summary: string
    warnings: []
    degraded_notes: []

  internal_trace:
    trace_ref: string
    debug_notes: []
```

## 7.5 Module Event

```yaml
module_event:
  event_id: string
  event_type: module.stage_plan_created            # 示例
  source_module: meeting_workflow_runtime
  target: controller
  priority: normal                                 # low / normal / high / critical
  timestamp: string
  payload:
    meeting_id: string
    stage_id: string
    status: string
    refs: []
```

常见事件类型：

```yaml
event_types:
  - module.runtime_profile_bound
  - module.stage_plan_created
  - module.stage_context_ready
  - module.agent_request_created
  - module.message_normalized
  - module.quality_gate_passed
  - module.quality_gate_failed
  - module.state_patch_proposed
  - module.memory_commit_proposed
  - module.stage_result_ready
  - module.degraded
  - module.failed
```

## 7.6 Module Message

```yaml
module_message:
  message_id: string
  message_type: runtime_instruction                # runtime_instruction / quality_warning / state_patch_notice / degraded_notice
  source: meeting_workflow_runtime
  target: controller                               # controller / service_agent / participant_agent / state_agent / output_generator
  visibility: internal                             # internal / debug / user_visible
  payload:
    meeting_id: string
    stage_id: string
    content: {}
  metadata:
    created_at: string
    correlation_id: string
    trace_id: string
```

## 7.7 Module Result

```yaml
module_result:
  result_id: string
  meeting_id: string
  stage_id: string
  result_type: stage_result                        # stage_result / turn_result / meeting_result
  status: pass                                     # pass / partial / degraded / failed
  output_contract:
    title: string
    summary: string
    structured_sections: []
    evidence_refs: []
    decision_records: []
    risk_records: []
    action_items: []
  quality:
    gate_status: pass
    rule_results: []
    warnings: []
  persistence:
    state_patch_refs: []
    memory_commit_refs: []
    trace_ref: string
```

## 7.8 Module Error / Degraded State

```yaml
module_degraded_state:
  degraded_id: string
  meeting_id: string
  stage_id: string
  severity: low                                    # low / medium / high / critical
  category: input_missing                          # input_missing / agent_timeout / memory_failure / rule_conflict / output_invalid
  description: string
  affected_outputs: []
  fallback_used: string
  user_visible: true
  recovery_options:
    - continue_with_partial
    - request_user_input
    - skip_optional_stage
    - terminate_meeting
  created_at: string
```

---

# 8. 输入与输出设计

## 8.1 输入

| 输入来源                | 输入内容                                                  | 是否用户可见 | 用途                                  |
| ------------------- | ----------------------------------------------------- | -----: | ----------------------------------- |
| 用户输入                | 目标、问题、材料、约束、偏好                                        |      是 | 生成 Meeting Instance 和 Stage Context |
| Meeting Template 输入 | Stage 列表、规则、策略、服务能力槽位                                 |     部分 | 决定运行方式                              |
| Meeting Instance 输入 | meeting_id、当前状态、Agent 引用、运行参数                         |     内部 | 定位当前会议                              |
| Stage 输入            | stage_id、stage_goal、required_inputs、output_rule       |     部分 | 生成 Stage Execution Plan             |
| Agent Message 输入    | Agent 输出、Action Candidate、证据引用                        |     部分 | 归一化、质检、状态更新                         |
| Memory 输入           | 历史会议记录、长期偏好、领域知识、已沉淀结论                                |  内部或部分 | 构造上下文                               |
| State 输入            | Meeting State、Stage State、Domain State、Agent State 引用 |     内部 | 保证执行一致性                             |
| Event 输入            | 用户干预、Stage 完成、Agent 失败、规则触发事件                         |     内部 | 驱动模块执行                              |

## 8.2 输出

| 输出对象                     | 输出内容                                             | 用途            |
| ------------------------ | ------------------------------------------------ | ------------- |
| 给 Controller             | controller_directive、events_to_emit、stage_result | 决定下一步流程       |
| 给 Stage                  | stage_execution_plan、stage_context_package       | 执行当前 Stage    |
| 给 Agent                  | agent_call_context、expected_output_schema        | 控制 Agent 输入输出 |
| 给 Memory                 | memory_commit_proposal                           | 持久化有价值结果      |
| 给 State Management Agent | state_patch_proposal                             | 更新状态          |
| 给 Output Generator       | result_contract、structured_sections、warnings     | 生成最终报告        |
| 给用户                      | 阶段摘要、最终结果、降级说明、可解释结论                             | 产品展示          |
| 系统内部                     | trace、debug、rule_result、agent_call_ref           | 调试、回放、审计      |

---

# 9. 运行流程设计

```text
Step 1：接收输入
Step 2：解析当前 Meeting / Stage 状态
Step 3：绑定 Runtime Profile
Step 4：生成 Stage Execution Plan
Step 5：构建 Stage Context Package
Step 6：生成 Agent / Skill 调用请求
Step 7：接收并归一化 Agent Message
Step 8：执行 Quality Gate / Rule Check
Step 9：生成 Stage Result / Module Result
Step 10：生成 State Patch Proposal
Step 11：生成 Memory Commit Proposal
Step 12：向 Controller 返回 Directive
Step 13：必要时请求触发后续 Event
```

## 9.1 分阶段说明

| Step              | 触发条件                 | 处理逻辑                                  | 产物                     | partial / degraded 处理 |
| ----------------- | -------------------- | ------------------------------------- | ---------------------- | --------------------- |
| 1. 接收输入           | Controller 调用模块      | 校验输入完整性                               | module_input           | 缺必填字段则 partial        |
| 2. 解析状态           | Meeting 创建或 Stage 开始 | 读取 Meeting / Stage / Memory 引用        | state_snapshot         | 状态缺失则 degraded        |
| 3. 绑定 Profile     | Meeting Type 已确定     | 合并模板配置和实例参数                           | runtime_profile        | 模板缺失则失败               |
| 4. 生成计划           | Stage 即将执行           | 解析 Stage Rule、Agent Slot、Quality Gate | stage_execution_plan   | 可选 Slot 缺失则 partial   |
| 5. 构建上下文          | Agent 调用前            | 按 Visibility Rule 组装上下文               | context_package        | Memory 失败则使用当前状态      |
| 6. 调用准备           | 计划生成后                | 生成 Agent Request                      | agent_requests         | Agent 不可用则使用 fallback |
| 7. 消息归一化          | Agent 返回后            | 转换为标准 Message / Action Candidate      | normalized_message     | 格式不合规则触发修复或丢弃         |
| 8. 质量检查           | Stage 输出前            | 检查 schema、证据、边界、完成条件                  | quality_result         | 未达标则 degraded 或 retry |
| 9. 生成结果           | Quality Gate 后       | 生成结构化 Stage Result                    | module_result          | 附带 warnings           |
| 10. State Patch   | Stage Result 生成后     | 生成状态更新提案                              | state_patch_proposal   | 冲突则交由 State Agent     |
| 11. Memory Commit | Stage / Meeting 结束   | 生成记忆写入提案                              | memory_commit_proposal | 低置信内容不写入              |
| 12. 返回 Controller | 每轮模块执行结束             | 返回下一步建议                               | controller_directive   | 可建议 pause / terminate |
| 13. 触发 Event      | 规则命中                 | 请求投递 Event                            | event_emit_request     | 由 Controller 决定是否投递   |

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                     | 需要增强的能力               | 典型输入           | 典型输出               |
| ------ | -------------------------- | --------------------- | -------------- | ------------------ |
| 创意推进   | 组织理解、发散、补全、评估、收敛、方案化 Stage | 发散控制、创意聚类、价值评估        | 初始创意、目标用户、限制条件 | 创意池、候选方向、方案草案、行动计划 |
| 方案评审   | 编排材料检查、多维评估、风险发现、修改建议      | 评审维度生成、证据引用、问题分级      | 方案文档、目标、评审标准   | 评审结论、风险清单、修改建议、行动项 |
| 红队挑战会议 | 编排对象建模、威胁建模、假设挑战、防御建议      | 对抗推理、失败路径发现、风险优先级     | 产品 / 架构 / 决策方案 | 攻击面、失败路径、关键风险、防御建议 |
| 剧情推演   | 编排剧情状态、因果链、角色认知边界、后果更新     | 时间线管理、因果一致性、剧情约束      | 当前剧情、世界规则、推演目标 | 后续剧情、状态变化、冲突检查     |
| 决策会议   | 编排候选方案、评价标准、风险、分歧、共识       | 多准则决策、权重、分歧收敛         | 决策问题、候选方案、约束   | 推荐决策、理由、风险、备选方案    |
| 历史人物扮演 | 编排历史时间点、史实边界、人物状态、语言风格监督   | 时代认知边界、史实一致性          | 历史人物、时间点、任务    | 符合历史边界的回应或互动       |
| 沙盒推演   | 编排行动—反应—后果—状态更新循环          | 回合制状态推进、行动解析、后果评估     | 局势、参与方、初始状态    | 回合记录、局势变化、风险趋势     |
| 头脑风暴   | 编排发散、去重、聚类、筛选、收敛           | Idea Pool 管理、质量门、创意组合 | 主题、目标、限制       | 创意列表、优先级、组合方案      |
| 小说人物模拟 | 编排章节状态、人物认知、关系状态、剧情一致性     | 人物状态管理、认知边界、叙事一致性     | 小说文本、章节、人物状态   | 可信行为、对话、后续推演       |
| 宣发方案评价 | 编排目标理解、受众匹配、品牌一致性、风险审查     | 传播效果评估、品牌风险、用户匹配      | 宣发方案、目标用户、渠道   | 评分、风险、优化建议、传播策略    |

---

# 11. 需要的 Skill 设计

| Skill                         | 作用                       | 输入                             | 输出                 | 适用场景               | 可复用性 |
| ----------------------------- | ------------------------ | ------------------------------ | ------------------ | ------------------ | ---- |
| Request Normalization Skill   | 将用户输入归一化为会议请求            | raw_request、materials          | normalized_request | 所有会议               | 高    |
| Template Binding Skill        | 绑定 Meeting Type Template | meeting_type、template_config   | runtime_profile    | 所有会议               | 高    |
| Stage Planning Skill          | 生成 Stage 执行计划            | stage_config、state             | execution_plan     | 所有 Stage           | 高    |
| Context Packaging Skill       | 构建最小必要上下文                | state、memory、visibility_rule   | context_package    | Agent 调用前          | 高    |
| Service Agent Routing Skill   | 选择合适 Service Agent Slot  | capability_need、agent_registry | agent_request      | 多 Service Agent 场景 | 高    |
| Message Normalization Skill   | 将 Agent 输出转成标准消息         | raw_agent_output               | normalized_message | Agent 返回后          | 高    |
| Quality Gate Evaluation Skill | 检查输出是否达标                 | stage_output、rules             | quality_result     | Stage 结束前          | 高    |
| Evidence Linking Skill        | 绑定结论与来源                  | claims、source_refs             | evidence_map       | 评审、决策、红队           | 高    |
| Risk & Assumption Check Skill | 检查风险和隐含假设                | proposal、state、rules           | risk_records       | 决策、红队、评审           | 高    |
| Consensus Convergence Skill   | 收敛分歧和结论                  | opinions、criteria              | consensus_result   | 决策、圆桌、评审           | 高    |
| State Patch Compose Skill     | 生成状态更新提案                 | stage_result                   | state_patch        | 推演、剧情、沙盒           | 高    |
| Memory Commit Planning Skill  | 判断哪些内容需要入 Memory         | result、policy                  | memory_commit      | 所有会议               | 高    |
| Degraded Handling Skill       | 处理异常和降级                  | error、policy                   | degraded_record    | 所有会议               | 高    |
| Output Contract Build Skill   | 生成结构化输出协议                | stage_result、quality           | result_contract    | 所有会议               | 高    |
| Trace Building Skill          | 记录可回放轨迹                  | execution_records              | trace_record       | 调试、审计              | 中高   |

---

# 12. Policy / Rule 设计

## 12.1 结构化规则模型

```yaml
runtime_rules:
  - rule_id: stage_required_input_check
    rule_type: validation
    priority: high
    trigger:
      event_type: stage_started
    condition:
      required_inputs_missing: true
    action:
      mark_partial: true
      emit_event: module.degraded
      controller_directive: continue_with_partial
    visibility: user_visible

  - rule_id: quality_gate_before_commit
    rule_type: quality_gate
    priority: high
    trigger:
      event_type: stage_output_ready
    condition:
      output_schema_valid: false
    action:
      request_repair: true
      max_repair_attempts: 1
      fallback: mark_degraded
    visibility: internal

  - rule_id: state_write_via_patch
    rule_type: state_write
    priority: critical
    trigger:
      event_type: stage_result_ready
    condition:
      state_update_needed: true
    action:
      create_state_patch_proposal: true
      direct_state_mutation: false
    visibility: internal
```

## 12.2 规则类型

| 规则类型         | 作用                                    |
| ------------ | ------------------------------------- |
| 触发规则         | 决定模块什么时候运行                            |
| 选择规则         | 决定使用哪个 Stage、Skill、Service Agent Slot |
| 优先级规则        | 多个规则同时命中时决定执行顺序                       |
| 冲突处理规则       | 处理 State、Memory、Agent 输出冲突            |
| 降级规则         | 决定 partial、degraded、failed 的处理方式      |
| 完成判断规则       | 判断 Stage / Turn / Meeting 是否完成        |
| 可见性规则        | 决定哪些上下文、结果、警告用户可见                     |
| 写入 Memory 规则 | 决定哪些结果值得长期保存                          |
| 写入 State 规则  | 决定哪些内容形成 State Patch                  |
| 用户干预规则       | 决定用户中断、修改、追加信息如何影响流程                  |

## 12.3 推荐默认 Policy

```yaml
default_policies:
  trigger_policy:
    run_on:
      - meeting_created
      - stage_started
      - agent_message_received
      - stage_output_ready
      - user_intervention_received
      - meeting_finalizing

  selection_policy:
    stage_selection: template_order
    service_agent_selection: capability_slot_first
    fallback_selection: default_service_agent

  priority_policy:
    order:
      - safety_and_boundary
      - state_consistency
      - required_input
      - quality_gate
      - memory_write
      - output_generation

  conflict_policy:
    state_conflict: delegate_to_state_management_agent
    rule_conflict: highest_priority_wins
    memory_conflict: write_as_candidate_not_fact
    agent_output_conflict: preserve_disagreement

  degraded_policy:
    missing_optional_input: continue_with_warning
    missing_required_input: mark_partial
    service_agent_unavailable: use_fallback
    quality_gate_failed: repair_once_then_degrade
    critical_state_conflict: pause_or_terminate

  completion_policy:
    stage_complete_when:
      - required_outputs_exist
      - quality_gate_pass_or_degraded
      - state_patch_generated_if_needed
    meeting_complete_when:
      - final_stage_completed
      - final_result_contract_generated

  visibility_policy:
    user_visible:
      - final_summary
      - stage_summary
      - degraded_notes
      - key_risks
      - decision_records
    internal_only:
      - raw_agent_calls
      - hidden_task
      - rule_debug
      - prompt_trace

  memory_write_policy:
    write_when:
      - final_decision
      - stable_user_preference
      - reusable_evaluation_criteria
      - important_risk_record
      - canonical_stage_output
    do_not_write:
      - invalid_action
      - low_confidence_guess
      - raw_failed_output
      - temporary_debug_context

  state_write_policy:
    write_via: state_patch_proposal
    direct_mutation_allowed: false

  user_intervention_policy:
    allowed:
      - pause_meeting
      - add_context
      - add_participant_agent
      - adjust_goal_before_start
      - request_regeneration
    restricted:
      - modify_hidden_task
      - bypass_required_quality_gate
      - directly_edit_system_state
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Controller 在以下时机调用本模块：

1. Meeting 创建后
2. Meeting Type Template 绑定时
3. 每个 Stage 开始前
4. 每个 Turn 开始前
5. Agent Message 返回后
6. Stage Output 准备提交前
7. 用户干预发生后
8. Memory / State 需要更新前
9. Meeting Final Result 生成前
10. 发生异常、超时、冲突时

## 13.2 Controller 给它什么输入

```yaml
controller_to_module:
  meeting_instance: {}
  meeting_type_template: {}
  current_stage: {}
  current_state_refs: {}
  memory_refs: []
  agent_registry_refs: []
  latest_messages: []
  latest_event: {}
  user_intervention: {}
```

## 13.3 它返回什么结果

```yaml
module_to_controller:
  directive:
    action: continue
    next_stage_id: string
    degraded: false

  agent_requests: []
  state_patch_proposals: []
  memory_commit_proposals: []
  events_to_emit: []
  result_contract: {}
  warnings: []
  trace_ref: string
```

## 13.4 Controller 如何解释它的结果

| 模块返回       | Controller 行为               |
| ---------- | --------------------------- |
| continue   | 进入下一步                       |
| wait       | 等待 Agent / 用户 / 工具结果        |
| retry      | 重新执行当前步骤                    |
| skip_stage | 跳过非关键 Stage                 |
| degrade    | 标记会议 partial / degraded 后继续 |
| pause      | 暂停会议，等待用户或系统处理              |
| terminate  | 终止会议并生成失败记录                 |

## 13.5 是否能主动触发 Event

本模块不直接操作 Event Queue，但可以返回：

```yaml
events_to_emit:
  - event_type: module.quality_gate_failed
  - event_type: stage.completed
  - event_type: memory.commit_requested
  - event_type: state.patch_requested
```

最终是否投递，由 Controller 决定。

## 13.6 是否能修改 State

不能直接修改。
只能生成：

```text
State Patch Proposal
```

然后由 State Management Agent 校验、合并、写入。

## 13.7 是否能影响 Stage 流程

可以。它可以建议：

1. 进入下一 Stage
2. 重跑当前 Stage
3. 插入修复 Stage
4. 跳过可选 Stage
5. 标记 Stage partial
6. 将 Meeting 降级
7. 暂停或终止会议

## 13.8 是否能终止 / 暂停 / 降级会议

它不能直接终止会议，但可以向 Controller 返回：

```yaml
controller_directive:
  action: terminate
  reason: critical_state_conflict
```

Controller 最终执行。

---

# 14. 和 Memory / State 的关系

## 14.1 需要读取的 State

| State 层                 | 读取内容                                             |
| ----------------------- | ------------------------------------------------ |
| Meeting State           | meeting_id、meeting_type、goal、status、stage cursor |
| Stage State             | 当前 Stage 输入、输出、完成状态                              |
| Turn State              | 当前轮次、发言记录、停止条件                                   |
| Agent State             | Agent 可用性、角色引用、调用状态                              |
| Domain State            | 剧情状态、方案状态、决策对象、风险对象等                             |
| Runtime State           | 模块执行状态、Quality Gate 状态                           |
| User Intervention State | 用户追加信息、暂停、修改请求                                   |

## 14.2 需要写入的 State

本模块只生成写入提案：

| 写入目标           | 内容                                              |
| -------------- | ----------------------------------------------- |
| Stage State    | stage_result_ref、quality_status、degraded_status |
| Meeting State  | completed_stage_refs、current_stage_cursor       |
| Runtime State  | execution_plan_ref、trace_ref、module_status      |
| Domain State   | 剧情变化、决策结论、风险记录、创意池变化等                           |
| Degraded State | 缺失、失败、降级说明                                      |

## 14.3 需要读取的 Memory

| Memory 类型                | 用途                     |
| ------------------------ | ---------------------- |
| Meeting History Memory   | 复用历史会议结论               |
| User Preference Memory   | 读取用户长期偏好               |
| Domain Knowledge Memory  | 读取领域背景                 |
| Template Memory          | 读取历史模板表现和默认配置          |
| Agent Performance Memory | 读取 Service Agent 可靠性记录 |
| Decision / Risk Memory   | 复用过往决策和风险模式            |

## 14.4 需要写入的 Memory

| Memory 类型              | 写入内容            |
| ---------------------- | --------------- |
| Meeting Summary Memory | 会议摘要            |
| Stage Output Memory    | 关键 Stage 产物     |
| Decision Record Memory | 决策依据、候选方案、最终选择  |
| Risk Memory            | 高价值风险、失败路径、防御建议 |
| Idea Memory            | 创意池、收敛方案        |
| Simulation Memory      | 推演状态变化、关键事件     |
| User Preference Memory | 用户明确表达的长期偏好     |

## 14.5 临时上下文、长期保存、调试记录

| 内容                    | 类型              |   是否长期保存 |
| --------------------- | --------------- | -------: |
| Agent 当前调用上下文         | 临时上下文           |        否 |
| Stage Context Package | Stage 状态        |       可选 |
| Stage Result          | 会议状态 / Memory   |        是 |
| Quality Gate Result   | 调试 / 审计         |        是 |
| Degraded Record       | 状态 / 用户可见       |        是 |
| Raw Agent Output      | 调试记录            |       可选 |
| Invalid Action        | 调试记录            | 否，除非审计需要 |
| Final Result Contract | Memory / Output |        是 |

---

# 15. 失败、异常和降级机制

| 异常情况              | 处理方式                            |          是否中断会议 | 是否标记 partial | 是否写入日志 |
| ----------------- | ------------------------------- | --------------: | -----------: | -----: |
| 输入缺失              | 缺可选输入则继续；缺必填输入则 partial 或请求用户补充 |      否，除非关键输入缺失 |            是 |      是 |
| 输出不合规             | 尝试一次结构修复；失败后 degraded           |               否 |            是 |      是 |
| 状态冲突              | 交给 State Management Agent 解决    |           视严重程度 |            是 |      是 |
| Agent 无响应         | 使用 fallback Agent 或跳过非关键 Slot   |    否，除非关键 Agent |            是 |      是 |
| Memory 检索失败       | 使用当前 State 和用户输入继续              |               否 |            是 |      是 |
| 规则冲突              | 按 priority_policy 处理            |   否，除非 critical |           可选 |      是 |
| 超时                | 停止当前调用，使用已有结果生成 partial         | 否，除非核心 Stage 超时 |            是 |      是 |
| Service Slot 缺失   | 使用 fallback Skill 或标记能力缺失       |               否 |            是 |      是 |
| Quality Gate 失败   | 修复一次，失败则 degraded               |               否 |            是 |      是 |
| Event 投递失败        | Controller 重试或记录失败              |           视事件类型 |           可选 |      是 |
| State Patch 被拒绝   | 保留 Stage Result，但标记状态未提交        |            否或暂停 |            是 |      是 |
| Memory Commit 被拒绝 | 不影响会议继续，记录未写入                   |               否 |            否 |      是 |

---

# 16. MVP 版本设计

## 16.1 MVP 最小能力

MVP 只实现以下能力：

1. 读取 Meeting Type Template
2. 按固定 Stage 顺序执行
3. 为每个 Stage 生成 Stage Context
4. 调用固定 Service Agent Slot
5. 接收 Agent Message
6. 做基础 Schema 校验
7. 生成 Stage Result
8. 生成 State Patch Proposal
9. 生成 Final Result Contract
10. 记录 partial / degraded

## 16.2 MVP 不做的高级能力

MVP 暂不做：

1. 动态 Stage 插入
2. 复杂 Agent 选择策略
3. 多轮自动修复
4. Agent 性能评分
5. 高级 Memory 检索规划
6. 可视化回放
7. 自动会议类型推荐
8. 多策略 A/B 测试
9. 复杂冲突解决
10. 跨会议长期优化

## 16.3 MVP 最少配置

```yaml
mvp_required_config:
  meeting_type: string
  stages:
    - stage_id: string
      stage_name: string
      required_inputs: []
      output_schema: {}
      service_slots: []
      completion_rule: {}
  policies:
    degraded_policy: partial_continue
    state_write_policy: patch_proposal_only
    memory_write_policy: final_only
```

## 16.4 MVP 最少数据结构

```yaml
mvp_data_structures:
  - module_config
  - module_state
  - module_input
  - module_output
  - stage_execution_plan
  - stage_result
  - degraded_record
```

## 16.5 MVP 最少接入模块

| 模块                     |                     是否必须 |
| ---------------------- | -----------------------: |
| Meeting Controller     |                       必须 |
| Meeting Type Template  |                       必须 |
| Stage Runtime          |                       必须 |
| Message System         |                       必须 |
| State Management Agent |                       必须 |
| Memory System          | 可选，MVP 可只写 Final Summary |
| Output Generator       |                       必须 |
| Event Queue            |             可选，MVP 可同步执行 |

## 16.6 MVP 成功标准

MVP 成功的判断：

1. 同一套 Runtime 可以跑至少 3 种会议类型
   推荐先选：头脑风暴、方案评审、决策会议。

2. 每个会议都能生成：

   * Stage Result
   * Final Result
   * Degraded Record
   * State Patch Proposal

3. Controller 不需要写死具体会议流程。

4. 新增会议类型只需要新增 Template，不需要改 Runtime 主逻辑。

---

# 17. 完整版本设计

完整版本应支持：

## 17.1 高级配置

1. 多级 Policy Override
2. Stage Template Override
3. Service Agent Slot 动态绑定
4. Context Visibility Rule
5. Memory Write Rule
6. State Patch Merge Rule
7. User Intervention Rule

## 17.2 多会议类型适配

支持：

1. 发散型会议：头脑风暴、创意推进
2. 评估型会议：方案评审、宣发方案评价
3. 对抗型会议：红队挑战
4. 决策型会议：决策会议
5. 推演型会议：剧情推演、沙盒推演
6. 角色边界型会议：历史人物扮演、小说人物模拟

## 17.3 复杂策略

1. 动态 Stage 插入
2. 条件分支 Stage
3. 多轮 Turn 收敛
4. Agent Readiness 检测
5. Quality Gate 多级检查
6. 自动修复与回滚
7. 规则冲突解释

## 17.4 监督能力

1. 输出 Schema 检查
2. 证据链检查
3. 认知边界检查
4. 风险遗漏检查
5. 目标偏离检查
6. 结论一致性检查
7. 用户可见降级说明

## 17.5 自动纠偏能力

1. Agent 输出不合规时请求重写
2. Stage 产物缺失时补充执行
3. 结论无证据时触发 Evidence Linking
4. 目标偏离时触发 Anti-Derailment
5. 状态冲突时交给 State Management Agent

## 17.6 可解释性

完整版本需要能解释：

1. 为什么选择这个 Stage
2. 为什么调用这些 Agent
3. 为什么某个输出被接受
4. 为什么某个结论被降级
5. 为什么某些内容写入 Memory
6. 为什么某些内容不暴露给用户

## 17.7 可回放和可观测性

需要记录：

1. Stage Timeline
2. Agent Call Trace
3. Rule Hit Trace
4. Quality Gate Result
5. State Patch History
6. Memory Commit History
7. Degraded Record
8. Final Result Lineage

---

# 18. 配置示例

下面是一个可以被工程参考的 YAML 配置示例。

```yaml
meeting_type_template:
  template_id: brainstorm_v1
  type: brainstorm
  name: 头脑风暴会议
  version: "1.0.0"

  modules:
    meeting_workflow_runtime:
      enabled: true
      module_id: meeting_workflow_runtime
      version: "1.0.0"

      execution_mode: stage_driven

      policies:
        stage_selection_policy: template_order
        agent_invocation_policy: slot_based
        context_policy: minimal_required_context
        quality_policy: gate_before_stage_commit
        degraded_policy: partial_continue
        state_write_policy: patch_proposal_only
        memory_write_policy: commit_proposal_only
        event_emit_policy: controller_mediated

      service_slots:
        - slot_id: request_understanding
          capability: understand_meeting_request
          required: true
          fallback: simple_request_parser

        - slot_id: idea_pool_manager
          capability: manage_idea_pool
          required: true
          fallback: simple_idea_collector

        - slot_id: divergence_supervisor
          capability: supervise_divergence
          required: true
          fallback: schema_validation_only

        - slot_id: convergence_agent
          capability: converge_candidates
          required: true
          fallback: simple_ranking

        - slot_id: quality_gate
          capability: evaluate_stage_output
          required: true
          fallback: schema_validation_only

      rules:
        trigger_rules:
          - rule_id: run_on_stage_started
            trigger:
              event_type: stage.started
            action:
              invoke_module: true

        completion_rules:
          - rule_id: stage_output_required
            condition:
              required_outputs_exist: true
            action:
              allow_stage_commit: true

        visibility_rules:
          - rule_id: participant_minimal_context
            target: participant_agent
            allow:
              - meeting_goal
              - current_stage_goal
              - relevant_materials
              - previous_stage_summary
            deny:
              - hidden_task
              - raw_internal_trace
              - other_agent_private_state

        memory_write_rules:
          - rule_id: write_final_idea_pool
            condition:
              stage_id: final_convergence
              quality_status:
                in:
                  - pass
                  - partial
            action:
              create_memory_commit:
                memory_type: idea_pool_summary
                visibility: internal

        degraded_rules:
          - rule_id: missing_optional_material
            condition:
              optional_material_missing: true
            action:
              mark_partial: true
              continue: true
              user_visible_warning: true

  stages:
    - stage_id: intake
      name: 需求理解
      mode: normal
      required_inputs:
        - user_request
      service_slots:
        - request_understanding
      output_schema:
        normalized_goal: string
        constraints: array
        brainstorm_scope: string
      completion_rule:
        required_fields:
          - normalized_goal
          - brainstorm_scope

    - stage_id: divergence
      name: 创意发散
      mode: turn
      turn_policy:
        max_turns: 3
        stop_when:
          - idea_count_reached
          - novelty_score_below_threshold
      participant_match_rule:
        match_by:
          - tags
          - role_type
      service_slots:
        - divergence_supervisor
        - idea_pool_manager
      output_schema:
        idea_pool: array
        clusters: array
        warnings: array

    - stage_id: convergence
      name: 创意收敛
      mode: normal
      service_slots:
        - convergence_agent
        - quality_gate
      output_schema:
        selected_ideas: array
        ranking_reason: string
        rejected_ideas: array
        risks: array

    - stage_id: final_output
      name: 最终输出
      mode: normal
      service_slots:
        - quality_gate
      output_schema:
        final_summary: string
        recommended_directions: array
        action_items: array
        degraded_notes: array

  state_policy:
    write_layers:
      - stage_state
      - meeting_state
      - domain_state
    direct_mutation_allowed: false
    patch_required: true

  memory_policy:
    write_on:
      - final_output
    memory_types:
      - meeting_summary
      - idea_pool_summary
      - reusable_constraints

  output_policy:
    user_visible_sections:
      - final_summary
      - recommended_directions
      - action_items
      - degraded_notes
    internal_only_sections:
      - raw_agent_calls
      - hidden_task
      - trace_record
```

---

# 19. 工程落地建议

## 19.1 应该设计成什么形态

建议设计为：

```text
Runtime Component + Service + Plugin Interface
```

不建议设计成普通 Agent。原因是：

1. 它需要稳定、可测试、可回放
2. 它负责流程协议，不是自然语言角色
3. 它需要操作结构化状态、事件、规则
4. 它需要被 Controller 多次调用
5. 它需要支持配置化扩展

推荐命名：

```text
MeetingWorkflowRuntime
```

## 19.2 是否需要独立 API

需要。

推荐 API：

```typescript
interface MeetingWorkflowRuntime {
  bindRuntimeProfile(input: BindRuntimeInput): RuntimeProfile;

  planStage(input: StagePlanningInput): StageExecutionPlan;

  buildStageContext(input: ContextBuildInput): StageContextPackage;

  createAgentRequests(input: AgentRequestInput): AgentRequest[];

  normalizeMessage(input: RawAgentMessage): NormalizedMessage;

  evaluateQuality(input: QualityEvaluationInput): QualityResult;

  composeStatePatch(input: StatePatchInput): StatePatchProposal;

  planMemoryCommit(input: MemoryCommitInput): MemoryCommitProposal[];

  buildResultContract(input: ResultBuildInput): ModuleResult;

  handleError(input: RuntimeErrorInput): DegradedRecord;
}
```

## 19.3 是否需要异步执行

MVP 可以同步。
完整版本建议异步。

原因：

1. Agent 调用可能耗时
2. Memory 检索可能耗时
3. Quality Gate 可能并行执行
4. 多 Service Agent 可以并发
5. Event Queue 天然适合异步

## 19.4 是否需要事件驱动

需要，但可以分阶段实现。

MVP：

```text
Controller 同步调用 Runtime
```

完整版本：

```text
Controller + Event Queue + Runtime Event Handler
```

## 19.5 是否需要持久化

需要持久化：

1. Runtime Profile Snapshot
2. Stage Execution Plan
3. Stage Result
4. Quality Gate Result
5. State Patch Proposal
6. Memory Commit Proposal
7. Degraded Record
8. Trace Record

不建议持久化：

1. 低价值临时上下文
2. 无效 Action
3. 未通过校验的原始中间输出
4. 过长 raw prompt，除非调试模式开启

## 19.6 是否需要日志

必须需要。

日志分三类：

| 日志               | 用途        |
| ---------------- | --------- |
| Audit Log        | 审计、追踪、可解释 |
| Debug Log        | 开发调试      |
| User Visible Log | 给用户看的过程摘要 |

## 19.7 是否需要可视化调试

完整版本建议支持。

可视化对象：

1. Stage Timeline
2. Agent Call Graph
3. Event Flow
4. State Patch Diff
5. Memory Commit Flow
6. Quality Gate Result
7. Degraded Warning

## 19.8 是否适合配置化

非常适合。
这个模块的价值就在于：

```text
Runtime 稳定，Meeting Type 通过 Template 配置扩展。
```

## 19.9 和其他模块的依赖关系

| 依赖模块                   | 依赖强度         |
| ---------------------- | ------------ |
| Meeting Controller     | 强依赖          |
| Meeting Type Template  | 强依赖          |
| Stage Runtime          | 强依赖          |
| Message System         | 强依赖          |
| State Management Agent | 强依赖          |
| Memory System          | 中强依赖         |
| Agent Runtime          | 强依赖          |
| Output Generator       | 中强依赖         |
| Event Queue            | 中强依赖，MVP 可弱化 |
| Tool Runtime           | 可选依赖         |

---

# 20. 最终总结

```text
会议工作流运行时模块的本质是：
把不同会议类型的模板、阶段、规则、Agent 调用、状态更新、记忆写入和输出生成统一成一套可执行的 Runtime 协议。

它解决的核心问题是：
避免每种会议类型都单独实现流程，让创意推进、方案评审、红队挑战、剧情推演、决策会议、历史人物扮演、沙盒推演、头脑风暴、小说人物模拟和宣发方案评价都能复用同一套运行时骨架。

它最重要的输入是：
Meeting Type Template、Meeting Instance、当前 Stage、State Snapshot、Memory Context、Agent Message 和 Event。

它最重要的输出是：
Stage Execution Plan、Agent Request、Quality Result、State Patch Proposal、Memory Commit Proposal、Module Result、Controller Directive 和 Degraded Record。

它和 Controller 的关系是：
Controller 负责会议生命周期和主循环，本模块负责把当前会议阶段转化为可执行流程，并把执行结果返回给 Controller 决策下一步。

它和 Memory / State 的关系是：
本模块读取 State 和 Memory 构建上下文，但不直接修改它们；它只生成 State Patch Proposal 和 Memory Commit Proposal，由专门模块完成写入。

MVP 应该先实现：
固定 Stage 顺序、基础 Context 构建、Service Agent Slot 调用、Message 归一化、Schema 级 Quality Gate、Stage Result、State Patch Proposal、Final Result Contract 和 Degraded Record。

后续可以扩展：
动态 Stage、复杂 Policy、事件驱动、异步执行、多会议类型适配、自动纠偏、可解释性、可回放、可观测性和配置化插件生态。
```
