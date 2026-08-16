#!/usr/bin/env python3
"""CodeGraph stdio JSON-RPC bridge for the dsh codegraph tool.

Line-delimited JSON over stdin/stdout: request lines {"id", "method",
"params"} in, response lines {"id", "result" | "error"} out. One persistent
CodeGraphRAG instance per workspace; the host spawns this script through the
configured python interpreter and manages its lifecycle.

Methods: ping / init / index / reindex / search / status / close.

Indexing runs on a background thread so `status` can report progress while a
first full build is in flight; search requests during an index raise a clear
error instead of blocking the whole bridge.
"""

from __future__ import annotations

import json
import sys
import threading
import time
from typing import Any


def _to_dict(result: Any) -> dict:
    return {
        "id": result.id,
        "symbolName": result.symbol_name,
        "qualifiedName": result.qualified_name,
        "filePath": result.file_path,
        "lineNumber": result.line_number,
        "score": round(float(result.score), 6),
        "signature": result.signature,
        "docstring": result.docstring,
        "language": result.language,
        "snippet": result.snippet or "",
    }


import os as _os

_NL_MIDDLE_WEIGHTS = tuple(
    float(part) for part in _os.environ.get("DSH_CODEGRAPH_NL_WEIGHTS", "0.5,0.3,0.2").split(",")
)


def _nl_aware_dynamic_weights(engine, query: str):
    """Three-tier fusion weights.

    The engine's stock router only gives natural-language queries the
    vector-heavy weights when they carry strong issue/bug signals; a plain NL
    query ("how does X work") falls into the graph-first bucket where the
    vector channel is nearly irrelevant (0.05). This shim keeps the frozen
    methodology's two stock profiles and adds a middle tier for plain NL so
    semantic retrieval actually participates in everyday usage.
    """
    if engine._detect_query_profile(query) == "issue":
        return (0.3, 0.5, 0.2)          # issue/bug report: vector-heavy
    if engine._detect_query_type(query) == "nl":
        return _NL_MIDDLE_WEIGHTS        # plain NL: vector-weighted middle ground (env-tunable)
    return (0.9, 0.05, 0.05)            # code/function-memory: graph-first


def _resolve_graph_node(graph, symbol: str):
    """Resolve a bare symbol to an exact call-graph node: exact match
    first, then a dotted-suffix match (executeToolCalls ->
    ...agent.ts.executeToolCalls). Returns None when no exact node
    exists, so callers can fall back to normal search instead of
    letting the engine's fuzzy matching resolve unrelated prefixes
    (parse -> parseArguments, verified in the 20-task run).
    """
    if graph is None:
        return None
    if symbol in graph._graph:
        return symbol
    suffix = "." + symbol
    for node in graph._graph:
        if node.endswith(suffix):
            return node
    return None



def _install_engine_patches() -> bool:
    """Apply engine-side behavioral fixes at import time (module-level, so any
    caller that imports this bridge gets them, not just the service init path).

    Two fixes for the reused codegraph_rag engine, neither touching its source:
    1. Its hardcoded ignore list covers VCS/build dirs but not the TypeScript
       tsc output dir; without this the index mixes compiled artifacts into
       every query.
    2. Its weight router only gives natural-language queries vector-heavy
       weights under strong issue/bug signals; plain NL falls into the
       graph-first bucket where the vector channel is nearly irrelevant.
    """
    try:
        import codegraph_rag.indexer as _indexer
        _indexer._IGNORE_DIRS.update({"lib", "dist", "out", "coverage", ".dist"})
        # Self-isolation: this package's own sources sit under packages/ and
        # would be indexed into the workspace, so queries for symbol names that
        # appear in the bridge's patch strings hit the bridge itself first
        # (verified in the 20-task run: sessionProjection -> bridge.py).
        import pathlib as _pathlib
        _indexer._IGNORE_DIRS.add(_pathlib.Path(__file__).resolve().parent.parent.name)
        # Test directories dominate early results for NL queries (verified in
        # end-to-end runs); exclude them by default, opt back in via env.
        import os as _os
        if _os.environ.get("DSH_CODEGRAPH_INCLUDE_TESTS", "0") != "1":
            _indexer._IGNORE_DIRS.update({"tests", "test", "__tests__", "__test__"})
        import codegraph_rag.search as _search
        _search.SearchEngine._get_dynamic_weights = _nl_aware_dynamic_weights
        import re as _relation_re

        _RELATION_CALLERS = _relation_re.compile(
            r"(?:who\s+calls?|callers?\s+of|referenced\s+by)\s+`?([A-Za-z_][A-Za-z0-9_]*)`?",
            _relation_re.IGNORECASE,
        )
        _RELATION_CALLEES = _relation_re.compile(
            r"(?:callees?\s+of|what\s+does\s+([A-Za-z_][A-Za-z0-9_]*)\s+call)",
            _relation_re.IGNORECASE,
        )

        def _relation_results(self, query: str, top_k: int):
            """Route explicit relation queries straight to the call graph.

            The engine's stock pipeline only folds 1-hop neighbors into symbol
            results; a "who calls X" query therefore ranks the definition
            itself first. Directing the intent to callers()/callees() returns
            the actual relation owners. Routing requires an EXACT graph node:
            the engine's fuzzy fallback resolves unrelated prefixes (parse ->
            parseArguments) and returns wrong owners, verified in the 20-task
            run.
            """
            graph = self._call_graph

            match = _RELATION_CALLERS.search(query)
            if match:
                symbol = match.group(1)
                resolved = _resolve_graph_node(graph, symbol)
                if resolved is not None:
                    hits = self._graph_engine.callers(resolved, depth=1)
                    if hits:
                        return hits[:top_k]
                return None  # exact node absent: normal search handles it
            match = _RELATION_CALLEES.search(query)
            if match:
                symbol = match.group(1)
                resolved = _resolve_graph_node(graph, symbol)
                if resolved is not None:
                    hits = self._graph_engine.callees(resolved, depth=1)
                    if hits:
                        # Cross-package same-name guard: the call graph can
                        # resolve a bare call (JSON.parse, parse(...)) onto a
                        # same-named node in another package; callee answers
                        # that live entirely outside the queried symbol's own
                        # package are treated as noise and dropped (verified:
                        # parseArguments -> api/gateway parse).
                        sym_file = None
                        try:
                            rows = self._storage.search_symbols_fts(symbol, limit=1)
                            if rows:
                                sym_file = rows[0][1]
                        except Exception:  # noqa: BLE001 - engine internals
                            sym_file = None
                        if sym_file is not None:
                            import os as _os2
                            pkg_root = _os2.path.dirname(sym_file)
                            kept = [h for h in hits if _os2.path.dirname(h.file_path) == pkg_root
                                    or h.file_path.startswith(pkg_root + _os2.sep)]
                            if kept:
                                return kept[:top_k]
                            return None  # all cross-package: likely noise
                        return hits[:top_k]
                return None
            return None

        _original_search = _search.SearchEngine.search

        def _relation_aware_search(self, query: str, **kwargs):
            top_k = kwargs.get("top_k") or self._config.search.default_top_k
            direct = _relation_results(self, query, top_k)
            if direct is not None:
                return direct
            return _normalized_search(self, query, **kwargs)

        _search.SearchEngine.search = _relation_aware_search

        def _normalized_search(self, query: str, **kwargs):
            # camelCase/PascalCase words inside multi-word queries match poorly
            # in BM25; append their space-separated terms while KEEPING the
            # original tokens: the graph channel extracts symbols from the
            # query text, so a relation query like "who calls executeToolCalls"
            # must still carry the intact identifier (verified end-to-end).
            import re as _re
            if _re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", query.strip()):
                hits = _original_search(self, query, **kwargs)
                if hits:
                    return hits
                # Exact lookup returned nothing: retry with the identifier
                # split into words (sessionProjection -> session Projection),
                # which the multi-word path matches far better (verified).
                split = _re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", query)
                if split != query:
                    return _original_search(self, split, **kwargs)
                return hits
            augmented = query
            for token in _re.findall(r"[a-z0-9]+(?:[A-Z][a-z0-9]+)+", query):
                split = _re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", token)
                if split != token:
                    augmented += " " + split
            return _original_search(self, augmented, **kwargs)

        return True
    except Exception as error:  # noqa: BLE001 - engine absent: keep the bridge loadable
        print(f"[codegraph bridge] engine patches not applied: {error}", file=sys.stderr)
        return False


_ENGINE_PATCHED = _install_engine_patches()
# ── index progress & status (shared with the background index thread) ──

_PROGRESS_LOCK = threading.Lock()
_PROGRESS: dict = {
    "phase": "idle",          # discover | parse | embed | done
    "files_done": 0,
    "files_total": 0,
}
_INDEX_STATE = "idle"         # idle | indexing | ready | error
_LAST_STATS: dict | None = None
_LAST_INDEXED_AT: float | None = None
_INDEX_ERROR: str | None = None


def _install_progress_patches() -> bool:
    """Track per-file indexing progress without touching engine sources.

    The engine's index_workspace loops discover -> parse each file -> embed
    batches; wrapping its per-file hook and batch embedder lets status requests
    report live progress during the first (slow) full build.
    """
    try:
        import codegraph_rag.indexer as _indexer

        _orig_discover = _indexer.CodeGraphIndexer._discover_files

        def _tracked_discover(self, root):
            files = _orig_discover(self, root)
            with _PROGRESS_LOCK:
                _PROGRESS["phase"] = "discover"
                _PROGRESS["files_total"] = len(files)
                _PROGRESS["files_done"] = 0
            return files

        _indexer.CodeGraphIndexer._discover_files = _tracked_discover

        _orig_index_file = _indexer.CodeGraphIndexer._index_file

        def _tracked_index_file(self, file_path):
            result = _orig_index_file(self, file_path)
            with _PROGRESS_LOCK:
                _PROGRESS["phase"] = "parse"
                _PROGRESS["files_done"] += 1
            return result

        _indexer.CodeGraphIndexer._index_file = _tracked_index_file

        _orig_embed = _indexer.CodeGraphIndexer.embed_files_incremental

        def _tracked_embed(self, file_paths, **kwargs):
            with _PROGRESS_LOCK:
                _PROGRESS["phase"] = "embed"
            return _orig_embed(self, file_paths, **kwargs)

        _indexer.CodeGraphIndexer.embed_files_incremental = _tracked_embed
        return True
    except Exception as error:  # noqa: BLE001 - engine absent: keep the bridge loadable
        print(f"[codegraph bridge] progress patches not applied: {error}", file=sys.stderr)
        return False


_PROGRESS_PATCHED = _install_progress_patches()



def _install_incremental_patch() -> bool:
    """File-level incremental indexing: skip parse for files whose mtime/size
    are unchanged since the last build (persisted snapshot), so a process
    restart reuses the previous index instead of re-parsing every file. The
    engine already caches vectors per content hash; this closes the parse gap.

    The engine's CallGraph is memory-only and its calls have no table, so the
    patch persists call edges in its own `bridge_calls` table and rebuilds the
    indexer's `_last_symbols`/`_last_calls` from the database after every
    build — a restart with unchanged files gets the FULL graph, not just the
    delta. Coverage stats are read live from the database.
    """
    try:
        import codegraph_rag.indexer as _indexer
        import json as _json
        import os as _os
        import pathlib as _pathlib

        def _incremental_index_workspace(self, workspace_root=None):
            root = _pathlib.Path(workspace_root or self._config.index.workspace_root or ".")
            if not root.is_absolute():
                root = _pathlib.Path.cwd() / root
            persist = _pathlib.Path(self._config.storage.persist_directory)
            meta_path = persist / "file-snapshot.json"
            snapshot = {}
            if meta_path.exists():
                try:
                    snapshot = _json.loads(meta_path.read_text(encoding="utf-8"))
                except Exception:  # noqa: BLE001 - corrupted snapshot: full rebuild
                    snapshot = {}

            source_files = self._discover_files(root)
            removed_files = self._remove_stale_indexed_files(root, source_files)

            conn = self._storage._conn  # noqa: SLF001 - engine-internal live connection
            conn.execute(
                "CREATE TABLE IF NOT EXISTS bridge_calls ("
                "caller TEXT NOT NULL, callee TEXT NOT NULL, call_site TEXT NOT NULL, "
                "call_type TEXT NOT NULL, context TEXT, condition TEXT, "
                "in_loop INTEGER NOT NULL DEFAULT 0, file_path TEXT NOT NULL, "
                "PRIMARY KEY (caller, callee, call_site))"
            )

            next_snapshot = {}
            changed_files = []
            for file_path in source_files:
                key = str(file_path)
                try:
                    st = _os.stat(file_path)
                    sig = [st.st_mtime_ns, st.st_size]
                except OSError:
                    sig = None
                next_snapshot[key] = sig
                if snapshot.get(key) != sig:
                    changed_files.append(file_path)

            for file_path in changed_files:
                try:
                    _chunks, _symbols, calls = self._index_file(file_path)
                except Exception as error:  # noqa: BLE001 - one bad file never stops the build
                    _indexer.logger.error(f"Failed to index {file_path}: {error}")
                    continue
                abs_path = str(file_path)
                conn.execute("DELETE FROM bridge_calls WHERE file_path = ?", (abs_path,))
                for call in calls:
                    conn.execute(
                        "INSERT OR REPLACE INTO bridge_calls "
                        "(caller, callee, call_site, call_type, context, condition, in_loop, file_path) "
                        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                        (call.caller, call.callee, call.call_site, call.call_type.value,
                         call.context, call.condition, 1 if call.in_loop else 0, abs_path),
                    )
            if changed_files:
                # Make the edges durable for other connections (the engine
                # connection runs WAL without autocommit).
                conn.commit()
            if changed_files:
                self.embed_files_incremental(changed_files)

            # Drop edges for files the workspace no longer contains (the engine
            # reports only a stale count, so reconcile from the live table).
            try:
                alive = {str(f).casefold() for f in source_files}
                known = [r[0] for r in conn.execute("SELECT DISTINCT file_path FROM bridge_calls")]
                for stale in known:
                    if stale.casefold() not in alive:
                        conn.execute("DELETE FROM bridge_calls WHERE file_path = ?", (stale,))
                conn.commit()
            except Exception:  # noqa: BLE001 - edge cleanup is best-effort
                pass

            # Rebuild the in-memory CallGraph inputs from the database so a
            # restart with unchanged files still gets the FULL graph.
            try:
                from codegraph_rag.models import CallEdge, CallType, SymbolIndex, SymbolType

                def _symbol_type(value: str):
                    try:
                        return SymbolType(value)
                    except ValueError:
                        return SymbolType.FUNCTION

                def _call_type(value: str):
                    try:
                        return CallType(value)
                    except ValueError:
                        return CallType.DIRECT

                self._last_symbols = [
                    SymbolIndex(name=r[0], qualified_name=r[1], symbol_type=_symbol_type(r[2]),
                                file_path=r[3], line_number=r[4] or 0, signature=r[5], return_type=r[6])
                    for r in conn.execute(
                        "SELECT name, qualified_name, symbol_type, file_path, line_number, signature, return_type FROM symbols"
                    )
                ]
                self._last_calls = [
                    CallEdge(caller=r[0], callee=r[1], call_site=r[2], call_type=_call_type(r[3]),
                             context=r[4], condition=r[5], in_loop=bool(r[6]))
                    for r in conn.execute(
                        "SELECT caller, callee, call_site, call_type, context, condition, in_loop FROM bridge_calls"
                    )
                ]
            except Exception as error:  # noqa: BLE001 - graph degrades, never crashes the build
                _indexer.logger.error(f"CallGraph rebuild from database failed: {error}")
                self._last_symbols = []
                self._last_calls = []

            # Real coverage from the live database (vectors included; the vec0
            # tables count on the engine's already-loaded extension connection).
            counts = {"chunks": 0, "symbols": 0, "calls": 0, "code": 0, "doc": 0}
            try:
                counts["chunks"] = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
                counts["symbols"] = conn.execute("SELECT COUNT(*) FROM symbols").fetchone()[0]
                counts["calls"] = conn.execute("SELECT COUNT(*) FROM bridge_calls").fetchone()[0]
                try:
                    counts["code"] = conn.execute("SELECT COUNT(*) FROM chunk_embeddings").fetchone()[0]
                    counts["doc"] = conn.execute("SELECT COUNT(*) FROM chunk_doc_embeddings").fetchone()[0]
                except Exception:  # noqa: BLE001 - vec0 unavailable: fall back to the cache ledger
                    counts["code"] = conn.execute("SELECT COUNT(*) FROM chunk_embedding_cache").fetchone()[0]
                    counts["doc"] = counts["code"]
            except Exception:  # noqa: BLE001 - stats degrade to deltas, never crash the build
                pass

            try:
                tmp = meta_path.with_suffix(".json.tmp")
                tmp.write_text(_json.dumps(next_snapshot), encoding="utf-8")
                tmp.replace(meta_path)
            except Exception:  # noqa: BLE001 - snapshot loss only costs a rebuild
                pass

            return {
                "files": len(source_files),
                "chunks": counts["chunks"],
                "symbols": counts["symbols"],
                "calls": counts["calls"],
                "code_embeddings": counts["code"],
                "doc_embeddings": counts["doc"],
                "removed_files": removed_files,
            }

        _indexer.CodeGraphIndexer.index_workspace = _incremental_index_workspace
        return True
    except Exception as error:  # noqa: BLE001 - engine absent: keep the bridge loadable
        print(f"[codegraph bridge] incremental patch not applied: {error}", file=sys.stderr)
        return False


_INC_PATCHED = _install_incremental_patch()


def _load_rag(workspace: str, index_dir: str, provider: str, model_name: str):
    from codegraph_rag.api import CodeGraphRAG
    from codegraph_rag.config import CodeGraphConfig

    config = CodeGraphConfig(enabled=True)
    config.embedding.provider = None if provider == "none" else provider
    if provider != "none":
        config.embedding.model_name = model_name
    config.storage.persist_directory = index_dir
    # Indexing is explicit (bridge `index`) and runs on a background thread
    # so status queries stay responsive during the first slow build.
    return CodeGraphRAG(workspace, config=config, auto_index=False)


class Bridge:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._rag: Any = None
        self._index_thread: threading.Thread | None = None
        self._workspace: str | None = None
        self._index_dir: str | None = None
        self._embedding_provider: str | None = None
        self._embedding_model: str | None = None
        self._reindex_count = 0
        self._last_reindexed_at: float | None = None

    def dispatch(self, method: str, params: dict) -> Any:
        with self._lock:
            if method == "ping":
                return {"ok": True}
            if method == "init":
                if self._rag is not None:
                    self._wait_index_idle()
                    self._rag.close()
                # New workspace: reset module-level status; the previous
                # workspace's ready/stats must not leak into the new one.
                global _INDEX_STATE, _LAST_STATS, _LAST_INDEXED_AT, _INDEX_ERROR
                with _PROGRESS_LOCK:
                    _INDEX_STATE = "idle"
                    _LAST_STATS = None
                    _LAST_INDEXED_AT = None
                    _INDEX_ERROR = None
                    _PROGRESS.update(phase="idle", files_done=0, files_total=0)
                self._rag = _load_rag(
                    params["workspace"],
                    params["indexDir"],
                    params.get("provider", "none"),
                    params.get("modelName", "jinaai/jina-embeddings-v2-base-code"),
                )
                self._workspace = params["workspace"]
                self._index_dir = params["indexDir"]
                self._embedding_provider = params.get("provider", "none")
                self._embedding_model = params.get("modelName", "jinaai/jina-embeddings-v2-base-code")
                self._reindex_count = 0
                self._last_reindexed_at = None
                return {"ok": True}
            rag = self._rag
            if rag is None:
                raise RuntimeError("codegraph bridge not initialized")
            if method == "index":
                self._start_index(rag)
                return {"started": True}
            if method == "status":
                # Ambient warm-start: any status read (card poll, tool call)
                # kicks off the first build, so a cold index cannot strand a
                # search behind a trigger nobody knows about. The state flips
                # to "indexing" synchronously, so the very first status read
                # already reports the build running.
                with _PROGRESS_LOCK:
                    cold = _INDEX_STATE == "idle" and self._rag is not None
                if cold:
                    self._start_index(rag)
                return self._status()
            if method == "search":
                self._require_ready()
                results = rag.search(
                    params["query"],
                    top_k=int(params.get("topK", 10)),
                    active_file=params.get("activeFile"),
                    language=params.get("language"),
                    allow_cross_language=bool(params.get("allowCrossLanguage", False)),
                )
                return [_to_dict(r) for r in results]
            if method == "reindex":
                self._require_ready()
                result = rag.reindex_file(params["file"])
                self._reindex_count += 1
                self._last_reindexed_at = time.time()
                return result
            if method == "impact":
                self._require_ready()
                return self._impact(rag, params.get("symbol", ""))
            if method == "close":
                self._wait_index_idle()
                if self._index_thread is not None and self._index_thread.is_alive():
                    # The background build still owns the engine; the host kills
                    # the child process, so skip the graceful close entirely.
                    self._rag = None
                    return {"ok": True}
                rag.close()
                self._rag = None
                return {"ok": True}
            raise RuntimeError("unknown method: " + method)

    def _start_index(self, rag: Any) -> None:
        """Start a full index on a background thread unless one is running."""
        global _INDEX_STATE, _INDEX_ERROR
        with _PROGRESS_LOCK:
            if _INDEX_STATE == "indexing" and self._index_thread is not None:
                return
            _PROGRESS.update(phase="discover", files_done=0, files_total=0)
            _INDEX_STATE = "indexing"
            _INDEX_ERROR = None

        def _run() -> None:
            global _LAST_STATS, _LAST_INDEXED_AT, _INDEX_STATE, _INDEX_ERROR
            try:
                stats = rag.index()
            except Exception as error:  # noqa: BLE001 - boundary: report to host
                with _PROGRESS_LOCK:
                    _INDEX_STATE = "error"
                    _INDEX_ERROR = str(error)
                return
            with _PROGRESS_LOCK:
                _LAST_STATS = stats
                _LAST_INDEXED_AT = time.time()
                _PROGRESS["phase"] = "done"
                _INDEX_STATE = "ready"

        self._index_thread = threading.Thread(target=_run, name="codegraph-index", daemon=True)
        self._index_thread.start()

    def _status(self) -> dict:
        """Snapshot of index state, live progress, and last completed stats."""
        with _PROGRESS_LOCK:
            progress = {
                "phase": _PROGRESS["phase"],
                "filesDone": _PROGRESS["files_done"],
                "filesTotal": _PROGRESS["files_total"],
            }
            stats = _LAST_STATS
            if stats is not None:
                stats = {
                    "files": stats["files"],
                    "chunks": stats["chunks"],
                    "symbols": stats["symbols"],
                    "calls": stats["calls"],
                    "codeEmbeddings": stats.get("code_embeddings", 0),
                    "docEmbeddings": stats.get("doc_embeddings", 0),
                }
            return {
                "initialized": self._rag is not None,
                "state": _INDEX_STATE,
                "progress": progress,
                "stats": stats,
                "lastIndexedAt": _LAST_INDEXED_AT,
                "lastError": _INDEX_ERROR,
                "workspace": self._workspace,
                "indexDir": self._index_dir,
                "embeddingProvider": self._embedding_provider,
                "modelName": self._embedding_model,
                "reindexCount": self._reindex_count,
                "lastReindexedAt": self._last_reindexed_at,
                "alive": self._rag is not None,
            }

    def _require_ready(self) -> None:
        """Fail a data request while the first index has not finished."""
        with _PROGRESS_LOCK:
            state = _INDEX_STATE
            progress = dict(_PROGRESS)
        if state == "indexing":
            raise RuntimeError(
                f"codegraph index building ({progress['files_done']}/{progress['files_total']} files, "
                f"phase={progress['phase']}); query codegraph_index_status for progress and retry shortly"
            )
        if state == "error":
            raise RuntimeError(f"codegraph index failed: {_INDEX_ERROR}")
        if state == "idle":
            # Never indexed: kick off the first build and tell the caller.
            rag = self._rag
            if rag is not None:
                self._start_index(rag)
            raise RuntimeError(
                "codegraph index not built yet; first index started, query "
                "codegraph_index_status for progress and retry shortly"
            )

    def _wait_index_idle(self) -> None:
        """Join a running index thread so a re-init or close sees a stable engine."""
        thread = self._index_thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=30)

    def _impact(self, rag: Any, symbol: str) -> dict:
        """Blast-radius of changing one symbol: direct (1-hop) callers and
        callees with call sites, plus the full-depth affected-file summary.

        The engine's full-depth BFS can return thousands of nodes for a hot
        symbol (executeToolCalls -> 3000+); listing them is noise. Direct
        neighbors are the actionable set (update these call sites), while the
        totals give the scale of the full transitive blast radius.
        """
        symbol = symbol.strip()
        if not symbol:
            raise RuntimeError("impact requires a symbol")
        graph = rag.call_graph
        resolved = _resolve_graph_node(graph, symbol)
        if resolved is None:
            return {
                "symbol": symbol,
                "resolved": None,
                "directCallers": {"items": [], "total": 0},
                "directCallees": {"items": [], "total": 0},
                "affectedFiles": {"items": [], "total": 0},
                "affectedCount": 0,
            }
        engine = rag.graph_engine

        def _short(name: str) -> str:
            # Engine nodes are qualified (file.beta.normalize_text); the model
            # reasons about bare symbol names, so strip the path prefix.
            return name.rsplit(".", 1)[-1]

        def _cap_symbols(items: list, limit: int = 50) -> dict:
            short = [_short(item) for item in items]
            if len(short) <= limit:
                return {"items": short, "total": len(short)}
            return {"items": short[:limit], "total": len(short), "truncated": True}

        def _cap_files(items: list, limit: int = 50) -> dict:
            root = self._workspace or ""
            rel = []
            for item in items:
                p = str(item)
                # The init workspace arrives with forward slashes while engine
                # file paths use backslashes on Windows; normalize both sides
                # before the prefix comparison (verified in the real run).
                if root:
                    r = root.replace("\\", "/")
                    q = p.replace("\\", "/")
                    if q.startswith(r):
                        p = q[len(r):].lstrip("/")
                rel.append(p)
            if len(rel) <= limit:
                return {"items": rel, "total": len(rel)}
            return {"items": rel[:limit], "total": len(rel), "truncated": True}

        direct = {"callers": [], "callees": []}
        try:
            direct["callers"] = engine.callers(resolved, depth=1)
            direct["callees"] = engine.callees(resolved, depth=1)
        except Exception:  # noqa: BLE001 - engine internals; totals still report
            pass

        data = engine.impact(resolved)
        return {
            "symbol": data.get("symbol", resolved),
            "resolved": resolved,
            "directCallers": _cap_symbols([c.symbol_name if getattr(c, "symbol_name", None) else str(c) for c in direct["callers"]]),
            "directCallees": _cap_symbols([c.symbol_name if getattr(c, "symbol_name", None) else str(c) for c in direct["callees"]]),
            "affectedFiles": _cap_files(data.get("affected_files", [])),
            "affectedCount": data.get("affected_count", 0),
        }

def main() -> None:
    bridge = Bridge()
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            request = json.loads(line)
        except json.JSONDecodeError:
            continue
        request_id = request.get("id")
        method = request.get("method", "")
        params = request.get("params") or {}
        try:
            result = bridge.dispatch(method, params)
            sys.stdout.write(json.dumps({"id": request_id, "result": result}) + "\n")
        except Exception as error:  # noqa: BLE001 - boundary: report to host, keep serving
            sys.stdout.write(
                json.dumps({"id": request_id, "error": {"message": str(error)}}) + "\n"
            )
        sys.stdout.flush()


if __name__ == "__main__":
    main()