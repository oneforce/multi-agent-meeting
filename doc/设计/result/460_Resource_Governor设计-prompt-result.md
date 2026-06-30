以下文档基于你前面提供的核心原则口径：系统以 Stage-driven Runtime 为主线，Controller 只调度不硬编码所有判断，Agent 输出必须经过协议链，State 只能通过 State Patch Pipeline 修改，Context View 必须经过权限、可见性和预算裁剪，Quality Gate 需要过程化接入。 同时也沿用你此前框架中“Controller 严格执行 Stage 流程、Participant Agent 负责前台内容、Service Agent 负责后台能力”的整体定位。

# 460_Resource Governor 设计 模块设计文档

## 1. 模块一句话定义

**Resource Governor 是 Multi-Agent Meeting Runtime 中的资源治理与准入控制组件，负责在 Meeting、Stage、Turn、Agent Invocation、Context Refresh、Memory Commit、Quality Gate、Artifact 写入等关键运行点，对 token、时间、并发、调用次数、上下文预算、Memory I/O、Artifact 容量和质量检查成本进行预算分配、占用许可、超限处理、降级决策和可追踪记录。**

它不是“费用统计器”，而是一个运行时治理模块：

```text
Resource Policy
→ Budget Allocation
→ Admission Control
→ Resource Lease
→ Usage Accounting
→ Backpressure / Degrade / Block / Terminate
→ State Patch Proposal
→ Trace / Audit
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 具体表现                                                     | Runtime 后果                                |
| ----------------------------- | -------------------------------------------------------- | ----------------------------------------- |
| 流程控制问题                        | Stage、Turn、Agent 调用没有资源边界，可能无限发言、无限 Turn、无限 Gate         | Controller 无法稳定完成 Stage，Meeting 容易卡死或成本失控 |
| Agent 输出不可控问题                 | Agent 输出过长、重复、空泛，仍继续触发后续 Normalizer、Message、Event、Action | 协议链被大量低价值对象淹没                             |
| State 污染问题                    | 超预算输出、超时输出、部分失败结果仍进入 State Patch                         | Meeting State / Stage State 记录不可靠         |
| Message / Event / Action 混乱问题 | 所有 Message 都进入后续 Event / Action，无资源级过滤                   | Event Queue 积压，Action Pipeline 被噪声压垮      |
| Context 污染问题                  | Context View 不按预算裁剪，Agent 获得过多历史、无关证据、越界信息               | 认知边界、历史边界、权限边界被破坏                         |
| Trace / Replay 不可用问题          | 没有记录资源决策、预算快照、降级原因                                       | Replay 时无法复现为什么跳过某 Agent 或压缩某 Context     |
| 质量门禁缺失问题                      | Gate 也消耗资源，但没有资源调度，可能 Gate 比生成本身更贵                       | 质量控制无法工程化调度                               |
| 工程扩展困难问题                      | 每个模块各自写 token 限制、超时、调用次数限制                               | Controller 膨胀，策略散落，无法统一测试                 |

### 2.2 它解决的核心矛盾

Resource Governor 解决的是以下系统级矛盾：

```text
Agent 自主性 vs Runtime 成本可控
Stage 灵活执行 vs 资源上限确定
上下文充分性 vs Context Budget 有限
并发执行 vs 资源争用安全
质量门禁过程化 vs Gate 成本失控
多候选生成 vs Meeting 可完成性
Controller 轻量调度 vs 资源策略复杂性
Runtime 可扩展 vs 资源策略集中治理
```

本模块的核心价值是：

```text
把“资源限制”从散落在 Controller、Agent Prompt、Context Manager、Memory System 中的隐性规则，
提升为可配置、可审计、可回放、可降级的 Runtime Policy。
```

---

## 3. 模块在系统中的位置

### 3.1 所属层级

Resource Governor 横跨多个层级，但核心定位是：

```text
Runtime Kernel 层 + Policy Service + Admission Controller + Resource Ledger
```

| 层级                        | 是否属于 | 说明                                   |
| ------------------------- | ---: | ------------------------------------ |
| Runtime Kernel 层          |    是 | 负责运行级资源预算、准入、限流、终止条件                 |
| Controller 层              | 间接属于 | Controller 调用它，但不内置资源规则              |
| Protocol 层                | 间接属于 | 对 Message / Event / Action 的资源影响进行判断 |
| Message / Event 层         |    是 | 监听资源相关 Event，发布资源治理 Event            |
| Agent Invocation 层        |    是 | 决定 Agent 是否可被调用、用什么预算调用              |
| State Management 层        |    是 | 资源账本需要通过 State Patch Pipeline 写入     |
| Context Management 层      |    是 | 影响 Context Budget、裁剪策略和刷新频率          |
| Memory 层                  |    是 | 控制 Memory read/write 预算和 Commit 降级   |
| Quality Gate 层            |    是 | 分配 Gate 预算，决定 Gate 是否完整执行或降级执行       |
| Trace / Audit 层           |    是 | 记录预算、占用、释放、拒绝、降级、超时                  |
| Permission / Capability 层 |    是 | 检查谁可以申请、占用、释放或提升资源                   |
| Artifact / Object Store 层 |    是 | 限制 Artifact 大小、数量、生命周期和写入预算          |

### 3.2 和核心对象的关系

| 对象                               | 关系                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在关键节点调用 Resource Governor 获取 `allow / block / degrade / terminate / reschedule` 指令；Resource Governor 不主持流程 |
| Runtime Kernel                   | 强依赖；Runtime Kernel 持有全局资源池、时钟、并发槽、超时控制                                                                                |
| Stage Runtime                    | 强依赖；Stage 启动前申请 Stage Budget，执行中定期上报 Usage，完成前结算                                                                      |
| Turn Runtime                     | 强依赖；Turn Mode 下控制每轮预算、最大轮数、收敛触发和提前结束                                                                                  |
| Agent Invocation Gateway         | 强依赖；每次 Agent 调用前必须申请 invocation lease，调用后释放并结算                                                                        |
| Agent Output Normalizer          | 中依赖；Normalizer 需要输出长度、解析成本、失败次数等资源信号                                                                                  |
| Message System                   | 中依赖；Resource Governor 读取 Message metadata，不修改 Message 语义                                                              |
| Event Service                    | 强依赖；发布 `resource.*` 事件，订阅 runtime、agent、stage、memory、quality 事件                                                       |
| Action Pipeline                  | 中依赖；生成资源治理类 Action Proposal，例如 skip_agent、compact_context、end_turn                                                    |
| State Management Agent           | 强依赖；资源账本、降级状态、超限记录必须经 State Patch Pipeline 写入                                                                         |
| Memory System                    | 强依赖；控制 Memory read budget、write budget、commit priority                                                                |
| Context Manager                  | 强依赖；提供 Context Budget，要求裁剪或压缩 Context View                                                                            |
| Quality Gate Arbiter             | 强依赖；决定 Gate 执行预算、Gate 降级、Gate 跳过是否允许                                                                                  |
| Trace Replay Audit               | 强依赖；所有资源决策都必须可回放                                                                                                      |
| Permission Runtime               | 强依赖；校验资源申请者是否有申请、提升、抢占、释放资源的能力                                                                                        |
| Artifact Store / Object Registry | 中依赖；限制 Artifact 写入大小、数量、生命周期，不直接存储 Artifact                                                                           |

---

## 4. 模块核心职责

| 职责                | 说明                                                                                 | 输入                                              | 输出                          | 触发时机                          | 下游影响                                         |
| ----------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------- | --------------------------- | ----------------------------- | -------------------------------------------- |
| 资源策略编译            | 将 Meeting Type Template、Stage Template、Runtime Config 中的资源规则编译为可执行 Resource Policy | meeting_type, stage_template, runtime_config    | resource_policy             | Meeting 创建 / Manifest 编译      | 决定全局预算、Stage 预算、Agent 调用预算                   |
| Meeting 预算初始化     | 为一次 Meeting 分配 token、时间、调用次数、并发、Memory、Artifact 等总预算                               | meeting_id, resource_policy                     | meeting_resource_budget     | Meeting 创建时                   | 写入 Meeting State 资源账本引用                      |
| Stage 准入控制        | 判断当前 Stage 是否有足够资源启动                                                               | stage_id, current_usage, remaining_budget       | admission_decision          | Stage 启动前                     | allow / block / degrade / terminate          |
| Turn 预算治理         | 为 Turn Mode 的每一轮分配预算，并在资源不足时提前收敛                                                   | turn_policy, turn_usage, convergence_state      | turn_resource_decision      | 每轮 Turn 前 / 后                 | 控制 Turn 是否继续、压缩、收敛                           |
| Agent 调用 Lease    | 在 Agent 调用前发放资源租约，包括最大 token、超时、工具调用、上下文预算                                         | agent_id, invocation_reason, context_size       | resource_lease              | Agent Invocation Gateway 调用前  | 影响 Agent 是否被调用、Prompt 大小、模型选择                |
| Context Budget 分配 | 为 Context Manager 提供本次 Context View 的 token / item / evidence 预算                   | stage_goal, agent_role, remaining_budget        | context_budget_plan         | Context Refresh 前             | 影响 Context View 裁剪和压缩                        |
| Usage 计量与结算       | 记录每次调用实际资源使用，更新 Ledger                                                             | usage_report, lease_id                          | usage_accounting_result     | Agent 输出后 / Gate 后 / Memory 后 | 生成 State Patch Proposal 和 Trace              |
| 资源超限处理            | 处理 token 超限、超时、调用数超限、并发冲突、Memory 超预算                                               | usage_snapshot, policy                          | resource_violation_decision | 任意资源检查点                       | block / degrade / compact / skip / terminate |
| 降级计划生成            | 在资源不足时生成可执行 Degradation Plan                                                       | current_stage, remaining_budget, priority_rules | degradation_plan            | Stage 中 / Stage 前 / Final 前   | 影响 Controller 重排、跳过、简化 Gate                  |
| Backpressure 信号   | 向 Controller 和 Scheduler 输出背压信号，避免继续创建低优先级任务                                       | queue_depth, concurrency_slots, budget          | backpressure_signal         | 队列积压 / 并发不足                   | 影响 Agent Invocation Scheduler                |
| Quality Gate 资源协调 | 判断 Gate 是否完整执行、抽样执行、简化执行或跳过并标记                                                     | gate_plan, remaining_budget, risk_level         | gate_resource_decision      | Gate 触发前                      | 影响 Quality Gate Arbiter                      |
| Memory I/O 治理     | 控制 Memory 检索、摘要、写入、长期 Commit 的资源预算                                                 | memory_request, commit_priority                 | memory_resource_decision    | Memory read/write 前           | 影响 Memory Commit Pipeline                    |
| Artifact 写入治理     | 限制 Artifact 大小、数量、版本、保留策略                                                          | artifact_request, storage_budget                | artifact_admission          | Artifact 写入前                  | 影响 Artifact Store                            |
| Resource Trace 生成 | 记录预算、申请、拒绝、降级、释放、结算、超限原因                                                           | all_resource_decisions                          | trace_record                | 每次模块运行后                       | 支持 Replay / Audit / Debug                    |

---

## 5. 模块不负责什么

| 不负责事项           | 应由谁负责                                      | 边界说明                       |
| --------------- | ------------------------------------------ | -------------------------- |
| 不负责主持会议流程       | Meeting Controller                         | 它只返回资源决策，Controller 决定执行路径 |
| 不负责选择具体发言 Agent | Agent Invocation Scheduler / Stage Runtime | 它只判断某次调用是否资源允许             |
| 不负责生成 Agent 内容  | Participant Agent                          | 它不参与观点、创意、角色扮演生成           |
| 不负责语义质量判断       | Quality Gate Arbiter / Supervisor          | 它只分配 Gate 预算，不判断内容好坏       |
| 不负责直接写 State    | State Management Agent                     | 只生成 State Patch Proposal   |
| 不负责直接压缩文本       | Context Manager / Summarizer Service Agent | 它发出 compact request，不执行摘要  |
| 不负责 Memory 语义合并 | Memory Commit Pipeline                     | 它只决定是否允许 Memory Commit 和预算 |
| 不负责权限判定最终裁决     | Permission Runtime                         | 它调用权限检查，不替代权限系统            |
| 不负责 Artifact 存储 | Artifact Store                             | 它只做写入准入和容量治理               |
| 不负责模型供应商成本账单    | Billing / Infra Layer                      | 它记录 Runtime 资源，不替代财务账单     |

不能让 Resource Governor 做的事情：

```text
- 不能根据内容质量直接修改 Stage Output
- 不能绕过 Quality Gate 判定内容好坏
- 不能直接修改 Meeting State
- 不能直接删除 Message / Event / Action
- 不能把资源策略写死到 Controller
- 不能把所有异常都等同于资源不足
```

MVP 暂不做：

```text
- 多租户企业级配额
- 动态竞价式模型选择
- 跨 Meeting 全局调度优化
- 复杂预测式成本模型
- 分布式资源锁
- GPU / Infra 级资源调度
```

---

## 6. 核心概念与数据对象

| 概念                            | 定义                             | 作用                              | 生命周期                        |    是否入 State |  是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ----------------------------- | ------------------------------ | ------------------------------- | --------------------------- | -----------: | ----------: | ---------: | -----: |
| Resource Policy               | 某 Meeting Type / Stage 的资源治理规则 | 定义预算、限制、降级策略                    | Template 编译后生效              |            是 |           否 |          是 |  管理端可见 |
| Resource Budget               | 可消耗资源总量，如 token、时间、调用次数        | 限定 Meeting / Stage / Turn 上限    | Meeting / Stage / Turn 生命周期 |            是 |           否 |          是 |  可显示摘要 |
| Resource Quota                | 某角色、模块、Agent 可用配额              | 防止单个 Agent 或模块占满资源              | Meeting 内持续                 |            是 |           否 |          是 |  通常不可见 |
| Resource Lease                | 一次调用前授予的资源租约                   | 控制 Agent / Gate / Memory 一次执行上限 | 单次调用                        |         临时引用 |           否 |          是 |      否 |
| Usage Report                  | 实际资源使用报告                       | 结算和审计                           | 单次调用后产生                     |            是 |           否 |          是 |      否 |
| Resource Ledger               | 资源账本                           | 聚合预算、占用、剩余、超限                   | Meeting 生命周期                |            是 |           否 |          是 |  管理端可见 |
| Admission Decision            | 准入决策                           | 判断是否允许 Stage / Agent / Gate 执行  | 单次检查                        |  可入 State 摘要 |           否 |          是 |   部分可见 |
| Backpressure Signal           | 背压信号                           | 通知 Scheduler 降速或暂停低优先级任务        | Runtime 短期                  | 临时或 State 摘要 |           否 |          是 |      否 |
| Degradation Plan              | 资源不足时的降级执行计划                   | 指导 Controller 简化、跳过、压缩          | Stage / Turn 生命周期           |            是 | 严重时入 Memory |          是 |      是 |
| Resource Violation            | 资源违规记录                         | 表示超预算、超时、超并发                    | 单次或持续                       |            是 | 严重时入 Memory |          是 |   部分可见 |
| Context Budget Plan           | Context View 的预算分配             | 约束 Context Refresh              | 单次 Agent 调用                 |          可引用 |           否 |          是 |      否 |
| Gate Budget Plan              | Quality Gate 的预算分配             | 决定完整 Gate / 简化 Gate / 抽样 Gate   | 单次 Gate                     |          可引用 |           否 |          是 |      否 |
| Memory I/O Budget             | Memory 读写预算                    | 控制检索、摘要、Commit 成本               | Stage / Meeting             |            是 |           否 |          是 |      否 |
| Artifact Budget               | Artifact 存储和版本预算               | 控制对象数量和大小                       | Meeting 生命周期                |            是 |           否 |          是 |  管理端可见 |
| Resource Action Proposal      | 资源治理动作意图                       | 进入 Action Pipeline              | 单次事件后                       |   否，需转 Patch |           否 |          是 |      否 |
| Resource State Patch Proposal | 资源账本更新提案                       | 通过 State Pipeline 修改 State      | 单次决策后                       |    Commit 后是 |           否 |          是 |      否 |

对象层级：

```text
ResourcePolicy
  ├── MeetingBudget
  ├── StageBudget[]
  ├── TurnBudgetPolicy
  ├── AgentInvocationBudget
  ├── ContextBudgetPolicy
  ├── QualityGateBudgetPolicy
  ├── MemoryIOBudgetPolicy
  ├── ArtifactBudgetPolicy
  └── DegradationPolicy

Runtime Object
  ├── ResourceLease
  ├── UsageReport
  ├── AdmissionDecision
  ├── BackpressureSignal
  └── ResourceTraceRecord

State Object
  ├── ResourceLedger
  ├── BudgetSnapshot
  ├── ResourceViolation
  └── DegradedResourceState
```

---

## 7. 输入与输出设计

### 7.1 输入

Resource Governor 接收的输入分为五类。

#### A. Runtime 定位输入

| 输入                | 说明                                                               |
| ----------------- | ---------------------------------------------------------------- |
| meeting_id        | 当前 Meeting 实例                                                    |
| meeting_type      | 当前会议类型，用于加载资源策略                                                  |
| stage_id          | 当前 Stage                                                         |
| turn_id           | Turn Mode 下的当前 Turn，可为空                                          |
| agent_id          | 当前申请资源的 Agent，可为空                                                |
| invocation_reason | 调用原因，如 `stage_start`、`agent_call`、`quality_gate`、`memory_commit` |

#### B. 当前状态输入

| 输入                   | 说明                                      |
| -------------------- | --------------------------------------- |
| current_state        | Meeting / Stage / Turn / Agent 当前状态引用   |
| current_context_view | 当前上下文视图，用于估算 token 和裁剪压力                |
| permission_snapshot  | 当前权限快照                                  |
| memory_snapshot      | Memory 可用摘要、检索量、写入状态                    |
| trace_context        | 当前 trace_id、parent_trace_id、replay_mode |

#### C. 协议链输入

| 输入                   | 说明                                       |
| -------------------- | ---------------------------------------- |
| latest_agent_output  | 用于判断输出长度、解析成本、是否需要降级                     |
| latest_message       | 用于读取 message size、routing scope、priority |
| latest_event         | 用于处理资源相关事件                               |
| action_proposal      | 用于判断 Action 是否资源可执行                      |
| state_patch_proposal | 用于判断 Patch 写入是否过大或频繁                     |

#### D. 资源申请输入

| 输入                 | 说明                                   |
| ------------------ | ------------------------------------ |
| requested_resource | 申请的 token、时间、并发槽、memory read/write 等 |
| priority           | 当前任务优先级                              |
| deadline           | 期望完成时间                               |
| fallback_allowed   | 是否允许降级                               |
| hard_limit_policy  | 是否触发硬限制                              |

#### E. 历史使用输入

| 输入                       | 说明           |
| ------------------------ | ------------ |
| resource_ledger_snapshot | 当前资源账本快照     |
| recent_usage_window      | 最近 N 次调用使用情况 |
| violation_history        | 历史违规记录       |
| active_leases            | 当前未释放资源租约    |

### 7.2 输出

| 输出对象                    | 说明                                           | 下游                   |
| ----------------------- | -------------------------------------------- | -------------------- |
| controller_instruction  | 给 Controller 的执行指令                           | Controller           |
| runtime_decision        | 资源准入、拒绝、降级、终止等决策                             | Runtime Kernel       |
| normalized_object       | 资源相关规范化对象，如 normalized usage report          | State / Trace        |
| message                 | 一般不生成业务 Message；可生成 system resource notice   | Message System       |
| event                   | 发布 `resource.*` Event                        | Event Service        |
| action_proposal         | 资源治理动作，如 compact_context、skip_agent、end_turn | Action Pipeline      |
| state_patch_proposal    | 更新 Resource Ledger / Degraded State          | State Pipeline       |
| context_refresh_request | 要求 Context Manager 压缩、裁剪、重建 Context View     | Context Manager      |
| quality_gate_request    | 要求 Quality Gate Arbiter 采用完整 / 简化 / 抽样 Gate  | Quality Gate Arbiter |
| memory_commit_request   | 要求 Memory Pipeline 低优先级延迟或只写摘要               | Memory System        |
| trace_record            | 记录资源决策和使用详情                                  | Trace Replay Audit   |
| audit_result            | Replay / Debug 时输出一致性检查结果                    | Audit                |
| user_visible_summary    | 对用户可见的资源降级说明                                 | Output / UI          |

---

## 8. Runtime 执行流程

### 8.1 完整执行流程

#### Step 1：加载资源策略

| 项                | 内容                                                                 |
| ---------------- | ------------------------------------------------------------------ |
| 调用方              | Runtime Kernel / Meeting Controller                                |
| 输入               | meeting_type, runtime_config, stage_template                       |
| 处理               | 编译 Resource Policy，生成 Meeting / Stage / Agent / Gate / Memory 预算规则 |
| 输出               | resource_policy_ref                                                |
| 失败处理             | 无策略时使用系统默认策略；策略非法则阻止 Meeting 启动                                    |
| 是否触发 Event       | 是，`resource.policy.compiled` 或 `resource.policy.invalid`           |
| 是否生成 State Patch | 是，写入 Meeting Resource Policy Ref                                   |
| 是否影响 Stage       | 影响；策略非法时 Stage 不启动                                                 |

#### Step 2：初始化 Meeting Resource Ledger

| 项           | 内容                            |
| ----------- | ----------------------------- |
| 调用方         | Controller                    |
| 输入          | meeting_id, resource_policy   |
| 处理          | 初始化总预算、剩余预算、并发槽、使用计数          |
| 输出          | resource_ledger_init_patch    |
| 失败处理        | 初始化失败则 Meeting 创建失败           |
| Event       | `resource.ledger.initialized` |
| State Patch | 写入 Meeting State              |
| Stage 影响    | 没有 Ledger 不允许进入 Stage         |

#### Step 3：Stage 启动前准入检查

| 项           | 内容                                              |
| ----------- | ----------------------------------------------- |
| 调用方         | Controller                                      |
| 输入          | stage_id, stage_budget_request, ledger_snapshot |
| 处理          | 判断剩余预算是否满足 Stage 最小执行需求                         |
| 输出          | admission_decision                              |
| 失败处理        | 可降级则生成 Degradation Plan；不可降级则 block 或 terminate |
| Event       | `resource.stage.admission_checked`              |
| State Patch | 可写入 Stage Resource Snapshot                     |
| Stage 影响    | allow / degrade / block / terminate             |

#### Step 4：Agent 调用前发放 Resource Lease

| 项           | 内容                                                      |
| ----------- | ------------------------------------------------------- |
| 调用方         | Agent Invocation Gateway                                |
| 输入          | agent_id, invocation_reason, context_estimate, priority |
| 处理          | 申请 token、超时、tool call、memory read、并发槽                   |
| 输出          | resource_lease                                          |
| 失败处理        | 资源不足则 skip agent、压缩上下文或请求 Controller 重排                 |
| Event       | `resource.lease.granted` / `resource.lease.denied`      |
| State Patch | 通常只记录 lease ref，结算时再写                                   |
| Stage 影响    | 可能跳过低优先级 Agent 或压缩 Context                              |

#### Step 5：Context Refresh 预算裁剪

| 项           | 内容                                                       |
| ----------- | -------------------------------------------------------- |
| 调用方         | Context Manager                                          |
| 输入          | context_refresh_request, resource_lease, visibility_rule |
| 处理          | 根据 budget 返回 Context Budget Plan                         |
| 输出          | context_budget_plan                                      |
| 失败处理        | 超预算则要求摘要、裁剪、只保留必需证据                                      |
| Event       | `resource.context.budget_assigned`                       |
| State Patch | 可记录 Context Budget Snapshot                              |
| Stage 影响    | 影响 Agent 输入质量，可能标记 partial context                       |

#### Step 6：Agent 输出后使用结算

| 项           | 内容                                                    |
| ----------- | ----------------------------------------------------- |
| 调用方         | Agent Invocation Gateway / Runtime Kernel             |
| 输入          | latest_agent_output, usage_report, lease_id           |
| 处理          | 校验是否超 lease，更新 Ledger，判断是否触发违规                        |
| 输出          | usage_accounting_result                               |
| 失败处理        | 超限则生成 violation，必要时阻断后续 Action                        |
| Event       | `resource.usage.reported` / `resource.limit.exceeded` |
| State Patch | 更新 Resource Ledger                                    |
| Stage 影响    | 可能继续、降级、进入 Gate 或终止                                   |

#### Step 7：Message / Event / Action 资源影响检查

| 项           | 内容                                            |
| ----------- | --------------------------------------------- |
| 调用方         | Event Service / Action Pipeline               |
| 输入          | latest_message, latest_event, action_proposal |
| 处理          | 判断后续处理是否有资源；低优先级 Action 可延迟或跳过                |
| 输出          | action_resource_decision                      |
| 失败处理        | 越过资源硬限制则 block action                         |
| Event       | `resource.action.blocked`                     |
| State Patch | 记录被阻断原因                                       |
| Stage 影响    | 可能使 Stage partial                             |

#### Step 8：Quality Gate 预算控制

| 项           | 内容                                      |
| ----------- | --------------------------------------- |
| 调用方         | Quality Gate Arbiter                    |
| 输入          | gate_plan, remaining_budget, risk_level |
| 处理          | 判断 Gate 完整执行、抽样执行、轻量执行或跳过               |
| 输出          | gate_budget_decision                    |
| 失败处理        | 高风险 Gate 不可跳过；资源不足时 block Stage 完成      |
| Event       | `resource.gate.budget_assigned`         |
| State Patch | 记录 gate resource mode                   |
| Stage 影响    | 影响 Stage 是否完成                           |

#### Step 9：Memory Commit 预算控制

| 项           | 内容                                                       |
| ----------- | -------------------------------------------------------- |
| 调用方         | Memory Commit Pipeline                                   |
| 输入          | memory_commit_request, commit_priority, remaining_budget |
| 处理          | 判断写入完整记录、摘要记录、延迟写入或跳过                                    |
| 输出          | memory_resource_decision                                 |
| 失败处理        | 写入失败可降级，但必须 Trace                                        |
| Event       | `resource.memory.commit_budgeted`                        |
| State Patch | 记录 Memory Commit 降级状态                                    |
| Stage 影响    | 通常不阻断 Stage，但会影响 Final Output 的 degraded 标记              |

#### Step 10：Stage 完成前资源结算

| 项           | 内容                                          |
| ----------- | ------------------------------------------- |
| 调用方         | Controller                                  |
| 输入          | stage_usage_summary, stage_output_candidate |
| 处理          | 结算 Stage 资源，生成 Stage Resource Summary       |
| 输出          | stage_resource_closeout                     |
| 失败处理        | 账本不一致则触发 Audit / human review               |
| Event       | `resource.stage.closed`                     |
| State Patch | 写入 Stage Resource Summary                   |
| Stage 影响    | 账本严重不一致时阻止 Stage 完成                         |

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Resource Governor Input
→ Validate Resource Request
→ Load Resource Policy
→ Check Permission / Capability
→ Estimate Cost
→ Check Budget / Quota / Lease
→ Decide allow / degrade / block / terminate
→ Emit Resource Event
→ Generate Action Proposal / State Patch Proposal
→ Commit via State Pipeline
→ Write Trace
→ Return Controller Instruction
```

### 8.3 同步、异步、并发

| 场景              | 执行方式                 | 说明                                              |
| --------------- | -------------------- | ----------------------------------------------- |
| Stage 启动准入      | 同步                   | 必须立即决定 Stage 是否可启动                              |
| Agent Lease 发放  | 同步                   | Agent 调用前必须完成                                   |
| Usage 结算        | 同步优先，允许异步补充          | 关键账本同步，详细统计可异步                                  |
| Backpressure 广播 | 异步                   | 通过 Event Service 通知 Scheduler                   |
| Memory 写入预算     | 同步决策，异步执行            | 是否允许写入要同步决定                                     |
| Replay Audit    | 异步                   | 不影响当前 Runtime                                   |
| 并发调用            | 可并发，但 Ledger 更新必须事务化 | 依赖 Concurrency Lock Manager / State Transaction |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 调用目的                        |
| -------------------- | ---: | --------------------------- |
| Meeting 创建时          |    是 | 初始化 Meeting Budget 和 Ledger |
| Runtime Manifest 编译时 |    是 | 编译 Resource Policy          |
| Stage 启动前            |    是 | Stage Admission             |
| Agent 调用前            |    是 | 发放 Resource Lease           |
| Agent 输出后            |    是 | Usage Accounting            |
| Message 生成后          |   可选 | 检查 Message 后续处理成本           |
| Event 进入队列后          |    是 | 判断资源类事件是否触发 Backpressure    |
| Action 生成后           |    是 | 判断 Action 是否资源可执行           |
| State Patch 提交前      |    是 | 检查 Patch 写入频率、大小、账本一致性      |
| Stage 完成前            |    是 | Stage Resource Closeout     |
| Final Output 前       |    是 | 判断 Final 是否需要资源降级声明         |
| Interrupt 发生时        |    是 | 判断是否暂停、终止、释放 Lease          |
| Replay / Debug 时     |    是 | 重放资源决策                      |

### 9.2 Controller 给它什么输入

```yaml
resource_governor_request:
  request_id: "rg_req_20260629_001"
  request_type: "stage_admission"

  meeting:
    meeting_id: "meeting_001"
    meeting_type: "red_team_challenge"
    priority: "normal"

  stage:
    stage_id: "stage_03_attack_generation"
    stage_mode: "turn"
    expected_output_type: "attack_candidate_pool"
    min_required_budget:
      token: 12000
      wall_time_ms: 180000
      agent_invocations: 4
      quality_gate_calls: 1

  turn:
    turn_id: null
    current_turn_index: 0
    max_turns: 5

  resource_snapshot:
    remaining:
      token: 42000
      wall_time_ms: 600000
      agent_invocations: 18
      quality_gate_calls: 4
      memory_reads: 20
      memory_writes: 8
    active_leases:
      - "lease_agent_critic_001"

  context:
    current_context_view_ref: "ctx_stage_03_v1"
    estimated_context_tokens: 6500

  permission_snapshot_ref: "perm_snap_001"
  trace_context:
    trace_id: "trace_rg_001"
    parent_trace_id: "trace_stage_start_003"
```

### 9.3 它返回什么结果

```yaml
resource_governor_result:
  request_id: "rg_req_20260629_001"
  decision: "allow_with_constraints"

  controller_instruction:
    type: "start_stage"
    resource_mode: "constrained"
    constraints:
      max_turns_override: 3
      max_agent_invocations: 6
      require_context_compaction: true
      gate_mode: "standard"

  allocated_budget:
    stage_budget:
      token: 18000
      wall_time_ms: 240000
      agent_invocations: 6
      quality_gate_calls: 1
      memory_reads: 6
      memory_writes: 2

  context_refresh_request:
    required: true
    target_context_tokens: 4200
    preserve:
      - "stage_goal"
      - "required_evidence"
      - "latest_decisions"
    drop_or_summarize:
      - "low_priority_chat_history"
      - "redundant_messages"

  emitted_events:
    - event_type: "resource.stage.admission_checked"
      severity: "info"

  state_patch_proposal:
    patch_type: "resource_ledger_update"
    target_state: "stage_state"
    fields:
      resource_mode: "constrained"
      allocated_budget_ref: "stage_budget_003"

  trace_record_ref: "trace_rg_001"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                     | Controller 行为                                   |
| -------------------------- | ----------------------------------------------- |
| `allow`                    | 正常启动 Stage / Agent / Gate                       |
| `allow_with_constraints`   | 按约束启动，例如减少 Turn、缩小 Context、限制 Agent 数量          |
| `degrade`                  | 应用 Degradation Plan，标记 Stage partial / degraded |
| `compact_context_required` | 先调用 Context Manager 压缩，再继续                      |
| `skip_low_priority_agent`  | 跳过低优先级 Agent，继续执行 Stage                         |
| `delay_memory_commit`      | Stage 可继续，但 Memory Commit 延迟或摘要写入               |
| `block`                    | 阻止当前操作，等待 Controller 选择替代路径                     |
| `terminate_stage`          | 当前 Stage 终止，生成失败 / degraded Stage Output        |
| `terminate_meeting`        | 终止 Meeting，输出资源终止原因                             |
| `human_review_required`    | 暂停自动流程，等待人工确认                                   |
| `audit_required`           | 不一定阻断流程，但必须生成 Audit 任务                          |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                                        |
| ----------------------- | ----------------------------------------------------------------------------------------- |
| 是否读取 Message            | 读取 Message metadata，例如 size、source_agent、routing_scope、priority、estimated_processing_cost |
| 是否生成 Message            | 一般不生成业务 Message；可生成系统级 `resource_notice_message` 给 UI 或 Controller                        |
| 是否修改 Message            | 不修改 Message 语义内容；最多附加 resource metadata ref                                               |
| 是否决定 Message Routing    | 不决定语义 Routing；但可影响低优先级 Message 是否进入后续处理                                                   |
| 是否影响 Message Visibility | 不直接定义 Visibility Rule；但可要求 Context Manager 不注入超预算 Message                                 |
| 是否影响 Message-to-Event   | 可阻断超预算 Message 进入 Message-to-Event，或要求生成 `resource.message.dropped` Event                 |

处理原则：

```text
Message 仍属于语义通信对象。
Resource Governor 不解释 Message 的业务含义，只治理它带来的资源影响。
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                           |
| --------------------- | -------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 `stage.*`、`turn.*`、`agent.*`、`memory.*`、`quality_gate.*`、`artifact.*`、`runtime.timeout` |
| 是否发布 Event            | 是，发布 `resource.*` 系列事件                                                                       |
| 是否阻断 Event            | 不直接删除 Event；可返回 Event handling blocked decision                                              |
| 是否重排 Event            | 不直接重排；向 Event Service / Scheduler 发出 backpressure signal                                     |
| 是否触发 Interrupt        | 是，硬超限、账本冲突、严重超时可触发 interrupt                                                                 |
| 是否交给 Event Service 处理 | 是，所有事件发布都经 Event Service                                                                     |

典型 Resource Event：

```text
resource.policy.compiled
resource.ledger.initialized
resource.stage.admission_checked
resource.lease.granted
resource.lease.denied
resource.usage.reported
resource.limit.exceeded
resource.context.compaction_required
resource.gate.degraded
resource.memory.commit_deferred
resource.stage.closed
resource.meeting.terminated
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                    |
| -------------------------------------- | ------------------------------------- |
| 是否生成 Action                            | 是，生成资源治理类 Action Proposal             |
| 是否校验 Action                            | 是，校验 Action 的资源可执行性                   |
| 是否将 Event 转为 Action                    | 部分参与；资源类 Event 可生成资源类 Action Proposal |
| 是否判断 Action 是否越权                       | 资源维度判断，权限维度交给 Permission Runtime      |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，资源不足时可阻止 Action 进入 Patch Pipeline   |

资源治理类 Action 示例：

```yaml
resource_action_proposal:
  action_type: "resource.compact_context"
  reason: "context_over_budget"
  target:
    stage_id: "stage_03"
    agent_id: "agent_critic"
  parameters:
    target_tokens: 3500
    preserve_required_evidence: true
```

其他 Action 类型：

```text
resource.skip_agent
resource.reduce_turn_limit
resource.defer_memory_commit
resource.use_lightweight_gate
resource.block_artifact_write
resource.terminate_stage
resource.terminate_meeting
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                         |
| ------------------ | ------------------------------------------ |
| 是否生成 Patch         | 是，生成资源账本和降级状态 Patch Proposal               |
| 是否校验 Patch         | 校验 Patch 的资源账本一致性、大小和写入频率                  |
| 是否合并 Patch         | 不做业务 Patch 合并；可合并资源账本增量                    |
| 是否回滚 Patch         | 不直接回滚；通过 State Transaction / Rollback 模块执行 |
| 是否触发 Transaction   | 是，Ledger 更新必须事务化                           |
| 是否写入 Meeting State | 是，写入总预算、剩余预算、严重资源状态                        |
| 是否写入 Stage State   | 是，写入 Stage 预算、使用摘要、降级状态                    |
| 是否写入 Turn State    | 是，写入 Turn 使用量、提前结束原因                       |
| 是否写入 Agent State   | 可选，写入 Agent 调用资源统计                         |
| 是否写入 Context State | 是，写入 Context Budget Snapshot               |
| 是否写入 Memory State  | 间接，记录 Memory Commit 资源状态                   |

State 写入路径必须是：

```text
Resource Decision
→ Resource State Patch Proposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
→ Memory Commit if needed
→ Trace Record
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

Resource Governor 深度参与 Context Refresh，但不直接生成 Context View。

| 问题                         | 设计                           |
| -------------------------- | ---------------------------- |
| 是否参与 Context Refresh       | 是，提供 Context Budget Plan     |
| 是否生成 Context View          | 否，由 Context Manager 生成       |
| 是否裁剪上下文                    | 不直接裁剪；输出裁剪约束和优先级             |
| 是否使用 Context Budget        | 是，是核心职责之一                    |
| 是否依赖 Visibility Permission | 是，预算裁剪不能绕过 Visibility Rule   |
| 是否防止信息越界                   | 间接防止；通过预算约束与边界优先级要求          |
| 是否影响 Agent Invocation      | 是，Context 超预算会阻止或延迟 Agent 调用 |

Context Budget Plan 示例：

```yaml
context_budget_plan:
  plan_id: "ctx_budget_001"
  lease_id: "lease_agent_001"
  max_tokens: 4200
  max_items: 18

  priority_order:
    - "stage_goal"
    - "agent_role_boundary"
    - "required_evidence"
    - "latest_stage_output"
    - "relevant_memory"
    - "recent_messages"

  hard_preserve:
    - "permission_boundary"
    - "cognitive_boundary"
    - "completion_criteria"

  compressible:
    - "old_turn_messages"
    - "low_relevance_memory"
    - "redundant_agent_outputs"

  forbidden:
    - "invisible_messages"
    - "future_knowledge"
    - "unauthorized_memory"
```

关键原则：

```text
资源不足时优先压缩“量”，不能突破“权限、可见性、认知边界”。
```

### 11.2 Memory

| 问题                   | 设计                                              |
| -------------------- | ----------------------------------------------- |
| 读取哪些 Memory          | 读取资源策略、历史资源违规摘要、Meeting 预算状态、Stage 使用摘要         |
| 写入哪些 Memory          | 只写严重资源降级摘要、重要运行约束变化、最终资源状态摘要                    |
| 哪些只进临时 Memory        | lease、usage window、active slots、临时 backpressure |
| 哪些进入长期 Memory        | 严重资源失败、Meeting 终止原因、重要策略变更                      |
| 哪些只进 Trace           | 每次 lease、token 细节、单次 usage report               |
| Memory Commit 时机     | Stage 完成、Meeting 完成、严重降级、资源终止                   |
| Memory Commit 失败是否降级 | 是，标记 `memory_commit_degraded`，但通常不阻断 Stage      |

Memory 写入优先级：

```text
P0：Meeting 终止原因、严重资源违规、Final 降级原因
P1：Stage 资源降级摘要
P2：Agent 资源使用聚合
P3：单次调用明细，不进 Memory，只进 Trace
```

---

## 12. 和 Permission / Capability 的关系

Resource Governor 必须调用 Permission Runtime，而不能自行假设任何模块都能申请资源。

### 12.1 权限检查内容

| 检查项                   | 说明                                                          |
| --------------------- | ----------------------------------------------------------- |
| Agent Capability      | Agent 是否允许使用工具、长上下文、高预算模型                                   |
| Service Capability    | Service Agent 是否允许执行 Memory Commit、Quality Gate、Artifact 写入 |
| Runtime Capability    | 当前 Runtime 是否允许并发、分支、Replay、Patch                           |
| Resource Escalation   | 是否允许临时提升资源上限                                                |
| Visibility Permission | Context 裁剪不能越过可见性规则                                         |
| Budget Ownership      | 谁拥有当前预算，是否可被抢占                                              |
| Lease Release         | 谁可以释放、撤销或转移 Lease                                           |

### 12.2 权限表

| 操作                       | 所需权限                             | 失败处理                                  |
| ------------------------ | -------------------------------- | ------------------------------------- |
| 初始化 Meeting Budget       | `resource.meeting.init`          | block meeting creation                |
| 编译 Resource Policy       | `resource.policy.compile`        | block manifest                        |
| 申请 Stage Budget          | `resource.stage.request`         | block / degrade stage                 |
| 申请 Agent Lease           | `resource.agent.lease.request`   | skip agent / compact context          |
| 提升 Agent Budget          | `resource.agent.budget.escalate` | deny escalation，使用默认预算                |
| 申请 Tool Call 预算          | `resource.tool.request`          | block tool call                       |
| 申请 Memory Read           | `resource.memory.read`           | reduce memory scope / partial context |
| 申请 Memory Write          | `resource.memory.write`          | defer / summary-only / skip           |
| 申请 Artifact Write        | `resource.artifact.write`        | block artifact / reduce size          |
| 触发 Context Compaction    | `resource.context.compact`       | human review 或 block invocation       |
| 使用 Lightweight Gate      | `resource.gate.degrade`          | high-risk stage 下 block               |
| 终止 Stage                 | `resource.stage.terminate`       | Controller 二次确认                       |
| 终止 Meeting               | `resource.meeting.terminate`     | human review 或 system hard stop       |
| 写 Resource Ledger        | `resource.ledger.write`          | block state commit                    |
| Replay Resource Decision | `resource.audit.replay`          | audit denied                          |

权限不足时处理优先级：

```text
deny escalation
→ fallback to lower budget
→ degrade operation
→ skip low-priority operation
→ block current operation
→ human review
→ terminate only if hard safety/resource condition
```

---

## 13. 和 Quality Gate 的关系

Resource Governor 不做质量判断，但治理 Quality Gate 的资源执行方式。

### 13.1 Gate 关系

| 问题                | 设计                                                   |
| ----------------- | ---------------------------------------------------- |
| 是否需要 Quality Gate | 是，资源决策本身需要 Gate；同时它为内容 Gate 分配预算                     |
| Gate 检查什么         | 预算合法性、资源账本一致性、降级合理性、是否跳过高风险 Gate                     |
| Gate 由谁触发         | Controller、Quality Gate Arbiter、Resource Governor 自身 |
| Gate 失败后如何处理      | block、degrade、audit、human review、terminate           |
| 是否需要 Repair Loop  | 可选；资源不足时通常不是 repair 内容，而是 compact / reduce / skip    |
| 是否需要 Degraded 标记  | 是                                                    |
| 是否会触发 No-Go       | 会，硬预算耗尽或高风险 Gate 无法执行时                               |
| 是否会阻止 Stage 完成    | 会，账本不一致、高风险 Gate 资源不足时                               |
| 是否影响 Final Output | 会，Final Output 必须披露资源导致的 partial/degraded            |

### 13.2 Gate 表

| Gate                           | 检查内容                         | 触发时机              | 失败处理                         |
| ------------------------------ | ---------------------------- | ----------------- | ---------------------------- |
| Resource Policy Gate           | Resource Policy 是否完整、合法、可执行  | Manifest 编译后      | block Meeting                |
| Budget Sufficiency Gate        | 剩余预算是否满足 Stage 最小执行          | Stage 启动前         | degrade / block / terminate  |
| Lease Integrity Gate           | Lease 是否有效、未过期、未重复占用         | Agent 调用前         | deny lease                   |
| Usage Accounting Gate          | 实际使用是否可结算、未超硬限制              | Agent 输出后         | violation / block downstream |
| Context Budget Gate            | Context View 是否在预算内          | Context Refresh 后 | compact / partial            |
| Gate Budget Gate               | Quality Gate 是否有足够资源执行       | Gate 执行前          | lightweight gate / block     |
| Memory Commit Budget Gate      | Memory Commit 是否超预算          | Memory 写入前        | summary-only / defer         |
| Artifact Budget Gate           | Artifact 是否超过大小、数量、版本限制      | Artifact 写入前      | block / reduce               |
| Ledger Consistency Gate        | Ledger 是否一致，无双花、负数、未释放 Lease | Stage 完成前         | audit / rollback / block     |
| Final Resource Disclosure Gate | Final 是否披露资源降级               | Final Output 前    | repair final output          |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

Resource Governor 必须记录：

```text
- 输入快照引用
- Resource Policy 版本
- 当前预算快照
- 资源申请内容
- 权限检查结果
- 估算成本
- 准入决策
- 分配预算
- Resource Lease
- 实际 Usage
- 超限原因
- 降级计划
- 生成的 Event / Action / Patch
- Controller Instruction
- 失败与降级原因
```

### 14.2 Trace 粒度

| 粒度         | 记录内容                                       |
| ---------- | ------------------------------------------ |
| Meeting 级  | 总预算、总使用、终止原因                               |
| Stage 级    | Stage budget、resource mode、degraded reason |
| Turn 级     | 每轮预算、提前结束原因                                |
| Agent 调用级  | lease、context budget、usage                 |
| Gate 级     | gate mode、gate budget、跳过原因                 |
| Memory 级   | read/write budget、commit mode              |
| Artifact 级 | size、write decision、retention mode         |

### 14.3 Replay 复现方式

Replay 时必须使用：

```text
same_resource_policy_version
same_budget_snapshot
same_permission_snapshot
same_request_payload
same_usage_report if deterministic replay
same_controller_interpretation_rules
```

Replay 输出：

```text
expected_decision
actual_decision
divergence_reason
state_patch_diff
trace_integrity_result
```

### 14.4 Trace Record 示例

```yaml
resource_trace_record:
  trace_id: "trace_rg_20260629_001"
  module_name: "resource_governor"
  module_version: "1.0.0"

  request:
    request_id: "rg_req_001"
    request_type: "agent_lease"
    meeting_id: "meeting_001"
    stage_id: "stage_02"
    turn_id: "turn_01"
    agent_id: "agent_critic"
    invocation_reason: "participant_response"

  policy:
    policy_ref: "resource_policy_red_team_v1"
    policy_hash: "sha256:abc123"

  input_snapshot_refs:
    resource_ledger_ref: "ledger_snap_002"
    permission_snapshot_ref: "perm_snap_004"
    context_estimate_ref: "ctx_est_009"

  decision:
    result: "allow_with_constraints"
    reason_codes:
      - "remaining_budget_sufficient"
      - "context_over_soft_budget"
    allocated:
      max_prompt_tokens: 3500
      max_completion_tokens: 1200
      timeout_ms: 45000
      max_tool_calls: 0

  emitted_events:
    - "resource.lease.granted"
    - "resource.context.compaction_required"

  action_proposals:
    - "resource.compact_context"

  state_patch_refs:
    - "patch_resource_ledger_009"

  failure:
    has_failure: false
    degraded: true
    degraded_reason: "context_compaction_required"

  replay:
    deterministic: true
    replay_key: "rg_replay_001"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                     | 处理方式                                           |      是否中断 | 是否降级 | 是否写 Trace |     是否用户可见 |
| --------------- | ---------------------------------------- | ---------------------------------------------- | --------: | ---: | --------: | ---------: |
| 输入缺失            | request schema validation                | 使用默认策略或 block 当前操作                             |       视情况 |    是 |         是 |         部分 |
| 输出不合规           | result schema validation                 | block result，触发 module error event             |         是 |    是 |         是 |          否 |
| Message 无法解析    | Message metadata 缺失或 size 估算失败           | 使用保守估算，超限则 block downstream                    |         否 |    是 |         是 |          否 |
| Event 无法处理      | Event type 未注册                           | 标记 unknown_resource_event，交 Event Service      |         否 |   可选 |         是 |          否 |
| Action 越权       | Permission Runtime deny                  | block action                                   |         是 |    是 |         是 |         部分 |
| State Patch 冲突  | Conflict Check / Ledger version mismatch | rollback / retry transaction / audit           |         是 |    是 |         是 |          否 |
| Context 超预算     | token estimate > budget                  | compact / summarize / drop low priority        |         否 |    是 |         是 | 可见 partial |
| Memory 写入失败     | Memory Commit result failed              | summary-only / defer / skip，标记 degraded        |         否 |    是 |         是 |   Final 可见 |
| Quality Gate 失败 | Gate result failed                       | repair / degrade / block / human review        | 视 Gate 风险 |    是 |         是 |          是 |
| 并发冲突            | active lease conflict / lock denied      | wait / deny / reschedule                       |       视情况 |   可选 |         是 |          否 |
| 权限不足            | permission check deny                    | deny escalation / fallback / block             |       视操作 |    是 |         是 |         部分 |
| Trace 写入失败      | Trace service error                      | fallback local trace buffer；严重时 audit_required |         否 |    是 |      是，延迟 |          否 |
| Runtime 超时      | wall clock deadline exceeded             | release lease，terminate Stage 或 Meeting        |         是 |    是 |         是 |          是 |
| 预算耗尽            | remaining budget <= hard minimum         | terminate Stage / Meeting                      |         是 |    是 |         是 |          是 |
| Lease 未释放       | lease TTL expired                        | force release，记录 violation                     |         否 |   可选 |         是 |          否 |
| Usage 上报缺失      | no usage report after invocation         | 使用 lease 上限结算，标记 uncertain_usage               |         否 |    是 |         是 |          否 |
| Artifact 超容量    | size > artifact budget                   | block artifact write 或压缩                       |         否 |    是 |         是 |         部分 |
| Gate 预算不足       | gate cost > remaining budget             | high-risk block，low-risk lightweight           |       视风险 |    是 |         是 |          是 |

---

## 16. 数据结构设计

### 16.1 ResourceGovernorRequest

```yaml
resource_governor_request:
  # trace-only：请求唯一标识，便于审计
  request_id: string

  # runtime-only：资源检查类型
  request_type: 
    enum:
      - "meeting_init"
      - "stage_admission"
      - "turn_admission"
      - "agent_lease"
      - "context_budget"
      - "usage_accounting"
      - "gate_budget"
      - "memory_budget"
      - "artifact_admission"
      - "stage_closeout"
      - "final_check"

  # state-persisted ref：Meeting 定位
  meeting_id: string
  meeting_type: string

  # state-persisted ref：Stage / Turn / Agent 定位
  stage_id: string | null
  turn_id: string | null
  agent_id: string | null

  # runtime-only：调用原因，影响优先级
  invocation_reason: string

  # runtime-only：资源申请
  requested_resource:
    token: number
    wall_time_ms: number
    agent_invocations: number
    tool_calls: number
    memory_reads: number
    memory_writes: number
    artifact_bytes: number
    quality_gate_calls: number

  # runtime-only：优先级
  priority:
    enum: ["critical", "high", "normal", "low"]

  # trace-only ref：输入快照
  snapshot_refs:
    resource_ledger_ref: string
    current_state_ref: string
    permission_snapshot_ref: string
    context_view_ref: string | null
    memory_snapshot_ref: string | null

  # trace-only：回放上下文
  trace_context:
    trace_id: string
    parent_trace_id: string | null
    replay_mode: boolean
```

### 16.2 ResourcePolicy

```yaml
resource_policy:
  # state-persisted：策略标识
  policy_id: string
  version: string
  applies_to:
    meeting_types: string[]
    stage_types: string[]

  # state-persisted：Meeting 总预算
  meeting_budget:
    max_total_tokens: number
    max_wall_time_ms: number
    max_agent_invocations: number
    max_tool_calls: number
    max_memory_reads: number
    max_memory_writes: number
    max_artifact_bytes: number
    max_quality_gate_calls: number

  # state-persisted：Stage 默认预算
  stage_budget_defaults:
    max_tokens: number
    max_wall_time_ms: number
    max_agent_invocations: number
    max_turns: number
    max_quality_gate_calls: number

  # state-persisted：Agent 调用预算
  agent_invocation_budget:
    default_prompt_tokens: number
    default_completion_tokens: number
    max_timeout_ms: number
    max_tool_calls: number
    participant_agent_multiplier: number
    service_agent_multiplier: number

  # state-persisted：Context 预算
  context_budget:
    max_context_tokens: number
    preserve_required_sections: string[]
    compressible_sections: string[]
    forbidden_sections: string[]

  # state-persisted：降级策略
  degradation_policy:
    allow_context_compaction: boolean
    allow_skip_low_priority_agents: boolean
    allow_reduce_turns: boolean
    allow_lightweight_gate: boolean
    allow_defer_memory_commit: boolean
    hard_stop_on_budget_exhausted: boolean

  # trace-only：策略来源
  source:
    template_ref: string
    compiled_at: string
    compiled_by: string
```

### 16.3 ResourceLedger

```yaml
resource_ledger:
  # state-persisted：账本定位
  ledger_id: string
  meeting_id: string

  # state-persisted：预算总量
  total_budget:
    token: number
    wall_time_ms: number
    agent_invocations: number
    tool_calls: number
    memory_reads: number
    memory_writes: number
    artifact_bytes: number
    quality_gate_calls: number

  # state-persisted：已使用
  used:
    token: number
    wall_time_ms: number
    agent_invocations: number
    tool_calls: number
    memory_reads: number
    memory_writes: number
    artifact_bytes: number
    quality_gate_calls: number

  # state-persisted：已预留但未结算
  reserved:
    token: number
    wall_time_ms: number
    agent_invocations: number
    tool_calls: number

  # runtime-only + state ref：活跃租约
  active_leases:
    - lease_id: string
      owner_type: "stage" | "turn" | "agent" | "gate" | "memory" | "artifact"
      owner_id: string
      expires_at: string

  # state-persisted：违规记录摘要
  violations:
    - violation_id: string
      severity: "low" | "medium" | "high" | "critical"
      reason_code: string
      created_at: string

  # trace-only：乐观锁版本
  version: number
```

### 16.4 ResourceLease

```yaml
resource_lease:
  # trace-only + state ref：租约 ID
  lease_id: string
  meeting_id: string
  stage_id: string | null
  turn_id: string | null
  owner_type: "agent_invocation" | "quality_gate" | "memory_commit" | "artifact_write"
  owner_id: string

  # runtime-only：授予资源
  granted:
    prompt_tokens: number
    completion_tokens: number
    wall_time_ms: number
    tool_calls: number
    memory_reads: number
    memory_writes: number
    artifact_bytes: number

  # runtime-only：过期时间
  expires_at: string

  # state-persisted：状态
  status:
    enum:
      - "granted"
      - "active"
      - "released"
      - "expired"
      - "revoked"

  # trace-only：授权原因
  grant_reason: string
```

### 16.5 ResourceGovernorResult

```yaml
resource_governor_result:
  # trace-only
  request_id: string
  trace_id: string

  # runtime-only：核心决策
  decision:
    enum:
      - "allow"
      - "allow_with_constraints"
      - "degrade"
      - "block"
      - "terminate_stage"
      - "terminate_meeting"
      - "human_review_required"

  # runtime-only：Controller 指令
  controller_instruction:
    instruction_type: string
    parameters: object

  # runtime-only + state-persisted ref
  allocated_budget_ref: string | null
  lease_ref: string | null
  degradation_plan_ref: string | null

  # protocol objects
  emitted_events: string[]
  action_proposals: object[]
  state_patch_proposals: object[]

  # trace-only：决策解释
  reason_codes: string[]
  audit_notes: string[]

  # user-visible：必要时对用户展示
  user_visible_summary: string | null
```

---

## 17. API / Interface 设计

| API                                       | 输入                                      | 输出                            | 调用方                       | 失败处理                                |
| ----------------------------------------- | --------------------------------------- | ----------------------------- | ------------------------- | ----------------------------------- |
| `compile_resource_policy(...)`            | meeting_type_template, runtime_config   | ResourcePolicy                | Runtime Manifest Compiler | 策略非法则 block manifest                |
| `initialize_resource_ledger(...)`         | meeting_id, resource_policy             | ResourceLedger Patch Proposal | Meeting Controller        | 初始化失败则 Meeting 创建失败                 |
| `check_stage_admission(...)`              | stage_id, ledger_snapshot, min_budget   | AdmissionDecision             | Controller                | degrade / block / terminate         |
| `allocate_turn_budget(...)`               | turn_id, turn_policy, remaining_budget  | TurnBudgetDecision            | Turn Runtime              | reduce max_turns / end_turn         |
| `request_agent_invocation_lease(...)`     | agent_id, context_estimate, priority    | ResourceLease / Denial        | Agent Invocation Gateway  | skip / compact / block              |
| `assign_context_budget(...)`              | agent_id, stage_goal, lease             | ContextBudgetPlan             | Context Manager           | compact required / partial          |
| `account_usage_report(...)`               | lease_id, usage_report                  | UsageAccountingResult         | Agent Invocation Gateway  | violation / conservative accounting |
| `evaluate_action_resource_cost(...)`      | action_proposal, ledger_snapshot        | ActionResourceDecision        | Action Pipeline           | block action / degrade              |
| `evaluate_state_patch_resource_cost(...)` | patch_proposal, ledger_snapshot         | PatchResourceDecision         | State Pipeline            | block patch / audit                 |
| `allocate_quality_gate_budget(...)`       | gate_plan, risk_level, remaining_budget | GateBudgetDecision            | Quality Gate Arbiter      | lightweight / block                 |
| `allocate_memory_io_budget(...)`          | memory_request, priority                | MemoryResourceDecision        | Memory System             | summary-only / defer                |
| `check_artifact_admission(...)`           | artifact_request, artifact_budget       | ArtifactAdmission             | Artifact Store            | block / compress                    |
| `close_stage_resource_accounting(...)`    | stage_id, usage_summary                 | StageResourceCloseout         | Controller                | audit / block completion            |
| `release_resource_lease(...)`             | lease_id, usage_report                  | LeaseReleaseResult            | Runtime Kernel            | force release / violation           |
| `audit_resource_decision(...)`            | trace_id, replay_input                  | AuditResult                   | Trace Replay Audit        | mark divergence                     |

API 命名原则：

```text
- compile：配置转策略
- initialize：创建账本
- check：准入判断
- request：资源租约申请
- assign：预算分配
- account：用量结算
- allocate：子预算分配
- close：阶段结算
- audit：回放审计
```

---

## 18. 与不同会议类型的适配

Resource Governor 不为每个会议类型重新设计，而是通过：

```text
Meeting Type Template
+ Stage Resource Contract
+ Agent Priority Policy
+ Context Budget Policy
+ Quality Gate Budget Policy
+ Degradation Policy
```

进行适配。

| 会议类型   | 该模块的作用                   | 特殊规则                                  | 输出影响                         |
| ------ | ------------------------ | ------------------------------------- | ---------------------------- |
| 创意推进   | 控制发散数量、Agent 调用次数、候选生成预算 | 发散 Stage 给更高候选预算，收敛 Stage 给更高 Gate 预算 | 输出标记候选覆盖是否因预算不足而 partial     |
| 方案评审   | 给证据检索、评价 Gate、风险分析分配预算   | 证据 Gate 不可轻易跳过                        | Final 需披露证据不足或评审降级           |
| 红队挑战会议 | 控制攻击生成、风险验证、修复建议的资源      | 高风险 Gate 不允许 lightweight；必要时 block    | 输出保留 No-Go / unresolved risk |
| 剧情推演   | 控制世界状态更新、角色发言、分支推演预算     | 分支数量、时间线长度受限                          | 输出标记未探索分支                    |
| 决策会议   | 保障标准、候选、权衡矩阵、决策 Gate 预算  | 决策 Gate 和 evidence Gate 优先级高          | Final 披露资源限制对决策置信度影响         |
| 历史人物扮演 | 控制历史背景注入和角色发言预算          | 认知边界不可因资源不足被跳过                        | 输出标记历史资料不足或上下文压缩             |
| 沙盒推演   | 控制多实体、多轮、多状态 Patch 成本    | State Patch 预算和并发锁预算重要                | 输出标记模拟步数、实体覆盖范围              |
| 头脑风暴   | 控制发散轮数、重复率检查、聚类成本        | 允许跳过低优先级 Agent，但不能跳过收敛                | 输出标记 idea pool 是否达到最小数量      |
| 小说人物模拟 | 控制章节记忆检索、人物认知状态注入预算      | future knowledge forbidden 高于资源压缩     | 输出标记角色记忆是否 partial           |
| 宣发方案评价 | 控制素材读取、受众分析、风险 Gate 成本   | 品牌风险 / 合规风险 Gate 不可跳过                 | Final 披露未覆盖渠道或风险项            |

最依赖 Resource Governor 的会议类型：

```text
1. 沙盒推演：状态多、并发多、Patch 多
2. 红队挑战会议：Gate 成本高，No-Go 严格
3. 剧情推演：分支和 Turn 容易爆炸
4. 头脑风暴 / 创意推进：候选数量容易失控
5. 小说人物模拟：Context 和 Memory 预算压力大
```

---

## 19. 运行示例

### 19.1 示例一：正常路径

```text
输入：
用户启动“宣发方案评价”Meeting，需要 4 个 Participant Agent 评价一个新品发布方案。

当前 Stage：
stage_02_evaluation：多角色评价 Stage。

触发该模块的原因：
Stage 启动前，Controller 需要确认本 Stage 是否有足够预算执行 4 个 Agent 调用、1 次风险 Gate、1 次 Memory Commit。
```

#### 模块处理过程

```text
1. Controller 调用 check_stage_admission
2. Resource Governor 读取 ledger：
   - remaining token: 50000
   - remaining agent_invocations: 12
   - remaining quality_gate_calls: 3
3. 估算 Stage 最小资源：
   - token: 16000
   - agent_invocations: 4
   - quality_gate_calls: 1
4. 判断资源充足
5. 返回 allow
6. 为 Stage 分配 budget
7. 后续每个 Agent 调用前发放 lease
8. Agent 输出后结算 usage
9. 风险 Gate 前分配 gate budget
10. Stage 完成前 closeout
```

#### 输出对象

```yaml
resource_governor_result:
  decision: "allow"
  allocated_budget:
    token: 20000
    agent_invocations: 4
    quality_gate_calls: 1
    memory_writes: 1
  controller_instruction:
    type: "start_stage"
    resource_mode: "normal"
  emitted_events:
    - "resource.stage.admission_checked"
    - "resource.stage.budget_allocated"
```

#### 对 Controller 的影响

```text
Controller 正常启动 stage_02。
Agent Invocation Gateway 在每个 Agent 调用前申请 lease。
Quality Gate Arbiter 正常执行完整风险 Gate。
```

#### 对 State / Memory / Trace 的影响

| 对象            | 影响                           |
| ------------- | ---------------------------- |
| Meeting State | Resource Ledger used 增加      |
| Stage State   | 记录 stage_resource_budget_ref |
| Memory        | Stage 完成后写入资源摘要              |
| Trace         | 记录每次 lease、usage、gate budget |

#### 最终结果

```text
Stage 正常完成。
Stage Output 不需要 resource degraded 标记。
Final Output 不需要披露资源限制。
```

---

### 19.2 示例二：异常 / 冲突 / 降级路径

```text
输入：
“剧情推演”Meeting 在 Turn Mode Stage 中已经执行 4 轮，多个角色持续发言并产生分支。
当前剩余预算不足以执行第 5 轮所有 Agent 调用和分支状态更新。

当前 Stage：
stage_04_branch_simulation，stage_mode = turn。

触发该模块的原因：
Turn Runtime 准备启动第 5 轮时，请求 Turn Budget。
```

#### 模块处理过程

```text
1. Turn Runtime 调用 allocate_turn_budget
2. Resource Governor 读取 ledger：
   - remaining token: 3800
   - remaining agent_invocations: 1
   - remaining state_patch_budget: low
3. Turn Policy 原计划还需：
   - 3 个角色发言
   - 2 个分支更新
   - 1 次 convergence check
4. 判断资源不足
5. 检查 degradation_policy：
   - allow_reduce_turns = true
   - allow_skip_low_priority_agents = true
   - allow_context_compaction = true
6. 生成 Degradation Plan：
   - 不启动完整第 5 轮
   - 直接触发 Convergence Strategy
   - 只调用最高优先级 Timeline Service Agent
   - Context 压缩到 2500 tokens
   - Stage Output 标记 partial_branch_coverage
7. 发布 resource.turn.budget_insufficient
8. 生成 resource.reduce_turn_limit Action Proposal
9. 生成 Stage State Patch Proposal，写入 degraded reason
```

#### 输出对象

```yaml
resource_governor_result:
  decision: "degrade"
  controller_instruction:
    type: "force_convergence"
    reason: "turn_budget_insufficient"
    parameters:
      stop_turn_mode: true
      run_convergence_strategy: true
      max_additional_agent_invocations: 1

  degradation_plan:
    degraded_flags:
      - "partial_branch_coverage"
      - "reduced_turn_count"
      - "context_compacted"
    user_visible_summary: "由于资源预算不足，本阶段提前收敛，部分低优先级分支未继续展开。"

  action_proposals:
    - action_type: "resource.reduce_turn_limit"
    - action_type: "resource.compact_context"

  state_patch_proposal:
    target_state: "stage_state"
    patch:
      resource_status: "degraded"
      degraded_reason: "turn_budget_insufficient"
      branch_coverage: "partial"

  emitted_events:
    - "resource.turn.budget_insufficient"
    - "resource.stage.degraded"
```

#### 对 Controller 的影响

```text
Controller 不再执行第 5 轮完整 Turn。
Controller 按指令进入 Convergence Strategy。
Controller 生成 Stage Output 时必须带 degraded 标记。
```

#### 对 State / Memory / Trace 的影响

| 对象            | 影响                           |
| ------------- | ---------------------------- |
| Turn State    | 当前 Turn Mode 被提前结束           |
| Stage State   | 写入 `partial_branch_coverage` |
| Meeting State | Resource Ledger 更新           |
| Memory        | 写入严重降级摘要                     |
| Trace         | 记录预算不足、提前收敛、跳过分支原因           |

#### 最终结果

```text
Stage 可以完成，但是 degraded Stage Output。
Final Output 必须说明：部分分支未探索，推演结果不是完整覆盖。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只保留最核心能力：

```text
1. Meeting 总预算初始化
2. Stage 启动前资源准入
3. Agent 调用前 Resource Lease
4. Agent 输出后 Usage Accounting
5. Context Budget 上限
6. Turn 最大轮数与提前结束
7. Quality Gate 预算检查
8. Resource Ledger 写入 State Patch
9. Degraded 标记
10. Resource Trace Record
```

MVP 支持的资源类型：

```yaml
mvp_resource_types:
  - token
  - wall_time_ms
  - agent_invocations
  - max_turns
  - context_tokens
  - quality_gate_calls
```

### 20.2 MVP 可以不做

```text
1. 多租户配额
2. Artifact 容量治理
3. Memory I/O 精细预算
4. 动态模型选择
5. 分布式资源锁
6. 预测式成本模型
7. 复杂 Backpressure
8. 企业级 Billing
9. 可视化资源仪表盘
10. 跨 Meeting 资源调度
```

### 20.3 MVP 数据结构

```yaml
mvp_resource_policy:
  meeting_budget:
    max_tokens: 100000
    max_wall_time_ms: 900000
    max_agent_invocations: 30
    max_quality_gate_calls: 8

  stage_defaults:
    max_tokens: 25000
    max_wall_time_ms: 240000
    max_agent_invocations: 8
    max_turns: 5
    max_context_tokens: 6000

  degradation:
    allow_reduce_turns: true
    allow_skip_low_priority_agents: true
    allow_context_compaction: true
    hard_stop_on_budget_exhausted: true
```

```yaml
mvp_resource_ledger:
  meeting_id: string
  used:
    tokens: number
    wall_time_ms: number
    agent_invocations: number
    quality_gate_calls: number
  remaining:
    tokens: number
    wall_time_ms: number
    agent_invocations: number
    quality_gate_calls: number
  degraded_flags: string[]
  version: number
```

```yaml
mvp_resource_decision:
  decision: "allow" | "degrade" | "block" | "terminate"
  reason_codes: string[]
  limits:
    max_context_tokens: number
    max_completion_tokens: number
    timeout_ms: number
  state_patch_proposal: object
  trace_record: object
```

### 20.4 MVP Runtime 流程

```text
Meeting 创建
→ 初始化 Resource Ledger
→ Stage 启动前 check_stage_admission
→ Agent 调用前 request_agent_invocation_lease
→ Context Manager 按 max_context_tokens 裁剪
→ Agent 输出后 account_usage_report
→ 若超预算，生成 degraded / block / terminate
→ Stage 完成前 close_stage_resource_accounting
→ State Patch Pipeline 写入 Ledger
→ Trace 记录资源决策
```

### 20.5 MVP 验收标准

| 验收项              | 标准                                         |
| ---------------- | ------------------------------------------ |
| Meeting Budget   | 每个 Meeting 创建后都有 Resource Ledger           |
| Stage Admission  | 预算不足的 Stage 不会无条件启动                        |
| Agent Lease      | 每次 Agent 调用都有 max token 和 timeout          |
| Context Budget   | Context View 不超过配置上限                       |
| Turn Control     | Turn Mode 不会无限执行                           |
| Usage Accounting | 每次 Agent 调用后更新资源账本                         |
| Degraded 标记      | 资源不足时 Stage Output 带 degraded              |
| State 受控         | Resource Ledger 更新必须经 State Patch Pipeline |
| Trace 可用         | 能看到 allow / degrade / block 原因             |
| Controller 轻量    | Controller 不内置 token、timeout、降级规则          |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                   |
| --------------- | ------------------------------------ |
| 并发              | 支持并发槽、Lease 冲突、资源抢占、Backpressure     |
| 分支 Timeline     | 每个 Branch 分配独立预算，支持分支优先级             |
| 多候选方案           | 控制候选生成数量、评价成本、收敛成本                   |
| 回滚              | Resource Ledger 和 State Patch 一起事务回滚 |
| 权限系统            | 支持资源提升、预算转移、特权 Service Agent         |
| 可视化调试           | 展示预算消耗瀑布图、Stage 使用图、Agent 成本图        |
| Replay          | 使用相同 Policy 和 Snapshot 重放资源决策        |
| 审计              | 检查预算双花、越权提升、Gate 跳过合理性               |
| 质量门禁            | 将资源 Gate 纳入 Quality Gate Arbiter     |
| Memory Commit   | 按优先级控制长期记忆写入                         |
| Trace 压缩        | 高频 Usage Report 聚合压缩                 |
| Artifact 管理     | 控制对象大小、版本数、保留策略                      |
| Runtime Patch   | 用户中途修改预算后，做 Impact Analysis          |
| Impact Analysis | 预算变化影响后续 Stage、Gate、Final 可信度        |
| 动态模型选择          | 根据预算选择模型档位或推理深度                      |
| 预测式预算           | 基于历史 Stage 估算后续成本                    |
| 多租户治理           | 用户级、组织级、项目级配额                        |

---

## 22. 工程落地建议

### 22.1 工程定位

Resource Governor 应该是：

```text
Runtime Component
+ Policy Service
+ Admission Controller
+ Resource Ledger Manager
```

它不应该是 Agent。

原因：

```text
- 资源治理需要确定性、可测试、可回放
- 不应依赖自然语言判断
- 必须接入 State Transaction、Permission、Trace
- 需要在 Agent 调用前同步返回决策
```

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务。
作为 Runtime Kernel 内的模块即可。
```

完整版：

```text
可以拆为独立 Resource Service，尤其在多 Meeting 并发、多租户、分布式执行时。
```

### 22.3 是否需要持久化

需要分层持久化：

| 内容                     | 持久化位置                            |
| ---------------------- | -------------------------------- |
| Resource Policy        | Template Store / Config Store    |
| Resource Ledger        | Meeting State                    |
| Stage Resource Summary | Stage State                      |
| Active Lease           | Runtime Cache + State Ref        |
| Usage Detail           | Trace                            |
| Severe Violation       | Audit Log + Memory Summary       |
| Degraded Summary       | Stage State / Final Output State |

### 22.4 是否需要缓存

需要。

| 缓存对象                     | 说明             |
| ------------------------ | -------------- |
| compiled_resource_policy | 避免每次 Stage 重编译 |
| active_leases            | 快速判断并发占用       |
| recent_usage_window      | 做短期限流和估算       |
| context_token_estimate   | 避免重复估算         |
| gate_cost_estimate       | Gate 预算预估      |

### 22.5 是否需要事件驱动

需要。

事件驱动接入点：

```text
meeting.created
runtime_manifest.compiled
stage.start.requested
turn.start.requested
agent.call.requested
agent.output.generated
message.generated
event.queued
action.proposed
state_patch.proposed
quality_gate.requested
memory.commit.requested
artifact.write.requested
stage.complete.requested
final_output.requested
runtime.timeout
```

### 22.6 是否需要事务

必须需要。

特别是：

```text
- Resource Ledger update
- Resource Lease grant / release
- Budget reservation
- Stage closeout
- Rollback after failed State Patch
```

### 22.7 是否需要异步执行

| 场景                    |            是否异步 |
| --------------------- | --------------: |
| Stage admission       |               否 |
| Agent lease           |               否 |
| Usage accounting      |      核心同步，明细可异步 |
| Trace write           | 可异步，但需 fallback |
| Audit                 |               是 |
| Visualization metrics |               是 |

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
- fake_resource_policy
- fake_ledger
- fake_permission_runtime
- fake_context_estimator
- fake_usage_reporter
- fake_trace_writer
- fake_state_patch_pipeline
- fake_quality_gate_arbiter
```

### 22.9 推荐工程结构

```text
/modules/resource-governor/
  index.ts
  types.ts

  policy/
    resource-policy.schema.ts
    policy-compiler.ts
    policy-validator.ts
    default-policies.ts

  ledger/
    resource-ledger.ts
    ledger-repository.ts
    ledger-transaction.ts
    usage-accounting.ts

  admission/
    stage-admission.ts
    turn-admission.ts
    agent-lease.ts
    gate-budget.ts
    memory-budget.ts
    artifact-admission.ts

  context/
    context-budget-planner.ts
    context-cost-estimator.ts

  degradation/
    degradation-policy.ts
    degradation-planner.ts
    backpressure.ts

  integration/
    permission-adapter.ts
    event-adapter.ts
    state-patch-adapter.ts
    trace-adapter.ts
    quality-gate-adapter.ts
    memory-adapter.ts

  audit/
    resource-trace.ts
    replay-audit.ts
    ledger-consistency-checker.ts

  runtime.ts
  validator.ts
  errors.ts

  tests/
    policy-compiler.test.ts
    stage-admission.test.ts
    agent-lease.test.ts
    usage-accounting.test.ts
    context-budget.test.ts
    degradation.test.ts
    ledger-transaction.test.ts
    replay-audit.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                |
| ----------------------------------------- | ---: | --------------------------------------------------------------------------------- |
| Stage-driven                              |    是 | 所有预算分配和准入都绑定 Meeting / Stage / Turn，不允许自由群聊式无限执行                                  |
| Controller 轻量调度                           |    是 | Controller 只调用 Resource Governor 并解释结果，不内置资源规则                                    |
| Service / Participant 分离                  |    是 | Resource Governor 是 Runtime Component，不是 Participant Agent，也不混淆为 Service Agent 角色 |
| Agent Output 不直写 State                    |    是 | Agent 输出只作为 Usage Accounting 输入，不直接修改 State                                       |
| Message / Event / Action / State Patch 分层 |    是 | Resource Event、Resource Action Proposal、Resource State Patch Proposal 明确分层        |
| Context 动态刷新且不污染                          |    是 | 提供 Context Budget Plan，但不绕过 Visibility / Permission / Boundary                    |
| Permission / Capability 受控                |    是 | 所有资源申请、提升、写入、终止都需 Permission Runtime 校验                                           |
| Quality Gate 过程化                          |    是 | 资源 Gate 贯穿 Stage、Agent、Context、Gate、Memory、Final                                  |
| Trace / Replay 可用                         |    是 | 保存 Policy、Snapshot、Decision、Lease、Usage、Violation、Patch                           |
| Memory Commit 受控                          |    是 | Memory Commit 受 Memory I/O Budget 控制，失败可降级                                        |
| 可降级、可中断、可回滚                               |    是 | 支持 degrade / block / terminate / rollback via transaction                         |
| 可工程落地                                     |    是 | 有 API、数据结构、事件、状态路径、测试桩和工程目录                                                       |

---

# 最终定位总结

```text
Resource Governor 的本质：
它是 Multi-Agent Meeting Runtime 的资源准入与预算治理层。

它解决的问题：
防止 Stage、Turn、Agent、Context、Memory、Quality Gate、Artifact 在复杂多 Agent 运行中无界扩张，
并把资源不足从“随机失败”转化为可解释、可降级、可回放的 Runtime Decision。

它和 Controller 的关系：
Controller 是执行者；Resource Governor 是资源裁决者。
Controller 不判断 token 是否够、是否该压缩 Context、是否该跳过低优先级 Agent；
Controller 只解释 Resource Governor 返回的 instruction。

它和 State 的关系：
它不直接写 State，只生成 Resource State Patch Proposal；
资源账本必须通过 Permission Check、Conflict Check、Transaction、Commit、Trace。

MVP 最重要：
Stage Admission、Agent Lease、Usage Accounting、Context Budget、Degraded 标记、Trace。
```
