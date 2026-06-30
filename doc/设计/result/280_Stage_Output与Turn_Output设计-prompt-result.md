我对齐了你已有文档中的核心口径：系统以 Meeting Type Template 和 Controller 严格执行 Stage 流程为核心，Turn Mode 会生成多个 Turn Output 并收敛为 Stage Output，最后一个 Stage Output 即 Final Result。

# 280_Stage Output 与 Turn Output 设计 模块设计文档

---

## 1. 模块一句话定义

```text
Stage Output 与 Turn Output 模块是 Multi-Agent Meeting Runtime 中负责把 Stage / Turn 执行过程中的结构化消息、事件、动作结果、状态变化、质量标记和证据引用，编译为可校验、可追踪、可进入后续上下文与最终输出的阶段级产物协议与运行时组件。
```

它解决的核心问题是：

```text
让每个 Stage / Turn 的结果不再是自由文本总结，而是 Runtime 可理解、可校验、可追踪、可复用、可审计的结构化 Output Object。
```

更准确的命名建议：

```text
Stage / Turn Output Contract & Assembly Runtime
```

但为了保持模块编号与现有体系一致，本文仍使用：

```text
280_Stage Output 与 Turn Output 设计
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 具体表现                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| 流程控制问题                        | Controller 不知道一个 Turn 是否产生了有效结果，也不知道 Stage 是否可以进入下一阶段；Stage Completion 会退化成“看起来讨论完了”。 |
| Agent 输出不可控问题                 | Participant Agent 的自然语言发言会被直接拿去总结，导致观点、结论、风险、假设、证据混在一起。                               |
| State 污染问题                    | 如果 Stage Output 直接由自由文本生成，后续 Memory / State 可能把未验证结论当作事实写入。                           |
| Message / Event / Action 混乱问题 | Message、Event、Action、State Patch 的结果没有统一承接对象，Stage Output 会混杂“谁说了什么”“发生了什么”“系统决定了什么”。 |
| Context 污染问题                  | 后续 Stage 读取前一阶段结果时，如果没有结构化输出，就可能把内部 warning、失败 Action、不可见 Message 暴露给 Agent。          |
| Trace / Replay 不可用问题          | Replay 时无法复现某个 Stage 的结论来自哪些 Turn、哪些 Message、哪些 State Patch、哪些 Gate 结果。               |
| 质量门禁缺失问题                      | 没有 Output Contract，就无法判断 Stage Output 是否缺字段、缺证据、缺 partial/degraded 标记或包含越权内容。         |
| 工程扩展困难问题                      | 不同会议类型会各自定义输出格式，导致 Final Output、Memory Commit、Trace Audit、可视化调试无法复用。                  |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | 本模块的解决方式                                                                            |
| ---------------------- | ----------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 将 Agent Message / Event / Action Result 编译为 Turn Output / Stage Output Contract。    |
| Agent 自主性 vs 系统可控性     | Agent 可以表达观点，但不能直接决定 Stage 结果；Stage Output 由 Runtime 按 Contract 汇总。                 |
| 流程灵活性 vs 状态一致性         | 不同会议类型可以配置不同 Output Rule，但输出进入统一 Stage Output Object。                               |
| 上下文充分性 vs 认知隔离         | 后续 Stage 只读取经过 Visibility / Permission / Context Budget 过滤后的 Output View。           |
| 并发执行 vs 事务安全           | 并发 Agent 输出先进入 Message / Event / Action Pipeline，Turn Output 只引用已提交结果。              |
| 质量判断 vs Controller 轻量化 | Controller 只调用 Output Runtime 与 Quality Gate，不内置复杂质量判断逻辑。                           |
| 最终结果表达 vs 运行时可审计       | 最后一个 Stage Output 可以渲染为 Final Result，同时保留 trace_refs / evidence_refs / source_refs。 |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                               |
| ------------------------- | ---: | ------------------------------------------------ |
| Runtime Kernel 层          |    是 | Output 生成是 Stage / Turn 生命周期的一部分。                |
| Controller 层              | 间接属于 | Controller 调用本模块，但不硬编码输出规则。                      |
| Protocol 层                |    是 | 定义 Turn Output / Stage Output Contract。          |
| Message / Event 层         |    是 | 读取 Message / Event，但不替代 Message / Event Service。 |
| Agent Invocation 层        | 间接属于 | 不调用 Participant Agent，但会影响后续 Agent Context。      |
| State Management 层        |    是 | 生成 Output State Patch Proposal，但不直接写 State。      |
| Context Management 层      |    是 | Stage Output 会成为后续 Context Source。               |
| Memory 层                  |    是 | 生成 Memory Commit Request，但不直接写 Memory。           |
| Quality Gate 层            |    是 | 输出前后都需要 Gate。                                    |
| Trace / Audit 层           |    是 | 每个 Turn Output / Stage Output 都必须可追踪。            |
| Permission / Capability 层 |    是 | 检查输出可见性、证据可引用性、State Patch 权限。                   |
| Artifact / Object Store 层 |    是 | 大型输出、表格、候选方案、证据图谱可作为 Artifact 保存。                |

### 3.2 与核心对象关系

| 对象                               | 关系                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------ |
| Meeting Controller               | Controller 在 Turn 结束、Stage 完成前调用本模块；根据返回的 controller_instruction 决定继续、降级、修复、中断或进入下一 Stage。       |
| Runtime Kernel                   | Runtime Kernel 提供执行上下文、事务边界、trace_context、超时控制。                                                  |
| Stage Runtime                    | Stage Runtime 是本模块最主要调用方；Stage Output 是 Stage Runtime 的正式产物。                                     |
| Turn Runtime                     | Turn Runtime 在每轮 Normal Stage Execution Result 后调用本模块生成 Turn Output。                             |
| Agent Invocation Gateway         | 不直接调用，但 Stage Output 会影响后续 Agent Context View。                                                   |
| Agent Output Normalizer          | 本模块依赖其输出的 normalized_message / normalized_claim / normalized_action_result，不直接解析原始 Agent Output。 |
| Message System                   | 读取当前 Stage / Turn 的 Message Stream；不修改原始 Message。                                                |
| Event Service                    | 读取 Event，发布 output.generated / output.validation_failed 等事件。                                     |
| Action Pipeline                  | 读取已验证 Action Result；必要时生成 output_commit_action_proposal。                                         |
| State Management Agent           | 接收本模块生成的 State Patch Proposal，负责写入 Stage State / Turn State / Output State。                      |
| Memory System                    | 接收 memory_commit_request，将 Stage Output 中可复用内容加工为后续 Context / 长期 Memory。                         |
| Context Manager                  | 将 Stage Output / Turn Output 转换为后续 Stage 可见的 Context Source。                                     |
| Quality Gate Arbiter             | 负责执行 Output Schema Gate、Evidence Gate、Completeness Gate、Visibility Gate。                         |
| Trace Replay Audit               | 记录输出生成输入、规则、裁决、失败、降级与证据引用。                                                                       |
| Permission Runtime               | 判断哪些 Message / Event / State / Artifact 可以进入 Output。                                             |
| Artifact Store / Object Registry | 保存大型 Output Payload、证据集合、候选方案表、评分矩阵、世界状态 Diff 等。                                                 |

---

## 4. 模块核心职责

| 职责                        | 说明                                                                   | 输入                                                     | 输出                          | 触发时机                     | 下游影响                               |
| ------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------- | ------------------------ | ---------------------------------- |
| 编译 Output Contract        | 根据 Meeting Type Template / Stage Output Rule 生成当前 Stage / Turn 的输出契约 | meeting_type, stage_template, output_rule              | output_contract             | Stage 启动前 / Turn 启动前     | 约束 Output 字段、证据、可见性、质量门禁           |
| 收集 Output Source Bundle   | 聚合当前 Turn / Stage 可见的 Message、Event、Action Result、State Snapshot     | message_stream, event_refs, state_refs, action_results | output_source_bundle        | Turn 结束 / Stage 完成前      | 为输出生成提供结构化原料                       |
| 生成 Turn Output            | 将单轮执行结果整理为结构化 Turn Output                                            | normal_execution_result, turn_state, source_bundle     | turn_output                 | 每个 Turn 结束时              | 写入 Stage State.turn_outputs        |
| 生成 Stage Output           | 将 Normal Result 或多个 Turn Output 收敛为 Stage Output                     | normal_result 或 turn_outputs, convergence_strategy     | stage_output                | Stage 完成前                | 写入 Stage State，后续 Stage 可读取        |
| 处理 partial / degraded     | 将缺失输入、未满足 stop_condition、Gate 失败、超时等转为结构化标记                          | error_flags, gate_result, turn_policy                  | degraded_marker             | Turn / Stage 结束时         | 影响 Final Output 披露                 |
| 输出证据绑定                    | 将 claim / decision / risk / issue / candidate 绑定 evidence_refs       | claims, decisions, message_refs, artifact_refs         | evidence_bound_output       | Output 生成后               | 支撑可解释、Replay、Audit                 |
| 输出可见性过滤                   | 过滤不可见 Message、内部 warning、失败 Action、越权 State                          | source_bundle, visibility_policy, permission_snapshot  | visible_output_view         | 输出生成前 / 用户展示前            | 防止 Context 污染和认知越界                 |
| 触发 Quality Gate           | 请求 Quality Gate Arbiter 校验 schema、证据、完整性、冲突、越权                       | output_draft, output_contract                          | quality_gate_request/result | Output Draft 后           | 决定 pass / repair / degrade / block |
| 生成 State Patch Proposal   | 生成写入 Turn State / Stage State / Output State 的 Patch Proposal        | output_object, refs, status                            | state_patch_proposal        | Gate 通过或降级允许后            | 进入 State Patch Pipeline            |
| 生成 Memory Commit Request  | 标记哪些 output fragments 可进入短期 / 长期 Memory                              | stage_output, memory_policy                            | memory_commit_request       | Stage Output committed 后 | 影响后续 Context Refresh               |
| 记录 Trace                  | 保存输入引用、规则版本、输出版本、Gate 结果、权限判断                                        | trace_context, output_result                           | trace_record                | 每次模块运行后                  | 支撑 Replay / Debug / Audit          |
| 返回 Controller Instruction | 告诉 Controller 下一步继续、修复、降级、中断、等待人工                                    | output_status, gate_result, errors                     | controller_instruction      | Turn / Stage 结束时         | 影响 Stage 继续执行或完成                   |

---

## 5. 模块不负责什么

| 不负责事项                      | 应由谁负责                                 | 原因                                                 |
| -------------------------- | ------------------------------------- | -------------------------------------------------- |
| 不直接主持会议流程                  | Meeting Controller                    | 本模块只生成 / 校验 Output，不调度 Stage。                      |
| 不直接调用 Participant Agent 发言 | Agent Invocation Gateway / Controller | 避免 Output 模块变成隐式 Agent Scheduler。                  |
| 不直接解释原始 Agent Output       | Agent Output Normalizer               | Output 模块只消费规范化后的 Message / Claim / Action Result。 |
| 不直接生成业务观点                  | Participant Agent                     | Stage Output 只能汇总、引用、收敛，不创造新的未来源结论。                |
| 不直接判断复杂内容质量                | Quality Gate Arbiter / Service Agent  | 本模块触发 Gate，但不内置所有质量判断。                             |
| 不直接写 State                 | State Management Agent                | 所有写入必须走 State Patch Pipeline。                      |
| 不直接写长期 Memory              | Memory System                         | 本模块只生成 Memory Commit Request。                      |
| 不直接决定 Message Routing      | Message System                        | 本模块读取已路由消息，不重排原始消息。                                |
| 不直接执行 Event Handling       | Event Service                         | 本模块只发布 / 订阅与 Output 相关的事件。                         |
| MVP 不做复杂多版本输出管理            | Output Version Manager                | MVP 可只保存 latest + trace_ref。                       |

---

## 6. 核心概念与数据对象

| 概念                            | 定义                                                                | 作用                             | 生命周期                 |         是否入 State |          是否入 Memory | 是否进入 Trace |        是否用户可见 |
| ----------------------------- | ----------------------------------------------------------------- | ------------------------------ | -------------------- | ----------------: | ------------------: | ---------: | ------------: |
| Output Contract               | 当前 Stage / Turn 输出必须满足的结构、字段、证据、可见性和 Gate 规则                      | 约束输出生成                         | Stage / Turn 生命周期    | 是，作为 contract_ref |                   否 |          是 |          部分可见 |
| Normal Stage Execution Result | 一次 Normal Stage Execution Plan 后的内部结果                             | Turn Output / Stage Output 的输入 | 单次执行                 |                 是 |                   否 |          是 |             否 |
| Turn Output                   | 单轮执行的结构化结果                                                        | Turn Mode 的阶段中间产物              | Turn 生命周期，Stage 内持久  |   是，Stage State 内 | 默认不写，必要时可写短期 Memory |          是 |   通常不可见，可摘要可见 |
| Stage Output                  | 一个 Stage 的正式结构化产物                                                 | 后续 Stage / Final Result 的主要来源  | Stage 后持久            |                 是 |          可进入 Memory |          是 |       可见或部分可见 |
| Final Output Source           | 最后 Stage Output 中用于 Final Result 的可见字段集合                          | 最终输出渲染                         | Meeting 完成后          |                 是 |        可进入长期 Memory |          是 |             是 |
| Output Source Bundle          | Message / Event / Action / State / Artifact 的引用集合                 | 生成 Output 的原料包                 | Runtime 临时对象         |          否，除 refs |                   否 |          是 |             否 |
| Output View                   | 经过可见性过滤后的 Output 视图                                               | 给用户或 Agent Context 使用          | 按调用生成                |               可缓存 |        可被 Memory 加工 |          是 | 取决于 view_type |
| Evidence Binding              | claim / decision / issue 与 evidence_refs 的绑定                      | 保证可解释                          | 随 Output 生命周期        |                 是 |                  可写 |          是 |            可见 |
| Output Status                 | completed / partial / degraded / failed / blocked                 | 控制流程                           | 随 Output 生命周期        |                 是 |                可写摘要 |          是 |          可见摘要 |
| Degraded Marker               | 降级原因、影响范围、是否影响 Final                                              | 披露不完整性                         | Stage / Meeting 生命周期 |                 是 |                是，摘要 |          是 |             是 |
| Convergence Result            | Turn Outputs 收敛后的结构化结果                                            | 生成 Stage Output                | Turn Mode Stage 内    |                 是 |                  可选 |          是 |          部分可见 |
| Output Patch Proposal         | 写入 Stage State / Turn State / Output State 的 State Patch Proposal | 受控写 State                      | 提交前临时                |              提交后是 |                   否 |          是 |             否 |
| Memory Commit Request         | 告诉 Memory System 哪些内容可写入 Memory                                   | 控制记忆写入                         | Stage Output 后       |              可写状态 |   是，经 Memory System |          是 |             否 |
| Output Trace Record           | 输出生成全过程记录                                                         | Replay / Audit                 | 长期审计                 |       Trace Store |                   否 |          是 |             否 |
| User Visible Summary          | 从 Stage Output / Final Output 渲染出的用户视图                            | 产品展示                           | 按需生成                 |               可缓存 |                   否 |          是 |             是 |

对象层级：

```text
StageOutputRuntime
  ├── OutputContract
  ├── OutputSourceBundle
  ├── TurnOutput
  ├── StageOutput
  ├── OutputQualityResult
  ├── OutputStatePatchProposal
  ├── MemoryCommitRequest
  └── OutputTraceRecord
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                                        |           必需 |
| -------------------- | --------------------------------------------------------- | -----------: |
| meeting_id           | 当前 Meeting Instance ID                                    |            是 |
| meeting_type         | 当前会议类型                                                    |            是 |
| stage_id             | 当前 Stage ID                                               |            是 |
| turn_id              | Turn Mode 下当前 Turn ID                                     | Turn Mode 必需 |
| agent_id             | 最近输出的 Agent ID，可为空                                        |            否 |
| invocation_reason    | 触发本次输出生成的原因，例如 turn_finished / stage_completion_requested |            是 |
| current_state        | Meeting / Stage / Turn / Domain State 的可见快照或 refs         |            是 |
| current_context_view | 当前 Stage Context View                                     |            是 |
| latest_agent_output  | 最近 Agent Output，通常已由 Normalizer 处理                        |            否 |
| latest_message       | 最近 Message 或当前 Message Stream refs                        |            是 |
| latest_event         | 相关 Event refs                                             |            否 |
| action_proposal      | 与当前输出相关但尚未提交的 Action Proposal                             |            否 |
| state_patch_proposal | 已生成或待验证 State Patch Proposal                              |            否 |
| permission_snapshot  | 当前输出可见性和写入权限快照                                            |            是 |
| memory_snapshot      | Memory 可读摘要和写入策略                                          |            否 |
| trace_context        | trace_id、parent_trace_id、runtime_version、contract_version |            是 |
| output_rule          | Stage Template 中的 Stage Output Rule / Turn Output Rule    |            是 |
| quality_policy       | 需要触发的 Gate 配置                                             |            是 |

### 7.2 输出

| 输出                      | 说明                                                                     |
| ----------------------- | ---------------------------------------------------------------------- |
| controller_instruction  | 继续、修复、降级、暂停、终止等控制建议                                                    |
| runtime_decision        | 本模块做出的生成、过滤、降级、拒绝、修复裁决                                                 |
| normalized_object       | Turn Output / Stage Output 的规范化对象                                      |
| message                 | 可选发布 system message，例如 output.generated 摘要；默认不写 Public Message Stream  |
| event                   | output.draft_created / output.generated / output.validation_failed 等事件 |
| action_proposal         | output_commit_action / memory_commit_action 等                          |
| state_patch_proposal    | 写入 Turn State / Stage State / Output State 的 Patch Proposal            |
| context_refresh_request | 通知 Context Manager 将 Stage Output 作为后续 Context Source                  |
| quality_gate_request    | 请求 Quality Gate Arbiter 校验输出                                           |
| memory_commit_request   | 请求 Memory System 处理可记忆内容                                               |
| trace_record            | 输出生成全过程记录                                                              |
| audit_result            | Replay / Debug 时的审计结果                                                  |
| user_visible_summary    | 可展示给用户的 Stage / Final 摘要                                               |

---

## 8. Runtime 执行流程

### 8.1 Turn Output 生成流程

**调用方：** Turn Runtime / Stage Runtime
**执行方式：** 同步为主；并发 Agent 输出必须先在 Message / Action / State Pipeline 完成。
**是否生成 State Patch：** 是，但只生成 proposal。
**是否影响 Stage 继续执行：** 是，Turn Output 状态会影响 stop_condition 与 Convergence Strategy。

#### Step 1：接收 Turn 完成请求

输入：

```yaml
invocation_reason: turn_finished
stage_id: "stage_ideation"
turn_id: "turn_003"
normal_execution_result_ref: "ner_003"
```

处理：

```text
确认当前 Turn 的 Agent Invocation 已结束；
确认 Message / Event / Action / State Patch Pipeline 已完成或标记 partial；
锁定当前 Turn Source Bundle。
```

输出：

```text
turn_output_build_context
```

失败处理：

```text
若仍有 pending action，则返回 wait_for_pipeline；
若超时，则生成 degraded Turn Output。
```

#### Step 2：收集 Output Source Bundle

输入：

```text
Turn Message Stream
Turn Event Refs
Successful Action Results
Committed State Patch Refs
Partial / Degraded Flags
```

处理：

```text
按 permission_snapshot 和 visibility_policy 过滤；
剔除 raw history、失败 Action、内部 warning；
保留可追踪 refs。
```

输出：

```text
output_source_bundle
```

失败处理：

```text
如果 required source 缺失，Turn Output 标记 partial。
```

#### Step 3：编译 Turn Output Draft

输入：

```text
output_contract
output_source_bundle
normal_execution_result
```

处理：

```text
生成本轮新增观点、争议点、状态变化摘要、未解决问题、证据引用、降级标记。
```

输出：

```text
turn_output_draft
```

#### Step 4：触发 Output Quality Gate

输入：

```text
turn_output_draft
turn_output_contract
```

处理：

```text
校验 schema、证据、可见性、重复率、是否包含越权内容。
```

输出：

```text
quality_gate_result
```

失败处理：

```text
可修复 → repair_draft
不可修复但可继续 → degraded
严重越权 → block_turn_output
```

#### Step 5：生成 State Patch Proposal

输入：

```text
validated_turn_output
```

输出：

```yaml
state_patch_proposal:
  target: stage_state.turn_outputs
  op: append
  value_ref: "turn_output_003"
```

#### Step 6：返回 Controller Instruction

输出：

```yaml
controller_instruction:
  action: continue_turn_loop | stop_turn_loop | degrade_and_continue | interrupt
  reason: string
```

---

### 8.2 Stage Output 生成流程

**调用方：** Stage Runtime / Meeting Controller
**执行方式：** 同步；大型 Artifact 生成可异步，但 Stage Output ref 必须同步返回。
**是否生成 Event：** 是。
**是否生成 State Patch：** 是。
**是否影响 Stage 继续执行：** 是，Stage Output 是 Stage 完成前置条件。

#### Step 1：接收 Stage Completion 请求

输入：

```yaml
invocation_reason: stage_completion_requested
stage_id: "stage_evaluation"
stage_mode: normal | turn
```

处理：

```text
检查 Stage Completion Criteria 是否结构性满足；
读取 Normal Execution Result 或 Turn Outputs；
读取 partial / degraded flags。
```

输出：

```text
stage_output_build_context
```

#### Step 2：选择生成路径

```text
Normal Mode:
  Normal Stage Execution Result
  → Stage Output Draft

Turn Mode:
  Turn Outputs
  → Convergence Strategy
  → Convergence Result
  → Stage Output Draft
```

#### Step 3：应用 Stage Output Rule

输入：

```text
stage_output_rule
output_sections
must_include_partial_info
output_style
```

处理：

```text
将内容映射到 Stage Output Contract；
确保 required sections 存在；
将 unsupported / missing 字段标记 partial。
```

#### Step 4：绑定 Evidence / Claim / Decision

处理：

```text
每个结论类字段必须绑定 source_refs；
每个风险类字段必须绑定 risk_source_refs；
每个候选方案必须绑定 candidate_origin_refs；
每个决策必须绑定 criteria_refs / evaluation_refs。
```

失败处理：

```text
缺 evidence:
  - 可降级字段 → 标记 low_confidence
  - 必需字段 → Quality Gate failed
```

#### Step 5：触发 Quality Gate

Gate 包括：

```text
Schema Gate
Completeness Gate
Evidence Gate
Visibility Gate
Conflict Gate
Degraded Disclosure Gate
```

#### Step 6：生成 Patch / Memory / Context / Trace

输出：

```text
state_patch_proposal
memory_commit_request
context_refresh_request
trace_record
```

#### Step 7：返回 Controller

```yaml
controller_instruction:
  action: complete_stage
  next_stage_allowed: true
  output_ref: "stage_output_007"
```

---

### 8.3 简化流程图

```text
Controller / Stage Runtime / Turn Runtime
→ build_output_request
→ compile_output_contract
→ collect_output_source_bundle
→ filter_by_permission_and_visibility
→ assemble_turn_or_stage_output_draft
→ bind_evidence_and_refs
→ request_quality_gate
→ build_state_patch_proposal
→ emit_output_event
→ request_memory_commit / context_refresh
→ write_trace
→ return_controller_instruction
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 说明                                                          |
| -------------------- | ---: | ----------------------------------------------------------- |
| Meeting 创建时          | 间接调用 | 编译会议级 output policy。                                        |
| Runtime Manifest 编译时 |    是 | 生成 Stage Output Contract / Turn Output Contract。            |
| Stage 启动前            |    是 | 确认 Stage Output Rule 存在且可执行。                                |
| Agent 调用前            |    否 | Agent Context 由 Context Manager / Gateway 处理。               |
| Agent 输出后            |   间接 | 不直接处理 Agent Output，等待 Message / Event / Action Pipeline 完成。 |
| Message 生成后          |    否 | Message System 处理。                                          |
| Event 进入队列后          |   可选 | 只订阅 output 相关事件。                                            |
| Action 生成后           |   间接 | 读取已验证 Action Result。                                        |
| State Patch 提交前      |    是 | 输出 Patch Proposal 进入提交前校验。                                  |
| Turn 结束时             |    是 | 生成 Turn Output。                                             |
| Stage 完成前            |    是 | 生成 Stage Output。                                            |
| Final Output 前       |    是 | 最后 Stage Output 即 Final Result 的 source。                    |
| Interrupt 发生时        |    是 | 生成 interrupted / degraded output summary。                   |
| Replay / Debug 时     |    是 | 重放 Output 生成过程并审计差异。                                        |

### 9.2 Controller 输入 YAML 示例

```yaml
build_stage_output_request:
  meeting_id: "meeting_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_compare_options"
  stage_mode: "turn"
  invocation_reason: "stage_completion_requested"

  current_state_refs:
    meeting_state_ref: "ms_001"
    stage_state_ref: "ss_compare_options"
    turn_state_refs:
      - "ts_001"
      - "ts_002"
      - "ts_003"

  source_refs:
    turn_output_refs:
      - "turn_output_001"
      - "turn_output_002"
      - "turn_output_003"
    message_stream_ref: "msg_stream_stage_compare_options"
    event_refs:
      - "event_turn_001_completed"
      - "event_turn_002_completed"
    committed_state_patch_refs:
      - "patch_option_score_001"
      - "patch_risk_state_002"

  output_rule:
    output_purpose: "输出候选方案比较结果"
    output_sections:
      - "candidate_summary"
      - "criteria_scores"
      - "key_tradeoffs"
      - "unresolved_issues"
      - "stage_conclusion"
    must_include_partial_info: true
    output_style: "decision_matrix_summary"

  permission_snapshot_ref: "perm_snapshot_884"
  memory_snapshot_ref: "memory_snapshot_212"
  trace_context:
    trace_id: "trace_stage_output_777"
    parent_trace_id: "trace_stage_runtime_700"
    runtime_version: "0.3.0"
```

### 9.3 模块返回 YAML 示例

```yaml
stage_output_result:
  status: "degraded_completed"
  output_ref: "stage_output_compare_options_v1"

  controller_instruction:
    action: "complete_stage_with_degraded"
    next_stage_allowed: true
    reason: "required evidence for one candidate is incomplete but stage can continue"

  runtime_decision:
    decision_type: "assemble_stage_output"
    mode: "turn_convergence"
    convergence_strategy: "merge_by_candidate_and_preserve_conflicts"

  emitted_events:
    - event_type: "stage.output.generated"
      event_ref: "event_stage_output_900"
    - event_type: "stage.output.degraded"
      event_ref: "event_stage_output_degraded_901"

  state_patch_proposals:
    - patch_ref: "patch_stage_output_ref_778"
      target: "stage_state.stage_output"
      op: "set"
    - patch_ref: "patch_stage_degraded_779"
      target: "stage_state.degraded_reasons"
      op: "append"

  quality_gate_result:
    status: "passed_with_warning"
    failed_gates:
      - "evidence_completeness_gate"
    degraded_reasons:
      - "candidate_B lacks direct supporting evidence"

  memory_commit_request:
    request_ref: "memory_commit_stage_output_1001"
    mode: "stage_output_summary_only"

  context_refresh_request:
    request_ref: "context_refresh_after_stage_output_1002"
    include_output_ref: "stage_output_compare_options_v1"

  trace_record_ref: "trace_output_record_555"
```

### 9.4 Controller 如何解释结果

| 模块返回结果                         | Controller 行为                                         |
| ------------------------------ | ----------------------------------------------------- |
| `complete_turn`                | 记录 Turn Output，继续判断 Turn Policy stop_condition。       |
| `continue_turn_loop`           | 进入下一 Turn。                                            |
| `stop_turn_loop`               | 进入 Convergence Strategy，准备 Stage Output。              |
| `complete_stage`               | 提交 Stage Output，进入下一 Stage。                           |
| `complete_stage_with_degraded` | 提交 Stage Output，标记 Stage partial/degraded，进入下一 Stage。 |
| `require_repair`               | 触发 Repair Loop，重新生成 Output Draft 或补充证据。               |
| `pause_for_human_review`       | 暂停当前 Stage，等待人工确认。                                    |
| `block_stage_completion`       | 不允许 Stage 完成，Controller 按异常策略处理。                      |
| `terminate_meeting`            | 终止 Meeting，写入 error trace。                            |
| `replay_mismatch`              | Debug / Audit 模式下标记不可复现。                              |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                   |
| ----------------------- | -------------------------------------------------------------------- |
| 是否读取 Message            | 是，读取当前 Turn / Stage 可见 Message Stream。                               |
| 是否生成 Message            | 默认不生成 Public Message；可生成 system_internal_message，如 output.generated。 |
| 是否修改 Message            | 不修改原始 Message，只引用 message_refs。                                      |
| 是否决定 Message Routing    | 不决定，Routing 属于 Message System。                                       |
| 是否影响 Message Visibility | 不直接改规则，但生成 Output View 时使用 Visibility Rule。                          |
| 是否影响 Message-to-Event   | 只消费 Message-to-Event 的结果，不负责转换。                                      |

本模块读取的 Message 必须满足：

```text
raw_agent_output
→ Agent Output Normalizer
→ Message
→ Message Routing / Visibility
→ Output Source Bundle
```

禁止：

```text
raw_agent_output
→ Stage Output
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                            |
| --------------------- | --------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 turn.finished、stage.completion_requested、quality_gate.failed、interrupt 等。                |
| 是否发布 Event            | 是，发布 turn.output.generated、stage.output.generated、stage.output.degraded、stage.output.blocked。 |
| 是否阻断 Event            | 不直接阻断 Event；返回 instruction 给 Controller / Event Service。                                      |
| 是否重排 Event            | 不重排通用 Event Queue，只按 output_context 读取相关事件。                                                   |
| 是否触发 Interrupt        | 可请求 interrupt，但实际由 Event Handling / Controller 执行。                                            |
| 是否交给 Event Service 处理 | 是，所有事件发布与订阅都经 Event Service。                                                                  |

Output 相关 Event 示例：

```yaml
event:
  event_type: "stage.output.validation_failed"
  meeting_id: "meeting_001"
  stage_id: "stage_review"
  output_ref: "stage_output_draft_01"
  severity: "degraded"
  reason: "missing required evidence"
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                |
| -------------------------------------- | ----------------------------------------------------------------- |
| 是否生成 Action                            | 可以生成 output_commit_action_proposal、memory_commit_action_proposal。 |
| 是否校验 Action                            | 不替代 Action Pipeline，只对自己生成的 Action Proposal 做 schema 预检。          |
| 是否将 Event 转为 Action                    | 不直接做通用 Event-to-Action；只处理 output 相关动作。                           |
| 是否判断 Action 越权                         | 调用 Permission Runtime 检查。                                         |
| 是否决定 Action 是否可进入 State Patch Pipeline | 返回建议，最终由 Action Pipeline / Controller 决定。                         |

典型 Action Proposal：

```yaml
action_proposal:
  action_type: "commit_stage_output"
  actor: "stage_output_runtime"
  target: "stage_state.stage_output"
  payload_ref: "stage_output_123"
  requires_permission:
    - "stage_output:commit"
```

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                                     |
| ---------------- | ---------------------------------------------------------------------- |
| 是否生成 Patch       | 是，生成 State Patch Proposal。                                             |
| 是否校验 Patch       | 做输出层 schema 预检，正式校验由 State Patch Pipeline。                             |
| 是否合并 Patch       | 不合并跨模块 Patch；同一 Output 的 Patch 可以打包为 transaction bundle。               |
| 是否回滚 Patch       | 不直接回滚；提供 rollback_refs，事务由 State Transaction 模块执行。                     |
| 是否触发 Transaction | 是，Stage Output commit 必须进入事务。                                          |
| 写入哪些 State       | Turn State、Stage State、Meeting State 引用、Output State、Context State 引用。 |

State 写入路径：

```text
Stage Output Runtime
→ state_patch_proposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
→ Memory Commit
→ Trace Record
```

禁止：

```text
Stage Output Runtime
→ direct_state_write
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                                |
| -------------------------- | ----------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，Stage Output commit 后发起 context_refresh_request。                |
| 是否生成 Context View          | 不直接生成 Agent Context View，但提供 Context Source Object。               |
| 是否裁剪上下文                    | 对 Output View 做裁剪；Agent Context 裁剪由 Context Manager 完成。           |
| 是否使用 Context Budget        | 是，输出进入后续 Context 时需要摘要、引用、优先级。                                    |
| 是否依赖 Visibility Permission | 是，所有 Output View 都必须基于 visibility_policy。                         |
| 是否防止信息越界                   | 是，过滤不可见 Message、内部 trace、失败 Action、未授权 State。                     |
| 是否影响 Agent Invocation      | 间接影响，后续 Agent Invocation Gateway 会读取 Stage Output Context Source。 |

Context Refresh Request 示例：

```yaml
context_refresh_request:
  reason: "stage_output_committed"
  source_output_ref: "stage_output_007"
  target_scope:
    - "next_stage_context"
    - "meeting_context_index"
  visibility_profile: "stage_public_summary"
  budget_policy:
    max_tokens: 1200
    prefer:
      - "stage_conclusion"
      - "open_issues"
      - "degraded_reasons"
      - "evidence_refs"
```

### 11.2 Memory

| Memory 关系          | 设计                                                                      |
| ------------------ | ----------------------------------------------------------------------- |
| 读取哪些 Memory        | 读取 memory_policy、历史 Stage Output 摘要、用户输出偏好、领域规则、长期角色 / 世界状态摘要。          |
| 写入哪些 Memory        | 不直接写；生成 memory_commit_request。                                          |
| 临时 Memory          | Turn Output 默认只进入 Stage State，不进入长期 Memory，可作为 short_term_stage_memory。 |
| 长期 Memory          | Stage Output 中稳定结论、决策、风险、世界状态变化、角色状态变化可进入长期 Memory。                     |
| 只进 Trace 不进 Memory | 失败 Action、内部 warning、权限判断细节、raw history、debug 信息。                       |
| Memory Commit 时机   | Stage Output 成功提交后；Final Stage Output 之后可额外触发 final_memory_commit。      |
| Memory Commit 失败处理 | 不阻断 Stage 完成；标记 memory_commit_degraded，并写 Trace。                        |

Memory Commit Request 示例：

```yaml
memory_commit_request:
  request_id: "mem_commit_090"
  meeting_id: "meeting_001"
  source_output_ref: "stage_output_007"
  commit_items:
    - type: "decision"
      content_ref: "stage_output_007.decisions[0]"
      memory_scope: "meeting_long_term"
      confidence: 0.86
    - type: "risk_pattern"
      content_ref: "stage_output_007.risks[2]"
      memory_scope: "domain_reusable"
      confidence: 0.78
  excluded_items:
    - reason: "internal_warning"
      ref: "warning_001"
```

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

本模块需要检查三类权限：

```text
1. Read Permission：是否可读取某 Message / Event / State / Artifact。
2. Emit Permission：是否可发布 output event / system message。
3. Commit Permission：是否可提交 Turn Output / Stage Output / Memory Commit Request。
```

### 12.2 Capability 检查

| Capability                       | 检查对象              | 说明                               |
| -------------------------------- | ----------------- | -------------------------------- |
| `can_compile_output_contract`    | Runtime Component | 是否允许编译 Output Contract。          |
| `can_read_stage_messages`        | Output Runtime    | 是否可读取当前 Stage Message Stream。    |
| `can_read_turn_outputs`          | Output Runtime    | Turn Mode 下是否可读取所有 Turn Outputs。 |
| `can_emit_output_event`          | Runtime Component | 是否可发布 output.generated 等事件。      |
| `can_propose_state_patch`        | Runtime Component | 是否可生成 State Patch Proposal。      |
| `can_request_memory_commit`      | Runtime Component | 是否可生成 Memory Commit Request。     |
| `can_expose_user_visible_output` | Output Renderer   | 是否可展示给用户。                        |

### 12.3 权限表

| 操作                       | 所需权限                          | 失败处理                                 |
| ------------------------ | ----------------------------- | ------------------------------------ |
| 读取 Turn Message Stream   | `message:read:turn_scope`     | 缺失则 Turn Output partial；严重缺失则 block。 |
| 读取 Stage Message Stream  | `message:read:stage_scope`    | 缺失则 Stage Output partial。            |
| 读取 State Snapshot        | `state:read:stage_visible`    | 降级，使用已提交 Stage Context。              |
| 读取 Artifact              | `artifact:read:output_source` | 剔除该 Artifact，标记 evidence_missing。    |
| 生成 Turn Output           | `output:build:turn`           | block_turn_output。                   |
| 生成 Stage Output          | `output:build:stage`          | block_stage_completion。              |
| 发布 Output Event          | `event:emit:output`           | 写 Trace，继续但标记 event_emit_failed。     |
| 提交 Output Patch Proposal | `state_patch:propose:output`  | block commit，Stage 不能完成。             |
| 生成 Memory Commit Request | `memory:commit:request`       | Stage 可完成，memory_commit_degraded。    |
| 生成 User Visible Summary  | `output:render:user_visible`  | 只保存内部 Output，不展示。                    |

权限不足处理策略：

```text
越权读取 → block / filter
越权写入 → block
越权展示 → filter / human_review
Memory 权限不足 → degrade
Trace 权限不足 → fallback minimal trace，严重时 terminate
```

---

## 13. 和 Quality Gate 的关系

### 13.1 Gate 触发点

```text
1. Output Contract 编译后
2. Turn Output Draft 生成后
3. Stage Output Draft 生成后
4. State Patch Proposal 提交前
5. User Visible Summary 渲染前
6. Final Stage Output 确认为 Final Result 前
```

### 13.2 Gate 表

| Gate                        | 检查内容                                                     | 触发时机                      | 失败处理                                          |
| --------------------------- | -------------------------------------------------------- | ------------------------- | --------------------------------------------- |
| Output Contract Gate        | 是否有 output_purpose、sections、required fields、partial rule | Stage 启动前                 | block_stage_start 或 fallback default contract |
| Source Completeness Gate    | 必要 Message / State / Turn Output 是否齐全                    | Output Source Bundle 收集后  | partial / wait / block                        |
| Schema Gate                 | Output 是否符合 Contract                                     | Draft 生成后                 | repair_draft / block                          |
| Evidence Gate               | claim / decision / risk 是否绑定 evidence_refs               | Draft 生成后                 | low_confidence / degraded / block             |
| Visibility Gate             | 是否包含不可见 Message、内部 warning、越权 State                      | 用户展示前 / Context Refresh 前 | filter / block / human_review                 |
| Conflict Gate               | 多个 Turn Output 是否存在未处理冲突                                 | Convergence 后             | preserve_conflict / repair / degraded         |
| Degraded Disclosure Gate    | partial/degraded 是否被显式披露                                 | Stage Output 生成后          | repair_draft                                  |
| Final Output Alignment Gate | 最后 Stage Output 是否覆盖 Meeting Goal 输出形态                   | Final Stage 完成前           | block_final / degraded_final / human_review   |
| Patch Safety Gate           | Output Patch 是否只写允许路径                                    | Patch 提交前                 | block_patch                                   |
| Memory Commit Gate          | Memory Commit Items 是否稳定、可复用、可追踪                         | Memory Commit 前           | drop_item / degrade_memory                    |

### 13.3 Gate 失败后的处理

| 失败类型                  | 处理                             |
| --------------------- | ------------------------------ |
| 可自动修复                 | Repair Loop 重新生成 Output Draft。 |
| 可继续但不完整               | 标记 partial / degraded，继续执行。    |
| 证据不足但字段可选             | 标记 low_confidence。             |
| 证据不足且字段必需             | block Stage completion。        |
| 越权内容                  | filter；严重时 human_review。       |
| State Patch 不安全       | block commit。                  |
| Final Output 不满足 Goal | block final 或 degraded_final。  |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 项                   | 说明                                        |
| ------------------------- | ----------------------------------------- |
| output_contract_ref       | 本次使用的 Contract 版本。                        |
| source_bundle_refs        | 使用了哪些 Message / Event / State / Artifact。 |
| permission_snapshot_ref   | 生成时的权限快照。                                 |
| visibility_filter_result  | 哪些内容被保留 / 过滤。                             |
| convergence_strategy      | Turn Mode 的收敛策略。                          |
| output_draft_ref          | Gate 前的草稿引用。                              |
| quality_gate_results      | 所有 Gate 的通过 / 失败 / 降级原因。                  |
| state_patch_refs          | 生成的 State Patch Proposal。                 |
| commit_result             | Commit / Rollback 状态。                     |
| memory_commit_request_ref | Memory 写入请求。                              |
| controller_instruction    | 返回给 Controller 的动作建议。                     |
| degraded_reasons          | 所有 partial / degraded 原因。                 |

### 14.2 Trace 粒度

```text
Turn Output Trace：每轮一次
Stage Output Trace：每个 Stage 一次
Final Output Trace：最后 Stage Output 确认为 Final Result 时一次
Repair Trace：每次 Repair Loop 一次
Audit Trace：Replay / Debug 时生成
```

### 14.3 Replay 如何复现

Replay 输入：

```text
output_contract_ref
source_bundle_refs
state_snapshot_ref
permission_snapshot_ref
runtime_version
convergence_strategy
quality_policy_ref
```

Replay 判断：

```text
same_inputs + same_contract + same_policy
→ should_generate_same_canonical_output
```

允许差异：

```text
user_visible_summary 的自然语言渲染可以有轻微表达差异；
canonical_stage_output 不应有结构差异。
```

### 14.4 Trace Record 示例

```yaml
output_trace_record:
  trace_id: "trace_output_555"
  module_name: "stage_turn_output_runtime"
  meeting_id: "meeting_001"
  stage_id: "stage_compare_options"
  turn_id: null
  invocation_reason: "stage_completion_requested"

  input_snapshot_refs:
    stage_state_ref: "ss_compare_options_v3"
    source_bundle_ref: "source_bundle_881"
    permission_snapshot_ref: "perm_884"
    output_contract_ref: "contract_stage_compare_options_v2"

  decisions:
    - decision_type: "select_generation_path"
      value: "turn_convergence"
      reason: "stage_mode=turn"
    - decision_type: "apply_convergence_strategy"
      value: "merge_by_candidate_and_preserve_conflicts"
      reason: "template_config"

  quality_gate_results:
    - gate: "schema_gate"
      status: "passed"
    - gate: "evidence_gate"
      status: "passed_with_warning"
      warning: "candidate_B evidence incomplete"

  permission_checks:
    - target_ref: "message_045"
      action: "read"
      result: "allowed"
    - target_ref: "warning_internal_002"
      action: "include_output"
      result: "denied"

  output_refs:
    draft_ref: "stage_output_draft_001"
    final_ref: "stage_output_compare_options_v1"

  emitted_events:
    - "event_stage_output_900"
    - "event_stage_output_degraded_901"

  state_patch_refs:
    - "patch_stage_output_ref_778"
    - "patch_stage_degraded_779"

  memory_commit_request_ref: "memory_commit_stage_output_1001"

  controller_instruction:
    action: "complete_stage_with_degraded"
    next_stage_allowed: true

  replay:
    replayable: true
    deterministic_contract_version: "0.3.0"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                             | 处理方式                                    | 是否中断 | 是否降级 | 是否写 Trace | 是否用户可见 |
| --------------- | -------------------------------- | --------------------------------------- | ---: | ---: | --------: | -----: |
| 输入缺失            | Source Completeness Gate         | 标记 partial；required 全缺则 block           |  视情况 |    是 |         是 | 是，摘要可见 |
| 输出不合规           | Schema Gate                      | Repair Draft；失败则 block                  |   可能 |   可能 |         是 |   可见摘要 |
| Message 无法解析    | Message refs 缺 normalized object | 跳过该 Message，记录 missing_source           |    否 |    是 |         是 |      否 |
| Event 无法处理      | Event Service 返回 failed          | 忽略非关键事件；关键事件 block                      |   可能 |    是 |         是 |      否 |
| Action 越权       | Permission Runtime               | 丢弃 Action Result，不进入 Output             |    否 |    是 |         是 |      否 |
| State Patch 冲突  | Conflict Check                   | rollback transaction，要求 repair          |   可能 |   可能 |         是 |   可见摘要 |
| Context 超预算     | Context Budget Check             | 压缩 Output View，保留 refs                  |    否 |    否 |         是 |      否 |
| Memory 写入失败     | Memory System 返回 failed          | Stage 完成，memory_commit_degraded         |    否 |    是 |         是 |   可见摘要 |
| Quality Gate 失败 | Gate Result                      | repair / degrade / block / human_review |   可能 |   可能 |         是 |      是 |
| 并发冲突            | Transaction version mismatch     | 重读 State，重建 Output Source Bundle        |   可能 |    否 |         是 |      否 |
| 权限不足            | Permission Snapshot              | filter / block / human_review           |   可能 |   可能 |         是 |   可见摘要 |
| Trace 写入失败      | Trace Store error                | fallback minimal trace；严重则 terminate    |   可能 |    是 |      是，若可 |      否 |
| Runtime 超时      | Runtime Kernel timeout           | 输出 interrupted/degraded summary         |   可能 |    是 |         是 |      是 |

---

## 16. 数据结构设计

### 16.1 StageOutputContract

```yaml
stage_output_contract:
  # runtime-only + state-persisted contract ref
  contract_id: string                 # 当前 Stage Output Contract ID
  contract_version: string            # Contract 版本，用于 replay
  meeting_type: string                # 会议类型，用于选择 adapter
  stage_id: string                    # 适用 Stage

  output_purpose: string              # 本阶段输出目的
  output_style: string                # discussion_summary / decision_matrix / risk_report 等

  required_sections:
    - section_id: string              # 字段 ID
      description: string             # 字段含义
      required: boolean               # 是否必需
      source_scope: string            # 可用来源：turn_outputs / messages / state / artifact
      evidence_required: boolean      # 是否必须证据绑定
      user_visible: boolean           # 是否默认用户可见

  partial_policy:
    allow_partial: boolean            # 缺字段时是否允许继续
    must_disclose_partial: boolean    # 是否必须披露 partial

  visibility_policy_ref: string       # 可见性规则引用
  quality_gate_refs: []               # 需要执行的 Gate
  memory_policy_ref: string           # Memory Commit 规则引用
```

持久化说明：

```text
contract_id / contract_version 入 State；
完整 contract 可在 Template Store / Contract Store；
每次使用记录 trace。
```

### 16.2 TurnOutput

```yaml
turn_output:
  # state-persisted in stage_state.turn_outputs
  output_id: string                   # Turn Output ID
  meeting_id: string
  stage_id: string
  turn_id: string
  turn_index: number

  status: "completed | partial | degraded | failed"

  core_summary:
    content: string                   # 本轮核心内容摘要
    source_refs: []                   # Message / State / Event refs

  new_claims:
    - claim_id: string
      content: string
      claim_type: "idea | issue | risk | decision_input | narrative_event"
      evidence_refs: []
      confidence: number

  new_decisions:
    - decision_id: string
      content: string
      criteria_refs: []
      evidence_refs: []

  unresolved_items:
    - item_id: string
      content: string
      blocking: boolean

  state_change_summary:
    updated_domains: []               # 哪些 State Domain 发生变化
    committed_patch_refs: []          # 已提交 patch refs

  partial_flags: []
  degraded_reasons: []

  source_bundle_ref: string           # trace-only source bundle 引用
  trace_record_ref: string
```

持久化说明：

```text
Turn Output 写入 Stage State；
默认不进入 Meeting State；
默认不进入长期 Memory；
trace_record_ref 必须保存。
```

### 16.3 StageOutput

```yaml
stage_output:
  # state-persisted
  output_id: string
  meeting_id: string
  stage_id: string
  stage_index: number
  stage_mode: "normal | turn"

  status: "completed | partial | degraded | blocked | failed"

  purpose: string
  sections:
    - section_id: string
      title: string
      payload_type: "text | list | table | decision | risk | candidate_set | state_diff"
      content: any
      source_refs: []
      evidence_refs: []
      confidence: number
      user_visible: boolean

  claims:
    - claim_id: string
      content: string
      evidence_refs: []
      assumptions: []
      confidence: number

  decisions:
    - decision_id: string
      content: string
      alternatives_refs: []
      criteria_refs: []
      evidence_refs: []

  issues:
    - issue_id: string
      content: string
      severity: "low | medium | high | blocking"
      source_refs: []

  risks:
    - risk_id: string
      content: string
      severity: "low | medium | high | critical"
      mitigation_refs: []
      evidence_refs: []

  candidates:
    - candidate_id: string
      content_ref: string
      origin_refs: []
      score_refs: []

  convergence:
    strategy: string
    turn_output_refs: []
    unresolved_conflicts: []

  partial_flags: []
  degraded_reasons: []

  output_view_refs:
    user_visible_ref: string
    agent_context_ref: string

  memory_commit_request_ref: string
  trace_record_ref: string
```

### 16.4 OutputSourceBundle

```yaml
output_source_bundle:
  # runtime-only, trace-only refs persisted
  bundle_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null

  message_refs: []                    # 当前 scope 可读 messages
  event_refs: []                      # 相关 runtime events
  action_result_refs: []              # 已验证 action results
  committed_patch_refs: []            # 已提交 state patches
  state_snapshot_refs: []             # 可见 state snapshot
  artifact_refs: []                   # 可引用 artifacts
  excluded_refs:
    - ref: string
      reason: string                  # permission_denied / invisible / failed_action / raw_history

  permission_snapshot_ref: string
  visibility_filter_result_ref: string
```

### 16.5 OutputBuildResult

```yaml
output_build_result:
  # runtime-only result returned to Controller
  request_id: string
  status: "success | success_degraded | repair_required | blocked | failed"

  output_ref: string | null
  output_type: "turn_output | stage_output"

  controller_instruction:
    action: string
    next_stage_allowed: boolean
    next_turn_allowed: boolean
    reason: string

  state_patch_proposals: []
  emitted_events: []
  quality_gate_result_ref: string
  memory_commit_request_ref: string | null
  context_refresh_request_ref: string | null
  trace_record_ref: string
```

---

## 17. API / Interface 设计

| API                                | 输入                                                               | 输出                    | 调用方                                       | 失败处理                                               |
| ---------------------------------- | ---------------------------------------------------------------- | --------------------- | ----------------------------------------- | -------------------------------------------------- |
| `compileStageOutputContract(...)`  | meeting_type, stage_template, output_policy                      | StageOutputContract   | Runtime Manifest Compiler / Stage Runtime | contract invalid → block stage start               |
| `compileTurnOutputContract(...)`   | stage_template, turn_policy, output_policy                       | TurnOutputContract    | Stage Runtime                             | fallback default turn contract                     |
| `buildOutputSourceBundle(...)`     | stage_id, turn_id, message_refs, state_refs, permission_snapshot | OutputSourceBundle    | Turn / Stage Runtime                      | missing required source → partial                  |
| `assembleTurnOutputDraft(...)`     | TurnOutputContract, NormalExecutionResult, SourceBundle          | TurnOutputDraft       | Turn Runtime                              | draft invalid → repair or degraded                 |
| `assembleStageOutputDraft(...)`    | StageOutputContract, NormalResult / TurnOutputs, SourceBundle    | StageOutputDraft      | Stage Runtime                             | schema fail → repair                               |
| `applyConvergenceStrategy(...)`    | turn_outputs, convergence_strategy                               | ConvergenceResult     | Stage Runtime                             | conflict unresolved → preserve_conflict / degraded |
| `bindOutputEvidence(...)`          | output_draft, evidence_policy, source_bundle                     | EvidenceBoundOutput   | Stage Output Runtime                      | missing evidence → low_confidence / block          |
| `requestOutputQualityGate(...)`    | output_draft, output_contract, gate_refs                         | QualityGateResult     | Output Runtime                            | gate fail → repair / degrade / block               |
| `proposeOutputStatePatch(...)`     | validated_output, target_state                                   | StatePatchProposal    | Output Runtime                            | permission fail → block                            |
| `createMemoryCommitRequest(...)`   | stage_output, memory_policy                                      | MemoryCommitRequest   | Output Runtime                            | memory unavailable → degraded                      |
| `createContextRefreshRequest(...)` | stage_output, context_policy                                     | ContextRefreshRequest | Output Runtime                            | budget exceeded → compressed view                  |
| `auditOutputReplay(...)`           | trace_record, replay_inputs                                      | AuditResult           | Trace Replay Audit                        | mismatch → replay_mismatch                         |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                              | 特殊规则                                   | 输出影响                                                              |
| ------ | ----------------------------------- | -------------------------------------- | ----------------------------------------------------------------- |
| 创意推进   | 将发散想法、聚类结果、保留方向、收敛候选转成 Stage Output | 发散阶段不得提前评分；收敛阶段必须保留候选来源                | Stage Output 包含 idea_clusters、candidate_directions、open_questions |
| 方案评审   | 汇总评审意见、风险、改进建议、证据                   | 所有判断必须绑定 evidence / criteria           | Stage Output 包含 evaluation_matrix、risk_items、revision_suggestions |
| 红队挑战会议 | 记录攻击面、漏洞、反驳、缓解方案                    | 高危风险必须进入 degraded / no-go candidate    | Stage Output 包含 attack_vectors、critical_risks、mitigations         |
| 剧情推演   | 汇总事件推进、角色状态变化、世界状态 diff             | 不允许越过当前剧情知识边界                          | Stage Output 包含 narrative_events、state_diff、continuity_issues     |
| 决策会议   | 汇总候选项、标准、权衡、决策输入                    | 决策必须绑定 criteria_refs 和 tradeoff_refs   | Stage Output 包含 options、criteria_scores、decision_recommendation   |
| 历史人物扮演 | 记录对话结果、立场、历史边界、角色认知                 | 禁止现代知识污染；证据需要历史上下文 refs                | Stage Output 包含 character_positions、historical_constraints        |
| 沙盒推演   | 记录行动、状态变化、环境反馈、分支结果                 | 必须保留 timeline_id / branch_id           | Stage Output 包含 action_results、world_state_diff、branch_summary    |
| 头脑风暴   | 汇总想法、分类、组合、优先候选                     | Turn Output 保留每轮新增点，Stage Output 做去重聚类 | Stage Output 包含 idea_pool、clusters、top_candidates                 |
| 小说人物模拟 | 记录人物行为、认知状态、关系变化                    | 角色不能知道未读章节或旁白信息                        | Stage Output 包含 character_state_delta、belief_updates              |
| 宣发方案评价 | 汇总品牌一致性、受众匹配、合规风险、优化建议              | 高风险项必须 evidence + severity             | Stage Output 包含 campaign_scorecard、brand_risks、optimization_plan  |

适配方式：

```text
同一 Runtime
+ 不同 Output Contract
+ 不同 Evidence Policy
+ 不同 Visibility Policy
+ 不同 Quality Gate Set
+ 不同 Memory Commit Policy
```

最依赖本模块的会议类型：

```text
1. 决策会议
2. 方案评审
3. 红队挑战会议
4. 宣发方案评价
5. 沙盒推演
6. 小说人物模拟
```

原因：

```text
这些会议类型的结论、风险、状态变化、证据边界更容易影响后续 State / Memory / Final Output。
```

---

## 19. 运行示例

### 19.1 正常路径：决策会议 Turn Mode 输出

#### 输入

```text
会议类型：决策会议
Stage：候选方案比较
Stage Mode：turn
Turn：第 3 轮
触发原因：turn_finished
```

#### 当前 Stage

```text
Stage 目标：
比较 3 个候选方案在成本、风险、收益、可执行性上的差异。

Turn Policy：
最多 3 轮；
停止条件：所有候选方案都有至少一条支持意见和一条风险意见。
```

#### 触发该模块的原因

```text
第 3 轮 Normal Stage Execution Result 已完成；
所有 Agent Message 已转为 Message；
相关 Action 已完成 State Patch Commit。
```

#### 模块处理过程

```text
1. 收集本轮 Message refs。
2. 读取 committed risk_state patch。
3. 过滤不可见内部 warning。
4. 生成 Turn Output：
   - 本轮新增观点
   - 候选方案风险
   - 支持证据
   - 未解决问题
5. 执行 Schema Gate / Evidence Gate。
6. Gate 通过。
7. 写入 Stage State.turn_outputs。
8. Controller 判断 stop_condition 已满足。
9. 调用 Stage Output 生成。
10. 对 3 个 Turn Output 应用 Convergence Strategy。
11. 生成 Stage Output。
```

#### 输出对象

```yaml
stage_output:
  status: "completed"
  sections:
    - section_id: "candidate_summary"
    - section_id: "criteria_scores"
    - section_id: "key_tradeoffs"
    - section_id: "stage_conclusion"
  convergence:
    strategy: "merge_by_candidate"
    turn_output_refs:
      - "turn_output_001"
      - "turn_output_002"
      - "turn_output_003"
```

#### 对 Controller 的影响

```yaml
controller_instruction:
  action: "complete_stage"
  next_stage_allowed: true
```

#### 对 State / Memory / Trace 的影响

```text
State：
- Stage State 写入 stage_output
- Meeting State 写入 stage_output_ref

Memory：
- 生成 memory_commit_request，用于保存候选方案比较摘要

Trace：
- 记录 source_bundle、convergence_strategy、gate_result、patch_refs
```

#### 最终结果

```text
Controller 进入下一 Stage：最终决策收敛。
```

---

### 19.2 异常 / 降级路径：红队挑战会议证据不足

#### 输入

```text
会议类型：红队挑战会议
Stage：高风险攻击面识别
Stage Mode：normal
触发原因：stage_completion_requested
```

#### 当前 Stage

```text
Stage 目标：
识别方案中的关键攻击面、严重风险与缓解建议。
```

#### 触发该模块的原因

```text
Stage 中多个 Critic Agent 输出了风险判断；
但部分风险只有结论，没有 evidence_refs。
```

#### 模块处理过程

```text
1. 收集 Stage Message Stream。
2. 读取 Risk Action Result。
3. 生成 Stage Output Draft。
4. Evidence Gate 检测到 critical_risk_002 缺证据。
5. 判断该字段为 critical risk，不能静默通过。
6. 尝试 Repair：
   - 从 Message refs 中查找证据
   - 从 State Snapshot 中查找方案段落
7. 仍无法绑定直接证据。
8. 将 critical_risk_002 标记为 unverified_high_risk。
9. Stage Output status = degraded。
10. 返回 complete_stage_with_degraded。
```

#### 输出对象

```yaml
stage_output:
  status: "degraded"
  risks:
    - risk_id: "risk_001"
      severity: "critical"
      evidence_refs:
        - "message_033"
        - "artifact_plan_section_04"
    - risk_id: "risk_002"
      severity: "high"
      evidence_refs: []
      confidence: 0.42
      degraded_reason: "risk claim lacks direct supporting evidence"
  degraded_reasons:
    - "one high risk item lacks direct evidence"
```

#### 对 Controller 的影响

```yaml
controller_instruction:
  action: "complete_stage_with_degraded"
  next_stage_allowed: true
  reason: "risk output incomplete but not structurally blocking"
```

#### 对 State / Memory / Trace 的影响

```text
State：
- Stage State 写入 degraded Stage Output
- Stage State.degraded_reasons 追加证据不足原因
- Meeting State.partial_flags 追加风险证据不足

Memory：
- risk_002 不进入长期 Memory
- risk_001 可进入 risk_pattern memory

Trace：
- 记录 Evidence Gate failed
- 记录 Repair failed
- 记录 degraded decision reason
```

#### 最终结果

```text
系统继续进入“缓解方案生成” Stage；
Final Output 必须披露本 Stage 存在未验证高风险项。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Stage Output Contract
2. Turn Output Contract
3. Turn Output 生成
4. Stage Output 生成
5. partial / degraded 标记
6. 基础 Schema Gate
7. 基础 Evidence refs
8. State Patch Proposal
9. Trace Record
10. Final Stage Output = Final Result
```

### 20.2 MVP 可以不做

```text
1. 复杂多版本 Output Diff
2. 自动 Repair Loop
3. 多分支 Timeline Output
4. 高级 Evidence Graph
5. 复杂 Memory Commit
6. 可视化 Debug UI
7. 异步 Artifact 渲染
8. 多语言输出视图
9. 自动冲突裁决
10. 跨会议 Output 复用
```

### 20.3 MVP 数据结构

```yaml
turn_output:
  output_id: string
  stage_id: string
  turn_id: string
  summary: string
  new_items: []
  unresolved_items: []
  status: "completed | partial | degraded"
  source_message_refs: []
  trace_id: string

stage_output:
  output_id: string
  stage_id: string
  summary: string
  sections: []
  decisions: []
  issues: []
  risks: []
  partial_flags: []
  degraded_reasons: []
  source_refs: []
  trace_id: string

output_build_result:
  status: "success | degraded | failed"
  output_ref: string
  controller_action: "continue | complete_stage | repair | terminate"
  state_patch_proposal: object
```

### 20.4 MVP Runtime 流程

```text
Turn Mode:
Normal Execution Result
→ collect turn messages
→ build Turn Output
→ append to Stage State
→ check Turn Policy
→ repeat / converge

Normal Mode:
Normal Execution Result
→ collect stage messages
→ build Stage Output
→ validate schema
→ propose State Patch
→ commit through State Management Agent
→ context refresh request
→ trace
```

### 20.5 MVP 验收标准

| 验收项                | 标准                                       |
| ------------------ | ---------------------------------------- |
| Stage Output 可生成   | 每个 Stage 完成时都有 stage_output_ref。         |
| Turn Output 可生成    | Turn Mode 每轮都有 turn_output。              |
| 不直写 State          | 所有 Output 写入都通过 State Patch Proposal。    |
| 支持 degraded        | 输入缺失 / Gate 失败时不崩溃，能标记 partial/degraded。 |
| 支持 Final Result    | 最后一个 Stage Output 可作为 Final Result。      |
| 支持 Trace           | 每个 Output 有 trace_id 和 source_refs。      |
| 支持 Context Refresh | Stage Output 可作为下一 Stage Context Source。 |
| 支持至少 3 类会议         | 头脑风暴、方案评审、决策会议可跑通。                       |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                             |
| --------------- | ------------------------------------------------------------------------------ |
| 并发              | 支持多个 Agent 并发输出后按版本化 source bundle 汇总。                                         |
| 分支 Timeline     | 沙盒 / 剧情推演中 Stage Output 支持 branch_id / timeline_id。                            |
| 多候选方案           | 输出支持 candidate_set、score_matrix、pareto_front。                                  |
| 回滚              | Output commit 失败时支持 transaction rollback。                                      |
| 权限系统            | 更细粒度控制 evidence、state、message、artifact 可见性。                                    |
| 可视化调试           | 展示 Stage Output 如何由 Turn Output / Message / State Patch 生成。                    |
| Replay          | 基于 trace_record 重放输出生成。                                                        |
| 审计              | 检查 Final Result 是否引用未授权内容或未披露 degraded。                                        |
| 质量门禁            | 支持自定义 Gate Chain 和 Gate Priority。                                              |
| Memory Commit   | 支持分层 Memory Policy，区分 meeting memory / domain memory / user preference memory。 |
| Trace 压缩        | 对大型会议 trace 做 source_refs 索引和摘要压缩。                                             |
| Artifact 管理     | 表格、图谱、评分矩阵作为 Artifact 保存。                                                      |
| Runtime Patch   | 允许 Output Contract 在版本升级时迁移。                                                   |
| Impact Analysis | 分析某个 Stage Output 变化会影响哪些后续 Stage / Final Output。                              |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐定位：

```text
Runtime Component + Protocol Layer + Policy Adapter
```

不建议设计成 Agent。

原因：

```text
1. 它是系统协议与运行时组件，不是角色。
2. 它不应该自由生成观点。
3. 它需要稳定、可测试、可 replay。
4. 它需要参与 State Patch / Trace / Permission Pipeline。
```

是否需要独立服务：

```text
MVP：不需要独立服务，作为 Runtime 内部模块。
完整版：可拆为 output-runtime service + output-contract registry。
```

是否需要持久化：

```text
需要。
- Output Contract ref
- Turn Output
- Stage Output
- Output Trace
- State Patch refs
- Memory Commit refs
```

是否需要缓存：

```text
需要。
- Output Contract
- Output Source Bundle
- User Visible Output View
- Agent Context Output View
```

是否需要事件驱动：

```text
需要，但 MVP 可以同步调用。
完整版通过 Event Service 处理 output.generated / output.failed / output.degraded。
```

是否需要事务：

```text
需要。
Stage Output 写入 Stage State、Meeting State ref、Output State ref 应在一个事务中完成。
```

是否需要异步执行：

```text
MVP 不需要。
完整版中大型 Artifact 渲染、Replay Audit、Memory Commit 可异步。
```

是否需要测试桩：

```text
需要。
必须能构造 fake message_stream、fake turn_outputs、fake permission_snapshot、fake gate_result。
```

是否需要可视化 Debug：

```text
MVP 可不做。
完整版强烈需要，用于解释 Stage Output 来源、过滤、Gate、降级原因。
```

### 22.2 推荐工程结构

```text
/modules/stage-turn-output/
  index.ts
  types.ts

  contracts/
    stage-output-contract.ts
    turn-output-contract.ts
    contract-compiler.ts

  runtime/
    build-output-source-bundle.ts
    assemble-turn-output.ts
    assemble-stage-output.ts
    convergence-runtime.ts
    output-runtime.ts

  policy/
    visibility-policy.ts
    evidence-policy.ts
    partial-degraded-policy.ts
    memory-policy.ts

  validators/
    schema-gate.ts
    evidence-gate.ts
    visibility-gate.ts
    completeness-gate.ts
    conflict-gate.ts

  state/
    output-state-patch-builder.ts
    transaction-adapter.ts

  memory/
    memory-commit-request-builder.ts

  context/
    context-refresh-request-builder.ts

  trace/
    output-trace-writer.ts
    replay-auditor.ts

  adapters/
    brainstorm-output-adapter.ts
    decision-output-adapter.ts
    review-output-adapter.ts
    redteam-output-adapter.ts
    simulation-output-adapter.ts

  tests/
    compile-contract.spec.ts
    build-turn-output.spec.ts
    build-stage-output.spec.ts
    evidence-gate.spec.ts
    degraded-output.spec.ts
    permission-filter.spec.ts
    replay.spec.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                 |
| ----------------------------------------- | ---: | ---------------------------------------------------------------------------------- |
| Stage-driven                              |    是 | Stage Output 是 Stage 完成的正式产物；Turn Output 只服务于 Turn Mode。                           |
| Controller 轻量调度                           |    是 | Controller 调用本模块并解释 instruction，不内置输出生成规则。                                         |
| Service / Participant 分离                  |    是 | 本模块不是 Participant Agent，也不替代 Service Agent 发言。                                     |
| Agent Output 不直写 State                    |    是 | 只读取 Normalized Message / Action Result，不消费 raw Agent Output。                       |
| Message / Event / Action / State Patch 分层 |    是 | 明确读取 Message / Event / Action Result，生成 State Patch Proposal。                      |
| Context 动态刷新且不污染                          |    是 | Stage Output commit 后发起 Context Refresh，基于 Visibility / Permission 生成 Output View。 |
| Permission / Capability 受控                |    是 | 输出读取、展示、提交、Memory Commit 都需要权限检查。                                                  |
| Quality Gate 过程化                          |    是 | Turn Output、Stage Output、Final Stage Output 都经过 Gate。                              |
| Trace / Replay 可用                         |    是 | 保存 contract、source bundle、permission、gate、patch、instruction。                       |
| Memory Commit 受控                          |    是 | 只生成 Memory Commit Request，不直接写 Memory。                                             |
| 可降级、可中断、可回滚                               |    是 | 支持 partial/degraded/block/repair/transaction rollback。                             |
| 可工程落地                                     |    是 | 给出 Runtime Component 定位、API、数据结构、目录结构和 MVP 验收标准。                                   |

---

# 最终总结

```text
Stage Output 与 Turn Output 模块不是“总结器”，也不是“最终报告 Agent”。

它是 Multi-Agent Meeting Runtime 的阶段产物协议与输出装配组件，负责把一个 Turn 或一个 Stage 内已经经过 Message / Event / Action / State Pipeline 的结果，转成可校验、可追踪、可被后续 Stage 使用、可进入 Memory Commit、可作为 Final Result 来源的结构化 Output。

它最关键的设计边界是：
Agent 不直接生成 Stage Output；
Controller 不硬编码所有输出规则；
Output Runtime 不直接写 State；
Memory 不直接吸收自由文本；
Final Result 不由额外 Final Agent 生成，而是最后一个 Stage Output 的用户可见视图。

MVP 中，只要实现：
Turn Output、Stage Output、Output Contract、partial/degraded、State Patch Proposal、Trace、基础 Gate，
系统就能稳定支撑 Stage-driven Multi-Agent Meeting Runtime 先跑起来。
```
