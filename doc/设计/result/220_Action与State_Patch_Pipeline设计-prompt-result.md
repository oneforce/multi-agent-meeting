已按附件里的 Stage-driven、Agent Output 不直写 State、Message/Event/Action/State Patch 分层、State Patch 必须经 Permission/Conflict/Transaction/Commit，以及 Controller 轻量调度原则来展开。  附件也明确了 Controller 是调度执行者，规则模块只返回约束、State Patch Proposal、Degraded State、Controller Instruction，正式写入仍交给 State Management Agent。

# 220_Action 与 State Patch Pipeline 设计模块设计文档

---

## 1. 模块一句话定义

**Action 与 State Patch Pipeline 是 Multi-Agent Meeting Runtime 中负责把 Event / Action Proposal 转换为受权限、冲突、事务、质量门禁、Trace 和 Memory Commit 约束的 State Patch，并安全提交到 State 的运行时状态变更管线。**

它解决的核心问题是：

```text
Agent / Event / Action 不能直接改变系统状态，
所有对 Meeting / Stage / Turn / Agent / Context / Output / Memory 的影响，
都必须经过可验证、可回滚、可追踪的 State Patch Pipeline。
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 具体问题                                                                          |
| ----------------------------- | ----------------------------------------------------------------------------- |
| 流程控制问题                        | Agent 输出后可能直接改变 Stage 进度、跳转流程、结束会议，Controller 无法判断这些变化是否合法                    |
| Agent 输出不可控问题                 | Participant Agent 可以通过自然语言暗示“更新状态”“进入下一阶段”“设为最终结论”，导致系统退化成自由群聊                |
| State 污染问题                    | 多个 Agent 同时修改 Meeting State、Stage State、World State、Character State，缺少权限和冲突检测 |
| Message / Event / Action 混乱问题 | Message 被当作 Action，Event 被当作 State Patch，导致语义通信、运行事实、操作意图、状态变更混在一起            |
| Context 污染问题                  | 未验证的 Action 可能把不该进入 Context 的信息写入 State，后续 Agent 获得越权信息                       |
| Trace / Replay 不可用问题          | 如果没有记录 Action 到 Patch 的转换、校验、提交过程，后续无法复盘为什么状态发生变化                             |
| 质量门禁缺失问题                      | 低质量、无证据、越权、冲突的 Action 可能被直接提交，导致 Final Output 不可靠                             |
| 工程扩展困难问题                      | 每个 Meeting Type 各自写状态更新逻辑，难以复用、测试、审计、回滚和权限控制                                  |

---

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Pipeline 的解决方式                                                  |
| ---------------------- | --------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 只接受结构化 Action Proposal，不接受自然语言直写 State                          |
| Agent 自主性 vs 系统可控性     | Agent 可提出 Action，但 Action 是否生效由 Pipeline 决定                     |
| 流程灵活性 vs 状态一致性         | 支持不同会议类型的 Action，但统一经过 Patch Contract 和 Transaction             |
| 上下文充分性 vs 认知隔离         | Patch 写入后触发 Context Refresh，而不是直接污染 Context View                |
| 并发执行 vs 事务安全           | 通过 Patch Set、State Version、Conflict Check、Transaction Lock 控制并发 |
| 质量判断 vs Controller 轻量化 | Controller 只调度 Pipeline，权限、冲突、质量、提交由专门组件处理                      |
| 可解释输出 vs 黑箱状态变化        | 每次 State Diff 都绑定 Action、Event、Permission、Gate、Trace、Reason     |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

该模块不是 Participant Agent，也不应该被设计成普通 Service Agent。

推荐定位：

```text
Runtime Kernel 层
+ State Management 层
+ Permission / Capability 层
+ Quality Gate 层
+ Trace / Audit 层
```

更准确地说，它是：

```text
Runtime Component
+ Protocol Pipeline
+ State Transaction Service
+ Policy Enforcement Layer
```

它可以调用 Service Agent，例如 State Management Agent、Quality Gate Arbiter、Conflict Resolver Agent，但自身不扮演会议角色。

---

### 3.2 与系统对象关系

| 对象                               | 关系                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Agent 输出后、Event 处理后、Stage 完成前调用本 Pipeline；Pipeline 返回 commit / reject / repair / degrade / interrupt 指令 |
| Runtime Kernel                   | Pipeline 属于 Runtime Kernel 的状态变更子系统，负责维护 Runtime 状态一致性                                                               |
| Stage Runtime                    | Stage Runtime 通过 Pipeline 更新 Stage State、Stage Progress、Stage Output Ref、Gate Result                                 |
| Turn Runtime                     | Turn Mode 中每轮产生的 Action 先进入 Turn Patch Buffer，轮末再合并或回滚                                                               |
| Agent Invocation Gateway         | Pipeline 的提交结果会触发 Context Refresh，影响下一次 Agent Invocation 的 Context View                                              |
| Agent Output Normalizer          | 上游依赖；Normalizer 把 Agent Output 转为 Message / Action Proposal，Pipeline 不直接解析自然语言                                       |
| Message System                   | 间接依赖；Message 可触发 Event，Event 可生成 Action，Action 进入 Pipeline                                                           |
| Event Service                    | 直接依赖；Event Service 将部分 Event 编译为 Action Proposal 或 State Patch Proposal                                              |
| Action Pipeline                  | 本模块包含 Action Validation、Action-to-Patch Compilation、Action Impact Analysis                                           |
| State Management Agent           | 强依赖；正式 State 写入由 State Management Agent 或 State Store Transaction API 完成                                             |
| Memory System                    | Pipeline 提交成功后生成 Memory Commit Request；Memory 写入失败不应回滚核心 State，除非策略要求                                                |
| Context Manager                  | Pipeline 提交 State Patch 后请求 Context Refresh，避免旧 Context 继续使用                                                         |
| Quality Gate Arbiter             | 对高风险 Action、关键 Patch、Stage Output Patch 进行 Gate 检查                                                                   |
| Trace Replay Audit               | 每个 Action、Patch、Commit、Rollback、Reject 都必须进入 Trace                                                                   |
| Permission Runtime               | 强依赖；所有 Action 和 Patch 都要检查 actor / source / capability / target scope                                                |
| Artifact Store / Object Registry | Patch 不直接存大对象，只写 artifact_ref / object_ref；Artifact 本体由 Store 管理                                                     |

---

## 4. 模块核心职责

| 职责                      | 说明                                                              | 输入                                            | 输出                       | 触发时机                             | 下游影响                                   |
| ----------------------- | --------------------------------------------------------------- | --------------------------------------------- | ------------------------ | -------------------------------- | -------------------------------------- |
| Action Proposal 接收      | 接收 Event Service、Controller、Service Agent 产生的 Action Proposal   | action_proposal、event_ref、trace_context       | action_intake_record     | Event 处理后、Agent 输出后              | 决定是否进入校验                               |
| Action Schema 校验        | 检查 Action 类型、字段、来源、目标、幂等键是否合法                                   | action_proposal、action_contract               | valid / invalid          | Action 进入 Pipeline 时             | 非法 Action 被 reject 或 drop              |
| Permission Check        | 检查 source agent / service / runtime 是否有操作目标 State 的权限           | action、permission_snapshot、capability_profile | permission_result        | Patch 生成前                        | 阻止越权写入                                 |
| Action-to-Patch 编译      | 将操作意图转换为结构化 State Patch Proposal                                | valid_action、current_state、patch_policy       | state_patch_proposal     | Action 通过基础校验后                   | 生成可提交的状态变更                             |
| Patch Impact Analysis   | 分析 Patch 会影响哪些 State Plane、Context、Memory、Output、Stage Progress | patch_proposal、state_index                    | impact_report            | Patch 校验前                        | 决定需要哪些 Gate 和锁                         |
| Conflict Check          | 检查 Patch 与当前 State Version、并发 Patch、Stage Contract 是否冲突         | patch、state_version、pending_patches           | conflict_result          | Transaction 前                    | 冲突则 merge / repair / rollback / reject |
| Quality Gate 触发         | 对关键 Patch 触发一致性、证据、风险、输出结构等 Gate                                | patch、impact_report、gate_policy               | gate_result              | Commit 前                         | 失败可能阻止 Stage 完成                        |
| Transaction Commit      | 以事务方式提交 Patch，并生成 State Diff                                    | patch_set、transaction_context                 | commit_result、state_diff | Gate 通过后                         | 正式更新 State                             |
| Rollback / Compensation | 对失败事务或撤销请求执行回滚或补偿 Patch                                         | transaction_id、rollback_policy                | rollback_result          | Commit 失败、Interrupt、Replay Debug | 恢复一致状态                                 |
| Memory Commit Request   | 将可长期保留的状态摘要、决策、证据、风险写入 Memory Pipeline                          | state_diff、memory_policy                      | memory_commit_request    | State Commit 成功后                 | 更新 Memory 或标记 degraded                 |
| Context Refresh Request | 根据 State Diff 请求 Context Manager 刷新 Context View                | state_diff、impact_report                      | context_refresh_request  | Commit 成功后                       | 影响后续 Agent 输入                          |
| Trace Record 生成         | 记录 Action、Patch、权限、冲突、Gate、事务、状态差异                              | pipeline_runtime_record                       | trace_record             | 每次 Pipeline 执行后                  | 支持 Replay / Audit                      |

---

## 5. 模块不负责什么

| 不负责事项                | 应由谁负责                                                      | 原因                                     |
| -------------------- | ---------------------------------------------------------- | -------------------------------------- |
| 不负责主持会议流程            | Meeting Controller                                         | Pipeline 只处理状态变更，不决定会议整体编排             |
| 不负责自然语言理解            | Agent Output Normalizer / Message-to-Event / Event Service | Pipeline 只处理结构化 Action 和 Patch         |
| 不负责 Message Routing  | Message System                                             | Message 是通信对象，Pipeline 不决定消息给谁看        |
| 不负责 Event Queue 调度   | Event Service / Runtime Kernel                             | Pipeline 可发布 Event Request，但不直接管理事件队列  |
| 不负责最终报告生成            | Output Generator                                           | Pipeline 只提交 Output State Patch，不写报告正文 |
| 不负责长期 Memory 检索策略    | Memory System                                              | Pipeline 只发 Memory Commit Request      |
| 不负责 Agent 调用顺序       | Controller / Agent Invocation Scheduler                    | Pipeline 只通过结果影响是否继续、暂停、降级             |
| 不负责业务评价本身            | Quality Gate Arbiter / Supervisor Agent                    | Pipeline 只触发 Gate，不替代业务评审              |
| 不负责 Artifact 内容存储    | Artifact Store                                             | Pipeline 只写 artifact_ref，不保存大对象        |
| MVP 不负责复杂分支 Timeline | Timeline Manager / Future Extension                        | MVP 先保证单线事务一致性                         |

危险边界：

```text
不能让 Pipeline 直接调用 Participant Agent。
不能让 Pipeline 直接解释自然语言。
不能让 Pipeline 根据业务偏好生成最终结论。
不能让 Pipeline 绕过 Permission Runtime 直接写 State。
不能让 Pipeline 把 Trace 当 Memory 使用。
```

---

## 6. 核心概念与数据对象

| 概念                       | 定义                                    | 作用                                    | 生命周期                  | 是否入 State               | 是否入 Memory  | 是否进入 Trace | 是否用户可见 |
| ------------------------ | ------------------------------------- | ------------------------------------- | --------------------- | ----------------------- | ----------- | ---------- | ------ |
| Action Proposal          | 对系统产生影响的结构化操作意图                       | 表示“想做什么”                              | Runtime 临时，成功后可保留引用   | 可存 ref                  | 否           | 是          | 默认不可见  |
| Action Contract          | Action 类型、字段、权限、目标范围定义                | 校验 Action 合法性                         | Template 长期配置         | 是，作为配置 ref              | 否           | 是          | 否      |
| Action Validation Result | Action Schema / Source / Target 校验结果  | 决定是否继续                                | Runtime 临时            | 否                       | 否           | 是          | 失败摘要可见 |
| State Patch Proposal     | 对 State 的结构化修改提案                      | 表示“要改哪里、如何改”                          | Runtime 临时，提交后生成 diff | pending 时可入 Stage State | 否           | 是          | 默认不可见  |
| Patch Contract           | State Patch 允许修改的 State Plane、路径、操作类型 | 防止任意写 State                           | Template / Policy     | 是                       | 否           | 是          | 否      |
| Patch Set                | 一组需要原子提交的 Patch                       | 支持事务提交                                | Transaction 生命周期      | 是，pending / committed   | 否           | 是          | 否      |
| State Diff               | Commit 后产生的实际状态差异                     | Replay / Context Refresh / Output 引用  | 持久化                   | 是                       | 可摘要入 Memory | 是          | 部分可见   |
| Permission Result        | 对 Action / Patch 的权限判断                | 阻止越权操作                                | Runtime 临时，审计持久化      | 否                       | 否           | 是          | 失败摘要可见 |
| Conflict Result          | Patch 与当前 State / pending Patch 的冲突判断 | 决定 merge / reject / repair            | Runtime 临时            | 否                       | 否           | 是          | 失败摘要可见 |
| Transaction Context      | 一次状态提交事务的上下文                          | 支持 commit / rollback                  | Transaction 生命周期      | 是                       | 否           | 是          | 否      |
| Commit Result            | Patch 提交结果                            | 通知 Controller 是否继续                    | Runtime + Trace       | 是                       | 可摘要入 Memory | 是          | 部分可见   |
| Rollback Record          | 回滚或补偿记录                               | 保证状态一致性和审计                            | 持久化                   | 是                       | 可摘要入 Memory | 是          | 部分可见   |
| Impact Report            | Patch 影响范围分析                          | 决定 Context Refresh、Memory Commit、Gate | Runtime 临时            | 可入 debug state          | 否           | 是          | 否      |
| Memory Commit Request    | 请求 Memory System 写入摘要                 | 将状态变化转为记忆                             | Runtime 临时            | 可入 Memory Commit State  | 是，成功后       | 是          | 否      |
| Context Refresh Request  | 请求 Context Manager 刷新 Context View    | 避免上下文污染或陈旧                            | Runtime 临时            | 可入 Context State        | 否           | 是          | 否      |
| Pipeline Runtime Record  | Pipeline 本次执行记录                       | 调试、审计、Replay                          | 持久化                   | Debug State             | 否           | 是          | 否      |

对象层级：

```text
Event
→ Action Proposal
→ Action Validation Result
→ State Patch Proposal
→ Patch Set
→ Transaction
→ State Diff
→ Commit Result
→ Memory Commit Request
→ Context Refresh Request
→ Trace Record
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                    | 是否必需   |
| -------------------- | ------------------------------------- | ------ |
| meeting_id           | 当前 Meeting 实例 ID                      | 是      |
| meeting_type         | 当前会议类型，用于选择 Action / Patch Policy     | 是      |
| stage_id             | 当前 Stage ID                           | 是      |
| turn_id              | Turn Mode 中当前 Turn ID，非 Turn Mode 可为空 | 否      |
| agent_id             | Action 来源 Agent；系统事件可为空               | 否      |
| invocation_reason    | 本次 Agent / Service / Runtime 调用原因     | 是      |
| current_state        | 当前 State Snapshot 或 State Ref         | 是      |
| current_context_view | 当前 Agent / Stage 可见上下文，用于检查越界         | 否      |
| latest_agent_output  | 上游 Agent 原始输出引用，只做 trace，不直接解析        | 否      |
| latest_message       | 触发 Action 的 Message Ref               | 否      |
| latest_event         | 触发 Action 的 Event Ref                 | 否      |
| action_proposal      | 待处理 Action Proposal                   | 常规入口必需 |
| state_patch_proposal | 已生成 Patch 时可直接进入 Patch 校验入口           | 否      |
| permission_snapshot  | 当前权限快照                                | 是      |
| memory_snapshot      | 当前 Memory 相关引用，用于冲突和证据检查              | 否      |
| trace_context        | 链路追踪上下文                               | 是      |

---

### 7.2 输出

| 输出                      | 说明                                                                    |
| ----------------------- | --------------------------------------------------------------------- |
| controller_instruction  | 给 Controller 的下一步动作，如 continue / pause / repair / degrade / terminate |
| runtime_decision        | Pipeline 对本次 Action / Patch 的最终裁决                                     |
| normalized_object       | 规范化后的 Action / Patch 对象                                               |
| message                 | 通常不生成业务 Message；可生成 system notification message request               |
| event                   | 生成 action.accepted、patch.committed、patch.rejected 等 Event Request     |
| action_proposal         | 可能生成派生 Action，如 request_repair、request_human_review                   |
| state_patch_proposal    | Action-to-Patch 编译结果                                                  |
| context_refresh_request | State 变化后请求刷新 Context                                                 |
| quality_gate_request    | 高风险 Patch 提交前请求 Gate                                                  |
| memory_commit_request   | Commit 成功后请求 Memory 写入                                                |
| trace_record            | Pipeline 全过程记录                                                        |
| audit_result            | 对权限、冲突、质量、回滚可解释审计结果                                                   |
| user_visible_summary    | 面向用户的简短状态变化摘要，仅在策略允许时展示                                               |

---

## 8. Runtime 执行流程

### 8.1 完整执行步骤

#### Step 1：Controller / Runtime Kernel 调用 Pipeline

输入：

```text
action_proposal 或 state_patch_proposal
+ meeting_id / stage_id / turn_id
+ current_state
+ permission_snapshot
+ trace_context
```

处理：

```text
创建 pipeline_run_id
绑定 trace_context
读取 Action / Patch Policy
锁定必要 State Ref
```

输出：

```text
pipeline_runtime_record.started
```

失败处理：

```text
输入缺失 → reject_action 或 degraded
Trace 初始化失败 → 继续执行但标记 trace_degraded
```

---

#### Step 2：Action Intake 与 Schema 校验

输入：

```text
action_proposal
action_contract
meeting_type_policy
```

处理：

```text
校验 action_type
校验 source_type
校验 target_state_plane
校验 payload schema
校验 idempotency_key
```

输出：

```text
action_validation_result
```

失败处理：

```text
invalid_schema → reject
unsupported_action_type → skip_with_trace
empty_action → drop_silently 或 warning，按策略配置
```

是否影响 Stage：

```text
普通 Action 失败不一定阻断 Stage；
关键 Action 失败可能导致 Stage partial / degraded。
```

---

#### Step 3：Permission / Capability Check

输入：

```text
valid_action
permission_snapshot
agent_capability
service_capability
runtime_capability
```

处理：

```text
检查 actor 是否能提出该 Action
检查是否能修改 target_state_path
检查是否能影响 Stage Flow / Output / Memory
检查是否越过 Context Visibility
```

输出：

```text
permission_result
```

失败处理：

```text
越权 → reject + trace + optional security_event
可修复越权 → request_repair
关键越权 → interrupt / human_review
```

---

#### Step 4：Action-to-State Patch 编译

输入：

```text
valid_action
current_state
patch_contract
state_schema
```

处理：

```text
将 action intent 编译为 one or more state_patch_proposal
补全 patch metadata
绑定 source_event_ref / source_message_ref
生成 patch_target_paths
生成 expected_state_version
```

输出：

```text
state_patch_proposal 或 patch_set
```

失败处理：

```text
无法编译 → reject_action
字段缺失 → repair_required
业务不确定 → degrade 或 human_review
```

---

#### Step 5：Patch Impact Analysis

输入：

```text
state_patch_proposal
state_index
stage_contract
context_policy
memory_policy
```

处理：

```text
识别影响 Meeting / Stage / Turn / Agent / Context / Memory / Output 哪些平面
判断是否影响 Stage completion
判断是否需要 Quality Gate
判断是否需要 Context Refresh
判断是否需要 Memory Commit
```

输出：

```text
impact_report
quality_gate_request?
context_refresh_plan?
memory_commit_plan?
```

---

#### Step 6：Patch Validation

输入：

```text
patch_proposal
patch_contract
state_schema
current_state
```

处理：

```text
校验 patch op: add / replace / remove / append / merge / link / unlink
校验 target path 是否存在或允许创建
校验 value type
校验 invariant rule
校验 required evidence
```

输出：

```text
patch_validation_result
```

失败处理：

```text
invalid_patch → reject_patch
missing_evidence → quality_gate_failed / repair_required
invariant_violation → block
```

---

#### Step 7：Conflict Check

输入：

```text
patch_set
current_state_version
pending_transactions
turn_patch_buffer
```

处理：

```text
检查版本冲突
检查路径冲突
检查语义冲突
检查并发冲突
检查 Stage Contract 冲突
```

输出：

```text
conflict_result
```

失败处理：

```text
可合并 → merge_patch
不可合并 → reject / rollback / human_review
Turn Mode 冲突 → 保留到 turn_end_convergence
```

---

#### Step 8：Quality Gate

输入：

```text
patch_set
impact_report
gate_policy
evidence_refs
claim_refs
```

处理：

```text
调用 Quality Gate Arbiter
检查证据、风险、一致性、输出结构、权限影响
```

输出：

```text
gate_result: pass / warning / repair_required / block / degraded
```

失败处理：

```text
repair_required → Controller 调用 repair service
block → 不提交 Patch
degraded → 可提交但标记 degraded
```

---

#### Step 9：Transaction Commit

输入：

```text
patch_set
transaction_context
state_lock
```

处理：

```text
开启事务
再次检查 state_version
应用 patch
生成 state_diff
更新 state_index
提交事务
```

输出：

```text
commit_result
state_diff
transaction_id
```

失败处理：

```text
commit_failed → rollback
lock_timeout → retry_once 或 interrupt
version_changed → conflict_recheck
```

---

#### Step 10：Commit 后处理

输入：

```text
state_diff
impact_report
commit_result
```

处理：

```text
生成 memory_commit_request
生成 context_refresh_request
生成 event_requests
生成 trace_record
```

输出：

```text
memory_commit_request
context_refresh_request
event_requests
controller_instruction
```

失败处理：

```text
Memory Commit 失败 → 标记 memory_degraded
Context Refresh 失败 → 阻止下一次 Agent Invocation 或重建 Context
Trace 写入失败 → trace_degraded，但核心状态已提交
```

---

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Action / Patch Pipeline Input
→ Action Schema Validate
→ Permission / Capability Check
→ Action-to-Patch Compile
→ Patch Validate
→ Impact Analysis
→ Conflict Check
→ Quality Gate
→ Transaction Commit / Rollback
→ Memory Commit Request
→ Context Refresh Request
→ Trace Record
→ Controller Instruction
```

---

### 8.3 同步、异步与并发

| 场景                           | 执行方式                                |
| ---------------------------- | ----------------------------------- |
| 单个 Agent 输出后的普通 Action       | 同步执行，返回后 Controller 再决定下一步          |
| Turn Mode 中多个 Agent 的 Action | 可并发收集，进入 Turn Patch Buffer，轮末统一合并   |
| 高风险 Patch Gate               | 可异步调用 Quality Gate，但 Stage 完成必须等待结果 |
| Memory Commit                | Commit 后可异步，但失败要写 degraded 标记       |
| Trace Record                 | 最好同步写最小 Trace，详细 Trace 可异步补写        |
| Context Refresh              | 对下一次 Agent Invocation 是同步前置要求       |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用  | 说明                                             |
| -------------------- | ----- | ---------------------------------------------- |
| Meeting 创建时          | 可选    | 初始化状态版本、Patch Policy、Transaction Scope         |
| Runtime Manifest 编译时 | 可选    | 编译 Action Contract / Patch Contract            |
| Stage 启动前            | 可选    | 初始化 Stage State Patch 或检查 Stage State 是否可写     |
| Agent 调用前            | 通常不调用 | 由 Context Manager / Permission Runtime 处理      |
| Agent 输出后            | 必须    | Agent Output Normalizer 产出 Action 后进入 Pipeline |
| Message 生成后          | 间接    | Message-to-Event 后可能触发 Action                  |
| Event 进入队列后          | 必须视情况 | Event Service 将 Event 编译为 Action               |
| Action 生成后           | 必须    | Action 不能绕过 Pipeline                           |
| State Patch 提交前      | 必须    | 所有 Patch 必须经过校验和事务                             |
| Stage 完成前            | 必须    | Stage Output Patch、Completion Patch 必须提交       |
| Final Output 前       | 必须    | Final Output State Patch 必须经过 Gate 和 Commit    |
| Interrupt 发生时        | 必须    | 可能需要 rollback、degrade、pause state              |
| Replay / Debug 时     | 必须    | 使用 Trace 重放 Action → Patch → State Diff        |

---

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
pipeline_request:
  request_id: "apr_2026_00081"
  meeting_id: "meeting_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_option_evaluation"
  turn_id: null

  source:
    source_type: "service_agent"
    agent_id: "evaluation_structuring_agent"
    invocation_reason: "stage_output_generated"

  latest_refs:
    agent_output_ref: "agent_output_889"
    message_ref: "msg_440"
    event_ref: "evt_stage_output_ready"

  action_proposal:
    action_id: "act_1001"
    action_type: "append_candidate_evaluation"
    target_state_plane: "stage_state"
    target_path: "/candidate_evaluations"
    payload:
      candidate_id: "candidate_A"
      score:
        feasibility: 0.82
        risk: 0.34
      evidence_refs:
        - "claim_12"
        - "evidence_09"
    idempotency_key: "stage_option_evaluation:candidate_A:evaluation_v1"

  runtime_context:
    current_state_ref: "state_snapshot_778"
    current_state_version: 17
    permission_snapshot_ref: "perm_snapshot_033"
    memory_snapshot_ref: "memory_snapshot_021"
    trace_context:
      trace_id: "trace_556"
      parent_span_id: "span_agent_output_889"
```

---

### 9.3 它返回什么结果：YAML 示例

```yaml
pipeline_result:
  request_id: "apr_2026_00081"
  pipeline_run_id: "pipe_992"
  status: "committed"

  runtime_decision:
    decision: "allow_commit"
    reason:
      - "action_schema_valid"
      - "permission_passed"
      - "no_conflict"
      - "quality_gate_passed"

  normalized_action_ref: "act_norm_1001"
  patch_set_ref: "patch_set_501"

  commit_result:
    transaction_id: "txn_3009"
    state_version_before: 17
    state_version_after: 18
    state_diff_ref: "diff_901"

  emitted_event_requests:
    - event_type: "state.patch.committed"
      event_payload_ref: "diff_901"

  context_refresh_request:
    refresh_scope:
      - "stage_context"
      - "agent_context"
    reason: "stage_state.candidate_evaluations.updated"

  memory_commit_request:
    memory_scope: "stage_summary_memory"
    content_ref: "diff_901"
    policy: "summary_only"

  controller_instruction:
    instruction: "continue_stage"
    stage_completion_affected: false

  trace_record_ref: "trace_record_8891"
```

---

### 9.4 Controller 如何解释它的结果

| 模块返回结果                                             | Controller 行为                             |
| -------------------------------------------------- | ----------------------------------------- |
| committed + continue_stage                         | 继续当前 Stage                                |
| committed + refresh_context_before_next_invocation | 调用 Context Manager 后再调 Agent              |
| rejected + skip_action                             | 丢弃该 Action，继续 Stage                       |
| rejected + repair_required                         | 调用对应 Service Agent 修复 Action 或重新生成输出      |
| blocked + interrupt_required                       | 暂停 Stage，进入 Interrupt Policy              |
| conflict + merge_required                          | 调用 Conflict Resolver 或 Turn Convergence   |
| conflict + rollback_required                       | 回滚当前 transaction 或 turn buffer            |
| degraded + continue                                | 继续流程，但 Stage / Final Output 必须显示 degraded |
| human_review_required                              | 暂停自动流程，等待人工确认                             |
| terminate_recommended                              | Controller 根据 Meeting Policy 决定是否终止       |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                          |
| ----------------------- | ----------------------------------------------------------- |
| 是否读取 Message            | 读取 Message Ref 和结构化 metadata，用于 trace、source、visibility 检查  |
| 是否生成 Message            | 默认不生成业务 Message；只可生成 system notification message request    |
| 是否修改 Message            | 不修改 Message；Message 是不可变通信记录                                |
| 是否决定 Message Routing    | 不决定，Routing 属于 Message System                               |
| 是否影响 Message Visibility | 间接影响；Patch Commit 后可能改变 Visibility State，触发 Context Refresh |
| 是否影响 Message-to-Event   | 不直接转换；但可拒绝由非法 Message 派生的 Action                            |

关系原则：

```text
Message 是“说了什么”；
Action 是“想让系统做什么”；
Pipeline 只处理后者。
```

---

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                            |
| --------------------- | ----------------------------------------------------------------------------- |
| 是否订阅 Event            | 订阅 Event Service 派发的 action_required、state_patch_requested、rollback_requested |
| 是否发布 Event            | 通过 Event Request 发布，不直接操作 Event Queue                                         |
| 是否阻断 Event            | 不阻断 Event 本身，只阻断由 Event 派生的 Action / Patch                                    |
| 是否重排 Event            | 不重排，由 Event Service / Runtime Kernel 负责                                       |
| 是否触发 Interrupt        | 可以返回 interrupt_required，由 Controller 触发                                       |
| 是否交给 Event Service 处理 | 所有 Event 仍由 Event Service 管理，Pipeline 只消费结构化结果                                |

典型事件：

```text
action.proposed
action.rejected
patch.proposed
patch.validation_failed
patch.conflict_detected
patch.committed
patch.rollback_requested
patch.rollback_finished
memory.commit.requested
context.refresh.requested
```

---

### 10.3 和 Action 的关系

| 问题                                    | 设计                                                                   |
| ------------------------------------- | -------------------------------------------------------------------- |
| 是否生成 Action                           | 可以生成派生 Action，如 request_repair、request_human_review、request_rollback |
| 是否校验 Action                           | 是，Action Schema、Source、Target、Payload、Idempotency 都要校验               |
| 是否将 Event 转为 Action                   | 不直接做，Event-to-Action 属于 Event Service；Pipeline 接收结果                  |
| 是否判断 Action 是否越权                      | 是，调用 Permission Runtime 判断                                           |
| 是否决定 Action 是否进入 State Patch Pipeline | 是，Action 必须通过 intake、schema、permission、capability 后才进入 Patch 编译      |

Action 分类建议：

| Action 类型           | 说明                                | 是否可生成 Patch                 |
| ------------------- | --------------------------------- | --------------------------- |
| state_update_action | 修改 State                          | 是                           |
| flow_control_action | 影响 Stage / Turn 流程                | 是，写 Runtime State           |
| output_action       | 写 Stage Output / Final Output Ref | 是                           |
| memory_action       | 请求 Memory Commit                  | 间接，是 Memory Commit State    |
| artifact_action     | 注册 Artifact Ref                   | 是                           |
| notification_action | 发系统提示                             | 不一定                         |
| repair_action       | 请求修复                              | 通常写 degraded / repair state |
| rollback_action     | 请求回滚                              | 是                           |

---

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                              |
| ---------------- | --------------------------------------------------------------- |
| 是否生成 Patch       | 是，通过 Action-to-Patch Compiler                                   |
| 是否校验 Patch       | 是，Patch Schema、Target Path、Invariant、Version、Evidence           |
| 是否合并 Patch       | 是，支持 patch_set merge、turn buffer merge、conflict merge           |
| 是否回滚 Patch       | 是，支持 transaction rollback 和 compensation patch                  |
| 是否触发 Transaction | 是，所有正式 State 写入必须在 transaction 内                                |
| 是否写入各类 State     | 不直接写；通过 State Management Agent / State Store Transaction API 写入 |

State Plane 影响：

| State Plane             | 是否可写   | 说明                                              |
| ----------------------- | ------ | ----------------------------------------------- |
| Meeting State           | 可写     | 会议级状态、progress、degraded flag、final refs         |
| Stage State             | 可写     | Stage 产物、候选、评分、Gate Result                      |
| Turn State              | 可写     | Turn 轮次、turn output、turn patch buffer           |
| Agent State             | 受限可写   | Agent runtime status、last_invocation_ref，不写人格核心 |
| Context State           | 可写 ref | 只写 Context View ref / invalidation flag，不写完整上下文 |
| Memory State            | 间接可写   | 通过 Memory Commit Request                        |
| Output State            | 可写 ref | 写 Stage Output / Final Output 的结构化对象引用          |
| Artifact Registry State | 可写 ref | 只写 artifact_ref / object_ref                    |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                   |
| -------------------------- | ---------------------------------------------------- |
| 是否参与 Context Refresh       | 是，Commit 后生成 Context Refresh Request                 |
| 是否生成 Context View          | 不生成，Context Manager 负责                               |
| 是否裁剪上下文                    | 不裁剪，但提供 state_diff、impact_report 给 Context Manager   |
| 是否使用 Context Budget        | 间接使用；Patch 可触发 Context Budget Rebuild                |
| 是否依赖 Visibility Permission | 是，Patch 不能把不可见信息写入可见 State                           |
| 是否防止信息越界                   | 是，通过 Permission + Visibility + Target State Plane 检查 |
| 是否影响 Agent Invocation      | 是，下一次 Agent Invocation 前必须使用刷新后的 Context View        |

防污染规则：

```text
未经 Commit 的 Patch 不进入 Context。
被 Reject 的 Action 不进入 Context。
Trace-only 信息不进入 Agent Context。
Permission-denied 信息不进入任何 Participant Agent Context。
Memory Commit 失败的信息不能被当作已记忆内容注入。
```

---

### 11.2 Memory

| 问题                   | 设计                                                                                          |
| -------------------- | ------------------------------------------------------------------------------------------- |
| 读取哪些 Memory          | 读取 memory_snapshot_ref、relevant evidence refs、prior decisions refs                          |
| 写入哪些 Memory          | 决策摘要、稳定状态变化、长期约束、关键风险、最终输出摘要                                                                |
| 哪些内容只进临时 Memory      | Turn 临时结论、候选池中未入选内容、repair 草稿                                                               |
| 哪些内容进入长期 Memory      | Final decision、confirmed assumptions、user-approved constraints、stable character/world state |
| 哪些内容只进入 Trace        | 被拒绝 Action、越权尝试、冲突过程、Gate 细节、失败堆栈                                                           |
| Memory Commit 的时机    | State Commit 成功之后                                                                           |
| Memory Commit 失败是否降级 | 是，标记 memory_degraded；通常不回滚核心 State                                                          |

Memory Commit 策略：

```text
State Commit 是主路径。
Memory Commit 是后处理。
Memory Commit 失败不应污染 State。
Final Output 必须知道 Memory 是否 degraded。
```

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限检查范围

该模块必须检查：

```text
谁提出 Action
谁被允许提出这类 Action
Action 想修改哪个 State Plane
是否允许修改该 State Path
是否允许影响 Stage Flow / Final Output
是否允许写入 Memory
是否允许暴露给后续 Agent Context
是否允许引用 Artifact / Evidence / Claim
```

---

### 12.2 权限表

| 操作                  | 所需权限                      | 失败处理                     |
| ------------------- | ------------------------- | ------------------------ |
| 提交 Action Proposal  | action:propose            | reject_action            |
| 编译 State Patch      | patch:compile             | block + trace            |
| 修改 Meeting State    | state:write:meeting       | reject / human_review    |
| 修改 Stage State      | state:write:stage         | reject                   |
| 修改 Turn State       | state:write:turn          | reject                   |
| 修改 Agent State      | state:write:agent_runtime | reject / repair          |
| 修改 Context State    | state:write:context_ref   | block                    |
| 请求 Memory Commit    | memory:commit:request     | degrade_memory           |
| 写 Output State      | output:write              | quality_gate_required    |
| 注册 Artifact Ref     | artifact:register_ref     | reject                   |
| 执行 Rollback         | transaction:rollback      | human_review 或 block     |
| 触发 Stage Jump       | flow:stage_transition     | controller_review        |
| 标记 Final Degraded   | output:mark_degraded      | allow if service/runtime |
| 修改 Permission State | permission:admin          | block + security_event   |

权限不足处理策略：

| 权限失败类型        | 处理                           |
| ------------- | ---------------------------- |
| 普通越权          | reject + trace               |
| 可修复越权         | repair_required              |
| 高风险越权         | interrupt + human_review     |
| 系统内部权限缺失      | terminate 或 runtime_error    |
| Context 可见性越界 | block + context_safety_event |
| Memory 写入权限不足 | memory_degraded + continue   |

---

## 13. 和 Quality Gate 的关系

### 13.1 Gate 触发原则

Pipeline 不替代 Quality Gate，但必须知道什么时候触发 Gate。

触发 Gate 的 Patch 类型包括：

```text
Stage Output Patch
Final Output Patch
Decision Patch
Risk / Safety Patch
World / Character / Timeline State Patch
Memory Commit Patch
Permission / Visibility Related Patch
High Impact Flow Control Patch
```

---

### 13.2 Gate 表

| Gate                   | 检查内容                              | 触发时机                 | 失败处理                                  |
| ---------------------- | --------------------------------- | -------------------- | ------------------------------------- |
| Action Schema Gate     | Action 类型、字段、source、target 是否合规   | Action 进入 Pipeline   | reject                                |
| Permission Gate        | 是否越权修改 State / Output / Memory    | Patch 编译前            | reject / interrupt                    |
| Patch Schema Gate      | Patch op、path、value、version 是否合规  | Patch 生成后            | reject / repair                       |
| State Invariant Gate   | 是否破坏状态不变量                         | Commit 前             | block                                 |
| Evidence Gate          | 结论、评分、风险、决策是否有证据                  | 评价 / 决策 / 输出 Patch 前 | repair / degraded                     |
| Consistency Gate       | 是否违反时间线、角色状态、世界观、方案约束             | 推演 / 扮演 / 决策 Patch 前 | repair / rollback                     |
| Risk Gate              | 是否包含硬风险、合规风险、安全风险                 | 高风险 Action 前         | block / human_review                  |
| Output Contract Gate   | Stage Output / Final Output 是否结构化 | Output Patch 前       | repair_required                       |
| Conflict Gate          | 是否与并发 Patch 或 State Version 冲突    | Transaction 前        | merge / reject                        |
| Memory Commit Gate     | 是否值得写入长期 Memory                   | Memory Commit 前      | skip_memory / degraded                |
| Context Pollution Gate | 是否把不可见信息写入可见 Context              | Context Refresh 前    | block                                 |
| Replay Integrity Gate  | Trace 是否足够重放                      | Commit 后             | trace_degraded / block in strict mode |

---

### 13.3 Gate 失败后的处理

| Gate 状态           | Pipeline 行为                    | Controller 行为           |
| ----------------- | ------------------------------ | ----------------------- |
| pass              | 继续 Commit                      | 继续 Stage                |
| warning           | 可 Commit，但记录 warning           | 继续，必要时标记输出              |
| repair_required   | 不 Commit，返回 repair instruction | 调用 Repair Service Agent |
| degraded          | 可 Commit，但附带 degraded patch    | 继续，Final Output 标记限制    |
| block             | 不 Commit                       | Stage 暂停或失败             |
| no_go             | 不 Commit，建议终止或人工审核             | 进入 Interrupt Policy     |
| rollback_required | 执行 rollback                    | 恢复上一稳定状态                |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

必须记录：

```text
Action Proposal 原始引用
Action Normalized 结果
Action Schema 校验结果
Permission Snapshot Ref
Permission Decision
Patch Proposal
Patch Validation Result
Impact Report
Conflict Result
Quality Gate Result
Transaction Begin / Commit / Rollback
State Version Before / After
State Diff Ref
Memory Commit Request
Context Refresh Request
Controller Instruction
Failure / Degraded Reason
```

---

### 14.2 Trace 粒度

| 粒度               | 内容                               |
| ---------------- | -------------------------------- |
| Pipeline Run     | 一次 Action / Patch 处理全过程          |
| Action Span      | Action intake、schema、permission  |
| Patch Span       | compile、validate、impact、conflict |
| Gate Span        | Gate request、result、reason       |
| Transaction Span | lock、apply、commit、rollback       |
| Post Commit Span | memory、context、event、trace       |

---

### 14.3 Replay 如何复现

Replay 必须使用：

```text
Action Proposal
+ Action Contract Version
+ Patch Contract Version
+ State Snapshot Version
+ Permission Snapshot
+ Gate Policy Version
+ Deterministic Patch Compiler Version
+ Commit Order
```

Replay 不应该重新调用 Participant Agent。
Replay 只重放：

```text
Action → Patch → Validation → Commit → State Diff
```

---

### 14.4 Audit 检查什么

| Audit 项   | 检查内容                           |
| --------- | ------------------------------ |
| 权限审计      | 是否有越权 Action 被提交               |
| 状态审计      | State Diff 是否符合 Patch Contract |
| 质量审计      | 高风险 Patch 是否经过 Gate            |
| 证据审计      | 决策 / 评价是否绑定 evidence           |
| 上下文审计     | 是否写入了不可见信息                     |
| Memory 审计 | 长期 Memory 是否只写入稳定信息            |
| 回滚审计      | rollback 是否恢复到一致版本             |
| Replay 审计 | 是否可用 Trace 复现状态变化              |

---

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_556"
  span_id: "span_pipeline_992"
  parent_span_id: "span_event_evt_stage_output_ready"

  module: "action_state_patch_pipeline"
  pipeline_run_id: "pipe_992"

  input_refs:
    action_proposal_ref: "act_1001"
    event_ref: "evt_stage_output_ready"
    message_ref: "msg_440"
    state_snapshot_ref: "state_snapshot_778"
    permission_snapshot_ref: "perm_snapshot_033"

  validation:
    action_schema: "passed"
    permission: "passed"
    patch_schema: "passed"
    conflict: "none"
    quality_gate: "passed"

  transaction:
    transaction_id: "txn_3009"
    state_version_before: 17
    state_version_after: 18
    state_diff_ref: "diff_901"
    status: "committed"

  emitted:
    events:
      - "state.patch.committed"
    context_refresh_request_ref: "ctx_refresh_221"
    memory_commit_request_ref: "mem_commit_778"

  controller_instruction:
    instruction: "continue_stage"

  audit:
    replayable: true
    degraded: false
    reason:
      - "all_required_checks_passed"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                             | 处理方式                                     | 是否中断   | 是否降级 | 是否写 Trace | 是否用户可见   |
| --------------- | -------------------------------- | ---------------------------------------- | ------ | ---- | --------- | -------- |
| 输入缺失            | request schema validate          | reject request；关键输入缺失则 runtime_error     | 视关键程度  | 是    | 是         | 可见摘要     |
| 输出不合规           | Action / Patch schema gate       | repair_required 或 reject                 | 否      | 可能   | 是         | 可见摘要     |
| Message 无法解析    | 上游 Message-to-Event 失败           | 不进入 Pipeline；记录 skipped_action           | 否      | 可能   | 是         | 通常不可见    |
| Event 无法处理      | Event Service 返回 unsupported     | skip event-derived action                | 否      | 可能   | 是         | 可见摘要     |
| Action 越权       | Permission Runtime               | reject + security_event                  | 高风险中断  | 否    | 是         | 可见摘要     |
| State Patch 冲突  | Conflict Check                   | merge / reject / rollback / human_review | 可能     | 可能   | 是         | 可见摘要     |
| Context 超预算     | Context Impact / Context Manager | context_refresh_degraded；压缩 Context      | 否      | 是    | 是         | Final 可见 |
| Memory 写入失败     | Memory Commit Result             | memory_degraded；不回滚核心 State              | 否      | 是    | 是         | Final 可见 |
| Quality Gate 失败 | Gate Result                      | repair / block / degraded / no-go        | 可能     | 可能   | 是         | 可见摘要     |
| 并发冲突            | version mismatch / lock conflict | retry_once / conflict_recheck / reject   | 可能     | 可能   | 是         | 通常不可见    |
| 权限不足            | capability check                 | block / skip / human_review              | 可能     | 否    | 是         | 可见摘要     |
| Trace 写入失败      | trace store error                | 写最小 fallback log；trace_degraded          | 严格模式中断 | 是    | 尝试写       | 可见摘要     |
| Runtime 超时      | timeout monitor                  | rollback active transaction；interrupt    | 是      | 是    | 是         | 可见摘要     |

---

## 16. 数据结构设计

### 16.1 Action Proposal

```yaml
action_proposal:
  action_id:
    type: string
    meaning: "Action 唯一 ID；trace-only + runtime-only"
  action_type:
    type: string
    meaning: "操作类型，例如 append_candidate、update_stage_progress、request_rollback；runtime-only"
  source:
    type: object
    meaning: "Action 来源，可以是 agent / service / runtime / user_intervention；trace-only"
  target_state_plane:
    type: string
    meaning: "目标 State 平面，例如 meeting_state / stage_state / turn_state / output_state；runtime-only"
  target_path:
    type: string
    meaning: "目标 State 路径；runtime-only"
  payload:
    type: object
    meaning: "操作参数；runtime-only，成功后可能进入 State Diff"
  evidence_refs:
    type: array
    meaning: "支撑 Action 的证据引用；trace-only，可被输出引用"
  idempotency_key:
    type: string
    meaning: "防止重复提交；runtime-only + trace"
  source_refs:
    type: object
    meaning: "message_ref / event_ref / agent_output_ref；trace-only"
```

---

### 16.2 State Patch Proposal

```yaml
state_patch_proposal:
  patch_id:
    type: string
    meaning: "Patch 唯一 ID；runtime-only + trace"
  patch_type:
    type: string
    meaning: "patch 类型，例如 json_patch / semantic_patch / link_patch；runtime-only"
  op:
    type: string
    meaning: "add / replace / remove / append / merge / link / unlink；runtime-only"
  target_state_plane:
    type: string
    meaning: "目标状态平面；runtime-only"
  target_path:
    type: string
    meaning: "目标路径；runtime-only"
  value:
    type: any
    meaning: "要写入的值；commit 后进入 state-persisted"
  expected_state_version:
    type: number
    meaning: "期望 State 版本，用于并发冲突检测；runtime-only"
  source_action_ref:
    type: string
    meaning: "来源 Action 引用；trace-only"
  permission_scope:
    type: object
    meaning: "本 Patch 所需权限范围；runtime-only + trace"
  quality_requirements:
    type: array
    meaning: "提交前必须通过的 Gate；runtime-only"
  memory_policy:
    type: string
    meaning: "none / temporary / summary_only / long_term_candidate；runtime-only"
```

---

### 16.3 Patch Transaction

```yaml
patch_transaction:
  transaction_id:
    type: string
    meaning: "事务 ID；state-persisted + trace"
  meeting_id:
    type: string
    meaning: "会议实例 ID；state-persisted + trace"
  stage_id:
    type: string
    meaning: "Stage ID；state-persisted + trace"
  turn_id:
    type: string | null
    meaning: "Turn ID；Turn Mode 使用；state-persisted + trace"
  patch_set_refs:
    type: array
    meaning: "本事务包含的 Patch 引用；trace-only"
  lock_scope:
    type: array
    meaning: "事务锁定的 State Path；runtime-only + trace"
  state_version_before:
    type: number
    meaning: "提交前版本；trace-only"
  state_version_after:
    type: number
    meaning: "提交后版本；state-persisted + trace"
  status:
    type: string
    meaning: "pending / committed / rolled_back / failed；state-persisted + trace"
  rollback_ref:
    type: string | null
    meaning: "回滚记录引用；trace-only + state-persisted"
```

---

### 16.4 Pipeline Result

```yaml
pipeline_result:
  pipeline_run_id:
    type: string
    meaning: "本次 Pipeline 运行 ID；trace-only"
  status:
    type: string
    meaning: "committed / rejected / blocked / degraded / rollback_required / human_review_required"
  runtime_decision:
    type: object
    meaning: "Pipeline 裁决和理由；trace-only，摘要可用户可见"
  patch_set_ref:
    type: string | null
    meaning: "Patch Set 引用；trace-only"
  commit_result_ref:
    type: string | null
    meaning: "Commit 结果引用；state-persisted + trace"
  emitted_event_requests:
    type: array
    meaning: "请求 Event Service 投递的事件；runtime-only"
  memory_commit_request_ref:
    type: string | null
    meaning: "Memory 写入请求；memory-persisted if success"
  context_refresh_request_ref:
    type: string | null
    meaning: "Context 刷新请求；runtime-only + trace"
  controller_instruction:
    type: object
    meaning: "给 Controller 的流程指令；runtime-only + trace"
```

---

## 17. API / Interface 设计

| API                                    | 输入                                            | 输出                       | 调用方                                  | 失败处理                         |
| -------------------------------------- | --------------------------------------------- | ------------------------ | ------------------------------------ | ---------------------------- |
| `intake_action_proposal(...)`          | action_proposal、trace_context                 | action_intake_record     | Controller / Event Service           | schema 缺失则 reject            |
| `validate_action_contract(...)`        | action、action_contract                        | action_validation_result | Pipeline Runtime                     | invalid 则 reject / repair    |
| `check_action_permission(...)`         | action、permission_snapshot、capability_profile | permission_result        | Pipeline Runtime                     | 越权则 block / human_review     |
| `compile_action_to_patch_set(...)`     | valid_action、current_state、patch_policy       | patch_set                | Pipeline Runtime                     | 无法编译则 repair_required        |
| `validate_state_patch_set(...)`        | patch_set、state_schema、patch_contract         | patch_validation_result  | Pipeline Runtime                     | invalid patch 则 reject       |
| `analyze_patch_impact(...)`            | patch_set、state_index、stage_contract          | impact_report            | Pipeline Runtime                     | 失败则 conservative gate        |
| `detect_patch_conflicts(...)`          | patch_set、state_version、pending_transactions  | conflict_result          | Pipeline Runtime                     | 冲突则 merge / reject           |
| `request_patch_quality_gate(...)`      | patch_set、impact_report、gate_policy           | gate_result              | Pipeline / Controller                | gate 失败则 repair / block      |
| `commit_patch_transaction(...)`        | patch_set、transaction_context                 | commit_result            | State Management Agent / State Store | commit fail 则 rollback       |
| `rollback_patch_transaction(...)`      | transaction_id、rollback_policy                | rollback_result          | Controller / Interrupt Policy        | rollback fail 则 human_review |
| `build_memory_commit_request(...)`     | state_diff、memory_policy                      | memory_commit_request    | Pipeline Runtime                     | 失败则 memory_degraded          |
| `build_context_refresh_request(...)`   | state_diff、impact_report                      | context_refresh_request  | Pipeline Runtime                     | 失败则 block next invocation    |
| `record_pipeline_trace(...)`           | pipeline_runtime_record                       | trace_record             | Pipeline Runtime                     | 失败则 fallback trace           |
| `audit_state_patch_replayability(...)` | trace_record、state_diff                       | audit_result             | Trace Replay Audit                   | 不可重放则 trace_degraded         |

---

## 18. 与不同会议类型的适配

适配方式不是重写 Pipeline，而是通过：

```text
Meeting Type Template
+ Action Contract
+ Patch Contract
+ State Plane Policy
+ Quality Gate Policy
+ Memory Commit Policy
+ Context Visibility Policy
```

统一适配。

| 会议类型   | 该模块的作用                                                                                     | 特殊规则                                             | 输出影响                             |
| ------ | ------------------------------------------------------------------------------------------ | ------------------------------------------------ | -------------------------------- |
| 创意推进   | 将 idea_generated、idea_clustered、candidate_selected 等 Action 写入 Idea Pool / Candidate State | 发散阶段禁止过早删除想法；收敛阶段允许评分与筛选 Patch                   | Stage Output 显示创意池、候选、筛选理由       |
| 方案评审   | 将评价、风险、改进建议转为 Evaluation State Patch                                                       | 评价 Patch 必须绑定 criteria 和 evidence                | Final Output 可追踪每条建议来源           |
| 红队挑战会议 | 将攻击点、漏洞、风险等级、修复建议写入 Risk State                                                             | 高风险 Patch 必须经过 Risk Gate；严重风险可触发 no-go           | 输出包含风险矩阵、阻断项、修复优先级               |
| 剧情推演   | 将角色行动、世界状态、因果结果写入 World / Plot State                                                       | 必须检查时间线、因果、一致性冲突                                 | 输出包含剧情状态差异和后续推演依据                |
| 决策会议   | 将候选方案评分、权衡矩阵、决策理由写入 Decision State                                                         | Decision Patch 必须绑定 criteria、evidence、assumption | Final Output 显示决策链路和 degraded 标记 |
| 历史人物扮演 | 将人物认知、关系、时代约束写入 Character / Historical State                                               | 严禁写入超越时代认知的信息；需认知边界 Gate                         | 输出保持历史一致性和角色认知边界                 |
| 沙盒推演   | 将参与方行动、资源变化、环境后果写入 Simulation State                                                        | 强依赖 Turn Patch Buffer 和并发冲突检查                    | 输出包含每轮状态变化和后果链                   |
| 头脑风暴   | 将想法、分类、投票、组合、收敛结果写入 Brainstorm State                                                       | 发散阶段 Patch 多为 append；收敛阶段才允许 rank / select       | 输出结构化创意列表和收敛路径                   |
| 小说人物模拟 | 将人物状态、私有关系统、认知边界、剧情事件写入 Character State                                                    | 强制 evidence / chapter_ref；禁止越章认知污染               | 输出可解释某角色为何这样行动                   |
| 宣发方案评价 | 将品牌一致性、目标用户匹配、传播风险、优化建议写入 Campaign Evaluation State                                        | 风险和合规 Patch 必须经过 Gate                            | 输出包含评价维度、风险、优化建议                 |

最依赖该模块的会议类型：

```text
沙盒推演
剧情推演
小说人物模拟
历史人物扮演
决策会议
红队挑战会议
```

原因是这些会议类型的状态变化会直接影响后续 Agent 的认知、行动和最终结论。

---

## 19. 运行示例

### 19.1 示例一：正常路径，决策会议中提交候选方案评分

#### 输入

```text
用户正在进行“决策会议”。
当前 Stage 是“候选方案多维评估”。
Evaluation Service Agent 输出了对 candidate_A 的评分。
Normalizer 已生成 Action Proposal。
```

#### 当前 Stage

```text
stage_id: stage_option_evaluation
stage_goal: 对候选方案进行结构化评分
expected_output: candidate_evaluation_matrix
```

#### 触发该模块的原因

```text
agent.output.generated
→ message.created
→ event.stage_evaluation_ready
→ action.append_candidate_evaluation proposed
```

#### 模块处理过程

```text
1. 接收 append_candidate_evaluation Action。
2. 校验 action_type、target_path、payload。
3. 检查 Evaluation Service Agent 是否有写 stage_state.candidate_evaluations 的权限。
4. 将 Action 编译为 Patch：
   append /stage_state/candidate_evaluations/candidate_A
5. 分析影响：
   - 影响 Stage Output
   - 影响后续 Convergence Stage Context
   - 可摘要写入 Memory
6. 检查 Evidence Gate：
   candidate_A 的评分绑定了 evidence_refs。
7. 检查版本冲突：
   当前 state_version = 17，无冲突。
8. 开启事务并提交。
9. 生成 State Diff。
10. 请求 Context Refresh。
11. 请求 Memory Commit summary_only。
12. 写 Trace。
```

#### 输出对象

```yaml
pipeline_result:
  status: "committed"
  state_diff:
    added:
      path: "/stage_state/candidate_evaluations/candidate_A"
      value_ref: "evaluation_obj_100"
  controller_instruction:
    instruction: "continue_stage"
```

#### 对 Controller 的影响

```text
Controller 继续当前 Stage。
如果所有候选方案都完成评分，Controller 可进入 Stage Completion Check。
```

#### 对 State / Memory / Trace 的影响

```text
Stage State 增加 candidate_A evaluation。
Memory System 收到摘要写入请求。
Trace 记录 Action → Patch → Commit 全链路。
```

#### 最终结果

```text
候选方案评分被安全写入 Stage State。
后续 Convergence Agent 能看到结构化评分，但只看到权限允许的 Context View。
```

---

### 19.2 示例二：异常路径，历史人物扮演中角色越权修改世界状态

#### 输入

```text
历史人物 Participant Agent 输出：
“我已经知道未来三十年会发生什么，所以我决定提前发动行动。”

Normalizer 尝试生成 Action：
update_character_knowledge_state
```

#### 当前 Stage

```text
stage_id: stage_role_interaction
meeting_type: historical_roleplay
stage_goal: 保持时代认知边界下的角色互动
```

#### 触发该模块的原因

```text
agent.output.generated
→ message.created
→ event.character_claim_generated
→ action.update_character_knowledge_state proposed
```

#### 模块处理过程

```text
1. 接收 Action Proposal。
2. Action Schema 合法，但 payload 包含 future_knowledge。
3. Permission Check 发现：
   Participant Agent 无权写 Character Knowledge State。
4. Context Pollution Gate 发现：
   该信息超出历史时间锚点。
5. Pipeline 拒绝 Action，不生成正式 Patch。
6. 生成 security / boundary violation trace。
7. 返回 repair_required：
   要求 Controller 调用认知边界修复 Service Agent。
8. 如果修复失败，Stage 标记 degraded。
```

#### 输出对象

```yaml
pipeline_result:
  status: "rejected"
  runtime_decision:
    decision: "block_action"
    reason:
      - "participant_agent_cannot_write_character_knowledge_state"
      - "future_knowledge_violates_temporal_boundary"
  controller_instruction:
    instruction: "repair_required"
    repair_target: "agent_message"
    degraded_if_unresolved: true
  emitted_event_requests:
    - event_type: "permission.action_denied"
    - event_type: "context.boundary_violation_detected"
```

#### 对 Controller 的影响

```text
Controller 不提交该 Action。
Controller 调用 Boundary Repair Service Agent。
若修复成功，继续 Stage。
若修复失败，Stage Output 标记 degraded。
```

#### 对 State / Memory / Trace 的影响

```text
State 不被污染。
Memory 不写入该越界信息。
Trace 记录越权 Action 和拒绝原因。
Final Output 可显示“该阶段存在认知边界修复”。
```

#### 最终结果

```text
系统避免了 Participant Agent 通过自然语言污染历史人物认知状态。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Action Proposal Schema 校验。
2. Action Type Registry。
3. Permission Check。
4. Action-to-State Patch 简单编译。
5. State Patch Schema 校验。
6. State Version Conflict Check。
7. 单事务 Commit。
8. State Diff 生成。
9. Trace Record。
10. Context Refresh Request。
11. Memory Commit Request 的最小接口。
12. failed / rejected / degraded 状态返回。
```

---

### 20.2 MVP 可以不做

```text
1. 多分支 Timeline。
2. 复杂语义冲突自动合并。
3. 多候选 Patch 并行比较。
4. 可视化事务调试。
5. 自动 Repair Loop 多轮。
6. 高级 Memory 策略。
7. 复杂补偿事务。
8. 分布式事务。
9. 多模型 Quality Gate 仲裁。
10. 自适应权限学习。
```

---

### 20.3 MVP 数据结构

```yaml
mvp_action_proposal:
  action_id: string
  action_type: string
  source_agent_id: string
  source_type: "participant_agent | service_agent | runtime"
  target_state_plane: string
  target_path: string
  payload: object
  source_event_ref: string
  idempotency_key: string

mvp_state_patch:
  patch_id: string
  op: "add | replace | append | remove"
  target_state_plane: string
  target_path: string
  value: any
  expected_state_version: number
  source_action_ref: string

mvp_pipeline_result:
  status: "committed | rejected | blocked | degraded | failed"
  state_diff_ref: string | null
  controller_instruction: string
  reason: string[]
  trace_ref: string
```

---

### 20.4 MVP Runtime 流程

```text
Controller receives Action Proposal
→ validate action schema
→ check permission
→ compile patch
→ validate patch schema
→ check state version
→ commit patch
→ generate state diff
→ request context refresh
→ request memory commit
→ write trace
→ return controller instruction
```

---

### 20.5 MVP 验收标准

| 验收项              | 标准                                                 |
| ---------------- | -------------------------------------------------- |
| Agent 不能直写 State | Participant Agent 输出只能生成 Action Proposal           |
| Action 不合规会被拒绝   | 缺字段、未知类型、非法 target_path 必须 reject                  |
| 越权 Action 被阻止    | Participant Agent 不能写 Meeting State / Final Output |
| Patch 必须版本匹配     | state_version 不一致必须 conflict                       |
| Commit 可追踪       | 每次成功提交都有 State Diff 和 Trace                        |
| Context 不污染      | Reject 的 Patch 不进入 Context View                    |
| Stage 可继续或降级     | Pipeline 返回明确 Controller Instruction               |
| 支持至少三类会议         | 头脑风暴、决策会议、剧情推演能共用同一 Pipeline                       |

---

## 21. 完整版扩展方向

| 扩展方向              | 说明                                                            |
| ----------------- | ------------------------------------------------------------- |
| 并发                | 支持多个 Agent 并行产生 Action，使用 Patch Buffer 和 Conflict Resolver 合并 |
| 分支 Timeline       | 支持沙盒推演、剧情推演中的多分支状态线                                           |
| 多候选方案             | 支持同一 Action 编译出多个 Patch Candidate，由 Quality Gate 选择           |
| 回滚                | 支持 transaction rollback、compensation patch、checkpoint restore |
| 权限系统              | 支持细粒度 capability、state path ACL、meeting type policy           |
| 可视化调试             | 展示 Action → Patch → State Diff → Context Refresh              |
| Replay            | 根据 Trace 重放状态变化，不重新调用 Agent                                   |
| 审计                | 检查越权、证据缺失、未 Gate Commit、Context 污染                            |
| 质量门禁              | 与 Quality Gate Arbiter 深度集成，支持动态 Gate Plan                    |
| Memory Commit     | 支持长期 / 短期 / 临时 / 不写入策略                                        |
| Trace 压缩          | 长会议中压缩低价值 Trace，保留关键状态变更                                      |
| Artifact 管理       | 支持 Patch 写 artifact_ref，不写大对象                                 |
| Runtime Patch     | 支持用户中途干预转 Runtime Patch                                       |
| Impact Analysis   | 预测 Patch 对后续 Stage、Agent Context、Final Output 的影响             |
| Human Review      | 高风险 Patch 等待人工确认                                              |
| Policy Simulation | Commit 前模拟状态变化后果                                              |

---

## 22. 工程落地建议

### 22.1 工程定位

推荐实现为：

```text
Runtime Component
+ Protocol Layer
+ State Transaction Service
+ Policy Enforcement Service
```

不推荐做成普通 Agent。
原因：

```text
它需要确定性、幂等、事务、权限、回放。
普通 LLM Agent 不适合直接承担状态提交职责。
```

可以调用 Service Agent，但最终裁决和提交必须由 Runtime Component 完成。

---

### 22.2 是否需要独立服务

| 问题            | 建议                                                     |
| ------------- | ------------------------------------------------------ |
| 是否独立服务        | MVP 可内嵌 Runtime；完整版可独立为 State Patch Service            |
| 是否持久化         | 必须持久化 State Diff、Transaction、Trace                     |
| 是否缓存          | 可缓存 Action Contract、Patch Contract、Permission Snapshot |
| 是否事件驱动        | 是，消费 action.proposed / patch.requested                 |
| 是否需要事务        | 必须                                                     |
| 是否异步执行        | 普通 Patch 同步；Memory / Trace detail 可异步                  |
| 是否需要测试桩       | 必须，尤其是 permission、conflict、rollback                    |
| 是否需要可视化 Debug | 完整版必须                                                  |

---

### 22.3 推荐工程结构

```text
/modules/action-state-patch-pipeline/
  index.ts
  types.ts

  runtime.ts
  action-intake.ts
  action-validator.ts
  action-contract-registry.ts

  permission-checker.ts
  capability-policy.ts

  patch-compiler.ts
  patch-validator.ts
  patch-contract-registry.ts
  impact-analyzer.ts
  conflict-detector.ts

  transaction-manager.ts
  rollback-manager.ts
  state-diff-builder.ts

  quality-gate-adapter.ts
  memory-commit-builder.ts
  context-refresh-builder.ts
  event-request-builder.ts

  trace-recorder.ts
  replay-adapter.ts
  audit.ts

  policies/
    default-action-policy.yaml
    default-patch-policy.yaml
    meeting-type-overrides.yaml

  tests/
    action-validator.test.ts
    permission-checker.test.ts
    patch-compiler.test.ts
    conflict-detector.test.ts
    transaction-manager.test.ts
    rollback-manager.test.ts
    replay.test.ts
```

---

### 22.4 推荐模块依赖方向

```text
Controller
  ↓ calls
ActionStatePatchPipeline
  ↓ uses
Permission Runtime
  ↓ uses
Patch Compiler
  ↓ uses
Conflict Detector
  ↓ uses
Quality Gate Adapter
  ↓ uses
Transaction Manager
  ↓ emits
State Diff / Memory Commit Request / Context Refresh Request / Trace
```

禁止反向依赖：

```text
Pipeline 不应该依赖具体 Meeting Type 实现。
Pipeline 不应该依赖具体 Participant Agent。
Pipeline 不应该直接调用 Output Generator 写最终报告。
Pipeline 不应该直接写 Memory Store。
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                          |
| ----------------------------------------- | ---- | --------------------------------------------------------------------------- |
| Stage-driven                              | 是    | Pipeline 只在 Meeting / Stage / Turn / Agent Invocation 生命周期节点被 Controller 调用 |
| Controller 轻量调度                           | 是    | Controller 只提交请求并解释 instruction，不硬编码权限、冲突、事务、Gate                           |
| Service / Participant 分离                  | 是    | Participant Agent 只能提出 Action，不能写 State；Pipeline 是 Runtime Component        |
| Agent Output 不直写 State                    | 是    | Agent Output 必须经过 Normalizer → Message → Event → Action → Patch             |
| Message / Event / Action / State Patch 分层 | 是    | 明确 Message 是通信，Event 是事实，Action 是意图，Patch 是状态修改                             |
| Context 动态刷新且不污染                          | 是    | 只有 Commit 后 State Diff 才能触发 Context Refresh；Reject 信息不进入 Context            |
| Permission / Capability 受控                | 是    | Action 和 Patch 都必须经过 Permission Runtime                                     |
| Quality Gate 过程化                          | 是    | Action、Patch、State Invariant、Evidence、Output、Memory 都可触发 Gate               |
| Trace / Replay 可用                         | 是    | 记录 Action、Patch、Permission、Gate、Transaction、State Diff                      |
| Memory Commit 受控                          | 是    | Memory Commit 在 State Commit 后发生，失败标记 degraded                              |
| 可降级、可中断、可回滚                               | 是    | 支持 reject、repair、degrade、interrupt、rollback、human_review                    |
| 可工程落地                                     | 是    | 提供 API、数据结构、目录结构、MVP 流程和验收标准                                                |

---

# 最终总结

Action 与 State Patch Pipeline 的本质是：

```text
Multi-Agent Meeting Runtime 的状态安全闸门。
```

它不负责主持会议，不负责理解自然语言，不负责生成最终报告，也不负责业务评价本身。

它只负责一件核心事情：

```text
把所有可能影响系统的 Action，
转成可校验、可授权、可冲突检测、可事务提交、可回滚、可追踪、可审计的 State Patch。
```

在整个系统中，它是防止 Multi-Agent Meeting 退化成自由群聊的关键模块之一。

没有它，Agent 输出、Event、Action、State、Context、Memory、Trace 会混在一起。
有了它，系统才能做到：

```text
Agent 有表达自由，
但 State 只有受控变更。
```
