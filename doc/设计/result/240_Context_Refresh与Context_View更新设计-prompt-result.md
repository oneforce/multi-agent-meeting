我参考了你已沉淀的核心原则材料：系统应抽象为 Stage-driven Runtime，而不是群聊；Service / Participant 需要分离；Controller 只做调度，规则、门禁、状态写入等应模块化；State 必须通过 Patch Pipeline 写入；Quality Gate 应贯穿过程。 同时也对齐了你已有的监督与质控机制、服务型 Agent 设计边界：监督不是单个 Agent，Service Agent 只是执行器；State Manager 是唯一可信写状态入口。 

# 240_Context Refresh 与 Context View 更新设计 模块设计文档

## 0. 命名修正建议

当前名称：

```text
240_Context Refresh与Context View更新设计
```

建议工程命名为：

```text
Context Refresh & View Service
```

或：

```text
Context View Runtime
```

原因：

```text
Context Refresh = 判断是否需要刷新、刷新什么、何时刷新
Context View = 每次 Agent Invocation 实际可见的上下文视图
Context View Runtime = 在运行时生成、校验、裁剪、缓存、审计 Context View 的系统组件
```

本模块不是 Memory System，也不是 Agent Prompt Builder，更不是简单的上下文拼接器。它是 Multi-Agent Meeting Runtime 中负责“在正确时机，把正确上下文，以正确权限、正确预算、正确边界交给正确 Agent”的运行时组件。

---

# 1. 模块一句话定义

```text
Context Refresh 与 Context View 更新模块是 Multi-Agent Meeting Runtime 中的 Context Management Runtime Component，负责在 Meeting、Stage、Turn、Agent Invocation、Message/Event/Action/State 变化后，按权限、可见性、预算、认知边界和 Stage 目标动态刷新 Agent 可见的 Context View，防止上下文污染、越权泄露、历史错位和状态不一致。
```

它解决的核心问题是：

```text
Agent 每次被调用时不能看到“全部历史和全部状态”，而只能看到一个经过 Stage 目标、Agent 角色、权限、可见性、Memory、State、Trace 和质量门禁共同约束后的可执行上下文视图。
```

---

# 2. 为什么需要这个模块

## 2.1 没有该模块会出现什么问题

| 问题类型                        | 具体问题                                                     | 后果                                                       |
| --------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| 流程控制问题                      | Agent 调用时拿到过期上下文、跨 Stage 上下文或错误 Turn 上下文                 | Stage 判断失真，Turn 收敛错误，Controller 被迫硬编码上下文逻辑               |
| Agent 输出不可控                 | Agent 看到无关历史、其他角色私密信息、未来信息或系统隐藏状态                        | 输出越界、幻觉增强、角色失真、决策污染                                      |
| State 污染问题                  | Agent 误以为自己可直接依据上下文修改状态                                  | 产生非法 Action / State Patch，污染 Meeting State / Agent State |
| Message / Event / Action 混乱 | Message 作为历史文本无差别塞给 Agent                                | Event、Action、Patch 的层级语义丢失，Agent 无法区分事实、提议、已提交状态         |
| Context 污染问题                | 长期 Memory、临时 Message、未验证 Claim、失败 Trace 混在一起             | Agent 将假设当事实，将未提交变更当状态，将别人的私有认知当公共事实                     |
| Trace / Replay 不可用          | 每次上下文拼接不可复现                                              | Replay 时无法还原 Agent 当时看到了什么，也无法审计越权                       |
| 质量门禁缺失                      | 上下文完整性、证据覆盖、可见性、预算未检查                                    | 高风险 Agent Invocation 直接发生                                |
| 工程扩展困难                      | Context 逻辑散落在 Controller、Agent Prompt、Memory Retriever 中 | 新会议类型、新 Agent、新 Stage 难以接入                               |

## 2.2 它解决的核心矛盾

| 核心矛盾                      | 本模块的解决方式                                                             |
| ------------------------- | -------------------------------------------------------------------- |
| 上下文充分性 vs 认知隔离            | 通过 Context View Policy、Visibility Rule、Boundary Contract 控制可见范围      |
| Agent 自主性 vs 系统可控性        | Agent 可自由生成输出，但输入上下文由 Runtime 严格裁剪                                   |
| 流程灵活性 vs 状态一致性            | 每个 Stage / Turn / Invocation 使用版本化 Context View                      |
| 长期记忆复用 vs Memory 污染       | Memory 只作为候选源，经权限、证据、预算、质量过滤后进入 Context View                         |
| 并发执行 vs 上下文一致性            | 每次 Invocation 绑定 context_version、state_version、memory_version        |
| Controller 轻量化 vs 复杂上下文判断 | Controller 只调用本模块，本模块返回 Context View 与 Controller Instruction        |
| Trace 可复现 vs 动态裁剪         | 保存 Context View Manifest、source refs、filter reason、budget allocation |
| 输出可信性 vs 信息不足             | 上下文不足时生成 degraded / partial 标记，而不是偷偷补全                               |

---

# 3. 模块在系统中的位置

## 3.1 所属层级

| 层级                        |      是否属于 | 说明                                             |
| ------------------------- | --------: | ---------------------------------------------- |
| Runtime Kernel 层          |         是 | Kernel 需要在 Agent Invocation 前保证上下文一致性          |
| Controller 层              |      间接属于 | Controller 调用它，但不内置其规则                         |
| Protocol 层                |         是 | Context View 是 Agent Invocation Protocol 的一部分  |
| Message / Event 层         |        读取 | 读取 Message / Event 作为上下文候选源，不替代它们              |
| Agent Invocation 层        |       强相关 | 每次调用 Agent 前必须生成 Invocation Context Package    |
| State Management 层        | 读取 + 受控写入 | 读取 State，写 Context State 必须通过 Patch Pipeline   |
| Context Management 层      |      核心归属 | 本模块核心所在                                        |
| Memory 层                  | 读取 + 提交建议 | 读取 Memory Snapshot，必要时生成 Memory Commit Request |
| Quality Gate 层            |       强相关 | 对 Context View 做完整性、边界、预算、证据 Gate              |
| Trace / Audit 层           |       强相关 | 必须记录 Context View 的来源、版本、过滤、预算和决策原因            |
| Permission / Capability 层 |       强相关 | 根据权限决定 Agent 可见内容                              |
| Artifact / Object Store 层 |      间接相关 | 大文件、长文本、图表等以 ref 形式进入 Context View             |

## 3.2 与核心对象关系

| 对象                               | 关系                                                                                     |
| -------------------------------- | -------------------------------------------------------------------------------------- |
| Meeting Controller               | 调用本模块生成 / 刷新 Context View；根据返回的 instruction 决定 continue、block、degrade、repair、interrupt |
| Runtime Kernel                   | 在运行时强制所有 Agent Invocation 必须绑定 context_view_id                                         |
| Stage Runtime                    | Stage 启动前请求 Stage Context View；Stage 结束前请求 Context Diff / Dirty Check                  |
| Turn Runtime                     | Turn 开始、每轮结束、Turn 收敛前刷新 Turn Context View                                              |
| Agent Invocation Gateway         | 只能使用本模块生成的 Invocation Context Package 调用 Agent                                         |
| Agent Output Normalizer          | Agent 输出后，其结构化结果会成为下一次 Context Refresh 的候选输入                                           |
| Message System                   | Message 是 Context Source 之一；本模块读取 Message，但不篡改原始 Message                               |
| Event Service                    | Event 可触发 context.refresh.requested；本模块也可发布 context.view.updated                       |
| Action Pipeline                  | Action Proposal 会影响 Context Refresh，但本模块不直接执行 Action                                   |
| State Management Agent           | 本模块只能提交 Context State Patch Proposal，由 State Management Agent commit                   |
| Memory System                    | 提供 memory_snapshot / retrieval_result；本模块决定哪些 Memory 进入 Context View                   |
| Context Manager                  | 若 Context Manager 是总称，本模块是其运行时刷新子模块                                                    |
| Quality Gate Arbiter             | 执行 Context Gate；失败后返回 block / repair / degrade                                         |
| Trace Replay Audit               | 使用 Context View Manifest 复现当时 Agent 看到的上下文                                             |
| Permission Runtime               | 提供 permission_snapshot、visibility rule、capability scope                                |
| Artifact Store / Object Registry | 提供大对象引用；本模块只注入摘要、片段、引用，不直接展开全部内容                                                       |

---

# 4. 模块核心职责

| 职责                            | 说明                                                                 | 输入                                                         | 输出                             | 触发时机                           | 下游影响                         |
| ----------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------- | ------------------------------ | ------------------------------ | ---------------------------- |
| Context Refresh 判定            | 判断当前是否需要刷新 Context View                                            | state_version、latest_event、latest_message、stage_id、turn_id | refresh_required / skip_reason | Stage 启动前、Agent 调用前、Agent 输出后  | 决定是否复用缓存或重新构建                |
| Context Source 收集             | 从 State、Memory、Message、Event、Artifact 中收集候选上下文                     | current_state、memory_snapshot、message_refs、artifact_refs   | context_source_set             | 每次 refresh                     | 影响 Agent 可见信息池               |
| 可见性过滤                         | 根据 Visibility Rule / Permission Snapshot 过滤不可见信息                   | source_set、agent_id、stage_rule、permission_snapshot         | visible_source_set             | Agent 调用前                      | 防止认知越界、权限越界                  |
| Stage 目标裁剪                    | 只保留与当前 Stage Goal / ThinkStep 相关内容                                 | visible_source_set、stage_goal、think_step                   | scoped_context_set             | Stage / ThinkStep 执行前          | 防止自由群聊化                      |
| Context Budget 分配             | 按优先级分配 token / object / evidence 预算                                | budget_policy、source_priority、model_limit                  | budget_plan                    | Agent 调用前                      | 影响 Prompt 长度和信息密度            |
| Context View 生成               | 生成 Agent Invocation 可用的结构化上下文视图                                    | scoped_context_set、budget_plan、boundary_contract           | context_view                   | Agent 调用前                      | Agent Gateway 的唯一输入上下文       |
| Context Boundary 检查           | 检查是否包含未来信息、私密信息、未验证信息、越权 State                                     | context_view、boundary_contract                             | boundary_check_result          | Context View 生成后               | 可 block / repair / degrade   |
| Context Dirty Check           | 判断 State / Memory / Message 是否使当前 Context View 过期                  | context_view_version、state_diff、memory_diff                | dirty_result                   | State commit 后、Memory commit 后 | 触发重新刷新                       |
| Context State Patch Proposal  | 记录 context_view_id、hash、source_refs、版本、degraded 标记                 | context_view_manifest                                      | state_patch_proposal           | Context View 生成后               | 写入 Context State             |
| Invocation Context Package 编译 | 将 Context View + Agent Instruction + Boundary + Output Contract 打包 | context_view、agent_profile、stage_contract                  | invocation_context_package     | Agent 调用前                      | Agent Invocation Gateway 使用  |
| Context Quality Gate 请求       | 请求 Gate 检查上下文完整性、证据覆盖、预算、隔离性                                       | context_view、gate_policy                                   | quality_gate_request           | Agent 调用前 / Stage 完成前          | 失败则 repair / block / degrade |
| Trace Manifest 记录             | 记录来源、过滤规则、预算、权限、hash、版本                                            | trace_context、context_view                                 | context_trace_record           | 每次 refresh                     | 支持 replay audit              |

---

# 5. 模块不负责什么

| 不负责事项                   | 应由谁负责                             | 边界说明                                                  |
| ----------------------- | --------------------------------- | ----------------------------------------------------- |
| 不负责主持会议流程               | Meeting Controller                | 本模块只返回 instruction，不直接切换 Stage                        |
| 不负责调用 Participant Agent | Agent Invocation Gateway          | 本模块只生成 Invocation Context Package                     |
| 不负责解析 Agent 原始输出        | Agent Output Normalizer           | 本模块只消费规范化后的 Message / Event / Action / Patch          |
| 不负责 Message Routing     | Message System                    | 本模块可影响 visibility，但不决定消息投递                            |
| 不负责 Event 调度            | Event Service                     | 本模块可发布 Context Event，但不管理全局事件队列                       |
| 不负责 Action 执行           | Action Pipeline                   | 本模块可提出 refresh_context_action，不执行业务 Action            |
| 不负责正式 State 写入          | State Management Agent            | 只能提交 State Patch Proposal                             |
| 不负责 Memory 检索底层实现       | Memory System                     | 本模块只提出 retrieval_request 和过滤结果                        |
| 不负责质量评价本身               | Quality Gate Arbiter / Supervisor | 本模块请求 Gate，不替代 Gate Executor                          |
| 不负责最终报告撰写               | Output Generator                  | 只提供 evidence refs、context limitations、degraded reason |
| 不负责业务知识库建设              | Knowledge / Artifact Store        | 本模块只引用和裁剪                                             |
| 不负责长期保存完整 Prompt        | Trace / Audit Store               | 本模块只生成 Trace Manifest 和可复现引用                          |

MVP 不做复杂多分支 Timeline、不做跨模型自适应压缩、不做大规模语义缓存、不做全量可视化，只做可运行、可追踪、可隔离的 Context View 生成。

---

# 6. 核心概念与数据对象

| 概念                           | 定义                     | 作用                                             | 生命周期                      |    是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ---------------------------- | ---------------------- | ---------------------------------------------- | ------------------------- | -----------: | ---------: | ---------: | -----: |
| Context Refresh Request      | 请求刷新上下文的运行时对象          | 声明刷新原因、范围、目标 Agent                             | 单次刷新                      |         可选引用 |          否 |          是 |      否 |
| Context Source               | 可进入上下文的候选信息源           | 来自 State / Memory / Message / Event / Artifact | 随来源存在                     |    引用入 State |         可能 |          是 |      否 |
| Context Source Set           | 本次刷新收集到的候选源集合          | 进入过滤与裁剪流程                                      | 单次刷新                      |            否 |          否 |          是 |      否 |
| Visibility Scope             | 当前 Agent 可见范围          | 防止私密 / 越权信息泄露                                  | Stage / Turn / Invocation |            是 |          否 |          是 |      否 |
| Boundary Contract            | 认知、历史、证据、权限、角色边界       | 防止上下文污染                                        | Stage / Agent 生命周期        |            是 |      可作为模板 |          是 |   部分可见 |
| Context Budget Plan          | 上下文预算分配方案              | 控制 token、证据、Artifact 摘要长度                      | 单次 Invocation             |           可选 |          否 |          是 |      否 |
| Context View                 | Agent 本次实际可见上下文        | Agent Invocation 的核心输入                         | 单次 Invocation             | 是，存 manifest |          否 |          是 |   部分可见 |
| Context View Manifest        | Context View 的元信息      | 保存来源、版本、hash、过滤原因                              | 长于 Context View           |            是 |          否 |          是 |      否 |
| Context View Version         | Context View 版本号       | 支持并发、回放、缓存失效                                   | 随 Invocation              |            是 |          否 |          是 |      否 |
| Context Digest               | 对长上下文的摘要               | 控制预算，保留关键事实                                    | Stage / Turn              |           可选 |         可选 |          是 |   部分可见 |
| Context Dirty Marker         | 标记现有 Context View 已过期  | 触发刷新                                           | 临时 / State 中短期            |            是 |          否 |          是 |      否 |
| Context Contamination Report | 上下文污染检测报告              | 标记越界、泄露、未来信息、未验证假设                             | 单次 Gate                   |           可选 |          否 |          是 |    通常否 |
| Invocation Context Package   | 给 Agent Gateway 的完整调用包 | 包含 Context View、边界、输出协议、权限提示                   | 单次调用                      |    引用入 State |          否 |          是 |      否 |
| Memory Retrieval Plan        | Memory 检索计划            | 声明要读哪些 Memory Slice                            | 单次刷新                      |            否 |          否 |          是 |      否 |
| Evidence Pack                | 注入上下文的证据集合             | 支撑评价、决策、输出可解释                                  | Stage / Invocation        |           可选 |         可选 |          是 |   部分可见 |
| Context Degraded Flag        | 上下文不足或不可靠标记            | 影响 Agent 输出、Stage Output、Final Output          | Stage / Meeting           |            是 |       可选摘要 |          是 |      是 |
| Context Cache Entry          | 可复用的上下文缓存              | 减少重复构建                                         | 运行期                       |         否或引用 |          否 |         可选 |      否 |

对象层级建议：

```text
ContextRefreshRequest
→ ContextSourceSet
→ VisibilityFilteredSourceSet
→ ScopedContextSet
→ BudgetedContextSet
→ ContextView
→ InvocationContextPackage
→ ContextViewManifest
→ ContextStatePatchProposal
→ TraceRecord
```

---

# 7. 输入与输出设计

## 7.1 输入

| 输入                   | 说明                                                |        是否必需 |
| -------------------- | ------------------------------------------------- | ----------: |
| meeting_id           | 当前 Meeting 实例                                     |           是 |
| meeting_type         | 决定上下文策略，如决策、推演、角色模拟                               |           是 |
| stage_id             | 当前 Stage                                          |           是 |
| turn_id              | Turn Mode 下当前 Turn，可为空                            |           否 |
| agent_id             | 目标 Agent；Stage 级刷新时可为空                            |           否 |
| invocation_reason    | 为什么要构建上下文，如 stage_start、agent_call、repair_loop    |           是 |
| current_state        | Meeting / Stage / Turn / Agent / Context State 快照 |           是 |
| current_context_view | 当前已有 Context View，用于增量刷新                          |           否 |
| latest_agent_output  | 最新 Agent 输出，通常已被 Normalizer 处理                    |           否 |
| latest_message       | 最新 Message 或 Message refs                         |           否 |
| latest_event         | 最新 Event 或 Event refs                             |           否 |
| action_proposal      | 可能影响上下文的 Action Proposal                          |           否 |
| state_patch_proposal | 待提交或已提交的 State Patch Proposal                     |           否 |
| permission_snapshot  | Agent / Service / Runtime 权限快照                    |           是 |
| memory_snapshot      | 可读 Memory Slice 的快照或检索入口                          |           否 |
| trace_context        | 当前 trace_id、parent_trace_id、replay_mode           |           是 |
| stage_contract       | 当前 Stage 的输入、输出、完成条件、Gate 约束                      |           是 |
| agent_profile        | Agent 类型、角色、能力、可见性、认知边界                           | Agent 调用前必需 |
| context_policy       | 会议类型和 Stage 级上下文规则                                |           是 |
| budget_policy        | token / evidence / artifact 预算策略                  |           是 |

## 7.2 输出

| 输出对象                    | 说明                                                                                | 下游                           |
| ----------------------- | --------------------------------------------------------------------------------- | ---------------------------- |
| controller_instruction  | 对 Controller 的建议：continue / block / repair / degrade / refresh_later              | Controller                   |
| runtime_decision        | 本次刷新决策，如 refreshed / reused / skipped / failed                                    | Runtime Kernel               |
| normalized_object       | 本模块可输出 Context Normalized Source，不替代 Agent Output Normalizer                      | Context Manager              |
| message                 | 通常不生成业务 Message；可生成 system_notice / context_warning_message                       | Message System               |
| event                   | context.refresh.requested / context.view.updated / context.contamination.detected | Event Service                |
| action_proposal         | invalidate_context_cache / request_memory_retrieval / mark_context_degraded       | Action Pipeline              |
| state_patch_proposal    | Context State Patch，不直接写业务 State                                                  | State Patch Pipeline         |
| context_refresh_request | 对后续 Agent 或 Stage 的刷新请求                                                           | Context Manager / Controller |
| quality_gate_request    | 请求上下文门禁检查                                                                         | Quality Gate Arbiter         |
| memory_commit_request   | 仅在需要保存上下文摘要或降级原因时生成                                                               | Memory System                |
| trace_record            | 保存 source refs、filter reason、budget、hash、版本                                       | Trace Audit                  |
| audit_result            | Replay / Debug 时输出上下文一致性审计结果                                                      | Trace Replay Audit           |
| user_visible_summary    | 仅暴露“上下文不足 / 部分降级 / 依据不足”等摘要                                                       | Output Generator             |

---

# 8. Runtime 执行流程

## 8.1 完整执行流程

### Step 1：Controller / Runtime Kernel 发起刷新请求

输入：

```text
meeting_id
stage_id
turn_id
agent_id
invocation_reason
current_state
permission_snapshot
trace_context
```

处理：

```text
判断当前上下文是否需要刷新：
- Stage 是否变更
- Turn 是否变更
- State version 是否变更
- Memory version 是否变更
- Agent 是否不同
- Visibility Scope 是否变化
- 最新 Message / Event / Patch 是否影响上下文
```

输出：

```text
refresh_required: true / false
skip_reason
context_refresh_request
```

失败处理：

```text
缺少 meeting_id / stage_id / permission_snapshot → block
缺少 memory_snapshot → 可 degrade
```

是否触发 Event：

```text
可能触发 context.refresh.requested
```

是否影响 Stage：

```text
若目标 Agent 无法获得最低上下文，则阻止 Agent Invocation，Stage 暂停或降级。
```

---

### Step 2：收集 Context Source

输入：

```text
current_state
latest_message
latest_event
memory_snapshot
artifact_refs
stage_contract
```

处理：

```text
按 Source Type 收集：
- Meeting State
- Stage State
- Turn State
- Agent State
- Context State
- Output State
- Message refs
- Event refs
- committed Action / Patch refs
- Memory refs
- Artifact refs
```

输出：

```text
context_source_set
source_metadata
source_version_map
```

失败处理：

```text
某类 source 缺失 → 标记缺失，不自动伪造
核心 source 缺失 → Gate 检查后决定 block / degrade
```

---

### Step 3：权限与可见性过滤

输入：

```text
context_source_set
permission_snapshot
visibility_rule
agent_profile
boundary_contract
```

处理：

```text
过滤不可见、不可读、不可传递、不可跨角色、不可跨时间线的信息。
```

输出：

```text
visible_source_set
filtered_out_refs
filter_reason
```

失败处理：

```text
发现越权 source 已进入旧 Context View → context.contamination.detected
必要时 invalidate_context_cache
```

是否生成 State Patch：

```text
可生成 Context Dirty Marker Patch Proposal
```

---

### Step 4：按 Stage / Turn / ThinkStep 裁剪

输入：

```text
visible_source_set
stage_goal
turn_goal
think_step
agent_task
```

处理：

```text
只保留对当前 Stage / Turn / Agent Invocation 有用的信息。
```

输出：

```text
scoped_context_set
scope_reason_map
```

失败处理：

```text
裁剪后核心输入不足 → context.insufficient
```

---

### Step 5：Context Budget 分配

输入：

```text
scoped_context_set
budget_policy
model_context_limit
priority_rule
```

处理：

```text
按优先级分配预算：
1. Stage Goal / Agent Task
2. Hard Constraints / Permission / Boundary
3. Current State facts
4. Relevant Messages
5. Evidence Pack
6. Memory Summary
7. Optional Background
```

输出：

```text
context_budget_plan
budgeted_context_set
omitted_source_refs
```

失败处理：

```text
超预算 → summarize / reference-only / degrade
```

---

### Step 6：生成 Context View

输入：

```text
budgeted_context_set
agent_profile
stage_contract
output_protocol
boundary_contract
```

处理：

```text
生成结构化 Context View：
- task_context
- stage_context
- visible_state
- relevant_messages
- evidence_pack
- memory_digest
- constraints
- forbidden_context
- output_requirements
```

输出：

```text
context_view
context_view_manifest
```

是否生成 State Patch：

```text
生成 context_state_patch_proposal，记录 context_view_id、hash、source_refs、version。
```

---

### Step 7：Quality Gate 检查

输入：

```text
context_view
context_view_manifest
gate_policy
```

处理：

```text
检查：
- 是否包含必需上下文
- 是否存在越权内容
- 是否超过预算
- 是否有未验证内容被标为事实
- evidence 是否满足 Stage 要求
- 是否符合角色认知边界
```

输出：

```text
gate_result
repair_request / degraded_flag / block_reason
```

失败处理：

```text
repairable → 重新过滤 / 摘要 / 替换 source
不可修复 → block Agent Invocation 或 degraded Stage
```

---

### Step 8：编译 Invocation Context Package

输入：

```text
context_view
agent_profile
agent_output_protocol
permission_snapshot
trace_context
```

处理：

```text
打包给 Agent Invocation Gateway。
```

输出：

```text
invocation_context_package
controller_instruction: continue
```

---

### Step 9：Trace 与 State Patch 提交

输入：

```text
context_view_manifest
state_patch_proposal
trace_context
```

处理：

```text
提交 Context State Patch Proposal 到 State Patch Pipeline。
写入 Trace Record。
```

输出：

```text
trace_record
state_patch_ref
runtime_decision
```

失败处理：

```text
Trace 写入失败 → 不建议继续高风险 Stage；MVP 可继续但标记 audit_degraded
State Patch 失败 → block 或 retry once
```

## 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Context Refresh Request
→ Validate Input
→ Collect Context Sources
→ Permission / Visibility Filter
→ Stage / Turn / Agent Scope Trim
→ Budget Allocation
→ Build Context View
→ Context Quality Gate
→ Emit Event / Patch / Trace
→ Return Invocation Context Package
→ Agent Invocation Gateway
```

## 8.3 同步 / 异步 / 并发

| 场景                       | 执行模式                                           |
| ------------------------ | ---------------------------------------------- |
| Agent 调用前生成 Context View | 必须同步                                           |
| Memory 检索                | 可异步，但必须在调用前合并结果或标记缺失                           |
| Artifact 摘要生成            | 可异步，MVP 可预生成                                   |
| Context Dirty Check      | 可事件驱动异步                                        |
| Replay Audit             | 异步                                             |
| 多 Agent 并发调用             | 可并发，但每个 Invocation 必须绑定独立 context_view_version |

---

# 9. 和 Controller 的协作方式

## 9.1 Controller 什么时候调用它

| 时机                   |         是否调用 | 目的                                                |
| -------------------- | -----------: | ------------------------------------------------- |
| Meeting 创建时          |            是 | 编译 meeting-level context policy                   |
| Runtime Manifest 编译时 |            是 | 生成 context contracts                              |
| Stage 启动前            |            是 | 生成 Stage Context View                             |
| Turn 开始前             | Turn Mode 下是 | 生成 Turn Context                                   |
| Agent 调用前            |           必须 | 生成 Invocation Context Package                     |
| Agent 输出后            |            是 | 判断输出是否污染后续上下文                                     |
| Message 生成后          |            是 | 判断 Message 是否进入后续 Context                         |
| Event 进入队列后          |         条件调用 | Event 可能改变上下文                                     |
| Action 生成后           |         条件调用 | Action Proposal 可能影响后续可见性                         |
| State Patch 提交前      |          可调用 | 判断 Patch 是否会污染 Context                            |
| State Patch commit 后 |            是 | Dirty Check / Refresh                             |
| Stage 完成前            |            是 | 生成 Stage Context Summary / Degraded Flag          |
| Final Output 前       |            是 | 提供 evidence refs、limitations、context completeness |
| Interrupt 发生时        |            是 | 重建安全上下文                                           |
| Replay / Debug 时     |            是 | 复现 Context View                                   |

## 9.2 Controller 给它什么输入：YAML 示例

```yaml
context_refresh_input:
  meeting_id: "m_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_03_evaluate_options"
  turn_id: "turn_02"
  agent_id: "agent_finance_reviewer"
  invocation_reason: "agent_call_before_turn_speech"

  versions:
    state_version: 17
    memory_version: 5
    message_cursor: 42
    event_cursor: 29

  current_state_refs:
    meeting_state_ref: "state://m_001/meeting/v17"
    stage_state_ref: "state://m_001/stage_03/v8"
    turn_state_ref: "state://m_001/stage_03/turn_02/v2"
    context_state_ref: "state://m_001/context/v11"

  latest_refs:
    latest_message_ref: "msg://m_001/42"
    latest_event_ref: "event://m_001/29"
    latest_patch_ref: "patch://m_001/17"

  stage_contract:
    goal: "evaluate candidate options using agreed criteria"
    required_context:
      - "candidate_options"
      - "evaluation_criteria"
      - "known_constraints"
      - "risk_items"
    output_contract_ref: "contract://decision_eval_output"

  agent_profile:
    agent_id: "agent_finance_reviewer"
    agent_type: "participant"
    role_scope: "finance"
    can_read:
      - "public_meeting_state"
      - "stage_candidate_options"
      - "financial_constraints"
    cannot_read:
      - "private_notes_of_other_agents"
      - "uncommitted_state_patch"

  permission_snapshot_ref: "perm://m_001/agent_finance_reviewer/v3"
  memory_snapshot_ref: "mem://m_001/readable/v5"

  context_policy:
    visibility_rule: "stage_scope_plus_role_relevant"
    boundary_contract: "no_private_agent_memory"
    budget_policy: "balanced_evidence_first"

  trace_context:
    trace_id: "trace_ctx_1001"
    parent_trace_id: "trace_stage_300"
    replay_mode: false
```

## 9.3 它返回什么结果：YAML 示例

```yaml
context_refresh_result:
  runtime_decision: "refreshed"
  controller_instruction:
    type: "continue"
    reason: "context_view_ready"

  context_view:
    context_view_id: "ctxv_001_stage03_turn02_finance_v4"
    version: 4
    status: "ready"
    degraded: false
    source_refs:
      - "state://m_001/stage_03/v8#candidate_options"
      - "state://m_001/stage_03/v8#criteria"
      - "msg://m_001/35"
      - "msg://m_001/39"
      - "mem://m_001/relevant/finance_constraints"
    omitted_refs:
      - ref: "msg://m_001/38"
        reason: "private_to_other_agent"
      - ref: "patch://m_001/17"
        reason: "uncommitted_patch"

  invocation_context_package_ref: "invctx://m_001/agent_finance_reviewer/ctxv_001"

  emitted_events:
    - type: "context.view.updated"
      ref: "event://m_001/30"

  state_patch_proposals:
    - type: "context_state_patch"
      ref: "patch_proposal://ctxv_001_manifest"

  quality_gate:
    status: "passed"
    checked_gates:
      - "context_visibility_gate"
      - "context_budget_gate"
      - "required_context_gate"

  trace_record_ref: "trace://ctx_refresh/1001"
```

## 9.4 Controller 如何解释它的结果

| 模块返回结果               | Controller 行为                                |
| -------------------- | -------------------------------------------- |
| `continue`           | 调用 Agent Invocation Gateway                  |
| `reuse_context`      | 使用旧 Context View，但必须记录复用原因                   |
| `repair_context`     | 暂停 Agent Invocation，要求本模块重新裁剪 / 摘要 / 检索      |
| `degrade_context`    | 继续 Stage，但写入 degraded 标记，并传给 Output          |
| `block_invocation`   | 不调用目标 Agent，触发 Stage fallback 或 human review |
| `interrupt_required` | Controller 插入 Interrupt Handling             |
| `refresh_later`      | 适用于非关键上下文，继续执行但标记待刷新                         |
| `terminate_stage`    | 仅当关键上下文缺失且不可降级时，终止当前 Stage                   |
| `audit_degraded`     | 允许继续，但 Final Output 必须说明 replay/audit 不完整    |

---

# 10. 和 Message / Event / Action / State 的关系

## 10.1 和 Message 的关系

| 问题                      | 设计                                                 |
| ----------------------- | -------------------------------------------------- |
| 是否读取 Message            | 是。Message 是 Context Source 之一                      |
| 是否生成 Message            | 通常不生成业务 Message；可生成 system context warning         |
| 是否修改 Message            | 不修改原始 Message，只生成 annotation / visibility metadata |
| 是否决定 Message Routing    | 不决定 Routing；Routing 属于 Message System              |
| 是否影响 Message Visibility | 是。可生成 message_visibility_annotation                |
| 是否影响 Message-to-Event   | 间接影响：标记某些 Message 不可进入 Event 触发上下文                 |

Message 进入 Context View 的规则：

```text
Message
→ Message Metadata
→ Visibility Filter
→ Stage Relevance Filter
→ Budget Filter
→ Context View
```

本模块不能把 Message 当作已提交事实。必须区分：

```text
agent_claim_message        = Agent 主张
system_notice_message      = 系统提示
stage_output_message       = 阶段产物
private_message            = 私有通信
unverified_message         = 未验证内容
```

## 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 stage.started、turn.started、agent.output.normalized、state.patch.committed、memory.committed、quality.failed |
| 是否发布 Event            | 是，发布 context.refresh.requested、context.view.updated、context.contamination.detected、context.degraded           |
| 是否阻断 Event            | 不直接阻断 Event；可返回 Controller Instruction                                                                        |
| 是否重排 Event            | 不重排全局事件；可建议 Controller 优先处理 context contamination                                                             |
| 是否触发 Interrupt        | 是，若发现严重越权、未来信息泄露、私密 Memory 注入                                                                                 |
| 是否交给 Event Service 处理 | 是，所有 Event 必须通过 Event Service                                                                                 |

关键 Event 示例：

```text
context.refresh.requested
context.refresh.skipped
context.view.updated
context.view.reused
context.view.invalidated
context.contamination.detected
context.required_source_missing
context.budget_exceeded
context.permission_denied
context.degraded
```

## 10.3 和 Action 的关系

| 问题                                     | 设计                                                                     |
| -------------------------------------- | ---------------------------------------------------------------------- |
| 是否生成 Action                            | 可生成系统级 Action Proposal，如 refresh_context_view、invalidate_context_cache |
| 是否校验 Action                            | 只校验与 Context 相关的 Action；业务 Action 由 Action Pipeline 校验                 |
| 是否将 Event 转为 Action                    | 可将 context.contamination.detected 转为 invalidate_context_cache proposal |
| 是否判断 Action 是否越权                       | 对上下文相关 Action 做权限预检                                                    |
| 是否决定 Action 是否可进入 State Patch Pipeline | 返回建议，最终由 Action Pipeline / Permission Runtime 决定                       |

Action Proposal 示例：

```yaml
action_proposal:
  type: "invalidate_context_cache"
  reason: "private_message_leaked_into_context"
  target:
    context_view_id: "ctxv_001"
  requested_by: "context_view_runtime"
  requires_permission:
    - "context.cache.invalidate"
```

## 10.4 和 State Patch 的关系

| 问题               | 设计                                                          |
| ---------------- | ----------------------------------------------------------- |
| 是否生成 Patch       | 是，只生成 Context State Patch Proposal / Degraded Flag Proposal |
| 是否校验 Patch       | 做 schema 和 scope 预检，正式校验在 State Patch Pipeline              |
| 是否合并 Patch       | 不合并正式 Patch；可合并多个 context manifest patch                    |
| 是否回滚 Patch       | 不直接 rollback；可请求 rollback context_state_patch               |
| 是否触发 Transaction | 是，Context State Manifest 写入应进入事务                            |
| 是否写入 State       | 不直接写；通过 State Management Agent                              |

可能影响的 State：

| State 层       | 是否影响 | 内容                                                     |
| ------------- | ---: | ------------------------------------------------------ |
| Meeting State |   可选 | meeting-level context policy、global degraded flag      |
| Stage State   |    是 | stage_context_summary、required_context_status          |
| Turn State    |    是 | turn_context_view_ref、turn_context_digest              |
| Agent State   |   可选 | agent_last_context_view_ref                            |
| Context State |   核心 | context_view_manifest、version、source refs、dirty marker |
| Memory State  |  不直接 | 只发 memory_commit_request                               |
| Output State  |   间接 | 输出阶段引用 context limitations                             |

---

# 11. 和 Context / Memory 的关系

## 11.1 Context

本模块是 Context Refresh 和 Context View 的核心执行者。

| 问题                         | 设计                                                         |
| -------------------------- | ---------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，核心职责                                                     |
| 是否生成 Context View          | 是，Agent Invocation 前必须生成                                   |
| 是否裁剪上下文                    | 是，按 Stage / Turn / Agent / ThinkStep / Visibility / Budget |
| 是否使用 Context Budget        | 是，必须使用                                                     |
| 是否依赖 Visibility Permission | 是，强依赖                                                      |
| 是否防止信息越界                   | 是，包括认知越界、历史越界、证据越界、权限越界                                    |
| 是否影响 Agent Invocation      | 是，Agent Gateway 只能使用它产出的 Invocation Context Package        |

Context View 建议结构：

```text
Context View
├── Invocation Task
├── Stage Goal
├── Turn Goal
├── Agent Role Boundary
├── Visible State
├── Relevant Messages
├── Committed Events
├── Evidence Pack
├── Memory Digest
├── Artifact References
├── Assumptions / Unknowns
├── Forbidden Knowledge
├── Output Contract
└── Degraded / Partial Flags
```

## 11.2 Memory

| Memory 类型      | 读取方式                | 是否进入 Context View     |
| -------------- | ------------------- | --------------------- |
| Meeting Memory | 按 meeting_id 读取     | 是，经过裁剪                |
| Stage Memory   | 按 stage_id 读取       | 是                     |
| Agent Memory   | 仅目标 Agent 可读部分      | 条件进入                  |
| Role Memory    | 角色模拟类使用             | 受认知边界约束               |
| Domain Memory  | 业务知识 / 资料           | 证据化进入                 |
| Quality Memory | 历史风险、失败、降级记录        | 可进入 Service Agent 上下文 |
| Trace Memory   | 通常不进入 Agent Context | 仅 Replay / Debug 使用   |

写入规则：

| 内容                      | 写入位置                                  | 说明                  |
| ----------------------- | ------------------------------------- | ------------------- |
| Context View Manifest   | Context State / Trace                 | 必须                  |
| Context Digest          | Stage State，可选 Memory                 | 长 Stage / 多 Turn 有用 |
| Context Degraded Reason | Stage State / Final Output，严重时 Memory | 用户可见摘要              |
| Contamination Report    | Trace / Audit，不进长期 Memory             | 防止污染                |
| Filtered Source Reasons | Trace-only                            | 用于审计                |
| User-visible Limitation | Output State                          | Final Output 需要展示   |

Memory Commit 时机：

```text
Stage 完成后：
- 保存 stage_context_digest
- 保存 unresolved_context_gaps
- 保存 degraded reason

Meeting 完成后：
- 保存可复用的 context policy outcome
- 保存长期有价值的用户偏好 / 决策依据
- 不保存临时 Agent 私密上下文
```

Memory Commit 失败处理：

```text
非关键 Memory Commit 失败 → Stage 可继续，但标记 memory_commit_degraded
关键 Memory Commit 失败 → Final Output 前必须提示持久化失败
```

---

# 12. 和 Permission / Capability 的关系

## 12.1 权限原则

本模块必须检查：

```text
Agent 是否有权读取某个 State Slice
Agent 是否有权读取某类 Memory
Agent 是否有权看到某条 Message
Agent 是否有权看到某个 Event
Agent 是否有权访问 Artifact
Service 是否有权执行 Context Refresh
Runtime 是否允许生成 Context State Patch
```

## 12.2 权限表

| 操作                    | 所需权限                               | 失败处理                           |
| --------------------- | ---------------------------------- | ------------------------------ |
| 读取 Meeting State      | `state.read.meeting`               | 缺失则 block                      |
| 读取 Stage State        | `state.read.stage`                 | 缺失则 block 当前 Stage Invocation  |
| 读取 Turn State         | `state.read.turn`                  | Turn Mode 下缺失则 degrade / block |
| 读取 Agent 私有 State     | `state.read.agent.private`         | 缺失则过滤                          |
| 读取 Memory             | `memory.read.slice:{name}`         | 缺失则过滤并记录                       |
| 读取 Artifact           | `artifact.read:{scope}`            | 缺失则 reference-only 或过滤         |
| 注入 Message            | `message.view:{scope}`             | 缺失则过滤                          |
| 注入 Event              | `event.view:{scope}`               | 缺失则过滤                          |
| 生成 Context View       | `context.view.build`               | 缺失则 block                      |
| 写 Context State Patch | `state.patch.context.propose`      | 缺失则 block / audit              |
| 失效 Context Cache      | `context.cache.invalidate`         | 缺失则 skip + trace               |
| 请求 Memory Commit      | `memory.commit.request`            | 缺失则 skip + degraded            |
| 暴露用户可见摘要              | `output.context_limitation.expose` | 缺失则只入 Trace                    |

权限不足处理策略：

```text
可过滤 → filter
缺少非核心上下文 → degrade
缺少核心上下文 → block
疑似越权注入 → interrupt
需要用户授权 → human review
```

---

# 13. 和 Quality Gate 的关系

## 13.1 是否需要 Quality Gate

需要。Context View 是 Agent 输出质量的前置条件，因此必须在 Agent 调用前做 Gate，而不是输出后才纠偏。

## 13.2 Gate 表

| Gate                   | 检查内容                                       | 触发时机                  | 失败处理                                 |
| ---------------------- | ------------------------------------------ | --------------------- | ------------------------------------ |
| Required Context Gate  | Stage 必需上下文是否存在                            | Stage 启动前 / Agent 调用前 | 缺核心信息 block；缺次要信息 degrade            |
| Visibility Gate        | 是否包含不可见 Message / State / Memory           | Context View 生成后      | 过滤并重建；严重则 interrupt                  |
| Permission Gate        | Agent 是否有权读取所有 source                      | Context Source 注入前    | 过滤 / block                           |
| Boundary Gate          | 是否违反认知、历史、角色、证据边界                          | Agent 调用前             | repair / block / degrade             |
| Budget Gate            | 是否超过预算，是否关键内容被挤出                           | Budget 分配后            | summarize / reference-only / degrade |
| Evidence Coverage Gate | 评价 / 决策类 Stage 是否有足够证据                     | Stage 评估 Agent 调用前    | request_memory_retrieval / degrade   |
| Freshness Gate         | Context View 是否基于最新 State / Memory version | Agent 调用前             | refresh                              |
| Source Integrity Gate  | source ref 是否存在、可读、未损坏                     | Source 收集后            | skip source / block                  |
| Contamination Gate     | 是否把未提交 Patch、私密内容、失败输出当事实                  | Context View 生成后      | invalidate / rollback request        |
| Replayability Gate     | 是否记录了足够 manifest 支持回放                      | Trace 写入前             | audit_degraded / block 高风险 Stage     |

## 13.3 Gate 失败后的处理

| 失败类型         | 处理                                                |
| ------------ | ------------------------------------------------- |
| 可修复          | Repair Loop：重新过滤、重新摘要、重新检索、重新预算                   |
| 不完整但可继续      | 标记 context_degraded                               |
| 高风险越权        | block invocation + interrupt                      |
| 证据不足         | request_memory_retrieval 或 human review           |
| Trace 不完整    | audit_degraded，Final Output 必须标注                  |
| Context 严重污染 | invalidate cache + request rollback + block Stage |

是否影响 Final Output：

```text
是。所有 context_degraded、evidence_gap、permission_filtered、memory_missing、audit_degraded 都应进入 Final Output 的 limitation / caveat / confidence 字段。
```

---

# 14. 和 Trace / Replay / Audit 的关系

## 14.1 记录哪些 Trace

必须记录：

```text
context_refresh_request
refresh_reason
input_state_versions
memory_versions
message_cursor
event_cursor
agent_id
stage_id
turn_id
source_refs
filtered_out_refs
filter_reasons
budget_plan
context_view_hash
context_view_manifest
permission_snapshot_ref
boundary_contract_ref
gate_results
controller_instruction
degraded_reason
failure_reason
```

## 14.2 Trace 粒度

```text
每次 Context Refresh 一条主 Trace
每个 Source Filter 可记录子 Trace
每个 Quality Gate 可记录子 Trace
每次 Context View 被 Agent 使用时记录 Invocation Binding Trace
```

## 14.3 Replay 如何复现

Replay 时不重新自由检索，而是按 Manifest 复现：

```text
state_version
memory_version
source_refs
filter_rules
budget_policy
permission_snapshot
boundary_contract
context_view_hash
```

若 source 已不可用：

```text
Replay 标记 source_unavailable
audit_result = incomplete_replay
```

## 14.4 Audit 检查什么

| Audit 项   | 检查内容                             |
| --------- | -------------------------------- |
| 权限审计      | Agent 是否看到了不该看的 source           |
| 边界审计      | 是否注入未来信息 / 私密信息 / 未提交状态          |
| 证据审计      | 评价结论是否有 evidence source          |
| 版本审计      | Agent 调用时 state_version 是否最新     |
| 预算审计      | 是否因为预算裁剪遗漏关键 source              |
| 降级审计      | degraded 标记是否进入最终输出              |
| 决策审计      | Controller 是否正确解释 context result |
| Replay 审计 | 是否可复现当时上下文                       |

## 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_ctx_refresh_1001"
  module_name: "context_view_runtime"
  meeting_id: "m_001"
  stage_id: "stage_03"
  turn_id: "turn_02"
  agent_id: "agent_finance_reviewer"

  invocation_reason: "agent_call_before_turn_speech"

  input_versions:
    state_version: 17
    memory_version: 5
    message_cursor: 42
    event_cursor: 29

  source_refs:
    included:
      - "state://m_001/stage_03/v8#criteria"
      - "state://m_001/stage_03/v8#candidate_options"
      - "msg://m_001/35"
    omitted:
      - ref: "msg://m_001/38"
        reason: "private_to_other_agent"
      - ref: "patch://m_001/17"
        reason: "uncommitted_patch"

  permission_snapshot_ref: "perm://m_001/agent_finance_reviewer/v3"
  boundary_contract_ref: "boundary://decision_meeting/default/v2"

  budget_plan:
    max_tokens: 12000
    used_tokens: 10850
    strategy: "evidence_first"

  quality_gates:
    required_context_gate: "passed"
    visibility_gate: "passed"
    budget_gate: "passed"

  output:
    context_view_id: "ctxv_001_stage03_turn02_finance_v4"
    context_view_hash: "sha256:abc123"
    controller_instruction: "continue"
    degraded: false

  created_at: "runtime_timestamp"
```

---

# 15. 异常、失败与降级机制

| 异常情况            | 检测方式                     | 处理方式                                       | 是否中断 | 是否降级 | 是否写 Trace |   是否用户可见 |
| --------------- | ------------------------ | ------------------------------------------ | ---: | ---: | --------: | -------: |
| 输入缺失            | validate input           | 核心字段缺失 block；非核心字段 degrade                 |  条件是 |  条件是 |         是 |     条件可见 |
| 输出不合规           | schema validation        | 重新生成 Context View 或 block                  |  条件是 |    是 |         是 |      通常否 |
| Message 无法解析    | Message metadata 缺失      | 当普通文本 source，降低优先级                         |    否 |    是 |         是 |        否 |
| Event 无法处理      | Event type unknown       | 跳过该 Event，记录 unsupported_event             |    否 |    是 |         是 |        否 |
| Action 越权       | Permission Runtime       | 阻止 Action 进入 Context，触发 warning            |  条件是 |  条件是 |         是 |     条件可见 |
| State Patch 冲突  | State version mismatch   | 触发 dirty check，重新刷新                        |    否 |    否 |         是 |        否 |
| Context 超预算     | Budget Gate              | 摘要、引用化、优先级裁剪                               |    否 |  条件是 |         是 |        否 |
| Memory 写入失败     | Memory Commit Result     | Stage 可继续，标记 memory_degraded               |    否 |    是 |         是 | Final 可见 |
| Quality Gate 失败 | Gate Result              | repair / block / degrade / interrupt       |  条件是 |  条件是 |         是 |     条件可见 |
| 并发冲突            | context_version mismatch | 重新生成 Context View                          |    否 |    否 |         是 |        否 |
| 权限不足            | permission denied        | filter / block / human review              |  条件是 |  条件是 |         是 |     条件可见 |
| Trace 写入失败      | trace store error        | audit_degraded；高风险 Stage block             |  条件是 |    是 | 是，若可写失败摘要 | Final 可见 |
| Runtime 超时      | timeout policy           | 使用上一个安全 Context 或 block                    |  条件是 |    是 |         是 |     条件可见 |
| Context 污染      | Contamination Gate       | invalidate cache、block、rollback request    |    是 |    是 |         是 |     条件可见 |
| Artifact 不可读    | source integrity check   | reference-only / skip / degrade            |    否 |    是 |         是 |       可见 |
| 必需证据不足          | Evidence Gate            | request retrieval / degrade / human review |  条件是 |    是 |         是 |        是 |

---

# 16. 数据结构设计

## 16.1 ContextRefreshRequest

```yaml
ContextRefreshRequest:
  # runtime-only
  request_id: string              # 本次刷新请求 ID
  requested_by: string            # controller / runtime_kernel / event_service
  invocation_reason: string       # stage_start / agent_call / state_committed / replay

  # state-persisted refs
  meeting_id: string              # Meeting 实例
  meeting_type: string            # 会议类型
  stage_id: string                # 当前 Stage
  turn_id: string | null          # 当前 Turn，可为空
  agent_id: string | null         # 目标 Agent，可为空

  # trace-only
  trace_context:
    trace_id: string
    parent_trace_id: string | null
    replay_mode: boolean

  # runtime-only refs
  current_versions:
    state_version: number
    memory_version: number | null
    message_cursor: number | null
    event_cursor: number | null

  # runtime-only
  latest_refs:
    latest_message_ref: string | null
    latest_event_ref: string | null
    latest_patch_ref: string | null

  # runtime-only / template-persisted
  context_policy_ref: string      # 当前 Context Policy
  permission_snapshot_ref: string # 权限快照
  budget_policy_ref: string       # 预算策略
```

## 16.2 ContextView

```yaml
ContextView:
  # state-persisted
  context_view_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string | null
  version: number
  status: "ready" | "degraded" | "blocked"

  # runtime-only for Agent Gateway
  invocation_task:
    goal: string
    instruction: string
    output_contract_ref: string

  # runtime-only, may be rendered into prompt
  visible_context:
    meeting_summary: object
    stage_goal: string
    turn_goal: string | null
    visible_state: object
    relevant_messages: array
    committed_events: array
    evidence_pack: array
    memory_digest: object | null
    artifact_refs: array
    known_unknowns: array
    assumptions: array

  # runtime-only, injected as boundary
  constraints:
    role_boundary: array
    permission_boundary: array
    cognitive_boundary: array
    historical_boundary: array
    forbidden_knowledge: array

  # state-persisted summary
  degraded:
    is_degraded: boolean
    reasons: array
    user_visible_summary: string | null

  # trace-only
  manifest_ref: string
  context_hash: string
```

## 16.3 ContextViewManifest

```yaml
ContextViewManifest:
  # state-persisted + trace
  manifest_id: string
  context_view_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string | null

  source_versions:
    state_version: number
    memory_version: number | null
    message_cursor: number | null
    event_cursor: number | null

  source_refs:
    included: array
    omitted:
      - ref: string
        reason: string

  policies:
    context_policy_ref: string
    visibility_rule_ref: string
    permission_snapshot_ref: string
    boundary_contract_ref: string
    budget_policy_ref: string

  budget:
    max_tokens: number
    used_tokens: number
    strategy: string
    omitted_due_to_budget: array

  quality:
    gate_results: array
    contamination_detected: boolean
    degraded: boolean
    degraded_reasons: array

  trace:
    trace_id: string
    parent_trace_id: string | null
    context_hash: string
    created_at: string
```

## 16.4 ContextStatePatchProposal

```yaml
ContextStatePatchProposal:
  # state-persisted after commit
  patch_proposal_id: string
  patch_type: "context_state_patch"
  meeting_id: string
  stage_id: string
  turn_id: string | null

  operations:
    - op: "set"
      path: "/context/current_context_view_ref"
      value: "ctxv_001"
    - op: "set"
      path: "/context/context_view_manifest_ref"
      value: "ctxm_001"
    - op: "set"
      path: "/context/version"
      value: 4
    - op: "set"
      path: "/context/degraded"
      value: false

  validation_required:
    - "permission_check"
    - "conflict_check"
    - "transaction_commit"

  trace_ref: "trace://ctx_refresh/1001"
```

## 16.5 InvocationContextPackage

```yaml
InvocationContextPackage:
  # runtime-only
  package_id: string
  context_view_id: string
  agent_id: string
  stage_id: string
  turn_id: string | null

  prompt_sections:
    system_boundary: object
    stage_instruction: object
    context_view: object
    output_protocol: object
    forbidden_actions: array

  permissions:
    readable_scopes: array
    writable_scopes: array
    forbidden_scopes: array

  expected_output:
    protocol_ref: string
    required_fields: array
    forbidden_fields: array

  trace:
    trace_id: string
    context_hash: string
```

---

# 17. API / Interface 设计

| API                                       | 输入                                                 | 输出                       | 调用方                        | 失败处理                             |
| ----------------------------------------- | -------------------------------------------------- | ------------------------ | -------------------------- | -------------------------------- |
| `compile_context_policy(...)`             | meeting_type_template、stage_template               | effective_context_policy | Runtime Manifest Compiler  | 编译失败则阻止 Meeting 创建               |
| `request_context_refresh(...)`            | ContextRefreshRequest                              | ContextRefreshResult     | Controller / Event Service | 输入缺失则 block / degrade            |
| `should_refresh_context(...)`             | versions、dirty_markers、current_context_view        | refresh_decision         | Runtime Kernel             | 无法判断则保守刷新                        |
| `collect_context_sources(...)`            | state refs、memory refs、message refs、artifact refs  | ContextSourceSet         | Context View Runtime       | 缺失 source 记录 gap                 |
| `apply_visibility_filter(...)`            | source_set、permission_snapshot、visibility_rule     | VisibleSourceSet         | Context View Runtime       | 越权 source 过滤；严重污染 interrupt      |
| `apply_boundary_contract(...)`            | visible_source_set、agent_profile、boundary_contract | BoundaryFilteredSet      | Context View Runtime       | 失败则 repair / block               |
| `allocate_context_budget(...)`            | scoped_source_set、budget_policy、model_limit        | ContextBudgetPlan        | Context View Runtime       | 超预算则摘要或降级                        |
| `build_context_view(...)`                 | budgeted_source_set、stage_contract、agent_profile   | ContextView              | Context View Runtime       | schema 失败则 repair                |
| `validate_context_view(...)`              | context_view、gate_policy                           | GateResult               | Quality Gate Arbiter       | fail 返回 block / repair / degrade |
| `compile_invocation_context_package(...)` | context_view、agent_profile、output_protocol         | InvocationContextPackage | Agent Invocation Gateway   | 缺必要段落则 block                     |
| `propose_context_state_patch(...)`        | context_view_manifest                              | StatePatchProposal       | Context View Runtime       | patch 不合法则 block                 |
| `invalidate_context_view(...)`            | context_view_id、reason                             | invalidation_result      | Controller / Event Service | 权限不足则 skip + trace               |
| `audit_context_view(...)`                 | context_view_manifest、trace_context                | AuditResult              | Trace Replay Audit         | source 缺失则 incomplete_replay     |
| `summarize_context_limitations(...)`      | degraded flags、gap reports                         | user_visible_summary     | Output Generator           | 无法摘要则保留结构化 limitation            |

---

# 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                      | 特殊规则                                         | 输出影响                     |
| ------ | --------------------------- | -------------------------------------------- | ------------------------ |
| 创意推进   | 控制发散 / 收敛阶段看到不同上下文          | 发散阶段避免过早注入评价结果；收敛阶段注入筛选标准                    | Final Output 标注创意来源、筛选依据 |
| 方案评审   | 注入方案、标准、约束、证据               | 评价 Agent 必须看到 rubric 和 evidence，不应看到其他评审私密草稿 | 输出包含证据覆盖和评审限制            |
| 红队挑战会议 | 控制攻击面、风险、修复建议的上下文边界         | 红队可见目标系统信息，但不一定可见蓝队修复策略                      | 输出保留风险依据和受限信息说明          |
| 剧情推演   | 保持世界状态、因果链、时间线一致            | 角色只能看到当前剧情时点可见信息                             | 输出包含状态变化依据               |
| 决策会议   | 给不同评估 Agent 注入候选方案、标准、权重、约束 | 决策前必须注入完整候选集和评分标准                            | 输出包含上下文完整性、缺失信息、决策置信度    |
| 历史人物扮演 | 控制历史时间点和人物认知边界              | 禁止后世知识、现代概念、作者视角污染                           | 输出可标注“基于某历史时点”           |
| 沙盒推演   | 注入当前资源、行动、后果、环境状态           | 未提交 Action 后果不能当正式 State                     | 输出包含状态 diff 和不确定性        |
| 头脑风暴   | 动态切换广泛背景与收敛标准               | 前期多样化，后期注入聚类、评分、约束                           | 输出体现发散来源和收敛依据            |
| 小说人物模拟 | 控制角色私有认知、章节版本、人物关系          | 角色不能看到未来章节、作者设定、其他角色私密心理                     | 输出标注章节版本和认知限制            |
| 宣发方案评价 | 注入品牌、目标人群、渠道、竞品、合规风险        | 证据边界强；不可把未验证市场假设当事实                          | 输出包含风险、证据、假设、限制          |

最依赖本模块的会议类型：

```text
1. 小说人物模拟
2. 历史人物扮演
3. 剧情推演
4. 沙盒推演
5. 决策会议
6. 宣发方案评价
```

因为这些会议对认知边界、证据边界、状态一致性、时间线一致性要求最高。

适配方式：

```yaml
meeting_type_context_policy:
  decision_meeting:
    visibility_rule: "stage_scope_plus_role_relevant"
    budget_strategy: "evidence_first"
    required_gates:
      - "required_context_gate"
      - "evidence_coverage_gate"

  novel_character_simulation:
    visibility_rule: "character_cognitive_scope"
    boundary_contract:
      - "no_future_chapter"
      - "no_author_omniscience"
      - "private_relation_memory_only"
    required_gates:
      - "cognitive_boundary_gate"
      - "timeline_gate"

  brainstorm:
    stage_overrides:
      divergence_stage:
        budget_strategy: "diversity_first"
        hide:
          - "final_evaluation"
      convergence_stage:
        budget_strategy: "criteria_first"
```

---

# 19. 运行示例

## 19.1 正常路径：决策会议中调用财务评估 Agent

### 输入

```text
会议类型：决策会议
当前 Stage：候选方案评估
目标 Agent：财务评估 Agent
当前已有：
- 3 个候选方案
- 5 条评价标准
- 成本约束
- 风险列表
- 前一轮市场 Agent 输出
```

### 当前 Stage

```text
stage_03_evaluate_options
目标：基于统一标准评估候选方案
```

### 触发原因

```text
Controller 准备调用 finance_reviewer_agent
触发 context refresh before agent invocation
```

### 模块处理过程

```text
1. 判断 state_version 已变化，需要刷新
2. 收集 candidate_options、criteria、constraints、risk_items、相关 Message
3. 过滤掉其他 Agent 私有草稿
4. 保留市场 Agent 已公开的结构化结论
5. 按 evidence_first 策略分配预算
6. 生成财务 Agent 专属 Context View
7. Gate 检查通过
8. 生成 Invocation Context Package
9. 写入 Context State Patch Proposal
10. 返回 continue
```

### 输出对象

```yaml
context_view:
  agent_id: "finance_reviewer"
  visible:
    - "candidate_options"
    - "evaluation_criteria"
    - "cost_constraints"
    - "public_market_findings"
  hidden:
    - "private_notes"
    - "uncommitted_patch"
  degraded: false
```

### 对 Controller 的影响

```text
Controller 收到 continue
→ 调用 Agent Invocation Gateway
→ Agent 使用该 Context View 生成财务评估 Message
```

### 对 State / Memory / Trace 的影响

```text
State:
- 写入 context_view_ref
- 写入 context_manifest_ref

Memory:
- 暂不写长期 Memory

Trace:
- 记录 source_refs、filter reasons、budget、context_hash
```

### 最终结果

```text
财务评估 Agent 只看到与财务评估相关的候选方案、标准、约束和公开结论，没有看到其他 Agent 私密信息，也没有把未提交 Patch 当事实。
```

---

## 19.2 异常 / 冲突 / 降级路径：小说人物模拟中出现未来章节信息污染

### 输入

```text
会议类型：小说人物模拟
当前 Stage：角色行为推演
目标 Agent：角色 A
当前章节版本：chapter_012
最新 Message：另一个 Agent 提到了 chapter_020 才发生的事件
```

### 当前 Stage

```text
stage_04_character_action_simulation
目标：基于 chapter_012 结束时角色认知推演下一步行为
```

### 触发原因

```text
Message 生成后触发 Context Dirty Check
Controller 准备继续调用角色 A
```

### 模块处理过程

```text
1. 收集最新 Message
2. Boundary Gate 检测到 future_chapter_leak
3. 标记该 Message 不可进入角色 A 的 Context View
4. 生成 context.contamination.detected Event
5. 生成 invalidate_context_cache Action Proposal
6. 重新构建角色 A 的 Context View
7. 由于前一轮部分讨论已被污染，生成 context_degraded flag
8. 返回 controller_instruction = repair_context
```

### 输出对象

```yaml
context_refresh_result:
  runtime_decision: "contamination_detected"
  controller_instruction:
    type: "repair_context"
    reason: "future_chapter_information_detected"
  emitted_events:
    - type: "context.contamination.detected"
  action_proposals:
    - type: "invalidate_context_cache"
      target: "ctxv_character_A_previous"
  state_patch_proposals:
    - type: "context_degraded_patch"
      reason: "future_chapter_leak_filtered"
```

### 对 Controller 的影响

```text
Controller 暂停角色 A 调用
→ 执行 Repair Loop
→ 重新生成无未来信息的 Context View
→ 将本 Stage 标记为 partial/degraded
→ 继续执行或插入边界修复 Stage
```

### 对 State / Memory / Trace 的影响

```text
State:
- Context State 写入 contamination marker
- Stage State 写入 degraded flag

Memory:
- 不写入长期角色 Memory，避免污染

Trace:
- 记录污染来源、过滤原因、修复过程
```

### 最终结果

```text
角色 A 没有看到 chapter_020 信息；Stage 可以继续，但最终输出必须说明该轮存在上下文污染并已过滤，推演结果置信度降低。
```

---

# 20. MVP 版本设计

## 20.1 MVP 必须实现

```text
1. ContextRefreshRequest
2. ContextView
3. ContextViewManifest
4. Agent 调用前强制生成 Context View
5. 基础 Visibility Filter
6. 基础 Permission Check
7. 基础 Context Budget
8. Context State Patch Proposal
9. Context Trace Record
10. Context Degraded Flag
11. Required Context Gate
12. Stage / Agent / Turn 三种 Scope
```

## 20.2 MVP 可以不做

```text
1. 多分支 Timeline
2. 高级语义压缩
3. 自动上下文摘要优化
4. 大规模向量检索调度
5. 可视化调试面板
6. 多模型预算自适应
7. 复杂并发冲突解决
8. 自动人审工作流
9. 高级 Replay UI
10. 跨 Meeting Context Reuse
```

## 20.3 MVP 数据结构

```yaml
mvp_context_view:
  context_view_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string
  source_refs: array
  visible_state: object
  relevant_messages: array
  memory_digest: object | null
  constraints: array
  omitted_refs:
    - ref: string
      reason: string
  degraded:
    is_degraded: boolean
    reasons: array
  context_hash: string
  trace_id: string
```

## 20.4 MVP Runtime 流程

```text
Stage / Agent Invocation Request
→ collect state + recent messages + memory digest
→ filter by agent visibility
→ trim by stage goal
→ apply simple token budget
→ build Context View
→ validate required fields
→ write Context View Manifest to Trace
→ propose Context State Patch
→ return Invocation Context Package
```

## 20.5 MVP 验收标准

```text
1. 任意 Agent 调用必须绑定 context_view_id。
2. Participant Agent 看不到其他 Agent 私有 Memory。
3. 小说人物模拟中，角色看不到未来章节信息。
4. 决策会议中，评估 Agent 必须看到候选方案和评价标准。
5. Context View 超预算时会裁剪并记录 omitted_refs。
6. Context View 缺少必需信息时会标记 degraded 或 block。
7. Replay 时能知道某个 Agent 当时看到了哪些 source。
8. Context State 不由本模块直接写入，而是通过 State Patch Proposal。
9. Final Output 能显示关键 context limitation。
```

---

# 21. 完整版扩展方向

| 扩展方向               | 说明                                                       |
| ------------------ | -------------------------------------------------------- |
| 并发                 | 多 Agent 并行调用时，为每个 Agent 生成独立 context_view_version        |
| 分支 Timeline        | 沙盒推演、剧情推演支持 branch_context_view                          |
| 多候选方案              | 为不同候选方案构造不同 Context View                                 |
| 回滚                 | Context 污染后可回滚 Context State Manifest                    |
| 权限系统               | 支持细粒度 state slice / memory slice / artifact scope        |
| 可视化调试              | 展示 included / omitted / filtered / degraded              |
| Replay             | 根据 manifest 复现 Agent 输入                                  |
| 审计                 | 检查越权、污染、证据不足、预算裁剪                                        |
| 质量门禁               | 增加语义级边界检测、证据覆盖率评分                                        |
| Memory Commit      | 将 context_digest、limitations、unresolved gaps 写入长期 Memory |
| Trace 压缩           | 对长 Context View 只保存 hash + source refs + digest          |
| Artifact 管理        | 大文件仅注入摘要、表格切片、引用                                         |
| Runtime Patch      | 用户中途修改目标时触发 context policy patch                         |
| Impact Analysis    | State / Memory 变更后分析影响哪些 Context View                    |
| Adaptive Budget    | 按模型、Agent、Stage 动态分配上下文预算                                |
| Context Simulation | 在调用 Agent 前模拟上下文是否足够完成任务                                 |
| Context Diff       | 对比两次 Context View 差异，帮助 Debug                            |
| Context Risk Score | 给每次 Context View 计算污染风险分                                 |

---

# 22. 工程落地建议

## 22.1 模块形态

推荐定位：

```text
Runtime Component + Policy Service + Protocol Layer
```

不建议做成单个 Agent。

原因：

```text
1. 它需要强确定性、可测试、可回放。
2. 它涉及权限、状态版本、Trace，不适合完全交给 LLM。
3. 它可以调用 Service Agent 做摘要、边界检测、语义相关性判断，但核心流程应由 Runtime 控制。
```

可调用的 Service Agent：

```text
Context Summarizer Agent
Boundary Check Agent
Evidence Selector Agent
Memory Relevance Agent
Context Risk Assessor Agent
```

但这些只是执行器，不是模块本体。

## 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务，作为 Runtime 内部模块即可。
```

完整版：

```text
可以拆成独立 Context Service，尤其当 Memory 检索、Artifact 摘要、权限审计、Replay 较复杂时。
```

## 22.3 是否需要持久化

需要分层持久化：

| 内容                    | 位置                            |
| --------------------- | ----------------------------- |
| Context Policy        | Template Store                |
| Context View Manifest | Context State + Trace Store   |
| Context View 全文       | Runtime Cache，必要时 Trace Store |
| Source refs           | Trace Store                   |
| Degraded Flag         | Stage State / Meeting State   |
| Context Digest        | Stage State / Memory，可选       |
| Contamination Report  | Audit Store                   |

## 22.4 是否需要缓存

需要。

缓存键建议：

```text
meeting_id
stage_id
turn_id
agent_id
state_version
memory_version
message_cursor
permission_snapshot_hash
context_policy_hash
```

缓存失效条件：

```text
State Patch committed
Memory committed
Permission changed
Visibility Rule changed
Stage changed
Turn changed
Agent changed
Context contamination detected
User interrupt
```

## 22.5 是否需要事件驱动

需要。核心事件：

```text
stage.started
turn.started
agent.invocation.requested
agent.output.normalized
message.created
event.processed
action.proposed
state.patch.committed
memory.committed
quality.gate.failed
interrupt.received
context.contamination.detected
```

## 22.6 是否需要事务

需要，但范围有限：

```text
Context View Manifest 写入 Context State
Context Dirty Marker 更新
Context Degraded Flag 更新
Context Cache Invalidation
```

业务状态不由本模块事务处理。

## 22.7 是否需要异步执行

| 任务                        | 是否异步 |
| ------------------------- | ---: |
| Agent 调用前 Context View 生成 |    否 |
| Memory 检索                 |    可 |
| Artifact 摘要               |    可 |
| Context Dirty Check       |    可 |
| Replay Audit              |    可 |
| Impact Analysis           |    可 |

## 22.8 是否需要测试桩

必须需要：

```text
Fake State Store
Fake Memory Store
Fake Permission Runtime
Fake Message Store
Fake Event Service
Fake Artifact Store
Fake Quality Gate Arbiter
Fake Trace Store
```

## 22.9 推荐工程结构

```text
/modules/context-view-runtime/
  index.ts
  types.ts
  runtime.ts
  policy.ts
  compiler.ts
  source-collector.ts
  visibility-filter.ts
  boundary-filter.ts
  budget-manager.ts
  view-builder.ts
  manifest.ts
  gate-adapter.ts
  patch-proposal.ts
  cache.ts
  trace.ts
  replay.ts
  errors.ts
  tests/
    context-refresh.spec.ts
    visibility-filter.spec.ts
    budget-manager.spec.ts
    boundary-contract.spec.ts
    replay.spec.ts
    contamination.spec.ts
```

---

# 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                   |
| ----------------------------------------- | ---: | -------------------------------------------------------------------- |
| Stage-driven                              |    是 | Context View 按 Meeting / Stage / Turn / Invocation 构建，不提供自由群聊上下文     |
| Controller 轻量调度                           |    是 | Controller 只调用本模块并解释 instruction，不内置上下文规则                            |
| Service / Participant 分离                  |    是 | 本模块不是 Participant Agent，可调用 Service Agent 但不扮演参会角色                   |
| Agent Output 不直写 State                    |    是 | Agent 输出只作为 Message / Event / Action / Patch 候选源，不直接更新 Context State |
| Message / Event / Action / State Patch 分层 |    是 | 本模块读取各层对象，但不混淆语义                                                     |
| Context 动态刷新且不污染                          |    是 | 核心职责就是动态刷新、权限过滤、边界检查、污染检测                                            |
| Permission / Capability 受控                |    是 | 每个 source 注入前检查 permission_snapshot                                  |
| Quality Gate 过程化                          |    是 | Agent 调用前、Stage 完成前都可触发 Context Gate                                 |
| Trace / Replay 可用                         |    是 | 保存 Context View Manifest、source refs、filter reasons、hash             |
| Memory Commit 受控                          |    是 | 只发 memory_commit_request，不直接写长期 Memory                               |
| 可降级、可中断、可回滚                               |    是 | 支持 degraded、interrupt、invalidate、rollback request                    |
| 可工程落地                                     |    是 | 提供数据结构、API、缓存、事务、测试桩和工程目录                                            |

---

# 24. 最终总结

```text
Context Refresh 与 Context View 更新模块的本质是：
Multi-Agent Meeting Runtime 的上下文安全与上下文一致性运行时。

它不是简单 Prompt 拼接器，也不是 Memory Retriever。
它负责在每一次 Stage、Turn、Agent Invocation 前后，根据状态版本、消息事件、权限可见性、认知边界、预算和质量门禁，生成一个可追踪、可复现、可裁剪、可降级的 Context View。

它最核心的价值是：
让 Agent 既能获得完成当前任务所需的信息，又不会看到不该看的信息、使用未提交状态、污染长期记忆、突破角色认知边界，或让系统退化成自由群聊。

MVP 应先实现：
Agent 调用前强制 Context View、基础可见性过滤、Context Budget、Context View Manifest、Trace、Context Degraded Flag、Context State Patch Proposal。

完整版再扩展：
并发版本控制、分支 Timeline、上下文污染回滚、Evidence-aware Context、可视化 Debug、Replay Audit、Context Impact Analysis 和自适应预算管理。
```
