# @deepseek-ai/dsh-codegraph

[English](README.md) | 中文

面向 DeepSeek Harness 的 CodeGraph 语义代码检索。注册 `codeGraph` 服务（每个进程一个常驻 Python 桥）与面向模型的 `codegraph_search` 工具：在会话工作区上执行符号／调用图／BM25 检索，底层直接复用 DeerFlow 的 `codegraph_rag` 引擎，通过 stdio JSON-RPC 桥对接。

## 配置

工具行要求提供可导入 codegraph_rag 的 Python 解释器与源码路径（引擎未随包提供；将行指向本地 venv）：

| 字段 | 含义 | 默认值 |
|---|---|---|
| `pythonPath` | 可导入 codegraph_rag 的 Python 解释器 | 必填 |
| `sourcePath` | 包含 `codegraph_rag` 包的目录（加入 PYTHONPATH） | 必填 |
| `indexRoot` | 持久化索引根目录；每个工作区一个哈希子目录 | `$DSH_HOME/codegraph` |
| `embeddingProvider` | `none`（仅图+BM25）、`local`（sentence-transformers）或 Jina 提供方 | `none` |
| `modelName` | `local` 提供方使用的模型 | `jinaai/jina-embeddings-v2-base-code` |

web-app 组合包行读取 `DSH_CODEGRAPH_PYTHON` / `DSH_CODEGRAPH_SOURCE` 环境变量，并为本机开发环境提供本地默认值。

## 实测特征（真实工作区：packages/core，213 个文件）

| 模式 | 索引时间 | 符号命中 | 自然语言查询质量 | 检索延迟 |
|---|---|---|---|---|
| 图+BM25（`none`） | 12 s | 精确 | 关键词漂移（sandbox-policy 查询未命中） | ~0.1 s |
| 图+BM25+向量（`local`） | 679 s（CPU） | 精确 | 语义命中：`approval ask` → `serviceAsk` 方法，`session projection` 0→命中，跨语言 `ZodType` 0→命中 | ~0.1 s |

- 向量嵌入可测量地挽救了 BM25 漏掉的自然语言与跨语言查询。
- 嵌入成本是索引时间瓶颈（CPU 上 1419 个分片 + 491 个代码 + 1419 个文档向量）。
- 桥在索引时排除 `lib`/`dist` 构建输出（引擎的硬编码忽略列表没有它们）。
- 桥在导入时安装三档权重垫片：库存路由器只给普通自然语言查询图优先权重（向量 0.05）；垫片增加中间档（0.5/0.3/0.2），让语义检索参与日常自然语言搜索（issue 报告保留库存 0.3/0.5/0.2）。
- 整个 packages/ 树的端到端（图+BM25，排除 lib）：符号查询精确命中源码（`executeToolCalls` -> agent-loop/src/tool-calls.ts），中文自然语言经引擎查询增强可用（`如何读取配置文件` -> fs-local）。加入本地向量后弱点改善（`ZodType` -> 使用 zod 的源码，`sessionProjection` 0 -> 命中，approval -> serviceAsk）。
- 关系查询直达调用图：`who calls executeToolCalls` 现在返回实际调用方（`agent-loop/src/agent.ts step`）而非定义本身；引擎库存流水线只把 1 跳邻居并入符号结果。
- 普通自然语言中间权重档可通过 `DSH_CODEGRAPH_NL_WEIGHTS` 调整（默认 0.5,0.3,0.2）。
- 真实任务探针（本地向量+三档权重）：四个全部精确落点 - `permission.fullAccess rendered` -> presentation.ts knownPermissionLabel + PermissionSelect.tsx，`trajectory translate injection` -> ui-trajectory index.ts apply + TrajectoryTable.tsx，`plugin inventory grouped by category` -> PluginInventorySettingsTab.tsx toggleCategory，`tool call timeout handling` -> guard/timeout-policy toolTimeoutResult。

## 模型体验

### 工具 schema

#### 模型看到的内容

生成的 [`codegraph_search` schema](../../../docs/tool-catalog.md#deepseek-aidsh-codegraph)：`query`（符号名、自然语言或代码片段）、可选 `topK`（1-50，默认 10）、可选 `activeFile`（相对会话 cwd）用于偏置结果。描述中教授关系查询语法（`who calls `symbol``、`callers of `symbol``、`referenced by `symbol``），使图查询直达调用图而非退化为关键词搜索。

#### Token 影响

工具可见时产生固定 schema 成本；无请求前缀变化。

#### KV Cache 影响

无；工具不引入请求前缀变化。

### 工具结果

#### 模型看到的内容

返回排序命中：文件路径、行号、符号、签名与代码片段；每条命中都是结构化 JSON 值，agent 可在读取前先推理位置。关系查询返回被查符号的直接调用方。

#### Token 影响

随 `topK` 与片段大小缩放。

#### KV Cache 影响

工具结果追加在可复用请求前缀之后。

## 已知限制与暂缓事项

- 向量通道需要本地 sentence-transformer 模型（或 Jina API 密钥）；没有时引擎仅运行图+BM25（`embeddingProvider: none`）。
- 每个进程一个桥子进程服务所有工作区；切换工作区会重新初始化引擎（索引按工作区持久化）。
- `codegraph_rag` 未随包提供：源码路径是部署选择。
