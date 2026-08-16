# @deepseek-ai/dsh-codegraph

CodeGraph semantic code search for DeepSeek Harness. Registers the
`codeGraph` service (one persistent Python bridge per process) and the
model-facing `codegraph_search` tool: symbol / call-graph / BM25 retrieval
over the session workspace, powered by the DeerFlow `codegraph_rag` engine
reused verbatim through a stdio JSON-RPC bridge.

## Configuration

The tool row requires the Python interpreter and source path of a
`codegraph_rag` checkout (the engine is not vendored; point the row at a
local venv):

| Field | Meaning | Default |
|---|---|---|
| `pythonPath` | Python interpreter that can import codegraph_rag | required |
| `sourcePath` | Directory containing the `codegraph_rag` package (added to PYTHONPATH) | required |
| `indexRoot` | Persisted-index root; one hashed subdirectory per workspace | `$DSH_HOME/codegraph` |
| `embeddingProvider` | `none` (graph+BM25 only), `local` (sentence-transformers), or a Jina provider | `none` |
| `modelName` | Model for the `local` provider | `jinaai/jina-embeddings-v2-base-code` |

The web-app bundle row reads `DSH_CODEGRAPH_PYTHON` / `DSH_CODEGRAPH_SOURCE`
environment variables with local defaults for the development machine.

## Model Experience

`codegraph_search` takes `query` (symbol name, natural language, or a code
fragment), optional `topK` (1-50, default 10), and optional `activeFile`
(relative to the session cwd) to bias results. Returns ranked hits with file
path, line number, symbol, signature, and a code snippet; each hit is a
structured JSON value so the agent can reason about locations before reading.

#### KV Cache effect

None; the tool introduces no request-prefix changes.

## Known Limitations and Deferred Work

- Vector channel requires a local sentence-transformer model (or a Jina API
  key); without one the engine runs graph+BM25 only (`embeddingProvider: none`).
- One bridge child per process serves all workspaces; workspace switches
  re-initialize the engine (indexes persist per workspace).
- `codegraph_rag` is not vendored: the source path is a deployment choice.
