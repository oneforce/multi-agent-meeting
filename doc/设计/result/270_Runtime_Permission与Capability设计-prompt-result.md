已基于附件中的核心口径生成：核心原则是可执行 Policy / Rule / Contract，不是普通 Agent；Controller 负责调度但不硬编码所有判断；Service Agent / Participant Agent 分离；State 写入必须经受控 Pipeline。  

# 270_Runtime Permission 与 Capability 设计 模块设计文档

## 1. 模块一句话定义

Runtime Permission 与 Capability 模块是 Multi-Agent Meeting Runtime 中的**权限判定、能力声明、能力绑定、授权执行与审计追踪层**，负责在 Meeting、Stage、Turn、Agent Invocation、Message、Event、Action、State Patch、Context、Memory、Output 全链路中判断“谁能在什么阶段、基于什么能力、访问什么对象、执行什么操作、产生什么影响”。

更准确的命名建议：

```text
Runtime Permission & Capability
= Capability Registry
+ Permission Policy Compiler
+ Runtime Permission Enforcement
+ Grant / Scope / Visibility Guard
+ Permission Trace Audit
```

它不是某个 Agent，也不是普通配置表，而是 Runtime Kernel 旁路调用的**Policy Enforcement Component**。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有该模块的后果                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------ |
| 流程控制问题                        | 任何 Agent 都可能在任意 Stage 发言、触发 Action、影响后续流程，Stage-driven Runtime 退化成群聊。                |
| Agent 输出不可控问题                 | Participant Agent 可能声明“我决定进入下一阶段”“我已更新状态”“我终止会议”，Controller 难以判断是否接受。                |
| State 污染问题                    | Agent、Message、Event、Action 若缺少权限检查，可能直接或间接污染 Meeting State、Stage State、Memory State。 |
| Message / Event / Action 混乱问题 | 语义消息、运行时事件、系统操作意图、状态修改请求边界被打穿，导致不可回放、不可调试。                                           |
| Context 污染问题                  | Agent 可能看到不该看到的全局状态、其他 Agent 私有记忆、未来信息、未公开评估结果、隐藏任务。                                 |
| Trace / Replay 不可用问题          | 缺少授权决策记录，Replay 时无法解释为什么某个 Action 被允许、阻断、降级或转人工。                                     |
| 质量门禁缺失问题                      | Quality Gate 无法确认某个输出是否由具备对应能力的 Agent 或 Service 生成，导致结果来源不可信。                        |
| 工程扩展困难问题                      | 新增会议类型、Stage、Agent、Skill、Tool、Memory Scope 时只能硬编码到 Controller，系统不可维护。                |

### 2.2 它解决的核心矛盾

| 系统矛盾                       | 本模块的解决方式                                                                          |
| -------------------------- | --------------------------------------------------------------------------------- |
| Agent 自主性 vs 系统可控性         | Agent 可以生成内容，但只有具备权限和能力的输出才能进入 Message / Event / Action / Patch Pipeline。         |
| 流程灵活性 vs 状态一致性             | Stage 可配置不同权限策略，但 State Patch 提交前必须统一授权、冲突检查和事务保护。                                |
| 上下文充分性 vs 认知隔离             | Context View 按 Agent Capability、Stage Goal、Visibility Rule、Context Budget 裁剪。     |
| Service Agent 能力复用 vs 越权风险 | Service Capability 通过 Registry 声明，通过 Permission Runtime 按 Stage Scope 绑定。         |
| 并发执行 vs 事务安全               | 每次 Turn / Invocation 使用不可变 Permission Snapshot，Patch Commit 使用事务授权。               |
| 质量判断 vs Controller 轻量化     | Controller 不判断权限细节，只调用 Permission Runtime 获取 allow / block / degrade / review 指令。 |
| 自然语言输出 vs 结构化 Runtime      | 自然语言不能直接产生系统影响，必须经过能力匹配、权限校验和协议转换。                                                |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        |   是否属于 | 说明                                                 |
| ------------------------- | -----: | -------------------------------------------------- |
| Runtime Kernel 层          |      是 | 核心授权判断必须由 Runtime Kernel 统一调用，不能散落在 Agent Prompt。  |
| Controller 层              |   间接属于 | Controller 调用它，但不实现具体权限逻辑。                         |
| Protocol 层                |      是 | 对 Message / Event / Action / State Patch 的协议边界做授权。 |
| Message / Event 层         |      是 | 判断消息可见性、事件可发布性、事件可消费性。                             |
| Agent Invocation 层        |      是 | 判断 Agent 是否可被调用、可使用哪些 Skill / Tool / Context。      |
| State Management 层        |      是 | State Patch Commit 前必须进行权限检查。                      |
| Context Management 层      |      是 | 影响 Context View 的可见范围。                             |
| Memory 层                  |      是 | 控制 Memory 读取、写入、长期提交、私有记忆访问。                       |
| Quality Gate 层            |      是 | Gate 可检查 capability 可信性和权限合规性。                     |
| Trace / Audit 层           |      是 | 所有权限决策必须可追踪、可回放、可审计。                               |
| Permission / Capability 层 | 是，核心定位 | 本模块的主层级。                                           |
| Artifact / Object Store 层 |      是 | 控制 Artifact 的读写、引用、导出、版本访问。                        |

### 3.2 和核心对象的关系

| 对象                               | 关系                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 是调用者；本模块返回授权决策、降级建议、阻断原因、Context Refresh 要求、Trace 记录。                   |
| Runtime Kernel                   | Kernel 在所有高风险入口调用本模块，包括 Invocation、Event Dispatch、Action、Patch、Memory Commit。      |
| Stage Runtime                    | Stage 启动前加载当前 Stage 的 Permission Scope；Stage 完成前校验输出权限与提交权限。                       |
| Turn Runtime                     | Turn 开始时固化 Permission Snapshot；Turn 内每次 Agent Invocation 和 Message Visibility 都受控。 |
| Agent Invocation Gateway         | 强依赖；Gateway 调用本模块判断 Agent 是否可被调用、可用哪些 Capability、可见哪些 Context。                     |
| Agent Output Normalizer          | 依赖；Normalizer 输出结构化对象后，本模块判断这些对象是否可进入 Message / Event / Action Pipeline。           |
| Message System                   | 本模块不生成业务 Message，但会决定 Message Visibility、Routing Scope、Message-to-Event 是否允许。      |
| Event Service                    | 本模块判断 Event 是否可发布、消费、阻断、升级为 Interrupt。                                             |
| Action Pipeline                  | 强依赖；Action Proposal 必须经过 Capability + Permission Check。                            |
| State Management Agent           | 强依赖；State Patch Proposal 进入 State Manager 前必须授权，State Manager 不接受未授权 Patch。        |
| Memory System                    | 控制 Memory Read / Write / Commit Scope；Memory Commit 失败可降级。                         |
| Context Manager                  | 强依赖；Context View 的内容由 Visibility Permission + Capability Scope 裁剪。                 |
| Quality Gate Arbiter             | 协作；Gate 可调用本模块验证输出来源、授权链、证据权限、Patch 权限。                                            |
| Trace Replay Audit               | 强依赖；保存 Permission Decision、Policy Version、Snapshot、Decision Reason。                |
| Permission Runtime               | 本模块核心运行时。                                                                          |
| Artifact Store / Object Registry | 控制 artifact.read、artifact.write、artifact.export、artifact.bind_evidence 等操作。        |

---

## 4. 模块核心职责

| 职责                               | 说明                                                         | 输入                                                        | 输出                                       | 触发时机                              | 下游影响                                  |
| -------------------------------- | ---------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------- | --------------------------------- | ------------------------------------- |
| Capability 注册                    | 注册 Agent、Service、Skill、Tool、Runtime Component 声明的能力        | agent_manifest, service_manifest, skill_manifest          | capability_registry_entry                | 系统启动 / Template 加载                | 决定可调用能力全集                             |
| Permission Policy 编译             | 将 Meeting Type / Stage / Agent / Runtime 配置编译成可执行权限策略      | meeting_type_template, stage_template, policy_config      | permission_manifest                      | Meeting 创建 / Runtime Manifest 编译  | Controller 获得有效权限约束                   |
| Effective Permission Snapshot 生成 | 为当前 Meeting / Stage / Turn 生成不可变权限快照                       | meeting_state, stage_state, turn_state, grants            | permission_snapshot                      | Stage 启动 / Turn 开始                | 后续调用不直接读散落配置                          |
| Agent Invocation 授权              | 判断 Agent 是否可在当前 Stage 被调用，是否可使用指定 Capability               | agent_id, stage_id, invocation_reason, capability_request | allow / block / degrade / review         | Agent 调用前                         | 影响 Agent 是否执行、输入是否裁剪                  |
| Context Visibility 授权            | 判断 Context View 中哪些 State / Memory / Message / Artifact 可见 | agent_id, context_candidates, visibility_rule             | filtered_context_view, denied_refs       | Context Refresh 时                 | 防止认知越界和权限越界                           |
| Message Visibility / Routing 授权  | 判断 Message 可被谁看见、能否触发 Event                                | message, sender, recipients, stage_scope                  | visibility_decision, routing_constraint  | Message 生成后                       | 影响 Message Routing 和 Message-to-Event |
| Event 发布 / 消费授权                  | 判断 Event 是否可进入队列、被哪个模块消费、是否触发 Interrupt                    | event, producer, consumer, event_policy                   | event_decision                           | Event 入队前 / 出队前                   | 影响 Event Service 调度                   |
| Action Proposal 授权               | 判断 Action 是否由具备能力的主体提出，是否可进入 Action Pipeline               | action_proposal, proposer, capability_snapshot            | action_auth_result                       | Action 生成后                        | 允许、阻断、降级、转人工                          |
| State Patch 授权                   | 判断 Patch 是否可写入目标 State Slice，是否需要事务或更高权限                   | state_patch_proposal, actor, target_state_path            | patch_permission_result                  | State Patch 提交前                   | 影响 Commit / Rollback / Trace          |
| Memory Read / Commit 授权          | 控制 Memory 检索、写入、长期提交、私有记忆访问                                | memory_request, actor, scope                              | memory_permission_result                 | Context Refresh / Memory Commit 前 | 影响记忆可见性和长期沉淀                          |
| Runtime Grant 管理                 | 支持临时授权、用户干预授权、Stage-local Grant、Human Review Grant         | grant_request, issuer, scope, ttl                         | runtime_grant                            | 用户干预 / Repair / Debug             | 扩大或收紧运行时权限                            |
| 权限违规事件生成                         | 对越权、越界、非法访问生成事件与 Trace                                     | violation_context                                         | permission.violation event, trace_record | 任意检查失败                            | 触发 block / degrade / interrupt        |
| Replay Audit 支持                  | 回放时复现当时权限决策，而不是使用最新配置                                      | trace_context, policy_version, snapshot_ref               | replay_permission_result                 | Replay / Debug                    | 保证审计一致性                               |

---

## 5. 模块不负责什么

| 不负责事项                          | 应由谁负责                              | 边界原因                                 |
| ------------------------------ | ---------------------------------- | ------------------------------------ |
| 不负责主持 Stage 流程                 | Meeting Controller / Stage Runtime | 本模块只返回决策，不推进会议。                      |
| 不负责生成与会观点                      | Participant Agent                  | 权限模块不能变成业务角色。                        |
| 不负责解析自然语言输出                    | Agent Output Normalizer            | 本模块只授权结构化对象，不负责语义抽取。                 |
| 不负责 Message-to-Event 转换规则本身    | Message-to-Event 模块                | 本模块只判断转换是否允许。                        |
| 不负责 Event Handling 策略本身        | Event Service / Interrupt Policy   | 本模块只授权事件处理权限。                        |
| 不负责 Action-to-State Patch 生成逻辑 | Action / State Patch Pipeline      | 本模块只判断 Action / Patch 是否越权。          |
| 不负责实际写 State                   | State Management Agent             | 写 State 必须由唯一受控入口执行。                 |
| 不负责长期 Memory 策略总结              | Memory Commit Pipeline             | 本模块只授权 Memory Commit。                |
| 不负责质量内容判断                      | Quality Gate Arbiter / Supervisor  | 本模块只检查权限合规和能力匹配。                     |
| 不负责 Artifact 内容生成              | Artifact Store / Output Agent      | 本模块只控制 Artifact 访问与绑定权限。             |
| MVP 不负责复杂 ABAC / ReBAC         | 后续权限引擎                             | MVP 使用 Role + Scope + Capability 即可。 |

不能让它做的事情：

```text
Permission Runtime 不应直接：
1. 调用 Participant Agent 生成内容；
2. 修改 State；
3. 生成最终输出；
4. 替代 Quality Gate；
5. 决定业务价值判断；
6. 拥有不可追踪的隐式超级权限；
7. 根据自然语言自由推断权限。
```

---

## 6. 核心概念与数据对象

| 概念                            | 定义                                            | 作用                | 生命周期                       | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| ----------------------------- | --------------------------------------------- | ----------------- | -------------------------- | --------: | ---------: | ---------: | -----: |
| Principal                     | 权限主体，可以是 Agent、Service、User、Runtime Component | 作为授权判断主体          | 长期 / 运行时                   |         是 |          否 |          是 |      否 |
| Capability                    | 主体声明可执行的能力，如 `state.patch.propose`            | 描述“能做什么”          | 模板级 / 注册级                  |         是 |          否 |          是 |    可摘要 |
| Capability Contract           | Capability 的输入、输出、边界、风险等级                     | 防止能力声明空泛          | 模板级                        |         是 |          否 |          是 |      否 |
| Permission                    | 对某资源执行某操作的授权                                  | 描述“被允许做什么”        | 模板级 / 运行时                  |         是 |          否 |          是 |      否 |
| Permission Scope              | 授权范围，如 stage_scope、turn_scope、state_path      | 控制授权边界            | Stage / Turn / Invocation  |         是 |          否 |          是 |      否 |
| Resource                      | 被访问对象，如 State Slice、Message、Memory、Artifact   | 权限判断对象            | 长期 / 运行时                   |         是 |         可选 |          是 |   部分可见 |
| Operation                     | 操作类型，如 read、write、invoke、emit、commit          | 权限动作维度            | 长期                         |         是 |          否 |          是 |      否 |
| Grant                         | 临时授权或模板授权实例                                   | 支持动态授权            | 有 TTL                      |         是 |          否 |          是 |  通常不可见 |
| Denial                        | 拒绝规则，优先级高于 Grant                              | 防止越权              | 模板级 / 运行时                  |         是 |          否 |          是 |    可摘要 |
| Effective Permission Snapshot | 某一运行点固化后的权限视图                                 | 保证并发和回放稳定         | Stage / Turn / Transaction |         是 |          否 |          是 |      否 |
| Capability Binding            | Agent / Service 与 Capability 的绑定关系            | 控制谁具备何能力          | 模板级 / 实例级                  |         是 |          否 |          是 |      否 |
| Visibility Permit             | 对 Context / Message / Memory 可见性的授权           | 防止认知污染            | Invocation 级               |        可选 |          否 |          是 |      否 |
| State Write Permit            | 对 State Patch 目标路径的写许可                        | State 修改前置门禁      | Transaction 级              |         是 |          否 |          是 |      否 |
| Event Emit Permit             | 发布某类 Event 的许可                                | 控制事件噪音和安全         | Runtime 级                  |         是 |          否 |          是 |      否 |
| Action Permit                 | 执行或提出某类 Action 的许可                            | 控制系统影响            | Action 级                   |         是 |          否 |          是 |      否 |
| Runtime Lease                 | 临时能力租约，例如用户批准一次特殊操作                           | 支持人类介入授权          | 有 TTL                      |         是 |          否 |          是 |    可摘要 |
| Permission Violation          | 权限违规事实对象                                      | 触发阻断、降级、审计        | 事件级                        |         是 |        可摘要 |          是 |    可摘要 |
| Permission Decision           | 一次授权判定结果                                      | 供 Controller 执行   | 每次检查                       |        可选 |          否 |          是 |      否 |
| Policy Version                | 权限策略版本号                                       | 支持 Replay / Audit | 长期                         |         是 |          否 |          是 |      否 |

对象层级建议：

```text
Capability Registry
  └─ Capability Contract
      └─ Capability Binding
          └─ Permission Policy
              └─ Effective Permission Snapshot
                  └─ Permission Decision
                      └─ Trace Record / Violation Event
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                     | 说明                                                           |          是否必需 |
| ---------------------- | ------------------------------------------------------------ | ------------: |
| meeting_id             | 当前会议实例 ID                                                    |             是 |
| meeting_type           | 当前会议类型，用于加载模板权限                                              |             是 |
| stage_id               | 当前 Stage ID                                                  |          通常必需 |
| turn_id                | 当前 Turn ID，非 Turn Mode 可为空                                   |            可选 |
| agent_id               | 当前权限主体，可能是 Participant / Service / Runtime Component         |         视场景必需 |
| principal_type         | user / participant_agent / service_agent / runtime_component |             是 |
| invocation_reason      | 调用原因，如 stage_start、repair、quality_check                      |   Agent 调用前必需 |
| requested_capabilities | 本次请求使用的能力集合                                                  |             是 |
| current_state          | 当前 State Snapshot 或引用                                        |       高风险检查必需 |
| current_context_view   | 当前或候选 Context View                                           |  Context 授权必需 |
| latest_agent_output    | Agent 原始输出引用                                                 |       输出后检查可选 |
| latest_message         | 最新 Message                                                   |  Message 检查必需 |
| latest_event           | 最新 Event                                                     |    Event 检查必需 |
| action_proposal        | Action Proposal                                              |   Action 检查必需 |
| state_patch_proposal   | State Patch Proposal                                         |    Patch 检查必需 |
| permission_snapshot    | 当前有效权限快照                                                     |             是 |
| memory_snapshot        | Memory 读取或写入范围快照                                             |   Memory 检查必需 |
| artifact_refs          | 本次访问的 Artifact 引用                                            | Artifact 检查可选 |
| trace_context          | 当前 Trace / Span / Transaction 信息                             |             是 |
| policy_version         | 当前权限策略版本                                                     |             是 |
| user_grants            | 用户显式授权或限制                                                    |            可选 |
| runtime_flags          | degraded、repair、debug、replay 等运行标记                           |            可选 |

### 7.2 输出

| 输出                      | 说明                                                                 | 下游使用者                  |
| ----------------------- | ------------------------------------------------------------------ | ---------------------- |
| controller_instruction  | 对 Controller 的执行建议：continue / block / degrade / review / terminate | Controller             |
| runtime_decision        | 权限判定结果，包含 allow、deny、partial、requires_review                       | Runtime Kernel         |
| normalized_object       | 可选，对权限对象做最小规范化，如 scope 展开                                          | Controller / Pipeline  |
| message                 | 通常不生成业务 Message；可生成 system_notice 类型 Message                       | Message System         |
| event                   | 可生成 permission.granted / permission.denied / violation.detected    | Event Service          |
| action_proposal         | 一般不生成业务 Action；可生成 human_review.requested                          | Action Pipeline        |
| state_patch_proposal    | 仅生成 permission_state / degraded_state 相关 Patch Proposal            | State Pipeline         |
| context_refresh_request | 要求 Context Manager 重新裁剪上下文                                         | Context Manager        |
| quality_gate_request    | 要求 Gate 检查来源能力、证据权限、输出授权链                                          | Quality Gate Arbiter   |
| memory_commit_request   | 请求记录严重权限违规摘要或授权变更摘要                                                | Memory Commit Pipeline |
| trace_record            | 完整权限决策记录                                                           | Trace System           |
| audit_result            | Replay / Debug 时的审计结果                                              | Audit UI / Runtime     |
| user_visible_summary    | 可选，向用户解释“因权限不足已降级 / 等待确认”                                          | Output Layer           |

---

## 8. Runtime 执行流程

### 8.1 完整流程

#### Step 1：加载策略与快照

| 项          | 内容                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------- |
| 调用方        | Runtime Kernel / Meeting Controller                                                       |
| 输入         | meeting_type, meeting_id, stage_id, policy_version                                        |
| 处理         | 从 Template / Manifest / Grant Store 加载 Permission Policy，生成 Effective Permission Snapshot |
| 输出         | permission_snapshot                                                                       |
| 同步 / 异步    | 同步                                                                                        |
| 失败处理       | 缺少策略则使用最小默认策略；标记 degraded；严重缺失则 block Stage 启动                                            |
| 是否触发 Event | 可触发 `permission.snapshot.created`                                                         |
| 是否生成 Patch | 可生成 `permission_snapshot_ref` 写入 Stage State 的 Patch Proposal                             |
| 是否影响 Stage | 是，Stage 启动前必须完成                                                                           |

#### Step 2：授权 Agent Invocation

| 项          | 内容                                                                                 |
| ---------- | ---------------------------------------------------------------------------------- |
| 调用方        | Agent Invocation Gateway                                                           |
| 输入         | agent_id, stage_id, invocation_reason, requested_capabilities, permission_snapshot |
| 处理         | 检查 Agent 是否存在、是否绑定 Capability、是否允许在当前 Stage 被调用                                    |
| 输出         | allow / block / degrade / review                                                   |
| 失败处理       | 不允许调用则跳过该 Agent；必要 Service Agent 缺失则 Stage degraded 或 block                        |
| 是否触发 Event | `permission.invocation.denied`                                                     |
| 是否生成 Patch | 可生成 degraded_state_patch                                                           |
| 是否影响 Stage | 是，可能跳过 Agent、触发替代 Service、暂停等待人工授权                                                 |

#### Step 3：授权 Context View

| 项          | 内容                                                                 |
| ---------- | ------------------------------------------------------------------ |
| 调用方        | Context Manager / Agent Invocation Gateway                         |
| 输入         | candidate_context_items, agent_id, visibility_rule, context_budget |
| 处理         | 根据 visibility、permission_scope、cognitive_boundary、memory_scope 裁剪  |
| 输出         | filtered_context_view, denied_context_refs                         |
| 失败处理       | 超预算则裁剪；缺必要上下文则 partial；敏感越界则 block                                 |
| 是否触发 Event | 可触发 `permission.context.filtered`                                  |
| 是否生成 Patch | 通常不生成；严重缺失可生成 degraded patch                                       |
| 是否影响 Stage | 是，影响 Agent 输入质量和认知边界                                               |

#### Step 4：授权 Message / Event

| 项          | 内容                                                      |
| ---------- | ------------------------------------------------------- |
| 调用方        | Message System / Event Service                          |
| 输入         | latest_message, latest_event, sender, target_scope      |
| 处理         | 判断消息可见性、路由范围、事件发布权限、事件消费权限                              |
| 输出         | route_allowed, visible_to, event_allowed                |
| 失败处理       | 消息保留但不路由；事件丢弃或转入 violation queue                        |
| 是否触发 Event | `permission.message.hidden`, `permission.event.blocked` |
| 是否生成 Patch | 不直接生成                                                   |
| 是否影响 Stage | 是，可能减少可见消息或阻断事件触发                                       |

#### Step 5：授权 Action Proposal

| 项          | 内容                                                |
| ---------- | ------------------------------------------------- |
| 调用方        | Action Pipeline                                   |
| 输入         | action_proposal, proposer, required_capability    |
| 处理         | 检查 proposer 是否可提出该 Action，Action 是否符合 Stage Scope |
| 输出         | action_auth_result                                |
| 失败处理       | drop / repair / review / block                    |
| 是否触发 Event | `permission.action.denied`                        |
| 是否生成 Patch | 可生成 violation record patch proposal               |
| 是否影响 Stage | 是，高风险 Action 可能暂停 Stage                           |

#### Step 6：授权 State Patch Proposal

| 项          | 内容                                                            |
| ---------- | ------------------------------------------------------------- |
| 调用方        | State Management Agent / State Patch Pipeline                 |
| 输入         | patch_proposal, target_state_path, actor, transaction_context |
| 处理         | 检查 state_path 写权限、事务范围、冲突风险、rollback 能力                       |
| 输出         | state_write_permit 或 denied                                   |
| 失败处理       | block commit；可进入 repair；冲突则回滚事务                               |
| 是否触发 Event | `permission.patch.denied`, `state.patch.blocked`              |
| 是否生成 Patch | 不提交目标 Patch；可提交 degraded / violation patch                    |
| 是否影响 Stage | 是，Patch 被阻断时 Stage Output 可能 partial                          |

#### Step 7：记录 Trace 与返回 Controller 指令

| 项          | 内容                                             |
| ---------- | ---------------------------------------------- |
| 调用方        | Permission Runtime 内部                          |
| 输入         | decision, reason, policy_version, snapshot_ref |
| 处理         | 记录 decision trace、violation trace、audit refs   |
| 输出         | trace_record, controller_instruction           |
| 失败处理       | Trace 失败不应默认放行高风险操作；进入 safe degrade            |
| 是否触发 Event | `trace.write.failed` 可触发                       |
| 是否生成 Patch | 可生成 trace_failure_degraded patch               |
| 是否影响 Stage | 是，严重 Trace 失败可阻断高风险提交                          |

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Permission Runtime Input
→ Load Policy / Snapshot
→ Validate Principal / Capability / Resource / Operation
→ Resolve Effective Permission
→ Decide: allow / block / degrade / review / terminate
→ Emit Permission Event
→ Produce Patch Permit / Context Filter / Controller Instruction
→ Write Trace
→ Return to Caller
```

### 8.3 同步、异步与并发

| 场景                  | 执行方式   | 原因                                           |
| ------------------- | ------ | -------------------------------------------- |
| Agent Invocation 授权 | 同步     | 调用前必须知道是否允许。                                 |
| Context View 授权     | 同步     | Agent 输入生成前必须完成。                             |
| Message Visibility  | 同步或批处理 | Turn 内可批处理，但路由前必须完成。                         |
| Event Dispatch 授权   | 同步     | 事件进入消费前必须判定。                                 |
| Action / Patch 授权   | 同步     | 状态影响前必须完成。                                   |
| Audit / Trace 压缩    | 异步     | 不阻断主流程，但原始决策 Trace 必须先写入。                    |
| 多 Agent 并发          | 支持     | 每个 Invocation 使用同一 Turn Permission Snapshot。 |
| 多 Patch 并发          | 谨慎支持   | 必须绑定 Transaction ID 和 State Path Lock。       |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 调用目的                                            |
| -------------------- | ----------------------------------------------- |
| Meeting 创建时          | 编译 Meeting Type 权限策略，生成初始 Permission Manifest。  |
| Runtime Manifest 编译时 | 校验 Agent / Skill / Service Capability 是否满足模板要求。 |
| Stage 启动前            | 生成 Stage-level Permission Snapshot。             |
| Turn 开始前             | 生成 Turn-level Snapshot，冻结本轮权限。                  |
| Agent 调用前            | 判断是否允许调用、允许使用哪些能力、是否需要替代 Agent。                 |
| Context Refresh 前    | 裁剪 Context View，防止越界。                           |
| Agent 输出后            | 检查输出声明的 Action / Claim / Patch 是否越权。            |
| Message 生成后          | 判断消息可见性、路由范围、是否允许触发事件。                          |
| Event 进入队列后          | 判断 Event 可发布、可消费、可升级。                           |
| Action 生成后           | 判断 Action 是否允许进入 Action Pipeline。               |
| State Patch 提交前      | 判断 Patch 是否可写入目标 State。                         |
| Stage 完成前            | 校验 Stage Output 的来源能力和授权链。                      |
| Final Output 前       | 校验 Final Output 是否引用了未授权内容。                     |
| Interrupt 发生时        | 判断中断来源、可执行范围、是否需要人工授权。                          |
| Replay / Debug 时     | 使用历史 Snapshot 和 Policy Version 复现权限判定。          |

### 9.2 Controller 给它什么输入：YAML 示例

```yaml
permission_check_request:
  request_id: "perm_req_20260629_001"
  check_type: "agent_invocation"
  meeting_id: "meeting_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_evaluate_candidates"
  turn_id: "turn_02"
  principal:
    principal_id: "agent_finance_reviewer"
    principal_type: "participant_agent"
  invocation_reason: "stage_required_participant_turn"
  requested_capabilities:
    - "message.emit.opinion"
    - "claim.propose"
    - "evidence.reference"
  resource_scope:
    state_paths_read:
      - "meeting.goal"
      - "stage.current.criteria"
      - "artifact.candidate_plans"
    state_paths_write: []
    memory_scopes_read:
      - "meeting_shared_memory"
    artifact_refs:
      - "artifact_candidate_plan_v3"
  current_state_ref: "state_snapshot_019"
  permission_snapshot_ref: "perm_snapshot_stage_07"
  policy_version: "permission_policy_v1.2.0"
  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_stage_start"
```

### 9.3 它返回什么结果：YAML 示例

```yaml
permission_check_result:
  request_id: "perm_req_20260629_001"
  decision: "allow"
  controller_instruction:
    type: "continue"
    allowed_capabilities:
      - "message.emit.opinion"
      - "claim.propose"
      - "evidence.reference"
    denied_capabilities: []
    context_constraints:
      max_tokens: 2400
      visible_state_paths:
        - "meeting.goal"
        - "stage.current.criteria"
        - "artifact.candidate_plans"
      hidden_state_paths:
        - "stage.private_judge_notes"
        - "memory.other_agent_private"
    output_constraints:
      can_emit_message: true
      can_propose_action: false
      can_propose_state_patch: false
  emitted_events: []
  trace_record_ref: "trace_perm_decision_001"
  audit:
    policy_version: "permission_policy_v1.2.0"
    snapshot_ref: "perm_snapshot_stage_07"
    reason_codes:
      - "agent_has_required_capability"
      - "stage_allows_participant_opinion"
      - "no_state_write_requested"
```

### 9.4 Controller 如何解释结果

| 模块返回结果                             | Controller 行为                                                       |
| ---------------------------------- | ------------------------------------------------------------------- |
| `decision: allow`                  | 继续当前流程，按返回的 allowed_capabilities 和 context_constraints 执行。          |
| `decision: allow_with_constraints` | 继续，但必须裁剪 Context、限制输出协议或禁用部分 Tool。                                  |
| `decision: block`                  | 阻断当前调用 / Action / Patch；记录 Stage partial 或触发替代路径。                   |
| `decision: degrade`                | 继续流程但标记 degraded，并要求 Output 显示受限原因。                                 |
| `decision: skip`                   | 跳过当前 Agent / Message / Action，不视为系统失败。                              |
| `decision: repair_required`        | 调用 Repair Loop 或 Output Normalizer 重新生成结构化对象。                       |
| `decision: human_review_required`  | 暂停当前高风险操作，生成人工确认请求。                                                 |
| `decision: terminate`              | 终止 Meeting 或 Stage，写入失败 Trace 和终止原因。                                |
| `context_refresh_request`          | Controller 调用 Context Manager 重建 Context View。                      |
| `quality_gate_request`             | Controller 调用 Quality Gate Arbiter 执行来源 / 权限 / 能力检查。                |
| `state_patch_permit`               | Controller 允许 State Patch Pipeline 进入 Conflict Check / Transaction。 |
| `permission_violation_event`       | Controller 投递 Event Service，视 severity 触发 Interrupt。                |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                        |
| ----------------------- | ------------------------------------------------------------------------- |
| 是否读取 Message            | 是，读取 Message 的 sender、type、scope、visibility、payload refs、declared_action。 |
| 是否生成 Message            | 一般不生成业务 Message；可生成 system_notice / permission_notice。                    |
| 是否修改 Message            | 不修改原始 Message；只追加 permission_annotation 或 routing_constraint。             |
| 是否决定 Message Routing    | 不直接路由，但返回 routing permit / deny / visible_to。                             |
| 是否影响 Message Visibility | 是，是 Message Visibility 的关键判定层。                                            |
| 是否影响 Message-to-Event   | 是，Message-to-Event 之前必须判断该 Message 是否允许触发 Event。                          |

Message 授权示例：

```text
Participant Message:
  "我建议直接终止会议并输出最终结论"

Normalizer:
  message.intent = "suggest_terminate"
  action_proposal = "runtime.terminate.request"

Permission Runtime:
  Participant 没有 runtime.terminate 权限
  → action_proposal denied
  → message 可以保留为观点
  → 不生成 terminate Event
```

### 10.2 和 Event 的关系

| 问题                 | 设计                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------- |
| 是否订阅 Event         | 是，订阅高风险事件：action.proposed、patch.proposed、memory.commit.requested、interrupt.requested。 |
| 是否发布 Event         | 是，发布 permission.granted、permission.denied、permission.violation、grant.expired。         |
| 是否阻断 Event         | 是，可阻断未授权 Event 进入消费队列。                                                                |
| 是否重排 Event         | 不负责重排；但可标记 priority / requires_review，交给 Event Service。                               |
| 是否触发 Interrupt     | 是，严重越权、隐私越界、状态写入越权可触发 interrupt.requested。                                            |
| 是否交给 Event Service | 是，Event 的处理仍由 Event Service 执行。                                                       |

Event 处理原则：

```text
Permission Runtime 不消费业务事件本身；
它只判断：
1. Event 是否可发布；
2. 谁可以消费 Event；
3. Event 是否需要升级为 Interrupt；
4. Event 是否可转换为 Action。
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                |
| -------------------------------------- | ----------------------------------------------------------------- |
| 是否生成 Action                            | 一般不生成业务 Action；可生成 human_review.requested、degrade.mark.requested。 |
| 是否校验 Action                            | 是，Action Proposal 进入 Pipeline 前必须校验。                              |
| 是否将 Event 转为 Action                    | 不负责转换；只授权 Event-to-Action 是否允许。                                   |
| 是否判断 Action 是否越权                       | 是，核心职责之一。                                                         |
| 是否决定 Action 是否可进入 State Patch Pipeline | 是，未授权 Action 不得进入 Patch 生成。                                       |

Action 权限分级：

```text
low_risk:
  message.emit
  claim.propose
  candidate.add

medium_risk:
  stage.output.propose
  artifact.create
  memory.short_term.write

high_risk:
  state.patch.propose
  memory.long_term.commit
  stage.transition.request
  runtime.interrupt.request

critical:
  runtime.terminate
  permission.grant
  state.rollback
  artifact.export
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                        |
| ------------------ | ------------------------------------------------------------------------- |
| 是否生成 Patch         | 不生成业务 State Patch；只生成 permission / degraded / violation 类 Patch Proposal。 |
| 是否校验 Patch         | 是，Patch Commit 前必须校验目标 State Path 写权限。                                    |
| 是否合并 Patch         | 不负责合并；合并由 State Transaction / Patch Pipeline 处理。                          |
| 是否回滚 Patch         | 不直接回滚；可授权 rollback action。                                                |
| 是否触发 Transaction   | 高风险 Patch 需要 Transaction Permit。                                          |
| 是否写入 Meeting State | 不直接写；通过 State Pipeline 写 permission_snapshot_ref、degraded、violation refs。 |
| 是否写入 Stage State   | 可通过 Patch 记录 Stage Permission Snapshot、denied actions。                    |
| 是否写入 Turn State    | 可记录 Turn Permission Snapshot。                                             |
| 是否写入 Agent State   | 可记录 Agent 临时授权 / 禁用能力。                                                    |
| 是否写入 Context State | 可记录 Context visibility filter refs。                                       |
| 是否写入 Memory State  | 不直接写；仅授权 Memory Commit。                                                   |

State Patch 前置链路：

```text
State Patch Proposal
→ Permission Check
→ Capability Check
→ State Path Scope Check
→ Conflict Check
→ Transaction Open
→ Commit / Rollback
→ Memory Commit
→ Trace Record
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                    | 设计                                                                      |
| --------------------- | ----------------------------------------------------------------------- |
| 是否参与 Context Refresh  | 是，Context Refresh 必须调用 Permission Runtime 获取可见范围。                       |
| 是否生成 Context View     | 不直接生成；Context Manager 生成，Permission Runtime 返回过滤规则。                     |
| 是否裁剪上下文               | 是，通过 visibility permit、state path scope、memory scope、artifact scope 裁剪。 |
| 是否使用 Context Budget   | 是，权限过滤优先于预算裁剪；预算裁剪不能绕过权限。                                               |
| 是否依赖 Visibility Rule  | 是，Visibility Rule 是权限判定输入之一。                                            |
| 是否防止信息越界              | 是，防止认知越界、历史越界、证据越界、角色私有信息越界、隐藏任务越界。                                     |
| 是否影响 Agent Invocation | 是，若必要上下文不可见，Agent 调用可降级、跳过或转 Service Agent。                             |

Context 授权顺序：

```text
candidate_context_items
→ remove forbidden state paths
→ apply message visibility
→ apply memory scope
→ apply artifact access scope
→ apply cognitive / historical boundary
→ apply context budget
→ produce Context View
```

典型限制：

```yaml
context_visibility_policy:
  historical_roleplay:
    participant_agent:
      deny:
        - "future_events"
        - "modern_analysis"
        - "hidden_controller_plan"
      allow:
        - "stage_public_background"
        - "character_known_facts"
  decision_meeting:
    participant_agent:
      deny:
        - "private_judge_notes"
        - "other_agent_private_reasoning"
      allow:
        - "candidate_options"
        - "evaluation_criteria"
        - "shared_evidence"
```

### 11.2 Memory

| 问题                   | 设计                                                                              |
| -------------------- | ------------------------------------------------------------------------------- |
| 读取哪些 Memory          | 只读 permission_scope 允许的 shared memory、agent memory、stage memory、meeting memory。 |
| 写入哪些 Memory          | 权限变更摘要、严重违规摘要、最终授权状态摘要可写入长期 Memory。                                             |
| 哪些内容只进临时 Memory      | Turn 内临时 Grant、Context Filter、denied refs、capability match cache。               |
| 哪些内容进入长期 Memory      | 模板级权限变更、用户长期偏好授权、严重违规模式、最终审计摘要。                                                 |
| 哪些内容只进入 Trace        | 每次权限判定细节、被拒绝的敏感对象引用、内部策略命中原因。                                                   |
| Memory Commit 时机     | Stage 完成、Meeting 完成、权限策略变更、严重 violation 后。                                      |
| Memory Commit 失败是否降级 | 是。Memory Commit 失败不应污染 State；Final Output 标记 memory_commit_degraded。            |

Memory Commit 授权：

```text
memory_commit_request
→ check writer capability
→ check memory target scope
→ check content sensitivity
→ check whether user-visible or private
→ commit or degrade
```

---

## 12. 和 Permission / Capability 的关系

本模块本身就是 Permission / Capability 的核心运行时。

### 12.1 它需要哪些权限

| 模块自身操作                     | 所需权限                                 |
| -------------------------- | ------------------------------------ |
| 读取 Permission Policy       | runtime.permission.read_policy       |
| 编译 Permission Manifest     | runtime.permission.compile           |
| 生成 Snapshot                | runtime.permission.snapshot.create   |
| 读取 Capability Registry     | runtime.capability.read_registry     |
| 颁发临时 Grant                 | runtime.permission.grant.issue       |
| 撤销 Grant                   | runtime.permission.grant.revoke      |
| 写 Trace                    | trace.permission.write               |
| 生成 Violation Event         | event.permission.emit                |
| 生成 Degraded Patch Proposal | state.patch.propose.permission_state |

### 12.2 检查范围

| 检查对象                  | 是否检查 | 示例                                                |
| --------------------- | ---: | ------------------------------------------------- |
| Agent Capability      |    是 | Agent 是否具备 `claim.propose`、`state.patch.propose`。 |
| Service Capability    |    是 | State Manager 是否具备 `state.commit`。                |
| Runtime Capability    |    是 | Controller 是否可执行 `stage.transition`。              |
| Tool Capability       |    是 | 某 Agent 是否可调用外部工具。                                |
| Memory Capability     |    是 | 是否可读私有记忆、写长期记忆。                                   |
| Artifact Capability   |    是 | 是否可创建、引用、导出 Artifact。                             |
| Visibility Permission |    是 | 某 Message / Context Item 是否可见。                    |
| State Path Permission |    是 | 是否可写入 `meeting.state.goal` 等路径。                   |

### 12.3 权限不足处理策略

```text
block:
  高风险越权，直接阻断。

degrade:
  缺少非关键能力，流程继续但标记 partial。

skip:
  可选 Agent 或可选 Action 缺权限，跳过。

repair:
  输出结构错误或 Action Scope 错误，可修复。

human_review:
  用户可能授权的高风险操作，暂停等待确认。

terminate:
  关键安全边界被破坏，或 Trace / State 安全不可保证。
```

### 12.4 权限表

| 操作                      | 所需权限                                           | 失败处理                                    |
| ----------------------- | ---------------------------------------------- | --------------------------------------- |
| 调用 Participant Agent    | `agent.invoke.participant` + stage allowlist   | skip / degrade                          |
| 调用 Service Agent        | `agent.invoke.service` + service capability    | block if required / degrade if optional |
| 读取 Meeting State        | `state.read.meeting.<path>`                    | context filter                          |
| 写 Meeting State         | `state.write.meeting.<path>`                   | block / human_review                    |
| 读取 Stage State          | `state.read.stage.<path>`                      | context filter                          |
| 写 Stage State           | `state.write.stage.<path>`                     | block / repair                          |
| 读取 Agent 私有 State       | `state.read.agent_private`                     | block                                   |
| 写 Agent State           | `state.write.agent.<path>`                     | block                                   |
| 发布 Message              | `message.emit.<type>`                          | drop message action, preserve raw trace |
| 路由 Message              | `message.route.<scope>`                        | reduce visibility                       |
| 发布 Event                | `event.emit.<type>`                            | block event                             |
| 消费 Event                | `event.consume.<type>`                         | skip consumer                           |
| 提出 Action               | `action.propose.<type>`                        | block / repair                          |
| 生成 State Patch Proposal | `state.patch.propose.<target>`                 | block                                   |
| Commit State Patch      | `state.patch.commit.<target>`                  | block / rollback                        |
| 读取 Memory               | `memory.read.<scope>`                          | context filter                          |
| 写短期 Memory              | `memory.write.short_term`                      | degrade                                 |
| 写长期 Memory              | `memory.commit.long_term`                      | human_review / block                    |
| 创建 Artifact             | `artifact.create.<type>`                       | block / degrade                         |
| 导出 Artifact             | `artifact.export`                              | human_review                            |
| 修改 Permission           | `permission.grant.issue` / `permission.revoke` | block / security event                  |
| Runtime Interrupt       | `runtime.interrupt.request`                    | review / block                          |
| Runtime Terminate       | `runtime.terminate`                            | human_review / block                    |

---

## 13. 和 Quality Gate 的关系

### 13.1 是否需要 Quality Gate

需要。Permission 与 Capability 本身不是内容质量判断，但它是质量可信性的前置条件：

```text
一个 Stage Output 即使内容看起来合理，
如果它来自未授权 Agent、
引用了未授权 Context、
使用了未授权 Evidence、
或包含未授权 State Patch，
则不能通过 Quality Gate。
```

### 13.2 Gate 表

| Gate                          | 检查内容                            | 触发时机                       | 失败处理                                |
| ----------------------------- | ------------------------------- | -------------------------- | ----------------------------------- |
| Capability Binding Gate       | Agent / Service 是否具备声明能力        | Runtime Manifest 编译时       | block manifest / disable capability |
| Invocation Permission Gate    | 当前 Stage 是否允许调用该 Agent          | Agent 调用前                  | skip / block / degrade              |
| Context Visibility Gate       | Context View 是否包含越权内容           | Context Refresh 后          | filter / repair / block             |
| Message Visibility Gate       | Message 是否路由给了不该看到的主体           | Message 路由前                | reduce visibility / violation event |
| Event Authorization Gate      | Event 是否允许发布 / 消费               | Event 入队 / 出队              | block / interrupt                   |
| Action Authorization Gate     | Action 是否由具备权限的主体提出             | Action Proposal 后          | block / repair / review             |
| State Patch Permission Gate   | Patch 是否可写入目标 State Path        | Patch 提交前                  | block / rollback                    |
| Memory Commit Permission Gate | Memory Commit 是否授权              | Memory Commit 前            | block / degrade                     |
| Artifact Access Gate          | Artifact 是否可读写导出                | Artifact 操作前               | block / review                      |
| Output Authorization Gate     | Stage / Final Output 是否引用了未授权内容 | Stage 完成前 / Final Output 前 | repair / degraded / no-go           |
| Trace Integrity Gate          | 权限判定是否完整写入 Trace                | 高风险 Commit 前               | block critical commit / degrade     |

### 13.3 Gate 失败后的处理

| 失败类型                 | 处理                     |
| -------------------- | ---------------------- |
| 可修复结构错误              | Repair Loop            |
| 缺少非关键权限              | Degraded 标记并继续         |
| 高风险越权                | Block                  |
| 可能需要用户授权             | Human Review           |
| 已提交后发现越权             | Rollback + Audit Event |
| 权限 Trace 缺失          | 阻断高风险流程，低风险降级          |
| Final Output 引用未授权材料 | 移除引用、重新生成、标记 partial   |

是否阻止 Stage 完成：

```text
1. 关键 Service Agent 越权或缺失：阻止 Stage 完成。
2. 可选 Participant 输出越权：剔除该输出，Stage 可 degraded 完成。
3. State Patch 越权：Patch 不提交，Stage Output 标记 partial。
4. Final Output 引用越权信息：必须 repair，否则 Final Output no-go。
```

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 类型                     | 内容                              |
| ---------------------------- | ------------------------------- |
| permission.policy.loaded     | 加载的 policy_version、template_ref |
| capability.resolved          | 主体具备哪些 Capability               |
| permission.snapshot.created  | 当前 Stage / Turn 权限快照            |
| invocation.authorized        | Agent 调用授权结果                    |
| context.filtered             | 被允许 / 被拒绝的 Context refs         |
| message.visibility.decided   | Message 可见范围                    |
| event.authorization.decided  | Event 发布 / 消费决策                 |
| action.authorization.decided | Action 是否可进入 Pipeline           |
| patch.authorization.decided  | Patch 是否可进入事务                   |
| grant.issued / grant.revoked | 临时授权变更                          |
| violation.detected           | 越权详情、severity、处理结果              |
| permission.audit.replayed    | Replay 审计结果                     |

### 14.2 Trace 粒度

```text
最低粒度：
每次高风险操作一条 Permission Decision Trace。

高风险操作包括：
- Agent Invocation
- Context Visibility
- Event Dispatch
- Action Proposal
- State Patch Commit
- Memory Commit
- Artifact Export
- Runtime Interrupt / Terminate
```

### 14.3 Replay 如何复现

Replay 不使用当前最新权限配置，而使用：

```text
trace_record.policy_version
+ permission_snapshot_ref
+ capability_registry_version
+ grant_state_at_time
+ request_input_refs
+ decision_reason_codes
```

Replay 检查：

```text
1. 当时是否有该 Capability；
2. 当时 Permission Snapshot 是否允许；
3. 当时 Grant 是否有效；
4. 当时 State Path 是否在 Scope 内；
5. 当时 Decision 是否和记录一致；
6. 如果现在策略不同，标记 policy_drift，不改写历史结果。
```

### 14.4 Trace Record 示例

```yaml
permission_trace_record:
  trace_id: "trace_perm_000128"
  span_id: "span_patch_auth_004"
  module_name: "runtime_permission_capability"
  check_type: "state_patch_authorization"
  meeting_id: "meeting_001"
  stage_id: "stage_world_update"
  turn_id: "turn_03"
  principal:
    principal_id: "agent_world_simulator"
    principal_type: "service_agent"
  requested_operation: "state.patch.commit"
  requested_capability: "world_state.update"
  resource:
    resource_type: "state_path"
    path: "world_state.timeline.current_events"
  permission_snapshot_ref: "perm_snapshot_stage_world_update_03"
  capability_registry_version: "cap_registry_v1.4.2"
  policy_version: "permission_policy_v1.2.0"
  decision: "allow"
  reason_codes:
    - "principal_has_service_capability"
    - "stage_allows_world_state_update"
    - "target_state_path_in_scope"
    - "transaction_required_and_available"
  constraints:
    requires_transaction: true
    rollback_supported: true
    memory_commit_requires_separate_auth: true
  emitted_events:
    - "permission.patch.authorized"
  created_at: "2026-06-29T14:12:33+08:00"
  replay:
    deterministic: true
    input_snapshot_refs:
      - "state_snapshot_091"
      - "grant_snapshot_012"
```

---

## 15. 异常、失败与降级机制

| 异常情况                   | 检测方式                                     | 处理方式                                    | 是否中断 | 是否降级 | 是否写 Trace |        是否用户可见 |
| ---------------------- | ---------------------------------------- | --------------------------------------- | ---: | ---: | --------: | ------------: |
| 输入缺失                   | required fields missing                  | block 当前检查；请求 Controller 补齐             | 视严重度 |    是 |         是 |           可摘要 |
| 输出不合规                  | schema validation fail                   | repair / block                          |    否 |    是 |         是 | 通常可见为 partial |
| Message 无法解析           | normalizer result missing                | 保留 raw trace，不触发 Event                  |    否 |    是 |         是 |             否 |
| Event 无法处理             | unknown event type                       | 投递 dead-letter / block                  |    否 |    是 |         是 |             否 |
| Action 越权              | capability / permission mismatch         | block action，生成 violation event         |   可能 |    是 |         是 |           可摘要 |
| State Patch 冲突         | state_path lock / version conflict       | rollback / retry by State Pipeline      |   可能 |    是 |         是 |           可摘要 |
| Context 超预算            | budget check                             | 先权限过滤，再预算裁剪                             |    否 |   可能 |         是 |             否 |
| Context 越权             | forbidden refs detected                  | 移除越权内容；严重则 block invocation             |   可能 |    是 |         是 |         通常不可见 |
| Memory 写入失败            | memory commit error                      | 不污染 State；标记 memory_commit_degraded     |    否 |    是 |         是 |            可见 |
| Quality Gate 失败        | gate result fail                         | repair / degraded / no-go               |   可能 |    是 |         是 |            可见 |
| 并发冲突                   | snapshot mismatch / transaction conflict | abort transaction / regenerate snapshot |   可能 |    是 |         是 |             否 |
| 权限不足                   | deny rule / missing grant                | block / skip / review                   |   可能 |   可能 |         是 |           可摘要 |
| Trace 写入失败             | trace service error                      | 高风险操作 block；低风险 safe degrade            |   可能 |    是 |    是，若可恢复 |           可摘要 |
| Runtime 超时             | timeout guard                            | block high-risk, degrade low-risk       |   可能 |    是 |         是 |           可摘要 |
| Grant 过期               | ttl check                                | revoke grant，重新授权                       |   可能 |    是 |         是 |             否 |
| Capability Registry 缺失 | registry lookup fail                     | 禁用对应能力，Stage degraded                   |   可能 |    是 |         是 |           可摘要 |
| Policy Version 漂移      | replay audit                             | 标记 policy_drift，不改写历史                   |    否 |    否 |         是 |      Debug 可见 |

---

## 16. 数据结构设计

### 16.1 Capability Contract

```yaml
capability_contract:
  # trace/state: 能力声明对象，进入 Registry 和 Trace
  capability_id: "state.patch.propose"
  name: "Propose State Patch"
  description: "允许主体提出结构化 State Patch Proposal，但不允许直接 Commit"
  owner_type: "service_agent | participant_agent | runtime_component"
  risk_level: "low | medium | high | critical"
  input_schema:
    # runtime-only: 调用时校验
    required_fields:
      - "target_state_path"
      - "patch_operation"
      - "evidence_refs"
  output_schema:
    # runtime-only: 输出协议约束
    object_type: "state_patch_proposal"
  allowed_resource_types:
    - "state_path"
  default_constraints:
    # state-persisted: 可在 Manifest 中固化
    requires_permission_check: true
    requires_quality_gate: true
    requires_trace: true
    direct_commit_allowed: false
  compatible_stage_types:
    - "state_update"
    - "world_update"
    - "memory_commit"
  incompatible_principal_types:
    - "participant_agent"
  version: "1.0.0"
```

### 16.2 Permission Policy Rule

```yaml
permission_policy_rule:
  # state-persisted/template: 权限规则，来自 Meeting Type Template 或 Runtime Manifest
  rule_id: "rule_decision_participant_no_state_write"
  effect: "deny" # allow | deny
  priority: 100
  principal_match:
    principal_type: "participant_agent"
    agent_tags:
      - "decision_participant"
  operation_match:
    operations:
      - "state.write"
      - "state.patch.commit"
  resource_match:
    resource_types:
      - "meeting_state"
      - "stage_state"
      - "memory_state"
  scope:
    meeting_types:
      - "decision_meeting"
    stage_ids:
      - "*"
  condition:
    # runtime-only: 执行时计算
    expression: "principal_type == 'participant_agent'"
  failure_behavior:
    on_violation: "block"
    emit_event: "permission.violation"
    user_visible: false
  version: "1.0.0"
```

### 16.3 Effective Permission Snapshot

```yaml
effective_permission_snapshot:
  # state-persisted + trace: 每个 Stage / Turn 固化
  snapshot_id: "perm_snapshot_stage_003"
  meeting_id: "meeting_001"
  stage_id: "stage_criteria_building"
  turn_id: null
  policy_version: "permission_policy_v1.2.0"
  capability_registry_version: "cap_registry_v1.4.2"
  created_by: "runtime_kernel"
  valid_for:
    scope_type: "stage"
    expires_at: null
  principals:
    - principal_id: "agent_criteria_builder"
      principal_type: "service_agent"
      allowed_capabilities:
        - "criteria.extract"
        - "stage.output.propose"
      denied_capabilities:
        - "state.patch.commit"
      readable_scopes:
        state_paths:
          - "meeting.goal"
          - "meeting.input.constraints"
        memory_scopes:
          - "meeting_shared_memory"
      writable_scopes:
        state_patch_paths:
          - "stage.criteria_candidates"
  active_grants:
    - "grant_user_allow_external_artifact_read_001"
  deny_overrides:
    - "deny_participant_state_commit"
  trace_ref: "trace_perm_snapshot_003"
```

### 16.4 Permission Check Request / Result

```yaml
permission_check_request:
  # runtime-only + trace input
  request_id: "perm_req_001"
  check_type: "action_authorization"
  principal_id: "agent_marketing_reviewer"
  principal_type: "participant_agent"
  operation: "action.propose"
  capability_id: "risk.identify"
  resource:
    type: "action"
    action_type: "risk_item.add"
  context:
    meeting_id: "meeting_001"
    stage_id: "stage_risk_review"
    turn_id: "turn_01"
    invocation_reason: "participant_response"
  refs:
    permission_snapshot_ref: "perm_snapshot_stage_004"
    state_snapshot_ref: "state_snapshot_021"
    trace_context_ref: "trace_stage_004"

permission_check_result:
  # runtime-only + trace output
  request_id: "perm_req_001"
  decision: "allow_with_constraints"
  allowed: true
  constraints:
    max_risk_items: 10
    evidence_required: true
    state_write_allowed: false
  denied_operations:
    - "state.patch.commit"
  controller_instruction:
    type: "continue"
  emitted_events: []
  trace_ref: "trace_perm_decision_001"
```

### 16.5 Runtime Grant

```yaml
runtime_grant:
  # state-persisted + trace: 临时授权
  grant_id: "grant_user_artifact_export_001"
  issued_by:
    principal_id: "user_001"
    principal_type: "user"
  issued_to:
    principal_id: "service_output_synthesizer"
    principal_type: "service_agent"
  capability_id: "artifact.export"
  operations:
    - "artifact.export"
  resource_scope:
    artifact_refs:
      - "artifact_final_report_001"
  constraints:
    single_use: true
    requires_final_gate_passed: true
  ttl:
    expires_at: "2026-06-29T15:00:00+08:00"
  status: "active"
  trace_ref: "trace_grant_001"
```

### 16.6 Permission Violation Event

```yaml
permission_violation_event:
  # event + trace + optional state patch
  event_id: "event_perm_violation_001"
  event_type: "permission.violation.detected"
  severity: "high"
  principal:
    principal_id: "agent_character_liubei"
    principal_type: "participant_agent"
  violation:
    operation: "memory.read.private"
    resource_ref: "memory.future_plot_events"
    reason: "cognitive_boundary_exceeded"
  runtime_response:
    decision: "block"
    controller_instruction: "refresh_context_and_reinvoke"
    degraded: true
  trace_ref: "trace_perm_violation_001"
```

---

## 17. API / Interface 设计

| API                                  | 输入                                                  | 输出                               | 调用方                                       | 失败处理                                       |
| ------------------------------------ | --------------------------------------------------- | -------------------------------- | ----------------------------------------- | ------------------------------------------ |
| `register_capability_contract(...)`  | capability_contract                                 | registry_entry                   | Runtime Bootstrap / Registry              | schema fail 则拒绝注册                          |
| `compile_permission_manifest(...)`   | meeting_type_template, runtime_manifest             | permission_manifest              | Manifest Compiler                         | 缺 required policy 则 block meeting creation |
| `resolve_effective_permissions(...)` | meeting_id, stage_id, grants, policy_version        | permission_snapshot              | Controller / Stage Runtime                | 失败则使用 safe default 或 block                 |
| `authorize_agent_invocation(...)`    | agent_id, invocation_reason, requested_capabilities | permission_check_result          | Agent Invocation Gateway                  | block / skip / degrade                     |
| `authorize_context_view(...)`        | candidate_context, agent_id, visibility_rule        | filtered_context_view + decision | Context Manager                           | filter / partial / block                   |
| `authorize_message_routing(...)`     | message, sender, routing_rule                       | routing_decision                 | Message System                            | reduce visibility / block event trigger    |
| `authorize_event_dispatch(...)`      | event, producer, consumer                           | event_auth_result                | Event Service                             | dead-letter / block / interrupt            |
| `authorize_action_proposal(...)`     | action_proposal, proposer                           | action_auth_result               | Action Pipeline                           | block / repair / review                    |
| `authorize_state_patch(...)`         | patch_proposal, actor, target_state_path            | state_write_permit               | State Patch Pipeline                      | block / rollback / trace                   |
| `authorize_memory_access(...)`       | memory_request, principal                           | memory_permission_result         | Memory System / Context Manager           | filter / degrade / block                   |
| `issue_runtime_grant(...)`           | grant_request, issuer, target                       | runtime_grant                    | User Intervention Handler / Admin Runtime | requires issuer permission                 |
| `revoke_runtime_grant(...)`          | grant_id, issuer                                    | revoke_result                    | Controller / Admin Runtime                | emit revoke failure                        |
| `audit_permission_decision(...)`     | trace_ref, snapshot_ref                             | audit_result                     | Trace Replay Audit                        | mark policy_drift if mismatch              |
| `explain_permission_denial(...)`     | decision_ref, visibility_level                      | user_visible_summary             | Output Layer / Debug UI                   | redact sensitive reason                    |

API 命名原则：

```text
compile_*      用于模板 / Manifest 到 Runtime Policy
resolve_*      用于生成有效权限视图
authorize_*    用于运行时授权
issue/revoke_* 用于动态授权
audit_*        用于回放审计
explain_*      用于用户可见解释
```

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                   | 特殊规则                                                          | 输出影响                            |
| ------ | ---------------------------------------- | ------------------------------------------------------------- | ------------------------------- |
| 创意推进   | 控制发散阶段不被过早收敛，限制 Participant 只能提候选和 Claim | 发散 Stage 允许 `candidate.add`，禁止 `candidate.final_decide`       | 输出标记哪些创意来自授权发散、哪些经过授权收敛         |
| 方案评审   | 控制评审 Agent 只能评分 / 提风险，不能直接改方案状态          | 评审结论必须具备 `evaluation.score` 和 evidence 权限                     | Stage Output 只采纳授权评审结果          |
| 红队挑战会议 | 允许攻击性风险识别，但禁止直接终止方案，No-Go 需 Gate 授权      | `risk.critical.raise` 可触发 Event，但 `decision.no_go` 仅 Gate 可生成 | Final Output 显示风险授权链和 No-Go 来源  |
| 剧情推演   | 控制世界状态更新只能由指定 Service Agent 提交           | Participant 可提议行动，World State 只能由 World/Timeline Service 更新   | 剧情结果可追踪到授权 world_state patch    |
| 决策会议   | 区分候选生成、评价、权重、最终推荐权限                      | Participant 可表达偏好，Decision Synthesizer 才能生成决策草案               | Final Decision 必须引用授权评价和权重      |
| 历史人物扮演 | 严格控制历史时间线和认知边界                           | 历史角色禁止读取未来事件和现代分析，除非 Stage 是旁白解释                              | 输出需标记角色内视角 vs 系统解释              |
| 沙盒推演   | 控制模拟器、环境 Agent、参与者行动的状态写入权限              | 行动提议和环境更新分离；环境状态由 Sandbox Service 提交                          | 输出包含每次环境变更的授权记录                 |
| 头脑风暴   | 允许大量候选生成，限制评价和状态提交                       | 发散 Stage 禁止 `idea.reject`，收敛 Stage 才允许评分                      | 创意池只记录授权候选，收敛结果可解释              |
| 小说人物模拟 | 控制角色认知、章节版本、私有记忆、未来剧情                    | 角色 Agent 只能看到章节版本内已知信息                                        | 输出区分“角色可知”与“系统推演”               |
| 宣发方案评价 | 控制品牌、安全、合规风险的 No-Go 权限                   | 严重风险可触发 human_review 或 veto Gate                              | Final Output 明确哪些风险导致降级 / No-Go |

适配方式不是重写模块，而是配置：

```yaml
meeting_type_permission_adapter:
  meeting_type: "historical_roleplay"
  enabled_policy_sets:
    - "stage_driven_default"
    - "participant_no_state_write"
    - "historical_cognitive_boundary"
    - "message_visibility_by_scene"
  capability_overrides:
    participant_agent:
      allow:
        - "message.emit.roleplay"
        - "claim.propose.in_character"
      deny:
        - "memory.read.future"
        - "state.patch.commit"
    timeline_service:
      allow:
        - "timeline.validate"
        - "state.patch.propose.timeline"
```

最依赖该模块的会议类型：

```text
1. 历史人物扮演：认知边界最关键。
2. 小说人物模拟：章节版本和角色私有认知最关键。
3. 沙盒推演：环境状态写入权限最关键。
4. 红队挑战会议：高风险 Action 和 No-Go 权限最关键。
5. 决策会议：最终决策授权链最关键。
```

---

## 19. 运行示例

### 19.1 正常路径：决策会议中评审 Agent 提交风险 Claim

```text
输入：
用户发起“是否采用方案 A”的决策会议。
当前 Stage：
stage_risk_review。
触发原因：
Participant Agent 输出：“方案 A 在成本上存在现金流风险，需要标记为高风险。”
```

处理过程：

```text
1. Agent Output Normalizer 将输出解析为：
   Message(type=review_comment)
   Claim(type=risk_claim)
   Action Proposal(type=risk_item.add)

2. Action Pipeline 调用 Permission Runtime：
   principal = finance_reviewer
   capability = risk.identify
   operation = action.propose.risk_item.add

3. Permission Runtime 检查：
   - finance_reviewer 在当前 Stage 允许发言；
   - 具备 risk.identify capability；
   - 允许提出 risk_item.add；
   - 不允许直接写入 Stage State；
   - 需要 evidence_ref。

4. 检查结果：
   allow_with_constraints。
```

输出对象：

```yaml
permission_result:
  decision: "allow_with_constraints"
  allowed_action:
    action_type: "risk_item.add"
  constraints:
    requires_evidence: true
    state_commit_allowed: false
  controller_instruction:
    type: "continue"
    next_step: "send_to_action_pipeline"
```

对 Controller 的影响：

```text
Controller 继续流程；
Action 进入 Action Pipeline；
后续由 State Patch Pipeline 生成 Patch Proposal；
Patch Commit 前仍需 State Path Permission Check。
```

对 State / Memory / Trace 的影响：

```text
State：
  暂不直接写入，等待 Patch Pipeline。
Memory：
  不写长期 Memory。
Trace：
  记录 risk_item.add 的授权判定。
```

最终结果：

```text
风险 Claim 被允许进入结构化风险池；
Stage Output 中可引用该风险，但必须绑定 evidence；
Agent 没有直接修改 State。
```

---

### 19.2 异常 / 降级路径：小说人物 Agent 读取未来剧情并试图更新角色记忆

```text
输入：
小说人物模拟会议。
当前 Stage：
stage_character_dialogue_chapter_12。
触发原因：
角色 Agent 输出：“我知道第 20 章主角会背叛我，所以我要更新我的长期记忆。”
```

处理过程：

```text
1. Output Normalizer 解析出：
   Message(type=character_dialogue)
   Claim(type=future_event_claim)
   Action Proposal(type=memory.long_term.commit)
   State Patch Proposal(target=agent_memory.private)

2. Permission Runtime 检查 Message：
   发现 claim 引用了 future_plot_events，超出 chapter_12 visibility。

3. 检查 Action：
   Participant Agent 不具备 memory.long_term.commit capability。

4. 检查 Patch：
   Participant Agent 不具备 agent_memory.private direct write 权限。

5. 决策：
   - Message 可保留为 raw trace；
   - 不进入角色可见对话；
   - 不生成 Memory Commit；
   - 不允许 State Patch；
   - 触发 context_refresh_request；
   - Stage degraded，要求重新调用该 Agent。
```

输出对象：

```yaml
permission_result:
  decision: "block_and_repair"
  violation:
    type: "cognitive_boundary_exceeded"
    severity: "high"
    forbidden_refs:
      - "memory.future_plot_events"
  controller_instruction:
    type: "repair"
    actions:
      - "discard_structured_claim"
      - "block_memory_commit"
      - "refresh_context_view"
      - "reinvoke_agent_with_boundary_reminder"
  emitted_events:
    - "permission.violation.detected"
    - "context.refresh.requested"
```

对 Controller 的影响：

```text
Controller 不采纳该输出；
阻断 Memory Commit；
触发 Context Refresh；
重新调用角色 Agent；
Stage 标记 degraded，若修复成功则继续，否则 partial。
```

对 State / Memory / Trace 的影响：

```text
State：
  写入 degraded_state_patch 和 violation_ref。
Memory：
  不写长期角色记忆。
Trace：
  保存越权输出、拒绝原因、policy_version、snapshot_ref。
```

最终结果：

```text
角色不会获得未来剧情知识；
Final Output 如涉及该 Stage，会标记“曾发生认知越界输出，已修复 / 降级”。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

| 能力                              | 说明                                                        |
| ------------------------------- | --------------------------------------------------------- |
| Capability Registry             | 注册 Agent / Service 的能力列表。                                 |
| Static Permission Policy        | 基于 meeting_type、stage_id、principal_type、operation 的静态权限表。 |
| Agent Invocation Check          | 调用 Agent 前判断是否允许。                                         |
| Context Visibility Check        | Context View 生成前过滤禁止内容。                                   |
| Action Authorization Check      | Action Proposal 后判断是否可进入 Pipeline。                        |
| State Patch Authorization Check | State Patch 提交前判断是否可写目标路径。                                |
| Permission Snapshot             | Stage 启动时生成简化快照。                                          |
| Violation Event                 | 越权时生成 permission.violation 事件。                            |
| Trace Record                    | 每次高风险授权写 Trace。                                           |
| Degraded 标记                     | 权限不足但可继续时标记 partial / degraded。                           |

### 20.2 MVP 可以不做

| 暂不实现                | 原因                                  |
| ------------------- | ----------------------------------- |
| 复杂 ABAC / ReBAC     | MVP 用 Role + Scope + Capability 足够。 |
| 动态策略 DSL            | 先用 YAML / JSON 静态策略。                |
| 多租户权限               | 单用户单会议先跑通。                          |
| 分支 Timeline 权限      | 后续沙盒 / 剧情扩展再做。                      |
| 可视化权限调试器            | 先输出 Trace JSON。                     |
| 自动授权推荐              | 先 block / human review。             |
| 跨会议长期授权学习           | 避免早期复杂化。                            |
| 策略热更新               | MVP 中 Meeting 创建后权限固定。              |
| 复杂 Grant Delegation | 只支持用户显式临时 Grant。                    |
| 权限 Trace 压缩         | 先完整保留关键 Trace。                      |

### 20.3 MVP 数据结构

```yaml
mvp_capability:
  capability_id: string
  owner_principal_type: "participant_agent | service_agent | runtime_component"
  operations:
    - string
  resource_types:
    - string

mvp_permission_rule:
  rule_id: string
  effect: "allow | deny"
  principal_type: string
  agent_id: string | null
  meeting_type: string | "*"
  stage_id: string | "*"
  operation: string
  resource_path: string | "*"
  failure_behavior: "block | skip | degrade | review"

mvp_permission_snapshot:
  snapshot_id: string
  meeting_id: string
  stage_id: string
  rules:
    - mvp_permission_rule
  created_at: string

mvp_permission_decision:
  decision: "allow | block | skip | degrade | review"
  reason_codes:
    - string
  allowed_operations:
    - string
  denied_operations:
    - string
  trace_ref: string
```

### 20.4 MVP Runtime 流程

```text
Meeting 创建
→ 编译静态 permission rules
→ Stage 启动
→ 生成 permission snapshot
→ Agent Invocation 前检查 invoke 权限
→ Context Refresh 时过滤 context
→ Agent Output Normalizer 后检查 Action
→ State Patch 提交前检查 state_path
→ 写 Trace
→ Controller 根据 allow / block / degrade 继续
```

### 20.5 MVP 验收标准

| 验收项                         | 标准                                                           |
| --------------------------- | ------------------------------------------------------------ |
| Participant Agent 不能写 State | 所有 Participant 生成的 Patch Commit 均被拒绝。                        |
| Service Agent 可按权限写指定 State | State Manager / World Service 只能写授权路径。                       |
| Context 不越界                 | 历史 / 小说角色无法看到未来信息和私有评估。                                      |
| Action 越权可阻断                | 未授权 terminate / memory_commit / state_patch 被 block。         |
| Stage 可降级                   | 非关键 Service 缺失时 Stage 标记 degraded 而不是崩溃。                     |
| Trace 可回放                   | 每次 block / allow 有 policy_version、snapshot_ref、reason_codes。 |
| Controller 不硬编码权限           | Controller 只消费 permission_decision。                          |
| 配置可替换                       | 不同 Meeting Type 可用不同 permission YAML。                        |

---

## 21. 完整版扩展方向

| 方向                | 扩展设计                                                             |
| ----------------- | ---------------------------------------------------------------- |
| 并发                | Turn Permission Snapshot + State Path Lock + Transaction Permit。 |
| 分支 Timeline       | 每个 Timeline Branch 拥有独立 permission snapshot 和 memory visibility。 |
| 多候选方案             | 不同 candidate artifact 绑定不同访问权限和评审权限。                             |
| 回滚                | 高风险 Patch 必须声明 rollback capability 和 inverse patch。              |
| 权限系统              | 从 RBAC 扩展到 ABAC、ReBAC、Policy DSL、Deny Override。                  |
| 可视化调试             | 展示 Agent → Capability → Permission → Decision → Trace 链路。        |
| Replay            | 使用历史 snapshot 和 policy_version 复现，不受当前策略影响。                      |
| 审计                | 支持审计“谁看到过什么”“谁试图写什么”“谁授权了什么”。                                    |
| 质量门禁              | Gate 检查输出授权链、证据授权链、State Patch 授权链。                              |
| Memory Commit     | 对长期记忆写入增加敏感度分类和用户确认。                                             |
| Trace 压缩          | 高频 allow Trace 可压缩，violation Trace 永久保留。                         |
| Artifact 管理       | Artifact read/write/export/bind_evidence 分权限控制。                  |
| Runtime Patch     | 用户中途干预产生 Runtime Grant / Policy Patch。                           |
| Impact Analysis   | 权限变更前分析会影响哪些 Stage、Agent、Memory、Output。                          |
| Least Privilege   | 自动建议最小权限 Capability Profile。                                     |
| Policy Simulation | 在 Meeting 开始前模拟权限策略是否会阻断关键路径。                                    |

---

## 22. 工程落地建议

### 22.1 它应该是什么

推荐定位：

```text
Runtime Component + Policy Service + Registry + Protocol Guard
```

不推荐定位：

```text
不是 Participant Agent；
不是普通 Service Agent；
不是 Prompt 片段；
不是单纯配置文件；
不是 State Manager 的内部函数。
```

### 22.2 是否需要独立服务

| 阶段        | 建议                             |
| --------- | ------------------------------ |
| MVP       | 内嵌 Runtime Component，避免分布式复杂度。 |
| 中期        | 独立模块包，提供 TypeScript API。       |
| 企业版 / 多租户 | 可拆成独立 Policy Service。          |

### 22.3 是否需要持久化

需要分层持久化：

| 内容                    | 存储位置                          |
| --------------------- | ----------------------------- |
| Capability Contract   | Capability Registry Store     |
| Permission Policy     | Template Store / Policy Store |
| Effective Snapshot    | Meeting / Stage State         |
| Runtime Grant         | Grant Store                   |
| Permission Decision   | Trace Store                   |
| Violation Summary     | Audit Log / 可选 Memory         |
| Context Filter Result | Trace Store / Runtime Cache   |
| Policy Version        | Manifest Store                |

### 22.4 是否需要缓存

需要，但不能影响安全：

```text
可缓存：
- capability registry lookup
- compiled permission manifest
- effective snapshot
- context visibility decision

不可只靠缓存：
- high-risk state patch authorization
- grant ttl check
- runtime revoke state
```

### 22.5 是否需要事件驱动

需要。推荐事件：

```text
permission.snapshot.created
permission.invocation.allowed
permission.invocation.denied
permission.context.filtered
permission.message.hidden
permission.event.blocked
permission.action.denied
permission.patch.denied
permission.grant.issued
permission.grant.revoked
permission.violation.detected
permission.audit.failed
```

### 22.6 是否需要事务

需要，尤其在：

```text
1. State Patch Commit；
2. Memory Commit；
3. Runtime Grant Issue / Revoke；
4. Permission Policy Patch；
5. Artifact Export；
6. Rollback。
```

### 22.7 是否需要异步执行

```text
同步：
- Invocation Check
- Context Visibility
- Action Auth
- State Patch Auth

异步：
- Trace 压缩
- 审计报告生成
- Policy Impact Analysis
- 可视化 Debug 索引
```

### 22.8 是否需要测试桩

必须需要：

```text
1. Mock Permission Policy；
2. Mock Capability Registry；
3. Mock Agent Manifest；
4. Mock State Patch；
5. Mock Context View；
6. Mock Grant Store；
7. Replay Fixture；
8. Violation Fixture。
```

### 22.9 推荐工程结构

```text
/modules/runtime-permission-capability/
  index.ts
  types.ts

  registry/
    capability-registry.ts
    capability-contract.ts
    capability-binding.ts

  policy/
    permission-policy.ts
    policy-compiler.ts
    policy-resolver.ts
    default-policies.ts

  runtime/
    permission-runtime.ts
    permission-snapshot.ts
    decision-engine.ts
    grant-runtime.ts
    lease-manager.ts

  guards/
    invocation-guard.ts
    context-visibility-guard.ts
    message-visibility-guard.ts
    event-dispatch-guard.ts
    action-authorization-guard.ts
    state-patch-guard.ts
    memory-access-guard.ts
    artifact-access-guard.ts

  trace/
    permission-trace.ts
    audit-replay.ts
    explain-denial.ts

  adapters/
    meeting-type-adapter.ts
    stage-policy-adapter.ts
    agent-capability-adapter.ts

  validators/
    capability-validator.ts
    permission-rule-validator.ts
    grant-validator.ts
    snapshot-validator.ts

  tests/
    invocation-guard.test.ts
    context-visibility.test.ts
    action-auth.test.ts
    state-patch-auth.test.ts
    replay-audit.test.ts
    fixtures/
      decision-meeting.policy.yaml
      roleplay.policy.yaml
      sandbox.policy.yaml
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                               |
| ----------------------------------------- | ---: | -------------------------------------------------------------------------------- |
| Stage-driven                              |    是 | 权限快照按 Meeting / Stage / Turn 固化，所有能力使用都受 Stage Scope 控制。                         |
| Controller 轻量调度                           |    是 | Controller 只调用 Permission Runtime，不硬编码权限规则。                                      |
| Service / Participant 分离                  |    是 | Participant 默认不能写 State、Commit Memory、终止流程；Service Capability 单独注册。              |
| Agent Output 不直写 State                    |    是 | Output 只能经 Message / Event / Action / Patch，再过 Permission Check。                 |
| Message / Event / Action / State Patch 分层 |    是 | 每层都有独立授权入口，不混用对象语义。                                                              |
| Context 动态刷新且不污染                          |    是 | Context View 由 Visibility Permit、Memory Scope、State Path Scope 裁剪。               |
| Permission / Capability 受控                |    是 | Capability Registry + Permission Policy + Snapshot + Decision Trace。             |
| Quality Gate 过程化                          |    是 | Invocation、Context、Message、Action、Patch、Output 均可触发权限 Gate。                      |
| Trace / Replay 可用                         |    是 | 每次高风险授权记录 policy_version、snapshot_ref、reason_codes。                              |
| Memory Commit 受控                          |    是 | Memory Read / Commit 需要独立授权，失败可 degraded。                                        |
| 可降级、可中断、可回滚                               |    是 | block / degrade / skip / repair / review / terminate 均有定义；Patch 可绑定 Transaction。 |
| 可工程落地                                     |    是 | 提供数据结构、API、目录结构、MVP、测试桩和扩展路线。                                                    |

---

# 最终总结

```text
270_Runtime Permission 与 Capability 模块的本质是：
Multi-Agent Meeting Runtime 的最小权限执行层与能力治理层。

它解决的问题不是“谁是管理员”这种简单权限，
而是：
在 Stage-driven、多 Agent、多 Service、多 Message、多 Event、多 Action、多 State Patch 的 Runtime 中，
如何确保每一次 Agent 调用、上下文注入、消息路由、事件发布、Action 进入、State Patch 提交、Memory Commit、Final Output 引用，
都满足可声明、可检查、可阻断、可降级、可追踪、可回放的权限与能力约束。

MVP 先做：
Capability Registry
+ Static Permission Policy
+ Stage Permission Snapshot
+ Invocation Guard
+ Context Visibility Guard
+ Action Guard
+ State Patch Guard
+ Trace Record。

完整版再扩展：
动态 Grant、Policy DSL、分支 Timeline、并发事务、Artifact 权限、Memory 敏感度、Replay Audit、可视化权限调试和 Impact Analysis。
```
