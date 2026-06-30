下面是完整的 `450_Concurrency Lock Manager设计` 模块设计文档，可直接作为系统设计章节使用。

# 450_Concurrency Lock Manager 设计

## 1. 模块一句话定义

**Concurrency Lock Manager 是 Multi-Agent Meeting Runtime 中负责 Stage、Turn、Agent Invocation、Event、Action、State Patch、Memory Commit 等关键路径并发互斥、顺序约束、事务锁定与冲突隔离的 Runtime Kernel 组件，用于保证多 Agent 并发执行时流程可控、状态一致、上下文不污染、Trace 可回放。**

命名建议：

```text
Concurrency Lock Manager
```

可以保留，但更准确的系统级名称是：

```text
Runtime Concurrency & Lock Manager
```

因为它不仅管理“锁”，还管理：

```text
并发执行窗口
→ 资源占用
→ 顺序屏障
→ 写入互斥
→ 乐观版本校验
→ 冲突降级
→ Replay 顺序复现
```

本文仍按 `Concurrency Lock Manager` 展开。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 具体问题                                                      | 后果                                                     |
| ----------------------------- | --------------------------------------------------------- | ------------------------------------------------------ |
| 流程控制问题                        | 多个 Agent Invocation 同时完成后，Controller 不知道谁先影响 Turn / Stage | Stage Output 顺序不稳定，Turn 收敛不可复现                         |
| Agent 输出不可控问题                 | 多个 Agent 输出并发进入 Message / Event / Action Pipeline         | Message 重复转换、Event 顺序错乱、Action 互相覆盖                    |
| State 污染问题                    | 多个 State Patch 同时修改同一 State Path                          | Meeting State、Stage State、World State、Agent State 出现脏写 |
| Message / Event / Action 混乱问题 | Event Queue 被多个消费者同时处理，Action Proposal 重复生成               | 同一条 Message 可能触发多次 Action                              |
| Context 污染问题                  | Context Refresh 与 State Commit 并发发生                       | Agent 拿到半提交状态、越界历史、未验证信息                               |
| Trace / Replay 不可用问题          | 实际执行依赖真实并发时序，但 Trace 没记录锁顺序                               | Replay 结果与原运行不一致                                       |
| 质量门禁缺失问题                      | Quality Gate 正在校验时，后续 Patch 已经提交                          | Gate 失去阻断意义                                            |
| 工程扩展困难问题                      | 所有并发控制散落在 Controller、Event Service、State Manager 中        | Controller 变重，模块间隐性耦合，难以测试                             |

典型错误场景：

```text
Stage: 红队挑战
Agent A 输出：方案存在安全风险，应标记 risk.high
Agent B 输出：方案可通过，应进入 final_candidate

如果二者同时生成 State Patch：
Patch A 写入 /stage/risks/001
Patch B 写入 /stage/decision/status = approved

如果没有并发锁：
- approved 可能先提交；
- risk.high 后提交但没有重新触发 Quality Gate；
- Final Output 可能把有高风险的方案标记为已通过。
```

---

### 2.2 它解决的核心矛盾

Concurrency Lock Manager 解决的核心矛盾是：

```text
多 Agent 并发执行 vs Runtime 状态一致性
```

进一步拆开：

| 系统矛盾                      | 本模块解决方式                                                              |
| ------------------------- | -------------------------------------------------------------------- |
| Agent 自主性 vs 系统可控性        | 允许 Agent 并发生成，但不允许并发无序写入 Runtime                                     |
| 流程灵活性 vs 状态一致性            | Stage / Turn 可并行调用 Agent，但 State Patch Commit 必须受锁与事务控制              |
| 并发执行 vs 事务安全              | Agent Invocation 可并发，Action / State Patch / Memory Commit 分阶段串行或分区锁定 |
| 上下文充分性 vs 认知隔离            | Context Refresh 读取已提交快照，不读取半提交 Patch                                 |
| 质量判断 vs Controller 轻量化    | Controller 不内置锁逻辑，只调用 Lock Manager 获取执行许可                            |
| Replay 可复现 vs Runtime 高并发 | 所有 lock acquire / release / wait / conflict 均进入 Trace                |
| Event 快速响应 vs 有序处理        | Event 可并发入队，但关键 Event 按 Stage / Turn / State Scope 有序消费              |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

Concurrency Lock Manager 主要属于：

```text
Runtime Kernel 层
State Management 层
Event / Action Pipeline 协调层
Trace / Audit 层
Permission / Capability 协作层
```

它不是：

```text
Participant Agent
Service Agent
Message Parser
State Management Agent
Quality Gate Arbiter
Memory System
```

它是一个 Runtime Component / Policy Service。

### 3.2 与系统对象关系

| 对象                               | 关系                                                                                      |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Stage 启动、Agent 调用、Action 提交、State Commit、Stage 完成前调用它获取执行许可、锁令牌和阻断/等待/降级指令 |
| Runtime Kernel                   | 隶属于 Runtime Kernel 的并发控制组件；为 Kernel 提供全局资源锁、顺序屏障、事务边界                                   |
| Stage Runtime                    | 管理 Stage Execution Lock、Stage Output Commit Lock、Stage Completion Barrier               |
| Turn Runtime                     | 管理 Turn 内 Agent 并发窗口、Turn Barrier、Turn Output 聚合锁                                       |
| Agent Invocation Gateway         | 在调用 Agent 前申请 invocation slot；避免同一 Agent、同一资源或同一 Context View 被并发污染                     |
| Agent Output Normalizer          | 不直接解析输出，但可锁定同一 raw output 的 normalize 流程，避免重复处理                                         |
| Message System                   | 管理 Message append / route / visibility 更新的顺序锁；不决定语义路由                                   |
| Event Service                    | 管理 Event Queue 的消费锁、幂等锁、顺序屏障；不解释 Event 语义                                               |
| Action Pipeline                  | 管理 Action Proposal 的生成、校验、进入 State Patch Pipeline 的互斥与版本检查                              |
| State Management Agent           | 在 State Patch Commit 前为目标 State Scope 申请写锁；State Agent 负责修改，Lock Manager 负责并发许可         |
| Memory System                    | 管理 Memory Commit Lock，避免未提交状态或失败 Patch 写入 Memory                                        |
| Context Manager                  | 保证 Context Refresh 读取一致快照；必要时阻塞 Agent Invocation，直到相关 State Commit 完成                   |
| Quality Gate Arbiter             | Gate 执行期间可设置 Gate Lock / No-Go Barrier，避免未通过 Gate 的对象继续提交                               |
| Trace Replay Audit               | 记录所有锁事件、等待、冲突、重排、降级；Replay 时按 Trace 复现锁顺序                                               |
| Permission Runtime               | 检查谁可以申请何种锁、锁定何种资源、是否允许阻断或抢占                                                             |
| Artifact Store / Object Registry | 管理 Artifact 写入锁、对象版本锁；不直接处理 Artifact 内容                                                 |

---

## 4. 模块核心职责

| 职责                       | 说明                                                | 输入                                                 | 输出                                  | 触发时机               | 下游影响                                 |
| ------------------------ | ------------------------------------------------- | -------------------------------------------------- | ----------------------------------- | ------------------ | ------------------------------------ |
| Stage 执行锁管理              | 防止同一 Stage 被重复启动、重复完成或并发关闭                        | meeting_id, stage_id, stage_status                 | stage_lock_token / block            | Stage 启动前、完成前      | 影响 Controller 是否启动/完成 Stage          |
| Turn 并发窗口管理              | 控制 Turn Mode 中允许并发调用的 Agent 数量与顺序屏障               | turn_policy, agent_list, concurrency_limit         | invocation_plan / turn_barrier      | Turn 开始前           | 影响 Agent Invocation Scheduler        |
| Agent Invocation Slot 管理 | 防止同一 Agent 在同一 Stage / Turn 中被非法重复调用              | agent_id, stage_id, turn_id, invocation_reason     | invocation_lock_token / wait / skip | Agent 调用前          | 影响 Agent Invocation Gateway          |
| Message 幂等锁              | 防止同一 Agent Output 被重复 Normalized、重复生成 Message     | output_id, message_key                             | idempotency_lock / duplicate_result | Agent 输出后          | 影响 Message System                    |
| Event Queue 消费锁          | 防止同一 Event 被多个消费者重复处理                             | event_id, event_type, consumer_id                  | event_processing_lock               | Event 入队后、消费前      | 影响 Event Service                     |
| Action / Patch 写入锁       | 对 State Patch 目标路径加锁，避免并发写冲突                      | action_proposal, state_patch_proposal, state_paths | write_lock_token / conflict         | State Patch 提交前    | 影响 State Transaction 与 Commit        |
| Context Read Snapshot 锁  | 保证 Agent Context View 基于稳定 State 版本生成             | context_request, required_state_refs               | read_snapshot_token                 | Context Refresh 前  | 影响 Context Manager 与 Agent 输入        |
| Quality Gate Barrier     | Gate 校验对象期间阻断后续提交或 Stage 完成                       | gate_request, target_object_refs                   | gate_barrier_token                  | Quality Gate 前     | 影响 Stage 完成、Action Commit            |
| Memory Commit 锁          | 防止失败 Patch、未确认 Stage Output 或重复对象写入 Memory        | memory_commit_request, object_refs                 | memory_lock_token                   | Memory Commit 前    | 影响 Memory System                     |
| Trace 顺序记录               | 记录 acquire、wait、release、conflict、timeout、rollback | lock_operation, trace_context                      | trace_record                        | 所有锁操作              | 支持 Replay / Audit                    |
| Deadlock / Timeout 检测    | 检测等待环、长时间持锁、资源饥饿                                  | lock_graph, wait_queue                             | interrupt / degrade / terminate     | Runtime tick 或锁等待中 | 影响 Event Handling 与 Interrupt Policy |
| Replay 锁序复现              | Replay 时根据 Trace 强制执行原始锁顺序                        | replay_trace, lock_records                         | replay_lock_schedule                | Replay / Debug     | 保证审计可复现                              |

---

## 5. 模块不负责什么

| 不负责事项                  | 应由谁负责                                      | 边界说明                                 |
| ---------------------- | ------------------------------------------ | ------------------------------------ |
| 不解析 Agent 自然语言输出       | Agent Output Normalizer                    | Lock Manager 只防止重复处理，不做语义解析          |
| 不决定 Message Routing 语义 | Message System / Routing Rule              | 它只保证路由写入和派发顺序                        |
| 不把 Message 转 Event     | Message-to-Event Converter                 | 它只锁定转换过程，防止重复转换                      |
| 不决定 Event 如何响应         | Event Service / Event Handling Policy      | 它只控制 Event 消费互斥和顺序                   |
| 不生成业务 Action           | Action Pipeline                            | 它只控制 Action 是否可安全进入下一步               |
| 不直接修改 State            | State Transaction / State Management Agent | 它只能发放写锁和生成 lock_state_patch proposal |
| 不判断内容质量                | Quality Gate Arbiter                       | 它只在 Gate 执行期间设置 Barrier              |
| 不做权限最终解释               | Permission Runtime                         | 它调用权限检查，不内置复杂权限规则                    |
| 不生成 Stage Output 内容    | Stage Output Builder                       | 它只防止 Stage Output 重复提交或半提交           |
| 不负责长期记忆策略              | Memory System                              | 它只管理 Memory Commit 并发                |
| 不做 Runtime Patch 影响分析  | Runtime Patch / Impact Analysis            | 它只在 Patch 生效前提供锁定和阻断                 |
| MVP 不做分布式锁             | 后续扩展                                       | MVP 可先做单进程 / 单实例内存锁                  |

不能让它做太多，否则会变成新的“隐藏 Controller”。它的核心边界是：

```text
决定是否可以并发执行 / 等待 / 阻断 / 降级
不决定业务语义是否正确
不直接改写业务状态
不替代 Controller 调度
```

---

## 6. 核心概念与数据对象

| 概念                       | 定义                                                     | 作用                            | 生命周期              | 是否入 State       | 是否入 Memory | 是否进入 Trace | 是否用户可见   |
| ------------------------ | ------------------------------------------------------ | ----------------------------- | ----------------- | --------------- | ---------- | ---------- | -------- |
| Lock Resource            | 被锁定的运行时资源，如 stage、turn、agent、state_path、event、artifact | 锁定目标                          | Runtime 临时，可持久化摘要 | 部分进入 Lock State | 否          | 是          | 否        |
| Lock Scope               | 锁作用域，如 meeting / stage / turn / agent / state_path     | 决定锁冲突范围                       | Runtime           | 是，摘要            | 否          | 是          | 否        |
| Lock Token               | 成功获取锁后的令牌                                              | 后续释放、校验、提交凭证                  | Runtime 临时        | 可进入 State 引用    | 否          | 是          | 否        |
| Lock Mode                | read / write / exclusive / barrier / idempotency       | 定义锁兼容性                        | 配置 + Runtime      | 是               | 否          | 是          | 否        |
| Lock Lease               | 锁租约，带过期时间                                              | 防止永久持锁                        | Runtime           | 是               | 否          | 是          | 否        |
| Wait Queue               | 等待同一资源锁的请求队列                                           | 保证顺序与公平性                      | Runtime           | 可持久化调试摘要        | 否          | 是          | 否        |
| Conflict Set             | 当前请求与已有锁冲突的集合                                          | 判断 block / wait / degrade     | Runtime           | 否               | 否          | 是          | 否        |
| Turn Barrier             | Turn 内所有必要 Agent 输出完成前的屏障                              | 控制 Turn Output 生成             | Turn 生命周期         | 是               | 否          | 是          | 否        |
| Stage Completion Barrier | Stage 完成前必须满足的锁屏障                                      | 防止半提交 Stage 完成                | Stage 生命周期        | 是               | 否          | 是          | 否        |
| Idempotency Key          | 防止重复处理同一对象的唯一键                                         | 去重 Message/Event/Action/Patch | 对象处理周期            | 是               | 否          | 是          | 否        |
| Snapshot Token           | Context Refresh 读取一致状态快照的凭证                            | 防止读到半提交 State                 | Context 构建周期      | 可引用             | 否          | 是          | 否        |
| Commit Lock              | State / Memory / Artifact 提交锁                          | 保证写入原子性                       | 事务周期              | 是               | 否          | 是          | 否        |
| Lock Policy              | 不同会议、Stage、资源类型的锁策略配置                                  | 编译运行时锁规则                      | Manifest 生命周期     | 是               | 否          | 是          | 否        |
| Deadlock Report          | 死锁或等待环检测结果                                             | 触发 Interrupt / Rollback       | 异常周期              | 是，摘要            | 否          | 是          | 仅异常摘要可见  |
| Lock Audit Record        | Replay / Audit 使用的锁决策记录                                | 复现并发顺序                        | Trace 生命周期        | 否               | 否          | 是          | Debug 可见 |

对象层级：

```text
LockPolicy
  ├─ ResourcePolicy
  ├─ ScopePolicy
  ├─ CompatibilityMatrix
  ├─ TimeoutPolicy
  └─ DegradePolicy

LockRequest
  ├─ target_resource
  ├─ lock_mode
  ├─ requester
  ├─ trace_context
  └─ permission_snapshot

LockDecision
  ├─ granted / wait / blocked / degraded / rejected
  ├─ lock_token
  ├─ conflict_set
  ├─ controller_instruction
  └─ trace_record
```

---

## 7. 输入与输出设计

### 7.1 输入

Concurrency Lock Manager 可以接收以下输入。

| 输入                   | 说明                                                         |
| -------------------- | ---------------------------------------------------------- |
| meeting_id           | 当前 Meeting 实例                                              |
| meeting_type         | 用于加载会议类型锁策略                                                |
| stage_id             | 当前 Stage                                                   |
| turn_id              | 当前 Turn，非 Turn Mode 可为空                                    |
| agent_id             | 当前 Agent Invocation 相关 Agent                               |
| invocation_reason    | 调用原因，如 stage_required、turn_round、repair、interrupt_response |
| current_state        | 当前 State 引用或版本摘要                                           |
| current_context_view | 当前 Context View 引用                                         |
| latest_agent_output  | 最新 Agent 原始输出引用，用于幂等锁                                      |
| latest_message       | 最新 Message 引用，用于路由 / 转换锁                                   |
| latest_event         | 最新 Event 引用，用于消费锁                                          |
| action_proposal      | Action Proposal 引用                                         |
| state_patch_proposal | State Patch Proposal 引用和目标路径                               |
| permission_snapshot  | 当前请求者权限快照                                                  |
| memory_snapshot      | Memory 版本摘要                                                |
| trace_context        | 当前 trace_id、parent_span、replay_mode 等                      |

输入不是一次性都需要，而是根据调用点不同组合使用。

### 7.2 输出

| 输出                      | 说明                                                                               |
| ----------------------- | -------------------------------------------------------------------------------- |
| controller_instruction  | 给 Controller 的执行指令，如 continue、wait、block、retry_later、degrade、interrupt、terminate |
| runtime_decision        | 锁决策，如 granted、queued、conflict、timeout、duplicate                                  |
| normalized_object       | 一般不输出业务 normalized object；仅可输出 lock_normalized_resource                          |
| message                 | 通常不生成业务 Message；异常时可请求系统 Message                                                 |
| event                   | 可发布 lock_acquired、lock_conflict、lock_timeout、deadlock_detected 等 Runtime Event   |
| action_proposal         | 不生成业务 Action；可生成 lock_release_action、rollback_request_action                     |
| state_patch_proposal    | 只生成 Lock State 相关 Patch Proposal，不生成业务 State Patch                               |
| context_refresh_request | 当锁冲突或提交后需要刷新上下文时生成                                                               |
| quality_gate_request    | 当发现并发冲突可能影响质量时请求 Gate                                                            |
| memory_commit_request   | 不主动写 Memory，但可阻止或放行 Memory Commit                                                |
| trace_record            | 必须输出锁决策 Trace                                                                    |
| audit_result            | Replay / Audit 时输出锁序一致性检查结果                                                      |
| user_visible_summary    | 仅当降级、终止、需要人工审查时生成简短摘要                                                            |

---

## 8. Runtime 执行流程

### 8.1 通用流程

```text
Controller / Runtime Kernel
→ build LockRequest
→ Concurrency Lock Manager
→ validate request
→ permission check
→ resolve resource scope
→ check compatibility
→ decide grant / wait / block / degrade
→ emit runtime event
→ return controller instruction
→ later release / commit / rollback
→ trace record
```

### 8.2 Step-by-step

#### Step 1：调用方构造 LockRequest

调用方：

```text
Meeting Controller
Runtime Kernel
Stage Runtime
Turn Runtime
Agent Invocation Gateway
Event Service
State Transaction Manager
Memory Commit Pipeline
```

输入：

```text
meeting_id
stage_id
turn_id
target_resource
lock_mode
requester
reason
trace_context
```

处理：

```text
将业务对象引用转换为 Lock Resource。
```

输出：

```text
LockRequest
```

失败处理：

```text
缺少 meeting_id / resource / mode → rejected
写 Trace → 返回 Controller block 或 degrade
```

---

#### Step 2：校验请求合法性

输入：

```text
LockRequest
permission_snapshot
runtime_manifest_lock_policy
```

处理：

```text
1. 校验资源是否存在；
2. 校验 lock_mode 是否被允许；
3. 校验 requester 是否有申请锁权限；
4. 校验是否处于可锁定阶段。
```

输出：

```text
validated_lock_request
```

失败处理：

```text
权限不足 → rejected
资源非法 → block
非关键资源缺失 → degrade
```

---

#### Step 3：解析锁作用域

输入：

```text
validated_lock_request
state_paths
event_id
agent_id
stage_id
turn_id
```

处理：

```text
将请求映射为规范资源键：
meeting:{meeting_id}
stage:{stage_id}
turn:{turn_id}
agent:{agent_id}:stage:{stage_id}
state_path:/stage/candidates/*
event:{event_id}
artifact:{artifact_id}
```

输出：

```text
resolved_resource_key
```

失败处理：

```text
无法解析资源 → block，并触发 lock_resource_unresolved event
```

---

#### Step 4：兼容性检查

输入：

```text
resolved_resource_key
existing_locks
compatibility_matrix
```

处理：

```text
判断 read/write/exclusive/barrier/idempotency 是否可共存。
```

输出：

```text
conflict_set
compatibility_result
```

失败处理：

```text
有冲突 → 进入 wait / block / degrade 判断
```

---

#### Step 5：决策

输入：

```text
compatibility_result
wait_policy
timeout_policy
stage_policy
turn_policy
```

处理：

```text
根据策略返回：
- granted
- queued
- rejected
- duplicate
- conflict
- timeout
- degraded
```

输出：

```text
LockDecision
```

同步 / 异步：

| 场景                      | 执行方式              |
| ----------------------- | ----------------- |
| Agent Invocation Slot   | 同步决策              |
| State Patch Commit Lock | 同步决策              |
| Event Queue 消费锁         | 可异步排队             |
| Turn Barrier            | 异步等待              |
| Deadlock Detection      | Runtime tick 异步检测 |

---

#### Step 6：发放 Lock Token 或进入等待

输入：

```text
LockDecision
```

处理：

```text
granted → 生成 lock_token，登记 lease
queued → 进入 wait_queue
duplicate → 返回已有处理结果引用
conflict → 生成 conflict event
```

输出：

```text
lock_token / wait_handle / conflict_report
```

是否触发 Event：

```text
lock_acquired
lock_queued
lock_conflict_detected
lock_duplicate_detected
lock_timeout
```

---

#### Step 7：下游执行

获得锁后，下游执行：

```text
Agent Invocation
Message Append
Event Consume
Action Validation
State Patch Transaction
Memory Commit
Stage Output Commit
```

Lock Manager 不替代下游执行。

---

#### Step 8：释放锁 / 提交锁 / 回滚锁

输入：

```text
lock_token
execution_result
commit_result
rollback_result
```

处理：

```text
1. 校验 token；
2. 更新 lock registry；
3. 唤醒 wait_queue；
4. 写 trace；
5. 必要时触发 context_refresh_request。
```

输出：

```text
lock_released event
next_waiter_granted
trace_record
```

---

### 8.3 简化流程图

```text
Controller / Runtime Kernel
→ Build LockRequest
→ Validate Request
→ Permission Check
→ Resolve Resource Scope
→ Check Existing Locks
→ Decide Grant / Wait / Block / Degrade
→ Emit Lock Event
→ Return ControllerInstruction
→ Downstream Executes
→ Release / Commit / Rollback Lock
→ Trace / Replay Record
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 目的                                    |
| -------------------- | ---- | ------------------------------------- |
| Meeting 创建时          | 可选   | 初始化 meeting-level lock registry       |
| Runtime Manifest 编译时 | 是    | 编译 Lock Policy                        |
| Stage 启动前            | 是    | 获取 Stage Execution Lock               |
| Agent 调用前            | 是    | 获取 Invocation Slot                    |
| Agent 输出后            | 是    | 获取 Output Processing Idempotency Lock |
| Message 生成后          | 可选   | 防止重复路由或重复转换                           |
| Event 进入队列后          | 是    | 管理 Event 消费锁                          |
| Action 生成后           | 是    | 控制 Action 进入 Patch Pipeline           |
| State Patch 提交前      | 必须   | 获取目标 State Path 写锁                    |
| Stage 完成前            | 必须   | 检查 Stage Completion Barrier           |
| Final Output 前       | 必须   | 防止未完成 Commit 进入最终输出                   |
| Interrupt 发生时        | 是    | 抢占、释放或冻结相关锁                           |
| Replay / Debug 时     | 是    | 按 Trace 复现锁序                          |

---

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
lock_request:
  request_id: "lock_req_7821"
  meeting_id: "meeting_001"
  meeting_type: "red_team_review"
  stage_id: "stage_risk_challenge"
  turn_id: "turn_02"
  requester:
    type: "runtime_component"
    id: "state_transaction_manager"
  reason: "state_patch_commit"
  target:
    resource_type: "state_path"
    resource_key: "/stage/stage_risk_challenge/risks"
    state_version: 17
  lock_mode: "write"
  expected_duration_ms: 3000
  permission_snapshot_ref: "perm_snap_921"
  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_action_333"
    replay_mode: false
```

---

### 9.3 它返回什么结果：YAML 示例

```yaml
lock_decision:
  request_id: "lock_req_7821"
  decision: "granted"
  controller_instruction: "continue"
  lock_token:
    token_id: "lock_token_551"
    resource_key: "/stage/stage_risk_challenge/risks"
    lock_mode: "write"
    lease_until: "2026-06-29T09:31:10Z"
    owner:
      type: "runtime_component"
      id: "state_transaction_manager"
  conflict_set: []
  emitted_events:
    - event_id: "event_lock_acquired_551"
      type: "runtime.lock_acquired"
  trace_record_ref: "trace_lock_551"
```

冲突返回：

```yaml
lock_decision:
  request_id: "lock_req_7822"
  decision: "queued"
  controller_instruction: "wait"
  wait_handle:
    wait_id: "wait_204"
    queue_position: 2
    timeout_ms: 5000
  conflict_set:
    - lock_token_id: "lock_token_551"
      owner_id: "state_transaction_manager"
      resource_key: "/stage/stage_risk_challenge/risks"
      lock_mode: "write"
  emitted_events:
    - event_id: "event_lock_queued_204"
      type: "runtime.lock_queued"
  trace_record_ref: "trace_lock_552"
```

---

### 9.4 Controller 如何解释它的结果

| 模块返回结果            | Controller 行为                                           |
| ----------------- | ------------------------------------------------------- |
| granted           | 继续执行当前步骤                                                |
| queued            | 暂停当前任务，将其挂入 Runtime wait queue                          |
| duplicate         | 跳过重复处理，复用已有结果                                           |
| rejected          | 阻断当前操作，记录失败，必要时触发降级                                     |
| conflict          | 调用 Conflict / Quality Gate / State Transaction 策略       |
| timeout           | 触发 Interrupt Policy；视场景 retry_later、degrade 或 terminate |
| degraded          | 继续 Stage，但标记 degraded，并写入 Stage State / Output          |
| barrier_active    | 不允许 Stage / Turn 完成，等待屏障释放                              |
| deadlock_detected | Controller 触发中断、释放低优先级锁或终止 Meeting                      |
| replay_mismatch   | Replay 停止，并生成 Audit Failure                             |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                          |
| ----------------------- | ----------------------------------------------------------- |
| 是否读取 Message            | 读取 Message 引用、message_id、source_output_id、routing_status    |
| 是否生成 Message            | 不生成业务 Message；仅可请求系统生成 runtime.lock_conflict_message        |
| 是否修改 Message            | 不修改 Message 内容；可通过 State Patch 更新 message_processing_status |
| 是否决定 Message Routing    | 不决定语义路由；只控制同一 Message 的路由过程是否重复执行                           |
| 是否影响 Message Visibility | 不决定可见性；但可阻止未提交 / 未验证 Message 进入可见队列                         |
| 是否影响 Message-to-Event   | 是，提供 idempotency lock，防止同一 Message 重复转 Event                |

Message 相关锁：

```text
message_append_lock
message_route_lock
message_to_event_idempotency_lock
message_visibility_publish_lock
```

---

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                          |
| --------------------- | --------------------------------------------------------------------------- |
| 是否订阅 Event            | 订阅 runtime、state、transaction、interrupt、quality_gate 相关 Event                |
| 是否发布 Event            | 发布 lock_acquired、lock_released、lock_conflict、lock_timeout、deadlock_detected |
| 是否阻断 Event            | 不阻断 Event 入队，但可阻断 Event 消费                                                  |
| 是否重排 Event            | 可以根据 Stage / Turn / causal_order 对 Event 消费排队                               |
| 是否触发 Interrupt        | 超时、死锁、关键资源冲突可触发 interrupt_request                                           |
| 是否交给 Event Service 处理 | 是，所有发布 Event 进入 Event Service                                               |

Event 层规则：

```text
Event 入队可以并发
Event 消费必须受 lock + idempotency 控制
Event 产生 Action 前必须确认 event_processing_lock
```

---

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                           |
| -------------------------------------- | ------------------------------------------------------------ |
| 是否生成 Action                            | 不生成业务 Action；可生成 runtime action，如 release_lock、rollback_lock |
| 是否校验 Action                            | 不做业务校验；校验 Action 是否会导致并发冲突                                   |
| 是否将 Event 转为 Action                    | 不负责                                                          |
| 是否判断 Action 是否越权                       | 调用 Permission Runtime 判断 requester 是否可申请对应锁                  |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是；没有写锁的 Action 不能进入 State Patch Proposal Commit              |

Action 进入 Patch Pipeline 前必须满足：

```text
Action Validated
→ Permission Checked
→ Lock Granted
→ State Version Matched
→ Transaction Opened
```

---

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                            |
| ---------------- | ------------------------------------------------------------- |
| 是否生成 Patch       | 仅生成 Lock State / Runtime Status 相关 Patch Proposal             |
| 是否校验 Patch       | 校验 Patch 目标路径是否与已有锁冲突                                         |
| 是否合并 Patch       | 不合并业务 Patch；只可建议 Patch 排队或拆分                                  |
| 是否回滚 Patch       | 不执行回滚；触发 State Transaction Manager 回滚                         |
| 是否触发 Transaction | 是，写锁获得后可允许 Transaction Open                                   |
| 是否写入 State       | 不直接写；通过 State Patch Pipeline 写入 lock status / degraded marker |

受影响 State：

| State 类型      | 影响方式                                      |
| ------------- | ----------------------------------------- |
| Meeting State | 记录全局 lock summary、degraded concurrency 状态 |
| Stage State   | 记录 Stage lock、barrier、completion wait     |
| Turn State    | 记录 Turn barrier、pending agent outputs     |
| Agent State   | 记录 invocation in-flight 状态                |
| Context State | 记录 snapshot token、context blocked reason  |
| Memory State  | 记录 memory commit lock 状态                  |
| Output State  | 防止 Stage Output / Final Output 重复提交       |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

Concurrency Lock Manager 不生成 Context View，但影响 Context Refresh。

| 问题                         | 设计                                                          |
| -------------------------- | ----------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，Context Manager 刷新前申请 read snapshot lock                  |
| 是否生成 Context View          | 否                                                           |
| 是否裁剪上下文                    | 否，由 Context Manager / Budget Manager 负责                     |
| 是否使用 Context Budget        | 不直接使用；但可阻断超预算修复期间的并发调用                                      |
| 是否依赖 Visibility Permission | 是，锁申请前需要确认 requester 是否可读目标 State / Message                 |
| 是否防止信息越界                   | 间接防止：只允许基于 committed snapshot 构造 Context                    |
| 是否影响 Agent Invocation      | 是；若 Context 依赖的 State 正在写入，Agent Invocation 需 wait 或使用旧快照降级 |

Context 安全规则：

```text
Agent Invocation 不允许读取 half-committed State
Context View 必须绑定 state_version
Context View 必须绑定 snapshot_token
snapshot_token 必须进入 Trace
```

---

### 11.2 Memory

| 问题                   | 设计                                                                        |
| -------------------- | ------------------------------------------------------------------------- |
| 读取哪些 Memory          | 读取 memory_snapshot version，不读取具体长期记忆内容                                    |
| 写入哪些 Memory          | 不直接写 Memory                                                               |
| 哪些只进临时 Memory        | lock wait、barrier pending、in-flight invocation 不进长期 Memory                |
| 哪些进入长期 Memory        | 一般不进入长期 Memory；只有 Stage degraded reason 可能经 Memory Commit Pipeline 进入摘要记忆 |
| 哪些只进入 Trace          | lock acquire/release/conflict/timeout/deadlock                            |
| Memory Commit 时机     | State Commit 成功、Quality Gate 通过、Output Builder 完成后                        |
| Memory Commit 失败是否降级 | 是；Memory Commit 锁失败通常不终止 Stage，但标记 memory_degraded                        |

Memory Commit 必须满足：

```text
State Transaction committed
→ Output object finalized
→ Memory Commit Lock granted
→ Memory Permission Check passed
→ Memory Commit
→ Trace Record
```

---

## 12. 和 Permission / Capability 的关系

Concurrency Lock Manager 必须调用 Permission Runtime，而不是自己内置权限系统。

### 12.1 权限检查内容

| 检查项                   | 说明                                     |
| --------------------- | -------------------------------------- |
| Agent Capability      | Agent 是否允许被并发调用、是否可访问该 Stage / Context |
| Service Capability    | Service 是否允许申请 state_path write lock   |
| Runtime Capability    | Runtime Component 是否允许抢占、释放、回滚锁        |
| Visibility Permission | 读锁是否会暴露不可见状态                           |
| Action Permission     | Action 是否允许锁定目标资源                      |
| Lock Admin Permission | 是否允许强制释放 / 抢占锁                         |

### 12.2 权限表

| 操作                               | 所需权限                               | 失败处理                     |
| -------------------------------- | ---------------------------------- | ------------------------ |
| acquire_stage_execution_lock     | runtime.stage.execute              | block                    |
| acquire_turn_barrier             | runtime.turn.manage                | block                    |
| acquire_agent_invocation_lock    | agent.invoke + stage.agent.allowed | skip / block             |
| acquire_message_route_lock       | message.route                      | block                    |
| acquire_event_processing_lock    | event.consume                      | skip                     |
| acquire_state_read_snapshot_lock | state.read + visibility.allowed    | degrade 或 block          |
| acquire_state_write_lock         | state.write + action.allowed       | block                    |
| acquire_memory_commit_lock       | memory.commit                      | degrade                  |
| acquire_output_commit_lock       | output.commit                      | block                    |
| force_release_lock               | runtime.lock.admin                 | human review / terminate |
| replay_lock_schedule             | trace.replay                       | block                    |
| inspect_lock_registry            | runtime.debug                      | block                    |

权限不足处理策略：

```text
关键写入 → block
非关键 Memory Commit → degrade
非法 Agent 调用 → skip
疑似越权抢占 → human review
Replay 权限不足 → terminate replay
```

---

## 13. 和 Quality Gate 的关系

Concurrency Lock Manager 不替代 Quality Gate，但它为 Gate 提供过程化屏障。

### 13.1 Gate 作用

| Gate                    | 检查内容                                         | 触发时机               | 失败处理                       |
| ----------------------- | -------------------------------------------- | ------------------ | -------------------------- |
| Lock Request Gate       | 请求是否完整、资源是否存在、mode 是否合法                      | 每次申请锁              | reject / block             |
| Concurrent Write Gate   | 多个 Patch 是否写同一路径或互斥路径                        | State Patch 提交前    | wait / conflict / rollback |
| Context Snapshot Gate   | Context 是否基于稳定 committed state               | Agent Invocation 前 | refresh / wait / degrade   |
| Event Idempotency Gate  | Event 是否已处理或正在处理                             | Event 消费前          | duplicate skip             |
| Stage Completion Gate   | 是否仍有 pending lock、pending patch、pending gate | Stage 完成前          | block completion           |
| Memory Commit Gate      | Memory 是否对应已提交 State / Output                | Memory Commit 前    | degrade memory             |
| Deadlock Gate           | 是否存在等待环或超时锁                                  | Runtime tick       | interrupt / terminate      |
| Replay Consistency Gate | Replay 锁序是否与 Trace 一致                        | Replay 时           | stop replay / audit fail   |

### 13.2 Gate 失败后处理

| 失败类型       | 处理                                |
| ---------- | --------------------------------- |
| 可等待冲突      | wait queue                        |
| 可修复冲突      | repair lock request / split patch |
| 非关键失败      | degrade                           |
| 越权失败       | block                             |
| 死锁         | interrupt / rollback / terminate  |
| Replay 不一致 | audit fail                        |

是否影响 Final Output：

```text
如果发生 degraded / conflict / rollback / memory_commit_failed，
Final Output 必须包含 degraded_summary 或 runtime_warning。
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

必须记录：

```text
lock_request_received
lock_request_validated
permission_checked
resource_resolved
conflict_checked
lock_decision_made
lock_acquired
lock_queued
lock_released
lock_timeout
deadlock_detected
lock_force_released
lock_replay_matched
lock_replay_mismatch
```

### 14.2 Trace 粒度

| 粒度              | 说明                                   |
| --------------- | ------------------------------------ |
| 每次 lock request | 记录输入摘要                               |
| 每次 decision     | 记录 grant / wait / block / degrade 原因 |
| 每次 release      | 记录持锁时间、执行结果                          |
| 每次 conflict     | 记录冲突资源、冲突 owner                      |
| 每次 timeout      | 记录超时策略                               |
| 每次 replay       | 记录是否复现原顺序                            |

### 14.3 Replay 复现方式

Replay 时不重新根据真实并发抢锁，而是：

```text
读取 Trace Lock Schedule
→ 按原 lock acquire 顺序执行
→ 校验资源、版本、owner 是否一致
→ 如果不一致，生成 replay_mismatch
→ 停止或进入审计模式
```

### 14.4 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_abc"
  span_id: "span_lock_551"
  parent_span_id: "span_action_333"
  module: "concurrency_lock_manager"
  event_type: "lock_acquired"
  timestamp: "2026-06-29T09:31:04Z"
  meeting_id: "meeting_001"
  stage_id: "stage_risk_challenge"
  turn_id: "turn_02"
  requester:
    type: "runtime_component"
    id: "state_transaction_manager"
  lock_request:
    request_id: "lock_req_7821"
    resource_type: "state_path"
    resource_key: "/stage/stage_risk_challenge/risks"
    mode: "write"
  decision:
    result: "granted"
    reason: "no_conflicting_write_lock"
    conflict_set: []
  permission:
    checked: true
    result: "passed"
    snapshot_ref: "perm_snap_921"
  state_version:
    expected: 17
    actual: 17
  output:
    lock_token_id: "lock_token_551"
    lease_ms: 3000
  replay:
    order_index: 184
    deterministic: true
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                   | 处理方式                                             | 是否中断   | 是否降级 | 是否写 Trace     | 是否用户可见   |
| --------------- | -------------------------------------- | ------------------------------------------------ | ------ | ---- | ------------- | -------- |
| 输入缺失            | schema validate                        | reject request                                   | 否      | 视场景  | 是             | 否        |
| 输出不合规           | decision schema validate               | block module result                              | 是，关键路径 | 是    | 是             | 否        |
| Message 无法解析    | Message Processor 返回 error             | lock release + message_failed event              | 否      | 是    | 是             | 仅最终摘要    |
| Event 无法处理      | Event Service error                    | release event lock + mark failed                 | 否      | 可降级  | 是             | 否        |
| Action 越权       | Permission Runtime                     | reject + action_blocked                          | 否      | 视场景  | 是             | 可能可见     |
| State Patch 冲突  | write lock conflict / version mismatch | wait / rollback / conflict gate                  | 可能     | 可能   | 是             | 异常摘要可见   |
| Context 超预算     | Context Budget Manager                 | wait refresh / use degraded snapshot             | 否      | 是    | 是             | 最终摘要可见   |
| Memory 写入失败     | Memory Commit Pipeline                 | release lock + memory_degraded                   | 否      | 是    | 是             | 最终摘要可见   |
| Quality Gate 失败 | Quality Gate Arbiter                   | barrier remains / repair / no-go                 | 可能     | 可能   | 是             | 是        |
| 并发冲突            | compatibility check                    | queue / reject / split / degrade                 | 可能     | 可能   | 是             | 异常摘要可见   |
| 权限不足            | Permission check                       | block / skip / human review                      | 可能     | 可能   | 是             | 可能       |
| Trace 写入失败      | Trace Service error                    | fail-closed for critical commit                  | 可能     | 否    | 尝试本地 fallback | 仅系统错误    |
| Runtime 超时      | lease timeout / wait timeout           | interrupt / force release / terminate            | 可能     | 可能   | 是             | 是        |
| 死锁              | wait graph cycle                       | release low priority lock / rollback / terminate | 是      | 是    | 是             | 是        |
| Lock Token 失效   | token lease check                      | reject downstream commit                         | 是，写路径  | 否    | 是             | 否        |
| Replay 顺序不一致    | replay audit compare                   | stop replay + audit fail                         | 是      | 否    | 是             | Debug 可见 |

---

## 16. 数据结构设计

### 16.1 LockPolicy

```yaml
lock_policy:
  policy_id: string              # 策略 ID，来自 Runtime Manifest
  meeting_type: string           # 适用会议类型
  scope:                         # 策略作用域
    meeting: boolean             # 是否启用 meeting-level lock
    stage: boolean               # 是否启用 stage-level lock
    turn: boolean                # 是否启用 turn-level lock
    state_path: boolean          # 是否启用 state path lock
  resource_rules:
    - resource_type: string      # stage / turn / agent / message / event / state_path / memory / artifact
      default_mode: string       # read / write / exclusive / barrier / idempotency
      timeout_ms: number         # 默认等待超时
      max_concurrency: number    # 允许并发数量
      conflict_strategy: string  # wait / block / degrade / split / rollback
  compatibility_matrix:
    read_read: "compatible"      # read 和 read 可共存
    read_write: "conflict"       # read 和 write 是否冲突
    write_write: "conflict"      # write 和 write 是否冲突
    barrier_any: "conflict"      # barrier 与任何锁冲突
  persisted_as: "state-persisted" # 策略进入 Runtime Manifest / Meeting State
```

---

### 16.2 LockRequest

```yaml
lock_request:
  request_id: string             # 本次锁请求 ID
  meeting_id: string             # Meeting 实例 ID
  stage_id: string               # Stage ID
  turn_id: string | null         # Turn ID，非 Turn Mode 为空
  requester:
    type: string                 # controller / runtime_component / service_agent / pipeline
    id: string                   # 调用方 ID
  reason: string                 # stage_start / agent_invoke / state_patch_commit 等
  target:
    resource_type: string        # 被锁资源类型
    resource_key: string         # 规范化资源 key
    expected_version: number     # 期望版本，用于乐观锁
  lock_mode: string              # read / write / exclusive / barrier / idempotency
  lease:
    requested_ms: number         # 期望持锁时间
    auto_release: boolean        # 是否自动释放
  permission_snapshot_ref: string # 权限快照引用
  trace_context:
    trace_id: string
    parent_span_id: string
    replay_mode: boolean
  persisted_as: "runtime-only + trace-only"
```

---

### 16.3 LockDecision

```yaml
lock_decision:
  request_id: string             # 对应 LockRequest
  decision: string               # granted / queued / rejected / duplicate / conflict / timeout / degraded
  controller_instruction: string # continue / wait / block / skip / degrade / interrupt / terminate
  lock_token:
    token_id: string | null      # granted 时存在
    resource_key: string | null
    lock_mode: string | null
    owner_id: string | null
    lease_until: string | null
  wait_handle:
    wait_id: string | null       # queued 时存在
    queue_position: number | null
    timeout_ms: number | null
  conflict_set:
    - resource_key: string
      owner_id: string
      lock_mode: string
      token_id: string
  emitted_events:
    - event_id: string
      type: string
  trace_record_ref: string
  persisted_as: "trace-only + partial state-persisted"
```

---

### 16.4 LockRegistryState

```yaml
lock_registry_state:
  meeting_id: string             # 当前 Meeting
  active_locks:
    - token_id: string           # 活跃锁 token
      resource_key: string       # 锁定资源
      mode: string               # 锁模式
      owner_id: string           # 持有者
      acquired_at: string        # 获取时间
      lease_until: string        # 过期时间
      stage_id: string | null
      turn_id: string | null
  wait_queues:
    - resource_key: string
      waiters:
        - request_id: string
          requester_id: string
          requested_mode: string
          queued_at: string
          timeout_ms: number
  barriers:
    - barrier_id: string
      scope: string              # stage / turn / gate / output
      required_refs: string[]    # 屏障等待对象
      satisfied_refs: string[]   # 已满足对象
      status: string             # active / released / failed
  persisted_as: "state-persisted"
```

---

### 16.5 LockAuditResult

```yaml
lock_audit_result:
  audit_id: string               # 审计 ID
  meeting_id: string
  trace_id: string
  replay_mode: boolean
  checked_records: number        # 检查的锁记录数量
  mismatches:
    - order_index: number
      expected_token: string
      actual_token: string
      reason: string
  result: string                 # passed / failed / partial
  recommendations:
    - string                     # 调试建议，不进入 Agent Context
  persisted_as: "trace-only"
```

---

## 17. API / Interface 设计

| API                                      | 输入                              | 输出                 | 调用方                                      | 失败处理                     |
| ---------------------------------------- | ------------------------------- | ------------------ | ---------------------------------------- | ------------------------ |
| compile_lock_policy(manifest)            | Runtime Manifest                | LockPolicy         | Runtime Manifest Compiler                | 编译失败则 Meeting 不启动        |
| acquire_stage_lock(request)              | meeting_id, stage_id            | LockDecision       | Meeting Controller                       | rejected 则 Stage 不启动     |
| acquire_turn_barrier(request)            | turn_id, required_agent_outputs | BarrierDecision    | Turn Runtime                             | 超时则 Turn degraded        |
| acquire_invocation_slot(request)         | agent_id, stage_id, turn_id     | LockDecision       | Agent Invocation Gateway                 | conflict 则 wait / skip   |
| acquire_message_processing_lock(request) | output_id, message_id           | LockDecision       | Agent Output Normalizer / Message System | duplicate 则复用结果          |
| acquire_event_processing_lock(request)   | event_id, consumer_id           | LockDecision       | Event Service                            | duplicate skip           |
| acquire_state_patch_lock(request)        | patch_id, state_paths           | LockDecision       | State Transaction Manager                | conflict wait / block    |
| acquire_context_snapshot_lock(request)   | context_request, state_refs     | SnapshotDecision   | Context Manager                          | wait / degraded snapshot |
| acquire_memory_commit_lock(request)      | memory_commit_request           | LockDecision       | Memory Commit Pipeline                   | fail → memory_degraded   |
| release_lock(token, result)              | lock_token, execution_result    | ReleaseResult      | 所有持锁组件                                   | token 无效则 trace error    |
| extend_lock_lease(token, duration)       | token_id, duration              | LeaseDecision      | Runtime Kernel                           | 超限则 interrupt            |
| detect_deadlock(meeting_id)              | lock_registry                   | DeadlockReport     | Runtime Tick                             | deadlock → interrupt     |
| audit_lock_trace(trace_id)               | trace records                   | LockAuditResult    | Trace Replay Audit                       | mismatch → audit fail    |
| force_release_lock(token, reason)        | admin permission, token         | ForceReleaseResult | Interrupt Policy / Admin                 | 权限不足 human review        |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                     | 特殊规则                                       | 输出影响                   |
| ------ | ------------------------------------------ | ------------------------------------------ | ---------------------- |
| 创意推进   | 支持多个 Agent 并发生成候选创意，但候选池写入需加锁              | candidates append 可并发收集，merge 串行           | 防止候选重复、丢失              |
| 方案评审   | 保证评审意见、风险、评分写入顺序一致                         | score / risk / decision 路径写锁严格             | 影响 Stage Output 的评审可信度 |
| 红队挑战会议 | 强依赖冲突锁，红队风险不能被蓝队通过结论覆盖                     | high_risk barrier 未释放前不能 approved          | 可能阻止 Stage 完成          |
| 剧情推演   | 控制世界状态、角色状态、时间线状态写入顺序                      | timeline / world_state 强写锁                 | 防止剧情因并发写入崩坏            |
| 决策会议   | 保证 decision、assumption、evidence、vote 的提交一致 | decision finalization exclusive lock       | 防止重复决策或半提交决策           |
| 历史人物扮演 | 限制角色认知状态并发更新                               | character_knowledge read snapshot lock     | 防止认知越界                 |
| 沙盒推演   | 管理多分支、多实体状态并发更新                            | branch-level lock，后续扩展 timeline lock       | 输出需标注分支一致性             |
| 头脑风暴   | 允许高并发发散，但收敛阶段加 barrier                     | divergence 松，convergence 严                 | 防止收敛结果漏 Agent          |
| 小说人物模拟 | 角色心理、关系、事件状态需要严格写锁                         | character_state / relationship_state 分区锁   | 防止人物状态漂移               |
| 宣发方案评价 | 多维评分、受众反馈、风险判断并发收集                         | score path append lock + final output lock | 输出更稳定、可追溯              |

适配方式不是重新设计系统，而是通过：

```text
Meeting Type Template
→ Runtime Manifest
→ Lock Policy
→ Stage Contract
→ Turn Policy
→ State Path Contract
→ Quality Gate Contract
```

最依赖本模块的会议类型：

```text
红队挑战会议
决策会议
沙盒推演
剧情推演
小说人物模拟
方案评审
```

---

## 19. 运行示例

### 示例一：正常路径

```text
输入：
Meeting Type = 方案评审
Stage = 多 Agent 并发评审
Turn = turn_01
Agents = 技术评审 Agent、市场评审 Agent、风险评审 Agent
```

当前 Stage：

```text
stage_solution_review
```

触发原因：

```text
Turn Runtime 准备并发调用 3 个 Participant Agent。
```

模块处理过程：

```text
1. Controller 请求 Turn Barrier；
2. Lock Manager 创建 turn_barrier，等待 3 个 agent_output_ref；
3. Agent Invocation Gateway 分别申请 invocation slot；
4. 三个 Agent 并发执行；
5. 每个输出完成后，Output Normalizer 申请 output idempotency lock；
6. Message System 生成 Message；
7. Event Service 生成 review_message_created event；
8. Action Pipeline 生成 score_patch / risk_patch；
9. State Transaction Manager 为各自 state_path 申请 write lock；
10. 不同路径可并发提交；
11. Turn Barrier 满足；
12. Controller 生成 Turn Output；
13. Stage Completion Gate 通过。
```

输出对象：

```yaml
lock_summary:
  turn_barrier: "released"
  agent_invocations:
    - agent_id: "tech_reviewer"
      status: "completed"
    - agent_id: "market_reviewer"
      status: "completed"
    - agent_id: "risk_reviewer"
      status: "completed"
  state_patch_commits:
    - path: "/stage/reviews/tech"
      status: "committed"
    - path: "/stage/reviews/market"
      status: "committed"
    - path: "/stage/reviews/risk"
      status: "committed"
```

对 Controller 的影响：

```text
Controller 继续 Stage，允许生成 Turn Output。
```

对 State / Memory / Trace 的影响：

```text
State:
- 写入 reviews
- 写入 turn_output_ref

Memory:
- Stage 完成后再进入 Memory Commit

Trace:
- 记录每个 invocation lock、patch lock、barrier release
```

最终结果：

```text
Stage 正常完成，输出包含三类评审意见，顺序可 Replay。
```

---

### 示例二：异常 / 冲突 / 降级路径

```text
输入：
Meeting Type = 红队挑战会议
Stage = 风险挑战与通过判定
Agent A = 红队 Agent
Agent B = 方案 Owner Agent
```

当前 Stage：

```text
stage_red_team_challenge
```

触发原因：

```text
两个 Agent 输出同时产生 State Patch：
- 红队 Agent 要写 /stage/decision/status = blocked
- Owner Agent 要写 /stage/decision/status = approved
```

模块处理过程：

```text
1. Patch A 申请 /stage/decision/status write lock；
2. Patch A 获得锁并进入 Transaction；
3. Patch B 同时申请同一路径 write lock；
4. Lock Manager 检测 write-write conflict；
5. 根据 red_team_review LockPolicy：
   - high_risk / decision.status 是 critical path；
   - 不允许覆盖；
   - Patch B queued；
6. Patch A Commit 后触发 Quality Gate；
7. Gate 发现 high_risk 未解决；
8. Stage Completion Barrier 保持 active；
9. Patch B 被重新校验，因 high_risk barrier active，不能 approved；
10. Controller 将 Stage 标记 degraded / blocked_by_risk。
```

输出对象：

```yaml
lock_decision:
  decision: "conflict"
  controller_instruction: "wait_then_quality_gate"
  conflict_set:
    - resource_key: "/stage/decision/status"
      owner_id: "patch_red_team_block"
      mode: "write"
  emitted_events:
    - type: "runtime.lock_conflict_detected"
    - type: "quality_gate.required"
```

对 Controller 的影响：

```text
Controller 不允许 Stage 直接完成；
Controller 触发风险处理 Stage 或将当前 Stage 标记为 blocked。
```

对 State / Memory / Trace 的影响：

```text
State:
- decision.status 不被 approved 覆盖；
- stage.degraded_reason = "high_risk_conflict_unresolved"

Memory:
- 不写入长期 approved 结论；
- 可写入风险摘要，前提是 Memory Commit Gate 通过

Trace:
- 记录 write-write conflict；
- 记录 Quality Gate barrier；
- 记录 Patch B 被阻断原因。
```

最终结果：

```text
Stage 未正常通过，Final Output 必须显示：
“方案存在未解决高风险，因此未进入 approved 状态。”
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Stage execution lock
2. Agent invocation idempotency lock
3. Message / Event processing idempotency key
4. State path write lock
5. Turn barrier
6. Stage completion barrier
7. Lock timeout
8. Lock trace record
9. Permission Runtime 基础接入
10. State Transaction 前置锁检查
```

### 20.2 MVP 可以不做

```text
1. 分布式锁
2. 复杂死锁图检测
3. 多分支 Timeline lock
4. Artifact 细粒度对象锁
5. 自动 Patch 拆分
6. 锁可视化 UI
7. Replay 强制调度器
8. 锁优先级抢占
9. 多租户跨 Meeting 锁
10. 长期 Memory 级锁压缩
```

### 20.3 MVP 数据结构

```yaml
mvp_lock:
  token_id: string
  meeting_id: string
  scope: "stage|turn|agent|message|event|state_path|memory|output"
  resource_key: string
  mode: "read|write|exclusive|barrier|idempotency"
  owner_id: string
  status: "active|released|expired"
  acquired_at: string
  lease_until: string

mvp_lock_request:
  request_id: string
  meeting_id: string
  stage_id: string
  resource_key: string
  mode: string
  owner_id: string
  reason: string
  trace_id: string

mvp_lock_decision:
  request_id: string
  decision: "granted|queued|rejected|duplicate|timeout"
  controller_instruction: "continue|wait|block|skip|degrade"
  token_id: string | null
  reason: string
```

### 20.4 MVP Runtime 流程

```text
Controller
→ acquire_stage_lock
→ Stage starts
→ Turn Runtime creates barrier
→ Agent Invocation Gateway acquire_invocation_lock
→ Agent outputs
→ acquire_message_processing_lock
→ Event Service acquire_event_processing_lock
→ State Transaction acquire_state_path_write_lock
→ Commit / Rollback
→ Turn barrier released
→ Stage completion lock check
→ Output commit
→ release all stage locks
→ Trace
```

### 20.5 MVP 验收标准

| 验收项                              | 标准                           |
| -------------------------------- | ---------------------------- |
| 同一 Stage 不能重复启动                  | 第二次启动返回 duplicate / rejected |
| 同一 Agent Output 不重复生成 Message    | 使用 idempotency key 去重        |
| 同一 Event 不重复消费                   | Event processing lock 生效     |
| 同一路径 State Patch 不并发提交           | write lock 生效                |
| Turn Output 不早于必要 Agent 输出       | Turn barrier 生效              |
| Stage Output 不早于 Patch / Gate 完成 | Stage completion barrier 生效  |
| Lock 超时可释放或中断                    | timeout trace 可见             |
| Replay 至少能看到原始锁顺序                | trace record 完整              |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                  |
| --------------- | --------------------------------------------------- |
| 并发              | 支持资源分区锁、读写锁、优先级锁、公平队列                               |
| 分支 Timeline     | branch-level lock、timeline commit lock、merge lock   |
| 多候选方案           | candidate pool append lock、candidate lifecycle lock |
| 回滚              | 与 State Transaction Manager 深度集成，锁绑定 transaction_id |
| 权限系统            | 细粒度 lock capability，支持 agent / service / runtime 分权 |
| 可视化调试           | 展示 active locks、wait queue、barrier、deadlock graph   |
| Replay          | 根据 lock schedule 重放并发顺序                             |
| 审计              | 检查非法抢锁、越权释放、未释放锁、Stage 提前完成                         |
| 质量门禁            | Gate barrier 与 Quality Gate Arbiter 统一协议            |
| Memory Commit   | 支持 memory write lock、memory snapshot lock           |
| Trace 压缩        | 高频锁事件聚合为 lock segment                               |
| Artifact 管理     | artifact version lock、object registry write lock    |
| Runtime Patch   | Patch 生效前冻结相关 Stage / State Path                    |
| Impact Analysis | 分析某锁冲突影响哪些 Stage、Output、Memory                      |
| 分布式部署           | Redis / Postgres advisory lock / etcd 实现跨节点锁        |
| 优先级抢占           | Interrupt / Human Review 可抢占低优先级锁                   |
| 自动修复            | 自动拆分不冲突 Patch，或将冲突 Patch 转为 Issue                   |

---

## 22. 工程落地建议

### 22.1 工程定位

它应该是：

```text
Runtime Component
+ Policy Service
+ Lock Registry
+ Trace Adapter
```

不应该是 Agent。

不建议 MVP 做独立服务，建议先做进程内模块；当 Runtime 分布式部署时再升级为独立 Lock Service。

### 22.2 是否需要

| 问题            | 建议                                                 |
| ------------- | -------------------------------------------------- |
| 是否需要独立服务      | MVP 不需要；分布式 Runtime 需要                             |
| 是否需要持久化       | 需要持久化摘要和 Trace；活跃锁可内存 + checkpoint                 |
| 是否需要缓存        | 需要 active lock registry 内存缓存                       |
| 是否需要事件驱动      | 需要，lock event 进入 Event Service                     |
| 是否需要事务        | State Patch / Memory Commit / Output Commit 必须绑定事务 |
| 是否需要异步执行      | wait queue、barrier、timeout 检测需要                    |
| 是否需要测试桩       | 必须，需要模拟并发冲突                                        |
| 是否需要可视化 Debug | MVP 可日志；完整版应提供 lock graph                          |

### 22.3 推荐工程结构

```text
/modules/concurrency-lock-manager/
  index.ts
  types.ts
  lock-policy.ts
  lock-registry.ts
  lock-request-validator.ts
  lock-compatibility.ts
  lock-decision.ts
  lock-token.ts
  lock-lease.ts
  wait-queue.ts
  barrier-manager.ts
  idempotency-manager.ts
  deadlock-detector.ts
  permission-adapter.ts
  state-transaction-adapter.ts
  context-snapshot-adapter.ts
  memory-commit-adapter.ts
  event-emitter.ts
  trace-recorder.ts
  replay-auditor.ts
  errors.ts
  tests/
    stage-lock.test.ts
    turn-barrier.test.ts
    invocation-idempotency.test.ts
    event-processing-lock.test.ts
    state-path-write-lock.test.ts
    timeout.test.ts
    replay-audit.test.ts
```

### 22.4 推荐模块依赖方向

```text
Controller
  → Concurrency Lock Manager
    → Permission Runtime
    → Trace Recorder
    → Event Service
    → State Transaction Manager
```

避免反向依赖：

```text
Concurrency Lock Manager 不应该直接调用 Controller 执行业务调度
Concurrency Lock Manager 不应该直接修改业务 State
Concurrency Lock Manager 不应该直接调用 Participant Agent
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                          |
| ----------------------------------------- | ---- | ----------------------------------------------------------- |
| Stage-driven                              | 是    | 所有锁以 Stage / Turn / Invocation / Commit 为主要触发点，不支持自由群聊式乱序写入 |
| Controller 轻量调度                           | 是    | Controller 只请求锁决策，不内置锁兼容、等待、屏障、超时逻辑                         |
| Service / Participant 分离                  | 是    | 本模块是 Runtime Component，不是与会 Agent，不表达观点                     |
| Agent Output 不直写 State                    | 是    | Agent Output 后续 Message / Event / Action / Patch 均需锁与事务     |
| Message / Event / Action / State Patch 分层 | 是    | 分别控制 Message 处理锁、Event 消费锁、Action 进入锁、Patch 写锁              |
| Context 动态刷新且不污染                          | 是    | Context View 只能基于 committed snapshot，避免读取半提交状态              |
| Permission / Capability 受控                | 是    | 每次关键锁申请调用 Permission Runtime                                |
| Quality Gate 过程化                          | 是    | Gate 执行期间设置 Barrier，失败可阻断 Commit 或 Stage Completion         |
| Trace / Replay 可用                         | 是    | 所有 acquire / wait / release / conflict / timeout 均进入 Trace  |
| Memory Commit 受控                          | 是    | Memory Commit 前必须获取 commit lock，并依赖已提交 State                |
| 可降级、可中断、可回滚                               | 是    | 支持 wait、block、degrade、interrupt、rollback request            |
| 可工程落地                                     | 是    | 给出 MVP 数据结构、API、流程、测试结构和扩展路径                                |

---

# 总结

Concurrency Lock Manager 是 Multi-Agent Meeting Runtime 从“可运行”走向“可工程化”的关键基础设施。它不关心 Agent 说了什么，也不替代 Controller 做业务调度，而是确保：

```text
并发可以发生在 Agent 生成层，
但不能污染 Runtime 协议层、State 层、Memory 层和 Output 层。
```

它的核心价值是：

```text
让多 Agent 可以并发，
让 State 修改必须受控，
让 Stage 完成必须有屏障，
让 Context 读取必须一致，
让 Trace Replay 可以复现，
让 Controller 保持轻量。
```
