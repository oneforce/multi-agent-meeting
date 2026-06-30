下面是一版聚合后的 **MeetingType设计 模块**通用设计文档。我先统一概念，再给出可工程落地的数据结构、规则、流程和配置示例。

# Multi-Agent Meeting System：MeetingType设计 模块设计文档

## 0. 先指出现有资料中的重复、冲突与统一方案

你提供的资料已经覆盖了大量会议类型，但当前存在几个需要先统一的问题：

| 问题                             | 表现                                                           | 统一方案                                                                           |          |        |
| ------------------------------ | ------------------------------------------------------------ | ------------------------------------------------------------------------------ | -------- | ------ |
| Meeting Type 粒度不一致             | 有的是大类，如“决策会议”；有的是子类型，如“Go/No-Go 决策会议”；有的是方法型，如“SCAMPER 头脑风暴” | 统一为三级：`meeting_category`、`meeting_type`、`meeting_variant`                      |          |        |
| Template 与 Recommendation 混在一起 | 有些资料是会议模板，有些是推荐规则，有些是运行阶段                                    | 拆成：Type Registry、Type Recommender、Type Resolver、Template Instantiator          |          |        |
| Stage schema 不一致               | `completion_criteria` 有字符串、列表、对象多种形式                         | 统一为结构化对象：`required_artifacts`、`quality_checks`、`stop_conditions`               |          |        |
| Agent 命名不统一                    | Judge、Supervisor、Manager、Agent 混用                            | 统一为 Service Agent 类型：Analyzer、Builder、Supervisor、Evaluator、Synthesizer、Manager |          |        |
| 会议类型之间重叠                       | 创意收敛、决策会议、评审会议、最终收敛会议有交叉                                     | 引入 Hybrid Resolution：主会议类型 + 辅助会议能力注入                                          |          |        |
| 用户可见和系统内部未区分                   | 推荐理由、阶段计划、风险标签、内部置信度混在一起                                     | 每个输出字段标记 `visibility: user                                                     | internal | debug` |
| 模块边界不清                         | MeetingType 既像配置，又像推荐器，又像流程生成器                               | 统一为“会议类型配置与解析模块”，不直接执行会议，只产出可执行会议蓝图                                            |          |        |

统一后的核心结论：

```text
MeetingType设计 模块 = Meeting Type Registry + Meeting Type Recommendation + Template Resolution + Runtime Blueprint Generation
```

它不是一个普通 Agent，而是一个配置驱动的 Runtime Service Component。

---

## 1. 模块一句话定义

```text
MeetingType设计 模块是一个用于定义、推荐、解析和实例化会议类型的通用服务模块，它负责把用户意图、会议目标、输入材料和系统配置转化为可执行的 Meeting Type Template、Stage Blueprint、Agent Requirement、Skill Requirement 和 Output Contract。
```

它的本质不是“列出会议类型”，而是把不同会议场景抽象成一套可复用、可组合、可追踪、可配置的会议运行蓝图。

---

## 2. 模块在系统中的位置

MeetingType设计 模块属于：

| 系统层级               | 是否属于 | 说明                                                       |
| ------------------ | ---: | -------------------------------------------------------- |
| Meeting 管理层        |    是 | 负责会议类型识别、会议模板选择、会议蓝图生成                                   |
| Runtime 控制层        | 部分属于 | 不直接执行 Stage，但会影响 Stage 顺序、模式、完成条件                        |
| Agent 服务层          | 部分属于 | 不创建具体 Agent，但定义需要哪些 Service Agent / Participant Agent 标签 |
| 监督 / 评估层           | 部分属于 | 定义哪些监督器、评估器、风险检查器需要被挂载                                   |
| Memory / Context 层 | 部分属于 | 定义不同会议类型需要读取哪些 Memory / Context                          |
| Output / Report 层  | 部分属于 | 定义最终输出格式、报告结构、可见性                                        |
| 配置 / 策略层           |    是 | 会议类型、推荐规则、降级规则、冲突规则都配置化                                  |

### 和核心对象的关系

| 对象                     | 关系                                                                      |
| ---------------------- | ----------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用本模块获取会议类型推荐、模板解析结果和可执行 Stage Blueprint                     |
| Meeting Type Template  | 本模块管理、校验、版本化和实例化 Template                                               |
| Meeting Instance       | 本模块根据 Template + 用户输入生成 Meeting Instance 的类型字段、阶段计划和执行约束                |
| Stage                  | 本模块定义 Stage 列表、Stage Mode、输入规则、输出规则、完成规则                                |
| Turn                   | 本模块定义哪些 Stage 需要 Turn Mode，以及轮次、停止条件、收敛策略                               |
| Participant Agent      | 本模块只定义需要的参与者标签、角色类型、能力要求，不设计具体参与者                                       |
| Service Agent          | 本模块定义需要哪些服务型 Agent，例如 Input Analyzer、Risk Supervisor、Output Synthesizer |
| Message System         | 本模块定义默认消息类型、路由规则、可见性规则，但不处理消息内容                                         |
| Event Queue            | 本模块发布类型推荐完成、模板解析完成、类型冲突、降级等事件                                           |
| Memory System          | 本模块声明需要读取哪些记忆，写入哪些模板使用记录和推荐依据                                           |
| State Management Agent | 本模块不直接改业务状态，只提交 State Patch，由 State Management Agent 应用                 |
| Output Generator       | 本模块提供 output contract，Output Generator 按此生成最终结果                         |

---

## 3. 为什么需要这个模块

### 3.1 产品角度

没有 MeetingType设计 模块，会出现以下问题：

| 问题         | 具体影响                                |
| ---------- | ----------------------------------- |
| 会议流程不可控    | 用户说“帮我评审方案”，系统不知道该走头脑风暴、评审、红队还是决策流程 |
| Agent 输出发散 | 不同 Agent 没有统一阶段目标，容易各说各话            |
| 不同会议类型难以复用 | 决策、评审、红队、剧情推演都重复定义输入、阶段、输出          |
| 推荐不可解释     | 系统无法说明为什么推荐“风险敏感型决策会议”而不是“普通决策会议”   |
| 结果不可追踪     | 最终结论无法反查是哪个会议类型、哪个模板、哪个规则导致的        |
| 上下文污染      | 历史人物、小说人物、沙盒推演、宣发评价需要完全不同的上下文边界     |
| 输出格式不稳定    | 同样是“评价”，可能输出散文、表格、建议清单，难以产品化        |
| 用户体验不稳定    | 用户每次输入相似任务，系统可能走不同流程                |

### 3.2 工程角度

它必须模块化，因为：

| 工程原因              | 说明                                                          |
| ----------------- | ----------------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 只负责执行，不负责理解所有会议类型                                |
| 避免逻辑散落            | 类型推荐、模板选择、Stage 规划不能散落在多个 Agent Prompt 中                    |
| 支持配置化             | 新增会议类型应主要改 YAML / JSON，而不是改核心代码                             |
| 支持多会议复用           | 头脑风暴、创意推进、宣发评价都能复用 divergence / evaluation / convergence 阶段 |
| 支持状态隔离            | 不同会议类型的 Context、Memory、Agent Visibility 不同                  |
| 支持调试和回放           | 可以记录推荐原因、模板版本、规则命中情况                                        |
| 支持灰度扩展            | 新会议类型可以先作为 variant 挂载，而不是直接修改主流程                            |
| 支持混合会议            | 复杂场景可主类型 + 辅助类型注入，而不是硬编码                                    |

---

## 4. 模块核心职责

| 职责                   | 说明                                                        | 输入                                    | 输出                   | 触发时机                 |
| -------------------- | --------------------------------------------------------- | ------------------------------------- | -------------------- | -------------------- |
| 会议类型注册               | 管理所有 Meeting Category / Type / Variant 的配置、版本、适用条件        | Template Config                       | Type Registry        | 系统启动、配置更新            |
| 输入意图解析               | 从用户输入中识别任务目标、对象类型、风险、领域、输出需求                              | 用户输入、附件摘要、上下文                         | Intent Profile       | Meeting 创建前          |
| 类型推荐                 | 推荐 primary meeting type、alternative types、auxiliary types | Intent Profile、Registry、历史偏好          | Type Recommendation  | Meeting 创建前          |
| 类型冲突解析               | 当多个类型都适用时，确定主类型和能力注入方式                                    | 多个候选类型、置信度、约束                         | Hybrid Resolution    | 推荐阶段后                |
| 模板解析                 | 将 Meeting Type Template 解析成可执行蓝图                          | Template、Module Config、Instance Input | Resolved Template    | Meeting Instance 初始化 |
| Stage Blueprint 生成   | 生成 Stage 列表、Stage Mode、输入输出规则、完成条件                        | Resolved Template                     | Stage Blueprint List | Meeting 创建时          |
| Agent Requirement 生成 | 生成所需 Service Agent 和 Participant Agent 标签要求               | Template Stage Config                 | Agent Requirements   | Stage 初始化前           |
| Skill Requirement 生成 | 生成每个 Stage 需要的 Skill 列表                                   | Stage Config                          | Skill Requirements   | Stage 初始化前           |
| Output Contract 生成   | 定义最终输出结构、字段、可见性、质量标准                                      | Template、用户目标                         | Output Contract      | Meeting 创建时          |
| 降级策略判断               | 输入不足、模板不完整、规则冲突时生成 partial / degraded 策略                  | State、Input Completeness、Rule Result  | Degraded Plan        | 推荐、执行前、Stage 切换时     |
| 类型变更控制               | 判断用户是否可以切换会议类型、是否需要重建实例                                   | 用户干预、当前状态                             | Type Change Decision | 用户干预时                |
| 运行时类型校验              | 检查当前 Stage 是否仍符合会议类型目标                                    | Stage State、Output、Event              | Type Alignment Check | Stage 完成后            |

---

## 5. 模块不负责什么

该模块不负责：

1. 不负责执行会议流程。执行由 Meeting Controller 完成。
2. 不负责设计具体与会人员 Agent，例如 CEO、产品经理、历史人物、小说人物。
3. 不负责生成具体 Agent 发言。发言由 Participant Agent 或对应 Service Agent 完成。
4. 不负责直接修改业务 State。它只生成 State Patch Proposal，由 State Management Agent 应用。
5. 不负责 Memory 检索本身。它只声明需要哪些 Memory Input。
6. 不负责最终报告撰写。它只提供 Output Contract，具体生成由 Output Generator 完成。
7. 不负责监督判断的具体内容。它只声明需要哪些 Judge / Supervisor。
8. 不负责工具调用。它只声明 Tool Requirement。
9. 不负责消息路由执行。它只定义默认 Message / Event 规则。
10. 不负责决定每轮谁发言。它可提供 Speaking Strategy 默认值，具体调度由 Controller / Scheduler 执行。

### 和其他模块边界

| 模块                     | MeetingType设计 模块负责      | 对方模块负责             |
| ---------------------- | ----------------------- | ------------------ |
| Meeting Controller     | 提供可执行蓝图                 | 执行蓝图、调度 Stage、处理事件 |
| Participant Agent      | 定义需要哪些标签/角色能力           | 具体发言、推理、行动         |
| Service Agent          | 定义需要哪些服务能力              | 执行分析、监督、评分、总结      |
| Memory System          | 声明 Memory 需求和写入策略       | 具体检索、压缩、写入         |
| State Management Agent | 生成 State Patch Proposal | 校验并应用 State Patch  |
| Output Generator       | 定义输出合同                  | 生成最终用户可见内容         |
| Judge / Supervisor     | 定义需要检查什么                | 执行检查、给出问题和评分       |

---

## 6. 核心概念抽象

| 概念                    | 定义                                   | 作用                    | 是否入 State | 是否入 Memory | 是否用户可见 |
| --------------------- | ------------------------------------ | --------------------- | --------: | ---------: | -----: |
| Meeting Category      | 顶层会议大类，如决策、头脑风暴、剧情推演                 | 类型归类、导航、推荐            |         是 |          是 |      是 |
| Meeting Type          | 可运行的具体会议类型，如风险敏感型决策会议                | 决定主流程模板               |         是 |          是 |      是 |
| Meeting Variant       | 某个类型下的方法变体，如 SCAMPER、六顶帽             | 决定局部 Stage / Skill    |         是 |         可选 |     可选 |
| Meeting Type Template | 会议类型配置模板                             | 提供阶段、Agent、Skill、输出格式 |    是，引用版本 |          是 |   部分可见 |
| Type Recommendation   | 类型推荐结果                               | 解释为什么选择某类型            |         是 |          是 |      是 |
| Alternative Type      | 备选会议类型                               | 支持用户切换或系统降级           |         是 |         可选 |      是 |
| Auxiliary Type        | 辅助注入类型                               | 混合会议能力扩展              |         是 |         可选 |   内部为主 |
| Hybrid Resolution     | 主类型 + 辅助类型的融合方案                      | 解决类型冲突和复合任务           |         是 |          是 |   部分可见 |
| Stage Blueprint       | 由模板生成的可执行阶段定义                        | Controller 执行依据       |         是 |          是 |   部分可见 |
| Stage Mode            | 阶段模式，如 framing、divergence、evaluation | 决定执行策略和 Agent 调用      |         是 |         可选 |  一般不可见 |
| Agent Requirement     | 每阶段所需 Agent 能力要求                     | Agent 选择和加载           |         是 |          否 |      否 |
| Skill Requirement     | 每阶段所需 Skill                          | Skill Selector 使用     |         是 |          否 |      否 |
| Output Contract       | 最终输出结构和质量要求                          | 约束 Output Generator   |         是 |          是 |   部分可见 |
| Quality Criteria      | 质量标准                                 | 判断输出是否达标              |         是 |          是 |     可见 |
| Completion Criteria   | 阶段完成条件                               | 控制 Stage 结束           |         是 |          否 |     内部 |
| Type Confidence       | 类型推荐置信度                              | 决定直接采用/辅助/降级          |         是 |          是 |     可见 |
| Degraded Plan         | 降级运行方案                               | 输入不足或冲突时继续执行          |         是 |          是 |   部分可见 |
| Type Alignment Check  | 运行时类型对齐检查                            | 防止流程偏离会议目标            |         是 |         可选 |      否 |

---

## 7. 数据结构设计

### 7.1 Module Config

```yaml
meeting_type_module_config:
  module_name: "meeting_type_design"
  version: "1.0.0"
  enabled: true

  registry:
    template_source: "config/meeting_types"
    allow_dynamic_template_loading: true
    require_template_version: true
    default_language: "zh-CN"

  recommendation_policy:
    default_strategy: "rule_plus_semantic_scoring"
    confidence_thresholds:
      high: 0.85
      medium: 0.65
      low: 0.45
    allow_hybrid_type: true
    max_alternative_types: 3
    max_auxiliary_types: 4

  resolution_policy:
    conflict_resolution_mode: "primary_plus_auxiliary_injection"
    primary_selection_priority:
      - user_explicit_type
      - object_type_match
      - goal_match
      - risk_match
      - input_completeness
      - historical_template_match
    fallback_type: "general_roundtable_discussion"

  template_validation_policy:
    require_required_inputs: true
    require_stage_output_rule: true
    require_completion_criteria: true
    allow_partial_template: false

  visibility_policy:
    expose_recommendation_reason_to_user: true
    expose_stage_plan_to_user: "summary_only"
    expose_internal_confidence: false
    expose_debug_trace: false

  state_policy:
    write_recommendation_to_meeting_state: true
    write_resolved_template_to_meeting_state: true
    write_stage_blueprint_to_stage_state: true
    write_debug_trace: true

  memory_policy:
    read_user_preference: true
    read_historical_template_success: true
    write_type_usage_record: true
    write_template_feedback: true

  degraded_policy:
    on_missing_required_input: "partial_recommendation"
    on_no_template_match: "fallback_to_general_meeting"
    on_rule_conflict: "hybrid_resolution"
    on_template_invalid: "block_meeting_creation"
```

字段来源：

| 字段                      | 来源   |
| ----------------------- | ---- |
| `enabled`、`policies`    | 系统配置 |
| `confidence_thresholds` | 系统配置 |
| `fallback_type`         | 系统配置 |
| `template_source`       | 工程配置 |
| `visibility_policy`     | 产品配置 |
| `memory_policy`         | 系统配置 |

---

### 7.2 Module State

```yaml
meeting_type_module_state:
  meeting_id: "mtg_123"
  module_status: "idle | recommending | resolved | degraded | failed"

  input_snapshot:
    user_goal: string
    raw_user_input_ref: string
    detected_object_type: string
    detected_domain_tags: [string]
    detected_constraints: [string]
    detected_output_need: string

  recommendation_state:
    primary_type: string
    alternative_types:
      - type: string
        confidence: number
        reason: [string]
    auxiliary_types:
      - type: string
        injection_points: [string]
    confidence: number
    recommendation_reason: [string]
    recommendation_method: string

  resolved_template_state:
    template_id: string
    template_version: string
    meeting_category: string
    meeting_type: string
    meeting_variant: string
    stage_blueprint_refs: [string]
    output_contract_ref: string

  degraded_state:
    is_degraded: boolean
    degraded_level: "none | partial | degraded | fallback"
    reasons: [string]
    missing_inputs: [string]
    fallback_type: string

  trace:
    matched_rules: [string]
    rejected_types:
      - type: string
        reason: string
    created_at: datetime
    updated_at: datetime
```

---

### 7.3 Module Input

```yaml
meeting_type_module_input:
  request_id: string
  meeting_id: string | null

  user_input:
    user_goal: string
    raw_text: string
    explicit_meeting_type: string | null
    expected_output: string | null
    constraints: [string]
    provided_material_refs: [string]

  context_input:
    current_meeting_state_ref: string | null
    current_stage_state_ref: string | null
    memory_refs: [string]
    previous_recommendation_ref: string | null

  system_input:
    available_templates: [string]
    available_service_agents: [string]
    available_skills: [string]
    runtime_capabilities:
      supports_turn_mode: boolean
      supports_hybrid_meeting: boolean
      supports_dynamic_participant: boolean

  trigger:
    trigger_type: "meeting_create | user_change_type | stage_transition | degraded_recovery | template_reload"
    source_event_id: string | null
```

---

### 7.4 Module Output

```yaml
meeting_type_module_output:
  request_id: string
  meeting_id: string | null
  status: "success | partial | degraded | failed"

  recommendation:
    primary_meeting_type: string
    meeting_category: string
    meeting_variant: string | null
    alternative_meeting_types:
      - type: string
        confidence: number
        reason: [string]
    auxiliary_meeting_types:
      - type: string
        role: "risk_injection | evaluation_injection | context_injection | output_injection"
        injection_points: [string]
    confidence: number
    user_visible_reason: [string]
    internal_reason: [string]

  resolved_template:
    template_id: string
    template_version: string
    stage_blueprints:
      - stage_id: string
        stage_name: string
        stage_mode: string
        required_inputs: [string]
        required_agents: [string]
        required_skills: [string]
        completion_criteria: object
    output_contract:
      final_output_format: object
      quality_criteria: [string]
      visibility: object

  controller_directives:
    create_meeting_instance: boolean
    use_template_id: string
    initialize_stages: boolean
    require_user_confirmation: boolean
    degraded_execution_allowed: boolean
    recommended_next_event: string | null

  state_patch_proposal:
    target_state: "meeting_state | stage_state | module_state"
    patch: object

  memory_write_proposal:
    records:
      - record_type: "type_recommendation | template_usage | user_preference | feedback"
        content: object
        visibility: "internal | user_visible"
```

---

### 7.5 Module Event

```yaml
meeting_type_event:
  event_id: string
  event_type:
    - "MEETING_TYPE_RECOMMENDATION_REQUESTED"
    - "MEETING_TYPE_RECOMMENDED"
    - "MEETING_TYPE_RESOLUTION_CONFLICT"
    - "MEETING_TYPE_RESOLVED"
    - "MEETING_TYPE_DEGRADED"
    - "MEETING_TYPE_CHANGED"
    - "MEETING_TEMPLATE_INVALID"
    - "MEETING_TYPE_ALIGNMENT_FAILED"

  meeting_id: string | null
  stage_id: string | null
  payload:
    primary_type: string | null
    confidence: number | null
    reasons: [string]
    degraded_level: string | null
    affected_stages: [string]
  visibility: "internal | user_visible | debug"
  created_at: datetime
```

---

### 7.6 Module Message

```yaml
meeting_type_message:
  message_id: string
  message_type:
    - "type_recommendation_summary"
    - "type_resolution_notice"
    - "missing_input_notice"
    - "template_validation_issue"
    - "stage_plan_summary"
    - "type_change_request"
  sender: "meeting_type_module"
  receiver:
    - "meeting_controller"
    - "output_generator"
    - "state_management_agent"
    - "user"
  content:
    summary: string
    details: object
  visibility: "user | internal | debug"
```

---

### 7.7 Module Result

```yaml
meeting_type_result:
  result_id: string
  status: "success | partial | degraded | failed"
  primary_type: string
  resolved_template_id: string | null
  stage_blueprint_count: integer
  confidence: number
  is_hybrid: boolean
  degraded_reasons: [string]
  next_action:
    action_type:
      - "create_meeting"
      - "ask_for_missing_input"
      - "run_degraded"
      - "fallback_to_general"
      - "block_creation"
    payload: object
```

---

### 7.8 Module Error / Degraded State

```yaml
meeting_type_error:
  error_code:
    - "MISSING_REQUIRED_INPUT"
    - "NO_TEMPLATE_MATCH"
    - "LOW_CONFIDENCE"
    - "TEMPLATE_SCHEMA_INVALID"
    - "RULE_CONFLICT"
    - "UNAVAILABLE_AGENT_REQUIREMENT"
    - "UNAVAILABLE_SKILL_REQUIREMENT"
    - "MEMORY_READ_FAILED"
    - "STATE_CONFLICT"
    - "TIMEOUT"

  severity: "warning | recoverable | blocking"
  user_visible_message: string
  internal_message: string
  suggested_recovery:
    - "request_input"
    - "fallback_template"
    - "remove_auxiliary_type"
    - "degrade_stage"
    - "block_meeting"
  write_to_log: true
```

---

## 8. 输入与输出设计

### 8.1 输入

| 输入来源                | 输入内容                                   | 用途             |
| ------------------- | -------------------------------------- | -------------- |
| 用户输入                | 目标、问题、材料、约束、期望输出、明确会议类型                | 意图解析和类型推荐      |
| Meeting Template 输入 | 可用模板、适用场景、不适用场景、阶段、Agent、Skill         | 模板匹配和解析        |
| Meeting Instance 输入 | 当前会议 ID、已选类型、当前状态、用户修改                 | 类型变更和运行时校验     |
| Stage 输入            | 当前 Stage、Stage Output、Stage 状态         | 判断是否需要切换、注入或降级 |
| Agent Message 输入    | Service Agent 的分析结果、Supervisor 的风险提示   | 类型对齐检查、辅助类型注入  |
| Memory 输入           | 用户偏好、历史类型选择、模板效果、领域上下文                 | 个性化推荐和模板选择     |
| State 输入            | Meeting State、Stage State、Module State | 避免重复推荐、保持状态一致  |
| Event 输入            | 创建会议、用户改类型、Stage 完成、模板失败               | 触发模块运行         |

### 8.2 输出

| 输出对象               | 输出内容                                                                           |
| ------------------ | ------------------------------------------------------------------------------ |
| 给 Controller       | primary type、resolved template、stage blueprint、controller directives           |
| 给 Stage            | stage mode、required inputs、required agents、required skills、completion criteria |
| 给 Agent            | agent requirement、context requirement、skill requirement，不给具体业务结论               |
| 给 Memory           | 推荐记录、模板使用记录、用户偏好、反馈记录                                                          |
| 给 Output Generator | output contract、用户可见推荐理由、输出格式要求                                                |
| 给用户可见              | 推荐的会议类型、简要理由、可能的备选类型、缺失信息提示                                                    |
| 仅系统内部              | rule trace、confidence breakdown、stage injection plan、debug trace               |

---

## 9. 运行流程设计

### Step 1：接收输入

触发条件：

```text
用户创建 Meeting / 用户修改会议类型 / Stage 结束后需要校验 / 模板热更新 / Controller 请求重新解析
```

处理逻辑：

1. 收集用户输入、系统配置、可用模板、当前状态。
2. 生成 `input_snapshot`。
3. 判断是否有显式 meeting type。

产物：

```yaml
input_snapshot:
  user_goal: string
  object_type: string
  domain_tags: [string]
  constraints: [string]
```

失败 / partial：

| 情况      | 处理                               |
| ------- | -------------------------------- |
| 用户目标缺失  | 生成 partial recommendation        |
| 没有材料    | 仍可推荐，但标记 input_completeness 低    |
| 显式类型不存在 | 返回 template not found，可 fallback |

---

### Step 2：意图与对象解析

处理逻辑：

1. 识别任务对象：方案、创意、角色、剧情、历史人物、沙盘局势、宣传方案等。
2. 识别任务动作：生成、评审、挑战、推演、决策、复盘、问答、优化。
3. 识别风险信号：高风险、不可逆、舆情、合规、认知边界、时间压力。
4. 识别输出意图：报告、对话、决策、评分矩阵、分支树、行动计划。

产物：

```yaml
intent_profile:
  object_type: "campaign | decision_problem | plot_state | historical_figure | idea | sandbox_scenario"
  action_type: "generate | evaluate | decide | simulate | audit | optimize"
  risk_level: "low | medium | high"
  urgency: "low | medium | high"
  output_need: "report | transcript | matrix | decision | action_plan"
```

降级：

| 情况              | 处理                           |
| --------------- | ---------------------------- |
| object_type 模糊  | 同时保留多个 candidate object type |
| action_type 冲突  | 进入 hybrid resolution         |
| output_need 未指定 | 使用模板默认 output contract       |

---

### Step 3：会议类型推荐

处理逻辑：

1. 从 Registry 中筛选候选类型。
2. 对每个类型计算匹配分。
3. 排除不适用类型。
4. 生成 primary / alternative / auxiliary。

推荐评分示例：

```yaml
recommendation_score:
  object_type_match: 0.30
  action_type_match: 0.25
  required_input_match: 0.15
  risk_signal_match: 0.15
  output_need_match: 0.10
  user_preference_match: 0.05
```

产物：

```yaml
type_recommendation:
  primary_type: "综合宣传方案评价会议"
  alternatives: ["创意质量评价会议", "风险与合规审查会议"]
  auxiliary_types: ["PR 危机风险评价会议"]
  confidence: 0.88
```

降级：

| 置信度         | 处理                           |
| ----------- | ---------------------------- |
| >= 0.85     | 直接采用                         |
| 0.65 - 0.84 | 采用主类型 + 辅助类型                 |
| 0.45 - 0.64 | partial recommendation       |
| < 0.45      | fallback 到通用圆桌 / 通用评审 / 通用推演 |

---

### Step 4：类型冲突解析

处理逻辑：

1. 判断是否有多个类型高分。
2. 选择 primary type 负责主流程。
3. 将 auxiliary type 转化为 Stage Injection。
4. 解决输出格式冲突。

示例：

```yaml
hybrid_resolution:
  primary_type: "AI Agent 红队挑战会议"
  auxiliary_types:
    - "安全红队挑战会议"
    - "产品红队挑战会议"
    - "合规风险预审"
  stage_injection:
    - target_stage: "risk_modeling"
      inject_dimension: ["permission_boundary", "tool_abuse", "memory_pollution"]
    - target_stage: "final_report"
      inject_output_section: ["security_controls", "product_risks"]
```

失败 / partial：

| 情况                 | 处理               |
| ------------------ | ---------------- |
| 主类型无法确定            | 用用户目标优先          |
| 辅助类型过多             | 只保留 Top N 高风险维度  |
| Stage Injection 冲突 | 采用更高优先级类型的 Stage |

---

### Step 5：模板解析

处理逻辑：

1. 加载 primary template。
2. 应用 variant。
3. 应用 auxiliary injection。
4. 校验 required inputs、stages、agents、skills、output contract。

产物：

```yaml
resolved_template:
  template_id: "campaign_comprehensive_evaluation_v1"
  stages:
    - "方案理解"
    - "评价标准生成"
    - "多维度评价"
    - "风险审查"
    - "收敛与输出"
```

失败处理：

| 情况                         | 处理                     |
| -------------------------- | ---------------------- |
| Template schema invalid    | 阻止 Meeting 创建          |
| required skill 不可用         | 标记 degraded 或 fallback |
| required service agent 不可用 | 替换为兼容 Agent 或降级        |

---

### Step 6：生成 Stage Blueprint

处理逻辑：

1. 为每个 Stage 生成输入规则。
2. 生成 Agent Requirement。
3. 生成 Skill Requirement。
4. 生成 completion criteria。
5. 生成 output artifact contract。

产物：

```yaml
stage_blueprint:
  stage_id: "stage_001"
  stage_name: "评价标准生成"
  mode: "evaluation"
  required_inputs: ["campaign_understanding"]
  required_agents: ["Evaluation Criteria Builder Agent"]
  required_skills: ["evaluation_criteria_building_skill"]
  completion_criteria:
    required_artifacts: ["criteria_matrix", "weights", "decision_rule"]
```

---

### Step 7：生成 Output Contract

处理逻辑：

1. 合并模板默认输出格式。
2. 根据用户期望调整输出。
3. 标记字段可见性。
4. 设置质量标准。

产物：

```yaml
output_contract:
  final_output_format:
    sections:
      - name: "综合评价报告"
        visibility: "user"
      - name: "评分矩阵"
        visibility: "user"
      - name: "规则命中 Trace"
        visibility: "debug"
  quality_criteria:
    - "覆盖全部核心维度"
    - "评分有依据"
    - "风险有等级"
```

---

### Step 8：写入 State / Memory

处理逻辑：

1. 写入 Meeting State：类型、模板引用、阶段蓝图引用。
2. 写入 Module State：推荐结果、降级状态。
3. 写入 Memory：模板使用记录、推荐理由、用户选择反馈。

注意：

本模块不直接改 State，只提交 `state_patch_proposal`。

---

### Step 9：向 Controller 返回结果

返回内容：

```yaml
controller_directives:
  create_meeting_instance: true
  initialize_stages: true
  run_mode: "normal"
  degraded_execution_allowed: false
  next_event: "MEETING_INSTANCE_INITIALIZE"
```

Controller 负责：

1. 创建 Meeting Instance。
2. 初始化 Stage。
3. 加载 Service Agent。
4. 进入执行流程。

---

### Step 10：运行时校验

触发条件：

```text
Stage 完成后 / 用户干预后 / Agent 输出偏离会议目标 / Supervisor 发现类型不匹配
```

处理逻辑：

1. 检查当前 Stage Output 是否符合 Meeting Type。
2. 判断是否需要注入辅助 Stage。
3. 判断是否需要降级、暂停或要求用户补充输入。

产物：

```yaml
type_alignment_check:
  aligned: true
  issue: null
  action: "continue"
```

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                           | 需要增强的能力               | 典型输入                                      | 典型输出                      |
| ------ | -------------------------------- | --------------------- | ----------------------------------------- | ------------------------- |
| 创意推进   | 推荐自由发散、玩法扩展、MVP、商业模式、Pitch 等类型   | 发散/收敛识别、创意成熟度判断       | raw_idea、target_users、constraints         | 创意池、Top 方向、MVP 路径         |
| 方案评审   | 推荐综合评审、技术评审、产品评审、风险评审            | 评价维度构建、证据要求、问题分级      | proposal、review_goal、criteria             | 评审报告、问题清单、修改建议            |
| 红队挑战会议 | 推荐安全、产品、商业、战略、舆情、AI Agent 红队     | 风险类型识别、攻击面分类、混合注入     | challenge_object、known_risks、safety_level | 风险矩阵、修复优先级、防御建议           |
| 剧情推演   | 推荐基础推演、多分支、角色行为、世界事件、冲突爆发、剧情修复   | 叙事目标识别、认知边界、时间线约束     | plot_state、characters、world_rules         | 剧情路线、分支、因果链               |
| 决策会议   | 推荐二选一、多方案、优先级、Go/No-Go、战略、紧急决策   | 决策性质识别、可逆性、风险、信息充分度   | decision_problem、options、criteria         | 决策建议、排序、风险说明              |
| 历史人物扮演 | 推荐单人物问答、多人物圆桌、辩论、历史决策、外交、架空历史    | 时代认知边界、史实一致性、语言风格     | target_figure、timeline_anchor、issue       | 人物回答、对话、复盘报告              |
| 沙盒推演   | 推荐战略、军事、商业、舆论、危机、政策、反事实沙盘        | 多主体状态、回合制、资源约束、后果评估   | scenario、actors、resources、rules           | 态势演化、风险路径、状态变化            |
| 头脑风暴   | 推荐自由发散、SCAMPER、六顶帽、反向头脑风暴、产品创新   | 方法型 variant 选择、发散质量控制 | topic、goal、constraints                    | 创意池、聚类、Top ideas          |
| 小说人物模拟 | 推荐行为预测、互动推演、对话生成、关系变化、原著校验       | 人物状态、认知边界、章节版本、关系隔离   | story_name、chapter、character_state        | 行为预测、对话、关系变化              |
| 宣发方案评价 | 推荐综合评价、品牌一致性、创意质量、传播效果、风险合规、最终决策 | 营销维度识别、品牌风险、渠道适配、转化漏斗 | campaign_text、brand、audience、channel      | 评分矩阵、风险清单、Go/Revise/No-Go |

---

## 11. 需要的 Skill 设计

| Skill                            | 作用                         | 输入                          | 输出                    | 适用场景     | 可复用性 |
| -------------------------------- | -------------------------- | --------------------------- | --------------------- | -------- | ---- |
| meeting_intent_parsing_skill     | 解析用户目标、对象、动作、约束            | raw_input                   | intent_profile        | 所有会议     | 高    |
| meeting_type_matching_skill      | 计算会议类型匹配度                  | intent_profile、registry     | scored_candidates     | 所有会议     | 高    |
| template_resolution_skill        | 解析并合并模板、variant、辅助类型       | template、rules              | resolved_template     | 所有会议     | 高    |
| required_input_analysis_skill    | 判断输入是否满足模板要求               | required_inputs、user_inputs | completeness_report   | 所有会议     | 高    |
| hybrid_type_resolution_skill     | 解决多类型冲突                    | candidate_types             | hybrid_resolution     | 复杂会议     | 高    |
| stage_blueprint_generation_skill | 生成可执行 Stage Blueprint      | resolved_template           | stage_blueprints      | 所有会议     | 高    |
| agent_requirement_mapping_skill  | 映射所需 Agent 能力              | stage_config                | agent_requirements    | 所有会议     | 高    |
| skill_requirement_mapping_skill  | 映射所需 Skill                 | stage_config                | skill_requirements    | 所有会议     | 高    |
| output_contract_generation_skill | 生成最终输出合同                   | template、user_need          | output_contract       | 所有会议     | 高    |
| confidence_scoring_skill         | 计算推荐置信度                    | match_features              | confidence            | 推荐阶段     | 高    |
| degraded_planning_skill          | 输入不足或配置缺失时生成降级方案           | error、state                 | degraded_plan         | 异常处理     | 高    |
| type_alignment_check_skill       | 检查执行是否偏离会议类型               | stage_output、type_goal      | alignment_report      | 运行时      | 中高   |
| template_schema_validation_skill | 校验模板结构                     | template                    | validation_report     | 配置加载     | 高    |
| recommendation_explanation_skill | 生成用户可理解推荐理由                | recommendation              | explanation           | 用户可见     | 中高   |
| domain_signal_extraction_skill   | 识别领域信号，如剧情、营销、历史、决策        | raw_input                   | domain_tags           | 推荐阶段     | 高    |
| risk_signal_extraction_skill     | 识别风险、合规、安全、不可逆信号           | raw_input                   | risk_profile          | 红队、决策、宣发 | 高    |
| method_variant_selection_skill   | 选择 SCAMPER、OODA、BDI、六顶帽等方法 | meeting_type、goal           | variant               | 方法型会议    | 中高   |
| memory_preference_reading_skill  | 读取用户历史偏好                   | memory                      | preference_profile    | 个性化      | 中    |
| template_feedback_learning_skill | 从使用记录更新模板评分                | usage_records               | template_score_update | 完整版      | 中    |

---

## 12. Policy / Rule 设计

### 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "on_meeting_create"
    when: "event.type == MEETING_CREATE_REQUESTED"
    action: "recommend_and_resolve_type"

  - rule_id: "on_user_type_change"
    when: "event.type == USER_REQUEST_CHANGE_MEETING_TYPE"
    action: "validate_type_change"

  - rule_id: "on_stage_completed"
    when: "event.type == STAGE_COMPLETED"
    action: "run_type_alignment_check"

  - rule_id: "on_template_reload"
    when: "event.type == TEMPLATE_REGISTRY_UPDATED"
    action: "validate_template_registry"
```

### 12.2 选择规则

```yaml
selection_rules:
  - priority: 1
    condition: "user_input.explicit_meeting_type != null"
    action: "prefer_explicit_type_if_valid"

  - priority: 2
    condition: "object_type strongly matches one category"
    action: "select_highest_object_match"

  - priority: 3
    condition: "risk_level == high"
    action: "prefer_risk_aware_or_redteam_type"

  - priority: 4
    condition: "output_need == decision"
    action: "prefer_decision_or_convergence_type"

  - priority: 5
    condition: "candidate_count > 1 and goal == choose"
    action: "prefer_multi_option_decision"
```

### 12.3 优先级规则

```yaml
priority_rules:
  primary_type_priority:
    - explicit_user_choice
    - object_type_match
    - action_type_match
    - risk_signal_match
    - input_completeness
    - output_need_match
    - historical_success
```

### 12.4 冲突处理规则

```yaml
conflict_resolution_rules:
  - conflict: "brainstorm_vs_decision"
    resolution: "if user needs generation first, choose brainstorm; if candidates exist, choose decision_convergence"

  - conflict: "evaluation_vs_redteam"
    resolution: "evaluation as primary, redteam risk dimensions injected"

  - conflict: "plot_simulation_vs_character_behavior"
    resolution: "if target character specified, character behavior primary; otherwise plot simulation primary"

  - conflict: "historical_roleplay_vs_historical_review"
    resolution: "if first-person answer requested, roleplay primary; if factual analysis requested, review primary"

  - conflict: "campaign_evaluation_vs_public_opinion_redteam"
    resolution: "campaign evaluation primary, public opinion redteam injected into risk stage"
```

### 12.5 降级规则

```yaml
degraded_rules:
  - case: "missing_required_inputs"
    action: "partial_recommendation"
    allow_meeting_creation: true
    mark_partial: true

  - case: "no_template_match"
    action: "fallback_to_general_roundtable"
    allow_meeting_creation: true
    mark_degraded: true

  - case: "missing_required_skill"
    action: "replace_with_general_reasoning_skill"
    allow_meeting_creation: true
    mark_degraded: true

  - case: "template_invalid"
    action: "block_meeting_creation"
    allow_meeting_creation: false
```

### 12.6 完成判断规则

```yaml
completion_rules:
  recommendation_complete:
    required:
      - primary_type
      - confidence
      - reason
      - resolved_template_id

  template_resolution_complete:
    required:
      - stage_blueprints
      - agent_requirements
      - skill_requirements
      - output_contract
```

### 12.7 可见性规则

```yaml
visibility_rules:
  user_visible:
    - primary_meeting_type
    - alternative_meeting_types
    - simple_reason
    - missing_required_inputs
    - final_stage_summary

  internal_only:
    - confidence_breakdown
    - matched_rules
    - rejected_templates
    - stage_injection_plan

  debug_only:
    - raw_scoring_features
    - rule_trace
    - schema_validation_detail
```

### 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  - record: "type_recommendation"
    when: "recommendation.status == success"
    visibility: "internal"

  - record: "user_type_preference"
    when: "user manually overrides recommended type"
    visibility: "internal"

  - record: "template_feedback"
    when: "meeting completed and output rated"
    visibility: "internal"
```

### 12.9 用户干预规则

```yaml
user_intervention_rules:
  - case: "before_meeting_start"
    allowed_actions:
      - change_meeting_type
      - change_goal
      - add_constraints
      - choose_alternative_type

  - case: "after_meeting_start"
    allowed_actions:
      - request_type_alignment_check
      - add_auxiliary_focus
      - change_output_format
    restricted_actions:
      - changing_primary_type_requires_rebuild
```

---

## 13. 和 Controller 的协作方式

### 13.1 Controller 什么时候调用它

Controller 在以下时机调用：

1. Meeting 创建前。
2. 用户输入发生重大变化时。
3. 用户显式要求切换会议类型时。
4. Stage Blueprint 初始化前。
5. Stage 完成后做类型对齐检查。
6. 运行中出现 degraded / partial 时。
7. 模板版本更新或重载时。

### 13.2 Controller 给它什么输入

```yaml
controller_to_meeting_type_module:
  meeting_id: string | null
  user_input: object
  current_meeting_state: object | null
  available_templates: [string]
  available_agents: [string]
  available_skills: [string]
  trigger_event: object
```

### 13.3 它返回什么结果

```yaml
meeting_type_module_to_controller:
  recommendation: object
  resolved_template: object
  stage_blueprints: [object]
  agent_requirements: [object]
  skill_requirements: [object]
  output_contract: object
  state_patch_proposal: object
  events_to_emit: [object]
```

### 13.4 Controller 如何解释它的结果

| 模块结果                    | Controller 动作                 |
| ----------------------- | ----------------------------- |
| `success`               | 创建 Meeting Instance，初始化 Stage |
| `partial`               | 创建会议，但标记 partial，并提示缺失输入      |
| `degraded`              | 使用 fallback 或简化模板             |
| `failed`                | 阻止创建会议，返回错误                   |
| `type_alignment_failed` | 暂停、注入 Stage、降级或请求用户确认         |

### 13.5 它是否能主动触发 Event

可以，但只发布事件，不直接执行动作。

示例：

```yaml
events_to_emit:
  - event_type: "MEETING_TYPE_RESOLVED"
  - event_type: "MEETING_TYPE_DEGRADED"
  - event_type: "MEETING_TYPE_ALIGNMENT_FAILED"
```

### 13.6 它是否能修改 State

不能直接修改 State。

它只能生成：

```yaml
state_patch_proposal:
  target: "meeting_state"
  patch:
    meeting_type: "decision_convergence_brainstorm"
```

最终由 State Management Agent 校验并写入。

### 13.7 它是否能影响 Stage 流程

可以。影响方式包括：

1. 决定 Stage 列表。
2. 决定 Stage Mode。
3. 决定是否加入辅助 Stage。
4. 决定 Stage Completion Criteria。
5. 决定是否需要 Turn Mode。
6. 决定输出格式和质量标准。

### 13.8 它是否能终止 / 暂停 / 降级会议

它不能直接终止，但可以建议 Controller：

```yaml
controller_directives:
  recommended_action: "pause | degrade | fallback | block | continue"
  reason: string
```

是否执行由 Controller 决定。

---

## 14. 和 Memory / State 的关系

### 14.1 需要读哪些 State

| State                   | 用途                      |
| ----------------------- | ----------------------- |
| Meeting State           | 当前会议类型、目标、状态、模板引用       |
| Stage State             | 当前阶段、阶段输出、完成情况          |
| Module State            | 上次推荐结果、降级状态、规则命中        |
| Runtime State           | 可用 Agent、Skill、工具、上下文预算 |
| User Intervention State | 用户是否手动修改过类型或目标          |

### 14.2 需要写哪些 State

| State         | 写入内容                                               |
| ------------- | -------------------------------------------------- |
| Meeting State | selected_meeting_type、template_id、template_version |
| Stage State   | stage_blueprint_ref、stage_mode、completion_criteria |
| Module State  | recommendation_state、degraded_state、trace          |
| Runtime State | agent_requirement、skill_requirement                |

### 14.3 需要读哪些 Memory

| Memory                 | 用途                 |
| ---------------------- | ------------------ |
| User Preference Memory | 用户偏好会议类型、输出格式、严格程度 |
| Template Usage Memory  | 某模板历史效果和失败记录       |
| Domain Context Memory  | 项目长期背景、历史设定、品牌信息   |
| Feedback Memory        | 用户对过去会议输出的评价       |

### 14.4 需要写哪些 Memory

| Memory                     | 内容               |
| -------------------------- | ---------------- |
| Type Recommendation Record | 推荐类型、理由、置信度      |
| Template Usage Record      | 本次使用哪个模板、版本、是否降级 |
| User Override Record       | 用户是否改选了类型        |
| Final Feedback Record      | 会议完成后的效果反馈       |

### 14.5 临时上下文

只在当前调用中使用：

1. candidate type scoring features。
2. raw rule trace。
3. temporary semantic match result。
4. template validation intermediate result。

### 14.6 长期保存

需要长期保存：

1. 用户偏好。
2. 模板使用记录。
3. 类型推荐结果。
4. 用户对类型选择的反馈。
5. 模板版本与 Meeting Instance 的绑定关系。

### 14.7 调试记录

只作为 debug：

1. 每条规则命中情况。
2. 每个候选类型得分。
3. rejected type reason。
4. schema validation log。
5. fallback reason。

### 14.8 用户可见内容

可以暴露：

1. 推荐会议类型。
2. 推荐理由。
3. 备选会议类型。
4. 缺失输入。
5. 是否降级。
6. 输出结构摘要。

不应暴露：

1. 内部权重。
2. 完整规则 trace。
3. 模板内部 ID。
4. Agent 调用计划细节。
5. debug scoring features。

---

## 15. 失败、异常和降级机制

| 异常情况                    | 处理方式                                                     |        是否中断会议 | 是否标记 partial | 是否写入日志 |
| ----------------------- | -------------------------------------------------------- | ------------: | -----------: | -----: |
| 输入缺失                    | 生成 partial recommendation，列出缺失字段，允许用默认模板继续               |             否 |            是 |      是 |
| 输出不合规                   | 要求重新生成 recommendation 或 fallback 到通用模板                   |             否 |            是 |      是 |
| 状态冲突                    | 生成 state conflict event，交由 Controller / State Manager 处理 |         视严重程度 |            是 |      是 |
| Agent 无响应               | 替换为通用 Service Agent 或标记 degraded                         |             否 |            是 |      是 |
| Memory 检索失败             | 忽略个性化偏好，使用默认配置                                           |             否 |            是 |      是 |
| 规则冲突                    | 使用优先级规则或 hybrid resolution                               |             否 |           可选 |      是 |
| 超时                      | 返回当前最高置信推荐，标记 degraded                                   |             否 |            是 |      是 |
| Template schema invalid | 阻止该模板使用，fallback 到相近模板                                   | 视是否有 fallback |            是 |      是 |
| Skill 不可用               | 替换为 general reasoning skill                              |             否 |            是 |      是 |
| 无匹配类型                   | fallback 到通用圆桌 / 通用评审 / 通用推演                             |             否 |            是 |      是 |
| 用户强制选择不适用类型             | 允许但标记 mismatch risk，必要时提示限制                              |             否 |            是 |      是 |
| 运行时偏离类型                 | 触发 type alignment event，建议注入纠偏 Stage                     |             否 |            是 |      是 |

---

## 16. MVP 版本设计

### 16.1 最小可用能力

MVP 只需要做到：

1. 注册 Meeting Type Template。
2. 根据用户输入推荐一个 primary meeting type。
3. 支持 alternative types。
4. 解析 Template 为 Stage Blueprint。
5. 输出 required agents、required skills、final output format。
6. 生成缺失输入提示。
7. 将推荐结果写入 Meeting State。
8. Controller 可以按 Stage Blueprint 执行。

### 16.2 MVP 不做的高级能力

MVP 暂不做：

1. 混合会议类型复杂注入。
2. 模板效果学习。
3. 多轮运行时类型纠偏。
4. 自动用户偏好学习。
5. 复杂 confidence breakdown。
6. 可视化调试。
7. 动态生成新模板。
8. 跨会议类型自动重构 Stage。

### 16.3 MVP 最少配置

```yaml
minimum_meeting_type_template:
  template_id: string
  meeting_category: string
  meeting_type: string
  description: string
  suitable_for: [string]
  not_suitable_for: [string]
  required_inputs: [string]
  optional_inputs: [string]
  stages:
    - stage_name: string
      mode: string
      required_agents: [string]
      required_skills: [string]
      completion_criteria:
        required_artifacts: [string]
  final_output_format: object
  quality_criteria: [string]
```

### 16.4 MVP 最少数据结构

1. `MeetingTypeTemplate`
2. `MeetingTypeRecommendation`
3. `ResolvedMeetingTemplate`
4. `StageBlueprint`
5. `OutputContract`
6. `DegradedState`

### 16.5 MVP 最少接入模块

| 模块                     | 是否必须 |
| ---------------------- | ---: |
| Meeting Controller     |   必须 |
| Template Registry      |   必须 |
| Stage System           |   必须 |
| State Management Agent |   必须 |
| Memory System          |   可选 |
| Event Queue            |   建议 |
| Output Generator       |   必须 |
| Agent Runtime          |   必须 |

### 16.6 MVP 成功验证标准

| 验证项            | 标准                                   |
| -------------- | ------------------------------------ |
| 类型推荐准确率        | 常见输入下 primary type 合理                |
| 模板解析成功率        | 合法模板 100% 解析为 Stage Blueprint        |
| 缺失输入识别         | required input 缺失能正确标记               |
| Controller 可执行 | Controller 能根据 Blueprint 创建并执行 Stage |
| 输出稳定性          | 同一类型输出结构一致                           |
| 降级可用           | 信息不足时仍能 fallback 到通用模板               |

---

## 17. 完整版本设计

完整版本能力包括：

### 17.1 高级配置

1. 多层级会议类型：Category / Type / Variant。
2. 模板版本化。
3. 模板继承。
4. Stage 复用库。
5. Skill 兼容映射。
6. Agent 能力标签映射。
7. 用户可见性控制。
8. 领域策略包。

### 17.2 多会议类型适配

支持：

1. 主类型 + 辅助类型。
2. 类型冲突解析。
3. Stage Injection。
4. Output Contract 合并。
5. 风险维度注入。
6. 方法变体切换。

### 17.3 复杂策略

1. 置信度多因子评分。
2. 用户偏好加权。
3. 历史模板效果加权。
4. 输入完整度加权。
5. 风险优先策略。
6. 紧急场景压缩策略。
7. Type 1 / Type 2 决策策略。
8. 严格 / 宽松模式切换。

### 17.4 监督能力

1. Template schema validation。
2. Type alignment check。
3. Stage output contract check。
4. Required skill availability check。
5. Agent capability compatibility check。
6. Degraded state propagation。
7. Mismatch warning。

### 17.5 自动纠偏能力

1. Stage 偏离目标时注入纠偏 Stage。
2. 输出格式不匹配时要求 Output Generator 重构。
3. 输入不足时降级为 partial。
4. 发现高风险时自动注入红队 / 风险审查。
5. 发现候选方案已存在时从 brainstorm 切换到 convergence。

### 17.6 可解释性

记录：

1. 为什么推荐该类型。
2. 为什么拒绝其他类型。
3. 哪些规则命中。
4. 置信度来源。
5. 是否因为风险或输入不足降级。
6. 哪些 Stage 来自主类型，哪些来自辅助类型。

### 17.7 可回放

回放时需要：

1. template_id。
2. template_version。
3. recommendation result。
4. resolved template。
5. stage blueprint snapshot。
6. user input snapshot。
7. matched rules。
8. degraded state。

### 17.8 可观测性

指标：

1. 推荐成功率。
2. 用户改选率。
3. 模板失败率。
4. Stage 偏离率。
5. 降级率。
6. 平均置信度。
7. 类型分布。
8. 输出满意度。

### 17.9 可扩展性

扩展方式：

1. 新增 Meeting Type Template。
2. 新增 Variant。
3. 新增匹配规则。
4. 新增 Stage Library。
5. 新增 Skill Mapping。
6. 新增 Domain Adapter。
7. 新增 Output Contract。

---

## 18. 配置示例

下面示例展示 Meeting Type Template 如何引用 MeetingType设计 模块。

```yaml
meeting_type_template:
  template_id: "brainstorm_free_divergence_v1"
  meeting_category: "brainstorm"
  meeting_type: "free_divergence_brainstorm"
  meeting_variant: "default"
  version: "1.0.0"

  modules:
    meeting_type_design:
      enabled: true

      recommendation:
        suitable_for:
          - "用户只想要大量点子"
          - "问题边界较宽"
          - "需要探索可能性"
        not_suitable_for:
          - "已经需要严格决策"
          - "需要深度可行性验证"
        match_signals:
          object_types:
            - "idea"
            - "topic"
            - "problem"
          action_types:
            - "generate"
            - "explore"
            - "diverge"
          output_needs:
            - "idea_pool"
            - "creative_options"
        confidence_weights:
          object_type_match: 0.30
          action_type_match: 0.25
          required_input_match: 0.20
          output_need_match: 0.15
          user_preference_match: 0.10

      required_inputs:
        - field: "topic"
          source: "user"
          required: true
          description: "头脑风暴主题"
        - field: "goal"
          source: "user"
          required: true
          description: "希望达成的创意目标"

      optional_inputs:
        - field: "constraints"
          source: "user"
          required: false
        - field: "target_user"
          source: "user"
          required: false
        - field: "expected_output"
          source: "user"
          required: false

      stage_blueprint_generation:
        default_stage_mode_sequence:
          - "framing"
          - "divergence"
          - "evaluation"
          - "synthesis"

        stages:
          - stage_id: "stage_problem_framing"
            stage_name: "problem_framing"
            mode: "framing"
            stage_goal: "明确主题、目标和边界"
            required_agents:
              - agent_type: "service"
                agent_name: "Meeting Intake Agent"
            required_skills:
              - "problem_framing_skill"
            completion_criteria:
              required_artifacts:
                - "problem_statement"
                - "goal_statement"
              quality_checks:
                - "goal_exists"
                - "problem_boundary_exists"

          - stage_id: "stage_first_divergence"
            stage_name: "first_divergence"
            mode: "divergence"
            stage_goal: "生成第一批大量创意"
            required_agents:
              - agent_type: "service"
                agent_name: "Meeting Controller Agent"
              - agent_type: "service"
                agent_name: "Divergence Supervisor Agent"
            required_skills:
              - "divergent_thinking_skill"
            completion_criteria:
              metrics:
                min_idea_count: 20
                min_dimension_count: 5

          - stage_id: "stage_divergence_quality_check"
            stage_name: "divergence_quality_check"
            mode: "evaluation"
            stage_goal: "检查创意数量、多样性和新颖性"
            required_agents:
              - agent_type: "service"
                agent_name: "Divergence Supervisor Agent"
              - agent_type: "service"
                agent_name: "Anti-Derailment Agent"
            required_skills:
              - "novelty_evaluation_skill"
              - "anti_repetition_skill"
            completion_criteria:
              metrics:
                duplicate_rate_below: 0.35
                common_idea_ratio_below: 0.5

          - stage_id: "stage_idea_structuring"
            stage_name: "idea_structuring"
            mode: "synthesis"
            stage_goal: "去重、聚类、整理创意"
            required_agents:
              - agent_type: "service"
                agent_name: "Idea Structuring Agent"
            required_skills:
              - "idea_deduplication_skill"
              - "idea_clustering_skill"
            completion_criteria:
              required_artifacts:
                - "categorized_idea_list"

          - stage_id: "stage_final_output"
            stage_name: "final_output"
            mode: "synthesis"
            stage_goal: "输出创意列表和分类"
            required_agents:
              - agent_type: "service"
                agent_name: "Final Output Agent"
            required_skills:
              - "output_structuring_skill"
            completion_criteria:
              required_artifacts:
                - "final_output"

      output_contract:
        final_output_format:
          user_visible_sections:
            - "categorized_idea_list"
            - "top_interesting_ideas"
            - "next_exploration_directions"
          internal_sections:
            - "type_recommendation_trace"
            - "stage_completion_trace"
        quality_criteria:
          - "idea_quantity"
          - "dimension_diversity"
          - "novelty"
          - "relevance"

      degraded_policy:
        missing_topic:
          action: "block_or_request_input"
        missing_goal:
          action: "infer_goal_from_context"
          mark_partial: true
        missing_target_user:
          action: "use_general_user_assumption"
          mark_degraded: true

      memory_policy:
        read:
          - "user_preferred_output_format"
          - "previous_brainstorm_topics"
        write:
          - "meeting_type_usage_record"
          - "template_feedback_record"

      visibility_policy:
        show_to_user:
          - "recommended_meeting_type"
          - "recommendation_reason"
          - "missing_inputs"
          - "stage_plan_summary"
        internal_only:
          - "confidence_breakdown"
          - "matched_rules"
          - "rejected_templates"
```

---

## 19. 工程落地建议

### 19.1 应该设计成什么

建议设计为：

```text
Runtime Component + Service Class + Config Registry
```

不建议把它做成纯 Agent。原因是：

1. 它需要稳定、可测试、可回放。
2. 它主要处理配置、规则、状态和模板解析。
3. LLM 可以作为辅助 Skill 做语义匹配，但核心决策必须可控。
4. 类型推荐结果需要可解释和可复现。

推荐结构：

```text
MeetingTypeModule
├── MeetingTypeRegistry
├── MeetingTypeRecommender
├── MeetingTypeResolver
├── TemplateValidator
├── StageBlueprintBuilder
├── OutputContractBuilder
├── TypeAlignmentChecker
└── DegradedPlanner
```

### 19.2 是否需要独立 API

需要。

建议 API：

```text
POST /meeting-type/recommend
POST /meeting-type/resolve
POST /meeting-type/validate-template
POST /meeting-type/alignment-check
GET  /meeting-type/templates
GET  /meeting-type/templates/{template_id}
```

### 19.3 是否需要异步执行

MVP 可以同步。

完整版本建议部分异步：

| 操作          | 同步 / 异步 |
| ----------- | ------- |
| 模板读取        | 同步      |
| 规则匹配        | 同步      |
| LLM 语义意图解析  | 可异步     |
| 大规模模板匹配     | 可异步     |
| Memory 偏好读取 | 可异步     |
| 模板效果学习      | 异步      |

### 19.4 是否需要事件驱动

需要。

核心事件：

1. `MEETING_TYPE_RECOMMENDATION_REQUESTED`
2. `MEETING_TYPE_RECOMMENDED`
3. `MEETING_TYPE_RESOLVED`
4. `MEETING_TYPE_DEGRADED`
5. `MEETING_TEMPLATE_INVALID`
6. `MEETING_TYPE_ALIGNMENT_FAILED`

### 19.5 是否需要持久化

需要持久化：

1. Template Registry。
2. Template Version。
3. Recommendation Result。
4. Resolved Template Snapshot。
5. Stage Blueprint Snapshot。
6. User Override Record。
7. Degraded Record。
8. Debug Trace。

### 19.6 是否需要日志

必须需要。

日志类型：

1. 推荐日志。
2. 模板解析日志。
3. 规则命中日志。
4. 降级日志。
5. 用户修改日志。
6. Controller 调用日志。
7. 运行时对齐检查日志。

### 19.7 是否需要可视化调试

完整版本建议需要。

调试界面展示：

1. 输入意图解析结果。
2. 候选类型排名。
3. 推荐置信度。
4. 命中规则。
5. 被拒绝类型。
6. 最终 Stage Blueprint。
7. 辅助类型注入点。
8. 降级原因。

### 19.8 是否适合配置化

非常适合。

配置化对象：

1. Meeting Type Template。
2. Recommendation Rule。
3. Confidence Weight。
4. Stage Library。
5. Skill Mapping。
6. Agent Requirement Mapping。
7. Output Contract。
8. Degraded Policy。
9. Visibility Policy。

### 19.9 和其他模块的依赖关系

| 依赖模块                   | 依赖强度 | 原因                    |
| ---------------------- | ---: | --------------------- |
| Meeting Controller     |    强 | Controller 调用本模块并执行结果 |
| Template Registry      |    强 | 模块核心数据来源              |
| Stage System           |    强 | 输出 Stage Blueprint    |
| Agent Registry         |   中强 | 判断所需 Agent 是否可用       |
| Skill Registry         |   中强 | 判断 Skill 是否可用         |
| Event Queue            |    中 | 发布推荐、解析、降级事件          |
| Memory System          |    中 | 个性化和历史反馈              |
| State Management Agent |    强 | 状态写入必须经它执行            |
| Output Generator       |   中强 | 需要 Output Contract    |
| Supervisor System      |    中 | 声明监督器需求               |

---

## 20. 最终总结

```text
MeetingType设计 模块的本质是：把用户输入和会议目标转化为可执行会议类型蓝图的配置化 Runtime 服务模块。

它解决的核心问题是：让 Multi-Agent Meeting System 能够稳定、可解释、可复用地选择正确会议类型，并生成对应的 Stage、Agent、Skill、Output 和规则约束。

它最重要的输入是：用户目标、任务对象、约束条件、可用 Meeting Type Template、当前 Meeting / Stage State、可用 Agent / Skill、Memory 中的用户偏好和历史记录。

它最重要的输出是：primary meeting type、alternative types、auxiliary types、resolved template、stage blueprint、agent requirements、skill requirements、output contract、degraded plan。

它和 Controller 的关系是：Controller 调用它获得会议蓝图；它不执行会议，只告诉 Controller 应该创建什么类型的 Meeting、如何初始化 Stage、需要哪些 Agent / Skill、遇到异常如何降级。

它和 Memory / State 的关系是：它读取 Memory 中的用户偏好和模板历史记录，读取 State 中的会议状态和阶段状态；它不直接写 State，而是生成 State Patch Proposal；它可写入类型推荐记录、模板使用记录和降级记录。

MVP 应该先实现：模板注册、类型推荐、模板解析、Stage Blueprint 生成、Output Contract 生成、缺失输入降级、Meeting State 写入。

后续可以扩展：混合会议类型、辅助类型注入、运行时类型纠偏、模板效果学习、用户偏好学习、可解释推荐、可回放、可观测性和可视化调试。
```
