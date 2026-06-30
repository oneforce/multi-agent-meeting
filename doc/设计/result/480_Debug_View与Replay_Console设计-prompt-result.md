下面是完整设计文档，可直接作为系统设计章节使用。

# 480_Debug View 与 Replay Console 设计

## 1. 模块一句话定义

**Debug View 与 Replay Console 是 Multi-Agent Meeting Runtime 的可观测、可回放、可审计运行时操作层，用于把 Stage、Turn、Agent Invocation、Message、Event、Action、State Patch、Context、Memory、Permission、Quality Gate 与 Trace 串成可检查、可复现、可对比的调试视图和回放控制台，从而让复杂 Multi-Agent Meeting 不再是不可解释的黑盒执行过程。**

该模块不是新的与会 Agent，也不是业务逻辑执行器，而是运行时的 **Debug / Replay / Audit 操作界面与控制层**。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 具体问题                                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------- |
| 流程控制问题                        | Stage 为什么启动、为什么跳转、为什么暂停、为什么降级、为什么提前结束无法解释；Controller 的调度行为难以复盘。                        |
| Agent 输出不可控问题                 | 只能看到 Agent 的自然语言输出，看不到它如何被 Normalizer 转成 Message、Event、Action Proposal 或被丢弃。           |
| State 污染问题                    | 无法追踪某个 State 字段是由哪个 Agent 输出、哪个 Action、哪个 Patch、哪个事务写入的；出现错误状态时无法定位污染源。                |
| Message / Event / Action 混乱问题 | Message、Event、Action、Patch 的分层链路不可见，排查时容易把“说了什么”和“实际执行了什么”混在一起。                        |
| Context 污染问题                  | 无法检查某个 Agent 当时看到的 Context View 是否越权、超预算、包含未来信息或不该看到的其他 Agent 信息。                      |
| Trace / Replay 不可用问题          | 即使记录了 Trace，也无法按 Stage / Turn / Agent / Event / State Patch 粒度回放；无法比较 replay 与原始运行的差异。 |
| 质量门禁缺失问题                      | Quality Gate 通过或失败的原因不可见；Repair / Degrade / No-Go 的路径无法复盘。                             |
| 工程扩展困难问题                      | 新增 Meeting Type、Stage Template、Agent、Policy 后无法快速定位行为差异，测试与回归成本极高。                     |

### 2.2 它解决的核心矛盾

| 系统矛盾                   | Debug View / Replay Console 的解决方式                              |
| ---------------------- | -------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 展示 Agent Output 到 Message / Event / Action / Patch 的完整转换链路。    |
| Agent 自主性 vs 系统可控性     | 让每次 Agent Invocation 的输入、输出、权限、可见性和影响路径可检查。                    |
| 流程灵活性 vs 状态一致性         | 通过 replay、breakpoint、snapshot diff 检查复杂 Stage / Turn 流程是否保持一致。 |
| 上下文充分性 vs 认知隔离         | 显示每次调用的 Context View、Context Budget、Visibility 判断和裁剪原因。        |
| 并发执行 vs 事务安全           | 展示并发 Turn / Agent 调用中的锁、冲突、事务、rollback 过程。                     |
| 质量判断 vs Controller 轻量化 | Controller 不内置调试逻辑，只调用该模块获得可视化诊断、回放指令和审计结果。                    |
| 可运行系统 vs 可测试系统         | 将运行过程转化为可查询、可回放、可断点、可断言的测试对象。                                  |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

该模块横跨多个层级，但核心定位是：

```text
Trace / Audit 层
+ Runtime Observability 层
+ Debug Control 层
+ Replay Console 层
```

它不是：

```text
不是 Participant Agent
不是 Service Agent
不是 State Management Agent
不是 Quality Gate Arbiter
不是 Event Service
不是 Message Processor
不是 Controller 本体
```

更准确的工程定位是：

```text
Runtime Component + Console Service + Trace View Compiler + Replay Orchestrator
```

### 3.2 与系统对象关系

| 对象                               | 关系                                                                                                               |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在关键 hook 调用它；它返回 debug_instruction、replay_instruction、audit_result，但不直接替代 Controller 调度。              |
| Runtime Kernel                   | Runtime Kernel 提供全局执行事件、Trace Context、Runtime Mode；该模块读取 Kernel 运行态并可在 debug/replay 模式下请求 pause / step / resume。 |
| Stage Runtime                    | 读取 Stage start/end、Stage Input、Stage Output、Stage Completion、Stage Degrade 信息；可在 Stage 边界设置断点。                   |
| Turn Runtime                     | 读取 Turn 轮次、参与 Agent、Turn Output、Convergence 判断；支持按 Turn replay。                                                  |
| Agent Invocation Gateway         | 读取每次 Agent 调用的 request、Context View、permission snapshot、output refs；可在 replay/debug 中请求重放某次调用。                   |
| Agent Output Normalizer          | 读取 Normalizer 的输入输出和失败原因；不替代 Normalizer。                                                                         |
| Message System                   | 读取 Message、routing、visibility、delivery 结果；一般不生成业务 Message，只生成 debug_event。                                       |
| Event Service                    | 订阅 Runtime Event；发布 Debug / Replay / Audit 类系统事件；不直接处理业务事件。                                                      |
| Action Pipeline                  | 读取 Action Proposal、validation、permission、conflict 结果；不直接生成业务 Action，除非在 debug sandbox 中生成 replay_control_action。 |
| State Management Agent           | 读取 State Patch Proposal、commit、rollback 结果；不绕过 State Management Agent 写业务 State。                                 |
| Memory System                    | 读取 memory snapshot、memory commit request/result；只写 debug annotation 或 replay report，不写业务长期记忆。                    |
| Context Manager                  | 读取 Context View、budget、visibility、refresh reason；可发起 context_inspection_request。                                 |
| Quality Gate Arbiter             | 读取 Gate 结果；可请求对某个 Trace Slice 做二次 audit gate。                                                                    |
| Trace Replay Audit               | 强依赖；该模块是 Trace Replay Audit 的可操作界面和 replay 控制层。                                                                  |
| Permission Runtime               | 读取权限快照；所有 debug/replay/read/export 操作都必须经过权限检查。                                                                  |
| Artifact Store / Object Registry | 存储 replay report、debug snapshot、diff report、audit artifact；不直接存储业务对象本体。                                          |

---

## 4. 模块核心职责

| 职责                          | 说明                                                                 | 输入                                   | 输出                           | 触发时机                          | 下游影响                                           |
| --------------------------- | ------------------------------------------------------------------ | ------------------------------------ | ---------------------------- | ----------------------------- | ---------------------------------------------- |
| 运行时观察视图编译                   | 将 Trace、State、Context、Message、Event、Action、Patch 编译成可读 Debug View。 | trace_context、meeting_id、stage_id    | debug_view_model             | 用户打开 Debug View；Stage 边界；失败后  | 帮助产品、工程、测试理解当前运行状态。                            |
| Replay Session 创建           | 基于原始 Trace、Manifest、Snapshot 创建可回放会话。                              | meeting_id、trace_range、replay_policy | replay_session               | 用户请求 replay；自动审计              | 允许按 Stage / Turn / Agent 粒度重放。                 |
| 断点与单步控制                     | 在 Stage、Turn、Agent Invocation、Message、Event、Action、Patch 位置暂停。     | breakpoint_spec、runtime_cursor       | controller_instruction       | Debug Mode 下运行时               | Controller pause / step / resume。              |
| Trace Slice 查询              | 按对象、时间、Stage、Agent、事件类型查询 Trace 片段。                                | query_filter                         | trace_slice                  | Debug View 加载；测试断言            | 支撑局部排查和审计。                                     |
| Snapshot Diff               | 对比 replay 前后、分支前后、Patch 前后 State / Context / Memory 差异。            | snapshot_a、snapshot_b                | diff_report                  | Replay 完成；Patch 前后；Rollback 后 | 判断是否出现状态漂移或污染。                                 |
| Context Inspection          | 展示 Agent 当时看到的 Context View、裁剪原因、预算使用和可见性判断。                       | invocation_id、context_ref            | context_debug_view           | Agent 调用前后；异常分析               | 防止认知越界、权限越界、历史越界。                              |
| Protocol Chain Inspection   | 展示 Agent Output → Message → Event → Action → State Patch 的链路。      | output_ref、message_ref、event_ref     | protocol_chain_view          | Agent 输出后；Action 失败后          | 定位不可解析、越权、冲突、空洞输出。                             |
| Replay Divergence Detection | 比较原始运行与回放运行在输出、事件、状态、质量门禁上的差异。                                     | original_trace、replay_trace          | divergence_report            | Replay 执行中 / 完成后              | 可触发 audit_result、degraded_report、test_failure。 |
| Audit Trigger               | 对某段 Trace 发起 Quality Gate / Permission / State Consistency 审计。     | trace_slice、audit_policy             | audit_request / audit_result | 手动审计；自动回放后                    | 可能阻止 replay 通过或生成风险报告。                         |
| Debug Annotation            | 允许工程或测试在 Trace 上添加注释，不改变业务 State。                                  | trace_id、annotation                  | debug_annotation             | 人工排查；测试记录                     | 写入 Debug Store / Artifact Store。               |
| Failure Explanation         | 将失败事件归因到 Stage、Agent、Message、Action、Patch、Permission 或 Gate。       | failure_event、trace_context          | failure_explanation          | Runtime 失败、降级、中断              | 帮助 Controller 生成 user_visible_summary。         |
| Replay Report 生成            | 生成结构化 replay / audit 结果，可作为测试报告或产品调试报告。                            | replay_session、diffs、audit_results   | replay_report_artifact       | Replay 结束                     | 写 Artifact Store；可进入测试系统。                      |

---

## 5. 模块不负责什么

| 不负责事项                  | 应由谁负责                                         | 原因                                                    |
| ---------------------- | --------------------------------------------- | ----------------------------------------------------- |
| 不负责业务 Stage 调度         | Meeting Controller / Stage Runtime            | Debug Console 只能观察或在 debug/replay 模式下返回控制指令，不能成为主调度器。 |
| 不负责 Agent 输出解析         | Agent Output Normalizer                       | 否则会破坏 Agent Output Protocol 的单一入口。                    |
| 不负责 Message Routing    | Message System / Routing Policy               | Debug View 只展示路由结果，不决定业务路由。                           |
| 不负责 Event-to-Action 转换 | Event Handling / Action Pipeline              | Debug 模块不能插手业务影响链路。                                   |
| 不负责直接写业务 State         | State Patch Pipeline / State Management Agent | 避免调试工具污染运行时状态。                                        |
| 不负责权限策略定义              | Permission Runtime                            | 它只调用权限检查并展示结果。                                        |
| 不负责 Quality Gate 判定逻辑  | Quality Gate Arbiter                          | 它可以触发 Gate 或展示 Gate 结果，但不成为 Gate 本体。                  |
| 不负责 Memory 语义合并        | Memory Commit Pipeline                        | 它只展示 Memory Commit 输入输出或写入 debug annotation。          |
| 不负责 Runtime Patch 生效   | Runtime Patch 与 Impact Analysis               | 它可在 Replay Console 中提出 patch candidate，但不能直接应用到生产运行。  |
| MVP 不负责复杂可视化图编辑        | 前端 Console / Visualization Layer              | MVP 只需结构化 JSON / 表格 / 时间线视图。                          |

如果让该模块直接参与业务判断，会导致三个问题：

```text
Debug 工具变成隐形 Controller
Replay 结果污染真实 State
Trace / Audit 与业务执行强耦合
```

因此它必须遵守：

```text
Observe by default
Control only in debug/replay mode
Never mutate business state directly
```

---

## 6. 核心概念与数据对象

| 概念                  | 定义                                                     | 作用                                           | 生命周期                        | 是否入 State       | 是否入 Memory    | 是否进入 Trace | 是否用户可见    |
| ------------------- | ------------------------------------------------------ | -------------------------------------------- | --------------------------- | --------------- | ------------- | ---------- | --------- |
| Debug Session       | 一次调试会话，绑定 meeting_id、trace_range、权限和视图配置。              | 管理 Debug View 的上下文。                          | 临时或持久化                      | 只入 Debug State  | 否             | 是          | 工程 / 测试可见 |
| Replay Session      | 一次基于 Trace 的回放会话。                                      | 管理 replay plan、cursor、结果。                    | 持久化到 Replay Store           | 只入 Replay State | 否             | 是          | 工程 / 测试可见 |
| Debug View Spec     | 用户或测试选择的视图配置。                                          | 决定展示 Stage、Agent、Message、State、Context 等哪些层。 | 会话级                         | 可入 Debug State  | 否             | 是          | 可见        |
| Replay Plan         | Replay 的范围、模式、随机性策略、外部调用策略。                            | 控制如何复现运行。                                    | Replay Session 内            | 可入 Replay State | 否             | 是          | 可见        |
| Replay Cursor       | 当前 replay 运行到哪个 Stage / Turn / Event / Invocation。     | 支持单步、暂停、继续。                                  | Runtime-only，可快照            | 可入 Replay State | 否             | 是          | 可见        |
| Breakpoint          | 在 Stage、Turn、Agent、Event、Action、Patch 等位置设置的暂停条件。      | 支持断点调试。                                      | Debug Session 内             | 可入 Debug State  | 否             | 是          | 可见        |
| Watch Expression    | 对 State、Context、Event、Patch 的观察表达式。                    | 检测特定字段变化或异常。                                 | Debug Session 内             | 可入 Debug State  | 否             | 是          | 可见        |
| Trace Slice         | 从完整 Trace 中切出的局部运行片段。                                  | 供查看、回放、审计。                                   | 临时或 Artifact                | 否               | 否             | 是          | 可见        |
| Snapshot Bundle     | 某一时刻的 State、Context、Memory、Permission、Manifest 快照引用集合。 | 支持 replay 和 diff。                            | 持久化引用                       | 不写业务 State      | 否             | 是          | 可见摘要      |
| Protocol Chain View | Agent Output 到 State Patch 的转换链路视图。                    | 排查协议层问题。                                     | 临时视图                        | 否               | 否             | 是          | 可见        |
| Context Debug View  | 某次 Agent Invocation 的上下文裁剪、预算、权限、可见性说明。                | 排查 Context 污染。                               | 临时视图                        | 否               | 否             | 是          | 受权限控制     |
| State Diff Report   | 两个快照之间的结构化差异。                                          | 定位状态漂移、污染、回滚结果。                              | Artifact                    | 不写业务 State      | 否             | 是          | 可见        |
| Replay Divergence   | 原始执行与 Replay 执行之间的差异记录。                                | 判断复现是否一致。                                    | Replay Session 内 / Artifact | 否               | 否             | 是          | 可见        |
| Debug Annotation    | 人工或测试添加到 Trace 上的注释。                                   | 辅助排查，不影响业务。                                  | 持久化                         | 只入 Debug Store  | 否             | 是          | 可见        |
| Audit Finding       | 审计发现的问题、风险、证据和建议处理。                                    | 支持测试、质量评估、合规检查。                              | Artifact / Trace            | 不写业务 State      | 可选写入测试 Memory | 是          | 可见        |
| Replay Report       | Replay 结束后的结构化报告。                                      | 测试、回归、产品调试依据。                                | Artifact                    | 否               | 否             | 是          | 可见        |

对象层级建议：

```text
DebugSession
  ├── DebugViewSpec
  ├── Breakpoint[]
  ├── WatchExpression[]
  ├── TraceSlice[]
  └── DebugAnnotation[]

ReplaySession
  ├── ReplayPlan
  ├── ReplayCursor
  ├── SnapshotBundle[]
  ├── ReplayDivergence[]
  ├── StateDiffReport[]
  ├── AuditFinding[]
  └── ReplayReport
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                               | 是否必需            |
| -------------------- | ------------------------------------------------ | --------------- |
| meeting_id           | 当前 Meeting 实例 ID。                                | 必需              |
| meeting_type         | Meeting Type，用于加载调试视图模板和 replay policy。          | 必需              |
| stage_id             | 当前 Stage ID。                                     | 按场景必需           |
| turn_id              | 当前 Turn ID。                                      | Turn Mode 下必需   |
| agent_id             | 当前 Agent ID。                                     | Agent 调用相关场景必需  |
| invocation_reason    | Agent 被调用的原因。                                    | Agent 调用前后必需    |
| current_state        | 当前 State 快照引用，不直接复制全部 State。                     | 可选              |
| current_context_view | 当前 Agent 可见上下文。                                  | Agent 调试必需      |
| latest_agent_output  | 最新 Agent 原始输出引用。                                 | Agent 输出后必需     |
| latest_message       | 最新 Message 引用。                                   | Message 调试必需    |
| latest_event         | 最新 Event 引用。                                     | Event 调试必需      |
| action_proposal      | Action Proposal 引用。                              | Action 调试必需     |
| state_patch_proposal | State Patch Proposal 引用。                         | Patch 调试必需      |
| permission_snapshot  | 权限判断快照。                                          | 涉及可见性 / 操作权限时必需 |
| memory_snapshot      | Memory 读写快照引用。                                   | Memory 调试必需     |
| trace_context        | 当前 Trace 上下文，包括 trace_id、span_id、parent_span_id。 | 必需              |
| runtime_mode         | normal / debug / replay / audit / test。          | 必需              |
| debug_policy         | 是否允许断点、单步、导出、重放。                                 | debug/replay 必需 |
| replay_policy        | replay 范围、外部调用策略、随机性策略。                          | replay 必需       |

### 7.2 输出

| 输出                      | 说明                                                            | 是否影响业务执行               |
| ----------------------- | ------------------------------------------------------------- | ---------------------- |
| controller_instruction  | 给 Controller 的控制指令，如 pause、resume、step、continue、abort_replay。 | debug/replay 模式下影响     |
| runtime_decision        | 本模块对调试 / 回放流程的决定。                                             | 不直接影响业务 State          |
| normalized_object       | 面向 Debug View 的标准化视图对象。                                       | 不影响业务                  |
| message                 | 通常不生成业务 Message，只可生成 debug_message。                           | 不影响业务                  |
| event                   | 发布 debug_event、replay_event、audit_event。                      | 可进入 Event Service      |
| action_proposal         | 仅在 debug/replay sandbox 中生成控制类 Action。                        | 不进入业务 Action Pipeline  |
| state_patch_proposal    | 只生成 Debug State / Replay State Patch，不生成业务 State Patch。       | 不改业务 State             |
| context_refresh_request | 请求 Context Manager 重新构造某次调用的 Context View。                    | 可影响下一次 debug/replay 调用 |
| quality_gate_request    | 请求 Quality Gate Arbiter 对某个 Trace Slice 重新检查。                 | 可影响 audit/replay 结果    |
| memory_commit_request   | 只用于写 debug annotation / replay report，不写业务长期记忆。               | 不影响业务 Memory           |
| trace_record            | 记录 Debug / Replay / Audit 操作。                                 | 影响 Trace               |
| audit_result            | 审计结果，包含 finding、risk、evidence、recommendation。                 | 可阻止 replay 通过          |
| user_visible_summary    | 给用户或工程人员看的失败解释、回放摘要。                                          | 只读展示                   |

---

## 8. Runtime 执行流程

### 8.1 正常运行时观察流程

**Step 1：Runtime Kernel 发出 hook**

输入：

```text
stage_started / agent_invocation_started / message_created / event_emitted / patch_committed
```

处理：

```text
Debug View 模块检查 runtime_mode。
如果是 normal，则只采集必要 trace ref，不阻断流程。
```

输出：

```text
debug_trace_ref
```

是否影响 Stage：

```text
不影响。
```

---

**Step 2：编译 Debug View**

输入：

```text
trace_context
state_snapshot_ref
context_view_ref
message_ref
event_ref
action_ref
patch_ref
```

处理：

```text
将底层对象编译成统一 Debug View Model。
隐藏无权限字段。
压缩大对象。
保留对象引用。
```

输出：

```text
debug_view_model
```

失败处理：

```text
视图编译失败不阻断业务运行，只写 debug_view_compile_failed。
```

---

**Step 3：用户或测试查询**

输入：

```text
meeting_id
stage_id
trace_filter
permission_snapshot
```

处理：

```text
查询 Trace Slice。
进行权限过滤。
返回结构化时间线和对象链路。
```

输出：

```text
trace_slice
protocol_chain_view
state_diff_view
```

---

### 8.2 Debug Mode 断点流程

**Step 1：Controller 调用 before hook**

```text
Controller → Debug Module: before_stage_start / before_agent_invocation / before_state_commit
```

输入：

```text
runtime_cursor
breakpoint_list
watch_expression
current_state_ref
```

处理：

```text
匹配断点条件。
检查权限。
决定是否 pause。
```

输出：

```yaml
controller_instruction:
  type: pause
  reason: breakpoint_hit
  breakpoint_id: bp_001
```

Stage 影响：

```text
Controller 暂停 Stage 执行，但不改变 Stage State。
```

---

**Step 2：Console 执行 step / resume**

输入：

```yaml
debug_command:
  type: step
  scope: next_event
```

处理：

```text
模块校验 debug 权限。
生成 replay/debug control instruction。
```

输出：

```yaml
controller_instruction:
  type: step
  scope: next_event
```

---

### 8.3 Replay 流程

**Step 1：创建 Replay Session**

输入：

```text
meeting_id
trace_range
manifest_ref
snapshot_bundle
replay_policy
```

处理：

```text
锁定原始 Trace。
加载 Runtime Manifest。
加载 State / Context / Memory / Permission 快照。
创建 sandbox runtime。
```

输出：

```text
replay_session
```

---

**Step 2：按 Replay Plan 执行**

输入：

```text
replay_cursor
trace_slice
runtime_manifest
snapshot_bundle
```

处理：

```text
按原始顺序重放 Stage / Turn / Agent / Message / Event / Action / Patch。
外部模型调用可选择：
1. 使用原始输出；
2. 使用 deterministic mock；
3. 重新调用模型并标记 nondeterministic。
```

输出：

```text
replay_step_result
```

---

**Step 3：差异检测**

输入：

```text
original_trace_step
replay_trace_step
state_snapshot_before
state_snapshot_after
```

处理：

```text
比较 Message、Event、Action、Patch、State、Gate Result。
标记 divergence。
```

输出：

```text
replay_divergence
state_diff_report
```

---

**Step 4：生成 Replay Report**

输入：

```text
replay_session
divergence_list
audit_result
```

输出：

```text
replay_report_artifact
trace_record
```

---

### 8.4 简化流程图

```text
Controller / Runtime Kernel
→ Debug Hook / Replay Request
→ Permission Check
→ Load Trace / Snapshot / Manifest
→ Compile Debug View or Replay Plan
→ Execute Observe / Pause / Step / Replay / Audit
→ Emit Debug Event / Replay Event / Audit Event
→ Generate Diff / Finding / Report
→ Write Trace / Artifact
→ Return Controller Instruction or View Result
```

---

### 8.5 同步、异步与并发

| 操作                                  | 执行方式    | 说明                   |
| ----------------------------------- | ------- | -------------------- |
| before_stage_start breakpoint check | 同步      | 必须在 Stage 启动前返回是否暂停。 |
| after_agent_output view compile     | 可异步     | 不应阻塞主流程。             |
| before_state_commit watch check     | 同步      | Debug Mode 下可能需要暂停。  |
| Trace Slice 查询                      | 同步或分页异步 | 大 Trace 需要分页。        |
| Replay Session 执行                   | 异步      | 可能耗时较长。              |
| Replay Diff                         | 异步      | 大 State diff 可后台执行。  |
| Audit                               | 异步为主    | 结果写入 Artifact。       |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用              | 目的                                                     |
| -------------------- | ----------------- | ------------------------------------------------------ |
| Meeting 创建时          | 可选                | 初始化 debug capability、trace policy。                     |
| Runtime Manifest 编译时 | 可选                | 生成 debug view schema、replay support matrix。            |
| Stage 启动前            | 是，debug/replay 模式 | 检查断点、watch、Stage 输入快照。                                 |
| Agent 调用前            | 是                 | 捕获 Context View、permission snapshot、invocation reason。 |
| Agent 输出后            | 是                 | 关联 raw output、normalized message、失败原因。                 |
| Message 生成后          | 是                 | 展示 routing、visibility、message-to-event 结果。             |
| Event 进入队列后          | 是                 | 展示 event causality 和处理状态。                              |
| Action 生成后           | 是                 | 展示 action source、权限判断、validation。                      |
| State Patch 提交前      | debug 模式必需        | 支持 patch breakpoint、watch、diff preview。                |
| State Patch 提交后      | 是                 | 记录 commit / rollback / memory commit。                  |
| Stage 完成前            | 是                 | 检查 Stage Output、Gate、degraded reason。                  |
| Final Output 前       | 是                 | 提供最终可解释链路和 replay audit 摘要。                            |
| Interrupt 发生时        | 是                 | 生成 failure explanation。                                |
| Replay / Debug 时     | 必需                | 创建 replay session、控制单步、生成报告。                           |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
debug_hook_request:
  runtime_mode: debug
  hook_point: before_agent_invocation
  meeting_id: meeting_2026_001
  meeting_type: solution_review
  stage_id: stage_risk_review
  turn_id: turn_02
  agent_id: agent_red_team
  invocation_reason:
    type: stage_speaking_strategy
    source: turn_runtime
    reason_text: "red_team agent selected to challenge candidate proposal"
  current_state_ref:
    state_version: state_v128
    snapshot_ref: snapshot_state_v128
  current_context_view_ref:
    context_view_id: ctx_agent_red_team_002
    budget_tokens: 3200
    visibility_policy_id: vis_stage_scope
  permission_snapshot_ref:
    permission_snapshot_id: perm_991
  trace_context:
    trace_id: trace_abc
    span_id: span_invocation_002
    parent_span_id: span_turn_02
  debug_policy:
    allow_pause: true
    allow_step: true
    allow_context_inspection: true
    allow_state_diff: true
```

### 9.3 它返回什么结果：YAML 示例

```yaml
debug_hook_result:
  decision: pause
  controller_instruction:
    type: pause_before_invocation
    reason: breakpoint_hit
    breakpoint_id: bp_agent_red_team_before_call
  emitted_events:
    - event_type: debug.breakpoint_hit
      event_id: evt_dbg_001
  debug_view_refs:
    - view_id: view_invocation_context_002
  trace_records:
    - trace_id: trace_abc
      span_id: span_debug_bp_001
  user_visible_summary:
    title: "Breakpoint hit before red_team invocation"
    detail: "Paused before calling agent_red_team in stage_risk_review."
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                              | Controller 行为                         |
| ----------------------------------- | ------------------------------------- |
| `decision: continue`                | 正常继续当前 Stage / Turn / Invocation。     |
| `decision: pause`                   | 暂停当前执行点，等待 debug command。             |
| `decision: step`                    | 执行下一个最小运行单元后再次回到 Debug Console。       |
| `decision: skip_debug_view`         | 继续执行，但不编译详细视图。                        |
| `decision: request_context_refresh` | 调用 Context Manager 重新生成 Context View。 |
| `decision: request_quality_gate`    | 调用 Quality Gate Arbiter 对目标对象执行 Gate。 |
| `decision: abort_replay`            | 终止 Replay Session，不影响原 Meeting。       |
| `decision: mark_divergence`         | 继续 replay，但记录差异。                      |
| `decision: no_permission`           | 拒绝当前 debug/replay 操作，业务流程不受影响。        |
| `decision: debug_module_failed`     | 降级为 trace-only 模式，业务流程继续。             |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                   |
| ----------------------- | -------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 Message 内容、类型、source、target、routing、visibility、delivery status。 |
| 是否生成 Message            | 一般不生成业务 Message；可生成 `debug.message_inspected` 这类系统调试事件或调试注释。         |
| 是否修改 Message            | 不修改。Message 是事实记录，Debug View 只能展示或引用。                                |
| 是否决定 Message Routing    | 不决定。Routing 由 Message System 决定。                                     |
| 是否影响 Message Visibility | 不改变业务可见性；Debug View 展示时必须经过 Visibility Permission Runtime 二次过滤。      |
| 是否影响 Message-to-Event   | 不影响转换结果；只展示转换链路和失败原因。                                                |

Message Debug View 示例：

```yaml
message_debug_view:
  message_id: msg_102
  source_agent: agent_planner
  target_scope: stage
  message_type: proposal
  routing_rule: stage_scope
  visibility_rule: stage_visible
  delivered_to:
    - agent_reviewer
    - agent_red_team
  converted_events:
    - evt_proposal_created_102
  dropped_reason: null
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                               |
| --------------------- | -------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是。订阅 runtime、stage、turn、agent、message、action、state、quality、permission、memory 事件。 |
| 是否发布 Event            | 是。发布 debug / replay / audit 类系统事件。                                               |
| 是否阻断 Event            | normal 模式不阻断；debug/replay 模式可在 Event 被处理前暂停。                                     |
| 是否重排 Event            | 不重排业务 Event；replay sandbox 中可按 Replay Plan 重放 Event 顺序。                          |
| 是否触发 Interrupt        | 可触发 debug_interrupt、replay_abort、audit_no_go，但不触发业务语义 Interrupt。                 |
| 是否交给 Event Service 处理 | 是。所有 debug_event / replay_event 也进入 Event Service，但标记为 system_debug_event。       |

Debug Event 示例：

```yaml
debug_event:
  event_type: debug.breakpoint_hit
  event_id: evt_dbg_bp_001
  meeting_id: meeting_2026_001
  stage_id: stage_risk_review
  related_trace_id: trace_abc
  severity: info
  payload:
    breakpoint_id: bp_before_patch_commit
    hook_point: before_state_patch_commit
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                                   |
| -------------------------------------- | ------------------------------------------------------------------------------------ |
| 是否生成 Action                            | 不生成业务 Action；只在 debug/replay sandbox 生成控制类 Action，例如 pause、step、resume、abort_replay。 |
| 是否校验 Action                            | 可读取 Action 校验结果；不替代 Action Validator。                                                |
| 是否将 Event 转为 Action                    | 不负责。                                                                                 |
| 是否判断 Action 是否越权                       | 不直接判断；调用 Permission Runtime 并展示结果。                                                   |
| 是否决定 Action 是否可进入 State Patch Pipeline | 不决定业务 Action；debug/replay 模式下可建议 Controller 暂停在 Action 进入 Patch Pipeline 前。          |

Replay Control Action 示例：

```yaml
replay_control_action:
  action_type: replay.step
  replay_session_id: replay_001
  scope: next_agent_invocation
  business_effect: none
```

### 10.4 和 State Patch 的关系

| 问题                                        | 设计                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------- |
| 是否生成 Patch                                | 不生成业务 State Patch；只生成 Debug State / Replay State Patch。                          |
| 是否校验 Patch                                | 读取 Patch Validation、Permission Check、Conflict Check 结果；可请求二次 audit。              |
| 是否合并 Patch                                | 不合并业务 Patch。                                                                     |
| 是否回滚 Patch                                | 不直接 rollback；可调用 Replay Sandbox rollback 或请求 State Transaction Manager rollback。 |
| 是否触发 Transaction                          | 不触发业务事务；Replay Sandbox 内有独立事务。                                                   |
| 是否写入 Meeting / Stage / Turn / Agent State | 不写业务 State。                                                                      |
| 是否写入 Context State                        | 不写业务 Context State，只保存 Context Debug View 引用。                                    |
| 是否写入 Memory State                         | 不写业务 Memory，只保存 debug annotation / replay report。                                |

允许写入的状态范围：

```text
Debug State
Replay State
Audit State
Console UI State
Trace / Artifact
```

禁止直接写入：

```text
Meeting Business State
Stage Business State
Turn Business State
Agent Business State
Memory Business State
Output State
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                              |
| -------------------------- | --------------------------------------------------------------- |
| 是否参与 Context Refresh       | 不直接生成业务 Context View，但可请求 Context Manager 重建某次调用的 Context View。 |
| 是否生成 Context View          | 不生成正式 Context View；生成 Context Debug View。                       |
| 是否裁剪上下文                    | 对 Debug View 展示做权限裁剪，不对 Agent 调用上下文裁剪。                          |
| 是否使用 Context Budget        | 展示 Context Budget 使用情况；可在 replay 中检查是否超预算。                      |
| 是否依赖 Visibility Permission | 强依赖。Debug 用户不一定能看所有 Agent 当时看到的信息。                              |
| 是否防止信息越界                   | 是，通过 Context Inspection 检查未来信息、权限信息、不可见 Message 是否进入 Context。   |
| 是否影响 Agent Invocation      | normal 模式不影响；debug/replay 模式可暂停或请求重建 Context View 后再调用。         |

Context Debug View 示例：

```yaml
context_debug_view:
  invocation_id: inv_778
  agent_id: agent_historical_caocao
  context_view_id: ctx_778
  stage_id: stage_dialogue
  budget:
    max_tokens: 4000
    used_tokens: 3180
    truncated: true
    truncation_reason: "low_priority_memory_removed"
  visibility:
    rule_id: vis_character_knowledge_boundary
    hidden_message_count: 12
    hidden_reason:
      - "future_event_not_visible_to_character"
      - "private_memory_of_other_agent"
  included_refs:
    - state_ref: stage_goal
    - memory_ref: character_snapshot_ch020
  warnings:
    - code: context_near_budget_limit
      severity: warning
```

### 11.2 Memory

| 问题                    | 设计                                                                     |
| --------------------- | ---------------------------------------------------------------------- |
| 读取哪些 Memory           | 读取 memory snapshot ref、retrieval result、memory commit request/result。  |
| 写入哪些 Memory           | 默认不写业务 Memory；只写 Debug Annotation Store 或 Replay Report Artifact。      |
| 哪些内容只进临时 Memory       | Replay 临时中间结果、watch expression 结果、cursor 状态。                           |
| 哪些内容进入长期 Memory       | 一般不进入长期业务 Memory；测试系统可选择保存长期 replay benchmark。                         |
| 哪些内容只进入 Trace         | breakpoints、step command、diff、permission decision、failure explanation。 |
| Memory Commit 时机      | Replay Report 完成后可写 Artifact；Debug Annotation 添加时写 Debug Store。        |
| Memory Commit 失败时是否降级 | 是。业务流程不失败；Debug 模块标记 `debug_memory_commit_failed`。                     |

原则：

```text
Debug / Replay 产生的是“可观察性记忆”，不是业务会议记忆。
```

---

## 12. 和 Permission / Capability 的关系

该模块非常依赖 Permission Runtime，因为 Debug View 可能暴露：

```text
原始 Agent Output
隐藏 Task
私有 Context
不可见 Message
State 快照
Memory 检索结果
权限判断原因
Quality Gate 细节
```

### 12.1 权限检查范围

| 检查对象                          | 说明                                  |
| ----------------------------- | ----------------------------------- |
| User Debug Permission         | 当前用户是否能打开 Debug View。               |
| Trace Read Permission         | 是否能读取指定 Trace Slice。                |
| Context Inspection Permission | 是否能查看 Agent 当时 Context View。        |
| Raw Output Permission         | 是否能查看 Agent 原始输出。                   |
| Hidden Task Permission        | 是否能查看系统隐藏任务或内部 prompt。              |
| State Snapshot Permission     | 是否能查看 State 快照或 diff。               |
| Replay Permission             | 是否能创建 Replay Session。               |
| Export Permission             | 是否能导出 replay report / trace report。 |
| Annotation Permission         | 是否能写 debug annotation。              |
| Patch Simulation Permission   | 是否能在 sandbox 中测试 Runtime Patch。     |

### 12.2 权限表

| 操作                    | 所需权限                                         | 失败处理                                |
| --------------------- | -------------------------------------------- | ----------------------------------- |
| 查看 Stage Timeline     | `debug.view.stage_timeline`                  | degrade：隐藏敏感对象，只展示摘要。               |
| 查看 Agent Raw Output   | `debug.view.agent_raw_output`                | block：显示 redacted。                  |
| 查看 Context View       | `debug.view.context` + visibility permission | degrade：只展示 context metadata。       |
| 查看 Hidden Task        | `debug.view.hidden_task`                     | block。                              |
| 查看 State Snapshot     | `debug.view.state_snapshot`                  | degrade：只展示 diff summary。           |
| 查看 Memory Retrieval   | `debug.view.memory_retrieval`                | degrade：隐藏 memory content，只展示 refs。 |
| 创建 Replay Session     | `replay.create`                              | block。                              |
| 单步 Replay             | `replay.step`                                | block。                              |
| 修改 Breakpoint         | `debug.breakpoint.write`                     | block。                              |
| 添加 Debug Annotation   | `debug.annotation.write`                     | block。                              |
| 导出 Replay Report      | `debug.export_report`                        | block 或 human review。               |
| Sandbox Runtime Patch | `replay.patch.simulate`                      | block 或 human review。               |

权限不足处理策略：

```text
能摘要则 degrade
涉及隐藏任务 / 私有上下文 / 原始输出则 block
涉及导出 / patch / 重放则 human review 或 block
```

---

## 13. 和 Quality Gate 的关系

### 13.1 是否需要 Quality Gate

需要，但该模块本身不是 Gate 判定者。

它需要两类 Gate：

```text
1. Debug / Replay 自身 Gate
2. 被调试对象的业务 Gate 结果展示与二次审计
```

### 13.2 Gate 表

| Gate                       | 检查内容                                                     | 触发时机                          | 失败处理                             |
| -------------------------- | -------------------------------------------------------- | ----------------------------- | -------------------------------- |
| Debug Access Gate          | 用户是否有权查看 Debug View。                                     | 打开 Debug Session 时            | block。                           |
| Trace Integrity Gate       | Trace 是否完整、是否有缺失 span、是否 hash 校验通过。                      | 创建 Replay Session 前           | block replay，允许 degraded view。   |
| Snapshot Availability Gate | replay 所需 State / Context / Memory 快照是否存在。               | Replay Session 创建时            | degrade：只能做 partial replay。      |
| Replay Determinism Gate    | Replay 是否可复现，模型调用是否可确定。                                  | Replay Plan 编译时               | 标记 nondeterministic。             |
| Context Boundary Gate      | Agent Context 是否越权、越历史、越角色认知边界。                          | Context Inspection / Replay 时 | audit finding；可标记 no-go。         |
| Protocol Chain Gate        | Agent Output 是否完整经过 Message / Event / Action / Patch 链路。 | Agent 输出后 / Replay 审计         | finding；可阻止 replay 通过。           |
| State Mutation Gate        | State 变更是否经过 Permission、Conflict、Transaction、Commit。     | Patch 审计时                     | no-go；生成 contamination finding。  |
| Report Quality Gate        | Replay Report 是否包含原因、证据、diff、失败说明。                       | Report 生成前                    | repair report 或 degraded report。 |
| Export Safety Gate         | 导出内容是否包含敏感上下文或隐藏任务。                                      | 导出前                           | redact / human review / block。   |

### 13.3 Gate 失败后的处理

| 失败类型       | 处理                                          |
| ---------- | ------------------------------------------- |
| 可修复的视图缺失   | repair view compilation。                    |
| Trace 不完整  | partial replay + degraded 标记。               |
| 权限不足       | block 或 redacted view。                      |
| Context 越界 | audit finding + no-go。                      |
| State 直接污染 | no-go + rollback suggestion + human review。 |
| Report 不完整 | regenerate report。                          |
| Export 风险  | redact 或 block。                             |

是否影响 Stage 完成：

```text
normal 模式：不影响业务 Stage 完成。
debug 模式：可暂停 Stage。
replay / audit 模式：可阻止 replay report 通过。
production safety audit 模式：如发现 State 污染，可建议 Controller interrupt 或 terminate。
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 类型                     | 粒度                             |
| ---------------------------- | ------------------------------ |
| Debug Session Created        | session 级                      |
| Debug View Compiled          | view 级                         |
| Breakpoint Hit               | hook point 级                   |
| Debug Command Issued         | command 级                      |
| Replay Session Created       | session 级                      |
| Replay Step Executed         | Stage / Turn / Agent / Event 级 |
| Replay Divergence Detected   | object diff 级                  |
| Context Inspection Performed | invocation 级                   |
| State Diff Generated         | snapshot pair 级                |
| Audit Finding Created        | finding 级                      |
| Report Generated             | artifact 级                     |
| Permission Redaction Applied | field / object 级               |

### 14.2 Replay 如何复现

Replay 必须依赖：

```text
Runtime Manifest
Trace Slice
State Snapshot
Context Snapshot
Memory Snapshot
Permission Snapshot
Random Seed / Model Output Policy
External Tool Mock Policy
Stage / Turn Cursor
```

Replay 模式：

| 模式                    | 说明                                 |
| --------------------- | ---------------------------------- |
| trace-only replay     | 不重新调用 Agent，只按原始 Trace 回放对象链路。     |
| deterministic replay  | 使用固定 mock 或原始 output，验证协议链路。       |
| model-reinvoke replay | 重新调用模型，允许 divergence。              |
| patch-sandbox replay  | 在 sandbox 中应用 Runtime Patch 后对比影响。 |
| branch replay         | 从某个 snapshot fork 出分支执行。           |

### 14.3 Audit 检查什么

| Audit 项            | 检查内容                                                     |
| ------------------ | -------------------------------------------------------- |
| Causality Audit    | 每个 State Patch 是否能追溯到 Action、Event、Message、Agent Output。 |
| Permission Audit   | 每次可见性、Action、Patch、Context 是否经过权限判断。                     |
| Context Audit      | Agent 是否看到了不该看到的信息。                                      |
| State Audit        | 是否存在未授权写入、冲突覆盖、事务缺失。                                     |
| Quality Audit      | Gate 是否在正确位置触发并记录结果。                                     |
| Replay Audit       | Replay 与原始运行是否一致。                                        |
| Degrade Audit      | 降级是否有原因、范围和用户可见说明。                                       |
| Final Output Audit | Final Output 是否可追溯到 Stage Output 和结构化证据。                 |

### 14.4 Trace Record 示例

```yaml
trace_record:
  trace_id: trace_abc
  span_id: span_replay_divergence_001
  parent_span_id: span_replay_step_033
  module_name: debug_view_replay_console
  event_type: replay.divergence_detected
  runtime_mode: replay
  meeting_id: meeting_2026_001
  stage_id: stage_risk_review
  turn_id: turn_02
  related_objects:
    original_event_id: evt_action_validated_101
    replay_event_id: evt_action_validated_101_r
    state_snapshot_before: snapshot_v128
    state_snapshot_after_original: snapshot_v129
    state_snapshot_after_replay: snapshot_v129_r
  decision:
    type: mark_divergence
    severity: warning
    reason: "Replay generated different action confidence score but same state patch."
  permission_decision:
    checked: true
    policy_id: perm_debug_replay_view
    result: allow
  quality_gate:
    requested: true
    gate_id: replay_determinism_gate
    result: warning
  degraded:
    is_degraded: false
    reason: null
  output_refs:
    - diff_report_id: diff_889
  created_at: "2026-06-29T14:32:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                | 处理方式                                                | 是否中断             | 是否降级 | 是否写 Trace | 是否用户可见 |
| --------------- | ----------------------------------- | --------------------------------------------------- | ---------------- | ---- | --------- | ------ |
| 输入缺失            | schema validation                   | 返回 invalid_request；缺什么字段写清楚。                        | 否                | 是    | 是         | 是      |
| 输出不合规           | debug view schema validation        | 重新编译；失败则返回 raw trace refs。                          | 否                | 是    | 是         | 是      |
| Message 无法解析    | Message ref missing 或 parser error  | 标记 protocol_chain_incomplete。                       | 否                | 是    | 是         | 是      |
| Event 无法处理      | Event Service 返回 unhandled          | 展示 unhandled_event；可请求 audit。                       | 视模式              | 是    | 是         | 是      |
| Action 越权       | Permission Runtime 返回 deny          | 标记 unauthorized_action；normal 只展示，audit 可 no-go。    | audit 下可中断       | 是    | 是         | 是      |
| State Patch 冲突  | Conflict Check 结果为 conflict         | 展示冲突链路；Replay 可停在冲突点。                               | debug/replay 可暂停 | 是    | 是         | 是      |
| Context 超预算     | Context metadata 超 limit            | 展示裁剪策略；可请求 context refresh。                         | 否                | 是    | 是         | 是      |
| Memory 写入失败     | Memory Commit 返回失败                  | Debug annotation 写入失败，不影响业务。                        | 否                | 是    | 是         | 是      |
| Quality Gate 失败 | Gate result no-go                   | Replay report 标记失败；production audit 可建议 interrupt。  | 视模式              | 是    | 是         | 是      |
| 并发冲突            | Lock Manager / transaction conflict | Replay 暂停；生成 concurrency finding。                   | debug/replay 可暂停 | 是    | 是         | 是      |
| 权限不足            | Permission deny                     | redacted / block。                                   | 否                | 是    | 是         | 是      |
| Trace 写入失败      | Trace Store error                   | fallback 到 local buffer；严重时 degraded observability。 | 否                | 是    | 是         | 对工程可见  |
| Runtime 超时      | timeout policy                      | Replay abort 或 partial report。                      | Replay 中断        | 是    | 是         | 是      |

---

## 16. 数据结构设计

### 16.1 Debug Session

```yaml
debug_session:
  debug_session_id:
    type: string
    persistence: state-persisted
    description: "调试会话 ID。"
  meeting_id:
    type: string
    persistence: state-persisted
    description: "绑定的 Meeting 实例。"
  runtime_mode:
    type: enum
    values: [debug, audit, test]
    persistence: state-persisted
    description: "调试会话模式。"
  created_by:
    type: string
    persistence: trace-only
    description: "创建者，用于权限审计。"
  view_spec:
    type: DebugViewSpec
    persistence: state-persisted
    description: "当前 Debug View 配置。"
  breakpoints:
    type: Breakpoint[]
    persistence: state-persisted
    description: "断点列表。"
  watch_expressions:
    type: WatchExpression[]
    persistence: state-persisted
    description: "观察表达式列表。"
  permission_snapshot_ref:
    type: string
    persistence: trace-only
    description: "创建会话时的权限快照引用。"
  trace_filter:
    type: object
    persistence: state-persisted
    description: "限定可查询的 Trace 范围。"
  status:
    type: enum
    values: [active, paused, closed, failed]
    persistence: state-persisted
    description: "调试会话状态。"
```

### 16.2 Replay Session

```yaml
replay_session:
  replay_session_id:
    type: string
    persistence: state-persisted
    description: "回放会话 ID。"
  source_meeting_id:
    type: string
    persistence: state-persisted
    description: "原始 Meeting ID。"
  replay_runtime_id:
    type: string
    persistence: runtime-only
    description: "Sandbox Runtime ID。"
  replay_plan:
    type: ReplayPlan
    persistence: state-persisted
    description: "回放计划。"
  cursor:
    type: ReplayCursor
    persistence: state-persisted
    description: "当前回放位置。"
  snapshot_bundle_refs:
    type: string[]
    persistence: trace-only
    description: "State / Context / Memory / Permission 快照引用。"
  original_trace_range:
    type: object
    persistence: state-persisted
    description: "原始 Trace 范围。"
  replay_trace_id:
    type: string
    persistence: trace-only
    description: "Replay 产生的新 Trace ID。"
  divergence_refs:
    type: string[]
    persistence: trace-only
    description: "差异记录引用。"
  report_artifact_ref:
    type: string
    persistence: trace-only
    description: "Replay Report Artifact 引用。"
  status:
    type: enum
    values: [created, running, paused, completed, failed, aborted]
    persistence: state-persisted
    description: "Replay 状态。"
```

### 16.3 Debug View Model

```yaml
debug_view_model:
  view_id:
    type: string
    persistence: runtime-only
    description: "视图 ID，可缓存。"
  meeting_id:
    type: string
    persistence: runtime-only
    description: "对应 Meeting。"
  scope:
    type: enum
    values: [meeting, stage, turn, invocation, message, event, action, patch, state, context, memory]
    persistence: runtime-only
    description: "视图范围。"
  timeline_nodes:
    type: TimelineNode[]
    persistence: runtime-only
    description: "结构化运行时间线节点。"
  protocol_chains:
    type: ProtocolChainView[]
    persistence: runtime-only
    description: "Agent Output 到 State Patch 的链路。"
  state_diff_refs:
    type: string[]
    persistence: trace-only
    description: "相关 State Diff 引用。"
  context_debug_refs:
    type: string[]
    persistence: trace-only
    description: "相关 Context Debug View 引用。"
  redaction:
    type: object
    persistence: runtime-only
    description: "哪些字段因权限被隐藏。"
  warnings:
    type: Warning[]
    persistence: runtime-only
    description: "视图级警告。"
```

### 16.4 Replay Divergence

```yaml
replay_divergence:
  divergence_id:
    type: string
    persistence: trace-only
    description: "差异 ID。"
  replay_session_id:
    type: string
    persistence: trace-only
    description: "所属 Replay Session。"
  divergence_type:
    type: enum
    values: [message_diff, event_diff, action_diff, patch_diff, state_diff, context_diff, gate_diff, output_diff]
    persistence: trace-only
    description: "差异类型。"
  original_ref:
    type: string
    persistence: trace-only
    description: "原始对象引用。"
  replay_ref:
    type: string
    persistence: trace-only
    description: "回放对象引用。"
  severity:
    type: enum
    values: [info, warning, error, no_go]
    persistence: trace-only
    description: "严重程度。"
  explanation:
    type: string
    persistence: trace-only
    description: "差异解释。"
  downstream_impact:
    type: object
    persistence: trace-only
    description: "对 State、Output、Gate 的影响。"
```

---

## 17. API / Interface 设计

| API                             | 输入                                      | 输出                     | 调用方                           | 失败处理                               |
| ------------------------------- | --------------------------------------- | ---------------------- | ----------------------------- | ---------------------------------- |
| `create_debug_session(...)`     | meeting_id、view_spec、permission_context | debug_session          | UI / Test Runner / Controller | 权限不足则 block。                       |
| `compile_debug_view(...)`       | debug_session_id、trace_filter、scope     | debug_view_model       | UI / Controller               | 编译失败则返回 degraded view。             |
| `register_breakpoint(...)`      | debug_session_id、breakpoint_spec        | breakpoint_id          | UI / Test Runner              | schema 错误返回 invalid_breakpoint。    |
| `evaluate_breakpoints(...)`     | runtime_cursor、hook_context             | controller_instruction | Controller                    | 失败则 continue + trace warning。      |
| `inspect_protocol_chain(...)`   | output_ref / message_ref / event_ref    | protocol_chain_view    | UI / Audit Service            | 链路缺失则返回 incomplete_chain。          |
| `inspect_context_view(...)`     | invocation_id、context_ref               | context_debug_view     | UI / Audit Service            | 权限不足则 redacted。                    |
| `create_replay_session(...)`    | meeting_id、trace_range、replay_policy    | replay_session         | UI / Test Runner              | Trace 不完整则 partial_replay 或 block。 |
| `execute_replay_step(...)`      | replay_session_id、step_scope            | replay_step_result     | Replay Orchestrator           | 失败则 pause / abort。                 |
| `compare_snapshots(...)`        | snapshot_a、snapshot_b、diff_policy       | state_diff_report      | Replay / Audit                | 大对象 diff 失败则 summary-only。         |
| `detect_replay_divergence(...)` | original_trace_step、replay_trace_step   | divergence_report      | Replay Orchestrator           | 无法比较则 mark_unknown。                |
| `request_trace_audit(...)`      | trace_slice、audit_policy                | audit_result           | UI / Test Runner / Controller | Gate 失败生成 finding。                 |
| `generate_replay_report(...)`   | replay_session_id、report_policy         | replay_report_artifact | Replay Orchestrator           | 报告不完整则 degraded_report。            |
| `add_debug_annotation(...)`     | trace_id、annotation、author              | annotation_id          | UI / Test Runner              | 写入失败则 local warning。               |

---

## 18. 与不同会议类型的适配

该模块不为每种会议类型重新设计系统，而是通过：

```text
Debug View Template
Replay Policy
Audit Policy
Visibility Policy
Context Inspection Policy
Output Contract
```

进行适配。

| 会议类型   | 该模块的作用                                       | 特殊规则                                          | 输出影响                       |
| ------ | -------------------------------------------- | --------------------------------------------- | -------------------------- |
| 创意推进   | 查看候选创意如何从 Agent 输出进入 candidate store、如何被筛选。  | 重点展示 candidate、assumption、risk、novelty score。 | 帮助解释某个创意为何进入 Stage Output。 |
| 方案评审   | 追踪评审意见、反对意见、证据、决策路径。                         | 强化 claim / evidence / issue / decision 链路。    | 支撑评审报告可审计。                 |
| 红队挑战会议 | 检查 red team 是否看到了允许范围内的信息，挑战是否被转为 issue。     | 强化权限、对抗输出、风险门禁。                               | 影响风险清单和 no-go finding。     |
| 剧情推演   | 回放角色行为、世界事件、时间推进和状态变化。                       | 强化 timeline、branch、world state diff。          | 支撑剧情一致性审计。                 |
| 决策会议   | 追踪候选方案、评分、冲突、最终决策依据。                         | 强化 decision registry、quality gate、evidence。   | 影响 Final Decision 可解释性。    |
| 历史人物扮演 | 检查角色 Agent 是否越过历史认知边界。                       | 强化 knowledge boundary、context inspection。     | 防止角色知道未来事件。                |
| 沙盒推演   | 回放分支 timeline、不同 action 对 world state 的影响。   | 强化 branch replay、snapshot diff。               | 输出分支对比报告。                  |
| 头脑风暴   | 展示 idea generation、clustering、selection 的链路。 | 不过度限制发散，但要记录候选来源。                             | 解释最终创意集合来源。                |
| 小说人物模拟 | 检查人物私有关系统、认知时间线、章节版本上下文。                     | 强化 character knowledge boundary。              | 防止人物 Agent 使用未读章节信息。       |
| 宣发方案评价 | 追踪评价维度、证据、打分、争议点。                            | 强化 scoring trace、claim evidence。              | 支撑评价报告可复核。                 |

最依赖该模块的会议类型：

```text
红队挑战会议
决策会议
沙盒推演
剧情推演
小说人物模拟
历史人物扮演
```

因为这些类型高度依赖：

```text
权限边界
状态一致性
分支回放
证据追溯
角色认知隔离
质量审计
```

---

## 19. 运行示例

### 19.1 正常路径：方案评审会议中查看某个风险结论来源

**输入**

```yaml
request:
  type: inspect_protocol_chain
  meeting_id: meeting_solution_review_001
  stage_id: stage_risk_review
  output_object_ref: risk_item_012
```

**当前 Stage**

```text
stage_risk_review：红队 Agent 对方案候选进行风险审查。
```

**触发原因**

```text
用户想知道 Final Output 中的 “供应链依赖风险” 是从哪里来的。
```

**模块处理过程**

```text
Step 1：根据 risk_item_012 查询 Trace。
Step 2：找到对应 State Patch。
Step 3：向上追溯 Action Proposal。
Step 4：找到 Event：risk_detected。
Step 5：找到 Message：red_team critique message。
Step 6：找到 Agent Output：agent_red_team 第 2 轮输出。
Step 7：检查 Context View：该 Agent 当时看到了候选方案、市场假设和成本数据。
Step 8：检查 Quality Gate：risk item evidence gate 通过。
Step 9：编译 Protocol Chain View。
```

**输出对象**

```yaml
protocol_chain_view:
  final_object: risk_item_012
  chain:
    - agent_output: output_red_team_turn02
    - message: msg_red_team_risk_07
    - event: evt_risk_detected_07
    - action: action_add_risk_item_07
    - state_patch: patch_add_risk_item_012
    - commit: commit_state_v56
  context:
    context_view_id: ctx_red_team_turn02
    visibility_passed: true
  quality_gate:
    gate_id: risk_evidence_gate
    result: pass
```

**对 Controller 的影响**

```text
无。normal inspection 不影响 Stage。
```

**对 State / Memory / Trace 的影响**

```text
State：不变。
Memory：不变。
Trace：新增 debug.view_compiled 记录。
Artifact：可选生成 inspection report。
```

**最终结果**

```text
用户看到该风险结论来自 red_team 的第 2 轮输出，经过 Message → Event → Action → Patch → Commit，全链路合法。
```

---

### 19.2 异常 / 降级路径：Replay 发现某 Agent 看到了未来章节信息

**输入**

```yaml
request:
  type: create_replay_session
  meeting_id: novel_character_sim_008
  trace_range:
    from_stage: stage_character_dialogue
    to_stage: stage_final_output
  replay_policy:
    mode: deterministic
    audit:
      enable_context_boundary_gate: true
```

**当前 Stage**

```text
stage_character_dialogue：用户与“曹操 chapter_020 版本”对话。
```

**触发原因**

```text
测试发现角色回答中出现了 chapter_025 才发生的事件，需要回放排查。
```

**模块处理过程**

```text
Step 1：创建 Replay Session。
Step 2：加载 chapter_020 的 character snapshot 和 context rules。
Step 3：回放 Agent Invocation。
Step 4：检查 Context View。
Step 5：发现 Memory Retrieval 返回了 chapter_025 的事件摘要。
Step 6：触发 Context Boundary Gate。
Step 7：Gate 返回 no-go。
Step 8：生成 Replay Divergence 和 Audit Finding。
Step 9：Replay Report 标记 degraded / failed。
```

**输出对象**

```yaml
audit_finding:
  finding_id: finding_ctx_boundary_001
  severity: no_go
  issue_type: context_boundary_violation
  agent_id: agent_caocao
  expected_boundary: chapter_020
  leaked_memory_ref: memory_event_chapter_025_003
  affected_output_ref: output_caocao_dialogue_009
  recommendation:
    type: fix_context_retrieval_policy
    target: character_memory_retriever
```

**对 Controller 的影响**

```text
如果在 replay/test 模式：Controller 标记 replay failed。
如果在 production audit 模式：Controller 可触发 interrupt 或 human review。
不直接修改原业务 State。
```

**对 State / Memory / Trace 的影响**

```text
State：不改业务 State。
Memory：不删除原 Memory，只生成 finding。
Trace：记录 context_boundary_violation。
Artifact：生成 Replay Report。
```

**最终结果**

```text
系统确认问题不是角色 Agent 自发幻觉，而是 Context Retrieval 越界，把 chapter_025 信息注入了 chapter_020 Agent Context。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

| 能力                          | 说明                                                              |
| --------------------------- | --------------------------------------------------------------- |
| Trace Timeline View         | 按 Meeting → Stage → Turn → Agent Invocation 展示运行时间线。            |
| Protocol Chain View         | 展示 Agent Output → Message → Event → Action → State Patch。       |
| Context Inspection Metadata | 展示 Context View 的 refs、token budget、visibility result，不必展示完整内容。 |
| State Patch Diff Summary    | 展示 Patch 前后变更字段摘要。                                              |
| Basic Replay                | 支持 trace-only replay，不重新调用模型。                                   |
| Basic Breakpoint            | 支持 Stage 前、Agent 调用前、State Commit 前断点。                          |
| Permission Redaction        | Debug View 必须能隐藏无权限字段。                                          |
| Replay Report               | 输出 JSON / Markdown 结构化报告。                                       |
| Trace Record                | 所有 debug / replay 操作写 Trace。                                    |

### 20.2 MVP 可以不做

| 延后能力                  | 原因                                  |
| --------------------- | ----------------------------------- |
| 复杂可视化 DAG             | 前期用表格和 JSON 足够。                     |
| model-reinvoke replay | 非确定性高，先做 trace-only。                |
| branch replay         | 依赖 Timeline / Branch Manager 完整能力。  |
| Runtime Patch sandbox | 依赖 Runtime Patch 与 Impact Analysis。 |
| 自动根因分析                | MVP 可先做规则化 failure explanation。     |
| 大规模并发 replay          | 先支持单 meeting 单 replay session。      |
| 高级 watch expression   | 先支持简单字段断点。                          |

### 20.3 MVP 数据结构

```yaml
mvp_debug_trace_node:
  node_id: string
  node_type: enum(stage, turn, invocation, message, event, action, patch, gate)
  parent_node_id: string
  object_ref: string
  status: enum(started, completed, failed, skipped, degraded)
  timestamp: string
  summary: string

mvp_protocol_chain:
  chain_id: string
  agent_output_ref: string
  message_ref: string
  event_refs: string[]
  action_refs: string[]
  patch_refs: string[]
  commit_refs: string[]
  status: enum(complete, incomplete, failed)

mvp_replay_report:
  replay_session_id: string
  meeting_id: string
  trace_range: object
  replay_mode: trace_only
  completed: boolean
  missing_trace_nodes: string[]
  divergence_count: number
  findings: object[]
  degraded: boolean
  degraded_reason: string
```

### 20.4 MVP Runtime 流程

```text
Runtime 执行
→ 每个关键节点写 Trace
→ Debug View 查询 Trace
→ 编译 Timeline + Protocol Chain
→ 用户选择某个节点 inspect
→ 返回对象引用、摘要、上下文 metadata、patch diff
→ 用户创建 trace-only replay
→ 按 Trace 顺序重放视图
→ 生成 Replay Report
```

### 20.5 MVP 验收标准

| 验收项         | 标准                                                                |
| ----------- | ----------------------------------------------------------------- |
| Stage 可追踪   | 任意 Stage Output 能追溯到 Stage、Turn、Agent、Message、Event、Action、Patch。 |
| Agent 调用可解释 | 任意 Agent Invocation 能看到 invocation reason、context ref、output ref。 |
| State 变更可追溯 | 任意 State Patch 能找到来源 Action 和 commit 结果。                          |
| Context 不裸露 | 无权限用户无法查看隐藏 Task、私有 Context、原始 Memory。                            |
| Replay 可运行  | 对一段 Trace 能执行 trace-only replay 并生成报告。                            |
| 异常可定位       | Message 解析失败、Action 越权、Patch 冲突能在 Debug View 中定位。                 |
| 不污染业务       | Debug / Replay 不直接修改 Meeting / Stage / Agent / Memory 业务 State。   |

---

## 21. 完整版扩展方向

| 方向              | 扩展能力                                                                      |
| --------------- | ------------------------------------------------------------------------- |
| 并发              | 支持并发 Agent Invocation 的时间线合并、lock view、race condition replay。             |
| 分支 Timeline     | 支持从任意 snapshot fork replay 分支，对比不同决策路径。                                   |
| 多候选方案           | 支持 candidate lineage，追踪候选生成、合并、淘汰、胜出原因。                                   |
| 回滚              | 在 replay sandbox 中模拟 rollback，验证 rollback 是否恢复一致状态。                       |
| 权限系统            | 更细粒度字段级 redaction、导出审批、隐藏 prompt 安全检查。                                    |
| 可视化调试           | 时间线图、协议链路图、State diff 图、Context budget 图。                                 |
| Replay          | 支持 deterministic replay、model-reinvoke replay、tool mock replay。           |
| 审计              | 内置 causality audit、permission audit、context boundary audit、quality audit。 |
| 质量门禁            | Replay 后自动触发 Gate，生成 no-go / degraded / repair 建议。                        |
| Memory Commit   | 检查 Memory Commit 是否来源合法、是否污染长期记忆。                                         |
| Trace 压缩        | 对长 Meeting 做 trace summarization、span folding、object ref compaction。      |
| Artifact 管理     | 将 replay report、diff report、audit finding 存入 Artifact Store。              |
| Runtime Patch   | 支持 patch candidate 在 replay sandbox 中验证。                                  |
| Impact Analysis | 对比 patch 前后 Trace、State、Output、Gate 的影响范围。                                |

---

## 22. 工程落地建议

### 22.1 工程定位

推荐定位：

```text
Runtime Component
+ Console Service
+ Trace View Compiler
+ Replay Orchestrator
+ Debug Store
```

不推荐定位为 Agent。

原因：

```text
它不表达观点
不参与会议内容生成
不应该受自然语言 Agent 行为影响
需要强结构化、强权限、强可重复性
```

### 22.2 是否需要独立服务

| 问题          | 建议                                                        |
| ----------- | --------------------------------------------------------- |
| 是否独立服务      | 中大型系统建议独立服务；MVP 可内嵌 runtime modules。                      |
| 是否持久化       | 需要。Debug Session、Replay Session、Report、Annotation 需要持久化。  |
| 是否缓存        | 需要。Debug View Model、Trace Slice、State Diff 可缓存。           |
| 是否事件驱动      | 需要。订阅 Runtime Event，发布 Debug / Replay / Audit Event。      |
| 是否事务        | 业务 State 不需要；Replay State / Debug State 需要轻量事务。           |
| 是否异步        | Replay、diff、audit、report 生成建议异步。                          |
| 是否测试桩       | 必须。需要 fake trace、fake state、fake context、fake permission。 |
| 是否可视化 Debug | MVP 可 JSON / Markdown；完整版做 Console UI。                    |

### 22.3 推荐工程结构

```text
/modules/debug-replay-console/
  index.ts
  types.ts

  runtime-hooks.ts
  debug-session.ts
  replay-session.ts

  view-compiler.ts
  timeline-compiler.ts
  protocol-chain-inspector.ts
  context-inspector.ts
  state-diff.ts

  breakpoint.ts
  watch-expression.ts
  replay-orchestrator.ts
  replay-divergence.ts

  audit-adapter.ts
  permission-adapter.ts
  quality-gate-adapter.ts
  trace-adapter.ts
  artifact-adapter.ts

  policies/
    debug-view-policy.ts
    replay-policy.ts
    redaction-policy.ts
    export-policy.ts

  stores/
    debug-session-store.ts
    replay-session-store.ts
    annotation-store.ts
    view-cache.ts

  schemas/
    debug-session.schema.ts
    replay-session.schema.ts
    debug-view.schema.ts
    replay-report.schema.ts

  tests/
    debug-session.test.ts
    protocol-chain-inspector.test.ts
    context-inspector.test.ts
    trace-only-replay.test.ts
    permission-redaction.test.ts
    state-diff.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                 |
| ----------------------------------------- | ---- | ---------------------------------------------------------------------------------- |
| Stage-driven                              | 是    | Debug / Replay 以 Meeting → Stage → Turn → Invocation 为主时间线，不退化成群聊记录。               |
| Controller 轻量调度                           | 是    | Controller 只调用 hook 并解释 instruction，不内置调试、回放、审计逻辑。                                 |
| Service / Participant 分离                  | 是    | 该模块不是 Participant Agent，也不是会议角色；它是 Runtime Component。                              |
| Agent Output 不直写 State                    | 是    | 只展示 Agent Output 到 Patch 的链路，不允许绕过协议写 State。                                       |
| Message / Event / Action / State Patch 分层 | 是    | Protocol Chain View 明确展示四层对象和转换关系。                                                 |
| Context 动态刷新且不污染                          | 是    | 只检查和展示 Context View；不直接生成业务 Context；展示时做权限裁剪。                                      |
| Permission / Capability 受控                | 是    | Debug、Replay、Export、Context Inspection 全部经过 Permission Runtime。                    |
| Quality Gate 过程化                          | 是    | 支持在 Trace、Context、Protocol Chain、State Mutation、Replay Report 上触发 Gate。            |
| Trace / Replay 可用                         | 是    | 该模块核心目标就是让 Trace 可查询、可视化、可回放、可审计。                                                  |
| Memory Commit 受控                          | 是    | 不写业务 Memory；只写 debug annotation / replay artifact。                                 |
| 可降级、可中断、可回滚                               | 是    | Debug 可 pause / step；Replay 可 abort / partial；State rollback 只在 sandbox 或通过事务模块请求。 |
| 可工程落地                                     | 是    | 给出了 API、数据结构、MVP、目录结构、失败处理和权限模型。                                                   |

---

# 总结

`480_Debug View 与 Replay Console` 的核心不是“展示日志”，而是把 Multi-Agent Meeting Runtime 的每一次运行变成：

```text
可定位
可解释
可回放
可对比
可审计
可测试
可降级
可权限控制
```

它必须严格遵守：

```text
不替代 Controller
不替代 Protocol
不替代 State Pipeline
不替代 Quality Gate
不直接修改业务 State
不暴露无权限上下文
```

它在系统中的最佳定位是：

```text
Runtime Observability + Replay Orchestration + Audit Console
```

MVP 阶段优先实现：

```text
Trace Timeline
Protocol Chain View
Context Metadata Inspection
State Patch Diff Summary
Trace-only Replay
Basic Breakpoint
Permission Redaction
Replay Report
```

完整版再扩展到：

```text
Branch Replay
Model Reinvoke Replay
Runtime Patch Simulation
Impact Analysis
Visual Debug Console
Advanced Audit
Trace Compression
```
