# DeerFlow 迁移总结（DeepSeek Harness）

> 分支：`feat/codegraph-real-task`（本地提交，未 push）
> 范围：DeerFlow 旧项目价值评估 → P0 功能迁移落地 → 真实效果验证

## 一、背景与决策

对旧项目 `F:\新建文件夹\deer-flow-main\backend\packages\harness`（DeerFlow）做价值评估后，确认只迁移 **P0：CodeGraph 语义检索**，其余全部砍掉：

| 候选迁移项 | 决策 | 原因 |
|---|---|---|
| CodeGraph 检索（P0） | ✅ 迁移 | 语义检索是真实缺口，grep 无法替代 |
| 协同模板（P1，分发子代理） | ❌ 砍掉 | 与现有 subagent 能力重复 |
| 记忆系统（reflection） | ❌ 砍掉 | 收益不明，维护成本高 |
| 宪法/护栏（guardrails） | ❌ 砍掉 | 与现有权限体系重复 |

不推官方仓库（CONTRIBUTING.md 明确不接受外部 PR），全部落地到本地 git。

## 二、交付物总览

| 交付物 | 来源 | 提交 | 状态 |
|---|---|---|---|
| CodeGraph 语义检索插件 | codegraph_rag（引擎复用） | `2c6ba77` 起 8 个提交 | ✅ 完成 + 实测 |
| 编辑质量：旧文本失效提示 | DeerFlow structured_edit | `6014f6a` | ✅ 完成 |
| 编辑质量：先读后改守卫 | DeerFlow read_id 门禁 | `d00dcda` + `528821b` | ✅ 完成 |
| 修复规则技能 | evaluation_rules.py | `64b8bdb` | ✅ 完成 |
| 任务工作流技能 | project_guidance.py | `64b8bdb` | ✅ 完成 |
| doc-sync 门禁修复（历史欠账） | — | `2fda650` | ✅ 全绿 |

## 三、各交付物详解

### 1. CodeGraph 语义检索（P0）

**架构**：Python 桥接模式——`bridge.py` 通过 stdio 行分隔 JSON-RPC 与 Node 侧通信，复用 DeerFlow 的 `codegraph_rag` 引擎（符号抽取、调用图、BM25、可选本地向量），引擎零改动。

**Monkey-patch 链**（模块级安装）：
- 索引忽略 `lib/dist/out/coverage/tests`，排除构建产物噪音
- 三档权重：issue 查询 (0.3,0.5,0.2)、普通自然语言 (0.5,0.3,0.2)、代码查询 (0.9,0.05,0.05)，修复"向量只服务 issue 报告"的缺陷
- camelCase 拆分增强：多词查询保留原词 + 附加拆分词
- 关系路由：`who calls X` / `callers of X` 直达调用图（`callers`），返回真实调用方而非定义

**配置**：web-app 行 `pythonPath`/`sourcePath` 默认指向本机 DeerFlow 检出，可用 `DSH_CODEGRAPH_PYTHON`/`DSH_CODEGRAPH_SOURCE` 覆盖；`embeddingProvider` 默认 `local`，模型 `jinaai/jina-embeddings-v2-base-code`（ModelScope 下载，存于 `F:/codex-cache/jina-model-ms`）。

**实测结果**（详见 `CODEGRAPH_REAL_TASK_REPORT.md`）：20 个真实任务，严格判定 44/60 = 73%，按"结果相关性"复核 19/20 = 95%；符号查询精确，向量显著改善语义与跨语言查询（`approval ask` → `serviceAsk`、`retry` → `llm-retry/src`）；平均延迟 0.156s/查询。

### 2. 编辑质量：先读后改守卫（edit-guard）

**机制**：监听 `tools/result` 记录每个会话成功读取的文件（`read` 工具与 `str_replace_editor view` 都算，失败读取不算）；通过 `ctx.tools.guard` 在 `str_replace`/`insert` 执行前拦截未读文件，返回可操作错误消息。

**验证**：Loader 真实组合测试（`ctx.tools.execute` 走完整管线）证明：未读 → 拒绝且 stub 工具不被调用；先读后改 → 放行；读失败 → 不算证据；view → 算证据。

**局限**：内存态（重启清零）、路径字符串相等判断、只认两个工具。

### 3. 编辑质量：旧文本失效提示（closestLineHints）

`str_replace` 的 `old_str` 找不到时，错误消息追加"最接近的当前行"（`FS_EDIT_NOT_FOUND` + `Closest current lines: L<行>: <内容>`），治 AI"猜旧文本改文件"的循环失败。

### 4. 修复规则技能（dsh-repair-rules）

移植 `evaluation_rules.py` 的失败分类：编辑未应用（绝不重复同一 `old_str`，重读当前文件、缩小精确编辑）／验证失败（修语义 bug 而非语法，检查 scope 完整性）／无补丁／基础设施故障（停止模型修复）／缺上下文（先检索再编辑）。附带通用规则：保留已有效编辑、最小行为保持修复、锚文本必须来自当前文件。

### 5. 任务工作流技能（dsh-task-workflows）

移植 `project_guidance.py` 的内置技能：任务分析 → 选工作流（coding / bug-fix / frontend / refactor），每类给出步骤序；术语对齐本项目工具（`str_replace_editor` 的 `insert`/`str_replace`、codegraph_search 等）。

**装配**：`apps/cli/config/agent-presets/standard/agent.cordis.yml` 的 skill-filesystem 行加 `customSkillDirs: [.agents/skills]`，GUI agent 通过标准 preset 发现仓库技能；preset 发现非缓存，**新建会话自动生效，无需重启**。

### 6. doc-sync 门禁修复

补上 codegraph/edit-guard 提交时遗漏的文档门禁（此前 6 个 gate 失败）：补 JSDoc、README 规范 Model Experience 格式、中文对侧与配对记录、重新生成 config/tool/event 目录、修复 tool-catalog 中 `<symbol>` 被 VitePress 当 HTML 的问题（改反引号）。顺带修复：`CodeGraphService` 重复 `ctx.provide`（Service 构造已注册）导致的挂载冲突、误提交的 `__pycache__/*.pyc` 移出跟踪。

## 四、验证汇总

| 项 | 结果 |
|---|---|
| oxlint（全部改动包） | 0 errors |
| `tsc -b tsconfig.host.json` | ✅ |
| `build:lib:host` | ✅ |
| doc-sync（28 个门禁） | ✅ 全绿 |
| 受影响的包测试 | 169 passed（codegraph 5 个需 Python 环境的跳过） |
| CodeGraph 真实任务 | 严格 73% / 相关 95% |

## 五、遗留与待办

- **GUI 重启**：edit-guard 是 host 组合层，需要重启 `dsh web` 才加载；CodeGraph 与两个技能已随预设生效（新会话即可用）
- **可选优化**（未做）：搜索结果 reranker（DeerFlow 有 reranker_v2.py，成本中收益中）、callee 精确度
- 本地 git 未 push

## 六、关键提交索引

| 提交 | 内容 |
|---|---|
| `2c6ba77` | CodeGraph 语义检索工具（引擎桥接） |
| `52919b6` `a8a3947` `af264cc` `ff284a5` | 三档权重 / 排除测试目录 / 关系路由 / 语法教学 |
| `e755086` `f4c3c5e` `3aa100c` `f3af1b9` | 默认本地向量 / 实测记录 / GPU 索引 + 全链路评估 / 桥包自隔离 |
| `6014f6a` | str_replace 最近行提示 |
| `d00dcda` `528821b` | edit-guard 实现 + 真实管线测试 |
| `64b8bdb` | 两个技能 + preset 装配 |
| `2fda650` | doc-sync 全绿 + 顺带修复 |
