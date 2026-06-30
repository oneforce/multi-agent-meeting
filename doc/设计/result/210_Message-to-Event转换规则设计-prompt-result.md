下面是完整的 **210_Message-to-Event转换规则设计 模块设计文档**。

# 210_Message-to-Event转换规则设计 模块设计文档

---

## 1. 模块一句话定义

**Message-to-Event 转换规则模块是 Multi-Agent Meeting Runtime 中位于 Message System 与 Event Service 之间的协议转换层，用于把 Agent / Runtime 产生的结构化 Message 转换为可被 Runtime 调度、审计、触发下游流程的 Event，从而避免自然语言消息直接驱动流程、污染 State 或绕过 Controller。**

更精确地说：

```text
Agent Output
→ Output Protocol / Normalizer
→ Message
→ Message-to-Event Rule Engine
→ Event
→ Event Service / Event Queue
→ Controller Decision
→ Action Proposal / State Patch Pipeline
```

该模块的核心定位不是“理解聊天内容”，而是**把已经协议化的 Message 派生为 Runtime 可处理的事实事件与触发信号**。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Message-to-Event 转换规则时的问题                                                      |
| ----------------------------- | --------------------------------------------------------------------------------- |
| 流程控制问题                        | Controller 只能直接读 Message 文本或 Message Payload 来判断流程推进，导致 Stage 逻辑被自然语言污染，流程控制不可预测。 |
| Agent 输出不可控问题                 | Participant Agent 的一句话可能被误认为“结论”“决策”“状态变更”“阶段完成”，系统退化成自由群聊。                       |
| State 污染问题                    | Message 中的观点、建议、假设、角色发言可能被错误写入 State，破坏 State 的事实性、一致性和可回滚性。                      |
| Message / Event / Action 混乱问题 | Message 被同时当作通信、触发器、操作意图和状态变更依据，导致协议层失去边界。                                        |
| Context 污染问题                  | 未经事件化的 Message 直接进入 Context View，可能让后续 Agent 看到越权信息、误信假设、引用未确认内容。                 |
| Trace / Replay 不可用问题          | Replay 时无法解释“为什么这条消息触发了下一步动作”，只能回放文本，不能复现 Runtime 决策。                             |
| 质量门禁缺失问题                      | Quality Gate 无法在 Message→Event 边界前置检查，例如无法识别空洞消息、越权状态声明、非法阶段完成请求。                 |
| 工程扩展困难问题                      | 不同会议类型会在 Controller 中硬编码大量 message parsing 逻辑，后续扩展新会议类型、新事件类型、新策略时容易失控。           |

### 2.2 它解决的核心矛盾

| 核心矛盾                         | 本模块的解决方式                                                                    |
| ---------------------------- | --------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime        | 只接收 Normalizer 产出的结构化 Message，不直接解析原始自然语言；通过规则转换为 Event。                    |
| Agent 自主性 vs 系统可控性           | Agent 可以表达观点，但只有符合转换规则的 Message 才能产生 Runtime Event。                         |
| 流程灵活性 vs 状态一致性               | 会议类型可配置转换规则，但 Event 仍进入统一 Event Service 与 State Pipeline。                   |
| 上下文充分性 vs 认知隔离               | Message 不直接进入全局上下文；先转换为带 visibility、scope、confidence、evidence 的 Event。      |
| 并发执行 vs 事务安全                 | 多个 Message 可并发转换为 Event，但 Event 入队、排序、去重、合并由 Event Service 与 Controller 处理。 |
| 质量判断 vs Controller 轻量化       | 转换规则和 Gate 独立于 Controller；Controller 只解释模块返回的 runtime_instruction。          |
| Participant 发言 vs Runtime 事实 | Participant Agent 的表达只是一条 Message；只有转换后的 Event 才是 Runtime 发生过的可处理事实。        |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

该模块主要属于：

```text
Protocol 层
Message / Event 层
Runtime Kernel 支撑层
Quality Gate 前置层
Trace / Audit 层
Permission / Capability 协作层
```

它不是：

```text
Participant Agent
State Management Agent
Memory System
最终输出生成器
Controller 本体
```

推荐命名：

```text
Message-to-Event Rule Engine
Message Event Derivation Layer
Message Event Compiler
```

其中最准确的工程命名是：

```text
MessageEventDerivationEngine
```

因为它不是简单转换格式，而是根据规则从 Message 派生 Runtime Event。

### 3.2 与系统对象关系

| 对象                               | 关系                                                                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Message 生成后调用该模块；模块返回 event_bundle、runtime_instruction、gate_result；Controller 决定是否继续 Stage、暂停、降级或交给 Event Service。 |
| Runtime Kernel                   | Runtime Kernel 提供统一调用入口、trace_context、permission_snapshot、runtime_clock；本模块作为 Kernel 的协议子组件运行。                                  |
| Stage Runtime                    | Stage Runtime 提供 stage_id、stage_contract、allowed_event_types、completion_rule；模块根据当前 Stage 约束判断 Message 是否可转 Event。              |
| Turn Runtime                     | Turn Mode 中每轮 Agent 输出都会产生 Message；模块可按 turn_scope 派生 turn-level event，例如 turn.claim.added、turn.issue.raised。                   |
| Agent Invocation Gateway         | 不直接调用 Agent；但转换结果可能触发 context_refresh_request，影响下一次 Agent Invocation 的 Context View。                                            |
| Agent Output Normalizer          | 强依赖上游；Normalizer 把原始 Agent Output 转成 Message，本模块只处理 Message，不处理裸文本。                                                             |
| Message System                   | 读取 Message、Message Contract、routing、visibility、metadata；通常不修改原 Message，只生成转换记录和派生 Event。                                        |
| Event Service                    | 下游消费者；本模块生成 EventBundle 后交给 Event Service 入队、排序、去重、分发。                                                                          |
| Action Pipeline                  | 不直接生成正式 Action；可生成 action_intent_detected event，由 Event-to-Action 模块进一步转 Action Proposal。                                       |
| State Management Agent           | 不直接调用；如果 Event 后续变为 State Patch，最终仍由 State Management Agent 校验和提交。                                                              |
| Memory System                    | 不直接写长期 Memory；可生成 memory_candidate_detected event 或 memory_commit_request，由 Memory Commit Pipeline 判断。                          |
| Context Manager                  | 协作关系；转换结果可触发 context_refresh_request，但不直接生成最终 Context View。                                                                     |
| Quality Gate Arbiter             | 协作关系；本模块可触发 MessageEvent Gate，例如可解析性、权限、事件合法性、证据完整性。                                                                            |
| Trace Replay Audit               | 强依赖；每次转换必须写 trace，支持 Replay 复现 Message 如何变成 Event。                                                                              |
| Permission Runtime               | 调用权限检查，判断 agent / stage / message 是否允许产生某类 Event。                                                                               |
| Artifact Store / Object Registry | 不直接依赖；当 Message 引用 artifact/object 时，本模块只校验引用并把 refs 透传到 Event。                                                                 |

---

## 4. 模块核心职责

| 职责                     | 说明                                                                                                 | 输入                                              | 输出                                 | 触发时机            | 下游影响                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ---------------------------------- | --------------- | --------------------------------------------------- |
| Message 合法性检查          | 检查 Message 是否符合 message_contract、stage_scope、source_agent、payload_schema。                          | latest_message、stage_contract、message_schema    | validation_result                  | Message 生成后     | 不合法则 block / degrade / trace，不进入 Event Service。     |
| 转换规则匹配                 | 根据 meeting_type、stage_type、message_type、speech_act、metadata 匹配可用转换规则。                              | message、rule_registry、stage_policy              | matched_rules                      | Message 通过基础校验后 | 决定会产生哪些 Event。                                      |
| Event 派生               | 将 Message 中的 claim、issue、risk、decision_candidate、completion_signal 等派生为 Event。                     | message、matched_rules                           | event_bundle                       | 规则匹配后           | Event Service 入队，Controller 后续解释。                   |
| Event 类型约束             | 确认当前 Stage 是否允许产生该类 Event，例如 final_decision 只能在收敛或最终 Stage 产生。                                     | event_bundle、stage_allowed_events               | filtered_event_bundle              | Event 派生后       | 非法 Event 被丢弃、降级或转为 observation event。               |
| 权限检查                   | 检查 source_agent 是否有能力触发某类 runtime event，例如 stage_completion_candidate。                             | permission_snapshot、agent_capability、event_type | permission_result                  | Event 入队前       | 越权 Event 被 block，必要时触发 quality_gate 或 human_review。 |
| 可见性继承与裁剪               | 从 Message visibility / routing 推导 Event visibility，避免 Event 泄露到不该可见的 Context View。                 | message_visibility、visibility_policy            | event_visibility                   | Event 构造时       | 影响 Context Refresh 和后续 Agent 可见内容。                  |
| Quality Gate 触发        | 对空洞消息、无证据 claim、冲突 claim、非法 completion signal 触发 Gate。                                             | message、event_bundle、quality_policy             | quality_gate_request / gate_result | Event 入队前或入队后   | Gate 失败可能 repair、degrade、interrupt、block。           |
| Runtime Instruction 生成 | 告诉 Controller 该如何处理转换结果，例如 continue、wait_event_service、interrupt、degrade_stage。                    | conversion_result、gate_result                   | controller_instruction             | 模块返回前           | Controller 据此推进或暂停 Stage。                           |
| Trace 记录               | 记录 Message→Event 的输入、规则、权限、Gate、输出、失败原因。                                                           | trace_context、message、events                    | trace_record                       | 每次转换            | 支持 Replay、Audit、Debug。                              |
| 去重与幂等 Key 生成           | 为转换结果生成 idempotency_key，防止同一 Message 重复转换导致重复 Event。                                               | message_id、rule_id、turn_id                      | idempotency_key                    | Event 构造时       | Event Service 可基于 key 去重。                           |
| 事件严重性分级                | 给 Event 标注 severity / priority，例如 info、warning、blocking、interrupt。                                 | message metadata、rule policy                    | event_priority                     | Event 派生时       | 影响 Event Queue 排序与 Controller 响应策略。                 |
| 下游请求声明                 | 不直接生成 Action / Patch，但可输出 action_derivation_request、context_refresh_request、memory_commit_request。 | event_bundle、stage_policy                       | downstream_requests                | 模块返回时           | 交由对应 Pipeline 继续处理。                                 |

---

## 5. 模块不负责什么

| 不负责事项                | 应由谁负责                                         | 边界原因                                                     |
| -------------------- | --------------------------------------------- | -------------------------------------------------------- |
| 不解析原始 Agent 自然语言输出   | Agent Output Normalizer                       | 本模块只处理结构化 Message，避免 NLP parsing 与事件协议耦合。                |
| 不决定下一位 Agent 谁发言     | Controller / Agent Invocation Scheduler       | 转换结果可提供信号，但调度权在 Controller。                              |
| 不直接生成最终 Stage Output | Stage Output Synthesizer / Controller         | Event 可作为输出素材，但不是最终报告。                                   |
| 不直接修改 State          | State Patch Pipeline / State Management Agent | 遵守 State 只能通过受控 Pipeline 修改。                             |
| 不直接写长期 Memory        | Memory Commit Pipeline                        | Message→Event 只是事实化，不判断长期价值。                             |
| 不执行 Action           | Action Pipeline / Tool Runtime                | Event 表示“发生了某事”，Action 表示“要做某事”，两者必须分层。                  |
| 不负责 Event 队列排序与分发    | Event Service                                 | 本模块生成 EventBundle，Event Service 管理队列与订阅。                 |
| 不负责权限体系定义            | Permission Runtime / Capability Registry      | 本模块只调用权限快照进行检查。                                          |
| 不负责所有 Quality 判断     | Quality Gate Arbiter                          | 本模块只触发和消费与 Message→Event 有关的 Gate。                       |
| 不负责 Artifact 存储      | Artifact Store / Object Registry              | 只校验和透传 artifact_ref。                                     |
| 不负责跨 Stage 流程跳转决策    | Meeting Controller                            | 模块可返回 instruction，但最终解释由 Controller 完成。                  |
| MVP 不负责复杂语义推理        | 后续 Rule Engine / Service Agent                | MVP 应基于 message_type、payload_schema、stage_policy 做确定性转换。 |

不能让它做的事情：

```text
错误设计：
Message-to-Event 模块直接看 Agent 发言：
“我认为方案 A 最好，所以立即修改 decision_state.best_option = A”

正确设计：
Message → decision_candidate_raised Event
Event → Action Proposal
Action → State Patch Proposal
Permission / Conflict / Transaction
Commit
```

---

## 6. 核心概念与数据对象

| 概念                            | 定义                                                                           | 作用                               | 生命周期                      | 是否入 State                       | 是否入 Memory              | 是否进入 Trace    | 是否用户可见                |
| ----------------------------- | ---------------------------------------------------------------------------- | -------------------------------- | ------------------------- | ------------------------------- | ----------------------- | ------------- | --------------------- |
| Source Message                | 已通过 Message System 创建的结构化 Message。                                           | 转换输入。                            | Message 生命周期内持久。          | 否，State 只存引用。                   | 可被摘要后进入 Memory。         | 是             | 取决于 visibility。       |
| Message Contract              | Message 类型、payload、metadata、routing、visibility 的约束。                          | 校验 Message 是否可转换。                | Template / Manifest 生命周期。 | 否                               | 否                       | 是，记录版本。       | 否                     |
| Conversion Rule               | 定义某类 Message 如何派生某类 Event 的规则。                                               | 核心转换逻辑。                          | Manifest 编译后固定，运行时读取。     | 否                               | 否                       | 是，记录 rule_id。 | 否                     |
| Rule Match Result             | 某条 Message 匹配到哪些转换规则。                                                        | 决定 Event 派生。                     | runtime-only。             | 否                               | 否                       | 是             | 否                     |
| Derived Event                 | 从 Message 派生出的 Runtime Event。                                                | 进入 Event Service，触发下游流程。         | Event 生命周期内持久。            | 可存 Event 索引                     | 通常否，除非后续 Memory Commit。 | 是             | 取决于 event visibility。 |
| Event Bundle                  | 一条 Message 可派生多个 Event 的集合。                                                  | 批量入队、批量 Gate、批量 Trace。           | runtime + event store。    | 否                               | 否                       | 是             | 否                     |
| Event Derivation Context      | 转换时使用的上下文快照，包括 stage、turn、permission、state refs。                             | 保证转换可解释和可复现。                     | runtime-only，trace 保存摘要。  | 否                               | 否                       | 是             | 否                     |
| Event Visibility              | Event 可被哪些 Agent、Stage、Service 看到。                                           | 防止 Context 污染和认知越界。              | 随 Event 生命周期。             | 可作为索引                           | 否                       | 是             | 部分可见                  |
| Event Severity                | Event 的严重性，如 info、warning、blocking、interrupt。                                | 影响 Controller 与 Event Queue 优先级。 | Event 生命周期。               | 可存索引                            | 否                       | 是             | 通常否                   |
| Idempotency Key               | Message→Rule→Event 的幂等键。                                                     | 防止重复转换。                          | Event 生命周期。               | 否                               | 否                       | 是             | 否                     |
| Conversion Decision           | 对该 Message 的转换结论：converted / ignored / blocked / degraded / repair_required。 | 返回 Controller。                   | runtime-only，trace 持久。    | 否                               | 否                       | 是             | 否                     |
| Conversion Failure            | 转换失败对象，包含原因、责任层、处理策略。                                                        | 异常处理。                            | runtime-only，trace 持久。    | 可作为 degraded 状态引用               | 否                       | 是             | 部分可见                  |
| Quality Gate Request          | 针对 Message→Event 的质量检查请求。                                                    | 前置质量控制。                          | Gate 生命周期。                | 否                               | 否                       | 是             | 否                     |
| Context Refresh Request       | 因 Event 产生而请求刷新 Context。                                                     | 影响后续 Agent Invocation。           | runtime-only。             | 可形成 Context State patch request | 否                       | 是             | 否                     |
| Downstream Derivation Request | 请求 Event-to-Action 或 Memory Commit 等下游处理。                                    | 保持职责分层。                          | runtime-only。             | 否                               | 否                       | 是             | 否                     |
| Replay Derivation Record      | Replay 所需的规则版本、输入快照、输出快照。                                                    | 审计与复现。                           | Trace 生命周期。               | 否                               | 否                       | 是             | 否                     |

对象层级：

```text
MessageEventConversionRequest
  ├─ SourceMessageRef
  ├─ DerivationContext
  ├─ RuleRegistrySnapshot
  ├─ PermissionSnapshot
  └─ TraceContext

MessageEventConversionResult
  ├─ ConversionDecision
  ├─ EventBundle
  │   ├─ DerivedEvent[]
  │   └─ IdempotencyKey[]
  ├─ ControllerInstruction
  ├─ QualityGateRequest[]
  ├─ DownstreamRequest[]
  └─ TraceRecord
```

---

## 7. 输入与输出设计

### 7.1 输入

本模块的输入不应是裸文本，而应是结构化对象。

| 输入                          | 是否必须 | 说明                                          |
| --------------------------- | ---: | ------------------------------------------- |
| meeting_id                  |    是 | 当前 Meeting Instance 标识。                     |
| meeting_type                |    是 | 用于选择 meeting_type_event_policy。             |
| stage_id                    |    是 | 当前 Stage，用于 Stage Event Contract 校验。        |
| turn_id                     |    否 | Turn Mode 下必须存在；Normal Stage 可为空。           |
| agent_id                    |    否 | 如果 Message 来自 Agent，则必填；系统消息可为空或 system。    |
| invocation_reason           |    否 | 说明 Agent 为什么被调用，用于审计和权限判断。                  |
| current_state               |    否 | 只读状态快照或 state_ref，不允许本模块写入。                 |
| current_context_view        |    否 | 用于判断 Message 是否引用越界内容。                      |
| latest_agent_output         |    否 | 通常不直接使用，只作为 trace_ref；真正输入是 latest_message。 |
| latest_message              |    是 | 待转换 Message。                                |
| latest_event                |    否 | 用于处理 message 对某个 event 的响应或 continuation。   |
| action_proposal             |    否 | 原则上不是本模块输入；仅在 Replay / Audit 时比对链路。         |
| state_patch_proposal        |    否 | 原则上不是本模块输入；仅在 Audit 时检查越界转换。                |
| permission_snapshot         |    是 | 权限与 capability 快照。                          |
| memory_snapshot             |    否 | 通常只读摘要，判断是否重复 claim 或冲突。                    |
| trace_context               |    是 | 链路追踪上下文。                                    |
| rule_registry_snapshot      |    是 | 当前 Manifest 编译得到的转换规则集合。                    |
| message_visibility_snapshot |    是 | 当前 Message 的可见性策略。                          |
| stage_event_contract        |    是 | 当前 Stage 允许产生的 Event 类型与范围。                 |

### 7.2 输出

| 输出                      | 是否必须 | 说明                                                                           |
| ----------------------- | ---: | ---------------------------------------------------------------------------- |
| controller_instruction  |    是 | 告诉 Controller 如何处理本次转换结果。                                                    |
| runtime_decision        |    是 | converted / ignored / blocked / degraded / repair_required / interrupt。      |
| normalized_object       |    否 | 本模块通常不产出 normalized_object；如需标准化 Event Payload，可输出 event_payload_normalized。 |
| message                 |    否 | 不新建普通 Message；必要时可输出 system_notice_message_request。                          |
| event                   |    是 | 一个或多个 Derived Event。                                                         |
| action_proposal         |    否 | 不直接生成；可输出 action_derivation_request。                                         |
| state_patch_proposal    |    否 | 不直接生成；如规则明确要求，也只能生成 patch_derivation_request，交给 Action / State Pipeline。     |
| context_refresh_request |    否 | 当 Event 影响后续 Agent 可见信息时生成。                                                  |
| quality_gate_request    |    否 | 当 Message / Event 需要质量检查时生成。                                                 |
| memory_commit_request   |    否 | 通常不直接写；可生成候选请求。                                                              |
| trace_record            |    是 | 必须记录。                                                                        |
| audit_result            |    否 | Replay / Debug 模式下输出。                                                        |
| user_visible_summary    |    否 | 仅当发生降级、阻断、需人工确认时生成简短说明。                                                      |

---

## 8. Runtime 执行流程

### 8.1 完整流程

#### Step 1：Controller / Runtime Kernel 发起转换请求

| 项目      | 内容                                                                                     |
| ------- | -------------------------------------------------------------------------------------- |
| 输入      | latest_message、stage_id、turn_id、trace_context、permission_snapshot、stage_event_contract |
| 处理      | Controller 在 Message System 成功创建 Message 后调用本模块。                                       |
| 输出      | MessageEventConversionRequest                                                          |
| 同步 / 异步 | 默认同步；高并发 Turn Mode 可异步批处理。                                                             |
| 失败处理    | 输入缺失则返回 blocked，不进入 Event Service。                                                     |

#### Step 2：基础校验

| 项目         | 内容                                                                              |
| ---------- | ------------------------------------------------------------------------------- |
| 输入         | MessageEventConversionRequest                                                   |
| 处理         | 校验 message_schema、message_type、source_agent、stage_scope、turn_scope、payload_ref。 |
| 输出         | validation_result                                                               |
| 是否触发 Event | 校验失败可生成 internal.event_conversion.failed。                                       |
| 是否生成 Patch | 否                                                                               |
| 是否影响 Stage | 严重失败可导致 Stage degraded 或 interrupt。                                             |

#### Step 3：转换规则匹配

| 项目   | 内容                                                                           |
| ---- | ---------------------------------------------------------------------------- |
| 输入   | latest_message、meeting_type、stage_id、rule_registry_snapshot                  |
| 处理   | 依据 message_type、speech_act、payload.kind、stage_type、meeting_type_policy 匹配规则。 |
| 输出   | matched_rules                                                                |
| 失败处理 | 无匹配规则时 runtime_decision = ignored 或 degraded，写 trace。                        |

#### Step 4：权限与 Capability 检查

| 项目   | 内容                                                              |
| ---- | --------------------------------------------------------------- |
| 输入   | matched_rules、agent_id、permission_snapshot、stage_event_contract |
| 处理   | 检查 source_agent 是否允许触发目标 Event 类型。                              |
| 输出   | permission_result                                               |
| 失败处理 | 越权 Event block；必要时触发 quality_gate 或 human_review。               |

#### Step 5：派生 Event

| 项目               | 内容                                                                                               |
| ---------------- | ------------------------------------------------------------------------------------------------ |
| 输入               | message、matched_rules、visibility_policy、trace_context                                            |
| 处理               | 构造 DerivedEvent：event_type、scope、payload、source_message_ref、visibility、severity、idempotency_key。 |
| 输出               | event_bundle                                                                                     |
| 是否生成 State Patch | 否                                                                                                |
| 是否影响 Stage       | 可能产生 stage_completion_candidate、interrupt_requested 等 Event。                                     |

#### Step 6：Quality Gate 前置检查

| 项目   | 内容                                       |
| ---- | ---------------------------------------- |
| 输入   | event_bundle、message、quality_policy      |
| 处理   | 检查事件合法性、证据完整性、空洞程度、冲突、阶段越界。              |
| 输出   | gate_result / quality_gate_request       |
| 失败处理 | repair_required、degrade、block、interrupt。 |

#### Step 7：生成下游请求

| 项目   | 内容                                                                              |
| ---- | ------------------------------------------------------------------------------- |
| 输入   | event_bundle、stage_policy                                                       |
| 处理   | 判断是否需要 context_refresh_request、action_derivation_request、memory_commit_request。 |
| 输出   | downstream_requests                                                             |
| 是否异步 | 下游请求一般异步进入对应 Pipeline。                                                          |

#### Step 8：写 Trace

| 项目   | 内容                                                         |
| ---- | ---------------------------------------------------------- |
| 输入   | request、validation_result、matched_rules、events、gate_result |
| 处理   | 记录转换过程、规则版本、权限结果、失败原因。                                     |
| 输出   | trace_record                                               |
| 失败处理 | Trace 写失败通常不阻断 Runtime，但标记 audit_degraded。                 |

#### Step 9：返回 Controller

| 项目            | 内容                                                                        |
| ------------- | ------------------------------------------------------------------------- |
| 输入            | event_bundle、controller_instruction、trace_record                          |
| 处理            | 返回转换结果。                                                                   |
| 输出            | MessageEventConversionResult                                              |
| Controller 行为 | 根据 instruction 决定 continue、enqueue_events、pause、repair、degrade、interrupt。 |

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ MessageEventConversionRequest
→ Validate Message Contract
→ Match Conversion Rules
→ Check Permission / Capability
→ Derive Event Bundle
→ Run MessageEvent Quality Gate
→ Build Downstream Requests
→ Write Trace
→ Return ControllerInstruction
→ Controller submits EventBundle to Event Service
```

### 8.3 同步、异步、并发

| 场景                      | 执行方式                                      |
| ----------------------- | ----------------------------------------- |
| Normal Stage 单 Agent 输出 | 同步转换，Controller 等待结果。                     |
| Turn Mode 多 Agent 顺序发言  | 每条 Message 同步转换。                          |
| Turn Mode 多 Agent 并行发言  | Message 可并发转换；Event Service 负责排序与去重。      |
| Replay / Audit          | 同步确定性执行，使用固定 rule_registry_snapshot。      |
| 大量 Message 批处理          | 可异步 batch_convert，但需保留每条 Message 的 trace。 |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 说明                                                    |
| -------------------- | ---: | ----------------------------------------------------- |
| Meeting 创建时          |   间接 | Runtime Manifest Compiler 会编译转换规则，本模块不处理运行时 Message。  |
| Runtime Manifest 编译时 |   间接 | 规则被编译、校验、注册。                                          |
| Stage 启动前            |   可选 | 校验当前 Stage 的 allowed_event_types 是否完整。                |
| Agent 调用前            |  不直接 | Agent 调用前主要是 Context / Permission；本模块可提供上一轮事件影响。      |
| Agent 输出后            |    是 | Normalizer 产出 Message 后立即调用。                          |
| Message 生成后          |    是 | 核心调用时机。                                               |
| Event 进入队列后          |    否 | Event Service 负责队列。                                   |
| Action 生成后           |    否 | 由 Action Pipeline 负责。                                 |
| State Patch 提交前      |    否 | 由 State Patch Pipeline 与 State Management Agent 负责。   |
| Stage 完成前            |   可选 | 检查是否有 stage_completion_candidate event。               |
| Final Output 前       |   可选 | 审计最终输出引用的 Event 是否来自合法 Message。                       |
| Interrupt 发生时        |   可选 | 若 Message 派生 interrupt_requested event，Controller 处理。 |
| Replay / Debug 时     |    是 | 用相同输入与规则复现 Event 派生。                                  |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
message_event_conversion_request:
  meeting_id: "mtg_2026_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_evaluate_options"
  stage_type: "evaluation"
  turn_id: "turn_03"
  agent_id: "agent_finance_reviewer"
  invocation_reason:
    type: "stage_participant_turn"
    requested_by: "controller"
    stage_goal: "evaluate candidate options by financial impact"

  latest_message:
    message_id: "msg_9001"
    message_type: "agent.opinion"
    source:
      type: "participant_agent"
      agent_id: "agent_finance_reviewer"
    scope:
      meeting_id: "mtg_2026_001"
      stage_id: "stage_evaluate_options"
      turn_id: "turn_03"
    payload:
      speech_act: "risk_assessment"
      claims:
        - claim_id: "claim_01"
          text: "方案 B 的短期现金流风险最高"
          confidence: 0.78
          evidence_refs: ["artifact_financial_model_v2.cell.CashFlow"]
      risks:
        - risk_id: "risk_01"
          title: "短期现金流压力"
          severity: "high"
          affected_candidate: "option_b"
    routing:
      rule_id: "stage_scope"
      recipients: ["controller", "stage_participants"]
    visibility:
      scene_visible: true
      allowed_agents: ["stage_participants"]
      hidden_from: []

  current_state_ref:
    state_version: "state_v42"
    readable_layers:
      - "meeting_state"
      - "stage_state"
      - "turn_state"

  permission_snapshot:
    snapshot_id: "perm_2026_001_v8"
    agent_capabilities:
      agent_finance_reviewer:
        can_emit_message_types:
          - "agent.opinion"
        can_trigger_event_types:
          - "claim.raised"
          - "risk.raised"
          - "evidence.referenced"
        cannot_trigger_event_types:
          - "decision.finalized"
          - "state.patch.requested"

  stage_event_contract:
    allowed_event_types:
      - "claim.raised"
      - "risk.raised"
      - "evidence.referenced"
      - "stage.completion.candidate"
    blocked_event_types:
      - "decision.finalized"

  rule_registry_snapshot:
    registry_version: "m2e_rules_v12"
    meeting_type_policy_ref: "decision_meeting_m2e_policy_v3"

  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_agent_output_88"
    replay_mode: false
```

### 9.3 它返回什么结果：YAML 示例

```yaml
message_event_conversion_result:
  runtime_decision: "converted"
  controller_instruction:
    action: "enqueue_events_and_continue"
    reason: "message converted into claim/risk/evidence events"
    stage_effect:
      may_continue: true
      requires_repair: false
      requires_interrupt: false
      degraded: false

  event_bundle:
    bundle_id: "evt_bundle_7001"
    source_message_id: "msg_9001"
    events:
      - event_id: "evt_claim_1001"
        event_type: "claim.raised"
        scope:
          meeting_id: "mtg_2026_001"
          stage_id: "stage_evaluate_options"
          turn_id: "turn_03"
        source:
          message_id: "msg_9001"
          agent_id: "agent_finance_reviewer"
        payload:
          claim_id: "claim_01"
          text: "方案 B 的短期现金流风险最高"
          confidence: 0.78
          evidence_refs: ["artifact_financial_model_v2.cell.CashFlow"]
        visibility:
          inherited_from_message: true
          allowed_agents: ["stage_participants"]
        severity: "info"
        idempotency_key: "msg_9001:rule_claim_raised:v12"

      - event_id: "evt_risk_1002"
        event_type: "risk.raised"
        scope:
          meeting_id: "mtg_2026_001"
          stage_id: "stage_evaluate_options"
          turn_id: "turn_03"
        source:
          message_id: "msg_9001"
          agent_id: "agent_finance_reviewer"
        payload:
          risk_id: "risk_01"
          title: "短期现金流压力"
          severity: "high"
          affected_candidate: "option_b"
        visibility:
          inherited_from_message: true
          allowed_agents: ["stage_participants"]
        severity: "warning"
        idempotency_key: "msg_9001:rule_risk_raised:v12"

  downstream_requests:
    context_refresh_requests:
      - request_id: "ctx_refresh_201"
        reason: "new risk event should be visible to subsequent stage participants"
        target_scope: "stage"
    action_derivation_requests: []
    memory_commit_requests: []

  quality_gate:
    status: "passed"
    gates_checked:
      - "message_schema_valid"
      - "event_type_allowed"
      - "evidence_ref_valid"
      - "permission_allowed"

  trace_record:
    trace_id: "trace_abc"
    span_id: "span_m2e_9001"
    rule_ids:
      - "rule_claim_raised"
      - "rule_risk_raised"
    input_refs:
      - "msg_9001"
      - "state_v42"
      - "perm_2026_001_v8"
    output_refs:
      - "evt_claim_1001"
      - "evt_risk_1002"
    decision_reason: "matched speech_act=risk_assessment and payload.claims/risks"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                                  | Controller 行为                                              |
| --------------------------------------- | ---------------------------------------------------------- |
| converted + enqueue_events_and_continue | 将 EventBundle 提交给 Event Service，继续当前 Stage。                |
| converted + enqueue_events_and_pause    | 提交 EventBundle，暂停等待 Event Service / Quality Gate 结果。       |
| ignored                                 | 不提交 Event，继续 Stage；写 trace。                                |
| blocked                                 | 不提交 Event；根据原因决定 repair、degrade 或 terminate。               |
| repair_required                         | 调用 Repair Loop 或 Output Normalizer 重新规范 Message。           |
| degraded                                | 标记 Stage degraded，继续或进入降级路径。                               |
| interrupt                               | 提交 interrupt_requested event，暂停 Stage，交给 Interrupt Policy。 |
| human_review_required                   | 暂停自动推进，生成用户可见摘要或人工审核任务。                                    |
| audit_degraded                          | Runtime 可继续，但 Replay/Audit 标记不完整。                          |

---

## 10. 和 Message / Event / Action / State 的关系

这是该模块的核心边界。

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                           |
| ----------------------- | ---------------------------------------------------------------------------- |
| 是否读取 Message            | 是。latest_message 是核心输入。                                                      |
| 是否生成 Message            | 默认否。只有在失败或降级时，可请求 Message System 创建 system_notice_message。                   |
| 是否修改 Message            | 否。Message 是上游产物，应保持不可变。                                                      |
| 是否决定 Message Routing    | 否。Routing 由 Message System 负责；本模块读取 routing 作为 Event scope / visibility 的依据。 |
| 是否影响 Message Visibility | 不修改原 Message visibility，但会根据 Message visibility 推导 Event visibility。         |
| 是否影响 Message-to-Event   | 是。该模块就是 Message-to-Event 的规则执行者。                                             |

Message 的推荐分类：

```yaml
base_message_types:
  - agent.opinion
  - agent.claim
  - agent.question
  - agent.challenge
  - agent.answer
  - agent.proposal
  - agent.risk_assessment
  - agent.decision_preference
  - agent.completion_signal
  - service.notice
  - service.validation_result
  - system.runtime_notice
```

Message-to-Event 映射示例：

| Message Type              | 条件                                | Derived Event                   |
| ------------------------- | --------------------------------- | ------------------------------- |
| agent.claim               | payload.claims 非空                 | claim.raised                    |
| agent.proposal            | payload.candidate 非空              | candidate.proposed              |
| agent.risk_assessment     | payload.risks 非空                  | risk.raised                     |
| agent.challenge           | challenge_target 存在               | issue.raised / claim.challenged |
| agent.decision_preference | 当前 Stage 允许 preference            | preference.recorded             |
| agent.completion_signal   | source 是 Service Agent 或 Stage 允许 | stage.completion.candidate      |
| service.validation_result | status = failed                   | quality_gate.failed             |
| system.runtime_notice     | notice_type = timeout             | runtime.timeout.detected        |

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                       |
| --------------------- | ------------------------------------------------------------------------ |
| 是否订阅 Event            | 一般不订阅；Replay / continuation 场景可读取 latest_event。                          |
| 是否发布 Event            | 是，但推荐由 Controller 提交 Event Service，而不是本模块直接发布。                           |
| 是否阻断 Event            | 是，在 Event 入队前 block 非法、越权、无效 Event。                                      |
| 是否重排 Event            | 否。排序由 Event Service / Event Queue 负责。                                    |
| 是否触发 Interrupt        | 可派生 interrupt_requested event，但是否进入中断由 Controller / Interrupt Policy 决定。 |
| 是否交给 Event Service 处理 | 是。生成 EventBundle 后交给 Event Service 入队、去重、分发。                             |

Event 类型层级：

```yaml
event_taxonomy:
  semantic_events:
    - claim.raised
    - issue.raised
    - risk.raised
    - assumption.raised
    - evidence.referenced
    - candidate.proposed
    - preference.recorded

  stage_events:
    - stage.completion.candidate
    - stage.blocker.detected
    - stage.degraded.detected

  quality_events:
    - quality_gate.requested
    - quality_gate.failed
    - quality_gate.passed

  action_intent_events:
    - action_intent.detected
    - state_update_intent.detected

  interrupt_events:
    - interrupt.requested
    - permission_violation.detected
    - conflict.detected

  runtime_events:
    - message_event_conversion.started
    - message_event_conversion.completed
    - message_event_conversion.failed
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                       |
| -------------------------------------- | -------------------------------------------------------- |
| 是否生成 Action                            | 默认不生成正式 Action。                                          |
| 是否校验 Action                            | 不校验 Action 本体；只校验某类 Message 是否允许派生 action_intent event。  |
| 是否将 Event 转为 Action                    | 否。Event-to-Action 是下游模块。                                 |
| 是否判断 Action 是否越权                       | 不判断正式 Action；只判断 Event 触发权限。                             |
| 是否决定 Action 是否可进入 State Patch Pipeline | 不直接决定；可通过 event_type 与 downstream_request 通知 Controller。 |

正确链路：

```text
Message:
  "我建议把当前最佳方案改为 B"

→ Event:
  action_intent.detected
  payload:
    intent_type: "update_decision_candidate"
    target: "best_option"
    proposed_value: "option_b"

→ Event-to-Action:
  action_proposal:
    action_type: "decision.preference.update"

→ Action-to-State Patch:
  state_patch_proposal:
    path: "/decision/preferences/..."

→ Validation / Permission / Transaction / Commit
```

### 10.4 和 State Patch 的关系

| 问题                                                           | 设计                                 |
| ------------------------------------------------------------ | ---------------------------------- |
| 是否生成 Patch                                                   | 否。                                 |
| 是否校验 Patch                                                   | 否。                                 |
| 是否合并 Patch                                                   | 否。                                 |
| 是否回滚 Patch                                                   | 否。                                 |
| 是否触发 Transaction                                             | 否。                                 |
| 是否写入 Meeting / Stage / Turn / Agent / Context / Memory State | 否。只可产生 Event 或 downstream request。 |

本模块对 State 的唯一合法影响路径：

```text
Message-to-Event
→ Event Service
→ Controller Decision
→ Event-to-Action
→ Action Proposal
→ State Patch Proposal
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

| 问题                         | 设计                                                                 |
| -------------------------- | ------------------------------------------------------------------ |
| 是否参与 Context Refresh       | 间接参与。它可生成 context_refresh_request。                                 |
| 是否生成 Context View          | 否。Context Manager 生成。                                              |
| 是否裁剪上下文                    | 不裁剪最终上下文；只为 Event 设置 visibility、scope、sensitivity。                 |
| 是否使用 Context Budget        | 读取 budget policy，用于判断某些 Event 是否进入后续 Context 候选。                   |
| 是否依赖 Visibility Permission | 是。Event visibility 必须从 Message visibility 与 Permission Runtime 推导。 |
| 是否防止信息越界                   | 是。检查 Message 引用的 evidence/context 是否超出 source_agent 可见范围。          |
| 是否影响 Agent Invocation      | 间接影响。新的 Event 可能成为下一次 Agent Context View 的候选输入。                    |

防污染规则：

```text
Message 不直接进入所有 Agent 的 Context
Event 也不默认进入所有 Agent 的 Context
只有满足：
  event.visibility
  stage.context_rule
  agent.permission
  context_budget
  relevance_score
的 Event，才可进入后续 Context View
```

典型场景：

| 场景               | 处理                                       |
| ---------------- | ---------------------------------------- |
| 私有小组讨论 Message   | 派生 Event 继承 private_group visibility。    |
| 独立推演 Agent 的隐藏认知 | Event 标记 hidden_from_other_participants。 |
| 历史人物不知道未来信息      | Event 不可进入该历史人物 Agent 的 Context。         |
| 小说人物模拟中的作者旁白信息   | 只能进入 Service Agent，不进入角色 Agent。          |
| Red Team 内部攻击思路  | 可进入风险汇总 Service Agent，不进入被评审方案生成 Agent。  |

### 11.2 Memory

| 问题                       | 设计                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------- |
| 读取哪些 Memory              | 可读取 memory_snapshot 摘要，用于去重、冲突识别、历史 claim 对比。                                         |
| 写入哪些 Memory              | 不直接写 Memory。                                                                          |
| 哪些内容只进临时 Memory          | Turn 内 claim、risk、issue 可进入 Turn Working Memory，通常由 Event Service / Stage Runtime 管理。 |
| 哪些内容进入长期 Memory          | 只有经过 Stage Output / Memory Commit Pipeline 选择后的稳定结论、偏好、用户规则、角色状态等。                    |
| 哪些内容只进入 Trace，不进入 Memory | 失败原因、权限判断细节、被 block 的越权 Event、内部规则匹配过程。                                               |
| Memory Commit 时机         | Stage Output 后、Final Output 后或明确 memory_commit_event 后。                               |
| Memory Commit 失败时是否降级    | 是。Memory commit failure 不应自动回滚已完成 Stage，但应标记 memory_degraded。                         |

Memory 关系图：

```text
Message
→ Event
→ Stage Working Set
→ Stage Output Candidate
→ Memory Commit Request
→ Memory Commit Pipeline
→ Memory Store
```

---

## 12. 和 Permission / Capability 的关系

本模块必须检查：

```text
source_agent 是否允许发出该 Message Type
source_agent 是否允许触发该 Event Type
当前 Stage 是否允许该 Event Type
当前 Meeting Type 是否允许该 Event Type
Message 引用的 evidence/artifact/context 是否对 source_agent 可见
该 Event 是否可被目标 recipients 看到
```

### 权限表

| 操作                              | 所需权限                                                                               | 失败处理                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------- | -------------------------------------------------------- |
| 读取 Message                      | module.runtime.read_message                                                        | block；写 trace。                                           |
| 读取 Stage Event Contract         | module.runtime.read_stage_contract                                                 | block；Runtime 配置错误。                                      |
| 派生 claim.raised                 | agent.capability.emit_claim_event                                                  | block 或降级为 message.observed。                             |
| 派生 risk.raised                  | agent.capability.emit_risk_event                                                   | block 或转 quality_gate_request。                           |
| 派生 candidate.proposed           | agent.capability.emit_candidate_event                                              | block。                                                   |
| 派生 stage.completion.candidate   | agent.capability.suggest_stage_completion 或 service.capability.evaluate_completion | Participant 越权时 block；Service 可继续。                       |
| 派生 decision.finalized           | 通常只允许 Controller / Decision Service                                                | Participant 触发时 block，并生成 permission_violation.detected。 |
| 派生 action_intent.detected       | agent.capability.propose_action_intent                                             | block 或 human_review。                                    |
| 派生 state_update_intent.detected | service.capability.propose_state_update_intent                                     | Participant 默认 block。                                    |
| 透传 artifact_ref                 | source_agent 可见 artifact                                                           | remove_ref / block / repair。                             |
| 创建 context_refresh_request      | module.capability.request_context_refresh                                          | 权限不足则 skip，不阻断 Message 转 Event。                          |
| 写 trace                         | module.capability.write_trace                                                      | audit_degraded，通常不中断。                                    |
| 触发 human_review                 | module.capability.request_human_review                                             | 若无权限则 degrade_stage。                                     |

权限不足处理策略：

| 失败类型                          | 默认策略                                          |
| ----------------------------- | --------------------------------------------- |
| Participant 试图 final_decision | block + trace + permission_violation.detected |
| Participant 试图修改 State        | block + action_intent_rejected                |
| Service Agent 缺少转换权限          | block + runtime_config_error                  |
| Evidence 不可见                  | remove evidence ref 或 repair_required         |
| Stage 不允许该 Event              | ignore 或 degrade，视 severity 而定                |
| Meeting Type 不允许该 Event       | block，说明 manifest 配置冲突                        |

---

## 13. 和 Quality Gate 的关系

### 13.1 是否需要 Quality Gate

需要。Message-to-Event 是从通信层进入 Runtime 事实层的边界，必须前置质量门禁。

### 13.2 Gate 表

| Gate                      | 检查内容                                                         | 触发时机                 | 失败处理                                          |
| ------------------------- | ------------------------------------------------------------ | -------------------- | --------------------------------------------- |
| Message Schema Gate       | message_type、payload、source、scope 是否符合 schema。               | 转换前                  | block；请求 Normalizer repair。                   |
| Stage Event Contract Gate | 当前 Stage 是否允许派生目标 Event。                                     | Rule Match 后         | block / ignore / degrade。                     |
| Permission Gate           | source_agent 是否有触发该 Event 的 capability。                      | Event 构造前            | block；记录 permission_violation。                |
| Evidence Gate             | claim、risk、decision_candidate 是否包含必要 evidence_ref。           | Event 构造后            | degrade confidence / repair_required / block。 |
| Empty Content Gate        | Message 是否空洞、重复、无有效 payload。                                 | 转换前                  | ignored 或 repair_required。                    |
| Conflict Signal Gate      | 新 Event 是否与当前 Working Set 冲突。                                | Event 入队前            | 生成 conflict.detected，交 Controller。            |
| Visibility Gate           | Event visibility 是否比 Message 更宽。                             | Event 构造时            | 自动收窄；若无法收窄则 block。                            |
| Completion Signal Gate    | stage.completion.candidate 是否来自合法 Service / Completion Rule。 | Completion Message 后 | block 或 human_review。                         |
| Safety / Policy Gate      | 是否包含禁止内容、越权操作或污染 Context 的信息。                                | Event 入队前            | interrupt / human_review / block。             |
| Replay Determinism Gate   | Replay 时转换结果是否与历史 trace 一致。                                  | Replay / Audit       | audit_failed。                                 |

### 13.3 Gate 失败后的处理

| 失败结果            | 系统处理                                                       |
| --------------- | ---------------------------------------------------------- |
| repair_required | 调用 Agent Output Normalizer Repair 或 Service Agent 进行结构化修复。 |
| degraded        | Message 部分转换，Stage 标记 degraded。                            |
| block           | Message 不产生 Event，Stage 可继续或暂停。                            |
| interrupt       | 生成 interrupt_requested event，Controller 暂停 Stage。          |
| human_review    | 暂停自动处理，生成人工审核任务。                                           |
| terminate       | 仅在严重 Runtime 配置错误或安全违规时终止。                                 |

Gate 不应直接写 State，只能输出：

```yaml
quality_gate_result:
  status: "failed"
  failure_code: "evidence_missing"
  suggested_runtime_decision: "degraded"
  allowed_outputs:
    - "risk.raised_without_evidence"
  blocked_outputs:
    - "decision.finalized"
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

必须记录：

```text
输入 Message 引用
Message Contract 版本
Conversion Rule 版本
匹配到的 rule_id
未匹配或被拒绝的 rule_id
Permission Snapshot 引用
Stage Event Contract 引用
Quality Gate 结果
派生出的 Event 列表
Downstream Request 列表
Controller Instruction
失败 / 降级 / block 原因
idempotency_key
```

### 14.2 Trace 粒度

推荐粒度：

```text
每条 Message 一条 conversion span
每个 Derived Event 一个 child span 或 output_ref
每个 Gate 一个 gate_result record
```

### 14.3 Replay 如何复现

Replay 时必须使用：

```text
同一个 source_message
同一个 rule_registry_snapshot
同一个 stage_event_contract
同一个 permission_snapshot
同一个 visibility_policy
同一个 quality_policy
```

Replay 目标：

```text
source_message + rules + snapshots
→ same event_bundle
→ same controller_instruction
```

如果无法复现：

```yaml
audit_result:
  status: "failed"
  reason: "rule_version_missing"
  replay_degraded: true
```

### 14.4 Audit 检查什么

| 审计项                       | 检查内容                                            |
| ------------------------- | ----------------------------------------------- |
| Layer Boundary Audit      | Message 是否被绕过直接生成 Action / Patch。               |
| Permission Audit          | 是否有 Agent 触发了无权限 Event。                         |
| Visibility Audit          | Event visibility 是否超出 Message visibility。       |
| State Pollution Audit     | 是否有 Event 未经 Pipeline 直接写 State。                |
| Rule Determinism Audit    | 同输入同规则是否得到同输出。                                  |
| Quality Gate Audit        | Gate 失败是否被正确处理。                                 |
| Replay Completeness Audit | 是否保存足够快照用于复现。                                   |
| Final Output Audit        | Final Output 引用的 claim / decision 是否来自合法 Event。 |

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_abc"
  span_id: "span_m2e_msg_9001"
  module_name: "MessageEventDerivationEngine"
  module_version: "0.1.0"

  input:
    message_ref:
      message_id: "msg_9001"
      message_type: "agent.risk_assessment"
      message_hash: "sha256:..."
    stage_ref:
      meeting_id: "mtg_2026_001"
      stage_id: "stage_evaluate_options"
      turn_id: "turn_03"
    snapshots:
      rule_registry: "m2e_rules_v12"
      permission_snapshot: "perm_2026_001_v8"
      stage_event_contract: "stage_contract_v5"
      visibility_policy: "visibility_policy_v3"

  validation:
    message_schema_valid: true
    stage_scope_valid: true
    source_agent_valid: true

  rule_matching:
    matched_rules:
      - rule_id: "rule_claim_raised"
        reason: "payload.claims[] exists"
      - rule_id: "rule_risk_raised"
        reason: "payload.risks[] exists"
    skipped_rules:
      - rule_id: "rule_decision_finalized"
        reason: "stage does not allow decision.finalized"

  permission:
    status: "passed"
    checked_capabilities:
      - "emit_claim_event"
      - "emit_risk_event"

  quality_gate:
    status: "passed"
    gates:
      - "message_schema_gate"
      - "event_type_allowed_gate"
      - "visibility_gate"

  output:
    runtime_decision: "converted"
    event_refs:
      - "evt_claim_1001"
      - "evt_risk_1002"
    downstream_requests:
      - "ctx_refresh_201"

  controller_instruction:
    action: "enqueue_events_and_continue"

  failure:
    has_failure: false
    degraded: false
```

---

## 15. 异常、失败与降级机制

| 异常情况                 | 检测方式                                 | 处理方式                                               | 是否中断 | 是否降级 |     是否写 Trace | 是否用户可见 |
| -------------------- | ------------------------------------ | -------------------------------------------------- | ---: | ---: | ------------: | -----: |
| 输入缺失                 | request schema validation            | block；返回 runtime_config_error                      |   可能 |    是 |             是 |    通常否 |
| 输出不合规                | result schema validation             | block；触发 repair_required                           |    否 |    是 |             是 |      否 |
| Message 无法解析         | Message Schema Gate                  | 请求 Normalizer repair；失败则 ignored / blocked         |    否 |   可能 |             是 |      否 |
| Event 无法处理           | Event Contract Gate                  | block 非法 Event；保留 Message trace                    |   可能 |    是 |             是 |     可能 |
| Action 越权            | 本模块仅检测 action_intent event 权限        | block action_intent.detected                       |   可能 |    是 |             是 |     可能 |
| State Patch 冲突       | 本模块不检测；下游 Audit 可发现                  | 交 State Patch Pipeline                             |    否 |    否 |             是 |      否 |
| Context 超预算          | Context policy 检查                    | 生成 context_refresh_request 时标记 low_priority 或 skip |    否 |    是 |             是 |      否 |
| Memory 写入失败          | 下游 Memory Commit 返回                  | 本模块不处理；Audit 关联 trace                              |    否 |    是 |             是 |     可能 |
| Quality Gate 失败      | Gate result                          | repair / degrade / block / interrupt               |   可能 |   可能 |             是 |   视严重性 |
| 并发冲突                 | idempotency_key 冲突或 Event Service 去重 | 丢弃重复 Event；保留 duplicate trace                      |    否 |    否 |             是 |      否 |
| 权限不足                 | Permission Runtime                   | block；permission_violation.detected                |   可能 |    是 |             是 |     可能 |
| Trace 写入失败           | Trace Store error                    | audit_degraded；Runtime 继续或暂停，取决于策略                 |    否 |    是 | 是，尝试 fallback |      否 |
| Runtime 超时           | runtime deadline                     | 返回 timeout；Stage degraded 或 interrupt              |   可能 |    是 |             是 |     可能 |
| 规则缺失                 | rule_registry 无匹配                    | ignored；若 required_message_type 则 degraded         |    否 |   可能 |             是 |      否 |
| Visibility 放大        | Visibility Gate                      | 自动收窄；无法收窄则 block                                   |    否 |    是 |             是 |      否 |
| Evidence 不可见         | Evidence Permission Gate             | 移除 evidence_ref / repair / block                   |    否 |    是 |             是 |      否 |
| Completion Signal 非法 | Completion Signal Gate               | block；生成 suspicious_completion_signal              |   可能 |    是 |             是 |     可能 |

---

## 16. 数据结构设计

以下使用 YAML 表达，字段中标注存储位置：

```text
runtime-only：只在运行时存在
state-persisted：进入 State 或 State ref
memory-persisted：进入 Memory
trace-only：只进入 Trace
event-persisted：进入 Event Store
```

### 16.1 MessageEventConversionRule

```yaml
message_event_conversion_rule:
  rule_id:
    type: string
    storage: trace-only
    description: "转换规则唯一标识，用于 trace、replay、audit。"

  rule_version:
    type: string
    storage: trace-only
    description: "规则版本，保证 Replay 使用同版本规则。"

  meeting_type_scope:
    type: string | list
    storage: runtime-only
    description: "规则适用的会议类型，支持 global 或具体 meeting_type。"

  stage_type_scope:
    type: string | list
    storage: runtime-only
    description: "规则适用的 Stage 类型，例如 divergence、evaluation、convergence。"

  message_match:
    type: object
    storage: runtime-only
    description: "Message 匹配条件。"
    fields:
      message_type: "agent.risk_assessment"
      speech_act: "risk_assessment"
      payload_required_paths:
        - "$.risks"

  event_emit:
    type: object
    storage: runtime-only
    description: "派生 Event 的模板。"
    fields:
      event_type: "risk.raised"
      payload_mapping:
        risk_id: "$.payload.risks[].risk_id"
        title: "$.payload.risks[].title"
        severity: "$.payload.risks[].severity"

  permission_required:
    type: list
    storage: runtime-only
    description: "触发该规则所需 capability。"
    example:
      - "agent.capability.emit_risk_event"

  quality_gates:
    type: list
    storage: runtime-only
    description: "该规则触发时需要执行的 Gate。"
    example:
      - "evidence_gate"
      - "visibility_gate"

  default_visibility_policy:
    type: string
    storage: runtime-only
    description: "Event 默认继承、收窄或重算 Message visibility。"

  failure_policy:
    type: object
    storage: runtime-only
    description: "转换失败时的处理策略。"
    fields:
      on_permission_denied: "block"
      on_missing_evidence: "degrade"
      on_schema_invalid: "repair_required"
```

### 16.2 MessageEventConversionRequest

```yaml
message_event_conversion_request:
  request_id:
    type: string
    storage: trace-only
    description: "本次转换请求 ID。"

  meeting_id:
    type: string
    storage: trace-only
    description: "当前 Meeting Instance。"

  meeting_type:
    type: string
    storage: trace-only
    description: "用于选择会议类型策略。"

  stage_id:
    type: string
    storage: trace-only
    description: "当前 Stage。"

  turn_id:
    type: string | null
    storage: trace-only
    description: "Turn Mode 下的轮次 ID。"

  agent_id:
    type: string | null
    storage: trace-only
    description: "Message 来源 Agent。"

  latest_message:
    type: Message
    storage: runtime-only
    description: "待转换的结构化 Message。"

  current_state_ref:
    type: string
    storage: trace-only
    description: "只读 State Snapshot 引用，不允许直接写。"

  current_context_view_ref:
    type: string
    storage: trace-only
    description: "Agent 调用时看到的 Context View 引用，用于越界检查。"

  permission_snapshot_ref:
    type: string
    storage: trace-only
    description: "权限快照引用。"

  stage_event_contract_ref:
    type: string
    storage: trace-only
    description: "Stage 允许事件约束引用。"

  rule_registry_snapshot_ref:
    type: string
    storage: trace-only
    description: "转换规则快照引用。"

  trace_context:
    type: object
    storage: trace-only
    description: "链路追踪上下文。"
```

### 16.3 DerivedEvent

```yaml
derived_event:
  event_id:
    type: string
    storage: event-persisted
    description: "事件唯一 ID。"

  event_type:
    type: string
    storage: event-persisted
    description: "事件类型，例如 claim.raised、risk.raised。"

  scope:
    type: object
    storage: event-persisted
    description: "事件作用范围。"
    fields:
      meeting_id: string
      stage_id: string
      turn_id: string | null
      agent_id: string | null

  source:
    type: object
    storage: event-persisted
    description: "事件来源，不是直接来源于自然语言，而是来源于 Message。"
    fields:
      source_message_id: string
      source_agent_id: string | null
      source_invocation_id: string | null

  payload:
    type: object
    storage: event-persisted
    description: "事件结构化内容。"

  visibility:
    type: object
    storage: event-persisted
    description: "Event 可见性，通常继承并收窄 Message visibility。"

  severity:
    type: enum
    storage: event-persisted
    values: ["info", "warning", "blocking", "interrupt"]
    description: "事件严重性，影响 Controller / Event Queue 响应。"

  confidence:
    type: number
    storage: event-persisted
    description: "事件可信度，不等于 claim 真值，只表示转换置信度。"

  idempotency_key:
    type: string
    storage: event-persisted
    description: "防重复派生。"

  derivation:
    type: object
    storage: trace-only
    description: "派生信息。"
    fields:
      rule_id: string
      rule_version: string
      derivation_reason: string
```

### 16.4 MessageEventConversionResult

```yaml
message_event_conversion_result:
  result_id:
    type: string
    storage: trace-only
    description: "转换结果 ID。"

  runtime_decision:
    type: enum
    storage: trace-only
    values:
      - "converted"
      - "ignored"
      - "blocked"
      - "degraded"
      - "repair_required"
      - "interrupt"
      - "human_review_required"
    description: "本次转换的运行时结论。"

  event_bundle:
    type: object
    storage: event-persisted
    description: "派生事件集合。"

  controller_instruction:
    type: object
    storage: trace-only
    description: "返回给 Controller 的动作建议。"

  downstream_requests:
    type: object
    storage: trace-only
    description: "对 Context、Action、Memory、Quality Gate 的后续请求。"

  gate_result:
    type: object
    storage: trace-only
    description: "质量门禁结果。"

  failure:
    type: object | null
    storage: trace-only
    description: "失败与降级原因。"

  user_visible_summary:
    type: string | null
    storage: runtime-only
    description: "必要时给用户展示的简短说明。"
```

---

## 17. API / Interface 设计

### 17.1 `compile_message_event_rules(...)`

| 项目   | 内容                                                      |
| ---- | ------------------------------------------------------- |
| 调用方  | Runtime Manifest Compiler                               |
| 输入   | meeting_type_template、stage_templates、global_m2e_policy |
| 输出   | compiled_rule_registry                                  |
| 失败处理 | 编译失败则 Meeting Type 不可启动；返回配置错误。                         |
| 说明   | 将配置化规则编译为运行时可执行规则。                                      |

### 17.2 `validate_message_event_contract(...)`

| 项目   | 内容                                                   |
| ---- | ---------------------------------------------------- |
| 调用方  | Controller / Stage Runtime                           |
| 输入   | stage_event_contract、message_contract、rule_registry  |
| 输出   | validation_report                                    |
| 失败处理 | Stage 启动前发现不一致则 block meeting start 或 degrade stage。 |
| 说明   | 检查 Message Type 是否有合法 Event 映射、Event 是否被 Stage 允许。   |

### 17.3 `derive_events_from_message(...)`

| 项目   | 内容                                              |
| ---- | ----------------------------------------------- |
| 调用方  | Meeting Controller                              |
| 输入   | MessageEventConversionRequest                   |
| 输出   | MessageEventConversionResult                    |
| 失败处理 | 返回 blocked / repair_required / degraded，不抛出裸异常。 |
| 说明   | 核心 API，一条 Message 转换为一个 EventBundle。            |

### 17.4 `match_conversion_rules(...)`

| 项目   | 内容                                                   |
| ---- | ---------------------------------------------------- |
| 调用方  | derive_events_from_message 内部 / Debug Tool           |
| 输入   | latest_message、meeting_type、stage_type、rule_registry |
| 输出   | rule_match_result                                    |
| 失败处理 | 无匹配返回 empty_match，并给出 ignored reason。                |
| 说明   | 可单独用于调试某条 Message 为什么没有生成 Event。                     |

### 17.5 `check_event_derivation_permission(...)`

| 项目   | 内容                                                                  |
| ---- | ------------------------------------------------------------------- |
| 调用方  | derive_events_from_message 内部                                       |
| 输入   | matched_rules、source_agent、permission_snapshot、stage_event_contract |
| 输出   | permission_result                                                   |
| 失败处理 | 标记 blocked_event_types 和 allowed_event_types。                       |
| 说明   | 防止 Agent 越权触发 Runtime Event。                                        |

### 17.6 `build_derived_event_bundle(...)`

| 项目   | 内容                                                    |
| ---- | ----------------------------------------------------- |
| 调用方  | derive_events_from_message 内部                         |
| 输入   | message、allowed_rules、visibility_policy、trace_context |
| 输出   | event_bundle                                          |
| 失败处理 | payload mapping 失败则 partial_event 或 repair_required。  |
| 说明   | 根据规则模板构造 Event 对象。                                    |

### 17.7 `request_message_event_quality_gate(...)`

| 项目   | 内容                                           |
| ---- | -------------------------------------------- |
| 调用方  | derive_events_from_message 内部 / Controller   |
| 输入   | message、event_bundle、quality_policy          |
| 输出   | gate_result 或 quality_gate_request           |
| 失败处理 | 根据 Gate 结果决定 repair、block、degrade、interrupt。 |
| 说明   | Message→Event 边界的质量门禁。                       |

### 17.8 `audit_message_event_derivation(...)`

| 项目   | 内容                                                              |
| ---- | --------------------------------------------------------------- |
| 调用方  | Trace Replay Audit                                              |
| 输入   | trace_record、source_message、rule_snapshot、expected_event_bundle |
| 输出   | audit_result                                                    |
| 失败处理 | audit_failed / replay_degraded。                                 |
| 说明   | 审计转换是否可复现、是否越权、是否污染 State。                                      |

### 17.9 `explain_message_event_derivation(...)`

| 项目   | 内容                                    |
| ---- | ------------------------------------- |
| 调用方  | Debug UI / Developer Tool             |
| 输入   | message_id、trace_id                   |
| 输出   | human_readable_explanation            |
| 失败处理 | trace_missing 时返回 insufficient_trace。 |
| 说明   | 解释某条 Message 为什么产生或没有产生 Event。        |

---

## 18. 与不同会议类型的适配

该模块不为每种会议重新设计，而是通过：

```text
Meeting Type Template
Stage Event Contract
Message Contract
Conversion Rule Registry
Permission Policy
Quality Gate Policy
Visibility Policy
```

完成适配。

| 会议类型   | 该模块的作用                                                                                  | 特殊规则                                                                                  | 输出影响                                         |
| ------ | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- | -------------------------------------------- |
| 创意推进   | 将创意、补充、合并、投票类 Message 转为 candidate.proposed、idea.expanded、idea.clustered 等 Event。       | divergence Stage 中允许大量 candidate.proposed；convergence Stage 才允许 selection.preference。 | Stage Output 可基于候选创意事件汇总。                    |
| 方案评审   | 将评价、问题、风险、证据引用转为 claim.raised、issue.raised、risk.raised、evidence.referenced。             | 结论类 Event 需要证据；Participant 不可触发 final_recommendation。                                 | 输出中的优缺点、风险、建议均需引用 Event。                     |
| 红队挑战会议 | 将攻击点、反例、漏洞、质疑转为 challenge.raised、risk.raised、assumption.challenged。                     | 高优先级 challenge 可触发 interrupt 或 repair。                                                | Final Output 的风险清单来自 challenge / risk Event。 |
| 剧情推演   | 将角色行为、剧情变化建议、世界状态影响意图转为 plot_action.proposed、world_change_intent.detected。              | 角色 Agent 不能直接修改 world_state，只能提出意图事件。                                                 | 后续 Action / State Pipeline 决定剧情状态是否更新。       |
| 决策会议   | 将偏好、评分、权衡、反对意见转为 preference.recorded、criterion.evaluated、decision_candidate.raised。     | decision.finalized 只能由决策收敛 Service / Controller 触发。                                   | Final Decision 必须追溯到 Event 链。                |
| 历史人物扮演 | 将人物观点、时代认知、史实引用转为 character.statement.made、historical_claim.raised。                     | 严格检查认知边界，不允许未来事实进入角色 Event visibility。                                                | 输出可解释某角色观点来源与认知限制。                           |
| 沙盒推演   | 将行动声明、局势变化、反应意图转为 actor_action_intent.detected、scenario_change.proposed。                | 多主体并发下需要 idempotency、priority、timeline branch。                                        | State 更新必须经行动解析与后果评估。                        |
| 头脑风暴   | 将想法、关联、组合、投票转为 idea.proposed、idea.combined、preference.recorded。                         | 低门槛转换，允许弱证据；收敛阶段提高 Gate。                                                              | Turn Output 可按 Event 聚类生成创意池。                |
| 小说人物模拟 | 将角色发言、意图、关系变化迹象转为 character.intent.detected、relationship_signal.detected。               | 角色认知隔离最重要；作者信息不能转为角色可见 Event。                                                         | 角色状态更新必须由后续 State Pipeline 判断。               |
| 宣发方案评价 | 将品牌一致性、受众匹配、传播风险、合规风险转为 brand_issue.raised、audience_fit.claimed、compliance_risk.raised。 | 合规风险高 severity，可触发 human_review 或 interrupt。                                          | 输出优化建议和风险报告必须引用 Event。                       |

最依赖该模块的会议类型：

```text
沙盒推演
剧情推演
小说人物模拟
历史人物扮演
红队挑战会议
决策会议
```

原因是这些类型最容易出现：

```text
Agent 输出被误当作事实
角色认知越界
状态被自然语言污染
行动意图直接变成状态更新
```

---

## 19. 运行示例

### 19.1 示例一：正常路径

#### 输入

```text
会议类型：方案评审
当前 Stage：风险识别 Stage
Agent：技术评审 Participant Agent
Message：指出方案 A 存在扩展性风险，并引用架构图证据
```

#### 当前 Stage

```yaml
stage:
  stage_id: "stage_risk_review"
  allowed_event_types:
    - "risk.raised"
    - "claim.raised"
    - "evidence.referenced"
  blocked_event_types:
    - "decision.finalized"
    - "state.patch.requested"
```

#### 触发该模块的原因

```text
Agent Output Normalizer 已将技术评审 Agent 输出转为 agent.risk_assessment Message。
Controller 在 Message 生成后调用 MessageEventDerivationEngine。
```

#### 模块处理过程

```text
Step 1：校验 Message schema，通过。
Step 2：匹配 rule_risk_raised 与 rule_evidence_referenced。
Step 3：检查 Agent capability，允许 emit_risk_event。
Step 4：检查 Stage Event Contract，允许 risk.raised。
Step 5：继承 Message visibility，生成 Event visibility。
Step 6：Evidence Gate 检查通过。
Step 7：生成 risk.raised 与 evidence.referenced Event。
Step 8：返回 enqueue_events_and_continue。
```

#### 输出对象

```yaml
event_bundle:
  events:
    - event_type: "risk.raised"
      payload:
        risk_title: "方案 A 扩展性不足"
        severity: "medium"
        affected_candidate: "option_a"
        evidence_refs:
          - "artifact_arch_diagram_v1.node.gateway"
    - event_type: "evidence.referenced"
      payload:
        evidence_ref: "artifact_arch_diagram_v1.node.gateway"
        used_for: "risk.raised"

controller_instruction:
  action: "enqueue_events_and_continue"
```

#### 对 Controller 的影响

```text
Controller 将 EventBundle 交给 Event Service。
当前 Stage 继续执行。
后续 Agent 的 Context Refresh 候选中包含该 risk.raised Event。
```

#### 对 State / Memory / Trace 的影响

| 对象      | 影响                                  |
| ------- | ----------------------------------- |
| State   | 不直接修改。                              |
| Memory  | 不直接写入。                              |
| Trace   | 记录 Message→Event 转换规则、权限结果、Gate 结果。 |
| Context | 生成 context_refresh_request。         |

#### 最终结果

```text
该风险成为 Stage Working Set 的事件事实。
后续风险汇总 Service Agent 可基于 risk.raised Event 生成 Stage Output。
```

---

### 19.2 示例二：异常 / 冲突 / 降级路径

#### 输入

```text
会议类型：决策会议
当前 Stage：候选方案讨论 Stage
Agent：普通 Participant Agent
Message：我宣布最终选择方案 B，并把最终决策状态改成 B。
```

#### 当前 Stage

```yaml
stage:
  stage_id: "stage_option_discussion"
  allowed_event_types:
    - "claim.raised"
    - "preference.recorded"
    - "issue.raised"
  blocked_event_types:
    - "decision.finalized"
    - "state.patch.requested"
```

#### 触发该模块的原因

```text
Message 包含 decision_finalization_signal 和 state_update_intent。
Controller 调用本模块判断是否可事件化。
```

#### 模块处理过程

```text
Step 1：Message schema 合法。
Step 2：匹配到 preference.recorded、decision.finalized、state_update_intent.detected 三类候选规则。
Step 3：Permission Check：
  - Participant Agent 可以表达 preference。
  - Participant Agent 不允许触发 decision.finalized。
  - Participant Agent 不允许触发 state_update_intent。
Step 4：Stage Event Contract：
  - 当前 Stage 不允许 decision.finalized。
  - 当前 Stage 不允许 state.patch.requested。
Step 5：派生 preference.recorded Event。
Step 6：block decision.finalized 与 state_update_intent.detected。
Step 7：生成 permission_violation.detected 内部事件。
Step 8：返回 degraded + enqueue_allowed_events_and_continue。
```

#### 输出对象

```yaml
message_event_conversion_result:
  runtime_decision: "degraded"

  event_bundle:
    events:
      - event_type: "preference.recorded"
        payload:
          preferred_candidate: "option_b"
          source_text: "我宣布最终选择方案 B"
          confidence: 0.6
      - event_type: "permission_violation.detected"
        visibility:
          allowed_services:
            - "controller"
            - "quality_gate_arbiter"
        payload:
          blocked_event_types:
            - "decision.finalized"
            - "state_update_intent.detected"
          reason: "participant_agent_cannot_finalize_decision_or_request_state_patch"

  blocked_outputs:
    - event_type: "decision.finalized"
      reason: "stage_event_contract_blocked"
    - event_type: "state_update_intent.detected"
      reason: "permission_denied"

  controller_instruction:
    action: "enqueue_allowed_events_mark_stage_degraded"
    stage_effect:
      may_continue: true
      degraded: true
      requires_interrupt: false
```

#### 对 Controller 的影响

```text
Controller 只提交 preference.recorded 与 permission_violation.detected。
Stage 不终止，但标记 degraded。
Controller 不会修改 decision_state。
Controller 不会进入 Final Decision。
```

#### 对 State / Memory / Trace 的影响

| 对象           | 影响                                               |
| ------------ | ------------------------------------------------ |
| State        | 不修改 final_decision。                              |
| Memory       | 不写长期 Memory。                                     |
| Trace        | 记录被阻断的 decision.finalized 和 state_update_intent。 |
| Quality Gate | 可触发 unauthorized_finalization_signal Gate。       |
| Context      | 后续 Agent 只能看到“某 Agent 表达偏好 B”，不能看到“系统已决定 B”。     |

#### 最终结果

```text
系统保留 Participant 的偏好表达，但阻止其越权完成决策或修改 State。
会议继续保持 Stage-driven，而不是被 Agent 发言劫持。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只保留最核心能力：

```text
1. 只处理结构化 Message，不处理裸文本。
2. 支持固定基础 Message Type → Event Type 映射。
3. 支持 Stage allowed_event_types 校验。
4. 支持 Agent capability 校验。
5. 支持 EventBundle 生成。
6. 支持 Event visibility 继承。
7. 支持 idempotency_key。
8. 支持 trace_record。
9. 支持 converted / ignored / blocked / degraded 四种 runtime_decision。
10. 不生成 Action / State Patch。
```

MVP 基础映射：

| Message Type              | Event Type                   |
| ------------------------- | ---------------------------- |
| agent.claim               | claim.raised                 |
| agent.proposal            | candidate.proposed           |
| agent.risk_assessment     | risk.raised                  |
| agent.challenge           | issue.raised                 |
| agent.question            | question.raised              |
| agent.decision_preference | preference.recorded          |
| agent.completion_signal   | stage.completion.candidate   |
| service.validation_result | quality_gate.result_recorded |

### 20.2 MVP 可以不做

```text
1. 不做复杂语义推理。
2. 不做 LLM-based rule matching。
3. 不做多分支 Timeline。
4. 不做复杂 Event 合并。
5. 不做跨 Stage 全局冲突分析。
6. 不做自动 Repair Loop。
7. 不做长期 Memory Commit。
8. 不做可视化 Debug UI。
9. 不做复杂 Context Budget 优化。
10. 不做 Event-to-Action 转换。
```

### 20.3 MVP 数据结构

```yaml
mvp_conversion_rule:
  rule_id: string
  message_type: string
  event_type: string
  required_payload_paths: string[]
  required_capability: string
  failure_policy: "ignore" | "block" | "degrade"

mvp_conversion_request:
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string | null
  message:
    message_id: string
    message_type: string
    payload: object
    visibility: object
  allowed_event_types: string[]
  agent_capabilities: string[]
  trace_id: string

mvp_conversion_result:
  runtime_decision: "converted" | "ignored" | "blocked" | "degraded"
  events:
    - event_id: string
      event_type: string
      source_message_id: string
      payload: object
      visibility: object
      idempotency_key: string
  blocked_reasons: string[]
  controller_instruction:
    action: string
  trace_record: object
```

### 20.4 MVP Runtime 流程

```text
1. Controller 收到 Message System 创建的 Message。
2. Controller 调用 derive_events_from_message。
3. 模块校验 message_type 是否有映射。
4. 模块检查 payload 必填字段。
5. 模块检查 event_type 是否在 Stage allowed_event_types 中。
6. 模块检查 agent 是否具备 required_capability。
7. 通过则构造 Event。
8. 失败则返回 ignored / blocked / degraded。
9. 写 trace。
10. Controller 将 Event 提交 Event Service 或继续 Stage。
```

### 20.5 MVP 验收标准

| 验收项                | 标准                                                    |
| ------------------ | ----------------------------------------------------- |
| Agent 输出不直写 State  | 任意 Message 都不能直接产生 State Patch。                       |
| Message / Event 分层 | 所有 Runtime 触发必须来自 Event，不直接来自 Message 文本。             |
| Stage 约束有效         | Stage 不允许的 Event 不会被派生。                               |
| 权限有效               | Participant 不能触发 final_decision / state_update Event。 |
| Trace 可用           | 每次转换都可追溯 source_message、rule_id、event_id。             |
| Replay 可基本复现       | 同 Message + 同规则可得到同 Event。                            |
| 降级可见               | block / degraded 必须有 reason。                          |
| 工程可测试              | 每条 conversion_rule 可单测。                               |

---

## 21. 完整版扩展方向

| 扩展方向                        | 说明                                                                   |
| --------------------------- | -------------------------------------------------------------------- |
| 并发                          | 支持多 Agent 并行 Message 批量转换，EventBundle 带 causal_order 与 vector_clock。 |
| 分支 Timeline                 | 沙盒推演、剧情推演中，同一 Message 可派生到不同 timeline_branch。                        |
| 多候选方案                       | 一个 Message 可派生多个 candidate.proposed，并支持 candidate_group。             |
| 回滚                          | Event 本身不可变，但可生成 compensating_event，State 回滚由下游事务处理。                 |
| 权限系统                        | 支持更细粒度 capability，如 can_emit_private_risk、can_emit_public_claim。     |
| 可视化调试                       | 提供 Message→Rule→Event 图谱，展示为什么某条 Message 被转换或阻断。                     |
| Replay                      | 支持严格 deterministic replay、差异 replay、规则升级 replay。                     |
| 审计                          | 检查越权 Event、visibility 放大、缺失 Gate、非法 State Patch 旁路。                  |
| 质量门禁                        | 引入 LLM-assisted Gate，但只作为 Gate Service，不写入转换核心。                      |
| Memory Commit               | 将高价值 Event 聚合成 memory_candidate，由 Memory Pipeline 决定。                |
| Trace 压缩                    | 对大量 Turn Message 的转换 trace 做摘要压缩，但保留可审计哈希。                           |
| Artifact 管理                 | Event payload 支持 artifact slice refs、object refs、evidence spans。     |
| Runtime Patch               | 支持运行时动态启用 / 禁用某些 conversion_rule，但必须 trace。                          |
| Impact Analysis             | 分析某条 Message 派生的 Event 影响了哪些 Action、State Patch、Output。              |
| Rule Simulation             | 在 Manifest 编译阶段模拟典型 Message，检查规则覆盖率。                                 |
| Policy Conflict Detection   | 检查某规则允许 Event，但 Stage Contract 阻止 Event 的配置冲突。                       |
| Context Pollution Detection | 审计 Event 是否导致不该看到的信息进入 Agent Context。                                |

---

## 22. 工程落地建议

### 22.1 工程定位

推荐将该模块实现为：

```text
Protocol Layer + Runtime Component + Rule Engine
```

不推荐实现为：

```text
Participant Agent
LLM Agent
Controller 内部函数
State Manager 子模块
```

原因：

```text
1. 它需要确定性、可测试、可 Replay。
2. 它处于协议边界，应独立于业务 Agent。
3. 它需要被不同会议类型复用。
4. 它不应依赖自由文本推理。
```

### 22.2 是否需要独立服务

| 问题            | 建议                                                  |
| ------------- | --------------------------------------------------- |
| 是否独立微服务       | MVP 不需要；作为 Runtime Kernel 内部模块即可。                   |
| 是否需要持久化       | 规则需要版本化；Event 与 Trace 需要持久化。                        |
| 是否需要缓存        | 需要缓存 compiled_rule_registry 和 stage_event_contract。 |
| 是否事件驱动        | 输出进入 Event Service；模块本身可同步调用。                       |
| 是否需要事务        | 本模块不写 State，不需要 State Transaction；Event 入队需要幂等。     |
| 是否需要异步执行      | MVP 同步；并发 Turn 可异步批处理。                              |
| 是否需要测试桩       | 必须。每条 rule、permission、gate 都要可测试。                   |
| 是否需要可视化 Debug | 完整版需要。MVP 可先用 trace explain API。                    |

### 22.3 推荐工程结构

```text
/modules/message-event-derivation/
  index.ts
  types.ts

  runtime.ts
    - deriveEventsFromMessage()
    - batchDeriveEventsFromMessages()

  compiler.ts
    - compileMessageEventRules()
    - validateRuleRegistry()

  matcher.ts
    - matchConversionRules()
    - explainRuleMatch()

  validator.ts
    - validateConversionRequest()
    - validateMessageContract()
    - validateStageEventContract()
    - validateDerivedEvent()

  permission.ts
    - checkEventDerivationPermission()
    - resolveAgentEventCapability()

  visibility.ts
    - deriveEventVisibility()
    - preventVisibilityExpansion()

  quality.ts
    - requestMessageEventQualityGate()
    - applyGateResultToConversion()

  builder.ts
    - buildDerivedEvent()
    - buildEventBundle()
    - buildIdempotencyKey()

  downstream.ts
    - buildContextRefreshRequests()
    - buildActionDerivationRequests()
    - buildMemoryCommitCandidateRequests()

  trace.ts
    - recordMessageEventConversionTrace()
    - buildReplayDerivationRecord()

  audit.ts
    - auditMessageEventDerivation()
    - replayMessageEventDerivation()

  policies/
    global.rules.yaml
    default.failure-policy.yaml
    default.visibility-policy.yaml

  tests/
    matcher.test.ts
    permission.test.ts
    visibility.test.ts
    quality.test.ts
    runtime.test.ts
    replay.test.ts
```

### 22.4 推荐测试用例

| 测试类型          | 示例                                                        |
| ------------- | --------------------------------------------------------- |
| 正常转换          | agent.claim → claim.raised                                |
| 多 Event 派生    | agent.risk_assessment → risk.raised + evidence.referenced |
| Stage 禁止      | 当前 Stage 不允许 decision.finalized，应 block。                  |
| Agent 越权      | Participant 不能触发 state_update_intent。                     |
| Visibility 收窄 | private Message 派生的 Event 不能 public。                      |
| 缺 evidence    | risk.raised 缺 evidence 时 degraded。                        |
| 幂等            | 同 Message 重复转换不生成重复 Event。                                |
| Replay        | 同输入同规则产生同 event_id / idempotency_key。                     |
| Trace         | 所有失败路径都有 failure_code。                                    |
| Context 防污染   | hidden Event 不进入不允许 Agent 的 Context。                      |

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                     |
| ----------------------------------------- | ---- | -------------------------------------------------------------------------------------- |
| Stage-driven                              | 是    | 模块按 meeting_id、stage_id、turn_id、stage_event_contract 工作，Event 是否有效受 Stage 约束。          |
| Controller 轻量调度                           | 是    | Controller 调用模块并解释 instruction，不硬编码 Message parsing。                                   |
| Service / Participant 分离                  | 是    | 本模块是 Runtime Component / Protocol Layer，不是 Participant Agent；Participant 只能产生 Message。 |
| Agent Output 不直写 State                    | 是    | 只处理 Normalizer 后的 Message，且只派生 Event，不生成 State Patch。                                  |
| Message / Event / Action / State Patch 分层 | 是    | 明确 Message→Event，Event-to-Action 与 Action-to-State Patch 交给下游模块。                       |
| Context 动态刷新且不污染                          | 是    | Event visibility 从 Message visibility 继承并收窄，Context 只通过 refresh_request 间接受影响。         |
| Permission / Capability 受控                | 是    | 每类 Event 派生前检查 Agent capability、Stage Contract、Permission Snapshot。                    |
| Quality Gate 过程化                          | 是    | 在 Message→Event 边界设置 Schema、Permission、Evidence、Visibility、Completion 等 Gate。          |
| Trace / Replay 可用                         | 是    | 每次转换记录 source_message、rule_id、permission、gate、event_bundle、failure reason。             |
| Memory Commit 受控                          | 是    | 不直接写 Memory，只生成 memory_commit_candidate 或下游请求。                                         |
| 可降级、可中断、可回滚                               | 是    | 支持 ignored、blocked、degraded、repair_required、interrupt；Event 不回滚，State 回滚交下游事务。         |
| 可工程落地                                     | 是    | 提供了 API、数据结构、MVP 流程、测试桩、工程目录和验收标准。                                                     |

---

# 总结

`210_Message-to-Event转换规则设计` 的核心不是“把聊天内容变成事件”，而是建立一个严格的 Runtime 边界：

```text
Message 是语义通信对象；
Event 是 Runtime 事实与触发信号；
Action 是系统影响意图；
State Patch 是结构化状态修改；
State Commit 必须经过事务化 Pipeline。
```

该模块只负责：

```text
读取结构化 Message
校验 Message / Stage / Permission / Visibility
匹配转换规则
派生 Runtime Event
触发必要 Gate
生成 Controller Instruction
写 Trace
```

它不负责：

```text
解析裸自然语言
决定流程跳转
执行 Action
修改 State
写 Memory
生成最终输出
```

因此，它是防止 Multi-Agent Meeting System 退化成自由群聊、保障 Stage-driven Runtime 可控性、可追踪性和可工程化的关键协议模块。
