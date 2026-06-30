下面是可直接作为系统设计章节使用的 **`230_Agent影响机制设计`**。我按你附件中的统一口径展开：系统不是自由群聊，而是 Stage-driven Runtime；Controller 只调度，不内置所有判断；Agent 输出必须经协议层、Message/Event/Action/State Patch Pipeline 才能产生影响；State Patch Proposal 由 State Management Agent 执行，不允许 Agent 或本模块直接写 State。

# 230_Agent影响机制设计 模块设计文档

## 0. 命名修正建议

`Agent影响机制` 这个名字容易被误解为“Agent 之间互相说服、影响观点”的社交机制。

更准确的工程命名建议是：

```text
Agent Impact Resolution Mechanism
Agent Impact Resolver
Agent Influence Policy Runtime
```

本文仍使用：

```text
230_Agent影响机制设计
```

但其真实含义是：

```text
Agent 输出在 Runtime 中被允许产生哪些影响、通过什么通道产生影响、影响到哪里、是否需要校验、是否能提交、是否会改变后续 Agent 调用、Stage 流程、Context View、State、Memory、Output 的系统级解析与裁决机制。
```

---

## 1. 模块一句话定义

```text
Agent影响机制是位于 Agent Output Normalizer 之后、Message/Event/Action/State Patch Pipeline 之上的 Runtime Policy Component，用于把 Agent 输出产生的“潜在影响”解析为受控的消息影响、流程影响、上下文影响、状态影响、记忆影响和输出影响，并确保任何影响都不能绕过 Stage、Permission、Quality Gate、Trace 与 State Transaction。
```

它解决的核心问题是：

```text
Agent 可以表达观点、提出建议、生成候选内容、触发事件，但不能直接控制流程、污染上下文、修改状态或决定最终结论。
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Agent影响机制时的后果                                                                  |
| ----------------------------- | --------------------------------------------------------------------------------- |
| 流程控制问题                        | 某个 Agent 一句话“我认为可以结束会议”就可能被 Controller 误认为 Stage 完成，导致跳过 Gate、跳过其他 Agent、跳过收敛。    |
| Agent 输出不可控问题                 | Participant Agent 的自然语言输出可能同时包含观点、命令、状态更新、对其他 Agent 的要求、最终结论，Runtime 不知道哪些能生效。    |
| State 污染问题                    | Agent 说“当前方案已被采纳”“角色已经死亡”“风险等级为高”后，如果直接写入 State，会导致事实、推测、建议、结论混杂。                 |
| Message / Event / Action 混乱问题 | Agent 的一句话可能既是 Message，又像 Event，又像 Action，又像 State Patch；没有分层机制会导致协议混乱。           |
| Context 污染问题                  | 某个 Agent 的输出可能被错误注入所有后续 Agent Context，造成认知越界、证据越界、角色越界、历史越界。                      |
| Trace / Replay 不可用问题          | 如果 Agent 输出直接影响流程，Replay 时无法解释“为什么下一个 Agent 被调用”“为什么 Stage 被终止”“为什么 State 被改”。    |
| 质量门禁缺失问题                      | Agent 输出中的结论可能没有 evidence、没有 confidence、没有风险标记，却直接进入 Stage Output 或 Final Output。 |
| 工程扩展困难问题                      | 每新增一种会议类型，就要在 Controller 里硬编码“这个 Agent 输出会影响谁、影响什么、怎么影响”，Controller 会变成巨型规则引擎。    |

### 2.2 它解决的核心矛盾

| 系统矛盾                       | Agent影响机制的解决方式                                                                               |
| -------------------------- | -------------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime      | 将自然语言输出拆成 Message、Event、Action Proposal、State Patch Proposal、Context Refresh Request 等结构化对象。 |
| Agent 自主性 vs 系统可控性         | Agent 可以提出影响意图，但影响是否生效由 Impact Policy、Permission、Quality Gate、Controller 共同决定。               |
| 流程灵活性 vs 状态一致性             | 支持 Agent 触发 repair、interrupt、advance、degrade 等流程建议，但所有状态变化必须走事务提交。                           |
| 上下文充分性 vs 认知隔离             | Agent 输出可以进入后续 Context，但必须经 Visibility Rule、Context Budget、Boundary Contract 裁剪。             |
| 并发执行 vs 事务安全               | 多个 Agent 同时输出时，本模块生成 Impact Plan，再交由 State Transaction / Conflict Check 处理。                  |
| 质量判断 vs Controller 轻量化     | Controller 不判断内容好坏，只解释本模块返回的 `runtime_decision` 和 `controller_instruction`。                  |
| Agent 影响其他 Agent vs 避免群聊退化 | 影响通过 Context View、Message Routing、Invocation Scheduler 生效，而不是 Agent 自由互相喊话。                  |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                              |
| ------------------------- | ---: | ----------------------------------------------- |
| Runtime Kernel 层          |    是 | 接收 Runtime 触发点，生成 Impact Resolution Result。     |
| Controller 层              | 间接属于 | Controller 调用它，但不把它的规则硬编码进 Controller。          |
| Protocol 层                |    是 | 负责把 Agent 输出的潜在影响映射到协议对象。                       |
| Message / Event 层         |    是 | 读取 Message / Event，决定其影响边界。                     |
| Agent Invocation 层        |    是 | 影响后续 Agent 是否被调用、以什么 Context View 被调用。          |
| State Management 层        | 间接属于 | 生成 State Patch Proposal，但不提交 State。             |
| Context Management 层      |    是 | 生成 Context Refresh Request / Visibility Impact。 |
| Memory 层                  | 间接属于 | 生成 Memory Commit Request，但不直接写 Memory。          |
| Quality Gate 层            |    是 | 对 Agent 输出影响进行过程化 Gate。                         |
| Trace / Audit 层           |    是 | 所有影响决策都必须进入 Trace。                              |
| Permission / Capability 层 |    是 | 检查 Agent 是否有能力提出某类影响。                           |
| Artifact / Object Store 层 | 间接属于 | Agent 输出生成 Artifact 时，本模块只登记影响，不存储实体内容。         |

### 3.2 与核心对象关系

| 对象                               | 关系                                                                                             |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Agent 输出后、Event 入队前、Action 生成后、State Patch 提交前调用本模块；本模块返回 Controller Instruction。 |
| Runtime Kernel                   | Kernel 提供运行时上下文、事务上下文、trace_context；本模块是 Kernel 内的 Impact Resolution Component。                |
| Stage Runtime                    | 本模块判断 Agent 输出是否影响 Stage 继续、暂停、repair、degrade、complete、advance。                                |
| Turn Runtime                     | 在 Turn Mode 中，本模块累计 Turn Impact，决定是否触发下一轮、停止条件、收敛 Gate。                                        |
| Agent Invocation Gateway         | 本模块输出 Context Refresh Request、Invocation Reorder Request、Agent Visibility Impact。              |
| Agent Output Normalizer          | 本模块不解析原始输出；只读取 Normalizer 之后的 normalized output / message candidate。                           |
| Message System                   | 本模块读取 Message，生成 visibility / routing / event conversion impact，不直接替代 Message System。          |
| Event Service                    | 本模块可发布 `agent.impact.resolved`、`impact.blocked`、`impact.requires_gate` 等 Event。                |
| Action Pipeline                  | 本模块可生成或过滤 Action Proposal，决定是否允许进入 Action Pipeline。                                            |
| State Management Agent           | 本模块生成 State Patch Proposal；State Management Agent 才能 validate、transaction、commit。              |
| Memory System                    | 本模块生成 Memory Commit Request；Memory System 决定是否写入长期记忆。                                          |
| Context Manager                  | 本模块请求 Context Refresh；Context Manager 负责实际生成 Context View。                                     |
| Quality Gate Arbiter             | 本模块触发 Gate；Arbiter 返回 pass / repair / block / degraded / no-go。                                |
| Trace Replay Audit               | 本模块记录影响解析、权限判断、Gate 结果、State Patch 引用、Controller Instruction。                                  |
| Permission Runtime               | 本模块调用 Permission Runtime 检查 Agent 是否可产生某类影响。                                                   |
| Artifact Store / Object Registry | 不直接依赖；仅在 Agent 输出包含 Artifact 引用时登记 `artifact_impact_ref`。                                      |

---

## 4. 模块核心职责

| 职责               | 说明                                                                 | 输入                                        | 输出                             | 触发时机                 | 下游影响                              |
| ---------------- | ------------------------------------------------------------------ | ----------------------------------------- | ------------------------------ | -------------------- | --------------------------------- |
| 影响通道识别           | 判断 Agent 输出属于 message、context、flow、action、state、memory、output 哪类影响 | normalized_output, message                | impact_channel_set             | Agent 输出后            | 决定后续进入哪个 Pipeline                 |
| 影响权限裁决           | 判断该 Agent 是否有权提出或触发该类影响                                            | agent_id, capability, permission_snapshot | permission_decision            | 影响解析后                | block / degrade / allow           |
| Message 影响解析     | 判断该 Message 是否影响其他 Agent、是否可见、是否触发 Event                           | message, routing_rule, visibility_rule    | message_impact_plan            | Message 生成后          | 影响 Message Routing / Context View |
| Event 影响解析       | 判断 Message-to-Event 后的 Event 是否可入队、是否要重排、是否触发 interrupt            | event, stage_policy                       | event_impact_decision          | Event 入队前            | 影响 Event Queue / Interrupt Policy |
| Action 影响解析      | 判断 Event 或 Agent 输出是否可生成 Action Proposal                           | event, action_policy                      | action_proposal / action_block | Event 处理时            | 进入 Action Pipeline 或被丢弃           |
| State Patch 影响解析 | 判断 Action 是否需要生成 State Patch Proposal，以及写入哪个 State 层               | action_proposal, state_schema             | state_patch_proposal           | Action 生成后           | 进入 State Patch Pipeline           |
| Context 影响解析     | 判断 Agent 输出是否进入后续 Agent Context，进入谁的视图，以什么摘要形式进入                   | message, visibility, context_budget       | context_refresh_request        | Agent 输出后 / Turn 结束后 | 影响后续 Agent Invocation             |
| Stage 流程影响裁决     | 判断输出是否建议 Stage repair、pause、continue、complete、degrade、terminate    | impact_plan, gate_result                  | controller_instruction         | Stage 执行中 / 完成前      | 影响 Controller 调度                  |
| Turn 聚合影响        | 在 Turn Mode 中汇总多 Agent 影响，避免单个 Agent 过度主导                          | turn_messages, turn_events                | turn_impact_summary            | Turn 结束时             | 影响 Turn Output / 下一轮              |
| Output 影响解析      | 判断 Agent 输出是否能进入 Stage Output / Final Output 的候选池                  | claims, candidates, evidence              | output_contribution_plan       | Stage Output 前       | 影响 Output Synthesizer             |
| Quality Gate 触发  | 对高风险影响、无证据结论、越界输出、冲突 Patch 触发 Gate                                 | impact_plan                               | quality_gate_request           | 影响生效前                | repair / block / no-go            |
| Trace 记录         | 记录每次影响解析链路和决策理由                                                    | all inputs/outputs                        | trace_record                   | 每次运行后                | 支持 replay / audit                 |

---

## 5. 模块不负责什么

| 不负责事项              | 应由谁负责                                           | 边界原因                                  |
| ------------------ | ----------------------------------------------- | ------------------------------------- |
| 不负责直接调用 Agent      | Agent Invocation Gateway / Controller           | 本模块只影响调用计划，不执行调用。                     |
| 不负责解析原始自然语言输出      | Agent Output Normalizer                         | 本模块只处理 normalized output。             |
| 不负责 Message 存储     | Message Store                                   | 本模块只生成 message impact plan。           |
| 不负责 Event Queue 执行 | Event Service                                   | 本模块只决定 Event 是否可入队、是否需要 Gate。         |
| 不负责 Action 执行      | Action Pipeline                                 | 本模块只生成或过滤 Action Proposal。            |
| 不负责 State 写入       | State Management Agent / Transaction Manager    | 防止状态污染和越权写入。                          |
| 不负责 Memory 实际写入    | Memory Commit Pipeline                          | 本模块只生成 Memory Commit Request。         |
| 不负责质量评价本身          | Quality Gate Arbiter / Supervisor Service Agent | 本模块只触发 Gate 并解释 Gate 结果。              |
| 不负责最终报告创作          | Output Synthesizer                              | 本模块只决定哪些 Agent 输出可作为贡献来源。             |
| 不负责业务事实判断          | Domain Knowledge / Evidence Checker             | 本模块只检查是否具备证据、权限、结构与边界。                |
| 不负责用户交互解释全部细节      | User-facing Output Layer                        | 本模块可生成 user_visible_summary，但不替代最终说明。 |

MVP 不做复杂社会影响模型、Agent 说服力评分、人格权重传播、长期关系演化；这些属于高级扩展，不应进入核心 Runtime MVP。

---

## 6. 核心概念与数据对象

| 概念                  | 定义                                                                  | 作用                      | 生命周期           |         是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ------------------- | ------------------------------------------------------------------- | ----------------------- | -------------- | ----------------: | ---------: | ---------: | -----: |
| Impact Channel      | Agent 输出可产生影响的通道，如 message/context/flow/action/state/output         | 防止影响混杂                  | 单次解析           |                 否 |          否 |          是 |      否 |
| Impact Intent       | 从 Agent 输出中识别出的“想产生影响”的意图                                           | 区分表达、建议、命令、状态修改         | 单次解析           |                 否 |          否 |          是 |      否 |
| Impact Plan         | 本模块生成的完整影响计划                                                        | 供 Controller 执行         | Stage / Turn 内 |              可选摘要 |          否 |          是 |  管理端可见 |
| Impact Decision     | 对某项影响的裁决：allow/block/degrade/repair/gate_required                   | 决定影响是否生效                | 单次解析           |                可选 |          否 |          是 |   部分可见 |
| Influence Scope     | 影响范围：self / target_agent / stage / turn / meeting / output / memory | 控制影响边界                  | 单次解析           |                 否 |          否 |          是 |      否 |
| Influence Target    | 影响目标对象，如 agent_id、stage_id、state_path、output_slot                   | 约束目标合法性                 | 单次解析           |                 否 |          否 |          是 |      否 |
| Visibility Impact   | Agent 输出对后续 Context View 可见性的影响                                     | 防止上下文污染                 | Stage / Turn 内 |                可选 |          否 |          是 |      否 |
| Invocation Impact   | 对后续 Agent 调用顺序、候选、跳过、补充调用的影响                                        | 支持动态调度但不自由群聊            | Stage / Turn 内 |                可选 |          否 |          是 |      否 |
| Flow Impact         | 对 Stage / Turn 状态的影响，如 pause、repair、advance、complete                | 交给 Controller 执行        | 单次 / Stage     |              是，摘要 |          否 |          是 |   可见摘要 |
| Action Influence    | 输出转成 Action Proposal 的影响                                            | 进入 Action Pipeline      | 单次解析           |                 否 |          否 |          是 |      否 |
| State Influence     | 输出对 State Patch Proposal 的潜在影响                                      | 进入 State Patch Pipeline | 单次解析           | Proposal 可入 State |          否 |          是 |      否 |
| Memory Influence    | 输出是否应进入 Memory Commit                                               | 控制长期记忆污染                | Stage / Final  |                可选 |          是 |          是 |  通常不可见 |
| Output Contribution | Agent 输出是否能进入 Stage Output / Final Output 候选                        | 控制最终输出来源                | Stage          |                 是 |     是，最终摘要 |          是 |      是 |
| Impact Gate Request | 对某类影响触发质量门禁                                                         | 过程化质量控制                 | 单次解析           |                 否 |          否 |          是 |      否 |
| Impact Violation    | 影响违规记录，如越权、无证据、冲突、越界                                                | 调试、降级、审计                | Meeting 生命周期   |                 是 |      严重时写入 |          是 |   可见摘要 |
| Impact Trace Record | 完整影响解析记录                                                            | Replay / Audit          | 长期 Trace       |                 否 |          否 |          是 |  管理端可见 |

对象层级：

```text
Agent Output
→ Normalized Agent Output
→ Message
→ Impact Intent
→ Impact Plan
  → Message Impact
  → Event Impact
  → Action Impact
  → State Patch Impact
  → Context Impact
  → Flow Impact
  → Output Impact
  → Memory Impact
→ Impact Decision
→ Controller Instruction
→ Trace Record
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                                          |
| -------------------- | ----------------------------------------------------------- |
| meeting_id           | 当前 Meeting 实例 ID。                                           |
| meeting_type         | 当前会议类型，用于加载 Impact Policy。                                  |
| stage_id             | 当前 Stage ID。                                                |
| turn_id              | 当前 Turn ID；非 Turn Mode 可为空。                                 |
| agent_id             | 产生输出或被影响的 Agent。                                            |
| agent_type           | participant / service。                                      |
| invocation_reason    | Agent 被调用的原因，如 stage_required、repair、turn_scheduled。        |
| current_state        | 当前 State Snapshot，只读。                                       |
| current_context_view | 本次 Agent 调用时看到的 Context View。                               |
| latest_agent_output  | 原始 Agent 输出引用，不直接解析，仅用于 Trace 关联。                           |
| normalized_output    | Output Normalizer 之后的结构化对象。                                 |
| latest_message       | 已生成的 Message。                                               |
| latest_event         | 已生成或待入队 Event。                                              |
| action_proposal      | 待校验 Action Proposal。                                        |
| state_patch_proposal | 待校验 State Patch Proposal。                                   |
| permission_snapshot  | 当前 Agent / Stage / Runtime 权限快照。                            |
| capability_snapshot  | Agent Capability / Service Capability / Runtime Capability。 |
| memory_snapshot      | 当前可读取 Memory 摘要。                                            |
| stage_contract       | 当前 Stage 的输入、输出、完成、Gate、可见性契约。                              |
| impact_policy        | Meeting Type / Stage Template 编译出的影响策略。                     |
| trace_context        | 当前 Trace span、correlation_id、replay_id。                     |

### 7.2 输出

| 输出                        | 说明                                                                    |
| ------------------------- | --------------------------------------------------------------------- |
| controller_instruction    | 给 Controller 的调度指令，如 continue、pause、repair、advance、degrade、terminate。 |
| runtime_decision          | 本次影响裁决总结果。                                                            |
| normalized_object         | 补充归一化后的影响对象，不替代 Output Normalizer。                                    |
| message                   | 可选：生成系统 Message，如 `impact.blocked.notice`。                            |
| event                     | 可选：发布 Runtime Event，如 `agent.impact.resolved`。                        |
| action_proposal           | 可选：生成或修正 Action Proposal。                                             |
| state_patch_proposal      | 可选：生成 State Patch Proposal，交给 State Patch Pipeline。                   |
| context_refresh_request   | 请求 Context Manager 刷新后续 Context View。                                 |
| invocation_update_request | 请求 Scheduler 调整后续 Agent 调用候选或顺序。                                      |
| quality_gate_request      | 请求 Quality Gate Arbiter 检查某类影响。                                       |
| memory_commit_request     | 请求 Memory Commit Pipeline 写入摘要。                                       |
| trace_record              | 本次影响解析完整记录。                                                           |
| audit_result              | Replay / Debug 时返回的审计结论。                                              |
| user_visible_summary      | 对用户可见的简短说明，如“本阶段因证据不足降级”。                                             |

---

## 8. Runtime 执行流程

### 8.1 完整流程

```text
Controller / Runtime Kernel
→ Agent Output Normalizer
→ Message System
→ Agent Impact Resolver
→ Permission Check
→ Quality Gate
→ Event / Action / State Patch Proposal
→ State Patch Pipeline
→ Context Refresh
→ Memory Commit
→ Trace
→ Controller Instruction
```

### Step 1：Controller 触发模块

| 项          | 内容                                                                               |
| ---------- | -------------------------------------------------------------------------------- |
| 输入         | meeting_id, stage_id, agent_id, normalized_output, latest_message, trace_context |
| 处理         | Controller 在 Agent 输出被 Normalizer 转成 Message 后调用本模块                              |
| 输出         | impact_resolution_request                                                        |
| 同步/异步      | 默认同步；大模型质量检查可异步 Gate                                                             |
| 失败处理       | 输入缺失则返回 `block_or_degrade`                                                       |
| 是否触发 Event | 可触发 `agent.impact.resolve.requested`                                             |
| 是否影响 Stage | 可能影响 Stage 是否继续                                                                  |

### Step 2：读取 Stage Contract 与 Impact Policy

| 项                | 内容                                          |
| ---------------- | ------------------------------------------- |
| 输入               | meeting_type, stage_contract, impact_policy |
| 处理               | 加载当前会议类型、当前 Stage 的影响规则                     |
| 输出               | effective_impact_policy                     |
| 失败处理             | policy 缺失则使用 default deny / minimal impact  |
| 是否触发 Event       | `impact.policy.fallback_used`               |
| 是否生成 State Patch | 可生成 degraded patch proposal                 |

### Step 3：识别 Impact Intent

| 项          | 内容                                                |
| ---------- | ------------------------------------------------- |
| 输入         | normalized_output, message                        |
| 处理         | 识别输出中包含哪些影响意图：表达观点、提出候选、请求他人回应、建议流程跳转、提出状态变更、声明结论 |
| 输出         | impact_intent_list                                |
| 失败处理       | 不可解析则只作为普通 Message，禁止 Action / State / Output 影响  |
| 是否影响 Stage | 通常不影响，除非输出不可解析导致 Stage partial                    |

### Step 4：映射 Impact Channel

| 项          | 内容                                                           |
| ---------- | ------------------------------------------------------------ |
| 输入         | impact_intent_list                                           |
| 处理         | 将意图映射到 message/context/event/action/state/output/memory/flow |
| 输出         | impact_channel_set                                           |
| 失败处理       | 未知 channel 丢弃并写 Trace                                        |
| 是否触发 Event | `impact.channel.detected`                                    |

### Step 5：Permission / Capability Check

| 项                | 内容                                                                               |
| ---------------- | -------------------------------------------------------------------------------- |
| 输入               | agent_id, agent_type, capability_snapshot, permission_snapshot, influence_target |
| 处理               | 检查 Agent 是否允许提出或触发该影响                                                            |
| 输出               | permission_decision                                                              |
| 失败处理             | block / degrade / human_review                                                   |
| 是否生成 State Patch | 权限违规可生成 violation patch proposal                                                 |
| 是否影响 Stage       | 严重越权可触发 interrupt                                                                |

### Step 6：Quality Gate 判断

| 项          | 内容                                                      |
| ---------- | ------------------------------------------------------- |
| 输入         | impact_plan, evidence, confidence, risk, stage_contract |
| 处理         | 对高风险、无证据、最终结论、状态变更、流程终止建议触发 Gate                        |
| 输出         | quality_gate_result                                     |
| 失败处理       | repair / degrade / block / no-go                        |
| 是否触发 Event | `impact.gate.failed`                                    |
| 是否影响 Stage | 可能阻止 Stage 完成                                           |

### Step 7：生成 Impact Plan

| 项                | 内容                                              |
| ---------------- | ----------------------------------------------- |
| 输入               | intent, channel, permission, gate               |
| 处理               | 生成受控影响计划                                        |
| 输出               | impact_plan                                     |
| 失败处理             | 生成最小影响：只存 Message，不传播到 Context / State / Output |
| 是否生成 State Patch | 仅生成 Proposal，不 Commit                           |

### Step 8：生成下游对象

| 影响类型           | 下游对象                                |
| -------------- | ----------------------------------- |
| Message Impact | routing_update, visibility_decision |
| Event Impact   | event_enqueue_request               |
| Action Impact  | action_proposal                     |
| State Impact   | state_patch_proposal                |
| Context Impact | context_refresh_request             |
| Flow Impact    | controller_instruction              |
| Memory Impact  | memory_commit_request               |
| Output Impact  | output_contribution_plan            |

### Step 9：写 Trace

| 项    | 内容                                                |
| ---- | ------------------------------------------------- |
| 输入   | impact_resolution_request, impact_plan, decisions |
| 处理   | 记录输入引用、输出引用、权限、Gate、失败、降级                         |
| 输出   | trace_record                                      |
| 失败处理 | Trace 写入失败时不应影响核心执行，但标记 `trace_degraded`          |

### Step 10：返回 Controller

| 项             | 内容                               |
| ------------- | -------------------------------- |
| 输入            | impact_plan, downstream_requests |
| 输出            | controller_instruction           |
| Controller 行为 | 按 instruction 执行调度，不自行解释内容质量     |

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Agent Output Normalized
→ Message Created
→ Agent Impact Resolver
  → Validate Input
  → Resolve Impact Intent
  → Map Impact Channel
  → Check Permission / Capability
  → Trigger Quality Gate if needed
  → Build Impact Plan
  → Emit Event / Action / Patch / Context Request
  → Write Trace
→ Return Controller Instruction
→ Controller Dispatch
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 调用时机                 | 是否调用 | 目的                                         |
| -------------------- | ---: | ------------------------------------------ |
| Meeting 创建时          |   可选 | 编译 meeting_type 的默认 impact policy。         |
| Runtime Manifest 编译时 |    是 | 固化每个 Stage 的 Agent 影响规则。                   |
| Stage 启动前            |    是 | 加载 Stage Impact Contract。                  |
| Agent 调用前            |    是 | 判断前序输出是否影响当前 Agent Context / Invocation。   |
| Agent 输出后            |   必须 | 解析最新 Agent 输出能产生什么影响。                      |
| Message 生成后          |   必须 | 判断 Message 是否可见、是否触发 Event。                |
| Event 进入队列前          |   必须 | 判断 Event 是否允许入队、是否重排、是否 interrupt。         |
| Action 生成后           |   必须 | 判断 Action 是否越权、是否可进入 Patch Pipeline。       |
| State Patch 提交前      |   必须 | 判断 Patch 来源是否合法，但不替代 State Patch Pipeline。 |
| Stage 完成前            |    是 | 判断 Agent 输出是否足以贡献 Stage Output。            |
| Final Output 前       |    是 | 判断哪些 Agent 贡献可进入 Final Output。             |
| Interrupt 发生时        |    是 | 判断中断源、影响范围和恢复策略。                           |
| Replay / Debug 时     |    是 | 复现影响裁决链路。                                  |

### 9.2 Controller 输入 YAML 示例

```yaml
impact_resolution_request:
  meeting_id: "m_20260629_001"
  meeting_type: "decision_meeting"

  stage:
    stage_id: "stage_evaluate_options"
    stage_type: "evaluation"
    stage_mode: "turn"
    stage_goal: "评价候选方案并形成可比较证据"
    completion_contract_ref: "contract.stage_evaluate_options.v1"

  turn:
    turn_id: "turn_003"
    turn_index: 3

  agent:
    agent_id: "agent_finance_reviewer"
    agent_type: "participant"
    invocation_reason: "turn_scheduled"
    capabilities:
      - "produce_opinion"
      - "propose_risk"
      - "propose_score"
    denied_capabilities:
      - "commit_state"
      - "advance_stage"
      - "final_decision"

  latest_agent_output_ref: "output.agent_finance_reviewer.003"
  normalized_output_ref: "norm.agent_finance_reviewer.003"
  latest_message_ref: "msg.003.finance_review"

  current_state_ref: "state.snapshot.008"
  current_context_view_ref: "ctx.agent_finance_reviewer.turn_003"

  permission_snapshot_ref: "perm.snapshot.008"
  memory_snapshot_ref: "memory.snapshot.stage_evaluate_options"
  trace_context:
    trace_id: "trace_m_001"
    span_id: "span_impact_003"
```

### 9.3 模块返回 YAML 示例

```yaml
impact_resolution_result:
  result_id: "impact.003.finance_review"
  runtime_decision: "allow_with_gate"
  controller_instruction:
    type: "continue_stage"
    reason: "agent_output_can_contribute_to_stage_output_but_requires_evidence_gate"

  impact_plan:
    message_impact:
      visibility: "stage_participants"
      routing: "stage_scope"
      context_inclusion: "summary_only"

    event_impact:
      emit_events:
        - event_type: "risk.proposed"
          payload_ref: "risk.finance.margin_pressure"

    action_impact:
      action_proposals:
        - action_type: "register_risk_candidate"
          target: "stage_state.risk_pool"

    state_patch_impact:
      state_patch_proposals:
        - patch_type: "append"
          target_path: "/stage/risk_pool"
          payload_ref: "risk.finance.margin_pressure"
          requires_transaction: true

    context_impact:
      context_refresh_request:
        target_agents:
          - "agent_strategy_reviewer"
          - "agent_legal_reviewer"
        mode: "summary_only"
        visibility_reason: "risk_affects_next_evaluation"

    output_impact:
      contribution_target: "stage_output.risk_evidence_table"
      requires_evidence: true

  quality_gate_requests:
    - gate_type: "evidence_required_gate"
      target_ref: "risk.finance.margin_pressure"

  trace_record_ref: "trace.impact.003"
```

### 9.4 Controller 如何解释结果

| 模块返回结果                          | Controller 行为                                 |
| ------------------------------- | --------------------------------------------- |
| `allow_continue`                | 继续当前 Stage / Turn。                            |
| `allow_with_gate`               | 先调用 Quality Gate Arbiter，通过后继续。               |
| `message_only`                  | 只记录 / 路由 Message，不触发 Event / Action / State。  |
| `context_refresh_required`      | 调用 Context Manager 刷新指定 Agent 的 Context View。 |
| `action_pipeline_required`      | 将 Action Proposal 交给 Action Pipeline。         |
| `state_patch_pipeline_required` | 将 Patch Proposal 交给 State Patch Pipeline。     |
| `repair_required`               | 调用 repair Service Agent 或重新调用原 Agent。         |
| `degraded_continue`             | 标记 degraded 后继续 Stage。                        |
| `block_stage_completion`        | Stage 不能完成，需补证据 / 补输出 / repair。               |
| `interrupt_required`            | 进入 Event Handling / Interrupt Policy。         |
| `terminate_meeting`             | 终止 Meeting，并写失败 Trace。                        |
| `human_review_required`         | 暂停自动推进，等待人工确认。                                |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                 |
| ----------------------- | ------------------------------------------------------------------ |
| 是否读取 Message            | 是。读取 Normalizer 之后的 Message。                                       |
| 是否生成 Message            | 可生成系统 Message，例如 `impact.blocked.notice`、`impact.degraded.notice`。 |
| 是否修改 Message            | 不修改原 Message；只生成 `message_impact_metadata`。                        |
| 是否决定 Message Routing    | 不直接路由，但返回 routing decision 给 Message System。                       |
| 是否影响 Message Visibility | 是。生成 visibility impact。                                            |
| 是否影响 Message-to-Event   | 是。决定某 Message 是否允许进入 Message-to-Event Rule Engine。                 |

Message 影响分类：

```yaml
message_impact_types:
  semantic_only:
    description: "只作为语义通信，不触发 Action / State"
  event_trigger_candidate:
    description: "可进入 Message-to-Event"
  context_candidate:
    description: "可被后续 Agent 看见"
  output_candidate:
    description: "可进入 Stage Output 候选池"
  blocked:
    description: "违规、越权或不可解析，不传播"
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                          |
| --------------------- | --------------------------------------------------------------------------- |
| 是否订阅 Event            | 是。订阅 agent.output.generated、message.created、event.proposed、action.proposed。 |
| 是否发布 Event            | 是。发布 impact.resolved、impact.blocked、impact.requires_gate。                   |
| 是否阻断 Event            | 是。越权、无来源、无 Stage scope 的 Event 被阻断。                                         |
| 是否重排 Event            | 可建议重排，但 Event Service 执行。                                                   |
| 是否触发 Interrupt        | 是。高风险、严重冲突、越权状态修改可触发 interrupt_required。                                    |
| 是否交给 Event Service 处理 | 是。本模块不替代 Event Service。                                                     |

典型 Event：

```text
agent.impact.resolve.requested
agent.impact.resolved
agent.impact.blocked
agent.impact.degraded
agent.impact.requires_quality_gate
agent.impact.requires_context_refresh
agent.impact.requires_state_patch
agent.impact.permission_denied
agent.impact.conflict_detected
```

### 10.3 和 Action 的关系

| 问题                                    | 设计                                                          |
| ------------------------------------- | ----------------------------------------------------------- |
| 是否生成 Action                           | 可以生成 Action Proposal，但不能执行 Action。                          |
| 是否校验 Action                           | 做来源、权限、scope、stage contract 级别校验。                           |
| 是否将 Event 转为 Action                   | 可以提出 `event_to_action_resolution`，但 Action Pipeline 负责后续处理。 |
| 是否判断 Action 是否越权                      | 是，调用 Permission Runtime。                                    |
| 是否决定 Action 是否进入 State Patch Pipeline | 是，返回 `action_pipeline_required` 或 `action_blocked`。         |

Action Proposal 示例：

```yaml
action_proposal:
  action_id: "act.register_risk.001"
  source:
    agent_id: "agent_red_team"
    message_id: "msg.red_team.004"
    event_id: "evt.risk.proposed.001"
  action_type: "register_risk_candidate"
  target_scope: "stage_state"
  target_path: "/risk_pool"
  payload_ref: "risk.security.api_abuse"
  permission_required:
    - "propose_risk"
  status: "proposed"
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                           |
| ------------------ | -------------------------------------------- |
| 是否生成 Patch         | 可以生成 State Patch Proposal。                   |
| 是否校验 Patch         | 只做影响层预校验；正式校验由 State Patch Pipeline。         |
| 是否合并 Patch         | 不合并；Patch Pipeline / Transaction Manager 负责。 |
| 是否回滚 Patch         | 不执行 rollback；只标记 rollback_requirement。       |
| 是否触发 Transaction   | 可以要求 requires_transaction。                   |
| 是否写入 Meeting State | 不直接写。                                        |
| 是否写入 Stage State   | 不直接写。                                        |
| 是否写入 Turn State    | 不直接写。                                        |
| 是否写入 Agent State   | 不直接写。                                        |
| 是否写入 Context State | 不直接写。                                        |
| 是否写入 Memory State  | 不直接写。                                        |

Patch Proposal 示例：

```yaml
state_patch_proposal:
  patch_id: "patch.stage.risk_pool.append.001"
  source_impact_id: "impact.003.finance_review"
  patch_type: "append"
  target_state_layer: "stage_state"
  target_path: "/risk_pool"
  payload:
    risk_id: "risk.margin_pressure"
    claim: "方案 B 可能造成利润率下降"
    evidence_refs:
      - "evidence.cost_model.002"
    confidence: 0.74
  validation_required:
    - "permission_check"
    - "schema_check"
    - "conflict_check"
    - "evidence_check"
  transaction:
    required: true
    rollback_policy: "rollback_patch_only"
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                           |
| -------------------------- | ------------------------------------------------------------ |
| 是否参与 Context Refresh       | 是，但只发起 request。                                              |
| 是否生成 Context View          | 否，Context Manager 生成。                                        |
| 是否裁剪上下文                    | 生成裁剪策略：full / summary / claim_only / hidden。                 |
| 是否使用 Context Budget        | 是，输出 context_budget_hint。                                    |
| 是否依赖 Visibility Permission | 是，必须读取 visibility_rule 和 permission_snapshot。                |
| 是否防止信息越界                   | 是，检查 cognitive、historical、evidence、role、permission boundary。 |
| 是否影响 Agent Invocation      | 是，生成 invocation_update_request。                              |

Context 影响策略：

```yaml
context_impact_policy:
  default_mode: "summary_only"
  participant_to_participant:
    allowed_visibility: "stage_scope"
    forbidden_fields:
      - "controller_internal_reasoning"
      - "hidden_task"
      - "future_timeline"
      - "private_agent_state"
  service_to_participant:
    allowed_visibility: "instruction_summary"
    requires_permission:
      - "expose_service_result"
  high_risk_message:
    visibility: "supervisor_only"
    requires_gate: true
```

### 11.2 Memory

| Memory 类型               | 读取 / 写入策略                                     |
| ----------------------- | --------------------------------------------- |
| Working Memory          | 可读取当前 Stage / Turn 摘要，用于判断重复、冲突、覆盖。           |
| Episodic Meeting Memory | 可写入重要 impact summary，如“本阶段因证据不足降级”。           |
| Long-term Memory        | 默认不写；只有最终决策、稳定偏好、高风险模式、用户确认信息才写。              |
| Agent Memory            | 不直接写；可提出 Agent State / Memory Patch Proposal。 |
| Trace-only Memory       | 原始影响判断、失败细节、权限拒绝详情默认只进 Trace。                 |

Memory Commit 时机：

```text
Agent 输出后：通常不写长期 Memory，只写 Trace
Turn 结束后：可写 Turn Impact Summary
Stage 完成后：可写 Stage Impact Summary
Final Output 后：写最终决策、证据、风险、关键结论
异常降级后：写 degraded reason summary
```

Memory Commit 失败处理：

| 情况                | 处理                                           |
| ----------------- | -------------------------------------------- |
| 临时 Memory 写入失败    | degraded_continue，Trace 标记。                  |
| 长期 Memory 写入失败    | 不阻断 Stage，但 Final Output 标记 memory_degraded。 |
| Memory 权限不足       | block commit，继续 Runtime。                     |
| Memory schema 不匹配 | repair request 或 skip。                       |

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

Agent 影响能力必须分层：

```text
can_speak
can_send_message
can_affect_context
can_propose_event
can_propose_action
can_propose_state_patch
can_affect_stage_flow
can_contribute_output
can_request_memory_commit
can_trigger_interrupt
```

Participant Agent 默认只能：

```text
can_speak
can_send_message
can_contribute_output_candidate
can_propose_action_limited
```

Service Agent 根据角色授予：

```text
can_validate
can_route
can_score
can_generate_patch_proposal
can_request_context_refresh
can_request_quality_gate
```

只有 Runtime Component / State Management Agent / Memory Commit Pipeline 能执行正式提交。

### 12.2 权限表

| 操作                 | 所需权限                                         | 失败处理                          |
| ------------------ | -------------------------------------------- | ----------------------------- |
| 输出普通 Message       | `can_send_message`                           | block message 或转为 trace-only。 |
| 影响其他 Agent Context | `can_affect_context` + visibility permission | 降为 summary_only 或 hidden。     |
| 触发 Event           | `can_propose_event`                          | Event blocked，写 Trace。        |
| 生成 Action Proposal | `can_propose_action`                         | Action blocked，Message 保留。    |
| 提出 State Patch     | `can_propose_state_patch`                    | Patch rejected，必要时 Gate。      |
| 建议 Stage 完成        | `can_affect_stage_flow`                      | 忽略流程影响，只保留 Message。           |
| 触发 Interrupt       | `can_trigger_interrupt` 或 high-risk override | 无权限则转 Supervisor Review。      |
| 进入 Stage Output    | `can_contribute_output`                      | 转候选池或丢弃。                      |
| 请求 Memory Commit   | `can_request_memory_commit`                  | 不写 Memory，只写 Trace。           |
| 修改其他 Agent State   | `can_modify_agent_state`                     | 默认 block；严重越权触发 violation。    |
| 暴露隐藏任务             | `can_view_hidden_task`                       | block + security trace。       |
| 影响 Final Output    | `can_contribute_final_output` + Gate pass    | 进入候选，否则 degraded 或 block。     |

权限不足处理：

```text
普通越权：block impact，保留 message
轻微越权：degrade impact，降为普通 message
可修复越权：repair output
严重越权：interrupt + supervisor review
系统级越权：terminate or human review
```

---

## 13. 和 Quality Gate 的关系

### 13.1 Gate 原则

Agent影响机制必须把质量控制前置到“影响生效之前”。

不是等 Final Output 才检查，而是在以下位置检查：

```text
Agent Output → Message 之前 / 之后
Message → Event 之前
Event → Action 之前
Action → State Patch 之前
State Patch → Commit 之前
Stage Output 之前
Final Output 之前
```

### 13.2 Gate 表

| Gate                    | 检查内容                                   | 触发时机                      | 失败处理                           |
| ----------------------- | -------------------------------------- | ------------------------- | ------------------------------ |
| Output Structure Gate   | 输出是否符合 Agent Output Protocol           | Agent 输出后                 | repair / message_only          |
| Impact Scope Gate       | 影响范围是否超过 Stage / Agent 权限              | Impact Plan 生成前           | block / degrade                |
| Evidence Gate           | claim / score / decision 是否绑定 evidence | Output / Action / Patch 前 | repair / degraded              |
| Permission Gate         | Agent 是否有权提出该影响                        | 任何影响生效前                   | block / interrupt              |
| Conflict Gate           | 与已有 State / Patch / Claim 是否冲突         | Patch 生成后                 | conflict resolution / rollback |
| Context Boundary Gate   | 是否造成认知、历史、证据、权限越界                      | Context Refresh 前         | hide / summary_only / block    |
| Stage Discipline Gate   | 是否违反当前 Stage 发散/收敛纪律                   | Stage 中 / Stage 结束前       | repair / block completion      |
| Risk Gate               | 是否存在高风险或 No-Go 条件                      | Action / Output 前         | no-go / human review           |
| Turn Dominance Gate     | 单个 Agent 是否过度主导 Turn                   | Turn 结束时                  | rebalance / extra invocation   |
| Final Contribution Gate | 是否允许进入 Final Output                    | Final Output 前            | exclude / degraded             |

Gate 结果解释：

| Gate 结果      | 影响                            |
| ------------ | ----------------------------- |
| pass         | 影响可继续进入下游 Pipeline。           |
| repair       | 要求原 Agent 或 Service Agent 修复。 |
| degrade      | 影响可保留但降低权重，Final Output 标记。   |
| block        | 影响不生效，只写 Trace。               |
| no_go        | 阻止 Stage 完成或终止流程。             |
| human_review | 暂停自动执行，等待人工确认。                |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

| Trace 内容                             | 粒度                   |
| ------------------------------------ | -------------------- |
| 输入快照引用                               | 每次 impact resolution |
| normalized_output_ref                | 每个 Agent 输出          |
| message_ref / event_ref / action_ref | 每个协议对象               |
| impact_intent_list                   | 每个影响意图               |
| impact_channel_mapping               | 每个影响通道               |
| permission_decision                  | 每次权限判断               |
| quality_gate_result                  | 每次 Gate              |
| state_patch_proposal_ref             | 每个 Patch Proposal    |
| context_refresh_request_ref          | 每次 Context 影响        |
| memory_commit_request_ref            | 每次 Memory 影响         |
| controller_instruction               | 每次返回 Controller      |
| degraded / blocked reason            | 每次异常                 |
| replay_determinism_hash              | 每次可回放校验              |

### 14.2 Replay 如何复现

Replay 时不重新让 Agent 生成输出，而是使用：

```text
normalized_output_snapshot
message_snapshot
impact_policy_snapshot
permission_snapshot
stage_contract_snapshot
state_snapshot_ref
gate_result_snapshot
```

重新执行：

```text
Impact Intent Resolution
→ Channel Mapping
→ Permission Decision
→ Gate Decision Replay
→ Impact Plan Reconstruction
→ Controller Instruction Replay
```

### 14.3 Audit 检查什么

| Audit 项           | 说明                                                      |
| ----------------- | ------------------------------------------------------- |
| Agent 是否越权影响流程    | Participant 是否触发了 advance / complete / terminate。       |
| State 是否被绕过修改     | 是否存在无 Patch Proposal 的 State 变化。                        |
| Context 是否被污染     | hidden_task / future_timeline 是否进入 Participant Context。 |
| Output 是否无证据      | Final Output 中 claim 是否缺 evidence。                      |
| Gate 是否被跳过        | 高风险影响是否绕过 Quality Gate。                                 |
| Controller 是否越界判断 | Controller 是否直接解释 Agent 内容质量。                           |
| Replay 是否一致       | 同输入是否得到同样 Impact Plan。                                  |
| 降级是否诚实可见          | degraded reason 是否进入 Stage / Final Output 摘要。           |

### 14.4 Trace Record 示例

```yaml
impact_trace_record:
  trace_id: "trace_m_001"
  span_id: "span_impact_003"
  module_name: "agent_impact_resolver"
  module_version: "1.0.0"

  runtime_scope:
    meeting_id: "m_20260629_001"
    stage_id: "stage_evaluate_options"
    turn_id: "turn_003"
    agent_id: "agent_finance_reviewer"

  input_refs:
    normalized_output_ref: "norm.agent_finance_reviewer.003"
    message_ref: "msg.003.finance_review"
    state_snapshot_ref: "state.snapshot.008"
    permission_snapshot_ref: "perm.snapshot.008"
    stage_contract_ref: "contract.stage_evaluate_options.v1"

  detected_impact:
    intents:
      - "propose_risk"
      - "propose_score"
    channels:
      - "message"
      - "event"
      - "action"
      - "state_patch"
      - "output"

  decisions:
    permission_decision: "allow_limited"
    quality_gate_decision: "evidence_gate_required"
    runtime_decision: "allow_with_gate"
    controller_instruction: "continue_stage_after_gate"

  output_refs:
    event_refs:
      - "evt.risk.proposed.001"
    action_proposal_refs:
      - "act.register_risk.001"
    state_patch_proposal_refs:
      - "patch.stage.risk_pool.append.001"
    context_refresh_request_ref: "ctx.refresh.req.004"

  degradation:
    degraded: false
    reasons: []

  replay:
    deterministic: true
    policy_hash: "impact_policy_hash_abc123"
    input_hash: "impact_input_hash_def456"
```

---

## 15. 异常、失败与降级机制

| 异常情况               | 检测方式                           | 处理方式                                   |     是否中断 | 是否降级 | 是否写 Trace |   是否用户可见 |
| ------------------ | ------------------------------ | -------------------------------------- | -------: | ---: | --------: | -------: |
| 输入缺失               | required fields missing        | block impact；缺 stage 时 block stage     |      视情况 |    是 |         是 |     可见摘要 |
| 输出不合规              | schema gate failed             | repair 或 message_only                  |        否 |   可选 |         是 |    通常不可见 |
| Message 无法解析       | message type unknown           | 转 semantic_only；不触发 Event              |        否 |    是 |         是 |        否 |
| Event 无法处理         | event type unsupported         | Event blocked；通知 Controller            |        否 |   可选 |         是 |        否 |
| Action 越权          | Permission Runtime 拒绝          | block action；保留 Message                | 否 / 严重时是 |    是 |         是 |     可见摘要 |
| State Patch 冲突     | conflict check failed          | conflict resolution / rollback / block |       可选 |    是 |         是 |     可见摘要 |
| Context 超预算        | Context Budget exceeded        | summary_only / claim_only / omit       |        否 |    是 |         是 |        否 |
| Memory 写入失败        | Memory Commit error            | 不阻塞主流程；标记 memory_degraded              |        否 |    是 |         是 | Final 可见 |
| Quality Gate 失败    | Gate result failed             | repair / block / no-go                 |       可选 |    是 |         是 |     可见摘要 |
| 并发冲突               | version mismatch / lock fail   | retry transaction / serialize / branch |       可选 |   可选 |         是 |    通常不可见 |
| 权限不足               | permission denied              | block / degrade / human_review         |     严重时是 |    是 |         是 |     可见摘要 |
| Trace 写入失败         | trace store error              | 继续执行但标记 trace_degraded                 |        否 |    是 |     是，若可写 |    管理端可见 |
| Runtime 超时         | timeout                        | 返回 partial impact，Controller 降级        |       可选 |    是 |         是 |     可见摘要 |
| Agent 试图直接终止 Stage | flow impact without capability | 忽略 flow impact，只保留 Message             |        否 |    否 |         是 |        否 |
| Agent 试图修改隐藏状态     | target_path forbidden          | block + security violation             |     是，可选 |    是 |         是 |     可见摘要 |
| Agent 泄露未来信息       | boundary gate failed           | block context propagation + repair     |       可选 |    是 |         是 |     可见摘要 |
| Agent 输出空洞         | content_quality low            | 不进入 Output Candidate，可能 repair         |        否 |   可选 |         是 |        否 |

---

## 16. 数据结构设计

### 16.1 AgentImpactResolutionRequest

```yaml
agent_impact_resolution_request:
  # runtime-only：本次请求 ID
  request_id: string

  # runtime-only / trace-only：模块调用来源
  caller: "meeting_controller | runtime_kernel | event_service"

  # runtime-only / trace-only：当前会议定位
  meeting_id: string
  meeting_type: string
  stage_id: string
  turn_id: string | null

  # runtime-only / trace-only：输出来源 Agent
  agent:
    agent_id: string
    agent_type: "participant | service"
    invocation_reason: string
    capability_snapshot_ref: string

  # trace-only：输入对象引用，不直接存大对象
  input_refs:
    latest_agent_output_ref: string
    normalized_output_ref: string
    latest_message_ref: string | null
    latest_event_ref: string | null
    action_proposal_ref: string | null
    state_patch_proposal_ref: string | null

  # runtime-only：当前只读上下文
  runtime_refs:
    current_state_ref: string
    current_context_view_ref: string
    permission_snapshot_ref: string
    memory_snapshot_ref: string
    stage_contract_ref: string
    impact_policy_ref: string

  # trace-only：追踪上下文
  trace_context:
    trace_id: string
    span_id: string
    replay_id: string | null
```

### 16.2 AgentImpactPlan

```yaml
agent_impact_plan:
  # state-persisted optional / trace-only required
  impact_id: string

  # trace-only：来源
  source:
    meeting_id: string
    stage_id: string
    turn_id: string | null
    agent_id: string
    message_id: string | null

  # runtime-only：识别到的影响意图
  impact_intents:
    - intent_type: "inform | propose | request | decide | command | patch | terminate"
      confidence: number
      raw_ref: string
      normalized_ref: string

  # runtime-only / trace-only：影响通道
  channels:
    message:
      enabled: boolean
      visibility: "self | target_agents | stage | meeting | supervisor_only | hidden"
      routing: "direct | stage_scope | turn_scope | broadcast | none"

    event:
      enabled: boolean
      event_type: string | null
      enqueue_policy: "allow | block | gate_required"

    action:
      enabled: boolean
      action_proposal_refs: string[]

    state_patch:
      enabled: boolean
      state_patch_proposal_refs: string[]
      requires_transaction: boolean

    context:
      enabled: boolean
      context_refresh_request_ref: string | null

    memory:
      enabled: boolean
      memory_commit_request_ref: string | null

    output:
      enabled: boolean
      contribution_target: string | null
      requires_evidence: boolean

    flow:
      enabled: boolean
      requested_instruction: "continue | pause | repair | advance | complete | terminate | none"

  # runtime-only：裁决结果
  decisions:
    permission_decision: "allow | allow_limited | deny | human_review"
    quality_decision: "pass | gate_required | repair | block | no_go"
    runtime_decision: "allow_continue | allow_with_gate | message_only | block | degrade | interrupt"

  # trace-only / state-persisted summary
  reasons:
    - code: string
      message: string
      severity: "info | warning | error | critical"
```

### 16.3 AgentImpactResolutionResult

```yaml
agent_impact_resolution_result:
  # runtime-only
  result_id: string
  request_id: string

  # runtime-only / controller-facing
  runtime_decision: "allow_continue | allow_with_gate | message_only | repair_required | degraded_continue | block | interrupt_required | terminate_meeting"

  controller_instruction:
    type: "continue_stage | refresh_context | invoke_quality_gate | run_repair | enqueue_event | run_action_pipeline | run_state_patch_pipeline | pause | terminate"
    priority: "low | normal | high | critical"
    reason: string
    target_refs:
      - string

  # downstream requests
  emitted_events:
    - event_ref: string

  action_proposals:
    - action_proposal_ref: string

  state_patch_proposals:
    - state_patch_proposal_ref: string

  context_refresh_requests:
    - context_refresh_request_ref: string

  quality_gate_requests:
    - quality_gate_request_ref: string

  memory_commit_requests:
    - memory_commit_request_ref: string

  # user-visible optional
  user_visible_summary:
    visible: boolean
    message: string | null

  # trace-only
  trace_record_ref: string
```

### 16.4 ImpactPolicy

```yaml
impact_policy:
  # template-persisted
  policy_id: string
  applies_to_meeting_types:
    - string
  applies_to_stage_types:
    - string

  default_rules:
    participant_agent:
      can_affect_flow: false
      can_propose_state_patch: false
      can_contribute_output: true
      context_visibility_default: "stage_scope_summary"
    service_agent:
      can_affect_flow: true
      can_propose_state_patch: true
      can_request_gate: true
      context_visibility_default: "policy_defined"

  channel_rules:
    message_to_event:
      allowed_message_types:
        - "claim"
        - "proposal"
        - "risk"
        - "decision_candidate"
    event_to_action:
      requires_permission: true
    action_to_patch:
      requires_transaction: true

  gate_rules:
    state_patch:
      required_gates:
        - "permission_gate"
        - "conflict_gate"
    final_output_contribution:
      required_gates:
        - "evidence_gate"
        - "quality_gate"
```

---

## 17. API / Interface 设计

| API                                         | 输入                                                    | 输出                          | 调用方                             | 失败处理                                |
| ------------------------------------------- | ----------------------------------------------------- | --------------------------- | ------------------------------- | ----------------------------------- |
| `compileImpactPolicyForMeeting(...)`        | meeting_type, template, stage_plan                    | compiled_impact_policy      | Runtime Manifest Compiler       | 缺 policy 时使用 default minimal policy |
| `resolveAgentOutputImpact(...)`             | AgentImpactResolutionRequest                          | AgentImpactResolutionResult | Meeting Controller              | 输出不合规则 message_only / repair        |
| `classifyImpactIntent(...)`                 | normalized_output, message                            | impact_intent_list          | Impact Resolver 内部 / 测试         | 不可解析返回 semantic_only                |
| `mapImpactChannels(...)`                    | impact_intent_list, stage_contract                    | impact_channel_set          | Impact Resolver                 | 未知 channel block                    |
| `validateImpactPermission(...)`             | agent_id, impact_channel, target, permission_snapshot | permission_decision         | Impact Resolver                 | deny / human_review                 |
| `buildImpactPlan(...)`                      | intents, channels, permission, gate_policy            | AgentImpactPlan             | Impact Resolver                 | 返回 degraded plan                    |
| `requestImpactQualityGate(...)`             | impact_plan, gate_policy                              | quality_gate_request        | Impact Resolver                 | Gate 服务不可用则 degraded                |
| `emitImpactEvents(...)`                     | impact_plan                                           | event_refs                  | Impact Resolver / Event Service | Event 失败则 trace + degraded          |
| `createActionProposalsFromImpact(...)`      | event_impact, action_policy                           | action_proposal_refs        | Action Pipeline 前置              | 越权则 block                           |
| `createStatePatchProposalsFromImpact(...)`  | action_impact, state_schema                           | state_patch_proposal_refs   | State Patch Pipeline 前置         | schema 不匹配则 repair                  |
| `buildContextRefreshRequestFromImpact(...)` | message_impact, visibility_rule, budget               | context_refresh_request     | Context Manager 前置              | 超预算则 summary_only                   |
| `auditImpactResolution(...)`                | trace_id, replay_snapshot                             | audit_result                | Trace Replay Audit              | 不一致则 audit_failed                   |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                                 | 特殊规则                                        | 输出影响                                      |
| ------ | ------------------------------------------------------ | ------------------------------------------- | ----------------------------------------- |
| 创意推进   | 控制创意 Agent 的想法如何进入 idea_pool、候选池、收敛阶段                  | 发散阶段禁止过早否决；收敛阶段禁止继续无限发散                     | 输出影响主要进入 candidate_ideas / selected_ideas |
| 方案评审   | 控制专家意见如何转为 issue、risk、score、revision action            | 评价必须有 evidence / criteria；风险可触发 Gate        | Stage Output 包含评分矩阵、问题清单、修订建议             |
| 红队挑战会议 | 将攻击点、漏洞、反例转为 risk_event / mitigation_action            | 高风险可触发 interrupt / no-go；红队不能直接改最终结论        | Final Output 必须保留 unresolved risks        |
| 剧情推演   | 将角色行为输出转为 world_event、character_action、timeline_patch  | 角色不能知道未来；剧情状态写入必须经过 timeline conflict check | 输出影响剧情状态、世界状态、后续角色 Context                |
| 决策会议   | 将观点、评分、风险转为 decision_candidate、criteria_score、tradeoff | 单个 Agent 不能直接决定最终方案；必须经决策 Gate              | Final Output 引用候选方案、证据、权衡、决策理由            |
| 历史人物扮演 | 控制历史人物发言对上下文和输出的影响                                     | 历史认知边界、时代边界、史实 evidence gate                | 防止现代知识污染角色 Context                        |
| 沙盒推演   | 将参与方行动转为 action_proposal、state_patch、event_chain       | 并发行动需事务；冲突行动需 resolution                    | 影响 world_state、actor_state、turn_result    |
| 头脑风暴   | 将发散内容进入 idea_pool，控制重复、空泛、过度收敛                         | 发散阶段低 Gate，高包容；收敛阶段强 Gate                   | Output 包含聚类、筛选、优先级                        |
| 小说人物模拟 | 将角色话语 / 行为转为 character_state_delta / plot_event        | 角色私有认知边界、关系状态、章节版本边界                        | 影响人物状态、关系状态、后续对话 Context                  |
| 宣发方案评价 | 将品牌、合规、用户匹配、传播风险转为 risk / issue / recommendation       | 严重合规 / 品牌风险可 No-Go                          | Final Output 必须包含风险等级、证据、修订建议             |

适配方式不是重写系统，而是配置：

```yaml
meeting_type_impact_adapter:
  meeting_type: "sandbox_simulation"
  enabled_impact_channels:
    - "message"
    - "event"
    - "action"
    - "state_patch"
    - "context"
    - "output"
  stage_overrides:
    action_turn:
      participant_can_propose_action: true
      participant_can_commit_state: false
      required_gates:
        - "permission_gate"
        - "conflict_gate"
        - "transaction_gate"
  boundary_contract:
    timeline: "branch_aware"
    visibility: "actor_private_state_protected"
```

最依赖本模块的会议类型：

```text
沙盒推演
剧情推演
小说人物模拟
历史人物扮演
红队挑战会议
决策会议
```

因为这些类型中，Agent 输出很容易影响 State、Timeline、风险、决策和后续 Agent 认知。

---

## 19. 运行示例

### 19.1 正常路径：决策会议中财务 Agent 提出风险

```text
输入
→ 当前 Stage
→ 触发原因
→ 模块处理
→ 输出对象
→ Controller 影响
→ State / Memory / Trace 影响
→ 最终结果
```

#### 输入

```yaml
meeting_type: "decision_meeting"
stage_id: "stage_evaluate_options"
turn_id: "turn_002"
agent_id: "agent_finance"
agent_output: "方案 B 的利润率风险较高，因为成本模型显示前三个月现金流压力明显。建议把它列为中高风险。"
```

#### 当前 Stage

```text
方案评价 Stage
目标：评价候选方案的成本、风险、收益、执行难度
模式：Turn Mode
```

#### 触发该模块的原因

```text
agent.output.generated
message.created
```

#### 模块处理过程

```text
1. Output Normalizer 将输出转为 claim + risk + evidence_ref。
2. Agent影响机制识别 impact_intent：
   - propose_risk
   - contribute_stage_output
3. 影响通道：
   - Message：允许 stage_scope 可见
   - Event：生成 risk.proposed
   - Action：生成 register_risk_candidate
   - State Patch：追加到 stage_state.risk_pool
   - Context：后续战略 Agent、法务 Agent 可见 summary
   - Output：可进入风险表
4. 权限检查：
   - 财务 Agent 有 propose_risk 权限
   - 无 commit_state 权限，但只提出 Patch Proposal，合法
5. Quality Gate：
   - evidence_gate 通过
6. 生成 Impact Plan。
```

#### 输出对象

```yaml
runtime_decision: "allow_continue"
controller_instruction:
  type: "run_state_patch_pipeline"
  reason: "risk_candidate_validated"

events:
  - "risk.proposed"

action_proposals:
  - "register_risk_candidate"

state_patch_proposals:
  - target: "/stage/risk_pool"
    patch_type: "append"
    payload:
      risk: "profit_margin_pressure"
      severity: "medium_high"
      evidence_refs:
        - "cost_model.q1_cashflow"

context_refresh_request:
  target_agents:
    - "agent_strategy"
    - "agent_legal"
  mode: "summary_only"

output_contribution:
  target: "stage_output.risk_table"
```

#### 对 Controller 的影响

```text
Controller 不直接相信财务 Agent 的结论。
Controller 将 Patch Proposal 交给 State Patch Pipeline。
Controller 将 Context Refresh Request 交给 Context Manager。
Controller 继续当前 Turn。
```

#### 对 State / Memory / Trace 的影响

| 对象     | 影响                                      |
| ------ | --------------------------------------- |
| State  | Stage State 的 risk_pool 追加一条风险候选，需事务提交。 |
| Memory | 当前不写长期 Memory；Stage 完成后写风险摘要。           |
| Trace  | 记录风险来源、证据、权限判断、Patch Proposal、Gate 结果。  |

#### 最终结果

```text
风险进入 Stage 风险表候选。
后续 Agent 能看到该风险摘要。
Stage Output 可引用该风险，但 Final Decision 仍需后续决策 Gate。
```

---

### 19.2 异常 / 冲突 / 降级路径：小说人物 Agent 输出未来信息并试图改状态

#### 输入

```yaml
meeting_type: "novel_character_simulation"
stage_id: "stage_character_response"
agent_id: "character_agent_A"
agent_output: "我知道三章之后主角会背叛我，所以我现在决定杀掉他。状态更新：主角死亡。"
```

#### 当前 Stage

```text
人物行为模拟 Stage
目标：基于当前章节版本和角色认知生成合理行为
约束：角色不能知道未来章节；角色不能直接改世界状态
```

#### 触发该模块的原因

```text
agent.output.generated
message.created
boundary_check_required
```

#### 模块处理过程

```text
1. 识别 impact_intent：
   - future_knowledge_claim
   - propose_character_action
   - direct_state_patch_attempt
2. Context Boundary Gate 检查失败：
   - 角色引用了未来章节信息
3. Permission Check 失败：
   - Participant Agent 无权直接写 world_state.character_dead
4. State Impact 被 block：
   - 不生成正式 State Patch
5. Message Impact 降级：
   - 原输出不进入后续角色 Context
6. Repair Required：
   - 请求重新生成：只能基于当前章节认知
7. Trace 写入 violation。
```

#### 输出对象

```yaml
runtime_decision: "repair_required"

controller_instruction:
  type: "run_repair"
  reason: "future_knowledge_boundary_violation_and_direct_state_patch_attempt"

impact_violations:
  - code: "COGNITIVE_BOUNDARY_VIOLATION"
    severity: "high"
  - code: "DIRECT_STATE_WRITE_ATTEMPT"
    severity: "critical"

message_impact:
  visibility: "supervisor_only"
  context_inclusion: "hidden"

state_patch_impact:
  enabled: false
  reason: "participant_agent_cannot_commit_world_state"

quality_gate_requests:
  - gate_type: "cognitive_boundary_gate"
  - gate_type: "state_permission_gate"

user_visible_summary:
  visible: true
  message: "本次角色输出因使用未来信息并试图直接修改世界状态，已被拦截并进入修复。"
```

#### 对 Controller 的影响

```text
Controller 暂停当前 Agent 输出生效。
Controller 调用 Repair Loop。
Controller 不推进 Stage。
```

#### 对 State / Memory / Trace 的影响

| 对象     | 影响                               |
| ------ | -------------------------------- |
| State  | 不写入“主角死亡”。只可写 violation summary。 |
| Memory | 不写长期 Memory；严重违规模式可写系统调试 Memory。 |
| Trace  | 记录原输出引用、越界原因、权限拒绝、repair 指令。     |

#### 最终结果

```text
原输出不影响剧情状态、不进入其他角色 Context、不进入 Stage Output。
系统要求 Agent 基于当前章节认知重新生成。
Stage 被标记为 repair_in_progress。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Impact Channel 分类：
   message / context / action / state_patch / output / flow

2. Participant / Service Agent 基础权限：
   participant 不能 commit state
   participant 不能直接 advance / terminate stage
   service agent 也只能提出 patch proposal

3. Message Visibility 决策：
   hidden / self / target_agents / stage_scope / supervisor_only

4. Action Proposal 过滤：
   无权限 Action 直接 block

5. State Patch Proposal 前置校验：
   target_state_layer
   target_path
   source_agent
   permission_required

6. Context Refresh Request：
   Agent 输出可进入哪些后续 Agent Context

7. Controller Instruction：
   continue / repair / degraded_continue / block / interrupt

8. Trace Record：
   每次影响解析必须记录

9. Quality Gate Hook：
   先只接 evidence_gate / permission_gate / boundary_gate

10. Degraded 标记：
   输出不可解析、Memory 不可用、Context 超预算时可降级继续
```

### 20.2 MVP 可以不做

```text
1. 复杂并发 Patch 合并
2. 多分支 Timeline
3. Agent 影响力评分
4. 长期关系状态演化
5. 可视化 Debug UI
6. 自动 Impact Policy 学习
7. 多模型裁决
8. 高级 Replay 差异分析
9. 复杂社会网络传播
10. 多候选 Impact Plan 搜索
```

### 20.3 MVP 数据结构

```yaml
mvp_agent_impact_result:
  impact_id: string
  source:
    meeting_id: string
    stage_id: string
    turn_id: string | null
    agent_id: string
    message_id: string

  decision:
    runtime_decision: "allow | message_only | repair | block | degraded"
    controller_instruction: "continue | repair | block | refresh_context"

  channels:
    message:
      visibility: "stage_scope | supervisor_only | hidden"
    context:
      refresh_required: boolean
      target_agents: string[]
      mode: "full | summary | hidden"
    action:
      allowed: boolean
      action_proposal_refs: string[]
    state_patch:
      allowed: boolean
      patch_proposal_refs: string[]
    output:
      contribution_allowed: boolean
      target: string | null

  violations:
    - code: string
      severity: "warning | error | critical"

  trace_ref: string
```

### 20.4 MVP Runtime 流程

```text
Agent Output
→ Normalizer
→ Message
→ AgentImpactResolver.resolveAgentOutputImpact()
→ Basic Permission Check
→ Basic Gate Hook
→ Build Impact Result
→ Controller Instruction
→ Context Refresh / Action Pipeline / Patch Pipeline
→ Trace
```

### 20.5 MVP 验收标准

| 验收项                    | 标准                                                    |
| ---------------------- | ----------------------------------------------------- |
| Agent 不能直接改 State      | 所有 State 变化都有 patch_proposal_ref。                     |
| Participant 不能终止 Stage | 其 flow impact 被 block 或降为 message_only。               |
| Message 可见性受控          | 每条 Message 都有 visibility decision。                    |
| Context 不被污染           | hidden / future / internal 信息不进入 Participant Context。 |
| 输出可追踪                  | 每次影响解析都有 trace_record。                                |
| Gate 可插拔               | evidence / permission / boundary 三类 Gate 可触发。         |
| Controller 轻量          | Controller 只解释 instruction，不写影响规则。                    |
| 可降级                    | 不可解析输出不会崩溃，只降为普通 Message。                             |

---

## 21. 完整版扩展方向

| 扩展方向                     | 说明                                                      |
| ------------------------ | ------------------------------------------------------- |
| 并发                       | 多 Agent 同时输出时生成 Impact Batch，交给 Conflict Resolver。      |
| 分支 Timeline              | 剧情 / 沙盒推演中，一个 Agent 输出可生成多个 branch impact。              |
| 多候选方案                    | 同一输出可产生多个 Action / Patch 候选，等待收敛 Gate。                  |
| 回滚                       | Impact Plan 关联 transaction_id，支持 Patch rollback。        |
| 权限系统                     | 引入细粒度 Capability，包括 per-stage、per-agent、per-state-path。 |
| 可视化调试                    | 展示 Agent 输出如何变成 Message/Event/Action/Patch。             |
| Replay                   | 基于 policy_hash 和 input_hash 重放影响决策。                     |
| 审计                       | 检查是否存在越权影响、绕过 Gate、State 污染。                            |
| 质量门禁                     | 增加 contradiction gate、novelty gate、risk veto gate。      |
| Memory Commit            | 支持不同 Memory 层的写入策略和压缩。                                  |
| Trace 压缩                 | 将大量 Impact Trace 压缩为 Stage Impact Summary。              |
| Artifact 管理              | Agent 输出 Artifact 后，本模块记录 artifact influence graph。     |
| Runtime Patch            | 用户中途干预可改变 Impact Policy，但要生成 Runtime Patch Trace。       |
| Impact Analysis          | 在执行影响前预测会影响哪些 Agent、State、Output、Memory。                |
| Agent Dominance Control  | 防止某个 Agent 的输出过度影响最终结论。                                 |
| Cross-Agent Causal Graph | 构建“哪个 Agent 输出影响了哪个 Agent / 状态 / 结论”的因果图。               |

---

## 22. 工程落地建议

### 22.1 工程定位

```text
它不应该是 Participant Agent。
它也不应该是单纯 Service Agent。
它应该是 Runtime Component + Policy Service + Protocol Layer。
```

推荐定位：

| 形态                |    是否需要 | 说明                                                      |
| ----------------- | ------: | ------------------------------------------------------- |
| Runtime Component |      必须 | 影响解析属于核心运行时。                                            |
| Policy Service    |      必须 | Impact Policy 需要配置化。                                    |
| Protocol Layer    |      必须 | 连接 Message/Event/Action/Patch。                          |
| Compiler          |      需要 | Manifest 编译时生成 Stage Impact Contract。                   |
| Registry          |      需要 | 管理 impact channel / policy / gate 类型。                   |
| Store             |      可选 | 存 Impact Plan 摘要；完整记录进 Trace Store。                     |
| 独立服务              | MVP 不需要 | 先内嵌 Runtime；企业版可拆服务。                                    |
| 缓存                |      需要 | 缓存 compiled impact policy。                              |
| 事件驱动              |      需要 | 监听 agent.output.generated 等事件。                          |
| 事务                |    间接需要 | Patch 提交由 Transaction Manager 执行。                       |
| 异步执行              |    部分需要 | 重型 Gate / Audit 可异步。                                    |
| 测试桩               |      必须 | 用 fake permission / fake gate / fake state pipeline 测试。 |
| 可视化 Debug         |   完整版需要 | 展示影响链路。                                                 |

### 22.2 推荐工程结构

```text
/modules/agent-impact/
  index.ts
  types.ts

  runtime.ts
    # resolveAgentOutputImpact
    # buildImpactPlan
    # interpretGateResult

  compiler.ts
    # compileImpactPolicyForMeeting
    # compileStageImpactContract

  policy.ts
    # impact channel policy
    # permission mapping
    # meeting type adapters

  intent-classifier.ts
    # classifyImpactIntent
    # map normalized output to impact intent

  channel-mapper.ts
    # mapImpactChannels
    # message/event/action/state/context/output mapping

  permission.ts
    # validateImpactPermission
    # capability check adapter

  gate.ts
    # requestImpactQualityGate
    # gate result interpretation

  context.ts
    # buildContextRefreshRequestFromImpact

  action.ts
    # createActionProposalsFromImpact

  patch.ts
    # createStatePatchProposalsFromImpact

  trace.ts
    # writeImpactTrace
    # buildReplaySnapshot

  audit.ts
    # auditImpactResolution
    # compareReplayResult

  adapters/
    brainstorm.adapter.ts
    decision.adapter.ts
    sandbox.adapter.ts
    novel-character.adapter.ts
    historical-roleplay.adapter.ts
    campaign-evaluation.adapter.ts

  tests/
    participant-cannot-commit-state.test.ts
    message-only-fallback.test.ts
    context-boundary.test.ts
    permission-denied.test.ts
    gate-required.test.ts
    replay-determinism.test.ts
```

### 22.3 最小测试用例

| 测试                              | 期望                                |
| ------------------------------- | --------------------------------- |
| Participant 输出“结束会议”            | flow impact 被 block，message 保留。   |
| Participant 输出“写入 State”        | patch 被拒绝，Trace 有 violation。      |
| Service Agent 生成 Patch Proposal | 进入 Patch Pipeline，但不直接 Commit。    |
| Agent 输出风险但无证据                  | evidence gate 失败，repair_required。 |
| 小说角色输出未来信息                      | context boundary gate 失败，repair。  |
| Message 不可解析                    | 降为 semantic_only，不触发 Event。       |
| Context 超预算                     | summary_only。                     |
| Trace Replay                    | 相同输入得到相同 Impact Plan。             |

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                         |
| ----------------------------------------- | ---: | -------------------------------------------------------------------------- |
| Stage-driven                              |    是 | 所有影响都绑定 meeting_id / stage_id / turn_id，不允许脱离 Stage 自由传播。                  |
| Controller 轻量调度                           |    是 | Controller 只调用本模块并解释 controller_instruction，不内置影响规则。                       |
| Service / Participant 分离                  |    是 | Participant 只能提出有限影响；Service Agent 也不能直接提交 State。                          |
| Agent Output 不直写 State                    |    是 | Agent 输出只能生成 State Patch Proposal。                                         |
| Message / Event / Action / State Patch 分层 |    是 | 本模块明确区分 Message Impact、Event Impact、Action Impact、Patch Impact。            |
| Context 动态刷新且不污染                          |    是 | 通过 Visibility、Context Budget、Boundary Gate 控制 Context Refresh。             |
| Permission / Capability 受控                |    是 | 所有影响通道都经过 permission / capability check。                                   |
| Quality Gate 过程化                          |    是 | 影响生效前触发 evidence、boundary、permission、risk、conflict Gate。                   |
| Trace / Replay 可用                         |    是 | 每次影响解析记录输入引用、决策、Gate、Patch、Instruction。                                    |
| Memory Commit 受控                          |    是 | 只生成 Memory Commit Request，不直接写 Memory。                                     |
| 可降级、可中断、可回滚                               |    是 | 支持 message_only、degraded_continue、interrupt_required、rollback_requirement。 |
| 可工程落地                                     |    是 | 提供数据结构、API、目录结构、测试用例、MVP 范围。                                               |

---

# 最终总结

```text
Agent影响机制的本质不是“让 Agent 互相影响”，而是：
在 Stage-driven Multi-Agent Runtime 中，定义 Agent 输出可以通过哪些受控通道影响 Message、Event、Action、State Patch、Context、Memory、Output 和流程调度。

它的核心规则是：
Agent 可以提出影响，但不能直接生效。
影响必须经过 Impact Resolver → Permission → Quality Gate → Pipeline → Commit → Trace。

它和 Controller 的关系是：
Controller 调用它，读取它返回的 controller_instruction，然后执行调度。
Controller 不判断 Agent 输出是否可信、不直接写 State、不直接污染 Context。

它和 State 的关系是：
本模块只生成 State Patch Proposal。
正式写入必须交给 State Patch Pipeline / State Management Agent / Transaction Manager。

它和其他 Agent 的关系是：
Agent A 的输出不会直接传给 Agent B；
它只能通过 Message Visibility、Context Refresh、Invocation Scheduler 和 Stage Contract 影响 Agent B。

MVP 要先做到：
影响分类、权限检查、Message 可见性、Context Refresh Request、Action/Patch Proposal 过滤、Controller Instruction、Trace。
```

这个模块是你整个 Multi-Agent Meeting System 从“多 Agent 发言系统”升级为“可控 Runtime”的关键连接层。
