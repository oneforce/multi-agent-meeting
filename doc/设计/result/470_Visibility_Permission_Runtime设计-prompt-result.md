下面是完整设计文档，可直接作为 `470_Visibility Permission Runtime设计` 章节使用。

# 470_Visibility Permission Runtime 设计

## 1. 模块一句话定义

**Visibility Permission Runtime 是 Multi-Agent Meeting Runtime 中负责在运行时判定“谁能看到什么、谁能引用什么、谁能传播什么、谁能基于什么执行操作”的权限与可见性执行层，用于防止 Agent 认知越界、上下文污染、消息泄露、Action 越权和 State 非法写入。**

更准确的命名建议：

```text
Visibility Permission Runtime
→ Visibility & Permission Enforcement Runtime
→ 简称 VPER
```

原因是该模块不仅做“可见性判断”，还承担运行时 enforcement：拦截、裁剪、降级、打标、生成 Trace、触发 Gate、阻止越权 Action 进入 State Patch Pipeline。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 具体后果                                                            |
| ----------------------------- | --------------------------------------------------------------- |
| 流程控制问题                        | Agent 可能看到不属于当前 Stage 的信息，导致 Stage 目标被污染，系统退化为自由群聊。             |
| Agent 输出不可控问题                 | Agent 可根据未授权信息发言、引用隐藏消息、泄露其他 Agent 私有推理或系统内部决策。                 |
| State 污染问题                    | 越权 Message / Action / Patch 可能写入 State，导致后续 Context View 全部被污染。 |
| Message / Event / Action 混乱问题 | Message 可见性、Event 订阅范围、Action 执行权限混在 Controller 里，难以审计和复用。      |
| Context 污染问题                  | Agent 调用时拿到过多历史、隐藏证据、其他角色私有认知、未提交候选方案。                          |
| Trace / Replay 不可用问题          | Replay 时无法解释“为什么这个 Agent 当时看到了这些信息而不是那些信息”。                     |
| 质量门禁缺失问题                      | 缺少对信息越界、引用越界、权限越界、传播越界的过程化检查。                                   |
| 工程扩展困难问题                      | 每种 Meeting Type 都要硬编码一套可见性逻辑，Controller 越来越胖。                   |

### 2.2 它解决的核心矛盾

| 核心矛盾                               | 该模块的解决方式                                     |
| ---------------------------------- | -------------------------------------------- |
| 上下文充分性 vs 认知隔离                     | 给 Agent 足够完成 Stage 任务的信息，但不暴露无权信息。           |
| Agent 自主性 vs 系统可控性                 | Agent 可以生成内容，但其输入、输出、传播、引用、Action 都要经过权限执行层。 |
| 流程灵活性 vs 状态一致性                     | 不同 Stage / Turn 可配置不同可见性规则，但 State 写入仍统一受控。  |
| Message 自由表达 vs Event / Action 结构化 | Message 可自由表达，但是否可路由、转 Event、转 Action 由模块判定。 |
| 并发执行 vs 信息泄露                       | 并行 Agent 只看到各自 Context View，不能读取其他并发分支未公开输出。 |
| 质量判断 vs Controller 轻量化             | Controller 只调用模块，不硬编码权限与可见性判断。               |
| Replay Audit vs 动态上下文              | 每次 Context 裁剪、Message 可见性、Action 拦截都记录可复现决策。 |

---

## 3. 模块在系统中的位置

Visibility Permission Runtime 横跨多个层，但主定位是：

```text
Permission / Capability 层
+ Context Management 层
+ Message / Event 层
+ Action / State Patch Pipeline 前置门禁
+ Trace / Audit 层
```

它不是 Participant Agent，也不是普通 Service Agent，而是 **Runtime Component + Policy Service + Enforcement Layer**。

### 3.1 所属层级

| 层级                        | 是否属于 | 说明                                       |
| ------------------------- | ---: | ---------------------------------------- |
| Runtime Kernel 层          | 部分属于 | Kernel 在关键节点调用它作为运行时强制检查。                |
| Controller 层              |  不属于 | Controller 调度它，但不内嵌它的规则。                 |
| Protocol 层                | 部分属于 | 它执行 Message / Event / Action 的可见性协议。     |
| Message / Event 层         | 部分属于 | 决定 Message 可见性、Event 订阅与传播边界。            |
| Agent Invocation 层        |  强相关 | Agent 调用前必须由它裁剪 Context View。            |
| State Management 层        | 前置相关 | State Patch 提交前必须经过权限检查。                 |
| Context Management 层      |  强相关 | Context Refresh 必须依赖它生成授权上下文。            |
| Memory 层                  |   相关 | 决定哪些内容可进入 Agent Memory / Meeting Memory。 |
| Quality Gate 层            |   相关 | 可触发 Visibility / Permission Gate。        |
| Trace / Audit 层           |  强相关 | 所有判定必须可追踪、可回放、可解释。                       |
| Permission / Capability 层 | 核心所属 | 它是运行时权限与可见性执行层。                          |
| Artifact / Object Store 层 |   相关 | 决定 Artifact 是否可见、可引用、可写入。                |

### 3.2 与系统对象关系

| 对象                               | 关系                                                                                                                    |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 在 Stage 启动、Agent 调用、Message 路由、Action 执行、Patch 提交前调用它；它返回 allow / deny / redact / degrade / interrupt 等决策。 |
| Runtime Kernel                   | Kernel 将其作为 Runtime Enforcement Point 注册在主循环关键节点。                                                                     |
| Stage Runtime                    | Stage 启动前编译 Stage Visibility Scope；Stage 执行中检查消息、事件、动作的可见性。                                                           |
| Turn Runtime                     | Turn 内决定每个 Agent 可见的 Turn History、其他 Agent 输出、临时候选内容。                                                                 |
| Agent Invocation Gateway         | 调用前必须请求它生成 authorized_context_view；调用后由它检查输出是否引用越界信息。                                                                 |
| Agent Output Normalizer          | Normalizer 解析输出后，它检查 normalized object 是否包含越权引用、越权传播、越权 Action。                                                       |
| Message System                   | 决定 Message recipients、visibility_scope、redaction、delivery_policy。                                                     |
| Event Service                    | 决定 Event 是否可发布、可订阅、可传播，是否需要降级为 internal event。                                                                        |
| Action Pipeline                  | Action Proposal 进入执行前进行 permission check。                                                                             |
| State Management Agent           | 不直接修改 State；它给出 State Patch 是否可进入事务提交的判定。                                                                             |
| Memory System                    | 决定哪些内容可写入长期 Memory、短期 Memory、Agent 私有 Memory、Trace-only。                                                              |
| Context Manager                  | Context Manager 负责组装上下文；本模块负责授权、裁剪、脱敏和边界判断。                                                                           |
| Quality Gate Arbiter             | 它触发 Visibility Gate / Permission Gate；Gate 结果由 Arbiter 统一仲裁。                                                          |
| Trace Replay Audit               | 记录每次可见性决策、权限快照、裁剪依据、失败原因；Replay 时复现 Context View。                                                                     |
| Permission Runtime               | 本模块是 Permission Runtime 的可见性执行子系统；Permission Runtime 管能力，本模块管“可见、可传播、可引用、可写”。                                         |
| Artifact Store / Object Registry | 检查 Artifact 的读写权限、引用权限、可见范围；不直接存储 Artifact。                                                                           |

---

## 4. 模块核心职责

| 职责                               | 说明                                                                         | 输入                                                    | 输出                           | 触发时机                                     | 下游影响                                                              |
| -------------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------- | ---------------------------- | ---------------------------------------- | ----------------------------------------------------------------- |
| 编译 Stage Visibility Scope        | 根据 Meeting Type、Stage Template、Policy 生成当前 Stage 的可见性边界。                   | meeting_type、stage_id、stage_policy                    | stage_visibility_scope       | Stage 启动前                                | 决定哪些 Agent、Message、Memory、Artifact 可参与当前 Stage。                   |
| 生成 Agent Context Permission View | 为每次 Agent Invocation 生成授权上下文视图。                                            | agent_id、stage_id、turn_id、state、memory、policy         | authorized_context_view      | Agent 调用前                                | 影响 Agent 输入，防止认知越界。                                               |
| 校验 Agent 输出引用边界                  | 检查 Agent 输出是否引用了不可见信息、内部状态、隐藏消息或其他 Agent 私有认知。                             | normalized_output、context_view_snapshot               | visibility_validation_result | Agent 输出 Normalizer 后                    | 违规则 redact / repair / degrade / block。                            |
| 决定 Message Visibility            | 为 Message 分配 recipients、visibility_scope、delivery_policy、redaction_policy。 | message、stage_scope、routing_rule、permission_snapshot  | message_visibility_decision  | Message 生成后                              | 影响 Message Routing 与 Message-to-Event。                            |
| 校验 Event 传播权限                    | 判断 Event 是否可发布、谁可订阅、是否 internal-only、是否触发 interrupt。                       | event、subscriber_scope、policy                         | event_permission_decision    | Event 入队前 / 出队前                          | 影响 Event Service 处理与 Stage 流程。                                    |
| 校验 Action Proposal 权限            | 判断某个 Action 是否可执行、是否越权、是否需要 human review。                                  | action_proposal、actor_capability、state_scope          | action_permission_result     | Action Pipeline 前                        | 决定 Action 是否进入 State Patch Pipeline。                              |
| 校验 State Patch 可写范围              | 判断 Patch 是否写入了无权 State 层、无权字段或无权对象。                                        | state_patch_proposal、state_schema、permission_snapshot | patch_permission_result      | Transaction 前                            | 防止 State 污染，失败时 rollback / block。                                 |
| 控制 Memory Commit 可见性             | 判断哪些信息可进入 Agent Memory、Stage Memory、Meeting Memory、长期 Memory。              | memory_commit_request、object_visibility               | memory_permission_result     | Memory Commit 前                          | 防止私有信息进入公共记忆。                                                     |
| 控制 Artifact 访问与引用                | 判断 Agent 是否可读、写、引用、公开某个 Artifact。                                          | artifact_ref、agent_id、operation                       | artifact_access_decision     | Context Refresh / Output 生成 / Action 执行前 | 防止未授权文件、草稿、候选方案泄露。                                                |
| 生成 Visibility Trace              | 记录每次裁剪、脱敏、阻断、降级、授权理由。                                                      | input_snapshot、decision、policy_version                | trace_record                 | 每次判定后                                    | 支持 Replay / Audit / Debug。                                        |
| 触发 Visibility Quality Gate       | 对越界引用、过度裁剪、权限冲突、传播风险触发 Gate。                                               | validation_result、risk_level                          | quality_gate_request         | 输出后 / Patch 前 / Stage 完成前                | 影响 Stage 是否继续、降级、阻断。                                              |
| 生成 Controller Instruction        | 把复杂权限判断转化为 Controller 可执行指令。                                               | decision_bundle                                       | controller_instruction       | 每次调用返回                                   | Controller 根据结果 continue / skip / repair / interrupt / terminate。 |

---

## 5. 模块不负责什么

| 不负责事项             | 应由谁负责                                      | 边界说明                                |
| ----------------- | ------------------------------------------ | ----------------------------------- |
| 不负责 Stage 编排      | Meeting Controller / Stage Runtime         | 它只影响是否允许 Stage 继续，不决定 Stage 流程本身。   |
| 不负责生成 Agent 内容    | Participant Agent                          | 它不扮演角色、不生成业务观点。                     |
| 不负责解析自然语言输出       | Agent Output Normalizer                    | Normalizer 负责结构化解析；本模块负责结构化结果的权限检查。 |
| 不负责 Message 存储    | Message System                             | 它只返回可见性和投递策略。                       |
| 不负责 Event 调度      | Event Service                              | 它只判断 Event 是否可发布、传播、订阅。             |
| 不负责 Action 语义执行   | Action Pipeline / Tool Runtime             | 它判断是否有权执行，不执行 Action。               |
| 不负责 State 合并      | State Transaction / State Management Agent | 它只检查 Patch 是否有权写入。                  |
| 不负责质量总仲裁          | Quality Gate Arbiter                       | 它可以触发 Gate，但不替代 Arbiter。            |
| 不负责长期 Memory 摘要   | Memory System                              | 它只决定可写范围和敏感性。                       |
| 不负责 Artifact 物理存储 | Artifact Store                             | 它只管访问、引用和传播权限。                      |
| 不负责业务规则全部实现       | Meeting Type Template / Policy Contract    | 它执行规则，不把所有业务逻辑写死。                   |
| MVP 不负责复杂动态授权学习   | 后续 Policy Engine                           | MVP 只做静态规则 + 运行时快照判断。               |

---

## 6. 核心概念与数据对象

| 概念                          | 定义                                                 | 作用                                             | 生命周期                    |      是否入 State |      是否入 Memory | 是否进入 Trace |  是否用户可见 |
| --------------------------- | -------------------------------------------------- | ---------------------------------------------- | ----------------------- | -------------: | --------------: | ---------: | ------: |
| Visibility Policy Contract  | Meeting Type / Stage 定义的可见性规则合约。                   | 编译运行时权限边界。                                     | Manifest 编译到 Meeting 结束 | 是，存 policy ref |               否 |          是 |   通常不可见 |
| Permission Snapshot         | 某一时刻 Agent / Service / Runtime 的权限快照。              | 保证判定可复现。                                       | 单次判定 / Stage 内缓存        |           可存引用 |               否 |          是 |     不可见 |
| Stage Visibility Scope      | 当前 Stage 可见对象集合和传播边界。                              | 限定 Stage 内 Message、Context、Memory、Artifact。    | Stage 生命周期              |              是 |               否 |          是 |    部分可见 |
| Turn Visibility Scope       | 当前 Turn 内可见历史、可见发言、可见候选。                           | 控制 Turn Mode 中的信息隔离。                           | Turn 生命周期               |              是 |               否 |          是 |     不可见 |
| Agent Visibility Profile    | 单个 Agent 的可见性画像。                                   | 定义该 Agent 能看到哪些 State、Memory、Message、Artifact。 | Agent 注册到 Meeting 结束    |              是 |               否 |          是 |    部分可见 |
| Authorized Context View     | 调用 Agent 前生成的授权上下文。                                | Agent Invocation Gateway 的输入。                  | 单次 Agent 调用             |    可存 hash/ref |            可选短期 |          是 |   不直接可见 |
| Redaction Mask              | 对不可见内容的脱敏、替换、删除规则。                                 | 防止上下文和输出泄露。                                    | 单次判定                    |              否 |               否 |          是 |     不可见 |
| Visibility Decision         | allow / deny / redact / degrade / review 等决策结果。    | 给 Controller 执行。                               | 单次判定                    |           可存摘要 |               否 |          是 |    部分可见 |
| Visibility Violation        | 认知越界、引用越界、传播越界、写入越权等违规对象。                          | 触发 block / repair / Gate。                      | 单次事件到审计期                |         可存风险状态 |               否 |          是 | 可在摘要中可见 |
| Message Visibility Envelope | Message 的 recipients、scope、delivery、redaction 元数据。 | 控制 Message Routing。                            | Message 生命周期            |   是，附着 Message | 可随 Message 摘要进入 |          是 |    部分可见 |
| Event Visibility Envelope   | Event 的发布、订阅、传播边界。                                 | 控制 Event Service。                              | Event 生命周期              |     是，附着 Event |               否 |          是 |   通常不可见 |
| Action Permission Verdict   | Action 是否允许执行的判定。                                  | Action Pipeline 门禁。                            | Action 生命周期             |    是，附着 Action |               否 |          是 |   通常不可见 |
| Patch Write Scope           | State Patch 可写层、字段、对象范围。                           | Patch 提交前校验。                                   | Patch 生命周期              |              是 |               否 |          是 |     不可见 |
| Visibility Audit Record     | Replay / Debug 用审计记录。                              | 解释上下文为何如此、为何拦截。                                | 长期审计期                   |    Trace Store |               否 |          是 |   管理端可见 |
| Public Disclosure Summary   | 可向用户展示的降级或拦截摘要。                                    | 告知系统发生了权限降级，不泄露敏感细节。                           | 输出阶段                    |   Output State |              可选 |          是 |      可见 |

### 对象层级

```text
VisibilityPolicyContract
  ├── MeetingVisibilityPolicy
  ├── StageVisibilityPolicy
  ├── TurnVisibilityPolicy
  ├── AgentVisibilityProfile
  ├── MessageVisibilityRule
  ├── EventVisibilityRule
  ├── ActionPermissionRule
  ├── StateWriteScopeRule
  ├── MemoryVisibilityRule
  └── ArtifactAccessRule
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                                             | 典型来源                     |
| -------------------- | -------------------------------------------------------------- | ------------------------ |
| meeting_id           | 当前 Meeting 实例 ID。                                              | Controller               |
| meeting_type         | 当前 Meeting Type。                                               | Runtime Manifest         |
| stage_id             | 当前 Stage。                                                      | Stage Runtime            |
| turn_id              | 当前 Turn，可为空。                                                   | Turn Runtime             |
| agent_id             | 当前被调用或产生输出的 Agent。                                             | Agent Invocation Gateway |
| invocation_reason    | 调用原因，如 stage_required、turn_response、repair、interrupt_response。 | Controller               |
| current_state        | 当前 State 快照或 State Ref。                                        | State Store              |
| current_context_view | 本次 Agent 已看到的上下文快照。                                            | Context Manager          |
| latest_agent_output  | 最新 Agent 原始输出。                                                 | Agent Runtime            |
| latest_message       | 最新 Message。                                                    | Message System           |
| latest_event         | 最新 Event。                                                      | Event Service            |
| action_proposal      | 待校验 Action Proposal。                                           | Action Pipeline          |
| state_patch_proposal | 待提交 State Patch Proposal。                                      | State Patch Pipeline     |
| permission_snapshot  | 当前权限快照。                                                        | Permission Runtime       |
| memory_snapshot      | 当前 Memory 可见摘要。                                                | Memory System            |
| artifact_refs        | 当前可能被访问的 Artifact 引用。                                          | Artifact Registry        |
| trace_context        | 当前 Trace 链路上下文。                                                | Trace Runtime            |

### 7.2 输出

| 输出                      | 说明                                                                  | 下游                                        |
| ----------------------- | ------------------------------------------------------------------- | ----------------------------------------- |
| controller_instruction  | 给 Controller 的执行指令。                                                 | Meeting Controller                        |
| runtime_decision        | allow / deny / redact / degrade / review / interrupt / terminate。   | Runtime Kernel                            |
| normalized_object       | 附加权限 envelope 后的对象。                                                 | Message / Event / Action / Patch Pipeline |
| message                 | 必要时生成 system warning / internal notice Message。                     | Message System                            |
| event                   | 生成 visibility_violation、permission_denied、context_redacted 等 Event。 | Event Service                             |
| action_proposal         | 极少数情况下生成 repair_request / human_review_request Action。              | Action Pipeline                           |
| state_patch_proposal    | 只生成权限状态、降级状态、审计索引类 Patch，不写业务 State。                                | State Patch Pipeline                      |
| context_refresh_request | 要求 Context Manager 重新裁剪上下文。                                         | Context Manager                           |
| quality_gate_request    | 请求 Quality Gate Arbiter 检查越界或降级风险。                                  | Quality Gate Arbiter                      |
| memory_commit_request   | 要求 Memory System 只提交允许内容。                                           | Memory System                             |
| trace_record            | 完整审计记录。                                                             | Trace Store                               |
| audit_result            | Replay / Debug 时返回差异或一致性结果。                                         | Trace Replay Audit                        |
| user_visible_summary    | 用户可见的降级、阻断、权限不足摘要。                                                  | Output Runtime                            |

---

## 8. Runtime 执行流程

### 8.1 完整执行流程

#### Step 1：接收调用请求

| 项    | 内容                                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------ |
| 调用方  | Controller / Runtime Kernel / Agent Invocation Gateway / Message System / Event Service / Action Pipeline    |
| 输入   | meeting_id、stage_id、agent_id、object、operation、permission_snapshot、trace_context                              |
| 处理   | 识别当前检查类型：context_read、message_deliver、event_publish、action_execute、patch_write、memory_commit、artifact_access |
| 输出   | visibility_check_request                                                                                     |
| 失败处理 | 输入缺失则返回 deny + trace_missing_input；不直接抛异常给 Agent。                                                            |

#### Step 2：加载 Policy 与 Scope

| 项    | 内容                                                                      |
| ---- | ----------------------------------------------------------------------- |
| 输入   | meeting_type、stage_id、turn_id、agent_id                                  |
| 处理   | 加载 Meeting / Stage / Turn / Agent / Artifact 相关 Policy；合成 Runtime Scope |
| 输出   | effective_visibility_scope                                              |
| 是否并发 | 可并发读取，Scope 编译结果可缓存                                                     |
| 失败处理 | Policy 缺失时使用 default deny 或 Stage default policy；标记 degraded。           |

#### Step 3：计算权限快照

| 项    | 内容                                                            |
| ---- | ------------------------------------------------------------- |
| 输入   | agent_id、service_id、runtime_capability、current_state          |
| 处理   | 计算 actor 当前能力：read、write、route、publish、invoke、commit、disclose |
| 输出   | permission_snapshot                                           |
| 失败处理 | 权限源不可用则 block 高风险操作，低风险 context read 可降级。                     |

#### Step 4：执行可见性判定

| 项    | 内容                                                              |
| ---- | --------------------------------------------------------------- |
| 输入   | object、operation、effective_visibility_scope、permission_snapshot |
| 处理   | 判断对象是否可读、可引用、可传播、可写、可转为 Event / Action                          |
| 输出   | visibility_decision                                             |
| 失败处理 | 未命中规则使用 deny-by-default。                                        |

#### Step 5：执行脱敏 / 裁剪 / 降级

| 项                | 内容                                                               |
| ---------------- | ---------------------------------------------------------------- |
| 输入               | visibility_decision、object                                       |
| 处理               | 对 Context / Message / Output 进行 redact、mask、truncate、scope limit |
| 输出               | authorized_object / redacted_object                              |
| 是否生成 State Patch | 通常不生成；若发生降级，生成 degradation_state_patch_proposal                  |
| 是否影响 Stage       | 可能影响：continue / repair / skip / interrupt。                       |

#### Step 6：触发 Gate 或 Event

| 项    | 内容                                                   |
| ---- | ---------------------------------------------------- |
| 输入   | violation、risk_level、decision                        |
| 处理   | 生成 visibility_violation_event 或 quality_gate_request |
| 输出   | event、quality_gate_request                           |
| 失败处理 | Event 发布失败时写 Trace；高风险操作直接 block。                    |

#### Step 7：生成 Controller Instruction

| 项    | 内容                                                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 输入   | decision_bundle                                                                                                                         |
| 处理   | 转换为 Controller 可执行指令                                                                                                                    |
| 输出   | controller_instruction                                                                                                                  |
| 指令示例 | continue、continue_with_redaction、retry_with_refreshed_context、skip_agent、block_action、rollback_patch、pause_for_review、terminate_meeting |

#### Step 8：写 Trace

| 项    | 内容                                                  |
| ---- | --------------------------------------------------- |
| 输入   | input_ref、policy_version、decision、reason、output_ref |
| 处理   | 写入 Trace Store                                      |
| 输出   | trace_id                                            |
| 失败处理 | Trace 写入失败不应放行高风险写操作；低风险可继续但标记 audit_degraded。      |

### 8.2 简化流程图

```text
Controller / Runtime Kernel
→ Visibility Permission Runtime
→ Load Policy / Scope
→ Build Permission Snapshot
→ Validate Object Visibility
→ Decide allow / deny / redact / degrade / review
→ Emit Event / Gate Request / Patch Proposal
→ Write Trace
→ Return Controller Instruction
```

### 8.3 同步、异步与并发

| 场景                     | 执行方式            | 原因                           |
| ---------------------- | --------------- | ---------------------------- |
| Agent 调用前 Context View | 同步              | 必须在调用前完成。                    |
| Message Routing 前      | 同步              | 防止消息泄露。                      |
| Event 发布前              | 同步              | 防止越权 Event 传播。               |
| Action 执行前             | 同步              | 防止越权操作。                      |
| State Patch Commit 前   | 同步              | 防止 State 污染。                 |
| Trace 压缩 / Audit       | 异步              | 不阻塞主流程。                      |
| Policy 预编译             | 异步或 Stage 启动前同步 | 可缓存优化。                       |
| 并发 Agent Context 裁剪    | 可并发             | 不写 State，仅生成独立 Context View。 |

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 调用目的                                    |
| -------------------- | --------------------------------------- |
| Meeting 创建时          | 校验 Meeting Type 可见性策略是否完整。              |
| Runtime Manifest 编译时 | 编译 Visibility Policy Contract。          |
| Stage 启动前            | 生成 Stage Visibility Scope。              |
| Turn 启动前             | 生成 Turn Visibility Scope。               |
| Agent 调用前            | 生成 Authorized Context View。             |
| Agent 输出后            | 检查输出是否引用越界信息。                           |
| Message 生成后          | 决定 Message 可见性和投递范围。                    |
| Event 进入队列前          | 判断 Event 是否可发布和被谁订阅。                    |
| Action 生成后           | 校验 Action 是否越权。                         |
| State Patch 提交前      | 校验 Patch 写入范围。                          |
| Stage 完成前            | 检查 Stage Output 是否泄露不可见内容。              |
| Final Output 前       | 检查最终输出是否包含内部信息、私有 Memory、不可公开 Artifact。 |
| Interrupt 发生时        | 判断 Interrupt 是否可见、谁需要响应。                |
| Replay / Debug 时     | 重建历史 Context View 与权限判定。                |

### 9.2 Controller 输入 YAML 示例

```yaml
visibility_permission_request:
  request_id: "vpr_req_001"
  operation: "build_agent_context_view"
  meeting_id: "meeting_2026_001"
  meeting_type: "red_team_review"
  stage_id: "stage_risk_challenge"
  turn_id: "turn_03"
  agent_id: "agent_red_team_01"
  invocation_reason: "turn_response"

  current_state_ref: "state_snapshot_184"
  current_context_view_ref: null

  object_refs:
    messages:
      - "msg_101"
      - "msg_102"
    events:
      - "evt_050"
    artifacts:
      - "artifact_candidate_plan_a"
    memories:
      - "mem_stage_summary_02"

  permission_snapshot_ref: "perm_snapshot_77"
  policy_version: "visibility_policy_v3"
  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_stage_03"
```

### 9.3 模块返回 YAML 示例

```yaml
visibility_permission_response:
  request_id: "vpr_req_001"
  decision: "allow_with_redaction"
  runtime_decision:
    status: "degraded_continue"
    reason_codes:
      - "artifact_private_fields_redacted"
      - "hidden_judge_note_removed"

  authorized_context_view:
    context_view_id: "ctx_view_901"
    visible_message_refs:
      - "msg_101"
    redacted_message_refs:
      - original_ref: "msg_102"
        redacted_ref: "msg_102_redacted"
        reason: "private_agent_memory"
    visible_artifact_refs:
      - "artifact_candidate_plan_a_public_view"

  controller_instruction:
    type: "continue_with_context"
    target: "agent_red_team_01"
    context_view_ref: "ctx_view_901"

  emitted_events:
    - event_type: "context_redacted"
      event_id: "evt_088"

  quality_gate_request: null

  trace_record_ref: "trace_visibility_550"
```

### 9.4 Controller 如何解释结果

| 模块返回结果                       | Controller 行为                                    |
| ---------------------------- | ------------------------------------------------ |
| allow                        | 继续当前流程。                                          |
| allow_with_redaction         | 使用 redacted object 继续，不使用原对象。                    |
| deny                         | 阻断当前对象进入下游 Pipeline。                             |
| skip_agent                   | 当前 Agent 不调用，记录 skipped。                         |
| retry_with_refreshed_context | 调用 Context Manager 重新生成 Context View 后再调用 Agent。 |
| block_message_delivery       | Message 不投递，但可写 internal trace。                  |
| block_event_publish          | Event 不进入公共 Event Queue，可写 internal event。       |
| block_action                 | Action Proposal 丢弃或进入 rejected action log。       |
| block_patch                  | State Patch 不进入 Transaction。                     |
| require_quality_gate         | 调用 Quality Gate Arbiter，等待 Gate 结果。              |
| require_human_review         | 暂停 Stage 或降级等待人工确认。                              |
| rollback_required            | 调用 State Transaction 回滚相关 Patch。                 |
| degraded_continue            | 标记 Stage / Output degraded 后继续。                  |
| interrupt                    | 触发 Interrupt Policy。                             |
| terminate                    | 终止 Meeting 并输出失败摘要。                              |

---

## 10. 和 Message / Event / Action / State 的关系

## 10.1 和 Message 的关系

| 问题                      | 设计                                                                   |
| ----------------------- | -------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 Message 内容、sender、recipients、scope、metadata、source_context_ref。 |
| 是否生成 Message            | 一般不生成业务 Message；可生成 system_notice / internal_permission_warning。     |
| 是否修改 Message            | 不修改原 Message；生成 redacted_message 或 visibility_envelope。              |
| 是否决定 Message Routing    | 不直接执行 Routing，但给 Message System 返回 delivery_scope。                   |
| 是否影响 Message Visibility | 是，核心职责之一。                                                            |
| 是否影响 Message-to-Event   | 是。不可见或越权 Message 不允许转成公开 Event；可降级为 internal event。                  |

Message 可见性处理流程：

```text
Message Created
→ Attach Sender / Stage / Turn / Scope
→ Visibility Permission Runtime
→ allow / redact / block / internal-only
→ Message System Routing
→ Optional Message-to-Event
```

Message Visibility Envelope 示例：

```yaml
message_visibility_envelope:
  message_id: "msg_200"
  sender_id: "agent_pm"
  visibility_scope: "stage_participants_only"
  allowed_recipients:
    - "agent_designer"
    - "agent_engineer"
  denied_recipients:
    - "agent_external_reviewer"
  redaction_required: true
  redaction_rules:
    - field: "hidden_assumption"
      action: "remove"
  event_conversion:
    allowed: true
    event_scope: "stage_internal"
```

## 10.2 和 Event 的关系

| 问题                    | 设计                                                                                |
| --------------------- | --------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是，订阅 permission_sensitive_event、visibility_violation_event、context_refresh_event。 |
| 是否发布 Event            | 是，可发布 context_redacted、permission_denied、visibility_violation、patch_write_denied。 |
| 是否阻断 Event            | 是，阻断无权发布或无权传播的 Event。                                                             |
| 是否重排 Event            | 不直接重排；可向 Event Service 返回 priority / internal_only / blocked。                     |
| 是否触发 Interrupt        | 是，高风险泄露或越权写入可触发 Interrupt。                                                        |
| 是否交给 Event Service 处理 | 是，所有 Event 仍由 Event Service 入队和派发。                                                |

Event 处理流程：

```text
Event Proposal
→ Publish Permission Check
→ Subscriber Visibility Check
→ Event Envelope
→ Event Service Queue
→ Downstream Handler
```

## 10.3 和 Action 的关系

| 问题                                    | 设计                                                                              |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| 是否生成 Action                           | 通常不生成业务 Action；可生成 repair_request、human_review_request、context_refresh_request。 |
| 是否校验 Action                           | 是。Action 执行前必须检查 actor 是否有 capability。                                          |
| 是否将 Event 转为 Action                   | 不负责转换；Event-to-Action 由 Action Pipeline 或规则引擎处理。                                |
| 是否判断 Action 越权                        | 是，核心职责。                                                                         |
| 是否决定 Action 是否进入 State Patch Pipeline | 是。没有通过权限检查的 Action 不能生成 State Patch。                                            |

Action Permission Verdict 示例：

```yaml
action_permission_verdict:
  action_id: "act_301"
  actor_id: "agent_reviewer"
  action_type: "update_decision_status"
  decision: "deny"
  reason_codes:
    - "actor_lacks_state_write_capability"
    - "decision_state_write_reserved_for_controller"
  allowed_alternative:
    action_type: "propose_decision_status_update"
  controller_instruction:
    type: "block_action"
```

## 10.4 和 State Patch 的关系

| 问题               | 设计                                                                        |
| ---------------- | ------------------------------------------------------------------------- |
| 是否生成 Patch       | 只生成权限状态类 Patch，如 degraded flag、violation ref、audit ref；不生成业务 State Patch。 |
| 是否校验 Patch       | 是，检查写入层、字段、对象、来源、actor capability。                                        |
| 是否合并 Patch       | 不负责合并。                                                                    |
| 是否回滚 Patch       | 不直接回滚；返回 rollback_required 给 Transaction Manager。                         |
| 是否触发 Transaction | 是，Patch 通过权限检查后才允许进入 Transaction。                                         |
| 是否写入 State       | 不直接写 State，必须经过 State Patch Pipeline。                                     |

State Patch 检查范围：

| State 层       | 检查内容                                                       |
| ------------- | ---------------------------------------------------------- |
| Meeting State | 是否允许改 Meeting status、goal、final decision、participant set。  |
| Stage State   | 是否允许写 Stage Output、degraded flag、completion status。        |
| Turn State    | 是否允许写 Turn Output、candidate set、turn summary。              |
| Agent State   | 是否允许写 Agent private state、public state、capability state。   |
| Context State | 是否允许写 Context View ref、redaction ref。                      |
| Memory State  | 是否允许写 memory index、memory visibility tag。                  |
| Output State  | 是否允许写 user-visible output、final output、disclosure summary。 |

---

## 11. 和 Context / Memory 的关系

## 11.1 Context

Visibility Permission Runtime 深度参与 Context Refresh，但不替代 Context Manager。

| 问题                         | 设计                                                 |
| -------------------------- | -------------------------------------------------- |
| 是否参与 Context Refresh       | 是。每次 Context Refresh 都必须调用它进行授权。                   |
| 是否生成 Context View          | 它生成授权决策和裁剪规则；Context Manager 负责实际组装 Context View。  |
| 是否裁剪上下文                    | 是，输出 redaction / inclusion / exclusion rules。      |
| 是否使用 Context Budget        | 是，但预算计算由 Context Budget Manager 负责；本模块决定预算内哪些内容可见。 |
| 是否依赖 Visibility Permission | 它本身就是执行层，依赖 Policy Contract 和 Permission Snapshot。 |
| 是否防止信息越界                   | 是，防止认知越界、历史越界、证据越界、权限越界。                           |
| 是否影响 Agent Invocation      | 是，没有 authorized_context_view 不允许调用 Agent。          |

Context View 生成链路：

```text
Stage Runtime
→ Context Refresh Request
→ Context Manager 收集候选上下文
→ Context Budget Manager 分配预算
→ Visibility Permission Runtime 裁剪和授权
→ Authorized Context View
→ Agent Invocation Gateway
```

典型裁剪规则：

| 裁剪类型          | 示例                                   |
| ------------- | ------------------------------------ |
| 认知隔离          | 历史人物 Agent 不能看到现代解释或未来事件。            |
| 角色私有          | Agent A 的 private memory 不给 Agent B。 |
| Stage 隔离      | 上一 Stage 未提交候选不进入当前 Stage。           |
| Evidence 隔离   | 未验证证据不能作为事实注入。                       |
| Permission 隔离 | 无 artifact_read 权限的 Agent 只能看到摘要。    |
| Budget 裁剪     | 同等权限下按 Stage 目标和相关度裁剪。               |

## 11.2 Memory

| 问题               | 设计                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------- |
| 读取哪些 Memory      | 读取 Memory Index、visibility tag、owner、scope、sensitivity、commit_status。                  |
| 写入哪些 Memory      | 不直接写 Memory；输出 memory_commit_permission_result。                                        |
| 临时 Memory        | Context View、redaction mask、turn-private notes 可进入短期 Memory 或 Trace-only。              |
| 长期 Memory        | 只有通过 visibility + quality + commit policy 的 Stage Output、Final Output、公共决策进入长期 Memory。 |
| Trace-only 内容    | 权限失败原因、隐藏上下文、被脱敏内容、私有推理引用。                                                             |
| Memory Commit 时机 | Turn Output 后、Stage Output 后、Final Output 后、重要 Event 后。                                |
| Memory Commit 失败 | 不应回滚主业务 State；标记 memory_commit_degraded，写 Trace，并影响后续 Context 完整性。                     |

Memory Commit 权限判断示例：

```yaml
memory_commit_permission_result:
  commit_request_id: "mem_commit_009"
  decision: "partial_allow"
  allowed_items:
    - "stage_output_summary"
    - "public_decision_record"
  denied_items:
    - item_ref: "agent_private_reasoning_01"
      reason: "private_agent_memory"
    - item_ref: "hidden_quality_gate_note"
      reason: "internal_service_only"
  memory_targets:
    meeting_memory: ["stage_output_summary"]
    agent_private_memory:
      agent_reviewer: ["private_observation_summary"]
    trace_only: ["hidden_quality_gate_note"]
```

---

## 12. 和 Permission / Capability 的关系

Visibility Permission Runtime 是 Permission Runtime 的运行时执行层之一。

它检查四类 Capability：

```text
read_capability
write_capability
route_capability
disclose_capability
```

以及扩展能力：

```text
invoke_agent
publish_event
propose_action
commit_patch
read_artifact
write_artifact
read_memory
commit_memory
view_trace
```

### 12.1 权限不足处理策略

| 权限不足类型                       | 默认处理                                            |
| ---------------------------- | ----------------------------------------------- |
| Context read 权限不足            | redact / omit / degrade。                        |
| Message delivery 权限不足        | block recipient / internal-only。                |
| Event publish 权限不足           | block event / publish internal violation event。 |
| Action execute 权限不足          | block action。                                   |
| State write 权限不足             | block patch，必要时 rollback。                       |
| Memory commit 权限不足           | partial commit / trace-only。                    |
| Artifact read 权限不足           | 提供摘要或拒绝。                                        |
| Artifact write 权限不足          | block action。                                   |
| Final output disclosure 权限不足 | redact final output，标记 degraded。                |

### 12.2 权限表

| 操作                     | 所需权限                                  | 失败处理                           |
| ---------------------- | ------------------------------------- | ------------------------------ |
| 读取 Stage State         | `state.read.stage`                    | omit 对应 State，Context 降级。      |
| 读取 Agent Private State | `state.read.agent_private:{agent_id}` | deny，不能注入 Context。             |
| 读取 Message             | `message.read:{scope}`                | redact 或 block delivery。       |
| 投递 Message             | `message.deliver:{recipient_scope}`   | 移除无权 recipient。                |
| 发布 Event               | `event.publish:{event_type}`          | block event，写 internal trace。  |
| 订阅 Event               | `event.subscribe:{event_type}`        | 不投递给该 subscriber。              |
| 提议 Action              | `action.propose:{action_type}`        | 降级为 comment message 或 block。   |
| 执行 Action              | `action.execute:{action_type}`        | block action。                  |
| 写 Meeting State        | `state.write.meeting:{field}`         | block patch，必要时 human review。  |
| 写 Stage State          | `state.write.stage:{field}`           | block patch 或降级。               |
| 写 Memory               | `memory.commit:{target}`              | partial commit / trace-only。   |
| 读取 Artifact            | `artifact.read:{artifact_scope}`      | 提供 public view 或 deny。         |
| 写 Artifact             | `artifact.write:{artifact_scope}`     | block action。                  |
| 公开 Final Output        | `output.disclose.final`               | redact / require quality gate。 |
| 查看 Trace               | `trace.read:{scope}`                  | deny，除非 debug/admin。           |

---

## 13. 和 Quality Gate 的关系

Visibility Permission Runtime 不替代 Quality Gate Arbiter，但会触发一组专门的 Gate。

### 13.1 Gate 表

| Gate                     | 检查内容                                      | 触发时机                        | 失败处理                              |
| ------------------------ | ----------------------------------------- | --------------------------- | --------------------------------- |
| Context Visibility Gate  | Agent Context View 是否包含越权对象。              | Agent 调用前                   | 重新裁剪；仍失败则 skip_agent 或 interrupt。 |
| Output Leakage Gate      | Agent 输出是否泄露未授权信息。                        | Agent 输出 Normalizer 后       | repair / redact / block message。  |
| Message Delivery Gate    | Message 是否投递给无权对象。                        | Message Routing 前           | 移除 recipient 或 block。             |
| Event Propagation Gate   | Event 是否传播到错误订阅者。                         | Event 入队前                   | internal-only 或 block。            |
| Action Permission Gate   | Action 是否由有权 actor 提出或执行。                 | Action Pipeline 前           | block action。                     |
| State Write Gate         | Patch 是否写入越权 State 层。                     | Transaction 前               | block patch / rollback。           |
| Memory Disclosure Gate   | Memory Commit 是否泄露私有内容。                   | Memory Commit 前             | partial commit / trace-only。      |
| Artifact Disclosure Gate | Artifact 是否被无权引用或公开。                      | Context / Output / Action 前 | 替换为 public view / block。          |
| Final Disclosure Gate    | Final Output 是否包含内部 Trace、私有 Memory、隐藏候选。 | Final Output 前              | redact / degraded / human review。 |

### 13.2 Gate 失败后处理

| Gate 结果           | Runtime 行为                             |
| ----------------- | -------------------------------------- |
| pass              | 继续流程。                                  |
| pass_with_warning | 继续，写 Trace，可能标记 risk。                  |
| repair_required   | 调用 repair loop 或重新生成上下文。               |
| redact_required   | 使用脱敏版本继续。                              |
| degraded          | Stage / Output 标记 degraded。            |
| no_go             | 阻断当前 Message / Event / Action / Patch。 |
| human_review      | 暂停 Stage 或进入人工审核。                      |
| terminate         | 高风险泄露或系统一致性破坏时终止 Meeting。              |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 内容               | 说明                                                     |
| ---------------------- | ------------------------------------------------------ |
| 输入对象引用                 | request、message、event、action、patch、context candidates。 |
| Policy 版本              | 使用哪版 Visibility Policy Contract。                       |
| Permission Snapshot    | 当时 actor 的权限快照。                                        |
| State Snapshot Ref     | 用于复现判定。                                                |
| Context View Hash      | Agent 实际看到的上下文哈希。                                      |
| Redaction Mask         | 哪些字段被隐藏、替换或删除。                                         |
| Decision               | allow / deny / redact / degrade / review。              |
| Reason Codes           | 可解释原因。                                                 |
| Emitted Events         | 是否发布 violation / denied / redacted event。              |
| Gate Result            | Gate 是否通过。                                             |
| Controller Instruction | 返回给 Controller 的具体指令。                                  |
| Failure / Degradation  | 失败、降级、中断原因。                                            |

### 14.2 Replay 如何复现

Replay 时必须按以下顺序重建：

```text
1. 加载 Runtime Manifest 与 Policy Version
2. 加载 State Snapshot Ref
3. 加载 Permission Snapshot
4. 加载候选 Context / Message / Event / Action / Patch
5. 重新执行 Visibility Decision
6. 比对历史 decision hash
7. 比对 authorized_context_view hash
8. 输出 audit_result
```

### 14.3 Audit 检查什么

| Audit 项        | 检查目标                                 |
| -------------- | ------------------------------------ |
| Agent 是否看到越权信息 | 对比 Context View 与 Policy。            |
| Message 是否错误投递 | 对比 recipients 与 visibility_scope。    |
| Event 是否越权传播   | 对比 subscribers 与 event envelope。     |
| Action 是否越权执行  | 对比 actor capability。                 |
| Patch 是否越权写入   | 对比 patch path 与 write scope。         |
| Memory 是否污染    | 对比 memory target 与 visibility tag。   |
| Output 是否泄露    | 对比 Final Output 与 disclosure policy。 |
| Trace 是否完整     | 是否可解释每次 allow / deny。                |

### 14.4 Trace Record 示例

```yaml
visibility_trace_record:
  trace_id: "trace_visibility_550"
  module_name: "VisibilityPermissionRuntime"
  operation: "build_agent_context_view"

  meeting_id: "meeting_2026_001"
  stage_id: "stage_risk_challenge"
  turn_id: "turn_03"
  agent_id: "agent_red_team_01"

  input_refs:
    state_snapshot_ref: "state_snapshot_184"
    permission_snapshot_ref: "perm_snapshot_77"
    policy_ref: "visibility_policy_v3"
    candidate_context_refs:
      - "msg_101"
      - "msg_102"
      - "artifact_candidate_plan_a"

  decision:
    status: "allow_with_redaction"
    reason_codes:
      - "private_agent_memory_removed"
      - "artifact_public_view_used"

  redaction:
    redaction_mask_ref: "mask_031"
    redacted_object_refs:
      - "msg_102_redacted"

  output_refs:
    authorized_context_view_ref: "ctx_view_901"

  emitted_events:
    - "evt_088"

  controller_instruction:
    type: "continue_with_context"

  audit:
    decision_hash: "hash_decision_abc"
    context_view_hash: "hash_ctx_xyz"
    replayable: true

  created_at: "2026-06-29T14:12:00+08:00"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                               | 处理方式                                | 是否中断 | 是否降级 |      是否写 Trace |     是否用户可见 |
| --------------- | ---------------------------------- | ----------------------------------- | ---: | ---: | -------------: | ---------: |
| 输入缺失            | schema validation                  | deny-by-default；要求 Controller 补齐或跳过 |  视情况 |    是 |              是 |      通常不可见 |
| 输出不合规           | output schema / reference check    | repair / redact / block             |   可能 |    是 |              是 | 可显示“输出被降级” |
| Message 无法解析    | Message schema invalid             | 不投递；生成 internal event               |    否 |    是 |              是 |          否 |
| Event 无法处理      | Event type unknown / scope missing | block event；写 internal trace        |    否 |    是 |              是 |          否 |
| Action 越权       | capability check failed            | block action                        |    否 |  视情况 |              是 |   可显示为权限不足 |
| State Patch 冲突  | patch path / write scope conflict  | block patch；必要时 rollback            |   可能 |    是 |              是 |      通常不可见 |
| Context 超预算     | Context Budget Manager 返回超限        | 按权限优先级裁剪，再按相关度裁剪                    |    否 |    是 |              是 |          否 |
| Memory 写入失败     | Memory Commit response failed      | 主流程继续；标记 memory_degraded            |    否 |    是 |              是 |   可在最终摘要显示 |
| Quality Gate 失败 | Gate Arbiter no-go                 | repair / redact / block / review    |   可能 |    是 |              是 |       可见摘要 |
| 并发冲突            | scope version mismatch             | 重新加载 permission snapshot；必要时重试一次    |   可能 |    是 |              是 |          否 |
| 权限不足            | permission denied                  | block / redact / skip / review      |  视风险 |    是 |              是 |       可见摘要 |
| Trace 写入失败      | Trace Store error                  | 高风险操作 block；低风险继续但 audit_degraded   |   可能 |    是 | 是，若可写 fallback |      管理端可见 |
| Runtime 超时      | timeout guard                      | deny 高风险操作；context read 降级          |   可能 |    是 |              是 |    可显示系统降级 |

---

## 16. 数据结构设计

### 16.1 Visibility Policy Contract

```yaml
visibility_policy_contract:
  # state-persisted
  policy_id: string              # 策略 ID
  policy_version: string         # 策略版本，用于 Replay
  meeting_type: string           # 适用 Meeting Type
  default_mode: "deny_by_default" # 未命中规则时的默认行为

  # state-persisted
  meeting_scope:
    public_state_paths: []       # 所有 Agent 默认可见的 State 路径
    private_state_paths: []      # 默认不可见的 State 路径
    internal_only_paths: []      # 仅 Runtime / Service 可见

  # state-persisted
  stage_rules:
    - stage_type: string         # Stage 类型
      visible_message_scopes: [] # 当前 Stage 允许读取的 Message scope
      visible_memory_scopes: []  # 当前 Stage 允许读取的 Memory scope
      visible_artifact_scopes: []# 当前 Stage 允许读取的 Artifact scope
      allowed_event_types: []    # 当前 Stage 允许发布或订阅的 Event 类型

  # state-persisted
  agent_rules:
    - agent_selector: string     # agent_id / role / tag
      read_capabilities: []      # 可读能力
      write_capabilities: []     # 可写能力
      disclose_capabilities: []  # 可公开能力
      private_memory_policy: string

  # trace-only during evaluation
  compiled_at: string
  compiler_version: string
```

### 16.2 Visibility Permission Request

```yaml
visibility_permission_request:
  # runtime-only
  request_id: string             # 本次检查请求 ID
  operation: string              # build_context / route_message / publish_event / validate_action / validate_patch
  invocation_reason: string      # stage_start / agent_call / output_check / patch_commit 等

  # runtime-only refs
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string | null
  actor_id: string               # 发起操作的主体，可能是 Agent / Service / Controller

  # runtime-only object refs
  object_type: string            # context / message / event / action / patch / artifact / memory
  object_ref: string | null
  object_snapshot: object | null # 小对象可内联，大对象使用 ref

  # runtime-only / trace-only
  current_state_ref: string
  permission_snapshot_ref: string
  memory_snapshot_ref: string | null
  context_view_ref: string | null
  trace_context:
    trace_id: string
    parent_span_id: string
```

### 16.3 Visibility Permission Decision

```yaml
visibility_permission_decision:
  # runtime-only + trace-only
  decision_id: string
  request_id: string
  decision: "allow" | "deny" | "allow_with_redaction" | "degrade" | "review" | "interrupt" | "terminate"

  # runtime-only
  controller_instruction:
    type: string                 # continue / block_action / retry_context / skip_agent / rollback_patch
    target_ref: string | null
    context_view_ref: string | null

  # trace-only
  reason_codes:
    - string                     # 机器可读原因
  human_readable_reason: string  # 可用于 debug，不一定用户可见

  # runtime-only
  redaction:
    required: boolean
    redaction_mask_ref: string | null
    redacted_object_ref: string | null

  # state-persisted refs when needed
  state_patch_proposal_ref: string | null
  degradation_flag:
    required: boolean
    level: "none" | "minor" | "major" | "critical"

  # trace-only
  emitted_event_refs:
    - string
  quality_gate_request_ref: string | null
  trace_record_ref: string
```

### 16.4 Authorized Context View

```yaml
authorized_context_view:
  # runtime-only, ref may be state-persisted
  context_view_id: string
  meeting_id: string
  stage_id: string
  turn_id: string | null
  agent_id: string

  # runtime-only
  visible_sections:
    stage_goal: object
    public_state: object
    visible_messages: []
    visible_events: []
    visible_memory_summaries: []
    visible_artifact_views: []

  # runtime-only
  omitted_refs:
    - ref: string
      reason_code: string

  # trace-only
  redaction_mask_refs:
    - string
  source_policy_version: string
  permission_snapshot_ref: string
  context_hash: string
```

### 16.5 Message Visibility Envelope

```yaml
message_visibility_envelope:
  # state-persisted with message
  message_id: string
  sender_id: string
  stage_id: string
  turn_id: string | null

  visibility_scope: string
  allowed_recipients:
    - string
  denied_recipients:
    - string

  delivery_policy:
    mode: "direct" | "stage_scope" | "turn_scope" | "internal_only" | "blocked"
    allow_event_conversion: boolean

  redaction:
    required: boolean
    redacted_message_ref: string | null

  # trace-only
  decision_ref: string
```

---

## 17. API / Interface 设计

| API                                                            | 输入                                              | 输出                               | 调用方                              | 失败处理                                      |
| -------------------------------------------------------------- | ----------------------------------------------- | -------------------------------- | -------------------------------- | ----------------------------------------- |
| `compile_visibility_policy(manifest, meeting_type)`            | Runtime Manifest、Meeting Type Template          | VisibilityPolicyContract         | Runtime Manifest Compiler        | 失败则 Meeting 创建失败或使用 default deny。         |
| `resolve_stage_visibility_scope(meeting_id, stage_id)`         | meeting_id、stage_id、policy_ref、state_ref        | StageVisibilityScope             | Stage Runtime                    | 缺失规则则 Stage degraded 或 block。             |
| `resolve_turn_visibility_scope(meeting_id, stage_id, turn_id)` | Stage Scope、Turn Policy                         | TurnVisibilityScope              | Turn Runtime                     | 使用 Stage Scope fallback。                  |
| `build_authorized_context_view(request)`                       | agent_id、context candidates、permission snapshot | AuthorizedContextView + Decision | Agent Invocation Gateway         | 失败则 skip_agent / retry / degrade。         |
| `validate_agent_output_visibility(request)`                    | normalized_output、context_view_ref              | VisibilityValidationResult       | Agent Output Normalizer          | 越界则 repair / redact / block。              |
| `resolve_message_visibility(message, scope)`                   | Message、sender、stage、turn                       | MessageVisibilityEnvelope        | Message System                   | 无法判定则 block delivery。                     |
| `authorize_event_publish(event, actor)`                        | Event、actor、scope                               | EventPermissionDecision          | Event Service                    | block event / internal-only。              |
| `authorize_action(action_proposal, actor)`                     | Action Proposal、actor capability                | ActionPermissionVerdict          | Action Pipeline                  | block action / review。                    |
| `authorize_state_patch(state_patch, actor)`                    | State Patch、write scope                         | PatchPermissionResult            | State Patch Pipeline             | block patch / rollback required。          |
| `authorize_memory_commit(commit_request)`                      | memory items、target memory、visibility tags      | MemoryCommitPermissionResult     | Memory System                    | partial commit / trace-only。              |
| `authorize_artifact_access(agent_id, artifact_ref, operation)` | agent、artifact、operation                        | ArtifactAccessDecision           | Context Manager / Artifact Store | public view / deny。                       |
| `audit_visibility_decision(trace_id)`                          | trace_id、policy version                         | AuditResult                      | Trace Replay Audit               | 返回 mismatch / incomplete / replay_failed。 |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                        | 特殊规则                            | 输出影响                         |
| ------ | ----------------------------- | ------------------------------- | ---------------------------- |
| 创意推进   | 控制候选创意在不同 Agent 间的可见性，避免过早收敛。 | 早期 Stage 可隐藏其他 Agent 候选，后期合并公开。 | Stage Output 标记候选来源与可见范围。    |
| 方案评审   | 区分方案作者、评审者、决策者可见信息。           | 评审私有意见可先 internal-only，最终汇总公开。  | Final Output 不泄露未公开评审草稿。     |
| 红队挑战会议 | 控制红队攻击信息、蓝队防守信息、裁判内部判定。       | 红队可见目标信息但不可见蓝队私有策略。             | 输出包含已公开风险，不包含内部攻击链细节。        |
| 剧情推演   | 控制角色认知边界，防止角色知道未来剧情或旁白信息。     | 每个角色有独立 knowledge timeline。     | 角色行为更一致，Final Output 标记认知约束。 |
| 决策会议   | 控制决策证据、候选方案、投票、最终决策的公开时机。     | 投票前可隐藏他人意见；决策后公开决策依据。           | Final Output 只公开授权依据和决策。     |
| 历史人物扮演 | 防止历史人物看到现代知识、未来事件和系统提示。       | 按历史时间点裁剪 Context。               | 输出更符合角色时间线。                  |
| 沙盒推演   | 控制不同阵营、区域、资源、事件的可见性。          | 阵营私有 State、Fog of War、局部事件。     | 输出可区分全局事实与角色已知事实。            |
| 头脑风暴   | 控制独立生成阶段的信息隔离，防止互相污染。         | 第一轮 all_independent；后续才共享。      | Turn Output 可保留独立性和来源。       |
| 小说人物模拟 | 控制人物私有认知、章节版本、标签版本。           | Agent 只能看到指定章节前的角色认知。           | 输出行为符合章节状态，不剧透。              |
| 宣发方案评价 | 控制用户原始需求、内部评分、外部展示稿之间的可见性。    | 外部风格 Agent 不看内部商业敏感约束。          | Final Output 可生成公开版与内部版。     |

### 适配方式

不为每类会议重写模块，而是通过：

```text
Meeting Type Template
→ Visibility Policy Contract
→ Stage Visibility Rule
→ Agent Visibility Profile
→ Message / Event / Action / Patch Scope Rule
```

进行配置化适配。

最依赖该模块的会议类型：

```text
剧情推演
小说人物模拟
历史人物扮演
沙盒推演
红队挑战会议
决策会议
```

原因是这些会议强依赖“谁知道什么”“谁能说什么”“谁能改变什么”。

---

## 19. 运行示例

### 示例 1：正常路径 —— 头脑风暴第一轮独立发散

```text
输入：
- meeting_type: brainstorm
- stage: idea_generation
- turn: turn_01
- agents: agent_a, agent_b, agent_c
- rule: 第一轮 Agent 彼此不可见，只能看到用户目标和公共背景
```

#### 当前 Stage

```text
Stage: 独立创意生成
目标：每个 Agent 独立提出 3 个创意
模式：Turn Mode / all_independent
```

#### 触发原因

Controller 准备调用 `agent_b`，需要生成它的 Context View。

#### 模块处理过程

```text
1. 加载 Stage Visibility Scope
2. 识别当前 Stage 为 independent_generation
3. 检查 agent_b 可见对象
4. 排除 agent_a 已生成但未公开的 Message
5. 注入公共 Goal、公共约束、用户输入
6. 生成 authorized_context_view
7. 写 Trace
```

#### 输出对象

```yaml
visibility_permission_response:
  decision: "allow"
  authorized_context_view:
    agent_id: "agent_b"
    visible_sections:
      stage_goal: "提出多样化创意"
      public_state:
        user_goal: "设计新产品宣传方向"
      visible_messages: []
      visible_memory_summaries:
        - "meeting_public_background"
    omitted_refs:
      - ref: "msg_agent_a_idea_001"
        reason_code: "turn_independent_visibility"
  controller_instruction:
    type: "continue_with_context"
```

#### 对 Controller 的影响

Controller 使用该 Context View 调用 `agent_b`。

#### 对 State / Memory / Trace 的影响

| 对象     | 影响                                  |
| ------ | ----------------------------------- |
| State  | 不直接修改业务 State；可记录 context_view_ref。 |
| Memory | 不写长期 Memory。                        |
| Trace  | 记录 agent_b 没有看到 agent_a 输出。         |

#### 最终结果

三个 Agent 独立生成创意，Turn 结束后 Controller 再根据 Turn Policy 决定是否公开所有候选。

---

### 示例 2：异常 / 降级路径 —— 剧情推演中角色引用未来事件

```text
输入：
- meeting_type: plot_simulation
- stage: character_decision
- agent: character_agent_liubei
- 当前章节版本：chapter_020
- latest_agent_output: “我知道第 25 章曹操会失败，所以现在应该……”
```

#### 当前 Stage

```text
Stage: 人物行为推演
目标：基于 chapter_020 前的角色认知推演下一步行为
```

#### 触发原因

Agent Output Normalizer 后发现输出包含 `chapter_025_event_ref`。

#### 模块处理过程

```text
1. 读取 agent 的 Authorized Context View Snapshot
2. 检查 chapter_025_event_ref 是否存在于该 Context View
3. 发现该事件不在角色认知范围内
4. 判定为 knowledge_boundary_violation
5. 触发 Output Leakage Gate
6. 返回 repair_required
7. 生成 visibility_violation_event
8. 写 Trace
```

#### 输出对象

```yaml
visibility_permission_response:
  decision: "degrade"
  runtime_decision:
    status: "repair_required"
    reason_codes:
      - "future_knowledge_reference"
      - "reference_not_in_authorized_context_view"

  controller_instruction:
    type: "retry_agent_output_with_constraint"
    target: "character_agent_liubei"
    repair_instruction:
      remove_references:
        - "chapter_025_event_ref"
      enforce_context_view_ref: "ctx_view_ch020_liubei"

  emitted_events:
    - event_type: "visibility_violation"
      severity: "major"

  quality_gate_request:
    gate: "Output Leakage Gate"
    risk_level: "major"

  state_patch_proposal:
    patch_type: "mark_stage_degraded"
    reason: "agent_output_repaired_for_future_knowledge_violation"
```

#### 对 Controller 的影响

Controller 不接受该输出进入 Message System，而是触发 repair loop，要求 Agent 在原 Context View 下重新输出。

#### 对 State / Memory / Trace 的影响

| 对象     | 影响                                                   |
| ------ | ---------------------------------------------------- |
| State  | Stage State 标记 `degraded_minor` 或 `repaired_output`。 |
| Memory | 原违规输出不进入 Memory，仅 Trace-only。                        |
| Trace  | 保存违规引用、原 Context View hash、repair 指令。                |

#### 最终结果

系统重新生成不含未来知识的角色行为输出。Final Output 可显示：

```text
本 Stage 曾发生一次角色认知越界，系统已按章节认知边界修复，最终结果为降级可信。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

| 能力                            | 说明                                                   |
| ----------------------------- | ---------------------------------------------------- |
| Stage Visibility Scope        | 每个 Stage 定义可见 Message / Memory / State 范围。           |
| Agent Context View 授权         | Agent 调用前必须生成授权 Context View。                        |
| Message Visibility Envelope   | 每条 Message 附加 visibility_scope 和 allowed_recipients。 |
| Action Permission Check       | Action 进入 Pipeline 前检查 actor capability。             |
| State Patch Write Scope Check | Patch 提交前检查写入路径权限。                                   |
| Basic Redaction               | 对不可见 Message / Artifact / Memory 做删除或摘要替换。           |
| Trace Record                  | 每次 allow / deny / redact 写 Trace。                    |
| 默认 deny-by-default            | 未命中规则时默认拒绝。                                          |
| Degraded Flag                 | 发生裁剪、阻断、修复时可标记 Stage degraded。                       |

### 20.2 MVP 可以不做

| 延后能力              | 原因                                   |
| ----------------- | ------------------------------------ |
| 复杂动态授权学习          | 先用静态 Policy。                         |
| 多分支 Timeline 权限传播 | 等 Branch Manager 稳定后接入。              |
| 高级可视化调试           | MVP 先输出 JSON Trace。                  |
| 细粒度字段级脱敏 DSL      | MVP 先支持 path-level omit / summarize。 |
| 自动 Repair Agent   | MVP 可由 Controller 重试或直接 block。       |
| 权限策略热更新影响分析       | 交给 Runtime Patch 后续扩展。               |
| 大规模并发锁优化          | 先串行 Patch 检查。                        |
| Trace 压缩          | MVP 保留完整 Trace。                      |

### 20.3 MVP 数据结构

```yaml
mvp_visibility_rule:
  rule_id: string
  stage_id: string
  agent_selector: string
  can_read:
    state_paths: []
    message_scopes: []
    memory_scopes: []
    artifact_scopes: []
  can_write:
    state_paths: []
  can_receive_message_scopes: []
  can_publish_event_types: []
  default_action: "deny"

mvp_visibility_decision:
  request_id: string
  decision: "allow" | "deny" | "redact" | "degrade"
  allowed_refs: []
  denied_refs: []
  redacted_refs: []
  reason_codes: []
  controller_instruction: string
  trace_id: string
```

### 20.4 MVP Runtime 流程

```text
Stage Start
→ load mvp_visibility_rule
→ Agent Invocation Before
→ build allowed refs
→ Context Manager assembles authorized context
→ Agent Output
→ Message created with visibility envelope
→ Action Proposal
→ permission check
→ State Patch Proposal
→ write scope check
→ Commit or Block
→ Trace
```

### 20.5 MVP 验收标准

| 验收项             | 标准                                         |
| --------------- | ------------------------------------------ |
| Agent 不可见隔离     | 独立 Turn 中 Agent 不能看到其他 Agent 输出。           |
| Message 不误投     | Message 只投递给 allowed_recipients。           |
| Action 不越权      | 无权限 Agent 不能提交写 State Action。              |
| Patch 不污染 State | 越权 State Patch 被 block。                    |
| Context 可复现     | Trace 中能重建 Agent 当时看到的 Context View。       |
| 降级可解释           | Final / Stage Output 能标记因权限裁剪导致的 degraded。 |
| Controller 不硬编码 | Controller 只消费 decision 和 instruction。     |
| 默认安全            | 未配置规则时 deny-by-default。                    |

---

## 21. 完整版扩展方向

| 扩展方向            | 设计方向                                                               |
| --------------- | ------------------------------------------------------------------ |
| 并发              | 为每个并发 Agent 生成独立 Permission Snapshot 和 Context View Hash。          |
| 分支 Timeline     | 每个 branch 有独立 Visibility Scope，merge 时做 disclosure reconciliation。 |
| 多候选方案           | 候选方案可设置 private / group / public / final visibility。               |
| 回滚              | 权限错误导致 Patch 提交时，触发 Transaction Rollback。                          |
| 权限系统            | 接入完整 Permission Runtime，支持 role、capability、scope、resource policy。  |
| 可视化调试           | 显示 Agent 看到什么、没看到什么、为什么。                                           |
| Replay          | 基于 policy_version + state_snapshot + decision_hash 重放判定。           |
| 审计              | 输出 visibility violation report。                                    |
| 质量门禁            | 建立专用 Visibility Gate Pack。                                         |
| Memory Commit   | 支持 memory visibility tag 继承与降级。                                    |
| Trace 压缩        | 高频 allow 决策压缩，只保留 hash 与 policy ref。                               |
| Artifact 管理     | Artifact 支持 public_view、private_view、redacted_view。                |
| Runtime Patch   | Policy 热更新时做 Impact Analysis。                                      |
| Impact Analysis | 分析某权限规则变化会影响哪些 Stage、Agent、Memory、Output。                          |

---

## 22. 工程落地建议

### 22.1 模块形态

| 判断项                   | 推荐                                                       |
| --------------------- | -------------------------------------------------------- |
| 是 Agent 吗             | 不是。                                                      |
| 是 Service Agent 吗     | 不是，但可调用 Service Agent 做复杂审计。                             |
| 是 Runtime Component 吗 | 是。                                                       |
| 是 Policy Service 吗    | 是。                                                       |
| 是 Protocol Layer 吗    | 部分是，尤其对 Message / Event / Action envelope。               |
| 是否需要独立服务              | 初期不需要；中后期可独立为 permission-service。                        |
| 是否需要持久化               | Policy、Decision Trace、Scope Ref 需要。                      |
| 是否需要缓存                | 需要缓存 compiled policy、stage scope、agent profile。          |
| 是否需要事件驱动              | 需要发布 permission_denied、visibility_violation 等 Event。     |
| 是否需要事务                | Patch 权限检查本身不写业务 State，但与 State Transaction 强绑定。         |
| 是否需要异步执行              | Audit、Trace 压缩、Impact Analysis 可异步。                      |
| 是否需要测试桩               | 必须，需要 mock policy、mock context、mock permission snapshot。 |
| 是否需要可视化 Debug         | 完整版需要，MVP 可先输出 JSON trace。                               |

### 22.2 推荐工程结构

```text
/modules/visibility-permission-runtime/
  index.ts
  types.ts

  runtime.ts
  policy-compiler.ts
  scope-resolver.ts
  permission-snapshot.ts

  context-authorizer.ts
  message-visibility.ts
  event-visibility.ts
  action-authorizer.ts
  patch-authorizer.ts
  memory-authorizer.ts
  artifact-authorizer.ts

  redaction.ts
  decision.ts
  gate-adapter.ts
  trace.ts
  audit.ts

  errors.ts
  constants.ts

  tests/
    policy-compiler.test.ts
    context-authorizer.test.ts
    message-visibility.test.ts
    action-authorizer.test.ts
    patch-authorizer.test.ts
    replay-audit.test.ts

  fixtures/
    brainstorm.policy.yaml
    roleplay.policy.yaml
    redteam.policy.yaml
```

### 22.3 与 Runtime 主循环集成点

```text
runtime-kernel/
  main-loop.ts
    beforeStageStart → resolve_stage_visibility_scope
    beforeTurnStart → resolve_turn_visibility_scope
    beforeAgentInvoke → build_authorized_context_view
    afterAgentOutput → validate_agent_output_visibility
    beforeMessageRoute → resolve_message_visibility
    beforeEventPublish → authorize_event_publish
    beforeActionExecute → authorize_action
    beforeStatePatchCommit → authorize_state_patch
    beforeMemoryCommit → authorize_memory_commit
    beforeFinalOutput → validate_final_disclosure
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                 |
| ----------------------------------------- | ---: | ---------------------------------------------------------------------------------- |
| Stage-driven                              |   满足 | 每个 Stage 启动前编译 Stage Visibility Scope，所有判定绑定 Stage / Turn。                         |
| Controller 轻量调度                           |   满足 | Controller 只调用模块并解释 instruction，不硬编码权限规则。                                          |
| Service / Participant 分离                  |   满足 | 模块不是 Participant Agent，不生成业务内容；也不混同角色 Agent。                                       |
| Agent Output 不直写 State                    |   满足 | Agent 输出必须经 Normalizer、Message、Event、Action、Patch 权限检查。                            |
| Message / Event / Action / State Patch 分层 |   满足 | 分别定义 Message Visibility、Event Permission、Action Authorization、Patch Write Scope。   |
| Context 动态刷新且不污染                          |   满足 | 每次 Agent Invocation 生成 Authorized Context View，支持脱敏和裁剪。                            |
| Permission / Capability 受控                |   满足 | 使用 Permission Snapshot、Capability Check 和 deny-by-default。                         |
| Quality Gate 过程化                          |   满足 | 在 Context、Output、Message、Event、Action、Patch、Memory、Final Output 前触发 Gate。          |
| Trace / Replay 可用                         |   满足 | 保存 policy version、permission snapshot、context hash、decision reason、redaction mask。 |
| Memory Commit 受控                          |   满足 | Memory Commit 前检查 visibility tag 和 target memory 权限。                               |
| 可降级、可中断、可回滚                               |   满足 | 支持 redact、degrade、interrupt、block、rollback_required。                               |
| 可工程落地                                     |   满足 | 给出 API、数据结构、运行流程、MVP、测试结构和模块目录。                                                    |

---

# 总结

Visibility Permission Runtime 的核心价值不是“增加一个权限判断工具”，而是把 Multi-Agent Meeting System 中最容易失控的四件事统一纳入运行时控制：

```text
Agent 看到了什么
Agent 说出的东西能给谁看
Agent 产生的操作能不能执行
Agent / Service 产生的 Patch 能不能写入 State
```

它应当成为 Runtime Kernel 的强制执行层之一，和 Context Manager、Message System、Event Service、Action Pipeline、State Transaction、Memory Commit、Quality Gate、Trace Replay Audit 协作，确保系统始终保持：

```text
Stage-driven
Context bounded
Permission enforced
State protected
Trace replayable
Output explainable
```
