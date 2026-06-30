以下文档基于附件中已归一化的核心原则：系统不是群聊，而是 Stage-driven Runtime；核心原则应被转化为 Policy / Rule / Contract / Gate / Runtime Constraint；Controller 负责调度而不是承载全部判断；质量门禁应贯穿过程而不是只在最终输出阶段。 监督与质控机制中也明确了 Gate 分级、纠偏动作、降级和 Controller 解释结果的边界。

# 320_Runtime Manifest Compiler 设计模块设计文档

## 1. 模块一句话定义

`Runtime Manifest Compiler` 是 Multi-Agent Meeting Runtime 中的**运行清单编译器**，负责把 Meeting Type Template、Stage Template、Agent Registry、Policy、Permission、Quality Gate、Context Rule、Output Contract 等静态配置和实例覆盖项，编译成 Runtime Kernel 与 Meeting Controller 可直接执行的 `Runtime Manifest`，解决“配置很多但运行时不可执行、规则分散且不可追踪”的核心问题。

它不是 Agent，也不是 Controller，而是：

```text
Template / Policy / Registry / Override
→ Runtime Manifest Compiler
→ Executable Runtime Manifest
→ Runtime Kernel / Controller / Stage Runtime / Gateway 执行
```

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Runtime Manifest Compiler 的后果                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- |
| 流程控制问题                        | Meeting Type、Stage、Turn、Agent 调用策略散落在 Controller 中，Controller 必须临时判断下一步怎么跑，导致流程不可预测。                    |
| Agent 输出不可控问题                 | Agent Output Protocol、Normalizer、Message Mapping、Action Mapping 没有统一入口，Agent 输出容易直接被 Controller 当作结论使用。 |
| State 污染问题                    | 不同 Stage、不同 Agent、不同 Action 对 State 的写入规则不一致，容易绕过 Permission / Conflict / Transaction。                  |
| Message / Event / Action 混乱问题 | Message Type、Event Type、Action Type、State Patch Contract 没有统一编译与校验，运行中才发现类型缺失或无法路由。                     |
| Context 污染问题                  | Context View、Visibility Rule、Budget Rule、Cognitive Boundary 没有在运行前固化，Agent 可能拿到过多上下文。                   |
| Trace / Replay 不可用问题          | 每次运行使用的规则、模板、Agent 版本、Gate 版本、权限快照没有固定，Replay 时无法复现。                                                    |
| 质量门禁缺失问题                      | Stage 是否必须经过 Quality Gate、失败如何 repair / degrade / block 不明确，质量检查只能后置。                                   |
| 工程扩展困难问题                      | 新增 Meeting Type、Agent Capability、Message Type、Stage Policy 都要改 Controller 或 Runtime Kernel。             |

简言之，没有该模块，系统虽然有很多“设计原则”和“模板配置”，但它们无法形成一个**可执行、可验证、可回放、可测试的运行时合同**。

### 2.2 它解决的核心矛盾

| 核心矛盾                   | Runtime Manifest Compiler 的解决方式                                                       |
| ---------------------- | ------------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | 编译 Agent Output Contract、Message Schema、Event Mapping、Action Contract，禁止自然语言直达 State。 |
| Agent 自主性 vs 系统可控性     | 把 Agent 可见性、权限、可触发动作、输出格式、调用顺序编译成 Invocation Contract。                                |
| 流程灵活性 vs 状态一致性         | 支持 Meeting Type / Stage Template 扩展，但最终必须落成统一 Runtime Manifest。                       |
| 上下文充分性 vs 认知隔离         | 把 Context Rule、Visibility Rule、Budget Rule、Boundary Rule 编译成 Context View Contract。   |
| 并发执行 vs 事务安全           | 编译 State Write Contract、Lock Scope、Conflict Strategy、Rollback Policy。                 |
| 质量判断 vs Controller 轻量化 | Controller 不内置 Gate 规则，只读取 Manifest 中的 Gate Plan 和失败策略。                               |
| 配置扩展 vs 运行确定性          | 配置可扩展，但运行时使用 Manifest Snapshot 固化版本，支持 Replay。                                        |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                                      |
| ------------------------- | ---: | ------------------------------------------------------- |
| Runtime Kernel 层          |    是 | 向 Kernel 提供本次运行的可执行清单。                                  |
| Controller 层              | 间接属于 | Controller 消费 Manifest，不负责 Manifest 编译。                 |
| Protocol 层                |    是 | 编译 Agent Output、Message、Event、Action、Patch 协议合同。        |
| Message / Event 层         |    是 | 编译 Message Type、Routing、Visibility、Message-to-Event 映射。 |
| Agent Invocation 层        |    是 | 编译 Agent 调用顺序、Context Contract、Capability Contract。     |
| State Management 层        |    是 | 编译可写 State 区域、Patch Schema、Transaction Policy。          |
| Context Management 层      |    是 | 编译 Context View Rule、Budget、Visibility、Boundary。        |
| Memory 层                  |    是 | 编译 Memory Read / Commit Policy。                         |
| Quality Gate 层            |    是 | 编译 Stage / Turn / Output / Patch 的 Gate Plan。           |
| Trace / Audit 层           |    是 | 固化 Manifest Snapshot，支持 Replay Audit。                   |
| Permission / Capability 层 |    是 | 编译权限矩阵、能力矩阵、越权处理策略。                                     |
| Artifact / Object Store 层 |    是 | 编译 Artifact 类型、引用规则、输出对象注册策略。                           |

### 3.2 和系统对象的关系

| 对象                               | 关系                                                                                        |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Meeting 创建、Stage 启动、Runtime Patch 时调用它；之后只按 Manifest 执行。                     |
| Runtime Kernel                   | Kernel 加载 Manifest，验证执行环境、调度循环、事务策略、Trace 策略。                                             |
| Stage Runtime                    | 消费 Stage Manifest：stage input、output、completion、gate、agent selection、turn policy。         |
| Turn Runtime                     | 消费 Turn Manifest：轮次上限、停止条件、收敛策略、每轮输出合同。                                                   |
| Agent Invocation Gateway         | 消费 Agent Invocation Manifest：agent list、capability、context contract、output protocol。      |
| Agent Output Normalizer          | 消费 Output Normalization Contract：允许字段、消息映射、不可解析处理。                                        |
| Message System                   | 消费 Message Manifest：message schema、routing、visibility、message-to-event mapping。           |
| Event Service                    | 消费 Event Manifest：event type、priority、subscription、interrupt policy、event-to-action rule。 |
| Action Pipeline                  | 消费 Action Manifest：allowed actions、validation、permission、action-to-patch mapping。         |
| State Management Agent           | 消费 State Patch Manifest：patch schema、write scope、transaction、rollback、conflict policy。    |
| Memory System                    | 消费 Memory Manifest：read policy、commit policy、ttl、long-term / temporary 分层。                |
| Context Manager                  | 消费 Context Manifest：visibility、budget、refresh trigger、boundary rules。                     |
| Quality Gate Arbiter             | 消费 Gate Manifest：gate list、level、executor、threshold、failure handling。                     |
| Trace Replay Audit               | 消费 Manifest Snapshot 和 compile trace，用于复现与审计。                                             |
| Permission Runtime               | 消费 Permission Manifest：capability matrix、role policy、service privileges。                  |
| Artifact Store / Object Registry | 消费 Artifact Manifest：artifact schema、object refs、claim/evidence/decision/risk 注册规则。       |

---

## 4. 模块核心职责

| 职责                            | 说明                                                            | 输入                                             | 输出                                   | 触发时机                   | 下游影响                              |
| ----------------------------- | ------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------ | ---------------------- | --------------------------------- |
| Meeting Template 编译           | 将 Meeting Type Template、Instance Override 编译为本次会议可执行 Manifest | meeting_type, template, overrides              | meeting_runtime_manifest             | Meeting 创建时            | 决定会议能否启动                          |
| Stage Contract 编译             | 编译每个 Stage 的目标、输入、输出、完成条件、失败策略                                | stage_templates, principle_set                 | stage_manifest_list                  | Meeting 创建 / Stage 启动前 | 影响 Stage 是否可启动和如何完成               |
| Turn Policy 编译                | 编译 Turn Mode 的轮次、停止条件、收敛策略、每轮输出                               | turn_policy_config                             | turn_manifest                        | Turn Mode Stage 启动前    | 控制 Turn Runtime，防止自由群聊            |
| Agent Invocation Contract 编译  | 编译每个 Stage 可调用 Agent、调用顺序、输入约束、输出协议                           | agent_registry, stage_manifest                 | invocation_manifest                  | Stage 启动前 / Agent 调用前  | 影响 Gateway 调用与 Context 生成         |
| Protocol Mapping 编译           | 编译 Agent Output → Message → Event → Action → Patch 的映射链       | protocol_config, message_schema, action_schema | protocol_manifest                    | Meeting 创建 / 协议更新时     | 防止输出直写 State                      |
| Permission / Capability 编译    | 编译 Agent、Service、Runtime 的权限矩阵和能力约束                           | permission_policy, capability_registry         | permission_manifest                  | Meeting 创建 / Agent 加入时 | 阻断越权 Action 和不可见 Context          |
| Context Contract 编译           | 编译 Context View、Visibility、Budget、Boundary、Refresh Trigger    | context_policy, memory_policy, visibility_rule | context_manifest                     | Stage 启动前 / Agent 调用前  | 防止上下文污染                           |
| State Write Contract 编译       | 编译可写 State 区域、Patch Schema、Transaction、Rollback               | state_schema, patch_policy                     | state_manifest                       | Meeting 创建 / Stage 启动前 | 影响 State Patch Pipeline           |
| Quality Gate Plan 编译          | 编译每个 Stage / Turn / Output / Patch 的 Gate、等级、失败策略             | quality_policy, stage_contract                 | gate_manifest                        | Stage 启动前 / Output 前   | 影响 repair、degrade、block、terminate |
| Memory Policy 编译              | 编译 Memory Read、Commit、TTL、长期/临时写入策略                           | memory_config, output_contract                 | memory_manifest                      | Meeting 创建 / Stage 完成前 | 决定哪些内容进入 Memory                   |
| Trace / Replay Contract 编译    | 编译需要保存的输入快照、输出快照、决策原因、权限判断                                    | trace_policy, audit_policy                     | trace_manifest                       | Meeting 创建时            | 支持 Replay Audit                   |
| Artifact / Object Contract 编译 | 编译 claim、evidence、assumption、decision、risk、candidate 等对象注册规则  | artifact_schema, output_schema                 | artifact_manifest                    | Stage 输出前 / Final 输出前  | 影响结构化输出和 Object Registry          |
| Manifest 校验与冻结                | 校验 Manifest 完整性、版本、依赖、冲突，并冻结运行快照                              | draft_manifest                                 | compiled_manifest, validation_report | Meeting 启动前            | 决定可启动 / 需修复 / 终止                  |
| Runtime Patch 增量编译            | 当用户添加 Participant Agent 或调整流程参数时，编译增量 Manifest Patch          | runtime_patch_request, current_manifest        | manifest_patch                       | 运行中变更时                 | 影响后续 Stage，不回写已完成 Stage           |

---

## 5. 模块不负责什么

| 不负责事项              | 应由谁负责                                               | 边界说明                                    |
| ------------------ | --------------------------------------------------- | --------------------------------------- |
| 不负责主持会议流程          | Meeting Controller                                  | Compiler 只生成 Manifest，不执行 Stage 跳转。     |
| 不负责直接调用 Agent      | Agent Invocation Gateway / Controller               | Compiler 只声明谁可被调用、怎么调用。                 |
| 不负责解释自然语言内容        | Agent Output Normalizer / Service Agent             | Compiler 提供 schema 和 mapping，不做内容理解主体。  |
| 不负责直接修改 State      | State Management Agent / State Transaction Pipeline | Compiler 只定义 Patch 合同和权限规则。             |
| 不负责执行 Quality Gate | Quality Gate Arbiter / Quality Check Executor       | Compiler 定义 Gate Plan，不直接评分。            |
| 不负责 Memory 检索与写入   | Memory System                                       | Compiler 定义 Read / Commit Policy。       |
| 不负责生成最终报告          | Output Generator / Final Output Runtime             | Compiler 定义 Output Contract。            |
| 不负责业务知识判断          | Domain Service Agent / Knowledge Service            | Compiler 不判断“史实是否正确”或“方案是否优秀”。          |
| 不负责运行时临场裁决         | Runtime Kernel / Controller / Arbiter               | Compiler 可返回 block/degrade 建议，但不直接终止流程。 |
| MVP 不负责复杂优化        | 后续 Optimization Layer                               | 如自动并行计划、成本优化、跨会议学习可延后。                  |

关键边界：

```text
Compiler = 把配置编译为可执行合同
Controller = 按合同调度
Runtime Kernel = 按合同保证运行一致性
Service Agent = 按合同执行解析、质控、状态更新、输出整理
Participant Agent = 按合同参与会议
```

---

## 6. 核心概念与数据对象

| 概念                  | 定义                                             | 作用                            | 生命周期               |  是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ------------------- | ---------------------------------------------- | ----------------------------- | ------------------ | ---------: | ---------: | ---------: | -----: |
| Runtime Manifest    | 本次 Meeting 的完整可执行运行清单                          | Runtime 执行依据                  | Meeting 生命周期       |       是，引用 |          否 |          是 |  管理员可见 |
| Manifest Draft      | 编译中间态                                          | 校验、冲突检测                       | 编译期间               |          否 |          否 |          是 |      否 |
| Manifest Snapshot   | 冻结后的 Manifest 版本                               | Replay / Audit                | 长期保存               | 是，hash/ref |          否 |          是 |  管理员可见 |
| Stage Manifest      | 单个 Stage 的可执行合同                                | Stage Runtime 执行依据            | Stage 生命周期         |          是 |          否 |          是 |   部分可见 |
| Turn Manifest       | Turn Mode 的轮次与收敛合同                             | Turn Runtime 执行依据             | Turn Mode Stage    |          是 |          否 |          是 |   部分可见 |
| Invocation Manifest | Agent 调用合同                                     | Gateway 调用依据                  | Stage / Invocation |          是 |          否 |          是 |      否 |
| Protocol Manifest   | Output / Message / Event / Action / Patch 映射合同 | 协议链路执行依据                      | Meeting 生命周期       |          是 |          否 |          是 |      否 |
| Permission Manifest | 权限与能力矩阵                                        | 越权检查                          | Meeting 生命周期       |          是 |          否 |          是 |      否 |
| Context Manifest    | Context View 生成规则                              | 防止上下文污染                       | Stage / Invocation |          是 |          否 |          是 |      否 |
| State Manifest      | State Schema、Patch、Transaction、Rollback 合同     | 受控写 State                     | Meeting 生命周期       |          是 |          否 |          是 |      否 |
| Gate Manifest       | Quality Gate 执行计划                              | 过程质量控制                        | Stage / Output     |          是 |          否 |          是 |   部分可见 |
| Memory Manifest     | Memory 读取与提交策略                                 | 控制 Memory 污染                  | Meeting 生命周期       |          是 |     是，策略摘要 |          是 |      否 |
| Artifact Manifest   | Artifact / Object 注册规则                         | 支持结构化输出                       | Meeting 生命周期       |          是 |          否 |          是 |   部分可见 |
| Compile Report      | 编译结果报告                                         | 给 Controller 判断是否可启动          | 编译完成后              |          是 |          否 |          是 |  管理员可见 |
| Compile Error       | 编译错误                                           | 阻断、修复或降级                      | 编译期间               |       是，摘要 |          否 |          是 |   部分可见 |
| Manifest Patch      | 运行中增量变更合同                                      | 支持动态 Participant Agent / 参数调整 | Patch 生命周期         |          是 |          否 |          是 |  管理员可见 |
| Manifest Lock       | Manifest 冻结锁                                   | 防止运行中非法变更                     | Meeting / Stage    |          是 |          否 |          是 |      否 |

对象层级建议：

```text
RuntimeManifest
  ├─ meeting_contract
  ├─ stage_manifests[]
  │   ├─ stage_contract
  │   ├─ turn_manifest?
  │   ├─ invocation_manifest
  │   ├─ context_manifest
  │   ├─ gate_manifest
  │   └─ output_contract
  ├─ protocol_manifest
  ├─ permission_manifest
  ├─ state_manifest
  ├─ memory_manifest
  ├─ artifact_manifest
  ├─ trace_manifest
  └─ compile_report
```

---

## 7. 输入与输出设计

### 7.1 输入

Runtime Manifest Compiler 接收两类输入：

```text
A. 编译期输入：用于生成完整 Runtime Manifest
B. 运行期输入：用于增量编译、校验当前执行点、生成 Manifest Patch
```

| 输入                    | 类型       | 说明                                                             |
| --------------------- | -------- | -------------------------------------------------------------- |
| meeting_id            | required | 当前 Meeting Instance 标识。                                        |
| meeting_type          | required | 决定使用哪个 Meeting Type Template。                                  |
| meeting_type_template | required | Meeting 的静态模板：默认 Stage、Agent、Goal、Policy。                      |
| stage_id              | optional | 增量编译某个 Stage 时使用。                                              |
| turn_id               | optional | Turn Mode 增量校验时使用。                                             |
| agent_id              | optional | Agent 加入或 Agent 调用前编译 Invocation Contract 时使用。                 |
| invocation_reason     | optional | 例如 stage_required、repair_required、user_added_agent。            |
| current_state         | optional | 当前 Meeting / Stage / Turn / Agent / Context / Output State 快照。 |
| current_context_view  | optional | 用于检查 Context Contract 是否越界。                                    |
| latest_agent_output   | optional | 不直接解释内容，只用于协议合同匹配校验。                                           |
| latest_message        | optional | 用于增量检查 Message Mapping / Routing 合同。                           |
| latest_event          | optional | 用于检查 Event 是否有订阅和处理策略。                                         |
| action_proposal       | optional | 用于校验 Action 是否有合同、权限、Patch Mapping。                            |
| state_patch_proposal  | optional | 用于校验 Patch 是否符合 State Manifest。                                |
| permission_snapshot   | required | 权限与能力注册快照。                                                     |
| memory_snapshot       | optional | 用于 Memory Read / Commit Policy 编译。                             |
| trace_context         | required | 当前 trace_id、parent_trace_id、manifest_version。                  |
| instance_overrides    | optional | 用户创建前可调整 Agent、Goal、参数。                                        |
| runtime_patch_request | optional | 运行时变更请求，如新增 Participant Agent。                                 |
| registry_snapshots    | required | Agent Registry、Tool Registry、Artifact Schema、Policy Registry。  |

### 7.2 输出

| 输出                      | 类型               | 说明                                                                                 |
| ----------------------- | ---------------- | ---------------------------------------------------------------------------------- |
| controller_instruction  | runtime decision | 告诉 Controller 可启动、需修复、阻断、降级、重编译、等待人工审查。                                            |
| runtime_decision        | enum             | `compiled` / `compiled_with_warning` / `blocked` / `requires_repair` / `degraded`. |
| normalized_object       | optional         | 对 Manifest Draft 内对象进行规范化后的结果，不用于 Agent 输出内容修复。                                    |
| message                 | optional         | 仅生成 system/control 类型消息，如 manifest.compile_failed。                                 |
| event                   | optional         | 发布 manifest.compiled、manifest.compile_failed、manifest.patch_applied。               |
| action_proposal         | optional         | 例如 request_repair_manifest、freeze_manifest、apply_manifest_patch。                   |
| state_patch_proposal    | optional         | 写入 manifest_ref、compile_status、degraded_flags 等。                                   |
| context_refresh_request | optional         | 当 Manifest Patch 影响 Context 时请求刷新。                                                 |
| quality_gate_request    | optional         | 当编译需要调用 Gate 检查 Manifest 完整性时生成。                                                   |
| memory_commit_request   | optional         | 通常只提交严重降级、结构化决策、长期可复用配置摘要。                                                         |
| trace_record            | required         | 记录编译输入 hash、输出 hash、决策原因、失败原因。                                                     |
| audit_result            | optional         | Replay / Debug 时输出 Manifest 是否一致。                                                  |
| user_visible_summary    | optional         | 面向用户的简短说明，例如“该会议已降级，因为缺少证据源”。                                                      |

---

## 8. Runtime 执行流程

### 8.1 完整执行流程

#### Step 1：Controller / Runtime Kernel 发起编译请求

输入：

```text
meeting_id
meeting_type
template_refs
instance_overrides
registry_snapshots
permission_snapshot
trace_context
```

处理：

```text
创建 Manifest Draft
加载模板、策略、Schema、Agent Registry、Permission Registry
记录 compile.start trace
```

输出：

```text
manifest_draft
compile_trace_id
event: manifest.compile_started
```

失败处理：

```text
模板缺失 → blocked
Registry 缺失 → blocked
非关键策略缺失 → degraded / warning
```

#### Step 2：解析 Meeting Type Template 与 Instance Override

输入：

```text
meeting_type_template
user_overrides
default_policy
```

处理：

```text
合并默认配置与实例覆盖
检查 Goal 是否可修改
检查 Service Agent 是否固定
检查 Participant Agent 是否允许动态加入
```

输出：

```text
meeting_contract
effective_override_report
```

失败处理：

```text
非法覆盖 Service Agent → block override
Goal 已启动后被修改 → reject patch
```

#### Step 3：编译 Stage Manifest

输入：

```text
stage_templates
meeting_contract
principle_set
```

处理：

```text
逐个 Stage 编译：
- stage_goal
- input_contract
- output_contract
- completion_contract
- failure_policy
- next_stage_policy
- allowed_interrupts
```

输出：

```text
stage_manifest_list
stage_contract_validation_report
```

失败处理：

```text
Stage 缺少 completion_contract → blocked
非 Final Stage 缺 output_contract → warning / repair
Final Stage 缺 final_output_contract → blocked
```

#### Step 4：编译 Turn Manifest

输入：

```text
turn_mode_stages
turn_policy_config
```

处理：

```text
编译轮次上限、停止条件、收敛策略、每轮输出、消息可见性
```

输出：

```text
turn_manifest
```

失败处理：

```text
Turn Mode 无停止条件 → blocked
Turn Mode 无收敛策略 → degraded 或 blocked，取决于 Stage 类型
```

#### Step 5：编译 Agent Invocation Manifest

输入：

```text
agent_registry
stage_agent_match_rule
capability_registry
```

处理：

```text
确定每个 Stage 可调用 Agent
绑定 Speaking Strategy
绑定 Agent Context Contract
绑定 Output Protocol
绑定 Capability Check
```

输出：

```text
invocation_manifest
```

失败处理：

```text
必需 Agent 缺失 → blocked / degraded
Participant Agent 能力不足 → skip agent
Service Agent 缺失 → blocked
```

#### Step 6：编译协议链路 Manifest

输入：

```text
output_protocol_config
message_schema
event_schema
action_schema
patch_schema
```

处理：

```text
编译：
Agent Output → Normalized Output
Normalized Output → Message
Message → Event
Event → Action Proposal
Action Proposal → State Patch Proposal
```

输出：

```text
protocol_manifest
```

失败处理：

```text
Action 无 Patch Mapping → block action
Message Type 未映射 base type → blocked
非法自定义 Message Type → repair / blocked
```

#### Step 7：编译 Context / Permission / State / Memory / Gate Manifest

输入：

```text
context_policy
permission_policy
state_schema
memory_policy
quality_policy
```

处理：

```text
生成 Context View Contract
生成 Capability Matrix
生成 State Write Contract
生成 Memory Commit Policy
生成 Quality Gate Plan
```

输出：

```text
context_manifest
permission_manifest
state_manifest
memory_manifest
gate_manifest
```

失败处理：

```text
权限冲突 → block
State Patch 无事务策略 → block
Gate Executor 缺失 → degraded / human_review
```

#### Step 8：编译 Artifact / Trace / Replay Manifest

输入：

```text
artifact_schema
object_registry_policy
trace_policy
audit_policy
```

处理：

```text
声明 claim/evidence/assumption/decision/risk/candidate 对象注册规则
声明 Manifest Snapshot 保存策略
声明 Replay 所需快照范围
```

输出：

```text
artifact_manifest
trace_manifest
```

失败处理：

```text
Trace Store 不可用 → warning / degraded
Replay 必需字段缺失 → blocked for replay, not necessarily blocked for runtime
```

#### Step 9：Manifest Validation 与 Freeze

输入：

```text
manifest_draft
all_validation_reports
```

处理：

```text
完整性校验
依赖校验
版本校验
权限校验
循环引用检测
Stage 可达性检测
Final Output 可达性检测
```

输出：

```text
compiled_runtime_manifest
manifest_hash
compile_report
controller_instruction
```

失败处理：

```text
hard error → blocked
soft error → compiled_with_warning
non-critical missing → degraded
```

#### Step 10：提交 State Patch、Trace、Event

输入：

```text
compiled_manifest
compile_report
trace_context
```

处理：

```text
生成 state_patch_proposal
提交 manifest_ref / manifest_hash / compile_status
写 trace
发布 event
返回 Controller
```

输出：

```text
state_patch_proposal
trace_record
event: manifest.compiled
controller_instruction
```

是否同步：

```text
Meeting 创建时：同步，必须完成后才能启动
Stage 启动前：同步校验，必要时增量编译
运行中 Manifest Patch：同步编译 + 事务提交
Replay Audit：可异步
可视化分析：可异步
```

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ compile_runtime_manifest(request)
→ Load Template / Registry / Policy
→ Build Manifest Draft
→ Compile Stage / Turn / Invocation / Protocol / State / Context / Gate
→ Validate Dependencies / Permission / Output Contract
→ Freeze Manifest Snapshot
→ Emit Event / State Patch / Trace
→ Return Controller Instruction
→ Controller starts or blocks Meeting / Stage
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                      |    是否调用 | 目的                                                         |
| ----------------------- | ------: | ---------------------------------------------------------- |
| Meeting 创建时             |      必须 | 生成完整 Runtime Manifest。                                     |
| Runtime Manifest 编译时    |      必须 | 解析模板、策略、权限、协议、Stage Contract。                              |
| Stage 启动前               |      必须 | 校验 Stage Manifest 是否仍有效，必要时增量编译。                           |
| Agent 调用前               | 可选 / 推荐 | 获取 Invocation Contract、Context Contract、Output Contract。   |
| Agent 输出后               |      可选 | 检查输出是否有对应协议链路，不做内容解释。                                      |
| Message 生成后             |      可选 | 检查 Message Routing / Visibility 是否有效。                      |
| Event 进入队列后             |      可选 | 检查 Event 是否有订阅和处理策略。                                       |
| Action 生成后              |      必须 | 检查 Action 是否有权限和 Patch Mapping。                            |
| State Patch 提交前         |      必须 | 检查 Patch 是否符合 Manifest 的 State Write Contract。             |
| Stage 完成前               |      必须 | 校验 Output Contract、Gate Contract、Completion Contract。      |
| Final Output 前          |      必须 | 校验 Final Output Contract、Artifact Contract、Trace Contract。 |
| Interrupt 发生时           |      必须 | 查找 Interrupt Policy 与可跳转 Stage。                            |
| Replay / Debug 时        |      必须 | 使用 Manifest Snapshot 复现运行合同。                               |
| 运行中添加 Participant Agent |      必须 | 生成 Manifest Patch。                                         |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
compile_request:
  request_id: "compile_req_001"
  meeting_id: "meeting_123"
  meeting_type: "decision_meeting"
  compile_mode: "full"
  reason: "meeting_created"

  template_refs:
    meeting_type_template_id: "tpl_decision_v3"
    stage_template_ids:
      - "stage_problem_framing_v2"
      - "stage_option_generation_v2"
      - "stage_risk_review_v1"
      - "stage_final_decision_v2"

  instance_overrides:
    goal: "选择 Q3 产品路线"
    participant_agents:
      - "pm_agent"
      - "engineering_agent"
      - "market_agent"
    flow_params:
      max_turns_per_stage: 3

  snapshots:
    permission_snapshot_id: "perm_snap_2026_0629_001"
    agent_registry_snapshot_id: "agent_reg_001"
    policy_registry_snapshot_id: "policy_reg_001"
    state_schema_snapshot_id: "state_schema_001"

  current_state_ref:
    meeting_state_ref: null
    stage_state_ref: null

  trace_context:
    trace_id: "trace_compile_001"
    parent_trace_id: null
    replay_mode: false
```

### 9.3 它返回什么结果：YAML 示例

```yaml
compile_result:
  request_id: "compile_req_001"
  meeting_id: "meeting_123"
  manifest_id: "manifest_meeting_123_v1"
  manifest_hash: "sha256:8bc9..."
  runtime_decision: "compiled_with_warning"

  controller_instruction:
    type: "start_meeting_allowed"
    allowed: true
    warnings:
      - code: "OPTION_STAGE_MIN_CANDIDATE_WARNING"
        message: "方案生成阶段建议至少生成 3 个候选项；当前模板最低值为 2。"
    required_actions_before_start: []

  compiled_refs:
    runtime_manifest_ref: "object://manifest/meeting_123/v1"
    stage_manifest_refs:
      - "object://manifest/meeting_123/stage_problem_framing"
      - "object://manifest/meeting_123/stage_option_generation"
    permission_manifest_ref: "object://manifest/meeting_123/permission"
    protocol_manifest_ref: "object://manifest/meeting_123/protocol"

  emitted_events:
    - event_type: "manifest.compiled"
      event_id: "evt_manifest_compiled_001"

  state_patch_proposal:
    patch_type: "manifest_ref_update"
    target: "meeting_state.runtime_manifest"
    value:
      manifest_id: "manifest_meeting_123_v1"
      manifest_hash: "sha256:8bc9..."
      status: "compiled_with_warning"

  trace_record_ref: "trace://compile/001"
```

### 9.4 Controller 如何解释它的结果

| 模块返回结果                    | Controller 行为                                        |
| ------------------------- | ---------------------------------------------------- |
| `compiled`                | 启动 Meeting 或 Stage。                                  |
| `compiled_with_warning`   | 启动，但写入 warning / degraded 观察项。                       |
| `requires_repair`         | 暂停启动，调用配置修复流程或返回产品配置错误。                              |
| `blocked`                 | 阻止 Meeting / Stage 启动，记录 Trace，返回用户可见摘要。             |
| `degraded`                | 启动降级路径，并把 degraded 标记传给 Stage Output / Final Output。 |
| `manifest_patch_ready`    | 进入 State Transaction，应用 Manifest Patch。              |
| `manifest_patch_rejected` | 拒绝运行时变更，不影响当前流程。                                     |
| `requires_human_review`   | 暂停相关 Stage 或变更，进入人工审查事件。                             |
| `recompile_required`      | Controller 调用增量或全量重编译。                               |
| `replay_mismatch`         | Replay Audit 标记不可复现或需人工审计。                           |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                                  |
| ----------------------- | ----------------------------------------------------------------------------------- |
| 是否读取 Message            | 读取 Message Schema、Message Type Registry、Routing Policy；运行时可读取 latest_message 做合同校验。 |
| 是否生成 Message            | 可以生成 system/control message，如 `manifest.compile_warning`，但不生成 Participant Message。  |
| 是否修改 Message            | 不修改已产生 Message；只定义 Message Normalization Contract。                                  |
| 是否决定 Message Routing    | 编译 Routing Rule，但运行时由 Message System 执行。                                            |
| 是否影响 Message Visibility | 编译 Visibility Rule，Context Manager / Message System 执行。                             |
| 是否影响 Message-to-Event   | 编译 Message-to-Event Mapping，Message-to-Event Service 执行。                            |

Compiler 的核心约束：

```text
任何自定义 Message Type 必须映射到系统 Base Message Type。
任何 Message 要触发 Event，必须存在 Manifest 中声明的 mapping。
Message 不能直接触发 State Patch，必须经过 Event / Action 层。
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                                        |
| --------------------- | --------------------------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 订阅 `meeting.created`、`stage.start.requested`、`manifest.patch.requested`、`runtime.replay.requested` 等系统事件。 |
| 是否发布 Event            | 发布 `manifest.compile_started`、`manifest.compiled`、`manifest.compile_failed`、`manifest.patch_compiled`。    |
| 是否阻断 Event            | 不直接阻断 Event Queue，但可返回 `event_unhandled_by_manifest` 给 Event Service，由 Controller 决定 block / degrade。     |
| 是否重排 Event            | 不重排事件，只编译 Event Priority / Interrupt Policy。                                                              |
| 是否触发 Interrupt        | 当发现事件无处理策略或事件越权时，生成 `interrupt.requested` 的 Action Proposal。                                              |
| 是否交给 Event Service 处理 | 是，Event 的排队、分发、订阅执行由 Event Service 负责。                                                                    |

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                        |
| -------------------------------------- | ------------------------------------------------------------------------- |
| 是否生成 Action                            | 可生成系统 Action Proposal，如 `apply_manifest_patch`、`request_manifest_repair`。 |
| 是否校验 Action                            | 校验 Action Type 是否注册、是否有权限、是否有 Patch Mapping。                              |
| 是否将 Event 转为 Action                    | 不执行转换，只编译 Event-to-Action Rule。                                           |
| 是否判断 Action 是否越权                       | 编译时检查能力矩阵；运行时可做合同校验，最终由 Permission Runtime 判定。                            |
| 是否决定 Action 是否可进入 State Patch Pipeline | 返回 allow / reject / require_permission_check，不直接提交。                       |

Action 进入 Pipeline 的条件：

```text
Action Type exists
+ Event source allowed
+ Actor capability allowed
+ Permission Manifest allows
+ Patch Mapping exists
+ Quality Gate requirement known
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                                |
| ------------------ | --------------------------------------------------------------------------------- |
| 是否生成 Patch         | 生成 Manifest 相关 State Patch Proposal，如 manifest_ref、compile_status、degraded_flags。 |
| 是否校验 Patch         | 校验 Patch 是否符合 State Manifest 和 Patch Schema。                                      |
| 是否合并 Patch         | 不合并业务 Patch；只可合并 Manifest Patch Draft。                                            |
| 是否回滚 Patch         | 不执行 rollback；声明 rollback_policy，由 Transaction Manager 执行。                         |
| 是否触发 Transaction   | 对 Manifest Patch、manifest_ref_update 必须触发事务。                                      |
| 是否写入 Meeting State | 不直接写，提交 Patch Proposal。                                                           |
| 是否写入 Stage State   | 编译 Stage Manifest 后可提交 stage_manifest_ref Patch Proposal。                         |
| 是否写入 Turn State    | Turn Mode 编译后可提交 turn_manifest_ref。                                               |
| 是否写入 Agent State   | Agent 动态加入时可提交 agent_invocation_contract_ref。                                     |
| 是否写入 Context State | 仅提交 context_manifest_ref，不写 Context 内容。                                           |
| 是否写入 Memory State  | 仅提交 memory_policy_ref，不写 Memory 内容。                                               |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

Runtime Manifest Compiler 不直接生成每次 Agent 调用的完整 Context View，但它编译 `Context View Contract`。

| 问题                         | 设计                                                                                             |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是，编译 refresh trigger：stage_start、turn_end、message_committed、state_patch_committed、agent_added。 |
| 是否生成 Context View          | 不生成实际 Context View；Context Manager 依据 Manifest 生成。                                             |
| 是否裁剪上下文                    | 不直接裁剪；编译裁剪规则：scope、visibility、budget、evidence requirement。                                     |
| 是否使用 Context Budget        | 是，编译每个 Stage / Agent 的 budget limit 和优先级。                                                      |
| 是否依赖 Visibility Permission | 是，Visibility Rule 必须进入 Context Manifest。                                                       |
| 是否防止信息越界                   | 是，通过 cognitive / historical / evidence / permission boundary contract。                         |
| 是否影响 Agent Invocation      | 是，Gateway 必须拿到 Context Contract 后才能调用 Agent。                                                   |

Context Contract 示例：

```yaml
context_contract:
  stage_id: "risk_review"
  agent_id: "market_agent"
  visible_scopes:
    - "meeting.goal"
    - "stage.current_input"
    - "public_messages"
    - "approved_evidence"
  forbidden_scopes:
    - "hidden_task"
    - "private_agent_state"
    - "future_stage_outputs"
  budget:
    max_tokens: 6000
    priority:
      - "stage_goal"
      - "latest_stage_output"
      - "relevant_evidence"
      - "summarized_history"
  boundary:
    evidence_required: true
    cognitive_boundary: false
    historical_boundary: false
```

### 11.2 Memory

| 问题                   | 设计                                                        |
| -------------------- | --------------------------------------------------------- |
| 读取哪些 Memory          | 读取 meeting_type 相关策略记忆、历史运行质量摘要、用户配置偏好、长期可复用规则。           |
| 写入哪些 Memory          | 通常不写业务内容；可请求写入严重降级原因、长期可复用的配置修复摘要。                        |
| 哪些只进临时 Memory        | 编译 warning、非关键缺失、Stage 临时约束。                              |
| 哪些进入长期 Memory        | 会议类型级别的稳定配置改进建议、反复出现的配置错误。                                |
| 哪些只进入 Trace          | 编译输入快照、完整 Manifest Draft、权限矩阵、版本 hash、失败细节。               |
| Memory Commit 时机     | Manifest 编译完成后、Stage 完成后若有 Manifest Patch、Replay Audit 后。 |
| Memory Commit 失败是否降级 | 是。Memory Commit 失败不阻止 Meeting 启动，但必须写 degraded 标记和 Trace。 |

原则：

```text
Compiler 的 Manifest Snapshot 进入 Trace / Object Store；
Manifest 引用进入 State；
业务长期记忆由 Memory System 决定；
临时编译中间态不进入 Memory。
```

---

## 12. 和 Permission / Capability 的关系

Runtime Manifest Compiler 必须和 Permission Runtime 强绑定，但不替代 Permission Runtime。

### 12.1 权限设计

| 操作                              | 所需权限                                        | 失败处理                             |
| ------------------------------- | ------------------------------------------- | -------------------------------- |
| 编译 Meeting Manifest             | `runtime.compile_manifest`                  | block meeting start              |
| 读取 Meeting Type Template        | `template.read`                             | block                            |
| 读取 Agent Registry               | `agent_registry.read`                       | block                            |
| 读取 Service Agent Capability     | `capability.read_service`                   | block                            |
| 读取 Participant Agent Capability | `capability.read_participant`               | degraded / skip agent            |
| 编译 Permission Manifest          | `permission.compile`                        | block                            |
| 编译 Context Visibility           | `context_policy.compile`                    | block                            |
| 编译 State Patch Contract         | `state_schema.read`, `patch_policy.compile` | block                            |
| 生成 State Patch Proposal         | `state_patch.propose`                       | block                            |
| 应用 Manifest Patch               | `manifest.patch.apply`                      | transaction required；失败 rollback |
| 添加 Participant Agent            | `agent.participant.add`                     | reject patch                     |
| 修改 Service Agent                | `agent.service.modify`                      | block，MVP 默认禁止                   |
| 编译 Quality Gate Plan            | `quality_gate.compile`                      | degraded / human_review          |
| 读取 Memory Policy                | `memory_policy.read`                        | degraded                         |
| 写 Trace                         | `trace.write`                               | degraded；严重模式 block              |
| Replay 使用 Manifest Snapshot     | `manifest.snapshot.read`                    | block replay                     |

### 12.2 Capability 检查

Compiler 编译以下能力矩阵：

```text
Agent Capability:
- can_speak
- can_generate_candidate
- can_evaluate
- can_request_action
- can_emit_message_type
- can_trigger_event_type

Service Capability:
- can_normalize_output
- can_convert_message_to_event
- can_validate_action
- can_generate_state_patch
- can_apply_memory_commit
- can_run_quality_gate

Runtime Capability:
- can_parallel_invoke
- can_transaction_commit
- can_rollback
- can_replay
- can_audit
```

权限不足处理策略：

| 场景                        | 处理                                     |
| ------------------------- | -------------------------------------- |
| 必需 Service Agent 缺权限      | block                                  |
| 非必需 Participant Agent 缺权限 | skip / degraded                        |
| Action 越权                 | block action，不影响整个 Meeting，除非 Stage 必需 |
| Context 权限不足              | 裁剪 Context，标记 degraded_context         |
| State 写权限不足               | block patch，可能 block Stage 完成          |
| Trace 权限不足                | degraded；若系统配置要求强审计，则 block            |
| Memory 写权限不足              | skip memory commit + degraded          |

---

## 13. 和 Quality Gate 的关系

Runtime Manifest Compiler 负责**编译 Gate Plan**，不负责执行 Gate 评分。

### 13.1 Gate 表

| Gate                       | 检查内容                                                                    | 触发时机                   | 失败处理                         |
| -------------------------- | ----------------------------------------------------------------------- | ---------------------- | ---------------------------- |
| Manifest Completeness Gate | Manifest 是否包含 Stage、Protocol、Permission、State、Trace 必需合同                | Meeting 启动前            | hard block                   |
| Stage Contract Gate        | 每个 Stage 是否有 input/output/completion/gate/failure policy                | Meeting 编译 / Stage 启动前 | hard block 或 repair          |
| Turn Policy Gate           | Turn Mode 是否有 max_rounds、stop_condition、convergence_strategy            | Turn Stage 启动前         | hard block                   |
| Agent Invocation Gate      | Agent 是否存在、角色类型是否正确、capability 是否满足                                     | Agent 调用前              | skip / block                 |
| Output Protocol Gate       | Agent Output 是否有 normalizer 和 message mapping                           | Agent 输出后              | repair / block message       |
| Message Mapping Gate       | Message 是否可路由、是否可见、是否可转 Event                                           | Message 入队前            | block / drop / trace         |
| Action Contract Gate       | Action 是否注册、是否有权限、是否可转 Patch                                            | Action 生成后             | block action                 |
| State Patch Gate           | Patch 是否符合 schema、权限、事务、冲突策略                                            | Patch 提交前              | block / rollback             |
| Context Boundary Gate      | Context 是否超预算、越权、污染认知边界                                                 | Agent 调用前              | refresh / trim / block       |
| Memory Commit Gate         | Commit 对象是否允许写 Memory，是否有 TTL / scope                                   | Memory Commit 前        | skip / degraded              |
| Final Output Contract Gate | Final Output 是否包含 required claims、evidence、decision、risk、degraded flags | Final Output 前         | repair / block final         |
| Replay Readiness Gate      | Manifest Snapshot 是否完整、输入输出 hash 是否存在                                   | Replay 前               | audit warning / block replay |

### 13.2 Gate 失败后的动作

| Gate Level     | Controller 动作                     |
| -------------- | --------------------------------- |
| `hard_gate`    | block 当前流程，必要时 terminate meeting。 |
| `soft_gate`    | 尝试 repair；失败后 degraded 继续。        |
| `warning_gate` | 记录 Trace，继续执行。                    |
| `observe_only` | 只写审计记录。                           |

Repair Loop 原则：

```text
Compiler 只声明 repair_policy；
Quality Gate Arbiter 决定是否需要 repair；
Controller 调度 repair；
Compiler 可对 repair 后的新配置重新编译。
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 内容                    | 粒度        | 是否必需 |
| --------------------------- | --------- | ---: |
| compile_request             | 每次编译      |    是 |
| template_refs               | 每次编译      |    是 |
| registry_snapshot_refs      | 每次编译      |    是 |
| permission_snapshot_ref     | 每次编译      |    是 |
| manifest_draft_hash         | 每次编译      |    是 |
| compiled_manifest_hash      | 每次编译      |    是 |
| validation_report           | 每次编译      |    是 |
| compile_decision            | 每次编译      |    是 |
| warnings / degraded reasons | 每次编译      |    是 |
| emitted_events              | 每次编译      |    是 |
| state_patch_proposal_refs   | 每次编译      |    是 |
| manifest_patch_diff         | 每次增量编译    |    是 |
| input_snapshot              | Replay 模式 |    是 |
| output_snapshot             | Replay 模式 |    是 |
| permission_decision         | 权限相关编译    |    是 |
| gate_plan_snapshot          | Gate 编译   |    是 |
| failure_reason              | 编译失败时     |    是 |

### 14.2 Replay 如何复现

Replay 不应该重新读取最新 Template，而应该读取：

```text
manifest_snapshot
+ template_snapshot_refs
+ registry_snapshot_refs
+ permission_snapshot_ref
+ policy_snapshot_ref
+ compile_hash
```

Replay 规则：

```text
同一个 Manifest Snapshot + 同一输入事件序列
→ 应得到相同 Stage Contract、Invocation Contract、Gate Plan、Patch Contract。
```

如果 Template 新版本和旧 Snapshot 不一致，只能做 Audit Diff，不能直接替代 Replay Manifest。

### 14.3 Audit 检查什么

```text
1. 运行时是否使用了冻结 Manifest
2. Controller 是否绕过 Manifest 调用了 Agent
3. Agent Output 是否绕过 Protocol 直接进入 State
4. Action 是否有 Manifest Contract
5. State Patch 是否符合当时 State Manifest
6. Context View 是否符合当时 Context Manifest
7. Final Output 是否符合当时 Output Contract
8. Runtime Patch 是否经过增量编译和事务提交
9. 权限判断是否与 Permission Manifest 一致
10. 降级原因是否写入 Trace
```

### 14.4 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_manifest_compile_001"
  trace_type: "runtime_manifest_compile"
  meeting_id: "meeting_123"
  stage_id: null
  compile_mode: "full"
  reason: "meeting_created"

  input_refs:
    meeting_type_template_ref: "template://decision_meeting/v3"
    agent_registry_snapshot_ref: "registry://agents/2026-06-29T08:00:00Z"
    policy_registry_snapshot_ref: "registry://policy/v12"
    permission_snapshot_ref: "permission://snapshots/perm_001"

  input_hashes:
    template_hash: "sha256:aaa..."
    registry_hash: "sha256:bbb..."
    policy_hash: "sha256:ccc..."

  output_refs:
    runtime_manifest_ref: "object://manifest/meeting_123/v1"
    compile_report_ref: "object://manifest/meeting_123/compile_report"

  output_hashes:
    manifest_hash: "sha256:8bc9..."
    compile_report_hash: "sha256:ddee..."

  decision:
    runtime_decision: "compiled_with_warning"
    controller_instruction: "start_meeting_allowed"
    reasons:
      - "all_hard_contracts_valid"
      - "one soft warning in option_generation stage"

  warnings:
    - code: "MIN_CANDIDATE_COUNT_LOW"
      severity: "warning"

  emitted_events:
    - "manifest.compiled"

  state_patch_refs:
    - "patch://meeting_123/manifest_ref_update"

  replay:
    replay_ready: true
    required_snapshots:
      - "runtime_manifest"
      - "permission_manifest"
      - "protocol_manifest"

  created_at: "2026-06-29T16:00:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况                     | 检测方式                                   | 处理方式                                                              | 是否中断 | 是否降级 |      是否写 Trace | 是否用户可见 |
| ------------------------ | -------------------------------------- | ----------------------------------------------------------------- | ---: | ---: | -------------: | -----: |
| 输入缺失                     | required field validation              | 缺 template / registry / permission 则 block；非关键 config 缺失则 warning |   可能 |   可能 |              是 |     部分 |
| 输出不合规                    | Manifest schema validation             | repair draft；失败 block                                             |    是 |    否 |              是 |  管理员可见 |
| Message 无法解析             | Message Contract lookup 失败             | block message mapping；不进入 Event                                   |    否 |   可能 |              是 |    通常否 |
| Event 无法处理               | Event subscription / handler lookup 失败 | 生成 event_unhandled warning；关键事件 block                             |   可能 |   可能 |              是 |     部分 |
| Action 越权                | Permission Manifest 校验                 | block action，不生成 Patch                                            |   可能 |   可能 |              是 |     部分 |
| State Patch 冲突           | Patch schema + conflict policy         | block / request rollback / human review                           |   可能 |   可能 |              是 |  管理员可见 |
| Context 超预算              | Context budget validation              | trim / summarize / refresh；失败 degraded_context                    |    否 |    是 |              是 |      否 |
| Memory 写入失败              | Memory Commit 返回失败                     | skip commit + degraded_memory                                     |    否 |    是 |              是 |     部分 |
| Quality Gate 失败          | Gate result                            | hard block / repair / degraded / warning                          |   可能 |   可能 |              是 |      是 |
| 并发冲突                     | manifest_version / lock mismatch       | reject patch / retry compile / transaction rollback               |   可能 |    否 |              是 |  管理员可见 |
| 权限不足                     | Permission Runtime                     | block / skip / human review                                       |   可能 |   可能 |              是 |     部分 |
| Trace 写入失败               | Trace Store error                      | 如果 strict_trace=true 则 block，否则 degraded_trace                    |   可能 |    是 | 尝试写本地 fallback |  管理员可见 |
| Runtime 超时               | compile timeout                        | abort compile；返回 requires_repair 或 blocked                        |    是 |   可能 |              是 |      是 |
| Template 版本冲突            | snapshot hash mismatch                 | 使用冻结 snapshot；拒绝混用版本                                              |   可能 |    否 |              是 |  管理员可见 |
| Service Agent 缺失         | capability registry lookup             | 必需 Service 缺失则 block；可选 Service 缺失则 degraded                      |   可能 |   可能 |              是 |     部分 |
| Final Output Contract 缺失 | final stage validation                 | block meeting start 或 block final output                          |    是 |    否 |              是 |      是 |

---

## 16. 数据结构设计

### 16.1 RuntimeManifest

```yaml
runtime_manifest:
  # runtime-only during compile; state-persisted by ref; trace-only full snapshot
  manifest_id:
    type: string
    meaning: "本次运行清单 ID"
    persistence: "state_ref + trace_snapshot"

  manifest_version:
    type: string
    meaning: "Manifest 版本，用于锁定运行合同"
    persistence: "state_persisted"

  meeting_id:
    type: string
    meaning: "所属 Meeting Instance"
    persistence: "state_persisted"

  meeting_type:
    type: string
    meaning: "会议类型，用于选择模板和默认策略"
    persistence: "state_persisted"

  compile_mode:
    type: enum
    values: ["full", "incremental", "replay"]
    meaning: "编译模式"
    persistence: "trace_only"

  meeting_contract:
    type: object
    meaning: "会议级合同：goal 可变性、Service Agent 固定性、Participant 动态策略"
    persistence: "state_ref + trace_snapshot"

  stage_manifests:
    type: array
    meaning: "每个 Stage 的运行合同"
    persistence: "object_store + state_ref"

  protocol_manifest:
    type: object
    meaning: "Agent Output / Message / Event / Action / Patch 映射合同"
    persistence: "object_store + trace_snapshot"

  permission_manifest:
    type: object
    meaning: "权限与能力矩阵"
    persistence: "object_store + trace_snapshot"

  context_manifest:
    type: object
    meaning: "Context View 生成与裁剪合同"
    persistence: "object_store + trace_snapshot"

  state_manifest:
    type: object
    meaning: "State Patch、事务、冲突、回滚合同"
    persistence: "object_store + trace_snapshot"

  memory_manifest:
    type: object
    meaning: "Memory Read / Commit 策略"
    persistence: "object_store + trace_snapshot"

  gate_manifest:
    type: object
    meaning: "Quality Gate Plan"
    persistence: "object_store + trace_snapshot"

  artifact_manifest:
    type: object
    meaning: "结构化对象注册与引用合同"
    persistence: "object_store + trace_snapshot"

  trace_manifest:
    type: object
    meaning: "Trace / Replay / Audit 记录规则"
    persistence: "trace_snapshot"

  compile_report:
    type: object
    meaning: "编译校验报告"
    persistence: "state_summary + trace_snapshot"

  status:
    type: enum
    values: ["draft", "compiled", "compiled_with_warning", "blocked", "degraded"]
    meaning: "Manifest 当前状态"
    persistence: "state_persisted"

  manifest_hash:
    type: string
    meaning: "冻结快照 hash"
    persistence: "state_persisted + trace_snapshot"
```

### 16.2 StageManifest

```yaml
stage_manifest:
  # state-persisted by ref; trace snapshot required
  stage_id:
    type: string
    meaning: "Stage 标识"

  stage_type:
    type: enum
    values: ["normal", "turn_mode", "final"]
    meaning: "Stage 执行类型"

  stage_goal_contract:
    type: object
    meaning: "Stage 目标，不等同 Meeting Goal"

  input_contract:
    type: object
    meaning: "Stage 启动所需输入、可缺失字段、partial 策略"

  output_contract:
    type: object
    meaning: "Stage Output 结构化要求"

  completion_contract:
    type: object
    meaning: "Stage 完成条件，由 Controller 解释"

  invocation_manifest_ref:
    type: string
    meaning: "该 Stage 可调用 Agent 与调用规则"

  turn_manifest_ref:
    type: string | null
    meaning: "Turn Mode Stage 的 Turn 合同"

  context_contract_ref:
    type: string
    meaning: "该 Stage 下 Context View 生成规则"

  gate_plan_ref:
    type: string
    meaning: "Stage 前中后的 Quality Gate"

  event_policy:
    type: object
    meaning: "Stage 内可处理事件、interrupt、跳转策略"

  failure_policy:
    type: object
    meaning: "异常时 block / degrade / terminate / human_review"

  next_stage_policy:
    type: object
    meaning: "Stage 完成后如何进入下一 Stage"

  output_state_target:
    type: object
    meaning: "Stage Output 引用写入 Output State 的规则"
```

### 16.3 ProtocolManifest

```yaml
protocol_manifest:
  # object-store persisted; trace snapshot required
  output_protocols:
    type: map
    meaning: "agent_id / agent_role / stage_id 到 Output Protocol 的映射"

  normalizer_contracts:
    type: map
    meaning: "每类 Agent Output 如何规范化"

  message_type_registry:
    type: map
    meaning: "允许的 Message Type 及其 base type 映射"

  message_routing_rules:
    type: map
    meaning: "Message 路由规则，Message System 执行"

  message_visibility_rules:
    type: map
    meaning: "Message 可见性规则，Context Manager 使用"

  message_to_event_mappings:
    type: map
    meaning: "哪些 Message 可转换为哪些 Event"

  event_type_registry:
    type: map
    meaning: "允许 Event 类型、优先级、订阅者"

  event_to_action_mappings:
    type: map
    meaning: "哪些 Event 可生成哪些 Action Proposal"

  action_type_registry:
    type: map
    meaning: "允许 Action 类型、权限需求、失败策略"

  action_to_patch_mappings:
    type: map
    meaning: "Action 到 State Patch Proposal 的映射"

  invalid_output_policy:
    type: object
    meaning: "非法、空洞、越权、不可解析输出的处理策略"
```

### 16.4 ManifestCompileRequest

```yaml
manifest_compile_request:
  # runtime-only; trace-only snapshot
  request_id:
    type: string
    meaning: "编译请求 ID"

  compile_mode:
    type: enum
    values: ["full", "incremental", "validate_only", "replay"]
    meaning: "编译模式"

  reason:
    type: string
    meaning: "触发原因，如 meeting_created、stage_start、agent_added"

  meeting_id:
    type: string
    meaning: "会议 ID"

  stage_id:
    type: string | null
    meaning: "增量编译时的 Stage"

  agent_id:
    type: string | null
    meaning: "Agent 相关变更时使用"

  template_refs:
    type: object
    meaning: "模板引用"

  registry_refs:
    type: object
    meaning: "Agent / Tool / Policy / Schema Registry 快照引用"

  current_state_ref:
    type: object
    meaning: "运行中增量编译需要的 State 引用"

  instance_overrides:
    type: object
    meaning: "用户或产品配置覆盖项"

  trace_context:
    type: object
    meaning: "Trace 关联信息"
```

### 16.5 ManifestCompileResult

```yaml
manifest_compile_result:
  # returned to Controller; state summary + trace snapshot
  request_id:
    type: string
    meaning: "对应请求 ID"

  runtime_decision:
    type: enum
    values:
      - "compiled"
      - "compiled_with_warning"
      - "requires_repair"
      - "blocked"
      - "degraded"
      - "manifest_patch_ready"
      - "manifest_patch_rejected"
    meaning: "编译决策"

  controller_instruction:
    type: object
    meaning: "Controller 下一步行为"

  manifest_ref:
    type: string | null
    meaning: "成功时返回 Manifest 引用"

  manifest_hash:
    type: string | null
    meaning: "成功时返回冻结 hash"

  validation_report:
    type: object
    meaning: "完整性、依赖、权限、Gate 校验结果"

  state_patch_proposal:
    type: object | null
    meaning: "写入 manifest_ref / status / degraded flags 的 Patch Proposal"

  emitted_events:
    type: array
    meaning: "编译期间应发布的 Event"

  trace_record:
    type: object
    meaning: "审计记录"

  user_visible_summary:
    type: string | null
    meaning: "面向用户的简要原因说明"
```

---

## 17. API / Interface 设计

| API                                                                     | 输入                                       | 输出                         | 调用方                                 | 失败处理                                                 |
| ----------------------------------------------------------------------- | ---------------------------------------- | -------------------------- | ----------------------------------- | ---------------------------------------------------- |
| `compile_runtime_manifest(request)`                                     | ManifestCompileRequest                   | ManifestCompileResult      | Meeting Controller / Runtime Kernel | hard error 返回 blocked；soft error 返回 warning/degraded |
| `compile_stage_manifest(meeting_id, stage_id, manifest_ref)`            | meeting_id, stage_id, current_manifest   | StageManifestCompileResult | Stage Runtime / Controller          | Stage Contract 缺失则 block stage                       |
| `compile_invocation_contract(stage_id, agent_ids, reason)`              | stage_id, agent_ids, invocation_reason   | InvocationManifest         | Agent Invocation Gateway            | 必需 Agent 缺失 block；可选 Agent skip                      |
| `compile_protocol_manifest(template_refs, schema_refs)`                 | protocol config, schema registry         | ProtocolManifest           | Runtime Kernel / Controller         | Message/Event/Action 映射缺失则 blocked                   |
| `compile_context_contract(stage_id, agent_id, state_ref)`               | stage, agent, state/context refs         | ContextContract            | Context Manager / Gateway           | 超预算策略缺失则 degraded；权限边界缺失 block                       |
| `compile_permission_manifest(permission_snapshot, capability_registry)` | permission snapshot, capability registry | PermissionManifest         | Permission Runtime / Compiler 主流程   | 权限矩阵冲突 block                                         |
| `compile_gate_plan(stage_id, output_contract, quality_policy)`          | stage contract, quality config           | GateManifest               | Quality Gate Arbiter / Controller   | Hard Gate Executor 缺失 block                          |
| `validate_manifest(manifest_draft)`                                     | Manifest Draft                           | ValidationReport           | Compiler 内部 / Test                  | 返回 errors/warnings/repair suggestions                |
| `freeze_manifest(manifest_draft, validation_report)`                    | draft + report                           | Frozen Manifest Snapshot   | Compiler 内部                         | hash 失败或 Object Store 失败则 block/degrade              |
| `compile_manifest_patch(runtime_patch_request)`                         | patch request, current manifest          | ManifestPatchResult        | Controller                          | 冲突 reject；可应用则进入 transaction                         |
| `audit_manifest_replay(replay_request)`                                 | manifest snapshot, trace, event sequence | AuditResult                | Trace Replay Audit                  | mismatch 返回 audit warning / fail                     |
| `resolve_manifest_dependency(refs)`                                     | template/registry/policy refs            | DependencyGraph            | Compiler 内部                         | 循环依赖 block                                           |
| `emit_compile_trace(result)`                                            | compile result                           | TraceRecord                | Compiler 内部                         | Trace strict 模式失败 block，否则 degraded_trace            |

API 设计原则：

```text
不提供泛泛 process()
每个 API 都对应一个 Runtime 行为
所有 API 必须返回可解释 decision
所有 API 必须写 trace 或返回 trace payload
```

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                       | 特殊规则                                   | 输出影响                                                     |
| ------ | ---------------------------- | -------------------------------------- | -------------------------------------------------------- |
| 创意推进   | 编译发散、扩展、筛选、收敛 Stage；约束早评判    | divergence / convergence 分离；候选对象必须注册   | Stage Output 必须含 candidate、rationale、selected_direction  |
| 方案评审   | 编译评审维度、证据要求、风险 Gate、评分合同     | claim 必须绑定 evidence；高风险项进入 risk gate   | Final Output 必须含 score、issue、risk、recommendation         |
| 红队挑战会议 | 编译攻击面、反方角色、风险严重度、No-Go Gate  | red_team findings 必须可追踪；严重漏洞 hard gate | Output 必须含 vulnerability、impact、mitigation、residual_risk |
| 剧情推演   | 编译世界状态、角色认知、行动合法性、因果一致性      | 禁止未来信息；行动必须经 State Patch Pipeline      | Output 必须含 event、state_diff、character_knowledge          |
| 决策会议   | 编译候选方案、评估标准、少数意见保护、决策 Gate   | 不允许无候选直接决策；必须保留 dissent                | Final Output 必须含 decision、alternatives、criteria、tradeoff |
| 历史人物扮演 | 编译历史边界、时代语境、角色认知范围           | 禁止现代知识越界；可用历史资料需标注                     | Output 必须含 speech、historical_boundary_flags              |
| 沙盒推演   | 编译资源、行动、环境事件、状态事务、回滚策略       | 所有世界状态变化必须 Patch 化                     | Output 必须含 action_result、state_delta、rollback_ref        |
| 头脑风暴   | 编译多轮发散、去重、聚类、收敛策略            | 前期不做强评判；重复率 Gate                       | Output 必须含 ideas、clusters、selection_basis                |
| 小说人物模拟 | 编译章节版本、人物认知、私有关系、时间线边界       | 角色只能知道其时间点已知信息                         | Output 必须含 character_state、belief、visible_events         |
| 宣发方案评价 | 编译品牌风险、证据、受众、传播渠道、No-Go Gate | 高风险可直接 veto；假设必须显式标注                   | Final Output 必须含 claim、evidence、risk、no_go_reason        |

适配方式：

```text
不为每类会议重写系统；
只通过 Meeting Type Template + Stage Template + Policy + Contract + Gate Profile 编译不同 Manifest。
```

最依赖本模块的会议类型：

```text
1. 沙盒推演：因为状态变更、事务、回滚复杂
2. 小说人物模拟 / 历史人物扮演：因为认知边界和时间线边界严格
3. 宣发方案评价 / 红队挑战会议：因为 Gate、No-Go、风险审计强
4. 决策会议：因为输出必须可解释、可追踪、可审计
```

---

## 19. 运行示例

### 19.1 正常路径：决策会议创建并启动

```text
输入
→ meeting_type = decision_meeting
→ goal = 选择 Q3 产品路线
→ participant_agents = PM / Engineering / Market
→ stages = 问题定义 / 方案生成 / 风险评审 / 最终决策
```

当前 Stage：

```text
Meeting 创建阶段，尚未进入第一个 Stage
```

触发该模块的原因：

```text
meeting.created 事件触发 full compile
```

模块处理过程：

```text
1. 加载 decision_meeting template
2. 合并用户设置的 goal 与 participant_agents
3. 编译 4 个 Stage Manifest
4. 编译每个 Stage 的 Output Contract
5. 编译候选方案必须包含 criteria / tradeoff / evidence
6. 编译 risk_review 的 hard gate
7. 编译 Final Output Contract：decision、alternatives、criteria、risk、dissent
8. 校验所有必需 Service Agent：Normalizer、Gate Arbiter、Output Synthesizer、State Management Agent
9. 冻结 Manifest Snapshot
```

输出对象：

```yaml
runtime_decision: "compiled"
controller_instruction:
  type: "start_meeting_allowed"
  next_stage_id: "problem_framing"
state_patch_proposal:
  patch_type: "manifest_ref_update"
  target: "meeting_state.runtime_manifest"
  value:
    manifest_id: "manifest_decision_001"
    status: "compiled"
event:
  type: "manifest.compiled"
trace:
  type: "runtime_manifest_compile"
```

对 Controller 的影响：

```text
Controller 启动 problem_framing Stage；
Stage Runtime 使用 stage_manifest；
Agent Gateway 使用 invocation_manifest；
Context Manager 使用 context_manifest。
```

对 State / Memory / Trace 的影响：

```text
State：写入 manifest_ref、manifest_hash、compile_status
Memory：不写业务记忆
Trace：保存 compile input hash、manifest hash、compile decision
```

最终结果：

```text
Meeting 可以启动；
后续每个 Stage 都按 Manifest 执行；
Agent 输出不能绕过协议链路；
Final Output 必须满足决策会议结构合同。
```

### 19.2 异常 / 冲突 / 降级路径：剧情推演 Stage 缺少 Turn 停止条件

输入：

```text
meeting_type = plot_simulation
stage = multi_turn_plot_evolution
turn_mode = true
turn_policy:
  max_turns: null
  stop_condition: null
  convergence_strategy: null
```

当前 Stage：

```text
Stage 启动前
```

触发该模块的原因：

```text
stage.start.requested
Controller 请求校验 Stage Manifest
```

模块处理过程：

```text
1. 读取当前 Stage Manifest
2. 发现 stage_type = turn_mode
3. 检查 Turn Manifest
4. 发现缺少 max_turns、stop_condition、convergence_strategy
5. 判定会导致自由群聊风险
6. 生成 hard gate compile error
7. 返回 blocked，不允许 Stage 启动
```

输出对象：

```yaml
runtime_decision: "blocked"
controller_instruction:
  type: "block_stage_start"
  stage_id: "multi_turn_plot_evolution"
  reason: "TURN_MODE_STOP_CONDITION_MISSING"
  repair_options:
    - "set_max_turns"
    - "set_stop_condition"
    - "set_convergence_strategy"

event:
  type: "manifest.stage_compile_failed"
  payload:
    stage_id: "multi_turn_plot_evolution"
    error_code: "TURN_MODE_STOP_CONDITION_MISSING"

state_patch_proposal:
  patch_type: "stage_compile_status_update"
  target: "stage_state.compile_status"
  value:
    status: "blocked"
    degraded: false
    reason: "turn_mode_without_stop_condition"

trace:
  type: "runtime_manifest_stage_compile"
  decision: "blocked"
```

对 Controller 的影响：

```text
Controller 不启动该 Stage；
不会调用任何 Participant Agent；
不会生成 Turn；
不会进入 Message / Event / Action 链路。
```

对 State / Memory / Trace 的影响：

```text
State：记录 Stage compile blocked
Memory：不提交长期记忆
Trace：保存失败原因、模板引用、修复建议
```

最终结果：

```text
系统阻止剧情推演退化成无限自由群聊；
用户或配置系统必须修复 Turn Policy 后才能继续。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

MVP 只做“让 Runtime 可安全启动、Stage 可按合同执行”的最小集合。

```text
1. Full Runtime Manifest 编译
2. Stage Manifest 编译
3. Agent Invocation Manifest 编译
4. Protocol Manifest 编译：Agent Output → Message → Event → Action → Patch 的最小 mapping
5. Permission Manifest 编译：Service / Participant 分离和基本 capability
6. Context Manifest 编译：visibility + budget + forbidden scopes
7. State Manifest 编译：Patch Schema + Permission Check + Transaction Required
8. Gate Manifest 编译：Stage Output Gate + Final Output Gate
9. Manifest Validation
10. Manifest Snapshot + hash + Trace
11. Manifest Ref 写入 State Patch Proposal
12. blocked / degraded / warning 三类结果
```

### 20.2 MVP 可以不做

```text
1. 自动优化并发执行计划
2. 复杂 Runtime Patch Diff 可视化
3. 跨 Meeting 学习与自适应策略
4. 多分支 Timeline 编译
5. 高级成本预算优化
6. 复杂 Gate Repair Loop 自动编排
7. 多版本 Manifest A/B
8. Trace 压缩
9. 可视化 Debug UI
10. 复杂 Impact Analysis
```

### 20.3 MVP 数据结构

```yaml
mvp_runtime_manifest:
  manifest_id: string
  meeting_id: string
  meeting_type: string
  manifest_hash: string
  status: "compiled" | "compiled_with_warning" | "blocked" | "degraded"

  stages:
    - stage_id: string
      stage_type: "normal" | "turn_mode" | "final"
      input_required: string[]
      output_schema_ref: string
      completion_rule_ref: string
      gate_refs: string[]
      allowed_agent_ids: string[]
      context_rule_ref: string

  protocol:
    output_protocol_ref: string
    message_schema_ref: string
    message_to_event_rules_ref: string
    event_to_action_rules_ref: string
    action_to_patch_rules_ref: string

  permission:
    service_agent_ids: string[]
    participant_agent_ids: string[]
    capability_matrix_ref: string

  state:
    patch_schema_ref: string
    transaction_required: true
    rollback_policy_ref: string

  memory:
    read_policy_ref: string
    commit_policy_ref: string

  trace:
    trace_required: true
    snapshot_required: true
```

### 20.4 MVP Runtime 流程

```text
Meeting created
→ compile_runtime_manifest
→ validate required fields
→ freeze manifest
→ write manifest_ref patch
→ Controller starts first Stage

Stage start requested
→ load stage_manifest
→ validate stage contract
→ Context Manager builds Context View by context_rule
→ Gateway calls Agent by invocation contract
→ Output Normalizer normalizes Agent Output
→ Message / Event / Action / Patch pipeline follows protocol manifest
→ Quality Gate Arbiter checks output by gate_manifest
→ State Patch Pipeline commits by state_manifest
→ Trace writes all refs
```

### 20.5 MVP 验收标准

| 验收项              | 标准                                                        |
| ---------------- | --------------------------------------------------------- |
| Meeting 可启动      | 必须存在 compiled Runtime Manifest。                           |
| Stage 不自由运行      | 每个 Stage 必须有 input/output/completion/gate。                |
| Turn Mode 不无限循环  | Turn Mode 必须有 max_turns 或 stop_condition。                 |
| Agent 不越权        | Participant Agent 不可写 State；Service Agent 必须有 capability。 |
| Output 不直写 State | Agent Output 必须经过 Message/Event/Action/Patch 合同。          |
| Context 不污染      | Context View 必须使用 visibility + forbidden scopes。          |
| State 写入受控       | 所有 Patch 必须经过 permission + transaction。                   |
| Gate 可执行         | Final Output 前必须有 Gate。                                   |
| Trace 可用         | Manifest hash、compile report、decision 必须可查。               |
| 降级可见             | degraded / partial 必须进入 Output State 或 Final Output 标记。   |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                  |
| --------------- | ------------------------------------------------------------------- |
| 并发              | 编译 Agent 并发调用计划、冲突锁、join strategy、partial failure policy。           |
| 分支 Timeline     | 为剧情推演、沙盒推演编译 timeline branch manifest 和 merge policy。               |
| 多候选方案           | 编译 candidate object schema、候选比较矩阵、候选淘汰 trace。                       |
| 回滚              | 编译 rollback graph、checkpoint policy、compensating action。            |
| 权限系统            | 支持 ABAC / RBAC / capability-based runtime permission。               |
| 可视化调试           | 展示 Manifest Graph：Stage → Agent → Message → Event → Action → Patch。 |
| Replay          | 支持 deterministic replay、manifest diff replay、policy version replay。 |
| 审计              | 检查 Controller 是否绕过 Manifest、Agent 是否越权、Patch 是否合规。                  |
| 质量门禁            | 支持动态 Gate 注入、Gate 组合、Gate 阈值版本化。                                    |
| Memory Commit   | 支持 memory impact analysis，避免临时推理污染长期记忆。                             |
| Trace 压缩        | 对 Manifest Snapshot、Compile Report、Gate Plan 做 hash + diff 压缩。      |
| Artifact 管理     | 自动注册 claim/evidence/risk/decision/candidate/artifact refs。          |
| Runtime Patch   | 支持运行中增加 Participant Agent、调整后续 Stage 参数、插入 Review Stage。            |
| Impact Analysis | 运行前分析 Manifest Patch 会影响哪些 Stage、Agent、State、Memory、Output。         |
| 成本预算            | 编译 token budget、model budget、tool budget、parallel budget。           |
| 模型路由            | 根据 Stage / Gate / Agent capability 编译模型选择策略。                        |
| 企业策略            | 支持租户级 Policy Overlay、审计强度、权限隔离。                                     |

---

## 22. 工程落地建议

### 22.1 模块定位

推荐定位：

```text
Runtime Component + Compiler + Protocol Layer + Policy Resolver
```

不推荐定位为 Agent。

理由：

```text
1. 它不表达观点，不参与会议内容生成
2. 它需要确定性、可测试、可回放
3. 它处理模板、规则、Schema、权限、依赖
4. 它的输出是 Runtime Contract，不是自然语言
```

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务；
作为 Runtime Kernel 内部模块或 packages/runtime-manifest-compiler 即可。
```

完整版：

```text
可以独立为 Manifest Compile Service；
适合多租户、大量模板、可视化调试、CI 校验、Replay Audit 场景。
```

### 22.3 是否需要持久化

需要分层持久化：

| 内容                     | 位置                          |
| ---------------------- | --------------------------- |
| Manifest Snapshot      | Object Store                |
| Manifest Ref / Hash    | Meeting State               |
| Compile Report Summary | Meeting State / Stage State |
| Full Compile Report    | Trace Store                 |
| Manifest Draft         | Runtime Cache，默认不长期保存       |
| Manifest Patch         | Object Store + Trace        |
| Validation Errors      | Trace + 可选 Audit Log        |

### 22.4 是否需要缓存

需要。

```text
Template + Policy + Registry Snapshot 相同
→ 可复用部分 compile cache
```

缓存对象：

```text
stage_manifest_cache
protocol_manifest_cache
permission_manifest_cache
context_contract_cache
gate_plan_cache
```

但注意：

```text
Replay 必须使用 Manifest Snapshot，不依赖最新 cache。
```

### 22.5 是否需要事件驱动

需要，订阅和发布事件：

```text
订阅：
- meeting.created
- stage.start.requested
- agent.add_requested
- runtime.patch_requested
- final_output.requested
- replay.requested

发布：
- manifest.compile_started
- manifest.compiled
- manifest.compile_failed
- manifest.patch_compiled
- manifest.patch_rejected
- manifest.replay_mismatch
```

### 22.6 是否需要事务

需要。

以下操作必须事务化：

```text
1. manifest_ref 写入 Meeting State
2. stage_manifest_ref 写入 Stage State
3. runtime manifest patch 应用
4. agent invocation contract 更新
5. permission manifest 更新
```

### 22.7 是否需要异步执行

| 场景                            | 同步 / 异步          |
| ----------------------------- | ---------------- |
| Meeting 创建全量编译                | 同步               |
| Stage 启动前校验                   | 同步               |
| Agent 调用前 Context Contract 获取 | 同步               |
| Runtime Patch 编译              | 同步 + transaction |
| Replay Audit                  | 异步               |
| 可视化 Manifest Graph 生成         | 异步               |
| Impact Analysis               | 可异步              |

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
1. Fake Meeting Type Template
2. Fake Stage Template
3. Fake Agent Registry
4. Fake Permission Runtime
5. Fake State Schema
6. Fake Quality Gate Registry
7. Fake Trace Store
8. Golden Manifest Snapshot
9. Replay Fixture
10. Invalid Config Fixture
```

### 22.9 推荐工程结构

```text
/modules/runtime-manifest-compiler/
  index.ts
  types.ts

  compiler.ts
  compile-runtime-manifest.ts
  compile-stage-manifest.ts
  compile-turn-manifest.ts
  compile-invocation-contract.ts
  compile-protocol-manifest.ts
  compile-context-contract.ts
  compile-permission-manifest.ts
  compile-state-manifest.ts
  compile-memory-manifest.ts
  compile-gate-plan.ts
  compile-artifact-manifest.ts
  compile-trace-manifest.ts

  validator.ts
  dependency-resolver.ts
  manifest-freezer.ts
  manifest-patch.ts
  manifest-diff.ts
  policy-resolver.ts
  schema-resolver.ts
  permission-adapter.ts
  trace.ts
  audit.ts
  errors.ts

  stores/
    manifest-store.ts
    compile-cache.ts

  fixtures/
    decision-meeting.fixture.ts
    brainstorm.fixture.ts
    plot-simulation.fixture.ts
    invalid-turn-mode.fixture.ts

  tests/
    compile-runtime-manifest.test.ts
    stage-contract-validation.test.ts
    protocol-manifest.test.ts
    permission-manifest.test.ts
    context-boundary.test.ts
    manifest-patch.test.ts
    replay-audit.test.ts
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                    |
| ----------------------------------------- | ---- | ------------------------------------------------------------------------------------- |
| Stage-driven                              | 是    | Manifest 以 Stage Manifest 为核心，所有 Agent 调用、Message、Gate、Output 都挂在 Stage 下。            |
| Controller 轻量调度                           | 是    | Controller 消费 Manifest，不内置模板、权限、协议、Gate 规则。                                           |
| Service / Participant 分离                  | 是    | Permission Manifest 和 Invocation Manifest 明确区分 Service Agent 与 Participant Agent。     |
| Agent Output 不直写 State                    | 是    | Protocol Manifest 固化 Output → Message → Event → Action → Patch 链路。                    |
| Message / Event / Action / State Patch 分层 | 是    | 每层都有独立 schema、mapping、validation、failure policy。                                      |
| Context 动态刷新且不污染                          | 是    | Context Manifest 编译 visibility、budget、boundary、refresh trigger。                       |
| Permission / Capability 受控                | 是    | Permission Manifest 编译权限矩阵和 capability matrix。                                        |
| Quality Gate 过程化                          | 是    | Gate Manifest 覆盖 Stage、Turn、Message、Action、Patch、Final Output。                        |
| Trace / Replay 可用                         | 是    | Manifest Snapshot、hash、compile report、decision reason 全部进入 Trace。                     |
| Memory Commit 受控                          | 是    | Memory Manifest 定义读取、提交、TTL、长期/临时写入策略。                                                |
| 可降级、可中断、可回滚                               | 是    | Compile Result 支持 blocked、degraded、requires_repair；State Manifest 定义 rollback policy。 |
| 可工程落地                                     | 是    | 提供了 API、数据结构、事务、缓存、测试桩、目录结构和 MVP 验收标准。                                                |

---

# 最终总结

`Runtime Manifest Compiler` 的本质是：

```text
把 Multi-Agent Meeting System 的模板、原则、协议、权限、上下文、状态、质量门禁、输出结构和审计要求，编译成 Runtime Kernel 与 Meeting Controller 可以执行的 Manifest Snapshot。
```

它解决的不是“怎么让 Agent 更聪明”，而是：

```text
怎么让一个复杂 Multi-Agent Meeting 在运行前就拥有明确的执行合同，
在运行中按合同调度、按合同校验、按合同写 State、按合同输出、按合同审计。
```

MVP 中，它至少要保证：

```text
Meeting 可启动前有 Manifest；
Stage 可执行前有 Stage Contract；
Agent 调用前有 Invocation + Context + Output Contract；
Agent 输出后必须走 Message/Event/Action/Patch Pipeline；
State 修改必须走 Permission + Transaction；
Final Output 必须符合结构化合同；
所有关键决策必须可 Trace / Replay。
```

这会把系统从“配置驱动的多 Agent 群聊”提升为“Manifest 驱动的可执行 Multi-Agent Runtime”。
