# 070 流程与Stage设计模块：Flow & Stage Plan Service

## 1. 核心定义
流程与Stage设计模块是一个配置解析与生成服务，它负责将不同 Meeting Type 的业务目标转化为可执行的 `Stage Plan`（阶段计划）、`Stage Template` 和 `Stage Output Contract`。

## 2. Stage 与 Turn 的关系厘清
在系统的运行时架构中：
- **Stage** 是会议执行的**核心基本单元**（如：发散期、评审期、决策期）。
- **Turn (轮次)** 并非与 Stage 平级的顶层概念，而是 Stage 内部的一种**“运行模式 (Mode)”**（例如：在“评审 Stage”中开启了“轮流发言 Turn Mode”）。

## 3. 跨阶段跳转与路由权 (Controller 掌控)
系统严格遵循单一职责原则，在面对异常情况（如发现前置条件错误需要回退，或触发安全风险需要强行终止）时：
- **Stage 内部无自决路由权**：Stage 的职责极其纯粹，它不允许在输出结果中包含“我要回退到 Stage 1”这种跨阶段的指令。它只负责向外如实报告当前任务的执行状态（如：Success / Failed / Blocked / Degraded）。
- **Controller 负责跨阶段重编排**：真正的异常跳转、回退机制，完全交由外层的 `Meeting Controller` 甚至是专职的 Arbiter 来全权掌控。Controller 捕获到 Stage 的异常状态后，会强制介入、终止当前执行，并动态重写或跳转剩余的 `Stage Plan`。
