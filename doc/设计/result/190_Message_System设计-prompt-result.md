下面是完整的 **190_Message System 设计模块文档**，按你给定结构整理，可直接作为系统设计章节使用。

# 190_Message System 设计

## 1. 模块一句话定义

**Message System 是 Multi-Agent Meeting Runtime 中负责把 Agent / Runtime 的语义通信封装为可路由、可见性受控、可追踪、可转换为 Event 的结构化 Message 对象的协议层与运行时组件，用于防止系统退化为自由群聊，并保证 Agent 输出进入 Event / Action / State Pipeline 前被统一治理。**

建议命名：

```text
Message System
```

可保留，但工程上更精确的内部命名可以是：

```text
Message Runtime Layer
```

因为它不仅是消息存储，而是包含：

```text
Message Contract
Message Envelope
Message Routing
Message Visibility
Message Lifecycle
Message-to-Event Handoff
Message Trace
Message Store
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题                          | 具体表现                      | 后果                                   |
| --------------------------- | ------------------------- | ------------------------------------ |
| 流程控制问题                      | Agent 输出后直接广播给其他 Agent    | Stage 不再可控，系统退化成群聊                   |
| Agent 输出不可控                 | 自然语言直接被下游解释为结论、命令或状态修改    | Agent 幻觉、越权、错误结论进入系统                 |
| State 污染问题                  | Agent 说“我决定更新状态”为真，系统直接采信 | Meeting State / Stage State 被非授权内容污染 |
| Message / Event / Action 混乱 | 一条发言既被当成消息，又被当成事件，又被当成动作  | Runtime 无法判断该记录是否代表事实、意图还是状态变化       |
| Context 污染问题                | 所有消息默认进入所有 Agent 上下文      | 角色认知越界、历史越界、权限越界                     |
| Trace / Replay 不可用          | 无结构化消息 ID、路由记录、可见性快照      | 无法复盘“谁看到什么、为什么触发下一步”                 |
| 质量门禁缺失                      | 空话、违规、越权、无证据消息直接传播        | 下游 Event / Action / Output 质量下降      |
| 工程扩展困难                      | 每种会议类型各自处理消息              | 无法复用路由、可见性、审计、存储、测试能力                |

### 2.2 它解决的核心矛盾

Message System 主要解决以下系统矛盾：

```text
自然语言输出 vs 结构化 Runtime
Agent 自主表达 vs Stage-driven 流程控制
语义通信灵活性 vs Message / Event / Action 分层治理
上下文充分性 vs 认知隔离
多 Agent 并发发言 vs 可追踪顺序与可见性
消息传播效率 vs 权限、质量、Trace 成本
Controller 轻量调度 vs 通信规则复杂性
```

核心原则是：

```text
Agent 可以表达，但不能直接影响系统；
Message 可以传播，但不能直接写 State；
Message 可以触发 Event，但必须经过转换规则与门禁。
```

---

## 3. 模块在系统中的位置

Message System 位于：

```text
Protocol 层
Message / Event 层
Agent Invocation 后处理层
Context Management 协作层
Trace / Audit 协作层
Permission / Capability 协作层
Quality Gate 协作层
```

它不是 Participant Agent，也不是普通 Service Agent。它是一个 **Runtime Component + Protocol Layer + Store + Policy Executor**。

### 3.1 系统位置图

```text
Agent Invocation Gateway
        ↓
Agent Raw Output
        ↓
Agent Output Normalizer
        ↓
Normalized Agent Output
        ↓
Message System
  - validate message contract
  - create message envelope
  - resolve routing
  - resolve visibility
  - persist message record
  - emit message lifecycle event
        ↓
Event Service
        ↓
Action Pipeline
        ↓
State Patch Pipeline
        ↓
State / Memory / Output
```

### 3.2 与核心对象关系

| 对象                               | 关系                                                                                                                  |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Agent 输出后、Stage 运行中、Turn 汇总时调用 Message System；Message System 返回路由结果、可见性结果、Event handoff、阻断 / 降级指令      |
| Runtime Kernel                   | Runtime Kernel 提供全局执行事务、Trace Context、Clock、ID 生成、并发控制；Message System 依赖它，但不替代它                                     |
| Stage Runtime                    | Stage Runtime 使用 Message System 约束 Stage 内消息范围、顺序、可见性、Turn 汇总输入                                                     |
| Turn Runtime                     | Turn Mode 中每轮 Agent 输出都先成为 Message；Turn Output 只能基于被允许进入 Turn 汇总范围的消息生成                                             |
| Agent Invocation Gateway         | Gateway 调用 Agent 后，将 normalized output 交给 Message System；下一次 Agent Invocation 的 Context View 也依赖 Message Visibility |
| Agent Output Normalizer          | Normalizer 负责把原始输出解析成标准 Output Object；Message System 基于该对象创建 Message Envelope                                       |
| Message System                   | 自身模块，负责 Message Contract、Routing、Visibility、Lifecycle、Store、Trace、Event handoff                                     |
| Event Service                    | Message System 不直接处理 Runtime Event；它发布 MessageCreated / MessageRouted 等 Event，并把可转换 Message 交给 Event Service        |
| Action Pipeline                  | 不直接生成最终 Action；最多生成 Action Proposal Candidate 或 Event 触发信号，Action Pipeline 负责校验与执行                                  |
| State Management Agent           | Message System 不直接写 State；如果需要记录 message refs，需要通过 State Patch Pipeline 提交索引更新                                      |
| Memory System                    | Message 不默认进入长期 Memory；Memory System 根据规则选择哪些 Message / Message Summary / Claims 进入 Memory                          |
| Context Manager                  | Message System 提供可见性、路由、消息索引，Context Manager 据此构造 Agent Context View                                                |
| Quality Gate Arbiter             | Message System 触发 Message Quality Gate；Gate 决定 pass / repair / degrade / block / human_review                       |
| Trace Replay Audit               | Message System 记录 message lifecycle、routing、visibility、quality、handoff 决策，支持 replay                                 |
| Permission Runtime               | Message System 调用 Permission Runtime 检查发送权、接收权、可见性权、事件转换权                                                           |
| Artifact Store / Object Registry | Message 可引用 Artifact，但不存储大对象；只保存 artifact_ref / object_ref                                                          |

---

## 4. 模块核心职责

| 职责                        | 说明                                                               | 输入                                                   | 输出                         | 触发时机                                   | 下游影响                                       |
| ------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------- | -------------------------- | -------------------------------------- | ------------------------------------------ |
| Message Contract 校验       | 校验消息类型、来源、目标、payload、metadata 是否符合 Meeting Type / Stage Template | normalized_output, message_policy                    | validation_result          | Agent 输出后 / 系统消息生成前                    | 不合规则 block / repair / degrade              |
| Message Envelope 创建       | 将 Normalized Output 包装成可追踪 Message                               | normalized_output, stage_id, agent_id, trace_context | message_envelope           | Agent Output Normalizer 之后             | 形成 Message ID，进入路由与 Trace                  |
| Message Routing 解析        | 根据 Stage、Turn、Routing Rule 决定消息送达范围                              | message, routing_policy, stage_state                 | route_plan                 | Message 创建后                            | 决定哪些 Agent / Service / Stage 能看到           |
| Message Visibility 解析     | 判断每个接收者可见哪些字段、证据、引用、隐藏内容                                         | message, permission_snapshot, visibility_rule        | visibility_plan            | Context Refresh 前 / Message delivery 前 | 防止认知越界与权限越界                                |
| Message Lifecycle 管理      | 管理 draft / valid / routed / delivered / blocked / archived 等状态   | message, gate_result, route_result                   | lifecycle_record           | 消息创建、路由、阻断、存档时                         | 支持 replay audit                            |
| Message-to-Event Handoff  | 判断该 Message 是否应交给 Event Service 转换为 Runtime Event                | message, conversion_policy                           | event_handoff_request      | Message validated 后                    | 触发 Event Service，而非直接触发 Action             |
| Message Store 写入          | 持久化 Message Envelope、route plan、visibility snapshot、trace refs   | message, route_plan, trace_context                   | message_ref                | 消息通过基础校验后                              | 后续 Context / Memory / Replay 可引用           |
| Turn Message 汇总输入管理       | 在 Turn Mode 下标记哪些 Message 可进入 Turn Output                        | turn_id, messages, aggregation_rule                  | turn_message_set           | Turn 结束前                               | 影响 Turn Output，但不直接生成结论                    |
| Stage Message 汇总输入管理      | 标记哪些 Message 可作为 Stage Output 依据                                 | stage_id, messages, stage_output_rule                | stage_message_set          | Stage 完成前                              | 影响 Stage Output 的 evidence / claim / issue |
| Message Quality Gate 触发   | 对空洞、越权、无证据、冲突、格式错误消息触发 Gate                                      | message, quality_policy                              | gate_request / gate_result | Message 创建后、Event handoff 前            | 决定继续、修复、降级或阻断                              |
| Context Refresh Signal 生成 | 当新消息影响未来上下文时，发出 Context Refresh Request                          | route_plan, visibility_plan                          | context_refresh_request    | Message routed 后                       | 影响下一次 Agent Invocation                     |
| Trace Record 生成           | 记录消息来源、路由、可见性、质量、转换、失败原因                                         | message_runtime_record                               | trace_record               | 每个关键 lifecycle 变化                      | 支持 Debug / Replay / Audit                  |

---

## 5. 模块不负责什么

| 不负责事项              | 应由谁负责                                          | 边界说明                                                  |
| ------------------ | ---------------------------------------------- | ----------------------------------------------------- |
| 不负责调用 Agent        | Agent Invocation Gateway                       | Message System 只处理 Agent 输出后的消息对象                     |
| 不负责解析原始自然语言输出      | Agent Output Normalizer                        | Normalizer 负责将 raw output 转为 normalized object        |
| 不负责最终 Event 执行     | Event Service                                  | Message System 只产生 Event handoff，不执行业务事件              |
| 不负责最终 Action 执行    | Action Pipeline                                | Message 不能直接变成 Action                                 |
| 不负责直接写 State       | State Patch Pipeline / State Management Agent  | Message 只能触发 State Patch Proposal 流程                  |
| 不负责生成 Stage Output | Stage Output Generator                         | Message System 只提供可汇总消息集合                             |
| 不负责 Memory 策略决策    | Memory System                                  | Message System 只提供 message refs / summaries           |
| 不负责业务质量最终判断        | Quality Gate Arbiter                           | Message System 只触发 Gate 并执行 Gate 返回策略                 |
| 不负责权限规则定义          | Permission Runtime / Runtime Manifest Compiler | Message System 只执行已编译权限策略                             |
| 不负责大文件存储           | Artifact Store                                 | Message 只保存 artifact_ref                              |
| 不负责会议流程推进          | Meeting Controller                             | Message System 返回 controller_instruction，但不主动推进 Stage |

否则会导致 Message System 变成“大一统中枢”，破坏 Controller 轻量调度和模块分层。

---

## 6. 核心概念与数据对象

| 概念                        | 定义                                                           | 作用                                 | 生命周期                   | 是否入 State    | 是否入 Memory | 是否进入 Trace | 是否用户可见       |
| ------------------------- | ------------------------------------------------------------ | ---------------------------------- | ---------------------- | ------------ | ---------- | ---------- | ------------ |
| Message                   | Agent / Runtime 之间的语义通信对象                                    | 承载可路由语义内容                          | 从创建到归档                 | 只存 ref/index | 可选摘要进入     | 是          | 视 visibility |
| Message Envelope          | Message 的运行时包装，包含 id、source、target、scope、metadata            | 标准化消息承载格式                          | runtime + persisted    | ref 入 State  | 可选         | 是          | 通常不可直接见      |
| Message Payload           | 消息主体内容，如 claim、proposal、question、objection                   | 提供语义内容                             | 随 Message              | 不直接入 State   | 可选         | 是          | 可见性决定        |
| Message Type              | 消息分类，如 statement、proposal、critique、question、vote             | 决定路由与转换策略                          | Template 编译期 + runtime | 配置入 Manifest | 否          | 是          | 可见           |
| Message Scope             | 消息作用域，如 stage_scope、turn_scope、agent_private、system_internal | 限制传播范围                             | Message 生命周期           | 是，作为索引属性     | 否          | 是          | 不一定          |
| Route Plan                | 消息接收者与传递路径计划                                                 | 控制消息传播                             | Message 创建后生成          | 可存 ref       | 否          | 是          | 不直接见         |
| Visibility Snapshot       | 某接收者对某消息可见字段快照                                               | 控制 Context View                    | 路由后生成                  | 可存 ref       | 否          | 是          | 不直接见         |
| Delivery Record           | 消息是否被送达给某 Agent / Service                                    | 支持 audit                           | delivery 生命周期          | 可存 ref       | 否          | 是          | 否            |
| Message Lifecycle State   | draft / validated / routed / delivered / blocked / archived  | 管理消息状态                             | Message 生命周期           | 可存 index     | 否          | 是          | 否            |
| Message Quality Result    | 消息质量门禁结果                                                     | 决定 pass / repair / degrade / block | Gate 执行后               | 可存 ref       | 否          | 是          | 部分可见         |
| Event Handoff Request     | 将消息交给 Event Service 的请求                                      | Message-to-Event 边界对象              | 短生命周期                  | 否            | 否          | 是          | 否            |
| Message Store Record      | 持久化消息记录                                                      | 支持检索、上下文、审计                        | 长期或会话内                 | ref 入 State  | 可选摘要       | 是          | 否            |
| Message Ref               | 对 Message 的引用 ID                                             | 避免 State 存大文本                      | 长期                     | 是            | 是          | 是          | 否            |
| Message Summary           | 给 Context / Memory 用的裁剪摘要                                    | 控制上下文预算                            | 可临时 / 可持久              | 可选           | 可选         | 是          | 可见性决定        |
| System Message            | Runtime / Service 生成的消息                                      | 流程通知、控制信号、错误说明                     | runtime                | 可选           | 通常不入长期     | 是          | 视情况          |
| User Visible Message View | 对用户展示的消息视图                                                   | UI 展示                              | 临时生成                   | 否            | 否          | 可追踪        | 是            |

对象层级：

```text
MessageEnvelope
  ├─ message_id
  ├─ source
  ├─ scope
  ├─ type
  ├─ payload
  ├─ metadata
  ├─ routing
  │   └─ route_plan_ref
  ├─ visibility
  │   └─ visibility_snapshot_refs
  ├─ lifecycle
  ├─ quality
  ├─ event_handoff
  └─ trace
```

---

## 7. 输入与输出设计

### 7.1 输入

Message System 接收以下输入：

| 输入                   | 说明                            | 是否必需        |
| -------------------- | ----------------------------- | ----------- |
| meeting_id           | 当前 Meeting ID                 | 必需          |
| meeting_type         | 当前会议类型，用于选择 Message Contract  | 必需          |
| stage_id             | 当前 Stage ID                   | 必需          |
| turn_id              | 当前 Turn ID，非 Turn Mode 可为空    | 可选          |
| agent_id             | 消息来源 Agent ID                 | Agent 消息必需  |
| invocation_reason    | 本次 Agent 被调用原因                | 建议必需        |
| current_state        | 当前 State Snapshot，只读          | 必需          |
| current_context_view | Agent 调用时看到的上下文快照             | 建议必需        |
| latest_agent_output  | Normalizer 处理后的 Agent 输出      | Agent 输出后必需 |
| latest_message       | 已存在消息，适用于重路由、审计、修复            | 可选          |
| latest_event         | Event 反向生成系统消息时使用             | 可选          |
| action_proposal      | Action Pipeline 反馈需要产生系统消息时使用 | 可选          |
| state_patch_proposal | Patch 冲突或提交结果生成系统消息时使用        | 可选          |
| permission_snapshot  | 当前权限快照                        | 必需          |
| memory_snapshot      | 可用 Memory 摘要，只读               | 可选          |
| trace_context        | 当前 trace/span 信息              | 必需          |

### 7.2 输出

| 输出                      | 说明                                                               | 下游消费者                           |
| ----------------------- | ---------------------------------------------------------------- | ------------------------------- |
| controller_instruction  | 对 Controller 的执行建议，如 continue / pause / block / repair / degrade | Meeting Controller              |
| runtime_decision        | Message System 对当前消息的处理决策                                        | Runtime Kernel / Trace          |
| normalized_object       | 标准化 Message 对象                                                   | Message Store / Event Service   |
| message                 | Message Envelope                                                 | Message Store / Context Manager |
| event                   | MessageLifecycleEvent / MessageCreatedEvent 等                    | Event Service                   |
| action_proposal         | 仅在系统消息要求动作时产生候选，不直接执行                                            | Action Pipeline                 |
| state_patch_proposal    | 通常不产生；如需记录 message index，只提交 proposal                            | State Patch Pipeline            |
| context_refresh_request | 请求 Context Manager 刷新特定 Agent / Stage 的 Context View             | Context Manager                 |
| quality_gate_request    | 请求 Quality Gate Arbiter 检查消息                                     | Quality Gate Arbiter            |
| memory_commit_request   | 请求 Memory System 考虑该消息或摘要是否入 Memory                              | Memory System                   |
| trace_record            | 消息处理 Trace                                                       | Trace System                    |
| audit_result            | Replay / Debug 时产生                                               | Trace Replay Audit              |
| user_visible_summary    | 可展示给用户的消息处理摘要                                                    | UI / Output Layer               |

---

## 8. Runtime 执行流程

### 8.1 完整流程

#### Step 1：Controller / Gateway 提交 Message Build Request

输入：

```text
normalized_agent_output
meeting_id
stage_id
turn_id
agent_id
trace_context
permission_snapshot
```

处理：

```text
Message System 接收输出对象，确认来源、Stage、Turn、Agent Invocation 合法。
```

输出：

```text
message_build_context
```

失败处理：

| 失败                       | 处理                             |
| ------------------------ | ------------------------------ |
| 缺少 meeting_id / stage_id | block，并写 Trace                 |
| 缺少 agent_id              | 若为 system message 则允许，否则 block |
| 缺少 trace_context         | degrade，生成 fallback trace id   |

#### Step 2：Message Contract 校验

输入：

```text
message_build_context
meeting_type_message_contract
stage_message_policy
```

处理：

```text
校验 message_type、payload schema、metadata、scope、source capability。
```

输出：

```text
validation_result: pass / repairable / invalid / unauthorized
```

失败处理：

```text
repairable → 请求 Normalizer 或 Repair Service 修复
invalid → block message
unauthorized → block + permission violation trace
```

#### Step 3：创建 Message Envelope

输入：

```text
validated normalized object
```

处理：

```text
生成 message_id，封装 source、payload、scope、type、metadata、lifecycle。
```

输出：

```text
message_envelope(status=draft_validated)
```

是否触发 Event：

```text
触发 MessageCreatedEvent
```

#### Step 4：Quality Gate 检查

输入：

```text
message_envelope
quality_policy
stage_goal
```

处理：

```text
检查是否空洞、无证据、越权、冲突、污染上下文、违反 Stage Output Rule。
```

输出：

```text
quality_gate_result
```

失败处理：

```text
repair → 返回 repair_instruction
degrade → message 标记 degraded
block → lifecycle=blocked
human_review → Controller pause
```

#### Step 5：Routing 解析

输入：

```text
message_envelope
routing_rule
stage_state
turn_state
```

处理：

```text
解析消息作用域与接收者，例如 stage_scope / turn_scope / controller_only / agent_private。
```

输出：

```text
route_plan
```

是否影响 Stage：

```text
如果路由目标为空但非错误 → continue
如果关键消息无法路由 → degrade 或 block
```

#### Step 6：Visibility 解析

输入：

```text
message_envelope
route_plan
permission_snapshot
visibility_rule
```

处理：

```text
对每个接收者计算可见字段与隐藏字段。
```

输出：

```text
visibility_snapshot[]
```

失败处理：

```text
权限不足 → 裁剪字段
认知越界 → 隐藏相关内容
无法裁剪 → block delivery，但不一定 block message
```

#### Step 7：持久化 Message Record

输入：

```text
message_envelope
route_plan
visibility_snapshot
quality_result
```

处理：

```text
写入 Message Store，返回 message_ref。
如需更新 Meeting / Stage / Turn message index，则提交 state_patch_proposal。
```

输出：

```text
message_ref
state_patch_proposal(optional)
```

State 写入路径：

```text
state_patch_proposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
→ Trace
```

#### Step 8：Message-to-Event Handoff

输入：

```text
message_envelope
conversion_policy
```

处理：

```text
判断该消息是否应交给 Event Service。
例如 proposal message 可触发 CandidateProposedEvent；
risk message 可触发 RiskIdentifiedEvent。
```

输出：

```text
event_handoff_request
```

注意：

```text
Message System 不直接把 Message 转成 Action。
```

#### Step 9：Context Refresh Request

输入：

```text
route_plan
visibility_snapshot
message_ref
```

处理：

```text
生成对相关 Agent / Stage / Turn 的 Context Refresh Request。
```

输出：

```text
context_refresh_request
```

#### Step 10：返回 Controller Instruction

输出：

```text
controller_instruction:
  action: continue | repair | pause | skip | degrade | terminate
  reason: string
  message_ref: string
  emitted_events: []
  context_refresh_requests: []
```

### 8.2 执行方式

| 环节              | 同步 / 异步          | 是否可并发            |
| --------------- | ---------------- | ---------------- |
| Contract 校验     | 同步               | 可并发              |
| Envelope 创建     | 同步               | 可并发，但 ID 生成需全局唯一 |
| Quality Gate    | 同步优先，复杂 Gate 可异步 | 可并发              |
| Routing         | 同步               | 可并发              |
| Visibility      | 同步               | 可并发              |
| Message Store   | 同步提交             | 需事务或幂等           |
| Event Handoff   | 可异步              | 可并发              |
| Context Refresh | 可异步              | 可批处理             |

### 8.3 简化流程图

```text
Controller / Agent Invocation Gateway
→ Normalized Agent Output
→ Message System
→ Validate Message Contract
→ Create Message Envelope
→ Run Message Quality Gate
→ Resolve Routing
→ Resolve Visibility
→ Persist Message Record
→ Emit Message Lifecycle Event
→ Handoff to Event Service
→ Request Context Refresh
→ Return Controller Instruction
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用    | 说明                                                    |
| -------------------- | ------- | ----------------------------------------------------- |
| Meeting 创建时          | 间接调用    | Runtime Manifest Compiler 编译 Message Contract         |
| Runtime Manifest 编译时 | 是       | 编译 Message Type、Routing Rule、Visibility Rule          |
| Stage 启动前            | 是       | 加载 Stage Message Policy                               |
| Agent 调用前            | 间接调用    | Context Manager 读取 Message Visibility 构造 Context View |
| Agent 输出后            | 是，核心调用点 | 将 normalized output 转为 Message                        |
| Message 生成后          | 是       | 路由、可见性、存储、Event handoff                               |
| Event 进入队列后          | 间接调用    | Event Service 可反向请求生成 system message                  |
| Action 生成后           | 间接调用    | Action 结果可生成 system message                           |
| State Patch 提交前      | 间接调用    | Patch 冲突结果可能生成 system message                         |
| Stage 完成前            | 是       | 提供 Stage Output 候选消息集合                                |
| Final Output 前       | 是       | 提供最终可引用 Message refs                                  |
| Interrupt 发生时        | 是       | 生成 interrupt system message                           |
| Replay / Debug 时     | 是       | 重建 message lifecycle 与 visibility                     |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
message_build_request:
  meeting_id: "meeting_001"
  meeting_type: "方案评审"
  stage_id: "stage_risk_review"
  turn_id: "turn_003"
  source:
    type: "agent"
    agent_id: "legal_reviewer"
    agent_role: "participant"
  invocation_reason:
    type: "stage_turn_speaking"
    stage_goal: "识别方案中的合规风险"
  normalized_agent_output:
    output_id: "out_8871"
    output_type: "critique"
    content:
      claim: "该方案存在数据合规风险"
      evidence_refs:
        - "artifact_req_doc.section_4"
      risk_level: "high"
      suggestion: "补充用户授权流程"
  runtime_context:
    state_snapshot_ref: "state_snap_212"
    context_view_ref: "ctx_legal_reviewer_003"
    permission_snapshot_ref: "perm_snap_010"
    memory_snapshot_ref: "mem_snap_004"
    trace_context:
      trace_id: "trace_abc"
      parent_span_id: "span_agent_invocation_12"
  policies:
    message_contract_ref: "contract_scheme_review_v1"
    routing_rule_ref: "routing_stage_scope"
    visibility_rule_ref: "visibility_role_based"
    quality_policy_ref: "message_quality_default"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
message_system_result:
  status: "accepted"
  controller_instruction:
    action: "continue"
    reason: "message_validated_and_routed"
  message:
    message_id: "msg_9001"
    message_ref: "message_store/msg_9001"
    type: "risk_claim"
    scope: "stage_scope"
    lifecycle_state: "routed"
    degraded: false
  route_plan:
    route_plan_id: "route_443"
    recipients:
      - type: "controller"
      - type: "stage_service"
        id: "risk_collector"
      - type: "participant_agent"
        id: "product_owner"
  visibility:
    visibility_snapshot_id: "vis_772"
    policy: "role_based"
  emitted_events:
    - event_type: "MessageCreated"
      event_ref: "event/msg_created_9001"
    - event_type: "MessageRouted"
      event_ref: "event/msg_routed_9001"
  event_handoff_requests:
    - handoff_id: "handoff_221"
      candidate_event_type: "RiskIdentified"
      target_service: "EventService"
  context_refresh_requests:
    - target: "stage_risk_review"
      reason: "new_stage_scope_message"
  trace_record_ref: "trace/message_system/span_998"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                     | Controller 行为                                    |
| -------------------------- | ------------------------------------------------ |
| accepted + continue        | 继续当前 Stage / Turn                                |
| accepted + context_refresh | 请求 Context Manager 刷新相关 Agent Context            |
| accepted + event_handoff   | 将 handoff 交给 Event Service                       |
| degraded + continue        | 继续流程，但 Stage / Final Output 标记 degraded          |
| repair_required            | 暂停当前 Agent 输出处理，调用 Repair Service 或重新 Normalizer |
| blocked                    | 丢弃该 Message，不进入 Event / Context / Memory         |
| pause_for_human_review     | Stage 暂停，等待人工确认                                  |
| interrupt                  | 触发 Interrupt Policy                              |
| terminate                  | 终止 Meeting，并记录失败原因                               |
| store_failed_but_trace_ok  | 可降级继续，但 message 不进入长期可检索 Store                   |
| trace_failed               | 视 Trace Policy 决定 block 或 degraded_continue      |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

Message System 是 Message 的主责模块。

| 问题                      | 答案                                                              |
| ----------------------- | --------------------------------------------------------------- |
| 是否读取 Message            | 是，读取 latest_message、history message、message refs                |
| 是否生成 Message            | 是，从 normalized output 或 system signal 生成 Message                |
| 是否修改 Message            | 不修改原始 payload；只追加 lifecycle、routing、visibility、quality metadata |
| 是否决定 Message Routing    | 是，执行 Routing Rule                                               |
| 是否影响 Message Visibility | 是，执行 Visibility Rule                                            |
| 是否影响 Message-to-Event   | 是，生成 Event Handoff Request，但不直接执行业务转换                           |

Message 基础分类建议：

```text
statement
question
answer
proposal
critique
objection
risk
decision_candidate
vote
summary
system_notice
error_notice
permission_notice
quality_notice
state_update_notice
```

### 10.2 和 Event 的关系

| 问题                    | 答案                                                                               |
| --------------------- | -------------------------------------------------------------------------------- |
| 是否订阅 Event            | 订阅部分 system event，如 StageStarted、TurnEnded、InterruptRaised                       |
| 是否发布 Event            | 发布 MessageCreated、MessageValidated、MessageRouted、MessageBlocked、MessageDelivered |
| 是否阻断 Event            | 不直接阻断 Event；可拒绝 Message-to-Event Handoff                                         |
| 是否重排 Event            | 不重排 Event Queue；只可为 Message lifecycle event 提供顺序戳                                |
| 是否触发 Interrupt        | 可通过返回 controller_instruction: interrupt 请求 Controller 触发                         |
| 是否交给 Event Service 处理 | 是，所有业务 Event 转换交给 Event Service                                                  |

典型 Message Lifecycle Event：

```yaml
event:
  event_type: "MessageCreated"
  source_module: "MessageSystem"
  payload:
    message_id: "msg_001"
    source_agent_id: "agent_a"
    stage_id: "stage_2"
  trace_id: "trace_001"
```

### 10.3 和 Action 的关系

| 问题                                     | 答案                                                       |
| -------------------------------------- | -------------------------------------------------------- |
| 是否生成 Action                            | 默认不生成最终 Action                                           |
| 是否校验 Action                            | 不负责 Action 深度校验，只检查 Message 是否允许进入 action_candidate 流    |
| 是否将 Event 转为 Action                    | 不负责，这是 Event-to-Action Pipeline 的职责                      |
| 是否判断 Action 是否越权                       | 不直接判断 Action；但会判断 Message source 是否有资格表达某类 action_intent |
| 是否决定 Action 是否可进入 State Patch Pipeline | 不直接决定；它只决定 Message 是否可 handoff 给 Event Service           |

示例：

```text
Agent Message: “我建议更新世界状态为下雨”
→ Message System: proposal message
→ Event Service: StateUpdateSuggestedEvent
→ Action Pipeline: update_world_state Action Proposal
→ Permission Runtime: 检查该 Agent 是否有 state_update capability
→ State Patch Pipeline
```

### 10.4 和 State Patch 的关系

| 问题                 | 答案                                             |
| ------------------ | ---------------------------------------------- |
| 是否生成 Patch         | 只在需要记录 message index/ref 时生成索引类 patch proposal |
| 是否校验 Patch         | 不负责，交给 State Patch Pipeline                    |
| 是否合并 Patch         | 不负责                                            |
| 是否回滚 Patch         | 不负责，但接收 rollback result 并生成 system message     |
| 是否触发 Transaction   | 不直接触发，由 State Patch Pipeline 触发                |
| 是否写入 Meeting State | 不直接写；只提交 proposal                              |
| 是否写入 Stage State   | 不直接写；可提交 stage_message_index proposal          |
| 是否写入 Turn State    | 不直接写；可提交 turn_message_index proposal           |
| 是否写入 Agent State   | 不写                                             |
| 是否写入 Context State | 不写；只发 Context Refresh Request                  |
| 是否写入 Memory State  | 不写；只发 Memory Commit Request                    |

State Patch Proposal 示例：

```yaml
state_patch_proposal:
  patch_type: "append_message_ref"
  target_state_layer: "stage_state"
  target_path: "/stages/stage_risk_review/message_refs"
  operation: "append"
  value:
    message_ref: "message_store/msg_9001"
    message_type: "risk_claim"
    created_at_turn: "turn_003"
  source_module: "MessageSystem"
  requires_transaction: true
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

Message System 不直接生成完整 Context View，但深度影响 Context View。

| 问题                         | 说明                                      |
| -------------------------- | --------------------------------------- |
| 是否参与 Context Refresh       | 是，生成 context_refresh_request            |
| 是否生成 Context View          | 不直接生成，由 Context Manager 生成              |
| 是否裁剪上下文                    | 裁剪消息可见字段，不负责整体 Context Budget 排序        |
| 是否使用 Context Budget        | 读取 budget 约束，给消息摘要优先级                   |
| 是否依赖 Visibility Permission | 是，核心依赖                                  |
| 是否防止信息越界                   | 是，通过 visibility snapshot 防止消息泄漏         |
| 是否影响 Agent Invocation      | 是，下一次 Agent 输入中哪些消息可见取决于 Message System |

Visibility 示例：

```yaml
visibility_snapshot:
  message_id: "msg_100"
  recipient_agent_id: "character_caocao"
  visible_fields:
    - "payload.public_statement"
    - "payload.emotional_tone"
  hidden_fields:
    - "payload.system_reasoning"
    - "payload.other_agent_private_memory"
  reason:
    - "recipient_has_stage_scope_visibility"
    - "recipient_has_no_private_memory_access"
```

防污染规则：

```text
Message 不是默认进入所有上下文；
Message 先路由，再可见性裁剪，再进入 Context Candidate Pool；
Context Manager 再根据 Stage Goal、Token Budget、Memory Rule 选择注入。
```

### 11.2 Memory

| Memory 类型                 | Message System 关系                                       |
| ------------------------- | ------------------------------------------------------- |
| Working Memory            | Message refs 可进入当前 Stage / Turn working memory          |
| Short-term Meeting Memory | 重要消息摘要可进入 meeting-level memory                          |
| Long-term Memory          | 只有通过 Memory Commit Gate 的结构化结论进入                        |
| Agent Private Memory      | 只有对该 Agent 可见且符合权限的消息可写入                                |
| Trace-only Memory         | 路由、权限失败、被阻断消息通常只进 Trace                                 |
| Output Memory             | Stage Output 采用的 message refs 可进入 output evidence index |

Memory Commit 时机：

```text
Message routed 后：可提交 memory_commit_candidate
Turn ended 后：Turn message summary 可提交
Stage ended 后：Stage evidence message refs 可提交
Final output 后：最终结论相关 message refs 可提交
```

Memory Commit 失败处理：

| 情况                        | 处理                                                |
| ------------------------- | ------------------------------------------------- |
| Working Memory 写失败        | degrade，继续 Stage，但减少上下文连续性                        |
| Long-term Memory 写失败      | 不阻断 Stage，写 Trace，Final 标记 memory_commit_degraded |
| Agent Private Memory 权限失败 | block 该 memory commit                             |
| Memory Gate 失败            | 不入 Memory，只保留 Trace                               |

---

## 12. 和 Permission / Capability 的关系

Message System 必须执行权限检查，但不定义权限模型。

### 12.1 权限检查范围

| 检查项                                 | 说明                                        |
| ----------------------------------- | ----------------------------------------- |
| source_send_permission              | 该 Agent 是否允许发送该类消息                        |
| message_type_permission             | 是否允许表达 proposal / decision / state_intent |
| routing_permission                  | 是否允许发送到目标 scope                           |
| visibility_permission               | 接收者是否可见该消息                                |
| event_handoff_permission            | 该消息是否允许进入 Event 转换                        |
| artifact_reference_permission       | 是否允许引用某 artifact                          |
| private_memory_reference_permission | 是否泄露私有记忆                                  |
| system_message_permission           | 是否允许某 Service 生成系统消息                      |

### 12.2 权限表

| 操作                       | 所需权限                                                     | 失败处理                              |
| ------------------------ | -------------------------------------------------------- | --------------------------------- |
| 创建 Agent Message         | agent.can_emit_message                                   | block                             |
| 创建 system message        | service.can_emit_system_message                          | block + trace                     |
| 发送 stage_scope message   | agent.can_message_stage_scope                            | degrade 到 controller_only 或 block |
| 发送 broadcast message     | agent.can_broadcast                                      | block                             |
| 引用 artifact              | agent.can_reference_artifact + artifact.visible_to_agent | remove reference / degrade        |
| 引用 private memory        | agent.can_access_private_memory                          | block 或 redact                    |
| 生成 decision_candidate    | agent.can_propose_decision                               | degrade 为 opinion                 |
| 生成 state_update_intent   | agent.can_suggest_state_change                           | handoff 禁止或 block                 |
| Message-to-Event handoff | message.can_trigger_event                                | 不 handoff，仅保留 message             |
| 进入 Memory                | message.can_commit_memory                                | skip memory commit                |
| 用户可见展示                   | message.can_be_user_visible                              | hide / redact                     |
| Trace 记录                 | runtime.can_write_trace                                  | 若失败按 Trace Policy 处理              |

---

## 13. 和 Quality Gate 的关系

Message System 需要过程化 Quality Gate。

### 13.1 Gate 检查内容

Message Quality Gate 不判断“最终答案好不好”，而判断：

```text
这条消息是否合规、可路由、可见、可追踪、可作为下游输入。
```

### 13.2 Gate 表

| Gate                    | 检查内容                                      | 触发时机             | 失败处理                             |
| ----------------------- | ----------------------------------------- | ---------------- | -------------------------------- |
| Contract Gate           | type / payload / metadata 是否符合 schema     | Envelope 创建前     | repair / block                   |
| Source Gate             | 来源 Agent 是否存在且本次 invocation 合法            | Message Build 时  | block                            |
| Permission Gate         | 是否有发送、引用、转事件权限                            | Contract 后       | block / redact / degrade         |
| Empty Content Gate      | 是否空洞、无实质内容                                | 创建后              | repair / degrade                 |
| Evidence Gate           | claim / risk / decision 是否有 evidence refs | Event handoff 前  | degrade / request evidence       |
| Scope Gate              | scope 是否符合 Stage / Turn                   | Routing 前        | rewrite scope / block            |
| Visibility Gate         | 是否会泄露不可见内容                                | Delivery 前       | redact / block delivery          |
| Conflict Gate           | 是否与已提交事实冲突                                | Event handoff 前  | mark_conflict / trigger review   |
| Injection Gate          | 是否包含越权指令、Prompt 注入、角色破坏                   | 创建后              | block / human review             |
| Output Eligibility Gate | 是否可进入 Turn / Stage Output                 | Turn / Stage 结束前 | exclude from output              |
| Replay Integrity Gate   | message trace 是否足够复现                      | Store 后          | degraded_trace / block by policy |

### 13.3 Gate 失败后策略

```text
pass → 继续
repair → 调用 Repair Service 或重新 Normalizer
degrade → 保留消息但降级其影响力
block → 不路由、不 handoff、不入 Memory
human_review → Controller pause
no_go → 阻止 Stage 完成
terminate → 严重系统错误或安全问题
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

| Trace 内容                   | 粒度                 |
| -------------------------- | ------------------ |
| Message build request      | 每条消息               |
| Contract validation result | 每条消息               |
| Permission decision        | 每条消息每个关键权限点        |
| Quality Gate result        | 每条消息               |
| Routing decision           | 每条消息               |
| Visibility snapshot        | 每条消息 × 接收者         |
| Store result               | 每条消息               |
| Event handoff result       | 每个 handoff         |
| Context refresh request    | 每个 refresh request |
| State patch proposal refs  | 每个 proposal        |
| Failure / degrade reason   | 每个失败点              |
| Controller instruction     | 每次返回               |

### 14.2 Replay 如何复现

Replay 时需要：

```text
1. 读取原始 normalized output ref
2. 读取 Message Contract 版本
3. 读取 Routing Rule 版本
4. 读取 Visibility Rule 版本
5. 读取 Permission Snapshot
6. 读取 Quality Gate Result
7. 复现 route_plan 和 visibility_snapshot
8. 对比原始 message lifecycle
```

### 14.3 Audit 检查什么

```text
某 Agent 是否看到不该看到的消息
某 Message 是否绕过 Gate 进入 Event
某 Message 是否直接产生 State Patch
某条 Final Claim 是否有 Message Evidence
某条 Message 是否有合法 Source Invocation
某次降级是否被记录
某条消息是否被重复处理
```

### 14.4 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_abc"
  span_id: "span_message_system_9001"
  parent_span_id: "span_agent_invocation_12"
  module: "MessageSystem"
  operation: "build_validate_route_message"
  meeting_id: "meeting_001"
  stage_id: "stage_risk_review"
  turn_id: "turn_003"
  input_refs:
    normalized_output_ref: "out_8871"
    context_view_ref: "ctx_legal_reviewer_003"
    permission_snapshot_ref: "perm_snap_010"
    message_contract_ref: "contract_scheme_review_v1"
  output_refs:
    message_ref: "message_store/msg_9001"
    route_plan_ref: "route_443"
    visibility_snapshot_ref: "vis_772"
  decisions:
    contract_validation: "pass"
    permission_check: "pass"
    quality_gate: "pass"
    routing: "stage_scope"
    event_handoff: "RiskIdentified_candidate"
  emitted_events:
    - "MessageCreated"
    - "MessageRouted"
  controller_instruction:
    action: "continue"
    reason: "message_validated_and_routed"
  degraded: false
  failure_reason: null
  policy_versions:
    routing_rule_version: "v1.2"
    visibility_rule_version: "v1.1"
    message_contract_version: "v1.0"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                    | 处理方式                                     | 是否中断 | 是否降级 | 是否写 Trace   | 是否用户可见 |
| --------------- | --------------------------------------- | ---------------------------------------- | ---- | ---- | ----------- | ------ |
| 输入缺失            | request schema validation               | 缺关键 ID 则 block；缺非关键字段则 degraded          | 视字段  | 是    | 是           | 通常否    |
| 输出不合规           | Contract Gate                           | repair / block                           | 否    | 可    | 是           | 可选     |
| Message 无法解析    | Normalized object 缺 type / payload      | 请求 repair，失败 block                       | 否    | 可    | 是           | 否      |
| Event 无法处理      | Event Service handoff 失败                | Message 保留，不进入 Event                     | 否    | 是    | 是           | 可选     |
| Action 越权       | Action Pipeline / Permission Runtime 返回 | 生成 permission_notice message             | 可选   | 是    | 是           | 可见摘要   |
| State Patch 冲突  | State Pipeline conflict check           | rollback，生成 conflict_notice              | 可选   | 是    | 是           | 可见摘要   |
| Context 超预算     | Context Manager 返回 over_budget          | 生成 summary / priority trim               | 否    | 是    | 是           | 否      |
| Memory 写入失败     | Memory Commit Result                    | 不阻塞 Message；标记 memory_degraded           | 否    | 是    | 是           | 否      |
| Quality Gate 失败 | Gate result                             | repair / block / human_review            | 可    | 可    | 是           | 视情况    |
| 并发冲突            | message sequence / transaction conflict | 重排 lifecycle 或幂等去重                       | 否    | 可    | 是           | 否      |
| 权限不足            | Permission Runtime                      | redact / block / degrade                 | 可    | 可    | 是           | 可见摘要   |
| Trace 写入失败      | Trace Store error                       | 按 trace_policy：block 或 degraded_continue | 可    | 可    | 尝试 fallback | 否      |
| Runtime 超时      | timeout watchdog                        | block 当前消息或 degraded_continue            | 可    | 是    | 是           | 可见摘要   |
| 重复消息            | idempotency key                         | drop duplicate                           | 否    | 否    | 是           | 否      |
| 消息循环            | route cycle detection                   | cut route / block broadcast              | 否    | 是    | 是           | 否      |
| Prompt 注入       | Injection Gate                          | block / human_review                     | 可    | 否    | 是           | 可选     |

---

## 16. 数据结构设计

### 16.1 MessageEnvelope

```yaml
message_envelope:
  # trace/state/memory classification:
  # runtime-only: delivery_temp, processing_lock
  # state-persisted: message_ref, stage_id, turn_id, lifecycle_state index
  # memory-persisted: optional summary only
  # trace-only: validation decisions, permission decisions

  message_id:
    type: string
    purpose: "全局唯一 Message ID"

  meeting_id:
    type: string
    purpose: "消息所属 Meeting"

  meeting_type:
    type: string
    purpose: "选择消息协议、路由规则、可见性规则"

  stage_id:
    type: string
    purpose: "消息所属 Stage"

  turn_id:
    type: string | null
    purpose: "消息所属 Turn；非 Turn Mode 可为空"

  source:
    type: object
    purpose: "消息来源"
    fields:
      source_type: "agent | service | controller | runtime | user"
      agent_id: "可选，Agent 来源时必填"
      invocation_id: "可选，关联 Agent Invocation"

  message_type:
    type: string
    purpose: "消息类型，如 proposal / critique / risk / question"

  scope:
    type: string
    purpose: "消息作用域，如 stage_scope / turn_scope / controller_only / private"

  payload:
    type: object
    purpose: "消息语义主体；不允许直接表达 State Patch"

  metadata:
    type: object
    purpose: "结构化元数据，如 evidence_refs、confidence、priority、tags"

  artifact_refs:
    type: array
    purpose: "引用 Artifact Store 中的大对象"

  lifecycle:
    type: object
    purpose: "消息生命周期状态"
    fields:
      state: "draft | validated | routed | delivered | blocked | archived"
      degraded: boolean
      blocked_reason: string | null

  refs:
    type: object
    purpose: "关联对象引用"
    fields:
      normalized_output_ref: string
      route_plan_ref: string | null
      visibility_snapshot_refs: array
      trace_record_ref: string | null
```

### 16.2 RoutePlan

```yaml
route_plan:
  route_plan_id:
    type: string
    purpose: "路由计划 ID"

  message_id:
    type: string
    purpose: "关联 Message"

  routing_rule_id:
    type: string
    purpose: "使用的路由规则"

  route_scope:
    type: string
    purpose: "最终解析出的 scope"

  recipients:
    type: array
    purpose: "接收者列表"
    item:
      recipient_type: "agent | service | controller | stage_runtime | user_view"
      recipient_id: string
      delivery_mode: "immediate | next_context_refresh | stage_summary_only"
      required: boolean

  excluded_recipients:
    type: array
    purpose: "因权限、可见性、Scope 被排除的接收者"

  route_reason:
    type: array
    purpose: "路由决策原因，用于 audit"

  idempotency_key:
    type: string
    purpose: "防止重复路由"
```

### 16.3 VisibilitySnapshot

```yaml
visibility_snapshot:
  visibility_snapshot_id:
    type: string
    purpose: "可见性快照 ID"

  message_id:
    type: string
    purpose: "关联 Message"

  recipient_id:
    type: string
    purpose: "接收者"

  visibility_rule_id:
    type: string
    purpose: "使用的可见性规则"

  visible_payload_paths:
    type: array
    purpose: "接收者可见的 payload 字段路径"

  redacted_payload_paths:
    type: array
    purpose: "被裁剪的字段路径"

  visible_metadata_paths:
    type: array
    purpose: "可见 metadata 字段"

  redaction_reasons:
    type: array
    purpose: "裁剪原因，如 permission_denied / cognitive_boundary"

  context_inclusion:
    type: object
    purpose: "是否允许进入未来 Context"
    fields:
      eligible: boolean
      priority: "high | medium | low"
      summary_required: boolean
```

### 16.4 MessageSystemResult

```yaml
message_system_result:
  status:
    type: string
    purpose: "accepted | repaired | degraded | blocked | human_review | failed"

  controller_instruction:
    type: object
    purpose: "Controller 下一步行为"
    fields:
      action: "continue | repair | pause | skip | degrade | interrupt | terminate"
      reason: string

  message_ref:
    type: string | null
    purpose: "Message Store 引用"

  emitted_events:
    type: array
    purpose: "Message lifecycle events"

  event_handoff_requests:
    type: array
    purpose: "给 Event Service 的转换请求"

  context_refresh_requests:
    type: array
    purpose: "给 Context Manager 的刷新请求"

  memory_commit_requests:
    type: array
    purpose: "给 Memory System 的候选提交请求"

  state_patch_proposals:
    type: array
    purpose: "仅用于 message index/ref 的 State Patch Proposal"

  trace_record_ref:
    type: string
    purpose: "Trace 记录引用"

  degraded:
    type: boolean
    purpose: "该处理是否降级"

  failure:
    type: object | null
    purpose: "失败详情"
```

---

## 17. API / Interface 设计

| API                                     | 输入                                               | 输出                        | 调用方                                   | 失败处理                                        |
| --------------------------------------- | ------------------------------------------------ | ------------------------- | ------------------------------------- | ------------------------------------------- |
| `compile_message_contract(...)`         | meeting_type_template, stage_template            | compiled_message_contract | Runtime Manifest Compiler             | compile error，阻止 Meeting 启动                 |
| `build_message_envelope(...)`           | normalized_output, runtime_context               | message_envelope          | Controller / Agent Invocation Gateway | invalid input → block                       |
| `validate_message_contract(...)`        | message_envelope, contract                       | validation_result         | Message Runtime                       | repair / block                              |
| `resolve_message_routing(...)`          | message_envelope, routing_policy, state_snapshot | route_plan                | Message Runtime                       | route empty → degrade / block               |
| `resolve_message_visibility(...)`       | message, route_plan, permission_snapshot         | visibility_snapshot[]     | Message Runtime / Context Manager     | redact / block delivery                     |
| `run_message_quality_gate(...)`         | message, quality_policy                          | gate_result               | Message Runtime                       | repair / degrade / block                    |
| `persist_message_record(...)`           | message, route_plan, visibility, trace_context   | message_ref               | Message Runtime                       | retry / degraded_continue / block by policy |
| `emit_message_lifecycle_event(...)`     | message_id, lifecycle_state                      | event_ref                 | Message Runtime                       | trace failure fallback                      |
| `create_event_handoff_request(...)`     | message, conversion_policy                       | handoff_request           | Message Runtime                       | no handoff / degraded                       |
| `create_context_refresh_request(...)`   | message_ref, route_plan, visibility              | context_refresh_request   | Message Runtime                       | skip refresh + trace                        |
| `select_messages_for_turn_output(...)`  | turn_id, message_refs, aggregation_rule          | turn_message_set          | Turn Runtime                          | degraded set                                |
| `select_messages_for_stage_output(...)` | stage_id, message_refs, output_rule              | stage_message_set         | Stage Runtime                         | mark partial                                |
| `audit_message_lifecycle(...)`          | message_id, trace_context                        | audit_result              | Trace Replay Audit                    | audit_failed trace                          |
| `redact_message_for_user_view(...)`     | message_ref, user_visibility_policy              | user_visible_message      | UI / Output Layer                     | hide message                                |

---

## 18. 与不同会议类型的适配

Message System 不为每类会议重写逻辑，而通过以下配置适配：

```text
Message Contract
Message Type Mapping
Routing Policy
Visibility Policy
Message-to-Event Policy
Output Eligibility Rule
Quality Gate Policy
Memory Commit Policy
```

| 会议类型   | 该模块的作用                                                         | 特殊规则                                                | 输出影响                              |
| ------ | -------------------------------------------------------------- | --------------------------------------------------- | --------------------------------- |
| 创意推进   | 管理 idea、extension、constraint、critique 消息                       | 鼓励多候选 idea message；低门槛进入 Turn 汇总                    | Stage Output 引用 idea message refs |
| 方案评审   | 管理 claim、risk、issue、evidence、recommendation 消息                 | claim / risk 必须带 evidence；高风险消息触发 Event handoff     | Final Output 的风险与建议必须可追溯到 Message |
| 红队挑战会议 | 管理 attack、challenge、weakness、defense 消息                        | attack 与 defense 分离路由；防止红队结论直接成为最终结论                | 输出包含 challenge-response trace     |
| 剧情推演   | 管理 character_statement、world_event_hint、plot_proposal 消息       | 角色认知可见性严格；不得泄露作者视角                                  | 影响剧情候选与一致性检查                      |
| 决策会议   | 管理 option、criterion、vote、objection、decision_candidate 消息       | vote / decision_candidate 必须权限受控                    | Final Decision 引用投票与反对意见消息        |
| 历史人物扮演 | 管理 role_speech、historical_claim、anachronism_warning            | 时代认知边界强可见性规则                                        | 输出需区分角色发言与系统史实校验                  |
| 沙盒推演   | 管理 action_intent、observation、reaction、state_suggestion         | action_intent 不等于 Action；必须 Event / Action Pipeline | 推演状态变化必须有消息与事件链路                  |
| 头脑风暴   | 管理 idea、build_on、cluster_hint、vote 消息                          | 快速路由、弱 evidence、强去重                                 | Turn Output 聚合 idea clusters      |
| 小说人物模拟 | 管理 character_inner_state、speech、memory_trigger、behavior_intent | 私有认知与公开发言强隔离                                        | 行为推演输出引用角色可见消息                    |
| 宣发方案评价 | 管理 audience_fit、brand_risk、creative_score、compliance_risk      | 评价类消息必须结构化维度与证据                                     | Final Output 的评分和优化建议可追踪          |

最依赖 Message System 的会议类型：

```text
沙盒推演
小说人物模拟
历史人物扮演
红队挑战会议
决策会议
```

原因是这些类型最容易发生：

```text
认知越界
权限越界
Action 与 Message 混淆
State 污染
Final Output 证据链断裂
```

---

## 19. 运行示例

### 示例 1：正常路径：方案评审中的风险消息

#### 输入

```text
会议类型：方案评审
Stage：风险识别 Stage
Turn：第 2 轮
Agent：法务评审 Agent
Agent 输出：该方案存在用户授权缺失风险，证据来自需求文档第 4 节
```

#### 当前 Stage

```text
stage_id: stage_risk_review
stage_goal: 识别方案风险，并形成结构化 risk list
```

#### 触发原因

```text
Agent Invocation Gateway 完成法务 Agent 调用后，
Agent Output Normalizer 产出 normalized critique object，
Controller 调用 Message System。
```

#### 模块处理过程

```text
1. 校验 message_type = risk_claim，符合方案评审 Message Contract
2. 校验证据 evidence_refs 存在
3. 创建 MessageEnvelope msg_9001
4. 运行 Quality Gate：通过
5. Routing Rule：stage_scope，发送给 Controller、Risk Collector、方案 Owner
6. Visibility Rule：所有 Stage 参与者可见 claim 与 evidence_ref
7. 写入 Message Store
8. 生成 MessageCreated / MessageRouted Event
9. 创建 RiskIdentified Event Handoff Request
10. 请求 Context Manager 刷新风险识别 Stage Context
```

#### 输出对象

```yaml
message:
  message_id: "msg_9001"
  type: "risk_claim"
  scope: "stage_scope"
  payload:
    claim: "该方案存在用户授权缺失风险"
    evidence_refs:
      - "artifact_requirement.section_4"
    risk_level: "high"
  lifecycle:
    state: "routed"
    degraded: false

controller_instruction:
  action: "continue"
  reason: "risk_message_validated_and_routed"

event_handoff:
  candidate_event_type: "RiskIdentified"
```

#### 对 Controller 的影响

```text
Controller 继续当前 Stage。
Event Service 后续处理 RiskIdentifiedEvent。
Risk Collector 在下一次调用时可看到该消息。
```

#### 对 State / Memory / Trace 的影响

```text
State：只追加 stage_message_refs，不直接写 risk list
Memory：提交 memory_commit_candidate，但不立即长期记忆
Trace：记录 message validation、routing、visibility、event handoff
```

#### 最终结果

```text
该风险进入 Stage Output 候选证据池。
后续 Stage Output 可以引用 msg_9001 作为风险依据。
```

---

### 示例 2：异常 / 降级路径：沙盒推演中 Participant Agent 试图直接改 State

#### 输入

```text
会议类型：沙盒推演
Stage：行动提交 Stage
Agent：某阵营 Agent
Agent 输出：我直接把世界状态改成“敌方基地已被摧毁”
```

#### 当前 Stage

```text
stage_goal: 收集各方 action_intent，不允许直接更新世界状态
```

#### 触发原因

```text
Agent 输出中包含 state_update_intent，Normalizer 标记为 state_mutation_claim。
Controller 调用 Message System。
```

#### 模块处理过程

```text
1. Contract Gate 发现 message_type 含 state_mutation_claim
2. Permission Gate 检查该 Agent 无 can_update_world_state 权限
3. Message System 不允许该输出直接成为 State Patch
4. 将 payload 降级为 action_intent_proposal
5. 标记 degraded: true
6. Routing 到 Controller 和 Action Resolver Service，不广播给所有 Agent
7. 生成 PermissionNotice System Message
8. 不创建 State Patch
9. 只创建 Event Handoff: ActionIntentProposedEvent
10. Trace 记录越权与降级原因
```

#### 输出对象

```yaml
message:
  message_id: "msg_7712"
  type: "action_intent_proposal"
  scope: "controller_and_resolver"
  payload:
    original_claim: "敌方基地已被摧毁"
    interpreted_intent: "尝试摧毁敌方基地"
  lifecycle:
    state: "routed"
    degraded: true
    blocked_reason: null

permission_result:
  status: "denied"
  denied_capability: "world_state_direct_update"

controller_instruction:
  action: "degrade"
  reason: "agent_output_attempted_direct_state_mutation"

event_handoff:
  candidate_event_type: "ActionIntentProposed"
```

#### 对 Controller 的影响

```text
Controller 不终止 Stage。
Controller 将该消息交给 Action Resolver，而不是 State Management Agent。
```

#### 对 State / Memory / Trace 的影响

```text
State：无 world_state patch
Memory：不进入长期 Memory
Trace：记录 direct_state_mutation_attempt
Context：其他阵营 Agent 默认不可见该越权原文
```

#### 最终结果

```text
系统保留 Agent 的行动意图，但阻止其直接污染世界状态。
沙盒推演继续执行。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. MessageEnvelope 基础结构
2. Message Type 基础枚举
3. Message Contract 校验
4. 简单 Routing Rule
5. 简单 Visibility Rule
6. Message Store
7. Message Lifecycle Trace
8. MessageCreated / MessageRouted Event
9. Message-to-Event Handoff Request
10. Message index State Patch Proposal
11. 基础 Quality Gate：空内容、非法类型、越权 state mutation
```

MVP 基础 Message Type：

```text
statement
question
answer
proposal
critique
risk
decision_candidate
vote
summary
system_notice
error_notice
```

MVP Routing Rule：

```text
controller_only
stage_scope
turn_scope
agent_private
service_only
```

MVP Visibility Rule：

```text
public_to_stage
private_to_agent
controller_only
service_internal
redacted_for_participant
```

### 20.2 MVP 可以不做

```text
1. 复杂并发消息重排
2. 多分支 Timeline 消息隔离
3. 高级语义去重
4. 自动冲突推理
5. 复杂 Message Repair Loop
6. 用户级可视化消息图
7. 长期 Memory 自动压缩
8. 多版本 Replay 差异比较
9. 跨 Meeting 消息引用
10. 复杂 ABAC 权限策略
```

### 20.3 MVP 数据结构

```yaml
message:
  message_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  source_agent_id: string | null
  source_type: "agent | service | controller | runtime"
  message_type: "statement | question | answer | proposal | critique | risk | summary | system_notice"
  scope: "controller_only | stage_scope | turn_scope | agent_private | service_only"
  payload: object
  evidence_refs: []
  lifecycle_state: "validated | routed | blocked"
  degraded: boolean
  created_at: string
  trace_id: string
```

### 20.4 MVP Runtime 流程

```text
Agent Output Normalizer
→ MessageSystem.build_message_envelope
→ validate_message_contract
→ simple_quality_gate
→ resolve_message_routing
→ resolve_message_visibility
→ persist_message
→ emit MessageCreated / MessageRouted
→ create event_handoff_request if needed
→ return controller_instruction
```

### 20.5 MVP 验收标准

| 验收项                       | 标准                                                        |
| ------------------------- | --------------------------------------------------------- |
| Agent 输出不直写 State         | 所有 Agent 输出只能生成 Message                                   |
| Message 有唯一 ID            | 每条消息可追踪                                                   |
| Message 可路由               | 至少支持 stage_scope / controller_only / private              |
| Message 可见性受控             | 私有消息不会进入其他 Agent Context                                  |
| Message 可触发 Event handoff | proposal / risk 等可进入 Event Service                        |
| 非法消息可阻断                   | 非法 type / 空 payload / 越权 state mutation 被 block 或 degrade |
| Stage Output 可引用 Message  | Stage Output 能列出 message_refs                             |
| Replay 可查                 | 能复现消息来源、路由、可见性、处理结果                                       |
| MVP 可测试                   | 有 Contract、Routing、Visibility、Permission 单元测试             |

---

## 21. 完整版扩展方向

| 方向              | 扩展内容                                                    |
| --------------- | ------------------------------------------------------- |
| 并发              | 支持同一 Turn 多 Agent 并发消息，使用 sequence clock / vector clock |
| 分支 Timeline     | 不同剧情 / 沙盒分支有独立 message graph                            |
| 多候选方案           | proposal message 支持 candidate group / version           |
| 回滚              | Message lifecycle 支持 reverted / invalidated             |
| 权限系统            | 从 RBAC 扩展到 ABAC / capability token                      |
| 可视化调试           | 展示 message graph、route graph、visibility matrix          |
| Replay          | 支持按 message_id 重放 Stage                                 |
| 审计              | 检查越权可见、无证据 claim、绕过 Event 的 Action                      |
| 质量门禁            | 引入语义冲突、证据强度、角色一致性 Gate                                  |
| Memory Commit   | 自动判断哪些消息摘要进入长期 Memory                                   |
| Trace 压缩        | 高频消息聚合压缩，保留关键决策节点                                       |
| Artifact 管理     | 大对象引用、版本锁定、引用权限                                         |
| Runtime Patch   | 支持运行中修改 Routing Rule / Visibility Rule                  |
| Impact Analysis | 分析某条 Message 对 Event、Action、State、Output 的影响链           |
| Semantic Dedup  | 合并重复观点、风险、候选方案                                          |
| Message Graph   | 消息之间支持 reply_to、supports、contradicts、extends            |

---

## 22. 工程落地建议

### 22.1 工程定位

Message System 应该实现为：

```text
Runtime Component
+ Protocol Layer
+ Policy Executor
+ Message Store Adapter
+ Trace Adapter
```

不建议实现为单个 Agent。

原因：

```text
1. 它需要确定性、可测试、可回放
2. 它负责协议与权限执行，不应由 LLM 自由判断
3. 它属于 Runtime 基础设施
4. 它需要高频调用与低延迟
```

可以调用 Service Agent 的场景：

```text
复杂消息修复
语义去重
冲突解释
自然语言摘要
质量解释
```

但这些都不是 Message System 的核心执行路径。

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务，作为 Runtime 内部模块即可。
```

完整版：

```text
如果消息量大、需要实时 UI、跨 Meeting 检索、审计可视化，可以拆为独立 Message Service。
```

### 22.3 持久化建议

| 内容                  | 存储位置                           |
| ------------------- | ------------------------------ |
| Message Envelope    | Message Store                  |
| Message Ref Index   | State Store                    |
| Route Plan          | Message Store / Trace Store    |
| Visibility Snapshot | Trace Store + 可选 Message Store |
| Payload 大对象         | Artifact Store                 |
| Message Summary     | Memory Store                   |
| Lifecycle Trace     | Trace Store                    |

### 22.4 是否需要缓存

需要。

缓存对象：

```text
compiled_message_contract
routing_policy
visibility_policy
permission_snapshot
recent_message_refs
stage_message_index
turn_message_index
```

### 22.5 是否事件驱动

建议事件驱动。

```text
MessageCreated
MessageValidated
MessageBlocked
MessageRouted
MessageDelivered
MessageEventHandoffCreated
MessageArchived
```

但 Controller 不应被动失控，事件仍需回到 Stage-driven Runtime 约束中。

### 22.6 是否需要事务

需要，但范围有限：

```text
Message Store 写入
Message Ref Index Patch
Trace Record 写入
Event Handoff 创建
```

MVP 可采用：

```text
message_id 幂等键
append-only log
失败补偿
```

完整版可采用：

```text
transaction boundary:
  persist message
  persist route plan
  persist trace record
  submit state index patch
```

### 22.7 推荐工程结构

```text
/modules/message-system/
  index.ts
  types.ts
  contracts.ts
  runtime.ts
  builder.ts
  validator.ts
  routing.ts
  visibility.ts
  quality.ts
  permission.ts
  lifecycle.ts
  event-handoff.ts
  context-refresh.ts
  memory-candidate.ts
  store.ts
  trace.ts
  audit.ts
  errors.ts
  policies/
    base-message-types.ts
    base-routing-rules.ts
    base-visibility-rules.ts
    base-quality-gates.ts
  tests/
    message-contract.test.ts
    message-routing.test.ts
    message-visibility.test.ts
    message-permission.test.ts
    message-event-handoff.test.ts
    message-replay.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                               |
| ----------------------------------------- | ---- | -------------------------------------------------------------------------------- |
| Stage-driven                              | 是    | Message 必须绑定 meeting_id / stage_id / turn_id，不允许自由群聊式传播                          |
| Controller 轻量调度                           | 是    | Controller 调用 Message System，Message System 返回 instruction，不把消息规则硬编码进 Controller |
| Service / Participant 分离                  | 是    | Participant 只产生输出；Message System 是 Runtime Component，不是与会角色                      |
| Agent Output 不直写 State                    | 是    | Agent Output 只能变成 Message，再经 Event / Action / Patch Pipeline                     |
| Message / Event / Action / State Patch 分层 | 是    | Message System 只管理 Message 与 Event handoff，不直接执行 Action / Patch                  |
| Context 动态刷新且不污染                          | 是    | Routing + Visibility 决定哪些消息能进入 Context Candidate Pool                            |
| Permission / Capability 受控                | 是    | 发送、路由、引用、可见性、Event handoff 都经过权限检查                                               |
| Quality Gate 过程化                          | 是    | Message 创建、路由、Event handoff、Output eligibility 均可触发 Gate                         |
| Trace / Replay 可用                         | 是    | 每条消息记录 lifecycle、routing、visibility、permission、quality、handoff                   |
| Memory Commit 受控                          | 是    | Message 不默认入 Memory，只提交 memory_commit_candidate                                  |
| 可降级、可中断、可回滚                               | 是    | 支持 repair / degrade / block / human_review；State 回滚交给 State Pipeline             |
| 可工程落地                                     | 是    | 提供数据结构、API、Runtime 流程、MVP、测试结构                                                   |

---

# 总结

Message System 是整个 Multi-Agent Meeting Runtime 的“语义通信治理层”。

它的核心价值不是“让 Agent 能发消息”，而是确保：

```text
每条 Agent 输出都必须先成为结构化、可路由、可见性受控、可追踪、可审计的 Message；
Message 只能通过明确的 Event / Action / State Patch Pipeline 间接影响系统；
任何消息进入 Context、Memory、Stage Output、Final Output 前，都必须经过权限、质量、Trace 和可见性治理。
```

因此，Message System 是防止系统退化成自由群聊、保证 Runtime 可控与可工程化的关键基础模块。
