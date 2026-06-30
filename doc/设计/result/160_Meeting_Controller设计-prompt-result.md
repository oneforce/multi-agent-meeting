# 160_Meeting Controller 设计 模块设计文档

## 1. 模块一句话定义

**Meeting Controller 是 Multi-Agent Meeting Runtime 的轻量级调度中枢，负责按照 Meeting Type / Stage Template / Runtime Manifest 推进 Stage-driven 执行流程，并在每个关键节点调用协议、上下文、权限、质量、状态、记忆和审计模块，确保多 Agent 输出不会退化为自由群聊，而是进入可控、可追踪、可回放的 Runtime Pipeline。**

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Meeting Controller 的后果                                                  |
| ----------------------------- | -------------------------------------------------------------------------- |
| 流程控制问题                        | Stage 无法有序启动、推进、完成、跳转、降级或终止，系统会退化成多个 Agent 自由发言。                           |
| Agent 输出不可控问题                 | Participant Agent 的自然语言输出可能被直接当成结论、状态或后续指令。                                |
| State 污染问题                    | Agent 输出、Message 或 Action 可能绕过校验直接写入 Meeting State / Stage State / Memory。 |
| Message / Event / Action 混乱问题 | “发言”“事实发生”“操作意图”“状态修改”混在一起，无法审计、回放和调试。                                     |
| Context 污染问题                  | Agent 可能拿到不该看到的历史、其他角色私有信息、未来信息或越权证据。                                      |
| Trace / Replay 不可用问题          | Runtime 的每一步没有统一决策记录，无法解释为什么调用某个 Agent、为什么进入下一 Stage。                      |
| 质量门禁缺失问题                      | 质量检查只发生在最终输出，过程中的空洞发言、越权 Action、冲突 Patch 无法拦截。                             |
| 工程扩展困难问题                      | 新增 Meeting Type、Stage、Turn Policy、Quality Gate、Permission Rule 时需要改核心流程代码。 |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Meeting Controller 的解决方式                                                                |
| ---------------------- | --------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | Controller 不直接相信 Agent 输出，而是把输出送入 Normalizer、Message、Event、Action、State Patch Pipeline。 |
| Agent 自主性 vs 系统可控性     | Agent 可以生成内容，但是否继续、路由、转事件、转 Action、写 State，由 Runtime 决策。                                |
| 流程灵活性 vs 状态一致性         | Stage / Turn 可配置，但状态写入必须走 Transaction / Commit / Rollback。                              |
| 上下文充分性 vs 认知隔离         | 每次 Agent Invocation 前触发 Context Refresh，生成最小可用 Context View。                            |
| 并发执行 vs 事务安全           | Controller 可调度并发 Agent Invocation，但 State Patch Commit 必须串行或事务化。                        |
| 质量判断 vs Controller 轻量化 | Controller 只触发 Quality Gate，不内置复杂质量判断。                                                  |
| 扩展能力 vs 核心稳定性          | 新会议类型通过 Template / Policy / Contract 适配，不改 Controller 核心。                               |

---

## 3. 模块在系统中的位置

Meeting Controller 属于：

```text
Controller 层 + Runtime Orchestration 层
```

它不是 Service Agent，也不是 Participant Agent，而是 **Runtime Component**。

它位于：

```text
Runtime Kernel
  → Meeting Controller
      → Stage Runtime
      → Turn Runtime
      → Agent Invocation Gateway
      → Message / Event / Action / State Pipeline
      → Context / Memory / Quality / Trace / Permission
```

### 关系表

| 对象                               | 关系                                                                          |
| -------------------------------- | --------------------------------------------------------------------------- |
| Meeting Controller               | 本模块本体，是 Meeting Runtime 的调度中枢。                                              |
| Runtime Kernel                   | Runtime Kernel 创建、挂载、暂停、恢复、销毁 Controller 实例。                                |
| Stage Runtime                    | Controller 委托 Stage Runtime 执行具体 Stage 生命周期。                                |
| Turn Runtime                     | Controller 在 Turn Mode Stage 中调用 Turn Runtime 进行轮次执行。                       |
| Agent Invocation Gateway         | Controller 不直接调用 Agent，而是通过 Gateway 发起受控调用。                                 |
| Agent Output Normalizer          | Controller 在 Agent 输出后调用 Normalizer，将自然语言输出转成结构化对象。                         |
| Message System                   | Controller 接收、发布、路由 Message，但不直接把 Message 当 State。                          |
| Event Service                    | Controller 把 Runtime 事实和 Message 转换结果交给 Event Service 入队处理。                 |
| Action Pipeline                  | Controller 将 Event / Message 派生出的 Action Proposal 送入 Action Pipeline。       |
| State Management Agent           | Controller 不直接写 State，只请求 State Management Agent 或 State Pipeline 提交 Patch。 |
| Memory System                    | Controller 在 Stage / Turn / Meeting 节点触发 Memory Commit。                     |
| Context Manager                  | Controller 在 Agent 调用前请求 Context Refresh。                                   |
| Quality Gate Arbiter             | Controller 在关键节点触发 Gate，不内置复杂判断。                                            |
| Trace Replay Audit               | Controller 为每个关键决策写 Trace，并支持 Replay 时重放决策。                                 |
| Permission Runtime               | Controller 在调用 Agent、路由 Message、执行 Action、提交 Patch 前请求权限检查。                 |
| Artifact Store / Object Registry | Controller 只登记 Artifact 引用，不直接管理 Artifact 内容。                               |

---

## 4. 模块核心职责

| 职责                    | 说明                                                                        | 输入                                                      | 输出                                                   | 触发时机                      | 下游影响                                 |
| --------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------- | ------------------------- | ------------------------------------ |
| Meeting 生命周期调度        | 控制 Meeting 从 created → running → completed / degraded / terminated 的状态流转。 | meeting_id、manifest、state_snapshot                      | runtime_decision、event                               | Meeting 创建、启动、结束          | 影响 Meeting State、Trace、Final Output  |
| Stage 启动控制            | 根据 Manifest 与 Stage Template 判断当前 Stage 是否可启动。                            | stage_id、required_inputs、state_snapshot                 | controller_instruction:start_stage / block / degrade | 每个 Stage 前                | 影响 Stage Runtime                     |
| Stage 执行编排            | 决定当前 Stage 使用 Normal Mode 还是 Turn Mode，并调用对应 Runtime。                     | stage_config、stage_policy                               | stage_execution_plan                                 | Stage 启动时                 | 影响 Turn Runtime、Agent 调度             |
| Agent 调用调度            | 决定调用哪些 Agent、调用顺序、调用原因和可见上下文。                                             | participant_match_rule、invocation_reason、context_policy | invocation_dispatch                                  | Stage / Turn 内            | 影响 Agent Invocation Gateway          |
| Agent 输出接收与转交         | 接收 Agent Output，但不直接使用，转交 Normalizer / Protocol Layer。                    | latest_agent_output                                     | normalization_request                                | Agent 返回后                 | 影响 Message / Event / Action Pipeline |
| Message / Event 流程推进  | 将 Message 交给 Message System，将 Runtime 事实交给 Event Service。                 | message、event                                           | event_enqueue_request、routing_result                 | Message 生成后、Runtime 节点发生时 | 影响 Event Queue、Action Pipeline       |
| Action / Patch 提交流程调度 | 将 Action Proposal 送入权限、冲突、事务、状态提交链路。                                      | action_proposal、state_patch_proposal                    | commit_request、commit_result                         | Action 生成后                | 影响 State、Memory、Trace                |
| Context Refresh 触发    | 在每次 Agent 调用前生成最小可用 Context View。                                         | agent_id、stage_id、visibility_rule、budget                | context_refresh_request、context_view_ref             | Agent 调用前                 | 影响 Agent 输入                          |
| Quality Gate 触发       | 在 Stage、Turn、Agent Output、Action、Patch、Final Output 前触发质量门禁。              | gate_type、object_refs、state_snapshot                    | gate_result                                          | 关键节点                      | 可能 block、repair、degrade、terminate    |
| Stage 完成判断            | 根据 Stage Completion Criteria 与 Gate 结果判断是否进入下一 Stage。                     | stage_output_candidate、criteria、gate_result             | stage_transition_decision                            | Stage 末尾                  | 影响 Stage 跳转、Final Output             |
| Interrupt 处理          | 处理权限异常、人工介入、重大冲突、不可恢复错误。                                                  | interrupt_event、runtime_state                           | pause / terminate / human_review                     | 异常或外部中断                   | 影响 Runtime 状态                        |
| Trace 记录              | 为每个 Controller 决策记录输入、输出、原因、依赖和结果。                                        | decision_context                                        | trace_record                                         | 所有关键节点                    | 影响 Replay / Audit                    |

---

## 5. 模块不负责什么

| 不负责事项              | 应交给谁                                    | 原因                      |
| ------------------ | --------------------------------------- | ----------------------- |
| 不直接解析 Agent 自然语言输出 | Agent Output Normalizer                 | 避免 Controller 混入协议解析逻辑。 |
| 不直接写 State         | State Pipeline / State Management Agent | 避免状态污染，保证事务与回滚。         |
| 不直接做复杂质量判断         | Quality Gate Arbiter                    | 保持 Controller 轻量。       |
| 不直接生成最终内容          | Output Composer / Final Output Agent    | Controller 只控制输出时机和合规性。 |
| 不直接管理长期记忆内容        | Memory System                           | Memory Commit 需要独立策略。   |
| 不直接决定业务会议规则        | Meeting Type Template / Policy          | 不同会议类型应配置化适配。           |
| 不直接调用 LLM Agent    | Agent Invocation Gateway                | 统一处理模型、权限、上下文和超时。       |
| 不直接保存 Artifact 内容  | Artifact Store                          | Controller 只管理引用。       |
| 不直接实现权限模型          | Permission Runtime                      | 权限规则应独立可测试。             |
| 不直接实现 Replay 引擎    | Trace Replay Audit                      | Controller 只提供可回放决策记录。  |

### MVP 不做的事项

MVP 阶段不需要实现复杂并发、分支 Timeline、自动 Repair Loop、多候选 Runtime Path、可视化 Debug、完整审计查询系统，但必须预留接口。

---

## 6. 核心概念与数据对象

| 概念                        | 定义                                     | 作用                                          | 生命周期               | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ------------------------- | -------------------------------------- | ------------------------------------------- | ------------------ | --------- | ---------- | ---------- | ------ |
| Controller Instance       | 某个 Meeting 的 Controller 运行实例           | 管理单个 Meeting 生命周期                           | Meeting 生命周期内      | 是，保存引用与状态 | 否          | 是          | 否      |
| Runtime Manifest          | Meeting Type / Stage / Policy 编译后的运行清单 | Controller 的执行依据                            | Meeting 创建后到结束     | 是         | 否          | 是          | 部分可见   |
| Controller Instruction    | Controller 发给下游 Runtime 的指令            | 启动 Stage、调用 Agent、提交 Patch 等                | 单次决策               | 否         | 否          | 是          | 否      |
| Runtime Decision          | Controller 对当前 Runtime 状态的判断           | continue、pause、degrade、terminate、transition | 单次决策               | 部分入 State | 否          | 是          | 部分可见   |
| Stage Execution Plan      | 某个 Stage 的执行计划                         | 决定 Stage Mode、Agent 选择、Gate、输出规则            | Stage 生命周期         | 是         | 否          | 是          | 否      |
| Invocation Dispatch       | 一次 Agent 调用调度对象                        | 指定 agent_id、context_view_ref、reason、timeout | 单次 Agent 调用        | 否         | 否          | 是          | 否      |
| Controller Event          | Controller 发布的 Runtime 事实事件            | 让 Event Service 处理 Runtime 变化               | 事件生命周期             | 是，作为事件索引  | 否          | 是          | 否      |
| Stage Transition Decision | Stage 完成、跳转、降级或阻断决策                    | 控制 Stage 流程推进                               | Stage 边界           | 是         | 否          | 是          | 部分可见   |
| Interrupt Signal          | 中断信号                                   | 暂停、人工审核、终止 Runtime                          | 异常期间               | 是         | 否          | 是          | 可能可见   |
| Degraded Marker           | 降级标记                                   | 标记某阶段或输出存在不完整、不确定或低可信                       | 可跨 Stage           | 是         | 是，摘要进入     | 是          | 是      |
| Context Refresh Request   | 上下文刷新请求                                | 请求 Context Manager 生成 Context View          | Agent 调用前          | 否         | 否          | 是          | 否      |
| Quality Gate Request      | 质量门禁请求                                 | 请求 Arbiter 检查输出、Action、Patch 等              | Gate 生命周期          | 否         | 否          | 是          | 否      |
| State Commit Request      | 状态提交请求                                 | 请求 State Pipeline 提交 Patch                  | Patch 生命周期         | 否         | 否          | 是          | 否      |
| Memory Commit Request     | 记忆提交请求                                 | 请求 Memory System 提交 Stage / Turn 产物         | Stage / Meeting 边界 | 否         | 是          | 是          | 否      |
| Trace Context             | 当前决策链上下文                               | 支持 Replay / Audit                           | 全流程                | 否         | 否          | 是          | 否      |

---

## 7. 输入与输出设计

### 7.1 输入

Meeting Controller 接收的输入不是单一文本，而是一组 Runtime 对象引用。

| 输入                   | 说明                                                         |
| -------------------- | ---------------------------------------------------------- |
| meeting_id           | 当前 Meeting 实例 ID。                                          |
| meeting_type         | 当前 Meeting Type，如 brainstorm、decision、red_team。            |
| stage_id             | 当前 Stage ID。                                               |
| turn_id              | 当前 Turn ID，非 Turn Mode 可为空。                                |
| agent_id             | 当前或即将调用的 Agent ID。                                         |
| invocation_reason    | 调用 Agent 的原因，如 stage_required、repair、review、turn_response。 |
| current_state        | 当前 State Snapshot 引用，不建议传全量对象。                             |
| current_context_view | 当前 Agent 可见上下文引用。                                          |
| latest_agent_output  | 最近一次 Agent 原始输出。                                           |
| latest_message       | 最近生成或接收的 Message。                                          |
| latest_event         | 最近进入 Event Queue 的 Event。                                  |
| action_proposal      | 待处理 Action Proposal。                                       |
| state_patch_proposal | 待提交 State Patch Proposal。                                  |
| permission_snapshot  | 当前权限快照。                                                    |
| memory_snapshot      | 当前 Memory 摘要或引用。                                           |
| trace_context        | 当前 Trace 链路上下文。                                            |

### 7.2 输出

| 输出                      | 说明                                                             |
| ----------------------- | -------------------------------------------------------------- |
| controller_instruction  | 给 Stage Runtime、Turn Runtime、Gateway、Pipeline 的调度指令。           |
| runtime_decision        | continue、pause、skip、degrade、terminate、transition、human_review。 |
| normalized_object       | 通常由 Normalizer 返回，Controller 只接收引用。                            |
| message                 | Controller 可生成系统 Message，但不生成 Participant 内容。                  |
| event                   | Controller 可发布 Runtime Event，如 stage_started、agent_invoked。    |
| action_proposal         | Controller 一般不直接生成业务 Action，但可生成控制类 Action Proposal。           |
| state_patch_proposal    | Controller 不直接生成业务 Patch，可生成 Runtime Status Patch Proposal。    |
| context_refresh_request | 请求 Context Manager 刷新上下文。                                      |
| quality_gate_request    | 请求 Quality Gate Arbiter 检查某对象。                                 |
| memory_commit_request   | 请求 Memory System 提交阶段产物。                                       |
| trace_record            | Controller 决策记录。                                               |
| audit_result            | Replay / Debug 时返回审计结果。                                        |
| user_visible_summary    | 出现降级、终止、人工审核时给用户的可见摘要。                                         |

---

## 8. Runtime 执行流程

### Step 1：Controller Instance 初始化

| 项目               | 内容                                                                          |
| ---------------- | --------------------------------------------------------------------------- |
| 调用方              | Runtime Kernel                                                              |
| 输入               | meeting_id、meeting_type、Runtime Manifest、initial_state_ref                  |
| 处理               | 创建 Controller Instance，加载 Stage 列表、Policy、Permission Snapshot、Trace Context |
| 输出               | controller_initialized event、controller_runtime_record                      |
| 失败处理             | Manifest 缺失则 block meeting_start，写 Trace                                    |
| 是否生成 State Patch | 生成 Runtime Status Patch Proposal                                            |
| 是否影响 Stage       | 是，决定是否能进入第一个 Stage                                                          |

---

### Step 2：Stage 启动前检查

| 项目               | 内容                                                    |
| ---------------- | ----------------------------------------------------- |
| 调用方              | Controller 自身循环                                       |
| 输入               | stage_id、stage_template、current_state、required_inputs |
| 处理               | 检查 Stage 输入完整性、权限、前置依赖、上下文预算、Quality Gate 配置          |
| 输出               | start_stage / block_stage / degrade_stage             |
| 失败处理             | 输入缺失则 partial / degrade；关键输入缺失则 block 或 human_review  |
| 是否触发 Event       | stage_start_requested、stage_blocked                   |
| 是否生成 State Patch | 生成 Stage Status Patch Proposal                        |
| 是否影响 Stage       | 直接影响 Stage 是否启动                                       |

---

### Step 3：选择执行模式

| 项目               | 内容                                                 |
| ---------------- | -------------------------------------------------- |
| 调用方              | Controller                                         |
| 输入               | stage_execution_mode、turn_policy、speaking_strategy |
| 处理               | 判断 Normal Stage 或 Turn Mode Stage                  |
| 输出               | Stage Execution Plan                               |
| 失败处理             | 缺少策略则使用 Meeting Type 默认策略；仍缺失则 terminate           |
| 是否触发 Event       | stage_plan_compiled                                |
| 是否生成 State Patch | 可生成 Stage Plan Ref Patch                           |
| 是否影响 Stage       | 决定执行路径                                             |

---

### Step 4：Agent Invocation 调度

| 项目               | 内容                                                                 |
| ---------------- | ------------------------------------------------------------------ |
| 调用方              | Stage Runtime / Turn Runtime 请求 Controller 调度                      |
| 输入               | candidate_agents、participant_match_rule、service_agent_requirements |
| 处理               | 选择 Agent、调用 Context Manager、Permission Runtime、Invocation Gateway  |
| 输出               | Invocation Dispatch                                                |
| 失败处理             | Agent 不可用则 skip / degrade；关键 Service Agent 不可用则 block              |
| 是否触发 Event       | agent_invocation_scheduled、agent_invoked                           |
| 是否生成 State Patch | 不直接生成业务 Patch                                                      |
| 是否影响 Stage       | 是，决定 Stage 内部执行顺序                                                  |

---

### Step 5：Agent Output 后处理

| 项目               | 内容                                                            |
| ---------------- | ------------------------------------------------------------- |
| 调用方              | Agent Invocation Gateway                                      |
| 输入               | latest_agent_output、trace_context                             |
| 处理               | 送入 Output Normalizer，生成 Message / Structured Output Candidate |
| 输出               | normalization_request、message_ref                             |
| 失败处理             | 输出不可解析则触发 repair / degrade / skip                             |
| 是否触发 Event       | agent_output_received、message_created                         |
| 是否生成 State Patch | 否                                                             |
| 是否影响 Stage       | 影响后续 Message / Event / Action 流程                              |

---

### Step 6：Message → Event → Action Pipeline 调度

| 项目               | 内容                                                              |
| ---------------- | --------------------------------------------------------------- |
| 调用方              | Controller                                                      |
| 输入               | message_ref、routing_rule、visibility_rule                        |
| 处理               | 调用 Message System 路由；必要时调用 Message-to-Event；调用 Event Service 入队 |
| 输出               | event_ref、action_proposal_ref                                   |
| 失败处理             | Message 无法解析则不进入 Event；写 Trace；Stage 可降级                        |
| 是否触发 Event       | 是                                                               |
| 是否生成 State Patch | 通过 Action Pipeline 间接生成                                         |
| 是否影响 Stage       | 可能触发中断、状态更新或下一 Agent 调用                                         |

---

### Step 7：Action / State Patch Commit 调度

| 项目               | 内容                                                               |
| ---------------- | ---------------------------------------------------------------- |
| 调用方              | Event Service / Action Pipeline 返回结果后由 Controller 调度             |
| 输入               | action_proposal、state_patch_proposal                             |
| 处理               | 调用 Permission Check、Conflict Check、Transaction、Commit / Rollback |
| 输出               | commit_result、state_updated_event                                |
| 失败处理             | 越权 block；冲突 rollback；非关键失败 degrade                               |
| 是否触发 Event       | state_patch_committed、state_patch_rejected                       |
| 是否生成 State Patch | Controller 不生成业务 Patch，只提交请求                                     |
| 是否影响 Stage       | 是，State 更新后可能满足 Stage 完成条件                                       |

---

### Step 8：Stage 完成判断

| 项目               | 内容                                                           |
| ---------------- | ------------------------------------------------------------ |
| 调用方              | Controller                                                   |
| 输入               | stage_completion_criteria、stage_output_candidate、gate_result |
| 处理               | 调用 Quality Gate，判断 Stage 是否完成、继续、修复、降级或跳转                    |
| 输出               | Stage Transition Decision                                    |
| 失败处理             | Gate 失败可 repair / degrade / block / terminate                |
| 是否触发 Event       | stage_completed、stage_degraded、stage_failed                  |
| 是否生成 State Patch | Stage Status Patch Proposal                                  |
| 是否影响 Stage       | 决定下一 Stage 或 Meeting 结束                                      |

---

### Step 9：Memory Commit 与 Trace 固化

| 项目               | 内容                                                |
| ---------------- | ------------------------------------------------- |
| 调用方              | Controller                                        |
| 输入               | stage_output、turn_output、decision_refs、state_refs |
| 处理               | 调用 Memory System 写入阶段摘要、降级标记、证据索引；写 Trace         |
| 输出               | memory_commit_result、trace_record                 |
| 失败处理             | Memory 写入失败不一定中断，但必须 degraded 标记                  |
| 是否触发 Event       | memory_commit_requested、memory_commit_failed      |
| 是否生成 State Patch | Memory Commit Result Ref Patch                    |
| 是否影响 Stage       | 一般不阻断下一 Stage，除非该 Stage 依赖 Memory                 |

---

### 简化流程图

```text
Runtime Kernel
→ create Controller Instance
→ load Runtime Manifest
→ start Stage
→ validate Stage Preconditions
→ compile Stage Execution Plan
→ refresh Context View
→ dispatch Agent Invocation
→ receive Agent Output
→ normalize Agent Output
→ create / route Message
→ emit Event
→ derive Action Proposal
→ propose State Patch
→ permission / conflict / transaction
→ commit / rollback
→ quality gate
→ stage output / memory commit / trace
→ transition next Stage or finalize Meeting
```

---

## 9. 和 Controller 的协作方式

本模块本身就是 Meeting Controller，因此这里描述的是：

```text
Runtime Kernel / Stage Runtime / Service Modules
如何与 Meeting Controller 协作
```

### 9.1 Controller 什么时候被调用或触发

| 时机                   | 触发方                                       | Controller 行为                             |
| -------------------- | ----------------------------------------- | ----------------------------------------- |
| Meeting 创建时          | Runtime Kernel                            | 初始化 Controller Instance。                  |
| Runtime Manifest 编译后 | Manifest Compiler                         | 加载可执行计划。                                  |
| Stage 启动前            | Controller Loop                           | 检查输入、权限、依赖。                               |
| Agent 调用前            | Stage Runtime / Turn Runtime              | 请求 Context Refresh 与 Invocation Dispatch。 |
| Agent 输出后            | Invocation Gateway                        | 触发 Output Normalizer。                     |
| Message 生成后          | Message System                            | 判断路由、可见性、事件转换。                            |
| Event 进入队列后          | Event Service                             | 判断是否中断、继续、转 Action。                       |
| Action 生成后           | Action Pipeline                           | 请求权限和 Patch Pipeline。                     |
| State Patch 提交前      | State Pipeline                            | 确认事务提交策略。                                 |
| Stage 完成前            | Stage Runtime                             | 请求 Stage Completion Decision。             |
| Final Output 前       | Output Composer                           | 触发 Final Gate 与 Memory Commit。            |
| Interrupt 发生时        | Event Service / Permission / Quality Gate | pause、degrade、human_review 或 terminate。   |
| Replay / Debug 时     | Trace Replay Audit                        | 重放 Controller Decision。                   |

### 9.2 Controller 输入 YAML 示例

```yaml
controller_input:
  meeting_id: "meeting_2026_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_03_option_evaluation"
  turn_id: "turn_02"
  trigger:
    type: "agent_output_received"
    source: "agent_investor_view"
    reason: "turn_response"
  current_state_ref: "state_snapshot_0089"
  latest_agent_output_ref: "raw_output_456"
  permission_snapshot_ref: "permission_snapshot_022"
  memory_snapshot_ref: "memory_summary_014"
  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_stage_03"
  runtime_policy_refs:
    stage_policy: "policy_stage_decision_eval_v1"
    routing_policy: "routing_stage_scope_v1"
    quality_policy: "quality_eval_v1"
```

### 9.3 Controller 返回 YAML 示例

```yaml
controller_result:
  runtime_decision: "continue"
  controller_instruction:
    type: "normalize_agent_output"
    target_module: "agent_output_normalizer"
    input_ref: "raw_output_456"
    expected_output:
      - "message"
      - "claim_list"
      - "action_proposal_optional"
  emitted_events:
    - event_type: "agent_output_received"
      event_ref: "event_778"
  next_steps:
    - "normalize_output"
    - "route_message"
    - "quality_gate_agent_output"
  degraded: false
  trace_record_ref: "trace_record_9001"
```

### 9.4 Controller 如何解释结果

| 模块返回结果                | Controller 行为                              |
| --------------------- | ------------------------------------------ |
| allow                 | 继续当前流程。                                    |
| block                 | 阻断当前对象进入下一 Pipeline。                       |
| skip                  | 跳过当前 Agent / Message / Action，但 Stage 可继续。 |
| repair_required       | 调用 Repair Service Agent 或重新生成结构化对象。        |
| degraded              | 标记 Stage / Meeting 为 degraded，继续执行。        |
| human_review          | 暂停 Runtime，等待人工审核。                         |
| rollback              | 请求 State Transaction 回滚。                   |
| terminate             | 终止 Meeting，生成失败摘要。                         |
| transition_next_stage | 提交 Stage Output，进入下一 Stage。                |
| finalize              | 触发 Final Output。                           |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                 |
| ----------------------- | ------------------------------------------------------------------ |
| 是否读取 Message            | 是。Controller 读取 Message 引用和元数据，用于判断路由、可见性、事件转换时机。                  |
| 是否生成 Message            | 可以生成系统 Message，如 stage_started、repair_request，但不生成 Participant 内容。 |
| 是否修改 Message            | 不修改原 Message。需要变更时生成新的 Message Revision 或 Message Annotation。      |
| 是否决定 Message Routing    | Controller 选择 Routing Policy，但具体路由由 Message System 执行。             |
| 是否影响 Message Visibility | Controller 请求 Visibility Rule 评估，不直接写死可见性。                         |
| 是否影响 Message-to-Event   | 是。Controller 决定是否调用 Message-to-Event 转换，但不内置转换规则。                  |

Message 路径：

```text
Agent Output
→ Normalizer
→ Message
→ Message System
→ Routing / Visibility
→ Message-to-Event
→ Event Service
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                        |
| --------------------- | ------------------------------------------------------------------------- |
| 是否订阅 Event            | 是。Controller 订阅 runtime_event、quality_event、permission_event、state_event。 |
| 是否发布 Event            | 是。发布 stage_started、agent_invoked、stage_completed、runtime_interrupted 等。   |
| 是否阻断 Event            | Controller 不删除 Event，但可阻断 Event 进入 Action Pipeline。                       |
| 是否重排 Event            | 可根据 Event Priority / Interrupt Policy 调整处理顺序。                             |
| 是否触发 Interrupt        | 是。权限失败、质量 No-Go、State 冲突等会触发 Interrupt Signal。                            |
| 是否交给 Event Service 处理 | 是。Event 的存储、队列和派发由 Event Service 负责。                                      |

### 10.3 和 Action 的关系

| 问题                                    | 设计                                                                  |
| ------------------------------------- | ------------------------------------------------------------------- |
| 是否生成 Action                           | 一般不生成业务 Action；可生成控制类 Action Proposal，如 pause_stage、request_repair。 |
| 是否校验 Action                           | Controller 触发 Action Validation，不内置校验逻辑。                            |
| 是否将 Event 转为 Action                   | Controller 决定是否调用 Event-to-Action Adapter。                          |
| 是否判断 Action 是否越权                      | Controller 调用 Permission Runtime 判断。                                |
| 是否决定 Action 是否进入 State Patch Pipeline | 是。只有通过权限与质量检查的 Action 才进入 Patch Pipeline。                           |

### 10.4 和 State Patch 的关系

| 问题               | 设计                                                               |
| ---------------- | ---------------------------------------------------------------- |
| 是否生成 Patch       | Controller 可生成 Runtime Status Patch Proposal，但不生成业务 State Patch。 |
| 是否校验 Patch       | 调用 Patch Validator、Permission Runtime、Conflict Checker。          |
| 是否合并 Patch       | 不直接合并，由 State Transaction Manager 负责。                            |
| 是否回滚 Patch       | Controller 可请求 rollback，但回滚由 Transaction Manager 执行。             |
| 是否触发 Transaction | 是。所有 Patch Commit 前必须触发事务。                                       |
| 是否写入 State       | 不直接写入，只通过 State Pipeline。                                        |

可影响的 State：

| State 类型      | Controller 影响方式                                          |
| ------------- | -------------------------------------------------------- |
| Meeting State | 更新 runtime_status、current_stage_ref、degraded_marker_ref。 |
| Stage State   | 更新 stage_status、stage_output_ref、completion_result。      |
| Turn State    | 更新 turn_index、turn_output_ref、turn_status。               |
| Agent State   | 不直接改写，只能通过 Agent State Patch Proposal。                   |
| Context State | 保存 context_view_ref，不保存污染性上下文全文。                         |
| Memory State  | 保存 memory_commit_ref。                                    |
| Output State  | 保存 stage_output_ref、final_output_ref。                    |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                         |
| -------------------------- | ---------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，Controller 在每次 Agent Invocation 前触发。                     |
| 是否生成 Context View          | 不直接生成，由 Context Manager 生成。                                |
| 是否裁剪上下文                    | 不直接裁剪，但传入 Stage Goal、Visibility、Budget、Agent Role。         |
| 是否使用 Context Budget        | 是，Controller 传入预算限制和优先级。                                   |
| 是否依赖 Visibility Permission | 是，Context View 必须基于 Visibility Rule 与 Permission Snapshot。 |
| 是否防止信息越界                   | 是，通过 Context Manager / Permission Runtime 实现。              |
| 是否影响 Agent Invocation      | 是，没有合法 Context View，不允许调用 Agent。                           |

Context Refresh 流程：

```text
Controller
→ Context Refresh Request
→ Permission Snapshot
→ Visibility Rule
→ Context Budget Manager
→ Context View
→ Agent Invocation Gateway
```

### 11.2 Memory

| 记忆类型             | Controller 行为                              |
| ---------------- | ------------------------------------------ |
| Meeting Memory   | Stage 边界触发摘要写入。                            |
| Stage Memory     | Stage Output 通过 Memory Commit Pipeline 写入。 |
| Turn Memory      | Turn Mode 结束时可写入 Turn Output 摘要。           |
| Agent Memory     | Controller 不直接写，由 Memory System 根据规则更新。    |
| Long-term Memory | 仅最终结论、稳定事实、重要决策进入。                         |
| Temporary Memory | 中间候选、临时争议、过程摘要可进入短期记忆。                     |
| Trace-only 内容    | 原始输出、失败原因、权限判断、回滚原因默认只进 Trace，不进 Memory。   |

Memory Commit 时机：

```text
Turn End
Stage End
Final Output Before Commit
Interrupt / Terminate Summary
```

Memory Commit 失败处理：

| 情况                     | 处理                                    |
| ---------------------- | ------------------------------------- |
| 非关键记忆写入失败              | 标记 degraded，继续执行。                     |
| Stage 依赖记忆失败           | block next stage 或 human_review。      |
| Final Memory Commit 失败 | Final Output 可生成，但标记 memory_degraded。 |

---

## 12. 和 Permission / Capability 的关系

Meeting Controller 本身需要 Runtime 级权限，但不应绕过 Permission Runtime。

### 权限检查范围

| 检查对象                   | 说明                                            |
| ---------------------- | --------------------------------------------- |
| Agent Capability       | Agent 是否允许在当前 Stage 被调用。                      |
| Service Capability     | Service Agent 是否有解析、评估、写入、审计等能力。              |
| Runtime Capability     | 当前 Meeting Type 是否允许 Turn Mode、并发、回滚、人工审核等能力。 |
| Message Visibility     | Message 是否可被某 Agent 看到。                       |
| Action Permission      | Action 是否允许进入 Patch Pipeline。                 |
| State Patch Permission | Patch 是否允许修改目标 State Layer。                   |
| Artifact Access        | Agent 是否能读取 Artifact 引用。                      |

### 权限表

| 操作                       | 所需权限                                    | 失败处理                              |
| ------------------------ | --------------------------------------- | --------------------------------- |
| start_stage              | runtime.stage.start                     | block_stage，写 Trace               |
| invoke_participant_agent | agent.invoke + stage.agent.allowed      | skip / degrade                    |
| invoke_service_agent     | service.invoke + capability.required    | block 或 terminate                 |
| route_message            | message.route + visibility.check        | block routing / degrade           |
| convert_message_to_event | event.emit + protocol.convert           | skip event                        |
| propose_action           | action.propose                          | block action                      |
| submit_state_patch       | state.patch.submit + target_layer.write | rollback / block                  |
| commit_memory            | memory.commit                           | degrade                           |
| access_artifact          | artifact.read                           | remove artifact from Context View |
| finalize_output          | output.finalize                         | block final 或 human_review        |
| replay_runtime           | trace.replay                            | deny audit request                |

---

## 13. 和 Quality Gate 的关系

Meeting Controller 不负责质量判断本身，但负责在正确时机触发 Gate，并解释 Gate 结果。

### Gate 表

| Gate                    | 检查内容                           | 触发时机              | 失败处理                             |
| ----------------------- | ------------------------------ | ----------------- | -------------------------------- |
| Stage Precondition Gate | Stage 输入是否完整、依赖是否满足            | Stage 启动前         | block / degrade / human_review   |
| Context Gate            | Context 是否越权、超预算、污染            | Agent 调用前         | refresh again / block invocation |
| Agent Output Gate       | 输出是否为空洞、越权、不合规                 | Agent 输出后         | repair / skip / degrade          |
| Message Gate            | Message 是否符合协议、可路由             | Message 生成后       | drop / repair / trace-only       |
| Event Gate              | Event 是否可处理、是否重复、是否优先          | Event 入队前         | skip / reorder / interrupt       |
| Action Gate             | Action 是否合法、是否越权               | Action Proposal 后 | block / human_review             |
| Patch Gate              | Patch 是否冲突、是否可事务提交             | Commit 前          | rollback / block                 |
| Stage Output Gate       | Stage Output 是否满足结构与完成条件       | Stage 完成前         | repair / continue / degrade      |
| Final Output Gate       | Final Output 是否覆盖目标、证据、风险、降级标记 | Final 输出前         | block / repair / degraded final  |
| Replay Audit Gate       | Replay 是否与 Trace 一致            | Debug / Audit 时   | audit_failed                     |

Gate 结果解释：

| Gate Result           | Controller 行为              |
| --------------------- | -------------------------- |
| pass                  | 继续流程。                      |
| warn                  | 写入 warning，继续。             |
| repairable_fail       | 触发 Repair Loop。            |
| degraded_pass         | 标记 degraded，继续。            |
| no_go                 | 阻断当前 Stage 或 Final Output。 |
| human_review_required | 暂停 Runtime。                |
| fatal                 | terminate Meeting。         |

---

## 14. 和 Trace / Replay / Audit 的关系

### Trace 记录内容

| Trace 内容            | 说明                                                |
| ------------------- | ------------------------------------------------- |
| Controller Decision | 每次调度决策。                                           |
| Input Snapshot Ref  | 决策时读取的 State / Memory / Context 引用。               |
| Output Ref          | 生成的 Instruction、Event、Patch、Gate Result 引用。       |
| Policy Ref          | 当前使用的 Stage Policy、Routing Policy、Quality Policy。 |
| Permission Result   | 权限判断结果。                                           |
| Quality Gate Result | Gate 检查结果。                                        |
| Failure Reason      | 失败、降级、中断原因。                                       |
| Rollback Ref        | 回滚事务引用。                                           |
| Timing              | 开始、结束、耗时、超时情况。                                    |

### Replay 复现方式

Replay 时，Controller 不重新“自由判断”，而是按照 Trace 中记录的：

```text
input_ref
policy_ref
decision_ref
output_ref
state_patch_ref
gate_result_ref
```

重放 Runtime 路径。

### Audit 检查内容

| Audit 项         | 检查内容                                  |
| --------------- | ------------------------------------- |
| 决策一致性           | Controller 当时的输入是否足以支持该决策。            |
| 权限一致性           | 是否存在越权调用、越权路由、越权 Patch。               |
| State 一致性       | Patch 是否经过事务提交。                       |
| Context 合规性     | Agent 是否看到不该看到的信息。                    |
| Quality Gate 覆盖 | 关键节点是否触发 Gate。                        |
| Memory 合规性      | 是否把 Trace-only 信息写入 Memory。           |
| Output 可解释性     | Final Output 是否可追溯到 Stage Output 与证据。 |

### Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_abc"
  span_id: "span_controller_042"
  parent_span_id: "span_stage_03"
  module: "meeting_controller"
  meeting_id: "meeting_2026_001"
  stage_id: "stage_03_option_evaluation"
  turn_id: "turn_02"
  trigger:
    type: "agent_output_received"
    ref: "raw_output_456"
  input_refs:
    state_snapshot: "state_snapshot_0089"
    permission_snapshot: "permission_snapshot_022"
    memory_snapshot: "memory_summary_014"
  policy_refs:
    stage_policy: "policy_stage_decision_eval_v1"
    routing_policy: "routing_stage_scope_v1"
    quality_policy: "quality_eval_v1"
  decision:
    type: "continue"
    reason_code: "agent_output_requires_normalization"
    explanation: "Agent output cannot directly enter State or Stage Output."
  output_refs:
    controller_instruction: "instruction_778"
    emitted_event: "event_778"
  permission_result_ref: "perm_result_009"
  quality_gate_result_ref: null
  degraded: false
  created_at: "2026-06-29T14:00:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                    | 处理方式                                 | 是否中断  | 是否降级 | 是否写 Trace | 是否用户可见 |
| --------------- | ----------------------- | ------------------------------------ | ----- | ---- | --------- | ------ |
| 输入缺失            | Stage Precondition Gate | partial / block / human_review       | 视关键性  | 是    | 是         | 是      |
| 输出不合规           | Agent Output Gate       | repair / skip / degrade              | 通常否   | 是    | 是         | 部分     |
| Message 无法解析    | Message Gate            | drop message，保留 Trace                | 否     | 可选   | 是         | 否      |
| Event 无法处理      | Event Service 返回 failed | skip / retry by policy / interrupt   | 视事件等级 | 是    | 是         | 部分     |
| Action 越权       | Permission Runtime      | block action，必要时 human_review        | 可能    | 是    | 是         | 可能     |
| State Patch 冲突  | Conflict Checker        | rollback / merge request / block     | 可能    | 是    | 是         | 部分     |
| Context 超预算     | Context Budget Manager  | 裁剪、摘要化、降级 Context                    | 否     | 可选   | 是         | 否      |
| Memory 写入失败     | Memory Commit Result    | 标记 memory_degraded                   | 否     | 是    | 是         | 可能     |
| Quality Gate 失败 | Gate Result             | repair / degrade / no-go / terminate | 可能    | 是    | 是         | 是      |
| 并发冲突            | Transaction Manager     | 乐观锁失败，rollback                       | 可能    | 是    | 是         | 否      |
| 权限不足            | Permission Runtime      | block / skip / human_review          | 可能    | 是    | 是         | 可能     |
| Trace 写入失败      | Trace Writer            | 降级为 local fallback log；严重时 terminate | 可能    | 是    | 是，若可写     | 否      |
| Runtime 超时      | Runtime Kernel Watchdog | terminate 或 degraded finalize        | 是     | 是    | 是         | 是      |

---

## 16. 数据结构设计

### 16.1 Controller Runtime Record

```yaml
controller_runtime_record:
  # trace-only + state-persisted reference
  controller_id:
    type: string
    usage: "Controller 实例 ID。"
  meeting_id:
    type: string
    usage: "绑定的 Meeting 实例。"
  meeting_type:
    type: string
    usage: "用于加载 Meeting Type Template。"
  runtime_status:
    type: enum
    values: ["initialized", "running", "paused", "degraded", "terminated", "completed"]
    usage: "Controller 当前运行状态。"
  current_stage_id:
    type: string
    usage: "当前正在执行的 Stage。"
  current_turn_id:
    type: string | null
    usage: "当前 Turn，非 Turn Mode 为空。"
  manifest_ref:
    type: string
    usage: "Runtime Manifest 引用。"
  state_snapshot_ref:
    type: string
    usage: "最近一次 State Snapshot 引用。"
  trace_context_ref:
    type: string
    usage: "Trace 链路上下文。"
  degraded_markers:
    type: list
    usage: "当前已发生的降级标记引用。"
```

### 16.2 Controller Instruction

```yaml
controller_instruction:
  # runtime-only + trace-only
  instruction_id:
    type: string
    usage: "单次调度指令 ID。"
  meeting_id:
    type: string
    usage: "所属 Meeting。"
  stage_id:
    type: string
    usage: "所属 Stage。"
  target_module:
    type: enum
    values:
      - "stage_runtime"
      - "turn_runtime"
      - "agent_invocation_gateway"
      - "agent_output_normalizer"
      - "message_system"
      - "event_service"
      - "action_pipeline"
      - "state_pipeline"
      - "memory_system"
      - "quality_gate_arbiter"
      - "trace_audit"
  instruction_type:
    type: string
    usage: "具体指令类型，例如 start_stage、invoke_agent、commit_patch。"
  input_refs:
    type: list
    usage: "该指令依赖的对象引用。"
  expected_outputs:
    type: list
    usage: "期望下游返回的对象类型。"
  failure_policy:
    type: object
    usage: "下游失败时 Controller 如何处理。"
  trace_id:
    type: string
    usage: "用于追踪该指令。"
```

### 16.3 Runtime Decision

```yaml
runtime_decision:
  # state-persisted when lifecycle-related; trace-only otherwise
  decision_id:
    type: string
    usage: "Controller 决策 ID。"
  decision_type:
    type: enum
    values:
      - "continue"
      - "pause"
      - "skip"
      - "block"
      - "repair"
      - "degrade"
      - "rollback"
      - "transition_stage"
      - "finalize"
      - "terminate"
      - "human_review"
  reason_code:
    type: string
    usage: "机器可读原因。"
  explanation:
    type: string
    usage: "人类可读解释，用于审计。"
  affected_refs:
    type: list
    usage: "受影响的 Message / Event / Action / Patch / Stage 引用。"
  next_instruction_refs:
    type: list
    usage: "后续要执行的 Controller Instruction。"
  degraded_marker_ref:
    type: string | null
    usage: "如果产生降级，记录降级标记。"
  trace_record_ref:
    type: string
    usage: "对应 Trace。"
```

### 16.4 Stage Execution Plan

```yaml
stage_execution_plan:
  # state-persisted + trace
  plan_id:
    type: string
    usage: "Stage 执行计划 ID。"
  meeting_id:
    type: string
    usage: "所属 Meeting。"
  stage_id:
    type: string
    usage: "目标 Stage。"
  execution_mode:
    type: enum
    values: ["normal", "turn_mode"]
    usage: "Stage 执行模式。"
  speaking_strategy_ref:
    type: string
    usage: "发言策略引用。"
  participant_match_rule_ref:
    type: string
    usage: "Participant Agent 匹配规则。"
  service_agent_requirements:
    type: list
    usage: "本 Stage 必须调用的 Service Agent 能力。"
  context_policy_ref:
    type: string
    usage: "Context View 生成策略。"
  completion_criteria_ref:
    type: string
    usage: "Stage 完成条件。"
  quality_gate_refs:
    type: list
    usage: "该 Stage 需要触发的 Gate。"
  output_contract_ref:
    type: string
    usage: "Stage Output 结构约束。"
```

### 16.5 Invocation Dispatch

```yaml
invocation_dispatch:
  # runtime-only + trace-only
  dispatch_id:
    type: string
    usage: "Agent 调用调度 ID。"
  agent_id:
    type: string
    usage: "被调用 Agent。"
  agent_type:
    type: enum
    values: ["participant", "service"]
    usage: "Agent 类型。"
  invocation_reason:
    type: string
    usage: "调用原因。"
  context_view_ref:
    type: string
    usage: "本次调用可见上下文。"
  permission_snapshot_ref:
    type: string
    usage: "权限快照。"
  expected_output_protocol_ref:
    type: string
    usage: "期望输出协议。"
  timeout_ms:
    type: number
    usage: "调用超时限制。"
  trace_id:
    type: string
    usage: "追踪 ID。"
```

---

## 17. API / Interface 设计

| API                                    | 输入                                              | 输出                        | 调用方                          | 失败处理                             |
| -------------------------------------- | ----------------------------------------------- | ------------------------- | ---------------------------- | -------------------------------- |
| `initialize_controller_runtime(...)`   | meeting_id、manifest_ref、initial_state_ref       | Controller Runtime Record | Runtime Kernel               | Manifest 缺失则 block start         |
| `evaluate_stage_preconditions(...)`    | stage_id、state_ref、required_inputs              | Runtime Decision          | Controller Loop              | block / degrade / human_review   |
| `compile_stage_execution_plan(...)`    | stage_template、policy_refs、state_ref            | Stage Execution Plan      | Controller                   | 策略缺失则 fallback；失败 terminate      |
| `schedule_agent_invocation(...)`       | agent_selector_result、stage_plan、context_policy | Invocation Dispatch       | Stage Runtime / Turn Runtime | Agent 不可用则 skip / degrade        |
| `handle_agent_output_received(...)`    | raw_output_ref、dispatch_ref                     | Controller Instruction    | Invocation Gateway           | 输出为空则 repair / skip              |
| `route_message_and_emit_events(...)`   | message_ref、routing_policy、visibility_policy    | Event refs                | Message System / Controller  | 无法路由则 drop + trace               |
| `submit_action_to_state_pipeline(...)` | action_proposal_ref、permission_snapshot         | Commit Request            | Action Pipeline              | 越权 block，冲突 rollback             |
| `evaluate_stage_completion(...)`       | stage_id、stage_output_candidate、criteria        | Stage Transition Decision | Stage Runtime                | 未完成则 continue / repair           |
| `handle_runtime_interrupt(...)`        | interrupt_event_ref、state_ref                   | Runtime Decision          | Event Service / Quality Gate | pause / terminate / human_review |
| `request_memory_commit(...)`           | output_ref、memory_policy                        | Memory Commit Result      | Controller                   | 失败标记 memory_degraded             |
| `finalize_meeting_runtime(...)`        | final_output_candidate、state_ref、gate_result    | Final Decision            | Output Composer              | Gate 失败则 repair / degraded final |
| `replay_controller_decision(...)`      | trace_record_ref、snapshot_refs                  | Audit Result              | Trace Replay Audit           | 不一致则 audit_failed                |

---

## 18. 与不同会议类型的适配

Meeting Controller 不为每类会议写死逻辑，而是通过：

```text
Meeting Type Template
Stage Template
Runtime Manifest
Policy Binding
Output Contract
Permission Contract
Quality Gate Contract
```

完成适配。

| 会议类型   | 该模块的作用                     | 特殊规则                          | 输出影响                                                 |
| ------ | -------------------------- | ----------------------------- | ---------------------------------------------------- |
| 创意推进   | 调度发散、筛选、收敛 Stage           | 发散阶段允许多候选；收敛阶段 Gate 更严格       | Stage Output 包含 candidate、cluster、selected_direction |
| 方案评审   | 调度材料解析、维度评估、风险评审、结论 Stage  | 强依赖 evidence 与 issue tracking | Final Output 必须包含评审结论、风险、修改建议                        |
| 红队挑战会议 | 调度攻击、反驳、防御、修复 Stage        | 必须隔离红队与蓝队上下文可见性               | 输出包含 vulnerability、attack_path、mitigation            |
| 剧情推演   | 调度世界状态、角色行动、后果评估 Stage     | 强依赖 State Patch 与时间线一致性       | 输出影响 world_state、plot_state                          |
| 决策会议   | 调度选项构建、标准建立、评估、决策 Stage    | 必须保留 decision rationale       | Final Output 包含 decision、tradeoff、risk、assumption    |
| 历史人物扮演 | 调度时代背景、认知边界、角色发言 Stage     | Context 必须防止时代越界              | 输出包含 historically_bounded_response                   |
| 沙盒推演   | 调度多方行动、环境变化、后果结算 Stage     | 高度依赖 Turn Runtime 与事务安全       | 输出包含 action_result、state_delta、timeline_event        |
| 头脑风暴   | 调度自由生成、聚类、评价、收敛 Stage      | 早期 Gate 宽松，后期 Gate 严格         | 输出包含 idea_pool、clusters、selected_ideas               |
| 小说人物模拟 | 调度人物认知、关系状态、行为推演 Stage     | 强依赖私有关系统与认知边界                 | 输出影响 character_state、relationship_state              |
| 宣发方案评价 | 调度目标用户、品牌一致性、创意、风险评估 Stage | 强依赖评价维度和证据引用                  | 输出包含评分、问题、优化建议                                       |

最依赖 Meeting Controller 的会议类型：

```text
沙盒推演、剧情推演、小说人物模拟、红队挑战会议、决策会议
```

原因是它们对 Turn、State Patch、权限隔离、Trace、回滚和质量门禁要求最高。

---

## 19. 运行示例

### 示例 1：正常路径：决策会议中的“候选方案评估 Stage”

```text
输入
```

```yaml
meeting_type: "decision_meeting"
stage_id: "stage_03_option_evaluation"
candidate_options:
  - "方案 A"
  - "方案 B"
stage_goal: "基于评价标准比较候选方案"
```

```text
当前 Stage
```

```text
stage_03_option_evaluation
执行模式：Turn Mode
目标：让多个 Participant Agent 按评价维度评估候选方案
```

```text
触发该模块的原因
```

Stage Runtime 请求 Controller 调度下一轮 Agent Invocation。

```text
模块处理过程
```

1. Controller 检查 Stage 输入：候选方案、评价标准、约束条件齐全。
2. Controller 编译 Stage Execution Plan：Turn Mode，2 轮，使用 stage_scope routing。
3. Controller 请求 Context Manager 为每个 Agent 生成 Context View。
4. Controller 调用 Agent Invocation Gateway。
5. Agent 输出后，Controller 触发 Output Normalizer。
6. Normalizer 生成 Message、Claim、Evidence Ref。
7. Controller 调用 Message System 路由 Message。
8. Message-to-Event 生成 evaluation_submitted event。
9. Event-to-Action 生成 update_stage_evaluation_matrix Action Proposal。
10. State Pipeline 生成 State Patch Proposal。
11. Permission / Conflict / Transaction 通过。
12. State Commit 成功。
13. Stage Output Gate 通过。
14. Controller 进入下一 Stage。

```text
输出对象
```

```yaml
runtime_decision: "transition_stage"
stage_output_ref: "stage_output_eval_001"
state_patch_refs:
  - "patch_eval_matrix_009"
emitted_events:
  - "stage_completed"
  - "state_patch_committed"
memory_commit_request: "memory_commit_stage_03"
```

```text
对 Controller 的影响
```

Controller 将 current_stage_id 从 `stage_03_option_evaluation` 更新为 `stage_04_decision_convergence`。

```text
对 State / Memory / Trace 的影响
```

| 对象     | 影响                                                      |
| ------ | ------------------------------------------------------- |
| State  | 写入 evaluation_matrix_ref、stage_output_ref。              |
| Memory | 写入 Stage 评估摘要。                                          |
| Trace  | 记录 Agent 调用、Message、Event、Action、Patch、Gate、Transition。 |

```text
最终结果
```

系统进入决策收敛 Stage，且所有评估结果可追溯到 Agent 输出与证据引用。

---

### 示例 2：异常路径：剧情推演中某 Agent 试图越权修改世界状态

```text
输入
```

```yaml
meeting_type: "plot_simulation"
stage_id: "stage_04_character_action"
agent_id: "participant_character_A"
latest_agent_output: "我直接让战争结束，所有国家签订和平协议。"
```

```text
当前 Stage
```

```text
角色行动生成 Stage
Participant Agent 只能提出角色行动，不能直接修改世界状态。
```

```text
触发该模块的原因
```

Agent Output Received。

```text
模块处理过程
```

1. Controller 接收 Agent Output。
2. Controller 送入 Output Normalizer。
3. Normalizer 识别出该输出包含 Action Proposal：`modify_world_state`。
4. Controller 调用 Permission Runtime。
5. Permission Runtime 判断 Participant Agent 无权直接修改 world_state。
6. Controller 阻断 Action 进入 State Patch Pipeline。
7. Controller 发布 action_blocked event。
8. Controller 触发 Agent Output Gate，结果为 repairable_fail。
9. Controller 生成 Repair Instruction：要求 Agent 将输出改为“角色尝试推动和平协议”的行动意图，而不是直接改写世界状态。
10. Repair 后生成合法 Message：character_action_proposal。
11. Event Service 将其转为 action_attempt_submitted event。
12. 后续由后果评估 Service Agent 判断该行动是否成功。

```text
输出对象
```

```yaml
runtime_decision: "repair"
blocked_action:
  action_type: "modify_world_state"
  reason: "participant_agent_no_world_state_write_permission"
repair_instruction:
  target: "agent_output_normalizer"
  required_change: "convert direct state mutation into character action intent"
degraded: false
trace_record_ref: "trace_blocked_action_022"
```

```text
对 Controller 的影响
```

Controller 不终止 Stage，但阻止非法 Action 写入 State，并触发 Repair。

```text
对 State / Memory / Trace 的影响
```

| 对象     | 影响                     |
| ------ | ---------------------- |
| State  | 无非法写入。                 |
| Memory | 不写入原始越权 Action。        |
| Trace  | 记录越权判断、阻断原因、Repair 结果。 |

```text
最终结果
```

系统保持剧情状态一致性，Participant Agent 的输出被转化为合法行动意图，而不是污染世界状态。

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

| 能力                          | 说明                                             |
| --------------------------- | ---------------------------------------------- |
| Meeting 生命周期状态机             | created、running、completed、degraded、terminated。 |
| Stage 顺序调度                  | 按 Runtime Manifest 依次执行 Stage。                 |
| Normal Stage 支持             | 支持单 Stage 内调用多个 Agent。                         |
| 简化 Turn Mode                | 支持固定轮数、简单停止条件。                                 |
| Agent Invocation Gateway 调用 | Controller 不直接调用 Agent。                        |
| Context Refresh Request     | 每次 Agent 调用前生成 Context View。                   |
| Agent Output Normalizer 调用  | Agent 输出不能直接进入 State。                          |
| Message 生成与路由               | 至少支持 stage_scope routing。                      |
| Event 入队                    | 支持基础 Runtime Event。                            |
| Action / Patch Pipeline 调度  | Controller 只提交请求，不直接写 State。                   |
| Stage Output 生成时机控制         | 每个 Stage 结束时生成结构化 Stage Output。                |
| 基础 Quality Gate             | 检查输出为空、协议不合规、Stage Output 缺字段。                 |
| Trace 记录                    | 记录 Controller 决策与关键对象引用。                       |
| 降级标记                        | 支持 partial / degraded。                         |

### 20.2 MVP 可以不做

| 延后能力               | 原因                            |
| ------------------ | ----------------------------- |
| 复杂并发 Agent 调度      | 初期串行更容易保证一致性。                 |
| 自动 Repair Loop 多轮  | MVP 可只做一次 repair 或直接 degrade。 |
| 分支 Timeline        | 先支持单线流程。                      |
| 完整 Replay Engine   | 先记录 Trace，后续再实现 Replay。       |
| 可视化 Debug          | 先输出结构化 Trace。                 |
| 高级权限系统             | MVP 用简单 capability matrix。    |
| 复杂 Memory 分层       | 先做 Stage Summary Memory。      |
| State Rollback 多版本 | MVP 支持事务失败不提交即可。              |

### 20.3 MVP 数据结构

```yaml
mvp_controller_state:
  meeting_id: string
  meeting_type: string
  status: "created | running | degraded | completed | terminated"
  current_stage_id: string
  completed_stage_ids: string[]
  degraded_markers: string[]
  stage_output_refs: string[]
  trace_refs: string[]
```

```yaml
mvp_controller_instruction:
  instruction_id: string
  type: "start_stage | invoke_agent | normalize_output | route_message | commit_patch | complete_stage | finalize"
  target: string
  input_refs: string[]
  failure_policy: "skip | degrade | terminate"
```

```yaml
mvp_stage_result:
  stage_id: string
  status: "completed | degraded | failed"
  output_ref: string
  state_patch_refs: string[]
  memory_commit_ref: string | null
  trace_ref: string
```

### 20.4 MVP Runtime 流程

```text
1. Runtime Kernel 创建 Meeting Controller
2. Controller 读取 Runtime Manifest
3. Controller 启动第一个 Stage
4. Stage Runtime 请求 Agent 调用
5. Controller 请求 Context View
6. Controller 调用 Agent Invocation Gateway
7. Agent 返回 Output
8. Controller 调用 Output Normalizer
9. Normalizer 生成 Message
10. Controller 路由 Message，生成 Event
11. Event 生成 Action Proposal
12. Action 生成 State Patch Proposal
13. State Pipeline 校验并 Commit
14. Controller 检查 Stage Completion
15. 生成 Stage Output
16. Memory Commit
17. 进入下一 Stage
18. 最后生成 Final Output
```

### 20.5 MVP 验收标准

| 验收项               | 标准                                             |
| ----------------- | ---------------------------------------------- |
| 不退化成群聊            | 所有 Agent 调用必须隶属于 Stage。                        |
| Agent 输出不直写 State | 所有 State 修改必须有 Patch Proposal 和 Commit Result。 |
| Stage 可追踪         | 每个 Stage 有 start、complete、output、trace。        |
| 失败可降级             | 输出不合规、Memory 失败、Context 超预算可标记 degraded。       |
| 可扩展会议类型           | 新会议类型通过 Template 增加，不改 Controller 核心。          |
| 可审计               | 每个 Controller Decision 有 trace_record。         |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                     |
| --------------- | ------------------------------------------------------ |
| 并发              | 支持多个 Agent 并发调用，但 Commit 串行或事务化。                       |
| 分支 Timeline     | 支持剧情推演、沙盒推演中的多分支状态树。                                   |
| 多候选方案           | Controller 可管理多个候选 Runtime Path。                       |
| 回滚              | 支持 Stage 级、Turn 级、Patch 级 rollback。                    |
| 权限系统            | 支持细粒度 Agent / Service / Runtime Capability。            |
| 可视化调试           | 展示 Stage Graph、Event Queue、Patch Timeline、Gate Result。 |
| Replay          | 基于 Trace 重放 Controller 决策链。                            |
| 审计              | 检查权限、上下文、状态、质量门禁是否合规。                                  |
| 质量门禁            | 支持多 Gate 组合、Gate Policy、Gate Arbiter 投票。               |
| Memory Commit   | 支持长期记忆、短期记忆、角色私有记忆、证据记忆。                               |
| Trace 压缩        | 原始 Trace 压缩为 Replay Snapshot + Decision Summary。       |
| Artifact 管理     | Controller 管理 Artifact Ref 生命周期。                       |
| Runtime Patch   | 支持运行中修改非核心流程参数。                                        |
| Impact Analysis | 在 Patch Commit 前分析对 State、Memory、Output 的影响。           |

---

## 22. 工程落地建议

### 22.1 模块形态

| 判断项                         | 建议                                                                        |
| --------------------------- | ------------------------------------------------------------------------- |
| Agent / Service / Component | 应是 Runtime Component，不是 Agent。                                            |
| 是否独立服务                      | 中大型系统可独立服务；MVP 可作为 Runtime 包内模块。                                          |
| 是否持久化                       | 需要持久化 Controller State、Stage Progress、Trace Ref。                          |
| 是否缓存                        | 可缓存 Manifest、Policy、Context View Ref。                                     |
| 是否事件驱动                      | 是，Event Service 应与 Controller 协作。                                         |
| 是否需要事务                      | 是，State Patch Commit 必须事务化。                                               |
| 是否异步执行                      | Agent Invocation、Event Handling、Memory Commit 可异步；Controller 决策点应可同步等待结果。 |
| 是否需要测试桩                     | 必须有 Mock Agent、Mock State Pipeline、Mock Gate、Mock Permission。             |
| 是否需要可视化 Debug               | 完整版需要，MVP 输出 JSON Trace 即可。                                               |

### 22.2 推荐工程结构

```text
/modules/meeting-controller/
  index.ts
  types.ts

  runtime.ts
  lifecycle.ts
  stage-orchestrator.ts
  turn-orchestrator.ts
  invocation-scheduler.ts

  decision.ts
  transition.ts
  interrupt.ts
  degradation.ts

  policy.ts
  policy-binding.ts
  manifest-loader.ts

  adapters/
    context-manager.adapter.ts
    invocation-gateway.adapter.ts
    output-normalizer.adapter.ts
    message-system.adapter.ts
    event-service.adapter.ts
    action-pipeline.adapter.ts
    state-pipeline.adapter.ts
    memory-system.adapter.ts
    quality-gate.adapter.ts
    permission-runtime.adapter.ts
    trace-audit.adapter.ts

  validators/
    stage-precondition.validator.ts
    controller-input.validator.ts
    transition.validator.ts

  trace.ts
  replay.ts
  errors.ts

  tests/
    controller.lifecycle.test.ts
    controller.stage.test.ts
    controller.agent-output.test.ts
    controller.permission.test.ts
    controller.state-patch.test.ts
    controller.degrade.test.ts
    controller.replay.test.ts
```

### 22.3 MVP 工程结构

```text
/modules/meeting-controller/
  index.ts
  types.ts
  runtime.ts
  stage-runner.ts
  invocation.ts
  decision.ts
  trace.ts
  tests/
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                               |
| ----------------------------------------- | ---- | ---------------------------------------------------------------- |
| Stage-driven                              | 是    | Controller 所有调度都以 Stage / Turn 为基本单位。                            |
| Controller 轻量调度                           | 是    | Controller 只编排，不内置协议解析、状态写入、质量判断。                                |
| Service / Participant 分离                  | 是    | Controller 是 Runtime Component，不是 Agent；通过 Gateway 调用两类 Agent。   |
| Agent Output 不直写 State                    | 是    | Agent Output 必须经过 Normalizer → Message → Event → Action → Patch。 |
| Message / Event / Action / State Patch 分层 | 是    | Controller 明确调度每一层，不混用概念。                                        |
| Context 动态刷新且不污染                          | 是    | 每次 Agent Invocation 前触发 Context Refresh。                         |
| Permission / Capability 受控                | 是    | Agent 调用、Message 可见性、Action、Patch 都经过权限检查。                       |
| Quality Gate 过程化                          | 是    | Gate 覆盖 Stage 前、Agent Output 后、Patch 前、Stage Output 前、Final 前。   |
| Trace / Replay 可用                         | 是    | 每个 Controller Decision 都写 Trace Record。                          |
| Memory Commit 受控                          | 是    | Controller 只触发 Memory Commit，不直接写 Memory。                        |
| 可降级、可中断、可回滚                               | 是    | 支持 degraded marker、interrupt signal、transaction rollback。        |
| 可工程落地                                     | 是    | 给出 Runtime 职责、API、数据结构、MVP、工程目录和测试方向。                            |

---

# 最终定位总结

```text
Meeting Controller 不是“会议主持人 Agent”，
也不是“所有规则都写死的超级调度器”。

它是 Multi-Agent Meeting Runtime 的轻量级编排核心：

负责决定下一步做什么，
但不直接相信 Agent 输出；
负责推进 Stage，
但不替代 Stage Runtime；
负责触发状态更新，
但不直接写 State；
负责触发质量检查，
但不自己做复杂判断；
负责记录决策，
使整个 Meeting 可追踪、可回放、可审计。
```

因此，Meeting Controller 的最佳工程定位是：

```text
Runtime Component + Controller Layer Orchestrator
```

而不是：

```text
Participant Agent
Service Agent
Message Processor
State Manager
Quality Judge
Memory Writer
Output Generator
```

它的存在，使 Multi-Agent Meeting System 从“多个 Agent 聊天”升级为：

```text
可控流程 + 结构化协议 + 受控状态 + 动态上下文 + 过程质量门禁 + 可审计 Runtime
```
