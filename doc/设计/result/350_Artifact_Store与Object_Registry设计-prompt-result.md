已基于附件中的总体框架、核心设计原则模块、服务型 Agent 设计约束来展开：框架强调 Controller 严格执行 Stage 流程、Agent 不主动驱动会议、最后 Stage Output 形成 Final Result；核心原则模块强调原则应转成可执行 Policy / Rule / Contract / Gate；服务型 Agent 文档也明确 State Manager 是唯一可信写状态入口。  

# 350_Artifact Store与Object Registry设计 模块设计文档

---

## 1. 模块一句话定义

**Artifact Store 与 Object Registry 是 Multi-Agent Meeting Runtime 中用于持久化、索引、引用、追踪和治理所有结构化产物与运行时对象的系统级存储与注册模块，它解决 Agent / Stage / Event / State / Memory / Output 之间“产物不可追踪、对象不可引用、上下文易污染、Replay 不可复现”的问题。**

更准确地说：

```text
Artifact Store 负责保存“内容产物”
Object Registry 负责管理“对象身份、引用关系、生命周期、权限、版本和溯源”
```

它不是 Agent，不是 Message System，不是 Memory System，也不是 State Manager，而是 Runtime 中所有可持久化对象的“对象身份层 + 产物存储层 + 引用协议层”。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Artifact Store / Object Registry 的后果                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------ |
| 流程控制问题                        | Stage Output、Turn Output、候选方案、评分表、证据包、风险清单等只能散落在消息文本里，Controller 无法稳定判断 Stage 是否具备完成条件。          |
| Agent 输出不可控问题                 | Agent 可以在自然语言中声称“我生成了最终结论”“我更新了状态”“我引用了某证据”，但系统没有对象级记录来验证这些产物是否存在、是否合法、是否可见。                     |
| State 污染问题                    | 大段自然语言、临时草稿、无效候选、失败输出直接写入 State，导致 State 变成历史聊天堆积，而不是受控结构。                                       |
| Message / Event / Action 混乱问题 | Message 中夹杂候选方案、文件、证据、状态修改、最终结论，Event 无法准确指向对象，Action 也无法对具体对象执行 promote、archive、merge、rollback。 |
| Context 污染问题                  | Agent Invocation 时只能把完整历史文本塞进 Context，无法按 object_ref、visibility、stage_scope、evidence_scope 精准裁剪。 |
| Trace / Replay 不可用问题          | Replay 时找不到当时的输入对象、输出对象、证据对象、状态补丁对象、质量门禁对象；只能重放文本，无法重放 Runtime 决策。                               |
| 质量门禁缺失问题                      | Quality Gate 无法检查“这个结论引用了哪些 artifact”“这个评分表是否来自合法 Stage”“这个文件是否已通过 schema 校验”。                   |
| 工程扩展困难问题                      | 后续要支持文件、图表、评审矩阵、证据包、候选方案、多版本输出、分支 Timeline、回滚、审计时，没有统一对象模型。                                      |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Artifact Store / Object Registry 的解决方式                                                       |
| ---------------------- | -------------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 将 Agent 输出中的候选、证据、决策、风险、图表、文件等注册为结构化 Artifact，并用 object_ref 进入 Runtime。                      |
| Agent 自主性 vs 系统可控性     | Agent 可以生成内容，但内容必须先注册、校验、授权、引用，不能直接修改 State 或 Final Output。                                  |
| 流程灵活性 vs 状态一致性         | Stage 可以产生多种产物，但 State 只保存 artifact_ref / object_ref，不直接保存未经治理的内容。                           |
| 上下文充分性 vs 认知隔离         | Context Manager 按 object metadata、visibility、stage_scope、permission、budget 选择对象引用，而不是暴露全部历史。 |
| 并发执行 vs 事务安全           | 并发 Turn / Agent 输出先进入 registry pending 状态，再由冲突检查与事务提交决定是否进入 State。                           |
| 质量判断 vs Controller 轻量化 | Controller 不判断 artifact 是否可信，只根据本模块与 Quality Gate 返回的 status 推进、阻断、降级或修复。                    |
| Replay 可复现 vs 存储成本     | Registry 保存对象元数据、hash、版本、来源、决策，Artifact Store 保存必要内容或内容引用，支持压缩与冷存储。                          |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        |   是否属于 | 说明                                                                        |
| ------------------------- | -----: | ------------------------------------------------------------------------- |
| Runtime Kernel 层          |      是 | Kernel 需要统一对象 ID、引用、生命周期、事务边界。                                            |
| Controller 层              |   间接属于 | Controller 调用它注册、解析、查询对象，但不内置对象治理逻辑。                                      |
| Protocol 层                |      是 | object_ref、artifact_ref 是 Message / Event / Action / State Patch 的通用协议字段。 |
| Message / Event 层         |      是 | Message 和 Event 都可以携带 object_ref，但不直接携带大对象内容。                             |
| Agent Invocation 层        |      是 | Agent 输入 Context View 需要通过 Registry 解析可见 artifact。                        |
| State Management 层        |      是 | State 只保存对象引用，不直接写 artifact payload。                                      |
| Context Management 层      |      是 | Context Refresh 依赖 Registry 元数据做裁剪、去重、权限过滤。                               |
| Memory 层                  |      是 | Memory Commit 需要判断哪些 artifact 可转入长期记忆。                                    |
| Quality Gate 层            |      是 | Gate 需要校验 artifact schema、provenance、evidence、visibility、hash。            |
| Trace / Audit 层           |      是 | Replay 依赖对象版本、hash、输入输出引用和决策记录。                                           |
| Permission / Capability 层 |      是 | 对象读写、注册、promote、redact、export 都需要权限。                                      |
| Artifact / Object Store 层 | 是，核心定位 | 本模块就是该层的核心实现。                                                             |

### 3.2 和核心对象的关系

| 对象                               | 关系                                                                                                                         |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 调用本模块创建 meeting object namespace、注册 artifact、查询 object_ref、请求 promote / archive / resolve；Controller 不直接读写底层存储。 |
| Runtime Kernel                   | Kernel 依赖 Registry 提供全局对象 ID、事务边界、引用一致性、版本快照。                                                                              |
| Stage Runtime                    | Stage 启动前解析 required_artifacts；Stage 执行中产生 stage-scoped artifacts；Stage 完成前将合格 artifact promoted 为 Stage Output 引用。        |
| Turn Runtime                     | Turn Mode 中为每轮生成 turn_artifact_set、candidate_object_set；可做去重、合并、冲突检测。                                                      |
| Agent Invocation Gateway         | 调用前通过 Registry 获取可见 artifact_refs；调用后将 Agent 输出中的可保存内容交给本模块注册。                                                             |
| Agent Output Normalizer          | Normalizer 抽取 candidate_artifact / object_claim；本模块负责注册、校验、存储和分配 object_id。                                                |
| Message System                   | Message 只携带 artifact_ref / object_ref；本模块不决定 Message Routing，但提供可见性元数据。                                                    |
| Event Service                    | 本模块发布 artifact.created、object.registered、object.promoted、object.conflict_detected 等事件；Event Service 负责入队和分发。               |
| Action Pipeline                  | Action 可以指向 object_ref，例如 promote_artifact、link_evidence、redact_artifact；本模块校验对象存在性与生命周期。                                  |
| State Management Agent           | 本模块不直接写 State，只生成 state_patch_proposal，由 State Management Agent 事务提交。                                                      |
| Memory System                    | Memory System 可从 artifact 生成 memory_commit_request；本模块提供 source refs、hash、summary、retention metadata。                      |
| Context Manager                  | Context Manager 通过 Registry 查询对象可见性、大小、类型、摘要、引用关系，构建 Context View。                                                         |
| Quality Gate Arbiter             | Gate Arbiter 调用本模块校验 artifact schema、证据链、对象冲突、可见性、完整性。                                                                     |
| Trace Replay Audit               | Trace 记录每次 register、resolve、promote、merge、rollback、redact 的输入输出和 hash；Replay 时按 refs 复现。                                   |
| Permission Runtime               | 所有对象读写、导出、promote、长期保存、跨 Stage 可见都需要 Permission Runtime 判断。                                                                |
| Artifact Store / Object Registry | Artifact Store 保存内容；Object Registry 保存身份、索引、关系、版本、权限、生命周期。                                                                 |

---

## 4. 模块核心职责

| 职责                | 说明                                                                                 | 输入                                                     | 输出                                           | 触发时机                                  | 下游影响                                        |
| ----------------- | ---------------------------------------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------- | ------------------------------------- | ------------------------------------------- |
| 创建对象命名空间          | 为每个 Meeting 创建独立 object namespace，避免跨会议引用污染。                                       | meeting_id, meeting_type, template_config              | object_namespace                             | Meeting 创建时                           | Runtime Kernel、State、Trace 使用统一命名空间。        |
| 注册 Artifact       | 将 Agent / Stage / Service 产生的结构化产物注册为 artifact。                                    | normalized_output, artifact_candidate, trace_context   | artifact_ref, object_record                  | Agent 输出后、Stage 输出后、Service Agent 输出后 | Message / Event / State Patch 可引用 artifact。 |
| 注册 Runtime Object | 为 Message、Event、Action、State Patch、Context View、Quality Report 等运行时对象生成 object_id。 | runtime_object, object_type, source_ref                | object_ref                                   | 任意 Runtime 对象创建时                      | Trace / Replay 可定位对象。                       |
| 校验对象 Schema       | 检查 artifact payload 是否符合 object_contract。                                          | artifact_candidate, object_schema, meeting_type_policy | validation_result                            | 注册前、promote 前                         | 失败则 block / repair / degrade。               |
| 管理对象生命周期          | pending、validated、committed、promoted、archived、redacted、invalidated。                | object_ref, lifecycle_action                           | lifecycle_result                             | Stage 完成前、Final 输出前、Rollback 时        | 决定对象能否进入 State / Memory / Output。           |
| 维护对象关系图           | 记录 artifact 与 message、event、action、state_patch、memory、output 的引用关系。                | object_refs, relation_type                             | object_relation_record                       | Message/Event/Action 生成后              | 支持 Impact Analysis、Replay、Audit。            |
| 生成引用摘要            | 为大对象生成 compact summary，用于 Context Budget。                                          | artifact_ref, budget_policy                            | artifact_summary_ref                         | Context Refresh 前                     | Agent 输入不被大对象污染。                            |
| 权限与可见性标注          | 为对象写入 visibility_scope、read/write/promote/export policy。                           | permission_snapshot, stage_policy, object_metadata     | access_control_metadata                      | 注册时、Stage 切换时                         | 防止认知越界、历史越界、证据越界。                           |
| 对象去重与冲突检测         | 基于 content_hash、semantic_key、object_key、stage_scope 检测重复或冲突。                       | artifact_candidate, existing_registry                  | dedupe_result, conflict_result               | 并发输出后、Turn 收敛前                        | 触发 merge、reject、human review 或 degraded。    |
| 产物提升 Promote      | 将临时 artifact 提升为 Stage Output / Decision Candidate / Final Evidence。               | artifact_ref, promote_policy                           | promote_result, state_patch_proposal         | Stage 完成前、Final Output 前              | State 只保存 promoted refs。                    |
| 产物撤销 / 回滚         | 在 Gate 失败、权限变更、冲突发现后撤销对象有效性。                                                       | object_ref, rollback_reason                            | invalidation_result, rollback_patch_proposal | Quality Gate 失败、Transaction rollback  | 避免污染 State / Memory。                        |
| Trace 快照记录        | 记录对象注册、校验、权限、版本、hash、引用关系、失败原因。                                                    | operation_context, input_refs, output_refs             | trace_record                                 | 每次模块调用后                               | Replay / Audit 可复现。                         |

---

## 5. 模块不负责什么

| 不负责事项               | 应交给谁                                   | 边界说明                                                                      |
| ------------------- | -------------------------------------- | ------------------------------------------------------------------------- |
| 不负责主持会议流程           | Meeting Controller                     | 本模块只返回 object_status、controller_instruction、patch_proposal，不决定 Stage 主流程。 |
| 不负责生成业务观点           | Participant Agent                      | Artifact 是产物载体，不是发言者。                                                     |
| 不负责解析自然语言语义         | Agent Output Normalizer                | Normalizer 抽取 artifact_candidate，本模块注册和治理。                                |
| 不负责 Message Routing | Message System                         | 本模块提供 visibility metadata，但不决定消息路由策略。                                     |
| 不负责 Event 调度        | Event Service                          | 本模块发布 event proposal，Event Service 负责入队、分发、优先级。                           |
| 不负责 Action 业务含义裁决   | Action Pipeline                        | 本模块只校验 action 指向的 object 是否存在、可操作、可见。                                     |
| 不负责直接写 State        | State Management Agent                 | 本模块只能生成 State Patch Proposal。                                             |
| 不负责长期记忆策略           | Memory System / Memory Commit Pipeline | 本模块提供 artifact source 和 retention metadata，不直接决定长期记忆内容。                   |
| 不负责最终报告表达           | Output Synthesizer                     | 本模块提供对象和引用，Output Synthesizer 负责用户可读表达。                                   |
| 不负责所有文件存储细节         | 底层 Blob/File Storage                   | 本模块抽象存储接口，MVP 可用本地文件或数据库。                                                 |
| 不负责安全合规终审           | Permission Runtime / Quality Gate      | 本模块调用权限与 Gate，不替代它们。                                                      |

MVP 不做复杂对象图查询、语义相似去重、跨 Meeting artifact 复用、分布式事务、可视化对象 DAG，但接口要预留。

---

## 6. 核心概念与数据对象

| 概念                | 定义                                                                             | 作用                                      | 生命周期                                                         |        是否入 State | 是否入 Memory |    是否进入 Trace |         是否用户可见 |
| ----------------- | ------------------------------------------------------------------------------ | --------------------------------------- | ------------------------------------------------------------ | ---------------: | ---------: | ------------: | -------------: |
| Artifact          | 可被引用、校验、存储的内容产物，如候选方案、评分表、证据包、文件、图表、Stage Output。                              | Runtime 内容载体                            | pending → validated → committed/promoted → archived/redacted |           只入 ref |      可选摘要入 |             是 | 取决于 visibility |
| Artifact Payload  | Artifact 的实际内容，可能是 JSON、Markdown、文件、表格、图像、向量摘要。                                | 保存内容本体                                  | 随 Artifact 存储策略                                              |                否 |     一般不直接入 | 保存 hash / ref |           部分可见 |
| Artifact Ref      | 指向 Artifact 的轻量引用。                                                             | Message / Event / State / Context 使用    | 与 Artifact 同步                                                |                是 |          是 |             是 |             可见 |
| Object Record     | Registry 中的对象元数据记录。                                                            | 记录类型、来源、版本、权限、生命周期                      | 从创建到归档                                                       |            可保存索引 |          否 |             是 |          一般不可见 |
| Object Ref        | 指向任意 Runtime Object 的统一引用。                                                     | 跨模块引用 Message、Event、Action、Patch、Report | 与对象同生命周期                                                     |                是 |         可选 |             是 |          通常不可见 |
| Object Namespace  | Meeting 级对象命名空间。                                                               | 防止跨会议对象串用                               | Meeting 生命周期                                                 |                是 |          否 |             是 |            不可见 |
| Object Contract   | 某类对象的 schema、必填字段、权限、生命周期规则。                                                   | 注册与 Gate 校验                             | Template / Manifest 生命周期                                     |       可入配置 State |          否 |             是 |            不可见 |
| Object Relation   | 对象之间的边，如 derived_from、cited_by、supports、conflicts_with、promoted_to。            | 形成 provenance graph                     | 持久化到归档                                                       |             可入索引 |       可选摘要 |             是 |           部分可见 |
| Artifact Version  | 同一 artifact 的版本记录。                                                             | 支持修订、回滚、审计                              | 版本永久或按 retention                                             |   保存 current ref |          否 |             是 |           部分可见 |
| Content Hash      | 内容哈希。                                                                          | 去重、防篡改、Replay 校验                        | 与版本绑定                                                        |     可入 State ref |          否 |             是 |            不可见 |
| Lifecycle State   | 对象状态：pending、validated、committed、promoted、archived、redacted、invalidated。       | 控制对象能否进入 State / Output / Memory        | 随对象变化                                                        |                是 |          否 |             是 |          可转为摘要 |
| Visibility Scope  | 对象可见范围：private、agent_scope、turn_scope、stage_scope、meeting_scope、final_visible。 | Context 与权限控制                           | 可随 Stage 改变                                                  |                是 |          否 |             是 |           影响可见 |
| Provenance Record | 对象来源记录：由哪个 Agent、Stage、Message、Event、Action 产生。                                | 解释与审计                                   | 持久化                                                          |     可入 State ref |       可选摘要 |             是 |           部分可见 |
| Promotion Record  | artifact 被提升为 Stage Output / Final Evidence / Decision 的记录。                    | 输出治理                                    | 持久化                                                          |                是 |         可选 |             是 |             可见 |
| Registry Snapshot | 某时刻 Registry 的对象索引快照。                                                          | Replay / Rollback                       | Trace / checkpoint 生命周期                                      | 可保存 snapshot ref |          否 |             是 |            不可见 |
| Retention Policy  | artifact 保存、压缩、归档、删除策略。                                                        | 成本与合规                                   | Template / object lifecycle                                  |             可入配置 |          否 |             是 |            不可见 |

---

## 7. 输入与输出设计

### 7.1 输入

本模块接收的输入分为五类。

#### A. Runtime 定位输入

```yaml
runtime_identity:
  meeting_id: "m_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_evaluate"
  turn_id: "turn_03"
  agent_id: "agent_market_analyst"
  invocation_reason: "agent.output.generated"
```

#### B. 当前上下文输入

```yaml
runtime_context:
  current_state:
    meeting_state_ref: "state:m_001:latest"
    stage_state_ref: "state:m_001:stage_evaluate"
    turn_state_ref: "state:m_001:stage_evaluate:turn_03"

  current_context_view:
    context_view_ref: "ctx:m_001:stage_evaluate:agent_market_analyst:v2"
    visible_artifact_refs:
      - "artifact:m_001:brief:v1"
      - "artifact:m_001:criteria:v1"

  permission_snapshot:
    snapshot_ref: "perm:m_001:stage_evaluate:agent_market_analyst:v1"

  memory_snapshot:
    memory_refs:
      - "memory:project_background:v4"

  trace_context:
    trace_id: "trace_789"
    parent_span_id: "span_agent_invocation_123"
```

#### C. 最新 Runtime 对象输入

```yaml
latest_inputs:
  latest_agent_output:
    output_ref: "raw_output:agent_market_analyst:turn_03"
    normalized_output_ref: "normalized_output:xxx"

  latest_message:
    message_ref: "msg:m_001:stage_evaluate:turn_03:agent_market_analyst"

  latest_event:
    event_ref: "event:agent.output.normalized"

  action_proposal:
    action_ref: "action:promote_candidate_matrix"

  state_patch_proposal:
    patch_ref: "patch:add_candidate_matrix_to_stage_state"
```

#### D. Artifact 候选输入

```yaml
artifact_candidate:
  object_type: "evaluation_matrix"
  semantic_key: "market_risk_matrix"
  payload_format: "json"
  payload:
    criteria:
      - "market_size"
      - "risk"
      - "execution_cost"
    rows: []
  source:
    produced_by: "agent_market_analyst"
    source_message_ref: "msg:..."
  visibility_scope: "stage_scope"
  lifecycle_intent: "register_pending"
```

#### E. Policy / Contract 输入

```yaml
object_policy_input:
  object_contract_ref: "contract:evaluation_matrix:v1"
  stage_output_rule_ref: "stage_output_rule:evaluate_options:v2"
  retention_policy_ref: "retention:stage_artifact:default"
  quality_gate_policy_ref: "gate:artifact_integrity:v1"
```

### 7.2 输出

| 输出对象                    | 说明                                                                    | 下游使用方                  |
| ----------------------- | --------------------------------------------------------------------- | ---------------------- |
| controller_instruction  | 告诉 Controller 继续、阻断、降级、触发 repair、等待事务、请求 human review。                | Meeting Controller     |
| runtime_decision        | 本模块对 register / validate / promote / reject / merge 的决策。              | Runtime Kernel / Trace |
| normalized_object       | 被注册后的标准 Object Record。                                                | Registry / Trace       |
| message                 | 一般不生成业务 Message；必要时生成 system_message_ref，如 artifact rejected 摘要。      | Message System         |
| event                   | 发布 artifact.created、object.validation_failed、object.promoted 等事件。     | Event Service          |
| action_proposal         | 如 promote_artifact、merge_artifacts、redact_artifact、archive_object。    | Action Pipeline        |
| state_patch_proposal    | 将 artifact_ref 写入 Stage State / Output State / Registry Snapshot Ref。 | State Management Agent |
| context_refresh_request | 当新 artifact 影响后续 Agent Context 时请求刷新。                                 | Context Manager        |
| quality_gate_request    | 请求 Gate 校验 artifact schema、evidence、permission、integrity。             | Quality Gate Arbiter   |
| memory_commit_request   | Stage / Final 产物可进入长期记忆时生成提交请求。                                       | Memory Commit Pipeline |
| trace_record            | 记录输入、输出、hash、版本、权限、决策、失败原因。                                           | Trace Replay Audit     |
| audit_result            | Replay / Audit 时返回对象一致性、引用完整性、权限合法性结果。                                | Trace Replay Audit     |
| user_visible_summary    | 对用户可见的简短说明，例如“本阶段产出 3 个候选方案，1 个因证据不足降级”。                              | Output Synthesizer     |

---

## 8. Runtime 执行流程

### 8.1 完整执行流程

#### Step 1：Controller / Runtime Kernel 发起对象注册请求

**输入**

```text
normalized_output
artifact_candidate
runtime_identity
permission_snapshot
trace_context
```

**处理**

本模块检查：

```text
- meeting_id / stage_id / turn_id 是否有效
- object namespace 是否存在
- artifact_candidate 是否带 source
- object_type 是否在 Runtime Manifest 中声明
```

**输出**

```text
register_request_accepted / rejected
trace_record.pending
```

**失败处理**

输入缺失时不注册 artifact，返回 `controller_instruction=degrade_or_repair`。

---

#### Step 2：Object Contract 校验

**输入**

```text
artifact_candidate
object_contract
stage_policy
meeting_type_policy
```

**处理**

检查：

```text
- schema 是否合规
- payload_format 是否允许
- 必填字段是否存在
- source_ref 是否存在
- payload 大小是否超过限制
- 是否为允许的 artifact 类型
```

**输出**

```text
validation_result
quality_gate_request 可选
```

**失败处理**

schema 不合规：

```text
- 可修复：返回 repair_required
- 不可修复：返回 rejected
- 非关键 artifact：返回 degraded
```

---

#### Step 3：权限与可见性检查

**输入**

```text
permission_snapshot
agent_id
stage_id
visibility_scope
lifecycle_intent
```

**处理**

检查：

```text
- 当前 Agent 是否有 create_artifact 权限
- 是否允许创建该 object_type
- 是否允许声明 stage_scope / meeting_scope / final_visible
- 是否允许引用 source artifacts
- 是否存在认知越界 / 历史越界 / 证据越界
```

**输出**

```text
permission_decision
visibility_metadata
```

**失败处理**

权限不足时不注册为可用 artifact，可保留为 rejected_trace_only_object。

---

#### Step 4：去重、冲突与版本处理

**输入**

```text
semantic_key
content_hash
stage_scope
existing_object_records
```

**处理**

判断：

```text
- 完全重复：复用 existing artifact_ref
- 同 semantic_key 不同内容：生成 conflict
- 同 source 修订：创建新版本
- 并发写入同 key：进入 pending_conflict
```

**输出**

```text
dedupe_result
version_plan
conflict_event 可选
```

**失败处理**

冲突对象不进入 State；Controller 可触发 merge Stage、repair、human review 或 degraded。

---

#### Step 5：Artifact 存储与 Object 注册

**输入**

```text
validated_payload
object_metadata
version_plan
```

**处理**

```text
- 保存 payload 到 Artifact Store
- 生成 artifact_id
- 写入 Object Registry metadata
- 记录 content_hash
- 建立 source relation
```

**输出**

```text
artifact_ref
object_record
object_relation_records
event: artifact.created
trace_record
```

**失败处理**

存储失败时返回 retryable_error；MVP 可降级为 trace-only raw output，不进入 State。

---

#### Step 6：生成 State Patch Proposal

**输入**

```text
artifact_ref
stage_policy
lifecycle_state
promotion_intent
```

**处理**

仅生成 Patch，不直接提交：

```text
stage_state.artifact_refs += artifact_ref
turn_state.generated_artifacts += artifact_ref
output_state.candidate_refs += artifact_ref
registry_snapshot_ref 更新
```

**输出**

```text
state_patch_proposal
action_proposal 可选
```

**失败处理**

Patch 生成失败不影响 artifact 存在，但对象不进入 Runtime State，标记 orphan_pending。

---

#### Step 7：提交事务、Trace、Event

**输入**

```text
state_patch_proposal
trace_context
event_proposals
```

**处理**

```text
- State Management Agent 执行事务提交
- Event Service 入队 artifact.created / object.registered
- Trace 记录最终 commit result
```

**输出**

```text
commit_result
trace_record.final
controller_instruction
```

**失败处理**

State commit 失败时 artifact 状态保持 pending 或 invalidated；支持 rollback。

---

#### Step 8：影响 Stage 继续执行

根据对象状态返回：

| 状态                       | 对 Stage 的影响                                   |
| ------------------------ | --------------------------------------------- |
| validated + committed    | Stage 可继续。                                    |
| promoted_to_stage_output | Stage 可进入完成判断。                                |
| repair_required          | Controller 触发 repair loop 或重新调用 Normalizer。   |
| conflict_detected        | Controller 暂停当前 promotion，触发 merge / arbiter。 |
| rejected_noncritical     | Stage 可继续，但标记 degraded。                       |
| rejected_critical        | Stage 阻断，进入 No-Go / human review / terminate。 |

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Artifact/Object Register Request
→ Validate Namespace & Contract
→ Permission / Visibility Check
→ Dedupe / Conflict / Version Resolve
→ Store Artifact Payload
→ Register Object Metadata
→ Emit Event / Trace
→ Generate State Patch Proposal
→ State Transaction Commit / Rollback
→ Return Controller Instruction
```

### 8.3 同步、异步与并发

| 场景                     | 执行方式   | 说明                                            |
| ---------------------- | ------ | --------------------------------------------- |
| 小型结构化 artifact 注册      | 同步     | Agent 输出后立即注册，返回 artifact_ref。                |
| 大文件 / 图表 / 批量候选        | 异步     | 先生成 pending artifact_ref，后台校验与存储完成后 promoted。 |
| Turn Mode 多 Agent 并发输出 | 可并发    | 每个输出先写 pending，再统一 conflict check。            |
| Stage Output promote   | 同步优先   | Stage 完成前必须知道哪些 artifact 被正式采纳。               |
| Replay / Audit         | 异步可批处理 | 不影响主流程。                                       |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 调用目的                                                      |
| -------------------- | --------------------------------------------------------- |
| Meeting 创建时          | 创建 object namespace，初始化 root objects。                     |
| Runtime Manifest 编译时 | 注册 object contracts、artifact policies、retention policies。 |
| Stage 启动前            | 解析 Stage required_artifacts，检查依赖是否存在。                     |
| Agent 调用前            | 为 Context Manager 提供可见 artifact_refs。                     |
| Agent 输出后            | 注册 Agent 产生的 artifact_candidate。                          |
| Message 生成后          | 将 message_ref 与 artifact_ref 建立关系。                        |
| Event 进入队列后          | 注册 event object，并关联触发对象。                                  |
| Action 生成后           | 校验 action target object 是否存在、可操作。                         |
| State Patch 提交前      | 校验 patch 引用对象是否有效。                                        |
| Stage 完成前            | promote Stage Output artifacts。                           |
| Final Output 前       | 锁定 final_visible artifacts 与 evidence package。            |
| Interrupt 发生时        | 冻结或标记 pending artifacts。                                  |
| Replay / Debug 时     | 按 trace 和 registry snapshot 复现对象关系。                       |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
artifact_registry_request:
  request_id: "req_350_001"
  operation: "register_artifact"
  runtime_identity:
    meeting_id: "m_001"
    meeting_type: "solution_review"
    stage_id: "stage_option_evaluation"
    turn_id: "turn_02"
    agent_id: "agent_finance_reviewer"
    invocation_reason: "agent.output.generated"

  source_refs:
    normalized_output_ref: "norm:m_001:agent_finance_reviewer:turn_02"
    message_ref: "msg:m_001:stage_option_evaluation:turn_02:agent_finance_reviewer"

  artifact_candidate:
    object_type: "evaluation_matrix"
    semantic_key: "finance_cost_matrix"
    payload_format: "json"
    payload_ref: "temp_payload:abc123"
    visibility_scope: "stage_scope"
    lifecycle_intent: "candidate"

  policies:
    object_contract_ref: "contract:evaluation_matrix:v1"
    retention_policy_ref: "retention:stage_candidate:v1"
    permission_snapshot_ref: "perm:m_001:stage_option_evaluation:v5"

  trace_context:
    trace_id: "trace_m001_789"
    parent_span_id: "span_agent_output_456"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
artifact_registry_result:
  request_id: "req_350_001"
  status: "accepted"
  runtime_decision: "registered_and_pending_commit"

  artifact_ref:
    artifact_id: "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"
    object_id: "obj:m_001:artifact:000981"
    version: 1
    lifecycle_state: "validated"
    visibility_scope: "stage_scope"
    content_hash: "sha256:9f2a..."

  emitted_events:
    - event_type: "artifact.created"
      event_ref: "event:m_001:artifact_created:000981"

  state_patch_proposal:
    patch_ref: "patch:m_001:add_stage_artifact:000981"
    target_state: "stage_state"
    operation: "append_ref"
    path: "/stage_artifacts"
    value_ref: "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"

  controller_instruction:
    action: "continue"
    reason: "artifact_registered"
    requires_context_refresh: true
    requires_quality_gate: false

  trace_record_ref: "trace_record:m_001:artifact_register:000981"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                              | Controller 行为                                             |
| ----------------------------------- | --------------------------------------------------------- |
| `accepted`                          | 继续当前 Stage / Turn。                                        |
| `accepted_pending_async_validation` | 可继续非依赖步骤；若 Stage 完成依赖该对象，则等待。                             |
| `validated`                         | 可以进入 State Patch Pipeline。                                |
| `promoted`                          | 可作为 Stage Output / Final Output 输入。                       |
| `reused_existing`                   | 使用已有 artifact_ref，避免重复写入。                                 |
| `repair_required`                   | 调用 Agent Output Normalizer 或指定 Service Agent 修复。          |
| `conflict_detected`                 | 暂停 promote，触发 Conflict Resolver / Quality Gate。           |
| `permission_denied`                 | 阻断该对象进入 State；根据关键性决定 degrade / human review / terminate。 |
| `schema_invalid`                    | 非关键对象降级；关键对象阻断 Stage 完成。                                  |
| `storage_failed`                    | 生成 degraded 标记；必要时保留 trace-only raw reference。            |
| `trace_failed`                      | 不阻断主流程，但生成 audit_degraded 标记。                             |
| `critical_integrity_failed`         | 阻断 Stage，禁止 Final Output 使用该对象。                           |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------ |
| 是否读取 Message            | 是。读取 message_ref、source_agent、stage_scope、message_type、attached_artifact_candidates。 |
| 是否生成 Message            | 一般不生成业务 Message；可生成 system_message，例如“artifact rejected due to schema invalid”。      |
| 是否修改 Message            | 不修改原始 Message；只建立 message → artifact/object relation。                                |
| 是否决定 Message Routing    | 不决定 Routing；Message System 决定。                                                       |
| 是否影响 Message Visibility | 提供 artifact visibility metadata，供 Message System / Context Manager 使用。               |
| 是否影响 Message-to-Event   | 是。若 Message 附带 artifact_candidate，注册成功后可发布 artifact.created event。                   |

Message 推荐结构：

```yaml
message:
  message_id: "msg:001"
  sender_ref: "agent:critic"
  stage_id: "stage_review"
  content: "我发现方案 B 的风险更高。"
  artifact_refs:
    - "artifact:m_001:risk_matrix:v1"
  object_refs:
    - "obj:m_001:claim:0002"
  visibility_scope: "stage_scope"
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                                |
| --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是。订阅 agent.output.normalized、stage.output.generated、quality_gate.failed、state.patch.committed、rollback.requested。 |
| 是否发布 Event            | 是。发布 artifact.created、object.registered、object.conflict_detected、artifact.promoted、artifact.invalidated。          |
| 是否阻断 Event            | 不直接阻断 Event；可返回 event_handling_instruction 给 Event Service。                                                       |
| 是否重排 Event            | 不重排 Event；但可标记某事件依赖对象未就绪。                                                                                         |
| 是否触发 Interrupt        | 关键 artifact 权限越界、证据伪造、对象冲突时可请求 Interrupt。                                                                         |
| 是否交给 Event Service 处理 | 是，所有事件由 Event Service 入队和调度。                                                                                      |

关键事件：

```yaml
event:
  event_type: "object.conflict_detected"
  source_module: "artifact_object_registry"
  target_refs:
    - "artifact:m_001:decision_matrix:v1"
    - "artifact:m_001:decision_matrix:v2"
  severity: "blocking"
  suggested_action: "trigger_merge_or_human_review"
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                |
| -------------------------------------- | ----------------------------------------------------------------- |
| 是否生成 Action                            | 可以生成 object-level action proposal，如 promote、archive、merge、redact。 |
| 是否校验 Action                            | 校验 action.target_ref 是否存在、生命周期是否允许、操作者是否有权限。                      |
| 是否将 Event 转为 Action                    | 不直接做通用 Event-to-Action；只对对象事件生成对象操作建议。                            |
| 是否判断 Action 是否越权                       | 是，与 Permission Runtime 协作。                                        |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，返回 object_action_validation_result。                             |

对象级 Action 示例：

```yaml
action_proposal:
  action_type: "promote_artifact"
  target_ref: "artifact:m_001:evaluation_matrix:v1"
  promote_to: "stage_output"
  requested_by: "controller"
  required_permission: "artifact.promote.stage_output"
```

### 10.4 和 State Patch 的关系

| 问题                                                           | 设计                                                             |
| ------------------------------------------------------------ | -------------------------------------------------------------- |
| 是否生成 Patch                                                   | 是，但只生成 Proposal。                                               |
| 是否校验 Patch                                                   | 校验 Patch 中的 object_ref 是否存在、有效、可见、生命周期允许。                      |
| 是否合并 Patch                                                   | 不做业务合并；可做对象引用层面的去重合并。                                          |
| 是否回滚 Patch                                                   | 不直接回滚 State；提供 rollback_patch_proposal 和 invalidation records。 |
| 是否触发 Transaction                                             | 会请求 State Transaction；由 State Management Agent 执行。             |
| 是否写入 Meeting / Stage / Turn / Agent / Context / Memory State | 不直接写，只提交 patch proposal。                                       |

State 中应该保存：

```yaml
stage_state:
  stage_id: "stage_review"
  artifact_refs:
    - "artifact:m_001:risk_matrix:v1"
    - "artifact:m_001:evaluation_summary:v1"
  promoted_output_refs:
    - "artifact:m_001:stage_review_output:v1"
  registry_snapshot_ref: "registry_snapshot:m_001:stage_review:commit_03"
```

State 中不应该保存：

```text
- 大段 artifact payload
- Agent 原始长文本
- 未校验候选
- 权限不明对象
- 已 invalidated 对象内容
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                                              |
| -------------------------- | ------------------------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是。新增、promote、redact、invalidate artifact 后可触发 context_refresh_request。           |
| 是否生成 Context View          | 不直接生成；Context Manager 生成。但本模块提供可用 object_refs、summary_refs、visibility metadata。 |
| 是否裁剪上下文                    | 不直接裁剪；提供对象大小、类型、摘要、权限、依赖关系，供 Context Manager 裁剪。                                |
| 是否使用 Context Budget        | 是，生成 artifact_summary / compact_ref，避免大对象塞满上下文。                                 |
| 是否依赖 Visibility Permission | 强依赖。没有可见权限的 artifact 不进入 Context View。                                          |
| 是否防止信息越界                   | 是，通过 artifact visibility、source boundary、stage_scope、agent_scope 控制。            |
| 是否影响 Agent Invocation      | 是。Agent Invocation Gateway 只能注入当前 Agent 可见且预算允许的 artifact refs 或摘要。             |

Context Refresh 示例：

```yaml
context_refresh_request:
  reason: "artifact.promoted"
  affected_scope: "stage_scope"
  stage_id: "stage_review"
  new_visible_refs:
    - "artifact:m_001:risk_matrix:v1"
  excluded_refs:
    - ref: "artifact:m_001:private_note:v1"
      reason: "agent_not_authorized"
```

### 11.2 Memory

| 问题                    | 设计                                                                         |
| --------------------- | -------------------------------------------------------------------------- |
| 读取哪些 Memory           | 读取与 artifact provenance、历史 Stage Output、长期项目背景、已确认决策相关的 memory refs。       |
| 写入哪些 Memory           | 仅写入被 promoted、validated、final_visible 或 policy_allow_memory 的 artifact 摘要。 |
| 哪些内容只进临时 Memory       | Turn 候选、未采纳方案、临时评分、失败修复草稿。                                                 |
| 哪些内容进入长期 Memory       | 最终决策、关键证据、用户确认偏好、长期项目约束、稳定角色状态。                                            |
| 哪些内容只进入 Trace         | raw output、失败对象、权限拒绝对象、被 redacted 内容、schema invalid payload。               |
| Memory Commit 时机      | Stage 完成后可提交阶段摘要；Final Output 后提交最终结果与关键 artifact 摘要。                      |
| Memory Commit 失败时是否降级 | 是。主流程可继续，但标记 memory_commit_degraded，并写 Trace。                              |

Memory Commit Request 示例：

```yaml
memory_commit_request:
  source_artifact_ref: "artifact:m_001:final_decision:v1"
  memory_type: "decision_memory"
  commit_mode: "summary_only"
  retention: "long_term"
  evidence_refs:
    - "artifact:m_001:evidence_pack:v1"
  trace_ref: "trace_record:m_001:final_promotion"
```

---

## 12. 和 Permission / Capability 的关系

本模块必须强依赖 Permission Runtime。

### 12.1 权限检查维度

```text
- create_artifact
- read_artifact
- update_artifact_metadata
- promote_artifact
- archive_artifact
- redact_artifact
- export_artifact
- link_object
- unlink_object
- create_object_relation
- register_runtime_object
- create_memory_commit_request
```

### 12.2 Capability 检查

| 检查对象                       | 检查内容                                                                    |
| -------------------------- | ----------------------------------------------------------------------- |
| Agent Capability           | 当前 Agent 是否允许生成该 artifact_type。                                         |
| Service Capability         | Normalizer / Evaluator / Summarizer 是否允许创建或修复该对象。                       |
| Runtime Capability         | 当前 Meeting Type 是否启用 artifact store、object registry、versioning、promote。 |
| Stage Capability           | 当前 Stage 是否允许产生此 artifact，并决定它能否进入 Stage Output。                        |
| User / Operator Capability | 用户是否允许导出、删除、重命名、公开对象。                                                   |

### 12.3 权限表

| 操作                          | 所需权限                                      | 失败处理                             |
| --------------------------- | ----------------------------------------- | -------------------------------- |
| register_artifact           | `artifact.create:{object_type}`           | block 该对象；非关键则 degraded。         |
| read_artifact_payload       | `artifact.read:{scope}`                   | 不注入 Context；可用摘要替代。              |
| attach_artifact_to_message  | `message.attach_artifact` + artifact read | 移除 attachment ref，记录 Trace。      |
| promote_to_stage_output     | `artifact.promote.stage_output`           | 阻断 Stage 完成或触发 human review。     |
| promote_to_final_output     | `artifact.promote.final_output`           | No-Go，禁止进入 Final。                |
| create_object_relation      | `object.relation.create`                  | 跳过关系写入，标记 audit_degraded。        |
| redact_artifact             | `artifact.redact`                         | block；若涉及安全则 interrupt。          |
| archive_artifact            | `artifact.archive`                        | skip；保留当前状态。                     |
| export_artifact             | `artifact.export`                         | block，并记录权限拒绝。                   |
| memory_commit_from_artifact | `memory.commit.from_artifact`             | 不写 Memory；标记 memory_degraded。    |
| resolve_cross_stage_ref     | `artifact.resolve.cross_stage`            | 使用 stage-local fallback 或 block。 |
| restore_version             | `artifact.version.restore`                | human review 或 block。            |

---

## 13. 和 Quality Gate 的关系

本模块需要过程化 Quality Gate。Gate 不只发生在 Final Output 前，而是贯穿 artifact lifecycle。

### 13.1 Gate 表

| Gate                    | 检查内容                                               | 触发时机                           | 失败处理                           |
| ----------------------- | -------------------------------------------------- | ------------------------------ | ------------------------------ |
| Artifact Schema Gate    | payload 是否符合 object_contract。                      | register 前                     | repair / reject / degraded。    |
| Provenance Gate         | 是否有 source_agent、source_message、stage_id、trace_id。 | register 前                     | 缺失则 reject。                    |
| Permission Gate         | 是否允许创建、读取、提升、导出。                                   | register / resolve / promote 前 | block / human review。          |
| Visibility Gate         | 是否突破认知边界、历史边界、Stage 可见性。                           | Context Refresh 前              | 不注入 Context；必要时 redacted。      |
| Evidence Binding Gate   | claim / decision / score 是否有 evidence_refs。        | promote 前                      | repair_required 或 degraded。    |
| Integrity Gate          | content_hash 是否匹配，版本是否被篡改。                         | resolve / replay / promote 前   | critical block。                |
| Conflict Gate           | semantic_key 是否冲突，版本关系是否明确。                        | Turn 收敛前、Stage 完成前             | merge / arbiter / block。       |
| Output Eligibility Gate | 是否可进入 Stage Output / Final Output。                 | Stage 完成前、Final 前              | No-Go / degraded。              |
| Retention Gate          | 是否允许长期保存或进入 Memory。                                | Memory Commit 前                | summary_only / skip。           |
| Size / Budget Gate      | artifact 是否超出上下文预算。                                | Context Refresh 前              | 使用 summary_ref。                |
| Safety / Redaction Gate | 是否包含不应暴露内容。                                        | 用户可见输出前                        | redact / block / human review。 |

### 13.2 Gate 失败后的 Runtime 行为

| Gate 失败类型        | Runtime 行为                                     |
| ---------------- | ---------------------------------------------- |
| 可自动修复            | 触发 repair loop，例如重新规范化 schema。                 |
| 非关键对象失败          | 对该 artifact 标记 invalidated，Stage degraded 但继续。 |
| Stage 必需对象失败     | 阻断 Stage 完成，Controller 触发补充执行或 human review。   |
| Final 必需对象失败     | Final Output No-Go，必须修复或标记 partial。            |
| 权限 / 安全失败        | block，必要时 interrupt。                           |
| Trace / Audit 失败 | 主流程可继续，但 audit_degraded。                       |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

```text
- register request 输入
- artifact_candidate 摘要与 hash
- object_contract_ref
- permission_snapshot_ref
- validation_result
- dedupe_result
- conflict_result
- lifecycle transition
- emitted events
- generated state_patch_proposal
- commit / rollback result
- memory_commit_request
- failure / degraded reason
```

### 14.2 Trace 粒度

| 粒度                   | 内容                                           |
| -------------------- | -------------------------------------------- |
| Operation Trace      | 每次 register、resolve、promote、archive、redact。  |
| Object Trace         | 单个 artifact / object 的全生命周期。                 |
| Relation Trace       | 对象之间的 derived_from、cites、supports、conflicts。 |
| Stage Snapshot Trace | Stage 完成时的 registry_snapshot_ref。            |
| Replay Trace         | Replay 时的 object hash 校验、版本恢复、权限重放。          |

### 14.3 Replay 如何复现

Replay 时不重新相信 Agent 文本，而是按以下顺序复现：

```text
trace_record
→ registry_snapshot_ref
→ object_ref list
→ artifact version + content_hash
→ permission_snapshot
→ quality_gate_result
→ state_patch_commit_result
→ stage_output_refs
```

### 14.4 Audit 检查什么

```text
- State 中引用的 artifact 是否存在
- Final Output 引用的 evidence 是否 validated
- Artifact 是否来自合法 Stage
- Agent 是否有创建该对象的权限
- 是否有对象绕过 Registry 进入 State
- 是否有 invalidated artifact 被输出
- content_hash 是否匹配
- Memory 是否引用了未允许长期保存的 artifact
```

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_m001_350_000981"
  module_name: "artifact_object_registry"
  operation: "register_artifact"

  runtime_scope:
    meeting_id: "m_001"
    stage_id: "stage_option_evaluation"
    turn_id: "turn_02"
    agent_id: "agent_finance_reviewer"

  input_refs:
    normalized_output_ref: "norm:m_001:agent_finance_reviewer:turn_02"
    message_ref: "msg:m_001:stage_option_evaluation:turn_02"
    permission_snapshot_ref: "perm:m_001:stage_option_evaluation:v5"
    object_contract_ref: "contract:evaluation_matrix:v1"

  decision:
    status: "accepted"
    reason: "schema_valid_permission_granted"
    lifecycle_transition: "none -> validated"

  output_refs:
    artifact_ref: "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"
    object_ref: "obj:m_001:artifact:000981"
    event_refs:
      - "event:m_001:artifact_created:000981"
    state_patch_refs:
      - "patch:m_001:add_stage_artifact:000981"

  integrity:
    content_hash: "sha256:9f2a..."
    payload_size_bytes: 18422
    version: 1

  quality:
    gates_run:
      - "artifact_schema_gate"
      - "provenance_gate"
      - "permission_gate"
    gate_status: "passed"

  failure:
    has_failure: false
    degraded: false
```

---

## 15. 异常、失败与降级机制

| 异常情况                | 检测方式                            | 处理方式                                    |   是否中断 | 是否降级 |      是否写 Trace |   是否用户可见 |
| ------------------- | ------------------------------- | --------------------------------------- | -----: | ---: | -------------: | -------: |
| 输入缺失                | required field check            | reject request；关键对象触发 repair            |   视关键性 |    是 |              是 |       部分 |
| 输出不合规               | schema validation               | repair / reject / invalidated           |  关键时中断 |    是 |              是 |       部分 |
| Message 无法解析        | source message missing          | artifact 不注册；保留 trace-only              |      否 |    是 |              是 |        否 |
| Event 无法处理          | Event Service 返回失败              | 记录 event_emit_failed；主流程视情况继续           |      否 |    是 |              是 |        否 |
| Action 越权           | Permission Runtime              | block action；生成 permission_denied event |     可能 |    是 |              是 |     可见摘要 |
| State Patch 冲突      | State transaction conflict      | rollback patch；artifact 保持 pending      |     可能 |    是 |              是 |       部分 |
| Context 超预算         | Context Budget Gate             | 使用 summary_ref / truncate / skip        |      否 |   可选 |              是 |        否 |
| Memory 写入失败         | Memory Commit result            | 主流程继续；标记 memory_degraded                |      否 |    是 |              是 | Final 可见 |
| Quality Gate 失败     | Gate Arbiter result             | repair / reject / No-Go                 | 视 Gate |    是 |              是 |        是 |
| 并发冲突                | semantic_key + version conflict | pending_conflict；触发 merge / arbiter     |     可能 |    是 |              是 |       部分 |
| 权限不足                | permission check                | block / skip / human review             |    视对象 |    是 |              是 |       部分 |
| Trace 写入失败          | Trace service error             | 主流程继续；标记 audit_degraded                 |      否 |    是 | 尝试写本地 fallback |    一般不可见 |
| Runtime 超时          | operation timeout               | pending_async / retry / degraded        |     可能 |    是 |              是 |       部分 |
| Artifact Store 写入失败 | storage adapter error           | retry；失败则 trace-only 或 reject           |  关键时中断 |    是 |              是 |       部分 |
| Registry 索引损坏       | consistency check               | rebuild from trace / snapshot           |      是 |    是 |              是 |    管理员可见 |
| 引用悬空                | ref integrity check             | mark orphan；禁止 promote                  |     可能 |    是 |              是 |       部分 |
| Hash 不匹配            | integrity check                 | critical block；禁止使用                     |      是 |    是 |              是 |        是 |
| Redacted 对象被引用      | visibility gate                 | 替换为 redacted_ref；禁止 payload 展示          |      否 |   可选 |              是 |        是 |

---

## 16. 数据结构设计

### 16.1 ArtifactRecord

```yaml
artifact_record:
  # runtime-only / state-persisted ref / trace-persisted
  artifact_id: "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"
  # 唯一 Artifact ID，State / Message / Event / Output 只引用它，不直接保存 payload。

  object_id: "obj:m_001:artifact:000981"
  # Object Registry 中的统一对象 ID，用于跨对象图索引。

  meeting_id: "m_001"
  # 所属 Meeting namespace，防止跨会议污染。

  stage_id: "stage_option_evaluation"
  # 产生或注册该 Artifact 的 Stage。

  turn_id: "turn_02"
  # 如果来自 Turn Mode，则记录 Turn；非 Turn 可为空。

  object_type: "evaluation_matrix"
  # Artifact 类型，必须匹配 Runtime Manifest 中的 object_contract。

  semantic_key: "finance_cost_matrix"
  # 语义键，用于去重、冲突检测和版本关系判断。

  payload_format: "json"
  # payload 类型：json / markdown / file / table / image / vector_summary。

  payload_ref: "blob://m_001/artifacts/000981.json"
  # Artifact Store 中的实际内容地址。State 不保存 payload。

  payload_summary_ref: "summary://m_001/artifacts/000981.summary"
  # 用于 Context Budget 的摘要对象。

  content_hash: "sha256:9f2a..."
  # 防篡改、去重、Replay 校验。

  version: 1
  # Artifact 版本号。

  lifecycle_state: "validated"
  # pending / validated / committed / promoted / archived / redacted / invalidated。

  visibility_scope: "stage_scope"
  # agent_scope / turn_scope / stage_scope / meeting_scope / final_visible。

  source:
    produced_by: "agent_finance_reviewer"
    source_message_ref: "msg:m_001:stage_option_evaluation:turn_02"
    normalized_output_ref: "norm:m_001:agent_finance_reviewer:turn_02"
  # 溯源信息，用于解释、审计、Replay。

  permission:
    read_policy_ref: "policy:artifact_read_stage_scope"
    promote_policy_ref: "policy:stage_output_promote"
  # 对象级权限策略引用。

  retention:
    retention_policy_ref: "retention:stage_candidate:v1"
    memory_eligible: false
  # 保存和 Memory Commit 策略。

  created_at: "runtime_timestamp"
  updated_at: "runtime_timestamp"
  # 运行时对象时间戳。

  trace_ref: "trace_record:m_001:artifact_register:000981"
  # 创建该对象的 Trace。
```

### 16.2 ObjectRegistryRecord

```yaml
object_registry_record:
  # registry-persisted / trace-persisted
  object_id: "obj:m_001:artifact:000981"
  # 全局唯一对象身份。

  namespace: "meeting:m_001"
  # 所属命名空间。

  object_kind: "artifact"
  # artifact / message / event / action / state_patch / context_view / quality_report / memory_commit。

  object_type: "evaluation_matrix"
  # 具体类型，匹配 object_contract。

  current_ref: "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"
  # 当前可解析引用。

  lifecycle_state: "validated"
  # 当前生命周期状态。

  version_refs:
    - "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"
  # 版本列表。

  relation_refs:
    - "relation:m_001:000981:derived_from:msg_123"
    - "relation:m_001:000981:supports:claim_456"
  # 对象关系边。

  access_control:
    visibility_scope: "stage_scope"
    allowed_agents:
      - "agent_finance_reviewer"
      - "agent_decision_synthesizer"
    denied_agents: []
  # 可见性与访问控制。

  indexes:
    semantic_key: "finance_cost_matrix"
    content_hash: "sha256:9f2a..."
    stage_id: "stage_option_evaluation"
    source_agent_id: "agent_finance_reviewer"
  # 查询索引。

  audit:
    created_by_module: "artifact_object_registry"
    last_operation: "register_artifact"
    last_trace_ref: "trace_record:m_001:artifact_register:000981"
  # 审计元数据。
```

### 16.3 ObjectRelationRecord

```yaml
object_relation_record:
  # registry-persisted / trace-persisted
  relation_id: "relation:m_001:000981:derived_from:msg_123"
  # 关系 ID。

  meeting_id: "m_001"
  # 所属 Meeting。

  from_ref: "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"
  # 关系起点对象。

  relation_type: "derived_from"
  # derived_from / cites / supports / conflicts_with / promoted_to / invalidates / summarizes。

  to_ref: "msg:m_001:stage_option_evaluation:turn_02"
  # 关系终点对象。

  confidence: 1.0
  # 关系置信度；系统生成关系可为 1.0，LLM 抽取关系可低于 1。

  created_by: "artifact_object_registry"
  # 谁创建了该关系。

  visibility_scope: "stage_scope"
  # 关系本身的可见性。

  trace_ref: "trace_record:m_001:relation_create:0001"
  # 关系创建 Trace。
```

### 16.4 RegistryOperationResult

```yaml
registry_operation_result:
  # runtime-only / trace-persisted
  request_id: "req_350_001"
  # 调用请求 ID。

  operation: "register_artifact"
  # 操作名。

  status: "accepted"
  # accepted / rejected / repair_required / conflict_detected / permission_denied / degraded。

  runtime_decision:
    decision: "registered_and_pending_commit"
    reason: "schema_valid_permission_granted"
  # 本模块的可解释决策。

  output_refs:
    artifact_ref: "artifact:m_001:evaluation_matrix:finance_cost_matrix:v1"
    object_ref: "obj:m_001:artifact:000981"
  # 输出对象引用。

  emitted_events:
    - "event:m_001:artifact_created:000981"
  # 发布的事件引用。

  state_patch_proposals:
    - "patch:m_001:add_stage_artifact:000981"
  # 生成但未直接提交的 State Patch。

  context_refresh_request:
    required: true
    reason: "new_stage_visible_artifact"
  # 是否需要刷新 Context。

  quality_gate_request:
    required: false
    gate_refs: []
  # 是否需要 Gate。

  failure:
    has_failure: false
    error_code: null
    degraded: false
  # 失败与降级信息。

  trace_ref: "trace_record:m_001:artifact_register:000981"
  # 对应 Trace。
```

### 16.5 RegistrySnapshot

```yaml
registry_snapshot:
  # trace-persisted / state-persisted ref
  snapshot_id: "registry_snapshot:m_001:stage_review:commit_03"
  # Registry 快照 ID。

  meeting_id: "m_001"
  stage_id: "stage_review"
  turn_id: null
  # 快照范围。

  object_refs:
    - "obj:m_001:artifact:000981"
    - "obj:m_001:message:000224"
  # 快照包含的对象列表。

  artifact_refs:
    - "artifact:m_001:risk_matrix:v1"
    - "artifact:m_001:evaluation_summary:v1"
  # 快照中的 Artifact 引用。

  lifecycle_index:
    validated:
      - "artifact:m_001:risk_matrix:v1"
    promoted:
      - "artifact:m_001:evaluation_summary:v1"
  # 按生命周期索引。

  hash_root: "sha256:registry_snapshot_hash"
  # 快照哈希，用于 Replay 校验。

  created_from_trace_ref: "trace_record:m_001:stage_commit_03"
  # 快照来源 Trace。
```

---

## 17. API / Interface 设计

| API                                     | 输入                                                                       | 输出                                           | 调用方                                              | 失败处理                                                |
| --------------------------------------- | ------------------------------------------------------------------------ | -------------------------------------------- | ------------------------------------------------ | --------------------------------------------------- |
| `create_object_namespace(...)`          | meeting_id, meeting_type, manifest_ref                                   | object_namespace                             | Runtime Kernel / Controller                      | 创建失败则 Meeting 不可启动。                                 |
| `register_artifact_candidate(...)`      | artifact_candidate, runtime_identity, permission_snapshot, trace_context | RegistryOperationResult                      | Controller / Agent Output Normalizer             | schema / permission 失败则 rejected 或 repair_required。 |
| `register_runtime_object(...)`          | object_kind, object_payload_ref, source_refs                             | object_ref, object_record                    | Message System / Event Service / Action Pipeline | 缺 source 则 trace-only 或 reject。                     |
| `validate_object_contract(...)`         | object_candidate, contract_ref                                           | validation_result                            | Normalizer / Quality Gate / Controller           | 失败返回 detailed violations。                           |
| `resolve_object_ref(...)`               | object_ref, requester_context, permission_snapshot                       | resolved_object / summary / denied           | Context Manager / Output Synthesizer             | 权限不足返回 denied，不抛 payload。                           |
| `link_objects(...)`                     | from_ref, relation_type, to_ref, relation_policy                         | relation_record                              | Message System / Action Pipeline / Memory        | 任一 ref 无效则失败并写 Trace。                               |
| `promote_artifact(...)`                 | artifact_ref, promote_to, stage_policy, permission_snapshot              | promote_result, state_patch_proposal         | Controller / Stage Runtime                       | Gate 未通过则 block。                                    |
| `invalidate_object(...)`                | object_ref, reason, invalidation_scope                                   | invalidation_result, rollback_patch_proposal | Quality Gate / Permission Runtime / Controller   | 若已 Final 输出则 human review。                          |
| `detect_object_conflicts(...)`          | object_refs, conflict_policy                                             | conflict_report                              | Turn Runtime / Stage Runtime                     | 发现 blocking conflict 则暂停 promote。                   |
| `create_registry_snapshot(...)`         | meeting_id, stage_id, object_scope                                       | registry_snapshot_ref                        | State Management Agent / Controller              | Trace 失败则 audit_degraded。                           |
| `prepare_context_artifact_set(...)`     | agent_id, stage_id, context_budget, visibility_policy                    | artifact_summary_refs, excluded_refs         | Context Manager / Agent Invocation Gateway       | 超预算则摘要替代。                                           |
| `prepare_memory_commit_candidates(...)` | artifact_refs, memory_policy                                             | memory_commit_requests                       | Memory Commit Pipeline                           | 不合规对象 skip。                                         |
| `audit_registry_consistency(...)`       | registry_snapshot_ref, trace_range                                       | audit_result                                 | Trace Replay Audit                               | 返回 inconsistencies，不直接修复。                           |
| `restore_artifact_version(...)`         | artifact_ref, target_version, permission_snapshot                        | restore_result, state_patch_proposal         | Rollback Manager / Controller                    | 权限不足 human review。                                  |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                         | 特殊规则                                               | 输出影响                            |
| ------ | ------------------------------ | -------------------------------------------------- | ------------------------------- |
| 创意推进   | 保存创意候选、灵感来源、筛选矩阵、迭代版本。         | 发散阶段 artifact 多但不早 promote；收敛阶段才 promote。          | Final Output 引用被采纳创意和淘汰原因。      |
| 方案评审   | 保存方案版本、评价矩阵、风险清单、证据包。          | 每个结论必须绑定 evidence artifact。                        | 输出可追踪到评分依据与评审 Agent。            |
| 红队挑战会议 | 保存攻击路径、风险证据、反驳记录、缓解建议。         | 高危 artifact 默认 restricted，不直接对所有 Agent 可见。         | Final Output 包含风险对象与处理状态。       |
| 剧情推演   | 保存剧情分支、世界状态快照、角色行为候选。          | 分支 Timeline 下 artifact 必须绑定 branch_id。             | 输出可说明剧情路径来自哪个分支。                |
| 决策会议   | 保存候选决策、权重表、投票记录、少数意见。          | promoted decision 必须有 criteria、tradeoff、risk refs。 | Final Decision 可审计、可回滚。         |
| 历史人物扮演 | 保存历史资料引用、角色发言、时代边界记录。          | 严格 historical_scope；未来资料不可注入角色 Context。            | 输出区分“角色可知”和“系统旁白”。              |
| 沙盒推演   | 保存环境状态、事件结果、仿真日志、策略变化。         | 每轮 Turn 产生 state_snapshot artifact。                | 支持 Replay 某一轮沙盒状态。              |
| 头脑风暴   | 保存大量 idea artifacts、聚类结果、投票结果。 | 早期允许低质量 pending artifact；后期 Gate 筛选。               | 输出包含创意池、聚类、Top candidates。      |
| 小说人物模拟 | 保存人物认知状态、关系变化、剧情证据。            | cognitive_scope 强约束；人物不能读取未来 artifact。             | 输出能追踪人物行为依据。                    |
| 宣发方案评价 | 保存传播方案、品牌风险、受众反馈、No-Go 证据。     | 高风险 artifact 可触发 veto_policy。                      | Final Output 必须显示风险证据与是否 No-Go。 |

最依赖本模块的会议类型：

```text
1. 决策会议：因为候选、权重、证据、最终决策必须可追踪。
2. 方案评审：因为评价矩阵和证据链必须结构化。
3. 红队挑战会议：因为风险对象、攻击路径和缓解措施必须可审计。
4. 剧情推演 / 沙盒推演：因为分支、状态快照、回滚强依赖 artifact version。
5. 小说人物模拟 / 历史人物扮演：因为 Context 隔离依赖对象可见性。
```

适配方式不是重写模块，而是通过：

```text
Meeting Type Template
+ Object Contract
+ Artifact Policy
+ Visibility Policy
+ Retention Policy
+ Quality Gate Contract
+ Promotion Rule
```

---

## 19. 运行示例

### 19.1 示例一：正常路径 —— 决策会议中注册并提升评估矩阵

#### 输入

```text
会议类型：决策会议
当前 Stage：stage_option_evaluation
当前 Turn：turn_02
Agent：Finance Reviewer
Agent 输出：一份 JSON 评分矩阵，比较方案 A / B / C 的成本、风险、ROI
```

#### 当前 Stage

```text
stage_option_evaluation:
  goal: 评估候选方案
  required_artifacts:
    - evaluation_matrix
    - risk_summary
  completion_rule:
    - 至少一个 validated evaluation_matrix
    - 至少一个 promoted risk_summary
```

#### 触发该模块的原因

```text
agent.output.generated
→ Agent Output Normalizer 抽取 evaluation_matrix artifact_candidate
→ Controller 调用 register_artifact_candidate
```

#### 模块处理过程

```text
Step 1: 检查 meeting namespace 存在。
Step 2: 校验 object_type = evaluation_matrix 在 Manifest 中声明。
Step 3: 校验 JSON schema，字段完整。
Step 4: 检查 Finance Reviewer 有 artifact.create:evaluation_matrix 权限。
Step 5: 计算 content_hash，未发现重复。
Step 6: 保存 payload 到 Artifact Store。
Step 7: 注册 Object Record。
Step 8: 建立 message → artifact relation。
Step 9: 生成 state_patch_proposal。
Step 10: 发布 artifact.created event。
```

#### 输出对象

```yaml
artifact_ref: "artifact:m_decision_001:evaluation_matrix:finance:v1"
object_ref: "obj:m_decision_001:artifact:0081"
state_patch_proposal: "patch:add_stage_artifact:0081"
event: "artifact.created"
controller_instruction:
  action: "continue"
  requires_context_refresh: true
```

#### 对 Controller 的影响

```text
Controller 继续当前 Stage。
Context Manager 在后续 Agent 调用中可以注入该矩阵摘要。
Stage 完成前，Controller 调用 promote_artifact 将其提升为 Stage Output 候选。
```

#### 对 State / Memory / Trace 的影响

```text
State:
  stage_state.artifact_refs 增加 evaluation_matrix ref。

Memory:
  暂不写长期 Memory，因为它只是阶段候选。

Trace:
  记录 artifact 注册、schema 校验、权限判断、content_hash、source_message。
```

#### 最终结果

```text
Stage 完成时，该评估矩阵被 Quality Gate 通过并 promoted。
Final Output 中的决策建议可以引用它作为依据。
```

---

### 19.2 示例二：异常 / 冲突 / 降级路径 —— Turn Mode 并发生成同名决策矩阵但内容冲突

#### 输入

```text
会议类型：方案评审
当前 Stage：stage_convergence
当前模式：Turn Mode
两个 Agent 并发输出：
- Agent A 生成 decision_matrix，推荐方案 A
- Agent B 也生成 decision_matrix，但推荐方案 C
两者 semantic_key 相同，但 content_hash 不同
```

#### 当前 Stage

```text
stage_convergence:
  goal: 收敛为一份可解释方案推荐
  required_artifacts:
    - decision_matrix
    - evidence_pack
  quality_gate:
    - conflict_gate
    - evidence_binding_gate
```

#### 触发该模块的原因

```text
两个 artifact_candidate 同时注册
semantic_key = final_decision_matrix
content_hash 不同
promotion target 都是 stage_output
```

#### 模块处理过程

```text
Step 1: 两个 artifact 先进入 pending。
Step 2: detect_object_conflicts 发现同 semantic_key 冲突。
Step 3: 两个 artifact 均不得直接 promoted。
Step 4: 生成 object.conflict_detected event。
Step 5: 生成 controller_instruction = trigger_merge_or_arbiter。
Step 6: 生成 state_patch_proposal，将两个对象记录为 conflicting_artifact_refs，而不是 stage_output_refs。
Step 7: Trace 记录冲突来源、两个 hash、两个 Agent、两个 message_ref。
```

#### 输出对象

```yaml
conflict_report:
  conflict_type: "same_semantic_key_different_payload"
  semantic_key: "final_decision_matrix"
  conflicting_refs:
    - "artifact:m_001:decision_matrix:agent_a:v1"
    - "artifact:m_001:decision_matrix:agent_b:v1"
  severity: "blocking"

controller_instruction:
  action: "pause_stage_completion"
  next_step: "invoke_conflict_resolver"
  degraded_if_unresolved: true

emitted_events:
  - "event:object.conflict_detected"
```

#### 对 Controller 的影响

```text
Controller 不允许 Stage 直接完成。
Controller 调用 Conflict Resolver Service Agent 或 Quality Gate Arbiter。
如果无法解决，则 Stage Output 标记 partial / degraded。
```

#### 对 State / Memory / Trace 的影响

```text
State:
  stage_state.conflicting_artifact_refs 记录两个冲突对象。
  stage_state.promoted_output_refs 不写入它们。

Memory:
  不写长期 Memory。

Trace:
  记录冲突检测、阻断原因、后续处理指令。
```

#### 最终结果

```text
如果 Conflict Resolver 合并出新 decision_matrix:v2，则 v2 被 promoted。
如果无法合并，Final Output 必须显示“决策矩阵存在冲突，本阶段降级为 partial recommendation”。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Meeting 级 object namespace。
2. ArtifactRecord 基础结构。
3. ObjectRegistryRecord 基础结构。
4. artifact_ref / object_ref 统一格式。
5. register_artifact_candidate API。
6. resolve_object_ref API。
7. promote_artifact API。
8. 基础 schema validation。
9. 基础 permission check。
10. State 只保存 refs，不保存 payload。
11. Trace 记录 register / promote / reject。
12. Stage Output 引用 promoted artifacts。
13. Context Manager 可以按 artifact_ref 获取摘要。
14. 简单 content_hash 去重。
```

### 20.2 MVP 可以不做

```text
1. 分布式对象存储。
2. 复杂对象关系图数据库。
3. 语义去重。
4. 多分支 Timeline。
5. 跨 Meeting artifact 复用。
6. 自动 redaction。
7. 可视化 DAG Debug。
8. 异步大文件处理。
9. 多版本 diff。
10. 完整 retention / cold storage。
11. 高级 Impact Analysis。
12. 自动 Replay 修复。
```

### 20.3 MVP 数据结构

```yaml
artifact_record_mvp:
  artifact_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  object_type: string
  semantic_key: string
  payload_format: "json" | "markdown" | "text"
  payload: object | string
  content_hash: string
  source_message_ref: string
  source_agent_id: string
  lifecycle_state: "pending" | "validated" | "promoted" | "invalidated"
  visibility_scope: "agent_scope" | "stage_scope" | "meeting_scope" | "final_visible"
  created_at: string
  trace_ref: string

object_registry_record_mvp:
  object_id: string
  object_kind: "artifact" | "message" | "event" | "state_patch"
  current_ref: string
  lifecycle_state: string
  source_ref: string
  content_hash: string
  metadata: object

state_ref_patch_mvp:
  patch_id: string
  target_state: "stage_state" | "meeting_state" | "output_state"
  operation: "append_ref" | "set_ref" | "remove_ref"
  path: string
  value_ref: string
```

### 20.4 MVP Runtime 流程

```text
Agent Output
→ Normalizer 抽取 artifact_candidate
→ register_artifact_candidate
→ schema check
→ permission check
→ hash 去重
→ 保存 ArtifactRecord
→ 返回 artifact_ref
→ 生成 state_patch_proposal
→ State Manager commit ref
→ Trace Record
→ Stage Output 只引用 promoted artifact
```

### 20.5 MVP 验收标准

| 验收项              | 标准                                           |
| ---------------- | -------------------------------------------- |
| Artifact 可注册     | Agent 输出中的结构化对象能生成 artifact_ref。             |
| State 不存 payload | Stage State 只保存 artifact_ref。                |
| Schema 可校验       | 不合规 artifact 不进入 promoted。                   |
| 权限可阻断            | 无权限 Agent 不能创建 final_visible artifact。       |
| Trace 可追踪        | 能看到 artifact 来源、hash、注册结果。                   |
| Context 可裁剪      | Agent Invocation 可只注入 artifact summary。      |
| Stage Output 可引用 | Stage Output 通过 artifact_ref 引用结构化产物。        |
| 冲突可检测            | 同 semantic_key 不同 hash 至少能标记 conflict。       |
| 降级可表达            | 非关键 artifact 失败可 degraded，关键 artifact 失败可阻断。 |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                       |
| --------------- | ------------------------------------------------------------------------ |
| 并发              | 支持多 Agent 并发注册、乐观锁、pending object、conflict resolution。                   |
| 分支 Timeline     | artifact 绑定 branch_id / timeline_id，支持剧情推演、沙盒推演。                         |
| 多候选方案           | 支持 candidate_set、ranking_set、promotion policy。                           |
| 回滚              | artifact version restore、registry snapshot restore、State Patch rollback。 |
| 权限系统            | 对象级 ACL、能力检查、动态可见性、redaction。                                            |
| 可视化调试           | 对象 DAG、Stage artifact timeline、promotion path、conflict graph。            |
| Replay          | 基于 registry snapshot + content_hash + trace 重放。                          |
| 审计              | 检查越权引用、无证据 claim、invalidated object 泄漏。                                  |
| 质量门禁            | 对 artifact 进行 schema、evidence、integrity、visibility、retention gate。       |
| Memory Commit   | 支持 artifact → memory summary → long-term memory 的可控路径。                   |
| Trace 压缩        | 大量对象操作可压缩为 snapshot + diff。                                              |
| Artifact 管理     | 文件、图表、表格、JSON、向量摘要、多模态对象统一管理。                                            |
| Runtime Patch   | 用户中途修改参数时，对受影响 artifact 做 invalidation / revalidation。                   |
| Impact Analysis | 某 artifact 被撤销后，找到受影响的 Message、Stage Output、Final Output、Memory。         |
| 跨会议复用           | 将 stable artifact promoted 到 project-level registry。                     |
| 语义索引            | 支持按 claim、risk、decision、evidence 类型检索 artifact。                          |
| 合规留存            | 支持 retention、legal hold、export control。                                  |

---

## 22. 工程落地建议

### 22.1 模块形态

```text
Artifact Store 与 Object Registry 应该实现为：
Runtime Component + Registry + Store + Protocol Layer

不应该实现为：
普通 Agent、Judge Agent、Output Agent、Memory Agent
```

### 22.2 是否需要独立服务

| 阶段  | 建议                                                          |
| --- | ----------------------------------------------------------- |
| MVP | 不需要独立微服务，可作为 Runtime 内模块。                                   |
| 中期  | Registry 可独立为服务，支持多 Meeting 并发。                             |
| 完整版 | Artifact Store 可拆为 Blob Store + Metadata DB + Search Index。 |

### 22.3 是否需要持久化

需要。

| 数据                | 存储建议                            |
| ----------------- | ------------------------------- |
| Artifact metadata | PostgreSQL / SQLite MVP。        |
| Artifact payload  | 本地文件 / S3 / MinIO / Blob Store。 |
| Object Registry   | PostgreSQL 表或文档数据库。             |
| Object Relation   | 关系表；完整版可用图数据库或图索引。              |
| Trace             | Append-only log / Event Store。  |
| Registry Snapshot | JSON snapshot + hash。           |
| Summary           | KV / 文档存储。                      |

### 22.4 是否需要缓存

需要，但不能替代 Registry。

```text
- Context 常用 artifact summary 可缓存。
- resolve_object_ref 可缓存。
- permission result 可短期缓存。
- content_hash 去重索引可缓存。
```

缓存失效条件：

```text
- artifact redacted
- artifact invalidated
- permission changed
- stage changed
- context budget changed
- registry snapshot advanced
```

### 22.5 是否需要事件驱动

需要。

关键事件：

```text
artifact.created
artifact.validated
artifact.promoted
artifact.archived
artifact.redacted
artifact.invalidated
object.registered
object.conflict_detected
object.relation.created
registry.snapshot.created
registry.audit.failed
```

### 22.6 是否需要事务

需要。

事务边界：

```text
Artifact payload save
+ ObjectRegistryRecord write
+ ObjectRelation write
+ StatePatchProposal create
+ TraceRecord write
```

MVP 可以采用简化事务：

```text
先写 ArtifactRecord pending
再提交 State Patch
成功后 lifecycle_state = committed
失败则 lifecycle_state = pending_or_invalidated
```

### 22.7 是否需要异步执行

| 场景                       | 是否异步          |
| ------------------------ | ------------- |
| 小 JSON artifact          | 同步            |
| 大文件 / 图像 / 表格            | 异步            |
| hash / schema validation | 同步优先          |
| semantic dedupe          | 异步            |
| audit consistency scan   | 异步            |
| trace compression        | 异步            |
| memory commit            | 异步或 Stage 后执行 |

### 22.8 是否需要测试桩

需要。

测试桩包括：

```text
- FakeArtifactStore
- InMemoryObjectRegistry
- MockPermissionRuntime
- MockQualityGateArbiter
- MockStateManagementAgent
- MockTraceWriter
- FixtureObjectContracts
- FixtureMeetingTemplates
```

### 22.9 是否需要可视化 Debug

完整版本需要。

Debug 面板：

```text
Meeting Object Namespace
→ Stage Artifact List
→ Pending / Validated / Promoted / Invalidated Objects
→ Object Relation Graph
→ Source Message / Agent / Stage
→ Quality Gate Results
→ Permission Decisions
→ State Patch Links
→ Memory Commit Links
→ Trace Timeline
```

### 22.10 推荐工程结构

```text
/modules/artifact-object-registry/
  index.ts
  types.ts
  contracts.ts
  runtime.ts
  registry.ts
  artifact-store.ts
  resolver.ts
  validator.ts
  permission.ts
  lifecycle.ts
  promotion.ts
  conflict-detector.ts
  relation.ts
  snapshot.ts
  context-adapter.ts
  memory-adapter.ts
  state-patch-adapter.ts
  event-adapter.ts
  trace.ts
  audit.ts
  policies/
    artifact-policy.ts
    retention-policy.ts
    visibility-policy.ts
    promotion-policy.ts
  storage/
    local-artifact-store.ts
    sqlite-registry-store.ts
    s3-artifact-store.ts
  tests/
    register-artifact.test.ts
    promote-artifact.test.ts
    resolve-object-ref.test.ts
    permission-denied.test.ts
    conflict-detection.test.ts
    rollback.test.ts
    replay-audit.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                             |
| ----------------------------------------- | ---: | ------------------------------------------------------------------------------ |
| Stage-driven                              |    是 | Artifact 注册、promote、Stage Output 引用都绑定 Stage / Turn，不允许自由群聊式产物漂浮。              |
| Controller 轻量调度                           |    是 | Controller 只调用 API 并解释结果，不内置对象存储、权限、去重、版本、Gate 逻辑。                             |
| Service / Participant 分离                  |    是 | 本模块不是 Participant Agent，也不是普通 Service Agent；它是 Runtime Component。              |
| Agent Output 不直写 State                    |    是 | Agent 输出先经 Normalizer，再注册 Artifact，再生成 State Patch Proposal。                   |
| Message / Event / Action / State Patch 分层 |    是 | Message 只携带 refs；Event 记录事实；Action 操作对象；State Patch 写引用。                       |
| Context 动态刷新且不污染                          |    是 | Context Manager 通过 artifact summary、visibility、budget 解析对象，不塞全部 payload。       |
| Permission / Capability 受控                |    是 | create/read/promote/export/redact/memory_commit 都走权限检查。                        |
| Quality Gate 过程化                          |    是 | register、resolve、promote、final output、memory commit 前都有 Gate。                  |
| Trace / Replay 可用                         |    是 | 保存 object_ref、artifact_ref、hash、版本、source、permission、gate、patch。               |
| Memory Commit 受控                          |    是 | 只有 promoted / validated / memory_eligible artifact 才能生成 memory_commit_request。 |
| 可降级、可中断、可回滚                               |    是 | 支持 rejected、degraded、pending_conflict、invalidated、rollback_patch。              |
| 可工程落地                                     |    是 | 提供 MVP 数据结构、API、事务边界、测试桩、工程目录。                                                 |

---

# 最终总结

```text
Artifact Store 与 Object Registry 的本质不是“文件存储”，而是 Multi-Agent Meeting Runtime 的对象身份层、产物引用层和可追踪存储层。

它把 Agent / Stage / Turn / Message / Event / Action / State / Memory / Output 中产生的所有关键产物，从不可控自然语言变成可注册、可校验、可引用、可授权、可回放、可审计的 Runtime Object。

MVP 只需要做到：
- artifact_ref / object_ref
- 基础 ArtifactRecord
- 基础 ObjectRegistryRecord
- schema validation
- permission check
- hash 去重
- State 只写 refs
- Trace 可追踪
- Stage Output 引用 promoted artifact

完整版可以继续扩展到：
多版本、分支 Timeline、并发冲突、对象图、回滚、可视化 Debug、Replay Audit、Memory Commit、Impact Analysis 和企业级对象治理。
```
