下面这份文档基于你附件中已确定的核心约束：系统是 Stage-driven Runtime，Controller 不自由新增/删除/跳转 Stage，Turn 是 Stage 的一种运行模式，最后一个 Stage Output 形成 Final Result；同时，Stage 配置需要包含输入、输出、完成、降级、监督、可见性、Memory Commit 等契约。  你当前补充的约束也明确要求 Agent Output 必须经过 Output Protocol、Message、Event、Action、State Patch、Validation、Commit，且 State 只能通过受控 Pipeline 修改。

# 170_Runtime执行主循环设计 模块设计文档

---

## 1. 模块一句话定义

```text
Runtime 执行主循环是 Multi-Agent Meeting Runtime 的确定性执行内核，它负责按 Runtime Manifest / Stage Plan 驱动 Meeting → Stage → Turn / Agent Invocation → Message / Event / Action → State Patch → Memory / Output 的完整生命周期，确保多 Agent 系统不会退化成自由群聊，而是以可控、可追踪、可回放、可降级的方式运行。
```

命名修正建议：

```text
170_Runtime执行主循环设计
```

更准确的工程命名可以是：

```text
Runtime Execution Main Loop
或
Runtime Kernel Main Loop
```

它不是一个 Agent，也不是 Controller 本身，而是 Runtime Kernel 中的主执行循环。Controller 是调度决策者，Runtime 主循环是把这些决策、协议、Gate、状态事务和 Trace 串起来的执行骨架。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题                          | 表现                                | 后果                                |
| --------------------------- | --------------------------------- | --------------------------------- |
| 流程控制问题                      | Controller、Stage、Agent 调用散落在不同模块里 | Meeting 可能变成 Agent 自由对话           |
| Agent 输出不可控                 | Agent 自然语言输出直接被下游消费               | 无法保证格式、证据、权限和状态安全                 |
| State 污染问题                  | Agent / Message / Event 直接写 State | 状态不可审计、不可回滚、不可复现                  |
| Message / Event / Action 混乱 | 语义通信、运行时事实、操作意图混为一层               | 路由、触发、权限、写入逻辑无法分离                 |
| Context 污染问题                | Agent 每次拿到全量历史                    | 角色越界、历史越界、权限越界、信息泄露               |
| Trace / Replay 不可用          | 没有统一 Tick、Decision、Event、Patch 记录 | 无法调试、审计、复盘和重放                     |
| 质量门禁缺失                      | Gate 只在最终输出时做                     | 错误会在早期 Stage 扩散到后续 State / Memory |
| 工程扩展困难                      | 每个 Meeting Type 自己实现执行流程          | 新增会议类型需要重写 Runtime                |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Runtime 主循环的解决方式                                                      |
| ---------------------- | --------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 所有 Agent Output 必须进入 Normalizer / Message / Event / Action / Patch 链路 |
| Agent 自主性 vs 系统可控性     | Agent 只在 Stage / Turn / Invocation Plan 中被调用，不能主动驱动主流程                |
| 流程灵活性 vs 状态一致性         | 流程可配置，但执行顺序、状态写入、事务提交由主循环统一控制                                         |
| 上下文充分性 vs 认知隔离         | 每次 Invocation 前强制 Context Refresh 和 Visibility / Budget 裁剪            |
| 并发执行 vs 事务安全           | 并发只发生在可并发 Agent Invocation 层，状态提交仍通过串行事务或乐观锁                          |
| 质量判断 vs Controller 轻量化 | Controller 不内置判断，主循环在关键节点调用 Quality Gate Arbiter / Service Agent      |
| Event 驱动 vs Stage 驱动   | Event 可以触发 interrupt / repair / degrade，但不能绕过 Stage Contract          |
| 可扩展性 vs 可回放性           | 扩展通过 Policy / Template / Contract 注入，执行以 Tick + Trace 固化              |

---

## 3. 模块在系统中的位置

该模块属于：

```text
Runtime Kernel 层
+ Controller 协作层
+ Stage Runtime 编排层
+ Protocol Pipeline 编排层
+ State Transaction 编排层
+ Trace / Audit 编排层
```

它不是：

```text
- 不是 Participant Agent
- 不是 Service Agent
- 不是单独的 Quality Gate
- 不是 State Management Agent
- 不是 Message System
- 不是 Event Service
- 不是 Output Generator
```

它是这些模块的执行骨架。

| 对象                               | 关系                                                            |
| -------------------------------- | ------------------------------------------------------------- |
| Meeting Controller               | 强协作。Controller 给出调度意图，主循环负责按协议执行、推进 Tick、落 Trace              |
| Runtime Kernel                   | 所属层。主循环是 Runtime Kernel 的核心执行机制                               |
| Stage Runtime                    | 强依赖。主循环按 Stage Contract 启动、执行、完成、降级或中断 Stage                  |
| Turn Runtime                     | 强依赖。Turn Mode 由主循环多次执行 Normal Stage Execution Plan 并收敛        |
| Agent Invocation Gateway         | 强依赖。主循环只通过 Gateway 调 Agent，不直接调用模型                            |
| Agent Output Normalizer          | 强依赖。Agent Output 后必须归一化，不能直接进入 State                          |
| Message System                   | 强依赖。主循环将 Normalized Output 转成 Message 并交给 Message System      |
| Event Service                    | 强依赖。Message、Runtime 状态变化、异常、Gate 结果都会生成 Event                 |
| Action Pipeline                  | 强依赖。Event-to-Action、Action Validation、Action-to-Patch 都由主循环编排 |
| State Management Agent           | 强依赖。主循环不直接写 State，只提交 State Patch Proposal                    |
| Memory System                    | 中强依赖。Stage / Final 完成后触发 Memory Commit Request                |
| Context Manager                  | 强依赖。每次 Stage / Turn / Agent 调用前刷新 Context View                |
| Quality Gate Arbiter             | 强依赖。主循环在 Stage、Turn、Output、Patch 前后触发 Gate                    |
| Trace Replay Audit               | 强依赖。每个 Tick、Decision、Event、Patch、Gate 都进入 Trace               |
| Permission Runtime               | 强依赖。Action、Patch、Context、Invocation 都需要权限检查                   |
| Artifact Store / Object Registry | 中依赖。主循环只登记 Artifact 引用，不直接管理 Artifact 内容                      |

---

## 4. 模块核心职责

| 职责                      | 说明                                                      | 输入                                        | 输出                       | 触发时机                             | 下游影响                                |
| ----------------------- | ------------------------------------------------------- | ----------------------------------------- | ------------------------ | -------------------------------- | ----------------------------------- |
| 初始化 Runtime Session     | 创建一次 Meeting 的运行会话、加载 Manifest、建立 Stage Cursor          | meeting_id, runtime_manifest              | runtime_session          | Meeting 启动时                      | Controller 开始执行                     |
| 推进 Runtime Tick         | 每次循环生成一个确定性 Tick，记录输入、决策、输出                             | runtime_session, current_state            | runtime_tick_record      | 每个执行动作前                          | Trace / Replay                      |
| Stage 启动控制              | 校验 Stage Contract、输入、权限、Gate 前置条件                       | stage_id, state, stage_contract           | stage_start_decision     | Stage 启动前                        | 允许、阻断、降级或等待                         |
| Turn Mode 执行            | 在 Turn Policy 下多次执行 Normal Stage Plan，并生成 Turn Output   | turn_policy, stage_context                | turn_outputs             | Turn Stage 内                     | 收敛为 Stage Output                    |
| Agent Invocation 编排     | 调用 Context Manager、Permission、Gateway，生成 Agent 调用请求     | agent_id, invocation_reason, context_rule | agent_invocation_request | Agent 调用前                        | Agent 输出产生                          |
| Agent Output 接收         | 接收输出并交给 Normalizer，不允许直接写 State                         | latest_agent_output                       | normalized_output        | Agent 输出后                        | Message 生成                          |
| Message / Event 驱动      | 将 Message 交给 Message System，并触发 Message-to-Event        | message, routing_rule                     | events                   | Message 生成后                      | Event Queue 更新                      |
| Event Queue 消费          | 按优先级处理 Runtime Event、Domain Event、Interrupt Event       | event_queue                               | event_handling_result    | 每个 Tick 结束 / 队列非空                | Action / Interrupt / Repair         |
| Action Pipeline 编排      | 将 Event 转为 Action Proposal，并做权限、能力、合法性检查                | event, policy, permission_snapshot        | action_proposal          | Event 处理时                        | Patch Pipeline                      |
| State Patch Pipeline 编排 | 将 Action 转 Patch，提交给 State Management Agent 事务处理        | action_proposal, state_snapshot           | commit_result            | Action 通过后                       | State / Memory / Context            |
| Context Refresh 触发      | State 或 Stage / Turn 变化后刷新 Context View                 | state_diff, visibility_rule               | context_refresh_request  | Patch Commit 后 / Agent 前         | 防止上下文污染                             |
| Quality Gate 调度         | 在关键节点调用 Gate Arbiter 或 Supervisor Service Agent         | output, patch, message, stage_result      | gate_result              | Stage / Turn / Output / Patch 前后 | pass / repair / degrade / no-go     |
| Stage Output 生成编排       | 收集 Stage Result，调用 Output Contract / Output Synthesizer | stage_results, output_contract            | stage_output             | Stage 完成前                        | Stage State / Final                 |
| Memory Commit 编排        | 根据 Memory Commit Rule 生成 Memory Commit Request          | stage_output, final_output                | memory_commit_request    | Stage / Final 完成后                | Memory 更新                           |
| Interrupt 处理            | 处理用户干预、系统异常、权限风险、质量失败                                   | interrupt_event                           | interrupt_decision       | 任意 Tick                          | pause / resume / terminate / repair |
| Trace / Audit 记录        | 记录所有关键输入、输出、决策、失败、降级原因                                  | runtime_tick                              | trace_record             | 每个 Tick                          | Replay / Debug / Audit              |
| 终止判断                    | 判断 Meeting 是否完成、失败、降级完成或中断终止                            | stage_cursor, final_stage_status          | runtime_finish_decision  | Stage 完成后                        | Final Output / Status               |

---

## 5. 模块不负责什么

| 不负责事项              | 应由谁负责                                              | 原因                         |
| ------------------ | -------------------------------------------------- | -------------------------- |
| 不负责设计 Meeting Type | Meeting Type Template / Manifest Compiler          | 主循环只执行已编译 Manifest         |
| 不负责自由规划 Stage      | Stage Planner / Meeting Type Template              | 防止 Controller 和主循环变成自由规划器  |
| 不负责直接判断内容质量        | Quality Gate Arbiter / Supervisor Service Agent    | 保持 Controller 和 Runtime 轻量 |
| 不负责直接修改 State      | State Management Agent / State Transaction Service | 保证 patch-only 和可回滚         |
| 不负责直接写 Memory      | Memory System                                      | Memory Commit 需要独立策略       |
| 不负责直接调用模型          | Agent Invocation Gateway                           | 统一模型、工具、超时、权限和 Trace       |
| 不负责 Agent Persona  | Agent Registry / Agent Profile                     | 主循环只使用 Agent 引用            |
| 不负责 Message 底层存储   | Message System                                     | 分离通信对象和执行控制                |
| 不负责 Event 规则解释全部逻辑 | Event Service / Policy Engine                      | 主循环只编排消费                   |
| 不负责 Artifact 内容管理  | Artifact Store                                     | 主循环只登记引用                   |
| 不负责 UI 展示          | UI / Debug Console                                 | 主循环只提供 Trace / Status 数据   |

不能让 Runtime 主循环承担所有判断，否则它会变成超级 Controller，导致：

```text
- Controller 轻量化失败
- Policy 无法配置化
- Quality Gate 无法独立测试
- State Pipeline 被绕过
- Runtime 难以 Replay
```

---

## 6. 核心概念与数据对象

| 概念                      | 定义                   | 作用                                       | 生命周期                 | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ----------------------- | -------------------- | ---------------------------------------- | -------------------- | --------: | ---------: | ---------: | -----: |
| Runtime Session         | 一次 Meeting 的运行时会话    | 管理主循环状态                                  | Meeting 生命周期         |         是 |          否 |          是 |      否 |
| Runtime Manifest        | 编译后的可执行会议蓝图          | 主循环执行依据                                  | Meeting 生命周期         |      是，引用 |          否 |          是 |  管理端可见 |
| Runtime Tick            | 主循环一次执行步             | Replay 最小单位                              | 单次循环                 |      可选摘要 |          否 |          是 |      否 |
| Stage Cursor            | 当前 Stage 指针          | 控制 Stage 顺序                              | Meeting 生命周期         |         是 |          否 |          是 |     部分 |
| Turn Cursor             | 当前 Turn 指针           | 控制 Turn Mode 轮次                          | Stage 生命周期           |         是 |       可选摘要 |          是 |     部分 |
| Invocation Frame        | 一次 Agent 调用上下文       | 封装 Agent 输入、权限、Context                   | Agent 调用期间           |        可选 |          否 |          是 |      否 |
| Runtime Decision        | 主循环对下一步的执行决策         | 指示 continue / pause / repair / terminate | 单 Tick               |      是，摘要 |          否 |          是 |     部分 |
| Controller Instruction  | 返回给 Controller 的执行指令 | Controller 调度依据                          | 单 Tick               |        可选 |          否 |          是 |      否 |
| Event Queue Snapshot    | Event 队列快照           | 回放事件处理顺序                                 | 单 Tick / 持久快照        |        可选 |          否 |          是 |      否 |
| Action Proposal         | 对系统产生影响的操作意图         | 进入 Action Pipeline                       | 单次处理                 |         否 |          否 |          是 |      否 |
| State Patch Proposal    | 结构化状态修改提案            | 进入 State Transaction                     | 单次处理                 |      提交后是 |          否 |          是 |      否 |
| Commit Result           | State 事务提交结果         | 判断 Context / Memory 是否刷新                 | 单次处理                 |         是 |       可选摘要 |          是 |      否 |
| Context Refresh Request | 上下文刷新请求              | 触发 Context Manager                       | 单次处理                 |        可选 |          否 |          是 |      否 |
| Gate Request            | 质量门禁请求               | 触发 Gate Arbiter                          | 单次处理                 |        可选 |          否 |          是 |      否 |
| Degradation Record      | 降级记录                 | 标记 partial / degraded                    | Meeting / Stage 生命周期 |         是 |        视情况 |          是 |   是，摘要 |
| Runtime Checkpoint      | 可恢复快照                | 支持 rollback / replay                     | Checkpoint 生命周期      |         是 |          否 |          是 |      否 |
| Finalization Frame      | Final Output 前的运行帧   | 聚合输出、Memory、Trace                        | Meeting 结束前          |         是 |          是 |          是 |     部分 |

对象层级：

```text
Runtime Session
  ├── Runtime Manifest Ref
  ├── Stage Cursor
  ├── Turn Cursor
  ├── Runtime Tick List
  ├── Event Queue Snapshot
  ├── Active Invocation Frame
  ├── Pending Action Proposal List
  ├── Pending State Patch Proposal List
  ├── Commit Result List
  ├── Gate Result List
  ├── Degradation Record List
  └── Trace Context
```

---

## 7. 输入与输出设计

### 7.1 输入

Runtime 主循环接收的输入不是单一对象，而是一组运行时快照和触发信号。

| 输入                   | 说明                                      | 来源                        |
| -------------------- | --------------------------------------- | ------------------------- |
| meeting_id           | 当前 Meeting 实例 ID                        | Meeting Instance Store    |
| meeting_type         | 当前会议类型                                  | Meeting Type Template     |
| runtime_manifest     | 编译后的执行蓝图                                | Runtime Manifest Compiler |
| stage_id             | 当前 Stage ID                             | Stage Cursor              |
| turn_id              | 当前 Turn ID                              | Turn Cursor               |
| agent_id             | 当前待调用 Agent                             | Agent Scheduler           |
| invocation_reason    | 调用原因，例如 stage_execution / repair / gate | Controller / Scheduler    |
| current_state        | 当前状态快照                                  | State Snapshot Reader     |
| current_context_view | 当前上下文视图                                 | Context Manager           |
| latest_agent_output  | 最新 Agent 原始输出                           | Agent Invocation Gateway  |
| latest_message       | 最新 Message                              | Message System            |
| latest_event         | 最新 Event                                | Event Service             |
| action_proposal      | 待处理 Action Proposal                     | Action Pipeline           |
| state_patch_proposal | 待处理 Patch Proposal                      | Patch Pipeline            |
| permission_snapshot  | 权限快照                                    | Permission Runtime        |
| memory_snapshot      | Memory 快照                               | Memory System             |
| trace_context        | 当前 Trace 上下文                            | Trace Service             |

### 7.2 输出

| 输出                      | 说明                  | 消费方                    |
| ----------------------- | ------------------- | ---------------------- |
| controller_instruction  | 给 Controller 的下一步指令 | Meeting Controller     |
| runtime_decision        | 主循环内部决策             | Runtime Kernel / Trace |
| normalized_object       | 归一化后的 Agent 输出对象    | Message System         |
| message                 | 语义通信对象              | Message System         |
| event                   | Runtime 事实或触发信号     | Event Service          |
| action_proposal         | 对系统产生影响的意图          | Action Pipeline        |
| state_patch_proposal    | 状态修改提案              | State Management Agent |
| context_refresh_request | 上下文刷新请求             | Context Manager        |
| quality_gate_request    | 质量门禁请求              | Quality Gate Arbiter   |
| memory_commit_request   | 记忆写入请求              | Memory System          |
| trace_record            | 执行轨迹记录              | Trace Replay Audit     |
| audit_result            | 审计结果                | Audit Service          |
| user_visible_summary    | 用户可见摘要              | UI / Output Generator  |

---

## 8. Runtime 执行流程

### 总体简化流程图

```text
Runtime Kernel / Controller
→ Load Runtime Session
→ Validate Runtime Manifest
→ Start Stage
→ Refresh Context
→ Invoke Agent / Service
→ Normalize Agent Output
→ Create Message
→ Derive Event
→ Resolve Action
→ Propose State Patch
→ Permission / Conflict / Gate Check
→ Transaction Commit / Rollback
→ Memory Commit / Context Refresh / Trace
→ Stage Output / Turn Output / Final Output
→ Advance Cursor / Pause / Repair / Terminate
```

### Step 1：加载 Runtime Session

| 项          | 内容                                                              |
| ---------- | --------------------------------------------------------------- |
| 调用方        | Runtime Kernel                                                  |
| 输入         | meeting_id, runtime_manifest_ref                                |
| 处理         | 读取 Meeting State、Stage Cursor、Permission Snapshot、Trace Context |
| 输出         | active_runtime_session                                          |
| 同步/异步      | 同步                                                              |
| 失败处理       | 缺失则 terminate_runtime_with_error                                |
| 是否触发 Event | 是，runtime.session.loaded / failed                               |
| 是否生成 Patch | 否                                                               |
| 是否影响 Stage | 是，加载失败则不启动 Stage                                                |

### Step 2：校验 Runtime Manifest

| 项        | 内容                                                            |
| -------- | ------------------------------------------------------------- |
| 调用方      | Runtime Kernel                                                |
| 输入       | runtime_manifest, meeting_type, stage_plan                    |
| 处理       | 检查 Stage 顺序、Stage Contract、Service Agent 冻结状态、Output Contract |
| 输出       | manifest_validation_result                                    |
| 失败处理     | block_start 或 degrade_start                                   |
| Event    | runtime.manifest.validated / invalid                          |
| Patch    | 可生成 degraded_state_patch_proposal                             |
| Stage 影响 | Manifest 无效时 Stage 不启动                                        |

### Step 3：进入 Stage Start Phase

```text
读取 Stage Cursor
→ 读取 Stage Contract
→ 校验 Stage Input Contract
→ 检查 Permission / Capability
→ 调用 Quality Gate 前置检查
→ 生成 stage.start.approved 或 stage.start.blocked
```

失败处理：

```text
required input missing + allow_partial = true  → mark partial, continue
required input missing + allow_partial = false → block / human_review / terminate
permission missing                           → block / degrade / skip
```

### Step 4：构建 Stage Context

| 项        | 内容                                                                   |
| -------- | -------------------------------------------------------------------- |
| 输入       | state_snapshot, memory_snapshot, stage_context_rule, visibility_rule |
| 处理       | Context Manager 生成 Stage Context View                                |
| 输出       | stage_context_view                                                   |
| 同步/异步    | 可同步，复杂检索可异步                                                          |
| 失败处理     | context_partial，打 degraded 标记                                        |
| Event    | context.refresh.completed / failed                                   |
| Patch    | 不直接 Patch，但可产生 degraded patch                                        |
| Stage 影响 | Context 缺失可 partial 执行                                               |

### Step 5：判断 Stage Mode

```text
if stage_mode == normal:
  run_normal_stage_cycle()

if stage_mode == turn:
  run_turn_stage_cycle()
```

规则：

```text
Turn Mode 不是群聊。
Turn Mode = 多轮执行同一个 Normal Stage Execution Plan。
每轮必须有 Turn Input、Turn Output、Turn Trace、Turn Completion Check。
```

### Step 6：Agent Invocation Phase

```text
Agent Scheduler 生成 invocation_plan
→ Permission Runtime 检查 agent capability
→ Context Manager 生成 Agent Context View
→ Agent Invocation Gateway 调用 Agent
→ 返回 Agent Output
```

失败处理：

| 失败                  | 处理                                                |
| ------------------- | ------------------------------------------------- |
| Agent 不存在           | skip 或 block stage                                |
| Agent capability 不足 | skip / replace_by_service_agent / degrade         |
| Context 超预算         | shrink_context 后重试一次                              |
| 调用超时                | record timeout，按 Stage Policy degrade / terminate |
| 空输出                 | 进入 Output Quality Gate，可能 repair / skip           |

### Step 7：Agent Output Protocol Phase

```text
Agent Output
→ Agent Output Normalizer
→ normalized_object
→ Message
→ Message Routing / Visibility
→ Message-to-Event
```

硬规则：

```text
Agent Output 不允许直接：
- 修改 State
- 修改 Memory
- 触发 Final Output
- 改变 Stage Cursor
- 调用其他 Agent
```

### Step 8：Event Queue Drain Phase

```text
读取 Event Queue
→ 按 priority / timestamp / stage_scope 排序
→ Event Service 处理
→ 生成 event_handling_result
→ 可生成 Action Proposal / Interrupt / Gate Request
```

Event 类型示例：

```text
agent.output.generated
message.created
message.routed
action.proposed
state.patch.proposed
quality_gate.failed
stage.partial_detected
interrupt.requested
runtime.timeout
```

### Step 9：Action Pipeline Phase

```text
Event
→ Event-to-Action Resolver
→ Action Proposal
→ Permission Check
→ Capability Check
→ Policy Check
→ Action Validation
```

失败处理：

```text
invalid action       → drop + trace
unauthorized action  → block + security trace
conflicting action   → send to conflict resolver
requires review      → pause / human_review
```

### Step 10：State Patch Transaction Phase

```text
Action Proposal
→ State Patch Proposal
→ Permission Check
→ Conflict Check
→ Transaction Begin
→ Commit / Rollback
→ Commit Result
→ Trace Record
```

主循环不直接写 State，只调用 State Management Agent 或 State Transaction Service。

### Step 11：Context Refresh / Memory Commit Phase

```text
if state_changed:
  emit context_refresh_request

if stage_output_committed or final_output_committed:
  emit memory_commit_request
```

Memory Commit 失败不应默认终止会议，除非当前 Stage 明确要求 Memory 写入是 hard requirement。

### Step 12：Stage Completion Phase

```text
收集 normal_result 或 turn_outputs
→ 调用 Stage Output Contract
→ 调用 Quality Gate
→ 生成 Stage Output
→ Stage Output Patch Proposal
→ Commit
→ 更新 Stage Cursor
```

### Step 13：Finalization Phase

```text
if current_stage == final_stage and stage_completed:
  final_stage_output = final_output
  emit final_output.generated
  memory_commit_request
  runtime.completed
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 调用目的                        |
| -------------------- | --------------------------- |
| Meeting 创建时          | 初始化 Runtime Session         |
| Runtime Manifest 编译后 | 校验可执行性                      |
| Stage 启动前            | 判断 Stage 是否可启动              |
| Agent 调用前            | 构建 Invocation Frame         |
| Agent 输出后            | 进入 Output Protocol Pipeline |
| Message 生成后          | 路由 Message 并派生 Event        |
| Event 入队后            | 消费 Event 并生成 Action         |
| Action 生成后           | 校验并进入 State Patch Pipeline  |
| State Patch 提交前      | 权限、冲突、事务检查                  |
| Stage 完成前            | Gate 和 Output Contract 检查   |
| Final Output 前       | Finalization 检查             |
| Interrupt 发生时        | 暂停、修复、降级或终止                 |
| Replay / Debug 时     | 按 Trace 重放 Tick             |

### 9.2 Controller 给它什么输入

```yaml
runtime_loop_input:
  meeting_id: "meeting_001"
  runtime_session_id: "rs_001"
  trigger:
    type: "stage.start.requested"
    source: "meeting_controller"
  cursor:
    stage_id: "S10_content_generation"
    turn_id: null
  meeting_type: "brainstorm"
  runtime_manifest_ref: "manifest_001"
  current_state_ref: "state_snapshot_008"
  permission_snapshot_ref: "perm_snapshot_003"
  memory_snapshot_ref: "mem_snapshot_002"
  trace_context:
    trace_id: "trace_001"
    parent_tick_id: "tick_0008"
  controller_intent:
    requested_operation: "start_stage"
    reason: "previous_stage_completed"
```

### 9.3 它返回什么结果

```yaml
runtime_loop_result:
  runtime_tick_id: "tick_0009"
  decision: "continue"
  controller_instruction:
    operation: "invoke_agents"
    stage_id: "S10_content_generation"
    invocation_plan_ref: "inv_plan_014"
  emitted_events:
    - event_id: "evt_1001"
      type: "stage.started"
      scope: "stage"
  state_patch_proposals:
    - patch_id: "patch_2001"
      type: "stage_status_update"
      target: "stage_state.S10_content_generation.status"
      value: "running"
  context_refresh_requests:
    - request_id: "ctx_req_301"
      scope: "stage"
      reason: "stage_started"
  gate_requests:
    - gate_id: "gate_pre_stage_contract"
      status: "passed"
  trace_record_ref: "trace_record_0009"
  user_visible_summary:
    visible: false
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果           | Controller 行为                           |
| ---------------- | --------------------------------------- |
| continue         | 按 controller_instruction 继续执行           |
| invoke_agents    | 调用 Agent Invocation Scheduler / Gateway |
| wait_event       | 暂停当前 Tick，等待 Event                      |
| repair           | 进入 Repair Policy 指定流程                   |
| degrade_continue | 标记 degraded 后继续 Stage                   |
| skip_stage       | 跳过当前 Stage，写入 skip reason               |
| block_stage      | 阻断 Stage，等待人工或系统补齐                      |
| pause            | 暂停 Meeting                              |
| rollback         | 调用 State Transaction rollback           |
| terminate        | 终止 Meeting，生成失败 Final Summary           |
| final_output     | 进入 Final Output / Memory Commit 流程      |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                     |
| ----------------------- | ------------------------------------------------------ |
| 是否读取 Message            | 是，读取 latest_message、message_stream、turn_scope_messages |
| 是否生成 Message            | 间接生成。主循环调用 Normalizer / Message System 生成              |
| 是否修改 Message            | 不直接修改，只允许生成 annotation / derived_message               |
| 是否决定 Message Routing    | 不直接决定，调用 Message Routing Rule / Message System         |
| 是否影响 Message Visibility | 是，调用 Visibility Rule 生成可见性约束                           |
| 是否影响 Message-to-Event   | 是，主循环在 Message created 后触发转换                           |

Message 处理链路：

```text
normalized_object
→ message.create.requested
→ Message System validates schema
→ Message Routing Rule
→ Visibility Rule
→ message.created
→ Message-to-Event Resolver
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                          |
| --------------------- | ----------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 Runtime / Stage / Agent / Message / Quality / State 事件 |
| 是否发布 Event            | 是，发布 runtime、stage、turn、agent、patch、gate、interrupt 事件       |
| 是否阻断 Event            | 可阻断非法 Event 或越权 Event                                       |
| 是否重排 Event            | 可按 priority / causal_order 重排                               |
| 是否触发 Interrupt        | 是，遇到 high-risk、timeout、human intervention 可触发               |
| 是否交给 Event Service 处理 | 是，Event Service 负责具体规则解析                                    |

Event 分类：

```text
Runtime Event: runtime.started, runtime.completed, runtime.failed
Stage Event: stage.started, stage.completed, stage.degraded
Turn Event: turn.started, turn.completed
Agent Event: agent.call.requested, agent.output.generated
Message Event: message.created, message.routed
Action Event: action.proposed, action.rejected
State Event: state.patch.proposed, state.patch.committed
Quality Event: quality_gate.failed, quality_gate.passed
Interrupt Event: interrupt.requested, interrupt.resolved
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                               |
| -------------------------------------- | ------------------------------------------------ |
| 是否生成 Action                            | 间接生成，调用 Event-to-Action Resolver                 |
| 是否校验 Action                            | 是，编排 Permission / Capability / Policy Validation |
| 是否将 Event 转为 Action                    | 是，通过 Action Pipeline                             |
| 是否判断 Action 是否越权                       | 是，调用 Permission Runtime                          |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，根据 validation_result                           |

Action 示例：

```yaml
action_proposal:
  action_id: "act_001"
  action_type: "append_candidate"
  source_event_id: "evt_agent_output_001"
  actor:
    type: "participant_agent"
    agent_id: "agent_creative_01"
  target:
    state_layer: "stage_state"
    path: "idea_pool.candidates"
  payload:
    candidate_ref: "candidate_123"
  required_permission:
    - "stage_state:append:candidate"
```

### 10.4 和 State Patch 的关系

| 问题               | 设计                                        |
| ---------------- | ----------------------------------------- |
| 是否生成 Patch       | 间接生成，调用 Action-to-Patch Resolver          |
| 是否校验 Patch       | 是，编排 Permission / Conflict / Schema Check |
| 是否合并 Patch       | 可调用 Patch Merger，但不直接写                    |
| 是否回滚 Patch       | 可触发 rollback，但由 Transaction Service 执行    |
| 是否触发 Transaction | 是                                         |
| 是否写入各类 State     | 不直接写，通过 State Management Agent            |

Patch 影响范围：

| State 层       | 主循环影响方式                                            |
| ------------- | -------------------------------------------------- |
| Meeting State | 更新 meeting_status、current_stage_ref、degraded_flags |
| Stage State   | 更新 stage_status、stage_output_ref、partial_reason    |
| Turn State    | 更新 turn_index、turn_output_refs、convergence_status  |
| Agent State   | 更新 invocation status，不写 Agent 私有长期状态               |
| Context State | 请求刷新 Context View                                  |
| Memory State  | 提交 memory_commit_request                           |
| Output State  | 登记 stage_output_ref / final_output_ref             |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

Runtime 主循环不亲自拼接 Prompt，但它强制每次 Agent 调用前必须存在 Context View。

| 问题                         | 设计                              |
| -------------------------- | ------------------------------- |
| 是否参与 Context Refresh       | 是，负责触发                          |
| 是否生成 Context View          | 不直接生成，调用 Context Manager        |
| 是否裁剪上下文                    | 不直接裁剪，调用 Context Budget Manager |
| 是否使用 Context Budget        | 是，每次 Invocation Frame 必须包含预算    |
| 是否依赖 Visibility Permission | 是                               |
| 是否防止信息越界                   | 是，通过 Context View Contract      |
| 是否影响 Agent Invocation      | 是，没有合法 Context View 不允许调用 Agent |

Context Refresh 时机：

```text
- Stage 启动前
- Turn 启动前
- Agent 调用前
- State Patch Commit 后
- Message Visibility 变化后
- Memory Snapshot 更新后
- User Intervention 后
```

### 11.2 Memory

| 问题                 | 设计                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------- |
| 读取哪些 Memory        | Meeting Type Memory、User Preference Memory、Domain Reference Memory、Prior Stage Summary |
| 写入哪些 Memory        | Stage Output 摘要、Final Output、明确决策、稳定偏好、重要降级原因                                          |
| 临时 Memory          | Turn 临时摘要、候选池、Gate 中间结果                                                                |
| 长期 Memory          | 用户明确偏好、最终决策、可复用结论、稳定角色状态                                                               |
| 只进 Trace 不进 Memory | 原始 Agent Output、失败 Patch、权限拒绝细节、完整推理过程                                                 |
| Memory Commit 时机   | Stage Output Commit 后、Final Output 后                                                   |
| Memory Commit 失败   | 默认 degraded_continue，除非 Stage Contract 标记 hard_required                                |

Memory Commit 请求示例：

```yaml
memory_commit_request:
  request_id: "mem_req_001"
  meeting_id: "meeting_001"
  source:
    type: "stage_output"
    stage_id: "S16_output_memory_commit"
  commit_policy: "summary_only"
  items:
    - type: "final_decision"
      ref: "decision_001"
    - type: "user_preference"
      ref: "preference_003"
  visibility:
    user_visible: true
    participant_visible: false
  failure_policy: "degrade_continue"
```

---

## 12. 和 Permission / Capability 的关系

Runtime 主循环必须把权限检查放在四个位置：

```text
1. Agent 是否可被调用
2. Agent 能否看到某段 Context
3. Action 是否允许进入 Patch Pipeline
4. Patch 是否允许写入目标 State Layer
```

权限表：

| 操作                       | 所需权限                     | 失败处理                           |
| ------------------------ | ------------------------ | ------------------------------ |
| start_stage              | runtime:stage:start      | block_stage                    |
| invoke_participant_agent | agent:invoke:participant | skip / block                   |
| invoke_service_agent     | agent:invoke:service     | block / degrade                |
| read_meeting_state       | state:read:meeting       | block                          |
| read_stage_state         | state:read:stage         | partial_context                |
| read_memory              | memory:read:scope        | context_degraded               |
| create_message           | message:create           | drop_output + trace            |
| route_message            | message:route            | route_to_null + trace          |
| emit_event               | event:emit               | block_event                    |
| propose_action           | action:propose           | reject_action                  |
| propose_state_patch      | state_patch:propose      | reject_patch                   |
| commit_state_patch       | state:commit:path        | rollback / block               |
| refresh_context          | context:refresh          | use_previous_context / degrade |
| commit_memory            | memory:commit            | degrade_continue               |
| generate_final_output    | output:finalize          | block_final                    |
| replay_trace             | trace:replay             | deny_debug_access              |

权限不足处理策略：

```text
block        用于安全、状态写入、Final Output 硬要求
degrade      用于 Memory、Context 不完整但可继续
skip         用于非关键 Agent 调用失败
repair       用于输出缺字段、格式不合规
human_review 用于高风险越权或冲突
terminate    用于 Runtime Manifest / State 事务不可恢复错误
```

---

## 13. 和 Quality Gate 的关系

Runtime 主循环不亲自判断质量，但负责在正确位置触发 Gate，并根据 Gate Result 改变流程。

| Gate                   | 检查内容                                   | 触发时机          | 失败处理                     |
| ---------------------- | -------------------------------------- | ------------- | ------------------------ |
| Manifest Gate          | Stage Plan、Contract、Service Agent 是否完整 | Meeting 启动前   | block_start              |
| Stage Input Gate       | required input 是否满足                    | Stage 启动前     | partial / block          |
| Context Boundary Gate  | Context 是否越权、超预算、污染                    | Agent 调用前     | shrink / block           |
| Agent Output Gate      | 输出是否为空、不可解析、越权                         | Agent 输出后     | repair / drop / degrade  |
| Message Schema Gate    | Message 类型和 metadata 是否合法              | Message 创建时   | reject_message           |
| Event Gate             | Event 是否可处理、是否重复、是否越权                  | Event 入队时     | reject / dedupe          |
| Action Permission Gate | Action 是否符合权限和能力                       | Action 生成后    | reject_action            |
| Patch Conflict Gate    | Patch 是否冲突、schema 是否合法                 | Commit 前      | rollback / resolve       |
| Stage Output Gate      | Stage Output 是否满足 Contract             | Stage 完成前     | repair / degrade / block |
| Turn Convergence Gate  | Turn Outputs 是否可收敛                     | Turn Mode 结束时 | extra_turn / degrade     |
| Final Output Gate      | Final 是否结构化、可解释、带 degraded 标记          | Final 前       | block_final / repair     |
| Memory Commit Gate     | Memory 写入是否符合策略                        | Commit 前      | skip / degrade           |

Gate Result 标准化：

```yaml
quality_gate_result:
  gate_id: "stage_output_contract_gate"
  status: "failed"
  severity: "medium"
  reason_codes:
    - "missing_evidence"
    - "candidate_score_absent"
  recommended_action: "repair"
  can_continue: false
  degraded_allowed: true
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

| Trace 类型                     | 粒度          | 说明                                       |
| ---------------------------- | ----------- | ---------------------------------------- |
| Runtime Tick Trace           | 每个 Tick     | 主循环最小回放单位                                |
| Controller Instruction Trace | 每次指令        | Controller 为什么这么调度                       |
| Stage Lifecycle Trace        | 每个 Stage    | started / running / completed / degraded |
| Turn Trace                   | 每轮 Turn     | turn input / output / convergence        |
| Agent Invocation Trace       | 每次 Agent 调用 | agent_id、context_ref、output_ref、latency  |
| Message Trace                | 每条 Message  | routing、visibility、derived_event         |
| Event Trace                  | 每个 Event    | priority、handler、result                  |
| Action Trace                 | 每个 Action   | permission、validation、rejection reason   |
| Patch Trace                  | 每个 Patch    | diff、transaction、commit / rollback       |
| Gate Trace                   | 每个 Gate     | gate input、result、reason                 |
| Memory Trace                 | 每次 Commit   | commit policy、result                     |
| Degradation Trace            | 每次降级        | reason、scope、user_visible                |
| Interrupt Trace              | 每次中断        | source、decision、resolution               |

### 14.2 Replay 如何复现

Replay 不重新让 Agent 自由生成，而按模式区分：

```text
deterministic_replay:
  使用保存的 Agent Output / Message / Event / Patch 重放

simulation_replay:
  重新调用 Agent，但固定 Manifest、Context、Seed、Policy

audit_replay:
  不执行 Agent，只检查决策链、权限链、Patch 链
```

### 14.3 Audit 检查什么

```text
- 是否绕过 Stage Plan
- 是否有 Agent Output 直写 State
- 是否有未授权 Action
- 是否有 Patch 未经事务提交
- 是否有 Context 越权
- 是否有 Gate 失败却继续完成 Stage
- 是否有 Memory 写入未经过 Commit Policy
- 是否有 Final Output 缺少 degraded / partial 标记
```

### 14.4 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_001"
  tick_id: "tick_0042"
  meeting_id: "meeting_001"
  stage_id: "S12_evaluation"
  turn_id: null
  phase: "state_patch_commit"
  input_refs:
    state_snapshot: "state_021"
    action_proposal: "act_098"
    permission_snapshot: "perm_007"
  decision:
    type: "commit_patch"
    reason:
      - "action_validated"
      - "permission_passed"
      - "no_conflict_detected"
  output_refs:
    patch_id: "patch_077"
    commit_result: "commit_077"
  emitted_events:
    - "state.patch.committed"
    - "context.refresh.requested"
  degraded:
    enabled: false
  permission_result:
    status: "passed"
    checked_scopes:
      - "stage_state:evaluation:write"
  timestamp: "2026-06-29T14:00:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况              | 检测方式                      | 处理方式                               |   是否中断 | 是否降级 | 是否写 Trace | 是否用户可见 |
| ----------------- | ------------------------- | ---------------------------------- | -----: | ---: | --------: | -----: |
| 输入缺失              | Stage Input Gate          | allow_partial 则继续，否则 block         |    视规则 |    是 |         是 |   是，摘要 |
| 输出不合规             | Output Schema Gate        | repair / drop / degrade            |   视严重性 |    是 |         是 |     部分 |
| Message 无法解析      | Message Schema Gate       | reject_message，保留 raw trace        |      否 |   可选 |         是 |      否 |
| Event 无法处理        | Event Service             | dead_letter_event / interrupt      |   视严重性 |   可选 |         是 |      否 |
| Action 越权         | Permission Runtime        | reject_action / security trace     |    可中断 |    否 |         是 |    管理端 |
| State Patch 冲突    | Conflict Check            | merge / retry / rollback           |    可中断 |   可选 |         是 |     部分 |
| Context 超预算       | Context Budget Manager    | shrink_context / summary_context   |      否 |   可选 |         是 |      否 |
| Memory 写入失败       | Memory System             | retry once / skip / degrade        |      否 |    是 |         是 |   是，摘要 |
| Quality Gate 失败   | Gate Arbiter              | repair / degrade / no-go           | 视 Gate |    是 |         是 |   是，摘要 |
| 并发冲突              | Transaction version check | rollback losing patch / retry      |    可中断 |   可选 |         是 |      否 |
| 权限不足              | Permission Runtime        | block / skip / degrade / review    |    视操作 |   可选 |         是 |     部分 |
| Trace 写入失败        | Trace Service             | fallback local trace / mark unsafe |    可中断 |    是 |      是，尽力 |    管理端 |
| Runtime 超时        | Runtime Watchdog          | pause / terminate / degraded final |      是 |    是 |         是 |      是 |
| Agent 调用超时        | Gateway timeout           | skip / retry once / degrade        |      否 |    是 |         是 |     部分 |
| Service Agent 不可用 | Health Check              | fallback policy / block hard gate  |    视服务 |    是 |         是 |     部分 |
| Final Output 失败   | Final Output Gate         | repair / block final               |      是 |   可选 |         是 |      是 |

---

## 16. 数据结构设计

### 16.1 RuntimeSession

```yaml
runtime_session:
  # runtime-only + state-persisted
  runtime_session_id: string        # 本次运行会话 ID
  meeting_id: string                # 关联 Meeting 实例
  runtime_manifest_ref: string      # 编译后的执行蓝图引用
  status:                           # 当前运行状态
    enum:
      - initialized
      - running
      - paused
      - degraded
      - completed
      - failed
      - terminated

  # state-persisted
  cursor:
    stage_id: string                # 当前 Stage
    turn_id: string | null           # 当前 Turn
    tick_id: string                  # 当前 Runtime Tick

  # runtime-only
  active_phase: string              # 当前所处 phase，例如 agent_invocation / patch_commit
  pending_events_ref: string        # Event Queue 快照引用
  pending_actions_ref: string       # Action Proposal 列表引用
  pending_patches_ref: string       # State Patch Proposal 列表引用

  # trace-only
  trace_context:
    trace_id: string
    last_tick_id: string

  # state-persisted
  degraded_flags:
    - scope: string
      reason_code: string
      visible_to_user: boolean
```

### 16.2 RuntimeTick

```yaml
runtime_tick:
  # trace-only
  tick_id: string                   # 主循环最小回放单位
  meeting_id: string
  stage_id: string | null
  turn_id: string | null
  phase: string                     # 当前执行阶段

  # trace-only
  trigger:
    type: string                    # 触发本 Tick 的事件或 Controller 指令
    source: string

  # trace-only
  input_refs:
    state_snapshot_ref: string
    context_view_ref: string | null
    latest_event_ref: string | null
    latest_message_ref: string | null
    latest_agent_output_ref: string | null

  # trace-only
  decision:
    decision_type: string           # continue / repair / degrade / terminate
    reason_codes: string[]
    policy_refs: string[]

  # trace-only
  output_refs:
    emitted_event_refs: string[]
    action_proposal_refs: string[]
    patch_proposal_refs: string[]
    commit_result_refs: string[]
    gate_result_refs: string[]

  # trace-only
  timing:
    started_at: string
    ended_at: string
    duration_ms: number
```

### 16.3 ControllerInstruction

```yaml
controller_instruction:
  # runtime-only + trace-only
  instruction_id: string
  meeting_id: string
  stage_id: string | null

  operation:
    enum:
      - start_stage
      - invoke_agents
      - run_turn
      - process_event
      - request_repair
      - commit_patch
      - refresh_context
      - generate_stage_output
      - generate_final_output
      - pause
      - terminate

  reason: string                    # Controller 执行该指令的原因
  required_inputs:
    - string                        # 下游执行该指令必须具备的输入引用

  expected_outputs:
    - string                        # 期望下游返回的对象类型

  failure_policy:
    enum:
      - retry_once
      - degrade_continue
      - block
      - rollback
      - terminate
```

### 16.4 RuntimeDecision

```yaml
runtime_decision:
  # trace-only + state-persisted summary
  decision_id: string
  tick_id: string
  decision_type:
    enum:
      - continue
      - wait
      - skip
      - repair
      - degrade_continue
      - rollback
      - pause
      - terminate
      - complete

  target_scope:
    enum:
      - runtime
      - meeting
      - stage
      - turn
      - agent_invocation
      - message
      - event
      - action
      - state_patch
      - memory_commit

  reason_codes:
    - string

  controller_instruction_ref: string | null
  state_patch_refs:
    - string
  emitted_event_refs:
    - string
  user_visible_summary_ref: string | null
```

### 16.5 RuntimeCheckpoint

```yaml
runtime_checkpoint:
  # state-persisted + trace-only
  checkpoint_id: string
  meeting_id: string
  created_at: string
  stage_id: string
  turn_id: string | null
  state_snapshot_ref: string
  event_queue_snapshot_ref: string
  memory_snapshot_ref: string
  trace_cursor:
    last_tick_id: string
  rollback_policy:
    allowed: boolean
    rollback_scope:
      enum:
        - last_tick
        - current_turn
        - current_stage
        - none
```

---

## 17. API / Interface 设计

| API                                   | 输入                                  | 输出                       | 调用方                    | 失败处理                                      |
| ------------------------------------- | ----------------------------------- | ------------------------ | ---------------------- | ----------------------------------------- |
| `initialize_runtime_session(...)`     | meeting_id, runtime_manifest        | RuntimeSession           | Runtime Kernel         | manifest invalid 则 block                  |
| `validate_runtime_manifest(...)`      | manifest, policy_snapshot           | ValidationResult         | Controller / Kernel    | 返回 invalid reasons                        |
| `advance_runtime_tick(...)`           | RuntimeSession, Trigger             | RuntimeTickResult        | Runtime Kernel         | trace failed 则 safe pause                 |
| `start_stage_cycle(...)`              | stage_id, state_snapshot            | StageStartDecision       | Controller             | block / partial / continue                |
| `run_normal_stage_cycle(...)`         | stage_contract, context             | NormalStageResult        | Controller             | degraded / failed                         |
| `run_turn_stage_cycle(...)`           | turn_policy, convergence_strategy   | TurnStageResult          | Controller             | extra_turn / degrade                      |
| `prepare_agent_invocation_frame(...)` | agent_id, stage_context, permission | InvocationFrame          | Agent Scheduler        | permission fail 则 skip/block              |
| `ingest_agent_output(...)`            | raw_agent_output, invocation_frame  | NormalizedObject         | Gateway                | invalid output → repair/drop              |
| `dispatch_message_pipeline(...)`      | normalized_object, routing_rule     | MessageDispatchResult    | Runtime Loop           | reject message                            |
| `drain_event_queue(...)`              | event_queue_snapshot                | EventHandlingBatchResult | Runtime Loop           | dead letter / interrupt                   |
| `resolve_event_to_action(...)`        | event, policy                       | ActionProposalResult     | Action Pipeline        | reject action                             |
| `submit_state_patch_transaction(...)` | patch_proposal, state_snapshot      | CommitResult             | State Management Agent | rollback / conflict                       |
| `request_context_refresh(...)`        | state_diff, context_rule            | ContextRefreshResult     | Context Manager        | shrink / partial                          |
| `request_quality_gate(...)`           | gate_type, target_object            | GateResult               | Quality Gate Arbiter   | repair / no-go                            |
| `request_memory_commit(...)`          | commit_items, memory_policy         | MemoryCommitResult       | Memory System          | skip / degrade                            |
| `create_runtime_checkpoint(...)`      | session, state_snapshot             | RuntimeCheckpoint        | Runtime Kernel         | continue without rollback only if allowed |
| `audit_runtime_trace(...)`            | trace_id, audit_policy              | AuditResult              | Trace Replay Audit     | report violations                         |
| `finalize_runtime_session(...)`       | final_stage_output                  | FinalizationResult       | Controller             | block final / degraded final              |

---

## 18. 与不同会议类型的适配

Runtime 主循环不为每类会议重写逻辑，而是读取：

```text
Meeting Type Template
+ Runtime Manifest
+ Stage Contract
+ Turn Policy
+ Message Routing Rule
+ Visibility Rule
+ Quality Gate Policy
+ State Patch Policy
+ Memory Commit Rule
```

| 会议类型   | 该模块的作用                  | 特殊规则                                          | 输出影响                                       |
| ------ | ----------------------- | --------------------------------------------- | ------------------------------------------ |
| 创意推进   | 控制发散、整理、评估、收敛 Stage 顺序  | 发散 Stage 禁止过早收敛；收敛 Stage 禁止继续无限发散             | idea_pool、candidate、score、selection        |
| 方案评审   | 保证输入理解、评价标准、风险、结论依次执行   | 必须有 evidence、issue、risk、recommendation        | review_report、risk_list、decision           |
| 红队挑战会议 | 编排攻击、反驳、防御、修复、复评循环      | Red Team 输出不能直接成为结论，需 Gate                    | vulnerability、countermeasure、residual_risk |
| 剧情推演   | 控制世界状态、角色行动、后果评估        | State Patch 必须区分 canon / proposal             | plot_event、world_state_diff                |
| 决策会议   | 控制候选方案、标准、评估、权衡、决策      | 决策必须带 criteria、tradeoff、assumption            | decision_object、rationale                  |
| 历史人物扮演 | 控制时代上下文、认知边界、角色发言       | Context View 必须防止历史越界                         | character_response、boundary_flags          |
| 沙盒推演   | 控制多主体行动轮、响应、后果、状态更新     | Turn Mode 强依赖；每轮 action → consequence → patch | simulation_timeline、state_delta            |
| 头脑风暴   | 控制多轮创意生成、去重、聚类、筛选       | Turn Output 汇总后再收敛                            | brainstorm_pool、clustered_ideas            |
| 小说人物模拟 | 控制人物认知、关系、行为推演、剧情后果     | Agent Context 必须按章节版本裁剪                       | character_action、relationship_delta        |
| 宣发方案评价 | 控制方案理解、受众、品牌、创意、风险、优化建议 | 必须保留 claim / evidence / risk                  | campaign_review、optimization_plan          |

最依赖 Runtime 主循环的会议类型：

```text
1. 沙盒推演：强 Turn、强 State Patch、强并发冲突
2. 小说人物模拟：强 Context Boundary、强 Memory、强 State
3. 历史人物扮演：强认知边界、强可见性
4. 红队挑战会议：强 Gate、强 Repair / No-Go
5. 决策会议：强 evidence、criteria、decision trace
```

---

## 19. 运行示例

### 示例 1：正常路径：头脑风暴会议中的创意生成 Stage

```text
输入：
- meeting_type = brainstorm
- current_stage = S10_content_generation_collection
- stage_mode = turn
- participant_agents = 创意 Agent、用户代表 Agent、技术 Agent
- turn_policy = 3 rounds
```

当前 Stage：

```text
S10 Content Generation / Collection
目标：收集多样化候选创意
```

触发该模块的原因：

```text
Controller 请求启动 Stage，并进入 Turn Mode。
```

模块处理过程：

```text
1. Runtime 主循环创建 tick_001。
2. 校验 Stage Contract：输入完整，允许启动。
3. 触发 Context Refresh，生成每个 Agent 的 Context View。
4. Turn 1：调用 3 个 Participant Agent。
5. 每个 Agent Output 进入 Normalizer。
6. Normalizer 生成 Message。
7. Message System 路由到 stage_scope。
8. Message-to-Event 生成 candidate.generated。
9. Event-to-Action 生成 append_candidate action。
10. Action-to-Patch 生成 idea_pool append patch。
11. Permission / Conflict Check 通过。
12. State Management Agent commit patch。
13. Context Refresh。
14. Turn 2、Turn 3 重复。
15. Turn Output 聚合。
16. Convergence Strategy 生成 Stage Output。
17. Stage Output Gate 通过。
18. Stage Cursor 推进到 S11。
```

输出对象：

```yaml
stage_output:
  stage_id: "S10_content_generation_collection"
  status: "completed"
  payload:
    candidates:
      - candidate_id: "idea_001"
        claim: "面向校园用户的轻量 AI 创意工具"
      - candidate_id: "idea_002"
        claim: "面向短视频创作者的爆款标题生成器"
  degraded: false
```

对 Controller 的影响：

```text
Controller 收到 continue + advance_stage 指令，进入 S11 Structuring / Normalization。
```

对 State / Memory / Trace 的影响：

```text
State:
- stage_state.S10.status = completed
- stage_state.S10.idea_pool_ref = idea_pool_001
- meeting_state.current_stage = S11

Memory:
- 不写长期 Memory，只保留候选池引用

Trace:
- 记录每个 Turn、Agent Invocation、Message、Event、Patch、Gate
```

最终结果：

```text
Stage 正常完成，候选创意池进入下一阶段。
```

---

### 示例 2：异常 / 冲突 / 降级路径：历史人物扮演中 Agent 输出越界

输入：

```text
meeting_type = historical_roleplay
current_stage = character_response_generation
agent = historical_character_agent_liubei
latest_agent_output = 提到了角色死后数百年的现代概念
```

当前 Stage：

```text
历史人物回应生成 Stage
要求：不得超出时代认知边界。
```

触发该模块的原因：

```text
Agent 输出后触发 Output Protocol + Quality Gate。
```

模块处理过程：

```text
1. Runtime 主循环接收 agent.output.generated。
2. Agent Output Normalizer 尝试解析输出。
3. Message System 创建 character_speech_message。
4. Message-to-Event 派生 boundary_check.required。
5. Quality Gate Arbiter 执行 cognitive_boundary_gate。
6. Gate 失败：reason = historical_knowledge_overflow。
7. Runtime 主循环生成 repair action。
8. Repair Policy 允许一次修复。
9. Controller 调用同一 Agent 或 Boundary Repair Service Agent，提供违规点和可见 Context。
10. 修复后重新进入 Normalizer。
11. Gate 再次检查通过。
12. State Patch 只提交修复后的 message_ref。
13. 原始越界输出进入 Trace，不进入 Memory，不对后续 Agent 可见。
```

输出对象：

```yaml
runtime_decision:
  decision_type: "repair"
  reason_codes:
    - "historical_knowledge_overflow"
  target_scope: "agent_output"
  degraded_allowed: true

quality_gate_result:
  gate_id: "cognitive_boundary_gate"
  status: "failed_then_repaired"
  final_status: "passed"

state_patch:
  target: "stage_state.character_response.messages"
  operation: "append"
  value_ref: "repaired_message_001"
```

对 Controller 的影响：

```text
Controller 不直接判断历史是否越界。
Controller 只根据 Runtime 返回的 repair 指令执行修复调用。
修复通过后继续当前 Stage。
```

对 State / Memory / Trace 的影响：

```text
State:
- 只写入 repaired_message_001
- 不写入 raw_invalid_output

Memory:
- 不提交原始越界内容
- 可提交 degraded / repair 摘要，供后续调试

Trace:
- 保存 raw_output_ref
- 保存 gate_failed reason
- 保存 repair_result
```

最终结果：

```text
Stage 降级标记为 repaired_with_boundary_violation。
Final Output 中可显示“本阶段发生过认知边界修复”，但不暴露内部原始错误文本。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Runtime Session 初始化
2. Runtime Manifest 校验
3. Stage Cursor 顺序推进
4. Normal Stage 执行循环
5. 简化 Turn Mode
6. Agent Invocation Gateway 接入
7. Agent Output → Message → Event 的最小链路
8. Event → Action → State Patch 的最小链路
9. State Patch Permission Check
10. State Commit / Rollback 最小事务
11. Context Refresh Request
12. Stage Output Contract 检查
13. partial / degraded 标记
14. Runtime Tick Trace
15. Final Stage Output = Final Result
```

### 20.2 MVP 可以不做

```text
1. 高级并发调度
2. 分支 Timeline
3. 多候选 Runtime 分叉
4. 复杂 Repair Loop
5. 多模型 Quality 仲裁
6. 自动 Policy 学习
7. 可视化 Replay
8. Trace 压缩
9. 跨 Meeting Memory 优化
10. Artifact 复杂版本管理
11. Runtime Patch 热更新
12. 复杂 Impact Analysis
```

### 20.3 MVP 数据结构

```yaml
mvp_runtime_session:
  meeting_id: string
  manifest_ref: string
  status: "running | completed | failed | degraded"
  current_stage_id: string
  current_turn_index: number | null
  degraded_flags: []
  trace_id: string

mvp_runtime_tick:
  tick_id: string
  stage_id: string
  operation: string
  input_refs: []
  output_refs: []
  decision: string
  error: null | object

mvp_stage_result:
  stage_id: string
  status: "completed | partial | degraded | failed"
  messages: []
  events: []
  state_patch_refs: []
  output_ref: string | null
```

### 20.4 MVP Runtime 流程

```text
Step 1：load meeting + manifest
Step 2：start current stage
Step 3：build context
Step 4：invoke required agents
Step 5：normalize outputs
Step 6：create messages
Step 7：derive events
Step 8：derive actions
Step 9：create state patches
Step 10：validate + commit patches
Step 11：generate stage output
Step 12：run simple gate
Step 13：advance stage cursor
Step 14：if final stage, finalize output
```

### 20.5 MVP 验收标准

| 验收项                | 标准                                    |
| ------------------ | ------------------------------------- |
| Stage-driven       | Controller 只能按 Stage Cursor 执行        |
| Agent Output 安全    | Agent Output 不能直接写 State              |
| Message / Event 分层 | 至少能区分 message.created 和 event.derived |
| State Patch 受控     | 所有 State 变更都有 patch_ref               |
| Context Refresh    | 每次 Agent 调用前有 context_view_ref        |
| Turn Mode          | 能执行固定轮数 Turn 并生成 Turn Output          |
| Stage Output       | 每个 Stage 有结构化 Stage Output            |
| Degraded           | 输入缺失 / Gate 失败可标记 degraded            |
| Trace              | 每个 Tick 有 trace_record                |
| Final              | 最后一个 Stage Output 成为 Final Result     |

---

## 21. 完整版扩展方向

| 扩展方向              | 说明                                                      |
| ----------------- | ------------------------------------------------------- |
| 并发                | 支持同一 Stage 内多 Agent 并发调用，但 Patch Commit 需事务化            |
| 分支 Timeline       | 支持沙盒推演、剧情推演中的多分支状态树                                     |
| 多候选方案             | 支持多个候选 Runtime Path 并行评估                                |
| 回滚                | 支持 tick / turn / stage 级 rollback                       |
| 权限系统              | 引入细粒度 capability、state path permission、visibility scope |
| 可视化调试             | 展示 Stage Cursor、Event Queue、Patch Diff、Gate Result      |
| Replay            | deterministic / simulation / audit 三类回放                 |
| 审计                | 检查是否绕过协议链、权限链、Gate 链                                    |
| 质量门禁              | 支持多 Gate、Gate 权重、Gate Arbiter                           |
| Memory Commit     | 支持长期 / 短期 / 用户偏好 / 项目记忆分层                               |
| Trace 压缩          | 对 Agent 原始输出和中间事件做摘要压缩                                  |
| Artifact 管理       | 将大型对象转为 artifact_ref，避免塞入 State                         |
| Runtime Patch     | 支持用户干预后调整后续 Stage 参数                                    |
| Impact Analysis   | 判断某个 Patch / Gate failure 会影响哪些后续 Stage                 |
| Dead Letter Queue | 无法处理的 Event 进入死信队列                                      |
| Causal Ordering   | 对 Event / Patch 维护因果顺序                                  |
| Runtime Watchdog  | 检测超时、循环、无进展、Agent 异常                                    |

---

## 22. 工程落地建议

### 22.1 工程定位

```text
Runtime 执行主循环应该实现为 Runtime Component，
属于 Runtime Kernel 的核心模块。
```

它不是 Agent，也不建议实现成纯 Service Agent。

推荐拆分：

```text
Runtime Kernel Main Loop
  ├── Stage Cycle Runner
  ├── Turn Cycle Runner
  ├── Invocation Orchestrator
  ├── Protocol Pipeline Orchestrator
  ├── Event Queue Drainer
  ├── Action Pipeline Orchestrator
  ├── State Transaction Orchestrator
  ├── Gate Orchestrator
  ├── Memory Commit Orchestrator
  └── Trace Recorder
```

### 22.2 是否需要独立服务

| 问题            | 建议                                                       |
| ------------- | -------------------------------------------------------- |
| 是否需要独立服务      | MVP 可内嵌在 Runtime 进程；完整版可独立为 Runtime Orchestrator Service |
| 是否需要持久化       | 需要，Runtime Session、Tick、Cursor、Checkpoint、Trace 要持久化     |
| 是否需要缓存        | 需要，Context View、Permission Snapshot、Manifest 可缓存         |
| 是否需要事件驱动      | 需要，Event Queue 是核心机制                                     |
| 是否需要事务        | 需要，State Patch Commit 必须事务化                              |
| 是否需要异步执行      | Agent Invocation、Service Agent、Memory Commit 可异步         |
| 是否需要测试桩       | 必须，需要 mock Agent、mock State、mock Event、mock Gate         |
| 是否需要可视化 Debug | 完整版需要，MVP 至少提供 Trace JSON                                |

### 22.3 推荐工程结构

```text
/modules/runtime-main-loop/
  index.ts
  types.ts

  runtime-session.ts
  runtime-loop.ts
  runtime-tick.ts
  runtime-decision.ts

  stage-cycle-runner.ts
  turn-cycle-runner.ts
  invocation-orchestrator.ts

  protocol-pipeline.ts
  message-event-bridge.ts
  event-queue-drainer.ts
  action-pipeline-orchestrator.ts
  state-transaction-orchestrator.ts

  context-refresh-orchestrator.ts
  quality-gate-orchestrator.ts
  memory-commit-orchestrator.ts

  permission-checker.ts
  failure-policy.ts
  degradation-policy.ts
  interrupt-policy.ts

  checkpoint.ts
  trace-recorder.ts
  replay-adapter.ts
  audit-adapter.ts

  validators/
    manifest-validator.ts
    stage-contract-validator.ts
    output-contract-validator.ts
    patch-validator.ts

  policies/
    event-priority.policy.ts
    failure.policy.ts
    rollback.policy.ts
    degraded.policy.ts

  tests/
    runtime-loop.normal.test.ts
    runtime-loop.turn.test.ts
    agent-output-pipeline.test.ts
    state-patch-transaction.test.ts
    quality-gate-failure.test.ts
    replay.test.ts
```

### 22.4 推荐核心类关系

```text
RuntimeMainLoop
  uses RuntimeSessionStore
  uses RuntimeManifestReader
  uses StageCycleRunner
  uses TurnCycleRunner
  uses AgentInvocationGateway
  uses AgentOutputNormalizer
  uses MessageSystem
  uses EventService
  uses ActionPipeline
  uses StateManagementAgent
  uses ContextManager
  uses QualityGateArbiter
  uses MemorySystem
  uses TraceRecorder
  uses PermissionRuntime
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                 |
| ----------------------------------------- | ---: | ------------------------------------------------------------------ |
| Stage-driven                              |    是 | 主循环以 Stage Cursor / Stage Contract 推进，不允许 Agent 自由驱动               |
| Controller 轻量调度                           |    是 | Controller 发出调度意图，判断与校验交给 Policy / Gate / Service                  |
| Service / Participant 分离                  |    是 | 主循环只按 Agent 类型和 Invocation Rule 调用，不混淆前后台角色                        |
| Agent Output 不直写 State                    |    是 | 强制 Output → Normalizer → Message → Event → Action → Patch          |
| Message / Event / Action / State Patch 分层 |    是 | 每层有独立输入、输出、校验和失败处理                                                 |
| Context 动态刷新且不污染                          |    是 | 每次 Stage / Turn / Agent 前触发 Context View 生成                        |
| Permission / Capability 受控                |    是 | Invocation、Context、Action、Patch、Memory 全部检查权限                      |
| Quality Gate 过程化                          |    是 | Gate 覆盖 Manifest、Stage Input、Agent Output、Patch、Stage Output、Final |
| Trace / Replay 可用                         |    是 | Runtime Tick 是最小 Replay 单位                                         |
| Memory Commit 受控                          |    是 | 主循环只生成 Memory Commit Request，不直接写 Memory                           |
| 可降级、可中断、可回滚                               |    是 | 支持 degrade、interrupt、rollback、pause、terminate                      |
| 可工程落地                                     |    是 | 给出了 Runtime Component 拆分、API、数据结构、MVP 和测试结构                        |

---

# 最终总结

```text
170_Runtime执行主循环设计 的本质是：
把 Multi-Agent Meeting System 中所有 Stage、Turn、Agent、Message、Event、Action、State Patch、Quality Gate、Memory Commit 和 Trace 串成一个确定性、可控、可回放的 Runtime Kernel 主循环。

它解决的核心问题是：
防止系统退化成多 Agent 群聊，防止 Agent 输出直接污染 State，防止 Controller 变成超级判断器，并让所有会议类型都能在同一套 Stage-driven Runtime 中运行。

它最重要的边界是：
主循环负责“执行顺序与协议编排”，不负责“内容质量判断、状态直接写入、Memory 直接写入、Agent 直接推理、Meeting Type 自由规划”。

MVP 应先实现：
Stage Cursor、Normal / Turn 执行、Agent Output 协议链、Event-to-Action、Patch Transaction、Context Refresh、Stage Output、Trace Tick、Degraded 标记。

完整版再扩展：
并发、分支 Timeline、Rollback、Replay Audit、可视化 Debug、复杂 Gate、Memory 分层、Artifact Registry 和 Runtime Impact Analysis。
```
