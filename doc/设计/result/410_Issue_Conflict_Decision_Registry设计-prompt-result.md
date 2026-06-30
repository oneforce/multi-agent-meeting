# 410_Issue Conflict Decision Registry 设计模块设计文档

## 1. 模块一句话定义

**Issue Conflict Decision Registry，简称 ICDR，是 Multi-Agent Meeting Runtime 中用于登记、关联、约束和审计“问题、冲突、决策”的系统级 Registry + Policy Service + Store，用来保证 Agent 输出中的分歧、未决事项和已采纳结论不会以自由文本形式散落，而是被结构化追踪、受控决策、可回放审计，并最终影响 Stage、State、Memory 与 Output。**

更准确的命名可以是：

```text
Issue / Conflict / Decision Registry
```

或：

```text
Decision Ledger & Conflict Registry
```

但本设计仍沿用：

```text
410_Issue Conflict Decision Registry
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 ICDR 的后果                                                                        |
| ----------------------------- | ---------------------------------------------------------------------------------- |
| 流程控制问题                        | Stage 中出现关键争议后，Controller 不知道是否继续、暂停、转入评审、降级还是结束，流程只能依赖自由文本总结。                     |
| Agent 输出不可控问题                 | 多个 Agent 对同一问题给出互相矛盾的结论，但系统没有结构化记录，不知道哪个结论已被采纳。                                    |
| State 污染问题                    | Agent 的自然语言判断可能被误当成系统事实写入 State，例如“方案 A 已通过”，但其实只是某个 Agent 的意见。                    |
| Message / Event / Action 混乱问题 | “提出问题”“发现冲突”“做出决定”“请求修改状态”会混成一类消息，后续 Pipeline 无法判断应该路由、触发还是提交。                     |
| Context 污染问题                  | 后续 Agent 可能看到未经确认的冲突结论，误以为是系统决定，导致认知越界和决策污染。                                       |
| Trace / Replay 不可用问题          | 回放时只能看到 Agent 说过什么，无法解释为什么某个 Issue 被关闭、某个 Conflict 被忽略、某个 Decision 被采纳。            |
| 质量门禁缺失问题                      | Stage 完成前无法检查“关键问题是否已闭环”“冲突是否仍然存在”“决策是否有证据和责任范围”。                                  |
| 工程扩展困难问题                      | 后续要加入红队、决策会议、分支推演、Impact Analysis、Rollback 时，没有统一的 Issue / Conflict / Decision 索引。 |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | ICDR 的解决方式                                                               |
| ---------------------- | ------------------------------------------------------------------------ |
| 自然语言输出 vs 结构化 Runtime  | 将 Agent 输出中的 issue、conflict、decision candidate 抽取为结构化 Registry 对象。       |
| Agent 自主性 vs 系统可控性     | Agent 可以提出问题和判断，但不能直接关闭问题、采纳决策或修改 State。                                 |
| 流程灵活性 vs 状态一致性         | Stage 可以根据未决 Issue / Conflict 动态跳转，但所有状态变化必须走 Patch Pipeline。            |
| 上下文充分性 vs 认知隔离         | 只把与当前 Stage / Agent 可见范围相关的 Issue / Decision 注入 Context View。            |
| 并发执行 vs 事务安全           | 多 Agent 并发输出时，通过 conflict key、decision lock 和 transaction 避免重复提交或互斥决策并存。 |
| 质量判断 vs Controller 轻量化 | Controller 只调用 ICDR 获取结构化判断，不硬编码 Issue/Conflict/Decision 规则。             |
| 决策沉淀 vs 可回滚            | Decision 作为受控对象写入 State / Memory / Trace，可被 supersede、revoke 或 rollback。 |

---

## 3. 模块在系统中的位置

ICDR 不是 Participant Agent，也不是普通 Service Agent。它更适合作为：

```text
Runtime Component + Policy Service + Registry + Store
```

它位于以下层级的交叉处：

| 层级                        | 关系                                                                                |
| ------------------------- | --------------------------------------------------------------------------------- |
| Runtime Kernel 层          | 作为运行时基础 Registry，被 Kernel 注册和调度。                                                  |
| Controller 层              | Controller 在关键节点调用它获取流程指令。                                                        |
| Protocol 层                | 读取规范化后的 Message / Event / Action Proposal，不读取原始自由文本。                              |
| Message / Event 层         | 可消费 Message / Event，并生成 issue_detected、conflict_detected、decision_registered 等事件。 |
| State Management 层        | 不直接写 State，只生成 State Patch Proposal。                                              |
| Context Management 层      | 为 Context Refresh 提供可注入的 Issue / Decision 视图。                                     |
| Memory 层                  | 将稳定决策、关闭的问题、重要冲突摘要提交到 Memory。                                                     |
| Quality Gate 层            | 为 Gate 提供检查对象，如 unresolved critical issue、open blocking conflict。                 |
| Trace / Audit 层           | 所有登记、合并、关闭、决策、降级都必须进入 Trace。                                                      |
| Permission / Capability 层 | 检查谁可以提出、确认、关闭、覆盖或锁定决策。                                                            |
| Artifact / Object Store 层 | 复杂决策矩阵、冲突图、证据集可作为 Artifact 存储。                                                    |

### 与核心对象关系

| 对象                               | 关系                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| Meeting Controller               | Controller 调用 ICDR，ICDR 返回 controller_instruction；Controller 负责调度执行，不在内部硬编码冲突/决策规则。        |
| Runtime Kernel                   | Kernel 注册 ICDR 生命周期、事件订阅、事务边界和依赖注入。                                                        |
| Stage Runtime                    | Stage 启动、执行中、完成前都会查询 ICDR；Stage 是否可完成可能受 open blocking issue/conflict 影响。                  |
| Turn Runtime                     | Turn Mode 中，ICDR 汇总多轮、多 Agent 输出中的 Issue、Conflict、Decision Candidate。                      |
| Agent Invocation Gateway         | ICDR 不直接调用 Participant Agent，但会影响 Agent 调用前的 Context View 和 invocation_reason。             |
| Agent Output Normalizer          | ICDR 不解析原始自然语言，读取 Normalizer 产出的结构化候选对象。                                                   |
| Message System                   | ICDR 读取 Message，不修改原 Message；必要时生成 system_message 或 registry_update_message。               |
| Event Service                    | ICDR 订阅 issue/conflict/decision 相关事件，也可发布 registry 事件。                                     |
| Action Pipeline                  | ICDR 可生成 Action Proposal，例如 request_decision_review、block_patch_commit、close_issue。        |
| State Management Agent           | ICDR 不直接改 State；State Management Agent 或 State Pipeline 负责将 ICDR Patch Proposal 应用到 State。 |
| Memory System                    | ICDR 发起 memory_commit_request，提交已确认决策、关闭原因、冲突摘要。                                           |
| Context Manager                  | ICDR 提供 context_refresh_request 和可注入对象集，Context Manager 负责裁剪。                              |
| Quality Gate Arbiter             | ICDR 提供 Gate 输入；Quality Gate Arbiter 判断是否通过、修复、降级、No-Go。                                   |
| Trace Replay Audit               | ICDR 记录可回放的 registry mutation、decision reason、permission result、gate result。               |
| Permission Runtime               | ICDR 调用 Permission Runtime 检查 close、override、lock、revoke、waive 等权限。                        |
| Artifact Store / Object Registry | ICDR 将复杂 Issue Map、Conflict Graph、Decision Matrix 存为 Artifact，并在 Registry 中保存引用。           |

---

## 4. 模块核心职责

| 职责                             | 说明                                                                                    | 输入                                                    | 输出                                  | 触发时机                          | 下游影响                                             |
| ------------------------------ | ------------------------------------------------------------------------------------- | ----------------------------------------------------- | ----------------------------------- | ----------------------------- | ------------------------------------------------ |
| Issue 登记                       | 将结构化 issue candidate 注册为 IssueRecord，去重、关联 Stage、Agent、证据。                            | message、event、normalized_object                       | IssueRecord、state_patch_proposal    | Agent 输出后、Message 生成后         | Stage 可根据 open issue 继续、转入澄清或降级。                 |
| Conflict 检测                    | 检测 claim、decision、action、state patch、permission、context 之间的冲突。                        | action_proposal、state_patch_proposal、decision_records | ConflictRecord、quality_gate_request | Action 生成后、Patch 提交前          | 阻断 Patch、触发评审或回滚。                                |
| Decision 候选登记                  | 将 Agent 或 Service 产出的决策候选登记为 DecisionCandidate。                                       | normalized decision candidate、evidence refs           | DecisionCandidate                   | 决策类 Stage、评审类 Stage、Stage 完成前 | 进入 Quality Gate 或 Arbiter。                       |
| Decision 采纳记录                  | 将通过权限、质量和事务校验的 Decision 写成 DecisionRecord。                                            | decision_candidate、gate_result、permission_snapshot    | DecisionRecord、state_patch_proposal | Stage 完成前、Final 前             | 后续 Context、Output、Memory 使用该决策。                  |
| Issue / Conflict / Decision 关联 | 建立 Issue → Conflict → Candidate → Decision 的因果链。                                      | issue_id、conflict_id、decision_id                      | linkage_patch                       | 每次 registry mutation          | Trace / Replay 可解释为什么某决策产生。                      |
| 决策锁定与覆盖控制                      | 防止已锁定决策被普通 Agent 输出覆盖。                                                                | decision_lock、new candidate、permission_snapshot       | block / require_override / allow    | Patch 提交前、Decision 更新时        | 保护 State 一致性。                                    |
| Stage Completion Gate 输入生成     | 给 Quality Gate Arbiter 提供当前 Stage 的 open issue、blocking conflict、unresolved decision。 | stage_state、registry snapshot                         | quality_gate_request                | Stage 完成前                     | 决定 Stage 可完成、需修复、降级或中断。                          |
| Context 注入视图生成                 | 为 Context Manager 提供当前 Agent 可见的 Issue / Decision 摘要。                                 | agent_id、stage_id、visibility rule、budget              | context_refresh_request             | Agent 调用前                     | 防止未确认冲突污染上下文。                                    |
| Event 发布                       | 发布 issue_registered、conflict_detected、decision_committed 等运行时事件。                      | registry mutation                                     | event                               | Registry 更新后                  | Event Service 触发后续流程。                            |
| State Patch Proposal 生成        | 为 Registry 状态变化生成 Patch Proposal，不直接写 State。                                          | mutation intent                                       | state_patch_proposal                | 登记、关闭、决策、锁定时                  | 进入 Permission / Conflict / Transaction Pipeline。 |
| Memory Commit 请求               | 对稳定、已确认、跨 Stage 有价值的决策生成 Memory Commit Request。                                       | decision_record、issue_resolution                      | memory_commit_request               | Stage 完成后、Final 前             | 长期知识沉淀。                                          |
| Replay Audit 支持                | 保存输入快照、输出快照、决策理由、权限结果和降级原因。                                                           | trace_context、mutation record                         | trace_record、audit_result           | 每次关键判断                        | 支持调试、复现、审计。                                      |

---

## 5. 模块不负责什么

| 不负责事项                     | 应由谁负责                                               | 原因                                      |
| ------------------------- | --------------------------------------------------- | --------------------------------------- |
| 不负责直接调用 Participant Agent | Agent Invocation Gateway / Controller               | ICDR 只影响调用原因和上下文，不参与发言选择。               |
| 不负责自然语言解析                 | Agent Output Normalizer                             | ICDR 只读取结构化对象，避免协议层混乱。                  |
| 不负责最终内容生成                 | Stage Output Builder / Final Output Builder         | ICDR 提供结构化输入，不写最终总结。                    |
| 不负责 State Commit          | State Transaction Pipeline / State Management Agent | ICDR 只能生成 Patch Proposal。               |
| 不负责权限判定规则本身               | Permission Runtime                                  | ICDR 调用权限检查，不内置完整权限系统。                  |
| 不负责质量裁决本身                 | Quality Gate Arbiter                                | ICDR 提供 Gate 对象和上下文，Arbiter 负责 Gate 结果。 |
| 不负责 Memory 写入执行           | Memory Commit Pipeline                              | ICDR 只发起 memory_commit_request。         |
| 不负责所有冲突的语义判断              | Service Agent / Quality Gate Arbiter / Human Review | 复杂语义冲突需要外部判断。                           |
| 不负责自由讨论管理                 | Stage Runtime / Speaking Strategy                   | ICDR 不改变系统为群聊。                          |
| MVP 不负责复杂分支 Timeline      | Timeline Manager / Runtime Patch                    | MVP 只支持单主线 Registry。                    |

ICDR 一旦承担“替所有 Agent 做最终判断”“直接改 State”“控制所有发言顺序”，就会变成过重的 Controller 或隐藏 Judge Agent，导致系统耦合。

---

## 6. 核心概念与数据对象

| 概念                 | 定义                                                     | 作用                                        | 生命周期                                       | 是否入 State           | 是否入 Memory            | 是否进入 Trace | 是否用户可见    |
| ------------------ | ------------------------------------------------------ | ----------------------------------------- | ------------------------------------------ | ------------------- | --------------------- | ---------- | --------- |
| IssueRecord        | 被登记的待解决问题、风险、缺口或未决事项。                                  | 驱动澄清、评审、决策和 Stage Gate。                   | 可跨 Stage 存在，直到 resolved/deferred/rejected。 | 是                   | 重要 Issue 关闭后可入 Memory | 是          | 可按权限显示    |
| IssueCandidate     | 从 Agent 输出或 Event 中抽取出的候选问题。                           | 进入去重和登记流程。                                | 临时对象                                       | 否                   | 否                     | 是          | 通常不可见     |
| ConflictRecord     | 已检测到的结构化冲突。                                            | 阻断不一致 Patch、触发评审或降级。                      | 从 detected 到 resolved/waived/deferred。     | 是                   | 重要冲突摘要可入 Memory       | 是          | 可按权限显示    |
| ConflictSignal     | 尚未确认的冲突信号。                                             | 作为 ConflictRecord 的前置对象。                  | Runtime-only                               | 否                   | 否                     | 是          | 否         |
| DecisionCandidate  | 尚未被采纳的决策候选。                                            | 进入 Gate、权限、证据检查。                          | 临时或 Stage-scoped                           | 可选                  | 否                     | 是          | 可在决策会议中显示 |
| DecisionRecord     | 已采纳、拒绝、撤销或覆盖的正式决策。                                     | 作为后续 Runtime 约束和输出依据。                     | 可跨 Stage / Meeting 存在                      | 是                   | 稳定决策可入 Memory         | 是          | 通常可见      |
| DecisionLock       | 对某个 Decision 或 State 区域的锁定约束。                          | 防止普通输出覆盖已确认决策。                            | 与 Decision 生命周期绑定                          | 是                   | 否                     | 是          | 通常不可见     |
| ResolutionPolicy   | Issue / Conflict / Decision 的处理策略。                     | 决定 block、degrade、review、auto-resolve 等行为。 | Template / Manifest 生命周期                   | 是，作为配置引用            | 否                     | 是          | 否         |
| DecisionScope      | 决策影响范围，如 meeting/stage/turn/agent/artifact/state_path。 | 控制决策注入上下文和冲突检测边界。                         | 与 Decision 绑定                              | 是                   | 是，随 Decision          | 是          | 可见        |
| EvidenceRef        | 指向 claim、message、artifact、state、memory 的证据引用。          | 支撑决策可解释性。                                 | 随 Issue / Conflict / Decision              | 是，引用形式              | 可入 Memory             | 是          | 可按权限显示    |
| AssumptionRef      | 指向假设对象的引用。                                             | 标明决策依赖的假设条件。                              | 随 Decision                                 | 是                   | 可选                    | 是          | 可见        |
| RegistryMutation   | 对 Registry 的一次变更意图。                                    | 生成 State Patch Proposal 和 Trace。          | Runtime-only 到 Commit                      | 否，变成 Patch 后入 State | 否                     | 是          | 否         |
| RegistrySnapshot   | 某一时刻的 ICDR 状态快照。                                       | 支持 Gate、Replay、Audit。                     | 临时或 Trace 快照                               | 可选                  | 否                     | 是          | 否         |
| UserVisibleSummary | 对用户可见的 Issue / Conflict / Decision 摘要。                 | 输出到 Stage Output / Final Output。          | Output 生命周期                                | 是，Output State      | 可选                    | 是          | 是         |

对象层级建议：

```text
IssueRecord
  ├─ related_conflict_ids[]
  ├─ candidate_decision_ids[]
  └─ final_decision_id?

ConflictRecord
  ├─ conflict_subject
  ├─ left_ref
  ├─ right_ref
  ├─ severity
  └─ resolution_decision_id?

DecisionRecord
  ├─ resolves_issue_ids[]
  ├─ resolves_conflict_ids[]
  ├─ evidence_refs[]
  ├─ assumption_refs[]
  ├─ decision_scope
  └─ lock_policy
```

---

## 7. 输入与输出设计

### 7.1 输入

ICDR 接收的是结构化 Runtime 输入，不接收未处理的自由文本作为权威输入。

| 输入                   | 说明                                                   |
| -------------------- | ---------------------------------------------------- |
| meeting_id           | 当前 Meeting 实例。                                       |
| meeting_type         | 用于加载不同会议类型的 issue/conflict/decision policy。          |
| stage_id             | 当前 Stage。                                            |
| turn_id              | 当前 Turn，可为空。                                         |
| agent_id             | 触发对象的 Agent。Service Agent 或 Participant Agent 均可。    |
| invocation_reason    | 本次 Agent 或 Service 调用原因。                             |
| current_state        | 当前 State 快照，只读。                                      |
| current_context_view | 当前 Agent 实际看到的 Context View，用于判断是否认知越界。              |
| latest_agent_output  | 原始 Agent 输出引用，不直接解析，只做 Trace 引用。                     |
| latest_message       | Message System 产出的结构化 Message。                       |
| latest_event         | Event Service 中进入队列或已消费的 Event。                      |
| action_proposal      | Event-to-Action 或 Agent Output 转换后的 Action Proposal。 |
| state_patch_proposal | Action-to-State Patch Pipeline 产出的 Patch Proposal。   |
| permission_snapshot  | 当前权限判断快照。                                            |
| memory_snapshot      | 当前可见 Memory 摘要。                                      |
| trace_context        | 当前 Trace span、parent trace、replay id。                |
| quality_gate_result  | 可选，来自 Quality Gate Arbiter。                          |
| registry_snapshot    | 当前 ICDR 快照。                                          |
| runtime_manifest     | 当前 Meeting Type / Stage Template 编译后的规则。             |

### 7.2 输出

| 输出                      | 说明                                                                          |
| ----------------------- | --------------------------------------------------------------------------- |
| controller_instruction  | 给 Controller 的流程指令，如 continue、pause、block、jump_to_review、degrade、terminate。 |
| runtime_decision        | ICDR 对本次输入的结构化判断，不等于业务最终决策。                                                 |
| normalized_object       | 去重、归一化后的 Issue / Conflict / Decision 对象。                                    |
| message                 | 可选，发布系统消息，例如“发现阻断冲突”。                                                       |
| event                   | 发布 registry 事件，例如 conflict_detected。                                        |
| action_proposal         | 生成对后续系统行为的意图，例如 request_conflict_resolution。                                |
| state_patch_proposal    | 生成 Registry 状态变更 Patch。                                                     |
| context_refresh_request | 请求 Context Manager 更新可见 Issue / Decision 视图。                                |
| quality_gate_request    | 请求 Quality Gate Arbiter 检查某个 Issue / Decision。                              |
| memory_commit_request   | 请求 Memory Commit Pipeline 写入稳定决策或冲突摘要。                                      |
| trace_record            | 记录登记、冲突、决策、权限、失败、降级。                                                        |
| audit_result            | Replay / Debug 时输出审计结果。                                                     |
| user_visible_summary    | 可进入 Stage Output / Final Output 的摘要。                                        |

---

## 8. Runtime 执行流程

### Step 1：Controller 或 Runtime Kernel 调用 ICDR

**输入：**

```text
meeting_id
stage_id
turn_id
latest_message / latest_event / action_proposal / state_patch_proposal
registry_snapshot
trace_context
```

**处理：**

ICDR 根据触发点选择运行模式：

| 触发点         | 模式                                |
| ----------- | --------------------------------- |
| Agent 输出后   | extract_and_register_candidates   |
| Message 生成后 | register_issue_or_decision_signal |
| Event 入队后   | handle_registry_event             |
| Action 生成后  | validate_action_against_registry  |
| Patch 提交前   | detect_state_patch_conflict       |
| Stage 完成前   | compile_stage_registry_gate_input |
| Final 前     | compile_final_decision_summary    |
| Replay      | audit_registry_transition         |

**输出：**

```text
runtime_decision
controller_instruction
trace_record
```

---

### Step 2：输入合法性校验

**处理内容：**

| 校验项                        | 失败处理                                           |
| -------------------------- | ---------------------------------------------- |
| meeting_id / stage_id 是否存在 | block 当前 registry 处理，写 Trace，Controller 降级或终止。 |
| 输入对象是否已 Normalize          | 未 Normalize 则返回 require_normalization。         |
| 权限快照是否存在                   | 请求 Permission Runtime。                         |
| trace_context 是否存在         | 创建 fallback trace span。                        |
| registry policy 是否存在       | 使用 meeting_type 默认 policy。                     |

---

### Step 3：候选对象归一化与去重

**输入：**

```text
IssueCandidate
ConflictSignal
DecisionCandidate
```

**处理：**

```text
canonical_key = meeting_id + scope + subject + normalized_semantic_hash
```

去重策略：

| 类型       | 去重规则                                           |
| -------- | ---------------------------------------------- |
| Issue    | 同 Stage、同 subject、同 unresolved scope 合并。       |
| Conflict | 同 left_ref/right_ref、同 conflict_type 合并。       |
| Decision | 同 issue_id、同 decision_scope、同 outcome 合并为候选集合。 |

**输出：**

```text
normalized_issue
normalized_conflict
normalized_decision_candidate
```

---

### Step 4：冲突检测

ICDR 会检查四类冲突：

| 冲突类型                             | 示例                              |
| -------------------------------- | ------------------------------- |
| Claim Conflict                   | Agent A 说方案可行，Agent B 基于证据说不可行。 |
| Decision Conflict                | 已决策采用方案 A，新候选要求采用方案 B。          |
| State Patch Conflict             | Patch 要修改已锁定状态字段。               |
| Permission / Visibility Conflict | Agent 基于不可见信息提出决策。              |

**输出：**

```text
conflict_record
quality_gate_request?
controller_instruction?
```

---

### Step 5：生成 Registry Mutation

ICDR 不直接改 State，而是生成：

```text
RegistryMutation
→ StatePatchProposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
```

常见 mutation：

```text
register_issue
merge_issue
register_conflict
link_conflict_to_issue
register_decision_candidate
commit_decision
lock_decision
close_issue
waive_conflict
defer_issue
supersede_decision
```

---

### Step 6：请求 Quality Gate

在以下情况触发 Gate：

| 情况                            | Gate                     |
| ----------------------------- | ------------------------ |
| 决策缺少 evidence                 | decision_evidence_gate   |
| blocking conflict 未解决         | conflict_resolution_gate |
| Stage 完成前仍有 critical issue    | stage_open_issue_gate    |
| Patch 覆盖已锁定决策                 | decision_override_gate   |
| Final 输出前有 unresolved blocker | final_registry_gate      |

---

### Step 7：返回 Controller 指令

ICDR 返回：

```text
continue
continue_with_context_refresh
block_patch
pause_stage
jump_to_review_stage
request_repair
degrade_stage_output
terminate_meeting
```

Controller 根据指令调度 Runtime。

---

### Step 8：Trace / Memory / Context 后处理

| 后处理     | 说明                                                   |
| ------- | ---------------------------------------------------- |
| Trace   | 每次 registry 变更写入 trace。                              |
| Memory  | 已确认且跨 Stage 有价值的 Decision 进入 Memory Commit Pipeline。 |
| Context | 当前 Stage 或下一个 Agent 调用前刷新 Context View。              |
| Output  | Stage 完成时输出已关闭 Issue、未决 Issue、关键 Decision、降级原因。      |

### 简化流程图

```text
Controller / Runtime Kernel
→ ICDR Input
→ Validate Input
→ Normalize Candidate
→ Deduplicate / Link
→ Detect Conflict
→ Generate Registry Mutation
→ Emit Event / Action / Patch Proposal
→ Permission / Quality Gate / Transaction
→ Trace Record
→ Return Controller Instruction
```

### 同步、异步与并发

| 场景                   | 执行方式                 |
| -------------------- | -------------------- |
| Patch 提交前冲突检查        | 必须同步。                |
| Stage 完成前 Gate 输入生成  | 必须同步。                |
| Agent 输出后 Issue 候选登记 | 可同步，MVP 建议同步。        |
| Memory Commit        | 可异步，但结果失败要写降级 Trace。 |
| Artifact 生成          | 可异步。                 |
| Replay Audit         | 可离线异步。               |
| Turn Mode 汇总         | Turn 结束时同步聚合。        |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 调用时机                 | 目的                                                              |
| -------------------- | --------------------------------------------------------------- |
| Meeting 创建时          | 初始化 Registry policy、decision namespace、issue scope。             |
| Runtime Manifest 编译时 | 编译 meeting_type / stage_template 的 issue/conflict/decision 规则。  |
| Stage 启动前            | 查询 open issue、active decision、blocking conflict，决定 Stage 是否可启动。 |
| Agent 调用前            | 请求可注入 Context View 的 Issue / Decision 摘要。                       |
| Agent 输出后            | 登记 issue/conflict/decision candidate。                           |
| Message 生成后          | 根据 Message 类型识别 registry 相关对象。                                  |
| Event 进入队列后          | 处理 issue_detected、conflict_detected、decision_requested 等事件。     |
| Action 生成后           | 判断 Action 是否与已有 Decision / Conflict 冲突。                         |
| State Patch 提交前      | 做阻断级冲突检测。                                                       |
| Stage 完成前            | 检查该 Stage 的 blocking issue/conflict 是否闭环。                       |
| Final Output 前       | 生成最终决策 ledger、未决事项、降级说明。                                        |
| Interrupt 发生时        | 判断是否需要打开 emergency issue 或 suspend decision。                    |
| Replay / Debug 时     | 重放 registry mutation 并审计一致性。                                    |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
icdr_request:
  request_id: "req_icdr_410_00091"
  trigger: "state_patch_pre_commit"
  meeting_id: "meeting_20260629_001"
  meeting_type: "方案评审"
  stage_id: "stage_risk_review"
  turn_id: "turn_03"
  agent_id: "agent_security_reviewer"
  invocation_reason: "review_candidate_solution_risk"

  latest_message_ref: "msg_8831"
  latest_event_ref: "evt_action_proposed_119"
  action_proposal_ref: "act_update_risk_level_017"
  state_patch_proposal_ref: "patch_stage_risk_022"

  current_state_refs:
    meeting_state: "state_meeting_v12"
    stage_state: "state_stage_risk_v04"
    registry_state: "state_icdr_v08"

  current_context_view_ref: "ctx_agent_security_reviewer_003"

  permission_snapshot_ref: "perm_snapshot_771"
  memory_snapshot_ref: "mem_snapshot_219"

  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_agent_output_76"
    replay_mode: false
```

### 9.3 它返回什么结果：YAML 示例

```yaml
icdr_response:
  request_id: "req_icdr_410_00091"
  status: "conflict_detected"
  runtime_decision:
    type: "block_patch_until_resolution"
    reason_code: "PATCH_CONFLICTS_WITH_LOCKED_DECISION"
    severity: "blocking"

  controller_instruction:
    action: "pause_stage"
    next_step: "invoke_conflict_resolution_stage"
    target_stage_template: "decision_review_stage"
    allow_current_stage_continue: false

  normalized_objects:
    conflict_record:
      conflict_id: "conflict_045"
      conflict_type: "decision_state_patch_conflict"
      subject: "risk_level"
      left_ref: "decision_012"
      right_ref: "patch_stage_risk_022"
      severity: "blocking"

  emitted_events:
    - event_id: "evt_conflict_detected_045"
      event_type: "conflict_detected"

  state_patch_proposals:
    - patch_id: "patch_icdr_register_conflict_045"
      target_state: "registry_state"

  quality_gate_requests:
    - gate_id: "gate_conflict_resolution_045"
      gate_type: "conflict_resolution_gate"

  trace_record_ref: "trace_icdr_045"

  user_visible_summary:
    visible: true
    summary: "当前风险等级修改与已锁定决策冲突，需进入决策复核。"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                        | Controller 行为                           |
| ----------------------------- | --------------------------------------- |
| continue                      | 当前流程继续。                                 |
| continue_with_context_refresh | 调用 Context Manager 刷新 Context View 后继续。 |
| register_only                 | 仅提交 Registry Patch，不影响当前 Stage。         |
| request_quality_gate          | 调用 Quality Gate Arbiter。                |
| request_repair                | 调用对应 Service Agent 或 Repair Stage。      |
| block_patch                   | 阻止当前 State Patch 进入 Commit。             |
| pause_stage                   | 暂停当前 Stage，保留现场状态。                      |
| jump_to_review_stage          | 切换到预设 review / resolution Stage。        |
| degrade_stage_output          | 允许 Stage 结束，但 Output 标记 degraded。       |
| terminate_meeting             | 终止 Meeting，并生成失败摘要。                     |
| require_human_review          | 暂停自动流程，等待人工决策。                          |
| replay_mismatch               | Replay / Audit 标记异常，进入 Debug 流程。        |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                             |
| ----------------------- | ------------------------------------------------------------------------------ |
| 是否读取 Message            | 是，只读取结构化 Message。                                                              |
| 是否生成 Message            | 可以生成 system_message，例如“检测到阻断冲突”。                                               |
| 是否修改 Message            | 不修改原 Message，只通过引用关联。                                                          |
| 是否决定 Message Routing    | 不直接决定 Routing，但可建议 Controller 使用 review_scope / decision_scope。                |
| 是否影响 Message Visibility | 间接影响，通过 Context Manager 和 Visibility Rule。                                     |
| 是否影响 Message-to-Event   | 是，ICDR 可注册哪些 Message Type 会触发 issue_detected / decision_candidate_detected 事件。 |

Message 进入 ICDR 的典型路径：

```text
Agent Output
→ Agent Output Normalizer
→ Message
→ Message-to-Event
→ ICDR registers Issue / Conflict / Decision Candidate
```

Message 示例：

```yaml
message:
  message_id: "msg_128"
  message_type: "proposal_review"
  sender_agent_id: "agent_red_team"
  scope: "stage"
  content_refs:
    normalized_output_ref: "norm_882"
  extracted_objects:
    issue_candidates:
      - "issue_candidate_01"
    conflict_signals:
      - "conflict_signal_03"
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 issue_candidate_detected、conflict_signal_detected、decision_candidate_detected、patch_proposed、gate_failed 等。 |
| 是否发布 Event            | 是，发布 issue_registered、conflict_registered、decision_committed、decision_superseded 等。                              |
| 是否阻断 Event            | 不直接删除 Event，但可返回 block / pause 指令给 Controller。                                                                   |
| 是否重排 Event            | 不直接重排 Event Queue，但可建议 Controller 优先处理 blocking conflict。                                                        |
| 是否触发 Interrupt        | 是，严重冲突可触发 runtime_interrupt。                                                                                     |
| 是否交给 Event Service 处理 | 是，所有 Event 发布和消费都通过 Event Service。                                                                               |

典型 Event：

```yaml
event:
  event_type: "conflict_detected"
  source_module: "IssueConflictDecisionRegistry"
  severity: "blocking"
  subject_ref: "patch_stage_risk_022"
  conflict_id: "conflict_045"
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                                        |
| -------------------------------------- | ----------------------------------------------------------------------------------------- |
| 是否生成 Action                            | 是，可生成 request_decision_review、close_issue、waive_conflict、lock_decision 等 Action Proposal。 |
| 是否校验 Action                            | 是，校验 Action 是否与 open conflict、locked decision、permission rule 冲突。                         |
| 是否将 Event 转为 Action                    | 不直接做通用 Event-to-Action，但可为 registry event 生成 Action Proposal。                             |
| 是否判断 Action 是否越权                       | 是，但权限来源由 Permission Runtime 提供。                                                           |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，可返回 allow / block / require_review。                                                     |

Action Proposal 示例：

```yaml
action_proposal:
  action_id: "act_request_decision_review_045"
  action_type: "request_decision_review"
  source_module: "IssueConflictDecisionRegistry"
  target:
    conflict_id: "conflict_045"
  reason: "blocking conflict before state patch commit"
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                          |
| ------------------ | ------------------------------------------- |
| 是否生成 Patch         | 是，生成 Registry State Patch Proposal。         |
| 是否校验 Patch         | 是，校验其他 Patch 是否与决策锁、Issue 状态、Conflict 状态冲突。 |
| 是否合并 Patch         | 不直接合并业务 Patch，但可合并 Registry Patch。          |
| 是否回滚 Patch         | 不执行 rollback，但可标记需要 transaction rollback。   |
| 是否触发 Transaction   | 是，阻断级 Registry mutation 必须进入事务。             |
| 是否写入 Meeting State | 间接写入，如 meeting-level decision index。        |
| 是否写入 Stage State   | 间接写入，如 stage open issue index。              |
| 是否写入 Turn State    | Turn Mode 下写入 turn conflict summary。        |
| 是否写入 Agent State   | 一般不写，除非记录 agent-specific issue visibility。  |
| 是否写入 Context State | 通过 context_refresh_request 间接影响。            |
| 是否写入 Memory State  | 通过 Memory Commit Pipeline 间接影响。             |

State Patch 示例：

```yaml
state_patch_proposal:
  patch_id: "patch_icdr_register_issue_088"
  source_module: "IssueConflictDecisionRegistry"
  target_state: "stage_state.registry_index"
  operation: "append"
  path: "/registry/issues"
  value_ref: "issue_088"
  requires:
    permission_check: true
    conflict_check: true
    transaction: true
    trace_record: true
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

ICDR 不直接生成最终 Context View，但会影响 Context Refresh。

| 问题                         | 设计                                                                  |
| -------------------------- | ------------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，通过 context_refresh_request。                                       |
| 是否生成 Context View          | 不直接生成，由 Context Manager 生成。                                         |
| 是否裁剪上下文                    | ICDR 提供候选注入对象，Context Manager 根据 Budget / Visibility 裁剪。            |
| 是否使用 Context Budget        | 是，Issue / Decision 注入必须有预算，例如最多 5 个 open issue、3 个 active decision。 |
| 是否依赖 Visibility Permission | 是，未授权 Agent 不能看到隐藏冲突、内部决策或别的 Agent 私有认知。                            |
| 是否防止信息越界                   | 是，未确认 Decision 不作为事实注入，只能作为 candidate 或 unresolved issue 注入。        |
| 是否影响 Agent Invocation      | 是，可能改变 invocation_reason，例如“请针对 conflict_045 给出复核意见”。               |

Context 注入策略：

```yaml
context_injection_policy:
  max_open_issues: 5
  max_decisions: 3
  include_blocking_conflicts: true
  include_unconfirmed_candidates: false
  include_evidence_refs: "summary_only"
  respect_visibility_rule: true
  respect_agent_capability: true
```

示例 Context Refresh Request：

```yaml
context_refresh_request:
  reason: "registry_updated"
  target_agent_id: "agent_solution_owner"
  stage_id: "stage_decision_review"
  include:
    issue_ids: ["issue_088"]
    conflict_ids: ["conflict_045"]
    decision_ids: ["decision_012"]
  constraints:
    max_tokens: 1200
    visibility_scope: "stage_visible"
    hide_unconfirmed_private_notes: true
```

### 11.2 Memory

| 内容                | Memory 策略                                      |
| ----------------- | ---------------------------------------------- |
| 已采纳 Decision      | 可进入长期 Memory。                                  |
| 已关闭 Issue         | 重要问题的 resolution summary 可进入 Memory。           |
| 已解决 Conflict      | 只保存摘要、原因和最终裁决，不保存所有争论全文。                       |
| DecisionCandidate | 默认不进入 Memory，只进 Trace。                         |
| ConflictSignal    | 不进入 Memory，只进 Trace。                           |
| Waived Conflict   | 若影响 Final Output，需要进入 Memory 或 Output State。   |
| Degraded Reason   | 进入 Stage Output / Trace，是否入 Memory 取决于 policy。 |
| EvidenceRef       | 保存引用，不复制完整内容。                                  |

Memory Commit 时机：

```text
Stage 完成后
Final Output 前
Decision 被 locked 时
Issue 被 resolved 时
Conflict 被 resolved / waived 时
```

Memory Commit 失败处理：

| 情况                    | 处理                                            |
| --------------------- | --------------------------------------------- |
| 非关键 Memory 失败         | Stage 可继续，标记 memory_degraded。                 |
| 关键 Decision Memory 失败 | 写入 State 和 Trace 后继续，但 Final Output 标注记忆提交失败。 |
| Memory 不可用            | 降级为 Trace-only，不终止 Meeting。                   |

---

## 12. 和 Permission / Capability 的关系

ICDR 自身需要 Runtime 级权限，不继承 Participant Agent 权限。

### 权限检查范围

| 检查对象                   | 说明                                                                             |
| ---------------------- | ------------------------------------------------------------------------------ |
| Agent Capability       | Agent 是否有权提出 decision_candidate、close_issue_request、override_decision_request。 |
| Service Capability     | Service Agent 是否可执行 conflict resolution、decision validation。                   |
| Runtime Capability     | 当前 Runtime 是否允许自动锁定、自动 waive、自动降级。                                             |
| Visibility Permission  | Agent 是否可见某 Issue / Conflict / Decision。                                       |
| State Write Permission | Registry Patch 是否有权写入对应 State 层。                                               |
| Override Permission    | 是否可覆盖 locked decision。                                                         |

### 权限表

| 操作                | 所需权限                         | 失败处理                                 |
| ----------------- | ---------------------------- | ------------------------------------ |
| register_issue    | `registry.issue.write`       | 降级为 trace-only candidate。            |
| register_conflict | `registry.conflict.write`    | block 当前 mutation，写 Trace。           |
| propose_decision  | `registry.decision.propose`  | skip candidate，写 Trace。              |
| commit_decision   | `registry.decision.commit`   | require_quality_gate 或 human_review。 |
| lock_decision     | `registry.decision.lock`     | 决策可记录但不锁定，标记 degraded。               |
| override_decision | `registry.decision.override` | block，触发 override_gate。              |
| close_issue       | `registry.issue.close`       | 保持 open，Stage Completion Gate 可能失败。  |
| waive_conflict    | `registry.conflict.waive`    | block 或 require_human_review。        |
| inject_context    | `registry.context.inject`    | 不注入相关对象，写 Trace。                     |
| memory_commit     | `registry.memory.commit`     | 降级为 trace-only。                      |
| replay_audit      | `registry.audit.read`        | 拒绝审计请求。                              |

权限不足处理策略：

```text
block > require_human_review > degrade > skip > trace_only
```

具体取决于 severity 和 meeting_type policy。

---

## 13. 和 Quality Gate 的关系

ICDR 与 Quality Gate Arbiter 是协作关系：

```text
ICDR 提供结构化检查对象
Quality Gate Arbiter 做通过 / 失败 / 修复 / 降级 / No-Go 裁决
Controller 执行裁决结果
```

### Gate 表

| Gate                       | 检查内容                                                  | 触发时机                                | 失败处理                                 |
| -------------------------- | ----------------------------------------------------- | ----------------------------------- | ------------------------------------ |
| issue_validity_gate        | Issue 是否有 subject、scope、来源、严重级别。                      | Issue 登记前                           | reject candidate 或 repair。           |
| conflict_confirmation_gate | Conflict 是否真实存在，是否阻断。                                 | ConflictSignal 升级为 ConflictRecord 前 | 降级为 warning conflict。                |
| decision_evidence_gate     | Decision 是否有 evidence、assumption、reason。              | Decision commit 前                   | request_repair / block decision。     |
| decision_permission_gate   | 决策人或 Service 是否有权限。                                   | Decision commit / override 前        | block / human review。                |
| stage_open_issue_gate      | 当前 Stage 是否仍有 blocking open issue。                    | Stage 完成前                           | pause / review / degrade。            |
| conflict_resolution_gate   | Blocking conflict 是否被解决、waive 或 defer。                | Patch 提交前、Stage 完成前                 | block patch / pause stage。           |
| decision_consistency_gate  | 新 Decision 是否与已有 locked decision 冲突。                  | Decision commit 前                   | require_override / reject。           |
| context_pollution_gate     | 未确认 Decision 是否被当成事实注入 Context。                       | Agent 调用前                           | refresh context / block invocation。  |
| final_registry_gate        | Final Output 是否包含 unresolved issue 和 degraded reason。 | Final Output 前                      | repair final output / mark degraded。 |

### Gate 失败后的动作

| Gate 结果               | Runtime 行为                      |
| --------------------- | ------------------------------- |
| pass                  | 继续。                             |
| repairable_fail       | 调用 Repair Loop 或 Service Agent。 |
| degraded_pass         | 继续，但 Output 标记 degraded。        |
| no_go                 | 阻断 Stage 完成或 Patch 提交。          |
| human_review_required | 暂停自动流程。                         |
| terminate             | 终止 Meeting 并记录失败摘要。             |

---

## 14. 和 Trace / Replay / Audit 的关系

### 需要记录的 Trace

| Trace 内容                      | 粒度                   |
| ----------------------------- | -------------------- |
| ICDR 请求输入引用                   | 每次调用                 |
| Registry Snapshot Hash        | 每次关键判断               |
| Candidate 归一化结果               | 每个候选对象               |
| 去重 / 合并原因                     | 每次 merge             |
| Conflict 检测规则和结果              | 每个 ConflictSignal    |
| Decision 采纳原因                 | 每个 DecisionRecord    |
| Permission Snapshot           | 每次需要权限判断             |
| Quality Gate Request / Result | 每次 Gate              |
| State Patch Proposal 引用       | 每次 Registry Mutation |
| Controller Instruction        | 每次返回                 |
| 降级、阻断、中断原因                    | 每次异常路径               |
| Memory Commit 请求与结果           | 每次提交                 |

### Replay 如何复现

Replay 时使用：

```text
原始输入引用
+ registry_snapshot_before
+ policy_version
+ permission_snapshot
+ quality_gate_result
+ state_patch_result
+ registry_snapshot_after
```

如果 Replay 结果不一致，需要 Audit 标记：

```text
policy_version_mismatch
missing_input_ref
nondeterministic_service_result
permission_snapshot_changed
state_snapshot_mismatch
trace_corruption
```

### Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_icdr_045"
  module_name: "IssueConflictDecisionRegistry"
  meeting_id: "meeting_20260629_001"
  stage_id: "stage_risk_review"
  turn_id: "turn_03"
  trigger: "state_patch_pre_commit"

  input_refs:
    message_ref: "msg_8831"
    event_ref: "evt_action_proposed_119"
    action_proposal_ref: "act_update_risk_level_017"
    state_patch_proposal_ref: "patch_stage_risk_022"
    registry_snapshot_before: "icdr_snapshot_hash_v08"

  decision:
    decision_type: "block_patch_until_resolution"
    reason_code: "PATCH_CONFLICTS_WITH_LOCKED_DECISION"
    severity: "blocking"

  generated_objects:
    conflict_id: "conflict_045"
    event_id: "evt_conflict_detected_045"
    patch_proposal_id: "patch_icdr_register_conflict_045"

  permission:
    permission_snapshot_ref: "perm_snapshot_771"
    result: "allowed_to_register_conflict"

  quality_gate:
    requested_gate: "conflict_resolution_gate"
    gate_request_id: "gate_conflict_resolution_045"

  controller_instruction:
    action: "pause_stage"
    next_step: "invoke_conflict_resolution_stage"

  output_refs:
    registry_snapshot_after: "icdr_snapshot_hash_v09"

  degraded:
    is_degraded: false
    reason: null

  timestamp: "2026-06-29T16:20:13+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况                | 检测方式                           | 处理方式                                      | 是否中断 | 是否降级 | 是否写 Trace | 是否用户可见 |
| ------------------- | ------------------------------ | ----------------------------------------- | ---- | ---- | --------- | ------ |
| 输入缺失                | schema validation              | 返回 invalid_input，Controller 走 fallback。   | 视严重性 | 是    | 是         | 通常否    |
| 输出不合规               | response schema validation     | 丢弃输出，触发 repair 或 trace-only。              | 否    | 是    | 是         | 可选     |
| Message 无法解析        | 缺少 normalized_object           | 返回 require_normalization。                 | 否    | 否    | 是         | 否      |
| Event 无法处理          | unknown event_type             | 交给 Event Service fallback，ICDR skip。      | 否    | 是    | 是         | 否      |
| Action 越权           | Permission Runtime 拒绝          | block action，必要时 human review。            | 可能   | 否    | 是         | 可见     |
| State Patch 冲突      | conflict detector              | block patch，登记 ConflictRecord。            | 可能   | 否    | 是         | 可见     |
| Context 超预算         | Context Manager 返回 over_budget | 降低注入数量，只保留 blocking issue。                | 否    | 是    | 是         | 否      |
| Memory 写入失败         | Memory Commit Result failed    | 降级为 Trace-only，Output 标记 memory_degraded。 | 否    | 是    | 是         | 可选     |
| Quality Gate 失败     | Gate Result no_go              | repair、pause、degrade 或 terminate。         | 可能   | 可能   | 是         | 可见     |
| 并发冲突                | transaction version mismatch   | retry registry mutation 或 rollback。       | 否    | 可选   | 是         | 否      |
| 权限不足                | permission denied              | block / skip / human review。              | 可能   | 可能   | 是         | 可见     |
| Trace 写入失败          | trace service failed           | 尝试 fallback trace；关键路径可暂停。                | 可能   | 是    | 尝试        | 通常可见   |
| Runtime 超时          | timeout watchdog               | 返回 timeout_degraded，未提交 Patch rollback。   | 可能   | 是    | 是         | 可见     |
| Decision 缺少证据       | evidence gate failed           | request_repair，不允许 commit。                | 否    | 可选   | 是         | 可见     |
| Open Issue 未闭环      | stage gate 检测                  | 阻断 Stage 完成或 degraded complete。           | 可能   | 可能   | 是         | 可见     |
| Locked Decision 被覆盖 | decision lock 检测               | block patch，触发 override_gate。             | 可能   | 否    | 是         | 可见     |

---

## 16. 数据结构设计

### 16.1 IssueRecord

```yaml
issue_record:
  issue_id:
    type: string
    persistence: state-persisted
    description: "Issue 全局唯一 ID。"

  meeting_id:
    type: string
    persistence: state-persisted
    description: "所属 Meeting。"

  stage_id:
    type: string
    persistence: state-persisted
    description: "首次登记该 Issue 的 Stage。"

  turn_id:
    type: string | null
    persistence: state-persisted
    description: "Turn Mode 下的来源 Turn。"

  title:
    type: string
    persistence: state-persisted
    description: "问题短标题，供 Output 和 Debug 使用。"

  subject:
    type: string
    persistence: state-persisted
    description: "问题作用对象，例如 proposal.cost、risk.security、plot.timeline。"

  issue_type:
    type: enum
    values: ["missing_info", "risk", "ambiguity", "requirement_gap", "decision_needed", "quality_problem"]
    persistence: state-persisted
    description: "Issue 类型。"

  severity:
    type: enum
    values: ["info", "warning", "major", "blocking"]
    persistence: state-persisted
    description: "影响 Runtime 的严重级别。"

  status:
    type: enum
    values: ["proposed", "open", "in_review", "resolved", "deferred", "rejected", "superseded"]
    persistence: state-persisted
    description: "Issue 生命周期状态。"

  source_refs:
    type: array
    persistence: state-persisted
    description: "来源 Message / Event / Agent Output / Artifact 引用。"

  evidence_refs:
    type: array
    persistence: state-persisted
    description: "支撑该 Issue 的证据引用。"

  related_conflict_ids:
    type: array
    persistence: state-persisted
    description: "关联的 Conflict。"

  candidate_decision_ids:
    type: array
    persistence: state-persisted
    description: "用于解决该 Issue 的候选决策。"

  resolution_decision_id:
    type: string | null
    persistence: state-persisted
    description: "最终解决该 Issue 的 Decision。"

  visibility_scope:
    type: enum
    values: ["private", "stage", "meeting", "final_output"]
    persistence: state-persisted
    description: "可见范围。"

  trace_refs:
    type: array
    persistence: trace-only
    description: "相关 Trace 引用。"
```

### 16.2 ConflictRecord

```yaml
conflict_record:
  conflict_id:
    type: string
    persistence: state-persisted
    description: "Conflict 全局唯一 ID。"

  conflict_type:
    type: enum
    values:
      - "claim_conflict"
      - "decision_conflict"
      - "state_patch_conflict"
      - "permission_conflict"
      - "context_visibility_conflict"
      - "timeline_conflict"
      - "artifact_conflict"
    persistence: state-persisted
    description: "冲突类型。"

  subject:
    type: string
    persistence: state-persisted
    description: "冲突对象，例如 state.path、decision.scope、claim.subject。"

  left_ref:
    type: string
    persistence: state-persisted
    description: "冲突左侧对象引用。"

  right_ref:
    type: string
    persistence: state-persisted
    description: "冲突右侧对象引用。"

  severity:
    type: enum
    values: ["info", "warning", "major", "blocking"]
    persistence: state-persisted
    description: "冲突严重程度。"

  status:
    type: enum
    values: ["detected", "confirmed", "resolving", "resolved", "waived", "deferred"]
    persistence: state-persisted
    description: "冲突状态。"

  blocking_policy:
    type: enum
    values: ["non_blocking", "block_patch", "block_stage_completion", "block_final_output"]
    persistence: state-persisted
    description: "冲突对流程的阻断方式。"

  resolution_required:
    type: boolean
    persistence: state-persisted
    description: "是否必须解决。"

  resolution_decision_id:
    type: string | null
    persistence: state-persisted
    description: "解决该冲突的 Decision。"

  waived_by:
    type: string | null
    persistence: state-persisted
    description: "若被 waive，记录来源。"

  gate_result_refs:
    type: array
    persistence: trace-only
    description: "相关 Quality Gate 结果。"
```

### 16.3 DecisionRecord

```yaml
decision_record:
  decision_id:
    type: string
    persistence: state-persisted
    description: "Decision 全局唯一 ID。"

  decision_type:
    type: enum
    values: ["selection", "approval", "rejection", "defer", "override", "waive", "terminate", "stage_transition"]
    persistence: state-persisted
    description: "决策类型。"

  status:
    type: enum
    values: ["candidate", "accepted", "rejected", "locked", "superseded", "revoked"]
    persistence: state-persisted
    description: "决策状态。"

  decision_scope:
    type:
      meeting_id: string
      stage_id: string | null
      turn_id: string | null
      state_paths: array
      artifact_refs: array
      agent_scope: array
    persistence: state-persisted
    description: "决策影响范围。"

  outcome:
    type: object
    persistence: state-persisted
    description: "决策结果，例如选择方案 B、风险等级设为 high。"

  rationale:
    type: string
    persistence: memory-persisted
    description: "决策理由摘要，可进入 Memory。"

  resolves_issue_ids:
    type: array
    persistence: state-persisted
    description: "该决策关闭的问题。"

  resolves_conflict_ids:
    type: array
    persistence: state-persisted
    description: "该决策解决的冲突。"

  evidence_refs:
    type: array
    persistence: state-persisted
    description: "证据引用。"

  assumption_refs:
    type: array
    persistence: state-persisted
    description: "假设引用。"

  lock_policy:
    type:
      is_locked: boolean
      override_requires: string
      expires_at: string | null
    persistence: state-persisted
    description: "决策锁定策略。"

  created_by:
    type: string
    persistence: state-persisted
    description: "创建来源，可以是 Service、Controller 或 Human。"

  approved_by:
    type: string | null
    persistence: state-persisted
    description: "采纳者或采纳机制。"

  trace_refs:
    type: array
    persistence: trace-only
    description: "决策链路 Trace。"
```

### 16.4 RegistryRuntimeResult

```yaml
registry_runtime_result:
  result_id:
    type: string
    persistence: runtime-only
    description: "本次 ICDR 调用结果 ID。"

  status:
    type: enum
    values: ["ok", "registered", "conflict_detected", "blocked", "degraded", "failed"]
    persistence: runtime-only
    description: "调用状态。"

  controller_instruction:
    type: object
    persistence: runtime-only
    description: "给 Controller 的流程指令。"

  emitted_events:
    type: array
    persistence: trace-only
    description: "本次发布的事件引用。"

  state_patch_proposals:
    type: array
    persistence: runtime-only
    description: "Registry 变更 Patch Proposal。"

  quality_gate_requests:
    type: array
    persistence: runtime-only
    description: "需要触发的质量门禁请求。"

  memory_commit_requests:
    type: array
    persistence: runtime-only
    description: "需要提交到 Memory 的对象。"

  trace_record_ref:
    type: string
    persistence: trace-only
    description: "本次调用 Trace。"
```

---

## 17. API / Interface 设计

| API                                               | 输入                                                      | 输出                                         | 调用方                              | 失败处理                          |
| ------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------ | -------------------------------- | ----------------------------- |
| `compile_registry_policy(manifest)`               | Runtime Manifest、Meeting Type、Stage Template            | RegistryPolicy                             | Runtime Manifest Compiler        | 使用默认 policy，写 warning trace。  |
| `register_issue_candidate(input)`                 | IssueCandidate、MessageRef、StageRef                      | IssueRecord 或 merge result                 | Controller / Event Service       | 不合规则 reject candidate。        |
| `detect_conflicts(input)`                         | ActionProposal、PatchProposal、DecisionSnapshot、ClaimRefs | ConflictSignal / ConflictRecord            | Action Pipeline / State Pipeline | 检测失败则 block critical patch。   |
| `register_conflict(conflict_signal)`              | ConflictSignal、EvidenceRef、PermissionSnapshot           | ConflictRecord、PatchProposal               | Controller / ICDR runtime        | 权限不足则 trace-only。             |
| `propose_decision(candidate)`                     | DecisionCandidate、IssueRef、ConflictRef                  | DecisionCandidateRecord、GateRequest        | Decision Stage / Service Agent   | 缺证据则 request_repair。          |
| `commit_decision(decision_input)`                 | DecisionCandidate、GateResult、PermissionSnapshot         | DecisionRecord、PatchProposal、MemoryRequest | Controller                       | Gate 失败则 block 或 degraded。    |
| `validate_action_against_registry(action)`        | ActionProposal、RegistrySnapshot                         | allow/block/review                         | Action Pipeline                  | block 并生成 ConflictRecord。     |
| `validate_patch_against_decisions(patch)`         | StatePatchProposal、DecisionLockIndex                    | allow/block/override_required              | State Patch Pipeline             | block patch，触发 override_gate。 |
| `compile_stage_gate_input(stage_id)`              | StageState、RegistrySnapshot                             | QualityGateRequest                         | Stage Runtime                    | 无法编译则 Stage degraded。         |
| `build_context_registry_view(agent_id, stage_id)` | AgentId、VisibilityRule、Budget                           | ContextRefreshRequest                      | Agent Invocation Gateway         | 超预算则裁剪。                       |
| `close_issue(issue_id, resolution)`               | IssueId、DecisionRef、PermissionSnapshot                  | PatchProposal、MemoryRequest                | Controller / Decision Stage      | 权限不足则保持 open。                 |
| `audit_registry_transition(trace)`                | TraceRecord、SnapshotBefore/After                        | AuditResult                                | Trace Replay Audit               | 标记 replay_mismatch。           |

---

## 18. 与不同会议类型的适配

ICDR 不为每种会议重写逻辑，而是通过：

```text
Meeting Type Template
+ Stage Contract
+ Registry Policy
+ Quality Gate Profile
+ Decision Scope Rule
```

适配。

| 会议类型   | 该模块的作用                    | 特殊规则                                          | 输出影响                               |
| ------ | ------------------------- | --------------------------------------------- | ---------------------------------- |
| 创意推进   | 记录创意缺口、约束冲突、采纳方向。         | 不宜过早阻断，更多使用 deferred issue。                   | 输出包含已采纳创意方向和未解决风险。                 |
| 方案评审   | 管理评审问题、风险冲突、通过/拒绝决策。      | blocking issue 必须闭环后才能通过。                     | Stage Output 必须列出通过理由、反对意见和决策记录。   |
| 红队挑战会议 | 登记攻击点、漏洞、反驳冲突和修复决策。       | 红队 conflict 默认高优先级，不可静默 waive。                | 输出包含未修复风险和降级说明。                    |
| 剧情推演   | 管理剧情矛盾、时间线冲突、角色动机决策。      | timeline_conflict 不能直接覆盖，需分支或修复。              | 输出包含剧情一致性说明。                       |
| 决策会议   | 作为核心模块管理议题、候选方案、冲突和最终决策。  | 每个关键 Issue 必须有 accepted/deferred/rejected 结论。 | Final Output 直接引用 Decision Ledger。 |
| 历史人物扮演 | 记录史实冲突、角色认知冲突、演绎决策。       | 区分历史事实 vs 角色认知，防止认知越界。                        | 输出标注史实依据和演绎假设。                     |
| 沙盒推演   | 记录世界状态冲突、规则冲突、行动决策。       | State Patch Conflict 需要强阻断。                   | 输出包含世界状态变更依据。                      |
| 头脑风暴   | 轻量登记 idea issue、冲突点和筛选决策。 | 冲突多为 non_blocking，避免压制发散。                     | 输出包含候选池、采纳标准、待探索问题。                |
| 小说人物模拟 | 管理人物认知、关系、时间线、行为决策冲突。     | 认知边界冲突必须阻断，防止角色知道不该知道的信息。                     | 输出包含人物行为决策依据。                      |
| 宣发方案评价 | 管理目标受众、渠道、预算、风险和决策。       | 合规/品牌风险可设为 blocking。                          | 输出包含推荐方案、否决项和风险残留。                 |

最依赖 ICDR 的会议类型：

```text
决策会议
方案评审
红队挑战会议
沙盒推演
小说人物模拟
```

---

## 19. 运行示例

### 示例 1：正常路径：方案评审中登记 Issue 并形成 Decision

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
meeting_type: "方案评审"
stage_id: "stage_feasibility_review"
agent_output:
  agent_id: "agent_finance_reviewer"
  normalized_objects:
    issue_candidates:
      - subject: "proposal.budget"
        issue_type: "risk"
        severity: "major"
        title: "预算估算缺少人力成本"
    decision_candidates:
      - outcome: "方案可继续，但需补充人力成本估算"
        resolves_subject: "proposal.budget"
        evidence_refs: ["msg_finance_001", "artifact_budget_sheet_v2"]
```

#### 当前 Stage

```text
Stage: 可行性评审
目标: 判断当前方案是否可进入下一阶段
Completion Gate: major issue 必须 resolved 或 deferred
```

#### 触发该模块的原因

```text
Agent 输出后，Normalizer 提供了 issue_candidate 和 decision_candidate。
Controller 调用 ICDR 登记并检查是否影响 Stage 完成。
```

#### 模块处理过程

1. 校验 IssueCandidate 合规。
2. 生成 canonical_key，发现没有重复 Issue。
3. 注册 IssueRecord：`issue_budget_001`。
4. 登记 DecisionCandidate：`decision_candidate_budget_001`。
5. 触发 decision_evidence_gate，证据存在，Gate 通过。
6. 检查权限，finance reviewer 只能 propose，不能 commit。
7. Controller 调用 decision service 或 Stage owner 采纳该决策。
8. ICDR commit DecisionRecord：`decision_budget_001`。
9. 关闭 Issue：`issue_budget_001 -> resolved`。
10. 生成 Memory Commit Request。

#### 输出对象

```yaml
icdr_response:
  status: "registered_and_resolved"
  issue_record:
    issue_id: "issue_budget_001"
    status: "resolved"
  decision_record:
    decision_id: "decision_budget_001"
    status: "accepted"
    outcome: "方案可继续，但需补充人力成本估算"
  controller_instruction:
    action: "continue_with_context_refresh"
```

#### 对 Controller 的影响

```text
Controller 不需要暂停 Stage。
Controller 调用 Context Manager，将该决策注入后续 Agent Context。
Stage Completion Gate 可通过。
```

#### 对 State / Memory / Trace 的影响

| 对象            | 影响                                               |
| ------------- | ------------------------------------------------ |
| Stage State   | 增加 resolved issue 索引。                            |
| Meeting State | 增加 accepted decision 索引。                         |
| Memory        | 记录“预算评审决策摘要”。                                    |
| Trace         | 记录 Issue 登记、Gate 通过、Decision commit、Issue close。 |

#### 最终结果

```text
Stage Output 中出现：
- 已发现问题：预算估算缺少人力成本。
- 处理结果：已采纳补充约束，不阻断进入下一 Stage。
- 决策：方案可继续，但需补充人力成本估算。
```

---

### 示例 2：异常 / 冲突 / 降级路径：State Patch 与 Locked Decision 冲突

#### 输入

```yaml
meeting_type: "沙盒推演"
stage_id: "stage_world_update"
state_patch_proposal:
  patch_id: "patch_world_093"
  path: "/world_state/city_status"
  new_value: "destroyed"
  source_agent_id: "agent_event_generator"

registry_snapshot:
  decisions:
    - decision_id: "decision_city_012"
      status: "locked"
      outcome:
        city_status: "protected"
      lock_policy:
        is_locked: true
        override_requires: "world_master_or_human_review"
```

#### 当前 Stage

```text
Stage: 世界状态更新
目标: 根据事件推进世界状态
规则: 已锁定世界状态不可由普通事件 Agent 覆盖
```

#### 触发该模块的原因

```text
State Patch 提交前，State Patch Pipeline 调用 ICDR 做 decision lock conflict check。
```

#### 模块处理过程

1. 读取 Patch 目标路径：`/world_state/city_status`。
2. 查询 DecisionLockIndex，发现该路径被 `decision_city_012` 锁定。
3. 检查 source_agent capability：`agent_event_generator` 无 override 权限。
4. 生成 ConflictRecord：`conflict_city_093`。
5. 发布 Event：`conflict_detected`。
6. 返回 Controller Instruction：`block_patch` + `jump_to_review_stage`。
7. 生成 State Patch Proposal：只登记 conflict，不提交原业务 Patch。
8. 触发 Quality Gate：`decision_override_gate`。
9. Stage 暂停，进入 World State Review Stage。

#### 输出对象

```yaml
icdr_response:
  status: "blocked"
  runtime_decision:
    type: "block_patch"
    reason_code: "LOCKED_DECISION_OVERRIDE_DENIED"
  conflict_record:
    conflict_id: "conflict_city_093"
    conflict_type: "state_patch_conflict"
    severity: "blocking"
    left_ref: "decision_city_012"
    right_ref: "patch_world_093"
  controller_instruction:
    action: "jump_to_review_stage"
    target_stage_template: "world_state_review"
  state_patch_proposals:
    - patch_id: "patch_register_conflict_city_093"
```

#### 对 Controller 的影响

```text
Controller 阻止原 Patch Commit。
Controller 暂停当前 Stage。
Controller 调用 review Stage 或 human review。
```

#### 对 State / Memory / Trace 的影响

| 对象             | 影响                     |
| -------------- | ---------------------- |
| World State    | 未被修改，避免污染。             |
| Registry State | 新增 blocking conflict。  |
| Stage State    | 标记 paused_by_conflict。 |
| Memory         | 暂不写入，等待冲突解决。           |
| Trace          | 记录 Patch 被阻断、权限不足、锁冲突。 |

#### 最终结果

```text
系统没有让普通 Agent 覆盖已锁定世界状态。
Stage Output 标记：
- 当前世界状态更新被阻断。
- 原因：与已锁定决策冲突。
- 需要进入复核 Stage。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只保留最核心能力：

| 能力                      | 说明                                                           |
| ----------------------- | ------------------------------------------------------------ |
| IssueRecord 登记          | 支持 open/resolved/deferred 三种状态。                              |
| ConflictRecord 登记       | 支持 claim_conflict、state_patch_conflict、decision_conflict 三类。 |
| DecisionRecord 登记       | 支持 candidate/accepted/rejected/locked。                       |
| Patch 提交前冲突检查           | 防止已锁定决策被覆盖。                                                  |
| Stage 完成前 open issue 检查 | blocking issue 未闭环则阻断或 degraded。                             |
| Context 注入摘要            | 给 Agent 注入 open issue 和 accepted decision。                   |
| Trace 记录                | 每次 registry mutation 必须有 trace。                              |
| 简单权限检查                  | propose / commit / override 三类权限。                            |
| 简单 Quality Gate         | evidence 存在、blocking conflict 关闭、open issue 处理。              |

### 20.2 MVP 可以不做

| 延后能力                      | 原因                              |
| ------------------------- | ------------------------------- |
| 多分支 Timeline              | 复杂度高，先做单主线。                     |
| 自动语义冲突深度推理                | 先依赖 Normalizer / Service Agent。 |
| 可视化 Conflict Graph        | 后续 Debug 工具。                    |
| 复杂 Decision Matrix        | 可先用 Artifact 引用。                |
| 自动 rollback 历史决策          | MVP 只支持 supersede，不做深 rollback。 |
| 跨 Meeting Decision Memory | 先限制在单 Meeting。                  |
| 并发高级锁                     | 先用 optimistic version。          |
| Human Review UI           | 先用 controller_instruction 表示。   |

### 20.3 MVP 数据结构

```yaml
mvp_issue:
  issue_id: string
  subject: string
  severity: "warning" | "blocking"
  status: "open" | "resolved" | "deferred"
  source_refs: string[]
  resolution_decision_id: string | null

mvp_conflict:
  conflict_id: string
  conflict_type: "claim_conflict" | "decision_conflict" | "state_patch_conflict"
  severity: "warning" | "blocking"
  status: "open" | "resolved" | "waived"
  left_ref: string
  right_ref: string

mvp_decision:
  decision_id: string
  status: "candidate" | "accepted" | "rejected" | "locked"
  outcome: object
  evidence_refs: string[]
  resolves_issue_ids: string[]
  resolves_conflict_ids: string[]
  locked_state_paths: string[]
```

### 20.4 MVP Runtime 流程

```text
Agent Output Normalized
→ ICDR register issue / decision candidate
→ Controller continues

Action / Patch Proposed
→ ICDR checks locked decision conflict
→ allow or block

Stage Completion
→ ICDR checks open blocking issue/conflict
→ pass / degraded / block

Decision Accepted
→ ICDR creates DecisionRecord
→ State Patch Proposal
→ Transaction Commit
→ Trace
```

### 20.5 MVP 验收标准

| 验收项                | 标准                                                     |
| ------------------ | ------------------------------------------------------ |
| Issue 可登记          | Agent 输出中的结构化 IssueCandidate 能变成 IssueRecord。          |
| Conflict 可阻断 Patch | 与 locked decision 冲突的 Patch 不会进入 State Commit。         |
| Decision 可关闭 Issue | Accepted Decision 能把 Issue 标记为 resolved。               |
| Stage Gate 生效      | Blocking open issue 会阻止 Stage 正常完成或标记 degraded。        |
| Context 不污染        | 未 accepted 的 DecisionCandidate 不会作为事实注入 Agent Context。 |
| Trace 可回放          | 任一 Decision 可以追踪到来源 Message、Evidence、Gate、Permission。  |
| 权限可控               | 无 override 权限不能覆盖 locked decision。                     |
| 降级可见               | Stage Output 能显示 unresolved issue / conflict。          |

---

## 21. 完整版扩展方向

| 方向              | 扩展设计                                                             |
| --------------- | ---------------------------------------------------------------- |
| 并发              | 引入 registry version、optimistic lock、conflict key、merge strategy。 |
| 分支 Timeline     | 每个 Decision / Issue 带 timeline_id，支持 branch-specific decision。   |
| 多候选方案           | DecisionCandidateSet、scoring matrix、comparison artifact。         |
| 回滚              | Decision revocation、Patch rollback linkage、impact scope。         |
| 权限系统            | 细粒度 close/waive/override/lock 权限。                                |
| 可视化调试           | Issue Map、Conflict Graph、Decision Ledger UI。                     |
| Replay          | 确定性 replay policy、snapshot hash、mutation log。                    |
| 审计              | 检查未授权决策、证据缺失、Gate 被跳过、Trace 不完整。                                 |
| 质量门禁            | 与 Quality Gate Arbiter 深度集成，支持 repair loop。                      |
| Memory Commit   | 决策摘要压缩、长期策略记忆、跨 Meeting 决策索引。                                    |
| Trace 压缩        | 对大量候选和冲突做摘要 Trace，保留关键证据引用。                                      |
| Artifact 管理     | 决策矩阵、冲突图、证据包进入 Artifact Store。                                   |
| Runtime Patch   | 当决策变化时，生成 runtime patch 影响后续 Stage。                              |
| Impact Analysis | Decision supersede 或 revoke 时分析受影响 State、Memory、Output。          |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐形态：

```text
Runtime Component + Policy Service + Registry Store
```

不推荐做成单独 Agent，因为它必须是确定性、可审计、可事务化的 Runtime 组件。

### 22.2 是否需要独立服务

| 问题          | 建议                                    |
| ----------- | ------------------------------------- |
| 是否独立服务      | MVP 可内嵌 Runtime；复杂系统可独立服务。            |
| 是否持久化       | 必须持久化 Registry State 和 Trace。         |
| 是否缓存        | 可缓存 active issue、decision lock index。 |
| 是否事件驱动      | 是，订阅 Event Service。                   |
| 是否事务        | 必须，特别是 conflict / decision / lock。    |
| 是否异步        | Memory Commit、Artifact 生成、Audit 可异步。  |
| 是否测试桩       | 必须，用于模拟 Gate、Permission、Patch 冲突。     |
| 是否可视化 Debug | 完整版需要，MVP 可先输出 JSON Trace。            |

### 22.3 推荐工程结构

```text
/modules/issue-conflict-decision-registry/
  index.ts
  types.ts
  runtime.ts
  registry-store.ts
  policy.ts
  compiler.ts
  validator.ts
  normalizer-adapter.ts
  conflict-detector.ts
  decision-lock.ts
  gate-adapter.ts
  permission-adapter.ts
  context-adapter.ts
  memory-adapter.ts
  trace.ts
  audit.ts
  errors.ts
  tests/
    register-issue.test.ts
    detect-conflict.test.ts
    commit-decision.test.ts
    stage-gate.test.ts
    patch-lock.test.ts
    replay-audit.test.ts
```

### 22.4 模块内部职责拆分

| 文件                      | 职责                                                |
| ----------------------- | ------------------------------------------------- |
| `types.ts`              | 定义 IssueRecord、ConflictRecord、DecisionRecord 等类型。 |
| `policy.ts`             | 定义不同会议类型的 Registry Policy。                        |
| `compiler.ts`           | 从 Runtime Manifest 编译 Registry Policy。            |
| `registry-store.ts`     | Registry 状态读写接口，不直接越过 State Pipeline。             |
| `conflict-detector.ts`  | 冲突检测规则。                                           |
| `decision-lock.ts`      | 决策锁、覆盖规则。                                         |
| `gate-adapter.ts`       | 调用 Quality Gate Arbiter。                          |
| `permission-adapter.ts` | 调用 Permission Runtime。                            |
| `context-adapter.ts`    | 生成 Context Refresh Request。                       |
| `memory-adapter.ts`     | 生成 Memory Commit Request。                         |
| `trace.ts`              | 记录调用和 mutation trace。                             |
| `audit.ts`              | Replay / Audit 检查。                                |

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                              |
| ----------------------------------------- | ---- | --------------------------------------------------------------- |
| Stage-driven                              | 是    | ICDR 在 Stage 启动前、执行中、完成前参与流程，不驱动自由聊天。                           |
| Controller 轻量调度                           | 是    | Controller 只调用 ICDR 并解释 controller_instruction，不内置冲突/决策规则。      |
| Service / Participant 分离                  | 是    | ICDR 是 Runtime Component / Policy Service，不是 Participant Agent。 |
| Agent Output 不直写 State                    | 是    | Agent 输出必须先 Normalize，再进入 Message/Event/Action/Patch Pipeline。  |
| Message / Event / Action / State Patch 分层 | 是    | ICDR 明确读取、生成、校验各层对象，但不混用。                                       |
| Context 动态刷新且不污染                          | 是    | 未确认 Decision 不作为事实注入，Context 由 Context Manager 裁剪。              |
| Permission / Capability 受控                | 是    | close、commit、override、lock、waive 均需权限。                          |
| Quality Gate 过程化                          | 是    | Issue、Conflict、Decision、Stage Completion、Final 前均有 Gate。        |
| Trace / Replay 可用                         | 是    | 每次 registry mutation 都记录输入、输出、权限、Gate、决策原因。                     |
| Memory Commit 受控                          | 是    | 只有稳定 Decision / resolved Issue 摘要进入 Memory Commit Pipeline。     |
| 可降级、可中断、可回滚                               | 是    | 支持 block、pause、degrade、human review、transaction rollback。       |
| 可工程落地                                     | 是    | 给出了数据结构、API、运行流程、MVP、工程目录和验收标准。                                 |

---

# 总结

`410_Issue Conflict Decision Registry` 的核心不是“让系统更会讨论”，而是让系统在多 Agent 输出中形成一条可控的结构化主线：

```text
问题被提出
→ 冲突被发现
→ 候选决策被登记
→ 证据和权限被检查
→ 决策被采纳或拒绝
→ State 受控更新
→ Memory 受控沉淀
→ Trace 可回放
→ Output 可解释
```

它是 Multi-Agent Meeting System 从“多角色表达系统”升级为“可工程化 Runtime”的关键模块之一。
