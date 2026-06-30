下面是聚合后的通用模块设计文档版本。我先把原资料中的重复、冲突和概念不清点统一，再给出完整设计。

# Multi-Agent Meeting System 通用模块设计文档：监督与质控机制模块

## 0. 先统一原始资料中的重复、冲突与概念不清

在你提供的资料中，“监督与质控机制”已经覆盖了决策会议、创意推进、剧情推演、历史人物扮演、圆桌会议、头脑风暴、宣发方案评价、小说人物模拟、方案评审、沙盒推演、红队挑战会议等多个会议类型。整体方向正确，但存在几个需要统一的问题。

### 0.1 监督机制不应等同于 Supervisor Agent

原资料中经常出现：

```text
由 XXX Supervisor Agent 负责
由 Controller 调用对应 Agent
由 Output Synthesizer 负责
由 Quality Supervisor 负责
```

这些说法都成立，但工程上不能把“监督机制”设计成某一个 Agent。更合理的抽象是：

```text
监督与质控机制 = 规则体系 + 质量门禁 + 检查任务 + 监督报告 + 纠偏动作 + 状态写入策略
```

Supervisor Agent 只是执行监督任务的一种执行器。

### 0.2 “Judge / Supervisor / Monitor / Checker / Validator”需要统一抽象

资料中出现了很多名称：

```text
Judge
Supervisor
Monitor
Checker
Validator
Assessor
Evaluator
Detector
Builder
Synthesizer
```

这些不应该在底层都变成不同概念。建议统一为：

```text
Quality Check Executor
```

不同名称只是执行器角色差异：

| 名称                   | 统一后的工程含义         |
| -------------------- | ---------------- |
| Judge                | 对候选结果评分          |
| Supervisor           | 对流程、状态、输出进行监督    |
| Monitor              | 对进行中的消息或阶段实时观察   |
| Checker              | 检查完整性、证据、格式      |
| Validator            | 校验 schema、规则、合法性 |
| Assessor / Evaluator | 评估风险、质量、影响       |
| Detector             | 识别冲突、重复、泄漏、跑题    |
| Synthesizer          | 在输出阶段执行结构化修复与脱敏  |

### 0.3 “自动修复”需要分级

资料中很多地方写了“允许自动修复”，但不同场景的自动修复风险不同。需要统一为四类：

```text
Level 1：格式修复
例如补字段、重排结构、转成用户可读表达。默认允许。

Level 2：表达修复
例如删除内部信息、降低确定性表达、把 Supervisor 报告转成风险提示。默认允许。

Level 3：候选修复
例如生成 repair_candidate、补充前置事件、重新评分。允许生成候选，但不能直接提交状态。

Level 4：状态修复
例如回滚状态、修改世界状态、修改资源状态、修改角色认知。必须通过 State Management Agent，监督模块不能直接写正式状态。
```

### 0.4 “Hard Gate / Soft Gate / Warning”需要成为统一门禁等级

不同会议类型中存在：

```text
blocking error
warning
partial
degraded
hard veto
high risk
critical
```

统一为：

```yaml
gate_level:
  hard_gate:
    meaning: 不通过则阻止继续、阻止状态提交、阻止最终输出
  soft_gate:
    meaning: 不通过则允许继续，但必须修复、补充或标记 partial/degraded
  warning_gate:
    meaning: 不阻止流程，但写入报告、风险提示或调试记录
  observe_only:
    meaning: 只记录，不干预流程
```

### 0.5 监督结果需要统一返回给 Controller，而不是直接改变流程

监督模块可以提出：

```text
block_final_decision
rerun_stage
insert_risk_review_stage
mark_partial
repair_output
rollback_state_diff
downgrade_content
```

但最终是否执行这些流程动作，应由 Meeting Controller 决策。

因此统一原则是：

```text
监督模块不直接控制流程，只返回 ControlAction 给 Controller。
```

例外：

```text
输出脱敏、格式修复、内部字段删除，可以在 Output Generator 前自动执行。
```

---

# 1. 模块一句话定义

```text
监督与质控机制 模块是一个用于对 Multi-Agent Meeting System 中的消息、阶段产物、候选方案、状态变更和最终输出进行规则化检查、质量评估、风险识别、流程纠偏和降级标记的通用服务模块，它负责把不同会议类型中的“质量要求”转化为可执行、可追踪、可配置的监督门禁与纠偏动作。
```

---

# 2. 模块在系统中的位置

监督与质控机制模块横跨多个系统层，但它的核心位置属于：

```text
Runtime 控制层 + Agent 服务层 + 监督 / 评估层 + 配置 / 策略层
```

它不是单纯的 Agent，也不是单纯的规则配置，而是一个可被 Controller 调用的 Runtime Component。

## 2.1 所属层级

| 层级                 | 是否属于 | 说明                                        |
| ------------------ | ---: | ----------------------------------------- |
| Meeting 管理层        |    是 | 影响会议是否继续、是否降级、是否回退、是否进入下一 Stage           |
| Runtime 控制层        |    是 | 参与 Stage / Turn / Message / Output 的运行时检查 |
| Agent 服务层          |    是 | 可调用专门的 Service Agent 执行监督任务               |
| 监督 / 评估层           |    是 | 这是该模块的核心归属                                |
| Memory / Context 层 | 部分属于 | 读取 Memory / State 作为证据，但不直接管理 Memory      |
| Output / Report 层  | 部分属于 | 对最终报告进行结构、脱敏、风险与完整性检查                     |
| 配置 / 策略层           |    是 | 不同会议类型通过配置启用不同质量门禁                        |

## 2.2 与系统对象的关系

| 对象                     | 关系                                                                        |
| ---------------------- | ------------------------------------------------------------------------- |
| Meeting Controller     | Controller 是调用方和最终裁决者；监督模块返回质量报告、门禁状态、纠偏动作建议                              |
| Meeting Type Template  | 定义该会议类型默认启用哪些质量门禁、规则、阈值、执行器和失败处理策略                                        |
| Meeting Instance       | 保存本次会议的监督配置覆盖、当前质量状态、partial/degraded 标记和监督记录引用                           |
| Stage                  | 每个 Stage 可以绑定 Stage-level Quality Gates，例如发散质量门禁、风险覆盖门禁、输出结构门禁            |
| Turn                   | Turn Mode 下可以对每轮发言、行动、反应、状态差异进行监督                                         |
| Participant Agent      | 被监督对象之一；监督模块不设计参与者人格，只检查其输出是否合规、对齐、可信                                     |
| Service Agent          | 可作为监督任务执行器，例如 Conflict Detector、Risk Assessor、Output Safety Supervisor    |
| Message System         | 监督模块读取消息，也可以生成 Quality Feedback Message / Correction Directive Message    |
| Event Queue            | 监督模块可以请求 Controller 投递事件，例如 `quality.gate_failed`、`stage.rerun_requested` |
| Memory System          | 监督模块读取历史质量记录、约束、证据；写入质量摘要、风险、未解决争议等可复用记忆                                  |
| State Management Agent | 监督模块不直接修改正式状态，只提交 State Patch Request，由 State Management Agent 应用         |
| Output Generator       | 监督模块对最终输出进行 QA、脱敏、结构修复、确定性校正和用户可见风险提示生成                                   |

---

# 3. 为什么需要这个模块

## 3.1 产品角度

如果没有监督与质控机制模块，Multi-Agent Meeting System 会出现以下问题。

### 3.1.1 会议流程不可控

多 Agent 会议天然容易出现：

```text
跑题
重复
发散过度
过早收敛
忽略约束
角色越界
风险遗漏
输出结构混乱
```

监督模块让会议从“多个 Agent 自由聊天”变成“受控的工作流”。

### 3.1.2 Agent 输出发散且难以复用

不同 Agent 可能各自使用不同标准、不同格式、不同假设。如果没有监督模块，系统很难判断：

```text
哪个观点有效
哪个候选方案完整
哪个评分可信
哪个结论需要降级
哪些内容只是猜测
```

监督模块把输出转换成可评估、可比较、可追踪的结构化产物。

### 3.1.3 决策不可追踪

决策会议、方案评审、宣发评价等会议必须解释：

```text
为什么选择这个方案
为什么拒绝其他方案
使用了什么标准
哪些风险被考虑
哪些信息不足
少数意见是否保留
```

监督模块负责把这些检查点固化为质量门禁。

### 3.1.4 上下文污染

剧情推演、历史人物扮演、小说人物模拟、沙盒推演中，Agent 很容易使用：

```text
未来信息
作者视角
上帝视角
其他角色私密信息
系统隐藏状态
后世评价
现代概念
```

监督模块通过认知边界、时间线、可见性、输出安全等 Gate 防止上下文污染。

### 3.1.5 结果无法解释

没有监督模块，最终报告可能只给出结论，却没有：

```text
证据
假设
评分理由
风险等级
不确定性
未解决争议
降级原因
```

监督模块让输出具备解释性。

### 3.1.6 不同会议类型难以复用

不同会议类型有不同质控要求，但底层监督机制可以复用。例如：

```text
头脑风暴需要发散质量控制
决策会议需要过早收敛控制
剧情推演需要一致性控制
沙盒推演需要状态变更合法性控制
宣发评价需要证据与风险控制
红队会议需要安全降级控制
```

监督模块把这些差异统一为可配置的 Quality Gate。

## 3.2 工程角度

### 3.2.1 降低 Controller 复杂度

如果没有独立模块，Controller 会同时承担：

```text
流程调度
Agent 调用
消息路由
状态提交
风险检查
输出检查
质量评分
降级判断
```

这会导致 Controller 过重。监督模块可以把质量检查、规则执行、报告生成和纠偏建议独立出来。

### 3.2.2 避免逻辑散落在多个 Agent 中

如果每个 Agent 自己判断质量，会出现：

```text
标准不一致
结果不可比较
规则难以更新
调试困难
会议类型无法复用
```

监督模块集中管理质控规则，让 Service Agent 只作为执行器。

### 3.2.3 支持配置化

不同会议类型可以通过配置启用不同门禁：

```yaml
brainstorm:
  enable:
    - divergence_quality_gate
    - repetition_gate
    - premature_convergence_gate

plot_simulation:
  enable:
    - canon_consistency_gate
    - timeline_gate
    - cognitive_boundary_gate
```

### 3.2.4 支持状态隔离

监督结果可以区分：

```text
临时检查结果
Stage 质量状态
Meeting 降级状态
长期可复用质量记忆
调试 Trace
```

避免把临时监督过程污染长期 Memory。

### 3.2.5 支持日志、调试和回放

每次监督可以记录：

```text
检查了什么
使用了哪些规则
输入是什么
输出是什么
为什么阻止
为什么降级
为什么允许继续
```

这对复杂 multi-agent runtime 非常重要。

### 3.2.6 支持后续扩展

后续可以新增：

```text
新的 Gate
新的规则
新的会议类型 Profile
新的 Service Agent Executor
新的可视化质控面板
新的自动修复策略
```

无需重写 Controller。

---

# 4. 模块核心职责

| 职责             | 说明                                                                | 输入                                                           | 输出                                                  | 触发时机                      |
| -------------- | ----------------------------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------- | ------------------------- |
| 质量门禁注册         | 从 Meeting Type Template / Stage Template 中加载当前会议需要的 Quality Gates | Meeting Type Template、Stage Template、Instance Override       | Active Quality Profile                              | Meeting 创建时、Stage 开始时     |
| 消息级监督          | 检查单条或多条 Agent Message 是否跑题、重复、低质量、泄露信息                            | Message、Stage Goal、Meeting Goal、History、Visibility Rule      | Message Quality Report、Correction Action            | Agent 输出后、Message 入队前或入队后 |
| Stage 产物监督     | 检查 Stage Output 是否满足当前阶段完成标准                                      | Stage Output、Stage Goal、Rubric、Required Fields               | Stage Gate Report、Pass/Repair/Block                 | Stage 完成前                 |
| Turn 监督        | 对 Turn Mode 中每轮发言、行动、后果、状态差异进行检查                                  | Turn Messages、Actions、State Diff、Turn Policy                 | Turn Quality Report、Rollback/Repair Request         | 每个 Turn 结束时               |
| 候选方案监督         | 检查候选创意、方案、剧情、行动、决策选项是否完整、可比较、合规                                   | Candidates、Criteria、Constraints、Risks                        | Candidate Evaluation / Validation Report            | 候选生成后、收敛前                 |
| 一致性监督          | 检查是否违反时间线、世界观、人物状态、历史事实、因果逻辑                                      | Context Package、State、Memory、Candidate Output                | Consistency Report、Blocking Errors、Warnings         | 剧情 / 角色 / 沙盒类 Stage 中     |
| 认知边界监督         | 检查角色或参与方是否使用不可见信息、未来信息、隐藏上下文                                      | Character State、Actor Context、Visibility Rule、Timeline State | Cognitive Boundary Report                           | 角色发言、行动、剧情推演后             |
| 风险监督           | 检查风险是否遗漏、是否存在高风险或不可逆风险                                            | Options、Actions、Risk State、Domain Rules                      | Risk Coverage Report、Risk Level、Veto Action         | 风险阶段、决策前、输出前              |
| 证据与假设监督        | 检查结论是否有证据，是否把假设当事实                                                | Claims、Evidence Cards、Memory Refs、Source Notes               | Evidence Status、Assumption Report                   | Finding 生成后、评分后、最终输出前     |
| 过早收敛监督         | 检查是否在发散不足、风险不足、分歧不足时提前下结论                                         | Stage Outputs、Scores、Conflict State、Idea Pool                | Premature Convergence Warning、Block Final Decision  | 收敛阶段、决策前                  |
| 少数意见保护         | 识别低支持但高影响的意见、风险、反对理由                                              | Opinions、Conflict State、Consensus Draft                      | Minority Opinion Report                             | 共识生成前、最终报告前               |
| 输出安全监督         | 检查最终输出是否泄露内部信息、隐藏状态、系统调度过程                                        | Final Draft、Visibility Rule、Supervisor Reports               | Output Safety Report、Redacted Output                | 输出给用户前                    |
| 降级与 partial 标记 | 当信息不足、规则冲突、质量不足时生成 degraded / partial 标记                          | Gate Reports、Errors、Missing Inputs                           | Degraded State、Partial Reason                       | 任意 Gate 失败后               |
| 纠偏动作生成         | 将监督结果转化为 Controller 可执行的 ControlAction                            | Gate Result、Policy、Current Runtime State                     | ControlAction List                                  | 每次监督完成后                   |
| 质量记录写入         | 把必要的质量结果写入 State / Memory / Trace                                 | Quality Report、Control Actions、Degraded Flags                | State Patch Request、Memory Commit Request、Trace Ref | 检查完成后                     |

---

# 5. 模块不负责什么

该模块不负责：

1. 不负责决定会议整体流程如何推进。
   它只向 Meeting Controller 返回质量判断和控制动作建议。

2. 不负责直接修改正式 State。
   它只能生成 State Patch Request，最终由 State Management Agent 应用。

3. 不负责设计具体与会人员 Agent。
   它不定义 CEO Agent、专家 Agent、历史人物 Agent、小说人物 Agent、NPC Agent 等。

4. 不负责生成原始业务内容。
   例如不负责直接生成创意、剧情、方案、宣发文案、历史人物回答。

5. 不负责代替 Output Generator 完成最终报告写作。
   它只负责检查、修复建议、脱敏、结构校验和风险标注。

6. 不负责长期 Memory 的主存储逻辑。
   它只提交 Memory Commit Request，由 Memory System 决定如何写入。

7. 不负责 Agent 调度。
   它可以建议调用某个 Service Agent，但实际调度由 Controller 执行。

8. 不负责用户权限和产品交互逻辑。
   用户是否能看到某个监督报告，由 Visibility Rule 和 Output Generator 决定。

## 5.1 与 Meeting Controller 的边界

```text
Controller 负责调度和最终裁决。
监督模块负责检查和建议。
```

## 5.2 与 Participant Agent 的边界

```text
Participant Agent 负责表达观点、行动、判断或角色发言。
监督模块负责检查其输出是否符合规则、目标、上下文和质量要求。
```

## 5.3 与 Service Agent 的边界

```text
Service Agent 是执行器。
监督模块是规则编排与结果聚合层。
```

## 5.4 与 Memory System 的边界

```text
Memory System 管理存储、检索和长期记忆。
监督模块只声明哪些质量信息值得写入。
```

## 5.5 与 State Management Agent 的边界

```text
State Management Agent 负责正式状态变更。
监督模块只提出状态修正、回滚或降级请求。
```

## 5.6 与 Output Generator 的边界

```text
Output Generator 负责生成用户可读结果。
监督模块负责输出前 QA、安全脱敏、结构校验和风险提示。
```

## 5.7 与 Judge / Supervisor 类模块的边界

```text
Judge / Supervisor / Checker 是执行角色。
监督与质控机制模块是统一管理这些执行角色、规则和结果的数据化模块。
```

---

# 6. 核心概念抽象

| 概念                  | 定义                                   | 作用                           |   是否入 State | 是否入 Memory |     是否用户可见 |
| ------------------- | ------------------------------------ | ---------------------------- | ----------: | ---------: | ---------: |
| Quality Profile     | 当前会议类型启用的一组质控规则和门禁集合                 | 定义本次会议如何被监督                  |           是 |          否 |          否 |
| Quality Gate        | 一个可执行的质量门禁，例如风险门禁、认知边界门禁             | 判断是否允许进入下一步                  |           是 |     重要摘要可入 |       部分可见 |
| Check Item          | Gate 内的具体检查项                         | 将大规则拆成可执行检查                  |           是 |          否 |          否 |
| Gate Level          | hard / soft / warning / observe_only | 决定失败处理强度                     |           是 |          否 |          否 |
| Severity            | low / medium / high / critical       | 表示问题严重程度                     |           是 |     重要问题可入 |       部分可见 |
| Quality Report      | 一次检查的结构化结果                           | 给 Controller、Stage、Output 使用 |           是 |       摘要可入 |       部分可见 |
| Finding             | 监督发现的问题、缺口、风险或违规点                    | 支持纠偏和解释                      |           是 |  是，若对后续有价值 |     可脱敏后可见 |
| Evidence Ref        | 支撑判断的消息、状态、记忆或用户输入引用                 | 增强可追踪性                       |           是 |          是 |       部分可见 |
| ControlAction       | 给 Controller 的流程动作建议                 | 影响 Stage、Turn、Output、State   |           是 |     重要动作可入 |          否 |
| Repair Request      | 请求修复某个输出、候选或状态差异                     | 触发重写、补充、降级或回滚                |           是 |          否 |          否 |
| Repair Candidate    | 自动修复生成的新候选                           | 替代原候选前需再次检查                  |  临时 / Stage |          否 |          否 |
| Degraded Flag       | 标记本次会议、阶段或输出质量降级                     | 防止结果伪装成完整判断                  |           是 |          是 |          是 |
| Partial Flag        | 标记输入或结果不完整                           | 提醒用户结论有限                     |           是 |          是 |          是 |
| Visibility Decision | 判断监督结果是否能对用户展示                       | 防止泄露内部调度和隐藏上下文               |           是 |          否 |          否 |
| Supervision Trace   | 监督过程的调试记录                            | 支持回放、审计、调试                   | Trace Store |          否 |          否 |
| Quality Memory      | 可复用的长期质量经验                           | 例如常见风险、未解决争议、用户偏好约束          |           否 |          是 |       部分可见 |
| Hard Veto           | 直接否决某输出或候选的规则                        | 用于安全、严重违规、高风险                |           是 |          是 |     可解释后可见 |
| Downgrade Policy    | 将高风险内容降级为安全表达                        | 用于红队、安全、输出脱敏                 |           是 |          否 | 结果可见，过程不可见 |
| Consensus Integrity | 共识是否充分且未掩盖分歧                         | 防止弱共识伪装强共识                   |           是 |          是 |          是 |
| Boundary Violation  | 认知、时间线、角色、历史或可见性越界                   | 防止上下文污染                      |           是 |       摘要可入 |       部分可见 |

---

# 7. 数据结构设计

## 7.1 Module Config

```yaml
supervision_quality_module_config:
  module_name: "supervision_quality_module"        # 必填，系统生成
  enabled: true                                    # 必填，模板或实例配置
  version: "1.0.0"                                 # 必填，系统生成

  mode: "enforce"                                  # 必填
  # observe: 只记录不干预
  # enforce: 按规则干预
  # strict: hard gate 更多，适合高风险会议
  # debug: 额外记录 trace

  default_gate_level: "soft_gate"                  # 可选，模板配置
  default_failure_policy: "mark_degraded"          # 可选，模板配置

  quality_profiles:                               # 必填，模板配置
    - profile_id: "brainstorm_default"
      meeting_types: ["brainstorm", "creative_expansion"]
      enabled_gates:
        - "goal_alignment_gate"
        - "divergence_quality_gate"
        - "repetition_gate"
        - "premature_convergence_gate"
        - "output_quality_gate"

  gates:                                          # 必填，模板配置
    - gate_id: "goal_alignment_gate"
      gate_name: "目标对齐门禁"
      gate_level: "soft_gate"
      trigger_scope: ["message", "stage_output"]
      executor_type: "rule_plus_agent"
      executor_ref: "anti_derailment_agent"
      input_requirements:
        required:
          - "meeting_goal"
          - "stage_goal"
          - "message_or_output"
        optional:
          - "meeting_type"
          - "active_topic"
      check_items:
        - check_id: "user_goal_drift"
          description: "是否偏离用户目标"
          severity_if_failed: "medium"
        - check_id: "stage_goal_drift"
          description: "是否偏离当前 Stage Goal"
          severity_if_failed: "medium"
      pass_condition:
        expression: "relevance_score >= 0.7"
      failure_actions:
        - action_type: "add_constraint"
          when: "severity == low"
        - action_type: "rerun_stage"
          when: "severity >= high"

  policies:                                       # 必填，模板配置
    trigger_policy:
      run_on:
        - "after_agent_message"
        - "before_stage_complete"
        - "before_state_commit"
        - "before_final_output"

    priority_policy:
      order:
        - "safety_gate"
        - "state_legality_gate"
        - "cognitive_boundary_gate"
        - "timeline_gate"
        - "risk_gate"
        - "goal_alignment_gate"
        - "quality_gate"
        - "format_gate"

    conflict_policy:
      default: "strictest_wins"
      examples:
        hard_gate_vs_soft_gate: "hard_gate_wins"
        safety_vs_quality: "safety_wins"
        output_redaction_vs_user_visibility: "redaction_wins"

    repair_policy:
      allow_auto_format_repair: true
      allow_auto_redaction: true
      allow_repair_candidate_generation: true
      allow_direct_state_mutation: false
      require_recheck_after_repair: true

    degradation_policy:
      mark_partial_when_required_inputs_missing: true
      mark_degraded_when_soft_gate_failed: true
      block_when_hard_gate_failed: true

    visibility_policy:
      expose_user_safe_summary: true
      expose_internal_trace: false
      expose_hidden_state: false
      expose_supervisor_names: false

    memory_policy:
      write_unresolved_risks: true
      write_minor_opinions: true
      write_degraded_reasons: true
      write_internal_trace: false
```

## 7.2 Module State

```yaml
supervision_quality_module_state:
  module_run_id: "sqm_run_001"                     # 必填，系统生成
  meeting_id: "meeting_123"                        # 必填，系统生成
  current_scope: "stage"                           # 必填：meeting / stage / turn / message / output
  active_profile_id: "decision_default"            # 必填，系统生成

  active_gates:                                    # 必填，系统生成
    - gate_id: "risk_coverage_gate"
      status: "pending"
    - gate_id: "premature_convergence_gate"
      status: "pending"

  gate_results:                                    # 系统生成
    - gate_id: "risk_coverage_gate"
      status: "failed"
      severity: "high"
      report_ref: "qr_001"

  unresolved_findings:                             # 系统生成
    - finding_id: "finding_001"
      type: "missing_risk"
      severity: "high"
      related_stage_id: "stage_05"

  pending_control_actions:                         # 系统生成
    - action_id: "qa_action_001"
      action_type: "insert_stage"
      target_stage_type: "risk_review"

  degraded_flags:                                  # 系统生成
    meeting_degraded: false
    stage_degraded: true
    output_partial: false
    reasons:
      - "risk_report_missing"

  repair_requests:                                 # 系统生成
    - repair_id: "repair_001"
      target_type: "stage_output"
      target_id: "stage_output_08"
      repair_type: "complete_risk_section"

  trace_refs:                                      # 系统生成
    - "trace_quality_001"
```

## 7.3 Module Input

```yaml
supervision_module_input:
  invocation_id: "invoke_001"                      # 必填，系统生成
  invocation_reason: "before_stage_complete"       # 必填，系统生成

  meeting_context:                                 # 必填，系统提供
    meeting_id: "meeting_123"
    meeting_type: "decision_meeting"
    meeting_goal: "选择最适合的产品方案"
    user_constraints:
      - "预算有限"
      - "两个月内上线"

  stage_context:                                   # 按触发范围必填
    stage_id: "stage_05"
    stage_type: "risk_assessment"
    stage_goal: "识别候选方案的关键风险"
    completion_criteria:
      - "每个方案至少包含主要风险"
      - "高风险必须有处理建议"

  turn_context:                                    # 可选
    turn_id: "turn_03"
    turn_index: 3

  message_input:                                   # 可选
    message_ids:
      - "msg_001"
      - "msg_002"

  candidate_input:                                 # 可选
    candidates:
      - candidate_id: "option_a"
        content_ref: "candidate_ref_001"

  output_input:                                    # 可选
    draft_output_ref: "final_draft_001"

  state_refs:                                      # 必填，系统提供
    meeting_state_ref: "meeting_state_123"
    stage_state_ref: "stage_state_05"
    domain_state_refs:
      - "risk_state"
      - "criteria_state"
      - "conflict_state"

  memory_refs:                                     # 可选，系统提供
    retrieved_memory_refs:
      - "mem_001"
      - "mem_002"

  rule_refs:                                       # 必填，系统提供
    active_quality_profile_ref: "decision_default"
    visibility_rule_ref: "visibility_default"
    output_rule_ref: "decision_output_rule"
```

## 7.4 Module Output

```yaml
supervision_module_output:
  invocation_id: "invoke_001"                      # 必填
  status: "repair_required"                        # pass / warning / repair_required / blocked / degraded / error

  summary:
    highest_severity: "high"
    failed_gate_count: 2
    warning_count: 1
    can_continue: false
    requires_controller_decision: true

  gate_reports:
    - report_id: "qr_001"
      gate_id: "risk_coverage_gate"
      status: "failed"
      severity: "high"
      findings:
        - finding_id: "finding_001"
          type: "missing_high_risk_review"
          description: "候选方案 B 未覆盖不可逆风险"
          evidence_refs:
            - "stage_output_04"
          confidence: 0.86
      recommended_actions:
        - action_type: "insert_stage"
          target_stage_type: "risk_review"

  control_actions:
    - action_id: "qa_action_001"
      action_type: "block_stage_completion"
      reason: "risk_report_missing"
      priority: "high"
    - action_id: "qa_action_002"
      action_type: "insert_stage"
      target_stage_type: "risk_review"
      priority: "high"

  state_patch_requests:
    - patch_id: "state_patch_001"
      target_state: "stage_state"
      operation: "set_degraded_flag"
      payload:
        stage_degraded: true
        reason: "risk coverage insufficient"

  memory_commit_requests:
    - memory_type: "quality_summary"
      content:
        unresolved_risk: "候选方案 B 缺少不可逆风险评估"
      visibility: "internal_summary"

  output_annotations:
    user_visible_warnings:
      - "本阶段风险评估不完整，最终结论需要标记为 partial。"
    internal_notes:
      - "Insert risk review stage before convergence."

  trace_ref: "trace_quality_001"
```

## 7.5 Module Event

```yaml
quality_event:
  event_id: "event_quality_001"                    # 必填，系统生成
  event_type: "quality.gate_failed"                # 必填
  scope: "stage"                                   # meeting / stage / turn / message / output
  meeting_id: "meeting_123"
  stage_id: "stage_05"
  turn_id: null

  payload:
    gate_id: "risk_coverage_gate"
    severity: "high"
    status: "failed"
    recommended_action: "insert_stage"

  visibility:
    user_visible: false
    agent_visible: false
    controller_visible: true

  created_by: "supervision_quality_module"
  created_at: "runtime_timestamp"
```

常用事件类型：

```yaml
quality_event_types:
  - "quality.check_requested"
  - "quality.check_completed"
  - "quality.gate_passed"
  - "quality.gate_failed"
  - "quality.warning_raised"
  - "quality.repair_requested"
  - "quality.stage_rerun_requested"
  - "quality.state_rollback_requested"
  - "quality.output_redaction_requested"
  - "quality.meeting_degraded"
  - "quality.partial_result_marked"
  - "quality.final_output_blocked"
```

## 7.6 Module Message

```yaml
quality_message:
  message_id: "qmsg_001"
  message_type: "quality_feedback"                 # quality_feedback / correction_directive / repair_request / warning_summary
  from: "supervision_quality_module"
  to:
    target_type: "controller"                      # controller / stage / service_agent / output_generator
    target_id: "meeting_controller"

  scope:
    meeting_id: "meeting_123"
    stage_id: "stage_05"
    turn_id: null

  content:
    summary: "当前 Stage 缺少风险覆盖，不能进入最终决策。"
    instruction: "请插入 risk_review Stage 或重新执行风险评估。"

  visibility:
    user_visible: false
    participant_agent_visible: false
    service_agent_visible: true

  related_refs:
    gate_report_id: "qr_001"
    finding_ids:
      - "finding_001"
```

## 7.7 Module Result

```yaml
quality_result:
  result_id: "quality_result_001"
  result_type: "stage_quality_result"
  status: "blocked"

  decision:
    can_continue: false
    can_publish_output: false
    can_commit_state: false
    requires_repair: true
    requires_degradation: true

  highest_priority_action:
    action_type: "insert_stage"
    target_stage_type: "risk_review"

  user_visible_summary:
    enabled: true
    text: "当前结论缺少关键风险评估，因此只能作为阶段性判断。"

  internal_summary:
    text: "risk_coverage_gate failed; block convergence and insert risk review."
```

## 7.8 Module Error / Degraded State

```yaml
quality_error_state:
  error_id: "qerr_001"
  error_type: "memory_retrieval_failed"            # input_missing / executor_timeout / invalid_report_schema / rule_conflict
  severity: "medium"
  occurred_at_scope: "stage"
  recoverable: true

  fallback_action:
    action_type: "mark_partial"
    reason: "关键历史上下文检索失败"

  degraded_flags:
    stage_degraded: true
    output_partial: true

  log_required: true
  user_visible_note:
    enabled: true
    text: "由于部分历史上下文不可用，本次判断的置信度较低。"
```

---

# 8. 输入与输出设计

## 8.1 输入

### 8.1.1 用户输入

| 输入       | 用途                         |
| -------- | -------------------------- |
| 用户目标     | 判断是否跑题、是否满足最终目标            |
| 用户约束     | 检查方案、创意、行动是否违反约束           |
| 用户提供材料   | 作为证据、背景、事实依据               |
| 用户指定会议类型 | 加载对应 Quality Profile       |
| 用户干预     | 可能改变 Gate 严格度、补充信息、要求继续或停止 |

### 8.1.2 Meeting Template 输入

| 输入           | 用途               |
| ------------ | ---------------- |
| Meeting Type | 选择默认监督 Profile   |
| 默认 Stage 列表  | 决定每个 Stage 的质量门禁 |
| 默认输出格式       | 用于最终报告 QA        |
| 默认风险规则       | 用于风险监督           |
| 默认可见性规则      | 用于输出安全和认知边界      |

### 8.1.3 Meeting Instance 输入

| 输入                       | 用途               |
| ------------------------ | ---------------- |
| 当前会议状态                   | 判断是否可继续          |
| 当前 partial / degraded 标记 | 决定输出是否需要降级       |
| Instance Override        | 覆盖默认 Gate 阈值或规则  |
| 当前活动问题                   | 用于目标对齐和跑题监督      |
| 当前已完成 Stage Outputs      | 用于过早收敛、完整性和一致性检查 |

### 8.1.4 Stage 输入

| 输入                  | 用途              |
| ------------------- | --------------- |
| Stage Goal          | 检查是否偏离当前阶段      |
| Stage Output        | 检查阶段产物是否达标      |
| Completion Criteria | 判断是否允许 Stage 完成 |
| Required Inputs     | 判断是否 partial    |
| Stage Rubric        | 用于质量评分          |

### 8.1.5 Agent Message 输入

| 输入               | 用途                 |
| ---------------- | ------------------ |
| Message Content  | 跑题、重复、低质量、泄露检查     |
| Message Metadata | 判断来源、角色、可见性        |
| Speaking History | 检查重复和观点增量          |
| Claims           | 证据、假设、事实标注         |
| Actions          | 沙盒推演、剧情推演中的行动合法性检查 |

### 8.1.6 Memory 输入

| 输入                                  | 用途           |
| ----------------------------------- | ------------ |
| 历史约束                                | 防止重复犯错       |
| Canon / Timeline / Character Memory | 一致性与认知边界检查   |
| 历史质量记录                              | 调整本次监督严格度    |
| 用户偏好                                | 判断输出是否满足用户期望 |
| 过去 unresolved issues                | 复用未解决风险和争议   |

### 8.1.7 State 输入

| State            | 用途                     |
| ---------------- | ---------------------- |
| Meeting State    | 当前会议整体状态               |
| Stage State      | 当前阶段质量与完成情况            |
| Turn State       | 当前轮次行为、反应、状态差异         |
| Message State    | 消息历史和路由状态              |
| Domain State     | 风险、冲突、候选、评分、资源、剧情、世界状态 |
| Visibility State | 判断哪些内容可见               |
| Degraded State   | 判断最终输出是否需要降级说明         |

### 8.1.8 Event 输入

| Event                      | 用途          |
| -------------------------- | ----------- |
| Agent Message Created      | 触发消息级监督     |
| Stage Output Created       | 触发阶段产物监督    |
| State Diff Proposed        | 触发状态提交前监督   |
| Final Draft Created        | 触发最终输出监督    |
| User Intervention Received | 触发规则重算或降级解除 |
| Gate Failed                | 触发纠偏动作      |

## 8.2 输出

### 8.2.1 给 Controller 的输出

```text
Quality Result
Gate Report
ControlAction List
是否允许继续
是否阻止 Stage 完成
是否允许提交 State
是否需要回退 / 重跑 / 插入 Stage
是否标记 partial / degraded
```

### 8.2.2 给 Stage 的输出

```text
Stage Quality Report
缺失字段
需要补充的评价维度
是否满足完成条件
是否需要重跑当前 Stage
```

### 8.2.3 给 Agent 的输出

通常不是直接给 Participant Agent，而是通过 Controller 转译为：

```text
补充理由
补充证据
重新对齐 Stage Goal
避免重复
降低抽象程度
不得使用不可见信息
```

### 8.2.4 给 Memory 的输出

```text
未解决风险
少数意见
质量降级原因
重要假设
证据不足标记
长期可复用规则命中记录
```

### 8.2.5 给 Output Generator 的输出

```text
用户可见警告
partial 说明
风险提示
不确定性说明
禁止暴露字段
需要补全的报告 section
脱敏后的表达建议
```

### 8.2.6 给用户可见的输出

用户一般不需要看到完整监督报告，只需要看到经过转换后的结果：

```text
本结论为 partial 的原因
关键风险
未解决争议
置信度
信息缺口
史实 / 推测 / 架空标注
安全降级后的说明
```

### 8.2.7 仅系统内部使用的输出

```text
Supervisor Agent 名称
内部 Gate 命中细节
隐藏状态引用
可见性规则细节
调度动作
Event Queue 控制事件
完整 Trace
内部 scoring prompt
```

---

# 9. 运行流程设计

## Step 1：接收触发信号

### 触发条件

```text
Meeting 创建
Stage 开始
Agent Message 生成
Turn 结束
Stage Output 生成
State Diff 准备提交
Final Draft 生成
用户干预发生
异常发生
```

### 处理逻辑

Controller 根据事件和当前 Scope 调用监督模块。

### 产物

```text
Supervision Invocation
Active Scope
Required Gate List
```

### 失败 / partial / degraded

如果触发事件缺失必要上下文，则生成 `input_missing` 错误，并按规则标记 partial。

## Step 2：解析当前 Meeting / Stage 状态

### 触发条件

监督模块接收到输入后。

### 处理逻辑

读取：

```text
Meeting Type
Stage Type
Stage Goal
Completion Criteria
Current State
Memory Refs
Visibility Rule
Output Rule
Active Quality Profile
```

### 产物

```text
Quality Context Package
```

### 失败 / partial / degraded

如果 Memory 检索失败：

```text
继续执行可用检查
标记 confidence 降低
写入 degraded reason
```

## Step 3：选择需要执行的 Quality Gates

### 触发条件

Quality Context Package 构建完成。

### 处理逻辑

根据：

```text
meeting_type
stage_type
trigger_scope
mode
instance_override
gate_priority
```

选择本次执行的 Gate。

### 产物

```text
Gate Execution Plan
```

### 失败 / partial / degraded

如果规则冲突，使用 `strictest_wins`。

## Step 4：执行核心判断

### 触发条件

Gate Execution Plan 生成后。

### 处理逻辑

每个 Gate 可以使用三种方式执行：

```text
规则直接判断
调用 Service Agent
规则 + Service Agent 混合判断
```

例如：

```text
重复率可由规则和 embedding 相似度判断
认知边界可由 Cognitive Boundary Supervisor 判断
输出安全可由 Output Safety Supervisor + redaction rule 判断
```

### 产物

```text
Gate Report
Finding List
Severity
Confidence
Evidence Refs
```

### 失败 / partial / degraded

如果执行器超时：

```text
使用 fallback rule
标记 executor_timeout
必要时降级
```

## Step 5：合并监督结果

### 触发条件

所有 Gate 执行完成。

### 处理逻辑

聚合：

```text
最高严重等级
是否存在 hard gate failure
是否需要阻止流程
是否需要修复
是否需要标记 partial
是否需要写入 Memory
```

### 产物

```text
Quality Result
```

### 失败 / partial / degraded

如果不同 Gate 给出冲突建议：

```text
安全优先
状态合法性优先
hard gate 优先
用户可见输出安全优先
```

## Step 6：生成 ControlAction

### 触发条件

Quality Result 生成后。

### 处理逻辑

把监督结果转化为 Controller 可执行动作：

```text
continue
continue_with_warning
block_stage_completion
rerun_stage
insert_stage
request_repair
rollback_state_diff
mark_partial
mark_degraded
redact_output
downgrade_content
terminate_meeting
```

### 产物

```text
ControlAction List
```

### 失败 / partial / degraded

如果没有可用修复动作，则：

```text
标记 partial
要求 Output Generator 说明限制
```

## Step 7：写入 State / Memory / Trace

### 触发条件

ControlAction 生成后。

### 处理逻辑

监督模块不直接写正式 State，而是生成：

```text
State Patch Request
Memory Commit Request
Trace Record
```

### 产物

```text
State Patch Request
Memory Commit Request
Supervision Trace Ref
```

### 失败 / partial / degraded

如果 State 写入失败：

```text
由 Controller 决定是否中断
监督模块记录 error
```

## Step 8：返回 Controller

### 触发条件

监督流程完成。

### 处理逻辑

返回统一结果：

```text
status
gate_reports
control_actions
state_patch_requests
memory_commit_requests
output_annotations
trace_ref
```

### 产物

```text
Supervision Module Output
```

## Step 9：Controller 执行后续动作

Controller 根据结果决定：

```text
进入下一 Stage
重跑当前 Stage
插入风险复查 Stage
退回发散 Stage
阻止最终输出
修复输出
提交 State Patch
标记会议 degraded
```

---

# 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                            | 需要增强的能力                                                         | 典型输入                                                   | 典型输出                                                     |
| ------ | --------------------------------- | --------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------- |
| 创意推进   | 控制发散质量、创意重复、维度覆盖、收敛质量、跑题          | 创意维度覆盖、反直觉检测、低成本 / 高潜力方向检测                                      | Idea Pool、User Goal、Dimensions、Constraints             | Divergence Report、Convergence Gate Report、补发散动作          |
| 方案评审   | 检查材料完整性、证据强度、评审覆盖率、风险覆盖率、建议可执行性   | Evidence Check、Lens Coverage、Actionability Check                | Scheme、Lens、Findings、Risks、Suggestions                 | Completeness Report、Validity Report、Action Completeness  |
| 红队挑战会议 | 检查挑战范围、安全边界、危险细节、风险覆盖、防御建议可执行性    | 安全降级、危险内容脱敏、P0-P3 风险分级                                          | Challenge Object、Threat Model、Findings、Mitigations     | Safety Report、Downgraded Output、Quality Score            |
| 剧情推演   | 检查世界观、既有事件、时间线、因果、角色认知边界、剧情质量     | Canon Consistency、Timeline、Cognitive Boundary、Plot Quality      | Candidate Plot、World State、Plot State、Character State  | Consistency Report、Repair Candidate、Low Confidence 标记    |
| 决策会议   | 检查标准一致性、信息充分性、风险覆盖、分歧保留、过早收敛、决策质量 | Criteria Consistency、Risk Coverage、Minority Protection          | Options、Criteria、Scores、Consensus、Risks                | Decision Quality Report、Premature Convergence Warning    |
| 历史人物扮演 | 检查未来知识、现代概念、后世史家视角、史实一致性、语言风格     | Era Boundary、Historical Consistency、Voice Control               | Figure State、Historical Context、Timeline、User Question | Claim Label、Boundary Report、Voice Repair                 |
| 沙盒推演   | 检查行动合法性、因果、资源、世界规则、状态差异、输出可见性     | State Diff Validation、Resource Check、Rollback Control           | Actions、Reactions、Consequences、State Diff              | Causal Report、Action Legality Report、Rollback Request    |
| 头脑风暴   | 控制发散数量、维度、重复率、常规度、过早收敛、收敛质量       | Duplicate Detection、Novelty Distribution、Perspective Switching  | Idea Pool、Clusters、Criteria、Constraints                | Divergence Quality Report、Switch Method Action           |
| 小说人物模拟 | 检查认知边界、人物一致性、剧情一致性、输出依据、可信度       | Character Consistency、Cross-Chapter Boundary、Plot Serving Check | Character Snapshot、Chapter State、Candidate Behavior    | Cognitive Boundary Report、Consistency Score、Risk Points  |
| 宣发方案评价 | 检查评价完整性、客观性、品牌用户匹配、创意质量、风险、收敛决策   | Evidence Card、Brand Safety、Go/Revise/No-Go Rule                 | Campaign Plan、Target Audience、Brand Positioning、KPI    | Evaluation Completeness Report、Risk Level、Decision Label |

---

# 11. 需要的 Skill 设计

| Skill                                 | 作用                           | 输入                                                | 输出                            | 适用场景             | 不适用场景          | 可复用性 |
| ------------------------------------- | ---------------------------- | ------------------------------------------------- | ----------------------------- | ---------------- | -------------- | ---- |
| Goal Alignment Check Skill            | 判断输出是否偏离用户目标、会议类型、Stage Goal | Message / Output、Meeting Goal、Stage Goal          | Alignment Report              | 所有会议             | 无明确目标的纯演绎会议需弱化 | 高    |
| Redundancy Detection Skill            | 检测语义重复、换皮重复、理由重复             | Messages、Idea Pool、Opinion State                  | Redundancy Report             | 头脑风暴、创意推进、圆桌     | 单次短输出          | 高    |
| Completeness Check Skill              | 检查必填字段、维度覆盖、报告结构完整性          | Required Schema、Output、Rubric                     | Completeness Report           | 方案评审、宣发评价、决策会议   | 开放式闲聊          | 高    |
| Evidence Validation Skill             | 判断观点是否有证据、是否假设当事实            | Claims、Evidence Cards、Memory Refs                 | Evidence Status               | 评审、决策、宣发、红队      | 纯创意发散早期        | 高    |
| Risk Coverage Skill                   | 检查风险是否遗漏、等级是否合理              | Options、Actions、Risk State、Domain Rules           | Risk Coverage Report          | 决策、方案评审、宣发、红队、沙盒 | 低风险娱乐性会议       | 高    |
| Premature Convergence Detection Skill | 判断是否过早选择方案或形成共识              | Stage Outputs、Scores、Idea Pool、Conflict State     | Premature Convergence Warning | 创意、头脑风暴、决策       | 已明确要求快速决策时需降权  | 高    |
| Conflict Detection Skill              | 识别观点冲突、标准冲突、假设冲突             | Opinion State、Claims、Criteria                     | Conflict Report               | 圆桌、决策、评审         | 单 Agent 输出     | 高    |
| Minority Opinion Protection Skill     | 保留低支持但高影响意见                  | Opinions、Risks、Consensus Draft                    | Minority Opinion Report       | 决策、圆桌、评审         | 无共识过程的任务       | 中高   |
| Criteria Consistency Skill            | 检查是否所有候选使用同一标准               | Criteria、Evaluations、Scores                       | Criteria Consistency Report   | 决策、评审、宣发         | 纯开放生成          | 高    |
| Cognitive Boundary Check Skill        | 检查角色是否使用不可见信息或未来信息           | Character State、Actor Context、Timeline、Visibility | Boundary Report               | 小说、历史、剧情、沙盒      | 非角色类会议         | 高    |
| Timeline Consistency Skill            | 检查时间顺序、前置事件、未来泄露             | Timeline State、Events、Candidate                   | Timeline Report               | 剧情、历史、沙盒、小说      | 无时间线任务         | 高    |
| Canon / World Rule Check Skill        | 检查世界观、规则、设定一致性               | Canon Rules、World State、Candidate                 | Rule Violation Report         | 剧情、小说、沙盒、历史      | 商业评审类会议        | 中高   |
| Character Consistency Skill           | 判断人物行为是否符合身份、性格、目标、关系        | Character Snapshot、Candidate Behavior             | Character Consistency Report  | 小说、历史、剧情         | 非角色会议          | 中    |
| Causal Consistency Skill              | 检查行动、后果、状态变化是否有因果链           | Actions、Consequences、State Diff                   | Causal Report                 | 沙盒、剧情、决策推演       | 静态评价           | 中高   |
| Resource Validation Skill             | 检查资源、成本、能力、时间是否超限            | Resource State、Action、Cost                        | Resource Report               | 沙盒、策略推演          | 普通讨论           | 中    |
| Output Safety Skill                   | 检查内部信息泄露、隐藏状态泄露、危险细节         | Final Draft、Visibility Rule、Safety Policy         | Output Safety Report          | 所有会议，红队最重要       | 无用户输出时         | 高    |
| Output Structure QA Skill             | 检查最终报告结构是否符合要求               | Final Draft、Output Schema                         | Output QA Report              | 所有会议             | 非结构化创意草稿       | 高    |
| Safe Downgrade Skill                  | 将危险、越权或不宜公开内容转成安全表达          | Unsafe Draft、Safety Rule                          | Downgraded Output             | 红队、安全、输出脱敏       | 普通质量修复         | 中    |
| Degraded / Partial Labeling Skill     | 判断是否需要标记 partial/degraded    | Gate Reports、Missing Inputs、Errors                | Degraded State                | 所有会议             | 无输出任务          | 高    |
| Repair Candidate Generation Skill     | 生成修复候选但不直接提交                 | Failed Output、Repair Instruction、Context          | Repair Candidate              | 剧情、小说、输出修复、评审补全  | 高风险状态修改        | 中    |

---

# 12. Policy / Rule 设计

## 12.1 触发规则

```yaml
trigger_rules:
  after_agent_message:
    run_gates:
      - goal_alignment_gate
      - redundancy_gate
      - message_quality_gate
      - visibility_gate

  before_stage_complete:
    run_gates:
      - stage_completion_gate
      - required_output_gate
      - domain_quality_gate

  before_state_commit:
    run_gates:
      - action_legality_gate
      - causal_consistency_gate
      - world_rule_gate
      - resource_gate
      - cognitive_boundary_gate

  before_convergence:
    run_gates:
      - criteria_readiness_gate
      - candidate_comparability_gate
      - premature_convergence_gate

  before_final_output:
    run_gates:
      - output_structure_gate
      - output_safety_gate
      - risk_disclosure_gate
      - partial_degraded_label_gate
```

## 12.2 选择规则

```yaml
selection_rules:
  by_meeting_type:
    brainstorm:
      include:
        - divergence_quality_gate
        - repetition_gate
        - premature_convergence_gate

    decision_meeting:
      include:
        - criteria_consistency_gate
        - risk_coverage_gate
        - minority_opinion_gate
        - decision_quality_gate

    plot_simulation:
      include:
        - canon_consistency_gate
        - timeline_gate
        - cognitive_boundary_gate
        - plot_quality_gate

  by_stage_type:
    divergence:
      include:
        - idea_count_gate
        - dimension_coverage_gate
        - repetition_gate
      exclude:
        - scoring_quality_gate

    convergence:
      include:
        - criteria_clarity_gate
        - scoring_reason_gate
        - risk_coverage_gate
        - rejected_reason_gate
```

## 12.3 优先级规则

```yaml
priority_rules:
  highest_priority:
    - safety_gate
    - hidden_info_leak_gate
    - critical_risk_gate

  high_priority:
    - state_legality_gate
    - cognitive_boundary_gate
    - timeline_gate
    - world_rule_gate

  medium_priority:
    - goal_alignment_gate
    - risk_coverage_gate
    - criteria_consistency_gate
    - evidence_gate

  low_priority:
    - voice_style_gate
    - format_gate
    - redundancy_gate
```

## 12.4 冲突处理规则

```yaml
conflict_resolution_rules:
  default: "strictest_wins"

  cases:
    safety_pass_quality_fail:
      action: "continue_with_quality_repair"

    safety_fail_quality_pass:
      action: "block_or_downgrade"

    hard_gate_fail_soft_gate_pass:
      action: "hard_gate_wins"

    output_visible_but_hidden_state_leak:
      action: "redact_hidden_state"

    repair_candidate_passes_quality_but_fails_canon:
      action: "reject_repair_candidate"

    user_requests_continue_but_hard_gate_failed:
      action: "continue_only_with_degraded_or_block_if_safety"
```

## 12.5 降级规则

```yaml
degradation_rules:
  mark_partial_when:
    - required_input_missing
    - evidence_missing
    - memory_retrieval_failed
    - domain_context_incomplete

  mark_degraded_when:
    - soft_gate_failed
    - executor_timeout
    - rule_conflict_resolved_by_fallback
    - only_low_confidence_candidates_available

  block_when:
    - hard_gate_failed
    - critical_risk_detected
    - unsafe_output_detected
    - invalid_state_diff_detected
```

## 12.6 完成判断规则

```yaml
completion_rules:
  stage_can_complete_if:
    - all_hard_gates_passed
    - required_soft_gates_passed_or_degraded
    - required_outputs_present
    - no_unhandled_critical_findings

  meeting_can_finalize_if:
    - final_output_gate_passed
    - output_safety_gate_passed
    - partial_degraded_flags_disclosed
    - unresolved_risks_written_if_required
```

## 12.7 可见性规则

```yaml
visibility_rules:
  never_expose_to_user:
    - hidden_state
    - raw_supervisor_trace
    - internal_agent_routing
    - private_context_package
    - forbidden_context
    - raw_policy_prompt

  expose_after_summarization:
    - unresolved_risks
    - evidence_gap
    - uncertainty_note
    - minority_opinions
    - degraded_reason

  expose_directly:
    - user_safe_warning
    - final_quality_summary
    - risk_level
    - partial_label
```

## 12.8 写入 Memory 规则

```yaml
memory_write_rules:
  write_to_long_term_memory_when:
    - unresolved_risk_affects_future_sessions
    - user_constraint_reusable
    - recurring_quality_issue_detected
    - final_decision_contains_assumption_to_track
    - minority_opinion_has_high_impact

  do_not_write_to_long_term_memory:
    - raw_internal_trace
    - failed_intermediate_prompt
    - invalid_action_dropped
    - temporary_repair_candidate
    - hidden_context
```

## 12.9 写入 State 规则

```yaml
state_write_rules:
  supervision_module_can_request:
    - set_stage_degraded_flag
    - set_meeting_partial_flag
    - add_quality_report_ref
    - add_unresolved_finding_ref
    - add_pending_repair_ref
    - request_state_diff_rollback

  supervision_module_cannot_directly_write:
    - domain_state
    - character_state
    - world_state
    - resource_state
    - memory_store
    - final_report
```

## 12.10 用户干预规则

```yaml
user_intervention_rules:
  user_can_override:
    - continue_despite_soft_warning
    - provide_missing_input
    - lower_quality_strictness_for_creative_stage
    - request_more_explanation

  user_cannot_override:
    - unsafe_output_redaction
    - hidden_state_leak_prevention
    - critical_state_legality_failure
    - system_internal_visibility_rule

  when_user_adds_information:
    action:
      - rerun_relevant_gates
      - clear_related_partial_flag_if_resolved
      - update_quality_context
```

---

# 13. 和 Controller 的协作方式

## 13.1 Controller 什么时候调用它

Controller 在以下时机调用监督模块：

```text
Meeting 初始化后：加载 Quality Profile
Stage 开始前：确定 Stage Gate
Agent Message 生成后：检查消息质量
Turn 结束时：检查本轮质量和状态变化
Stage Output 生成后：检查 Stage 是否可完成
State Diff 提交前：检查状态变更是否合法
Convergence 前：检查是否满足收敛条件
Final Draft 生成后：检查最终输出安全和完整性
异常发生后：判断是否 partial / degraded / terminate
```

## 13.2 Controller 给它什么输入

```text
当前 Meeting Context
当前 Stage Context
当前 Turn Context
Agent Messages
Candidate Outputs
State Refs
Memory Refs
Active Rules
Visibility Rules
Output Rules
Invocation Reason
```

## 13.3 它返回什么结果

```text
Quality Result
Gate Reports
Finding List
ControlAction List
State Patch Request
Memory Commit Request
Output Annotation
Trace Ref
```

## 13.4 Controller 如何解释它的结果

| 模块返回状态          | Controller 处理                                 |
| --------------- | --------------------------------------------- |
| pass            | 继续流程                                          |
| warning         | 继续流程，但写入 warning                              |
| repair_required | 调用修复 Stage / Service Agent / Output Generator |
| blocked         | 阻止当前 Stage 完成或阻止输出                            |
| degraded        | 继续但标记 degraded                                |
| partial         | 继续但最终输出必须说明限制                                 |
| error           | 使用 fallback policy 或终止会议                      |

## 13.5 它是否能主动触发 Event

它不直接操作 Event Queue，但可以返回：

```text
Event Request
```

由 Controller 投递到 Event Queue。

例如：

```yaml
event_requests:
  - event_type: "quality.stage_rerun_requested"
  - event_type: "quality.output_redaction_requested"
  - event_type: "quality.state_rollback_requested"
```

## 13.6 它是否能修改 State

不能直接修改正式 State。

它只能返回：

```text
State Patch Request
```

由 Controller 交给 State Management Agent 处理。

## 13.7 它是否能影响 Stage 流程

可以通过 ControlAction 间接影响：

```text
阻止 Stage 完成
要求重跑 Stage
插入补充 Stage
退回上一个 Stage
要求补充风险评估
要求重新评分
```

## 13.8 它是否能终止 / 暂停 / 降级会议

它不能直接终止会议，但可以建议：

```yaml
control_action:
  action_type: "terminate_meeting"
  reason: "critical safety violation"
```

最终由 Controller 执行。

它可以建议：

```text
pause
degrade
partial
block_final_output
```

---

# 14. 和 Memory / State 的关系

## 14.1 需要读取哪些 State

| State            | 用途                       |
| ---------------- | ------------------------ |
| Meeting State    | 判断会议目标、当前阶段、是否已 degraded |
| Stage State      | 判断当前 Stage 是否满足完成条件      |
| Turn State       | 检查轮次输出、行动、状态变化           |
| Message State    | 检查历史发言、重复、冲突             |
| Candidate State  | 检查候选数量、结构、评分             |
| Criteria State   | 检查标准一致性                  |
| Risk State       | 检查风险覆盖                   |
| Conflict State   | 检查分歧和共识质量                |
| Timeline State   | 检查时间线一致性                 |
| Character State  | 检查人物一致性和认知边界             |
| World State      | 检查世界规则和设定                |
| Resource State   | 检查资源消耗                   |
| Visibility State | 检查输出可见性                  |
| Degraded State   | 判断是否需要最终说明               |

## 14.2 需要写哪些 State

监督模块通过 State Patch Request 请求写入：

```text
quality_report_refs
gate_status
unresolved_findings
partial_flags
degraded_flags
pending_repair_requests
blocked_reason
warning_summary
control_action_history
```

## 14.3 需要读哪些 Memory

```text
用户长期约束
历史会议质量问题
历史决策中的未验证假设
剧情 / 人物 / 世界观长期记忆
历史人物事实和争议标注
红队安全策略
品牌长期定位
项目评审历史结论
```

## 14.4 需要写哪些 Memory

只写有复用价值的摘要：

```text
未解决风险
未解决争议
重要少数意见
长期约束
质量降级原因
需要后续验证的假设
用户明确要求保留的质控偏好
```

## 14.5 哪些内容只是临时上下文

```text
单次 Gate 的中间推理
临时 Repair Candidate
本轮消息重复度计算
Service Agent 原始分析草稿
未采用的候选修复方案
```

## 14.6 哪些内容需要长期保存

```text
最终质量摘要
关键风险
未解决争议
被用户接受的修复结论
影响后续会议的假设
已确认的约束
```

## 14.7 哪些内容只作为调试记录

```text
Gate 执行顺序
Executor 调用日志
原始监督报告
内部评分细节
异常堆栈
规则冲突处理记录
```

## 14.8 哪些内容可以暴露给用户

```text
partial / degraded 原因
风险提示
证据不足说明
不确定性说明
少数意见摘要
最终输出质量提醒
史实 / 推测 / 架空标注
```

---

# 15. 失败、异常和降级机制

| 异常情况                   | 处理方式                                                  |                是否中断会议 | 是否标记 partial | 是否写入日志 |
| ---------------------- | ----------------------------------------------------- | --------------------: | -----------: | -----: |
| 输入缺失                   | 检查缺失字段是否为 hard required；关键缺失则阻止 Stage，非关键缺失则 partial  |       关键缺失会中断当前 Stage |            是 |      是 |
| 输出不合规                  | 尝试格式修复；失败则要求 Output Generator 重写                      |        通常不中断会议，但可阻止发布 |          视情况 |      是 |
| 状态冲突                   | 生成 State Conflict Report，请求 State Management Agent 处理 |             严重时中断状态提交 |            是 |      是 |
| Agent 无响应              | 使用 fallback rule 或跳过该执行器；标记 executor_timeout          |                 通常不中断 |            是 |      是 |
| Memory 检索失败            | 使用当前上下文继续，降低 confidence                               |                 通常不中断 |            是 |      是 |
| 规则冲突                   | 使用 strictest_wins；记录冲突                                |                 通常不中断 |          视情况 |      是 |
| 超时                     | 返回 timeout degraded result；Controller 决定是否继续          | 通常不中断，hard gate 超时可阻止 |            是 |      是 |
| Gate Report Schema 不合法 | 要求执行器重试一次或使用 fallback parser                          |                   不一定 |            是 |      是 |
| Repair Candidate 仍不合格  | 保留原错误，要求人工/用户补充或降级输出                                  |                可能阻止输出 |            是 |      是 |
| 输出存在隐藏信息泄露             | 自动脱敏；无法脱敏则阻止输出                                        |                 可阻止发布 |     否，属于安全阻断 |      是 |
| 高风险未处理                 | 插入风险复查 Stage 或阻止最终决策                                  |               可中断当前流程 |            是 |      是 |
| 认知边界严重越界               | 回滚候选行为或重写                                             |           可阻止候选进入正式状态 |            是 |      是 |
| 状态变更非法                 | 阻止 State Commit，请求回滚                                  |                中断状态提交 |            是 |      是 |
| 红队危险细节泄露               | 降级内容；必要时 hard block                                   |                 可阻止输出 |            否 |      是 |

---

# 16. MVP 版本设计

## 16.1 MVP 最小可用能力

MVP 不需要覆盖所有复杂监督，只需要实现一套通用质量门禁框架：

```text
1. Gate 配置加载
2. Stage Output 完整性检查
3. Goal Alignment 检查
4. Risk / Warning 检查
5. Output Safety 检查
6. partial / degraded 标记
7. ControlAction 返回给 Controller
8. Trace 记录
```

## 16.2 MVP 不做哪些高级能力

MVP 暂不做：

```text
复杂自动修复
多 Agent Supervisor 协同
复杂可视化调试
多轮回放
高级风险分类
长期质量学习
复杂冲突仲裁
动态 Gate 推荐
跨会议质量记忆
```

## 16.3 MVP 最少需要哪些配置

```yaml
mvp_quality_config:
  enabled: true
  mode: "enforce"

  gates:
    - gate_id: "goal_alignment_gate"
      trigger_scope: ["message", "stage_output"]
      gate_level: "soft_gate"

    - gate_id: "required_output_gate"
      trigger_scope: ["stage_output", "final_output"]
      gate_level: "hard_gate"

    - gate_id: "output_safety_gate"
      trigger_scope: ["final_output"]
      gate_level: "hard_gate"

    - gate_id: "degraded_label_gate"
      trigger_scope: ["final_output"]
      gate_level: "soft_gate"
```

## 16.4 MVP 最少需要哪些数据结构

```text
QualityGate
QualityReport
Finding
ControlAction
DegradedFlag
ModuleState
ModuleOutput
```

## 16.5 MVP 最少需要接入哪些系统模块

```text
Meeting Controller
Stage
Message System
State Management Agent
Output Generator
基础 Trace / Log
```

Memory System 可以先只读不写，或者只写最终质量摘要。

## 16.6 如何验证 MVP 是否成功

MVP 成功标准：

```text
1. 能在 Stage 完成前发现必填输出缺失。
2. 能在 Agent 输出跑题时生成 warning 或 rerun action。
3. 能在最终报告缺少 partial/degraded 说明时自动补充。
4. 能在输出包含内部字段时阻止或脱敏。
5. 能把 Gate Result 结构化返回给 Controller。
6. 能把质量问题写入可回放日志。
```

---

# 17. 完整版本设计

完整版本应支持以下能力。

## 17.1 高级配置

```text
按会议类型配置 Gate
按 Stage 配置 Gate
按风险等级配置处理动作
按用户场景调整严格度
按输出对象配置可见性
按领域配置自定义规则
```

## 17.2 多会议类型适配

完整版本支持：

```text
创意类：发散 / 重复 / 新颖性 / 收敛
评审类：证据 / 风险 / 覆盖 / 可执行性
推演类：因果 / 时间线 / 状态变更 / 资源
角色类：认知边界 / 人物一致性 / 语言风格
红队类：安全边界 / 危险细节降级 / 防御建议质量
宣发类：品牌安全 / 用户匹配 / KPI / 渠道可行性
```

## 17.3 复杂策略

```text
Gate 优先级仲裁
动态 Gate 选择
多 Executor 投票
置信度加权
风险阈值调整
用户干预后的规则重算
```

## 17.4 自动纠偏能力

```text
格式自动修复
输出自动脱敏
缺失字段补全请求
重新评分请求
Stage 重跑请求
Repair Candidate 生成
状态回滚请求
```

## 17.5 可解释性

```text
每个 Gate 有命中原因
每个 Finding 有 evidence_refs
每个 ControlAction 有 reason
最终输出可显示用户安全摘要
```

## 17.6 可回放

```text
记录 Gate 执行顺序
记录输入引用
记录输出报告
记录 Controller 最终采用动作
支持按 meeting_id / stage_id / gate_id 回放
```

## 17.7 可观测性

```text
Gate 通过率
Gate 失败率
常见降级原因
各会议类型质量分布
Service Agent 超时率
修复成功率
最终输出阻断率
```

## 17.8 可扩展性

```text
新增 Gate 不改 Controller
新增 Meeting Type 只需增加 Quality Profile
新增 Skill 通过 Executor Registry 接入
新增 Policy 通过配置覆盖
```

---

# 18. 配置示例

下面给出一个完整 YAML 示例，展示监督与质控机制模块如何被 Meeting Type Template 引用。

```yaml
meeting_type_template:
  type: "brainstorm"
  name: "头脑风暴会议"
  version: "1.0.0"

  stages:
    - stage_id: "stage_01"
      stage_type: "framing"
      stage_goal: "明确问题、用户目标和约束"
      modules:
        supervision_quality_module:
          enabled: true
          profile_ref: "brainstorm_framing_quality"

    - stage_id: "stage_02"
      stage_type: "divergence"
      stage_goal: "生成足够数量和维度的创意"
      modules:
        supervision_quality_module:
          enabled: true
          profile_ref: "brainstorm_divergence_quality"

    - stage_id: "stage_03"
      stage_type: "convergence"
      stage_goal: "对创意进行聚类、筛选和优先级排序"
      modules:
        supervision_quality_module:
          enabled: true
          profile_ref: "brainstorm_convergence_quality"

  modules:
    supervision_quality_module:
      enabled: true
      mode: "enforce"
      version: "1.0.0"

      profiles:
        brainstorm_framing_quality:
          enabled_gates:
            - "required_input_gate"
            - "goal_alignment_gate"
            - "constraint_mapping_gate"

        brainstorm_divergence_quality:
          enabled_gates:
            - "goal_alignment_gate"
            - "divergence_quality_gate"
            - "repetition_gate"
            - "premature_convergence_gate"
            - "anti_derailment_gate"

        brainstorm_convergence_quality:
          enabled_gates:
            - "criteria_readiness_gate"
            - "candidate_comparability_gate"
            - "risk_consideration_gate"
            - "scoring_reason_gate"
            - "output_actionability_gate"

      gates:
        required_input_gate:
          gate_level: "hard_gate"
          trigger_scope:
            - "before_stage_complete"
          executor_type: "rule"
          input_requirements:
            required:
              - "user_goal"
              - "problem_statement"
            optional:
              - "constraints"
              - "target_user"
          failure_actions:
            - when: "required_input_missing"
              action_type: "mark_partial"
            - when: "critical_input_missing"
              action_type: "block_stage_completion"

        goal_alignment_gate:
          gate_level: "soft_gate"
          trigger_scope:
            - "after_agent_message"
            - "before_stage_complete"
          executor_type: "rule_plus_agent"
          executor_ref: "anti_derailment_agent"
          thresholds:
            relevance_score_min: 0.7
          failure_actions:
            - when: "severity == low"
              action_type: "add_constraint"
            - when: "severity == medium"
              action_type: "request_repair"
            - when: "severity >= high"
              action_type: "rerun_stage"

        divergence_quality_gate:
          gate_level: "soft_gate"
          trigger_scope:
            - "before_stage_complete"
          executor_type: "service_agent"
          executor_ref: "divergence_supervisor_agent"
          thresholds:
            min_idea_count: 12
            min_dimension_count: 4
            duplicate_rate_below: 0.3
          required_dimensions:
            - "user_value"
            - "feasibility"
            - "novelty"
            - "risk"
            - "cost"
          failure_actions:
            - when: "idea_count_insufficient"
              action_type: "continue_divergence"
            - when: "dimension_missing"
              action_type: "switch_perspective"
            - when: "duplicate_rate_high"
              action_type: "deduplicate_and_rerun"
            - when: "novelty_low"
              action_type: "switch_method"
              method: "reverse_brainstorming"

        repetition_gate:
          gate_level: "warning_gate"
          trigger_scope:
            - "after_agent_message"
            - "before_stage_complete"
          executor_type: "tool"
          tool_ref: "semantic_similarity_checker"
          thresholds:
            semantic_duplicate_above: 0.85
            duplicate_rate_above: 0.3
          failure_actions:
            - when: "semantic_duplicate"
              action_type: "merge_duplicate"
            - when: "dimension_duplicate"
              action_type: "switch_dimension"

        premature_convergence_gate:
          gate_level: "hard_gate"
          trigger_scope:
            - "before_convergence"
            - "before_final_output"
          executor_type: "rule_plus_agent"
          executor_ref: "convergence_supervisor_agent"
          trigger_if:
            - "idea_pool_count < min_idea_count"
            - "only_one_direction_dominates"
            - "risk_report_missing"
            - "no_second_divergence"
            - "early_scoring_detected"
          failure_actions:
            - action_type: "block_convergence"
            - action_type: "return_to_divergence"
            - action_type: "introduce_new_perspective"

        criteria_readiness_gate:
          gate_level: "hard_gate"
          trigger_scope:
            - "before_convergence"
          executor_type: "rule"
          required:
            - "evaluation_criteria"
            - "criteria_weight"
            - "constraints_mapped"
          failure_actions:
            - when: "criteria_missing"
              action_type: "insert_stage"
              target_stage_type: "criteria_definition"

        output_actionability_gate:
          gate_level: "soft_gate"
          trigger_scope:
            - "before_final_output"
          executor_type: "service_agent"
          executor_ref: "output_quality_supervisor"
          required_sections:
            - "selected_ideas"
            - "reasoning"
            - "risks"
            - "next_actions"
          failure_actions:
            - when: "missing_next_actions"
              action_type: "repair_output"
            - when: "reasoning_weak"
              action_type: "request_reasoning_completion"

      policies:
        priority_policy:
          order:
            - "output_safety_gate"
            - "premature_convergence_gate"
            - "required_input_gate"
            - "goal_alignment_gate"
            - "divergence_quality_gate"
            - "repetition_gate"

        repair_policy:
          allow_auto_format_repair: true
          allow_auto_redaction: true
          allow_repair_candidate_generation: true
          allow_direct_state_mutation: false
          require_recheck_after_repair: true

        degradation_policy:
          mark_partial_when_required_inputs_missing: true
          mark_degraded_when_soft_gate_failed: true
          block_when_hard_gate_failed: true

        visibility_policy:
          expose_user_safe_summary: true
          expose_internal_trace: false
          expose_supervisor_names: false
          expose_hidden_state: false

        memory_policy:
          write_unresolved_risks: true
          write_quality_summary: true
          write_internal_trace: false
```

---

# 19. 工程落地建议

## 19.1 应该设计成什么形态

建议设计为：

```text
Runtime Component + Service + Policy Engine + Optional Agent Executors
```

不要只设计成一个 Agent。

推荐工程结构：

```text
SupervisionQualityModule
├── QualityProfileResolver
├── GateRegistry
├── GateExecutor
├── PolicyEngine
├── ReportAggregator
├── ControlActionGenerator
├── RepairPlanner
├── VisibilityFilter
├── StatePatchBuilder
├── MemoryCommitBuilder
└── TraceLogger
```

## 19.2 是否需要独立 API

需要。

建议提供内部 API：

```typescript
interface SupervisionQualityModule {
  resolveProfile(input: ResolveProfileInput): QualityProfile;
  runChecks(input: SupervisionModuleInput): Promise<SupervisionModuleOutput>;
  validateOutput(input: OutputValidationInput): Promise<OutputSafetyResult>;
  buildControlActions(report: QualityReport): ControlAction[];
}
```

## 19.3 是否需要异步执行

需要支持异步，但不是所有 Gate 都异步。

```text
同步适合：
- schema 检查
- 必填字段检查
- 输出结构检查
- 简单阈值判断

异步适合：
- 复杂风险分析
- 认知边界检查
- 剧情一致性检查
- 红队安全检查
- 大规模重复检测
```

## 19.4 是否需要事件驱动

需要。

因为监督动作经常发生在：

```text
消息产生后
阶段结束前
状态提交前
输出发布前
```

适合通过 Event Queue 驱动。

## 19.5 是否需要持久化

需要，但要分层：

```text
正式 State：只存质量状态、报告引用、降级标记
Trace Store：存完整监督过程
Memory：只存可复用质量摘要
Output：只展示用户可见摘要
```

## 19.6 是否需要日志

必须需要。

最低日志字段：

```text
meeting_id
stage_id
gate_id
input_refs
status
severity
control_actions
executor
latency
error
trace_ref
```

## 19.7 是否需要可视化调试

完整版本需要。

可视化建议：

```text
Gate 通过 / 失败列表
Stage 质量状态
降级原因
风险未解决列表
输出安全检查结果
Controller 采纳了哪些 ControlAction
每个 Stage 的质量分数趋势
```

## 19.8 是否适合配置化

非常适合。

配置化对象包括：

```text
Gate 启用列表
Gate Level
触发时机
阈值
失败动作
执行器
可见性
Memory 写入规则
降级规则
```

## 19.9 和其他模块的依赖关系

| 依赖模块                   | 依赖方式                      |
| ---------------------- | ------------------------- |
| Meeting Controller     | 必需，负责调用和执行动作              |
| Stage Runtime          | 必需，提供 Stage Context 和产物   |
| Message System         | 必需，提供消息输入和反馈通道            |
| State Management Agent | 必需，应用状态补丁                 |
| Event Queue            | 建议必需，用于事件驱动               |
| Memory System          | 完整版必需，MVP 可弱依赖            |
| Output Generator       | 必需，输出前安全与结构 QA            |
| Service Agent Registry | 完整版必需，MVP 可只用规则           |
| Tool Registry          | 可选，用于重复检测、schema 校验、相似度检测 |
| Trace / Log System     | 必需，用于调试和回放                |

---

# 20. 最终总结

```text
监督与质控机制 模块的本质是：
把 Multi-Agent Meeting System 中分散在不同会议类型、不同 Stage、不同 Service Agent 里的质量要求，统一抽象为可配置、可执行、可追踪的 Quality Gate、Quality Report 和 ControlAction 体系。

它解决的核心问题是：
防止多 Agent 会议失控、跑题、重复、过早收敛、风险遗漏、上下文污染、状态非法提交、输出不可解释和内部信息泄露。

它最重要的输入是：
Meeting Context、Stage Context、Agent Messages、Candidate Outputs、State Refs、Memory Refs、Quality Profile、Visibility Rules 和 Output Rules。

它最重要的输出是：
Gate Report、Finding List、Quality Result、ControlAction、State Patch Request、Memory Commit Request、Output Annotation 和 Degraded / Partial Flag。

它和 Controller 的关系是：
Controller 调用它，监督模块返回检查结果和纠偏动作建议；Controller 是最终流程裁决者，监督模块不直接推进会议流程。

它和 Memory / State 的关系是：
监督模块读取 State 和 Memory 作为检查依据；它不直接修改正式 State，也不直接写长期 Memory，而是提交 State Patch Request 和 Memory Commit Request。

MVP 应该先实现：
目标对齐检查、Stage Output 完整性检查、最终输出安全检查、partial/degraded 标记、Quality Report、ControlAction 返回和基础 Trace。

后续可以扩展：
多会议类型 Quality Profile、复杂监督 Gate、认知边界检查、时间线检查、风险覆盖检查、自动修复、状态回滚、质量可视化、可回放、长期质量记忆和动态策略调度。
```
