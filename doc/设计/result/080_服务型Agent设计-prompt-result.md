先统一你资料里的几个概念冲突：

1. **Meeting Controller 不建议作为普通 Service Agent**：它是运行时主控组件，可以被“Agent 化实现”，但在架构边界上应高于普通服务型 Agent。
2. **State Manager 是唯一可信写状态入口**：其他 Service Agent 只能产出 `state_patch_request`，不能直接改 State。
3. **Memory / State Manager 建议拆分**：State Manager 负责会议内状态，Memory Committer 负责长期记忆提交。MVP 可以合并实现。
4. **Judge / Supervisor / Checker 都属于 Service Agent 子类型**：不需要单独设计“Judge Agent 类型”，统一归入监督型 Service Agent。
5. **Output Agent / Final Output Agent / Report Writer / Output Synthesizer 统一为 Output Synthesizer**。
6. **不同会议类型的差异，不应靠新增大量硬编码 Agent 解决**，而应通过 `Service Agent Profile + Skill Binding + Policy + Meeting Type Adapter` 解决。

下面是统一后的设计文档。

---

# 1. 模块一句话定义

```text
服务型Agent设计 模块是一个用于定义、注册、选择、调用、约束和治理 Multi-Agent Meeting System 中非参会型 Agent 的通用服务模块，它负责为不同会议类型提供解析、规划、调度、上下文构建、监督、评估、收敛、状态更新、记忆提交和输出整理等可复用服务能力。
```

它的本质不是“某几个固定 Agent 的列表”，而是一套 **Service Agent Runtime Specification**：

```text
Service Agent = 非参会角色 + 明确职责 + 输入输出协议 + Skill 绑定 + 权限边界 + 调用策略 + 状态写入规则 + 会议类型适配配置
```

---

# 2. 模块在系统中的位置

服务型Agent设计模块横跨多个系统层，但核心位于：

```text
Agent 服务层 + Runtime 支撑层 + 监督评估层 + Context/Memory 辅助层
```

它不是单纯的业务模块，也不是单纯的 Prompt 模板库，而是 Controller 调用服务型 Agent 的规范层。

## 2.1 所在层级

| 系统层                | 是否相关 | 关系                                                |
| ------------------ | ---: | ------------------------------------------------- |
| Meeting 管理层        |    是 | 为会议创建、类型推荐、流程规划提供服务型 Agent                        |
| Runtime 控制层        |    是 | 为 Controller 提供调度对象、调用协议、失败策略                     |
| Agent 服务层          |    是 | 本模块核心所在，定义所有非参会型 Agent                            |
| 监督 / 评估层           |    是 | 定义 Supervisor、Judge、Checker、Quality Gate          |
| Memory / Context 层 |    是 | 定义 Context Builder、State Manager、Memory Committer |
| Output / Report 层  |    是 | 定义 Output Synthesizer / Report Writer             |
| 配置 / 策略层           |    是 | 通过配置决定每类会议启用哪些 Service Agent                      |

## 2.2 和核心对象的关系

| 对象                     | 关系                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| Meeting Controller     | Controller 是调用者和流程主控；本模块提供可调用的 Service Agent Registry、Profile、Policy 和 Invocation Schema |
| Meeting Type Template  | Template 声明某会议类型需要哪些 Service Agent、哪些 Skill、哪些监督规则                                       |
| Meeting Instance       | Instance 记录本次会议实际启用的 Service Agent、调用历史、降级状态                                             |
| Stage                  | Stage 定义当前阶段需要哪些 Service Agent，以及它们的调用顺序                                                 |
| Turn                   | Turn Mode 下，服务型 Agent 可参与回合开始、行动收集、回合总结、收敛判断                                             |
| Participant Agent      | Service Agent 不扮演参会者，只为 Participant Agent 提供上下文、调度、监督和输出收集                               |
| Service Agent          | 本模块的核心对象                                                                                 |
| Message System         | Service Agent 读取、解析、路由、总结 Message，但不应随意篡改原始 Message                                      |
| Event Queue            | Service Agent 可产出 Event Suggestion，由 Controller 或 Event Queue Manager 入队                 |
| Memory System          | Service Agent 可请求读取 Memory；Memory Committer 决定哪些结果写入长期记忆                                 |
| State Management Agent | State Manager 是唯一可信状态写入口；其他 Service Agent 只能提交 Patch Request                             |
| Output Generator       | Output Synthesizer 提供结构化中间产物，Output Generator 生成用户可读结果                                   |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

没有服务型Agent设计模块，会出现这些问题：

| 问题         | 具体表现                                                             |
| ---------- | ---------------------------------------------------------------- |
| 会议流程不可控    | 多个 Agent 自由发言，缺少阶段目标、轮次控制、完成判断                                   |
| Agent 输出发散 | 创意会议变成闲聊，方案评审变成泛泛评价，剧情推演变成失控续写                                   |
| 信息无法复用     | 每次会议都重新解析输入、重新构造上下文，缺少可沉淀结构                                      |
| 决策不可追踪     | 不知道某个结论来自哪条证据、哪个阶段、哪个评估结果                                        |
| 上下文污染      | 角色 Agent 看到不该看到的信息，历史人物知道未来，小说人物越过认知边界                           |
| 结果无法解释     | 只有最终答案，没有过程中的假设、风险、冲突、取舍、少数意见                                    |
| 不同会议类型难以复用 | 头脑风暴、红队挑战、沙盒推演各自写一套流程，无法抽象                                       |
| 用户干预难处理    | 用户中途追加限制、要求切换方向，系统不知道如何 Patch Runtime                            |
| 质量不可控      | 缺少 Anti-Derailment、Quality Gate、Evidence Check、Consistency Check |
| 输出形态不稳定    | 每类会议输出结构不同，难以产品化、难以进入后续工作流                                       |

## 3.2 工程角度

服务型 Agent 必须模块化，因为它可以：

| 工程收益              | 说明                                                                  |
| ----------------- | ------------------------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 不需要内置所有解析、评估、监督、输出逻辑                                     |
| 避免逻辑散落            | Input Analyzer、Context Builder、Supervisor、Output Synthesizer 都有统一协议 |
| 支持配置化             | Meeting Type Template 可以声明启用哪些 Service Agent                        |
| 支持多会议类型复用         | 同一个 Conflict Detector 可用于决策、圆桌、方案评审、红队                              |
| 支持状态隔离            | 每个 Service Agent 明确读写权限，避免乱写 State                                  |
| 支持日志、调试、回放        | 每次 Service Agent 调用都有 Invocation Record                             |
| 支持扩展              | 新会议类型只需要新增 Adapter/Profile，不需要重写 Runtime                            |
| 支持降级              | 某个 Service Agent 失败时，可以跳过、替换、合并或标记 partial                          |
| 支持权限治理            | 不同 Agent 只能读写指定 State Slice 和 Memory Slice                          |
| 支持异步执行            | 评估型、监督型、检索型 Service Agent 可并行执行                                     |

---

# 4. 模块核心职责

| 职责                 | 说明                                                       | 输入                                          | 输出                                     | 触发时机                 |
| ------------------ | -------------------------------------------------------- | ------------------------------------------- | -------------------------------------- | -------------------- |
| Service Agent 注册   | 定义系统可用的服务型 Agent 类型、Profile、Skill、权限                     | Agent Registry、Skill Registry、Module Config | Service Agent Registry                 | 系统启动、模板加载时           |
| Service Agent 选择   | 根据 Meeting Type、Stage、目标和状态选择需要调用的服务型 Agent              | Meeting Type Template、Stage Config、State    | Service Agent Selection Plan           | Meeting 创建、Stage 开始前 |
| 输入解析               | 将用户输入解析为结构化任务、目标、约束、缺失信息                                 | User Request、附件、历史上下文                       | Input Analysis / Intake Package        | Meeting 创建时          |
| Meeting 类型推荐       | 判断适合哪类会议或组合流程                                            | Input Analysis、Meeting Type Registry        | Meeting Type Recommendation            | 输入解析后                |
| Stage 规划辅助         | 将 Meeting Type 转换为 Stage Plan 或补充 Stage                  | Meeting Type、Goal、Constraints、Template      | Stage Plan / Stage Patch               | Meeting 创建后、用户干预后    |
| Context 构建         | 为 Stage / Agent 构造上下文包，并控制可见性                            | State、Memory、Stage Rule、Visibility Rule     | Context Package                        | 每个 Stage / Turn 开始前  |
| Speaking / Turn 调度 | 规划发言顺序、行动收集顺序、轮次策略                                       | Stage Goal、Participant Refs、Turn Policy     | Speaking Plan / Action Plan            | Stage / Turn 执行前     |
| 消息解析与归类            | 将 Participant 输出转为结构化 Message / Finding / Claim / Action | Agent Messages、Stage Goal                   | Message Annotation / Finding Set       | Agent 输出后            |
| 监督与质检              | 检查跑题、重复、证据不足、认知越界、规则违反                                   | Messages、Stage Output、State、Rules           | Supervisor Report / Quality Report     | 每个关键 Stage 后         |
| 评估与评分              | 对方案、创意、风险、候选剧情、行动后果等进行评分                                 | Candidates、Criteria、Context                 | Evaluation Report / Ranking            | 评估阶段                 |
| 冲突识别               | 识别事实冲突、价值冲突、权重冲突、风险偏好冲突                                  | Messages、Evaluations、Claims                 | Conflict Report                        | 多方输出后                |
| 共识与收敛              | 提炼共识、保留分歧、形成决策草案或推荐路径                                    | Conflict Report、Evaluations、Criteria        | Consensus Draft / Decision Draft       | 收敛阶段                 |
| State Patch 生成     | 将阶段产物转为状态变更请求                                            | Stage Output、Reports、Events                 | State Patch Request                    | Stage 结束后            |
| Memory Commit 建议   | 选择可复用内容进入长期记忆                                            | Final Result、State Diff、Trace               | Memory Commit Patch                    | Meeting 结束后          |
| 输出整理               | 将内部结构化产物转为用户可读报告                                         | Stage Outputs、Reports、State                 | Structured Report / Final Output Draft | Stage 结束或 Meeting 结束 |
| 降级处理               | 在输入缺失、Agent 失败、规则冲突时给出降级方案                               | Error、State、Policy                          | Degraded Result / Fallback Plan        | 任意异常发生时              |

---

# 5. 模块不负责什么

```text
该模块不负责：
1. 不负责扮演具体参会者，例如 CEO、专家、历史人物、小说人物、NPC、法务、市场、用户代表。
2. 不负责替 Participant Agent 发表业务立场。
3. 不负责替用户做最终不可逆决策，只能形成建议、草案、风险说明和收敛结果。
4. 不负责直接修改长期 Memory，长期记忆写入必须经过 Memory Committer 和 Memory Policy。
5. 不负责绕过 State Manager 直接写 Meeting State。
6. 不负责决定整个系统的主循环，主循环由 Meeting Controller 负责。
7. 不负责保存所有原始上下文，只负责生成可控、可追踪、可复用的结构化产物。
8. 不负责把所有内部监督报告暴露给用户，是否暴露由 Output Policy 决定。
9. 不负责创建具体 Participant Agent，只能推荐需要的参与者类型、能力标签和上下文需求。
10. 不负责替代安全、合规、权限系统；它只能调用对应 Policy / Supervisor。
```

## 5.1 和其他模块边界

| 模块                     | 边界                                                             |
| ---------------------- | -------------------------------------------------------------- |
| Meeting Controller     | Controller 决定何时调用、如何推进；服务型 Agent 只返回结果或建议                      |
| Participant Agent      | Participant Agent 提供观点、行动、创意、判断；Service Agent 负责组织、检查、聚合       |
| Service Agent          | 本模块定义 Service Agent 的类型、协议、权限和运行规则                             |
| Memory System          | Memory System 提供存取能力；Memory Committer 决定写什么，但不绕过 Memory Policy |
| State Management Agent | State Manager 执行状态写入；其他服务型 Agent 只能提交 Patch Request            |
| Output Generator       | Output Generator 面向用户表达；Output Synthesizer 负责结构化整理             |
| Judge / Supervisor     | 它们是 Service Agent 子类，不单独作为会议参与者                                |

---

# 6. 核心概念抽象

| 概念                    | 定义                                        | 作用                                | 是否入 State |  是否入 Memory | 是否用户可见 |
| --------------------- | ----------------------------------------- | --------------------------------- | --------: | ----------: | -----: |
| Service Agent         | 非参会型、服务型、结构化输出 Agent                      | 提供解析、规划、监督、评估、输出等能力               | 是，记录引用和状态 |          可选 |  通常不可见 |
| Service Agent Type    | Agent 的通用类别，如 Analyzer、Planner、Supervisor | 支持抽象复用                            |         是 |           否 |      否 |
| Service Agent Profile | 某个会议类型下的具体配置                              | 适配不同 Meeting Type                 |         是 |          可选 |      否 |
| Service Capability    | Service Agent 能力集合                        | 决定能做什么                            |         是 |           否 |      否 |
| Skill Binding         | Agent 和 Skill 的绑定关系                       | 支持可插拔能力                           |         是 |           否 |      否 |
| Invocation Plan       | 当前阶段调用哪些 Service Agent 以及顺序               | 支持 Controller 调度                  |         是 |           否 |      否 |
| Invocation Record     | 一次 Service Agent 调用记录                     | 调试、回放、追踪                          |         是 | 可压缩入 Memory |      否 |
| Permission Scope      | Agent 可读写哪些 State / Memory / Message      | 防止越权                              |         是 |           否 |      否 |
| Context Package       | 给 Agent 的可见上下文                            | 控制信息边界                            |         是 |          可选 |   部分可见 |
| Supervisor Report     | 监督检查结果                                    | 判断是否通过、返工、降级                      |         是 |          可选 |   部分可见 |
| Evaluation Report     | 评分、排序、判断结果                                | 用于收敛和最终输出                         |         是 |          可选 |     可见 |
| State Patch Request   | 状态修改请求                                    | 进入 State Manager                  |         是 |           否 |      否 |
| Memory Commit Patch   | 长期记忆写入请求                                  | 进入 Memory System                  |         是 |           是 |      否 |
| Degraded State        | 降级状态说明                                    | 表示 partial / fallback / skipped   |         是 |          可选 |     可见 |
| Quality Gate          | 阶段质量门禁                                    | 判断 Pass / Partial / Block / Retry |         是 |          可选 |   部分可见 |
| Adapter Profile       | 会议类型适配配置                                  | 支持创意、决策、沙盒等差异                     |         是 |           否 |      否 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
service_agent_module_config:
  module_name: "service_agent_design"
  enabled: true

  default_runtime_mode: "controller_invoked" # controller_invoked | event_driven | hybrid

  registry:
    service_agent_registry_ref: "registry.service_agents.v1"
    skill_registry_ref: "registry.skills.v1"
    policy_registry_ref: "registry.policies.v1"

  default_policies:
    state_write_policy: "state_manager_only"
    memory_write_policy: "memory_committer_only"
    user_visibility_policy: "expose_summary_only"
    failure_policy: "mark_partial_and_continue"
    timeout_policy: "skip_or_fallback"
    supervisor_policy: "quality_gate_required"

  default_rules:
    service_agent_selection_rule: "meeting_type_stage_based"
    context_visibility_rule: "stage_scope_minimal"
    output_exposure_rule: "final_output_only"
    invocation_record_rule: "record_summary_trace"
    degraded_marking_rule: "propagate_to_final_output"

  supported_service_agent_types:
    - intake_analyzer
    - meeting_type_recommender
    - stage_planner
    - context_builder
    - speaking_scheduler
    - message_processor
    - evaluator
    - supervisor
    - conflict_detector
    - consensus_builder
    - convergence_detector
    - state_manager
    - memory_committer
    - output_synthesizer

  system_generated_fields:
    - module_instance_id
    - invocation_id
    - service_agent_instance_id
    - created_at
    - updated_at
```

## 7.2 Service Agent Definition

```yaml
service_agent_definition:
  agent_type: "supervisor" # required, system-defined
  agent_name: "AntiDerailmentSupervisor" # required
  description: "检查跑题、重复、空泛、目标偏离" # required

  lifecycle:
    scope: "meeting_instance" # system | meeting_instance | stage | turn
    reusable: true
    stateless: false

  permissions:
    readable_state_slices:
      - "meeting_state"
      - "stage_state"
      - "message_state"
    writable_state_slices:
      - "none" # 普通 Service Agent 不直接写 State
    can_emit_state_patch_request: true
    can_emit_event_suggestion: true
    can_read_memory: true
    can_write_memory: false
    user_visible_output: "summary_only"

  skills:
    required:
      - "relevance_check"
      - "redundancy_detection"
      - "quality_scoring"
    optional:
      - "repair_instruction_generation"

  input_schema_ref: "schema.supervisor_input.v1"
  output_schema_ref: "schema.supervisor_report.v1"

  failure_policy:
    on_timeout: "mark_partial"
    on_invalid_output: "retry_once_then_degrade"
    on_missing_input: "return_insufficient_context"

  created_by: "system"
```

## 7.3 Module State

```yaml
service_agent_module_state:
  module_instance_id: "sam_001"
  meeting_id: "meeting_123"

  enabled_agents:
    - service_agent_instance_id: "sa_anti_derailment_001"
      agent_type: "supervisor"
      profile_ref: "profiles.common.anti_derailment"
      status: "ready"

  stage_bindings:
    - stage_id: "stage_02_divergence"
      required_service_agents:
        - "context_builder"
        - "speaking_scheduler"
        - "divergence_supervisor"
      optional_service_agents:
        - "novelty_evaluator"

  invocation_records:
    - invocation_id: "inv_001"
      stage_id: "stage_02_divergence"
      agent_type: "context_builder"
      status: "success"
      started_at: "system_generated"
      ended_at: "system_generated"
      output_ref: "state.stage.stage_02.context_package"
      degraded: false

  degraded_state:
    is_degraded: false
    degraded_reasons: []
    partial_outputs: []
```

## 7.4 Module Input

```yaml
service_agent_module_input:
  request_id: "req_001" # system-generated
  meeting_id: "meeting_123" # required
  stage_id: "stage_02" # optional
  turn_id: "turn_03" # optional

  trigger:
    trigger_type: "stage_start" # meeting_create | stage_start | agent_message_received | stage_end | user_intervention | error
    source: "meeting_controller"
    event_ref: "event_456"

  user_input:
    raw_text: "用户原始输入" # user-provided
    attachments: [] # user-provided
    output_preference: "markdown_report" # user-provided optional

  system_input:
    meeting_type: "brainstorm"
    meeting_goal: "生成 20 个产品创意并筛选 3 个"
    stage_goal: "进行发散"
    meeting_state_ref: "state.meeting"
    stage_state_ref: "state.stage.stage_02"
    memory_refs:
      - "memory.project_context"
    template_ref: "template.brainstorm.v1"

  messages:
    message_refs:
      - "msg_001"
      - "msg_002"
```

## 7.5 Module Output

```yaml
service_agent_module_output:
  request_id: "req_001"
  meeting_id: "meeting_123"
  stage_id: "stage_02"

  status: "success" # success | partial | degraded | failed | blocked

  service_results:
    - agent_type: "context_builder"
      result_ref: "state.stage.stage_02.context_package"
      status: "success"

    - agent_type: "divergence_supervisor"
      result_ref: "state.stage.stage_02.divergence_report"
      status: "partial"

  controller_directives:
    next_action: "continue_stage" # continue_stage | advance_stage | insert_stage | retry_stage | pause | terminate
    reason: "发散数量足够，但新颖性不足，建议进入补充发散"
    confidence: 0.78

  state_patch_requests:
    - patch_id: "patch_001"
      target_state_slice: "stage_state"
      patch_type: "append_report"
      payload_ref: "report.divergence_quality"

  event_suggestions:
    - event_type: "quality_low_event"
      severity: "medium"
      payload:
        stage_id: "stage_02"
        reason: "idea_diversity_low"

  user_visible_summary:
    visible: true
    summary: "当前阶段已完成，但创意多样性偏低，系统已标记为 partial。"

  internal_trace_ref: "trace.service_agent.req_001"
```

## 7.6 Module Event

```yaml
service_agent_event:
  event_id: "event_sa_001"
  event_type: "service_agent_invocation_requested"
  source: "meeting_controller"
  target: "service_agent_module"

  payload:
    meeting_id: "meeting_123"
    stage_id: "stage_02"
    agent_type: "context_builder"
    priority: "high"

  event_policy:
    enqueue_mode: "controller_approved"
    retryable: true
    timeout_ms: 30000
```

常见事件类型：

```yaml
service_agent_event_types:
  - service_agent_invocation_requested
  - service_agent_invocation_completed
  - service_agent_invocation_failed
  - service_agent_output_invalid
  - service_agent_degraded
  - quality_gate_passed
  - quality_gate_partial
  - quality_gate_blocked
  - state_patch_requested
  - memory_commit_requested
  - context_package_ready
  - user_intervention_parsed
  - stage_repair_requested
```

## 7.7 Module Message

```yaml
service_agent_message:
  message_id: "msg_sa_001"
  message_type: "supervisor_report_message"
  source_agent_type: "anti_derailment_supervisor"
  target: "meeting_controller"

  visibility:
    user_visible: false
    participant_visible: false
    service_visible: true

  payload:
    report_type: "anti_derailment"
    status: "warning"
    issues:
      - issue_type: "off_topic"
        severity: "medium"
        evidence_refs:
          - "msg_participant_003"
    suggested_action: "repair_stage_output"

  routing:
    route_type: "controller_only"
    stage_scope: "current_stage"
```

## 7.8 Module Result

```yaml
service_agent_module_result:
  result_id: "sam_result_001"
  meeting_id: "meeting_123"
  stage_id: "stage_02"

  result_type: "stage_service_result"
  status: "partial"

  completed_service_agents:
    - "context_builder"
    - "speaking_scheduler"
    - "divergence_supervisor"

  skipped_service_agents:
    - agent_type: "novelty_evaluator"
      reason: "not_required_by_stage_rule"

  blocking_issues: []
  warnings:
    - "idea_diversity_low"

  next_controller_action:
    action_type: "insert_repair_stage"
    target_stage_type: "supplementary_divergence"
    reason: "多样性不足"

  trace:
    invocation_record_refs:
      - "inv_001"
      - "inv_002"
```

## 7.9 Module Error / Degraded State

```yaml
service_agent_degraded_state:
  degraded_id: "deg_001"
  meeting_id: "meeting_123"
  stage_id: "stage_02"

  degraded_type: "missing_input" # missing_input | timeout | invalid_output | state_conflict | memory_failure | rule_conflict
  severity: "medium" # low | medium | high | blocking

  affected_agents:
    - "criteria_builder"

  impact:
    stage_status: "partial"
    final_output_must_disclose: true
    state_update_allowed: true
    memory_commit_allowed: false

  fallback:
    fallback_strategy: "use_default_criteria"
    fallback_source: "meeting_type_template"
    confidence: 0.62

  log_policy:
    write_debug_log: true
    expose_to_user: "summary"
```

---

# 8. 输入与输出设计

## 8.1 输入

| 输入类型                | 内容                                                    | 来源                    | 用途                   |
| ------------------- | ----------------------------------------------------- | --------------------- | -------------------- |
| 用户输入                | 原始请求、目标、限制、输出格式、附件                                    | User                  | Intake、目标解析、约束提取     |
| Meeting Template 输入 | 默认 Stage、Service Agent 配置、规则、Skill 绑定                 | Meeting Type Template | 决定启用哪些 Service Agent |
| Meeting Instance 输入 | 本次会议的目标、状态、参与者引用、已执行阶段                                | Meeting Instance      | 运行时适配                |
| Stage 输入            | Stage Goal、Stage Type、Completion Rule、Visibility Rule | Stage                 | 当前阶段调用计划             |
| Agent Message 输入    | Participant 输出、Service Agent 输出、系统消息                  | Message System        | 评估、监督、聚合             |
| Memory 输入           | 历史会议结果、用户偏好、项目上下文、角色状态                                | Memory System         | 构建上下文和复用经验           |
| State 输入            | Meeting State、Stage State、Turn State、Domain State     | State Store           | 保证运行一致性              |
| Event 输入            | 用户干预、失败、质量低、阶段完成、消息到达                                 | Event Queue           | 触发服务型 Agent          |

## 8.2 输出

| 输出对象               | 输出内容                                                                 | 是否用户可见 |
| ------------------ | -------------------------------------------------------------------- | -----: |
| 给 Controller       | Invocation Result、Next Action、Event Suggestion、Degraded Signal       |      否 |
| 给 Stage            | Stage Context、Speaking Plan、Quality Gate Result、Stage Service Result |     部分 |
| 给 Agent            | Agent Context Package、Task Instruction、Visibility Slice              |      否 |
| 给 Memory           | Memory Commit Patch、Reusable Context、Trace Summary                   |      否 |
| 给 Output Generator | Structured Stage Output、Final Report Draft、Warnings                  |     部分 |
| 给用户                | 阶段摘要、最终报告、风险提示、partial 说明                                            |      是 |
| 系统内部               | Invocation Trace、Debug Log、Permission Check、Raw Supervisor Report    |      否 |

---

# 9. 运行流程设计

## Step 1：接收触发请求

**触发条件：**

```text
Meeting 创建、Stage 开始、Turn 开始、Agent 消息产生、Stage 结束、用户干预、异常发生
```

**处理逻辑：**

1. Controller 创建 `service_agent_module_input`。
2. 标记触发来源。
3. 附带当前 Meeting / Stage / Turn / State / Message 引用。

**产物：**

```text
Service Agent Invocation Request
```

**失败 / partial：**

| 情况            | 处理                           |
| ------------- | ---------------------------- |
| 缺少 meeting_id | 阻断                           |
| 缺少 stage_id   | 若是 Meeting 级任务可继续，否则 partial |
| 缺少 State Ref  | 降级为无状态调用                     |

---

## Step 2：解析当前 Meeting / Stage 状态

**触发条件：** 收到 Invocation Request 后。

**处理逻辑：**

1. 读取 Meeting Type。
2. 读取 Stage Type。
3. 读取当前 Stage Goal。
4. 读取已启用 Service Agent。
5. 读取降级状态。

**产物：**

```text
Runtime Service Context
```

**失败 / partial：**

| 情况              | 处理                   |
| --------------- | -------------------- |
| Stage 状态不完整     | 标记 partial           |
| Meeting Type 缺失 | 使用 fallback template |
| State 版本冲突      | 请求 State Manager 校验  |

---

## Step 3：选择 Service Agent

**触发条件：** 完成运行时上下文解析。

**处理逻辑：**

根据以下规则选择：

```text
Meeting Type → Stage Type → Trigger Type → Required Capability → Policy → Available Agent
```

例如：

```text
brainstorm + divergence_stage + stage_end
→ Divergence Supervisor + Idea Structuring Agent + Anti-Derailment Agent
```

**产物：**

```yaml
service_agent_selection_plan:
  required_agents: []
  optional_agents: []
  skipped_agents: []
  execution_mode: "sequential" # sequential | parallel | hybrid
```

**失败 / partial：**

| 情况           | 处理                    |
| ------------ | --------------------- |
| 必需 Agent 不存在 | 使用 fallback agent 或阻断 |
| 可选 Agent 不存在 | 跳过，不影响会议              |
| 多个 Agent 冲突  | 按 priority_rule 选择    |

---

## Step 4：构建 Context Package

**触发条件：** Service Agent 调用前。

**处理逻辑：**

1. 根据权限读取 State Slice。
2. 根据 Visibility Rule 裁剪上下文。
3. 根据 Token Budget 压缩上下文。
4. 注入 Stage Goal、Output Schema、Policy。

**产物：**

```text
Service Agent Context Package
```

**失败 / partial：**

| 情况          | 处理                               |
| ----------- | -------------------------------- |
| Memory 检索失败 | 使用当前 State，标记 memory_unavailable |
| 上下文过长       | 压缩                               |
| 可见性冲突       | 使用最小可见原则                         |

---

## Step 5：调用 Service Agent

**触发条件：** Context Package Ready。

**处理逻辑：**

1. Controller 或 Agent Runtime 调用目标 Service Agent。
2. 绑定对应 Skill。
3. 限制输出 Schema。
4. 设置超时与失败策略。

**产物：**

```text
Raw Service Agent Output
```

**失败 / partial：**

| 情况          | 处理                      |
| ----------- | ----------------------- |
| 超时          | retry / skip / fallback |
| 输出不是合法 JSON | 修复一次，失败则 invalid_output |
| Agent 无响应   | 标记 degraded             |

---

## Step 6：校验输出

**触发条件：** Service Agent 返回结果后。

**处理逻辑：**

1. Schema Validation。
2. Permission Validation。
3. Safety / Policy Validation。
4. State Patch 合法性校验。
5. 用户可见性标记。

**产物：**

```text
Validated Service Result
```

**失败 / partial：**

| 情况         | 处理       |
| ---------- | -------- |
| 输出字段缺失     | partial  |
| 越权写 State  | 拒绝 Patch |
| 输出包含不应暴露内容 | Redact   |

---

## Step 7：生成 State Patch Request / Event Suggestion

**触发条件：** 输出校验通过。

**处理逻辑：**

1. 将结构化结果转为 State Patch Request。
2. 将异常、低质量、完成状态转为 Event Suggestion。
3. 不直接写 State，不直接入队，交由 Controller / State Manager 处理。

**产物：**

```text
State Patch Request
Event Suggestion
Controller Directive
```

---

## Step 8：Controller 解释结果

**触发条件：** Service Agent Module 返回结果。

Controller 根据结果执行：

```text
continue_stage
advance_stage
insert_stage
retry_stage
pause
terminate
mark_partial
request_user_input
```

**产物：**

```text
Stage Transition Decision
```

---

## Step 9：写入 State / Memory

**触发条件：** Controller 批准 State Patch 或 Memory Commit。

**处理逻辑：**

1. State Manager 校验 Patch。
2. 写入 Meeting / Stage / Turn / Domain State。
3. Meeting 结束时由 Memory Committer 选择长期记忆。
4. 标记 traceability。

**产物：**

```text
Updated State
State Diff
Memory Commit Record
```

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                                                                                 | 需要增强的能力                | 典型输入            | 典型输出               |
| ------ | ------------------------------------------------------------------------------------------------------ | ---------------------- | --------------- | ------------------ |
| 创意推进   | 启用 Intake、Domain Classification、Divergence / Convergence Supervisor、Idea Structuring、Novelty Evaluator | 创意成熟度判断、新颖性、差异化、发散质量   | 原始创意、目标、约束、领域   | 创意池、候选方案、收敛建议      |
| 方案评审   | 启用 Material Checker、Review Dimension Planner、Quality Supervisor、Risk Classifier、Consensus Resolver     | 证据链、评审维度、风险分级、行动项      | 方案文档、评审目标、限制    | 评审报告、风险矩阵、修改建议     |
| 红队挑战会议 | 启用 Scope Boundary、Threat Modeling、Attack Surface、Evidence Check、Safety Supervisor                      | 防御性风险建模、安全边界、证据等级、合规降级 | 系统/方案/流程、挑战目标   | 风险清单、防御建议、Go/No-Go |
| 剧情推演   | 启用 Plot Candidate Generator、Timeline Supervisor、Canon Supervisor、Cognitive Boundary Supervisor         | 因果链、世界观一致性、角色认知边界      | 剧情背景、当前状态、目标    | 候选剧情、选定路径、状态变化     |
| 决策会议   | 启用 Option Collector、Criteria Builder、Option Evaluator、Trade-off Analyzer、Decision Facilitator          | 多标准决策、权重、假设、取舍         | 决策问题、候选方案、约束    | 决策草案、取舍分析、风险说明     |
| 历史人物扮演 | 启用 Historical Context Loader、Timeline Boundary、Source Reliability、Era Cognitive Supervisor             | 史实一致性、时代边界、史料可靠性       | 历史人物、时间锚点、任务    | 历史语境包、边界报告、结构化输出   |
| 沙盒推演   | 启用 Scenario Framer、Rule Builder、Turn Controller、Action Validator、Consequence Evaluator                 | 回合制、资源规则、行动合法性、后果评估    | 局势、参与方、资源、目标    | 回合结果、状态 Diff、收敛判断  |
| 头脑风暴   | 启用 Meeting Intake、Planner、Divergence Supervisor、Idea Structuring、Quality Gate                          | 发散数量、多样性、去重聚类、反跑题      | 议题、目标、约束        | 创意池、聚类结果、Top Ideas |
| 小说人物模拟 | 启用 Story Context Loader、Character State Manager、Consistency Judge、Repair Agent                         | 人物状态、章节边界、行为可信度、语言风格   | 小说文本、章节、人物、场景   | 行为推演、对话结果、状态 Delta |
| 宣发方案评价 | 启用 Campaign Understanding、Criteria Builder、多维 Judge、Convergence Decision、Evaluation Structuring        | 品牌、渠道、受众、创意、合规、竞品差异    | 宣发方案、目标用户、渠道、预算 | 评分矩阵、优化建议、执行清单     |

---

# 11. 需要的 Skill 设计

| Skill                    | 作用            | 输入                       | 输出                  | 适用场景        | 可复用性 |
| ------------------------ | ------------- | ------------------------ | ------------------- | ----------- | ---- |
| Request Parsing          | 解析用户请求        | User Request             | Structured Intake   | 所有会议        | 高    |
| Intent Classification    | 判断任务意图        | Intake Package           | Intent Type         | Meeting 推荐  | 高    |
| Meeting Type Matching    | 匹配会议类型        | Intent、Constraints       | Recommendation      | 所有会议        | 高    |
| Stage Planning           | 生成 Stage Plan | Meeting Type、Goal        | Stage Plan          | 所有会议        | 高    |
| Context Packaging        | 构建上下文包        | State、Memory、Stage Rule  | Context Package     | 所有会议        | 高    |
| Visibility Control       | 控制信息可见性       | Context、Policy           | Visible Context     | 角色模拟、历史、沙盒  | 高    |
| Turn Taking              | 发言 / 行动顺序规划   | Stage、Participants       | Speaking Plan       | 圆桌、沙盒、头脑风暴  | 高    |
| Message Routing          | 消息路由          | Message、Route Rule       | Routed Message      | 所有会议        | 高    |
| Claim Extraction         | 提取主张和事实声明     | Messages                 | Claim Map           | 评审、决策、红队    | 高    |
| Evidence Mapping         | 建立证据链         | Claims、Evidence          | Evidence Map        | 评审、红队、历史    | 高    |
| Quality Scoring          | 质量评分          | Stage Output、Criteria    | Quality Report      | 所有会议        | 高    |
| Anti-Derailment          | 防跑题           | Messages、Goal            | Derailment Report   | 所有会议        | 高    |
| Conflict Detection       | 识别分歧          | Opinions、Claims          | Conflict Report     | 决策、圆桌、评审    | 高    |
| Consensus Extraction     | 提炼共识          | Conflict Report、Messages | Consensus Draft     | 决策、圆桌       | 高    |
| Criteria Building        | 构建评价标准        | Goal、Constraints         | Criteria            | 决策、宣发、评审    | 高    |
| Option Evaluation        | 方案评分          | Options、Criteria         | Evaluation Report   | 决策、评审       | 高    |
| Risk Assessment          | 风险识别和评分       | Options、Context          | Risk Report         | 红队、评审、宣发    | 高    |
| Assumption Detection     | 隐含假设识别        | Plan、Claims              | Assumption Report   | 决策、红队、宣发    | 高    |
| Causal Reasoning         | 因果链分析         | Events、Actions           | Causal Report       | 剧情、沙盒、红队    | 高    |
| Timeline Check           | 时间线检查         | Events、Timeline          | Timeline Report     | 历史、小说、剧情、沙盒 | 高    |
| Cognitive Boundary Check | 认知边界检查        | Character State、Output   | Boundary Report     | 历史、小说、剧情    | 中高   |
| State Diff Generation    | 生成状态变更        | Stage Output             | State Diff          | 所有会议        | 高    |
| Memory Selection         | 选择可写入记忆内容     | Final Result、Trace       | Memory Commit Patch | 所有会议        | 高    |
| Output Structuring       | 结构化输出         | Reports、State            | Final Draft         | 所有会议        | 高    |
| Repair Instruction       | 生成修复指令        | Supervisor Report        | Repair Plan         | 高质量流程       | 中    |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "on_meeting_create"
    condition:
      event_type: "meeting_created"
    actions:
      invoke:
        - "input_analyzer"
        - "meeting_type_recommender"

  - rule_id: "on_stage_start"
    condition:
      event_type: "stage_started"
    actions:
      invoke:
        - "context_builder"
        - "speaking_scheduler"

  - rule_id: "on_agent_message"
    condition:
      event_type: "participant_message_received"
    actions:
      invoke:
        - "message_processor"
        - "topic_router"

  - rule_id: "on_stage_end"
    condition:
      event_type: "stage_completed"
    actions:
      invoke:
        - "quality_supervisor"
        - "output_synthesizer"

  - rule_id: "on_meeting_end"
    condition:
      event_type: "meeting_completed"
    actions:
      invoke:
        - "memory_committer"
```

## 12.2 选择规则

```yaml
selection_rules:
  primary_order:
    - meeting_type
    - stage_type
    - trigger_type
    - required_capability
    - agent_availability
    - priority

  fallback:
    if_domain_agent_missing: "use_common_agent"
    if_optional_agent_missing: "skip"
    if_required_agent_missing: "mark_partial_or_block"
```

## 12.3 优先级规则

```yaml
priority_rules:
  blocking_supervisors:
    - "safety_supervisor"
    - "state_validation_supervisor"
    - "cognitive_boundary_supervisor"

  high_priority:
    - "context_builder"
    - "state_manager"
    - "quality_gate"

  normal_priority:
    - "evaluator"
    - "conflict_detector"
    - "output_synthesizer"
```

## 12.4 冲突处理规则

```yaml
conflict_rules:
  state_patch_conflict:
    resolution: "state_manager_decides"
  supervisor_conflict:
    resolution: "controller_uses_most_conservative_blocking_result"
  evaluation_score_conflict:
    resolution: "preserve_disagreement_and_pass_to_convergence"
  output_conflict:
    resolution: "output_synthesizer_marks_uncertainty"
```

## 12.5 降级规则

```yaml
degradation_rules:
  missing_input:
    action: "mark_partial_continue"
    disclose_in_final: true

  memory_failure:
    action: "continue_without_memory"
    disclose_in_final: false

  optional_agent_timeout:
    action: "skip_optional_agent"
    disclose_in_final: false

  required_agent_timeout:
    action: "fallback_or_mark_partial"
    disclose_in_final: true

  safety_block:
    action: "block_or_redact"
    disclose_in_final: true
```

## 12.6 完成判断规则

```yaml
completion_rules:
  service_agent_invocation_completed:
    required:
      - "schema_valid"
      - "permission_valid"
      - "status_not_failed"
    optional:
      - "quality_score_above_threshold"

  stage_service_completed:
    required:
      - "required_service_agents_completed"
      - "blocking_supervisors_passed"
    partial_allowed:
      - "optional_service_agents_skipped"
      - "missing_noncritical_context"
```

## 12.7 可见性规则

```yaml
visibility_rules:
  default:
    participant_visible: false
    user_visible: false
    service_visible: true

  expose_to_user:
    allowed_outputs:
      - "final_report"
      - "stage_summary"
      - "risk_warning"
      - "partial_disclosure"

  never_expose:
    - "raw_system_prompt"
    - "internal_agent_ranking"
    - "hidden_controller_policy"
    - "private_debug_trace"
```

## 12.8 State 写入规则

```yaml
state_write_rules:
  normal_service_agent:
    can_direct_write_state: false
    can_emit_patch_request: true

  state_manager:
    can_direct_write_state: true
    requires_validation: true

  controller:
    can_request_state_update: true
    can_direct_write_state: false
```

## 12.9 Memory 写入规则

```yaml
memory_write_rules:
  memory_committer_only: true

  writable_content:
    - "final_decision"
    - "reusable_context"
    - "confirmed_state_diff"
    - "user_preference"
    - "stable_project_fact"

  non_writable_content:
    - "raw_agent_message"
    - "failed_candidate_without_value"
    - "temporary_stage_noise"
    - "invalid_action"
```

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  intervention_types:
    - add_constraint
    - change_goal_before_start
    - add_participant_agent
    - request_stop
    - request_summary
    - correct_input

  handling:
    parse_by: "user_intervention_handler"
    apply_by: "meeting_controller"
    state_update_by: "state_manager"
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

| 时机              | 调用的 Service Agent                                         |
| --------------- | --------------------------------------------------------- |
| Meeting 创建      | Input Analyzer、Meeting Type Recommender                   |
| Template 确定     | Stage Planner、Skill Selector                              |
| Stage 开始        | Context Builder、Speaking Scheduler                        |
| Participant 发言后 | Message Processor、Topic Router、Monitor                    |
| Stage 结束        | Quality Supervisor、Output Synthesizer、State Patch Builder |
| 出现冲突            | Conflict Detector、Consensus Builder                       |
| 需要决策            | Decision Facilitator、Trade-off Analyzer                   |
| 用户干预            | User Intervention Handler                                 |
| Meeting 结束      | Output Synthesizer、Memory Committer                       |

## 13.2 Controller 给它什么输入

```yaml
controller_to_service_agent_module:
  meeting_id: string
  meeting_type: string
  stage_id: string
  trigger_type: string
  state_refs: []
  memory_refs: []
  message_refs: []
  stage_goal: string
  policies: object
  output_schema: object
```

## 13.3 它返回什么结果

```yaml
service_agent_module_to_controller:
  status: "success | partial | degraded | failed | blocked"
  service_results: []
  controller_directives:
    next_action: string
    reason: string
    confidence: number
  state_patch_requests: []
  event_suggestions: []
  user_visible_summary: object
```

## 13.4 Controller 如何解释它的结果

| 返回状态     | Controller 行为                     |
| -------- | --------------------------------- |
| success  | 继续当前 Stage 或进入下一 Stage            |
| partial  | 继续，但标记 partial，最终输出披露             |
| degraded | 使用 fallback，可能插入修复 Stage          |
| failed   | 根据必需程度决定 retry / skip / terminate |
| blocked  | 暂停或终止会议，等待用户或安全处理                 |

## 13.5 它是否能主动触发 Event

可以产出：

```text
Event Suggestion
```

但不建议直接入队。推荐流程：

```text
Service Agent → Event Suggestion → Controller 审批 → Event Queue 入队
```

## 13.6 它是否能修改 State

普通 Service Agent 不能直接修改 State。

```text
普通 Service Agent → State Patch Request → State Manager → State Diff → Updated State
```

## 13.7 它是否能影响 Stage 流程

可以通过 Controller Directive 影响：

```yaml
controller_directives:
  next_action:
    - continue_stage
    - advance_stage
    - retry_stage
    - insert_stage
    - skip_stage
    - pause
    - terminate
```

## 13.8 它是否能终止 / 暂停 / 降级会议

它不能直接终止会议，但可以建议：

```yaml
event_suggestion:
  event_type: "meeting_block_requested"
  reason: "blocking_safety_issue"
```

最终由 Controller 执行。

---

# 14. 和 Memory / State 的关系

## 14.1 需要读哪些 State

| State         | 用途                   |
| ------------- | -------------------- |
| Meeting State | 当前会议目标、类型、全局状态、参与者引用 |
| Stage State   | 当前阶段目标、输入、输出、完成情况    |
| Turn State    | 当前轮次、发言顺序、行动状态       |
| Message State | 消息历史、路由、可见性          |
| Domain State  | 剧情、方案、创意池、风险池、决策对象等  |
| Quality State | 监督报告、质量门禁、partial 标记 |
| Output State  | 阶段输出、最终输出草稿          |

## 14.2 需要写哪些 State

普通 Service Agent 不直接写，只请求写入：

| 写入目标          | 写入内容                                                   |
| ------------- | ------------------------------------------------------ |
| Stage State   | Context Package、Supervisor Report、Evaluation Report    |
| Meeting State | Meeting Type Recommendation、Stage Plan、Degraded Flag   |
| Domain State  | Idea Pool、Risk Matrix、Decision Criteria、Plot Candidate |
| Quality State | Quality Gate Result、Warning、Blocking Issue             |
| Output State  | Stage Output Draft、Final Output Draft                  |

## 14.3 需要读哪些 Memory

| Memory                 | 用途                  |
| ---------------------- | ------------------- |
| User Preference Memory | 输出偏好、风格偏好、会议偏好      |
| Project Memory         | 项目背景、历史决策、长期目标      |
| Meeting Memory         | 历史会议产物、可复用模板        |
| Domain Memory          | 角色状态、世界状态、方案历史、品牌资料 |
| Skill Memory           | 已验证过的策略、评估标准、模板片段   |

## 14.4 需要写哪些 Memory

只通过 Memory Committer 写入：

| 内容       | 是否长期保存 |
| -------- | -----: |
| 最终决策     |      是 |
| 已确认的状态变化 |      是 |
| 可复用评审标准  |      是 |
| 用户明确偏好   |      是 |
| 阶段临时草稿   |      否 |
| 原始中间推理   |      否 |
| 失败调用细节   |  仅调试日志 |

## 14.5 临时上下文、长期保存、调试记录、用户可见

| 内容                            | 类型        | 是否用户可见 |
| ----------------------------- | --------- | -----: |
| Agent Context Package         | 临时上下文     |      否 |
| Supervisor Raw Report         | 调试 / 质量记录 |    通常否 |
| Evaluation Summary            | 阶段状态      |     可见 |
| State Diff                    | 状态记录      |   部分可见 |
| Final Output                  | 用户输出      |      是 |
| Invocation Trace              | 调试记录      |      否 |
| Memory Commit Record          | 长期记忆记录    |    通常否 |
| Partial / Degraded Disclosure | 用户输出元信息   |      是 |

---

# 15. 失败、异常和降级机制

| 异常情况                | 处理方式                                          |          是否中断会议 | 是否标记 partial | 是否写入日志 |
| ------------------- | --------------------------------------------- | --------------: | -----------: | -----: |
| 输入缺失                | Input Analyzer 标记 missing，使用默认模板或请求补充         |      否，除非关键输入缺失 |            是 |      是 |
| 输出不合规               | Schema 修复一次，失败则丢弃或降级                          |             通常否 |            是 |      是 |
| 状态冲突                | 交给 State Manager 校验，拒绝非法 Patch                |          高风险时中断 |            是 |      是 |
| Agent 无响应           | 按必需程度 retry / skip / fallback                 | 必需 Agent 失败可能中断 |            是 |      是 |
| Memory 检索失败         | 使用当前 State 继续，标记 memory_unavailable           |               否 |           可选 |      是 |
| 规则冲突                | 使用优先级规则，保守策略优先                                |           视严重程度 |            是 |      是 |
| 超时                  | 停止该 Agent 调用，启用 fallback                      |   否，除非阻塞型 Agent |            是 |      是 |
| Supervisor Blocking | 暂停或插入修复 Stage                                 |              可能 |            是 |      是 |
| 安全边界触发              | 阻断、改写、防御性降级                                   |              可能 |            是 |      是 |
| Context 超限          | 压缩上下文，降低证据粒度                                  |               否 |           可选 |      是 |
| Skill 不可用           | 使用 fallback skill 或跳过可选能力                     |               否 |           可选 |      是 |
| 多 Agent 结论冲突        | 保留分歧，交给 Conflict Detector / Consensus Builder |               否 |            否 |      是 |

---

# 16. MVP 版本设计

## 16.1 MVP 最小可用能力

MVP 不需要实现所有服务型 Agent，只需要一组通用核心 Agent：

```text
1. Input Analyzer
2. Meeting Type Recommender
3. Stage Planner
4. Context Builder
5. Speaking Scheduler
6. Quality Supervisor
7. State Manager
8. Output Synthesizer
9. Memory Committer
```

## 16.2 MVP 不做哪些高级能力

```text
1. 不做复杂动态 Stage 插入。
2. 不做多 Supervisor 并行仲裁。
3. 不做复杂权限沙箱。
4. 不做完整回放系统。
5. 不做跨会议复杂 Memory 推理。
6. 不做自动修复闭环，只标记 partial / degraded。
7. 不做复杂业务评估 Agent，只保留通用 Evaluator 接口。
8. 不做全量可视化调试，只记录调用摘要。
```

## 16.3 MVP 最少配置

```yaml
minimum_service_agent_config:
  enabled: true
  required_agents:
    - input_analyzer
    - meeting_type_recommender
    - stage_planner
    - context_builder
    - quality_supervisor
    - state_manager
    - output_synthesizer

  policies:
    state_write_policy: "state_manager_only"
    memory_write_policy: "meeting_end_only"
    failure_policy: "mark_partial_continue"
    visibility_policy: "final_summary_only"
```

## 16.4 MVP 最少数据结构

```text
ServiceAgentDefinition
ServiceAgentProfile
ServiceInvocationRequest
ServiceInvocationResult
SupervisorReport
StatePatchRequest
DegradedState
```

## 16.5 MVP 最少接入系统模块

| 系统模块                  |   是否必须 |
| --------------------- | -----: |
| Meeting Controller    |     必须 |
| Meeting Type Template |     必须 |
| Stage Runtime         |     必须 |
| Message System        |     必须 |
| State Manager         |     必须 |
| Memory System         |    可简化 |
| Event Queue           |    可简化 |
| Output Generator      |     必须 |
| Observability         | 简化日志即可 |

## 16.6 MVP 成功验证

MVP 成功标准：

```text
1. 同一套 Service Agent 框架能跑至少 3 种会议类型。
2. 每个 Stage 都能生成 Context Package、Service Result、Stage Output。
3. 服务型 Agent 输出不会直接污染 Participant Agent 立场。
4. 所有 State 修改都经过 State Manager。
5. 失败时能标记 partial / degraded。
6. 最终输出能说明结论、依据、风险和未完成项。
7. 调用链可以追踪到 Stage 和 Service Agent。
```

---

# 17. 完整版本设计

完整版本应支持：

## 17.1 高级配置

```text
1. 每个 Meeting Type 自定义 Service Agent Profile。
2. 每个 Stage 自定义必需 / 可选 Service Agent。
3. 每个 Service Agent 自定义 Skill Binding。
4. 每个 Agent 自定义输入输出 Schema。
5. 每个 Agent 自定义权限、可见性、降级策略。
```

## 17.2 多会议类型适配

```text
1. 通用 Service Agent + Domain Adapter。
2. 会议类型差异通过 Adapter Profile 实现。
3. 支持组合型会议，例如“创意推进 + 方案评审 + 决策会议”。
```

## 17.3 复杂策略

```text
1. 动态 Stage 插入。
2. 多 Supervisor 投票 / 保守仲裁。
3. 冲突分层处理。
4. 用户干预 Runtime Patch。
5. 必需输入不完整时的 partial 模式。
```

## 17.4 监督能力

```text
1. Anti-Derailment。
2. Evidence Check。
3. Cognitive Boundary Check。
4. Timeline Consistency Check。
5. Risk Coverage Check。
6. Score-Reason Consistency Check。
```

## 17.5 自动纠偏能力

```text
1. 发现跑题后生成 Repair Instruction。
2. 发现证据不足后触发 Evidence Supplement Stage。
3. 发现创意重复后触发 Supplementary Divergence Stage。
4. 发现认知越界后触发 Consistency Repair Agent。
```

## 17.6 可解释性

```text
1. 每个结论关联 Stage。
2. 每个 Stage Output 关联输入、Agent、证据、监督报告。
3. 每个 Final Output 保留风险、假设、分歧和 partial 信息。
```

## 17.7 可回放

```text
1. 记录 Service Invocation。
2. 记录 State Diff。
3. 记录 Event Trace。
4. 记录 Output Version。
```

## 17.8 可观测性

```text
1. Agent 成功率。
2. Stage 耗时。
3. partial 发生率。
4. Supervisor blocking 次数。
5. Token / Cost。
6. Memory 命中率。
```

## 17.9 可扩展性

```text
1. 新增 Service Agent Type。
2. 新增 Skill。
3. 新增 Meeting Type Adapter。
4. 新增 Supervisor Policy。
5. 新增 Output Schema。
```

---

# 18. 配置示例

下面示例体现：Meeting Type Template 如何引用服务型 Agent 模块。

```yaml
meeting_type_template:
  template_id: "template.brainstorm.v1"
  type: "brainstorm"
  display_name: "头脑风暴会议"

  modules:
    service_agent_module:
      enabled: true
      strategy: "stage_based_service_selection"

      policies:
        state_write_policy: "state_manager_only"
        memory_write_policy: "memory_committer_only"
        failure_policy: "mark_partial_continue"
        visibility_policy: "minimal_context"
        output_exposure_policy: "summary_and_final_only"
        degraded_disclosure_policy: "disclose_if_affects_final"

      default_service_agents:
        - agent_type: "input_analyzer"
          profile: "common.input_analyzer.v1"
          required: true

        - agent_type: "meeting_type_recommender"
          profile: "common.meeting_type_recommender.v1"
          required: true

        - agent_type: "stage_planner"
          profile: "brainstorm.stage_planner.v1"
          required: true

        - agent_type: "context_builder"
          profile: "common.context_builder.v1"
          required: true

        - agent_type: "speaking_scheduler"
          profile: "common.speaking_scheduler.v1"
          required: false

        - agent_type: "quality_supervisor"
          profile: "brainstorm.quality_supervisor.v1"
          required: true

        - agent_type: "state_manager"
          profile: "common.state_manager.v1"
          required: true

        - agent_type: "output_synthesizer"
          profile: "brainstorm.output_synthesizer.v1"
          required: true

      stage_bindings:
        - stage_id: "stage_01_intake"
          trigger: "stage_start"
          service_agents:
            - "input_analyzer"
            - "meeting_type_recommender"

        - stage_id: "stage_02_divergence"
          trigger: "stage_start"
          service_agents:
            - "context_builder"
            - "speaking_scheduler"

        - stage_id: "stage_02_divergence"
          trigger: "stage_end"
          service_agents:
            - "idea_structuring_agent"
            - "divergence_supervisor"
            - "anti_derailment_agent"

        - stage_id: "stage_03_convergence"
          trigger: "stage_start"
          service_agents:
            - "context_builder"
            - "convergence_supervisor"

        - stage_id: "stage_04_final_output"
          trigger: "stage_end"
          service_agents:
            - "output_synthesizer"
            - "memory_committer"

      service_agent_profiles:
        idea_structuring_agent:
          agent_type: "structuring"
          profile_id: "brainstorm.idea_structuring.v1"
          permissions:
            readable_state_slices:
              - "stage_state.raw_idea_pool"
              - "meeting_state.goal"
            can_emit_state_patch_request: true
            can_direct_write_state: false
            user_visible_output: "summary_only"
          skills:
            required:
              - "idea_deduplication"
              - "idea_clustering"
              - "idea_normalization"
          output_schema:
            structured_idea_pool:
              clusters: "array"
              duplicates_removed: "array"
              candidate_ideas: "array"

        divergence_supervisor:
          agent_type: "supervisor"
          profile_id: "brainstorm.divergence_supervisor.v1"
          permissions:
            readable_state_slices:
              - "stage_state.raw_idea_pool"
              - "stage_state.structured_idea_pool"
            can_emit_event_suggestion: true
          skills:
            required:
              - "divergence_quality_check"
              - "novelty_check"
              - "dimension_coverage"
          quality_gate:
            pass_threshold: 0.75
            partial_threshold: 0.5
            block_threshold: 0.25
          degraded_behavior:
            below_partial_threshold: "suggest_supplementary_divergence_stage"

      rules:
        - rule_id: "brainstorm_low_diversity_repair"
          rule_type: "quality_gate"
          condition:
            agent_type: "divergence_supervisor"
            metric: "diversity_score"
            operator: "<"
            value: 0.5
          action:
            controller_directive: "insert_stage"
            stage_type: "supplementary_divergence"
            mark_partial: true

        - rule_id: "state_write_guard"
          rule_type: "permission"
          condition:
            source_agent_not: "state_manager"
            action_type: "direct_state_write"
          action:
            reject: true
            convert_to: "state_patch_request"

        - rule_id: "final_partial_disclosure"
          rule_type: "output"
          condition:
            meeting_state.has_partial: true
          action:
            final_output_must_include:
              - "partial_reason"
              - "affected_stage"
              - "confidence_impact"
```

---

# 19. 工程落地建议

## 19.1 应该设计成什么

建议设计成：

```text
Runtime Component + Service Registry + Agent Invocation Layer + Policy Engine
```

不是简单 class，也不是单个 Agent。

推荐工程结构：

```text
service_agent_module/
  registry/
    service_agent_registry.py
    skill_registry.py
  runtime/
    service_agent_runtime.py
    invocation_manager.py
    context_builder.py
  schemas/
    service_agent_definition.schema.json
    invocation_request.schema.json
    invocation_result.schema.json
  policies/
    permission_policy.py
    visibility_policy.py
    failure_policy.py
    memory_policy.py
  adapters/
    brainstorm_adapter.yaml
    decision_adapter.yaml
    redteam_adapter.yaml
    sandbox_adapter.yaml
  agents/
    input_analyzer_agent.py
    quality_supervisor_agent.py
    output_synthesizer_agent.py
  logs/
    invocation_trace_store.py
```

## 19.2 是否需要独立 API

建议需要内部 API：

```text
select_service_agents()
build_service_context()
invoke_service_agent()
validate_service_output()
generate_state_patch_request()
generate_event_suggestion()
```

示例：

```python
class ServiceAgentRuntime:
    def select_agents(self, meeting_type, stage_type, trigger_type, state):
        ...

    def invoke(self, invocation_request):
        ...

    def validate_result(self, service_result):
        ...

    def to_state_patch_request(self, service_result):
        ...
```

## 19.3 是否需要异步执行

需要，但分层实现：

| 调用类型               | 执行方式                   |
| ------------------ | ---------------------- |
| Context Builder    | 同步优先                   |
| State Manager      | 同步强一致                  |
| Quality Supervisor | 可异步，但 Stage Gate 前必须完成 |
| 多维 Evaluator       | 可并行                    |
| Memory Committer   | Meeting 结束后异步可接受       |
| Output Synthesizer | 同步或准同步                 |

## 19.4 是否需要事件驱动

需要。

推荐模式：

```text
Controller 主循环 + Event Queue 触发 + Service Agent Module 响应
```

事件驱动适合：

```text
Stage Started
Agent Message Received
Quality Low
User Intervention
Stage Completed
Meeting Completed
```

## 19.5 是否需要持久化

需要，但不是全部持久化。

| 内容                       |     持久化 |
| ------------------------ | ------: |
| Service Agent Definition |       是 |
| Service Agent Profile    |       是 |
| Invocation Summary       |       是 |
| Raw Prompt / Raw Trace   | 可选，调试环境 |
| State Patch Request      |       是 |
| Supervisor Report        |    是，摘要 |
| Context Package          |      可选 |
| Memory Commit Record     |       是 |
| Error / Degraded Record  |       是 |

## 19.6 是否需要日志

必须需要。

最少记录：

```text
1. 谁调用了哪个 Service Agent
2. 输入引用是什么
3. 输出引用是什么
4. 是否成功
5. 是否 partial / degraded
6. 是否产生 State Patch
7. 是否产生 Event Suggestion
8. 是否影响 Stage Transition
```

## 19.7 是否需要可视化调试

完整版本需要。

可视化内容：

```text
Meeting Timeline
Stage DAG
Service Agent Invocation Graph
State Diff Timeline
Quality Gate Result
Partial / Degraded Reason
Memory Commit Trace
```

## 19.8 是否适合配置化

非常适合配置化。

配置化对象：

```text
1. Agent Profile
2. Skill Binding
3. Stage Binding
4. Trigger Rule
5. Visibility Rule
6. Permission Rule
7. Failure Rule
8. Output Rule
9. Memory Rule
```

## 19.9 和其他模块依赖关系

```text
Service Agent Module
  depends_on:
    - Meeting Type Template
    - Meeting Controller
    - Stage Runtime
    - Message System
    - Event Queue
    - State Manager
    - Memory System
    - Skill Registry
    - Output Generator
```

---

# 20. 最终总结

```text
服务型Agent设计 模块的本质是：一套用于定义、选择、调用和治理非参会型 Agent 的运行时服务层规范。

它解决的核心问题是：让 Multi-Agent Meeting 不再只是多个 Agent 自由聊天，而是变成可调度、可监督、可追踪、可降级、可复用、可输出的结构化会议系统。

它最重要的输入是：Meeting Type Template、Meeting Instance、Stage Config、当前 State、Agent Message、Event、Memory 引用和用户目标。

它最重要的输出是：Service Agent Invocation Result、Context Package、Supervisor Report、Evaluation Report、State Patch Request、Event Suggestion、Stage Output Draft 和 Final Output Draft。

它和 Controller 的关系是：Controller 是主控与决策者，服务型Agent设计模块是 Controller 可调用的服务能力层；它可以建议推进、返工、降级、暂停或终止，但最终由 Controller 执行。

它和 Memory / State 的关系是：普通 Service Agent 只能读受限 State / Memory 并提交 Patch Request；State Manager 是唯一可信 State 写入口，Memory Committer 是长期 Memory 写入入口。

MVP 应该先实现：Input Analyzer、Meeting Type Recommender、Stage Planner、Context Builder、Quality Supervisor、State Manager、Output Synthesizer 和 Memory Committer。

后续可以扩展：多会议类型 Adapter、动态 Stage 插入、多 Supervisor 仲裁、自动纠偏、复杂权限、回放系统、可视化调试、并行评估和完整可观测性。
```
