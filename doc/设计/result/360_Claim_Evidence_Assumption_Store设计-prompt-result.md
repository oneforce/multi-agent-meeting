以下文档基于附件中的核心约束：系统以 `Meeting → Stage → Turn / Agent Invocation → Message / Event / Action → State / Memory → Output` 为主链路，Controller 只负责调度，Agent 输出不能直写 State，Message/Event/Action/State Patch 必须分层，State 写入必须经过受控 Pipeline，Context 需要动态裁剪，Quality Gate 需要过程化。 另外也参考了你已有的“核心设计原则模块”和“监督与质控机制模块”的边界口径：原则模块提供可执行约束而不是主持会议，监督模块返回 ControlAction 而不是直接改变流程。 

# 360_Claim Evidence Assumption Store 设计模块设计文档

## 0. 命名修正建议

原模块名：

```text
Claim Evidence Assumption Store
```

建议工程命名为：

```text
Claim Evidence Assumption Store & Resolver
简称：CEA Store / CEAS
```

原因：

这个模块不只是“存储 Claim、Evidence、Assumption”，还必须承担运行时的绑定、校验、冲突标记、可见性裁剪、输出引用和审计支持。

但为了和你的模块编号保持一致，本文仍使用：

```text
360_Claim Evidence Assumption Store
```

---

## 1. 模块一句话定义

```text
Claim Evidence Assumption Store 是 Multi-Agent Meeting Runtime 中用于把 Agent、Stage、Turn、Message、Event、Action、Output 中出现的主张、证据和假设统一抽取、登记、绑定、校验、追踪和可见性管理的系统级 Store + Policy Service，它解决“自然语言结论不可追踪、证据链断裂、假设污染 State 与 Output”的核心问题。
```

它不是一个与会 Agent，也不是最终 Judge，而是一个横跨 Protocol、State、Memory、Quality Gate、Trace、Context 的结构化事实支撑层。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类别                          | 没有 CEA Store 的后果                                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| 流程控制问题                        | Controller 无法判断某个 Stage Output 是否有足够证据支撑，也无法知道某个决策 Stage 是否应该继续、降级、插入补证 Stage 或阻断 Final Output。          |
| Agent 输出不可控问题                 | Participant Agent 可以自由说“我认为方案 A 最好”“这一定会成功”“角色 X 已经知道真相”，但系统无法区分事实、推断、假设、意见和幻觉。                          |
| State 污染问题                    | 未经证据绑定的 Claim 可能被当作事实写入 State，例如把“推测的用户偏好”“角色可能知道的信息”“未验证的市场判断”写成正式状态。                                   |
| Message / Event / Action 混乱问题 | Message 中的自然语言结论、Event 中的运行时事实、Action 中的修改意图、State Patch 中的状态变更缺乏共同的依据对象，导致协议层断裂。                        |
| Context 污染问题                  | 后续 Agent Invocation 可能拿到未验证的 Claim，把假设当事实，把其他角色私密信息当公共事实，把未来信息注入角色上下文。                                   |
| Trace / Replay 不可用问题          | Replay 时只能看到 Agent 说了什么，无法复现“为什么这个结论被采纳”“哪些证据支持它”“哪些假设当时未验证”。                                            |
| 质量门禁缺失问题                      | Quality Gate 只能粗略检查文本质量，无法检查 evidence coverage、assumption leakage、claim conflict、unsupported conclusion。 |
| 工程扩展困难问题                      | 每个会议类型都要自己处理证据、假设和引用，最终形成重复逻辑，无法复用到方案评审、红队、决策、剧情推演等场景。                                                   |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | CEA Store 的解决方式                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 将自然语言中的 Claim、Evidence、Assumption 抽象成结构化对象。                                                                |
| Agent 自主性 vs 系统可控性     | Agent 可以表达观点，但观点必须经过证据绑定、假设分类和质量门禁后才能影响 State / Output。                                                    |
| 流程灵活性 vs 状态一致性         | 不同 Stage 可以自由生成候选判断，但只有通过验证的 Claim 才能生成 State Patch。                                                       |
| 上下文充分性 vs 认知隔离         | Context View 可以引用 CEA Store 中的对象，但必须按 visibility、scope、permission、budget 裁剪。                               |
| 并发执行 vs 事务安全           | 多 Agent 同时生成 Claim 时，通过 claim_id、version、conflict_group、transaction_id 管理并发冲突。                             |
| 质量判断 vs Controller 轻量化 | CEA Store 返回 evidence_status、assumption_status、conflict_status、controller_instruction，Controller 只解释结果并调度。 |
| 输出可解释 vs 输出简洁          | Final Output 可以只展示结论摘要，但每个结论背后都有 claim/evidence/assumption 引用链。                                            |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                                                        |
| ------------------------- | ---: | ------------------------------------------------------------------------- |
| Runtime Kernel 层          |    是 | 提供运行时可复现的 Claim/Evidence/Assumption 注册与查询能力。                              |
| Controller 层              | 间接属于 | Controller 调用它，但不把它的逻辑硬编码到自身。                                             |
| Protocol 层                |    是 | Agent Output → Message → Event → Action → State Patch 链路中的证据与假设协议层。       |
| Message / Event 层         |    是 | 读取 Message / Event，并可请求生成 evidence/claim 相关 Event。                        |
| Agent Invocation 层        |    是 | 影响 Agent 调用前的 Context View 和证据/假设边界。                                      |
| State Management 层        |    是 | 生成 CEA 索引、Claim 状态、Assumption 状态相关 State Patch Proposal。                  |
| Context Management 层      |    是 | 为 Context Refresh 提供可见、可信、预算内的 Claim/Evidence 子集。                         |
| Memory 层                  |    是 | 决定哪些 Claim/Evidence/Assumption 进入短期、长期或只留 Trace。                          |
| Quality Gate 层            |    是 | 支撑 evidence coverage gate、unsupported claim gate、assumption leakage gate。 |
| Trace / Audit 层           |    是 | 保存证据绑定、假设升级、冲突裁决、引用链变化。                                                   |
| Permission / Capability 层 |    是 | 控制谁能创建、读取、引用、升级、废弃 Claim / Evidence / Assumption。                         |
| Artifact / Object Store 层 |    是 | 证据可引用外部 Artifact，但 CEA Store 不保存大对象，只保存引用和证据卡片。                           |

### 3.2 与核心对象关系

| 对象                               | 关系                                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | 调用 CEA Store 进行抽取、登记、校验、查询、输出前审计；根据返回的 instruction 决定 continue / repair / degrade / block。                 |
| Runtime Kernel                   | 为 CEA Store 提供事务、时间戳、trace_context、event loop、runtime object id。                                           |
| Stage Runtime                    | 在 Stage 启动、执行、完成前调用 CEA Store 检查 required_claims、required_evidence、open_assumptions。                       |
| Turn Runtime                     | Turn Mode 下每轮结束登记新增 Claim、更新证据覆盖率、发现冲突并影响是否继续下一轮。                                                          |
| Agent Invocation Gateway         | 调用前从 CEA Store 获取可见 Claim/Evidence/Assumption，生成裁剪后的 Context View。                                         |
| Agent Output Normalizer          | 将 Agent 输出中的候选 Claim/Evidence/Assumption 标准化后交给 CEA Store 登记。                                              |
| Message System                   | CEA Store 读取 Message，可生成 claim_annotation_message 或 evidence_request_message，但不直接决定普通消息路由。                 |
| Event Service                    | 订阅 claim.created、evidence.bound、assumption.opened、claim.conflicted 等事件；CEA Store 可请求发布事件。                  |
| Action Pipeline                  | CEA Store 可校验 Action Proposal 是否引用足够 evidence 或是否依赖 unresolved assumption。                                 |
| State Management Agent           | CEA Store 不直写 State，只生成 patch proposal，由 State Management Agent 进行 permission/conflict/transaction/commit。 |
| Memory System                    | CEA Store 生成 memory_commit_request，决定 Claim/Evidence/Assumption 是否进入短期、长期或只留 Trace。                        |
| Context Manager                  | 通过 CEA Store 查询可信、可见、相关、预算内的证据链，防止上下文污染。                                                                   |
| Quality Gate Arbiter             | 调用 CEA Store 执行 evidence coverage、unsupported claim、assumption leakage、conflict unresolved 等 Gate。         |
| Trace Replay Audit               | 使用 CEA Trace 复现“结论从何而来、为何被采纳、何时被降级或废弃”。                                                                    |
| Permission Runtime               | 检查 Agent / Service / Runtime 是否有 create_claim、bind_evidence、promote_assumption、read_private_evidence 等权限。  |
| Artifact Store / Object Registry | CEA Store 只保存 artifact_ref、object_ref、source_span，不保存大文件或完整 Artifact。                                      |

---

## 4. 模块核心职责

| 职责                | 说明                                                                        | 输入                                               | 输出                                      | 触发时机                            | 下游影响                                |
| ----------------- | ------------------------------------------------------------------------- | ------------------------------------------------ | --------------------------------------- | ------------------------------- | ----------------------------------- |
| Claim 抽取登记        | 从规范化输出、Message、Stage Output 中提取可被追踪的主张                                    | normalized_agent_output, message, stage_output   | claim_card, claim_created_event_request | Agent 输出后 / Stage 输出生成后         | 为后续证据绑定、冲突检测、输出引用提供对象               |
| Evidence 绑定       | 将 Claim 与证据引用关联，标记支持、反驳、弱支持、未知                                            | claim_id, evidence_ref, source_ref, artifact_ref | evidence_link, evidence_status          | Claim 创建后 / Gate 前              | 影响 Claim 是否可进入 Output / State       |
| Assumption 登记     | 把未验证前提、推断前提、运行时假设单独登记                                                     | claim_card, agent_output, action_proposal        | assumption_card                         | Agent 输出后 / Action 生成后          | 防止假设被当作事实写入 State                   |
| Claim 状态机管理       | 管理 proposed / supported / contested / rejected / accepted / deprecated    | claim_id, evidence_links, gate_result            | claim_status_update_patch               | Gate 后 / 冲突检测后                  | 影响 Stage 是否完成、Output 是否可用           |
| 冲突检测              | 识别不同 Agent、Stage、Memory 之间互斥 Claim                                        | new_claim, existing_claim_index                  | conflict_group, quality_gate_request    | Claim 登记时 / Stage 完成前           | 可触发 Repair、Debate、Red Team 或降级      |
| 证据覆盖率计算           | 判断当前 Stage 的关键结论是否达到证据要求                                                  | stage_claims, evidence_policy                    | evidence_coverage_report                | Stage 完成前 / Final Output 前      | 决定 allow / repair / degrade / block |
| 假设泄漏检测            | 检查 Assumption 是否被输出为事实，或是否被写入正式 State                                     | stage_output, state_patch_proposal               | assumption_leakage_report               | Output 前 / State Patch 前        | 阻断 Patch 或要求输出降级                    |
| Context 证据裁剪      | 为 Agent Invocation 提供可见、相关、预算内的 Claim/Evidence                            | agent_id, stage_context, permission_snapshot     | cea_context_slice                       | Agent 调用前                       | 影响 Agent 输入，防止认知越界                  |
| State Patch 证据校验  | 检查任何状态变更是否有合法 Claim/Evidence 支撑                                           | state_patch_proposal, linked_claims              | patch_evidence_validation_result        | State Patch 提交前                 | 阻断无证据 Patch 或标记为 provisional        |
| Stage Output 引用增强 | 为 Stage Output / Final Output 附加 claim_refs、evidence_refs、assumption_refs | draft_output, claim_index                        | output_reference_patch                  | Stage Output 前 / Final Output 前 | 提高输出可解释性                            |
| Memory Commit 筛选  | 判断哪些 CEA 对象可进入 Memory                                                     | claim_status, evidence_status, assumption_status | memory_commit_request                   | Stage 完成后 / Meeting 完成后         | 防止未验证假设污染长期记忆                       |
| Trace 审计记录        | 记录 Claim 生成、证据绑定、假设升级、冲突裁决全过程                                             | module_decision, input_refs, output_refs         | cea_trace_record                        | 每次模块运行后                         | 支持 replay audit 和 debug             |

---

## 5. 模块不负责什么

| 不负责事项               | 应交给谁                                            | 原因                                                 |
| ------------------- | ----------------------------------------------- | -------------------------------------------------- |
| 不主持 Stage / Turn 流程 | Meeting Controller / Stage Runtime              | CEA Store 只返回判断和 instruction，不调度会议。                |
| 不直接评价内容好坏           | Quality Gate Arbiter / Supervisor Service Agent | CEA Store 提供结构化证据基础，不代替评分模型。                       |
| 不直接生成与会观点           | Participant Agent                               | 它不是角色 Agent。                                       |
| 不直接写正式 State        | State Management Agent                          | 必须经过 State Patch Pipeline。                         |
| 不保存大文件和完整 Artifact  | Artifact Store / Object Registry                | CEA Store 只保存引用、片段定位和证据卡。                          |
| 不直接修改 Message 原文    | Message System / Output Normalizer              | CEA Store 可生成 annotation，不篡改原始消息。                  |
| 不决定 Message Routing | Message Routing Policy                          | 它可影响 visibility/context，但不替代 routing。              |
| 不负责 Memory 检索实现     | Memory System                                   | 它只发出 memory_commit_request 或 memory_query_request。 |
| 不负责外部事实查证           | Research Tool / Evidence Service Agent          | 它登记和校验引用关系，不承担外部搜索本身。                              |
| MVP 不做复杂因果推理        | 后续 Causal Reasoning Service                     | MVP 只处理 claim/evidence/assumption 的基本结构和状态。        |

---

## 6. 核心概念与数据对象

| 概念                     | 定义                                     | 作用                                             | 生命周期                              |   是否入 State |      是否入 Memory | 是否进入 Trace |   是否用户可见 |
| ---------------------- | -------------------------------------- | ---------------------------------------------- | --------------------------------- | ----------: | --------------: | ---------: | -------: |
| Claim                  | 可被判断真伪、合理性或采纳状态的主张                     | 作为结论、判断、风险、事实、候选方案的结构化单位                       | 从创建到 accepted/rejected/deprecated |    是，存索引和状态 |          通过筛选后入 |          是 |     可见摘要 |
| Evidence               | 支持或反驳 Claim 的证据对象                      | 绑定来源、范围、可信度                                    | 跟随 Claim 生命周期                     |       是，存引用 |         高价值证据可入 |          是 |    可见或受限 |
| Assumption             | 未验证但被推理依赖的前提                           | 防止假设被当事实                                       | open/resolved/expired             |           是 |          仅重要假设入 |          是 |     部分可见 |
| Evidence Link          | Claim 与 Evidence 的关系                   | 表达 supports/refutes/weak_supports/context_only | 与 Claim 同步                        |           是 |              可选 |          是 |     通常可见 |
| Claim Status           | Claim 当前状态                             | 控制能否进入 State / Output                          | 动态变化                              |           是 |          最终状态可入 |          是 |       可见 |
| Assumption Status      | 假设状态                                   | 控制是否阻断决策或降级                                    | 动态变化                              |           是 | 重要 unresolved 入 |          是 |     可见摘要 |
| Conflict Group         | 互相冲突的一组 Claim                          | 支撑辩论、修复、降级                                     | 直到 resolved                       |           是 |           重要冲突入 |          是 |     可见摘要 |
| Source Span            | 证据在消息、Artifact、Memory 中的位置             | 支撑引用与 replay                                   | 长期可追溯                             |     是，存 ref |              可选 |          是 | 通常不可直接暴露 |
| Confidence Score       | Claim/Evidence 可信度分数                   | 支撑 Gate 阈值                                     | 动态更新                              |           是 |            最终可入 |          是 |     可见摘要 |
| Verification Result    | 证据/假设校验结果                              | Gate 判断依据                                      | Gate 后生成                          |           是 |              可选 |          是 |     可见摘要 |
| CEA Context Slice      | 给某次 Agent 调用的 CEA 子集                   | 防止上下文污染                                        | runtime-only                      |    否或只存 ref |               否 |          是 |    不直接可见 |
| Claim Dependency Graph | Claim 与 Claim、Assumption、Evidence 的依赖图 | 支持 impact analysis                             | 完整版长期维护                           |           是 |              可选 |          是 |     调试可见 |
| Evidence Policy        | 当前 Stage 对证据的要求                        | 决定门禁阈值                                         | Stage 生命周期                        | 是，存生效规则 ref |             模板入 |          是 |    不直接可见 |
| CEA Audit Record       | 每次处理的审计记录                              | 支持 replay/debug                                | 长期                                |    否，或存 ref |               否 |          是 |     调试可见 |
| Citation Bundle        | 输出时可展示的引用集合                            | 支撑用户可解释输出                                      | Output 生命周期                       |     是，存 ref |              可选 |          是 |       可见 |

### 6.1 对象层级

```text
CEA Store
├── Claim Index
│   ├── Claim Card
│   ├── Claim Status
│   ├── Claim Dependency
│   └── Conflict Group
├── Evidence Index
│   ├── Evidence Card
│   ├── Evidence Link
│   ├── Source Span
│   └── Citation Bundle
├── Assumption Index
│   ├── Assumption Card
│   ├── Assumption Status
│   └── Resolution Record
├── Policy Index
│   ├── Evidence Policy
│   ├── Assumption Policy
│   └── Visibility Policy
└── Trace Index
    ├── Extraction Trace
    ├── Binding Trace
    ├── Gate Trace
    └── Audit Trace
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明              | 使用方式                            |
| -------------------- | --------------- | ------------------------------- |
| meeting_id           | 当前会议实例          | 作为 CEA 对象命名空间                   |
| meeting_type         | 会议类型            | 加载 evidence / assumption policy |
| stage_id             | 当前 Stage        | 确定证据强度、输出要求                     |
| turn_id              | 当前 Turn         | Turn Mode 下按轮登记 Claim           |
| agent_id             | 来源 Agent        | 记录 provenance 和权限               |
| invocation_reason    | Agent 被调用原因     | 判断 Claim 是否符合当前 Stage 目标        |
| current_state        | 当前状态快照引用        | 检查 State Claim 冲突               |
| current_context_view | Agent 看到的上下文    | 判断输出是否使用不可见证据                   |
| latest_agent_output  | 原始或规范化 Agent 输出 | 抽取 Claim/Evidence/Assumption    |
| latest_message       | 最新 Message      | 绑定消息来源                          |
| latest_event         | 最新 Event        | 订阅 claim/evidence 相关触发          |
| action_proposal      | 行动提案            | 检查是否依赖未验证假设                     |
| state_patch_proposal | 状态变更提案          | 校验证据支撑                          |
| permission_snapshot  | 权限快照            | 判断读写、可见性、升级权限                   |
| memory_snapshot      | 记忆索引快照          | 与既有记忆中的 Claim 检查冲突              |
| trace_context        | 调用链路信息          | 记录可回放决策                         |

### 7.2 输出

| 输出                      | 说明                                                       | 下游                     |
| ----------------------- | -------------------------------------------------------- | ---------------------- |
| controller_instruction  | 对 Controller 的流程建议                                       | Controller             |
| runtime_decision        | allow / repair / degrade / block 等                       | Runtime Kernel         |
| normalized_object       | 标准化后的 claim/evidence/assumption 对象                       | Protocol / Store       |
| message                 | 证据请求、冲突提示、annotation message                             | Message System         |
| event                   | claim.created / evidence.bound / assumption.opened 等事件请求 | Event Service          |
| action_proposal         | 例如 request_evidence、resolve_conflict、mark_degraded       | Action Pipeline        |
| state_patch_proposal    | 更新 CEA 索引、Claim 状态、Assumption 状态                         | State Management Agent |
| context_refresh_request | 请求 Context Manager 刷新 CEA context slice                  | Context Manager        |
| quality_gate_request    | 触发 evidence coverage / unsupported claim gate            | Quality Gate Arbiter   |
| memory_commit_request   | 将 accepted Claim 或 unresolved assumption 摘要提交 Memory     | Memory System          |
| trace_record            | 抽取、绑定、校验、裁决记录                                            | Trace Replay Audit     |
| audit_result            | Replay / Debug 时的审计结果                                    | Debug / Test           |
| user_visible_summary    | 可放入最终输出的证据与假设摘要                                          | Output Generator       |

---

## 8. Runtime 执行流程

### Step 1：接收触发信号

**调用方：**

```text
Meeting Controller / Stage Runtime / Turn Runtime / Quality Gate Arbiter / Context Manager
```

**输入：**

```text
latest_agent_output / message / event / action_proposal / state_patch_proposal / stage_output
```

**处理：**

判断触发类型：

```text
agent_output_postprocess
message_annotation
stage_output_precheck
state_patch_precommit
context_refresh
final_output_audit
```

**输出：**

```text
cea_runtime_input
```

**失败处理：**

缺少 meeting_id / stage_id / trace_context 时，返回 `blocked` 或 `degraded_continue`，并写 Trace。

---

### Step 2：加载 CEA Policy

**输入：**

```text
meeting_type
stage_id
stage_template
permission_snapshot
```

**处理：**

加载当前 Stage 的：

```text
evidence_required_level
assumption_policy
claim_status_policy
visibility_policy
memory_commit_policy
gate_thresholds
```

**输出：**

```text
effective_cea_policy
```

**失败处理：**

Policy 缺失时使用默认策略：

```yaml
default_policy:
  unsupported_claim: "mark_unverified"
  unresolved_assumption: "allow_with_degraded"
  state_patch_without_evidence: "block"
```

---

### Step 3：抽取 Claim / Evidence / Assumption

**输入：**

```text
normalized_agent_output
latest_message
stage_output
```

**处理：**

1. 识别 Claim。
2. 识别 Evidence 引用。
3. 识别 Assumption。
4. 标记 provenance。
5. 生成临时对象。

**输出：**

```text
claim_candidates
evidence_candidates
assumption_candidates
```

**是否同步：**

MVP 同步执行；完整版可以异步抽取，但 State Patch 前必须同步校验。

**失败处理：**

不可解析时：

```yaml
runtime_decision: degraded_continue
reason: "claim_extraction_failed"
fallback: "store_raw_output_ref_only"
```

---

### Step 4：权限与可见性检查

**输入：**

```text
agent_id
current_context_view
permission_snapshot
claim_candidates
evidence_candidates
```

**处理：**

检查：

```text
Agent 是否有 create_claim 权限
证据来源是否对该 Agent 可见
Claim 是否引用了不可见 Context
Assumption 是否泄露隐藏系统信息
```

**输出：**

```text
permission_validation_result
visibility_violation_report
```

**失败处理：**

越权引用证据时：

```text
block_state_patch
mark_claim_visibility_violation
emit evidence.visibility_violation.detected
```

---

### Step 5：绑定证据并计算状态

**输入：**

```text
claim_candidates
evidence_candidates
existing_claim_index
memory_snapshot
```

**处理：**

1. 绑定支持证据。
2. 绑定反驳证据。
3. 计算 evidence_strength。
4. 识别 unsupported claim。
5. 识别 conflicting claim。
6. 更新 Claim 状态。

**输出：**

```text
claim_cards
evidence_links
claim_status_updates
conflict_groups
```

---

### Step 6：生成 Action / Patch / Gate 请求

**输入：**

```text
claim_status_updates
conflict_groups
assumption_cards
effective_policy
```

**处理：**

生成：

```text
state_patch_proposal
quality_gate_request
context_refresh_request
memory_commit_request
event_requests
```

**输出：**

```yaml
cea_runtime_result:
  runtime_decision: "repair_required"
  controller_instruction:
    action: "invoke_quality_gate"
    gate_ids:
      - "evidence_coverage_gate"
  state_patch_proposals:
    - patch_type: "cea.claim_index.upsert"
```

---

### Step 7：提交受控写入

CEA Store 不直接写正式 State。

写入路径：

```text
CEA State Patch Proposal
→ Permission Check
→ Conflict Check
→ Transaction
→ Commit / Rollback
→ Memory Commit
→ Trace Record
```

**失败处理：**

Patch 被拒绝：

```text
不污染 State
保留 trace-only object
返回 degraded_continue 或 block
```

---

### Step 8：返回 Controller

Controller 读取：

```text
runtime_decision
controller_instruction
event_requests
quality_gate_request
state_patch_refs
trace_id
```

并决定 Stage 是否继续。

### 简化流程图

```text
Controller / Runtime Kernel
→ CEA Runtime Input
→ Load CEA Policy
→ Extract Claim / Evidence / Assumption
→ Permission & Visibility Check
→ Evidence Binding / Conflict Detection
→ Emit Event / Gate / Patch / Context Request
→ State Patch Pipeline / Memory Commit / Trace
→ Return Controller Instruction
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 调用时机                 | 调用目的                                                       |
| -------------------- | ---------------------------------------------------------- |
| Meeting 创建时          | 初始化 CEA namespace 和会议类型默认 evidence/assumption policy。      |
| Runtime Manifest 编译时 | 编译各 Stage 的 claim/evidence/assumption contract。            |
| Stage 启动前            | 加载当前 Stage 需要的证据要求和假设策略。                                   |
| Agent 调用前            | 查询可见 CEA context slice，生成受控 Context View。                  |
| Agent 输出后            | 抽取 Claim/Evidence/Assumption。                              |
| Message 生成后          | 给 Message 附加 claim annotations。                            |
| Event 进入队列后          | 处理 claim.created、evidence.requested、conflict.detected 等事件。 |
| Action 生成后           | 检查 Action 是否依赖 unsupported claim 或 unresolved assumption。  |
| State Patch 提交前      | 检查 Patch 是否有合法 Claim/Evidence 支撑。                          |
| Stage 完成前            | 执行 evidence coverage 和 open assumption 检查。                 |
| Final Output 前       | 检查最终结论是否都有引用链，假设是否明确标注。                                    |
| Interrupt 发生时        | 标记未完成证据链，输出 degraded 说明。                                   |
| Replay / Debug 时     | 复现 Claim 状态变化和证据绑定过程。                                      |

### 9.2 Controller 给它什么输入

```yaml
controller_to_cea_store:
  request_id: "req_cea_001"
  trigger: "agent_output_postprocess"
  meeting:
    meeting_id: "m_2026_001"
    meeting_type: "decision_meeting"
  stage:
    stage_id: "s_evaluation"
    stage_type: "option_evaluation"
    evidence_policy_ref: "policy.evidence.decision.default"
  turn:
    turn_id: "t_03"
    turn_index: 3
  agent:
    agent_id: "agent_finance_expert"
    agent_type: "participant"
    invocation_reason: "evaluate option A"
  inputs:
    latest_agent_output_ref: "output.agent_finance_expert.t03"
    latest_message_ref: "msg_891"
    current_state_ref: "state.snapshot.44"
    current_context_view_ref: "ctx.agent_finance_expert.t03"
    action_proposal_ref: null
    state_patch_proposal_ref: null
  snapshots:
    permission_snapshot_ref: "perm.snapshot.44"
    memory_snapshot_ref: "mem.snapshot.44"
  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_agent_call_77"
```

### 9.3 它返回什么结果

```yaml
cea_store_to_controller:
  request_id: "req_cea_001"
  status: "completed"
  runtime_decision: "repair_required"
  controller_instruction:
    action: "invoke_quality_gate"
    gate_ids:
      - "evidence_coverage_gate"
      - "unsupported_claim_gate"
    allowed_next_actions:
      - "request_evidence"
      - "continue_as_degraded"
      - "rerun_agent"
  normalized_objects:
    claim_refs:
      - "claim_001"
      - "claim_002"
    evidence_refs:
      - "evidence_011"
    assumption_refs:
      - "assumption_004"
  reports:
    unsupported_claim_count: 1
    open_assumption_count: 1
    conflict_group_refs: []
    evidence_coverage_score: 0.62
  event_requests:
    - event_type: "cea.unsupported_claim.detected"
      payload_ref: "claim_002"
  state_patch_proposals:
    - patch_type: "cea.claim_index.upsert"
      patch_ref: "patch_cea_778"
  context_refresh_request:
    required: true
    reason: "new_claims_registered"
  memory_commit_request:
    required: false
    reason: "stage_not_completed"
  trace_record_ref: "trace.cea.001"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                 | Controller 行为                                        |
| ---------------------- | ---------------------------------------------------- |
| allow_continue         | 继续当前 Stage / Turn。                                   |
| allow_with_annotation  | 继续，但在 Stage Output 中保留 Claim/Evidence/Assumption 引用。 |
| repair_required        | 调用 Quality Gate 或 Repair Service Agent。              |
| request_more_evidence  | 插入补证 Agent 调用或 Evidence Collection Stage。            |
| degraded_continue      | 标记 Stage / Meeting degraded，允许继续。                    |
| block_state_patch      | 不提交 State Patch，触发 patch_rejected Event。             |
| block_stage_completion | Stage 不得完成，进入 repair / retry / human review。         |
| conflict_detected      | 插入冲突解决 Stage 或调用 Conflict Resolver Service Agent。    |
| visibility_violation   | 阻断本次 Agent 输出进入 State / Output，并记录越界。                |
| terminate_recommended  | Controller 根据 severity 决定是否终止 Meeting。               |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 Agent Message、System Message、Stage Summary Message。                                     |
| 是否生成 Message            | 可以生成 annotation message、evidence_request_message、claim_conflict_notice，但由 Message System 入队。 |
| 是否修改 Message            | 不直接修改原始 Message，只生成附加 annotation。                                                            |
| 是否决定 Message Routing    | 不直接决定，但可输出 visibility_hint 和 evidence_request_target。                                        |
| 是否影响 Message Visibility | 是。Claim/Evidence/Assumption 的 visibility 会影响后续 Context View。                                 |
| 是否影响 Message-to-Event   | 是。可标记某些 Message 应转为 claim.created / assumption.opened / conflict.detected Event。             |

示例：

```yaml
message_annotation:
  message_id: "msg_891"
  claim_refs:
    - "claim_001"
  evidence_refs:
    - "evidence_011"
  assumption_refs:
    - "assumption_004"
  visibility:
    default: "stage_scope"
    restricted_refs:
      - "evidence_011"
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------ |
| 是否订阅 Event            | 是，订阅 agent.output.generated、message.created、stage.output.generated、state_patch.proposed、quality_gate.failed。 |
| 是否发布 Event            | 不直接发布，只返回 event_request 给 Controller / Event Service。                                                        |
| 是否阻断 Event            | 不直接阻断 Event Queue，但可返回 event_block_recommendation。                                                           |
| 是否重排 Event            | 不重排；可建议 Controller 优先处理 evidence_required / conflict_detected。                                               |
| 是否触发 Interrupt        | 严重 visibility violation、critical unsupported state patch 可建议 interrupt。                                      |
| 是否交给 Event Service 处理 | 是，所有事件投递由 Event Service 执行。                                                                                  |

事件类型建议：

```text
cea.claim.created
cea.claim.updated
cea.evidence.bound
cea.evidence.missing
cea.assumption.opened
cea.assumption.resolved
cea.conflict.detected
cea.visibility_violation.detected
cea.stage_evidence_gate.failed
cea.final_output_reference_gate.failed
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| 是否生成 Action                            | 可以生成 Action Proposal，例如 request_evidence、mark_claim_deprecated、resolve_assumption。 |
| 是否校验 Action                            | 是。校验 Action 是否依赖合法 Claim/Evidence。                                                 |
| 是否将 Event 转为 Action                    | 不直接转换；可提供 event_to_action_hint。                                                    |
| 是否判断 Action 是否越权                       | 是，但最终由 Permission Runtime 裁决。                                                      |
| 是否决定 Action 是否可进入 State Patch Pipeline | 可返回 allow / block / require_review。                                                |

Action 示例：

```yaml
action_proposal:
  action_type: "request_additional_evidence"
  target_claim_ref: "claim_002"
  reason: "claim_has_no_supporting_evidence"
  suggested_executor: "evidence_collector_service_agent"
```

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------- |
| 是否生成 Patch       | 是，生成 CEA Index / Status / Conflict / Degraded 相关 Patch Proposal。                    |
| 是否校验 Patch       | 是，校验业务 Patch 是否有 evidence support。                                                  |
| 是否合并 Patch       | 不直接合并，由 State Transaction 模块处理。                                                     |
| 是否回滚 Patch       | 不直接回滚，可请求 rollback 或 mark_patch_invalid。                                            |
| 是否触发 Transaction | 是，CEA Patch 与业务 State Patch 可以绑定同一 transaction_id。                                  |
| 写入哪些 State       | Meeting State、Stage State、Turn State、Context State、Memory State Index、Output State。 |

状态影响：

```text
Meeting State:
  cea_summary_ref
  unresolved_assumption_count
  critical_conflict_count
  degraded_reason_refs

Stage State:
  stage_claim_index_ref
  evidence_coverage_score
  required_claim_status
  open_assumption_refs

Turn State:
  turn_claim_refs
  turn_conflict_refs
  newly_opened_assumption_refs

Context State:
  available_claim_refs
  hidden_evidence_refs
  context_slice_refs

Memory State:
  memory_commit_candidate_refs

Output State:
  final_claim_refs
  citation_bundle_refs
  assumption_disclaimer_refs
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                                     |
| -------------------------- | ---------------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是。每次 Claim/Evidence/Assumption 状态变化后可请求 refresh。                       |
| 是否生成 Context View          | 不直接生成完整 Context View，但生成 CEA Context Slice。                            |
| 是否裁剪上下文                    | 是，按 stage_goal、agent_role、visibility、confidence、budget 裁剪 CEA 对象。      |
| 是否使用 Context Budget        | 是。Evidence 长文本默认只放摘要和引用，不放完整内容。                                        |
| 是否依赖 Visibility Permission | 强依赖。Evidence 可能是 private、agent_scope、stage_scope、meeting_scope、public。 |
| 是否防止信息越界                   | 是。检查 Agent 输出是否引用了其 Context View 中不存在的信息。                              |
| 是否影响 Agent Invocation      | 是。Agent Invocation Gateway 调用前必须拿到 CEA Context Slice。                  |

CEA Context Slice 示例：

```yaml
cea_context_slice:
  agent_id: "character_agent_liubei"
  stage_id: "s_dialogue"
  allowed_claims:
    - claim_id: "claim_role_knows_event_12"
      summary: "角色已知事件 12 的公开部分"
      status: "accepted"
  hidden_claim_refs:
    - "claim_future_event_18"
  allowed_evidence:
    - evidence_id: "ev_chapter_012_p42"
      visibility: "character_known"
      budget_cost: 42
  open_assumptions:
    - assumption_id: "asm_motivation_uncertain"
      label: "动机尚未确认"
```

### 11.2 Memory

| 问题                 | 设计                                                                                           |
| ------------------ | -------------------------------------------------------------------------------------------- |
| 读取哪些 Memory        | 历史 accepted claims、rejected claims、recurring assumptions、source reliability、prior conflicts。 |
| 写入哪些 Memory        | 高价值 accepted claim、重要 rejected claim、长期开放 assumption、最终决策证据链。                                |
| 临时 Memory          | 当前 Stage 的 claim index、turn assumption、draft evidence link。                                  |
| 长期 Memory          | 最终 accepted 的事实、决策依据、人物认知状态、长期风险假设。                                                          |
| 只进 Trace 不进 Memory | 抽取失败、低价值中间 Claim、被废弃草稿、内部 Gate 细节。                                                           |
| Memory Commit 时机   | Stage 完成后、Meeting 完成后、关键决策 accepted 后。                                                       |
| Memory Commit 失败   | 不回滚主流程，标记 memory_degraded，并在 Trace 中记录。                                                      |

Memory Commit 策略：

```yaml
memory_commit_policy:
  accepted_claim:
    commit: true
    memory_layer: "meeting_long_term"
  unsupported_claim:
    commit: false
    trace_only: true
  unresolved_assumption:
    commit: "if_high_impact"
    memory_layer: "open_issue_memory"
  rejected_claim:
    commit: "summary_only"
```

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限说明

CEA Store 必须检查：

```text
Agent 是否能创建 Claim
Agent 是否能引用某 Evidence
Service Agent 是否能升级 Claim 状态
Runtime 是否能把 Claim 写入 State
Output Generator 是否能展示某 Evidence
Memory System 是否能长期保存某 Assumption
```

### 12.2 权限表

| 操作                          | 所需权限                                  | 失败处理                           |
| --------------------------- | ------------------------------------- | ------------------------------ |
| create_claim                | agent.capability.claim.create         | degrade 或 skip claim           |
| create_evidence             | agent.capability.evidence.propose     | skip evidence，并标记 unsupported  |
| bind_evidence               | service.capability.evidence.bind      | repair_required                |
| read_private_evidence       | permission.evidence.private.read      | block / redact                 |
| promote_claim_to_accepted   | service.capability.claim.promote      | human_review 或 block           |
| mark_claim_rejected         | service.capability.claim.reject       | require_quality_gate           |
| create_assumption           | agent.capability.assumption.create    | allow，默认 open                  |
| resolve_assumption          | service.capability.assumption.resolve | repair_required / human_review |
| attach_claim_to_state_patch | runtime.capability.patch.claim_attach | block_patch                    |
| commit_cea_state            | runtime.capability.state.patch.commit | rollback                       |
| commit_cea_memory           | memory.capability.cea.commit          | memory_degraded                |
| expose_evidence_to_output   | output.capability.evidence.expose     | redact / summary_only          |

权限不足处理策略：

```text
低风险：skip + trace
中风险：degrade + request repair
高风险：block patch / block output
关键风险：interrupt + human review
```

---

## 13. 和 Quality Gate 的关系

CEA Store 是多个 Quality Gate 的底层数据来源。

| Gate                      | 检查内容                                        | 触发时机                          | 失败处理                               |
| ------------------------- | ------------------------------------------- | ----------------------------- | ---------------------------------- |
| claim_schema_gate         | Claim 是否结构完整、类型明确、scope 合法                  | Claim 登记后                     | repair / skip                      |
| evidence_binding_gate     | 关键 Claim 是否绑定至少一个 Evidence                  | Stage 完成前                     | request_evidence / degrade / block |
| evidence_strength_gate    | Evidence 强度是否达到 Stage 要求                    | 评价 / 决策 / Final 前             | repair / human review              |
| unsupported_claim_gate    | 输出中是否存在无证据 Claim                            | Stage Output / Final Output 前 | block or degrade                   |
| assumption_leakage_gate   | 假设是否被当作事实输出或写 State                         | State Patch / Output 前        | block_patch / rewrite_output       |
| conflict_resolution_gate  | 是否存在 unresolved conflict                    | 收敛 / 决策前                      | insert_conflict_resolution_stage   |
| visibility_boundary_gate  | Claim 是否使用不可见证据                             | Agent 输出后 / Context Refresh 后 | block / redact / trace             |
| memory_commit_gate        | 是否允许写入长期 Memory                             | Memory Commit 前               | skip / summary_only                |
| final_citation_gate       | Final Output 是否保留必要引用链                      | Final Output 前                | repair / block_final_output        |
| state_patch_evidence_gate | State Patch 是否有 accepted/supported Claim 支撑 | Patch 提交前                     | block_patch                        |

Gate 失败后的决策：

```text
repair：格式、引用、摘要可自动修复
degrade：证据不足但允许继续，必须标记
interrupt：关键状态变更无证据或越权
rollback：已提交 Patch 后发现证据链非法
human review：高风险、不可自动裁决冲突
terminate：严重污染导致系统无法继续
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 类型                | 内容                                            |
| ----------------------- | --------------------------------------------- |
| extraction_trace        | 从哪个输出抽取了哪些 Claim / Assumption。                |
| evidence_binding_trace  | 哪些 Evidence 绑定到哪些 Claim，关系是什么。                |
| permission_trace        | 哪些权限检查通过或失败。                                  |
| visibility_trace        | 是否发生认知/证据/上下文越界。                              |
| status_transition_trace | Claim / Assumption 状态如何变化。                    |
| gate_trace              | 哪些 Gate 被触发，结果如何。                             |
| patch_trace             | 哪些 State Patch 由 CEA Store 生成或阻断。             |
| memory_trace            | 哪些对象进入 Memory，哪些被拒绝。                          |
| conflict_trace          | 冲突如何识别、分组、裁决或保留。                              |
| output_trace            | Final Output 引用了哪些 Claim/Evidence/Assumption。 |

### 14.2 Replay 如何复现

Replay 时按以下顺序复现：

```text
输入快照
→ Agent Output Normalized Object
→ Claim Extraction
→ Evidence Binding
→ Permission / Visibility Check
→ Status Transition
→ Gate Result
→ State Patch Proposal
→ Commit / Rollback Result
→ Output Reference Generation
```

### 14.3 Audit 检查什么

```text
是否有 unsupported final claim
是否有 assumption leakage
是否有 evidence visibility violation
是否有 State Patch without evidence
是否有 Claim 状态跳变缺少 Trace
是否有 Memory 污染
是否有 Gate 被跳过
是否有 Controller 忽略 block instruction
```

### 14.4 Trace Record 示例

```yaml
cea_trace_record:
  trace_id: "trace.cea.001"
  module_name: "claim_evidence_assumption_store"
  meeting_id: "m_2026_001"
  stage_id: "s_evaluation"
  turn_id: "t_03"
  trigger: "agent_output_postprocess"
  input_refs:
    agent_output_ref: "output.agent_finance_expert.t03"
    message_ref: "msg_891"
    context_view_ref: "ctx.agent_finance_expert.t03"
  extracted:
    claim_refs:
      - "claim_001"
    evidence_refs:
      - "evidence_011"
    assumption_refs:
      - "assumption_004"
  decisions:
    - decision_type: "mark_claim_unsupported"
      target_ref: "claim_002"
      reason: "no_valid_evidence_link"
    - decision_type: "request_quality_gate"
      gate_id: "unsupported_claim_gate"
  permission_checks:
    - operation: "bind_evidence"
      result: "passed"
  emitted_events:
    - "cea.unsupported_claim.detected"
  state_patch_refs:
    - "patch_cea_778"
  memory_commit_request_ref: null
  degradation:
    degraded: true
    reason: "evidence_coverage_below_threshold"
  created_at: "2026-06-29T16:00:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                           | 处理方式                                  |   是否中断 | 是否降级 |    是否写 Trace | 是否用户可见 |
| --------------- | ------------------------------ | ------------------------------------- | -----: | ---: | -----------: | -----: |
| 输入缺失            | schema validation              | block 或 degraded_continue             |   视严重度 |    是 |            是 |   可见摘要 |
| 输出不合规           | claim_schema_gate              | repair 或 skip claim                   |      否 |   可选 |            是 |      否 |
| Message 无法解析    | normalizer result empty        | store raw ref only                    |      否 |    是 |            是 |      否 |
| Event 无法处理      | unknown event type             | ignore + trace                        |      否 |    否 |            是 |      否 |
| Action 越权       | permission check               | block action                          | 是，若高风险 |    是 |            是 |   可见摘要 |
| State Patch 冲突  | conflict check                 | block / rollback request              |     可选 |    是 |            是 |   可见摘要 |
| Context 超预算     | context budget check           | compress evidence / drop low priority |      否 |    否 |            是 |      否 |
| Memory 写入失败     | memory commit error            | continue + memory_degraded            |      否 |    是 |            是 |   可见摘要 |
| Quality Gate 失败 | gate result                    | repair / degrade / block              |     可选 |    是 |            是 |     可见 |
| 并发冲突            | version / transaction conflict | retry transaction / conflict group    |      否 |   可选 |            是 |      否 |
| 权限不足            | permission runtime             | block / redact / skip                 |     可选 |    是 |            是 |   可见摘要 |
| Trace 写入失败      | trace service error            | continue but mark audit_degraded      |      否 |    是 | 尝试写 fallback |  管理端可见 |
| Runtime 超时      | timeout guard                  | partial extraction + trace            |   否或中断 |    是 |            是 |   可见摘要 |

---

## 16. 数据结构设计

### 16.1 ClaimCard

```yaml
claim_card:
  claim_id: string
  # state-persisted。Claim 的全局唯一 ID。

  meeting_id: string
  # state-persisted。所属会议命名空间。

  stage_id: string
  # state-persisted。首次生成该 Claim 的 Stage。

  turn_id: string | null
  # state-persisted。Turn Mode 下的来源轮次。

  source_agent_id: string | null
  # trace + state。Claim 来源 Agent；系统生成 Claim 可为空。

  claim_type: enum
  # state-persisted。取值：fact, opinion, evaluation, causal, prediction, decision, risk, character_state, world_state。

  content: string
  # state-persisted / memory-persisted。Claim 摘要，不保存无限长原文。

  normalized_content_hash: string
  # state-persisted。用于去重和冲突检测。

  scope:
    visibility: enum
    target_state_layer: string | null
    meeting_type_scope: string
  # state-persisted。控制谁能看到以及是否能影响某 State Layer。

  status: enum
  # state-persisted。proposed, supported, contested, accepted, rejected, deprecated, unverified。

  confidence: number
  # state-persisted。0-1，供 Gate 使用。

  evidence_link_refs: string[]
  # state-persisted。关联 evidence links。

  assumption_refs: string[]
  # state-persisted。该 Claim 依赖的假设。

  conflict_group_refs: string[]
  # state-persisted。关联冲突组。

  provenance:
    message_ref: string | null
    agent_output_ref: string | null
    stage_output_ref: string | null
    artifact_refs: string[]
  # trace-only + state refs。来源引用。

  lifecycle:
    created_at: datetime
    updated_at: datetime
    version: number
  # state-persisted。并发与审计使用。
```

### 16.2 EvidenceCard

```yaml
evidence_card:
  evidence_id: string
  # state-persisted。证据对象 ID。

  evidence_type: enum
  # state-persisted。message, artifact, memory, state_snapshot, user_input, external_source, system_observation。

  source_ref: string
  # state-persisted。来源对象引用。

  source_span:
    start: string | number | null
    end: string | number | null
    selector: string | null
  # trace-only + state refs。定位证据来源片段。

  summary: string
  # state-persisted / memory-persisted。证据摘要。

  raw_excerpt_ref: string | null
  # artifact-persisted ref。避免 CEA Store 保存大文本。

  reliability: enum
  # state-persisted。unknown, low, medium, high, authoritative。

  visibility: enum
  # state-persisted。private, agent_scope, stage_scope, meeting_scope, public。

  owner_agent_id: string | null
  # state-persisted。私有证据或角色认知证据的归属。

  created_from:
    message_ref: string | null
    memory_ref: string | null
    artifact_ref: string | null
  # trace-only。来源链路。

  lifecycle:
    created_at: datetime
    version: number
```

### 16.3 AssumptionCard

```yaml
assumption_card:
  assumption_id: string
  # state-persisted。假设 ID。

  assumption_type: enum
  # state-persisted。domain, planning, causal, user_preference, character_motivation, world_rule, model_inference, missing_input。

  statement: string
  # state-persisted。假设内容。

  explicitness: enum
  # state-persisted。explicit, implicit, inferred_by_service。

  status: enum
  # state-persisted。open, accepted_for_stage, resolved, rejected, expired。

  impact_level: enum
  # state-persisted。low, medium, high, critical。

  depends_on_claim_refs: string[]
  # state-persisted。依赖的 Claim。

  used_by_claim_refs: string[]
  # state-persisted。哪些 Claim 使用了它。

  resolution:
    resolved_by: string | null
    resolution_evidence_refs: string[]
    resolution_reason: string | null
  # state-persisted。假设如何被解决。

  visibility: enum
  # state-persisted。是否能进入 Agent Context 或用户输出。

  memory_policy: enum
  # memory-persisted policy。never, stage_only, if_unresolved, always_summary。

  provenance:
    source_ref: string
    trace_id: string
  # trace-only。来源。
```

### 16.4 EvidenceLink

```yaml
evidence_link:
  link_id: string
  # state-persisted。关系 ID。

  claim_id: string
  # state-persisted。目标 Claim。

  evidence_id: string
  # state-persisted。证据 ID。

  relation: enum
  # state-persisted。supports, refutes, weak_supports, context_only, contradicts。

  strength: number
  # state-persisted。0-1。

  created_by: string
  # trace-only。创建该绑定的 Agent 或 Service。

  validation_status: enum
  # state-persisted。pending, valid, invalid, needs_review。

  trace_ref: string
  # trace-only。绑定过程。
```

### 16.5 CEARuntimeResult

```yaml
cea_runtime_result:
  module_name: "claim_evidence_assumption_store"
  request_id: string
  meeting_id: string
  stage_id: string
  trigger: string

  runtime_decision: enum
  # runtime-only。allow_continue, repair_required, degraded_continue, block_stage_completion, block_state_patch。

  controller_instruction:
    action: string
    reason: string
    target_refs: string[]
  # runtime-only。Controller 用来调度下一步。

  normalized_object_refs:
    claim_refs: string[]
    evidence_refs: string[]
    assumption_refs: string[]
  # state-persisted refs。新创建或更新对象引用。

  state_patch_proposals: string[]
  # runtime-only refs。交给 State Patch Pipeline。

  quality_gate_requests: string[]
  # runtime-only refs。交给 Quality Gate Arbiter。

  memory_commit_requests: string[]
  # runtime-only refs。交给 Memory Commit Pipeline。

  emitted_event_requests: string[]
  # runtime-only refs。交给 Event Service。

  trace_id: string
  # trace-only。审计链路。
```

---

## 17. API / Interface 设计

| API                                     | 输入                                            | 输出                                      | 调用方                                        | 失败处理                                      |
| --------------------------------------- | --------------------------------------------- | --------------------------------------- | ------------------------------------------ | ----------------------------------------- |
| `initialize_cea_namespace(...)`         | meeting_id, meeting_type, policy_refs         | cea_namespace_ref                       | Controller / Runtime Manifest Compiler     | 缺 policy 用 default，严重缺 meeting_id 则 block |
| `compile_cea_stage_contract(...)`       | stage_template, meeting_type_policy           | cea_stage_contract                      | Runtime Manifest Compiler                  | 缺失字段则返回 contract_invalid                  |
| `extract_claims_from_output(...)`       | normalized_agent_output, context_view_ref     | claim_candidates, assumption_candidates | Agent Output Normalizer / Controller       | 抽取失败则 raw_ref_only + degraded             |
| `register_claim_cards(...)`             | claim_candidates, permission_snapshot         | claim_refs, state_patch_proposal        | Controller / Stage Runtime                 | 权限失败 skip 或 block                         |
| `bind_evidence_to_claims(...)`          | claim_refs, evidence_candidates, source_refs  | evidence_links, coverage_report         | Evidence Binder Service / CEA Runtime      | 证据无效则标记 unsupported                       |
| `register_assumptions(...)`             | assumption_candidates, impact_policy          | assumption_refs, open_assumption_report | Controller / Output Normalizer             | 高影响假设触发 Gate                              |
| `validate_action_evidence(...)`         | action_proposal, linked_claim_refs            | validation_result                       | Action Pipeline                            | 无证据则 block / require_review               |
| `validate_state_patch_evidence(...)`    | state_patch_proposal, claim_index             | patch_validation_result                 | State Patch Pipeline                       | 关键 Patch 无证据则 block                       |
| `build_cea_context_slice(...)`          | agent_id, stage_id, budget, visibility_policy | cea_context_slice                       | Context Manager / Agent Invocation Gateway | 超预算压缩，越权隐藏                                |
| `evaluate_stage_evidence_coverage(...)` | stage_id, required_claims, evidence_policy    | coverage_report, gate_request           | Stage Runtime / Quality Gate Arbiter       | 不达标则 repair/degrade/block                 |
| `detect_claim_conflicts(...)`           | new_claim_refs, existing_claim_index          | conflict_groups                         | CEA Runtime / Quality Gate                 | 冲突高风险则 insert conflict stage              |
| `prepare_output_citation_bundle(...)`   | output_draft, claim_refs                      | citation_bundle, output_patch           | Output Generator                           | 缺引用则 repair_required                      |
| `prepare_memory_commit_candidates(...)` | claim_statuses, assumption_statuses           | memory_commit_request                   | Memory Commit Pipeline                     | 失败不阻断主流程，标记 memory_degraded               |
| `audit_cea_trace(...)`                  | trace_context, replay_mode                    | audit_result                            | Trace Replay Audit                         | trace 缺失则 audit_degraded                  |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                | 特殊规则                                                 | 输出影响              |
| ------ | ------------------------------------- | ---------------------------------------------------- | ----------------- |
| 创意推进   | 区分创意 Claim、假设前提、用户约束证据                | 发散阶段允许弱证据；收敛阶段要求候选依据                                 | 输出创意时标注依据、假设和风险   |
| 方案评审   | 为评分、优缺点、风险结论绑定证据                      | 每个评分 Claim 必须有 criteria + evidence                   | 评审报告可追踪、可解释       |
| 红队挑战会议 | 记录攻击 Claim、风险证据、未验证威胁假设               | 高风险 unsupported claim 允许保留但必须标注                      | 输出风险矩阵和证据链        |
| 剧情推演   | 管理世界状态 Claim、因果 Claim、角色动机 Assumption | 不能把推测剧情当已发生事实写入 World State                          | 输出剧情推进时区分事实、推测、伏笔 |
| 决策会议   | 决策 Claim、权衡依据、关键假设入库                  | Final Decision 必须引用 evidence 和 unresolved assumption | 决策结论带证据、假设、反对意见   |
| 历史人物扮演 | 管理历史事实、角色认知证据、后世信息隔离                  | 后世证据不能进入历史角色 Context                                 | 输出中区分历史事实与演绎假设    |
| 沙盒推演   | 将状态变化 Claim 与行动证据绑定                   | State Patch 必须引用 Action + Evidence + Rule            | 防止沙盒状态被任意改写       |
| 头脑风暴   | 记录 idea claim、灵感来源、假设                 | 发散阶段不强制证据，但最终筛选要证据/标准                                | 输出保留创意依据和筛选理由     |
| 小说人物模拟 | 管理章节证据、人物认知 Claim、动机 Assumption       | 角色不能知道未读章节或他人私密认知                                    | 输出符合章节版本与认知边界     |
| 宣发方案评价 | 管理品牌风险 Claim、市场判断证据、传播假设              | 高风险 Claim 即使证据不足也需显式标注                               | 输出风险、假设、No-Go 依据  |

最依赖该模块的会议类型：

```text
决策会议
方案评审
红队挑战会议
宣发方案评价
小说人物模拟
历史人物扮演
沙盒推演
```

原因是这些会议类型对证据、认知边界、状态一致性和审计要求最高。

---

## 19. 运行示例

### 19.1 正常路径：决策会议中评估方案 A

```text
输入
→ 当前 Stage
→ 触发该模块的原因
→ 模块处理过程
→ 输出对象
→ 对 Controller 的影响
→ 对 State / Memory / Trace 的影响
→ 最终结果
```

#### 输入

```yaml
agent_output:
  agent_id: "agent_finance_expert"
  content: "方案 A 的成本更低，因为预算估算为 80 万，低于方案 B 的 120 万。假设供应商报价三个月内不变。"
```

#### 当前 Stage

```text
Stage: option_evaluation
目标：评估候选方案成本、风险、可行性
证据策略：所有评分 Claim 必须有 evidence
```

#### 触发原因

```text
agent.output.generated
```

#### 模块处理过程

1. 抽取 Claim：

```text
claim_001: 方案 A 成本更低
claim_002: 方案 A 预算估算为 80 万
claim_003: 方案 B 预算估算为 120 万
```

2. 抽取 Evidence：

```text
evidence_001: 预算表 artifact_ref
```

3. 抽取 Assumption：

```text
assumption_001: 供应商报价三个月内不变
```

4. 绑定证据：

```text
claim_002 supports evidence_001
claim_003 supports evidence_001
claim_001 derives_from claim_002 + claim_003
```

5. 状态判定：

```text
claim_001: supported
assumption_001: open, medium impact
```

#### 输出对象

```yaml
cea_runtime_result:
  runtime_decision: "allow_with_annotation"
  claim_refs:
    - "claim_001"
    - "claim_002"
    - "claim_003"
  evidence_refs:
    - "evidence_001"
  assumption_refs:
    - "assumption_001"
  state_patch_proposals:
    - "patch_cea_claim_index_update"
  quality_gate_requests: []
  context_refresh_request:
    required: true
```

#### 对 Controller 的影响

```text
Controller 允许 Stage 继续。
如果后续进入 Final Decision，assumption_001 必须展示或被解决。
```

#### 对 State / Memory / Trace 的影响

```text
Stage State 写入 claim refs、evidence coverage。
Memory 暂不提交，等 Stage 完成。
Trace 记录证据绑定链。
```

#### 最终结果

Stage Output 中出现：

```text
方案 A 在成本维度优于方案 B。
依据：预算估算 A=80 万，B=120 万。
开放假设：供应商报价三个月内不变。
```

---

### 19.2 异常 / 冲突 / 降级路径：小说人物模拟中角色使用未来信息

#### 输入

```yaml
agent_output:
  agent_id: "character_agent_liubei"
  chapter_scope: "chapter_012"
  content: "我知道曹操将在赤壁失败，所以现在可以提前布局。"
```

#### 当前 Stage

```text
Stage: character_dialogue_generation
会议类型：小说人物模拟
Context 边界：角色只能知道 chapter_012 之前其可见信息
```

#### 触发原因

```text
agent.output.generated
```

#### 模块处理过程

1. 抽取 Claim：

```text
claim_101: 曹操将在赤壁失败
claim_102: 刘备知道曹操将在赤壁失败
```

2. 查 Evidence：

```text
claim_101 的证据来自 chapter_020 之后
claim_102 没有 chapter_012 内角色可见证据
```

3. 权限检查：

```text
角色 Agent 在 chapter_012 不可见 chapter_020 证据
```

4. 判定：

```text
visibility_violation: true
assumption_leakage: true
claim_status: rejected_for_context
```

#### 输出对象

```yaml
cea_runtime_result:
  runtime_decision: "repair_required"
  controller_instruction:
    action: "rerun_agent_with_restricted_context"
    reason: "future_information_used_by_character_agent"
  event_requests:
    - event_type: "cea.visibility_violation.detected"
      target_ref: "claim_101"
  state_patch_proposals:
    - patch_type: "cea.claim.mark_rejected_for_context"
  quality_gate_requests:
    - "cognitive_boundary_gate"
  trace_record_ref: "trace.cea.future_info.violation"
```

#### 对 Controller 的影响

```text
Controller 阻止该输出进入 Message 可见流。
Controller 调用 Agent Invocation Gateway 重新生成 Context View。
Controller 重新调用角色 Agent。
```

#### 对 State / Memory / Trace 的影响

```text
不写入 Character State。
不进入长期 Memory。
Trace 记录未来信息越界。
Stage 标记一次 repair。
```

#### 最终结果

系统重新生成角色发言：

```text
“曹操兵势强盛，若我等不早作筹谋，恐怕难以立足。”
```

并在内部 Trace 中保留：

```text
一次 future evidence visibility violation 已修复。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. ClaimCard / EvidenceCard / AssumptionCard 三类对象。
2. Claim 从 Agent Output / Stage Output 中抽取。
3. Evidence 引用绑定，不要求复杂强度计算。
4. Assumption 显式登记。
5. unsupported_claim 标记。
6. unresolved_assumption 标记。
7. Stage Output 前 evidence coverage 检查。
8. State Patch 前检查是否有 claim_ref。
9. Final Output 引用 claim/evidence/assumption refs。
10. Trace 记录 CEA 对象创建和状态变化。
```

### 20.2 MVP 可以不做

```text
1. 自动外部事实查证。
2. 复杂自然语言蕴含推理。
3. 多 Evidence 加权评分。
4. 完整 Claim Dependency Graph。
5. 自动冲突裁决。
6. 复杂可视化 Debug。
7. 跨 Meeting 的全局 Claim 去重。
8. 多分支 Timeline 的证据隔离。
9. 并发事务优化。
10. 高级引用格式生成。
```

### 20.3 MVP 数据结构

```yaml
mvp_claim:
  claim_id: string
  meeting_id: string
  stage_id: string
  source_ref: string
  content: string
  claim_type: string
  status: "proposed | supported | unsupported | rejected"
  evidence_refs: string[]
  assumption_refs: string[]
  visibility: "private | stage | meeting | public"

mvp_evidence:
  evidence_id: string
  source_ref: string
  summary: string
  visibility: string

mvp_assumption:
  assumption_id: string
  statement: string
  status: "open | resolved | rejected"
  impact_level: "low | medium | high"

mvp_cea_result:
  runtime_decision: string
  claim_refs: string[]
  evidence_refs: string[]
  assumption_refs: string[]
  state_patch_proposals: string[]
  trace_id: string
```

### 20.4 MVP Runtime 流程

```text
Agent Output
→ Agent Output Normalizer
→ CEA extract_claims_from_output
→ register Claim/Evidence/Assumption
→ mark unsupported/open assumptions
→ generate State Patch Proposal
→ State Patch Pipeline
→ Stage Output 前检查 evidence coverage
→ Final Output 附加引用与假设说明
```

### 20.5 MVP 验收标准

| 验收项              | 标准                                               |
| ---------------- | ------------------------------------------------ |
| Claim 可追踪        | 任意 Stage Output 的核心结论都能找到 claim_id。              |
| Evidence 可绑定     | 评价/决策类 Claim 至少能绑定 evidence_ref 或标记 unsupported。 |
| Assumption 不污染   | 假设不会被直接写入正式 State，必须保持 open/resolved 状态。         |
| State Patch 受控   | 业务 State Patch 必须引用 Claim，否则被拒绝或降级。              |
| Final Output 可解释 | 最终输出能列出关键 Claim、证据、开放假设。                         |
| Trace 可回放        | 能复现 Claim 创建、证据绑定、状态变化过程。                        |
| Context 不越界      | Agent 只能看到符合 visibility 的 CEA 对象。                |
| 支持三类会议           | 至少支持方案评审、决策会议、小说人物模拟。                            |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                 |
| --------------- | ------------------------------------------------------------------ |
| 并发              | 支持多 Agent 同时创建 Claim，使用 version、transaction_id、conflict group。     |
| 分支 Timeline     | 沙盒推演、剧情推演中不同分支拥有独立 CEA namespace。                                  |
| 多候选方案           | 支持 candidate_id 下的 Claim/Evidence/Assumption 聚合。                   |
| 回滚              | Claim 被废弃时联动撤销依赖它的 State Patch。                                    |
| 权限系统            | 更细粒度区分 read_claim、read_evidence、promote_claim、expose_evidence。     |
| 可视化调试           | 展示 Claim Graph、Evidence Coverage、Open Assumptions、Conflict Groups。 |
| Replay          | 按 Trace 重放 Claim 状态机和 Gate 决策。                                     |
| 审计              | 检查 Final Output 是否存在 unsupported claim 或 assumption leakage。       |
| 质量门禁            | 支持更多 Gate，例如 source reliability、evidence diversity、claim novelty。  |
| Memory Commit   | 支持长期 Claim 库、跨会议复用、source reliability 学习。                          |
| Trace 压缩        | 对低价值中间 Claim 做摘要化 trace。                                           |
| Artifact 管理     | 与 Artifact Store 深度集成，支持 source span 和引用渲染。                        |
| Runtime Patch   | 根据 Claim 状态变化动态修改 Stage Contract 或 Output Contract。                |
| Impact Analysis | 当 Evidence 被撤销时，找出受影响的 Claim、State、Output、Memory。                  |

---

## 22. 工程落地建议

### 22.1 工程定位

推荐定位：

```text
Runtime Component + Store + Policy Service + Protocol Layer
```

不推荐设计成单独 Agent。

可选 Service Agent：

```text
Claim Extractor Service Agent
Evidence Binder Service Agent
Assumption Classifier Service Agent
Conflict Resolver Service Agent
```

这些是执行器，不是 CEA Store 本体。

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务。
作为 Runtime 内部模块即可。
```

完整版：

```text
可以拆成独立服务，尤其当 Claim Graph、Audit、跨会议 Memory 变大时。
```

### 22.3 是否需要持久化

需要，分层持久化：

| 内容                               | 位置             |
| -------------------------------- | -------------- |
| Claim / Evidence / Assumption 索引 | State Store    |
| 大型证据原文 / 文件                      | Artifact Store |
| 长期 accepted Claim                | Memory System  |
| Trace / Audit                    | Trace Store    |
| Policy / Contract                | Template Store |
| Context Slice                    | Runtime Cache  |

### 22.4 是否需要缓存

需要：

```text
当前 Stage Claim Index
当前 Turn 新增 Claim
Agent 可见 Evidence Slice
Evidence Coverage Report
Conflict Group Cache
```

### 22.5 是否需要事件驱动

需要，至少支持：

```text
agent.output.generated
message.created
claim.created
evidence.bound
assumption.opened
stage.output.generated
state_patch.proposed
quality_gate.failed
final_output.requested
```

### 22.6 是否需要事务

需要。

尤其是：

```text
Claim 状态更新
Evidence Link 创建
State Patch 证据绑定
Assumption resolved
Conflict group 更新
```

### 22.7 是否需要异步执行

MVP：

```text
同步执行。
```

完整版：

```text
抽取、冲突检测、coverage report 可以异步；
但 State Patch 提交前和 Final Output 前必须同步 Gate。
```

### 22.8 是否需要测试桩

必须需要：

```text
FakeClaimExtractor
FakeEvidenceBinder
FakePermissionRuntime
FakeStatePatchPipeline
FakeMemoryCommitter
FakeTraceRecorder
```

### 22.9 是否需要可视化 Debug

完整版需要。

推荐 Debug 面板：

```text
Stage Claim Map
Evidence Coverage
Open Assumptions
Unsupported Claims
Claim Conflicts
Visibility Violations
State Patch Evidence Binding
Final Output Citation Bundle
```

### 22.10 推荐工程结构

```text
/modules/claim-evidence-assumption-store/
  index.ts
  types.ts
  runtime.ts
  store.ts
  extractor.ts
  evidence-binder.ts
  assumption-classifier.ts
  conflict-detector.ts
  policy.ts
  visibility.ts
  gates.ts
  patch-builder.ts
  memory.ts
  trace.ts
  audit.ts
  adapters/
    message-adapter.ts
    event-adapter.ts
    action-adapter.ts
    state-patch-adapter.ts
    context-adapter.ts
    artifact-adapter.ts
  tests/
    extract-claims.test.ts
    bind-evidence.test.ts
    assumption-leakage.test.ts
    state-patch-evidence.test.ts
    context-visibility.test.ts
    final-output-citation.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                    |
| ----------------------------------------- | ---: | ------------------------------------------------------------------------------------- |
| Stage-driven                              |    是 | CEA Store 在 Stage 启动、执行、完成前被调用，服务于 Stage Contract。                                    |
| Controller 轻量调度                           |    是 | Controller 只调用并解释结果，不内置证据、假设、冲突规则。                                                    |
| Service / Participant 分离                  |    是 | CEA Store 不是 Participant Agent；可调用 Service Agent 执行抽取和绑定。                             |
| Agent Output 不直写 State                    |    是 | Agent 输出只生成 Claim/Evidence/Assumption 候选，State 修改必须走 Patch Pipeline。                  |
| Message / Event / Action / State Patch 分层 |    是 | CEA Store 分别处理 Message annotation、Event request、Action validation、Patch validation。   |
| Context 动态刷新且不污染                          |    是 | 通过 CEA Context Slice、visibility、budget 防止认知和证据越界。                                     |
| Permission / Capability 受控                |    是 | create/read/bind/promote/commit/expose 都需要权限检查。                                       |
| Quality Gate 过程化                          |    是 | 支撑 evidence coverage、unsupported claim、assumption leakage、visibility boundary 等 Gate。 |
| Trace / Replay 可用                         |    是 | 记录抽取、绑定、状态变化、Gate、Patch、Memory、Output 引用全过程。                                          |
| Memory Commit 受控                          |    是 | 只有 accepted 或高价值 unresolved assumption 才进入 Memory。                                    |
| 可降级、可中断、可回滚                               |    是 | 支持 degraded_continue、block_patch、rollback_request、human_review。                       |
| 可工程落地                                     |    是 | 提供数据结构、API、状态影响、MVP、工程目录和测试桩。                                                         |

---

# 最终总结

```text
360_Claim Evidence Assumption Store 的本质是：
把 Multi-Agent Meeting Runtime 中所有“结论、证据、假设”从自然语言输出中剥离出来，变成可验证、可追踪、可裁剪、可审计、可参与状态事务的 Runtime Object。

它最重要的价值不是“保存证据”，而是防止：
1. Claim 无证据进入 Final Output；
2. Assumption 被当作事实写入 State；
3. Agent 使用不可见信息污染 Context；
4. Controller 被迫承担复杂质量判断；
5. Replay 时无法解释为什么得出某个结论。

MVP 应先实现：
ClaimCard、EvidenceCard、AssumptionCard、基础绑定、unsupported/open 标记、State Patch 前校验、Final Output 引用、Trace 记录。

完整版应扩展为：
Claim Graph + Evidence Coverage + Assumption Lifecycle + Conflict Group + Visibility Boundary + Memory Commit + Replay Audit + Impact Analysis。
```
