下面是聚合后的通用模块设计文档。

# Multi-Agent Meeting System：MVP与落地 模块设计文档

## 0. 资料中的重复、冲突与统一口径

在你提供的资料中，不同会议类型的 MVP 设计已经形成了较清晰的共性，但存在一些命名、职责边界和运行顺序上的不一致，需要先统一。

### 0.1 Agent 命名重复

不同会议类型中出现了大量同类 Agent 的不同命名：

| 原始命名                                                                   | 统一后的通用能力                               |
| ---------------------------------------------------------------------- | -------------------------------------- |
| Input Analyzer / Intake / Campaign Intake / Simulation Intake          | Input Intake Capability                |
| Meeting Recommendation / Meeting Type Recommender                      | Meeting Type Recommendation Capability |
| Final Output Agent / Output Synthesizer / Evaluation Structuring Agent | Output Synthesis Capability            |
| Memory / State Manager / State Manager                                 | State Update Capability                |
| Judge / Supervisor / Monitor                                           | Quality Supervision Capability         |

统一后，本模块不直接要求每个会议类型都拥有完全相同的 Agent 名称，而是要求每个 MVP Profile 映射到一组“能力槽位”。

---

### 0.2 State Manager 的位置不一致

有的流程把 State Manager 放在最终输出之后，有的流程在每个 Turn / Stage 中都需要 State Diff。

统一口径：

```text
State Manager 可以在每个 Stage / Turn 后生成 State Diff；
但最终是否 commit，由 Meeting Controller 根据 MVP Profile 和 State Write Policy 决定。
```

---

### 0.3 Memory Commit 的复杂度不一致

多数会议类型都提到 Memory / State Manager，但同时又认为复杂 Memory Commit 可以暂缓。

统一口径：

```text
MVP 阶段不做完整长期 Memory Commit；
只生成 memory_commit_candidate；
是否写入长期 Memory 由 Memory System 后续处理。
```

---

### 0.4 Meeting Type Recommender 与 Controller 顺序不一致

有些流程先推荐会议类型，再创建 Meeting Instance；有些流程先由 Controller 创建 Meeting。

统一口径：

```text
Meeting Controller 接收用户请求后，先进入 Preflight；
由 MVP与落地模块协助选择 MVP Runtime Profile；
再由 Controller 创建 Meeting Instance。
```

---

### 0.5 本模块的本质统一

该模块不是某个会议类型的业务 Agent，也不是最终报告生成器，而是：

```text
把“完整理想系统”裁剪成“当前可上线、可运行、可验证、可降级”的 Runtime Profile 的模块。
```

---

## 1. 模块一句话定义

```text
MVP与落地 模块是一个用于将完整 Multi-Agent Meeting System 裁剪、映射、配置和验证为可上线运行版本的通用服务模块，它负责定义每种会议类型的最小能力闭环、最小 Agent/Skill/Stage/State 集合、降级策略、功能边界和工程落地配置。
```

---

## 2. 模块在系统中的位置

MVP与落地 模块属于：

| 系统层级               | 是否属于 | 说明                                        |
| ------------------ | ---: | ----------------------------------------- |
| Meeting 管理层        |    是 | 决定某个 Meeting Instance 使用完整模式、MVP 模式还是降级模式 |
| Runtime 控制层        |    是 | 影响 Stage Plan、Agent 调度范围、Turn 数量、失败策略     |
| Agent 服务层          | 间接属于 | 不直接扮演业务角色，但定义 MVP 必需 Service Agent 能力     |
| 监督 / 评估层           |    是 | 定义最低质量门槛、MVP 成功标准、降级判断                    |
| Memory / Context 层 | 部分属于 | 定义 MVP 阶段读写哪些 State，哪些 Memory 暂缓          |
| Output / Report 层  | 部分属于 | 定义最小输出合同和用户可见结果要求                         |
| 配置 / 策略层           |  强属于 | 核心是配置化裁剪、Feature Gate、Profile 选择          |

---

### 2.1 和核心对象的关系

| 对象                     | 关系                                                                         |
| ---------------------- | -------------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用本模块获取 MVP Runtime Profile、Stage 压缩方案、Agent 能力映射和降级规则          |
| Meeting Type Template  | Template 中引用本模块配置，声明该会议类型的 MVP Profile、完整 Profile 和 Degraded Profile       |
| Meeting Instance       | Meeting Instance 创建时绑定一个 landing_profile_id                                |
| Stage                  | 本模块定义 MVP 阶段列表、Stage 合并规则、Stage 最小完成条件                                     |
| Turn                   | 对 Turn 模式会议定义最小回合数、最大回合数、停止条件和每回合输出要求                                      |
| Participant Agent      | 本模块不设计具体 Participant Agent，只声明 MVP 是否需要调用参与者，以及最低调用策略                      |
| Service Agent          | 本模块声明哪些 Service Agent 必须存在、哪些可以合并、哪些暂缓                                     |
| Message System         | 本模块定义 MVP 相关消息类型，如 profile_selected、capability_missing、degraded_notice     |
| Event Queue            | 本模块可触发 mvp_profile_selected、degradation_required、mvp_validation_failed 等事件 |
| Memory System          | 本模块定义 MVP 是否写 memory_commit_candidate，通常不直接写长期 Memory                      |
| State Management Agent | 本模块生成 State 写入建议，由 State Management Agent 执行真实写入                           |
| Output Generator       | 本模块定义最小输出合同，Output Generator 按该合同生成最终报告                                    |

---

## 3. 为什么需要这个模块

## 3.1 产品角度

没有 MVP与落地 模块，会导致以下问题：

| 问题         | 具体表现                                            |
| ---------- | ----------------------------------------------- |
| 会议流程不可控    | 每种会议类型都想一次性实现完整流程，导致上线周期过长                      |
| Agent 输出发散 | 没有最小闭环约束，Agent 可能只讨论不收敛                         |
| 不同会议类型难以复用 | 每个会议类型都单独写一套 MVP 逻辑，无法沉淀通用框架                    |
| 用户体验不稳定    | 有些会议输出很完整，有些会议只生成零散内容                           |
| 结果无法解释     | 没有 MVP 成功标准，无法判断一次会议是否“完成”                      |
| 决策不可追踪     | 没有最小 State 和 Stage Output，无法复盘                  |
| 上下文污染      | MVP 阶段如果不限制 Memory 和 Context，早期系统容易被无关历史信息干扰    |
| 产品范围失控     | 没有 defer list、merge plan、feature gate，工程实现会持续膨胀 |

---

## 3.2 工程角度

本模块应该独立模块化，原因是：

| 工程目标              | 模块化价值                                                       |
| ----------------- | ----------------------------------------------------------- |
| 降低 Controller 复杂度 | Controller 只执行 Profile，不负责判断什么该做、什么暂缓                       |
| 避免逻辑散落            | MVP 裁剪、Agent 合并、Stage 压缩、降级策略集中管理                           |
| 支持配置化             | 不同 Meeting Type 可以通过 YAML / JSON 声明不同 MVP Profile           |
| 支持多会议复用           | Intake、Recommendation、Stage Compression、Output Contract 可复用 |
| 支持状态隔离            | MVP State、Full State、Debug State 分层清晰                       |
| 支持调试和回放           | 每次会议绑定 landing_profile_id，可追踪当时使用的能力范围                      |
| 支持灰度上线            | 同一会议类型可以有 mvp、standard、advanced 多个 Profile                  |
| 支持扩展              | 后续新增会议类型时，只需要定义 Landing Adapter，而不是改 Runtime 核心             |

---

## 4. 模块核心职责

| 职责              | 说明                                                  | 输入                                          | 输出                          | 触发时机                      |
| --------------- | --------------------------------------------------- | ------------------------------------------- | --------------------------- | ------------------------- |
| MVP Profile 选择  | 根据会议类型、用户请求、系统能力选择 MVP / Full / Degraded Profile    | user_request、meeting_type、system_capability | selected_profile            | Meeting 创建前               |
| 最小能力闭环定义        | 定义某类会议至少需要哪些 Stage、Service Agent、Skill、State、Output | meeting_type_template                       | mvp_capability_contract     | Template 加载时 / 创建会议前      |
| Agent 合并与暂缓规划   | 判断哪些 Service Agent 必须独立，哪些可合并，哪些可后置                 | full_agent_list、mvp_policy                  | agent_merge_plan、defer_list | Profile 生成时               |
| Stage 压缩        | 将完整 Stage Chain 压缩为 MVP Stage Chain                 | full_stage_plan、mvp_rules                   | compressed_stage_plan       | Meeting Instance 初始化时     |
| 最小 State 选择     | 为 MVP 选择必须维护的 State 子集                              | full_state_schema、meeting_type              | mvp_state_schema            | Meeting 创建时               |
| 最小输出合同定义        | 定义最终输出必须包含哪些字段                                      | meeting_goal、meeting_type                   | output_contract             | Final Stage 前             |
| 降级策略生成          | 在能力缺失、Agent 失败、Memory 不可用时决定如何降级                    | runtime_error、profile_policy                | degraded_plan               | Runtime 异常时               |
| MVP 成功验证        | 判断一次 MVP 会议是否达到最低完成标准                               | stage_outputs、final_output、warnings         | validation_result           | Final 输出后                 |
| Feature Gate 控制 | 控制哪些高级能力启用、关闭或实验性启用                                 | config、runtime_profile                      | feature_flags               | Template 加载 / Runtime 初始化 |
| 工程依赖声明          | 声明本会议类型 MVP 需要依赖哪些系统模块                              | meeting_type、profile                        | dependency_manifest         | 部署 / 初始化时                 |

---

## 5. 模块不负责什么

该模块不负责：

1. 不负责设计具体与会人员 Agent，例如 CEO、专家、历史人物、小说人物、NPC。
2. 不负责直接执行 Meeting Runtime；执行由 Meeting Controller 负责。
3. 不负责直接生成业务内容；业务内容由 Participant Agent 或对应 Service Agent 生成。
4. 不负责最终报告撰写；它只定义最小输出合同，Output Generator 负责生成。
5. 不负责长期 Memory 的真实写入；它只生成 memory_commit_candidate 或写入建议。
6. 不负责 State 的直接修改；真实 State Commit 由 State Management Agent 完成。
7. 不负责复杂质量评审；Judge / Supervisor 负责具体检查，本模块只定义 MVP 需要哪些检查。
8. 不负责复杂动态返工；MVP 阶段通常只支持有限补全或降级。
9. 不负责决定用户业务目标是否正确；它只判断系统是否能以 MVP 方式运行该目标。
10. 不负责复杂多轮辩论、复杂投票、长期复盘、高级可视化等高级能力。

---

### 5.1 和其他模块的边界

| 模块                     | 本模块边界                                         |
| ---------------------- | --------------------------------------------- |
| Meeting Controller     | 本模块给 Profile 和策略，Controller 负责执行              |
| Participant Agent      | 本模块不定义角色人格，只定义是否需要参与者发言                       |
| Service Agent          | 本模块定义最小服务能力槽位，不实现具体 Agent 推理                  |
| Memory System          | 本模块定义 Memory 读写范围，不执行长期记忆存储                   |
| State Management Agent | 本模块提供 State Schema 和 State Diff 建议，不直接 commit |
| Output Generator       | 本模块定义输出字段和最低质量要求，不负责写正文                       |
| Judge / Supervisor     | 本模块规定哪些监督必须有，不替代监督逻辑                          |

---

## 6. 核心概念抽象

| 概念                      | 定义                                             | 作用                   | 是否入 State | 是否入 Memory | 是否用户可见 |
| ----------------------- | ---------------------------------------------- | -------------------- | --------: | ---------: | -----: |
| Landing Profile         | 某次会议采用的落地运行模式，如 mvp、standard、advanced、degraded | 决定系统实际启用能力           |         是 |         可选 |   部分可见 |
| MVP Capability Contract | MVP 必须具备的 Agent、Skill、Stage、State、Output 能力合同  | 保证最小闭环               |         是 |          否 |   内部为主 |
| Feature Gate            | 控制某个能力是否启用                                     | 支持灰度和裁剪              |         是 |          否 |      否 |
| Agent Merge Plan        | 将多个 Service Agent 合并为一个轻量 Agent 或规则 Skill 的方案  | 降低 MVP 复杂度           |         是 |          否 |      否 |
| Deferred Capability     | 当前版本暂缓的高级能力                                    | 控制产品范围               |         是 |         可选 |     可见 |
| Stage Compression Plan  | 将完整 Stage 压缩为 MVP Stage 的规则                    | 简化 Runtime           |         是 |          否 |      否 |
| Minimal State Set       | MVP 必须维护的状态集合                                  | 保证可追踪                |         是 |          否 |      否 |
| Minimal Output Contract | MVP 最终输出必须包含的字段                                | 保证结果可用               |         是 |          否 |   部分可见 |
| Degradation Plan        | 异常时的降级处理方案                                     | 保证会议不中断或可解释终止        |         是 |          否 |   部分可见 |
| MVP Success Criteria    | MVP 是否成功的验证标准                                  | 用于上线验收和回归测试          |         是 |         可选 |   部分可见 |
| Dependency Manifest     | 当前 Profile 依赖的模块、Agent、Tool、Skill              | 用于部署和启动检查            |         是 |          否 |      否 |
| Memory Commit Candidate | 可选的长期记忆写入候选                                    | 避免早期复杂 Memory Commit |         是 |    是，经过审核后 |   部分可见 |
| Runtime Readiness Check | 会议启动前检查是否具备最小运行能力                              | 防止运行中崩溃              |         是 |          否 |      否 |
| Landing Adapter         | 不同会议类型对 MVP 模块的适配层                             | 支持多会议复用              |         是 |          否 |      否 |

---

## 7. 数据结构设计

## 7.1 Module Config

```yaml
mvp_landing_module_config:
  module_name: "mvp_landing"
  enabled: true

  required:
    default_profile: "mvp"
    supported_profiles:
      - "mvp"
      - "standard"
      - "advanced"
      - "degraded"

  optional:
    allow_runtime_degradation: true
    allow_stage_compression: true
    allow_agent_merge: true
    allow_memory_commit_candidate: true
    expose_profile_to_user: false

  policies:
    profile_selection_policy: "meeting_type_first"
    missing_capability_policy: "degrade_if_possible"
    stage_compression_policy: "template_defined"
    agent_merge_policy: "capability_slot_based"
    state_write_policy: "state_manager_only"
    memory_write_policy: "candidate_only_in_mvp"
    output_contract_policy: "strict_required_fields"
    validation_policy: "minimum_success_criteria"

  rules:
    - rule_id: "R001"
      rule_type: "profile_selection"
      condition:
        meeting_type: "brainstorm"
        system_mode: "mvp"
      action:
        select_profile: "brainstorm_mvp_v1"

    - rule_id: "R002"
      rule_type: "degradation"
      condition:
        missing_skill: "advanced_memory_commit"
      action:
        degrade_to: "memory_commit_candidate"

    - rule_id: "R003"
      rule_type: "stage_compression"
      condition:
        profile: "mvp"
      action:
        use_compressed_stage_plan: true
```

字段说明：

| 字段                 | 必填 | 来源            | 说明            |
| ------------------ | -: | ------------- | ------------- |
| module_name        |  是 | 系统生成          | 模块名称          |
| enabled            |  是 | Template 配置   | 是否启用          |
| default_profile    |  是 | Template 配置   | 默认落地模式        |
| supported_profiles |  是 | 系统 / Template | 支持的运行 Profile |
| policies           |  是 | 系统 / Template | 运行策略          |
| rules              | 可选 | Template / 系统 | 匹配、降级、压缩规则    |

---

## 7.2 Module State

```yaml
mvp_landing_module_state:
  required:
    module_status: "ready"
    selected_profile_id: "brainstorm_mvp_v1"
    selected_profile_version: "1.0.0"
    meeting_type: "brainstorm"
    capability_readiness:
      status: "pass"
      missing_required_capabilities: []
      missing_optional_capabilities:
        - "long_term_memory_commit"
    active_feature_gates:
      dynamic_stage_insertion: false
      multi_round_debate: false
      long_term_memory_commit: false
      simple_scoring: true
    active_stage_plan_id: "brainstorm_mvp_stage_plan_v1"
    minimal_state_schema_id: "brainstorm_mvp_state_v1"
    output_contract_id: "brainstorm_mvp_output_contract_v1"

  optional:
    degradation_status:
      is_degraded: false
      degraded_reason: null
      degraded_from_profile: null
      degraded_to_profile: null
    validation_status:
      final_validated: false
      success: null
      failed_criteria: []
    warnings:
      - warning_id: "W001"
        level: "info"
        message: "long_term_memory_commit disabled in mvp profile"
```

---

## 7.3 Module Input

```yaml
mvp_landing_module_input:
  required:
    request_id: "req_001"
    meeting_type: "brainstorm"
    user_request_ref: "user_request_001"
    meeting_type_template_ref: "template_brainstorm_v1"
    system_capability_snapshot:
      available_agents:
        - "MeetingControllerAgent"
        - "InputAnalyzerAgent"
        - "OutputSynthesizerAgent"
      available_skills:
        - "input_parsing"
        - "stage_planning"
        - "output_structuring"
      available_modules:
        - "message_system"
        - "event_queue"
        - "state_manager"

  optional:
    preferred_profile: "mvp"
    runtime_constraints:
      max_stage_count: 6
      max_turn_count: 2
      allow_degraded: true
    user_visible_constraints:
      require_explanation: true
```

---

## 7.4 Module Output

```yaml
mvp_landing_module_output:
  required:
    selected_profile:
      profile_id: "brainstorm_mvp_v1"
      profile_type: "mvp"
      profile_version: "1.0.0"

    runtime_plan:
      stage_plan_ref: "brainstorm_mvp_stage_plan_v1"
      required_service_capabilities:
        - "input_intake"
        - "meeting_recommendation"
        - "divergence_supervision"
        - "idea_structuring"
        - "output_synthesis"
        - "state_update"
      required_state:
        - "meeting_state"
        - "stage_state"
        - "idea_state"
        - "evaluation_state"
      output_contract_ref: "brainstorm_mvp_output_contract_v1"

    feature_gates:
      long_term_memory_commit: false
      dynamic_stage_insertion: false
      multi_supervisor_parallel: false
      simple_scoring: true

  optional:
    agent_merge_plan:
      - merged_capability: "anti_derailment"
        merged_into: "divergence_supervision"
    deferred_capabilities:
      - "advanced_visual_replay"
      - "complex_memory_commit"
    warnings:
      - "MVP profile uses rule-based scoring"
```

---

## 7.5 Module Event

```yaml
mvp_landing_module_event:
  event_id: "evt_mvp_001"
  event_type: "mvp_profile_selected"
  source_module: "mvp_landing"
  target:
    - "meeting_controller"
    - "state_manager"
  payload:
    meeting_id: "meeting_001"
    profile_id: "brainstorm_mvp_v1"
    profile_type: "mvp"
  visibility: "system_internal"
  created_at: "system_time"
```

常见事件：

```yaml
event_types:
  - mvp_profile_selection_requested
  - mvp_profile_selected
  - mvp_readiness_check_failed
  - mvp_stage_plan_generated
  - mvp_degradation_required
  - mvp_validation_completed
  - mvp_validation_failed
  - deferred_capability_recorded
```

---

## 7.6 Module Message

```yaml
mvp_landing_module_message:
  message_id: "msg_mvp_001"
  message_type: "system_control_message"
  sender: "mvp_landing_module"
  receiver: "meeting_controller"
  payload:
    action: "apply_runtime_profile"
    profile_id: "decision_mvp_v1"
    stage_plan_id: "decision_mvp_stage_plan_v1"
  routing:
    rule: "controller_direct"
  visibility:
    user_visible: false
```

典型 Message：

| Message Type              | 接收方                           | 用途                |
| ------------------------- | ----------------------------- | ----------------- |
| apply_runtime_profile     | Controller                    | 应用 MVP Profile    |
| capability_missing_notice | Controller                    | 告知能力缺失            |
| degradation_notice        | Controller / Output Generator | 标记降级              |
| output_contract_notice    | Output Generator              | 告知最小输出字段          |
| state_schema_notice       | State Manager                 | 告知最小 State Schema |

---

## 7.7 Module Result

```yaml
mvp_landing_module_result:
  status: "success"
  selected_profile_id: "roundtable_mvp_v1"
  readiness:
    passed: true
    required_missing: []
    optional_missing:
      - "long_term_memory"
  runtime_artifacts:
    stage_plan_id: "roundtable_mvp_stage_plan_v1"
    output_contract_id: "roundtable_mvp_output_contract_v1"
    state_schema_id: "roundtable_mvp_state_v1"
  next_action:
    controller_action: "create_meeting_instance"
```

---

## 7.8 Module Error / Degraded State

```yaml
mvp_landing_degraded_state:
  is_degraded: true
  degraded_from: "standard"
  degraded_to: "mvp"
  reason:
    code: "MISSING_OPTIONAL_CAPABILITY"
    detail: "long_term_memory_commit is unavailable"
  impact:
    disabled_features:
      - "long_term_memory_commit"
    substituted_features:
      - from: "complex_scoring"
        to: "rule_based_scoring"
  user_visible_notice:
    enabled: true
    message: "本次会议将以简化模式运行，结果仍可用，但不会写入长期记忆。"
  log_level: "warning"
```

---

## 8. 输入与输出设计

## 8.1 输入

| 输入来源                  | 输入内容                                               |  是否必需 | 说明              |
| --------------------- | -------------------------------------------------- | ----: | --------------- |
| 用户输入                  | 原始请求、目标、约束、材料                                      |     是 | 用于判断会议类型和复杂度    |
| Meeting Type Template | 完整 Stage、Agent、Skill、State、Output 定义               |     是 | 本模块基于它裁剪 MVP    |
| Meeting Instance      | meeting_id、当前状态、运行模式                               | 创建后必需 | Runtime 中做降级时需要 |
| Stage 输入              | 当前 Stage 类型、完成条件、缺失能力                              |    可选 | 用于 Stage 级降级    |
| Agent Message 输入      | Agent 无响应、输出不合规、能力缺失                               |    可选 | 用于异常处理          |
| Memory 输入             | 可用记忆类型、检索状态、权限                                     |    可选 | 判断是否启用 Memory   |
| State 输入              | 当前 Meeting State、Stage State、Module State          |     是 | 判断是否满足运行条件      |
| Event 输入              | profile_selection_requested、degradation_required 等 |     是 | 事件驱动调用入口        |

---

## 8.2 输出

| 输出对象             | 输出内容                                                       | 用户可见 | 说明                   |
| ---------------- | ---------------------------------------------------------- | ---: | -------------------- |
| Controller       | selected_profile、stage_plan、feature_gates、degradation_plan |    否 | Controller 用于创建和执行会议 |
| Stage            | compressed_stage_plan、stage_success_criteria               |    否 | Stage 执行依据           |
| Agent            | required_capability_slots、agent_merge_plan                 |    否 | 用于服务 Agent 调度        |
| Memory           | memory_commit_policy、memory_commit_candidate_schema        |   部分 | 不直接写长期 Memory        |
| Output Generator | minimal_output_contract、degraded_notice                    |   部分 | 影响最终报告结构             |
| 用户               | 运行模式说明、能力限制、降级提示                                           |    是 | 仅暴露必要信息              |
| 系统内部             | dependency_manifest、debug_trace、validation_result          |    否 | 用于调试、回放、部署检查         |

---

## 9. 运行流程设计

```text
Step 1：接收 Profile 选择请求
Step 2：读取 Meeting Type Template
Step 3：解析系统可用能力
Step 4：选择 Landing Profile
Step 5：生成 MVP Runtime Plan
Step 6：执行 Readiness Check
Step 7：返回 Controller
Step 8：Runtime 中监听异常和降级事件
Step 9：Final 后执行 MVP Success Validation
Step 10：生成落地报告和 memory_commit_candidate
```

---

### Step 1：接收输入

触发条件：

```text
Meeting Controller 准备创建 Meeting Instance。
```

处理逻辑：

```text
接收 user_request、meeting_type、template_ref、system_capability_snapshot。
```

产物：

```yaml
profile_selection_context:
  meeting_type:
  user_request_ref:
  template_ref:
  capability_snapshot:
```

失败 / 降级：

| 情况                     | 处理                                  |
| ---------------------- | ----------------------------------- |
| meeting_type 不明确       | 返回 need_meeting_type_recommendation |
| template 缺失            | 中断创建                                |
| capability_snapshot 缺失 | 使用默认系统能力表，但标记 partial               |

---

### Step 2：解析当前 Meeting / Stage 状态

触发条件：

```text
初始创建或 Runtime 降级判断。
```

处理逻辑：

```text
读取当前 Meeting State、Stage State、Module State。
```

产物：

```yaml
runtime_context:
  meeting_phase:
  current_stage:
  active_profile:
  missing_capabilities:
```

失败 / 降级：

```text
State 不完整时，允许创建 partial profile，但必须写入 warnings。
```

---

### Step 3：执行核心判断

判断内容：

1. 当前会议类型是否支持 MVP Profile。
2. 必需能力是否齐全。
3. 是否需要合并 Agent。
4. 是否需要压缩 Stage。
5. 是否关闭高级功能。
6. 是否需要降级为 degraded profile。

产物：

```yaml
profile_decision:
  selected_profile:
  reason:
  disabled_features:
  merged_agents:
  deferred_capabilities:
```

---

### Step 4：生成模块结果

生成：

```yaml
runtime_plan:
  stage_plan:
  required_capability_slots:
  required_skills:
  minimal_state:
  output_contract:
  degradation_plan:
```

---

### Step 5：写入 State / Memory

本模块不直接 commit 业务 State，而是生成：

```yaml
state_update_request:
  target: "state_manager"
  patch:
    mvp_landing_state:
      selected_profile_id:
      feature_gates:
      readiness_status:
```

Memory 只生成：

```yaml
memory_commit_candidate:
  profile_used:
  validation_result:
  reusable_landing_pattern:
```

---

### Step 6：向 Controller 返回结果

Controller 接收：

```yaml
controller_result:
  action: "create_meeting_instance"
  landing_profile:
  stage_plan:
  feature_gates:
  warnings:
```

---

### Step 7：必要时触发后续 Event

可能触发：

```yaml
events:
  - mvp_profile_selected
  - mvp_degradation_required
  - mvp_readiness_check_failed
  - mvp_validation_completed
```

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                   | 需要增强的能力               | 典型输入              | 典型输出                    |
| ------ | ---------------------------------------- | --------------------- | ----------------- | ----------------------- |
| 创意推进   | 选择创意扩展 MVP Profile，启用发散、聚类、轻量评分、Top 方案输出 | 发散质量检查、创意去重、创意收敛      | 模糊创意、产品方向、游戏方向    | Top 3 创意、MVP 方案、可行性评估   |
| 方案评审   | 裁剪为输入解析、标准构建、方案评估、风险检查、结论输出              | 评价维度生成、证据要求、风险分级      | 待评审方案、目标、约束       | 评分矩阵、问题清单、修改建议          |
| 红队挑战会议 | 强制启用安全边界、风险发现、风险评分、防御建议，关闭危险细节输出         | 安全策略、风险优先级、防御性重写      | 系统设计、Agent 权限、工具链 | 风险表、防御建议、禁止内容摘要         |
| 剧情推演   | 使用候选剧情生成、一致性检查、状态 Diff、最终剧情输出            | 因果一致性、时间线检查、剧情 Hook   | 剧情背景、当前状态、推演目标    | 选定剧情路径、关键事件、状态更新        |
| 决策会议   | 启用问题框定、选项收集、标准构建、评估、风险、共识、决策输出           | 选项比较、权衡分析、少数意见保留      | 决策问题、候选方案、约束      | 推荐决策、评分、风险、行动项          |
| 历史人物扮演 | 启用时代边界、史实一致性、人物状态、语言风格监督                 | 时间点锚定、认知边界、来源标记       | 人物、时代、问题或推演场景     | 历史角色回应、边界警告、史实/推测区分     |
| 沙盒推演   | 启用 Turn Profile，保留行动、验证、后果、状态 Diff、收敛检测  | 回合控制、因果链、行动合法性        | 初始局势、参与方、规则       | Turn Output、状态变化、最终推演报告 |
| 头脑风暴   | 启用发散、监督、去重聚类、评分、Top 输出                   | 大量创意生成、反向头脑风暴、SCAMPER | 问题、目标、限制          | 创意簇、Top 创意、下一步建议        |
| 小说人物模拟 | 启用单人物行为预测、认知边界、人物一致性、剧情一致性               | BDI 推理、证据引用、人物状态      | 当前章节、人物、问题        | 候选行为、最可能行为、依据、可信度       |
| 宣发方案评价 | 启用方案理解、评价标准、五维评价、优化建议                    | 品牌一致性、受众匹配、传播效果、合规风险  | 宣发方案、目标用户、品牌定位    | 总评分、维度评分、风险、优化建议        |

---

## 11. 需要的 Skill 设计

| Skill                              | 作用                                   | 输入                               | 输出                    | 适用场景         | 不适用场景               | 可复用性 |
| ---------------------------------- | ------------------------------------ | -------------------------------- | --------------------- | ------------ | ------------------- | ---- |
| profile_selection_skill            | 选择 mvp / standard / degraded Profile | meeting_type、capability_snapshot | selected_profile      | 所有会议         | 已强制指定 Profile 且无需检查 | 高    |
| capability_inventory_skill         | 识别当前系统可用 Agent、Skill、Tool、Module     | system_registry                  | capability_snapshot   | 启动前检查        | 静态离线文档生成            | 高    |
| stage_compression_skill            | 将完整 Stage Chain 压缩为 MVP Stage        | full_stage_plan、rules            | compressed_stage_plan | MVP 创建       | 需要完整复杂流程时           | 高    |
| agent_merge_planning_skill         | 判断哪些 Service Agent 可合并               | full_agent_list、capability_slots | merge_plan            | MVP 裁剪       | 安全关键 Agent 不能合并时    | 高    |
| deferred_capability_planning_skill | 生成暂缓能力清单                             | full_capabilities、mvp_goal       | defer_list            | 产品落地         | 已完整上线时              | 高    |
| minimal_state_selection_skill      | 选择 MVP 必需 State                      | full_state_schema、meeting_type   | mvp_state_schema      | MVP Runtime  | 高审计场景需要完整 State     | 高    |
| output_contract_generation_skill   | 生成最小输出字段                             | meeting_type、goal                | output_contract       | Final 输出前    | 开放式自由聊天             | 高    |
| degradation_planning_skill         | 生成降级策略                               | runtime_error、policy             | degraded_plan         | 异常处理         | 必须中断的安全问题           | 高    |
| readiness_check_skill              | 检查是否具备最小运行能力                         | profile、capability_snapshot      | readiness_result      | Meeting 创建前  | 无需运行时               | 高    |
| mvp_success_validation_skill       | 验证 MVP 会议是否成功                        | stage_outputs、final_output       | validation_result     | Final 后      | 草稿模式                | 高    |
| feature_gate_resolution_skill      | 解析启用 / 关闭哪些高级能力                      | profile、config                   | feature_gates         | 所有 Profile   | 无配置系统               | 高    |
| landing_adapter_mapping_skill      | 将通用能力映射到具体会议类型                       | meeting_type、capability_contract | adapter_plan          | 多会议类型        | 单一会议系统              | 高    |
| memory_commit_candidate_skill      | 生成 Memory 写入候选                       | final_output、profile             | memory_candidate      | MVP Final 后  | 禁止 Memory 的场景       | 中    |
| user_notice_generation_skill       | 生成用户可见的降级说明                          | degraded_state                   | notice                | 降级 / partial | 内部调试                | 中    |
| dependency_manifest_skill          | 生成工程依赖清单                             | selected_profile                 | dependency_manifest   | 部署检查         | 原型文档                | 高    |

---

## 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "TRIGGER_ON_MEETING_CREATE"
    when: "meeting_controller.pre_create"
    action: "select_landing_profile"

  - rule_id: "TRIGGER_ON_CAPABILITY_MISSING"
    when: "runtime.capability_missing"
    action: "evaluate_degradation"

  - rule_id: "TRIGGER_ON_FINAL_OUTPUT"
    when: "meeting.final_output_generated"
    action: "validate_mvp_success"
```

---

## 12.2 选择规则

```yaml
selection_rules:
  priority:
    - user_forced_profile
    - meeting_type_template_default
    - system_capability_based
    - fallback_degraded

  default:
    if_no_profile_specified: "mvp"
```

---

## 12.3 优先级规则

```yaml
priority_rules:
  safety_boundary:
    priority: 100
    description: "安全边界高于功能完整性"

  required_state_integrity:
    priority: 90
    description: "必要 State 缺失时不能继续完整模式"

  output_contract:
    priority: 80
    description: "最终输出必须满足最小字段"

  optional_feature:
    priority: 30
    description: "高级能力缺失时优先关闭，而不是中断"
```

---

## 12.4 冲突处理规则

```yaml
conflict_rules:
  - conflict: "profile_requires_skill_but_skill_missing"
    resolution: "degrade_or_abort"
    abort_if_required: true

  - conflict: "two_rules_select_different_profiles"
    resolution: "choose_more_conservative_profile"

  - conflict: "template_enables_feature_but_profile_disables_it"
    resolution: "profile_overrides_template_for_runtime"

  - conflict: "user_requires_advanced_feature_but_system_unavailable"
    resolution: "return_partial_notice"
```

---

## 12.5 降级规则

```yaml
degradation_rules:
  - missing: "long_term_memory_commit"
    action: "use_memory_commit_candidate"

  - missing: "complex_scoring_agent"
    action: "use_rule_based_scoring"

  - missing: "dynamic_stage_insertion"
    action: "use_fixed_stage_plan"

  - missing: "multi_supervisor_parallel"
    action: "use_single_supervisor"

  - missing: "participant_agent"
    action: "use_service_agent_only_if_meeting_type_allows"

  - missing: "safety_supervisor_in_redteam"
    action: "abort_meeting"
```

---

## 12.6 完成判断规则

```yaml
completion_rules:
  minimum_success:
    - required_stages_completed: true
    - final_output_contract_satisfied: true
    - critical_errors_absent: true
    - state_update_candidate_generated: true

  partial_success:
    - required_stages_completed: true
    - final_output_contract_satisfied: false
    - degraded_notice_generated: true

  failure:
    - critical_required_capability_missing: true
    - unsafe_output_unrecoverable: true
```

---

## 12.7 可见性规则

```yaml
visibility_rules:
  user_visible:
    - selected_mode_if_configured
    - degraded_notice
    - partial_status
    - final_output_contract_fields

  system_internal:
    - agent_merge_plan
    - feature_gates
    - dependency_manifest
    - capability_snapshot
    - debug_trace
```

---

## 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  mvp:
    direct_long_term_write: false
    allow_candidate: true

  allowed_candidates:
    - reusable_landing_pattern
    - final_decision_summary
    - validated_mitigation_pattern
    - user_confirmed_preference

  prohibited:
    - unsafe_redteam_details
    - raw_agent_internal_trace
    - incomplete_private_state
    - invalid_actions
```

---

## 12.9 写入 State 规则

```yaml
state_write_rules:
  writer: "state_management_agent_only"

  allowed_state:
    - mvp_landing_module_state
    - selected_profile
    - feature_gates
    - degradation_status
    - validation_status

  prohibited_direct_write:
    - business_domain_state
    - participant_agent_state
    - long_term_memory
```

---

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  can_override:
    - preferred_profile
    - output_detail_level
    - allow_degraded_mode

  cannot_override:
    - safety_boundary
    - required_state_integrity
    - prohibited_memory_write
    - critical_supervision_required
```

---

## 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Controller 在以下时机调用 MVP与落地 模块：

1. Meeting 创建前。
2. Meeting Type 推荐后。
3. Meeting Type Template 加载后。
4. Stage Plan 生成前。
5. Runtime 发现能力缺失时。
6. Agent 无响应或输出不合规时。
7. Final Output 生成后。
8. 需要判断会议是否 partial / degraded / success 时。

---

## 13.2 Controller 给它什么输入

```yaml
controller_to_mvp_landing:
  meeting_id:
  user_request_ref:
  meeting_type:
  meeting_type_template:
  system_capability_snapshot:
  current_state_refs:
    - meeting_state
    - stage_state
    - module_state
  runtime_error: optional
  preferred_profile: optional
```

---

## 13.3 它返回什么结果

```yaml
mvp_landing_to_controller:
  selected_profile:
  stage_plan:
  feature_gates:
  required_service_capabilities:
  minimal_state_schema:
  output_contract:
  degradation_plan:
  readiness_result:
  validation_result:
  controller_recommended_action:
    enum:
      - create_meeting
      - continue
      - degrade
      - pause
      - terminate
      - request_user_input
```

---

## 13.4 Controller 如何解释结果

| 返回结果               | Controller 行为                   |
| ------------------ | ------------------------------- |
| create_meeting     | 创建 Meeting Instance 并绑定 Profile |
| continue           | 继续执行当前 Stage                    |
| degrade            | 切换到 degraded profile            |
| pause              | 暂停会议，等待用户补充或系统恢复                |
| terminate          | 终止会议并生成失败记录                     |
| request_user_input | 请求用户补充必要信息                      |

---

## 13.5 它是否能主动触发 Event

可以，但只能触发系统控制类 Event，例如：

```yaml
allowed_events:
  - mvp_profile_selected
  - mvp_degradation_required
  - mvp_validation_failed
  - mvp_readiness_check_failed
```

它不能直接触发业务 Agent 发言。

---

## 13.6 它是否能修改 State

不能直接修改业务 State。

它只能生成：

```yaml
state_update_request:
  target: "StateManagementAgent"
```

由 State Management Agent 统一写入。

---

## 13.7 它是否能影响 Stage 流程

可以。

影响方式包括：

1. 使用压缩 Stage Plan。
2. 禁用动态 Stage 插入。
3. 限制最大 Turn 数。
4. 合并多个 Stage。
5. 要求某些 Stage 必须存在。
6. 在异常时建议跳过可选 Stage。

---

## 13.8 它是否能终止 / 暂停 / 降级会议

它不能直接终止会议，但可以向 Controller 返回建议：

```yaml
recommended_action:
  - terminate
  - pause
  - degrade
```

最终执行权属于 Meeting Controller。

---

## 14. 和 Memory / State 的关系

## 14.1 需要读哪些 State

```yaml
read_state:
  - meeting_state:
      fields:
        - meeting_id
        - meeting_type
        - current_stage
        - runtime_mode
  - stage_state:
      fields:
        - current_stage_id
        - completed_stages
        - failed_stages
  - module_state:
      fields:
        - selected_profile_id
        - feature_gates
        - degradation_status
  - capability_state:
      fields:
        - available_agents
        - available_skills
        - available_tools
```

---

## 14.2 需要写哪些 State

通过 State Management Agent 写入：

```yaml
write_state:
  - mvp_landing_state:
      - selected_profile_id
      - profile_version
      - readiness_status
      - feature_gates
      - disabled_features
      - deferred_capabilities
      - validation_status
      - degraded_status
```

---

## 14.3 需要读哪些 Memory

MVP 阶段通常只读轻量 Memory：

```yaml
read_memory:
  optional:
    - prior_landing_profiles
    - user_preferred_profile
    - meeting_type_success_patterns
    - reusable_stage_templates
```

---

## 14.4 需要写哪些 Memory

MVP 阶段不直接写长期 Memory，只生成候选：

```yaml
memory_commit_candidate:
  - selected_profile
  - validation_result
  - reusable_landing_pattern
  - deferred_capability_feedback
```

---

## 14.5 临时上下文

```yaml
temporary_context:
  - capability_snapshot
  - readiness_check_context
  - degradation_evaluation_context
  - output_contract_check_context
```

---

## 14.6 长期保存

```yaml
long_term_persistable:
  - validated_profile_effectiveness
  - reusable_mvp_patterns
  - meeting_type_landing_metrics
  - user_confirmed_runtime_preferences
```

---

## 14.7 调试记录

```yaml
debug_only:
  - full_capability_snapshot
  - rule_matching_trace
  - agent_merge_reasoning
  - failed_profile_candidates
```

---

## 14.8 用户可见内容

```yaml
user_visible:
  - 当前是否为简化模式
  - 哪些高级能力未启用
  - 结果是否 partial
  - 降级原因摘要
  - 最终输出字段
```

---

## 15. 失败、异常和降级机制

| 异常情况        | 处理方式                                                |       是否中断会议 | 是否标记 partial | 是否写入日志 |
| ----------- | --------------------------------------------------- | -----------: | -----------: | -----: |
| 输入缺失        | 判断是否为必填；必填缺失则请求补充或生成 partial profile                |        视字段而定 |            是 |      是 |
| 输出不合规       | 要求 Output Generator 按最小合同重生成；失败则 partial            |            否 |            是 |      是 |
| 状态冲突        | 交给 State Management Agent 生成冲突报告；Controller 决定暂停或降级 |           可能 |            是 |      是 |
| Agent 无响应   | 使用合并 Agent、规则 Skill 或跳过可选能力                         | 否，除非必需 Agent |            是 |      是 |
| Memory 检索失败 | 关闭 Memory 注入，使用当前上下文，生成 memory_unavailable warning  |            否 |            是 |      是 |
| 规则冲突        | 按优先级选择更保守规则                                         |            否 |          视情况 |      是 |
| 超时          | 关闭可选 Stage，压缩输出，必要时终止                               |           可能 |            是 |      是 |
| 必需 Skill 缺失 | 尝试降级；不可降级则终止                                        |           可能 |            是 |      是 |
| 安全边界缺失      | 红队、历史、小说等高风险场景直接终止或暂停                               |            是 |            否 |      是 |
| Profile 不存在 | 回退到 default_mvp_profile；失败则中断创建                     |           可能 |            是 |      是 |

---

## 16. MVP 版本设计

## 16.1 最小可用能力

MVP与落地 模块的 MVP 版本必须支持：

```yaml
mvp_minimum_capabilities:
  - profile_selection
  - fixed_mvp_stage_plan_selection
  - required_capability_check
  - feature_gate_resolution
  - minimal_state_schema_selection
  - minimal_output_contract_selection
  - simple_degradation_policy
  - mvp_success_validation
```

---

## 16.2 不做哪些高级能力

```yaml
mvp_not_include:
  - 自动生成全新 Profile
  - 复杂 A/B 灰度实验
  - 多版本 Profile 自动优化
  - 动态 Stage 插入
  - 复杂长期 Memory Commit
  - 可视化调试面板
  - 多 Supervisor 并行调度
  - 自动性能调优
  - 自动成本优化
  - 跨会议长期复盘系统
```

---

## 16.3 最少需要哪些配置

```yaml
minimum_config:
  module_enabled: true
  default_profile: "mvp"
  meeting_type_to_profile_map:
    brainstorm: "brainstorm_mvp_v1"
    decision: "decision_mvp_v1"
    redteam: "redteam_mvp_v1"
  required_capability_slots:
    - input_intake
    - meeting_recommendation
    - controller_execution
    - output_synthesis
    - state_update
  degradation_policy: "simple"
```

---

## 16.4 最少需要哪些数据结构

```yaml
minimum_data_structures:
  - MVPProfile
  - CapabilityContract
  - FeatureGateSet
  - StagePlanRef
  - MinimalStateSchemaRef
  - OutputContractRef
  - DegradationPlan
  - ValidationResult
```

---

## 16.5 最少需要接入哪些系统模块

```yaml
minimum_integrations:
  - Meeting Controller
  - Meeting Type Template Registry
  - Stage Planner
  - Agent / Skill Registry
  - State Management Agent
  - Output Generator
  - Event Queue
  - Message System
```

Memory System 在 MVP 中可以只接入候选写入，不做长期 commit。

---

## 16.6 如何验证 MVP 是否成功

```yaml
mvp_success_validation:
  product_criteria:
    - 用户输入后可以自动选择一个可运行 Profile
    - 能生成固定 Stage Plan
    - 能完成至少一种会议类型的完整闭环
    - 能输出结构化结果
    - 能标记 partial / degraded

  engineering_criteria:
    - 每次 Meeting Instance 都绑定 profile_id
    - Stage Plan 可配置
    - 必需能力缺失时不会无声失败
    - 输出合同可校验
    - State 中有 landing_module_state
    - 日志中可追踪 Profile 选择原因
```

---

## 17. 完整版本设计

完整版本可以扩展为：

```yaml
full_version_capabilities:
  advanced_config:
    - 多 Profile 共存
    - 基于用户、场景、成本、风险自动选 Profile
    - Feature Gate 灰度发布
    - Profile 版本管理

  multi_meeting_adaptation:
    - 每种 Meeting Type 独立 Landing Adapter
    - 自动 Stage Compression
    - 自动 Agent Merge Recommendation
    - 自动 Skill Substitution

  complex_policy:
    - 成本优先策略
    - 质量优先策略
    - 安全优先策略
    - 速度优先策略
    - 可解释性优先策略

  supervision:
    - Profile 适配质量评估
    - MVP 成功率统计
    - 降级原因聚类
    - 输出合同违约检测

  auto_correction:
    - 自动切换备用 Skill
    - 自动插入补全 Stage
    - 自动重生成不合规输出
    - 自动生成修复建议

  explainability:
    - Profile 选择原因
    - 被关闭能力说明
    - Agent 合并原因
    - Stage 压缩原因
    - 降级原因

  replay:
    - 记录 Profile 版本
    - 记录 Feature Gate
    - 记录 Stage Plan
    - 记录异常和降级事件
    - 支持按当时配置回放

  observability:
    - Profile 使用次数
    - 成功率
    - partial 率
    - 降级率
    - 平均 Stage 数
    - 平均成本
    - 输出合同通过率

  extensibility:
    - 新会议类型注册 Landing Adapter
    - 新 Profile 注册
    - 新降级策略注册
    - 新 Feature Gate 注册
```

---

## 18. 配置示例

```yaml
meeting_type_template:
  type: "brainstorm"
  template_id: "BRAINSTORM_STANDARD_TEMPLATE_V1"
  name: "头脑风暴会议"

  modules:
    mvp_landing_module:
      enabled: true
      default_profile: "brainstorm_mvp_v1"
      expose_profile_to_user: true

      supported_profiles:
        - profile_id: "brainstorm_mvp_v1"
          profile_type: "mvp"
          version: "1.0.0"
        - profile_id: "brainstorm_standard_v1"
          profile_type: "standard"
          version: "1.0.0"
        - profile_id: "brainstorm_degraded_v1"
          profile_type: "degraded"
          version: "1.0.0"

      profile_selection:
        strategy: "meeting_type_first"
        fallback_profile: "brainstorm_degraded_v1"
        rules:
          - rule_id: "SELECT_MVP_DEFAULT"
            condition:
              meeting_type: "brainstorm"
              user_requested_mode: null
            action:
              select_profile: "brainstorm_mvp_v1"

          - rule_id: "SELECT_DEGRADED_ON_MISSING_JUDGE"
            condition:
              missing_capability: "creativity_quality_judge"
            action:
              select_profile: "brainstorm_degraded_v1"

      mvp_profile:
        profile_id: "brainstorm_mvp_v1"
        goal: "完成一次从问题解析、发散、监督、聚类、评分到 Top 输出的最小头脑风暴闭环"

        required_capability_slots:
          - slot_id: "input_intake"
            required: true
            preferred_agent: "MeetingIntakeAgent"

          - slot_id: "meeting_recommendation"
            required: true
            preferred_agent: "MeetingRecommendationAgent"

          - slot_id: "stage_planning"
            required: true
            preferred_agent: "MeetingPlannerAgent"

          - slot_id: "runtime_control"
            required: true
            preferred_agent: "MeetingControllerAgent"

          - slot_id: "divergence_supervision"
            required: true
            preferred_agent: "DivergenceSupervisorAgent"

          - slot_id: "idea_structuring"
            required: true
            preferred_agent: "IdeaStructuringAgent"

          - slot_id: "quality_scoring"
            required: true
            preferred_agent: "CreativityQualityJudgeAgent"
            fallback:
              type: "rule_based_skill"
              skill: "idea_scoring_skill"

          - slot_id: "output_synthesis"
            required: true
            preferred_agent: "FinalOutputAgent"

          - slot_id: "state_update"
            required: true
            preferred_agent: "StateManagerAgent"

        agent_merge_plan:
          - capability: "anti_derailment"
            merge_into: "divergence_supervision"
            reason: "MVP 阶段使用规则检查即可"

          - capability: "convergence_supervision"
            merge_into: "quality_scoring"
            reason: "MVP 阶段评分排序后直接收敛"

        deferred_capabilities:
          - "multi_round_user_intervention"
          - "long_term_memory_commit"
          - "dynamic_stage_insertion"
          - "multi_participant_agent_orchestration"
          - "visual_replay"

        feature_gates:
          dynamic_stage_insertion: false
          long_term_memory_commit: false
          multi_round_debate: false
          secondary_divergence: true
          simple_rule_based_scoring: true

        stage_plan:
          stage_plan_id: "brainstorm_mvp_stage_plan_v1"
          stages:
            - id: "stage_01_intake"
              name: "输入解析"
              required: true
              capability_slots:
                - "input_intake"
              required_outputs:
                - "problem_frame"

            - id: "stage_02_recommendation_and_planning"
              name: "会议类型推荐与计划生成"
              required: true
              capability_slots:
                - "meeting_recommendation"
                - "stage_planning"
              required_outputs:
                - "selected_meeting_type"
                - "fixed_stage_plan"

            - id: "stage_03_divergence"
              name: "创意发散"
              required: true
              capability_slots:
                - "runtime_control"
                - "divergence_supervision"
              required_outputs:
                - "raw_ideas"

            - id: "stage_04_structuring"
              name: "去重聚类"
              required: true
              capability_slots:
                - "idea_structuring"
              required_outputs:
                - "idea_clusters"

            - id: "stage_05_scoring"
              name: "轻量评分"
              required: true
              capability_slots:
                - "quality_scoring"
              required_outputs:
                - "scored_ideas"
                - "top_candidates"

            - id: "stage_06_final_output"
              name: "最终输出"
              required: true
              capability_slots:
                - "output_synthesis"
                - "state_update"
              required_outputs:
                - "final_brainstorm_result"
                - "state_update_candidate"

        minimal_state:
          schema_id: "brainstorm_mvp_state_v1"
          required_states:
            - meeting_state
            - stage_state
            - idea_state
            - evaluation_state
            - output_state
            - mvp_landing_state

        output_contract:
          contract_id: "brainstorm_mvp_output_contract_v1"
          required_fields:
            - "problem_summary"
            - "selected_meeting_type"
            - "idea_clusters"
            - "top_ideas"
            - "evaluation_reason"
            - "recommended_next_action"
            - "warnings"
            - "memory_commit_candidate"

        degradation_policy:
          allow_degradation: true
          rules:
            - when: "quality_scoring_agent_unavailable"
              action: "use_rule_based_scoring"
              mark_partial: true

            - when: "memory_system_unavailable"
              action: "skip_memory_commit_candidate"
              mark_partial: false

            - when: "output_contract_missing_required_fields"
              action: "request_output_regeneration"
              max_attempts: 1
              mark_partial_if_failed: true

        validation:
          minimum_success_criteria:
            - "problem_frame_generated"
            - "at_least_10_raw_ideas_generated"
            - "ideas_clustered"
            - "top_3_selected"
            - "final_output_contract_satisfied"

      events:
        emit:
          - "mvp_profile_selected"
          - "mvp_degradation_required"
          - "mvp_validation_completed"

      state_write:
        writer: "StateManagementAgent"
        write_targets:
          - "mvp_landing_state"
          - "meeting_state.profile_ref"
          - "stage_state.stage_plan_ref"

      memory_policy:
        mode: "candidate_only"
        allow:
          - "successful_mvp_pattern"
          - "user_confirmed_preference"
        prohibit:
          - "raw_agent_trace"
          - "invalid_outputs"
```

---

## 19. 工程落地建议

## 19.1 应该设计成什么

建议设计成：

```text
Runtime Component + Configurable Service
```

而不是普通 Agent。

原因：

1. 它主要做策略解析、配置裁剪、Profile 选择。
2. 它需要被 Controller 稳定调用。
3. 它不应该像普通 Agent 一样自由生成内容。
4. 它需要可测试、可回放、可配置。

推荐工程形态：

```text
MvpLandingService
MvpProfileRegistry
LandingAdapterRegistry
CapabilityReadinessChecker
FeatureGateResolver
StageCompressionPlanner
MvpValidationService
```

---

## 19.2 是否需要独立 API

需要。

建议接口：

```yaml
apis:
  - select_profile(input) -> MvpLandingResult
  - check_readiness(profile_id, capability_snapshot) -> ReadinessResult
  - generate_stage_plan(profile_id, template_id) -> StagePlan
  - resolve_feature_gates(profile_id) -> FeatureGateSet
  - evaluate_degradation(error_context) -> DegradationPlan
  - validate_success(meeting_id, final_output) -> ValidationResult
```

---

## 19.3 是否需要异步执行

大部分不需要。

适合同步执行：

```yaml
sync:
  - profile_selection
  - readiness_check
  - feature_gate_resolution
  - output_contract_selection
```

适合异步执行：

```yaml
async:
  - success_metrics_collection
  - landing_pattern_analysis
  - debug_trace_persistence
  - long_term_profile_optimization
```

---

## 19.4 是否需要事件驱动

需要。

因为 Runtime 中可能出现能力缺失、Agent 超时、输出不合规等事件。

推荐事件：

```yaml
events:
  - capability_missing
  - agent_timeout
  - output_contract_violation
  - memory_unavailable
  - state_conflict
  - mvp_validation_failed
```

---

## 19.5 是否需要持久化

需要持久化以下内容：

```yaml
persist:
  - selected_profile_id
  - profile_version
  - feature_gates
  - stage_plan_ref
  - output_contract_ref
  - degradation_status
  - validation_result
```

不建议持久化：

```yaml
do_not_persist:
  - full raw agent traces
  - unsafe redteam details
  - temporary capability snapshot
  - internal rule matching scratchpad
```

---

## 19.6 是否需要日志

需要。

日志至少包括：

```yaml
logs:
  - profile_selection_log
  - readiness_check_log
  - stage_compression_log
  - degradation_log
  - validation_log
  - output_contract_check_log
```

---

## 19.7 是否需要可视化调试

MVP 阶段可以不做完整可视化，但建议保留数据结构。

未来可视化面板可以展示：

1. 当前会议使用哪个 Profile。
2. 哪些 Feature Gate 被关闭。
3. 哪些 Agent 被合并。
4. 哪些能力被暂缓。
5. 哪个 Stage 出现 partial。
6. 最终输出是否通过合同校验。

---

## 19.8 是否适合配置化

非常适合。

所有这些都应该配置化：

```yaml
configurable:
  - profile mapping
  - required capability slots
  - stage compression
  - agent merge plan
  - deferred capabilities
  - feature gates
  - output contract
  - degradation rules
  - validation criteria
```

---

## 19.9 和其他模块的依赖关系

```yaml
dependencies:
  required:
    - meeting_controller
    - meeting_type_template_registry
    - agent_registry
    - skill_registry
    - state_management_agent
    - event_queue
    - message_system
    - output_generator

  optional:
    - memory_system
    - observability_system
    - debug_replay_system
    - cost_control_system
    - evaluation_dashboard
```

---

## 20. 最终总结

```text
MVP与落地 模块的本质是：把完整 Multi-Agent Meeting System 裁剪成可上线、可运行、可验证、可降级的 Runtime Profile。

它解决的核心问题是：防止会议系统一开始过度复杂，确保不同会议类型都能以最小闭环稳定运行，并且能够被工程实现、调试、复盘和扩展。

它最重要的输入是：Meeting Type Template、用户请求、系统能力快照、当前 Meeting / Stage State、运行约束。

它最重要的输出是：selected_profile、compressed_stage_plan、required_capability_slots、feature_gates、minimal_state_schema、output_contract、degradation_plan、validation_result。

它和 Controller 的关系是：Controller 负责执行会议，本模块负责告诉 Controller 当前会议应该以什么 Profile、哪些 Stage、哪些能力、哪些降级规则运行。

它和 Memory / State 的关系是：本模块读取 Meeting / Stage / Capability State，写入 mvp_landing_state；MVP 阶段通常不直接写长期 Memory，只生成 memory_commit_candidate。

MVP 应该先实现：Profile 选择、能力检查、固定 Stage Plan、Feature Gate、最小 State、最小输出合同、简单降级、成功验证。

后续可以扩展：多 Profile 灰度、自动 Stage 压缩、自动 Agent 合并、复杂降级策略、可解释 Profile 选择、可回放、可观测、跨会议类型自动优化。
```
