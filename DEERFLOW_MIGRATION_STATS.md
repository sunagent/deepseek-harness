# DeerFlow 旧项目迁移统计

> 统计对象：`F:\新建文件夹\deer-flow-main\backend\packages\harness\deerflow` + `codegraph_rag`
> 统计口径：旧项目模块 → 迁移状态 → 新项目落地位置

## 一、已迁移（5 大块，11 个提交）

| 旧项目来源 | 迁移状态 | 新项目落地 | 提交 |
|---|---|---|---|
| `codegraph_rag` 全部引擎（search/graph_search/call_graph/indexer/embedding/storage） | ✅ 引擎原样复用（0 改动） | `packages/codegraph/codegraph/python/bridge.py` stdio 桥 | `2c6ba77` 起 8 个提交 |
| `tools/codegraph/tools.py` 的 codegraph_impact | ✅ 迁移 + 升级 | bridge `impact` 方法 + `codegraph_impact` 工具 | `268d299`（初版）+`53ed3cb`（升级） |
| `structured_edit/_matching.py` read_id 门禁 | ✅ 移植 | `packages/fs/edit-guard` 先读后改守卫 | `d00dcda` `528821b` |
| `structured_edit/_matching.py` stale 提示 | ✅ 移植 | str_replace_editor 的 closestLineHints | `6014f6a` |
| `evaluation_rules.py` 失败分类 | ✅ 移植为技能 | `.agents/skills/dsh-repair-rules` | `64b8bdb` |
| `project_guidance.py` 内置技能 | ✅ 移植为技能 | `.agents/skills/dsh-task-workflows` | `64b8bdb` |

## 二、已评估、未迁移（明确决策）

| 旧项目模块 | 决策 | 原因 |
|---|---|---|
| `codegraph_context`（ContextComposer 五层） | ❌ 不做 | 引擎装配缺 dependency_layer/community，data_flow 恒空，只能做 2 层裁剪版，价值有限 |
| `codegraph_community`（社区检测） | ❌ 不做 | 引擎无组件，需额外装配；场景价值最低（可用 impact 近似） |
| `loop_detection_middleware` | ❌ 不迁 | 与已有 repeat-tool-reminder 重复 |
| `agents/memory/`（记忆系统） | ❌ 砍 | 用户决策 |
| `guardrails/`（宪法/平台法） | ❌ 砍 | 用户决策 |
| `subagents/`（协同模板/委员会） | ❌ 砍 | 用户决策 |
| `repair_reanchor/repair_scope` 等 | ❌ 不迁 | 绑定 IDE 修补系统，性价比低 |
| `verification_diagnostics` | ❌ 不迁 | 绑定评估管线 |
| LSP 工具 | ❌ 不迁 | 已有自有 lsp 包 |

## 三、当前支线（feat/codegraph-impact-context）改动点

### 提交 268d299（并行会话）：可观察索引状态 + impact 初版
- bridge 索引改后台线程，status 报告进度
- `codegraph_index_status` 工具（idle/indexing/ready/error + 进度 + 统计）
- CodeGraphStatusGateway 远程 + 设置卡片（GUI 显示索引进度）
- `codegraph_impact` 初版：全深度 upstream/downstream 前 50

### 提交 53ed3cb（本次）：impact 升级
| 文件 | 改动 |
|---|---|
| `python/bridge.py` | `_resolve_graph_node` 提取到模块级（relation 路由复用）；`_impact` 改为直接邻居（depth=1 callers/callees，带调用点）+ 全深度概况（affectedFiles/affectedCount）；未知符号返回 resolved:null |
| `src/service.ts` | `impact()` 方法 + `CodeGraphImpact`/List 类型（directCallers/directCallees/affectedFiles/affectedCount） |
| `src/index.ts` | 注册 `codegraph_impact` 工具（symbol 参数 + render 输出三行清单） |
| `tests/service.spec.ts` | impact 集成测试（directCallers 含 find_tokens；未知符号 null） |
| `CODEGRAPH_IMPACT_CONTEXT_ANALYSIS.md` | 迁移分析文档 |
| pyc | 移除误跟踪的 `bridge.cpython-312.pyc` |

### 升级动机（实测驱动）
全深度 BFS 对热门符号爆炸：`executeToolCalls` 影响 **3048** 个符号、`approval` **2931** 个——前 50 是 BFS 随机序，对模型不可操作。升级后：直接调用方（可操作的更新清单）+ 全深度总数（规模概况）。

## 四、真实全仓实测（feat/codegraph-impact-context）

### 环境
- 全仓索引：2299 文件 / 14316 chunks / 18179 符号 / 117738 调用关系，145.2 s（无向量）
- 走真实 bridge 完整链路：init → 后台索引 → 轮询 ready → impact 查询

### 实测发现的问题（已修复）
| 问题 | 现象 | 修复 |
|---|---|---|
| affectedFiles 显示扩展名 | `_cap` 用 `_short`（剥点号后缀）处理文件路径 → `F:\...\foo.ts` 变成 `ts` | 新增 `_cap_files`：路径相对工作区根（`packages/.../agent.ts`），不剥后缀 |
| fixture 符号全仓查不到 | `normalize_text`（fixture）resolved:null | 预期行为：全仓索引排除 tests/fixtures 目录（bridge `_IGNORE_DIRS` patch），集成测试用独立 sample 验证 |

### 修复后预期输出（待最终验证确认）
`executeToolCalls`：directCallers=[step]（1），directCallees=7 个，affectedFiles=相对路径清单
