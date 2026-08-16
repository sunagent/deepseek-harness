# CodeGraph impact / context 迁移分析（支线 feat/codegraph-impact-context）

> 探索结论：DeerFlow 的 `codegraph_impact` 值得迁移（低成本高价值）；`codegraph_context` 只能做裁剪版（引擎装配差异限制）。

## 一、现有架构回顾

- 我们的 bridge（`packages/codegraph/codegraph/python/bridge.py`）通过 `codegraph_rag.api.CodeGraphRAG` 加载引擎
- `CodeGraphRAG` 构造创建：`call_graph` / `data_flow` / `graph_engine` / `search_engine`（**没有** dependency_layer、community）
- bridge 每次启动 `init` + `index` 重建内存调用图（图结构不落盘，SQLite 只存 symbols/chunks/embeddings）
- bridge 已暴露：`ping/init/index/status/search/reindex/close`，search 内置 relation 路由（callers/callees 1 跳）

## 二、① codegraph_impact 分析

### 引擎能力（零改动可用）
`GraphSearchEngine.impact(symbol)` → 全深度 BFS：
- `upstream`：全部上游调用方（含间接）
- `downstream`：全部下游被调用方
- `affected_files` / `affected_symbols` / `affected_count`
- 符号缺失时 `_fuzzy_match`（后缀→包含）

### 接入点
bridge 的 `self._graph_engine` 即 `GraphSearchEngine`，`impact()` 直接可用。

### 需要适配（3 点）
1. **符号解析**：引擎 `_fuzzy_match` 的包含匹配会误伤（parse → parseArguments，20 任务实测踩过）；复用 bridge 已有的 `_resolve_node`（精确 + 后缀）
2. **截断**：全深度 BFS 对热门符号输出巨大；`upstream`/`downstream` 各限 50 + 超限提示
3. **API**：bridge 新增 `impact` method；工具侧新增 `codegraph_impact(symbol)`，描述教模型"改符号前先查波及面"

### 与现有 relation 路由的关系
relation 路由 = 1 跳直接邻居；impact = 全链路爆炸半径。互补。

## 三、② codegraph_context 分析

### 引擎侧完整版（5 层）
定义(25%) / 依赖层(20%) / 调用关系(25%) / 数据流(15%) / 社区(15%)，带 token 预算 + 缓存。

### 我们的环境障碍
| 层 | 组件 | 我们的 bridge 有吗 | 结论 |
|---|---|---|---|
| 定义 | `storage.get_symbol` | ✅ | 可用 |
| 依赖层 | `dependency_layer` | ❌ 需额外装配 | 跳过 |
| 调用关系 | `graph_engine.callers/callees` | ✅ | 可用 |
| 数据流 | `data_flow` | ⚠️ 存在但**恒空**（indexer 不调用 analyze_file） | 跳过 |
| 社区 | `community` | ❌ 需额外装配 | 跳过 |

### 结论
只做**裁剪 2 层版**（定义 + 调用关系），价值核心保留（"一个符号的上下文包"），成本远低于完整版。
若以后要完整版：需额外装配 dependency_layer/community，且让 indexer 调用 `data_flow.analyze_file`（改动引擎，暂不做）。

## 四、决策

1. **做 impact**：bridge + 工具 + 描述 + 测试，成本低价值高
2. **做 context 裁剪版**：定义 + 关系两层，作为可选工具
3. **community 不做**（本期）：引擎无组件，且场景价值排序最低（架构理解类任务可用 impact 的 affected_files 近似替代）

## 五、验证计划

1. 用现有 GPU 索引目录（codegraph-gpu）加载引擎
2. 索引完成后调 `impact('executeToolCalls')` 验证爆炸半径输出
3. 调 context 验证定义 + 关系两层
4. 全量回归：lint + typecheck + 现有 codegraph 测试

## 六、impact 实现记录（支线内完成）

### 真实索引验证发现的问题
1. **全深度 BFS 爆炸**：`executeToolCalls` 影响 3048 个符号、`approval` 2931 个——热门符号的全符号清单对模型是噪音
2. **验证脚本绕过 bridge patch**：直接调引擎时 `lib/`/`tests/` 会混入结果（正式 bridge 有 `_IGNORE_DIRS` patch，无此问题）

### 最终设计（直接邻居 + 全深度概况，第二版升级）

第一版（并行会话 268d299 同批）返回全深度 upstream/downstream 前 50——热门符号（executeToolCalls 3048 个）前 50 是 BFS 随机序，不可操作。升级为：
- `directCallers` / `directCallees`：depth=1 精确调用方/被调用方（带调用点），最多 50 个 + 截断标记——**可操作的更新清单**
- `affectedFiles` / `affectedCount`：全深度 BFS 的波及文件与总数——**规模概况**
- 未知符号：`resolved: null` + 全空
- 符号名简化：引擎节点是限定名（`file.beta.normalize_text`），输出前剥路径前缀为裸符号名

### 验证
- 集成测试（真实桥）：`normalize_text` 的 directCallers 含 `find_tokens`；未知符号 resolved null
- 全仓真实索引 + bridge dispatch：待后台任务结果确认
