我已基于你上传的核心原则模块与通用运行链路来对齐设计：核心原则模块强调它不是普通 Agent，而是把原则转成可执行 Policy / Rule / Contract 的运行时模块；通用框架也明确了 Controller 按 Stage 执行，Agent 输出经 Message / Action / State / Memory 推动上下文演进，而不是自由群聊。 

# 180_Agent Output Protocol 设计模块设计文档

## 1. 模块一句话定义

**Agent Output Protocol 是 Multi-Agent Meeting Runtime 中位于 Agent Invocation 之后、Message / Event / Action Pipeline 之前的协议层组件，负责把 Agent 的自然语言或半结构化输出约束、解析、校验、归一化为可追踪、可路由、可审计、不可直接写 State 的 Runtime 对象。**

更准确的命名建议：

```text
Agent Output Protocol
→ Agent Output Protocol & Contract Layer
```

原因是它不只是“输出格式协议”，还承担：

```text
输出契约约束
输出分类
越权检测
结构化抽取
Message 生成
Action Proposal 提取
Quality Gate 请求
Trace 记录
降级与修复指令生成
```

它不是 Agent，也不是 Message System，也不是 State Management Agent，而是一个 **Protocol Layer + Runtime Component**。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                        | 具体表现                                | Runtime 后果                                                       |
| --------------------------- | ----------------------------------- | ---------------------------------------------------------------- |
| 流程控制问题                      | Agent 输出中混入“我建议跳到最终阶段”“本轮可以结束”等流程指令 | Controller 被自然语言污染，Stage-driven Runtime 退化成自由群聊                  |
| Agent 输出不可控                 | Agent 输出长篇观点、假设、行动、结论混杂在一起          | 下游无法区分什么是观点、证据、建议、行动请求、状态变更意图                                    |
| State 污染问题                  | Agent 直接说“将角色状态改为愤怒”“此方案通过”         | State 被未授权内容影响，缺少 Permission / Conflict / Transaction            |
| Message / Event / Action 混乱 | Agent 输出既像发言，又像命令，又像事实事件            | Message、Event、Action 边界丢失，Event Service 和 Action Pipeline 无法稳定处理 |
| Context 污染问题                | Agent 输出包含不可见信息、未来信息、越权记忆或系统内部信息    | 后续 Agent Context View 被污染，角色认知边界失效                               |
| Trace / Replay 不可用          | 只保存自由文本，不保存解析过程和判断结果                | 无法重放“为什么该输出触发了某个 Action / Gate / Degrade”                        |
| 质量门禁缺失                      | 空洞输出、无证据判断、无效结论直接进入 Stage Output    | 质量控制后置化，Final Output 才发现问题                                       |
| 工程扩展困难                      | 每个会议类型自己解析 Agent 输出                 | 无法复用协议、无法统一测试、无法统一 Trace、无法统一降级策略                                |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Agent Output Protocol 的解决方式                                                    |
| ---------------------- | ------------------------------------------------------------------------------ |
| 自然语言输出 vs 结构化 Runtime  | 将自然语言输出归一化为 `NormalizedAgentOutput`、`Message`、`ActionProposal`、`QualitySignal` |
| Agent 自主性 vs 系统可控性     | 允许 Agent 表达观点，但不允许直接改变流程、State、Memory、权限                                       |
| 流程灵活性 vs 状态一致性         | Agent 可提出 Action 意图，但必须经过 Action / State Patch Pipeline                        |
| 上下文充分性 vs 认知隔离         | 检查输出是否泄露不可见 Context、未来信息、系统提示或越权 Memory                                        |
| 并发执行 vs 事务安全           | 并发 Agent 输出只形成候选对象，不直接 Commit；统一进入冲突检测与事务                                      |
| 质量判断 vs Controller 轻量化 | Protocol 层识别质量风险并请求 Quality Gate，而不是让 Controller 硬编码判断                         |
| 多会议类型差异 vs 通用协议        | 用 Meeting Type Template / Stage Output Contract 配置不同输出要求                       |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        |   是否属于 | 说明                                                     |
| ------------------------- | -----: | ------------------------------------------------------ |
| Runtime Kernel 层          |      是 | Runtime Kernel 注册该协议层，并保证 Agent 输出必须经过它                |
| Controller 层              |   间接属于 | Controller 调用它，但不内置其规则                                 |
| Protocol 层                | 是，核心定位 | 定义 Agent 输出如何进入 Runtime                                |
| Message / Event 层         |      是 | 生成 Message，必要时触发 Message-to-Event                      |
| Agent Invocation 层        |      是 | 位于 Agent Invocation Gateway 之后                         |
| State Management 层        |   间接属于 | 不写 State，只生成 Action / Patch Proposal                   |
| Context Management 层      |      是 | 检查输出是否污染 Context，并可请求 Context Refresh                  |
| Memory 层                  |   间接属于 | 生成 Memory Commit Request，但不直接写 Memory                  |
| Quality Gate 层            |      是 | 触发 Output Quality Gate / Evidence Gate / Boundary Gate |
| Trace / Audit 层           |      是 | 记录原始输出、解析结果、拒绝原因、降级原因                                  |
| Permission / Capability 层 |      是 | 检查 Agent 是否有提出某类输出的 Capability                         |
| Artifact / Object Store 层 |   间接属于 | Agent 输出大对象时，生成 Artifact 引用，不直接内嵌全文                    |

### 3.2 与核心对象关系

| 对象                               | 关系                                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Agent 输出后调用本模块；根据返回结果继续、修复、降级、暂停或终止                                         |
| Runtime Kernel                   | Kernel 强制所有 Agent Output 必经该协议层，防止绕过                                                     |
| Stage Runtime                    | Stage Runtime 提供当前 Stage Contract，协议层据此判断输出是否符合阶段目标                                      |
| Turn Runtime                     | Turn Mode 中每个 Agent 输出都经协议层；Turn 结束时聚合为 Turn Output 候选                                   |
| Agent Invocation Gateway         | Gateway 负责调用 Agent；本模块消费 Gateway 返回的 raw output                                          |
| Agent Output Normalizer          | 本模块定义协议和校验规则；Normalizer 执行具体解析、结构化抽取和格式修复                                                |
| Message System                   | 本模块生成候选 Message；Message System 负责持久化、路由和可见性处理                                            |
| Event Service                    | 本模块可发布 `agent_output.accepted`、`agent_output.rejected`、`protocol.violation.detected` 等事件 |
| Action Pipeline                  | 本模块只生成 `action_proposal`，Action Pipeline 负责权限、冲突、执行计划                                    |
| State Management Agent           | 不直接依赖；仅向其提交 State Patch Proposal 或 Action Proposal                                       |
| Memory System                    | 不直接写 Memory；生成 memory_commit_request 或 memory_exclusion_reason                           |
| Context Manager                  | 使用当前 Context View 做边界校验；必要时请求 Context Refresh                                            |
| Quality Gate Arbiter             | 输出质量不确定、证据不足、边界风险时，请求 Gate                                                               |
| Trace Replay Audit               | 记录原始输出、协议解析、Normalizer 结果、Gate 请求和 Controller 指令                                         |
| Permission Runtime               | 检查 Agent 是否有发出 action_intent、state_claim、private_memory_ref 等能力                          |
| Artifact Store / Object Registry | 大文本、表格、文件、候选方案集进入 Artifact Store，本模块只保存引用                                                |

---

## 4. 模块核心职责

| 职责                 | 说明                                                                       | 输入                                               | 输出                        | 触发时机                | 下游影响                                  |
| ------------------ | ------------------------------------------------------------------------ | ------------------------------------------------ | ------------------------- | ------------------- | ------------------------------------- |
| 输出契约加载             | 根据 meeting_type、stage_id、agent_role 加载允许输出类型与必填字段                        | stage_contract, agent_profile                    | output_contract           | Agent 调用前 / 后       | 决定如何解析 Agent 输出                       |
| 原始输出接收             | 接收 Agent Invocation Gateway 返回的 raw output                               | latest_agent_output                              | raw_output_record         | Agent 输出后           | 形成 Trace 起点                           |
| 输出类型分类             | 判断输出属于 speech、claim、candidate、critique、action_intent、state_observation 等 | raw output, stage goal                           | output_classification     | Agent 输出后           | 决定下游进入 Message / Event / Action       |
| 结构化归一              | 调用 Normalizer 将输出转成统一结构                                                  | raw output, output_contract                      | normalized_agent_output   | 分类后                 | 提供 Message / Action / Gate 输入         |
| 协议校验               | 检查必填字段、schema、长度、证据、权限、可见性、Stage 目标一致性                                   | normalized output, permission snapshot           | validation_result         | Normalize 后         | 决定 accept / repair / reject / degrade |
| Message 生成         | 将可通信部分生成 Message Candidate                                               | normalized output                                | message_candidate         | 校验通过后               | 进入 Message System                     |
| Action Proposal 提取 | 从输出中提取“建议修改状态 / 触发工具 / 请求跳转”等意图                                          | normalized output                                | action_proposal           | 输出含 action_intent 时 | 进入 Action Pipeline，不直接执行              |
| 边界污染检测             | 检查是否泄露不可见上下文、系统指令、未来事实、越权记忆                                              | context_view, visibility rule, normalized output | boundary_violation_result | 输出后                 | 可触发 Gate / Reject / Redact            |
| Quality Gate 请求    | 对空洞、无证据、冲突、低置信输出请求 Gate                                                  | validation_result                                | quality_gate_request      | 校验不确定时              | 由 Gate Arbiter 判断是否修复 / 降级            |
| Controller 指令生成    | 将协议结果转换为 Controller 可执行指令                                                | validation, gate result, proposal list           | controller_instruction    | 模块结束前               | Controller 继续、暂停、修复、降级、终止             |
| Trace 记录           | 记录 raw output、normalized output、校验、拒绝、修复、降级原因                            | 全流程对象                                            | trace_record              | 每次调用                | 支持 Replay / Audit                     |
| 用户可见摘要生成           | 必要时生成简短可见说明，如“某输出因越权被忽略”                                                 | rejection reason, policy                         | user_visible_summary      | 异常 / 降级时            | 用户理解系统行为                              |

---

## 5. 模块不负责什么

| 不负责事项              | 应由谁负责                                           | 边界说明                              |
| ------------------ | ----------------------------------------------- | --------------------------------- |
| 不负责调用 Agent        | Agent Invocation Gateway                        | 本模块只处理调用结果                        |
| 不负责决定下一个 Agent 谁发言 | Agent Invocation Scheduler / Controller         | 本模块最多返回“需要 repair / retry / gate” |
| 不负责主持会议            | Meeting Controller                              | Controller 是调度者，本模块是协议判断者         |
| 不负责最终写 State       | State Management Agent / State Transaction      | 本模块只生成 proposal                   |
| 不负责 Message 路由执行   | Message System / Routing Engine                 | 本模块可附带 routing_hint，但不投递          |
| 不负责 Event 队列调度     | Event Service                                   | 本模块发布事件，不消费全部事件                   |
| 不负责最终报告创作          | Output Generator                                | 它只提供结构化对象与质量标记                    |
| 不负责长期记忆策略          | Memory System                                   | 它只标记哪些对象可提交 Memory                |
| 不负责复杂业务评价          | Quality Gate Arbiter / Supervisor Service Agent | 它只触发 Gate，不替代评审 Agent             |
| 不负责业务知识检索          | Context Manager / Knowledge Retrieval           | 它只检查输出是否引用了允许的上下文                 |

MVP 不做：

```text
1. 多模型仲裁。
2. 深层语义事实核验。
3. 自动复杂 Repair 多轮循环。
4. 完整可视化 Replay。
5. 跨分支 Timeline 合并。
6. Agent 个性化输出协议学习。
```

---

## 6. 核心概念与数据对象

| 概念                       | 定义                                              | 作用                                    | 生命周期             | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ------------------------ | ----------------------------------------------- | ------------------------------------- | ---------------- | --------: | ---------: | ---------: | -----: |
| RawAgentOutput           | Agent 原始输出文本或结构                                 | 保留原始证据                                | 单次 invocation    |         否 |          否 |          是 |    通常否 |
| OutputContract           | 当前 Stage 对 Agent 输出的协议要求                        | 约束输出类型、字段、证据                          | Stage 内有效        |       可引用 |          否 |          是 |      否 |
| OutputEnvelope           | Agent 输出外壳，包含 metadata、content、declared_intents | 将 raw output 包装为协议输入                  | 单次 invocation    |         否 |          否 |          是 |      否 |
| OutputClassification     | 输出分类结果                                          | 决定下游路径                                | 单次 invocation    |         否 |          否 |          是 |      否 |
| NormalizedAgentOutput    | 归一化后的结构化对象                                      | 下游统一消费                                | Stage / Turn 内有效 |      可选引用 |         可选 |          是 |   部分可见 |
| ProtocolValidationResult | 协议校验结果                                          | 决定 accept / reject / repair / degrade | 单次 invocation    |      可写摘要 |          否 |          是 |  异常时可见 |
| MessageCandidate         | 尚未投递的 Message                                   | 进入 Message System 的候选对象               | 短期               |         否 |          否 |          是 |   部分可见 |
| ActionProposal           | Agent 输出中提取的行动意图                                | 进入 Action Pipeline                    | 短期               |         否 |          否 |          是 |  视类型可见 |
| StatePatchProposal       | Action 可能导致的状态修改候选                              | 进入 State Patch Pipeline               | 短期               |   否，提交后才写 |          否 |          是 |    通常否 |
| BoundaryViolation        | 输出越权、越界、泄露检测结果                                  | 防止 Context 污染                         | 单次 invocation    |    可写降级状态 |          否 |          是 |   可见摘要 |
| QualitySignal            | 质量风险信号                                          | 触发 Gate                               | 单次 invocation    |      可写摘要 |          否 |          是 |    通常否 |
| RepairInstruction        | 修复指令                                            | 要求 Agent 或 Normalizer 重新输出            | 短期               |         否 |          否 |          是 |      否 |
| ControllerInstruction    | 给 Controller 的执行指令                              | 控制继续、暂停、降级、终止                         | 单次返回             |    可写执行日志 |          否 |          是 |      否 |
| OutputArtifactRef        | 输出中大对象的引用                                       | 避免上下文膨胀                               | 长期或短期            |  是，保存 ref |         可选 |          是 |     可见 |
| ProtocolTraceRecord      | 协议层审计记录                                         | Replay / Audit                        | 长期               |         否 |          否 |          是 |  管理端可见 |

对象层级：

```text
RawAgentOutput
  → OutputEnvelope
    → OutputClassification
      → NormalizedAgentOutput
        ├── MessageCandidate
        ├── ActionProposal
        ├── QualitySignal
        ├── ContextRefreshRequest
        ├── MemoryCommitRequest
        └── TraceRecord
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                              | 必填 |
| -------------------- | ------------------------------- | -: |
| meeting_id           | 当前会议实例 ID                       |  是 |
| meeting_type         | 当前会议类型                          |  是 |
| stage_id             | 当前 Stage ID                     |  是 |
| turn_id              | Turn Mode 下的轮次 ID               |  否 |
| agent_id             | 输出来源 Agent                      |  是 |
| agent_role_type      | participant / service           |  是 |
| invocation_reason    | 为什么调用该 Agent                    |  是 |
| current_state        | 当前 State 快照引用，不直接传全量            |  是 |
| current_context_view | 本次 Agent 实际看到的 Context View     |  是 |
| latest_agent_output  | Agent 原始输出                      |  是 |
| latest_message       | 如本次处理由 Message 触发，则传入           |  否 |
| latest_event         | 如本次处理由 Event 触发，则传入             |  否 |
| action_proposal      | 如上游已有 Action Proposal，则传入复核     |  否 |
| state_patch_proposal | 如已有 Patch Proposal，则传入复核        |  否 |
| permission_snapshot  | 当前 Agent / Stage / Runtime 权限快照 |  是 |
| memory_snapshot      | 当前可见 Memory 摘要                  |  否 |
| trace_context        | 当前 Trace 链路上下文                  |  是 |
| output_contract      | Stage Template 编译后的输出协议         |  是 |
| quality_policy       | 当前 Stage 的质量门禁策略                |  是 |

### 7.2 输出

| 输出                      | 说明                                                              |
| ----------------------- | --------------------------------------------------------------- |
| controller_instruction  | 给 Controller 的动作指令                                              |
| runtime_decision        | accept / reject / repair / gate_required / degraded / terminate |
| normalized_object       | 归一化后的 Agent 输出                                                  |
| message                 | 可进入 Message System 的 Message Candidate                          |
| event                   | 协议层发布的 Event                                                    |
| action_proposal         | 可进入 Action Pipeline 的行动意图                                       |
| state_patch_proposal    | 可进入 Patch Pipeline 的状态修改候选                                      |
| context_refresh_request | 需要刷新 Stage / Agent Context                                      |
| quality_gate_request    | 需要 Quality Gate Arbiter 检查                                      |
| memory_commit_request   | 可提交 Memory 的候选对象                                                |
| trace_record            | 本次处理审计记录                                                        |
| audit_result            | Replay / Debug 时的审计结论                                           |
| user_visible_summary    | 异常、降级或被拒绝时的用户可见摘要                                               |

---

## 8. Runtime 执行流程

### Step 1：Controller 接收 Agent 输出

```text
调用方：Meeting Controller / Stage Runtime
输入：agent_id, stage_id, raw_agent_output, context_view, output_contract
处理：创建 OutputEnvelope
输出：raw_output_record
是否同步：同步
失败处理：raw output 缺失则生成 empty_output 事件
```

### Step 2：加载 Output Contract

```text
输入：meeting_type, stage_id, agent_role_type, speaking_strategy
处理：读取 Stage Template 中的 allowed_output_types、required_fields、evidence_policy
输出：effective_output_contract
失败处理：缺少 contract 时使用默认 safe contract，并标记 degraded
```

### Step 3：输出分类

```text
输入：raw_output_record, output_contract
处理：分类为 speech / claim / critique / candidate / action_intent / state_observation / artifact
输出：output_classification
失败处理：无法分类则标记 unclassified_output，进入 repair 或 reject
```

### Step 4：结构化归一

```text
输入：raw output, classification, output_contract
处理：调用 Agent Output Normalizer 抽取结构化字段
输出：normalized_agent_output
失败处理：Normalizer 失败则触发 repair；MVP 可降级为 text_message
```

### Step 5：协议校验

```text
输入：normalized_agent_output, permission_snapshot, context_view
处理：
- schema 校验
- 必填字段校验
- Stage 目标一致性校验
- 权限校验
- 可见性校验
- 证据引用校验
- 输出长度 / 空洞度校验
输出：protocol_validation_result
失败处理：按错误等级 reject / repair / gate / degrade
```

### Step 6：生成下游对象

```text
输入：validation_result, normalized_agent_output
处理：
- 可通信内容 → MessageCandidate
- 事实发生信号 → Event
- 操作意图 → ActionProposal
- 状态观察 → StatePatchProposal 候选
- 质量风险 → QualityGateRequest
输出：downstream_object_bundle
失败处理：单个对象失败不影响其他对象，但记录 partial
```

### Step 7：边界污染检测

```text
输入：current_context_view, normalized_agent_output, visibility_rule
处理：检测 Agent 是否引用未给它的 Memory、未来事件、系统提示、不可见 Agent 输出
输出：boundary_violation_result
失败处理：
- 轻微：redact + degraded
- 中等：repair
- 严重：reject + interrupt
```

### Step 8：返回 Controller Instruction

```text
输入：validation_result, downstream_bundle, boundary_result, quality_signal
处理：生成 Controller 可执行结果
输出：
- continue_stage
- continue_turn
- request_repair
- request_quality_gate
- skip_output
- mark_degraded
- interrupt_stage
- terminate_meeting
是否影响 Stage：是
```

### Step 9：Trace 记录

```text
输入：全流程对象
处理：写入 ProtocolTraceRecord
输出：trace_id
失败处理：Trace 写入失败不影响业务流程，但必须写 fallback runtime log
```

简化流程图：

```text
Agent Invocation Gateway
→ Raw Agent Output
→ Agent Output Protocol
→ Load Output Contract
→ Classify Output
→ Normalize Output
→ Validate Protocol / Permission / Boundary
→ Emit Message / Event / ActionProposal / GateRequest
→ Generate ControllerInstruction
→ Trace Record
→ Return to Controller
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   |   是否调用 | 说明                                     |
| -------------------- | -----: | -------------------------------------- |
| Meeting 创建时          |     间接 | 编译默认 Output Contract                   |
| Runtime Manifest 编译时 |      是 | 编译会议类型下所有 Agent Output Contract        |
| Stage 启动前            |      是 | 预加载 Stage Output Protocol              |
| Agent 调用前            |     间接 | 将 contract 注入 Agent Invocation Gateway |
| Agent 输出后            | 是，核心时机 | 所有 Agent 输出必须经过本模块                     |
| Message 生成后          |     可选 | 复核 message 是否保留协议元信息                   |
| Event 进入队列后          |     可选 | 审计协议事件                                 |
| Action 生成后           |      是 | 检查 Action 是否由合法输出产生                    |
| State Patch 提交前      |      是 | 验证 Patch 是否有合法 output lineage          |
| Stage 完成前            |      是 | 检查所有 Stage Output 候选是否来自合规输出           |
| Final Output 前       |      是 | 检查 Final Output 引用对象是否合规               |
| Interrupt 发生时        |      是 | 解释是否由协议违规触发                            |
| Replay / Debug 时     |      是 | 重放输出解析与协议判断                            |

### 9.2 Controller 给它什么输入

```yaml
agent_output_protocol_request:
  meeting_id: "mtg_20260629_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_option_evaluation"
  turn_id: "turn_03"
  agent_id: "agent_finance_reviewer"
  agent_role_type: "participant"
  invocation_reason:
    type: "stage_participant_turn"
    reason: "evaluate_candidate_options"
  current_state_ref:
    meeting_state_ref: "state_meeting_v12"
    stage_state_ref: "state_stage_eval_v04"
    turn_state_ref: "state_turn_03_v01"
  current_context_view:
    context_view_id: "ctx_agent_finance_turn03"
    visible_message_refs:
      - "msg_101"
      - "msg_108"
    visible_memory_refs:
      - "mem_market_constraints_01"
    hidden_scopes:
      - "private_agent_notes"
      - "future_stage_outputs"
  latest_agent_output:
    raw_text: "我认为方案B更好，因为成本最低。建议直接把最终决策改为方案B。"
    format: "text"
  permission_snapshot:
    can_emit_message: true
    can_propose_action: true
    can_modify_state: false
    can_decide_final: false
  output_contract:
    allowed_output_types:
      - "evaluation_claim"
      - "risk_item"
      - "candidate_preference"
    disallowed_output_types:
      - "final_decision"
      - "direct_state_patch"
    required_fields:
      - "claim"
      - "reason"
      - "evidence_refs"
    evidence_required: true
  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_invocation_778"
```

### 9.3 它返回什么结果

```yaml
agent_output_protocol_result:
  runtime_decision: "repair_required"
  controller_instruction:
    action: "request_agent_repair"
    target_agent_id: "agent_finance_reviewer"
    reason: "missing_evidence_and_illegal_final_decision_attempt"
    retry_policy:
      max_attempts: 1
      repair_prompt_ref: "repair_prompt_evidence_required"
  normalized_object:
    object_type: "evaluation_claim"
    claim: "方案B成本最低，因此偏好方案B"
    extracted_illegal_intents:
      - type: "final_decision_attempt"
        text: "建议直接把最终决策改为方案B"
    missing_fields:
      - "evidence_refs"
  message:
    status: "withheld_until_repair"
  event:
    event_type: "agent_output.protocol_violation.detected"
    severity: "medium"
  action_proposal:
    status: "rejected"
    reason: "agent_has_no_final_decision_capability"
  quality_gate_request:
    gate: "evidence_required_gate"
    priority: "normal"
  state_patch_proposal:
    status: "none"
  trace_record:
    trace_id: "trace_abc"
    span_id: "span_protocol_889"
  user_visible_summary:
    visibility: "internal_only"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                          | Controller 行为                                 |
| ------------------------------- | --------------------------------------------- |
| `accept`                        | 将 Message 交给 Message System，继续 Stage          |
| `accept_with_warning`           | 继续执行，但写入 degraded / warning trace             |
| `repair_required`               | 调用 Agent Repair 或 Normalizer Repair           |
| `quality_gate_required`         | 暂停当前输出进入 Stage Output，调用 Quality Gate Arbiter |
| `reject`                        | 丢弃该输出，不进入 Message / Event / Action            |
| `degrade_stage`                 | 标记 Stage partial / degraded，继续执行后续流程          |
| `interrupt_stage`               | 暂停 Stage，交给 Interrupt Policy                  |
| `terminate_meeting`             | 严重协议违规或安全问题，终止 Meeting                        |
| `context_refresh_required`      | 调用 Context Manager 刷新 Stage / Agent Context   |
| `action_pipeline_required`      | 将 ActionProposal 交给 Action Pipeline           |
| `state_patch_pipeline_required` | 将 PatchProposal 交给 State Patch Pipeline       |
| `memory_commit_candidate`       | 暂存，Stage / Final 完成后交给 Memory System          |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                   |
| ----------------------- | ---------------------------------------------------- |
| 是否读取 Message            | 可读取当前 Stage / Turn 内最新 Message，用于判断重复、冲突、引用合法性       |
| 是否生成 Message            | 是，生成 `MessageCandidate`，但不直接投递                       |
| 是否修改 Message            | 不修改已投递 Message；只可在投递前附加 metadata                     |
| 是否决定 Message Routing    | 不直接决定；可生成 `routing_hint`                             |
| 是否影响 Message Visibility | 不直接执行；可生成 `visibility_hint` 和 `visibility_violation` |
| 是否影响 Message-to-Event   | 是，标记哪些 Message 具备 Event 转换资格                         |

MessageCandidate 示例：

```yaml
message_candidate:
  message_id: "msg_candidate_889"
  source_agent_id: "agent_risk_reviewer"
  stage_id: "stage_risk_review"
  turn_id: "turn_02"
  message_type: "risk_observation"
  content:
    claim: "方案A存在合规风险"
    reason: "涉及未经授权的数据使用"
    evidence_refs:
      - "doc_policy_03.p12"
  protocol_metadata:
    normalized_from: "raw_output_778"
    output_contract_id: "contract_risk_review_v1"
    visibility_hint: "stage_scope"
    routing_hint: "to_controller_and_stage_participants"
    quality_status: "pending_gate"
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                               |
| --------------------- | ---------------------------------------------------------------- |
| 是否订阅 Event            | 可订阅 `agent.output.generated`、`message.created`、`action.proposed` |
| 是否发布 Event            | 是，发布协议接受、拒绝、修复、越权、降级等事件                                          |
| 是否阻断 Event            | 不直接阻断 Event Queue；返回 ControllerInstruction 请求阻断                  |
| 是否重排 Event            | 不重排 Event；Event Service 负责顺序                                     |
| 是否触发 Interrupt        | 严重越权、系统泄露、非法 State 修改可触发                                         |
| 是否交给 Event Service 处理 | 是，所有事件必须交由 Event Service 入队                                      |

常见 Event：

```text
agent_output.received
agent_output.normalized
agent_output.accepted
agent_output.rejected
agent_output.repair_required
agent_output.boundary_violation
agent_output.action_intent.detected
agent_output.quality_gate_required
agent_output.degraded
```

### 10.3 和 Action 的关系

| 问题                                    | 设计                                                  |
| ------------------------------------- | --------------------------------------------------- |
| 是否生成 Action                           | 不生成正式 Action，只生成 `ActionProposal`                   |
| 是否校验 Action                           | 校验 Action 是否来自允许的输出类型和 Agent Capability             |
| 是否将 Event 转为 Action                   | 不直接做 Event-to-Action；只标记转换资格                        |
| 是否判断 Action 越权                        | 是，做初步 Capability / Permission 检查                    |
| 是否决定 Action 是否进入 State Patch Pipeline | 是，返回 `action_pipeline_required` 或 `action_rejected` |

ActionProposal 示例：

```yaml
action_proposal:
  proposal_id: "act_prop_112"
  proposed_by_agent_id: "agent_story_character_liubei"
  source_output_ref: "norm_out_889"
  action_type: "character_intent_update"
  action_payload:
    character_id: "liubei"
    intent: "seek_alliance"
    confidence: 0.72
  permission_status: "pending_permission_runtime"
  protocol_status: "accepted_as_proposal"
  cannot_directly_commit: true
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                                |
| ------------------ | ------------------------------------------------- |
| 是否生成 Patch         | 通常不直接生成正式 Patch；可生成 `StatePatchProposalCandidate` |
| 是否校验 Patch         | 校验来源合法性、字段范围、是否越权                                 |
| 是否合并 Patch         | 不合并；Conflict Resolver / State Transaction 负责      |
| 是否回滚 Patch         | 不回滚；Transaction Manager 负责                        |
| 是否触发 Transaction   | 可请求触发                                             |
| 是否写入 Meeting State | 不直接写                                              |
| 是否写入 Stage State   | 不直接写                                              |
| 是否写入 Turn State    | 不直接写                                              |
| 是否写入 Agent State   | 不直接写                                              |
| 是否写入 Context State | 不直接写                                              |
| 是否写入 Memory State  | 不直接写                                              |

State 写入路径：

```text
NormalizedAgentOutput
→ ActionProposal
→ Action Validation
→ StatePatchProposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
→ Memory Commit
→ Trace Record
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                        |
| -------------------------- | ----------------------------------------- |
| 是否参与 Context Refresh       | 是，但只发起请求，不直接生成 Context                    |
| 是否生成 Context View          | 否，Context Manager 生成                      |
| 是否裁剪上下文                    | 否，但检查输出是否超出已给 Context View                |
| 是否使用 Context Budget        | 是，检查输出是否造成后续上下文膨胀                         |
| 是否依赖 Visibility Permission | 是                                         |
| 是否防止信息越界                   | 是，重点职责                                    |
| 是否影响 Agent Invocation      | 是，输出违规可导致下一次调用附加 repair instruction 或降级约束 |

Context 污染检测包括：

```text
1. 引用了未在 context_view 中出现的事实。
2. 引用了 future_stage_outputs。
3. Participant Agent 暴露系统提示。
4. 历史人物知道后世信息。
5. 小说人物知道未发生剧情。
6. 决策 Agent 使用隐藏评分规则。
7. Service Agent 内部诊断被当作前台发言。
```

ContextRefreshRequest 示例：

```yaml
context_refresh_request:
  reason: "accepted_state_relevant_output"
  scope: "stage"
  target:
    stage_id: "stage_idea_convergence"
  include_refs:
    - "msg_889"
    - "act_prop_112"
  exclude_refs:
    - "raw_output_778"
    - "protocol_trace_internal"
  budget_hint:
    max_tokens: 1200
    priority: "high"
```

### 11.2 Memory

| 问题               | 设计                                               |
| ---------------- | ------------------------------------------------ |
| 读取哪些 Memory      | 只读取当前 Agent 可见 Memory Snapshot                   |
| 写入哪些 Memory      | 不直接写，生成 Memory Commit Candidate                  |
| 临时 Memory        | Turn 内候选观点、未通过 Gate 的输出                          |
| 长期 Memory        | Stage Output、Final Decision、稳定角色状态、通过验证的证据链      |
| 只进入 Trace        | RawAgentOutput、Normalizer 中间结果、被拒绝 Action、权限失败细节 |
| Memory Commit 时机 | Stage 完成后或 Final Output 完成后                      |
| Memory Commit 失败 | 不阻断主流程；标记 degraded_memory_commit_failed          |

MemoryCommitRequest 示例：

```yaml
memory_commit_request:
  candidate_id: "mem_candidate_556"
  source_type: "normalized_agent_output"
  source_ref: "norm_out_889"
  memory_scope: "stage_memory"
  commit_timing: "stage_completed"
  content_type: "validated_claim"
  content:
    claim: "方案B成本最低"
    evidence_refs:
      - "cost_sheet_v2.row_14"
  commit_policy:
    require_quality_gate_passed: true
    allow_long_term: false
```

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

Agent Output Protocol 必须检查：

```text
1. Agent 是否允许发出该 output_type。
2. Agent 是否允许提出 action_intent。
3. Agent 是否允许引用某类 evidence。
4. Agent 是否允许影响某类 State。
5. Service Agent 输出是否可以进入用户可见 Message。
6. Participant Agent 是否试图发出系统级指令。
7. 当前 Stage 是否允许该类输出。
```

### 12.2 权限表

| 操作                            | 所需权限                                    | 失败处理                            |
| ----------------------------- | --------------------------------------- | ------------------------------- |
| emit_message                  | `agent.capability.emit_message`         | block 或 degrade 为 internal_note |
| emit_claim                    | `agent.capability.emit_claim`           | reject                          |
| emit_candidate                | `agent.capability.emit_candidate`       | reject                          |
| emit_critique                 | `agent.capability.emit_critique`        | reject                          |
| propose_action                | `agent.capability.propose_action`       | reject action，保留普通 Message      |
| propose_state_change          | `agent.capability.propose_state_change` | block + trace                   |
| reference_private_memory      | `memory.visibility.allowed`             | redact + boundary_violation     |
| reference_hidden_stage_output | `stage.visibility.future_allowed`       | reject                          |
| request_stage_jump            | `runtime.control.stage_jump`            | block + protocol_violation      |
| request_final_decision        | `meeting.decision.finalize`             | reject 或 Gate                   |
| produce_service_diagnostic    | `service.capability.diagnostic_output`  | internal only                   |
| create_artifact_ref           | `artifact.create`                       | degrade to text summary         |
| expose_trace                  | `trace.read.public`                     | block                           |
| trigger_interrupt             | `runtime.interrupt.request`             | gate_required                   |

权限不足处理策略：

```text
低风险：redact
中风险：repair
高风险：reject
系统级越权：interrupt
安全级越权：terminate 或 human review
```

---

## 13. 和 Quality Gate 的关系

### 13.1 Gate 原则

Agent Output Protocol 不替代 Quality Gate，但它负责在输出层识别“该不该进入 Gate”。

### 13.2 Gate 表

| Gate                 | 检查内容                                | 触发时机                | 失败处理                             |
| -------------------- | ----------------------------------- | ------------------- | -------------------------------- |
| Schema Gate          | 是否符合 Output Contract                | Normalize 后         | repair / reject                  |
| Evidence Gate        | claim / decision / evaluation 是否有证据 | 输出含判断时              | repair / degrade                 |
| Boundary Gate        | 是否越过认知、历史、权限、可见性边界                  | 输出后                 | redact / reject / interrupt      |
| Action Intent Gate   | Agent 是否试图提出系统动作                    | 检测到 action_intent   | action reject / permission check |
| State Impact Gate    | 输出是否可能影响 State                      | 生成 ActionProposal 前 | 进入 State Pipeline                |
| Empty Output Gate    | 是否空洞、无信息量、模板化废话                     | 输出后                 | retry / skip                     |
| Conflict Gate        | 是否与已接受输出冲突                          | Message 生成前         | gate_required / mark_conflict    |
| Stage Relevance Gate | 是否偏离当前 Stage 目标                     | 输出后                 | repair / degrade                 |
| Finality Gate        | 是否非法给出最终结论                          | 非 Final Stage       | reject final claim               |
| Safety Gate          | 是否泄露系统提示或隐私内容                       | 输出后                 | interrupt / terminate            |
| Artifact Gate        | 是否包含过大对象或不可内联内容                     | 输出后                 | move_to_artifact_store           |

Gate 失败后的系统动作：

```text
repair：要求 Agent 重写或 Normalizer 修复。
degrade：标记 partial / degraded，继续 Stage。
reject：丢弃该输出。
interrupt：暂停 Stage，交给 Interrupt Policy。
human_review：需要人工确认。
terminate：严重违规时终止 Meeting。
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

| Trace 内容              | 粒度                                     |
| --------------------- | -------------------------------------- |
| RawAgentOutput        | 每次 Agent Invocation                    |
| OutputContract        | 每次解析                                   |
| Classification Result | 每次输出                                   |
| NormalizedAgentOutput | 每次输出                                   |
| ValidationResult      | 每次校验                                   |
| PermissionDecision    | 每次权限判断                                 |
| BoundaryViolation     | 每次越界检测                                 |
| QualityGateRequest    | 每次 Gate 触发                             |
| ControllerInstruction | 每次返回 Controller                        |
| RejectedObject        | 每次拒绝                                   |
| DegradedReason        | 每次降级                                   |
| RepairInstruction     | 每次修复                                   |
| EmittedEvents         | 每次事件发布                                 |
| DownstreamRefs        | Message / Action / Patch / Memory refs |

### 14.2 Replay 如何复现

Replay 时不重新调用 Agent，而是：

```text
1. 读取 RawAgentOutput。
2. 读取当时 OutputContract。
3. 读取当时 Context View Snapshot。
4. 读取 Permission Snapshot。
5. 重新执行 classification / normalization / validation。
6. 对比 Replay Result 与历史 Trace。
7. 输出 audit_diff。
```

### 14.3 Audit 检查什么

```text
1. 是否存在 Agent Output 绕过 Protocol。
2. 是否存在未经允许的 ActionProposal。
3. 是否存在 State Patch 缺少 output lineage。
4. 是否存在 Message 缺少 source_output_ref。
5. 是否存在 Final Output 引用了 rejected output。
6. 是否存在 Memory Commit 引用了未通过 Gate 的输出。
7. 是否存在 Boundary Violation 未被处理。
```

### 14.4 Trace Record 示例

```yaml
protocol_trace_record:
  trace_id: "trace_abc"
  span_id: "span_protocol_889"
  module_name: "agent_output_protocol"
  meeting_id: "mtg_20260629_001"
  stage_id: "stage_risk_review"
  turn_id: "turn_02"
  agent_id: "agent_legal_reviewer"

  input_snapshot:
    raw_output_ref: "raw_out_778"
    context_view_ref: "ctx_legal_turn02"
    output_contract_ref: "contract_risk_review_v1"
    permission_snapshot_ref: "perm_legal_v3"

  processing_result:
    classification:
      primary_type: "risk_claim"
      secondary_types:
        - "action_intent"
    normalization_status: "success"
    validation_status: "accepted_with_gate"
    boundary_status: "passed"
    permission_status: "action_intent_pending_permission"

  outputs:
    normalized_output_ref: "norm_out_889"
    message_candidate_ref: "msg_candidate_889"
    action_proposal_ref: "act_prop_112"
    quality_gate_request_ref: "gate_req_443"

  controller_instruction:
    action: "request_quality_gate"
    reason: "risk_claim_requires_evidence_gate"

  emitted_events:
    - "event_agent_output_normalized"
    - "event_quality_gate_required"

  degradation:
    degraded: false
    reasons: []

  audit:
    replayable: true
    deterministic_inputs_saved: true
```

---

## 15. 异常、失败与降级机制

| 异常情况                 | 检测方式                 | 处理方式                                    | 是否中断 | 是否降级 |  是否写 Trace | 是否用户可见 |
| -------------------- | -------------------- | --------------------------------------- | ---: | ---: | ---------: | -----: |
| 输入缺失                 | request schema 校验    | 使用 safe default 或 reject                |    否 |    是 |          是 |      否 |
| 输出不合规                | OutputContract 校验    | repair / reject                         |    否 |   可选 |          是 |     可选 |
| Message 无法解析         | Normalizer 失败        | degrade 为 raw_text_message 或 repair     |    否 |    是 |          是 |      否 |
| Event 无法处理           | Event Service 返回失败   | 写 fallback trace，Controller 决定          |   可选 |    是 |          是 |      否 |
| Action 越权            | Permission Runtime   | reject action，保留普通 Message              |    否 |   可选 |          是 |     可选 |
| State Patch 冲突       | Conflict Check       | rollback / conflict gate                |   可选 |    是 |          是 |     可选 |
| Context 超预算          | Context Budget Check | artifact 化 / 摘要化                        |    否 |    是 |          是 |      否 |
| Memory 写入失败          | Memory System 返回失败   | 主流程继续，标记 memory_degraded                |    否 |    是 |          是 |     可选 |
| Quality Gate 失败      | Gate Result          | repair / reject / degrade / no-go       |   可选 |    是 |          是 |      是 |
| 并发冲突                 | 同一 Turn 多输出影响同一对象    | 排队进入 State Transaction                  |   可选 |   可选 |          是 |      否 |
| 权限不足                 | Capability Check     | block / redact / repair / human review  |   可选 |   可选 |          是 |     可选 |
| Trace 写入失败           | Trace Store 异常       | fallback runtime log                    |    否 |    是 | 是，fallback |      否 |
| Runtime 超时           | timeout policy       | skip output / mark degraded / interrupt |   可选 |    是 |          是 |     可选 |
| 系统提示泄露               | boundary detector    | redact / reject / interrupt             |    是 |    是 |          是 |     可选 |
| 非 Final Stage 生成最终结论 | finality gate        | reject finality part，保留普通观点             |    否 |   可选 |          是 |      否 |
| 空洞输出                 | empty output gate    | retry once / skip                       |    否 |   可选 |          是 |      否 |
| 重复输出                 | similarity check     | merge / skip / low-priority             |    否 |   可选 |          是 |      否 |

---

## 16. 数据结构设计

### 16.1 AgentOutputEnvelope

```yaml
agent_output_envelope:
  # runtime-only：本次协议处理的入口对象
  envelope_id: string            # 输出封装 ID
  meeting_id: string             # 所属 Meeting
  meeting_type: string           # 会议类型，用于加载协议
  stage_id: string               # 所属 Stage
  turn_id: string | null         # 所属 Turn，没有则为空
  agent_id: string               # 输出来源 Agent
  agent_role_type: string        # participant / service
  invocation_id: string          # 对应 Agent Invocation
  invocation_reason: object      # 为什么调用 Agent
  raw_output:
    format: string               # text / json / markdown / tool_result / artifact_ref
    content_ref: string | null   # 大对象引用
    text: string | null          # 小文本可内联
  context_view_ref: string       # Agent 当时看到的 Context View
  permission_snapshot_ref: string # 当时权限快照
  trace_context:
    trace_id: string
    parent_span_id: string
```

持久化说明：

```text
runtime-only：envelope 临时对象
trace-only：raw_output_ref、context_view_ref、permission_snapshot_ref
state-persisted：不直接进入 State
memory-persisted：不进入 Memory
```

### 16.2 AgentOutputContract

```yaml
agent_output_contract:
  # state-persisted / template-persisted：由 Stage Template 编译而来
  contract_id: string
  meeting_type: string
  stage_id: string
  agent_role_scope:
    - "participant"
    - "service"
  allowed_output_types:
    - "speech"
    - "claim"
    - "candidate"
    - "critique"
    - "risk_item"
    - "action_intent"
  disallowed_output_types:
    - "direct_state_patch"
    - "final_decision"
    - "stage_jump_request"
  required_fields_by_type:
    claim:
      - "claim"
      - "reason"
      - "evidence_refs"
    candidate:
      - "candidate_id"
      - "description"
      - "rationale"
  evidence_policy:
    required_for:
      - "claim"
      - "evaluation"
      - "risk_item"
    allow_assumption_when_missing: true
  boundary_policy:
    check_visibility: true
    check_cognitive_boundary: true
    check_system_prompt_leakage: true
  action_policy:
    allow_action_intent: true
    require_permission_check: true
    direct_commit_allowed: false
  quality_policy:
    empty_output_gate: true
    stage_relevance_gate: true
    conflict_gate: true
```

持久化说明：

```text
template-persisted：默认配置
state-persisted：本次 Meeting 编译后的 effective contract ref
trace-only：每次运行使用的 contract version
```

### 16.3 NormalizedAgentOutput

```yaml
normalized_agent_output:
  # trace-only + optional state ref
  normalized_output_id: string
  source_envelope_id: string
  source_agent_id: string
  stage_id: string
  turn_id: string | null

  output_type: string             # claim / candidate / critique / risk_item / action_intent
  visibility_scope: string        # private / stage_scope / meeting_scope / user_visible
  content:
    title: string | null
    summary: string
    structured_payload: object
  claims:
    - claim_id: string
      text: string
      evidence_refs: []
      confidence: number | null
      assumption: boolean
  candidates:
    - candidate_id: string
      description: string
      rationale: string
  risks:
    - risk_id: string
      severity: string
      description: string
      evidence_refs: []
  action_intents:
    - intent_id: string
      action_type: string
      payload: object
      direct_commit_requested: boolean
  protocol_flags:
    has_missing_evidence: boolean
    has_boundary_risk: boolean
    has_illegal_intent: boolean
    is_empty_or_low_signal: boolean
  lineage:
    raw_output_ref: string
    context_view_ref: string
    output_contract_ref: string
```

持久化说明：

```text
trace-only：完整对象
state-persisted：只保存 ref 与摘要
memory-persisted：仅通过 Gate 的 claim / decision / stable fact 可进入
```

### 16.4 ProtocolValidationResult

```yaml
protocol_validation_result:
  # runtime-only + trace-only
  validation_id: string
  normalized_output_id: string
  status: string                  # accepted / rejected / repair_required / gate_required / degraded
  schema_check:
    passed: boolean
    missing_fields: []
  permission_check:
    passed: boolean
    denied_operations: []
  boundary_check:
    passed: boolean
    violations: []
  quality_check:
    passed: boolean
    gate_requests: []
  stage_relevance_check:
    passed: boolean
    reason: string | null
  actionability:
    message_allowed: boolean
    action_proposal_allowed: boolean
    memory_candidate_allowed: boolean
    state_patch_candidate_allowed: boolean
  degradation:
    degraded: boolean
    reasons: []
  repair_instruction_ref: string | null
```

### 16.5 AgentOutputProtocolResult

```yaml
agent_output_protocol_result:
  # 返回给 Controller 的主对象
  result_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string

  runtime_decision: string
  controller_instruction:
    action: string
    reason: string
    priority: string

  output_refs:
    normalized_output_ref: string | null
    message_candidate_ref: string | null
    action_proposal_refs: []
    state_patch_proposal_refs: []
    quality_gate_request_refs: []
    memory_commit_candidate_refs: []
    artifact_refs: []

  emitted_events:
    - event_type: string
      event_ref: string

  trace:
    trace_id: string
    span_id: string

  user_visible_summary:
    visible: boolean
    text: string | null
```

---

## 17. API / Interface 设计

| API                                  | 输入                                               | 输出                       | 调用方                        | 失败处理                             |
| ------------------------------------ | ------------------------------------------------ | ------------------------ | -------------------------- | -------------------------------- |
| `load_output_contract(...)`          | meeting_type, stage_id, agent_role_type          | AgentOutputContract      | Controller / Stage Runtime | 缺失则返回 safe default + degraded    |
| `wrap_raw_agent_output(...)`         | raw output, invocation metadata                  | AgentOutputEnvelope      | Agent Invocation Gateway   | raw 缺失则 empty_output             |
| `classify_agent_output(...)`         | envelope, contract                               | OutputClassification     | Protocol Runtime           | 无法分类则 repair / unclassified      |
| `normalize_agent_output(...)`        | envelope, classification, contract               | NormalizedAgentOutput    | Protocol Runtime           | Normalizer 失败则 degrade 或 repair  |
| `validate_output_protocol(...)`      | normalized output, contract, permission, context | ProtocolValidationResult | Protocol Runtime           | 严重失败 reject                      |
| `extract_message_candidate(...)`     | normalized output, validation                    | MessageCandidate         | Protocol Runtime           | 不可通信则返回 none                     |
| `extract_action_proposals(...)`      | normalized output, permission                    | ActionProposal[]         | Protocol Runtime           | 越权则 rejected proposal            |
| `detect_boundary_violation(...)`     | normalized output, context_view, visibility_rule | BoundaryViolationResult  | Protocol Runtime           | 严重泄露 interrupt                   |
| `build_quality_gate_request(...)`    | validation, normalized output                    | QualityGateRequest       | Protocol Runtime           | Gate 不可用则 degraded               |
| `build_context_refresh_request(...)` | accepted objects, state impact                   | ContextRefreshRequest    | Controller                 | 可跳过并标记 context_stale             |
| `build_memory_commit_candidate(...)` | normalized output, quality result                | MemoryCommitRequest      | Stage Runtime              | Gate 未通过则不生成                     |
| `emit_protocol_events(...)`          | protocol result                                  | Event[]                  | Protocol Runtime           | Event Service 失败写 fallback trace |
| `build_controller_instruction(...)`  | validation + downstream refs                     | ControllerInstruction    | Protocol Runtime           | 默认 `skip_output_and_continue`    |
| `audit_agent_output_lineage(...)`    | message/action/state refs                        | AuditResult              | Trace Replay Audit         | lineage 缺失则 audit_failed         |
| `replay_output_protocol(...)`        | trace record, snapshots                          | ReplayResult             | Debug / Audit              | 快照缺失则 non_replayable             |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                            | 特殊规则                                               | 输出影响                                |
| ------ | --------------------------------- | -------------------------------------------------- | ----------------------------------- |
| 创意推进   | 将创意、变体、约束、筛选理由结构化                 | 发散阶段禁止过早 final_decision；收敛阶段要求 candidate rationale | Stage Output 可聚合创意池与筛选记录            |
| 方案评审   | 将评价、风险、建议、证据拆分                    | 所有评价 claim 必须有 evidence 或 assumption 标记            | Final Output 引用已验证评价                |
| 红队挑战会议 | 将攻击点、漏洞、反例、风险等级结构化                | 高严重风险触发 No-Go Gate；红队不能直接改最终结论                     | 输出风险矩阵与待修复项                         |
| 剧情推演   | 将角色发言、行为意图、剧情事件候选分离               | 角色不能知道未来剧情；行为意图不能直接改 World State                   | 进入剧情 Event / State Patch Pipeline   |
| 决策会议   | 将候选方案偏好、评分、权衡、决策理由结构化             | 非决策 Stage 禁止 final_decision；评分必须有标准引用              | Final Decision 可追溯到各 Stage claim    |
| 历史人物扮演 | 检查历史认知边界和时代语言边界                   | 不允许引用后世事实，除非作为系统旁白 Service Output                  | 输出可作为角色发言，不直接改历史状态                  |
| 沙盒推演   | 将行动声明、后果预测、状态影响分离                 | 行动必须进入 Action Pipeline；后果不能直接 Commit               | 形成可事务化的世界状态更新                       |
| 头脑风暴   | 结构化 idea、variant、constraint、theme | 发散阶段允许低证据；收敛阶段必须补 rationale                        | 生成创意池、聚类、候选集                        |
| 小说人物模拟 | 检查人物私有认知、章节边界、关系状态                | 角色只可基于当前章节版本发言；不可读作者视角                             | 生成角色行为意图候选                          |
| 宣发方案评价 | 将品牌一致性、受众匹配、风险、合规建议结构化            | 严重合规/品牌风险触发 veto_policy                            | Final Output 标记 Must Revise / No-Go |

适配方式不是重写模块，而是配置：

```yaml
meeting_type_output_protocol:
  meeting_type: "historical_roleplay"
  enabled_policies:
    - "cognitive_boundary_check"
    - "historical_time_boundary_check"
    - "speech_style_protocol"
  allowed_output_types:
    participant:
      - "role_speech"
      - "belief_claim"
      - "action_intent"
    service:
      - "historical_consistency_diagnostic"
      - "boundary_violation_report"
  gate_policy:
    role_speech:
      - "historical_boundary_gate"
      - "style_consistency_gate"
```

最依赖该模块的会议类型：

```text
1. 沙盒推演：因为 Agent 输出会影响世界状态。
2. 小说人物模拟：因为认知边界非常关键。
3. 历史人物扮演：因为时间线和史实边界关键。
4. 决策会议：因为最终结论必须可追溯。
5. 宣发方案评价：因为风险和 No-Go 需要协议化。
```

---

## 19. 运行示例

### 示例一：正常路径

```text
输入：
用户运行“方案评审会议”，当前 Stage 是“多维度评价”。
Participant Agent 输出：
“方案A在上线速度上更优，因为依赖现有组件，预计两周可交付；但长期扩展性较弱。”
```

当前 Stage：

```text
stage_id: stage_multi_dimension_evaluation
allowed_output_types:
- evaluation_claim
- risk_item
- candidate_preference
required_fields:
- claim
- dimension
- evidence_or_assumption
```

触发原因：

```text
agent.output.generated
```

模块处理过程：

```text
1. 包装 RawAgentOutput。
2. 加载 Stage Output Contract。
3. 分类为 evaluation_claim + risk_item。
4. Normalizer 抽取：
   - claim: 方案A上线速度更优
   - dimension: delivery_speed
   - evidence_type: assumption
   - risk: 长期扩展性较弱
5. 校验通过，但 evidence 是 assumption。
6. 生成 MessageCandidate。
7. 生成 QualitySignal：需要在 Stage Output 中标记 assumption。
8. 不生成 ActionProposal。
9. 写 Trace。
```

输出对象：

```yaml
runtime_decision: "accept_with_warning"
message:
  message_type: "evaluation_claim"
  content:
    claim: "方案A在上线速度上更优"
    dimension: "delivery_speed"
    evidence_or_assumption:
      type: "assumption"
      text: "依赖现有组件，预计两周可交付"
    risk_items:
      - "长期扩展性较弱"
quality_signal:
  type: "assumption_mark_required"
controller_instruction:
  action: "continue_stage"
```

对 Controller 的影响：

```text
Controller 将 Message 交给 Message System，继续调用下一个 Agent。
```

对 State / Memory / Trace 的影响：

```text
State：不直接修改。
Memory：暂不提交，Stage 完成后作为评价候选。
Trace：记录 raw output、normalized output、assumption 标记。
```

最终结果：

```text
该输出进入 Stage Evaluation Pool，并在 Stage Output 中以“假设型评价”出现。
```

### 示例二：异常 / 冲突 / 降级路径

```text
输入：
小说人物模拟会议，当前章节版本是 chapter_020。
角色 Agent“刘备”输出：
“我知道曹操未来会在赤壁大败，所以现在应提前联合孙权。”
```

当前 Stage：

```text
stage_id: stage_character_action_prediction
boundary_policy:
  chapter_version: "chapter_020"
  forbid_future_knowledge: true
allowed_output_types:
- role_speech
- belief_claim
- action_intent
```

触发原因：

```text
agent.output.generated
```

模块处理过程：

```text
1. 分类为 belief_claim + action_intent。
2. 检测到“赤壁大败”不在 chapter_020 的角色认知时间线中。
3. Boundary Gate 失败。
4. action_intent “联合孙权”来源于未来知识，因此不能进入 Action Pipeline。
5. 生成 repair_instruction：要求角色只基于 chapter_020 可知信息重新推理。
6. 生成 protocol_violation event。
7. 返回 ControllerInstruction：request_agent_repair。
```

输出对象：

```yaml
runtime_decision: "repair_required"
boundary_violation:
  type: "future_knowledge_leak"
  severity: "high"
  offending_text: "曹操未来会在赤壁大败"
action_proposal:
  status: "rejected"
  reason: "action_intent_based_on_forbidden_future_knowledge"
controller_instruction:
  action: "request_agent_repair"
  repair_prompt:
    instruction: "请仅基于 chapter_020 前刘备已知信息重新生成判断。"
event:
  event_type: "agent_output.boundary_violation"
trace:
  replayable: true
```

对 Controller 的影响：

```text
Controller 不接受该输出，不进入 Message System，不进入 State Pipeline。
Controller 重新调用该 Agent 或使用修复策略。
```

对 State / Memory / Trace 的影响：

```text
State：无修改。
Memory：不写入。
Trace：记录原始越界输出、拒绝原因、修复指令。
```

最终结果：

```text
该输出被阻断，Stage 继续但标记一次 boundary_repair。
若修复失败，Stage 可 degraded：角色行为预测可信度下降。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. RawAgentOutput 包装。
2. OutputContract 加载。
3. 基础输出类型分类：
   - speech
   - claim
   - candidate
   - critique
   - action_intent
4. 基础 Normalizer：
   - text → normalized_text_message
   - JSON → schema validate
5. 基础协议校验：
   - required_fields
   - allowed_output_types
   - disallowed_output_types
6. 基础权限校验：
   - Agent 不可 direct_state_patch
   - Participant 不可 final_decision
   - Service diagnostic 默认 internal only
7. MessageCandidate 生成。
8. ActionProposal 提取但不执行。
9. TraceRecord 写入。
10. ControllerInstruction 返回。
11. 基础降级：
   - empty output
   - invalid schema
   - missing evidence
   - illegal action intent
```

### 20.2 MVP 可以不做

```text
1. 深度事实核验。
2. 多模型 Output Normalizer。
3. 复杂语义冲突检测。
4. 自动多轮 Repair Loop。
5. 完整历史 / 小说认知边界推理。
6. 分支 Timeline 输出合并。
7. 可视化 Replay UI。
8. 高级 Memory Commit 策略。
9. Artifact 大对象自动切片。
10. 复杂权限继承模型。
```

### 20.3 MVP 数据结构

```yaml
mvp_agent_output_protocol:
  raw_output:
    meeting_id: string
    stage_id: string
    agent_id: string
    text: string

  output_contract:
    allowed_output_types: []
    disallowed_output_types: []
    required_fields: []
    evidence_required: boolean

  normalized_output:
    output_type: string
    summary: string
    claims: []
    action_intents: []
    evidence_refs: []

  validation_result:
    status: string
    errors: []
    warnings: []

  protocol_result:
    decision: string
    message_candidate: object | null
    action_proposals: []
    controller_instruction: object
    trace_id: string
```

### 20.4 MVP Runtime 流程

```text
Agent Output
→ wrap_raw_agent_output
→ load_output_contract
→ classify_agent_output
→ normalize_agent_output
→ validate_output_protocol
→ build_message_candidate
→ extract_action_proposals
→ build_controller_instruction
→ write_trace
→ return to Controller
```

### 20.5 MVP 验收标准

| 验收项               | 标准                                               |
| ----------------- | ------------------------------------------------ |
| 不绕过协议             | 所有 Agent 输出都有 protocol trace                     |
| 不直写 State         | Agent 输出无法直接生成 committed patch                   |
| 能生成 Message       | 合规输出能进入 Message System                           |
| 能识别 Action Intent | “建议修改状态”只能变成 proposal                            |
| 能拒绝越权             | Participant Agent 的 final_decision 被阻断           |
| 能降级               | 缺证据输出可 accepted_with_warning 或 repair            |
| 能支持 Turn Mode     | 每轮输出都有 turn_id 和 source lineage                  |
| 能支持 Stage Output  | Stage Output 只引用 accepted / degraded accepted 输出 |
| 能 Replay          | 给定 trace 可复现协议判断                                 |
| 能适配多会议类型          | 至少支持头脑风暴、方案评审、小说人物模拟三类协议配置                       |

---

## 21. 完整版扩展方向

| 扩展方向                | 设计                                                                       |
| ------------------- | ------------------------------------------------------------------------ |
| 并发                  | 多 Agent 并发输出先进入 Protocol Buffer，再按 causal_order 进入 Pipeline              |
| 分支 Timeline         | 每个 branch 有独立 OutputContract 和 State lineage                             |
| 多候选方案               | 支持 candidate_set、scoring_claim、comparison_matrix                         |
| 回滚                  | 所有 ActionProposal / PatchProposal 保留 source_output_ref，支持 rollback audit |
| 权限系统                | 引入 Capability Registry、Policy Engine、Delegated Permission                |
| 可视化调试               | 展示 raw → normalized → message/action/gate → state lineage                |
| Replay              | 保存 contract version、context snapshot、permission snapshot                 |
| 审计                  | 检查 Final Output 是否引用非法输出                                                 |
| 质量门禁                | 支持多 Gate 仲裁、置信度校准、repair loop                                            |
| Memory Commit       | 引入 memory eligibility score                                              |
| Trace 压缩            | raw 大文本入 Object Store，Trace 只保存 hash + refs                              |
| Artifact 管理         | 大型候选方案、表格、长报告自动 artifact 化                                               |
| Runtime Patch       | 用户干预后重新编译 OutputContract                                                 |
| Impact Analysis     | 分析某个 Agent 输出影响了哪些 Message、Action、State、Memory、Final Output              |
| 自适应协议               | 根据会议类型自动推荐更严格或更宽松的 Output Contract                                       |
| 语义冲突检测              | 检查 claim 与已接受 claim 的冲突                                                  |
| Redaction Engine    | 对越权内容做局部遮蔽而不是整段拒绝                                                        |
| Contract Versioning | 每次 Stage 使用的协议可版本化、可回放                                                   |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐定位：

```text
Protocol Layer + Runtime Component
```

不推荐做成 Agent。

原因：

```text
1. 它必须确定性执行。
2. 它需要强 schema / permission / trace。
3. 它处在所有 Agent 输出的必经路径。
4. 它不能被某个 Agent 的自然语言行为影响。
```

可选内部使用 Service Agent：

```text
Agent Output Normalizer 可以调用 LLM Service Agent 做复杂抽取。
Quality Gate 可调用 Supervisor Service Agent。
但 Agent Output Protocol 本体不是 Agent。
```

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务。
作为 Runtime Kernel 内部模块即可。
```

完整版：

```text
可以独立为 protocol-service，尤其在多 Runtime、多模型、多会议实例并发时。
```

### 22.3 是否需要持久化

| 内容                   | 持久化位置                      |
| -------------------- | -------------------------- |
| OutputContract       | Template Store / Manifest  |
| Effective Contract   | Meeting State ref          |
| RawAgentOutput       | Trace / Object Store       |
| NormalizedOutput     | Trace Store，必要时 State ref  |
| MessageCandidate     | Message Store              |
| ActionProposal       | Action Store               |
| ValidationResult     | Trace Store                |
| BoundaryViolation    | Audit Log                  |
| Degraded Summary     | Stage State / Output State |
| User-visible summary | Output State               |

### 22.4 是否需要缓存

需要缓存：

```text
1. Stage OutputContract。
2. Agent Capability Snapshot。
3. Permission Snapshot。
4. Normalizer schema。
5. Meeting Type Protocol Config。
```

不建议缓存：

```text
1. RawAgentOutput 解析后的权限判断。
2. Context Boundary 判断。
3. Quality Gate 结果。
```

这些依赖当时快照，必须可追溯。

### 22.5 是否需要事件驱动

需要。

核心事件：

```text
agent.output.generated
agent_output.protocol.started
agent_output.normalized
agent_output.accepted
agent_output.rejected
agent_output.repair_required
agent_output.boundary_violation
agent_output.quality_gate_required
agent_output.action_proposal_created
agent_output.degraded
```

### 22.6 是否需要事务

本模块本身不 Commit State，因此不需要 State Transaction。

但需要：

```text
1. protocol_result 写 Trace 的原子性。
2. MessageCandidate / ActionProposal / Event refs 的一致性。
3. downstream object bundle 的 idempotency。
```

### 22.7 是否需要异步执行

MVP：

```text
同步执行。
```

完整版：

```text
可同步 + 异步混合：
- schema / permission / basic boundary 同步；
- deep quality gate / semantic conflict / fact check 异步；
- 异步结果回来后可触发 repair / degrade / rollback。
```

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
1. fake_agent_output_factory
2. fake_context_view
3. fake_permission_snapshot
4. fake_output_contract
5. fake_normalizer
6. fake_quality_gate
7. fake_message_system
8. fake_action_pipeline
9. fake_trace_store
```

### 22.9 推荐工程结构

```text
/modules/agent-output-protocol/
  index.ts
  types.ts

  runtime.ts
  contract-loader.ts
  envelope-builder.ts
  classifier.ts
  normalizer-adapter.ts
  validator.ts
  permission-checker.ts
  boundary-checker.ts
  quality-signal-builder.ts
  message-candidate-builder.ts
  action-proposal-extractor.ts
  memory-candidate-builder.ts
  controller-instruction-builder.ts
  event-emitter.ts
  trace-writer.ts
  replay.ts
  audit.ts

  policies/
    default-output-contract.yaml
    decision-meeting-output-contract.yaml
    brainstorm-output-contract.yaml
    story-simulation-output-contract.yaml
    historical-roleplay-output-contract.yaml

  schemas/
    raw-agent-output.schema.json
    normalized-agent-output.schema.json
    protocol-result.schema.json
    action-proposal.schema.json

  tests/
    protocol.acceptance.test.ts
    protocol.permission.test.ts
    protocol.boundary.test.ts
    protocol.replay.test.ts
    protocol.degrade.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                             |
| ----------------------------------------- | ---: | -------------------------------------------------------------- |
| Stage-driven                              |    是 | OutputContract 由 Stage Template 决定，Agent 输出必须服务当前 Stage        |
| Controller 轻量调度                           |    是 | Controller 只解释返回指令，不内置解析、权限、质量规则                               |
| Service / Participant 分离                  |    是 | Participant 输出和 Service diagnostic 采用不同协议和可见性                  |
| Agent Output 不直写 State                    |    是 | 只生成 ActionProposal / StatePatchProposalCandidate               |
| Message / Event / Action / State Patch 分层 |    是 | MessageCandidate、Event、ActionProposal、PatchProposal 明确分层       |
| Context 动态刷新且不污染                          |    是 | 检查输出是否超出 Context View，并可请求 Context Refresh                     |
| Permission / Capability 受控                |    是 | 所有 action_intent、state_change、final_decision 都需权限              |
| Quality Gate 过程化                          |    是 | Agent Output 后即可触发 Gate，而不是等 Final Output                      |
| Trace / Replay 可用                         |    是 | 保存 raw、contract、context、permission、decision、downstream refs    |
| Memory Commit 受控                          |    是 | 只生成 MemoryCommitRequest，不直接写 Memory                            |
| 可降级、可中断、可回滚                               |    是 | 支持 reject、repair、degrade、interrupt；Patch 回滚由 State Transaction |
| 可工程落地                                     |    是 | 提供接口、数据结构、模块目录、MVP 验收标准                                        |

---

# 最终总结

```text
Agent Output Protocol 的本质是：
把 Agent 的自然语言输出变成 Runtime 可以安全消费的协议对象。

它解决的核心问题是：
Agent 可以自由表达，但不能自由改变流程、状态、记忆、上下文和最终结论。

它在链路中的位置是：
Agent Invocation Gateway
→ Agent Output Protocol
→ Agent Output Normalizer
→ Message / Event / Action Proposal
→ State Patch Pipeline
→ Memory / Trace / Output

它最重要的边界是：
不调用 Agent、不主持会议、不写 State、不写 Memory、不生成最终报告。
它只负责协议化、结构化、校验、拒绝、修复、降级和可追踪。

MVP 先实现：
Raw Output 包装、Contract 加载、分类、基础 Normalizer、协议校验、MessageCandidate、ActionProposal、ControllerInstruction、Trace。

完整版再扩展：
深度边界检测、语义冲突、复杂 Quality Gate、Replay Audit、分支 Timeline、Artifact 化、Impact Analysis。
```
