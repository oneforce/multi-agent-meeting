已按你现有原则口径整理成系统设计章节。这里我主要对齐了你附件中反复强调的几条约束：系统必须是 Stage-driven Runtime、Agent 输出不能直写 State、Message / Event / Action / State Patch 必须分层、Quality Gate 过程化、Controller 轻量调度、State 只能通过受控 Pipeline 修改。 你之前的核心原则文档也明确提到 Event Queue、Message System、State Management Agent、Memory System 与 Controller 的强依赖关系，以及违规、降级、Gate 需要通过事件通知。

# 200_Event System 与 Event Service 设计模块设计文档

---

## 1. 模块一句话定义

Event System 与 Event Service 是 Multi-Agent Meeting Runtime 中负责把 Message、Runtime 事实、异常、质量结果和用户干预统一转化为可路由、可订阅、可审计、可触发 Action Pipeline 的结构化事件层，用来保证 Stage-driven 流程可以被精确驱动、阻断、降级、回放和解释。

它不是群聊消息转发器，也不是状态写入器，而是 Runtime 中的“事实发生层 + 触发信号层 + 流程控制中继层”。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题                            | 具体后果                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------- |
| 流程控制问题                        | Controller 只能靠硬编码判断 Stage 是否启动、暂停、完成、跳转，导致流程逻辑散落在 Controller 内部。                |
| Agent 输出不可控问题                 | Agent 输出 Message 后，如果没有事件化，就无法判断它是普通观点、状态变更意图、风险提示、冲突信号还是 Stage 完成信号。           |
| State 污染问题                    | Message 可能被直接解释成 State 修改，绕过 Permission、Conflict Check、Transaction、Rollback。    |
| Message / Event / Action 混乱问题 | “说了什么”“发生了什么”“要做什么”“改了什么”混在一起，导致调试和扩展困难。                                        |
| Context 污染问题                  | 没有事件记录，Context Manager 无法知道哪些新事实应该刷新给哪些 Agent，容易把不可见信息注入错误角色。                   |
| Trace / Replay 不可用问题          | Replay 时无法复现 Runtime 为什么暂停、为什么插入 Gate、为什么触发降级、为什么生成某个 Action。                   |
| 质量门禁缺失问题                      | Quality Gate 的 pass / failed / repair_required / degraded 无法作为流程信号驱动后续 Runtime。 |
| 工程扩展困难问题                      | 新增会议类型时只能改 Controller，而不能通过 Event Policy / Handler / Subscription 扩展。           |

### 2.2 它解决的核心矛盾

```text
自然语言输出 vs 结构化 Runtime
Agent 自主性 vs 系统可控性
流程灵活性 vs Controller 轻量化
Message 语义通信 vs Runtime 事实触发
Event 信号丰富性 vs State 一致性
上下文充分性 vs 可见性隔离
并发事件处理 vs 事务安全
质量判断结果 vs 流程可执行动作
```

Event System 的核心价值是：把“系统里发生了什么”从“系统接下来要做什么”中分离出来。

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                                    |
| ------------------------- | ---: | ----------------------------------------------------- |
| Runtime Kernel 层          |    是 | Runtime Kernel 依赖事件驱动主循环、事件队列、事件分发和事件审计。              |
| Controller 层              |  强相关 | Controller 调用 Event Service，但不应内置所有事件判断规则。            |
| Protocol 层                |    是 | Event 是 Message 与 Action 之间的协议对象。                     |
| Message / Event 层         | 核心归属 | 本模块的核心对象就是 Event。                                     |
| Agent Invocation 层        |   相关 | Agent 调用前后都会产生事件。                                     |
| State Management 层        | 间接相关 | Event 不直接写 State，但可以触发 Action / State Patch Pipeline。 |
| Context Management 层      |   相关 | Event 可触发 Context Refresh Request。                    |
| Memory 层                  | 间接相关 | 只有部分事件摘要、重要事实、降级记录进入 Memory。                          |
| Quality Gate 层            |   相关 | Gate 结果需要事件化。                                         |
| Trace / Audit 层           |  强相关 | 所有 Event 的生成、处理、丢弃、阻断、重排都必须可追踪。                       |
| Permission / Capability 层 |  强相关 | 事件转 Action 前必须检查权限。                                   |
| Artifact / Object Store 层 | 间接相关 | 事件可引用 Artifact，但不直接管理 Artifact。                       |

### 3.2 和系统对象的关系

| 对象                               | 关系                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 是事件处理的调度者；Event Service 负责事件规范化、入队、分发、订阅匹配、处理结果生成。                       |
| Runtime Kernel                   | Runtime Kernel 通过 Event Queue 驱动 Runtime 主循环。                                       |
| Stage Runtime                    | Stage 启动、完成、失败、降级、跳转都通过事件表达。                                                        |
| Turn Runtime                     | Turn 开始、Agent 发言、Turn 完成、Turn 收敛失败等均产生事件。                                           |
| Agent Invocation Gateway         | Agent 调用请求、调用完成、调用失败、输出生成都会产生事件。                                                    |
| Agent Output Normalizer          | Normalizer 先把 Agent Output 变成 Message；Event Service 再根据 Message-to-Event Rule 生成事件。 |
| Message System                   | Event Service 读取 Message，但不替代 Message Routing；它负责将特定 Message 转换为 Runtime Event。     |
| Event Service                    | 本模块核心服务，负责事件注册、校验、发布、队列、订阅、分发、审计。                                                   |
| Action Pipeline                  | Event 可触发 Action Proposal，但 Event 本身不是 Action。                                      |
| State Management Agent           | Event 不直接修改 State；只生成 State Patch Proposal 或调用 State Pipeline 的请求。                  |
| Memory System                    | Event 只把重要事件摘要、降级状态、未解决风险、最终事实交给 Memory Commit Pipeline。                            |
| Context Manager                  | Event 可触发 Context Refresh Request，例如新证据、新状态、新可见消息。                                  |
| Quality Gate Arbiter             | Gate 结果事件化后交给 Controller 决定 continue / repair / block / degrade。                    |
| Trace Replay Audit               | Event 是 Replay 的核心时间线对象。                                                            |
| Permission Runtime               | Event-to-Action、Event-to-Patch 前必须经过 Permission Runtime。                            |
| Artifact Store / Object Registry | Event 可以携带 artifact_ref / object_ref，不直接存储大对象。                                      |

---

## 4. 模块核心职责

| 职责                    | 说明                                                  | 输入                                        | 输出                                    | 触发时机                 | 下游影响                               |
| --------------------- | --------------------------------------------------- | ----------------------------------------- | ------------------------------------- | -------------------- | ---------------------------------- |
| Event Schema Registry | 注册系统基础事件类型与会议类型扩展事件类型                               | meeting_type_template, event_schema       | event_contract                        | Runtime Manifest 编译时 | 约束事件合法性                            |
| Event Normalization   | 将 Runtime Signal / Message / Gate Result 规范化为 Event | raw_signal, message, gate_result          | normalized_event                      | 任何事件进入队列前            | 防止自由文本信号进入 Runtime                 |
| Message-to-Event 转换   | 根据规则把 Message 转为事件                                  | message, stage_policy, visibility_rule    | event_list                            | Message 生成后          | 触发 Action / Gate / Context Refresh |
| Event Queue 管理        | 事件入队、排序、去重、优先级处理                                    | event, priority_policy                    | queued_event                          | Event 发布时            | 决定处理顺序                             |
| Event Dispatch        | 根据订阅规则把事件分发给 Controller / Service / Pipeline        | event, subscription                       | handler_invocation_plan               | Event 出队时            | 触发下游处理                             |
| Event-to-Action 编译    | 把特定事件转为 Action Proposal                             | event, action_policy, permission_snapshot | action_proposal                       | Event Handler 命中时    | 进入 Action Pipeline                 |
| Interrupt Detection   | 识别需要暂停、阻断、人工确认、回滚的事件                                | event, interrupt_policy                   | interrupt_request                     | 高风险事件、冲突事件、权限事件      | 影响 Stage 继续执行                      |
| Context Refresh 触发    | 判断事件是否需要刷新 Context View                             | event, visibility_rule, context_budget    | context_refresh_request               | 新事实、新证据、新状态提交后       | 影响下一次 Agent Invocation             |
| Quality Gate Event 处理 | 将 Gate 结果变成流程信号                                     | gate_result                               | quality_event, controller_instruction | Gate 执行后             | repair / block / degrade           |
| State Patch 请求生成      | 对状态相关事件生成 Patch Proposal 请求                         | event, action_result                      | state_patch_proposal_request          | action.approved 后    | 进入 State Pipeline                  |
| Trace Event 记录        | 记录事件来源、处理过程、结果、失败原因                                 | event, handler_result                     | trace_record                          | 每次事件处理后              | 支持 replay / audit                  |
| Dead-letter 处理        | 不可解析、不可处理、超时事件进入隔离队列                                | invalid_event, error                      | dead_letter_record                    | 事件处理失败时              | 防止 Runtime 崩溃                      |
| Event Replay 支持       | 按事件时间线重放 Runtime                                    | trace_event_log, state_snapshot           | replay_result                         | Debug / Audit 时      | 复现流程决策                             |

---

## 5. 模块不负责什么

| 不负责项                | 应交给谁                                    | 边界说明                                                               |
| ------------------- | --------------------------------------- | ------------------------------------------------------------------ |
| 不负责主持会议             | Meeting Controller                      | Event Service 只返回事件处理结果，不决定完整会议流程。                                 |
| 不负责生成 Agent 内容      | Participant Agent / Service Agent       | Event 不生成观点、方案、角色发言。                                               |
| 不负责 Message Routing | Message System                          | Message Routing 解决谁能看到消息；Event Dispatch 解决哪个 Runtime Handler 处理事件。 |
| 不负责直接修改 State       | State Management Agent / State Pipeline | Event 只能触发 Action Proposal / State Patch Proposal。                 |
| 不负责权限最终裁决           | Permission Runtime                      | Event Service 可请求权限检查，但不应内置全部权限规则。                                 |
| 不负责质量判断本身           | Quality Gate Arbiter / Supervisor Agent | Gate Result 可以被事件化，但 Gate 检查不由 Event Service 直接完成。                 |
| 不负责长期记忆策略           | Memory System                           | Event 只发出 memory_commit_request。                                   |
| 不负责 Artifact 存储     | Artifact Store                          | Event 只携带 artifact_ref。                                            |
| 不负责复杂语义推理           | Service Agent                           | 例如冲突深度分析、风险评估、证据判定，由专门 Service Agent 执行。                           |
| MVP 不负责分布式事件总线      | 后续工程扩展                                  | MVP 可先用内存队列或单进程持久队列。                                               |

---

## 6. 核心概念与数据对象

| 概念                 | 定义                                         | 作用                                   | 生命周期                    | 是否入 State |  是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ------------------ | ------------------------------------------ | ------------------------------------ | ----------------------- | --------: | ----------: | ---------: | -----: |
| Event              | Runtime 中发生的结构化事实或触发信号                     | 驱动流程、Action、Gate、Context             | 从生成到处理完成                |      部分摘要 |      部分重要事件 |          是 |   部分可见 |
| Event Type         | 事件类型，如 `stage.started`、`message.generated` | 事件路由和处理规则匹配                          | Template / Runtime 全周期  |         是 |           否 |          是 |      否 |
| Event Schema       | 事件字段约束                                     | 校验事件合法性                              | Manifest 编译后生效          |         是 |           否 |          是 |      否 |
| Event Envelope     | 包裹事件的元信息                                   | 携带 source、scope、priority、trace_id    | 单次事件生命周期                |         否 |           否 |          是 |      否 |
| Event Payload      | 事件主体数据                                     | 描述事实细节                               | 单次事件生命周期                |        部分 |          部分 |          是 |    视类型 |
| Event Source       | 事件来源，如 Controller、Agent、Gate、User          | 权限、审计、责任归因                           | 单次事件生命周期                |         否 |           否 |          是 |      否 |
| Event Scope        | 事件作用域，如 meeting / stage / turn / agent     | 限定事件影响范围                             | 单次事件生命周期                |         是 |           否 |          是 |      否 |
| Event Queue        | 待处理事件队列                                    | 排序、缓冲、隔离 Runtime 信号                  | Runtime 生命周期            |        可选 |           否 |          是 |      否 |
| Event Handler      | 事件处理器                                      | 将事件转为 instruction / action / request | Runtime / Template 生命周期 |         否 |           否 |          是 |      否 |
| Event Subscription | 订阅规则                                       | 决定哪些模块监听哪些事件                         | Manifest 生命周期           |         是 |           否 |          是 |      否 |
| Event Policy       | 事件优先级、去重、阻断、重试、死信规则                        | 控制事件行为                               | Meeting / Stage 生命周期    |         是 |           否 |          是 |      否 |
| Event Correlation  | 事件关联关系                                     | 串联 Message、Action、Patch、Trace        | 跨多个事件                   |         是 |         可摘要 |          是 |      否 |
| Dead Letter Event  | 处理失败或非法事件                                  | 故障隔离                                 | 到人工处理或清理                |         是 |           否 |          是 |      否 |
| Interrupt Event    | 会暂停或阻断流程的事件                                | 触发中断策略                               | 单次或跨 Stage              |         是 | 重要时入 Memory |          是 |   可见摘要 |
| Audit Event        | 用于审计的事件                                    | 支持 replay / debug / compliance       | 长期                      |         否 |           否 |          是 |      否 |

### 对象层级

```text
EventContract
  └── EventType
      └── EventSchema
          └── EventEnvelope
              ├── EventPayload
              ├── EventSource
              ├── EventScope
              ├── Correlation
              └── TraceContext
```

---

## 7. 输入与输出设计

### 7.1 输入

Event Service 可能接收以下输入：

| 输入                   | 说明                                      |
| -------------------- | --------------------------------------- |
| meeting_id           | 当前会议实例 ID。                              |
| meeting_type         | 当前会议类型，用于加载事件规则。                        |
| stage_id             | 当前 Stage ID。                            |
| turn_id              | Turn Mode 下的轮次 ID。                      |
| agent_id             | 事件关联的 Agent。                            |
| invocation_reason    | Agent 或 Service 被调用的原因。                 |
| current_state        | 当前状态引用，不应直接复制全部 State。                  |
| current_context_view | 当前 Agent 或 Stage 的上下文视图引用。              |
| latest_agent_output  | 最新 Agent 原始输出引用。                        |
| latest_message       | 最新 Message。                             |
| latest_event         | 最新 Event。                               |
| action_proposal      | 已生成的 Action Proposal。                   |
| state_patch_proposal | 已生成的 State Patch Proposal。              |
| permission_snapshot  | 当前权限快照。                                 |
| memory_snapshot      | 当前可用记忆摘要。                               |
| trace_context        | 当前 trace_id / span_id / correlation_id。 |

### 7.2 输出

| 输出                      | 说明                                                |
| ----------------------- | ------------------------------------------------- |
| controller_instruction  | 给 Controller 的流程指令，如 continue、pause、repair、block。 |
| runtime_decision        | 事件处理决策，如 accepted、dropped、deferred、dead_letter。   |
| normalized_object       | 规范化后的 Event / EventEnvelope。                      |
| message                 | 极少数情况下生成系统消息，如 correction_notice。                 |
| event                   | 新发布的事件或派生事件。                                      |
| action_proposal         | 从 Event 编译出的 Action Proposal。                     |
| state_patch_proposal    | 仅作为 proposal，不直接提交。                               |
| context_refresh_request | 请求 Context Manager 刷新 Context View。               |
| quality_gate_request    | 请求 Quality Gate Arbiter 执行检查。                     |
| memory_commit_request   | 请求 Memory System 记录重要摘要。                          |
| trace_record            | 事件处理记录。                                           |
| audit_result            | Replay / Debug 时的审计结果。                            |
| user_visible_summary    | 对用户可见的事件摘要，如“本阶段因证据不足被标记 partial”。                |

---

## 8. Runtime 执行流程

### Step 1：Controller / Runtime Kernel 产生或接收 Runtime Signal

**输入**

```text
stage.start.requested
agent.output.generated
message.created
quality_gate.failed
state.patch.conflict_detected
user.intervention.received
```

**处理**

Controller 不直接处理复杂逻辑，而是把 signal 交给 Event Service。

**输出**

```text
raw_event_input
```

**同步 / 异步**

关键控制事件同步处理；普通观察事件可以异步处理。

---

### Step 2：Event Service 校验事件来源与作用域

**输入**

```text
raw_event_input
permission_snapshot
stage_runtime_context
```

**处理**

检查：

```text
source 是否可信
event_type 是否注册
scope 是否合法
payload 是否满足 schema
correlation_id 是否存在
```

**输出**

```text
event_validation_result
```

**失败处理**

非法事件进入 dead-letter；关键非法事件触发 `runtime.event.invalid_detected`。

---

### Step 3：事件规范化

**输入**

```text
raw_event_input
event_schema
normalization_policy
```

**处理**

补齐：

```text
event_id
timestamp
source
scope
priority
trace_context
causation_id
correlation_id
visibility_scope
```

**输出**

```text
normalized_event
```

---

### Step 4：入队与优先级排序

**输入**

```text
normalized_event
event_policy
```

**处理**

执行：

```text
priority assignment
deduplication
causal ordering
stage_scope isolation
interrupt escalation
```

**输出**

```text
queued_event
```

**是否影响 Stage**

如果是 hard interrupt event，可暂停当前 Stage。

---

### Step 5：订阅匹配与 Handler 选择

**输入**

```text
queued_event
subscription_registry
handler_registry
```

**处理**

确定哪些处理器要被调用：

```text
controller_handler
quality_gate_handler
action_compiler_handler
context_refresh_handler
trace_handler
memory_commit_handler
```

**输出**

```text
handler_invocation_plan
```

---

### Step 6：执行 Event Handler

**输入**

```text
event
current_state_ref
permission_snapshot
policy_context
```

**处理**

不同 Handler 产生不同结果：

```text
controller_instruction
action_proposal
quality_gate_request
context_refresh_request
state_patch_proposal_request
memory_commit_request
```

**失败处理**

Handler 失败不应直接崩溃 Runtime。根据事件等级：

```text
critical → pause / block
normal → degrade / dead-letter
observe_only → trace warning
```

---

### Step 7：生成派生事件

**输入**

```text
handler_result
```

**处理**

例如：

```text
message.generated → event.message.claim_detected
quality.gate.failed → event.stage.repair_required
action.approved → event.state.patch.requested
state.patch.committed → event.context.refresh_requested
```

**输出**

```text
derived_events
```

---

### Step 8：Trace 记录

**输入**

```text
event
handler_result
decision_reason
permission_result
failure_reason
```

**输出**

```text
trace_record
```

Trace 失败时，关键事件必须至少写入 fallback log；非关键事件可以降级。

---

### Step 9：返回 Controller

**输入**

```text
handler_results
derived_events
runtime_decision
```

**输出**

```text
event_service_result:
  decision: continue | pause | repair | block | terminate | degraded_continue
  controller_instruction: ...
```

### 简化流程图

```text
Controller / Runtime Kernel
→ Raw Runtime Signal / Message / Gate Result
→ Event Service Validate
→ Normalize Event Envelope
→ Queue / Prioritize / Deduplicate
→ Match Subscription / Handler
→ Emit Action / Gate / Context / Patch / Memory Request
→ Trace / Audit Record
→ Return Controller Instruction
→ Controller Decides Next Runtime Step
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 调用目的                                                        |
| -------------------- | ----------------------------------------------------------- |
| Meeting 创建时          | 发布 `meeting.created`，初始化事件策略。                               |
| Runtime Manifest 编译时 | 编译事件类型、订阅、Handler、Policy。                                   |
| Stage 启动前            | 发布 `stage.start.requested`，检查是否可启动。                         |
| Agent 调用前            | 发布 `agent.invocation.requested`，触发权限 / Context 检查。          |
| Agent 输出后            | 发布 `agent.output.generated`，触发 Message / Event / Gate。      |
| Message 生成后          | 执行 Message-to-Event 转换。                                     |
| Event 进入队列后          | 排序、去重、阻断、分发。                                                |
| Action 生成后           | 发布 `action.proposed`，触发权限检查。                                |
| State Patch 提交前      | 发布 `state.patch.proposed`，触发冲突 / 事务检查。                      |
| Stage 完成前            | 发布 `stage.completion.requested`，触发 Gate / completion check。 |
| Final Output 前       | 发布 `final_output.requested`，触发最终检查。                         |
| Interrupt 发生时        | 发布 `runtime.interrupt.detected`。                            |
| Replay / Debug 时     | 按事件日志复现决策。                                                  |

### 9.2 Controller 给它什么输入

```yaml
event_service_input:
  meeting_id: "meeting_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_03_evaluation"
  turn_id: null
  source:
    type: "message_system"
    id: "message_system"
  trigger:
    type: "message.created"
    ref: "msg_987"
  latest_message:
    message_id: "msg_987"
    sender_agent_id: "agent_finance"
    message_type: "evaluation_claim"
    content_ref: "artifact://messages/msg_987"
    routing_scope: "stage_scope"
  current_state_ref: "state://meeting_001/v42"
  permission_snapshot_ref: "permission://meeting_001/stage_03/v3"
  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_msg_987"
  policy_context:
    event_policy_profile: "decision_meeting_default"
    stage_policy_profile: "evaluation_stage_policy"
```

### 9.3 它返回什么结果

```yaml
event_service_result:
  runtime_decision: "accepted"
  emitted_events:
    - event_id: "evt_1001"
      event_type: "message.claim_detected"
      priority: "normal"
      scope:
        meeting_id: "meeting_001"
        stage_id: "stage_03_evaluation"
      payload:
        claim_refs:
          - "claim_001"
        evidence_status: "missing"
  controller_instruction:
    action: "invoke_quality_gate"
    gate_ids:
      - "evidence_validation_gate"
    blocking_level: "soft_gate"
  context_refresh_requests:
    - reason: "new_claim_detected"
      target_scope: "stage"
  trace_record_ref: "trace://trace_abc/event/evt_1001"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                   | Controller 行为                       |
| ------------------------ | ----------------------------------- |
| `accepted`               | 继续处理事件或进入下一个 Runtime Step。          |
| `dropped`                | 不影响流程，但写 Trace。                     |
| `deferred`               | 暂缓处理，等待依赖事件或状态提交。                   |
| `dead_lettered`          | 写入 Dead Letter Queue；关键事件触发降级或暂停。   |
| `emit_action_proposal`   | 交给 Action Pipeline。                 |
| `invoke_quality_gate`    | 调用 Quality Gate Arbiter。            |
| `refresh_context`        | 调用 Context Manager。                 |
| `pause_stage`            | 暂停当前 Stage，等待修复或人工确认。               |
| `repair_required`        | 插入 Repair Loop 或调用修复 Service Agent。 |
| `degraded_continue`      | 继续流程，但写 degraded 标记。                |
| `block_stage_completion` | 阻止 Stage 完成。                        |
| `terminate_meeting`      | 由 Controller 执行终止，并记录原因。            |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                        |
| ----------------------- | ------------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 Message 的 type、sender、routing_scope、visibility、content_ref、metadata。 |
| 是否生成 Message            | 一般不生成。只在系统通知、修正提示、用户可见降级摘要时生成 system message。                             |
| 是否修改 Message            | 不修改原 Message。只生成 derived_event 或 annotation。                              |
| 是否决定 Message Routing    | 不决定。Message Routing 属于 Message System。                                    |
| 是否影响 Message Visibility | 间接影响。Event 可触发 visibility_violation 或 context_refresh_request。            |
| 是否影响 Message-to-Event   | 是。Event Service 执行或编排 Message-to-Event 规则。                                |

Message 与 Event 的边界：

```text
Message = 某个 Agent / 系统表达了什么
Event = Runtime 认为发生了什么
```

示例：

```text
Message:
  “我建议选择方案 B，因为成本最低。”

可能转为 Events:
  message.claim_detected
  decision.option_supported
  evidence.requirement_missing
  stage.evaluation_signal_received
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                           |
| --------------------- | ------------------------------------------------------------ |
| 是否订阅 Event            | 是，Event Service 管理订阅关系。                                      |
| 是否发布 Event            | 是，通过 emit_event / emit_derived_event。                        |
| 是否阻断 Event            | 是，非法、越权、重复、过期事件可被 block / drop / dead-letter。                |
| 是否重排 Event            | 是，根据 priority、causality、stage_scope、interrupt_policy 重排。     |
| 是否触发 Interrupt        | 是，高风险、冲突、越权、Gate hard fail 可触发 interrupt。                    |
| 是否交给 Event Service 处理 | 所有 Runtime Event 都应进入 Event Service，不能让 Controller 私自处理复杂事件。 |

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                             |
| -------------------------------------- | -------------------------------------------------------------- |
| 是否生成 Action                            | 可生成 Action Proposal，不生成最终 Action Commit。                       |
| 是否校验 Action                            | 做事件层初筛，正式校验由 Action Pipeline / Permission Runtime 完成。          |
| 是否将 Event 转为 Action                    | 是，通过 Event-to-Action Policy。                                   |
| 是否判断 Action 是否越权                       | 只请求 Permission Check，不替代 Permission Runtime。                   |
| 是否决定 Action 是否可进入 State Patch Pipeline | 可返回建议：allow_to_pipeline / block / need_permission / need_gate。 |

示例：

```text
event: user.intervention.received
→ action_proposal: update_stage_goal
→ permission_check
→ state_patch_proposal
```

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------- |
| 是否生成 Patch       | 只生成 State Patch Proposal Request 或简单 patch_proposal，不直接 commit。                                      |
| 是否校验 Patch       | 做 schema / source / scope 初筛，正式校验由 State Pipeline。                                                   |
| 是否合并 Patch       | 不合并正式 Patch。Patch 合并属于 State Transaction。                                                            |
| 是否回滚 Patch       | 不执行 rollback，只发布 rollback_requested event。                                                           |
| 是否触发 Transaction | 是，通过 `state.transaction.requested`。                                                                  |
| 是否写入各类 State     | 不直接写。只能请求 State Management Agent 写 Meeting / Stage / Turn / Agent / Context / Memory / Output State。 |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                                 |
| -------------------------- | ------------------------------------------------------------------ |
| 是否参与 Context Refresh       | 是，事件是 Context Refresh 的主要触发源。                                      |
| 是否生成 Context View          | 不生成，Context Manager 生成。                                            |
| 是否裁剪上下文                    | 不裁剪，但提供事件依据和 visibility signal。                                    |
| 是否使用 Context Budget        | 间接使用，Context Refresh Request 必须携带 budget_hint。                     |
| 是否依赖 Visibility Permission | 是，事件传播和 Context 刷新必须尊重 visibility_scope。                           |
| 是否防止信息越界                   | 间接防止。发现越界事件后触发 Gate / Repair / Redaction。                          |
| 是否影响 Agent Invocation      | 是，例如 `context.refresh_required` 会阻止下一次 Agent 调用直到 Context View 更新。 |

Context Refresh 示例：

```yaml
context_refresh_request:
  request_id: "ctx_req_001"
  reason: "state.patch.committed"
  target:
    stage_id: "stage_04"
    agent_ids:
      - "agent_strategy"
  visibility_scope: "stage_visible"
  budget_hint:
    max_tokens: 1800
    priority_refs:
      - "state://meeting_001/v43/diff"
      - "event://evt_state_committed"
```

### 11.2 Memory

| 类型                         | 是否写入 Memory | 说明                         |
| -------------------------- | ----------: | -------------------------- |
| 普通 message.generated event |           否 | 只进 Trace。                  |
| Stage started / completed  |         可摘要 | 可写入 Meeting 级进度摘要。         |
| Critical risk event        |           是 | 进入长期或会议级 Memory。           |
| Quality gate failed        |        是，摘要 | 记录降级原因、未解决问题。              |
| State patch committed      |         可摘要 | 重要状态变化进入 Memory。           |
| Dead letter event          |           否 | 进 Trace / Audit，不进 Memory。 |
| Permission denied event    |         可摘要 | 重要越权尝试可进入 Audit Memory。    |
| Final decision event       |           是 | 作为最终输出依据进入 Memory。         |

Memory Commit 时机：

```text
stage.completed
quality.degraded_confirmed
risk.critical_detected
decision.finalized
state.patch.committed
meeting.completed
```

Memory Commit 失败时：

```text
非关键 Memory → degraded_continue
关键 Memory → pause 或 retry once
最终输出 Memory → final_output 标记 memory_commit_failed
```

---

## 12. 和 Permission / Capability 的关系

Event Service 需要检查：

```text
谁能发布事件
谁能订阅事件
谁能看到事件 payload
谁能把事件转成 Action
谁能触发 State Patch
谁能触发 Interrupt
谁能写入 Trace / Memory
```

### 权限表

| 操作                       | 所需权限                                   | 失败处理                                  |
| ------------------------ | -------------------------------------- | ------------------------------------- |
| publish_event            | `event.publish:{event_type}`           | block + trace                         |
| subscribe_event          | `event.subscribe:{event_type}`         | skip subscriber                       |
| read_event_payload       | `event.read:{scope}`                   | payload redaction                     |
| emit_derived_event       | `event.emit_derived:{event_type}`      | block derived event                   |
| convert_event_to_action  | `action.propose:{action_type}`         | block + permission_denied_event       |
| request_state_patch      | `state.patch.propose:{state_scope}`    | block + trace                         |
| trigger_interrupt        | `runtime.interrupt.request`            | escalate to Controller review         |
| trigger_quality_gate     | `quality.gate.request:{gate_id}`       | degrade or block depending gate level |
| request_context_refresh  | `context.refresh.request:{scope}`      | skip refresh + warning                |
| request_memory_commit    | `memory.commit.request:{memory_scope}` | degrade if non-critical               |
| access_cross_stage_event | `event.cross_stage.read`               | redact / block                        |
| replay_event_log         | `trace.replay.read`                    | deny                                  |

权限不足处理策略：

```text
普通事件 → drop / redact / skip
控制事件 → block + trace
状态相关事件 → block + permission_denied_event
高风险事件 → pause + Controller review
用户可见影响 → degraded summary
```

---

## 13. 和 Quality Gate 的关系

Event System 不替代 Quality Gate，但它让 Gate 变成 Runtime 可执行信号。

### Gate 表

| Gate                    | 检查内容                          | 触发时机                       | 失败处理                        |
| ----------------------- | ----------------------------- | -------------------------- | --------------------------- |
| Event Schema Gate       | event_type、payload、scope 是否合规 | Event 入队前                  | invalid → dead-letter       |
| Event Source Gate       | source 是否有发布权限                | Event 发布时                  | block                       |
| Message-to-Event Gate   | Message 是否可转换为有效事件            | Message 生成后                | drop / degraded             |
| Event-to-Action Gate    | Event 是否允许产生 Action           | Action Proposal 前          | block / human review        |
| Permission Gate         | 事件是否越权                        | 事件发布、订阅、转 Action 时         | block / redact              |
| Causality Gate          | 事件因果顺序是否成立                    | 入队排序时                      | defer / reorder             |
| Conflict Gate           | 多个事件是否冲突                      | 并发事件处理前                    | pause / conflict_resolution |
| Interrupt Gate          | 是否触发暂停、回滚、终止                  | 高风险事件出现时                   | pause / terminate           |
| Completion Gate Event   | Stage 完成条件是否满足                | stage.completion.requested | block completion            |
| Final Output Event Gate | 最终输出是否引用未完成事件                 | final_output.requested     | repair / block              |

Gate 失败后的控制动作：

```text
repair_required
degraded_continue
pause_stage
block_stage_completion
rollback_requested
human_review_required
terminate_meeting
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 内容                | 说明                                |
| ----------------------- | --------------------------------- |
| event_received          | 原始事件输入。                           |
| event_normalized        | 规范化结果。                            |
| event_validation_result | schema / permission / scope 校验结果。 |
| queue_decision          | priority、dedup、defer、drop。        |
| handler_matched         | 命中的 Handler / Subscription。       |
| handler_result          | Handler 输出。                       |
| derived_events          | 派生事件列表。                           |
| controller_instruction  | 返回给 Controller 的指令。               |
| permission_result       | 权限判断。                             |
| quality_result          | 关联 Gate 结果。                       |
| failure_reason          | 失败、降级、死信原因。                       |

### 14.2 Trace 粒度

```text
Meeting Event Timeline
  → Stage Event Timeline
    → Turn Event Timeline
      → Agent Invocation Event Timeline
        → Message / Action / State Patch Event Chain
```

### 14.3 Replay 时如何复现

Replay 需要：

```text
initial_state_snapshot
event_log
handler_version
policy_version
permission_snapshot
context_snapshot_ref
random_seed / model_output_ref
```

Replay 不重新让 Agent 自由生成，而是读取已记录的 Message / Output / Event / Action 引用。

### 14.4 Audit 检查什么

```text
事件是否越权发布
事件是否绕过 Handler
Message 是否直接写 State
Action 是否没有 Event 来源
Patch 是否没有 Action 来源
Stage Completion 是否缺少 Gate Event
Final Output 是否引用未提交状态
Dead Letter 是否被忽略
降级原因是否进入最终输出
```

### 14.5 Trace Record 示例

```yaml
event_trace_record:
  trace_id: "trace_abc"
  span_id: "span_evt_1001"
  event_id: "evt_1001"
  event_type: "quality.gate.failed"
  source:
    type: "quality_gate_arbiter"
    id: "evidence_validation_gate"
  scope:
    meeting_id: "meeting_001"
    stage_id: "stage_03"
    turn_id: null
  input_refs:
    - "stage_output://stage_03/draft_02"
    - "gate_result://evidence_validation_gate/result_01"
  validation:
    schema_valid: true
    permission_valid: true
    scope_valid: true
  queue_decision:
    priority: "high"
    deduplicated: false
  handler_results:
    - handler_id: "stage_control_handler"
      result: "repair_required"
  controller_instruction:
    action: "insert_repair_step"
    reason: "missing_evidence_for_key_claims"
  emitted_events:
    - "evt_1002"
  state_patch_refs: []
  memory_commit_refs:
    - "memory_req_45"
  failure: null
  created_at: "runtime_timestamp"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                         | 处理方式                                 |   是否中断 | 是否降级 |    是否写 Trace |    是否用户可见 |
| --------------- | ---------------------------- | ------------------------------------ | -----: | ---: | -----------: | --------: |
| 输入缺失            | schema validation            | block / request repair               |   视关键性 |    是 |            是 |      可见摘要 |
| 输出不合规           | Event Schema Gate            | dead-letter / repair                 |      否 |    是 |            是 |     通常不可见 |
| Message 无法解析    | Message-to-Event Rule failed | drop derived event / mark partial    |      否 |   可选 |            是 |      可见摘要 |
| Event 无法处理      | no handler matched           | dead-letter                          |      否 |    是 |            是 |     不默认可见 |
| Action 越权       | permission denied            | block action proposal                |    可中断 |    是 |            是 |      可见摘要 |
| State Patch 冲突  | conflict check event         | pause / rollback_requested           |      是 |    是 |            是 |        可见 |
| Context 超预算     | context budget check         | compress / defer / partial context   |      否 |    是 |            是 |     不默认可见 |
| Memory 写入失败     | memory commit result         | retry once / degraded_continue       |      否 |    是 |            是 | Final 中可见 |
| Quality Gate 失败 | gate result event            | repair / block / degrade             | 视 Gate |    是 |            是 |        可见 |
| 并发冲突            | causality / version check    | reorder / lock / conflict_resolution |    可中断 |   可选 |            是 |     不默认可见 |
| 权限不足            | permission runtime           | block / redact / human review        |    视类型 |   可选 |            是 |      可见摘要 |
| Trace 写入失败      | trace backend error          | fallback log / pause critical event  | 关键事件中断 |    是 | 尝试写 fallback |     不默认可见 |
| Runtime 超时      | handler timeout              | cancel / dead-letter / degraded      |    可中断 |    是 |            是 |      可见摘要 |

---

## 16. 数据结构设计

### 16.1 EventContract

```yaml
event_contract:
  event_type:
    type: string
    usage: "事件类型，例如 stage.started、message.generated"
    persistence: "state-persisted"
  version:
    type: string
    usage: "事件 schema 版本，用于兼容升级"
    persistence: "state-persisted"
  allowed_sources:
    type: string[]
    usage: "允许发布该事件的 source 类型"
    persistence: "state-persisted"
  required_payload_fields:
    type: string[]
    usage: "payload 必填字段"
    persistence: "state-persisted"
  allowed_scopes:
    type: string[]
    usage: "meeting / stage / turn / agent 等作用域限制"
    persistence: "state-persisted"
  default_priority:
    type: string
    usage: "默认优先级"
    persistence: "runtime-only"
  dispatch_policy:
    type: object
    usage: "订阅与分发策略"
    persistence: "state-persisted"
  trace_required:
    type: boolean
    usage: "是否强制记录 Trace"
    persistence: "state-persisted"
```

### 16.2 EventEnvelope

```yaml
event_envelope:
  event_id:
    type: string
    usage: "事件唯一 ID"
    persistence: "trace-only"
  event_type:
    type: string
    usage: "事件类型"
    persistence: "trace-only"
  source:
    type: object
    usage: "事件来源，例如 controller / message_system / quality_gate"
    persistence: "trace-only"
  scope:
    type: object
    usage: "事件作用域，限定影响范围"
    persistence: "trace-only"
  payload:
    type: object
    usage: "事件主体内容；大对象只放 ref"
    persistence: "trace-only / state-persisted-by-policy"
  priority:
    type: string
    usage: "critical / high / normal / low / observe_only"
    persistence: "runtime-only"
  causation_id:
    type: string
    usage: "导致本事件的上游事件 ID"
    persistence: "trace-only"
  correlation_id:
    type: string
    usage: "关联同一链路中的 Message / Action / Patch"
    persistence: "trace-only"
  visibility_scope:
    type: string
    usage: "哪些模块或 Agent 可见"
    persistence: "trace-only"
  trace_context:
    type: object
    usage: "trace_id / span_id"
    persistence: "trace-only"
  created_at:
    type: string
    usage: "Runtime 时间戳"
    persistence: "trace-only"
```

### 16.3 EventServiceResult

```yaml
event_service_result:
  runtime_decision:
    type: string
    usage: "accepted / dropped / deferred / dead_lettered"
    persistence: "trace-only"
  controller_instruction:
    type: object
    usage: "给 Controller 的流程控制建议"
    persistence: "trace-only / state-persisted-if-critical"
  emitted_events:
    type: array
    usage: "派生事件"
    persistence: "trace-only"
  action_proposals:
    type: array
    usage: "从事件生成的 Action Proposal"
    persistence: "state-persisted-after-validation"
  context_refresh_requests:
    type: array
    usage: "请求刷新 Context View"
    persistence: "runtime-only / trace-only"
  quality_gate_requests:
    type: array
    usage: "请求质量检查"
    persistence: "runtime-only / trace-only"
  memory_commit_requests:
    type: array
    usage: "请求写入 Memory"
    persistence: "memory-persisted-after-commit"
  trace_record_ref:
    type: string
    usage: "事件处理 Trace 引用"
    persistence: "trace-only"
  user_visible_summary:
    type: string
    usage: "需要展示给用户的摘要"
    persistence: "output-state-if-visible"
```

### 16.4 EventSubscription

```yaml
event_subscription:
  subscription_id:
    type: string
    usage: "订阅 ID"
    persistence: "state-persisted"
  event_type_pattern:
    type: string
    usage: "订阅事件类型，可支持 pattern"
    persistence: "state-persisted"
  scope_filter:
    type: object
    usage: "只订阅 meeting / stage / turn / agent 范围内事件"
    persistence: "state-persisted"
  handler_id:
    type: string
    usage: "命中的事件处理器"
    persistence: "state-persisted"
  priority:
    type: string
    usage: "handler 执行优先级"
    persistence: "runtime-only"
  failure_policy:
    type: string
    usage: "handler 失败时 block / degrade / skip / dead-letter"
    persistence: "state-persisted"
```

---

## 17. API / Interface 设计

| API                                       | 输入                                       | 输出                      | 调用方                             | 失败处理                                |
| ----------------------------------------- | ---------------------------------------- | ----------------------- | ------------------------------- | ----------------------------------- |
| `register_event_contract(...)`            | event_type, schema, policy               | event_contract_ref      | Manifest Compiler               | schema 冲突则编译失败                      |
| `validate_event(...)`                     | raw_event, contract, permission_snapshot | validation_result       | Controller / Event Runtime      | invalid → dead-letter               |
| `normalize_event(...)`                    | raw_event_input, trace_context           | event_envelope          | Event Service                   | 缺关键字段则 block                        |
| `emit_event(...)`                         | event_envelope                           | event_id, queue_result  | Controller / Service Module     | queue fail → fallback log           |
| `convert_message_to_events(...)`          | message, conversion_rule                 | event_list              | Message System / Controller     | parse fail → no_event + trace       |
| `enqueue_event(...)`                      | normalized_event, priority_policy        | queue_ref               | Event Service                   | critical queue fail → pause runtime |
| `dispatch_event(...)`                     | queued_event, subscription_registry      | handler_results         | Runtime Kernel                  | handler fail 按 failure_policy       |
| `compile_event_to_action(...)`            | event, action_policy                     | action_proposal         | Action Pipeline / Event Handler | permission missing → block          |
| `request_context_refresh_from_event(...)` | event, visibility_policy                 | context_refresh_request | Context Manager                 | budget fail → compressed refresh    |
| `record_event_trace(...)`                 | event, handler_result                    | trace_record_ref        | Trace Service                   | fallback trace                      |
| `move_to_dead_letter(...)`                | event, failure_reason                    | dead_letter_ref         | Event Service                   | critical dead-letter 通知 Controller  |
| `replay_event_timeline(...)`              | event_log, state_snapshot                | replay_result           | Trace Replay Audit              | version mismatch → audit warning    |
| `audit_event_chain(...)`                  | correlation_id                           | audit_result            | Audit Tool                      | missing link → violation report     |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                                        | 特殊规则                   | 输出影响              |
| ------ | ------------------------------------------------------------- | ---------------------- | ----------------- |
| 创意推进   | 将 idea.generated、idea.clustered、convergence.requested 事件化     | 发散阶段不允许过早评价事件驱动收敛      | 输出包含创意来源、收敛路径     |
| 方案评审   | 将 claim、risk、score、objection 事件化                              | 证据缺失触发 evidence_gate   | 输出包含证据状态和风险事件     |
| 红队挑战会议 | 将 attack_found、vulnerability_detected、mitigation_required 事件化 | 高危风险事件可 hard interrupt | 输出包含攻击链与修复事件      |
| 剧情推演   | 将 action、reaction、world_state_changed 事件化                     | 因果顺序和时间线事件强校验          | 输出包含剧情事件链         |
| 决策会议   | 将 option_supported、criteria_scored、decision_ready 事件化         | 决策前必须完成风险与证据事件         | 输出包含决策事件路径        |
| 历史人物扮演 | 将 timeline_boundary_violation、character_statement 事件化         | 认知越界事件触发修复或阻断          | 输出标注时间线与认知边界      |
| 沙盒推演   | 将 actor_action、environment_response、state_delta 事件化           | State Patch 冲突事件强事务处理  | 输出包含状态演化链         |
| 头脑风暴   | 将 idea_added、duplicate_detected、novelty_signal 事件化            | 重复过高触发发散修复             | 输出包含 idea pool 演化 |
| 小说人物模拟 | 将 character_belief_changed、private_info_violation 事件化         | 角色私有认知事件必须隔离可见性        | 输出包含人物认知变化链       |
| 宣发方案评价 | 将 brand_risk、audience_mismatch、compliance_issue 事件化           | 严重合规事件触发 No-Go         | 输出包含风险、证据、建议路径    |

适配方式：

```text
同一 Event Runtime
+ 不同 Meeting Type Event Profile
+ 不同 Message-to-Event Rule
+ 不同 Event-to-Action Policy
+ 不同 Gate Subscription
+ 不同 Visibility / Permission Contract
```

最依赖该模块的会议类型：

```text
沙盒推演
剧情推演
小说人物模拟
历史人物扮演
红队挑战会议
决策会议
宣发方案评价
```

因为这些类型高度依赖状态变化、认知边界、风险事件和可回放因果链。

---

## 19. 运行示例

### 示例 1：正常路径 —— 决策会议中 Agent 评价方案

#### 输入

```text
用户要在三个产品方案中做决策。
当前 Stage：方案多维评价 Stage。
财务 Agent 输出：方案 B 成本最低，但上线速度慢。
```

#### 当前 Stage

```text
stage_03_option_evaluation
```

#### 触发原因

```text
agent.output.generated
→ message.created
→ Message-to-Event
```

#### 模块处理过程

```text
1. Agent Output Normalizer 生成 Message。
2. Event Service 读取 Message。
3. Message-to-Event Rule 识别出：
   - claim_detected
   - option_evaluated
   - risk_signal_detected
4. Event Service 生成三个 Event。
5. option_evaluated 触发 scoring_action_proposal。
6. risk_signal_detected 触发 risk_gate_request。
7. claim_detected 触发 evidence_validation_gate。
8. 所有事件写入 Trace。
```

#### 输出对象

```yaml
emitted_events:
  - event_type: "decision.option_evaluated"
    payload:
      option_id: "option_b"
      dimension: "cost"
      sentiment: "positive"
  - event_type: "decision.risk_signal_detected"
    payload:
      option_id: "option_b"
      risk_type: "delivery_delay"
  - event_type: "message.claim_detected"
    payload:
      claim: "方案 B 成本最低"
      evidence_status: "pending"
quality_gate_requests:
  - gate_id: "evidence_validation_gate"
  - gate_id: "risk_coverage_gate"
controller_instruction:
  action: "continue_with_gate"
```

#### 对 Controller 的影响

```text
Controller 继续当前 Stage，但在 Stage 完成前必须等待 evidence_gate 与 risk_gate 结果。
```

#### 对 State / Memory / Trace 的影响

```text
State：暂不修改，只产生 score_action_proposal。
Memory：不立即写入。
Trace：记录 Message → Event → Gate Request 链路。
```

#### 最终结果

```text
Stage 继续执行；方案 B 的成本优势和延期风险进入结构化评价链。
```

---

### 示例 2：异常 / 冲突 / 降级路径 —— 小说人物模拟中角色使用未来信息

#### 输入

```text
当前会议类型：小说人物模拟。
当前 Stage：角色行动推演。
角色 Agent 输出：“我知道三章后敌人会背叛我，所以我要提前杀他。”
```

#### 当前 Stage

```text
stage_04_character_action_simulation
```

#### 触发原因

```text
message.created
→ cognitive_boundary_check
→ timeline_violation_event
```

#### 模块处理过程

```text
1. Message System 生成角色发言 Message。
2. Event Service 执行 Message-to-Event。
3. 识别出 action_intent_detected。
4. Context Boundary Rule 检查该角色当前章节认知。
5. 发现“三章后敌人会背叛”不在该角色可见信息内。
6. 生成 cognitive_boundary.violation_detected。
7. 该事件优先级为 high。
8. 触发 Quality Gate：cognitive_boundary_gate。
9. Gate 返回 hard_fail。
10. Event Service 返回 block_current_message + repair_required。
```

#### 输出对象

```yaml
emitted_events:
  - event_type: "cognitive_boundary.violation_detected"
    priority: "high"
    payload:
      agent_id: "character_agent_liu"
      violation_type: "future_knowledge_leak"
      invalid_knowledge_ref: "future_chapter_knowledge"
      message_ref: "msg_456"
controller_instruction:
  action: "repair_required"
  block_message_commit: true
  repair_strategy:
    type: "regenerate_agent_output"
    constraints:
      - "remove_future_knowledge"
      - "use_only_current_character_context"
state_patch_proposals: []
trace_record_ref: "trace://evt_9001"
user_visible_summary: "本轮角色输出因使用未来信息被拦截并要求重生成。"
```

#### 对 Controller 的影响

```text
Controller 不允许该 Message 进入 Turn Output。
Controller 调用 Agent Invocation Gateway 重新生成角色输出。
当前 Stage 不完成，但不终止 Meeting。
```

#### 对 State / Memory / Trace 的影响

```text
State：写入 Stage degraded warning 或 violation summary，但不修改角色状态。
Memory：不写入长期 Memory，避免污染角色记忆。
Trace：完整记录违规原因、消息引用、Gate 结果。
```

#### 最终结果

```text
系统避免小说人物 Agent 获得未来知识，保持认知边界；该 Stage 被标记为 repaired。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. 基础 EventEnvelope。
2. 系统基础 Event Type：
   - meeting.created
   - stage.started
   - stage.completed
   - agent.invocation.requested
   - agent.output.generated
   - message.created
   - quality.gate.passed
   - quality.gate.failed
   - action.proposed
   - state.patch.proposed
   - state.patch.committed
   - runtime.error
3. Event Schema 校验。
4. 简单 Event Queue。
5. Message-to-Event 基础规则。
6. Event-to-Action 基础规则。
7. Controller Instruction 返回。
8. Trace Record。
9. Dead Letter Queue。
10. Permission Runtime 接入点。
```

### 20.2 MVP 可以不做

```text
1. 分布式事件总线。
2. 复杂并发重排。
3. 多 Timeline 分支。
4. 高级订阅 DSL。
5. 可视化 Event Debugger。
6. 自动因果图。
7. 复杂 Event Replay。
8. 跨会议事件共享。
9. 事件压缩。
10. 多租户事件隔离。
```

### 20.3 MVP 数据结构

```yaml
mvp_event:
  event_id: string
  event_type: string
  meeting_id: string
  stage_id: string | null
  turn_id: string | null
  source_type: string
  source_id: string
  payload: object
  priority: "critical | high | normal | low"
  correlation_id: string
  trace_id: string
  created_at: string

mvp_event_result:
  decision: "accepted | dropped | dead_lettered"
  controller_action: "continue | pause | repair | block | degraded_continue"
  emitted_events: string[]
  action_proposals: object[]
  trace_ref: string
```

### 20.4 MVP Runtime 流程

```text
Controller receives signal
→ EventService.normalize_event
→ EventService.validate_event
→ EventService.enqueue_event
→ EventService.dispatch_event
→ Handler returns controller_instruction
→ Controller executes next step
→ TraceService.record
```

### 20.5 MVP 验收标准

| 验收项                  | 标准                                                |
| -------------------- | ------------------------------------------------- |
| Event 不绕过 Controller | 所有关键 Runtime 信号必须进入 Event Service。                |
| Message 不直达 Action   | Message 必须先转 Event。                               |
| Event 不直写 State      | Event 只能生成 Action / Patch Proposal。               |
| Gate 结果可驱动流程         | quality.gate.failed 能触发 repair / block / degrade。 |
| Trace 可复现链路          | 能看到 Message → Event → Action → Patch 的引用链。        |
| 非法事件可隔离              | invalid event 进入 Dead Letter，不导致 Runtime 崩溃。      |
| 支持三类会议               | 至少支持头脑风暴、方案评审、小说人物模拟。                             |

---

## 21. 完整版扩展方向

| 扩展方向             | 说明                                                        |
| ---------------- | --------------------------------------------------------- |
| 并发               | 支持多个 Agent 并发输出事件的 causal ordering、conflict detection。    |
| 分支 Timeline      | 剧情推演、沙盒推演中支持分支事件流。                                        |
| 多候选方案            | 每个候选方案形成独立 event chain。                                   |
| 回滚               | 支持 rollback_requested、rollback_completed、rollback_failed。 |
| 权限系统             | 细粒度 event publish / subscribe / payload read 权限。          |
| 可视化调试            | Event Timeline、Event Graph、Handler Chain、State Diff View。 |
| Replay           | 从 Event Log 重放 Runtime。                                   |
| 审计               | 检查是否存在绕过事件层的 Action / Patch。                              |
| 质量门禁             | Gate 订阅事件自动执行。                                            |
| Memory Commit    | 事件摘要智能进入 Memory。                                          |
| Trace 压缩         | 长会议中压缩低价值事件。                                              |
| Artifact 管理      | Event Payload 使用 artifact_ref 引用大对象。                      |
| Runtime Patch    | 用户干预或系统修复以事件形式注入 Runtime。                                 |
| Impact Analysis  | 分析某事件影响了哪些 Action、State、Output。                           |
| Event DSL        | 用配置定义事件转换和订阅规则。                                           |
| Event Versioning | 支持 schema 演进和旧事件兼容。                                       |

---

## 22. 工程落地建议

### 22.1 模块形态

```text
推荐形态：
Runtime Component + Protocol Layer + Policy Service + Event Store

不推荐做成：
单一 Agent
单纯消息队列
Controller 内部工具函数
Prompt 规则片段
```

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务。
作为 Runtime Kernel 内部模块即可。
```

完整版：

```text
可以拆成独立 Event Runtime Service，尤其在支持并发、多会议实例、可视化调试、Replay 时。
```

### 22.3 是否需要持久化

| 内容                     | 持久化建议                 |
| ---------------------- | --------------------- |
| Event Contract         | Template Store        |
| Active Event Policy    | Meeting State         |
| Event Log              | Trace Store           |
| Event Queue            | MVP 可内存；完整版持久化        |
| Dead Letter            | Audit Store           |
| Critical Event Summary | Meeting / Stage State |
| Memory-worthy Event    | Memory System         |

### 22.4 是否需要缓存

需要 Runtime Cache：

```text
event_contract_cache
subscription_cache
handler_registry_cache
permission_snapshot_cache
recent_event_dedup_cache
```

### 22.5 是否需要事件驱动

必须需要。该模块本身就是事件驱动 Runtime 的核心层。

### 22.6 是否需要事务

Event 本身不一定事务化，但以下链路需要事务：

```text
Event → Action → State Patch → Commit
```

事件处理应记录 causation_id 和 transaction_id。

### 22.7 是否需要异步执行

| 事件类型                    | 处理方式                |
| ----------------------- | ------------------- |
| stage.start.requested   | 同步                  |
| state.patch.proposed    | 同步                  |
| quality.gate.failed     | 同步或阻断式              |
| message.created         | 可同步转事件              |
| trace.recorded          | 可异步，但关键事件需 fallback |
| memory.commit.requested | 可异步                 |
| observe_only event      | 异步                  |

### 22.8 是否需要测试桩

必须需要：

```text
mock_controller
mock_event_queue
mock_permission_runtime
mock_quality_gate
mock_state_pipeline
mock_context_manager
mock_trace_store
```

### 22.9 是否需要可视化 Debug

完整版强烈需要：

```text
Event Timeline
Event Graph
Message → Event → Action → Patch Chain
Dead Letter Panel
Interrupt Panel
Gate Event Panel
Replay Panel
```

### 22.10 推荐工程结构

```text
/modules/event-system/
  index.ts
  types.ts
  contracts.ts
  registry.ts
  runtime.ts
  queue.ts
  dispatcher.ts
  normalizer.ts
  validator.ts
  message-to-event.ts
  event-to-action.ts
  interrupt-policy.ts
  subscription.ts
  dead-letter.ts
  trace.ts
  replay.ts
  audit.ts
  policies/
    base-event-policy.ts
    meeting-type-event-policy.ts
    priority-policy.ts
    dedup-policy.ts
    causality-policy.ts
  handlers/
    stage-event-handler.ts
    agent-event-handler.ts
    message-event-handler.ts
    quality-event-handler.ts
    action-event-handler.ts
    state-event-handler.ts
    context-event-handler.ts
    memory-event-handler.ts
  tests/
    event-normalizer.test.ts
    message-to-event.test.ts
    event-dispatch.test.ts
    permission-denied.test.ts
    dead-letter.test.ts
    replay.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                       |
| ----------------------------------------- | ---: | ------------------------------------------------------------------------ |
| Stage-driven                              |    是 | Stage 启动、完成、阻断、降级、跳转都通过事件表达，但由 Controller 执行。                            |
| Controller 轻量调度                           |    是 | Controller 调用 Event Service 获取处理结果，不内置全部事件逻辑。                            |
| Service / Participant 分离                  |    是 | Event Service 是 Runtime Component，不是 Participant Agent。                  |
| Agent Output 不直写 State                    |    是 | Agent Output → Message → Event → Action Proposal → State Patch Pipeline。 |
| Message / Event / Action / State Patch 分层 |    是 | 明确 Message 表达、Event 事实、Action 意图、Patch 修改。                               |
| Context 动态刷新且不污染                          |    是 | Event 触发 Context Refresh，并依赖 visibility_scope。                           |
| Permission / Capability 受控                |    是 | 发布、订阅、读取、转 Action、触发 Patch 都有权限检查。                                       |
| Quality Gate 过程化                          |    是 | Gate Result 事件化，并能驱动 repair / block / degrade。                           |
| Trace / Replay 可用                         |    是 | Event 是 Replay Timeline 的核心对象。                                           |
| Memory Commit 受控                          |    是 | 只有重要事件摘要通过 Memory Commit Request 写入 Memory。                              |
| 可降级、可中断、可回滚                               |    是 | 支持 dead-letter、interrupt、rollback_requested、degraded_continue。           |
| 可工程落地                                     |    是 | 提供了数据结构、API、Runtime 流程、MVP、工程目录和测试桩。                                     |

---

# 最终总结

Event System 与 Event Service 的本质是：

```text
Multi-Agent Meeting Runtime 的事件事实层、流程触发层和审计时间线层。
```

它把 Runtime 中的所有关键变化统一表达为 Event：

```text
Message 不是 Event
Event 不是 Action
Action 不是 State Patch
State Patch 不是 Commit
```

它解决的核心问题是：

```text
让多 Agent 系统从“不可控发言流”变成“可验证、可路由、可追踪、可回放、可降级、可恢复的事件驱动 Runtime”。
```

MVP 阶段只需要做到：

```text
基础事件类型
EventEnvelope
Message-to-Event
Event Queue
Event Dispatch
Event-to-Action
Trace
Dead Letter
Controller Instruction
```

完整版再扩展：

```text
并发事件处理
分支 Timeline
Replay Audit
复杂权限
可视化调试
事件压缩
Artifact 引用
Impact Analysis
```

这个模块应作为 Runtime Kernel 的核心基础模块之一，并且是后续 `Message-to-Event 转换规则设计`、`Action 与 State Patch Pipeline 设计`、`Event Handling 与 Interrupt Policy 设计`、`Trace Replay Audit 设计` 的共同前置基础。
