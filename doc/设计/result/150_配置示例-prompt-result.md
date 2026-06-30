下面是聚合、抽象、规范化后的「配置示例 模块」设计文档。

# Multi-Agent Meeting System：配置示例模块设计文档

## 0. 先统一你提供资料中的问题

你给出的示例已经覆盖了决策会议、剧情推演、圆桌会议、沙盒推演、红队挑战会议五类典型配置，但其中存在一些需要统一的地方：

| 问题                              | 表现                                                                              | 统一方案                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 配置层级不一致                         | 有的以 `decision_meeting_template` 开头，有的以 `meeting_config` 开头，有的直接写 `meeting_type` | 统一为 `meeting_type_template` + `config_example_pack` + `runtime_instance_seed` 三层        |
| Stage 字段命名不统一                   | `completion_rule` / `completion_criteria` / `required_output` 混用                | 统一为 `completion_rule.required_outputs`                                                  |
| Agent 引用不统一                     | `participant_refs` / `participant_actor_refs` / `participants.refs`             | 统一为 `participant_refs`，只引用 Agent ID、标签、能力、状态引用                                          |
| Service Agent 与 Supervisor 边界不清 | 有些 Supervisor 放在 `service_agents`，有些单独放 `supervisors`                           | Supervisor 统一视为一种特殊 Service Agent，但配置上可单独声明 `supervisor_rules`                          |
| State Rule 粒度不统一                | 有的按 layer，有的按字段，有的按权限                                                           | 统一为 `state_rules.layers` + `state_rules.write_policy` + `state_rules.validation_policy` |
| Output Rule 不统一                 | `include` / `exclude` / `final_result_required_sections` 混用                     | 统一为 `output_rules.required_sections`、`hidden_sections`、`exposure_policy`                |
| 示例与模板边界不清                       | 有的配置像模板，有的像实例，有的像运行时状态                                                          | 配置示例模块要明确区分：模板示例、实例种子、运行时覆盖、测试样例                                                        |
| 安全会议配置缺少策略等级归一                  | 红队会议有 `safety_level`，其他会议没有类似字段                                                 | 统一引入 `policy_profile`，例如 `default`、`strict`、`creative`、`simulation`、`safety_strict`     |

---

## 1. 模块一句话定义

```text
配置示例 模块是一个用于沉淀、规范、校验和复用不同 Meeting Type 配置蓝图的通用服务模块，它负责把抽象会议设计转化为可引用、可实例化、可验证、可测试的工程配置样例。
```

它不是单纯的“文档示例集合”，而是一个面向产品设计、工程实现、模板复用、运行时创建和测试验证的配置蓝图模块。

---

## 2. 模块在系统中的位置

配置示例模块主要属于：

| 系统层级               | 是否属于 | 说明                                                 |
| ------------------ | ---: | -------------------------------------------------- |
| Meeting 管理层        |    是 | 为 Meeting 创建、模板选择、实例初始化提供配置蓝图                      |
| Runtime 控制层        | 间接属于 | 不直接执行 Runtime，但为 Controller 提供执行配置                 |
| Agent 服务层          |    是 | 声明需要哪些 Service Agent、Skill、Supervisor，而不实现具体 Agent |
| 监督 / 评估层           |    是 | 声明监督规则、阻断规则、降级规则                                   |
| Memory / Context 层 |    是 | 声明哪些配置、结果、状态可以写入 Memory                            |
| Output / Report 层  |    是 | 声明最终输出格式、隐藏字段、必需章节                                 |
| 配置 / 策略层           | 核心属于 | 它的本质就是配置蓝图、策略模板和示例包管理                              |

### 和核心对象的关系

| 对象                     | 关系                                                                                           |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| Meeting Controller     | Controller 在创建 Meeting、选择 Meeting Type、实例化 Stage、校验配置时调用该模块                                  |
| Meeting Type Template  | 配置示例模块为 Meeting Type Template 提供标准样例、默认字段、可选策略和测试样例                                          |
| Meeting Instance       | 从配置示例中生成实例化种子，例如 meeting_goal、stage_plan、agent_refs、policy_profile                           |
| Stage                  | 为每个 Stage 提供 stage_id、stage_type、required_agents、required_skills、completion_rule、output_rule |
| Turn                   | 对 turn_mode 类型会议提供 turn_structure、max_turns、stop_conditions、turn_output_schema               |
| Participant Agent      | 只引用参与者 Agent，不定义其人格、Prompt、业务立场                                                              |
| Service Agent          | 声明服务型 Agent 的 ID、类型、能力要求和绑定规则                                                                |
| Message System         | 定义配置相关消息，如配置请求、校验结果、实例化建议、配置错误                                                               |
| Event Queue            | 产生配置加载、配置校验、配置实例化、配置降级等事件                                                                    |
| Memory System          | 保存可复用配置模式、成功案例、模板版本和配置迁移记录                                                                   |
| State Management Agent | 负责把配置选择结果、校验结果、实例化结果写入 State                                                                 |
| Output Generator       | 使用该模块提供的 output_rules 生成最终报告格式                                                               |

---

## 3. 为什么需要这个模块

### 3.1 产品角度

没有配置示例模块，会出现以下问题：

| 问题              | 后果                                       |
| --------------- | ---------------------------------------- |
| 不同会议类型配置各写各的    | 产品形态难以统一，用户体验不一致                         |
| Meeting 创建依赖硬编码 | 新增会议类型成本高                                |
| Stage 流程不可复用    | 每次都要重新设计流程                               |
| Agent 引用方式不统一   | 无法稳定匹配 Participant Agent 和 Service Agent |
| Output 格式不稳定    | 最终报告难以比较、复盘、导出                           |
| 监督规则散落          | 红队、剧情、决策、沙盘等会议无法共享监督机制                   |
| 用户看不到可理解配置      | 难以解释“为什么系统这么组织会议”                        |
| 示例无法转化为实例       | 配置只能当文档，不能参与 Runtime                     |

### 3.2 工程角度

配置示例模块需要独立出来，因为它可以：

| 工程价值              | 说明                                 |
| ----------------- | ---------------------------------- |
| 降低 Controller 复杂度 | Controller 只负责执行，不负责内置所有会议配置       |
| 避免配置逻辑散落          | Stage、Agent、Output、Policy 统一从配置包读取 |
| 支持多会议类型复用         | 同一套字段模型适配决策、推演、红队、头脑风暴等            |
| 支持配置校验            | 在会议开始前发现缺失字段、规则冲突、Skill 不匹配        |
| 支持状态隔离            | 模板配置、实例配置、运行时状态分离                  |
| 支持调试和回放           | 每次 Meeting 都能记录使用了哪个配置版本           |
| 支持模板演进            | 配置可以版本化、迁移、对比                      |
| 支持自动化测试           | 配置示例可以作为测试 Fixture 使用              |

---

## 4. 模块核心职责

| 职责               | 说明                                                        | 输入                                 | 输出                           | 触发时机                    |
| ---------------- | --------------------------------------------------------- | ---------------------------------- | ---------------------------- | ----------------------- |
| 配置示例注册           | 注册不同 Meeting Type 的标准配置示例包                                | Meeting Type、示例 YAML、版本信息          | `config_example_pack`        | 新增或更新会议类型时              |
| 配置结构规范化          | 把不同风格配置统一为标准结构                                            | 原始配置片段                             | 标准化配置对象                      | 配置导入时                   |
| 配置校验             | 检查字段完整性、Stage 合法性、Agent 引用、Skill 引用、规则冲突                  | 配置包、Schema、Registry                | `validation_result`          | Meeting 创建前、模板发布前       |
| 示例匹配             | 根据用户意图、会议类型、场景选择合适配置示例                                    | 用户请求、Meeting Type、约束               | 推荐配置示例 ID                    | Meeting Type 推荐后        |
| 实例化种子生成          | 从配置示例生成 Meeting Instance 的初始化配置                           | 示例包、用户输入、默认策略                      | `runtime_instance_seed`      | 创建 Meeting Instance 时   |
| Stage 配置展开       | 生成 Stage 列表、Stage 输入输出规则、完成规则                             | Meeting Type Template、配置示例         | `stage_blueprint_list`       | Controller 准备运行 Stage 前 |
| Service Agent 绑定 | 声明当前会议需要哪些 Service Agent 和 Skill                          | 配置示例、Agent Registry、Skill Registry | `service_agent_binding_plan` | Meeting 初始化时            |
| Participant 引用约束 | 声明参与者匹配方式，只引用标签和 ID，不定义人格                                 | participant_refs、required_tags     | `participant_match_rule`     | Participant 匹配时         |
| 策略包装配            | 组装 speaking、state、memory、output、visibility、supervisor 等策略 | Policy Registry、示例配置               | `policy_bundle`              | 会议实例化时                  |
| 降级配置生成           | 在配置不完整时生成可运行的 degraded 配置                                 | validation_result、fallback rules   | `degraded_config_patch`      | 校验失败但可继续时               |
| 用户可见示例渲染         | 将内部配置转成用户可理解的说明                                           | 标准化配置、exposure_policy              | 配置说明、预览文档                    | 用户查看会议配置时               |
| 测试样例生成           | 把配置示例转为工程测试 Fixture                                       | config_example_pack                | `test_fixture`               | CI、回归测试、模板测试时           |

---

## 5. 模块不负责什么

```text
该模块不负责：
1. 不负责执行会议流程，执行由 Meeting Controller 负责。
2. 不负责生成 Participant Agent 的人格、Prompt、记忆、角色设定。
3. 不负责 Service Agent 的具体推理，只声明需要哪些 Service Agent 和 Skill。
4. 不负责直接修改 State，State 写入由 State Management Agent 执行。
5. 不负责长期 Memory 的实际存储，只声明 Memory 写入规则和候选内容。
6. 不负责最终报告内容生成，最终报告由 Output Generator / Output Synthesizer 负责。
7. 不负责 Judge / Supervisor 的具体判断过程，只声明监督规则、检查点和阻断策略。
8. 不负责 Tool 的真实调用，只声明某类 Stage 或 Agent 需要哪些 Tool 能力。
9. 不负责运行时调度发言，只声明 speaking_strategy 和 turn_policy。
10. 不负责决定会议最终结论，只提供输出格式和决策方法配置。
```

### 和其他模块的边界

| 模块                     | 配置示例模块负责                    | 对方模块负责                           |
| ---------------------- | --------------------------- | -------------------------------- |
| Meeting Controller     | 提供可执行配置蓝图                   | 执行 Stage、调度 Agent、控制 Runtime     |
| Participant Agent      | 提供引用规则和标签要求                 | 生成观点、行动、角色回应                     |
| Service Agent          | 声明服务 Agent ID、类型、Skill      | 执行解析、评估、监督、总结等任务                 |
| Memory System          | 声明写入规则、候选内容                 | 存储、检索、压缩、版本管理                    |
| State Management Agent | 提供 State layer、写入策略         | 应用 patch、校验版本、提交状态               |
| Output Generator       | 提供 output schema、隐藏字段       | 生成最终用户可见报告                       |
| Supervisor             | 提供 check item、blocking rule | 执行监督检查、给出 warning/blocking issue |

---

## 6. 核心概念抽象

| 概念                          | 定义                           | 作用                                             | 是否入 State | 是否入 Memory | 是否用户可见 |
| --------------------------- | ---------------------------- | ---------------------------------------------- | --------: | ---------: | -----: |
| Config Example Pack         | 某个 Meeting Type 的完整配置示例包     | 作为模板、实例化、测试的基础                                 |         是 |          是 |   部分可见 |
| Meeting Type Config Profile | 某类会议的配置风格                    | 区分决策、红队、推演、沙盘等配置差异                             |         是 |          是 |     可见 |
| Runtime Instance Seed       | 从示例生成的 Meeting Instance 初始配置 | 创建会议实例                                         |         是 |          否 |   部分可见 |
| Stage Blueprint             | Stage 的配置蓝图                  | 定义阶段执行结构                                       |         是 |          是 |   部分可见 |
| Turn Blueprint              | Turn Mode 的回合结构配置            | 支持沙盘、推演、多轮讨论                                   |         是 |          是 |   部分可见 |
| Participant Ref             | 参与者引用                        | 引用已有 Agent，不定义 Agent                           |         是 |          否 |     可见 |
| Service Agent Binding       | 服务 Agent 绑定计划                | 指定所需服务能力                                       |         是 |          是 |   部分可见 |
| Skill Requirement           | Skill 要求                     | 用于匹配 Agent 能力                                  |         是 |          是 |   部分可见 |
| Policy Bundle               | 策略集合                         | 统一 speaking、state、memory、output、supervisor 等规则 |         是 |          是 |   部分可见 |
| Validation Result           | 配置校验结果                       | 判断配置是否可运行                                      |         是 |          否 |   部分可见 |
| Degraded Config Patch       | 降级配置补丁                       | 在配置不完整时继续运行                                    |         是 |          否 |   内部可见 |
| Exposure Policy             | 可见性策略                        | 控制哪些配置对用户展示                                    |         是 |          是 |      否 |
| Config Version              | 配置版本                         | 支持回放、调试、迁移                                     |         是 |          是 |   内部可见 |
| Test Fixture                | 测试样例                         | 用于工程测试和回归验证                                    |         否 |          是 |      否 |
| Config Diff                 | 配置差异                         | 比较模板版本或实例覆盖                                    |         是 |          是 |   内部可见 |

---

## 7. 数据结构设计

### 7.1 Module Config

```yaml
config_example_module_config:
  module_name: "config_example_module" # 必填，系统生成
  enabled: true # 必填，系统 / 管理员配置

  registry:
    example_pack_registry_ref: "registry.config_examples" # 必填，系统提供
    meeting_type_registry_ref: "registry.meeting_types" # 必填，系统提供
    skill_registry_ref: "registry.skills" # 必填，系统提供
    service_agent_registry_ref: "registry.service_agents" # 必填，系统提供
    policy_registry_ref: "registry.policies" # 可选，系统提供

  default_policy:
    schema_validation: "strict_before_publish_lenient_before_runtime" # 必填
    unknown_field_policy: "warn_and_preserve" # 必填
    missing_optional_policy: "fill_with_default" # 必填
    missing_required_policy: "mark_degraded_or_block" # 必填
    version_policy: "semver_required" # 必填

  exposure_policy:
    user_visible_fields:
      - "meeting_type"
      - "description"
      - "meeting_goal"
      - "stages.name"
      - "stages.goal"
      - "output_rules.required_sections"
    hidden_fields:
      - "service_agent_internal_prompts"
      - "private_routing_scores"
      - "supervisor_internal_context"
      - "raw_validation_trace"

  persistence_policy:
    persist_example_pack: true
    persist_validation_result: true
    persist_runtime_seed_snapshot: true
    persist_raw_import: false
```

### 7.2 Module State

```yaml
config_example_module_state:
  module_status: "ready" # 系统生成
  loaded_example_packs:
    - example_pack_id: "decision_meeting_ai_collaboration_feature_v1"
      meeting_type: "multi_option_decision"
      version: "1.0.0"
      status: "validated"

  active_binding:
    meeting_id: "meeting_001" # 可选，系统生成
    selected_example_pack_id: "decision_meeting_ai_collaboration_feature_v1"
    selected_profile: "decision_standard"
    runtime_seed_ref: "state.runtime_seed.meeting_001"
    validation_result_ref: "state.validation.meeting_001"

  validation_cache:
    last_validated_at: "2026-06-29T00:00:00+08:00"
    last_result_status: "pass"
    issue_count: 0

  degraded_state:
    is_degraded: false
    degraded_reasons: []
    applied_fallbacks: []
```

### 7.3 Module Input

```yaml
config_example_module_input:
  request_id: "cfg_req_001" # 必填，系统生成
  request_type: "select_and_instantiate" # 必填，系统生成
  source:
    source_type: "meeting_controller" # 必填
    source_id: "meeting_controller"

  user_input:
    topic: "是否应该为新的 AI 产品增加多人协作功能" # 可选，用户提供
    goal: "判断是否应该增加多人协作功能" # 可选，用户提供
    constraints: [] # 可选，用户提供

  meeting_context:
    meeting_type: "multi_option_decision" # 可选，系统推荐
    candidate_meeting_types:
      - "multi_option_decision"
      - "decision_roundtable"
    policy_profile: "decision_standard"

  runtime_context:
    meeting_id: "meeting_001" # 可选，系统生成
    current_stage_id: null
    existing_participant_refs: []
    available_service_agents: []
```

### 7.4 Module Output

```yaml
config_example_module_output:
  request_id: "cfg_req_001"
  status: "success" # success | partial | failed
  selected_example_pack:
    example_pack_id: "decision_meeting_ai_collaboration_feature_v1"
    meeting_type: "multi_option_decision"
    version: "1.0.0"
    match_score: 0.91

  runtime_instance_seed:
    meeting_type: "multi_option_decision"
    meeting_goal: "判断是否应该增加多人协作功能，并输出推荐方案、理由、风险、关键假设和后续行动"
    stage_blueprints_ref: "state.stage_blueprints.meeting_001"
    service_agent_binding_ref: "state.service_agent_bindings.meeting_001"
    policy_bundle_ref: "state.policy_bundle.meeting_001"
    output_rules_ref: "state.output_rules.meeting_001"

  validation_result:
    status: "pass"
    blocking_issues: []
    warnings: []

  controller_instruction:
    action: "continue_meeting_creation"
    next_event: "meeting.instance.seed_ready"
```

### 7.5 Module Event

```yaml
config_example_module_event:
  event_id: "evt_cfg_001"
  event_type: "config_example.selected"
  timestamp: "2026-06-29T00:00:00+08:00"
  source_module: "config_example_module"
  target:
    type: "meeting_controller"
    id: "meeting_controller"
  payload:
    meeting_id: "meeting_001"
    example_pack_id: "decision_meeting_ai_collaboration_feature_v1"
    validation_status: "pass"
  visibility: "internal"
```

常见事件类型：

```yaml
event_types:
  - config_example.import_requested
  - config_example.normalized
  - config_example.validation_requested
  - config_example.validated
  - config_example.validation_failed
  - config_example.selected
  - config_example.runtime_seed_generated
  - config_example.degraded_patch_generated
  - config_example.version_migration_required
  - config_example.user_preview_requested
```

### 7.6 Module Message

```yaml
config_example_module_message:
  message_id: "msg_cfg_001"
  message_type: "config_validation_result"
  sender: "config_example_module"
  receiver: "meeting_controller"
  payload:
    status: "partial"
    summary: "配置可运行，但缺少 optional legal participant tag"
    issues:
      - issue_id: "CFG-WARN-001"
        severity: "warning"
        field_path: "participant_matching.optional_tags"
        message: "optional tag legal not bound to any participant"
  user_visible: false
```

### 7.7 Module Result

```yaml
config_example_module_result:
  result_id: "cfg_result_001"
  meeting_id: "meeting_001"
  result_type: "runtime_config_bundle"
  status: "success"
  artifacts:
    normalized_config_ref: "artifact.config.normalized.meeting_001"
    runtime_seed_ref: "artifact.config.seed.meeting_001"
    validation_report_ref: "artifact.config.validation.meeting_001"
    user_preview_ref: "artifact.config.preview.meeting_001"
  created_at: "2026-06-29T00:00:00+08:00"
```

### 7.8 Module Error / Degraded State

```yaml
config_example_module_error:
  error_id: "cfg_err_001"
  error_type: "missing_required_stage_output"
  severity: "blocking" # info | warning | degraded | blocking
  field_path: "stages[3].completion_rule.required_outputs"
  message: "Stage 缺少 required_outputs"
  suggested_fallback:
    action: "inject_default_completion_rule"
    default_value:
      required_outputs:
        - "stage_output"
      allow_partial: true
  can_continue: true
  mark_partial: true
```

---

## 8. 输入与输出设计

### 8.1 输入

| 输入来源                | 输入内容                                                      | 用途            |
| ------------------- | --------------------------------------------------------- | ------------- |
| 用户输入                | topic、goal、constraints、meeting preference                 | 匹配合适配置示例      |
| Meeting Template 输入 | meeting_type、default_stages、policy_profile                | 生成标准配置        |
| Meeting Instance 输入 | meeting_id、当前状态、用户覆盖项                                     | 生成运行时实例配置     |
| Stage 输入            | current_stage_id、stage_type、completion_rule               | 校验 Stage 可执行性 |
| Agent Message 输入    | Service Agent 能力声明、Participant 引用                         | 校验 Agent 绑定   |
| Memory 输入           | 历史成功配置、常用模板、配置迁移记录                                        | 推荐更合适配置       |
| State 输入            | meeting_state、stage_state、policy_state                    | 避免配置与当前状态冲突   |
| Event 输入            | config_requested、meeting_type_selected、stage_plan_changed | 触发配置选择或重校验    |

### 8.2 输出

| 输出对象             | 输出内容                                                  | 是否用户可见 |
| ---------------- | ----------------------------------------------------- | -----: |
| Controller       | runtime seed、validation result、next action            |      否 |
| Stage            | stage_blueprint、completion_rule、required_skills       |     部分 |
| Agent            | agent_binding、skill_requirement、context_visibility    |      否 |
| Memory           | reusable_config_pattern、template_version、success_case |      否 |
| Output Generator | output_rules、required_sections、hidden_sections        |      否 |
| 用户               | 配置预览、会议结构说明、可编辑项说明                                    |      是 |
| 系统内部             | validation trace、config diff、fallback patch           |      否 |

---

## 9. 运行流程设计

```text
Step 1：接收配置请求
```

触发条件：

* 用户创建 Meeting
* Controller 需要实例化 Meeting Type
* Meeting Type 推荐完成
* Stage Plan 发生变化
* 用户请求查看配置预览

处理逻辑：

* 读取用户目标、会议类型、约束、已有 Agent 引用
* 生成 `config_example_module_input`

产物：

* `config_example.request_received`

异常处理：

* 用户输入不足时允许继续，标记 `partial_input`

---

```text
Step 2：解析当前 Meeting / Stage 状态
```

处理逻辑：

* 读取 Meeting Instance 当前状态
* 判断是否是新建会议、已有会议重配置、Stage 局部覆盖
* 检查当前配置是否已经绑定过 example pack

产物：

* `runtime_context_summary`

异常处理：

* State 读取失败时使用 Meeting Template 默认配置，标记 degraded

---

```text
Step 3：匹配配置示例包
```

处理逻辑：

* 根据 meeting_type、topic、goal、policy_profile 选择配置示例
* 优先级：显式指定 > Meeting Type 匹配 > 场景语义匹配 > 默认模板

产物：

* `selected_example_pack`

异常处理：

* 找不到完全匹配时使用 closest template
* 找不到任何模板时使用 generic_meeting_template

---

```text
Step 4：规范化配置结构
```

处理逻辑：

* 把不同字段名归一
* 生成标准结构：metadata、participant_refs、stages、service_agents、policies、state_rules、output_rules

产物：

* `normalized_config`

异常处理：

* 未知字段保留但标记 warning
* 冲突字段按优先级合并

---

```text
Step 5：执行配置校验
```

处理逻辑：

* 校验必填字段
* 校验 Stage 输出是否完整
* 校验 Service Agent 是否存在
* 校验 Skill 是否可匹配
* 校验 Supervisor blocking rule 是否合理
* 校验 output_rules 是否覆盖最终输出

产物：

* `validation_result`

异常处理：

* blocking issue：暂停创建或请求 fallback
* warning：继续创建并记录
* degraded：继续创建但标记 partial

---

```text
Step 6：生成 Runtime Instance Seed
```

处理逻辑：

* 生成 Meeting Instance 初始化配置
* 生成 Stage Blueprint
* 生成 Service Agent Binding
* 生成 Policy Bundle
* 生成 Output Rule Bundle

产物：

* `runtime_instance_seed`

异常处理：

* 缺失 optional Agent 时跳过
* 缺失 required Service Agent 时降级或阻断

---

```text
Step 7：写入 State / Memory
```

处理逻辑：

* 不直接写 State，而是生成 State Patch
* 由 State Management Agent 提交
* 可复用配置模式写入 Memory 候选

产物：

* `state_patch_proposal`
* `memory_commit_candidate`

异常处理：

* State 写入失败时返回 Controller，阻止 Meeting start

---

```text
Step 8：向 Controller 返回结果
```

处理逻辑：

* 返回配置包引用
* 返回校验状态
* 返回下一步建议

产物：

* `config_example_module_output`

异常处理：

* 如果无法生成可运行配置，Controller 进入 `creation_failed` 或 `manual_config_required`

---

```text
Step 9：必要时触发后续 Event
```

可能事件：

* `meeting.instance.seed_ready`
* `stage.blueprint.ready`
* `service_agent.binding_required`
* `config.validation.warning`
* `config.degraded_mode.enabled`
* `config.user_preview.ready`

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                 | 需要增强的能力             | 典型输入         | 典型输出     |
| ------ | ---------------------- | ------------------- | ------------ | -------- |
| 创意推进   | 提供发散、聚类、收敛、可行性评估配置     | 创意阶段模板、发散/收敛策略      | 创意主题、目标方向、约束 | 创意扩展配置包  |
| 方案评审   | 提供评审维度、评分、风险、改进建议配置    | 评价标准、证据映射、风险分层      | 方案文档、评审目标    | 方案评审模板种子 |
| 红队挑战会议 | 提供安全边界、禁止输出、风险评分、降级规则  | 安全策略、合规监督、危险内容降级    | 被挑战系统描述      | 红队防御性配置包 |
| 剧情推演   | 提供剧情候选、因果链、一致性检查配置     | 时间线、角色认知边界、世界观约束    | 剧情状态、推演目标    | 剧情推演配置包  |
| 决策会议   | 提供候选方案、评价标准、权重、决策方法配置  | 多标准决策、假设检查、共识收敛     | 决策问题、候选方案    | 决策会议实例种子 |
| 历史人物扮演 | 提供时代边界、史实一致性、语言风格监督配置  | 历史时间线、时代知识边界        | 历史人物、时间点、议题  | 历史扮演配置包  |
| 沙盒推演   | 提供 Actor、资源、回合、行动-反应配置 | Turn Mode、状态更新、因果监督 | 参与方、局势、资源    | 沙盒推演运行配置 |
| 头脑风暴   | 提供观点生成、主题聚类、优先级筛选配置    | 多样性控制、重复检测、收敛策略     | 主题、目标、限制     | 头脑风暴模板种子 |
| 小说人物模拟 | 提供人物状态、认知边界、剧情连续性配置    | 角色快照、章节版本、行为一致性     | 人物、章节、当前状态   | 人物模拟配置包  |
| 宣发方案评价 | 提供品牌、用户、创意、渠道、合规评估配置   | 品牌一致性、传播风险、受众匹配     | 宣发方案、目标用户    | 宣发评估配置包  |

---

## 11. 需要的 Skill 设计

| Skill                       | 作用                           | 输入                      | 输出                     | 适用场景        | 可复用性 |
| --------------------------- | ---------------------------- | ----------------------- | ---------------------- | ----------- | ---- |
| Config Schema Modeling      | 建模统一配置结构                     | 原始配置、Schema             | 标准 Schema              | 所有会议类型      | 高    |
| Config Normalization        | 归一不同字段命名和结构                  | 原始 YAML/JSON            | normalized_config      | 示例导入        | 高    |
| Example Pack Retrieval      | 检索合适示例包                      | meeting_type、goal       | example_pack           | Meeting 创建  | 高    |
| Meeting Type Config Mapping | 把 Meeting Type 映射到配置 Profile | meeting_type            | config_profile         | 模板选择        | 高    |
| Stage Blueprint Composition | 生成 Stage 配置蓝图                | stages config           | stage_blueprints       | Stage 初始化   | 高    |
| Turn Blueprint Composition  | 生成 Turn Mode 配置              | turn_structure          | turn_blueprint         | 沙盘、推演       | 中    |
| Service Agent Binding       | 绑定 Service Agent 要求          | service_agents、registry | binding_plan           | Runtime 初始化 | 高    |
| Participant Ref Binding     | 绑定参与者引用规则                    | participant_refs、tags   | participant_match_rule | 多 Agent 会议  | 高    |
| Policy Bundle Assembly      | 装配策略包                        | policy config           | policy_bundle          | 会议实例化       | 高    |
| Config Validation           | 校验配置完整性                      | normalized_config       | validation_result      | 发布/运行前      | 高    |
| Rule Conflict Detection     | 检查规则冲突                       | rules、policies          | conflict_report        | 策略复杂场景      | 高    |
| Degraded Config Generation  | 生成降级配置                       | validation_result       | fallback_patch         | 配置不完整时      | 高    |
| Runtime Seed Generation     | 生成实例化种子                      | config_pack、user input  | runtime_seed           | Meeting 创建  | 高    |
| Config Version Migration    | 配置版本迁移                       | old_config、schema       | migrated_config        | 模板升级        | 中    |
| User Preview Rendering      | 渲染用户可见配置说明                   | normalized_config       | preview                | 产品 UI       | 高    |
| Test Fixture Generation     | 生成测试样例                       | example_pack            | fixture                | 工程测试        | 中    |

---

## 12. Policy / Rule 设计

### 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "on_meeting_type_selected"
    condition:
      event_type: "meeting_type.selected"
    action:
      call_module: "config_example_module"
      request_type: "select_and_instantiate"

  - rule_id: "on_template_publish"
    condition:
      event_type: "meeting_type_template.publish_requested"
    action:
      call_module: "config_example_module"
      request_type: "validate_template"

  - rule_id: "on_user_preview_requested"
    condition:
      event_type: "config.preview_requested"
    action:
      request_type: "render_user_preview"
```

### 12.2 选择规则

```yaml
selection_rules:
  priority:
    - explicit_example_pack_id
    - meeting_type_exact_match
    - scenario_profile_match
    - policy_profile_match
    - generic_default_template

  tie_breaker:
    - higher_validation_score
    - newer_stable_version
    - closer_goal_match
    - lower_degraded_risk
```

### 12.3 优先级规则

```yaml
priority_rules:
  highest:
    - safety_policy
    - privacy_policy
    - state_write_policy
    - blocking_supervisor_rule
  medium:
    - stage_completion_rule
    - output_required_sections
    - participant_matching_rule
  lower:
    - speaking_strategy
    - display_preference
    - optional_tags
```

### 12.4 冲突处理规则

```yaml
conflict_rules:
  template_vs_instance_override:
    default: "instance_override_allowed_before_start"
    after_start: "only_runtime_patch_allowed"

  safety_conflict:
    rule: "strictest_policy_wins"

  output_conflict:
    rule: "required_sections_union"

  state_write_conflict:
    rule: "state_manager_only"

  stage_rule_conflict:
    rule: "controller_resolver_required"
```

### 12.5 降级规则

```yaml
degraded_rules:
  missing_optional_participant:
    action: "continue_with_warning"
    mark_partial: false

  missing_required_service_agent:
    action: "fallback_to_generic_service_agent_or_block"
    mark_partial: true

  missing_stage_completion_rule:
    action: "inject_default_completion_rule"
    mark_partial: true

  missing_output_rule:
    action: "use_meeting_type_default_output_rule"
    mark_partial: true

  schema_version_mismatch:
    action: "attempt_version_migration"
    mark_partial: true
```

### 12.6 完成判断规则

```yaml
completion_rules:
  config_selection_complete:
    required:
      - selected_example_pack_id
      - meeting_type
      - version

  validation_complete:
    required:
      - validation_status
      - blocking_issues
      - warnings

  runtime_seed_complete:
    required:
      - stage_blueprints
      - service_agent_bindings
      - policy_bundle
      - output_rules
```

### 12.7 可见性规则

```yaml
visibility_rules:
  user_visible:
    - meeting_type
    - meeting_goal
    - stage_names
    - participant_role_labels
    - output_required_sections
    - configurable_fields

  internal_only:
    - service_agent_internal_config
    - supervisor_private_context
    - routing_scores
    - raw_validation_trace
    - degraded_patch_details
```

### 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  write_allowed:
    - successful_config_pattern
    - meeting_type_template_version
    - reusable_policy_bundle
    - validated_stage_blueprint

  write_forbidden:
    - raw_user_sensitive_input
    - private_agent_prompt
    - supervisor_internal_trace
    - temporary_runtime_patch
```

### 12.9 写入 State 规则

```yaml
state_write_rules:
  write_entrypoint: "state_manager_only"
  module_can_write_directly: false
  allowed_state_patch:
    - selected_example_pack_ref
    - runtime_seed_ref
    - validation_result_ref
    - policy_bundle_ref
    - degraded_state
```

### 12.10 用户干预规则

```yaml
user_intervention_rules:
  before_start:
    editable:
      - meeting_goal
      - participant_refs
      - policy_profile
      - output_depth
      - optional_stages

  after_start:
    editable:
      - participant_refs
      - runtime_constraints
    immutable:
      - service_agent_bindings
      - meeting_type_template_id
      - core_stage_sequence
```

---

## 13. 和 Controller 的协作方式

### 13.1 Controller 什么时候调用它

Controller 在以下时机调用配置示例模块：

1. 用户创建 Meeting 时。
2. Meeting Type 推荐完成后。
3. Meeting Instance 初始化前。
4. Stage Plan 需要展开时。
5. 配置发生用户覆盖时。
6. 运行时需要降级配置时。
7. 用户请求查看会议配置说明时。
8. 工程侧发布新 Meeting Template 时。

### 13.2 Controller 给它什么输入

```yaml
controller_to_config_example_module:
  meeting_id: "meeting_001"
  request_type: "select_and_instantiate"
  user_request:
    topic: string
    goal: string
    constraints: array
  selected_meeting_type: string
  available_agents:
    participant_refs: array
    service_agent_refs: array
  current_state_refs:
    meeting_state_ref: string
    stage_state_ref: string
  policy_constraints:
    safety_level: string
    output_depth: string
```

### 13.3 它返回什么结果

```yaml
config_example_module_to_controller:
  status: "success | partial | failed"
  selected_example_pack_id: string
  runtime_instance_seed: object
  stage_blueprints: array
  service_agent_binding_plan: object
  policy_bundle: object
  validation_result: object
  next_action:
    type: "continue | pause | require_user_fix | fallback | abort"
```

### 13.4 Controller 如何解释它的结果

| 模块结果                       | Controller 动作                     |
| -------------------------- | --------------------------------- |
| success                    | 创建 Meeting Instance 并进入第一阶段       |
| partial                    | 创建 Meeting，但标记 degraded / partial |
| failed with fallback       | 使用 fallback config                |
| failed blocking            | 暂停创建或返回错误                         |
| version_migration_required | 触发配置迁移流程                          |
| user_confirmation_required | 请求用户确认可编辑字段                       |

### 13.5 它是否能主动触发 Event

可以，但只能触发配置相关事件，例如：

* `config.validation.warning`
* `config.degraded_mode.enabled`
* `config.runtime_seed.ready`
* `config.preview.ready`

它不能直接触发 Agent 发言，也不能直接推进 Stage。

### 13.6 它是否能修改 State

不能直接修改 State。

它只能生成：

```yaml
state_patch_proposal:
  patch_type: "config_binding_patch"
  target_state_layer: "meeting_state"
  patch_payload: object
```

然后由 State Management Agent 校验并提交。

### 13.7 它是否能影响 Stage 流程

可以间接影响：

* 决定 Stage 列表。
* 决定 Stage completion_rule。
* 决定 Stage required_agents。
* 决定 speaking_strategy。
* 决定 turn_structure。
* 决定 output_rules。

但真正执行和调度仍然由 Meeting Controller 负责。

### 13.8 它是否能终止 / 暂停 / 降级会议

它不能直接终止会议，但可以返回：

```yaml
controller_instruction:
  action: "pause_creation | mark_degraded | abort_creation_recommended"
  reason: string
```

最终是否暂停、终止、降级，由 Controller 执行。

---

## 14. 和 Memory / State 的关系

### 14.1 需要读哪些 State

| State                | 用途                  |
| -------------------- | ------------------- |
| meeting_state        | 判断 Meeting 类型、目标、状态 |
| stage_state          | 判断当前是否需要 Stage 局部配置 |
| agent_registry_state | 判断 Agent 引用是否存在     |
| skill_registry_state | 判断 Skill 是否可用       |
| policy_state         | 判断当前系统策略限制          |
| output_state         | 判断最终输出格式要求          |
| degraded_state       | 避免重复降级或冲突降级         |

### 14.2 需要写哪些 State

通过 State Management Agent 写入：

| State               | 写入内容                                     |
| ------------------- | ---------------------------------------- |
| meeting_state       | selected_example_pack_ref、policy_profile |
| config_state        | normalized_config_ref、validation_result  |
| stage_state         | stage_blueprint_refs                     |
| agent_binding_state | service_agent_binding_plan               |
| output_state        | output_rule_ref                          |
| degraded_state      | degraded reasons、fallback patches        |

### 14.3 需要读哪些 Memory

| Memory                | 用途        |
| --------------------- | --------- |
| template_memory       | 读取历史模板和版本 |
| config_pattern_memory | 读取成功配置模式  |
| meeting_case_memory   | 读取相似会议配置  |
| policy_memory         | 读取常用策略包   |
| migration_memory      | 读取版本迁移规则  |

### 14.4 需要写哪些 Memory

| Memory                     | 写入内容      |
| -------------------------- | --------- |
| reusable_config_pattern    | 可复用配置模式   |
| validated_template_case    | 通过校验的模板案例 |
| failed_config_case         | 配置失败原因    |
| migration_record           | 配置版本迁移记录  |
| meeting_type_best_practice | 某会议类型最佳实践 |

### 14.5 临时上下文

以下只作为临时上下文：

* 原始导入配置。
* 当前匹配分数。
* 临时 fallback 候选。
* raw validation trace。
* 用户本次未确认的配置覆盖。

### 14.6 长期保存

以下需要长期保存：

* 已发布配置示例包。
* 配置版本。
* 标准 Stage Blueprint。
* 可复用 Policy Bundle。
* 成功运行过的配置模式。
* 失败配置的错误摘要。

### 14.7 调试记录

以下只作为调试记录：

* 字段归一化映射。
* 配置 Diff。
* validation trace。
* schema migration trace。
* fallback patch trace。

### 14.8 用户可见内容

用户可见：

* 会议类型。
* 会议目标。
* 阶段名称。
* 阶段目的。
* 参与者角色标签。
* 输出格式。
* 可编辑字段。
* 是否处于 partial / degraded。

用户不可见：

* 内部 Service Agent Prompt。
* Supervisor 私有上下文。
* Agent routing score。
* 私有策略权重。
* 原始系统日志。

---

## 15. 失败、异常和降级机制

| 异常情况                     | 处理方式                                      |       是否中断会议 | 是否标记 partial | 是否写入日志 |
| ------------------------ | ----------------------------------------- | -----------: | -----------: | -----: |
| 输入缺失                     | 使用默认模板，缺失字段进入 missing_inputs              |            否 |            是 |      是 |
| 输出不合规                    | 回退到 Meeting Type 默认 output_rules          | 否，除非最终输出字段缺失 |            是 |      是 |
| 状态冲突                     | 生成 conflict_report，交给 Controller Resolver |       视冲突严重性 |            是 |      是 |
| Agent 无响应                | 配置层只标记绑定不可用，Controller 决定 fallback        |        不直接中断 |            是 |      是 |
| Memory 检索失败              | 使用本地模板注册表                                 |            否 |            是 |      是 |
| 规则冲突                     | strictest policy wins；无法合并则 blocking      |         可能中断 |            是 |      是 |
| 超时                       | 返回 cached config 或 generic fallback       |    否，严重时中断创建 |            是 |      是 |
| Schema 版本不匹配             | 尝试 migration，失败则 blocking                 |         可能中断 |            是 |      是 |
| 必填 Service Agent 缺失      | 尝试 generic_service_agent fallback         |         可能中断 |            是 |      是 |
| Stage 缺少 completion_rule | 注入默认 completion_rule                      |            否 |            是 |      是 |
| Safety policy 缺失         | 注入最严格默认安全策略                               |            否 |            是 |      是 |
| 用户覆盖非法字段                 | 拒绝覆盖并保留原配置                                |            否 |            否 |      是 |

---

## 16. MVP 版本设计

### 16.1 最小可用能力

MVP 只需要实现：

1. 静态配置示例包注册。
2. 根据 Meeting Type 选择配置示例。
3. 基础 Schema 校验。
4. 生成 Runtime Instance Seed。
5. 生成 Stage Blueprint。
6. 生成 Service Agent Binding。
7. 生成 Output Rules。
8. 返回 Controller 可执行配置。
9. 记录配置版本和校验结果。

### 16.2 MVP 不做哪些高级能力

暂不做：

* 自动配置迁移。
* 复杂规则冲突解析。
* 多版本模板智能推荐。
* 基于历史 Memory 的最佳实践推荐。
* 自动生成新配置。
* 可视化配置 Diff。
* 动态 Stage 插入。
* 复杂用户覆盖权限系统。
* 多配置 A/B 测试。

### 16.3 最少需要哪些配置

```yaml
minimum_config_example_pack:
  example_pack_id: string
  meeting_type: string
  version: string
  meeting_goal_template: string
  stages:
    - stage_id: string
      name: string
      stage_type: string
      required_agents: []
      required_skills: []
      completion_rule:
        required_outputs: []
  service_agents: {}
  state_rules: {}
  output_rules:
    required_sections: []
```

### 16.4 最少需要哪些数据结构

* `ConfigExamplePack`
* `NormalizedConfig`
* `ValidationResult`
* `RuntimeInstanceSeed`
* `StageBlueprint`
* `ServiceAgentBindingPlan`
* `OutputRules`

### 16.5 最少接入哪些系统模块

| 系统模块                           |   是否必须 |
| ------------------------------ | -----: |
| Meeting Controller             |     必须 |
| Meeting Type Template Registry |     必须 |
| State Management Agent         |     必须 |
| Service Agent Registry         |     必须 |
| Skill Registry                 |   建议必须 |
| Memory System                  | MVP 可选 |
| Event Queue                    |   建议必须 |
| Output Generator               |     必须 |

### 16.6 如何验证 MVP 成功

MVP 成功标准：

1. 能为至少 3 类会议生成可运行配置：决策会议、剧情推演、红队挑战会议。
2. 配置能被 Controller 直接实例化。
3. 每个 Stage 都有明确 required_outputs。
4. 每个 required_agent 都能被解析为 Service Agent 引用。
5. 每个 output_rules 都能被 Output Generator 使用。
6. 缺失 optional 字段时能继续运行。
7. 缺失 required 字段时能明确报错。
8. 每次 Meeting 能记录使用的配置版本。

---

## 17. 完整版本设计

完整版本应支持：

### 17.1 高级配置

* 多层配置继承：System Default → Meeting Type Template → Example Pack → Instance Override → Runtime Patch。
* 多版本配置管理。
* 配置 Diff。
* 配置 Migration。
* 配置 Profile，例如 `creative`、`decision_strict`、`safety_strict`、`simulation_turn_based`。

### 17.2 多会议类型适配

* 每种 Meeting Type 拥有独立 Example Pack。
* 支持跨会议组合，例如红队 + 合规预审 + 产品评审。
* 支持辅助会议类型配置注入。

### 17.3 复杂策略

* 规则冲突自动解析。
* 安全策略优先级。
* State 写入权限策略。
* Output 暴露策略。
* Runtime Patch 策略。
* 用户干预策略。

### 17.4 监督能力

* 配置完整性监督。
* 输出格式监督。
* 安全策略监督。
* Stage 完成规则监督。
* Memory 写入规则监督。

### 17.5 自动纠偏能力

* 缺失字段自动补全。
* 不兼容字段迁移。
* 缺失 optional Agent 自动跳过。
* 缺失 required Agent 自动 fallback。
* 不合规 output_rules 自动替换为默认格式。

### 17.6 可解释性

* 解释为什么选择某个配置示例。
* 解释为什么启用某些 Stage。
* 解释为什么隐藏某些字段。
* 解释为什么进入 degraded 状态。

### 17.7 可回放

* 记录配置版本。
* 记录模板到实例的转换。
* 记录用户覆盖。
* 记录 Runtime Patch。
* 记录校验结果。

### 17.8 可观测性

* 配置加载耗时。
* 校验通过率。
* degraded 发生率。
* fallback 使用率。
* 模板命中率。
* 配置错误分布。

### 17.9 可扩展性

* 新增 Meeting Type 不改 Controller。
* 新增 Stage Type 不改核心 Runtime。
* 新增 Policy Bundle 可直接注册。
* 新增 Output Format 可通过配置接入。

---

## 18. 配置示例

下面给出一个统一后的工程参考配置。

```yaml
meeting_type_template:
  template_id: "decision_meeting_ai_collaboration_feature_v1"
  meeting_type: "multi_option_decision"
  version: "1.0.0"
  description: "用于判断新的 AI 产品是否应该增加多人协作功能的决策会议模板"

  modules:
    config_example_module:
      enabled: true
      example_pack_id: "decision_meeting_ai_collaboration_feature_v1"
      config_profile: "decision_standard"
      policy_profile: "decision_with_risk_review"

      selection_policy:
        allow_fallback: true
        fallback_example_pack_id: "generic_decision_meeting_v1"
        match_by:
          - "meeting_type"
          - "goal_semantics"
          - "required_outputs"
          - "policy_profile"

      validation_policy:
        schema_validation: true
        required_stage_output_check: true
        required_service_agent_check: true
        required_skill_check: true
        output_rule_check: true
        supervisor_rule_check: true
        unknown_field_policy: "warn_and_preserve"

      exposure_policy:
        expose_to_user:
          - "meeting_type"
          - "meeting_goal"
          - "stages.name"
          - "stages.goal"
          - "output_rules.required_sections"
        hide_from_user:
          - "service_agents.internal_config"
          - "supervisor_private_context"
          - "routing_scores"
          - "raw_validation_trace"

      degraded_policy:
        missing_optional_participant: "continue_with_warning"
        missing_required_service_agent: "fallback_or_block"
        missing_completion_rule: "inject_default"
        schema_version_mismatch: "attempt_migration"
        output_rule_missing: "use_meeting_type_default"

  config_example_pack:
    example_pack_id: "decision_meeting_ai_collaboration_feature_v1"
    meeting_type: "multi_option_decision"
    scenario_tags:
      - "ai_product"
      - "collaboration_feature"
      - "product_decision"
    version: "1.0.0"

    meeting_goal_template: >
      判断是否应该增加多人协作功能，并输出推荐方案、理由、风险、
      关键假设、后续行动和复盘触发条件。

    participant_matching:
      mode: "tag_based"
      required_tags:
        - "product"
        - "engineering"
        - "business"
        - "user_research"
      optional_tags:
        - "legal"
        - "finance"
        - "operations"
      participant_refs:
        - agent_id: "participant_product_ref"
          role_label: "product"
          expertise_tags:
            - "product_strategy"
            - "roadmap"
        - agent_id: "participant_engineering_ref"
          role_label: "engineering"
          expertise_tags:
            - "system_design"
            - "implementation"
        - agent_id: "participant_business_ref"
          role_label: "business"
          expertise_tags:
            - "market"
            - "revenue"
        - agent_id: "participant_user_ref"
          role_label: "user_research"
          expertise_tags:
            - "user_needs"
            - "usability"

    stages:
      - stage_id: "stage_01_input_analysis"
        name: "输入解析阶段"
        stage_type: "service_only"
        goal: "解析用户请求，形成决策任务定义"
        required_agents:
          - "input_analyzer"
          - "meeting_type_recommender"
        required_skills:
          - "decision_request_parsing"
          - "goal_extraction"
          - "constraint_extraction"
        completion_rule:
          required_outputs:
            - "decision_intent"
            - "known_inputs"
            - "missing_inputs"
            - "initial_decision_type"
          allow_partial: true
        output_key: "decision_request_summary"

      - stage_id: "stage_02_problem_framing"
        name: "决策问题定义阶段"
        stage_type: "service_only"
        goal: "明确决策边界、目标、范围和成功标准"
        required_agents:
          - "decision_problem_framer"
        required_skills:
          - "problem_framing"
          - "scope_definition"
          - "success_criteria_definition"
        completion_rule:
          required_outputs:
            - "decision_problem_frame"
          allow_partial: false
        output_key: "decision_problem_frame"

      - stage_id: "stage_03_option_collection"
        name: "候选方案整理阶段"
        stage_type: "service_only"
        goal: "抽取、规范化并补齐候选方案"
        required_agents:
          - "option_collector"
        required_skills:
          - "option_extraction"
          - "option_normalization"
          - "baseline_option_generation"
        default_options:
          - "do_nothing"
          - "delay_decision"
          - "limited_pilot"
          - "full_launch"
        completion_rule:
          required_outputs:
            - "option_set"
          allow_partial: true
        output_key: "option_set"

      - stage_id: "stage_04_criteria_building"
        name: "决策标准构建阶段"
        stage_type: "service_only"
        goal: "生成评价标准、权重和否决规则"
        required_agents:
          - "criteria_builder"
        required_skills:
          - "criteria_design"
          - "weight_assignment"
          - "veto_rule_definition"
        default_criteria:
          - criterion: "user_value"
            weight: 0.25
          - criterion: "implementation_cost"
            weight: 0.15
          - criterion: "revenue_potential"
            weight: 0.15
          - criterion: "product_complexity"
            weight: 0.15
          - criterion: "risk"
            weight: 0.15
          - criterion: "strategic_fit"
            weight: 0.15
        completion_rule:
          required_outputs:
            - "decision_criteria"
          allow_partial: false
        output_key: "decision_criteria"

      - stage_id: "stage_05_option_evaluation"
        name: "方案初评阶段"
        stage_type: "participant_discussion"
        speaking_strategy: "silent_scoring_then_discussion"
        goal: "基于评价标准对候选方案进行初步评分"
        required_agents:
          - "option_evaluator"
          - "speaking_scheduler"
        required_skills:
          - "option_scoring"
          - "criteria_based_evaluation"
          - "confidence_scoring"
        completion_rule:
          required_outputs:
            - "initial_option_evaluation"
          allow_partial: true
        output_key: "initial_option_evaluation"

      - stage_id: "stage_06_risk_analysis"
        name: "风险与不确定性分析阶段"
        stage_type: "hybrid"
        speaking_strategy: "devil_advocate_first"
        goal: "识别高风险、不确定性和不可逆后果"
        required_agents:
          - "risk_assessor"
        required_skills:
          - "risk_identification"
          - "risk_scoring"
          - "mitigation_planning"
          - "irreversibility_assessment"
        completion_rule:
          required_outputs:
            - "risk_report"
          allow_partial: true
        output_key: "risk_report"

      - stage_id: "stage_07_assumption_check"
        name: "隐藏假设检查阶段"
        stage_type: "service_only"
        goal: "识别并验证关键假设"
        required_agents:
          - "assumption_checker"
        required_skills:
          - "assumption_extraction"
          - "assumption_validation"
          - "critical_premise_detection"
        completion_rule:
          required_outputs:
            - "assumption_check_report"
          allow_partial: true
        output_key: "assumption_check_report"

      - stage_id: "stage_08_tradeoff_analysis"
        name: "方案对比与取舍分析阶段"
        stage_type: "service_only"
        goal: "比较方案收益、成本、风险和战略适配"
        required_agents:
          - "tradeoff_analyzer"
          - "decision_facilitator"
        required_skills:
          - "tradeoff_analysis"
          - "cost_benefit_analysis"
          - "multi_criteria_evaluation"
        completion_rule:
          required_outputs:
            - "tradeoff_analysis"
          allow_partial: true
        output_key: "tradeoff_analysis"

      - stage_id: "stage_09_conflict_detection"
        name: "冲突与分歧识别阶段"
        stage_type: "hybrid"
        goal: "识别核心分歧、冲突类型和少数意见"
        required_agents:
          - "conflict_detector"
        required_skills:
          - "disagreement_mapping"
          - "conflict_typing"
          - "argument_comparison"
        completion_rule:
          required_outputs:
            - "conflict_report"
          allow_partial: true
        output_key: "conflict_report"

      - stage_id: "stage_10_consensus_building"
        name: "共识收敛阶段"
        stage_type: "hybrid"
        speaking_strategy: "convergence_speaking"
        goal: "提炼共识，同时保留未解决分歧"
        required_agents:
          - "consensus_builder"
        required_skills:
          - "consensus_extraction"
          - "dissent_preservation"
          - "convergence_strategy"
        completion_rule:
          required_outputs:
            - "consensus_draft"
          allow_partial: true
        output_key: "consensus_draft"

      - stage_id: "stage_11_final_decision"
        name: "最终决策生成阶段"
        stage_type: "service_only"
        goal: "生成最终决策结果"
        required_agents:
          - "decision_facilitator"
          - "output_synthesizer"
          - "memory_committer"
        required_skills:
          - "decision_synthesis"
          - "recommendation_explanation"
          - "action_item_generation"
          - "decision_trace_composition"
        completion_rule:
          required_outputs:
            - "final_decision_result"
          allow_partial: false
        output_key: "final_decision_result"

    service_agents:
      meeting_controller:
        type: "orchestration"
        required: true
        skills:
          - "meeting_orchestration"
          - "stage_control"
          - "agent_routing"
          - "execution_control"
          - "failure_handling"
          - "state_reference"

      input_analyzer:
        type: "parsing"
        required: true
        skills:
          - "decision_request_parsing"
          - "entity_extraction"
          - "goal_extraction"
          - "constraint_extraction"
          - "missing_information_detection"

      criteria_builder:
        type: "criteria"
        required: true
        skills:
          - "criteria_design"
          - "weight_assignment"
          - "veto_rule_definition"

      risk_assessor:
        type: "risk"
        required: true
        skills:
          - "risk_identification"
          - "risk_scoring"
          - "uncertainty_analysis"
          - "mitigation_planning"

      output_synthesizer:
        type: "output"
        required: true
        skills:
          - "structured_summary"
          - "decision_report_composition"
          - "risk_summary"
          - "action_item_generation"

      memory_committer:
        type: "memory"
        required: false
        skills:
          - "memory_selection"
          - "memory_compression"
          - "traceability"

    speaking_strategies:
      silent_scoring_then_discussion:
        hide_scores_until_all_submitted: true
        use_case: "option_evaluation"

      devil_advocate_first:
        use_case: "risk_analysis"

      convergence_speaking:
        prevent_new_topic: true
        use_case: "consensus_building"

    supervisor_rules:
      goal_supervisor:
        checks:
          - "decision_goal_alignment"
          - "scope_drift"

      criteria_supervisor:
        checks:
          - "criteria_consistency"
          - "weight_validity"
          - "veto_rule_application"

      risk_supervisor:
        checks:
          - "critical_risk_coverage"
          - "irreversible_risk_flag"

      output_supervisor:
        checks:
          - "structured_output"
          - "risk_included"
          - "action_items_included"
          - "internal_info_hidden"

    state_rules:
      write_entrypoint: "state_manager_only"
      update_mode: "patch_based"
      versioning: true
      validate_before_commit: true
      allow_partial_state: true
      layers:
        - "meeting_state"
        - "decision_problem_state"
        - "option_state"
        - "criteria_state"
        - "evaluation_state"
        - "risk_state"
        - "assumption_state"
        - "conflict_state"
        - "consensus_state"
        - "decision_state"
        - "memory_state"

    output_rules:
      final_format: "structured_markdown"
      required_sections:
        - "decision_summary"
        - "selected_decision"
        - "rejected_options"
        - "evaluation_summary"
        - "tradeoff_analysis"
        - "risk_report"
        - "assumption_report"
        - "consensus"
        - "unresolved_disagreements"
        - "action_items"
        - "review_plan"
        - "decision_trace"
        - "memory_commit"
      exposure_policy:
        expose_internal_management_info: false
        include_confidence: true
        include_conditions: true
        include_unresolved_disagreements: true
      hidden_sections:
        - "raw_agent_outputs"
        - "service_agent_prompts"
        - "private_routing_scores"
        - "raw_supervisor_chain"
```

---

## 19. 工程落地建议

### 19.1 应该设计成什么

建议设计为：

```text
Runtime Component + Registry Service + Validation Service
```

而不是单纯 Agent。

原因：

* 它以结构化配置处理为主，不需要每次都由 LLM 推理。
* 需要强 Schema 校验。
* 需要被 Controller 稳定调用。
* 需要支持配置版本、测试、回放。
* 可在部分步骤中调用 LLM Skill 做配置补全或语义匹配，但核心应是确定性服务。

### 19.2 推荐工程形态

```text
ConfigExampleModule
├── ConfigExampleRegistry
├── ConfigNormalizer
├── ConfigValidator
├── ExampleSelector
├── RuntimeSeedGenerator
├── PolicyBundleAssembler
├── UserPreviewRenderer
├── ConfigMigrationService
└── TestFixtureGenerator
```

### 19.3 是否需要独立 API

需要。

建议 API：

```text
POST /config-examples/select
POST /config-examples/validate
POST /config-examples/instantiate
POST /config-examples/preview
POST /config-examples/migrate
GET  /config-examples/{example_pack_id}
GET  /config-examples?meeting_type=xxx
```

### 19.4 是否需要异步执行

MVP 可以同步。

完整版本建议异步：

* 大型配置校验。
* 多模板匹配。
* 配置迁移。
* 测试 Fixture 生成。
* 用户可视化配置预览生成。

### 19.5 是否需要事件驱动

需要。

它应通过 Event Queue 接收和发布：

* 配置选择事件。
* 配置校验事件。
* 配置降级事件。
* 实例化完成事件。
* 用户预览事件。

### 19.6 是否需要持久化

需要持久化：

* 配置示例包。
* 配置版本。
* 校验结果。
* Runtime Seed Snapshot。
* 配置 Diff。
* 配置迁移记录。

不建议持久化：

* raw validation trace 的完整细节。
* 临时匹配候选。
* 私有 Supervisor 上下文。
* 用户敏感原文输入。

### 19.7 是否需要日志

需要。

日志分三类：

| 日志             | 内容                          |
| -------------- | --------------------------- |
| audit log      | 使用了哪个配置版本、谁触发、何时触发          |
| validation log | 校验结果、warning、blocking issue |
| debug log      | 字段归一化、fallback、配置 diff      |

### 19.8 是否需要可视化调试

建议需要。

可视化内容：

* Meeting Type → Example Pack 映射。
* Stage Blueprint 展开图。
* Service Agent Binding 图。
* Policy Bundle 组成。
* Validation Result。
* Degraded Patch。
* Output Rule Preview。

### 19.9 是否适合配置化

非常适合。

该模块本身就是配置驱动，应支持：

* YAML / JSON 配置。
* Schema 校验。
* Versioning。
* Template inheritance。
* Override。
* Runtime patch。
* Export / Import。

### 19.10 和其他模块依赖关系

| 依赖模块                           | 依赖程度 |
| ------------------------------ | ---- |
| Meeting Controller             | 强依赖  |
| Meeting Type Template Registry | 强依赖  |
| Service Agent Registry         | 强依赖  |
| Skill Registry                 | 强依赖  |
| State Management Agent         | 强依赖  |
| Event Queue                    | 中强依赖 |
| Memory System                  | 中依赖  |
| Output Generator               | 中强依赖 |
| Supervisor System              | 中依赖  |

---

## 20. 最终总结

```text
配置示例 模块的本质是：把不同 Meeting Type 的抽象设计沉淀为标准化、可校验、可实例化、可复用、可回放的配置蓝图。

它解决的核心问题是：避免每类会议都用散乱、不可复用、不可验证的配置方式组织 Stage、Agent、Skill、Policy、State 和 Output。

它最重要的输入是：用户会议目标、Meeting Type、Meeting Type Template、Agent Registry、Skill Registry、Policy Registry 和已有 State。

它最重要的输出是：Config Example Pack、Normalized Config、Runtime Instance Seed、Stage Blueprint、Service Agent Binding Plan、Policy Bundle 和 Validation Result。

它和 Controller 的关系是：Controller 调用它获取可执行配置；它不执行会议，只提供 Controller 可以运行的配置蓝图和校验结果。

它和 Memory / State 的关系是：它读取模板、历史配置和当前状态；它不直接写 State，而是生成 State Patch；它可把成功配置模式、模板版本和可复用策略写入 Memory。

MVP 应该先实现：静态配置示例注册、Meeting Type 匹配、基础 Schema 校验、Runtime Seed 生成、Stage Blueprint 生成和 Output Rule 生成。

后续可以扩展：配置版本迁移、复杂策略冲突解析、可视化配置调试、历史最佳实践推荐、自动配置补全、多会议类型组合和可回放测试 Fixture。
```
