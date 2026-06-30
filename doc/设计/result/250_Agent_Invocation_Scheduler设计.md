    以下是完整的 `250_Agent Invocation Scheduler设计` 模块设计文档，可直接作为系统设计章节使用。

# 250_Agent Invocation Scheduler 设计

## 1. 模块一句话定义

**Agent Invocation Scheduler 是 Multi-Agent Meeting Runtime 中负责把 Stage / Turn / Policy / Permission / Context / Quality Gate 转换为“下一步该调用哪些 Agent、以什么顺序、带什么上下文、在什么约束下调用”的运行时调度组件，用来保证 Agent 调用不是自由群聊，而是可控、可追踪、可审计、可降级的 Stage-driven Invocation Pipeline。**

更准确的命名可以是：

```text
Agent Invocation Planner & Scheduler
```

但为了和现有模块命名一致，本文仍使用：

```text
Agent Invocation Scheduler
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Scheduler 的后果                                                                                     |
| ----------------------------- | ---------------------------------------------------------------------------------------------------- |
| 流程控制问题                        | Controller 只能硬编码“下一个 Agent 是谁”，Stage Template、Turn Policy、Speaking Strategy、Agent Match Rule 无法统一生效。 |
| Agent 输出不可控问题                 | Agent 可能根据上一轮自然语言自由接话，系统逐渐退化为群聊，而不是 Stage-driven Runtime。                                            |
| State 污染问题                    | Agent 调用顺序不受控时，后续 Agent 可能基于未验证输出继续生成内容，间接污染 State。                                                  |
| Message / Event / Action 混乱问题 | 系统无法区分“Agent 被调用”“Agent 发言”“事件触发下一次调用”“Action 触发补充调用”等不同层级。                                          |
| Context 污染问题                  | Agent 被调用前没有统一调度点触发 Context Refresh，容易拿到过多、过旧、越权或不相关上下文。                                             |
| Trace / Replay 不可用问题          | 无法解释为什么这个 Agent 在这个 Stage、这个 Turn、这个时刻被调用。Replay 时也无法复现调用顺序。                                         |
| 质量门禁缺失问题                      | Agent 调用前没有 readiness gate、permission gate、context gate、budget gate、dependency gate。                 |
| 工程扩展困难问题                      | 并发调用、分组讨论、动态发言、Interrupt、重排、跳过、降级、重放都需要散落在 Controller 里。                                             |

### 2.2 它解决的核心矛盾

| 核心矛盾                    | Scheduler 的解决方式                                                         |
| ----------------------- | ----------------------------------------------------------------------- |
| Agent 自主性 vs 系统可控性      | Agent 可以生成内容，但“是否被调用、何时被调用、看到什么上下文”由 Scheduler 基于 Runtime Policy 决定。    |
| 流程灵活性 vs 状态一致性          | 不同 Stage 可配置不同策略，但所有调用都进入统一 Invocation Plan / Queue / Trace。            |
| 上下文充分性 vs 认知隔离          | 调用前触发 Context Refresh Request，并带入 Visibility、Permission、Context Budget。 |
| 并发执行 vs 事务安全            | Scheduler 只安排可并发的 Agent；涉及共享 State 的调用需要串行化或等待事务完成。                     |
| 自然语言连续性 vs Runtime 分层   | Scheduler 不直接使用 Agent 自然语言作为控制流，而是读取 Message / Event / Action 层的结构化信号。  |
| Controller 轻量化 vs 调度复杂性 | Controller 只发起调度请求和解释调度结果，不硬编码所有 Agent 调用规则。                            |
| 质量判断 vs 调用效率            | 在调用前做必要门禁，减少无效调用、越权调用、重复调用、低质量调用。                                       |

---

## 3. 模块在系统中的位置

Agent Invocation Scheduler 的主要位置是：

```text
Agent Invocation 层
+ Runtime Kernel 层的调度子组件
+ Controller 层的策略协作者
+ Context / Permission / Quality / Trace 的调用前协调点
```

它不是具体 Agent，也不是 Agent Invocation Gateway。它的职责是：

```text
决定“谁该被调用”
不负责“真正调用模型”
不负责“解释模型输出”
不负责“提交 State”
```

### 3.1 与系统对象关系

| 对象                               | 关系                                                                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 调用 Scheduler 获取下一步 Invocation Decision；Controller 根据结果推进、暂停、跳过、降级或终止 Stage。                                                  |
| Runtime Kernel                   | Scheduler 是 Runtime Kernel 的调度组件之一，负责把 Stage Runtime 的抽象执行计划变成 Agent Invocation Queue。                                                  |
| Stage Runtime                    | 读取 Stage Template、Stage Policy、Stage State、Completion Criteria，决定当前 Stage 内的 Agent 调用计划。                                                |
| Turn Runtime                     | 在 Turn Mode 中，Scheduler 每一轮根据 Turn Policy、Speaking Strategy、上一轮结果决定下一批 Agent。                                                           |
| Agent Invocation Gateway         | Scheduler 生成 Invocation Request；Gateway 执行实际 Agent 调用。二者必须分离。                                                                           |
| Agent Output Normalizer          | 不直接依赖；Scheduler 读取 Normalizer 之后产生的结构化 Message / Event 信号，而不直接解析原始自然语言输出。                                                               |
| Message System                   | 读取 Message 元数据、routing、visibility、message_type 作为调度依据；通常不生成业务 Message。                                                                  |
| Event Service                    | 发布 invocation_scheduled / invocation_skipped / invocation_blocked 等 Runtime Event；订阅 AgentOutputProcessed、StageStarted、TurnStarted 等事件。 |
| Action Pipeline                  | 不直接执行 Action；可根据 Action Proposal 的状态决定是否需要调度某个 Service Agent 做补充解析、校验或修复。                                                               |
| State Management Agent           | 不直接调用它修改业务 State；Scheduler 若需要更新 invocation_queue / invocation_status，只生成 State Patch Proposal 进入 State Pipeline。                       |
| Memory System                    | 读取 Memory Snapshot 辅助判断 Agent 是否需要被调用；不直接写长期 Memory。                                                                                    |
| Context Manager                  | 调用前发起 Context Refresh Request，要求为指定 Agent 生成 Context View。                                                                              |
| Quality Gate Arbiter             | 调用前触发 Invocation Readiness Gate、Context Safety Gate、Policy Compliance Gate。                                                             |
| Trace Replay Audit               | 所有调度决策、跳过原因、重排原因、权限判断、上下文请求都进入 Trace。                                                                                                   |
| Permission Runtime               | 检查 Agent 是否可在当前 Stage / Turn / Meeting Type 下被调用，是否有能力读取对应上下文。                                                                          |
| Artifact Store / Object Registry | 不直接依赖；若 Agent 调用需要 Artifact 引用，由 Context Manager / Object Registry 提供可见引用。                                                              |

---

## 4. 模块核心职责

| 职责                          | 说明                                                                                                | 输入                                                      | 输出                      | 触发时机             | 下游影响                                          |
| --------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ----------------------- | ---------------- | --------------------------------------------- |
| 1. 编译 Stage Invocation Plan | 根据 Stage Template、Agent Match Rule、Speaking Strategy 生成本 Stage 的 Agent 调用计划。                      | stage_template、meeting_type、agent_registry、stage_policy | invocation_plan         | Stage 启动前        | 决定 Stage 内哪些 Agent 有资格参与。                     |
| 2. 维护 Invocation Queue      | 把 Invocation Plan 转成可执行队列，支持串行、并发、分组、Turn Mode。                                                   | invocation_plan、turn_policy、runtime_state               | invocation_queue        | Stage / Turn 启动时 | Gateway 只能执行 Queue 中的调用。                      |
| 3. 选择下一批 Agent              | 根据当前 Turn、上一轮 Message / Event、完成条件，决定下一批 Agent。                                                   | turn_state、latest_events、stage_progress                 | next_invocation_batch   | 每次 Agent 输出处理后   | 影响 Stage 是否继续、进入下一轮、完成或降级。                    |
| 4. 调用前权限检查                  | 检查 Agent 是否允许在当前上下文、Stage、可见性范围内被调用。                                                              | permission_snapshot、agent_capability、stage_policy       | allow / block / degrade | Agent 调用前        | 阻止越权 Agent 进入 Gateway。                        |
| 5. 触发 Context Refresh       | 为即将调用的 Agent 请求最新 Context View。                                                                   | agent_id、stage_id、turn_id、visibility_rule、budget        | context_refresh_request | Agent 调用前        | 防止 Agent 拿到全量上下文或污染上下文。                       |
| 6. 调用前质量门禁                  | 检查调用是否必要、输入是否完整、上下文是否安全、预算是否足够。                                                                   | invocation_request、context_view、quality_policy          | quality_gate_result     | Agent 调用前        | 决定 proceed / repair / skip / degrade / block。 |
| 7. 调用顺序重排                   | 根据依赖关系、并发安全、资源预算、Stage 目标动态重排调用顺序。                                                                | invocation_queue、dependency_graph、state_lock_snapshot   | reordered_queue         | 队列执行中            | 避免并发冲突和无效调用。                                  |
| 8. 处理调度中断                   | 在 interrupt_event、timeout、human_pause、policy_block 时暂停或终止队列。                                      | interrupt_event、runtime_policy                          | scheduler_instruction   | 任意运行时刻           | 影响 Stage 暂停、恢复、终止或降级。                         |
| 9. 生成调度事件                   | 发布 invocation_scheduled、invocation_started、invocation_skipped、invocation_blocked 等 Runtime Event。 | scheduler_decision                                      | runtime_event           | 每次调度决策后          | Event Service 可触发后续处理。                        |
| 10. 记录可重放 Trace             | 记录为什么调用、为什么跳过、为什么重排、使用了哪些规则和输入快照。                                                                 | trace_context、decision、input_refs                       | trace_record            | 每次决策后            | 支持 Replay / Audit / Debug。                    |
| 11. 生成调度状态 Patch Proposal   | 对 invocation_queue、agent_call_status、turn_invocation_status 生成状态变更提案。                             | queue_update、decision                                   | state_patch_proposal    | 队列状态变化时          | 进入 State Patch Pipeline，不直接写 State。           |
| 12. 控制非自由群聊边界               | 只允许符合 Stage / Turn / Speaking Strategy 的调用发生。                                                     | stage_policy、speaking_strategy、latest_message           | controller_instruction  | 调用选择时            | 防止 Agent 自由接话。                                |

---

## 5. 模块不负责什么

| 不负责事项                   | 应由谁负责                                         | 边界说明                                           |
| ----------------------- | --------------------------------------------- | ---------------------------------------------- |
| 不负责真正调用 LLM / Agent     | Agent Invocation Gateway                      | Scheduler 只生成 Invocation Request，不执行模型调用。      |
| 不负责解析 Agent 原始输出        | Agent Output Normalizer                       | Scheduler 不从自然语言直接抽取 Action。                   |
| 不负责 Message-to-Event 转换 | Message-to-Event Converter / Event Service    | Scheduler 可读取转换后的 Event，但不承担转换职责。              |
| 不负责 Event-to-Action     | Action Pipeline                               | Scheduler 不把事件直接变成业务 Action。                   |
| 不负责 State Patch 校验与提交   | State Patch Pipeline / State Management Agent | Scheduler 只生成调度类 Patch Proposal。               |
| 不负责最终结论生成               | Stage Output / Final Output 模块                | Scheduler 不总结会议内容。                             |
| 不负责 Memory Commit       | Memory Commit Pipeline                        | Scheduler 只发起必要的 Memory Commit Request，不写长期记忆。 |
| 不负责 Agent 能力定义          | Agent Registry / Capability Registry          | Scheduler 读取能力，不定义能力。                          |
| 不负责具体发言内容质量评审           | Quality Gate Arbiter / Output Evaluator       | Scheduler 只做调用前或调度相关 Gate。                     |
| 不负责产品层可视化               | Debug UI / Trace Viewer                       | Scheduler 提供 Trace 数据，不负责 UI。                  |

### 5.1 不能让 Scheduler 做的事情

```text
Agent 自然语言输出 → Scheduler 判断含义 → 直接改 State
```

这是禁止的。

正确路径是：

```text
Agent Output
→ Output Normalizer
→ Message
→ Event
→ Action Proposal
→ State Patch Proposal
→ Validation
→ Commit
```

Scheduler 只能读取这些结构化结果作为“下一步是否继续调用 Agent”的信号。

---

## 6. 核心概念与数据对象

| 概念                             | 定义                  | 作用                                                              | 生命周期               | 是否入 State           | 是否入 Memory | 是否进入 Trace | 是否用户可见   |
| ------------------------------ | ------------------- | --------------------------------------------------------------- | ------------------ | ------------------- | ---------- | ---------- | -------- |
| Invocation Plan                | Stage 级 Agent 调用计划。 | 说明本 Stage 可能调用哪些 Agent、顺序、依赖、策略。                                | Stage 生命周期         | 是，作为 Stage State 引用 | 否          | 是          | 通常不可见    |
| Invocation Queue               | 运行时可执行调用队列。         | 控制下一批 Agent 调用。                                                 | Stage / Turn 运行期   | 是                   | 否          | 是          | 不直接可见    |
| Invocation Request             | 单次 Agent 调用请求。      | Gateway 的输入对象。                                                  | 单次调用               | 可记录引用               | 否          | 是          | 不可见      |
| Invocation Batch               | 一组可并发或同轮调用的 Agent。  | 支持并发、分组、Turn Mode。                                              | 单个调度周期             | 是                   | 否          | 是          | 不可见      |
| Invocation Reason              | 调用原因。               | 解释为什么调用某 Agent。                                                 | 单次调用               | 可入 State 摘要         | 否          | 是          | Debug 可见 |
| Invocation Constraint          | 调用约束。               | 限制上下文、输出格式、权限、预算、超时。                                            | 单次调用               | 是                   | 否          | 是          | 不直接可见    |
| Agent Readiness                | Agent 是否可被调用。       | 检查依赖、权限、上下文、能力。                                                 | 调用前临时              | 否，除非失败              | 否          | 是          | Debug 可见 |
| Scheduling Decision            | 调度决策。               | proceed / skip / block / reorder / pause / terminate / degrade。 | 每次调度               | 是                   | 否          | 是          | 部分可见     |
| Context Refresh Request        | 上下文刷新请求。            | 要求 Context Manager 为目标 Agent 生成 Context View。                   | 调用前临时              | 可记录引用               | 否          | 是          | 不可见      |
| Invocation Policy              | 调用策略。               | 定义串行、并行、轮次、发言顺序、触发条件。                                           | Template / Runtime | 是，配置态               | 否          | 是          | 配置层可见    |
| Dependency Graph               | Agent 调用依赖图。        | 表示 Agent B 是否必须等待 Agent A 输出。                                   | Stage 生命周期         | 是                   | 否          | 是          | 不直接可见    |
| Scheduler State Patch Proposal | 调度状态变更提案。           | 更新 queue status、agent_call_status。                              | 调度周期               | 进入 State Pipeline   | 否          | 是          | 不可见      |
| Invocation Trace Record        | 调度轨迹记录。             | 支持 Replay / Audit。                                              | 长期保留               | 否或引用                | 否          | 是          | Debug 可见 |
| Backpressure Signal            | 运行时背压信号。            | 控制并发、预算、速率。                                                     | 运行期                | 可入 Runtime State    | 否          | 是          | 不可见      |
| Scheduler Audit Result         | 调度审计结果。             | 检查是否符合 Stage / Policy / Permission。                             | Replay / Debug     | 否                   | 否          | 是          | Debug 可见 |

### 6.1 对象层级

```text
InvocationPolicy
  → InvocationPlan
    → InvocationQueue
      → InvocationBatch
        → InvocationRequest
          → ContextRefreshRequest
          → GatewayInvocation
          → InvocationResultRef
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                                            | 必需性 |
| -------------------- | ------------------------------------------------------------- | --- |
| meeting_id           | 当前 Meeting 实例 ID。                                             | 必需  |
| meeting_type         | 当前会议类型，用于加载模板和默认策略。                                           | 必需  |
| stage_id             | 当前 Stage ID。                                                  | 必需  |
| turn_id              | Turn Mode 下的轮次 ID。                                            | 可选  |
| agent_id             | 指定候选 Agent；若为空，则由 Scheduler 选择。                               | 可选  |
| invocation_reason    | 调用原因，例如 stage_start、turn_next、repair_needed、interrupt_resume。 | 必需  |
| current_state        | 当前 Runtime State 快照引用，不直接修改。                                  | 必需  |
| current_context_view | 已有上下文视图；通常用于检查，不作为最终上下文。                                      | 可选  |
| latest_agent_output  | 原始输出引用；Scheduler 不直接解析，只做 trace 引用。                           | 可选  |
| latest_message       | 最新 Message，用于判断是否触发下一次调用。                                     | 可选  |
| latest_event         | 最新 Event，用于事件驱动调度。                                            | 可选  |
| action_proposal      | Action Pipeline 产出的结构化提案，可作为调度信号。                             | 可选  |
| state_patch_proposal | 未提交 Patch，可用于判断是否需要等待事务。                                      | 可选  |
| permission_snapshot  | 当前权限与可见性快照。                                                   | 必需  |
| memory_snapshot      | 相关 Memory 摘要，用于判断是否需要调用某些 Agent。                              | 可选  |
| trace_context        | 当前 Trace 上下文。                                                 | 必需  |

### 7.2 输出

| 输出                      | 说明                                                                             |
| ----------------------- | ------------------------------------------------------------------------------ |
| controller_instruction  | 给 Controller 的下一步执行指令。                                                         |
| runtime_decision        | 调度决策：proceed、skip、block、pause、terminate、degrade、reorder。                       |
| normalized_object       | 通常不输出；Scheduler 不做 Normalizer 职责。                                              |
| message                 | 通常不生成业务 Message；可生成 system scheduling message，但建议用 Event 表达。                   |
| event                   | 生成 invocation_scheduled、invocation_blocked、invocation_skipped 等 Runtime Event。 |
| action_proposal         | 通常不生成业务 Action；可生成 runtime_action_proposal，例如 request_repair_invocation。       |
| state_patch_proposal    | 仅生成调度状态相关 Patch，如 queue_status 更新。                                             |
| context_refresh_request | 请求 Context Manager 为 Agent 生成 Context View。                                    |
| quality_gate_request    | 请求 Quality Gate Arbiter 执行调用前检查。                                               |
| memory_commit_request   | 通常不生成；Stage / Output 后才提交 Memory。异常情况下可请求记录降级摘要。                               |
| trace_record            | 调度决策 Trace。                                                                    |
| audit_result            | Replay / Debug 时输出调度审计结果。                                                      |
| user_visible_summary    | 只在中断、降级、失败需要展示时生成简短摘要。                                                         |

---

## 8. Runtime 执行流程

### 8.1 完整流程

#### Step 1：Controller 发起调度请求

**调用方：**

```text
Meeting Controller / Stage Runtime / Turn Runtime
```

**输入：**

```text
stage_id
turn_id
invocation_reason
current_state_ref
latest_event_ref
permission_snapshot
trace_context
```

**处理：**

Scheduler 判断这是：

```text
Stage 启动调度
Turn 下一轮调度
Agent 输出后调度
Repair 调度
Interrupt 恢复调度
Replay 调度
```

**输出：**

```text
scheduler_request_accepted
```

失败处理：

| 失败                     | 处理                                   |
| ---------------------- | ------------------------------------ |
| stage_id 缺失            | block，并写 trace                       |
| state_ref 不存在          | pause 或 terminate，取决于 Runtime Policy |
| permission_snapshot 缺失 | block，不允许继续调用 Agent                  |

---

#### Step 2：加载调度策略

**输入：**

```text
meeting_type_template
stage_template
turn_policy
speaking_strategy
agent_match_rule
agent_registry
```

**处理：**

生成或读取：

```text
InvocationPolicy
InvocationPlan
DependencyGraph
```

**输出：**

```text
compiled_invocation_plan
```

失败处理：

| 失败                         | 处理                                |
| -------------------------- | --------------------------------- |
| Stage Template 没有可调用 Agent | degrade 或 mark_stage_partial      |
| Speaking Strategy 缺失       | 使用 global_default_strategy        |
| Agent Match Rule 匹配为空      | skip stage / partial stage output |

---

#### Step 3：计算候选 Agent

**输入：**

```text
invocation_plan
current_stage_state
current_turn_state
latest_event
latest_message
```

**处理：**

筛选：

```text
eligible_agents
blocked_agents
already_called_agents
required_agents
optional_agents
repair_agents
```

**输出：**

```text
candidate_invocation_set
```

失败处理：

| 失败                         | 处理                             |
| -------------------------- | ------------------------------ |
| 没有 eligible agent          | 判断 Stage 是否可完成；否则 degraded     |
| required agent unavailable | block / degrade / human review |
| agent duplicated           | 去重并写 trace                     |

---

#### Step 4：权限与能力检查

**输入：**

```text
candidate_invocation_set
permission_snapshot
agent_capability
stage_required_capability
visibility_rule
```

**处理：**

检查：

```text
Agent 是否允许参与当前 Stage
Agent 是否允许读取目标上下文
Agent 是否允许产生指定输出类型
Agent 是否可使用必要工具或 Artifact
```

**输出：**

```text
permission_checked_candidates
```

失败处理：

```text
越权 Agent → block
可替代 Agent 存在 → substitute
可降级 → skip optional agent
不可降级 → interrupt / human review
```

---

#### Step 5：触发 Context Refresh

**输入：**

```text
agent_id
stage_id
turn_id
context_budget
visibility_rule
memory_snapshot
artifact_refs
```

**处理：**

Scheduler 不生成 Context View，而是向 Context Manager 发起：

```text
ContextRefreshRequest
```

**输出：**

```text
context_view_ref
context_budget_report
```

失败处理：

| 失败            | 处理                                     |
| ------------- | -------------------------------------- |
| Context 超预算   | 裁剪后继续；若 required evidence 丢失，则 degrade |
| Visibility 越界 | block agent invocation                 |
| Memory 读取失败   | 使用 State + recent Message 降级上下文        |

---

#### Step 6：调用前 Quality Gate

**输入：**

```text
invocation_request
context_view_ref
permission_result
stage_goal
output_contract
```

**处理：**

触发：

```text
InvocationReadinessGate
ContextSafetyGate
OutputContractGate
NoFreeChatGate
```

**输出：**

```text
quality_gate_result
```

失败处理：

```text
repairable → request_context_repair / request_policy_repair
non_repairable → skip / block / degrade / terminate
```

---

#### Step 7：生成 Invocation Batch

**输入：**

```text
ready_candidates
dependency_graph
concurrency_policy
state_lock_snapshot
budget_status
```

**处理：**

决定：

```text
serial
parallel
grouped
one_by_one
all_independent
moderated_turn
```

**输出：**

```text
next_invocation_batch
```

失败处理：

| 失败   | 处理                  |
| ---- | ------------------- |
| 并发冲突 | 降级为串行               |
| 预算不足 | 只调用 required agents |
| 资源背压 | pause queue         |

---

#### Step 8：发布 Runtime Event 与 State Patch Proposal

**输入：**

```text
next_invocation_batch
scheduler_decision
```

**处理：**

生成：

```text
event: invocation_scheduled
state_patch_proposal: update_invocation_queue
trace_record
```

**输出：**

```text
controller_instruction: invoke_batch
```

注意：

Scheduler 不直接写 State。

正确路径：

```text
Scheduler
→ State Patch Proposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
→ Trace
```

---

#### Step 9：Controller 调用 Gateway

**调用方：**

```text
Controller
```

**处理：**

Controller 根据 Scheduler 返回结果调用：

```text
Agent Invocation Gateway
```

**输出：**

```text
agent_output_ref
```

Scheduler 不直接处理模型输出。

---

#### Step 10：Agent 输出后重新调度

Agent Output 进入：

```text
Agent Output Normalizer
→ Message
→ Event
→ Action Pipeline
→ State Patch Pipeline
```

当 Event Service 发布：

```text
agent_output_processed
turn_message_committed
state_patch_committed
quality_gate_failed
```

Controller 再次调用 Scheduler 决定：

```text
继续调用下一个 Agent
进入下一 Turn
完成 Stage
触发 repair
降级
终止
```

---

### 8.2 简化流程图

```text
Controller / Stage Runtime / Turn Runtime
→ Agent Invocation Scheduler
  → Validate Scheduler Input
  → Load Stage / Turn / Speaking Policy
  → Resolve Eligible Agents
  → Check Permission / Capability
  → Request Context Refresh
  → Trigger Invocation Quality Gate
  → Build Invocation Batch
  → Emit Runtime Event
  → Propose Scheduler State Patch
  → Write Trace Record
→ Controller Instruction
→ Agent Invocation Gateway
→ Agent Output Pipeline
→ Event / State / Trace
→ Scheduler 再次决策
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 说明                                              |
| -------------------- | ---- | ----------------------------------------------- |
| Meeting 创建时          | 可选   | 可预编译全局 Invocation Policy。                       |
| Runtime Manifest 编译时 | 是    | 编译 Meeting Type / Stage Template 中的调度策略。        |
| Stage 启动前            | 是    | 生成 Stage Invocation Plan。                       |
| Agent 调用前            | 是    | 检查权限、上下文、质量门禁。                                  |
| Agent 输出后            | 是    | 根据结构化事件决定下一步。                                   |
| Message 生成后          | 可选   | 当 Message 影响发言顺序时调用。                            |
| Event 进入队列后          | 是    | 事件驱动调度。                                         |
| Action 生成后           | 可选   | 判断是否需要调用 Service Agent 修复或校验。                   |
| State Patch 提交前      | 可选   | 若 Patch 会影响并发安全，需要 Scheduler 暂停队列。              |
| Stage 完成前            | 是    | 判断 required agents 是否已调用，是否可完成 Stage。           |
| Final Output 前       | 通常否  | Final Output 由输出模块负责；Scheduler 只保证必要 Agent 已调用。 |
| Interrupt 发生时        | 是    | 暂停、清空、重排或恢复 Invocation Queue。                   |
| Replay / Debug 时     | 是    | 重放调度决策或审计调用顺序。                                  |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
scheduler_request:
  request_id: "sched_req_001"
  meeting_id: "meeting_2026_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_evaluate_candidates"
  turn_id: "turn_02"
  invocation_reason: "turn_next"
  current_state_ref: "state_snapshot_089"
  latest_event_ref: "event_agent_output_processed_344"
  latest_message_ref: "msg_candidate_risk_review_012"
  action_proposal_ref: null
  state_patch_proposal_ref: null

  policy_refs:
    stage_template_ref: "tmpl_stage_eval_v3"
    speaking_strategy_ref: "strategy_round_robin_with_required_roles"
    turn_policy_ref: "turn_policy_max_3_or_consensus"

  permission_snapshot_ref: "perm_snapshot_021"
  memory_snapshot_ref: "mem_snapshot_stage_02"
  trace_context:
    trace_id: "trace_meeting_2026_001"
    parent_span_id: "span_stage_eval_02"

  runtime_constraints:
    max_parallel_invocations: 2
    max_context_tokens_per_agent: 6000
    allow_optional_agents: true
    allow_reorder: true
    allow_degrade: true
```

### 9.3 它返回什么结果：YAML 示例

```yaml
scheduler_result:
  request_id: "sched_req_001"
  decision_id: "sched_decision_001"
  runtime_decision: "proceed"
  controller_instruction: "invoke_batch"

  invocation_batch:
    batch_id: "batch_turn_02_003"
    mode: "parallel"
    reason: "required_agents_remaining"
    invocations:
      - invocation_id: "inv_risk_agent_001"
        agent_id: "risk_reviewer"
        agent_type: "participant"
        invocation_reason: "evaluate_candidate_risk"
        context_refresh_request_ref: "ctx_req_risk_001"
        output_contract_ref: "contract_risk_review_v1"
        timeout_ms: 90000
      - invocation_id: "inv_finance_agent_001"
        agent_id: "finance_reviewer"
        agent_type: "participant"
        invocation_reason: "evaluate_candidate_cost"
        context_refresh_request_ref: "ctx_req_fin_001"
        output_contract_ref: "contract_cost_review_v1"
        timeout_ms: 90000

  emitted_events:
    - event_type: "invocation_scheduled"
      event_ref: "event_invocation_scheduled_455"

  state_patch_proposals:
    - patch_ref: "patch_invocation_queue_update_778"
      patch_scope: "turn_state"
      patch_type: "update_invocation_status"

  quality_gate_results:
    - gate: "InvocationReadinessGate"
      status: "passed"
    - gate: "ContextSafetyGate"
      status: "passed"

  trace_record_ref: "trace_sched_decision_001"

  degraded:
    status: false
    reasons: []

  user_visible_summary: null
```

### 9.4 Controller 如何解释结果

| 模块返回结果                  | Controller 行为                           |
| ----------------------- | --------------------------------------- |
| proceed + invoke_batch  | 调用 Agent Invocation Gateway 执行 batch。   |
| proceed + invoke_single | 调用 Gateway 执行单个 Agent。                  |
| skip_optional           | 跳过 optional agent，继续 Stage。             |
| block                   | 暂停当前调用，不进入 Gateway。                     |
| pause                   | 暂停 Stage / Turn，等待外部事件或事务完成。            |
| reorder                 | 更新队列顺序后继续。                              |
| degrade                 | 标记 Stage / Turn partial，继续可执行路径。        |
| repair_required         | 调用指定 Service Agent 或 Context Repair 流程。 |
| terminate_stage         | 终止当前 Stage，并生成失败 / 降级输出。                |
| terminate_meeting       | Controller 终止 Meeting，记录失败原因。           |
| stage_complete          | Controller 进入 Stage Output 生成流程。        |
| turn_complete           | Controller 进入 Turn Output 或下一 Turn 判断。  |

---

## 10. 和 Message / Event / Action / State 的关系

## 10.1 和 Message 的关系

| 问题                      | 设计                                                                                            |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| 是否读取 Message            | 是，但只读取结构化 Message 元数据和引用，不直接解析自然语言正文作为控制流。                                                    |
| 是否生成 Message            | 通常不生成业务 Message；调度状态建议用 Runtime Event 表达。                                                     |
| 是否修改 Message            | 不修改。Message 一旦生成，应不可变。                                                                        |
| 是否决定 Message Routing    | 不直接决定。Routing 由 Message Routing Rule / Message System 负责。Scheduler 可读取 routing 结果判断谁可见、谁可被调用。 |
| 是否影响 Message Visibility | 间接影响。Scheduler 调用 Context Manager 时会带入 visibility_scope，决定 Agent 能看到哪些 Message。               |
| 是否影响 Message-to-Event   | 不直接转换。Scheduler 可根据 Message-to-Event 后的事件进行调度。                                                |

正确链路：

```text
Agent Output
→ Normalizer
→ Message
→ Message Routing
→ Message-to-Event
→ Event Service
→ Scheduler 根据 Event 决定是否继续调用 Agent
```

---

## 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                                                  |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 stage_started、turn_started、agent_output_processed、state_patch_committed、interrupt_received、quality_gate_failed 等。              |
| 是否发布 Event            | 是，发布 invocation_planned、invocation_scheduled、invocation_skipped、invocation_blocked、invocation_reordered、invocation_batch_completed。 |
| 是否阻断 Event            | 不直接阻断 Event；可返回 controller_instruction 要求 Controller 暂停处理某类 Event。                                                                  |
| 是否重排 Event            | 不重排 Event Queue；只重排 Invocation Queue。                                                                                               |
| 是否触发 Interrupt        | 可以发出 interrupt_request_event，例如 required_agent_permission_denied。最终由 Event Handling / Interrupt Policy 决定。                          |
| 是否交给 Event Service 处理 | 是，所有调度事件都进入 Event Service。                                                                                                          |

### Scheduler 发布的典型 Event

```yaml
event:
  event_id: "event_invocation_blocked_001"
  event_type: "invocation_blocked"
  source: "agent_invocation_scheduler"
  meeting_id: "meeting_2026_001"
  stage_id: "stage_red_team"
  turn_id: "turn_01"
  payload:
    agent_id: "external_web_agent"
    reason: "permission_denied"
    required_permission: "tool.web.search"
    actual_permission: "none"
  trace_ref: "trace_sched_block_001"
```

---

## 10.3 和 Action 的关系

| 问题                                     | 设计                                                                                              |
| -------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 是否生成 Action                            | 通常不生成业务 Action。可生成 Runtime Action Proposal，例如 request_repair_invocation、pause_invocation_queue。 |
| 是否校验 Action                            | 不做完整 Action 校验；只判断 Action 状态是否影响调度。                                                             |
| 是否将 Event 转为 Action                    | 不负责。Event-to-Action 属于 Action Pipeline。                                                         |
| 是否判断 Action 是否越权                       | 不替代 Permission Runtime，但调用前会检查该 Agent 是否有产生某类 Action 的 capability。                              |
| 是否决定 Action 是否可进入 State Patch Pipeline | 不决定。Action Pipeline 和 State Patch Pipeline 决定。Scheduler 只可能暂停后续调用等待 Action 处理。                  |

### 典型场景

```text
Agent A 输出风险判断
→ Message
→ Event
→ Action Proposal: request_additional_review
→ Scheduler 读取 Action Proposal 状态
→ 调度 Legal Review Agent 或 Risk Review Agent
```

这里 Scheduler 是“调度响应者”，不是 Action 生成者。

---

## 10.4 和 State Patch 的关系

| 问题                | 设计                                                           |
| ----------------- | ------------------------------------------------------------ |
| 是否生成 Patch        | 是，但仅限调度状态 Patch Proposal。                                    |
| 是否校验 Patch        | 不做最终校验，只做自检；最终由 State Patch Pipeline 校验。                     |
| 是否合并 Patch        | 不合并业务 Patch；队列类 Patch 可由 State Pipeline 合并。                  |
| 是否回滚 Patch        | 不直接回滚；可发出 rollback_request_event。                            |
| 是否触发 Transaction  | 不直接开启事务；提交 Patch 时由 State Transaction 处理。                    |
| 是否写 Meeting State | 不直接写；可提议更新 meeting_runtime.invocation_summary。               |
| 是否写 Stage State   | 可提议更新 stage_state.invocation_plan_ref、required_agent_status。 |
| 是否写 Turn State    | 可提议更新 turn_state.invocation_queue、called_agents。             |
| 是否写 Agent State   | 通常不写；可提议更新 agent_runtime_status。                             |
| 是否写 Context State | 不写；Context Manager 负责。                                       |
| 是否写 Memory State  | 不写；Memory Commit Pipeline 负责。                                |

### 允许生成的 State Patch 类型

```text
update_invocation_queue
update_invocation_status
mark_agent_invocation_skipped
mark_stage_invocation_degraded
record_invocation_block_reason
record_turn_required_agent_completed
```

### 禁止生成的 State Patch 类型

```text
update_decision_result
update_character_memory
update_world_state
update_final_output
update_evaluation_score
commit_claim
commit_evidence
```

---

## 11. 和 Context / Memory 的关系

## 11.1 Context

| 问题                         | 设计                                                                                   |
| -------------------------- | ------------------------------------------------------------------------------------ |
| 是否参与 Context Refresh       | 是，调用前必须发起 Context Refresh Request。                                                   |
| 是否生成 Context View          | 否，Context Manager 生成。                                                                |
| 是否裁剪上下文                    | 不直接裁剪，但提供 budget、visibility、stage_goal、agent_role、output_contract 给 Context Manager。 |
| 是否使用 Context Budget        | 是，调度时必须考虑每个 Agent 的上下文预算和总预算。                                                        |
| 是否依赖 Visibility Permission | 是。Scheduler 不允许绕过 Visibility Rule 调用 Agent。                                          |
| 是否防止信息越界                   | 是，通过调用前权限检查和 Context Safety Gate 防止认知越界、历史越界、证据越界。                                   |
| 是否影响 Agent Invocation      | 是。没有合格 Context View，不得进入 Gateway。                                                    |

### Context Refresh Request 示例

```yaml
context_refresh_request:
  request_id: "ctx_req_001"
  meeting_id: "meeting_2026_001"
  stage_id: "stage_plot_deduction"
  turn_id: "turn_03"
  agent_id: "character_agent_liubei"
  invocation_id: "inv_liubei_003"

  context_scope:
    stage_goal_ref: "goal_stage_plot_next_action"
    visibility_rule_ref: "visibility_character_private_timeline"
    allowed_message_scopes:
      - "scene_visible"
      - "agent_private_memory"
    denied_scopes:
      - "future_plot_truth"
      - "other_character_private_belief"

  budget:
    max_tokens: 5000
    reserve_for_instruction_tokens: 800
    evidence_required: true

  output_contract_ref: "contract_character_next_action_v2"
  trace_context:
    parent_span_id: "span_sched_003"
```

---

## 11.2 Memory

| Memory 类型         | Scheduler 是否读取    | Scheduler 是否写入 | 说明                        |
| ----------------- | ----------------- | -------------- | ------------------------- |
| Meeting Memory    | 读取摘要              | 不写             | 判断当前 Stage 是否已有足够历史信息。    |
| Stage Memory      | 读取                | 不写             | 判断 required agents 是否已覆盖。 |
| Turn Memory       | 读取                | 不写             | 判断本轮是否需要继续调用。             |
| Agent Memory      | 可读取索引             | 不写             | 判断 Agent 是否有相关能力或历史发言。    |
| Long-term Memory  | 通常不直接读取           | 不写             | 由 Context Manager 通过检索注入。 |
| Temporary Memory  | 可读取               | 不写             | 用于调度过程中的临时状态。             |
| Trace-only Record | 写 Trace，不写 Memory | 是 Trace        | 调度原因、失败原因、重排原因只进 Trace。   |

### Memory Commit 时机

Scheduler 通常不触发长期 Memory Commit。以下情况可发出 Memory Commit Request，但仍由 Memory Commit Pipeline 决定：

```text
Stage 因 required agent unavailable 降级
Turn 因 context budget 不足跳过部分 Agent
Scheduler 发生 policy fallback
Replay audit 发现调度异常
```

Memory Commit 失败时：

```text
不阻断 Agent 调用
标记 memory_commit_degraded
写 Trace
在 Stage Output 中携带 partial/degraded 标记
```

---

## 12. 和 Permission / Capability 的关系

Scheduler 是调用前权限检查的关键入口，但不是权限系统本身。

它依赖：

```text
Permission Runtime
Capability Registry
Agent Registry
Stage Policy
Visibility Rule
Tool Permission Snapshot
```

### 12.1 权限检查范围

| 检查项                           | 说明                                                       |
| ----------------------------- | -------------------------------------------------------- |
| Agent 是否属于当前 Meeting          | 防止调用未注册 Agent。                                           |
| Agent 是否被当前 Stage Template 选中 | 防止自由群聊式调用。                                               |
| Agent 是否具有当前 Stage 所需能力       | 例如 risk_review、creative_generation、character_simulation。 |
| Agent 是否可读取 Context Scope     | 防止认知越界和权限越界。                                             |
| Agent 是否可产生指定输出类型             | 防止不具备权限的 Agent 提出 Action。                                |
| Service Agent 是否可被调用          | Repair / Quality / Context 相关 Service Agent 也需要权限。       |
| Runtime 是否允许并发调用              | 根据系统资源和 State Lock 判断。                                   |
| Agent 是否处于可调用状态               | disabled、paused、failed、rate_limited 不可调用。                |

### 12.2 权限表

| 操作                                | 所需权限                                            | 失败处理                           |
| --------------------------------- | ----------------------------------------------- | ------------------------------ |
| 编译 Stage Invocation Plan          | read_stage_template、read_agent_registry         | block stage start              |
| 调度 Participant Agent              | invoke_participant_agent、stage_agent_allowed    | skip / block / degrade         |
| 调度 Service Agent                  | invoke_service_agent、service_capability_allowed | repair fallback / human review |
| 请求 Context Refresh                | request_context_view、read_visibility_rule       | block invocation               |
| 读取 Memory Snapshot                | read_memory_index                               | degrade context                |
| 读取 Message Routing 结果             | read_message_metadata                           | block or use minimal context   |
| 发布 Runtime Event                  | emit_runtime_event                              | terminate if critical          |
| 生成 Scheduler State Patch Proposal | propose_runtime_state_patch                     | block queue update             |
| 并发调度 Agent                        | runtime_parallel_invocation                     | fallback serial                |
| 调用带工具 Agent                       | invoke_tool_capable_agent、tool_scope_allowed    | remove tool / block agent      |
| Replay 调度                         | replay_trace_read、audit_permission              | block replay                   |

### 12.3 权限不足处理策略

| 场景                       | 策略                                       |
| ------------------------ | ---------------------------------------- |
| optional agent 权限不足      | skip + trace                             |
| required agent 权限不足但可替代  | substitute + trace                       |
| required agent 权限不足且不可替代 | degrade / human review / terminate stage |
| context visibility 不足    | block invocation                         |
| tool capability 不足       | 去除工具权限后降级调用，或 block                      |
| runtime capability 不足    | fallback serial / reduce batch size      |
| Service Agent 权限不足       | interrupt，因为系统能力受损                       |

---

## 13. 和 Quality Gate 的关系

Scheduler 必须触发调用前和调度过程中的 Quality Gate。

### 13.1 Gate 表

| Gate                       | 检查内容                                             | 触发时机              | 失败处理                            |
| -------------------------- | ------------------------------------------------ | ----------------- | ------------------------------- |
| Invocation Plan Gate       | Stage 是否有合法调用计划；required agent 是否存在。             | Stage 启动前         | repair plan / degrade / block   |
| Agent Eligibility Gate     | Agent 是否符合 Stage Template、Match Rule、Capability。 | 候选 Agent 生成后      | skip / substitute / block       |
| Permission Gate            | Agent 是否有权限参与当前调用。                               | 调用前               | block / degrade / human review  |
| Context Safety Gate        | Context View 是否越权、过期、污染。                         | Context Refresh 后 | repair context / block          |
| Context Budget Gate        | Context 是否超预算，是否保留关键证据。                          | Context Refresh 后 | trim / degrade / block          |
| Output Contract Gate       | Agent 是否可生成当前 Stage 需要的输出结构。                     | 调用前               | use fallback contract / block   |
| Dependency Gate            | 被依赖 Agent 是否已完成且输出已处理。                           | Batch 构建前         | wait / reorder                  |
| Concurrency Safety Gate    | 并发调用是否会导致共享 State 冲突。                            | Batch 构建前         | fallback serial                 |
| No-Free-Chat Gate          | 本次调用是否由 Stage / Turn / Event 合法触发。               | 每次调用前             | block                           |
| Starvation / Fairness Gate | Turn Mode 中是否长期未调用某 required Agent。              | 每轮调度时             | reorder                         |
| Completion Coverage Gate   | Stage 完成前 required agents 是否覆盖。                  | Stage 完成前         | additional invocation / degrade |
| Replay Consistency Gate    | Replay 中调度结果是否可复现。                               | Replay / Audit    | audit warning                   |

### 13.2 Gate 失败后的处理

```text
pass → 继续调用
repairable → 修复 Invocation Plan / Context / Policy 后重试一次
optional_failed → skip + trace
required_failed → degrade 或 interrupt
critical_failed → terminate stage / meeting
```

Repair Loop 必须受限：

```text
max_repair_attempts: 1 or 2
repair_target: scheduler_plan | context_view | permission_snapshot
```

不能无限修复，避免 Runtime 卡死。

---

## 14. 和 Trace / Replay / Audit 的关系

Scheduler 是 Replay 能否复现的关键模块。

### 14.1 需要记录的 Trace

| Trace 内容                | 说明                                                  |
| ----------------------- | --------------------------------------------------- |
| scheduler_request       | Controller 调用 Scheduler 的输入引用。                      |
| policy_refs             | 使用了哪些 Stage Template、Speaking Strategy、Turn Policy。 |
| candidate_agents        | 候选 Agent 列表。                                        |
| filtered_agents         | 被过滤 Agent 及原因。                                      |
| permission_result       | 权限判断结果。                                             |
| context_refresh_request | 上下文请求引用。                                            |
| quality_gate_result     | 调用前 Gate 结果。                                        |
| dependency_check        | 依赖检查结果。                                             |
| concurrency_decision    | 串行 / 并行 / 分组决策。                                     |
| final_invocation_batch  | 最终调度的 Agent 列表。                                     |
| emitted_events          | 发布的 Runtime Event。                                  |
| state_patch_proposals   | 生成的调度状态 Patch。                                      |
| degraded_reason         | 降级原因。                                               |
| controller_instruction  | 返回给 Controller 的指令。                                 |

### 14.2 Trace 粒度

推荐三层：

```text
Stage-level Scheduler Trace
Turn-level Scheduler Trace
Invocation-level Scheduler Trace
```

### 14.3 Replay 如何复现

Replay 时必须使用：

```text
相同 Stage Template 版本
相同 Agent Registry 快照
相同 Permission Snapshot
相同 Context Policy 版本
相同 Scheduler Policy 版本
相同 Event 输入序列
相同 State Snapshot 引用
```

Scheduler 不应该在 Replay 时重新做非确定性 Agent 选择，除非明确标记：

```text
replay_mode: approximate
```

### 14.4 Audit 检查什么

| Audit 项              | 检查目标                            |
| -------------------- | ------------------------------- |
| 是否调用了未授权 Agent       | 防止权限越界。                         |
| 是否跳过了 required Agent | 检查 Stage Output 是否应标记 degraded。 |
| 是否发生自由群聊式调用          | 调用必须有合法 invocation_reason。      |
| Context 是否越界         | Agent 是否拿到了不该看的信息。              |
| 并发是否安全               | 是否在 State Lock 未释放时并发调用。        |
| 调度是否可复现              | Replay 结果是否一致。                  |
| Gate 失败是否被忽略         | 检查 Controller 是否错误继续执行。         |

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_sched_00045"
  span_id: "span_invocation_scheduler_turn_02"
  parent_span_id: "span_stage_runtime_eval"
  module_name: "agent_invocation_scheduler"

  meeting_id: "meeting_2026_001"
  stage_id: "stage_evaluate_candidates"
  turn_id: "turn_02"

  input_refs:
    state_snapshot_ref: "state_snapshot_089"
    latest_event_ref: "event_agent_output_processed_344"
    stage_template_ref: "tmpl_stage_eval_v3"
    permission_snapshot_ref: "perm_snapshot_021"

  policy_refs:
    speaking_strategy_ref: "strategy_round_robin_required"
    turn_policy_ref: "turn_policy_max_3_or_consensus"
    scheduler_policy_ref: "scheduler_policy_v1"

  candidate_agents:
    - agent_id: "risk_reviewer"
      status: "eligible"
    - agent_id: "finance_reviewer"
      status: "eligible"
    - agent_id: "legal_reviewer"
      status: "filtered"
      reason: "already_called_in_turn"

  quality_gate_results:
    - gate: "PermissionGate"
      status: "passed"
    - gate: "ContextBudgetGate"
      status: "passed"

  decision:
    runtime_decision: "proceed"
    controller_instruction: "invoke_batch"
    batch_id: "batch_turn_02_003"
    mode: "parallel"
    reason: "required_agents_remaining_and_no_state_lock_conflict"

  output_refs:
    invocation_batch_ref: "batch_turn_02_003"
    emitted_event_refs:
      - "event_invocation_scheduled_455"
    state_patch_proposal_refs:
      - "patch_invocation_queue_update_778"

  degraded:
    status: false
    reasons: []

  created_at: "2026-06-29T14:30:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况                  | 检测方式                              | 处理方式                                                  | 是否中断 | 是否降级 | 是否写 Trace          | 是否用户可见            |
| --------------------- | --------------------------------- | ----------------------------------------------------- | ---- | ---- | ------------------ | ----------------- |
| 输入缺失                  | Schema Validation                 | block request，要求 Controller 补齐或终止 Stage               | 是    | 可选   | 是                  | Debug 可见          |
| 输出不合规                 | Scheduler Result Validation       | 不返回 invoke 指令，改为 block                                | 是    | 可选   | 是                  | 通常不可见             |
| Message 无法解析          | Event Service 未产生合法 Event         | Scheduler 不基于该 Message 调度；可请求 repair                  | 否    | 是    | 是                  | Stage partial 时可见 |
| Event 无法处理            | Event type 未注册                    | ignore / block / human review，取决于 criticality         | 可选   | 可选   | 是                  | 异常时可见             |
| Action 越权             | Permission Runtime                | 不调度产生该 Action 的后续 Agent；触发 block                      | 是    | 是    | 是                  | 可见摘要              |
| State Patch 冲突        | State Transaction / Lock Snapshot | 暂停队列或降级串行                                             | 否    | 可选   | 是                  | 通常不可见             |
| Context 超预算           | Context Budget Gate               | 裁剪、摘要、降级；required evidence 缺失则 block                  | 可选   | 是    | 是                  | partial 时可见       |
| Memory 写入失败           | Memory Commit Result              | 不阻断调度；标记 memory_degraded                              | 否    | 是    | 是                  | Final 可见          |
| Quality Gate 失败       | Gate Result                       | repair / skip / block / terminate                     | 可选   | 可选   | 是                  | 视严重性              |
| 并发冲突                  | Dependency / Lock Check           | 并发降级为串行                                               | 否    | 否    | 是                  | 不可见               |
| 权限不足                  | Permission Gate                   | optional skip；required block / degrade / human review | 可选   | 是    | 是                  | 可见摘要              |
| Trace 写入失败            | Trace Service Error               | critical trace 必须阻断；非关键可降级                            | 可选   | 是    | 尝试写 fallback trace | Debug 可见          |
| Runtime 超时            | Timeout Monitor                   | cancel batch、mark timeout、degrade Stage               | 是    | 是    | 是                  | 可见                |
| Agent 不可用             | Agent Registry / Health Check     | substitute / skip / degrade / terminate               | 可选   | 是    | 是                  | 可见摘要              |
| Invocation Gateway 拒绝 | Gateway Result                    | 标记 invocation_failed，重新调度或降级                          | 可选   | 是    | 是                  | 可见摘要              |
| Required Agent 重复调用   | Queue Dedup Check                 | 去重，保留首次合法调用                                           | 否    | 否    | 是                  | 不可见               |
| Stage 已完成仍调度          | Stage Completion Gate             | block invocation，返回 stage_complete                    | 否    | 否    | 是                  | 不可见               |

---

## 16. 数据结构设计

### 16.1 InvocationPolicy

```yaml
invocation_policy:
  # state-persisted / template-persisted
  policy_id: string
  # 策略 ID，用于 Trace 和 Replay。

  meeting_type: string
  # 该策略适用的会议类型。

  stage_id: string
  # 该策略绑定的 Stage。

  speaking_strategy: string
  # 发言 / 调用策略，例如 round_robin、all_required_once、dynamic_selector。

  invocation_mode: enum
  # serial | parallel | grouped | turn_based | event_driven。

  agent_match_rule_ref: string
  # 指向 Agent 选择规则，不直接内嵌复杂逻辑。

  required_agent_tags:
    - string
  # 必须覆盖的 Agent 标签。

  optional_agent_tags:
    - string
  # 可选 Agent 标签。

  max_turns: number
  # Turn Mode 最大轮数。

  stop_conditions:
    - string
  # 停止条件，例如 consensus_reached、all_required_called、quality_passed。

  concurrency:
    max_parallel: number
    allow_parallel_participants: boolean
    allow_parallel_service_agents: boolean
  # 并发策略。

  context:
    max_tokens_per_agent: number
    visibility_rule_ref: string
    require_context_refresh: boolean
  # Context 约束。

  quality_gates:
    - string
  # 调用前必须通过的 Gate。

  fallback_policy:
    on_optional_agent_failed: "skip"
    on_required_agent_failed: "degrade_or_interrupt"
    on_context_failed: "repair_once_then_block"
  # 降级策略。
```

---

### 16.2 InvocationPlan

```yaml
invocation_plan:
  # state-persisted
  plan_id: string
  # Stage 级调用计划 ID。

  meeting_id: string
  stage_id: string
  turn_scope: string
  # stage_only | per_turn | event_driven。

  policy_ref: string
  # InvocationPolicy 引用。

  candidate_agents:
    - agent_id: string
      agent_type: "participant | service"
      role_tag: string
      required: boolean
      capability_refs:
        - string
      status: "pending | eligible | filtered | unavailable"
  # 本 Stage 的候选 Agent 列表。

  dependency_graph:
    nodes:
      - agent_id: string
    edges:
      - from: string
        to: string
        reason: string
  # 调用依赖关系。

  expected_outputs:
    - agent_id: string
      output_contract_ref: string
  # 每个 Agent 预期输出契约。

  completion_coverage:
    required_agents_called: []
    required_capabilities_covered: []
    remaining_requirements: []
  # Stage 完成覆盖情况。

  created_by: "agent_invocation_scheduler"
  trace_ref: string
```

---

### 16.3 InvocationRequest

```yaml
invocation_request:
  # runtime-only + trace-only
  invocation_id: string
  # 单次 Agent 调用 ID。

  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string
  agent_type: "participant | service"

  invocation_reason: string
  # stage_start | turn_next | repair_needed | event_triggered | interrupt_resume。

  input_contract_ref: string
  output_contract_ref: string
  # 输入 / 输出协议约束。

  context_view_ref: string
  # Context Manager 生成的 Context View 引用。

  permission_snapshot_ref: string
  # 调用时权限快照。

  allowed_tools:
    - string
  # 本次调用允许工具，不等于 Agent 全部工具能力。

  visibility_scope:
    allowed_message_scopes:
      - string
    denied_scopes:
      - string
  # 本次调用可见性范围。

  runtime_limits:
    timeout_ms: number
    max_output_tokens: number
    max_repair_attempts: number
  # 运行限制。

  trace_context:
    trace_id: string
    span_id: string
    parent_span_id: string

  status: "scheduled | dispatched | completed | failed | skipped | blocked"
```

---

### 16.4 SchedulerDecision

```yaml
scheduler_decision:
  # trace-only + partial state-persisted
  decision_id: string
  request_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null

  runtime_decision: enum
  # proceed | skip | block | pause | reorder | degrade | terminate_stage | stage_complete。

  controller_instruction: enum
  # invoke_batch | invoke_single | wait | update_queue | complete_stage | terminate。

  reason_codes:
    - string
  # required_agents_remaining、permission_denied、context_budget_exceeded 等。

  selected_invocations:
    - invocation_id: string
      agent_id: string

  skipped_agents:
    - agent_id: string
      reason: string

  blocked_agents:
    - agent_id: string
      reason: string

  emitted_event_refs:
    - string

  state_patch_proposal_refs:
    - string

  quality_gate_result_refs:
    - string

  degraded:
    status: boolean
    level: "none | turn | stage | meeting"
    reasons:
      - string

  trace_ref: string
```

---

### 16.5 InvocationQueueState

```yaml
invocation_queue_state:
  # state-persisted
  queue_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null

  queue_status: "pending | running | paused | completed | degraded | failed"

  pending:
    - invocation_id: string

  running:
    - invocation_id: string

  completed:
    - invocation_id: string

  skipped:
    - invocation_id: string
      reason: string

  blocked:
    - invocation_id: string
      reason: string

  concurrency_locks:
    - lock_id: string
      scope: "stage_state | turn_state | agent_state | artifact"
      owner_invocation_id: string

  last_scheduler_decision_ref: string
  trace_refs:
    - string
```

---

## 17. API / Interface 设计

| API                                    | 输入                                                | 输出                    | 调用方                                    | 失败处理                                     |
| -------------------------------------- | ------------------------------------------------- | --------------------- | -------------------------------------- | ---------------------------------------- |
| `compile_stage_invocation_plan(...)`   | meeting_type、stage_template、agent_registry、policy | InvocationPlan        | Runtime Manifest Compiler / Controller | 返回 compile_error，Stage 启动失败或降级           |
| `resolve_next_invocation_batch(...)`   | stage_id、turn_id、state_snapshot、latest_event      | SchedulerDecision     | Controller / Turn Runtime              | 无可调用 Agent 时返回 stage_complete 或 degraded |
| `validate_invocation_eligibility(...)` | candidate_agent、stage_policy、permission_snapshot  | EligibilityResult     | Scheduler 内部 / Test                    | 不合规则 filtered / blocked                  |
| `request_agent_context_view(...)`      | invocation_request、context_policy、budget          | ContextRefreshRequest | Scheduler                              | Context 失败则 block / degrade              |
| `run_invocation_readiness_gates(...)`  | invocation_request、context_view、permission_result | GateResult            | Scheduler                              | repair / skip / block                    |
| `build_invocation_queue(...)`          | invocation_plan、turn_policy、dependency_graph      | InvocationQueueState  | Stage Runtime                          | 构建失败则 block Stage                        |
| `reorder_invocation_queue(...)`        | queue_state、latest_event、lock_snapshot            | ReorderedQueue        | Controller / Scheduler                 | 冲突时 fallback serial                      |
| `mark_invocation_status(...)`          | invocation_id、status、reason                       | StatePatchProposal    | Gateway / Controller / Scheduler       | Patch 失败则 pause queue                    |
| `handle_invocation_interrupt(...)`     | interrupt_event、queue_state、runtime_policy        | SchedulerDecision     | Event Handling Policy                  | pause / cancel / terminate               |
| `audit_invocation_trace(...)`          | trace_refs、expected_policy                        | SchedulerAuditResult  | Trace Replay Audit                     | 输出 audit warning / violation             |
| `replay_scheduler_decision(...)`       | trace_record、state_snapshot、policy_snapshot       | ReplayResult          | Replay Engine                          | 不一致则标记 non_deterministic                 |
| `emit_invocation_runtime_event(...)`   | decision、payload                                  | EventRef              | Scheduler                              | Event 写入失败时 block critical path          |

---

## 18. 与不同会议类型的适配

Scheduler 不为每类会议重写逻辑，而是通过以下配置适配：

```text
Meeting Type Template
Stage Template
Invocation Policy
Speaking Strategy
Agent Match Rule
Turn Policy
Output Contract
Context Visibility Rule
Quality Gate Profile
```

| 会议类型   | 该模块的作用                                   | 特殊规则                                       | 输出影响                          |
| ------ | ---------------------------------------- | ------------------------------------------ | ----------------------------- |
| 创意推进   | 调度发散型 Agent、收敛型 Agent、整理型 Service Agent。 | 前期允许更多并发，后期必须调度收敛 Agent。                   | 影响候选创意覆盖度、Stage Output 的候选列表。 |
| 方案评审   | 确保各评审维度 Agent 被调用，例如技术、成本、风险、用户价值。       | required capability 必须覆盖全部评审维度。            | 影响评审矩阵完整性和 partial 标记。        |
| 红队挑战会议 | 优先调度攻击 / 挑战 Agent，再调度防御 / 修复 Agent。      | Red Team 与 Blue Team 可分阶段调用，防止互相提前看到私有策略。  | 影响风险、漏洞、反驳链路。                 |
| 剧情推演   | 调度世界状态、角色行为、时间推进等 Agent。                 | 必须遵守角色认知边界和时间线可见性。                         | 影响剧情连续性和角色行为可信度。              |
| 决策会议   | 调度候选方案评估、风险分析、共识收敛 Agent。                | required agents 覆盖所有决策标准；最后必须调度决策收敛 Agent。 | 影响最终决策的证据完整性。                 |
| 历史人物扮演 | 按历史角色、时代认知、场景规则调度。                       | 严格禁止未来知识越界；Context Safety Gate 更严格。        | 影响角色可信度和历史一致性。                |
| 沙盒推演   | 调度环境变化、Actor 行动、规则裁判、状态更新 Service Agent。 | 状态写入必须串行，避免并发污染世界状态。                       | 影响世界状态演化和事件链。                 |
| 头脑风暴   | 调度多样化发散 Agent，避免同质化重复调用。                 | Fairness Gate / Diversity Gate 权重更高。       | 影响创意数量、多样性和去重质量。              |
| 小说人物模拟 | 调度角色 Agent、认知边界监督、剧情一致性监督。               | 每个角色只能看到其私有关键信息和当前章节前的信息。                  | 影响人物行为可信度和后续剧情输出。             |
| 宣发方案评价 | 调度品牌、用户、渠道、创意、合规、竞品评估 Agent。             | 合规和品牌一致性 Agent 通常 required。                | 影响宣传方案评分、风险提示、优化建议。           |

最依赖 Scheduler 的会议类型：

```text
红队挑战会议
剧情推演
小说人物模拟
沙盒推演
决策会议
```

原因是这些会议高度依赖：

```text
调用顺序
认知隔离
权限边界
状态一致性
多轮推进
```

---

## 19. 运行示例

## 19.1 正常路径：决策会议中的方案评估 Stage

### 输入

```yaml
meeting_type: "decision_meeting"
stage_id: "stage_evaluate_candidates"
turn_id: "turn_01"
invocation_reason: "stage_start"
stage_goal: "对三个候选方案进行多维评估"
required_capabilities:
  - "cost_evaluation"
  - "risk_evaluation"
  - "user_value_evaluation"
  - "technical_feasibility"
```

### 当前 Stage

```text
Stage：候选方案评估
模式：Turn Mode
策略：每个 required capability 至少调用一个 Agent
停止条件：所有维度完成 + 评估矩阵可生成
```

### 触发该模块的原因

```text
Stage 启动，Controller 需要知道第一轮应该调用哪些 Agent。
```

### 模块处理过程

```text
1. 读取 Stage Template
2. 匹配具备 cost / risk / user_value / technical capability 的 Agent
3. 检查权限和上下文可见性
4. 请求 Context Manager 为每个 Agent 生成裁剪后的候选方案 Context View
5. 通过 Invocation Readiness Gate
6. 检查并发安全：这些 Agent 只读候选方案，不写 State，可并发
7. 生成 parallel invocation batch
```

### 输出对象

```yaml
scheduler_result:
  runtime_decision: "proceed"
  controller_instruction: "invoke_batch"
  invocation_batch:
    mode: "parallel"
    invocations:
      - agent_id: "cost_reviewer"
        invocation_reason: "evaluate_cost"
      - agent_id: "risk_reviewer"
        invocation_reason: "evaluate_risk"
      - agent_id: "user_value_reviewer"
        invocation_reason: "evaluate_user_value"
      - agent_id: "tech_reviewer"
        invocation_reason: "evaluate_technical_feasibility"
  emitted_events:
    - "invocation_scheduled"
  state_patch_proposals:
    - "update_turn_invocation_queue"
```

### 对 Controller 的影响

```text
Controller 调用 Agent Invocation Gateway 并发执行 4 个 Agent。
```

### 对 State / Memory / Trace 的影响

| 对象     | 影响                                         |
| ------ | ------------------------------------------ |
| State  | 只提交 invocation_queue 状态，不提交评估结论。           |
| Memory | 不写长期 Memory。                               |
| Trace  | 记录四个 Agent 被调用的原因、权限检查、Context 请求、Gate 结果。 |

### 最终结果

```text
四个 Agent 的输出进入 Output Normalizer。
Normalizer 生成 Message。
Message-to-Event 生成 evaluation_submitted 事件。
Action Pipeline 后续生成评估矩阵相关 Action Proposal。
Scheduler 等待这些事件处理完成后决定是否进入下一 Turn 或完成 Stage。
```

---

## 19.2 异常 / 冲突 / 降级路径：小说人物模拟中的认知越界

### 输入

```yaml
meeting_type: "novel_character_simulation"
stage_id: "stage_character_next_action"
turn_id: "turn_02"
agent_id: "character_agent_caocao"
invocation_reason: "turn_next"
latest_event:
  event_type: "character_action_requested"
  payload:
    character: "曹操"
    scene_chapter: "chapter_020"
```

### 当前 Stage

```text
Stage：角色下一步行为推演
规则：角色 Agent 只能看到 chapter_020 之前自己知道的信息。
```

### 触发该模块的原因

```text
上一轮世界状态事件要求曹操 Agent 给出下一步行为。
```

### 模块处理过程

```text
1. Scheduler 匹配曹操 Agent。
2. Permission Runtime 检查通过：该 Agent 属于当前 Stage。
3. Scheduler 请求 Context Refresh。
4. Context Manager 返回 Context View，但 Context Safety Gate 发现其中包含 chapter_025 的未来事件摘要。
5. Gate 失败，判定为 historical_boundary_violation。
6. Scheduler 不允许进入 Invocation Gateway。
7. 发起 context_repair_request。
8. 修复后仍缺少必要证据，Scheduler 决定降级调用：只使用 chapter_020 之前的角色快照和当前场景。
```

### 输出对象

```yaml
scheduler_result:
  runtime_decision: "degrade"
  controller_instruction: "invoke_single"
  degraded:
    status: true
    level: "turn"
    reasons:
      - "context_view_removed_future_knowledge"
      - "required_evidence_partial"
  invocation_batch:
    mode: "serial"
    invocations:
      - agent_id: "character_agent_caocao"
        context_refresh_request_ref: "ctx_req_repaired_002"
        invocation_reason: "character_next_action_with_limited_context"
  emitted_events:
    - event_type: "context_repair_requested"
    - event_type: "invocation_degraded"
  state_patch_proposals:
    - patch_type: "mark_turn_invocation_degraded"
```

### 对 Controller 的影响

```text
Controller 仍然调用曹操 Agent，但在 degraded context 下调用。
该 Turn Output 必须携带 partial/degraded 标记。
```

### 对 State / Memory / Trace 的影响

| 对象     | 影响                                            |
| ------ | --------------------------------------------- |
| State  | Turn State 记录本次调用为 degraded。                  |
| Memory | 不写长期 Memory；最终是否写由 Memory Commit Pipeline 判断。 |
| Trace  | 记录越界 Context 被发现、修复、降级调用全过程。                  |

### 最终结果

```text
系统没有让曹操 Agent 看到未来剧情。
Stage 可以继续，但最终输出必须说明该角色行为推演基于受限上下文。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Stage 启动时生成 Invocation Plan
2. 支持串行和简单并发两种调用模式
3. 支持 required / optional Agent
4. 支持 Agent Match Rule
5. Agent 调用前做权限检查
6. Agent 调用前请求 Context Refresh
7. Agent 调用前做基础 Quality Gate
8. 生成 Invocation Request 给 Gateway
9. 维护 Invocation Queue 状态
10. 记录 Trace
11. 支持 skip / block / degrade 三种失败处理
12. 防止未在 Stage Template 中的 Agent 被调用
```

### 20.2 MVP 可以不做

```text
1. 复杂动态发言选择器
2. 多分支 Timeline 调度
3. 高级公平性调度
4. 自适应并发优化
5. 复杂 Repair Loop
6. 调度可视化 UI
7. 完整 Replay Engine
8. 分布式调度
9. 长期 Memory Commit 优化
10. Artifact 级依赖图
```

### 20.3 MVP 数据结构

```yaml
mvp_invocation_request:
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string
  invocation_reason: string
  context_view_ref: string
  output_contract_ref: string
  timeout_ms: number

mvp_invocation_queue:
  queue_id: string
  stage_id: string
  pending_agent_ids:
    - string
  completed_agent_ids:
    - string
  skipped_agent_ids:
    - string
  status: "pending | running | completed | degraded | failed"

mvp_scheduler_result:
  decision: "invoke | skip | block | complete_stage | degrade"
  agent_ids:
    - string
  reason: string
  trace_ref: string
```

### 20.4 MVP Runtime 流程

```text
Stage Start
→ Scheduler 读取 Stage Template
→ 匹配 required / optional Agent
→ 生成 Queue
→ 对下一个 Agent 做 Permission Check
→ 请求 Context View
→ Gate 通过
→ 返回 Invocation Request
→ Controller 调用 Gateway
→ Agent Output 完成并进入 Output Pipeline
→ Controller 再次调用 Scheduler
→ Queue 完成后返回 complete_stage
```

### 20.5 MVP 验收标准

| 验收项          | 标准                                             |
| ------------ | ---------------------------------------------- |
| Stage-driven | 所有 Agent 调用都必须来自 Stage Template / Turn Policy。 |
| 不自由群聊        | Agent 不能因为上一条自然语言消息自动接话。                       |
| 权限受控         | 未授权 Agent 不会进入 Gateway。                        |
| Context 受控   | 每次调用前都有 Context View ref。                      |
| State 不直写    | Scheduler 只生成 Patch Proposal，不直接修改 State。      |
| Trace 可用     | 每次调用都有 invocation_reason 和 trace_ref。          |
| 降级可见         | required Agent 缺失时 Stage 标记 partial/degraded。  |
| 可测试          | 能用固定 Stage Template 测出确定性调用顺序。                 |

---

## 21. 完整版扩展方向

| 扩展方向                      | 说明                                                                        |
| ------------------------- | ------------------------------------------------------------------------- |
| 并发                        | 支持基于 State Lock、Agent 类型、工具使用、预算的安全并发。                                    |
| 分支 Timeline               | 在剧情推演、沙盒推演中支持不同分支调度队列。                                                    |
| 多候选方案                     | 对多个候选方案分别调度评估 Agent，并合并结果。                                                |
| 回滚                        | Invocation Queue 状态支持事务回滚和重新调度。                                           |
| 权限系统                      | 与细粒度 Tool Permission、Memory Permission、Artifact Permission 集成。            |
| 可视化调试                     | 展示为什么某 Agent 被调用、跳过、阻塞、重排。                                                |
| Replay                    | 支持 deterministic replay 和 approximate replay。                             |
| 审计                        | 自动检查自由群聊、越权调用、required agent 缺失。                                          |
| 质量门禁                      | 支持更多 Gate，例如 Diversity Gate、Evidence Coverage Gate、Role Consistency Gate。 |
| Memory Commit             | 调度失败、降级、重要决策可进入 Memory Commit Pipeline。                                   |
| Trace 压缩                  | 长会议中压缩 Invocation Trace，只保留关键决策摘要和引用。                                     |
| Artifact 管理               | 调用前检查 Agent 是否可读取某 Artifact / Object。                                     |
| Runtime Patch             | 支持运行中调整 Stage Invocation Policy。                                          |
| Impact Analysis           | 调用某 Agent 前预测其对后续 State / Output 的影响。                                     |
| Dynamic Speaking Selector | 接入 Service Agent 动态选择下一位发言者，但必须经过 Scheduler Gate。                         |
| Priority Scheduling       | 支持高优先级事件插队，例如安全风险、用户中断。                                                   |
| Backpressure              | 支持模型调用限流、成本预算、超时保护。                                                       |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐定位：

```text
Runtime Component + Policy Service + Invocation Queue Manager
```

不推荐做成普通 Agent。

原因：

```text
1. 它必须确定性强
2. 它需要参与 Replay
3. 它需要执行权限和队列判断
4. 它不能被自然语言输出污染
5. 它是 Runtime Kernel 的核心调度组件
```

### 22.2 是否需要独立服务

MVP 阶段：

```text
不需要独立服务
作为 Runtime Kernel 内部模块即可
```

完整版：

```text
可以独立为 Scheduler Service
尤其在分布式并发、多 Meeting 并行、可视化调度场景下
```

### 22.3 是否需要持久化

需要持久化：

```text
InvocationPlan
InvocationQueueState
SchedulerDecision 摘要
InvocationStatus
TraceRecord
```

不需要持久化：

```text
临时候选排序
中间过滤列表
一次性 Gate 输入全文
```

### 22.4 是否需要缓存

需要轻量缓存：

```text
compiled_stage_invocation_plan
agent_capability_snapshot
permission_snapshot
context_budget_profile
```

缓存必须带版本号：

```text
stage_template_version
agent_registry_version
permission_policy_version
scheduler_policy_version
```

### 22.5 是否需要事件驱动

需要。

Scheduler 应订阅：

```text
stage_started
turn_started
agent_output_processed
state_patch_committed
quality_gate_failed
interrupt_received
runtime_timeout
```

Scheduler 应发布：

```text
invocation_planned
invocation_scheduled
invocation_started
invocation_skipped
invocation_blocked
invocation_reordered
invocation_degraded
invocation_queue_completed
```

### 22.6 是否需要事务

Scheduler 自身不提交业务事务，但调度状态更新必须进入 State Transaction：

```text
Invocation Queue Update
Invocation Status Update
Stage Invocation Coverage Update
Turn Degraded Marker
```

### 22.7 是否需要异步执行

MVP：

```text
可以同步执行调度决策
```

完整版：

```text
Agent 调用异步
Scheduler 决策可同步
Queue 消费异步
Event 处理异步
```

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
Fake Agent Registry
Fake Permission Runtime
Fake Context Manager
Fake Quality Gate Arbiter
Fake Event Service
Fake State Patch Pipeline
Fake Trace Writer
```

### 22.9 推荐工程结构

```text
/modules/agent-invocation-scheduler/
  index.ts
  types.ts
  runtime.ts
  scheduler.ts
  planner.ts
  queue.ts
  policy.ts
  eligibility.ts
  dependency.ts
  permission-adapter.ts
  context-adapter.ts
  quality-adapter.ts
  event-emitter.ts
  state-patch-builder.ts
  trace.ts
  replay.ts
  audit.ts
  errors.ts
  tests/
    compile-stage-plan.test.ts
    resolve-next-batch.test.ts
    permission-block.test.ts
    context-budget-degrade.test.ts
    no-free-chat-gate.test.ts
    replay-consistency.test.ts
```

### 22.10 推荐模块拆分

| 文件                       | 说明                        |
| ------------------------ | ------------------------- |
| `planner.ts`             | Stage Invocation Plan 编译。 |
| `scheduler.ts`           | 主调度决策。                    |
| `queue.ts`               | Invocation Queue 状态管理。    |
| `policy.ts`              | 策略加载和 fallback。           |
| `eligibility.ts`         | Agent 候选筛选。               |
| `dependency.ts`          | 依赖图与并发安全。                 |
| `permission-adapter.ts`  | 对接 Permission Runtime。    |
| `context-adapter.ts`     | 对接 Context Manager。       |
| `quality-adapter.ts`     | 对接 Quality Gate Arbiter。  |
| `state-patch-builder.ts` | 生成调度状态 Patch Proposal。    |
| `trace.ts`               | Trace 记录。                 |
| `replay.ts`              | Replay 支持。                |
| `audit.ts`               | 调度审计。                     |

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                           |
| ----------------------------------------- | ---- | ---------------------------------------------------------------------------- |
| Stage-driven                              | 是    | 所有 Agent 调用必须来源于 Stage Template、Turn Policy、Event Trigger，不允许自由接话。           |
| Controller 轻量调度                           | 是    | Controller 只调用 Scheduler 并解释结果，不硬编码复杂调度规则。                                   |
| Service / Participant 分离                  | 是    | Scheduler 是 Runtime Component，不是 Participant Agent；可调度 Service Agent，但不混淆职责。 |
| Agent Output 不直写 State                    | 是    | Scheduler 不解析自然语言输出，不允许输出直写 State。                                           |
| Message / Event / Action / State Patch 分层 | 是    | Scheduler 读取结构化 Message / Event / Action 状态，只生成调度类 Event 和 Patch Proposal。   |
| Context 动态刷新且不污染                          | 是    | 每次 Invocation 前必须请求 Context View，并经过 Visibility / Budget / Safety Gate。      |
| Permission / Capability 受控                | 是    | 调用前检查 Agent Capability、Stage 权限、Context Visibility、Runtime Capability。       |
| Quality Gate 过程化                          | 是    | 调用前、Batch 构建前、Stage 完成前都有 Gate。                                              |
| Trace / Replay 可用                         | 是    | 每次调度记录输入引用、策略版本、候选 Agent、过滤原因、决策原因。                                          |
| Memory Commit 受控                          | 是    | Scheduler 不直接写 Memory，只在必要时发起 Memory Commit Request。                         |
| 可降级、可中断、可回滚                               | 是    | 支持 skip、block、pause、degrade、terminate；状态更新进入事务，可 rollback。                   |
| 可工程落地                                     | 是    | 提供了 API、数据结构、模块目录、MVP 范围、测试桩和验收标准。                                           |

---

# 总结

Agent Invocation Scheduler 的核心价值不是“让多个 Agent 轮流说话”，而是把：

```text
Stage 目标
Turn 策略
Agent 能力
权限边界
上下文视图
质量门禁
并发约束
Trace / Replay
```

统一编译成可执行、可解释、可审计的 Agent 调用计划。

它是防止 Multi-Agent Meeting System 退化成自由群聊的关键模块之一，也是连接 Stage Runtime 与 Agent Invocation Gateway 的核心桥梁。
