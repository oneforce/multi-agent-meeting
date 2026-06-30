已按你现有资料里“Stage 是基本执行单元、Controller 只调度不包办判断、监督机制是规则+门禁+纠偏动作、State/Memory 分层”等口径对齐。  

# 420_Candidate Lifecycle Manager 设计 模块设计文档

## 0. 命名修正建议

`Candidate Lifecycle Manager` 这个名称基本准确，但建议在系统内部命名为：

```text
Candidate Object Lifecycle Manager
```

原因是本模块管理的不是“候选 Agent”，而是 Runtime 中被生成、比较、评估、筛选、冻结、采纳、废弃、输出引用的候选对象，例如：

```text
idea_candidate
solution_candidate
decision_option
plot_branch_candidate
agent_action_candidate
risk_mitigation_candidate
campaign_candidate
world_event_candidate
```

本文仍沿用用户指定名称：

```text
420_Candidate Lifecycle Manager
```

简称：

```text
CLM
```

---

# 1. 模块一句话定义

```text
Candidate Lifecycle Manager 是 Multi-Agent Meeting Runtime 中负责把 Agent 或 Service 生成的“候选内容”登记为结构化候选对象，并管理其从 proposed、registered、evaluated、shortlisted、selected、rejected、archived 到输出引用全过程的 Runtime Component，解决多 Agent 产物无法比较、无法追踪、无法收敛、无法安全进入 State / Output 的问题。
```

它不是生成候选内容的 Agent，也不是最终决策者，而是候选对象的生命周期治理层。

---

# 2. 为什么需要这个模块

## 2.1 没有该模块会出现什么问题

### 2.1.1 流程控制问题

没有 Candidate Lifecycle Manager，Stage 中产生的候选内容会散落在 Message、Agent Output、Stage Output、Memory、Trace 中，Controller 不知道：

```text
哪些候选刚刚生成
哪些候选已进入评估
哪些候选已被淘汰
哪些候选被合并
哪些候选被采纳
哪些候选可以进入 Final Output
```

结果是：

```text
发散阶段无法收敛
收敛阶段无法比较
决策阶段无法解释
Final Output 无法说明候选来源
```

### 2.1.2 Agent 输出不可控问题

Participant Agent 可能直接说：

```text
我推荐方案 A。
这个剧情分支应该继续。
我们就选这个创意。
这个行动会发生。
```

如果没有候选生命周期管理，系统可能把这些自然语言直接当成结论，导致 Agent 绕过协议层。

CLM 强制规定：

```text
Agent Output 只能提出 Candidate Proposal
Candidate Proposal 不能直接进入 State / Final Output
必须经过登记、校验、评估、选择、提交、追踪
```

### 2.1.3 State 污染问题

候选内容本质上是“可能性”，不是“事实”。

例如：

```text
某 Agent 提出一个剧情走向
某 Agent 提出一个产品方案
某 Agent 提出一个攻击路径
某 Agent 提出一个角色行动
```

这些都不能直接写入正式 State。没有 CLM 时，候选可能被误写为事实状态。

CLM 将候选状态与事实状态分离：

```text
Candidate State != World State
Candidate State != Decision State
Candidate State != Final Output
```

### 2.1.4 Message / Event / Action 混乱问题

没有 CLM 时，系统会混淆：

```text
Message: Agent 提出一个想法
Event: 候选被生成
Action: 请求登记候选
State Patch: 将候选索引写入 Stage State
```

CLM 明确分层：

```text
Agent Output
→ Message
→ candidate.proposed Event
→ register_candidate Action Proposal
→ candidate_registry State Patch Proposal
→ Commit
```

### 2.1.5 Context 污染问题

如果候选没有生命周期状态，后续 Agent 会拿到大量未筛选、已淘汰、低质量、越权或冲突候选。

结果：

```text
后续 Agent 被无效候选干扰
已淘汰方案反复出现
低质量候选污染上下文
角色模拟中出现认知越界候选
Final Output 引用了未验证候选
```

CLM 通过候选可见性与候选状态过滤 Context View。

### 2.1.6 Trace / Replay 不可用问题

没有 CLM，系统无法回放：

```text
候选从哪里来
谁提出的
基于什么上下文提出
经过哪些 Gate
为什么被合并
为什么被淘汰
为什么最终入选
```

Replay 时只能看到自然语言聊天记录，无法重建候选决策链。

### 2.1.7 质量门禁缺失问题

候选内容通常是质量控制的核心对象。

没有 CLM，Quality Gate 只能检查 Stage Output，而不能过程化检查候选：

```text
候选是否完整
候选是否重复
候选是否可比较
候选是否有证据
候选是否越权
候选是否冲突
候选是否满足 Stage Goal
```

### 2.1.8 工程扩展困难问题

不同会议类型都会有候选：

```text
头脑风暴：创意候选
决策会议：选项候选
方案评审：方案候选
剧情推演：剧情分支候选
沙盒推演：行动候选
红队挑战：攻击路径候选
宣发评价：宣传方案候选
小说人物模拟：角色行为候选
```

如果每种会议类型各自实现候选管理，Runtime 会快速碎片化。

---

## 2.2 它解决的核心矛盾

| 系统矛盾                   | CLM 的解决方式                                      |
| ---------------------- | ---------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 将自然语言中的候选提案转成 `CandidateRecord`                |
| Agent 自主性 vs 系统可控性     | Agent 可以提出候选，但不能直接决定候选命运                       |
| 流程灵活性 vs 状态一致性         | 候选可以多样生成，但状态流转必须受生命周期约束                        |
| 上下文充分性 vs 认知隔离         | 后续 Agent 只看到符合可见性和阶段目标的候选                      |
| 并发执行 vs 事务安全           | 多 Agent 可并发提出候选，但登记和状态流转必须事务化                  |
| 质量判断 vs Controller 轻量化 | CLM 组织候选门禁请求，Controller 只执行调度决策                |
| 多候选竞争 vs 可解释收敛         | 候选保留 lineage、score、decision_reason、gate_result |
| 临时可能性 vs 正式事实状态        | Candidate State 与正式 State 分离                   |

---

# 3. 模块在系统中的位置

## 3.1 所属层级

| 层级                        | 是否属于 | 说明                                           |
| ------------------------- | ---: | -------------------------------------------- |
| Runtime Kernel 层          |    是 | 候选生命周期是 Runtime 基础能力，不应散落在业务 Stage 中         |
| Controller 层              | 间接属于 | Controller 调用 CLM，但不内置候选规则                   |
| Protocol 层                |    是 | 定义候选从 Message / Event / Action / Patch 的协议转换 |
| Message / Event 层         |    是 | 读取候选相关 Message，发布候选生命周期 Event                |
| Agent Invocation 层        |    是 | 影响 Agent 可见候选、候选生成约束、调用顺序                    |
| State Management 层        |    是 | 生成候选状态 Patch Proposal，不直接写 State             |
| Context Management 层      |    是 | 决定哪些候选进入 Context View                        |
| Memory 层                  |    是 | 决定哪些候选摘要、决策理由、淘汰原因可进入 Memory                 |
| Quality Gate 层            |    是 | 触发候选完整性、可比性、证据、一致性、风险 Gate                   |
| Trace / Audit 层           |    是 | 记录候选全生命周期和决策理由                               |
| Permission / Capability 层 |    是 | 检查谁能生成、查看、评估、选择、废弃候选                         |
| Artifact / Object Store 层 |    是 | 候选对象需要对象注册、版本引用、Artifact 绑定                  |

## 3.2 和核心对象的关系

| 对象                               | 关系                                                                          |
| -------------------------------- | --------------------------------------------------------------------------- |
| Meeting Controller               | Controller 是调用者和执行者；CLM 返回候选登记结果、生命周期转移建议、Gate 请求、流程指令                      |
| Runtime Kernel                   | Kernel 提供事务、事件队列、模块注册；CLM 是候选治理 Runtime Component                           |
| Stage Runtime                    | Stage 启动时加载候选策略；Stage 执行中登记候选；Stage 完成前确认候选状态                               |
| Turn Runtime                     | Turn Mode 中每轮可生成候选；CLM 管理 turn-level candidate delta 和跨轮候选演进                |
| Agent Invocation Gateway         | Gateway 调用前向 CLM 请求 candidate_context_slice；调用后将输出交给 CLM 解析                 |
| Agent Output Normalizer          | Normalizer 从 Agent Output 中提取 `candidate_proposal`；CLM 接收规范化结果              |
| Message System                   | CLM 读取候选 Message；可生成候选反馈 Message，但不替代 Message Routing                       |
| Event Service                    | CLM 发布 `candidate.*` 事件；Event Service 负责入队、排序、中断、订阅分发                       |
| Action Pipeline                  | CLM 生成 `register_candidate`、`transition_candidate_status` 等 Action Proposal |
| State Management Agent           | CLM 不直接写 State，只提交候选 Registry / Candidate Set 的 Patch Proposal              |
| Memory System                    | CLM 生成 Memory Commit Request，例如入选理由、淘汰摘要、候选演进结论                             |
| Context Manager                  | CLM 提供候选可见性、候选预算、候选摘要，供 Context Refresh 使用                                  |
| Quality Gate Arbiter             | CLM 请求候选级 Gate；Gate Arbiter 判断是否 pass / repair / degrade / block            |
| Trace Replay Audit               | CLM 写入候选生命周期 Trace；Replay 时可重建候选演进                                          |
| Permission Runtime               | CLM 请求权限校验：生成、查看、评估、选择、归档、删除、输出引用                                           |
| Artifact Store / Object Registry | 候选可以作为 Object 注册；大型候选内容或附件进入 Artifact Store                                 |

---

# 4. 模块核心职责

| 职责                  | 说明                                                                           | 输入                                                     | 输出                                                  | 触发时机                        | 下游影响                                   |
| ------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------ | --------------------------------------------------- | --------------------------- | -------------------------------------- |
| 候选策略加载              | 根据 Meeting Type / Stage Template 加载候选类型、生命周期、Gate、可见性规则                      | meeting_type, stage_template                           | candidate_lifecycle_policy                          | Meeting 创建 / Stage 启动前      | 决定本 Stage 是否允许生成候选及如何处理                |
| 候选提案接收              | 从 Normalizer、Message、Event 中接收候选提案                                           | normalized_agent_output, message, event                | candidate_proposal_batch                            | Agent 输出后 / Message 入队后     | 进入候选登记或拒绝流程                            |
| 候选结构校验              | 校验候选是否包含 required fields、类型、来源、约束、证据引用                                       | candidate_proposal, policy                             | validation_result                                   | 候选登记前                       | 不合规则 repair / drop / degrade           |
| 候选登记                | 将合法候选登记为 CandidateRecord，分配 candidate_id 和 version                           | candidate_proposal, trace_context                      | register_candidate Action Proposal / Patch Proposal | 候选校验通过后                     | 写入 Stage Candidate Registry            |
| 生命周期状态转移            | 管理 proposed、registered、evaluating、shortlisted、selected、rejected、archived 等状态 | candidate_id, transition_request                       | lifecycle_transition_result                         | Gate 后 / Stage 结束前 / 决策点    | 影响 Stage 是否继续或收敛                       |
| 候选去重与合并             | 识别重复、近似、包含、冲突候选，提出 merge / supersede / split 建议                              | candidate_set, similarity_policy                       | candidate_merge_plan                                | 候选批量生成后 / 收敛前               | 减少上下文污染和评估成本                           |
| 候选分组与排序准备           | 根据 Stage Goal、criteria、tags、risk、evidence 对候选分组                              | candidate_set, criteria                                | candidate_group_view                                | 收敛 Stage / 评估 Stage 前       | 供 Quality Gate / Evaluation Service 使用 |
| 候选级 Gate 请求         | 请求完整性、可比较性、证据、一致性、越权、风险 Gate                                                 | candidate_record, policy                               | quality_gate_request                                | 候选登记后 / 候选入选前               | Gate 失败可阻断候选晋级                         |
| 候选可见性计算             | 决定哪些候选可被哪些 Agent、Stage、Output 看到                                             | candidate_status, visibility_rule, permission_snapshot | candidate_context_slice                             | Agent 调用前 / Context Refresh | 影响 Agent 输入和认知边界                       |
| 候选采纳 / 冻结           | 对入选候选生成 selected / frozen / adopted 状态转移请求                                   | decision_result, candidate_set                         | state_patch_proposal, output_refs                   | Stage 完成前 / Final Output 前  | 决定哪些候选进入 Stage Output                  |
| 候选废弃与归档             | 将无效、重复、越权、低质量、过期候选归档并保留原因                                                    | rejection_reason, gate_result                          | archive_patch, trace_record                         | Gate 后 / Stage 完成后          | 降低 Context 噪声，保留审计记录                   |
| 候选输出引用              | 为 Stage Output / Final Output 提供 candidate_refs、decision_reason、lineage      | selected_candidates                                    | output_candidate_block                              | Stage Output 生成前            | 保证输出可解释、可追踪                            |
| 候选 Memory Commit 规划 | 判断哪些候选摘要、入选理由、淘汰原因应进入 Memory                                                 | candidate_lifecycle_summary                            | memory_commit_request                               | Stage 完成后 / Final Output 后  | 影响长期记忆和后续会议复用                          |
| 候选 Trace 记录         | 记录候选产生、校验、评估、状态转移、采纳、废弃全过程                                                   | lifecycle_events                                       | trace_record                                        | 每次 CLM 运行后                  | 支持 Replay / Audit                      |

---

# 5. 模块不负责什么

| 不负责事项                   | 应交给谁                                                 | 原因                             |
| ----------------------- | ---------------------------------------------------- | ------------------------------ |
| 不负责生成候选内容               | Participant Agent / Service Agent / Skill            | CLM 管生命周期，不做创作                 |
| 不负责直接评价候选好坏             | Quality Gate Arbiter / Evaluation Service Agent      | CLM 只请求 Gate 和保存结果             |
| 不负责最终选择的业务判断            | Decision Arbiter / Meeting Controller / Human Review | CLM 只管理状态转移，不替代决策              |
| 不负责主持 Stage 流程          | Meeting Controller / Stage Runtime                   | 防止 CLM 变成第二个 Controller        |
| 不负责 Message Routing     | Message System                                       | CLM 可建议候选反馈消息，但不接管路由           |
| 不负责 Event Queue 排序      | Event Service                                        | CLM 发布事件，不管理全局事件调度             |
| 不负责直接写 State            | State Management Agent / Transaction Manager         | State 必须通过 Patch Pipeline      |
| 不负责长期记忆存储               | Memory System                                        | CLM 只生成 Memory Commit Request  |
| 不负责 Context View 构建完整流程 | Context Manager                                      | CLM 提供候选切片和过滤规则                |
| 不负责 Artifact 存储实现       | Artifact Store / Object Registry                     | CLM 引用 artifact_ref，不保存大对象     |
| 不负责权限策略定义全局规则           | Permission Runtime                                   | CLM 调用权限校验，不替代权限系统             |
| 不负责复杂语义相似模型实现           | Similarity Service / Embedding Service               | MVP 可用简单 hash / title / tag 规则 |

MVP 中也不负责：

```text
跨会议候选复用
复杂多 Timeline 候选分支
自动最优选择
高级冲突推理
复杂可视化面板
```

---

# 6. 核心概念与数据对象

| 概念                             | 定义                                             | 作用                                  | 生命周期                             |    是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ------------------------------ | ---------------------------------------------- | ----------------------------------- | -------------------------------- | -----------: | ---------: | ---------: | -----: |
| Candidate Proposal             | 从 Agent Output / Message 中提取的候选提案草稿            | 进入登记前的临时对象                          | Agent 输出后到登记前                    |            否 |          否 |          是 |      否 |
| Candidate Record               | 已登记的候选对象，拥有 candidate_id、kind、version、source   | 候选生命周期核心对象                          | Stage 内或 Meeting 内               |            是 |       可选摘要 |          是 |     部分 |
| Candidate Kind                 | 候选类型，如 idea、option、plot_branch、action_plan     | 决定 schema、Gate、可见性                  | Template 生命周期                    |     是，作为配置引用 |         可选 |          是 |      否 |
| Candidate Set                  | 某 Stage / Turn / Topic 下的一组候选                  | 支持评估、比较、收敛                          | Stage / Turn 生命周期                |            是 |       可选摘要 |          是 |     部分 |
| Candidate Version              | 候选版本，记录 repair、merge、refine 后的新版本              | 支持候选演进                              | Candidate 生命周期                   |            是 |         可选 |          是 |  通常不可见 |
| Candidate Status               | 候选状态，如 proposed、registered、evaluating、selected | 控制候选能否进入上下文和输出                      | Candidate 生命周期                   |            是 |       可选摘要 |          是 |     部分 |
| Candidate Lineage              | 候选来源链，包括 agent、message、event、stage、turn、parent | 支持解释和 Replay                        | Candidate 生命周期                   |            是 |         可选 |          是 |     部分 |
| Candidate Evaluation Ref       | 候选评估结果引用                                       | 连接 Quality Gate / Evaluation Report | 评估后到会议结束                         |            是 |       可选摘要 |          是 |     部分 |
| Candidate Decision             | 对候选的状态决策，如 select、reject、merge、archive         | 形成收敛和输出依据                           | 决策点产生                            |            是 |      是，若重要 |          是 |      是 |
| Candidate Conflict             | 候选之间或候选与 State / Policy 的冲突                    | 阻止非法晋级                              | 检测后到解决                           |            是 |         可选 |          是 |     部分 |
| Candidate Merge Plan           | 候选合并 / 去重 / supersede 计划                       | 防止重复污染                              | 收敛前临时或持久                         |        是，若执行 |          否 |          是 |  通常不可见 |
| Candidate Visibility Rule      | 候选对 Agent / Stage / Output 的可见性规则              | 防止认知越界和上下文污染                        | Template / Stage 生命周期            |       是，配置引用 |          否 |          是 |      否 |
| Candidate Lifecycle Policy     | 候选状态流转规则和 Gate 绑定                              | 约束生命周期合法性                           | Template / Meeting 生命周期          |            是 |          否 |          是 |      否 |
| Candidate Lifecycle Event      | 候选生命周期事实事件                                     | 驱动下游模块                              | Runtime 事件生命周期                   |          可引用 |          否 |          是 |      否 |
| Candidate State Patch Proposal | 候选状态变更的 Patch Proposal                         | 进入 State Pipeline                   | Patch 提交前                        | 否，提交后变 State |          否 |          是 |      否 |
| Candidate Output Ref           | 输出中引用候选的结构化引用                                  | 支持可解释输出                             | Stage Output / Final Output 生命周期 |            是 |    是，若最终输出 |          是 |      是 |
| Candidate Artifact Ref         | 候选关联的大对象或附件引用                                  | 避免大内容污染 State                       | Artifact 生命周期                    |         是，引用 |         可选 |          是 |    视情况 |

---

# 7. 输入与输出设计

## 7.1 输入

CLM 接收的输入分为 8 类。

### 7.1.1 Runtime 定位输入

```yaml
runtime_identity:
  meeting_id: "meeting_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_option_generation"
  turn_id: "turn_02"
  agent_id: "agent_product_lead"
  invocation_reason: "generate_decision_options"
```

### 7.1.2 当前状态输入

```yaml
state_inputs:
  current_state:
    meeting_state_ref: "state.meeting.v12"
    stage_state_ref: "state.stage.option_generation.v3"
    turn_state_ref: "state.turn.02.v1"
    candidate_registry_ref: "candidate_registry.stage_option_generation"
  current_context_view:
    context_view_id: "ctx_887"
    visible_candidate_refs:
      - "cand_001"
      - "cand_003"
  memory_snapshot:
    memory_snapshot_id: "mem_snap_203"
  permission_snapshot:
    permission_snapshot_id: "perm_snap_991"
```

### 7.1.3 Agent / Message / Event 输入

```yaml
agent_output_inputs:
  latest_agent_output:
    output_id: "agent_output_778"
    raw_text_ref: "artifact.raw_output.778"
    normalized_output_ref: "normalized_output_778"

  latest_message:
    message_id: "msg_449"
    message_type: "agent.proposal"

  latest_event:
    event_id: "evt_candidate_proposed_001"
    event_type: "candidate.proposed"
```

### 7.1.4 Action / Patch 输入

```yaml
pipeline_inputs:
  action_proposal:
    action_type: "register_candidate"
    action_id: "act_204"

  state_patch_proposal:
    patch_type: "candidate_registry.add"
    patch_id: "patch_300"
```

### 7.1.5 策略输入

```yaml
policy_inputs:
  candidate_lifecycle_policy_ref: "policy.candidate.decision_option.v2"
  stage_candidate_contract_ref: "contract.stage.option_generation"
  quality_policy_ref: "quality.candidate.default"
  visibility_policy_ref: "visibility.candidate.stage_scope"
```

### 7.1.6 Trace 输入

```yaml
trace_context:
  trace_id: "trace_abc"
  parent_trace_id: "trace_stage_001"
  replay_mode: false
  audit_mode: false
```

---

## 7.2 输出

| 输出对象                    | 说明                                                  | 下游模块                   |
| ----------------------- | --------------------------------------------------- | ---------------------- |
| controller_instruction  | 告诉 Controller 继续、暂停、插入 Gate、进入 Repair、降级、阻断         | Meeting Controller     |
| runtime_decision        | CLM 对候选处理的结构化决策                                     | Runtime Kernel / Trace |
| normalized_object       | 候选提案规范化后的对象                                         | Candidate Registry     |
| message                 | 候选反馈消息，如候选登记成功、候选需补充字段                              | Message System         |
| event                   | `candidate.registered`、`candidate.rejected` 等事件     | Event Service          |
| action_proposal         | `register_candidate`、`transition_candidate_status`  | Action Pipeline        |
| state_patch_proposal    | 修改 Candidate Registry / Stage Candidate Set 的 Patch | State Management Agent |
| context_refresh_request | 请求刷新后续 Agent 的候选上下文                                 | Context Manager        |
| quality_gate_request    | 请求候选级 Gate                                          | Quality Gate Arbiter   |
| memory_commit_request   | 写入候选摘要、入选理由、淘汰原因                                    | Memory System          |
| trace_record            | 记录生命周期操作、输入输出、权限、失败原因                               | Trace Replay Audit     |
| audit_result            | Replay / Debug 时的审计结果                               | Audit UI / Test        |
| user_visible_summary    | 面向用户的候选变化摘要                                         | Output Generator       |

---

# 8. Runtime 执行流程

## 8.1 完整执行流程

### Step 1：Stage 启动前加载候选生命周期策略

**调用方：** Meeting Controller / Stage Runtime
**输入：**

```text
meeting_type
stage_template
stage_goal
candidate_contract
```

**处理：**

```text
加载本 Stage 允许的 candidate_kind
加载每类候选 required fields
加载合法生命周期转移图
加载候选 Gate
加载候选可见性和上下文预算规则
```

**输出：**

```text
candidate_lifecycle_policy
stage_candidate_contract
```

**失败处理：**

```text
缺少必需候选策略 → Stage 启动阻断
可选候选策略缺失 → degraded 启动
```

---

### Step 2：Agent 调用前生成候选 Context Slice

**调用方：** Agent Invocation Gateway
**输入：**

```text
agent_id
stage_id
current_candidate_set
permission_snapshot
context_budget
visibility_rule
```

**处理：**

```text
过滤不可见候选
排除 rejected / archived / hidden 候选
保留 selected / shortlisted / under_review 候选
压缩候选摘要
控制数量与 token budget
```

**输出：**

```text
candidate_context_slice
context_refresh_request
```

**是否同步：** 同步
**是否影响 Agent Invocation：** 是。如果候选上下文超预算，会请求 Context Manager 压缩后再调用 Agent。

---

### Step 3：Agent 输出后接收 Candidate Proposal

**调用方：** Agent Output Normalizer / Message System
**输入：**

```text
normalized_agent_output
message
trace_context
```

**处理：**

```text
识别 candidate_proposal
检查 proposal 是否为空
检查 candidate_kind 是否允许
检查是否包含 source、summary、payload、constraints
```

**输出：**

```text
candidate_proposal_batch
candidate.proposed event
```

**失败处理：**

```text
无法解析 → 生成 candidate.parse_failed trace
空洞候选 → drop 或 request_repair
越权候选 → block
```

---

### Step 4：登记候选

**调用方：** Controller / Action Pipeline
**输入：**

```text
candidate_proposal_batch
permission_snapshot
stage_candidate_contract
```

**处理：**

```text
字段校验
权限校验
重复检测
候选 ID 分配
版本号分配
lineage 绑定
生成 state_patch_proposal
```

**输出：**

```text
register_candidate action_proposal
candidate_registry.add state_patch_proposal
candidate.registered event
trace_record
```

**是否写 State：** 不直接写，提交 Patch Proposal。

---

### Step 5：候选质量门禁

**调用方：** CLM 向 Quality Gate Arbiter 发起请求
**输入：**

```text
candidate_record
candidate_kind
stage_goal
quality_policy
evidence_refs
```

**处理：**

```text
完整性检查
可比较性检查
证据检查
重复检查
冲突检查
越权检查
风险检查
```

**输出：**

```text
quality_gate_request
candidate_gate_result
transition_candidate_status action_proposal
```

**失败处理：**

```text
hard gate failed → candidate.status = rejected / blocked
soft gate failed → candidate.status = needs_repair / degraded
warning → candidate.status 不变，写 warning trace
```

---

### Step 6：候选去重、合并、分组

**调用方：** Controller 在收敛前调用
**输入：**

```text
candidate_set
similarity_policy
merge_policy
stage_goal
```

**处理：**

```text
识别重复候选
识别父子候选
识别冲突候选
生成 merge_plan / supersede_plan / split_plan
```

**输出：**

```text
candidate_merge_plan
state_patch_proposal
candidate.merged event
context_refresh_request
```

**失败处理：**

```text
合并冲突 → 交给 Issue Conflict Decision Registry 或 human review
```

---

### Step 7：候选晋级、冻结、采纳或废弃

**调用方：** Controller / Decision Arbiter / Quality Gate Arbiter
**输入：**

```text
candidate_evaluations
decision_result
selection_policy
candidate_set
```

**处理：**

```text
将候选转为 shortlisted / selected / rejected / archived
冻结 selected 候选版本
生成输出引用
生成 State Patch Proposal
```

**输出：**

```text
candidate.selected event
candidate.rejected event
candidate_output_refs
stage_output_candidate_block
```

**是否影响 Stage：** 是。若 required candidate 不足，Stage 不能完成或必须 degraded。

---

### Step 8：Stage 完成前候选收尾

**调用方：** Stage Runtime
**输入：**

```text
stage_candidate_registry
stage_completion_criteria
candidate_gate_results
```

**处理：**

```text
确认 required candidate 数量
确认 selected candidate 满足输出要求
归档未使用候选
标记 unresolved candidates
生成 Memory Commit Request
生成 Trace Summary
```

**输出：**

```text
stage_candidate_lifecycle_summary
memory_commit_request
trace_record
controller_instruction
```

---

## 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Load Candidate Lifecycle Policy
→ Agent Invocation Gateway requests Candidate Context Slice
→ Agent Output Normalizer extracts Candidate Proposal
→ CLM validates Candidate Proposal
→ Emit candidate.proposed Event
→ Generate register_candidate Action Proposal
→ Generate Candidate Registry State Patch Proposal
→ Permission / Conflict / Transaction Check
→ Commit Candidate Record
→ Request Candidate Quality Gate
→ Transition Candidate Status
→ Refresh Context View
→ Select / Reject / Archive Candidate
→ Generate Output Candidate Refs
→ Memory Commit Request
→ Trace / Replay Record
→ Return Controller Instruction
```

---

# 9. 和 Controller 的协作方式

## 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 CLM | 调用目的                             |
| -------------------- | -------: | -------------------------------- |
| Meeting 创建时          |        是 | 加载会议类型候选策略                       |
| Runtime Manifest 编译时 |        是 | 编译 candidate_contract            |
| Stage 启动前            |        是 | 加载 Stage 候选生命周期和 Gate            |
| Agent 调用前            |        是 | 获取 candidate_context_slice       |
| Agent 输出后            |        是 | 接收候选提案                           |
| Message 生成后          |        是 | 检查候选 Message 是否需转 Event          |
| Event 进入队列后          |        是 | 处理 candidate.* 生命周期事件            |
| Action 生成后           |        是 | 校验候选相关 Action 是否合法               |
| State Patch 提交前      |        是 | 生成 / 检查候选 Patch Proposal         |
| Stage 完成前            |        是 | 确认候选状态满足 completion criteria     |
| Final Output 前       |        是 | 提供 selected candidate refs 和入选理由 |
| Interrupt 发生时        |        是 | 冻结候选状态或标记 pending                |
| Replay / Debug 时     |        是 | 重建候选生命周期                         |

---

## 9.2 Controller 给它什么输入：YAML 示例

```yaml
candidate_lifecycle_request:
  request_id: "clm_req_001"
  operation: "register_from_agent_output"

  runtime_scope:
    meeting_id: "meeting_001"
    meeting_type: "brainstorm"
    stage_id: "stage_divergence"
    turn_id: "turn_03"
    agent_id: "agent_creative_02"
    invocation_reason: "generate_ideas"

  inputs:
    normalized_agent_output_ref: "norm_out_882"
    latest_message_ref: "msg_882"
    current_state_ref: "state.stage_divergence.v4"
    current_context_view_ref: "ctx_view_201"
    permission_snapshot_ref: "perm_snap_992"
    memory_snapshot_ref: "mem_snap_330"

  policy_refs:
    candidate_lifecycle_policy_ref: "policy.candidate.idea.v1"
    stage_candidate_contract_ref: "contract.stage_divergence.candidates"
    visibility_policy_ref: "visibility.candidate.stage_scope"
    quality_policy_ref: "quality.idea_candidate.basic"

  trace_context:
    trace_id: "trace_clm_001"
    parent_trace_id: "trace_agent_output_882"
    replay_mode: false
```

---

## 9.3 它返回什么结果：YAML 示例

```yaml
candidate_lifecycle_response:
  request_id: "clm_req_001"
  status: "accepted_with_gate_required"

  runtime_decision:
    decision_type: "register_candidates"
    decision_reason:
      - "agent_output_contains_valid_candidate_proposals"
      - "candidate_kind_allowed_by_stage_contract"
      - "permission_check_required_before_commit"

  created_objects:
    candidate_proposals:
      - proposal_id: "cand_prop_001"
        candidate_kind: "idea_candidate"
        source_message_id: "msg_882"

  action_proposals:
    - action_id: "act_register_cand_001"
      action_type: "register_candidate"
      candidate_proposal_id: "cand_prop_001"

  state_patch_proposals:
    - patch_id: "patch_candidate_add_001"
      patch_type: "candidate_registry.add"
      target_state: "stage_state.candidate_registry"

  emitted_events:
    - event_type: "candidate.proposed"
      event_id: "evt_cand_proposed_001"

  quality_gate_requests:
    - gate_request_id: "gate_req_candidate_completeness_001"
      gate: "candidate_completeness_gate"

  controller_instruction:
    instruction: "continue_after_patch_commit"
    required_next_steps:
      - "submit_state_patch"
      - "enqueue_candidate_gate"
      - "refresh_context_view"

  trace_record_ref: "trace_clm_001"
```

---

## 9.4 Controller 如何解释它的结果

| 模块返回结果                        | Controller 行为                   |
| ----------------------------- | ------------------------------- |
| `allow_continue`              | 继续当前 Stage                      |
| `continue_after_patch_commit` | 先提交候选 Patch，再继续                 |
| `gate_required`               | 调用 Quality Gate Arbiter         |
| `repair_required`             | 进入 Repair Loop 或要求 Agent 补充候选字段 |
| `block_candidate`             | 阻断该候选，但 Stage 可继续               |
| `block_stage`                 | 阻止 Stage 完成或继续                  |
| `degrade_stage`               | 标记 Stage partial / degraded 后继续 |
| `refresh_context_required`    | 调用 Context Manager 刷新候选上下文      |
| `merge_required`              | 调用候选合并流程或 Conflict Registry     |
| `human_review_required`       | 暂停对应候选晋级，等待人工审查                 |
| `rollback_required`           | 调用 State Transaction / Rollback |
| `terminate_meeting`           | 严重越权或关键候选污染，终止会议                |

---

# 10. 和 Message / Event / Action / State 的关系

## 10.1 和 Message 的关系

| 问题                      | 设计                                                                                           |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 `agent.proposal`、`agent.argument`、`service.evaluation`、`stage.summary` 等可能包含候选的 Message |
| 是否生成 Message            | 可以生成系统级候选反馈 Message，例如 `candidate.feedback`、`candidate.repair_request`                       |
| 是否修改 Message            | 不修改原 Message，只生成派生对象和引用                                                                      |
| 是否决定 Message Routing    | 不直接决定 Routing，但可返回 routing_hint                                                              |
| 是否影响 Message Visibility | 是。候选对象的可见性会反向影响候选相关 Message 是否进入 Context View                                                |
| 是否影响 Message-to-Event   | 是。CLM 可声明某些 Message 应转换为 `candidate.proposed`、`candidate.updated` 事件                         |

Message 处理原则：

```text
Message 是语义通信对象；
Candidate 是从 Message 中提取或引用的结构化对象；
CLM 不让 Message 直接变成 State。
```

---

## 10.2 和 Event 的关系

| 问题                 | 设计                                                         |
| ------------------ | ---------------------------------------------------------- |
| 是否订阅 Event         | 是，订阅 `candidate.*`、`quality_gate.*`、`stage.*`、`decision.*` |
| 是否发布 Event         | 是，发布候选生命周期事实事件                                             |
| 是否阻断 Event         | 不直接阻断全局 Event Queue，但可向 Controller 返回 block instruction    |
| 是否重排 Event         | 不直接重排，由 Event Service 处理                                   |
| 是否触发 Interrupt     | 是。严重越权、候选污染、关键候选冲突可请求 interrupt                            |
| 是否交给 Event Service | 是。所有事件必须经 Event Service 入队                                 |

核心候选事件：

```yaml
candidate_events:
  - candidate.proposed
  - candidate.register_requested
  - candidate.registered
  - candidate.validation_failed
  - candidate.gate_requested
  - candidate.gate_passed
  - candidate.gate_failed
  - candidate.needs_repair
  - candidate.shortlisted
  - candidate.selected
  - candidate.rejected
  - candidate.merged
  - candidate.superseded
  - candidate.archived
  - candidate.conflict_detected
  - candidate.lifecycle_transition_failed
```

---

## 10.3 和 Action 的关系

| 问题                                    | 设计                                               |
| ------------------------------------- | ------------------------------------------------ |
| 是否生成 Action                           | 是，生成候选生命周期相关 Action Proposal                     |
| 是否校验 Action                           | 是，校验候选 Action 是否符合生命周期图和权限                       |
| 是否将 Event 转为 Action                   | 是，例如 `candidate.proposed` → `register_candidate` |
| 是否判断 Action 是否越权                      | 调用 Permission Runtime，不自行硬编码权限                   |
| 是否决定 Action 是否进入 State Patch Pipeline | 是，返回 allow / block / repair / human_review       |

候选相关 Action：

```yaml
candidate_actions:
  - register_candidate
  - update_candidate
  - transition_candidate_status
  - merge_candidates
  - split_candidate
  - supersede_candidate
  - request_candidate_evaluation
  - freeze_candidate_version
  - select_candidate
  - reject_candidate
  - archive_candidate
  - attach_candidate_artifact
  - expose_candidate_to_context
  - hide_candidate_from_context
```

---

## 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                       |
| ------------------ | ------------------------------------------------------------------------ |
| 是否生成 Patch         | 是，生成 candidate_registry、candidate_set、candidate_status 相关 Patch Proposal |
| 是否校验 Patch         | 做候选语义校验；正式冲突与事务由 State Pipeline 执行                                       |
| 是否合并 Patch         | 可生成 merge_plan，但 Patch 合并由 State Transaction 层完成                         |
| 是否回滚 Patch         | 不直接 rollback，可请求 Rollback                                                |
| 是否触发 Transaction   | 是，候选登记、状态转移、合并、采纳应进入事务                                                   |
| 是否写入 Meeting State | 只写候选索引、最终入选候选引用、重要候选摘要                                                   |
| 是否写入 Stage State   | 是，写 Stage Candidate Registry 和 Candidate Set                             |
| 是否写入 Turn State    | 是，Turn Mode 下记录 turn_candidate_delta                                     |
| 是否写入 Agent State   | 通常不写；可记录 Agent 提交候选计数或候选贡献引用                                             |
| 是否写入 Context State | 写候选可见性索引和 context_slice_ref                                              |
| 是否写入 Memory State  | 不直接写，生成 Memory Commit Request                                            |

State Patch 示例：

```yaml
state_patch_proposal:
  patch_id: "patch_candidate_add_001"
  patch_type: "candidate_registry.add"
  target_state: "stage_state.candidate_registry"
  operation: "add"
  payload:
    candidate_id: "cand_001"
    candidate_kind: "idea_candidate"
    status: "registered"
    version: 1
    source:
      agent_id: "agent_creative_02"
      message_id: "msg_882"
      stage_id: "stage_divergence"
      turn_id: "turn_03"
  required_checks:
    - permission_check
    - lifecycle_policy_check
    - duplicate_check
    - transaction_check
```

---

# 11. 和 Context / Memory 的关系

## 11.1 Context

CLM 参与 Context Refresh，但不直接生成完整 Context View。

### 11.1.1 是否参与 Context Refresh

是。每次候选状态变化后，CLM 可请求：

```text
context_refresh_request
```

触发场景：

```text
candidate.registered
candidate.shortlisted
candidate.selected
candidate.rejected
candidate.merged
candidate.archived
candidate.conflict_detected
```

### 11.1.2 是否生成 Context View

不生成完整 Context View。它只生成：

```text
candidate_context_slice
candidate_visibility_index
candidate_summary_for_context
```

完整 Context View 由 Context Manager 组装。

### 11.1.3 是否裁剪上下文

是，裁剪候选部分：

```text
只给 Agent 看与当前 Stage Goal 相关的候选
只给 Agent 看其权限允许的候选
只给角色模拟 Agent 看其认知可见的候选
只给评估 Agent 看候选 payload + criteria，不暴露无关 Agent 私密推理
```

### 11.1.4 是否使用 Context Budget

是。CLM 需要候选预算：

```yaml
candidate_context_budget:
  max_candidates: 8
  max_tokens_per_candidate: 120
  include_rejected: false
  include_lineage: "summary_only"
  include_evaluation: "selected_only"
```

### 11.1.5 是否依赖 Visibility Permission

是。候选可见性由以下因素决定：

```text
candidate_status
candidate_kind
stage_visibility_rule
message_visibility_rule
agent_permission
role_cognitive_boundary
meeting_type_policy
```

### 11.1.6 防止信息越界

CLM 防止四类越界：

| 越界类型 | 防护方式                                        |
| ---- | ------------------------------------------- |
| 认知越界 | 角色 Agent 不可见未进入其认知范围的候选                     |
| 历史越界 | 历史人物 / 小说人物不可见未来候选                          |
| 证据越界 | 评价类 Agent 只能引用已登记证据                         |
| 权限越界 | 未授权 Agent 不能查看 hidden / sensitive candidate |

### 11.1.7 是否影响 Agent Invocation

是。Agent Invocation Gateway 应在调用前请求：

```text
get_candidate_context_slice(...)
```

如果返回：

```text
candidate_context_over_budget
```

Gateway 必须等待 Context Manager 压缩或降级。

---

## 11.2 Memory

### 11.2.1 读取哪些 Memory

CLM 可读取：

```text
历史候选模式
过往决策候选摘要
已知失败候选类型
用户偏好的候选筛选规则
会议类型候选模板
历史 quality gate 结果摘要
```

### 11.2.2 写入哪些 Memory

CLM 不直接写 Memory，而是生成 Memory Commit Request：

```text
selected_candidate_summary
rejected_candidate_reason_summary
decision_rationale
candidate_pattern
unresolved_candidate_issue
candidate_quality_warning
```

### 11.2.3 哪些只进临时 Memory

```text
本 Turn 的候选草稿
未登记 proposal
临时去重结果
候选排序中间结果
Agent 候选贡献计数
```

### 11.2.4 哪些进入长期 Memory

```text
最终入选候选
重要淘汰原因
用户明确偏好的选择标准
经过 Gate 验证的方案模板
跨会议可复用的决策模式
```

### 11.2.5 哪些只进入 Trace，不进入 Memory

```text
权限判断细节
失败的解析过程
重复候选 hash
内部 Gate 打分细节
候选合并中间过程
被越权丢弃的候选 payload
```

### 11.2.6 Memory Commit 时机

| 时机                    | 内容                                     |
| --------------------- | -------------------------------------- |
| Turn 结束               | 可选写入 turn_candidate_summary            |
| Stage 结束              | 写入 selected / rejected / unresolved 摘要 |
| Final Output 后        | 写入最终采纳候选和决策解释                          |
| Interrupt / Terminate | 写入 degraded candidate summary          |
| Replay / Audit        | 不写 Memory，只读 Trace                     |

### 11.2.7 Memory Commit 失败时是否降级

是，但不应阻断候选状态提交。

```text
候选 State Commit 成功 + Memory Commit 失败
→ Stage 可继续
→ 标记 memory_commit_degraded
→ Final Output 显示记忆写入不完整
```

---

# 12. 和 Permission / Capability 的关系

## 12.1 权限原则

CLM 必须检查：

```text
谁能提出候选
谁能查看候选
谁能评估候选
谁能修改候选
谁能合并候选
谁能选择候选
谁能废弃候选
谁能将候选写入 Output
谁能将候选摘要写入 Memory
```

它不定义全局权限模型，而是调用 Permission Runtime。

## 12.2 权限表

| 操作                        | 所需权限                                      | 失败处理                                |
| ------------------------- | ----------------------------------------- | ----------------------------------- |
| `propose_candidate`       | Agent 具备当前 Stage 的候选生成能力                  | block candidate，写 Trace             |
| `register_candidate`      | Service / Runtime 具备候选登记权限                | block action，Stage 可继续              |
| `view_candidate`          | Agent 对 candidate_kind/status/scope 有可见权限 | hide from context                   |
| `evaluate_candidate`      | Service Agent 具备 evaluation capability    | skip gate 或 human review            |
| `update_candidate`        | 候选拥有者或授权 Service 可更新                      | block / repair request              |
| `merge_candidates`        | Runtime / Service 具备 merge capability     | human review                        |
| `transition_status`       | CLM + Controller 授权状态转移                   | block transition                    |
| `select_candidate`        | Decision Arbiter / Controller / Human 授权  | block stage completion              |
| `reject_candidate`        | Gate / Controller 授权                      | mark pending_rejection if uncertain |
| `archive_candidate`       | Runtime cleanup capability                | skip archive，写 Trace                |
| `attach_artifact`         | Artifact write permission                 | candidate degraded                  |
| `expose_to_context`       | Context visibility permission             | hide candidate                      |
| `write_candidate_state`   | State Patch permission                    | block patch                         |
| `commit_candidate_memory` | Memory write permission                   | degrade memory only                 |
| `include_in_final_output` | Output reference permission               | block final output candidate ref    |

## 12.3 权限不足处理策略

| 场景                          | 处理                                   |
| --------------------------- | ------------------------------------ |
| 普通 Agent 越权选择候选             | 将其输出降级为 candidate_proposal，不执行选择     |
| Agent 提出不允许的 candidate_kind | block candidate，写候选违规 Trace          |
| Service Agent 无评估权限         | skip gate with reason 或 human_review |
| 候选含敏感内容但要进入上下文              | hide candidate 或 redact              |
| 候选 Patch 无写权限               | block patch，Stage degraded           |
| Final Output 引用未授权候选        | block final output generation        |

---

# 13. 和 Quality Gate 的关系

## 13.1 是否需要 Quality Gate

需要。候选对象是 Quality Gate 的核心输入之一。

CLM 不替代 Quality Gate Arbiter，它负责：

```text
决定哪些候选需要 Gate
构造 Gate Request
接收 Gate Result
根据 Gate Result 请求状态转移
```

## 13.2 Gate 表

| Gate                         | 检查内容                                      | 触发时机            | 失败处理                   |
| ---------------------------- | ----------------------------------------- | --------------- | ---------------------- |
| Candidate Schema Gate        | required fields、candidate_kind、payload 格式 | 候选登记前           | repair / drop          |
| Candidate Completeness Gate  | 是否有摘要、约束、适用范围、来源                          | 候选登记后           | needs_repair           |
| Candidate Duplicates Gate    | 是否重复、近似重复、被包含                             | 批量候选生成后         | merge / supersede      |
| Candidate Comparability Gate | 是否能按同一 criteria 比较                        | 评估前             | normalize / degrade    |
| Candidate Evidence Gate      | 是否有 evidence / claim / assumption         | 评价类 Stage       | block 晋级               |
| Candidate Permission Gate    | 是否越权生成、查看、采纳                              | 登记前 / 输出前       | block                  |
| Candidate Consistency Gate   | 是否与 State、世界观、历史线、角色认知冲突                  | 推演类 / 模拟类 Stage | reject / repair        |
| Candidate Risk Gate          | 是否含高风险、品牌风险、安全风险                          | 红队 / 宣发 / 决策    | no-go / human review   |
| Candidate Selection Gate     | 入选候选是否满足 Stage Goal                       | Stage 完成前       | block stage completion |
| Candidate Output Ref Gate    | 输出引用是否可追踪、可解释、未过期                         | Output 生成前      | block final output     |
| Candidate Memory Gate        | 是否适合写入长期 Memory                           | Stage / Final 后 | skip memory / degrade  |

## 13.3 Gate 失败后系统如何处理

| Gate 结果        | CLM 处理                     | Controller 行为             |
| -------------- | -------------------------- | ------------------------- |
| `passed`       | 允许状态晋级                     | 继续                        |
| `warning`      | 写 warning trace，不阻断        | 继续                        |
| `soft_failed`  | 标记 needs_repair / degraded | 进入 Repair 或降级继续           |
| `hard_failed`  | 标记 rejected / blocked      | 阻断候选晋级                    |
| `no_go`        | 标记 vetoed                  | 阻断 Stage 或请求 human review |
| `inconclusive` | 标记 pending_review          | 暂停候选决策或降级                 |

---

# 14. 和 Trace / Replay / Audit 的关系

## 14.1 记录哪些 Trace

CLM 必须记录：

```text
候选提案来源
候选登记输入和输出
候选 ID 与版本
候选状态转移
候选 Gate 请求和结果
候选权限判断
候选合并 / 拆分 / supersede
候选采纳 / 淘汰理由
候选输出引用
候选 Memory Commit 请求
失败、降级、Repair、Rollback 原因
```

## 14.2 Trace 粒度

推荐三层：

```text
Candidate Operation Trace：单次操作，如 register / transition / merge
Candidate Lifecycle Trace：单个候选完整生命周期
Candidate Set Trace：某 Stage 内候选集合演进
```

## 14.3 Replay 如何复现

Replay 时不重新调用 Agent，而是根据 Trace 重放：

```text
candidate.proposed
candidate.registered
candidate.gate_result
candidate.status_transition
candidate.selected
candidate.archived
```

并校验：

```text
同样输入下状态转移是否一致
候选 ID 是否稳定
候选版本是否一致
输出引用是否可解析
```

## 14.4 Audit 检查什么

```text
是否有未登记候选进入 Output
是否有 rejected 候选进入 Context
是否有越权候选被采纳
是否有缺失 Gate 的候选被 selected
是否有 selected 候选缺少 decision_reason
是否有 Candidate Patch 绕过事务
是否有 Memory 写入了未授权候选
```

## 14.5 Trace Record 示例

```yaml
candidate_lifecycle_trace_record:
  trace_id: "trace_cand_001"
  trace_type: "candidate_lifecycle_operation"
  operation: "register_candidate"

  runtime_scope:
    meeting_id: "meeting_001"
    stage_id: "stage_divergence"
    turn_id: "turn_03"
    agent_id: "agent_creative_02"

  input_refs:
    normalized_output_ref: "norm_out_882"
    message_id: "msg_882"
    policy_ref: "policy.candidate.idea.v1"
    permission_snapshot_ref: "perm_snap_992"

  candidate:
    proposal_id: "cand_prop_001"
    candidate_id: "cand_001"
    candidate_kind: "idea_candidate"
    version: 1
    previous_status: "none"
    next_status: "registered"

  checks:
    schema_check: "passed"
    permission_check: "passed"
    duplicate_check: "warning"
    lifecycle_policy_check: "passed"

  emitted_events:
    - "candidate.proposed"
    - "candidate.registered"

  action_proposals:
    - "act_register_cand_001"

  state_patch_refs:
    - "patch_candidate_add_001"

  decision_reason:
    - "proposal_has_required_fields"
    - "candidate_kind_allowed"
    - "agent_has_propose_permission"

  degradation:
    degraded: false
    reason: null

  created_at: "runtime_timestamp"
```

---

# 15. 异常、失败与降级机制

| 异常情况            | 检测方式                            | 处理方式                                        | 是否中断 | 是否降级 | 是否写 Trace | 是否用户可见 |
| --------------- | ------------------------------- | ------------------------------------------- | ---: | ---: | --------: | -----: |
| 输入缺失            | required input 为空               | block 当前操作；若非关键则 partial                    | 条件中断 |    是 |         是 |     部分 |
| 输出不合规           | schema validation failed        | repair request；失败则 drop                     |    否 |    是 |         是 |    通常否 |
| Message 无法解析    | Normalizer 无 candidate_proposal | 记录 parse_failed；不登记候选                       |    否 |   可选 |         是 |      否 |
| Event 无法处理      | 未知 candidate event              | 交 Event Service 标记 unhandled                | 条件中断 |    是 |         是 |      否 |
| Action 越权       | Permission Runtime denied       | block action                                | 条件中断 |    是 |         是 |     部分 |
| State Patch 冲突  | Conflict Check failed           | rollback / retry transaction / human review | 条件中断 |    是 |         是 |     部分 |
| Context 超预算     | Context Budget Manager 检测       | 压缩候选摘要、减少候选数量                               |    否 |    是 |         是 |      否 |
| Memory 写入失败     | Memory Commit failed            | Stage 继续，标记 memory degraded                 |    否 |    是 |         是 |     部分 |
| Quality Gate 失败 | Gate Arbiter 返回 failed          | reject / repair / degrade / block           | 条件中断 |    是 |         是 |      是 |
| 并发冲突            | 同候选版本被并发更新                      | optimistic lock fail，重试或合并                  | 条件中断 |   可选 |         是 |      否 |
| 权限不足            | Permission Snapshot 不允许         | hide / block / human review                 | 条件中断 |    是 |         是 |     部分 |
| Trace 写入失败      | Trace Store error               | 关键操作不得继续；非关键降级                              | 条件中断 |    是 |     是，若可写 |    通常否 |
| Runtime 超时      | operation timeout               | 操作取消，候选 pending / degraded                  | 条件中断 |    是 |         是 |     部分 |
| 候选重复严重          | duplicate ratio 超阈值             | merge / ask repair / reduce context         |    否 |    是 |         是 |     可选 |
| 候选被污染           | 使用不可见上下文或未来信息                   | reject / rollback / interrupt               |    是 |    是 |         是 |      是 |
| selected 候选缺少证据 | Evidence Gate failed            | block Stage completion                      |    是 |    是 |         是 |      是 |

---

# 16. 数据结构设计

## 16.1 CandidateLifecyclePolicy

```yaml
candidate_lifecycle_policy:
  # runtime/state-persisted
  policy_id: string
  # 策略 ID，供 Stage Contract 引用

  meeting_type: string
  # 适用会议类型，例如 brainstorm / decision_meeting / plot_simulation

  stage_id: string
  # 适用 Stage；也可以为 "*" 表示全局默认

  candidate_kinds:
    - kind: string
      # 候选类型，例如 idea_candidate / decision_option / plot_branch
      required_fields:
        - field: string
          meaning: string
      optional_fields:
        - field: string
          meaning: string
      allowed_sources:
        - "participant_agent"
        - "service_agent"
        - "system"

  lifecycle_graph:
    # state-persisted as policy reference
    allowed_transitions:
      - from: "proposed"
        to: "registered"
        required_checks:
          - "schema_check"
          - "permission_check"
      - from: "registered"
        to: "evaluating"
        required_checks:
          - "candidate_completeness_gate"
      - from: "evaluating"
        to: "shortlisted"
        required_checks:
          - "candidate_evaluation_gate"
      - from: "shortlisted"
        to: "selected"
        required_checks:
          - "selection_gate"
      - from: "*"
        to: "rejected"
        required_checks:
          - "rejection_reason_required"

  visibility_rule_ref: string
  # 候选进入 Context View 时使用的可见性规则

  quality_gate_refs:
    - string
  # 绑定候选级 Gate

  memory_commit_policy_ref: string
  # 哪些候选结果可进入 Memory

  trace_level: "minimal | standard | full"
  # Trace 记录粒度
```

---

## 16.2 CandidateRecord

```yaml
candidate_record:
  # state-persisted
  candidate_id: string
  # 候选唯一 ID

  candidate_kind: string
  # 候选类型

  status: string
  # 当前生命周期状态：registered / evaluating / selected / rejected 等

  version: number
  # 当前版本号

  title: string
  # 候选短标题，用于 Context 和 Output

  summary: string
  # 候选摘要，进入 Context 时优先使用

  payload_ref: string
  # 候选完整内容引用；大内容放 Artifact Store

  source:
    # trace/state-persisted
    meeting_id: string
    stage_id: string
    turn_id: string
    agent_id: string
    message_id: string
    event_id: string

  lineage:
    # state-persisted / trace
    parent_candidate_ids:
      - string
    derived_from_candidate_ids:
      - string
    supersedes_candidate_ids:
      - string

  evidence_refs:
    # state-persisted, memory optional
    - string

  assumption_refs:
    # state-persisted, memory optional
    - string

  evaluation_refs:
    # state-persisted
    - string

  decision:
    # state-persisted after selected/rejected
    decision_status: "none | selected | rejected | archived | merged"
    decision_reason: string
    decided_by: string
    decided_at: string

  visibility:
    # context-state-persisted
    scope: "private | stage_scope | meeting_scope | output_visible"
    visible_to_agent_ids:
      - string
    hidden_reason: string

  quality:
    # state-persisted / trace
    gate_status: "not_checked | passed | warning | failed | no_go"
    degraded: boolean
    warnings:
      - string

  trace_refs:
    # trace-only references
    - string
```

---

## 16.3 CandidateLifecycleDecision

```yaml
candidate_lifecycle_decision:
  # trace-only + state-persisted if impacts State
  decision_id: string
  # 本次生命周期决策 ID

  operation: string
  # register / transition / merge / select / reject / archive

  target_candidate_ids:
    - string
  # 被操作的候选

  previous_status: string
  # 操作前状态

  next_status: string
  # 操作后状态

  decision_source: "clm | quality_gate | controller | decision_arbiter | human"
  # 决策来源

  decision_reason:
    - string
  # 可解释原因

  required_checks:
    - string
  # 本次操作要求的检查

  check_results:
    - check: string
      result: "passed | warning | failed"
      reason: string

  action_proposal_ref: string
  # 对应 Action Proposal

  state_patch_proposal_ref: string
  # 对应 State Patch Proposal

  emitted_event_refs:
    - string

  controller_instruction:
    instruction: string
    reason: string

  persistence:
    runtime_only: false
    state_persisted: true
    memory_persisted: false
    trace_only: false
```

---

## 16.4 CandidateContextSlice

```yaml
candidate_context_slice:
  # runtime-only, context-state reference optional
  slice_id: string
  meeting_id: string
  stage_id: string
  agent_id: string

  candidate_refs:
    - candidate_id: string
      version: number
      status: string
      summary: string
      visibility_reason: string

  excluded_candidates:
    - candidate_id: string
      reason: "permission_denied | rejected | archived | over_budget | cognitive_boundary"

  budget:
    max_candidates: number
    used_candidates: number
    max_tokens: number
    estimated_tokens: number

  generated_for_invocation_id: string
  trace_ref: string
```

---

# 17. API / Interface 设计

| API                                    | 输入                                                   | 输出                                  | 调用方                                  | 失败处理                              |
| -------------------------------------- | ---------------------------------------------------- | ----------------------------------- | ------------------------------------ | --------------------------------- |
| `load_candidate_lifecycle_policy(...)` | meeting_type, stage_template, instance_override      | CandidateLifecyclePolicy            | Controller / Manifest Compiler       | 缺失 required policy 则阻断 Stage      |
| `extract_candidate_proposals(...)`     | normalized_agent_output, message_ref, stage_contract | CandidateProposalBatch              | Agent Output Normalizer / Controller | 无候选则返回 empty，不报错                  |
| `validate_candidate_proposal(...)`     | proposal, policy, permission_snapshot                | ValidationResult                    | CLM 内部 / Action Pipeline             | failed 则 repair / drop / block    |
| `register_candidate(...)`              | proposal, trace_context, state_ref                   | ActionProposal + StatePatchProposal | Controller                           | Patch 失败则 rollback                |
| `transition_candidate_status(...)`     | candidate_id, target_status, reason, checks          | LifecycleTransitionResult           | Controller / Gate Arbiter            | 非法转移则 block                       |
| `request_candidate_quality_gates(...)` | candidate_record, gate_policy                        | QualityGateRequest[]                | CLM / Controller                     | Gate 不可用则 degraded 或 human review |
| `build_candidate_context_slice(...)`   | agent_id, candidate_set, visibility_rule, budget     | CandidateContextSlice               | Agent Invocation Gateway             | 超预算则压缩或降级                         |
| `merge_candidate_set(...)`             | candidate_set, merge_policy                          | CandidateMergePlan                  | Controller / Convergence Stage       | 冲突则 human review                  |
| `freeze_selected_candidates(...)`      | candidate_ids, decision_result                       | StatePatchProposal + OutputRefs     | Decision Stage / Final Stage         | 缺 Gate 则 block                    |
| `archive_unselected_candidates(...)`   | candidate_set, archive_policy                        | ArchivePatchProposal                | Stage Runtime                        | Archive 失败不阻断，写 Trace             |
| `generate_candidate_output_refs(...)`  | selected_candidates, output_contract                 | CandidateOutputBlock                | Output Generator                     | 引用不完整则 block output               |
| `audit_candidate_lifecycle(...)`       | trace_context, candidate_registry                    | AuditResult                         | Trace Replay Audit / Tests           | 发现违规则输出 audit finding             |

---

# 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                                     | 特殊规则                             | 输出影响                                                          |
| ------ | ---------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------- |
| 创意推进   | 管理创意候选从发散到收敛                                               | 发散阶段不早评判；收敛阶段必须去重、聚类、筛选          | Final 输出 selected ideas、rejected clusters、selection rationale |
| 方案评审   | 管理方案候选、改进候选、风险缓解候选                                         | 候选必须绑定 criteria、risk、evidence    | 输出方案评分、缺陷、修复建议、采纳状态                                           |
| 红队挑战会议 | 管理攻击路径候选、风险候选、防御候选                                         | 高风险候选可能 hidden；必须经过 Risk Gate    | 输出 risk-ranked candidates 和 mitigation refs                   |
| 剧情推演   | 管理剧情分支候选、角色行动候选、后果候选                                       | 必须通过 timeline / consistency Gate | 输出被采纳剧情分支及未采纳分支理由                                             |
| 决策会议   | 管理 decision options 和 trade-off candidates                 | 选项必须可比较，criteria 必须一致            | 输出 selected option、backup option、rejection reasons            |
| 历史人物扮演 | 管理人物观点候选、行动候选                                              | 不允许历史越界、后见之明越界                   | 输出符合时代认知的候选行动和解释                                              |
| 沙盒推演   | 管理行动候选、环境事件候选、后果候选                                         | 候选采纳后才可进入 World State Patch      | 输出 action → consequence → state diff 引用                       |
| 头脑风暴   | 管理大量 idea candidates                                       | 强去重、聚类、保留多样性，不早筛                 | 输出 idea clusters、top candidates、wildcards                     |
| 小说人物模拟 | 管理角色行为候选、对话候选、心理反应候选                                       | 必须遵守人物认知边界和章节时间线                 | 输出 selected behavior candidate 与 character rationale          |
| 宣发方案评价 | 管理 campaign candidates、risk candidates、revision candidates | 必须证据绑定、品牌风险 Gate、No-Go Gate      | 输出推荐方案、禁用方案、风险说明、修订候选                                         |

最依赖 CLM 的会议类型：

```text
头脑风暴
创意推进
决策会议
剧情推演
沙盒推演
小说人物模拟
方案评审
宣发方案评价
```

原因是这些会议都存在多候选竞争、筛选、收敛和解释需求。

---

# 19. 运行示例

## 19.1 正常路径：头脑风暴 Stage 生成并筛选创意候选

### 输入

```yaml
meeting_type: "brainstorm"
stage_id: "stage_divergence"
agent_id: "agent_creative_01"
latest_agent_output:
  text: "我提出三个方向：1. AI 角色访谈；2. 反向头脑风暴；3. 用户旅程剧场。"
```

### 当前 Stage

```text
Stage: Divergence
目标：生成尽可能多且多样的创意候选
候选类型：idea_candidate
要求：不评价、不收敛、不淘汰，只登记与去重
```

### 触发原因

```text
Agent 输出后，Normalizer 提取到 3 个 candidate_proposal。
```

### 模块处理过程

```text
1. 校验 candidate_kind = idea_candidate，允许。
2. 校验每个候选有 title + summary，允许。
3. 生成 candidate_id：cand_001 / cand_002 / cand_003。
4. 检查重复，无严重重复。
5. 生成 register_candidate Action Proposal。
6. 生成 candidate_registry.add State Patch Proposal。
7. 发布 candidate.registered Event。
8. 请求 Context Refresh，让后续 Agent 不重复生成相同候选。
```

### 输出对象

```yaml
created_candidates:
  - candidate_id: "cand_001"
    title: "AI 角色访谈"
    status: "registered"
  - candidate_id: "cand_002"
    title: "反向头脑风暴"
    status: "registered"
  - candidate_id: "cand_003"
    title: "用户旅程剧场"
    status: "registered"

controller_instruction:
  instruction: "continue_stage"
  next_steps:
    - "commit_candidate_registry_patch"
    - "refresh_context_view"
```

### 对 Controller 的影响

```text
Controller 继续 Divergence Stage，不进入评价。
```

### 对 State / Memory / Trace 的影响

```text
Stage State：新增 3 个 CandidateRecord。
Memory：不写入长期 Memory。
Trace：记录候选来源、登记、去重结果。
```

### 最终结果

```text
Stage 继续执行，后续 Agent 会看到已登记候选摘要，从而减少重复。
```

---

## 19.2 异常 / 冲突 / 降级路径：剧情推演中候选使用未来信息

### 输入

```yaml
meeting_type: "plot_simulation"
stage_id: "stage_next_event_candidates"
agent_id: "agent_character_A"
latest_agent_output:
  text: "角色 A 决定刺杀 B，因为他知道 B 在三章后会背叛他。"
```

### 当前 Stage

```text
Stage: Next Event Candidate Generation
目标：基于当前章节状态生成下一步剧情候选
候选类型：plot_branch_candidate
约束：角色不可使用未来章节信息
```

### 触发该模块的原因

```text
Normalizer 提取到 plot_branch_candidate。
CLM 检测到候选理由中引用了未来事件。
```

### 模块处理过程

```text
1. 候选提案字段完整，schema 通过。
2. Permission Check 通过：该 Agent 可提出剧情候选。
3. Cognitive Boundary Gate 失败：使用未来信息。
4. Timeline Consistency Gate 失败：引用三章后事件。
5. CLM 不登记为可用候选，而是生成 blocked candidate trace。
6. 返回 repair_required：要求重新生成不使用未来信息的候选。
7. 若 repair 不可用，则 Stage degraded。
```

### 输出对象

```yaml
candidate_lifecycle_response:
  status: "blocked_with_repair_required"

  blocked_candidate:
    proposal_id: "cand_prop_019"
    reason:
      - "future_knowledge_violation"
      - "timeline_boundary_violation"

  emitted_events:
    - event_type: "candidate.validation_failed"
    - event_type: "candidate.boundary_violation_detected"

  quality_gate_results:
    - gate: "cognitive_boundary_gate"
      result: "failed"
    - gate: "timeline_consistency_gate"
      result: "failed"

  controller_instruction:
    instruction: "repair_required"
    repair_target: "agent_character_A"
    fallback: "degrade_stage_if_repair_fails"
```

### 对 Controller 的影响

```text
Controller 插入 Repair Loop。
若修复成功，继续 Stage。
若修复失败，Stage 标记 degraded，并排除该候选。
```

### 对 State / Memory / Trace 的影响

```text
State：不写入正式 Candidate Registry，只写 rejected / blocked candidate ref。
Memory：不写入长期 Memory。
Trace：记录违规候选、Gate 失败原因、修复请求。
```

### 最终结果

```text
未来信息没有污染剧情候选集合。
Final Output 若需要，可显示本 Stage 存在一次认知边界降级。
```

---

# 20. MVP 版本设计

## 20.1 MVP 必须实现

```text
1. CandidateProposal → CandidateRecord 登记
2. candidate_id / version / status 基础管理
3. 基础状态流转：registered / selected / rejected / archived
4. Stage Candidate Registry
5. 候选 required fields 校验
6. 候选来源 lineage：agent_id / message_id / stage_id / turn_id
7. 候选不能直接写正式业务 State
8. 候选进入 Stage Output 必须使用 candidate_ref
9. 候选 Trace 记录
10. 与 Quality Gate Arbiter 的最小集成：passed / failed / skipped_with_reason
```

## 20.2 MVP 可以不做

```text
1. 高级语义去重
2. 自动聚类
3. 多 Timeline 分支候选
4. 复杂合并 / 拆分
5. 跨会议候选复用
6. 候选相似度模型
7. 可视化候选图谱
8. 自动最优候选选择
9. 高级权限矩阵
10. 多版本复杂回滚
```

## 20.3 MVP 数据结构

```yaml
candidate_record_mvp:
  candidate_id: string
  candidate_kind: string
  status: "registered | selected | rejected | archived"
  title: string
  summary: string
  source:
    meeting_id: string
    stage_id: string
    turn_id: string
    agent_id: string
    message_id: string
  gate_status: "not_checked | passed | failed | skipped_with_reason"
  decision_reason: string
  trace_refs:
    - string
```

```yaml
stage_candidate_registry_mvp:
  meeting_id: string
  stage_id: string
  candidates:
    - candidate_id: string
      status: string
      candidate_kind: string
```

```yaml
candidate_lifecycle_event_mvp:
  event_id: string
  event_type: "candidate.registered | candidate.selected | candidate.rejected | candidate.archived"
  candidate_id: string
  stage_id: string
  reason: string
```

## 20.4 MVP Runtime 流程

```text
Agent Output
→ Normalizer 提取 candidate_proposals
→ CLM 校验 required fields
→ CLM 生成 CandidateRecord
→ CLM 生成 candidate_registry.add Patch Proposal
→ State Pipeline Commit
→ Quality Gate skipped / passed / failed 标记
→ Controller 在 Stage 完成前选择 selected candidate
→ CLM 生成 candidate_output_refs
→ Output Generator 引用 selected candidates
→ Trace Record
```

## 20.5 MVP 验收标准

```text
1. Agent 输出不能直接进入 Final Output，必须先成为 CandidateRecord。
2. 每个 CandidateRecord 都能追溯到 agent_id、message_id、stage_id。
3. rejected candidate 不会进入后续 Agent Context。
4. selected candidate 必须能出现在 Stage Output 的 candidate_refs 中。
5. 缺少 required fields 的候选不会登记为有效候选。
6. Candidate 状态变化必须有 trace。
7. 候选 Registry 写入必须通过 State Patch Pipeline。
8. 至少支持头脑风暴、决策会议、剧情推演三类会议。
```

---

# 21. 完整版扩展方向

| 扩展方向            | 说明                                                            |
| --------------- | ------------------------------------------------------------- |
| 并发              | 多 Agent 并发提出候选，CLM 使用 optimistic lock 和候选批处理事务                |
| 分支 Timeline     | 剧情、沙盒、小说模拟中支持 branch_candidate_set 和 timeline_candidate_scope |
| 多候选方案           | 支持候选组合、候选依赖、候选互斥、候选包                                          |
| 回滚              | selected candidate 触发错误后可回滚到 shortlisted 或 registered         |
| 权限系统            | 支持按 agent、role、stage、candidate_kind 的细粒度权限                    |
| 可视化调试           | 展示候选生命周期图、状态转移、Gate 结果、合并链                                    |
| Replay          | 从 Trace 重放候选生成、登记、筛选、采纳全过程                                    |
| 审计              | 检查候选是否越权进入 State / Output / Memory                            |
| 质量门禁            | 候选级多 Gate 编排和门禁优先级                                            |
| Memory Commit   | 自动总结高价值候选模式进入长期 Memory                                        |
| Trace 压缩        | 长会议中压缩候选 Trace，只保留关键转移                                        |
| Artifact 管理     | 大型候选内容、附件、图表进入 Artifact Store                                 |
| Runtime Patch   | 运行中调整候选策略后做 Impact Analysis                                   |
| Impact Analysis | 分析候选状态变更对 Stage、Output、Memory 的影响                             |
| 候选评分矩阵          | 对 decision options 建立多 criteria score matrix                  |
| 候选冲突图           | 和 Issue Conflict Decision Registry 协作，维护冲突候选图                 |
| 候选遗传 / 变体       | 创意推进中支持 candidate mutation、variant、offspring                  |
| 候选冷启动模板         | 不同会议类型可预置 candidate_schema_template                           |

---

# 22. 工程落地建议

## 22.1 它应该是什么

推荐定位：

```text
Runtime Component + Policy Service + Candidate Registry Adapter
```

不建议设计成纯 Agent。

原因：

```text
候选生命周期涉及协议、状态、权限、事务、Trace，必须是确定性 Runtime 组件。
```

可以调用 Service Agent，但自身不是 Participant Agent。

## 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务，可作为 Runtime 内部模块。
```

完整版：

```text
如果候选量大、需要跨会议复用、可视化图谱、复杂检索，可以拆成独立 Candidate Service。
```

## 22.3 是否需要持久化

需要分层持久化：

| 内容                         | 持久化位置                         |
| -------------------------- | ----------------------------- |
| Candidate Policy           | Template Store                |
| Candidate Record           | Stage State / Meeting State   |
| Candidate Payload 大内容      | Artifact Store                |
| Candidate Trace            | Trace Store                   |
| Candidate Summary          | Memory System                 |
| Candidate Visibility Index | Context State / Runtime Cache |
| 临时 Proposal                | Runtime Cache                 |

## 22.4 是否需要缓存

需要。

```text
candidate_context_slice
candidate_similarity_index
candidate_visibility_index
candidate_set_summary
candidate_gate_status_cache
```

## 22.5 是否需要事件驱动

需要。推荐事件驱动 + Controller 调用混合模式：

```text
Controller 主动调用关键 API
CLM 发布 candidate.* events
Event Service 分发给 Quality Gate / Context Manager / Trace
```

## 22.6 是否需要事务

需要。

以下操作必须事务化：

```text
register_candidate
transition_candidate_status
merge_candidates
select_candidate
freeze_candidate_version
archive_candidate_batch
```

## 22.7 是否需要异步执行

MVP 中核心登记同步执行。

完整版中以下操作可异步：

```text
候选相似度检测
候选聚类
复杂 Gate
跨会议 Memory 检索
可视化索引更新
Trace 压缩
```

## 22.8 是否需要测试桩

需要，至少包括：

```text
FakeCandidatePolicyStore
FakePermissionRuntime
FakeStatePatchPipeline
FakeQualityGateArbiter
FakeContextManager
FakeTraceStore
FakeArtifactStore
```

## 22.9 是否需要可视化 Debug

完整版需要。

Debug 面板应展示：

```text
Stage Candidate Set
Candidate Lifecycle Graph
Candidate Status Timeline
Candidate Source Message
Candidate Gate Result
Candidate Visibility Scope
Candidate Merge / Supersede Chain
Candidate Output Ref
Candidate Memory Commit Status
```

## 22.10 推荐工程结构

```text
/modules/candidate-lifecycle-manager/
  index.ts
  types.ts
  runtime.ts
  policy.ts
  validator.ts
  registry.ts
  lifecycle-graph.ts
  proposal-extractor.ts
  transition.ts
  merge.ts
  visibility.ts
  context-slice.ts
  gate-adapter.ts
  permission-adapter.ts
  state-patch-adapter.ts
  memory-adapter.ts
  artifact-adapter.ts
  trace.ts
  audit.ts
  errors.ts
  tests/
    candidate-registration.test.ts
    candidate-transition.test.ts
    candidate-visibility.test.ts
    candidate-gate.test.ts
    candidate-state-patch.test.ts
    candidate-replay.test.ts
```

---

# 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                              |
| ----------------------------------------- | ---: | --------------------------------------------------------------- |
| Stage-driven                              |    是 | 候选策略由 Stage Contract 加载，候选生成、筛选、采纳都绑定 Stage                     |
| Controller 轻量调度                           |    是 | Controller 调用 CLM，CLM 返回 instruction，不让 Controller 硬编码候选逻辑      |
| Service / Participant 分离                  |    是 | Participant Agent 只能提出候选；Service / Runtime 管登记、Gate、状态          |
| Agent Output 不直写 State                    |    是 | Agent Output 只能转为 Candidate Proposal，再进 Action / Patch Pipeline |
| Message / Event / Action / State Patch 分层 |    是 | 明确 Candidate Message、Event、Action、Patch 的转换链                    |
| Context 动态刷新且不污染                          |    是 | CLM 提供 candidate_context_slice 和可见性过滤                           |
| Permission / Capability 受控                |    是 | 候选生成、查看、评估、选择、输出引用都需权限                                          |
| Quality Gate 过程化                          |    是 | 候选登记、评估、选择、输出前均可触发 Gate                                         |
| Trace / Replay 可用                         |    是 | 候选全生命周期都有 Trace，可重放和审计                                          |
| Memory Commit 受控                          |    是 | CLM 只生成 Memory Commit Request，不直接写 Memory                       |
| 可降级、可中断、可回滚                               |    是 | Gate 失败、越权、冲突、污染可 repair / degrade / interrupt / rollback       |
| 可工程落地                                     |    是 | 提供 API、数据结构、状态流转、测试桩和工程目录                                       |
