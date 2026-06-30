# 060 MeetingType设计模块：Config & Resolution Service

## 1. 核心定义
MeetingType 设计模块是一个**配置驱动的运行时服务组件**。它负责把用户意图、会议目标、输入材料和系统配置转化为可执行的 `Meeting Type Template`、`Stage Blueprint` 和各种 `Agent Requirement`。

## 2. 核心架构抽象
- **三级分类制**：分为 `meeting_category`（大类，如决策会议）、`meeting_type`（子类型，如 Go/No-Go决策）、`meeting_variant`（变体或方法论，如 SCAMPER 变体）。
- **解耦设计**：它只负责配置推荐与解析生成（Runtime Blueprint Generation），不负责真实的运行时调度（那是 Controller 的职责）。

## 3. Hybrid Resolution (混合解析) 与 冲突解决
系统允许混合不同的能力，即在一个主会议类型中注入辅助会议能力（例如：评审会议 + 红队挑战能力）。
针对这种能力混合必然带来的规则冲突（如主类型要求收敛，辅助类型要求发散），系统采用**静态编译期的优先级处理策略**：
- 冲突不由运行时的仲裁 Agent 进行低效且不可控的动态判断。
- 而是在生成 Stage Blueprint（阶段执行蓝图）的解析编译期，依据预先设定的优先级模板（如：明确声明主会议类型的流转规则覆盖辅助类型，或辅助类型仅在特定 Stage 内生效）直接固化出唯一确定、没有歧义的最终执行蓝图交给 Controller 执行。
