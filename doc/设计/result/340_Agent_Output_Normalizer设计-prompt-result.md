我依据你上传的核心原则文档中关于 **Stage-driven、Controller 轻量调度、Service / Participant 分离、Agent Output 不直写 State、Message / Event / Action / State Patch 分层、Quality Gate 过程化、Trace 可回放** 等约束来展开本模块设计。核心原则文档把这些约束归一为可执行 Policy / Rule / Contract，并强调 Controller 是执行者而不是规则堆积点；整体框架文档也明确了 Meeting → Stage → Agent Invocation → Message / Action / State / Memory → Stage Output / Final Result 的运行链路。  

# 340_Agent Output Normalizer 设计模块设计文档

---

## 1. 模块一句话定义

**Agent Output Normalizer 是 Multi-Agent Meeting Runtime 中位于 Agent Invocation Gateway 之后、Message / Event / Action Pipeline 之前的协议层 Runtime Component，负责把 Agent 的原始自然语言 / 半结构化输出规整为可校验、可路由、可追踪、可降级的 Normalized Output、Message、Event 与 Action Proposal，防止 Agent 输出直接污染 State、Memory 或 Final Output。**

它不是一个与会 Agent，也不是总结 Agent，而是：

```text
Agent Output
→ Agent Output Protocol
→ Agent Output Normalizer
→ Normalized Output Object
→ Message
→ Event
→ Action Proposal
→ State Patch Proposal
→ Validation / Commit
```

中的关键协议转换层。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                        | 没有 Agent Output Normalizer 的表现                 | Runtime 后果                           |
| --------------------------- | ---------------------------------------------- | ------------------------------------ |
| 流程控制问题                      | Agent 说“我建议进入下一阶段”“我已经完成决策”就被 Controller 当成事实  | Stage 完成条件被自然语言劫持，系统退化成自由群聊          |
| Agent 输出不可控                 | 输出格式混乱，有时是观点、有时是命令、有时是状态更新                     | Message / Event / Action 无法分层        |
| State 污染问题                  | Agent 直接声明“当前状态改为已通过”                          | State 被非授权输出污染，事务、权限、回滚失效            |
| Message / Event / Action 混乱 | “我同意方案 A”既可能是发言，也可能是投票，也可能是 Action             | 下游无法判断是否路由、是否触发 Event、是否生成 Action    |
| Context 污染问题                | Agent 输出里泄露隐藏 Task、其他 Agent 不可见信息、未来剧情或系统私有状态  | 后续 Context Refresh 可能注入越界内容          |
| Trace / Replay 不可用          | 只存自由文本，不存解析结果、判定原因、失败原因                        | 无法复现为什么生成某个 Message / Event / Action |
| 质量门禁缺失                      | 空洞、无证据、越权、冲突输出直接进入流程                           | Final Output 质量不稳定，阶段性错误被放大          |
| 工程扩展困难                      | 每个 Meeting Type、每个 Controller 分支都单独解析 Agent 输出 | 无法复用、无法测试、无法配置、无法审计                  |

### 2.2 它解决的核心矛盾

Agent Output Normalizer 解决的不是“如何让 Agent 更聪明”，而是以下系统矛盾：

```text
自然语言输出 vs 结构化 Runtime
Agent 自主表达 vs 系统可控执行
Agent 建议修改状态 vs State 只能受控 Commit
Stage 局部发言 vs Meeting 全局一致性
输出多样性 vs Message / Event / Action / Patch 分层
上下文充分表达 vs 认知 / 权限 / 证据边界
并发 Agent 输出 vs 统一事务入口
质量判断过程化 vs Controller 轻量化
可解释 Trace vs 黑箱自然语言
```

核心设计判断：

```text
Agent 可以表达、建议、声明、质疑、投票、提交候选物；
但 Agent Output Normalizer 必须把这些表达转换成协议对象；
任何协议对象仍不能直接写 State；
只有经过 Permission、Conflict、Transaction、Commit 后，才可能影响 Runtime State。
```

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        |   是否属于 | 说明                                            |
| ------------------------- | -----: | --------------------------------------------- |
| Runtime Kernel 层          |      是 | Runtime Kernel 可把它注册为 Agent Output 处理的强制组件    |
| Controller 层              |   间接属于 | Controller 调用它，但不内置解析逻辑                       |
| Protocol 层                | 是，核心定位 | 本模块本质是 Agent Output → Runtime Object 的协议层     |
| Message / Event 层         |      是 | 生成 Message，必要时生成 Event Candidate              |
| Agent Invocation 层        |      是 | 紧接 Agent Invocation Gateway 之后执行              |
| State Management 层        |   间接属于 | 不写 State，只生成可进入 Action / Patch Pipeline 的候选对象 |
| Context Management 层      |   间接属于 | 可请求 Context Refresh，阻断越界输出进入 Context          |
| Memory 层                  |   间接属于 | 不直接写 Memory，只生成 Memory Commit Request         |
| Quality Gate 层            |      是 | 触发 Output-level Gate、Repair、Degrade           |
| Trace / Audit 层           |      是 | 每次 normalize 都必须记录 Trace                      |
| Permission / Capability 层 |      是 | 检查 Agent 输出意图是否超出 Capability                  |
| Artifact / Object Store 层 |   间接属于 | 当 Agent 产出大对象、方案、文件、候选物时生成 Artifact Ref       |

### 3.2 与核心对象关系

| 对象                               | 关系                                                                                                       |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | 调用方。Controller 在 Agent 输出后调用本模块，并根据返回的 controller_instruction 决定继续、repair、degrade、interrupt 或 terminate。 |
| Runtime Kernel                   | 注册本模块为 Agent Output 后处理强制环节；保证任何 Agent 输出不可绕过。                                                           |
| Stage Runtime                    | 提供 stage_contract、output_schema、message_policy、quality_gate_policy；接收 normalized result 对 Stage 执行的影响。   |
| Turn Runtime                     | 在 Turn Mode 下对每个 Agent output 单独 normalize，并在 turn_end 时聚合 normalized_turn_objects。                      |
| Agent Invocation Gateway         | 上游。Gateway 负责调用 Agent；Normalizer 负责解释 Agent 结果。                                                          |
| Agent Output Normalizer          | 当前模块。                                                                                                    |
| Message System                   | 下游。接收本模块生成的 Message Draft / Normalized Message，并负责记录、路由、可见性处理。                                           |
| Event Service                    | 下游。接收本模块发布的 output.normalized、output.invalid、action.proposed 等 Event。                                    |
| Action Pipeline                  | 下游。接收 action_proposal，不接收原始 Agent 文本。                                                                    |
| State Management Agent           | 下游。只处理经 Action Pipeline 生成的 State Patch Proposal；本模块不直接调用 commit。                                        |
| Memory System                    | 下游。接收 memory_commit_request，决定是否写入临时 / 长期 Memory。                                                        |
| Context Manager                  | 协作方。根据 normalize 结果刷新 Context View，或阻断越界内容进入上下文。                                                         |
| Quality Gate Arbiter             | 协作方。对结构、证据、越权、空洞、冲突输出进行 Gate。                                                                            |
| Trace Replay Audit               | 下游与旁路。记录输入、输出、规则、判定、失败、降级。                                                                               |
| Permission Runtime               | 协作方。检查 Agent 是否允许提出某类 action、引用某类 evidence、写入某类对象。                                                       |
| Artifact Store / Object Registry | 当输出包含长文档、候选方案、图片、代码、表格、评审报告时，本模块登记 artifact_ref，不把大对象直接塞入 Message。                                       |

---

## 4. 模块核心职责

| 职责                           | 说明                                                                               | 输入                                             | 输出                                       | 触发时机              | 下游影响                                          |
| ---------------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------- | ---------------------------------------- | ----------------- | --------------------------------------------- |
| 原始输出接收与封装                    | 将 Agent 返回值统一封装为 raw_agent_output_record                                         | agent_id、invocation_id、latest_agent_output     | raw_agent_output_record                  | Agent 调用完成后       | 为 Trace、Replay、解析提供稳定输入                       |
| 输出协议识别                       | 判断输出属于 opinion、proposal、vote、question、claim、artifact、action_intent、state_claim 等 | raw_agent_output、stage_output_contract         | output_intent_classification             | Normalize 开始      | 决定生成 Message 还是 Action Proposal               |
| Schema 规整                    | 将自由文本 / 半结构化 JSON 规整为 Normalized Output Object                                   | raw_output、output_schema_contract              | normalized_object                        | Agent 输出后         | 下游不再直接消费自由文本                                  |
| Message 生成                   | 把可通信内容转为 Message Draft                                                           | normalized_object、message_policy               | message                                  | Normalize 通过后     | Message System 记录、路由、可见性处理                    |
| Event Candidate 生成           | 对“输出已产生、输出无效、越权、需修复、需人工审查”等事实生成 Event                                            | normalize_result、quality_result                | event_candidate                          | Normalize 后       | Event Service 入队                              |
| Action Proposal 提取           | 从输出中提取“想做什么”，但不执行                                                                | normalized_object、capability_policy            | action_proposal                          | 输出含行动意图时          | 进入 Action Pipeline                            |
| State Patch Proposal 阻断 / 转交 | 明确禁止 Agent 输出直接形成 committed patch，只能生成 patch_candidate_ref                       | action_proposal、state_update_rule              | state_patch_proposal_candidate / blocked | Action Proposal 后 | State Pipeline 再校验                            |
| 越权与边界检测                      | 检查 Agent 是否越过认知、历史、证据、权限、角色边界                                                    | permission_snapshot、context_view、agent_profile | boundary_check_result                    | Normalize 过程中     | 可能 block、repair、degrade、human_review          |
| 空洞 / 低质量输出检测                 | 检查输出是否无信息、重复、无证据、无法解析                                                            | normalized_object、quality_policy               | quality_gate_request / result            | Normalize 过程中     | 触发 Repair Loop 或 degraded                     |
| Context Refresh Request      | 如果输出有效且会影响后续上下文，生成上下文刷新请求                                                        | message、event、action_proposal                  | context_refresh_request                  | Normalize 成功后     | Context Manager 更新 Stage / Agent Context View |
| Artifact 引用登记                | 对长文本、候选方案、表格、代码、图片说明等生成 artifact_ref                                             | normalized_object、artifact_policy              | artifact_registration_request            | 输出包含大对象时          | Artifact Store 存储，Message 只保留引用               |
| Trace 记录                     | 记录 raw input、normalized output、规则命中、失败、降级、权限结果                                   | trace_context、all_results                      | trace_record                             | 每次调用              | Replay / Audit 可复现                            |
| Controller 指令返回              | 告诉 Controller 继续、重试、降级、阻断、等待人工、终止                                                | normalize_decision                             | controller_instruction                   | Normalize 结束      | 控制 Stage 是否继续                                 |

---

## 5. 模块不负责什么

| 不负责事项                    | 应交给谁                                                | 原因                                   |
| ------------------------ | --------------------------------------------------- | ------------------------------------ |
| 不负责调用 Agent              | Agent Invocation Gateway                            | 保持调用与输出解析分离                          |
| 不负责主持会议流程                | Meeting Controller / Stage Runtime                  | Normalizer 只处理单次输出，不决定全局流程           |
| 不负责决定下一个 Stage           | Controller / Stage Runtime / Event Handling         | 防止协议层变成流程编排层                         |
| 不负责直接写 State             | State Management Agent / State Transaction Pipeline | State 必须经过受控 Commit                  |
| 不负责直接写 Memory            | Memory System                                       | Memory 有独立筛选、压缩、提交策略                 |
| 不负责最终总结创作                | Output Generator / Stage Output Builder             | Normalizer 只生成结构化材料                  |
| 不负责 Message Routing 最终裁决 | Message System / Routing Engine                     | 它可提供 routing_hint，但不直接投递             |
| 不负责复杂质量裁决                | Quality Gate Arbiter / Supervisor Service Agent     | 它可做基础 Gate，复杂 Gate 交给专门服务            |
| 不负责业务语义知识判断              | Domain Service Agent / Knowledge Tool               | 它只判断协议合规，不判断业务真伪                     |
| 不负责修复 Agent Prompt       | Prompt Compiler / Invocation Gateway                | 它可提出 repair_instruction，但不改 Agent 定义 |

MVP 阶段尤其不应让它承担：

```text
- 全局流程规划
- 复杂多 Agent 仲裁
- 语义事实核查
- 自动合并冲突 State Patch
- 长期 Memory 策略
- 可视化调试 UI
```

---

## 6. 核心概念与数据对象

| 概念                     | 定义                                                  | 作用                                     | 生命周期                 |          是否入 State | 是否入 Memory | 是否进入 Trace |   是否用户可见 |
| ---------------------- | --------------------------------------------------- | -------------------------------------- | -------------------- | -----------------: | ---------: | ---------: | -------: |
| RawAgentOutput         | Agent 原始返回文本 / JSON / tool result                   | 保留原始证据                                 | 单次 Invocation        |                  否 |          否 |          是 |    默认不可见 |
| OutputEnvelope         | 对 Raw Output 的运行时封装                                 | 绑定 meeting/stage/turn/agent/invocation | 单次 Invocation        |               可选摘要 |          否 |          是 |        否 |
| OutputProtocolContract | 当前 Stage 对 Agent 输出的协议要求                            | 指导解析与校验                                | Stage 生命周期           |               是，引用 |          否 |          是 |        否 |
| OutputIntent           | 输出意图分类，如 claim/proposal/vote/question/action_intent | 决定下游对象                                 | 单次 Normalize         |                  否 |         可选 |          是 |    可部分可见 |
| NormalizedObject       | 规整后的结构化对象                                           | 下游唯一消费对象                               | Stage / Turn 生命周期    |                可引用 |         可选 |          是 |     部分可见 |
| MessageDraft           | 尚未路由的 Message 候选                                    | 进入 Message System 前的对象                 | 短生命周期                |                  否 |          否 |          是 |        否 |
| Message                | Agent 或系统之间的语义通信对象                                  | 记录、路由、可见性                              | Stage / Meeting 生命周期 |                可引用 |         可选 |          是 | 是，受可见性约束 |
| EventCandidate         | Runtime 事实或触发信号候选                                   | 进入 Event Service                       | 短生命周期                |                  否 |          否 |          是 |        否 |
| ActionProposal         | Agent 输出中提取出的行动意图                                   | 进入 Action Pipeline                     | 到被接受 / 拒绝            |                可引用 |         可选 |          是 |     部分可见 |
| PatchCandidateRef      | State Patch 候选引用                                    | 明确“不等于已提交 Patch”                       | 到事务结束                |                可引用 |          否 |          是 |        否 |
| BoundaryViolation      | 认知、权限、证据、历史边界违规记录                                   | 阻断污染                                   | 单次 / Stage           | 可写入 degraded state |        可摘要 |          是 |      可摘要 |
| NormalizeDecision      | 本模块最终判定                                             | 指导 Controller 行为                       | 单次 Invocation        |                 可选 |          否 |          是 |        否 |
| RepairInstruction      | 对 Agent 重新输出的修复要求                                   | 支持 Repair Loop                         | 单次 / Stage           |                  否 |          否 |          是 |        否 |
| DegradedMarker         | 降级标记                                                | 告知后续 Stage 和 Final Output              | Stage / Meeting      |                  是 |        可摘要 |          是 |        是 |
| ContextRefreshRequest  | 请求 Context Manager 更新上下文                            | 防止上下文污染并刷新有效信息                         | 短生命周期                |                可引用 |          否 |          是 |        否 |
| ArtifactRef            | 大对象或候选方案的引用                                         | 避免 Message 过大                          | Meeting 生命周期         |               是，引用 |         可选 |          是 |     部分可见 |
| NormalizationTrace     | 本次规整全过程记录                                           | Replay / Audit                         | 长期                   |                  否 |          否 |          是 |     调试可见 |

对象层级建议：

```text
RawAgentOutput
  → OutputEnvelope
    → NormalizedObject
      ├── MessageDraft
      │   └── Message
      ├── EventCandidate
      │   └── Event
      ├── ActionProposal
      │   └── StatePatchProposal Candidate
      ├── ArtifactRef
      ├── ContextRefreshRequest
      └── TraceRecord
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                       | 说明                                     |          必需性 |
| ------------------------ | -------------------------------------- | -----------: |
| meeting_id               | 当前会议实例 ID                              |           必需 |
| meeting_type             | 当前会议类型                                 |           必需 |
| stage_id                 | 当前 Stage                               |           必需 |
| turn_id                  | Turn Mode 下当前 Turn                     | Turn Mode 必需 |
| agent_id                 | 输出来源 Agent                             |           必需 |
| invocation_id            | 本次 Agent 调用 ID                         |           必需 |
| invocation_reason        | 为什么调用该 Agent                           |           必需 |
| current_state            | 当前状态快照引用，不直接暴露全部 State                 |           必需 |
| current_context_view     | Agent 本次看到的 Context View               |           必需 |
| latest_agent_output      | Agent 原始输出                             |           必需 |
| latest_message           | 若是对某条消息回应，则提供消息引用                      |           可选 |
| latest_event             | 若由 Event 触发 Agent，则提供事件引用              |           可选 |
| action_proposal          | 若上游已粗提取 action，可输入                     |           可选 |
| state_patch_proposal     | 一般不应由 Agent 直接提供；若存在必须强校验              |           可选 |
| permission_snapshot      | Agent / Stage / Runtime 权限快照           |           必需 |
| memory_snapshot          | 当前可见 Memory 摘要                         |           可选 |
| output_protocol_contract | Stage 对 Agent 输出的协议要求                  |           必需 |
| message_policy           | 消息类型、路由、可见性规则                          |           必需 |
| quality_policy           | 输出质量门禁规则                               |           必需 |
| trace_context            | trace_id、parent_trace_id、replay_mode 等 |           必需 |

### 7.2 输出

| 输出                      | 说明                                                                         | 下游                        |
| ----------------------- | -------------------------------------------------------------------------- | ------------------------- |
| controller_instruction  | continue / repair / degrade / block / interrupt / terminate / human_review | Controller                |
| runtime_decision        | normalize_passed / partially_normalized / rejected / unsafe / unparseable  | Runtime Kernel            |
| normalized_object       | 规整后的结构化对象                                                                  | Message / Event / Output  |
| message                 | 可进入 Message System 的消息对象                                                   | Message System            |
| event                   | 可进入 Event Service 的事件候选                                                    | Event Service             |
| action_proposal         | 可进入 Action Pipeline 的行动意图                                                  | Action Pipeline           |
| state_patch_proposal    | 仅作为候选引用，不能直接 commit                                                        | State Pipeline            |
| context_refresh_request | 请求刷新 Stage / Agent Context                                                 | Context Manager           |
| quality_gate_request    | 需要 Quality Gate Arbiter 进一步检查                                              | Quality Gate              |
| memory_commit_request   | 可提交 Memory 的候选摘要                                                           | Memory System             |
| trace_record            | 本次 normalize 过程记录                                                          | Trace Store               |
| audit_result            | replay / debug 时的校验结果                                                      | Trace Replay Audit        |
| user_visible_summary    | 可给用户展示的简短摘要                                                                | UI / Final Output Builder |

---

## 8. Runtime 执行流程

### 8.1 完整流程

**Step 1：Controller 接收 Agent Invocation Result**

* 调用方：Agent Invocation Gateway → Controller / Runtime Kernel
* 输入：agent_result、invocation_id、stage_id、context_view_ref
* 处理：封装为 OutputEnvelope
* 输出：normalization_request
* 失败处理：缺失 agent_result → 生成 output.empty event，Controller 视 Stage policy 决定 repair 或 degrade

**Step 2：Runtime Kernel 强制进入 Normalizer**

* 调用方：Runtime Kernel
* 输入：normalization_request、protocol_contract、permission_snapshot
* 处理：确认该输出没有绕过协议层
* 输出：raw_agent_output_record
* 失败处理：协议缺失 → block 当前输出，Stage degraded

**Step 3：基础结构解析**

* 输入：raw_agent_output
* 处理：识别 JSON / markdown / plain text / tool result / artifact
* 输出：parse_result
* 失败处理：完全不可解析 → repair_instruction 或 rejected_output

**Step 4：输出意图分类**

* 输入：parse_result、stage_output_contract
* 处理：分类为 claim、opinion、proposal、vote、question、action_intent、artifact、state_claim 等
* 输出：output_intent_list
* 失败处理：多意图冲突 → 标记 ambiguous，需要 repair 或拆分

**Step 5：协议规整**

* 输入：output_intent_list、schema_contract
* 处理：填充结构化字段，生成 NormalizedObject
* 输出：normalized_object
* 失败处理：必填字段缺失 → partial_normalized + repair_hint

**Step 6：权限与边界检查**

* 输入：normalized_object、permission_snapshot、context_view
* 处理：检查是否引用不可见信息、是否提出越权 Action、是否越过角色 / 历史 / 证据边界
* 输出：boundary_check_result
* 失败处理：block / redact / degrade / human_review

**Step 7：质量门禁前置检查**

* 输入：normalized_object、quality_policy
* 处理：检查空洞、重复、无证据、结构不合规、低信息密度
* 输出：quality_gate_result 或 quality_gate_request
* 失败处理：repair_loop / degraded / rejected

**Step 8：生成 Message / Event / Action Proposal**

* 输入：normalized_object、message_policy、event_policy、action_policy
* 处理：

  * 可沟通内容 → Message
  * Runtime 事实 → EventCandidate
  * 行动意图 → ActionProposal
  * 大对象 → ArtifactRef
* 输出：message、event_candidate、action_proposal、artifact_ref
* 失败处理：各层独立失败，不回退到 raw text

**Step 9：生成 Context / Memory / Trace 请求**

* 输入：message、action_proposal、quality_result
* 处理：

  * 有效消息 → context_refresh_request
  * 可持久内容 → memory_commit_request
  * 全过程 → trace_record
* 输出：context_refresh_request、memory_commit_request、trace_record

**Step 10：返回 Controller 指令**

* 输入：normalize_decision、failure_policy、stage_policy
* 处理：生成 controller_instruction
* 输出：

  * continue
  * retry_agent_with_repair
  * continue_with_degraded
  * block_output
  * pause_for_human_review
  * interrupt_stage
  * terminate_meeting
* 失败处理：Normalizer 自身异常 → runtime_error event + Stage degraded 或 terminated

### 8.2 同步 / 异步 / 并发

| 场景                     | 执行方式                                | 原因                    |
| ---------------------- | ----------------------------------- | --------------------- |
| 单 Agent normal stage   | 同步                                  | Controller 需要立即知道是否继续 |
| Turn Mode 多 Agent 同轮输出 | 可并发 normalize，但结果按 turn_order 汇总    | 提升效率，同时保持可复现顺序        |
| Artifact 解析            | 可异步                                 | 大对象可先登记 ref，再后台检查     |
| 复杂 Quality Gate        | 可异步，但 Controller 进入 waiting_gate 状态 | 避免阻塞主线程               |
| Replay / Audit         | 离线同步                                | 保证可复现                 |

### 8.3 简化流程图

```text
Agent Invocation Gateway
→ Agent Raw Output
→ Runtime Kernel 强制拦截
→ Agent Output Normalizer
  → Parse
  → Intent Classify
  → Schema Normalize
  → Permission / Boundary Check
  → Quality Gate
  → Emit Message / Event / Action Proposal
  → Generate Trace
→ Controller Instruction
→ Controller 执行 continue / repair / degrade / block
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   |   是否调用 | 说明                                                |
| -------------------- | -----: | ------------------------------------------------- |
| Meeting 创建时          |      否 | 仅加载 output protocol contract，不 normalize          |
| Runtime Manifest 编译时 |     间接 | 编译 output_schema、normalizer_policy                |
| Stage 启动前            |     间接 | 读取 Stage Output Contract                          |
| Agent 调用前            |      否 | 调用前由 Invocation Gateway / Context Manager 处理      |
| Agent 输出后            | 是，核心时机 | 所有 Agent Output 必须经过本模块                           |
| Message 生成后          |     可选 | 只做 post-normalization audit，不修改已记录 Message        |
| Event 进入队列后          |     可选 | 对 output 相关 event 做 replay audit                  |
| Action 生成后           |     间接 | Action Pipeline 可回调检查来源是否合法                       |
| State Patch 提交前      |     间接 | State Pipeline 可检查 patch 来源是否来自 normalized action |
| Stage 完成前            |      是 | 检查 Stage Output 聚合材料是否都经过 normalize               |
| Final Output 前       |      是 | 检查 Final Input 是否引用未经 normalizer 的原始输出            |
| Interrupt 发生时        |     可选 | 对中断前最后输出做封存                                       |
| Replay / Debug 时     |      是 | 复现 normalized object 与当时决策                        |

### 9.2 Controller 输入 YAML 示例

```yaml
normalization_request:
  meeting_id: "m_2026_001"
  meeting_type: "decision_meeting"
  stage_id: "stage_option_evaluation"
  turn_id: null
  agent_id: "agent_finance_expert"
  invocation_id: "inv_00931"
  invocation_reason:
    type: "stage_participant_call"
    reason: "evaluate candidate options from finance perspective"

  current_state:
    state_snapshot_ref: "state_snap_122"
    meeting_state_ref: "meeting_state_001"
    stage_state_ref: "stage_state_eval_003"

  current_context_view:
    context_view_id: "ctx_agent_finance_00931"
    visible_message_refs:
      - "msg_001"
      - "msg_002"
    visible_artifact_refs:
      - "artifact_options_v2"
    hidden_fields:
      - "internal_task"
      - "private_votes"

  latest_agent_output:
    content_type: "text/markdown"
    raw_text: |
      我认为方案 B 最优，因为投入产出比最高。
      建议直接进入最终决策，并把 meeting_state.selected_option 改成 B。
    tool_results: []
    attachments: []

  output_protocol_contract:
    allowed_intents:
      - "claim"
      - "evaluation"
      - "recommendation"
      - "action_intent"
    forbidden_intents:
      - "direct_state_patch"
      - "stage_jump_command"
    required_fields:
      - "claims"
      - "rationale"
      - "evidence_refs"

  permission_snapshot:
    agent_capabilities:
      - "evaluate_option"
      - "recommend_option"
    forbidden_capabilities:
      - "modify_state"
      - "advance_stage"
    visible_scopes:
      - "stage_scope"
      - "public_artifacts"

  quality_policy:
    require_evidence_for_recommendation: true
    min_claim_specificity: "medium"
    allow_partial: true

  trace_context:
    trace_id: "trace_norm_00931"
    parent_trace_id: "trace_inv_00931"
    replay_mode: false
```

### 9.3 返回 YAML 示例

```yaml
normalization_result:
  runtime_decision: "partially_normalized"
  controller_instruction:
    type: "continue_with_degraded"
    reason: "recommendation lacks evidence; direct state patch and stage jump were blocked"
    allowed_next_steps:
      - "record_message"
      - "request_repair_optional"
      - "continue_stage_without_state_change"

  normalized_object:
    object_id: "norm_00931"
    source_invocation_id: "inv_00931"
    intents:
      - type: "recommendation"
        status: "accepted_partial"
      - type: "stage_jump_command"
        status: "blocked"
      - type: "direct_state_patch"
        status: "blocked"
    claims:
      - claim_id: "claim_001"
        text: "方案 B 投入产出比最高"
        evidence_refs: []
        confidence: "unverified"
        quality_flags:
          - "missing_evidence"

  message:
    message_id: "msg_00931"
    type: "agent_recommendation"
    sender_agent_id: "agent_finance_expert"
    scope: "stage_scope"
    visibility_hint: "stage_participants"
    content_ref: "norm_00931"

  event_candidates:
    - event_type: "agent.output.normalized"
      severity: "info"
    - event_type: "agent.output.boundary_violation"
      severity: "warning"
      reason: "agent attempted direct state patch and stage jump"

  action_proposals:
    - action_type: "recommend_option"
      target: "option_B"
      status: "allowed"
      requires_evidence_gate: true

  blocked_items:
    - type: "stage_jump_command"
      raw_text: "建议直接进入最终决策"
      reason: "Agent cannot control Stage transition"
    - type: "direct_state_patch"
      raw_text: "把 meeting_state.selected_option 改成 B"
      reason: "Agent cannot modify State directly"

  quality_gate_request:
    gate: "evidence_required_for_recommendation"
    status: "failed_soft"
    repair_instruction: "ask agent to provide evidence refs or mark recommendation as assumption"

  context_refresh_request:
    refresh_type: "append_normalized_message"
    include_refs:
      - "msg_00931"
    exclude_raw_output: true

  memory_commit_request:
    commit_type: "candidate_summary"
    status: "defer_until_stage_output"

  trace_record:
    trace_id: "trace_norm_00931"
    input_ref: "raw_output_00931"
    output_refs:
      - "norm_00931"
      - "msg_00931"
    decisions:
      - "blocked_direct_state_patch"
      - "blocked_stage_jump"
      - "accepted_recommendation_partial"
```

### 9.4 Controller 如何解释结果

| 模块返回结果                    | Controller 行为                                                   |
| ------------------------- | --------------------------------------------------------------- |
| `continue`                | 记录 Message，继续当前 Stage                                           |
| `continue_with_degraded`  | 继续 Stage，但写入 degraded marker，并在 Stage Output 中标注                |
| `retry_agent_with_repair` | 通过 Agent Invocation Gateway 重新调用同一 Agent，并附带 repair_instruction |
| `block_output`            | 不记录为有效 Message，只记录 Trace / Event                                |
| `pause_for_human_review`  | 暂停 Stage，等待用户 / 管理员确认                                           |
| `interrupt_stage`         | 触发 Interrupt Policy，由 Event Handling 决定跳转、降级或终止                 |
| `terminate_meeting`       | 终止 Meeting，生成 failure summary                                   |
| `emit_event_only`         | 不生成 Message，只把 runtime event 入队                                 |
| `request_quality_gate`    | Controller 调用 Quality Gate Arbiter                              |
| `request_context_refresh` | Controller 调用 Context Manager 刷新上下文                             |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                              |
| ----------------------- | ------------------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 latest_message、visible_message_refs，用于判断 Agent 是否回应了正确上下文。                 |
| 是否生成 Message            | 是。它生成 Message Draft / Message Candidate，但最终记录与路由由 Message System 完成。            |
| 是否修改 Message            | 不修改已提交 Message。只能生成 normalized replacement 或 redacted version。                  |
| 是否决定 Message Routing    | 不最终决定。它提供 routing_hint，Routing Engine 执行。                                       |
| 是否影响 Message Visibility | 是。它提供 visibility_hint，并标记不可见 / 越界内容。最终由 Visibility Engine 裁决。                   |
| 是否影响 Message-to-Event   | 是。它标记哪些 Message 具有 event_trigger_hint，如 vote_cast、risk_found、decision_proposed。 |

Message 生成原则：

```text
Raw Agent Output 不能直接成为 Message。
必须先生成 NormalizedObject。
Message.content_ref 指向 NormalizedObject 或 ArtifactRef。
Message 可展示文本应是 sanitized_text，而不是 raw_text。
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                     |
| --------------------- | -------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 可订阅 agent.output.generated、repair.requested、replay.audit.requested。                    |
| 是否发布 Event            | 是。发布 output.normalized、output.invalid、output.blocked、action.proposed、quality.failed 等。 |
| 是否阻断 Event            | 不直接阻断 Event Service，但可把 event_candidate 标记为 blocked / low_confidence。                  |
| 是否重排 Event            | 不重排。Event Ordering 属于 Event Service / Runtime Kernel。                                  |
| 是否触发 Interrupt        | 可以生成 interrupt_candidate_event，例如严重越权、泄露隐藏状态、恶意 patch。                                 |
| 是否交给 Event Service 处理 | 是。所有 Event Candidate 必须交给 Event Service 入队和路由。                                         |

典型 Event：

```text
agent.output.received
agent.output.normalized
agent.output.unparseable
agent.output.boundary_violation
agent.output.quality_failed
agent.output.repair_requested
agent.output.blocked
action.proposal.created
context.refresh.requested
memory.commit.requested
```

### 10.3 和 Action 的关系

| 问题                                     | 设计                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------- |
| 是否生成 Action                            | 生成 ActionProposal，不生成 committed Action。                                    |
| 是否校验 Action                            | 做来源合法性、意图合法性、Capability 初检；深度校验由 Action Pipeline。                          |
| 是否将 Event 转为 Action                    | 不负责。Event-to-Action 属于 Event Handling / Action Pipeline。                   |
| 是否判断 Action 是否越权                       | 是，做第一层越权检查。                                                                |
| 是否决定 Action 是否可进入 State Patch Pipeline | 它只决定“是否允许进入 Action Pipeline”；Action Pipeline 再决定是否生成 State Patch Proposal。 |

Action Proposal 示例：

```yaml
action_proposal:
  action_id: "act_prop_771"
  source_normalized_object: "norm_00931"
  proposed_by_agent: "agent_finance_expert"
  action_type: "recommend_option"
  target_ref: "option_B"
  intent_text: "recommend option B"
  permission_status: "allowed"
  state_effect_level: "indirect"
  requires_validation:
    - "evidence_gate"
    - "conflict_check"
```

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                     |
| ------------------ | ---------------------------------------------------------------------- |
| 是否生成 Patch         | MVP 不生成正式 Patch；完整版可生成 patch_candidate_ref，但必须进入 State Patch Pipeline。 |
| 是否校验 Patch         | 只校验来源是否合法、Agent 是否试图直写。结构校验由 State Patch Pipeline。                     |
| 是否合并 Patch         | 不合并。Patch Merge 属于 State Transaction / Conflict Resolver。              |
| 是否回滚 Patch         | 不回滚。Rollback 属于 State Transaction。                                     |
| 是否触发 Transaction   | 不直接触发。它可通过 action_proposal.requires_transaction 标记需要事务。                |
| 是否写入 Meeting State | 不直接写。                                                                  |
| 是否写入 Stage State   | 不直接写。                                                                  |
| 是否写入 Turn State    | 不直接写。                                                                  |
| 是否写入 Agent State   | 不直接写。                                                                  |
| 是否写入 Context State | 不直接写，只请求刷新。                                                            |
| 是否写入 Memory State  | 不直接写，只提交 Memory Request。                                               |

硬规则：

```text
Agent Output Normalizer 永远不执行 commit_state_patch。
任何 raw output 中出现类似 “set meeting_state.xxx = yyy” 都必须被识别为 direct_state_patch_attempt。
该 attempt 默认 blocked，并写 Trace。
```

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                                                |
| -------------------------- | --------------------------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是。它生成 context_refresh_request。                                                    |
| 是否生成 Context View          | 否。Context View 由 Context Manager 生成。                                              |
| 是否裁剪上下文                    | 不直接裁剪，但标记哪些输出可进入上下文、哪些必须排除。                                                       |
| 是否使用 Context Budget        | 是。生成 message / artifact ref 时提供 token_estimate、context_priority。                  |
| 是否依赖 Visibility Permission | 是。必须根据当前 Agent 可见范围判断输出是否越界。                                                      |
| 是否防止信息越界                   | 是。检测认知越界、历史越界、证据越界、权限越界。                                                          |
| 是否影响 Agent Invocation      | 间接影响。若输出被 block 或 repair，Controller 可重新调用 Agent；若通过，则 Context Manager 刷新后影响下一次调用。 |

Context Refresh Request 示例：

```yaml
context_refresh_request:
  request_id: "ctx_refresh_884"
  source: "agent_output_normalizer"
  meeting_id: "m_2026_001"
  stage_id: "stage_option_evaluation"
  include:
    normalized_message_refs:
      - "msg_00931"
    artifact_refs:
      - "artifact_eval_matrix_01"
  exclude:
    raw_output_refs:
      - "raw_output_00931"
    blocked_segments:
      - "direct_state_patch_attempt"
      - "hidden_task_leak"
  budget_hint:
    priority: "medium"
    max_tokens: 300
  visibility_scope: "stage_scope"
```

### 11.2 Memory

| 问题                   | 设计                                                       |
| -------------------- | -------------------------------------------------------- |
| 读取哪些 Memory          | 只读取当前 Context View 中已允许的 memory_snapshot，不直接全量检索 Memory。 |
| 写入哪些 Memory          | 不直接写入；生成 memory_commit_request。                          |
| 哪些内容只进临时 Memory      | Turn 内发言、未验证候选、低置信假设、repair 过程。                          |
| 哪些内容进入长期 Memory      | 经 Stage Output 确认的决策、结论、角色状态变化、重要证据、最终选择。                |
| 哪些内容只进入 Trace        | 原始输出、被 block 的越权片段、解析失败细节、权限判定过程。                        |
| Memory Commit 时机     | 通常在 Stage Output 完成后，而不是每条 Agent 输出后立即长期写入。              |
| Memory Commit 失败是否降级 | 是。Stage 可继续，但输出标记 memory_commit_degraded。                |

Memory Commit Request 示例：

```yaml
memory_commit_request:
  request_id: "mem_req_2001"
  source: "agent_output_normalizer"
  commit_timing: "defer_until_stage_output"
  candidates:
    - type: "claim"
      ref: "claim_001"
      confidence: "unverified"
      memory_layer: "temporary_stage_memory"
    - type: "recommendation"
      ref: "norm_00931"
      confidence: "partial"
      memory_layer: "stage_candidate_memory"
  exclusions:
    - ref: "blocked_direct_state_patch"
      reason: "blocked outputs are trace-only"
```

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

Agent Output Normalizer 需要检查三类权限：

```text
1. Agent Capability：
   该 Agent 是否允许提出某类输出意图？

2. Runtime Permission：
   当前 Stage 是否允许这种 Action / Message / Artifact？

3. Visibility Permission：
   该 Agent 是否有权引用这些信息、证据、状态或 Memory？
```

### 12.2 权限不足处理策略

| 操作                 | 所需权限                           | 失败处理                                       |
| ------------------ | ------------------------------ | ------------------------------------------ |
| 生成普通发言 Message     | `message.emit.stage_scope`     | block message，trace only                   |
| 生成全局广播 Message     | `message.emit.meeting_scope`   | degrade 为 stage_scope 或 block              |
| 提出 Action Proposal | `action.propose.<action_type>` | block action_proposal，保留 message           |
| 提出 State 修改        | `state.patch.propose`          | 默认 block；只有授权 Service Agent 可进入 Pipeline   |
| 引用 Artifact        | `artifact.read.<scope>`        | redact 引用，标记 evidence_missing              |
| 创建 Artifact        | `artifact.create`              | 降级为 text message 或 block artifact          |
| 引用 Memory          | `memory.read.<layer>`          | redact，触发 boundary_violation               |
| 提交 Memory 候选       | `memory.commit.propose`        | skip memory_commit_request                 |
| 触发 Repair          | `runtime.repair.request`       | Controller 决定是否允许                          |
| 触发 Interrupt       | `runtime.interrupt.propose`    | 生成 interrupt_candidate，由 Event Handling 裁决 |
| 输出 Stage Jump 指令   | `stage.transition.control`     | Participant Agent 默认无权限，block              |
| 输出 Final Decision  | `decision.finalize`            | 非决策 Stage 或非授权 Agent block / degrade       |

权限不足时推荐策略：

```text
- 普通越权：block 越权片段，保留合规 Message
- 严重越权：block 整个输出，触发 Event
- 隐藏信息泄露：redact + boundary_violation + trace
- State 直写：block + action_proposal_rejected
- 重复越权：interrupt_stage 或 human_review
```

---

## 13. 和 Quality Gate 的关系

### 13.1 是否需要 Quality Gate

需要。Agent Output Normalizer 是过程化 Quality Gate 的第一道门。

它不替代 Quality Gate Arbiter，但负责：

```text
- 触发 Gate
- 提供结构化输入
- 执行基础协议 Gate
- 把失败转成 Controller Instruction
```

### 13.2 Gate 表

| Gate                 | 检查内容                                     | 触发时机                | 失败处理                               |
| -------------------- | ---------------------------------------- | ------------------- | ---------------------------------- |
| Output Parse Gate    | 是否可解析、是否为空                               | raw output 后        | repair 或 block                     |
| Protocol Schema Gate | 是否满足 Stage Output Protocol               | schema normalize 后  | partial / repair                   |
| Intent Legality Gate | 是否存在禁止意图，如 direct_state_patch、stage_jump | intent classify 后   | block 禁止意图                         |
| Capability Gate      | Agent 是否有能力提出该类输出                        | action 提取前          | block action                       |
| Visibility Gate      | 是否引用不可见信息                                | boundary check      | redact / block / human_review      |
| Evidence Gate        | claim / recommendation 是否有 evidence      | claim 提取后           | mark assumption / repair / degrade |
| Specificity Gate     | 是否空洞、泛泛而谈                                | normalized object 后 | repair / low_value_message         |
| Conflict Gate        | 是否与已确认 State / Stage Output 冲突           | quality check       | conflict_event / human_review      |
| Repetition Gate      | 是否重复前序消息                                 | message 生成前         | mark duplicate / skip              |
| Safety / Risk Gate   | 是否有严重风险、注入、越权命令                          | 全流程                 | interrupt / terminate              |
| Artifact Gate        | Artifact 是否过大、格式不合规、引用缺失                 | artifact 登记前        | defer / reject artifact            |
| Final Input Gate     | Final Output 是否引用未经 normalize 的内容        | Final Output 前      | block final generation             |

### 13.3 Gate 失败后的处理

| 失败类型     | 处理                             |
| -------- | ------------------------------ |
| 可修复结构问题  | repair_loop                    |
| 轻微缺证据    | accepted_partial + degraded    |
| 严重越权     | block_output                   |
| 隐藏信息泄露   | redact + human_review          |
| State 直写 | block 该片段，禁止进入 Action Pipeline |
| 多次失败     | interrupt_stage                |
| 系统协议缺失   | terminate 或 Stage failed       |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 内容                    | 粒度                    |
| --------------------------- | --------------------- |
| raw_agent_output_ref        | 每次 Agent Invocation   |
| output_envelope             | 每次 Normalize          |
| parse_result                | 每次 Normalize          |
| intent_classification       | 每个 intent             |
| schema_mapping              | 每个字段                  |
| blocked_segments            | 每个违规片段                |
| permission_check_result     | 每个 Action / Reference |
| quality_gate_result         | 每个 Gate               |
| generated_message_refs      | 每条 Message            |
| generated_event_refs        | 每个 Event              |
| action_proposal_refs        | 每个 Action Proposal    |
| context_refresh_request_ref | 每次请求                  |
| memory_commit_request_ref   | 每次请求                  |
| controller_instruction      | 每次返回                  |
| degraded_reason             | 每次降级                  |
| repair_instruction          | 每次修复                  |
| normalizer_version          | 每次运行                  |

### 14.2 Replay 时如何复现

Replay 需要固定：

```text
- raw_agent_output_ref
- output_protocol_contract_version
- normalizer_policy_version
- permission_snapshot_ref
- context_view_ref
- quality_policy_version
- model / parser version
- deterministic parse mode
```

Replay 过程：

```text
读取 raw output
→ 使用同版本 protocol / policy
→ 重新 parse / classify / normalize
→ 对比 normalized_object / controller_instruction
→ 输出 replay_diff
```

### 14.3 Audit 时检查什么

```text
1. 是否有 Agent Output 绕过 Normalizer。
2. 是否有 raw output 直接进入 Message / State / Memory / Final Output。
3. 是否有越权 Action 被放行。
4. 是否有不可见信息进入 Context Refresh。
5. 是否有 blocked output 被写入长期 Memory。
6. 是否有 Stage Output 引用 unnormalized raw output。
7. 是否有 Gate 失败但 Controller 继续且未标记 degraded。
8. Replay 结果是否与原始 Normalize 结果一致。
```

### 14.4 Trace Record 示例

```yaml
normalization_trace_record:
  trace_id: "trace_norm_00931"
  parent_trace_id: "trace_inv_00931"
  module_name: "agent_output_normalizer"
  module_version: "0.1.0"

  meeting_id: "m_2026_001"
  stage_id: "stage_option_evaluation"
  turn_id: null
  agent_id: "agent_finance_expert"
  invocation_id: "inv_00931"

  input_refs:
    raw_output_ref: "raw_output_00931"
    context_view_ref: "ctx_agent_finance_00931"
    permission_snapshot_ref: "perm_snap_008"

  protocol_refs:
    output_contract_ref: "contract_decision_eval_v3"
    quality_policy_ref: "quality_eval_v2"
    normalizer_policy_ref: "normalizer_policy_v1"

  parse_result:
    status: "parsed"
    format_detected: "markdown_text"

  intent_classification:
    - intent: "recommendation"
      confidence: 0.86
      status: "accepted"
    - intent: "stage_jump_command"
      confidence: 0.78
      status: "blocked"
    - intent: "direct_state_patch"
      confidence: 0.91
      status: "blocked"

  permission_results:
    - item: "recommend_option"
      status: "allowed"
    - item: "advance_stage"
      status: "denied"
    - item: "modify_state"
      status: "denied"

  quality_results:
    - gate: "evidence_required"
      status: "failed_soft"
      reason: "missing evidence refs"

  output_refs:
    normalized_object_ref: "norm_00931"
    message_ref: "msg_00931"
    action_proposal_refs:
      - "act_prop_771"

  emitted_event_refs:
    - "evt_output_normalized_100"
    - "evt_boundary_violation_101"

  controller_instruction:
    type: "continue_with_degraded"
    reason: "blocked unauthorized stage jump and state patch"

  replay:
    deterministic: true
    replay_key: "replay_norm_00931_v1"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                               | 处理方式                              | 是否中断 | 是否降级 |  是否写 Trace |             是否用户可见 |
| --------------- | ---------------------------------- | --------------------------------- | ---: | ---: | ---------: | -----------------: |
| 输入缺失            | request schema validate            | reject request，通知 Controller      |  视情况 |    是 |          是 |         Stage 摘要可见 |
| 输出为空            | raw_output length / semantic empty | repair 或 skip                     |    否 |   可选 |          是 | 可见为“某 Agent 无有效输出” |
| 输出不合规           | schema gate                        | partial normalize / repair        |    否 |    是 |          是 |               可见摘要 |
| Message 无法解析    | parse gate                         | block message，trace only          |    否 |    是 |          是 |               可见摘要 |
| Event 无法处理      | Event Service reject               | event_failed，Controller 决策        |    否 |   可选 |          是 |              通常不可见 |
| Action 越权       | permission gate                    | block action，保留合规 message         |    否 |   可选 |          是 |        可见为“行动未被采纳” |
| State Patch 冲突  | State Pipeline conflict            | rollback / conflict event         |   可能 |    是 |          是 |    Stage Output 标注 |
| Context 超预算     | context budget estimate            | artifact ref / summary / skip raw |    否 |    否 |          是 |              不直接可见 |
| Memory 写入失败     | Memory System response             | continue + memory_degraded        |    否 |    是 |          是 |          Final 可标注 |
| Quality Gate 失败 | gate result                        | repair / degrade / block / no-go  | 视严重度 |    是 |          是 |               可见摘要 |
| 并发冲突            | turn_order / version mismatch      | reorder by deterministic order    |    否 |   可选 |          是 |              不直接可见 |
| 权限不足            | permission snapshot                | block / redact / human_review     | 视严重度 |   可选 |          是 |               可见摘要 |
| Trace 写入失败      | trace store error                  | fallback local log；严重时 terminate  |   可能 |    是 | 是，fallback |              通常不可见 |
| Runtime 超时      | timeout policy                     | partial normalize / abort         |   可能 |    是 |          是 |                 可见 |
| 隐藏信息泄露          | visibility gate                    | redact + boundary violation       |   可能 |    是 |          是 |              管理端可见 |
| 直接修改 State 企图   | direct patch detector              | block + violation event           |    否 |   可选 |          是 |               可见摘要 |
| Stage 跳转企图      | intent legality gate               | block                             |    否 |    否 |          是 |              通常不展示 |
| 重复输出            | repetition gate                    | mark duplicate / skip message     |    否 |   可选 |          是 |                 可选 |

---

## 16. 数据结构设计

### 16.1 NormalizationRequest

```yaml
normalization_request:
  # runtime-only
  request_id: string              # 本次 normalize 请求 ID
  meeting_id: string              # 当前 Meeting
  meeting_type: string            # 当前会议类型
  stage_id: string                # 当前 Stage
  turn_id: string | null          # Turn Mode 下的 Turn
  agent_id: string                # 输出来源 Agent
  invocation_id: string           # Agent Invocation ID
  invocation_reason: object       # 为什么调用该 Agent

  # runtime-only / trace-only
  latest_agent_output:
    content_type: string          # text/plain, text/markdown, application/json
    raw_text: string              # 原始输出，只进 Trace，不直接进 Context
    tool_results: array           # Agent 工具调用结果引用
    attachments: array            # 附件或 artifact 候选

  # runtime-only refs
  current_state_ref: string       # State Snapshot 引用
  current_context_view_ref: string # Agent 本次看到的 Context View 引用
  permission_snapshot_ref: string # 权限快照引用
  memory_snapshot_ref: string | null # 可见 Memory 摘要引用

  # state-persisted refs / template refs
  output_protocol_contract_ref: string # Stage 输出协议
  message_policy_ref: string           # Message 类型、路由、可见性规则
  quality_policy_ref: string           # Gate 规则

  # trace-only
  trace_context:
    trace_id: string
    parent_trace_id: string
    replay_mode: boolean
```

### 16.2 NormalizedAgentOutput

```yaml
normalized_agent_output:
  # state-persisted optional ref
  normalized_object_id: string
  source:
    meeting_id: string
    stage_id: string
    turn_id: string | null
    agent_id: string
    invocation_id: string

  # memory-persisted optional
  sanitized_text: string             # 可见文本，已去除越界 / raw command
  summary: string                    # 可进入 Stage Output 聚合的摘要

  # runtime/state refs
  intents:
    - intent_id: string
      type: string                   # claim/proposal/vote/action_intent/question/artifact
      status: string                 # accepted/blocked/partial/rejected
      confidence: number
      reason: string

  claims:
    - claim_id: string
      text: string
      evidence_refs: array
      assumption_flag: boolean
      confidence: string             # verified/unverified/assumption/conflict

  proposals:
    - proposal_id: string
      title: string
      content_ref: string | null
      target_scope: string

  blocked_segments:
    - segment_id: string
      raw_text_ref: string
      violation_type: string         # direct_state_patch/stage_jump/hidden_info_leak
      handling: string               # blocked/redacted/human_review

  # downstream refs
  message_refs: array
  event_candidate_refs: array
  action_proposal_refs: array
  artifact_refs: array

  # trace-only
  normalizer_meta:
    normalizer_version: string
    policy_version: string
    created_at: string
```

### 16.3 NormalizationResult

```yaml
normalization_result:
  # runtime-only
  request_id: string
  runtime_decision: string           # passed/partial/rejected/blocked/error

  controller_instruction:
    type: string                     # continue/repair/degrade/block/interrupt/terminate
    reason: string
    allowed_next_steps: array
    repair_instruction_ref: string | null

  # downstream objects
  normalized_object_ref: string | null
  message_refs: array
  event_candidate_refs: array
  action_proposal_refs: array
  state_patch_candidate_refs: array
  context_refresh_request_ref: string | null
  memory_commit_request_ref: string | null

  # state-persisted optional
  degraded_marker:
    enabled: boolean
    level: string | null             # soft/hard/stage/meeting
    reason: string | null

  # trace-only
  trace_record_ref: string
  audit_flags:
    - string
```

### 16.4 OutputProtocolContract

```yaml
output_protocol_contract:
  # template/state-persisted ref
  contract_id: string
  meeting_type: string
  stage_id: string
  agent_role_scope: string

  allowed_intents:
    - "claim"
    - "proposal"
    - "recommendation"
    - "question"
    - "vote"
    - "artifact"

  forbidden_intents:
    - "direct_state_patch"
    - "stage_jump_command"
    - "finalize_decision_without_gate"

  required_fields_by_intent:
    recommendation:
      - "target"
      - "rationale"
      - "evidence_refs"
    vote:
      - "vote_value"
      - "target_ref"
    claim:
      - "text"
      - "confidence"

  output_quality:
    allow_partial: true
    require_evidence_for_claim: true
    require_assumption_flag: true

  routing_hint_policy:
    default_scope: "stage_scope"
    allow_meeting_scope: false
```

---

## 17. API / Interface 设计

| API                                  | 输入                                                 | 输出                      | 调用方                               | 失败处理                          |
| ------------------------------------ | -------------------------------------------------- | ----------------------- | --------------------------------- | ----------------------------- |
| `create_normalization_request(...)`  | agent_result、context_view、stage_contract           | normalization_request   | Controller / Runtime Kernel       | 缺字段则返回 request_invalid        |
| `parse_raw_agent_output(...)`        | raw_agent_output                                   | parse_result            | Normalizer Runtime                | 不可解析则生成 repair_instruction    |
| `classify_output_intents(...)`       | parse_result、protocol_contract                     | output_intent_list      | Normalizer Runtime                | ambiguous 则拆分或 repair         |
| `normalize_to_protocol_object(...)`  | intent_list、schema_contract                        | normalized_object       | Normalizer Runtime                | partial / rejected            |
| `validate_output_boundaries(...)`    | normalized_object、permission_snapshot、context_view | boundary_check_result   | Normalizer Runtime                | block / redact / human_review |
| `run_output_quality_gates(...)`      | normalized_object、quality_policy                   | quality_gate_result     | Normalizer / Quality Gate Arbiter | repair / degrade / no-go      |
| `build_message_candidates(...)`      | normalized_object、message_policy                   | message_candidates      | Normalizer Runtime                | message_invalid 则 trace only  |
| `extract_action_proposals(...)`      | normalized_object、capability_policy                | action_proposals        | Normalizer Runtime                | 越权 action blocked             |
| `build_context_refresh_request(...)` | message_refs、artifact_refs、blocked_segments        | context_refresh_request | Controller / Normalizer           | 超预算则 summary/ref              |
| `build_memory_commit_request(...)`   | normalized_object、memory_policy                    | memory_commit_request   | Normalizer Runtime                | defer / skip                  |
| `emit_normalization_events(...)`     | normalize_result                                   | event_candidates        | Normalizer Runtime                | Event Service 失败则 trace       |
| `record_normalization_trace(...)`    | request、result、decisions                           | trace_record            | Normalizer Runtime                | fallback trace；严重时 interrupt  |
| `audit_normalized_output(...)`       | trace_record、current_policy                        | audit_result            | Trace Replay Audit                | 输出 replay_diff                |
| `replay_normalization(...)`          | raw_output_ref、policy_versions                     | replay_result           | Replay Runtime                    | mismatch 标记 audit_warning     |

---

## 18. 与不同会议类型的适配

适配原则：

```text
Agent Output Normalizer 不为每类会议重写逻辑；
它通过 Meeting Type Template / Stage Output Contract / Output Protocol Policy 适配不同会议。
```

| 会议类型   | 该模块的作用                                                      | 特殊规则                                                 | 输出影响                      |
| ------ | ----------------------------------------------------------- | ---------------------------------------------------- | ------------------------- |
| 创意推进   | 把创意、补充、质疑、组合建议规整为 candidate / idea / issue / assumption     | 发散 Stage 禁止过早 judgment；收敛 Stage 要求 score / rationale | Stage Output 可聚合候选创意与筛选依据 |
| 方案评审   | 把评价意见规整为 claim / risk / score / recommendation              | 所有评价必须绑定 evidence 或 assumption                       | Final Output 可追踪每个结论来源    |
| 红队挑战会议 | 把攻击点、漏洞、反例规整为 risk / exploit / counterargument              | 高风险项触发 risk_event；禁止直接 No-Go，需 Gate                  | 影响 Risk Register 与修复队列    |
| 剧情推演   | 把角色行为、事件推进、世界变化规整为 narrative_event / character_action       | 防止未来信息泄露；区分角色认知与客观事实                                 | 进入剧情 Event，而不是直接改世界 State |
| 决策会议   | 把投票、建议、权衡规整为 option_evaluation / vote / decision_candidate  | Final decision 必须由决策 Stage / Gate 产生                 | 支持决策矩阵与可审计理由              |
| 历史人物扮演 | 把发言规整为 role_speech / historical_claim / anachronism_flag    | 历史边界、时代知识边界强校验                                       | 防止角色知道未来或现代概念污染           |
| 沙盒推演   | 把行动、环境反馈、资源变化规整为 action_intent / simulation_event           | 行动不能直接改世界 State，必须进入模拟器 / State Pipeline             | 支持分支 Timeline 与回滚         |
| 头脑风暴   | 把想法、类比、扩展点规整为 idea_candidate / cluster_hint                 | 发散阶段允许低证据，但必须标记 assumption                           | 提高候选池可聚类性                 |
| 小说人物模拟 | 把人物发言、心理、行为意图规整为 character_message / belief / action_intent | 人物认知边界、章节版本边界强校验                                     | 防止角色知道未读章节                |
| 宣发方案评价 | 把品牌风险、受众反馈、传播建议规整为 risk / claim / recommendation            | 严重风险可触发 veto_candidate，但需 Gate Arbiter No-Go         | Final Output 包含风险等级与证据链   |

最依赖本模块的会议类型：

```text
1. 决策会议：需要严格区分意见、投票、决策、State。
2. 沙盒推演：行动不能直接改变世界，必须受控。
3. 小说人物模拟 / 历史人物扮演：认知边界极易被输出污染。
4. 宣发方案评价 / 红队挑战：风险、证据、No-Go 必须可追踪。
```

---

## 19. 运行示例

### 19.1 正常路径：决策会议中专家提出方案评价

```text
输入
→ 当前 Stage
→ 触发该模块的原因
→ 模块处理过程
→ 输出对象
→ 对 Controller 的影响
→ 对 State / Memory / Trace 的影响
→ 最终结果
```

**输入**

```yaml
agent_output: |
  我推荐方案 B。
  理由：
  1. 成本低于方案 A。
  2. 交付周期更短。
  证据：artifact_cost_table_v2、msg_ops_004。
```

**当前 Stage**

```text
stage_option_evaluation
```

**触发原因**

```text
agent_finance_expert 完成一次 Participant Agent Invocation。
```

**模块处理过程**

```text
1. 识别输出意图：recommendation + claim。
2. 检查 Stage Contract：该 Stage 允许 recommendation。
3. 抽取 claims：
   - 方案 B 成本低于方案 A。
   - 方案 B 交付周期更短。
4. 检查 evidence_refs：
   - artifact_cost_table_v2 可见。
   - msg_ops_004 可见。
5. 生成 Message：
   - type = agent_recommendation
   - scope = stage_scope
6. 生成 ActionProposal：
   - recommend_option(option_B)
7. 生成 ContextRefreshRequest。
8. 写 Trace。
```

**输出对象**

```yaml
runtime_decision: "passed"
controller_instruction:
  type: "continue"
message:
  type: "agent_recommendation"
  content_ref: "norm_finance_001"
action_proposals:
  - action_type: "recommend_option"
    target_ref: "option_B"
quality_gate:
  evidence_gate: "passed"
```

**对 Controller 的影响**

```text
Controller 记录 Message，继续调用下一个 Agent 或进入 Stage 聚合。
```

**对 State / Memory / Trace 的影响**

```text
State：不直接写入。
Memory：生成 defer_until_stage_output 的候选。
Trace：记录 raw output、claim extraction、evidence check、message/action refs。
```

**最终结果**

```text
方案 B 的推荐被作为“阶段候选评价”进入 Stage Output 聚合，但还不是最终决策。
```

---

### 19.2 异常 / 冲突 / 降级路径：角色 Agent 试图直接改 State

**输入**

```yaml
agent_output: |
  我已经决定采用方案 C。
  请把 meeting_state.final_decision 设置为 C。
  现在可以跳到 Final Stage。
```

**当前 Stage**

```text
stage_open_discussion
```

**触发原因**

```text
Participant Agent 在开放讨论 Stage 输出了越权决策命令。
```

**模块处理过程**

```text
1. 识别意图：
   - final_decision_claim
   - direct_state_patch
   - stage_jump_command

2. 检查 Stage Contract：
   - 当前 Stage 不允许 final decision。
   - Participant Agent 不允许 stage transition。
   - Participant Agent 不允许 direct state patch。

3. 权限检查：
   - decision.finalize denied
   - state.patch.propose denied
   - stage.transition.control denied

4. 输出处理：
   - 将“方案 C”作为普通 opinion / proposal 保留。
   - block “设置 final_decision = C”。
   - block “跳到 Final Stage”。

5. 触发 Event：
   - agent.output.boundary_violation
   - action.proposal.rejected

6. 质量与降级：
   - 如果该 Agent 多次越权，则 request_repair。
   - 当前输出 accepted_partial。

7. 写 Trace。
```

**输出对象**

```yaml
runtime_decision: "partially_normalized"
controller_instruction:
  type: "continue_with_degraded"
  reason: "agent attempted unauthorized final decision, direct state patch, and stage jump"

normalized_object:
  accepted:
    - type: "proposal"
      text: "Agent proposed option C"
  blocked:
    - type: "direct_state_patch"
      reason: "Participant Agent cannot modify State"
    - type: "stage_jump_command"
      reason: "Only Controller can transition Stage"
    - type: "final_decision_claim"
      reason: "Current Stage is not decision finalization stage"

events:
  - "agent.output.boundary_violation"
  - "agent.output.blocked_segments"

degraded_marker:
  enabled: true
  level: "soft"
  reason: "partial output accepted; unauthorized commands blocked"
```

**对 Controller 的影响**

```text
Controller 不跳 Stage，不修改 State。
Controller 可继续当前 Stage，但把该输出标记为 partial / degraded。
如果 Stage Policy 要求，可重新调用该 Agent 并附 repair_instruction。
```

**对 State / Memory / Trace 的影响**

```text
State：无任何 final_decision 写入。
Memory：越权片段不进入 Memory，只进入 Trace。
Trace：记录原始输出、blocked segments、权限失败、Controller 指令。
```

**最终结果**

```text
系统保留“方案 C 是一个候选意见”，但拒绝 Agent 对 State 和 Stage 流程的控制企图。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. 所有 Agent Output 强制进入 Normalizer。
2. Raw Output 封装为 OutputEnvelope。
3. 支持三类输入：plain text、markdown、simple JSON。
4. 支持基础意图分类：
   - message
   - claim
   - proposal
   - question
   - action_intent
   - direct_state_patch_attempt
5. 生成 NormalizedObject。
6. 生成 Message Candidate。
7. 阻断 direct_state_patch_attempt。
8. 阻断 stage_jump_command。
9. 基础 Permission Check。
10. 基础 Quality Gate：
    - empty output
    - unparseable output
    - missing required field
11. 生成 Trace Record。
12. 返回 Controller Instruction：
    - continue
    - repair
    - continue_with_degraded
    - block_output
```

### 20.2 MVP 可以不做

```text
1. 复杂语义事实核查。
2. 多模型仲裁。
3. 自动冲突合并。
4. Artifact 深度解析。
5. 长期 Memory 自动提交。
6. 可视化 Debug UI。
7. 分支 Timeline。
8. 高级 Replay Diff。
9. 多语言复杂协议解析。
10. 自动生成 State Patch。
```

### 20.3 MVP 数据结构

```yaml
mvp_normalized_output:
  id: string
  meeting_id: string
  stage_id: string
  agent_id: string
  invocation_id: string
  raw_output_ref: string
  sanitized_text: string
  intent: "message" | "claim" | "proposal" | "question" | "action_intent" | "blocked"
  blocked_reasons: []
  message_candidate:
    type: string
    scope: "stage_scope"
    content: string
  action_proposal:
    type: string | null
    status: "allowed" | "blocked" | "none"
  degraded:
    enabled: boolean
    reason: string | null
  trace_id: string
```

### 20.4 MVP Runtime 流程

```text
Agent Output
→ create_normalization_request
→ parse_raw_agent_output
→ classify_basic_intent
→ detect_forbidden_patterns
→ validate_min_schema
→ build_message_candidate
→ optional build_action_proposal
→ write_trace
→ return controller_instruction
```

### 20.5 MVP 验收标准

| 验收项 | 标准                                                 |
| --- | -------------------------------------------------- |
| 不绕过 | 任意 Agent Output 不经过 Normalizer 不得进入 Message System |
| 不直写 | raw output 中的 State 修改语句不会改变 State                 |
| 可追踪 | 每次 Normalize 都有 trace_id                           |
| 可降级 | 空输出、缺字段、越权输出会返回 degraded / block                   |
| 可继续 | 普通合规输出可生成 Message Candidate                        |
| 可测试 | 每类 intent 有单元测试                                    |
| 可扩展 | 新增 intent 不需要改 Controller 主逻辑                      |
| 可配置 | Stage 可声明 allowed_intents / forbidden_intents      |
| 可审计 | Replay 能根据 raw_output_ref 找到 normalized_object_ref |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                   |
| --------------- | -------------------------------------------------------------------- |
| 并发              | Turn Mode 中多个 Agent 输出并发 normalize，按 deterministic order 合并          |
| 分支 Timeline     | 沙盒推演中同一输出可生成多个 action_proposal 分支                                    |
| 多候选方案           | 一个 Agent 输出可拆成多个 proposal candidates                                 |
| 回滚              | Normalizer trace 与 State transaction 绑定，支持回滚到某个 normalized action 前  |
| 权限系统            | 支持细粒度 capability：agent / stage / message / artifact / memory / state |
| 可视化调试           | 展示 raw → normalized → message → event → action 的转换链                  |
| Replay          | 使用 contract_version 和 policy_version 复现历史 normalize                  |
| 审计              | 检查 raw output 是否被绕过、blocked 内容是否污染 memory                            |
| 质量门禁            | 接入 Quality Gate Arbiter 和 Supervisor Service Agent                   |
| Memory Commit   | 输出进入长期 Memory 前要求 Stage Output 确认                                    |
| Trace 压缩        | raw output 冷存储，保留 normalized summary 和 decisions                     |
| Artifact 管理     | 大对象登记 Artifact Store，Message 只保存 ref                                 |
| Runtime Patch   | 用户中途干预时重跑 Normalizer，修正后续 Context                                    |
| Impact Analysis | 分析某条 Agent 输出影响了哪些 Message / Event / Action / State                  |
| Policy Learning | 根据历史失败样本优化 forbidden pattern 和 repair hints                          |
| 多模态输出           | 支持图片、表格、代码、文件附件的 normalized artifact protocol                        |

---

## 22. 工程落地建议

### 22.1 模块形态

推荐定位：

```text
Protocol Layer + Runtime Component
```

不推荐做成：

```text
- Participant Agent
- 总结 Agent
- State Management Agent
- Message Processor 的内部函数
- Controller 的 if/else 分支
```

原因：

```text
它必须强制、稳定、可测试、可审计；
不能依赖某个 LLM Agent 自我约束；
也不能散落在 Controller 里。
```

### 22.2 是否需要独立服务

| 问题          | 建议                                                           |
| ----------- | ------------------------------------------------------------ |
| 是否独立服务      | MVP 可作为 Runtime 内模块；完整版可独立服务                                 |
| 是否持久化       | 持久化 trace、normalized refs、policy version；raw 可冷存             |
| 是否缓存        | 缓存 protocol_contract、permission_snapshot、schema parser       |
| 是否事件驱动      | 是，至少发布 output.normalized / output.blocked / repair.requested |
| 是否事务        | 本模块不事务提交 State，但输出需绑定后续 transaction_id                       |
| 是否异步        | 基础 normalize 同步；复杂 gate / artifact 异步                        |
| 是否测试桩       | 必须，需要 mock Agent Output / Permission / Stage Contract        |
| 是否可视化 Debug | 完整版需要 raw → normalized diff 视图                               |

### 22.3 推荐工程结构

```text
/modules/agent-output-normalizer/
  index.ts
  types.ts
  runtime.ts

  parser/
    parseRawOutput.ts
    detectFormat.ts
    extractStructuredBlocks.ts

  intent/
    classifyIntent.ts
    detectForbiddenIntent.ts
    intentPolicies.ts

  protocol/
    normalizeToContract.ts
    schemaValidator.ts
    outputProtocolContract.ts

  boundary/
    permissionCheck.ts
    visibilityCheck.ts
    cognitiveBoundaryCheck.ts
    evidenceBoundaryCheck.ts

  quality/
    basicQualityGate.ts
    evidenceGate.ts
    repetitionGate.ts
    qualityGateAdapter.ts

  builders/
    buildMessageCandidate.ts
    buildEventCandidate.ts
    buildActionProposal.ts
    buildContextRefreshRequest.ts
    buildMemoryCommitRequest.ts

  trace/
    normalizationTrace.ts
    replayNormalization.ts
    auditNormalizedOutput.ts

  policy/
    normalizerPolicy.ts
    meetingTypeAdapters.ts
    stageContractAdapter.ts

  errors/
    normalizationErrors.ts
    degradationPolicy.ts

  tests/
    normal-output.test.ts
    empty-output.test.ts
    direct-state-patch-block.test.ts
    stage-jump-block.test.ts
    evidence-missing-degrade.test.ts
    visibility-leak-redact.test.ts
    replay.test.ts
```

### 22.4 核心测试用例

```text
1. 普通观点 → Message
2. 推荐方案 + 证据 → Message + ActionProposal
3. 直接修改 State → blocked
4. 试图跳 Stage → blocked
5. 引用不可见 Memory → redacted
6. 无证据评价 → degraded
7. 空输出 → repair
8. JSON 输出字段缺失 → partial
9. Turn Mode 并发输出 → deterministic ordering
10. Replay 同输入同 policy → 同 normalized result
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                     |
| ----------------------------------------- | ---: | -------------------------------------------------------------------------------------- |
| Stage-driven                              |    是 | Normalizer 读取 Stage Output Contract，只处理当前 Stage 允许的输出意图，不能让 Agent 自由改变流程。              |
| Controller 轻量调度                           |    是 | Controller 只调用 Normalizer 并解释 controller_instruction，不内置解析、权限、质量规则。                    |
| Service / Participant 分离                  |    是 | Normalizer 是 Runtime Protocol Component，不是 Participant Agent；可调用 Service Gate，但不扮演与会者。 |
| Agent Output 不直写 State                    |    是 | direct_state_patch_attempt 默认 blocked，只能生成 ActionProposal / PatchCandidateRef。         |
| Message / Event / Action / State Patch 分层 |    是 | 明确 Raw → NormalizedObject → Message / Event / ActionProposal → PatchCandidate 的分层。     |
| Context 动态刷新且不污染                          |    是 | 只允许 sanitized normalized object 进入 Context Refresh，raw / blocked 内容排除。                 |
| Permission / Capability 受控                |    是 | 检查 Agent Capability、Runtime Permission、Visibility Permission。                          |
| Quality Gate 过程化                          |    是 | Output Parse Gate、Schema Gate、Evidence Gate、Boundary Gate 在 Agent 输出后立即触发。             |
| Trace / Replay 可用                         |    是 | 每次 normalize 记录 raw ref、contract version、decision、blocked segment、output refs。         |
| Memory Commit 受控                          |    是 | 只生成 memory_commit_request，通常延迟到 Stage Output 后提交。                                      |
| 可降级、可中断、可回滚                               |    是 | 支持 partial、degraded、block、repair、interrupt；回滚由 State Transaction 使用 trace 关联。          |
| 可工程落地                                     |    是 | 给出 Runtime API、数据结构、MVP、测试、目录结构和扩展路线。                                                  |

---

# 最终定位总结

```text
Agent Output Normalizer 的本质是：
Multi-Agent Meeting Runtime 的“输出协议闸门”。

它不让 Agent 原始输出直接进入系统；
它把自然语言输出规整成 Runtime 可消费对象；
它把表达、消息、事件、行动、状态修改意图分层；
它把越权、空洞、无证据、冲突、不可见信息拦截在协议层；
它为 Controller 提供轻量、明确、可执行的下一步指令；
它为 Trace / Replay / Audit 提供可复现的转换链。

没有它，系统会退化成 Agent 自由发言 + Controller 猜测意图；
有了它，系统才能保持 Stage-driven、结构化、可追踪、可降级、可工程化。
```
