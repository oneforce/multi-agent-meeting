下面是完整的 **`260_Event Handling与Interrupt Policy设计` 模块设计文档**。

本设计对齐你已有的核心原则：系统是 Stage-driven Runtime；Controller 只负责调度；Agent 输出必须经 Message / Event / Action / State Patch 分层；State Manager 是唯一可信写状态入口；Service Agent 与 Participant Agent 必须分离；Context View 必须动态刷新且防污染。  

---

# 260_Event Handling 与 Interrupt Policy 设计

## 1. 模块一句话定义

```text
Event Handling 与 Interrupt Policy 模块是 Multi-Agent Meeting Runtime 中负责接收、分类、排序、解释 Runtime Event，并根据 Interrupt Policy 决定流程继续、暂停、阻断、修复、降级、跳转或终止的运行时策略组件。
```

它解决的核心问题是：

```text
让 Message / Event / Action / State Patch 之间的触发关系可控，
让异常、冲突、用户干预、质量失败、权限失败、状态冲突等运行时事件不会把系统拖回自由群聊，
而是被 Stage-driven Runtime 以结构化、可追踪、可回放的方式处理。
```

更准确的工程命名建议：

```text
Event Handling & Interrupt Policy Engine
```

简称：

```text
EventInterruptEngine
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                        | 没有该模块的表现                                             | 后果                                             |
| --------------------------- | ---------------------------------------------------- | ---------------------------------------------- |
| 流程控制问题                      | Event 进入系统后由 Controller 临时判断                         | Controller 过重，规则散落，Stage 跳转不可解释                |
| Agent 输出不可控                 | Agent 输出产生 Message 后直接影响后续 Agent 或 State             | 系统退化成群聊，Agent 之间互相污染                           |
| State 污染问题                  | 异常 Event、越权 Action、冲突 Patch 被直接写入状态                  | Meeting State / Stage State / Memory State 被污染 |
| Message / Event / Action 混乱 | Message 被当成 Event，Event 被当成 Action，Action 被当成 Patch  | Trace 无法解释，Replay 无法复现                         |
| Context 污染问题                | 中断事件后没有触发 Context Refresh                            | 后续 Agent 看到过期、越权、冲突或未确认上下文                     |
| Trace / Replay 不可用          | 中断原因、处理顺序、恢复策略没有结构化记录                                | Debug、审计、复盘不可用                                 |
| 质量门禁缺失                      | Quality Gate failed 后不知道 repair、degrade 还是 terminate | Stage Output 质量不可控                             |
| 工程扩展困难                      | 每种会议类型各自写 interrupt 逻辑                               | 新增会议类型会改 Controller 和 Runtime 主循环              |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | 模块解决方式                                                                    |
| ---------------------- | ------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 只处理结构化 Message / Event / Action Proposal，不处理裸自然语言                         |
| Agent 自主性 vs 系统可控性     | Agent 可以表达，但 Event 是否影响流程由 Policy 决定                                      |
| 流程灵活性 vs 状态一致性         | 允许 pause / repair / jump / degrade，但写状态必须走 Patch Pipeline                 |
| 上下文充分性 vs 认知隔离         | Event 可能触发 Context Refresh，但必须经 Visibility / Permission / Budget          |
| 并发执行 vs 事务安全           | Event 可以并发产生，但 Interrupt Decision 必须按优先级和事务边界串行裁决                         |
| 质量判断 vs Controller 轻量化 | Controller 不内置质量处理逻辑，只执行本模块返回的 instruction                                |
| 用户干预 vs Runtime 稳定性    | 用户中途输入先变成 user_intervention_event，再被 Policy 编译成 runtime patch 或 interrupt |
| 自动修复 vs 结果可信           | Repair Loop 由 Policy 决定是否允许，Trace 记录修复原因和次数                               |

---

## 3. 模块在系统中的位置

该模块横跨：

```text
Runtime Kernel 层
+ Controller 协作层
+ Message / Event 层
+ Action Pipeline 前置层
+ State Management 前置层
+ Context Management 触发层
+ Quality Gate 响应层
+ Trace / Audit 层
+ Permission / Capability 层
```

它不是普通 Agent，也不是 Event Store。

它是：

```text
Runtime Component
+ Policy Service
+ Protocol Layer
+ Interrupt Decision Engine
```

### 3.1 与系统对象关系

| 对象                               | 关系                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 调用本模块处理 Event，并执行返回的 controller_instruction；本模块不直接推进 Stage           |
| Runtime Kernel                   | Runtime Kernel 将系统事件、异常事件、超时事件交给本模块裁决                                           |
| Stage Runtime                    | Stage 启动、执行、完成、失败、降级、跳转都可能触发本模块                                                 |
| Turn Runtime                     | Turn Mode 中处理 turn_timeout、turn_completed、speaker_failed、convergence_failed 等事件 |
| Agent Invocation Gateway         | Agent 调用前后产生 event；本模块可能要求 pause / skip / retry / context_refresh               |
| Agent Output Normalizer          | 上游模块；将 Agent 输出变成 Message，本模块不解析裸输出                                             |
| Message System                   | 本模块读取 Message-derived Event，不直接替代 Message Routing                               |
| Event Service                    | 强依赖；Event Service 负责事件入队、去重、分发，本模块负责解释和决策                                       |
| Action Pipeline                  | 本模块可生成 action_proposal，但不直接执行 Action                                            |
| State Management Agent           | 本模块可提交 state_patch_proposal 或 rollback_request，但由 State Manager 执行              |
| Memory System                    | 本模块生成 memory_commit_request 或 degraded memory marker，不直接写 Memory                |
| Context Manager                  | 本模块触发 context_refresh_request，不直接构造最终 Context View                              |
| Quality Gate Arbiter             | 本模块接收 Gate 结果，并决定 repair / degrade / block / terminate                          |
| Trace Replay Audit               | 本模块必须记录 event handling、interrupt decision、policy match、降级和失败原因                  |
| Permission Runtime               | 本模块调用 Permission Runtime 检查 event/action/interrupt 是否越权                         |
| Artifact Store / Object Registry | 不直接依赖；仅在 Event 涉及 artifact_ref、output_ref、evidence_ref 时读取引用元数据                 |

---

## 4. 模块核心职责

| 职责                      | 说明                                                                                         | 输入                                | 输出                            | 触发时机                   | 下游影响                    |
| ----------------------- | ------------------------------------------------------------------------------------------ | --------------------------------- | ----------------------------- | ---------------------- | ----------------------- |
| Event Intake 校验         | 检查 Event Envelope 是否完整、来源是否合法、是否重复                                                         | latest_event, trace_context       | event_validation_result       | Event 入队后              | 决定是否进入处理                |
| Event 分类                | 将事件归类为 lifecycle / agent / message / action / state / quality / permission / user / system | event                             | event_category                | Event 进入处理时            | 决定走哪类 policy            |
| Event 优先级排序             | 根据 severity、stage_scope、blocking_level、deadline 排序                                         | event_queue_snapshot              | prioritized_event_batch       | 多 Event 同时出现时          | 决定处理顺序                  |
| Interrupt Policy 匹配     | 根据 Meeting Type、Stage、Turn、Event 类型匹配策略                                                    | event, policy_set, state          | matched_interrupt_policy      | Event 分类后              | 决定是否中断                  |
| Runtime Decision 生成     | 输出 continue / pause / repair / degrade / block / jump / terminate / human_review           | matched_policy, context           | runtime_decision              | Policy 匹配后             | Controller 执行           |
| Stage Guard 判断          | 判断当前 Stage 是否可继续、是否需要暂停、是否完成、是否失败                                                          | stage_state, event                | controller_instruction        | Stage 运行中              | 影响 Stage 生命周期           |
| Turn Guard 判断           | 判断 Turn 是否继续、重排、跳过某 Agent、提前收敛                                                             | turn_state, event                 | turn_instruction              | Turn Mode 中            | 影响发言顺序和轮次               |
| Action Proposal 生成      | 将部分 Event 转成 Action Proposal，例如 request_repair、mark_degraded、request_context_refresh       | event, decision                   | action_proposal               | Event 需要影响系统时          | 进入 Action Pipeline      |
| State Patch Proposal 生成 | 只为 runtime 状态生成 patch proposal，例如 degraded marker、interrupt record                         | decision                          | state_patch_proposal          | 需要记录状态影响时              | 进入 State Patch Pipeline |
| Context Refresh 触发      | 当 Event 改变上下文边界或状态版本时请求刷新 Context View                                                     | event, state_diff_ref             | context_refresh_request       | Event 处理后              | 影响后续 Agent Invocation   |
| Quality Gate 响应         | 对 Gate failed / partial / skipped_with_reason 进行流程裁决                                       | quality_gate_result               | repair/degrade/block decision | Gate 后                 | 影响 Stage Output         |
| Permission Check 协调     | 检查 Event、Action、Interrupt 是否允许执行                                                           | permission_snapshot, event/action | permission_decision           | Action 前 / Interrupt 前 | 阻止越权流程变更                |
| Recovery Plan 生成        | 生成 repair、rollback、skip、fallback、human review 等恢复方案                                        | error_event, policy               | recovery_plan                 | 异常发生时                  | 影响降级和恢复                 |
| Trace 记录                | 记录 event、policy、decision、instruction、patch_refs、失败原因                                       | all module input/output           | trace_record                  | 每次处理后                  | 支持 Replay / Audit       |

---

## 5. 模块不负责什么

| 不负责事项                   | 应由谁负责                                 | 边界说明                                           |
| ----------------------- | ------------------------------------- | ---------------------------------------------- |
| 不解析 Agent 原始自然语言输出      | Agent Output Normalizer               | 本模块只处理 Message / Event / Action Proposal       |
| 不决定 Agent 业务观点是否正确      | Supervisor / Judge 类 Service Agent    | 本模块只处理 Gate 结果，不替代判断                           |
| 不直接写 State              | State Management Agent / State Store  | 本模块只能提交 state_patch_proposal                   |
| 不直接写 Memory             | Memory System / Memory Committer      | 本模块只能提交 memory_commit_request                  |
| 不直接调用 Participant Agent | Controller + Agent Invocation Gateway | 本模块可要求 skip / pause / re-invoke，但不执行调用         |
| 不负责 Message Routing 主逻辑 | Message System                        | 本模块只影响 interrupt 相关 visibility / routing guard |
| 不负责 Event 持久化队列实现       | Event Service                         | 本模块消费或裁决 Event，不替代 Event Store                 |
| 不负责最终报告写作               | Output Synthesizer / Output Generator | 本模块只提供 degraded / interrupt / evidence 状态      |
| 不负责复杂业务知识判断             | Domain Service Agent / Knowledge Tool | 本模块只判断 Runtime 层影响                             |
| MVP 不负责多分支时间线复杂合并       | Timeline / Branch Runtime             | 完整版可扩展支持                                       |

边界原则：

```text
EventInterruptEngine decides runtime impact.
Controller executes.
State Manager writes.
Context Manager refreshes.
Quality Gate judges.
Trace records.
```

---

## 6. 核心概念与数据对象

| 概念                      | 定义                                                                    | 作用                                       | 生命周期                 | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ----------------------- | --------------------------------------------------------------------- | ---------------------------------------- | -------------------- | --------- | ---------- | ---------- | ------ |
| Event Envelope          | 标准事件封装，包含 event_id、type、source、scope、payload、refs                     | 统一事件处理入口                                 | Event 创建到处理完成        | 部分        | 否          | 是          | 否      |
| Event Category          | 事件分类，如 lifecycle、agent、quality、permission                             | 选择处理策略                                   | Runtime-only         | 否         | 否          | 是          | 否      |
| Event Severity          | info / warning / error / critical                                     | 决定是否中断                                   | Runtime-only         | 可选        | 否          | 是          | 部分     |
| Event Priority          | 事件队列处理优先级                                                             | 多事件排序                                    | Runtime-only         | 否         | 否          | 是          | 否      |
| Event Handling Context  | 当前事件处理所需的 State、Stage、Turn、Permission、Trace 快照                        | 决策上下文                                    | 单次处理                 | 否         | 否          | 是          | 否      |
| Interrupt Signal        | 表示某事件可能阻断当前流程的信号                                                      | 触发 Interrupt Policy                      | 单次事件                 | 可选        | 否          | 是          | 部分     |
| Interrupt Policy        | 某类 Event 在某类 Stage / Meeting 下如何处理的规则                                 | 策略配置                                     | Template 生命周期        | 是，配置引用    | 可选         | 是          | 否      |
| Interrupt Decision      | 对 Event 的裁决：continue / pause / repair / degrade / block / terminate 等 | Controller 执行依据                          | 单次处理                 | 是         | 重要摘要可入     | 是          | 部分     |
| Controller Instruction  | 给 Controller 的可执行指令                                                   | 推进 / 暂停 / 跳转 / 终止                        | 单次处理                 | 可选        | 否          | 是          | 否      |
| Recovery Plan           | 异常后的恢复方案                                                              | repair / retry / rollback / human review | 异常处理周期               | 是         | 重要摘要可入     | 是          | 部分     |
| Event-to-Action Mapping | 将 Event 转成 Action Proposal 的规则                                        | 连接 Event 与 Action Pipeline               | Policy 生命周期          | 是，配置引用    | 否          | 是          | 否      |
| Interrupt State Marker  | 中断状态标记，如 paused、degraded、blocked                                      | 记录 Runtime 状态                            | Stage / Meeting 生命周期 | 是         | 摘要可入       | 是          | 可见摘要   |
| Degraded Marker         | 降级原因、范围、影响对象                                                          | 让 Final Output 可解释                       | Stage / Meeting 生命周期 | 是         | 可入         | 是          | 是      |
| Human Review Request    | 请求人工确认或介入                                                             | 高风险流程控制                                  | 直到处理完成               | 是         | 可选         | 是          | 是      |
| Event Handling Trace    | 事件处理日志                                                                | Replay / Audit                           | 永久或压缩存储              | 否         | 否          | 是          | 否      |
| Idempotency Key         | 防止重复处理同一事件                                                            | 幂等保障                                     | Event 生命周期           | 否         | 否          | 是          | 否      |

对象层级：

```text
Event Envelope
  → Event Category
  → Event Handling Context
  → Interrupt Signal
  → Matched Interrupt Policy
  → Interrupt Decision
  → Controller Instruction
  → Action Proposal / State Patch Proposal / Context Refresh Request
  → Trace Record
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                | 是否必需 |
| -------------------- | --------------------------------- | ---- |
| meeting_id           | 当前 Meeting 实例 ID                  | 是    |
| meeting_type         | 当前会议类型，用于加载 policy                | 是    |
| stage_id             | 当前 Stage ID                       | 是    |
| turn_id              | Turn Mode 下的当前 Turn ID            | 可选   |
| agent_id             | 事件来源 Agent                        | 可选   |
| invocation_reason    | Agent / Service 被调用原因             | 可选   |
| current_state        | 当前 State 快照或引用                    | 是    |
| current_context_view | 当前 Agent / Stage 使用的 Context View | 可选   |
| latest_agent_output  | 原始 Agent 输出引用，不直接解析               | 可选   |
| latest_message       | 最近 Message 对象                     | 可选   |
| latest_event         | 当前待处理 Event                       | 是    |
| event_queue_snapshot | 当前待处理 Event 集合                    | 可选   |
| action_proposal      | 已生成的 Action Proposal              | 可选   |
| state_patch_proposal | 已生成的 State Patch Proposal         | 可选   |
| permission_snapshot  | 当前权限快照                            | 是    |
| memory_snapshot      | 当前 Memory 引用摘要                    | 可选   |
| quality_gate_result  | Quality Gate 结果                   | 可选   |
| trace_context        | 当前 Trace 链路上下文                    | 是    |
| runtime_policy_set   | 当前生效 Runtime Policy               | 是    |
| interrupt_policy_set | 当前生效 Interrupt Policy             | 是    |

### 7.2 输出

| 输出                      | 说明                                                      |
| ----------------------- | ------------------------------------------------------- |
| controller_instruction  | 给 Controller 的执行指令                                      |
| runtime_decision        | 本次 Event 的裁决结果                                          |
| normalized_object       | 事件分类、优先级、处理上下文等规范化对象                                    |
| message                 | 通常不生成；仅系统提示类 Message 可生成                                |
| event                   | 可发布 derived_event，例如 interrupt.triggered、stage.degraded |
| action_proposal         | 需要影响系统行为时生成                                             |
| state_patch_proposal    | 需要记录 interrupted/degraded/blocked 状态时生成                 |
| context_refresh_request | 需要刷新 Context View 时生成                                   |
| quality_gate_request    | 需要补充 Gate 或二次 Gate 时生成                                  |
| memory_commit_request   | 严重中断、用户干预、降级摘要需要入 Memory 时生成                            |
| rollback_request        | 需要撤销未提交或已提交事务时生成                                        |
| trace_record            | 必须生成                                                    |
| audit_result            | Replay / Debug / 合规审计时生成                                |
| user_visible_summary    | 仅当中断、降级、人工确认、终止时生成                                      |

---

## 8. Runtime 执行流程

### Step 1：Event 进入处理入口

**调用方：**

```text
Runtime Kernel / Event Service / Meeting Controller
```

**输入：**

```text
latest_event + meeting_id + stage_id + current_state + trace_context
```

**处理：**

1. 校验 event envelope。
2. 检查 idempotency_key。
3. 判断 event 是否属于当前 Stage / Turn。
4. 识别是否为 blocking event。

**输出：**

```text
event_validation_result
normalized_event
```

失败处理：

```text
invalid_event → emit event.handling.failed → trace → controller_instruction: skip_event 或 terminate_when_critical
```

---

### Step 2：构建 Event Handling Context

**输入：**

```text
normalized_event
current_state
permission_snapshot
runtime_policy_set
interrupt_policy_set
```

**处理：**

1. 读取当前 Meeting / Stage / Turn 状态引用。
2. 读取权限快照。
3. 读取当前 Stage Contract。
4. 读取当前 Quality Gate 状态。
5. 读取未完成 Action / Patch 事务状态。

**输出：**

```text
event_handling_context
```

---

### Step 3：Event 分类与优先级排序

**输入：**

```text
event_handling_context
event_queue_snapshot
```

**处理：**

按以下优先级处理：

```text
critical_permission_violation
> state_transaction_conflict
> user_stop_or_pause
> quality_gate_failed
> runtime_timeout
> agent_failure
> message_derived_event
> informational_event
```

**输出：**

```text
prioritized_event_batch
```

是否并发：

```text
Event intake 可并发；
Interrupt decision 对同一 meeting_id / stage_id 必须串行。
```

---

### Step 4：匹配 Interrupt Policy

**输入：**

```text
normalized_event
event_category
meeting_type
stage_type
turn_mode
policy_set
```

**处理：**

匹配维度：

```text
event.type
event.source
event.scope
event.severity
stage.mode
stage.allow_interrupt
meeting_type.interrupt_profile
permission_level
quality_gate_status
transaction_state
```

**输出：**

```text
matched_interrupt_policy
interrupt_signal
```

---

### Step 5：生成 Runtime Decision

**输入：**

```text
interrupt_signal
matched_policy
event_handling_context
```

**处理：**

生成以下之一：

```text
continue
pause_stage
pause_turn
skip_agent
repair_stage
rerun_gate
degrade_stage
block_action
rollback_transaction
jump_stage
terminate_meeting
request_human_review
```

**输出：**

```text
runtime_decision
controller_instruction
```

---

### Step 6：生成下游对象

根据 decision 生成：

| decision             | 下游对象                                                   |
| -------------------- | ------------------------------------------------------ |
| continue             | trace_record                                           |
| pause_stage          | state_patch_proposal + event.stage.paused              |
| repair_stage         | action_proposal: request_repair + quality_gate_request |
| degrade_stage        | degraded_state_patch + context_refresh_request         |
| block_action         | event.action.blocked + trace_record                    |
| rollback_transaction | rollback_request                                       |
| jump_stage           | controller_instruction.stage_transition                |
| terminate_meeting    | state_patch_proposal + final_output_constraint         |
| human_review         | human_review_request + user_visible_summary            |

---

### Step 7：权限、事务与 Trace

**输入：**

```text
runtime_decision
action_proposal
state_patch_proposal
permission_snapshot
```

**处理：**

1. Permission Runtime 校验是否允许执行该 interrupt。
2. State Patch Pipeline 校验 patch。
3. 必要时启动 transaction。
4. 写 trace。
5. 返回给 Controller。

**输出：**

```text
final_module_result
```

---

### 简化流程图

```text
Runtime Kernel / Controller / Event Service
→ EventInterruptEngine.handle_runtime_event(...)
→ Validate Event Envelope
→ Build Event Handling Context
→ Classify & Prioritize Event
→ Match Interrupt Policy
→ Produce Runtime Decision
→ Emit Action / Patch / Context Refresh / Gate Request
→ Permission Check
→ Trace Record
→ Return Controller Instruction
→ Controller Executes
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 原因                                           |
| -------------------- | ---: | -------------------------------------------- |
| Meeting 创建时          |    是 | 编译本会议 interrupt_policy_set                   |
| Runtime Manifest 编译时 |    是 | 校验 Stage 是否声明 interrupt behavior             |
| Stage 启动前            |    是 | 检查是否有阻断性历史 Event                             |
| Agent 调用前            |   可选 | 检查是否处于 paused / blocked / degraded           |
| Agent 输出后            |    是 | 处理 message_derived_event                     |
| Message 生成后          |    是 | 处理需要触发流程影响的 Event                            |
| Event 进入队列后          |    是 | 核心调用点                                        |
| Action 生成后           |    是 | 检查 action 是否被 interrupt policy 阻断            |
| State Patch 提交前      |    是 | 检查是否需要 block / rollback / human review       |
| Stage 完成前            |    是 | 检查未处理 blocking event                         |
| Final Output 前       |    是 | 注入 degraded / interrupted / unresolved issue |
| Interrupt 发生时        |    是 | 核心调用点                                        |
| Replay / Debug 时     |    是 | 重放 policy match 与 decision                   |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
event_handling_request:
  meeting_id: "meeting_001"
  meeting_type: "方案评审"
  stage_id: "stage_risk_review"
  turn_id: null
  caller: "meeting_controller"

  latest_event:
    event_id: "evt_9821"
    type: "quality_gate.failed"
    source:
      source_type: "service_agent"
      source_id: "risk_supervisor"
    scope:
      meeting_id: "meeting_001"
      stage_id: "stage_risk_review"
    severity: "error"
    payload:
      gate_id: "risk_evidence_gate"
      failed_reason: "3 个高风险结论缺少 evidence_ref"
      affected_outputs:
        - "stage_output_771"
    refs:
      message_refs: ["msg_201", "msg_202"]
      output_refs: ["stage_output_771"]
      evidence_refs: []

  current_state_ref: "state_snapshot_120"
  permission_snapshot_ref: "perm_snapshot_033"
  runtime_policy_set_ref: "runtime_policy_方案评审_v1"
  interrupt_policy_set_ref: "interrupt_policy_方案评审_v1"

  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_stage_risk_review"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
event_handling_result:
  module: "event_interrupt_engine"
  decision_id: "decision_5531"
  event_id: "evt_9821"

  runtime_decision:
    type: "repair_stage"
    severity: "blocking"
    reason: "quality_gate_failed_due_to_missing_evidence"
    policy_id: "policy.require_evidence_before_stage_completion"
    confidence: 0.96

  controller_instruction:
    instruction_type: "pause_stage_and_run_repair"
    target_stage_id: "stage_risk_review"
    allowed_next_actions:
      - "invoke_evidence_repair_agent"
      - "rerun_quality_gate"
    blocked_actions:
      - "complete_stage"
      - "generate_final_output"

  action_proposals:
    - action_type: "request_repair"
      target: "stage_output_771"
      repair_goal: "补齐高风险结论的 evidence_ref"

  state_patch_proposals:
    - patch_type: "mark_stage_blocked"
      target_path: "stage_state.stage_risk_review.status"
      value: "blocked_pending_repair"

  context_refresh_requests:
    - reason: "repair_requires_evidence_context"
      target_agents:
        - "evidence_repair_agent"

  emitted_events:
    - type: "interrupt.triggered"
      severity: "warning"

  trace_record_ref: "trace_event_interrupt_5531"

  user_visible_summary:
    visible: true
    summary: "当前风险评审阶段因缺少证据引用被暂停，需要先补齐证据后才能完成。"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                  | Controller 行为                             |
| ----------------------- | ----------------------------------------- |
| continue                | 继续当前 Stage / Turn                         |
| pause_stage             | 暂停 Stage，不再调用 Participant Agent           |
| pause_turn              | 暂停当前 Turn，保留 Turn State                   |
| skip_agent              | 本轮跳过指定 Agent                              |
| repair_stage            | 调用对应 Repair Service Agent，然后重新 Gate       |
| rerun_gate              | 调用 Quality Gate Arbiter 重新检查              |
| degrade_stage           | 标记 Stage degraded，允许继续但 Final Output 必须说明 |
| block_action            | 丢弃或冻结 Action Proposal                     |
| rollback_transaction    | 调用 State Transaction 回滚                   |
| jump_stage              | 按 Stage Transition Policy 跳转              |
| terminate_meeting       | 终止 Meeting，生成终止输出                         |
| request_human_review    | 暂停自动流程，等待用户确认                             |
| emit_only               | 只记录 Event，不影响流程                           |
| invalid_event_skip      | 跳过 Event，记录 trace                         |
| invalid_event_terminate | 严重协议错误，终止 Runtime                         |

---

## 10. 和 Message / Event / Action / State 的关系

## 10.1 和 Message 的关系

| 问题                      | 设计                                           |
| ----------------------- | -------------------------------------------- |
| 是否读取 Message            | 是，但只读取 Message 引用和结构化字段                      |
| 是否生成 Message            | 一般不生成；仅系统通知类 user/system message 可生成         |
| 是否修改 Message            | 不修改原始 Message，只生成 annotation 或 derived_event |
| 是否决定 Message Routing    | 不负责主 Routing，但可阻断某些 Message 进入后续流程           |
| 是否影响 Message Visibility | 可触发 visibility_recheck_request               |
| 是否影响 Message-to-Event   | 是；可要求某类 Message 必须转换为 Event 或禁止转换            |

Message 处理边界：

```text
Message System owns routing.
Message-to-Event owns conversion.
EventInterruptEngine owns runtime impact decision.
```

示例：

```text
Participant Agent 说：“我建议跳过评审，直接发布。”
→ Message System 生成 message
→ Message-to-Event 生成 event.policy_violation.suggested_stage_bypass
→ EventInterruptEngine 判断是否 block / warn / ignore
```

---

## 10.2 和 Event 的关系

| 问题                    | 设计                                                                   |
| --------------------- | -------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 runtime、quality、permission、state、user、agent、system 类 Event      |
| 是否发布 Event            | 是，发布 interrupt.triggered、event.blocked、stage.paused、stage.degraded 等 |
| 是否阻断 Event            | 可阻断非法 Event 或重复 Event                                                |
| 是否重排 Event            | 对同一 Stage 内 Event 可按优先级重排                                            |
| 是否触发 Interrupt        | 是，这是核心职责                                                             |
| 是否交给 Event Service 处理 | Event Service 管入队、分发、持久化；本模块管解释和裁决                                   |

Event 分类建议：

```yaml
event_categories:
  lifecycle:
    - meeting.created
    - stage.start.requested
    - stage.completed
    - final_output.requested
  agent:
    - agent.call.requested
    - agent.output.generated
    - agent.failed
    - agent.timeout
  message:
    - message.created
    - message.unparseable
    - message.visibility_violation
  quality:
    - quality_gate.failed
    - quality_gate.partial
    - quality_gate.passed
  permission:
    - permission.denied
    - capability.missing
    - action.unauthorized
  state:
    - state.patch.conflict
    - state.transaction.failed
    - state.rollback.requested
  context:
    - context.over_budget
    - context.stale
    - context.visibility_violation
  user:
    - user.intervention.received
    - user.pause.requested
    - user.stop.requested
  system:
    - runtime.timeout
    - trace.write_failed
    - memory.commit_failed
```

---

## 10.3 和 Action 的关系

| 问题                                     | 设计                                           |
| -------------------------------------- | -------------------------------------------- |
| 是否生成 Action                            | 是，可生成 runtime action proposal                |
| 是否校验 Action                            | 是，做 interrupt 前置校验，但最终由 Action Pipeline 校验   |
| 是否将 Event 转为 Action                    | 是，部分 Event 会生成 Action Proposal               |
| 是否判断 Action 是否越权                       | 是，调用 Permission Runtime                      |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，返回 allow / block / require_review / repair |

Event-to-Action 示例：

```text
quality_gate.failed
→ action_proposal: request_repair

user.pause.requested
→ action_proposal: pause_meeting

state.patch.conflict
→ action_proposal: rollback_transaction

context.over_budget
→ action_proposal: request_context_compression
```

---

## 10.4 和 State Patch 的关系

| 问题               | 设计                                                                         |
| ---------------- | -------------------------------------------------------------------------- |
| 是否生成 Patch       | 是，但只生成 Proposal                                                            |
| 是否校验 Patch       | 做前置 policy check；Schema / conflict / transaction 由 State Patch Pipeline 完成 |
| 是否合并 Patch       | 不合并业务 Patch；可聚合同类 interrupt marker                                         |
| 是否回滚 Patch       | 不直接回滚；生成 rollback_request                                                  |
| 是否触发 Transaction | 是，向 State Transaction Service 请求                                           |
| 是否写入 State       | 不直接写                                                                       |

可能影响的 State：

| State 类型      | 影响方式                                                      |
| ------------- | --------------------------------------------------------- |
| Meeting State | 标记 meeting_paused、terminated、degraded                     |
| Stage State   | 标记 stage_blocked、stage_repairing、stage_degraded           |
| Turn State    | 标记 turn_skipped、turn_interrupted、turn_timeout             |
| Agent State   | 标记 agent_failed、agent_skipped、capability_denied           |
| Context State | 标记 context_stale、context_refresh_required                 |
| Memory State  | 不直接写；提交 memory_commit_request                             |
| Output State  | 标记 output_partial、output_blocked、output_requires_evidence |

---

## 11. 和 Context / Memory 的关系

## 11.1 Context

| 问题                         | 设计                                                             |
| -------------------------- | -------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，触发 refresh request                                           |
| 是否生成 Context View          | 否，由 Context Manager 生成                                         |
| 是否裁剪上下文                    | 否，但会提出裁剪原因                                                     |
| 是否使用 Context Budget        | 是，检查 context.over_budget event                                 |
| 是否依赖 Visibility Permission | 是，所有 refresh request 都需带 visibility scope                      |
| 是否防止信息越界                   | 是，通过 visibility_violation / cognitive_boundary_violation event |
| 是否影响 Agent Invocation      | 是，可要求暂停调用、刷新上下文、跳过 Agent 或重试                                   |

典型触发：

```text
state_patch_committed
→ context_refresh_required

quality_gate_failed
→ repair_context_required

user_intervention_received
→ context_view_invalidated

permission_denied
→ context_visibility_recheck

branch_switched
→ context_timeline_refresh_required
```

Context Refresh Request 示例：

```yaml
context_refresh_request:
  request_id: "ctx_refresh_901"
  reason: "stage_degraded_after_quality_gate_failed"
  target_scope:
    meeting_id: "meeting_001"
    stage_id: "stage_risk_review"
  target_agents:
    - "risk_repair_agent"
    - "output_synthesizer"
  required_views:
    - "service_agent_view"
    - "supervisor_view"
  visibility_constraints:
    hide:
      - "controller_internal_notes"
      - "unverified_claims_from_other_branch"
  budget:
    max_tokens: 6000
    priority:
      - "failed_gate_reason"
      - "missing_evidence_claims"
      - "stage_goal"
```

## 11.2 Memory

| Memory 类型        | 读取 / 写入规则                                     |
| ---------------- | --------------------------------------------- |
| Meeting Memory   | 读取历史降级、用户偏好、类似会议失败经验                          |
| Stage Memory     | 读取当前 Stage 已发生的 Event 摘要                      |
| Agent Memory     | 仅在 Agent 失败、权限、能力相关时读取                        |
| Quality Memory   | 读取历史 Gate 失败模式                                |
| Long-term Memory | 默认不写；只有用户确认、严重降级、可复用故障模式才写                    |
| Trace-only       | 原始 Event、Policy Match、Permission 判定默认只入 Trace |

Memory Commit 时机：

| 时机          | 内容                                      |
| ----------- | --------------------------------------- |
| Stage 完成后   | Stage interrupt summary、degraded marker |
| Meeting 结束后 | 重大中断、最终降级原因、用户确认的干预                     |
| Repair 成功后  | 可复用修复模式                                 |
| Terminate 时 | 终止原因、未解决事项                              |

Memory Commit 失败：

```text
不阻断 Runtime；
标记 memory_commit_degraded；
Final Output 可显示“长期记忆写入失败，不影响本次结果，但不会沉淀为后续偏好/经验”。
```

---

## 12. 和 Permission / Capability 的关系

该模块必须调用 Permission Runtime，但不替代 Permission Runtime。

### 12.1 权限检查范围

| 检查项                     | 说明                                           |
| ----------------------- | -------------------------------------------- |
| Event Source Permission | 某来源是否允许发布该 Event                             |
| Action Permission       | Event 转出的 Action 是否允许执行                      |
| Interrupt Permission    | 当前 Stage 是否允许被暂停、跳转、终止                       |
| Agent Capability        | 目标 Agent 是否具备 repair / judge / summarize 等能力 |
| Service Capability      | Service Agent 是否可处理该事件                       |
| Visibility Permission   | Context Refresh 是否会泄露信息                      |
| State Write Permission  | Patch Proposal 是否可写目标 state path             |
| User Authority          | 用户中途干预是否允许修改当前 Runtime                       |

### 12.2 权限表

| 操作                      | 所需权限                                  | 失败处理                          |
| ----------------------- | ------------------------------------- | ----------------------------- |
| 处理 Runtime Event        | runtime.event.handle                  | block event + trace           |
| 发布 derived_event        | runtime.event.emit                    | skip emit + trace             |
| 暂停 Stage                | runtime.stage.pause                   | human_review 或 block          |
| 跳转 Stage                | runtime.stage.transition              | block + controller warning    |
| 终止 Meeting              | runtime.meeting.terminate             | human_review                  |
| 生成 Action Proposal      | runtime.action.propose                | block_action                  |
| 生成 State Patch Proposal | runtime.patch.propose                 | block_patch                   |
| 请求 Rollback             | runtime.transaction.rollback          | human_review 或 terminate      |
| 请求 Context Refresh      | context.refresh.request               | degrade context               |
| 请求 Memory Commit        | memory.commit.request                 | skip memory + degraded marker |
| 调用 Repair Agent         | service_agent.invoke.repair           | degrade 或 human_review        |
| 调用 Quality Gate         | quality_gate.invoke                   | block stage completion        |
| 暴露用户可见摘要                | output.user_visible_interrupt_summary | hide internal details         |

权限不足处理策略：

```text
critical → block / human_review / terminate
recoverable → degrade / skip / repair
non-critical → trace_only
```

---

## 13. 和 Quality Gate 的关系

该模块不做质量判断，但处理质量判断结果。

```text
Quality Gate Arbiter judges.
EventInterruptEngine decides runtime consequence.
Controller executes.
```

### Gate 表

| Gate                    | 检查内容                                        | 触发时机              | 失败处理                              |
| ----------------------- | ------------------------------------------- | ----------------- | --------------------------------- |
| Event Envelope Gate     | event_id、type、scope、source、payload 是否完整     | Event 入队后         | invalid_event_skip / terminate    |
| Event Source Gate       | Event 来源是否可信                                | Event 处理前         | block_event                       |
| Interrupt Policy Gate   | 是否存在可匹配策略                                   | Policy 匹配时        | fallback_policy / human_review    |
| Action Safety Gate      | Event-to-Action 是否安全                        | Action Proposal 前 | block_action                      |
| State Patch Gate        | Patch 是否允许进入 Pipeline                       | Patch Proposal 后  | block_patch / repair              |
| Permission Gate         | 权限是否足够                                      | Interrupt 执行前     | block / human_review              |
| Context Boundary Gate   | 是否会污染 Context                               | Context Refresh 前 | context_repair / degrade          |
| Stage Completion Gate   | 是否存在未处理 blocking event                      | Stage 完成前         | block_stage_completion            |
| Final Output Gate       | 是否存在 unresolved interrupt / degraded marker | Final Output 前    | final_output_must_include_warning |
| Replay Consistency Gate | Replay 时决策是否可复现                             | Audit 时           | audit_failed                      |

Gate 失败后的动作：

```text
repair → 可修复且 policy 允许
degrade → 可继续但质量受损
interrupt → 阻断当前 Stage / Turn
rollback → 已发生状态污染或事务冲突
human_review → 高风险或不可自动裁决
terminate → 系统安全或一致性不可恢复
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

必须记录：

1. 原始 event_ref。
2. normalized_event。
3. event_category。
4. priority。
5. matched_policy_id。
6. interrupt_signal。
7. runtime_decision。
8. controller_instruction。
9. permission_decision。
10. action_proposal_refs。
11. state_patch_proposal_refs。
12. context_refresh_request_refs。
13. quality_gate_request_refs。
14. rollback_request_refs。
15. degraded reason。
16. human review reason。
17. failure reason。
18. module version。
19. policy version。
20. input snapshot refs。
21. output snapshot refs。

### 14.2 Replay 复现方式

Replay 必须固定：

```text
event order
policy version
state snapshot ref
permission snapshot ref
quality gate result ref
random seed / scheduling seed
module version
```

Replay 不重新调用 LLM 判断 interrupt，除非明确进入 re-evaluation mode。

### 14.3 Audit 检查什么

| Audit 项        | 检查内容                          |
| -------------- | ----------------------------- |
| Event 合法性      | 是否所有 Event 都有 envelope        |
| Policy 可解释性    | 每个 interrupt 是否有 policy_id    |
| Controller 合规性 | Controller 是否按 instruction 执行 |
| State 安全性      | 是否存在绕过 Patch Pipeline 的写入     |
| Permission 合规性 | 是否存在未检查权限的 Action             |
| Context 边界     | 是否有越界信息进入 Agent Context       |
| Quality Gate   | failed gate 是否被正确处理           |
| Memory 污染      | 临时 Event 是否错误进入长期 Memory      |
| Replay 一致性     | 相同输入是否得到相同 decision           |

### 14.4 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_event_interrupt_5531"
  module_name: "event_interrupt_engine"
  module_version: "v1.0.0"
  policy_version: "interrupt_policy_方案评审_v1"

  meeting_id: "meeting_001"
  stage_id: "stage_risk_review"
  turn_id: null

  input_refs:
    event_ref: "evt_9821"
    state_snapshot_ref: "state_snapshot_120"
    permission_snapshot_ref: "perm_snapshot_033"
    quality_gate_result_ref: "gate_result_441"

  normalized_event:
    category: "quality"
    severity: "error"
    priority: 80
    blocking: true

  policy_match:
    policy_id: "policy.require_evidence_before_stage_completion"
    matched_by:
      - "event.type=quality_gate.failed"
      - "stage.requires_evidence=true"
      - "meeting_type=方案评审"

  decision:
    type: "repair_stage"
    reason: "missing_evidence_for_risk_claims"
    confidence: 0.96

  controller_instruction:
    type: "pause_stage_and_run_repair"
    blocked_actions:
      - "complete_stage"
      - "generate_final_output"

  emitted_refs:
    action_proposals:
      - "action_repair_223"
    state_patch_proposals:
      - "patch_stage_blocked_221"
    context_refresh_requests:
      - "ctx_refresh_901"
    events:
      - "evt_interrupt_triggered_774"

  permission_result:
    status: "allowed"
    checked_permissions:
      - "runtime.stage.pause"
      - "runtime.action.propose"
      - "runtime.patch.propose"

  degraded:
    is_degraded: false

  created_at: "runtime_time_2026_06_29T15_00_00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况                | 检测方式                       | 处理方式                                           |  是否中断 | 是否降级 | 是否写 Trace |   是否用户可见 |
| ------------------- | -------------------------- | ---------------------------------------------- | ----: | ---: | --------: | -------: |
| 输入缺失                | event envelope validation  | invalid_event_skip；critical 则 terminate        |    可选 |   可选 |         是 |    严重时可见 |
| 输出不合规               | schema validation          | repair / block output                          |     是 |   可选 |         是 |     可见摘要 |
| Message 无法解析        | message.unparseable event  | skip message-derived event / repair normalizer |     否 |   可选 |         是 |    一般不可见 |
| Event 无法处理          | no matching handler        | fallback policy / human review                 |    可选 |    是 |         是 |     可见摘要 |
| Action 越权           | permission denied          | block_action                                   |     是 |    否 |         是 |     可见摘要 |
| State Patch 冲突      | conflict check             | rollback / repair / human review               |     是 |   可选 |         是 |     可见摘要 |
| Context 超预算         | context.over_budget event  | request compression / degrade context          |     否 |    是 |         是 |    通常不可见 |
| Memory 写入失败         | memory.commit_failed       | skip memory commit + marker                    |     否 |    是 |         是 | Final 可见 |
| Quality Gate 失败     | gate_result.failed         | repair / degrade / block / terminate           |     是 |   可选 |         是 |       可见 |
| 并发冲突                | lock / version mismatch    | serialize / retry transaction / rollback       |     是 |   可选 |         是 |    通常不可见 |
| 权限不足                | permission runtime         | block / skip / human review                    |     是 |   可选 |         是 |     可见摘要 |
| Trace 写入失败          | trace service error        | emergency log + degraded observability         | 关键时中断 |    是 |     尝试写备用 |    通常不可见 |
| Runtime 超时          | runtime.timeout event      | pause / degrade / terminate                    |     是 |   可选 |         是 |     可见摘要 |
| 用户请求暂停              | user.pause.requested       | pause_meeting / pause_stage                    |     是 |    否 |         是 |        是 |
| 用户中途改目标             | user.intervention.received | compile runtime patch / human review           |     是 |   可选 |         是 |        是 |
| Agent 调用失败          | agent.failed / timeout     | skip / retry via scheduler / degrade           |    可选 |   可选 |         是 |     部分可见 |
| Interrupt Policy 冲突 | multiple policies matched  | priority resolver / human review               |    可选 |   可选 |         是 |    通常不可见 |
| Replay 不一致          | audit diff                 | mark audit_failed                              |     否 |    是 |         是 | Debug 可见 |

---

## 16. 数据结构设计

### 16.1 EventHandlingRequest

```yaml
event_handling_request:
  module_name:
    type: string
    meaning: "固定为 event_interrupt_engine"
    persistence: "trace-only"

  meeting_id:
    type: string
    meaning: "当前 Meeting 实例"
    persistence: "trace-only"

  meeting_type:
    type: string
    meaning: "用于选择 interrupt policy profile"
    persistence: "trace-only"

  stage_id:
    type: string
    meaning: "当前 Stage"
    persistence: "trace-only"

  turn_id:
    type: string | null
    meaning: "Turn Mode 下的当前 Turn"
    persistence: "trace-only"

  latest_event:
    type: EventEnvelope
    meaning: "待处理事件"
    persistence: "trace-only + event-store"

  current_state_ref:
    type: string
    meaning: "当前状态快照引用"
    persistence: "trace-only"

  permission_snapshot_ref:
    type: string
    meaning: "权限快照引用"
    persistence: "trace-only"

  interrupt_policy_set_ref:
    type: string
    meaning: "本次会议生效的中断策略集"
    persistence: "state-persisted"

  trace_context:
    type: TraceContext
    meaning: "追踪链路"
    persistence: "trace-only"
```

### 16.2 InterruptPolicy

```yaml
interrupt_policy:
  policy_id:
    type: string
    meaning: "策略唯一 ID"
    persistence: "state-persisted / template-store"

  enabled:
    type: boolean
    meaning: "是否启用"
    persistence: "state-persisted"

  applies_to:
    meeting_types:
      type: string[]
      meaning: "适用会议类型"
    stage_types:
      type: string[]
      meaning: "适用 Stage 类型"
    event_types:
      type: string[]
      meaning: "匹配事件类型"

  match_conditions:
    severity_at_least:
      type: string
      meaning: "最低严重级别"
    stage_status:
      type: string[]
      meaning: "仅在这些 Stage 状态下触发"
    requires_permission:
      type: string[]
      meaning: "执行该策略所需权限"

  decision:
    type:
      type: enum
      values:
        - continue
        - pause_stage
        - repair_stage
        - degrade_stage
        - block_action
        - rollback_transaction
        - jump_stage
        - terminate_meeting
        - request_human_review
      meaning: "策略命中后的运行时决策"

  output_effects:
    emit_event:
      type: string[]
      meaning: "需要发布的 derived events"
    propose_action:
      type: string[]
      meaning: "需要生成的 Action Proposal"
    propose_state_patch:
      type: string[]
      meaning: "需要生成的 State Patch Proposal"
    request_context_refresh:
      type: boolean
      meaning: "是否请求刷新上下文"
    require_trace:
      type: boolean
      meaning: "是否强制记录 trace"
```

### 16.3 InterruptDecision

```yaml
interrupt_decision:
  decision_id:
    type: string
    meaning: "本次决策 ID"
    persistence: "trace-only + optional state marker"

  event_id:
    type: string
    meaning: "对应事件"
    persistence: "trace-only"

  decision_type:
    type: enum
    values:
      - continue
      - pause_stage
      - pause_turn
      - skip_agent
      - repair_stage
      - rerun_gate
      - degrade_stage
      - block_action
      - rollback_transaction
      - jump_stage
      - terminate_meeting
      - request_human_review
    meaning: "运行时裁决"
    persistence: "state-persisted when impactful"

  reason:
    type: string
    meaning: "可解释原因"
    persistence: "trace-only + user-visible when needed"

  policy_id:
    type: string
    meaning: "命中的策略"
    persistence: "trace-only"

  confidence:
    type: number
    meaning: "策略匹配置信度，不是业务质量分"
    persistence: "trace-only"

  controller_instruction_ref:
    type: string
    meaning: "Controller 可执行指令引用"
    persistence: "trace-only"

  state_patch_refs:
    type: string[]
    meaning: "产生的状态修改 proposal"
    persistence: "trace-only"

  user_visible:
    type: boolean
    meaning: "是否向用户暴露摘要"
    persistence: "trace-only"
```

### 16.4 ControllerInstruction

```yaml
controller_instruction:
  instruction_id:
    type: string
    meaning: "Controller 指令 ID"
    persistence: "trace-only"

  instruction_type:
    type: enum
    values:
      - continue_stage
      - pause_stage
      - pause_turn
      - skip_agent
      - invoke_repair
      - rerun_quality_gate
      - mark_degraded_and_continue
      - block_stage_completion
      - rollback_and_resume
      - jump_to_stage
      - terminate_meeting
      - request_user_confirmation
    meaning: "Controller 应执行的动作"

  target:
    meeting_id:
      type: string
      meaning: "目标 Meeting"
    stage_id:
      type: string
      meaning: "目标 Stage"
    turn_id:
      type: string | null
      meaning: "目标 Turn"
    agent_id:
      type: string | null
      meaning: "目标 Agent"

  allowed_next_actions:
    type: string[]
    meaning: "允许 Controller 下一步执行的动作"

  blocked_actions:
    type: string[]
    meaning: "禁止 Controller 执行的动作"

  requires_ack:
    type: boolean
    meaning: "是否需要人工确认"

  trace_required:
    type: boolean
    meaning: "是否强制写 Trace"
```

---

## 17. API / Interface 设计

| API                                          | 输入                                              | 输出                      | 调用方                               | 失败处理                                |
| -------------------------------------------- | ----------------------------------------------- | ----------------------- | --------------------------------- | ----------------------------------- |
| `compile_interrupt_policy_set(...)`          | meeting_type, runtime_manifest, stage_templates | interrupt_policy_set    | Runtime Manifest Compiler         | 缺少默认 policy 则生成 fallback policy     |
| `validate_event_envelope(...)`               | event                                           | event_validation_result | Event Service / Controller        | invalid_event_skip 或 terminate      |
| `classify_runtime_event(...)`                | event, state_ref                                | event_category          | EventInterruptEngine 内部           | unknown_event_category              |
| `prioritize_event_batch(...)`                | event_queue_snapshot, stage_state               | prioritized_event_batch | Runtime Kernel                    | priority_conflict 走 resolver        |
| `resolve_interrupt_decision(...)`            | event, context, policy_set                      | interrupt_decision      | Controller / Runtime Kernel       | no_policy_match 走 fallback          |
| `build_controller_instruction(...)`          | interrupt_decision                              | controller_instruction  | EventInterruptEngine              | invalid decision 则 block            |
| `map_event_to_action_proposal(...)`          | event, decision                                 | action_proposal[]       | EventInterruptEngine              | permission denied 则 block_action    |
| `propose_interrupt_state_patch(...)`         | decision, state_ref                             | state_patch_proposal[]  | EventInterruptEngine              | patch invalid 则 trace + block       |
| `request_context_refresh_for_interrupt(...)` | decision, event, stage_context                  | context_refresh_request | EventInterruptEngine              | context permission denied 则 degrade |
| `handle_quality_gate_event(...)`             | quality_gate_result_event                       | interrupt_decision      | Quality Gate Arbiter / Controller | repair / degrade / block            |
| `handle_user_intervention_event(...)`        | user_event, current_state                       | runtime_patch_action    | Controller                        | human_review when ambiguous         |
| `audit_event_handling_trace(...)`            | trace_id, replay_policy                         | audit_result            | Trace Replay Audit                | audit_failed marker                 |

---

## 18. 与不同会议类型的适配

模块不为每类会议重写逻辑，而通过：

```text
Meeting Type Template
+ Interrupt Policy Profile
+ Event-to-Action Mapping
+ Quality Gate Contract
+ Stage Contract
+ Permission Contract
```

适配。

| 会议类型   | 该模块的作用                      | 特殊规则                                                             | 输出影响                                                 |
| ------ | --------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------- |
| 创意推进   | 控制发散 / 收敛切换、阻止过早评价或无限发散     | divergence 阶段不因低可行性中断；convergence 阶段可因重复率过高中断                    | Final Output 标注被中断的创意池、降级原因                          |
| 方案评审   | 处理证据缺失、评估维度缺失、风险 Gate 失败    | 缺 evidence 的关键结论必须 repair 或 degrade                              | Stage Output 必须显示 missing evidence / unresolved risk |
| 红队挑战会议 | 处理高危漏洞、攻击链完整性、严重风险 No-Go    | critical risk 可直接 block 或 human review                           | Final Output 必须保留风险等级和阻断原因                           |
| 剧情推演   | 处理世界状态冲突、因果断裂、角色行为越界        | timeline conflict 触发 rollback 或 branch                           | 输出标注分支、因果修复点                                         |
| 决策会议   | 处理候选方案缺失、权重冲突、决策标准不完整       | criteria missing 阻止进入最终决策                                        | Final Decision 必须说明 unresolved tradeoff              |
| 历史人物扮演 | 处理认知越界、时间线越界、史实冲突           | future knowledge violation 必须 block message-derived event        | 输出标注是否发生角色认知降级                                       |
| 沙盒推演   | 处理并发行动冲突、环境状态冲突、分支 Timeline | concurrent action conflict 触发事务或分支                               | 输出包含 state diff / branch reason                      |
| 头脑风暴   | 处理重复、跑题、数量不足、收敛失败           | divergence 不轻易中断；收敛失败可加一轮                                        | 输出标注 idea pool 是否 partial                            |
| 小说人物模拟 | 处理角色认知越界、剧情未来信息泄露、设定冲突      | character cognition violation 触发 context refresh 或 message block | 输出必须标注认知边界是否完整                                       |
| 宣发方案评价 | 处理品牌风险、合规风险、证据不足、目标用户错配     | 合规 / 品牌硬风险可 No-Go                                                | Final Output 必须显示 No-Go / Must Revise 原因             |

最依赖该模块的会议类型：

```text
红队挑战会议
决策会议
沙盒推演
小说人物模拟
历史人物扮演
宣发方案评价
```

原因是这些类型更容易出现：

```text
高风险中断
状态冲突
认知越界
证据不足
权限边界
不可逆输出
```

---

## 19. 运行示例

### 示例 1：正常路径

```text
输入：
方案评审会议中，风险评估 Stage 已完成，Quality Gate 返回 passed。
```

#### 当前 Stage

```text
stage_id: stage_risk_review
stage_type: evaluation
status: running
```

#### 触发该模块的原因

```text
Event Service 收到 event: quality_gate.passed
```

#### 模块处理过程

```text
Step 1: 校验 Event Envelope
Step 2: 分类为 quality event
Step 3: severity=info，priority=low
Step 4: 匹配 policy.allow_stage_completion_when_gate_passed
Step 5: 生成 decision=continue
Step 6: 返回 controller_instruction=complete_stage_allowed
Step 7: 写 trace
```

#### 输出对象

```yaml
runtime_decision:
  type: "continue"
  reason: "quality_gate_passed"

controller_instruction:
  instruction_type: "allow_stage_completion"
  target_stage_id: "stage_risk_review"

emitted_events:
  - "stage.completion.allowed"

state_patch_proposals:
  - patch_type: "mark_gate_passed"
    target_path: "stage_state.stage_risk_review.quality_gate_status"
    value: "passed"
```

#### 对 Controller 的影响

```text
Controller 可以完成当前 Stage，并进入下一个 Stage。
```

#### 对 State / Memory / Trace 的影响

```text
State:
  Stage State 记录 gate passed。

Memory:
  不写长期 Memory。

Trace:
  记录 policy match 和 continue decision。
```

#### 最终结果

```text
Stage 正常完成，系统继续运行。
```

---

### 示例 2：异常 / 冲突 / 降级路径

```text
输入：
小说人物模拟会议中，Participant Agent 输出了角色不应该知道的未来剧情信息。
```

#### 当前 Stage

```text
stage_id: stage_character_dialogue
stage_type: roleplay_turn
turn_mode: true
```

#### 触发该模块的原因

```text
Agent Output Normalizer → Message
Message-to-Event → event.context.cognitive_boundary_violation
```

#### 模块处理过程

```text
Step 1: 校验 event
Step 2: 分类为 context / permission / role_boundary event
Step 3: severity=error，priority=high
Step 4: 匹配 policy.block_future_knowledge_leakage
Step 5: 生成 decision=block_message_and_refresh_context
Step 6: 生成 action_proposal=block_message_effect
Step 7: 生成 state_patch_proposal=mark_agent_output_blocked
Step 8: 生成 context_refresh_request
Step 9: 返回 controller_instruction=skip_current_output_and_reinvoke_agent
Step 10: 写 trace
```

#### 输出对象

```yaml
runtime_decision:
  type: "repair_stage"
  reason: "participant_agent_used_future_knowledge"
  policy_id: "policy.prevent_cognitive_boundary_violation"

controller_instruction:
  instruction_type: "skip_agent_output_and_reinvoke"
  target_agent_id: "character_agent_liubei"
  blocked_actions:
    - "route_message_to_other_agents"
    - "commit_message_to_stage_output"
  allowed_next_actions:
    - "refresh_context_view"
    - "reinvoke_agent_with_boundary_warning"

action_proposals:
  - action_type: "block_message_effect"
    target_message_id: "msg_9001"

state_patch_proposals:
  - patch_type: "mark_agent_output_blocked"
    target_path: "turn_state.turn_003.blocked_outputs"
    value:
      message_id: "msg_9001"
      reason: "cognitive_boundary_violation"

context_refresh_requests:
  - target_agent_id: "character_agent_liubei"
    reason: "remove_future_plot_information"
```

#### 对 Controller 的影响

```text
Controller 不允许该 Message 路由给其他 Agent。
Controller 请求 Context Manager 重建该角色的 Context View。
Controller 可重新调用该 Agent，或标记当前 Turn partial。
```

#### 对 State / Memory / Trace 的影响

```text
State:
  Turn State 记录 blocked output。
  Agent State 记录一次 boundary violation。

Memory:
  不写长期 Memory，避免污染角色记忆。

Trace:
  完整记录原始 message_ref、violation_event、policy_id、blocked decision、context refresh request。
```

#### 最终结果

```text
系统没有让错误信息污染其他 Agent；
当前 Turn 可修复后继续；
如果多次失败，则 degraded，并在 Stage Output 中标注角色认知边界不稳定。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

| 能力                      | MVP 要求                                                              |
| ----------------------- | ------------------------------------------------------------------- |
| Event Envelope 校验       | 必须检查 event_id、type、source、scope、severity                            |
| 基础 Event 分类             | 支持 lifecycle / agent / quality / permission / state / user / system |
| 基础 Interrupt Decision   | 支持 continue / pause / repair / degrade / block / terminate          |
| Policy 配置               | 每个 Meeting Type 至少有 default interrupt policy                        |
| Controller Instruction  | 必须返回明确可执行指令                                                         |
| Quality Gate Failed 处理  | failed → repair / degrade / block                                   |
| Permission Denied 处理    | denied → block_action                                               |
| State Patch Conflict 处理 | conflict → rollback_request 或 block                                 |
| Context Refresh Request | 支持 event 触发刷新请求                                                     |
| Trace Record            | 每次处理必须写 trace                                                       |
| Degraded Marker         | 支持 Stage / Meeting 降级标记                                             |

### 20.2 MVP 可以不做

```text
1. 多分支 Timeline 合并。
2. 高级并发调度。
3. 多策略冲突复杂仲裁。
4. 自动多轮 Repair Loop。
5. 可视化 Replay UI。
6. LLM 辅助 policy 推理。
7. 高级风险量化。
8. 跨 Meeting 的 interrupt pattern learning。
9. Trace 压缩。
10. 复杂 human-in-the-loop 工作流。
```

### 20.3 MVP 数据结构

```yaml
mvp_event:
  event_id: string
  type: string
  source_type: string
  source_id: string
  meeting_id: string
  stage_id: string
  severity: "info | warning | error | critical"
  payload: object

mvp_interrupt_policy:
  policy_id: string
  event_type: string
  min_severity: string
  decision: "continue | pause | repair | degrade | block | terminate"
  controller_instruction_type: string

mvp_event_handling_result:
  event_id: string
  decision: string
  reason: string
  controller_instruction:
    type: string
    target_stage_id: string
    blocked_actions: string[]
    allowed_next_actions: string[]
  state_patch_proposals: object[]
  trace_record: object
```

### 20.4 MVP Runtime 流程

```text
Event 入队
→ validate_event_envelope
→ classify_event
→ match_simple_policy
→ build_decision
→ build_controller_instruction
→ optional action_proposal / state_patch_proposal
→ write_trace
→ return to Controller
```

### 20.5 MVP 验收标准

| 验收项                  | 标准                                  |
| -------------------- | ----------------------------------- |
| Event 校验             | 非法 Event 不会影响流程                     |
| Quality Gate failed  | Stage 不会直接完成                        |
| Permission denied    | Action 不会进入 State Patch Pipeline    |
| State Patch conflict | 不会提交污染 State                        |
| 用户 pause             | Controller 能暂停 Stage / Meeting      |
| Context violation    | 能触发 context_refresh_request         |
| Degraded             | Final Output 能显示 partial / degraded |
| Trace                | 任意 interrupt 可回放出原因                 |
| Controller 轻量        | Controller 不包含具体 event policy 逻辑    |
| 多会议类型                | 同一模块可支持头脑风暴、方案评审、小说人物模拟             |

---

## 21. 完整版扩展方向

| 方向              | 扩展设计                                                                     |
| --------------- | ------------------------------------------------------------------------ |
| 并发              | Event shard by meeting_id / stage_id；同一 Stage interrupt 串行裁决             |
| 分支 Timeline     | Event 可作用于 branch_id；interrupt 可生成 branch_split / branch_merge_request   |
| 多候选方案           | 对 candidate_state 的冲突 Event 进行局部阻断，而不是阻断整个 Stage                         |
| 回滚              | 支持 transaction_id、patch_chain、rollback_policy                            |
| 权限系统            | 支持细粒度 capability、visibility、runtime operation permission                 |
| 可视化调试           | Event Timeline、Interrupt Decision Graph、State Diff、Context Refresh Graph |
| Replay          | 固定 policy version、state snapshot、event order                             |
| 审计              | 检查是否存在 bypass Controller、bypass Patch Pipeline、bypass Gate               |
| 质量门禁            | 支持多 Gate 聚合、Gate Arbiter、No-Go policy                                    |
| Memory Commit   | 自动识别可沉淀的 interrupt pattern                                               |
| Trace 压缩        | Event-level trace 压缩成 Stage interrupt summary                            |
| Artifact 管理     | 事件引用 artifact_ref、evidence_ref、output_ref                                |
| Runtime Patch   | 用户干预可编译成 runtime_patch_event                                             |
| Impact Analysis | 判断某 Event 影响哪些 Stage、Agent、Output、Memory                                 |
| 自适应策略           | 基于历史失败模式推荐 policy 更新，但不自动启用                                              |

---

## 22. 工程落地建议

### 22.1 模块类型

推荐实现为：

```text
Runtime Component
+ Policy Service
+ Protocol Layer
```

不推荐实现为普通 Agent。

可以内部调用 Service Agent，例如：

```text
Repair Agent
Quality Gate Arbiter
Conflict Resolver Agent
User Intervention Parser
```

但 EventInterruptEngine 本身不应是 Participant Agent。

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务；
作为 Runtime Kernel 内部模块即可。
```

完整版：

```text
可以独立为 Event Policy Service，
特别是在需要多 Runtime、分布式事件队列、企业审计时。
```

### 22.3 是否需要持久化

| 内容                      | 持久化位置                      |
| ----------------------- | -------------------------- |
| Interrupt Policy Config | Template Store             |
| Effective Policy Set    | Meeting State              |
| Event Handling Trace    | Trace Store                |
| Interrupt Decision      | Trace Store + State Marker |
| Degraded Marker         | Stage / Meeting State      |
| Recovery Plan           | Stage State                |
| User-visible Summary    | Output State               |
| Severe Incident Summary | Memory，可选                  |

### 22.4 是否需要缓存

需要缓存：

```text
effective_interrupt_policy_set
stage_interrupt_contract
permission_snapshot
event_handler_registry
policy_match_index
```

不缓存：

```text
最终 decision
state patch result
permission final result
```

这些必须可追踪、可重放。

### 22.5 是否需要事件驱动

必须事件驱动。

核心订阅：

```text
meeting.created
stage.start.requested
agent.call.requested
agent.output.generated
message.created
message.unparseable
quality_gate.failed
quality_gate.partial
permission.denied
state.patch.conflict
context.over_budget
memory.commit_failed
runtime.timeout
user.intervention.received
final_output.requested
```

### 22.6 是否需要事务

需要，但事务由 State Transaction 模块执行。

本模块负责：

```text
detect transaction-required condition
→ request transaction / rollback
→ trace decision
```

### 22.7 是否需要异步执行

| 场景                          | 模式                         |
| --------------------------- | -------------------------- |
| Event intake                | 可异步                        |
| Event batch 分类              | 可并发                        |
| 同一 Stage interrupt decision | 必须串行                       |
| Trace 写入                    | 同步优先，失败走 emergency log     |
| Repair Agent 调用             | 异步，但 Controller 必须等待结果才能继续 |
| Memory Commit               | 可异步，不阻塞主流程                 |

### 22.8 推荐工程结构

```text
/modules/event-interrupt-engine/
  index.ts
  types.ts
  runtime.ts
  event-validator.ts
  event-classifier.ts
  priority-resolver.ts
  interrupt-policy.ts
  policy-compiler.ts
  decision-resolver.ts
  controller-instruction-builder.ts
  event-to-action-mapper.ts
  state-patch-proposer.ts
  context-refresh-planner.ts
  quality-gate-handler.ts
  permission-adapter.ts
  recovery-planner.ts
  trace.ts
  audit.ts
  replay.ts
  config/
    default-interrupt-policy.yaml
    meeting-type-profiles/
      brainstorming.yaml
      decision-meeting.yaml
      red-team.yaml
      roleplay.yaml
      sandbox.yaml
  tests/
    event-validator.test.ts
    policy-match.test.ts
    quality-failed.test.ts
    permission-denied.test.ts
    state-conflict.test.ts
    context-violation.test.ts
    replay.test.ts
```

### 22.9 测试桩建议

必须准备：

```text
MockEventService
MockController
MockStateManager
MockPermissionRuntime
MockQualityGateArbiter
MockContextManager
MockTraceStore
```

核心测试用例：

```text
1. invalid event cannot affect state
2. quality_gate.failed blocks stage completion
3. permission.denied blocks action
4. state.patch.conflict triggers rollback
5. context.visibility_violation triggers context refresh
6. user.pause.requested pauses meeting
7. same event id is idempotent
8. replay gets same interrupt decision
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                          |
| ----------------------------------------- | ---- | ----------------------------------------------------------- |
| Stage-driven                              | 是    | 所有 Event 都在 Meeting / Stage / Turn scope 下处理，不允许自由群聊式扩散     |
| Controller 轻量调度                           | 是    | Controller 只执行 controller_instruction，不内置 interrupt policy  |
| Service / Participant 分离                  | 是    | 本模块不是 Participant Agent；只可调用 Service Agent                  |
| Agent Output 不直写 State                    | 是    | 只处理 Message-derived Event；State 修改必须进入 Patch Pipeline       |
| Message / Event / Action / State Patch 分层 | 是    | 明确 Message、Event、Action Proposal、State Patch Proposal 边界    |
| Context 动态刷新且不污染                          | 是    | Interrupt 可触发 context_refresh_request，但由 Context Manager 执行 |
| Permission / Capability 受控                | 是    | Interrupt 前检查 runtime / action / state / context 权限         |
| Quality Gate 过程化                          | 是    | Gate failed / partial / skipped 都会进入 Event Handling         |
| Trace / Replay 可用                         | 是    | 每个 event、policy、decision、instruction、patch_ref 都进入 Trace    |
| Memory Commit 受控                          | 是    | 只生成 memory_commit_request，不直接写长期 Memory                     |
| 可降级、可中断、可回滚                               | 是    | 支持 repair / degrade / pause / block / rollback / terminate  |
| 可工程落地                                     | 是    | 给出 API、数据结构、流程、MVP、测试和目录结构                                  |

---

# 最终总结

```text
260_Event Handling 与 Interrupt Policy 模块的本质是：
Multi-Agent Meeting Runtime 的事件解释与中断裁决层。

它不负责聊天，不负责评价内容，不负责写状态，不负责调用模型。
它负责回答一个运行时核心问题：

“当前发生的这个 Event，是否应该影响流程？
如果影响，应该继续、暂停、修复、降级、阻断、回滚、跳转、人工确认，还是终止？”

它把不可控的运行时异常、用户干预、质量失败、权限失败、状态冲突、上下文污染，
统一转化为结构化的 runtime_decision、controller_instruction、action_proposal、
state_patch_proposal、context_refresh_request 和 trace_record。

因此，它是防止 Multi-Agent Meeting System 退化成自由群聊、
保证 Stage-driven Runtime 可控、可追踪、可回放、可工程化的关键模块。
```
