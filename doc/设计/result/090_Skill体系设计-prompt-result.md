下面先指出你资料中的概念问题，然后给出统一后的 **Skill体系设计 模块**设计文档。

# Skill体系设计 模块设计文档

## 0. 先统一已有资料中的问题

你提供的资料非常完整，但存在几类需要先规范的问题：

| 问题                            | 表现                                                                           | 统一方式                                                                              |
| ----------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Skill 命名重复                    | `meeting_type_recommendation_skill`、`Meeting Type Matching Skill` 在多个会议中重复出现 | 统一为 canonical skill name + domain alias                                           |
| Skill 粒度不一致                   | 有些是 Prompt 能力，有些是 Tool，有些是 Policy，有些是流程动作                                    | 抽象为 Skill Spec，内部允许绑定 prompt / function / tool / policy / chain                   |
| Skill 和 Agent 边界混淆            | 有些 Skill 像 Agent 职责，例如 `Stage Planning Skill`、`State Update Skill`           | Agent 是调用者，Skill 是能力单元；状态写入由 State Manager 执行                                     |
| Stage 编号不统一                   | 决策会议有 11 个 Stage，沙盒推演有 17 个 Stage，创意推进无固定编号                                  | 不在 Skill 层绑定硬编码 Stage 编号，而绑定 `stage_capability_tags`                              |
| required 字段语义不清               | 有的 “必须” 是 Meeting Type 必须，有的是 Stage 必须，有的是安全必须                               | 拆成 `required_level: system_required / template_required / conditional / optional` |
| Skill 输出结构不统一                 | 有表格、YAML、自然语言、JSON 混用                                                        | 统一要求每个 Skill 必须声明 input_schema / output_schema / validation_rule                  |
| 监督类 Skill 和 Judge 模块混淆        | 例如 consistency check、risk check、hallucination check                          | Skill 只提供检查能力，是否采用结果由 Supervisor / Controller 决策                                  |
| Memory Commit 既是 Skill 又像模块职责 | 多处出现 Memory Commit Skill                                                     | Skill 输出 memory_patch，真正写入由 Memory System 执行                                      |
| 安全能力散落                        | 红队挑战中的安全边界 Skill 比其他会议更严格                                                    | 安全类 Skill 抽象为 cross-cutting policy skill，可被所有会议引用                                 |

统一后的结论：

```text
Skill 不是 Agent。
Skill 不是 Stage。
Skill 不是 Tool。
Skill 是可被 Agent / Controller / Runtime 调用的标准化能力单元。
```

---

# 1. 模块一句话定义

```text
Skill体系设计 模块是一个用于注册、描述、选择、绑定、调用、校验和治理可复用能力单元的通用服务模块，它负责把不同会议类型、Stage、Agent 所需的能力抽象成可配置、可追踪、可替换、可复用的 Skill Runtime。
```

---

# 2. 模块在系统中的位置

Skill体系设计模块不是单纯的 Agent 层模块，而是横跨 **配置层、Agent 服务层、Runtime 控制层、监督层、Context 层、Output 层** 的基础能力模块。

## 2.1 所属层级

| 系统层级               | 是否相关 | 关系                                                        |
| ------------------ | ---: | --------------------------------------------------------- |
| Meeting 管理层        |    是 | Meeting Type Template 会声明需要哪些 Skill                       |
| Runtime 控制层        |    是 | Controller 在执行 Stage / Turn 时解析并调用 Skill                  |
| Agent 服务层          |    是 | Service Agent / Participant Agent 通过 Skill 获得能力           |
| 监督 / 评估层           |    是 | 各类 Check、Judge、Supervisor 都通过 Skill 实现                    |
| Memory / Context 层 |    是 | Context Packaging、Memory Commit、Evidence Citation 是 Skill |
| Output / Report 层  |    是 | Final Report、Summary、Trace Composition 是 Skill            |
| 配置 / 策略层           |    是 | Skill Registry、Skill Policy、Fallback Rule 都属于配置资产         |

## 2.2 和系统对象的关系

| 对象                     | 关系                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------- |
| Meeting Controller     | Skill 模块由 Controller 调用；Controller 不直接写死能力逻辑，而是请求 Skill Resolver 返回可用 Skill         |
| Meeting Type Template  | Template 声明该会议类型默认需要哪些 Skill、Skill 组合、必选能力、替代能力                                     |
| Meeting Instance       | Instance 记录本次会议实际启用的 Skill、版本、调用日志、降级状态                                             |
| Stage                  | Stage 定义当前阶段需要的 Skill capability tags，例如 `input_parsing`、`risk_check`、`convergence` |
| Turn                   | Turn 内可动态触发发言调度、质量检查、上下文构建类 Skill                                                   |
| Participant Agent      | 可以被授予可见 Skill，但不拥有 Skill Registry；它只是能力使用者                                          |
| Service Agent          | 是主要 Skill 调用者，例如 Planner、Recommender、Supervisor、Output Synthesizer                  |
| Message System         | Agent 输出 Message 后，可触发 Skill，例如观点抽取、风险检测、状态补丁生成                                     |
| Event Queue            | Skill 调用、成功、失败、降级、修复都可以变成 Event                                                     |
| Memory System          | Skill 可读取 Memory，也可生成 memory_patch，但不直接写长期记忆                                        |
| State Management Agent | Skill 输出 state_patch，State Management Agent 负责校验并写入 State                           |
| Output Generator       | 使用 Output / Report 类 Skill 生成用户可见结果                                                 |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

没有 Skill 体系模块，会出现以下问题：

| 问题         | 后果                                             |
| ---------- | ---------------------------------------------- |
| 会议流程不可控    | 每个 Agent 自己发挥，Stage 输出难以稳定                     |
| Agent 输出发散 | 同一个任务在不同会议类型中能力不一致                             |
| 信息无法复用     | 决策会议、方案评审、头脑风暴中重复实现 parsing、scoring、risk check |
| 决策不可追踪     | 无法知道某个结论是哪个 Skill、哪个版本、哪些输入产生的                 |
| 上下文污染      | Agent Prompt 内堆太多能力说明，导致行为漂移                   |
| 结果无法解释     | 评分、推荐、风险判断没有统一依据                               |
| 多会议类型难以扩展  | 每增加一种 Meeting Type 都要重写一套 Agent 逻辑             |
| 安全边界难统一    | 红队、历史、小说推演中的边界检查散落，无法治理                        |
| 用户体验不稳定    | 同类输入在不同会议中产生不同结构、不同质量的输出                       |

## 3.2 工程角度

Skill 模块化的工程价值：

| 工程收益              | 说明                                                          |
| ----------------- | ----------------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 只负责调度，不写死每种能力                                    |
| 避免逻辑散落            | 解析、评分、检查、输出等逻辑集中在 Skill Registry                            |
| 支持配置化             | Meeting Type Template 可声明需要哪些 Skill                         |
| 支持多会议复用           | `context_packaging`、`state_update`、`risk_evaluation` 可跨会议共用 |
| 支持状态隔离            | Skill 只读写明确输入输出，不直接污染 Meeting State                         |
| 支持日志调试            | 每次 Skill 调用可记录输入摘要、版本、输出、失败原因                               |
| 支持回放              | 可用相同 Skill 版本重放某次会议                                         |
| 支持灰度升级            | Skill 可版本化，例如 `risk_evaluation@1.2.0`                       |
| 支持替换实现            | 同一 Skill 可绑定 Prompt、函数、外部 Tool 或组合 Chain                    |
| 支持安全治理            | 高风险会议可强制启用安全 Skill 和输出降级规则                                  |

---

# 4. 模块核心职责

| 职责            | 说明                                                   | 输入                                       | 输出                     | 触发时机                 |
| ------------- | ---------------------------------------------------- | ---------------------------------------- | ---------------------- | -------------------- |
| Skill 注册      | 管理所有可用 Skill 的元数据、版本、Schema、适用范围                     | Skill Spec、版本、能力标签                       | Skill Registry         | 系统启动、配置加载、模板更新       |
| Skill 分类      | 将 Skill 归入输入理解、推荐、规划、推理、监督、输出等类别                     | Skill Metadata                           | Skill Taxonomy         | 注册时、模板解析时            |
| Skill 解析      | 根据 Meeting Type、Stage、Agent、当前目标解析需要哪些 Skill         | meeting_type、stage_goal、agent_role       | required_skill_set     | Stage 开始前、Agent 调用前  |
| Skill 选择      | 在多个候选 Skill 中选择最合适实现                                 | required capability、context、policy       | selected_skill_binding | 调用 Skill 前           |
| Skill 绑定      | 把 Skill 绑定到 Agent、Stage、Template 或 Runtime Action    | template_config、agent_ref、stage_ref      | skill_binding_map      | Meeting 创建、Stage 初始化 |
| Skill 调用编排    | 生成 SkillCallRequest，并调用 prompt/function/tool/chain   | context_package、skill_input              | skill_output           | Runtime 执行中          |
| 输入输出校验        | 校验 Skill 输入完整性和输出结构合法性                               | input_schema、output_schema、actual_output | validation_result      | Skill 调用前后           |
| Fallback / 替代 | 主 Skill 不可用、失败或不适合时选择替代 Skill                        | failure_reason、alternative_skills        | fallback_result        | Skill 失败、输出不合格       |
| 降级控制          | 在信息不足、Memory 失败、规则冲突时输出 partial / degraded           | error、policy、stage_state                 | degraded_skill_result  | 异常时                  |
| Skill 结果解释    | 输出 Skill 调用依据、输入摘要、版本、置信度                            | skill_result                             | skill_trace            | 调用完成后                |
| Skill 事件生成    | 将 Skill 调用结果转成 Runtime Event                         | skill_result、policy                      | Skill Events           | Skill 开始、完成、失败、降级    |
| Skill 审计      | 记录哪些 Skill 影响了最终输出                                   | skill_call_log、stage_outputs             | audit_trace            | Stage 完成、Meeting 完成  |
| Skill 配置合并    | 合并系统默认、Meeting Type、Instance Override、Stage Override | config layers                            | effective_skill_config | Meeting 创建、用户干预后     |

---

# 5. 模块不负责什么

```text
该模块不负责：
1. 不负责设计具体与会人员 Agent，例如 CEO、专家、历史人物、小说人物。
2. 不负责决定会议整体流程是否进入下一 Stage，这是 Controller 的职责。
3. 不负责直接修改业务 State，只生成 state_patch，最终由 State Management Agent 写入。
4. 不负责长期 Memory 的真实写入，只生成 memory_patch，最终由 Memory System 决定是否提交。
5. 不负责最终用户报告的完整排版，只提供 output composition 类 Skill 能力。
6. 不负责替代 Supervisor 做最终裁决，监督类 Skill 只输出检查结果。
7. 不负责直接调度发言顺序，只提供 speaking strategy / turn taking Skill，执行权在 Controller。
8. 不负责保存原始聊天全量日志，只保存 Skill 调用摘要和必要审计信息。
9. 不负责绕过安全策略，高风险 Skill 必须受 Policy 层约束。
10. 不负责让所有 Agent 自动拥有所有 Skill，Skill 可见性由 Template、Stage 和权限规则控制。
```

## 5.1 和其他模块边界

| 模块                     | Skill体系模块的边界                                                 |
| ---------------------- | ------------------------------------------------------------ |
| Meeting Controller     | Skill 模块提供能力解析、调用和结果；Controller 决定流程推进                       |
| Participant Agent      | Participant Agent 可以使用被授权的 Skill，但不管理 Skill                  |
| Service Agent          | Service Agent 是 Skill 的主要调用者，但 Skill 不等于 Service Agent       |
| Memory System          | Skill 可读 Memory，可生成 memory_patch，但不直接持久化                     |
| State Management Agent | Skill 可生成 state_patch，State Manager 负责校验、版本化、写入              |
| Output Generator       | Skill 提供结构化摘要、报告合成等能力，Output Generator 负责最终组装                |
| Judge / Supervisor     | Judge / Supervisor 调用检查类 Skill，但是否阻断流程由 Supervisor Policy 决定 |

---

# 6. 核心概念抽象

| 概念                    | 定义                                     | 作用                                  | 是否入 State | 是否入 Memory | 是否用户可见 |
| --------------------- | -------------------------------------- | ----------------------------------- | --------: | ---------: | -----: |
| Skill                 | 标准化能力单元                                | 把能力从 Agent Prompt 中抽离               |         是 |        条件性 |   部分可见 |
| Skill Spec            | Skill 的元数据定义                           | 描述名称、类型、输入、输出、适用范围                  |         是 |          是 |      否 |
| Skill Registry        | 全局 Skill 注册表                           | 查询、选择、版本管理                          |         是 |          是 |      否 |
| Skill Category        | Skill 分类                               | 支持按能力类型匹配                           |         是 |          是 |      否 |
| Capability Tag        | 能力标签                                   | Stage / Agent 不绑定具体 Skill，而绑定能力需求   |         是 |          是 |      否 |
| Skill Binding         | Skill 与 Stage / Agent / Template 的绑定关系 | 决定谁在何时可用什么能力                        |         是 |          是 |      否 |
| Skill Implementation  | Skill 的具体实现                            | Prompt、Tool、Function、Policy、Chain   |         是 |          是 |      否 |
| Skill Resolver        | Skill 选择器                              | 根据上下文选择最合适 Skill                    |         是 |          否 |      否 |
| Skill Invocation      | 一次 Skill 调用记录                          | 支持审计、回放、调试                          |         是 |        条件性 |      否 |
| Skill Input Contract  | 输入契约                                   | 限制 Skill 能看到什么、需要什么                 |         是 |          是 |      否 |
| Skill Output Contract | 输出契约                                   | 保证结果可写入 State 或被下游消费                |         是 |          是 |      否 |
| Alternative Skill     | 替代能力                                   | 支持 fallback                         |         是 |          是 |      否 |
| Required Level        | 必需级别                                   | 区分系统必需、模板必需、条件必需、可选                 |         是 |          是 |      否 |
| Skill Policy          | 使用策略                                   | 控制触发、权限、降级、写入                       |         是 |          是 |      否 |
| Skill Trace           | 调用轨迹                                   | 记录版本、输入摘要、输出摘要、耗时、错误                |         是 |        条件性 |   调试可见 |
| Degraded Skill Result | 降级结果                                   | 在失败时继续流程但标记不完整                      |         是 |        条件性 |   部分可见 |
| Domain Skill Pack     | 会议类型专用 Skill 包                         | 适配创意、决策、红队、剧情等会议                    |         是 |          是 |      否 |
| Cross-cutting Skill   | 跨会议通用 Skill                            | 如 parsing、context、risk、state、output |         是 |          是 |      否 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
skill_system_module_config:
  module_name: "skill_system"
  enabled: true

  registry_source:
    type: "local_config" # local_config | database | remote_registry
    path: "configs/skills"

  version_policy:
    default_version: "latest_stable"
    allow_template_pin_version: true
    allow_instance_override: true
    allow_experimental_skill: false

  resolver_policy:
    selection_strategy: "capability_tag_first"
    fallback_strategy: "ordered_alternative"
    conflict_strategy: "template_priority_over_global"
    require_schema_validation: true
    require_output_validation: true

  invocation_policy:
    max_skill_calls_per_stage: 50
    max_retry_per_skill: 0
    timeout_ms: 30000
    allow_parallel_invocation: true
    allow_async_event_skill: true

  visibility_policy:
    participant_agent_skill_visibility: "explicit_allowlist"
    service_agent_skill_visibility: "template_bound"
    expose_skill_trace_to_user: false
    expose_skill_name_to_user: "summary_only"

  degraded_policy:
    allow_partial_when_optional_skill_failed: true
    allow_partial_when_required_skill_failed: false
    fallback_before_degrade: true
    mark_stage_partial_on_required_skill_degrade: true

  audit_policy:
    record_skill_call_log: true
    record_input_summary: true
    record_full_input: false
    record_output_summary: true
    record_error_detail: true

  memory_policy:
    allow_skill_to_generate_memory_patch: true
    direct_memory_write: false
    memory_commit_requires_state_manager: true

  state_policy:
    allow_skill_to_generate_state_patch: true
    direct_business_state_write: false
    direct_module_state_write: true
```

字段来源：

| 字段                           | 来源                           |
| ---------------------------- | ---------------------------- |
| module_name / enabled        | 系统配置                         |
| registry_source              | 系统配置                         |
| resolver_policy              | 系统默认 + Meeting Type Override |
| invocation_policy            | 系统默认                         |
| visibility_policy            | 系统默认 + Meeting Type Override |
| degraded_policy              | 系统默认 + Stage Override        |
| audit_policy                 | 系统默认                         |
| memory_policy / state_policy | 系统默认                         |

## 7.2 Skill Spec

```yaml
skill_spec:
  skill_id: "context_packaging.v1"
  canonical_name: "Context Packaging Skill"
  aliases:
    - "context_packaging_skill"
    - "Context Assembly"
  category: "context_management"
  capability_tags:
    - "context.packaging"
    - "visibility.control"
    - "token_budget.control"

  description: "为目标 Agent 构造最小必要上下文包"

  required_level: "template_required" 
  # system_required | template_required | conditional | optional

  applicable_meeting_types:
    - "brainstorm"
    - "decision"
    - "roundtable"
    - "plot_simulation"
    - "historical_roleplay"
    - "sandbox"
    - "red_team"
    - "campaign_evaluation"
    - "novel_character_simulation"

  applicable_stage_tags:
    - "stage.context_building"
    - "stage.agent_invocation"
    - "stage.supervision"

  callable_by:
    agent_types:
      - "service_agent"
      - "meeting_controller"
    agent_roles:
      - "Context Builder"
      - "Meeting Controller"
      - "Memory / State Manager"

  implementation:
    type: "prompt_chain" # prompt | function | tool | policy | chain | hybrid
    ref: "skills/context_packaging/v1.yaml"
    model_required: true
    external_tool_required: false

  input_schema:
    required:
      - "meeting_state_ref"
      - "stage_state_ref"
      - "target_agent_ref"
      - "visibility_rule"
    optional:
      - "memory_refs"
      - "token_budget"
      - "previous_stage_outputs"

  output_schema:
    required:
      - "context_package"
      - "visible_fields"
      - "hidden_fields"
    optional:
      - "compression_notes"
      - "risk_flags"

  validation:
    input_validation_rule: "schema_required_fields"
    output_validation_rule: "context_package_schema"
    safety_rule: "no_hidden_state_leakage"

  alternative_skills:
    - "simple_context_packaging.v1"
    - "static_prompt_assembly.v1"

  failure_policy:
    on_missing_input: "return_partial"
    on_output_invalid: "fallback"
    on_timeout: "degrade"

  observability:
    log_level: "summary"
    trace_enabled: true
```

## 7.3 Module State

```yaml
skill_system_module_state:
  meeting_id: "meeting_123"
  registry_version: "2026-06-29"

  effective_skill_config:
    global_profile: "default"
    meeting_type_profile: "brainstorm.default"
    instance_overrides_applied: true

  active_skill_bindings:
    - binding_id: "bind_001"
      skill_id: "problem_framing.v1"
      bound_to:
        type: "stage"
        stage_id: "stage_01_intake"
      status: "active"

  skill_call_summary:
    total_calls: 18
    successful_calls: 17
    failed_calls: 1
    degraded_calls: 1
    fallback_calls: 1

  skill_runtime_flags:
    has_required_skill_failure: false
    has_optional_skill_failure: true
    current_degraded_level: "minor"

  skill_errors:
    - error_id: "skill_err_001"
      skill_id: "novelty_evaluation.v1"
      stage_id: "stage_04_evaluation"
      error_type: "memory_retrieval_failed"
      handling: "fallback_applied"
      timestamp: "2026-06-29T12:30:00+08:00"

  audit_refs:
    - "skill_trace_001"
    - "skill_trace_002"
```

## 7.4 Module Input

```yaml
skill_module_input:
  request_id: "skill_req_001"
  meeting_id: "meeting_123"
  stage_id: "stage_02"
  turn_id: null

  caller:
    caller_type: "meeting_controller" # meeting_controller | service_agent | participant_agent
    caller_id: "controller_001"

  request_type: "resolve_and_invoke"
  # resolve_only | invoke_only | validate_only | bind_only | resolve_and_invoke

  capability_request:
    capability_tags:
      - "idea.scoring"
      - "risk.evaluation"
    required_level: "template_required"

  context_refs:
    meeting_state_ref: "meeting_state_123"
    stage_state_ref: "stage_state_02"
    memory_refs:
      - "memory_ref_001"

  explicit_skill_id: null
  skill_input_payload:
    ideas: []
    constraints: []
    criteria: []

  runtime_constraints:
    timeout_ms: 30000
    allow_fallback: true
    allow_degraded: true
    visibility_scope: "service_internal"
```

## 7.5 Module Output

```yaml
skill_module_output:
  request_id: "skill_req_001"
  status: "success" # success | partial | degraded | failed

  resolved_skills:
    - skill_id: "idea_scoring.v1"
      version: "1.0.0"
      selection_reason: "matched capability tag and meeting type"

  invocation_results:
    - skill_id: "idea_scoring.v1"
      result_status: "success"
      output_ref: "skill_output_001"
      output_summary:
        scored_items_count: 12
        top_items_count: 3
      confidence: 0.82

  state_patch_proposal:
    patch_id: "patch_001"
    target_state_layer: "stage_state"
    patch_type: "evaluation_result_update"

  memory_patch_proposal: null

  events_to_emit:
    - event_type: "SkillInvocationCompleted"
      priority: "normal"

  warnings: []
  errors: []
```

## 7.6 Module Event

```yaml
skill_event:
  event_id: "evt_skill_001"
  event_type: "SkillInvocationRequested"
  # SkillResolutionRequested
  # SkillResolved
  # SkillInvocationRequested
  # SkillInvocationStarted
  # SkillInvocationCompleted
  # SkillInvocationFailed
  # SkillFallbackApplied
  # SkillOutputValidationFailed
  # SkillPolicyViolation
  # SkillDegraded
  # SkillBindingUpdated

  meeting_id: "meeting_123"
  stage_id: "stage_02"
  turn_id: null

  source:
    type: "meeting_controller"
    id: "controller_001"

  payload:
    skill_id: "risk_evaluation.v1"
    capability_tags:
      - "risk.evaluation"
    required_level: "template_required"

  priority: "normal" # low | normal | high | critical
  visibility: "system_internal"
  created_at: "2026-06-29T12:30:00+08:00"
```

## 7.7 Module Message

```yaml
skill_module_message:
  message_id: "msg_skill_001"
  message_type: "SkillCallRequest"
  # SkillCallRequest | SkillCallResult | SkillWarning | SkillRepairInstruction

  sender:
    type: "service_agent"
    id: "Evaluation Criteria Builder"

  receiver:
    type: "skill_system_module"
    id: "skill_system"

  meeting_id: "meeting_123"
  stage_id: "stage_04"

  content:
    skill_id: "criteria_design.v1"
    input_payload_ref: "payload_001"

  visibility: "system_internal"
  user_visible: false
```

## 7.8 Module Result

```yaml
skill_module_result:
  result_id: "skill_result_001"
  meeting_id: "meeting_123"
  stage_id: "stage_04"

  final_status: "success"

  skill_outputs:
    - skill_id: "criteria_design.v1"
      output_ref: "output_criteria_001"
      validation_status: "passed"

  applied_fallbacks: []
  degraded_notes: []

  controller_recommendation:
    next_action: "continue_stage"
    reason: "all required skills completed"

  trace:
    trace_id: "skill_trace_001"
    replayable: true
```

## 7.9 Error / Degraded State

```yaml
skill_degraded_state:
  degraded_id: "degraded_001"
  severity: "minor" # minor | moderate | severe | critical

  cause:
    error_type: "missing_input"
    skill_id: "competitor_differentiation_evaluation.v1"
    missing_fields:
      - "competitors"
      - "market_context"

  handling:
    action: "continue_with_partial"
    fallback_skill_id: "generic_differentiation_analysis.v1"
    stage_marked_partial: true
    meeting_marked_partial: false

  user_visible_note:
    enabled: true
    message: "由于缺少竞品资料，本次差异化判断基于通用模式，置信度较低。"

  system_log_ref: "log_001"
```

---

# 8. 输入与输出设计

## 8.1 输入

| 输入来源                | 输入内容                                                                   | 用途                                                 |
| ------------------- | ---------------------------------------------------------------------- | -------------------------------------------------- |
| 用户输入                | 原始请求、目标、约束、材料、补充说明                                                     | 触发 parsing、goal extraction、constraint extraction   |
| Meeting Template 输入 | 默认 Skill Pack、Stage Skill 需求、required_level、fallback                   | 生成 effective skill config                          |
| Meeting Instance 输入 | 本次会议启用的配置、用户 override、运行状态                                             | 绑定本次实际 Skill                                       |
| Stage 输入            | stage_goal、stage_type、stage_capability_tags、completion_criteria        | 解析当前阶段需要哪些 Skill                                   |
| Agent Message 输入    | Agent 发言、评估、建议、行为、行动意图                                                 | 触发 extraction、quality check、state patch generation |
| Memory 输入           | 历史模板、领域知识、过往结果、用户偏好                                                    | 支持 context packaging、evidence、recommendation       |
| State 输入            | Meeting State、Stage State、Turn State、Evaluation State、Simulation State | 构造 Skill 输入、判断上下文                                  |
| Event 输入            | SkillRequested、StageStarted、AgentMessageReceived 等                     | 事件驱动触发 Skill                                       |

## 8.2 输出

| 输出对象               | 输出内容                                                                      | 是否用户可见 |
| ------------------ | ------------------------------------------------------------------------- | -----: |
| 给 Controller       | selected_skills、skill_result、fallback、degraded、next_action_recommendation |      否 |
| 给 Stage            | stage_skill_outputs、completion_support、quality_report                     |      否 |
| 给 Agent            | context_package、skill_instruction、tool_result、repair_instruction          |     部分 |
| 给 Memory           | memory_patch_proposal、knowledge_extract、trace_summary                     |      否 |
| 给 State            | state_patch_proposal、validation_result、version_note                       |      否 |
| 给 Output Generator | structured_summary、report_sections、decision_trace、risk_summary            |     部分 |
| 给用户                | skill-based explanation、partial warning、引用说明、输出结构                         |      是 |
| 系统内部               | call trace、resolver log、policy decision、debug metadata                    |      否 |

---

# 9. 运行流程设计

## Step 1：接收输入

触发条件：

* Meeting 创建
* Stage 开始
* Turn 开始
* Agent 调用前
* Agent Message 到达
* Stage 输出完成
* 用户中途干预
* Supervisor 请求检查
* Output Generator 请求结构化输出

处理逻辑：

```text
读取 request_type：
- resolve_only：只解析需要哪些 Skill
- bind_only：只生成绑定关系
- invoke_only：调用指定 Skill
- resolve_and_invoke：先解析再调用
- validate_only：只校验 Skill 输入或输出
```

产物：

* `skill_module_input`
* `SkillResolutionRequested` Event

失败 / partial / degraded：

* 如果缺少 meeting_id / stage_id，直接 failed。
* 如果缺少可选上下文，继续但标记 partial。
* 如果 request_type 不合法，返回 policy violation。

---

## Step 2：解析当前 Meeting / Stage 状态

触发条件：

* 收到 Skill 请求后

处理逻辑：

1. 读取 Meeting Type。
2. 读取 Meeting Type Template 的 Skill 配置。
3. 读取 Meeting Instance Override。
4. 读取当前 Stage capability tags。
5. 读取 caller 权限。
6. 合成 effective_skill_config。

产物：

* `effective_skill_config`
* `candidate_skill_set`

失败 / partial / degraded：

* Template 缺失：使用 global default。
* Instance Override 冲突：Template 优先，记录 warning。
* Stage 未声明 Skill：使用 stage tag 自动匹配。

---

## Step 3：执行 Skill Resolver 判断

触发条件：

* candidate_skill_set 生成后

处理逻辑：

按优先级选择：

```text
1. explicit_skill_id
2. Stage Template 绑定 Skill
3. Meeting Type 默认 Skill Pack
4. capability_tag 匹配
5. domain adapter 匹配
6. global fallback Skill
```

产物：

* `resolved_skills`
* `selection_reason`
* `alternative_skills`

失败 / partial / degraded：

* 找不到 required Skill：Stage failed 或 degraded，取决于 required_level。
* 找不到 optional Skill：跳过并记录。
* 多个 Skill 冲突：按 priority / version / template scope 选择。

---

## Step 4：构建 Skill 输入

触发条件：

* Skill 已选定

处理逻辑：

1. 根据 input_schema 收集字段。
2. 根据 visibility_policy 过滤上下文。
3. 根据 token_budget 压缩历史。
4. 根据 caller 权限隐藏内部字段。
5. 校验 required 字段。

产物：

* `skill_input_payload`
* `context_package`

失败 / partial / degraded：

* required input 缺失：触发 Missing Information 或 partial。
* Memory 检索失败：使用当前 State 继续。
* 上下文过长：启用 compression Skill。

---

## Step 5：调用 Skill Implementation

触发条件：

* 输入校验通过或允许 partial

处理逻辑：

Skill Implementation 可为：

| 实现类型     | 示例                                   |
| -------- | ------------------------------------ |
| prompt   | risk_evaluation_prompt               |
| function | semantic_deduplication_function      |
| tool     | retrieval_tool                       |
| policy   | visibility_policy_check              |
| chain    | BDI → candidate generation → scoring |
| hybrid   | prompt + function + validation       |

产物：

* raw_skill_output
* invocation_log

失败 / partial / degraded：

* 超时：fallback 或 degraded。
* 输出为空：fallback。
* 外部 Tool 不可用：替代 Skill。
* 高风险输出：触发 Safety Policy Skill。

---

## Step 6：校验 Skill 输出

触发条件：

* raw_skill_output 生成后

处理逻辑：

1. Schema validation。
2. Policy validation。
3. Safety validation。
4. Visibility validation。
5. State patch validation。
6. Memory patch validation。

产物：

* validated_skill_output
* validation_result

失败 / partial / degraded：

* 输出结构错误：尝试 repair。
* 输出越权：redact / degrade。
* 输出不可信：标记 low_confidence。
* 输出包含危险细节：安全降级。

---

## Step 7：生成模块结果

触发条件：

* 输出校验完成

处理逻辑：

汇总：

* skill_result
* state_patch_proposal
* memory_patch_proposal
* warnings
* errors
* events_to_emit
* controller_recommendation

产物：

* `skill_module_output`
* `skill_module_result`

失败 / partial / degraded：

* required Skill 失败：Controller 收到 `stage_blocking_error`。
* conditional Skill 失败：Stage partial。
* optional Skill 失败：记录，不影响 Stage。

---

## Step 8：写入 Module State / 请求 State Patch

触发条件：

* Skill result 生成后

处理逻辑：

* Skill 模块可以直接写自己的 module_state。
* 对 Meeting / Stage / Simulation / Evaluation State，只能提交 state_patch_proposal。
* State Management Agent 负责最终写入。

产物：

* module_state update
* StatePatchRequested Event

---

## Step 9：向 Controller 返回结果

触发条件：

* 所有处理完成后

处理逻辑：

Controller 读取：

```text
status = success → 继续
status = partial → 继续但 Stage 标记 partial
status = degraded → 按降级策略继续或插入修复 Stage
status = failed → 判断是否终止或转人工
```

产物：

* Controller next action

---

## Step 10：必要时触发后续 Event

可能触发：

| Event                | 场景         |
| -------------------- | ---------- |
| SkillFallbackApplied | 主 Skill 失败 |
| SkillPolicyViolation | 越权或安全问题    |
| StageRepairRequested | 输出可修复但不合格  |
| MissingInputDetected | 必填字段不足     |
| MemoryPatchProposed  | 有长期记忆候选    |
| StatePatchProposed   | 有状态变更候选    |
| StagePartialMarked   | Stage 降级继续 |

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                  | 需要增强的能力                                | 典型输入                                 | 典型输出                                       |
| ------ | --------------------------------------- | -------------------------------------- | ------------------------------------ | ------------------------------------------ |
| 创意推进   | 绑定创意解析、发散、去重、聚类、评分、收敛 Skill             | 创意方法库、SCAMPER、类比、MVP、差异化               | raw_idea、user_goal、constraints       | idea_pool、top_candidates、mvp_plan          |
| 方案评审   | 绑定方案理解、评审维度、证据检查、风险矩阵、结论有效性 Skill       | 评审 Lens、证据链、阻塞项识别                      | scheme_text、review_goal、lens         | findings、issues、decision_recommendation    |
| 红队挑战会议 | 绑定威胁建模、攻击面识别、安全降级、防御建议 Skill            | 安全边界、危险细节过滤、STRIDE-like 抽象             | system_description、scope、constraints | risk_matrix、defensive_actions              |
| 剧情推演   | 绑定剧情上下文、时间线、因果链、角色认知边界、剧情候选 Skill       | Canon consistency、timeline、plot repair | plot_state、current_event、goal        | candidate_plots、selected_path、risk_notes   |
| 决策会议   | 绑定目标提取、方案规范化、标准生成、评分、风险、共识、决策综合 Skill   | 多标准决策、假设验证、权重、否决规则                     | decision_request、options、constraints | score_matrix、decision_draft、action_plan    |
| 历史人物扮演 | 绑定时间锚点、史实一致性、时代认知边界、语气检查 Skill          | 史料可靠性、后见之明检查、时代错置检测                    | figure、period、event、strictness       | roleplay_output、historical_notes           |
| 沙盒推演   | 绑定场景建模、参与方引用、规则构建、行动解析、后果评估、状态更新 Skill  | Turn policy、资源记账、因果一致性                 | scenario、actors、resources、rules      | turn_output、state_diff、simulation_report   |
| 头脑风暴   | 绑定问题定义、发散、反向头脑风暴、六顶帽子、去重、收敛 Skill       | 发散质量、反重复、过早收敛检测                        | topic、goal、constraints               | clustered_ideas、ranked_ideas               |
| 小说人物模拟 | 绑定章节状态、人物状态、认知边界、行为候选、BDI/OODA、渲染 Skill | 章节边界、人物一致性、关系状态                        | chapter_state、character_state、scene  | likely_action、dialogue、consistency_report  |
| 宣发方案评价 | 绑定方案理解、用户匹配、品牌一致性、传播效果、合规风险、优化建议 Skill  | 传播漏斗、品牌资产、KPI 可衡量性                     | campaign_text、brand_context、audience | evaluation_report、score_matrix、suggestions |

---

# 11. 需要的 Skill 设计

## 11.1 通用基础 Skill

| Skill                               | 作用            | 输入                           | 输出                          | 适用场景                | 可复用性 |
| ----------------------------------- | ------------- | ---------------------------- | --------------------------- | ------------------- | ---- |
| Request Parsing Skill               | 解析用户请求        | user_input                   | parsed_request              | 所有会议创建阶段            | 高    |
| Goal Extraction Skill               | 提取目标          | parsed_request、background    | goal_set                    | 所有会议                | 高    |
| Constraint Extraction Skill         | 提取约束          | user_input、background        | constraint_set              | 所有会议                | 高    |
| Missing Information Detection Skill | 识别缺失信息        | parsed_request               | missing_inputs              | Intake / partial 判断 | 高    |
| Meeting Type Matching Skill         | 匹配会议类型        | parsed_request、goal          | meeting_type_recommendation | 推荐阶段                | 高    |
| Meeting Template Selection Skill    | 选择模板          | meeting_type                 | template_ref                | Meeting 创建          | 高    |
| Stage Planning Skill                | 生成 Stage Plan | template、goal、constraints    | stage_plan                  | 会议初始化               | 高    |
| Context Packaging Skill             | 构造最小上下文       | state、memory、visibility_rule | context_package             | 每次 Agent 调用前        | 高    |
| Visibility Control Skill            | 控制信息可见性       | context、agent_ref            | visible_slice               | 角色/历史/小说/红队         | 高    |
| State Patch Generation Skill        | 生成状态补丁        | skill_output、current_state   | state_patch                 | Stage 输出后           | 高    |
| State Validation Skill              | 校验状态合法性       | state_patch、schema           | validation_result           | 状态写入前               | 高    |
| Memory Commit Extraction Skill      | 提取长期记忆候选      | final_result、stage_outputs   | memory_patch                | Meeting 结束          | 高    |
| Structured Summary Skill            | 结构化阶段输出       | messages、stage_state         | stage_output                | 所有 Stage            | 高    |
| Final Report Composition Skill      | 生成最终报告        | all_stage_outputs            | final_report_sections       | 输出阶段                | 高    |
| Trace Composition Skill             | 生成可审计轨迹       | skill_calls、stage_outputs    | trace                       | 复盘 / 审计             | 高    |

## 11.2 推理 / 生成类 Skill

| Skill                          | 作用               | 输入                           | 输出                  | 适用场景        | 可复用性 |
| ------------------------------ | ---------------- | ---------------------------- | ------------------- | ----------- | ---- |
| BDI Reasoning Skill            | 基于信念、欲望、意图推演行为   | character_state、context      | behavior_candidates | 小说、历史、沙盒    | 中高   |
| OODA Reasoning Skill           | 突发 / 对抗 / 战略场景决策 | situation_context            | action_path         | 沙盒、历史、红队、小说 | 中高   |
| Causal Chain Analysis Skill    | 分析因果链            | events、actions、state         | causal_chain        | 剧情、沙盒、决策    | 高    |
| Counterfactual Reasoning Skill | 分析假设变化           | condition_change             | branch_result       | 历史、剧情、决策    | 中    |
| Divergent Thinking Skill       | 生成大量创意           | problem_frame、constraints    | raw_ideas           | 创意、头脑风暴     | 中高   |
| SCAMPER Skill                  | 改造已有创意           | base_idea                    | scamper_ideas       | 创意、头脑风暴     | 中    |
| Analogy Thinking Skill         | 跨领域迁移            | target_domain、source_domains | analogy_ideas       | 创意、头脑风暴     | 中    |
| Candidate Generation Skill     | 生成候选行为/方案/剧情     | state、goal、constraints       | candidates          | 多数会议        | 高    |
| Narrative Rendering Skill      | 将结果渲染为剧情/对话      | selected_action、format       | draft_result        | 小说、剧情、历史    | 中    |

## 11.3 评估 / 监督类 Skill

| Skill                            | 作用        | 输入                           | 输出                  | 适用场景        | 可复用性 |
| -------------------------------- | --------- | ---------------------------- | ------------------- | ----------- | ---- |
| Relevance Check Skill            | 检查是否跑题    | message、goal                 | relevance_report    | 所有会议        | 高    |
| Redundancy Detection Skill       | 检查重复      | messages、history             | redundancy_report   | 讨论类、创意类     | 高    |
| Discussion Quality Scoring Skill | 评价发言质量    | message、criteria             | quality_score       | 圆桌、评审、决策    | 中高   |
| Evidence Check Skill             | 检查结论是否有证据 | finding、evidence             | evidence_status     | 评审、决策、历史    | 高    |
| Risk Evaluation Skill            | 风险识别和评分   | option、context               | risk_report         | 所有高价值会议     | 高    |
| Cognitive Boundary Check Skill   | 检查认知越界    | candidate、knowledge_boundary | boundary_report     | 小说、历史、沙盒    | 中    |
| Timeline Consistency Check Skill | 检查时间线     | output、timeline              | timeline_report     | 剧情、历史、小说、沙盒 | 中    |
| Canon Consistency Check Skill    | 检查设定一致性   | output、canon                 | consistency_report  | 剧情、小说、历史    | 中    |
| Safety Boundary Detection Skill  | 检查安全边界    | output、policy                | safety_report       | 红队、合规、开放输出  | 高    |
| Hallucination Risk Check Skill   | 检查幻觉风险    | report、evidence              | hallucination_flags | 评审、决策、历史    | 高    |

## 11.4 收敛 / 决策类 Skill

| Skill                           | 作用     | 输入                          | 输出                 | 适用场景       | 可复用性 |
| ------------------------------- | ------ | --------------------------- | ------------------ | ---------- | ---- |
| Option Scoring Skill            | 给方案评分  | options、criteria            | score_matrix       | 决策、评审、创意   | 高    |
| Multi-Criteria Evaluation Skill | 多标准评估  | options、weighted_criteria   | evaluation_matrix  | 决策、评审      | 高    |
| Trade-off Analysis Skill        | 分析取舍   | options、scores、risks        | tradeoff_matrix    | 决策、评审      | 高    |
| Consensus Extraction Skill      | 提取共识   | messages、evaluations        | consensus_points   | 圆桌、决策      | 高    |
| Dissent Preservation Skill      | 保留异议   | conflicts、messages          | dissent_list       | 圆桌、决策、红队   | 高    |
| Convergence Decision Skill      | 判断是否收敛 | candidates、goal、constraints | convergence_result | 创意、头脑风暴、决策 | 高    |
| Decision Synthesis Skill        | 生成决策草案 | evaluations、risks、consensus | decision_draft     | 决策、评审      | 高    |
| Action Item Generation Skill    | 生成行动项  | decision、recommendations    | action_items       | 所有会议最终阶段   | 高    |

## 11.5 不适用场景说明

| Skill 类型      | 不适用场景                  |
| ------------- | ---------------------- |
| 创意发散类         | 已经进入严格决策、合规审查、证据确认阶段   |
| BDI / OODA    | 非角色行为推演、纯结构化信息抽取       |
| 风险评估类         | 用户只要求轻量创意发散且未进入筛选      |
| 史实一致性类        | 非历史 / 非时间线任务           |
| 认知边界类         | 普通方案评审、宣传评估等无角色认知边界的任务 |
| 红队安全类         | 可抽象复用，但不能在普通会议中输出攻击细节  |
| Memory Commit | 临时试算、草稿推演、用户明确不保存时     |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "trigger_on_stage_start"
    condition:
      event_type: "StageStarted"
    action:
      request_skill_resolution: true

  - rule_id: "trigger_on_agent_message"
    condition:
      event_type: "AgentMessageReceived"
    action:
      skills:
        - "claim_extraction"
        - "relevance_check"
        - "state_patch_generation"

  - rule_id: "trigger_on_stage_output"
    condition:
      event_type: "StageOutputGenerated"
    action:
      skills:
        - "structured_summary"
        - "stage_completion_check"
        - "quality_check"
```

## 12.2 选择规则

```yaml
selection_rules:
  priority_order:
    - explicit_skill_id
    - stage_template_binding
    - meeting_type_skill_pack
    - capability_tag_match
    - domain_adapter_match
    - global_default_skill
    - fallback_skill

  tie_breakers:
    - higher_required_level
    - exact_meeting_type_match
    - stable_version
    - lower_failure_rate
    - lower_cost
```

## 12.3 优先级规则

```yaml
priority_rules:
  system_required:
    failure_effect: "block_stage"
  template_required:
    failure_effect: "stage_partial_or_block_by_policy"
  conditional:
    failure_effect: "skip_if_condition_not_met"
  optional:
    failure_effect: "log_only"
```

## 12.4 冲突处理规则

```yaml
conflict_rules:
  - conflict_type: "multiple_skills_same_capability"
    resolution: "use_template_priority"

  - conflict_type: "skill_output_schema_conflict"
    resolution: "normalize_to_canonical_schema"

  - conflict_type: "safety_policy_vs_generation_skill"
    resolution: "safety_policy_wins"

  - conflict_type: "state_patch_conflict"
    resolution: "send_to_state_manager_for_validation"

  - conflict_type: "memory_write_conflict"
    resolution: "memory_system_deduplicate"
```

## 12.5 降级规则

```yaml
degraded_rules:
  - case: "optional_skill_failed"
    action: "continue"
    mark_partial: false

  - case: "conditional_skill_missing_input"
    action: "skip_or_partial"
    mark_partial: true

  - case: "required_skill_failed_with_fallback"
    action: "use_fallback"
    mark_partial: true

  - case: "required_skill_failed_without_fallback"
    action: "block_stage"
    mark_partial: false

  - case: "safety_violation"
    action: "redact_or_defensive_reframe"
    mark_partial: true
```

## 12.6 完成判断规则

```yaml
completion_rules:
  stage_skill_completion:
    required_skills_must_pass: true
    conditional_skills_must_pass_when_triggered: true
    optional_skills_do_not_block: true

  module_completion:
    all_invocations_resolved: true
    all_state_patches_submitted: true
    all_events_emitted: true
```

## 12.7 可见性规则

```yaml
visibility_rules:
  participant_agent:
    visible:
      - allowed_context_package
      - explicitly_granted_skill_result
    hidden:
      - skill_policy
      - other_agent_private_context
      - hidden_system_state
      - future_timeline_information

  service_agent:
    visible:
      - stage_context
      - required_skill_outputs
      - relevant_state_refs
    hidden:
      - unrelated_private_memory
      - restricted_user_data

  user:
    visible:
      - final_explanation
      - partial_warning
      - high_level_skill_trace_if_enabled
    hidden:
      - raw_skill_prompt
      - internal_policy_decision
      - private debug trace
```

## 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  - rule_id: "only_final_or_approved_outputs"
    condition:
      source: "skill_result"
      status: "success"
      approved_by: "memory_system"
    action:
      write_memory: true

  - rule_id: "no_failed_skill_output_to_memory"
    condition:
      skill_status: "failed"
    action:
      write_memory: false

  - rule_id: "partial_output_requires_flag"
    condition:
      skill_status: "partial"
    action:
      write_memory: "with_partial_flag"
```

## 12.9 写入 State 规则

```yaml
state_write_rules:
  direct_write_allowed:
    - "skill_system_module_state"

  direct_write_forbidden:
    - "meeting_state"
    - "stage_state"
    - "participant_state"
    - "memory_state"

  patch_required_for:
    - "meeting_state"
    - "stage_state"
    - "turn_state"
    - "evaluation_state"
    - "simulation_state"
```

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  - intervention_type: "add_constraint"
    action:
      recompute_skill_bindings: true
      invalidate_related_skill_outputs: true

  - intervention_type: "change_output_format"
    action:
      update_output_skills: true
      preserve_previous_stage_results: true

  - intervention_type: "add_participant_agent"
    action:
      recompute_context_visibility: true
      do_not_change_service_skill_pack: true

  - intervention_type: "request_stricter_mode"
    action:
      enable_additional_supervision_skills: true
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

| 时机          | 调用目的                                             |
| ----------- | ------------------------------------------------ |
| Meeting 创建时 | 解析 Meeting Type Template 需要的 Skill Pack          |
| Stage 初始化时  | 解析当前 Stage 所需 Skill                              |
| Agent 调用前   | 构造上下文、选择可用 Skill                                 |
| Agent 输出后   | 执行抽取、检查、状态补丁生成                                   |
| Turn 结束时    | 生成 turn summary、quality check                    |
| Stage 结束时   | 校验 Stage 输出、生成结构化摘要                              |
| 用户干预时       | 重新计算 Skill Binding                               |
| 最终输出前       | 调用 report、trace、risk summary、memory commit Skill |

## 13.2 Controller 给它什么输入

```yaml
controller_to_skill_module:
  meeting_id: string
  meeting_type: string
  stage_id: string
  stage_goal: string
  stage_capability_tags: list
  caller_agent_ref: object
  current_state_refs: object
  memory_refs: list
  message_refs: list
  required_output_type: string
  runtime_policy: object
```

## 13.3 它返回什么结果

```yaml
skill_module_to_controller:
  status: "success | partial | degraded | failed"
  resolved_skills: list
  skill_outputs: list
  state_patch_proposals: list
  memory_patch_proposals: list
  emitted_events: list
  warnings: list
  errors: list
  next_action_recommendation:
    action: "continue | repair | fallback | pause | terminate | mark_partial"
    reason: string
```

## 13.4 Controller 如何解释结果

| 返回状态             | Controller 行为                      |
| ---------------- | ---------------------------------- |
| success          | 继续当前 Stage                         |
| partial          | 继续，但 Stage 标记 partial              |
| degraded         | 按策略插入修复、降级输出或继续                    |
| failed           | 若 required Skill 失败则暂停 / 终止 / 请求补充 |
| policy_violation | 执行安全降级或阻断                          |
| fallback_applied | 继续，但记录可审计信息                        |

## 13.5 它是否能主动触发 Event

可以，但不直接执行流程，只能向 Event Queue 提交事件：

* `SkillInvocationCompleted`
* `SkillInvocationFailed`
* `SkillFallbackApplied`
* `StageRepairRequested`
* `StatePatchProposed`
* `MemoryPatchProposed`
* `SafetyPolicyViolationDetected`

## 13.6 它是否能修改 State

```text
能修改：Skill System Module 自己的运行状态。
不能直接修改：Meeting State、Stage State、Participant State、Memory State。
可以生成：state_patch_proposal，由 State Management Agent 处理。
```

## 13.7 它是否能影响 Stage 流程

可以间接影响：

| 影响方式        | 示例                   |
| ----------- | -------------------- |
| 建议继续        | 所有 required Skill 通过 |
| 建议修复        | 输出格式不合格              |
| 建议 fallback | 主 Skill 失败           |
| 建议 partial  | 缺少可选信息               |
| 建议暂停        | 缺少关键输入               |
| 建议终止        | 严重安全或系统异常            |

## 13.8 它是否能终止 / 暂停 / 降级会议

Skill 模块不能直接终止会议，但可以返回：

```yaml
controller_recommendation:
  action: "terminate"
  reason: "critical_required_skill_failed"
```

最终决定由 Meeting Controller 执行。

---

# 14. 和 Memory / State 的关系

## 14.1 需要读哪些 State

| State              | 用途                    |
| ------------------ | --------------------- |
| Meeting State      | 判断会议类型、目标、约束、全局状态     |
| Stage State        | 判断当前阶段输入、输出、完成条件      |
| Turn State         | 判断当前回合上下文、发言历史        |
| Agent State        | 判断 Agent 可调用能力和可见上下文  |
| Evaluation State   | 读取评分、风险、判断、证据         |
| Simulation State   | 沙盒、剧情、小说、历史推演中的状态     |
| Skill Module State | 读取已绑定 Skill、调用历史、失败记录 |

## 14.2 需要写哪些 State

| State              | 写入方式                  |
| ------------------ | --------------------- |
| Skill Module State | 直接写                   |
| Stage State        | 通过 state_patch        |
| Meeting State      | 通过 state_patch        |
| Evaluation State   | 通过 state_patch        |
| Turn State         | 通过 state_patch        |
| Memory State       | 不直接写，只提交 memory_patch |

## 14.3 需要读哪些 Memory

| Memory                  | 用途                  |
| ----------------------- | ------------------- |
| Skill Registry Memory   | 加载 Skill 定义和版本      |
| Meeting Template Memory | 获取会议类型默认 Skill Pack |
| User Preference Memory  | 了解用户输出偏好、严格度偏好      |
| Domain Knowledge Memory | 支持历史、小说、营销、红队等领域能力  |
| Prior Meeting Memory    | 复用过往会议输出和决策记录       |
| Evidence Memory         | 支持证据引用、事实检查         |

## 14.4 需要写哪些 Memory

| 内容                    | 是否写入 | 条件             |
| --------------------- | ---: | -------------- |
| Skill 调用全量输入          |    否 | 避免隐私和膨胀        |
| Skill 调用摘要            | 条件写入 | 需要审计或回放        |
| Final Skill Trace     |    是 | 支持复盘           |
| 成功的 Skill 输出          | 条件写入 | 被最终结果引用        |
| partial / degraded 输出 | 条件写入 | 必须带 partial 标记 |
| failed 输出             |    否 | 只写错误摘要         |
| 用户可复用偏好               | 条件写入 | 用户允许或系统策略允许    |
| Skill 性能统计            |    是 | 系统内部优化         |

## 14.5 临时上下文、长期保存、调试记录、用户可见

| 类型    | 示例                                     | 保存策略           | 用户可见 |
| ----- | -------------------------------------- | -------------- | ---: |
| 临时上下文 | context_package、visible_slice          | Stage 结束后可丢弃   |    否 |
| 阶段状态  | stage_skill_outputs、quality_report     | Meeting 内保存    |   部分 |
| 会议状态  | effective_skill_config、active_bindings | Meeting 生命周期保存 |    否 |
| 长期记忆  | final_skill_trace、成功模板经验               | 会议结束后条件保存      |    否 |
| 调试记录  | resolver log、失败原因、耗时                   | 内部保存           |    否 |
| 用户可见  | partial warning、最终解释、引用说明              | 输出中展示          |    是 |

---

# 15. 失败、异常和降级机制

| 异常情况         | 处理方式                                                        | 是否中断会议 | 是否标记 partial | 是否写入日志 |
| ------------ | ----------------------------------------------------------- | -----: | -----------: | -----: |
| 输入缺失         | 如果是 required input，触发 Missing Information；可用默认值则 partial 继续 |   条件中断 |            是 |      是 |
| 输出不合规        | 尝试 repair；失败则 fallback；required 失败则阻断 Stage                 |   条件中断 |            是 |      是 |
| 状态冲突         | 提交给 State Manager 校验，不直接写入                                  |      否 |            是 |      是 |
| Agent 无响应    | Skill 标记调用失败；Controller 决定跳过、降级或终止                          |   条件中断 |            是 |      是 |
| Memory 检索失败  | 使用当前 State 和输入继续；标记低置信度                                     |      否 |            是 |      是 |
| 规则冲突         | 按 system > template > instance > stage > agent 优先级裁决        |      否 |           条件 |      是 |
| 超时           | 主 Skill timeout 后 fallback；无 fallback 则 degraded            |   条件中断 |            是 |      是 |
| Skill 不存在    | 查询 alternative；无替代则 Stage partial 或 failed                  |   条件中断 |            是 |      是 |
| Skill 版本不兼容  | 使用 pinned stable version；否则阻断配置加载                           |      是 |            否 |      是 |
| 输出存在安全风险     | 启用安全降级、删除危险细节、改为防御表达                                        |   条件中断 |            是 |      是 |
| 可见性泄露        | 阻断输出，触发 visibility repair                                   |   条件中断 |            是 |      是 |
| Fallback 也失败 | 如果 required，Stage failed；如果 optional，记录并跳过                  |   条件中断 |            是 |      是 |

---

# 16. MVP 版本设计

## 16.1 MVP 最小可用能力

MVP 只需要实现：

1. Skill Registry
2. Skill Spec 标准结构
3. Meeting Type Template 引用 Skill
4. Stage 绑定 Skill
5. Skill Resolver
6. Skill 调用接口
7. 输入输出 Schema 校验
8. Fallback 机制
9. Skill 调用日志
10. state_patch_proposal 输出

## 16.2 MVP 不做哪些高级能力

```text
MVP 暂不做：
1. 动态 Skill 学习
2. Skill 自动生成
3. 多版本 A/B Test
4. 复杂语义检索式 Skill 选择
5. Skill 性能自动优化
6. 跨会议 Skill 经验迁移
7. 可视化 Skill Graph
8. 自动成本优化
9. 多模型路由
10. 完整回放系统
```

## 16.3 最少配置

```yaml
minimum_skill_config:
  skill_registry:
    - skill_id
    - name
    - category
    - capability_tags
    - input_schema
    - output_schema
    - implementation_ref
    - alternative_skills

  meeting_type_template_skill_binding:
    - meeting_type
    - stage_id
    - required_skills
    - optional_skills

  resolver_policy:
    - selection_strategy
    - fallback_strategy
    - required_failure_behavior
```

## 16.4 最少数据结构

1. `skill_spec`
2. `skill_binding`
3. `skill_call_request`
4. `skill_call_result`
5. `skill_module_state`
6. `skill_error`
7. `state_patch_proposal`

## 16.5 最少接入系统模块

| 系统模块                   |    是否必须 |
| ---------------------- | ------: |
| Meeting Controller     |      必须 |
| Meeting Type Template  |      必须 |
| Stage Runtime          |      必须 |
| Service Agent Runtime  |      必须 |
| State Management Agent |      必须 |
| Event Queue            |      建议 |
| Memory System          | MVP 可弱化 |
| Output Generator       |      必须 |
| Message System         |      必须 |

## 16.6 MVP 成功验证

| 验证项       | 成功标准                                  |
| --------- | ------------------------------------- |
| Skill 可注册 | 新增 Skill 不需要改 Controller 代码           |
| Skill 可绑定 | Meeting Template 能声明 Stage 使用哪些 Skill |
| Skill 可调用 | Controller 能按 Stage 调用 Skill          |
| Skill 可替代 | 主 Skill 失败后能 fallback                 |
| Skill 可追踪 | 最终结果能追溯到 Skill call log               |
| Skill 可复用 | 同一个 Skill 能被至少 3 种 Meeting Type 使用    |
| Skill 可降级 | 缺少输入时能 partial 输出，不破坏流程               |
| Skill 可校验 | 输出不符合 schema 时被拦截                     |

---

# 17. 完整版本设计

完整版本应包含：

## 17.1 高级配置

* Skill Pack
* Skill Graph
* Skill Version Pinning
* Skill Compatibility Matrix
* Meeting Type Adapter
* Stage Capability DSL
* Required Level Policy
* Cost / Latency Policy
* Safety Policy Binding
* User Visibility Policy

## 17.2 多会议类型适配

* `brainstorm_skill_pack`
* `decision_skill_pack`
* `review_skill_pack`
* `red_team_skill_pack`
* `plot_simulation_skill_pack`
* `historical_roleplay_skill_pack`
* `sandbox_skill_pack`
* `campaign_evaluation_skill_pack`
* `novel_character_simulation_skill_pack`

## 17.3 复杂策略

* 基于上下文选择 Skill
* 基于风险启用额外监督 Skill
* 基于用户严格度切换 Skill 组合
* 基于 Stage 质量动态插入 repair Skill
* 基于 partial 状态调整后续 Skill

## 17.4 监督能力

* 输出合规检查
* 可见性检查
* 证据检查
* 幻觉风险检查
* 认知边界检查
* 安全策略检查
* 状态写入冲突检查

## 17.5 自动纠偏能力

* Output Repair Skill
* Context Repackaging Skill
* Fallback Skill Selection
* Stage Repair Request
* Degraded Output Explanation
* Missing Input Soft Handling

## 17.6 可解释性

每个重要输出都能回答：

```text
使用了哪个 Skill？
为什么选择它？
输入是什么摘要？
输出是否通过校验？
是否发生 fallback？
是否发生 degraded？
该 Skill 对最终结果产生了什么影响？
```

## 17.7 可回放

* 固定 Skill 版本
* 固定输入摘要
* 固定 State refs
* 固定 Template version
* 固定 policy version
* 记录 Skill call sequence

## 17.8 可观测性

指标：

* Skill 成功率
* Skill fallback 率
* Skill degraded 率
* 平均耗时
* Stage 内 Skill 调用数量
* 每类 Meeting Type 的 Skill 使用频率
* 输出校验失败率
* 安全拦截次数

## 17.9 可扩展性

支持：

* 新 Skill 注册
* 新 Meeting Type Skill Pack
* 新实现类型
* 新 Policy
* 新 Schema
* 新 Supervisor Skill
* 新 Tool Adapter

---

# 18. 配置示例

下面示例展示 **Meeting Type Template 如何引用 Skill体系设计模块**。

```yaml
meeting_type_template:
  template_id: "brainstorm.default.v1"
  type: "brainstorm"
  name: "通用头脑风暴会议"
  version: "1.0.0"

  modules:
    skill_system_module:
      enabled: true

      skill_pack_refs:
        - "common.intake.v1"
        - "common.context.v1"
        - "brainstorm.ideation.v1"
        - "common.evaluation.v1"
        - "common.output.v1"

      policies:
        resolver_policy:
          selection_strategy: "stage_capability_tag_first"
          fallback_strategy: "ordered_alternative"
          conflict_strategy: "stage_over_template"

        invocation_policy:
          max_skill_calls_per_stage: 30
          timeout_ms: 30000
          allow_parallel_invocation: true

        degraded_policy:
          allow_optional_skill_failure: true
          required_skill_failure_behavior: "stage_partial"
          expose_partial_warning_to_user: true

        visibility_policy:
          participant_agent_skill_visibility: "explicit_allowlist"
          service_agent_skill_visibility: "stage_bound"
          expose_skill_trace_to_user: false

      global_required_skills:
        - skill_id: "context_packaging.v1"
          required_level: "system_required"
        - skill_id: "state_patch_generation.v1"
          required_level: "system_required"
        - skill_id: "structured_summary.v1"
          required_level: "system_required"

      stage_skill_bindings:
        - stage_id: "stage_01_intake"
          stage_name: "输入理解"
          capability_tags:
            - "request.parsing"
            - "goal.extraction"
            - "constraint.extraction"
            - "missing_info.detection"
          required_skills:
            - skill_id: "problem_framing.v1"
              required_level: "template_required"
            - skill_id: "goal_clarification.v1"
              required_level: "conditional"
            - skill_id: "constraint_extraction.v1"
              required_level: "template_required"
          optional_skills:
            - skill_id: "domain_classification.v1"

        - stage_id: "stage_02_planning"
          stage_name: "会议规划"
          capability_tags:
            - "meeting.recommendation"
            - "stage.planning"
          required_skills:
            - skill_id: "meeting_type_matching.v1"
              required_level: "template_required"
            - skill_id: "stage_planning.v1"
              required_level: "template_required"

        - stage_id: "stage_03_divergence"
          stage_name: "创意发散"
          capability_tags:
            - "idea.divergence"
            - "idea.method.scamper"
            - "idea.method.analogy"
          required_skills:
            - skill_id: "divergent_thinking.v1"
              required_level: "template_required"
          optional_skills:
            - skill_id: "scamper.v1"
            - skill_id: "analogy_thinking.v1"
            - skill_id: "perspective_switching.v1"

        - stage_id: "stage_04_structuring"
          stage_name: "创意整理"
          capability_tags:
            - "idea.deduplication"
            - "idea.clustering"
          required_skills:
            - skill_id: "idea_deduplication.v1"
              required_level: "template_required"
            - skill_id: "idea_clustering.v1"
              required_level: "template_required"

        - stage_id: "stage_05_evaluation"
          stage_name: "创意评价"
          capability_tags:
            - "idea.scoring"
            - "risk.evaluation"
            - "feasibility.evaluation"
          required_skills:
            - skill_id: "idea_scoring.v1"
              required_level: "template_required"
            - skill_id: "feasibility_evaluation.v1"
              required_level: "conditional"
            - skill_id: "risk_evaluation.v1"
              required_level: "conditional"

        - stage_id: "stage_06_convergence"
          stage_name: "收敛决策"
          capability_tags:
            - "convergence.decision"
            - "dissent.preservation"
          required_skills:
            - skill_id: "convergence_decision.v1"
              required_level: "template_required"
            - skill_id: "dissent_preservation.v1"
              required_level: "optional"

        - stage_id: "stage_07_output"
          stage_name: "最终输出"
          capability_tags:
            - "output.structuring"
            - "trace.composition"
          required_skills:
            - skill_id: "output_structuring.v1"
              required_level: "template_required"
            - skill_id: "meeting_summary.v1"
              required_level: "template_required"
            - skill_id: "trace_composition.v1"
              required_level: "optional"

      fallback_map:
        divergent_thinking.v1:
          - "simple_idea_generation.v1"
        idea_scoring.v1:
          - "simple_ranking.v1"
        risk_evaluation.v1:
          - "risk_checklist.v1"
        output_structuring.v1:
          - "structured_summary.v1"

      user_visible_behavior:
        show_partial_warning: true
        show_skill_names: false
        show_reasoning_summary: true
        show_debug_trace: false
```

---

# 19. 工程落地建议

## 19.1 组件形态

建议设计为：

```text
Runtime Component + Service + Registry + Plugin Adapter
```

不建议设计成单个 Agent。

推荐拆分：

| 组件                     | 说明                                  |
| ---------------------- | ----------------------------------- |
| SkillRegistry          | 管理 Skill Spec                       |
| SkillResolver          | 根据上下文选择 Skill                       |
| SkillBindingManager    | 管理 Template / Stage / Agent 绑定      |
| SkillInvocationRuntime | 执行 Skill 调用                         |
| SkillValidator         | 输入输出校验                              |
| SkillPolicyEngine      | 执行权限、降级、fallback、可见性规则              |
| SkillTraceLogger       | 记录审计日志                              |
| SkillAdapter           | 对接 Prompt / Function / Tool / Chain |

## 19.2 是否需要独立 API

需要。

建议 API：

```text
POST /skills/resolve
POST /skills/invoke
POST /skills/validate
POST /skills/bind
GET  /skills/{skill_id}
GET  /skills/registry
GET  /skills/traces/{trace_id}
```

## 19.3 是否需要异步执行

需要支持，但 MVP 可同步。

适合异步的 Skill：

* Memory retrieval
* Evidence selection
* Risk assessment
* Multi-agent output evaluation
* Report generation
* Large idea deduplication
* Simulation consequence evaluation

## 19.4 是否需要事件驱动

需要。

Skill 模块天然适合事件驱动：

```text
StageStarted → Resolve Stage Skills
AgentMessageReceived → Extract / Check / Patch
StageCompleted → Summary / Validation
SkillFailed → Fallback / Degrade
UserIntervention → Rebind Skills
```

## 19.5 是否需要持久化

需要分层持久化：

| 数据                        | 是否持久化 |
| ------------------------- | ----: |
| Skill Spec                |     是 |
| Skill Version             |     是 |
| Skill Binding             |     是 |
| Skill Call Summary        |     是 |
| Full Skill Input          |   默认否 |
| Full Skill Output         |    条件 |
| Error Log                 |     是 |
| Trace                     |     是 |
| Temporary Context Package |     否 |

## 19.6 是否需要日志

必须需要。

日志最少包括：

* skill_id
* version
* caller
* meeting_id
* stage_id
* input_summary
* output_summary
* validation_status
* fallback_status
* degraded_status
* latency
* error_type

## 19.7 是否需要可视化调试

完整版本需要。

可视化内容：

* Stage → Skill Graph
* Skill Call Timeline
* Fallback Chain
* Degraded Reason
* Skill Output Validation
* State Patch Flow
* Memory Patch Flow
* Final Output Trace

## 19.8 是否适合配置化

非常适合。

建议所有会议类型通过配置引用 Skill，而不是硬编码：

```text
Meeting Type Template
  → Stage
    → capability_tags
      → Skill Resolver
        → Skill Binding
          → Skill Invocation
```

## 19.9 和其他模块依赖关系

| 依赖模块                   | 依赖方向                               |
| ---------------------- | ---------------------------------- |
| Meeting Controller     | 双向：Controller 调用 Skill，Skill 返回结果  |
| Meeting Type Template  | Skill 读取模板配置                       |
| Stage Runtime          | Skill 读取 Stage capability          |
| Message System         | Skill 读取 Message 并输出 Skill Message |
| Event Queue            | Skill 监听和发出事件                      |
| State Management Agent | Skill 提交 state_patch               |
| Memory System          | Skill 读取 memory，提交 memory_patch    |
| Output Generator       | Output Skill 为其提供结构化片段             |
| Policy Engine          | Skill 选择、降级、安全受其约束                 |

---

# 20. 最终总结

```text
Skill体系设计 模块的本质是：把 Multi-Agent Meeting System 中分散在 Agent、Stage、Prompt、Tool、Policy 里的能力统一抽象为可注册、可选择、可绑定、可调用、可校验、可追踪的标准能力单元。

它解决的核心问题是：让不同会议类型能够复用同一套能力体系，同时又能根据会议类型、Stage、Agent、上下文和安全策略进行差异化适配。

它最重要的输入是：Meeting Type Template、Stage capability tags、Meeting / Stage State、Agent Message、Memory refs、Skill Policy。

它最重要的输出是：resolved_skills、skill_outputs、state_patch_proposals、memory_patch_proposals、skill_trace、fallback / degraded 结果。

它和 Controller 的关系是：Controller 是调度者和最终裁决者；Skill 模块是能力解析和能力执行服务，向 Controller 返回可执行结果和流程建议。

它和 Memory / State 的关系是：Skill 模块可以读取 State / Memory 构造输入，可以生成 state_patch / memory_patch，但不直接修改业务 State 或长期 Memory。

MVP 应该先实现：Skill Registry、Skill Spec、Stage Skill Binding、Skill Resolver、Skill Invocation、Schema Validation、Fallback、Skill Call Log。

后续可以扩展：Skill Graph、多版本管理、动态 Skill 选择、监督 Skill 自动插入、安全策略治理、可解释追踪、回放系统、可视化调试和跨会议类型 Skill Pack。
```
