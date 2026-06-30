下面是聚合后的通用模块设计文档。我先把你资料里的冲突和重复统一掉，再给出完整设计。

# Multi-Agent Meeting System：最终输出格式模块设计文档

## 0. 先统一几个概念问题

你提供的资料中有几个重复和不一致点，需要先统一，否则工程实现会变成多个会议类型各自硬编码输出。

| 问题                           | 原始表现                                                                              | 统一方案                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| 输出格式混用                       | 有的会议输出 YAML，有的输出 Markdown 报告                                                      | 内部统一为 Canonical Final Output Object，外部可渲染为 YAML / JSON / Markdown / UI Report |
| 根字段不一致                       | `final_decision_result`、`final_plot_deduction_result`、`final_simulation_report` 等 | 统一为 `final_output`，通过 `payload.type` 区分会议类型                                   |
| trace 命名不一致                  | `decision_trace`、`meeting_trace`、`turn_trace`                                     | 统一为 `execution_trace`，根据会议类型挂载 stage / turn / event trace                     |
| memory_commit 混在用户报告里        | 有些报告直接展示 Memory Commit                                                            | 拆分为用户可见摘要和系统内部 `memory_commit_plan`                                           |
| Output Generator 和最终输出格式边界不清 | 有些格式像“生成器职责”                                                                      | 本模块定义契约、规则、schema、校验与适配；Output Generator 负责具体文案生成和渲染                          |
| 监督结果字段不一致                    | `consistency_report`、`supervision_summary`、`risk_report`                          | 统一为 `quality_and_supervision`，各类型可扩展子字段                                       |
| 会议类型差异过大                     | 决策、剧情、沙盒、红队输出结构差异大                                                                | 采用“通用外壳 + 类型化 payload + 渲染模板”的三层结构                                            |

最终统一口径：

```text
最终输出格式模块不是“写报告的 Agent”，而是 Multi-Agent Meeting System 中定义、选择、校验、归一化、渲染和交付最终结果结构的 Output Contract 模块。
```

---

## 1. 模块一句话定义

```text
最终输出格式 模块是一个用于将多阶段、多 Agent、多事件产生的会议结果规范化为可解释、可审计、可渲染、可写入记忆的最终输出契约的通用服务模块，它负责定义最终输出结构、选择会议类型对应的输出 schema、校验字段完整性、区分用户可见内容与系统内部内容，并生成给 Output Generator、Controller、Memory 和用户使用的标准 Final Output Package。
```

---

## 2. 模块在系统中的位置

最终输出格式模块主要位于：

| 层级                 | 是否属于  | 说明                                                                 |
| ------------------ | ----- | ------------------------------------------------------------------ |
| Meeting 管理层        | 部分属于  | 它依赖 Meeting Type、Meeting Goal、Meeting Instance 状态来决定最终输出结构         |
| Runtime 控制层        | 部分属于  | Controller 在 Final Stage 或 Stage 完成后调用它进行输出契约生成与校验                 |
| Agent 服务层          | 不直接属于 | 它不是具体 Agent，但可以被 Output Synthesizer、Supervisor、Memory Committer 调用 |
| 监督 / 评估层           | 部分属于  | 它消费监督结果，但不替代 Supervisor 判断质量                                       |
| Memory / Context 层 | 部分属于  | 它生成 memory_commit_plan，但不直接写长期 Memory                              |
| Output / Report 层  | 核心属于  | 它是最终输出结构、渲染模板和输出契约的核心模块                                            |
| 配置 / 策略层           | 核心属于  | 它通过 Meeting Type Template 配置不同会议类型的输出 schema、必填字段、渲染样式和校验规则        |

### 2.1 和系统对象的关系

| 对象                     | 关系                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用本模块选择 final schema、生成 final output contract、校验输出完整性，并根据结果决定完成、降级或补充             |
| Meeting Type Template  | Template 中声明该会议类型使用哪个 final output schema、字段规则、渲染模板、memory commit 规则                         |
| Meeting Instance       | 提供 meeting_id、goal、meeting_type、运行状态、最终输出状态、partial/degraded 标记                              |
| Stage                  | 每个 Stage 的 Stage Output 是最终输出的主要原料                                                           |
| Turn                   | Turn Output 可进入 trace、reasoning、simulation path、conflict evolution 等字段                       |
| Participant Agent      | 其 Message / Opinion / Action / Decision Contribution 作为最终输出的证据来源，但 Participant Agent 不决定最终格式 |
| Service Agent          | Supervisor、Evaluator、Consensus Builder、Risk Analyzer 等输出被纳入 final output 的风险、共识、分歧、监督字段      |
| Message System         | 提供结构化消息流、agent 发言、系统消息、warning、event summary，供最终输出引用                                         |
| Event Queue            | 触发 final_output_requested、final_output_validation_failed、memory_commit_requested 等事件         |
| Memory System          | 接收本模块生成的 memory_commit_plan，并决定是否长期写入                                                        |
| State Management Agent | 负责将 final_output_state_patch、memory_commit_state_patch 等正式写入 State                           |
| Output Generator       | 根据本模块生成的 Final Output Contract 和 payload，生成 Markdown / YAML / JSON / UI 报告                   |

---

## 3. 为什么需要这个模块

### 3.1 产品角度

没有最终输出格式模块，会出现以下问题：

| 问题         | 表现                              | 后果                     |
| ---------- | ------------------------------- | ---------------------- |
| 会议结果不可控    | 每次输出结构不同                        | 用户无法稳定阅读、比较、复盘         |
| Agent 输出发散 | 各 Agent 自己写结论                   | 最终报告混乱、重复、互相矛盾         |
| 决策不可追踪     | 看不到结论来自哪个 Stage、哪个证据、哪个分歧       | 用户无法信任最终结论             |
| 信息无法复用     | 结果没有结构化 memory_commit           | 后续会议无法继承经验、风险、偏好、未解决问题 |
| 上下文污染      | 内部调试、Agent 原始推理、无效 Action 暴露给用户 | 降低产品可信度，增加安全和体验风险      |
| 多会议类型难复用   | 决策、红队、剧情、沙盒各写一套报告逻辑             | 产品越做越碎片化               |
| 结果解释不足     | 只有结论，没有依据、取舍、风险、假设、置信度          | 无法支持复杂决策、评审、推演         |
| 降级状态不可见    | partial/degraded 没有统一标记         | 用户误以为不完整结果是完整结果        |

### 3.2 工程角度

该模块必须独立模块化，原因如下：

| 工程诉求              | 模块化价值                                                              |
| ----------------- | ------------------------------------------------------------------ |
| 降低 Controller 复杂度 | Controller 只负责调用，不需要硬编码每种会议的报告结构                                   |
| 避免逻辑散落            | 输出 schema、校验规则、渲染模板集中管理                                            |
| 支持配置化             | Meeting Type Template 可声明不同 final output schema                    |
| 支持多会议类型复用         | 通用外壳复用，类型 payload 扩展                                               |
| 支持状态隔离            | 用户可见结果、内部调试、memory commit、trace 分离                                 |
| 支持日志与回放           | 每个 final output 可追踪到 stage_output、message、event、supervision_result |
| 支持后续扩展            | 新会议类型只需新增 schema adapter 和 render template                         |
| 支持质量校验            | 输出字段完整性、证据引用、风险披露、memory commit 可统一验证                              |

---

## 4. 模块核心职责

| 职责                 | 说明                                                              | 输入                                                       | 输出                                    | 触发时机                        |
| ------------------ | --------------------------------------------------------------- | -------------------------------------------------------- | ------------------------------------- | --------------------------- |
| 输出 Schema 选择       | 根据 meeting_type、goal、conclusion_level、final_stage_type 选择最终输出结构 | Meeting Type Template、Meeting Instance、Stage Plan        | `selected_schema_id`、`schema_version` | Meeting 创建后、Final Stage 开始前 |
| 输出契约生成             | 生成本次会议最终输出需要满足的字段、可见性、格式、校验规则                                   | Schema Config、Meeting State、Stage Output Rule            | `final_output_contract`               | Final Stage 启动时             |
| Stage Output 聚合    | 收集各阶段通过质量门禁的 Stage Output                                       | Stage State、Meeting State、Stage Output Index             | `output_source_bundle`                | Final Stage 执行前             |
| 类型化字段映射            | 将通用会议产物映射到决策、红队、剧情、沙盒等类型 payload                                | Stage Outputs、Service Agent Messages、Supervision Results | `typed_payload_draft`                 | 输出生成前                       |
| 证据与 trace 归一化      | 将 stage、turn、message、event、warning 组织成可审计 trace                 | Execution Log、Message Index、Event Queue Snapshot         | `execution_trace`                     | 输出生成前                       |
| 用户可见性过滤            | 移除内部字段、调试字段、无效 Action、隐藏 Task、私有上下文                             | Visibility Rule、Final Output Draft                       | `user_visible_output`                 | 输出渲染前                       |
| 完整性校验              | 检查必填字段、风险披露、假设、分歧、partial/degraded 标记                           | Final Output Draft、Schema Rules                          | `validation_result`                   | 输出返回 Controller 前           |
| 降级标记               | 当输入不足、Stage partial、Memory 失败、Agent 缺失时标记 degraded/partial      | Error State、Stage Status、Supervision Warnings            | `degraded_state`                      | 任意异常或 Final Stage 结束时       |
| Memory Commit 计划生成 | 从最终结果中提取可长期复用内容，但不直接写 Memory                                    | Final Output Payload、Memory Policy                       | `memory_commit_plan`                  | Final Output 校验通过后          |
| 渲染指令生成             | 告诉 Output Generator 应渲染为 Markdown、YAML、JSON 或 UI block          | Render Config、User Preference、Channel                    | `render_instruction`                  | 输出交付前                       |
| 输出版本记录             | 记录 schema 版本、生成时间、来源 stage、校验状态                                 | Final Output Metadata                                    | `final_output_version_record`         | Final Output 完成后            |

---

## 5. 模块不负责什么

该模块不负责：

1. 不负责决定会议流程如何推进。
   这是 Meeting Controller 和 Stage Runtime 的职责。

2. 不负责生成与会人员观点。
   Participant Agent 负责生成观点、行动、角色回应或评审意见。

3. 不负责判断内容质量是否合格。
   Supervisor / Checker / Evaluator 类 Service Agent 负责质量、风险、一致性检查；本模块只消费检查结果。

4. 不负责直接修改 State。
   本模块只能生成 `state_patch_request`，正式写入由 State Management Agent 执行。

5. 不负责直接写长期 Memory。
   本模块只生成 `memory_commit_plan`，Memory System 或 Memory Committer 决定写入。

6. 不负责补全缺失事实。
   如果信息不足，本模块只能标记 partial / degraded / need_more_info，不能伪造依据。

7. 不负责替代 Output Generator 写最终文案。
   它定义结构、字段、规则、渲染指令；Output Generator 负责具体报告表达。

8. 不负责绕过 Controller 主动结束会议。
   它可以返回 `control_recommendation: complete / degraded_complete / require_repair`，最终决策由 Controller 执行。

---

## 6. 核心概念抽象

| 概念                       | 定义                        | 作用                                               | 是否入 State | 是否入 Memory           | 是否用户可见 |
| ------------------------ | ------------------------- | ------------------------------------------------ | --------- | -------------------- | ------ |
| Final Output Contract    | 本次最终输出必须满足的结构契约           | 约束最终报告字段、格式、可见性、校验规则                             | 是         | 否                    | 部分可见   |
| Canonical Final Output   | 统一内部最终输出对象                | 屏蔽不同会议类型格式差异                                     | 是         | 否                    | 否      |
| Typed Payload            | 会议类型专属结果结构                | 承载决策、剧情、红队、沙盒等差异化内容                              | 是         | 部分                   | 是      |
| Render Template          | 输出渲染模板                    | 将结构化对象转为 Markdown / YAML / UI                    | 否         | 否                    | 否      |
| Output Source Bundle     | 最终输出原料包                   | 聚合 Stage Output、Message、Event、Supervision Result | 临时        | 否                    | 否      |
| Execution Trace          | 阶段、回合、消息、事件、warning 的审计轨迹 | 支持复盘、解释、调试                                       | 是         | 可选摘要                 | 部分可见   |
| Evidence Ref             | 输出结论引用的证据索引               | 支持可解释性和可追踪性                                      | 是         | 可选                   | 部分可见   |
| Conclusion Level         | 结论强度                      | 表示 firm、conditional、pilot_first、need_more_info 等 | 是         | 是                    | 是      |
| Partial Flag             | 是否部分完成                    | 防止用户误解结果完整性                                      | 是         | 是                    | 是      |
| Degraded Flag            | 是否降级输出                    | 表示因异常或信息不足导致输出降级                                 | 是         | 是                    | 是      |
| Memory Commit Plan       | 需要写入长期记忆的候选内容             | 支持跨会议复用                                          | 是         | 是，由 Memory System 执行 | 通常不可见  |
| User Visible Report      | 用户可见最终报告                  | 产品交付结果                                           | 是         | 可选                   | 是      |
| Internal Debug Record    | 输出生成过程中的调试记录              | 日志、回放、排错                                         | 是 / Log   | 否                    | 否      |
| Schema Adapter           | 会议类型到通用输出结构的映射器           | 支持多会议类型扩展                                        | 否         | 否                    | 否      |
| Output Validation Result | 输出完整性与合规性校验结果             | 决定是否完成、返工、降级                                     | 是         | 否                    | 部分可见   |

---

## 7. 数据结构设计

### 7.1 Module Config

```yaml
final_output_format_module_config:
  module_name: "final_output_format"
  enabled: true

  default_schema:
    schema_id: "generic_meeting_final_output_v1"
    schema_version: "1.0.0"

  schema_selection_policy:
    required: true
    source_priority:
      - "meeting_type_template.output_schema"
      - "meeting_instance.override.output_schema"
      - "system_default.output_schema"
    fallback_schema_id: "generic_meeting_final_output_v1"

  render_policy:
    default_format: "markdown"
    supported_formats:
      - "markdown"
      - "yaml"
      - "json"
      - "ui_report"
    user_visible_format: "markdown"
    internal_format: "json"

  visibility_policy:
    hide_internal_task: true
    hide_raw_agent_reasoning: true
    hide_invalid_actions: true
    hide_private_context: true
    expose_trace_level: "summary" # none / summary / full
    expose_memory_commit: false

  validation_policy:
    strict_required_fields: true
    allow_partial_output: true
    allow_degraded_output: true
    require_confidence: true
    require_risk_disclosure: true
    require_trace_summary: true
    require_memory_commit_plan: true

  degraded_policy:
    on_missing_required_stage_output: "partial"
    on_schema_validation_failed: "repair_or_degraded"
    on_memory_failure: "continue_without_memory_commit"
    on_supervision_blocking_error: "block_or_require_controller_decision"

  memory_commit_policy:
    enabled: true
    commit_mode: "plan_only"
    allowed_commit_types:
      - "reusable_conclusion"
      - "decision_state_update"
      - "risk_pattern"
      - "open_question"
      - "user_preference"
      - "world_state_update"
      - "character_state_ref"
      - "simulation_continuation_context"

  trace_policy:
    include_stage_trace: true
    include_turn_trace: true
    include_warning_trace: true
    include_event_trace: false
    max_trace_items_user_visible: 10

  rules:
    - rule_id: "require_partial_flag"
      rule_type: "validation"
      condition:
        any_stage_status_in:
          - "partial"
          - "degraded"
      action:
        set_field:
          path: "final_output.meta.partial"
          value: true

    - rule_id: "hide_memory_commit_from_user"
      rule_type: "visibility"
      condition:
        output_channel: "user"
      action:
        remove_path:
          - "final_output.system.memory_commit_plan"
```

字段来源说明：

| 字段                        | 来源                               |
| ------------------------- | -------------------------------- |
| `module_name`             | 系统生成                             |
| `enabled`                 | Template / System Config         |
| `default_schema`          | 系统配置                             |
| `schema_selection_policy` | 系统配置，可被 Meeting Type Template 覆盖 |
| `render_policy`           | 用户偏好 + Template + 系统默认           |
| `visibility_policy`       | 系统安全策略                           |
| `validation_policy`       | 系统策略 + Template                  |
| `degraded_policy`         | 系统策略                             |
| `memory_commit_policy`    | Memory System 策略                 |
| `trace_policy`            | 系统配置                             |
| `rules`                   | 系统默认 + Meeting Type Template 扩展  |

---

### 7.2 Module State

```yaml
final_output_format_module_state:
  meeting_id: "meeting_123"
  current_schema:
    schema_id: "decision_final_output_v1"
    schema_version: "1.0.0"
    selected_by: "meeting_type_template"
    selected_at_stage: "final_decision_stage"

  contract_status:
    status: "active" # pending / active / validated / failed / degraded
    required_fields_resolved: true
    missing_required_fields:
      - field_path: "payload.selected_decision.confidence"
        reason: "stage_output_missing_confidence"

  source_bundle_status:
    collected_stage_outputs:
      - stage_id: "stage_001"
        output_ref: "stage_output_001"
        status: "accepted"
    missing_stage_outputs: []
    ignored_sources:
      - source_ref: "message_991"
        reason: "not_visible_to_final_output"

  validation_status:
    is_valid: true
    errors: []
    warnings:
      - warning_id: "WARN_TRACE_LIMITED"
        message: "Only summary trace exposed to user"

  render_status:
    selected_format: "markdown"
    render_template_id: "decision_markdown_report_v1"
    user_visible_output_ready: true

  degraded_state:
    partial: false
    degraded: false
    degraded_reasons: []

  memory_commit_status:
    plan_generated: true
    committed: false
    commit_ref: null

  final_output_refs:
    canonical_output_ref: "final_output_canonical_123"
    user_visible_output_ref: "final_output_user_123"
    internal_debug_ref: "final_output_debug_123"
```

---

### 7.3 Module Input

```yaml
final_output_module_input:
  request_id: "req_final_output_001"
  meeting_id: "meeting_123"
  trigger:
    trigger_type: "final_stage_completed"
    source: "meeting_controller"
    stage_id: "stage_final"

  meeting_context:
    meeting_type: "decision_meeting"
    meeting_goal: "选择是否推进某个产品方案"
    conclusion_requirement: "decision_result"
    user_output_preference:
      format: "markdown"
      detail_level: "standard"

  runtime_context:
    current_stage_id: "stage_final"
    stage_outputs:
      - stage_id: "stage_001"
        output_ref: "stage_output_001"
      - stage_id: "stage_002"
        output_ref: "stage_output_002"
    turn_outputs:
      - turn_id: "turn_001"
        output_ref: "turn_output_001"
    supervision_results:
      - check_id: "risk_check_001"
        result_ref: "supervision_result_001"

  state_context:
    meeting_state_ref: "meeting_state_123"
    stage_state_refs:
      - "stage_state_001"
      - "stage_state_002"
    domain_state_refs:
      - "decision_state_001"

  memory_context:
    retrieved_memory_refs:
      - "memory_ref_001"
    memory_policy_ref: "memory_policy_default"

  config_context:
    meeting_type_template_ref: "template_decision_v1"
    output_schema_override: null
```

---

### 7.4 Module Output

```yaml
final_output_module_output:
  request_id: "req_final_output_001"
  meeting_id: "meeting_123"
  status: "success" # success / partial / degraded / failed / require_repair

  selected_schema:
    schema_id: "decision_final_output_v1"
    schema_version: "1.0.0"

  final_output_contract_ref: "contract_001"

  canonical_final_output_ref: "final_output_canonical_123"

  user_visible_output:
    format: "markdown"
    output_ref: "final_output_user_123"

  controller_result:
    recommendation: "complete_meeting"
    reason: "final output validated"
    blocking_errors: []
    warnings:
      - "trace exposed in summary mode only"

  state_patch_request:
    patch_type: "final_output_state_update"
    target: "meeting_state.final_output"
    patch_ref: "state_patch_final_output_001"

  memory_commit_plan:
    enabled: true
    plan_ref: "memory_commit_plan_001"
    requires_memory_system_execution: true

  events_to_emit:
    - event_type: "final_output_generated"
      payload_ref: "final_output_canonical_123"
    - event_type: "memory_commit_requested"
      payload_ref: "memory_commit_plan_001"
```

---

### 7.5 Module Event

```yaml
final_output_module_event:
  event_id: "event_final_output_001"
  event_type: "final_output_requested"
  source: "meeting_controller"
  meeting_id: "meeting_123"
  stage_id: "stage_final"
  priority: "high"
  payload:
    reason: "final_stage_completed"
    required_output_format: "markdown"
  visibility: "system_internal"
  created_at: "2026-06-29T12:00:00+08:00"
```

核心事件类型：

| Event Type                        | 含义                      |
| --------------------------------- | ----------------------- |
| `final_output_contract_requested` | 请求生成最终输出契约              |
| `final_output_requested`          | 请求生成最终输出                |
| `final_output_validation_failed`  | 最终输出校验失败                |
| `final_output_degraded`           | 最终输出降级                  |
| `final_output_generated`          | 最终输出已生成                 |
| `final_output_render_requested`   | 请求渲染为用户格式               |
| `memory_commit_requested`         | 请求 Memory System 执行记忆写入 |
| `final_output_repair_requested`   | 请求 Controller 安排补充或修复   |

---

### 7.6 Module Message

```yaml
final_output_module_message:
  message_id: "msg_final_output_001"
  message_type: "service_result"
  source_module: "final_output_format_module"
  target: "meeting_controller"
  meeting_id: "meeting_123"
  visibility: "system_internal"
  payload:
    result_type: "final_output_validation_result"
    status: "success"
    schema_id: "decision_final_output_v1"
    warnings:
      - "some risks unresolved but disclosed"
    control_recommendation: "complete_meeting"
```

---

### 7.7 Module Result

```yaml
final_output_result:
  meta:
    meeting_id: "meeting_123"
    meeting_type: "decision_meeting"
    schema_id: "decision_final_output_v1"
    schema_version: "1.0.0"
    generated_by: "final_output_format_module"
    generated_at: "2026-06-29T12:00:00+08:00"
    conclusion_level: "conditional"
    confidence: 0.78
    partial: false
    degraded: false
    visibility: "user_visible"

  summary:
    title: "最终决策结果"
    one_sentence_result: "建议以 Conditional Go 方式推进。"

  payload:
    type: "decision"
    selected_option:
      option_id: "option_a"
      option_name: "轻量 MVP"
      reason: "风险可控且能验证核心假设"
    rejected_options: []
    evaluation_summary: {}
    risks: []
    assumptions: []
    action_items: []

  quality_and_supervision:
    validation_status: "passed"
    warnings: []
    blocking_errors: []

  execution_trace:
    trace_level: "summary"
    stages:
      - stage_id: "stage_001"
        stage_name: "criteria_generation"
        output_summary: "生成了 5 个评价标准"
        warnings: []

  system:
    memory_commit_plan_ref: "memory_commit_plan_001"
    internal_debug_ref: "debug_001"
```

---

### 7.8 Module Error / Degraded State

```yaml
final_output_error_state:
  error_id: "final_output_error_001"
  meeting_id: "meeting_123"
  severity: "medium" # low / medium / high / blocking
  error_type: "missing_required_field"
  field_path: "payload.risk_report.major_risks"
  reason: "risk analysis stage did not produce accepted output"

  handling:
    action: "mark_partial"
    controller_recommendation: "degraded_complete"
    user_visible_notice: "部分风险信息缺失，结果已标记为 partial"
    retry_allowed: false

  state_effect:
    partial: true
    degraded: true
    should_interrupt_meeting: false

  log:
    write_debug_log: true
    write_user_visible_warning: true
```

---

## 8. 输入与输出设计

### 8.1 输入

| 输入来源                | 输入内容                                                                                    | 用途                                         |
| ------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------ |
| 用户输入                | 输出偏好、报告语言、详细程度、是否需要 YAML / Markdown                                                     | 决定渲染格式，不决定内部 schema                        |
| Meeting Template 输入 | output_schema_id、required_sections、render_template、visibility_rule、memory_commit_policy | 选择并约束最终输出结构                                |
| Meeting Instance 输入 | meeting_id、meeting_type、goal、status、partial/degraded 标记                                 | 生成最终输出 meta                                |
| Stage 输入            | Stage Output、Stage Status、Stage Warnings、Completion Result                              | 填充主要 payload 和 trace                       |
| Agent Message 输入    | 观点、结论、行动、证据、异议、建议                                                                       | 作为 key_points、decisions、risks、evidence 的来源 |
| Memory 输入           | 历史偏好、复用标准、旧风险模式、已有状态                                                                    | 用于解释与 memory_commit_plan 生成                |
| State 输入            | Meeting State、Stage State、Turn State、Domain State、Supervision State                     | 判断输出完整性和上下文一致性                             |
| Event 输入            | final_output_requested、repair_requested、memory_commit_requested                         | 触发最终输出流程                                   |

### 8.2 输出

| 输出对象               | 输出内容                                                                               | 可见性  |
| ------------------ | ---------------------------------------------------------------------------------- | ---- |
| 给 Controller       | validation_result、control_recommendation、events_to_emit、state_patch_request        | 系统内部 |
| 给 Stage            | final_output_contract、required_output_fields、missing_field_notice                  | 系统内部 |
| 给 Agent            | 通常不直接输出；必要时提供输出约束说明给 Output Synthesizer                                            | 系统内部 |
| 给 Memory           | memory_commit_plan、commit_candidates、commit_policy_result                          | 系统内部 |
| 给 Output Generator | canonical_final_output、render_instruction、visibility_filtered_payload              | 系统内部 |
| 给用户                | Markdown / YAML / UI Report、partial/degraded notice、trace summary                  | 用户可见 |
| 仅系统内部              | debug record、raw source bundle、hidden task、invalid action log、private context refs | 不可见  |

---

## 9. 运行流程设计

### Step 1：接收最终输出请求

触发条件：

```text
Final Stage completed
或 Controller 判断 Meeting 已达到完成条件
或用户请求导出当前会议结果
```

处理逻辑：

1. 接收 `final_output_requested` event。
2. 获取 meeting_id、meeting_type、current_stage_id。
3. 读取 Meeting Type Template 中的 output schema 配置。
4. 判断是否允许 partial / degraded 输出。

产物：

```yaml
final_output_request_context:
  meeting_id:
  meeting_type:
  trigger_reason:
  output_schema_candidate:
```

异常处理：

| 情况                         | 处理                               |
| -------------------------- | -------------------------------- |
| 缺少 meeting_type            | 使用 generic schema，并标记 degraded   |
| 缺少 final stage             | 允许导出 snapshot report，但标记 partial |
| Template 未声明 output schema | 使用系统 fallback schema             |

---

### Step 2：解析当前 Meeting / Stage 状态

处理逻辑：

1. 读取 Meeting State。
2. 收集 Stage State。
3. 收集 accepted Stage Output。
4. 收集 Turn Output。
5. 收集 Supervision Result。
6. 过滤无效 Action、隐藏 Task、不可见 Message。

产物：

```yaml
output_source_bundle:
  accepted_stage_outputs:
  accepted_turn_outputs:
  supervision_results:
  message_refs:
  warning_refs:
  excluded_sources:
```

失败 / partial / degraded：

| 情况                           | 处理                                 |
| ---------------------------- | ---------------------------------- |
| 某个必要 Stage Output 缺失         | 标记 partial                         |
| 某个 Stage degraded            | 继承 degraded                        |
| Supervision 有 blocking error | 返回 Controller 决策，不直接输出 firm result |

---

### Step 3：选择并生成 Final Output Contract

处理逻辑：

1. 根据 meeting_type 选择 schema adapter。
2. 根据 conclusion requirement 选择输出结构。
3. 根据用户偏好选择渲染格式。
4. 生成 required field list。
5. 生成 visibility rule。
6. 生成 memory commit rule。

产物：

```yaml
final_output_contract:
  schema_id:
  required_sections:
  optional_sections:
  visibility_rules:
  validation_rules:
  memory_commit_rules:
  render_template_id:
```

异常处理：

| 情况                       | 处理                                      |
| ------------------------ | --------------------------------------- |
| schema adapter 不存在       | fallback 到 generic meeting final output |
| 用户请求格式不支持                | 内部继续生成 canonical object，外部用默认 Markdown  |
| required section 与会议类型冲突 | Template 优先，系统记录 warning                |

---

### Step 4：生成 Canonical Final Output Draft

处理逻辑：

1. 生成统一 meta。
2. 填充 summary。
3. 填充 typed payload。
4. 填充 risks / assumptions / disagreements / action_items。
5. 填充 quality_and_supervision。
6. 填充 execution_trace。
7. 生成 memory_commit_plan。

产物：

```yaml
canonical_final_output_draft:
  meta:
  summary:
  payload:
  quality_and_supervision:
  execution_trace:
  system:
```

失败 / partial / degraded：

| 情况        | 处理                                    |
| --------- | ------------------------------------- |
| 缺少关键结论    | 返回 require_repair                     |
| 缺少风险分析    | 标记 partial，除非 Template 要求风险为 blocking |
| 缺少证据      | 降低 confidence，并写 warning              |
| 结论和监督结果冲突 | 返回 Controller，建议 require_review       |

---

### Step 5：校验最终输出

处理逻辑：

1. schema 校验。
2. required field 校验。
3. visibility 校验。
4. partial/degraded 标记校验。
5. risk disclosure 校验。
6. trace consistency 校验。
7. memory commit plan 校验。

产物：

```yaml
final_output_validation_result:
  is_valid:
  errors:
  warnings:
  missing_fields:
  repair_suggestions:
  controller_recommendation:
```

失败处理：

| 校验失败类型                | 处理                              |
| --------------------- | ------------------------------- |
| 非阻塞字段缺失               | 标记 partial                      |
| 阻塞字段缺失                | 返回 require_repair               |
| 用户不可见字段泄漏             | 强制过滤后重新校验                       |
| memory_commit_plan 缺失 | 可继续输出，但标记 memory_commit_skipped |

---

### Step 6：生成用户可见输出

处理逻辑：

1. 执行 visibility filter。
2. 选择 render template。
3. 生成 render instruction。
4. 调用 Output Generator 渲染。
5. 返回用户可见报告引用。

产物：

```yaml
user_visible_final_output:
  format:
  content_ref:
  partial_notice:
  degraded_notice:
```

失败 / partial / degraded：

| 情况            | 处理                  |
| ------------- | ------------------- |
| Markdown 渲染失败 | fallback 到 YAML     |
| YAML 渲染失败     | fallback 到 JSON     |
| UI 渲染失败       | fallback 到 Markdown |

---

### Step 7：写入 State / Memory

处理逻辑：

1. 本模块生成 `state_patch_request`。
2. State Management Agent 正式写入 final_output_state。
3. 本模块生成 `memory_commit_plan`。
4. Memory System 执行或拒绝长期写入。
5. Controller 接收最终状态。

产物：

```yaml
state_patch_request:
  patch_type: "final_output_generated"

memory_commit_plan:
  commit_candidates:
  visibility:
  commit_policy:
```

失败处理：

| 情况          | 处理                                        |
| ----------- | ----------------------------------------- |
| State 写入失败  | 会议不应直接标记完成，返回 Controller                  |
| Memory 写入失败 | 输出仍可交付，标记 memory_commit_failed            |
| Patch 冲突    | State Management Agent 处理冲突，本模块记录 warning |

---

### Step 8：向 Controller 返回结果

返回结果：

```yaml
controller_result:
  recommendation: "complete_meeting"
  alternative:
    - "degraded_complete"
    - "require_repair"
    - "pause_for_user_input"
    - "terminate_with_error"
  final_output_ref:
  warnings:
  events_to_emit:
```

Controller 解释方式：

| recommendation         | Controller 行为    |
| ---------------------- | ---------------- |
| `complete_meeting`     | 标记 Meeting 完成    |
| `degraded_complete`    | 标记 Meeting 降级完成  |
| `require_repair`       | 触发补充 Stage 或修复流程 |
| `pause_for_user_input` | 请求用户补充材料         |
| `terminate_with_error` | 终止会议并记录失败摘要      |

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                       | 需要增强的能力                                                       | 典型输入                                                 | 典型输出                                                  |
| ------ | -------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------------------- | ----------------------------------------------------- |
| 创意推进   | 将创意池、筛选结果、组合方案、推荐方向整理为 final creative output | idea clustering、novelty scoring、feasibility summary           | idea_pool、selected_ideas、evaluation_results          | 创意摘要、Top 方案、拒绝创意、扩展方向、下一步行动                           |
| 方案评审   | 输出结构化评审报告，包含 Go / No-Go、问题、风险、建议             | review lens mapping、issue/risk table、conditional gate         | proposal_summary、review_lens、risk_result             | 方案评审报告、问题清单、风险清单、修改建议                                 |
| 红队挑战会议 | 输出红队挑战报告，突出攻击面、失败路径、高优先级风险                   | threat modeling、risk prioritization、safety visibility         | target_model、threat_model、risk_findings              | 风险等级、P0/P1 风险、防御建议、Go/No-Go                           |
| 剧情推演   | 输出剧情路线、因果链、人物动机链、一致性报告                       | causal chain、timeline consistency、cognitive boundary mapping  | plot_state、character_state_refs、candidate_paths      | selected_plot_path、key_events、next_hooks              |
| 决策会议   | 输出最终决策结果、取舍、假设、共识、行动项                        | decision matrix、tradeoff summary、assumption validation        | options、criteria、scores、risks、consensus              | selected_decision、rejected_options、review_plan        |
| 历史人物扮演 | 输出角色互动结果、史实一致性、时代认知边界、后续演绎钩子                 | historical consistency、anachronism filter、persona state refs  | historical_context、role_messages、timeline_anchor     | 互动摘要、人物立场、史实警告、后续场景                                   |
| 沙盒推演   | 输出多回合模拟报告、参与方结果、资源变化、冲突演化                    | turn trace、resource consistency、actor outcome mapping         | turn_outputs、actor_states、world_state_changes        | final_simulation_report、event_timeline、actor_outcomes |
| 头脑风暴   | 输出观点池、聚类、筛选、共识、可执行创意                         | divergence/convergence tracking、idea deduplication            | raw_ideas、clusters、selection_criteria                | idea clusters、selected ideas、action items             |
| 小说人物模拟 | 输出人物行为、认知边界、状态变化、后续行为可能性                     | character state versioning、motivation chain、consistency judge | character_snapshot、scene_context、behavior_candidates | likely_action、state_updates、consistency_report        |
| 宣发方案评价 | 输出传播方案评估、品牌一致性、目标用户匹配、风险与优化建议                | campaign lens、brand consistency、audience fit、compliance risk  | campaign_plan、target_audience、brand_rules            | 宣发评价报告、优化建议、风险清单、投放建议                                 |

---

## 11. 需要的 Skill 设计

| Skill                             | 作用                            | 输入                                   | 输出                       | 适用场景        | 可复用性 |
| --------------------------------- | ----------------------------- | ------------------------------------ | ------------------------ | ----------- | ---- |
| Schema Selection Skill            | 根据会议类型选择最终输出 schema           | meeting_type、template、goal           | schema_id、schema_version | 所有会议        | 高    |
| Output Contract Builder Skill     | 生成最终输出字段契约                    | schema_config、stage_output_rule      | final_output_contract    | 所有会议        | 高    |
| Stage Output Aggregation Skill    | 聚合 Stage Output / Turn Output | stage_state、turn_state               | output_source_bundle     | 所有会议        | 高    |
| Typed Payload Mapping Skill       | 将通用结果映射到类型化 payload           | source_bundle、schema_adapter         | typed_payload            | 多会议类型       | 高    |
| Evidence Trace Skill              | 生成证据和阶段轨迹                     | message_refs、stage_outputs、events    | execution_trace          | 决策、评审、红队、推演 | 高    |
| Visibility Filtering Skill        | 过滤内部信息                        | final_output_draft、visibility_policy | user_visible_payload     | 所有会议        | 高    |
| Output Validation Skill           | 校验必填字段和结构合法性                  | final_output_draft、schema_rules      | validation_result        | 所有会议        | 高    |
| Degraded Marking Skill            | 识别 partial / degraded         | stage_status、error_state             | degraded_state           | 所有会议        | 高    |
| Memory Commit Planning Skill      | 提取可长期复用内容                     | final_payload、memory_policy          | memory_commit_plan       | 所有会议        | 高    |
| Render Instruction Skill          | 生成渲染指令                        | output_format、template               | render_instruction       | 所有会议        | 高    |
| Decision Report Adapter Skill     | 适配决策会议输出                      | options、criteria、scores              | decision_payload         | 决策会议        | 中    |
| Review Report Adapter Skill       | 适配方案评审输出                      | proposal、issues、risks                | review_payload           | 方案评审        | 中    |
| Red Team Report Adapter Skill     | 适配红队挑战输出                      | threat_model、risk_findings           | red_team_payload         | 红队挑战        | 中    |
| Plot Deduction Adapter Skill      | 适配剧情推演输出                      | plot_state、events、consistency        | plot_payload             | 剧情 / 小说     | 中    |
| Simulation Report Adapter Skill   | 适配沙盒推演输出                      | turns、actors、world_state             | simulation_payload       | 沙盒推演        | 中    |
| Campaign Evaluation Adapter Skill | 适配宣发评价输出                      | campaign、brand、audience、risks        | campaign_payload         | 宣发评价        | 中    |

不适用场景：

| Skill                        | 不适用                      |
| ---------------------------- | ------------------------ |
| Typed Payload Mapping Skill  | 不应用于生成新内容，只能映射已有结果       |
| Evidence Trace Skill         | 不应用于暴露隐藏 CoT 或私有上下文      |
| Memory Commit Planning Skill | 不应直接写 Memory             |
| Output Validation Skill      | 不应替代 Supervisor 做内容真实性判断 |

---

## 12. Policy / Rule 设计

### 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "trigger_on_final_stage_completed"
    condition:
      event_type: "stage_completed"
      stage_role: "final"
    action:
      emit_event: "final_output_requested"

  - rule_id: "trigger_on_user_export_request"
    condition:
      event_type: "user_requested_export"
    action:
      emit_event: "snapshot_output_requested"
```

### 12.2 选择规则

```yaml
schema_selection_rules:
  priority:
    - "meeting_type_template.output_schema"
    - "meeting_instance.output_schema_override"
    - "system_default.generic_schema"

  fallback:
    schema_id: "generic_meeting_final_output_v1"
    mark_degraded: true
```

### 12.3 优先级规则

```yaml
field_priority_rules:
  highest_priority:
    - "final_conclusion"
    - "partial_degraded_status"
    - "major_risks"
    - "blocking_errors"
    - "action_items"

  normal_priority:
    - "trace_summary"
    - "minority_opinions"
    - "next_hooks"

  internal_only:
    - "raw_message_refs"
    - "debug_log_refs"
    - "memory_commit_plan"
```

### 12.4 冲突处理规则

```yaml
conflict_rules:
  - conflict_type: "conclusion_vs_supervision"
    handling: "return_to_controller"
    controller_recommendation: "require_review"

  - conflict_type: "selected_option_vs_score_matrix"
    handling: "mark_warning_and_require_reason"
    required_field: "tradeoff_explanation"

  - conflict_type: "memory_commit_visibility_conflict"
    handling: "hide_from_user_output"
```

### 12.5 降级规则

```yaml
degraded_rules:
  - condition:
      missing_required_stage_output: true
    action:
      set_partial: true
      add_warning: "Required stage output missing"

  - condition:
      supervision_blocking_error: true
    action:
      controller_recommendation: "require_repair"

  - condition:
      memory_commit_failed: true
    action:
      continue_output: true
      add_warning: "Memory commit skipped"
```

### 12.6 完成判断规则

```yaml
completion_rules:
  - rule_id: "complete_if_valid"
    condition:
      validation_status: "passed"
      blocking_errors: []
    action:
      controller_recommendation: "complete_meeting"

  - rule_id: "degraded_complete_if_non_blocking"
    condition:
      validation_status: "passed_with_warnings"
      blocking_errors: []
      degraded: true
    action:
      controller_recommendation: "degraded_complete"

  - rule_id: "repair_if_blocking"
    condition:
      blocking_errors_not_empty: true
    action:
      controller_recommendation: "require_repair"
```

### 12.7 可见性规则

```yaml
visibility_rules:
  user_visible:
    include:
      - "meta.meeting_type"
      - "meta.conclusion_level"
      - "summary"
      - "payload"
      - "quality_and_supervision.user_visible_warnings"
      - "execution_trace.summary"
    exclude:
      - "system"
      - "raw_agent_reasoning"
      - "hidden_task"
      - "invalid_actions"
      - "private_context_refs"
      - "memory_commit_plan"

  system_internal:
    include_all: true
```

### 12.8 写入 Memory 规则

```yaml
memory_commit_rules:
  commit_allowed:
    - "reusable_conclusion"
    - "validated_decision"
    - "accepted_risk_pattern"
    - "open_question"
    - "state_update_ref"
    - "continuation_context"

  commit_forbidden:
    - "raw_agent_message"
    - "invalid_action"
    - "hidden_task"
    - "unverified_private_inference"
    - "temporary_debug_log"

  commit_requires_validation:
    - "user_preference"
    - "long_term_project_state"
    - "character_state_update"
    - "world_state_update"
```

### 12.9 写入 State 规则

```yaml
state_write_rules:
  module_can_write_directly: false
  module_can_generate_patch_request: true
  state_writer: "state_management_agent"

  allowed_patch_targets:
    - "meeting_state.final_output"
    - "meeting_state.final_status"
    - "meeting_state.degraded_state"
    - "stage_state.final_output_refs"
    - "supervision_state.output_validation"
```

### 12.10 用户干预规则

```yaml
user_intervention_rules:
  - intervention_type: "change_output_format"
    allowed_after_meeting_completed: true
    effect: "rerender_only"

  - intervention_type: "change_final_conclusion"
    allowed_after_meeting_completed: false
    effect: "requires_new_stage_or_manual_override"

  - intervention_type: "request_more_detail"
    allowed_after_meeting_completed: true
    effect: "expand_render_from_existing_canonical_output"

  - intervention_type: "add_missing_input"
    allowed_after_partial_output: true
    effect: "controller_may_resume_or_create_followup_meeting"
```

---

## 13. 和 Controller 的协作方式

### 13.1 Controller 什么时候调用它

Controller 在以下时机调用：

1. Meeting 创建后：预生成 final output contract。
2. 每个 Stage 完成后：可更新输出可用性状态。
3. Final Stage 开始前：生成最终输出契约。
4. Final Stage 完成后：生成 canonical final output。
5. 用户请求导出时：生成 snapshot output。
6. 输出校验失败时：请求 repair / degraded decision。
7. Meeting 结束前：生成 final output state patch 和 memory commit plan。

### 13.2 Controller 给它什么输入

```yaml
controller_to_final_output_module:
  meeting_instance:
  meeting_type_template:
  stage_plan:
  accepted_stage_outputs:
  supervision_results:
  message_index:
  event_summary:
  state_refs:
  memory_refs:
  user_output_preference:
```

### 13.3 它返回什么结果

```yaml
final_output_module_to_controller:
  status:
  selected_schema:
  final_output_contract:
  validation_result:
  canonical_output_ref:
  user_visible_output_ref:
  state_patch_request:
  memory_commit_plan:
  control_recommendation:
  events_to_emit:
```

### 13.4 Controller 如何解释它的结果

| 模块返回                          | Controller 行为    |
| ----------------------------- | ---------------- |
| `success + complete_meeting`  | 结束会议             |
| `success + degraded_complete` | 降级结束会议           |
| `require_repair`              | 调用修复 Stage 或补充检查 |
| `pause_for_user_input`        | 暂停并请求用户输入        |
| `failed`                      | 终止会议并生成失败摘要      |

### 13.5 它是否能主动触发 Event

可以生成 `events_to_emit`，但通常由 Controller 或 Event Dispatcher 实际入队。

允许事件：

```yaml
allowed_events:
  - "final_output_generated"
  - "final_output_validation_failed"
  - "memory_commit_requested"
  - "final_output_repair_requested"
  - "final_output_degraded"
```

### 13.6 它是否能修改 State

不能直接修改 State。
它只能生成：

```yaml
state_patch_request:
  target:
  operation:
  value:
  reason:
```

正式写入由 State Management Agent 执行。

### 13.7 它是否能影响 Stage 流程

可以间接影响：

| 情况       | 影响方式                                          |
| -------- | --------------------------------------------- |
| 输出字段缺失   | 建议 Controller 补充 Stage                        |
| 监督阻塞错误   | 建议 Controller 暂停或返工                           |
| 输出可降级    | 建议 Controller degraded complete               |
| 用户请求更多细节 | 建议 Controller rerender 或展开已有 canonical output |

### 13.8 它是否能终止 / 暂停 / 降级会议

不能直接终止、暂停或降级会议。
它只能向 Controller 返回建议：

```yaml
control_recommendation:
  - "complete_meeting"
  - "degraded_complete"
  - "require_repair"
  - "pause_for_user_input"
  - "terminate_with_error"
```

最终动作由 Controller 执行。

---

## 14. 和 Memory / State 的关系

### 14.1 需要读取哪些 State

| State             | 用途                                                               |
| ----------------- | ---------------------------------------------------------------- |
| Meeting State     | 读取 meeting_type、goal、current_stage、final_status、partial/degraded |
| Stage State       | 读取各 Stage Output、Stage Status、Stage Warnings                     |
| Turn State        | 读取 Turn Output、turn_trace、convergence result                     |
| Domain State      | 读取决策状态、剧情状态、角色状态、世界状态、风险状态等                                      |
| Supervision State | 读取质量检查、一致性检查、风险检查结果                                              |
| Output State      | 读取已有输出版本、渲染状态、导出历史                                               |

### 14.2 需要写哪些 State

本模块不直接写 State，只生成 patch request：

| State Target                           | 写入内容                                    |
| -------------------------------------- | --------------------------------------- |
| `meeting_state.final_output_ref`       | 最终输出引用                                  |
| `meeting_state.final_status`           | completed / degraded_completed / failed |
| `meeting_state.partial`                | 是否部分完成                                  |
| `meeting_state.degraded`               | 是否降级                                    |
| `stage_state.final_output_source_refs` | 最终输出引用了哪些 Stage Output                  |
| `supervision_state.output_validation`  | 输出校验结果                                  |
| `output_state.render_versions`         | 输出渲染版本                                  |

### 14.3 需要读取哪些 Memory

| Memory           | 用途                            |
| ---------------- | ----------------------------- |
| 用户输出偏好           | 决定详细程度、语言、格式偏好                |
| 复用评审标准           | 决策、评审、宣发评价时复用 lens / criteria |
| 历史风险模式           | 红队、方案评审、决策会议复用风险              |
| 世界 / 剧情 / 角色长期状态 | 剧情推演、历史人物、小说人物模拟使用            |
| 历史决策记录           | 决策会议复盘和一致性检查                  |

### 14.4 需要写哪些 Memory

本模块只生成 `memory_commit_plan`，可包含：

| Commit 类型                       | 示例         |
| ------------------------------- | ---------- |
| reusable_conclusion             | 可复用结论      |
| decision_state_update           | 已选择方案、决策状态 |
| risk_state_update               | 长期风险、已接受风险 |
| open_question_update            | 未解决问题      |
| review_criteria_update          | 复用评审标准     |
| world_state_update              | 世界状态变化     |
| character_state_ref             | 人物状态引用     |
| simulation_continuation_context | 下一轮推演上下文   |

### 14.5 临时上下文

以下只在输出生成期间存在：

1. `output_source_bundle`
2. `typed_payload_draft`
3. `render_instruction`
4. `validation_working_copy`
5. `visibility_filtered_payload`

### 14.6 长期保存内容

适合长期保存：

1. 最终结论摘要
2. 被确认的决策
3. 已验证风险模式
4. 未解决问题
5. 后续行动项
6. 可复用评价标准
7. 剧情 / 世界 / 角色状态引用
8. 沙盒推演继续上下文

### 14.7 只作为调试记录

不应进入长期 Memory：

1. 原始 Agent 消息全文
2. 隐藏 Task
3. 无效 Action
4. 私有上下文包
5. 输出修复中间草稿
6. Schema 校验内部栈
7. 被过滤的不可见字段

### 14.8 可以暴露给用户

可以暴露：

1. 最终摘要
2. 结论强度
3. 置信度
4. 风险和不确定性
5. 关键依据
6. 主要分歧
7. 后续行动
8. 阶段轨迹摘要
9. partial / degraded 标记

不应暴露：

1. hidden task
2. raw internal reasoning
3. private memory refs
4. invalid action log
5. internal debug record
6. system prompt / controller policy

---

## 15. 失败、异常和降级机制

| 异常情况        | 处理方式                                                          |                 是否中断会议 | 是否标记 partial | 是否写入日志 |
| ----------- | ------------------------------------------------------------- | ---------------------: | -----------: | -----: |
| 输入缺失        | 使用 fallback schema；缺关键输入则标记 partial；缺核心结论则 require_repair     |                 视字段重要性 |            是 |      是 |
| 输出不合规       | 执行 schema validation；可修复则返回 repair；不可修复则 degraded output      |                阻塞字段会中断 |           可能 |      是 |
| 状态冲突        | 返回 Controller，由 State Management Agent 解决冲突                   |                     可能 |           可能 |      是 |
| Agent 无响应   | 不直接处理 Agent 调用；如果其 Stage Output 缺失，则标记 partial                |                      否 |            是 |      是 |
| Memory 检索失败 | 继续生成输出，但 memory_context 标记缺失                                  |                      否 |           可选 |      是 |
| 规则冲突        | 按 Template > Instance Override > System Default 优先级解决         |                      否 |           可能 |      是 |
| 超时          | 输出 snapshot 或 degraded final output                           | 否，除非 Final Output 无法生成 |            是 |      是 |
| 监督阻塞错误      | 不生成 firm result，返回 Controller require_review / require_repair |                      是 |           可能 |      是 |
| 渲染失败        | fallback：UI → Markdown → YAML → JSON                          |                      否 |            否 |      是 |
| Memory 写入失败 | 用户输出仍可交付，memory_commit_failed 写入状态                            |                      否 |            否 |      是 |
| Trace 缺失    | 输出仍可生成，但可解释性降级                                                |                      否 |            是 |      是 |
| 可见性过滤失败     | 阻止用户输出，重新过滤或失败终止                                              |                      是 |            否 |      是 |

---

## 16. MVP 版本设计

### 16.1 最小可用能力

MVP 只实现以下能力：

1. 根据 Meeting Type Template 选择 final output schema。
2. 聚合已通过的 Stage Output。
3. 生成统一 `canonical_final_output`。
4. 支持 Markdown 输出。
5. 支持 partial / degraded 标记。
6. 支持基础 schema validation。
7. 支持 trace summary。
8. 支持 memory_commit_plan，但不实际写长期 Memory。
9. 支持 State Patch Request，由 State Management Agent 写入。
10. 支持 3 类基础 payload：

    * generic meeting result
    * decision result
    * review / risk result

### 16.2 MVP 不做哪些高级能力

MVP 暂不做：

1. 多渲染模板复杂切换。
2. UI 可视化报告。
3. 全量 trace 回放。
4. 自动补充 Stage。
5. 多 Supervisor 并行校验。
6. 复杂 evidence graph。
7. 输出多版本 diff。
8. 自动 Memory Commit。
9. 用户自定义 schema 编辑器。
10. 动态学习用户输出偏好。

### 16.3 最少需要哪些配置

```yaml
minimum_config:
  enabled: true
  default_schema_id: "generic_meeting_final_output_v1"
  meeting_type_schema_map:
    decision_meeting: "decision_final_output_v1"
    review_meeting: "review_final_output_v1"
    red_team_meeting: "risk_final_output_v1"
  render_format: "markdown"
  allow_partial: true
  allow_degraded: true
  expose_trace_level: "summary"
```

### 16.4 最少需要哪些数据结构

1. `final_output_module_config`
2. `final_output_contract`
3. `canonical_final_output`
4. `validation_result`
5. `state_patch_request`
6. `memory_commit_plan`

### 16.5 最少需要接入哪些系统模块

| 模块                     | MVP 接入要求                  |
| ---------------------- | ------------------------- |
| Meeting Controller     | 必须                        |
| Stage Runtime          | 必须                        |
| State Management Agent | 必须                        |
| Output Generator       | 必须                        |
| Message System         | 读取 message summary 即可     |
| Memory System          | 可选，仅生成 plan               |
| Event Queue            | 可选，MVP 可由 Controller 直接调用 |
| Supervisor             | 可选，读取已有 warning 即可        |

### 16.6 如何验证 MVP 是否成功

| 验证项           | 成功标准                        |
| ------------- | --------------------------- |
| 多会议类型输出       | 至少 3 种会议类型可输出不同 payload     |
| 输出稳定性         | 同类会议输出字段稳定                  |
| 降级可见          | 输入缺失时用户能看到 partial/degraded |
| 可追踪性          | 最终结论能追踪到 Stage Output       |
| Controller 解耦 | Controller 不硬编码报告字段         |
| Memory 可扩展    | 能生成 memory_commit_plan      |
| 用户可读性         | Markdown 报告结构清晰             |

---

## 17. 完整版本设计

完整版本应支持：

### 17.1 高级配置

1. 每个 Meeting Type 独立 schema。
2. 每个 schema 支持版本管理。
3. 支持用户输出偏好。
4. 支持不同可见性层级。
5. 支持多种 render target：

   * Markdown
   * YAML
   * JSON
   * UI Report
   * API Response
   * Export File

### 17.2 多会议类型适配

完整版本需要内置 adapter：

1. `decision_output_adapter`
2. `review_output_adapter`
3. `red_team_output_adapter`
4. `plot_deduction_output_adapter`
5. `simulation_output_adapter`
6. `brainstorm_output_adapter`
7. `creative_expansion_output_adapter`
8. `historical_roleplay_output_adapter`
9. `novel_character_simulation_output_adapter`
10. `campaign_evaluation_output_adapter`

### 17.3 复杂策略

1. 字段优先级策略。
2. 冲突结论处理策略。
3. 证据不足降级策略。
4. 多版本输出策略。
5. 用户可见性策略。
6. Memory Commit 策略。
7. Trace 暴露策略。
8. Schema fallback 策略。

### 17.4 监督能力

完整版本应接入：

1. Schema Validator。
2. Visibility Validator。
3. Evidence Validator。
4. Trace Validator。
5. Risk Disclosure Validator。
6. Partial / Degraded Validator。
7. Memory Commit Validator。

### 17.5 自动纠偏能力

支持：

1. 自动补 required field placeholder。
2. 自动标记 need_more_info。
3. 自动降级 conclusion_level。
4. 自动隐藏不可见字段。
5. 自动生成 repair request。
6. 自动要求 Controller 补充 Stage。

### 17.6 可解释性

完整版本必须支持：

1. 每个核心结论绑定 evidence_ref。
2. 每个风险绑定 source_ref。
3. 每个 decision 绑定 tradeoff explanation。
4. 每个 action_item 绑定 dependency。
5. 每个 rejected option 绑定 rejected_reason。
6. 每个 partial/degraded 标记绑定 reason。

### 17.7 可回放

支持：

1. final output → stage output refs。
2. stage output → message refs。
3. message refs → agent refs。
4. supervision result → rule refs。
5. memory commit → final output refs。

### 17.8 可观测性

需要记录：

1. schema selection log。
2. validation log。
3. visibility filtering log。
4. render log。
5. degraded reason log。
6. memory commit plan log。
7. controller recommendation log。

### 17.9 可扩展性

新增会议类型时只需增加：

1. output schema。
2. schema adapter。
3. render template。
4. validation rules。
5. memory commit mapping。
6. visibility policy override。

---

## 18. 配置示例

下面是一个完整配置示例，体现 Meeting Type Template 如何引用最终输出格式模块。

```yaml
meeting_type_template:
  type: "decision_meeting"
  version: "1.0.0"
  display_name: "决策会议"

  goal_policy:
    require_explicit_goal: true
    final_stage_must_cover_goal: true

  stages:
    - stage_id: "problem_definition"
      stage_name: "决策问题定义"
      output_rule:
        required_fields:
          - "decision_question"
          - "constraints"
          - "success_criteria"

    - stage_id: "option_evaluation"
      stage_name: "候选方案评估"
      output_rule:
        required_fields:
          - "options"
          - "criteria"
          - "score_matrix"

    - stage_id: "risk_and_tradeoff"
      stage_name: "风险与取舍分析"
      output_rule:
        required_fields:
          - "major_risks"
          - "tradeoffs"
          - "assumptions"

    - stage_id: "final_decision"
      stage_name: "最终决策生成"
      stage_role: "final"
      output_rule:
        required_fields:
          - "selected_option"
          - "decision_reason"
          - "action_items"

  modules:
    final_output_format:
      enabled: true

      schema:
        schema_id: "decision_final_output_v1"
        schema_version: "1.0.0"
        canonical_root: "final_output"
        payload_type: "decision"

      required_sections:
        - "meta"
        - "summary"
        - "payload.selected_decision"
        - "payload.rejected_options"
        - "payload.evaluation_summary"
        - "payload.tradeoff_analysis"
        - "payload.risk_report"
        - "payload.assumption_report"
        - "payload.consensus"
        - "payload.action_items"
        - "payload.review_plan"
        - "quality_and_supervision"
        - "execution_trace"
        - "system.memory_commit_plan"

      optional_sections:
        - "payload.minority_opinions"
        - "payload.fallback_options"
        - "payload.metrics_to_watch"

      field_mapping:
        payload:
          selected_decision:
            from:
              - "stage_outputs.final_decision.selected_option"
              - "stage_outputs.final_decision.decision_reason"
          rejected_options:
            from:
              - "stage_outputs.option_evaluation.rejected_options"
          evaluation_summary:
            from:
              - "stage_outputs.option_evaluation.score_matrix"
              - "stage_outputs.option_evaluation.criteria"
          tradeoff_analysis:
            from:
              - "stage_outputs.risk_and_tradeoff.tradeoffs"
          risk_report:
            from:
              - "stage_outputs.risk_and_tradeoff.major_risks"
          consensus:
            from:
              - "stage_outputs.final_decision.consensus"
          action_items:
            from:
              - "stage_outputs.final_decision.action_items"

      validation_policy:
        strict_required_fields: true
        allow_partial_output: true
        allow_degraded_output: true
        require_confidence: true
        require_risk_disclosure: true
        require_assumption_report: true
        require_trace_summary: true

      conclusion_level_policy:
        allowed_values:
          - "firm"
          - "conditional"
          - "pilot_first"
          - "delayed"
          - "need_more_info"
        downgrade_rules:
          - condition:
              unresolved_blocking_risks: true
            set_conclusion_level: "conditional"
          - condition:
              missing_critical_assumptions: true
            set_conclusion_level: "need_more_info"

      visibility_policy:
        user_visible:
          include:
            - "meta"
            - "summary"
            - "payload"
            - "quality_and_supervision.user_visible_warnings"
            - "execution_trace.stages"
          exclude:
            - "system"
            - "raw_agent_reasoning"
            - "hidden_task"
            - "private_context_refs"
            - "invalid_actions"

      render_policy:
        default_format: "markdown"
        supported_formats:
          - "markdown"
          - "yaml"
          - "json"
        render_template_id: "decision_report_markdown_v1"
        trace_level: "summary"

      memory_commit_policy:
        enabled: true
        commit_mode: "plan_only"
        commit_candidates:
          - source: "payload.selected_decision"
            commit_type: "decision_state_update"
            require_validation: true
          - source: "payload.risk_report.major_risks"
            commit_type: "risk_state_update"
            require_validation: true
          - source: "payload.assumption_report.critical_assumptions"
            commit_type: "open_question_update"
            require_validation: false
          - source: "payload.evaluation_summary.criteria"
            commit_type: "reusable_criteria"
            require_validation: true

      degraded_policy:
        on_missing_required_field: "mark_partial"
        on_missing_selected_option: "require_repair"
        on_missing_risk_report: "degraded_complete"
        on_supervision_blocking_error: "require_controller_decision"
        on_render_failure: "fallback_to_yaml"

      events:
        emit_on_success:
          - "final_output_generated"
          - "memory_commit_requested"
        emit_on_validation_failed:
          - "final_output_validation_failed"
          - "final_output_repair_requested"

      state_patch:
        target: "meeting_state.final_output"
        writer: "state_management_agent"
        include:
          - "canonical_output_ref"
          - "user_visible_output_ref"
          - "validation_status"
          - "partial"
          - "degraded"
          - "memory_commit_plan_ref"
```

---

## 19. 工程落地建议

### 19.1 应该设计成什么

建议设计成：

```text
Runtime Component + Service + Plugin Adapter 组合
```

具体结构：

| 组件                          | 作用                                     |
| --------------------------- | -------------------------------------- |
| `FinalOutputFormatService`  | 核心服务，负责 schema 选择、contract 生成、校验、输出包生成 |
| `FinalOutputSchemaRegistry` | 管理所有 final output schema               |
| `FinalOutputAdapter`        | 每种会议类型一个 adapter                       |
| `FinalOutputValidator`      | 校验结构、必填字段、可见性、trace、memory_commit      |
| `FinalOutputRendererBridge` | 向 Output Generator 提供渲染指令              |
| `FinalOutputStateBridge`    | 生成 State Patch Request                 |
| `FinalOutputMemoryBridge`   | 生成 Memory Commit Plan                  |

### 19.2 是否需要独立 API

需要。

建议 API：

```text
POST /final-output/contract
POST /final-output/generate
POST /final-output/validate
POST /final-output/render
POST /final-output/memory-commit-plan
GET  /final-output/{meeting_id}
GET  /final-output/{meeting_id}/versions
```

### 19.3 是否需要异步执行

MVP 可以同步。
完整版本建议异步，尤其是：

1. 大型会议输出聚合。
2. 多版本渲染。
3. trace 构建。
4. memory commit plan 生成。
5. 可视化报告生成。

### 19.4 是否需要事件驱动

需要。
因为最终输出通常由 Stage 完成、用户导出、修复请求、Memory Commit 等事件触发。

建议事件：

```text
stage_completed
final_output_requested
final_output_generated
final_output_validation_failed
memory_commit_requested
meeting_completed
```

### 19.5 是否需要持久化

需要持久化：

1. selected schema。
2. final output contract。
3. canonical final output。
4. user visible output。
5. validation result。
6. memory commit plan。
7. output version。
8. degraded reason。

不需要长期持久化：

1. 临时 source bundle。
2. 中间草稿。
3. visibility filtering working copy。
4. render working copy。

### 19.6 是否需要日志

需要。

日志类型：

| 日志                            | 用途                  |
| ----------------------------- | ------------------- |
| schema_selection_log          | 解释为什么选这个 schema     |
| validation_log                | 调试输出缺失和结构错误         |
| visibility_filter_log         | 确保内部信息没有泄漏          |
| render_log                    | 调试渲染失败              |
| degraded_log                  | 解释 partial/degraded |
| memory_commit_plan_log        | 追踪长期记忆写入候选          |
| controller_recommendation_log | 解释为什么建议完成 / 降级 / 修复 |

### 19.7 是否需要可视化调试

完整版本需要。

建议调试视图：

1. Final Output Tree。
2. Field Source Mapping。
3. Missing Required Fields。
4. Visibility Filter Result。
5. Stage Output Coverage。
6. Trace Graph。
7. Memory Commit Candidates。
8. Degraded Reason Timeline。

### 19.8 是否适合配置化

非常适合配置化。

必须配置化的内容：

1. schema_id。
2. required sections。
3. optional sections。
4. field mapping。
5. validation policy。
6. visibility policy。
7. render template。
8. memory commit mapping。
9. degraded policy。
10. trace exposure level。

### 19.9 和其他模块的依赖关系

| 依赖模块                   | 依赖强度 | 原因                     |
| ---------------------- | ---- | ---------------------- |
| Meeting Controller     | 强依赖  | Controller 调用并解释结果     |
| Stage Runtime          | 强依赖  | Stage Output 是最终输出主要来源 |
| State Management Agent | 强依赖  | 最终输出状态必须写入 State       |
| Output Generator       | 强依赖  | 渲染用户可见报告               |
| Message System         | 中依赖  | 提供证据和 trace            |
| Event Queue            | 中依赖  | 事件驱动触发                 |
| Memory System          | 中依赖  | 执行 memory_commit_plan  |
| Supervisor System      | 中依赖  | 提供质量、风险、一致性结果          |
| Participant Agent      | 弱依赖  | 只读取其结构化 Message，不直接调用  |

---

## 20. 最终总结

```text
最终输出格式 模块的本质是：把多阶段、多 Agent、多事件产生的会议过程结果，统一转换成可校验、可解释、可渲染、可追踪、可写入记忆的 Final Output Contract。

它解决的核心问题是：不同会议类型输出结构不一致、最终结论不可追踪、Agent 输出发散、用户可见内容和系统内部内容混杂、Memory 写入缺少标准入口。

它最重要的输入是：Meeting Type Template、Meeting Instance、Stage Output、Turn Output、Supervision Result、Message Index、State Context、Memory Context 和用户输出偏好。

它最重要的输出是：Canonical Final Output、User Visible Report、Validation Result、State Patch Request、Memory Commit Plan 和 Controller Recommendation。

它和 Controller 的关系是：Controller 调用它生成和校验最终输出；它不直接推进流程，只返回完成、降级、修复、暂停或失败建议。

它和 Memory / State 的关系是：它读取 State 和 Memory 作为输出依据，生成 State Patch Request 和 Memory Commit Plan，但不直接写 State，也不直接写长期 Memory。

MVP 应该先实现：schema 选择、Stage Output 聚合、canonical final output、Markdown 渲染、partial/degraded 标记、基础校验、trace summary、memory_commit_plan。

后续可以扩展：多会议类型 adapter、多渲染格式、可视化调试、证据图谱、输出版本管理、复杂 visibility policy、自动修复建议、完整 trace 回放和自动 Memory Commit。
```
