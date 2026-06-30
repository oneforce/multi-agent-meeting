# 080 服务型Agent设计模块：Service Agent Runtime Specification

## 1. 核心定义
服务型 Agent 设计模块定义了非参会型 Agent 的治理规范。
Service Agent（如分析器 Analyzer、评估器 Evaluator、控场者 Manager）不扮演会议中的具体角色，而是为会议提供解析、规划、调度、监督、状态更新和输出整理等可复用能力。

## 2. 状态写权限的极度收敛
- **单一写入口 (Single Source of Truth)**：系统严格规定 `State Manager` 是唯一可信的状态写入入口。其他的 Service Agent 即使级别再高（如 Supervisor 或 Risk Assessor），也不能越权直接修改会议状态，只能向 State Manager 提交状态修改提案 (`state_patch_request`)。
- **高优插队机制 (Priority Queue)**：为了解决安全阻断等极高优先级指令的实时性问题，系统不开放旁路写权限，而是在 `State Manager` 内部实现 `Priority Queue (高优队列)` 机制。当监听到紧急的 `patch_request` 时，State Manager 能够插队处理，确保安全指令立即生效。
