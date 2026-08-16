# 从 DeerFlow 老项目提取的新功能介绍

> 迭代成果总览：从 `F:\新建文件夹\deer-flow-main\backend\packages\harness`（DeerFlow）提取并落地到 DeepSeek Harness 的全部新功能
> 分支：`feat/codegraph-impact-context`（已推送 sunagent）等

## 功能地图（一句话版）

| # | 新功能 | 老项目来源 | 解决什么问题 | 状态 |
|---|---|---|---|---|
| 1 | CodeGraph 语义检索 | `codegraph_rag` 引擎 | grep 答不了的"代码在哪/是什么" | ✅ 落地+实测 |
| 2 | 关系查询（callers/callees） | `graph_search.py` | 找谁调用了/被谁调用 | ✅ 落地 |
| 3 | 变更爆炸半径 impact | `call_graph.get_impact` | 改一个符号会波及哪些文件 | ✅ 落地+升级 |
| 4 | 先读后改守卫 edit-guard | `read_id` 门禁 | 治 AI 没读文件就瞎改的毛病 | ✅ 落地+测试 |
| 5 | 旧文本失效提示 | `_matching.py` stale 提示 | old_str 对不上时给出最近行 | ✅ 落地 |
| 6 | 修复规则技能 | `evaluation_rules.py` | 修 bug 失败时按分类行动 | ✅ 落地 |
| 7 | 任务工作流技能 | `project_guidance.py` | 接任务按正确步骤执行 | ✅ 落地 |

---

## 1. CodeGraph 语义检索（核心）

**老项目来源**：`codegraph_rag/`（search.py / graph_search.py / call_graph.py / indexer.py / embedding 等，引擎原样复用零改动）

**新功能**：`codegraph_search` 工具——按符号名、自然语言、代码片段检索代码库，返回排序命中（文件/行号/符号/签名/代码片段）。比 grep 强在语义理解：中文问"如何读取配置文件"能找到对应实现。

**实现方式**：Python 桥接——`bridge.py` 通过 stdio 行分隔 JSON-RPC 与 Node 侧通信，引擎作为子进程常驻。monkey-patch 链（不碰引擎源码）：
- 索引忽略 `lib/dist/out/coverage/tests`（构建产物噪音）
- 三档权重（issue/普通 NL/代码查询不同侧重）
- camelCase 拆分增强（`sessionProjection` → 拆词检索）
- 本地向量（jina-embeddings-v2-base-code，ModelScope 下载）

**实测效果**：20 个真实任务，严格命中 73%，按相关性 95%；`approval ask` → `serviceAsk` 方法、跨语言 `ZodType` 从 0 到命中。

## 2. 关系查询（callers/callees）

**老项目来源**：`graph_search.py` 的 `callers()/callees()`

**新功能**：问"who calls executeToolCalls"、"callers of X"、"what does X call" 直接走调用图，返回真实调用方/被调用方，而非关键词搜索到定义本身。修正了引擎默认管线只把 1 跳邻居折进符号结果的缺陷。

## 3. 变更爆炸半径 impact（本次迭代核心）

**老项目来源**：`call_graph.py` 的 `get_impact()`（全深度 BFS 上游+下游+波及文件）

**新功能**：`codegraph_impact` 工具——改一个符号前先查影响面：
- **directCallers/directCallees**：1 跳直接调用方/被调用方（可操作的更新清单）
- **affectedFiles/affectedCount**：全深度波及文件与总数（规模概况）
- 未知符号返回 `resolved: null` + 空清单

**迭代升级（实测驱动）**：初版返回全深度前 50 个符号——实测发现热门符号（`executeToolCalls` 影响 3048 个）前 50 是 BFS 随机序，对模型不可操作。升级为"直接邻居（精确）+ 全深度概况（规模）"。

**实测效果**（全仓 2299 文件/18179 符号/117738 调用关系）：
- `executeToolCalls`：directCallers=[step]（1 个），directCallees=7 个（requireInitiator/map/parseArguments/...）
- `validateInput`：2 调用方 + 2 被调用方
- 修复：affectedFiles 从"扩展名"（剥前缀 bug）改为相对路径

## 4. 先读后改守卫 edit-guard

**老项目来源**：`structured_edit/_matching.py` 的 read_id 证据门禁

**新功能**：拒绝会话未先读取文件的 `str_replace`/`insert` 编辑。监听 `tools/result` 记录成功读取（`read` 与 `view` 都算），失败读取不算；编辑前检查，未读即拒绝并提示"先 read 再看内容再改"。

**实测效果**（Loader 真实组合测试）：未读→拒绝且 stub 工具不执行；先读后改→放行；读失败→不算证据；view→算证据。

**价值**：从根上掐掉"AI 猜 old_str 改文件→失败→重试"的循环。

## 5. 旧文本失效提示（closestLineHints）

**老项目来源**：`structured_edit/_matching.py` 的 stale 提示

**新功能**：`str_replace` 的 `old_str` 找不到时，错误消息追加"最接近的当前行"（`FS_EDIT_NOT_FOUND` + `Closest current lines: L<行>: <内容>`），配合语义词提取，让模型能立刻修正锚文本。

## 6. 修复规则技能 dsh-repair-rules

**老项目来源**：`evaluation_rules.py` 失败分类

**新功能**：`.agents/skills/dsh-repair-rules/SKILL.md`——修 bug 失败时的分类决策树：
- 编辑未应用 → **绝不重复同一 old_str**，重读当前文件、用更小精确编辑
- 验证失败 → 修语义 bug 而非语法；scope 不完整则查 callers/callees 更新所有引用
- 无补丁 → 先收集工具证据再生成
- 基础设施故障 → **停止模型修复**，报告环境问题
- 缺上下文 → 先检索再编辑

**装配**：standard preset 的 skill-filesystem 加 `customSkillDirs: [.agents/skills]`，新会话自动生效。

## 7. 任务工作流技能 dsh-task-workflows

**老项目来源**：`project_guidance.py` 内置技能（coding/bug-fix/frontend/refactor）

**新功能**：`.agents/skills/dsh-task-workflows/SKILL.md`——接任务先分析再选工作流：
- coding：最小文件/符号集，read/grep 水合当前片段，insert 用稳定行号，replace 用见过的精确片段
- bug-fix：失败输出即规范，先读实现+邻近测试，最小行为保持修复
- frontend：组件局部编辑，保持设计系统约定
- refactor：先找 callers/公共 API 边界，避免格式 churn

---

## 已评估未提取（为什么不做）

| 模块 | 原因 |
|---|---|
| codegraph_context（五层上下文合成） | 引擎装配缺 dependency_layer/community，data_flow 恒空，只能做 2 层裁剪版 |
| codegraph_community（社区检测） | 需额外装配，场景价值最低 |
| 记忆系统/宪法/协同模板 | 用户决策砍掉 |
| loop_detection 等中间件 | 与已有能力重复 |

## 关键提交索引

| 提交 | 内容 |
|---|---|
| `2c6ba77` 起 8 个 | CodeGraph 引擎桥接 + 检索 + 关系 + 权重 + 实测 |
| `d00dcda` `528821b` | edit-guard 实现 + 真实管线测试 |
| `6014f6a` | 最近行提示 |
| `64b8bdb` | 两个技能 + preset 装配 |
| `268d299` | 索引状态可观察（后台索引 + status 工具 + GUI 卡片）+ impact 初版 |
| `53ed3cb` | impact 升级（直接邻居 + 全深度概况）+ 分析文档 |
