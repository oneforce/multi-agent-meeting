以下文档基于你附件里的核心设计原则：Stage Contract、Quality Gate 绑定、结构化输出约束、事件驱动、State Patch 受控写入、Service/Participant 分离、Trace/Replay 等约束进行推导。  

# 400_Quality Gate Arbiter 设计模块设计文档

## 1. 模块一句话定义

**Quality Gate Arbiter 是 Multi-Agent Meeting Runtime 中负责“质量门禁仲裁”的 Runtime Policy Service，它在 Stage、Turn、Agent Output、Message、Event、Action、State Patch、Output 等关键节点汇总 Gate 结果、解释规则冲突、生成 Controller Instruction，决定流程是继续、修复、降级、阻断、回滚、人工复核还是终止。**

命名建议：

```text
推荐名称：Quality Gate Arbiter
中文名称：质量门禁仲裁器
不建议名称：Quality Judge / Quality Agent / Supervisor Agent
```

原因是：它不是具体 Judge，也不是普通 Service Agent；它是 Runtime Component + Policy Service。具体质量检查可以由 Schema Gate、Evidence Gate、Risk Gate、Consistency Gate、Supervisor Agent、Evaluator Skill 执行；Arbiter 负责汇总、裁决和返回运行时决策。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题                          | 表现                                      | 后果                                 |
| --------------------------- | --------------------------------------- | ---------------------------------- |
| 流程控制问题                      | 每个 Gate 自己决定是否继续                        | Controller 需要理解所有 Gate 细节，变成上帝对象   |
| Agent 输出不可控                 | Agent 输出通过了格式检查，但证据不足、越界或冲突             | 劣质内容进入 Stage Output / Final Output |
| State 污染问题                  | Gate 失败后仍然提交 State Patch                | 错误结论、幻觉、冲突事实写入 State               |
| Message / Event / Action 混乱 | Message 合法但 Action 越权，Event 合法但不应触发状态更新 | 分层协议失效                             |
| Context 污染问题                | Gate 发现认知越界后，没有统一机制刷新上下文                | 后续 Agent 继续基于污染上下文发言               |
| Trace / Replay 不可用          | Gate 结果散落在各模块日志中                        | 无法解释为什么某个 Stage 被降级或终止             |
| 质量门禁缺失                      | 只在 Final Output 前检查                     | 过程错误已经污染 State、Memory 和输出          |
| 工程扩展困难                      | 每新增一个 Gate 都要修改 Controller              | Gate 系统不可插拔、不可配置、不可测试              |

### 2.2 它解决的核心矛盾

```text
自然语言输出 vs 结构化 Runtime
Agent 自主性 vs 系统可控性
流程灵活性 vs 状态一致性
上下文充分性 vs 认知隔离
并发执行 vs 事务安全
质量判断复杂性 vs Controller 轻量化
多个 Gate 结果冲突 vs 单一 Runtime 决策
局部检查通过 vs 全局流程不可接受
```

Quality Gate Arbiter 的核心价值是：

```text
把“多个质量检查结果”统一裁决为“一个 Runtime 可执行决策”。
```

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                                        |
| ------------------------- | ---: | --------------------------------------------------------- |
| Runtime Kernel 层          |    是 | 影响 Runtime 是否继续、暂停、回滚、终止                                  |
| Controller 层              | 间接属于 | Controller 调用它，但不内置它的判断逻辑                                 |
| Protocol 层                |    是 | 检查 Agent Output / Message / Event / Action / Patch 的协议合规性 |
| Message / Event 层         |    是 | 读取消息和事件质量，不直接替代 Message System / Event Service            |
| Agent Invocation 层        |    是 | 调用前后都可触发 Gate 仲裁                                          |
| State Management 层        |    是 | State Patch 提交前必须经过 Gate 仲裁                               |
| Context Management 层      |    是 | 失败时可要求 Context Refresh / Context Repair                   |
| Memory 层                  |    是 | 决定哪些 Gate 结果可以进入 Memory Commit                            |
| Quality Gate 层            | 是，核心 | 本模块是 Gate 结果的仲裁中心                                         |
| Trace / Audit 层           |    是 | 所有仲裁结果必须可追踪、可回放、可审计                                       |
| Permission / Capability 层 |    是 | Gate 可检查权限，权限失败可触发 Block / Review                         |
| Artifact / Object Store 层 | 间接属于 | 可引用证据对象、报告对象、候选方案对象                                       |

### 3.2 和系统对象的关系

| 对象                               | 关系                                                                    |
| -------------------------------- | --------------------------------------------------------------------- |
| Meeting Controller               | Controller 调用 Arbiter 获取统一决策；Controller 只执行返回指令                       |
| Runtime Kernel                   | Kernel 将 Arbiter 决策作为流程推进、事务提交、回滚、终止的依据之一                             |
| Stage Runtime                    | Stage 启动前、执行中、完成前都可调用 Arbiter                                         |
| Turn Runtime                     | Turn Mode 中，Arbiter 负责判断单轮是否有效、是否继续收敛、是否结束 Turn                       |
| Agent Invocation Gateway         | Agent 调用前检查 Context / Permission；调用后检查 Output / Protocol / Safety     |
| Agent Output Normalizer          | Normalizer 输出结构化对象后，Arbiter 判断其是否可进入 Message / Event / Action 链路      |
| Message System                   | Arbiter 读取 Message 质量，不直接负责消息存储和路由                                    |
| Event Service                    | Arbiter 订阅关键 Event，也可发布 gate.failed、repair.required、stage.blocked 等事件 |
| Action Pipeline                  | Arbiter 校验 Action Proposal 是否合规、越权、冲突、低质量                             |
| State Management Agent           | Arbiter 不写 State，只生成 State Patch Proposal 或阻止 Patch 提交                |
| Memory System                    | Arbiter 生成 Memory Commit Request，但不直接写入长期记忆                           |
| Context Manager                  | Arbiter 可要求重新构建 Context View，或标记 Context 污染                           |
| Quality Gate Arbiter             | 本模块本身；负责统一 Gate 编排、结果聚合、冲突裁决、流程指令                                     |
| Trace Replay Audit               | Arbiter 写入 Trace Record，支持 replay 时复现当时决策                             |
| Permission Runtime               | Arbiter 调用 Permission Runtime 检查权限，或消费 permission_snapshot            |
| Artifact Store / Object Registry | Arbiter 通过 object_ref 引用 evidence、candidate、risk、report，不直接管理对象       |

---

## 4. 模块核心职责

| 职责                   | 说明                                             | 输入                              | 输出                            | 触发时机                    | 下游影响                                     |
| -------------------- | ---------------------------------------------- | ------------------------------- | ----------------------------- | ----------------------- | ---------------------------------------- |
| Gate Plan 解析         | 根据 Stage Contract / Meeting Type 解析当前需要哪些 Gate | stage_contract, gate_policy     | gate_execution_plan           | Stage 启动前               | 决定后续检查项                                  |
| Gate Result 聚合       | 汇总多个 Gate / Supervisor / Skill 的检查结果           | gate_results[]                  | aggregated_gate_result        | Gate 执行后                | 给 Controller 单一判断入口                      |
| Gate 冲突裁决            | 处理一个 Gate pass、另一个 Gate block 的冲突              | gate_results, priority_policy   | arbiter_decision              | 多 Gate 完成后              | 决定 continue / repair / block             |
| 流程指令生成               | 将质量结果转成 Controller 可执行指令                       | aggregated_result               | controller_instruction        | 任意质量检查后                 | 影响 Stage 是否继续                            |
| Agent Output 门禁      | 判断 Agent 输出是否可进入 Message/Event/Action 链路       | normalized_agent_output         | gate_result                   | Agent 输出后               | 防止非法输出扩散                                 |
| Message / Event 门禁   | 判断消息或事件是否可被路由、转换或触发                            | message/event                   | gate_result                   | Message 生成后 / Event 入队前 | 影响路由、转换、触发                               |
| Action / Patch 门禁    | 判断 Action / State Patch 是否可提交                  | action_proposal, patch_proposal | gate_result / block_reason    | Action 生成后 / Patch 提交前  | 防止 State 污染                              |
| Context 污染检测         | 判断当前上下文是否超预算、越权、认知污染                           | context_view, visibility_policy | context_refresh_request       | Agent 调用前 / 输出异常后       | 触发 Context Refresh                       |
| Repair Loop 决策       | 判断失败后是否可修复、由谁修复、修复几次                           | failed_gate_result              | repair_instruction            | Gate 失败后                | 触发 re-normalize / re-run / re-synthesize |
| 降级决策                 | 判断是否 partial / degraded / skipped              | failure_context                 | degraded_state_patch_proposal | 无法修复但可继续时               | 影响 Stage Output / Final Output           |
| No-Go / Terminate 决策 | 判断严重风险、权限违规、状态冲突是否必须终止                         | risk_result, permission_result  | no_go_instruction             | 严重失败时                   | 阻断 Stage 或终止 Meeting                     |
| Trace 记录             | 记录每次 Gate、裁决、修复、降级、阻断原因                        | arbiter_runtime_record          | trace_record                  | 每次运行后                   | 支持 Replay / Audit                        |

---

## 5. 模块不负责什么

| 不负责事项                | 应由谁负责                                              | 原因                                |
| -------------------- | -------------------------------------------------- | --------------------------------- |
| 不直接主持会议              | Meeting Controller                                 | 防止 Arbiter 变成 Controller          |
| 不直接生成 Agent 内容       | Participant Agent                                  | Arbiter 只做门禁与仲裁                   |
| 不直接替代具体 Gate         | Quality Gate Worker / Supervisor Agent / Validator | Arbiter 汇总结果，不做所有检查               |
| 不直接写 State           | State Management Agent                             | State 只能经受控 Pipeline 修改           |
| 不直接写 Memory          | Memory System / Memory Commit Pipeline             | Arbiter 只发起 Memory Commit Request |
| 不负责 Message 存储与路由实现  | Message System                                     | Arbiter 只判断是否允许路由或转换              |
| 不负责 Event Queue 调度细节 | Event Service                                      | Arbiter 可发布/阻断事件，但不维护队列           |
| 不负责权限模型定义            | Permission Runtime                                 | Arbiter 调用权限检查，不拥有权限源             |
| 不负责 Context 构建细节     | Context Manager                                    | Arbiter 可要求刷新，但不拼接全部上下文           |
| 不负责最终报告写作            | Output Generator                                   | Arbiter 只决定是否允许输出完成               |

MVP 阶段也不做：

```text
复杂多模型评分
自动学习 Gate 权重
跨会议质量趋势分析
人类审批工作流 UI
全量可视化调试
复杂并发分支仲裁
```

---

## 6. 核心概念与数据对象

| 概念                     | 定义                   | 作用                                  | 生命周期               | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ---------------------- | -------------------- | ----------------------------------- | ------------------ | --------: | ---------: | ---------: | -----: |
| Quality Gate           | 单个质量检查定义             | 声明检查什么                              | Template 生命周期      |         是 |         可选 |          是 |     部分 |
| Gate Contract          | Stage 或对象绑定的 Gate 要求 | 规定必须通过哪些 Gate                       | Stage 生命周期         |         是 |         可选 |          是 |     部分 |
| Gate Execution Plan    | 本次运行实际要执行的 Gate 列表   | 指导 Gate 调用                          | Runtime 临时         |        可选 |          否 |          是 |      否 |
| Gate Result            | 单个 Gate 的检查结果        | 表示 pass / warn / fail / block       | 单次检查               |        可选 |       可选摘要 |          是 |     部分 |
| Aggregated Gate Result | 多个 Gate 结果聚合         | 形成统一质量视图                            | 单次仲裁               |        可选 |       可选摘要 |          是 |     部分 |
| Arbiter Decision       | 仲裁后的最终决策             | 指导 Controller 行为                    | 单次仲裁               |         是 |       可选摘要 |          是 |     部分 |
| Controller Instruction | 给 Controller 的可执行指令  | continue / repair / degrade / block | 单次仲裁               |         是 |          否 |          是 |      否 |
| Repair Instruction     | 修复指令                 | 指定修复目标、次数、责任模块                      | Repair Loop 生命周期   |         是 |          否 |          是 |     部分 |
| Degraded Marker        | 降级标记                 | 说明 partial / skipped / fallback     | Stage/Meeting 生命周期 |         是 |       是，摘要 |          是 |      是 |
| No-Go Decision         | 强阻断决策                | 阻止 Stage 完成或 Meeting 继续             | Meeting 生命周期       |         是 |       是，摘要 |          是 |      是 |
| Quality Evidence Ref   | Gate 使用的证据引用         | 支持可解释质量判断                           | 对象生命周期             |         是 |         可选 |          是 |     部分 |
| Quality Issue          | 质量问题对象               | 记录问题类型、严重度、修复建议                     | Stage 生命周期         |         是 |         可选 |          是 |     部分 |
| Gate Policy            | Gate 优先级、失败策略、阈值     | 支持配置化适配会议类型                         | Template 生命周期      |         是 |       是，模板 |          是 |      否 |
| Arbiter Runtime Record | 一次仲裁运行记录             | 支持 Replay / Audit                   | Trace 生命周期         |         否 |          否 |          是 |      否 |

对象层级建议：

```text
QualityGateContract
  → GateExecutionPlan
    → GateResult[]
      → AggregatedGateResult
        → ArbiterDecision
          → ControllerInstruction
          → StatePatchProposal?
          → ContextRefreshRequest?
          → MemoryCommitRequest?
          → TraceRecord
```

---

## 7. 输入与输出设计

### 7.1 输入

Quality Gate Arbiter 的输入应统一为 `quality_arbiter_input`。

```yaml
quality_arbiter_input:
  meeting_id: "m_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_evaluate_options"
  turn_id: "turn_03"
  agent_id: "agent_market_expert"
  invocation_reason: "agent_output_generated"

  current_state:
    meeting_state_ref: "state.meeting.m_001.v12"
    stage_state_ref: "state.stage.stage_evaluate_options.v04"
    turn_state_ref: "state.turn.turn_03.v02"

  current_context_view:
    context_view_id: "ctx_789"
    budget_used: 6200
    visibility_scope: "stage_scope"
    permission_scope_ref: "perm_snapshot_123"

  latest_agent_output:
    output_id: "ao_456"
    normalized_ref: "norm_456"
    output_type: "evaluation"

  latest_message:
    message_id: "msg_912"
    message_type: "agent.evaluation.message"

  latest_event:
    event_id: "evt_601"
    event_type: "agent.output.normalized"

  action_proposal:
    action_id: "act_034"
    action_type: "rank_candidates"

  state_patch_proposal:
    patch_id: "patch_055"
    target_state_layer: "stage_state"

  permission_snapshot:
    snapshot_id: "perm_snapshot_123"
    allowed_actions:
      - "propose_evaluation"
      - "rank_candidates"
    denied_actions:
      - "commit_final_decision"

  memory_snapshot:
    memory_refs:
      - "mem.prior.criteria.v2"
      - "mem.user_constraints.v1"

  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_stage_12"
```

### 7.2 输出

```yaml
quality_arbiter_output:
  arbiter_run_id: "qar_001"
  status: "completed"

  runtime_decision:
    decision: "repair_required" # continue | repair_required | degrade | block | no_go | terminate | human_review
    severity: "medium"
    confidence: 0.84
    reason_codes:
      - "missing_evidence_for_claim"
      - "schema_passed_but_evidence_failed"

  controller_instruction:
    instruction_type: "repair"
    target: "agent_output"
    repair_strategy: "request_evidence_binding"
    max_repair_attempts: 1
    continue_after_repair: true

  normalized_object:
    object_type: "aggregated_gate_result"
    object_ref: "qgr_001"

  message:
    emit: false

  event:
    emit: true
    event_type: "quality_gate.repair_required"
    payload_ref: "qgr_001"

  action_proposal:
    emit: false

  state_patch_proposal:
    emit: true
    patch_type: "mark_stage_partial_quality_issue"
    patch_ref: "patch_quality_001"

  context_refresh_request:
    emit: false

  quality_gate_request:
    emit: false

  memory_commit_request:
    emit: false

  trace_record:
    trace_id: "trace_abc"
    span_id: "span_qar_001"

  audit_result:
    replayable: true
    deterministic_inputs_captured: true

  user_visible_summary:
    visible: true
    summary: "当前阶段输出缺少部分证据绑定，系统已要求修复。"
```

---

## 8. Runtime 执行流程

### Step 1：Controller / Runtime Kernel 触发 Arbiter

输入：

```text
event / stage_status / agent_output / action_proposal / patch_proposal / output_candidate
```

处理：

```text
判断触发点属于 pre-stage、pre-agent、post-agent、pre-patch、pre-output、interrupt、replay 中哪一种。
```

输出：

```text
arbiter_invocation_context
```

同步 / 异步：

```text
强阻断类 Gate 同步执行；
非阻断观察类 Gate 可异步执行。
```

失败处理：

```text
输入缺失 → 返回 degraded 或 block，取决于 Gate Policy。
```

---

### Step 2：加载 Gate Contract 和 Policy

输入：

```text
meeting_type, stage_id, object_type, trigger_reason
```

处理：

```text
从 Meeting Type Template / Stage Contract / Runtime Manifest 中解析 Gate Contract。
```

输出：

```text
gate_execution_plan
```

是否触发 Event：

```text
可触发 quality_gate.plan.created
```

---

### Step 3：收集已有 Gate Result 或发起 Gate Request

输入：

```text
latest_object, gate_execution_plan
```

处理：

```text
如果 Gate Result 已存在，直接聚合；
如果缺少必要 Gate Result，生成 quality_gate_request 给对应 Gate Worker / Service Agent。
```

输出：

```text
gate_results[]
quality_gate_request[]
```

是否影响 Stage：

```text
如果 required Gate 尚未完成，Stage 进入 waiting_gate 状态。
```

---

### Step 4：校验 Gate Result 完整性

输入：

```text
gate_results[]
```

处理：

```text
检查 required gate 是否全部返回；
检查结果 schema 是否合规；
检查是否包含 reason_code、severity、evidence_ref。
```

输出：

```text
gate_result_validation
```

失败：

```text
Gate Result 不合规 → gate_result_invalid → repair_gate_result 或 block。
```

---

### Step 5：聚合结果并计算严重度

输入：

```text
gate_results, priority_policy, threshold_policy
```

处理：

```text
按照 severity、priority、hard_block、veto、confidence 聚合。
```

输出：

```text
aggregated_gate_result
```

典型规则：

```text
任何 hard_block Gate 失败 → block/no_go
required Gate 缺失 → waiting 或 block
optional Gate 失败 → warn/degrade
evidence Gate 失败但可修复 → repair
risk Gate 严重失败 → no_go
```

---

### Step 6：冲突仲裁

输入：

```text
aggregated_gate_result
```

处理：

```text
解决 pass/warn/fail/block 冲突。
```

输出：

```text
arbiter_decision
```

示例：

```text
SchemaGate: pass
EvidenceGate: fail
RiskGate: pass
=> repair_required，而不是 continue
```

---

### Step 7：生成 Controller Instruction

输入：

```text
arbiter_decision
```

处理：

```text
将质量判断转成 Runtime 可执行动作。
```

输出：

```text
controller_instruction
```

可能指令：

```text
continue_stage
pause_stage
retry_agent_invocation
repair_output
refresh_context
skip_turn
mark_degraded
rollback_transaction
block_state_patch
request_human_review
terminate_meeting
```

---

### Step 8：生成 Event / State Patch Proposal / Memory Commit Request

输入：

```text
controller_instruction, arbiter_decision
```

处理：

```text
根据决策生成对应副作用对象，但不直接提交。
```

输出：

```text
event
state_patch_proposal
memory_commit_request
trace_record
```

---

### Step 9：Trace 写入与返回

输入：

```text
all_inputs, all_outputs, decision_reason
```

处理：

```text
写入可回放 Trace。
```

输出：

```text
quality_arbiter_output
```

失败处理：

```text
Trace 写入失败：如果是强审计模式 → block；普通模式 → continue_with_trace_degraded。
```

---

### 简化流程图

```text
Controller / Runtime Kernel
→ Quality Arbiter Input
→ Load Gate Contract
→ Collect / Request Gate Results
→ Validate Gate Results
→ Aggregate Severity
→ Resolve Conflict
→ Decide Runtime Instruction
→ Emit Event / Patch Proposal / Context Request
→ Trace Record
→ Return to Controller
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 调用目的                                               |
| -------------------- | -------------------------------------------------- |
| Meeting 创建时          | 检查 Meeting Type 是否绑定必要 Gate Policy                 |
| Runtime Manifest 编译时 | 编译 Gate Contract 和 Gate Priority                   |
| Stage 启动前            | 检查 Stage 是否满足启动质量条件                                |
| Agent 调用前            | 检查 Context View / Permission / Invocation Contract |
| Agent 输出后            | 检查输出是否可进入 Message/Event/Action                     |
| Message 生成后          | 检查 Message 是否合规、是否可路由                              |
| Event 进入队列后          | 检查 Event 是否应阻断、降级或触发 Interrupt                     |
| Action 生成后           | 检查 Action 是否越权、危险或不合规                              |
| State Patch 提交前      | 检查 Patch 是否可提交                                     |
| Stage 完成前            | 检查 Stage Output 是否可接受                              |
| Final Output 前       | 检查最终输出是否满足证据、结构、风险、完整性                             |
| Interrupt 发生时        | 决定中断后如何恢复、降级、终止                                    |
| Replay / Debug 时     | 复现历史仲裁结果                                           |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
controller_to_quality_arbiter:
  invocation_reason: "stage_completion_requested"
  meeting_id: "m_100"
  meeting_type: "proposal_review"
  stage_id: "stage_risk_assessment"
  stage_contract_ref: "contract.stage_risk_assessment.v3"
  stage_output_ref: "out.stage_risk_assessment.v1"
  gate_policy_ref: "gate_policy.proposal_review.v2"
  state_refs:
    meeting_state: "state.meeting.m_100.v8"
    stage_state: "state.stage.stage_risk_assessment.v3"
  trace_context:
    trace_id: "trace_m_100"
    parent_span_id: "span_stage_risk"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
quality_arbiter_to_controller:
  decision: "degrade"
  severity: "medium"
  controller_instruction:
    type: "mark_stage_degraded_and_continue"
    reason: "optional_market_data_missing"
    next_stage_allowed: true
  state_patch_proposals:
    - patch_id: "patch_degraded_stage_risk"
      target: "stage_state"
      operation: "set"
      path: "/quality/degraded"
      value: true
  emitted_events:
    - event_type: "quality_gate.degraded"
      severity: "medium"
  trace_ref: "trace_m_100.span_qar_22"
  user_visible_summary:
    visible: true
    text: "风险评估阶段缺少可选市场数据，已标记为降级但允许继续。"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                | Controller 行为                            |
| --------------------- | ---------------------------------------- |
| continue              | 继续当前 Stage / Turn / Pipeline             |
| continue_with_warning | 继续，但记录 warning 并在 Stage Output 中显示       |
| repair_required       | 暂停推进，调用指定 Repair Loop                    |
| refresh_context       | 调用 Context Manager 重建 Context View       |
| retry_agent           | 通过 Agent Invocation Gateway 重新调用指定 Agent |
| skip_turn             | 跳过当前 Turn，进入下一 Turn 或收敛                  |
| degrade               | 提交 degraded State Patch，继续流程             |
| block                 | 阻断当前对象进入下游 Pipeline                      |
| rollback              | 调用 State Transaction 回滚已提交变更             |
| human_review          | 暂停流程，等待人工复核                              |
| no_go                 | 当前 Stage 不允许完成                           |
| terminate             | 终止 Meeting，并生成失败摘要                       |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                               |
| ----------------------- | ------------------------------------------------ |
| 是否读取 Message            | 是，读取 latest_message 和 message metadata           |
| 是否生成 Message            | 通常不生成业务 Message；可生成 system_message 类型的质量说明       |
| 是否修改 Message            | 不直接修改；可生成 message_patch_proposal 或 block routing |
| 是否决定 Message Routing    | 不替代 Routing Rule，但可阻止不合格 Message 路由              |
| 是否影响 Message Visibility | 是，可要求隐藏越权、污染、无效 Message                          |
| 是否影响 Message-to-Event   | 是，可阻止 Message 转 Event，或要求先 repair                |

典型处理：

```text
Message 合法但证据不足：
→ 不阻断消息存档
→ 阻止进入 Action Proposal
→ 触发 evidence_repair_required
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                        |
| --------------------- | ------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 agent.output.generated、stage.output.generated、state_patch.proposed 等 |
| 是否发布 Event            | 是，发布 quality_gate.passed / failed / repair_required / degraded / blocked  |
| 是否阻断 Event            | 可阻断高风险 Event 进入 Action Pipeline                                           |
| 是否重排 Event            | 不直接重排队列，但可返回 priority_hint                                                |
| 是否触发 Interrupt        | 是，严重 Gate 失败可触发 Runtime Interrupt                                         |
| 是否交给 Event Service 处理 | 是，所有事件发布和队列管理仍由 Event Service 完成                                          |

事件示例：

```yaml
event:
  type: "quality_gate.failed"
  source: "quality_gate_arbiter"
  severity: "high"
  payload:
    failed_gate: "permission_gate"
    target_object: "action_proposal.act_991"
    recommended_instruction: "block"
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                        |
| -------------------------------------- | --------------------------------------------------------- |
| 是否生成 Action                            | 通常不生成业务 Action；可生成 system_action_proposal，如 repair_output |
| 是否校验 Action                            | 是，检查 Action Schema、Capability、风险、证据                       |
| 是否将 Event 转为 Action                    | 不直接转换；Event-to-Action Pipeline 转换后由 Arbiter 门禁            |
| 是否判断 Action 越权                         | 是，但权限源来自 Permission Runtime                               |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，返回 allow / block / repair / human_review                |

典型规则：

```text
Agent 提议 action: commit_final_decision
但该 Agent 只有 propose_option 权限
→ Permission Gate fail
→ Arbiter decision = block
→ Action 不进入 State Patch Pipeline
```

### 10.4 和 State Patch 的关系

| 问题               | 设计                                            |
| ---------------- | --------------------------------------------- |
| 是否生成 Patch       | 可生成质量相关 Patch Proposal，如 degraded_marker      |
| 是否校验 Patch       | 是，检查 Patch 合法性、冲突、目标层、权限                      |
| 是否合并 Patch       | 不直接合并；交给 State Transaction / State Management |
| 是否回滚 Patch       | 不直接回滚；返回 rollback_instruction                 |
| 是否触发 Transaction | 是，可要求 patch 进入 transaction                    |
| 是否写入 State       | 不直接写入                                         |

影响 State 层：

| State 层       | 影响                                                 |
| ------------- | -------------------------------------------------- |
| Meeting State | 记录 meeting_quality_status、no_go、degraded_summary   |
| Stage State   | 记录 gate_results、stage_quality_status、repair_count  |
| Turn State    | 记录 turn_validity、turn_quality_issue                |
| Agent State   | 记录 agent_output_quality_summary，但不写角色认知事实          |
| Context State | 标记 context_polluted、context_refresh_required       |
| Memory State  | 生成 memory_commit_request，不直接写                      |
| Output State  | 标记 output_ready / output_blocked / output_degraded |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                            |
| -------------------------- | --------------------------------------------- |
| 是否参与 Context Refresh       | 是，但只发起 request，不构建上下文                         |
| 是否生成 Context View          | 否，由 Context Manager 生成                        |
| 是否裁剪上下文                    | 否，但可指出裁剪原因和污染点                                |
| 是否使用 Context Budget        | 是，读取 budget_used、budget_limit、overflow_policy |
| 是否依赖 Visibility Permission | 是，判断信息是否越权暴露                                  |
| 是否防止信息越界                   | 是，特别是认知越界、历史越界、证据越界、权限越界                      |
| 是否影响 Agent Invocation      | 是，可阻止 Agent 调用或要求重建 Context View              |

Context Gate 失败示例：

```text
小说人物模拟中，角色 Agent 的 Context View 包含未来章节信息。
→ Cognitive Boundary Gate fail
→ Arbiter decision = refresh_context
→ Controller 调用 Context Manager 重建 Context View
→ 原 Agent Invocation 不执行
```

### 11.2 Memory

| 类型                | 处理方式                          |
| ----------------- | ----------------------------- |
| Gate 原始细节         | Trace-only，不进入长期 Memory       |
| 严重质量问题摘要          | 可进入 Meeting Memory            |
| Final Output 降级说明 | 可进入 Memory                    |
| 临时 Repair 过程      | Trace-only                    |
| 用户可见 No-Go 原因     | 可进入 Output State 和 Memory 摘要  |
| 证据绑定结果            | 可选进入 Claim/Evidence Store     |
| Gate Policy       | Template Store，不是 Memory      |
| Arbiter Decision  | State + Trace，严重结果可压缩入 Memory |

Memory Commit 时机：

```text
Stage 完成后：提交 stage_quality_summary
Final Output 后：提交 final_quality_summary
Meeting 终止时：提交 termination_quality_summary
```

Memory Commit 失败处理：

| 场景                 | 处理                                   |
| ------------------ | ------------------------------------ |
| 非关键质量摘要写入失败        | continue_with_memory_degraded        |
| Final No-Go 原因写入失败 | retry_once；仍失败则 trace_only           |
| 证据对象写入失败           | block final output 或 degrade，取决于会议类型 |

---

## 12. 和 Permission / Capability 的关系

Quality Gate Arbiter 不定义权限模型，但必须消费权限结果或请求权限检查。

### 12.1 权限检查范围

```text
Agent 是否有资格产生某类 Message
Agent 是否有资格提出某类 Action
Service Agent 是否有资格执行 Gate
当前 Stage 是否允许写入目标 State Layer
当前 Context View 是否包含越权信息
当前 Output 是否能暴露给用户
当前 Memory Commit 是否允许长期写入
```

### 12.2 权限表

| 操作                       | 所需权限                                | 失败处理                                     |
| ------------------------ | ----------------------------------- | ---------------------------------------- |
| 执行 Gate Plan             | runtime.quality_gate.execute        | block 或 fallback_to_basic_gate           |
| 调用 Supervisor Agent      | service_agent.invoke.supervisor     | skip_optional_gate / block_required_gate |
| 读取 Stage State           | state.read.stage                    | block                                    |
| 读取 Agent Output          | agent_output.read                   | block                                    |
| 阻断 Message Routing       | message.routing.block               | human_review 或 block                     |
| 发布 quality event         | event.emit.quality                  | trace_only + degraded                    |
| 生成 State Patch Proposal  | state_patch.propose.quality         | trace_only，不写 State                      |
| 要求 Context Refresh       | context.refresh.request             | degrade 或 human_review                   |
| 要求 Rollback              | transaction.rollback.request        | human_review                             |
| 生成 Memory Commit Request | memory.commit.propose               | continue_with_memory_degraded            |
| 暴露用户可见摘要                 | output.user_visible.quality_summary | hide_internal_reason                     |

权限不足策略：

```text
required gate + 权限不足 → block
optional gate + 权限不足 → skip + degraded
final output gate + 权限不足 → human_review 或 terminate
state patch gate + 权限不足 → block patch
```

---

## 13. 和 Quality Gate 的关系

Quality Gate Arbiter 是 Gate 的仲裁层，不是所有 Gate 的执行器。

### 13.1 Gate 检查什么

| Gate                     | 检查内容                                | 触发时机              | 失败处理                     |
| ------------------------ | ----------------------------------- | ----------------- | ------------------------ |
| Input Completeness Gate  | Stage 必要输入是否齐全                      | Stage 启动前         | block / partial          |
| Context Quality Gate     | Context 是否越权、污染、超预算                 | Agent 调用前         | refresh_context          |
| Invocation Contract Gate | Agent 调用是否符合 Stage Contract         | Agent 调用前         | block invocation         |
| Output Schema Gate       | Agent / Stage Output 是否符合 schema    | 输出生成后             | repair / block           |
| Evidence Gate            | claim / decision / evaluation 是否有证据 | 评价、决策、输出前         | repair / degrade         |
| Consistency Gate         | 是否与 State / Memory / Timeline 冲突    | Action / Output 前 | repair / rollback        |
| Permission Gate          | Action / Patch / Output 是否越权        | Action / Patch 前  | block                    |
| Risk Gate                | 是否存在高风险、No-Go、不可发布内容                | Stage / Final 前   | no_go / human_review     |
| Convergence Gate         | Turn Mode 是否已收敛或重复                  | Turn 结束时          | continue_turn / end_turn |
| State Patch Gate         | Patch 是否合法、冲突、可事务提交                 | Patch 提交前         | block / rollback         |
| Memory Commit Gate       | 记忆写入是否符合策略                          | Memory Commit 前   | skip / degrade           |
| Final Quality Gate       | Final Output 是否完整、可解释、可追踪           | Final Output 前    | repair / no_go           |

### 13.2 Gate 失败后的处理顺序

```text
fail
→ 判断是否 hard_block
→ 判断是否可 repair
→ 判断是否可 degrade
→ 判断是否需要 human_review
→ 判断是否 terminate
```

推荐优先级：

```text
terminate > no_go > block > rollback > human_review > repair > degrade > warn > continue
```

### 13.3 Repair Loop

Repair Loop 必须有上限：

```yaml
repair_policy:
  max_attempts: 2
  allowed_targets:
    - agent_output
    - stage_output
    - context_view
    - state_patch_proposal
  forbidden_targets:
    - committed_memory
    - external_artifact_without_transaction
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 内容                | 是否必须 | 用途            |
| ----------------------- | ---: | ------------- |
| arbiter_input_ref       |    是 | Replay 输入     |
| gate_contract_ref       |    是 | 复现当时规则        |
| gate_execution_plan     |    是 | 复现执行计划        |
| gate_results            |    是 | 审计质量判断        |
| aggregation_policy      |    是 | 解释聚合逻辑        |
| arbiter_decision        |    是 | 解释 Runtime 决策 |
| controller_instruction  |    是 | 解释流程变化        |
| emitted_events          |    是 | 复现事件          |
| state_patch_proposals   |    是 | 复现状态影响        |
| permission_snapshot_ref |    是 | 审计越权判断        |
| failure_reason          | 条件必须 | 调试失败          |
| degraded_reason         | 条件必须 | 用户可解释         |
| repair_attempts         | 条件必须 | 防止无限修复        |
| timing / latency        |   可选 | 性能观测          |

### 14.2 Trace Record 示例

```yaml
quality_arbiter_trace_record:
  trace_id: "trace_m_100"
  span_id: "span_qar_22"
  module_name: "quality_gate_arbiter"
  trigger:
    reason: "stage_completion_requested"
    source: "meeting_controller"
  input_refs:
    stage_output_ref: "out.stage_risk_assessment.v1"
    gate_contract_ref: "gate_contract.risk_stage.v2"
    permission_snapshot_ref: "perm_snapshot_123"
  gate_results:
    - gate: "output_schema_gate"
      result: "pass"
      severity: "none"
    - gate: "evidence_gate"
      result: "warn"
      severity: "medium"
    - gate: "risk_gate"
      result: "pass"
      severity: "none"
  aggregation:
    policy: "hard_block_first_then_max_severity"
    final_severity: "medium"
  decision:
    type: "degrade"
    reason_codes:
      - "optional_evidence_missing"
    confidence: 0.87
  controller_instruction:
    type: "mark_stage_degraded_and_continue"
  emitted_events:
    - "quality_gate.degraded"
  state_patch_proposals:
    - "patch_degraded_stage_risk"
  replay:
    deterministic: true
    required_snapshots_captured: true
  created_at: "2026-06-29T14:20:00+08:00"
```

### 14.3 Replay 时如何复现

Replay 必须固定：

```text
Gate Contract 版本
Gate Policy 版本
Stage Output 快照
Permission Snapshot
Context View Snapshot
State Snapshot Ref
Gate Result 原始结果
Arbiter Aggregation Policy
```

Audit 检查：

```text
是否所有 required Gate 都执行
是否 hard_block 被错误忽略
是否 Controller 按 instruction 执行
是否 State Patch 在 Gate 失败后仍被提交
是否 degraded 标记进入 Stage Output / Final Output
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                   | 处理方式                                 |       是否中断 | 是否降级 | 是否写 Trace | 是否用户可见 |
| --------------- | ---------------------- | ------------------------------------ | ---------: | ---: | --------: | -----: |
| 输入缺失            | required field missing | block 或 partial                      | 视 Stage 而定 |    是 |         是 |     部分 |
| 输出不合规           | Schema Gate fail       | repair / block                       |         可能 |   可能 |         是 |     部分 |
| Message 无法解析    | Message Contract fail  | block routing                        |          否 |   可能 |         是 |      否 |
| Event 无法处理      | Event schema invalid   | dead-letter / block                  |         可能 |    是 |         是 |      否 |
| Action 越权       | Permission Gate fail   | block action                         |          是 |    否 |         是 |     部分 |
| State Patch 冲突  | Conflict Check fail    | block / rollback                     |          是 |   可能 |         是 |     部分 |
| Context 超预算     | Budget check fail      | refresh / compress                   |          否 |   可能 |         是 |      否 |
| Memory 写入失败     | Memory Commit fail     | retry / trace_only / degrade         |          否 |    是 |         是 |     部分 |
| Quality Gate 失败 | gate_result fail       | repair / degrade / block / no_go     |         可能 |   可能 |         是 |      是 |
| 并发冲突            | version mismatch       | retry transaction / rollback         |         可能 |   可能 |         是 |      否 |
| 权限不足            | capability denied      | block / human_review                 |         可能 |    否 |         是 |     部分 |
| Trace 写入失败      | trace append fail      | strong_audit: block；normal: degraded |         可能 |    是 |     是，如可写 |      否 |
| Runtime 超时      | timeout policy         | degrade / terminate                  |         可能 |    是 |         是 |      是 |
| Gate Result 冲突  | aggregation conflict   | priority_policy resolve              |          否 |   可能 |         是 |      否 |
| Repair 超限       | repair_count exceeded  | degrade / block / human_review       |         可能 |    是 |         是 |      是 |

---

## 16. 数据结构设计

### 16.1 QualityGateContract

```yaml
quality_gate_contract:
  contract_id: string        # Gate Contract 唯一 ID；state-persisted
  meeting_type: string       # 适用会议类型；state-persisted
  stage_id: string           # 绑定的 Stage；state-persisted
  trigger_points:            # 触发点；state-persisted
    - "pre_stage_start"
    - "post_agent_output"
    - "pre_state_patch_commit"
  required_gates:            # 必须执行的 Gate；state-persisted
    - gate_id: "schema_gate"
      hard_required: true
    - gate_id: "evidence_gate"
      hard_required: false
  optional_gates:            # 可选 Gate；state-persisted
    - "style_gate"
  failure_policy:            # 失败策略；state-persisted
    schema_gate: "repair_then_block"
    evidence_gate: "repair_then_degrade"
  priority_policy:           # 冲突裁决优先级；state-persisted
    order:
      - "permission_gate"
      - "risk_gate"
      - "state_patch_gate"
      - "evidence_gate"
      - "schema_gate"
  visibility_policy:         # 用户可见摘要策略；state-persisted
    expose_degraded_reason: true
    expose_internal_gate_detail: false
```

### 16.2 GateResult

```yaml
gate_result:
  gate_result_id: string       # 单次 Gate 结果 ID；trace-only + optional state
  gate_id: string              # Gate 类型；trace-only
  target_object_type: string   # agent_output/message/event/action/patch/output；trace-only
  target_object_ref: string    # 被检查对象引用；trace-only
  result: string               # pass | warn | fail | block；state-persisted summary
  severity: string             # none | low | medium | high | critical；state-persisted summary
  confidence: number           # Gate 判断置信度；trace-only
  reason_codes:                # 机器可解释原因；trace-only + state summary
    - "missing_evidence"
  evidence_refs:               # 支持判断的证据对象；trace-only
    - "claim_ev_001"
  repairable: boolean          # 是否可修复；state-persisted
  recommended_action: string   # continue | repair | degrade | block；trace-only
  user_visible_summary: string # 用户可见解释；memory-persisted optional
```

### 16.3 ArbiterDecision

```yaml
arbiter_decision:
  decision_id: string          # 仲裁结果 ID；state-persisted
  arbiter_run_id: string       # 本次运行 ID；trace-only
  decision: string             # continue | repair_required | degrade | block | no_go | terminate
  severity: string             # 聚合严重度；state-persisted
  target_scope: string         # meeting | stage | turn | agent_output | action | patch | output
  reason_codes:                # 仲裁原因；state-persisted summary
    - "required_gate_failed"
  source_gate_results:         # 来源 Gate 结果；trace-only
    - "gr_001"
    - "gr_002"
  controller_instruction_ref: string # Controller 指令引用；trace-only
  state_patch_refs:            # 质量相关 Patch Proposal；state-persisted after commit
    - "patch_quality_001"
  context_refresh_request_ref: string # runtime-only
  memory_commit_request_ref: string   # memory-persisted after commit
  replay_snapshot_refs:        # Replay 依赖；trace-only
    - "snapshot_state_v12"
    - "snapshot_context_789"
```

### 16.4 ControllerInstruction

```yaml
controller_instruction:
  instruction_id: string       # 指令 ID；trace-only
  instruction_type: string     # continue_stage | repair_output | block_patch | rollback | terminate
  target_ref: string           # 作用对象；trace-only
  execution_mode: string       # sync | async | deferred
  required_module: string      # controller/context_manager/state_transaction/output_generator
  max_attempts: number         # 修复或重试上限；runtime-only
  next_allowed_states:         # 执行后允许进入的 Runtime 状态；runtime-only
    - "stage_waiting_repair"
    - "stage_degraded_continue"
  user_visible: boolean        # 是否需要用户可见；state-persisted summary
```

---

## 17. API / Interface 设计

| API                                    | 输入                                            | 输出                      | 调用方                           | 失败处理                               |
| -------------------------------------- | --------------------------------------------- | ----------------------- | ----------------------------- | ---------------------------------- |
| `compile_gate_contract(...)`           | meeting_type_template, stage_contract         | quality_gate_contract   | Runtime Manifest Compiler     | 合同缺失则 manifest_compile_failed      |
| `build_gate_execution_plan(...)`       | trigger_point, gate_contract, runtime_context | gate_execution_plan     | Controller / Stage Runtime    | required gate 缺失则 block            |
| `request_missing_gate_results(...)`    | gate_execution_plan, target_object_ref        | quality_gate_requests[] | Arbiter Runtime               | Gate Worker 不可用则 degrade/block     |
| `validate_gate_result(...)`            | gate_result                                   | gate_result_validation  | Arbiter Runtime               | 不合规则 repair_gate_result            |
| `aggregate_gate_results(...)`          | gate_results[], priority_policy               | aggregated_gate_result  | Arbiter Runtime               | 冲突无法解析则 human_review               |
| `resolve_quality_decision(...)`        | aggregated_result, failure_policy             | arbiter_decision        | Arbiter Runtime               | policy 缺失则 fallback_default_policy |
| `generate_controller_instruction(...)` | arbiter_decision                              | controller_instruction  | Arbiter Runtime               | 指令不可执行则 block + trace              |
| `guard_agent_output(...)`              | normalized_agent_output, context              | arbiter_output          | Agent Invocation Gateway      | repair/block                       |
| `guard_state_patch(...)`               | state_patch_proposal, permission_snapshot     | arbiter_output          | State Patch Pipeline          | block/rollback                     |
| `guard_final_output(...)`              | final_output_candidate, output_contract       | arbiter_output          | Output Generator / Controller | repair/no_go                       |
| `emit_quality_event(...)`              | arbiter_decision                              | event_ref               | Arbiter Runtime               | event emit 失败则 trace_only/degrade  |
| `audit_quality_decision(...)`          | trace_id, arbiter_run_id                      | audit_result            | Trace Replay Audit            | snapshot 缺失则 audit_partial         |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用               | 特殊规则                                      | 输出影响                        |
| ------ | -------------------- | ----------------------------------------- | --------------------------- |
| 创意推进   | 防止发散阶段过早评价，收敛阶段无休止发散 | Divergence Gate / Convergence Gate        | 标记候选创意质量、成熟度、可继续孵化项         |
| 方案评审   | 检查评价标准、证据、风险、结论一致性   | Evidence Gate / Risk Gate / Decision Gate | 影响是否给出通过、修改、拒绝              |
| 红队挑战会议 | 对风险、攻击路径、缓解措施进行强门禁   | Risk Gate hard_block 优先                   | 高风险项触发 No-Go 或 Human Review |
| 剧情推演   | 检查剧情连贯性、人物动机、世界状态一致性 | Timeline / Consistency Gate               | 阻止不一致剧情进入 Story State       |
| 决策会议   | 检查候选项、标准、权衡、结论是否完整   | Criteria Gate / Tradeoff Gate             | 决定 Final Decision 是否可发布     |
| 历史人物扮演 | 检查史实边界、认知边界、时代语言     | Historical Boundary Gate                  | 防止角色知道未来或说出现代知识             |
| 沙盒推演   | 检查行动合法性、状态变化、因果一致性   | State Transition Gate                     | 阻止非法 Action 改写 World State  |
| 头脑风暴   | 控制发散质量、重复率、收敛时机      | Novelty Gate / Diversity Gate             | 输出候选池质量标签                   |
| 小说人物模拟 | 检查章节版本、人物认知、关系状态     | Cognitive Boundary Gate                   | 防止人物 Agent 使用未来章节信息         |
| 宣发方案评价 | 检查品牌风险、传播风险、证据、可执行性  | Brand Risk Gate / Veto Gate               | 可触发 Must Revise / No-Go     |

适配方式：

```text
不为每种会议重写 Arbiter。
通过 Meeting Type Template 配置：
- enabled_gates
- required_gates
- gate_priority
- failure_policy
- repair_policy
- degraded_policy
- user_visible_policy
```

最依赖该模块的会议类型：

```text
红队挑战会议
方案评审
决策会议
宣发方案评价
小说人物模拟
历史人物扮演
沙盒推演
```

---

## 19. 运行示例

### 示例 1：正常路径，方案评审 Stage Output 通过

```text
输入
→ meeting_type = 方案评审
→ stage = risk_assessment
→ stage_output = 风险评估报告
→ gates = schema_gate, evidence_gate, risk_gate
```

当前 Stage：

```text
Stage: 风险识别与分级
目标：识别方案中的主要风险，并给出证据和缓解建议
```

触发原因：

```text
Controller 请求完成 Stage，调用 Quality Gate Arbiter。
```

模块处理过程：

```text
1. 加载 Gate Contract
2. 检查 Stage Output schema
3. 检查每个 risk 是否有 evidence_ref
4. 检查是否存在 hard No-Go 风险
5. 聚合 Gate Result
6. 生成 continue_stage 指令
```

输出对象：

```yaml
arbiter_decision:
  decision: "continue"
  severity: "none"
  reason_codes: []
controller_instruction:
  type: "continue_stage"
event:
  type: "quality_gate.passed"
state_patch_proposal:
  path: "/stage_quality/status"
  value: "passed"
```

对 Controller 的影响：

```text
Controller 允许 Stage 完成，进入下一 Stage。
```

对 State / Memory / Trace 的影响：

```text
Stage State 写入 quality_status = passed
Trace 记录 Gate 结果
Memory 暂不写入，等 Stage Output Commit 后统一提交
```

最终结果：

```text
风险评估 Stage 正常完成。
```

---

### 示例 2：异常路径，小说人物模拟出现认知越界

输入：

```text
meeting_type = 小说人物模拟
stage = character_response_generation
agent = character_agent_liubei
context_view 包含 chapter_030 内容
当前模拟版本要求 chapter_020
```

当前 Stage：

```text
Stage: 人物响应生成
目标：让人物基于 chapter_020 之前的认知回应用户
```

触发原因：

```text
Agent 调用前，Agent Invocation Gateway 调用 Quality Gate Arbiter 进行 Context Quality Gate。
```

模块处理过程：

```text
1. 加载 Cognitive Boundary Gate
2. 检查 Context View 的 source_version
3. 发现 chapter_030 > allowed_chapter_020
4. Gate Result = fail, severity = high
5. 判断可修复：可通过 Context Refresh 修复
6. 生成 refresh_context 指令
```

输出对象：

```yaml
arbiter_decision:
  decision: "repair_required"
  severity: "high"
  reason_codes:
    - "cognitive_boundary_violation"
controller_instruction:
  type: "refresh_context"
  target: "context_view.ctx_900"
  required_module: "context_manager"
event:
  type: "quality_gate.repair_required"
state_patch_proposal:
  path: "/context_state/polluted"
  value: true
```

对 Controller 的影响：

```text
Controller 阻止本次 Agent Invocation。
Controller 调用 Context Manager 重建 Context View。
修复完成后重新进入 Agent Invocation Gateway。
```

对 State / Memory / Trace 的影响：

```text
Context State 标记 polluted = true
Trace 记录越界来源
Memory 不写入该污染上下文
```

最终结果：

```text
系统没有让角色 Agent 看到未来章节，避免了认知污染。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Gate Contract 解析
2. required / optional Gate 区分
3. Gate Result 标准结构
4. Gate Result 聚合
5. 固定优先级裁决
6. Controller Instruction 输出
7. Stage Output 前 Gate
8. Agent Output 后 Gate
9. State Patch 提交前 Gate
10. degraded / block / repair 三类处理
11. Trace 记录
```

### 20.2 MVP 可以不做

```text
复杂多模型评分
自动 Gate 权重学习
异步 Gate 编排
人工审批工作流
可视化 Debug UI
跨会议质量趋势统计
复杂分支 Timeline 仲裁
细粒度 Memory 写入策略
```

### 20.3 MVP 数据结构

```yaml
mvp_gate_result:
  gate_id: string
  result: "pass | fail"
  severity: "low | medium | high"
  reason: string
  repairable: boolean

mvp_arbiter_decision:
  decision: "continue | repair | degrade | block"
  reason: string
  controller_instruction: string

mvp_trace_record:
  meeting_id: string
  stage_id: string
  trigger: string
  gate_results: []
  decision: string
```

### 20.4 MVP Runtime 流程

```text
Controller 触发
→ 加载 Stage Gate Contract
→ 收集 Gate Result
→ required Gate fail?
    是 → repairable?
        是 → repair
        否 → block
    否 → optional Gate fail?
        是 → degrade
        否 → continue
→ 写 Trace
→ 返回 Controller Instruction
```

### 20.5 MVP 验收标准

| 验收项               | 标准                                     |
| ----------------- | -------------------------------------- |
| Stage Output Gate | 不符合 schema 的 Stage Output 不能完成 Stage   |
| Agent Output Gate | 空洞或不可解析输出不能进入 Action Pipeline          |
| State Patch Gate  | 越权 Patch 不能提交                          |
| Repair            | 可修复失败至少能触发一次 Repair                    |
| Degrade           | 可降级失败能写入 degraded marker               |
| Trace             | 每次仲裁都有 trace record                    |
| Controller 解耦     | Controller 不包含 Gate 细节，只解释 instruction |
| 可配置               | 不同 Stage 可配置不同 required gates          |

---

## 21. 完整版扩展方向

| 方向              | 扩展                                        |
| --------------- | ----------------------------------------- |
| 并发              | 支持多个 Gate 并行执行，Arbiter 汇总结果               |
| 分支 Timeline     | 不同分支维护独立 Gate 状态                          |
| 多候选方案           | 对 candidate_list 分别 Gate，再聚合排序            |
| 回滚              | Gate 失败后触发 transaction rollback           |
| 权限系统            | 与 Capability Runtime 深度集成                 |
| 可视化调试           | 展示 Gate DAG、失败点、修复链路                      |
| Replay          | 固化 Gate Policy 版本和输入快照                    |
| 审计              | 检查 Controller 是否遵守 Arbiter Instruction    |
| 质量门禁            | 支持更多领域 Gate：事实、风格、风险、成本、安全                |
| Memory Commit   | Gate 结果压缩后写入长期质量记忆                        |
| Trace 压缩        | 将详细 Trace 压缩为质量摘要                         |
| Artifact 管理     | Gate Result 引用 Artifact / Evidence Object |
| Runtime Patch   | Gate 发现系统性问题后发起 Runtime Patch Proposal    |
| Impact Analysis | Gate 失败后分析影响了哪些 State / Output / Memory   |

---

## 22. 工程落地建议

### 22.1 模块形态

```text
推荐形态：
Runtime Component + Policy Service + Protocol Guard

不推荐：
普通 Agent
具体 Judge
Controller 内部函数
Prompt 片段
```

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务，作为 Runtime 内部模块即可。
```

完整版：

```text
可以独立成 Quality Service，支持异步 Gate、可视化审计、跨会议质量统计。
```

### 22.3 是否需要持久化

需要分层持久化：

| 内容                   | 位置                               |
| -------------------- | -------------------------------- |
| Gate Policy          | Template Store                   |
| Gate Contract        | Runtime Manifest / Meeting State |
| Gate Result Summary  | Stage State                      |
| Arbiter Decision     | Meeting / Stage State            |
| Full Trace           | Trace Store                      |
| User Visible Summary | Output State / Memory Summary    |

### 22.4 是否需要缓存

需要：

```text
Gate Contract Cache
Policy Cache
Permission Snapshot Cache
Context Quality Summary Cache
```

### 22.5 是否事件驱动

需要，关键事件：

```text
quality_gate.plan.created
quality_gate.requested
quality_gate.result.generated
quality_gate.passed
quality_gate.failed
quality_gate.repair_required
quality_gate.degraded
quality_gate.blocked
quality_gate.no_go
```

### 22.6 是否需要事务

需要，但 Arbiter 不执行事务，只要求事务：

```text
State Patch Commit 前
Rollback 前
Memory Commit 前
Final Output Commit 前
```

### 22.7 是否需要异步执行

| 场景                | 模式    |
| ----------------- | ----- |
| State Patch Gate  | 同步    |
| Permission Gate   | 同步    |
| Final Output Gate | 同步    |
| 可选风格 Gate         | 异步可接受 |
| 质量统计 Gate         | 异步    |
| 可视化审计             | 异步    |

### 22.8 推荐工程结构

```text
/modules/quality-gate-arbiter/
  index.ts
  types.ts
  runtime.ts
  contract.ts
  policy.ts
  planner.ts
  aggregator.ts
  resolver.ts
  controller-instruction.ts
  guards/
    guard-agent-output.ts
    guard-message.ts
    guard-event.ts
    guard-action.ts
    guard-state-patch.ts
    guard-stage-output.ts
    guard-final-output.ts
  events.ts
  trace.ts
  audit.ts
  mvp-default-policy.ts
  tests/
    contract.test.ts
    aggregation.test.ts
    controller-instruction.test.ts
    guard-state-patch.test.ts
    repair-flow.test.ts
    replay.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                          |
| ----------------------------------------- | ---- | ----------------------------------------------------------- |
| Stage-driven                              | 是    | Arbiter 在 Stage 启动、执行、完成前后触发，不让 Agent 自由推进                  |
| Controller 轻量调度                           | 是    | Controller 只调用 Arbiter 并执行 instruction                      |
| Service / Participant 分离                  | 是    | Arbiter 不是 Participant Agent，也不混入与会角色                       |
| Agent Output 不直写 State                    | 是    | Agent Output 需经过 Gate 后才能进入 Action / Patch Pipeline         |
| Message / Event / Action / State Patch 分层 | 是    | 分别对 Message、Event、Action、Patch 进行门禁，不混层                     |
| Context 动态刷新且不污染                          | 是    | Context Gate 可触发 refresh_context，阻止污染扩散                     |
| Permission / Capability 受控                | 是    | Permission Gate 失败可 block / human_review                    |
| Quality Gate 过程化                          | 是    | Gate 覆盖 pre-stage、pre-agent、post-output、pre-patch、pre-final |
| Trace / Replay 可用                         | 是    | 保存 Gate Contract、Result、Decision、Instruction、Snapshot Ref   |
| Memory Commit 受控                          | 是    | 只生成 Memory Commit Request，不直接写 Memory                       |
| 可降级、可中断、可回滚                               | 是    | 支持 repair、degrade、block、rollback、no_go、terminate            |
| 可工程落地                                     | 是    | 给出 API、数据结构、运行流程、目录结构和 MVP 验收标准                             |

---

# 最终总结

Quality Gate Arbiter 的本质不是“评分器”，而是：

```text
一个把多个质量检查结果转成 Runtime 决策的仲裁层。
```

它解决的是：

```text
Gate 很多，但 Controller 不能理解所有 Gate；
Agent 输出很多，但不能直接污染 Runtime；
流程需要灵活，但 State / Memory / Output 必须受控。
```

MVP 中只要实现：

```text
Gate Contract
Gate Result
Result Aggregation
Decision Resolution
Controller Instruction
Trace Record
```

就能让系统先具备过程化质量控制能力。

完整版再扩展到：

```text
并发 Gate
Repair Loop
Rollback
Human Review
Replay Audit
Impact Analysis
Runtime Patch
质量可视化
```

这样它就能成为 Multi-Agent Meeting Runtime 中真正的质量控制中枢。
