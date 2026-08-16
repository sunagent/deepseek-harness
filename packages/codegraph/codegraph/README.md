# @deepseek-ai/dsh-codegraph

English | [中文](README.zh.md)

CodeGraph semantic code search for DeepSeek Harness. Registers the `codeGraph` service (one persistent Python bridge per process) and the model-facing `codegraph_search` tool: symbol / call-graph / BM25 retrieval over the session workspace, powered by the DeerFlow `codegraph_rag` engine reused verbatim through a stdio JSON-RPC bridge.

## Configuration

The tool row requires the Python interpreter and source path of a `codegraph_rag` checkout (the engine is not vendored; point the row at a local venv):

| Field | Meaning | Default |
|---|---|---|
| `pythonPath` | Python interpreter that can import codegraph_rag | required |
| `sourcePath` | Directory containing the `codegraph_rag` package (added to PYTHONPATH) | required |
| `indexRoot` | Persisted-index root; one hashed subdirectory per workspace | `$DSH_HOME/codegraph` |
| `embeddingProvider` | `none` (graph+BM25 only), `local` (sentence-transformers), or a Jina provider | `none` |
| `modelName` | Model for the `local` provider | `jinaai/jina-embeddings-v2-base-code` |

The web-app bundle row reads `DSH_CODEGRAPH_PYTHON` / `DSH_CODEGRAPH_SOURCE` environment variables with local defaults for the development machine.

## Measured characteristics (real workspace: packages/core, 213 files)

| Mode | Index time | Symbol hit | NL query quality | Search latency |
|---|---|---|---|---|
| graph+BM25 (`none`) | 12 s | exact | keyword drift (sandbox-policy query missed) | ~0.1 s |
| graph+BM25+vector (`local`) | 679 s (CPU) | exact | semantic hits: `approval ask` → `serviceAsk` method, `session projection` 0→hit, cross-language `ZodType` 0→hit | ~0.1 s |

- Vector embeddings measurably rescue natural-language and cross-language queries that BM25 misses.
- Embedding cost is the index-time bottleneck (1419 chunks + 491 code + 1419 doc vectors on CPU).
- The bridge excludes `lib`/`dist` build output from indexing (the engine's hardcoded ignore list lacks them).
- The bridge installs a three-tier weight shim at import time: the stock router only gives plain NL queries graph-first weights (vector 0.05); the shim adds a middle tier (0.5/0.3/0.2) so semantic retrieval participates in everyday NL searches (issue reports keep the stock 0.3/0.5/0.2).
- End-to-end on the whole packages/ tree (graph+BM25, lib excluded): symbol queries hit exact sources (`executeToolCalls` -> agent-loop/src/tool-calls.ts), Chinese NL works through the engine's query enhancement (`如何读取配置文件` -> fs-local). With local vectors the weak spots improve (`ZodType` -> zod-using sources, `sessionProjection` 0 -> hit, approval -> serviceAsk).
- Relation queries route straight to the call graph: `who calls executeToolCalls` now returns the actual caller (`agent-loop/src/agent.ts step`) instead of the definition; the engine's stock pipeline only folded 1-hop neighbors into symbol results.
- The plain-NL middle weight tier is tunable via `DSH_CODEGRAPH_NL_WEIGHTS` (default 0.5,0.3,0.2).
- Real-task probes (local vectors + three-tier weights): all four landed exactly - `permission.fullAccess rendered` -> presentation.ts knownPermissionLabel + PermissionSelect.tsx, `trajectory translate injection` -> ui-trajectory index.ts apply + TrajectoryTable.tsx, `plugin inventory grouped by category` -> PluginInventorySettingsTab.tsx toggleCategory, `tool call timeout handling` -> guard/timeout-policy toolTimeoutResult.

## Model Experience

### Tool schema

#### What the model sees

The generated [`codegraph_search` schema](../../../docs/tool-catalog.md#deepseek-aidsh-codegraph): `query` (symbol name, natural language, or a code fragment), optional `topK` (1-50, default 10), and optional `activeFile` (relative to the session cwd) to bias results. The description teaches the relation-query syntax (`who calls `symbol``, `callers of `symbol``, `referenced by `symbol``) so graph queries route to the call graph instead of degrading to keyword search.

#### Token effect

Fixed schema cost while the tool is visible; no request-prefix changes.

#### KV Cache effect

None; the tool introduces no request-prefix changes.

### Tool result

#### What the model sees

Ranked hits with file path, line number, symbol, signature, and a code snippet; each hit is a structured JSON value so the agent can reason about locations before reading. Relation queries return the direct callers of the queried symbol.

#### Token effect

Scales with `topK` and snippet size.

#### KV Cache effect

Tool results are appended after the reusable request prefix.

## Known Limitations and Deferred Work

- Vector channel requires a local sentence-transformer model (or a Jina API key); without one the engine runs graph+BM25 only (`embeddingProvider: none`).
- One bridge child per process serves all workspaces; workspace switches re-initialize the engine (indexes persist per workspace).
- `codegraph_rag` is not vendored: the source path is a deployment choice.
