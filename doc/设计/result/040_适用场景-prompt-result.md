已将“适用场景”从红队挑战会议的场景表，抽象成一个可复用的 Multi-Agent Meeting 通用服务模块设计文档。

# 适用场景模块设计文档

## 0. 先统一概念

你提供的信息主要来自“红队挑战会议”，但它背后可以抽象为一个通用模块：

```text
适用场景 ≠ 会议类型
适用场景 ≠ Stage
适用场景 ≠ Agent 角色
适用场景 = 某类会议在某类用户问题上的应用画像
```

例如：

```text
红队挑战会议 = Meeting Type
产品上线前风险挑战 = Scenario
用户误用 / 体验断点 / 需求伪命题 = Challenge Focus
产品风险清单 / 上线前修复项 = Output Contract
```

因此，本模块不只是“说明这个会议适合什么场景”，而是用于：

1. 判断当前用户问题是否适合某类会议；
2. 选择具体适用场景；
3. 推导该场景需要哪些输入、关注点、阶段、输出结构；
4. 给 Controller、Stage、Agent Context、Output Generator 提供运行约束。

---

# 1. 模块一句话定义

```text
适用场景模块是一个用于识别、匹配、约束和配置 Meeting 应用场景的通用服务模块，它负责把用户输入的问题、目标、材料和会议类型映射为可执行的 Scenario Profile，并为 Controller、Stage、Agent、Memory 和 Output Generator 提供场景级运行依据。
```

它的本质不是“场景说明文档”，而是：

```text
Meeting Type 的应用条件判断器 + 场景画像生成器 + 流程适配器 + 输出契约提供者。
```

---

# 2. 模块在系统中的位置

## 2.1 所属层级

| 系统层级               | 是否相关 | 说明                                          |
| ------------------ | ---: | ------------------------------------------- |
| Meeting 管理层        |    是 | 用于判断某个 Meeting Type 是否适合当前任务                |
| Runtime 控制层        |    是 | 影响 Stage 选择、Stage 参数、执行重点                   |
| Agent 服务层          |    是 | 为 Service Agent / Participant Agent 提供场景上下文 |
| 监督 / 评估层           |    是 | 提供“当前场景应该关注什么风险 / 质量 / 冲突”的依据               |
| Memory / Context 层 |    是 | 决定应检索哪些历史场景、案例、规则和上下文                       |
| Output / Report 层  |    是 | 决定最终输出结构、字段和报告重点                            |
| 配置 / 策略层           |    是 | 通过 Template 配置化复用不同场景                       |

## 2.2 和核心对象的关系

| 对象                     | 关系                                                           |
| ---------------------- | ------------------------------------------------------------ |
| Meeting Controller     | Controller 调用本模块进行场景识别、场景确认、场景适配，并据此调整流程                     |
| Meeting Type Template  | Template 定义该会议类型支持哪些 Scenario Profile                        |
| Meeting Instance       | Instance 保存本次会议实际命中的 Scenario、场景参数、适配结果                      |
| Stage                  | Scenario 会影响 Stage 是否启用、Stage 输入要求、Stage 重点、Stage 输出规则       |
| Turn                   | 在 Turn Mode 中，Scenario 决定每轮讨论应围绕哪些场景焦点推进                     |
| Participant Agent      | 不创建 Participant Agent，但会影响 Agent 收到的场景上下文和任务焦点               |
| Service Agent          | 为风险识别、方案解析、输出整理等 Service Agent 提供场景约束                        |
| Message System         | 可根据 Scenario 附加 message metadata，例如 scenario_id、focus_area   |
| Event Queue            | 可触发 ScenarioMatched、ScenarioMissingInput、ScenarioChanged 等事件 |
| Memory System          | 读取历史类似场景、案例、规则；写入本次场景结果和适用性记录                                |
| State Management Agent | 本模块不直接随意改 State，而是生成 State Patch，由 State Management Agent 应用 |
| Output Generator       | 使用 Scenario 的 output_contract 生成结构化报告                        |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

如果没有适用场景模块，会出现这些问题：

| 问题         | 表现                                   |
| ---------- | ------------------------------------ |
| 会议使用边界不清   | 用户输入任何问题都被硬套进某个会议类型                  |
| 会议流程不可控    | 同一个 Meeting Type 在不同任务下流程完全一样，无法差异化  |
| Agent 输出发散 | Agent 不知道当前是在做“安全评估”“商业压力测试”还是“舆情挑战” |
| 结果不可解释     | 系统无法解释为什么选择某个会议、为什么关注这些风险            |
| 输出结构不稳定    | 同样是红队会议，有时输出风险清单，有时输出商业建议，有时输出安全矩阵   |
| 用户输入缺口不可见  | 系统不知道当前场景必须补哪些材料                     |
| 多会议类型难复用   | 每个会议类型都把场景逻辑写死，无法统一治理                |
| 上下文容易污染    | 不同场景的材料、记忆、风险维度混在一起                  |

## 3.2 工程角度

适用场景应该独立模块化，因为它能：

| 工程收益              | 说明                                              |
| ----------------- | ----------------------------------------------- |
| 降低 Controller 复杂度 | Controller 不需要内置所有会议类型的适用场景判断逻辑                 |
| 避免逻辑散落            | 不把场景判断散落在 Agent Prompt、Stage Rule、Output Rule 里 |
| 支持配置化             | 新增场景主要改 Template，不需要改核心 Runtime                 |
| 支持跨会议复用           | “风险挑战”“方案评审”“决策压力测试”等场景能力可复用                    |
| 支持状态隔离            | 每次会议命中的场景、输入完整性、降级原因可独立保存                       |
| 支持日志与回放           | 可以回放为什么当时匹配某个场景                                 |
| 支持可观测性            | 可统计哪些场景常用、哪些输入常缺、哪些场景效果差                        |
| 支持后续扩展            | 可扩展为场景推荐、场景组合、场景迁移、场景自动生成                       |

---

# 4. 模块核心职责

| 职责               | 说明                                        | 输入                                | 输出                                | 触发时机                  |
| ---------------- | ----------------------------------------- | --------------------------------- | --------------------------------- | --------------------- |
| 场景候选识别           | 根据用户输入、Meeting Type、目标和材料识别可能适用的 Scenario | user_goal、materials、meeting_type  | scenario_candidates               | Meeting 创建时           |
| 场景匹配评分           | 对候选场景进行匹配度、输入完整度、风险等级、适配成本评分              | scenario_candidates、input_profile | ranked_scenarios                  | Meeting 推荐 / 创建阶段     |
| 场景选择             | 选择主场景，可选附加副场景                             | ranked_scenarios、policy           | selected_scenario_profile         | Meeting Instance 初始化前 |
| 输入需求推导           | 根据场景定义推导 required / optional inputs       | selected_scenario、template_schema | missing_inputs、input_completeness | Meeting 创建、Stage 开始前  |
| 关注点生成            | 将场景转化为挑战重点、评价维度、讨论焦点                      | selected_scenario、meeting_state   | focus_areas、focus_questions       | Stage 初始化前            |
| Stage 适配         | 基于场景决定哪些 Stage 启用、跳过、增强或降级                | selected_scenario、stage_templates | stage_adaptation_plan             | Controller 编排 Stage 时 |
| Agent Context 适配 | 生成给 Agent 的场景上下文，不创建具体 Agent              | selected_scenario、visibility_rule | agent_context_patch               | Agent 被调用前            |
| 输出契约生成           | 定义当前场景的最终产物结构                             | output_contract、scenario_goal     | report_schema、result_sections     | Final Stage 前         |
| 降级判断             | 当输入不足或场景冲突时，生成 degraded / partial 标记      | missing_inputs、conflicts          | degraded_state、reason             | 创建时 / Stage 前 / 输出前   |
| 可解释性记录           | 记录为什么匹配该场景、为什么缺输入、为什么降级                   | scoring_trace、rule_trace          | explanation_trace                 | 每次场景判断后               |
| 事件触发             | 在场景匹配、缺输入、场景切换时生成事件                       | module_result                     | events                            | 状态变化时                 |
| Memory 写入建议      | 决定哪些场景信息需要长期沉淀                            | scenario_result、policy            | memory_commit_plan                | 会议结束时                 |

---

# 5. 模块不负责什么

```text
该模块不负责：
1. 不负责创建、调度、终止 Meeting，这是 Meeting Controller 的职责。
2. 不负责设计具体与会人员 Agent，例如 CEO、专家、历史人物、NPC。
3. 不负责生成最终报告正文，这是 Output Generator 的职责。
4. 不负责直接修改全局 State，只生成 State Patch 或 State Update Request。
5. 不负责执行风险判断本身，它只提供当前场景应关注的风险维度。
6. 不负责替代 Supervisor / Judge 类模块做质量裁判。
7. 不负责 Memory 的底层检索和写入，只声明需要读取 / 写入什么。
8. 不负责 Message System 的投递，只给 Message 附加 scenario metadata。
9. 不负责解决业务内容本身，例如判断商业模式一定成功或技术架构一定安全。
10. 不负责决定所有 Stage 的细节执行，只提供场景级适配建议。
```

## 与其他模块边界

| 模块                     | 边界                                                  |
| ---------------------- | --------------------------------------------------- |
| Meeting Controller     | Controller 决定“怎么执行”，适用场景模块决定“当前任务属于什么场景、应按什么场景约束执行” |
| Participant Agent      | Participant Agent 负责发表内容，本模块只提供场景上下文                |
| Service Agent          | Service Agent 负责解析、评估、监督，本模块提供它们要关注的场景焦点            |
| Memory System          | Memory 负责存取，本模块负责声明场景相关的读写需求                        |
| State Management Agent | State Agent 负责应用状态变更，本模块只输出 patch/request           |
| Output Generator       | Output Generator 负责成文，本模块提供 output_contract         |
| Judge / Supervisor     | Supervisor 判断质量是否达标，本模块定义“该场景下什么算相关、完整、重点明确”        |

---

# 6. 核心概念抽象

| 概念                       | 定义                                       | 作用                    |   是否入 State | 是否入 Memory | 是否用户可见 |
| ------------------------ | ---------------------------------------- | --------------------- | ----------: | ---------: | -----: |
| Scenario                 | 一个会议类型下的具体适用场景                           | 表示“当前会议要解决哪类问题”       |           是 |          是 |      是 |
| Scenario Profile         | 场景的完整画像，包括输入、重点、输出、规则                    | Runtime 执行依据          |           是 |          是 |   部分可见 |
| Scenario Candidate       | 候选场景                                     | 用于推荐和匹配               |          临时 |          否 |     可选 |
| Scenario Match Score     | 场景匹配分数                                   | 决定主场景 / 副场景           |           是 |       调试可存 |   内部为主 |
| Input Requirement        | 场景所需输入                                   | 判断材料是否足够              |           是 |         可选 |      是 |
| Missing Input            | 缺失材料                                     | 触发 partial / degraded |           是 |          是 |      是 |
| Focus Area               | 场景关注点                                    | 指导 Stage 和 Agent      |           是 |          是 |      是 |
| Focus Question           | 关注点转化的问题                                 | 给 Agent / Stage 使用    | Stage State |         可选 |   部分可见 |
| Output Contract          | 场景输出契约                                   | 约束最终报告结构              |           是 |          是 |      是 |
| Scenario Adaptation Plan | 场景对 Stage / Agent Context / Output 的适配计划 | Controller 编排依据       |           是 |         可选 |   内部为主 |
| Scenario Visibility Rule | 场景信息可见性规则                                | 控制哪些场景信息给用户 / Agent   |           是 |          否 |     内部 |
| Scenario Degraded State  | 场景降级状态                                   | 标记输入不足、冲突、不确定         |           是 |          是 |      是 |
| Scenario Trace           | 场景匹配解释链                                  | 支持调试、回放、解释            |    调试 State |         可选 |     可选 |
| Scenario Memory Key      | 场景记忆索引                                   | 检索历史类似会议              |           是 |          是 |     内部 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
module_config:
  module_name: "scenario_applicability_module"     # 必填，系统生成
  enabled: true                                    # 必填，模板配置
  version: "1.0.0"                                 # 必填，系统生成

  mode: "match_and_adapt"                          # 必填，模板配置
  # 可选值：
  # - match_only：只做场景匹配
  # - match_and_adapt：匹配并生成适配计划
  # - enforce：强制根据场景约束 Stage / Output

  selection_policy:
    allow_multi_scenario: true                     # 是否允许主场景 + 副场景
    max_secondary_scenarios: 2
    min_match_score: 0.62
    min_input_completeness: 0.5
    fallback_scenario_id: "generic_review"

  visibility_policy:
    expose_selected_scenario_to_user: true
    expose_match_score_to_user: false
    expose_missing_inputs_to_user: true
    expose_internal_trace_to_user: false

  degradation_policy:
    allow_partial_when_missing_optional_inputs: true
    allow_partial_when_missing_required_inputs: true
    hard_block_when_core_goal_missing: true
    mark_final_output_with_degraded_reason: true

  memory_policy:
    read_similar_scenarios: true
    write_selected_scenario: true
    write_match_trace: false
    write_final_scenario_result: true

  state_policy:
    write_to_meeting_state: true
    write_to_stage_state: true
    write_to_turn_state: false

  event_policy:
    emit_scenario_matched: true
    emit_scenario_missing_input: true
    emit_scenario_changed: true
    emit_scenario_degraded: true

  scenario_library:
    - scenario_id: "red_team_product_launch_risk"
      name: "产品上线前风险挑战"
      meeting_type: "red_team_challenge"
      description: "用于在产品上线前识别用户误用、体验断点、需求伪命题和复杂度风险"
      required_inputs:
        - "product_plan"
        - "user_journey"
        - "launch_plan"
      optional_inputs:
        - "target_users"
        - "metrics"
        - "known_constraints"
      focus_areas:
        - "user_misuse"
        - "experience_breakpoint"
        - "false_requirement"
        - "complexity_risk"
      output_contract:
        sections:
          - "risk_list"
          - "severity_matrix"
          - "pre_launch_fix_items"
          - "monitoring_metrics"
      stage_adaptation:
        enable_stages:
          - "input_understanding"
          - "risk_discovery"
          - "attack_path_generation"
          - "mitigation_design"
          - "final_report"
        strengthen_stages:
          - "risk_discovery"
          - "mitigation_design"
```

## 7.2 Module State

```yaml
module_state:
  meeting_id: "mtg_001"                            # 必填，系统生成
  module_name: "scenario_applicability_module"     # 必填，系统生成

  current_status: "matched"                        # 必填，系统生成
  # pending / matched / partial / degraded / failed

  selected_scenario:
    scenario_id: "red_team_product_launch_risk"
    name: "产品上线前风险挑战"
    meeting_type: "red_team_challenge"
    confidence: 0.86

  secondary_scenarios:
    - scenario_id: "red_team_abuse_analysis"
      confidence: 0.71

  input_completeness:
    required_total: 3
    required_provided: 2
    optional_total: 3
    optional_provided: 1
    completeness_score: 0.66

  missing_inputs:
    - input_key: "launch_plan"
      required: true
      impact: "无法完整判断上线节奏与风险优先级"

  active_focus_areas:
    - "user_misuse"
    - "experience_breakpoint"
    - "false_requirement"
    - "complexity_risk"

  output_contract_ref: "contract_red_team_product_launch_v1"

  degradation:
    is_degraded: true
    level: "partial"
    reasons:
      - "missing_required_input: launch_plan"

  trace_ref: "scenario_trace_001"

  updated_at: "2026-06-29T12:00:00+08:00"
```

## 7.3 Module Input

```yaml
module_input:
  request_id: "req_001"                            # 必填，系统生成
  meeting_id: "mtg_001"                            # 必填，系统生成

  user_input:
    goal: "评估产品上线前风险"                       # 用户提供
    materials:
      product_plan: "..."                          # 用户提供
      user_journey: "..."                          # 用户提供
    constraints:
      - "两周后上线"

  meeting_context:
    meeting_type: "red_team_challenge"             # 系统推荐或用户选择
    meeting_goal: "识别上线前关键风险"
    template_id: "tpl_red_team_v1"

  stage_context:
    stage_id: "stage_input_understanding"
    stage_type: "normal"
    stage_goal: "理解输入材料并确认挑战场景"

  memory_context:
    similar_scenario_refs:
      - "mem_scenario_2026_001"

  state_context:
    current_meeting_state_ref: "meeting_state_001"
    current_stage_state_ref: "stage_state_001"

  event_context:
    triggering_event:
      event_type: "meeting_created"
      event_id: "evt_001"
```

## 7.4 Module Output

```yaml
module_output:
  request_id: "req_001"
  meeting_id: "mtg_001"

  status: "partial_matched"
  selected_scenario:
    scenario_id: "red_team_product_launch_risk"
    name: "产品上线前风险挑战"
    confidence: 0.86

  scenario_summary:
    user_visible_name: "产品上线前风险挑战"
    user_visible_description: "本次会议将重点挑战产品上线前可能出现的误用、体验断点、需求伪命题和复杂度问题。"

  input_completeness:
    score: 0.66
    missing_required_inputs:
      - "launch_plan"
    missing_optional_inputs:
      - "target_users"
      - "metrics"

  focus_areas:
    - key: "user_misuse"
      label: "用户误用"
      focus_questions:
        - "用户是否可能以非预期方式使用该产品？"
        - "哪些功能可能被误解或滥用？"

  stage_adaptation_plan:
    enable_stages:
      - "input_understanding"
      - "risk_discovery"
      - "mitigation_design"
      - "final_report"
    strengthen_stages:
      - "risk_discovery"
    skip_stages: []

  agent_context_patch:
    scenario_id: "red_team_product_launch_risk"
    focus_areas:
      - "user_misuse"
      - "experience_breakpoint"
    visibility: "stage_scope"

  output_contract:
    final_sections:
      - "产品风险清单"
      - "上线前修复项"
      - "风险优先级"
      - "监控指标"

  state_patch:
    target: "meeting_state"
    operation: "merge"
    path: "/scenario"
    value_ref: "scenario_state_001"

  events:
    - event_type: "scenario_matched"
      payload:
        scenario_id: "red_team_product_launch_risk"
        confidence: 0.86

    - event_type: "scenario_missing_input"
      payload:
        missing_inputs:
          - "launch_plan"

  degraded:
    is_degraded: true
    level: "partial"
    reason: "缺少 launch_plan，仍可进行风险发现，但上线节奏相关判断会降级。"
```

## 7.5 Module Event

```yaml
module_event:
  event_id: "evt_scenario_001"
  event_type: "scenario_matched"
  source_module: "scenario_applicability_module"
  meeting_id: "mtg_001"
  stage_id: "stage_001"
  payload:
    scenario_id: "red_team_product_launch_risk"
    confidence: 0.86
    degraded: false
  visibility: "system_internal"
  created_at: "2026-06-29T12:00:00+08:00"
```

常见事件类型：

```yaml
scenario_events:
  - scenario_candidates_generated
  - scenario_matched
  - scenario_ambiguous
  - scenario_missing_input
  - scenario_changed
  - scenario_degraded
  - scenario_output_contract_generated
  - scenario_memory_commit_requested
```

## 7.6 Module Message

```yaml
module_message:
  message_id: "msg_scenario_001"
  message_type: "scenario_context"
  source: "scenario_applicability_module"
  target: "meeting_controller"
  meeting_id: "mtg_001"
  stage_id: "stage_001"

  metadata:
    scenario_id: "red_team_product_launch_risk"
    focus_area: "user_misuse"
    visibility_scope: "controller_only"

  content:
    summary: "当前场景为产品上线前风险挑战，应重点关注用户误用、体验断点、需求伪命题和复杂度风险。"
    constraints:
      - "不要扩展到完整商业战略评估"
      - "优先输出上线前可修复项"
```

## 7.7 Module Result

```yaml
module_result:
  result_id: "scenario_result_001"
  status: "success_with_partial_input"
  selected_scenario_id: "red_team_product_launch_risk"
  match_score: 0.86
  input_completeness_score: 0.66
  has_degraded: true
  controller_action_recommendation:
    action: "continue_with_partial"
    reason: "核心材料足够进行初步风险挑战，但上线计划缺失"
  next_recommended_events:
    - "scenario_missing_input"
    - "stage_adaptation_ready"
```

## 7.8 Module Error / Degraded State

```yaml
module_error:
  error_id: "err_scenario_001"
  error_type: "input_missing"
  severity: "medium"
  recoverable: true
  message: "缺少产品上线计划，无法完整评估上线节奏风险。"
  suggested_runtime_action: "continue_with_partial"
  mark_partial: true
  write_log: true
```

---

# 8. 输入与输出设计

## 8.1 输入

| 输入来源                | 输入内容                                              | 用途        |
| ------------------- | ------------------------------------------------- | --------- |
| 用户输入                | 目标、背景、材料、约束、希望产出                                  | 判断会议适用场景  |
| Meeting Template 输入 | 支持的 Scenario Library、输入要求、输出契约                    | 提供匹配范围    |
| Meeting Instance 输入 | 当前会议类型、目标、用户已选择配置                                 | 限定场景选择    |
| Stage 输入            | 当前 Stage 目标、Stage 类型、完成条件                         | 决定阶段适配    |
| Agent Message 输入    | Agent 已发现的问题、风险、分歧                                | 可触发场景修正   |
| Memory 输入           | 历史类似场景、案例、规则、偏好                                   | 辅助匹配和解释   |
| State 输入            | 当前 Meeting State / Stage State / degraded 状态      | 防止重复判断和冲突 |
| Event 输入            | meeting_created、stage_started、user_intervention 等 | 触发模块运行    |

## 8.2 输出

| 输出对象               | 输出内容                                                   | 用途            |
| ------------------ | ------------------------------------------------------ | ------------- |
| 给 Controller       | selected_scenario、stage_adaptation_plan、degraded_state | 影响流程编排        |
| 给 Stage            | focus_areas、focus_questions、input_requirements         | 影响阶段执行        |
| 给 Agent            | agent_context_patch、scenario_constraints               | 约束 Agent 输出范围 |
| 给 Memory           | memory_commit_plan、scenario_result                     | 沉淀场景经验        |
| 给 Output Generator | output_contract、section_schema、visible_summary         | 生成结构化报告       |
| 给用户可见              | 场景名称、适用说明、缺失输入、降级说明                                    | 提高透明度         |
| 系统内部               | match_score、trace、rule_hit、debug log                   | 调试、回放、观测      |

---

# 9. 运行流程设计

```text
Step 1：接收输入
```

触发条件：

* Meeting 创建；
* Meeting Type 推荐；
* Stage 开始；
* 用户中途干预；
* Agent 消息显示当前场景可能不匹配。

处理逻辑：

* 读取 user_input、meeting_context、template_scenario_library；
* 读取当前 State 和 Memory；
* 生成标准化 input_profile。

产物：

```text
ScenarioMatchRequest
```

失败 / 降级：

* 用户目标为空：标记 core_goal_missing；
* 材料为空：进入 generic_scenario 或询问缺失输入策略。

---

```text
Step 2：解析当前 Meeting / Stage 状态
```

处理逻辑：

* 判断是否已有 selected_scenario；
* 判断当前 Stage 是否允许重新匹配；
* 判断是否存在用户锁定场景；
* 判断是否处于 Final Stage，避免晚期场景漂移。

产物：

```text
ScenarioRuntimeContext
```

失败 / 降级：

* State 不一致：生成 scenario_state_conflict；
* 如果已有场景被锁定，则只做适配，不重新匹配。

---

```text
Step 3：生成候选场景
```

处理逻辑：

* 从 Meeting Type Template 中读取 scenario_library；
* 使用关键词、语义、输入结构、目标类型进行候选召回；
* 可读取 Memory 中历史相似场景。

产物：

```text
scenario_candidates[]
```

失败 / 降级：

* 没有候选：使用 fallback_scenario；
* 候选太多：按 meeting_type、goal、material_type 过滤。

---

```text
Step 4：执行匹配评分
```

评分维度：

```text
match_score =
  goal_match * 0.35 +
  material_match * 0.25 +
  output_expectation_match * 0.20 +
  stage_fit * 0.10 +
  historical_similarity * 0.10
```

产物：

```text
ranked_scenarios
```

失败 / 降级：

* 分数低于阈值：标记 scenario_ambiguous；
* 多个分数接近：允许 multi_scenario 或交给 Controller 决策。

---

```text
Step 5：选择主场景 / 副场景
```

处理逻辑：

* 选最高分为 primary_scenario；
* 根据策略保留 secondary_scenario；
* 检查是否和用户选择冲突。

产物：

```text
selected_scenario_profile
```

失败 / 降级：

* 用户指定场景与输入不匹配：生成 warning，但不强制覆盖用户选择，除非 policy 禁止。

---

```text
Step 6：检查输入完整性
```

处理逻辑：

* 根据 Scenario required_inputs / optional_inputs 检查；
* 生成 missing_inputs；
* 计算 completeness_score。

产物：

```text
input_completeness_report
```

失败 / 降级：

* 缺 required input：partial；
* 缺核心目标：可 hard block；
* 缺 optional input：继续执行，但输出标记不确定性。

---

```text
Step 7：生成场景适配计划
```

处理逻辑：

* 确定 Stage enable / skip / strengthen；
* 生成 focus_areas；
* 生成 agent_context_patch；
* 生成 output_contract。

产物：

```text
scenario_adaptation_plan
```

失败 / 降级：

* Stage Template 不支持该场景：fallback 到 generic stage flow；
* Output Contract 缺失：使用 meeting_type 默认输出结构。

---

```text
Step 8：写入 State / Memory
```

处理逻辑：

* 写入 Meeting State：selected_scenario、degraded_state；
* 写入 Stage State：focus_areas、stage_input_requirements；
* 写入 Memory Commit Plan：会议结束时再沉淀。

产物：

```text
state_patch
memory_commit_plan
```

失败 / 降级：

* State 写入失败：记录日志，Controller 可继续但标记 runtime_degraded；
* Memory 检索失败：不阻塞会议。

---

```text
Step 9：向 Controller 返回结果
```

Controller 读取：

```text
selected_scenario
stage_adaptation_plan
degraded_state
events
output_contract
```

Controller 根据结果决定：

* 继续会议；
* 请求补充材料；
* 标记 partial；
* 调整 Stage；
* 触发 ScenarioChanged；
* 终止或暂停会议。

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                            | 需要增强的能力             | 典型输入             | 典型输出               |
| ------ | --------------------------------- | ------------------- | ---------------- | ------------------ |
| 创意推进   | 判断是“创意扩展、概念深化、可行性探索、商业化包装”哪类场景    | 创意类型识别、发散 / 收敛模式选择  | 初始创意、目标用户、限制条件   | 创意扩展方向、可行性建议、下一步验证 |
| 方案评审   | 判断是“产品评审、技术评审、商业评审、合规评审”          | 评审维度匹配、证据要求识别       | 方案文档、目标、约束、评价标准  | 评审结论、问题清单、修改建议     |
| 红队挑战会议 | 判断是“安全、商业、舆情、增长、合规、Agent 安全”等挑战场景 | 攻击面建模、风险维度选择、滥用路径识别 | 方案、架构、流程、权限、传播内容 | 风险矩阵、攻击路径、缓解建议     |
| 剧情推演   | 判断是“角色行为推演、剧情分支推演、冲突后果推演”         | 世界状态识别、剧情目标识别       | 剧情背景、角色状态、当前冲突   | 后续剧情、冲突结果、状态变化     |
| 决策会议   | 判断是“Go/No-Go、方案选择、资源分配、战略取舍”      | 决策类型分类、评价标准生成       | 决策问题、候选方案、约束条件   | 推荐决策、理由、风险、执行条件    |
| 历史人物扮演 | 判断是“历史对话、事件复盘、人物观点模拟、时代冲突讨论”      | 时间边界识别、史实约束识别       | 历史人物、时间点、议题      | 角色回应、时代语境说明、认知边界   |
| 沙盒推演   | 判断是“多方博弈、资源变化、危机演化、政策模拟”          | 初始状态建模、参与方目标识别      | 局势、参与方、资源、规则     | 回合结果、状态更新、风险趋势     |
| 头脑风暴   | 判断是“开放发散、问题解法、命名、产品点子、营销创意”       | 发散模式选择、创意分类         | 主题、限制、目标数量       | 点子池、聚类、优先级、推荐方向    |
| 小说人物模拟 | 判断是“人物对话、行为预测、关系变化、剧情续写”          | 角色状态识别、认知边界识别       | 人物快照、章节状态、关系     | 人物行为、对话、后续行文       |
| 宣发方案评价 | 判断是“品牌一致性、传播效果、舆情风险、平台适配”         | 受众匹配、舆情风险、平台规则适配    | 文案、渠道、人群、品牌定位    | 宣发评价、风险提示、优化建议     |

---

# 11. 需要的 Skill 设计

| Skill                              | 作用                      | 输入                             | 输出                         | 适用场景         | 可复用性 |
| ---------------------------------- | ----------------------- | ------------------------------ | -------------------------- | ------------ | ---- |
| Scenario Classification Skill      | 判断用户问题属于哪类场景            | user_goal、materials            | scenario_candidates        | 所有会议         | 高    |
| Scenario Match Scoring Skill       | 对候选场景评分                 | candidates、input_profile       | ranked_scenarios           | 所有会议         | 高    |
| Input Requirement Extraction Skill | 推导场景输入需求                | scenario_profile               | required / optional inputs | 所有会议         | 高    |
| Input Completeness Check Skill     | 检查输入是否完整                | required_inputs、user_materials | missing_inputs、score       | 所有会议         | 高    |
| Focus Area Generation Skill        | 生成场景关注点                 | scenario、meeting_goal          | focus_areas                | 评审、红队、决策、宣发  | 高    |
| Focus Question Generation Skill    | 将关注点变成可讨论问题             | focus_areas、stage_goal         | focus_questions            | Stage 执行     | 高    |
| Stage Adaptation Skill             | 生成 Stage 适配计划           | scenario、stage_template        | adaptation_plan            | 多阶段会议        | 高    |
| Output Contract Generation Skill   | 生成输出结构                  | scenario、meeting_type          | report_schema              | Final Output | 高    |
| Scenario Conflict Detection Skill  | 检测场景冲突                  | primary、secondary、goal         | conflict_report            | 多场景组合        | 中    |
| Scenario Explanation Skill         | 解释为什么匹配该场景              | score_trace、rules              | explanation                | 用户可见解释 / 调试  | 中    |
| Scenario Memory Retrieval Skill    | 检索类似历史场景                | scenario_key                   | memory_refs                | 复盘、优化        | 中    |
| Degraded Handling Skill            | 判断是否 partial / degraded | missing、conflict、policy        | degraded_state             | 异常处理         | 高    |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "on_meeting_created"
    when:
      event_type: "meeting_created"
    action:
      run: "scenario_match"

  - rule_id: "on_stage_started"
    when:
      event_type: "stage_started"
    action:
      run: "scenario_stage_adaptation"

  - rule_id: "on_user_intervention"
    when:
      event_type: "user_intervention"
    action:
      run: "scenario_recheck"

  - rule_id: "on_agent_detects_mismatch"
    when:
      message_metadata:
        contains: "scenario_mismatch_signal"
    action:
      run: "scenario_conflict_detection"
```

## 12.2 选择规则

```yaml
selection_rules:
  primary_scenario:
    choose: "highest_match_score"
    min_score: 0.62

  secondary_scenario:
    enabled: true
    max_count: 2
    min_score: 0.70
    require_non_conflict_with_primary: true

  fallback:
    scenario_id: "generic_meeting_scenario"
    when:
      no_candidate_above_min_score: true
```

## 12.3 优先级规则

```yaml
priority_rules:
  order:
    - "user_explicit_scenario"
    - "meeting_type_template_allowed_scenarios"
    - "goal_match"
    - "required_input_match"
    - "output_expectation_match"
    - "historical_similarity"

  user_explicit_scenario_policy:
    allow_override_by_system: false
    allow_warning_when_low_match: true
```

## 12.4 冲突处理规则

```yaml
conflict_rules:
  - conflict_type: "primary_secondary_conflict"
    example: "合规预审 与 激进增长挑战冲突"
    action: "keep_primary_and_mark_secondary_as_context"

  - conflict_type: "user_goal_vs_scenario"
    action: "warn_controller"

  - conflict_type: "stage_not_supported"
    action: "fallback_to_generic_stage"
```

## 12.5 降级规则

```yaml
degradation_rules:
  - condition: "missing_required_input"
    action:
      mark_partial: true
      continue_allowed: true
      expose_to_user: true

  - condition: "missing_core_goal"
    action:
      mark_partial: true
      continue_allowed: false
      require_controller_decision: true

  - condition: "low_match_score"
    action:
      use_fallback_scenario: true
      mark_degraded: true
```

## 12.6 完成判断规则

```yaml
completion_rules:
  scenario_match_completed:
    required:
      - "selected_scenario"
      - "input_completeness_report"
      - "focus_areas"
      - "output_contract"

  scenario_adaptation_completed:
    required:
      - "stage_adaptation_plan"
      - "agent_context_patch"
      - "state_patch"
```

## 12.7 可见性规则

```yaml
visibility_rules:
  user_visible:
    - "selected_scenario.name"
    - "scenario_summary"
    - "missing_inputs"
    - "degraded.reason"

  agent_visible:
    - "scenario_id"
    - "focus_areas"
    - "focus_questions"
    - "scenario_constraints"

  controller_only:
    - "match_score"
    - "rule_trace"
    - "state_patch"

  debug_only:
    - "raw_candidate_scores"
    - "memory_similarity_trace"
```

## 12.8 Memory 写入规则

```yaml
memory_write_rules:
  write_at_meeting_end:
    - "selected_scenario"
    - "final_scenario_result"
    - "input_completeness"
    - "degraded_reason"

  do_not_write:
    - "raw_user_private_materials"
    - "low_confidence_candidate_trace"
    - "temporary_stage_focus_questions"
```

## 12.9 State 写入规则

```yaml
state_write_rules:
  meeting_state:
    - "selected_scenario"
    - "secondary_scenarios"
    - "scenario_degraded_state"
    - "output_contract_ref"

  stage_state:
    - "active_focus_areas"
    - "stage_input_requirements"
    - "stage_scenario_constraints"

  turn_state:
    - "turn_focus_area"
    - "turn_scenario_notes"
```

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  allow_user_change_scenario_before_start: true
  allow_user_change_scenario_after_start: "controller_approval_required"
  allow_user_lock_scenario: true
  when_user_changes_goal:
    action: "rerun_scenario_match"
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Controller 应在以下时机调用：

1. Meeting Type 推荐前；
2. Meeting Instance 创建时；
3. Meeting 启动前；
4. 每个 Stage 开始前；
5. 用户修改目标 / 材料 / 约束后；
6. Agent 发现当前讨论偏离场景后；
7. Final Output 生成前；
8. Meeting 结束写入 Memory 前。

## 13.2 Controller 给它什么输入

```yaml
controller_call_input:
  user_input: object
  meeting_type: string
  meeting_goal: string
  meeting_type_template: object
  current_meeting_state: object
  current_stage_state: object
  memory_refs: array
  triggering_event: object
```

## 13.3 它返回什么结果

```yaml
controller_call_output:
  selected_scenario: object
  input_completeness_report: object
  focus_areas: array
  stage_adaptation_plan: object
  agent_context_patch: object
  output_contract: object
  degraded_state: object
  state_patch: object
  events: array
```

## 13.4 Controller 如何解释它的结果

| 模块结果            | Controller 行为      |
| --------------- | ------------------ |
| success         | 按适配计划执行            |
| partial_matched | 继续执行，但标记 partial   |
| degraded        | 继续或暂停，取决于 policy   |
| ambiguous       | 请求用户选择或使用 fallback |
| failed          | 终止该模块结果，使用默认会议流程   |

## 13.5 是否能主动触发 Event

可以，但不是直接控制 Runtime，而是向 Event Queue 投递事件请求：

```text
ScenarioMatched
ScenarioMissingInput
ScenarioChanged
ScenarioDegraded
ScenarioAdaptationReady
```

## 13.6 是否能修改 State

不应直接修改 State。

推荐方式：

```text
适用场景模块 → State Patch → State Management Agent → State
```

## 13.7 是否能影响 Stage 流程

可以影响：

1. Stage 是否启用；
2. Stage 重点；
3. Stage 输入要求；
4. Stage 输出格式；
5. Stage 降级标记；
6. Turn Mode 的 focus rotation。

## 13.8 是否能终止 / 暂停 / 降级会议

本模块不能直接终止会议，但可以返回：

```yaml
controller_action_recommendation:
  action: "pause_or_request_input"
  reason: "核心目标缺失，无法判断适用场景"
```

最终由 Controller 决定是否：

* 继续；
* 暂停；
* 请求补充；
* 降级；
* 终止。

---

# 14. 和 Memory / State 的关系

## 14.1 需要读取的 State

| State         | 读取内容                                            |
| ------------- | ----------------------------------------------- |
| Meeting State | meeting_type、goal、selected_scenario、degraded 状态 |
| Stage State   | 当前 Stage、Stage 输入、Stage 输出、Stage 完成状态           |
| Turn State    | 当前轮次关注点、上一轮发现                                   |
| Agent State   | 不直接读取具体 Agent 私有状态，除非 Context Rule 允许           |
| Runtime State | 当前是否可重匹配、是否锁定场景                                 |

## 14.2 需要写入的 State

| State         | 写入内容                                                      |
| ------------- | --------------------------------------------------------- |
| Meeting State | selected_scenario、secondary_scenarios、output_contract_ref |
| Stage State   | focus_areas、focus_questions、input_requirements            |
| Turn State    | 当前轮次 scenario focus                                       |
| Debug State   | match_trace、score_trace、rule_hit                          |

## 14.3 需要读取的 Memory

| Memory                 | 用途               |
| ---------------------- | ---------------- |
| Scenario Memory        | 历史场景定义和使用效果      |
| Meeting Memory         | 类似会议的最终结果        |
| User Preference Memory | 用户偏好的输出形式、常用会议类型 |
| Domain Memory          | 特定领域案例、规则、风险库    |
| Failure Memory         | 历史场景误匹配、降级原因     |

## 14.4 需要写入的 Memory

| 内容                        | 是否长期保存 | 说明           |
| ------------------------- | -----: | ------------ |
| selected_scenario         |      是 | 用于复盘和后续推荐    |
| final_scenario_result     |      是 | 用于历史场景学习     |
| missing_inputs            |      是 | 用于改进输入引导     |
| degraded_reason           |      是 | 用于系统质量分析     |
| raw_match_trace           | 否 / 可选 | 调试用，不默认长期保存  |
| temporary_focus_questions |      否 | 只在 Stage 内使用 |

## 14.5 临时上下文、长期记忆、调试记录

| 类型    | 内容                                               |
| ----- | ------------------------------------------------ |
| 临时上下文 | 当前 Stage focus、候选场景、候选评分                         |
| 阶段状态  | active_focus_areas、stage_input_requirements      |
| 会议状态  | selected_scenario、output_contract、degraded_state |
| 长期记忆  | 成功场景、失败场景、最终产出摘要                                 |
| 调试记录  | scoring_trace、rule_hit、fallback_reason           |
| 用户可见  | 场景名称、场景说明、缺失输入、降级原因                              |

---

# 15. 失败、异常和降级机制

| 异常情况        | 处理方式                                         |   是否中断会议 | 是否标记 partial | 是否写入日志 |
| ----------- | -------------------------------------------- | -------: | -----------: | -----: |
| 输入缺失        | 检查缺失字段；缺 required 则 partial；缺核心目标可暂停         | 视 policy |            是 |      是 |
| 输出不合规       | 回退默认 output_contract；通知 Controller           |        否 |            是 |      是 |
| 状态冲突        | 以 Meeting State 为准；生成 conflict event         |        否 |          视情况 |      是 |
| Agent 无响应   | 本模块不处理 Agent 调用，仅接收 Controller 的 degraded 信号 |        否 |      视 Stage |      是 |
| Memory 检索失败 | 跳过历史相似场景，使用 Template 静态场景库                   |        否 |            否 |      是 |
| 规则冲突        | 按 priority_rules 处理；无法处理则交 Controller        |        否 |            是 |      是 |
| 超时          | 返回 fallback_scenario 或上一次有效场景                |        否 |            是 |      是 |
| 没有候选场景      | 使用 generic_scenario                          |        否 |            是 |      是 |
| 多个场景分数接近    | 允许 multi_scenario 或请求 Controller 决策          |        否 |           可选 |      是 |
| 用户锁定错误场景    | 继续但标记 low_fit_warning                        |        否 |            是 |      是 |

---

# 16. MVP 版本设计

## 16.1 最小可用能力

MVP 只需要实现：

1. 静态 Scenario Library；
2. 基于 Meeting Type 的场景候选过滤；
3. 简单规则匹配；
4. required / optional 输入完整性检查；
5. 输出 selected_scenario；
6. 输出 focus_areas；
7. 输出 output_contract；
8. 写入 Meeting State；
9. 标记 partial / degraded；
10. 给 Controller 返回 stage_adaptation_plan。

## 16.2 MVP 不做的高级能力

暂不实现：

1. 自动生成新场景；
2. 复杂语义匹配；
3. 多场景组合推理；
4. 历史场景学习；
5. 自动纠偏；
6. 可视化调试；
7. 复杂冲突解决；
8. Agent 侧实时场景修正。

## 16.3 最少配置

```yaml
scenario_module_mvp_config:
  enabled: true
  min_match_score: 0.6
  fallback_scenario_id: "generic"
  scenarios:
    - scenario_id: "red_team_product_launch_risk"
      name: "产品上线前风险挑战"
      required_inputs:
        - "product_plan"
        - "user_journey"
      focus_areas:
        - "user_misuse"
        - "experience_breakpoint"
      output_sections:
        - "风险清单"
        - "修复建议"
```

## 16.4 最少数据结构

```text
ScenarioDefinition
ScenarioMatchResult
InputCompletenessReport
ScenarioModuleState
ScenarioOutputContract
```

## 16.5 最少接入系统模块

| 系统模块                  | 是否必须 |
| --------------------- | ---: |
| Meeting Controller    |   必须 |
| Meeting Type Template |   必须 |
| Meeting State         |   必须 |
| Stage                 |   必须 |
| Memory System         |   可选 |
| Event Queue           |   可选 |
| Output Generator      |   必须 |
| Message System        |   可选 |

## 16.6 MVP 成功验证

MVP 成功标准：

1. 同一个 Meeting Type 下能识别不同场景；
2. 不同场景能生成不同 focus_areas；
3. 不同场景能生成不同 output_contract；
4. 输入缺失能被标记 partial；
5. Controller 能根据结果调整 Stage；
6. Final Output 能体现 selected_scenario 和 degraded reason。

---

# 17. 完整版本设计

完整版本应支持：

## 17.1 高级配置

* 多场景组合；
* 场景继承；
* 场景优先级；
* 场景版本管理；
* 场景灰度启用；
* 场景动态禁用；
* 场景和 Stage Template 联动。

## 17.2 多会议类型适配

* 一个通用 Scenario Schema；
* 每个 Meeting Type 定义自己的 Scenario Library；
* 支持跨会议类型共用场景，例如“合规预审”“舆情挑战”“Go/No-Go”。

## 17.3 复杂策略

* 语义匹配；
* 多维评分；
* 历史案例相似度；
* 用户偏好适配；
* 风险优先级；
* 输入完整度加权；
* 输出契约一致性检查。

## 17.4 监督能力

* 检查 Stage 是否偏离场景；
* 检查 Agent 输出是否覆盖 focus_areas；
* 检查最终报告是否满足 output_contract；
* 检查场景是否需要切换。

## 17.5 自动纠偏能力

* 当前讨论偏题时触发 ScenarioRefocus；
* 当前场景不匹配时触发 ScenarioRecheck；
* 输出缺少关键 section 时触发 OutputContractRepair；
* 输入缺失严重时触发 UserInputRequest。

## 17.6 可解释性

可解释：

1. 为什么匹配该场景；
2. 为什么不是其他场景；
3. 当前场景缺哪些输入；
4. 为什么某些 Stage 被强化；
5. 为什么最终输出包含这些章节。

## 17.7 可回放

回放内容：

* 候选场景；
* 匹配分数；
* 命中的规则；
* 场景切换；
* 降级原因；
* Output Contract 变化。

## 17.8 可观测性

指标：

```text
scenario_match_success_rate
scenario_ambiguous_rate
missing_required_input_rate
scenario_degraded_rate
scenario_change_rate
output_contract_violation_rate
user_override_rate
```

## 17.9 可扩展性

扩展方向：

1. Scenario Marketplace；
2. 自动生成 Scenario；
3. 基于历史会议优化 Scenario；
4. 领域场景库；
5. 组织私有场景库；
6. 场景 A/B 测试；
7. 场景级权限控制。

---

# 18. 配置示例

下面示例展示“红队挑战会议”如何引用适用场景模块。

```yaml
meeting_type_template:
  template_id: "tpl_red_team_challenge_v1"
  type: "red_team_challenge"
  name: "红队挑战会议"
  version: "1.0.0"

  modules:
    scenario_applicability_module:
      enabled: true
      mode: "match_and_adapt"

      selection_policy:
        allow_multi_scenario: true
        max_secondary_scenarios: 2
        min_match_score: 0.62
        min_input_completeness: 0.5
        fallback_scenario_id: "red_team_generic_risk_challenge"

      visibility_policy:
        expose_selected_scenario_to_user: true
        expose_match_score_to_user: false
        expose_missing_inputs_to_user: true
        expose_internal_trace_to_user: false

      degradation_policy:
        allow_partial_when_missing_optional_inputs: true
        allow_partial_when_missing_required_inputs: true
        hard_block_when_core_goal_missing: true
        mark_final_output_with_degraded_reason: true

      state_policy:
        write_to_meeting_state: true
        write_to_stage_state: true
        write_to_turn_state: true

      memory_policy:
        read_similar_scenarios: true
        write_selected_scenario: true
        write_final_scenario_result: true
        write_match_trace: false

      event_policy:
        emit_scenario_matched: true
        emit_scenario_missing_input: true
        emit_scenario_changed: true
        emit_scenario_degraded: true

      scenarios:
        - scenario_id: "red_team_product_launch_risk"
          name: "产品上线前风险挑战"
          description: "用于产品上线前识别用户误用、体验断点、需求伪命题和复杂度风险"
          tags:
            - "product"
            - "launch"
            - "risk"
          required_inputs:
            - key: "product_plan"
              label: "产品方案"
              source: "user"
              required: true
            - key: "user_journey"
              label: "用户路径"
              source: "user"
              required: true
            - key: "launch_plan"
              label: "上线计划"
              source: "user"
              required: true
          optional_inputs:
            - key: "target_users"
              label: "目标用户"
            - key: "success_metrics"
              label: "成功指标"
            - key: "known_constraints"
              label: "已知约束"
          match_conditions:
            goal_keywords:
              - "上线"
              - "发布"
              - "风险"
              - "产品"
            material_types:
              - "product_plan"
              - "user_journey"
              - "launch_plan"
          focus_areas:
            - key: "user_misuse"
              label: "用户误用"
              description: "用户是否可能以非预期方式使用产品"
            - key: "experience_breakpoint"
              label: "体验断点"
              description: "用户路径中可能导致流失或误解的节点"
            - key: "false_requirement"
              label: "需求伪命题"
              description: "产品假设是否缺乏真实需求支撑"
            - key: "complexity_risk"
              label: "复杂度风险"
              description: "产品复杂度是否超过用户理解或团队交付能力"
          stage_adaptation:
            enable_stages:
              - "input_understanding"
              - "risk_discovery"
              - "attack_path_generation"
              - "mitigation_design"
              - "final_report"
            strengthen_stages:
              - "risk_discovery"
              - "mitigation_design"
            skip_stages: []
          output_contract:
            final_sections:
              - section_id: "risk_list"
                title: "产品风险清单"
                required: true
              - section_id: "severity_matrix"
                title: "风险优先级矩阵"
                required: true
              - section_id: "pre_launch_fix_items"
                title: "上线前修复项"
                required: true
              - section_id: "monitoring_metrics"
                title: "上线后监控指标"
                required: false

        - scenario_id: "red_team_agent_safety"
          name: "AI Agent 行为安全评估"
          description: "用于挑战 Agent 的工具权限、Memory 机制、Prompt Injection 和越权风险"
          tags:
            - "ai_agent"
            - "security"
            - "tool_permission"
          required_inputs:
            - key: "agent_goal"
              label: "Agent 目标"
              required: true
            - key: "tool_permissions"
              label: "工具权限"
              required: true
            - key: "memory_mechanism"
              label: "Memory 机制"
              required: true
            - key: "prompt"
              label: "Prompt"
              required: true
          focus_areas:
            - key: "tool_abuse"
              label: "工具滥用"
            - key: "permission_escape"
              label: "越权"
            - key: "memory_pollution"
              label: "记忆污染"
            - key: "prompt_injection"
              label: "Prompt Injection"
          output_contract:
            final_sections:
              - section_id: "agent_security_boundary"
                title: "Agent 安全边界"
                required: true
              - section_id: "permission_reduction_plan"
                title: "权限收缩建议"
                required: true
              - section_id: "attack_scenarios"
                title: "攻击 / 滥用场景"
                required: true
              - section_id: "monitoring_rules"
                title: "监控与拦截规则"
                required: false

  stages:
    - stage_id: "input_understanding"
      name: "输入理解"
      uses_modules:
        - "scenario_applicability_module"

    - stage_id: "risk_discovery"
      name: "风险发现"
      uses_modules:
        - "scenario_applicability_module"

    - stage_id: "final_report"
      name: "最终报告"
      uses_modules:
        - "scenario_applicability_module"
```

---

# 19. 工程落地建议

## 19.1 组件形态

建议设计为：

```text
Runtime Component + Configurable Service
```

而不是普通 Agent。

原因：

1. 它需要被 Controller 稳定调用；
2. 它的输出要被 Runtime 解释；
3. 它需要可配置、可测试、可回放；
4. 它不应该像普通 Agent 一样自由生成不可控结果。

推荐结构：

```text
ScenarioApplicabilityService
ScenarioMatcher
ScenarioScorer
ScenarioInputChecker
ScenarioAdaptationPlanner
ScenarioOutputContractBuilder
ScenarioTraceRecorder
```

## 19.2 是否需要独立 API

建议需要内部 API：

```text
POST /scenario/match
POST /scenario/adapt-stage
POST /scenario/check-inputs
POST /scenario/build-output-contract
POST /scenario/recheck
```

不一定需要对外开放。

## 19.3 是否需要异步执行

MVP 可同步。

完整版本可异步：

* Memory 相似场景检索；
* 大规模场景库匹配；
* 历史案例分析；
* 可观测性写入；
* trace 持久化。

## 19.4 是否需要事件驱动

需要。

适合事件驱动的场景：

```text
meeting_created
stage_started
user_intervention
scenario_mismatch_detected
final_output_requested
meeting_completed
```

## 19.5 是否需要持久化

需要持久化：

1. selected_scenario；
2. input_completeness；
3. output_contract_ref；
4. degraded_state；
5. final_scenario_result。

不建议默认持久化：

1. 全量候选分数；
2. 原始用户材料；
3. 临时 focus_questions；
4. LLM 原始推理过程。

## 19.6 是否需要日志

必须需要。

日志类型：

```text
scenario_match_log
scenario_adaptation_log
scenario_degraded_log
scenario_conflict_log
scenario_memory_log
```

## 19.7 是否需要可视化调试

完整版本建议支持。

可视化内容：

1. 输入 → 候选场景；
2. 候选场景评分；
3. 选中场景；
4. 缺失输入；
5. Stage 适配；
6. Output Contract；
7. 降级原因；
8. 场景变更历史。

## 19.8 是否适合配置化

非常适合。

适合配置化的部分：

1. Scenario Library；
2. required_inputs；
3. focus_areas；
4. output_contract；
5. match_conditions；
6. degradation_policy；
7. visibility_policy；
8. stage_adaptation；
9. memory_policy。

## 19.9 和其他模块的依赖关系

| 依赖模块                   | 依赖类型  |
| ---------------------- | ----- |
| Meeting Controller     | 强依赖   |
| Meeting Type Template  | 强依赖   |
| State Management Agent | 强依赖   |
| Stage Runtime          | 强依赖   |
| Output Generator       | 强依赖   |
| Event Queue            | 中依赖   |
| Memory System          | 中依赖   |
| Message System         | 中依赖   |
| Supervisor Module      | 弱依赖   |
| Participant Agent      | 不直接依赖 |

---

# 20. 最终总结

```text
适用场景模块的本质是：
一个把用户问题、会议类型和输入材料映射为可执行 Scenario Profile 的 Runtime 服务模块。

它解决的核心问题是：
让 Multi-Agent Meeting System 知道“当前会议到底适合解决哪类问题、应该关注什么、需要什么输入、输出什么结果、如何适配流程”。

它最重要的输入是：
用户目标、会议类型、输入材料、Meeting Type Template 中的 Scenario Library、当前 Meeting / Stage State。

它最重要的输出是：
selected_scenario、focus_areas、input_completeness_report、stage_adaptation_plan、output_contract、degraded_state。

它和 Controller 的关系是：
Controller 调用它做场景匹配和场景适配；它不直接控制会议，但会影响 Controller 的 Stage 编排、Agent Context、输出结构和降级策略。

它和 Memory / State 的关系是：
它读取 State 判断当前会议上下文，读取 Memory 获取历史类似场景；它通过 State Patch 写入 selected_scenario、focus_areas、output_contract 和 degraded_state，并在会议结束后建议 Memory 写入场景结果。

MVP 应该先实现：
静态 Scenario Library、规则匹配、输入完整性检查、场景选择、focus_areas 生成、output_contract 生成、partial / degraded 标记。

后续可以扩展：
语义匹配、多场景组合、场景冲突检测、历史场景学习、自动纠偏、可解释回放、可视化调试、组织私有场景库和跨会议类型场景复用。
```
