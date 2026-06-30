下面是聚合后的通用设计文档。我先统一几个概念口径，再进入正式模块设计。

# 系统总体架构 模块设计文档

## 0. 先指出重复、冲突与统一口径

你提供的资料覆盖了决策会议、创意推进、剧情推演、历史人物扮演、圆桌会议、头脑风暴、宣发方案评价、小说人物模拟、方案评审、沙盒推演、红队挑战会议等多种会议类型。整体方向一致，但存在一些需要统一的地方。

### 0.1 “系统总体架构”不是一个普通 Agent

资料里大量出现：

* Meeting Controller Agent
* Meeting Recommendation Agent
* Stage Planner Agent
* Context Builder Agent
* Memory / State Manager Agent
* Supervisor Gate
* Final Output Agent

如果把“系统总体架构模块”也设计成一个 Agent，会导致职责过大、边界不清。

统一后：

```text
系统总体架构模块不是某一个 Agent，
而是定义 Multi-Agent Meeting System 如何被组织、配置、执行、监督、记录和扩展的 Runtime Blueprint Module。
```

它负责定义系统骨架，不直接代替 Controller 执行会议，也不直接代替 Service Agent 做具体判断。

---

### 0.2 “Judge / Supervisor / Evaluator”统一为 Service Agent Slot

不同资料里出现：

* Judge Agent
* Supervisor Agent
* Quality Judge
* Consistency Supervisor
* Risk Assessor
* Anti-Derailment Agent

这些本质上都是“服务型能力位”，不是具体与会人员。

统一后：

```text
Judge / Supervisor / Evaluator / Checker / Assessor
都归入 Service Agent Slot，由 Meeting Type Template 绑定具体 Skill。
```

---

### 0.3 “Stage Runtime / Stage Execution Loop / Turn Execution Loop”统一为 Stage Runtime

不同会议类型中有些是 Stage Loop，有些是 Turn Loop，有些是 Repair Loop。

统一后：

```text
Stage 是会议执行的基本单元。
Turn 是一种特殊 Stage Mode。
Repair Loop 是 Stage 内部的异常处理子流程。
```

也就是说：

```text
Meeting
  → Stage Pipeline
    → Stage Runtime
      → Normal Stage / Turn Stage / Repairable Stage
```

---

### 0.4 “Memory / State Manager”需要分层

资料中经常把 Memory 和 State 放在一起，但工程上必须区分。

统一后：

```text
State = 当前会议运行中的事实状态、阶段状态、临时状态。
Memory = 可复用、可追踪、跨会议或长期保留的信息。
```

系统总体架构模块不直接写 Memory，而是定义：

* 哪些内容应写入 State
* 哪些内容应提交给 Memory Committer
* 哪些内容只是 Trace / Debug Log
* 哪些内容可暴露给用户

---

### 0.5 “输入 → 输出”统一为通用会议转换链

不同会议类型的转换链不同，例如：

```text
Decision Problem → Options → Criteria → Evaluations → Decision
```

```text
Scene → State → Turn → Action → Consequence → State Diff
```

```text
Idea → Divergence → Structuring → Evaluation → Final Candidates
```

统一后抽象为：

```text
User Intent
  → Meeting Request Model
  → Meeting Type Selection
  → Runtime Blueprint
  → Meeting Instance
  → Stage Pipeline
  → Context Package
  → Agent / Skill Invocation Plan
  → Stage Outputs
  → State Diff
  → Quality / Supervisor Results
  → Final Result
  → Memory Commit Plan
```

---

# 1. 模块一句话定义

```text
系统总体架构模块是一个用于将不同类型 Multi-Agent Meeting 抽象为统一 Runtime Blueprint 的通用服务模块，它负责定义会议系统的分层结构、核心对象关系、执行主线、模块协作方式、状态与记忆边界、事件消息协议、配置规则和扩展机制。
```

它不是具体会议执行器，而是整个 Multi-Agent Meeting System 的“架构蓝图生成与约束模块”。

---

# 2. 模块在系统中的位置

## 2.1 所属层级

系统总体架构模块横跨多个层级，但它本身更接近：

| 层级                 | 是否属于 | 说明                                                       |
| ------------------ | ---: | -------------------------------------------------------- |
| Meeting 管理层        |    是 | 定义 Meeting Type、Meeting Instance、Stage Pipeline、会议生命周期   |
| Runtime 控制层        |    是 | 定义 Stage Runtime、Turn Runtime、Event Loop、Controller 协作方式 |
| Agent 服务层          |    是 | 定义 Service Agent Slot、Agent Registry、Skill Binding       |
| 监督 / 评估层           |    是 | 定义 Supervisor Gate、Quality Gate、Repair Loop 的通用位置        |
| Memory / Context 层 |    是 | 定义 Context Package、State Plane、Memory Commit 关系          |
| Output / Report 层  |    是 | 定义 Stage Output、Final Output、Report Contract             |
| 配置 / 策略层           |    是 | 定义 Template、Policy、Rule、Adapter、Override 机制              |

更准确地说：

```text
它是位于所有业务会议类型之上的 System Architecture Layer，
向下约束 Runtime，向上支撑产品配置。
```

---

## 2.2 和核心对象的关系

| 对象                     | 关系                                                              |
| ---------------------- | --------------------------------------------------------------- |
| Meeting Controller     | Controller 是执行者；系统总体架构模块提供 Runtime Blueprint、执行边界、阶段结构、模块协作规则   |
| Meeting Type Template  | Template 是配置源；系统总体架构模块定义 Template 必须包含哪些结构                      |
| Meeting Instance       | Instance 是运行实例；系统总体架构模块定义 Instance 的组成、状态索引和生命周期                |
| Stage                  | Stage 是执行单元；系统总体架构模块定义 Stage Pipeline、Stage Contract、Stage Mode |
| Turn                   | Turn 是 Stage 的一种执行模式；系统总体架构模块定义 Turn 的位置、输入输出与收敛规则              |
| Participant Agent      | 不设计具体与会人员；只定义 Participant Agent 如何被 Runtime 调用、隔离、上下文注入         |
| Service Agent          | 定义 Service Agent Slot、能力边界、调用时机和 Skill 绑定                       |
| Message System         | 定义消息类型、路由规则、可见性、消息到事件 / 状态变化的关系                                 |
| Event Queue            | 定义事件类型、触发点、优先级、合并 / 抑制 / 中断规则                                   |
| Memory System          | 定义哪些结果可以进入 Memory，如何生成 Memory Commit Plan                       |
| State Management Agent | State Manager 是状态写入执行者；系统总体架构模块定义 State 写入协议                    |
| Output Generator       | Output Generator 是最终表达生成者；系统总体架构模块定义输出结构和可解释性要求                 |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

没有系统总体架构模块，会出现以下问题。

### 3.1.1 会议流程不可控

不同会议类型都会自行发明流程：

* 决策会议有 Option / Criteria / Trade-off
* 头脑风暴有 Divergence / Convergence
* 剧情推演有 Candidate / Consistency / Repair
* 红队挑战有 Scope / Risk / Mitigation

如果没有统一架构，产品层会变成“每种会议单独做一套系统”。

结果是：

```text
会议类型越多，系统越难维护。
```

---

### 3.1.2 Agent 输出容易发散

如果没有统一 Stage、Context、Message、State 约束，Agent 会出现：

* 跑题
* 重复输出
* 彼此无关
* 结论无法收敛
* 中途改变目标
* 不知道当前处于哪个阶段

系统总体架构模块通过 Stage Contract 和 Context Package 约束每次 Agent 调用。

---

### 3.1.3 信息无法复用

没有统一 Memory / State 边界时，系统不知道：

* 哪些是临时上下文
* 哪些是阶段产物
* 哪些是会议级结论
* 哪些可以进入长期记忆
* 哪些只是调试日志

最终导致：

```text
会议做完了，但无法复盘，也无法复用。
```

---

### 3.1.4 决策不可追踪

尤其是决策会议、方案评审、红队挑战、宣发方案评价，如果没有统一架构，用户只能看到最终结论，看不到：

* 输入如何被解析
* 评价标准如何产生
* 风险如何被识别
* 冲突如何被处理
* 为什么做出这个结论

系统总体架构模块提供 Trace Contract，让结论可解释、可回放、可审计。

---

### 3.1.5 不同会议类型难以复用

头脑风暴和创意推进都需要：

* 发散
* 聚类
* 评价
* 收敛
* 输出

方案评审、红队挑战、宣发评价都需要：

* 对象理解
* 标准构建
* 多维评估
* 风险识别
* 建议生成

如果没有系统总体架构模块，这些能力会重复实现。

---

## 3.2 工程角度

### 3.2.1 降低 Controller 复杂度

如果 Controller 既负责：

* 推荐会议类型
* 创建实例
* 规划 Stage
* 分配 Agent
* 管理状态
* 调度消息
* 处理异常
* 生成输出

Controller 会变成巨型上帝对象。

系统总体架构模块把“结构定义”和“运行执行”分离：

```text
系统总体架构模块：定义怎么组织
Meeting Controller：按照定义去执行
```

---

### 3.2.2 避免逻辑散落在多个 Agent 中

没有统一架构时，每个 Agent 都可能偷偷承担架构职责：

* Intake Agent 决定流程
* Planner Agent 决定状态
* Supervisor Agent 决定终止
* Output Agent 决定 Memory 写入

这会让系统不可预测。

系统总体架构模块把这些约束放进 Template / Policy / Rule。

---

### 3.2.3 支持配置化

不同会议类型只是配置不同：

```text
相同 Runtime
不同 Template
不同 Stage Pipeline
不同 Service Agent Slot
不同 Skill Binding
不同 Policy
```

这使得新增会议类型不需要重写主流程。

---

### 3.2.4 支持状态隔离

工程上必须区分：

* Meeting State
* Stage State
* Turn State
* Agent Runtime State
* Memory Commit State
* Debug Trace State

系统总体架构模块定义这些状态的边界和访问规则。

---

### 3.2.5 支持日志、调试、回放

统一架构后，每次会议都能记录：

* 哪个 Template 被选中
* 哪些 Stage 被执行
* 哪些 Agent 被调用
* 哪些 Message 被路由
* 哪些 Event 被触发
* 哪些 State Diff 被提交
* 哪些 Supervisor Gate 通过或失败

这对工程调试非常重要。

---

# 4. 模块核心职责

| 职责                          | 说明                                                                         | 输入                              | 输出                           | 触发时机                 |
| --------------------------- | -------------------------------------------------------------------------- | ------------------------------- | ---------------------------- | -------------------- |
| 会议系统分层定义                    | 定义 Meeting、Stage、Agent、Skill、State、Memory、Message、Event、Output 等层级关系       | 系统默认配置、会议类型配置                   | Architecture Layer Map       | 系统启动、模板加载            |
| 会议类型架构适配                    | 将不同会议类型映射到统一 Runtime Blueprint                                             | Meeting Type Template、用户请求模型    | Meeting Architecture Profile | 创建会议前                |
| Runtime Blueprint 生成        | 生成一次会议的运行蓝图，包括 Stage Pipeline、Service Agent Slot、Skill Binding、State Plane | Meeting Request、Template、Policy | Runtime Blueprint            | Meeting Instance 创建前 |
| Stage Pipeline 规范化          | 将各会议类型的流程统一成 Stage 列表、Stage Mode、输入输出、完成条件                                 | Stage Template、Meeting Goal     | Normalized Stage Plan        | Meeting Planning 阶段  |
| Service Agent Slot 定义       | 定义需要哪些服务型 Agent 能力位，而不是具体 Agent 实现                                         | Meeting Type、Stage Plan         | Service Agent Slot Map       | Agent Registry 匹配前   |
| Skill Binding 规则定义          | 定义每个 Stage / Service Slot 需要哪些 Skill                                       | Stage Plan、Skill Registry       | Skill Binding Plan           | Stage 执行前            |
| Context Package Contract 定义 | 规定每个 Stage 和 Agent 能拿到什么上下文                                                | Stage Input Rule、State、Memory   | Context Package Spec         | 每个 Stage 开始前         |
| Message / Event 协议定义        | 规定消息类型、事件类型、路由、优先级、可见性                                                     | Message Policy、Event Policy     | Message/Event Contract       | 系统初始化、Stage 执行中      |
| State / Memory 边界定义         | 规定哪些内容进入 State，哪些进入 Memory，哪些只进入 Trace                                     | State Policy、Memory Policy      | State/Memory Routing Rule    | Stage Output 产生后     |
| Quality Gate 结构定义           | 定义监督检查点的位置、输入输出、通过 / 失败 / 修复逻辑                                             | Supervisor Policy、Stage Plan    | Supervisor Gate Plan         | Stage 执行前、输出后        |
| 降级与异常策略定义                   | 定义 partial、degraded、timeout、conflict、missing input 的处理方式                   | Error Policy、Runtime Status     | Degraded Handling Plan       | 异常发生时                |
| 输出契约定义                      | 定义阶段输出、最终输出、用户可见输出、系统内部输出                                                  | Output Policy、Meeting Goal      | Output Contract              | 输出生成前                |
| Trace / Replay 契约定义         | 定义如何记录可回放信息                                                                | Runtime Events、State Diff       | Trace Contract               | 全流程                  |

---

# 5. 模块不负责什么

该模块不负责：

1. **不负责设计具体与会人员 Agent**
   不定义 CEO Agent、专家 Agent、历史人物 Agent、小说人物 Agent、NPC Agent 等。

2. **不负责执行具体会议流程**
   执行由 Meeting Controller 和 Stage Runtime 完成。

3. **不负责直接生成最终内容**
   最终报告、剧情、决策建议由 Output Generator / Final Result Composer 生成。

4. **不负责直接修改 State**
   它只生成 State Write Plan 或 State Routing Rule，真正写入由 State Management Agent 执行。

5. **不负责直接写入 Memory**
   它只生成 Memory Commit Plan，真正提交由 Memory Committer / Memory System 执行。

6. **不负责 Agent 具体推理**
   它不决定某个 Agent 如何思考，只定义调用边界、上下文、输入输出契约。

7. **不负责具体监督判断**
   例如史实一致性、风险等级、创意质量，不由该模块判断，而由对应 Supervisor / Evaluator Service Agent 或 Skill 判断。

8. **不负责用户界面展示**
   它只定义哪些信息用户可见，具体 UI 展示由产品层或 Output 层实现。

---

## 5.1 和核心模块的边界

| 模块                     | 系统总体架构模块负责                       | 对方模块负责           |
| ---------------------- | -------------------------------- | ---------------- |
| Meeting Controller     | 提供 Runtime Blueprint、规则、Stage 结构 | 按 Blueprint 执行会议 |
| Participant Agent      | 定义调用协议和上下文边界                     | 生成具体发言、想法、行为、观点  |
| Service Agent          | 定义服务能力位和调用时机                     | 执行分析、监督、评估、整理    |
| Memory System          | 定义 Memory 写入规则                   | 检索、存储、索引、召回      |
| State Management Agent | 定义 State 写入协议                    | 进行状态变更、冲突处理、版本记录 |
| Output Generator       | 定义输出契约                           | 生成用户可读的最终内容      |
| Judge / Supervisor     | 定义 Gate 位置和接口                    | 进行具体质量判断         |

---

# 6. 核心概念抽象

| 概念                                | 定义                                                    | 作用                       | 是否入 State | 是否入 Memory | 是否用户可见 |
| --------------------------------- | ----------------------------------------------------- | ------------------------ | --------: | ---------: | -----: |
| Architecture Blueprint            | 一次会议的系统级运行蓝图                                          | 让 Controller 知道如何创建和执行会议 |         是 |         可选 |      否 |
| Meeting Type Architecture Profile | 某类会议的架构适配配置                                           | 支持不同会议类型复用同一 Runtime     |         是 |          是 |     可选 |
| Runtime Layer Map                 | 系统分层图                                                 | 定义模块位置和依赖关系              |         否 |          否 |     可选 |
| Meeting Instance Contract         | Meeting Instance 必须包含的字段和状态索引                         | 保证实例结构统一                 |         是 |          是 |      否 |
| Stage Pipeline                    | Stage 的有序列表                                           | 定义会议执行过程                 |         是 |          是 |   可见摘要 |
| Stage Contract                    | 每个 Stage 的输入、输出、完成条件、异常策略                             | 保证 Stage 可控执行            |         是 |         可选 |      否 |
| Stage Mode                        | Normal / Turn / Repairable 等执行模式                      | 支持不同会议流程                 |         是 |          否 |      否 |
| Service Agent Slot                | 服务型 Agent 能力位                                         | 解耦能力需求和具体 Agent 实现       |         是 |         可选 |      否 |
| Skill Binding Plan                | Stage / Agent / Skill 的绑定计划                           | 让 Runtime 知道调用哪些能力       |         是 |         可选 |      否 |
| Context Package Contract          | 每次调用 Agent 时可见的上下文结构                                  | 防止上下文污染和越界               |         是 |          否 |      否 |
| Message Contract                  | 消息类型、字段、路由、可见性规则                                      | 支持 Agent 间协作             |         是 |         可选 |      否 |
| Event Contract                    | 事件类型、优先级、触发规则                                         | 支持事件驱动 Runtime           |         是 |         可选 |      否 |
| State Plane                       | 状态分层，包括 Meeting / Stage / Turn / Agent / Domain State | 状态隔离和版本管理                |         是 |          是 |      否 |
| Memory Commit Plan                | 哪些结果应进入 Memory 的提交计划                                  | 支持复用和复盘                  |         是 |          是 |   可见摘要 |
| Supervisor Gate Plan              | 监督检查点设计                                               | 控制质量、风险、一致性              |         是 |         可选 |      否 |
| Degraded Manifest                 | partial / degraded / failed 的记录                       | 保证异常可解释                  |         是 |          是 |     可见 |
| Output Contract                   | 阶段输出和最终输出结构                                           | 保证结果结构化                  |         是 |          是 |      是 |
| Trace Contract                    | 调试、审计、回放记录协议                                          | 支持工程观测和回放                |         是 |         可选 |   内部为主 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
system_architecture_module_config:
  module_name: "system_architecture"
  version: "1.0.0"
  enabled: true

  required:
    - module_name
    - version
    - enabled
    - architecture_layers
    - default_runtime_contract
    - policies

  generated_by: "system"
  user_editable: false

  architecture_layers:
    meeting_management_layer:
      enabled: true
      components:
        - meeting_type_template
        - meeting_instance
        - meeting_lifecycle

    runtime_control_layer:
      enabled: true
      components:
        - meeting_controller
        - stage_runtime
        - turn_runtime
        - event_queue

    service_agent_layer:
      enabled: true
      components:
        - service_agent_slot
        - agent_registry
        - skill_registry

    context_state_memory_layer:
      enabled: true
      components:
        - context_package
        - state_plane
        - memory_commit_plan

    message_event_layer:
      enabled: true
      components:
        - message_contract
        - event_contract
        - routing_policy

    supervision_layer:
      enabled: true
      components:
        - supervisor_gate
        - quality_gate
        - repair_loop

    output_layer:
      enabled: true
      components:
        - stage_output_contract
        - final_output_contract
        - report_contract

  default_runtime_contract:
    stage_execution_model: "stage_pipeline"
    supported_stage_modes:
      - normal
      - turn
      - repairable
    state_write_mode: "state_manager_only"
    memory_write_mode: "memory_committer_only"
    agent_invocation_mode: "controller_mediated"

  policies:
    controller_policy_ref: "default_controller_policy"
    state_policy_ref: "default_state_policy"
    memory_policy_ref: "default_memory_policy"
    message_policy_ref: "default_message_policy"
    event_policy_ref: "default_event_policy"
    degradation_policy_ref: "default_degradation_policy"
    visibility_policy_ref: "default_visibility_policy"

  rules:
    template_merge_rule: "system_default_then_meeting_type_then_instance_override"
    missing_input_rule: "mark_partial_and_continue_when_possible"
    supervisor_failure_rule: "repair_or_degrade"
    state_conflict_rule: "state_manager_resolve"
    memory_commit_rule: "commit_only_approved_outputs"
```

---

## 7.2 Module State

```yaml
system_architecture_module_state:
  architecture_state_id: "arch_state_001"
  meeting_id: "meeting_123"
  meeting_type: "brainstorm"

  generated_by: "system"
  user_visible: false

  current_architecture_profile:
    profile_id: "brainstorm_arch_profile_v1"
    profile_version: "1.0.0"
    source_template_id: "brainstorm_template_v1"

  active_runtime_blueprint:
    blueprint_id: "runtime_blueprint_123"
    stage_pipeline_ref: "stage_pipeline_123"
    service_agent_slot_map_ref: "slot_map_123"
    skill_binding_plan_ref: "skill_plan_123"
    context_contract_ref: "context_contract_123"
    message_event_contract_ref: "message_event_contract_123"
    state_memory_contract_ref: "state_memory_contract_123"
    output_contract_ref: "output_contract_123"

  runtime_status:
    status: "initialized"
    current_stage_id: null
    degraded: false
    partial: false
    blocking_errors: []
    warnings: []

  trace:
    created_at: "2026-06-29T12:00:00+08:00"
    updated_at: "2026-06-29T12:00:00+08:00"
    generated_from:
      - "system_default_config"
      - "meeting_type_template"
      - "user_request"
```

---

## 7.3 Module Input

```yaml
system_architecture_module_input:
  required:
    - request_id
    - user_request
    - meeting_type_candidate
    - system_defaults

  request_id: "req_001"

  user_request:
    source: "user"
    user_visible: true
    content: {}
    goal: "生成一轮头脑风暴"
    constraints: []
    output_requirement: {}

  meeting_type_candidate:
    source: "meeting_type_recommender"
    type: "brainstorm"
    confidence: 0.86
    alternatives:
      - type: "creative_expansion"
        confidence: 0.72

  system_defaults:
    source: "system"
    default_stage_modes:
      - normal
      - turn
    default_state_policy_ref: "default_state_policy"
    default_memory_policy_ref: "default_memory_policy"

  meeting_type_template:
    source: "template_registry"
    template_id: "brainstorm_template_v1"
    stages: []
    service_agent_slots: []
    policies: {}

  meeting_instance_override:
    source: "controller"
    optional: true
    allowed_overrides:
      - output_format
      - max_turns
      - strictness
      - participant_selection_rule
```

---

## 7.4 Module Output

```yaml
system_architecture_module_output:
  required:
    - runtime_blueprint
    - stage_pipeline
    - service_agent_slot_map
    - skill_binding_plan
    - contracts
    - degraded_manifest

  runtime_blueprint:
    blueprint_id: "runtime_blueprint_123"
    meeting_id: "meeting_123"
    meeting_type: "brainstorm"
    execution_model: "stage_pipeline"
    created_by: "system_architecture_module"

  stage_pipeline:
    pipeline_id: "stage_pipeline_123"
    stages:
      - stage_id: "S0"
        stage_name: "Intake Parsing"
        stage_mode: "normal"
        required_inputs:
          - user_request
        expected_outputs:
          - intake_package
        completion_rule_ref: "input_completeness_rule"

  service_agent_slot_map:
    slot_map_id: "slot_map_123"
    slots:
      - slot_id: "slot_intake"
        slot_type: "intake"
        required: true
        candidate_agents:
          - "meeting_intake_agent"
        required_skills:
          - "input_parsing_skill"

  skill_binding_plan:
    binding_plan_id: "skill_plan_123"
    bindings:
      - stage_id: "S0"
        slot_id: "slot_intake"
        skill_id: "input_parsing_skill"

  contracts:
    context_contract_ref: "context_contract_123"
    message_contract_ref: "message_contract_123"
    event_contract_ref: "event_contract_123"
    state_contract_ref: "state_contract_123"
    memory_contract_ref: "memory_contract_123"
    output_contract_ref: "output_contract_123"

  degraded_manifest:
    partial: false
    degraded: false
    missing_required_fields: []
    disabled_capabilities: []
    warnings: []
```

---

## 7.5 Module Event

```yaml
system_architecture_module_event:
  event_id: "evt_architecture_blueprint_generated_001"
  event_type: "ARCHITECTURE_BLUEPRINT_GENERATED"
  source_module: "system_architecture"
  target:
    - "meeting_controller"
    - "event_queue"
  meeting_id: "meeting_123"
  stage_id: null

  payload:
    runtime_blueprint_ref: "runtime_blueprint_123"
    status: "ready"

  priority: "high"
  user_visible: false
  created_at: "2026-06-29T12:00:00+08:00"
```

常见事件类型：

```yaml
architecture_event_types:
  - ARCHITECTURE_PROFILE_SELECTED
  - ARCHITECTURE_BLUEPRINT_GENERATED
  - STAGE_PIPELINE_NORMALIZED
  - SERVICE_SLOT_MAP_GENERATED
  - SKILL_BINDING_PLAN_GENERATED
  - CONTEXT_CONTRACT_GENERATED
  - MESSAGE_EVENT_CONTRACT_GENERATED
  - STATE_MEMORY_CONTRACT_GENERATED
  - OUTPUT_CONTRACT_GENERATED
  - ARCHITECTURE_DEGRADED
  - ARCHITECTURE_BUILD_FAILED
```

---

## 7.6 Module Message

```yaml
system_architecture_module_message:
  message_id: "msg_architecture_ready_001"
  message_type: "ARCHITECTURE_READY_MESSAGE"
  source: "system_architecture_module"
  target: "meeting_controller"

  visibility:
    user_visible: false
    participant_visible: false
    service_agent_visible: true

  payload:
    meeting_id: "meeting_123"
    blueprint_id: "runtime_blueprint_123"
    next_action: "create_meeting_instance"

  metadata:
    trace_id: "trace_123"
    generated_at: "2026-06-29T12:00:00+08:00"
```

---

## 7.7 Module Result

```yaml
system_architecture_module_result:
  result_id: "arch_result_001"
  status: "success" # success | partial | degraded | failed

  meeting_id: "meeting_123"
  runtime_blueprint_ref: "runtime_blueprint_123"

  controller_instructions:
    next_step: "instantiate_meeting"
    required_actions:
      - "load_stage_pipeline"
      - "resolve_service_agents"
      - "initialize_state_plane"
      - "initialize_event_queue"

  state_write_plan:
    write_required: true
    target: "meeting_state"
    state_diff:
      architecture_blueprint_ref: "runtime_blueprint_123"
      stage_pipeline_ref: "stage_pipeline_123"

  memory_commit_plan:
    write_required: false
    reason: "architecture blueprint is runtime-specific"

  events_to_emit:
    - event_type: "ARCHITECTURE_BLUEPRINT_GENERATED"
      priority: "high"

  degraded_manifest:
    partial: false
    degraded: false
    reasons: []
```

---

## 7.8 Module Error / Degraded State

```yaml
system_architecture_module_error:
  error_id: "arch_error_001"
  error_type: "TEMPLATE_MISSING_REQUIRED_STAGE"
  severity: "medium" # low | medium | high | critical

  meeting_id: "meeting_123"
  recoverable: true
  user_visible: false

  message: "Meeting Type Template 缺少 Final Synthesis Stage"
  affected_components:
    - "stage_pipeline"
    - "output_contract"

  handling:
    action: "insert_default_final_stage"
    mark_partial: true
    continue_execution: true

  degraded_state:
    partial: true
    degraded: false
    missing_fields:
      - "final_stage"
    fallback_used:
      - "default_final_synthesis_stage"
```

---

# 8. 输入与输出设计

## 8.1 输入

### 8.1.1 用户输入

| 输入                      | 说明                   | 用户可见 | 是否必填 |
| ----------------------- | -------------------- | ---: | ---: |
| user_goal               | 用户想通过会议达成什么          |    是 |    是 |
| user_context            | 背景材料、剧情、方案、问题、场景等    |    是 |   可选 |
| constraints             | 用户提供的约束              |    是 |   可选 |
| output_requirement      | 用户希望的输出形式            |    是 |   可选 |
| participant_preferences | 用户对与会人员类型的偏好         |    是 |   可选 |
| strictness              | 严格度，例如史实严格、创意开放、风险保守 |    是 |   可选 |

---

### 8.1.2 Meeting Template 输入

| 输入                     | 说明              |
| ---------------------- | --------------- |
| meeting_type           | 会议类型            |
| default_goal           | 默认会议目标          |
| default_stage_pipeline | 默认阶段流程          |
| required_service_slots | 必需服务型 Agent 能力位 |
| optional_service_slots | 可选服务型 Agent 能力位 |
| stage_input_rules      | 每个 Stage 的输入要求  |
| stage_output_rules     | 每个 Stage 的输出要求  |
| completion_rules       | 完成条件            |
| degradation_rules      | 降级规则            |
| memory_rules           | Memory 写入规则     |
| state_rules            | State 写入规则      |

---

### 8.1.3 Meeting Instance 输入

| 输入                     | 说明                                              |
| ---------------------- | ----------------------------------------------- |
| meeting_id             | 当前会议实例 ID                                       |
| selected_meeting_type  | 已选会议类型                                          |
| meeting_goal           | 当前会议目标                                          |
| meeting_status         | created / running / paused / completed / failed |
| instance_overrides     | 本次会议覆盖配置                                        |
| participant_agent_refs | 与会人员引用                                          |
| service_agent_refs     | 服务型 Agent 引用                                    |

---

### 8.1.4 Stage 输入

| 输入                      | 说明                         |
| ----------------------- | -------------------------- |
| current_stage_id        | 当前 Stage                   |
| previous_stage_outputs  | 上游 Stage 结果                |
| stage_state             | 当前 Stage 状态                |
| stage_mode              | normal / turn / repairable |
| completion_status       | 当前完成状态                     |
| stage_degraded_manifest | 当前阶段降级状态                   |

---

### 8.1.5 Agent Message 输入

| 输入               | 说明       |
| ---------------- | -------- |
| message_type     | 消息类型     |
| source_agent     | 来源 Agent |
| target_scope     | 目标范围     |
| payload          | 语义内容     |
| routing_rule     | 路由规则     |
| visibility       | 可见性      |
| related_stage_id | 关联 Stage |

---

### 8.1.6 Memory 输入

| 输入                      | 说明          |
| ----------------------- | ----------- |
| retrieved_memory_refs   | 检索到的长期记忆    |
| meeting_history_summary | 历史会议摘要      |
| reusable_patterns       | 可复用流程、标准、偏好 |
| previous_decisions      | 历史决策或结论     |
| persistent_constraints  | 长期约束        |

---

### 8.1.7 State 输入

| 输入                  | 说明                                      |
| ------------------- | --------------------------------------- |
| meeting_state       | 会议级状态                                   |
| stage_state         | 阶段级状态                                   |
| turn_state          | 回合级状态                                   |
| domain_state        | 业务状态，例如 Idea Pool、Risk State、Plot State |
| agent_runtime_state | Agent 调用状态                              |
| degraded_state      | partial / degraded 信息                   |

---

### 8.1.8 Event 输入

| 输入            | 说明        |
| ------------- | --------- |
| event_type    | 事件类型      |
| event_source  | 事件来源      |
| priority      | 优先级       |
| payload       | 事件数据      |
| target_module | 目标模块      |
| interruptible | 是否可中断当前流程 |

---

## 8.2 输出

### 8.2.1 给 Controller 的输出

| 输出                       | 说明               |
| ------------------------ | ---------------- |
| Runtime Blueprint        | 本次会议运行蓝图         |
| Stage Pipeline           | 阶段计划             |
| Service Agent Slot Map   | 需要哪些服务能力         |
| Skill Binding Plan       | 每阶段绑定哪些 Skill    |
| State / Memory Contract  | 状态与记忆规则          |
| Event / Message Contract | 事件和消息协议          |
| Degraded Manifest        | 降级情况             |
| Controller Instructions  | Controller 下一步动作 |

---

### 8.2.2 给 Stage 的输出

| 输出                   | 说明                         |
| -------------------- | -------------------------- |
| Stage Contract       | 当前阶段输入、输出、完成规则             |
| Stage Mode           | normal / turn / repairable |
| Context Package Spec | 当前阶段上下文规格                  |
| Supervisor Gate Plan | 当前阶段监督门禁                   |
| Output Contract      | 阶段输出格式                     |

---

### 8.2.3 给 Agent 的输出

| 输出                      | 说明            |
| ----------------------- | ------------- |
| Invocation Contract     | Agent 调用契约    |
| Context Visibility Rule | 可见上下文范围       |
| Allowed Message Types   | 可输出消息类型       |
| Allowed Action Types    | 可输出 Action 类型 |
| Skill Requirements      | 需要使用的 Skill   |
| Output Schema           | Agent 输出结构    |

---

### 8.2.4 给 Memory 的输出

| 输出                 | 说明                                 |
| ------------------ | ---------------------------------- |
| Memory Commit Plan | 可写入 Memory 的内容                     |
| Memory Tags        | 标签                                 |
| Memory Scope       | meeting / user / domain / template |
| Retention Policy   | 保留策略                               |
| Evidence Links     | 证据引用                               |
| Do-Not-Commit List | 不应进入长期记忆的内容                        |

---

### 8.2.5 给 Output Generator 的输出

| 输出                       | 说明                         |
| ------------------------ | -------------------------- |
| Final Output Contract    | 最终输出结构                     |
| User Visible Fields      | 用户可见字段                     |
| Internal Fields          | 内部字段                       |
| Explanation Requirements | 可解释性要求                     |
| Degraded Disclosure Rule | 是否向用户说明 partial / degraded |

---

### 8.2.6 用户可见输出

通常只暴露：

* 会议类型
* 会议目标
* 阶段摘要
* 降级说明
* 最终结果结构
* 可解释性摘要
* 后续行动项

不暴露：

* 内部 Agent 调度细节
* 原始 Trace
* 全量 Prompt
* 内部 Memory 检索细节
* 安全边界内部策略
* Service Agent 私有判断过程

---

# 9. 运行流程设计

## Step 1：接收输入

### 触发条件

* 用户创建会议
* Controller 准备创建 Meeting Instance
* Meeting Type Recommender 已给出候选类型
* 或用户指定会议类型

### 处理逻辑

系统总体架构模块接收：

* 用户请求
* 候选会议类型
* 系统默认配置
* Meeting Type Template
* Instance Override

### 产物

```text
Architecture Build Request
```

### partial / degraded

| 情况          | 处理                                                          |
| ----------- | ----------------------------------------------------------- |
| 用户目标缺失      | 生成临时目标，标记 partial                                           |
| 会议类型缺失      | 请求 Meeting Type Recommender；若不可用，使用 default_general_meeting |
| Template 缺失 | 使用系统默认模板，标记 degraded                                        |

---

## Step 2：选择架构适配 Profile

### 触发条件

已确定或初步确定 meeting_type。

### 处理逻辑

根据会议类型选择对应 Architecture Profile：

* brainstorm_arch_profile
* decision_arch_profile
* redteam_arch_profile
* simulation_arch_profile
* review_arch_profile
* roleplay_arch_profile

### 产物

```text
Meeting Type Architecture Profile
```

### partial / degraded

| 情况            | 处理                           |
| ------------- | ---------------------------- |
| 没有专用 Profile  | 使用 generic_arch_profile      |
| 多个 Profile 匹配 | 按置信度 + 用户目标 + Template 优先级选择 |
| Profile 冲突    | 使用系统默认 Profile，并记录冲突         |

---

## Step 3：生成 Runtime Blueprint

### 触发条件

Architecture Profile 已确定。

### 处理逻辑

聚合：

```text
System Defaults
  + Meeting Type Template
  + User Request
  + Instance Override
  + Runtime Policy
```

生成：

* Stage Pipeline
* Service Agent Slot Map
* Skill Binding Plan
* Context Contract
* Event Contract
* Message Contract
* State Contract
* Memory Contract
* Output Contract

### 产物

```text
Runtime Blueprint
```

### partial / degraded

| 情况                    | 处理                     |
| --------------------- | ---------------------- |
| 缺少某个 Stage            | 插入默认 Stage 或标记 partial |
| 缺少 Service Agent Slot | 使用 Skill-only fallback |
| 缺少 Skill              | 标记 degraded，继续执行可用能力   |

---

## Step 4：规范化 Stage Pipeline

### 触发条件

Runtime Blueprint 初步生成后。

### 处理逻辑

将会议类型中的流程统一为：

```text
Setup Stage
Framing Stage
Context Stage
Generation / Evaluation / Simulation Stage
Supervision Stage
Convergence Stage
Final Synthesis Stage
Memory Commit Stage
```

不是所有会议都需要全部 Stage，但必须至少有：

```text
Intake / Planning / Execution / Final Synthesis
```

### 产物

```text
Normalized Stage Pipeline
```

### partial / degraded

| 情况                 | 处理                            |
| ------------------ | ----------------------------- |
| 没有 Final Synthesis | 自动补默认 Final Stage             |
| 没有 Completion Rule | 使用默认 Stage Output Exists Rule |
| Stage 顺序冲突         | 按依赖关系重排                       |

---

## Step 5：生成 Service Agent Slot Map

### 触发条件

Stage Pipeline 生成后。

### 处理逻辑

为每个 Stage 声明需要的服务能力位：

```text
Intake Slot
Planning Slot
Context Builder Slot
Execution Manager Slot
Supervisor Slot
Evaluator Slot
Convergence Slot
Output Slot
Memory Commit Slot
```

### 产物

```text
Service Agent Slot Map
```

### partial / degraded

| 情况           | 处理                   |
| ------------ | -------------------- |
| 必需 Slot 无实现  | 标记 degraded 或阻断      |
| 可选 Slot 无实现  | 跳过                   |
| 多个 Agent 可匹配 | 交给 Agent Registry 选择 |

---

## Step 6：生成 Context / Message / Event Contract

### 触发条件

Agent Slot 和 Stage 已确定。

### 处理逻辑

定义：

* 每个 Stage 可以读取哪些 State
* 每个 Agent 可以看到哪些 Context
* 消息如何路由
* 事件如何触发
* 哪些消息可以产生 State Diff
* 哪些事件可以中断 Stage

### 产物

```text
Runtime Communication Contract
```

### partial / degraded

| 情况         | 处理                     |
| ---------- | ---------------------- |
| Context 过大 | 启用摘要 + 引用模式            |
| 可见性规则冲突    | 使用最小可见原则               |
| 消息类型不合法    | 丢弃或转为 internal_warning |

---

## Step 7：生成 State / Memory Contract

### 触发条件

Stage Output Contract 确定后。

### 处理逻辑

定义：

```text
Stage Output → Stage State
Final Output → Meeting State
Approved reusable result → Memory Commit Plan
Debug info → Trace Log
```

### 产物

```text
State / Memory Routing Contract
```

### partial / degraded

| 情况         | 处理                          |
| ---------- | --------------------------- |
| Memory 不可用 | 只写 State，标记 memory_degraded |
| State 冲突   | 交给 State Manager 解决         |
| 输出证据不足     | 不写长期 Memory                 |

---

## Step 8：返回 Controller

### 触发条件

Blueprint 生成完成。

### 处理逻辑

返回：

* Runtime Blueprint
* Controller Instructions
* Initial State Write Plan
* Events to Emit
* Degraded Manifest

### 产物

```text
Architecture Module Result
```

### partial / degraded

| 情况     | 处理                        |
| ------ | ------------------------- |
| 可继续    | Controller 创建会议并继续        |
| 不可继续   | Controller 暂停或终止          |
| 需要用户确认 | Controller 根据用户干预规则决定是否询问 |

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                                                  | 需要增强的能力                                    | 典型输入           | 典型输出                                            |
| ------ | ------------------------------------------------------- | ------------------------------------------ | -------------- | ----------------------------------------------- |
| 创意推进   | 将创意从 Intake → 发散 → 结构化 → 收敛 → 输出                        | 发散/收敛结构、创意质量评估、Novelty 维度                  | 创意、目标、领域、约束    | Creative Runtime Blueprint、Idea Stage Pipeline  |
| 方案评审   | 将方案评审抽象为对象理解 → 维度构建 → 多维评估 → 建议                         | Review Lens、风险分类、质量门禁                      | 方案、目标、评审标准     | Review Architecture Profile、Review Stage Plan   |
| 红队挑战会议 | 将挑战流程抽象为范围界定 → 威胁/失败建模 → 风险排序 → 修复建议                    | 安全边界、风险模型、合规降级                             | 挑战对象、背景、风险范围   | Redteam Blueprint、Safety Boundary Contract      |
| 剧情推演   | 将剧情推演抽象为上下文加载 → 候选生成 → 一致性监督 → 状态更新                     | 时间线、设定一致性、剧情状态 State Diff                  | 剧情背景、当前状态、推演目标 | Plot Simulation Blueprint、Plot State Contract   |
| 决策会议   | 将决策流程抽象为问题定义 → 选项 → 标准 → 评估 → 权衡 → 决策                   | Criteria Builder、Trade-off、Consensus       | 决策问题、候选方案、偏好   | Decision Blueprint、Decision Output Contract     |
| 历史人物扮演 | 将角色扮演抽象为时间锚定 → 认知边界 → 扮演执行 → 监督修复                       | 历史时间线、时代认知、史料可靠性                           | 人物、时间点、任务      | Historical Roleplay Blueprint、Boundary Contract |
| 沙盒推演   | 将推演抽象为 State → Turn → Action → Consequence → State Diff | Turn Runtime、规则验证、因果一致性                    | 场景、参与方、规则、初始状态 | Simulation Turn Blueprint、State Diff Contract   |
| 头脑风暴   | 将讨论抽象为问题框定 → 发散 → 聚类 → 收敛 → Top N                       | Idea Pool、Divergence Gate、Convergence Gate | 主题、目标、输出形式     | Brainstorm Blueprint、Idea Pipeline              |
| 小说人物模拟 | 将人物模拟抽象为状态加载 → 认知边界 → 行为推理 → 叙事输出                       | 人物状态、关系、认知边界、后置一致性检查                       | 小说文本、章节、人物、问题  | Character Simulation Blueprint                  |
| 宣发方案评价 | 将评价抽象为方案理解 → 评价标准 → 多维评估 → 校准 → 报告                      | 品牌一致性、受众匹配、渠道评估、风险合规                       | 宣发方案、品牌、用户、渠道  | Campaign Evaluation Blueprint                   |

---

# 11. 需要的 Skill 设计

| Skill                                   | 作用                             | 输入                         | 输出                              | 适用场景         | 可复用性 |
| --------------------------------------- | ------------------------------ | -------------------------- | ------------------------------- | ------------ | ---- |
| Architecture Normalization Skill        | 将不同会议流程统一为标准 Runtime Blueprint | Meeting Type Template、用户请求 | Normalized Architecture Profile | 所有会议         | 高    |
| Meeting Type Architecture Mapping Skill | 将会议类型映射到架构 Profile             | meeting_type、goal          | Architecture Profile            | 多会议类型        | 高    |
| Stage Pipeline Synthesis Skill          | 生成或补全 Stage Pipeline           | Template、Goal、Constraints  | Stage Pipeline                  | 所有会议         | 高    |
| Stage Contract Builder Skill            | 构建每个 Stage 的输入、输出、完成条件         | Stage Template             | Stage Contract                  | 所有会议         | 高    |
| Service Slot Resolution Skill           | 定义需要哪些服务型 Agent Slot           | Stage Pipeline             | Service Agent Slot Map          | 所有会议         | 高    |
| Skill Binding Skill                     | 将 Stage / Slot 绑定到 Skill       | Skill Registry、Stage Plan  | Skill Binding Plan              | 所有会议         | 高    |
| Context Contract Builder Skill          | 定义每个 Stage / Agent 的上下文可见范围    | State、Memory、Stage Rule    | Context Package Contract        | 所有会议         | 高    |
| Message Contract Builder Skill          | 定义消息类型、路由和可见性                  | Message Policy             | Message Contract                | 多 Agent 通信   | 高    |
| Event Contract Builder Skill            | 定义事件类型、优先级和触发规则                | Event Policy               | Event Contract                  | 事件驱动 Runtime | 高    |
| State Plane Design Skill                | 设计状态分层和写入目标                    | State Policy               | State Contract                  | 所有会议         | 高    |
| Memory Commit Planning Skill            | 判断哪些内容进入长期 Memory              | Stage Output、Memory Rule   | Memory Commit Plan              | 复盘、长期使用      | 高    |
| Supervisor Gate Planning Skill          | 规划监督门禁位置和接口                    | Stage Plan、Risk Policy     | Supervisor Gate Plan            | 评审、推演、红队     | 高    |
| Degradation Planning Skill              | 处理缺失、失败、超时、冲突                  | Error、Policy               | Degraded Manifest               | 所有会议         | 高    |
| Output Contract Builder Skill           | 定义最终输出格式和可见性                   | Output Requirement         | Output Contract                 | 所有会议         | 高    |
| Trace Contract Builder Skill            | 定义日志、回放、审计信息                   | Runtime Policy             | Trace Contract                  | 工程调试         | 高    |
| Template Merge Skill                    | 合并系统默认、类型模板、实例覆盖               | Config Layers              | Effective Config                | 配置化系统        | 高    |
| Capability Gap Detection Skill          | 检查缺失 Stage、Agent、Skill、Rule    | Blueprint Draft            | Gap Report                      | 创建会议前        | 高    |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  - rule_id: "trigger_on_meeting_creation"
    when:
      event_type: "MEETING_CREATE_REQUESTED"
    action:
      invoke_module: "system_architecture"

  - rule_id: "trigger_on_template_loaded"
    when:
      event_type: "MEETING_TYPE_TEMPLATE_SELECTED"
    action:
      build_runtime_blueprint: true

  - rule_id: "trigger_on_instance_override_changed"
    when:
      event_type: "INSTANCE_OVERRIDE_UPDATED"
    action:
      rebuild_blueprint_if_not_started: true
```

---

## 12.2 选择规则

```yaml
selection_rules:
  architecture_profile_selection:
    priority:
      - user_specified_meeting_type
      - recommender_primary_type
      - highest_confidence_candidate
      - generic_meeting_profile

  stage_template_selection:
    priority:
      - meeting_type_template_stage
      - domain_adapter_stage
      - system_default_stage
```

---

## 12.3 优先级规则

```yaml
priority_rules:
  config_merge_order:
    - system_default
    - meeting_type_template
    - domain_adapter
    - meeting_instance_override

  conflict_resolution_priority:
    - safety_policy
    - user_explicit_constraint
    - meeting_goal
    - meeting_type_default
    - system_default
```

---

## 12.4 冲突处理规则

```yaml
conflict_rules:
  - conflict_type: "stage_order_conflict"
    handling: "resolve_by_dependency_graph"

  - conflict_type: "visibility_conflict"
    handling: "use_minimum_visibility"

  - conflict_type: "state_write_conflict"
    handling: "delegate_to_state_management_agent"

  - conflict_type: "memory_commit_conflict"
    handling: "do_not_commit_until_verified"

  - conflict_type: "policy_conflict"
    handling: "use_highest_priority_policy"
```

---

## 12.5 降级规则

```yaml
degradation_rules:
  missing_optional_service_agent:
    action: "skip_slot"
    mark_partial: false
    mark_degraded: true

  missing_required_service_agent:
    action: "fallback_to_skill_only_if_available"
    mark_partial: true
    mark_degraded: true

  missing_stage:
    action: "insert_default_stage"
    mark_partial: true

  memory_unavailable:
    action: "write_state_only"
    mark_degraded: true

  context_too_large:
    action: "summarize_and_reference"
    mark_degraded: false

  supervisor_gate_failed:
    action: "repair_or_degrade"
    mark_partial: true
```

---

## 12.6 完成判断规则

```yaml
completion_rules:
  blueprint_completion:
    required:
      - stage_pipeline
      - service_agent_slot_map
      - context_contract
      - state_contract
      - output_contract

  minimum_meeting_completion:
    required_stages:
      - intake
      - planning
      - execution
      - final_synthesis

  final_output_completion:
    required:
      - final_result
      - degraded_manifest
      - trace_summary
```

---

## 12.7 可见性规则

```yaml
visibility_rules:
  user_visible:
    - meeting_type
    - meeting_goal
    - stage_summary
    - final_result
    - degraded_summary

  service_agent_visible:
    - stage_contract
    - context_package
    - relevant_state_refs
    - allowed_message_types

  participant_agent_visible:
    - task_relevant_context
    - stage_prompt
    - visible_messages
    - allowed_output_schema

  internal_only:
    - full_runtime_blueprint
    - raw_trace
    - internal_policy
    - memory_retrieval_details
```

---

## 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  commit_allowed_when:
    - output_verified: true
    - reusable_value: true
    - not_debug_only: true
    - not_private_runtime_internal: true

  do_not_commit:
    - raw_agent_trace
    - temporary_stage_context
    - failed_intermediate_outputs
    - unsafe_or_unverified_claims
    - internal_policy_details
```

---

## 12.9 写入 State 规则

```yaml
state_write_rules:
  meeting_state:
    write:
      - selected_meeting_type
      - runtime_blueprint_ref
      - stage_pipeline_ref
      - final_result_ref

  stage_state:
    write:
      - stage_status
      - stage_output_ref
      - degraded_manifest
      - supervisor_results_ref

  turn_state:
    write:
      - turn_index
      - turn_output_ref
      - turn_completion_status

  domain_state:
    write:
      - idea_pool
      - risk_items
      - decision_options
      - plot_state
      - simulation_state_diff

  write_executor: "state_management_agent_only"
```

---

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  before_meeting_start:
    allowed:
      - change_goal
      - change_output_format
      - select_meeting_type
      - adjust_strictness
      - add_participant_agents

  during_meeting:
    allowed:
      - pause
      - stop
      - add_participant_agent
      - inject_context
      - request_summary
    restricted:
      - change_service_agent_slots
      - change_core_stage_pipeline_unless_controller_allows

  after_meeting:
    allowed:
      - request_report
      - request_replay_summary
      - export_result
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Meeting Controller 在以下时机调用系统总体架构模块：

1. 创建 Meeting Instance 前
2. Meeting Type Template 被选中后
3. Stage Pipeline 需要规范化时
4. Agent / Skill Registry 匹配前
5. 会议实例配置发生变化时
6. 会议需要降级或恢复时
7. 需要生成 Trace / Replay Contract 时

---

## 13.2 Controller 给它什么输入

```yaml
controller_to_architecture_module:
  meeting_create_request: object
  selected_meeting_type: string
  meeting_type_template: object
  user_goal: string
  user_constraints: list
  output_requirement: object
  system_defaults: object
  instance_overrides: object
  available_service_agents: list
  available_skills: list
  current_state_refs: object
```

---

## 13.3 它返回什么结果

```yaml
architecture_module_to_controller:
  runtime_blueprint: object
  stage_pipeline: object
  service_agent_slot_map: object
  skill_binding_plan: object
  context_contract: object
  message_event_contract: object
  state_memory_contract: object
  output_contract: object
  degraded_manifest: object
  controller_instructions: object
  events_to_emit: list
```

---

## 13.4 Controller 如何解释它的结果

Controller 根据返回结果执行：

| 返回内容                   | Controller 行为                             |
| ---------------------- | ----------------------------------------- |
| Runtime Blueprint      | 创建或更新 Meeting Instance                    |
| Stage Pipeline         | 初始化 Stage State                           |
| Service Agent Slot Map | 调用 Agent Registry 匹配实现                    |
| Skill Binding Plan     | 准备 Skill 调用                               |
| Context Contract       | 每个 Stage 前构建 Context Package              |
| Message/Event Contract | 初始化路由与事件队列                                |
| State/Memory Contract  | 初始化 State Manager 和 Memory Committer 调用规则 |
| Degraded Manifest      | 决定继续、降级、暂停或终止                             |
| Events to Emit         | 写入 Event Queue                            |

---

## 13.5 它是否能主动触发 Event

可以，但应通过 Event Queue，而不是直接驱动 Runtime。

允许触发：

```text
ARCHITECTURE_BLUEPRINT_GENERATED
STAGE_PIPELINE_NORMALIZED
SERVICE_SLOT_MAP_GENERATED
ARCHITECTURE_DEGRADED
ARCHITECTURE_BUILD_FAILED
```

---

## 13.6 它是否能修改 State

不能直接修改 State。

它只能返回：

```text
State Write Plan
State Routing Rule
State Contract
```

真正写入由 State Management Agent 执行。

---

## 13.7 它是否能影响 Stage 流程

可以。

它可以影响：

* Stage 是否存在
* Stage 顺序
* Stage Mode
* Stage Completion Rule
* Stage Context Rule
* Supervisor Gate 是否启用
* Repair Loop 是否启用
* Final Synthesis 是否必须存在

---

## 13.8 它是否能终止 / 暂停 / 降级会议

它不能直接终止会议，但可以向 Controller 返回建议：

```yaml
controller_instruction:
  recommended_action: "continue | pause | terminate | degrade"
  reason: []
  blocking_errors: []
```

最终执行权在 Controller。

---

# 14. 和 Memory / State 的关系

## 14.1 需要读哪些 State

| State               | 用途                       |
| ------------------- | ------------------------ |
| Meeting State       | 判断会议类型、目标、当前状态           |
| Stage State         | 判断当前阶段和上游产物              |
| Turn State          | 判断回合结构                   |
| Domain State        | 判断业务对象状态，例如风险、创意、剧情、决策选项 |
| Degraded State      | 判断是否需要降级配置               |
| Agent Runtime State | 判断可用 Agent 和调用状态         |

---

## 14.2 需要写哪些 State

系统总体架构模块不直接写 State，但会生成写入计划。

典型 State Write Plan：

```yaml
state_write_plan:
  target_state:
    - meeting_state
    - stage_state
  state_diff:
    meeting_state:
      runtime_blueprint_ref: "runtime_blueprint_123"
      stage_pipeline_ref: "stage_pipeline_123"
      architecture_profile_ref: "profile_123"
    stage_state:
      initialized_stages:
        - "S0"
        - "S1"
        - "S2"
  executor: "state_management_agent"
```

---

## 14.3 需要读哪些 Memory

| Memory                  | 用途                           |
| ----------------------- | ---------------------------- |
| Meeting Template Memory | 复用历史会议结构                     |
| User Preference Memory  | 复用用户偏好，例如输出格式、严格度            |
| Domain Memory           | 复用领域标准、评价维度、历史案例             |
| Previous Meeting Memory | 复用上次会议结论                     |
| Pattern Memory          | 复用成熟 Stage Pipeline 或 Policy |

---

## 14.4 需要写哪些 Memory

它不直接写 Memory，而是生成 Memory Commit Plan。

可写入：

* 复用价值高的 Architecture Profile
* 成功的 Stage Pipeline
* 会议类型适配经验
* 用户偏好的配置
* 可复用的输出结构
* 可复用的评估标准

不写入：

* 原始 Agent 输出
* 临时上下文
* 不合规内容
* 失败中间产物
* 内部调度细节

---

## 14.5 临时上下文

只在当前 Stage 使用：

* 当前 Context Package
* 当前 Agent Invocation Plan
* 当前 Message Buffer
* 当前 Supervisor Gate 输入
* 当前 Repair Instruction

---

## 14.6 长期保存内容

可以进入 Memory：

* 最终结果
* 阶段摘要
* 结构化决策
* 风险清单
* 创意池精选结果
* 用户确认过的偏好
* 成熟的会议模板改进

---

## 14.7 调试记录

进入 Trace，不进入长期 Memory：

* 全量事件流
* Agent 调用时间
* Token 使用
* 路由日志
* Policy 命中记录
* 降级路径
* 错误栈

---

## 14.8 可以暴露给用户的内容

可以暴露：

* 会议结构摘要
* 采用的会议类型
* 阶段列表
* 是否 partial / degraded
* 最终结果
* 关键判断依据

不暴露：

* 内部 Prompt
* 原始 Trace
* Agent 私有推理过程
* 内部安全策略细节
* Memory 检索内部细节

---

# 15. 失败、异常和降级机制

| 异常情况                 | 处理方式                                                |                 是否中断会议 | 是否标记 partial | 是否写入日志 |
| -------------------- | --------------------------------------------------- | ---------------------: | -----------: | -----: |
| 输入缺失                 | 生成 partial input package，缺失字段进入 missing_information |             否，除非核心目标缺失 |            是 |      是 |
| 输出不合规                | 触发 Supervisor Gate 或 Repair Loop；无法修复则降级输出          |                   视严重度 |            是 |      是 |
| 状态冲突                 | 交给 State Management Agent 解决；保留冲突记录                 |                    通常否 |            是 |      是 |
| Agent 无响应            | 使用备用 Agent / Skill-only fallback / 跳过可选 Slot        | 必需 Slot 无 fallback 时中断 |            是 |      是 |
| Memory 检索失败          | 使用当前 State 和用户输入继续，标记 memory_degraded               |                      否 |            否 |      是 |
| 规则冲突                 | 按 Policy Priority 选择最高优先级规则                         |                      否 |           可选 |      是 |
| 超时                   | 当前 Stage 标记 timeout，Controller 决定重试、跳过或终止           |            视 Stage 重要性 |            是 |      是 |
| Template 缺失          | 使用 generic template 或终止创建                           |                     可选 |            是 |      是 |
| Stage 缺失             | 插入 default stage                                    |                      否 |            是 |      是 |
| Skill 缺失             | 使用 fallback skill 或降级                               |        否，除非核心 Skill 缺失 |            是 |      是 |
| Context 过大           | 摘要 + 引用索引                                           |                      否 |            否 |      是 |
| Message 路由失败         | 转为 internal warning，必要时通知 Controller                |                      否 |            否 |      是 |
| Event Queue 堵塞       | 合并低优先级事件，保留关键事件                                     |                      否 |            否 |      是 |
| Supervisor Gate 连续失败 | 进入 degraded final output 或请求 Controller 暂停          |                     可选 |            是 |      是 |

---

# 16. MVP 版本设计

## 16.1 MVP 最小可用能力

MVP 版本的系统总体架构模块只需要完成：

1. 支持 Meeting Type Template 加载
2. 支持 Runtime Blueprint 生成
3. 支持 Stage Pipeline 规范化
4. 支持 Service Agent Slot Map
5. 支持 Skill Binding Plan
6. 支持基础 Context Contract
7. 支持基础 State / Memory Contract
8. 支持基础 Degraded Manifest
9. 支持给 Controller 返回可执行结构

---

## 16.2 MVP 不做哪些高级能力

MVP 暂不做：

* 自动优化 Stage Pipeline
* 复杂 Event 合并 / 抑制
* 高级可视化调试
* 自动 Repair Loop 编排
* 多版本 Template A/B 测试
* 复杂权限系统
* 跨会议学习
* 自动生成新的 Meeting Type
* 复杂可回放执行器

---

## 16.3 MVP 最少配置

```yaml
minimum_config:
  meeting_type_templates:
    - type
    - default_stage_pipeline
    - required_service_slots
    - stage_input_rules
    - stage_output_rules
    - final_output_contract

  system_defaults:
    - default_stage_modes
    - default_state_policy
    - default_memory_policy
    - default_message_policy
    - default_degradation_policy
```

---

## 16.4 MVP 最少数据结构

必须实现：

* MeetingTypeTemplate
* RuntimeBlueprint
* StageTemplate
* StageContract
* ServiceAgentSlot
* SkillBinding
* ContextContract
* StateWritePlan
* MemoryCommitPlan
* DegradedManifest

---

## 16.5 MVP 最少接入模块

| 模块                             |                     是否必须 |
| ------------------------------ | -----------------------: |
| Meeting Controller             |                       必须 |
| Meeting Type Template Registry |                       必须 |
| Stage Runtime                  |                       必须 |
| Agent Registry                 |                       必须 |
| Skill Registry                 |                       必须 |
| State Management Agent         |                       必须 |
| Memory System                  | 可选，MVP 可先只生成 commit plan |
| Message System                 |                  必须，但可简化 |
| Event Queue                    |            可选，MVP 可用同步调用 |
| Output Generator               |                       必须 |

---

## 16.6 MVP 成功标准

MVP 成功的判断标准：

1. 同一套 Runtime 能跑至少 3 种会议类型
   例如头脑风暴、方案评审、决策会议。

2. 每种会议类型都能生成标准化 Stage Pipeline。

3. Controller 不需要写死每种会议流程。

4. Stage 输入输出结构统一。

5. Service Agent 能通过 Slot 匹配，而不是硬编码。

6. 最终输出能包含：

```text
会议类型
阶段摘要
阶段产物
最终结果
partial / degraded 状态
```

7. 出现缺失输入或缺失能力时，系统能降级而不是崩溃。

---

# 17. 完整版本设计

完整版本应具备以下能力。

## 17.1 高级配置

* 多层 Template 继承
* Meeting Type Adapter
* Stage 插件化
* Service Agent Slot 可扩展
* Skill 动态绑定
* Instance Override
* 用户偏好注入
* Domain Policy 注入

---

## 17.2 多会议类型适配

支持：

* 创意类会议
* 评审类会议
* 决策类会议
* 推演类会议
* 扮演类会议
* 红队类会议
* 评价类会议
* 圆桌讨论类会议

每类会议使用不同 Architecture Profile，但共享 Runtime Contract。

---

## 17.3 复杂策略

支持：

* Stage 动态插入
* Stage 动态跳过
* Turn 数自动收敛
* Supervisor Gate 动态启用
* Context 动态压缩
* Agent fallback
* Skill fallback
* Memory fallback
* Safety / Quality 优先级覆盖

---

## 17.4 监督能力

支持统一监督接口：

```text
Input Completeness Gate
Context Quality Gate
Output Schema Gate
Consistency Gate
Risk Gate
Evidence Gate
Convergence Gate
Final Quality Gate
```

---

## 17.5 自动纠偏能力

支持：

* Repair Loop
* Re-run Stage
* Rebuild Context Package
* Re-route Message
* Re-score Candidate
* Re-synthesize Output
* Mark Degraded Final

---

## 17.6 可解释性

完整版本应能解释：

* 为什么推荐这个会议类型
* 为什么选择这些 Stage
* 为什么调用这些 Service Agent
* 哪些输入影响了结果
* 哪些内容被标记为假设
* 哪些结论证据不足
* 哪些地方发生降级

---

## 17.7 可回放

可回放内容包括：

* Template 版本
* Runtime Blueprint
* Stage Pipeline
* Event Timeline
* Message Routing Summary
* State Diff Timeline
* Agent Invocation Summary
* Supervisor Gate Result
* Output Evolution

---

## 17.8 可观测性

需要记录：

* Stage 执行耗时
* Agent 调用耗时
* Skill 调用耗时
* Event Queue 长度
* Message 数量
* 降级次数
* Repair 次数
* Memory 命中情况
* 输出质量评分

---

## 17.9 可扩展性

扩展点：

* 新 Meeting Type
* 新 Stage Type
* 新 Stage Mode
* 新 Service Agent Slot
* 新 Skill
* 新 Supervisor Gate
* 新 Memory Policy
* 新 Output Contract
* 新 Event Type
* 新 Message Type

---

# 18. 配置示例

下面示例展示系统总体架构模块如何被 Meeting Type Template 引用。

```yaml
meeting_type_template:
  template_id: "brainstorm_template_v1"
  type: "brainstorm"
  display_name: "头脑风暴会议"
  version: "1.0.0"

  modules:
    system_architecture:
      enabled: true
      architecture_profile: "brainstorm_arch_profile_v1"

      config_refs:
        default_runtime_contract: "default_runtime_contract_v1"
        default_message_policy: "default_message_policy_v1"
        default_event_policy: "default_event_policy_v1"
        default_state_policy: "default_state_policy_v1"
        default_memory_policy: "default_memory_policy_v1"
        default_degradation_policy: "default_degradation_policy_v1"

      layer_overrides:
        runtime_control_layer:
          stage_execution_model: "stage_pipeline"
          supported_stage_modes:
            - normal
            - turn
            - repairable

        supervision_layer:
          enabled_gates:
            - input_completeness_gate
            - divergence_quality_gate
            - convergence_quality_gate
            - final_output_quality_gate

        output_layer:
          final_output_contract: "brainstorm_final_output_contract_v1"

      stage_pipeline:
        - stage_id: "S0"
          name: "Intake Parsing"
          stage_type: "setup"
          stage_mode: "normal"
          required: true
          service_slots:
            - "intake_slot"
          input_contract:
            required:
              - user_input
            optional:
              - background_context
              - output_requirement
          output_contract:
            required:
              - intake_package
          completion_rule:
            type: "output_exists"
            field: "intake_package"

        - stage_id: "S1"
          name: "Problem Framing"
          stage_type: "framing"
          stage_mode: "normal"
          required: true
          service_slots:
            - "problem_framing_slot"
          input_contract:
            required:
              - intake_package
          output_contract:
            required:
              - problem_frame
          completion_rule:
            type: "schema_valid"
            schema_ref: "problem_frame_schema_v1"

        - stage_id: "S2"
          name: "First Divergence"
          stage_type: "divergence"
          stage_mode: "turn"
          required: true
          service_slots:
            - "speaking_scheduler_slot"
            - "divergence_supervisor_slot"
          turn_policy:
            max_turns: 3
            min_outputs: 10
            stop_conditions:
              - "idea_count_reached"
              - "diversity_score_passed"
          output_contract:
            required:
              - raw_idea_pool

        - stage_id: "S3"
          name: "Idea Structuring"
          stage_type: "synthesis"
          stage_mode: "normal"
          required: true
          service_slots:
            - "idea_structuring_slot"
          input_contract:
            required:
              - raw_idea_pool
          output_contract:
            required:
              - structured_idea_pool

        - stage_id: "S4"
          name: "Convergence"
          stage_type: "convergence"
          stage_mode: "normal"
          required: true
          service_slots:
            - "convergence_slot"
            - "evaluation_slot"
          input_contract:
            required:
              - structured_idea_pool
          output_contract:
            required:
              - selected_candidates

        - stage_id: "S5"
          name: "Final Synthesis"
          stage_type: "synthesis"
          stage_mode: "normal"
          required: true
          service_slots:
            - "final_output_slot"
          input_contract:
            required:
              - selected_candidates
              - problem_frame
          output_contract:
            required:
              - final_result
              - action_plan
              - degraded_manifest

      service_agent_slots:
        - slot_id: "intake_slot"
          slot_type: "intake"
          required: true
          required_skills:
            - "input_parsing_skill"
            - "missing_information_detection_skill"

        - slot_id: "problem_framing_slot"
          slot_type: "framing"
          required: true
          required_skills:
            - "problem_framing_skill"

        - slot_id: "speaking_scheduler_slot"
          slot_type: "runtime_control"
          required: true
          required_skills:
            - "speaking_schedule_skill"

        - slot_id: "divergence_supervisor_slot"
          slot_type: "supervision"
          required: true
          required_skills:
            - "divergence_quality_check_skill"

        - slot_id: "idea_structuring_slot"
          slot_type: "synthesis"
          required: true
          required_skills:
            - "deduplication_skill"
            - "clustering_skill"
            - "idea_abstraction_skill"

        - slot_id: "convergence_slot"
          slot_type: "convergence"
          required: true
          required_skills:
            - "candidate_selection_skill"

        - slot_id: "evaluation_slot"
          slot_type: "evaluation"
          required: false
          required_skills:
            - "idea_quality_scoring_skill"

        - slot_id: "final_output_slot"
          slot_type: "output"
          required: true
          required_skills:
            - "final_result_composition_skill"

      policies:
        config_merge_policy:
          order:
            - system_default
            - meeting_type_template
            - meeting_instance_override

        context_policy:
          default_visibility: "stage_scope"
          participant_context_mode: "minimal_relevant"
          service_agent_context_mode: "task_relevant_full"

        state_policy:
          write_executor: "state_management_agent"
          stage_output_target: "stage_state"
          final_output_target: "meeting_state"

        memory_policy:
          write_executor: "memory_committer"
          commit_stage_outputs: false
          commit_final_output: true
          commit_user_preferences: true

        degradation_policy:
          missing_optional_slot: "skip_and_mark_degraded"
          missing_required_slot: "fallback_or_pause"
          invalid_stage_output: "repair_or_mark_partial"

        message_policy:
          default_routing: "stage_scope"
          invalid_message_action: "drop_and_log"

        event_policy:
          event_queue_enabled: true
          priority_order:
            - safety
            - controller
            - stage
            - message
            - debug

      output_contract:
        user_visible:
          - meeting_type
          - problem_frame
          - selected_candidates
          - final_result
          - action_plan
          - degraded_summary

        internal_only:
          - runtime_blueprint
          - raw_trace
          - internal_policy_matches
          - service_agent_slot_map
```

---

# 19. 工程落地建议

## 19.1 应设计成什么形态

建议将系统总体架构模块设计成：

```text
Runtime Component + Config Compiler + Blueprint Builder
```

不建议设计成单一 LLM Agent。

推荐工程形态：

```text
SystemArchitectureService
  - load_template()
  - merge_config()
  - select_architecture_profile()
  - build_runtime_blueprint()
  - normalize_stage_pipeline()
  - build_service_slot_map()
  - build_skill_binding_plan()
  - build_context_contract()
  - build_state_memory_contract()
  - build_message_event_contract()
  - build_output_contract()
  - validate_blueprint()
```

---

## 19.2 是否需要独立 API

建议需要。

示例 API：

```text
POST /architecture/build-blueprint
POST /architecture/validate-template
POST /architecture/normalize-stage-pipeline
POST /architecture/resolve-service-slots
GET  /architecture/profiles/{meeting_type}
GET  /architecture/blueprints/{blueprint_id}
```

---

## 19.3 是否需要异步执行

MVP 可以同步。

完整版本建议部分异步：

| 操作                        | 同步 / 异步 |
| ------------------------- | ------- |
| Template 加载               | 同步      |
| Config Merge              | 同步      |
| Blueprint 生成              | 同步      |
| Skill / Agent Registry 匹配 | 可同步     |
| Memory 检索辅助               | 异步      |
| Trace 写入                  | 异步      |
| Observability 上报          | 异步      |

---

## 19.4 是否需要事件驱动

MVP 可以直接函数调用。

完整版本建议事件驱动，因为会议系统天然存在：

* StageStarted
* StageCompleted
* AgentMessageProduced
* SupervisorGateFailed
* StateDiffGenerated
* MemoryCommitRequested
* UserInterventionReceived

系统总体架构模块应生成 Event Contract，但不应该成为 Event Queue 本身。

---

## 19.5 是否需要持久化

需要持久化：

* Architecture Profile
* Runtime Blueprint
* Stage Pipeline
* Template Version
* Policy Version
* Degraded Manifest
* Trace Summary

不一定长期持久化：

* 临时 Context Package
* 中间 Agent 输入
* Message Buffer

---

## 19.6 是否需要日志

必须需要。

至少记录：

* Template 版本
* Config Merge 结果
* Blueprint 生成结果
* Stage Pipeline 变化
* Slot 匹配结果
* Skill 绑定结果
* 降级原因
* Controller 指令

---

## 19.7 是否需要可视化调试

完整版本强烈建议。

可视化对象：

```text
Meeting Type Template
  → Runtime Blueprint
  → Stage Pipeline
  → Service Agent Slot Map
  → Skill Binding Plan
  → Event Timeline
  → State Diff Timeline
  → Final Output
```

这对复杂 Multi-Agent Runtime 调试非常关键。

---

## 19.8 是否适合配置化

非常适合。

建议所有会议类型差异都优先通过配置表达：

* Stage Pipeline
* Service Slot
* Skill Binding
* Supervisor Gate
* Output Contract
* State / Memory Rule
* Degradation Policy

不要为每个会议类型写一套独立 Controller。

---

## 19.9 和其他模块的依赖关系

| 依赖模块                           | 依赖类型        |
| ------------------------------ | ----------- |
| Meeting Type Template Registry | 强依赖         |
| Meeting Controller             | 强依赖         |
| Stage Runtime                  | 强依赖         |
| Agent Registry                 | 强依赖         |
| Skill Registry                 | 强依赖         |
| State Management Agent         | 强依赖         |
| Memory System                  | 中依赖         |
| Message System                 | 强依赖         |
| Event Queue                    | 中依赖，完整版本强依赖 |
| Output Generator               | 强依赖         |
| Observability System           | 完整版本强依赖     |

---

# 20. 最终总结

```text
系统总体架构 模块的本质是：
一个将不同 Multi-Agent Meeting Type 统一抽象为 Runtime Blueprint 的架构编排模块。

它解决的核心问题是：
让创意、评审、红队、推演、决策、扮演、头脑风暴、宣发评价等不同会议类型共享同一套可配置、可执行、可监督、可追踪的 Multi-Agent Runtime 架构。

它最重要的输入是：
用户请求、Meeting Type Template、系统默认配置、Meeting Instance Override、可用 Agent / Skill Registry、当前 State / Memory 引用。

它最重要的输出是：
Runtime Blueprint、Stage Pipeline、Service Agent Slot Map、Skill Binding Plan、Context Contract、Message / Event Contract、State / Memory Contract、Output Contract、Degraded Manifest。

它和 Controller 的关系是：
系统总体架构模块负责生成“怎么运行”的蓝图，Meeting Controller 负责按照蓝图真正执行会议。

它和 Memory / State 的关系是：
它定义 State 和 Memory 的边界、写入规则和提交计划，但不直接写入；真正写入由 State Management Agent 和 Memory Committer 执行。

MVP 应该先实现：
Template 加载、配置合并、Runtime Blueprint 生成、Stage Pipeline 规范化、Service Slot Map、Skill Binding、基础 Context / State / Output Contract、基础降级机制。

后续可以扩展：
复杂事件驱动、自动 Stage 调整、Repair Loop、可视化调试、可回放、跨会议 Memory 学习、多会议类型 Adapter、复杂 Supervisor Gate 和可观测性体系。
```
