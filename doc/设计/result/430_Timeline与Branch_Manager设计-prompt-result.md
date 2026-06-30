下面是完整的 **430_Timeline 与 Branch Manager 设计模块文档**。

# 430_Timeline 与 Branch Manager 设计

## 1. 模块一句话定义

**Timeline 与 Branch Manager 是 Multi-Agent Meeting Runtime 中负责维护“时间顺序、因果顺序、分支隔离、分支合并、分支回滚与分支审计”的 Runtime Component + Policy Service + Branch State Store，用来保证多 Agent 推演、候选方案、剧情分支、沙盒实验和决策路径不会互相污染，并能被 Controller 以 Stage-driven 方式安全调度。**

它解决的核心问题不是“让 Agent 讨论更多可能性”，而是：

```text
在可控 Runtime 中，让多个可能路径可以被创建、执行、比较、合并、回滚和审计。
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Timeline / Branch Manager 的后果                                             |
| ----------------------------- | ---------------------------------------------------------------------------- |
| 流程控制问题                        | Stage 只能线性推进，无法安全支持“候选方案 A/B/C 并行推演”“剧情多分支”“红队反事实路径”“沙盒模拟”等复杂流程。             |
| Agent 输出不可控问题                 | Agent 可能在一个分支中提出假设，但后续 Agent 在主线中误把它当作事实使用。                                  |
| State 污染问题                    | 分支内的 State Patch 可能错误写入 Meeting State 主线，导致“未确认方案”“反事实推演”“失败实验”污染正式状态。       |
| Message / Event / Action 混乱问题 | 一个分支内产生的 Message、Event、Action 如果没有 branch_scope，会被错误路由到其他 Stage、其他 Turn 或主线。 |
| Context 污染问题                  | Agent 在分支 B 中不应看到分支 A 的私有信息；剧情推演中角色不应知道未来分支事件。                               |
| Trace / Replay 不可用问题          | 没有分支索引和因果链，Replay 时无法重建“某个结论来自哪条分支、哪次 fork、哪次 merge”。                        |
| 质量门禁缺失问题                      | 分支结果可能未经比较、验证、冲突检测就被合并进 Final Output。                                        |
| 工程扩展困难问题                      | 未来想支持沙盒、回滚、并行候选、决策树、剧情树、仿真树时，会在 Controller、State、Memory、Trace 中到处打补丁。        |

### 2.2 它解决的核心矛盾

| 系统矛盾                    | Timeline / Branch Manager 的解决方式                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime   | Agent 只能提出“分支意图”或“候选路径”，最终由模块生成结构化 Branch Operation、Event、Action Proposal 和 State Patch Proposal。 |
| Agent 自主性 vs 系统可控性      | Agent 可以建议 fork / merge / compare，但不能直接创建分支或写入主线。                                                 |
| 流程灵活性 vs 状态一致性          | 支持多路径探索，但每条路径都有 branch_id、timeline_cursor、state_overlay 和 commit policy。                          |
| 上下文充分性 vs 认知隔离          | Context View 按 branch_scope、time_scope、visibility_scope 裁剪，避免跨分支污染。                               |
| 并发执行 vs 事务安全            | 分支可并行执行，但合并必须经过 Permission、Conflict、Quality Gate、Transaction。                                     |
| 质量判断 vs Controller 轻量化  | Controller 只调用模块获取 branch decision，不内置所有分支策略。                                                     |
| 沙盒试验 vs 正式结论            | sandbox branch 默认不能写主线，必须 promote 后才能影响正式 Output。                                                 |
| Replay 审计 vs Runtime 性能 | Runtime 只保存 branch operation、input refs、output refs、patch refs、decision reason，而不是保存所有冗余上下文。      |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

Timeline 与 Branch Manager 横跨多个层，但它的主定位是：

```text
Runtime Kernel 层
+ State Management 层
+ Context Management 层
+ Trace / Audit 层
+ Quality Gate 层
+ Permission / Capability 层
```

它不是 Participant Agent，也不应该是具体会议角色。

推荐定位：

```text
TimelineBranchManager:
  type: Runtime Component
  sub_type:
    - Policy Service
    - Branch Registry
    - Timeline Store
    - Branch State Overlay Manager
    - Replay Index Provider
```

### 3.2 和系统对象的关系

| 对象                               | 关系                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Stage 启动前、分支创建、分支切换、分支合并、Stage 完成前调用本模块；本模块返回 controller_instruction。                 |
| Runtime Kernel                   | Runtime Kernel 持有全局 timeline registry，保证 branch operation 在事务和 trace 中可复现。                         |
| Stage Runtime                    | Stage Runtime 使用 branch_scope 决定当前 Stage 在主线、候选分支、沙盒分支还是回滚分支中运行。                                   |
| Turn Runtime                     | Turn Mode 中每轮 Turn 可以绑定 branch_id；多候选 Turn 可以自动 fork 多个 branch。                                    |
| Agent Invocation Gateway         | Gateway 在调用 Agent 前向本模块查询 branch-aware context boundary，防止跨分支上下文污染。                                |
| Agent Output Normalizer          | Normalizer 将 Agent 输出中的“另开一条路线”“假设 A”“如果 B”规范化为 branch_candidate_message 或 branch_action_proposal。 |
| Message System                   | Message 需要携带 timeline_id、branch_id、branch_visibility、causal_parent_refs。                           |
| Event Service                    | Branch 创建、切换、冻结、合并、回滚、冲突都会发布 Event。                                                                |
| Action Pipeline                  | fork_branch、merge_branch、promote_branch、rollback_branch 等都是 Action Proposal，不允许直接执行。               |
| State Management Agent           | 真正写入 State Patch 的执行者；本模块只生成或校验 branch-scoped patch proposal。                                      |
| Memory System                    | 分支内 Memory 默认隔离；只有被合并或被标记为 reusable insight 的内容才可进入主线 Memory。                                      |
| Context Manager                  | Context Refresh 时必须根据 branch_scope 和 time_cursor 裁剪上下文。                                            |
| Quality Gate Arbiter             | 分支合并、分支提升、分支输出进入 Final Output 前必须触发 Quality Gate。                                                  |
| Trace Replay Audit               | 本模块为 Replay 提供 branch graph、timeline cursor、fork point、merge point、patch lineage。                  |
| Permission Runtime               | 检查谁能创建分支、切换分支、合并分支、读取其他分支、回滚主线。                                                                    |
| Artifact Store / Object Registry | 分支产物、候选方案、剧情树、决策树、模拟结果作为 Artifact 引用存储，不直接塞入 State。                                                |

---

## 4. 模块核心职责

| 职责                    | 说明                                                        | 输入                                                      | 输出                                         | 触发时机                                      | 下游影响                                        |
| --------------------- | --------------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------ | ----------------------------------------- | ------------------------------------------- |
| Timeline 初始化          | 为 Meeting 创建主 timeline 和 root branch                      | meeting_id、meeting_type、manifest                        | timeline_record、root_branch                | Meeting 创建 / Runtime Manifest 编译后         | 决定后续所有 State、Message、Event 的默认 branch_scope |
| Branch 创建决策           | 判断是否允许从当前节点 fork 新分支                                      | branch_action_proposal、permission_snapshot、stage_policy | branch_creation_decision                   | Agent 输出后 / Stage 策略触发 / 用户显式要求           | 影响 Stage 是否进入多路径执行                          |
| Branch Scope 绑定       | 为 Stage / Turn / Agent Invocation 绑定 branch_id            | stage_id、turn_id、agent_id、branch_policy                 | branch_execution_scope                     | Stage 启动前 / Turn 启动前 / Agent 调用前          | 影响 Context View、Message Routing、State Patch |
| 时间与因果游标维护             | 维护 timeline_cursor、causal_cursor、logical_time、story_time  | latest_event、state_patch_refs、trace_context             | updated_cursor_patch                       | Event Commit 后 / State Commit 后           | 保证 Replay 和因果审计可用                           |
| Branch 隔离             | 限制分支内 Message、Context、State Patch、Memory 不污染其他分支          | current_context_view、visibility_rule、branch_policy      | context_boundary、visibility_filter         | Agent 调用前 / Context Refresh 时             | 防止认知越界、历史越界、分支越界                            |
| Branch Merge 评估       | 判断分支是否可合并到父分支或主线                                          | branch_output、conflict_report、quality_result            | merge_decision、merge_patch_proposal        | Stage 完成前 / Candidate 比较后                 | 决定 State 是否被更新，Output 是否采用                  |
| Branch Promotion      | 将 sandbox / candidate branch 提升为 active 或 accepted branch | branch_id、promotion_reason、quality_gate_result          | promote_branch_action、state_patch_proposal | 决策 Stage / Final Output 前                 | 影响主线后续 Stage 输入                             |
| Branch Rollback       | 将某分支或主线回滚到 checkpoint                                     | rollback_request、trace_context、transaction_snapshot     | rollback_instruction、rollback_patch        | Conflict / No-Go / 用户中断 / Runtime Patch 后 | 影响 State Transaction 与 Replay               |
| Branch Diff / Compare | 比较多个分支的输出、状态差异、风险、证据                                      | branch_ids、artifact_refs、state_snapshots                | branch_diff_report                         | 多候选 Stage 完成后                             | 支持决策、质量门禁、Final Output                      |
| 分支输出结构化               | 将分支结果整理为 Branch Output / Candidate Output                 | branch_trace、stage_output_refs、claim_refs               | branch_output_object                       | Stage 完成前                                 | 进入 Stage Output、Final Output、Artifact       |
| 分支事件发布                | 发布 branch_created、branch_switched、branch_merged 等事件       | branch_operation_result                                 | event                                      | 任意 branch operation 后                     | Event Service 触发后续 Action / Trace           |
| Replay 索引维护           | 记录分支图、fork/merge/rollback lineage                         | operation_input、operation_output                        | trace_record、branch_graph_index            | 每次 branch operation                       | 支持审计和调试                                     |

---

## 5. 模块不负责什么

| 不负责事项              | 应交给谁                                                | 原因                                                                |
| ------------------ | --------------------------------------------------- | ----------------------------------------------------------------- |
| 不负责决定会议整体流程        | Meeting Controller / Runtime Manifest Compiler      | 本模块只管理 timeline 和 branch，不负责编排完整 Stage 流程。                        |
| 不负责解析自然语言 Agent 输出 | Agent Output Normalizer                             | 自然语言到结构化 Message 的解析属于协议层。                                        |
| 不负责直接写 State       | State Management Agent / State Transaction Pipeline | State 修改必须走 Patch Proposal → Permission → Conflict → Transaction。 |
| 不负责最终质量裁决          | Quality Gate Arbiter                                | 本模块可以请求 Gate，但不应替代统一质量仲裁。                                         |
| 不负责权限策略定义          | Permission Runtime / Capability Registry            | 本模块只调用权限检查，不定义所有权限体系。                                             |
| 不负责 Memory 摘要生成    | Memory Commit Pipeline                              | 本模块只标记哪些 branch result 可提交 Memory。                                |
| 不负责 Artifact 存储    | Artifact Store / Object Registry                    | 分支产物只保存引用，不直接保存大对象。                                               |
| 不负责 Agent 调用       | Agent Invocation Gateway / Scheduler                | 本模块只提供 branch_scope 和上下文边界。                                       |
| 不负责业务会议类型的具体分支策略内容 | Meeting Type Template / Branch Policy               | 例如剧情推演如何分叉、决策会议如何比较，需要由模板配置。                                      |
| MVP 不负责复杂自动合并算法    | 后续 Full Version                                     | MVP 可只支持 manual / policy-based merge，避免过早复杂化。                     |

不能让它做成“万能流程控制器”，否则会和 Controller、State Pipeline、Quality Gate、Permission Runtime 严重耦合。

---

## 6. 核心概念与数据对象

| 概念                         | 定义                                                          | 作用                                       | 生命周期                     | 是否入 State          | 是否入 Memory | 是否进入 Trace | 是否用户可见             |
| -------------------------- | ----------------------------------------------------------- | ---------------------------------------- | ------------------------ | ------------------ | ---------- | ---------- | ------------------ |
| Timeline                   | 一次 Meeting 内的时间与因果主结构                                       | 管理 root branch、logical time、branch graph | Meeting 生命周期             | 是，Meeting State 引用 | 否          | 是          | 通常不可见，可在 Debug 中可见 |
| Branch                     | Timeline 下的一条可执行路径                                          | 支持候选方案、沙盒、剧情分支、反事实路径                     | 从 fork 到 merge/archive   | 是                  | 视情况        | 是          | 可配置                |
| Root Branch                | 默认主线分支                                                      | 正式状态和最终输出默认来源                            | 全程存在                     | 是                  | 是          | 是          | 可见                 |
| Active Branch              | 当前 Stage / Turn 正在执行的分支                                     | 决定 Context、Message、Patch 的 scope         | 动态变化                     | 是                  | 否          | 是          | Debug 可见           |
| Fork Point                 | 分支创建时的来源节点                                                  | 支持回放、比较和回滚                               | 持久化                      | 是                  | 否          | 是          | Debug 可见           |
| Merge Point                | 分支合并到目标分支的位置                                                | 记录分支结果如何影响主线                             | 持久化                      | 是                  | 视结果        | 是          | 可在总结中展示            |
| Timeline Cursor            | 当前执行的逻辑时间位置                                                 | 保证顺序和因果一致性                               | 随 Event / Patch 更新       | 是                  | 否          | 是          | 不直接可见              |
| Causal Cursor              | 当前对象依赖的因果父节点集合                                              | 支持 Replay 和冲突检测                          | 随 Message/Event/Patch 更新 | 是                  | 否          | 是          | 不直接可见              |
| Branch Policy              | 分支创建、执行、合并、可见性的策略                                           | 控制不同会议类型的适配                              | Template 生命周期            | 是，配置引用             | 否          | 是          | 不直接可见              |
| Branch Operation           | fork / switch / merge / promote / rollback / archive 等结构化操作 | 分支行为的 Runtime 原子对象                       | 操作执行期间 + Trace           | 可写操作结果             | 否          | 是          | Debug 可见           |
| Branch State Overlay       | 分支相对父分支的状态增量                                                | 避免复制完整 State                             | Branch 生命周期              | 是                  | 否          | 是          | 不直接可见              |
| Branch Output              | 分支在 Stage / Turn / Meeting 维度产生的结构化输出                       | 支持比较、合并、Final 引用                         | 分支完成后                    | 是，Output State 引用  | 视情况        | 是          | 可见                 |
| Branch Diff Report         | 多分支之间差异报告                                                   | 支持决策、评审和质量门禁                             | 比较时生成                    | 可选                 | 可选         | 是          | 可见                 |
| Branch Visibility Boundary | 分支上下文可见边界                                                   | 防止跨分支污染                                  | Context Refresh 时生成      | 否，runtime-only     | 否          | 是          | 不直接可见              |
| Branch Quality Result      | 分支质量检查结果                                                    | 决定是否 merge / promote / archive           | Gate 后生成                 | 是                  | 可选         | 是          | 可见摘要               |
| Branch Checkpoint          | 可回滚点                                                        | 支持 rollback 和 replay                     | Stage / Turn / Commit 点  | 是                  | 否          | 是          | Debug 可见           |
| Branch Artifact Ref        | 分支生成的大对象引用                                                  | 将分支产物交给 Artifact Store                   | Artifact 生命周期            | 是，引用               | 可选         | 是          | 可见                 |

### 对象层级

```text
Timeline
  ├── Root Branch
  │     ├── Stage Execution Node
  │     ├── Turn Execution Node
  │     ├── Message / Event / Action / Patch refs
  │     └── Checkpoint
  ├── Candidate Branch
  │     ├── Branch State Overlay
  │     ├── Branch Output
  │     └── Branch Quality Result
  └── Sandbox Branch
        ├── Experimental Events
        ├── Rejected Patches
        └── Archived Trace
```

---

## 7. 输入与输出设计

### 7.1 输入

Timeline 与 Branch Manager 接收的输入不是固定一个对象，而是由 Controller 在不同运行时机传入。

| 输入                   | 说明                                                            |
| -------------------- | ------------------------------------------------------------- |
| meeting_id           | 当前 Meeting 实例 ID。                                             |
| meeting_type         | 当前会议类型，用于读取 branch policy。                                    |
| stage_id             | 当前 Stage。                                                     |
| turn_id              | 当前 Turn，若非 Turn Mode 可为空。                                     |
| agent_id             | 当前触发分支行为的 Agent，可为空。                                          |
| invocation_reason    | 为什么调用模块，例如 stage_start、agent_output_received、merge_requested。 |
| current_state        | 当前 State 的只读快照或引用。                                            |
| current_context_view | 当前 Agent / Stage 的 Context View。                              |
| latest_agent_output  | 最新 Agent 原始输出引用，通常由 Normalizer 先处理。                           |
| latest_message       | 最新 Message 引用。                                                |
| latest_event         | 最新 Event 引用。                                                  |
| action_proposal      | 例如 fork_branch、merge_branch、rollback_branch。                  |
| state_patch_proposal | 可能带 branch_scope 的 Patch Proposal。                            |
| permission_snapshot  | 当前调用者和系统权限快照。                                                 |
| memory_snapshot      | 可用 Memory 的分支范围快照。                                            |
| trace_context        | 当前 trace_id、parent_trace_id、causal refs。                      |
| branch_policy        | 来自 Meeting Type Template / Stage Template 的分支策略。              |
| quality_snapshot     | 最近一次质量门禁结果。                                                   |
| conflict_report      | State Patch Pipeline 或 ICDR 产生的冲突报告。                          |

### 7.2 输出

| 输出                      | 说明                                                                                 |
| ----------------------- | ---------------------------------------------------------------------------------- |
| controller_instruction  | 给 Controller 的调度指令，例如 continue_stage、fork_stage、pause_for_gate、rollback、terminate。 |
| runtime_decision        | 本模块的结构化决策，例如 branch_created、merge_denied、promote_allowed。                          |
| normalized_object       | branch operation 的规范化对象。                                                           |
| message                 | 必要时生成系统 Message，例如“分支 A 已冻结”。                                                      |
| event                   | branch_created、branch_merged、branch_conflict_detected 等 Event。                     |
| action_proposal         | fork_branch、merge_branch、switch_branch、archive_branch。                             |
| state_patch_proposal    | 只生成 proposal，不直接写 State。                                                           |
| context_refresh_request | 通知 Context Manager 基于新 branch_scope 刷新 Context View。                               |
| quality_gate_request    | 请求 Quality Gate Arbiter 对分支执行可合并性、完整性、污染风险检查。                                      |
| memory_commit_request   | 指示 Memory Commit Pipeline 哪些分支结果可进入 Memory。                                        |
| trace_record            | 分支操作、判断原因、输入输出 refs。                                                               |
| audit_result            | Replay / Debug 时返回分支一致性审计结果。                                                       |
| user_visible_summary    | 可选，对用户可见的分支说明、比较结果、降级原因。                                                           |

---

## 8. Runtime 执行流程

### 8.1 标准执行流程

#### Step 1：Controller 触发调用

**调用方：**

```text
Meeting Controller / Runtime Kernel / Stage Runtime
```

**输入：**

```text
meeting_id
stage_id
invocation_reason
current_state_ref
trace_context
branch_policy
```

**处理：**

判断当前调用属于：

```text
timeline_init
stage_bind_branch
agent_output_branch_signal
branch_action_validation
branch_merge
branch_rollback
branch_audit
```

**输出：**

```text
module_execution_context
```

**失败处理：**

输入缺失则返回：

```text
controller_instruction: degrade_or_block
reason: missing_required_branch_context
```

---

#### Step 2：读取 Timeline / Branch Registry

**输入：**

```text
meeting_id
timeline_id
active_branch_id
```

**处理：**

加载：

```text
timeline_record
branch_graph
active_branch
parent_branch
branch_policy
checkpoint_refs
```

**输出：**

```text
branch_runtime_snapshot
```

**失败处理：**

Registry 不可用时：

```text
- 如果当前 Stage 不依赖分支：降级为 root_branch linear mode
- 如果当前 Stage 强依赖分支：block stage 并写 Trace
```

---

#### Step 3：校验权限与分支策略

**输入：**

```text
operation_type
permission_snapshot
branch_policy
agent_capability
runtime_capability
```

**处理：**

检查：

```text
是否允许 fork
是否允许读取目标分支
是否允许 merge 到主线
是否允许 rollback
是否允许跨分支比较
是否允许生成用户可见摘要
```

**输出：**

```text
permission_decision
```

**失败处理：**

```text
block / degrade / human_review / skip
```

---

#### Step 4：规范化 Branch Operation

**输入：**

```text
action_proposal
latest_message
latest_event
stage_policy
```

**处理：**

生成结构化对象：

```text
branch_operation:
  operation_type: fork | merge | promote | rollback | archive | switch
  source_branch_id
  target_branch_id
  fork_point_ref
  reason
  isolation_level
```

**输出：**

```text
normalized_branch_operation
```

**失败处理：**

非法 operation 不执行，不写 State，只写 Trace，可生成 degraded Event。

---

#### Step 5：冲突检测与质量门禁请求

**输入：**

```text
branch_operation
branch_state_overlay
target_branch_state
conflict_report
quality_policy
```

**处理：**

如果是 merge / promote / rollback，需要触发：

```text
Conflict Check
Quality Gate
Permission Check
Transaction Preflight
```

**输出：**

```text
quality_gate_request
conflict_check_request
transaction_preflight_request
```

**失败处理：**

```text
merge_denied
branch_archived
stage_degraded
human_review_required
```

---

#### Step 6：生成 Event / Action / State Patch Proposal

**输入：**

```text
validated_branch_operation
```

**处理：**

根据 operation 类型生成：

```text
Event:
  branch_created
  branch_switched
  branch_merge_requested
  branch_merge_denied
  branch_merged
  branch_rollback_requested

Action Proposal:
  create_branch
  switch_active_branch
  merge_branch_overlay
  archive_branch

State Patch Proposal:
  add_branch_record
  update_active_branch
  add_merge_record
  update_timeline_cursor
  mark_branch_archived
```

**输出：**

```text
events
action_proposals
state_patch_proposals
```

**失败处理：**

如果 patch 生成失败，不进入 State Pipeline，返回 block 或 degrade。

---

#### Step 7：交给 State Pipeline 事务提交

**输入：**

```text
state_patch_proposals
transaction_context
```

**处理：**

本模块不 commit，而是交给：

```text
State Patch Proposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
→ Memory Commit
→ Trace Record
```

**输出：**

```text
commit_result
```

**失败处理：**

Transaction 失败则 rollback，并发布 branch_operation_failed Event。

---

#### Step 8：请求 Context Refresh

**输入：**

```text
new_active_branch_id
branch_visibility_boundary
stage_context_rule
context_budget
```

**处理：**

向 Context Manager 发出：

```text
context_refresh_request:
  reason: branch_scope_changed
  required_branch_id
  exclude_branch_ids
  time_cursor
  visibility_boundary
```

**输出：**

```text
context_refresh_request
```

**下游影响：**

后续 Agent Invocation Gateway 必须使用新的 Context View。

---

#### Step 9：记录 Trace / Audit Index

**输入：**

```text
branch_operation
input_refs
output_refs
permission_decision
quality_result
commit_result
```

**处理：**

记录：

```text
branch_operation_trace
branch_graph_index
fork_merge_lineage
decision_reason
failure_or_degrade_reason
```

**输出：**

```text
trace_record
```

**失败处理：**

Trace 写入失败时不应静默；若是关键分支操作，Stage 应降级或中断。

---

#### Step 10：返回 Controller Instruction

**输入：**

```text
operation_result
commit_result
quality_result
context_refresh_status
```

**输出：**

```text
controller_instruction:
  action:
    - continue_stage
    - run_parallel_branches
    - switch_branch
    - pause_for_human_review
    - degrade_stage
    - block_stage_completion
    - terminate_meeting
```

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ TimelineBranchManager Input
→ Load Timeline / Branch Snapshot
→ Validate Permission + Branch Policy
→ Normalize Branch Operation
→ Conflict / Quality / Transaction Preflight
→ Emit Event / Action Proposal / State Patch Proposal
→ State Pipeline Commit or Rollback
→ Context Refresh Request
→ Memory Commit Request
→ Trace Record
→ Return Controller Instruction
```

### 8.3 同步、异步与并发

| 场景                                        | 执行方式                                    |
| ----------------------------------------- | --------------------------------------- |
| Stage 启动前绑定 branch_scope                  | 同步执行                                    |
| Agent 调用前生成 branch-aware context boundary | 同步执行                                    |
| 多候选分支并行执行                                 | 可并发，但每个 branch 独立事务                     |
| Branch Diff / Compare                     | 可异步，但 Stage 完成前必须收敛                     |
| Branch Merge / Promote                    | 必须同步等待 Quality Gate 和 State Transaction |
| Trace / Audit 索引压缩                        | 可异步，但原始 trace record 必须同步写入             |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用                       | 目的                                              |
| -------------------- | -------------------------- | ----------------------------------------------- |
| Meeting 创建时          | 是                          | 初始化 root timeline 和 root branch。                |
| Runtime Manifest 编译时 | 是                          | 编译 Branch Policy、分支权限、Stage 分支策略。               |
| Stage 启动前            | 是                          | 决定 Stage 绑定哪个 branch_scope。                     |
| Agent 调用前            | 是                          | 生成 branch-aware context boundary。               |
| Agent 输出后            | 视情况                        | 判断是否存在 fork / branch proposal。                  |
| Message 生成后          | 视情况                        | 给 Message 添加 branch metadata 或检查跨分支 visibility。 |
| Event 进入队列后          | 是，若 branch-related         | 处理 branch_event。                                |
| Action 生成后           | 是，若 action 是 branch action | 校验 fork / merge / rollback / promote。           |
| State Patch 提交前      | 是                          | 检查 Patch 是否写入正确 branch overlay。                 |
| Stage 完成前            | 是                          | 判断是否需要 merge / compare / archive branch。        |
| Final Output 前       | 是                          | 确定哪些 branch output 可进入 Final Output。            |
| Interrupt 发生时        | 是                          | 决定是否冻结、回滚、归档或暂停分支。                              |
| Replay / Debug 时     | 是                          | 提供 branch graph、cursor、lineage。                 |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
timeline_branch_manager_input:
  meeting_id: "mtg_001"
  meeting_type: "decision_meeting"
  invocation_reason: "stage_completion_before_merge"

  stage:
    stage_id: "stage_compare_candidates"
    stage_type: "turn_mode"
    stage_goal: "比较三个候选方案并选择一个进入主线"
    branch_policy_ref: "policy_decision_candidates_v1"

  turn:
    turn_id: "turn_003"
    mode: "parallel_candidates"

  active_branch:
    timeline_id: "tl_001"
    branch_id: "branch_candidate_b"
    parent_branch_id: "branch_root"
    branch_type: "candidate"
    fork_point_ref: "event_102"

  candidate_branches:
    - "branch_candidate_a"
    - "branch_candidate_b"
    - "branch_candidate_c"

  latest_event:
    event_id: "event_188"
    event_type: "stage_output_generated"
    branch_id: "branch_candidate_b"

  action_proposal:
    action_id: "act_077"
    action_type: "promote_branch"
    source_branch_id: "branch_candidate_b"
    target_branch_id: "branch_root"
    reason: "quality_score_highest_and_conflict_low"

  current_state_ref: "state_snapshot_045"
  permission_snapshot_ref: "perm_snapshot_012"
  memory_snapshot_ref: "mem_snapshot_011"
  trace_context:
    trace_id: "trace_9001"
    parent_trace_id: "trace_8999"
    causal_refs:
      - "event_102"
      - "stage_output_044"
      - "quality_result_031"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
timeline_branch_manager_result:
  runtime_decision:
    decision_id: "tbm_decision_221"
    decision_type: "promote_branch_allowed"
    source_branch_id: "branch_candidate_b"
    target_branch_id: "branch_root"
    reason:
      - "branch_quality_gate_passed"
      - "no_blocking_state_conflict"
      - "permission_check_passed"

  controller_instruction:
    instruction_type: "continue_with_branch_promotion"
    next_runtime_action:
      - "submit_state_patch_proposal"
      - "refresh_context"
      - "archive_rejected_candidate_branches"
      - "continue_next_stage"
    block_stage_completion: false
    degraded: false

  emitted_events:
    - event_type: "branch_promotion_approved"
      branch_id: "branch_candidate_b"
      target_branch_id: "branch_root"

  state_patch_proposals:
    - patch_type: "merge_branch_overlay"
      source_branch_id: "branch_candidate_b"
      target_branch_id: "branch_root"
      patch_ref: "patch_proposal_998"

    - patch_type: "archive_branch"
      branch_id: "branch_candidate_a"
      patch_ref: "patch_proposal_999"

  context_refresh_request:
    reason: "active_branch_promoted"
    target_branch_id: "branch_root"
    include_branch_outputs:
      - "branch_candidate_b"
    exclude_branch_private_context:
      - "branch_candidate_a"
      - "branch_candidate_c"

  memory_commit_request:
    commit_scope: "accepted_branch_summary"
    branch_id: "branch_candidate_b"
    memory_policy: "stage_output_only"

  trace_record_ref: "trace_tbm_221"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                   | Controller 行为                                                   |
| ------------------------ | --------------------------------------------------------------- |
| `continue_stage`         | Stage 继续执行，不改变分支结构。                                             |
| `run_parallel_branches`  | Controller 调用 Scheduler 为每个 branch 创建独立 Turn / Stage execution。 |
| `switch_active_branch`   | Controller 更新执行上下文，但 State 变更仍走 Patch Pipeline。                 |
| `pause_for_quality_gate` | Controller 暂停 Stage 完成，等待 Quality Gate Arbiter。                 |
| `block_stage_completion` | Controller 不允许 Stage 完成，记录阻断原因。                                 |
| `degrade_stage`          | Controller 将 Stage 标记为 degraded，继续或跳过取决于 Stage Policy。          |
| `rollback_branch`        | Controller 触发 State Transaction rollback。                       |
| `archive_branch`         | Controller 将分支归档，不再进入后续 Context。                                |
| `terminate_meeting`      | 仅严重一致性破坏、不可恢复事务失败时终止 Meeting。                                   |
| `human_review_required`  | Controller 进入 Interrupt / Human Review Flow。                    |

---

## 10. 和 Message / Event / Action / State 的关系

## 10.1 和 Message 的关系

| 问题                      | 设计                                                                          |
| ----------------------- | --------------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取带有 branch_signal、hypothesis、counterfactual、candidate_path 等语义的 Message。 |
| 是否生成 Message            | 可以生成系统级 Message，例如 branch_status_message，但不生成 Participant 内容。               |
| 是否修改 Message            | 不修改原 Message，只可生成 normalized metadata 或派生 Message。                          |
| 是否决定 Message Routing    | 不直接决定 Routing，但提供 branch_scope 和 visibility_hint 给 Message System。          |
| 是否影响 Message Visibility | 是。提供 branch_visibility_boundary，限制 Message 是否可被其他 branch 读取。                |
| 是否影响 Message-to-Event   | 是。若 Message 中包含分支意图，则 Message-to-Event 可生成 branch_fork_requested Event。     |

### Message metadata 示例

```yaml
message:
  message_id: "msg_2001"
  sender_id: "agent_strategy_01"
  message_type: "proposal"
  content_ref: "artifact_msg_body_2001"
  timeline_meta:
    timeline_id: "tl_001"
    branch_id: "branch_root"
    logical_time: 42
    causal_parent_refs:
      - "msg_1999"
      - "event_188"
    branch_visibility: "current_branch_only"
    branch_signal:
      type: "fork_candidate"
      suggested_branch_type: "candidate"
      reason: "提出替代方案路径"
```

---

## 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                                            |
| --------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 branch_fork_requested、branch_merge_requested、stage_completed、conflict_detected、quality_gate_failed、rollback_requested 等。 |
| 是否发布 Event            | 是，发布 branch_created、branch_switched、branch_merged、branch_archived、branch_conflict_detected 等。                                 |
| 是否阻断 Event            | 不直接删除 Event，但可以返回 block_event_processing 指令给 Event Service。                                                                   |
| 是否重排 Event            | 只在同一 branch 内根据 causal_cursor 检测乱序；不做通用事件调度。                                                                                  |
| 是否触发 Interrupt        | 是，严重 branch conflict、越权 merge、不可回滚污染可触发 Interrupt。                                                                            |
| 是否交给 Event Service 处理 | 是。所有 Event 仍由 Event Service 入队、记录、分发。                                                                                         |

### Branch Event 示例

```yaml
event:
  event_id: "event_branch_301"
  event_type: "branch_created"
  timeline_id: "tl_001"
  branch_id: "branch_candidate_a"
  parent_branch_id: "branch_root"
  fork_point_ref: "msg_2001"
  stage_id: "stage_ideation"
  turn_id: "turn_002"
  causal_parent_refs:
    - "msg_2001"
    - "act_301"
  payload:
    branch_type: "candidate"
    isolation_level: "state_overlay"
    visibility: "branch_private"
```

---

## 10.3 和 Action 的关系

| 问题                                     | 设计                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------- |
| 是否生成 Action                            | 是，生成 branch operation 相关 Action Proposal。                                  |
| 是否校验 Action                            | 是，校验 action_type、source_branch、target_branch、权限、策略、当前状态。                   |
| 是否将 Event 转为 Action                    | 可参与 Event-to-Action：branch_fork_requested → create_branch_action_proposal。 |
| 是否判断 Action 是否越权                       | 是，但最终权限判断由 Permission Runtime 执行，本模块调用它。                                   |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是。本模块返回 allow / deny / repair_needed / human_review。                       |

### Branch Action 类型

```text
create_branch
switch_active_branch
freeze_branch
archive_branch
merge_branch
promote_branch
rollback_branch
compare_branches
mark_branch_degraded
```

---

## 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                          |
| ------------------ | --------------------------------------------------------------------------- |
| 是否生成 Patch         | 是，生成 branch-scoped State Patch Proposal。                                    |
| 是否校验 Patch         | 是，校验 patch 是否带 timeline_id、branch_id、target scope。                          |
| 是否合并 Patch         | 不直接合并；生成 merge_patch_proposal，由 State Transaction 执行。                       |
| 是否回滚 Patch         | 不直接 rollback；生成 rollback_request，由 Transaction Pipeline 执行。                 |
| 是否触发 Transaction   | 是，merge、promote、rollback 必须触发事务。                                            |
| 是否写入 Meeting State | 通过 Patch Pipeline 写入 timeline refs、active_branch refs、accepted_branch refs。 |
| 是否写入 Stage State   | 通过 Patch Pipeline 写入当前 Stage 使用的 branch_scope 和 branch output refs。         |
| 是否写入 Turn State    | 通过 Patch Pipeline 写入 Turn 对应 branch execution refs。                         |
| 是否写入 Agent State   | 通常不写；除非需要记录 agent branch visibility 或 branch-specific cognition。            |
| 是否写入 Context State | 通过 Context Refresh 更新 context branch boundary refs。                         |
| 是否写入 Memory State  | 不直接写；发起 Memory Commit Request。                                              |

### State Patch Proposal 示例

```yaml
state_patch_proposal:
  patch_id: "patch_tbm_1001"
  patch_type: "add_branch_record"
  target_state_scope: "meeting_state"
  timeline_id: "tl_001"
  branch_id: "branch_candidate_a"
  operation_ref: "branch_op_501"
  changes:
    add:
      branches.branch_candidate_a:
        parent_branch_id: "branch_root"
        branch_type: "candidate"
        status: "active"
        fork_point_ref: "msg_2001"
        isolation_level: "state_overlay"
  validation_required:
    - "permission_check"
    - "conflict_check"
    - "transaction_preflight"
    - "trace_required"
```

---

## 11. 和 Context / Memory 的关系

## 11.1 Context

| 问题                         | 设计                                                            |
| -------------------------- | ------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是。分支创建、切换、合并、归档后必须请求 Context Refresh。                         |
| 是否生成 Context View          | 不直接生成 Context View；由 Context Manager 生成。                      |
| 是否裁剪上下文                    | 提供裁剪边界：branch_scope、time_scope、visibility_scope、causal_scope。 |
| 是否使用 Context Budget        | 是。多分支比较时需要预算分配，例如每个 branch 只注入 summary。                       |
| 是否依赖 Visibility Permission | 是。跨分支读取必须检查 Permission 和 Visibility Rule。                     |
| 是否防止信息越界                   | 是，防止历史越界、未来越界、分支越界、角色认知越界。                                    |
| 是否影响 Agent Invocation      | 是。Agent Invocation Gateway 必须带入 branch_context_boundary。      |

### Branch-aware Context Boundary 示例

```yaml
context_boundary:
  boundary_id: "ctx_boundary_009"
  timeline_id: "tl_001"
  active_branch_id: "branch_candidate_b"
  allowed_branch_refs:
    - "branch_candidate_b"
    - "branch_root"
  denied_branch_refs:
    - "branch_candidate_a.private"
    - "branch_candidate_c.private"
  time_scope:
    max_logical_time: 88
    allow_future_events: false
  causal_scope:
    include_ancestors: true
    include_siblings: false
  visibility_scope:
    participant_agent_visibility: "current_branch_only"
    service_agent_visibility: "branch_graph_summary"
  budget:
    max_tokens: 4000
    branch_summary_budget: 800
```

---

## 11.2 Memory

| 问题                   | 设计                                                                  |
| -------------------- | ------------------------------------------------------------------- |
| 读取哪些 Memory          | 读取 root branch memory、当前 branch memory、允许的 ancestor branch summary。 |
| 写入哪些 Memory          | 分支结果、分支比较摘要、被采纳分支的 Stage Output、关键决策原因。                             |
| 哪些内容只进临时 Memory      | sandbox branch 的中间推演、失败候选、被拒绝反事实路径。                                 |
| 哪些内容进入长期 Memory      | 被 merge / promote 的分支结论、决策依据、可复用洞察。                                 |
| 哪些内容只进入 Trace        | 越权操作、失败 merge、未采纳分支的详细运行记录。                                         |
| Memory Commit 时机     | branch merge 后、Stage 完成后、Final Output 前。                            |
| Memory Commit 失败是否降级 | 是。Memory 写入失败不一定终止 Stage，但必须标记 degraded_memory_commit_failed。       |

### Memory Commit Request 示例

```yaml
memory_commit_request:
  request_id: "mem_req_branch_022"
  reason: "accepted_branch_promoted"
  source_branch_id: "branch_candidate_b"
  target_memory_scope: "meeting_memory"
  commit_policy: "summary_and_decision_only"
  include_refs:
    - "branch_output_b"
    - "branch_diff_report_003"
    - "quality_result_031"
  exclude_refs:
    - "private_turn_messages"
    - "rejected_branch_internal_notes"
```

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

Timeline 与 Branch Manager 必须检查：

```text
谁能创建分支
谁能读取分支
谁能切换分支
谁能合并分支
谁能回滚分支
谁能将分支写入主线
谁能将分支结果展示给用户
谁能将分支结果写入 Memory
```

Participant Agent 默认不能直接执行 branch operation，只能提出 branch intent。

Service Agent 可以在授权下发起结构化 Action Proposal。

Runtime Component 可以执行 policy validation，但不能绕过 Permission Runtime。

### 12.2 权限表

| 操作                    | 所需权限                                      | 失败处理                                 |
| --------------------- | ----------------------------------------- | ------------------------------------ |
| 初始化 root timeline     | runtime.timeline.init                     | terminate 或 block meeting creation   |
| 创建 candidate branch   | runtime.branch.create 或 stage.branch.fork | block action，写 Trace                 |
| 创建 sandbox branch     | runtime.branch.sandbox.create             | degrade 为 linear mode 或 human review |
| 切换 active branch      | runtime.branch.switch                     | block，保持当前 branch                    |
| 读取 sibling branch     | runtime.branch.read.cross_branch          | 裁剪 Context，隐藏 sibling private data   |
| 比较多个 branch           | runtime.branch.compare                    | skip compare 或只输出可见分支摘要              |
| 合并 branch 到 parent    | runtime.branch.merge                      | block merge，Stage 不可完成或 degraded     |
| promote branch 到 root | runtime.branch.promote                    | human review 或 block                 |
| rollback branch       | runtime.branch.rollback                   | block 或 require human review         |
| archive branch        | runtime.branch.archive                    | 若失败则标记 archive_pending               |
| 写入 branch overlay     | state.branch_overlay.write                | block patch                          |
| 将分支写入长期 Memory        | memory.branch_commit.write                | degrade memory commit                |
| 输出 branch 用户摘要        | output.branch_summary.visible             | 输出裁剪版摘要                              |
| Replay 分支             | trace.branch.replay                       | block audit request                  |

### 12.3 权限不足处理策略

| 场景                         | 处理                                                   |
| -------------------------- | ---------------------------------------------------- |
| Participant Agent 请求 fork  | 转成 branch_fork_requested Event，由 Service 层审核。        |
| Participant Agent 请求 merge | block，生成越权 Trace。                                    |
| Service Agent 权限不足         | repair：请求具备权限的 Service Agent 或 Runtime Component 处理。 |
| Runtime 权限不足               | block 或 terminate，取决于是否核心流程。                         |
| 用户不可见分支被引用                 | 输出中隐藏或替换为“存在不可见分支结果”。                                |

---

## 13. 和 Quality Gate 的关系

### 13.1 是否需要 Quality Gate

需要。尤其在以下操作中必须触发：

```text
branch merge
branch promote
branch output enters stage output
branch output enters final output
cross-branch comparison
rollback to checkpoint
```

### 13.2 Gate 表

| Gate                     | 检查内容                                     | 触发时机                  | 失败处理                                |
| ------------------------ | ---------------------------------------- | --------------------- | ----------------------------------- |
| Branch Creation Gate     | 分支原因是否明确、是否符合 Stage Policy、是否超出分支数量限制    | fork 前                | deny fork / degrade linear          |
| Branch Isolation Gate    | Message、Context、Patch 是否带正确 branch_scope | Agent 调用前 / Patch 前   | block invocation 或 repair metadata  |
| Branch Output Gate       | 分支输出是否结构化、是否有 claim/evidence/assumption  | Branch Stage 完成前      | repair output / mark degraded       |
| Branch Conflict Gate     | 分支 overlay 与目标 branch 是否冲突               | merge 前               | block merge / require resolution    |
| Branch Permission Gate   | 操作人、Agent、Service 是否有权限                  | 所有 branch operation 前 | block / human review                |
| Branch Merge Gate        | 是否满足合并条件、质量分、冲突状态、证据完整性                  | merge / promote 前     | no-go / archive branch              |
| Branch Memory Gate       | 哪些分支内容可写入 Memory                         | Memory Commit 前       | commit summary only / skip          |
| Branch Final Output Gate | Final 是否错误包含未采纳分支                        | Final Output 前        | block final / repair final          |
| Replay Consistency Gate  | Replay 时分支图、cursor、patch lineage 是否一致    | Replay / Audit        | audit_failed / report inconsistency |

### 13.3 Gate 失败后的处理

| 失败类型     | 处理                                                  |
| -------- | --------------------------------------------------- |
| 可修复结构问题  | Repair Loop，补 branch_id、补 evidence、补 output schema。 |
| 质量不足     | branch_degraded，不能 merge，但可 archive。                |
| 严重冲突     | No-Go，阻止 Stage 完成或要求 human review。                  |
| 权限失败     | block，写 Trace，不进入 State Pipeline。                   |
| Final 污染 | block Final Output，要求修复。                            |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

必须记录：

```text
branch operation input
branch operation decision
permission check result
quality gate result
conflict check result
state patch proposal refs
commit / rollback result
context refresh request refs
memory commit request refs
emitted event refs
decision reason
failure / degrade reason
```

### 14.2 Trace 粒度

| 粒度              | 内容                                      |
| --------------- | --------------------------------------- |
| Operation-level | fork、merge、promote、rollback、archive。    |
| Stage-level     | Stage 在哪些 branch 上执行，输出如何比较。            |
| Turn-level      | 每个 Turn 属于哪个 branch，是否并发。               |
| Message-level   | Message 的 branch_id、causal_parent_refs。 |
| Patch-level     | Patch 写入哪个 branch overlay。              |
| Gate-level      | Gate 结果和失败原因。                           |

### 14.3 Replay 如何复现

Replay 时按以下顺序重建：

```text
1. 加载 root timeline
2. 按 trace 顺序重放 branch_created
3. 重放 branch-scoped message/event/action refs
4. 重放 state patch proposals 与 commit results
5. 重建 branch overlays
6. 重放 merge / promote / rollback
7. 校验最终 branch graph 与 state refs 是否一致
```

### 14.4 Audit 检查什么

```text
是否存在无 branch_id 的 Message / Event / Patch
是否存在跨分支读取未授权内容
是否存在未经过 Gate 的 merge
是否存在未经过 State Pipeline 的状态写入
是否存在 Final Output 引用未采纳 branch
是否存在 Replay 顺序和 causal_cursor 不一致
是否存在 Trace 缺失
```

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_tbm_221"
  module_name: "TimelineBranchManager"
  operation_type: "promote_branch"
  meeting_id: "mtg_001"
  timeline_id: "tl_001"
  stage_id: "stage_compare_candidates"
  turn_id: "turn_003"

  input_refs:
    action_proposal_ref: "act_077"
    source_branch_id: "branch_candidate_b"
    target_branch_id: "branch_root"
    quality_result_ref: "quality_result_031"
    conflict_report_ref: "conflict_report_014"
    permission_snapshot_ref: "perm_snapshot_012"

  decision:
    result: "allowed"
    reason:
      - "permission_passed"
      - "quality_gate_passed"
      - "no_blocking_conflict"
    degraded: false

  emitted_events:
    - "event_branch_promotion_approved_301"

  state_patch_proposals:
    - "patch_proposal_998"
    - "patch_proposal_999"

  context_refresh_request_ref: "ctx_refresh_778"
  memory_commit_request_ref: "mem_req_branch_022"

  output_refs:
    branch_output_ref: "branch_output_b"
    controller_instruction_ref: "ctrl_instr_300"

  audit:
    replayable: true
    causal_parent_refs:
      - "event_102"
      - "stage_output_044"
      - "quality_result_031"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                   | 处理方式                                         | 是否中断   | 是否降级 | 是否写 Trace      | 是否用户可见    |
| --------------- | -------------------------------------- | -------------------------------------------- | ------ | ---- | -------------- | --------- |
| 输入缺失            | schema validation                      | block operation；若非关键则 fallback root branch   | 视场景    | 是    | 是              | 可见摘要      |
| 输出不合规           | Branch Output Gate                     | repair；失败则 mark branch_degraded              | 否      | 是    | 是              | 可见        |
| Message 无法解析    | Normalizer / Message-to-Event 失败       | 不生成 branch event；保留原 Message                 | 否      | 可选   | 是              | 通常不可见     |
| Event 无法处理      | Event Service 返回 failure               | block branch operation；写 failure event       | 视关键性   | 是    | 是              | 可见摘要      |
| Action 越权       | Permission Runtime                     | block action；不生成 Patch                       | 否      | 可选   | 是              | 可见摘要      |
| State Patch 冲突  | Conflict Check / Transaction Preflight | block merge；进入 conflict resolution 或 archive | 可能     | 是    | 是              | 可见        |
| Context 超预算     | Context Budget Manager                 | branch summary 压缩；裁剪 sibling branches        | 否      | 是    | 是              | 不一定       |
| Memory 写入失败     | Memory Commit Pipeline                 | Stage 可继续，但标记 memory_degraded                | 否      | 是    | 是              | Final 中可见 |
| Quality Gate 失败 | Quality Gate Arbiter                   | repair / no-go / archive / human review      | 视 Gate | 是    | 是              | 可见        |
| 并发冲突            | branch overlay version mismatch        | retry transaction 或 block merge              | 可能     | 是    | 是              | Debug 可见  |
| 权限不足            | Permission Snapshot 校验                 | block / skip / human review                  | 视操作    | 可选   | 是              | 可见摘要      |
| Trace 写入失败      | Trace Service error                    | 关键操作中断；非关键降级                                 | 可能     | 是    | 是，若可写 fallback | 可见摘要      |
| Runtime 超时      | timeout policy                         | freeze branch；mark incomplete；继续其他 branch    | 否      | 是    | 是              | 可见        |
| 分支数量超限          | branch_policy.max_branches             | deny fork 或 archive low-priority branch      | 否      | 可选   | 是              | 可见摘要      |
| 分支循环引用          | branch graph validation                | reject operation                             | 是，针对操作 | 否    | 是              | Debug 可见  |
| Final 引用未采纳分支   | Final Output Gate                      | block final，要求修复                             | 是      | 否    | 是              | 可见        |

---

## 16. 数据结构设计

### 16.1 TimelineRecord

```yaml
timeline_record:
  # state-persisted
  timeline_id:
    type: string
    purpose: "Timeline 唯一标识"

  meeting_id:
    type: string
    purpose: "所属 Meeting"

  root_branch_id:
    type: string
    purpose: "主线分支 ID"

  active_branch_id:
    type: string
    purpose: "当前 Runtime 正在执行的分支"

  branch_ids:
    type: string[]
    purpose: "当前 Timeline 下所有分支索引"

  logical_time:
    type: number
    purpose: "Runtime 逻辑时间游标，用于排序和 Replay"

  status:
    type: enum
    values: ["active", "frozen", "completed", "corrupted"]
    purpose: "Timeline 当前状态"

  # trace-only
  created_by_trace_id:
    type: string
    purpose: "创建该 Timeline 的 trace"

  last_operation_trace_id:
    type: string
    purpose: "最近一次分支操作 trace"

  # runtime-only
  lock_version:
    type: number
    purpose: "并发事务版本控制"
```

---

### 16.2 BranchRecord

```yaml
branch_record:
  # state-persisted
  branch_id:
    type: string
    purpose: "分支唯一标识"

  timeline_id:
    type: string
    purpose: "所属 Timeline"

  parent_branch_id:
    type: string | null
    purpose: "父分支，root branch 为空"

  branch_type:
    type: enum
    values:
      - "root"
      - "candidate"
      - "sandbox"
      - "red_team"
      - "counterfactual"
      - "narrative_alt"
      - "rollback_recovery"
    purpose: "分支类型"

  status:
    type: enum
    values:
      - "active"
      - "frozen"
      - "merged"
      - "promoted"
      - "archived"
      - "degraded"
      - "failed"
    purpose: "分支生命周期状态"

  fork_point_ref:
    type: string
    purpose: "从哪个 Message/Event/StageOutput fork"

  merge_target_branch_id:
    type: string | null
    purpose: "如果已合并，记录目标分支"

  isolation_level:
    type: enum
    values:
      - "message_only"
      - "state_overlay"
      - "full_context_isolation"
    purpose: "分支隔离级别"

  state_overlay_ref:
    type: string
    purpose: "分支状态增量引用"

  branch_output_refs:
    type: string[]
    purpose: "分支产生的输出对象引用"

  quality_result_refs:
    type: string[]
    purpose: "分支质量检查结果引用"

  # memory-persisted optional
  memory_commit_status:
    type: enum
    values: ["not_committed", "summary_committed", "full_committed", "skipped"]
    purpose: "分支内容是否进入 Memory"

  # trace-only
  operation_trace_refs:
    type: string[]
    purpose: "该分支相关操作 Trace"

  # runtime-only
  execution_lock:
    type: string | null
    purpose: "并行执行时的分支锁"
```

---

### 16.3 BranchOperation

```yaml
branch_operation:
  # runtime-only during execution, trace-persisted after decision
  operation_id:
    type: string
    purpose: "分支操作唯一 ID"

  operation_type:
    type: enum
    values:
      - "create_branch"
      - "switch_branch"
      - "freeze_branch"
      - "merge_branch"
      - "promote_branch"
      - "rollback_branch"
      - "archive_branch"
      - "compare_branches"
    purpose: "操作类型"

  meeting_id:
    type: string
    purpose: "所属 Meeting"

  timeline_id:
    type: string
    purpose: "所属 Timeline"

  source_branch_id:
    type: string
    purpose: "源分支"

  target_branch_id:
    type: string | null
    purpose: "目标分支，例如 merge target"

  requested_by:
    type: object
    purpose: "请求来源，可为 Controller、Service Agent、用户或 Event"
    fields:
      actor_type: "controller | service_agent | participant_agent | user | runtime"
      actor_id: "string"

  reason:
    type: string
    purpose: "为什么执行该操作"

  input_refs:
    type: string[]
    purpose: "触发该操作的 Message/Event/Action/StageOutput 引用"

  permission_result_ref:
    type: string
    purpose: "权限检查结果"

  quality_result_ref:
    type: string | null
    purpose: "质量门禁结果"

  conflict_report_ref:
    type: string | null
    purpose: "冲突检查报告"

  result:
    type: enum
    values: ["pending", "allowed", "denied", "committed", "rolled_back", "degraded"]
    purpose: "操作结果"

  emitted_event_refs:
    type: string[]
    purpose: "该操作产生的事件"

  state_patch_proposal_refs:
    type: string[]
    purpose: "该操作产生的 Patch Proposal"

  trace_id:
    type: string
    purpose: "审计追踪 ID"
```

---

### 16.4 BranchPolicy

```yaml
branch_policy:
  # state-persisted as config ref
  policy_id:
    type: string
    purpose: "分支策略 ID"

  allowed_branch_types:
    type: string[]
    purpose: "该 Stage / Meeting Type 允许的分支类型"

  max_active_branches:
    type: number
    purpose: "最多同时活跃分支数量"

  fork_triggers:
    type: string[]
    purpose: "哪些事件或 Message 类型可触发 fork"

  merge_strategy:
    type: enum
    values:
      - "manual"
      - "quality_score"
      - "controller_policy"
      - "unanimous_gate"
      - "no_merge"
    purpose: "分支合并策略"

  visibility_policy:
    type: enum
    values:
      - "current_branch_only"
      - "parent_visible"
      - "summary_cross_branch"
      - "service_only_full_graph"
    purpose: "分支间可见性"

  context_policy:
    type: object
    purpose: "Context View 裁剪策略"
    fields:
      include_parent_summary: "boolean"
      include_sibling_summary: "boolean"
      allow_future_events: "boolean"

  memory_policy:
    type: enum
    values:
      - "no_commit_until_merge"
      - "summary_only"
      - "accepted_branch_only"
      - "all_branch_summary"
    purpose: "分支内容进入 Memory 的规则"

  quality_gates:
    type: string[]
    purpose: "分支操作需要触发哪些 Gate"
```

---

### 16.5 BranchOutput

```yaml
branch_output:
  # state-persisted as output ref, artifact-persisted content
  branch_output_id:
    type: string
    purpose: "分支输出 ID"

  branch_id:
    type: string
    purpose: "所属分支"

  stage_id:
    type: string
    purpose: "产生该输出的 Stage"

  output_type:
    type: enum
    values:
      - "candidate_solution"
      - "scenario_path"
      - "red_team_findings"
      - "decision_option"
      - "narrative_branch"
      - "sandbox_result"
    purpose: "分支输出类型"

  claims:
    type: object[]
    purpose: "结构化结论"

  evidence_refs:
    type: string[]
    purpose: "证据引用"

  assumptions:
    type: object[]
    purpose: "分支依赖的假设"

  risks:
    type: object[]
    purpose: "风险和不确定性"

  state_delta_summary:
    type: string
    purpose: "该分支相对父分支的状态变化摘要"

  quality_status:
    type: enum
    values: ["passed", "failed", "degraded", "not_checked"]
    purpose: "质量检查状态"

  visibility:
    type: enum
    values: ["private", "stage_visible", "user_visible", "service_only"]
    purpose: "输出可见性"
```

---

## 17. API / Interface 设计

| API                                  | 输入                                                               | 输出                                                        | 调用方                                        | 失败处理                               |
| ------------------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------ | ---------------------------------- |
| `initialize_timeline(...)`           | meeting_id、meeting_type、manifest、trace_context                   | timeline_record、root_branch_record、state_patch_proposal   | Runtime Kernel / Controller                | 创建失败则 block meeting creation       |
| `bind_stage_branch_scope(...)`       | stage_id、branch_policy、active_branch、stage_mode                  | branch_execution_scope、context_refresh_request            | Controller / Stage Runtime                 | fallback root branch 或 block Stage |
| `evaluate_branch_signal(...)`        | latest_message、latest_event、stage_policy、permission_snapshot     | branch_signal_decision、action_proposal                    | Controller / Event Service                 | 无法解析则忽略分支信号                        |
| `create_branch_proposal(...)`        | source_branch_id、fork_point_ref、branch_type、reason               | branch_operation、state_patch_proposal、event               | Controller / Action Pipeline               | 权限失败则 deny                         |
| `validate_branch_action(...)`        | action_proposal、timeline_snapshot、permission_snapshot            | allow / deny / repair_needed                              | Action Pipeline                            | deny 并写 Trace                      |
| `prepare_branch_merge(...)`          | source_branch_id、target_branch_id、conflict_report、quality_result | merge_decision、merge_patch_proposal、gate_request          | Controller / Stage Runtime                 | Gate 失败则 no-go                     |
| `promote_branch(...)`                | branch_id、promotion_reason、quality_result                        | promote_action、state_patch_proposal、memory_commit_request | Controller                                 | 权限不足则 human review                 |
| `rollback_to_checkpoint(...)`        | branch_id、checkpoint_ref、rollback_reason                         | rollback_instruction、rollback_patch_proposal              | Controller / Runtime Patch                 | 不可回滚则 block                        |
| `compare_branches(...)`              | branch_ids、comparison_policy、context_budget                      | branch_diff_report、quality_gate_request                   | Stage Runtime / Decision Stage             | 超预算则 summary-only compare          |
| `archive_branch(...)`                | branch_id、archive_reason、retention_policy                        | archive_patch_proposal、trace_record                       | Controller                                 | 失败则 archive_pending                |
| `build_branch_context_boundary(...)` | branch_id、agent_id、visibility_rule、context_budget                | context_boundary                                          | Agent Invocation Gateway / Context Manager | 超预算则裁剪                             |
| `audit_branch_graph(...)`            | timeline_id、trace_range、audit_policy                             | audit_result                                              | Trace Replay Audit                         | 不一致则 audit_failed                  |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                    | 特殊规则                                                        | 输出影响                     |
| ------ | ----------------------------------------- | ----------------------------------------------------------- | ------------------------ |
| 创意推进   | 为多个创意方向创建 candidate branches              | 分支可多、合并可宽松，允许保留多个方向                                         | Stage Output 可包含多条候选创意路径 |
| 方案评审   | 为待评方案和替代方案建立分支                            | merge 前必须通过证据、风险、冲突 Gate                                    | Final Output 只采纳通过评审的分支  |
| 红队挑战会议 | 将攻击路径、失败路径、反事实路径隔离为 red_team branch       | red_team branch 默认不能污染主线 State                              | 输出风险清单和攻击路径摘要            |
| 剧情推演   | 管理剧情多分支和 story_time                       | 禁止角色看到未来分支；强依赖时间游标                                          | Final 可输出主剧情线和备选剧情线      |
| 决策会议   | 为不同决策选项创建 candidate branch                | 必须 compare + quality gate + promote 单一或多个 accepted branches | 决策依据可追溯到分支比较             |
| 历史人物扮演 | 管理历史节点和反事实分支                              | 正史分支与反事实分支必须隔离                                              | 输出中必须标注正史 / 反事实          |
| 沙盒推演   | 核心模块；所有实验路径在 sandbox branch 中运行           | sandbox 默认 no-merge，除非显式 promote                            | 生成实验结果，不污染主线             |
| 头脑风暴   | 将不同想法簇作为轻量 branch 或 branch-like candidate | 可使用 message_only isolation，不必完整 State overlay               | 输出多个 idea clusters       |
| 小说人物模拟 | 管理人物认知时间线和剧情分支                            | 防止人物认知越界、未来剧情泄露                                             | 输出角色行为分支和认知一致性说明         |
| 宣发方案评价 | 为不同宣发策略建立候选分支                             | 分支比较关注受众、渠道、风险、成本                                           | Final 采纳最优策略或组合策略        |

最依赖该模块的会议类型：

```text
沙盒推演
剧情推演
小说人物模拟
决策会议
红队挑战会议
历史人物扮演
```

适配方式不是改代码，而是配置：

```yaml
meeting_type_branch_policy:
  allowed_branch_types: []
  max_active_branches: 3
  fork_triggers: []
  merge_strategy: "quality_score"
  visibility_policy: "current_branch_only"
  memory_policy: "accepted_branch_only"
  quality_gates: []
```

---

## 19. 运行示例

## 示例 1：正常路径 —— 决策会议中三候选方案分支比较后合并

### 输入

```text
Meeting Type: 决策会议
当前 Stage: 候选方案推演 Stage
Turn Mode: parallel_candidates
候选方案: A / B / C
```

### 当前 Stage

```text
stage_compare_decision_options
目标：让三个候选方案分别推演成本、风险、收益，然后选择一个进入主线。
```

### 触发该模块的原因

Controller 发现 Stage Template 配置：

```yaml
branch_policy:
  allowed_branch_types: ["candidate"]
  max_active_branches: 3
  merge_strategy: "quality_score"
```

### 模块处理过程

```text
1. 初始化 root branch。
2. 为 A / B / C 创建三个 candidate branches。
3. 每个 branch 绑定独立 Context View。
4. Agent 在各自 branch 中生成方案推演。
5. Stage 完成前生成 Branch Output。
6. compare_branches 生成 Branch Diff Report。
7. Quality Gate Arbiter 检查证据、风险、冲突。
8. candidate_b 得分最高且无阻断冲突。
9. 模块生成 promote_branch action proposal。
10. State Pipeline 将 candidate_b overlay 合并到 root。
11. candidate_a / candidate_c 被 archive。
12. Context Manager 刷新 root branch context。
```

### 输出对象

```yaml
runtime_decision:
  decision_type: "promote_branch_allowed"
  accepted_branch_id: "candidate_b"

branch_diff_report:
  best_branch: "candidate_b"
  reason:
    - "收益最高"
    - "风险可控"
    - "实现成本中等"
    - "证据完整"

state_patch_proposals:
  - "merge_candidate_b_to_root"
  - "archive_candidate_a"
  - "archive_candidate_c"

memory_commit_request:
  commit_scope: "accepted_branch_summary"
```

### 对 Controller 的影响

```text
Controller 继续进入下一 Stage。
下一 Stage 的输入来自 root branch + candidate_b accepted output。
```

### 对 State / Memory / Trace 的影响

| 对象     | 影响                                    |
| ------ | ------------------------------------- |
| State  | root branch 更新 accepted_decision_ref。 |
| Memory | 只写入 candidate_b 摘要和决策依据。              |
| Trace  | 记录三个分支创建、比较、Gate、promote、archive。     |

### 最终结果

Final Output 可以说明：

```text
系统比较了 A/B/C 三条候选路径，最终采纳 B。
A/C 被归档，不进入后续主线状态。
```

---

## 示例 2：异常路径 —— 剧情推演中分支污染主线，触发降级与回滚

### 输入

```text
Meeting Type: 剧情推演
当前 Stage: 角色行动推演 Stage
分支: branch_alt_future
```

### 当前 Stage

```text
stage_character_action
目标：让角色在当前剧情时间点做出符合认知边界的行动。
```

### 触发该模块的原因

Agent 输出中提到：

```text
“因为角色已经知道未来战争会失败，所以他决定提前逃走。”
```

但当前角色所在 branch 的 story_time 早于该未来事件。

### 模块处理过程

```text
1. Agent Output Normalizer 将该输出转成 Message。
2. Message metadata 显示引用了未来事件 event_future_901。
3. TimelineBranchManager 检查 active_branch 的 time_cursor。
4. 发现 event_future_901 不在当前 branch 可见范围。
5. 触发 Branch Isolation Gate。
6. Gate 失败：future_event_leak_detected。
7. 模块拒绝该 Message 转成 State Patch。
8. 生成 branch_context_violation Event。
9. 请求 Controller 进入 repair output。
10. 如果 repair 失败，则当前 Turn degraded。
11. 不允许该行动写入剧情 State。
```

### 输出对象

```yaml
runtime_decision:
  decision_type: "block_branch_state_patch"
  reason:
    - "future_event_leak_detected"
    - "agent_context_boundary_violated"

controller_instruction:
  instruction_type: "repair_agent_output"
  retry_allowed: false
  degraded_if_repair_failed: true

emitted_events:
  - event_type: "branch_context_violation"
    branch_id: "branch_alt_future"

state_patch_proposals: []
```

### 对 Controller 的影响

```text
Controller 不提交该 Agent 输出。
Controller 可调用 Output Repair Service 或将 Turn 标记为 degraded。
Stage 可继续，但该 Agent 行动不进入 State。
```

### 对 State / Memory / Trace 的影响

| 对象     | 影响                   |
| ------ | -------------------- |
| State  | 无写入，防止剧情污染。          |
| Memory | 不写入长期 Memory。        |
| Trace  | 记录越界引用、Gate 失败、降级原因。 |

### 最终结果

Stage Output 标记：

```text
当前角色行动推演存在一次未来信息泄露，相关输出未采纳。
Stage 以 degraded 状态继续。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只保留最核心能力：

```text
1. root timeline 初始化
2. branch_id / timeline_id 元数据
3. candidate branch 创建
4. branch-scoped Message / Event / State Patch
5. branch context boundary
6. branch output
7. manual merge / promote
8. archive branch
9. basic trace record
10. basic quality gate before merge
```

### 20.2 MVP 可以不做

```text
1. 自动复杂合并算法
2. 完整分布式并发执行
3. 可视化剧情树
4. 高级 Replay Debug UI
5. 多层嵌套 branch
6. branch-level long-term memory learning
7. 自动冲突解决
8. Timeline 压缩
9. 多用户协同分支编辑
10. 跨 Meeting timeline 继承
```

### 20.3 MVP 数据结构

```yaml
mvp_timeline:
  timeline_id: string
  meeting_id: string
  root_branch_id: string
  active_branch_id: string
  branch_ids: string[]

mvp_branch:
  branch_id: string
  parent_branch_id: string | null
  branch_type: "root | candidate | sandbox"
  status: "active | merged | archived | degraded"
  fork_point_ref: string
  state_overlay_ref: string | null
  output_refs: string[]

mvp_branch_operation:
  operation_id: string
  operation_type: "create | switch | merge | archive"
  source_branch_id: string
  target_branch_id: string | null
  result: "allowed | denied | committed | failed"
  trace_id: string
```

### 20.4 MVP Runtime 流程

```text
1. Meeting 创建时生成 root timeline 和 root branch。
2. Stage 启动时读取 branch_policy。
3. 如果 Stage 需要候选分支，Controller 调用 create_branch_proposal。
4. 每个分支执行独立 Agent Invocation。
5. Agent 输出生成 branch-scoped Message。
6. Message / Event / Action / Patch 都带 branch_id。
7. Stage 完成前生成 Branch Output。
8. Controller 请求人工或简单规则选择 accepted branch。
9. TimelineBranchManager 生成 merge patch proposal。
10. State Pipeline commit。
11. 未采纳分支 archive。
12. Trace 记录 fork、merge、archive。
```

### 20.5 MVP 验收标准

| 验收项        | 标准                                                |
| ---------- | ------------------------------------------------- |
| 分支隔离       | candidate A 的 Message 不会进入 candidate B 的 Context。 |
| State 安全   | 未 merge 的 branch patch 不会写入 root State。           |
| Stage 绑定   | 每个 Stage / Turn 可明确查询 active_branch_id。           |
| Output 可追踪 | Stage Output 能说明来自哪个 branch。                      |
| Merge 受控   | merge 必须走 State Patch Pipeline。                   |
| Trace 可用   | 可根据 trace 重建 branch 创建和合并顺序。                      |
| 降级可见       | 分支失败、Gate 失败会标记 degraded。                         |
| MVP 可跑     | 支持决策会议三候选方案并选择一个进入主线。                             |

---

## 21. 完整版扩展方向

| 扩展方向                          | 说明                                                          |
| ----------------------------- | ----------------------------------------------------------- |
| 并发                            | 多 branch 并行执行，使用 branch overlay lock 和 transaction version。 |
| 分支 Timeline                   | 支持多层嵌套 branch、剧情树、决策树、实验树。                                  |
| 多候选方案                         | 支持自动生成、自动比较、自动归档低质量分支。                                      |
| 回滚                            | 支持回滚到 checkpoint、回滚单分支、回滚 merge。                            |
| 权限系统                          | 支持 branch-level ACL、agent-level branch visibility。          |
| 可视化调试                         | 展示 branch graph、fork point、merge point、state diff。          |
| Replay                        | 支持 branch-level deterministic replay。                       |
| 审计                            | 自动检查跨分支污染、未授权 merge、Final 引用非法 branch。                      |
| 质量门禁                          | 分支创建、输出、合并、Final 引用全链路 Gate。                                |
| Memory Commit                 | 支持分支摘要、被采纳洞察、被拒绝路径经验进入不同 Memory 层。                          |
| Trace 压缩                      | 对长分支进行 summary trace，保留关键 lineage。                          |
| Artifact 管理                   | 分支产物以 artifact refs 方式保存，支持比较和复用。                           |
| Runtime Patch                 | Runtime Patch 后可重新计算受影响分支。                                  |
| Impact Analysis               | 分析某个 branch merge 对后续 Stage、Output、Memory 的影响。              |
| Branch Simulation Budget      | 对每条 branch 设置调用次数、token、时间、质量预算。                            |
| Auto Merge Policy             | 基于冲突类型和质量评分自动合并非冲突 patch。                                   |
| Cross-Meeting Branch Template | 将某些成功 branch 策略沉淀为 Meeting Type Template。                   |

---

## 22. 工程落地建议

### 22.1 工程定位

推荐实现为：

```text
Runtime Component
+ Policy Service
+ Registry
+ Store
```

不推荐实现为普通 Agent。

原因：

```text
1. 它需要稳定、可测试、可审计的结构化行为。
2. 它涉及 State、Permission、Trace、Context，不适合让 LLM 自由判断。
3. 它可以调用 Service Agent 做摘要、比较、质量解释，但核心决策必须规则化。
```

### 22.2 是否需要独立服务

MVP 阶段：

```text
不需要独立微服务。
作为 Runtime Kernel 内部模块即可。
```

完整版：

```text
可以拆成独立 Timeline Service，尤其当支持并发、可视化 Debug、多用户协作时。
```

### 22.3 是否需要持久化

需要。

必须持久化：

```text
timeline_record
branch_record
branch_operation_result
branch_output_ref
fork / merge / rollback lineage
```

不一定持久化：

```text
runtime lock
temporary context boundary
intermediate comparison scratchpad
```

### 22.4 是否需要缓存

需要轻量缓存：

```text
active_branch_snapshot
branch_graph_snapshot
branch_policy_compiled_result
context_boundary
```

但缓存不能作为事实来源，事实来源仍是 State / Store / Trace。

### 22.5 是否事件驱动

需要。

Branch 操作必须生成 Event：

```text
branch_created
branch_switched
branch_merge_requested
branch_merged
branch_archived
branch_conflict_detected
branch_context_violation
```

### 22.6 是否需要事务

需要。

尤其是：

```text
merge
promote
rollback
archive accepted branch
update active branch
```

### 22.7 是否需要异步执行

MVP：

```text
大部分同步。
```

完整版：

```text
branch compare、branch audit、trace compression、artifact diff 可异步。
```

### 22.8 是否需要测试桩

需要。

至少要有：

```text
fake_branch_registry
fake_permission_runtime
fake_quality_gate
fake_state_pipeline
fake_context_manager
fake_trace_store
```

### 22.9 是否需要可视化 Debug

MVP 可不做 UI，但必须输出可视化所需数据：

```text
branch graph
fork point
merge point
operation status
quality status
conflict status
```

### 22.10 推荐工程结构

```text
/modules/timeline-branch-manager/
  index.ts
  types.ts
  runtime.ts
  registry.ts
  store.ts
  policy.ts
  validator.ts
  operation-normalizer.ts
  branch-context-boundary.ts
  merge-planner.ts
  rollback-planner.ts
  diff.ts
  quality-adapter.ts
  permission-adapter.ts
  state-patch-factory.ts
  memory-adapter.ts
  trace.ts
  replay-audit.ts
  errors.ts
  tests/
    initialize-timeline.test.ts
    create-branch.test.ts
    branch-context-boundary.test.ts
    merge-branch.test.ts
    rollback-branch.test.ts
    permission-denied.test.ts
    quality-gate-failed.test.ts
    replay-audit.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                          |
| ----------------------------------------- | ---- | --------------------------------------------------------------------------- |
| Stage-driven                              | 是    | 分支创建、执行、比较、合并都由 Stage / Turn 触发，不允许自由分支聊天。                                  |
| Controller 轻量调度                           | 是    | Controller 调用本模块获取 instruction，不硬编码分支规则。                                    |
| Service / Participant 分离                  | 是    | 本模块是 Runtime Component，不是 Participant Agent。                                |
| Agent Output 不直写 State                    | 是    | Agent 只能提出 branch intent，必须经 Message/Event/Action/Patch Pipeline。           |
| Message / Event / Action / State Patch 分层 | 是    | 明确 Message metadata、Branch Event、Branch Action、Branch State Patch Proposal。 |
| Context 动态刷新且不污染                          | 是    | 使用 branch_context_boundary、time_scope、visibility_scope 防止越界。                |
| Permission / Capability 受控                | 是    | fork、merge、promote、rollback、cross-branch read 均需权限。                         |
| Quality Gate 过程化                          | 是    | 创建、输出、合并、Final 引用都设置 Gate。                                                  |
| Trace / Replay 可用                         | 是    | 记录 branch graph、fork/merge lineage、decision reason、patch refs。              |
| Memory Commit 受控                          | 是    | 只有 accepted / promoted / summary branch content 可按 policy 进入 Memory。        |
| 可降级、可中断、可回滚                               | 是    | 支持 degraded branch、block merge、rollback checkpoint、human review。            |
| 可工程落地                                     | 是    | 给出数据结构、API、MVP、工程目录、测试桩。                                                    |

---

# 总结

Timeline 与 Branch Manager 的本质不是“时间线展示工具”，也不是“剧情分支编辑器”，而是 Multi-Agent Meeting Runtime 中的 **分支一致性控制层**。

它让系统可以安全支持：

```text
多候选方案
反事实推演
沙盒实验
剧情多分支
红队攻击路径
决策路径比较
回滚与重放
```

同时保证：

```text
未采纳分支不污染主线
分支上下文不互相泄露
State 修改必须事务化
Final Output 可解释、可追踪、可审计
```

MVP 阶段只需要实现：

```text
root timeline
candidate branch
branch_id 元数据
branch-scoped state overlay
manual merge
archive
basic trace
basic quality gate
```

这已经足够支撑 Multi-Agent Meeting System 从线性会议 Runtime 升级为可控的多路径 Runtime。
