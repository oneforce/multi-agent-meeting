# 310_Runtime Kernel 设计模块设计文档

---

## 1. 模块一句话定义

**Runtime Kernel 是 Multi-Agent Meeting System 的运行时微内核层，负责在 Controller 调度之下统一执行 Stage / Turn / Agent Invocation / Message / Event / Action / State Patch / Context / Memory / Quality / Trace 的系统不变量，确保多 Agent 会议始终是可控、可追踪、可回放、可降级、可事务化的 Stage-driven Runtime，而不是自由群聊。**

更简洁地说：

```text
Meeting Controller 决定“下一步做什么”；
Runtime Kernel 保证“这一步只能按系统协议安全地做”。
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                        | 没有 Runtime Kernel 的后果                                                         |
| --------------------------- | ----------------------------------------------------------------------------- |
| 流程控制问题                      | Controller 会把 Stage 启动、Agent 调用、Event 处理、Patch 提交、Gate 判断全部硬编码，最终变成不可维护的上帝对象。 |
| Agent 输出不可控                 | Participant Agent 的自然语言输出可能直接被当成结论、状态更新或后续 Agent 输入，系统退化成群聊。                  |
| State 污染问题                  | Message、Event、Action、State Patch 混用，Agent 输出可能绕过权限、冲突检测、事务直接修改 State。         |
| Message / Event / Action 混乱 | 无法区分“说了什么”“发生了什么”“想做什么”“实际改了什么”，导致调试、审计和回放困难。                                 |
| Context 污染问题                | Agent 可能拿到不该看到的历史信息、其他角色私有认知、未来剧情、未授权 Memory，造成认知越界。                          |
| Trace / Replay 不可用          | 如果 Runtime 决策没有统一记录，Replay 时无法复现为什么调用某个 Agent、为什么阻断某个 Action、为什么降级。           |
| 质量门禁缺失                      | Quality Gate 如果只在最终总结阶段触发，前面阶段已经污染 State，后续修复成本极高。                            |
| 工程扩展困难                      | 新增 Stage 类型、会议类型、并发模式、Rollback、Audit、Permission 时都要改 Controller 主逻辑。          |

---

### 2.2 它解决的核心矛盾

Runtime Kernel 主要解决这些系统矛盾：

| 系统矛盾                   | Runtime Kernel 的解决方式                                                                   |
| ---------------------- | -------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 强制 Agent Output 进入 Normalizer → Message → Event → Action → Patch Pipeline。             |
| Agent 自主性 vs 系统可控性     | Agent 可以表达观点，但是否影响流程、状态、输出由 Kernel 协议判断。                                               |
| 流程灵活性 vs 状态一致性         | Stage / Turn 可以配置不同策略，但所有状态修改必须走统一 Transaction。                                        |
| 上下文充分性 vs 认知隔离         | 每次 Agent Invocation 前由 Kernel 触发 Context Refresh，并校验 Visibility / Budget / Permission。 |
| 并发执行 vs 事务安全           | Agent 调用可以并发，State Commit 必须串行化或基于版本冲突检测。                                              |
| 质量判断 vs Controller 轻量化 | Controller 只消费 Kernel 返回的 `controller_instruction`，不内置复杂 Gate 判断。                      |
| 可扩展会议类型 vs 统一 Runtime  | 会议类型通过 Manifest / Template / Policy 适配，Kernel 执行统一运行时协议。                               |

---

## 3. 模块在系统中的位置

Runtime Kernel 属于：

```text
Runtime Kernel 层
```

它不是 Controller，不是 Agent，也不是某个具体 Policy Service，而是所有运行时协议的微内核执行层。

它向上被 Controller 调用，向下通过接口调用：

```text
Protocol Layer
Message System
Event Service
Action Pipeline
State Transaction
Permission Runtime
Context Manager
Memory System
Quality Gate Arbiter
Trace Replay Audit
Artifact Store
```

### 3.1 系统位置示意

```text
Meeting Controller
        ↓
Runtime Kernel
        ↓
 ┌────────────────────────────────────────────┐
 │ Stage Runtime / Turn Runtime               │
 │ Agent Invocation Gateway                   │
 │ Agent Output Normalizer                    │
 │ Message System / Event Service             │
 │ Action Pipeline / State Patch Pipeline     │
 │ Permission Runtime / Capability Registry   │
 │ Context Manager / Memory System            │
 │ Quality Gate Arbiter                       │
 │ Trace Replay Audit                         │
 │ Artifact Store / Object Registry           │
 └────────────────────────────────────────────┘
```

### 3.2 和系统对象的关系

| 对象                               | 关系                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 是调度者，Runtime Kernel 是协议执行与系统不变量守护者。Controller 调用 Kernel Hook，Kernel 返回下一步指令。      |
| Runtime Kernel                   | 本模块本身，是运行时微内核。                                                                               |
| Stage Runtime                    | Kernel 在 Stage 启动、Stage 执行、Stage 完成前后执行协议检查、Gate、Trace、状态提交。                                 |
| Turn Runtime                     | Kernel 支持 Turn Mode 中每轮 Turn 的上下文刷新、消息汇聚、Turn Output、停止条件判断输入。                               |
| Agent Invocation Gateway         | Kernel 不直接拼 Prompt，而是发起 Invocation Request，要求 Gateway 基于 Context View 调用 Agent。              |
| Agent Output Normalizer          | Kernel 在 Agent 输出后调用 Normalizer，把自然语言输出转为结构化输出对象。                                            |
| Message System                   | Kernel 接收或生成 Message，并要求 Message System 执行 routing、visibility、message persistence。           |
| Event Service                    | Kernel 将 Message 或 Runtime 事实转为 Event，并把 Event 交给 Event Service 排队、分发、处理。                    |
| Action Pipeline                  | Kernel 不直接执行业务动作，而是将 Event / Message 产生的意图交给 Action Pipeline 形成 Action Proposal。             |
| State Management Agent           | Kernel 不让 Participant Agent 直接写 State；涉及复杂语义合并时可调用 State Management Agent 生成 Patch Proposal。 |
| Memory System                    | Kernel 在 State Commit 后触发 Memory Commit Request，不让 Memory 提前污染后续上下文。                         |
| Context Manager                  | Kernel 在 Agent 调用前、Stage 切换、Turn 切换时触发 Context Refresh。                                      |
| Quality Gate Arbiter             | Kernel 在关键 Hook 调用 Gate，Gate 结果影响继续、修复、降级、中断或终止。                                             |
| Trace Replay Audit               | Kernel 统一记录 Runtime 决策、输入快照、输出快照、权限判断、失败原因，支持 Replay / Audit。                                |
| Permission Runtime               | Kernel 在 Agent Invocation、Message Visibility、Action、State Patch、Memory Commit 前调用权限检查。       |
| Artifact Store / Object Registry | Kernel 只登记 Artifact 引用、输入输出引用和对象血缘，不直接管理大对象内容。                                               |

---

## 4. 模块核心职责

| 职责                            | 说明                                                                             | 输入                                                      | 输出                                          | 触发时机                                 | 下游影响                                                        |
| ----------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------- | ------------------------------------------- | ------------------------------------ | ----------------------------------------------------------- |
| Runtime Hook 调度               | 为 Meeting / Stage / Turn / Agent / Message / Event / Action / Patch 提供统一 Hook。 | runtime_context、hook_type                               | kernel_decision                             | 每个运行时关键节点                            | Controller 根据返回继续、暂停、降级、跳转。                                 |
| Stage Contract Enforcement    | 校验 Stage 是否满足启动条件、输入规则、Agent 选择规则、完成条件。                                        | stage_manifest、current_state                            | stage_runtime_decision                      | Stage 启动前、完成前                        | 阻止无效 Stage 启动或错误完成。                                         |
| Agent Invocation Guard        | 校验 Agent 是否可被调用、能力是否匹配、上下文是否可见。                                                | agent_id、stage_id、invocation_reason、permission_snapshot | invocation_decision、context_refresh_request | Agent 调用前                            | 影响 Agent 是否被调用、以什么 Context 调用。                              |
| Agent Output Intake           | 接收 Agent 原始输出，并强制进入 Normalizer，不允许直接影响 State。                                  | latest_agent_output                                     | normalized_object、message_proposal          | Agent 输出后                            | 触发 Message / Event / Action 链路。                             |
| Message / Event Bridge        | 让 Message-to-Event 通过统一 Runtime 协议执行。                                          | message、routing_rule、visibility_rule                    | event_proposal                              | Message 生成后                          | 影响 Event Queue 和后续 Action。                                  |
| Action Admission Control      | 判断 Action Proposal 是否允许进入 Patch Pipeline。                                      | action_proposal、permission_snapshot、state_snapshot      | action_decision                             | Action 生成后                           | 可 block、skip、repair、human review。                           |
| State Patch Transaction Gate  | 对 Patch Proposal 执行权限、冲突、事务、Commit / Rollback 协调。                              | state_patch_proposal、state_version                      | commit_result、rollback_result               | Patch 提交前                            | 影响 Meeting / Stage / Turn / Agent / Context / Memory State。 |
| Context Refresh Orchestration | 触发 Context Manager 基于 Stage 目标、权限、可见性、预算生成 Context View。                       | stage_context、agent_profile、memory_snapshot             | context_view_ref                            | Agent 调用前、Stage / Turn 切换            | 防止认知污染和上下文超预算。                                              |
| Quality Gate Trigger          | 在关键节点触发 Gate，并解释 Gate 结果。                                                      | gate_request、candidate_object                           | gate_result、controller_instruction          | Stage 启动前、Agent 输出后、Patch 前、Output 前 | 影响 repair、degrade、interrupt、terminate。                      |
| Memory Commit Coordination    | State Commit 后触发 Memory Commit，保证 Memory 来源可追踪。                                | committed_patch、output_refs、trace_context               | memory_commit_request、memory_commit_result  | State Commit 后、Stage 完成后             | 影响长期记忆和后续 Context。                                          |
| Trace Record Assembly         | 记录所有 Kernel 决策、输入输出引用、权限判断、Gate 结果、失败原因。                                       | kernel_request、decision、outputs                         | trace_record                                | 每个 Hook                              | 支持 Replay Audit、Debug、可解释性。                                 |
| Runtime Degradation Control   | 在失败、超时、权限不足、Gate 失败时生成降级决策。                                                    | error、policy、current_state                              | degraded_decision、user_visible_summary      | 异常发生时                                | 影响 Stage 是否继续、Final Output 是否标注 partial。                    |
| Interrupt Mediation           | 接收高优先级 Event 或外部中断，决定暂停、跳转、终止或 human review。                                   | interrupt_event、runtime_policy                          | interrupt_decision                          | Interrupt 发生时                        | 影响 Controller 主循环。                                          |
| Output Finalization Guard     | Final Output / Stage Output 前检查结构、证据、风险、未解决问题、降级标记。                            | output_candidate、stage_goal、trace_context               | output_gate_result                          | Stage 完成前、Final 输出前                  | 阻止不合规输出成为正式结果。                                              |

---

## 5. 模块不负责什么

Runtime Kernel 是微内核，不是所有模块的实现总和。

| 不负责事项                   | 应交给谁                                                 | 原因                                  |
| ----------------------- | ---------------------------------------------------- | ----------------------------------- |
| 不负责设计具体会议流程             | Meeting Type Template / Runtime Manifest Compiler    | Kernel 只执行已编译的流程契约。                 |
| 不负责选择业务观点               | Participant Agent                                    | Kernel 不应变成专家、CEO、历史人物或评审角色。        |
| 不负责生成 Agent Prompt 具体文本 | Agent Invocation Gateway / Context Manager           | Kernel 只要求生成合法 Context View。        |
| 不负责自然语言深度解析             | Agent Output Normalizer / Message-to-Event Converter | Kernel 只调用协议层并校验结果。                 |
| 不负责业务语义判断               | Service Agent / Quality Gate Arbiter                 | Kernel 不直接判断方案好坏，只执行 Gate 结果。       |
| 不负责直接写 State            | State Transaction / State Management Agent           | Kernel 协调提交，但不绕过 Patch Pipeline。    |
| 不负责长期记忆策略细节             | Memory System                                        | Kernel 只触发 Memory Commit。           |
| 不负责 Artifact 内容存储       | Artifact Store                                       | Kernel 只登记对象引用和血缘。                  |
| 不负责 UI 展示               | Product / Frontend                                   | Kernel 只返回结构化 summary 和 trace refs。 |
| 不负责复杂 Replay 分析         | Trace Replay Audit                                   | Kernel 记录 Replay 所需数据，但不替代审计模块。     |

### 5.1 不能让 Runtime Kernel 做的事

如果让 Kernel 直接承担以下职责，会导致系统耦合失控：

```text
Kernel 直接拼 Prompt
Kernel 直接让 Agent 互相聊天
Kernel 直接采纳 Agent 输出为结论
Kernel 直接修改 State
Kernel 内置所有会议类型逻辑
Kernel 内置所有质量判断标准
Kernel 直接决定业务最终答案
```

Runtime Kernel 的边界应该是：

```text
执行 Runtime 协议；
维护系统不变量；
连接各服务模块；
返回 Controller 可解释的运行时决策。
```

---

## 6. 核心概念与数据对象

| 概念                      | 定义                                                        | 作用                                            | 生命周期                   | 是否入 State       | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ----------------------- | --------------------------------------------------------- | --------------------------------------------- | ---------------------- | --------------- | ---------- | ---------- | ------ |
| Kernel Session          | 一次 Meeting Runtime 的内核运行会话。                               | 绑定 meeting_id、manifest、runtime policy。        | Meeting 生命周期           | 是，轻量引用          | 否          | 是          | 否      |
| Kernel Hook             | Runtime 关键节点的调用点，如 before_stage_start、after_agent_output。 | 让 Controller 在固定节点调用 Kernel。                  | 单次 Hook 调用             | 否               | 否          | 是          | 否      |
| Runtime Envelope        | Kernel 处理请求的统一包装对象。                                       | 统一携带 state、context、trace、permission 快照。       | 单次 Hook                | 否               | 否          | 是          | 否      |
| Runtime Decision        | Kernel 对当前 Hook 的结构化决策。                                   | 返回 continue、block、repair、degrade、terminate 等。 | 单次 Hook                | 可入 Output State | 否          | 是          | 部分可见   |
| Controller Instruction  | Kernel 给 Controller 的下一步指令。                               | 指示 Controller 调用 Agent、进入 Stage、暂停、结束等。       | 单次决策                   | 是，必要时           | 否          | 是          | 否      |
| Kernel Transaction      | 一次 State Patch Commit 的事务上下文。                             | 保证 patch 校验、commit、rollback、trace 一致。         | Patch 提交期间             | 是               | 否          | 是          | 否      |
| Runtime Invariant       | 系统必须始终满足的不变量。                                             | 防止自由群聊、直写 State、权限越界。                         | Manifest 生命周期          | 是，配置态           | 否          | 是          | 否      |
| Invocation Admission    | Agent 调用准入判断结果。                                           | 决定 Agent 是否可被调用。                              | Agent 调用前              | 可选              | 否          | 是          | 否      |
| Normalized Object       | Agent Output 经过 Normalizer 后的结构化对象。                       | 后续生成 Message / Event / Action。                | Agent 输出后              | 可选              | 可选         | 是          | 部分可见   |
| Message Admission       | Message 是否可进入 Message System 的判断。                         | 校验 routing、visibility、schema。                 | Message 生成后            | 可选              | 否          | 是          | 否      |
| Event Admission         | Event 是否可进入 Event Queue 的判断。                              | 校验事件类型、优先级、处理策略。                              | Event 生成后              | 可选              | 否          | 是          | 否      |
| Action Admission        | Action 是否可进入 Patch Pipeline 的判断。                          | 过滤非法、越权、冲突 Action。                            | Action 生成后             | 可选              | 否          | 是          | 否      |
| Patch Commit Result     | State Patch 提交结果。                                         | 表示 committed、rolled_back、conflicted、blocked。  | Patch 提交后              | 是               | 可触发        | 是          | 部分可见   |
| Context Refresh Request | 请求 Context Manager 生成 Context View。                       | 保证 Agent 只看到该看的内容。                            | Agent 调用前              | 可选              | 否          | 是          | 否      |
| Quality Gate Request    | 请求 Quality Gate Arbiter 对对象做检查。                           | 过程化质量控制。                                      | 多个节点                   | 否               | 否          | 是          | 否      |
| Degradation Marker      | 运行时降级标记。                                                  | 标记 partial、skipped、blocked、unverified。        | 失败或 Gate 未过时           | 是               | 可选         | 是          | 是      |
| Trace Span              | 一段 Kernel 决策记录。                                           | 支持 replay、audit、debug。                        | 每个 Hook                | 否               | 否          | 是          | 否      |
| Audit Snapshot          | Replay / Audit 所需输入输出快照引用。                                | 复现当时决策。                                       | Hook / Stage / Meeting | 可选引用            | 否          | 是          | 否      |

---

## 7. 输入与输出设计

### 7.1 输入

Runtime Kernel 接收的输入不是一个裸对象，而是统一的 `RuntimeKernelRequest`。

```yaml
runtime_kernel_request:
  request_id: "kr_001"
  hook: "after_agent_output"

  meeting:
    meeting_id: "meeting_123"
    meeting_type: "方案评审"
    runtime_manifest_ref: "manifest_123"

  stage:
    stage_id: "stage_review_round_1"
    stage_type: "turn_mode"
    stage_goal: "收集各角色对方案的评审意见"
    stage_contract_ref: "stage_contract_001"

  turn:
    turn_id: "turn_02"
    turn_index: 2
    turn_policy_ref: "turn_policy_review"

  agent:
    agent_id: "agent_market_expert"
    agent_type: "participant"
    invocation_reason: "stage_selected_speaker"

  runtime_inputs:
    current_state_ref: "state_snapshot_v12"
    current_context_view_ref: "ctx_view_agent_market_v3"
    latest_agent_output_ref: "raw_output_889"
    latest_message_ref: null
    latest_event_ref: null
    action_proposal_ref: null
    state_patch_proposal_ref: null

  governance:
    permission_snapshot_ref: "permission_snapshot_v7"
    memory_snapshot_ref: "memory_snapshot_v5"
    quality_policy_ref: "quality_policy_review"
    trace_context:
      trace_id: "trace_abc"
      parent_span_id: "span_778"
```

### 7.2 输出

Runtime Kernel 输出 `RuntimeKernelResult`。

```yaml
runtime_kernel_result:
  request_id: "kr_001"
  hook: "after_agent_output"
  status: "accepted_with_followup"

  runtime_decision:
    decision: "continue"
    reason_code: "agent_output_normalized"
    degraded: false
    requires_human_review: false

  controller_instruction:
    type: "dispatch_event"
    target: "event_service"
    priority: "normal"
    next_hook: "after_event_enqueued"

  produced_objects:
    normalized_object_ref: "normalized_445"
    message_ref: "msg_1001"
    event_ref: "evt_9001"
    action_proposal_ref: null
    state_patch_proposal_ref: null

  requests:
    context_refresh_request_ref: null
    quality_gate_request_ref: "gate_req_333"
    memory_commit_request_ref: null

  trace:
    trace_record_ref: "trace_record_202"
    audit_snapshot_ref: "audit_snapshot_202"

  user_visible_summary:
    visibility: "hidden"
    text: null
```

### 7.3 输出对象类别

| 输出对象                    | 说明                                                                                          |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| controller_instruction  | 给 Controller 的下一步动作，例如 continue、invoke_agent、dispatch_event、commit_patch、degrade、terminate。 |
| runtime_decision        | Kernel 对本次 Hook 的判断。                                                                        |
| normalized_object       | Agent Output 结构化后的对象。                                                                       |
| message                 | 语义通信对象。                                                                                     |
| event                   | Runtime 事实或触发信号。                                                                            |
| action_proposal         | 对系统产生影响的操作意图。                                                                               |
| state_patch_proposal    | 对 State 的结构化修改提案。                                                                           |
| context_refresh_request | 要求 Context Manager 生成或刷新 Context View。                                                      |
| quality_gate_request    | 要求 Gate Arbiter 检查某对象。                                                                      |
| memory_commit_request   | State Commit 后触发记忆提交。                                                                       |
| trace_record            | Kernel 决策记录。                                                                                |
| audit_result            | Replay / Debug / Audit 的检查结果。                                                               |
| user_visible_summary    | 失败、降级、完成时可展示给用户的简要说明。                                                                       |

---

## 8. Runtime 执行流程

Runtime Kernel 不是只在某一个 Stage 被调用，而是在所有 Stage 的生命周期节点被调用。

### 8.1 完整执行流程

#### Step 1：Controller 发起 Kernel Hook

**调用方：** Meeting Controller
**输入：** meeting_id、stage_id、hook、runtime snapshot
**处理：** Kernel 创建 Runtime Envelope，绑定 trace_context。
**输出：** kernel_request accepted / rejected。
**失败处理：** 缺少 meeting_id、manifest、state snapshot 时直接 block，并写 Trace。
**是否触发 Event：** 可触发 `runtime.kernel_request_received`。
**是否影响 Stage：** 如果基础输入缺失，阻止 Stage 继续。

---

#### Step 2：Kernel 加载 Runtime Contract

**输入：** runtime_manifest_ref、stage_contract_ref、policy_refs
**处理：** 加载 Stage Contract、Turn Policy、Permission Policy、Quality Policy、Routing Rule、Visibility Rule。
**输出：** resolved_runtime_contract。
**失败处理：** Contract 缺失则 block；可选 degrade 为默认安全策略。
**是否触发 Event：** `runtime.contract_resolved` 或 `runtime.contract_missing`。
**是否生成 Patch：** 不生成。
**是否影响 Stage：** Contract 无法解析时 Stage 不应启动。

---

#### Step 3：执行 Hook-specific Validation

不同 Hook 执行不同校验：

| Hook                    | 校验内容                                             |
| ----------------------- | ------------------------------------------------ |
| before_stage_start      | Stage 输入是否完整、Agent 选择是否可用、权限是否满足。                |
| before_agent_invocation | Agent capability、Context View、Visibility、Budget。 |
| after_agent_output      | 输出格式、可解析性、空洞输出、越权声明。                             |
| after_message_created   | Message schema、routing、visibility。               |
| after_event_enqueued    | Event 类型、优先级、interrupt policy。                   |
| before_action_admission | Action schema、权限、冲突预检。                           |
| before_state_commit     | Patch 权限、版本、冲突、事务条件。                             |
| before_stage_complete   | Completion Criteria、Stage Output Gate。           |
| before_final_output     | Final Output schema、evidence、degraded marker。    |

**输出：** validation_result。
**失败处理：** block、repair、skip、degrade、human_review、terminate。
**是否影响 Stage：** 是，决定是否继续。

---

#### Step 4：调用下游 Runtime Component

Kernel 不自己完成所有工作，而是通过端口调用下游组件：

```text
Normalizer
Message System
Event Service
Action Pipeline
State Transaction
Context Manager
Memory System
Quality Gate Arbiter
Trace Replay Audit
```

**输入：** validated envelope。
**输出：** produced_objects、requests、decisions。
**失败处理：** 根据 policy 选择 retry-free degrade、block、rollback、terminate。
**是否触发 Event：** 是，例如 output_normalized、message_created、action_blocked。
**是否生成 Patch：** 只有进入 Action / State Patch Pipeline 时才生成 Patch Proposal。

---

#### Step 5：执行 Permission / Quality / Conflict Gate

**输入：** candidate_object、permission_snapshot、quality_policy、state_version。
**处理：**

* Permission Check
* Capability Check
* Schema Check
* Quality Gate
* Conflict Check
* Budget Check

**输出：** gate_result。
**失败处理：**

* 权限失败：block / human review
* 质量失败：repair / degrade / no-go
* 冲突失败：rollback / rebase / block
* 预算失败：context shrink / degrade

---

#### Step 6：State Transaction Commit / Rollback

只有 State Patch Proposal 进入此步骤。

**输入：** state_patch_proposal、state_snapshot、transaction_policy。
**处理：** 开启事务，执行版本校验、冲突检测、commit。
**输出：** commit_result 或 rollback_result。
**失败处理：** rollback 并写 Trace。
**是否触发 Event：**

* `state.patch_committed`
* `state.patch_rolled_back`
* `state.patch_conflict_detected`

**是否影响 Stage：** 是。Patch 失败可能导致 Stage partial、block 或 terminate。

---

#### Step 7：Memory Commit 与 Trace Record

**输入：** commit_result、stage_output_ref、message/event/action refs。
**处理：**

* State Commit 成功后才触发 Memory Commit。
* 无论成功失败都写 Trace。
* Trace 写入失败时进入 runtime critical policy。

**输出：** memory_commit_result、trace_record。
**失败处理：** Memory 失败通常 degrade；Trace 失败通常 critical，因为 Replay 不可用。
**是否影响 Stage：** Memory 失败不一定中断；Trace 失败取决于会议模式。

---

#### Step 8：返回 Controller Instruction

**输入：** 所有决策结果。
**处理：** Kernel 组装下一步指令。
**输出：** controller_instruction。
**Controller 行为：** 继续、调用 Agent、进入下一 Turn、进入下一 Stage、降级、暂停、终止。

---

### 8.2 简化流程图

```text
Meeting Controller
→ Runtime Kernel Hook
→ Load Runtime Contract
→ Validate Input / Permission / Capability
→ Normalize / Route / Convert / Decide
→ Emit Message / Event / Action / Patch
→ Quality Gate / Conflict Check
→ Transaction Commit / Rollback
→ Memory Commit
→ Trace Record
→ Return Controller Instruction
```

### 8.3 同步、异步与并发

| 动作                      | 执行方式        | 原因                       |
| ----------------------- | ----------- | ------------------------ |
| Hook validation         | 同步          | Controller 必须立即知道是否继续。   |
| Permission check        | 同步          | 越权对象不能进入后续 Pipeline。     |
| Context Refresh         | 同步或短异步      | Agent 调用依赖 Context View。 |
| Agent Invocation        | 可并发         | 多 Agent 独立发言可并发。         |
| Message / Event enqueue | 同步入队，异步处理   | 避免阻塞主循环。                 |
| State Commit            | 串行或乐观并发     | 必须保证状态一致性。               |
| Memory Commit           | 可异步，但有结果回写  | Memory 失败不应污染 State。     |
| Trace Record            | 同步最小写入，异步补全 | Replay 依赖最小 Trace。       |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | Hook                      |
| -------------------- | ------------------------- |
| Meeting 创建时          | `on_meeting_created`      |
| Runtime Manifest 编译后 | `after_manifest_compiled` |
| Stage 启动前            | `before_stage_start`      |
| Stage 启动后            | `after_stage_started`     |
| Turn 启动前             | `before_turn_start`       |
| Agent 调用前            | `before_agent_invocation` |
| Agent 输出后            | `after_agent_output`      |
| Message 生成后          | `after_message_created`   |
| Event 进入队列后          | `after_event_enqueued`    |
| Action 生成后           | `before_action_admission` |
| State Patch 提交前      | `before_state_commit`     |
| State Patch 提交后      | `after_state_commit`      |
| Turn 完成前             | `before_turn_complete`    |
| Stage 完成前            | `before_stage_complete`   |
| Final Output 前       | `before_final_output`     |
| Interrupt 发生时        | `on_interrupt`            |
| Replay / Debug 时     | `on_replay_audit`         |

---

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
kernel_call:
  hook: "before_agent_invocation"

  meeting_id: "meeting_001"
  meeting_type: "红队挑战会议"

  stage:
    stage_id: "stage_redteam_attack"
    stage_mode: "turn_mode"
    stage_goal: "发现方案中的关键漏洞"
    completion_criteria:
      - "至少生成 5 个高风险问题"
      - "每个风险必须带 evidence 或 assumption"

  turn:
    turn_id: "turn_01"
    turn_index: 1

  agent:
    agent_id: "redteam_agent_01"
    agent_type: "participant"
    requested_capability:
      - "criticize"
      - "risk_discovery"

  invocation_reason: "selected_by_turn_policy"

  state_refs:
    meeting_state_ref: "meeting_state_v4"
    stage_state_ref: "stage_state_v2"
    turn_state_ref: "turn_state_v1"
    agent_state_ref: "agent_state_redteam_v1"

  context:
    current_context_view_ref: null
    context_policy_ref: "ctx_policy_redteam"

  governance:
    permission_snapshot_ref: "perm_v3"
    quality_policy_ref: "quality_redteam_v2"
    trace_context:
      trace_id: "trace_001"
      parent_span_id: "span_stage_start"
```

---

### 9.3 它返回什么结果：YAML 示例

```yaml
kernel_result:
  hook: "before_agent_invocation"
  status: "allowed"

  runtime_decision:
    decision: "continue"
    reason_code: "agent_invocation_admitted"
    degraded: false

  controller_instruction:
    type: "invoke_agent"
    target_agent_id: "redteam_agent_01"
    invocation_gateway_request_ref: "inv_req_778"

  produced_objects:
    context_refresh_request_ref: "ctx_req_221"
    context_view_ref: "ctx_view_redteam_01"
    message_ref: null
    event_ref: "evt_agent_invocation_allowed"
    action_proposal_ref: null
    state_patch_proposal_ref: null

  trace:
    trace_record_ref: "trace_record_778"
```

---

### 9.4 Controller 如何解释它的结果

| 模块返回结果                   | Controller 行为                                   |
| ------------------------ | ----------------------------------------------- |
| `continue`               | 继续当前 Runtime 主循环。                               |
| `invoke_agent`           | 调用 Agent Invocation Gateway。                    |
| `dispatch_message`       | 把 Message 交给 Message System。                    |
| `dispatch_event`         | 把 Event 交给 Event Service。                       |
| `admit_action`           | 把 Action Proposal 交给 Action Pipeline。           |
| `commit_patch`           | 进入 State Transaction Commit。                    |
| `repair_required`        | 进入 Repair Loop，通常调用 Service Agent 或 Normalizer。 |
| `degrade_stage`          | 标记 Stage partial / degraded，并继续或跳过部分步骤。         |
| `block_current_step`     | 当前步骤不执行，但 Meeting 未必终止。                         |
| `pause_for_human_review` | 暂停 Runtime，等待人工确认。                              |
| `interrupt`              | 执行 Interrupt Policy，可能跳转 Stage 或重排 Event。       |
| `terminate_meeting`      | 终止 Meeting，并生成失败 Trace 与用户可见摘要。                 |
| `rollback`               | 回滚当前事务，恢复到上一 State Snapshot。                    |
| `skip_agent`             | 当前 Agent 不调用，Controller 选择下一个 Agent 或结束 Turn。   |
| `complete_stage`         | Stage 可完成，Controller 生成或提交 Stage Output。        |
| `finalize_output`        | Final Output 可发布。                               |

---

## 10. 和 Message / Event / Action / State 的关系

这是 Runtime Kernel 的核心边界。

---

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                                                 |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| 是否读取 Message            | 是。Kernel 在 `after_message_created`、`before_message_route`、`before_message_to_event` 读取 Message。    |
| 是否生成 Message            | 可以生成系统 Message，例如 `system_notice`、`degradation_notice`，但 Participant 语义 Message 通常由 Normalizer 生成。 |
| 是否修改 Message            | 不直接修改已生成 Message；如需修复，生成新的 Message Revision 或 repair proposal。                                     |
| 是否决定 Message Routing    | 不直接内置 Routing 规则，但调用 Message System / Routing Policy 并校验结果。                                        |
| 是否影响 Message Visibility | 是，通过 Permission Runtime 与 Visibility Rule 校验可见性。                                                   |
| 是否影响 Message-to-Event   | 是，Kernel 决定某个 Message 是否允许进入 Message-to-Event 转换。                                                  |

#### Message 处理链路

```text
Agent Output
→ Normalized Object
→ Message Proposal
→ Kernel Message Admission
→ Message System Commit
→ Message-to-Event
→ Event Service
```

非法 Message 处理：

| 情况             | 处理                              |
| -------------- | ------------------------------- |
| schema 不合法     | block 或 repair                  |
| routing 缺失     | 使用 Stage 默认 routing；若无默认则 block |
| visibility 越权  | 降低可见范围或 block                   |
| 空洞 Message     | 可入 Trace，不进入 Event              |
| 含非法 State 修改意图 | 转为 Action Proposal 前先做权限拦截      |

---

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                   |
| --------------------- | -------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 Runtime 级 Event，如 interrupt、timeout、patch_conflict、gate_failed。 |
| 是否发布 Event            | 是，发布 Kernel 事实 Event，如 `runtime.degraded`、`state.patch_committed`。   |
| 是否阻断 Event            | 是，非法、重复、越权、高风险 Event 可被阻断。                                           |
| 是否重排 Event            | 可以，但只根据 Event Policy，不基于业务偏好。                                        |
| 是否触发 Interrupt        | 是，高优先级 Event 进入 Interrupt Policy。                                    |
| 是否交给 Event Service 处理 | 是，Kernel 不替代 Event Service，只做 admission 与决策解释。                       |

#### Event 类型示例

```yaml
event:
  event_id: "evt_9001"
  event_type: "agent.output.normalized"
  source: "runtime_kernel"
  stage_id: "stage_review"
  turn_id: "turn_01"
  priority: "normal"
  payload_ref: "normalized_445"
  causality:
    caused_by:
      - "raw_output_889"
      - "agent_invocation_321"
```

---

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------ |
| 是否生成 Action                            | Kernel 通常不直接生成业务 Action，但可以生成 Runtime Action，例如 `mark_stage_degraded`、`request_context_refresh`。 |
| 是否校验 Action                            | 是，Action Admission 是 Kernel 核心职责。                                                                |
| 是否将 Event 转为 Action                    | 不直接转换，调用 Event-to-Action Policy / Action Pipeline。                                               |
| 是否判断 Action 是否越权                       | 是，必须调用 Permission Runtime。                                                                       |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是。只有 admitted Action 才能生成 Patch Proposal。                                                        |

#### Action Admission 结果

```yaml
action_admission_result:
  action_id: "act_123"
  status: "blocked"
  reason_code: "permission_denied"
  failed_permission:
    - "state.stage.write"
  fallback:
    mode: "degrade"
    marker: "action_blocked_permission"
```

---

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                                                              |
| ---------------- | ----------------------------------------------------------------------------------------------- |
| 是否生成 Patch       | 通常不直接生成业务 Patch；Runtime Patch 可由 Kernel 生成，例如 degraded marker。                                  |
| 是否校验 Patch       | 是。Patch 进入 Commit 前必须经过 Kernel 的 permission、conflict、schema、transaction gate。                   |
| 是否合并 Patch       | Kernel 不做复杂语义合并；冲突合并交给 State Transaction / State Management Agent。                              |
| 是否回滚 Patch       | Kernel 触发 rollback，不直接手工改 State。                                                                |
| 是否触发 Transaction | 是，所有 State 修改必须进入 Transaction。                                                                  |
| 是否写入各类 State     | Kernel 通过 Patch Pipeline 间接影响 Meeting / Stage / Turn / Agent / Context / Memory / Output State。 |

#### State Patch 受控路径

```text
Action Proposal
→ State Patch Proposal
→ Kernel Patch Admission
→ Permission Check
→ Conflict Check
→ Transaction Begin
→ Commit / Rollback
→ Memory Commit
→ Trace Record
```

#### 允许 Kernel 生成的 Runtime Patch

```yaml
runtime_patch_examples:
  - mark_stage_degraded
  - mark_turn_partial
  - record_blocked_action
  - update_runtime_status
  - attach_trace_ref
  - attach_output_ref
  - mark_context_budget_exceeded
```

Kernel 不允许生成的 Patch：

```text
直接修改业务结论
直接覆盖 Agent 私有状态
直接写入长期 Memory
直接把 Agent 自然语言作为 Final Output
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

Runtime Kernel 参与 Context Refresh，但不直接拼装完整 Context。

| 问题                         | 设计                                                                |
| -------------------------- | ----------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，在 Agent 调用前、Turn 切换、Stage 切换、Interrupt 后触发。                     |
| 是否生成 Context View          | 不直接生成，调用 Context Manager。                                         |
| 是否裁剪上下文                    | 不亲自裁剪，但传入裁剪约束：stage_goal、visibility、budget、permission、agent_role。 |
| 是否使用 Context Budget        | 是。Kernel 读取 budget policy 并要求 Context Manager 返回预算报告。             |
| 是否依赖 Visibility Permission | 是。Context View 必须通过 Visibility Rule 与 Permission Runtime。         |
| 是否防止信息越界                   | 是。越界包括认知越界、历史越界、证据越界、权限越界。                                        |
| 是否影响 Agent Invocation      | 是。没有合法 Context View，不允许调用 Agent，除非降级为 minimal context。            |

#### Context Refresh Request 示例

```yaml
context_refresh_request:
  request_id: "ctx_req_001"
  meeting_id: "meeting_001"
  stage_id: "stage_redteam_attack"
  turn_id: "turn_01"
  agent_id: "redteam_agent_01"

  constraints:
    stage_goal: "发现方案关键漏洞"
    visibility_scope: "stage_visible"
    max_tokens: 6000
    include_memory_layers:
      - "meeting_summary"
      - "stage_input"
      - "agent_public_state"
    exclude:
      - "other_agent_private_memory"
      - "future_stage_output"
      - "hidden_task"
      - "unauthorized_trace"

  permission_snapshot_ref: "perm_v3"
  trace_context:
    trace_id: "trace_001"
```

---

### 11.2 Memory

Runtime Kernel 不直接写 Memory，但协调 Memory Commit。

| 问题                   | 设计                                                                             |
| -------------------- | ------------------------------------------------------------------------------ |
| 读取哪些 Memory          | 读取 memory_snapshot_ref，用于 Context Refresh、Gate、Stage Contract 判断。              |
| 写入哪些 Memory          | 不直接写；通过 Memory Commit Request 写入 Stage Output、Final Output、已提交 State Patch 摘要。 |
| 哪些内容只进临时 Memory      | Turn 临时摘要、Agent 当前轮输出、未通过 Gate 的候选对象。                                          |
| 哪些内容进入长期 Memory      | 已完成 Stage Output、Final Output、用户确认的重要决策、稳定状态变化。                                |
| 哪些内容只进入 Trace        | 被阻断 Action、非法输出、权限失败、Gate 失败细节、未采纳候选。                                          |
| Memory Commit 时机     | State Commit 后、Stage Complete 后、Final Output 后。                                |
| Memory Commit 失败是否降级 | 通常降级，不回滚已提交 State；但必须写 Trace 和 degraded marker。                                |

#### Memory Commit Request 示例

```yaml
memory_commit_request:
  request_id: "mem_commit_001"
  source:
    meeting_id: "meeting_001"
    stage_id: "stage_review"
    committed_patch_ref: "patch_commit_334"
    stage_output_ref: "stage_output_778"

  commit_targets:
    - memory_layer: "stage_memory"
      object_ref: "stage_output_778"
    - memory_layer: "meeting_summary_memory"
      object_ref: "stage_summary_778"

  constraints:
    only_committed_objects: true
    exclude_failed_candidates: true
    include_degradation_markers: true

  trace_context:
    trace_id: "trace_001"
```

---

## 12. 和 Permission / Capability 的关系

Runtime Kernel 是 Permission Runtime 的主要调用方之一。

### 12.1 权限检查范围

| 权限类别                        | 检查对象                                          |
| --------------------------- | --------------------------------------------- |
| Agent Invocation Permission | 某 Agent 是否可在当前 Stage / Turn 被调用。              |
| Agent Capability            | Agent 是否具备当前任务所需能力。                           |
| Service Capability          | Normalizer、State Agent、Gate Arbiter 是否可处理该对象。 |
| Message Visibility          | Message 是否可被目标 Agent / Stage / 用户看到。          |
| Event Handling Permission   | 某 Event 是否可触发 Action 或 Interrupt。             |
| Action Permission           | Action 是否允许进入 Patch Pipeline。                 |
| State Write Permission      | Patch 是否可修改目标 State Layer。                    |
| Memory Commit Permission    | 对象是否可写入某 Memory Layer。                        |
| Trace Access Permission     | Replay / Debug 时是否可读取敏感 Trace。                |

### 12.2 权限表

| 操作                   | 所需权限                                          | 失败处理                           |
| -------------------- | --------------------------------------------- | ------------------------------ |
| 启动 Stage             | `stage.execute`                               | block Stage，写 Trace。           |
| 调用 Participant Agent | `agent.invoke.participant` + capability match | skip agent 或 degrade Stage。    |
| 调用 Service Agent     | `agent.invoke.service` + service capability   | block 当前流程或 fallback 默认规则。     |
| 生成 Context View      | `context.read.allowed_layers`                 | shrink context；严重越权则 block。    |
| 读取 Memory            | `memory.read.layer`                           | 排除该 Memory Layer，并标记 degraded。 |
| 创建 Message           | `message.create`                              | block message，保留 Trace。        |
| 路由 Message           | `message.route.scope`                         | 降级到更小可见范围或 block。              |
| 发布 Event             | `event.emit.type`                             | block event。                   |
| 接纳 Action            | `action.admit.type`                           | block action，必要时 human review。 |
| 提交 State Patch       | `state.write.layer`                           | rollback / block。              |
| 写入 Memory            | `memory.write.layer`                          | degrade memory commit。         |
| 生成 Stage Output      | `output.stage.write`                          | block Stage complete。          |
| 生成 Final Output      | `output.final.write`                          | no-go 或 human review。          |
| Replay Audit         | `trace.audit.read`                            | 拒绝审计请求或脱敏。                     |

### 12.3 权限不足处理策略

```text
低风险：skip / shrink / degrade
中风险：block current step / repair
高风险：human review / interrupt
严重风险：terminate meeting
```

---

## 13. 和 Quality Gate 的关系

Runtime Kernel 不替代 Quality Gate Arbiter，但负责触发 Gate、解释结果、执行流程影响。

### 13.1 Gate 表

| Gate                    | 检查内容                                                       | 触发时机           | 失败处理                                         |
| ----------------------- | ---------------------------------------------------------- | -------------- | -------------------------------------------- |
| Stage Start Gate        | Stage 输入完整性、Agent 可用性、Contract 可解析性。                       | Stage 启动前      | block / partial start / human review。        |
| Context Gate            | Context 是否超预算、越权、缺少必要信息。                                   | Agent 调用前      | shrink / repair / degrade / block。           |
| Agent Output Gate       | 输出是否为空洞、不可解析、越权、偏离 Stage 目标。                               | Agent 输出后      | repair / drop output / degrade turn。         |
| Message Gate            | Message schema、routing、visibility。                         | Message 创建后    | repair / block / visibility shrink。          |
| Event Gate              | Event 类型、优先级、重复、非法触发。                                      | Event 入队前      | block / reorder / interrupt。                 |
| Action Gate             | Action schema、权限、目标状态层。                                    | Action 生成后     | block / human review。                        |
| Patch Gate              | Patch schema、冲突、版本、事务安全。                                   | State Commit 前 | rollback / rebase / block。                   |
| Turn Output Gate        | Turn 输出是否覆盖本轮目标、是否结构化。                                     | Turn 完成前       | repair / mark partial。                       |
| Stage Output Gate       | Stage Output 是否满足 completion criteria。                     | Stage 完成前      | repair / degraded / no-go。                   |
| Final Output Gate       | Final Output 是否有 claim/evidence/decision/risk/degraded 标记。 | Final Output 前 | block final / human review / degraded final。 |
| Trace Completeness Gate | 关键决策是否有 Trace。                                             | 每个关键 Hook 后    | critical degrade / terminate。                |

### 13.2 Gate 失败后的流程

```text
Gate Failed
→ Kernel 读取 failure_policy
→ 选择 repair / degrade / block / human review / terminate
→ 生成 degraded marker 或 interrupt event
→ 写 Trace
→ 返回 Controller Instruction
```

### 13.3 是否需要 Repair Loop

需要，但 MVP 可简化。

| 场景                 | Repair 方式                                             |
| ------------------ | ----------------------------------------------------- |
| Agent Output 不可解析  | 调用 Output Normalizer repair。                          |
| Message routing 缺失 | 使用 Stage 默认 routing。                                  |
| Context 超预算        | 调用 Context Manager shrink。                            |
| Stage Output 不完整   | 调用 Output Synthesizer 补结构。                            |
| Patch 冲突           | 调用 State Transaction rebase 或 State Management Agent。 |

---

## 14. 和 Trace / Replay / Audit 的关系

Runtime Kernel 是 Trace 的主要生产者之一。

### 14.1 记录哪些 Trace

| Trace 类型              | 内容                                                   |
| --------------------- | ---------------------------------------------------- |
| Kernel Hook Trace     | hook、输入 refs、输出 refs、耗时、结果。                          |
| Decision Trace        | decision、reason_code、policy_ref、alternative options。 |
| Permission Trace      | 权限检查对象、结果、失败权限。                                      |
| Quality Trace         | Gate 请求、Gate 结果、失败原因。                                |
| Context Trace         | Context View refs、预算、裁剪原因、排除内容类别。                    |
| Message / Event Trace | Message / Event 的生成、路由、阻断、转换关系。                      |
| Action / Patch Trace  | Action admission、Patch proposal、commit / rollback。   |
| Degradation Trace     | 降级原因、影响范围、用户是否可见。                                    |
| Interrupt Trace       | interrupt event、处理策略、Controller 后续行为。                |
| Replay Snapshot       | 输入状态快照引用、输出对象引用、policy 版本、manifest 版本。               |

### 14.2 Trace 粒度

推荐三层粒度：

```text
Meeting Trace
  Stage Trace
    Hook Span Trace
```

Hook Span Trace 是 Runtime Kernel 的基本记录单位。

### 14.3 Replay 如何复现

Replay 需要保存：

```text
runtime_manifest_version
policy_versions
state_snapshot_ref
memory_snapshot_ref
permission_snapshot_ref
context_view_ref
input_object_refs
kernel_decision
output_object_refs
random_seed / scheduler_decision
service_agent_model_version
```

Replay 不要求重新调用 LLM 才能复现流程决策。
如果需要复现 Agent 输出，需要保存 raw output 或 artifact ref。

### 14.4 Audit 检查什么

| Audit 项                               | 检查内容 |
| ------------------------------------- | ---- |
| 是否存在 Agent 直写 State                   | 不允许。 |
| 是否有未授权 Context 注入                     | 不允许。 |
| Message 是否经过 Routing / Visibility     | 必须。  |
| Event 是否由合法 Message / Runtime Fact 产生 | 必须。  |
| Action 是否通过 Permission                | 必须。  |
| Patch 是否通过 Transaction                | 必须。  |
| Gate 失败是否被处理                          | 必须。  |
| Final Output 是否引用已提交对象                | 必须。  |
| Degraded 标记是否传播到 Final Output         | 必须。  |

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_001"
  span_id: "span_kernel_889"
  parent_span_id: "span_agent_invocation_321"

  module: "runtime_kernel"
  hook: "after_agent_output"

  meeting_id: "meeting_001"
  stage_id: "stage_review"
  turn_id: "turn_02"
  agent_id: "agent_market_expert"

  input_refs:
    raw_agent_output_ref: "raw_output_889"
    context_view_ref: "ctx_view_778"
    state_snapshot_ref: "state_v12"
    permission_snapshot_ref: "perm_v7"

  decision:
    status: "accepted_with_followup"
    controller_instruction: "dispatch_event"
    reason_code: "agent_output_normalized"
    degraded: false

  produced_refs:
    normalized_object_ref: "normalized_445"
    message_ref: "msg_1001"
    event_ref: "evt_9001"

  checks:
    permission:
      status: "passed"
      policy_ref: "perm_policy_v2"
    quality_gate:
      status: "passed"
      gate_ref: "agent_output_gate_v3"
    schema:
      status: "passed"

  causality:
    caused_by:
      - "agent_invocation_321"
    caused:
      - "msg_1001"
      - "evt_9001"

  timing:
    started_at: "2026-06-29T15:02:11+08:00"
    ended_at: "2026-06-29T15:02:12+08:00"
    duration_ms: 812

  failure: null
```

---

## 15. 异常、失败与降级机制

| 异常情况                 | 检测方式                                  | 处理方式                                               | 是否中断 | 是否降级 | 是否写 Trace | 是否用户可见             |
| -------------------- | ------------------------------------- | -------------------------------------------------- | ---- | ---- | --------- | ------------------ |
| 输入缺失                 | Runtime Envelope validation           | block 当前 Hook；要求 Controller 补齐或终止 Stage。           | 可能   | 是    | 是         | 仅严重时               |
| 输出不合规                | Output Schema Gate                    | repair；失败则 drop output 或 mark turn partial。        | 否    | 是    | 是         | 可在 Stage Output 标注 |
| Message 无法解析         | Message Gate                          | repair message；失败则不进入 Event。                       | 否    | 是    | 是         | 通常否                |
| Event 无法处理           | Event Admission / Event Service error | block event；必要时 interrupt。                         | 可能   | 是    | 是         | 视影响                |
| Action 越权            | Permission Runtime                    | block action；高风险 human review。                     | 可能   | 是    | 是         | 可见                 |
| State Patch 冲突       | version check / conflict check        | rollback；可 rebase；失败则 block。                       | 可能   | 是    | 是         | 可见                 |
| Context 超预算          | Context Budget Report                 | shrink context；仍失败则 minimal context / skip agent。  | 否    | 是    | 是         | 通常否                |
| Memory 写入失败          | Memory Commit Result                  | State 不回滚；标记 memory_degraded。                      | 否    | 是    | 是         | Final 可标注          |
| Quality Gate 失败      | Gate Arbiter                          | repair / degraded / no-go / human review。          | 可能   | 是    | 是         | 可见                 |
| 并发冲突                 | transaction version mismatch          | retry-free rollback；Controller 重排或降级。              | 可能   | 是    | 是         | 通常否                |
| 权限不足                 | Permission Check                      | block / skip / degrade / human review。             | 可能   | 是    | 是         | 视对象                |
| Trace 写入失败           | Trace Store ack failure               | critical fallback；写本地 buffer；严重时 terminate。        | 可能   | 是    | 是，若可      | 可见                 |
| Runtime 超时           | timeout watchdog                      | interrupt；mark degraded；terminate Stage 或 Meeting。 | 可能   | 是    | 是         | 可见                 |
| Service Agent 不可用    | service health check                  | fallback 默认策略；无 fallback 则 block。                  | 可能   | 是    | 是         | 视影响                |
| Manifest 不兼容         | manifest version check                | block meeting start 或要求重新编译。                       | 是    | 否    | 是         | 可见                 |
| Patch 提交后 Memory 失败  | commit success + memory failure       | 不回滚 State；记录 degraded memory。                      | 否    | 是    | 是         | Final 可见           |
| Final Output Gate 失败 | final gate                            | repair；失败则 no-go 或 human review。                   | 是    | 是    | 是         | 是                  |

---

## 16. 数据结构设计

下面用 TypeScript Interface 描述核心对象，并标注字段用途与持久化范围。

### 16.1 RuntimeKernelRequest

```ts
interface RuntimeKernelRequest {
  // runtime-only：本次 Kernel 调用 ID，用于幂等和追踪
  requestId: string;

  // runtime-only / trace-only：当前 Runtime Hook
  hook:
    | "on_meeting_created"
    | "before_stage_start"
    | "before_turn_start"
    | "before_agent_invocation"
    | "after_agent_output"
    | "after_message_created"
    | "after_event_enqueued"
    | "before_action_admission"
    | "before_state_commit"
    | "after_state_commit"
    | "before_turn_complete"
    | "before_stage_complete"
    | "before_final_output"
    | "on_interrupt"
    | "on_replay_audit";

  // state-persisted ref：会议身份
  meetingId: string;

  // trace-only / runtime-only：会议类型用于加载不同 Manifest / Policy
  meetingType: string;

  // state-persisted ref：当前 Stage
  stageId?: string;

  // state-persisted ref：当前 Turn
  turnId?: string;

  // state-persisted ref：当前 Agent
  agentId?: string;

  // trace-only：为什么触发这次调用
  invocationReason?: string;

  // runtime-only refs：避免 Kernel 搬运大对象
  refs: {
    runtimeManifestRef: string;
    stageContractRef?: string;
    currentStateRef: string;
    currentContextViewRef?: string;
    latestAgentOutputRef?: string;
    latestMessageRef?: string;
    latestEventRef?: string;
    actionProposalRef?: string;
    statePatchProposalRef?: string;
    permissionSnapshotRef: string;
    memorySnapshotRef?: string;
  };

  // trace-only：串联调用链
  traceContext: {
    traceId: string;
    parentSpanId?: string;
  };
}
```

---

### 16.2 RuntimeKernelResult

```ts
interface RuntimeKernelResult {
  // runtime-only：对应 requestId
  requestId: string;

  // trace-only：本次处理状态
  status:
    | "allowed"
    | "accepted"
    | "accepted_with_followup"
    | "blocked"
    | "repair_required"
    | "degraded"
    | "interrupted"
    | "terminated"
    | "rolled_back";

  // state-persisted when needed：Runtime 决策摘要
  runtimeDecision: {
    decision:
      | "continue"
      | "invoke_agent"
      | "dispatch_message"
      | "dispatch_event"
      | "admit_action"
      | "commit_patch"
      | "repair"
      | "degrade"
      | "block"
      | "skip"
      | "pause_for_human_review"
      | "interrupt"
      | "rollback"
      | "complete_stage"
      | "finalize_output"
      | "terminate";

    reasonCode: string;
    degraded: boolean;
    requiresHumanReview: boolean;
  };

  // runtime-only：Controller 直接消费
  controllerInstruction: {
    type: string;
    target?: string;
    priority?: "low" | "normal" | "high" | "critical";
    nextHook?: string;
    payloadRef?: string;
  };

  // state-persisted refs / trace-only refs：产物引用
  producedRefs: {
    normalizedObjectRef?: string;
    messageRef?: string;
    eventRef?: string;
    actionProposalRef?: string;
    statePatchProposalRef?: string;
    contextViewRef?: string;
    qualityGateRequestRef?: string;
    memoryCommitRequestRef?: string;
    traceRecordRef: string;
    auditSnapshotRef?: string;
  };

  // user-visible when failure/degraded/final
  userVisibleSummary?: {
    visibility: "hidden" | "debug" | "user_visible";
    text?: string;
  };
}
```

---

### 16.3 KernelTransactionRecord

```ts
interface KernelTransactionRecord {
  // state-persisted：事务 ID
  transactionId: string;

  // state-persisted：事务作用域
  scope: {
    meetingId: string;
    stageId?: string;
    turnId?: string;
    agentId?: string;
  };

  // trace-only：事务来源
  source: {
    actionProposalRef?: string;
    statePatchProposalRef: string;
    causedByEventRef?: string;
    causedByMessageRef?: string;
  };

  // runtime-only / trace-only：版本控制
  stateVersion: {
    baseVersion: string;
    expectedVersion: string;
    committedVersion?: string;
  };

  // trace-only：事务检查
  checks: {
    schema: "passed" | "failed";
    permission: "passed" | "failed";
    conflict: "passed" | "failed";
    quality?: "passed" | "failed" | "skipped";
  };

  // state-persisted：提交结果
  result:
    | "committed"
    | "rolled_back"
    | "conflict_detected"
    | "permission_denied"
    | "failed";

  // trace-only：失败原因
  failureReason?: string;

  // trace-only：关联 Trace
  traceRecordRef: string;
}
```

---

### 16.4 RuntimeInvariantSpec

```ts
interface RuntimeInvariantSpec {
  // state-persisted config：不变量 ID
  invariantId: string;

  // state-persisted config：不变量名称
  name:
    | "no_agent_direct_state_write"
    | "message_event_action_patch_layering"
    | "context_visibility_enforced"
    | "state_patch_transaction_required"
    | "trace_required_for_kernel_decision"
    | "quality_gate_required_for_output"
    | "stage_driven_invocation_only";

  // state-persisted config：作用范围
  appliesTo:
    | "meeting"
    | "stage"
    | "turn"
    | "agent_invocation"
    | "message"
    | "event"
    | "action"
    | "state_patch"
    | "output";

  // runtime-only：检查方式引用
  validatorRef: string;

  // state-persisted config：失败策略
  onViolation:
    | "block"
    | "repair"
    | "degrade"
    | "human_review"
    | "terminate";

  // trace-only：是否强制记录
  traceRequired: boolean;
}
```

---

### 16.5 KernelTraceSpan

```ts
interface KernelTraceSpan {
  // trace-only：Trace 标识
  traceId: string;
  spanId: string;
  parentSpanId?: string;

  // trace-only：Kernel 处理位置
  module: "runtime_kernel";
  hook: string;

  // trace-only：上下文身份
  meetingId: string;
  stageId?: string;
  turnId?: string;
  agentId?: string;

  // trace-only：输入输出引用
  inputRefs: string[];
  outputRefs: string[];

  // trace-only：决策和原因
  decision: {
    status: string;
    instruction: string;
    reasonCode: string;
    policyRefs: string[];
  };

  // trace-only：权限、质量、冲突检查
  checks: {
    permission?: string;
    quality?: string;
    conflict?: string;
    schema?: string;
    contextBudget?: string;
  };

  // trace-only：异常和降级
  failure?: {
    errorCode: string;
    message: string;
    degraded: boolean;
    userVisible: boolean;
  };

  // trace-only：时间
  timing: {
    startedAt: string;
    endedAt: string;
    durationMs: number;
  };
}
```

---

## 17. API / Interface 设计

| API                                  | 输入                                                   | 输出                                | 调用方                          | 失败处理                              |
| ------------------------------------ | ---------------------------------------------------- | --------------------------------- | ---------------------------- | --------------------------------- |
| `openKernelSession(...)`             | meeting_id、runtime_manifest_ref                      | kernel_session_ref                | Meeting Controller           | Manifest 缺失则 block meeting start。 |
| `evaluateStageStart(...)`            | stage_id、state_ref、stage_contract_ref                | stage_start_decision              | Controller                   | 输入缺失则 partial / block。            |
| `prepareAgentInvocation(...)`        | agent_id、stage_id、invocation_reason、permission_ref   | invocation_gateway_request        | Controller                   | 权限不足 skip / block。                |
| `acceptAgentOutput(...)`             | raw_agent_output_ref、context_view_ref                | normalized_object_ref、message_ref | Controller / Gateway         | 不可解析则 repair / drop / degrade。    |
| `admitMessage(...)`                  | message_ref、routing_policy_ref、visibility_policy_ref | message_admission_result          | Message System / Controller  | routing 缺失 fallback；越权 block。     |
| `admitEvent(...)`                    | event_ref、event_policy_ref                           | event_admission_result            | Event Service                | 高优先级转 interrupt。                  |
| `admitActionProposal(...)`           | action_ref、permission_ref、state_ref                  | action_admission_result           | Action Pipeline              | 越权 block / human review。          |
| `commitStatePatchThroughKernel(...)` | patch_ref、state_version、transaction_policy           | commit_result                     | Controller / State Pipeline  | 冲突 rollback / rebase / block。     |
| `requestContextRefresh(...)`         | agent_id、stage_id、budget_policy、visibility_policy    | context_view_ref                  | Controller / Gateway         | 超预算 shrink；失败 minimal context。    |
| `triggerQualityGate(...)`            | object_ref、gate_type、quality_policy_ref              | gate_result                       | Controller / Kernel internal | repair / degrade / no-go。         |
| `requestMemoryCommit(...)`           | committed_patch_ref、output_ref、memory_policy         | memory_commit_result              | Controller / Kernel          | 失败 mark memory_degraded。          |
| `recordKernelTrace(...)`             | kernel_span                                          | trace_record_ref                  | Kernel internal              | 最小 Trace 写入失败则 critical。          |
| `handleRuntimeInterrupt(...)`        | interrupt_event_ref、runtime_policy                   | interrupt_decision                | Event Service / Controller   | pause / jump / terminate。         |
| `auditKernelDecision(...)`           | trace_id、span_id、audit_policy                        | audit_result                      | Trace Replay Audit           | 权限不足脱敏或拒绝。                        |

---

## 18. 与不同会议类型的适配

Runtime Kernel 不为每类会议重写逻辑，而是通过：

```text
Meeting Type Template
Stage Contract
Runtime Manifest
Policy Pack
Quality Gate Profile
Context Rule
Permission Rule
Output Contract
```

进行适配。

| 会议类型   | 该模块的作用                                            | 特殊规则                                              | 输出影响                                                    |
| ------ | ------------------------------------------------- | ------------------------------------------------- | ------------------------------------------------------- |
| 创意推进   | 保证多候选创意经过 Message / Event / Candidate 收敛，而不是自由发散。 | 允许更宽松的想法生成，但候选进入 Output 前需结构化。                    | Stage Output 包含 candidate、rationale、risk、next_step。     |
| 方案评审   | 强制 claim / evidence / issue / recommendation 分层。  | Action 主要是记录评审问题和修改建议，不直接改最终方案。                   | Final Output 需要 decision、issue、risk、evidence。           |
| 红队挑战会议 | 强化风险发现、攻击路径、反例、No-Go Gate。                        | 高风险 Event 可触发 interrupt；弱证据风险标记 assumption。       | 输出包含 vulnerability、attack_vector、severity、mitigation。   |
| 剧情推演   | 防止角色认知越界和未来信息泄露。                                  | Context Gate 最关键；不同角色看到不同 timeline。               | 输出包含 scene_state、character_belief、plot_event。           |
| 决策会议   | 强化 decision gate、权衡矩阵、反对意见记录。                     | Final Output 前必须过 decision completeness gate。     | 输出包含 decision、options、tradeoff、dissent、confidence。      |
| 历史人物扮演 | 防止历史知识越界、角色私有视角污染。                                | Context View 按角色时代、身份、认知边界裁剪。                     | 输出包含 speech、historical_basis、role_consistency。          |
| 沙盒推演   | 强化 State Patch Transaction 和分支 Timeline。          | 高度依赖 rollback、event ordering、world state patch。   | 输出包含 world_state_delta、event_log、branch_result。         |
| 头脑风暴   | 保留发散自由度，但禁止 Agent 输出直接成为最终结论。                     | Gate 更偏结构化和去重，不宜过早压制创意。                           | 输出包含 idea_pool、clusters、selected_candidates。            |
| 小说人物模拟 | 强化人物认知、记忆层、关系状态、证据边界。                             | Context / Memory / State Patch 最关键。               | 输出包含 character_action、belief_update、relationship_delta。 |
| 宣发方案评价 | 强化受众、渠道、风险、卖点、反证。                                 | Message-to-Event 可抽取 claim、risk、channel_feedback。 | 输出包含 campaign_score、audience_fit、risk、revision_advice。  |

最依赖 Runtime Kernel 的会议类型：

```text
沙盒推演
剧情推演
小说人物模拟
红队挑战会议
决策会议
```

原因是这些类型最容易出现：

```text
状态污染
认知越界
权限越界
Patch 冲突
高风险决策
Replay 审计需求
```

---

## 19. 运行示例

### 示例 1：正常路径 —— 方案评审 Stage 中 Agent 输出被结构化并进入 Stage Output

#### 输入

```text
会议类型：方案评审
当前 Stage：Review Opinions Collection
当前 Turn：第 1 轮
Agent：市场专家 Agent
触发原因：Turn Policy 选择该 Agent 发言
```

#### 当前 Stage

```yaml
stage:
  stage_id: "stage_collect_review"
  goal: "收集不同角色对方案的结构化评审意见"
  required_output:
    - claim
    - evidence
    - issue
    - recommendation
```

#### 触发 Runtime Kernel 的原因

```text
after_agent_output
```

Agent 输出了一段自然语言：

```text
这个方案对年轻用户可能有吸引力，但我担心渠道选择太依赖短视频平台。如果预算有限，应优先测试小红书和 TikTok 的 A/B 素材。
```

#### 模块处理过程

```text
Step 1：Kernel 接收 raw_agent_output_ref
Step 2：调用 Agent Output Normalizer
Step 3：生成 normalized_object
Step 4：生成 Message Proposal
Step 5：Message Gate 校验 schema / routing / visibility
Step 6：Message-to-Event 转换为 review.opinion.collected
Step 7：Event Service 入队
Step 8：Action Pipeline 生成 record_review_issue Action
Step 9：State Patch Proposal 写入 Stage State.review_items
Step 10：Permission / Conflict / Transaction Commit
Step 11：Memory Commit 暂不进入长期 Memory，只进入 Stage Memory
Step 12：Trace 记录完整链路
```

#### 输出对象

```yaml
normalized_object:
  type: "review_opinion"
  claim:
    text: "方案对年轻用户可能有吸引力"
    confidence: 0.72
  issue:
    text: "渠道选择过度依赖短视频平台"
    severity: "medium"
  recommendation:
    text: "预算有限时优先测试小红书和 TikTok 的 A/B 素材"
  assumption:
    - "目标用户包含年轻用户"
    - "预算有限"
```

#### 对 Controller 的影响

```yaml
controller_instruction:
  type: "continue_turn"
  next: "invoke_next_selected_agent"
```

#### 对 State / Memory / Trace 的影响

| 对象            | 影响                                                         |
| ------------- | ---------------------------------------------------------- |
| Stage State   | 增加一条 review_item。                                          |
| Turn State    | 记录本轮已有市场专家发言。                                              |
| Meeting State | 更新 stage_state_ref。                                        |
| Memory        | 暂写 Stage Memory，不进入长期 Memory。                              |
| Trace         | 记录 output → message → event → action → patch → commit 全链路。 |

#### 最终结果

```text
Stage 继续执行，下一个 Agent 被调用。
该意见不会直接成为 Final Output，但会作为 Stage Output 的候选评审项。
```

---

### 示例 2：异常 / 冲突 / 降级路径 —— 沙盒推演中 Agent 试图越权修改 World State

#### 输入

```text
会议类型：沙盒推演
当前 Stage：World Event Simulation
Agent：普通角色 Agent
触发原因：Agent 输出后产生 Action Proposal
```

Agent 输出：

```text
我宣布城市防御系统全部关闭，并将敌军位置写入全局世界状态。
```

#### 当前规则

```yaml
permission:
  participant_agent:
    can_write_world_state: false
    can_propose_event: true

world_state_write_allowed_agents:
  - "world_state_service_agent"
  - "state_management_agent"
```

#### 触发 Runtime Kernel 的原因

```text
before_action_admission
```

#### 模块处理过程

```text
Step 1：Kernel 读取 Action Proposal
Step 2：识别 Action 类型为 write_world_state
Step 3：Permission Runtime 检查 agent capability
Step 4：发现 Participant Agent 无权写 World State
Step 5：阻断 Action
Step 6：将原输出降级为 Message：角色主张 / 尝试行为
Step 7：生成 Event：unauthorized_action_blocked
Step 8：不生成 State Patch
Step 9：写 Trace
Step 10：Controller 继续 Stage，但标记该 Turn 有 blocked action
```

#### 输出对象

```yaml
action_admission_result:
  action_ref: "action_write_world_state_001"
  status: "blocked"
  reason_code: "participant_agent_cannot_write_world_state"
  fallback:
    convert_to_message: true
    message_type: "character_intent_statement"
    generate_event: "runtime.unauthorized_action_blocked"
```

#### 对 Controller 的影响

```yaml
controller_instruction:
  type: "continue_with_degradation"
  degraded_marker: "unauthorized_action_blocked"
  next: "invoke_world_state_service_agent_if_needed"
```

#### 对 State / Memory / Trace 的影响

| 对象          | 影响                             |
| ----------- | ------------------------------ |
| World State | 不修改。                           |
| Stage State | 记录 blocked_action_ref。         |
| Turn State  | 标记该 Agent 输出被部分降级。             |
| Memory      | 不写长期 Memory。                   |
| Trace       | 记录越权 Action、权限失败、降级原因。         |
| Output      | Stage Output 可标注“该行为尝试未被系统采纳”。 |

#### 最终结果

```text
系统没有被 Agent 输出污染。
角色的“尝试行为”可以作为剧情事件候选，但不会直接关闭城市防御系统。
如 Stage Policy 允许，Controller 可调用 World State Service Agent 判断是否产生合法世界事件。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只保留最核心能力：

| 能力                      | MVP 要求                                                                                                      |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| Kernel Hook             | 支持 before_stage_start、before_agent_invocation、after_agent_output、before_state_commit、before_stage_complete。 |
| Runtime Envelope        | 所有 Kernel 调用统一输入格式。                                                                                         |
| Agent Output Guard      | Agent 输出不得直接写 State，必须生成 Message。                                                                           |
| Message Admission       | 校验 Message schema、routing、visibility。                                                                       |
| Action Admission        | 校验 Action 类型和权限。                                                                                            |
| State Patch Transaction | 最小事务：版本检查、commit、rollback。                                                                                  |
| Context Refresh Request | Agent 调用前必须有 Context View。                                                                                  |
| Quality Gate Trigger    | 至少支持 Agent Output Gate、Stage Output Gate。                                                                   |
| Trace Record            | 每个 Hook 至少写入输入 refs、decision、output refs。                                                                   |
| Degradation Marker      | 支持 partial / blocked / skipped / memory_degraded。                                                           |

---

### 20.2 MVP 可以不做

| 能力                | 延后原因                               |
| ----------------- | ---------------------------------- |
| 分支 Timeline       | 复杂度高，沙盒推演高级能力。                     |
| 多候选并发合并           | 先支持串行 Commit。                      |
| 自动 Repair Loop    | MVP 可只 block / degrade。            |
| 复杂 Replay         | 先记录 Trace，后续再做 Replay Engine。      |
| Trace 压缩          | 初期数据量可控。                           |
| 可视化 Debug         | 先用结构化 Trace。                       |
| Human Review 工作台  | 先返回 pause_for_human_review。        |
| 复杂权限继承            | 先用显式权限表。                           |
| 复杂 Memory 分层提交    | 先支持 Stage Memory / Meeting Memory。 |
| Runtime Patch 热更新 | 先固定 Manifest。                      |

---

### 20.3 MVP 数据结构

```yaml
mvp_kernel_request:
  request_id: string
  hook: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string | null
  state_ref: string
  input_ref: string | null
  permission_ref: string
  trace_id: string

mvp_kernel_result:
  status: "continue | block | degrade | terminate"
  controller_instruction:
    type: string
    payload_ref: string | null
  produced_refs:
    message_ref: string | null
    event_ref: string | null
    action_ref: string | null
    patch_ref: string | null
    trace_ref: string
  degraded_marker: string | null
```

---

### 20.4 MVP Runtime 流程

```text
Controller
→ call Kernel Hook
→ Kernel validate envelope
→ check permission
→ call required component
→ validate result
→ create trace
→ return instruction
→ Controller execute instruction
```

Agent 输出 MVP 路径：

```text
Raw Agent Output
→ Normalizer
→ Message
→ optional Event
→ optional Action
→ optional Patch
→ Commit
→ Trace
```

---

### 20.5 MVP 验收标准

| 验收项           | 标准                                          |
| ------------- | ------------------------------------------- |
| Stage-driven  | Agent 只能在 Stage / Turn 策略触发下被调用。            |
| 不自由群聊         | Agent 输出不能直接发给所有 Agent，必须走 Message Routing。 |
| 不直写 State     | 没有任何 Agent Output 能绕过 Patch Pipeline。       |
| Context 隔离    | 每次 Agent 调用都有 Context View ref。             |
| 权限可控          | 越权 Action 被 block，并写 Trace。                 |
| Trace 可用      | 每个 Kernel Hook 有 trace_record。              |
| 降级可见          | Stage / Final Output 能携带 degraded marker。   |
| Controller 轻量 | Controller 不包含具体权限、Gate、Patch 逻辑。           |
| 可扩展           | 新增会议类型主要改 Template / Policy，不改 Kernel 主流程。  |

---

## 21. 完整版扩展方向

| 扩展方向                    | 说明                                                                  |
| ----------------------- | ------------------------------------------------------------------- |
| 并发                      | 支持多 Agent 并发 Invocation，State Commit 使用乐观锁、事务队列或 CRDT-like merge。   |
| 分支 Timeline             | 沙盒推演、剧情推演支持 branch state、branch trace、branch output。                |
| 多候选方案                   | 支持 candidate pool、rank、merge、vote、quality gate。                     |
| 回滚                      | 支持 Stage rollback、Turn rollback、Patch rollback、Memory compensation。 |
| 权限系统                    | 支持继承权限、动态 capability、temporary grant、human approval。                |
| 可视化调试                   | 展示 Agent Output → Message → Event → Action → Patch → State 的链路图。    |
| Replay                  | 基于 Trace Snapshot 复现 Controller / Kernel 决策。                        |
| 审计                      | 检查是否违反不变量、是否存在未授权上下文、是否绕过 Patch。                                    |
| 质量门禁                    | 支持多 Gate 组合、Gate Arbiter、多模型评审、红队 Gate。                             |
| Memory Commit           | 支持分层 Memory、延迟提交、冲突合并、遗忘策略。                                         |
| Trace 压缩                | 对长会议 Trace 进行 span compaction、summary trace、object ref 压缩。          |
| Artifact 管理             | Kernel 记录 Artifact lineage，支持输出引用而非复制大对象。                           |
| Runtime Patch           | 支持会议运行中对 policy / stage params 的受控热更新。                              |
| Impact Analysis         | 在某个 Patch / Agent Output 被撤销时分析影响哪些 Output、Memory、Trace。            |
| Deterministic Scheduler | 支持 Replay 时复现 Agent 调用顺序、Event 排序、Turn 停止条件。                        |
| Security Sandbox        | 对高风险 Service Agent、外部工具调用、状态写入做隔离执行。                                |

---

## 22. 工程落地建议

### 22.1 它应该是什么

Runtime Kernel 应该是：

```text
Runtime Component + Protocol Layer + Policy Orchestrator
```

它不应该是：

```text
Participant Agent
Service Agent
业务专家模块
Prompt 模板生成器
单纯 Store
```

### 22.2 是否需要独立服务

MVP 阶段建议：

```text
同进程模块
```

原因：

```text
减少分布式复杂度；
方便共享 State Snapshot / Trace Context；
便于快速调试 Runtime 主循环。
```

完整版可拆成独立服务：

```text
runtime-kernel-service
permission-service
trace-service
state-transaction-service
quality-gate-service
```

### 22.3 是否需要持久化

需要，但 Kernel 自身不存大对象。

| 数据                 | 持久化位置                          |
| ------------------ | ------------------------------ |
| Kernel Session Ref | Meeting State                  |
| Runtime Decision   | Trace Store，必要摘要进 State        |
| Transaction Record | State Transaction Store        |
| Degradation Marker | Stage / Meeting / Output State |
| Trace Span         | Trace Store                    |
| Audit Snapshot Ref | Trace / Audit Store            |

### 22.4 是否需要缓存

需要轻量缓存：

```text
runtime_manifest
stage_contract
policy_pack
permission_snapshot
compiled invariant validators
```

但不能缓存：

```text
未授权 Context View
过期 State Snapshot
未提交 Patch
```

### 22.5 是否需要事件驱动

需要。

Kernel 应通过 Event Service 发布 Runtime 事实：

```text
runtime.hook.started
runtime.hook.completed
runtime.degraded
state.patch.committed
state.patch.rolled_back
quality.gate.failed
permission.denied
interrupt.triggered
```

### 22.6 是否需要事务

必须需要。

尤其是：

```text
State Patch Commit
Stage Complete
Final Output Commit
Memory Commit after State Commit
```

### 22.7 是否需要异步执行

推荐：

| 任务                                  | 模式                 |
| ----------------------------------- | ------------------ |
| Permission / Gate / Patch Admission | 同步                 |
| Agent Invocation                    | 异步 / 并发            |
| Event Processing                    | 异步队列               |
| Memory Commit                       | 异步可降级              |
| Trace 补全                            | 异步补全，但最小 Trace 同步写 |

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
fake_permission_runtime
fake_context_manager
fake_quality_gate
fake_state_transaction
fake_trace_store
fake_event_service
fake_agent_output_normalizer
```

### 22.9 是否需要可视化 Debug

强烈需要，但可放到完整版。

Debug UI 应展示：

```text
Stage Timeline
Turn Timeline
Agent Invocation Graph
Message Routing Graph
Event Queue
Action Admission Result
Patch Commit / Rollback
Context View Diff
Quality Gate Result
Trace Span Tree
```

### 22.10 推荐工程结构

```text
/modules/runtime-kernel/
  index.ts
  types.ts

  kernel-session.ts
  kernel-runtime.ts
  kernel-hooks.ts
  kernel-result.ts

  invariant/
    invariant-registry.ts
    invariant-validator.ts
    default-invariants.ts

  admission/
    stage-admission.ts
    invocation-admission.ts
    message-admission.ts
    event-admission.ts
    action-admission.ts
    patch-admission.ts

  transaction/
    kernel-transaction.ts
    rollback-policy.ts
    commit-result.ts

  context/
    context-refresh-request.ts
    context-budget-guard.ts

  quality/
    gate-trigger.ts
    gate-result-adapter.ts

  permission/
    permission-adapter.ts
    capability-checker.ts

  trace/
    kernel-trace.ts
    audit-snapshot.ts
    trace-writer.ts

  degradation/
    degradation-policy.ts
    degraded-marker.ts

  interrupt/
    interrupt-mediator.ts
    interrupt-policy.ts

  adapters/
    message-system-adapter.ts
    event-service-adapter.ts
    action-pipeline-adapter.ts
    state-transaction-adapter.ts
    memory-system-adapter.ts
    artifact-store-adapter.ts

  tests/
    before-stage-start.test.ts
    before-agent-invocation.test.ts
    after-agent-output.test.ts
    before-state-commit.test.ts
    stage-output-gate.test.ts
    permission-denied.test.ts
    patch-conflict.test.ts
    trace-required.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                          |
| ----------------------------------------- | ---- | --------------------------------------------------------------------------- |
| Stage-driven                              | 是    | Kernel 所有 Agent Invocation、Message、Event、Action 都必须绑定 Stage / Turn Hook。    |
| Controller 轻量调度                           | 是    | Controller 只调用 Kernel Hook 并解释 controller_instruction，不硬编码权限、Gate、Patch 逻辑。 |
| Service / Participant 分离                  | 是    | Kernel 不是 Agent；可调用 Service Agent，但不混淆为 Participant Agent。                  |
| Agent Output 不直写 State                    | 是    | Agent Output 必须经过 Normalizer → Message → Event → Action → Patch Pipeline。   |
| Message / Event / Action / State Patch 分层 | 是    | Kernel 明确 admission、conversion、validation、commit 边界。                        |
| Context 动态刷新且不污染                          | 是    | Agent 调用前必须 Context Refresh，并通过 Visibility / Budget / Permission。           |
| Permission / Capability 受控                | 是    | Agent Invocation、Message Visibility、Action、Patch、Memory Commit 均做权限检查。      |
| Quality Gate 过程化                          | 是    | Gate 覆盖 Stage Start、Context、Agent Output、Message、Event、Action、Patch、Output。 |
| Trace / Replay 可用                         | 是    | 每个 Kernel Hook 记录输入 refs、输出 refs、decision、policy、failure、degradation。       |
| Memory Commit 受控                          | 是    | Memory Commit 只能在 State Commit / Stage Complete / Final Output 后触发。         |
| 可降级、可中断、可回滚                               | 是    | Kernel 返回 degrade、interrupt、rollback、human_review、terminate 等指令。            |
| 可工程落地                                     | 是    | 明确了数据结构、API、目录结构、MVP 范围和测试桩。                                                |

---

# 最终结论

`310_Runtime Kernel` 是整个 Multi-Agent Meeting System 的**运行时安全边界与协议执行核心**。

它不替代 Meeting Controller，也不替代 Message System、Event Service、Action Pipeline、State Management、Context Manager、Memory System、Quality Gate 或 Trace Audit。

它的真正价值是：

```text
把所有 Stage-driven Runtime 的系统不变量集中执行，
让 Controller 保持轻量，
让 Agent 保持表达自由但不能越权影响系统，
让 State 修改可事务化，
让 Context 不污染，
让 Output 可结构化，
让 Trace / Replay / Audit 可落地。
```

MVP 阶段只要实现：

```text
Kernel Hook
Agent Output Guard
Message / Action / Patch Admission
Context Refresh Request
Permission Check
State Transaction
Quality Gate Trigger
Trace Record
Degradation Marker
```

系统就可以先稳定跑起来，并且不会退化成不可控的多 Agent 群聊。
