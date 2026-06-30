已将“可扩展”和“总结”统一成一个工程模块：它不是普通的最终报告生成器，而是负责**沉淀共性、识别扩展点、生成复用建议、输出会议总结、支持模板演进**的系统级服务模块。

# 可扩展与总结 模块设计文档

## 0. 先指出并统一概念问题

你提供的资料中存在几个重复和边界容易混淆的地方，需要先统一。

第一，“最终总结”“最终输出”“Output Synthesizer”“Final Output Agent”“Final Decision Composer”在不同会议类型中反复出现，但它们不完全等价。统一后建议区分为：

```text
Output Generator：
  负责生成本次会议面向用户的最终业务结果。

可扩展与总结模块：
  负责从本次会议中提炼结构化摘要、能力复用点、模板扩展点、后续模块演进建议、MVP / 完整版差异。
```

第二，“可扩展”不是简单列出未来功能，而是要变成工程上的扩展机制，包括：

```text
extension_point
extension_slot
extension_capability
template_delta
skill_reuse_candidate
module_upgrade_plan
meeting_type_adaptation_profile
```

第三，“总结”不应该只做自然语言总结，而应分为：

```text
user_visible_summary：用户可见总结
engineering_summary：工程调试总结
state_summary：状态摘要
trace_summary：流程追踪摘要
memory_commit_summary：可长期沉淀摘要
extension_summary：扩展建议摘要
```

第四，该模块不能直接替代 Controller、Output Generator、Memory System、State Management Agent。它只能生成总结、扩展建议和结构化提交请求，真正的流程调度、状态写入、最终报告渲染仍由对应模块负责。

---

## 1. 模块一句话定义

```text
可扩展与总结 模块是一个用于在 Multi-Agent Meeting System 中提炼会议运行结果、归纳跨会议类型共性、识别扩展点、生成复用建议并形成结构化总结的通用服务模块，它负责把一次会议或一个会议模板沉淀为可追踪、可复用、可演进的系统资产。
```

它的核心不是“写总结”，而是：

```text
把一次 Meeting 的过程、结果、状态、质量、异常、复用价值和后续扩展空间，转化为结构化资产。
```

---

## 2. 模块在系统中的位置

该模块是一个横跨多层的通用服务模块，但主定位是：

```text
Output / Report 层
+ 配置 / 策略层
+ Memory / Context 层
+ Runtime 复盘层
```

它不是主调度器，不是具体 Agent，也不是监督器本身。

### 2.1 所属层级

| 层级                 |  是否属于 | 说明                                                  |
| ------------------ | ----: | --------------------------------------------------- |
| Meeting 管理层        |  部分属于 | 为 Meeting 结束、复盘、模板演进提供结构化结果                         |
| Runtime 控制层        |  部分属于 | 可在 Stage 完成、Meeting 完成、异常降级时被调用                     |
| Agent 服务层          |    属于 | 可以作为 Service Module / Service Agent 被 Controller 调用 |
| 监督 / 评估层           | 不直接属于 | 消费 Supervisor 结果，但不替代 Supervisor                    |
| Memory / Context 层 |  部分属于 | 生成 Memory Commit Proposal，但不直接写 Memory              |
| Output / Report 层  |  主要属于 | 生成总结、摘要、复用建议、扩展计划                                   |
| 配置 / 策略层           |  主要属于 | 管理扩展点、扩展策略、模板演进建议                                   |

### 2.2 和核心对象的关系

| 对象                     | 关系                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------ |
| Meeting Controller     | Controller 在 Stage 完成、Meeting 完成、异常降级、模板复盘时调用该模块                                           |
| Meeting Type Template  | 该模块读取模板的 extension_policy、summary_policy、memory_commit_policy，并可生成 template_delta_proposal |
| Meeting Instance       | 该模块读取本次会议的运行记录、状态摘要、阶段结果、异常记录                                                              |
| Stage                  | 每个 Stage 可产生 stage_summary_unit，供该模块聚合                                                     |
| Turn                   | Turn Mode 下可聚合 turn_summary、action_chain、conflict_chain、consensus_chain                    |
| Participant Agent      | 不直接控制参与者，只读取其输出摘要、观点、行动、候选结果                                                               |
| Service Agent          | 消费 Service Agent 的分析结果、监督结果、评分结果、风险结果                                                      |
| Message System         | 读取结构化 Message 摘要，不直接修改消息                                                                   |
| Event Queue            | 可发出 summary_requested、extension_found、memory_commit_requested 等事件                          |
| Memory System          | 生成 Memory Commit Proposal，由 Memory System 决定是否写入                                           |
| State Management Agent | 生成 State Update Request，由 State Management Agent 执行写入                                      |
| Output Generator       | 向 Output Generator 提供 summary_package、extension_appendix、trace_digest                      |

---

## 3. 为什么需要这个模块

### 3.1 产品角度

如果没有该模块，系统会出现以下问题：

| 问题         | 具体表现                                     |
| ---------- | ---------------------------------------- |
| 会议结果不可复用   | 每次会议只是一次性文本，不能沉淀成模板、经验、规则或能力             |
| 用户无法理解系统价值 | 用户只看到最终答案，看不到过程质量、约束、分歧、风险、降级原因          |
| 不同会议类型难以统一 | 决策会议、剧情推演、沙盒推演、头脑风暴各自输出结构不同，难以形成统一产品体验   |
| 扩展方向混乱     | 后续增加新 Stage、新 Skill、新 Supervisor 时缺少统一入口 |
| 会议不可复盘     | 无法解释为什么进入某个 Stage、为什么降级、为什么输出某个结论        |
| 上下文污染      | 推演结果、候选想法、暂定决策、原始事实如果不区分，会污染 Memory      |
| 会议质量无法长期提升 | 系统无法从历史会议中总结常见缺口、常用模板、常见异常和复用能力          |

### 3.2 工程角度

该模块应该独立模块化，原因是：

| 工程原因              | 说明                                                    |
| ----------------- | ----------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 只负责调度，不应该承担总结、复用、扩展规划                      |
| 避免逻辑散落            | 否则每个 Meeting Type 都会自己写一套总结和扩展逻辑                      |
| 支持配置化             | 不同会议类型可配置不同 summary_policy 和 extension_policy         |
| 支持多会议复用           | 决策、评审、推演、头脑风暴都能共享 Summary / Extension 能力              |
| 支持状态隔离            | 明确哪些内容进 Stage State、Meeting State、Memory、Debug Log    |
| 支持回放调试            | 通过 trace_digest 和 stage_summary_units 支持可观测性          |
| 支持模板演进            | 通过 template_delta_proposal 逐步优化 Meeting Type Template |
| 支持插件化             | 新的扩展策略、总结格式、复盘方法可以作为 Skill 注册                         |

---

## 4. 模块核心职责

| 职责           | 说明                                                       | 输入                                                           | 输出                      | 触发时机                      |
| ------------ | -------------------------------------------------------- | ------------------------------------------------------------ | ----------------------- | ------------------------- |
| Stage 摘要聚合   | 将每个 Stage 的输入、输出、质量、异常、状态变更汇总为 summary unit              | stage_state、stage_output、supervisor_report                   | stage_summary_unit      | 每个 Stage 完成后              |
| Meeting 总结生成 | 聚合所有 Stage Summary，生成会议级总结                               | meeting_state、stage_summary_units、final_output               | meeting_summary_package | Meeting 完成前               |
| Trace 摘要生成   | 生成可回放的轻量流程追踪，不保存完整冗余日志                                   | event_log、message_digest、state_diff_refs                     | trace_digest            | Meeting 完成、异常终止           |
| 扩展点识别        | 识别哪些地方需要新 Stage、新 Skill、新 Supervisor、新 Template 参数       | quality_report、degraded_state、user_intervention、template_gap | extension_point_list    | Stage 完成、Meeting 完成、质量不足时 |
| 复用能力提取       | 从本次会议中提炼可复用的 Skill、Rule、Prompt Pattern、Template Fragment | stage_outputs、agent_results、supervisor_reports               | reuse_candidate_list    | Meeting 完成后               |
| 模板演进建议       | 生成 Meeting Type Template 的可选改进建议                         | template、meeting_result、extension_points                     | template_delta_proposal | Meeting 复盘阶段              |
| Memory 提交建议  | 判断哪些总结、偏好、模板经验、结果摘要可长期保存                                 | memory_policy、summary_package、user_visible_result            | memory_commit_proposal  | Meeting 完成后               |
| 降级说明生成       | 对 partial / degraded / failed 状态生成可解释说明                  | error_state、missing_inputs、failed_rules                      | degraded_summary        | 出现异常、降级、部分完成时             |
| 用户可见总结生成     | 生成面向用户的简洁总结、限制说明、后续行动建议                                  | meeting_summary_package、visibility_policy                    | user_visible_summary    | 最终输出前                     |
| 工程调试总结生成     | 生成内部使用的调试摘要、耗时、失败点、规则冲突、Agent 异常                         | runtime_log、error_log、event_log                              | engineering_summary     | Debug 模式、后台观测             |

---

## 5. 模块不负责什么

```text
该模块不负责：
1. 不负责创建 Meeting，不替代 Meeting Controller。
2. 不负责决定当前 Stage 如何执行，不替代 Stage Runtime。
3. 不负责调度 Participant Agent 发言或行动。
4. 不负责生成具体与会人员 Agent 的人格、身份、知识边界。
5. 不负责直接判断内容质量，不替代 Judge / Supervisor 类模块。
6. 不负责直接写入 State，状态写入必须通过 State Management Agent。
7. 不负责直接写入 Memory，只生成 Memory Commit Proposal。
8. 不负责生成最终业务报告的完整正文，不替代 Output Generator。
9. 不负责决定是否采纳扩展建议，只向 Controller 或 Template Manager 提交建议。
10. 不负责安全、合规、事实一致性本身，只消费相关 Supervisor 的结果。
```

### 5.1 和 Meeting Controller 的边界

| Meeting Controller | 可扩展与总结模块        |
| ------------------ | --------------- |
| 负责调度会议运行           | 负责总结会议运行        |
| 决定 Stage 进入和退出     | 总结 Stage 结果与扩展点 |
| 解释 Event Queue     | 生成可追加 Event     |
| 决定是否降级 / 终止        | 生成降级说明和后续建议     |

### 5.2 和 Output Generator 的边界

| Output Generator  | 可扩展与总结模块                                |
| ----------------- | --------------------------------------- |
| 生成用户最终业务文档        | 提供 summary_package 和 extension_appendix |
| 负责语言表达和格式渲染       | 负责结构化总结数据                               |
| 输出决策报告、剧情结果、评审报告等 | 输出总结摘要、追踪摘要、扩展建议、复用建议                   |

### 5.3 和 Memory System 的边界

| Memory System | 可扩展与总结模块                              |
| ------------- | ------------------------------------- |
| 决定是否长期保存      | 生成可保存候选内容                             |
| 执行写入、索引、检索    | 标注 memory_scope、confidence、visibility |
| 管理长期记忆污染风险    | 标明事实、候选、推演、偏好、模板经验类型                  |

---

## 6. 核心概念抽象

| 概念                      | 定义                     | 作用                                         | 是否入 State |            是否入 Memory | 是否用户可见 |
| ----------------------- | ---------------------- | ------------------------------------------ | --------: | --------------------: | -----: |
| Summary Unit            | 单个 Stage / Turn 的结构化摘要 | 作为会议总结的最小单元                                |         是 |                    可选 |   部分可见 |
| Meeting Summary Package | 会议级总结包                 | 聚合阶段结果、状态、质量、结论                            |         是 |                    可选 |      是 |
| Trace Digest            | 轻量流程追踪摘要               | 支持回放、审计、调试                                 |         是 |                   通常否 |   内部为主 |
| Extension Point         | 发现的扩展点                 | 表示系统在哪些地方可增强                               |         是 |                    可选 |   可见部分 |
| Extension Slot          | 模板中预留的扩展插槽             | 支持新 Stage、Skill、Supervisor 接入              |         是 |              是，作为模板资产 |   内部为主 |
| Extension Capability    | 可扩展能力定义                | 描述某类能力如何接入系统                               |         是 |                     是 |   内部为主 |
| Reuse Candidate         | 可复用候选资产                | 从会议中提取 Skill、Rule、Prompt、Template Fragment |         是 |                    可选 |   内部为主 |
| Template Delta Proposal | 模板变更建议                 | 提议修改 Meeting Type Template                 |         是 |                    可选 |   内部为主 |
| Memory Commit Proposal  | 记忆提交建议                 | 标明哪些内容可进入长期记忆                              |         是 | 经 Memory System 确认后写入 |  通常不可见 |
| Degraded Summary        | 降级说明                   | 说明为何 partial、degraded、failed               |         是 |                    可选 |      是 |
| User Visible Summary    | 用户可见总结                 | 面向用户展示本次会议收获和限制                            |         是 |                    可选 |      是 |
| Engineering Summary     | 工程复盘摘要                 | 调试、观测、质量改进                                 |         是 |                   通常否 |      否 |
| Adaptation Profile      | 会议类型适配画像               | 描述不同会议类型如何使用该模块                            |         是 |                 是，模板级 |   内部为主 |

---

## 7. 数据结构设计

### 7.1 Module Config

```yaml
module_config:
  module_name: "extensibility_summary_module" # 必填，系统生成
  enabled: true                              # 必填，模板配置
  version: "1.0.0"                           # 必填，系统生成

  summary_policy:                            # 必填，模板配置
    stage_summary_enabled: true
    meeting_summary_enabled: true
    trace_digest_enabled: true
    user_visible_summary_enabled: true
    engineering_summary_enabled: false
    include_degraded_reason: true
    include_conflict_and_dissent: true
    include_risk_and_assumption: true
    include_state_diff_refs: true

  extension_policy:                          # 必填，模板配置
    detect_extension_points: true
    generate_template_delta_proposal: true
    generate_skill_reuse_candidates: true
    generate_roadmap_items: true
    allow_dynamic_stage_suggestion: false
    allow_runtime_extension_activation: false

  memory_commit_policy:                      # 必填，模板配置
    enabled: true
    require_user_confirmation: false
    commit_user_preferences: true
    commit_template_lessons: true
    commit_final_result_summary: true
    commit_raw_messages: false
    commit_candidate_outputs: false
    prevent_hypothesis_as_fact: true

  visibility_policy:                         # 必填，模板配置
    expose_user_summary: true
    expose_extension_suggestions: true
    expose_engineering_summary: false
    expose_trace_digest: false
    expose_degraded_reason: true

  rules:                                     # 可选，模板配置
    - rule_id: "summary_on_stage_completed"
      rule_type: "trigger_rule"
      condition:
        event_type: "stage_completed"
      action:
        generate: "stage_summary_unit"

    - rule_id: "detect_extension_on_quality_gap"
      rule_type: "extension_detection_rule"
      condition:
        quality_score_lt: 0.7
      action:
        create_extension_point: true
        extension_type: "quality_improvement"

  output_formats:                            # 可选，模板配置
    user_visible: "markdown"
    internal: "json"
    trace: "jsonl"
```

### 7.2 Module State

```yaml
module_state:
  module_state_id: "esm_state_001"            # 必填，系统生成
  meeting_id: "meeting_001"                   # 必填，系统生成
  meeting_type: "decision_meeting"            # 必填，系统生成
  status: "running"                           # running | completed | partial | degraded | failed

  stage_summary_units:                        # 系统生成
    - stage_id: "stage_001"
      stage_name: "problem_framing"
      summary_status: "completed"
      key_outputs:
        - "决策问题已定义"
      state_diff_refs:
        - "state_diff_001"
      quality_refs:
        - "quality_report_001"
      degraded_reasons: []

  meeting_summary_package_ref: null           # 系统生成
  trace_digest_ref: null                      # 系统生成
  extension_point_refs: []                    # 系统生成
  reuse_candidate_refs: []                    # 系统生成
  memory_commit_proposal_ref: null            # 系统生成

  degraded_state:                             # 系统生成
    is_degraded: false
    partial_reason: null
    missing_inputs: []
    failed_rules: []
    impacted_outputs: []

  runtime_metrics:                            # 系统生成，可选
    stage_count: 5
    completed_stage_count: 4
    failed_stage_count: 0
    partial_stage_count: 1
```

### 7.3 Module Input

```yaml
module_input:
  input_id: "esm_input_001"                   # 必填，系统生成
  trigger_event:                              # 必填，系统生成
    event_id: "event_001"
    event_type: "meeting_completed"
    source: "meeting_controller"

  meeting_context:                            # 必填，系统生成
    meeting_id: "meeting_001"
    meeting_type: "brainstorm"
    meeting_goal: "生成产品创意"
    current_stage_id: null
    status: "completed"

  template_context:                           # 必填，系统生成
    template_id: "template_brainstorm_v1"
    summary_policy_ref: "summary_policy_default"
    extension_policy_ref: "extension_policy_default"

  state_refs:                                 # 必填，系统生成
    meeting_state_ref: "meeting_state_001"
    stage_state_refs:
      - "stage_state_001"
      - "stage_state_002"
    final_output_ref: "final_output_001"

  runtime_refs:                               # 可选，系统生成
    event_log_ref: "event_log_001"
    message_digest_ref: "message_digest_001"
    supervisor_report_refs:
      - "supervisor_report_001"
    quality_report_refs:
      - "quality_report_001"

  user_options:                               # 可选，用户提供
    include_extension_suggestions: true
    summary_depth: "standard"
    expose_trace: false
```

### 7.4 Module Output

```yaml
module_output:
  output_id: "esm_output_001"                 # 必填，系统生成
  meeting_id: "meeting_001"                  # 必填，系统生成
  status: "completed"                        # completed | partial | degraded | failed

  user_visible_summary:                       # 可选，系统生成
    title: "本次会议总结"
    summary_text: "本次会议完成了创意理解、发散、收敛和输出。"
    key_takeaways:
      - "生成了 12 个候选创意"
      - "筛选出 3 个优先方案"
    limitations:
      - "缺少真实用户数据验证"
    next_actions:
      - "对 Top 3 创意做 MVP 验证"

  internal_summary:                           # 系统生成
    stage_count: 5
    completed_stage_count: 5
    partial_stage_count: 0
    key_state_diff_refs:
      - "state_diff_001"

  extension_summary:                          # 可选，系统生成
    extension_points:
      - extension_point_id: "ext_001"
        type: "new_skill_needed"
        reason: "当前缺少商业化评估 Skill"
        priority: "medium"

  memory_commit_proposal:                     # 可选，系统生成
    proposal_id: "mem_prop_001"
    items:
      - item_type: "template_lesson"
        content: "头脑风暴会议在收敛前需要去重聚类阶段"
        confidence: 0.86
        visibility: "internal"

  events_to_emit:                             # 系统生成
    - event_type: "memory_commit_requested"
      payload_ref: "mem_prop_001"

  errors: []                                  # 系统生成
```

### 7.5 Module Event

```yaml
module_event:
  event_id: "event_esm_001"
  event_type: "summary_generated"
  source_module: "extensibility_summary_module"
  target: "meeting_controller"
  meeting_id: "meeting_001"
  stage_id: null
  payload:
    summary_ref: "meeting_summary_package_001"
  visibility: "internal"
  created_at: "system_timestamp"
```

常见事件类型：

```yaml
event_types:
  - stage_summary_requested
  - stage_summary_generated
  - meeting_summary_requested
  - meeting_summary_generated
  - extension_point_detected
  - template_delta_proposed
  - memory_commit_requested
  - degraded_summary_generated
  - trace_digest_generated
  - summary_generation_failed
```

### 7.6 Module Message

```yaml
module_message:
  message_id: "msg_esm_001"
  message_type: "summary_service_message"
  sender: "extensibility_summary_module"
  receiver: "output_generator"
  meeting_id: "meeting_001"
  stage_id: null
  content:
    summary_package_ref: "summary_pkg_001"
    extension_appendix_ref: "extension_appendix_001"
  routing_rule: "controller_scope"
  visibility: "internal"
```

### 7.7 Module Result

```yaml
module_result:
  result_id: "esm_result_001"
  result_type: "meeting_summary_result"
  status: "completed"

  generated_artifacts:
    meeting_summary_package_ref: "summary_pkg_001"
    trace_digest_ref: "trace_digest_001"
    extension_point_refs:
      - "ext_001"
    memory_commit_proposal_ref: "mem_prop_001"

  controller_directives:
    should_continue: false
    should_emit_events: true
    should_update_state: true
    should_call_output_generator: true
    should_mark_partial: false

  state_update_request:
    target_state: "meeting_state"
    operation: "append_summary_refs"
    payload_refs:
      - "summary_pkg_001"

  confidence:
    summary_confidence: 0.92
    extension_confidence: 0.78
```

### 7.8 Module Error / Degraded State

```yaml
module_error:
  error_id: "esm_error_001"
  error_type: "missing_stage_summary"
  severity: "medium"
  message: "部分 Stage 缺少 summary unit"
  affected_outputs:
    - "trace_digest"
    - "meeting_summary_package"
  fallback_strategy: "generate_from_stage_output"
  mark_partial: true
  should_interrupt_meeting: false
```

---

## 8. 输入与输出设计

### 8.1 输入

| 输入来源                | 输入内容                                                       | 说明                      |
| ------------------- | ---------------------------------------------------------- | ----------------------- |
| 用户输入                | summary_depth、是否展示扩展建议、是否展示限制                              | 用户可控制展示深度，但不能修改内部 trace |
| Meeting Template 输入 | summary_policy、extension_policy、memory_commit_policy       | 决定模块行为                  |
| Meeting Instance 输入 | meeting_id、meeting_goal、meeting_type、运行状态                  | 决定总结范围                  |
| Stage 输入            | stage_output、stage_status、completion_result、quality_result | 生成 Stage Summary        |
| Agent Message 输入    | message_digest、claim、idea、action、option、risk 等结构化摘要        | 不直接使用完整原始聊天             |
| Memory 输入           | 历史模板经验、用户偏好、历史会议摘要                                         | 辅助扩展建议                  |
| State 输入            | meeting_state、stage_state、domain_state、output_state        | 主要事实来源                  |
| Event 输入            | stage_completed、meeting_completed、degraded、failed 等事件      | 决定何时触发                  |

### 8.2 输出

| 输出对象               | 输出内容                                                     | 说明                     |
| ------------------ | -------------------------------------------------------- | ---------------------- |
| 给 Controller       | module_result、events_to_emit、state_update_request        | Controller 解释并决定下一步    |
| 给 Stage            | stage_summary_unit、extension_warning                     | 可供后续 Stage 使用          |
| 给 Agent            | 一般不直接输出；必要时输出 summary_context_package                    | 避免污染 Agent 上下文         |
| 给 Memory           | memory_commit_proposal                                   | 由 Memory System 决定是否写入 |
| 给 Output Generator | summary_package、extension_appendix、degraded_summary      | 用于最终报告                 |
| 给用户                | user_visible_summary、limitations、next_actions、可选扩展建议     | 受 visibility_policy 控制 |
| 系统内部               | trace_digest、engineering_summary、template_delta_proposal | 调试、演进、观测使用             |

---

## 9. 运行流程设计

### Step 1：接收触发事件

触发条件：

```text
stage_completed
meeting_completed
meeting_degraded
meeting_failed
template_review_requested
memory_commit_requested
```

处理逻辑：

```text
Controller 将当前 Meeting / Stage / State / Event 摘要传入模块。
```

产物：

```text
module_input
```

失败 / 降级：

```text
如果缺少 meeting_id 或 template_id，直接返回 failed。
如果缺少部分 Stage Output，标记 partial，但不一定中断会议。
```

---

### Step 2：解析当前 Meeting / Stage 状态

处理逻辑：

```text
读取 Meeting State
读取 Stage State
读取已有 Stage Summary
读取 Supervisor Report
读取 Quality Report
读取 State Diff 引用
```

产物：

```text
summary_source_package
```

失败 / 降级：

```text
Memory 检索失败：不阻断总结，只标记 memory_unavailable。
Supervisor Report 缺失：总结仍生成，但质量说明标记 partial。
```

---

### Step 3：生成 Stage Summary Unit

触发条件：

```text
每个 Stage 完成后，或 Meeting 完成时发现 Stage Summary 缺失。
```

处理逻辑：

```text
提取 Stage 目标
提取 Stage 输入
提取 Stage 输出
提取关键结论
提取状态变更
提取风险、分歧、未解决问题
提取质量检查结果
```

产物：

```text
stage_summary_unit
```

失败 / 降级：

```text
如果 Stage 输出不合规，则用 fallback_summary_from_messages。
如果无法恢复，则标记该 Stage Summary 为 degraded。
```

---

### Step 4：生成 Meeting Summary Package

触发条件：

```text
Meeting 完成前、最终输出前、异常终止时。
```

处理逻辑：

```text
聚合所有 stage_summary_units
生成 meeting_level_takeaways
生成 decision / idea / plot / simulation / campaign 等领域摘要
生成 limitations
生成 unresolved_items
生成 next_actions
```

产物：

```text
meeting_summary_package
```

失败 / 降级：

```text
如果部分 Stage 缺失，则生成 partial meeting summary。
如果最后 Stage 未完成，则输出 incomplete_summary。
```

---

### Step 5：识别扩展点

触发条件：

```text
质量不足
规则反复失败
用户频繁干预
模板缺少适配字段
输出多次降级
Meeting 完成后的复盘阶段
```

处理逻辑：

```text
检查是否需要新 Skill
检查是否需要新 Supervisor
检查是否需要新 Stage
检查是否需要新 State 字段
检查是否需要更细粒度配置
检查是否可提炼为跨 Meeting Type 能力
```

产物：

```text
extension_point_list
reuse_candidate_list
template_delta_proposal
```

失败 / 降级：

```text
如果依据不足，则标记 low_confidence_extension，不自动进入模板。
```

---

### Step 6：生成 Memory Commit Proposal

触发条件：

```text
Meeting 完成后，且 memory_commit_policy.enabled = true。
```

处理逻辑：

```text
区分事实、推演、候选、偏好、模板经验
过滤 raw messages
过滤低置信内容
防止 hypothesis_as_fact
生成可提交 Memory 条目
```

产物：

```text
memory_commit_proposal
```

失败 / 降级：

```text
Memory 不可用时，保留 proposal_ref，但不执行 commit。
```

---

### Step 7：向 Controller 返回结果

处理逻辑：

```text
模块返回 module_result。
Controller 决定：
- 是否调用 Output Generator
- 是否触发 Memory Commit
- 是否更新 Meeting State
- 是否记录工程日志
- 是否采纳扩展建议
```

产物：

```text
controller_directives
events_to_emit
state_update_request
```

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                      | 需要增强的能力                                                | 典型输入                                                 | 典型输出                     |
| ------ | --------------------------- | ------------------------------------------------------ | ---------------------------------------------------- | ------------------------ |
| 创意推进   | 总结创意扩展路径、沉淀创意分类、识别缺失评估维度    | idea clustering、novelty summary、MVP roadmap extraction | creative_idea_pool、quality_report                    | 创意总结、Top 创意、可扩展商业化 Stage |
| 方案评审   | 总结评审结论、风险、修改建议和证据链          | evidence trace、review gap detection、decision log       | proposal_state、review_scores、risk_report             | 评审摘要、修改清单、缺失材料           |
| 红队挑战会议 | 总结风险链、攻击面、缓解措施，转为防御性表达      | risk prioritization、mitigation mapping、safe expression | threat_model、risk_state、mitigation_plan              | 红队报告摘要、防御改进路线            |
| 剧情推演   | 总结候选剧情、被采纳路线、状态差异、设定限制      | canon trace、state diff summary、branch summary          | plot_candidates、timeline_state、state_diff            | 剧情推演总结、状态更新摘要            |
| 决策会议   | 总结问题、选项、标准、风险、分歧、最终决策依据     | decision trace、trade-off summary、dissent preservation  | option_state、criteria_state、evaluation_state         | 决策摘要、依据链、保留分歧            |
| 历史人物扮演 | 总结时代边界、人物输出、史实一致性、越界风险      | source-level summary、era boundary report               | figure_state、historical_context、supervisor_report    | 扮演总结、史实限制、越界说明           |
| 沙盒推演   | 总结行动链、反应链、后果链、状态变化链         | action-consequence trace、turn summary、state diff       | action_log、simulation_state、turn_outputs             | 回合总结、最终局势、状态变化           |
| 头脑风暴   | 总结发散质量、收敛路径、去重聚类和候选方案       | divergence summary、convergence trace、idea reuse        | raw_ideas、structured_idea_pool                       | 创意池总结、候选优先级              |
| 小说人物模拟 | 总结人物状态、认知边界、候选行为、推演结果       | character state summary、hypothesis isolation           | character_state、relationship_state、candidate_actions | 人物推演总结、行为依据              |
| 宣发方案评价 | 总结传播目标、目标用户匹配、品牌一致性、风险和优化建议 | campaign score summary、brand-risk trace                | campaign_plan、evaluation_scores、risk_report          | 宣发评价摘要、优化路线              |

---

## 11. 需要的 Skill 设计

| Skill                              | 作用                    | 输入                                | 输出                      | 适用场景        | 可复用性 |
| ---------------------------------- | --------------------- | --------------------------------- | ----------------------- | ----------- | ---- |
| Stage Summary Skill                | 生成阶段摘要                | stage_output、stage_state          | stage_summary_unit      | 所有会议        | 高    |
| Meeting Summary Skill              | 生成会议级摘要               | stage_summary_units               | meeting_summary_package | 所有会议        | 高    |
| Trace Digest Skill                 | 生成轻量追踪摘要              | event_log、state_diff_refs         | trace_digest            | 复盘、调试       | 高    |
| Extension Point Detection Skill    | 识别扩展点                 | quality_report、template_gap       | extension_points        | 模板演进        | 高    |
| Template Delta Composition Skill   | 生成模板变更建议              | extension_points、template         | template_delta_proposal | 模板管理        | 高    |
| Reuse Candidate Extraction Skill   | 提取可复用能力               | meeting_result、skill_usage        | reuse_candidates        | 跨会议类型复用     | 高    |
| Memory Commit Filtering Skill      | 过滤可写入 Memory 的内容      | summary_package、memory_policy     | memory_commit_proposal  | 所有会议        | 高    |
| Degraded Explanation Skill         | 解释 partial / degraded | error_state、missing_inputs        | degraded_summary        | 异常处理        | 高    |
| Visibility Filtering Skill         | 区分用户可见和系统内部内容         | summary_package、visibility_policy | filtered_summary        | 最终输出        | 高    |
| Domain Summary Adapter Skill       | 根据会议类型生成领域摘要          | meeting_type、domain_state         | domain_summary          | 特定会议类型      | 中    |
| Roadmap Extraction Skill           | 生成后续扩展路线              | extension_points、priority_policy  | roadmap_items           | 产品规划        | 中    |
| Summary Compression Skill          | 压缩长会议摘要               | long_trace、stage_outputs          | compact_summary         | 长流程会议       | 高    |
| Hypothesis Isolation Skill         | 区分事实、假设、候选、推演         | state_items、output_items          | classified_items        | 决策、推演、小说、历史 | 高    |
| Action Chain Summary Skill         | 总结行动链和后果链             | action_log、state_diff             | action_chain_summary    | 沙盒、红队、剧情    | 中    |
| Dissent Preservation Summary Skill | 保留分歧摘要                | conflict_report、consensus_report  | dissent_summary         | 决策、圆桌、评审    | 高    |

---

## 12. Policy / Rule 设计

### 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "on_stage_completed"
    when:
      event_type: "stage_completed"
    do:
      generate_stage_summary: true

  - rule_id: "on_meeting_completed"
    when:
      event_type: "meeting_completed"
    do:
      generate_meeting_summary: true
      detect_extension_points: true
      generate_memory_commit_proposal: true

  - rule_id: "on_degraded"
    when:
      event_type: "meeting_degraded"
    do:
      generate_degraded_summary: true
      detect_extension_points: true
```

### 12.2 选择规则

```yaml
selection_rules:
  summary_depth:
    default: "standard"
    options:
      - compact
      - standard
      - detailed
      - engineering

  domain_adapter_selection:
    by_meeting_type:
      brainstorm: "idea_summary_adapter"
      decision_meeting: "decision_summary_adapter"
      sandbox_simulation: "simulation_summary_adapter"
      plot_deduction: "plot_summary_adapter"
```

### 12.3 优先级规则

```yaml
priority_rules:
  extension_priority:
    high:
      - repeated_stage_failure
      - state_conflict
      - severe_supervisor_violation
      - missing_required_skill
    medium:
      - low_quality_score
      - frequent_user_intervention
      - repeated_partial_output
    low:
      - formatting_gap
      - optional_output_enhancement
```

### 12.4 冲突处理规则

```yaml
conflict_rules:
  - conflict_type: "summary_conflicts_with_state"
    resolution: "state_is_source_of_truth"
    action: "regenerate_summary_from_state"

  - conflict_type: "memory_commit_conflicts_with_hypothesis"
    resolution: "do_not_commit_as_fact"
    action: "mark_as_hypothesis"

  - conflict_type: "extension_points_conflict"
    resolution: "rank_by_priority_and_confidence"
```

### 12.5 降级规则

```yaml
degrade_rules:
  - condition: "missing_stage_summary"
    fallback: "generate_from_stage_output"
    mark_partial: true

  - condition: "missing_supervisor_report"
    fallback: "generate_summary_without_quality_section"
    mark_partial: true

  - condition: "memory_unavailable"
    fallback: "skip_memory_commit"
    mark_partial: false

  - condition: "state_unavailable"
    fallback: "fail_module"
    mark_partial: true
```

### 12.6 完成判断规则

```yaml
completion_rules:
  module_completed_when:
    - meeting_summary_package_generated
    - degraded_summary_generated_if_needed
    - extension_points_detected_if_enabled
    - memory_commit_proposal_generated_if_enabled
    - controller_result_returned
```

### 12.7 可见性规则

```yaml
visibility_rules:
  user_visible:
    allow:
      - user_visible_summary
      - limitations
      - next_actions
      - high_level_extension_suggestions
      - degraded_reason
    deny:
      - raw_agent_messages
      - internal_event_log
      - hidden_task
      - engineering_summary
      - private_memory_candidates

  internal_visible:
    allow:
      - trace_digest
      - engineering_summary
      - template_delta_proposal
      - memory_commit_proposal
```

### 12.8 State 写入规则

```yaml
state_write_rules:
  direct_write_allowed: false
  write_via: "state_management_agent"
  writable_refs:
    - stage_summary_unit_ref
    - meeting_summary_package_ref
    - trace_digest_ref
    - extension_point_refs
    - memory_commit_proposal_ref
```

### 12.9 Memory 写入规则

```yaml
memory_write_rules:
  direct_write_allowed: false
  write_via: "memory_system"
  commit_allowed_types:
    - final_result_summary
    - user_preference
    - template_lesson
    - reusable_skill_pattern
  commit_denied_types:
    - raw_message
    - unverified_hypothesis
    - failed_candidate_output
    - private_hidden_task
```

### 12.10 用户干预规则

```yaml
user_intervention_rules:
  user_can:
    - request_more_detailed_summary
    - hide_extension_suggestions
    - request_user_visible_trace_summary
    - reject_memory_commit_if_confirmation_required

  user_cannot:
    - modify_internal_trace
    - mark_hypothesis_as_fact
    - directly_edit_state_diff
    - directly_patch_template_without_template_manager
```

---

## 13. 和 Controller 的协作方式

### 13.1 Controller 什么时候调用它

```text
1. 每个 Stage 完成后：生成 Stage Summary Unit。
2. Meeting 完成前：生成 Meeting Summary Package。
3. Meeting 降级时：生成 Degraded Summary。
4. Meeting 异常终止时：生成 Failure Summary。
5. Output Generator 执行前：提供 summary_package。
6. Memory Commit 前：生成 memory_commit_proposal。
7. Template 复盘时：生成 template_delta_proposal。
```

### 13.2 Controller 给它什么输入

```text
meeting_id
meeting_type
template_ref
meeting_state_ref
stage_state_refs
stage_output_refs
event_log_ref
message_digest_ref
supervisor_report_refs
quality_report_refs
memory_policy
visibility_policy
user_summary_options
```

### 13.3 它返回什么结果

```text
module_result
stage_summary_units
meeting_summary_package
trace_digest
extension_point_list
reuse_candidate_list
template_delta_proposal
memory_commit_proposal
degraded_summary
events_to_emit
state_update_request
```

### 13.4 Controller 如何解释它的结果

| 返回字段                         | Controller 动作              |
| ---------------------------- | -------------------------- |
| should_call_output_generator | 调用 Output Generator        |
| should_update_state          | 转发给 State Management Agent |
| should_emit_events           | 写入 Event Queue             |
| should_mark_partial          | 更新 Meeting Status          |
| template_delta_proposal      | 转交 Template Manager        |
| memory_commit_proposal       | 转交 Memory System           |
| extension_points             | 记录到 Meeting State 或复盘系统    |

### 13.5 它是否能主动触发 Event

可以生成 Event Proposal，但不直接操作 Event Queue。

```text
模块生成 events_to_emit
Controller 验证
Controller 写入 Event Queue
```

### 13.6 它是否能修改 State

不能直接修改 State。

```text
模块生成 state_update_request
State Management Agent 执行写入
```

### 13.7 它是否能影响 Stage 流程

可以间接影响。

```text
如果 allow_dynamic_stage_suggestion = true：
  模块可建议插入补充总结 Stage、复盘 Stage、修复 Stage、扩展评估 Stage。
但最终是否插入由 Controller 决定。
```

### 13.8 它是否能终止 / 暂停 / 降级会议

不能直接终止，但可以建议：

```yaml
controller_directives:
  suggest_pause: true
  suggest_degrade: true
  suggest_terminate: false
  reason: "critical_state_conflict_detected_in_summary_sources"
```

最终动作由 Controller 执行。

---

## 14. 和 Memory / State 的关系

### 14.1 需要读哪些 State

```text
Meeting State
Stage State
Turn State
Output State
Quality State
Risk State
Conflict State
Consensus State
Domain State
Degraded State
State Diff Index
```

不同会议类型会读取不同 Domain State：

```text
决策会议：Decision State、Option State、Criteria State、Evaluation State
沙盒推演：Simulation State、Action State、Turn State、Resource State
剧情推演：Plot State、Timeline State、World State、Character Reference State
头脑风暴：Idea Pool State、Quality Report State
宣发评价：Campaign Evaluation State、Brand Risk State
```

### 14.2 需要写哪些 State

该模块不直接写 State，只提交写入请求。

建议写入：

```text
Stage Summary Index
Meeting Summary Index
Trace Digest Ref
Extension Point Index
Reuse Candidate Index
Template Delta Proposal Ref
Memory Commit Proposal Ref
Degraded Summary Ref
```

### 14.3 需要读哪些 Memory

```text
历史 Meeting Summary
历史 Template Lesson
用户偏好
组织偏好
常见扩展点
已注册 Skill
已注册 Supervisor
历史类似会议结果
```

### 14.4 需要写哪些 Memory

通过 Memory Commit Proposal 写入：

```text
用户长期偏好
最终结果摘要
可复用模板经验
可复用 Skill Pattern
常见质量问题
常见扩展建议
会议类型适配经验
```

### 14.5 临时上下文

```text
当前 summary_source_package
当前 trace construction buffer
当前 extension_detection_buffer
当前 visibility_filter_buffer
```

这些不进入长期 Memory。

### 14.6 需要长期保存

```text
final_result_summary
template_lesson
reuse_candidate
accepted_template_delta
user_preference
meeting_type_adaptation_profile
```

### 14.7 只作为调试记录

```text
engineering_summary
runtime_metrics
failed_rule_trace
internal_event_sequence
agent_timeout_record
summary_generation_error
```

### 14.8 可以暴露给用户

```text
user_visible_summary
limitations
next_actions
degraded_reason
high_level_extension_suggestions
```

---

## 15. 失败、异常和降级机制

| 异常情况                 | 处理方式                                                 |                       是否中断会议 | 是否标记 partial | 是否写入日志 |
| -------------------- | ---------------------------------------------------- | ---------------------------: | -----------: | -----: |
| 输入缺失                 | 尝试从 State / Stage Output 恢复；无法恢复则生成 degraded_summary | 否，除非缺 meeting_id / state_ref |            是 |      是 |
| 输出不合规                | 重新结构化一次；仍失败则输出 fallback_summary                      |                            否 |            是 |      是 |
| 状态冲突                 | State 作为事实源，重新生成摘要；冲突写入 engineering_summary          |        否，严重时建议 Controller 降级 |            是 |      是 |
| Agent 无响应            | 使用已有 Message Digest 和 Stage Output 生成摘要              |                            否 |            是 |      是 |
| Memory 检索失败          | 跳过历史复用和 Memory Commit，不影响用户总结                        |                            否 | 否或轻微 partial |      是 |
| 规则冲突                 | 按 priority_rules 选择高优先级规则；记录冲突                       |                            否 |        视影响范围 |      是 |
| 超时                   | 输出 compact_summary，跳过扩展点深度分析                         |                            否 |            是 |      是 |
| Supervisor Report 缺失 | 总结保留，但质量说明标记 unavailable                             |                            否 |            是 |      是 |
| Event Log 不完整        | 生成非回放级 trace_digest                                  |                            否 |            是 |      是 |
| Template Ref 缺失      | 只生成会议总结，不生成 template_delta                           |                            否 |            是 |      是 |
| Memory Commit 规则不明确  | 默认不提交 Memory                                         |                            否 |            否 |      是 |
| 用户要求隐藏扩展建议           | 仅隐藏用户可见部分，内部仍可保存                                     |                            否 |            否 |      是 |

---

## 16. MVP 版本设计

### 16.1 最小可用能力

MVP 只做四件事：

```text
1. Stage Summary
2. Meeting Summary
3. Degraded Summary
4. Memory Commit Proposal
```

暂不做复杂扩展点识别。

### 16.2 MVP 不做的高级能力

```text
不做动态 Stage 插入
不做自动模板修改
不做复杂能力市场
不做可视化 Trace
不做多版本 Template Delta 合并
不做复杂 Roadmap 规划
不做自动复盘评分
不做跨会议聚类分析
```

### 16.3 最少需要配置

```yaml
minimum_config:
  enabled: true
  summary_policy:
    stage_summary_enabled: true
    meeting_summary_enabled: true
    include_degraded_reason: true
  memory_commit_policy:
    enabled: true
    commit_final_result_summary: true
    commit_raw_messages: false
  visibility_policy:
    expose_user_summary: true
    expose_degraded_reason: true
```

### 16.4 最少需要数据结构

```text
Module Config
Module State
Stage Summary Unit
Meeting Summary Package
Degraded Summary
Memory Commit Proposal
Module Result
```

### 16.5 最少需要接入的系统模块

```text
Meeting Controller
Stage Runtime
State Management Agent
Memory System
Output Generator
Event Queue
```

### 16.6 MVP 成功验证标准

```text
1. 每个 Stage 完成后都有结构化摘要。
2. Meeting 完成后能生成统一 Meeting Summary。
3. partial / degraded 情况能被用户理解。
4. 最终输出能引用 summary_package。
5. Memory 不保存 raw messages。
6. 推演类结果不会被误写为事实。
7. 不同会议类型可以共用同一套 Summary 数据结构。
```

---

## 17. 完整版本设计

完整版本应该具备以下能力：

### 17.1 高级配置

```text
按会议类型配置 Summary Adapter
按 Stage 类型配置 Summary Template
按用户角色配置可见性
按质量分数触发扩展建议
按模板版本生成 Template Delta
按 Memory 类型配置写入策略
```

### 17.2 多会议类型适配

```text
创意类：Idea Summary Adapter
决策类：Decision Trace Adapter
评审类：Review Evidence Adapter
推演类：Action / Causal Chain Adapter
角色类：Cognitive Boundary Summary Adapter
红队类：Risk Mitigation Adapter
宣发类：Campaign Evaluation Adapter
```

### 17.3 复杂策略

```text
多级 summary depth
多级 visibility policy
扩展点置信度评分
模板变更优先级
Memory 污染防护
事实 / 假设 / 候选 / 推演分类
```

### 17.4 监督能力

```text
总结完整性检查
总结与 State 一致性检查
Memory Commit 安全检查
用户可见内容过滤检查
扩展建议置信度检查
```

### 17.5 自动纠偏能力

```text
缺 Stage Summary 时自动补全
总结与 State 冲突时自动重生成
Memory Commit 风险高时自动降级为 internal note
扩展建议证据不足时标记 low confidence
```

### 17.6 可解释性

```text
每个结论能追踪到 Stage Summary
每个扩展点能追踪到质量缺口或规则失败
每个 Memory Commit 能说明来源和类型
每个 degraded 状态能说明影响范围
```

### 17.7 可回放

```text
trace_digest 支持轻量回放：
- Stage 顺序
- 关键事件
- 关键状态差异
- 关键监督结果
- 关键输出版本
```

### 17.8 可观测性

```text
summary_generation_latency
summary_failure_count
partial_summary_rate
extension_point_count
memory_commit_acceptance_rate
template_delta_acceptance_rate
```

### 17.9 可扩展性

```text
支持新 Summary Adapter 插件
支持新 Extension Detector 插件
支持新 Memory Filter 插件
支持新 Visibility Policy 插件
支持新 Template Delta Composer 插件
```

---

## 18. 配置示例

```yaml
meeting_type_template:
  template_id: "brainstorm_template_v1"
  type: "brainstorm"
  name: "头脑风暴会议模板"

  modules:
    extensibility_summary_module:
      enabled: true
      version: "1.0.0"

      summary_policy:
        stage_summary_enabled: true
        turn_summary_enabled: true
        meeting_summary_enabled: true
        trace_digest_enabled: true
        user_visible_summary_enabled: true
        engineering_summary_enabled: false

        include_sections:
          - stage_goal
          - key_outputs
          - quality_result
          - conflict_or_gap
          - state_diff_refs
          - degraded_reason
          - next_actions

        summary_depth:
          default: "standard"
          user_selectable: true
          allowed_values:
            - compact
            - standard
            - detailed

      domain_adapter:
        adapter_name: "idea_summary_adapter"
        domain_state_refs:
          - "idea_pool_state"
          - "quality_report_state"
          - "convergence_state"

        domain_summary_fields:
          - raw_idea_count
          - structured_idea_count
          - selected_idea_count
          - novelty_notes
          - feasibility_notes
          - convergence_reason

      extension_policy:
        detect_extension_points: true
        generate_template_delta_proposal: true
        generate_skill_reuse_candidates: true
        generate_roadmap_items: true
        allow_dynamic_stage_suggestion: false
        allow_runtime_extension_activation: false

        extension_detection_rules:
          - rule_id: "low_divergence_quality"
            when:
              quality_metric: "divergence_score"
              operator: "<"
              value: 0.7
            create_extension_point:
              type: "new_stage_needed"
              suggested_stage: "secondary_divergence"
              priority: "medium"

          - rule_id: "missing_feasibility_review"
            when:
              state_field_missing: "feasibility_assessment"
            create_extension_point:
              type: "new_skill_needed"
              suggested_skill: "lightweight_feasibility_assessment"
              priority: "medium"

      memory_commit_policy:
        enabled: true
        require_user_confirmation: false
        commit_raw_messages: false
        commit_candidate_outputs: false
        commit_final_result_summary: true
        commit_template_lessons: true
        commit_user_preferences: true
        prevent_hypothesis_as_fact: true

        allowed_memory_item_types:
          - final_result_summary
          - user_preference
          - template_lesson
          - reusable_skill_pattern

        denied_memory_item_types:
          - raw_agent_message
          - hidden_task
          - unverified_hypothesis
          - failed_candidate

      visibility_policy:
        expose_user_summary: true
        expose_degraded_reason: true
        expose_high_level_extension_suggestions: true
        expose_trace_digest: false
        expose_engineering_summary: false
        expose_memory_commit_details: false

      state_write_policy:
        direct_write_allowed: false
        write_via: "state_management_agent"
        write_refs:
          - stage_summary_unit_ref
          - meeting_summary_package_ref
          - trace_digest_ref
          - extension_point_refs
          - memory_commit_proposal_ref

      event_policy:
        emit_events: true
        event_types:
          - stage_summary_generated
          - meeting_summary_generated
          - extension_point_detected
          - memory_commit_requested

      failure_policy:
        on_missing_stage_output:
          action: "generate_from_message_digest"
          mark_partial: true
        on_memory_unavailable:
          action: "skip_memory_commit"
          mark_partial: false
        on_state_conflict:
          action: "regenerate_summary_from_state"
          mark_partial: true
        on_timeout:
          action: "generate_compact_summary"
          mark_partial: true

  stages:
    - stage_id: "stage_idea_divergence"
      name: "创意发散"
      modules:
        extensibility_summary_module:
          summary_template: "idea_generation_stage_summary"
          required_summary_fields:
            - generated_idea_count
            - diversity_notes
            - novelty_notes
            - quality_warnings

    - stage_id: "stage_idea_convergence"
      name: "创意收敛"
      modules:
        extensibility_summary_module:
          summary_template: "idea_convergence_stage_summary"
          required_summary_fields:
            - selected_ideas
            - selection_reason
            - rejected_idea_clusters
            - unresolved_risks
```

---

## 19. 工程落地建议

### 19.1 形态建议

该模块适合设计成：

```text
Runtime Component
+ Service
+ Plugin Host
```

不建议设计成单一 Agent。

推荐工程形态：

```text
ExtensibilitySummaryService
  - SummaryPipeline
  - DomainSummaryAdapterRegistry
  - ExtensionDetectorRegistry
  - MemoryCommitFilter
  - VisibilityFilter
  - TemplateDeltaComposer
```

### 19.2 是否需要独立 API

建议需要内部 API。

```text
POST /internal/meetings/{meeting_id}/summary/stage
POST /internal/meetings/{meeting_id}/summary/final
POST /internal/meetings/{meeting_id}/extensions/detect
POST /internal/meetings/{meeting_id}/memory/proposal
GET  /internal/meetings/{meeting_id}/summary
```

这些 API 不直接暴露给终端用户，通常由 Controller 调用。

### 19.3 是否需要异步执行

建议：

```text
Stage Summary：同步或轻量异步
Meeting Summary：同步
Trace Digest：异步可接受
Extension Detection：异步可接受
Template Delta Proposal：异步更合适
Memory Commit Proposal：同步生成，异步写入
```

### 19.4 是否需要事件驱动

需要。

该模块天然适合监听：

```text
stage_completed
meeting_completed
meeting_degraded
meeting_failed
quality_gate_failed
memory_commit_requested
template_review_requested
```

### 19.5 是否需要持久化

需要，但分层持久化：

```text
必须持久化：
- stage_summary_unit
- meeting_summary_package
- degraded_summary
- memory_commit_proposal_ref

可选持久化：
- trace_digest
- extension_point_list
- template_delta_proposal
- engineering_summary

不建议持久化：
- 原始临时 buffer
- 未过滤 raw message
- 低置信候选扩展
```

### 19.6 是否需要日志

需要。

日志至少包括：

```text
summary_generation_started
summary_generation_completed
summary_generation_failed
extension_point_detected
memory_commit_proposal_created
visibility_filter_applied
state_conflict_detected
degraded_summary_generated
```

### 19.7 是否需要可视化调试

完整版本建议支持。

可视化内容：

```text
Stage Summary Timeline
State Diff Reference Graph
Extension Point List
Memory Commit Candidate List
Degraded Reason Panel
Quality Gap Panel
Template Delta Diff Viewer
```

### 19.8 是否适合配置化

非常适合。

需要配置化的部分：

```text
summary depth
summary fields
visibility policy
extension detection rules
memory commit rules
domain adapter
failure policy
state write policy
event policy
```

### 19.9 和其他模块的依赖关系

```text
强依赖：
- Meeting Controller
- State Management Agent
- Output Generator
- Event Queue

中依赖：
- Memory System
- Supervisor / Judge Modules
- Message System
- Skill Registry

弱依赖：
- Template Manager
- Observability System
- Visualization System
```

---

## 20. 最终总结

```text
可扩展与总结 模块的本质是：
把一次 Multi-Agent Meeting 的过程、结果、状态、异常、质量和扩展价值沉淀为结构化资产的通用服务模块。

它解决的核心问题是：
防止会议结果变成一次性文本，防止不同会议类型各自散落总结逻辑，防止扩展能力无法复用，防止 Memory 被候选、假设、推演结果污染。

它最重要的输入是：
Meeting State、Stage Output、Stage State、Supervisor Report、Quality Report、Event Log、Message Digest、Meeting Type Template、Memory Policy。

它最重要的输出是：
Stage Summary Unit、Meeting Summary Package、Trace Digest、Extension Point List、Template Delta Proposal、Memory Commit Proposal、Degraded Summary。

它和 Controller 的关系是：
Controller 调用它进行阶段总结、会议总结、降级说明、扩展点识别和 Memory Commit Proposal；它不直接调度会议，只向 Controller 返回结构化结果和建议事件。

它和 Memory / State 的关系是：
它读取 State 作为事实来源，生成 State Update Request，但不直接写 State；它生成 Memory Commit Proposal，但不直接写 Memory，并且必须区分事实、假设、候选、推演和用户偏好。

MVP 应该先实现：
Stage Summary、Meeting Summary、Degraded Summary、Memory Commit Proposal，以及最基础的用户可见总结和系统内部摘要。

后续可以扩展：
Extension Point Detection、Template Delta Proposal、Reuse Candidate Extraction、Trace Replay、Summary Adapter 插件、Memory 污染防护、跨会议类型经验沉淀、可视化调试和模板自动演进。
```
