以下是《**290_Memory Commit Pipeline 设计**》模块设计文档，可直接作为 Multi-Agent Meeting System 的系统设计章节使用。本文严格围绕附件中给定的 Stage-driven Runtime、协议分层、State 受控写入、Context 不污染、Trace 可回放等约束展开。

---

# 290_Memory Commit Pipeline 设计

## 1. 模块一句话定义

**Memory Commit Pipeline 是 Multi-Agent Meeting Runtime 中负责将已验证、已提交、可追踪的 Runtime 事实与结构化输出，按记忆策略安全写入 Memory System 的受控提交链路。**

它解决的核心问题是：

```text
Agent / Stage / State 运行结果
不能直接沉淀为记忆，
必须经过筛选、归类、权限、质量、证据、去重、事务、Trace 后，
才能进入短期记忆、阶段记忆、会议记忆或长期记忆。
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                        | 具体后果                                                          |
| --------------------------- | ------------------------------------------------------------- |
| 流程控制问题                      | Stage 结束后哪些内容进入 Memory 不清楚，后续 Stage 可能读取错误历史。                 |
| Agent 输出不可控                 | Participant Agent 的自然语言观点可能被当成事实写入 Memory。                    |
| State 污染问题                  | 未验证的 Action、Patch、候选方案、假设被长期保存，影响后续推理。                        |
| Message / Event / Action 混乱 | Message、Event、Action、State Patch 的不同层级对象被混合存储，Replay 时无法判断来源。 |
| Context 污染问题                | 后续 Agent Context View 会注入未经证实的信息，造成认知越界、角色越界、事实污染。            |
| Trace / Replay 不可用          | 只保存摘要，不保存来源、决策原因、质量结果，无法复盘为什么某条记忆被写入。                         |
| 质量门禁缺失                      | 低质量、重复、冲突、无证据、越权内容会持续累积。                                      |
| 工程扩展困难                      | 不同会议类型各自实现记忆写入规则，导致 Memory System 与 Controller 强耦合。           |

### 2.2 它解决的核心矛盾

| 核心矛盾                    | Memory Commit Pipeline 的解决方式                    |
| ----------------------- | ----------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime   | 只接受结构化候选记忆对象，不直接消费原始自由文本。                       |
| Agent 自主性 vs 系统可控性      | Agent 可表达观点，但是否入 Memory 由 Pipeline 和 Policy 决定。 |
| 流程灵活性 vs 状态一致性          | 不同 Stage 可配置不同 Memory Commit Policy，但提交链路统一。    |
| 上下文充分性 vs 认知隔离          | 记忆写入时绑定 visibility、scope、evidence、permission。   |
| 并发执行 vs 事务安全            | Turn Mode 中支持批量候选记忆合并、去重、冲突检测后提交。               |
| 质量判断 vs Controller 轻量化  | Controller 只调度提交，不内置记忆筛选逻辑。                     |
| Trace 完整性 vs Memory 简洁性 | Memory 存可复用内容，Trace 存完整决策与审计链。                  |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

Memory Commit Pipeline 主要属于：

```text
Memory 层
State Management 层
Quality Gate 层
Trace / Audit 层
Permission / Capability 层
Context Management 层
```

它不是 Participant Agent，也不是 Meeting Controller。
它是一个 **Runtime Component + Policy Service + Transactional Commit Pipeline**。

### 3.2 与系统对象关系

| 对象                               | 关系                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Stage/Turn/State Commit 后调用它；它返回 memory_commit_result 与 controller_instruction。                  |
| Runtime Kernel                   | Runtime Kernel 提供事务、时钟、trace_context、runtime locks；Pipeline 在 Kernel 管控下执行。                                   |
| Stage Runtime                    | Stage 结束前或 Stage Output 生成后触发记忆提交；影响后续 Stage 的输入可用性。                                                          |
| Turn Runtime                     | Turn Mode 中可在每轮结束时暂存 memory_candidate，也可在 Turn 收敛后统一提交。                                                       |
| Agent Invocation Gateway         | 不直接调用 Agent，但其提交结果会影响后续 Context View，从而影响 Agent Invocation 输入。                                                |
| Agent Output Normalizer          | 间接依赖其产出的 normalized_message、claim、assumption、candidate 等结构化对象。                                                |
| Message System                   | 读取 Message 引用，不修改 Message；可根据 Message 生成 memory_candidate。                                                    |
| Event Service                    | 订阅 StageCompleted、StateCommitted、TurnClosed 等事件；可发布 MemoryCommitRequested、MemoryCommitted、MemoryCommitFailed。 |
| Action Pipeline                  | 只接受已通过 Action/State Patch Pipeline 的结果；不处理未验证 Action。                                                         |
| State Management Agent           | 依赖其提交后的 State Patch 结果；不替代 State Management Agent。                                                            |
| Memory System                    | 它是 Memory System 的写入入口；负责 commit、merge、index、reference。                                                       |
| Context Manager                  | 提交成功后触发 context_refresh_request；影响后续 Context View。                                                            |
| Quality Gate Arbiter             | 调用 Gate 检查候选记忆质量、证据、冲突、可复用性。                                                                                  |
| Trace Replay Audit               | 记录完整 commit trace；Replay 时可重放记忆提交决策。                                                                          |
| Permission Runtime               | 检查谁可以写哪类 Memory、哪些 Agent 可见、是否可长期保存。                                                                          |
| Artifact Store / Object Registry | Memory 中不直接存大对象，只存 artifact_ref、object_ref。                                                                   |

---

## 4. 模块核心职责

| 职责                     | 说明                                                             | 输入                                                             | 输出                                 | 触发时机                     | 下游影响                             |
| ---------------------- | -------------------------------------------------------------- | -------------------------------------------------------------- | ---------------------------------- | ------------------------ | -------------------------------- |
| 1. 收集候选记忆              | 从 Stage Output、Turn Output、State Commit、Message/Event 中提取可入忆对象 | committed_state_patch、stage_output、turn_output、messages、events | memory_candidate_list              | State Commit 后、Stage 完成前 | 决定哪些内容进入记忆评估                     |
| 2. 记忆对象归类              | 将候选内容分类为事实、假设、决策、问题、风险、角色状态、世界状态等                              | memory_candidate_list                                          | typed_memory_candidate_list        | Memory Commit 开始         | 影响 Memory 分层与检索                  |
| 3. 入忆资格校验              | 判断候选是否可写入 Memory                                               | candidate、policy、permission_snapshot                           | eligible / rejected / needs_review | 候选生成后                    | 阻止无效、越权、低价值内容入库                  |
| 4. Evidence 绑定         | 为每条记忆绑定来源证据和引用链                                                | candidate、claim_store、trace_context、message_refs               | candidate_with_evidence            | 质量门禁前                    | 支撑 Replay、Audit、可信 Context       |
| 5. 冲突与重复检测             | 检查是否与已有 Memory 冲突或重复                                           | candidate、memory_snapshot                                      | merge_plan / conflict_result       | Commit 前                 | 防止 Memory 膨胀和污染                  |
| 6. Memory Patch 生成     | 将候选转化为 Memory Patch Proposal                                   | validated_candidate                                            | memory_patch_proposal              | 通过 Gate 后                | 进入事务提交                           |
| 7. 事务提交                | 在 Memory Store 中原子写入、更新索引、生成引用                                 | memory_patch_proposal、transaction_context                      | memory_commit_result               | Commit 阶段                | 更新 Memory State 与索引              |
| 8. 触发 Context Refresh  | 提交后通知 Context Manager 重新计算可见上下文                                | memory_commit_result                                           | context_refresh_request            | Commit 成功后               | 影响后续 Agent 输入                    |
| 9. 写入 Trace            | 记录候选、校验、拒绝、合并、提交、降级原因                                          | all intermediate objects                                       | trace_record                       | 全流程                      | 支撑 Replay / Audit                |
| 10. 返回 Controller 指令   | 告诉 Controller 是否继续、降级、暂停、人工审查或终止                               | commit_result、gate_result                                      | controller_instruction             | Pipeline 结束              | 影响 Stage 是否完成、跳转或降级              |
| 11. 处理失败与降级            | 对写入失败、冲突、权限不足、Gate 失败做策略化处理                                    | error、policy                                                   | degraded_result / no_go / skip     | 任意步骤失败                   | 保证 Runtime 不被记忆系统拖垮              |
| 12. 更新 Memory State 引用 | 不直接写业务 State，只更新 memory_ref、index_ref、commit_id                | memory_commit_result                                           | memory_state_patch_proposal        | Commit 成功后               | 让 Meeting/Stage State 可引用 Memory |

---

## 5. 模块不负责什么

| 不负责事项                   | 应交给谁                                          | 原因                                |
| ----------------------- | --------------------------------------------- | --------------------------------- |
| 不负责调用 Participant Agent | Agent Invocation Gateway                      | 避免 Memory 层参与发言调度。                |
| 不负责解析原始 Agent 输出        | Agent Output Normalizer                       | 原始输出必须先协议化。                       |
| 不负责 Message Routing     | Message System                                | Memory Commit 只读取 Message，不决定路由。  |
| 不负责 Event 主调度           | Event Service                                 | Pipeline 只订阅和发布相关事件。              |
| 不负责 Action 合法性主校验       | Action Pipeline / Permission Runtime          | Memory Commit 不应越权解释 Action。      |
| 不负责业务 State 写入          | State Patch Pipeline / State Management Agent | State 只能通过受控 State Pipeline 修改。   |
| 不负责生成 Final Output      | Stage Output / Final Output 模块                | Memory 可支持 Final Output，但不替代输出生成。 |
| 不负责所有质量判断               | Quality Gate Arbiter                          | Pipeline 调用 Gate，不内置全部评审逻辑。       |
| 不负责长期知识库召回策略            | Context Manager / Memory Retrieval            | Commit 负责写，Retrieval 负责读。         |
| 不负责复杂人工审核 UI            | Human Review / Audit Console                  | MVP 可输出 needs_review，但不实现 UI。     |

---

## 6. 核心概念与数据对象

| 概念                        | 定义          | 作用                                                     | 生命周期                | 是否入 State      | 是否入 Memory | 是否进入 Trace | 是否用户可见   |
| ------------------------- | ----------- | ------------------------------------------------------ | ------------------- | -------------- | ---------- | ---------- | -------- |
| Memory Commit Request     | 一次记忆提交请求    | Pipeline 入口对象                                          | runtime-only        | 否              | 否          | 是          | 否        |
| Memory Candidate          | 候选记忆对象      | 表示“可能值得入忆”的内容                                          | 短期                  | 否              | 否，除非通过     | 是          | 否        |
| Memory Candidate Source   | 候选来源        | 指向 Message/Event/Stage Output/State Patch              | 持久引用                | 可存 ref         | 可存 ref     | 是          | 否        |
| Memory Type               | 记忆类型        | fact、claim、decision、risk、issue、assumption、role_state 等 | 长期配置                | 否              | 是          | 是          | 部分可见     |
| Memory Scope              | 记忆作用域       | meeting / stage / turn / agent / role / global         | 与记忆同寿命              | 是，存 ref        | 是          | 是          | 否        |
| Memory Visibility         | 谁能读这条记忆     | 防止认知越界                                                 | 与记忆同寿命              | 可存 ref         | 是          | 是          | 否        |
| Evidence Binding          | 证据绑定        | 说明记忆来自哪里、可信度如何                                         | 与记忆同寿命              | 可存 ref         | 是          | 是          | 部分可见     |
| Memory Quality Result     | 质量门禁结果      | 判断是否可入忆                                                | runtime + trace     | 否              | 可选摘要       | 是          | 通常否      |
| Memory Conflict Result    | 与旧记忆的冲突检测结果 | 决定 merge、supersede、fork、reject                         | runtime + trace     | 否              | 可选         | 是          | 否        |
| Memory Patch Proposal     | 记忆写入补丁      | Memory Store 的结构化写入请求                                  | runtime-only        | 否              | 否          | 是          | 否        |
| Memory Commit Transaction | 记忆提交事务      | 保证原子性                                                  | 提交期间                | 否              | 否          | 是          | 否        |
| Memory Commit Result      | 提交结果        | 返回 Controller 和 Trace                                  | 持久引用                | 是，存 commit_ref | 可选         | 是          | 部分可见     |
| Memory Index Entry        | 检索索引        | 支持 Context Refresh 和 Memory Retrieval                  | 长期                  | 可存 ref         | 是          | 是          | 否        |
| Memory Rejection Record   | 被拒绝入忆的记录    | 防止静默丢失                                                 | trace-only          | 否              | 否          | 是          | 否        |
| Context Refresh Request   | 请求刷新上下文     | 通知 Context Manager                                     | 短期                  | 否              | 否          | 是          | 否        |
| Memory Degradation Flag   | 记忆提交降级标记    | 标识 Stage / Meeting 后续使用受限记忆                            | 与 Stage/Meeting 同寿命 | 是              | 可选         | 是          | 是，最终输出可见 |

---

## 7. 输入与输出设计

### 7.1 输入

Memory Commit Pipeline 接收的输入分为五类。

#### A. Runtime 定位输入

```yaml
runtime_identity:
  meeting_id: "meeting_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_03"
  turn_id: "turn_02"
  agent_id: "agent_product_manager"
  invocation_reason: "stage_completed"
```

#### B. 当前状态输入

```yaml
runtime_state_input:
  current_state:
    meeting_state_ref: "state.meeting.v12"
    stage_state_ref: "state.stage.stage_03.v4"
    turn_state_ref: "state.turn.turn_02.v2"
    memory_state_ref: "state.memory.v9"

  current_context_view:
    context_view_id: "ctx.stage_03.turn_02.pm"
    visible_memory_refs:
      - "mem.stage_02.decision.001"
```

#### C. 最新协议对象输入

```yaml
latest_runtime_objects:
  latest_agent_output_ref: "agent_output.abc"
  latest_message_ref: "msg.456"
  latest_event_ref: "event.state_committed.789"
  action_proposal_ref: "action.select_candidate.002"
  state_patch_proposal_ref: "patch.output_state.003"
```

#### D. 权限与质量输入

```yaml
control_snapshots:
  permission_snapshot_ref: "perm.stage_03.v1"
  memory_snapshot_ref: "memory.snapshot.before_commit.001"
  quality_policy_ref: "quality.memory_commit.default"
  memory_policy_ref: "memory.policy.decision_meeting"
```

#### E. Trace 输入

```yaml
trace_context:
  trace_id: "trace.meeting_001.stage_03.commit_01"
  parent_trace_id: "trace.stage_03.state_commit"
  replay_mode: false
  audit_mode: false
```

### 7.2 输出

| 输出对象                    | 说明                                                                  |
| ----------------------- | ------------------------------------------------------------------- |
| controller_instruction  | 告诉 Controller 继续、降级、暂停、跳过、人工审查或终止。                                  |
| runtime_decision        | 本次 Memory Commit 的核心决策，例如 committed / skipped / degraded / blocked。 |
| normalized_object       | 规范化后的候选记忆对象。                                                        |
| message                 | 通常不生成业务 Message；可生成 system_message，例如 MemoryCommitDegraded。         |
| event                   | 发布 MemoryCommitRequested、MemoryCommitted、MemoryCommitFailed 等事件。    |
| action_proposal         | 一般不生成业务 Action；可生成 MemoryMaintenanceActionProposal。                 |
| state_patch_proposal    | 只生成 Memory State 引用类 Patch，不直接修改业务 State。                           |
| context_refresh_request | 提交成功或降级后请求 Context Manager 刷新。                                      |
| quality_gate_request    | 请求 Quality Gate Arbiter 校验候选记忆。                                     |
| memory_commit_request   | 内部提交请求或批量提交请求。                                                      |
| trace_record            | 完整记录输入、决策、失败、降级、提交结果。                                               |
| audit_result            | Replay / Audit 模式下返回审计结果。                                           |
| user_visible_summary    | 仅在降级、失败或最终输出需要说明时生成简短摘要。                                            |

---

## 8. Runtime 执行流程

### 8.1 完整流程

#### Step 1：Controller / Runtime Kernel 发起 Memory Commit

| 项          | 内容                                                                  |
| ---------- | ------------------------------------------------------------------- |
| 输入         | stage_id、state_commit_result、stage_output、turn_output、trace_context |
| 处理         | 构造 MemoryCommitRequest                                              |
| 输出         | memory_commit_request                                               |
| 失败处理       | 输入缺失则返回 `skip_with_trace` 或 `block_stage_completion`                |
| 是否影响 Stage | 是，Stage 完成前通常需要至少执行一次                                               |

#### Step 2：收集候选记忆

| 项    | 内容                                                                |
| ---- | ----------------------------------------------------------------- |
| 输入   | Stage Output、Turn Output、committed State Patch、Message/Event refs |
| 处理   | 根据 Memory Policy 提取候选                                             |
| 输出   | memory_candidate_list                                             |
| 失败处理 | 无候选则记录 `no_memory_candidate`，不阻断 Stage                            |

#### Step 3：候选归类与结构化

| 项    | 内容                                                                               |
| ---- | -------------------------------------------------------------------------------- |
| 输入   | memory_candidate_list                                                            |
| 处理   | 分类为 fact / claim / decision / assumption / risk / issue / candidate / role_state |
| 输出   | typed_memory_candidate_list                                                      |
| 失败处理 | 不可解析候选进入 rejection trace                                                         |

#### Step 4：权限与可见性检查

| 项    | 内容                                            |
| ---- | --------------------------------------------- |
| 输入   | candidate、permission_snapshot、visibility_rule |
| 处理   | 判断可写 Memory 类型、可见范围、是否允许长期保存                  |
| 输出   | permission_result                             |
| 失败处理 | block / skip / degrade / human_review         |

#### Step 5：Evidence 绑定

| 项    | 内容                                                            |
| ---- | ------------------------------------------------------------- |
| 输入   | candidate、message_ref、event_ref、state_patch_ref、trace_context |
| 处理   | 绑定证据链和来源                                                      |
| 输出   | candidate_with_evidence                                       |
| 失败处理 | 无证据的 claim 降级为 assumption 或 rejected                          |

#### Step 6：Quality Gate 检查

| 项    | 内容                                       |
| ---- | ---------------------------------------- |
| 输入   | candidate_with_evidence、quality_policy   |
| 处理   | 检查结构完整性、可信度、可复用性、冲突风险                    |
| 输出   | quality_gate_result                      |
| 失败处理 | repair / degrade / reject / human_review |

#### Step 7：冲突、重复与合并计划

| 项    | 内容                                |
| ---- | --------------------------------- |
| 输入   | candidate、memory_snapshot         |
| 处理   | 检查重复、冲突、过期、可替代关系                  |
| 输出   | merge_plan                        |
| 失败处理 | 冲突无法解决则标记 degraded 或 needs_review |

#### Step 8：生成 Memory Patch Proposal

| 项    | 内容                                    |
| ---- | ------------------------------------- |
| 输入   | validated_candidate、merge_plan        |
| 处理   | 生成 add/update/supersede/link/index 操作 |
| 输出   | memory_patch_proposal                 |
| 失败处理 | patch 不合规则 reject                     |

#### Step 9：事务提交

| 项    | 内容                                           |
| ---- | -------------------------------------------- |
| 输入   | memory_patch_proposal、transaction_context    |
| 处理   | 写入 Memory Store、更新 Memory Index、生成 commit_id |
| 输出   | memory_commit_result                         |
| 失败处理 | rollback；可 degrade，不一定中断 Stage               |

#### Step 10：生成 Memory State Patch

| 项    | 内容                              |
| ---- | ------------------------------- |
| 输入   | memory_commit_result            |
| 处理   | 生成 Memory State 引用更新，不写业务 State |
| 输出   | memory_state_patch_proposal     |
| 失败处理 | 状态引用更新失败时 trace + degrade       |

#### Step 11：触发 Context Refresh

| 项    | 内容                                     |
| ---- | -------------------------------------- |
| 输入   | committed_memory_refs、visibility_scope |
| 处理   | 请求 Context Manager 更新后续 Context View   |
| 输出   | context_refresh_request                |
| 失败处理 | 后续 Stage 标记 context_may_be_stale       |

#### Step 12：写 Trace 并返回 Controller

| 项    | 内容                                     |
| ---- | -------------------------------------- |
| 输入   | 全流程对象                                  |
| 处理   | 写入 Trace Record                        |
| 输出   | controller_instruction                 |
| 失败处理 | Trace 失败属于严重异常，可降级或终止，按 Runtime Policy |

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Build MemoryCommitRequest
→ Collect Memory Candidates
→ Classify / Normalize
→ Permission Check
→ Evidence Binding
→ Quality Gate
→ Conflict / Dedup / Merge Plan
→ Build Memory Patch Proposal
→ Transaction Commit / Rollback
→ Update Memory State Refs
→ Emit Memory Events
→ Request Context Refresh
→ Write Trace
→ Return Controller Instruction
```

### 8.3 同步、异步与并发

| 场景             | 执行方式                      |
| -------------- | ------------------------- |
| Stage 完成前关键记忆  | 同步执行，影响 Stage 是否完成。       |
| Turn 中间轮次临时记忆  | 可异步暂存，但不进入长期 Memory。      |
| 大量候选批量去重       | 可异步，但需在 Final Output 前完成。 |
| Replay / Audit | 同步执行，确保结果可复现。             |
| 长期记忆压缩         | 异步后台任务，不阻断 Stage。         |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 调用时机                 | 是否调用  | 说明                                     |
| -------------------- | ----- | -------------------------------------- |
| Meeting 创建时          | 可选    | 初始化 Memory Policy、Memory Scope。        |
| Runtime Manifest 编译时 | 可选    | 编译会议类型对应的 Memory Commit Policy。        |
| Stage 启动前            | 通常不提交 | 可读取上一 Stage 的 Memory Commit 状态。        |
| Agent 调用前            | 不调用提交 | 由 Context Manager 读取已提交 Memory。        |
| Agent 输出后            | 可选    | 仅对高价值事件做临时候选收集，不直接 commit。             |
| Message 生成后          | 可选    | 可生成 memory_candidate，不提交长期记忆。          |
| Event 进入队列后          | 是     | 订阅 StateCommitted、StageCompleted 等事件。  |
| Action 生成后           | 通常不调用 | 等 Action 通过 State Patch Pipeline 后再处理。 |
| State Patch 提交前      | 不应调用  | Memory Commit 依赖已提交 State。             |
| State Patch 提交后      | 是     | 主要触发点之一。                               |
| Stage 完成前            | 是     | 写入 Stage Output、决策、风险、问题等。             |
| Final Output 前       | 是     | 确保最终结论的关键记忆已提交。                        |
| Interrupt 发生时        | 是     | 保存中断原因、未完成状态、待恢复点。                     |
| Replay / Debug 时     | 是     | 重放和审计 commit 决策。                       |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
memory_commit_request:
  request_id: "mem_commit_req_001"
  reason: "stage_completed"
  meeting_id: "meeting_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_03"
  turn_id: null

  committed_state_refs:
    - "state_patch_commit.stage_03.output.001"

  source_refs:
    stage_output_ref: "stage_output.stage_03.v1"
    turn_output_refs: []
    message_refs:
      - "msg.agent_pm.001"
      - "msg.agent_legal.002"
    event_refs:
      - "event.stage_completed.stage_03"

  policy_refs:
    memory_policy_ref: "memory_policy.decision_meeting.v1"
    quality_policy_ref: "quality_policy.memory_commit.v1"
    visibility_policy_ref: "visibility_policy.stage_03.v1"

  snapshots:
    permission_snapshot_ref: "perm.meeting_001.stage_03.v2"
    memory_snapshot_ref: "memory.snapshot.before_stage_03_commit"
    state_snapshot_ref: "state.snapshot.after_stage_03"

  trace_context:
    trace_id: "trace.mem_commit.stage_03.001"
    parent_trace_id: "trace.state_commit.stage_03.001"
    replay_mode: false
```

### 9.3 它返回什么结果：YAML 示例

```yaml
memory_commit_result:
  request_id: "mem_commit_req_001"
  status: "committed_with_warnings"

  committed_memory_refs:
    - "mem.decision.stage_03.001"
    - "mem.risk.stage_03.002"
    - "mem.assumption.stage_03.003"

  rejected_candidates:
    - candidate_id: "cand.004"
      reason: "insufficient_evidence"
      handling: "trace_only"

  degraded_flags:
    - code: "memory_candidate_without_strong_evidence"
      scope: "stage_03"
      user_visible: true

  emitted_events:
    - "event.memory_committed.stage_03"
    - "event.context_refresh_requested.stage_03"

  state_patch_proposals:
    - "patch.memory_state.refs.stage_03.001"

  context_refresh_request_ref: "ctx_refresh.stage_03.001"
  trace_record_ref: "trace.mem_commit.stage_03.001"

  controller_instruction:
    action: "continue"
    stage_completion_allowed: true
    final_output_warning_required: true
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                      | Controller 行为                                        |
| --------------------------- | ---------------------------------------------------- |
| `committed`                 | 继续 Stage 完成流程，允许进入下一 Stage。                          |
| `committed_with_warnings`   | 继续执行，但在 Stage Output / Final Output 中携带 degraded 标记。 |
| `skipped_no_candidate`      | 不阻断流程，记录 Trace。                                      |
| `partial_committed`         | 允许继续，但后续 Context Refresh 标记部分可用。                     |
| `blocked_permission_denied` | 阻断当前提交；按策略暂停、人工审查或降级。                                |
| `blocked_quality_no_go`     | 阻止 Stage 完成或要求 Repair Loop。                          |
| `failed_rollback_done`      | 若不是关键 Stage，可降级继续；关键 Stage 可终止。                      |
| `trace_write_failed`        | 严重异常；根据 Runtime Policy 降级或终止。                        |
| `needs_human_review`        | Controller 暂停或进入 Human Review Stage。                 |
| `context_refresh_required`  | Controller 调用 Context Manager 或登记刷新事件。               |

---

## 10. 和 Message / Event / Action / State 的关系

## 10.1 和 Message 的关系

| 问题                      | 设计                                                       |
| ----------------------- | -------------------------------------------------------- |
| 是否读取 Message            | 是，读取已规范化 Message 的引用、类型、发送者、可见性、claim、candidate。         |
| 是否生成 Message            | 一般不生成业务 Message；可生成 system_message，如 MemoryCommitFailed。 |
| 是否修改 Message            | 不修改。Message 是历史事实对象，不可变。                                 |
| 是否决定 Message Routing    | 不决定。Routing 属于 Message System。                           |
| 是否影响 Message Visibility | 不直接修改，但会将 Memory Visibility 与 Message Visibility 关联。     |
| 是否影响 Message-to-Event   | 不直接转换；它只消费 Event Service 已生成的 Event。                     |

Memory Commit Pipeline 不允许：

```text
raw_agent_text → memory
```

只允许：

```text
message_ref / event_ref / stage_output_ref / committed_state_ref
→ memory_candidate
→ memory_commit
```

---

## 10.2 和 Event 的关系

| 问题                    | 设计                                                                                 |
| --------------------- | ---------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 StateCommitted、StageOutputCreated、TurnClosed、StageCompleted、InterruptRaised。  |
| 是否发布 Event            | 是，发布 MemoryCommitRequested、MemoryCommitted、MemoryCommitSkipped、MemoryCommitFailed。 |
| 是否阻断 Event            | 不阻断 Event Service，但可返回 Controller 指令阻止 Stage 完成。                                   |
| 是否重排 Event            | 不重排；事件顺序由 Event Service / Runtime Kernel 管理。                                       |
| 是否触发 Interrupt        | 可在严重冲突、权限违规、Trace 不可写时请求 Interrupt。                                                |
| 是否交给 Event Service 处理 | 是，所有事件发布均通过 Event Service。                                                         |

典型事件：

```yaml
event:
  type: "MemoryCommitted"
  meeting_id: "meeting_001"
  stage_id: "stage_03"
  memory_commit_id: "mem_commit.stage_03.001"
  committed_memory_refs:
    - "mem.decision.stage_03.001"
  trace_ref: "trace.mem_commit.stage_03.001"
```

---

## 10.3 和 Action 的关系

| 问题                                     | 设计                                                    |
| -------------------------------------- | ----------------------------------------------------- |
| 是否生成 Action                            | 通常不生成业务 Action；可生成 MemoryMaintenanceActionProposal。   |
| 是否校验 Action                            | 不负责主校验，只读取已校验 Action 的结果。                             |
| 是否将 Event 转为 Action                    | 不负责，这属于 Event-to-Action Pipeline。                     |
| 是否判断 Action 越权                         | Memory 写入权限由 Permission Runtime 检查；业务 Action 越权不由它判断。 |
| 是否决定 Action 是否可进入 State Patch Pipeline | 不决定。它只在 State Commit 后运行。                             |

---

## 10.4 和 State Patch 的关系

| 问题                 | 设计                                                      |
| ------------------ | ------------------------------------------------------- |
| 是否生成 Patch         | 是，但仅生成 Memory State 引用类 Patch。                          |
| 是否校验 Patch         | 校验 Memory Patch Proposal 与 Memory State Patch Proposal。 |
| 是否合并 Patch         | 合并 Memory Patch，不合并业务 State Patch。                      |
| 是否回滚 Patch         | 支持 Memory Transaction Rollback。                         |
| 是否触发 Transaction   | 是，Memory 写入必须事务化。                                       |
| 是否写入 Meeting State | 不直接写业务字段，只可更新 memory_commit_refs。                       |
| 是否写入 Stage State   | 可写 stage_memory_refs。                                   |
| 是否写入 Turn State    | 可写 turn_memory_refs 或 temporary_memory_refs。            |
| 是否写入 Agent State   | 可写 agent_memory_refs，但需权限。                              |
| 是否写入 Context State | 不直接写 Context View，只发 context_refresh_request。           |
| 是否写入 Memory State  | 是，更新 memory indexes、commit refs、visibility refs。        |

---

## 11. 和 Context / Memory 的关系

## 11.1 Context

| 问题                         | 设计                                                      |
| -------------------------- | ------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，提交成功后触发 Context Refresh Request。                      |
| 是否生成 Context View          | 不生成，Context View 由 Context Manager 生成。                  |
| 是否裁剪上下文                    | 不裁剪，但写入 memory_visibility、scope、tags 供裁剪使用。             |
| 是否使用 Context Budget        | 写入时可标注 priority、summary、compression_hint，帮助预算管理。        |
| 是否依赖 Visibility Permission | 是，Memory Visibility 必须来自 Permission Runtime。            |
| 是否防止信息越界                   | 是，通过 scope、visibility、agent_access、evidence_level 防止越界。 |
| 是否影响 Agent Invocation      | 间接影响；后续 Agent Context View 会读取已提交 Memory。               |

### Context 防污染原则

```text
未验证候选记忆
→ 不进入 Context View

被拒绝候选
→ 只进入 Trace，不进入 Context

低证据 claim
→ 可降级为 assumption，必须带 evidence_level

角色私有认知
→ 只对对应 Agent / Role 可见
```

---

## 11.2 Memory

### 读取哪些 Memory

| Memory 类型        | 用途                 |
| ---------------- | ------------------ |
| meeting_memory   | 检查全局决策、目标、约束、历史输出。 |
| stage_memory     | 检查当前 Stage 是否重复提交。 |
| turn_memory      | Turn Mode 中做轮次内聚合。 |
| agent_memory     | 检查角色认知、偏好、立场变化。    |
| long_term_memory | 可选，用于跨会议复用。        |
| conflict_index   | 检查冲突与过期。           |
| evidence_index   | 检查证据引用是否存在。        |

### 写入哪些 Memory

| 写入目标             | 内容                                          |
| ---------------- | ------------------------------------------- |
| temporary_memory | 中间候选、Turn 内暂存、未收敛观点。                        |
| stage_memory     | Stage Output、Stage 决策、Stage 风险、Stage issue。 |
| meeting_memory   | 会议级目标变化、最终决策、关键结论。                          |
| agent_memory     | 角色状态、认知变化、承诺、偏好，但需权限。                       |
| output_memory    | Stage Output / Final Output 的结构化索引。         |
| long_term_memory | 仅对明确允许跨会议复用的稳定事实、用户偏好、系统配置写入。               |

### 不进入 Memory 的内容

| 内容           | 处理                                      |
| ------------ | --------------------------------------- |
| 非法 Action    | 丢弃并 Trace。                              |
| 未通过 Gate 的候选 | Trace-only。                             |
| 原始 Agent 长文本 | 存 artifact_ref 或 trace_ref，不直接入 Memory。 |
| 工具调用临时日志     | Trace-only。                             |
| 低可信推测        | 降级为 assumption 或不入 Memory。              |
| 越权信息         | 不入 Memory，可触发 Audit。                    |

### Memory Commit 时机

```text
Turn End            → 可提交 temporary / turn_memory
Stage Output Created → 提交 stage_memory
State Committed      → 提交 state-derived memory
Stage Completed      → 提交 stage summary / decision / issue / risk
Final Output Before  → 提交 final memory
Interrupt Raised     → 提交 recovery memory
```

### Memory Commit 失败是否降级

| Memory 类型        | 失败处理                       |
| ---------------- | -------------------------- |
| temporary_memory | 可跳过，不降级。                   |
| stage_memory     | 标记 Stage degraded。         |
| meeting_memory   | 关键会议可阻断；非关键可降级。            |
| final_memory     | 通常阻断 Final Output 或要求降级说明。 |
| long_term_memory | 不阻断当前会议，只记录 warning。       |

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

Memory Commit Pipeline 需要检查：

```text
谁产生了这条内容
谁请求写入
写入哪类 Memory
谁可以读取
是否允许跨 Stage / 跨 Meeting
是否允许长期保存
是否包含私有或角色限定信息
是否来自有权限的 Service Agent / Runtime Component
```

### 12.2 权限表

| 操作                      | 所需权限                        | 失败处理                              |
| ----------------------- | --------------------------- | --------------------------------- |
| 写入 temporary_memory     | `memory:write:temporary`    | skip + trace                      |
| 写入 stage_memory         | `memory:write:stage`        | degrade 或 block                   |
| 写入 meeting_memory       | `memory:write:meeting`      | block / human_review              |
| 写入 agent_memory         | `memory:write:agent_scope`  | block + audit                     |
| 写入 long_term_memory     | `memory:write:long_term`    | human_review 或 skip               |
| 读取 memory_snapshot      | `memory:read:snapshot`      | block pipeline                    |
| 读取 private_agent_memory | `memory:read:agent_private` | block + audit                     |
| 更新 memory_index         | `memory:index:update`       | rollback                          |
| 设置 visibility           | `memory:visibility:set`     | block                             |
| 提交 degraded memory      | `memory:write:degraded`     | 标记 degraded                       |
| 删除 / supersede memory   | `memory:supersede`          | human_review                      |
| 触发 Context Refresh      | `context:refresh:request`   | commit 成功但 context_stale          |
| 写 Trace                 | `trace:write`               | 按 Runtime Policy 处理，严重时 terminate |

### 12.3 Capability 检查

| Capability         | 检查对象                                                                      |
| ------------------ | ------------------------------------------------------------------------- |
| Agent Capability   | 当前候选是否来自允许影响 Memory 的 Agent 输出类型。                                         |
| Service Capability | 是否允许 Memory Commit Pipeline 调用 Quality Gate、Permission Runtime、Trace。     |
| Runtime Capability | 当前 Meeting Type 是否启用 long-term memory、agent private memory、branch memory。 |
| Store Capability   | Memory Store 是否支持 transaction、rollback、index、visibility。                  |

---

## 13. 和 Quality Gate 的关系

### 13.1 Gate 目标

Memory Commit Pipeline 必须使用过程化 Quality Gate，避免“垃圾进记忆”。

### 13.2 Gate 表

| Gate                | 检查内容                    | 触发时机           | 失败处理                             |
| ------------------- | ----------------------- | -------------- | -------------------------------- |
| Schema Gate         | Memory Candidate 是否结构完整 | 候选归类后          | reject + trace                   |
| Source Gate         | 是否有合法来源引用               | Evidence 绑定前   | degrade 为 assumption 或 reject    |
| Evidence Gate       | claim / decision 是否有证据  | Evidence 绑定后   | reject / human_review            |
| Permission Gate     | 是否可写入目标 Memory          | Commit 前       | block                            |
| Visibility Gate     | 读权限是否正确                 | Commit 前       | block / repair                   |
| Conflict Gate       | 是否与已有 Memory 冲突         | Merge Plan 前   | merge / supersede / needs_review |
| Dedup Gate          | 是否重复提交                  | Commit 前       | link existing / skip             |
| Value Gate          | 是否值得入忆                  | Commit 前       | skip + trace                     |
| Context Safety Gate | 是否会污染后续 Context         | Commit 前       | degrade / restrict visibility    |
| Final Memory Gate   | Final Output 相关记忆是否完整   | Final Output 前 | block / degraded final           |
| Traceability Gate   | 是否能被 Replay             | Commit 前       | block 或 trace degraded           |
| Compression Gate    | 是否需要摘要化                 | 大内容提交前         | artifact_ref + summary           |

### 13.3 Gate 失败后的动作

| 失败类型      | 动作                                                                |
| --------- | ----------------------------------------------------------------- |
| 可修复结构错误   | Repair Loop，由 Normalizer 或 Memory Candidate Builder 修复。           |
| 低证据       | 降级为 assumption。                                                   |
| 权限不足      | block，不允许修复绕过权限。                                                  |
| 冲突        | 生成 conflict_result，交 Policy 决定 supersede / branch / human_review。 |
| 重复        | 不重复写入，建立 link。                                                    |
| Trace 不可用 | 严重异常，按 Runtime Policy 可能阻断。                                       |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 内容                              | 粒度              |
| ------------------------------------- | --------------- |
| Memory Commit Request                 | 每次提交一次          |
| Candidate Collection                  | 每个候选对象          |
| Candidate Rejection                   | 每个被拒绝候选         |
| Permission Decision                   | 每个候选或批量         |
| Evidence Binding                      | 每个候选            |
| Quality Gate Result                   | 每个 Gate         |
| Conflict / Dedup Result               | 每个候选            |
| Merge Plan                            | 每次提交            |
| Transaction Start / Commit / Rollback | 每次事务            |
| Memory Store Writes                   | 每个 Memory Patch |
| Context Refresh Request               | 每次提交后           |
| Controller Instruction                | 每次返回            |
| Degradation Reason                    | 每个降级标记          |

### 14.2 Replay 时如何复现

Replay 必须依赖：

```text
same MemoryCommitRequest
same source_refs
same policy_refs
same permission_snapshot
same memory_snapshot
same quality_gate_version
same deterministic merge rule
same trace_context
```

Replay 不应重新读取当前 Memory Store 的最新状态，而应读取当时的 snapshot。

### 14.3 Audit 时检查什么

| Audit 项    | 检查内容                                |
| ---------- | ----------------------------------- |
| 来源合法性      | 每条 Memory 是否有合法 source_ref。         |
| 权限正确性      | 是否有越权写入、越权可见。                       |
| 证据完整性      | Claim / Decision 是否有 evidence。      |
| 冲突处理       | 冲突是否被记录并按策略解决。                      |
| 降级透明度      | degraded 是否进入 Stage / Final Output。 |
| Replay 一致性 | 重放结果是否与原 commit_result 一致。          |
| Memory 污染  | 是否存在 raw agent output 直接入库。         |
| Context 影响 | 是否触发了必要的 Context Refresh。           |

### 14.4 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace.mem_commit.stage_03.001"
  module_name: "MemoryCommitPipeline"
  meeting_id: "meeting_001"
  stage_id: "stage_03"
  turn_id: null

  trigger:
    event_ref: "event.stage_completed.stage_03"
    reason: "stage_completed"

  input_refs:
    stage_output_ref: "stage_output.stage_03.v1"
    state_commit_refs:
      - "state_patch_commit.stage_03.output.001"
    message_refs:
      - "msg.agent_pm.001"
      - "msg.agent_legal.002"
    memory_snapshot_ref: "memory.snapshot.before_stage_03_commit"
    permission_snapshot_ref: "perm.meeting_001.stage_03.v2"

  candidates:
    collected: 6
    accepted: 3
    rejected: 2
    degraded: 1

  gate_results:
    schema_gate: "pass"
    evidence_gate: "warning"
    permission_gate: "pass"
    conflict_gate: "pass"
    traceability_gate: "pass"

  commit:
    transaction_id: "mem_tx_001"
    status: "committed_with_warnings"
    committed_memory_refs:
      - "mem.decision.stage_03.001"
      - "mem.risk.stage_03.002"
      - "mem.assumption.stage_03.003"

  rejected_candidates:
    - candidate_id: "cand.004"
      reason: "insufficient_evidence"
      source_ref: "msg.agent_sales.004"

  emitted_events:
    - "event.memory_committed.stage_03"
    - "event.context_refresh_requested.stage_03"

  controller_instruction:
    action: "continue"
    stage_completion_allowed: true
    final_output_warning_required: true

  replay:
    deterministic: true
    policy_version: "memory_policy.v1"
    gate_version: "quality_gate.memory.v1"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                   | 处理方式                                | 是否中断  | 是否降级 | 是否写 Trace | 是否用户可见 |
| --------------- | -------------------------------------- | ----------------------------------- | ----- | ---- | --------- | ------ |
| 输入缺失            | request schema validate                | 缺少关键输入则 block；非关键输入则 skip           | 视情况   | 是    | 是         | 关键失败可见 |
| 输出不合规           | output schema validate                 | reject candidate                    | 否     | 可选   | 是         | 否      |
| Message 无法解析    | message_ref resolve failed             | 跳过相关候选                              | 否     | 可选   | 是         | 否      |
| Event 无法处理      | event type unsupported                 | 交 Event Service 标记 unhandled        | 否     | 可选   | 是         | 否      |
| Action 越权       | permission result from Action Pipeline | 不入 Memory，写 audit                   | 可选    | 是    | 是         | 可能可见   |
| State Patch 冲突  | state_commit_result conflict           | 不基于该 Patch 提交 Memory                | 可选    | 是    | 是         | 可见     |
| Context 超预算     | Context Manager 返回 over_budget         | 生成 compression_hint                 | 否     | 是    | 是         | 否      |
| Memory 写入失败     | store error / transaction error        | rollback，标记 commit_failed           | 关键时中断 | 是    | 是         | 可见     |
| Quality Gate 失败 | gate_result no_go                      | reject / repair / human_review      | 可能    | 是    | 是         | 可见     |
| 并发冲突            | memory version mismatch                | retry transaction 或 rollback        | 否     | 可选   | 是         | 否      |
| 权限不足            | Permission Runtime deny                | block / skip / human_review         | 可能    | 是    | 是         | 可见     |
| Trace 写入失败      | trace store error                      | 按 Runtime Policy 处理；严重时终止           | 可能    | 是    | 是，如果可写    | 可见     |
| Runtime 超时      | timeout policy                         | partial commit rollback，返回 timeout  | 可能    | 是    | 是         | 可见     |
| Evidence 缺失     | evidence_gate fail                     | 降级为 assumption 或 reject             | 否     | 是    | 是         | 可选     |
| Memory 冲突       | conflict_gate fail                     | merge / supersede / branch / review | 可能    | 是    | 是         | 可选     |
| 重复提交            | dedup index hit                        | link existing，skip duplicate write  | 否     | 否    | 是         | 否      |
| 长期记忆禁止          | policy deny long_term                  | 写 stage_memory 或 skip               | 否     | 是    | 是         | 否      |

---

## 16. 数据结构设计

### 16.1 MemoryCommitRequest

```yaml
memory_commit_request:
  # runtime-only
  request_id:
    type: string
    meaning: "本次 Memory Commit 请求 ID"
    persistence: "trace-only"

  reason:
    type: enum
    values: ["turn_closed", "stage_output_created", "state_committed", "stage_completed", "final_output_before", "interrupt_raised"]
    meaning: "触发提交的原因"
    persistence: "trace-only"

  meeting_id:
    type: string
    meaning: "会议实例 ID"
    persistence: "trace-only"

  meeting_type:
    type: string
    meaning: "会议类型，用于选择 Memory Policy"
    persistence: "trace-only"

  stage_id:
    type: string
    meaning: "当前 Stage"
    persistence: "trace-only"

  turn_id:
    type: string | null
    meaning: "Turn Mode 中的轮次 ID"
    persistence: "trace-only"

  source_refs:
    type: object
    meaning: "候选记忆来源引用"
    fields:
      stage_output_ref: "Stage Output 引用"
      turn_output_refs: "Turn Output 引用列表"
      message_refs: "Message 引用列表"
      event_refs: "Event 引用列表"
      state_commit_refs: "已提交 State Patch 引用列表"
    persistence: "trace-only"

  snapshots:
    type: object
    meaning: "提交时使用的快照，保证 Replay 可复现"
    fields:
      state_snapshot_ref: "State 快照"
      memory_snapshot_ref: "Memory 快照"
      permission_snapshot_ref: "权限快照"
    persistence: "trace-only"

  policy_refs:
    type: object
    meaning: "本次提交使用的策略版本"
    fields:
      memory_policy_ref: "Memory 提交策略"
      quality_policy_ref: "质量策略"
      visibility_policy_ref: "可见性策略"
    persistence: "trace-only"
```

### 16.2 MemoryCandidate

```yaml
memory_candidate:
  # runtime-only before accepted; trace-only if rejected; memory-persisted if committed
  candidate_id:
    type: string
    meaning: "候选记忆 ID"

  candidate_type:
    type: enum
    values:
      - fact
      - claim
      - assumption
      - decision
      - issue
      - risk
      - candidate_solution
      - agent_state
      - world_state
      - output_summary
    meaning: "候选记忆类型"

  content:
    type: object
    meaning: "结构化内容，不允许只有自由文本"
    example:
      title: "推荐方案 A"
      summary: "团队倾向采用方案 A，但存在合规风险"
      fields:
        decision_status: "preferred"
        risk_level: "medium"

  source_refs:
    type: array
    meaning: "来源引用，例如 message_ref、stage_output_ref、state_patch_ref"

  evidence:
    type: object
    meaning: "证据绑定"
    fields:
      evidence_refs: "证据引用"
      confidence: "可信度"
      evidence_level: "direct / inferred / weak / none"

  scope:
    type: object
    meaning: "记忆作用域"
    fields:
      meeting_id: "会议 ID"
      stage_id: "Stage ID"
      turn_id: "Turn ID"
      agent_id: "Agent ID，可为空"

  visibility:
    type: object
    meaning: "可见性与认知边界"
    fields:
      visible_to_agents: "可见 Agent 列表"
      visible_to_roles: "可见角色列表"
      user_visible: "是否用户可见"

  lifecycle:
    type: enum
    values: ["temporary", "stage", "meeting", "long_term"]
    meaning: "记忆生命周期"

  quality:
    type: object
    meaning: "质量评估结果"
    fields:
      gate_status: "pass / warning / fail"
      degraded: "是否降级"
      rejection_reason: "拒绝原因"
```

### 16.3 MemoryPatchProposal

```yaml
memory_patch_proposal:
  # runtime-only; committed result enters memory/state refs
  patch_id:
    type: string
    meaning: "Memory Patch Proposal ID"

  operation:
    type: enum
    values: ["add", "update", "supersede", "link_existing", "delete_soft", "index_only"]
    meaning: "对 Memory Store 的操作类型"

  target_memory_ref:
    type: string | null
    meaning: "更新或替代的目标 Memory"

  candidate_ref:
    type: string
    meaning: "来源候选记忆"

  write_target:
    type: object
    meaning: "写入目标"
    fields:
      memory_layer: "temporary / stage / meeting / agent / long_term"
      namespace: "命名空间"
      index_keys: "检索索引键"

  merge_plan:
    type: object
    meaning: "冲突、重复或合并计划"
    fields:
      strategy: "append / merge / supersede / fork / skip"
      conflict_refs: "冲突记忆引用"
      dedup_refs: "重复记忆引用"

  transaction:
    type: object
    meaning: "事务信息"
    fields:
      requires_lock: "是否需要锁"
      expected_memory_version: "期望 Memory 版本"
      rollback_policy: "回滚策略"
```

### 16.4 MemoryCommitResult

```yaml
memory_commit_result:
  # trace-persisted; commit refs enter Memory State
  commit_id:
    type: string
    meaning: "Memory Commit ID"

  request_id:
    type: string
    meaning: "对应的请求 ID"

  status:
    type: enum
    values:
      - committed
      - committed_with_warnings
      - partial_committed
      - skipped_no_candidate
      - blocked
      - failed_rollback_done
      - needs_human_review
    meaning: "提交状态"

  committed_memory_refs:
    type: array
    meaning: "成功写入的 Memory 引用"

  skipped_candidates:
    type: array
    meaning: "跳过但非错误的候选"

  rejected_candidates:
    type: array
    meaning: "被拒绝候选及原因"

  degraded_flags:
    type: array
    meaning: "降级标记，会影响 Stage / Final Output"

  emitted_events:
    type: array
    meaning: "发布的 Event 引用"

  state_patch_proposals:
    type: array
    meaning: "Memory State 引用更新 Patch"

  context_refresh_request_ref:
    type: string | null
    meaning: "Context 刷新请求引用"

  trace_record_ref:
    type: string
    meaning: "Trace 记录引用"

  controller_instruction:
    type: object
    meaning: "返回 Controller 的执行指令"
```

---

## 17. API / Interface 设计

| API                                         | 输入                                                | 输出                     | 调用方                         | 失败处理                           |
| ------------------------------------------- | ------------------------------------------------- | ---------------------- | --------------------------- | ------------------------------ |
| `build_memory_commit_request(...)`          | runtime refs、source refs、policy refs              | MemoryCommitRequest    | Controller / Runtime Kernel | schema fail 则 block 或 skip     |
| `collect_memory_candidates(...)`            | request、stage_output、messages、events、state_commit | MemoryCandidate[]      | Pipeline Runtime            | 无候选返回 empty，不报错                |
| `classify_memory_candidates(...)`           | raw candidates、memory_policy                      | TypedMemoryCandidate[] | Pipeline Runtime            | 不可分类则 reject                   |
| `bind_candidate_evidence(...)`              | candidate、source_refs、trace_context               | CandidateWithEvidence  | Pipeline Runtime            | 无证据则降级或 reject                 |
| `check_memory_permissions(...)`             | candidate、permission_snapshot                     | PermissionResult       | Pipeline Runtime            | deny 则 block / skip / review   |
| `run_memory_quality_gates(...)`             | candidate、quality_policy                          | GateResult             | Pipeline Runtime            | fail 则 repair / reject / no-go |
| `resolve_memory_conflicts(...)`             | candidate、memory_snapshot                         | MergePlan              | Pipeline Runtime            | unresolved 则 review / degrade  |
| `build_memory_patch_proposals(...)`         | validated candidates、merge_plans                  | MemoryPatchProposal[]  | Pipeline Runtime            | patch invalid 则 reject         |
| `commit_memory_transaction(...)`            | patch proposals、transaction_context               | MemoryCommitResult     | Pipeline Runtime            | rollback + trace               |
| `emit_memory_commit_events(...)`            | commit_result                                     | EventRef[]             | Pipeline Runtime            | event fail 则 trace warning     |
| `request_context_refresh_after_commit(...)` | commit_result、visibility                          | ContextRefreshRequest  | Pipeline Runtime            | refresh fail 则 context_stale   |
| `build_memory_state_patch_refs(...)`        | commit_result                                     | StatePatchProposal[]   | Pipeline Runtime            | failure 则 degraded             |
| `write_memory_commit_trace(...)`            | full execution record                             | TraceRecordRef         | Pipeline Runtime            | trace fail 按 Runtime Policy    |
| `audit_memory_commit(...)`                  | commit_id、trace、snapshots                         | AuditResult            | Trace Replay Audit          | audit fail 输出差异                |
| `replay_memory_commit(...)`                 | trace_record、snapshots                            | ReplayResult           | Trace Replay Audit          | replay mismatch 标记 audit issue |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                | 特殊规则                                  | 输出影响                              |
| ------ | --------------------- | ------------------------------------- | --------------------------------- |
| 创意推进   | 保存创意候选、筛选依据、演化路径      | 多候选允许并存，不急于合并                         | Final Output 可追踪创意来源              |
| 方案评审   | 保存评审意见、风险、决策、反对点      | claim 必须绑定 evidence；风险优先入忆            | 输出包含通过/不通过依据                      |
| 红队挑战会议 | 保存攻击点、漏洞、反驳、未解决 issue | 红队观点默认是 challenge，不是 fact             | Final Output 必须显示 unresolved risk |
| 剧情推演   | 保存剧情状态、角色行动、世界变化      | 区分客观世界状态与角色认知状态                       | 后续剧情 Context 不越界                  |
| 决策会议   | 保存候选方案、决策、假设、约束       | decision 必须有来源与责任 Stage               | Final Output 直接引用 decision memory |
| 历史人物扮演 | 保存角色观点和认知，不污染历史事实     | 角色发言不能写成真实历史事实                        | 输出区分史实与扮演推断                       |
| 沙盒推演   | 保存世界状态变化、规则触发、事件链     | 支持分支 timeline memory                  | 输出可回放推演过程                         |
| 头脑风暴   | 保存点子池、组合关系、淘汰原因       | 低门槛入 temporary memory，Stage 末再筛选      | 输出展示候选演化                          |
| 小说人物模拟 | 保存角色私有认知、关系、状态变化      | 强依赖 visibility 和 agent private memory | 防止角色知道不该知道的信息                     |
| 宣发方案评价 | 保存受众反馈、卖点、风险、渠道建议     | 市场假设必须标注 assumption                   | Final Output 显示证据强弱               |

### 最依赖该模块的会议类型

```text
1. 小说人物模拟
2. 剧情推演
3. 沙盒推演
4. 决策会议
5. 方案评审
```

原因是这些会议高度依赖历史状态、角色认知、决策证据与上下文一致性。

---

## 19. 运行示例

## 示例 1：正常路径

### 输入

```text
会议类型：决策会议
当前 Stage：方案收敛 Stage
Stage Output：推荐方案 A，保留方案 B，拒绝方案 C
State Patch：已提交 output_state.selected_candidate = A
Message：产品 Agent 支持 A，法务 Agent 提出中等合规风险
```

### 当前 Stage

```text
stage_03: Decision Convergence
目标：从多个候选方案中收敛出优先方案
```

### 触发原因

```text
Event: StageOutputCreated
Reason: stage_completed
```

### 模块处理过程

```text
1. 收集 Stage Output 中的 decision、risk、candidate。
2. 将“推荐方案 A”分类为 decision。
3. 将“合规风险”分类为 risk。
4. 将“保留方案 B”分类为 candidate_solution。
5. 绑定来源：
   - decision 来源于 stage_output.stage_03
   - risk 来源于 msg.agent_legal.002
6. Quality Gate 通过。
7. 与已有 Memory 检查，无冲突。
8. 生成 Memory Patch：
   - add mem.decision.stage_03.001
   - add mem.risk.stage_03.002
   - add mem.candidate.stage_03.003
9. 事务提交成功。
10. 触发 Context Refresh。
11. 返回 Controller: continue。
```

### 输出对象

```yaml
memory_commit_result:
  status: "committed"
  committed_memory_refs:
    - "mem.decision.stage_03.001"
    - "mem.risk.stage_03.002"
    - "mem.candidate.stage_03.003"
  controller_instruction:
    action: "continue"
    stage_completion_allowed: true
```

### 对 Controller 的影响

```text
Controller 允许 Stage 完成，并进入下一 Stage。
```

### 对 State / Memory / Trace 的影响

```text
State:
  更新 memory_commit_refs

Memory:
  新增 decision、risk、candidate_solution

Trace:
  记录候选、证据、Gate、事务提交结果
```

### 最终结果

```text
下一 Stage 的 Context View 可以安全读取：
- 已选方案 A
- 保留方案 B
- 合规风险
```

---

## 示例 2：异常 / 冲突 / 降级路径

### 输入

```text
会议类型：历史人物扮演
当前 Stage：角色辩论 Stage
Agent 输出：某历史人物声称“我已经知道未来某事件会发生”
Message：该内容来自角色扮演发言
State Patch：无相关事实状态提交
```

### 当前 Stage

```text
stage_02: Historical Role Debate
目标：模拟不同历史人物在当时认知边界内的观点
```

### 触发原因

```text
Event: TurnClosed
Reason: turn_closed
```

### 模块处理过程

```text
1. 收集 Message 中的角色观点。
2. 分类为 agent_claim。
3. Evidence Gate 检查：
   - 该 claim 没有历史证据
   - 且违反角色认知边界
4. Permission / Visibility Gate 检查：
   - 不允许写入 meeting_fact_memory
   - 只能作为 rejected role utterance 进入 Trace
5. Candidate 被拒绝。
6. 发布 MemoryCommitSkipped。
7. 返回 Controller：
   - Stage 可继续
   - 但该 Agent 输出需要 degraded 标记
```

### 输出对象

```yaml
memory_commit_result:
  status: "committed_with_warnings"
  committed_memory_refs: []
  rejected_candidates:
    - candidate_id: "cand.future_knowledge.001"
      reason: "cognitive_boundary_violation"
      handling: "trace_only"
  degraded_flags:
    - code: "role_cognition_violation"
      scope: "stage_02.turn_01"
  controller_instruction:
    action: "continue_with_degraded_marker"
    stage_completion_allowed: true
    final_output_warning_required: true
```

### 对 Controller 的影响

```text
Controller 不终止会议，但要求：
1. 后续 Context 不注入该 claim；
2. Stage Output 标记该轮存在认知越界；
3. 必要时触发 Quality Gate Repair。
```

### 对 State / Memory / Trace 的影响

```text
State:
  不写业务 State
  可写 degraded flag

Memory:
  不写入 meeting memory
  不写入 role memory

Trace:
  记录完整 rejected candidate、来源、拒绝原因、认知边界违规
```

### 最终结果

```text
系统避免了角色错误认知污染后续对话。
最终输出可提示：某轮角色发言存在认知边界违规，未作为有效记忆使用。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Memory Commit Request
2. Memory Candidate 基础结构
3. 从 Stage Output / Turn Output / committed State Patch 中提取候选
4. 基础类型分类：decision / issue / risk / assumption / summary
5. 基础 Permission Check
6. 基础 Evidence 绑定
7. 基础 Quality Gate：schema / evidence / permission
8. Memory Store 写入 stage_memory / meeting_memory
9. Memory Commit Trace
10. 提交成功后触发 Context Refresh Request
11. 失败时 degraded 标记
```

### 20.2 MVP 可以不做

```text
1. long_term_memory 自动写入
2. 跨会议记忆复用
3. 复杂分支 Timeline
4. 多版本 Memory Merge
5. Human Review UI
6. 高级冲突推理
7. 自动压缩长期记忆
8. 可视化 Replay
9. 并发大规模批处理
10. 复杂 agent_private_memory
```

### 20.3 MVP 数据结构

```yaml
mvp_memory_record:
  memory_id: string
  meeting_id: string
  stage_id: string
  type: "decision | issue | risk | assumption | summary"
  content: object
  source_refs: string[]
  evidence_level: "direct | inferred | none"
  visibility: "stage_scope | meeting_scope | agent_private"
  created_at: string
  trace_id: string
  degraded: boolean
```

```yaml
mvp_memory_commit_result:
  commit_id: string
  status: "committed | partial | skipped | failed"
  committed_memory_ids: string[]
  rejected_count: number
  degraded_flags: string[]
  trace_id: string
  controller_action: "continue | continue_degraded | block"
```

### 20.4 MVP Runtime 流程

```text
Stage Output Created
→ Controller calls Memory Commit Pipeline
→ Extract candidates
→ Validate schema
→ Bind source refs
→ Permission check
→ Simple quality gate
→ Write Memory Store
→ Write Trace
→ Request Context Refresh
→ Return continue / continue_degraded / block
```

### 20.5 MVP 验收标准

| 验收项                             | 标准                                              |
| ------------------------------- | ----------------------------------------------- |
| 不允许 raw Agent Output 直接入 Memory | 所有 Memory 都必须有 source_ref。                      |
| Stage Output 可入忆                | Stage 完成后能写入 decision / issue / risk / summary。 |
| 失败可降级                           | Memory 写失败时不会无声失败。                              |
| Trace 可审计                       | 每次提交都有 trace_id、source_refs、status。             |
| Context 可刷新                     | Commit 成功后生成 context_refresh_request。           |
| 权限可阻断                           | 无权限写 meeting_memory 时必须 block 或 degrade。        |
| Final Output 可引用 Memory         | Final Output 能引用已提交 memory_ref。                 |

---

## 21. 完整版扩展方向

| 扩展方向                   | 说明                                                         |
| ---------------------- | ---------------------------------------------------------- |
| 并发                     | 支持 Turn Mode 多 Agent 输出并发提交候选，Stage 末统一合并。                 |
| 分支 Timeline            | 沙盒推演、剧情推演支持 branch_memory、timeline_memory。                 |
| 多候选方案                  | 创意推进、头脑风暴支持候选池、演化链、淘汰原因。                                   |
| 回滚                     | 支持 Memory Transaction Rollback、supersede、soft delete。      |
| 权限系统                   | 更细粒度的 agent_private、role_private、stage_scope、user_visible。 |
| 可视化调试                  | 展示 Memory 从候选到提交的全链路。                                      |
| Replay                 | 基于 snapshot 与 trace 复现 commit 决策。                          |
| 审计                     | 检查越权、无证据、污染、重复、冲突。                                         |
| 质量门禁                   | 接入 Quality Gate Arbiter 的多策略 Gate。                         |
| Memory Commit          | 支持 long-term memory、cross-meeting memory。                  |
| Trace 压缩               | 长会议中压缩 Trace，但保留审计关键路径。                                    |
| Artifact 管理            | 大文本、图像、表格进入 Artifact Store，Memory 存 ref。                   |
| Runtime Patch          | 支持运行中修复错误 Memory。                                          |
| Impact Analysis        | 一条 Memory 被修改时，分析影响哪些 Context、Output、Decision。             |
| Memory Diff            | 支持版本间差异比较。                                                 |
| Semantic Index         | 支持语义检索、结构化检索混合索引。                                          |
| Confidence Calibration | 为 claim / assumption / decision 建立可信度体系。                   |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐形态：

```text
Runtime Component
+ Policy Service
+ Transactional Memory Writer
+ Trace Adapter
```

不建议设计成 Agent。
原因：

```text
Memory Commit 是确定性 Runtime 写入链路，
不应由 LLM Agent 自主决定。
```

可以调用 Service Agent 或 LLM 的场景：

```text
1. 候选摘要压缩
2. 低结构化 Stage Output 的候选抽取
3. 冲突解释
4. Human Review 辅助说明
```

但最终 commit 决策必须由 Policy + Gate + Permission + Transaction 控制。

### 22.2 是否需要独立服务

| 项         | 建议                                              |
| --------- | ----------------------------------------------- |
| 独立服务      | 中大型系统建议独立；MVP 可内嵌 Runtime。                      |
| 持久化       | 必须，需要 Memory Store、Memory Index、Trace。          |
| 缓存        | 需要，用于 memory_snapshot、dedup index、policy cache。 |
| 事件驱动      | 需要，订阅 StageCompleted、StateCommitted 等事件。        |
| 事务        | 必须，至少 Memory Store 内部事务。                        |
| 异步执行      | 可选；关键 Stage 同步，维护任务异步。                          |
| 测试桩       | 必须，模拟 Memory Store、Permission、Quality Gate。     |
| 可视化 Debug | 完整版需要，MVP 可先输出 JSON Trace。                      |

### 22.3 推荐工程结构

```text
/modules/memory-commit-pipeline/
  index.ts
  types.ts
  runtime.ts
  candidate-collector.ts
  candidate-classifier.ts
  evidence-binder.ts
  permission-checker.ts
  quality-gates.ts
  conflict-resolver.ts
  patch-builder.ts
  transaction.ts
  memory-writer.ts
  context-refresh.ts
  events.ts
  trace.ts
  audit.ts
  replay.ts
  policy.ts
  errors.ts
  tests/
    collect-candidates.test.ts
    permission-check.test.ts
    quality-gates.test.ts
    transaction-rollback.test.ts
    replay.test.ts
```

### 22.4 工程依赖

```text
依赖：
- Memory Store
- Memory Index
- Permission Runtime
- Quality Gate Arbiter
- Event Service
- Trace Store
- Context Manager
- Runtime Kernel Transaction Manager

不应依赖：
- Participant Agent
- UI 层
- Meeting Type 具体业务逻辑
- Final Output Renderer
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                          |
| ----------------------------------------- | ---- | ----------------------------------------------------------- |
| Stage-driven                              | 是    | 主要在 Turn End、Stage Output、Stage Completed、Final Output 前触发。 |
| Controller 轻量调度                           | 是    | Controller 只调用 Pipeline 并解释结果，不内置记忆逻辑。                      |
| Service / Participant 分离                  | 是    | Pipeline 是 Runtime Component，不是 Participant Agent。          |
| Agent Output 不直写 State                    | 是    | 只接受 Message/Event/Stage Output/committed State refs。        |
| Message / Event / Action / State Patch 分层 | 是    | 明确读取 Message/Event，不替代 Action/State Pipeline。               |
| Context 动态刷新且不污染                          | 是    | Commit 后触发 Context Refresh，未验证内容不进入 Context。                |
| Permission / Capability 受控                | 是    | 写入 Memory 前检查权限、可见性、生命周期。                                   |
| Quality Gate 过程化                          | 是    | Schema、Evidence、Permission、Conflict、Traceability 等 Gate 前置。 |
| Trace / Replay 可用                         | 是    | 保存 request、snapshot、policy、gate、decision、commit result。     |
| Memory Commit 受控                          | 是    | 所有写入经过 candidate、gate、transaction、trace。                    |
| 可降级、可中断、可回滚                               | 是    | 支持 skip、degrade、human_review、rollback、block。                |
| 可工程落地                                     | 是    | 给出 API、数据结构、Runtime 流程、MVP 和目录结构。                           |

---

# 结论

**Memory Commit Pipeline 是 Multi-Agent Meeting Runtime 的“记忆写入防火墙”。**

它不让 Agent 输出、Message、Event、Action 或 State Patch 直接污染 Memory，而是把所有可沉淀内容统一转换为：

```text
Memory Candidate
→ Evidence-bound Candidate
→ Quality-checked Candidate
→ Permission-approved Memory Patch
→ Transactional Memory Commit
→ Memory State Ref
→ Context Refresh
→ Trace Record
```

因此，它是保证系统长期运行后仍然可控、可解释、可回放、可扩展的关键模块。
