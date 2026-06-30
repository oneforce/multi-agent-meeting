我参考了你文件库中的核心原则与总体框架文档：核心原则文档将系统约束抽象为可执行的 Policy / Rule / Contract，并明确“模块不直接写 State，只生成 State Patch Proposal”；总体框架文档也明确了 Controller 严格执行 Stage 流程、Agent 被调用才生效、最后一个 Stage Output 形成 Final Result。 

下面是可直接作为系统设计章节使用的完整文档。

# 370_State Transaction 与 Rollback 设计模块设计文档

---

## 1. 模块一句话定义

**State Transaction 与 Rollback 模块是 Multi-Agent Meeting Runtime 中负责对所有 State Patch Proposal 进行事务化写入、冲突保护、提交确认、失败回滚、补偿恢复和审计记录的 Runtime Component，它解决 Agent 输出经过协议层后如何安全、可追踪、可回放地修改 State 的核心问题。**

更准确的工程命名建议：

```text
State Transaction Manager
+ Rollback Coordinator
```

其中：

```text
State Transaction Manager 负责事务边界、冲突检测、提交。
Rollback Coordinator 负责失败回滚、检查点恢复、补偿 Patch、审计回放。
```

该模块不是 Agent，不是 Judge，不是 Output Generator，而是 State Management 层与 Runtime Kernel 层之间的受控写入协议组件。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 State Transaction / Rollback 的后果                                    |
| ----------------------------- | ---------------------------------------------------------------------- |
| 流程控制问题                        | Stage 执行中某个 Patch 写入失败后，Controller 不知道 Stage 应继续、暂停、降级还是终止。            |
| Agent 输出不可控问题                 | Agent 输出经过 Action / Patch 后仍可能未经事务保护直接污染 State。                        |
| State 污染问题                    | 半写入、重复写入、并发覆盖、旧版本覆盖新版本、局部失败等会让 Meeting State / Stage State 不一致。        |
| Message / Event / Action 混乱问题 | Message、Event、Action、Patch 之间没有提交边界，导致一个 Message 是否真正影响 State 无法判断。    |
| Context 污染问题                  | Context Manager 可能基于未成功提交或已回滚的 State 刷新 Context View，造成 Agent 获取错误上下文。 |
| Trace / Replay 不可用问题          | Replay 时无法区分“提出过的 Patch”“提交成功的 Patch”“已回滚的 Patch”“补偿后的 Patch”。         |
| 质量门禁缺失问题                      | Quality Gate 失败后无法撤销已经写入的错误状态，只能在最终输出中口头说明。                            |
| 工程扩展困难问题                      | 并发 Turn、多 Agent 同时输出、多候选分支、沙盒推演、分支 Timeline 都无法稳定落地。                   |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | 模块解决方式                                                          |
| ---------------------- | --------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 只接受 State Patch Proposal，不接受自然语言直接写入。                           |
| Agent 自主性 vs 系统可控性     | Agent 可提出影响系统的意图，但必须经事务校验后才生效。                                  |
| 流程灵活性 vs 状态一致性         | Stage / Turn 可灵活运行，但 State 修改必须有事务边界。                           |
| 上下文充分性 vs 认知隔离         | Context 只基于 committed state 刷新，不读取 pending / rolled_back patch。 |
| 并发执行 vs 事务安全           | 通过 state_version、read_set、write_set、conflict_policy 解决并发覆盖。     |
| 质量判断 vs Controller 轻量化 | Controller 不判断 Patch 是否安全，只解释 Transaction 模块返回的 decision。       |
| 可回放审计 vs 运行效率          | 保存 Commit Log / Rollback Log / Snapshot Ref，而不是保存全部冗余 State。    |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        | 是否属于   | 说明                                                    |
| ------------------------- | ------ | ----------------------------------------------------- |
| Runtime Kernel 层          | 是      | Runtime Kernel 需要它保证 State 写入原子性与可恢复性。                |
| Controller 层              | 间接属于   | Controller 调用它，但不内置事务规则。                              |
| Protocol 层                | 是      | 它定义 Patch Commit / Rollback Protocol。                 |
| Message / Event 层         | 间接属于   | 不处理语义消息，但会消费与发布 runtime event。                        |
| Agent Invocation 层        | 间接属于   | Commit 成功后触发 Context Refresh，从而影响后续 Agent 调用。         |
| State Management 层        | 是，核心定位 | 它是 State Patch Pipeline 的提交与回滚核心。                     |
| Context Management 层      | 间接属于   | 它决定哪些 State 版本可用于 Context View。                       |
| Memory 层                  | 间接属于   | Commit 成功后生成 Memory Commit Request。                   |
| Quality Gate 层            | 是      | Gate 失败可触发 rollback / compensation / degraded commit。 |
| Trace / Audit 层           | 是      | 所有事务、提交、回滚、补偿都必须可追踪。                                  |
| Permission / Capability 层 | 是      | 消费权限检查结果，也可拒绝无权限 Patch。                               |
| Artifact / Object Store 层 | 间接属于   | Patch 可引用 Artifact，但不直接管理 Artifact 内容。                |

### 3.2 和核心对象的关系

| 对象                               | 关系                                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Patch 提交前、Stage 完成前、Interrupt / Replay 时调用本模块；本模块返回 commit / rollback / block / degrade 指令。   |
| Runtime Kernel                   | Runtime Kernel 依赖它提供原子提交、检查点、版本控制、回滚恢复能力。                                                                  |
| Stage Runtime                    | Stage 中每次 State Patch 写入都通过本模块；Stage 结束时可创建 Stage Checkpoint。                                              |
| Turn Runtime                     | Turn Mode 中每轮 Turn 可独立事务提交，也可延迟到 Turn Output 后批量提交。                                                        |
| Agent Invocation Gateway         | 不直接依赖；但提交成功后会请求 Context Refresh，影响下一次 Agent 输入。                                                            |
| Agent Output Normalizer          | 不直接调用；Normalizer 的下游 Action / Patch Pipeline 最终会进入本模块。                                                     |
| Message System                   | 不直接修改 Message；仅通过 Patch 来源链路追踪 message_id。                                                                 |
| Event Service                    | 消费 patch.submitted、quality_gate.failed、interrupt.requested 等事件；发布 transaction.committed / rolled_back 等事件。 |
| Action Pipeline                  | Action Pipeline 生成 State Patch Proposal 后交给本模块提交。                                                          |
| State Management Agent           | State Management Agent 负责语义转换与 Patch 生成；本模块负责事务提交和回滚。                                                      |
| Memory System                    | Commit 成功后生成 Memory Commit Request；Memory 失败不默认回滚 State，而是标记 memory_pending / degraded。                    |
| Context Manager                  | 只允许基于 committed_state_version 生成 Context View；回滚后必须重新刷新。                                                   |
| Quality Gate Arbiter             | Gate 可在 prepare / commit 前后触发；失败可要求 block、repair、rollback、human review。                                    |
| Trace Replay Audit               | 事务日志是 Replay 的核心输入；Audit 检查 commit 顺序、权限、冲突、rollback 合法性。                                                  |
| Permission Runtime               | 提供 permission_snapshot；本模块消费结果并阻止越权 Patch。                                                                 |
| Artifact Store / Object Registry | Patch 可以引用 artifact_ref；本模块校验引用存在性，但不负责存储对象本体。                                                             |

---

## 4. 模块核心职责

| 职责                   | 说明                                                                    | 输入                                  | 输出                        | 触发时机                         | 下游影响                            |
| -------------------- | --------------------------------------------------------------------- | ----------------------------------- | ------------------------- | ---------------------------- | ------------------------------- |
| 事务边界创建               | 为一次 State Patch 提交创建 transaction_id、scope、read_set、write_set          | state_patch_proposal, trace_context | state_transaction         | State Patch 提交前              | Controller 获得可追踪写入边界            |
| Patch 可提交性校验         | 校验 Patch schema、target path、operation、source chain 是否完整               | patch_proposal, state_schema        | validation_result         | Transaction prepare 阶段       | 非法 Patch 被 block                |
| 权限快照绑定               | 将 Permission Runtime 的结果绑定到 transaction                               | permission_snapshot, patch_proposal | permission_binding_result | Commit 前                     | 越权 Action 无法写 State             |
| 冲突检测                 | 检查 state_version、read_set、write_set 是否与当前 State 冲突                    | current_state_version, transaction  | conflict_result           | Commit 前                     | 冲突时 rollback / rebase / degrade |
| 原子提交                 | 将一个或多个 Patch 作为一个事务应用到 State Store                                    | commit_plan                         | commit_record             | Validation + Gate 通过后        | State 版本推进                      |
| 回滚未提交事务              | 对 pending / prepared 但未 committed 的事务直接撤销                             | transaction_id                      | rollback_record           | Commit 失败、Gate 失败、Runtime 超时 | Stage 可继续或降级                    |
| 补偿已提交事务              | 对已 committed 的错误状态生成 inverse_patch 或 compensating_patch               | commit_record, rollback_policy      | compensation_plan         | 后置 Gate 失败、Interrupt、人工撤销    | State 修正并保留历史                   |
| 检查点管理                | 在 Stage Start / Turn Start / Before Agent / Stage End 创建 checkpoint   | state_snapshot_ref, scope           | checkpoint_record         | Stage/Turn 边界                | 支持恢复到稳定版本                       |
| Context 刷新触发         | Commit / Rollback 后请求 Context Manager 刷新 Context View                 | commit_record / rollback_record     | context_refresh_request   | State 版本变化后                  | 后续 Agent 不读取污染状态                |
| Memory Commit Outbox | Commit 成功后生成 memory_commit_request 并写入 outbox                         | commit_record, memory_policy        | memory_commit_request     | State commit 后               | Memory System 异步或同步写入           |
| Trace 记录             | 记录输入、决策、权限、冲突、commit、rollback、失败原因                                    | transaction_context                 | trace_record              | 每次事务结束                       | Replay / Audit 可用               |
| Controller 指令返回      | 返回 continue / pause / block / degrade / rollback_required / terminate | transaction_result                  | controller_instruction    | 每次事务决策后                      | Controller 决定 Stage 是否继续        |

---

## 5. 模块不负责什么

| 不负责事项               | 应由谁负责                                   | 原因                         |
| ------------------- | --------------------------------------- | -------------------------- |
| 不解析 Agent 自然语言输出    | Agent Output Normalizer                 | 本模块只接受结构化 Patch Proposal。  |
| 不生成 Message         | Message System / Output Protocol        | 避免事务模块混入语义通信职责。            |
| 不决定 Message Routing | Message Router                          | Routing 是通信层职责。            |
| 不把 Event 转 Action   | Event-to-Action Pipeline                | 本模块只处理已经形成的 Patch。         |
| 不判断内容质量好坏           | Quality Gate Arbiter / Service Agent    | 本模块只执行 Gate 决策结果。          |
| 不生成最终报告             | Output Generator                        | 防止 State 层与 Output 层耦合。    |
| 不选择 Agent 调用顺序      | Controller / Scheduler                  | 本模块不参与发言调度。                |
| 不管理长期 Memory 检索     | Memory System                           | 只生成 Memory Commit Request。 |
| 不做业务知识判断            | Domain Service Agent / Knowledge System | 事务层不理解业务语义。                |
| MVP 不做复杂分支 Timeline | 未来 Timeline Manager                     | MVP 先保证单线 State 的一致性。      |

---

## 6. 核心概念与数据对象

| 概念                   | 定义                                                | 作用                           | 生命周期                              | 是否入 State              | 是否入 Memory   | 是否进入 Trace | 是否用户可见 |
| -------------------- | ------------------------------------------------- | ---------------------------- | --------------------------------- | ---------------------- | ------------ | ---------- | ------ |
| State Patch Proposal | 对 State 的结构化修改提案                                  | 提交事务的输入对象                    | Agent 输出后到事务结束                    | 否，成功后变为 Commit         | 否            | 是          | 通常不可见  |
| State Transaction    | 一次 Patch 提交的事务对象                                  | 定义原子写入边界                     | prepare → committed / rolled_back | 是，事务索引可入 State         | 否            | 是          | 管理端可见  |
| Transaction Scope    | 事务作用范围，如 agent_invocation / turn / stage          | 决定提交粒度                       | 事务创建时确定                           | 是                      | 否            | 是          | 否      |
| Read Set             | Patch 读取或依赖的 State path + version                 | 用于冲突检测                       | 事务期                               | 否                      | 否            | 是          | 否      |
| Write Set            | Patch 将写入的 State path                             | 用于冲突检测和审计                    | 事务期                               | 否                      | 否            | 是          | 否      |
| State Version        | State 的单调递增版本号                                    | 支持一致性、Replay、Context Refresh | 整个 Meeting 生命周期                   | 是                      | 可选摘要         | 是          | 否      |
| Commit Plan          | 准备提交的 Patch 执行计划                                  | 排序、合并、校验 Patch               | prepare 阶段                        | 否                      | 否            | 是          | 否      |
| Commit Record        | 成功提交后的不可变记录                                       | Replay / Audit 的主依据          | 永久                                | 是，commit_ref           | 可选摘要         | 是          | 管理端可见  |
| Rollback Record      | 回滚记录                                              | 说明为何撤销、撤销了什么                 | 永久                                | 是，rollback_ref         | 仅严重时写入       | 是          | 可见摘要   |
| Checkpoint           | State 某一稳定版本的快照引用                                 | 支持恢复                         | Stage / Turn / Runtime 周期         | 是，checkpoint_ref       | 否            | 是          | 否      |
| Inverse Patch        | 自动生成的反向 Patch                                     | 用于撤销未扩散的已提交修改                | 需要回滚时                             | 成功后影响 State            | 否            | 是          | 否      |
| Compensating Patch   | 补偿 Patch，不删除历史，而是追加修正                             | 用于已扩散状态的安全回滚                 | 需要补偿时                             | 是                      | 可选           | 是          | 可见摘要   |
| Transaction Decision | allow / block / rollback / degrade / human_review | Controller 解释依据              | 单次事务                              | 是，可入 transaction_state | 否            | 是          | 部分可见   |
| Memory Commit Outbox | 等待 Memory 写入的提交请求队列                               | 保证 State 与 Memory 解耦         | Commit 后到 Memory 完成               | 是                      | 写入后进入 Memory | 是          | 否      |
| Dirty Context Flag   | 标记 Context 需要刷新                                   | 防止使用过期 Context               | Commit / Rollback 后               | 是                      | 否            | 是          | 否      |

对象层级：

```text
State Patch Proposal
→ State Transaction
  → Commit Plan
  → Permission Binding
  → Conflict Result
  → Quality Gate Result
  → Commit Record / Rollback Record
    → Memory Commit Request
    → Context Refresh Request
    → Trace Record
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                    | 说明                                          | 是否必需                                   |
| --------------------- | ------------------------------------------- | -------------------------------------- |
| meeting_id            | 当前 Meeting 实例 ID                            | 必需                                     |
| meeting_type          | 当前会议类型，用于读取 transaction_policy              | 必需                                     |
| stage_id              | 当前 Stage ID                                 | 必需                                     |
| turn_id               | Turn Mode 下的 Turn ID                        | 可选                                     |
| agent_id              | 触发 Patch 的 Agent                            | 可选，Service Patch 也可无 participant agent |
| invocation_reason     | Agent / Service 被调用原因                       | 可选                                     |
| current_state         | 当前 State 的 materialized view 或 snapshot ref | 必需                                     |
| current_state_version | 当前 State 版本                                 | 必需                                     |
| current_context_view  | 当前 Agent 调用时使用的 Context View 引用             | 可选                                     |
| latest_agent_output   | 原始 Agent 输出引用，只用于追踪，不直接处理                   | 可选                                     |
| latest_message        | Message 引用                                  | 可选                                     |
| latest_event          | Event 引用                                    | 可选                                     |
| action_proposal       | Action Pipeline 输出                          | 可选                                     |
| state_patch_proposal  | 本模块核心输入                                     | 必需                                     |
| permission_snapshot   | Permission Runtime 生成的权限快照                  | 必需                                     |
| memory_snapshot       | Memory 当前版本 / 引用                            | 可选                                     |
| trace_context         | trace_id、parent_trace_id、causality chain    | 必需                                     |

### 7.2 输出

| 输出                      | 说明                                                                  |
| ----------------------- | ------------------------------------------------------------------- |
| controller_instruction  | continue / pause / block / degrade / rollback_required / terminate  |
| runtime_decision        | transaction 级判断结果                                                   |
| normalized_object       | 标准化后的 transaction / commit / rollback 对象                            |
| message                 | 通常不生成；仅可生成 system summary message，MVP 不做                            |
| event                   | transaction.created / committed / rolled_back / conflict_detected 等 |
| action_proposal         | 不生成 Action，只保留来源引用                                                  |
| state_patch_proposal    | 可返回 sanitized_patch / rejected_patch / inverse_patch                |
| context_refresh_request | Commit / Rollback 后触发                                               |
| quality_gate_request    | 在高风险 Patch 提交前请求 Gate                                               |
| memory_commit_request   | Commit 成功后生成                                                        |
| trace_record            | 每次事务必产出                                                             |
| audit_result            | Replay / Debug 时产出                                                  |
| user_visible_summary    | 仅在降级、回滚、人工审查时提供摘要                                                   |

---

## 8. Runtime 执行流程

### 8.1 标准执行流程

**调用方：**

```text
Meeting Controller
或 State Management Agent
或 Runtime Kernel
```

**同步 / 异步：**

```text
核心 commit / rollback 必须同步完成。
Memory Commit 可同步或异步。
Trace Record 建议同步写入最小记录，完整详情可异步补齐。
```

### Step 1：接收 State Patch Proposal

输入：

```text
state_patch_proposal
permission_snapshot
current_state_version
trace_context
```

处理：

```text
创建 transaction_id
绑定 meeting_id / stage_id / turn_id / source_chain
计算 read_set / write_set
```

输出：

```text
state_transaction(status = created)
event: transaction.created
```

失败处理：

```text
缺少 patch 或 trace_context → block
缺少非关键 source_ref → degrade
```

### Step 2：Patch Schema 与 State Path 校验

输入：

```text
state_transaction
state_schema
patch_schema
```

处理：

```text
校验 op: add / replace / remove / merge / append / mark_degraded
校验 target_path 是否存在或允许创建
校验 value 类型
校验 patch 是否符合 stage_state_update_rule
```

输出：

```text
patch_validation_result
```

失败处理：

```text
schema_invalid → rollback pending transaction
path_forbidden → block
value_invalid → repairable 时返回 repair_required，否则 block
```

### Step 3：权限与 Capability 绑定

输入：

```text
permission_snapshot
agent_id
action_proposal
write_set
```

处理：

```text
检查 agent 是否可写目标 state layer
检查 service 是否有 transaction capability
检查 runtime 是否允许该 stage 写该路径
```

输出：

```text
permission_binding_result
```

失败处理：

```text
越权 → block + event: transaction.permission_denied
```

### Step 4：冲突检测

输入：

```text
current_state_version
read_set
write_set
conflict_policy
```

处理：

```text
检查 read_set version 是否过期
检查 write_set 是否被其他 committed transaction 修改
检查同一 Stage / Turn 内是否有互斥 Patch
```

输出：

```text
conflict_result: none / soft_conflict / hard_conflict
```

失败处理：

```text
soft_conflict → rebase_required / merge_required
hard_conflict → rollback + controller_instruction: pause_or_degrade
```

### Step 5：生成 Commit Plan

输入：

```text
validated_patch
conflict_result
transaction_policy
```

处理：

```text
排序 Patch
合并同一路径 Patch
生成 inverse_patch
决定是否需要 pre_commit_quality_gate
```

输出：

```text
commit_plan
quality_gate_request?
```

失败处理：

```text
commit_plan_compile_failed → rollback pending transaction
```

### Step 6：Quality Gate 检查

输入：

```text
commit_plan
gate_policy
```

处理：

```text
高风险路径、Final Output 相关路径、Memory 相关路径需要 Gate
```

输出：

```text
gate_result
```

失败处理：

```text
gate_failed_repairable → repair_required
gate_failed_not_repairable → rollback / human_review / degrade
```

### Step 7：原子提交

输入：

```text
commit_plan
state_store
```

处理：

```text
begin db transaction
apply patches
increment state_version
write commit_record
write dirty_context_flag
write memory_commit_outbox item
write minimal trace
commit db transaction
```

输出：

```text
commit_record
state_version_new
event: transaction.committed
context_refresh_request
memory_commit_request
trace_record
```

失败处理：

```text
db commit failed → rollback db transaction
trace minimal write failed → 可根据 policy block 或 degrade
```

### Step 8：Commit 后处理

输入：

```text
commit_record
context_refresh_policy
memory_policy
```

处理：

```text
通知 Context Manager 刷新
通知 Memory Commit Pipeline
通知 Event Service
```

输出：

```text
controller_instruction: continue
```

失败处理：

```text
memory_commit_failed → state 不回滚，标记 memory_pending / memory_degraded
context_refresh_failed → block 下一次 Agent Invocation
```

### Step 9：Rollback / Compensation

输入：

```text
transaction_id
rollback_reason
rollback_policy
```

处理：

```text
如果未 committed：直接 discard pending patch
如果已 committed 且未扩散：apply inverse_patch
如果已 committed 且已扩散：生成 compensating_patch
```

输出：

```text
rollback_record
event: transaction.rolled_back
context_refresh_request
trace_record
controller_instruction
```

失败处理：

```text
rollback_failed → interrupt + human_review
```

### 8.2 简化流程图

```text
Controller / State Management Agent / Runtime Kernel
→ State Patch Proposal
→ Create Transaction
→ Schema Validate
→ Permission Bind
→ Conflict Check
→ Compile Commit Plan
→ Quality Gate
→ Atomic Commit
→ Emit Event
→ Context Refresh Request
→ Memory Commit Request
→ Trace Record
→ Return Controller Instruction

失败路径：
Validate / Permission / Conflict / Gate / Commit Failed
→ Rollback Pending Transaction
→ Emit Failure Event
→ Write Trace
→ Return block / degrade / repair_required / human_review / terminate
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 目的                                                |
| -------------------- | ---- | ------------------------------------------------- |
| Meeting 创建时          | 可选   | 创建初始 State checkpoint。                            |
| Runtime Manifest 编译时 | 可选   | 编译 transaction_policy。                            |
| Stage 启动前            | 是    | 创建 stage_start checkpoint。                        |
| Agent 调用前            | 可选   | 创建 before_agent checkpoint，通常完整版本做。               |
| Agent 输出后            | 是    | 下游 Patch 生成后提交事务。                                 |
| Message 生成后          | 间接   | Message 转 Event / Action / Patch 后进入事务。           |
| Event 进入队列后          | 间接   | Event-to-Action 后进入 Patch 事务。                     |
| Action 生成后           | 间接   | Action-to-Patch 后进入事务。                            |
| State Patch 提交前      | 是，核心 | 验证、冲突检测、提交或回滚。                                    |
| Stage 完成前            | 是    | 提交 Stage Output State 引用，创建 stage_end checkpoint。 |
| Final Output 前       | 是    | 确保 output_state 已 committed 且无 pending rollback。  |
| Interrupt 发生时        | 是    | 回滚到安全 checkpoint 或生成 compensation。                |
| Replay / Debug 时     | 是    | 按 commit log 重建 State。                            |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
transaction_request:
  request_id: "tx_req_001"
  meeting_id: "meeting_9001"
  meeting_type: "decision_meeting"
  stage_id: "stage_evaluate_options"
  turn_id: null
  agent_id: "agent_risk_critic"
  invocation_reason: "stage_participant_invocation"

  current_state_ref: "state_snapshot_v42"
  current_state_version: 42

  source_chain:
    agent_output_id: "agent_output_771"
    message_id: "msg_881"
    event_id: "evt_992"
    action_id: "act_1201"

  state_patch_proposal:
    patch_id: "patch_3001"
    target_layer: "stage_state"
    target_path: "/candidate_evaluations/candidate_A/risks"
    op: "append"
    value:
      risk_id: "risk_brand_backlash"
      severity: "high"
      evidence_refs:
        - "claim_evidence_801"
    expected_base_version: 42

  permission_snapshot:
    permission_check_id: "perm_5001"
    actor_id: "agent_risk_critic"
    allowed_write_paths:
      - "/stage_state/candidate_evaluations/*/risks"
    denied_write_paths:
      - "/meeting_state/final_decision"

  trace_context:
    trace_id: "trace_abc"
    parent_trace_id: "trace_parent_001"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
transaction_result:
  transaction_id: "tx_7001"
  status: "committed"
  decision: "allow_commit"

  state_version_before: 42
  state_version_after: 43

  committed_patch_refs:
    - "patch_3001"

  emitted_events:
    - event_id: "evt_transaction_committed_7001"
      event_type: "transaction.committed"

  context_refresh_request:
    request_id: "ctx_refresh_9001"
    reason: "state_version_changed"
    affected_scopes:
      - "stage_context"
      - "agent_context"

  memory_commit_request:
    request_id: "mem_commit_6201"
    commit_record_ref: "commit_7001"
    mode: "async_outbox"

  trace_record_ref: "trace_tx_7001"

  controller_instruction:
    instruction: "continue_stage"
    reason: "state_commit_success"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                        | Controller 行为                                      |
| ----------------------------- | -------------------------------------------------- |
| continue_stage                | 继续当前 Stage 的下一个 Agent / Step。                      |
| continue_turn                 | Turn Mode 中继续下一轮或下一步。                              |
| refresh_context_then_continue | 先调用 Context Manager，再继续 Agent Invocation。          |
| repair_required               | 调用指定 Repair Service Agent 或 Patch Repair Pipeline。 |
| rebase_required               | 调用 Patch Rebase Service；MVP 可直接 block 或 degrade。   |
| rollback_done_continue        | 记录降级后继续 Stage。                                     |
| rollback_done_pause           | 暂停 Stage，等待 human review 或 Controller policy。      |
| block_stage                   | 阻断当前 Stage，不生成正常 Stage Output。                     |
| mark_stage_degraded           | Stage 继续，但 Stage Output 必须带 degraded 标记。           |
| terminate_meeting             | Runtime 级严重故障，终止 Meeting 并输出失败摘要。                  |
| human_review_required         | 暂停自动流程，等待人工确认。                                     |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                           |
| ----------------------- | ---------------------------------------------------------------------------- |
| 是否读取 Message            | 读取 message_id、message_type、source_agent、causality chain，但不解析自然语言内容。          |
| 是否生成 Message            | MVP 不生成 Message；完整版可生成 system_transaction_summary_message。                   |
| 是否修改 Message            | 不修改。Message 是通信对象，不是事务对象。                                                    |
| 是否决定 Message Routing    | 不决定，由 Message Router 负责。                                                     |
| 是否影响 Message Visibility | 不直接影响；但 rollback 后可能触发 visibility invalidation。                              |
| 是否影响 Message-to-Event   | 不直接影响；但若 Message 对应 Patch 被回滚，Trace 中标记 message_effect_status = rolled_back。 |

关键原则：

```text
Message 可以存在，但只有对应 State Transaction committed 后，
它才被认为“对系统状态产生了有效影响”。
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 patch.submitted、quality_gate.failed、interrupt.requested、rollback.requested。             |
| 是否发布 Event            | 是，发布 transaction.created、prepared、committed、rolled_back、conflict_detected、permission_denied。 |
| 是否阻断 Event            | 不阻断 Event 本身，但可阻断 Event 产生的 Action / Patch。                                                  |
| 是否重排 Event            | 不负责 Event Queue 重排。                                                                          |
| 是否触发 Interrupt        | 严重事务失败、rollback_failed、state_corruption_detected 可触发 interrupt。                              |
| 是否交给 Event Service 处理 | 是，所有事务事件都交给 Event Service 分发。                                                                |

### 10.3 和 Action 的关系

| 问题                                     | 设计                                               |
| -------------------------------------- | ------------------------------------------------ |
| 是否生成 Action                            | 不生成。                                             |
| 是否校验 Action                            | 不校验 Action 语义，只校验 Action 生成的 Patch 是否可写入。        |
| 是否将 Event 转为 Action                    | 不负责。                                             |
| 是否判断 Action 是否越权                       | 通过 permission_snapshot 判断 Action 派生的 Patch 是否越权。 |
| 是否决定 Action 是否可进入 State Patch Pipeline | 间接决定。Patch 被拒绝意味着该 Action 不产生 State 影响。          |

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                  |
| ------------------ | ------------------------------------------------------------------- |
| 是否生成 Patch         | 通常不生成业务 Patch；但可生成 inverse_patch、compensating_patch、degraded_patch。 |
| 是否校验 Patch         | 是，核心职责。                                                             |
| 是否合并 Patch         | 是，同一事务内可合并 Patch；跨事务合并需谨慎。                                          |
| 是否回滚 Patch         | 是，核心职责。                                                             |
| 是否触发 Transaction   | 是，State Patch Proposal 进入即创建 Transaction。                           |
| 是否写入 Meeting State | 可以，但必须经权限和 schema 校验。                                               |
| 是否写入 Stage State   | 可以，是最常见路径。                                                          |
| 是否写入 Turn State    | 可以，Turn Mode 常用。                                                    |
| 是否写入 Agent State   | 可以，但通常只允许 Agent 自身或授权 Service 修改。                                   |
| 是否写入 Context State | 只写 dirty flag / context version ref，不写 Context View 内容。             |
| 是否写入 Memory State  | 不直接写 Memory 内容，只写 memory_commit_outbox / memory_status。             |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                             |
| -------------------------- | -------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，Commit / Rollback 后发出 Context Refresh Request。               |
| 是否生成 Context View          | 不生成，由 Context Manager 生成。                                      |
| 是否裁剪上下文                    | 不裁剪，由 Context Manager + Context Budget Manager 负责。             |
| 是否使用 Context Budget        | 不直接使用，但可在 refresh_request 中声明 affected_scope。                  |
| 是否依赖 Visibility Permission | 间接依赖。Context Refresh 必须重新应用 Visibility Rule。                   |
| 是否防止信息越界                   | 通过只暴露 committed_state_version 防止 pending / rollback 状态污染上下文。   |
| 是否影响 Agent Invocation      | 是。若 context_dirty=true，Agent Invocation Gateway 必须先刷新 Context。 |

重要规则：

```text
Agent Invocation Gateway 只能读取 committed_state_version 对应的 Context View。
任何 pending transaction、failed transaction、rolled_back transaction 都不能进入 Agent Context。
```

### 11.2 Memory

| 问题                    | 设计                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------- |
| 读取哪些 Memory           | 事务模块通常不读取业务 Memory，只读取 memory_snapshot_ref / memory_version。                       |
| 写入哪些 Memory           | 不直接写入 Memory，生成 memory_commit_request。                                             |
| 哪些内容只进临时 Memory       | Turn 内临时判断、未完成候选、未通过 Gate 的 Patch 不进长期 Memory。                                     |
| 哪些内容进入长期 Memory       | committed Stage Output、关键 decision、重要 risk、final result、严重 degraded summary。       |
| 哪些内容只进入 Trace         | rejected_patch、rolled_back_patch、permission_denied、conflict_detail、repair_attempt。 |
| Memory Commit 时机      | State commit 成功后，通过 outbox 触发。                                                     |
| Memory Commit 失败时是否降级 | 是。State 不默认回滚，标记 memory_commit_failed / memory_pending，Final Output 必须说明。          |

Memory 失败策略：

```text
State Commit 成功 ≠ Memory Commit 成功。
Memory Commit 是下游持久化，不应该默认反向污染 State Transaction。
但如果当前 Stage 强依赖 Memory 写入成功，则 Controller 可根据 policy 阻断下一 Stage。
```

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

本模块不取代 Permission Runtime，但必须消费权限判断结果。

它检查：

```text
- Agent 是否能提出该类 Action
- Action 是否能生成该类 Patch
- Patch 是否能写目标 State Layer
- 当前 Stage 是否允许写该 State Path
- 当前 Runtime 是否允许 rollback / compensation
- Service Agent 是否有 state_transaction capability
```

### 12.2 权限表

| 操作                             | 所需权限                                                 | 失败处理                        |
| ------------------------------ | ---------------------------------------------------- | --------------------------- |
| 创建 transaction                 | runtime.state.transaction.create                     | block                       |
| 提交 Stage State Patch           | stage_state.write:<path>                             | block / degrade             |
| 提交 Meeting State Patch         | meeting_state.write:<path>                           | block / human_review        |
| 修改 Agent State                 | agent_state.write:self 或 agent_state.write:delegated | block                       |
| 修改 Turn State                  | turn_state.write 当前 turn scope                       | block                       |
| 写 Output State                 | output_state.write + output_contract.validated       | block                       |
| 写 Context Dirty Flag           | context_state.invalidate                             | block 下一次 Agent 调用          |
| 创建 Checkpoint                  | state.checkpoint.create                              | block / degrade             |
| Rollback Pending Transaction   | state.transaction.rollback.pending                   | block / interrupt           |
| Rollback Committed Transaction | state.transaction.rollback.committed                 | human_review / compensation |
| Apply Inverse Patch            | state.patch.inverse.apply                            | human_review if high_risk   |
| Apply Compensating Patch       | state.patch.compensate.apply                         | allow / human_review        |
| 生成 Memory Commit Request       | memory.commit.request.create                         | degrade if failed           |
| 写 Trace Record                 | trace.transaction.write                              | block 或 degraded，取决于严格度     |

权限不足时默认策略：

```text
Participant Agent 越权 → block patch，不中断 Meeting，写 Trace。
Service Agent 越权 → block patch，触发 runtime warning。
Runtime 关键权限缺失 → interrupt 或 terminate。
Final Output 相关越权 → block Stage completion。
```

---

## 13. 和 Quality Gate 的关系

### 13.1 Gate 原则

State Transaction 模块需要 Quality Gate，但不自己判断内容质量。

它只负责：

```text
- 判断哪些 Patch 需要 Gate
- 向 Quality Gate Arbiter 发起请求
- 消费 Gate Result
- 根据 Gate Result commit / rollback / repair / degrade / human_review
```

### 13.2 Gate 表

| Gate                 | 检查内容                                            | 触发时机                 | 失败处理                        |
| -------------------- | ----------------------------------------------- | -------------------- | --------------------------- |
| patch_schema_gate    | Patch op、path、value 是否合规                        | prepare 阶段           | block                       |
| permission_gate      | 是否允许写目标 State                                   | commit 前             | block / human_review        |
| conflict_gate        | read_set / write_set 是否冲突                       | commit 前             | rollback / rebase_required  |
| evidence_gate        | decision / risk / evaluation patch 是否有 evidence | 高价值 Patch commit 前   | repair_required / degrade   |
| output_state_gate    | Stage Output / Final Output State 是否满足 schema   | Stage 完成前            | block_stage                 |
| rollback_safety_gate | 已提交事务是否允许回滚                                     | rollback 前           | human_review / compensation |
| memory_commit_gate   | 是否必须写 Memory 成功才能继续                             | commit 后 / Stage 完成前 | degrade / block_next_stage  |
| trace_integrity_gate | 是否已写入最小 Trace                                   | commit / rollback 后  | strict:block；loose:degrade  |
| context_clean_gate   | Context 是否已刷新到最新 committed version              | Agent 调用前            | block Agent Invocation      |

Gate 失败后的处理：

```text
repairable → repair_required
不可修复但非致命 → rollback + degraded
影响最终输出正确性 → block_stage
影响 Runtime 一致性 → interrupt / terminate
高风险写入 → human_review
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

每个 Transaction 至少记录：

```text
- transaction_id
- meeting_id / stage_id / turn_id
- source_chain: agent_output → message → event → action → patch
- state_version_before / after
- read_set / write_set
- permission_snapshot_ref
- conflict_result
- gate_results
- commit_record / rollback_record
- emitted_events
- context_refresh_request_ref
- memory_commit_request_ref
- controller_instruction
- failure_reason / degraded_reason
```

### 14.2 Trace 粒度

| 粒度                  | 说明                                |
| ------------------- | --------------------------------- |
| transaction-level   | 必须记录，每次事务一条主 Trace。               |
| patch-level         | 多 Patch 事务中记录每个 Patch 的结果。        |
| gate-level          | 记录每个 Gate 的 pass / fail / repair。 |
| rollback-level      | 记录 rollback 原因与策略。                |
| state-version-level | 记录 State version 变化。              |

### 14.3 Replay 复现方式

```text
1. 读取初始 checkpoint。
2. 按 transaction commit order 排序。
3. 跳过 rejected / rolled_back pending transaction。
4. 对 committed transaction 重新 apply patch。
5. 对 compensation transaction 继续 apply。
6. 校验最终 state_version / state_hash。
7. 对照 Trace 检查 Controller 指令是否一致。
```

### 14.4 Audit 检查内容

```text
- 是否存在未授权 Patch 被提交
- 是否存在 State version 跳号
- 是否存在 Patch 无 source_chain
- 是否存在 rollback 无原因
- 是否存在 committed 但无 Trace
- 是否存在 Context 基于旧 State 生成
- 是否存在 Memory Commit 缺失但未标记 degraded
- 是否存在 Stage Output 引用了 rolled_back state
```

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_type: "state_transaction"
  trace_id: "trace_tx_7001"
  parent_trace_id: "trace_action_1201"

  transaction_id: "tx_7001"
  meeting_id: "meeting_9001"
  stage_id: "stage_evaluate_options"
  turn_id: null

  source_chain:
    agent_output_id: "agent_output_771"
    message_id: "msg_881"
    event_id: "evt_992"
    action_id: "act_1201"
    patch_id: "patch_3001"

  state:
    version_before: 42
    version_after: 43
    affected_layers:
      - "stage_state"
    write_set:
      - "/candidate_evaluations/candidate_A/risks"

  permission:
    snapshot_ref: "perm_5001"
    result: "allowed"

  conflict:
    result: "none"

  quality_gates:
    - gate: "patch_schema_gate"
      result: "passed"
    - gate: "evidence_gate"
      result: "passed"

  decision:
    status: "committed"
    controller_instruction: "continue_stage"
    reason: "validated_patch_committed"

  emitted_events:
    - "transaction.committed"

  downstream_requests:
    context_refresh_request_id: "ctx_refresh_9001"
    memory_commit_request_id: "mem_commit_6201"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                | 处理方式                            | 是否中断 | 是否降级        | 是否写 Trace    | 是否用户可见            |
| --------------- | ----------------------------------- | ------------------------------- | ---- | ----------- | ------------ | ----------------- |
| 输入缺失            | request schema validate             | block transaction               | 否    | 可选          | 是            | 通常否               |
| 输出不合规           | patch_schema_gate                   | reject patch                    | 否    | 是，若影响 Stage | 是            | Stage Output 可见   |
| Message 无法解析    | 上游 Normalizer / Message-to-Event 失败 | 不进入 transaction                 | 否    | 可选          | 是            | 否                 |
| Event 无法处理      | Event Service 返回 unhandled          | 不生成 Patch                       | 否    | 可选          | 是            | 否                 |
| Action 越权       | permission_snapshot denied          | block patch                     | 否    | 可选          | 是            | 管理端可见             |
| State Patch 冲突  | read/write set version mismatch     | rollback / rebase_required      | 可选   | 是           | 是            | 若影响输出则可见          |
| Context 超预算     | Context Manager 返回失败                | block 下一次 Agent Invocation      | 可选   | 是           | 是            | 可见摘要              |
| Memory 写入失败     | Memory Commit Pipeline 返回 failed    | state 不回滚，标记 memory_degraded    | 否    | 是           | 是            | Final Output 必须可见 |
| Quality Gate 失败 | Gate Result fail                    | repair / rollback / block       | 可选   | 是           | 是            | 可见摘要              |
| 并发冲突            | state_version mismatch              | optimistic lock fail → rollback | 否    | 可选          | 是            | 通常否               |
| 权限不足            | Permission Runtime denied           | block / human_review            | 可选   | 可选          | 是            | 管理端或用户可见          |
| Trace 写入失败      | Trace Store error                   | strict:block；loose:degrade      | 可选   | 是           | 尽力写 fallback | 管理端可见             |
| Runtime 超时      | timeout policy                      | rollback pending transaction    | 可选   | 是           | 是            | 可见摘要              |
| Rollback 失败     | inverse patch apply failed          | interrupt + human_review        | 是    | 是           | 是            | 是                 |
| Checkpoint 缺失   | checkpoint lookup failed            | compensation only / terminate   | 可选   | 是           | 是            | 是                 |
| State Store 不可用 | health check / commit error         | terminate or pause              | 是    | 否           | 尽力写          | 是                 |

---

## 16. 数据结构设计

### 16.1 StateTransaction

```yaml
state_transaction:
  # runtime-only + trace-persisted
  transaction_id: string
  # 本次事务唯一 ID。

  meeting_id: string
  # 所属 Meeting。

  meeting_type: string
  # 用于读取 transaction policy。

  stage_id: string
  # 所属 Stage。

  turn_id: string | null
  # Turn Mode 下所属 Turn。

  scope: "agent_invocation" | "turn" | "stage" | "meeting" | "runtime"
  # 事务粒度。

  status: "created" | "prepared" | "committed" | "rolled_back" | "failed"
  # 当前事务状态。

  source_chain:
    agent_output_id: string | null
    message_id: string | null
    event_id: string | null
    action_id: string | null
    patch_ids: string[]
  # 因果链，用于 Trace / Replay。

  state_version_before: number
  # 提交前 State 版本。

  state_version_after: number | null
  # 提交后 State 版本。

  read_set:
    - path: string
      version: number
  # 事务依赖读取路径，用于冲突检测。

  write_set:
    - path: string
      op: string
  # 事务写入路径，用于权限与冲突检测。

  permission_snapshot_ref: string
  # 权限判断快照引用。

  gate_result_refs: string[]
  # 关联 Quality Gate 结果。

  trace_id: string
  # 主 Trace ID。
```

持久化说明：

```text
runtime-only: 临时计算字段、lock token
state-persisted: transaction_id、status、state_version_after、commit_ref
memory-persisted: 通常不入 Memory
trace-only: source_chain、permission_snapshot、gate details
```

### 16.2 StatePatchProposal

```yaml
state_patch_proposal:
  # runtime-only before commit, trace-persisted always
  patch_id: string
  # Patch ID。

  proposed_by:
    actor_type: "participant_agent" | "service_agent" | "runtime"
    actor_id: string
  # 谁提出该 Patch。

  source_action_ref: string | null
  # 来源 Action。

  target_layer: "meeting_state" | "stage_state" | "turn_state" | "agent_state" | "context_state" | "output_state" | "memory_state"
  # 目标 State 层。

  target_path: string
  # 目标路径。

  op: "add" | "replace" | "remove" | "merge" | "append" | "mark_degraded"
  # Patch 操作。

  value: any
  # 写入值。

  expected_base_version: number
  # 期望 State 基线版本。

  constraints:
    require_evidence: boolean
    require_quality_gate: boolean
    allow_compensation: boolean
  # 提交约束。

  evidence_refs: string[]
  # 证据引用，评价/决策类 Patch 必需。

  risk_level: "low" | "medium" | "high" | "critical"
  # 风险等级，决定 Gate 和回滚策略。
```

### 16.3 CommitRecord

```yaml
commit_record:
  # state-persisted + trace-persisted
  commit_id: string
  # Commit ID。

  transaction_id: string
  # 对应事务。

  committed_at: string
  # 提交时间。

  state_version_before: number
  state_version_after: number
  # State 版本变化。

  applied_patches:
    - patch_id: string
      target_layer: string
      target_path: string
      op: string
      value_hash: string
  # 已应用 Patch 摘要，不一定保存完整值。

  inverse_patches:
    - inverse_patch_id: string
      target_path: string
      op: string
      value_ref: string
  # 可回滚时的反向 Patch。

  checkpoint_ref: string | null
  # 可选 checkpoint。

  memory_commit_request_ref: string | null
  # 下游 Memory 请求。

  context_refresh_request_ref: string | null
  # 下游 Context 刷新请求。

  trace_record_ref: string
  # Trace 引用。
```

### 16.4 RollbackPlan

```yaml
rollback_plan:
  # runtime-only before execution, trace-persisted after execution
  rollback_id: string
  # Rollback ID。

  target_transaction_id: string
  # 要回滚的事务。

  rollback_type: "discard_pending" | "apply_inverse_patch" | "restore_checkpoint" | "apply_compensating_patch"
  # 回滚方式。

  reason:
    code: "quality_gate_failed" | "conflict_detected" | "permission_error" | "runtime_timeout" | "human_revert"
    message: string
  # 回滚原因。

  safety_level: "safe" | "needs_gate" | "needs_human_review" | "unsafe"
  # 回滚安全级别。

  affected_state_paths:
    - string
  # 影响路径。

  downstream_invalidations:
    context_views:
      - string
    memory_entries:
      - string
    stage_outputs:
      - string
  # 需要标记失效的下游产物。

  controller_instruction_after_rollback:
    instruction: "continue_stage" | "pause_stage" | "mark_degraded" | "terminate_meeting"
    reason: string
```

### 16.5 TransactionPolicy

```yaml
transaction_policy:
  # template-persisted + runtime-compiled
  policy_id: string
  # 策略 ID。

  meeting_type: string
  # 适用会议类型。

  default_scope: "agent_invocation" | "turn" | "stage"
  # 默认事务粒度。

  conflict_policy:
    mode: "optimistic_lock" | "serial" | "merge_if_safe"
    on_soft_conflict: "rebase" | "degrade" | "block"
    on_hard_conflict: "rollback" | "human_review" | "terminate"
  # 冲突策略。

  rollback_policy:
    allow_pending_rollback: true
    allow_committed_inverse_patch: true
    require_human_review_for_high_risk: true
    prefer_compensation_after_context_exposed: true
  # 回滚策略。

  memory_policy:
    commit_mode: "sync" | "async_outbox"
    on_memory_failure: "mark_degraded" | "block_next_stage"
  # Memory 策略。

  trace_policy:
    strict_trace_required: true
    fallback_trace_store: "local_runtime_log"
  # Trace 策略。
```

---

## 17. API / Interface 设计

| API                                      | 输入                                 | 输出                        | 调用方                                  | 失败处理                         |
| ---------------------------------------- | ---------------------------------- | ------------------------- | ------------------------------------ | ---------------------------- |
| create_state_transaction(...)            | transaction_request                | state_transaction         | Controller / State Management Agent  | 输入缺失则 block                  |
| validate_state_patch_proposal(...)       | patch, state_schema, stage_rule    | patch_validation_result   | Transaction Manager                  | invalid 则 reject             |
| bind_permission_snapshot(...)            | transaction, permission_snapshot   | permission_binding_result | Transaction Manager                  | denied 则 block               |
| detect_state_write_conflicts(...)        | transaction, current_state_version | conflict_result           | Transaction Manager                  | hard conflict 则 rollback     |
| compile_commit_plan(...)                 | transaction, validated_patches     | commit_plan               | Transaction Manager                  | 编译失败 rollback                |
| request_pre_commit_quality_gate(...)     | commit_plan, gate_policy           | gate_result               | Transaction Manager / Controller     | fail 则 repair / rollback     |
| commit_state_transaction(...)            | commit_plan                        | commit_record             | Runtime Kernel / Transaction Manager | DB 失败 rollback               |
| rollback_state_transaction(...)          | transaction_id, rollback_reason    | rollback_record           | Controller / Runtime Kernel          | 失败 interrupt                 |
| create_state_checkpoint(...)             | scope, state_snapshot_ref          | checkpoint_record         | Stage Runtime / Turn Runtime         | 失败 degrade                   |
| restore_state_checkpoint(...)            | checkpoint_id, reason              | rollback_record           | Controller / Runtime Kernel          | 失败 human_review              |
| generate_compensating_patch(...)         | commit_record, reason              | compensating_patch        | Rollback Coordinator                 | 失败 human_review              |
| audit_state_transaction(...)             | transaction_id / trace_id          | audit_result              | Trace Replay Audit                   | 审计失败输出 issue                 |
| replay_state_transactions(...)           | checkpoint_ref, commit_log         | replay_result             | Replay Engine                        | hash mismatch 则 audit_failed |
| mark_transaction_downstream_invalid(...) | rollback_record                    | invalidation_result       | Rollback Coordinator                 | 失败写 Trace                    |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                  | 特殊规则                                                          | 输出影响                          |
| ------ | ----------------------- | ------------------------------------------------------------- | ----------------------------- |
| 创意推进   | 保证候选创意、筛选结果、收敛结论按阶段提交   | 发散阶段 Patch 不应覆盖候选，只 append；收敛阶段才允许 ranking / selection        | Stage Output 可解释哪些创意被提交、哪些被回滚 |
| 方案评审   | 保证评分、风险、证据链写入一致         | 评价类 Patch 必须 evidence_refs；高风险结论需 Gate                        | Final Output 可追踪评分来源          |
| 红队挑战会议 | 保证攻击点、漏洞、反驳、修复建议分层写入    | critical risk Patch 需要 pre_commit_gate；禁止红队直接改 final_decision | 输出保留攻击链与修复状态                  |
| 剧情推演   | 保证世界状态、角色状态、事件结果不互相覆盖   | world_state 写入必须按时间线版本；冲突时优先 checkpoint / branch              | 输出可回放剧情状态演化                   |
| 决策会议   | 保证候选、权衡矩阵、决策理由、反对意见可追踪  | final_decision 写入需 human_review 或 decision_gate               | Final Result 可解释决策路径          |
| 历史人物扮演 | 防止角色认知状态被未来信息污染         | historical_state / cognitive_state 写入需时间锚点                    | 输出说明是否存在认知边界降级                |
| 沙盒推演   | 支持多轮环境状态更新和回滚           | 建议按 turn 创建 checkpoint；支持未来分支 Timeline                        | 输出可展示状态轨迹                     |
| 头脑风暴   | 候选想法只 append，不在早期删除     | divergence stage 禁止 remove candidate                          | 输出保留完整候选池与收敛记录                |
| 小说人物模拟 | 保证人物状态、关系状态、认知状态按章节版本提交 | character_state 写入必须 chapter_anchor；禁止越章节更新                   | 输出可追踪人物演化版本                   |
| 宣发方案评价 | 风险、品牌、受众反应等 Patch 必须证据化 | No-Go risk 可触发 block_stage 或 rollback final recommendation    | Final Output 显示风险否决与降级原因      |

适配方式：

```text
不为每个会议类型重写事务模块。
通过 meeting_type_template.transaction_policy 配置：
- transaction_scope
- allowed_state_layers
- conflict_policy
- rollback_policy
- gate_policy
- memory_commit_policy
- trace_strictness
```

最依赖该模块的会议类型：

```text
1. 沙盒推演
2. 剧情推演
3. 小说人物模拟
4. 决策会议
5. 红队挑战会议
```

因为它们最容易出现状态连续演化、冲突、回滚和审计需求。

---

## 19. 运行示例

### 19.1 示例一：正常路径，方案评审 Stage 写入风险评价

#### 输入

```text
会议类型：方案评审
当前 Stage：risk_evaluation_stage
Agent：Risk Critic Agent
Agent 输出：指出方案 A 存在品牌反噬风险
```

协议链路：

```text
Agent Output
→ Normalizer
→ Message: risk_observation
→ Event: risk.detected
→ Action Proposal: add_risk_item
→ State Patch Proposal: append /stage_state/candidate_A/risks
```

#### 当前 Stage

```text
stage_id = risk_evaluation_stage
stage_mode = normal
stage_output_rule = risk_evaluation_report
```

#### 触发模块原因

```text
Action Pipeline 生成 State Patch Proposal，需要写入 Stage State。
```

#### 模块处理过程

```text
1. 创建 transaction tx_001。
2. 校验 Patch schema：通过。
3. 绑定权限：Risk Critic 可写 candidate risks。
4. 检查冲突：当前 state_version = 12，无冲突。
5. evidence_gate：risk item 包含 evidence_refs，通过。
6. 原子提交 Patch。
7. state_version 从 12 推进到 13。
8. 生成 context_refresh_request。
9. 生成 memory_commit_request。
10. 写入 trace_record。
```

#### 输出对象

```yaml
transaction_result:
  transaction_id: "tx_001"
  status: "committed"
  state_version_before: 12
  state_version_after: 13
  controller_instruction:
    instruction: "continue_stage"
```

#### 对 Controller 的影响

```text
Controller 继续执行该 Stage 的下一个 Agent Invocation。
```

#### 对 State / Memory / Trace 的影响

```text
State：stage_state.candidate_A.risks 新增 risk item。
Memory：生成异步 memory_commit_request。
Trace：记录完整 source_chain 与 commit record。
```

#### 最终结果

```text
Stage Output 中包含方案 A 的风险项，且该风险项有 evidence_refs 和 transaction_ref。
```

---

### 19.2 示例二：异常路径，剧情推演中两个 Agent 并发写同一世界状态

#### 输入

```text
会议类型：剧情推演
当前 Stage：world_event_resolution
Turn Mode：turn_03
Agent A 输出：城门已被攻破
Agent B 输出：城门仍然坚守
```

两个 Patch：

```yaml
patch_A:
  target_path: "/world_state/city_gate/status"
  op: "replace"
  value: "breached"
  expected_base_version: 30

patch_B:
  target_path: "/world_state/city_gate/status"
  op: "replace"
  value: "holding"
  expected_base_version: 30
```

#### 当前 Stage

```text
stage_mode = turn
turn_policy = max_turns: 5
state_update_rule = world_state changes require conflict check
```

#### 触发模块原因

```text
两个 Agent 在同一 Turn 内产生互斥 Patch。
```

#### 模块处理过程

```text
1. patch_A 创建 tx_A，校验通过，提交成功。
2. state_version 从 30 推进到 31。
3. patch_B 创建 tx_B。
4. tx_B 检查 expected_base_version = 30，但 current_state_version = 31。
5. write_set 与 tx_A 相同，检测为 hard_conflict。
6. tx_B 不提交，直接 rolled_back。
7. 发布 transaction.conflict_detected。
8. 返回 controller_instruction = mark_turn_degraded 或 request_conflict_resolution。
```

#### 输出对象

```yaml
transaction_result:
  transaction_id: "tx_B"
  status: "rolled_back"
  decision: "hard_conflict"
  conflict:
    path: "/world_state/city_gate/status"
    committed_by: "tx_A"
  controller_instruction:
    instruction: "mark_turn_degraded"
    reason: "conflicting_world_state_patch"
```

#### 对 Controller 的影响

根据 policy：

```text
MVP：标记 Turn degraded，继续后续流程。
完整版：调用 Conflict Resolver Service Agent，生成补偿 Patch 或分支 Timeline。
```

#### 对 State / Memory / Trace 的影响

```text
State：只保留 tx_A 的 committed state。
Memory：tx_B 不进入长期 Memory。
Trace：记录 tx_B 的 conflict 与 rollback。
Context：刷新到 state_version 31。
```

#### 最终结果

```text
Turn Output 必须说明：城门状态采用 tx_A 的结果；存在一个被回滚的冲突 Patch；该 Turn 为 degraded。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. StatePatchProposal schema 校验。
2. transaction_id 创建。
3. optimistic state_version 检查。
4. 单 Patch 原子提交。
5. pending transaction rollback。
6. committed transaction 的简单 inverse_patch 回滚。
7. commit_record / rollback_record。
8. context_dirty flag。
9. memory_commit_request outbox。
10. trace_record 最小记录。
11. Controller instruction 返回。
```

### 20.2 MVP 可以不做

```text
1. 多 Patch 复杂合并。
2. 自动 rebase。
3. 分支 Timeline。
4. 多候选并行 State。
5. 复杂补偿 Patch。
6. 可视化事务图。
7. 高级 human review workflow。
8. Trace 压缩。
9. 跨服务分布式事务。
10. 复杂 Memory 二阶段提交。
```

### 20.3 MVP 数据结构

```yaml
mvp_state_transaction:
  transaction_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  patch_id: string
  status: "created" | "committed" | "rolled_back" | "failed"
  state_version_before: number
  state_version_after: number | null
  source_refs:
    message_id: string | null
    event_id: string | null
    action_id: string | null
  failure_reason: string | null
  trace_id: string

mvp_state_patch:
  patch_id: string
  target_layer: string
  target_path: string
  op: "add" | "replace" | "append" | "merge" | "mark_degraded"
  value: any
  expected_base_version: number

mvp_commit_record:
  commit_id: string
  transaction_id: string
  patch_id: string
  state_version_before: number
  state_version_after: number
  inverse_patch: object | null
  created_at: string
```

### 20.4 MVP Runtime 流程

```text
State Patch Proposal
→ validate schema
→ check permission_snapshot
→ check expected_base_version == current_state_version
→ apply patch in state store transaction
→ create commit_record
→ increment state_version
→ mark context_dirty
→ enqueue memory_commit_request
→ write trace
→ return continue_stage

失败：
→ rollback pending
→ write rollback_record
→ write trace
→ return block / degrade
```

### 20.5 MVP 验收标准

| 验收项              | 标准                                          |
| ---------------- | ------------------------------------------- |
| Agent 不能直写 State | 只有 StatePatchProposal 可进入事务模块。              |
| Patch 冲突可检测      | expected_base_version 不一致时拒绝提交。             |
| Commit 可追踪       | 每次成功写入都有 commit_record。                     |
| Rollback 可追踪     | 每次失败都有 rollback_record。                     |
| Context 不污染      | rollback 的 Patch 不会进入 Context View。         |
| Memory 可降级       | Memory Commit 失败不破坏 State，但会标记 degraded。    |
| Stage 可继续        | 非致命事务失败可返回 degraded instruction。            |
| Final Output 可解释 | 若存在 degraded / rollback，Final Output 能引用摘要。 |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                             |
| --------------- | ------------------------------------------------------------------------------ |
| 并发              | 支持多 Agent 并发 Patch，使用 read_set / write_set / lock-free optimistic transaction。 |
| 分支 Timeline     | 沙盒推演、剧情推演中允许多个状态分支同时存在。                                                        |
| 多候选方案           | 决策会议中不同方案可各自维护 candidate_state。                                                |
| 高级回滚            | 支持 checkpoint restore、inverse patch、compensation、downstream invalidation。      |
| 权限系统            | 更细粒度 path-level capability。                                                    |
| 可视化调试           | 展示 transaction graph、state version timeline、rollback chain。                    |
| Replay          | 从 checkpoint + commit log 重建任意 Stage 状态。                                       |
| 审计              | 检查越权写入、无 Trace 写入、Stage Output 引用非法版本。                                         |
| 质量门禁            | Pre-commit Gate、Post-commit Gate、Rollback Gate。                                |
| Memory Commit   | 支持 Memory outbox、幂等写入、失败重放。                                                    |
| Trace 压缩        | 大型会议中压缩 Patch value，只保留 hash + object ref。                                     |
| Artifact 管理     | Patch value 可引用 artifact_ref，事务只验证引用。                                          |
| Runtime Patch   | 管理 Runtime 参数变更的事务，如用户修改流程参数。                                                  |
| Impact Analysis | 回滚已提交事务前分析影响了哪些 Stage Output、Context View、Memory Entry。                        |

---

## 22. 工程落地建议

### 22.1 模块类型

推荐定位：

```text
Runtime Component
+ State Management Protocol Layer
+ Transaction Store
+ Rollback Coordinator
```

不建议做成 Agent。

原因：

```text
1. 它处理确定性事务逻辑，不需要自然语言推理。
2. 它必须可测试、可回放、可审计。
3. 它处于 State 写入关键路径，不能依赖不稳定生成。
```

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务。
作为 Runtime Kernel 内部模块即可。
```

完整版：

```text
可以独立为 State Transaction Service。
尤其当存在分布式 Worker、并发 Agent、长流程 Replay 时。
```

### 22.3 是否需要持久化

需要。

| 内容                 | 持久化位置                         |
| ------------------ | ----------------------------- |
| transaction status | Transaction Store             |
| commit record      | State Store / Transaction Log |
| rollback record    | Transaction Log               |
| checkpoint ref     | State Store                   |
| memory outbox      | Outbox Table                  |
| trace              | Trace Store                   |
| patch full value   | 小值存在 log，大值进 Object Store     |

### 22.4 是否需要缓存

需要轻量缓存：

```text
- current_state_version
- active_transaction_lock
- stage checkpoint ref
- transaction_policy
```

但不能只依赖缓存完成提交。

### 22.5 是否需要事件驱动

需要。

核心事件：

```text
transaction.created
transaction.prepared
transaction.committed
transaction.rolled_back
transaction.conflict_detected
transaction.permission_denied
transaction.rollback_failed
state.version_changed
context.refresh.requested
memory.commit.requested
```

### 22.6 是否需要事务

必须需要。

MVP 至少保证：

```text
apply patch + update state_version + write commit_record + write outbox + write minimal trace
```

在同一个数据库事务中完成，或使用 outbox pattern 保证最终一致。

### 22.7 是否需要异步执行

```text
commit / rollback：同步。
memory commit：可异步。
trace detail enrichment：可异步。
audit / replay：异步。
impact analysis：完整版可异步。
```

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
- Fake State Store
- Fake Permission Runtime
- Fake Quality Gate Arbiter
- Fake Memory Commit Pipeline
- Fake Trace Store
- Conflict Scenario Generator
- Rollback Failure Simulator
```

### 22.9 推荐工程结构

```text
/modules/state-transaction/
  index.ts
  types.ts

  runtime.ts
  # create / prepare / commit / rollback 主流程

  validator.ts
  # patch schema、target path、state layer 校验

  permission-binding.ts
  # 消费 Permission Runtime 的 snapshot

  conflict-detector.ts
  # read_set / write_set / version 冲突检测

  commit-planner.ts
  # 编译 commit plan、inverse patch

  rollback-coordinator.ts
  # pending rollback、inverse patch、checkpoint restore、compensation

  checkpoint.ts
  # checkpoint 创建与恢复

  memory-outbox.ts
  # memory_commit_request 生成与 outbox

  context-invalidation.ts
  # context_dirty flag 与 refresh request

  trace.ts
  # transaction trace record

  audit.ts
  # replay / audit 检查

  policy.ts
  # transaction_policy / rollback_policy / conflict_policy

  adapters/
    state-store.adapter.ts
    trace-store.adapter.ts
    event-service.adapter.ts
    quality-gate.adapter.ts
    memory-system.adapter.ts

  tests/
    commit-success.test.ts
    permission-denied.test.ts
    version-conflict.test.ts
    rollback-pending.test.ts
    rollback-committed.test.ts
    memory-failure-degrade.test.ts
    context-refresh-required.test.ts
    replay-consistency.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                           |
| ----------------------------------------- | ---- | ------------------------------------------------------------ |
| Stage-driven                              | 是    | 事务在 Stage / Turn / Agent Invocation 边界被调用，不允许自由写入。           |
| Controller 轻量调度                           | 是    | Controller 只解释 transaction_result，不内置事务规则。                   |
| Service / Participant 分离                  | 是    | Participant Agent 只能提出输出；Service / Runtime 处理 Patch 与事务。     |
| Agent Output 不直写 State                    | 是    | 只接受 State Patch Proposal，拒绝自然语言直接修改 State。                   |
| Message / Event / Action / State Patch 分层 | 是    | Message / Event / Action 只作为 source_chain，Patch 才进入事务。       |
| Context 动态刷新且不污染                          | 是    | 只有 committed_state_version 可进入 Context View；rollback 后触发刷新。  |
| Permission / Capability 受控                | 是    | Patch commit 前必须绑定 permission_snapshot。                      |
| Quality Gate 过程化                          | 是    | 支持 pre-commit gate、rollback gate、output state gate。          |
| Trace / Replay 可用                         | 是    | commit_record / rollback_record / state_version 是 Replay 核心。 |
| Memory Commit 受控                          | 是    | Commit 后生成 memory outbox，失败可降级但不污染 State。                    |
| 可降级、可中断、可回滚                               | 是    | 支持 block、degrade、rollback、human_review、terminate。            |
| 可工程落地                                     | 是    | 提供数据结构、API、事务流程、测试桩和工程目录。                                    |

---

# 最终总结

```text
State Transaction 与 Rollback 模块的本质是：
Multi-Agent Meeting Runtime 的状态写入安全阀。

它不负责理解 Agent 说了什么，
不负责判断观点好坏，
不负责生成最终输出，
也不负责调度会议流程。

它只负责一件关键事情：

任何想影响 State 的东西，
都必须以 State Patch Proposal 的形式进入事务，
经过权限、冲突、质量、版本、Trace 校验，
然后才能 Commit；
一旦失败，必须 Rollback、Degrade、Interrupt 或 Human Review。

因此，它是整个系统从“多 Agent 生成内容”
走向“可控 Runtime 状态演进”的关键工程模块。
```
