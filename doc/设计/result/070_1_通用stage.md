下面是把你上传的各类会议里的 **Stage 统一整理、相同功能合并后** 的版本。原始材料里不同会议类型用了不同 Agent 名称，但底层 Stage 功能高度重复，所以我按“输入解析 → 推荐 → 建模 → 规划 → 执行 → 评估 → 监督 → 收敛 → 输出 → 状态记忆”的通用链路合并。

# 一、合并后的通用 Stage 总览

最终可以抽象成 **16 个通用 Stage**。

```text
S0  Meeting Intake Stage              会议输入接收
S1  Input Understanding Stage          输入理解与缺失信息识别
S2  Meeting Type Recommendation Stage  会议类型推荐
S3  Scope & Boundary Stage             范围、边界与安全约束
S4  Object / Problem Framing Stage     对象、问题、场景建模
S5  Context Building Stage             上下文构建
S6  State / Reference Building Stage   初始状态与引用构建
S7  Criteria / Rule Building Stage     标准、规则、评价体系构建
S8  Stage Planning Stage               Stage Plan / Agenda / Pipeline 规划
S9  Execution Scheduling Stage         发言、行动、轮次调度
S10 Content Generation / Collection Stage  内容生成、行动收集、候选生成
S11 Structuring / Normalization Stage  结构化、归一化、聚类、去重
S12 Evaluation / Assessment Stage      多维评价
S13 Risk / Issue / Assumption Stage    风险、问题、假设、威胁分析
S14 Supervision / Consistency Gate Stage 监督、一致性、认知边界、质量门禁
S15 Convergence / Decision Stage       收敛、共识、决策
S16 Output & Memory Commit Stage       最终输出与记忆提交
```

其中：

* **S0-S8**：会议准备阶段。
* **S9-S15**：会议执行与收敛阶段。
* **S16**：最终输出与状态沉淀阶段。
* **S14** 是横切 Stage，可以在多个关键 Stage 后反复运行。
* **State Manager / Memory Committer** 不一定是独立业务 Stage，也可以作为每个 Stage 后的系统动作。

---

# 二、合并后的 Stage 明细

## S0. Meeting Intake Stage

### 合并前对应功能

包括：

* Creative Intake
* Campaign Intake
* Simulation Intake
* Historical Roleplay Intake
* Meeting Intake
* Redteam Challenge Object Understanding
* Decision Input Analyzer 的前置部分
* Sandbox Input Analyzer 的前置部分

### 核心职责

接收用户输入，形成初始会议请求对象。

### 输入

```yaml
user_input:
  raw_text:
  attachments:
  background:
  expected_output:
  constraints:
```

### 输出

```yaml
meeting_request:
  request_id:
  raw_goal:
  raw_materials:
  user_constraints:
  output_preference:
  missing_basic_fields:
```

### 说明

这是所有会议的入口 Stage。它不做深入判断，只负责把用户输入变成系统可处理的请求包。

---

## S1. Input Understanding Stage

### 合并前对应功能

包括：

* Input Analyzer Agent
* Campaign Understanding Agent
* Creative Request Parsing
* Historical Request Parsing
* Narrative Input Parsing
* Simulation Request Parsing
* Scheme Understanding
* Challenge Object Understanding

### 核心职责

理解用户到底要做什么，抽取目标、对象、背景、约束、缺失信息。

### 输入

```yaml
meeting_request:
```

### 输出

```yaml
input_understanding:
  task_type:
  topic:
  goal:
  target_object:
  background_summary:
  known_inputs:
  missing_inputs:
  ambiguity:
  constraints:
  confidence:
```

### 合并逻辑

不同会议类型里名字不同：

| 原名称                            | 合并后                 |
| ------------------------------ | ------------------- |
| Campaign Understanding         | Input Understanding |
| Creative Intake                | Input Understanding |
| Historical Roleplay Intake     | Input Understanding |
| Simulation Intake              | Input Understanding |
| Challenge Object Understanding | Input Understanding |
| Scheme Understanding           | Input Understanding |

---

## S2. Meeting Type Recommendation Stage

### 合并前对应功能

包括：

* Meeting Type Recommender Agent
* Meeting Recommendation Agent
* Simulation Strategy Recommendation 的会议类型部分
* Type Selection
* Template Matching

### 核心职责

判断应该启动哪类 Meeting，或者组合多个 Meeting。

### 输入

```yaml
input_understanding:
meeting_type_registry:
```

### 输出

```yaml
meeting_type_recommendation:
  primary_type:
  alternative_types:
  combination_type:
  confidence:
  reason:
  required_context:
```

### 说明

这一层只决定“开什么会”，不设计具体参会 Agent。

---

## S3. Scope & Boundary Stage

### 合并前对应功能

包括：

* Challenge Scope Agent
* Compliance / Ethical Boundary Supervisor
* Timeline Boundary Manager
* Era Cognitive Boundary Supervisor 的前置边界部分
* Safety Boundary
* Constraint Extraction
* Depth Control

### 核心职责

明确会议允许讨论什么、不允许讨论什么、推演边界在哪里、是否需要安全降级。

### 输入

```yaml
input_understanding:
meeting_type_recommendation:
user_constraints:
safety_policy:
```

### 输出

```yaml
scope_boundary:
  allowed_scope:
  forbidden_scope:
  depth_limit:
  safety_boundary:
  timeline_boundary:
  cognitive_boundary:
  downgrade_rules:
```

### 适用场景

尤其适合：

* 红队挑战会议
* 历史人物扮演
* 小说人物模拟
* 沙盒推演
* 剧情推演
* 宣发方案评价

---

## S4. Object / Problem Framing Stage

### 合并前对应功能

包括：

* Decision Problem Framer
* Scenario Framer
* Asset & Goal Modeling
* Domain Classification
* Historical Context 定位
* Campaign Problem Understanding
* Review Dimension 前置建模
* Plot / Scene / Conflict Framing

### 核心职责

把用户输入转成明确的问题框架、对象模型、场景模型或挑战对象模型。

### 输入

```yaml
input_understanding:
scope_boundary:
```

### 输出

```yaml
problem_frame:
  core_problem:
  decision_boundary:
  scenario_frame:
  target_object_model:
  conflict_model:
  success_criteria:
  excluded_questions:
```

### 合并逻辑

| 会议类型 | 原始功能                    | 合并后                        |
| ---- | ----------------------- | -------------------------- |
| 决策会议 | Decision Problem Framer | Problem Framing            |
| 沙盒推演 | Scenario Framer         | Problem / Scenario Framing |
| 红队会议 | 资产与目标建模                 | Object Framing             |
| 创意推进 | Domain Classification   | Object Framing             |
| 剧情推演 | 剧情背景与目标定义               | Scenario Framing           |
| 宣发方案 | 方案理解                    | Object Framing             |

---

## S5. Context Building Stage

### 合并前对应功能

包括：

* Context Builder Agent
* Context Packaging Agent
* Historical Context Loader
* Story Context Loader
* Chapter Retrieval
* Evidence Selection
* Context Compression
* Visibility Control

### 核心职责

为当前会议和后续 Stage 构建上下文包，并控制不同 Agent 可以看到什么。

### 输入

```yaml
problem_frame:
state_refs:
memory_refs:
attachments:
scope_boundary:
```

### 输出

```yaml
context_package:
  public_context:
  stage_context:
  participant_context:
  service_context:
  evidence_refs:
  compressed_summary:
  visibility_rules:
```

### 说明

这是所有 Multi-Agent Meeting 都必须有的 Stage。
后续每个 Stage 开始前，也可以重新运行一个轻量版 Context Building。

---

## S6. State / Reference Building Stage

### 合并前对应功能

包括：

* Initial State Builder
* Actor Reference Builder
* Character State Manager
* Historical Figure State Manager
* Relationship State Manager
* Chapter State Extraction
* World State / Timeline State / Event State 构建
* Option Collector 的状态准备部分

### 核心职责

构建会议运行所需的初始状态和引用对象。

### 输入

```yaml
context_package:
problem_frame:
meeting_type:
```

### 输出

```yaml
state_reference_package:
  meeting_state:
  stage_state:
  actor_refs:
  option_refs:
  character_refs:
  timeline_state:
  world_state:
  relationship_state:
  resource_state:
```

### 注意

这不是让具体人物 Agent 发言，而是建立可引用的状态对象。

---

## S7. Criteria / Rule Building Stage

### 合并前对应功能

包括：

* Criteria Builder Agent
* Evaluation Criteria Builder Agent
* Review Dimension Planner Agent
* Simulation Rule Builder Agent
* Decision Criteria Builder
* Scoring Rule Builder
* Risk Scoring Rule
* Turn Policy / Stop Condition Builder

### 核心职责

构建本次会议的评价标准、行动规则、终止规则、权重体系。

### 输入

```yaml
problem_frame:
context_package:
state_reference_package:
meeting_type:
```

### 输出

```yaml
criteria_rule_package:
  evaluation_criteria:
  weights:
  veto_rules:
  simulation_rules:
  turn_policy:
  stop_conditions:
  quality_gates:
```

### 合并逻辑

| 原功能      | 合并后                      |
| -------- | ------------------------ |
| 决策标准构建   | Criteria Building        |
| 宣发评价标准   | Criteria Building        |
| 方案评审维度   | Criteria Building        |
| 沙盒行动规则   | Rule Building            |
| 红队风险评分规则 | Criteria / Rule Building |
| 头脑风暴筛选标准 | Criteria Building        |

---

## S8. Stage Planning Stage

### 合并前对应功能

包括：

* Stage Planner Agent
* Meeting Planner Agent
* Agenda Planner Agent
* Creative Expansion Planner
* Simulation Planner
* Campaign Evaluation Planner
* Historical Roleplay Planner
* Skill Selector Agent

### 核心职责

把会议类型、目标、上下文和规则转成具体 Stage Plan。

### 输入

```yaml
meeting_type_recommendation:
criteria_rule_package:
context_package:
state_reference_package:
```

### 输出

```yaml
stage_plan:
  stages:
    - stage_id:
      stage_type:
      goal:
      input_rule:
      output_rule:
      speaking_strategy:
      required_agents:
      required_skills:
      completion_criteria:
  dependency_graph:
  inserted_stages:
  skipped_stages:
```

### 说明

这是会议正式执行前的最后一个准备 Stage。

---

## S9. Execution Scheduling Stage

### 合并前对应功能

包括：

* Speaking Scheduler Agent
* Turn Controller Agent
* Review Execution Manager 的调度部分
* Action Collector 前置调度
* Agent Routing
* Turn Taking
* Initiative Ordering

### 核心职责

决定谁先发言、谁行动、是否并行、是否轮次执行、是否进入 Turn Mode。

### 输入

```yaml
stage_plan:
current_stage:
participant_refs:
state_reference_package:
```

### 输出

```yaml
execution_schedule:
  speaking_plan:
  action_plan:
  turn_order:
  parallel_groups:
  visibility_scope:
  expected_outputs:
```

### 适用场景

| 场景     | 用法               |
| ------ | ---------------- |
| 圆桌会议   | 安排发言顺序           |
| 头脑风暴   | 安排发散轮次           |
| 沙盒推演   | 安排行动顺序           |
| 小说人物模拟 | 安排角色行为生成         |
| 方案评审   | 安排不同 Lens 执行     |
| 红队挑战   | 安排攻击面、风险、证据等分析顺序 |

---

## S10. Content Generation / Collection Stage

### 合并前对应功能

包括：

* Plot Candidate Generator
* Action Collector
* Raw Idea Generation
* Review Execution Manager
* Option Collector
* Misuse Case Generator
* Failure Path Analyzer
* Discussion Collection
* Candidate Action Generation

### 核心职责

让前台 Agent 或专门服务 Agent 生成候选内容、观点、行动、方案、风险路径、创意池。

### 输入

```yaml
execution_schedule:
context_package:
stage_goal:
criteria_rule_package:
```

### 输出

```yaml
raw_stage_outputs:
  messages:
  candidate_options:
  candidate_actions:
  idea_pool:
  findings:
  misuse_cases:
  failure_paths:
  plot_candidates:
```

### 说明

这是会议真正“产出内容”的 Stage。

---

## S11. Structuring / Normalization Stage

### 合并前对应功能

包括：

* Idea Structuring Agent
* Action Interpreter Agent
* Topic Router Agent
* Risk & Issue Classifier
* Option Normalization
* Claim Extraction
* Evidence Mapping 的前置结构化
* Candidate Merge
* Deduplication / Clustering

### 核心职责

把上一阶段的原始输出变成结构化对象，便于评估、监督、收敛。

### 输入

```yaml
raw_stage_outputs:
```

### 输出

```yaml
structured_stage_outputs:
  normalized_options:
  structured_ideas:
  parsed_actions:
  topic_map:
  claim_map:
  issue_list:
  risk_candidates:
  evidence_candidates:
```

### 合并逻辑

| 原功能     | 合并后         |
| ------- | ----------- |
| 创意聚类去重  | Structuring |
| 行动解析    | Structuring |
| 主题路由    | Structuring |
| 问题分类    | Structuring |
| 候选方案规范化 | Structuring |
| 风险项整理   | Structuring |

---

## S12. Evaluation / Assessment Stage

### 合并前对应功能

包括：

* Option Evaluator
* Plot Evaluator
* Creativity Quality Judge
* Game Idea Quality Judge
* Startup Idea Quality Judge
* Campaign 各类 Judge
* Feasibility Assessment
* Communication Effectiveness Judge
* Brand Consistency Judge
* Creative Quality Judge
* Channel Strategy Judge
* Feasibility & Execution Judge

### 核心职责

按标准对结构化候选进行多维评价。

### 输入

```yaml
structured_stage_outputs:
criteria_rule_package:
context_package:
```

### 输出

```yaml
evaluation_result:
  scores:
  strengths:
  weaknesses:
  ranking:
  evidence:
  confidence:
  evaluation_matrix:
```

### 说明

不同会议类型评价维度不同，但 Stage 功能相同。

---

## S13. Risk / Issue / Assumption Stage

### 合并前对应功能

包括：

* Risk Assessor
* Risk Assessment Agent
* Assumption Checker
* Threat Modeling Agent
* Attack Surface Identification
* Vulnerability Discovery
* Impact Assessment
* Failure Path Analysis
* Material Completeness Checker
* Evidence Gap Detection
* Issue Classifier

### 核心职责

识别风险、问题、假设、不确定性、阻塞项、证据缺口。

### 输入

```yaml
structured_stage_outputs:
evaluation_result:
context_package:
scope_boundary:
```

### 输出

```yaml
risk_issue_assumption_report:
  risks:
  assumptions:
  issues:
  blockers:
  evidence_gaps:
  uncertainty:
  severity:
  likelihood:
  priority:
```

### 适用场景

| 会议类型   | 重点          |
| ------ | ----------- |
| 决策会议   | 假设、风险、不可逆后果 |
| 方案评审   | 风险、问题、阻塞项   |
| 红队挑战   | 威胁、攻击面、脆弱点  |
| 宣发方案   | 合规、舆情、品牌安全  |
| 沙盒推演   | 资源、规则、因果风险  |
| 剧情推演   | 设定冲突、因果断裂   |
| 小说人物模拟 | 人设漂移、认知越界   |

---

## S14. Supervision / Consistency Gate Stage

### 合并前对应功能

包括：

* Timeline Supervisor
* Canon Consistency Supervisor
* Cognitive Boundary Supervisor
* Historical Consistency Supervisor
* Era Cognitive Boundary Supervisor
* Character Voice Supervisor
* Source Reliability Agent
* Evidence / Fact Supervisor
* Quality Supervisor
* Anti-Derailment Agent
* Rule Supervisor
* Resource Supervisor
* Causal Consistency Supervisor
* Compliance Supervisor
* Consistency Repair Agent 的前置检查部分

### 核心职责

检查输出是否违反规则、事实、时间线、认知边界、角色设定、证据要求和质量标准。

### 输入

```yaml
structured_stage_outputs:
evaluation_result:
risk_issue_assumption_report:
context_package:
criteria_rule_package:
scope_boundary:
```

### 输出

```yaml
supervision_report:
  pass_status: pass | partial | block | repair_required
  violations:
  warnings:
  quality_score:
  consistency_score:
  evidence_score:
  repair_suggestions:
  blocking_errors:
```

### 说明

这是一个 **横切 Stage**，不只在最后运行。
建议每个关键 Stage 后都运行轻量检查，最终收敛前运行完整检查。

---

## S15. Convergence / Decision Stage

### 合并前对应功能

包括：

* Consensus Builder
* Conflict Detector
* Decision Facilitator
* Convergence Decision Agent
* Convergence Detector
* Trade-off Analyzer
* Consensus & Decision Resolver
* Risk Priority Ranking
* Go / No-Go Decision
* Selection Recommendation

### 核心职责

基于评价、风险、分歧和监督结果，形成收敛结论。

### 输入

```yaml
evaluation_result:
risk_issue_assumption_report:
supervision_report:
criteria_rule_package:
```

### 输出

```yaml
convergence_result:
  consensus:
  disagreements:
  tradeoffs:
  selected_option:
  decision:
  go_no_go:
  conditional_recommendation:
  open_questions:
  next_actions:
```

### 合并逻辑

| 原功能        | 合并后         |
| ---------- | ----------- |
| 共识提炼       | Convergence |
| 分歧识别       | Convergence |
| 权衡分析       | Convergence |
| 决策生成       | Convergence |
| Go / No-Go | Convergence |
| 是否继续推演     | Convergence |
| 风险优先级排序    | Convergence |

---

## S16. Output & Memory Commit Stage

### 合并前对应功能

包括：

* Output Synthesizer
* Final Output Agent
* Meeting Report Writer
* Roleplay Result Structuring
* Simulation Result Structuring
* Evaluation Structuring
* Memory Committer
* Memory / State Manager
* State Manager

### 核心职责

生成最终用户可读结果，并提交状态与记忆。

### 输入

```yaml
convergence_result:
stage_outputs:
state_diffs:
supervision_report:
evaluation_result:
risk_issue_assumption_report:
```

### 输出

```yaml
final_result:
  summary:
  conclusion:
  reasoning_summary:
  evidence:
  risks:
  warnings:
  action_items:
  next_steps:
  degraded_or_partial_info:

memory_commit:
  reusable_context:
  state_updates:
  trace_refs:
  rejected_items:
```

### 说明

最终输出只负责表达，不应该重新改变事实或重新做决策。

---

# 三、可以删除或合并的重复 Stage

下面这些原始 Stage / Agent 功能可以合并，不需要独立保留。

## 1. 各类 Intake 合并

```text
Creative Intake
Campaign Intake
Simulation Intake
Historical Roleplay Intake
Meeting Intake
Input Analyzer
Challenge Object Understanding
```

统一成：

```text
S0 Meeting Intake Stage
S1 Input Understanding Stage
```

---

## 2. 各类 Meeting 推荐合并

```text
Meeting Type Recommender
Meeting Recommendation
Simulation Strategy Recommendation 中的 Meeting Type 判断
Template Matching
Goal-Type Matching
```

统一成：

```text
S2 Meeting Type Recommendation Stage
```

---

## 3. 各类 Planner 合并

```text
Agenda Planner
Meeting Planner
Stage Planner
Simulation Planner
Creative Expansion Planner
Campaign Evaluation Planner
Historical Roleplay Planner
Skill Selector
```

统一成：

```text
S8 Stage Planning Stage
```

其中 Skill Selector 可以作为 Stage Planning 内部能力，不必单独做 Stage。

---

## 4. 各类 Context Agent 合并

```text
Context Builder
Context Packaging
Historical Context Loader
Story Context Loader
Chapter Retrieval
Evidence Selection
Context Compression
Visibility Control
```

统一成：

```text
S5 Context Building Stage
```

---

## 5. 各类 Judge / Evaluator 合并

```text
Option Evaluator
Plot Evaluator
Creativity Quality Judge
Game Idea Quality Judge
Startup Idea Quality Judge
Communication Effectiveness Judge
Brand Consistency Judge
Creative Quality Judge
Channel Strategy Judge
Feasibility Judge
```

统一成：

```text
S12 Evaluation / Assessment Stage
```

不同会议类型只是在 `evaluation_criteria` 不同。

---

## 6. 各类 Risk / Threat / Assumption 合并

```text
Risk Assessor
Assumption Checker
Threat Modeling
Attack Surface Identification
Vulnerability Discovery
Impact Assessment
Failure Path Analysis
Issue Classifier
```

统一成：

```text
S13 Risk / Issue / Assumption Stage
```

---

## 7. 各类 Supervisor 合并

```text
Timeline Supervisor
Canon Consistency Supervisor
Cognitive Boundary Supervisor
Historical Consistency Supervisor
Character Voice Supervisor
Evidence / Fact Supervisor
Quality Supervisor
Anti-Derailment Agent
Rule Supervisor
Resource Supervisor
Compliance Supervisor
```

统一成：

```text
S14 Supervision / Consistency Gate Stage
```

它是横切门禁，不建议拆太多独立 Stage。

---

## 8. 各类输出 Agent 合并

```text
Output Synthesizer
Final Output Agent
Meeting Report Writer
Evaluation Structuring
Simulation Result Structuring
Roleplay Result Structuring
```

统一成：

```text
S16 Output & Memory Commit Stage
```

---

# 四、最终推荐的 Stage 主链

如果你要做一个通用 Multi-Agent Meeting System，主流程可以固定为：

```text
1. Meeting Intake
2. Input Understanding
3. Meeting Type Recommendation
4. Scope & Boundary
5. Object / Problem Framing
6. Context Building
7. State / Reference Building
8. Criteria / Rule Building
9. Stage Planning
10. Execution Scheduling
11. Content Generation / Collection
12. Structuring / Normalization
13. Evaluation / Assessment
14. Risk / Issue / Assumption
15. Supervision / Consistency Gate
16. Convergence / Decision
17. Output & Memory Commit
```

如果要更工程化，可以写成：

```yaml
generic_meeting_stage_pipeline:
  - intake
  - input_understanding
  - meeting_type_recommendation
  - scope_boundary
  - problem_framing
  - context_building
  - state_reference_building
  - criteria_rule_building
  - stage_planning
  - execution_scheduling
  - content_generation_collection
  - structuring_normalization
  - evaluation_assessment
  - risk_issue_assumption_analysis
  - supervision_consistency_gate
  - convergence_decision
  - output_memory_commit
```

---

# 五、不同会议类型如何复用这套 Stage

## 决策会议

```text
Input Understanding
→ Meeting Type Recommendation
→ Problem Framing
→ Option Collection
→ Criteria Building
→ Evaluation
→ Risk / Assumption
→ Trade-off / Conflict
→ Decision
→ Output
```

对应通用 Stage：

```text
S1 → S2 → S4 → S10/S11 → S7 → S12 → S13 → S15 → S16
```

---

## 创意推进 / 头脑风暴

```text
Intake
→ Meeting Recommendation
→ Context Building
→ Divergence
→ Idea Structuring
→ Evaluation
→ Convergence
→ Final Output
```

对应通用 Stage：

```text
S0 → S2 → S5 → S10 → S11 → S12 → S15 → S16
```

---

## 方案评审

```text
Input Understanding
→ Meeting Type Recommendation
→ Review Dimension / Criteria
→ Agenda Planning
→ Review Execution
→ Risk & Issue Classification
→ Quality Gate
→ Consensus / Decision
→ Report
```

对应通用 Stage：

```text
S1 → S2 → S7 → S8 → S10 → S13 → S14 → S15 → S16
```

---

## 红队挑战会议

```text
Challenge Object Understanding
→ Scope Boundary
→ Asset / Goal Modeling
→ Threat / Attack Surface / Vulnerability
→ Risk Scoring
→ Evidence Check
→ Priority Ranking
→ Mitigation
→ Go / No-Go
→ Report
```

对应通用 Stage：

```text
S1 → S3 → S4 → S13 → S12 → S14 → S15 → S10/S15 → S16
```

---

## 剧情推演

```text
Input Understanding
→ Context Building
→ State Building
→ Candidate Plot Generation
→ Plot Evaluation
→ Timeline / Canon / Cognitive Check
→ Selected Path
→ State Update
→ Final Plot Output
```

对应通用 Stage：

```text
S1 → S5 → S6 → S10 → S12 → S14 → S15 → S16
```

---

## 历史人物扮演

```text
Historical Intake
→ Timeline Boundary
→ Historical Context Loading
→ Figure State Building
→ Roleplay Execution
→ Era / Fact / Voice Check
→ Result Structuring
→ Final Output
```

对应通用 Stage：

```text
S1 → S3 → S5 → S6 → S10 → S14 → S16
```

---

## 小说人物模拟

```text
Simulation Intake
→ Story Context Loading
→ Character / Relationship State Building
→ Strategy Selection
→ Candidate Action Generation
→ Character / Plot / Cognitive Check
→ Repair
→ Final Rendering
```

对应通用 Stage：

```text
S1 → S5 → S6 → S8 → S10 → S14 → S14/S15 → S16
```

---

## 沙盒推演

```text
Input Analyzer
→ Scenario Framer
→ Actor Reference
→ Initial State
→ Simulation Rules
→ Turn Scheduling
→ Action Collection
→ Action Validation
→ Consequence Evaluation
→ State Update
→ Convergence Detection
→ Output
```

对应通用 Stage：

```text
S1 → S4 → S6 → S6 → S7 → S9 → S10 → S14 → S12/S13 → S16 → S15 → S16
```

---

## 宣发方案评价

```text
Campaign Intake
→ Campaign Understanding
→ Meeting Recommendation
→ Evaluation Criteria
→ Multi-dimensional Evaluation
→ Risk Compliance
→ Convergence Decision
→ Evaluation Structuring
→ Final Output
```

对应通用 Stage：

```text
S0 → S1/S4 → S2 → S7 → S12 → S13/S14 → S15 → S16
```

---

# 六、最终可以沉淀成的 Stage Template

下面是一版可以直接放入系统设计文档的通用 Stage Template。

```yaml
stage_template:
  stage_id:
  stage_name:
  stage_category:
    - preparation
    - execution
    - evaluation
    - supervision
    - convergence
    - output

  purpose:

  input_rule:
    required:
    optional:
    state_refs:
    memory_refs:

  execution_rule:
    controller_policy:
    speaking_strategy:
    turn_policy:
    agent_selection_rule:
    skill_binding_rule:

  output_rule:
    output_type:
    schema:
    required_fields:
    partial_allowed:

  completion_rule:
    pass_condition:
    partial_condition:
    block_condition:

  state_update_rule:
    writable_state:
    state_patch_schema:
    validation_required:

  supervision_rule:
    quality_gate:
    consistency_check:
    evidence_check:
    safety_check:

  next_stage_rule:
    default_next:
    conditional_next:
    retry_or_repair:
```

---

# 七、建议最终保留的最小 Stage 集合

如果你要做 MVP，不需要一开始就支持 17 个 Stage，可以先压缩成 9 个。

```text
MVP-1 Intake & Understanding
MVP-2 Meeting Recommendation
MVP-3 Framing & Boundary
MVP-4 Context & State Building
MVP-5 Planning
MVP-6 Execution / Generation
MVP-7 Structuring & Evaluation
MVP-8 Supervision & Convergence
MVP-9 Output & Memory
```

对应完整 Stage：

| MVP Stage                 | 合并的完整 Stage   |
| ------------------------- | ------------- |
| Intake & Understanding    | S0, S1        |
| Meeting Recommendation    | S2            |
| Framing & Boundary        | S3, S4        |
| Context & State Building  | S5, S6        |
| Planning                  | S7, S8, S9    |
| Execution / Generation    | S10           |
| Structuring & Evaluation  | S11, S12, S13 |
| Supervision & Convergence | S14, S15      |
| Output & Memory           | S16           |

---

# 八、最终结论

你现在这些会议类型里的 Stage 可以统一成一套通用 Stage 系统：

```text
准备类 Stage：
- Intake
- Understanding
- Recommendation
- Boundary
- Framing
- Context
- State / Reference
- Criteria / Rule
- Planning

执行类 Stage：
- Scheduling
- Generation / Collection
- Structuring

分析类 Stage：
- Evaluation
- Risk / Issue / Assumption

监督类 Stage：
- Supervision / Consistency Gate

收敛类 Stage：
- Convergence / Decision

输出类 Stage：
- Output / Memory Commit
```

这样设计后，不同会议类型不需要各自发明一套 Stage，只需要：

```text
Meeting Type Template = 从通用 Stage 库中选择 Stage + 配置不同参数
```

也就是说：

```text
通用 Stage 不变，
不同会议类型只改变：
- 输入规则
- 评价标准
- 上下文构建方式
- 参与 Agent 选择规则
- 监督规则
- 输出格式
```
