我按你已有设计中的几个固定约束来展开：系统是 Meeting Type Template + Controller 严格执行 Stage 流程；Participant / Service Agent 分离；Context Package / Agent Context View 需要受可见性控制；状态写入必须经 State Manager，长期记忆由 Memory System 控制。  

# 380_Context Budget Manager 设计模块设计文档

## 1. 模块一句话定义

**Context Budget Manager 是 Multi-Agent Meeting Runtime 中负责在每次 Stage / Turn / Agent Invocation 前，把有限上下文预算分配给目标、状态、记忆、消息、证据、约束、角色认知与输出契约的 Runtime Policy Component，用来保证 Agent 拿到“足够但不过界”的 Context View。**

它解决的不是简单 token 截断问题，而是：

```text
在 Stage-driven Runtime 中，
如何让每个 Agent 在正确时间、正确权限、正确预算内，
看到足够完成当前 Stage 任务的信息，
但看不到会污染认知、越权、泄露未来、破坏状态一致性的内容。
```

建议命名修正：

```text
Context Budget Manager
→ 更准确名称：Context Budget & Allocation Manager
```

但为了和你的模块编号一致，本文仍使用：

```text
380_Context Budget Manager
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Context Budget Manager 的后果                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| 流程控制问题                        | Stage 启动时不知道当前上下文是否足够；Agent 调用可能因为上下文过长失败；Turn Mode 中越到后面上下文越膨胀，导致无法稳定执行。            |
| Agent 输出不可控问题                 | Agent 可能拿到过多历史消息、无关观点、内部监督报告或其他 Agent 私有推理，导致跑题、重复、过拟合前文或提前收敛。                       |
| State 污染问题                    | 未经预算与可见性裁剪的状态被直接注入 Agent，Agent 输出会引用不该见的信息，后续 Message / Event / Action 可能携带污染源。      |
| Message / Event / Action 混乱问题 | 所有消息都被塞入上下文，Agent 难以区分哪些是通信 Message、哪些是 Runtime Event、哪些是可执行 Action，导致自然语言输出带有伪操作意图。 |
| Context 污染问题                  | 历史人物看到现代知识、小说角色看到未来章节、沙盒 actor 看到其他分支、评审 Agent 看到尚未公开的监督结论。                          |
| Trace / Replay 不可用问题          | 如果每次 Agent 看到的上下文不是结构化、可引用、可回放的 Context View，Replay 时无法复现为什么 Agent 输出了某句话。           |
| 质量门禁缺失问题                      | 没有预算质量检查，系统只在模型报错或输出失败后才发现上下文超限、证据不足、关键约束缺失。                                         |
| 工程扩展困难问题                      | 每个 Meeting Type 都自己写上下文拼接逻辑，导致 Prompt、Runtime、Memory、Permission、Trace 之间耦合严重。        |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Context Budget Manager 的解决方式                                                           |
| ---------------------- | -------------------------------------------------------------------------------------- |
| 上下文充分性 vs 认知隔离         | 通过 Budget Slice + Visibility Rule + Boundary Filter，在足够信息和信息隔离之间做可解释分配。                |
| 长历史记忆 vs 当前 Stage 目标   | 只把与当前 Stage Goal、Agent Role、Invocation Reason 相关的信息进入上下文。                              |
| Agent 自主性 vs 系统可控性     | Agent 可以基于 Context View 自主生成内容，但 Context View 由 Runtime 控制。                            |
| 流程灵活性 vs 状态一致性         | 不同 Stage 可配置不同预算策略，但所有上下文都来自 State / Memory / Message 的受控视图。                           |
| 多 Agent 并发 vs 上下文公平性   | Turn Mode 或并发调用时，为多个 Agent 分配独立预算，避免某个 Agent 占用过多上下文。                                  |
| 质量判断 vs Controller 轻量化 | Controller 不判断上下文是否够用；Context Budget Manager 返回 allow / compress / degrade / block 指令。 |
| 证据完整性 vs Token 限制      | 通过 evidence tier、summary tier、reference tier 分层注入证据。                                   |
| Replay 精确性 vs Trace 成本 | 保存 Context Manifest、片段引用、预算决策，而不是全量复制所有上下文。                                            |

---

## 3. 模块在系统中的位置

Context Budget Manager 主要属于：

```text
Context Management 层
+ Agent Invocation 层
+ Permission / Capability 层
+ Runtime Kernel 辅助策略层
+ Trace / Audit 层
```

它不是 Participant Agent，也不是普通 Service Agent。更准确地说，它是：

```text
Runtime Component + Policy Service + Context Protocol Layer
```

### 3.1 所属层级判断

| 层级                        | 是否属于 | 说明                                                  |
| ------------------------- | ---: | --------------------------------------------------- |
| Runtime Kernel 层          |    是 | Runtime Kernel 可调用它判断当前上下文是否可执行。                    |
| Controller 层              |   间接 | Controller 调用它，但不内置预算策略。                            |
| Protocol 层                |    是 | 产出 Context Budget Plan、Context View Manifest 等协议对象。 |
| Message / Event 层         |   间接 | 读取 Message / Event 摘要，但不替代 Message / Event Service。 |
| Agent Invocation 层        |    是 | 每次调用 Agent 前必须经过预算分配。                               |
| State Management 层        |   间接 | 读取 State 引用，必要时生成 Context State Patch Proposal。     |
| Context Management 层      |   核心 | 这是它的主层级。                                            |
| Memory 层                  |    是 | 决定哪些 Memory 片段能进入上下文。                               |
| Quality Gate 层            |    是 | 触发 Context Sufficiency / Boundary / Budget Gate。    |
| Trace / Audit 层           |    是 | 记录预算决策、裁剪原因、上下文引用。                                  |
| Permission / Capability 层 |    是 | 所有上下文片段必须先通过权限与可见性过滤。                               |
| Artifact / Object Store 层 |   间接 | 大型附件、文档、图表只注入摘要、片段或引用。                              |

### 3.2 和核心对象关系

| 对象                               | 关系                                                                                                   |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Stage 启动前、Agent 调用前、Turn 收敛前调用它；它返回预算计划、上下文裁剪结果、是否可继续执行。                                |
| Runtime Kernel                   | Kernel 可把它作为 Agent Invocation 的前置必经组件，保证没有预算计划就不能调用 Agent。                                           |
| Stage Runtime                    | Stage Runtime 提供 stage_goal、stage_input_rule、expected_output、completion_criteria；本模块按 Stage 目标分配上下文。 |
| Turn Runtime                     | Turn Mode 中按 turn_index、turn_policy、convergence_strategy 动态调整上下文，例如减少重复历史、保留关键分歧。                    |
| Agent Invocation Gateway         | Gateway 调用它获取最终 Agent Context View；无 Context View Manifest 不允许发起模型调用。                                |
| Agent Output Normalizer          | 不直接依赖；但 Agent 输出后的可解析性会反向影响下一轮预算，例如增加 schema reminder 或 evidence requirement。                        |
| Message System                   | 读取 Message Stream 的结构化摘要、最近消息、关键消息引用；不直接修改 Message。                                                  |
| Event Service                    | 接收 context_budget_exceeded、context_boundary_violation、context_degraded 等事件；本模块不直接处理所有事件。             |
| Action Pipeline                  | 一般不生成业务 Action；只可能生成 context_refresh_request 或 budget_reallocation_action_proposal。                  |
| State Management Agent           | 本模块不直接写 State；仅提交 Context State Patch Proposal，例如记录本 Stage 使用的 budget plan。                          |
| Memory System                    | 请求 memory retrieval、memory compression、memory ranking；决定哪些 Memory 片段进入当前 Context View。               |
| Context Manager                  | 强依赖；Context Manager 负责构建 Context Package，本模块负责预算分配和裁剪策略。                                             |
| Quality Gate Arbiter             | 协作触发 Context Sufficiency Gate、Boundary Gate、Evidence Coverage Gate。                                  |
| Trace Replay Audit               | 记录每次上下文预算输入、输出、裁剪理由、片段引用，用于 Replay。                                                                  |
| Permission Runtime               | 强依赖；预算分配前必须先做可见性与权限过滤。                                                                               |
| Artifact Store / Object Registry | 对大对象只注入 artifact_ref、summary、selected excerpts，不直接把大对象全文塞入上下文。                                       |

---

## 4. 模块核心职责

| 职责                     | 说明                                                          | 输入                                                  | 输出                          | 触发时机                       | 下游影响                              |
| ---------------------- | ----------------------------------------------------------- | --------------------------------------------------- | --------------------------- | -------------------------- | --------------------------------- |
| 预算策略解析                 | 从 Meeting Type / Stage Template / Agent Profile 解析预算规则      | meeting_type、stage_template、agent_profile           | effective_budget_policy     | Meeting 创建、Stage 启动前       | 影响所有 Context View 构造              |
| 上下文预算分配                | 将总 token / object / evidence / memory 预算分配到不同 Context Slice | stage_goal、agent_role、invocation_reason、model_limit | context_budget_plan         | Agent 调用前                  | 决定 Agent 能看到哪些信息                  |
| 上下文片段排序                | 对 State、Memory、Message、Artifact 片段按相关性、必要性、权限、时效排序          | candidate_context_items                             | ranked_context_items        | Context Refresh 后          | 决定裁剪优先级                           |
| 可见性预算过滤                | 先按 Permission / Visibility 排除不可见内容，再做预算选择                   | permission_snapshot、visibility_rule、context_items   | visible_budget_candidates   | Agent 调用前                  | 防止认知越界和权限越界                       |
| Context View 编译        | 将预算选择结果编译成 Agent 可用的 Context View                           | budget_plan、ranked_items、stage_contract             | agent_context_view、manifest | Agent Invocation Gateway 前 | 直接影响 Prompt 输入                    |
| 压缩策略选择                 | 当超预算时选择摘要、引用、分层证据、滑动窗口、关键点保留等策略                             | overflow_report、compression_policy                  | compression_plan            | Context 超预算时               | 避免直接失败                            |
| 证据覆盖控制                 | 保证评价、决策、红队、历史类 Stage 中关键 claim 有 evidence budget            | claim_requirements、evidence_items                   | evidence_budget_allocation  | Stage 输出前 / Agent 调用前      | 影响输出可信度                           |
| Turn Mode 预算治理         | 多轮执行时控制最近消息、历史摘要、未解决分歧、已确认结论的比例                             | turn_state、message_stream、convergence_state         | turn_context_budget_plan    | 每轮 Turn 前                  | 防止上下文膨胀和重复发言                      |
| 降级与阻断决策                | 当预算不足、关键上下文缺失、压缩失败、权限冲突时返回降级或阻断指令                           | budget_validation_result                            | controller_instruction      | Stage / Agent 调用前          | Controller 决定继续、跳过、降级或中断          |
| Context Trace 记录       | 记录每次预算决策、被选片段、被裁剪片段、原因、版本                                   | trace_context、budget_plan、manifest                  | context_budget_trace_record | 每次运行后                      | 支持 Replay / Audit                 |
| Context State Patch 提议 | 必要时生成对 Context State 的更新提议，如预算使用量、degraded 标记               | budget_result、degradation_reason                    | state_patch_proposal        | 预算结果确定后                    | 经 State Pipeline 写入 Context State |
| Debug 视图生成             | 为开发者展示 Agent 实际看到什么、哪些被裁掉、为什么                               | manifest、trace_record                               | debug_context_report        | Debug / Replay 时           | 提升工程可观测性                          |

---

## 5. 模块不负责什么

| 不负责事项               | 应交给谁                                         | 边界说明                                               |
| ------------------- | -------------------------------------------- | -------------------------------------------------- |
| 不负责主持会议流程           | Meeting Controller                           | 它只返回预算决策和上下文可用性，不决定 Stage 顺序。                      |
| 不负责生成 Agent 发言      | Participant Agent / Service Agent            | 它只决定输入，不生成业务观点。                                    |
| 不负责长期记忆检索算法本身       | Memory System                                | 它可以请求检索和排序，但不拥有 Memory Store。                      |
| 不负责权限最终裁决           | Permission Runtime                           | 它消费 permission_snapshot，不自己定义安全边界。                 |
| 不负责 State 正式写入      | State Management Agent                       | 它只能生成 State Patch Proposal。                        |
| 不负责 Message Routing | Message System                               | 它可影响 Message 是否进入 Context View，但不决定消息路由。           |
| 不负责 Event 消费主循环     | Event Service                                | 它可发布 context_budget 相关 Event，但不处理全部 Runtime Event。 |
| 不负责 Output 生成       | Output Generator                             | 它可为输出保留 evidence / summary budget，但不写最终报告。         |
| 不负责质量评价内容好坏         | Quality Gate Arbiter / Supervisor            | 它只做上下文充分性、边界、预算类 Gate。                             |
| 不负责复杂语义修复           | Repair Service / Context Compression Service | MVP 中只做规则压缩，不做多轮语义重写。                              |

MVP 不应该做：

```text
- 自动学习每个 Agent 的最优预算；
- 跨会议全局上下文优化；
- 多模型成本最优化；
- 复杂图检索；
- 完整可视化上下文编辑器；
- 用户手动拖拽上下文片段。
```

---

## 6. 核心概念与数据对象

| 概念                         | 定义                                                | 作用                            | 生命周期                    |      是否入 State | 是否入 Memory | 是否进入 Trace |   是否用户可见 |
| -------------------------- | ------------------------------------------------- | ----------------------------- | ----------------------- | -------------: | ---------: | ---------: | -------: |
| Context Budget Policy      | 某 Meeting Type / Stage / Agent 的上下文预算规则           | 定义预算上限、分配比例、压缩策略              | Template 生命周期           |       是，作为配置引用 |          否 |          是 |        否 |
| Effective Budget Policy    | 当前运行实例解析后的实际预算策略                                  | Runtime 执行依据                  | Meeting / Stage 生命周期    |              是 |          否 |          是 |        否 |
| Context Budget Plan        | 一次上下文预算分配计划                                       | 指定每类内容可占多少预算                  | 单次 Stage / Invocation   |             可选 |          否 |          是 |        否 |
| Context Slice              | 上下文预算中的类别片段，如 goal、state、memory、messages、evidence | 预算分配最小类别                      | 单次 Invocation           |              否 |          否 |          是 |        否 |
| Candidate Context Item     | 候选上下文片段                                           | 进入排序、过滤、裁剪                    | 临时                      |              否 |          否 |         可选 |        否 |
| Ranked Context Item        | 已排序的候选片段                                          | 决定保留顺序                        | 临时                      |              否 |          否 |          是 |        否 |
| Context View Manifest      | 记录最终 Context View 由哪些片段构成                         | Replay / Audit 的核心对象          | 单次 Invocation           |          是，引用级 |          否 |          是 |        否 |
| Agent Context View         | 真正传给 Agent 的上下文视图                                 | Agent Invocation 输入           | 单次 Invocation           | 否，通常不全量入 State |          否 |     可选保存引用 | Agent 可见 |
| Budget Overflow Report     | 预算超限报告                                            | 触发压缩、降级、阻断                    | 单次决策                    |             可选 |          否 |          是 |        否 |
| Compression Plan           | 压缩方案                                              | 决定如何摘要、折叠、引用化                 | 单次决策                    |             可选 |          否 |          是 |        否 |
| Context Sufficiency Result | 上下文是否足够完成任务的判断                                    | Gate / Controller 指令          | 单次决策                    |          是，摘要级 |          否 |          是 |    可显示摘要 |
| Boundary Violation Report  | 上下文越界报告                                           | 阻断调用、防止污染                     | 单次决策                    |              是 |          否 |          是 |  可显示降级摘要 |
| Budget Usage Record        | 实际预算消耗记录                                          | 监控、优化、成本分析                    | Invocation / Stage 生命周期 |          是，聚合级 |          否 |          是 |        否 |
| Context Degradation Mark   | 上下文降级标记                                           | 告诉下游输出需要显示 partial / degraded | Stage / Meeting 生命周期    |              是 |        条件性 |          是 |        是 |
| Context Refresh Request    | 请求 Context Manager 重建上下文                          | 解决过期、缺失、超限                    | 临时事件对象                  |              否 |          否 |          是 |        否 |
| Evidence Budget Allocation | 为证据、引用、claim 预留的预算                                | 防止输出无证据                       | Stage / Invocation      |             可选 |          否 |          是 |     部分可见 |

协议对象层级：

```text
ContextBudgetPolicy
  → EffectiveBudgetPolicy
    → ContextBudgetRequest
      → CandidateContextItem[]
        → RankedContextItem[]
          → ContextBudgetPlan
            → AgentContextView
            → ContextViewManifest
            → TraceRecord
            → optional StatePatchProposal
```

---

## 7. 输入与输出设计

### 7.1 输入

Context Budget Manager 接收的输入不是单一文本，而是结构化 Runtime Context。

| 输入                     | 说明                                                                            |
| ---------------------- | ----------------------------------------------------------------------------- |
| meeting_id             | 当前会议实例 ID。                                                                    |
| meeting_type           | 当前会议类型，用于选择默认预算策略。                                                            |
| stage_id               | 当前 Stage，用于读取 Stage Input Rule、Output Rule、Completion Criteria。               |
| turn_id                | Turn Mode 下当前轮次。普通 Stage 可为空。                                                 |
| agent_id               | 当前待调用 Agent。Stage 级预算可为空。                                                     |
| invocation_reason      | 为什么调用 Agent，例如 divergent_idea_generation、risk_review、role_reply、state_update。 |
| current_state          | 当前 Meeting / Stage / Turn / Agent / Domain / Context State 引用。                |
| current_context_view   | 如果是刷新或压缩场景，传入旧 Context View。                                                  |
| latest_agent_output    | Agent 输出后进行下一轮预算时使用。                                                          |
| latest_message         | 当前最新 Message，可用于补充最近上下文。                                                      |
| latest_event           | 若由 Event 触发刷新，则传入事件。                                                          |
| action_proposal        | 如果 Action 需要上下文验证，传入 Action Proposal。                                         |
| state_patch_proposal   | 如果 Patch 需要证据上下文，传入 Patch Proposal。                                           |
| permission_snapshot    | 当前 Agent / Service / Runtime 的可见性、读写权限快照。                                     |
| memory_snapshot        | Memory 检索结果、长期记忆摘要、禁用记忆列表。                                                    |
| trace_context          | 当前 trace_id、parent_trace_id、replay_mode、debug_mode。                           |
| model_context_limit    | 当前模型可用最大上下文。                                                                  |
| reserved_output_budget | 为模型输出预留预算，避免输入占满。                                                             |
| stage_budget_override  | Stage Template 对预算的覆盖规则。                                                      |
| artifact_refs          | 附件、文件、图表、大型对象引用。                                                              |

### 7.2 输出

| 输出                      | 说明                                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| controller_instruction  | allow_invocation、compress_and_continue、degrade_and_continue、block_invocation、request_context_refresh。 |
| runtime_decision        | 本次预算决策：passed、compressed、degraded、blocked、needs_repair。                                               |
| normalized_object       | 标准化后的 Context Budget Plan / Manifest。                                                                 |
| message                 | 一般不生成业务 Message；可生成 system_budget_warning_message。                                                    |
| event                   | context_budget_allocated、context_budget_exceeded、context_boundary_violation、context_degraded。         |
| action_proposal         | 可生成 context_refresh_action_proposal、context_compression_action_proposal。                              |
| state_patch_proposal    | 更新 context_state.budget_usage、stage_state.degraded_reason。                                            |
| context_refresh_request | 请求 Context Manager 重建 Context Package。                                                                |
| quality_gate_request    | 请求 Context Sufficiency Gate / Boundary Gate / Evidence Coverage Gate。                                 |
| memory_commit_request   | 一般不直接生成；Stage 完成时可建议保存预算摘要或高价值压缩摘要。                                                                   |
| trace_record            | 记录输入引用、选择片段、裁剪片段、决策原因。                                                                                |
| audit_result            | Replay / Audit 时输出预算是否可复现、是否越权。                                                                       |
| user_visible_summary    | 仅在 degraded / partial / blocked 时向用户展示摘要。                                                             |

---

## 8. Runtime 执行流程

### Step 1：Controller / Gateway 发起预算请求

**调用方：**

```text
Meeting Controller
或 Agent Invocation Gateway
或 Stage Runtime
```

**输入：**

```text
stage_id、agent_id、invocation_reason、current_state、permission_snapshot、memory_snapshot
```

**处理：**

1. 验证 meeting / stage / agent 是否存在。
2. 读取 Stage Input Rule。
3. 读取 Agent Context Rule。
4. 读取模型上下文限制。
5. 计算可用输入预算：

```text
available_input_budget
= model_context_limit
- reserved_system_prompt_budget
- reserved_output_budget
- safety_margin
```

**输出：**

```text
ContextBudgetRequest
```

**失败处理：**

| 失败                      | 处理                   |
| ----------------------- | -------------------- |
| stage_id 缺失             | block_invocation     |
| agent_id 缺失但请求为 Agent 级 | block_invocation     |
| 模型限制未知                  | 使用默认保守预算，标记 degraded |
| permission_snapshot 缺失  | block_invocation     |

---

### Step 2：解析有效预算策略

**输入：**

```text
meeting_type、stage_template、agent_profile、runtime_parameters
```

**处理：**

按优先级解析：

```text
Agent override
> Stage Template override
> Meeting Type policy
> Runtime default policy
```

**输出：**

```text
EffectiveBudgetPolicy
```

**是否同步：** 同步执行。

**失败处理：**

策略冲突时采用更保守规则：

```text
更小预算
更严格可见性
更高证据保留
更高输出预留
```

---

### Step 3：收集候选上下文片段

**输入：**

```text
current_state、memory_snapshot、message_stream、artifact_refs、stage_contract
```

**处理：**

收集候选 Context Item：

```text
- meeting_goal
- hidden_task_ref，不直接暴露给 Participant Agent
- stage_goal
- stage_input_summary
- relevant_domain_state
- relevant_agent_state
- recent_messages
- unresolved_issues
- previous_stage_outputs
- relevant_memory
- evidence_refs
- artifact_summaries
- quality_warnings
- output_schema_contract
```

**输出：**

```text
candidate_context_items[]
```

**失败处理：**

Memory 读取失败时：

```text
use_state_only_context
mark memory_unavailable
emit context_memory_unavailable
continue if not required
```

---

### Step 4：权限与可见性过滤

**输入：**

```text
candidate_context_items、permission_snapshot、visibility_rule、agent_role
```

**处理：**

过滤：

```text
- hidden_task
- controller_internal_state
- other_agent_private_reasoning
- future_timeline
- other_branch_state
- uncommitted_memory
- supervisor_internal_report
- restricted_artifact
```

**输出：**

```text
visible_context_candidates[]
boundary_violation_report?
```

**失败处理：**

如果发现不可见内容已经进入旧 Context View：

```text
block_invocation
emit context_boundary_violation
request_context_refresh
write trace
```

---

### Step 5：相关性与必要性排序

**输入：**

```text
visible_context_candidates、stage_goal、agent_role、invocation_reason
```

**处理：**

排序维度：

```text
1. required_by_stage_input_rule
2. required_by_agent_context_rule
3. required_by_output_schema
4. evidence_for_current_claim
5. recency
6. unresolved_conflict
7. role_relevance
8. user_constraint_priority
9. memory_confidence
10. token_cost
```

**输出：**

```text
ranked_context_items[]
```

**是否可并发：**

可以并发处理不同来源：

```text
State ranking
Memory ranking
Message ranking
Artifact ranking
```

最终合并时必须同步。

---

### Step 6：预算分配与裁剪

**输入：**

```text
ranked_context_items、effective_budget_policy、available_input_budget
```

**处理：**

分配预算：

```yaml
default_budget_slices:
  system_instruction: 15%
  stage_goal_and_contract: 10%
  state_summary: 20%
  memory: 15%
  recent_messages: 15%
  evidence: 15%
  output_schema: 5%
  safety_and_boundary: 5%
```

按会议类型可覆盖。

**输出：**

```text
ContextBudgetPlan
BudgetOverflowReport?
```

**失败处理：**

超预算时进入 Step 7。

---

### Step 7：压缩与降级

**输入：**

```text
overflow_report、compression_policy、ranked_context_items
```

**处理顺序：**

```text
1. 删除 optional low relevance items
2. 用 summary 替代 raw messages
3. 用 artifact_ref 替代全文 artifact
4. 用 evidence_ref 替代长证据
5. 折叠已解决分歧
6. 降低历史粒度
7. 保留 hard constraints
8. 保留 current stage goal
9. 保留 output contract
```

**输出：**

```text
CompressionPlan
CompressedContextItems
ContextDegradationMark?
```

**失败处理：**

如果压缩后仍超预算：

```text
degrade_and_continue
或 block_invocation
```

判断依据：

```text
required_context_missing = true → block
optional_context_missing = true → degrade
```

---

### Step 8：Context Sufficiency Gate

**输入：**

```text
context_budget_plan、compressed_context_items、stage_input_rule
```

**处理：**

检查：

```text
- required context 是否存在
- required evidence 是否存在
- role boundary 是否完整
- output schema 是否包含
- hard constraints 是否包含
- memory 是否可用或已降级
```

**输出：**

```text
ContextSufficiencyResult
```

**失败处理：**

| Gate 结果                 | Controller 影响                           |
| ----------------------- | --------------------------------------- |
| passed                  | 允许 Agent Invocation                     |
| passed_with_degradation | 允许调用，但 Stage 标记 degraded                |
| failed_repairable       | 请求 Context Refresh / Compression Repair |
| failed_blocking         | 阻断 Agent 调用或 Stage 启动                   |

---

### Step 9：编译 Agent Context View

**输入：**

```text
approved_context_items、budget_plan、agent_profile、stage_contract
```

**处理：**

生成：

```text
- system boundary block
- stage goal block
- agent role block
- visible state block
- relevant memory block
- message summary block
- evidence block
- output format block
- forbidden knowledge block
```

**输出：**

```text
AgentContextView
ContextViewManifest
```

---

### Step 10：发出 Event / Patch / Trace

**输入：**

```text
budget_result、manifest、degradation_mark
```

**处理：**

可能生成：

```text
Event:
- context_budget_allocated
- context_budget_exceeded
- context_context_degraded
- context_boundary_violation

State Patch Proposal:
- context_state.budget_usage
- stage_state.context_degraded
- invocation_state.context_manifest_ref

Trace:
- context_budget_trace_record
```

**输出：**

```text
ControllerInstruction
TraceRecord
StatePatchProposal?
```

**是否影响 Stage 继续执行：**

| 情况                 | Stage 是否继续                            |
| ------------------ | ------------------------------------- |
| passed             | 继续                                    |
| compressed         | 继续                                    |
| degraded           | 继续，但 Stage / Final Output 显示 degraded |
| repair_required    | 暂停当前调用，先刷新上下文                         |
| blocking_violation | 阻断 Stage 或 Agent Invocation           |

### 简化流程图

```text
Controller / Agent Invocation Gateway
→ build_context_budget_request
→ resolve_effective_budget_policy
→ collect_candidate_context_items
→ permission_and_visibility_filter
→ rank_context_items
→ allocate_budget
→ compress_if_needed
→ run_context_sufficiency_gate
→ compile_agent_context_view
→ emit_event / state_patch_proposal / trace
→ return_controller_instruction
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 目的                                           |
| -------------------- | ---: | -------------------------------------------- |
| Meeting 创建时          |    是 | 解析会议类型默认预算策略。                                |
| Runtime Manifest 编译时 |    是 | 编译 Stage / Agent 级 budget contract。          |
| Stage 启动前            |    是 | 判断 Stage 必需上下文是否可用。                          |
| Agent 调用前            |   必须 | 生成 Agent Context View。                       |
| Agent 输出后            |   可选 | 更新下一轮上下文预算，尤其 Turn Mode。                     |
| Message 生成后          |   可选 | 判断消息是否进入 recent_messages slice。              |
| Event 进入队列后          |   可选 | 对 context_refresh_requested 等事件响应。           |
| Action 生成后           |   可选 | 为 Action 验证注入必要证据上下文。                        |
| State Patch 提交前      |   可选 | 检查 Patch 所引用证据是否仍在上下文内。                      |
| Stage 完成前            |    是 | 生成 Stage Output 所需 evidence / state view 预算。 |
| Final Output 前       |    是 | 为 Final Output 预留输出与证据摘要预算。                  |
| Interrupt 发生时        |    是 | 重建上下文，避免中断前后上下文污染。                           |
| Replay / Debug 时     |    是 | 根据 manifest 复现 Agent 当时看到的上下文。               |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
context_budget_request:
  request_id: "cbr_20260629_001"
  meeting_id: "meeting_123"
  meeting_type: "decision_meeting"
  stage_id: "stage_option_evaluation"
  turn_id: null
  agent_id: "agent_finance_reviewer"
  agent_type: "participant"
  invocation_reason: "evaluate_options_against_financial_constraints"

  model:
    model_id: "runtime_default_llm"
    context_limit_tokens: 128000
    reserved_output_tokens: 6000
    safety_margin_tokens: 4000

  current_state_refs:
    meeting_state_ref: "state.meeting.v12"
    stage_state_ref: "state.stage.option_eval.v3"
    domain_state_ref: "state.domain.decision.v8"
    message_stream_ref: "msg.stream.stage_option_eval"
    memory_snapshot_ref: "mem.snapshot.456"

  stage_contract:
    required_context:
      - "decision_problem"
      - "option_set"
      - "financial_constraints"
      - "evaluation_criteria"
    expected_output:
      schema_ref: "schema.option_evaluation_report"
    completion_criteria:
      - "all_options_scored"
      - "risks_identified"

  permission_snapshot:
    visibility_scope: "participant_agent_view"
    can_read:
      - "meeting_goal"
      - "stage_goal"
      - "domain_state.option_set"
      - "domain_state.constraints"
      - "memory.relevant_public"
    cannot_read:
      - "controller_internal_state"
      - "supervisor_private_notes"
      - "other_agent_private_reasoning"

  trace_context:
    trace_id: "trace_abc"
    parent_trace_id: "trace_stage_001"
    replay_mode: false
    debug_mode: true
```

### 9.3 它返回什么结果：YAML 示例

```yaml
context_budget_result:
  request_id: "cbr_20260629_001"
  runtime_decision: "compress_and_continue"

  controller_instruction:
    type: "allow_invocation"
    degraded: true
    reason:
      - "recent_messages_over_budget"
      - "raw_artifact_replaced_by_summary"
    next_step: "invoke_agent_with_context_view"

  budget_plan:
    total_input_budget_tokens: 118000
    allocated:
      system_instruction: 12000
      stage_contract: 8000
      state_summary: 26000
      memory: 16000
      recent_messages: 18000
      evidence: 24000
      output_schema: 6000
      boundary_constraints: 8000

  context_view:
    context_view_ref: "ctx.view.agent_finance_reviewer.001"
    manifest_ref: "ctx.manifest.001"
    included_item_refs:
      - "state.domain.option_set.v8"
      - "state.domain.financial_constraints.v4"
      - "msg.summary.stage_option_eval.turns_1_3"
      - "mem.item.market_assumption_17"
    excluded_item_refs:
      - ref: "supervisor.private.bias_note_02"
        reason: "not_visible_to_participant"
      - ref: "artifact.full_pdf.001"
        reason: "over_budget_replaced_by_summary"

  emitted_events:
    - event_type: "context_budget_compressed"
      severity: "P2"

  state_patch_proposal:
    patch_type: "context_state_update"
    target: "stage_state.context_budget"
    value:
      degraded: true
      compression_applied: true
      manifest_ref: "ctx.manifest.001"

  trace_record_ref: "trace.context_budget.001"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                  | Controller 行为                                                 |
| ----------------------- | ------------------------------------------------------------- |
| allow_invocation        | 调用 Agent Invocation Gateway。                                  |
| allow_with_compression  | 调用 Agent，但在 invocation record 中标记 compressed_context。         |
| degrade_and_continue    | 继续 Stage，但写入 degraded 标记，后续 Stage Output / Final Output 必须展示。 |
| request_context_refresh | 暂停当前调用，调用 Context Manager 重新生成 Context Package。               |
| request_memory_refresh  | 调用 Memory System 重新检索或摘要。                                     |
| request_quality_gate    | 调用 Quality Gate Arbiter 进行 sufficiency / boundary 检查。         |
| block_invocation        | 不调用 Agent，生成 blocked event，Controller 决定跳过、修复或中断。             |
| block_stage_start       | Stage 不启动，触发 missing_required_context 或 visibility_violation。 |
| terminate_meeting       | 仅在严重权限泄露、Trace 不可写且无法安全运行时使用。                                 |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                       |
| ----------------------- | ------------------------------------------------------------------------ |
| 是否读取 Message            | 是。读取 Message Stream、Stage Messages、Turn Messages、system messages 的结构化摘要。 |
| 是否生成 Message            | 通常不生成业务 Message；可生成 system_budget_warning_message。                       |
| 是否修改 Message            | 不修改原 Message。只选择、摘要、引用或排除。                                               |
| 是否决定 Message Routing    | 不决定。Routing 仍归 Message System。                                           |
| 是否影响 Message Visibility | 是，作为 Context View 的二次可见性过滤，但不改变原消息权限。                                    |
| 是否影响 Message-to-Event   | 间接影响。若 Message 因预算不足未进入 Agent Context，后续 Agent 不应基于该 Message 触发 Event。   |

Message 进入上下文的规则：

```text
raw_message
→ permission filter
→ relevance rank
→ budget allocation
→ raw / summary / ref
→ context_view
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                 |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 context_refresh_requested、memory_updated、stage_started、turn_completed、interrupt_received。     |
| 是否发布 Event            | 是，发布 context_budget_allocated、context_budget_exceeded、context_degraded、context_boundary_violation。 |
| 是否阻断 Event            | 不直接阻断 Event；可返回建议给 Event Service / Controller。                                                     |
| 是否重排 Event            | 不重排全局 Event Queue；但可建议 context_refresh 优先于 agent_invocation。                                       |
| 是否触发 Interrupt        | 严重越界、权限泄露、必需上下文缺失时可触发 context_blocking_interrupt。                                                  |
| 是否交给 Event Service 处理 | 是。所有 Event 通过 Event Service 入队。                                                                    |

典型 Event：

```yaml
event:
  event_type: "context_budget_exceeded"
  severity: "P2"
  source_module: "context_budget_manager"
  meeting_id: "meeting_123"
  stage_id: "stage_02"
  agent_id: "agent_critic"
  payload:
    overflow_tokens: 18200
    compression_applied: true
    degraded: true
```

### 10.3 和 Action 的关系

| 问题                                    | 设计                                                                 |
| ------------------------------------- | ------------------------------------------------------------------ |
| 是否生成 Action                           | 一般不生成业务 Action；可生成 context_refresh_action_proposal。                |
| 是否校验 Action                           | 只校验 Action 是否有足够上下文证据支持，不做业务权限最终裁决。                                |
| 是否将 Event 转为 Action                   | 不负责，Event-to-Action 属于 Event Handling / Action Pipeline。           |
| 是否判断 Action 是否越权                      | 初步检查上下文来源是否越权；最终由 Permission Runtime。                              |
| 是否决定 Action 是否进入 State Patch Pipeline | 可以建议 allow / reject / require_evidence，但 Controller / Pipeline 执行。 |

示例：

```yaml
action_proposal:
  action_type: "context_refresh_requested"
  reason: "required_context_missing"
  target:
    stage_id: "stage_red_team_review"
    agent_id: "agent_security_reviewer"
  required_items:
    - "threat_model"
    - "attack_surface_summary"
```

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                                                                                                    |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| 是否生成 Patch       | 是，但只生成 Context State / Stage Degradation / Budget Usage 相关 Patch Proposal。                                                            |
| 是否校验 Patch       | 可校验 Patch 引用的 context_manifest 是否存在。                                                                                                  |
| 是否合并 Patch       | 不合并，交给 State Patch Pipeline。                                                                                                          |
| 是否回滚 Patch       | 不直接回滚；通过 Transaction / Rollback 模块回滚。                                                                                                 |
| 是否触发 Transaction | 写入 Context State 时需要 transaction。                                                                                                     |
| 写入哪些 State       | Meeting State 聚合预算状态；Stage State 记录 degraded；Turn State 记录每轮上下文；Agent Invocation State 记录 manifest ref；Context State 记录 budget usage。 |

禁止：

```text
Context Budget Manager 不允许直接修改：
- domain_state
- candidate_state
- evaluation_state
- memory_state
- output_state
```

允许提议：

```yaml
state_patch_proposal:
  patch_id: "patch_ctx_budget_001"
  patch_type: "context_budget_usage_update"
  target_state: "context_state"
  transaction_required: true
  changes:
    - op: "set"
      path: "/stage_context/stage_02/agent_ctx/agent_critic/manifest_ref"
      value: "ctx.manifest.001"
    - op: "set"
      path: "/stage_context/stage_02/degraded"
      value: true
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                |
| -------------------------- | ------------------------------------------------- |
| 是否参与 Context Refresh       | 是。它决定是否需要 refresh、refresh 哪些 slice、是否压缩。          |
| 是否生成 Context View          | 是，生成预算后的 Agent Context View 或 Stage Context View。 |
| 是否裁剪上下文                    | 是，这是核心职责。                                         |
| 是否使用 Context Budget        | 是，它定义和执行 Context Budget。                          |
| 是否依赖 Visibility Permission | 必须依赖。先可见性过滤，再预算分配。                                |
| 是否防止信息越界                   | 是，防止认知越界、历史越界、证据越界、权限越界、分支越界。                     |
| 是否影响 Agent Invocation      | 直接影响。无通过的 Context Budget Result，不应调用 Agent。       |

Context View 分层：

```text
Stage Context View
  → Turn Context View
    → Agent Context View
      → Prompt Input Blocks
```

默认 Agent Context View 结构：

```yaml
agent_context_view:
  boundary:
    role: "当前 Agent 的身份与职责"
    forbidden_knowledge:
      - "不能使用未来 Stage 信息"
      - "不能引用隐藏 Task"
      - "不能引用其他 Agent 私有推理"

  stage:
    stage_goal: "当前 Stage 局部目标"
    expected_output: "当前 Agent 输出要求"
    completion_relevance: "该 Agent 对 Stage 完成的贡献"

  state:
    visible_meeting_state_summary: {}
    visible_stage_state_summary: {}
    visible_domain_state_summary: {}

  memory:
    relevant_memory_items: []
    memory_confidence_notes: []

  messages:
    recent_message_summary: []
    unresolved_questions: []
    confirmed_decisions: []

  evidence:
    evidence_refs: []
    evidence_summaries: []

  output_contract:
    required_schema: {}
    forbidden_output:
      - "直接生成 State Patch"
      - "假装执行 Runtime Action"
```

### 11.2 Memory

| 问题                   | 设计                                                                               |
| -------------------- | -------------------------------------------------------------------------------- |
| 读取哪些 Memory          | 读取与 Stage Goal、Agent Role、Invocation Reason、当前 domain state 相关的 Memory。          |
| 写入哪些 Memory          | 不直接写 Memory；可建议保存高价值 Context Summary、degradation reason、budget decision pattern。 |
| 哪些内容只进临时 Memory      | 当前 Stage 的压缩摘要、Turn 消息摘要、候选证据集合。                                                 |
| 哪些内容进入长期 Memory      | 用户确认偏好、最终输出、可复用结论、高风险模式、稳定领域事实。                                                  |
| 哪些内容只进入 Trace        | 被裁剪片段、预算分配原因、权限过滤原因、压缩策略、token 估算。                                               |
| Memory Commit 时机     | Stage 完成后或 Meeting 完成后，由 Memory Commit Pipeline 决定。                              |
| Memory Commit 失败是否降级 | 是。Agent Invocation 可继续，但 Stage / Final Output 标记 memory_degraded。                |

Memory 进入上下文的预算规则：

```yaml
memory_budget_rules:
  include_first:
    - user_confirmed_preferences
    - current_meeting_relevant_facts
    - unresolved_prior_decisions
    - high_confidence_domain_knowledge

  include_as_summary:
    - long_discussion_history
    - repeated_patterns
    - prior_stage_outputs

  include_as_ref_only:
    - large_documents
    - old_archived_threads
    - low_relevance_artifacts

  exclude:
    - unvalidated_outputs
    - raw_agent_private_reasoning
    - hidden_system_task
    - low_confidence_guesses
```

---

## 12. 和 Permission / Capability 的关系

Context Budget Manager 必须在预算前读取 Permission Snapshot。

核心规则：

```text
Permission first, Budget second.
不可见内容不能因为“很重要”而进入上下文。
```

### 12.1 权限检查范围

| 检查                  | 说明                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------- |
| Agent Capability    | Agent 是否允许读取某类 State / Memory / Message。                                            |
| Service Capability  | Context Compression / Retrieval Service 是否允许访问原始材料。                                 |
| Runtime Capability  | 当前 Runtime 是否允许使用长上下文、外部检索、Artifact 摘要。                                             |
| Visibility Scope    | participant_agent_view、service_agent_view、supervisor_view、controller_internal_view。 |
| Boundary Policy     | 历史人物、小说角色、沙盒 actor 的认知边界。                                                           |
| Artifact Permission | 附件 / 文档是否可被当前 Agent 引用。                                                             |
| Memory Permission   | 长期记忆是否可注入当前会议或 Agent。                                                               |

### 12.2 权限表

| 操作                     | 所需权限                                            | 失败处理                             |
| ---------------------- | ----------------------------------------------- | -------------------------------- |
| 读取 Meeting State       | read_meeting_state                              | 缺失则 block_stage_start。           |
| 读取 Stage State         | read_stage_state                                | 缺失则 block_invocation。            |
| 读取 Turn State          | read_turn_state                                 | 缺失则使用 Stage Summary，标记 degraded。 |
| 读取 Agent State         | read_agent_state:self 或 read_agent_state:scoped | 缺失则不注入 Agent 私有状态。               |
| 读取其他 Agent 输出          | read_message_stream:visible                     | 缺失则只注入公开摘要。                      |
| 读取 Supervisor Report   | read_supervision_state                          | Participant 缺失时必须排除。             |
| 读取 Memory              | read_memory:scoped                              | 缺失则 memory_unavailable，degrade。  |
| 读取 Artifact            | read_artifact:ref 或 read_artifact:content       | 无 content 权限则只注入 ref / summary。  |
| 压缩上下文                  | invoke_context_compression_service              | 缺失则使用规则裁剪，可能 degrade。            |
| 生成 Context View        | compile_context_view                            | 缺失则 block_invocation。            |
| 提交 Context State Patch | propose_context_state_patch                     | 缺失则只写 Trace，不写 State。            |
| 触发 Context Refresh     | emit_context_refresh_event                      | 缺失则返回 block_with_reason。         |

权限不足处理策略：

| 场景        | 处理                                           |
| --------- | -------------------------------------------- |
| 可选上下文无权限  | skip。                                        |
| 可替代上下文无权限 | degrade。                                     |
| 必需上下文无权限  | block。                                       |
| 权限规则冲突    | 采用最小可见原则。                                    |
| 已发现泄露     | block + interrupt + trace + human review 可选。 |

---

## 13. 和 Quality Gate 的关系

Context Budget Manager 需要过程化 Quality Gate，但 Gate 范围限于上下文质量。

### 13.1 Gate 表

| Gate                     | 检查内容                                   | 触发时机                | 失败处理                                |
| ------------------------ | -------------------------------------- | ------------------- | ----------------------------------- |
| Context Budget Gate      | 总输入是否超预算、输出预算是否保留                      | Agent 调用前           | 压缩；失败则 degrade / block。             |
| Required Context Gate    | Stage / Agent 必需上下文是否存在                | Stage 启动前、Agent 调用前 | refresh；仍缺失则 block 或 partial。       |
| Visibility Boundary Gate | 是否包含不可见内容、未来信息、隐藏任务、其他 Agent 私有推理      | Context View 编译前    | block + emit violation。             |
| Evidence Coverage Gate   | 评价 / 决策 / 红队类输出所需证据是否足够                | Agent 调用前、Stage 输出前 | 降低结论置信度或请求补充证据。                     |
| Compression Quality Gate | 压缩后是否保留关键约束、claim、decision、risk        | 压缩后                 | repair compression；失败则 degrade。     |
| Message Recency Gate     | 最近关键消息是否被保留                            | Turn Mode 每轮前       | 调整 recent_messages slice。           |
| Memory Freshness Gate    | Memory 是否过期、冲突、低置信度                    | Memory 注入前          | 降权、排除或标记 stale。                     |
| Output Budget Gate       | 是否为模型输出留足预算                            | Agent 调用前           | 减少输入上下文；否则 block。                   |
| Replayability Gate       | Context View 是否有 manifest 和 trace refs | 调用前 / Debug 模式      | 缺失则允许运行但 trace_degraded；严格模式 block。 |

### 13.2 Gate 失败后的动作

| 失败类型        | 处理                                 |
| ----------- | ---------------------------------- |
| 可压缩         | Repair Loop：压缩一次。                  |
| 可刷新         | 请求 Context Refresh。                |
| 可降级         | 标记 degraded，继续。                    |
| 不可见内容泄露     | No-Go，阻断调用。                        |
| 必需上下文缺失     | 阻断 Stage 或 Agent 调用。               |
| 证据不足        | 允许输出低置信度候选，但不得生成强结论。               |
| Replay 信息缺失 | Debug 严格模式阻断；普通模式写 trace_degraded。 |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

必须记录：

```text
1. 谁请求了预算；
2. 当前 meeting / stage / turn / agent；
3. 使用了哪个 Effective Budget Policy；
4. 候选上下文片段引用；
5. 被过滤片段及原因；
6. 被压缩片段及压缩策略；
7. 最终 Context View Manifest；
8. 权限快照引用；
9. 预算分配结果；
10. Gate 结果；
11. 降级 / 阻断原因；
12. 生成的 Event / Patch refs。
```

### 14.2 Trace 粒度

```text
Invocation-level 为主。
Stage-level 聚合。
Meeting-level 汇总。
```

### 14.3 Replay 如何复现

Replay 时不依赖“重新检索相似上下文”，而是：

```text
ContextViewManifest
+ State Snapshot Ref
+ Memory Snapshot Ref
+ Message Ref
+ Artifact Ref
+ EffectiveBudgetPolicy Version
+ PermissionSnapshot Ref
→ 重新编译当时 Agent Context View
```

### 14.4 Audit 检查什么

| Audit 项           | 检查                        |
| ----------------- | ------------------------- |
| Budget Audit      | 是否超预算、是否保留输出预算。           |
| Permission Audit  | 是否有不可见片段进入 Agent Context。 |
| Boundary Audit    | 是否违反时间线、角色认知、分支隔离。        |
| Evidence Audit    | 结论是否有 evidence refs。      |
| Compression Audit | 压缩是否丢失 hard constraints。  |
| Degradation Audit | 降级是否被写入 State / Output。   |
| Replay Audit      | Manifest 是否足以复现上下文。       |

### 14.5 Trace Record 示例

```yaml
context_budget_trace_record:
  trace_id: "trace.ctx_budget.20260629.001"
  parent_trace_id: "trace.agent_invocation.778"
  module_name: "context_budget_manager"
  meeting_id: "meeting_123"
  stage_id: "stage_red_team"
  turn_id: "turn_02"
  agent_id: "agent_attacker"

  input_refs:
    state_snapshot_ref: "state.snapshot.v18"
    memory_snapshot_ref: "memory.snapshot.v7"
    message_stream_ref: "message.stream.stage_red_team"
    permission_snapshot_ref: "perm.snapshot.agent_attacker.v3"
    budget_policy_ref: "budget.policy.red_team.v2"

  budget:
    model_context_limit_tokens: 128000
    available_input_tokens: 116000
    reserved_output_tokens: 8000
    allocated_tokens:
      stage_contract: 10000
      state_summary: 22000
      memory: 12000
      recent_messages: 18000
      evidence: 30000
      attack_surface: 16000
      output_schema: 8000

  included_items:
    - ref: "state.domain.attack_surface.v5"
      slice: "attack_surface"
      tokens_estimated: 12000
      reason: "required_by_stage"
    - ref: "msg.summary.turn_01"
      slice: "recent_messages"
      tokens_estimated: 6000
      reason: "recent_unresolved_findings"

  excluded_items:
    - ref: "supervisor.private.note.v2"
      reason: "not_visible_to_participant"
    - ref: "artifact.raw_log.full"
      reason: "over_budget_ref_only"

  compression:
    applied: true
    strategy:
      - "raw_messages_to_summary"
      - "artifact_fulltext_to_ref"
    degraded: false

  gates:
    context_budget_gate: "passed"
    visibility_boundary_gate: "passed"
    evidence_coverage_gate: "passed_with_warning"

  decision:
    runtime_decision: "allow_invocation"
    controller_instruction: "invoke_agent"

  emitted_events:
    - "context_budget_allocated"

  state_patch_refs:
    - "patch.context_budget_usage.001"

  replay:
    manifest_ref: "ctx.manifest.agent_attacker.turn_02"
    replayable: true

  created_at: "2026-06-29T16:00:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                             | 处理方式                                                       |   是否中断 | 是否降级 |    是否写 Trace | 是否用户可见 |
| --------------- | -------------------------------- | ---------------------------------------------------------- | -----: | ---: | -----------: | -----: |
| 输入缺失            | request schema validation        | 缺少必需字段则 block；可选字段缺失则用默认值                                  |    视字段 |    是 |            是 |    仅摘要 |
| 输出不合规           | budget result schema validation  | repair once；失败则 block module result                        |      是 |   可选 |            是 |      否 |
| Message 无法解析    | Message metadata 缺失或格式错误         | 跳过该 Message，使用 message summary fallback                    |      否 |    是 |            是 |      否 |
| Event 无法处理      | Event type 不在订阅表                 | 忽略或交给 Event Service 默认处理                                   |      否 |    否 |            是 |      否 |
| Action 越权       | permission check                 | reject action_context_support，返回 require_permission_review |     可能 |    否 |            是 |     可选 |
| State Patch 冲突  | State Patch Pipeline 返回 conflict | 不写 State，标记 context_state_patch_failed                     |      否 |    是 |            是 |      否 |
| Context 超预算     | token estimation / object count  | 压缩、引用化、删除 optional；仍超则 degrade / block                     |   视必需性 |    是 |            是 |   可见摘要 |
| Memory 写入失败     | Memory Commit Pipeline 返回失败      | 不影响当前调用；Stage / Final 标记 memory_degraded                   |      否 |    是 |            是 |      是 |
| Quality Gate 失败 | Gate Result failed               | repair / refresh / degrade / block                         | 视 Gate |    是 |            是 |   可见摘要 |
| 并发冲突            | 多 Agent 同时请求预算导致状态版本不一致          | 使用 state_snapshot_version；冲突则重算预算                          |      否 |   可选 |            是 |      否 |
| 权限不足            | permission_snapshot deny         | 可选上下文 skip；必需上下文 block                                     |   视上下文 |   可选 |            是 |   可见摘要 |
| Trace 写入失败      | Trace Store error                | 严格审计模式 block；普通模式 trace_degraded                           |    视模式 |    是 | 尝试写 fallback |      否 |
| Runtime 超时      | execution timeout                | 使用保守预算 fallback；或 block invocation                         |    视阶段 |    是 |            是 |   可见摘要 |
| 可见性违规           | Boundary Gate 检出 forbidden item  | 立即 block，触发 context_boundary_violation                     |      是 |    否 |            是 |   可见摘要 |
| 压缩失败            | Compression Service error        | 使用规则裁剪 fallback；失败则 degrade                                |      否 |    是 |            是 |      否 |
| 证据不足            | Evidence Coverage Gate failed    | 输出只能标 unsupported / low_confidence，不允许强结论                  |      否 |    是 |            是 |      是 |
| 输出预算不足          | reserved_output_budget 被挤占       | 重新裁剪输入；失败则 block                                           |     可能 |    否 |            是 |      否 |

---

## 16. 数据结构设计

### 16.1 ContextBudgetPolicy

```yaml
context_budget_policy:
  # state-persisted / template-persisted
  policy_id: string              # 预算策略 ID，用于版本管理
  policy_version: string         # 策略版本，Replay 时必须一致
  scope:                         # 策略适用范围
    meeting_type: string         # 适用会议类型
    stage_id: string | null      # 可选，指定 Stage 覆盖
    agent_type: string | null    # participant / service / supervisor
    invocation_reason: string | null

  # runtime-used
  model_budget:
    context_limit_tokens: number       # 模型最大上下文
    reserved_output_tokens: number     # 为输出预留 token
    reserved_system_tokens: number     # 系统边界、角色、协议预留
    safety_margin_tokens: number       # 防估算误差

  allocation:
    stage_contract_ratio: number       # Stage 目标、输入、输出契约预算占比
    state_ratio: number                # State 摘要预算占比
    memory_ratio: number               # Memory 预算占比
    message_ratio: number              # Message / Turn 历史预算占比
    evidence_ratio: number             # 证据预算占比
    artifact_ratio: number             # 附件 / 对象摘要预算占比
    boundary_ratio: number             # 认知边界 / 禁止知识预算占比

  priority_rules:
    required_context_first: boolean     # 必需上下文优先
    hard_constraints_never_drop: boolean # 硬约束不可删除
    evidence_minimum_tokens: number     # 证据最低预算
    recent_messages_window: number      # 最近消息窗口

  compression_policy:
    enabled: boolean
    strategies:
      - "summary"
      - "ref_only"
      - "top_k_evidence"
      - "sliding_window"
      - "resolved_issue_fold"
    max_compression_rounds: number

  degradation_policy:
    allow_degraded_context: boolean
    block_on_required_missing: boolean
    block_on_boundary_violation: boolean
```

### 16.2 ContextBudgetRequest

```yaml
context_budget_request:
  # runtime-only
  request_id: string               # 本次预算请求 ID
  request_type:                    # 请求类型
    enum:
      - "stage_start"
      - "agent_invocation"
      - "turn_start"
      - "stage_output"
      - "final_output"
      - "replay"

  meeting_id: string               # 当前 Meeting
  meeting_type: string             # 会议类型
  stage_id: string                 # 当前 Stage
  turn_id: string | null           # Turn Mode 当前轮次
  agent_id: string | null          # Agent 级请求时必填
  invocation_reason: string        # 调用原因

  # refs, not full objects
  state_refs:
    meeting_state_ref: string
    stage_state_ref: string
    turn_state_ref: string | null
    domain_state_ref: string | null
    context_state_ref: string | null

  input_refs:
    message_stream_ref: string | null
    memory_snapshot_ref: string | null
    artifact_refs: string[]
    latest_message_ref: string | null
    latest_event_ref: string | null
    action_proposal_ref: string | null
    state_patch_proposal_ref: string | null

  permission_snapshot_ref: string   # trace-only + runtime-used
  trace_context:
    trace_id: string
    parent_trace_id: string | null
    replay_mode: boolean
    debug_mode: boolean

  constraints:
    model_context_limit_tokens: number
    reserved_output_tokens: number
    strict_replay_required: boolean
```

### 16.3 ContextBudgetPlan

```yaml
context_budget_plan:
  # runtime-only, trace-persisted, optional state reference
  plan_id: string
  request_id: string
  policy_ref: string
  total_available_input_tokens: number

  slices:
    - slice_id: "stage_contract"
      max_tokens: number
      required: true
      description: "Stage goal, input rule, expected output, completion criteria"
    - slice_id: "state_summary"
      max_tokens: number
      required: true
      description: "Visible Meeting / Stage / Domain State"
    - slice_id: "memory"
      max_tokens: number
      required: false
      description: "Relevant long-term or prior-stage memory"
    - slice_id: "messages"
      max_tokens: number
      required: false
      description: "Recent visible messages and unresolved issues"
    - slice_id: "evidence"
      max_tokens: number
      required: true
      description: "Evidence refs and summaries required by current task"

  overflow:
    has_overflow: boolean
    overflow_tokens: number
    compression_required: boolean

  decision:
    status:
      enum:
        - "planned"
        - "compressed"
        - "degraded"
        - "blocked"
    reason_codes: string[]
```

### 16.4 ContextViewManifest

```yaml
context_view_manifest:
  # state-persisted by ref, trace-persisted with details
  manifest_id: string
  context_view_ref: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string | null

  source_versions:
    state_snapshot_ref: string
    memory_snapshot_ref: string | null
    message_stream_version: string | null
    artifact_registry_version: string | null
    permission_snapshot_ref: string
    budget_policy_ref: string

  included_items:
    - item_ref: string
      source_type: "state|memory|message|event|artifact|schema|policy"
      slice_id: string
      visibility_scope: string
      tokens_estimated: number
      inclusion_reason: string
      compression: "none|summary|ref_only|excerpt"

  excluded_items:
    - item_ref: string
      source_type: string
      exclusion_reason:
        enum:
          - "not_visible"
          - "over_budget"
          - "low_relevance"
          - "stale_memory"
          - "boundary_risk"
          - "duplicate"
      user_visible: boolean

  gates:
    budget_gate: string
    boundary_gate: string
    sufficiency_gate: string
    evidence_gate: string

  replay:
    replayable: boolean
    replay_notes: string[]
```

### 16.5 ContextBudgetResult

```yaml
context_budget_result:
  # returned to Controller
  request_id: string
  runtime_decision:
    enum:
      - "allow"
      - "allow_with_compression"
      - "degrade_and_continue"
      - "request_refresh"
      - "block"
      - "terminate"

  controller_instruction:
    action:
      enum:
        - "invoke_agent"
        - "refresh_context"
        - "compress_context"
        - "skip_agent"
        - "block_stage"
        - "request_human_review"
    degraded: boolean
    partial: boolean
    reason_codes: string[]

  outputs:
    budget_plan_ref: string
    context_view_ref: string | null
    manifest_ref: string | null
    trace_record_ref: string
    emitted_event_refs: string[]
    state_patch_proposal_ref: string | null
    quality_gate_request_ref: string | null

  user_visible_summary:
    show: boolean
    message: string | null
```

---

## 17. API / Interface 设计

| API                                    | 输入                                                         | 输出                                  | 调用方                                           | 失败处理                                           |
| -------------------------------------- | ---------------------------------------------------------- | ----------------------------------- | --------------------------------------------- | ---------------------------------------------- |
| `resolve_effective_budget_policy(...)` | meeting_type、stage_id、agent_id、invocation_reason           | EffectiveBudgetPolicy               | Controller / Runtime Manifest Compiler        | 策略缺失时使用 Runtime default，并标记 policy_degraded。   |
| `build_context_budget_request(...)`    | state refs、memory refs、permission snapshot、trace context   | ContextBudgetRequest                | Controller / Agent Invocation Gateway         | 必需字段缺失则返回 invalid_request。                     |
| `collect_context_candidates(...)`      | current_state、message_stream、memory_snapshot、artifact_refs | CandidateContextItem[]              | Context Budget Manager 内部 / Context Manager   | 单来源失败则标记 source_unavailable。                   |
| `filter_context_by_permission(...)`    | candidate_items、permission_snapshot、visibility_rule        | visible_candidates、violation_report | Context Budget Manager                        | 发现 forbidden item 则 block。                     |
| `rank_context_candidates(...)`         | visible_candidates、stage_goal、agent_role、invocation_reason | RankedContextItem[]                 | Context Budget Manager                        | ranking 失败则使用 required-first fallback。         |
| `allocate_context_budget(...)`         | ranked_items、effective_policy、available_budget             | ContextBudgetPlan                   | Context Budget Manager                        | 超预算则返回 overflow_report。                        |
| `compress_context_to_budget(...)`      | overflow_report、ranked_items、compression_policy            | CompressionPlan、compressed_items    | Context Budget Manager / Compression Service  | 压缩失败则 fallback rule-based clipping。            |
| `validate_context_sufficiency(...)`    | budget_plan、compressed_items、stage_input_rule              | ContextSufficiencyResult            | Quality Gate Arbiter / Context Budget Manager | Gate failed 返回 repair / block。                 |
| `compile_agent_context_view(...)`      | approved_items、manifest、agent_profile、output_contract      | AgentContextView                    | Agent Invocation Gateway                      | 编译失败则 block_invocation。                        |
| `emit_context_budget_events(...)`      | result、overflow、violation                                  | Event refs                          | Event Service                                 | Event 写入失败则 trace_degraded。                    |
| `propose_context_state_patch(...)`     | budget_result、manifest_ref、degradation                     | StatePatchProposal                  | State Patch Pipeline                          | Patch 失败不直接回滚 Agent 调用，但标记 state_patch_failed。 |
| `audit_context_manifest(...)`          | manifest_ref、replay_state                                  | AuditResult                         | Trace Replay Audit                            | 不可复现则输出 replay_failed。                         |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                            | 特殊规则                                      | 输出影响                                       |
| ------ | --------------------------------- | ----------------------------------------- | ------------------------------------------ |
| 创意推进   | 在发散阶段给更多创意材料和约束，在收敛阶段提高候选、标准、证据预算 | 发散阶段减少评价历史；收敛阶段保留评分标准和未解决分歧               | 防止过早收敛或无限发散，Final 输出标注创意来源                 |
| 方案评审   | 优先保留评审标准、方案材料、风险、证据               | evidence_minimum 高；raw material 可用摘要 + 引用 | 输出必须有 finding、evidence、risk、recommendation |
| 红队挑战会议 | 优先保留攻击面、约束、风险等级、已发现漏洞             | 不把防守方私有修复策略暴露给攻击 Agent，按角色隔离              | 输出保留漏洞链、证据、风险等级和修复建议                       |
| 剧情推演   | 保留时间线、世界状态、角色状态、因果链               | 禁止未来事件泄露；分支 Timeline 隔离                   | 输出更一致，减少剧情跳跃                               |
| 决策会议   | 保留问题定义、候选方案、标准、权重、约束、证据           | 候选方案和标准优先于冗长讨论历史                          | 输出形成可比较决策矩阵                                |
| 历史人物扮演 | 保留角色时代知识、已知事实、角色立场                | 禁止现代知识、未来历史、系统解释进入角色视图                    | 输出更符合历史认知边界                                |
| 沙盒推演   | 保留资源状态、行动后果、世界规则、当前分支             | 分支隔离；资源约束不可压缩掉                            | 输出可形成状态演化链                                 |
| 头脑风暴   | 保留主题、约束、已有 idea 去重摘要、维度覆盖         | recent ideas 用摘要，避免 Agent 重复              | 输出更多样，减少重复                                 |
| 小说人物模拟 | 保留章节时间点、人物认知、关系、当前动机              | 禁止未来章节、作者视角、其他角色私密信息                      | 输出符合人物认知和章节版本                              |
| 宣发方案评价 | 保留品牌约束、目标人群、方案、风险、证据              | 高风险和合规规则不可裁剪                              | 输出能标明 No-Go、风险和证据                          |

最依赖本模块的会议类型：

```text
1. 小说人物模拟
2. 历史人物扮演
3. 沙盒推演
4. 红队挑战会议
5. 方案评审
6. 决策会议
```

原因是这些类型对认知边界、证据完整性、状态一致性、权限隔离要求最高。

适配方式不是重写模块，而是配置：

```yaml
meeting_type_context_budget_profile:
  meeting_type: "novel_character_simulation"
  overrides:
    boundary_ratio: 0.12
    memory_ratio: 0.20
    evidence_ratio: 0.20
    block_on_future_knowledge: true
    required_slices:
      - "character_knowledge_state"
      - "timeline_anchor"
      - "relationship_state"
```

---

## 19. 运行示例

### 示例 1：正常路径 —— 决策会议中调用财务评审 Agent

```text
输入：
用户正在进行“决策会议”，当前 Stage 是 option_evaluation。
系统需要调用 Finance Reviewer Agent 评价 3 个方案的成本风险。
```

#### 当前 Stage

```yaml
stage:
  stage_id: "stage_option_evaluation"
  required_context:
    - decision_problem
    - option_set
    - criteria
    - financial_constraints
  expected_output:
    - option_score
    - financial_risk
    - evidence_refs
```

#### 触发该模块的原因

```text
Agent Invocation Gateway 准备调用 Finance Reviewer Agent。
调用前必须生成预算后的 Agent Context View。
```

#### 模块处理过程

```text
1. 读取 Stage Contract。
2. 读取当前 decision_state。
3. 从 Memory 中取出用户过往成本偏好。
4. 读取最近消息，但发现讨论历史过长。
5. 权限过滤：排除 Supervisor 私有批注。
6. 预算分配：提高 option_set、criteria、financial_constraints、evidence 的预算。
7. 压缩最近消息为 unresolved_financial_questions summary。
8. Gate 检查通过。
9. 编译 Agent Context View。
```

#### 输出对象

```yaml
context_budget_result:
  runtime_decision: "allow_with_compression"
  controller_instruction:
    action: "invoke_agent"
    degraded: false
  context_view_ref: "ctx.finance_reviewer.001"
  manifest_ref: "ctx.manifest.finance_reviewer.001"
  emitted_events:
    - "context_budget_allocated"
```

#### 对 Controller 的影响

```text
Controller 继续调用 Finance Reviewer Agent。
Invocation Record 标记 context_compressed=true。
```

#### 对 State / Memory / Trace 的影响

```text
State：
- context_state 写入 manifest_ref
- stage_state 不标记 degraded

Memory：
- 不写入长期 Memory

Trace：
- 记录被压缩的消息范围
- 记录被排除的 Supervisor 私有批注
- 记录预算分配
```

#### 最终结果

```text
Finance Reviewer Agent 得到足够但不超限的上下文，
输出结构化 financial_evaluation_message，
后续进入 Message → Event → Action Proposal → State Patch Pipeline。
```

---

### 示例 2：异常 / 降级路径 —— 小说人物模拟中角色看到了未来章节

```text
输入：
当前会议类型是“小说人物模拟”。
当前 Stage 是 chapter_012_dialogue_simulation。
系统准备调用 Character Agent：刘备。
```

#### 当前 Stage

```yaml
stage:
  stage_id: "chapter_012_dialogue_simulation"
  required_context:
    - character_snapshot_chapter_012
    - known_events_until_chapter_012
    - relationship_state_until_chapter_012
  forbidden_context:
    - future_chapters
    - author_notes
    - other_character_private_thoughts
```

#### 触发该模块的原因

```text
Agent Invocation Gateway 请求刘备的 Agent Context View。
```

#### 模块处理过程

```text
1. 收集候选上下文。
2. 发现 Memory Snapshot 中包含 chapter_020 的人物结局摘要。
3. Visibility Boundary Gate 判定该片段属于 future_knowledge。
4. 该片段被排除。
5. 进一步检查旧 current_context_view，发现上一轮压缩摘要中已经混入“未来称帝”信息。
6. 模块返回 block_invocation + request_context_refresh。
7. 发布 context_boundary_violation Event。
8. 提交 stage_state.context_blocked patch proposal。
```

#### 输出对象

```yaml
context_budget_result:
  runtime_decision: "block"
  controller_instruction:
    action: "refresh_context"
    degraded: false
    reason_codes:
      - "future_knowledge_detected"
      - "old_context_view_contaminated"
  emitted_events:
    - "context_boundary_violation"
  state_patch_proposal:
    target: "stage_state.context_status"
    value:
      blocked: true
      reason: "future_knowledge_leakage"
  user_visible_summary:
    show: true
    message: "当前角色上下文检测到未来信息，系统已阻断本轮调用并请求重建上下文。"
```

#### 对 Controller 的影响

```text
Controller 不调用刘备 Agent。
Controller 调用 Context Manager 重建 chapter_012 限定上下文。
若刷新成功，再次调用 Context Budget Manager。
若仍失败，Stage 标记 blocked 或 degraded。
```

#### 对 State / Memory / Trace 的影响

```text
State：
- 写入 context_blocked 状态提议
- 不修改人物状态

Memory：
- 不写入长期 Memory
- 可向 Memory System 提交 quarantine_suggestion，标记该 future summary 不可用于 chapter_012

Trace：
- 记录泄露片段 ref
- 记录权限判断
- 记录阻断原因
- 支持后续 Audit
```

#### 最终结果

```text
系统避免小说角色使用未来章节知识，防止 Context 污染进入 Agent Output。
Stage 可通过刷新上下文恢复执行；如果恢复失败，则输出 partial / blocked 状态。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只做最核心能力：

```text
1. 解析默认 Context Budget Policy。
2. 支持 Stage / Agent 两级预算。
3. 支持 participant / service / supervisor 三类 Context View。
4. 支持 required / optional 上下文区分。
5. 支持 token 估算和超预算裁剪。
6. 支持简单压缩：raw messages → summary，artifact → ref。
7. 支持 Visibility Rule 过滤。
8. 支持 Context Sufficiency Gate。
9. 支持 degraded / blocked 返回。
10. 支持 Context View Manifest。
11. 支持 Trace Record。
12. 支持 Context State Patch Proposal。
```

### 20.2 MVP 可以不做

```text
1. 不做复杂语义重排模型。
2. 不做自动预算学习。
3. 不做跨会议记忆优化。
4. 不做完整图谱上下文检索。
5. 不做多模型成本调度。
6. 不做用户可视化拖拽上下文。
7. 不做多轮压缩 Repair Loop。
8. 不做复杂并发预算锁。
9. 不做 branch timeline 的完整差分压缩。
10. 不做长期 Memory 写入，只提建议。
```

### 20.3 MVP 数据结构

```yaml
mvp_context_budget_policy:
  default_model_context_limit_tokens: 128000
  reserved_output_tokens: 6000
  safety_margin_tokens: 3000
  slices:
    stage_contract: 0.10
    state_summary: 0.25
    memory: 0.15
    messages: 0.20
    evidence: 0.20
    output_schema: 0.05
    boundary: 0.05
  rules:
    hard_constraints_never_drop: true
    required_context_never_drop: true
    participant_exclude_private_supervision: true
    block_on_visibility_violation: true
    allow_message_summary_compression: true
```

```yaml
mvp_context_budget_result:
  decision: "allow|compressed|degraded|blocked"
  context_view_ref: string | null
  manifest_ref: string | null
  included_refs: string[]
  excluded_refs:
    - ref: string
      reason: string
  degraded_reason: string[]
  trace_ref: string
```

```yaml
mvp_context_view_manifest:
  manifest_id: string
  meeting_id: string
  stage_id: string
  agent_id: string | null
  included_refs: string[]
  excluded_refs: []
  compression_applied: boolean
  degraded: boolean
  replayable: boolean
```

### 20.4 MVP Runtime 流程

```text
Controller / Gateway
→ request_context_budget
→ load_default_policy
→ collect required context refs
→ permission filter
→ estimate token usage
→ if over budget: compress messages and artifacts
→ if still over budget:
      required missing → block
      optional missing → degraded
→ compile simple Agent Context View
→ write manifest trace
→ return allow / compressed / degraded / blocked
```

### 20.5 MVP 验收标准

| 验收项                    | 标准                                                                                        |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| Stage 启动前预算检查          | 缺少 required_context 时 Stage 不启动。                                                          |
| Agent 调用前 Context View | 每次 Agent Invocation 都有 manifest_ref。                                                      |
| 可见性过滤                  | Participant Agent 看不到 hidden_task、supervisor_private_notes、other_agent_private_reasoning。 |
| 超预算处理                  | 超预算时先压缩，再裁剪 optional，再 degrade / block。                                                   |
| Trace 可用               | 能查看 included / excluded refs 和原因。                                                         |
| State 不直写              | 只生成 State Patch Proposal，不直接写 State。                                                      |
| Memory 不污染             | raw messages、unvalidated outputs 不直接进入长期 Memory。                                          |
| Final Output 标记        | 若 Stage 使用 degraded context，Final Output 可显示 degraded reason。                             |
| 多会议类型复用                | 同一 MVP 支持头脑风暴、方案评审、小说人物模拟。                                                                |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------- |
| 并发              | 多 Agent 并发调用时做 per-agent budget isolation、shared summary cache、state snapshot version lock。 |
| 分支 Timeline     | 为沙盒、剧情、小说推演支持 branch-aware context budget，防止分支串扰。                                           |
| 多候选方案           | 对候选方案池做 budget fairness，避免热门方案占满上下文。                                                        |
| 回滚              | Context State Patch 与 Agent Invocation 绑定事务，回滚时撤销 manifest 引用。                              |
| 权限系统            | 和 Permission Runtime 深度集成，支持 field-level visibility。                                        |
| 可视化调试           | 展示 Context Slices、included / excluded items、预算占比、Gate 结果。                                   |
| Replay          | 严格复现当时 Agent Context View，支持 diff replay。                                                   |
| 审计              | 自动检测是否存在 forbidden context、future knowledge、private reasoning 泄露。                           |
| 质量门禁            | 多 Gate 联动：预算、证据、认知边界、压缩质量。                                                                  |
| Memory Commit   | 将高价值压缩摘要提交给 Memory Commit Pipeline，但保持人工或规则审核。                                              |
| Trace 压缩        | 对大量 Invocation 的预算 Trace 做聚合压缩。                                                             |
| Artifact 管理     | 对大型文档支持 excerpt selector、table summary、image caption ref。                                   |
| Runtime Patch   | 用户中途干预后，局部重算受影响 Agent 的 Context Budget。                                                     |
| Impact Analysis | 分析某个 Memory / Message / State 变更影响哪些 Context View。                                          |
| 自适应预算           | 根据 Agent 输出质量、失败率、会议类型自动调整 slice ratio。                                                     |
| 成本治理            | 在模型成本、上下文长度、质量之间做策略选择。                                                                      |
| 多模型兼容           | 不同模型 context limit 不同，预算策略自动适配。                                                             |

---

## 22. 工程落地建议

### 22.1 模块定位

推荐实现为：

```text
Runtime Component
+ Policy Service
+ Context Protocol Layer
```

不建议实现为普通 Agent。

原因：

```text
1. 它必须稳定、可测试、可回放。
2. 它处理权限和状态引用，不应由自然语言 Agent 自由判断。
3. 它是 Agent Invocation 的前置基础设施。
4. 它需要输出严格结构化对象。
```

可以调用 Service Agent / Skill：

```text
- Context Compression Service
- Relevance Ranking Skill
- Evidence Selector Skill
- Memory Retriever
```

但核心决策不应完全交给 LLM。

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务，可作为 Runtime 内部模块。
```

完整版：

```text
可以拆成独立服务，尤其当需要：
- 大规模并发；
- 多模型上下文优化；
- 大型 Artifact 摘要；
- 可视化调试；
- 企业审计。
```

### 22.3 是否需要持久化

| 内容                            | 持久化位置                            |
| ----------------------------- | -------------------------------- |
| Budget Policy                 | Template Store                   |
| Effective Policy              | Meeting State / Runtime Manifest |
| Context View Manifest         | Context State + Trace Store      |
| Budget Usage Record           | Context State 聚合                 |
| Included / Excluded Item Refs | Trace Store                      |
| Full Agent Context View       | 默认不持久化全文；Debug 模式可加密保存           |
| Degradation Mark              | Stage State / Meeting State      |
| Compression Summary           | 可选进入 Stage State；长期 Memory 需审核   |

### 22.4 是否需要缓存

需要。

缓存对象：

```text
1. Memory retrieval result
2. Artifact summary
3. Message summary
4. Ranked context items
5. Compiled Context View
6. Token estimation
```

缓存必须带版本：

```text
state_snapshot_version
memory_snapshot_version
message_stream_version
permission_snapshot_version
policy_version
```

### 22.5 是否需要事件驱动

需要，但不是所有逻辑都异步。

事件：

```text
stage.context_budget.requested
agent.context_budget.requested
context.budget.allocated
context.budget.exceeded
context.compression.applied
context.degraded
context.boundary_violation
context.refresh.requested
context.manifest.created
```

### 22.6 是否需要事务

需要，但范围有限：

```text
- Context State Patch 写入需要事务；
- Agent Invocation 与 Context Manifest 需要绑定；
- 如果 Agent Invocation 被取消，应撤销或标记 manifest unused；
- 不对 Memory / Message / Artifact 原对象做事务修改。
```

### 22.7 是否需要异步执行

| 操作                    | 同步 / 异步 |
| --------------------- | ------- |
| 权限过滤                  | 同步      |
| 必需上下文检查               | 同步      |
| 简单预算分配                | 同步      |
| Agent Context View 编译 | 同步      |
| 大型 Artifact 摘要        | 可异步     |
| Memory 深度检索           | 可异步     |
| 复杂语义压缩                | 可异步     |
| Debug 可视化生成           | 异步      |
| Trace 聚合压缩            | 异步      |

### 22.8 是否需要测试桩

必须需要。

测试桩：

```text
1. fake_state_store
2. fake_memory_snapshot
3. fake_message_stream
4. fake_permission_runtime
5. fake_artifact_registry
6. fake_token_estimator
7. fake_context_compressor
8. fake_trace_store
```

### 22.9 是否需要可视化 Debug

完整版需要。

Debug 页面展示：

```text
Meeting / Stage / Agent
→ Budget Policy
→ Available Tokens
→ Slice Allocation
→ Included Items
→ Excluded Items
→ Permission Filter Result
→ Compression Plan
→ Gate Results
→ Degraded Reasons
→ Context View Preview
→ Manifest / Trace Link
```

### 22.10 推荐工程结构

```text
/modules/context-budget-manager/
  index.ts
  types.ts

  runtime.ts
    # 主入口：resolve / allocate / compile / return instruction

  policy.ts
    # Budget Policy 解析、覆盖、冲突处理

  collector.ts
    # 从 State / Memory / Message / Artifact 收集候选上下文

  permission-filter.ts
    # 可见性、权限、认知边界过滤

  ranker.ts
    # 相关性、必要性、成本排序

  allocator.ts
    # 预算分配

  compressor.ts
    # 压缩策略编排；可调用外部 Compression Service

  sufficiency-gate.ts
    # required context、evidence、output budget 检查

  context-view-compiler.ts
    # 编译 Agent Context View

  manifest.ts
    # Context View Manifest 生成与校验

  events.ts
    # 事件生成

  patches.ts
    # Context State Patch Proposal 生成

  trace.ts
    # Trace Record 生成

  audit.ts
    # Replay / Audit 检查

  adapters/
    decision-meeting.adapter.ts
    brainstorm.adapter.ts
    novel-character.adapter.ts
    red-team.adapter.ts

  tests/
    policy.test.ts
    permission-filter.test.ts
    allocation.test.ts
    compression.test.ts
    boundary.test.ts
    replay.test.ts
    integration.agent-invocation.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                      |
| ----------------------------------------- | ---: | ----------------------------------------------------------------------- |
| Stage-driven                              |    是 | 预算策略以 Stage Goal、Stage Input Rule、Stage Output Rule 为核心，不允许自由拼接上下文。     |
| Controller 轻量调度                           |    是 | Controller 只调用本模块并解释返回指令，不内置预算、压缩、边界逻辑。                                 |
| Service / Participant 分离                  |    是 | Participant、Service、Supervisor 使用不同 Context View；本模块不是参会 Agent。         |
| Agent Output 不直写 State                    |    是 | 本模块只影响 Agent 输入；若需写预算状态，也只生成 State Patch Proposal。                      |
| Message / Event / Action / State Patch 分层 |    是 | 读取 Message，发布 Event，可提议 context_refresh Action，不直接写 State。              |
| Context 动态刷新且不污染                          |    是 | 核心职责就是预算、裁剪、刷新、压缩、边界过滤。                                                 |
| Permission / Capability 受控                |    是 | Permission first，Budget second；不可见内容不能因重要而进入上下文。                        |
| Quality Gate 过程化                          |    是 | Agent 调用前、Stage 启动前、压缩后、Final 前均可触发 Context Gate。                       |
| Trace / Replay 可用                         |    是 | Context View Manifest + Source Snapshot Ref 支持复现。                       |
| Memory Commit 受控                          |    是 | 不直接写长期 Memory，只建议 Memory Commit；未验证内容不进入长期 Memory。                      |
| 可降级、可中断、可回滚                               |    是 | 支持 compress、degrade、block、refresh；State Patch 走 Transaction / Rollback。 |
| 可工程落地                                     |    是 | 提供了 API、数据结构、运行流程、测试桩、工程目录和 MVP 验收标准。                                   |

---

# 最终总结

```text
Context Budget Manager 的本质不是 token 截断器，
而是 Agent Invocation 前的上下文预算、可见性、证据、压缩和可回放治理层。

它让 Multi-Agent Meeting System 能做到：

1. 每个 Agent 只看到与当前 Stage / Turn / Invocation 相关的信息；
2. 每个 Context View 都经过权限、边界和预算检查；
3. 上下文不足时可以压缩、刷新、降级或阻断；
4. 上下文决策可进入 Trace，支持 Replay / Audit；
5. 长历史、多 Agent、多 Stage、多会议类型不会退化成混乱群聊；
6. Context 不污染 State，不污染 Memory，不污染 Final Output。
```
