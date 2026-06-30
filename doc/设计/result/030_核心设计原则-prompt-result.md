下面是聚合后的通用模块设计文档。我先把重复与冲突统一，再进入正式设计。

# 核心设计原则模块设计文档

## 0. 资料归一化：重复、冲突与统一口径

你提供的信息中有几个重复或潜在冲突点，需要先统一：

| 问题                                       | 原始表现                                | 统一后的设计                                                                                      |
| ---------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------- |
| “不是群聊，而是流程驱动”多次出现                        | 创意推进、头脑风暴、宣发方案、小说模拟都强调 Stage-driven | 抽象为系统级原则：`stage_driven_workflow_principle`                                                  |
| Service Agent / Participant Agent 分离多次出现 | 头脑风暴、创意推进、小说人物模拟都强调后台能力优先           | 抽象为：`role_separation_principle`                                                             |
| Judge / Supervisor 命名混用                  | 有的地方叫 Judge，有的地方叫 Supervisor        | 统一为：`Supervisor / Judge 类 Service Agent`，本模块只定义调用规则，不直接承担评价                                 |
| Controller 是否判断质量                        | 创意推进中明确 Controller 不判断质量            | 统一为：Controller 只调度；质量判断由 Supervisor/Judge；核心设计原则模块定义“何时必须调用谁”                               |
| “质量控制”与“最终输出”混在一起                        | 多个会议类型都强调过程门禁和最终校验                  | 统一为：`quality_gate_contract`，它贯穿 Stage，而不是只在 Final Stage                                     |
| 认知边界、历史边界、证据边界分散出现                       | 历史人物、小说人物、宣发评价都要求边界约束               | 抽象为：`boundary_contract`，按会议类型扩展为 cognitive / historical / evidence / risk / domain boundary |
| 发散与收敛分离只出现在创意类                           | 创意推进、头脑风暴显式要求                       | 抽象为可选原则：`divergence_convergence_separation`，适用于创意、头脑风暴、方案生成类会议                              |
| 风险否决只出现在宣发方案                             | 宣发方案要求严重风险 No-Go                    | 抽象为可选原则：`veto_policy`，可扩展到红队、决策、法务、品牌、安全类会议                                                 |

最终统一结论：

```text
核心设计原则模块不是一个普通 Agent，也不是一个 Judge。
它是一个“原则 / 策略 / 规则运行时模块”，负责把不同会议类型的设计原则转化为 Controller、Stage、Agent、Quality Gate、State、Memory 可以执行的约束。
```

---

## 1. 模块一句话定义

```text
核心设计原则模块是一个用于将 Multi-Agent Meeting System 的通用设计原则、会议类型约束、运行时边界、质量门禁和结构化输出要求转化为可执行 Policy / Rule / Contract 的通用服务模块，它负责保证不同会议类型都以可控、可追踪、可复用、可工程化的方式运行。
```

它不是“价值观说明文档”，而是运行时可执行的原则编译器与约束提供者。

---

## 2. 模块在系统中的位置

### 2.1 所属层级

| 系统层                |   是否属于 | 说明                                         |
| ------------------ | -----: | ------------------------------------------ |
| Meeting 管理层        |      是 | 决定某类 Meeting 必须遵守哪些核心原则                    |
| Runtime 控制层        |      是 | 在 Stage 运行、Turn 切换、质量门禁、降级处理时提供规则          |
| Agent 服务层          |   间接属于 | 约束 Service Agent 和 Participant Agent 的职责边界 |
| 监督 / 评估层           |   间接属于 | 不直接评估，但定义必须调用哪些 Supervisor / Judge         |
| Memory / Context 层 |      是 | 定义哪些原则结果、违规记录、结构化产物需要写入 State / Memory     |
| Output / Report 层  |      是 | 定义最终输出必须包含哪些可解释字段                          |
| 配置 / 策略层           | 是，核心定位 | 本质是可配置的 Policy / Rule / Contract 模块        |

### 2.2 和核心对象的关系

| 对象                     | 关系                                                                  |
| ---------------------- | ------------------------------------------------------------------- |
| Meeting Controller     | Controller 调用本模块获取原则约束、Stage Contract、Gate Contract、降级规则            |
| Meeting Type Template  | Template 引用本模块配置，声明该会议类型启用哪些原则                                      |
| Meeting Instance       | Instance 在创建时固化本次会议实际生效的原则集                                         |
| Stage                  | 每个 Stage 需要被本模块校验是否具备输入、输出、完成条件、质量门禁                                |
| Turn                   | Turn Mode 中，本模块定义发言、收敛、停止、重复率、质量检查等原则                               |
| Participant Agent      | 被本模块约束：不能越权、不能修改状态、不能突破认知边界                                         |
| Service Agent          | 被本模块调度规则约束：哪些场景必须调用哪些服务能力                                           |
| Message System         | 本模块定义哪些消息必须结构化、哪些消息触发检查、哪些消息不可进入最终输出                                |
| Event Queue            | 本模块可以产生原则违规、质量门禁失败、需要修复、降级等事件                                       |
| Memory System          | 本模块定义哪些原则结果、结构化对象、违规记录、最终决策需要写入 Memory                              |
| State Management Agent | 本模块不直接写 State，而是生成 State Patch Proposal，由 State Management Agent 执行 |
| Output Generator       | 本模块提供输出结构约束，防止 Output Generator 绕过流程直接生成结论                          |

---

## 3. 为什么需要这个模块

### 3.1 产品角度

没有核心设计原则模块，会出现：

1. **会议变成群聊**
   Agent 自由发言，缺少 Stage、目标、完成条件和收敛机制。

2. **不同会议类型不可复用**
   头脑风暴、决策会议、历史人物扮演、宣发评价都各自写死逻辑，系统无法形成统一框架。

3. **Agent 输出不可控**
   历史人物可能突破时间线，小说人物可能知道未来，宣发评价可能没有证据，创意会议可能一直发散。

4. **质量控制后置化**
   最后总结时才发现跑题、重复、无证据、不可用，导致会议过程浪费。

5. **结果不可解释**
   用户只能看到最终答案，看不到为什么进入下一阶段、为什么筛掉某方案、为什么触发 No-Go。

6. **上下文污染**
   系统全知信息、用户设定、角色认知、历史资料、现代研究混在一起，导致 Agent 认知边界失控。

7. **无法产品化**
   缺少模板、配置、状态、日志、回放、质量门禁，难以做成稳定产品。

### 3.2 工程角度

它应该独立模块化，因为：

1. **降低 Meeting Controller 复杂度**
   Controller 只负责调度，不内置所有会议类型的原则逻辑。

2. **避免规则散落在多个 Agent Prompt 中**
   原则如果写在 Agent Prompt 里，会难以测试、复用、版本管理。

3. **支持配置化扩展**
   新增会议类型时，只需要声明启用哪些原则、规则和 Gate，而不是重写 Controller。

4. **支持状态隔离**
   原则运行结果可以明确写入 `module_state`、`stage_state`、`meeting_state`。

5. **支持日志、调试、回放**
   每次原则判断、冲突处理、降级、Repair Loop 都可以形成审计记录。

6. **支持多会议类型复用**
   同一个 `evidence_required_principle` 可以用于宣发评价、方案评审、决策会议、红队会议。

7. **支持后续扩展**
   可以逐步增加更多原则，例如安全边界、成本控制、模型选择、发言公平性、复杂度预算。

---

## 4. 模块核心职责

| 职责                | 说明                                                       | 输入                                            | 输出                               | 触发时机                         |
| ----------------- | -------------------------------------------------------- | --------------------------------------------- | -------------------------------- | ---------------------------- |
| 原则集解析             | 根据 Meeting Type Template 解析本会议启用哪些核心原则                   | meeting_type, template_config                 | effective_principle_set          | Meeting 创建时                  |
| Stage Contract 校验 | 校验每个 Stage 是否有 goal、input、output、completion、quality_gate | stage_template                                | stage_contract_validation_result | Meeting Plan 生成后 / Stage 启动前 |
| 运行时原则注入           | 将原则转成 Controller 可执行的 runtime constraints                | meeting_state, stage_state, principle_set     | runtime_constraints              | 每个 Stage 启动前                 |
| Agent 边界约束生成      | 为 Agent 调用生成角色边界、认知边界、信息可见性约束                            | agent_profile, stage_context, boundary_policy | agent_constraint_package         | 调用 Agent 前                   |
| Quality Gate 绑定   | 决定当前 Stage 必须经过哪些 Supervisor / Judge 检查                  | stage_output, gate_policy                     | gate_execution_plan              | Stage 输出生成后                  |
| 结构化输出约束           | 定义 Stage Output / Final Output 必须满足的 schema              | output_policy, meeting_type                   | output_schema_contract           | Stage 输出前 / Final 输出前        |
| 证据要求约束            | 对评价、判断、评分、结论要求 evidence 绑定                               | evaluation_output, evidence_policy            | evidence_validation_result       | 评价类 Stage 后                  |
| 风险否决规则            | 判断是否存在必须 No-Go / Must Revise 的硬风险                        | risk_items, veto_policy                       | veto_decision                    | 风险检查后                        |
| 发散 / 收敛纪律控制       | 保证发散阶段不早评判，收敛阶段不继续无限发散                                   | stage_type, messages, outputs                 | discipline_check_result          | 创意类 Stage 中 / Stage 结束时      |
| 原则冲突处理            | 多个原则冲突时按优先级裁决                                            | triggered_rules, context                      | resolved_decision                | 任意规则冲突时                      |
| 降级标记              | 在输入缺失、Gate 失败、Memory 缺失时生成 partial / degraded 标记         | error, current_state                          | degraded_state_patch             | 异常发生时                        |
| 审计记录生成            | 记录原则启用、检查、违规、修复、降级过程                                     | module_decisions                              | audit_log_entry                  | 每次模块运行后                      |

---

## 5. 模块不负责什么

该模块不负责：

1. **不负责主持会议流程**
   这是 Meeting Controller 的职责。核心设计原则模块只提供规则、约束和判断结果。

2. **不负责生成与会观点**
   这是 Participant Agent 的职责。本模块不设计 CEO、专家、历史人物、小说人物等具体角色。

3. **不负责直接评价内容好坏**
   质量判断由 Supervisor / Judge 类 Service Agent 执行。本模块只规定什么时候必须评价、评价结果如何影响流程。

4. **不负责直接修改 State**
   它只生成 `state_patch_proposal`，实际写入由 State Management Agent 执行。

5. **不负责长期记忆检索实现**
   Memory System 负责检索和写入。本模块只定义哪些内容应该读、哪些结果应该写。

6. **不负责最终报告创作**
   Output Generator 负责生成最终报告。本模块只提供输出结构、证据要求、可解释性约束。

7. **不负责 Agent 调度细节**
   Controller 或 Agent Runtime 负责实际调用 Agent。本模块只声明调用前后必须满足的原则。

8. **不负责业务知识库建设**
   正史、演义、品牌资料、用户画像、剧情文本、竞品信息由外部 Knowledge / Memory 系统提供。

---

## 6. 核心概念抽象

| 概念                     | 定义                                 | 作用                              | 是否入 State | 是否入 Memory |      是否用户可见 |
| ---------------------- | ---------------------------------- | ------------------------------- | --------: | ---------: | ----------: |
| Principle              | 单条核心设计原则，例如 Stage-driven、证据绑定、认知边界 | 定义系统不可违反的设计约束                   |         是 |   是，作为模板配置 |       可部分可见 |
| Principle Set          | 某会议类型启用的一组原则                       | 形成会议类型的运行纪律                     |         是 |          是 |        可见摘要 |
| Runtime Constraint     | 原则在运行时转化后的具体约束                     | 给 Controller / Stage / Agent 使用 |         是 |    否，除非有违规 |           否 |
| Stage Contract         | Stage 必须满足的输入、输出、完成条件、Gate         | 保证 Stage 可工程化                   |         是 |     是，作为模板 |       可部分可见 |
| Quality Gate Contract  | 某阶段必须通过的质量检查定义                     | 过程门禁                            |         是 |          是 |        可见结果 |
| Boundary Contract      | 认知、历史、证据、风险、信息可见性边界                | 防止越权和上下文污染                      |         是 |          是 |        可见摘要 |
| Evidence Contract      | 判断和评分必须绑定的证据结构                     | 保证评价可解释                         |         是 |          是 |          可见 |
| Veto Policy            | 风险项拥有否决权的规则                        | 支持 No-Go / Must Revise          |         是 |          是 |          可见 |
| Repair Loop Policy     | 输出违规后的修复流程                         | 保证不合规结果不直接输出                    |         是 |          是 | 通常不可见，只显示结果 |
| Degraded State         | 当前会议因为缺失、失败、冲突而降级                  | 保证结果诚实表达                        |         是 |          是 |          可见 |
| Principle Violation    | 原则违规记录                             | 调试、回放、修复                        |         是 |     视严重性写入 |       通常不可见 |
| Audit Trace            | 原则判断过程记录                           | 可观测、回放、解释                       |         是 |         可选 |       管理端可见 |
| Output Schema Contract | 输出必须满足的结构                          | 防止自由文本污染最终产物                    |         是 |          是 |          可见 |

---


---

## 9. 运行流程设计

```text
Step 1：接收触发信号
Step 2：解析 Meeting / Stage / State
Step 3：解析本次会议启用的原则集
Step 4：校验 Stage Contract
Step 5：生成 Runtime Constraints
Step 6：绑定 Agent Constraint / Quality Gate / Output Schema
Step 7：检查当前输出或消息是否违反原则
Step 8：生成模块决策
Step 9：生成 State Patch Proposal 和 Event
Step 10：返回 Controller
Step 11：必要时写入 Audit / Memory
```

### Step 1：接收触发信号

触发条件：

| 触发点            | 说明                |
| -------------- | ----------------- |
| Meeting 创建     | 编译本次会议原则集         |
| Stage 启动前      | 校验 Stage 是否可运行    |
| Agent 调用前      | 生成 Agent 可见性和边界约束 |
| Agent 输出后      | 检查结构、边界、证据、风险     |
| Quality Gate 前 | 生成 Gate 执行计划      |
| Stage 完成前      | 判断是否允许进入下一阶段      |
| Final Output 前 | 校验最终输出是否满足原则      |
| 异常发生时          | 生成降级处理策略          |

### Step 2：解析当前 Meeting / Stage 状态

处理逻辑：

```text
读取 meeting_type
读取 active_stage
读取 stage_type
读取 stage_output_status
读取 enabled_principles
读取 degraded_state
读取 memory_availability
```

产物：

```yaml
runtime_context_snapshot:
  meeting_type: "historical_roleplay"
  stage_type: "character_response_generation"
  required_principles:
    - "timeline_anchor_required"
    - "cognitive_boundary_required"
    - "style_consistency_required"
```

失败 / 降级：

| 情况              | 处理                                   |
| --------------- | ------------------------------------ |
| meeting_type 缺失 | block meeting creation               |
| stage_id 缺失     | block stage start                    |
| memory 不可用      | 标记 degraded，但不一定中断                   |
| stage_type 未知   | 使用 default principle set，并标记 partial |

### Step 3：执行核心判断

判断内容：

1. 当前 Stage 是否满足 Contract。
2. 当前 Agent 是否需要边界约束。
3. 当前输出是否必须结构化。
4. 当前判断是否需要 evidence。
5. 当前风险是否触发 veto。
6. 当前输出是否需要 Repair Loop。
7. 当前结果是否需要 partial / degraded 标记。

### Step 4：生成模块结果

可能结果：

```text
allow_continue
block_stage_start
repair_required
gate_required
degraded_continue
no_go
terminate_meeting
```

### Step 5：写入 State / Memory

写入原则：

| 内容                | 写入位置                        |
| ----------------- | --------------------------- |
| 当前启用原则集           | meeting_state               |
| 当前 Stage Contract | stage_state                 |
| 原则违规              | audit_log / stage_state     |
| 降级状态              | meeting_state / stage_state |
| 最终原则摘要            | memory                      |
| 原始 Rule Trace     | debug log，不默认进 Memory       |

### Step 6：向 Controller 返回结果

Controller 读取：

```yaml
controller_instruction:
  action: "invoke_quality_gate"
  gate_ids:
    - "evidence_validation_gate"
  next_allowed_actions:
    - "repair"
    - "degrade"
    - "continue"
```

### Step 7：必要时触发后续 Event

可能事件：

```text
principle_violation.detected
principle_repair.required
principle_decision.no_go
principle_decision.degraded
principle_gate.required
principle_contract.invalid
```

---

## 10. 和不同会议类型的适配关系

| 会议类型   | 模块如何使用                       | 需要增强的能力               | 典型输入           | 典型输出                        |
| ------ | ---------------------------- | --------------------- | -------------- | --------------------------- |
| 创意推进   | 强制 Stage-driven、发散收敛分离、创意结构化 | 新颖性、可行性、差异化、重复率控制     | 创意种子、目标用户、约束   | Idea Pool、候选方案、收敛理由         |
| 方案评审   | 强制评价标准先行、证据绑定、风险检查           | 维度评估、标准生成、决策建议        | 方案文档、评审目标、约束   | 评分表、风险项、修改建议                |
| 红队挑战会议 | 强制攻击面定义、风险优先、反证机制            | 漏洞识别、假设挑战、严重性分级       | 方案、系统、假设、目标    | 攻击路径、风险矩阵、修复优先级             |
| 剧情推演   | 强制状态驱动、剧情一致性、因果链             | 世界状态、事件影响、角色动机约束      | 剧情状态、目标、角色状态   | 后续事件、因果解释、状态更新              |
| 决策会议   | 强制评价标准、候选方案、权衡透明             | 多目标权衡、风险收益、决策证据       | 决策问题、候选项、偏好    | 推荐方案、权衡矩阵、决策理由              |
| 历史人物扮演 | 强制 timeline_anchor、认知边界、史料分层 | 正史 / 演义 / 野史分层、时代语言约束 | 时间点、人物、历史语境    | 角色回应、违规检查、修复输出              |
| 沙盒推演   | 强制状态机、行动-反应-后果、约束持续          | 多主体状态更新、回合制、环境反馈      | 初始局势、参与方、规则    | 回合结果、状态变化、风险演化              |
| 头脑风暴   | 强制发散质量、维度覆盖、结构化 Idea         | 低重复率、多视角、二次发散         | 问题、目标、限制       | 创意池、Top Ideas、行动计划          |
| 小说人物模拟 | 强制认知边界、人物状态、候选行为评分           | BDI/OODA、角色一致性、剧情一致性  | 章节状态、人物状态、用户目标 | 候选行为、最可信行动、续写片段             |
| 宣发方案评价 | 强制宣传目标优先、证据绑定、风险否决           | 品牌一致性、渠道适配、价值观风险      | 宣发方案、品牌、受众、渠道  | 评价报告、No-Go/Must Revise、优化建议 |

---


## 13. 和 Controller 的协作方式

### 13.1 Controller 什么时候调用它

| 时机               | 调用目的                                    |
| ---------------- | --------------------------------------- |
| Meeting 创建时      | 解析原则集                                   |
| Meeting Plan 生成后 | 校验 Stage 设计                             |
| Stage 启动前        | 获取 Stage Contract 和 Runtime Constraints |
| Agent 调用前        | 获取 Agent Constraint Package             |
| Agent 输出后        | 检查原则违规                                  |
| Quality Gate 前   | 获取 Gate Plan                            |
| Stage 完成前        | 判断能否进入下一阶段                              |
| Final Output 前   | 校验最终输出约束                                |
| 异常发生时            | 获取降级策略                                  |

### 13.2 Controller 给它什么输入

```yaml
controller_to_principle_module:
  meeting_id: string
  meeting_type: string
  invocation_reason: string
  meeting_template: object
  meeting_instance_state: object
  current_stage_state: object
  latest_messages: array
  latest_outputs: array
  memory_status: object
  event_context: object
```

### 13.3 它返回什么结果

```yaml
principle_module_to_controller:
  decision: "allow_continue | block | repair_required | gate_required | degraded | no_go | terminate"
  constraints: object
  required_gates: array
  state_patch_proposal: object
  events_to_emit: array
  user_visible_summary: string
  audit_log: object
```

### 13.4 Controller 如何解释结果

| 模块结果            | Controller 行为                 |
| --------------- | ----------------------------- |
| allow_continue  | 继续当前 Stage                    |
| block           | 暂停 Stage，要求补齐输入或修复配置          |
| repair_required | 启动 Repair Loop                |
| gate_required   | 调用对应 Supervisor / Judge       |
| degraded        | 标记 partial / degraded 后继续     |
| no_go           | 进入 No-Go / Must Revise / 终止路径 |
| terminate       | 终止会议并生成失败记录                   |

### 13.5 是否能主动触发 Event

能，但不直接执行流程，只能向 Event Queue 提交事件。

```yaml
events_to_emit:
  - "principle_violation.detected"
  - "quality_gate.required"
  - "repair_loop.required"
  - "meeting_degraded"
  - "veto_triggered"
```

### 13.6 是否能修改 State

不能直接修改。它只能生成：

```yaml
state_patch_proposal:
  target: "stage_state"
  patch: object
```

由 State Management Agent 统一写入。

### 13.7 是否能影响 Stage 流程

能。它可以让 Controller：

1. 阻止 Stage 启动。
2. 要求补齐 Stage Contract。
3. 要求调用 Quality Gate。
4. 要求 Repair Loop。
5. 标记 degraded 后继续。
6. 触发 No-Go。
7. 终止会议。

### 13.8 是否能终止 / 暂停 / 降级会议

它不能自己终止，但可以返回：

```yaml
decision: "terminate_recommended"
```

最终由 Controller 执行。

---

## 14. 和 Memory / State 的关系

### 14.1 需要读哪些 State

| State              | 用途                                         |
| ------------------ | ------------------------------------------ |
| Meeting State      | 获取 meeting_type、goal、status、degraded_state |
| Stage State        | 获取当前 Stage 类型、输入、输出、完成状态                   |
| Turn State         | 判断 Turn 是否需要收敛、停止、合并                       |
| Agent State        | 判断 Agent 类型、可见性、是否允许修改状态                   |
| Context State      | 判断上下文是否足够                                  |
| Quality Gate State | 判断 Gate 是否已通过                              |
| Output State       | 判断输出是否结构化、是否可进入最终报告                        |

### 14.2 需要写哪些 State

通过 State Management Agent 写入：

| 写入目标                           | 内容                     |
| ------------------------------ | ---------------------- |
| meeting_state.principle_status | 本次会议启用原则和整体状态          |
| stage_state.contract_status    | 当前 Stage Contract 是否有效 |
| stage_state.required_gates     | 当前 Stage 必须通过的 Gate    |
| stage_state.violations         | 原则违规记录                 |
| meeting_state.degraded_state   | partial / degraded 原因  |
| output_state.schema_contract   | 输出结构要求                 |

### 14.3 需要读哪些 Memory

| Memory                       | 用途                  |
| ---------------------------- | ------------------- |
| Meeting Type Template Memory | 获取模板原则配置            |
| Prior Meeting Memory         | 获取历史偏好和已验证规则        |
| Domain Memory                | 获取品牌、剧情、历史、方案、风险上下文 |
| Agent Profile Memory         | 获取 Agent 类型、角色边界    |
| User Preference Memory       | 获取输出偏好、严格度、目标偏好     |

### 14.4 需要写哪些 Memory

| 内容                      |   是否长期保存 | 说明             |
| ----------------------- | -------: | -------------- |
| Effective Principle Set |        是 | 方便复盘本次会议遵守哪些原则 |
| Final Contract Summary  |        是 | 方便同类会议复用       |
| Major Violations        |        是 | 方便后续避免重复问题     |
| Degraded Summary        |        是 | 结果可信度记录        |
| Raw Rule Trace          | 否，默认只进日志 | 避免污染长期记忆       |
| Temporary Constraint    |        否 | 只在当前 Stage 有效  |

### 14.5 临时上下文、长期保存、调试记录、用户可见

| 类型    | 内容                                           |
| ----- | -------------------------------------------- |
| 临时上下文 | 当前 Stage 的 runtime constraints、临时 rule match |
| 长期保存  | 原则集、最终结构约束、严重违规、降级摘要                         |
| 调试记录  | raw rule trace、冲突裁决过程、repair loop 记录         |
| 用户可见  | 原则摘要、降级原因、No-Go 原因、最终报告中的证据链                 |

---

## 15. 失败、异常和降级机制

| 异常情况               | 处理方式                                        |   是否中断会议 | 是否标记 partial | 是否写入日志 |
| ------------------ | ------------------------------------------- | -------: | -----------: | -----: |
| 输入缺失               | 缺少关键输入则 block；非关键输入则 degraded continue      |   视字段重要性 |            是 |      是 |
| 输出不合规              | 触发 Repair Loop；修复失败则 degraded 或 block       |    严重时中断 |            是 |      是 |
| 状态冲突               | 调用 Rule Conflict Resolver；无法裁决则交 Controller |       可能 |            是 |      是 |
| Agent 无响应          | 通知 Controller 跳过、重试或 degraded               |    通常不中断 |            是 |      是 |
| Memory 检索失败        | 使用当前上下文继续，标记 degraded                       |        否 |            是 |      是 |
| 规则冲突               | 按优先级裁决，保留 audit trace                       |        否 |          视影响 |      是 |
| 超时                 | 返回 timeout degraded result                  |    通常不中断 |            是 |      是 |
| Quality Gate 失败    | 非关键 Gate 进入 Repair；关键 Gate block            |   视 Gate |            是 |      是 |
| 认知边界违规             | block 输出，强制 Repair                          | 是，阻止当前输出 |            否 |      是 |
| 风险否决触发             | 进入 No-Go / Must Revise                      |       可能 |            否 |      是 |
| Stage Contract 不完整 | 阻止 Stage 进入生产运行                             |        是 |            否 |      是 |


---

## 19. 工程落地建议

### 19.1 应该设计成什么

推荐设计成：

```text
Runtime Component + Policy Service + Template Compiler
```

不推荐设计成普通 Agent，因为它不是通过自然语言“思考”来主持会议，而是执行规则、编译约束、返回决策。

工程形态：

```text
CoreDesignPrinciplesService
CoreDesignPrinciplesRuntime
PrincipleSetResolver
StageContractValidator
RuntimeConstraintCompiler
RuleConflictResolver
DegradedStateBuilder
```

### 19.2 是否需要独立 API

需要。

典型 API：

```text
resolve_principle_set(meeting_type, template)
validate_stage_contract(stage_template, principle_set)
compile_runtime_constraints(meeting_state, stage_state)
validate_agent_output(agent_message, constraints)
plan_quality_gates(stage_output, gate_policy)
build_degraded_state(error_context)
```

### 19.3 是否需要异步执行

大部分规则判断可以同步执行。

以下场景适合异步：

1. 复杂 evidence validation。
2. 多 Supervisor / Judge 并行检查。
3. 大型 Memory 检索。
4. 可回放审计日志写入。
5. 长文本输出结构校验。

### 19.4 是否需要事件驱动

需要。

本模块应通过事件驱动接入：

```text
meeting.created
stage.start.requested
agent.call.requested
agent.output.generated
stage.output.generated
quality_gate.failed
repair_loop.finished
final_output.requested
```

### 19.5 是否需要持久化

需要，但分层持久化：

| 内容                | 持久化位置          |
| ----------------- | -------------- |
| 原则配置              | Template Store |
| 本次生效原则            | Meeting State  |
| Stage Contract 状态 | Stage State    |
| 原则违规              | Audit Log      |
| 严重降级摘要            | Memory         |
| 临时规则匹配            | Runtime Cache  |

### 19.6 是否需要日志

需要。

日志类型：

1. Rule Match Log
2. Principle Decision Log
3. Violation Log
4. Repair Loop Log
5. Degraded State Log
6. Veto Decision Log
7. Controller Instruction Log

### 19.7 是否需要可视化调试

完整版本需要。

调试视图可以展示：

```text
Meeting Type
→ Enabled Principles
→ Current Stage Contract
→ Runtime Constraints
→ Required Gates
→ Gate Results
→ Violations
→ Degraded State
→ Final Output Contract
```

### 19.8 是否适合配置化

非常适合。该模块的核心价值就是把不可控的经验性原则转成：

```text
Template Config
+ Runtime Policy
+ Stage Contract
+ Gate Contract
+ Output Schema
+ State Patch
```

### 19.9 和其他模块的依赖关系

| 依赖模块                   | 依赖程度 | 原因                    |
| ---------------------- | ---: | --------------------- |
| Meeting Controller     |    强 | 所有决策都需要 Controller 执行 |
| Meeting Type Template  |    强 | 原则来源                  |
| Stage Runtime          |    强 | 原则最终落在 Stage 上        |
| State Management Agent |    强 | 状态写入必须经由它             |
| Event Queue            |    强 | 违规、降级、Gate 通过事件通知     |
| Message System         |    中 | 用于检查 Agent 输出         |
| Memory System          |    中 | 用于长期原则摘要和上下文          |
| Supervisor / Judge     |    中 | 本模块编排它们，但不替代它们        |
| Output Generator       |    中 | 输出结构约束依赖它执行           |

---

## 20. 最终总结

```text
核心设计原则模块的本质是：
一个将 Multi-Agent Meeting System 的通用设计原则转化为可执行 Policy、Rule、Contract、Gate 和 Runtime Constraint 的系统级服务模块。

它解决的核心问题是：
防止多 Agent 会议退化成不可控群聊，确保不同会议类型都能以 Stage-driven、结构化、可监督、可追踪、可复用的方式运行。

它最重要的输入是：
Meeting Type Template、Meeting Instance State、Stage Context、Agent Message、Memory Context、Event Signal。

它最重要的输出是：
Effective Principle Set、Runtime Constraints、Stage Contract Validation Result、Quality Gate Plan、State Patch Proposal、Degraded State、Controller Instruction。

它和 Controller 的关系是：
Controller 是执行者和调度者；核心设计原则模块是原则规则提供者。它不直接主持会议，但会影响 Stage 是否启动、是否进入 Gate、是否 Repair、是否 degraded、是否 No-Go。

它和 Memory / State 的关系是：
它读取 Meeting / Stage / Agent / Memory 上下文，生成原则状态、违规记录、降级信息和输出结构约束；但不直接写 State，而是通过 State Management Agent 提交 State Patch。

MVP 应该先实现：
原则集解析、Stage Contract 校验、Service / Participant 职责分离、Quality Gate 必须存在、结构化输出约束、partial / degraded 标记。

后续可以扩展：
多会议类型原则适配、复杂规则冲突裁决、自动 Repair Loop、认知边界检查、证据链校验、风险否决、可解释审计、可回放、可视化调试和企业级策略配置。
```
