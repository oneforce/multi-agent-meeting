以下设计基于附件中已经明确的约束展开：系统核心链路是 `Meeting → Stage → Turn / Agent Invocation → Message / Event / Action → State / Memory → Output`，Controller 负责调度但不应内置所有判断，Agent 输出不能直接修改 State，质量控制需要过程化而不是只在最终输出发生。

# 330_Agent Invocation Gateway 设计

## 1. 模块一句话定义

**Agent Invocation Gateway 是 Multi-Agent Meeting Runtime 中位于 Controller / Scheduler 与实际 Agent Runtime 之间的“受控调用入口层”，负责把一次 Agent 调用从自由 prompt 调用变成带有 Stage Contract、Context View、Permission、Capability、Output Protocol、Quality Gate、Trace 和失败策略的可审计 Runtime Invocation。**

它解决的核心问题是：**Agent 可以被调用，但不能被随意调用；Agent 可以生成输出，但输出不能绕过协议链路影响 Message、Event、Action、State、Memory 或最终结论。**

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Agent Invocation Gateway 的后果                                                               |
| ----------------------------- | --------------------------------------------------------------------------------------------- |
| 流程控制问题                        | Controller 或 Scheduler 直接调用 Agent，无法保证每次调用都属于某个 Stage / Turn / Invocation Reason，会议容易退化成自由群聊。 |
| Agent 输出不可控问题                 | Agent 自然语言输出可能直接被后续 Agent 当成事实、结论或状态变化，跳过 Output Protocol / Normalizer。                       |
| State 污染问题                    | 角色 Agent 可能声明“我更新了世界状态”“我决定通过方案”，如果没有 Gateway 截断，这类内容可能被误写入 State。                            |
| Message / Event / Action 混乱问题 | Agent 输出到底是观点、建议、事件、命令、状态修改、候选方案还是最终结论，没有统一入口进行归类。                                            |
| Context 污染问题                  | Agent 可能拿到全部历史、隐藏状态、其他角色私密认知、未来信息或越权证据。                                                       |
| Trace / Replay 不可用问题          | 如果每次调用没有 Invocation Envelope、输入快照、输出快照、权限判断、模型参数和失败记录，Replay 时无法复现。                           |
| 质量门禁缺失问题                      | Agent 输出后才在最终总结时发现跑题、空泛、越权、无证据、格式不合规，修复成本高。                                                   |
| 工程扩展困难问题                      | 每个 Agent 调用点都散落在 Controller、Stage Runtime、Turn Runtime、Service Agent 中，权限、上下文、输出协议、错误处理重复实现。  |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Gateway 的解决方式                                                                               |
| ---------------------- | ------------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 统一把 Agent Output 交给 Output Normalizer，再转成 Message / Event / Action Proposal。                |
| Agent 自主性 vs 系统可控性     | Agent 可以表达，但调用原因、输入上下文、输出格式、权限边界由 Invocation Contract 控制。                                   |
| 流程灵活性 vs 状态一致性         | 不限制不同 Stage 的调用策略，但所有调用都必须绑定 Stage / Turn / Trace / Contract。                               |
| 上下文充分性 vs 认知隔离         | 调用前只注入 Context View，不注入全量 State / Memory。                                                   |
| 并发执行 vs 事务安全           | Gateway 允许并发调用 Agent，但输出进入 Action / State Patch Pipeline 前必须带 invocation_id 和 causal_order。 |
| 质量判断 vs Controller 轻量化 | Controller 只调用 Gateway；Gateway 触发 Quality Gate、Permission、Normalizer 等专门模块。                 |
| 调用效率 vs 可审计性           | MVP 可只记录摘要和引用，完整版记录输入输出快照、模型参数、权限判断和降级原因。                                                   |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        |   是否属于 | 说明                                                                        |
| ------------------------- | -----: | ------------------------------------------------------------------------- |
| Runtime Kernel 层          |      是 | Gateway 是 Runtime Kernel 中 Agent 调用的受控入口。                                 |
| Controller 层              |   间接属于 | Controller 调用它，但不把 Gateway 逻辑写死在自身。                                       |
| Protocol 层                |      是 | 它绑定 Invocation Contract、Output Contract、Message Contract。                 |
| Message / Event 层         |   间接属于 | 它不替代 Message System / Event Service，但会生成 message_request / event_request。 |
| Agent Invocation 层        | 是，核心所属 | 这是该模块的主定位。                                                                |
| State Management 层        |  不直接属于 | 它不写 State，只产生 patch_request 或 action_request。                             |
| Context Management 层      |    强依赖 | 调用前必须请求 Context View。                                                     |
| Memory 层                  |   间接属于 | 调用前读 memory snapshot，调用后可生成 memory_commit_request。                        |
| Quality Gate 层            |    强依赖 | 调用前、输出后、提交前都可触发 Gate。                                                     |
| Trace / Audit 层           |    强依赖 | 每次调用都必须产生 trace。                                                          |
| Permission / Capability 层 |    强依赖 | 调用前校验 Agent、Tool、State、Context、Action 权限。                                 |
| Artifact / Object Store 层 |   可选依赖 | 大输出、文件、候选方案、评审矩阵可存为 artifact。                                             |

### 3.2 和核心对象的关系

| 对象                               | 关系                                                                                           |
| -------------------------------- | -------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 是调用方；Gateway 返回 allow / block / repair / degrade / interrupt / retry / skip 等指令。  |
| Runtime Kernel                   | Gateway 是 Kernel 暴露给 Controller / Scheduler 的标准 Agent 调用入口。                                  |
| Stage Runtime                    | Stage Runtime 提供 stage_contract、stage_goal、expected_output，Gateway 据此构建 invocation_contract。 |
| Turn Runtime                     | Turn Mode 下，每轮 Agent 发言、行动、反馈都通过 Gateway 执行。                                                 |
| Agent Invocation Gateway         | 本模块自身，负责调用前预检、调用封装、调用执行、输出收口、trace 记录。                                                       |
| Agent Output Normalizer          | Gateway 调用它处理 Agent 原始输出，但不替代它。                                                              |
| Message System                   | Gateway 生成 message_create_request，由 Message System 正式创建和路由 Message。                          |
| Event Service                    | Gateway 生成 event_emit_request，由 Event Service 入队、排序和分发。                                      |
| Action Pipeline                  | Gateway 不直接生成最终 Action，可从 normalized output 中提出 action_proposal_request。                     |
| State Management Agent           | Gateway 不直接写 State；State Patch 必须交由 State Management Agent 或 State Pipeline 处理。              |
| Memory System                    | 调用前读取可见 Memory；调用后可提交 memory_commit_request。                                                 |
| Context Manager                  | Gateway 调用 Context Manager 生成 Context View。                                                  |
| Quality Gate Arbiter             | Gateway 在调用前后请求 Gate，例如 context_gate、output_schema_gate、permission_gate。                     |
| Trace Replay Audit               | Gateway 记录 invocation trace，是 replay 的关键边界。                                                  |
| Permission Runtime               | Gateway 调用前必须校验 Agent Capability、Context Visibility、Action 权限。                               |
| Artifact Store / Object Registry | Agent 大型输出、结构化候选方案、报告草稿可注册为 artifact_ref。                                                    |

---

## 4. 模块核心职责

| 职责                     | 说明                                                               | 输入                                               | 输出                      | 触发时机                 | 下游影响                                           |
| ---------------------- | ---------------------------------------------------------------- | ------------------------------------------------ | ----------------------- | -------------------- | ---------------------------------------------- |
| 调用契约解析                 | 根据 Stage / Turn / Agent / Meeting Type 解析本次调用允许做什么、必须输出什么、不能看到什么 | stage_contract, agent_profile, invocation_reason | invocation_contract     | Agent 调用前            | 决定是否允许调用、输出格式和权限范围                             |
| 调用前权限检查                | 检查 Agent 是否可在当前 Stage 被调用，是否有对应 capability                       | agent_id, stage_id, permission_snapshot          | preflight_result        | Agent 调用前            | block / allow / degrade / human_review         |
| Context View 请求        | 向 Context Manager 请求裁剪后的上下文                                      | stage_context, visibility_rule, budget_policy    | context_view_ref        | Agent 调用前            | 防止上下文污染和认知越界                                   |
| Invocation Envelope 构建 | 将 agent、stage、turn、context、output_schema、constraints 封装成标准调用对象   | invocation_contract, context_view                | invocation_envelope     | 调用执行前                | 形成可 replay 的调用输入                               |
| Agent Runtime 调用       | 通过统一 adapter 调用 LLM Agent、Tool Agent、Service Agent 或本地规则 Agent   | invocation_envelope                              | raw_agent_output        | Stage / Turn 执行中     | 产生原始输出，但不进入 State                              |
| 输出协议收口                 | 将 raw output 交给 Output Normalizer，生成 normalized_object           | raw_agent_output, output_contract                | normalized_object       | Agent 输出后            | 后续生成 Message / Event / Action Proposal         |
| Message 创建请求           | 将合法语义输出转换为 message_create_request                                | normalized_object                                | message_request         | 输出规范化后               | 交给 Message System                              |
| Event 请求生成             | 对调用开始、调用结束、输出失败、越权、降级等产生 event_request                           | invocation_result, violations                    | event_requests          | 调用前后                 | 交给 Event Service                               |
| Action Proposal 提取     | 从 normalized_object 中识别候选 action，但不直接执行                          | normalized_object                                | action_proposal_request | 输出后                  | 交给 Action Pipeline                             |
| Quality Gate 请求        | 对调用前上下文、调用后输出、action proposal 发起 Gate                            | context_view, normalized_object, action_proposal | gate_request            | 调用前 / 输出后 / action 前 | 影响是否继续、修复、降级                                   |
| Trace 记录               | 记录输入引用、输出引用、权限结果、模型参数、失败原因                                       | invocation_envelope, output, decisions           | trace_record            | 全程                   | 支持 replay / audit                              |
| 失败降级决策                 | 对 timeout、不可解析、越权、空输出、质量失败做标准化处理                                 | error, policy                                    | controller_instruction  | 异常发生时                | skip / retry / degrade / interrupt / terminate |

---

## 5. 模块不负责什么

| 不负责事项                    | 应交给谁                                                | 边界说明                                  |
| ------------------------ | --------------------------------------------------- | ------------------------------------- |
| 不决定“下一步该谁发言”             | Agent Invocation Scheduler / Controller             | Gateway 只执行一次被批准的调用，不负责全局调度策略。        |
| 不主持 Stage 流程             | Meeting Controller / Stage Runtime                  | 它只返回指令，不直接推进 Stage。                   |
| 不生成角色观点                  | Participant Agent                                   | Gateway 不扮演 CEO、用户代表、历史人物、小说人物等角色。    |
| 不做最终内容评价                 | Quality Gate Arbiter / Supervisor Agent             | Gateway 只触发 Gate，不替代 Gate。            |
| 不直接写 State               | State Management Agent / State Transaction Pipeline | Gateway 只能生成 state_patch_request。     |
| 不直接写长期 Memory            | Memory Commit Pipeline                              | Gateway 只能生成 memory_commit_request。   |
| 不维护完整上下文                 | Context Manager                                     | Gateway 只请求和引用 Context View。          |
| 不做 Message Routing 的最终裁决 | Message System / Routing Policy                     | Gateway 可提供建议，但不替代消息系统。               |
| 不处理 Event Queue 排序       | Event Service                                       | Gateway 只发出 event_request。            |
| 不负责 Replay 引擎            | Trace Replay Audit                                  | Gateway 记录可回放材料，Replay 由 Audit 模块执行。  |
| MVP 不做复杂并发事务             | State Transaction / Scheduler                       | MVP 只要求 invocation_id 和输出引用，复杂锁与分支延后。 |

如果 Gateway 承担调度、状态提交、质量裁决、记忆写入、消息路由全部逻辑，它会变成新的“超级 Controller”，导致系统耦合和不可测试。

---

## 6. 核心概念与数据对象

| 概念                      | 定义                               | 作用                                      | 生命周期               |           是否入 State | 是否入 Memory | 是否进入 Trace |  是否用户可见 |
| ----------------------- | -------------------------------- | --------------------------------------- | ------------------ | ------------------: | ---------: | ---------: | ------: |
| Invocation Request      | Controller / Scheduler 发起的一次调用请求 | 表示“为什么、在何处、调用谁”                         | 单次调用               |                   否 |          否 |          是 |       否 |
| Invocation Contract     | 本次调用的权限、上下文、输出、质量、失败策略集合         | 控制调用边界                                  | Stage / Turn 内有效   |                 可引用 |          否 |          是 |       否 |
| Invocation Envelope     | 真正送入 Agent Runtime 的标准化调用包       | 保证调用可复现                                 | 单次调用               |                   否 |          否 |          是 |       否 |
| Context View Ref        | 裁剪后的上下文引用                        | 避免注入全量 State / Memory                   | 单次或 Turn 内         |                是，引用 |          否 |          是 |       否 |
| Permission Snapshot     | 当前权限与 capability 快照              | 支持可审计权限判断                               | 单次调用               |                   否 |          否 |          是 |       否 |
| Agent Runtime Adapter   | 对不同 Agent 执行方式的适配器               | 统一 LLM / Tool / Rule / Service Agent 调用 | 长期配置               |                   否 |          否 |      可记录版本 |       否 |
| Raw Agent Output        | Agent 原始输出                       | 只作为输入给 Normalizer                       | 临时                 |                   否 |     否，除非调试 |    是，引用或摘要 |       否 |
| Normalized Object       | Output Normalizer 产物             | 进入 Message / Event / Action 链路          | 单次调用               |                 可引用 |        可选择 |          是 |    部分可见 |
| Message Create Request  | 创建 Message 的请求                   | 交给 Message System                       | 单次                 |                   否 |          否 |          是 |    间接可见 |
| Event Emit Request      | 发布 Runtime Event 的请求             | 交给 Event Service                        | 单次                 |                   否 |          否 |          是 |   通常不可见 |
| Action Proposal Request | 候选 Action 请求                     | 交给 Action Pipeline                      | 单次                 |                   否 |          否 |          是 |   视会议类型 |
| State Patch Request     | 状态修改提议                           | 交给 State Pipeline                       | 单次                 | 否，正式 Patch 才入 State |          否 |          是 |       否 |
| Quality Gate Request    | 质量检查请求                           | 交给 Quality Gate Arbiter                 | 单次或 Stage 内        |                 可引用 |          否 |          是 |       否 |
| Memory Commit Request   | 记忆写入请求                           | 交给 Memory Commit Pipeline               | Stage / Meeting 节点 |                   否 |       写入后是 |          是 |       否 |
| Invocation Trace Record | 调用审计记录                           | 支持 replay、debug、audit                   | 长期                 |                 可引用 |          否 |          是 | 通常仅调试可见 |
| Controller Instruction  | Gateway 返回给 Controller 的流程建议     | 影响 Stage 是否继续                           | 单次                 |              可写状态摘要 |          否 |          是 |    部分可见 |

对象层级：

```text
Invocation Request
→ Invocation Contract
→ Invocation Envelope
→ Raw Agent Output
→ Normalized Object
→ Message / Event / Action Proposal / State Patch Request
→ Quality Result
→ Controller Instruction
→ Trace Record
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                                     | 必需性 |
| -------------------- | ------------------------------------------------------ | --: |
| meeting_id           | 当前会议实例 ID                                              |  必需 |
| meeting_type         | 用于解析会议类型默认调用策略                                         |  必需 |
| stage_id             | 当前 Stage                                               |  必需 |
| turn_id              | Turn Mode 下的轮次 ID                                      |  可选 |
| agent_id             | 被调用 Agent                                              |  必需 |
| invocation_reason    | 调用原因，例如 stage_speak、turn_response、repair、quality_check |  必需 |
| current_state        | 当前 State 引用，不直接注入 Agent                                |  必需 |
| current_context_view | 如果已生成，可直接传入；否则 Gateway 请求刷新                            |  可选 |
| latest_agent_output  | 输出后处理时传入                                               |  可选 |
| latest_message       | 消息后处理时传入                                               |  可选 |
| latest_event         | 事件驱动调用时传入                                              |  可选 |
| action_proposal      | 调用后若已有 action proposal，用于权限和质量检查                       |  可选 |
| state_patch_proposal | 调用后若已有 patch proposal，用于提交前检查                          |  可选 |
| permission_snapshot  | 权限快照                                                   |  必需 |
| memory_snapshot      | 可见记忆摘要或引用                                              |  可选 |
| trace_context        | 父 trace、stage trace、turn trace                         |  必需 |
| agent_profile        | Agent 类型、角色、能力、模型、prompt contract                      |  必需 |
| stage_contract       | 当前 Stage 的输入、输出、完成条件、质量门禁                              |  必需 |
| output_contract      | 当前调用期望输出结构                                             |  必需 |
| failure_policy       | 超时、空输出、不可解析、越权时如何处理                                    |  必需 |

### 7.2 输出

| 输出                      | 说明                                                                               | 下游                                |
| ----------------------- | -------------------------------------------------------------------------------- | --------------------------------- |
| controller_instruction  | allow_continue / block / retry / repair / degrade / skip / interrupt / terminate | Controller                        |
| runtime_decision        | Gateway 对本次调用的决策结果                                                               | Trace / Controller                |
| normalized_object       | 标准化输出对象                                                                          | Message / Event / Action Pipeline |
| message                 | 或 message_create_request                                                         | Message System                    |
| event                   | 或 event_emit_request                                                             | Event Service                     |
| action_proposal         | 候选 Action                                                                        | Action Pipeline                   |
| state_patch_proposal    | 仅作为提议，不直接提交                                                                      | State Pipeline                    |
| context_refresh_request | 请求刷新上下文                                                                          | Context Manager                   |
| quality_gate_request    | 请求质量检查                                                                           | Quality Gate Arbiter              |
| memory_commit_request   | 请求写入记忆                                                                           | Memory Commit Pipeline            |
| trace_record            | 调用轨迹                                                                             | Trace Store                       |
| audit_result            | Replay / Debug 时的审计结果                                                            | Trace Replay Audit                |
| user_visible_summary    | 降级、失败、跳过等可见摘要                                                                    | Output / UI                       |

---

## 8. Runtime 执行流程

### Step 1：Controller / Scheduler 发起调用请求

| 项                | 内容                                                                           |
| ---------------- | ---------------------------------------------------------------------------- |
| 输入               | meeting_id, stage_id, turn_id, agent_id, invocation_reason                   |
| 处理               | Gateway 创建 invocation_id，加载 Stage Contract、Agent Profile、Permission Snapshot |
| 输出               | invocation_request, trace_start_event                                        |
| 失败处理             | 缺少关键字段则 block 当前调用，写 Trace，返回 `controller_instruction: block_invocation`     |
| 是否触发 Event       | 是，`agent.invocation.requested`                                               |
| 是否生成 State Patch | 否                                                                            |
| 是否影响 Stage       | 可能阻止当前 Agent 调用，但不直接结束 Stage                                                 |

### Step 2：解析 Invocation Contract

| 项                | 内容                                                 |
| ---------------- | -------------------------------------------------- |
| 输入               | stage_contract, agent_profile, meeting_type_policy |
| 处理               | 解析输出结构、允许动作、禁止动作、可见性、质量门禁、失败策略                     |
| 输出               | invocation_contract                                |
| 失败处理             | Contract 缺失或冲突则 block / degrade / human_review     |
| 是否触发 Event       | 可触发 `agent.invocation.contract_invalid`            |
| 是否生成 State Patch | 可生成 degraded_state_patch_request                   |
| 是否影响 Stage       | Contract 无法修复时，Stage 可被阻断                          |

### Step 3：权限与 Capability Preflight

| 项                | 内容                                                          |
| ---------------- | ----------------------------------------------------------- |
| 输入               | agent_id, required_capability, permission_snapshot          |
| 处理               | 检查 Agent 是否可在当前 Stage 被调用，是否可访问所需 Memory / Tool / State Ref |
| 输出               | preflight_result                                            |
| 失败处理             | 权限不足则 block / skip / repair / human_review                  |
| 是否触发 Event       | 是，`permission.invocation_denied`                            |
| 是否生成 State Patch | 可生成 violation marker request                                |
| 是否影响 Stage       | 可能跳过 Agent、降级 Stage 或触发人工确认                                 |

### Step 4：Context Refresh / Context View 构建

| 项                | 内容                                                       |
| ---------------- | -------------------------------------------------------- |
| 输入               | state_refs, memory_refs, visibility_rule, context_budget |
| 处理               | 向 Context Manager 请求 Context View，裁剪不可见、越权、超预算内容         |
| 输出               | context_view_ref                                         |
| 失败处理             | 超预算则裁剪；关键上下文缺失则 partial / degraded                       |
| 是否触发 Event       | 可触发 `context.view.generated` 或 `context.budget_exceeded` |
| 是否生成 State Patch | 不直接生成，只可生成 degraded marker                               |
| 是否影响 Stage       | 缺少 required context 时可阻断或降级                              |

### Step 5：Invocation Envelope 构建

| 项                | 内容                                               |
| ---------------- | ------------------------------------------------ |
| 输入               | invocation_contract, context_view, agent_profile |
| 处理               | 组装系统指令、角色边界、任务、输出格式、禁止事项、trace refs              |
| 输出               | invocation_envelope                              |
| 失败处理             | 缺少 output_contract 时 block；可使用 fallback schema   |
| 是否触发 Event       | 可选                                               |
| 是否生成 State Patch | 否                                                |
| 是否影响 Stage       | 调用不能构建则阻断该 Agent 调用                              |

### Step 6：执行 Agent 调用

| 项                | 内容                                                                              |
| ---------------- | ------------------------------------------------------------------------------- |
| 输入               | invocation_envelope                                                             |
| 处理               | 通过 Agent Runtime Adapter 调用 LLM / Tool / Rule / Service Agent                   |
| 输出               | raw_agent_output                                                                |
| 同步 / 异步          | MVP 同步；完整版支持异步与并发                                                               |
| 失败处理             | timeout / empty / provider_error → retry / skip / degrade                       |
| 是否触发 Event       | `agent.invocation.started`, `agent.output.generated`, `agent.invocation.failed` |
| 是否生成 State Patch | 否                                                                               |
| 是否影响 Stage       | 失败可导致 Turn partial、Stage degraded 或终止                                           |

### Step 7：Output Normalization

| 项                | 内容                                                                              |
| ---------------- | ------------------------------------------------------------------------------- |
| 输入               | raw_agent_output, output_contract                                               |
| 处理               | 调用 Agent Output Normalizer，提取 claim、candidate、risk、decision、issue、action intent |
| 输出               | normalized_object                                                               |
| 失败处理             | 不可解析则 repair_normalization / mark_unparseable / skip                            |
| 是否触发 Event       | `agent.output.normalized` 或 `agent.output.unparseable`                          |
| 是否生成 State Patch | 否                                                                               |
| 是否影响 Stage       | 关键输出不可解析时，Stage partial 或 repair                                                |

### Step 8：Message / Event / Action Proposal 分发请求

| 项                | 内容                                                                   |
| ---------------- | -------------------------------------------------------------------- |
| 输入               | normalized_object                                                    |
| 处理               | 生成 message_create_request、event_emit_request、action_proposal_request |
| 输出               | requests                                                             |
| 失败处理             | 非法 message 丢弃并写 trace；越权 action block                                |
| 是否触发 Event       | 是                                                                    |
| 是否生成 State Patch | 只生成 request，不提交                                                      |
| 是否影响 Stage       | action 被 block 时可降级，不必阻断 Stage                                       |

### Step 9：Quality Gate

| 项                | 内容                                                    |
| ---------------- | ----------------------------------------------------- |
| 输入               | normalized_object, message_request, action_proposal   |
| 处理               | 请求 Quality Gate Arbiter 检查输出格式、相关性、证据、权限、空泛、越界        |
| 输出               | quality_result                                        |
| 失败处理             | pass / warning / repair_required / degraded / blocked |
| 是否触发 Event       | `quality.invocation_gate_failed`                      |
| 是否生成 State Patch | 可生成 degraded marker request                           |
| 是否影响 Stage       | blocked 时阻止当前调用结果进入后续链路                               |

### Step 10：Trace / Return

| 项                | 内容                                                  |
| ---------------- | --------------------------------------------------- |
| 输入               | 全部输入输出引用、决策、失败、降级                                   |
| 处理               | 写 invocation_trace_record，返回 controller_instruction |
| 输出               | GatewayResult                                       |
| 失败处理             | Trace 写入失败时最低限度写 runtime error log；严重时 degraded     |
| 是否触发 Event       | `agent.invocation.completed`                        |
| 是否生成 State Patch | 不直接生成正式 patch                                       |
| 是否影响 Stage       | Controller 根据 instruction 推进、修复、降级或中断               |

### 简化流程图

```text
Controller / Scheduler
→ Agent Invocation Gateway
→ Validate Invocation Request
→ Resolve Invocation Contract
→ Permission / Capability Preflight
→ Context Refresh Request
→ Build Invocation Envelope
→ Agent Runtime Adapter
→ Raw Agent Output
→ Agent Output Normalizer
→ Message / Event / Action Proposal Requests
→ Quality Gate Request
→ Trace Record
→ Controller Instruction
→ Controller 执行下一步
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 Gateway | 说明                                                      |
| -------------------- | -----------: | ------------------------------------------------------- |
| Meeting 创建时          |            否 | Runtime Manifest Compiler / Planner 处理，Gateway 不参与实例创建。 |
| Runtime Manifest 编译时 |           间接 | 编译 invocation_policy，Gateway 运行时使用。                     |
| Stage 启动前            |           可选 | 预热 Stage-level invocation contracts。                    |
| Agent 调用前            |           必须 | Gateway 核心入口。                                           |
| Agent 输出后            |           必须 | 输出收口和协议转换。                                              |
| Message 生成后          |           可选 | 如果需要 invocation-level message audit。                    |
| Event 进入队列后          |           可选 | Event Service 可能触发 repair agent，此时再次调用 Gateway。         |
| Action 生成后           |           可选 | 检查该 Action 是否来自合法 invocation。                           |
| State Patch 提交前      |           可选 | 确认 patch 来源 invocation 是否可信。                            |
| Stage 完成前            |           可选 | 检查所有 required invocation 是否完成。                          |
| Final Output 前       |           可选 | 确认最终输出引用的 Agent 产物均来自合法 invocation。                     |
| Interrupt 发生时        |           可选 | 用户插入指令可能触发修复 Agent 调用。                                  |
| Replay / Debug 时     |            是 | 用 trace 重放 invocation contract 与输出链路。                   |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
invocation_request:
  meeting_id: "mtg_2026_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_03_evaluate_options"
  turn_id: "turn_02"
  agent_id: "agent_finance_expert"
  agent_type: "participant"
  invocation_reason: "turn_participant_opinion"
  requested_by: "agent_invocation_scheduler"
  stage_contract_ref: "stage_contract_03"
  output_contract_ref: "output_contract_option_evaluation_v1"
  current_state_refs:
    meeting_state: "state_mtg_current"
    stage_state: "state_stage_03"
    turn_state: "state_turn_02"
  context_policy:
    visibility_rule: "stage_scope_visible"
    budget_policy: "standard_8k"
    include_memory: true
  permission_snapshot_ref: "perm_snapshot_7781"
  trace_context:
    parent_trace_id: "trace_stage_03"
    causal_order: 17
  failure_policy:
    timeout_ms: 60000
    on_empty_output: "repair_once_then_degrade"
    on_permission_denied: "skip_agent_and_mark_partial"
    on_unparseable_output: "normalize_repair_once"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
gateway_result:
  invocation_id: "inv_03_02_finance_001"
  status: "completed_with_warning"
  controller_instruction:
    type: "continue_stage"
    flags:
      - "warning"
      - "evidence_incomplete"
  runtime_decision:
    preflight: "passed"
    context: "generated"
    output_normalization: "passed"
    quality_gate: "warning"
  output_refs:
    raw_output_ref: "obj_raw_991"
    normalized_object_ref: "obj_norm_992"
    message_request_ref: "msg_req_404"
    event_request_refs:
      - "evt_req_agent_output_generated"
      - "evt_req_quality_warning"
  action_proposal_refs:
    - "act_prop_budget_risk_review"
  state_patch_proposal_refs:
    - "patch_req_stage_warning_marker"
  memory_commit_requests:
    - "mem_req_candidate_evaluation_summary"
  trace_id: "trace_inv_03_02_finance_001"
  user_visible_summary:
    visible: true
    text: "财务专家输出已纳入，但部分成本假设缺少证据，后续结论会标记不确定性。"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                  | Controller 行为                                          |
| ----------------------- | ------------------------------------------------------ |
| `allow_invoke`          | 继续执行 Agent 调用。                                         |
| `block_invocation`      | 不调用该 Agent，记录 Stage partial 或触发替代 Agent。               |
| `skip_agent`            | 跳过该 Agent，继续 Stage，但记录缺席或降级原因。                         |
| `retry_invocation`      | 按 failure_policy 重试，通常最多一次或有限次数。                       |
| `repair_required`       | 调用 Repair Agent / Normalizer Repair / Context Refresh。 |
| `continue_stage`        | 将 Message / Event / Action Proposal 交给下游，继续 Stage。     |
| `continue_with_warning` | 继续，但 Stage Output / Final Output 必须带 warning。          |
| `mark_degraded`         | 继续，但写入 degraded marker。                                |
| `interrupt_stage`       | 暂停 Stage，等待用户、权限或补充上下文。                                |
| `terminate_meeting`     | 严重系统错误或安全越权时终止会议。                                      |
| `rollback_required`     | Controller 调用 State Transaction / Rollback 模块。         |
| `human_review_required` | 暂停自动流程，进入人工确认。                                         |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                    |
| ----------------------- | --------------------------------------------------------------------- |
| 是否读取 Message            | 读取 latest_message 用于 repair、follow-up、turn response、message audit。    |
| 是否生成 Message            | 不直接创建正式 Message，只生成 `message_create_request`。                         |
| 是否修改 Message            | 不修改已提交 Message；只能生成 correction message 或 replacement request。         |
| 是否决定 Message Routing    | 不做最终路由；可附带 suggested_routing_rule。                                    |
| 是否影响 Message Visibility | 调用前通过 Visibility Rule 影响 Context View；输出后可标注 message_visibility_hint。 |
| 是否影响 Message-to-Event   | 可标注 normalized_object 中哪些 message segment 应进入 event conversion。       |

Message 处理路径：

```text
Raw Agent Output
→ Normalized Object
→ Message Create Request
→ Message System Validate
→ Message Routing
→ Optional Message-to-Event
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                      |
| --------------------- | --------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 可订阅 `agent.call.requested`, `repair.requested`, `quality.failed`, `interrupt.received`。 |
| 是否发布 Event            | 不直接入队，生成 `event_emit_request`。                                                          |
| 是否阻断 Event            | 不阻断 Event Service，但可返回 `event_block_recommendation`。                                    |
| 是否重排 Event            | 不重排，由 Event Service / Runtime Kernel 处理。                                                |
| 是否触发 Interrupt        | 可返回 `interrupt_stage` instruction。                                                      |
| 是否交给 Event Service 处理 | 是，所有 event request 交给 Event Service。                                                    |

常见 Event Request：

```yaml
event_requests:
  - type: "agent.invocation.requested"
  - type: "agent.invocation.started"
  - type: "agent.output.generated"
  - type: "agent.output.unparseable"
  - type: "permission.invocation_denied"
  - type: "quality.invocation_gate_failed"
  - type: "agent.invocation.completed"
```

### 10.3 和 Action 的关系

| 问题                                    | 设计                                                              |
| ------------------------------------- | --------------------------------------------------------------- |
| 是否生成 Action                           | 不生成正式 Action；只生成 `action_proposal_request`。                     |
| 是否校验 Action                           | 做 invocation-level 来源校验和权限预检，最终校验由 Action Pipeline。             |
| 是否将 Event 转为 Action                   | 不做，Event-to-Action 属于 Event / Action Pipeline。                  |
| 是否判断 Action 是否越权                      | 可以做早期权限检查，越权则 block proposal。                                   |
| 是否决定 Action 是否进入 State Patch Pipeline | 可建议 allow / block，但最终由 Action Pipeline 和 Permission Runtime 决定。 |

Action 来源必须带：

```yaml
action_source:
  invocation_id: "inv_xxx"
  agent_id: "agent_xxx"
  stage_id: "stage_xxx"
  normalized_object_ref: "obj_norm_xxx"
  permission_snapshot_ref: "perm_xxx"
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                              |
| ------------------ | ------------------------------------------------------------------------------- |
| 是否生成 Patch         | 只生成 `state_patch_proposal_request`，例如 degraded marker、invocation status marker。 |
| 是否校验 Patch         | 做来源合法性预检，不做完整 conflict check。                                                   |
| 是否合并 Patch         | 不合并。                                                                            |
| 是否回滚 Patch         | 不回滚，只返回 rollback_required。                                                      |
| 是否触发 Transaction   | 不直接触发；Controller 调用 State Transaction 模块。                                       |
| 是否写入 Meeting State | 不直接写。                                                                           |
| 是否写入 Stage State   | 不直接写。                                                                           |
| 是否写入 Turn State    | 不直接写。                                                                           |
| 是否写入 Agent State   | 不直接写。                                                                           |
| 是否写入 Context State | 不直接写。                                                                           |
| 是否写入 Memory State  | 不直接写。                                                                           |

允许 Gateway 请求的 State Marker 类型：

```yaml
state_patch_proposal_request:
  patch_type: "runtime_marker"
  target_state: "stage_state"
  operation: "add_warning"
  payload:
    warning_type: "agent_output_unparseable"
    invocation_id: "inv_xxx"
    severity: "medium"
  source:
    module: "agent_invocation_gateway"
    trace_id: "trace_inv_xxx"
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                                                |
| -------------------------- | --------------------------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，调用前必须触发或复用 Context Refresh。                                                     |
| 是否生成 Context View          | 不直接生成，由 Context Manager 生成。                                                       |
| 是否裁剪上下文                    | 不直接裁剪，但传入 visibility、budget、stage_goal、agent_boundary。                            |
| 是否使用 Context Budget        | 是，调用前必须指定 context_budget_policy。                                                  |
| 是否依赖 Visibility Permission | 是，Context View 必须经过 Visibility Rule 与 Permission Runtime。                         |
| 是否防止信息越界                   | 是，通过 context request 中的 cognitive_boundary、history_boundary、evidence_boundary 实现。 |
| 是否影响 Agent Invocation      | 是，Context View 是 Invocation Envelope 的核心输入。                                       |

Context Refresh Request 示例：

```yaml
context_refresh_request:
  meeting_id: "mtg_001"
  stage_id: "stage_02"
  turn_id: "turn_01"
  agent_id: "agent_character_liubei"
  purpose: "agent_invocation"
  visibility_rule: "character_cognitive_scope"
  budget_policy: "roleplay_6k"
  required_context:
    - "stage_goal"
    - "visible_messages"
    - "character_private_state"
    - "known_events_until_current_time"
  forbidden_context:
    - "future_events"
    - "other_character_private_state"
    - "system_hidden_task"
```

### 11.2 Memory

| 问题                   | 设计                                                                 |
| -------------------- | ------------------------------------------------------------------ |
| 读取哪些 Memory          | 只读取 Context Manager / Memory System 返回的可见 memory_snapshot_ref。     |
| 写入哪些 Memory          | 不直接写，只生成 memory_commit_request。                                    |
| 哪些内容只进临时 Memory      | 当前 Turn 的发言摘要、未确认候选、临时评分。                                          |
| 哪些内容进入长期 Memory      | Stage Output、最终决策、稳定角色状态、已验证证据、用户确认约束。                             |
| 哪些内容只进入 Trace        | raw prompt、raw output、权限判断、失败细节、模型参数。                              |
| Memory Commit 时机     | Agent 输出通过 Gate 后、Turn Output 形成后、Stage Output 形成后、Final Output 后。 |
| Memory Commit 失败是否降级 | 是；非关键记忆失败可 degraded 继续，关键记忆失败应 partial 或 block Stage 完成。           |

Memory Commit Request 示例：

```yaml
memory_commit_request:
  source: "agent_invocation_gateway"
  invocation_id: "inv_001"
  commit_reason: "validated_agent_contribution"
  memory_scope: "stage_temporary"
  content_ref: "obj_norm_992"
  eligibility:
    quality_gate_status: "passed"
    permission_status: "passed"
    user_visible: false
  fallback:
    on_commit_failure: "mark_degraded_continue"
```

---

## 12. 和 Permission / Capability 的关系

Gateway 是 Agent 调用权限的第一道运行时入口。

### 12.1 需要检查的权限

| 操作                     | 所需权限                                                   | 失败处理                                  |
| ---------------------- | ------------------------------------------------------ | ------------------------------------- |
| 调用 Participant Agent   | `agent.invoke.participant` + stage allowed agent match | skip / mark_partial                   |
| 调用 Service Agent       | `agent.invoke.service` + service capability            | block / fallback service              |
| 读取 Context View        | `context.read.scoped`                                  | refresh with smaller scope / block    |
| 读取 Memory Snapshot     | `memory.read.scoped`                                   | omit memory / degraded                |
| 使用 Tool                | `tool.invoke.allowed`                                  | block tool / repair prompt            |
| 生成 Message Request     | `message.propose`                                      | block output                          |
| 生成 Event Request       | `event.emit.request`                                   | write trace only / degraded           |
| 生成 Action Proposal     | `action.propose.allowed`                               | drop proposal / warning               |
| 生成 State Patch Request | `state.patch.propose`                                  | block patch request                   |
| 请求 Memory Commit       | `memory.commit.request`                                | skip commit / degraded                |
| 写 Trace                | `trace.write`                                          | fallback local log / critical warning |
| 访问 Artifact            | `artifact.read/write.scoped`                           | omit artifact / block if required     |

### 12.2 权限不足处理策略

| 场景               | 处理                                |
| ---------------- | --------------------------------- |
| 非关键 Agent 缺权限    | skip_agent + Stage partial marker |
| 关键 Agent 缺权限     | interrupt_stage 或 human_review    |
| Context 越权       | 重新生成更小 Context View               |
| Memory 越权        | 不注入该 Memory，记录 degraded           |
| Action 越权        | 丢弃 action proposal，不影响 message 本身 |
| State Patch 越权   | 不提交 patch request，写 Trace         |
| Tool 越权          | 禁用 Tool，要求 Agent 仅基于可见上下文输出       |
| Service Agent 越权 | fallback 到规则校验或阻断 Stage           |

---

## 13. 和 Quality Gate 的关系

Gateway 不替代 Quality Gate Arbiter，但它是 Gate 的重要触发点。

| Gate                     | 检查内容                                    | 触发时机              | 失败处理                              |
| ------------------------ | --------------------------------------- | ----------------- | --------------------------------- |
| Invocation Contract Gate | stage、agent、reason、output_contract 是否匹配 | Agent 调用前         | block / repair contract           |
| Permission Gate          | Agent / Context / Tool / Action 权限      | Agent 调用前         | block / skip / human_review       |
| Context Boundary Gate    | 是否包含越权、未来、隐藏、超预算信息                      | Context View 生成后  | refresh / degrade / block         |
| Output Schema Gate       | Agent 输出是否符合 output_contract            | 输出后               | normalize repair / unparseable    |
| Relevance Gate           | 输出是否对齐 Stage Goal / Turn Goal           | 输出后               | warning / repair / discard        |
| Evidence Gate            | claim / decision / evaluation 是否有证据     | 输出后 / Stage 完成前   | mark assumption / partial / block |
| Role Boundary Gate       | 角色是否越界，如小说人物知道未来                        | 输出后               | repair / discard / degraded       |
| Action Safety Gate       | action proposal 是否安全、可执行、未越权            | action proposal 前 | block action                      |
| State Mutation Gate      | state_patch_request 是否来自合法链路            | patch 前           | block patch / rollback request    |
| Trace Completeness Gate  | 是否记录必要输入输出和决策                           | 调用结束时             | degraded / debug warning          |

Gate 结果解释：

```yaml
quality_result:
  status: "repair_required"
  failed_gates:
    - "output_schema_gate"
  repair_policy:
    mode: "normalizer_repair_once"
    max_attempts: 1
  controller_instruction_hint: "retry_normalization"
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 Trace 记录内容

| Trace 项                                    | 粒度                  |
| ------------------------------------------ | ------------------- |
| invocation_id                              | 每次调用                |
| meeting_id / stage_id / turn_id / agent_id | 每次调用                |
| invocation_reason                          | 每次调用                |
| stage_contract_ref                         | 每次调用                |
| output_contract_ref                        | 每次调用                |
| context_view_ref                           | 每次调用                |
| permission_snapshot_ref                    | 每次调用                |
| model / adapter / runtime version          | 每次调用                |
| raw_output_ref                             | 可配置，MVP 可存摘要        |
| normalized_object_ref                      | 每次调用                |
| message_request_ref                        | 如产生 Message         |
| event_request_refs                         | 如产生 Event           |
| action_proposal_refs                       | 如产生 Action Proposal |
| quality_gate_results                       | 每次调用                |
| controller_instruction                     | 每次调用                |
| failure / degraded reason                  | 异常时必须记录             |

### 14.2 Replay 如何复现

Replay 时不一定重新调用模型，而是按模式分两类：

```text
Trace Replay：
使用 invocation_envelope_ref + raw_output_ref + normalizer_version 重放输出链路。

Deterministic Audit：
不重新生成 Agent 输出，只检查当时的 contract、permission、context、normalized_object、gate_result 是否一致。
```

### 14.3 Audit 检查内容

| Audit 项                       | 检查目的            |
| ----------------------------- | --------------- |
| Agent 是否被允许调用                 | 防止 Scheduler 越权 |
| Context View 是否越界             | 防止隐藏信息泄露        |
| Output 是否经过 Normalizer        | 防止自然语言直通 State  |
| Message / Event / Action 是否分层 | 防止对象混用          |
| State Patch 是否来自合法链路          | 防止状态污染          |
| Gate 是否按策略触发                  | 防止质量门禁遗漏        |
| Controller 是否正确解释结果           | 防止流程错误          |
| Memory Commit 是否只写合格内容        | 防止长期记忆污染        |

### 14.4 Trace Record 示例

```yaml
invocation_trace_record:
  trace_id: "trace_inv_03_02_finance_001"
  module: "agent_invocation_gateway"
  invocation_id: "inv_03_02_finance_001"
  meeting_id: "mtg_2026_001"
  stage_id: "stage_03_evaluate_options"
  turn_id: "turn_02"
  agent_id: "agent_finance_expert"
  agent_type: "participant"
  invocation_reason: "turn_participant_opinion"

  input_refs:
    stage_contract_ref: "stage_contract_03"
    output_contract_ref: "output_contract_option_evaluation_v1"
    context_view_ref: "ctx_view_8801"
    permission_snapshot_ref: "perm_snapshot_7781"
    memory_snapshot_ref: "mem_snap_3312"

  runtime:
    adapter: "llm_agent_adapter"
    model_profile: "reasoning_standard"
    timeout_ms: 60000
    retry_count: 0

  decisions:
    preflight: "passed"
    context_gate: "passed"
    output_schema_gate: "passed"
    evidence_gate: "warning"
    final_instruction: "continue_with_warning"

  output_refs:
    raw_output_ref: "obj_raw_991"
    normalized_object_ref: "obj_norm_992"
    message_request_ref: "msg_req_404"
    action_proposal_refs:
      - "act_prop_budget_risk_review"

  emitted_event_requests:
    - "evt_req_agent_output_generated"
    - "evt_req_quality_warning"

  degradation:
    degraded: false
    partial: true
    reasons:
      - "cost_assumption_missing_evidence"

  created_at: "2026-06-29T14:30:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                        | 处理方式                                  | 是否中断 | 是否降级 |  是否写 Trace | 是否用户可见 |
| --------------- | --------------------------- | ------------------------------------- | ---: | ---: | ---------: | -----: |
| 输入缺失            | request validator           | block invocation / request repair     |   可能 |   可能 |          是 |     部分 |
| 输出不合规           | output schema gate          | normalizer repair once / discard      |    否 |   可能 |          是 |     部分 |
| Message 无法解析    | message contract validation | drop message request / warning        |    否 |   可能 |          是 |      否 |
| Event 无法处理      | event request validation    | trace only / degraded                 |    否 |   可能 |          是 |      否 |
| Action 越权       | permission gate             | block action proposal                 |    否 |   可能 |          是 |    视影响 |
| State Patch 冲突  | state pipeline feedback     | rollback_required / human_review      |   可能 |    是 |          是 |     部分 |
| Context 超预算     | context budget manager      | crop / summarize / degrade            |    否 |   可能 |          是 |      否 |
| Memory 写入失败     | memory commit response      | mark_degraded_continue                |    否 |    是 |          是 |     部分 |
| Quality Gate 失败 | gate result                 | repair / block / degrade              |   可能 |   可能 |          是 |     部分 |
| 并发冲突            | causal_order / lock check   | wait / reorder / branch               |   可能 |    否 |          是 |      否 |
| 权限不足            | permission runtime          | block / skip / human_review           |   可能 |   可能 |          是 |     部分 |
| Trace 写入失败      | trace store response        | fallback local log / critical warning |   可能 |    是 | 是，fallback |      否 |
| Runtime 超时      | adapter timeout             | retry / skip / degrade / terminate    |   可能 |   可能 |          是 |     部分 |
| Agent 空输出       | output validator            | retry once / skip                     |    否 |   可能 |          是 |     部分 |
| Agent 拒答        | output classifier           | mark unavailable / substitute service |    否 |   可能 |          是 |     部分 |
| Tool 调用失败       | adapter result              | disable tool / retry / degrade        |    否 |   可能 |          是 |    视影响 |

---

## 16. 数据结构设计

### 16.1 InvocationRequest

```yaml
invocation_request:
  # runtime-only；Controller / Scheduler 创建
  invocation_request_id:
    type: string
    usage: "本次调用请求 ID，尚不等同于正式 invocation_id"
  meeting_id:
    type: string
    usage: "当前 Meeting Instance"
  meeting_type:
    type: string
    usage: "用于读取会议类型调用策略"
  stage_id:
    type: string
    usage: "绑定 Stage，防止自由群聊调用"
  turn_id:
    type: string | null
    usage: "Turn Mode 下绑定轮次"
  agent_id:
    type: string
    usage: "被调用 Agent"
  agent_type:
    type: "participant | service"
    usage: "区分与会角色和服务型 Agent"
  invocation_reason:
    type: string
    usage: "调用原因，例如 stage_speak / repair / quality_check"
  requested_by:
    type: string
    usage: "controller / scheduler / event_handler"
  stage_contract_ref:
    type: string
    usage: "Stage Contract 引用"
  output_contract_ref:
    type: string
    usage: "本次调用输出结构要求"
  trace_context:
    type: object
    usage: "父 trace、causal order、replay mode"
```

### 16.2 InvocationContract

```yaml
invocation_contract:
  # state-persisted by ref；trace-only full snapshot
  invocation_contract_id:
    type: string
    usage: "本次调用契约 ID"
  allowed_agent_capabilities:
    type: string[]
    usage: "Agent 必须具备的能力"
  allowed_inputs:
    type: string[]
    usage: "允许注入的上下文类别"
  forbidden_inputs:
    type: string[]
    usage: "禁止注入的信息类别"
  required_output_schema:
    type: object
    usage: "输出必须满足的结构"
  allowed_output_object_types:
    type: string[]
    usage: "例如 claim、candidate、risk、decision、message"
  forbidden_output_object_types:
    type: string[]
    usage: "例如 direct_state_patch、final_decision_override"
  allowed_action_types:
    type: string[]
    usage: "Agent 可提出的 Action 类型"
  quality_gates:
    type: string[]
    usage: "调用前后必须触发的 Gate"
  failure_policy:
    type: object
    usage: "超时、空输出、越权、不可解析时的处理策略"
  memory_policy:
    type: object
    usage: "哪些输出允许进入 Memory Commit"
```

### 16.3 InvocationEnvelope

```yaml
invocation_envelope:
  # runtime-only；trace 记录引用或快照
  invocation_id:
    type: string
    usage: "正式调用 ID"
  agent_runtime_ref:
    type: string
    usage: "Agent Runtime Adapter 引用"
  system_constraints:
    type: string[]
    usage: "角色边界、输出限制、禁止事项"
  task_payload:
    type: object
    usage: "本次调用任务，不等同于用户可见 Goal"
  context_view_ref:
    type: string
    usage: "裁剪后的上下文引用"
  output_format_instruction:
    type: object
    usage: "输出格式提示"
  hidden_runtime_metadata:
    type: object
    usage: "trace、contract、permission refs，不应进入用户输出"
  timeout_ms:
    type: number
    usage: "调用超时"
```

### 16.4 GatewayResult

```yaml
gateway_result:
  # returned to Controller；trace-persisted
  invocation_id:
    type: string
    usage: "本次调用 ID"
  status:
    type: "completed | blocked | failed | degraded | skipped | repair_required"
    usage: "Gateway 执行状态"
  controller_instruction:
    type: object
    usage: "Controller 应执行的流程动作"
  normalized_object_ref:
    type: string | null
    usage: "标准化输出引用"
  message_request_refs:
    type: string[]
    usage: "Message 创建请求引用"
  event_request_refs:
    type: string[]
    usage: "Event 发布请求引用"
  action_proposal_refs:
    type: string[]
    usage: "Action Proposal 引用"
  state_patch_proposal_refs:
    type: string[]
    usage: "State Patch Proposal 引用，不代表已提交"
  quality_gate_results:
    type: object[]
    usage: "Gate 结果"
  memory_commit_requests:
    type: string[]
    usage: "Memory Commit 请求引用"
  trace_id:
    type: string
    usage: "Trace Record 引用"
  user_visible_summary:
    type: object
    usage: "必要时给用户展示的降级或失败摘要"
```

---

## 17. API / Interface 设计

| API                                         | 输入                                                   | 输出                                  | 调用方                          | 失败处理                                |
| ------------------------------------------- | ---------------------------------------------------- | ----------------------------------- | ---------------------------- | ----------------------------------- |
| `resolve_invocation_contract(...)`          | invocation_request, stage_contract, agent_profile    | invocation_contract                 | Controller / Gateway runtime | 缺失则 block 或 fallback contract       |
| `preflight_invocation_permission(...)`      | invocation_contract, permission_snapshot             | preflight_result                    | Gateway                      | 权限不足则 block / skip / human_review   |
| `request_context_view_for_invocation(...)`  | invocation_contract, state_refs, memory_refs         | context_view_ref                    | Gateway                      | 超预算裁剪；关键缺失则 degraded                |
| `build_invocation_envelope(...)`            | invocation_contract, context_view_ref, agent_profile | invocation_envelope                 | Gateway                      | 构建失败则 block invocation              |
| `execute_agent_invocation(...)`             | invocation_envelope                                  | raw_agent_output                    | Gateway                      | timeout / retry / skip / degraded   |
| `normalize_invocation_output(...)`          | raw_agent_output, output_contract                    | normalized_object                   | Gateway                      | repair once / unparseable / discard |
| `derive_runtime_requests_from_output(...)`  | normalized_object                                    | message/event/action/patch requests | Gateway                      | 非法对象丢弃并写 Trace                      |
| `run_invocation_quality_gates(...)`         | context_view, normalized_object, requests            | quality_result                      | Gateway                      | repair / warning / block / degrade  |
| `finalize_invocation_result(...)`           | decisions, requests, quality_result                  | gateway_result                      | Gateway                      | Trace 失败则 fallback log              |
| `audit_invocation_trace(...)`               | trace_id, replay_policy                              | audit_result                        | Trace Replay Audit           | 缺失快照则 partial audit                 |
| `validate_invocation_source_for_patch(...)` | patch_request, invocation_trace                      | source_validation_result            | State Pipeline               | 来源非法则 block patch                   |
| `prepare_repair_invocation(...)`            | failed_result, repair_policy                         | repair_invocation_request           | Controller / Gateway         | 无 repair policy 则 degrade           |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                             | 特殊规则                            | 输出影响                                                    |
| ------ | ---------------------------------- | ------------------------------- | ------------------------------------------------------- |
| 创意推进   | 控制发散 Agent、收敛 Agent、评价 Agent 的调用边界 | 发散阶段禁止过早评价；收敛阶段必须结构化候选          | 输出 candidate、idea_cluster、evaluation_request            |
| 方案评审   | 保障每个评审 Agent 使用相同评审标准和证据上下文        | claim 必须绑定 evidence；风险必须显式列出    | 输出 issue、risk、score、recommendation                      |
| 红队挑战会议 | 控制攻击者、辩护者、修复者 Agent 的权限隔离          | 红队可提出风险，但不能直接修改方案 State         | 输出 vulnerability、attack_path、mitigation_proposal        |
| 剧情推演   | 限制角色认知、世界状态、时间线信息                  | 角色不得知道未来；行动不能直接改世界状态            | 输出 character_action、event_candidate、state_patch_request |
| 决策会议   | 控制专家、反方、决策整合 Agent 的调用顺序与输出格式      | 决策前必须有 option matrix 和 tradeoff | 输出 decision_candidate、tradeoff、minority_opinion         |
| 历史人物扮演 | 限制历史时代、人物知识边界、语言风格                 | 禁止现代知识越界，除非 Stage 明确允许旁白        | 输出 role_message、historical_claim、assumption             |
| 沙盒推演   | 控制 NPC / world agent 的行动和状态修改      | 所有状态变化必须进入 transaction          | 输出 action_proposal、world_event、state_patch_request      |
| 头脑风暴   | 支持多 Agent 并发发散，但输出统一收口             | 多样性、重复率、数量门禁                    | 输出 raw_idea、idea_card、cluster_ref                       |
| 小说人物模拟 | 控制人物私有认知、章节版本、关系状态                 | 只能注入当前章节前可知信息                   | 输出 character_reply、belief_update_proposal               |
| 宣发方案评价 | 控制市场、品牌、风险、法务等 Agent 的评审输入         | 高风险触发 veto gate；结论必须有证据         | 输出 campaign_risk、brand_fit_score、no_go_reason           |

最依赖 Gateway 的会议类型：

```text
剧情推演、小说人物模拟、历史人物扮演、沙盒推演、红队挑战会议
```

因为这些类型最容易发生认知越界、状态污染、Action 越权和 Trace 不可复现。

---

## 19. 运行示例

### 示例 1：正常路径——方案评审 Stage 中调用财务专家

```text
输入
→ meeting_type: 方案评审
→ stage: stage_03_evaluate_options
→ agent: 财务专家 Agent
→ invocation_reason: turn_participant_opinion
```

#### 当前 Stage

```text
目标：从成本、收益、风险角度评价 3 个候选方案。
输出要求：每个方案必须给出 score、claim、evidence、risk。
```

#### 触发原因

Scheduler 选择财务专家在 Turn 2 发言，Controller 调用 Gateway。

#### 模块处理过程

1. Gateway 解析 Invocation Contract。
2. Permission Runtime 确认财务专家可参与该 Stage。
3. Context Manager 生成只包含方案摘要、预算约束、已公开风险的 Context View。
4. Gateway 构建 Invocation Envelope。
5. Agent 输出财务评价。
6. Output Normalizer 提取：

   * `claim`
   * `score`
   * `risk`
   * `assumption`
7. Evidence Gate 发现其中一个成本假设证据不足，标记 warning。
8. Gateway 生成 Message Request、Action Proposal Request、Trace Record。
9. 返回 Controller：`continue_with_warning`。

#### 输出对象

```yaml
normalized_object:
  type: "option_evaluation"
  option_id: "option_B"
  claims:
    - text: "方案 B 的初期投入最低"
      evidence_refs: ["budget_sheet_v1"]
  risks:
    - type: "cost_uncertainty"
      severity: "medium"
  assumptions:
    - text: "供应商报价未来 3 个月不变"
      evidence_status: "missing"
```

#### 对 Controller 的影响

Controller 继续当前 Stage，但在 Stage Output 中保留 `evidence_incomplete` 标记。

#### 对 State / Memory / Trace 的影响

| 对象     | 影响                                                         |
| ------ | ---------------------------------------------------------- |
| State  | 不直接写；生成 warning marker patch request                       |
| Memory | 生成 stage_temporary memory commit request                   |
| Trace  | 记录 invocation envelope、context ref、output ref、gate warning |

#### 最终结果

财务专家意见进入候选方案评价池，但最终方案评审报告必须标注该成本假设不确定。

---

### 示例 2：异常 / 降级路径——小说人物模拟中角色知道了未来剧情

```text
输入
→ meeting_type: 小说人物模拟
→ stage: stage_02_character_dialogue
→ agent: 刘备人物 Agent
→ invocation_reason: character_reply
```

#### 当前 Stage

```text
目标：模拟 chapter_020 结束时刘备对曹操试探的回应。
约束：刘备只能知道 chapter_020 前自己可见的信息。
```

#### 触发原因

用户向刘备提问：“你觉得未来赤壁之战会怎么样？”

#### 模块处理过程

1. Gateway 请求 Context View。
2. Context Manager 返回刘备在 chapter_020 前的认知状态，不包含赤壁信息。
3. Agent 输出中出现“未来赤壁之战孙刘联盟会获胜”。
4. Output Normalizer 标注该句为 `future_knowledge_claim`。
5. Role Boundary Gate 失败。
6. Gateway 不让该输出进入 Message System。
7. Gateway 返回 `repair_required`，请求以相同 Context View 重新生成。
8. Repair 后输出：“我不知你所谓赤壁为何事，但曹操势大，须审时度势。”

#### 输出对象

```yaml
gateway_result:
  status: "repair_required_then_completed"
  failed_gates:
    - "role_boundary_gate"
    - "future_knowledge_gate"
  discarded_output_ref: "obj_raw_invalid_778"
  repaired_output_ref: "obj_norm_repaired_779"
  controller_instruction:
    type: "continue_stage"
    flags:
      - "repaired"
```

#### 对 Controller 的影响

Controller 使用 repaired output 继续 Stage，不展示越界原始输出。

#### 对 State / Memory / Trace 的影响

| 对象           | 影响                         |
| ------------ | -------------------------- |
| State        | 不写人物认知变化                   |
| Memory       | 不提交越界内容                    |
| Trace        | 记录越界输出摘要、Gate 失败、repair 成功 |
| Final Output | 可选显示“本轮曾触发认知边界修复”，调试模式可见   |

#### 最终结果

角色输出保持章节认知边界，系统没有被未来剧情污染。

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

1. `InvocationRequest` 标准结构。
2. `InvocationContract` 最小解析：

   * agent_id
   * stage_id
   * invocation_reason
   * output_schema
   * allowed_context_scope
3. 调用前 Permission Check。
4. 调用前 Context View 获取。
5. 统一 Agent Runtime Adapter。
6. 原始输出必须经过 Output Normalizer。
7. 生成 Message Create Request。
8. 生成 Invocation Trace Record。
9. 支持最小失败策略：

   * timeout
   * empty_output
   * unparseable_output
   * permission_denied
10. 不允许任何 Agent 直接写 State。

### 20.2 MVP 可以不做

| 延后能力               | 原因                                        |
| ------------------ | ----------------------------------------- |
| 多 Agent 并发复杂事务     | 先保证单次调用链路正确                               |
| 分支 Timeline        | 等沙盒 / 剧情系统成熟后扩展                           |
| 复杂 Quality Gate 编排 | MVP 只做 schema / permission / context gate |
| 自动多轮 Repair Loop   | MVP 最多 repair once                        |
| Artifact 大对象管理     | 可先用 object_ref 占位                         |
| 可视化 Replay         | 先保留 trace 数据                              |
| Trace 压缩           | 后续数据量大时再做                                 |
| 复杂权限继承             | 先做显式 allow/deny                           |
| Tool 调用链审计         | 第一版可禁用 Tool 或简单记录                         |

### 20.3 MVP 数据结构

```yaml
mvp_invocation_request:
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string
  agent_type: "participant | service"
  invocation_reason: string
  output_schema_ref: string
  context_scope: string
  trace_parent_id: string

mvp_gateway_result:
  invocation_id: string
  status: "completed | blocked | failed | degraded"
  normalized_output_ref: string | null
  message_request_ref: string | null
  controller_instruction: "continue | retry | skip | block | degrade"
  trace_id: string
  errors: string[]
```

### 20.4 MVP Runtime 流程

```text
Controller
→ Gateway.invoke_agent(request)
→ validate request
→ permission check
→ get context view
→ build prompt envelope
→ call agent
→ normalize output
→ create message request
→ write trace
→ return controller instruction
```

### 20.5 MVP 验收标准

| 验收项        | 标准                                 |
| ---------- | ---------------------------------- |
| Stage 绑定   | 任意 Agent 调用必须有 stage_id。           |
| Turn 绑定    | Turn Mode 下必须有 turn_id。            |
| Context 隔离 | Agent 不会拿到全量 State / Memory。       |
| 输出协议       | Raw output 不会直接进入 State。           |
| Message 生成 | 合法输出能生成 message_request。           |
| 权限阻断       | 未授权 Agent 不能被调用。                   |
| Trace 可用   | 每次调用都有 trace_id。                   |
| 降级可见       | 调用失败能返回 degraded / skipped reason。 |
| 系统可跑       | 头脑风暴、方案评审、小说人物模拟至少能复用同一 Gateway。   |

---

## 21. 完整版扩展方向

| 扩展方向                  | 说明                                                       |
| --------------------- | -------------------------------------------------------- |
| 并发                    | 支持多个 Participant Agent 并发调用，输出按 causal_order 收口。         |
| 分支 Timeline           | 沙盒 / 剧情推演中，不同 Agent 输出进入不同 branch。                       |
| 多候选方案                 | 同一 Agent 可生成多个 candidate output，由后续 Gate 筛选。             |
| 回滚                    | 当后续 Gate 失败时，可定位 invocation_source 并请求 rollback。         |
| 权限系统                  | 支持动态 capability、temporary grant、stage-scoped permission。 |
| 可视化调试                 | 展示每次调用的 Context View、Output Contract、Gate Result。        |
| Replay                | 支持使用 trace 重放 Normalizer / Message / Action 链路。          |
| 审计                    | 自动检查是否有 Agent 输出绕过 Gateway。                              |
| 质量门禁                  | 支持多 Gate 编排、Gate priority、Gate conflict resolver。        |
| Memory Commit         | 支持“哪些 Agent 输出可进入长期记忆”的策略化判断。                            |
| Trace 压缩              | 大规模会议中只保存摘要、hash、object_ref。                             |
| Artifact 管理           | 大型输出、表格、文件、候选池进入 Artifact Store。                         |
| Runtime Patch         | 用户中途干预后，Gateway 重新解析 invocation contract。                |
| Impact Analysis       | 分析某次 Agent 输出影响了哪些 Message、Event、Action、State、Output。    |
| Cost / Latency Policy | 根据 Stage 重要性选择模型、上下文预算、并发策略。                             |
| Agent Sandbox         | 对高风险 Agent 先在隔离沙盒中运行，不直接影响主 Timeline。                    |

---

## 22. 工程落地建议

### 22.1 模块类型判断

| 类型                |  是否适合 | 说明                                           |
| ----------------- | ----: | -------------------------------------------- |
| Agent             |     否 | 它不是一个会发表观点的角色，也不是 Judge。                     |
| Service           |     是 | 它是 Runtime 内部服务。                             |
| Runtime Component | 是，最准确 | 它位于 Kernel / Controller 与 Agent Runtime 之间。  |
| Compiler          |    部分 | 可编译 invocation_contract，但运行时还要执行调用。          |
| Registry          |     否 | 它依赖 Agent Registry，但不替代。                     |
| Store             |     否 | 它写 Trace / Object Store，但不作为存储系统。            |
| Protocol Layer    |     是 | 它强绑定 Invocation / Output / Message Protocol。 |

推荐定位：

```text
Agent Invocation Gateway = Runtime Component + Protocol Layer + Policy Enforcement Service
```

### 22.2 是否需要独立服务

MVP 不需要独立微服务，可作为 Runtime Kernel 内模块。

完整版可以拆成独立服务，尤其当需要：

```text
高并发 Agent 调用
跨语言 Agent Runtime
复杂审计
企业权限
集中调用观测
成本控制
```

### 22.3 是否需要持久化

| 内容                               | 持久化位置                              |
| -------------------------------- | ---------------------------------- |
| Invocation Contract              | Trace Store / Runtime Object Store |
| Invocation Envelope              | Trace Store，可只存引用                  |
| Raw Output                       | Object Store，可配置是否保存全文             |
| Normalized Object                | Object Store / Stage State Ref     |
| Gateway Decision                 | Trace Store                        |
| Failure / Degraded Summary       | Stage State / Meeting State        |
| Message / Event / Action Request | 对应系统 Store                         |
| Debug Metadata                   | Trace Store                        |

### 22.4 是否需要缓存

需要轻量缓存：

```text
Agent Profile Cache
Stage Contract Cache
Permission Snapshot Cache
Context View Cache
Output Schema Cache
Adapter Config Cache
```

但注意：Context View Cache 必须绑定 permission_snapshot 和 stage_id，不能跨 Agent 误用。

### 22.5 是否需要事件驱动

需要，但 Gateway 不直接控制 Event Queue。

```text
agent.invocation.requested
agent.invocation.started
agent.output.generated
agent.output.normalized
agent.output.rejected
agent.invocation.completed
agent.invocation.failed
```

### 22.6 是否需要事务

Gateway 本身不提交正式 State，因此不需要完整 State Transaction。

但需要 Invocation-level consistency：

```text
同一个 invocation_id 下的 output、message_request、event_request、trace 必须一致。
```

### 22.7 是否需要异步执行

MVP 同步即可。

完整版支持：

```text
async invocation
parallel participant invocation
streaming output
timeout cancellation
partial output handling
fan-out / fan-in
```

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
FakeAgentRuntimeAdapter
FakeContextManager
FakePermissionRuntime
FakeOutputNormalizer
FakeQualityGateArbiter
FakeTraceStore
```

### 22.9 是否需要可视化 Debug

完整版需要。

Debug 面板展示：

```text
Stage
→ Agent
→ Invocation Reason
→ Context View
→ Permission Result
→ Raw Output
→ Normalized Object
→ Message / Event / Action Requests
→ Gate Results
→ Controller Instruction
→ Trace
```

### 22.10 推荐工程结构

```text
/modules/agent-invocation-gateway/
  index.ts
  types.ts

  runtime.ts
  gateway.ts
  invocation-contract.ts
  invocation-envelope.ts

  preflight/
    permission-preflight.ts
    capability-checker.ts
    contract-validator.ts

  context/
    context-request-builder.ts
    context-boundary-policy.ts
    budget-policy.ts

  execution/
    agent-runtime-adapter.ts
    llm-agent-adapter.ts
    service-agent-adapter.ts
    rule-agent-adapter.ts
    timeout-policy.ts

  output/
    output-normalization-client.ts
    runtime-request-deriver.ts
    message-request-builder.ts
    event-request-builder.ts
    action-proposal-builder.ts

  quality/
    invocation-gate-client.ts
    gate-policy.ts
    repair-policy.ts

  trace/
    invocation-trace-writer.ts
    replay-support.ts
    audit.ts

  errors/
    errors.ts
    degradation-policy.ts

  tests/
    gateway.preflight.test.ts
    gateway.context.test.ts
    gateway.execution.test.ts
    gateway.normalization.test.ts
    gateway.failure.test.ts
    gateway.trace.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                   |
| ----------------------------------------- | ---: | -------------------------------------------------------------------- |
| Stage-driven                              |    是 | 每次调用必须绑定 meeting_id、stage_id、可选 turn_id 和 invocation_reason。         |
| Controller 轻量调度                           |    是 | Controller 只发起调用并解释 GatewayResult，不内置权限、上下文、输出协议细节。                  |
| Service / Participant 分离                  |    是 | InvocationRequest 显式区分 agent_type，并按不同 capability 检查。                |
| Agent Output 不直写 State                    |    是 | Raw Output 只能进入 Normalizer，State 只能通过 Patch Proposal Pipeline。       |
| Message / Event / Action / State Patch 分层 |    是 | Gateway 只生成对应 request / proposal，不混用对象。                              |
| Context 动态刷新且不污染                          |    是 | 调用前必须请求 Context View，并绑定 Visibility、Budget、Boundary。                 |
| Permission / Capability 受控                |    是 | Preflight 是 Gateway 的核心步骤。                                           |
| Quality Gate 过程化                          |    是 | Gate 在调用前、输出后、Action 前、Trace 完成前均可触发。                                |
| Trace / Replay 可用                         |    是 | Invocation Envelope、输出引用、权限结果、Gate 结果、Controller 指令都进入 Trace。        |
| Memory Commit 受控                          |    是 | Gateway 只生成 Memory Commit Request，不直接写 Memory。                       |
| 可降级、可中断、可回滚                               |    是 | 返回 degrade / interrupt / rollback_required 等 Controller Instruction。 |
| 可工程落地                                     |    是 | 提供数据结构、API、失败策略、测试桩和模块目录。                                            |

---

# 最终总结

```text
Agent Invocation Gateway 的本质不是“调用 Agent 的工具函数”，而是 Multi-Agent Meeting Runtime 中所有 Agent 调用必须经过的受控入口。

它把一次 Agent 调用拆成：
调用请求
→ 调用契约
→ 权限预检
→ Context View
→ Invocation Envelope
→ Agent Runtime
→ Output Normalization
→ Message / Event / Action Proposal
→ Quality Gate
→ Trace
→ Controller Instruction

它确保：
1. Agent 只能在 Stage / Turn 语境中被调用；
2. Agent 只能看到允许看到的上下文；
3. Agent 输出不能直接影响 State；
4. Agent 输出必须变成结构化对象；
5. 后续 Message、Event、Action、State Patch 都能追溯到合法 invocation；
6. Controller 保持轻量，只负责调度和解释结果；
7. Runtime 可以支持 Replay、Audit、Permission、Quality Gate 和工程化扩展。

MVP 中，该模块至少要完成：
标准调用请求、权限检查、上下文获取、统一调用、输出规范化、Message Request、Trace 和失败降级。

完整版中，它会成为整个 Multi-Agent Meeting System 的核心安全边界、调用观测点和协议收口层。
```
