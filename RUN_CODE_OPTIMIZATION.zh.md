# run_code 优化方案（Code Mode 演进路线）

> 状态：建议稿。基于真实会话轨迹的失败分析（run_code 高频失败：程序生成语法错误、转义事故、参数误用、输出被校验拦截等）。
> 相关包：`packages/code-runtime`（服务定义）、`packages/code-runtime/code-runtime-worker-thread`（worker 后端）、`packages/core/tools`（Code Mode 消费者）。

## 一、现状问题（按真实失败频率排序）

| # | 问题 | 表现 | 根因 |
|---|---|---|---|
| 1 | 程序生成错误高频 | 模板串转义事故、语法错误、JSON/read 截断误判 | "程序即参数"：每次调用都要正确生成一段可执行代码，格式错误是结构性风险 |
| 2 | 上下文开销大 | 每次调用携带完整 SDK 指令（`## Writing code for run_code` 常量段） | 无按需注入；虽有 KV 缓存（named consumer 拥有前缀变化权），但字节仍重复进请求 |
| 3 | 透明度弱 | 轨迹只有程序级调用记录；程序内部子调用（`<parent>:code:<n>` 已有）无直观时间线 | 子调用数据存在，缺可视化 |
| 4 | 无状态、一次性 | 运行间零状态；无 REPL 持久内核 | 官方 known limitation |
| 5 | 无流式输出 | logs 仅程序结束后返回；长任务黑盒 | 官方 known limitation（one-shot） |
| 6 | 调试体验弱 | 失败只有错误消息；无断点/单步/中间值 | 无调试面 |
| 7 | 不可复用 | 同样逻辑每次重新生成；试出的逻辑无法一键沉淀 | 缺"run_code → 工具插件"的固化通道 |

## 二、优化路线（按批次）

### 批次一：短期 · 纯增量，不动核心契约

**1. 语法预检（P0）**
- worker 提交后先 parse 不执行；语法错误 100ms 内返回（行列号 + 期望 token），不再"跑一半才炸"
- 结构化为 `CodeRunFailure.kind: 'parse'` 时附带源码片段与行列，模型自修复信息更足

**2. SDK 指令按需注入（P0）**
- 完整 `## Writing code for run_code` 只在首次调用携带；后续引用格式约定（模型有记忆）
- 常量段文本天然吃提示词 KV 缓存

**3. 子调用树可视化（P1）**
- 轨迹工具卡片内嵌子调用时间线：调了哪些工具、顺序、各自耗时/结果
- 复用已有 sub-dispatch 记录（`<parent>:code:<n>`），纯前端呈现

**4. run_code → 插件固化向导（P1）**
- 成功程序一键生成工具插件骨架，走创造模式 `cordis_define` 通道
- 完成"即兴编排 → 沉淀为正式工具"闭环（架构演进路径：标准模式的能力来源）

**5. 模板安全生成（P1）**
- SDK 提供 `program()` 组装 helper，转义交给库而非模型手写（治本：减少反引号围栏类事故）

### 批次二：中期 · 需动会话事件类型（遵循"模型可见 ⟺ 记录"规则）

**6. 增量日志事件（P2）**
- worker `console.log` 转发为流式 session 事件（如 `tool/log`），轨迹实时滚动
- 程序可 `onProgress` 主动上报中间态
- 注意：新事件进 `SessionEventMap`，需回放兼容与事件类型章法

**7. worker 亲和性 + 显式状态（P2）**
- 同会话绑定同一 worker，热状态跨调用保留（内部实现，不破坏对外"运行间无状态"契约）
- 显式 `persist('name', value)` 白名单跨调用取回

### 批次三：长期 · 官方规划方向

**8. 持久 REPL 内核（P3）**
- 会话级解释器：变量/连接/REPL 体验（官方 known limitation 已记录）

**9. 静态预检 + 审批摘要（P3）**
- 程序提交时静态分析"将调用工具 X×n、写文件 Y"，生成风险摘要征求用户确认
- 与审批链（approval）统一：`tools/execute` 中间件可挂

**10. process / container 后端（P3）**
- 更硬隔离边界（官方 known limitation：only worker-thread ships）

## 三、优先级矩阵

| 优先级 | 项 | 理由 | 改动面 |
|---|---|---|---|
| P0 | 语法预检 + 结构化错误 | 命中最高频失败 | 小：worker bootstrap + 错误消息 |
| P0 | SDK 按需注入 | 立省 token | 小：提示词层 |
| P1 | 子调用时间线 | 复用现有轨迹数据 | 小：纯前端 |
| P1 | 一键固化为插件 | 完成演进闭环 | 中：向导 + 模板 |
| P1 | 模板安全生成 | 治本降错误率 | 中：SDK helper |
| P2 | 流式日志事件 | 长任务体验质变 | 中：事件类型 + 回放 |
| P2 | worker 亲和性 | 缓解无状态 | 中：worker 生命周期 |
| P3 | REPL / 静态审批 / 新后端 | 官方规划 | 大 |

## 四、验证方式

- 语法预检：构造恶意/损坏程序，断言 parse 失败在执行前返回、错误含行列
- SDK 注入：对比请求字节（前后两次调用的提示词差异）
- 子调用时间线：轨迹快照断言子调用顺序/耗时呈现
- 固化向导：从 run_code 程序生成插件 → 走 cordis_define → 运行验证
- 回归：Code Mode 现有单测（tools/code-mode.spec.ts）与 web e2e（code-mode-round）
