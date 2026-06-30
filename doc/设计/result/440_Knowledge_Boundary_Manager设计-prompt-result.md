我参考了你附件中已经确定的系统边界：核心原则模块本质上是把原则转为可执行 Policy / Rule / Contract / Gate 的运行时模块；Controller 是调度执行者，不应硬编码所有规则；模块不直接写 State，只生成 `state_patch_proposal` 并交给 State Management Agent；相关事件、违规、降级、Gate 结果需要进入 Trace / Audit。  

# 440_Knowledge Boundary Manager 设计

## 1. 模块一句话定义

`Knowledge Boundary Manager` 是 Multi-Agent Meeting Runtime 中负责“编译、注入、校验、审计 Agent 可见知识、可用知识、可声明知识、可推理知识边界”的系统级 Policy Runtime，用来防止 Agent 在 Stage / Turn / Context / Memory / Output 链路中发生认知越界、证据越界、历史越界、权限越界和 State 污染。

更准确的命名可以是：

```text
Knowledge & Cognitive Boundary Manager
```

但为了保持模块编号和命名一致，本文仍使用：

```text
Knowledge Boundary Manager，简称 KBM
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 具体问题                                                     | Runtime 后果                                                    |
| ----------------------------- | -------------------------------------------------------- | ------------------------------------------------------------- |
| 流程控制问题                        | Agent 在某个 Stage 使用了该 Stage 不允许使用的历史信息、未来信息、外部知识或其他分支信息   | Stage 目标被污染，Stage Output 失真，Controller 无法判断是否继续               |
| Agent 输出不可控问题                 | Agent 自称知道自己 Context View 里没有的信息，或者把推测当事实                | Message / Claim 不可信，后续 Agent 被错误引导                            |
| State 污染问题                    | 未经验证的“知识声明”被写入 State 或 Memory                            | Meeting State、Stage State、Memory State 被污染，Replay 无法复现        |
| Message / Event / Action 混乱问题 | Agent 的自然语言输出中混合事实、假设、推断、角色认知、系统知识，但没有分层                 | Message-to-Event、Event-to-Action、Action-to-State Patch 无法安全执行 |
| Context 污染问题                  | Context Manager 为 Agent 注入了不该看的信息，例如其他角色私有记忆、未来剧情、隐藏评审标准 | 角色模拟失真，红队测试失效，决策会议产生偏差                                        |
| Trace / Replay 不可用问题          | 不知道某个结论来自哪里、谁能看到、当时是否允许使用                                | Replay Audit 无法判断历史输出是否合规                                     |
| 质量门禁缺失问题                      | Quality Gate 只检查内容质量，不检查知识边界                             | 高质量但越界的输出被错误通过                                                |
| 工程扩展困难问题                      | 每个会议类型都自行处理“谁知道什么”                                       | 历史人物、小说角色、沙盒推演、红队会议无法共享一套边界机制                                 |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | KBM 的解决方式                                                                       |
| ---------------------- | ------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 把 Agent 输出拆成 `claim / evidence / assumption / inference / boundary_status`      |
| Agent 自主性 vs 系统可控性     | Agent 可以自由生成内容，但是否可进入 Message / Event / Action / State 由 KBM 校验                 |
| 上下文充分性 vs 认知隔离         | 在 Context Refresh 阶段生成经过权限、可见性、时间线、角色认知裁剪的 `Knowledge Boundary Contract`        |
| 流程灵活性 vs 状态一致性         | 不阻止 Agent 思考，但阻止越界知识进入 State / Memory / Output                                  |
| 并发执行 vs 事务安全           | 为每个 Turn / Agent Invocation 绑定边界快照，避免并发分支互相污染                                   |
| 质量判断 vs Controller 轻量化 | Controller 只调用 KBM，KBM 返回 `allow / block / repair / degrade / human_review`     |
| 历史真实知识 vs 角色主观认知       | 区分 `world_truth`、`agent_belief`、`agent_known`、`agent_unknown`、`agent_misbelief` |
| 外部知识可用性 vs 证据约束        | 每条高影响 Claim 必须绑定 Evidence 或 Assumption 状态                                       |

---

## 3. 模块在系统中的位置

KBM 不是普通 Agent，也不是 Knowledge Base。它是一个横跨多个层级的 Runtime Policy Component。

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                           |
| ------------------------- | ---: | -------------------------------------------- |
| Runtime Kernel 层          |    是 | 需要在运行时主循环中被稳定调用                              |
| Controller 层              | 间接属于 | Controller 调用它，但不内置其规则                       |
| Protocol 层                |    是 | 约束 Agent Output、Message、Claim、Evidence 的协议边界 |
| Message / Event 层         |    是 | 读取 Message，发布 Boundary Event                 |
| Agent Invocation 层        |    是 | Agent 调用前生成边界约束包                             |
| State Management 层        |    是 | 生成 State Patch Proposal，但不直接 Commit          |
| Context Management 层      |  强相关 | 参与 Context View 裁剪和污染检查                      |
| Memory 层                  |  强相关 | 控制 Memory 可读、可写、可引用范围                        |
| Quality Gate 层            |    是 | 提供知识边界 Gate                                  |
| Trace / Audit 层           |    是 | 记录边界快照、违规、降级、决策原因                            |
| Permission / Capability 层 |  强相关 | 依赖权限判断，并生成可见性约束                              |
| Artifact / Object Store 层 | 间接相关 | 引用 Evidence Artifact，不负责存储 Artifact          |

### 3.2 与系统对象关系

| 对象                               | 关系                                                                |
| -------------------------------- | ----------------------------------------------------------------- |
| Meeting Controller               | Controller 在关键节点调用 KBM；KBM 返回运行指令，不直接调度流程                         |
| Runtime Kernel                   | Kernel 将 KBM 注册为 Runtime Policy Hook，确保主循环不可绕过                    |
| Stage Runtime                    | Stage 启动前、完成前调用 KBM 校验 Stage 知识边界                                 |
| Turn Runtime                     | Turn Mode 下为每轮生成 Turn Boundary Snapshot，防止轮次间污染                   |
| Agent Invocation Gateway         | Gateway 在 Agent 调用前请求 KBM 生成 `agent_boundary_package`             |
| Agent Output Normalizer          | Normalizer 先结构化 Agent 输出，KBM 再校验 Claim / Evidence / Assumption 边界 |
| Message System                   | KBM 读取 Message，标记 Message 的知识边界状态，可生成系统边界提示 Message               |
| Event Service                    | KBM 发布 `knowledge_boundary.*` 事件，由 Event Service 入队处理             |
| Action Pipeline                  | KBM 校验 Action 是否基于允许知识产生，决定是否可进入 State Patch Pipeline             |
| State Management Agent           | KBM 只提交 Patch Proposal，由 State Management Agent 校验、事务、Commit      |
| Memory System                    | KBM 指定可读 Memory Scope、可写 Memory Scope、禁止引用 Memory                 |
| Context Manager                  | KBM 与 Context Manager 协作生成安全 Context View                         |
| Quality Gate Arbiter             | KBM 向 Arbiter 请求 `knowledge_boundary_gate`，并解释 Gate 结果            |
| Trace Replay Audit               | KBM 输出边界快照、违规记录、决策理由，供 Replay / Audit 使用                          |
| Permission Runtime               | KBM 依赖 Permission Runtime 判断 Agent / Service / Runtime 权限         |
| Artifact Store / Object Registry | KBM 引用 Evidence Artifact ID，不直接管理 Artifact 存储                     |

---

## 4. 模块核心职责

| 职责                          | 说明                                                                 | 输入                                                               | 输出                                      | 触发时机                          | 下游影响                                           |
| --------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------- | --------------------------------------- | ----------------------------- | ---------------------------------------------- |
| 编译知识边界 Contract             | 根据 Meeting Type、Stage Template、Agent Profile、Permission 编译当前可用知识边界 | meeting_type, stage_template, agent_profile, permission_snapshot | `knowledge_boundary_contract`           | Meeting 创建、Stage 启动、Agent 调用前 | 影响 Context View、Agent Prompt、Quality Gate      |
| 校验 Context View             | 检查即将注入 Agent 的 Context 是否包含越界内容                                    | current_context_view, boundary_contract                          | `context_boundary_check_result`         | Agent 调用前                     | 决定 allow / repair_context / block_invocation   |
| 生成 Agent Boundary Package   | 把知识边界转成 Agent 可执行的输入约束                                             | boundary_contract, stage_goal, invocation_reason                 | `agent_boundary_package`                | Agent Invocation Gateway 调用前  | 影响 Agent 输入和系统提示                               |
| 校验 Agent Claim              | 检查 Agent 输出中的事实、推断、假设是否超出其可知范围                                     | normalized_agent_output, context_snapshot, memory_snapshot       | `claim_boundary_check_result`           | Agent 输出后                     | 决定 Message 是否可进入 Event                         |
| 标记 Evidence / Assumption 状态 | 对 Agent 输出中的声明绑定证据、假设或不确定性                                         | claim_list, evidence_refs, source_policy                         | `claim_evidence_boundary_map`           | Normalizer 后、Message 生成前      | 影响 Stage Output、Final Output                   |
| 防止历史 / 时间线越界                | 检查是否引用未来信息、未发生事件、其他 Timeline / Branch 信息                           | timeline_state, branch_id, claim_time_ref                        | `temporal_boundary_decision`            | Agent 输出后、State Patch 前       | 影响剧情推演、历史扮演、沙盒推演                               |
| 防止角色认知越界                    | 检查角色 Agent 是否知道了其角色不该知道的信息                                         | agent_cognitive_state, private_memory_scope, claim_list          | `cognitive_boundary_decision`           | Agent 输出后                     | 影响角色模拟可信度                                      |
| 发布边界违规 Event                | 将越界、污染、证据缺失转为 Runtime Event                                        | violation_record                                                 | `knowledge_boundary.violation.detected` | 任意边界检查失败时                     | Event Service 可触发 repair / degrade / interrupt |
| 生成 Repair / Degrade 指令      | 对越界输出返回修复、降级、跳过或阻断建议                                               | violation_type, stage_policy, severity                           | `controller_instruction`                | Gate 失败或违规时                   | Controller 决定重跑、跳过、降级、人工审查                     |
| 生成 State Patch Proposal     | 只在需要记录边界状态、违规状态、降级标记时生成 Patch Proposal                             | boundary_decision, violation_record                              | `state_patch_proposal`                  | 检查结束后                         | State Management Agent 执行事务写入                  |
| 约束 Memory Commit            | 判断哪些知识可写入 Memory，哪些只能进 Trace                                       | stage_output, claim_map, boundary_result                         | `memory_commit_request`                 | Stage 完成、Final Output 前       | 防止长期 Memory 被污染                                |
| 支持 Replay Audit             | 保存边界快照、输入输出引用、决策原因                                                 | trace_context, boundary_contract, decisions                      | `boundary_trace_record`                 | 每次调用后                         | 支持复现和审计                                        |

---

## 5. 模块不负责什么

| 不负责项              | 应由谁负责                                               | 边界说明                             |
| ----------------- | --------------------------------------------------- | -------------------------------- |
| 不负责主持会议流程         | Meeting Controller                                  | KBM 只返回指令，不推进 Stage              |
| 不负责选择下一个 Agent    | Agent Invocation Scheduler                          | KBM 只影响某个 Agent 是否可被安全调用         |
| 不负责生成最终报告         | Output Generator                                    | KBM 只提供知识边界状态、证据要求、降级说明          |
| 不负责直接修改 State     | State Management Agent / State Transaction Pipeline | KBM 只能生成 Patch Proposal          |
| 不负责长期 Memory 检索实现 | Memory System                                       | KBM 只声明可读 / 可写 Memory Scope      |
| 不负责权限源定义          | Permission Runtime                                  | KBM 读取权限快照，不维护权限系统               |
| 不负责事实真伪的完整外部验证    | Evidence Checker / External Tool / Human Review     | KBM 判断“是否允许声明”和“是否有证据”，不保证世界真实   |
| 不负责业务知识库建设        | Knowledge Base / Artifact Store                     | KBM 不存储正史、小说文本、品牌资料、竞品信息         |
| 不负责评价内容好坏         | Quality Gate Arbiter / Supervisor Agent             | KBM 只检查知识边界，不替代质量判断              |
| 不负责自动修正文案         | Repair Agent / Output Generator                     | KBM 可发 Repair Request，但不自己创作修复文本 |

MVP 阶段也不负责：

```text
复杂跨分支因果推理
多版本知识图谱
自动事实核验
深度语义蕴含判断
大规模可视化审计
跨会议知识边界继承
```

---

## 6. 核心概念与数据对象

| 概念                          | 定义                                                           | 作用                          | 生命周期                      |    是否入 State |   是否入 Memory | 是否进入 Trace | 是否用户可见 |
| --------------------------- | ------------------------------------------------------------ | --------------------------- | ------------------------- | -----------: | -----------: | ---------: | -----: |
| Knowledge Boundary Policy   | 会议类型或 Stage 定义的知识边界规则                                        | 决定哪些知识可见、可用、可声明             | Template 级长期存在            |     是，作为配置引用 |      可作为模板记忆 |          是 |   部分可见 |
| Knowledge Boundary Contract | Policy 在某次 Meeting / Stage / Agent 调用下编译出的运行时合约              | 运行时执行依据                     | Invocation / Stage 生命周期   |        是，存引用 |            否 |          是 |      否 |
| Knowledge Scope             | 当前允许使用的知识范围                                                  | 限制 Context / Claim / Memory | Stage / Turn 生命周期         |            是 |            否 |          是 |      否 |
| Cognitive Scope             | 某个 Agent 主观上知道、相信、怀疑、误解、未知的范围                                | 防止角色认知越界                    | Agent / Stage 生命周期        |            是 |      可进入角色记忆 |          是 |   部分可见 |
| Temporal Boundary           | 时间线边界，例如不能知道未来章节、未来事件、其他分支结论                                 | 防止历史越界                      | Stage / Timeline 生命周期     |            是 |        可记录摘要 |          是 |  视会议类型 |
| Source Boundary             | 允许引用的来源边界，例如只允许用户材料、只允许当前章节、只允许公开资料                          | 防止外部知识污染                    | Stage 生命周期                |            是 |            否 |          是 |   可见摘要 |
| Evidence Requirement        | Claim 需要满足的证据要求                                              | 支持 Claim 校验和输出可信度           | Stage / Output 生命周期       |            是 | 可写入结论 Memory |          是 |      是 |
| Claim Boundary Map          | 每条 Claim 对应的允许性、证据、假设、越界状态                                   | 结构化输出和审计                    | Message / Output 生命周期     |        是，存引用 |       重要结论可写 |          是 |   部分可见 |
| Boundary Violation          | 一次知识边界违规记录                                                   | 触发 Event、Repair、Degrade     | Runtime 事件生命周期            |       是，严重违规 |       严重摘要可写 |          是 |   视严重性 |
| Boundary Decision           | KBM 对某次检查的决策：allow / block / repair / degrade / human_review | Controller 解释依据             | 单次调用                      |        是，存摘要 |            否 |          是 |      否 |
| Context Boundary View       | 已裁剪并标注边界的 Context View                                       | Agent Invocation 输入         | 单次 Agent 调用               |         可存引用 |            否 |          是 |      否 |
| Memory Boundary Rule        | 指定哪些 Memory 可读 / 可写 / 禁止引用                                   | 防止 Memory 污染                | Meeting / Stage 生命周期      |            是 |       是，作为配置 |          是 |      否 |
| Boundary Trace Snapshot     | 调用 KBM 时的输入、输出、权限、决策快照                                       | Replay / Audit              | 长期 Trace                  |            否 |            否 |          是 |      否 |
| Boundary User Summary       | 给用户看的越界 / 降级摘要                                               | 解释 partial / degraded       | Stage / Final Output 生命周期 | Output State |      可进入报告记忆 |          是 |      是 |

对象层级：

```text
Knowledge Boundary Policy
→ Knowledge Boundary Contract
  → Knowledge Scope
  → Cognitive Scope
  → Temporal Boundary
  → Source Boundary
  → Memory Boundary Rule
  → Evidence Requirement
→ Runtime Check Result
  → Claim Boundary Map
  → Boundary Violation
  → Boundary Decision
  → Controller Instruction
  → State Patch Proposal
  → Trace Record
```

---

## 7. 输入与输出设计

### 7.1 输入

KBM 接收的输入不是每次都全部存在，而是根据触发点选择。

| 输入                     | 说明                        | 常见触发点                       |
| ---------------------- | ------------------------- | --------------------------- |
| `meeting_id`           | 当前会议实例 ID                 | 所有调用                        |
| `meeting_type`         | 会议类型，用于加载默认边界 Policy      | Meeting 创建、Stage 启动         |
| `stage_id`             | 当前 Stage ID               | Stage / Agent / Output 检查   |
| `turn_id`              | Turn Mode 下当前轮次 ID        | Turn 开始、Turn 输出后            |
| `agent_id`             | 被调用或产生输出的 Agent           | Agent 调用前后                  |
| `invocation_reason`    | 为什么调用 Agent，例如发散、评审、反驳、总结 | Agent 调用前                   |
| `current_state`        | 当前 State Snapshot 引用      | 所有需要状态判断的检查                 |
| `current_context_view` | 即将注入 Agent 的上下文           | Agent 调用前                   |
| `latest_agent_output`  | Agent 原始输出                | Agent 输出后                   |
| `latest_message`       | 已规范化 Message              | Message 生成后                 |
| `latest_event`         | Event Service 中的事件        | Event 入队后                   |
| `action_proposal`      | 待进入 Action Pipeline 的操作意图 | Action 生成后                  |
| `state_patch_proposal` | 待提交 State Patch           | Patch 提交前                   |
| `permission_snapshot`  | Permission Runtime 的权限快照  | 所有边界检查                      |
| `memory_snapshot`      | 当前可用 Memory 引用            | Context / Claim / Commit 检查 |
| `trace_context`        | 当前 Trace 链路上下文            | 所有调用                        |
| `timeline_ref`         | 当前 Timeline / Branch 引用   | 剧情、历史、沙盒、分支会议               |
| `artifact_refs`        | 可引用 Evidence Artifact     | Evidence 检查                 |

### 7.2 输出

| 输出                        | 说明                                                        | 下游                      |
| ------------------------- | --------------------------------------------------------- | ----------------------- |
| `controller_instruction`  | 告诉 Controller 继续、阻断、修复、降级、人工审查                            | Meeting Controller      |
| `runtime_decision`        | 标准化决策：allow / block / repair / degrade / skip / interrupt | Runtime Kernel          |
| `normalized_object`       | 带边界标记的 Claim / Message / Output 对象                        | Message System / Output |
| `message`                 | 可选生成系统边界提示 Message                                        | Message System          |
| `event`                   | 边界检查事件、违规事件、降级事件                                          | Event Service           |
| `action_proposal`         | 请求修复、降级、人工审查、重新 Context Refresh                           | Action Pipeline         |
| `state_patch_proposal`    | 记录边界状态、违规、降级标记                                            | State Pipeline          |
| `context_refresh_request` | 请求 Context Manager 重建安全上下文                                | Context Manager         |
| `quality_gate_request`    | 请求 Quality Gate Arbiter 执行边界 Gate                         | Quality Gate Arbiter    |
| `memory_commit_request`   | 约束哪些内容可提交 Memory                                          | Memory Commit Pipeline  |
| `trace_record`            | 边界输入输出、决策、权限、失败原因                                         | Trace Replay Audit      |
| `audit_result`            | Replay / Debug 时的审计结果                                     | Trace Replay Audit      |
| `user_visible_summary`    | 给用户展示的 partial / degraded / boundary warning              | Output Generator        |

---

## 8. Runtime 执行流程

### 8.1 完整执行流程

#### Step 1：接收调用请求

调用方：

```text
Runtime Kernel / Meeting Controller / Agent Invocation Gateway / Event Service / State Pipeline
```

输入：

```text
meeting_id
stage_id
trigger_type
trace_context
state_ref
permission_snapshot
```

处理：

1. 校验 `meeting_id / stage_id / trigger_type`。
2. 确定调用场景：`pre_stage / pre_agent / post_agent_output / pre_patch / pre_output / replay_audit`。
3. 读取 Meeting Type 对应的 Boundary Policy。

输出：

```text
boundary_runtime_input
```

失败处理：

| 情况                     | 处理                              |
| ---------------------- | ------------------------------- |
| 缺少 meeting_id          | block                           |
| 缺少 stage_id            | 如果是 Meeting 级调用可继续，否则 degrade   |
| 缺少 permission_snapshot | block 或请求 Permission Runtime 刷新 |
| 缺少 trace_context       | 允许继续，但标记 trace_degraded         |

是否触发 Event：

```text
knowledge_boundary.check.started
```

---

#### Step 2：编译 Boundary Contract

输入：

```text
meeting_type
stage_template
agent_profile
permission_snapshot
timeline_ref
memory_policy
```

处理：

1. 加载会议类型默认规则。
2. 合并 Stage Template 规则。
3. 合并 Agent Role / Capability / Visibility 规则。
4. 合并当前 Timeline / Branch 规则。
5. 生成可执行 `KnowledgeBoundaryContract`。

输出：

```text
knowledge_boundary_contract
```

失败处理：

| 情况          | 处理                                      |
| ----------- | --------------------------------------- |
| Policy 缺失   | 使用 fallback policy，标记 degraded          |
| Stage 规则冲突  | 请求 Quality Gate Arbiter 或 Runtime Patch |
| Agent 无认知配置 | 使用最小可见性边界                               |

是否生成 State Patch：

```text
可生成 boundary_contract_ref patch，但不直接写入
```

---

#### Step 3：检查 Context View

输入：

```text
current_context_view
knowledge_boundary_contract
memory_snapshot
permission_snapshot
```

处理：

1. 检查是否包含不可见 Memory。
2. 检查是否包含未来信息。
3. 检查是否包含其他 Agent 私有认知。
4. 检查是否超出 Source Boundary。
5. 检查是否超出 Context Budget。
6. 若不合规，生成 `context_refresh_request`。

输出：

```text
context_boundary_check_result
```

Controller 影响：

| 结果             | Controller 行为                      |
| -------------- | ---------------------------------- |
| allow          | 继续调用 Agent                         |
| repair_context | 请求 Context Manager 重建 Context View |
| block          | 阻断 Agent Invocation                |
| degrade        | 使用安全最小 Context 调用                  |
| human_review   | 暂停或进入人工审查                          |

是否影响 Stage：

```text
可能暂停 Stage、降级 Stage、或阻断当前 Agent 调用
```

---

#### Step 4：注入 Agent Boundary Package

输入：

```text
contract
stage_goal
invocation_reason
agent_profile
```

处理：

生成 Agent 调用约束包：

```text
你只能使用以下信息范围
你不能知道以下信息
你必须把不确定内容标为 assumption
你引用事实必须给 evidence_ref
你不能泄露其他角色私有记忆
```

输出：

```text
agent_boundary_package
```

下游：

```text
Agent Invocation Gateway → Prompt Builder → Agent Runtime
```

---

#### Step 5：Agent 输出后边界检查

输入：

```text
latest_agent_output
normalized_agent_output
context_snapshot
memory_snapshot
boundary_contract
```

处理：

1. 从 Normalizer 输出中读取 `claim_list / assumption_list / evidence_refs`。
2. 检查每个 Claim 是否在 Knowledge Scope 内。
3. 检查角色是否有权知道该 Claim。
4. 检查是否引用未来信息或未授权 Memory。
5. 检查 Evidence 是否满足要求。
6. 生成 Claim Boundary Map。

输出：

```text
claim_boundary_check_result
boundary_decision
```

失败处理：

| 违规级别     | 处理                             |
| -------- | ------------------------------ |
| low      | 标记 assumption，允许继续             |
| medium   | repair 当前 Agent 输出             |
| high     | block Message-to-Event         |
| critical | interrupt Stage 或 human_review |

是否触发 Event：

```text
knowledge_boundary.claim.checked
knowledge_boundary.violation.detected
```

---

#### Step 6：Message / Event / Action 链路控制

输入：

```text
latest_message
latest_event
action_proposal
boundary_decision
```

处理：

1. 决定 Message 是否可路由。
2. 决定 Message 是否可转 Event。
3. 决定 Event 是否可转 Action。
4. 决定 Action 是否基于合法知识。
5. 非法 Action 不进入 State Patch Pipeline。

输出：

```text
message_boundary_annotation
event_boundary_annotation
action_boundary_decision
```

失败处理：

```text
drop / repair / degrade / block / interrupt
```

---

#### Step 7：State Patch 前校验

输入：

```text
state_patch_proposal
claim_boundary_map
permission_snapshot
state_version
```

处理：

1. 检查 Patch 是否包含未经允许的知识写入。
2. 检查 Patch 来源是否可追踪。
3. 检查 Patch 是否写入了错误 Memory / Agent State / Timeline State。
4. 生成 Patch Boundary Decision。

输出：

```text
state_patch_boundary_decision
```

Controller 影响：

```text
allow_commit / reject_patch / request_repair_patch / rollback_transaction
```

---

#### Step 8：Stage / Final Output 前检查

输入：

```text
stage_output
final_output_candidate
claim_boundary_map
evidence_requirement
```

处理：

1. 检查 Stage Output 是否包含越界结论。
2. 检查 Final Output 是否正确披露 partial / degraded / assumption。
3. 检查高影响决策是否有 Evidence。
4. 生成用户可见边界摘要。

输出：

```text
output_boundary_check_result
user_visible_summary
```

---

#### Step 9：Trace / Audit 记录

输入：

```text
all_boundary_inputs
all_boundary_outputs
decision_reason
permission_snapshot
```

处理：

1. 保存输入引用。
2. 保存输出引用。
3. 保存边界 Contract Hash。
4. 保存决策原因。
5. 保存失败和降级原因。
6. 保存是否影响 Controller。

输出：

```text
boundary_trace_record
```

---

### 8.2 同步、异步与并发

| 调用点              | 执行方式 | 原因                         |
| ---------------- | ---- | -------------------------- |
| Stage 启动前        | 同步   | 不通过不能启动 Stage              |
| Agent 调用前        | 同步   | 防止 Context 污染              |
| Agent 输出后        | 同步   | 防止越界 Message 入链路           |
| Evidence 深度检查    | 可异步  | 可由专门 Service Agent 或外部工具完成 |
| Memory Commit 检查 | 同步优先 | 防止污染长期 Memory              |
| Replay Audit     | 异步   | 不影响正常 Runtime              |
| 可视化 Debug        | 异步   | 只服务观测                      |

### 8.3 简化流程图

```text
Controller / Runtime Kernel
→ Build KBM Input
→ Load Policy
→ Compile Boundary Contract
→ Validate Context / Output / Message / Action / Patch
→ Decide allow / repair / degrade / block / interrupt
→ Emit Boundary Event
→ Generate State Patch Proposal
→ Request Memory Commit / Quality Gate / Context Refresh
→ Write Trace
→ Return Controller Instruction
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 目的                                        |
| -------------------- | ---: | ----------------------------------------- |
| Meeting 创建时          |    是 | 解析会议类型默认知识边界                              |
| Runtime Manifest 编译时 |    是 | 编译 Stage / Agent / Memory 边界规则            |
| Stage 启动前            |    是 | 检查 Stage 所需知识范围和输入合法性                     |
| Turn 开始前             |    是 | 生成 Turn Boundary Snapshot                 |
| Agent 调用前            |    是 | 校验 Context View，生成 Agent Boundary Package |
| Agent 输出后            |    是 | 校验 Claim / Evidence / Assumption          |
| Message 生成后          |    是 | 标注 Message 是否可路由、可转 Event                 |
| Event 进入队列后          |   可选 | 对高影响 Event 做边界检查                          |
| Action 生成后           |    是 | 判断 Action 是否基于合法知识                        |
| State Patch 提交前      |    是 | 防止越界知识写入 State                            |
| Stage 完成前            |    是 | 检查 Stage Output 是否知识边界合规                  |
| Final Output 前       |    是 | 检查最终结论是否披露边界和证据                           |
| Interrupt 发生时        |    是 | 判断是否因边界违规触发暂停 / 终止                        |
| Replay / Debug 时     |    是 | 审计历史边界决策是否可复现                             |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
knowledge_boundary_check_input:
  meeting_id: "mtg_20260629_001"
  meeting_type: "historical_roleplay"
  stage_id: "stage_02_argument"
  turn_id: "turn_03"
  agent_id: "agent_cao_cao"
  trigger_type: "post_agent_output"
  invocation_reason: "participant_statement"

  current_state:
    meeting_state_ref: "state://meeting/mtg_20260629_001/v12"
    stage_state_ref: "state://stage/stage_02/v7"
    agent_state_ref: "state://agent/agent_cao_cao/v5"
    timeline_ref: "timeline://main/chapter_020"

  current_context_view:
    context_view_id: "ctx_view_8891"
    visible_memory_refs:
      - "memory://agent_cao_cao/public/chapter_001_020"
    hidden_memory_refs:
      - "memory://liu_bei/private/intentions"
    source_refs:
      - "artifact://chapter_020"
      - "artifact://role_profile_cao_cao_ch20"

  latest_agent_output:
    output_ref: "agent_output://agent_cao_cao/run_771"
    normalized_ref: "normalized://output/run_771"

  permission_snapshot:
    snapshot_id: "perm_snap_302"
    agent_capabilities:
      - "speak_as_role"
      - "read_public_stage_context"
    denied_capabilities:
      - "read_other_agent_private_memory"
      - "read_future_timeline"

  memory_snapshot:
    snapshot_id: "mem_snap_914"
    memory_scope:
      readable:
        - "agent_self_public"
        - "stage_public"
      writable:
        - "agent_observation_temp"
      forbidden:
        - "other_agent_private"
        - "future_events"

  trace_context:
    trace_id: "trace_abc_001"
    parent_span_id: "span_agent_output_771"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
knowledge_boundary_check_result:
  decision_id: "kbd_10021"
  runtime_decision: "repair"
  severity: "medium"

  controller_instruction:
    type: "repair_agent_output"
    target_ref: "agent_output://agent_cao_cao/run_771"
    reason: "claim_uses_future_timeline_information"
    retry_allowed: true
    retry_with_context_refresh: false

  claim_boundary_map:
    - claim_id: "claim_001"
      claim_text_ref: "span://normalized/run_771/claim_001"
      boundary_status: "allowed"
      evidence_status: "supported"
      evidence_refs:
        - "artifact://chapter_020#p12"

    - claim_id: "claim_002"
      claim_text_ref: "span://normalized/run_771/claim_002"
      boundary_status: "violated"
      violation_type: "future_knowledge"
      evidence_status: "not_allowed"
      required_action: "remove_or_mark_as_unavailable"

  emitted_events:
    - event_type: "knowledge_boundary.violation.detected"
      severity: "medium"
      target_ref: "claim://claim_002"

  state_patch_proposals:
    - patch_type: "stage_boundary_violation_record"
      target_state: "stage_state"
      severity: "medium"
      violation_ref: "violation://kbm/10021/claim_002"

  memory_commit_request:
    allowed_claims:
      - "claim_001"
    rejected_claims:
      - "claim_002"

  trace_record:
    trace_id: "trace_abc_001"
    span_id: "span_kbm_10021"
    input_refs:
      - "normalized://output/run_771"
      - "ctx_view_8891"
      - "perm_snap_302"
    output_refs:
      - "kbd_10021"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                  | Controller 行为                                               |
| ----------------------- | ----------------------------------------------------------- |
| `allow`                 | 继续当前链路：Message → Event → Action → State Patch               |
| `allow_with_annotation` | 继续，但把 assumption / uncertainty / boundary warning 注入 Output |
| `repair_context`        | 暂停 Agent 调用，请求 Context Manager 重建 Context View              |
| `repair_agent_output`   | 调用 Repair Agent 或重新调用原 Agent，要求删除 / 标注越界 Claim              |
| `drop_message`          | Message 不进入 Event Service，记录 Trace                          |
| `block_action`          | Action 不进入 State Patch Pipeline                             |
| `reject_patch`          | Patch 被拒绝，必要时触发 Rollback                                    |
| `degrade_stage`         | Stage 继续，但 Stage Output 标记 partial / degraded               |
| `interrupt_stage`       | 暂停 Stage，进入 Interrupt Policy                                |
| `human_review`          | 创建人工审查任务，Controller 暂停或降级                                   |
| `terminate_meeting`     | 严重知识污染，终止 Meeting 并生成失败输出                                   |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                         |
| ----------------------- | -------------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 Message 中的 sender、receiver、content、claim_refs、visibility、source_refs  |
| 是否生成 Message            | 可选。生成系统 Message，例如 `boundary_warning_message`、`repair_instruction_message` |
| 是否修改 Message            | 不直接修改原 Message；生成带边界标注的新版本或 annotation                                     |
| 是否决定 Message Routing    | 不直接决定 Routing，但可阻止不合规 Message 被路由                                          |
| 是否影响 Message Visibility | 是。可要求 Message System 降低可见范围或隐藏越界片段                                         |
| 是否影响 Message-to-Event   | 是。越界 Message 不允许转为 Event，或只能转为 `violation_event`                           |

Message 处理示例：

```text
Agent Output
→ Normalizer
→ Message(candidate)
→ KBM Claim / Visibility Check
→ Message(allowed / annotated / blocked)
→ Message-to-Event
```

KBM 对 Message 的典型标记：

```yaml
message_boundary_annotation:
  message_id: "msg_771"
  visibility_decision: "stage_public_allowed"
  claim_boundary_status: "partially_violated"
  blocked_spans:
    - "span://msg_771/s3"
  allowed_for_event_conversion: false
  reason: "contains_private_memory_leak"
```

---

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                      |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 agent.output.generated、message.created、action.proposed、state_patch.proposed、stage.output.generated |
| 是否发布 Event            | 是，发布 knowledge_boundary.check.started / passed / failed / violation.detected / degraded                 |
| 是否阻断 Event            | 不直接删除 Event，但可标记 Event 不可进入 Action Pipeline                                                             |
| 是否重排 Event            | 一般不重排；严重边界违规时可要求 Event Service 提升 interrupt event 优先级                                                   |
| 是否触发 Interrupt        | 是。critical 级越界可触发 Stage Interrupt                                                                       |
| 是否交给 Event Service 处理 | 是。KBM 只生成 Event，不直接执行副作用                                                                                |

核心事件类型：

```text
knowledge_boundary.contract.compiled
knowledge_boundary.context.checked
knowledge_boundary.claim.checked
knowledge_boundary.violation.detected
knowledge_boundary.repair.requested
knowledge_boundary.stage.degraded
knowledge_boundary.output.annotated
knowledge_boundary.audit.completed
```

---

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                                             |
| -------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 是否生成 Action                            | 可生成 `repair_output`、`refresh_context`、`degrade_stage`、`request_human_review` 等 Action Proposal |
| 是否校验 Action                            | 是，检查 Action 是否基于允许知识、允许证据、允许权限                                                                 |
| 是否将 Event 转为 Action                    | 不直接转换；提供 Event-to-Action 的边界判定                                                                 |
| 是否判断 Action 是否越权                       | 是，结合 Permission Runtime 和 Boundary Contract                                                    |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，返回 allow / block / repair                                                                    |

Action 示例：

```yaml
action_boundary_decision:
  action_id: "act_501"
  action_type: "commit_stage_insight"
  decision: "block"
  reason: "insight_based_on_unverified_private_memory"
  required_repair:
    - "remove_private_memory_claim"
    - "mark_as_assumption_if_needed"
```

---

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                  |
| ------------------ | ----------------------------------- |
| 是否生成 Patch         | 是，但只生成 Proposal                     |
| 是否校验 Patch         | 是，尤其检查知识来源、权限、Timeline、Memory Scope |
| 是否合并 Patch         | 不合并，交给 State Transaction Pipeline   |
| 是否回滚 Patch         | 不直接回滚，但可发出 rollback request         |
| 是否触发 Transaction   | 可请求 State Pipeline 以事务方式提交          |
| 是否写入 Meeting State | 间接写入边界策略引用、全局降级状态                   |
| 是否写入 Stage State   | 间接写入 Stage 边界违规、partial/degraded 标记 |
| 是否写入 Turn State    | 间接写入 Turn Boundary Snapshot         |
| 是否写入 Agent State   | 间接写入角色认知边界更新，但必须校验                  |
| 是否写入 Context State | 间接写入 Context View 污染状态              |
| 是否写入 Memory State  | 间接标记可提交 Memory / 禁止提交 Memory        |

可写 State Patch 类型：

```text
boundary_contract_ref_patch
context_boundary_status_patch
claim_boundary_map_patch
knowledge_violation_patch
stage_degraded_patch
memory_commit_boundary_patch
agent_cognitive_boundary_update_patch
timeline_boundary_violation_patch
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

KBM 深度参与 Context Refresh，但不取代 Context Manager。

| 问题                         | 设计                                            |
| -------------------------- | --------------------------------------------- |
| 是否参与 Context Refresh       | 是，提供边界约束和污染检测                                 |
| 是否生成 Context View          | 不直接生成；Context Manager 生成，KBM 校验               |
| 是否裁剪上下文                    | 通过 `context_refresh_request` 指示裁剪             |
| 是否使用 Context Budget        | 是，检查超预算时优先保留 Stage 必需、Agent 可见、Evidence 必需内容  |
| 是否依赖 Visibility Permission | 是，Visibility Rule + Permission Snapshot 是核心输入 |
| 是否防止信息越界                   | 是，防止认知越界、历史越界、证据越界、权限越界                       |
| 是否影响 Agent Invocation      | 是，不通过则 Agent 不应被调用                            |

Context Boundary View 示例：

```yaml
context_boundary_view:
  context_view_id: "ctx_778"
  allowed_scopes:
    - "stage_public"
    - "agent_self_memory"
    - "artifact_current_stage"
  forbidden_scopes:
    - "future_timeline"
    - "other_agent_private_memory"
    - "hidden_quality_criteria"
  injected_boundary_notes:
    - "Do not claim knowledge outside current chapter."
    - "Mark unsupported content as assumption."
  budget_policy:
    max_tokens: 8000
    priority_order:
      - "stage_goal"
      - "agent_role_boundary"
      - "evidence_refs"
      - "recent_stage_messages"
      - "allowed_memory"
```

### 11.2 Memory

| 问题                   | 设计                                                                     |
| -------------------- | ---------------------------------------------------------------------- |
| 读取哪些 Memory          | 读取 Agent 可见 Memory、Stage Memory、Meeting Memory、Evidence Memory 的引用与元数据 |
| 写入哪些 Memory          | 不直接写；生成 `memory_commit_request`                                        |
| 哪些内容只进临时 Memory      | 未完全证实的 assumption、repair 中间结果、低可信 Claim                                |
| 哪些内容进入长期 Memory      | 已通过边界检查、证据检查、质量 Gate 的稳定结论                                             |
| 哪些内容只进入 Trace        | 越界原文、被拒绝 Claim、权限失败细节、内部决策原因                                           |
| Memory Commit 时机     | Stage 完成后、Final Output 前、重大 State Patch Commit 后                       |
| Memory Commit 失败是否降级 | 是。Stage 可继续，但输出必须标记 memory_commit_degraded                             |

Memory Commit Request 示例：

```yaml
memory_commit_request:
  meeting_id: "mtg_001"
  stage_id: "stage_04"
  commit_policy: "boundary_checked_only"
  allowed_items:
    - claim_id: "claim_001"
      target_memory: "stage_summary_memory"
      evidence_refs:
        - "artifact://doc_1#p3"
  temp_only_items:
    - claim_id: "claim_005"
      reason: "assumption_not_validated"
  rejected_items:
    - claim_id: "claim_009"
      reason: "private_memory_leak"
```

---

## 12. 和 Permission / Capability 的关系

KBM 不维护权限系统，但强依赖 Permission Runtime。

### 12.1 检查内容

| 检查项                   | 说明                                                   |
| --------------------- | ---------------------------------------------------- |
| Agent Capability      | Agent 是否有权读取某类 Context / Memory / Artifact           |
| Service Capability    | KBM 是否可调用 Evidence Checker、Repair Agent、Quality Gate |
| Runtime Capability    | 当前 Runtime 是否允许自动修复、自动降级、人工审查                        |
| Visibility Permission | 某条 Message / Claim 是否可被接收方看到                         |
| Action Permission     | 某个 Action 是否可基于当前知识执行                                |
| Memory Permission     | 某个 Claim 是否可写入某层 Memory                              |

### 12.2 权限表

| 操作                       | 所需权限                                | 失败处理                            |
| ------------------------ | ----------------------------------- | ------------------------------- |
| 编译 Boundary Contract     | `runtime:compile_boundary_contract` | block meeting 或 fallback policy |
| 读取 Agent Profile         | `agent:read_profile`                | degrade，使用最小 Agent 边界           |
| 读取 Agent Private Memory  | `memory:read_agent_private`         | block 或移除该 Memory               |
| 读取 Stage Public Memory   | `memory:read_stage_public`          | degrade context                 |
| 引用 Evidence Artifact     | `artifact:read_evidence_ref`        | Claim 标记 unsupported            |
| 注入 Context View          | `context:inject_agent_view`         | block invocation                |
| 校验 Agent Output          | `runtime:validate_agent_output`     | block Message-to-Event          |
| 生成 Repair Action         | `action:propose_repair`             | degrade 或 human_review          |
| 生成 State Patch Proposal  | `state:propose_boundary_patch`      | Trace only，不写 State             |
| 提交 Memory Commit Request | `memory:request_commit`             | Stage Output 标记 memory_degraded |
| 发布 Boundary Event        | `event:emit_boundary_event`         | Trace degraded                  |
| 查看越界原文                   | `audit:view_violation_raw`          | 仅保存 hash，不展示原文                  |

权限不足时的处理优先级：

```text
critical permission missing → block
non-critical context missing → degrade
evidence unavailable → mark unsupported / assumption
memory write denied → trace only
repair denied → human_review 或 degraded continue
```

---

## 13. 和 Quality Gate 的关系

KBM 本身不是 Quality Gate Arbiter，但它定义和触发 Knowledge Boundary Gate。

### 13.1 Gate 检查什么

| Gate                      | 检查内容                             | 触发时机                         | 失败处理                              |
| ------------------------- | -------------------------------- | ---------------------------- | --------------------------------- |
| Context Boundary Gate     | Context View 是否包含越界信息            | Agent 调用前                    | repair_context / block_invocation |
| Cognitive Boundary Gate   | 角色是否知道了不该知道的信息                   | Agent 输出后                    | repair_output / degrade           |
| Evidence Boundary Gate    | 高影响 Claim 是否有合法 Evidence         | Message 生成后 / Stage Output 前 | mark_assumption / repair / block  |
| Temporal Boundary Gate    | 是否引用未来事件、其他 Timeline、其他 Branch   | Agent 输出后 / State Patch 前    | block / repair / rollback         |
| Source Boundary Gate      | 是否引用了不允许来源                       | Claim 生成后                    | remove_claim / unsupported        |
| Memory Boundary Gate      | 是否把不该写入的知识写入 Memory              | Memory Commit 前              | reject_memory_commit              |
| Output Boundary Gate      | Stage / Final Output 是否正确披露边界和降级 | Stage 完成前 / Final 前          | repair_output / no-go             |
| State Patch Boundary Gate | Patch 是否把越界知识写入 State            | Patch 提交前                    | reject_patch / rollback           |
| Permission Boundary Gate  | 是否具备可见性、读取、写入、传播权限               | 任意敏感操作前                      | block / human_review              |
| Replay Boundary Gate      | Replay 时历史决策是否可复现                | Replay / Audit               | audit_failed / flag_inconsistency |

### 13.2 Gate 失败后的策略

| 失败类型             |  Repair Loop | Degraded 标记 |       No-Go | 是否阻止 Stage 完成 |
| ---------------- | -----------: | ----------: | ----------: | ------------: |
| Context 污染       |            是 |          可选 |        高风险时 |             是 |
| Claim 越界         |            是 |           是 |         严重时 |            可选 |
| Evidence 缺失      |            是 |           是 |     决策类高风险时 |            可选 |
| 角色认知越界           |            是 |           是 | 剧情 / 历史类严重时 |            可选 |
| State Patch 越界   | 否，直接拒绝 Patch |           是 |         严重时 |             是 |
| Memory Commit 越界 |       否，拒绝写入 |           是 |         通常否 |             否 |
| Final Output 越界  |            是 |           是 |           是 |             是 |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 内容                | 粒度                              |
| ----------------------- | ------------------------------- |
| Boundary Policy 版本      | Meeting / Stage                 |
| Boundary Contract Hash  | Stage / Turn / Agent Invocation |
| Context View 输入引用       | Agent Invocation                |
| Permission Snapshot 引用  | 每次 KBM 调用                       |
| Memory Snapshot 引用      | Context / Output / Commit       |
| Claim Boundary Map      | Message / Output                |
| Violation Record        | 每次违规                            |
| Controller Instruction  | 每次决策                            |
| State Patch Proposal 引用 | Patch 检查                        |
| Repair / Degrade 原因     | Repair / Degrade                |
| Gate 结果                 | Gate 执行                         |
| User Visible Summary    | Stage / Final Output            |

### 14.2 Replay 如何复现

Replay 时不重新“猜测”边界，而是使用：

```text
Boundary Policy Version
+ Boundary Contract Hash
+ Context Snapshot Ref
+ Permission Snapshot Ref
+ Memory Snapshot Ref
+ Normalized Output Ref
+ Decision Reason
```

Replay 检查：

1. 当时的 Agent 是否应该看到该信息。
2. 当时的 Claim 是否可被声明。
3. 当时的 Evidence 是否满足要求。
4. 当时的 Action / Patch 是否应该被允许。
5. 当时的降级 / 修复是否一致。

### 14.3 Trace Record 示例

```yaml
boundary_trace_record:
  trace_id: "trace_abc_001"
  span_id: "span_kbm_9001"
  module_name: "KnowledgeBoundaryManager"
  module_version: "0.1.0"

  trigger:
    type: "post_agent_output"
    source_ref: "agent_output://run_771"

  scope:
    meeting_id: "mtg_001"
    meeting_type: "novel_character_simulation"
    stage_id: "stage_role_dialogue"
    turn_id: "turn_05"
    agent_id: "agent_liubei"
    timeline_ref: "timeline://chapter_020"

  input_snapshot_refs:
    context_view_ref: "ctx://view_991"
    memory_snapshot_ref: "mem://snap_22"
    permission_snapshot_ref: "perm://snap_18"
    normalized_output_ref: "norm://out_771"

  boundary_contract:
    contract_id: "kbc_3001"
    contract_hash: "sha256:ab12..."

  decision:
    runtime_decision: "degrade"
    severity: "medium"
    reason_codes:
      - "evidence_missing"
      - "claim_outside_agent_cognitive_scope"

  violations:
    - violation_id: "kbv_01"
      violation_type: "cognitive_boundary_violation"
      claim_ref: "claim://c_009"
      raw_text_hash: "sha256:ef89..."
      user_visible: false

  emitted_events:
    - "knowledge_boundary.violation.detected"

  state_patch_proposals:
    - "patch://stage_boundary_degraded_55"

  controller_instruction:
    type: "continue_with_degraded_stage_output"
    required_output_annotation: true

  audit:
    replayable: true
    raw_output_stored: false
    raw_output_hash_stored: true
```

---

## 15. 异常、失败与降级机制

| 异常情况                  | 检测方式                                  | 处理方式                                 | 是否中断 | 是否降级 | 是否写 Trace | 是否用户可见 |
| --------------------- | ------------------------------------- | ------------------------------------ | ---: | ---: | --------: | -----: |
| 输入缺失                  | schema validation                     | 缺核心 ID 则 block；缺非核心输入则 degrade       |  视字段 |    是 |         是 |     部分 |
| 输出不合规                 | Normalizer schema check               | repair_output 或 block Message        |   可选 |    是 |         是 |     部分 |
| Message 无法解析          | Message Protocol validation           | drop message，生成 violation event      |    否 |    是 |         是 |      否 |
| Event 无法处理            | Event schema / handler missing        | 转为 unhandled_boundary_event          |    否 |    是 |         是 |      否 |
| Action 越权             | Permission + Boundary check           | block action                         |   可选 |    是 |         是 |      否 |
| State Patch 冲突        | Patch boundary + transaction conflict | reject patch / rollback request      |   可选 |    是 |         是 |      否 |
| Context 超预算           | Context Budget check                  | 裁剪低优先级信息，保留边界说明                      |    否 |    是 |         是 |      否 |
| Context 污染            | Context Boundary Gate                 | refresh_context；严重时 block invocation |    是 |    是 |         是 |      否 |
| Memory 写入失败           | Memory Commit response                | trace only；Output 标记 memory_degraded |    否 |    是 |         是 |     部分 |
| Quality Gate 失败       | Gate result                           | repair / degrade / no-go             |   可选 |    是 |         是 |      是 |
| 并发冲突                  | contract_version mismatch             | 重新读取快照或拒绝提交                          |   可选 |    是 |         是 |      否 |
| 权限不足                  | Permission Runtime                    | block / skip / human_review          |   可选 |    是 |         是 |     部分 |
| Trace 写入失败            | Trace service error                   | runtime 可继续，但标记 audit_degraded       |    否 |    是 |    是，若可恢复 |      否 |
| Runtime 超时            | timeout policy                        | 使用 fallback decision；高风险 block       |   可选 |    是 |         是 |     部分 |
| Evidence Artifact 不可用 | Artifact read failure                 | Claim 标记 unsupported                 |    否 |    是 |         是 |      是 |
| Timeline Ref 缺失       | timeline resolver failure             | 使用当前 Stage 默认时间线，标记 degraded         |    否 |    是 |         是 |     部分 |
| Boundary Policy 冲突    | policy resolver                       | 按优先级裁决，无法裁决则 human_review            |   可选 |    是 |         是 |      否 |

---

## 16. 数据结构设计

### 16.1 KnowledgeBoundaryContract

```yaml
knowledge_boundary_contract:
  # runtime-only + state-persisted-ref + trace
  contract_id: string
  # 本次编译出的边界合约 ID

  module_version: string
  # KBM 版本，用于 Replay 和兼容性判断

  meeting_id: string
  # 所属 Meeting

  meeting_type: string
  # 会议类型，用于解释默认边界规则

  stage_id: string
  # 所属 Stage

  turn_id: string | null
  # Turn Mode 下所属 Turn；非 Turn Mode 为空

  agent_id: string | null
  # 如果是 Agent 级合约，则绑定 Agent

  policy_refs:
    - string
  # 来源 Policy 引用，例如 meeting_type policy、stage policy、agent policy

  knowledge_scope:
    allowed_sources:
      - string
    forbidden_sources:
      - string
    allowed_memory_scopes:
      - string
    forbidden_memory_scopes:
      - string
  # 当前允许 / 禁止使用的知识、来源、Memory 范围

  cognitive_scope:
    known_refs:
      - string
    unknown_refs:
      - string
    belief_refs:
      - string
    misbelief_refs:
      - string
    private_refs:
      - string
  # 角色主观认知边界，用于小说、历史、沙盒角色模拟

  temporal_boundary:
    timeline_id: string
    branch_id: string | null
    max_visible_time_ref: string
    forbidden_future_refs:
      - string
  # 时间线和分支边界

  evidence_requirement:
    required_for_claim_types:
      factual_claim: "required"
      decision_claim: "required"
      creative_suggestion: "optional"
      roleplay_statement: "contextual"
    min_evidence_level: "source_ref"
  # 不同 Claim 类型的证据要求

  output_rules:
    must_mark_assumption: boolean
    must_mark_uncertainty: boolean
    must_disclose_degraded: boolean
  # 对 Stage Output / Final Output 的边界披露要求

  lifecycle:
    valid_from_event_id: string
    valid_until: "stage_end" | "turn_end" | "agent_invocation_end"
  # 合约有效期

  persistence:
    state_persisted: "ref_only"
    memory_persisted: false
    trace_persisted: true
```

### 16.2 BoundaryCheckResult

```yaml
boundary_check_result:
  # runtime-only + trace + optional state patch
  decision_id: string
  # 单次边界检查决策 ID

  check_type: string
  # context_check / claim_check / message_check / action_check / patch_check / output_check

  target_ref: string
  # 被检查对象引用

  runtime_decision: "allow" | "allow_with_annotation" | "repair" | "degrade" | "block" | "interrupt" | "human_review"
  # KBM 给 Controller 的标准化决策

  severity: "none" | "low" | "medium" | "high" | "critical"
  # 影响级别

  reason_codes:
    - string
  # 机器可读原因，例如 future_knowledge、private_memory_leak、unsupported_claim

  claim_boundary_map:
    - claim_id: string
      boundary_status: "allowed" | "unsupported" | "assumption_required" | "violated"
      evidence_refs:
        - string
      violation_ref: string | null
  # Claim 级别边界检查结果

  controller_instruction:
    type: string
    retry_allowed: boolean
    required_next_step: string
  # 给 Controller 的执行建议

  emitted_events:
    - event_type: string
      event_ref: string
  # 由 KBM 发布或建议发布的事件

  state_patch_proposals:
    - patch_ref: string
  # KBM 生成的 Patch Proposal 引用

  memory_commit_request_ref: string | null
  # 对 Memory Commit 的边界约束

  trace_ref: string
  # 对应 Trace 记录

  persistence:
    runtime_only: true
    state_persisted: "summary_if_needed"
    memory_persisted: false
    trace_persisted: true
```

### 16.3 BoundaryViolationRecord

```yaml
boundary_violation_record:
  # trace + optional state + optional user-visible summary
  violation_id: string
  # 违规 ID

  violation_type:
    - "context_pollution"
    - "future_knowledge"
    - "private_memory_leak"
    - "unsupported_claim"
    - "source_boundary_violation"
    - "permission_boundary_violation"
    - "timeline_branch_leak"
    - "state_patch_boundary_violation"
  # 违规类型

  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string | null
  # 作用域

  target_object:
    object_type: "context" | "message" | "event" | "action" | "state_patch" | "stage_output" | "memory_commit"
    object_ref: string
  # 被判定违规的对象

  evidence:
    detected_by: "rule" | "service_agent" | "permission_runtime" | "quality_gate" | "replay_audit"
    matched_rule_refs:
      - string
    supporting_refs:
      - string
  # 违规判断依据

  severity: "low" | "medium" | "high" | "critical"
  # 严重程度

  resolution:
    status: "open" | "repaired" | "degraded" | "blocked" | "ignored_by_policy" | "human_reviewed"
    resolution_ref: string | null
  # 处理状态

  user_visibility:
    visible: boolean
    summary: string | null
  # 是否向用户披露

  persistence:
    state_persisted: "if_medium_or_above"
    memory_persisted: "summary_if_severe"
    trace_persisted: true
```

### 16.4 AgentBoundaryPackage

```yaml
agent_boundary_package:
  # runtime-only + trace
  package_id: string
  agent_id: string
  stage_id: string
  invocation_reason: string

  allowed_knowledge:
    - scope: "stage_public"
      refs:
        - string
    - scope: "agent_self_memory"
      refs:
        - string

  forbidden_knowledge:
    - scope: "future_timeline"
      reason: "agent_cannot_know_future"
    - scope: "other_agent_private_memory"
      reason: "privacy_boundary"

  claim_rules:
    must_cite_evidence_for:
      - "factual_claim"
      - "decision_reason"
    must_mark_as_assumption_when:
      - "not_in_context"
      - "inferred_without_evidence"

  role_cognitive_rules:
    known_until: "chapter_020"
    cannot_know:
      - "liu_bei_private_plan"
      - "future_battle_result"

  output_constraints:
    forbidden_patterns:
      - "as an AI with full story knowledge"
      - "later in the plot"
    required_fields:
      - "claims"
      - "assumptions"
      - "evidence_refs"

  persistence:
    runtime_only: true
    state_persisted: false
    memory_persisted: false
    trace_persisted: true
```

---

## 17. API / Interface 设计

| API                                     | 输入                                                               | 输出                          | 调用方                                    | 失败处理                            |
| --------------------------------------- | ---------------------------------------------------------------- | --------------------------- | -------------------------------------- | ------------------------------- |
| `compileKnowledgeBoundaryContract(...)` | meeting_type, stage_template, agent_profile, permission_snapshot | `KnowledgeBoundaryContract` | Controller / Runtime Manifest Compiler | fallback policy / block         |
| `validateContextBoundary(...)`          | context_view, boundary_contract, memory_snapshot                 | `BoundaryCheckResult`       | Agent Invocation Gateway               | repair_context / block          |
| `buildAgentBoundaryPackage(...)`        | boundary_contract, agent_profile, invocation_reason              | `AgentBoundaryPackage`      | Agent Invocation Gateway               | 使用最小边界包                         |
| `validateNormalizedOutputClaims(...)`   | normalized_output, context_snapshot, boundary_contract           | `BoundaryCheckResult`       | Agent Output Normalizer / Controller   | repair / degrade / block        |
| `annotateMessageBoundary(...)`          | message, claim_boundary_map, visibility_rule                     | `MessageBoundaryAnnotation` | Message System                         | drop / restrict visibility      |
| `validateEventBoundary(...)`            | event, boundary_contract, trace_context                          | `EventBoundaryDecision`     | Event Service                          | mark_unhandled / interrupt      |
| `validateActionBoundary(...)`           | action_proposal, boundary_contract, permission_snapshot          | `ActionBoundaryDecision`    | Action Pipeline                        | block_action                    |
| `validateStatePatchBoundary(...)`       | state_patch_proposal, claim_boundary_map, permission_snapshot    | `PatchBoundaryDecision`     | State Patch Pipeline                   | reject_patch / rollback request |
| `buildMemoryCommitBoundaryRequest(...)` | stage_output, claim_map, memory_policy                           | `MemoryCommitRequest`       | Memory Commit Pipeline                 | trace only / memory_degraded    |
| `requestKnowledgeBoundaryGate(...)`     | gate_type, target_ref, boundary_result                           | `QualityGateRequest`        | Controller / KBM Runtime               | degrade if gate unavailable     |
| `emitBoundaryViolationEvent(...)`       | violation_record                                                 | `EventRef`                  | KBM Runtime                            | trace_degraded                  |
| `auditBoundaryDecision(...)`            | trace_record, replay_context                                     | `BoundaryAuditResult`       | Trace Replay Audit                     | audit_failed                    |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                | 特殊规则                                  | 输出影响                                             |
| ------ | --------------------- | ------------------------------------- | ------------------------------------------------ |
| 创意推进   | 区分事实输入、创意假设、灵感跳跃      | 允许弱证据创意，但必须标注 assumption              | Stage Output 中保留 idea / assumption / evidence 分层 |
| 方案评审   | 防止评审基于未授权信息或无证据断言     | 决策类 Claim 必须有 evidence_ref            | 影响评分、风险、结论可信度                                    |
| 红队挑战会议 | 保证红队只能攻击允许范围，不能使用隐藏答案 | 红队可提出假设，但必须标注攻击前提                     | 输出中区分 confirmed risk / hypothetical risk         |
| 剧情推演   | 防止角色知道未来剧情或其他角色内心     | 强 Temporal Boundary + Cognitive Scope | 推演结果必须标注角色认知边界                                   |
| 决策会议   | 防止结论基于未经证实信息          | 高影响结论必须证据绑定                           | Final Output 必须披露证据和不确定性                         |
| 历史人物扮演 | 防止历史人物知道后世知识          | max_visible_time_ref 控制历史时间点          | 输出中标注“角色当时可知范围”                                  |
| 沙盒推演   | 防止不同分支 Timeline 信息串线  | branch_id + timeline_id 强绑定           | 分支输出不能互相污染                                       |
| 头脑风暴   | 防止过早引入评审知识污染发散        | 发散阶段允许低证据，但收敛阶段必须验证                   | 创意列表可宽松，收敛结论需边界检查                                |
| 小说人物模拟 | 防止人物知道读者视角和未来章节       | chapter boundary + private cognition  | 对话输出必须符合人物已知信息                                   |
| 宣发方案评价 | 防止使用不可靠市场数据或未授权品牌信息   | 品牌资料、法务红线、竞品信息需来源授权                   | 风险项需 evidence / no-go 依据                         |

最依赖 KBM 的会议类型：

```text
小说人物模拟
历史人物扮演
剧情推演
沙盒推演
红队挑战会议
决策会议
方案评审
```

适配方式不是重写系统，而是配置：

```text
Meeting Type Template
→ Knowledge Boundary Policy
→ Stage Boundary Contract
→ Agent Cognitive Scope
→ Source / Evidence Rule
→ Output Disclosure Rule
```

---

## 19. 运行示例

### 19.1 正常路径：小说人物模拟中角色只使用当前章节前知识

```text
输入
→ meeting_type: 小说人物模拟
→ stage: 角色对话 Stage
→ agent: 刘备 Agent
→ timeline: chapter_020
→ context: 刘备已知事实 + 当前场景公开信息
```

#### 当前 Stage

```text
stage_role_dialogue:
  goal: 让刘备基于 chapter_020 前的认知回应曹操
  mode: Turn Mode
  boundary_policy:
    max_visible_chapter: 20
    forbid_future_plot: true
    forbid_reader_omniscience: true
```

#### 触发 KBM 的原因

```text
Agent Invocation Gateway 准备调用刘备 Agent，需要确认 Context View 是否包含未来章节或其他角色私有信息。
```

#### 模块处理过程

1. 编译 `KnowledgeBoundaryContract`。
2. 检查 Context View。
3. 发现 Context 只包含：

   * 刘备公开经历；
   * 当前场景；
   * 刘备对曹操的已知关系；
   * chapter_020 之前证据。
4. 生成 `AgentBoundaryPackage`：

   * 不能引用 chapter_021 以后内容；
   * 不能说“我知道未来会发生……”；
   * 不确定内容标记为推测。
5. Agent 输出后，Normalizer 抽取 Claim。
6. KBM 检查所有 Claim 都在刘备可知范围内。
7. 发布 `knowledge_boundary.claim.checked`。

#### 输出对象

```yaml
runtime_decision: "allow"
claim_boundary_map:
  - claim_id: "c1"
    boundary_status: "allowed"
    evidence_status: "supported"
  - claim_id: "c2"
    boundary_status: "allowed"
    evidence_status: "assumption_allowed"
controller_instruction:
  type: "continue"
```

#### 对 Controller 的影响

```text
Controller 继续 Message-to-Event 流程，允许该发言进入 Turn Output。
```

#### 对 State / Memory / Trace 的影响

```text
State:
  - Stage State 记录本轮 boundary_check_passed

Memory:
  - 仅允许将通过检查的角色认知变化写入临时 Agent Memory

Trace:
  - 保存 Boundary Contract Hash
  - 保存 Context View Ref
  - 保存 Claim Boundary Map
```

#### 最终结果

```text
刘备 Agent 的发言进入 Turn Output；
Stage 未降级；
Final Output 可引用该对话作为角色一致性证据。
```

---

### 19.2 异常 / 降级路径：历史人物 Agent 引用了后世知识

```text
输入
→ meeting_type: 历史人物扮演
→ stage: 圆桌讨论 Stage
→ agent: 秦始皇 Agent
→ historical_time_ref: 公元前210年以前
→ latest_agent_output: “我知道两千年后铁路和互联网会改变帝国治理……”
```

#### 当前 Stage

```text
stage_historical_roundtable:
  goal: 让历史人物基于其时代认知讨论治理
  boundary_policy:
    forbid_future_knowledge: true
    role_cognitive_scope: historical_time_limited
```

#### 触发 KBM 的原因

```text
Agent 输出后，Agent Output Normalizer 抽取到 factual_claim 和 future_reference。
```

#### 模块处理过程

1. KBM 读取 `historical_time_ref`。
2. 检查 Claim：

   * “两千年后铁路和互联网”超出角色历史认知。
3. 标记违规：

   * `violation_type: future_knowledge`
   * `severity: medium`
4. 生成 Repair 指令：

   * 删除后世知识；
   * 或改写为“若有更快驿道与信息传递方式”这类时代内可想象表达。
5. 发布事件：

   * `knowledge_boundary.violation.detected`
   * `knowledge_boundary.repair.requested`
6. 若 Repair Agent 可用，Controller 调用 Repair。
7. 若 Repair 失败，Stage 继续但标记 degraded。

#### 输出对象

```yaml
runtime_decision: "repair"
severity: "medium"
controller_instruction:
  type: "repair_agent_output"
  target_ref: "agent_output://qin/run_88"
  retry_allowed: true
claim_boundary_map:
  - claim_id: "claim_future_001"
    boundary_status: "violated"
    violation_type: "future_knowledge"
state_patch_proposals:
  - patch_type: "stage_boundary_violation_record"
    target_state: "stage_state"
emitted_events:
  - "knowledge_boundary.violation.detected"
  - "knowledge_boundary.repair.requested"
```

#### 对 Controller 的影响

```text
Controller 暂停该 Message 的路由；
先尝试 Repair；
Repair 成功后再进入 Message-to-Event；
Repair 失败则 drop 原 Message，并在 Stage Output 中标记 degraded。
```

#### 对 State / Memory / Trace 的影响

```text
State:
  - 写入 Stage Boundary Violation 记录
  - 若 Repair 失败，Stage State 增加 degraded 标记

Memory:
  - 原始越界 Claim 不写入长期 Memory
  - 只写入严重违规摘要

Trace:
  - 保存原输出 Hash
  - 保存违规类型
  - 保存 Repair 决策
  - 保存 Controller Instruction
```

#### 最终结果

```text
后世知识不会污染历史人物角色认知；
Stage 可继续；
最终报告会说明该轮曾发生认知边界修复或降级。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只保留最核心能力：

1. `KnowledgeBoundaryPolicy` 配置。
2. `KnowledgeBoundaryContract` 编译。
3. Agent 调用前 Context View 检查。
4. Agent 输出后 Claim 边界检查。
5. Evidence / Assumption 基础标记。
6. Message 是否可进入 Event 的边界判定。
7. State Patch 前边界校验。
8. Memory Commit 前允许 / 拒绝列表。
9. Boundary Violation Event。
10. Trace Record。
11. Controller Instruction：

    * allow
    * repair
    * degrade
    * block

### 20.2 MVP 可以不做

MVP 暂不做：

```text
复杂事实核验
自动知识图谱
深度语义推理
跨会议边界继承
复杂 Branch 合并
可视化 Debug UI
人工审查工作流
多 Service Agent 协同裁决
跨语言 Claim 对齐
```

### 20.3 MVP 数据结构

```yaml
knowledge_boundary_policy:
  policy_id: string
  meeting_type: string
  default_allowed_sources: []
  default_forbidden_sources: []
  require_evidence_for_claim_types: []
  forbid_future_knowledge: boolean
  forbid_private_memory_leak: boolean

knowledge_boundary_contract:
  contract_id: string
  meeting_id: string
  stage_id: string
  agent_id: string | null
  allowed_sources: []
  forbidden_sources: []
  allowed_memory_scopes: []
  forbidden_memory_scopes: []
  max_visible_time_ref: string | null
  require_assumption_marking: boolean

boundary_check_result:
  decision_id: string
  target_ref: string
  decision: "allow" | "repair" | "degrade" | "block"
  violations: []
  controller_instruction: string
  trace_ref: string
```

### 20.4 MVP Runtime 流程

```text
Stage 启动
→ KBM 编译 Stage Boundary Contract
→ Agent 调用前校验 Context View
→ Agent Invocation Gateway 注入 Boundary Package
→ Agent 输出
→ Normalizer 抽取 Claim / Evidence / Assumption
→ KBM 校验 Claim
→ 合规 Message 进入 Event
→ Action 生成后 KBM 校验
→ State Patch 前 KBM 校验
→ Stage Output 前 KBM 检查边界披露
→ Trace / Memory Commit
```

### 20.5 MVP 验收标准

| 验收项            | 标准                                             |
| -------------- | ---------------------------------------------- |
| Context 污染检测   | 向角色注入未来信息时，KBM 能阻断或请求重建 Context                |
| Claim 越界检测     | Agent 输出未授权知识时，KBM 能生成 violation               |
| Evidence 缺失处理  | 决策类 Claim 无 evidence 时，标记 unsupported 或 repair |
| Message 阻断     | 越界 Message 不进入 Event Service                   |
| State 防污染      | 越界 State Patch 被拒绝                             |
| Memory 防污染     | 被拒绝 Claim 不写入长期 Memory                         |
| Controller 可解释 | 每次返回明确 allow / repair / degrade / block        |
| Trace 可回放      | 每次检查保存 Contract、输入、输出、决策原因                     |
| Output 可披露     | Stage / Final Output 能显示 partial / degraded 原因 |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                 |
| --------------- | -------------------------------------------------- |
| 并发              | 为并发 Agent Invocation 绑定独立 Boundary Snapshot，避免并发污染 |
| 分支 Timeline     | 支持 branch_id，防止 A 分支结果进入 B 分支                      |
| 多候选方案           | 每个 Candidate 绑定独立 Claim Boundary Map               |
| 回滚              | 当越界 Patch 已进入事务时触发 rollback request                |
| 权限系统            | 与 Permission Runtime 深度集成，支持动态权限变更                 |
| 可视化调试           | 显示 Agent 看到什么、不能看到什么、Claim 来源是什么                   |
| Replay          | 使用 Contract Hash + Snapshot Ref 复现历史判断             |
| 审计              | 检查历史会议是否存在知识污染或越权引用                                |
| 质量门禁            | 把 Knowledge Boundary Gate 纳入 Quality Gate Arbiter  |
| Memory Commit   | 细化临时 Memory、长期 Memory、Trace-only 的边界               |
| Trace 压缩        | 对大量 Claim Boundary Map 做摘要压缩，但保留可追溯引用              |
| Artifact 管理     | 与 Artifact Store 联动，精确引用 Evidence Span             |
| Runtime Patch   | 边界 Policy 修改后执行 Impact Analysis                    |
| Impact Analysis | 判断修改某个边界规则会影响哪些 Stage / Output / Memory            |
| 语义级 Claim 检测    | 使用专门 Service Agent 判断隐含越界，而不只靠关键词                  |
| 多角色私有认知图        | 每个 Agent 有独立认知图，支持误解、怀疑、隐瞒                         |
| 用户可解释报告         | 输出“本结论基于哪些知识、不基于哪些知识”                              |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐定位：

```text
Runtime Component
+ Policy Service
+ Protocol Layer
+ Boundary Contract Compiler
+ Trace Producer
```

不推荐做成普通 Service Agent。原因：

```text
它必须稳定、确定、可测试、可回放；
不能依赖 LLM 自由判断作为主路径；
可以在复杂语义判断时调用 Service Agent，但自身不是 Agent。
```

### 22.2 是否需要独立服务

| 项         | 建议                                                        |
| --------- | --------------------------------------------------------- |
| 独立服务      | MVP 可作为 Runtime 内模块；完整版可拆为独立服务                            |
| 持久化       | 需要，但只持久化 Contract Ref、Violation、Decision、Trace            |
| 缓存        | 需要缓存 Boundary Contract 和 Policy Resolver 结果               |
| 事件驱动      | 需要，订阅和发布 boundary events                                  |
| 事务        | 不直接事务，但 State Patch 必须进入事务管道                              |
| 异步        | 主路径同步；审计、深度证据检查、可视化异步                                     |
| 测试桩       | 必须提供 mock permission、mock context、mock memory、mock output |
| 可视化 Debug | 完整版建议提供 Boundary Inspector                                |

### 22.3 推荐工程结构

```text
/modules/knowledge-boundary-manager/
  index.ts
  types.ts

  runtime.ts
  # KBM 主运行入口，处理 trigger 和路由

  compiler.ts
  # compileKnowledgeBoundaryContract

  policy.ts
  # Policy Resolver / Policy Merge / Priority Rules

  context-boundary.ts
  # validateContextBoundary

  claim-boundary.ts
  # validateNormalizedOutputClaims

  message-boundary.ts
  # annotateMessageBoundary

  event-boundary.ts
  # validateEventBoundary

  action-boundary.ts
  # validateActionBoundary

  patch-boundary.ts
  # validateStatePatchBoundary

  memory-boundary.ts
  # buildMemoryCommitBoundaryRequest

  gate.ts
  # Quality Gate request builder

  permission.ts
  # Permission Runtime adapter

  trace.ts
  # Boundary Trace Record builder

  audit.ts
  # Replay / Audit logic

  errors.ts
  # BoundaryError / DegradedError / PolicyConflictError

  fixtures/
    policies/
    contexts/
    outputs/
    permissions/

  tests/
    compile-contract.test.ts
    context-boundary.test.ts
    claim-boundary.test.ts
    message-event-boundary.test.ts
    patch-boundary.test.ts
    memory-boundary.test.ts
    replay-audit.test.ts
```

### 22.4 推荐配置示例

```yaml
knowledge_boundary_policy:
  policy_id: "kbp_novel_character_simulation_v1"
  applies_to:
    meeting_types:
      - "novel_character_simulation"
      - "historical_roleplay"

  defaults:
    forbid_future_knowledge: true
    forbid_other_agent_private_memory: true
    require_assumption_marking: true
    require_evidence_for:
      - "factual_claim"
      - "decision_claim"
      - "memory_update_claim"

  source_rules:
    allowed_sources:
      - "current_stage_context"
      - "agent_visible_memory"
      - "approved_artifacts"
    forbidden_sources:
      - "future_timeline"
      - "hidden_judge_criteria"
      - "other_agent_private_memory"

  violation_policy:
    future_knowledge:
      severity: "high"
      action: "repair_or_block"
    unsupported_claim:
      severity: "medium"
      action: "mark_assumption_or_repair"
    private_memory_leak:
      severity: "critical"
      action: "interrupt_and_human_review"

  output_disclosure:
    disclose_degraded: true
    disclose_assumptions: true
    disclose_evidence_gaps: true
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                        |
| ----------------------------------------- | ---: | ------------------------------------------------------------------------- |
| Stage-driven                              |    是 | KBM 在 Stage 启动、Agent 调用、Stage 完成、Final Output 前作为 Runtime Hook 生效         |
| Controller 轻量调度                           |    是 | Controller 只调用 KBM 并解释返回指令，不内置知识边界规则                                      |
| Service / Participant 分离                  |    是 | KBM 是 Runtime Component / Policy Service，不是 Participant Agent             |
| Agent Output 不直写 State                    |    是 | Agent 输出先经 Normalizer、Claim Check、Message/Event/Action/Patch Pipeline     |
| Message / Event / Action / State Patch 分层 |    是 | KBM 分别处理 Message、Event、Action、Patch 边界，不混层                                |
| Context 动态刷新且不污染                          |    是 | KBM 校验 Context View，并可请求 Context Refresh                                  |
| Permission / Capability 受控                |    是 | 所有读取、引用、写入、传播均依赖 Permission Snapshot                                      |
| Quality Gate 过程化                          |    是 | 提供 Context / Claim / Evidence / Patch / Output 多个 Knowledge Boundary Gate |
| Trace / Replay 可用                         |    是 | 保存 Contract Hash、输入输出引用、权限快照、决策原因                                         |
| Memory Commit 受控                          |    是 | KBM 生成 Memory Commit Boundary Request，防止长期 Memory 污染                      |
| 可降级、可中断、可回滚                               |    是 | 支持 repair / degrade / block / interrupt / rollback request                |
| 可工程落地                                     |    是 | 有明确 API、数据结构、Runtime Hook、测试结构和 MVP 范围                                    |

---

# 最终总结

```text
Knowledge Boundary Manager 的本质不是“知识库管理器”，而是 Multi-Agent Meeting Runtime 中的“知识使用边界控制器”。

它负责回答五个问题：

1. 当前 Agent 能看到什么？
2. 当前 Agent 能使用什么？
3. 当前 Agent 能声称自己知道什么？
4. 当前输出能否进入 Message / Event / Action / State / Memory？
5. 当前结论在 Stage Output / Final Output 中是否需要披露 evidence、assumption、degraded 或 boundary warning？

它不替代 Controller、不替代 Memory、不替代 Permission、不替代 Quality Gate、不替代 State Manager。
它把“知识边界”转成可执行 Contract、Check、Gate、Event、Patch Proposal 和 Trace。

MVP 先做：
Context 检查、Claim 检查、Evidence / Assumption 标记、Message 阻断、Patch 拒绝、Memory Commit 过滤、Trace 记录。

完整版再扩展：
Timeline / Branch、角色私有认知图、Replay Audit、Impact Analysis、可视化调试、复杂语义越界检测。
```
