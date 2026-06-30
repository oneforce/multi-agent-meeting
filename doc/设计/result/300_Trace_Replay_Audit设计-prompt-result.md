下面这份文档延续你前面已经确认的系统口径：规则/审计类模块不是普通 Agent，也不是 Judge；Controller 负责调度执行，模块负责提供规则、约束、判断结果；涉及 State 时只生成 `State Patch Proposal`，不能直接写入；系统总体架构中也已经把 `Trace Contract Builder Skill` 作为高优先级工程能力。 

# 300_Trace Replay Audit 设计模块设计文档

---

## 1. 模块一句话定义

**Trace Replay Audit 模块是 Multi-Agent Meeting Runtime 的可追踪、可回放、可审计层，负责把 Meeting → Stage → Turn → Agent Invocation → Message → Event → Action → State Patch → Memory Commit → Output 的关键运行事实记录为可验证的 Trace Ledger，并在 Debug、Replay、Audit、Quality Review、Rollback 定位时复现执行路径、检查协议违规、定位状态污染和解释最终输出来源。**

它不是普通日志系统，也不是 Judge Agent，而是 Runtime 级的“因果记录、回放验证、审计裁决辅助”组件。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Trace Replay Audit 的后果                                                      |
| ----------------------------- | ------------------------------------------------------------------------------ |
| 流程控制问题                        | Stage 为什么启动、为什么完成、为什么跳转、为什么中断无法解释，Controller 只能依赖即时状态，无法复盘历史决策。                |
| Agent 输出不可控问题                 | Agent 的自然语言输出经过哪些 Normalizer、Message、Event、Action、Patch 处理无法追踪，非法输出可能被误认为系统结论。 |
| State 污染问题                    | 一旦 State 被错误修改，无法定位是哪个 Agent 输出、哪个 Action、哪个 Patch、哪个 Commit 导致。               |
| Message / Event / Action 混乱问题 | Message 是否被转换成 Event、Event 是否触发 Action、Action 是否生成 Patch 的链路断裂，后续无法审计协议层是否被绕过。 |
| Context 污染问题                  | Agent 调用时拿到的 Context View 未被记录，无法判断它是否看到了越权信息、未来信息、隐藏状态或过量上下文。                 |
| Trace / Replay 不可用问题          | Debug 只能看最终文本，无法复现 Stage 内部决策、Turn 顺序、Gate 结果、Permission 判断、Memory Commit。     |
| 质量门禁缺失问题                      | Quality Gate 的输入、检查结果、失败原因、Repair Loop 无法追踪，最终输出是否经过 Gate 不可证明。                |
| 工程扩展困难问题                      | 不能做可视化调试、审计报告、分支回放、状态回滚定位、A/B Prompt 对比、Agent 责任归因。                            |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Trace Replay Audit 的解决方式                                                   |
| ---------------------- | -------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 记录 Agent Output 到 Message / Event / Action / Patch 的转换链，证明自然语言没有直接改 State。 |
| Agent 自主性 vs 系统可控性     | Agent 可以生成内容，但所有影响都通过可审计协议链落地。                                             |
| 流程灵活性 vs 状态一致性         | Stage / Turn 可以灵活执行，但每次状态变化都有 transaction、patch、commit、rollback trace。     |
| 上下文充分性 vs 认知隔离         | 保存 Context View 摘要、权限快照、可见性规则版本，审计是否越界。                                    |
| 并发执行 vs 事务安全           | 用 correlation_id、causal_order、transaction_id 记录并发因果和冲突处理。                  |
| 质量判断 vs Controller 轻量化 | Controller 不硬编码审计逻辑，只调用模块获取 replay/audit result。                           |
| 可解释输出 vs 内部隐私          | 对用户只暴露必要摘要，对系统保留完整内部 Trace 和权限判断。                                          |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        |   是否属于 | 说明                                                                 |
| ------------------------- | -----: | ------------------------------------------------------------------ |
| Runtime Kernel 层          |      是 | 记录 Kernel 调度、Stage 进入、事件循环、事务提交。                                   |
| Controller 层              |   间接属于 | Controller 调用它记录、回放、审计，但不由它主持流程。                                   |
| Protocol 层                |      是 | 审计 Agent Output → Message → Event → Action → Patch 链路。             |
| Message / Event 层         |      是 | 记录 Message routing、Event enqueue / consume / suppress / interrupt。 |
| Agent Invocation 层        |      是 | 记录 Agent 调用输入、Context View 摘要、输出、模型配置、调用原因。                        |
| State Management 层        |      是 | 记录 Patch proposal、validation、transaction、commit、rollback。          |
| Context Management 层      |      是 | 记录 Context View 构建依据、预算、权限、可见性裁剪。                                  |
| Memory 层                  |      是 | 记录 Memory 读取快照、Commit Request、Commit Result、失败降级。                  |
| Quality Gate 层            |      是 | 记录 Gate request、Gate result、repair、degrade、block。                  |
| Trace / Audit 层           | 是，核心定位 | 模块主域。                                                              |
| Permission / Capability 层 |      是 | 保存权限快照与能力检查结果。                                                     |
| Artifact / Object Store 层 |      是 | Trace 中保存 artifact_ref，不直接存大对象。                                    |

### 3.2 和核心对象的关系

| 对象                               | 关系                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在关键节点调用本模块记录 trace、请求 replay、请求 audit；模块返回 controller_instruction，但不直接调度会议。            |
| Runtime Kernel                   | Runtime Kernel 提供全局 correlation、clock、transaction、event loop 信息；本模块记录 Kernel 层事实。                 |
| Stage Runtime                    | 记录 Stage start / complete / blocked / degraded / skipped / repaired。                              |
| Turn Runtime                     | 记录 Turn order、agent selection、turn output、stop condition、convergence result。                      |
| Agent Invocation Gateway         | 记录 invocation request、permission snapshot、context view hash、agent output hash、tool usage summary。 |
| Agent Output Normalizer          | 记录 raw_output_ref、normalized_object、parse errors、repair attempts。                                 |
| Message System                   | 记录 message_created、message_routed、visibility_applied、message_to_event_result。                     |
| Event Service                    | 记录 event_enqueued、event_consumed、event_suppressed、event_to_action_result、interrupt。               |
| Action Pipeline                  | 记录 action_proposal、permission check、validation、action_to_patch_result。                            |
| State Management Agent           | 记录 patch proposal、conflict check、transaction_id、commit / rollback result。                         |
| Memory System                    | 记录 memory read snapshot、memory commit request、commit result、failure degrade。                      |
| Context Manager                  | 记录 context refresh reason、view policy、budget、visibility、context hash。                             |
| Quality Gate Arbiter             | 记录 gate input、gate result、failure reason、repair / degrade / no-go。                                |
| Trace Replay Audit               | 自身包含 Trace Recorder、Replay Engine、Audit Engine、Impact Analyzer。                                   |
| Permission Runtime               | 记录 permission snapshot、capability check result、denied reason。                                     |
| Artifact Store / Object Registry | Trace 只保存 object_ref / artifact_ref / checksum；大内容由 Artifact Store 保存。                            |

---

## 4. 模块核心职责

| 职责                   | 说明                                                               | 输入                                                | 输出                   | 触发时机                       | 下游影响                             |
| -------------------- | ---------------------------------------------------------------- | ------------------------------------------------- | -------------------- | -------------------------- | -------------------------------- |
| Trace Contract 编译    | 从 Meeting Type / Stage Template 编译本次会议需要记录的 Trace 粒度             | meeting_type, runtime_manifest, trace_policy      | trace_contract       | Meeting 创建 / Manifest 编译时  | 决定后续记录范围和成本                      |
| Runtime Fact 记录      | 记录 Stage、Turn、Agent、Message、Event、Action、Patch、Memory、Output 的事实 | runtime_event, trace_context                      | trace_record         | 全流程关键节点                    | 支撑 Replay / Audit                |
| 因果链构建                | 为每个对象建立 caused_by / produced_by / consumed_by 关系                 | object_id, parent_trace_id, correlation_id        | causal_graph_update  | 每次对象生成或消费时                 | 支撑责任归因和影响分析                      |
| Snapshot 管理          | 保存必要输入/输出快照或 hash/ref                                            | state_snapshot, context_view, permission_snapshot | snapshot_ref         | Agent 调用前后、Patch 提交前后      | 支撑 replay 和越界审计                  |
| Replay Plan 生成       | 根据 trace_contract 和目标范围生成回放计划                                    | meeting_id, stage_id, replay_scope                | replay_plan          | Debug / 测试 / 审计时           | Controller 可进入 replay/debug mode |
| Deterministic Replay | 使用已记录输出复现流程，不重新调用不确定 Agent                                       | replay_plan, trace_records                        | replay_result        | Debug / CI / Audit         | 验证流程是否可复现                        |
| Audit Invariant 检查   | 检查协议链、权限、上下文、质量门禁、State 事务是否合规                                   | trace_records, policy_snapshot                    | audit_result         | Stage 完成前 / Final 前 / 离线审计 | 可 block / degrade / human review |
| State 污染定位           | 追踪异常 State 字段来源，找到 Patch / Action / Event / Agent Output         | state_key, state_version, trace_graph             | impact_report        | 冲突、错误、回滚前                  | 支持 rollback 定位                   |
| Quality Gate 追踪      | 记录 Gate 输入、输出、失败、repair、degrade                                  | quality_gate_request/result                       | gate_trace           | Gate 前后                    | 防止 Final Output 绕过 Gate          |
| Context 越界审计         | 检查 Agent 调用时的 Context View 是否超预算、越权、穿越时间线                        | context_view_ref, visibility_policy               | context_audit_result | Agent 调用前后 / replay audit  | 可标记污染并降级                         |
| Memory Commit 审计     | 检查哪些内容进入 Memory，是否有权限、证据、质量结果                                    | memory_commit_request/result                      | memory_audit_result  | Stage Output 后 / Final 后   | 防止错误内容长期污染                       |
| 用户可见审计摘要             | 生成可解释但不泄露内部链路的摘要                                                 | audit_result, visibility_policy                   | user_visible_summary | Final Output / Debug View  | 支撑产品解释能力                         |

---

## 5. 模块不负责什么

| 不负责事项                         | 应交给谁                                               | 边界原因                                                 |
| ----------------------------- | -------------------------------------------------- | ---------------------------------------------------- |
| 不主持会议流程                       | Meeting Controller / Stage Runtime                 | Trace 模块只记录和审计，不决定正常调度主流程。                           |
| 不直接评价内容质量                     | Quality Gate Arbiter / Supervisor Agent            | 它审计 Gate 是否执行、结果是否被遵守，不替代 Gate 判断内容好坏。               |
| 不直接修改 State                   | State Management Agent / State Transaction Manager | 它只能生成 audit_state_patch_proposal 或 rollback_request。 |
| 不直接生成 Message / Action 的业务语义  | Message System / Event-to-Action Resolver          | 它记录与审计转换，不负责业务转换逻辑。                                  |
| 不直接构建 Agent Context           | Context Manager                                    | 它保存 context_view_ref 并审计是否越界。                        |
| 不直接写长期 Memory                 | Memory Commit Pipeline                             | 它只记录和审计 Memory Commit。                               |
| 不保存大对象本体                      | Artifact Store / Object Registry                   | Trace 只保存 ref、hash、schema、摘要，避免 Trace 膨胀。            |
| 不暴露完整内部链路给用户                  | Output / UI Layer                                  | 它生成可见摘要，内部 trace 只给调试/审计角色。                          |
| MVP 不做全量 deterministic replay | Replay Engine 后续扩展                                 | MVP 先支持 trace inspection 和局部 replay。                 |

---

## 6. 核心概念与数据对象

| 概念               | 定义                                                 | 作用                | 生命周期                    | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ---------------- | -------------------------------------------------- | ----------------- | ----------------------- | --------: | ---------: | ---------: | -----: |
| Trace Contract   | 本次会议需要记录什么、粒度、保留策略                                 | 控制 trace 成本和可审计性  | Meeting 生命周期            |         是 |          否 |          是 |      否 |
| Trace Context    | 当前调用链上下文，含 trace_id、parent_trace_id、correlation_id | 串联因果链             | 单次运行上下文                 |         否 |          否 |          是 |      否 |
| Trace Record     | 单个运行事实记录                                           | 构建可回放日志           | 永久或按策略保留                |       可索引 |          否 |          是 |  管理端可见 |
| Trace Ledger     | append-only trace 记录集合                             | 防篡改、审计、回放         | Meeting 后继续保留           |      是，索引 |          否 |          是 |      否 |
| Causal Graph     | 对象因果关系图                                            | 追踪输出来源和影响         | Meeting 生命周期            |        可选 |          否 |          是 |  管理端可见 |
| Snapshot Ref     | State / Context / Permission / Output 的快照引用        | Replay 和 Audit 依据 | 按策略保留                   |      是，引用 |          否 |          是 |      否 |
| Replay Plan      | 回放范围、模式、输入、期望结果                                    | 指导 replay engine  | Debug 期间                |         否 |          否 |          是 |      否 |
| Replay Result    | 回放结果、差异、失败点                                        | 验证可复现性            | Debug / Audit 后         |        可选 |          否 |          是 |  管理端可见 |
| Audit Rule       | 审计不变量，如“Agent Output 不得直写 State”                   | 检查系统原则            | Template / Policy 生命周期  |         是 |         可选 |          是 |      否 |
| Audit Result     | 审计通过、失败、降级、修复建议                                    | 给 Controller 决策   | Stage / Final / Offline |         是 |      严重项可入 |          是 |   可见摘要 |
| Integrity Check  | Trace 完整性检查，如 hash、sequence、missing span           | 防止日志缺失或篡改         | 每次审计                    |         否 |          否 |          是 |      否 |
| Impact Report    | 某状态或输出受哪些上游对象影响                                    | 污染定位、回滚定位         | 按需生成                    |        可选 |          否 |          是 |  管理端可见 |
| Redaction Policy | Trace 脱敏策略                                         | 防止用户数据或内部信息泄露     | 系统级                     |         是 |          否 |          是 |      否 |
| Trace Anchor     | 关键 Stage / Output / Commit 的锚点记录                   | 快速定位关键节点          | Meeting 生命周期            |         是 |          否 |          是 |   可见摘要 |
| Audit Summary    | 面向用户或管理端的审计摘要                                      | 解释结果来源            | 输出时生成                   |        可选 |         可选 |          是 |   用户可见 |

对象层级：

```text
TraceLedger
  → TraceRecord
    → RuntimeSpan
    → ObjectRef
    → SnapshotRef
    → DecisionReason
    → PermissionEvidence
    → QualityGateEvidence
    → StateTransactionEvidence
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                      | 必需性                  |
| -------------------- | --------------------------------------- | -------------------- |
| meeting_id           | 当前 Meeting 实例 ID                        | 必需                   |
| meeting_type         | 会议类型，用于加载 trace / audit policy          | 必需                   |
| stage_id             | 当前 Stage                                | Stage 相关记录必需         |
| turn_id              | 当前 Turn                                 | Turn Mode 必需         |
| agent_id             | 当前 Agent                                | Agent 调用记录必需         |
| invocation_reason    | Agent / Service 被调用原因                   | Agent 调用必需           |
| current_state        | 当前 State 快照或 state_version              | 审计 Patch / Replay 必需 |
| current_context_view | 当前 Agent 可见上下文                          | Context 审计必需         |
| latest_agent_output  | 最新 Agent 输出 ref/hash                    | Agent output 后必需     |
| latest_message       | 最新 Message                              | Message 相关记录必需       |
| latest_event         | 最新 Event                                | Event 相关记录必需         |
| action_proposal      | Action Proposal                         | Action 审计必需          |
| state_patch_proposal | State Patch Proposal                    | Patch 审计必需           |
| permission_snapshot  | 权限与能力检查结果                               | 权限审计必需               |
| memory_snapshot      | Memory 读取或提交快照                          | Memory 审计必需          |
| trace_context        | trace_id、parent_trace_id、correlation_id | 全流程必需                |
| quality_gate_result  | Gate 结果                                 | Gate 审计必需            |
| output_object        | Stage / Turn / Final Output             | 输出审计必需               |
| runtime_error        | 异常信息                                    | 失败记录必需               |

### 7.2 输出

| 输出                      | 说明                                                                | 是否影响流程             |
| ----------------------- | ----------------------------------------------------------------- | ------------------ |
| controller_instruction  | 给 Controller 的执行建议，如 continue / block / degrade / replay_required | 是                  |
| runtime_decision        | 模块内部决策，如 trace_accepted / audit_failed                            | 是                  |
| normalized_object       | Trace 中规范化后的对象摘要                                                  | 否，供记录              |
| message                 | 通常不生成业务 Message；可生成 system_audit_message                          | 可选                 |
| event                   | 发布 trace.recorded / audit.failed / replay.completed 等系统事件         | 是                  |
| action_proposal         | 通常不生成业务 Action；可生成 rollback_request / human_review_request        | 是                  |
| state_patch_proposal    | 只生成 audit status、degraded flag、trace_anchor 等 Patch Proposal      | 是，经 State Pipeline |
| context_refresh_request | 若发现上下文污染或缺失，请求刷新 Context                                          | 是                  |
| quality_gate_request    | 若发现关键输出未经过 Gate，请求补 Gate                                          | 是                  |
| memory_commit_request   | 严重审计摘要可进入 Memory                                                  | 可选                 |
| trace_record            | 核心输出，append-only                                                  | 否，但支撑后续            |
| audit_result            | 审计结果                                                              | 是                  |
| replay_result           | 回放结果                                                              | Debug / Audit 模式影响 |
| user_visible_summary    | 可向用户解释的降级/审计摘要                                                    | 影响 Output          |

---

## 8. Runtime 执行流程

### 8.1 正常记录流程

**Step 1：Controller / Runtime Kernel 发起 Trace 记录**

输入：

```text
runtime_event + trace_context + object_ref
```

处理：

```text
校验 trace_contract
补全 correlation_id
绑定 stage_id / turn_id / agent_id
生成 trace_record
```

输出：

```text
trace_record
event: trace.recorded
```

失败处理：

```text
若 trace 非关键记录失败 → 标记 trace_degraded，不阻断 Stage
若关键 transaction trace 失败 → block commit 或进入 human review
```

---

**Step 2：Agent 调用前记录 Context 与权限**

输入：

```text
agent_invocation_request
context_view_ref
permission_snapshot
```

处理：

```text
记录 invocation_reason
记录 context hash / visible object refs
记录 permission / capability check
```

输出：

```text
agent_invocation_started trace
```

是否影响 Stage：

```text
不直接影响；若审计发现权限缺失，则返回 block_invocation
```

---

**Step 3：Agent 输出后记录协议转换链**

输入：

```text
raw_agent_output_ref
normalized_output
message
event
action_proposal
```

处理：

```text
建立 raw_output → normalized_object → message → event → action 的因果链
记录 parse failure / repair attempt
```

输出：

```text
protocol_chain_trace
```

是否生成 State Patch：

```text
本步骤不生成业务 Patch；只可能生成 trace_anchor_patch_proposal
```

---

**Step 4：State Patch 提交前审计**

输入：

```text
state_patch_proposal
permission_snapshot
conflict_check_result
transaction_plan
```

处理：

```text
检查是否有上游 Action
检查 Action 是否来自合法 Event
检查 Permission 是否通过
检查 Conflict 是否已处理
```

输出：

```text
audit_result: pass/block/degrade/human_review
```

Stage 影响：

```text
pass → Controller 继续 commit
block → 阻止 Patch 进入 Commit
degrade → 提交 degraded patch
human_review → 暂停 Stage
```

---

**Step 5：Stage 完成前审计**

输入：

```text
stage_output
quality_gate_result
stage_contract
trace_records
```

处理：

```text
检查 Stage Output 是否有 evidence / claims / decisions / issues
检查 required gate 是否执行
检查未处理 interrupt / failed action / degraded state
```

输出：

```text
stage_audit_result
controller_instruction
```

Stage 影响：

```text
continue / repair_stage_output / degrade_stage / block_stage_completion
```

---

**Step 6：Final Output 前审计**

输入：

```text
final_output
all_stage_outputs
memory_commit_results
audit_results
```

处理：

```text
检查 Final Output 是否引用有效 Stage Output
检查 degraded 信息是否用户可见
检查是否存在未披露 No-Go / risk / failed gate
```

输出：

```text
final_audit_result
user_visible_summary
```

---

### 8.2 Replay 流程

**Step 1：请求 Replay**

输入：

```text
meeting_id
replay_scope: stage | turn | full_meeting | state_key
mode: strict | simulated | differential
```

输出：

```text
replay_plan
```

**Step 2：加载 Trace Ledger 与 Snapshot**

处理：

```text
读取 trace records
读取 state/context/permission/output snapshot refs
校验完整性
```

输出：

```text
replay_session
```

**Step 3：按因果顺序重放**

处理：

```text
strict mode: 使用已记录 Agent output，不重新调用模型
simulated mode: 可重新调用 Agent，但必须标记 nondeterministic
differential mode: 对比新旧输出和 State diff
```

输出：

```text
replay_result
diff_report
```

**Step 4：返回 Controller / Debug UI**

输出：

```text
controller_instruction:
  type: replay_completed
  diff_detected: true/false
  failed_at_trace_id: string
```

---

### 8.3 简化流程图

```text
Controller / Runtime Kernel
→ Trace Replay Audit Input
→ Validate Trace Contract
→ Record Runtime Fact
→ Build Causal Graph
→ Snapshot / Ref / Hash
→ Audit Invariants
→ Emit Trace Event / Audit Event
→ Generate Controller Instruction
→ Optional State Patch Proposal
→ Commit via State Pipeline
→ Return
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 调用时机                 | 调用目的                                                   |
| -------------------- | ------------------------------------------------------ |
| Meeting 创建时          | 编译 trace_contract，创建 trace ledger。                     |
| Runtime Manifest 编译时 | 确认哪些模块、Stage、Agent、State 需要被记录。                        |
| Stage 启动前            | 记录 stage.start.requested，检查前置 trace anchor。            |
| Agent 调用前            | 记录 context_view、permission_snapshot、invocation_reason。 |
| Agent 输出后            | 记录 raw_output、normalization、message 生成结果。              |
| Message 生成后          | 记录 routing、visibility、message_to_event。                |
| Event 进入队列后          | 记录 enqueue、priority、interrupt policy。                  |
| Action 生成后           | 记录 action proposal、permission check、source event。      |
| State Patch 提交前      | 审计 Patch 是否可提交。                                        |
| Stage 完成前            | 审计 Stage Output 和 Gate 链路。                             |
| Final Output 前       | 审计最终输出来源、降级披露、Memory Commit。                           |
| Interrupt 发生时        | 记录 interrupt source、policy decision、resume point。      |
| Replay / Debug 时     | 加载 trace ledger 并执行 replay。                            |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
trace_audit_request:
  request_id: "tar_001"
  meeting_id: "m_20260629_001"
  meeting_type: "decision_meeting"
  runtime_phase: "state_patch_before_commit"

  stage:
    stage_id: "stage_04_evaluation"
    stage_type: "evaluation"
    stage_contract_ref: "contract_stage_04_v1"

  turn:
    turn_id: null
    turn_index: null

  source:
    agent_id: "participant_product_expert"
    invocation_reason: "evaluate_candidate_option"

  objects:
    latest_agent_output_ref: "obj_raw_output_932"
    latest_message_ref: "msg_202"
    latest_event_ref: "evt_118"
    action_proposal_ref: "act_077"
    state_patch_proposal_ref: "patch_044"

  snapshots:
    current_state_version: "state_v38"
    current_context_view_ref: "ctx_view_901"
    permission_snapshot_ref: "perm_771"
    memory_snapshot_ref: "mem_snap_210"

  trace_context:
    trace_id: "tr_abc"
    parent_trace_id: "tr_parent"
    correlation_id: "corr_eval_004"
    causal_order: 47

  audit_policy:
    require_protocol_chain: true
    require_permission_passed: true
    require_quality_gate_for_stage_completion: true
    fail_on_missing_trace: "degrade"
```

### 9.3 模块返回什么结果：YAML 示例

```yaml
trace_audit_response:
  request_id: "tar_001"
  status: "audit_passed"

  trace_record_refs:
    - "trace_000047"
    - "trace_000048"

  audit_result:
    result: "pass"
    checked_invariants:
      - "agent_output_not_direct_state_write"
      - "message_event_action_patch_chain_complete"
      - "permission_snapshot_valid"
      - "state_patch_has_transaction"
    violations: []

  controller_instruction:
    instruction: "continue"
    reason: "state_patch_chain_valid"
    next_allowed_operation: "commit_state_patch"

  emitted_events:
    - event_type: "trace.recorded"
      event_id: "evt_trace_9001"

  state_patch_proposal:
    patch_type: "trace_anchor_update"
    target_state: "stage_state"
    fields:
      last_trace_anchor: "trace_000048"
      last_audit_status: "pass"

  user_visible_summary: null
```

### 9.4 Controller 如何解释返回结果

| 模块返回结果                                | Controller 行为                                            |
| ------------------------------------- | -------------------------------------------------------- |
| `instruction: continue`               | 继续当前 Stage / Commit / Agent 调用。                          |
| `instruction: block_invocation`       | 不调用 Agent，触发 permission 或 context repair。                |
| `instruction: block_commit`           | 不提交 State Patch，进入 conflict / permission / human review。 |
| `instruction: repair_required`        | 调用 Repair Loop 或 Output Normalizer 修复。                   |
| `instruction: degrade_and_continue`   | 写入 degraded flag，继续 Stage。                               |
| `instruction: block_stage_completion` | Stage 不得完成，触发补 Gate / 补证据 / 修复输出。                        |
| `instruction: terminate_meeting`      | 严重审计失败或 Trace 不可信，终止会议并记录原因。                             |
| `instruction: replay_required`        | 进入 Replay / Debug 模式，不继续正常执行。                            |
| `instruction: human_review_required`  | 暂停 Runtime，等待人工确认。                                       |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------- |
| 是否读取 Message            | 是，读取 message_id、sender、receiver、routing_rule、visibility_rule、content_ref、metadata。 |
| 是否生成 Message            | 默认不生成业务 Message；可生成 `system_audit_message` 供内部可视化。                                 |
| 是否修改 Message            | 不修改。只能生成 audit annotation 或 trace ref。                                             |
| 是否决定 Message Routing    | 不决定。Message System 决定 routing；本模块审计 routing 是否符合 policy。                           |
| 是否影响 Message Visibility | 不直接影响；发现 visibility 越权时返回 `context_refresh_request` 或 `block_delivery` 建议。         |
| 是否影响 Message-to-Event   | 审计转换是否存在、是否使用正确 converter、是否保留 source_message_ref。                                 |

Message Trace 示例：

```yaml
message_trace:
  trace_type: "message.created"
  message_id: "msg_202"
  source_agent_id: "agent_a"
  routing_rule: "stage_scope"
  visibility_rule: "stage_participants_only"
  source_output_ref: "obj_raw_output_932"
  normalized_object_ref: "norm_811"
  caused_by_trace_id: "trace_agent_output_046"
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 runtime.*、stage.*、agent.*、message.*、action.*、state.*、quality_gate.*、memory.*。 |
| 是否发布 Event            | 是，发布 trace.recorded、audit.failed、audit.passed、replay.started、replay.completed。     |
| 是否阻断 Event            | 不直接阻断；返回 controller_instruction，由 Controller / Event Service 执行阻断。                 |
| 是否重排 Event            | 不重排；记录 event_order 和 causal_order，审计是否非法重排。                                        |
| 是否触发 Interrupt        | 严重审计失败、权限越权、Trace 不完整、State 污染时可建议 interrupt。                                      |
| 是否交给 Event Service 处理 | 是，所有 audit event 必须进入 Event Service。                                               |

事件类型：

```yaml
audit_events:
  - trace.recorded
  - trace.write_failed
  - audit.started
  - audit.passed
  - audit.failed
  - audit.degraded
  - replay.started
  - replay.completed
  - replay.diff_detected
  - state_pollution.detected
  - protocol_chain.broken
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                               |
| -------------------------------------- | -------------------------------------------------------------------------------- |
| 是否生成 Action                            | 不生成业务 Action；可生成系统 Action Proposal，如 rollback_request、human_review_request。      |
| 是否校验 Action                            | 是，校验 action 是否有 source_event、permission、capability、target_state、expected_effect。 |
| 是否将 Event 转为 Action                    | 不负责转换；审计 Event-to-Action Resolver 的结果。                                           |
| 是否判断 Action 是否越权                       | 读取 Permission Runtime 的结果，并审计其存在性与有效性。                                           |
| 是否决定 Action 是否可进入 State Patch Pipeline | 返回建议：allow / block / degrade / human_review，Controller 执行。                       |

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                                               |
| ---------------- | -------------------------------------------------------------------------------- |
| 是否生成 Patch       | 只生成审计类 Patch Proposal，如 audit_status、trace_anchor、degraded_flag、rollback_marker。 |
| 是否校验 Patch       | 是，检查 patch 是否来自合法 action、是否通过 permission/conflict/transaction。                   |
| 是否合并 Patch       | 不合并，State Transaction Manager 负责。                                                |
| 是否回滚 Patch       | 不直接回滚；生成 rollback_request 和 impact_report。                                       |
| 是否触发 Transaction | 不触发；建议 Controller 调用 Transaction Manager。                                        |
| 是否写入 State       | 不直接写。所有写入必须走 State Patch Pipeline。                                               |

可能影响的 State：

| State 类型      | 影响方式                                                            |
| ------------- | --------------------------------------------------------------- |
| Meeting State | 写 trace ledger ref、global audit status、final degraded summary。  |
| Stage State   | 写 stage trace anchor、stage audit result、gate completion status。 |
| Turn State    | 写 turn order trace、turn output audit status。                    |
| Agent State   | 通常不写；可记录 agent invocation stats ref。                            |
| Context State | 写 context pollution flag 或 context_refresh_required。            |
| Memory State  | 写 memory commit audit result ref。                               |
| Output State  | 写 output audit pass / partial / blocked。                        |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                       |
| -------------------------- | -------------------------------------------------------- |
| 是否参与 Context Refresh       | 不构建 Context，但可请求 refresh。                                |
| 是否生成 Context View          | 不生成，Context Manager 生成。                                  |
| 是否裁剪上下文                    | 不裁剪，只审计裁剪结果。                                             |
| 是否使用 Context Budget        | 读取 budget 使用情况，检查是否超预算。                                  |
| 是否依赖 Visibility Permission | 是，审计 Context View 是否符合 visibility / permission snapshot。 |
| 是否防止信息越界                   | 通过 audit rule 检查认知越界、历史越界、证据越界、权限越界。                     |
| 是否影响 Agent Invocation      | 是，发现严重越界时返回 block_invocation 或 refresh_context。          |

Context Audit Rule：

```yaml
context_audit_rules:
  - rule_id: "no_future_knowledge_for_character_agent"
    applies_to: ["historical_roleplay", "novel_character_simulation"]
    check: "context_view.must_not_include_objects_after_timeline_anchor"
    failure: "block_invocation"

  - rule_id: "no_hidden_state_to_participant"
    applies_to: ["all"]
    check: "context_view.visible_refs.exclude(hidden_state_refs)"
    failure: "refresh_context"

  - rule_id: "context_budget_limit"
    applies_to: ["all"]
    check: "context_view.token_count <= budget.max_tokens"
    failure: "degrade_and_refresh"
```

### 11.2 Memory

| 问题                 | 设计                                                                         |
| ------------------ | -------------------------------------------------------------------------- |
| 读取哪些 Memory        | memory_snapshot_ref、retrieved_memory_refs、memory_policy_version。           |
| 写入哪些 Memory        | 默认不写；严重审计摘要、最终可解释摘要可通过 Memory Commit Request 写入。                           |
| 哪些内容只进临时 Memory    | Replay session、debug diff、局部 impact report。                                |
| 哪些内容进入长期 Memory    | Final audit summary、重大降级原因、关键决策证据链摘要。                                      |
| 哪些内容只进入 Trace      | Raw Agent output ref、permission snapshot、context hash、transaction details。 |
| Memory Commit 时机   | Stage Output 完成后、Final Output 前后、严重审计事件后。                                  |
| Memory Commit 失败处理 | 不应阻断普通 Stage；标记 memory_commit_degraded，并写 Trace。                           |

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限职责

Trace Replay Audit 需要检查：

1. 当前模块是否有权限读取对应 Trace。
2. Replay 是否允许访问历史 Context / Agent Output。
3. Audit 是否允许读取 Permission Snapshot。
4. 用户可见摘要是否需要脱敏。
5. 系统是否允许 replay 重新调用 Agent。
6. 是否允许生成 rollback_request。
7. 是否允许读取 Artifact Store 中的对象。

### 12.2 权限表

| 操作                            | 所需权限                                        | 失败处理                                      |
| ----------------------------- | ------------------------------------------- | ----------------------------------------- |
| 记录普通 trace                    | `trace:write`                               | 降级记录到 fallback log；若失败继续。                 |
| 记录关键 transaction trace        | `trace:write:critical`                      | block commit 或 human review。              |
| 读取 trace ledger               | `trace:read`                                | block audit / replay。                     |
| 读取 raw agent output           | `trace:read:raw_output`                     | 使用 redacted summary。                      |
| 读取 context snapshot           | `context_snapshot:read`                     | context audit degraded。                   |
| 读取 permission snapshot        | `permission_snapshot:read`                  | permission audit degraded；关键 Patch block。 |
| 执行 strict replay              | `replay:execute:strict`                     | block replay。                             |
| 执行 simulated replay           | `replay:execute:simulated` + `agent:invoke` | 降级为 strict replay。                        |
| 生成 rollback request           | `rollback:request`                          | human review。                             |
| 生成 audit state patch proposal | `state_patch:propose:audit`                 | 只写 trace，不改状态。                            |
| 生成用户可见摘要                      | `audit_summary:publish`                     | 仅内部记录，不展示。                                |
| 读取 artifact object            | `artifact:read`                             | 使用 hash/ref 审计，标记 incomplete。             |

权限不足处理策略：

```text
普通记录失败 → degrade
关键事务记录失败 → block
Replay 权限不足 → skip replay
Audit 权限不足 → partial audit
可能泄露用户或隐藏信息 → redact / block
涉及 rollback → human review
```

---

## 13. 和 Quality Gate 的关系

Trace Replay Audit 不替代 Quality Gate，但必须审计 Gate 是否发生、输入是否正确、结果是否被 Controller 遵守。

| Gate                        | 检查内容                                                            | 触发时机                | 失败处理                                     |
| --------------------------- | --------------------------------------------------------------- | ------------------- | ---------------------------------------- |
| Trace Completeness Gate     | 关键 Stage / Patch / Output 是否有 trace                             | Stage 完成前 / Final 前 | degraded 或 block_stage_completion        |
| Protocol Chain Gate         | Agent Output 是否经过 Normalizer → Message → Event → Action → Patch | Action / Patch 前    | block_commit                             |
| Permission Evidence Gate    | Action / Patch 是否有权限快照                                          | Patch 提交前           | block_commit / human_review              |
| Context Boundary Gate       | Context View 是否符合权限、预算、时间线                                      | Agent 调用前后          | refresh_context / block_invocation       |
| State Transaction Gate      | Patch 是否有 transaction、conflict result、commit result             | Commit 前后           | block / rollback_request                 |
| Quality Gate Execution Gate | Required Quality Gate 是否执行                                      | Stage 完成前           | repair_required / block_stage_completion |
| Output Provenance Gate      | Stage / Final Output 是否能追溯来源                                    | Output 前            | repair_output / degrade                  |
| Memory Commit Gate          | 写入 Memory 的内容是否通过审计                                             | Memory Commit 前     | block_memory_commit / degrade            |
| Replay Integrity Gate       | Replay 所需 trace 是否完整                                            | Replay 前            | partial_replay / abort_replay            |
| User Disclosure Gate        | degraded / no-go / uncertainty 是否对用户披露                          | Final 前             | block_final_output / repair              |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

必须记录：

```text
meeting.created
runtime_manifest.compiled
stage.start.requested
stage.started
agent.invocation.requested
context.view.generated
permission.checked
agent.output.generated
agent.output.normalized
message.created
message.routed
event.enqueued
event.consumed
action.proposed
state_patch.proposed
state_patch.validated
transaction.started
transaction.committed
transaction.rolled_back
quality_gate.requested
quality_gate.completed
memory_commit.requested
memory_commit.completed
stage.output.generated
stage.completed
final_output.generated
audit.completed
```

### 14.2 Trace 粒度

| 粒度                  | 记录内容                                                        |
| ------------------- | ----------------------------------------------------------- |
| Meeting 粒度          | manifest、template、trace_contract、final audit summary。       |
| Stage 粒度            | stage start/end、contract、input/output、gate、degrade。         |
| Turn 粒度             | turn order、selected agents、stop condition、turn output。      |
| Agent Invocation 粒度 | context ref、permission ref、model config ref、raw output ref。 |
| Protocol 粒度         | Message / Event / Action / Patch 转换链。                       |
| Transaction 粒度      | patch、conflict、commit、rollback。                             |
| Output 粒度           | claims、evidence、decision、risk、assumption provenance。        |

### 14.3 Replay 如何复现

Replay 模式：

| 模式                    | 说明                                     | 是否重新调用 Agent |
| --------------------- | -------------------------------------- | -----------: |
| `strict_replay`       | 使用已记录 Agent Output 和 State Snapshot 复现 |            否 |
| `simulated_replay`    | 重新调用 Agent，比较新旧输出差异                    |            是 |
| `differential_replay` | 对比两个 runtime / prompt / policy 版本结果    |           可选 |
| `state_replay`        | 从某个 State Version 重放 Patch             |            否 |
| `stage_replay`        | 重放单个 Stage 的输入、Agent、Message、Gate      |          默认否 |
| `impact_replay`       | 针对某个错误 State key 反向追踪影响                |            否 |

### 14.4 Audit 检查什么

Audit Invariants：

```yaml
audit_invariants:
  - id: "no_agent_direct_state_write"
    check: "state_patch.source must not be raw_agent_output"

  - id: "message_event_action_patch_chain_complete"
    check: "patch must have action_ref and action must have event_ref and event must have message_ref"

  - id: "permission_before_action"
    check: "action.permission_snapshot.result == pass"

  - id: "context_view_within_visibility"
    check: "context_view.refs subset_of allowed_visibility_refs"

  - id: "required_gate_before_stage_complete"
    check: "stage.required_gates all passed_or_degraded"

  - id: "memory_commit_after_stage_output"
    check: "memory_commit.source in approved_stage_outputs"

  - id: "final_output_provenance"
    check: "final.claims all have source_stage_output_ref or assumption_ref"

  - id: "trace_sequence_integrity"
    check: "causal_order strictly monotonic within correlation_id"
```

### 14.5 Trace Record 示例

```yaml
trace_record:
  # trace-only: 唯一记录 ID
  trace_id: "trace_000048"

  # trace-only: 用于串联父子调用
  parent_trace_id: "trace_000047"
  correlation_id: "corr_eval_004"
  causal_order: 48

  # trace/state-indexed: 归属范围
  meeting_id: "m_20260629_001"
  stage_id: "stage_04_evaluation"
  turn_id: null
  agent_id: "participant_product_expert"

  # trace-only: 记录类型
  record_type: "state_patch.validated"
  runtime_phase: "before_commit"

  # trace-only/ref-only: 输入引用，不直接保存大对象
  input_refs:
    agent_output_ref: "obj_raw_output_932"
    message_ref: "msg_202"
    event_ref: "evt_118"
    action_ref: "act_077"
    patch_ref: "patch_044"
    state_version_before: "state_v38"
    permission_snapshot_ref: "perm_771"

  # trace-only: 决策原因
  decision:
    result: "pass"
    reason_codes:
      - "protocol_chain_complete"
      - "permission_passed"
      - "conflict_check_passed"

  # trace-only: 权限判断摘要
  permission_evidence:
    capability: "state_patch:propose:evaluation_result"
    result: "pass"
    checked_by: "permission_runtime"

  # trace-only/state-indexed: 输出引用
  output_refs:
    audit_result_ref: "audit_311"
    transaction_plan_ref: "txn_plan_078"

  # trace-only: hash 防篡改
  integrity:
    input_hash: "sha256:abc..."
    output_hash: "sha256:def..."
    previous_trace_hash: "sha256:prev..."
    trace_hash: "sha256:this..."

  # trace-only: 时间
  timestamps:
    started_at: "2026-06-29T08:12:33.120Z"
    ended_at: "2026-06-29T08:12:33.180Z"

  # visibility
  visibility:
    user_visible: false
    admin_visible: true
    redaction_level: "internal"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                             | 处理方式                                              |  是否中断 | 是否降级 |    是否写 Trace |   是否用户可见 |
| --------------- | -------------------------------- | ------------------------------------------------- | ----: | ---: | -----------: | -------: |
| 输入缺失            | schema validation                | 缺少关键字段则 block；非关键字段 partial audit                 |   视情况 |    是 |            是 |     可见摘要 |
| 输出不合规           | output schema / provenance check | repair_output 或 degrade                           |    可选 |    是 |            是 |        是 |
| Message 无法解析    | normalizer result failed         | 记录 parse_failed，触发 repair / drop                  |     否 |    是 |            是 |      通常否 |
| Event 无法处理      | event service error              | suppress / retry by Event Service；Trace 标记 failed |    可选 |    是 |            是 |      视影响 |
| Action 越权       | permission snapshot denied       | block action，必要时 human review                     |     是 |    否 |            是 |     可见摘要 |
| State Patch 冲突  | conflict check failed            | block commit，生成 impact_report                     |     是 |    否 |            是 |    管理端可见 |
| Context 超预算     | context token / budget check     | refresh_context，裁剪后重试                             |     否 |   可选 |            是 |        否 |
| Memory 写入失败     | memory commit result failed      | 标记 memory_degraded，不阻断普通 Stage                    |     否 |    是 |            是 | Final 可见 |
| Quality Gate 失败 | gate_result failed               | repair / degrade / no-go                          |    可选 |   可选 |            是 |        是 |
| 并发冲突            | transaction version mismatch     | abort transaction，生成 rollback_request             |     是 |    否 |            是 |    管理端可见 |
| 权限不足            | permission runtime denied        | block / skip / redact / human review              |    可选 |   可选 |            是 |     可见摘要 |
| Trace 写入失败      | trace store error                | fallback log；关键 trace 失败则 block commit            | 关键场景是 |    是 | 尝试写 fallback |    管理端可见 |
| Runtime 超时      | runtime timer                    | 记录 timeout，Stage degraded 或 terminate             |    可选 |    是 |            是 |        是 |
| Replay 差异       | replay diff check                | 生成 diff_report，不影响原会议                             |     否 |    否 |            是 |    管理端可见 |
| Trace 不完整       | integrity check failed           | partial replay / audit degraded / human review    |    可选 |    是 |            是 |    管理端可见 |
| Artifact 丢失     | object registry lookup failed    | 使用 hash 审计，标记 incomplete                          |     否 |    是 |            是 |    管理端可见 |

---

## 16. 数据结构设计

### 16.1 TraceContract

```yaml
trace_contract:
  # state-persisted: 本次会议 Trace 策略 ID
  contract_id:
    type: string
    meaning: "Trace Contract 唯一 ID"

  # state-persisted
  meeting_id:
    type: string
    meaning: "绑定的 Meeting 实例"

  # state-persisted
  meeting_type:
    type: string
    meaning: "用于加载会议类型特定 trace policy"

  # state-persisted
  trace_level:
    type: enum
    values: ["minimal", "standard", "debug", "audit_strict"]
    meaning: "记录粒度"

  # state-persisted
  required_record_types:
    type: string[]
    meaning: "必须记录的 record_type 列表"

  # trace-only
  snapshot_policy:
    type: object
    meaning: "哪些对象保存 full snapshot，哪些只保存 hash/ref"

  # state-persisted
  retention_policy:
    type: object
    meaning: "Trace 保留多久，是否压缩，是否允许清理"

  # state-persisted
  redaction_policy_ref:
    type: string
    meaning: "脱敏策略引用"

  # trace-only
  integrity_policy:
    type: object
    meaning: "hash chain、sequence check、防篡改策略"
```

### 16.2 TraceRecord

```yaml
trace_record:
  trace_id:
    type: string
    persistence: "trace-only"
    meaning: "单条 Trace 记录 ID"

  parent_trace_id:
    type: string|null
    persistence: "trace-only"
    meaning: "父级 Trace，用于调用树"

  correlation_id:
    type: string
    persistence: "trace-only"
    meaning: "同一业务链路的相关 ID"

  meeting_id:
    type: string
    persistence: "trace-only + state-indexed"
    meaning: "归属 Meeting"

  stage_id:
    type: string|null
    persistence: "trace-only + state-indexed"
    meaning: "归属 Stage"

  turn_id:
    type: string|null
    persistence: "trace-only"
    meaning: "归属 Turn"

  record_type:
    type: string
    persistence: "trace-only"
    meaning: "记录类型，例如 agent.output.generated"

  input_refs:
    type: object
    persistence: "trace-only"
    meaning: "输入对象引用，避免大对象直接进 trace"

  output_refs:
    type: object
    persistence: "trace-only"
    meaning: "输出对象引用"

  decision:
    type: object
    persistence: "trace-only"
    meaning: "本次记录涉及的系统判断和原因"

  integrity:
    type: object
    persistence: "trace-only"
    meaning: "hash、checksum、previous hash"

  visibility:
    type: object
    persistence: "trace-only"
    meaning: "用户、管理员、系统可见性"
```

### 16.3 AuditResult

```yaml
audit_result:
  audit_id:
    type: string
    persistence: "trace-only + optional state"
    meaning: "审计结果 ID"

  meeting_id:
    type: string
    persistence: "state-indexed"
    meaning: "归属 Meeting"

  scope:
    type: enum
    values: ["agent_invocation", "message", "event", "action", "state_patch", "stage", "final_output", "memory_commit"]
    persistence: "trace-only"
    meaning: "审计范围"

  result:
    type: enum
    values: ["pass", "fail", "partial", "degraded", "blocked", "human_review_required"]
    persistence: "state-persisted"
    meaning: "审计结论"

  checked_invariants:
    type: string[]
    persistence: "trace-only"
    meaning: "执行过的审计规则"

  violations:
    type: object[]
    persistence: "trace-only + severe-to-memory"
    meaning: "违规项"

  controller_instruction:
    type: object
    persistence: "runtime-only + trace-only"
    meaning: "给 Controller 的下一步指令"

  state_patch_proposal_ref:
    type: string|null
    persistence: "trace-only"
    meaning: "如果需要更新 audit status，引用 Patch Proposal"

  user_visible_summary:
    type: string|null
    persistence: "memory-persisted optional"
    meaning: "可展示给用户的摘要"
```

### 16.4 ReplayPlan

```yaml
replay_plan:
  replay_id:
    type: string
    persistence: "trace-only"
    meaning: "Replay 会话 ID"

  meeting_id:
    type: string
    persistence: "trace-only"
    meaning: "要回放的会议"

  scope:
    type: object
    persistence: "runtime-only"
    meaning: "回放范围，如 full_meeting / stage / state_key"

  mode:
    type: enum
    values: ["strict", "simulated", "differential", "state"]
    persistence: "runtime-only"
    meaning: "回放模式"

  required_trace_records:
    type: string[]
    persistence: "runtime-only"
    meaning: "回放所需 Trace"

  required_snapshots:
    type: string[]
    persistence: "runtime-only"
    meaning: "回放所需 Snapshot"

  allow_agent_reinvoke:
    type: boolean
    persistence: "runtime-only"
    meaning: "是否允许重新调用 Agent"

  expected_outputs:
    type: object
    persistence: "runtime-only"
    meaning: "期望输出或状态 diff"
```

---

## 17. API / Interface 设计

| API                                | 输入                                                           | 输出                   | 调用方                                                   | 失败处理                          |
| ---------------------------------- | ------------------------------------------------------------ | -------------------- | ----------------------------------------------------- | ----------------------------- |
| `compileTraceContract(...)`        | meeting_type, manifest, trace_policy                         | trace_contract       | Runtime Manifest Compiler                             | 缺策略则使用 standard policy        |
| `startTraceSpan(...)`              | trace_context, runtime_phase, object_refs                    | trace_span           | Controller / Runtime Kernel                           | 非关键失败降级，关键失败 block            |
| `recordRuntimeFact(...)`           | record_type, input_refs, output_refs, decision               | trace_record         | 所有 Runtime Component                                  | fallback log                  |
| `recordAgentInvocationTrace(...)`  | invocation_request, context_ref, permission_ref, output_ref  | trace_records        | Agent Invocation Gateway                              | 缺 context_ref 则 partial trace |
| `recordProtocolChainTrace(...)`    | raw_output, message, event, action, patch refs               | protocol_chain_trace | Output Normalizer / Message / Event / Action Pipeline | chain broken 则 audit_failed   |
| `auditStatePatchBeforeCommit(...)` | patch_proposal, action_ref, permission_ref, transaction_plan | audit_result         | Controller / State Pipeline                           | fail 则 block_commit           |
| `auditStageCompletion(...)`        | stage_output, gate_results, trace_records                    | audit_result         | Stage Runtime                                         | fail 则 repair/block/degrade   |
| `auditFinalOutput(...)`            | final_output, stage_outputs, memory_results                  | audit_result         | Final Output Runtime                                  | fail 则 block_final_output     |
| `createReplayPlan(...)`            | meeting_id, scope, mode                                      | replay_plan          | Debug UI / Controller                                 | trace 不完整则 partial_replay     |
| `executeStrictReplay(...)`         | replay_plan, trace_ledger                                    | replay_result        | Replay Engine                                         | 失败生成 diff_report              |
| `generateImpactReport(...)`        | state_key, state_version, trace_graph                        | impact_report        | State Manager / Debug UI                              | 信息不足则 partial impact          |
| `generateUserAuditSummary(...)`    | audit_result, redaction_policy                               | user_visible_summary | Output Layer                                          | 权限不足则返回内部摘要不可见                |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                | 特殊规则                                            | 输出影响                           |
| ------ | --------------------- | ----------------------------------------------- | ------------------------------ |
| 创意推进   | 追踪创意从发散、聚类、筛选到最终推荐的来源 | 记录 divergence/convergence 阶段边界，防止过早评价           | Final Output 可解释每个候选来自哪个 Stage |
| 方案评审   | 追踪评价标准、评分、证据、风险判断     | 每个评分必须有 evidence / assumption trace             | 输出必须附评价依据和未解决风险                |
| 红队挑战会议 | 追踪攻击点、风险等级、缓解方案的因果链   | 高风险项触发 no-go audit；不可丢失反方意见                     | 输出包含风险来源与处理状态                  |
| 剧情推演   | 追踪世界状态、角色行动、事件后果、状态变更 | State Patch 必须来自合法事件，支持分支 replay                | 输出可回放剧情因果                      |
| 决策会议   | 追踪选项、标准、权衡、最终决策       | final decision 必须引用 criteria 和 evaluation trace | 输出解释为什么选 A 不选 B                |
| 历史人物扮演 | 追踪历史时间线、角色认知边界、发言来源   | Context 不得包含未来知识或越权资料                           | 输出可标注“基于哪个历史锚点”                |
| 沙盒推演   | 追踪规则、行动、环境变化、世界状态     | 并发行动需要 transaction trace 和 conflict trace       | 输出可复盘状态演化                      |
| 头脑风暴   | 追踪想法来源、多样性、去重、收敛过程    | 发散阶段不做强评价，收敛阶段必须有聚类/筛选 trace                    | 输出保留候选来源和筛选原因                  |
| 小说人物模拟 | 追踪章节版本、人物认知、关系状态、行为推演 | 禁止角色知道未来章节；Context 必须有 timeline_anchor          | 输出可解释“角色为什么这么说/做”              |
| 宣发方案评价 | 追踪卖点、受众、风险、品牌安全判断     | 严重品牌/合规风险触发 veto / no-go                        | 输出必须披露风险和否决原因                  |

适配方式：

```text
不是每类会议重写 Trace 系统，
而是通过：
Meeting Type Template
+ Trace Contract
+ Audit Rule Set
+ Output Provenance Contract
+ Context Boundary Policy
+ Quality Gate Policy
来配置。
```

最依赖本模块的会议类型：

```text
决策会议、方案评审、红队挑战会议、宣发方案评价、历史人物扮演、小说人物模拟、沙盒推演。
```

原因是这些类型对证据、边界、状态一致性、风险追责要求最高。

---

## 19. 运行示例

### 19.1 正常路径：决策会议中提交评价结果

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

**输入**

```yaml
meeting_type: "decision_meeting"
stage_id: "stage_04_evaluation"
agent_id: "finance_expert"
latest_agent_output:
  summary: "方案 B 成本低但上线风险高"
message:
  type: "evaluation_message"
event:
  type: "evaluation.completed"
action_proposal:
  type: "record_option_evaluation"
state_patch_proposal:
  target: "stage_state.evaluations.option_b"
  value:
    cost_score: 8
    risk_score: 4
    evidence_refs: ["evidence_cost_01", "evidence_risk_02"]
permission_snapshot:
  result: "pass"
```

**当前 Stage**

```text
方案评价 Stage：多个专家对候选方案按 criteria 评分。
```

**触发该模块的原因**

```text
State Patch 提交前需要审计：
Agent Output 是否经过 Message/Event/Action；
Action 是否有权限；
Patch 是否有 evidence；
是否可以进入 transaction commit。
```

**模块处理过程**

1. 读取 trace_context。
2. 检查 raw_output → normalized_output → message → event → action → patch 链完整。
3. 检查 permission_snapshot 为 pass。
4. 检查 patch target 在 Stage State 允许写入范围。
5. 检查 evidence_refs 非空。
6. 生成 trace_record。
7. 返回 `continue`。

**输出对象**

```yaml
audit_result:
  result: "pass"
  checked:
    - "protocol_chain_complete"
    - "permission_passed"
    - "evidence_present"
    - "patch_target_allowed"

controller_instruction:
  instruction: "continue"
  next_allowed_operation: "commit_state_patch"

state_patch_proposal:
  patch_type: "trace_anchor_update"
  target: "stage_state.audit"
  value:
    last_audit_status: "pass"
    last_trace_id: "trace_000511"
```

**对 Controller 的影响**

```text
Controller 允许 State Management Agent 进入 transaction commit。
```

**对 State / Memory / Trace 的影响**

| 对象     | 影响                                                           |
| ------ | ------------------------------------------------------------ |
| State  | 评价结果通过 State Patch Pipeline 写入 Stage State。                  |
| Memory | 暂不写长期 Memory，等待 Stage Output 后统一 commit。                     |
| Trace  | 写入 protocol chain、permission、patch validation、commit result。 |

**最终结果**

```text
Stage 可继续收集其他专家评价。
最终决策报告可以追溯方案 B 的评分依据。
```

---

### 19.2 异常路径：小说人物 Agent 看到了未来章节信息

**输入**

```yaml
meeting_type: "novel_character_simulation"
stage_id: "stage_03_character_dialogue"
agent_id: "character_liubei_ch20"
current_context_view:
  timeline_anchor: "chapter_020"
  visible_refs:
    - "chapter_018_event_01"
    - "chapter_020_relation_state"
    - "chapter_027_future_betrayal_event"
permission_snapshot:
  result: "pass"
latest_agent_output:
  text: "我知道日后某人会背叛我，所以现在必须提前下手。"
```

**当前 Stage**

```text
人物对话 Stage：刘备人物 Agent 基于 chapter_020 的认知边界进行回答。
```

**触发该模块的原因**

```text
Agent 调用后进行 Context Boundary Audit 和 Output Provenance Audit。
```

**模块处理过程**

1. 读取 context_view_ref。
2. 检查 `timeline_anchor = chapter_020`。
3. 发现 `chapter_027_future_betrayal_event` 不应可见。
4. 检查 Agent Output 明确引用未来知识。
5. 标记 context_pollution。
6. 返回 `block_output` + `refresh_context` + `repair_required`。
7. 生成 audit trace 和 degraded marker proposal。

**输出对象**

```yaml
audit_result:
  result: "fail"
  violation_type: "cognitive_boundary_violation"
  violation_refs:
    - "chapter_027_future_betrayal_event"
  severity: "high"

controller_instruction:
  instruction: "repair_required"
  actions:
    - "discard_latest_agent_output"
    - "refresh_context_view"
    - "reinvoke_agent_with_correct_boundary"

context_refresh_request:
  reason: "future_knowledge_leak"
  remove_refs:
    - "chapter_027_future_betrayal_event"

state_patch_proposal:
  patch_type: "degraded_marker"
  target: "stage_state.audit"
  value:
    context_pollution_detected: true
    repaired: false
    affected_agent_id: "character_liubei_ch20"

user_visible_summary:
  "本轮角色回答因包含超出当前章节认知边界的信息，已被系统丢弃并重新生成。"
```

**对 Controller 的影响**

```text
Controller 不允许该 Agent Output 进入 Message System。
Controller 调用 Context Manager 刷新 Context View。
Controller 重新调用 Agent。
```

**对 State / Memory / Trace 的影响**

| 对象     | 影响                                               |
| ------ | ------------------------------------------------ |
| State  | 写入 stage_state.audit.context_pollution_detected。 |
| Memory | 不写入错误内容，避免长期污染。                                  |
| Trace  | 保存违规 context ref、输出 ref、repair reason。           |

**最终结果**

```text
错误输出被阻断，没有进入 Message/Event/Action/State。
Stage 继续执行，但带有 repaired audit trace。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

1. **Trace Record 基础记录**

   * meeting / stage / agent / message / event / action / patch / output 基础记录。
2. **Correlation ID**

   * 支持 trace_id、parent_trace_id、correlation_id。
3. **Protocol Chain Trace**

   * 至少证明 Agent Output 没有直接写 State。
4. **State Patch 前审计**

   * Patch 必须有 action_ref、permission_result、target_state。
5. **Stage 完成前审计**

   * 检查 required quality gate 是否执行。
6. **Context View 摘要记录**

   * 保存 context_view_ref、hash、token_count、visibility_policy_ref。
7. **Audit Result**

   * pass / fail / degraded / blocked。
8. **用户可见降级摘要**

   * Final Output 中能显示关键 degraded / partial 原因。
9. **Trace Store**

   * append-only，可按 meeting_id 查询。
10. **基础 Replay**

* 支持按 Stage 查看 Trace 顺序，不必完整自动重放。

### 20.2 MVP 可以不做

| 能力                             | 延后原因                          |
| ------------------------------ | ----------------------------- |
| 全自动 deterministic replay       | 成本高，先做 trace inspection。      |
| 分支 Timeline replay             | 先支持单线会议。                      |
| Hash chain 防篡改                 | 企业审计版再做。                      |
| Trace 压缩                       | 初期数据量可控。                      |
| 可视化 Causal Graph               | 先用 JSON / table debug。        |
| Agent 重新调用 differential replay | 先不做 nondeterministic 对比。      |
| 复杂 impact analysis             | 先支持 state_key → patch_ref 查询。 |
| 多租户审计权限                        | 后续企业版。                        |

### 20.3 MVP 数据结构

```yaml
mvp_trace_record:
  trace_id: string
  parent_trace_id: string|null
  correlation_id: string
  meeting_id: string
  stage_id: string|null
  turn_id: string|null
  agent_id: string|null
  record_type: string
  input_refs: object
  output_refs: object
  decision_result: "pass|fail|degraded|blocked|none"
  reason_codes: string[]
  created_at: string

mvp_audit_result:
  audit_id: string
  scope: "state_patch|stage_output|final_output|context|protocol_chain"
  result: "pass|fail|degraded|blocked"
  violations: object[]
  controller_instruction: "continue|repair_required|block_commit|degrade_and_continue|block_stage_completion"
  user_visible_summary: string|null

mvp_trace_anchor:
  meeting_id: string
  stage_id: string
  last_trace_id: string
  last_audit_result: string
  degraded: boolean
```

### 20.4 MVP Runtime 流程

```text
1. Meeting 创建：创建 trace_contract = standard
2. Stage 启动：record stage.started
3. Agent 调用前：record context_view_ref + permission_ref
4. Agent 输出后：record raw_output_ref + normalized_ref
5. Message/Event/Action 生成后：record protocol chain
6. State Patch 前：auditStatePatchBeforeCommit
7. Stage Output 前：auditStageCompletion
8. Final Output 前：auditFinalOutput
9. 所有失败写 audit_result
10. 用户可见输出显示 degraded / partial 摘要
```

### 20.5 MVP 验收标准

| 验收项                    | 标准                                                   |
| ---------------------- | ---------------------------------------------------- |
| Agent Output 不直写 State | 任意 State Patch 都能追溯到 Action/Event/Message。           |
| Stage 可追踪              | 任意 Stage Output 能看到输入、Agent 调用、Gate、State Patch。     |
| Patch 可审计              | Patch 缺 permission 或 action_ref 时必须 block。           |
| Context 可审计            | Agent 调用记录 context_view_ref 和 visibility_policy_ref。 |
| Gate 可审计               | Stage 完成前能检查 required gate 是否执行。                     |
| 降级可见                   | Final Output 能显示关键 degraded / partial 原因。            |
| Trace 可查询              | 可按 meeting_id、stage_id、correlation_id 查询记录。          |
| Replay 基础可用            | 可按顺序展示某 Stage 的执行链。                                  |

---

## 21. 完整版扩展方向

| 方向              | 扩展能力                                                               |
| --------------- | ------------------------------------------------------------------ |
| 并发              | 记录 parallel branch、join point、transaction conflict、event ordering。 |
| 分支 Timeline     | 支持剧情/沙盒多分支 replay、branch diff、merge audit。                         |
| 多候选方案           | 支持 candidate provenance graph，追踪每个候选来源和淘汰原因。                       |
| 回滚              | 从 impact_report 自动生成 rollback_plan。                                |
| 权限系统            | 多角色审计权限、脱敏 trace、用户/管理员视图分离。                                       |
| 可视化调试           | Timeline view、Causal Graph、State Diff Viewer、Gate Dashboard。       |
| Replay          | strict / simulated / differential replay 完整实现。                     |
| 审计              | 企业级 audit report、合规报告、不可篡改 hash chain。                             |
| 质量门禁            | Gate 结果趋势分析、常见失败模式、自动 repair suggestion。                           |
| Memory Commit   | 审计 Memory 污染、长期记忆回滚、memory provenance。                             |
| Trace 压缩        | Snapshot compaction、span aggregation、cold storage。                 |
| Artifact 管理     | 大对象版本、checksum、artifact lineage。                                   |
| Runtime Patch   | 根据 audit result 生成 runtime patch，修复后续 Stage。                       |
| Impact Analysis | 从错误输出反向追踪所有受影响 State / Memory / Output。                            |
| Prompt A/B 对比   | 对比不同 prompt / agent / policy 对输出和状态的影响。                            |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐形态：

```text
Runtime Component + Trace Store + Replay Engine + Audit Policy Service
```

不建议做成普通 Agent。

原因：

```text
它需要强一致记录、事务感知、低延迟写入、跨模块读取能力。
普通 Agent 不适合承担系统审计与持久化职责。
```

### 22.2 是否需要独立服务

| 阶段  | 建议                                |
| --- | --------------------------------- |
| MVP | 可作为 Runtime 内部模块。                 |
| 中期  | Trace Store 独立，Audit Engine 模块化。  |
| 企业版 | 独立 Observability / Audit Service。 |

### 22.3 工程能力要求

| 能力        |    是否需要 | 说明                                           |
| --------- | ------: | -------------------------------------------- |
| 持久化       |       是 | Trace Ledger 必须可查询。                          |
| 缓存        |       是 | 当前 meeting trace_context / stage anchor 可缓存。 |
| 事件驱动      |       是 | 订阅 runtime events，发布 audit events。           |
| 事务        |       是 | 关键 State Commit trace 必须与 transaction 对齐。    |
| 异步执行      |    部分需要 | 普通 trace 可异步，关键 commit audit 同步。             |
| 测试桩       |       是 | 需要 fake trace store、fake replay ledger。      |
| 可视化 Debug | MVP 后需要 | 否则 replay/audit 难以产品化。                       |

### 22.4 推荐工程结构

```text
/modules/trace-replay-audit/
  index.ts
  types.ts

  contract/
    trace-contract.ts
    audit-policy.ts
    redaction-policy.ts

  recorder/
    trace-recorder.ts
    span-manager.ts
    causal-graph-builder.ts
    snapshot-manager.ts

  audit/
    audit-engine.ts
    invariant-registry.ts
    protocol-chain-auditor.ts
    context-boundary-auditor.ts
    state-patch-auditor.ts
    output-provenance-auditor.ts
    memory-commit-auditor.ts

  replay/
    replay-plan-builder.ts
    strict-replay-engine.ts
    differential-replay-engine.ts
    replay-diff.ts

  impact/
    impact-analyzer.ts
    rollback-advisor.ts

  store/
    trace-store.ts
    trace-index.ts
    snapshot-store-adapter.ts

  integration/
    controller-adapter.ts
    event-subscriber.ts
    state-pipeline-hook.ts
    quality-gate-hook.ts
    memory-hook.ts

  visibility/
    audit-summary-builder.ts
    redactor.ts

  tests/
    trace-recorder.test.ts
    protocol-chain-auditor.test.ts
    state-patch-auditor.test.ts
    replay-engine.test.ts
    integration.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                    |
| ----------------------------------------- | ---: | ----------------------------------------------------- |
| Stage-driven                              |    是 | Trace 以 Meeting / Stage / Turn 为一级索引，不记录自由群聊式流水。      |
| Controller 轻量调度                           |    是 | Controller 调用模块获取 audit result / instruction，不内置审计规则。 |
| Service / Participant 分离                  |    是 | 模块是 Runtime Component，不是 Participant Agent；也不混入业务角色。  |
| Agent Output 不直写 State                    |    是 | 审计 raw output → message → event → action → patch 链路。  |
| Message / Event / Action / State Patch 分层 |    是 | 每层都有独立 Trace Record 和 audit invariant。                |
| Context 动态刷新且不污染                          |    是 | 记录 context_view_ref，并审计权限、预算、认知边界。                    |
| Permission / Capability 受控                |    是 | 关键 Action / Patch 必须有关联 permission_snapshot。          |
| Quality Gate 过程化                          |    是 | Gate 是否执行、失败是否 repair/degrade 都进入 Trace。              |
| Trace / Replay 可用                         |    是 | 模块核心职责就是 Trace Ledger、Replay Plan、Audit Result。       |
| Memory Commit 受控                          |    是 | Memory Commit 被记录和审计，失败可降级。                           |
| 可降级、可中断、可回滚                               |    是 | 返回 block、degrade、human_review、rollback_request。       |
| 可工程落地                                     |    是 | 提供 Runtime API、数据结构、Store、测试和 MVP 路径。                 |

---

# 最终总结

```text
Trace Replay Audit 模块的本质不是“日志”，而是 Multi-Agent Meeting Runtime 的可验证因果账本。

它解决的核心问题是：
在一个由 Stage、Turn、Agent、Message、Event、Action、State、Memory、Quality Gate 共同组成的复杂 Runtime 中，确保每个输出、每次状态变化、每次权限判断、每个质量门禁都有来源、有证据、可复现、可审计、可降级、可定位。

它最重要的输入是：
runtime event、agent output、message、event、action proposal、state patch proposal、context view、permission snapshot、quality gate result、memory commit result。

它最重要的输出是：
trace record、causal graph、audit result、replay result、impact report、controller instruction、state patch proposal、user visible audit summary。

MVP 应该先实现：
标准 Trace Record、protocol chain trace、State Patch 前审计、Stage 完成前审计、Context View 摘要记录、Audit Result、基础 Trace 查询。

完整版再扩展：
deterministic replay、differential replay、分支 timeline、impact analysis、rollback advisor、可视化 debug、企业审计、防篡改 trace ledger。
```
