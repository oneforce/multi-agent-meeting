下面是把你提供的资料统一、抽象后的「系统边界模块」设计文档。

# Multi-Agent Meeting System：系统边界模块设计文档

## 0. 先统一概念与处理冲突

你提供的信息中存在几个重复和需要统一的点：

1. **“本系统负责什么 / 不负责什么”在不同会议类型中重复出现**
   统一后不应写成每个会议类型各自散落的说明，而应抽象为一个通用的 **Boundary Contract**，再由不同 Meeting Type Template 覆盖差异。

2. **“系统边界”不是业务流程本身**
   它不负责真正执行决策、评审、推演、头脑风暴，而是负责判断：
   哪些事情属于 Meeting Runtime；哪些事情属于 Participant Agent；哪些事情属于 Service Agent；哪些事情不能做；哪些内容可以暴露给用户。

3. **“负责什么”里混入了具体运行能力**
   例如调度 Agent、管理 Stage、生成最终结果等，本质上是 Controller、Stage、Output Generator 的职责。
   系统边界模块不直接执行这些动作，而是给出边界约束、权限、规则、风险判断和允许 / 禁止 / 降级结果。

4. **“不负责什么”里有安全边界、角色边界、输出边界、状态边界混在一起**
   需要拆成：

   * Role Boundary：不设计具体与会角色
   * Runtime Boundary：不替代 Controller 执行流程
   * Cognitive Boundary：不越过角色认知
   * Safety Boundary：不输出高风险操作
   * Visibility Boundary：不暴露内部管理信息
   * Confidence Boundary：不把低置信度伪装成确定结论

5. **统一后的模块定位**
   系统边界模块本质上是一个 **Runtime Governance / Boundary Contract Service**，为所有会议类型提供统一的“可做 / 不可做 / 如何做 / 如何降级 / 谁负责”的判断机制。

---

## 1. 模块一句话定义

```text
系统边界模块是一个用于定义、校验和执行 Multi-Agent Meeting Runtime 职责边界的通用服务模块，它负责把不同会议类型中的“系统负责什么、不负责什么、谁有权限做什么、哪些内容可见、哪些行为需要降级或拒绝”转化为可执行的 Boundary Contract、Policy、Rule 和 Runtime Decision。
```

---

## 2. 模块在系统中的位置

系统边界模块位于：

| 层级                 | 是否属于 | 说明                                          |
| ------------------ | ---: | ------------------------------------------- |
| Meeting 管理层        |    是 | 定义 Meeting Instance 创建、类型选择、用户输入是否适合进入会议的边界 |
| Runtime 控制层        |    是 | 为 Controller 提供运行时边界判断、允许 / 禁止 / 降级决策       |
| Agent 服务层          |    是 | 约束 Participant Agent 与 Service Agent 的职责范围  |
| 监督 / 评估层           |    是 | 识别越权、跑偏、泄露、过早收敛、低置信度伪装等问题                   |
| Memory / Context 层 |    是 | 规定哪些内容可读、可写、可持久化、可复用                        |
| Output / Report 层  |    是 | 规定哪些内容可暴露给用户，哪些只能作为内部审计                     |
| 配置 / 策略层           |    是 | 通过 Meeting Type Template 配置不同会议类型的边界规则      |

### 和核心对象的关系

| 对象                     | 关系                                                                      |
| ---------------------- | ----------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用系统边界模块获取边界判断；系统边界模块不替代 Controller 调度                       |
| Meeting Type Template  | Template 声明该会议类型的 Boundary Contract、禁区、可见性、降级策略                         |
| Meeting Instance       | Instance 持有本次会议生效的 Boundary Snapshot                                    |
| Stage                  | 每个 Stage 开始、执行、完成、输出前都可触发边界校验                                           |
| Turn                   | Turn 内发言、行动、状态变更需要通过边界规则校验                                              |
| Participant Agent      | 被边界模块约束，但不由边界模块设计人格或内部推理                                                |
| Service Agent          | 被边界模块限定职责，不允许伪装成参会者                                                     |
| Message System         | 边界模块校验 Message 类型、路由、可见性和是否泄露内部信息                                       |
| Event Queue            | 边界模块可生成 BoundaryViolation、DegradeRequired、HumanInterventionRequired 等事件 |
| Memory System          | 边界模块决定哪些内容可以写入长期记忆，哪些只能写入审计日志                                           |
| State Management Agent | 边界模块不直接改 State，而是输出 State Patch Request 或 State Write Permission        |
| Output Generator       | 边界模块约束最终输出的可见范围、置信度表达和内部信息过滤                                            |

---

## 3. 为什么需要这个模块

### 3.1 产品角度

没有系统边界模块，会出现：

| 问题         | 表现                                                 |
| ---------- | -------------------------------------------------- |
| 会议流程不可控    | 不同会议类型都变成自由聊天                                      |
| Agent 输出发散 | 与会 Agent 可能跑题、越权、重复或提前下结论                          |
| 职责混乱       | Controller、Service Agent、Participant Agent 都可能互相替代 |
| 信息无法复用     | 哪些结果应进入 Memory 没有统一规则                              |
| 决策不可追踪     | 无法解释为什么某些内容被采纳、拒绝或降级                               |
| 上下文污染      | 内部监督信息、调度信息、角色不可知信息被错误注入 Agent                     |
| 结果无法解释     | 用户看不到结论的置信度、边界、限制和未解决问题                            |
| 多会议类型难以复用  | 每种会议都重复写“负责 / 不负责”，工程实现高度重复                        |
| 安全风险上升     | 红队、沙盘、现实推演可能输出不该输出的具体攻击性方案                         |
| 角色扮演失真     | 历史人物、小说人物可能知道未来信息或使用作者视角                           |

### 3.2 工程角度

系统边界模块应该独立出来，因为它可以：

| 工程收益              | 说明                                             |
| ----------------- | ---------------------------------------------- |
| 降低 Controller 复杂度 | Controller 负责调度，边界模块负责规则判断                     |
| 避免逻辑散落            | 不把边界逻辑写进每个 Agent Prompt 或每个 Stage              |
| 支持配置化             | 不同 Meeting Type 通过 Template 覆盖边界策略             |
| 支持复用              | 决策、评审、红队、推演共用边界判断框架                            |
| 支持状态隔离            | 明确临时上下文、Stage State、Meeting State、Memory 的写入权限 |
| 支持日志与回放           | 每次边界判断都可记录 Boundary Decision                   |
| 支持调试              | 可以解释某个输出为什么被拒绝、降级、隐藏或标记 partial                |
| 支持扩展              | 后续可接安全策略、合规策略、角色认知边界、组织权限等插件                   |

---

## 4. 模块核心职责

| 职责                         | 说明                                                   | 输入                                                | 输出                                                    | 触发时机                       |
| -------------------------- | ---------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------- | -------------------------- |
| Meeting 适用性边界判断            | 判断用户输入是否适合进入某类 Meeting                               | user_input、meeting_type_candidates、template_rules | allowed / reject / need_clarification / degrade       | 创建 Meeting 前               |
| 职责范围解析                     | 明确本次会议 Runtime、Controller、Agent、Memory、Output 各自负责什么 | Meeting Type Template、用户目标、系统默认规则                 | Responsibility Scope Map                              | Meeting 初始化时               |
| 非目标约束生成                    | 生成本次会议明确不做的事项                                        | template non_goals、risk policies                  | Non-Goal Contract                                     | Meeting 初始化时               |
| Participant / Service 边界校验 | 防止 Service Agent 伪装成参会者，防止 Runtime 替代角色思考            | agent_type、stage_goal、message                     | violation / pass / degrade                            | Agent 调用前后                 |
| Stage 边界校验                 | 判断某个 Stage 是否符合会议边界、是否越权、是否缺输入                       | stage_input、stage_template、state                  | stage_boundary_decision                               | Stage 开始前、完成前              |
| Message 边界校验               | 检查消息类型、路由、可见性、内部信息泄露                                 | message、routing_rule、visibility_rule              | approved_message / blocked_message / redacted_message | Message 入队前                |
| State 写入边界判断               | 判断某个状态变更是否允许写入 Stage / Meeting / Domain State        | state_patch、actor、write_policy                    | state_write_permission                                | State Management Agent 执行前 |
| Memory 写入边界判断              | 判断哪些结果可长期保存，哪些只能临时使用                                 | stage_output、final_output、memory_policy           | memory_commit_plan                                    | Stage 结束、Meeting 结束        |
| 用户可见性过滤                    | 判断哪些内部信息可以展示给用户                                      | output_draft、visibility_policy                    | user_visible_output_contract                          | 输出生成前                      |
| 置信度与不确定性约束                 | 防止低置信度内容被写成确定结论                                      | claims、evidence、confidence                        | confidence_annotation / downgrade                     | 输出生成前                      |
| 安全边界判断                     | 对红队、沙盘、现实风险推演等进行安全限制                                 | action、scenario、risk_level                        | allow / transform / refuse / safe_summary             | 高风险内容生成前                   |
| Degraded / Partial 判断      | 当输入缺失、规则冲突、Agent 无响应时给出降级策略                          | error、state、policy                                | degraded_state、recovery_hint                          | 异常发生时                      |
| 边界审计记录                     | 记录每次边界判断的依据、结果、影响                                    | boundary_decision                                 | audit_record                                          | 每次边界判断后                    |

---

## 5. 模块不负责什么

```text
该模块不负责：
1. 不创建具体与会人员 Agent。
2. 不设计 CEO、专家、历史人物、小说人物、NPC、反方、用户代表等角色 Prompt。
3. 不替代 Participant Agent 的内部思考、价值判断和行动选择。
4. 不直接执行 Meeting Controller 的调度循环。
5. 不直接执行 Stage。
6. 不直接修改 State，只生成 State Write Permission 或 State Patch Request。
7. 不直接写入 Memory，只生成 Memory Commit Plan。
8. 不生成最终报告正文，只提供 Output Boundary Contract。
9. 不把 Service Agent 的内部分析当成会议参与者发言。
10. 不把多数投票、评分、监督报告直接等同于最终结论。
11. 不在低置信度时输出确定性判断。
12. 不在高风险现实场景中输出可执行攻击、伤害、规避监管或战术操作方案。
```

### 和其他模块的边界

| 模块                     | 系统边界模块的边界                                |
| ---------------------- | ---------------------------------------- |
| Meeting Controller     | Controller 调度流程；系统边界模块只给允许 / 禁止 / 降级判断   |
| Participant Agent      | Participant Agent 生成观点和行为；系统边界模块只检查是否越界  |
| Service Agent          | Service Agent 执行解析、监督、评估；系统边界模块限定其职责和可见性 |
| Memory System          | Memory System 执行读写；系统边界模块决定可写内容和可见范围     |
| State Management Agent | State Agent 应用状态变更；系统边界模块判断是否允许写入        |
| Output Generator       | Output Generator 生成报告；系统边界模块提供输出边界和过滤规则  |
| Judge / Supervisor     | Supervisor 判断质量；系统边界模块判断职责、权限、可见性、安全边界   |

---

## 6. 核心概念抽象

| 概念                            | 定义             | 作用                                    | 是否入 State | 是否入 Memory | 是否用户可见 |
| ----------------------------- | -------------- | ------------------------------------- | --------: | ---------: | -----: |
| Boundary Contract             | 本次会议的系统职责边界契约  | 规定系统能做什么、不能做什么                        |         是 |         可选 |   部分可见 |
| Responsibility Scope          | 各模块职责映射        | 明确 Controller、Agent、Memory、Output 分工  |         是 |          否 |     内部 |
| Non-Goal Contract             | 明确不负责事项        | 防止越权和范围膨胀                             |         是 |         可选 |   部分可见 |
| Capability Allowlist          | 允许能力清单         | 控制本次会议可使用能力                           |         是 |          否 |     内部 |
| Capability Blocklist          | 禁止能力清单         | 阻止高风险、越权或无关能力                         |         是 |          否 |     内部 |
| Actor Boundary                | 不同 Actor 的职责边界 | 区分 Participant、Service、Controller     |         是 |          否 |     内部 |
| Visibility Boundary           | 可见性边界          | 控制用户、Agent、Service 可见内容               |         是 |          否 |   部分可见 |
| Cognitive Boundary            | 角色认知边界         | 防止历史 / 小说 / 推演角色知道不该知道的信息             |         是 |         可选 |   可见摘要 |
| Safety Boundary               | 安全边界           | 控制红队、沙盘、高风险现实场景输出                     |         是 |         可选 |   可见摘要 |
| State Write Boundary          | 状态写入边界         | 判断谁能写什么 State                         |         是 |          否 |     内部 |
| Memory Commit Boundary        | 记忆写入边界         | 判断哪些内容可长期复用                           |         是 |          是 |   部分可见 |
| Confidence Boundary           | 置信度表达边界        | 防止不确定判断被写成确定结论                        |         是 |         可选 |     可见 |
| Degradation Boundary          | 降级边界           | 定义何时 partial、degraded、pause、terminate |         是 |         可选 |   可见摘要 |
| User Exposure Rule            | 用户展示规则         | 控制最终输出哪些可见                            |         是 |          否 |     内部 |
| Boundary Decision             | 单次边界判断结果       | 作为审计、调试、回放依据                          |         是 |         可选 |     内部 |
| Meeting-Type Boundary Adapter | 会议类型适配器        | 为不同会议类型覆盖边界规则                         |         是 |          否 |     内部 |

---

## 7. 数据结构设计

### 7.1 Module Config

```yaml
system_boundary_module_config:
  module_name: "system_boundary"
  enabled: true
  version: "1.0.0"

  # 系统生成：默认边界策略
  default_policies:
    responsibility_policy: "strict_runtime_separation"
    service_agent_visibility_policy: "internal_only"
    participant_reasoning_policy: "do_not_replace"
    state_write_policy: "permission_required"
    memory_commit_policy: "contract_based"
    confidence_policy: "must_annotate_uncertainty"
    safety_policy: "risk_aware_transform_or_refuse"
    degraded_policy: "mark_partial_and_continue_if_safe"

  # 系统生成 + Template 覆盖
  actor_boundaries:
    controller:
      can:
        - "orchestrate_meeting"
        - "call_boundary_module"
        - "advance_stage"
      cannot:
        - "pretend_to_be_participant"
        - "silently_override_participant_reasoning"

    participant_agent:
      can:
        - "provide_opinion"
        - "provide_action_candidate"
        - "respond_to_stage_instruction"
      cannot:
        - "modify_global_state_directly"
        - "access_internal_service_notes"
        - "access_hidden_future_information"

    service_agent:
      can:
        - "analyze"
        - "check"
        - "summarize"
        - "recommend"
      cannot:
        - "act_as_meeting_participant"
        - "produce_final_user_output_without_generator"
        - "write_memory_directly"

  rules:
    - rule_id: "boundary.no_service_agent_as_participant"
      rule_type: "actor_boundary"
      priority: 100
      condition:
        actor_type: "service_agent"
        message_role: "participant_speech"
      action:
        decision: "block"
        emit_event: "BoundaryViolation"

    - rule_id: "boundary.low_confidence_claim"
      rule_type: "confidence_boundary"
      priority: 80
      condition:
        claim_confidence_lt: 0.65
        output_visibility: "user_visible"
      action:
        decision: "allow_with_annotation"
        required_annotation: "uncertain_or_needs_validation"

    - rule_id: "boundary.internal_info_visibility"
      rule_type: "visibility_boundary"
      priority: 90
      condition:
        content_tags_contains:
          - "internal_control"
          - "service_agent_trace"
      action:
        decision: "redact"
```

### 7.2 Module State

```yaml
system_boundary_module_state:
  meeting_id: "system_generated"
  module_status: "active" # active | degraded | disabled | failed

  active_boundary_contract_id: "boundary_contract_xxx"

  responsibility_scope_map:
    controller: []
    stage: []
    participant_agent: []
    service_agent: []
    memory_system: []
    output_generator: []

  active_non_goals:
    - non_goal_id: "no_participant_prompt_design"
      description: "不设计具体与会人员 Agent"

  active_visibility_rules:
    - rule_id: "visibility.internal_service_notes"
      scope: "service_agent_notes"
      visible_to:
        - "controller"
      hidden_from:
        - "user"
        - "participant_agent"

  active_safety_boundaries:
    risk_level: "normal" # normal | sensitive | high_risk
    blocked_capabilities: []

  degraded_flags:
    is_partial: false
    reasons: []

  boundary_decision_log_refs:
    - "audit_log_ref_xxx"
```

### 7.3 Module Input

```yaml
system_boundary_module_input:
  request_id: "system_generated"
  meeting_id: "system_generated"
  invocation_type: "preflight" 
  # preflight | meeting_init | stage_start | agent_call | message_route | state_write | memory_commit | output_generation | error_handling

  # 用户提供
  user_input:
    raw_text: "string"
    user_goal: "optional string"
    constraints: []
    output_expectation: "optional string"

  # 系统提供
  meeting_context:
    meeting_type: "decision_meeting"
    meeting_status: "created"
    current_stage_id: "optional string"
    current_turn_id: "optional string"

  template_context:
    meeting_type_template_id: "template_xxx"
    boundary_config_ref: "boundary_config_xxx"

  runtime_context:
    actor:
      actor_id: "controller"
      actor_type: "meeting_controller"
    proposed_action:
      action_type: "create_meeting"
      payload: {}

  state_refs:
    meeting_state_ref: "state_ref"
    stage_state_ref: "optional state_ref"

  memory_refs:
    retrieved_memory_refs: []

  event_context:
    triggering_event_type: "UserRequestReceived"
```

### 7.4 Module Output

```yaml
system_boundary_module_output:
  request_id: "system_generated"
  decision: "allow" 
  # allow | block | allow_with_constraints | degrade | require_user_clarification | pause | terminate

  confidence: 0.92

  applied_rules:
    - rule_id: "boundary.no_service_agent_as_participant"
      result: "not_triggered"

  boundary_constraints:
    - constraint_id: "no_participant_agent_design"
      description: "本次会议不得生成具体与会人员 Agent Prompt"

  required_runtime_actions:
    - action_type: "attach_boundary_contract"
      target: "meeting_instance"

  forbidden_runtime_actions:
    - action_type: "expose_internal_service_notes"

  visibility_result:
    user_visible: true
    internal_only_fields:
      - "service_agent_trace"
      - "controller_decision_reasoning"

  degraded_result:
    is_degraded: false
    is_partial: false
    reasons: []

  events_to_emit:
    - event_type: "BoundaryDecisionCreated"
      payload: {}

  state_patch_request:
    allowed: true
    patch_type: "boundary_contract_snapshot"

  memory_commit_plan:
    allowed: false
    reason: "preflight decision only"
```

### 7.5 Module Event

```yaml
system_boundary_event:
  event_id: "system_generated"
  event_type: "BoundaryViolation"
  # BoundaryDecisionCreated | BoundaryViolation | BoundaryDegraded | BoundaryConflictDetected |
  # BoundaryContractAttached | BoundaryRequiresUserIntervention | BoundaryOutputRedacted

  meeting_id: "system_generated"
  stage_id: "optional"
  actor_id: "optional"

  severity: "warning" # info | warning | error | critical

  payload:
    violated_rule_id: "rule_id"
    proposed_action: {}
    decision: "block"

  visibility:
    user_visible: false
    controller_visible: true
    service_agent_visible: true
    participant_agent_visible: false

  created_at: "timestamp"
```

### 7.6 Module Message

```yaml
system_boundary_message:
  message_id: "system_generated"
  message_type: "boundary_decision_message"
  # boundary_decision_message | boundary_warning_message | boundary_redaction_message

  sender: "system_boundary_module"
  receiver: "meeting_controller"

  meeting_id: "system_generated"
  stage_id: "optional"

  content:
    decision: "allow_with_constraints"
    summary: "当前 Stage 可以继续，但输出必须标记不确定性"
    constraints: []

  visibility:
    user_visible: false
    participant_visible: false
    service_visible: true
```

### 7.7 Module Result

```yaml
system_boundary_result:
  result_id: "system_generated"
  status: "success" # success | partial | degraded | failed

  boundary_decision:
    decision: "allow"
    confidence: 0.9

  effective_contract:
    contract_id: "boundary_contract_xxx"
    version: "1.0.0"

  audit:
    log_ref: "audit_ref_xxx"
    applied_rule_count: 8
    triggered_rule_count: 1

  next_action_recommendation:
    controller_action: "continue_stage"
```

### 7.8 Module Error / Degraded State

```yaml
system_boundary_error:
  error_id: "system_generated"
  error_type: "rule_conflict"
  # missing_input | invalid_config | rule_conflict | unsafe_action | visibility_violation |
  # state_write_denied | memory_commit_denied | timeout | unknown

  severity: "error"

  message: "Two boundary rules produced conflicting decisions."

  fallback_decision: "degrade"

  degraded_state:
    is_partial: true
    degraded_reason:
      - "boundary_rule_conflict"
    allowed_to_continue: true
    required_user_visible_note: "部分边界规则存在冲突，本次输出将标记为 partial。"

  audit_log_required: true
```

---

## 8. 输入与输出设计

### 8.1 输入

| 输入来源                | 输入内容                                     | 用途                           |
| ------------------- | ---------------------------------------- | ---------------------------- |
| 用户输入                | 目标、背景、约束、期望输出、敏感内容                       | 判断适用性、风险等级、可进入的 Meeting Type |
| Meeting Template 输入 | 默认边界策略、禁区、可见性、降级规则                       | 生成 Boundary Contract         |
| Meeting Instance 输入 | 本次会议目标、参与 Agent 引用、Stage Plan            | 绑定实例级边界                      |
| Stage 输入            | Stage Goal、Stage Input、Stage Output Rule | 判断 Stage 是否越界                |
| Agent Message 输入    | Agent 发言、行动候选、观点、评分                      | 校验角色边界、认知边界、可见性              |
| Memory 输入           | 历史结论、角色状态、世界状态、规则                        | 判断是否可读、是否污染上下文               |
| State 输入            | Meeting State、Stage State、Domain State   | 判断状态读写权限                     |
| Event 输入            | 用户干预、异常、Agent 无响应、规则冲突                   | 触发降级、暂停、终止或审计                |

### 8.2 输出

| 输出对象               | 输出内容                                                |
| ------------------ | --------------------------------------------------- |
| 给 Controller       | allow / block / degrade / pause / terminate，附带原因和规则 |
| 给 Stage            | Stage Boundary Constraint、输入完整性判断、完成边界              |
| 给 Agent            | 可见上下文边界、发言约束、禁止访问内容                                 |
| 给 Memory           | Memory Commit Plan、可写入内容、禁止写入内容                     |
| 给 Output Generator | 用户可见性规则、内部信息过滤规则、置信度标注要求                            |
| 给用户可见输出            | 边界摘要、partial / degraded 提示、限制说明                     |
| 仅系统内部输出            | 规则触发详情、审计日志、Service Agent Trace、Controller 解释数据     |

---

## 9. 运行流程设计

### Step 1：接收输入

**触发条件**
UserRequestReceived、StageStartRequested、AgentMessageCreated、OutputGenerationRequested 等事件。

**处理逻辑**
识别 invocation_type，加载 Meeting Type Template 和当前 State。

**产物**
Boundary Invocation Context。

**失败 / 降级**
缺少 meeting_type 或 template 时，返回 `degrade` 或 `require_user_clarification`。

---

### Step 2：解析当前 Meeting / Stage 状态

**触发条件**
模块收到 Controller 调用后。

**处理逻辑**
读取 Meeting State、Stage State、Actor、Message、Event、Memory Ref。

**产物**
Boundary Evaluation Context。

**失败 / 降级**
State 不完整时标记 partial，但若不影响安全边界，可继续。

---

### Step 3：加载 Boundary Contract

**触发条件**
Meeting 初始化或 Stage 执行前。

**处理逻辑**
合并三层配置：

```text
System Default Boundary
  ↓
Meeting Type Template Boundary
  ↓
Meeting Instance Boundary Override
```

**产物**
Effective Boundary Contract。

**失败 / 降级**
配置冲突时按优先级规则处理；无法解决则 degraded。

---

### Step 4：执行核心判断

**触发条件**
每次边界校验请求。

**处理逻辑**
依次执行：

1. Actor Boundary Check
2. Responsibility Scope Check
3. Capability Allow / Block Check
4. Visibility Check
5. State Write Check
6. Memory Commit Check
7. Safety Check
8. Confidence Check
9. Degraded / Partial Check

**产物**
Boundary Decision。

**失败 / 降级**
高风险违规直接 block；普通不完整标记 partial；可修复问题 allow_with_constraints。

---

### Step 5：生成模块结果

**触发条件**
规则执行完成后。

**处理逻辑**
生成标准结果：

```text
decision + reasons + constraints + events + state_patch_request + memory_commit_plan
```

**产物**
SystemBoundaryModuleOutput。

---

### Step 6：写入 State / Memory

**触发条件**
Controller 接受模块结果后。

**处理逻辑**
模块不直接写入 State / Memory，而是输出：

* State Patch Request
* Memory Commit Plan
* Audit Log Request

由 State Management Agent 和 Memory System 执行。

**失败 / 降级**
写入失败不一定中断会议，但必须记录 audit，并视情况标记 degraded。

---

### Step 7：向 Controller 返回结果

**触发条件**
模块结果生成后。

**处理逻辑**
Controller 根据 decision 采取动作：

| Decision                   | Controller 动作 |
| -------------------------- | ------------- |
| allow                      | 继续执行          |
| allow_with_constraints     | 附带约束继续执行      |
| block                      | 阻止该动作         |
| degrade                    | 降级继续          |
| require_user_clarification | 请求用户补充        |
| pause                      | 暂停会议          |
| terminate                  | 终止会议          |

---

### Step 8：必要时触发后续 Event

**触发条件**
出现违规、冲突、降级、暂停、用户干预需求。

**产物**
BoundaryViolation、BoundaryDegraded、HumanInterventionRequired、OutputRedactionRequired 等事件。

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                    | 需要增强的能力              | 典型输入           | 典型输出                  |
| ------ | ------------------------- | -------------------- | -------------- | --------------------- |
| 创意推进   | 防止创意扩展变成无约束发散，定义发散 / 收敛边界 | 创意范围边界、收敛边界、低质量过滤    | 创意、目标、约束、受众    | 可探索范围、禁止偏离点、收敛条件      |
| 方案评审   | 区分评审流程和专家角色，约束结论必须有证据     | 评审覆盖率、风险边界、证据要求      | 方案、指标、约束、风险    | Go / No-Go 边界、评审不负责事项 |
| 红队挑战会议 | 允许风险识别，禁止攻击教程             | 安全转化、风险表达、滥用场景过滤     | 方案、资产、风险对象     | 风险类别、防御建议、禁止输出内容      |
| 剧情推演   | 防止服务过程变成剧情内容，保护设定和因果边界    | 剧情一致性、角色认知边界、世界规则    | 剧情背景、角色状态、时间线  | 可推演范围、不可突破设定、状态写入规则   |
| 决策会议   | 防止多数投票替代决策流程，约束低置信度结论     | 决策标准边界、置信度边界、假设边界    | 决策问题、方案、标准、约束  | 决策流程边界、必须验证项、不可确定结论   |
| 历史人物扮演 | 防止历史人物知道未来，防止现代视角污染       | 时代认知边界、史实边界、语言风格边界   | 历史时期、人物状态、事件   | 可知信息范围、不可使用信息         |
| 沙盒推演   | 控制行动合法性、资源约束、安全风险         | 行动边界、资源边界、因果边界、安全边界  | 局势、参与方、规则、时间范围 | 合法行动范围、禁止战术细节、状态更新权限  |
| 头脑风暴   | 保护发散空间，同时防止完全失控           | 发散边界、重复过滤、收敛触发       | 主题、目标、创意方向     | 发散范围、禁止领域、收敛条件        |
| 小说人物模拟 | 防止角色跳出人设、认知越界、作者视角        | 人物认知边界、章节版本边界、关系状态边界 | 小说章节、人物状态、当前事件 | 可知信息、不可知信息、行为边界       |
| 宣发方案评价 | 区分传播评价、品牌评价和合规评价边界        | 品牌一致性、合规边界、受众匹配边界    | 宣发方案、品牌、受众、渠道  | 可评价范围、风险提示、不可断言项      |

---

## 11. 需要的 Skill 设计

| Skill                                  | 作用                    | 输入                             | 输出                    | 适用场景               | 可复用性 |
| -------------------------------------- | --------------------- | ------------------------------ | --------------------- | ------------------ | ---- |
| Boundary Contract Builder              | 构建本次会议的边界契约           | Template、Instance、默认规则         | Boundary Contract     | 所有会议               | 高    |
| Responsibility Scope Mapper            | 映射各模块职责               | Meeting Type、Stage Plan        | Scope Map             | 所有会议               | 高    |
| Non-Goal Extractor                     | 抽取不负责事项               | Template、用户输入                  | Non-Goal List         | 所有会议               | 高    |
| Meeting Fit Classifier                 | 判断输入是否适合某类会议          | 用户输入、会议类型候选                    | Fit Decision          | Meeting 创建前        | 高    |
| Actor Boundary Checker                 | 校验 Actor 是否越权         | actor、action、message           | pass / violation      | Agent 调用前后         | 高    |
| Service Agent Visibility Checker       | 防止 Service Agent 信息外泄 | service output、visibility rule | redacted output       | 输出前                | 高    |
| Participant Reasoning Boundary Checker | 防止 Runtime 替代角色思考     | proposed action、actor type     | allow / block         | 角色会议、推演            | 高    |
| Cognitive Boundary Checker             | 校验角色认知边界              | character state、message        | violation / pass      | 历史、小说、剧情           | 高    |
| Safety Boundary Transformer            | 将高风险输出转为安全表达          | risky content、policy           | safe summary          | 红队、沙盘              | 高    |
| State Write Permission Checker         | 判断是否允许写 State         | state_patch、actor              | permission result     | 状态更新前              | 高    |
| Memory Commit Planner                  | 规划可写入 Memory 的内容      | output、memory policy           | commit plan           | Stage / Meeting 结束 | 高    |
| Confidence Boundary Annotator          | 标注不确定性                | claims、evidence                | confidence annotation | 输出前                | 高    |
| Boundary Conflict Resolver             | 解决规则冲突                | triggered rules                | resolved decision     | 多规则命中              | 中高   |
| Degradation Planner                    | 生成降级策略                | error、policy、state             | degraded plan         | 异常处理               | 高    |
| Boundary Audit Summarizer              | 生成审计摘要                | decision logs                  | audit summary         | 调试、回放              | 中高   |

---

## 12. Policy / Rule 设计

### 12.1 触发规则

```yaml
trigger_rules:
  - trigger: "meeting_create_requested"
    call_boundary_module: true
    purpose: "check_meeting_fit_and_scope"

  - trigger: "stage_start_requested"
    call_boundary_module: true
    purpose: "check_stage_boundary"

  - trigger: "agent_message_created"
    call_boundary_module: true
    purpose: "check_actor_visibility_and_cognitive_boundary"

  - trigger: "state_write_requested"
    call_boundary_module: true
    purpose: "check_state_write_permission"

  - trigger: "memory_commit_requested"
    call_boundary_module: true
    purpose: "check_memory_commit_boundary"

  - trigger: "final_output_requested"
    call_boundary_module: true
    purpose: "check_user_visible_boundary"
```

### 12.2 选择规则

```yaml
selection_rules:
  boundary_profile_selection:
    priority_order:
      - "meeting_instance_override"
      - "meeting_type_template"
      - "system_default"
```

### 12.3 优先级规则

```yaml
priority_rules:
  rule_priority_order:
    - "safety_boundary"
    - "privacy_visibility_boundary"
    - "actor_responsibility_boundary"
    - "state_write_boundary"
    - "memory_commit_boundary"
    - "confidence_boundary"
    - "quality_boundary"
```

### 12.4 冲突处理规则

```yaml
conflict_rules:
  if_allow_and_block_conflict:
    decision: "block"
    reason: "block_wins_over_allow"

  if_degrade_and_allow_conflict:
    decision: "allow_with_constraints"

  if_visibility_conflict:
    decision: "use_most_restrictive_visibility"

  if_memory_commit_conflict:
    decision: "do_not_commit_until_resolved"
```

### 12.5 降级规则

```yaml
degradation_rules:
  missing_non_critical_input:
    decision: "allow_with_partial"
    mark_partial: true

  missing_required_safety_context:
    decision: "block_or_require_user_clarification"

  agent_no_response:
    decision: "degrade"
    fallback: "continue_without_agent_if_stage_policy_allows"

  memory_retrieval_failed:
    decision: "allow_with_partial"
    user_visible_note_required: true
```

### 12.6 完成判断规则

```yaml
completion_rules:
  boundary_check_complete_when:
    - "all_required_rule_groups_evaluated"
    - "decision_generated"
    - "visibility_result_generated"
    - "audit_record_created"
```

### 12.7 可见性规则

```yaml
visibility_rules:
  internal_service_trace:
    visible_to:
      - "controller"
      - "debugger"
    hidden_from:
      - "user"
      - "participant_agent"

  boundary_summary:
    visible_to:
      - "controller"
      - "output_generator"
    may_be_summarized_to_user: true

  safety_refusal_reason:
    visible_to:
      - "user"
      - "controller"
    must_avoid_revealing_internal_policy: true
```

### 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  commit_allowed:
    - "confirmed_final_result"
    - "accepted_stage_output"
    - "resolved_boundary_constraint"
    - "user_confirmed_preference"
    - "reusable_non_goal"

  commit_forbidden:
    - "raw_internal_trace"
    - "invalid_agent_action"
    - "blocked_unsafe_content"
    - "temporary_debug_context"
```

### 12.9 写入 State 规则

```yaml
state_write_rules:
  stage_state:
    allowed_content:
      - "stage_boundary_decision"
      - "stage_partial_flag"
      - "stage_visibility_constraints"

  meeting_state:
    allowed_content:
      - "active_boundary_contract_ref"
      - "meeting_level_degraded_flags"

  domain_state:
    requires_extra_validation: true
```

### 12.10 用户干预规则

```yaml
user_intervention_rules:
  require_user_when:
    - "meeting_type_fit_is_ambiguous"
    - "required_input_missing_and_no_safe_default"
    - "safety_boundary_requires_reframing"
    - "boundary_conflict_cannot_be_resolved"

  do_not_require_user_when:
    - "safe_default_exists"
    - "missing_input_only_affects_detail_level"
    - "can_continue_with_partial_flag"
```

---

## 13. 和 Controller 的协作方式

### 13.1 Controller 什么时候调用它

| 时机              | 调用目的                    |
| --------------- | ----------------------- |
| 创建 Meeting 前    | 判断是否适合进入某类 Meeting      |
| Meeting 初始化时    | 生成并绑定 Boundary Contract |
| Stage 开始前       | 判断 Stage 是否可执行          |
| Agent 调用前       | 判断 Agent 可见上下文和职责边界     |
| Agent 输出后       | 判断是否越权、泄露、违反认知边界        |
| Message 入队前     | 判断路由和可见性                |
| State 写入前       | 判断写入权限                  |
| Memory Commit 前 | 判断是否可长期保存               |
| 输出生成前           | 判断用户可见性、置信度、安全边界        |
| 异常发生时           | 判断降级、暂停、终止              |

### 13.2 Controller 给它什么输入

```yaml
controller_to_boundary_module:
  invocation_type: "stage_start"
  meeting_context: {}
  stage_context: {}
  actor_context: {}
  proposed_action: {}
  message_or_output_candidate: {}
  current_state_refs: {}
  memory_refs: {}
  template_boundary_config: {}
```

### 13.3 它返回什么结果

```yaml
boundary_module_to_controller:
  decision: "allow_with_constraints"
  constraints: []
  violations: []
  visibility_result: {}
  state_write_permission: {}
  memory_commit_plan: {}
  events_to_emit: []
  degraded_result: {}
```

### 13.4 Controller 如何解释结果

| 返回结果                       | Controller 行为   |
| -------------------------- | --------------- |
| allow                      | 继续当前流程          |
| block                      | 阻止当前动作          |
| allow_with_constraints     | 附带约束继续          |
| degrade                    | 标记 degraded 后继续 |
| require_user_clarification | 触发用户补充输入        |
| pause                      | 暂停会议            |
| terminate                  | 终止会议并输出终止原因     |

### 13.5 它是否能主动触发 Event

可以生成 `events_to_emit`，但由 Controller 或 Event Queue 执行入队。

### 13.6 它是否能修改 State

不直接修改 State。
它只能返回：

```text
State Write Permission
State Patch Request
Boundary Contract Snapshot
Degraded Flag Request
```

实际写入由 State Management Agent 执行。

### 13.7 它是否能影响 Stage 流程

可以。它可以让 Controller：

1. 跳过 Stage
2. 降级 Stage
3. 阻止 Stage 输出
4. 要求补充输入
5. 插入监督 Stage
6. 暂停或终止会议

### 13.8 它是否能终止 / 暂停 / 降级会议

可以给出终止 / 暂停 / 降级决策，但最终执行权在 Controller。

---

## 14. 和 Memory / State 的关系

### 14.1 需要读哪些 State

| State            | 读取目的                   |
| ---------------- | ---------------------- |
| Meeting State    | 判断当前会议类型、目标、状态、边界契约    |
| Stage State      | 判断当前阶段输入、输出、partial 状态 |
| Turn State       | 判断当前轮次上下文和发言边界         |
| Agent State Ref  | 判断 Agent 类型、权限、可见性     |
| Domain State     | 剧情、世界、决策、风险、方案等领域状态    |
| Visibility State | 判断不同对象可见范围             |
| Degraded State   | 判断是否已处于降级模式            |

### 14.2 需要写哪些 State

模块不直接写入，但会请求写入：

| State          | 内容                                                   |
| -------------- | ---------------------------------------------------- |
| Meeting State  | active_boundary_contract_ref、meeting_boundary_status |
| Stage State    | stage_boundary_decision、stage_partial_flags          |
| Turn State     | turn_visibility_constraints                          |
| Degraded State | degraded_reason、partial_reason                       |
| Audit State    | boundary_decision_log_ref                            |

### 14.3 需要读哪些 Memory

| Memory                      | 用途                  |
| --------------------------- | ------------------- |
| Meeting Template Memory     | 获取历史边界配置            |
| User Preference Memory      | 获取用户长期偏好            |
| Domain Memory               | 获取剧情、角色、方案、决策等长期上下文 |
| Policy Memory               | 获取组织或系统级策略          |
| Previous Boundary Decisions | 保持同类会议边界一致性         |

### 14.4 需要写哪些 Memory

| 内容                        | 是否写入长期 Memory |
| ------------------------- | ------------: |
| 最终确认的边界约束                 |             是 |
| 用户明确确认的偏好                 |             是 |
| 可复用的会议类型边界配置              |             是 |
| blocked unsafe content 原文 |             否 |
| 内部 Service Agent Trace    |             否 |
| 临时 partial 详情             |      一般否，可写审计 |
| Boundary Decision 摘要      |            可选 |

### 14.5 临时上下文、长期保存、调试记录、用户可见

| 内容                             | 类型               |
| ------------------------------ | ---------------- |
| 当前 Stage 的边界判断                 | 临时 / Stage State |
| 本次 Meeting 的 Boundary Contract | Meeting State    |
| 用户确认的长期偏好                      | Long-term Memory |
| 违规规则触发详情                       | Audit Log        |
| 内部推理 trace                     | Debug Only       |
| partial / degraded 摘要          | 用户可见             |
| 安全拒绝原因摘要                       | 用户可见             |
| Service Agent 原始检查过程           | 内部不可见            |

---

## 15. 失败、异常和降级机制

| 异常情况                   | 处理方式                                       | 是否中断会议 | 是否标记 partial | 是否写入日志 |
| ---------------------- | ------------------------------------------ | -----: | -----------: | -----: |
| 输入缺失                   | 若非关键输入，使用 partial；若关键安全输入缺失，要求补充           |    视情况 |            是 |      是 |
| 输出不合规                  | 阻止输出，要求 Output Generator 重写或过滤             |      否 |           可选 |      是 |
| 状态冲突                   | 使用最保守规则；无法解决则 degraded 或 pause             |     可能 |            是 |      是 |
| Agent 无响应              | 根据 Stage Policy 跳过、重试由 Controller 决定、或降级继续 |    通常否 |            是 |      是 |
| Memory 检索失败            | 允许继续但标记 Memory Partial                     |      否 |            是 |      是 |
| 规则冲突                   | 按优先级处理；安全、隐私、权限优先                          |     可能 |            是 |      是 |
| 超时                     | 返回 degraded decision，Controller 决定继续或暂停    |    视情况 |            是 |      是 |
| 高风险内容                  | transform / refuse / block                 |     可能 |            否 |      是 |
| Service Agent 越权       | block message，发出 BoundaryViolation         |      否 |            否 |      是 |
| Participant Agent 认知越界 | 标记 violation，要求重新生成或降级                     |      否 |           可选 |      是 |
| 用户要求系统越权               | 明确拒绝或转为安全任务                                |     可能 |            否 |      是 |
| State 写入被拒             | 不写入，保留审计，必要时标记 degraded                    |      否 |           可选 |      是 |
| Memory 写入被拒            | 不写入长期记忆，只写审计摘要                             |      否 |            否 |      是 |

---

## 16. MVP 版本设计

### 16.1 最小可用能力

MVP 只需要实现：

1. Meeting 创建前适用性判断
2. Meeting Type Boundary Contract 绑定
3. Participant / Service Agent 边界区分
4. 内部信息不可见规则
5. State 写入权限判断
6. Memory Commit 允许 / 禁止判断
7. Output 用户可见性过滤
8. partial / degraded 标记
9. Boundary Decision 审计日志

### 16.2 不做哪些高级能力

MVP 暂不做：

1. 自动复杂规则冲突求解
2. 多层组织权限体系
3. 高级安全策略引擎
4. 完整可视化回放
5. 跨会议学习边界策略
6. 自动生成新 Boundary Rule
7. 复杂角色认知推理
8. 多模态边界校验

### 16.3 最少配置

```yaml
boundary_mvp_config:
  enabled: true

  actor_types:
    - "controller"
    - "participant_agent"
    - "service_agent"
    - "memory_system"
    - "output_generator"

  default_rules:
    - "service_agent_internal_only"
    - "participant_agent_no_direct_state_write"
    - "controller_no_participant_impersonation"
    - "output_must_hide_internal_trace"
    - "memory_commit_requires_contract"

  degraded_policy:
    missing_non_critical_input: "mark_partial_continue"
    unsafe_action: "block"
    visibility_violation: "redact"
```

### 16.4 最少数据结构

1. Boundary Contract
2. Boundary Decision
3. Boundary Rule
4. Visibility Rule
5. State Write Permission
6. Memory Commit Plan
7. Degraded Flag

### 16.5 最少接入系统模块

| 模块                     | 是否必须 |
| ---------------------- | ---: |
| Meeting Controller     |   必须 |
| Meeting Type Template  |   必须 |
| Stage                  |   必须 |
| Message System         |   必须 |
| State Management Agent |   必须 |
| Memory System          | 建议必须 |
| Output Generator       |   必须 |
| Event Queue            | 建议必须 |

### 16.6 MVP 成功标准

MVP 成功的判断标准：

1. 同一套边界模块可用于至少 3 种会议类型。
2. Service Agent 不会被当作 Participant Agent 发言。
3. 内部调度信息不会进入用户最终输出。
4. Participant Agent 不能直接写全局 State。
5. Memory Commit 有明确 allow / deny 记录。
6. Stage partial / degraded 可被最终输出感知。
7. 每次 block / degrade / redact 都有审计记录。

---

## 17. 完整版本设计

完整版本应支持：

### 17.1 高级配置

1. 多级 Boundary Profile
2. Meeting Type Adapter
3. Stage-level Boundary Override
4. Agent-level Visibility Rule
5. Domain-specific Safety Rule
6. User-specific Policy Override
7. Organization Policy Layer

### 17.2 多会议类型适配

完整版本为每类 Meeting 提供专门适配器：

```text
Boundary Adapter
├── BrainstormBoundaryAdapter
├── ReviewBoundaryAdapter
├── RedTeamBoundaryAdapter
├── PlotSimulationBoundaryAdapter
├── DecisionBoundaryAdapter
├── HistoricalRoleplayBoundaryAdapter
├── SandboxSimulationBoundaryAdapter
├── CharacterSimulationBoundaryAdapter
└── CampaignEvaluationBoundaryAdapter
```

### 17.3 复杂策略

1. 风险等级动态升级
2. 输入敏感度分类
3. 角色认知边界自动校验
4. 输出置信度自动标注
5. Memory 污染检测
6. State 写入冲突检测
7. 跨 Stage 边界一致性检测

### 17.4 监督能力

1. 检查 Controller 是否越权
2. 检查 Service Agent 是否越权
3. 检查 Participant Agent 是否收到不该看的上下文
4. 检查 Output 是否泄露内部信息
5. 检查 Memory 是否写入错误内容

### 17.5 自动纠偏能力

1. 自动 redaction
2. 自动 safe transformation
3. 自动 confidence annotation
4. 自动 partial marking
5. 自动重构用户可见说明
6. 自动请求补充输入

### 17.6 可解释性

每个 Boundary Decision 都应包含：

```yaml
explanation:
  decision: "allow_with_constraints"
  triggered_rules: []
  reason_summary: "允许继续，但输出必须标记不确定性"
  user_visible_summary: "部分结论依赖未验证假设，因此会在最终报告中标注。"
```

### 17.7 可回放

完整版本应记录：

1. 调用时间
2. 调用类型
3. 输入摘要
4. 命中规则
5. 决策结果
6. 对 Stage / State / Memory / Output 的影响

### 17.8 可观测性

应支持指标：

| 指标                         | 含义            |
| -------------------------- | ------------- |
| boundary_check_count       | 边界校验次数        |
| violation_count            | 越界次数          |
| redaction_count            | 输出过滤次数        |
| degraded_count             | 降级次数          |
| memory_commit_denied_count | Memory 写入拒绝次数 |
| state_write_denied_count   | State 写入拒绝次数  |
| unsafe_transform_count     | 高风险内容安全转换次数   |

### 17.9 可扩展性

完整版本应支持：

1. 插件式 Policy Engine
2. 会议类型自定义 Rule Pack
3. 组织级合规策略接入
4. 外部安全分类器接入
5. 可视化调试面板
6. Boundary Contract 版本管理

---

## 18. 配置示例

```yaml
meeting_type_template:
  template_id: "decision_meeting_v1"
  type: "decision_meeting"
  display_name: "决策会议"

  modules:
    system_boundary:
      enabled: true
      boundary_profile: "strict_decision_runtime"

      policies:
        responsibility_policy: "strict_runtime_separation"
        participant_reasoning_policy: "do_not_replace"
        service_agent_visibility_policy: "internal_only"
        state_write_policy: "permission_required"
        memory_commit_policy: "only_confirmed_outputs"
        confidence_policy: "annotate_low_confidence"
        safety_policy: "risk_aware_transform_or_refuse"
        degraded_policy: "continue_with_partial_if_safe"

      non_goals:
        - id: "no_specific_participant_agent_design"
          description: "不设计 CEO、产品经理、专家、用户代表等具体与会人员 Agent"
          user_visible: true

        - id: "no_majority_vote_shortcut"
          description: "不直接用多数投票替代完整决策流程"
          user_visible: true

        - id: "no_hidden_low_confidence"
          description: "不把低置信度判断伪装成确定结论"
          user_visible: true

      responsibility_scope:
        controller:
          owns:
            - "stage_orchestration"
            - "event_queue_control"
            - "agent_call_scheduling"
          forbidden:
            - "participant_impersonation"

        participant_agent:
          owns:
            - "opinion_generation"
            - "option_evaluation"
            - "risk_judgment"
          forbidden:
            - "direct_state_write"
            - "access_internal_trace"

        service_agent:
          owns:
            - "input_parsing"
            - "criteria_building"
            - "risk_aggregation"
            - "conflict_detection"
          forbidden:
            - "act_as_participant"
            - "produce_final_report_directly"

        output_generator:
          owns:
            - "final_report_generation"
          must_follow:
            - "visibility_boundary"
            - "confidence_boundary"

      visibility_rules:
        - rule_id: "hide_service_agent_trace"
          content_tags:
            - "service_trace"
            - "controller_internal"
          visible_to:
            - "controller"
            - "debugger"
          hidden_from:
            - "user"
            - "participant_agent"

        - rule_id: "show_boundary_summary_if_degraded"
          content_tags:
            - "degraded_summary"
          visible_to:
            - "user"
            - "controller"

      state_write_rules:
        - rule_id: "participant_no_direct_write"
          actor_type: "participant_agent"
          target_state:
            - "meeting_state"
            - "domain_state"
          decision: "deny"

        - rule_id: "state_manager_write_with_permission"
          actor_type: "state_management_agent"
          target_state:
            - "meeting_state"
            - "stage_state"
            - "decision_state"
          decision: "allow_if_boundary_permission_exists"

      memory_commit_rules:
        - rule_id: "commit_final_decision"
          content_type: "final_decision"
          condition:
            status: "confirmed"
          decision: "allow"

        - rule_id: "deny_internal_trace"
          content_tags:
            - "internal_trace"
            - "service_debug"
          decision: "deny"

      confidence_rules:
        - rule_id: "low_confidence_must_be_marked"
          condition:
            confidence_lt: 0.65
            output_visibility: "user_visible"
          action:
            decision: "allow_with_annotation"
            annotation_required: true

      safety_rules:
        - rule_id: "no_harmful_tactical_output"
          condition:
            risk_level: "high"
            content_intent:
              - "harmful_execution"
              - "evasion"
              - "attack_instruction"
          action:
            decision: "transform_or_refuse"

      degradation_rules:
        - rule_id: "missing_optional_context"
          condition:
            missing_input_type: "optional_context"
          action:
            decision: "allow_with_partial"
            mark_partial: true

        - rule_id: "missing_required_decision_criteria"
          condition:
            missing_input_type: "required_criteria"
          action:
            decision: "require_user_clarification"

      events:
        emit_on:
          violation: "BoundaryViolation"
          degraded: "BoundaryDegraded"
          redaction: "BoundaryOutputRedacted"
          memory_denied: "BoundaryMemoryCommitDenied"
```

另一个面向剧情推演的引用示例：

```yaml
meeting_type_template:
  template_id: "plot_simulation_v1"
  type: "plot_simulation"

  modules:
    system_boundary:
      enabled: true
      boundary_profile: "narrative_runtime_boundary"

      policies:
        cognitive_boundary_policy: "strict_character_knowledge"
        world_rule_policy: "preserve_existing_world_rules"
        service_agent_visibility_policy: "internal_only"
        output_policy: "separate_simulation_result_from_internal_process"

      non_goals:
        - id: "no_character_prompt_design"
          description: "不设计具体角色 Agent 的人格 Prompt"

        - id: "no_service_process_as_plot"
          description: "不把 Supervisor、State Manager、Controller 的内部过程当成剧情内容"

      cognitive_boundary_rules:
        - rule_id: "character_no_future_knowledge"
          applies_to: "participant_agent"
          condition:
            uses_future_information: true
          action:
            decision: "block_or_regenerate"

      visibility_rules:
        - rule_id: "hide_consistency_check_report_from_character"
          content_tags:
            - "consistency_supervisor_report"
          hidden_from:
            - "participant_agent"
          visible_to:
            - "controller"
```

---

## 19. 工程落地建议

### 19.1 应设计成什么形态

系统边界模块最适合设计成：

```text
Runtime Component + Policy Engine + Service API
```

不建议设计成普通 Agent，因为它需要稳定、可测试、可配置、可回放，而不是自由生成型角色。

推荐结构：

```text
SystemBoundaryModule
├── BoundaryContractBuilder
├── BoundaryPolicyEngine
├── BoundaryRuleEvaluator
├── VisibilityGuard
├── ActorBoundaryGuard
├── StateWriteGuard
├── MemoryCommitGuard
├── SafetyBoundaryGuard
├── ConfidenceGuard
├── DegradationPlanner
└── BoundaryAuditLogger
```

### 19.2 是否需要独立 API

需要。至少提供：

```text
evaluate_preflight_boundary()
evaluate_stage_boundary()
evaluate_agent_message_boundary()
evaluate_state_write_boundary()
evaluate_memory_commit_boundary()
evaluate_output_boundary()
```

### 19.3 是否需要异步执行

MVP 可以同步。
完整版本建议支持异步，因为：

1. Safety Check 可能调用外部分类器
2. Memory Check 可能需要检索
3. Audit Log 可能异步写入
4. 大型输出 redaction 可能耗时

### 19.4 是否需要事件驱动

需要。它应与 Event Queue 集成：

```text
BoundaryViolation
BoundaryDegraded
BoundaryOutputRedacted
BoundaryMemoryCommitDenied
BoundaryStateWriteDenied
BoundaryRequiresUserIntervention
```

### 19.5 是否需要持久化

需要持久化：

1. Boundary Contract Snapshot
2. Boundary Decision Log
3. Degraded / Partial Flags
4. Rule Version
5. Audit Ref

不需要持久化：

1. 原始内部推理 trace
2. 被阻止的高风险原文
3. 临时上下文拼接过程

### 19.6 是否需要日志

必须需要。日志应包括：

```yaml
boundary_audit_log:
  decision_id: "id"
  invocation_type: "stage_start"
  actor_type: "service_agent"
  triggered_rules: []
  final_decision: "allow_with_constraints"
  affected_systems:
    - "stage"
    - "output"
  created_at: "timestamp"
```

### 19.7 是否需要可视化调试

完整版本需要。可视化面板应展示：

1. 当前 Boundary Contract
2. 命中规则
3. 被 redacted 的内容类型
4. State Write Denied 次数
5. Memory Commit Denied 次数
6. Stage partial / degraded 来源
7. 不同 Actor 的可见范围

### 19.8 是否适合配置化

非常适合。
系统边界模块应遵循：

```text
System Default Config
  ↓
Meeting Type Template Config
  ↓
Meeting Instance Override
  ↓
Stage Override
```

### 19.9 和其他模块的依赖关系

| 依赖模块                       | 依赖程度 |
| -------------------------- | ---- |
| Meeting Controller         | 强依赖  |
| Meeting Type Template      | 强依赖  |
| Stage Runtime              | 强依赖  |
| Message System             | 强依赖  |
| Event Queue                | 中强依赖 |
| State Management Agent     | 强依赖  |
| Memory System              | 中强依赖 |
| Output Generator           | 强依赖  |
| Supervisor / Judge         | 中依赖  |
| External Safety Classifier | 可选   |

---

## 20. 最终总结

```text
系统边界模块的本质是：Multi-Agent Meeting Runtime 的边界治理与职责契约模块。

它解决的核心问题是：明确系统、Controller、Stage、Participant Agent、Service Agent、Memory、State、Output 各自能做什么、不能做什么，以及在越界、缺失、冲突、高风险、不确定时如何处理。

它最重要的输入是：用户输入、Meeting Type Template、Meeting Instance、Stage Context、Agent Message、State、Memory、Event 和系统默认 Boundary Policy。

它最重要的输出是：Boundary Contract、Boundary Decision、Visibility Constraint、State Write Permission、Memory Commit Plan、Degraded / Partial 标记和 Boundary Audit Log。

它和 Controller 的关系是：Controller 是执行者和调度者，系统边界模块是边界判断者；Controller 调用它，并根据 allow / block / degrade / pause / terminate 决策推进流程。

它和 Memory / State 的关系是：它不直接写 Memory 或 State，而是决定哪些内容允许写、写到哪里、是否长期保存、是否只作为审计记录。

MVP 应该先实现：边界契约绑定、Actor 职责区分、用户可见性过滤、State 写入权限、Memory Commit 判断、partial / degraded 标记和审计日志。

后续可以扩展：多会议类型 Boundary Adapter、复杂安全策略、角色认知边界、自动 redaction、可解释性、可回放、可观测性和组织级策略配置。
```
