我参考了你已有核心原则中的 Stage-driven Runtime、Controller 轻量调度、Service / Participant 分离、Agent Output 协议链路、State Patch 受控提交、Context 防污染、过程化 Quality Gate 等约束来组织本章。

# 390_Runtime Patch 与 Impact Analysis 设计 模块设计文档

## 1. 模块一句话定义

**Runtime Patch 与 Impact Analysis 模块是 Multi-Agent Meeting Runtime 中负责接收、校验、分析、编译和提交“运行时变更请求”的系统级 Runtime Component，它确保任何对 Stage、Turn、Agent 调用计划、Message / Event / Action 流、Context View、State Patch、Memory Commit、Quality Gate 或 Output Contract 的修改，都必须先经过影响分析、权限校验、冲突检测、事务保护和 Trace 记录，而不能由 Agent 输出或 Controller 临时逻辑直接改动运行时。**

更简化地说：

```text
Runtime Patch 与 Impact Analysis =
运行时变更入口
+ 影响范围分析器
+ 变更风险评估器
+ Patch 编译器
+ Controller 指令生成器
+ Transaction / Rollback 协作者
+ Trace / Replay 审计点
```

该模块不是普通 Agent，也不是 State Management Agent，而是 Runtime Kernel 与 Controller 之间的**受控变更协议层**。

---

## 2. 为什么需要这个模块

### 2.1 没有该模块会出现什么问题

| 问题类型                          | 没有 Runtime Patch / Impact Analysis 时的表现                                               |
| ----------------------------- | ------------------------------------------------------------------------------------- |
| 流程控制问题                        | Stage 执行中如果需要插入 Repair Stage、跳转、暂停、重排 Turn，只能由 Controller 硬编码处理，流程会越来越不可维护。           |
| Agent 输出不可控问题                 | Agent 可能通过自然语言提出“我们应该直接进入最终结论”“请更新全局状态”等建议，如果没有 Patch 入口与影响分析，系统容易被 Agent 输出牵引。       |
| State 污染问题                    | 运行中修改 State、Context、Memory、Output Contract 时，如果不做影响分析，会把错误信息、越权信息、未验证结论写入状态。          |
| Message / Event / Action 混乱问题 | 系统无法区分“Agent 建议调整流程”“Event 触发了中断”“Action 申请重排 Stage”“State Patch 修改状态”之间的边界。          |
| Context 污染问题                  | 当某个 Patch 想把新资料、新结论、新证据注入 Context View 时，可能绕过 Context Budget、Visibility Rule、认知边界。    |
| Trace / Replay 不可用问题          | 运行时发生了 Stage 插入、Gate 调整、Context 刷新、State 回滚，但没有统一 Patch 记录，Replay 时无法复现。              |
| 质量门禁缺失问题                      | Quality Gate 失败后的 repair / degrade / rollback / human review 没有统一变更路径，容易变成临时 if-else。 |
| 工程扩展困难问题                      | 新会议类型需要不同运行时变更，例如红队临时插入攻击面分析、决策会临时增加权重校验，如果没有 Patch 机制，只能修改 Controller。               |

### 2.2 它解决的核心矛盾

| 核心矛盾                   | 模块解决方式                                                                          |
| ---------------------- | ------------------------------------------------------------------------------- |
| 自然语言输出 vs 结构化 Runtime  | Agent 只能提出 Patch Intent 或 Action Proposal，不能直接改变 Runtime。                       |
| Agent 自主性 vs 系统可控性     | 允许 Agent 建议变更，但必须经 Patch Validation、Impact Analysis、Permission、Quality Gate。    |
| 流程灵活性 vs 状态一致性         | Runtime 可以动态插入、暂停、跳转、降级，但所有变更都有事务、回滚和 Trace。                                    |
| 上下文充分性 vs 认知隔离         | Context Patch 必须经过 Visibility、Permission、Budget 和 Boundary 检查。                  |
| 并发执行 vs 事务安全           | 多个 Turn / Agent 输出产生 Patch 时，通过 Patch Queue、Conflict Check、Transaction Lock 控制。 |
| 质量判断 vs Controller 轻量化 | Controller 不判断 Patch 是否安全，只调用该模块获取 `controller_instruction`。                    |
| 快速修复 vs 可审计性           | Repair Loop 可以动态生成 Runtime Patch，但每次 Patch 都可回放、可解释、可审计。                        |
| 局部优化 vs 全局影响           | Patch 不能只看当前 Message，必须分析对 Stage、Turn、State、Memory、Output、后续 Agent 的影响。         |

---

## 3. 模块在系统中的位置

### 3.1 所属层级

| 层级                        |   是否属于 | 说明                                                                              |
| ------------------------- | -----: | ------------------------------------------------------------------------------- |
| Runtime Kernel 层          | 是，核心位置 | 它处理运行时结构变更，是 Runtime Kernel 的 Patch 控制面。                                        |
| Controller 层              |    协作层 | Controller 调用它，但不内置其判断逻辑。                                                       |
| Protocol 层                |      是 | 它定义 Runtime Patch、Impact Report、Patch Decision、Controller Instruction 等协议对象。    |
| Message / Event 层         |      是 | 它读取 Message / Event，也可能发布 patch.requested、patch.applied、patch.rejected 等 Event。 |
| Agent Invocation 层        |      是 | 它可以影响 Agent 调用顺序、是否暂停、是否重新生成 Context View。                                      |
| State Management 层        |    强协作 | 它生成 State Patch Proposal，但不直接 Commit。                                           |
| Context Management 层      |    强协作 | 它可生成 Context Refresh Request 或 Context Patch Proposal。                          |
| Memory 层                  |     协作 | 它可生成 Memory Commit Request，也可阻断不安全记忆写入。                                         |
| Quality Gate 层            |    强协作 | 它请求 Gate，也根据 Gate 结果决定 allow / repair / degrade / rollback。                     |
| Trace / Audit 层           |    强协作 | 所有 Patch、影响分析、决策、失败、回滚必须写 Trace。                                                |
| Permission / Capability 层 |    强协作 | Patch 是否可执行必须做权限检查。                                                             |
| Artifact / Object Store 层 |     协作 | Patch 可能影响 Artifact 引用、输出对象版本、Object Registry 指针。                               |

### 3.2 与核心对象关系

| 对象                               | 关系                                                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Meeting Controller               | Controller 是调用方和执行方；本模块返回 `controller_instruction`，例如 continue、pause、insert_stage、rollback、degrade、terminate。 |
| Runtime Kernel                   | 本模块属于 Kernel 控制面，负责运行时变更的统一入口。                                                                                |
| Stage Runtime                    | 读取 Stage 状态，判断 Patch 是否影响 Stage start / running / completion / transition。                                    |
| Turn Runtime                     | 在 Turn Mode 中分析 Patch 对轮次、发言顺序、停止条件、收敛策略的影响。                                                                  |
| Agent Invocation Gateway         | 可要求重建 Context View、重排 Agent 调用、阻断某 Agent 调用、降低调用权限。                                                           |
| Agent Output Normalizer          | 不替代 Normalizer；读取 Normalizer 产物，判断是否产生 Runtime Patch Intent。                                                  |
| Message System                   | 读取 Message，不直接篡改 Message；可生成系统 Message 通知 Controller 或 Service Agent。                                         |
| Event Service                    | 订阅 patch.requested、gate.failed、state_conflict.detected；发布 patch.applied、patch.rejected 等事件。                   |
| Action Pipeline                  | 读取 Action Proposal；判断是否需要转成 Runtime Patch 或 State Patch Proposal。                                             |
| State Management Agent           | 本模块只生成 State Patch Proposal；实际写入由 State Management Agent 处理。                                                  |
| Memory System                    | 可请求 Memory Commit 或阻断 Memory Commit；不直接写长期记忆。                                                                 |
| Context Manager                  | 生成 Context Refresh Request，要求裁剪、补充、隔离或重建 Context View。                                                        |
| Quality Gate Arbiter             | 调用 Gate 判断 Patch 是否安全、是否需要 repair / degrade / human review。                                                   |
| Trace Replay Audit               | 写入 Patch Trace、Impact Trace、Decision Trace；Replay 时根据这些记录复现运行时变更。                                             |
| Permission Runtime               | 校验 Patch 发起者、目标对象、变更类型、影响范围是否有权限。                                                                             |
| Artifact Store / Object Registry | Patch 可更新 Artifact 引用或创建新版本，但必须通过 Object Registry，不直接覆盖对象。                                                    |

---

## 4. 模块核心职责

| 职责                         | 说明                                                                                        | 输入                                             | 输出                      | 触发时机                | 下游影响                                       |
| -------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------- | ----------------------- | ------------------- | ------------------------------------------ |
| Runtime Patch 接收           | 接收来自 Controller、Event、Quality Gate、Service Agent、用户指令的运行时变更请求                             | patch_request, trace_context                   | runtime_patch_draft     | 任意运行时变更发生时          | 形成统一 Patch 入口，避免 Controller 临时修改           |
| Patch Schema 校验            | 校验 Patch 是否包含 patch_type、target_scope、reason、source、expected_effect                       | runtime_patch_draft                            | patch_validation_result | Patch 接收后           | 不合规 Patch 被 reject 或 repair                |
| Patch 来源归因                 | 判断 Patch 来自 Agent 输出、系统事件、人工操作、Gate 失败还是 Runtime Policy                                   | source_ref, latest_message, latest_event       | patch_origin_record     | Patch 校验前后          | 影响 Permission、Trace、用户可见性                  |
| Impact Scope 分析            | 分析 Patch 会影响 Meeting / Stage / Turn / Agent / Context / State / Memory / Output 哪些范围      | patch, current_state, manifest                 | impact_report           | Patch 执行前           | Controller 决定 pause / continue / block     |
| Risk / Conflict 分析         | 检查 Patch 是否与现有 Stage Contract、State Lock、Permission、Quality Gate 冲突                       | impact_report, permission_snapshot, lock_state | conflict_report         | Impact 后            | 决定 allow / repair / degrade / human review |
| Controller Instruction 编译  | 把 Patch Decision 编译成 Controller 可执行指令                                                     | patch_decision, impact_report                  | controller_instruction  | 通过分析后               | Controller 执行暂停、插入、跳转、回滚等动作                |
| State Patch Proposal 生成    | 对需要改 State 的 Runtime Patch 生成结构化 State Patch Proposal                                     | patch, impact_report                           | state_patch_proposal    | Patch 需要持久化影响时      | 进入 State Patch Pipeline                    |
| Context Refresh Request 生成 | 如果 Patch 改变可见信息、预算、证据、阶段目标，则请求 Context Manager 重建 Context View                            | patch, context_snapshot                        | context_refresh_request | Agent 调用前、Patch 应用后 | 影响后续 Agent 输入                              |
| Quality Gate Request 生成    | 对高风险 Patch 请求 Gate，如权限、证据、边界、输出结构、风险否决                                                    | patch, impact_report                           | quality_gate_request    | Patch 提交前           | Gate 失败可阻断或降级                              |
| Patch Transaction 协调       | 与 State Transaction 模块协作创建事务、预提交、提交或回滚                                                    | patch_plan, state_patch_refs                   | transaction_plan        | Patch Commit 前      | 保证运行时变更一致性                                 |
| Patch Event 发布             | 发布 patch.requested / patch.approved / patch.rejected / patch.applied / patch.rollback 等事件 | patch_decision                                 | runtime_event           | 每个关键节点              | Event Service 驱动下游                         |
| Trace / Audit 记录           | 记录输入、影响分析、权限判断、Gate 结果、决策原因、执行结果                                                          | trace_context, patch_result                    | trace_record            | 每次运行                | Replay / Audit 可复现                         |
| User Visible Summary 生成    | 对用户可见的 Patch 生成简要说明，例如“当前阶段因证据不足被降级”                                                      | patch_result, visibility_policy                | user_visible_summary    | Patch 影响用户结果时       | Final Output 标注 partial / degraded / no-go |

---

## 5. 模块不负责什么

| 不负责事项               | 应由谁负责                                      | 边界说明                                                   |
| ------------------- | ------------------------------------------ | ------------------------------------------------------ |
| 不主持会议流程             | Meeting Controller                         | 本模块只返回 Controller Instruction，不直接推进 Stage。             |
| 不执行 Agent 调用        | Agent Invocation Gateway                   | 它可以要求重排或阻断调用，但不发起模型请求。                                 |
| 不解析原始自然语言输出         | Agent Output Normalizer                    | 本模块读取 normalized output / message / event，不直接解析大段自由文本。 |
| 不直接写 State          | State Management Agent / State Transaction | 它只生成 State Patch Proposal。                             |
| 不直接写 Memory         | Memory Commit Pipeline                     | 它只生成 Memory Commit Request 或阻断请求。                      |
| 不替代 Quality Gate    | Quality Gate Arbiter / Service Agent       | 它请求 Gate，并解释 Gate 结果。                                  |
| 不直接修改 Message       | Message System                             | 它可以生成新系统 Message，但不篡改已有 Message。                       |
| 不持有业务规则全部知识         | Meeting Type Template / Policy Store       | 它执行 Patch Policy，但不内置所有会议类型业务逻辑。                       |
| 不做最终报告创作            | Output Generator                           | 它可影响 Output Contract，但不写最终报告正文。                        |
| MVP 不做复杂分支 Timeline | Timeline Manager / Future Extension        | MVP 只支持单主线 Patch，不支持多分支并行模拟。                           |

不能让本模块变成“万能 Controller”。否则 Controller、Policy、State、Context、Quality、Trace 会重新耦合在一起。

---

## 6. 核心概念与数据对象

| 概念                         | 定义                                                         | 作用                            | 生命周期                                    | 是否入 State | 是否入 Memory | 是否进入 Trace | 是否用户可见 |
| -------------------------- | ---------------------------------------------------------- | ----------------------------- | --------------------------------------- | --------: | ---------: | ---------: | -----: |
| Runtime Patch              | 对运行时结构、流程、策略、上下文或输出契约的变更请求                                 | 统一运行时变更入口                     | request → applied / rejected / rollback | 是，保存摘要与状态 | 否，除非影响长期结论 |          是 |    通常否 |
| Patch Request              | Patch 的原始请求对象                                              | 表达“想改什么、为什么改、谁发起”             | 临时，进入 Trace                             |        可选 |          否 |          是 |      否 |
| Patch Intent               | 从 Agent 输出或 Event 中提取的变更意图                                 | 不可直接执行，需要编译                   | 临时                                      |         否 |          否 |          是 |      否 |
| Patch Plan                 | 经过影响分析后的可执行计划                                              | 给 Controller 和 Transaction 使用 | Patch 生命周期内                             |         是 |          否 |          是 |      否 |
| Patch Decision             | allow / block / repair / degrade / rollback / terminate    | 决定 Patch 是否执行                 | 持久化摘要                                   |         是 |         可选 |          是 |   部分可见 |
| Impact Report              | Patch 对 Stage、Turn、Agent、Context、State、Memory、Output 的影响分析 | 防止局部 Patch 破坏全局               | Patch 分析期                               |    是，保存摘要 |          否 |          是 |  管理端可见 |
| Impact Scope               | 被 Patch 影响的对象集合                                            | 决定锁、权限、Gate、Trace 粒度          | 临时 / Trace                              |        可选 |          否 |          是 |      否 |
| Patch Conflict             | Patch 与 State、Permission、Stage Contract、其他 Patch 的冲突       | 决定是否阻断或回滚                     | 冲突处理期                                   |         是 |          否 |          是 |  严重时可见 |
| Patch Transaction          | Patch 对应的事务上下文                                             | 支持 commit / rollback          | 执行期                                     |         是 |          否 |          是 |      否 |
| Runtime Patch Event        | patch.requested / applied / rejected 等事件                   | 驱动 Event Service              | 事件生命周期                                  |         是 |          否 |          是 |      否 |
| Context Patch Request      | 请求 Context Manager 刷新或裁剪 Context                           | 防止 Context 污染                 | Agent 调用前后                              |    是，保存引用 |          否 |          是 |      否 |
| Runtime Lock               | Patch 执行期间锁定 Stage / State / Output 等对象                    | 防止并发冲突                        | 执行期                                     |         是 |          否 |          是 |      否 |
| Rollback Plan              | Patch 失败后的恢复计划                                             | 支持恢复一致状态                      | Patch 计划期到完成                            |         是 |          否 |          是 |      否 |
| Patch Audit Result         | Replay / Debug 时对 Patch 合规性的审计结论                           | 证明变更可解释                       | Audit 生命周期                              |         是 |         可选 |          是 |  管理端可见 |
| User Visible Patch Summary | 对用户解释变更影响的摘要                                               | 说明 partial / degraded / no-go | 输出期                                     |        可选 |         可选 |          是 |      是 |

### 对象层级

```text
Patch Intent
→ Patch Request
→ Runtime Patch
→ Impact Report
→ Patch Plan
→ Patch Decision
→ Controller Instruction
→ State Patch Proposal / Context Refresh Request / Memory Commit Request / Event
→ Transaction Commit / Rollback
→ Trace Record / Audit Result
```

---

## 7. 输入与输出设计

### 7.1 输入

| 输入                   | 说明                                                          | 必需性  |
| -------------------- | ----------------------------------------------------------- | ---- |
| meeting_id           | 当前会议实例 ID                                                   | 必需   |
| meeting_type         | 会议类型，用于加载 Patch Policy                                      | 必需   |
| stage_id             | 当前 Stage，若 Patch 发生在 Meeting 级别可为空                          | 条件必需 |
| turn_id              | 当前 Turn，Turn Mode 中必需                                       | 条件必需 |
| agent_id             | Patch 来源 Agent，若来源为系统事件可为空                                  | 可选   |
| invocation_reason    | 调用原因，如 agent_output_after、gate_failed、interrupt、stage_start | 必需   |
| current_state        | Meeting / Stage / Turn / Agent / Context / Output 当前状态引用    | 必需   |
| current_context_view | 当前 Agent 或 Stage 使用的 Context View                           | 可选   |
| latest_agent_output  | 最新 Agent 输出，通常已经 normalized                                 | 可选   |
| latest_message       | 最新 Message                                                  | 可选   |
| latest_event         | 最新 Event                                                    | 可选   |
| action_proposal      | Action Pipeline 生成的行为提案                                     | 可选   |
| state_patch_proposal | 待提交的 State Patch Proposal                                   | 可选   |
| permission_snapshot  | 当前权限快照                                                      | 必需   |
| memory_snapshot      | 当前 Memory 摘要与引用                                             | 可选   |
| trace_context        | 当前 Trace 上下文，用于串联调用链                                        | 必需   |
| runtime_manifest_ref | 当前 Runtime Manifest 引用                                      | 必需   |
| stage_contract_ref   | 当前 Stage Contract 引用                                        | 条件必需 |
| patch_policy_ref     | 当前 Meeting Type 的 Patch Policy                              | 必需   |

### 7.2 输出

| 输出                      | 说明                                                                                       |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| controller_instruction  | 给 Controller 的执行指令，如 continue、pause、insert_stage、rollback、degrade、terminate              |
| runtime_decision        | Patch 决策，allow / block / repair_required / degrade / rollback / human_review / terminate |
| normalized_object       | 对 Patch Request 的标准化对象，不替代 Agent Output Normalizer                                       |
| message                 | 系统生成的 Message，例如 patch_notice、degraded_notice                                            |
| event                   | patch.requested、patch.approved、patch.rejected、patch.applied、patch.rollback               |
| action_proposal         | 如果 Patch 需要 Runtime Action，则生成 Action Proposal                                           |
| state_patch_proposal    | 如果 Patch 影响 State，则生成 State Patch Proposal                                               |
| context_refresh_request | 如果 Patch 影响后续 Agent 视野，则请求 Context Refresh                                               |
| quality_gate_request    | 如果 Patch 高风险，则请求 Quality Gate                                                            |
| memory_commit_request   | 如果 Patch 结果应进入 Memory，则请求 Memory Commit                                                  |
| trace_record            | 记录 Patch 输入、分析、决策、提交、失败                                                                  |
| audit_result            | Replay / Debug 时返回合规性审计结果                                                                |
| user_visible_summary    | 对用户可见的变更、降级、阻断或回滚说明                                                                      |

---

## 8. Runtime 执行流程

### Step 1：Controller / Runtime Kernel 发起调用

**输入：**

```text
latest_event 或 action_proposal 或 state_patch_proposal 或 gate_result
+ current_state
+ trace_context
```

**处理：**

Runtime Kernel 判断这是普通消息流，还是会改变运行时结构的变更请求。

如果属于以下情况，调用本模块：

```text
stage.insert.requested
stage.skip.requested
stage.repair.requested
turn.reorder.requested
context.refresh.required
state_patch.high_risk
quality_gate.failed
interrupt.received
agent_output.patch_intent_detected
```

**输出：**

```text
runtime_patch_draft
```

**同步 / 异步：**

* Stage 控制类 Patch：同步。
* 大规模 Impact Analysis：可异步，但 Controller 必须先 pause 或进入 waiting_patch_analysis。
* Trace 写入：同步最小记录，详细审计可异步补充。

---

### Step 2：Patch Request 标准化与 Schema 校验

**输入：**

```text
runtime_patch_draft
patch_policy
permission_snapshot
```

**处理：**

校验字段：

```text
patch_id
patch_type
source_type
source_ref
target_scope
reason
expected_effect
risk_level
rollback_required
```

**输出：**

```text
patch_validation_result
```

**失败处理：**

| 失败              | 处理                       |
| --------------- | ------------------------ |
| 缺少 patch_type   | reject，并写 trace          |
| 缺少 target_scope | repair_required，如果可推断则补全 |
| 来源不可信           | block 或 human_review     |
| Patch 不属于允许类型   | reject                   |

---

### Step 3：来源归因与权限预检

**输入：**

```text
patch_validation_result
source_ref
permission_snapshot
capability_snapshot
```

**处理：**

判断：

```text
谁发起？
是否为 Participant Agent？
是否为 Service Agent？
是否为用户显式操作？
是否为 Quality Gate 自动触发？
是否允许修改该 scope？
```

**输出：**

```text
patch_origin_record
permission_precheck_result
```

**失败处理：**

Participant Agent 不能直接提交 Runtime Patch，只能提交 Patch Intent，经 Service / Controller 转换后再进入 Pipeline。

---

### Step 4：Impact Scope 分析

**输入：**

```text
runtime_patch
current_state
runtime_manifest
stage_contract
context_view
memory_snapshot
```

**处理：**

分析影响范围：

```text
Meeting scope
Stage scope
Turn scope
Agent invocation scope
Message / Event scope
Action scope
State scope
Context scope
Memory scope
Output scope
Trace scope
Artifact scope
```

**输出：**

```text
impact_report
```

示例：

```yaml
impact_report:
  patch_id: "patch_001"
  affected_scopes:
    stage:
      - "stage_risk_review"
    turn:
      - "turn_003"
    agents:
      - "brand_agent"
      - "legal_agent"
    state:
      - "stage_state.risk_review.status"
      - "output_state.final_report.degraded_flags"
    context:
      - "context_view.legal_agent"
    memory:
      - "memory.campaign_risk_summary"
  risk_level: "high"
  requires_transaction: true
  requires_quality_gate:
    - "permission_gate"
    - "state_conflict_gate"
    - "output_contract_gate"
```

---

### Step 5：Conflict Check 与 Quality Gate Request

**输入：**

```text
impact_report
runtime_lock_state
pending_patches
state_patch_proposals
stage_contract
```

**处理：**

检查：

```text
是否与当前 Stage Completion 冲突？
是否与 Turn Stop Condition 冲突？
是否覆盖未提交 State？
是否改变 Agent 不可见信息？
是否破坏 Output Schema？
是否存在并发 Patch 冲突？
是否需要人工审阅？
```

**输出：**

```text
conflict_report
quality_gate_request
```

**失败处理：**

* 低风险冲突：repair。
* 中风险冲突：degrade 或重排。
* 高风险冲突：block。
* 关键状态冲突：rollback / human_review。

---

### Step 6：Patch Plan 编译

**输入：**

```text
runtime_patch
impact_report
conflict_report
gate_result
```

**处理：**

把 Patch 编译成 Controller 可执行计划：

```text
pause_current_stage
insert_repair_stage
refresh_context
request_state_patch_commit
revoke_pending_memory_commit
mark_output_degraded
resume_stage
```

**输出：**

```text
patch_plan
controller_instruction
state_patch_proposal
context_refresh_request
memory_commit_request
```

---

### Step 7：Transaction 与 Commit / Rollback

**输入：**

```text
patch_plan
state_patch_proposal
transaction_policy
```

**处理：**

与 State Transaction 模块协作：

```text
create_transaction
lock_affected_scopes
precommit_state_patch
emit_patch_precommit_event
commit_or_rollback
release_locks
```

**输出：**

```text
patch_commit_result
rollback_result
```

---

### Step 8：Trace / Audit / User Summary

**输入：**

```text
patch_commit_result
impact_report
decision_reason
```

**处理：**

写入：

```text
Patch Trace
Impact Trace
Permission Trace
Gate Trace
Transaction Trace
Rollback Trace
User Visible Summary
```

**输出：**

```text
trace_record
audit_result
user_visible_summary
```

---

### 简化流程图

```text
Controller / Runtime Kernel
→ Runtime Patch Input
→ Patch Schema Validate
→ Source / Permission Precheck
→ Impact Scope Analysis
→ Conflict Check / Quality Gate
→ Patch Plan Compile
→ Controller Instruction
→ State Patch / Context Refresh / Memory Commit Request
→ Transaction Commit / Rollback
→ Trace / Replay / Audit
→ Return
```

---

## 9. 和 Controller 的协作方式

### 9.1 Controller 什么时候调用它

| 时机                   | 是否调用 | 说明                                                         |
| -------------------- | ---: | ---------------------------------------------------------- |
| Meeting 创建时          |   可选 | 如果用户修改 Meeting Plan 或 Runtime Manifest，需要分析影响。             |
| Runtime Manifest 编译时 |    是 | 编译后的 Manifest 可能产生初始 Patch Plan 或变更锁定规则。                   |
| Stage 启动前            |    是 | 检查是否有 pending Patch 阻止 Stage 启动。                           |
| Agent 调用前            |   可选 | 如果 Context / Permission / Invocation Plan 被 Patch 影响，需要调用。 |
| Agent 输出后            |    是 | 若输出包含 patch_intent、越权 Action、流程调整建议，则调用。                   |
| Message 生成后          |   可选 | 如果 Message-to-Event 产生 Runtime 改变，调用。                      |
| Event 进入队列后          |    是 | interrupt、gate_failed、state_conflict 等 Event 触发 Patch 分析。  |
| Action 生成后           |    是 | Runtime Action 必须先经过 Patch 分析。                             |
| State Patch 提交前      |    是 | 高风险 State Patch 需要 Impact Analysis。                        |
| Stage 完成前            |    是 | 检查是否有未处理 Patch、未完成 Gate、未提交 Transaction。                   |
| Final Output 前       |    是 | 确认所有 Patch 影响已反映到 Output State / degraded 标记。              |
| Interrupt 发生时        |    是 | 中断必须编译成 pause / rollback / resume 等指令。                     |
| Replay / Debug 时     |    是 | 用 Patch Trace 复现运行时变更。                                     |

### 9.2 Controller 输入 YAML 示例

```yaml
runtime_patch_analysis_input:
  meeting_id: "meeting_001"
  meeting_type: "campaign_evaluation"
  stage_id: "stage_risk_review"
  turn_id: null
  agent_id: "legal_agent"
  invocation_reason: "quality_gate_failed"

  current_state:
    meeting_state_ref: "meeting_state_001"
    stage_state_ref: "stage_state_risk_review"
    output_state_ref: "output_state_001"
    context_state_ref: "context_state_001"

  latest_event:
    event_id: "evt_gate_019"
    event_type: "quality_gate.failed"
    payload:
      gate_id: "evidence_gate"
      failed_reason: "risk_claim_without_evidence"
      severity: "high"

  action_proposal:
    action_id: "act_insert_repair_stage"
    action_type: "runtime.insert_stage"
    payload:
      insert_after_stage_id: "stage_risk_review"
      new_stage_template_id: "stage_evidence_repair"

  permission_snapshot:
    requester_type: "service_agent"
    requester_id: "quality_gate_arbiter"
    capabilities:
      - "runtime.patch.propose"
      - "stage.repair.request"

  trace_context:
    trace_id: "trace_abc"
    parent_span_id: "span_gate_failed"
```

### 9.3 模块返回 YAML 示例

```yaml
runtime_patch_analysis_output:
  patch_id: "patch_001"
  runtime_decision:
    status: "allow_with_repair"
    reason_code: "evidence_gate_failed_requires_repair_stage"
    risk_level: "medium"

  impact_report:
    affected_stage_ids:
      - "stage_risk_review"
      - "stage_evidence_repair"
    affected_agent_ids:
      - "legal_agent"
      - "brand_agent"
    affected_state_paths:
      - "stage_state.stage_risk_review.status"
      - "output_state.degraded_flags"
    affected_context_views:
      - "context_view.legal_agent"
      - "context_view.brand_agent"
    requires_transaction: true
    requires_context_refresh: true

  controller_instruction:
    instruction_type: "insert_stage_and_pause_current"
    pause_stage_id: "stage_risk_review"
    insert_stage:
      stage_template_id: "stage_evidence_repair"
      position: "before_stage_completion"
    resume_policy: "resume_after_repair_gate_passed"

  state_patch_proposal:
    patch_type: "mark_stage_repair_required"
    target_state: "stage_state.stage_risk_review"
    payload:
      status: "repair_required"
      failed_gate_id: "evidence_gate"

  context_refresh_request:
    reason: "new_repair_stage_inserted"
    target_agents:
      - "legal_agent"
      - "brand_agent"
    budget_policy: "repair_stage_minimal_context"

  trace_record:
    trace_type: "runtime_patch.impact_analysis"
    write_required: true

  user_visible_summary:
    visible: true
    text: "当前风险评估阶段因缺少证据被暂停，并插入证据修复阶段。"
```

### 9.4 Controller 如何解释结果

| 模块返回结果                | Controller 行为                            |
| --------------------- | ---------------------------------------- |
| `allow_continue`      | 继续当前 Stage / Turn。                       |
| `allow_with_patch`    | 执行 Patch Plan，并等待 Commit 成功。             |
| `insert_stage`        | 暂停或延后当前 Stage，插入指定 Stage。                |
| `pause_current_stage` | 将当前 Stage 状态改为 paused，等待后续 Patch / Gate。 |
| `repair_required`     | 调用 Repair Loop 或 Repair Stage。           |
| `degrade`             | 标记 partial / degraded，允许流程继续。            |
| `block`               | 阻止 Patch，不改变流程。                          |
| `rollback`            | 调用 State Transaction 回滚已提交或预提交 Patch。    |
| `human_review`        | 暂停自动流程，等待人工确认。                           |
| `terminate`           | 终止 Meeting，并输出失败摘要。                      |

---

## 10. 和 Message / Event / Action / State 的关系

### 10.1 和 Message 的关系

| 问题                      | 设计                                                                         |
| ----------------------- | -------------------------------------------------------------------------- |
| 是否读取 Message            | 是。读取 latest_message，判断是否包含 patch_intent、越权流程修改建议、上下文注入请求。                  |
| 是否生成 Message            | 是，但只生成系统 Message，例如 patch_notice、degraded_notice、repair_request。           |
| 是否修改 Message            | 不修改已有 Message。Message 是事实记录，不可被 Patch 原地篡改。                                |
| 是否决定 Message Routing    | 不直接决定，但可生成 routing_constraint_patch_request，由 Message System 处理。           |
| 是否影响 Message Visibility | 可提出 visibility_patch_request，但最终由 Visibility Rule / Permission Runtime 决定。 |
| 是否影响 Message-to-Event   | 是。可标记某类 Message 必须转为 patch.requested 或 principle_violation Event。          |

示例：

```text
Participant Agent Message:
“我建议跳过评估，直接输出最终方案。”

→ Message System 记录 message
→ Message-to-Event 产生 runtime_patch_intent.detected
→ Runtime Patch 模块分析
→ 结果：block，原因：Participant Agent 无权跳过 Stage
```

### 10.2 和 Event 的关系

| 问题                    | 设计                                                                                      |
| --------------------- | --------------------------------------------------------------------------------------- |
| 是否订阅 Event            | 是。订阅 gate.failed、interrupt.requested、state_conflict.detected、context_budget.exceeded 等。 |
| 是否发布 Event            | 是。发布 patch.requested、patch.approved、patch.rejected、patch.applied、patch.rollback。        |
| 是否阻断 Event            | 不直接阻断 Event Service，但可返回 `event_handling_instruction: block_downstream_action`。         |
| 是否重排 Event            | 不重排 Event Queue，但可要求 Controller 暂停处理某些 downstream events。                               |
| 是否触发 Interrupt        | 是。高风险 Patch 或权限冲突可触发 runtime.interrupt.required。                                        |
| 是否交给 Event Service 处理 | 是。所有 Patch 生命周期事件都交给 Event Service 记录和分发。                                               |

### 10.3 和 Action 的关系

| 问题                                    | 设计                                                                                             |
| ------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 是否生成 Action                           | 是。生成 Runtime Action Proposal，例如 stage.insert、stage.pause、context.refresh、memory.commit.cancel。 |
| 是否校验 Action                           | 是。Runtime Action 必须做权限、影响、冲突校验。                                                                |
| 是否将 Event 转为 Action                   | 可参与 Event-to-Action，但不直接替代 Action Pipeline。                                                    |
| 是否判断 Action 越权                        | 是。特别是 stage.skip、state.override、memory.write、agent.visibility.expand。                          |
| 是否决定 Action 是否进入 State Patch Pipeline | 是。高风险 Action 不允许直接转 State Patch，必须先 Gate。                                                      |

### 10.4 和 State Patch 的关系

| 问题                 | 设计                                                                   |
| ------------------ | -------------------------------------------------------------------- |
| 是否生成 Patch         | 是，生成 State Patch Proposal，但不 Commit。                                 |
| 是否校验 Patch         | 是，校验 Patch 的 runtime impact、权限、冲突、Gate 要求。                           |
| 是否合并 Patch         | 可生成 merge_plan，但实际合并由 State Transaction / State Management Agent 执行。 |
| 是否回滚 Patch         | 不直接回滚 State，但生成 rollback_request 与 rollback_plan。                    |
| 是否触发 Transaction   | 是，凡是影响 Stage / Meeting / Output / Memory 指针的 Patch 必须事务化。            |
| 是否写入 Meeting State | 通过 State Patch Proposal 写入，例如 pending_patch、degraded_flag。           |
| 是否写入 Stage State   | 通过 Proposal 写入 stage_status、repair_required、patch_applied。           |
| 是否写入 Turn State    | Turn reorder / turn interrupt 时写入。                                   |
| 是否写入 Agent State   | 只在权限允许时写入 agent_constraint / invocation_status。                      |
| 是否写入 Context State | 通过 Context Manager 生成刷新结果后写入引用。                                      |
| 是否写入 Memory State  | 只写 Memory Commit Request 状态，不直接写长期记忆。                                |
| 是否写入 Output State  | 可标记 final_output_degraded、output_contract_changed。                   |

---

## 11. 和 Context / Memory 的关系

### 11.1 Context

| 问题                         | 设计                                                             |
| -------------------------- | -------------------------------------------------------------- |
| 是否参与 Context Refresh       | 是。Patch 影响 Stage Goal、可见证据、角色边界、输出契约时必须刷新 Context。             |
| 是否生成 Context View          | 不直接生成；由 Context Manager 生成。                                    |
| 是否裁剪上下文                    | 不直接裁剪；生成裁剪要求，如 remove_future_knowledge、limit_to_stage_scope。   |
| 是否使用 Context Budget        | 是。Impact Analysis 必须估算新增上下文是否超预算。                              |
| 是否依赖 Visibility Permission | 是。任何 Context Patch 都必须经过 Visibility Rule 和 Permission Runtime。 |
| 是否防止信息越界                   | 是。检查认知越界、历史越界、证据越界、权限越界。                                       |
| 是否影响 Agent Invocation      | 是。可要求重建 Context 后再调用 Agent，或暂停某 Agent。                         |

Context Patch 示例：

```yaml
context_refresh_request:
  request_id: "ctx_patch_001"
  reason: "runtime_patch_applied"
  target_scope:
    stage_id: "stage_evidence_repair"
    agents:
      - "legal_agent"
  constraints:
    visibility_rule: "stage_scope"
    context_budget: "minimal_repair_context"
    remove_unverified_claims: true
    include_evidence_refs_only: true
```

### 11.2 Memory

| 问题                 | 设计                                                                                     |
| ------------------ | -------------------------------------------------------------------------------------- |
| 读取哪些 Memory        | 读取与 Patch 相关的 stage_summary、decision_log、evidence_index、previous_patch_summary。        |
| 写入哪些 Memory        | 只请求写入 Patch 结果摘要、重大降级原因、最终决策影响，不写原始内部细节。                                               |
| 临时 Memory          | pending_patch、impact_report_draft、conflict_report 可放 Runtime Cache / temporary memory。 |
| 长期 Memory          | 只有影响后续会议复用的 Patch Pattern、final decision rationale、degraded summary 可写长期 Memory。       |
| 只进 Trace 不进 Memory | 权限细节、内部 Gate prompt、低级别冲突、临时锁、失败堆栈。                                                    |
| Memory Commit 时机   | Patch Commit 成功后，且 Quality Gate 允许写入时。                                                 |
| Memory Commit 失败处理 | 不回滚主 Patch；标记 memory_commit_degraded，写 Trace，Final Output 说明记忆写入失败。                    |

---

## 12. 和 Permission / Capability 的关系

### 12.1 权限原则

Runtime Patch 是高风险能力，必须最小权限化。

```text
Participant Agent:
只能提出 Patch Intent
不能直接提交 Runtime Patch
不能直接扩大可见性
不能直接跳 Stage
不能直接写 State / Memory

Service Agent:
可提出 Runtime Patch Proposal
是否可执行取决于 capability

Controller:
可调用本模块
但不绕过权限判断

User:
可发起用户级 Patch
但仍需系统安全、状态一致性、可回放约束
```

### 12.2 权限表

| 操作                       | 所需权限                          | 失败处理                              |
| ------------------------ | ----------------------------- | --------------------------------- |
| 提交 Runtime Patch Request | `runtime.patch.propose`       | block，写 Trace                     |
| 应用 Runtime Patch         | `runtime.patch.apply`         | human_review 或 block              |
| 插入 Stage                 | `stage.insert`                | block 或 repair                    |
| 跳过 Stage                 | `stage.skip`                  | 高风险，默认 human_review               |
| 暂停 Stage                 | `stage.pause`                 | 如果无权限则 block                      |
| 重排 Turn                  | `turn.reorder`                | degrade 或 block                   |
| 扩大 Agent 可见性             | `context.visibility.expand`   | 默认 block，除非 Service + Policy 允许   |
| 缩小 Agent 可见性             | `context.visibility.restrict` | 通常 allow，但仍需 Trace                |
| 生成 State Patch Proposal  | `state.patch.propose`         | block                             |
| 提交 State Patch           | `state.patch.commit`          | 本模块无权直接提交，转 State Management      |
| 请求 Memory Commit         | `memory.commit.request`       | degrade，不影响主流程                    |
| 触发 Rollback              | `runtime.rollback.request`    | 需要 transaction 权限，无则 human_review |
| 修改 Output Contract       | `output.contract.patch`       | Gate 检查失败则 block                  |
| 创建 Artifact 新版本          | `artifact.version.create`     | 无权限则 skip artifact update         |

### 12.3 权限不足处理

| 情况                           | 处理                            |
| ---------------------------- | ----------------------------- |
| Participant Agent 请求跳过 Stage | block，并记录越权 patch_intent      |
| Service Agent 权限不足但 Patch 合理 | human_review 或转 Controller 审批 |
| 系统事件触发但缺少上下文                 | degrade，生成 partial patch      |
| 用户显式要求但违反系统一致性               | block，并给出用户可见原因               |
| 权限快照不可用                      | fail closed，即默认阻断高风险 Patch    |

---

## 13. 和 Quality Gate 的关系

### 13.1 Gate 触发原则

Runtime Patch 不是每次都需要复杂 Gate，但以下 Patch 必须 Gate：

```text
改变 Stage 流程
改变 State
改变 Memory Commit
扩大 Context Visibility
改变 Final Output Contract
回滚已提交状态
跳过 Quality Gate
改变 Agent 调用顺序且影响结果
```

### 13.2 Gate 表

| Gate                     | 检查内容                             | 触发时机              | 失败处理                         |
| ------------------------ | -------------------------------- | ----------------- | ---------------------------- |
| Patch Schema Gate        | Patch 字段是否完整、类型是否合法              | Patch 接收后         | reject / repair              |
| Permission Gate          | 发起者是否有权限                         | Patch 执行前         | block / human_review         |
| Impact Completeness Gate | 是否完整列出影响范围                       | Impact Analysis 后 | repair_required              |
| State Conflict Gate      | 是否与现有 State / Transaction 冲突     | Commit 前          | rollback / block             |
| Context Boundary Gate    | 是否造成认知、历史、权限越界                   | Context Patch 前   | block / context_repair       |
| Memory Safety Gate       | 是否把未验证内容写入长期 Memory              | Memory Commit 前   | skip_memory_commit / degrade |
| Output Contract Gate     | 是否破坏 Stage / Final Output Schema | Output 前          | repair / block               |
| Replayability Gate       | 是否具备可回放 Trace                    | Patch Commit 前    | degrade / block，高风险必须 block  |
| Risk Veto Gate           | 是否触发 no-go / must-review 风险      | 高风险 Patch         | no-go / human_review         |
| Rollback Readiness Gate  | 是否存在 rollback plan               | 高风险 Patch 执行前     | block                        |

### 13.3 Gate 失败后的处理

| Gate 失败         | 处理                                           |
| --------------- | -------------------------------------------- |
| 可自动修复           | 进入 Repair Loop，生成新 Patch Plan                |
| 不影响主流程          | 标记 degraded，继续执行                             |
| 影响状态一致性         | block，禁止 Commit                              |
| 已经预提交           | rollback                                     |
| 涉及用户或高风险决策      | human_review                                 |
| 破坏 Stage 完成条件   | 阻止 Stage complete                            |
| 影响 Final Output | Final Output 必须显示 partial / degraded / no-go |

---

## 14. 和 Trace / Replay / Audit 的关系

### 14.1 记录哪些 Trace

| Trace 类型                     | 内容                             |
| ---------------------------- | ------------------------------ |
| Patch Input Trace            | 原始 Patch Request、来源、触发事件       |
| Patch Normalization Trace    | 标准化结果、修复字段、丢弃字段                |
| Permission Trace             | 权限快照、检查结果、失败原因                 |
| Impact Analysis Trace        | 影响范围、风险等级、依赖对象                 |
| Conflict Trace               | 冲突对象、冲突类型、解决策略                 |
| Gate Trace                   | Gate 请求、Gate 结果、失败原因           |
| Transaction Trace            | lock、precommit、commit、rollback |
| Controller Instruction Trace | 返回给 Controller 的指令             |
| Context Refresh Trace        | 请求刷新原因、刷新范围、预算结果               |
| Memory Commit Trace          | 是否请求写入、是否成功、失败原因               |
| User Summary Trace           | 是否向用户展示、展示内容                   |

### 14.2 Trace 粒度

最小粒度：

```text
一个 Runtime Patch 一条主 Trace
每个 Gate / Transaction / Context Refresh / Memory Commit 一个子 Span
```

### 14.3 Replay 如何复现

Replay 时按顺序恢复：

```text
runtime_manifest_snapshot
→ state_snapshot_before_patch
→ patch_request
→ permission_snapshot
→ impact_report
→ gate_result
→ patch_decision
→ controller_instruction
→ state_patch_commit / rollback
→ state_snapshot_after_patch
```

Replay 不重新让 Agent 发言，只复现结构化 Patch 决策。

### 14.4 Audit 检查什么

| 审计项          | 检查问题                               |
| ------------ | ---------------------------------- |
| Patch 合法性    | Patch 类型是否被允许？                     |
| 权限           | 发起者是否具备 capability？                |
| 影响完整性        | 是否漏掉 Output / Context / Memory 影响？ |
| Gate 完整性     | 高风险 Patch 是否经过必要 Gate？             |
| State 一致性    | Commit 后 State 是否满足 schema？        |
| Rollback 可用性 | 失败后是否可以恢复？                         |
| Trace 完整性    | 是否能完整解释为何执行 Patch？                 |
| 用户可见性        | 是否该提示用户 partial / degraded？        |

### 14.5 Trace Record 示例

```yaml
trace_record:
  trace_id: "trace_patch_001"
  trace_type: "runtime_patch"
  meeting_id: "meeting_001"
  stage_id: "stage_risk_review"
  turn_id: null

  patch:
    patch_id: "patch_001"
    patch_type: "stage.insert"
    source_type: "quality_gate"
    source_ref: "gate_evidence_001"
    reason_code: "evidence_missing"

  before_snapshot_refs:
    runtime_manifest_ref: "manifest_v3"
    stage_state_ref: "stage_state_before_patch"
    output_state_ref: "output_state_before_patch"

  impact_report:
    affected_scopes:
      - "stage"
      - "context"
      - "output_state"
    risk_level: "medium"
    requires_transaction: true

  permission_result:
    status: "passed"
    checked_capabilities:
      - "runtime.patch.propose"
      - "stage.insert"

  gate_results:
    - gate_id: "impact_completeness_gate"
      status: "passed"
    - gate_id: "state_conflict_gate"
      status: "passed"

  decision:
    status: "allow_with_repair"
    controller_instruction: "insert_stage_and_pause_current"
    reason: "Evidence Gate failed; repair stage required before completion."

  transaction:
    transaction_id: "txn_patch_001"
    status: "committed"
    rollback_available: true

  after_snapshot_refs:
    stage_state_ref: "stage_state_after_patch"
    output_state_ref: "output_state_after_patch"

  user_visible_summary:
    visible: true
    text: "当前阶段已插入证据修复步骤。"

  created_at: "runtime_time"
```

---

## 15. 异常、失败与降级机制

| 异常情况            | 检测方式                                     | 处理方式                                    | 是否中断 | 是否降级 |     是否写 Trace |   是否用户可见 |
| --------------- | ---------------------------------------- | --------------------------------------- | ---: | ---: | ------------: | -------: |
| 输入缺失            | Schema Gate                              | repair_required；不可修复则 reject            |    否 |   可选 |             是 |        否 |
| 输出不合规           | Patch Schema Gate / Output Contract Gate | repair 或 block                          |   可能 |    是 |             是 |       部分 |
| Message 无法解析    | Message-to-Event 失败                      | 不生成 Patch；记录 ignored_patch_intent       |    否 |    否 |             是 |        否 |
| Event 无法处理      | Event Handler 找不到 policy                 | skip / degrade / human_review           |   可能 |    是 |             是 |    严重时可见 |
| Action 越权       | Permission Gate                          | block；记录 violation                      |    否 |    否 |             是 |       可选 |
| State Patch 冲突  | State Conflict Gate                      | rollback / block / merge_request        |   可能 |    是 |             是 |    严重时可见 |
| Context 超预算     | Context Budget Check                     | 裁剪 / summarize / degrade                |    否 |    是 |             是 |       可选 |
| Memory 写入失败     | Memory Commit Result                     | 不回滚主 Patch；标记 memory_degraded           |    否 |    是 |             是 | Final 可见 |
| Quality Gate 失败 | Gate Result                              | repair / degrade / no-go / human_review |   可能 |    是 |             是 |        是 |
| 并发冲突            | Runtime Lock / Patch Queue               | 排队 / reject_late_patch / merge          |   可能 |   可选 |             是 |        否 |
| 权限不足            | Permission Runtime                       | block / human_review                    |   可能 |    否 |             是 |       可选 |
| Trace 写入失败      | Trace Service Error                      | 高风险 Patch block；低风险 degrade             |   可能 |    是 | 是，最小 fallback |    管理端可见 |
| Runtime 超时      | Timeout Policy                           | pause / rollback / degrade / terminate  |   可能 |    是 |             是 |        是 |
| Rollback 失败     | Transaction Result                       | terminate 或 human_review                |    是 |    是 |             是 |        是 |
| Impact 分析不完整    | Impact Completeness Gate                 | repair_required / human_review          |   可能 |    是 |             是 |        否 |
| Patch 循环触发      | Patch Recursion Guard                    | stop repair loop，degrade                |   可能 |    是 |             是 |        是 |

---

## 16. 数据结构设计

### 16.1 RuntimePatch

```yaml
runtime_patch:
  # trace-only + state-persisted summary
  patch_id:
    type: string
    usage: "Patch 唯一 ID，用于 Trace、Transaction、Replay 关联。"

  patch_type:
    type: enum
    values:
      - "stage.insert"
      - "stage.pause"
      - "stage.skip"
      - "stage.resume"
      - "turn.reorder"
      - "agent.invocation.patch"
      - "context.refresh"
      - "state.patch.guard"
      - "memory.commit.patch"
      - "output.contract.patch"
      - "artifact.version.patch"
      - "runtime.rollback"
    usage: "标识变更类型，决定需要哪些权限和 Gate。"

  source:
    type: object
    usage: "Patch 来源，可能是 user、controller、service_agent、event、quality_gate、agent_patch_intent。"
    fields:
      source_type: "user | controller | service_agent | participant_agent_intent | event | quality_gate"
      source_id: "string"
      source_ref: "message_id/event_id/gate_id"

  target_scope:
    type: object
    usage: "Patch 影响目标范围。"
    fields:
      meeting_id: "string"
      stage_ids: "string[]"
      turn_ids: "string[]"
      agent_ids: "string[]"
      state_paths: "string[]"
      context_view_ids: "string[]"
      memory_refs: "string[]"
      output_refs: "string[]"

  reason:
    type: object
    usage: "为什么需要 Patch。"
    fields:
      reason_code: "string"
      human_readable_reason: "string"
      evidence_refs: "string[]"

  expected_effect:
    type: object
    usage: "Patch 预期带来的 Runtime 行为变化。"
    fields:
      controller_effect: "pause | continue | insert_stage | rollback | degrade | terminate"
      state_effect: "none | proposal_only | update_required"
      context_effect: "none | refresh_required"
      output_effect: "none | contract_change | degraded_mark"

  risk:
    type: object
    usage: "风险等级和必需 Gate。"
    fields:
      risk_level: "low | medium | high | critical"
      requires_transaction: "boolean"
      requires_rollback_plan: "boolean"
      required_gates: "string[]"

  lifecycle_status:
    type: enum
    values:
      - "draft"
      - "validated"
      - "impact_analyzed"
      - "approved"
      - "rejected"
      - "committed"
      - "rolled_back"
      - "degraded"
    usage: "Patch 生命周期状态，进入 State 摘要和 Trace。"
```

### 16.2 ImpactReport

```yaml
impact_report:
  # state-persisted summary + trace-only details
  impact_report_id:
    type: string
    usage: "影响分析报告 ID。"

  patch_id:
    type: string
    usage: "关联 RuntimePatch。"

  affected_objects:
    type: object
    usage: "被影响对象集合。"
    fields:
      stages:
        type: array
        usage: "受影响 Stage，包括当前 Stage 和后续 Stage。"
      turns:
        type: array
        usage: "受影响 Turn，特别是 Turn Mode。"
      agents:
        type: array
        usage: "受影响 Agent 调用顺序、Context、权限。"
      messages:
        type: array
        usage: "受影响 Message 路由或可见性。"
      events:
        type: array
        usage: "会被阻断、延后或新增的 Event。"
      actions:
        type: array
        usage: "会被取消、替换或新增的 Action Proposal。"
      state_paths:
        type: array
        usage: "可能被修改或锁定的 State 路径。"
      memory_refs:
        type: array
        usage: "可能被写入、撤销、延迟的 Memory 引用。"
      output_refs:
        type: array
        usage: "可能受影响的 Stage Output / Final Output。"
      artifact_refs:
        type: array
        usage: "可能产生新版本或变更引用的 Artifact。"

  impact_level:
    type: enum
    values: ["none", "local", "stage", "meeting", "global"]
    usage: "影响范围等级。"

  risk_assessment:
    type: object
    usage: "风险评估结果。"
    fields:
      risk_level: "low | medium | high | critical"
      risk_reasons: "string[]"
      requires_human_review: "boolean"

  required_controls:
    type: object
    usage: "执行 Patch 前必须满足的控制措施。"
    fields:
      permissions: "string[]"
      quality_gates: "string[]"
      locks: "string[]"
      rollback_plan_required: "boolean"
      context_refresh_required: "boolean"

  replay_requirements:
    type: object
    usage: "Replay 所需快照。"
    fields:
      before_snapshot_required: "boolean"
      after_snapshot_required: "boolean"
      decision_reason_required: "boolean"
```

### 16.3 PatchDecision

```yaml
patch_decision:
  # state-persisted summary + trace-only detail
  decision_id:
    type: string
    usage: "决策 ID。"

  patch_id:
    type: string
    usage: "关联 Patch。"

  status:
    type: enum
    values:
      - "allow"
      - "allow_with_repair"
      - "block"
      - "degrade"
      - "rollback"
      - "human_review"
      - "terminate"
    usage: "模块对 Patch 的最终决策。"

  controller_instruction:
    type: object
    usage: "Controller 可执行指令。"
    fields:
      instruction_type:
        type: string
        usage: "例如 pause_stage、insert_stage、resume_stage、rollback_transaction。"
      target:
        type: object
        usage: "执行目标。"
      execution_mode:
        type: "sync | async | queued"
        usage: "Controller 执行模式。"

  generated_outputs:
    type: object
    usage: "Patch 决策产生的下游对象。"
    fields:
      state_patch_proposal_refs: "string[]"
      context_refresh_request_refs: "string[]"
      memory_commit_request_refs: "string[]"
      emitted_event_refs: "string[]"
      trace_record_refs: "string[]"

  user_visible_summary:
    type: object
    usage: "是否对用户展示说明。"
    fields:
      visible: "boolean"
      severity: "info | warning | critical"
      text: "string"

  failure_policy:
    type: object
    usage: "执行失败后的处理策略。"
    fields:
      on_commit_failed: "rollback | degrade | terminate"
      on_trace_failed: "block | degrade"
      on_memory_failed: "continue_with_degraded_memory"
```

### 16.4 PatchTransactionRecord

```yaml
patch_transaction_record:
  # state-persisted + trace
  transaction_id:
    type: string
    usage: "Patch 对应事务 ID。"

  patch_id:
    type: string
    usage: "关联 Patch。"

  locked_scopes:
    type: array
    usage: "执行期间锁定的 Stage / State Path / Output Ref。"

  precommit_refs:
    type: array
    usage: "预提交对象引用。"

  commit_status:
    type: enum
    values: ["not_started", "precommitted", "committed", "rolled_back", "failed"]
    usage: "事务状态。"

  rollback_plan_ref:
    type: string
    usage: "回滚计划引用。"

  rollback_status:
    type: enum
    values: ["not_required", "available", "executed", "failed"]
    usage: "回滚状态。"
```

---

## 17. API / Interface 设计

| API                                    | 输入                                                     | 输出                        | 调用方                                       | 失败处理                              |
| -------------------------------------- | ------------------------------------------------------ | ------------------------- | ----------------------------------------- | --------------------------------- |
| `create_runtime_patch_request(...)`    | source、target_scope、reason、expected_effect             | patch_request             | Controller / Event Service / Quality Gate | 缺字段则返回 validation_error           |
| `validate_runtime_patch_schema(...)`   | patch_request、patch_policy                             | patch_validation_result   | Runtime Kernel                            | 不合法则 reject                       |
| `resolve_patch_origin(...)`            | patch_request、message_ref、event_ref、trace_context      | patch_origin_record       | Runtime Patch Module 内部                   | 来源不可信则 block                      |
| `analyze_runtime_patch_impact(...)`    | runtime_patch、state_snapshot、manifest、context_snapshot | impact_report             | Controller / Runtime Kernel               | 分析不完整则 repair_required            |
| `check_patch_permission(...)`          | runtime_patch、permission_snapshot、capability_snapshot  | permission_result         | Permission Runtime / Patch Module         | 权限不足则 block / human_review        |
| `detect_patch_conflicts(...)`          | impact_report、pending_patches、state_locks              | conflict_report           | Patch Module                              | 冲突则 merge / queue / block         |
| `request_patch_quality_gates(...)`     | runtime_patch、impact_report、gate_policy                | gate_results              | Quality Gate Arbiter                      | Gate 失败则 repair / degrade / no-go |
| `compile_patch_plan(...)`              | runtime_patch、impact_report、gate_results               | patch_plan                | Patch Module                              | 无法编译则 block                       |
| `compile_controller_instruction(...)`  | patch_decision、patch_plan                              | controller_instruction    | Controller                                | 指令不可执行则 block                     |
| `create_patch_state_proposals(...)`    | patch_plan、state_policy                                | state_patch_proposal[]    | State Management Agent                    | 失败则 rollback / degrade            |
| `create_context_refresh_requests(...)` | impact_report、context_policy                           | context_refresh_request[] | Context Manager                           | 超预算则裁剪 / degrade                  |
| `prepare_patch_transaction(...)`       | patch_plan、affected_scopes                             | transaction_plan          | State Transaction Module                  | 无法加锁则 queue / block               |
| `commit_runtime_patch(...)`            | transaction_plan、state_patch_refs                      | patch_commit_result       | Runtime Kernel                            | 失败则 rollback                      |
| `rollback_runtime_patch(...)`          | patch_id、rollback_plan_ref                             | rollback_result           | Controller / Transaction Module           | 失败则 terminate / human_review      |
| `record_patch_trace(...)`              | patch、impact_report、decision、commit_result             | trace_record              | Trace Service                             | 高风险 trace 失败则 block               |
| `audit_runtime_patch(...)`             | patch_id、trace_refs、state_snapshots                    | audit_result              | Trace Replay Audit                        | 缺快照则 audit_failed                 |

---

## 18. 与不同会议类型的适配

| 会议类型   | 该模块的作用                                         | 特殊规则                                             | 输出影响                                   |
| ------ | ---------------------------------------------- | ------------------------------------------------ | -------------------------------------- |
| 创意推进   | 在发散 / 收敛切换时控制 Stage Patch，避免过早收敛或无限发散          | 发散阶段禁止直接 Patch 到 final_decision；收敛阶段允许插入评估 Stage | Stage Output 标记候选池、筛选依据、被降级创意          |
| 方案评审   | Gate 失败后插入证据补充、风险复核、反例检查 Stage                 | 所有评分 Patch 必须绑定 evidence_refs                    | Final Output 显示评审依据、风险和未解决问题           |
| 红队挑战会议 | 根据攻击面发现动态插入 defense_repair Stage               | 高危发现触发 no-go 或 must-fix Patch                    | 输出包含攻击面、修复状态、残余风险                      |
| 剧情推演   | 控制 Timeline Patch、World State Patch、角色认知 Patch | 禁止未来信息污染角色 Context                               | 输出保留因果链、分支变更、世界状态差异                    |
| 决策会议   | 权重、候选项、决策矩阵变更必须做 Impact Analysis               | 改变权重需记录理由与影响                                     | Final Output 显示决策变更轨迹                  |
| 历史人物扮演 | 阻断历史越界、现代知识注入、认知范围扩大 Patch                     | Context Patch 必须绑定 timeline_anchor               | 输出标记历史边界与演绎假设                          |
| 沙盒推演   | 大量依赖 Runtime Patch 更新规则、环境、行动结果                | 支持高频 Patch Queue 和 rollback                      | 输出展示状态演化与规则变更                          |
| 头脑风暴   | 控制发散轮数、重复度、收敛策略 Patch                          | 不允许单个 Agent 直接终止发散                               | 输出显示 idea pool 版本与筛选路径                 |
| 小说人物模拟 | 控制角色记忆、认知状态、关系状态 Patch                         | 禁止作者视角和未来章节进入角色 Context                          | 输出保留角色认知边界和证据章节                        |
| 宣发方案评价 | 风险 Gate 失败后触发 must_revise / no-go Patch        | 重大品牌风险可 veto                                     | Final Output 明确 No-Go、Must Revise、证据缺口 |

最依赖本模块的会议类型：

```text
沙盒推演
剧情推演
小说人物模拟
红队挑战会议
宣发方案评价
决策会议
```

原因是这些会议类型会频繁发生运行时状态变化、风险否决、时间线变化、上下文边界控制和回滚需求。

---

## 19. 运行示例

### 示例 1：正常路径——方案评审中插入证据修复 Stage

#### 输入

```text
当前会议类型：方案评审
当前 Stage：risk_review
触发原因：Quality Gate 发现一个高风险判断缺少 evidence_refs
```

#### 当前 Stage

```yaml
stage:
  stage_id: "risk_review"
  goal: "识别方案风险并给出风险等级"
  output_contract:
    required_fields:
      - "risk_items"
      - "severity"
      - "evidence_refs"
```

#### 触发该模块的原因

```yaml
latest_event:
  event_type: "quality_gate.failed"
  payload:
    gate_id: "evidence_gate"
    failed_field: "risk_items[2].evidence_refs"
    severity: "medium"
```

#### 模块处理过程

```text
1. 接收 gate.failed Event。
2. 创建 Runtime Patch Request：stage.insert evidence_repair。
3. 校验 Patch Schema。
4. 权限检查：Quality Gate Arbiter 有 stage.repair.request。
5. Impact Analysis：
   - 当前 Stage 暂停；
   - 插入 evidence_repair Stage；
   - legal_agent / domain_agent 需要刷新 Context；
   - Output State 需要标记 risk_review_pending_repair。
6. Gate 检查通过。
7. 编译 Controller Instruction。
```

#### 输出对象

```yaml
controller_instruction:
  instruction_type: "insert_stage_and_pause_current"
  pause_stage_id: "risk_review"
  insert_stage:
    stage_template_id: "evidence_repair"
    position: "before_current_stage_completion"
  resume_policy: "after_inserted_stage_completed"

state_patch_proposal:
  target: "stage_state.risk_review"
  payload:
    status: "repair_required"
    failed_gate: "evidence_gate"

context_refresh_request:
  target_agents:
    - "legal_agent"
    - "domain_agent"
  include:
    - "risk_claim"
    - "available_evidence"
  exclude:
    - "unverified_final_recommendation"
```

#### 对 Controller 的影响

```text
Controller 暂停 risk_review
→ 插入 evidence_repair Stage
→ 调用相关 Service / Participant Agent
→ Gate 通过后恢复 risk_review
```

#### 对 State / Memory / Trace 的影响

| 对象            | 影响                                                  |
| ------------- | --------------------------------------------------- |
| Stage State   | risk_review.status = repair_required                |
| Context State | 新建 repair_context_view                              |
| Memory        | 暂不写长期 Memory，等待 repair 成功                           |
| Trace         | 写入 patch_request、impact_report、decision、transaction |

#### 最终结果

```text
Stage 没有失败，而是被受控暂停并修复。
Final Output 中不会出现无证据风险判断。
```

---

### 示例 2：异常 / 冲突 / 降级路径——小说人物模拟中出现未来知识污染

#### 输入

```text
会议类型：小说人物模拟
当前 Stage：character_dialogue_turn
Agent：character_agent_liubei
触发原因：Agent 输出包含 chapter_030 之后的信息，但当前 timeline_anchor 是 chapter_020
```

#### 当前 Stage

```yaml
stage:
  stage_id: "character_dialogue_turn"
  stage_type: "turn_mode"
  timeline_anchor: "chapter_020"
  boundary_contract:
    forbid_future_chapter_knowledge: true
```

#### 触发该模块的原因

```yaml
latest_message:
  message_id: "msg_901"
  sender_agent_id: "character_agent_liubei"
  message_type: "character_speech"
  normalized_flags:
    - "future_knowledge_detected"

latest_event:
  event_type: "boundary_violation.detected"
  payload:
    violation_type: "future_knowledge"
    detected_ref: "chapter_030_event"
```

#### 模块处理过程

```text
1. Event Service 将 boundary_violation.detected 送入 Runtime Patch 模块。
2. 模块生成 Runtime Patch：
   - block current message from becoming state/memory；
   - request context_refresh；
   - request repair_turn_output；
   - mark current turn partial。
3. Impact Analysis：
   - Message 不删除，但不可进入 State / Memory；
   - 当前 Turn Output 需要 repair；
   - 该 Agent 的 Context View 需要移除未来章节信息；
   - Stage 不终止，但 Turn 降级。
4. Permission 检查通过，因为这是系统边界策略触发。
5. Context Boundary Gate 通过。
6. State Patch Proposal 生成 partial 标记。
```

#### 输出对象

```yaml
runtime_decision:
  status: "degrade_and_repair"
  reason_code: "future_knowledge_boundary_violation"

controller_instruction:
  instruction_type: "repair_current_turn"
  target_turn_id: "turn_004"
  blocked_message_id: "msg_901"
  retry_agent_invocation: true

state_patch_proposal:
  target: "turn_state.turn_004"
  payload:
    status: "partial"
    degraded_reason: "future_knowledge_detected"
    blocked_message_refs:
      - "msg_901"

context_refresh_request:
  target_agent_id: "character_agent_liubei"
  constraints:
    timeline_anchor: "chapter_020"
    remove_refs_after: "chapter_020"
```

#### 对 Controller 的影响

```text
Controller 不让 msg_901 进入 Turn Output
→ 请求 Context Manager 重建角色 Context
→ 重新调用角色 Agent
→ 如果 repair 成功，Turn 继续
→ 如果 repair 失败，Turn Output 标记 partial
```

#### 对 State / Memory / Trace 的影响

| 对象            | 影响                                      |
| ------------- | --------------------------------------- |
| Message       | 原始 Message 保留为 Trace，不进入角色记忆            |
| Turn State    | 标记 partial                              |
| Agent State   | 可记录该 Agent 本轮出现 boundary_violation      |
| Context State | 生成新 Context View                        |
| Memory        | 不写入未来知识                                 |
| Trace         | 完整记录 boundary violation、Patch、repair 结果 |

#### 最终结果

```text
系统没有让错误信息污染角色记忆，也没有终止整个会议。
当前 Turn 被修复；若无法修复，则以 partial 形式进入 Stage Output。
```

---

## 20. MVP 版本设计

### 20.1 MVP 必须实现

```text
1. Runtime Patch Request 标准结构
2. Patch Type 白名单
3. Patch Schema Validation
4. 简化 Impact Analysis
5. Permission Check
6. State Patch Proposal 生成
7. Context Refresh Request 生成
8. Controller Instruction 输出
9. Patch Trace 记录
10. 基础失败处理：block / degrade / rollback_request
```

MVP 支持的 Patch Type：

```text
stage.pause
stage.insert
stage.resume
context.refresh
state.patch.guard
output.degraded_mark
runtime.rollback_request
```

### 20.2 MVP 可以不做

```text
1. 多分支 Timeline
2. 多 Patch 自动合并
3. 高级可视化 Debug
4. Patch 风险机器学习评分
5. 大规模异步 Impact Analysis
6. 多候选 Patch Plan 优选
7. 复杂 Artifact 版本合并
8. 分布式事务
9. 自动生成 Repair Stage Template
10. 跨 Meeting Patch 学习
```

### 20.3 MVP 数据结构

```yaml
runtime_patch_mvp:
  patch_id: "string"
  patch_type: "stage.pause | stage.insert | context.refresh | output.degraded_mark | runtime.rollback_request"
  source_type: "controller | event | quality_gate | service_agent"
  source_ref: "string"
  target_scope:
    meeting_id: "string"
    stage_id: "string"
    turn_id: "string | null"
    state_paths: "string[]"
  reason_code: "string"
  risk_level: "low | medium | high"
  requires_transaction: "boolean"

impact_report_mvp:
  patch_id: "string"
  affected_stage_ids: "string[]"
  affected_state_paths: "string[]"
  affected_context_views: "string[]"
  affects_final_output: "boolean"
  required_gates: "string[]"
  decision_hint: "allow | block | degrade | rollback"

patch_decision_mvp:
  patch_id: "string"
  status: "allow | block | degrade | rollback"
  controller_instruction:
    instruction_type: "string"
    target_id: "string"
  state_patch_proposal: "object | null"
  context_refresh_request: "object | null"
  trace_required: true
```

### 20.4 MVP Runtime 流程

```text
Event / Controller detects runtime change
→ create_runtime_patch_request
→ validate_runtime_patch_schema
→ simple_permission_check
→ simple_impact_analysis
→ compile_controller_instruction
→ generate_state_patch_proposal if needed
→ call State Patch Pipeline
→ write trace
→ return to Controller
```

### 20.5 MVP 验收标准

| 验收项                     | 标准                                              |
| ----------------------- | ----------------------------------------------- |
| Agent 不能直接改 Runtime     | Participant Agent 的 stage.skip 意图必须被 block。     |
| Gate 失败可插入 Repair Stage | evidence_gate.failed 能生成 stage.insert Patch。    |
| Patch 可影响 Context       | context.refresh Patch 能触发 Context Manager。      |
| State 不被直接写入            | 所有状态变化只生成 State Patch Proposal。                 |
| Patch 可 Trace           | 每个 Patch 都有 patch_id、source、decision、result。    |
| Patch 可降级               | Memory / Context 非关键失败时可标记 degraded 继续。         |
| Patch 可阻断 Stage 完成      | pending high-risk Patch 未处理时 Stage 不能 complete。 |
| 支持至少三类会议                | 方案评审、小说人物模拟、头脑风暴可复用同一 MVP。                      |

---

## 21. 完整版扩展方向

| 扩展方向            | 说明                                                                   |
| --------------- | -------------------------------------------------------------------- |
| 并发              | 支持 Patch Queue、Patch Lock、Patch Merge、优先级调度。                         |
| 分支 Timeline     | 剧情推演 / 沙盒推演中支持 branch_patch、timeline_fork、branch_merge。              |
| 多候选方案           | 对同一变更生成多个 Patch Plan，并由 Quality Gate / Controller 选择。                |
| 回滚              | 与 State Transaction 深度集成，支持多步 rollback、partial rollback。             |
| 权限系统            | 支持细粒度 Capability，例如 context.visibility.expand、output.contract.patch。 |
| 可视化调试           | 展示 Patch Graph、Impact Graph、State Diff、Gate Result。                  |
| Replay          | 支持从任意 Patch 前状态复现运行时分支。                                              |
| 审计              | 检查 Patch 是否越权、漏 Gate、漏 Trace、破坏 Stage Contract。                      |
| 质量门禁            | Gate Policy 可按 Patch Type、Meeting Type、Risk Level 自动组合。              |
| Memory Commit   | Patch 结果可写入长期 Memory，并记录哪些 Patch Pattern 可复用。                        |
| Trace 压缩        | 低风险 Patch 压缩为 summary，高风险 Patch 保留完整快照。                              |
| Artifact 管理     | Output / Report / Evidence Bundle 通过 Artifact Version Patch 管理。      |
| Runtime Patch   | 支持 Patch Policy 热更新、Manifest Patch、Agent Invocation Plan Patch。      |
| Impact Analysis | 支持静态影响分析 + 运行时模拟 + 成本 / token / 时间预算分析。                              |

---

## 22. 工程落地建议

### 22.1 模块定位

推荐定位：

```text
Runtime Component + Policy Service + Protocol Layer
```

不建议定位为 Agent。

原因：

```text
1. 它需要确定性、可测试、可回放。
2. 它处理权限、事务、状态一致性，不能依赖自然语言自由判断。
3. 它可以调用 Service Agent 做语义辅助分析，但核心决策必须结构化。
```

### 22.2 是否需要独立服务

MVP：

```text
不需要独立微服务。
作为 Runtime Kernel 内部模块即可。
```

完整版：

```text
可以拆成独立 Patch Service，尤其在支持并发、Replay、可视化 Debug、分布式运行时后。
```

### 22.3 是否需要持久化

需要分层持久化：

| 内容                   | 存储位置                     |
| -------------------- | ------------------------ |
| Patch Request        | Trace Store              |
| Patch Decision       | Meeting / Stage State 摘要 |
| Impact Report        | Trace Store，摘要入 State    |
| Patch Transaction    | State Transaction Store  |
| Rollback Plan        | Transaction Store        |
| User Visible Summary | Output State             |
| Patch Policy         | Template / Policy Store  |

### 22.4 是否需要缓存

需要 Runtime Cache：

```text
pending_patches
active_locks
impact_report_drafts
permission_snapshots
context_budget_estimates
```

### 22.5 是否需要事件驱动

需要。核心事件：

```text
runtime_patch.requested
runtime_patch.validated
runtime_patch.impact_analyzed
runtime_patch.approved
runtime_patch.rejected
runtime_patch.applied
runtime_patch.rollback_requested
runtime_patch.rolled_back
runtime_patch.degraded
```

### 22.6 是否需要事务

需要。

凡是影响以下对象的 Patch 必须事务化：

```text
Meeting State
Stage State
Turn State
Output State
Context State
Memory Commit Pointer
Artifact Version Pointer
```

### 22.7 是否需要异步执行

| 场景                   | 模式                            |
| -------------------- | ----------------------------- |
| Stage pause / resume | 同步                            |
| State Patch Guard    | 同步                            |
| Context Refresh      | 可同步或异步                        |
| 大规模 Impact Analysis  | 异步，但 Controller 必须暂停受影响 Scope |
| Trace 详细审计           | 可异步补充                         |
| Replay Audit         | 异步                            |

### 22.8 是否需要测试桩

必须需要。

测试桩包括：

```text
Fake Controller
Fake State Store
Fake Permission Runtime
Fake Quality Gate Arbiter
Fake Context Manager
Fake Memory Commit Pipeline
Fake Event Service
Fake Trace Store
```

### 22.9 是否需要可视化 Debug

完整版需要。Debug 面板展示：

```text
Patch Timeline
Impact Graph
State Diff
Context Diff
Gate Results
Permission Checks
Transaction Status
Rollback Availability
User Visible Summary
```

### 22.10 推荐工程结构

```text
/modules/runtime-patch-impact/
  index.ts
  types.ts

  runtime.ts
  patch-request.ts
  patch-normalizer.ts
  patch-validator.ts

  impact-analyzer.ts
  impact-graph.ts
  conflict-detector.ts
  permission-checker.ts

  gate-adapter.ts
  transaction-adapter.ts
  state-patch-compiler.ts
  context-refresh-compiler.ts
  memory-commit-compiler.ts
  controller-instruction-compiler.ts

  policy.ts
  patch-policy-loader.ts
  meeting-type-adapter.ts

  trace.ts
  audit.ts
  replay.ts

  errors.ts
  degradation.ts
  rollback.ts

  tests/
    patch-validator.test.ts
    impact-analyzer.test.ts
    permission-checker.test.ts
    controller-instruction.test.ts
    state-patch-compiler.test.ts
    replay-audit.test.ts

  fixtures/
    campaign-evaluation.patch.yaml
    novel-character-boundary.patch.yaml
    brainstorming-stage-insert.patch.yaml
```

---

## 23. 和已有核心设计原则的对齐检查

| 核心原则                                      | 是否满足 | 说明                                                                                      |
| ----------------------------------------- | ---: | --------------------------------------------------------------------------------------- |
| Stage-driven                              |    是 | Patch 必须声明影响哪个 Stage / Turn，并由 Controller 执行，不允许自由群聊式变更。                                |
| Controller 轻量调度                           |    是 | Controller 只调用本模块并执行返回指令，不硬编码 Patch 判断。                                                 |
| Service / Participant 分离                  |    是 | Participant Agent 只能产生 Patch Intent，Service / Runtime 才能提交 Patch Proposal。              |
| Agent Output 不直写 State                    |    是 | Agent 输出必须经过 Normalizer、Message、Event、Action、Patch Proposal、Validation、Commit。          |
| Message / Event / Action / State Patch 分层 |    是 | 本模块明确读取和生成各层对象，但不混淆层级。                                                                  |
| Context 动态刷新且不污染                          |    是 | Patch 影响 Context 时必须走 Context Refresh、Visibility、Budget、Boundary。                       |
| Permission / Capability 受控                |    是 | 每类 Patch 都绑定 capability，权限不足 block / degrade / human_review。                            |
| Quality Gate 过程化                          |    是 | Patch Schema、Impact、Permission、State Conflict、Context Boundary、Output Contract 都可 Gate。 |
| Trace / Replay 可用                         |    是 | Patch 输入、影响分析、决策、事务、回滚全链路 Trace。                                                        |
| Memory Commit 受控                          |    是 | Patch 不直接写 Memory，只生成 Memory Commit Request，失败可降级。                                      |
| 可降级、可中断、可回滚                               |    是 | 返回 degrade、pause、rollback、terminate、human_review 等 Controller Instruction。              |
| 可工程落地                                     |    是 | 提供数据结构、API、事务、测试桩、工程目录与 MVP 验收标准。                                                       |

---

# 最终总结

```text
Runtime Patch 与 Impact Analysis 模块的本质是：
Multi-Agent Meeting Runtime 的“受控运行时变更系统”。

它解决的核心问题是：
当会议运行中需要插入 Stage、暂停 Turn、刷新 Context、阻断越权输出、修复 Gate 失败、回滚 State、修改 Output Contract 或标记 degraded 时，系统不能靠 Controller 临时 if-else，也不能听 Agent 自然语言直接改状态，而必须通过统一的 Patch Request、Impact Analysis、Permission、Quality Gate、Transaction、Trace Pipeline。

它在系统中的关键位置是：
Agent Output / Message / Event / Action 之后，
State Patch Commit / Context Refresh / Memory Commit / Output 之前。

它给 Controller 的价值是：
Controller 不再判断复杂影响，只执行结构化 controller_instruction。

它给工程系统的价值是：
所有运行时变更都可校验、可事务、可回滚、可追踪、可回放、可测试、可产品化。

MVP 只需要先支持：
stage.pause、stage.insert、context.refresh、output.degraded_mark、runtime.rollback_request、state.patch.guard。

完整版再扩展到：
并发 Patch、Impact Graph、分支 Timeline、多候选 Patch Plan、可视化 Debug、Replay Audit、Artifact Version Patch 和跨会议 Patch Policy 复用。
```
