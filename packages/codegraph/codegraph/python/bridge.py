#!/usr/bin/env python3
"""CodeGraph stdio JSON-RPC bridge for the dsh codegraph tool.

Line-delimited JSON over stdin/stdout: request lines {"id", "method",
"params"} in, response lines {"id", "result" | "error"} out. One persistent
bridge process serves MANY workspaces: each workspace gets its own engine
instance, index thread, and status bookkeeping, so switching projects never
tears down another project's engine or progress. Embedding models are shared
process-wide (one provider instance, lock-serialized) so N workspaces do not
load the model N times.

Methods: ping / init / index / reindex / search / status / impact / close.
Every workspace-scoped method takes a `workspace` param (init also takes
indexDir / provider / modelName). Indexing runs on a background thread per
workspace so `status` can report progress while a first full build is in
flight; search requests during an index raise a clear error instead of
blocking the bridge.
"""

from __future__ import annotations

import json
import sys
import threading
import time
from typing import Any


def _lower_process_priority() -> None:
    """Windows: run the bridge below normal priority.

    Full rebuilds parse and embed every file; without this the indexing
    process can starve the interactive session (observed as system-wide
    lag during concurrent builds). Below-normal keeps the engine warm and
    responsive while other programs stay smooth.
    """
    try:
        import ctypes
        BELOW_NORMAL_PRIORITY_CLASS = 0x00004000
        kernel32 = ctypes.windll.kernel32
        # GetCurrentProcess returns the pseudo-handle -1; ctypes must treat
        # it as a pointer-sized value or SetPriorityClass sees a truncated
        # handle and fails silently.
        kernel32.GetCurrentProcess.restype = ctypes.c_void_p
        kernel32.SetPriorityClass.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), BELOW_NORMAL_PRIORITY_CLASS)
    except Exception:  # noqa: BLE001 - priority is best-effort
        pass


def _limit_torch_threads(threads: int = 4) -> None:
    """Cap torch's CPU thread pool.

    Embedding runs on the GPU, but tokenization and batch assembly still
    use torch's CPU threads; capping them leaves headroom for the rest of
    the system instead of letting the pool grab every logical core.
    """
    try:
        import torch
        torch.set_num_threads(threads)
    except Exception:  # noqa: BLE001 - torch absent: nothing to cap
        pass


def _configure_cuda_memory() -> None:
    """Bound the engine's GPU footprint so other models fit on the card.

    Embedding peaks around 1.3GB plus the ~1.7GB model (measured on a
    16GB card); the process-wide memory fraction caps the engine no
    matter what the allocator does, and the allocator conf releases
    cached blocks once usage crosses the threshold so idle residency
    stays low instead of holding several GB. Tunable via
    DSH_CODEGRAPH_GPU_MEM_FRACTION (default 0.2 = 20% of the card, which
    leaves ~13GB free for other models on a 16GB card).
    """
    try:
        import os as _os
        # Must be set before the first torch import in this process.
        _os.environ.setdefault(
            "PYTORCH_CUDA_ALLOC_CONF",
            "garbage_collection_threshold:0.5,max_split_size_mb:128",
        )
        import torch
        if not torch.cuda.is_available():
            return
        fraction = float(_os.environ.get("DSH_CODEGRAPH_GPU_MEM_FRACTION", "0.2"))
        torch.cuda.set_per_process_memory_fraction(fraction)
    except Exception:  # noqa: BLE001 - GPU tuning is best-effort
        pass


_lower_process_priority()
_limit_torch_threads()
_configure_cuda_memory()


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

# Self-isolation: this bridge's own source dirs (python/ and src/ under the
# package root), excluded by absolute path prefix rather than by directory
# name. A name-based exclusion (adding "codegraph" to the engine's
# _IGNORE_DIRS) would wrongly exclude any user directory named "codegraph",
# and a whole-package-root exclusion would hide the fixtures/ sample workspace
# the integration tests index. Only the bridge's own source pollutes results:
# its patch strings contain symbol names that would otherwise hit bridge.py
# first (verified: sessionProjection -> bridge.py).
import pathlib as _pathlib

_PKG_ROOT = str(_pathlib.Path(__file__).resolve().parent.parent)
_SELF_ISOLATION_DIRS = ("python", "src")


def _is_self_excluded(abs_path: str) -> bool:
    """Whether a path is this bridge's own source (self-isolation)."""
    p = _os.path.normpath(abs_path)
    for sub in _SELF_ISOLATION_DIRS:
        root = _os.path.normpath(_os.path.join(_PKG_ROOT, sub))
        if p == root or p.startswith(root + _os.sep):
            return True
    return False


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
        # Self-isolation (this bridge's own source dirs) is applied by absolute
        # path prefix in _tracked_discover and _is_ignored_path, not here by
        # directory name, so a user dir named "codegraph" is not excluded.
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


def _install_tsx_grammar_patch() -> bool:
    """Parse .tsx/.jsx files with the JSX-capable tree-sitter grammar.

    The engine's _get_language maps both .ts and .tsx to the plain TypeScript
    grammar (language_typescript), which cannot parse JSX. A .tsx file whose
    JSX sits in a top-level construct (a const of JSX values, a component's
    return) yields a parse ERROR that swallows the declarations after it, so
    symbol/call extraction returns empty and the file's call edges never enter
    the graph (verified: GenericToolCard.tsx -> 0 symbols, 0 calls). This patch
    re-parses .tsx/.jsx files with language_tsx (the only JSX-capable grammar
    available) and reuses the engine's generic extractors, so JSX components
    contribute their symbols and calls. The indexer binds extract_symbols /
    extract_calls by name (from ... import), so both the symbol_extractor and
    indexer module references are replaced.
    """
    try:
        import codegraph_rag.symbol_extractor as _se
        import codegraph_rag.indexer as _indexer
        if not _se._TS_AVAILABLE:
            return False
        import tree_sitter_typescript as _tst
        from tree_sitter import Language as _Language

        _tsx_grammar = _Language(_tst.language_tsx())

        def _parse_jsx(content: str):
            source_bytes = content.encode("utf-8")
            parser = _se.Parser()
            parser.language = _tsx_grammar
            return parser.parse(source_bytes), source_bytes

        def _is_jsx_file(file_path: str, language: str) -> bool:
            return language in {"typescript", "javascript"} and file_path.lower().endswith((".tsx", ".jsx"))

        _orig_symbols = _se.extract_symbols
        _orig_calls = _se.extract_calls

        def _tsx_aware_symbols(file_path: str, content: str, language: str):
            if _is_jsx_file(file_path, language):
                tree, source_bytes = _parse_jsx(content)
                if tree is None:
                    return []
                return _se._extract_generic_symbols(tree, source_bytes, file_path, language)
            return _orig_symbols(file_path, content, language)

        def _tsx_aware_calls(file_path: str, content: str, language: str, symbols):
            if _is_jsx_file(file_path, language):
                tree, source_bytes = _parse_jsx(content)
                if tree is None:
                    return []
                return _se._extract_generic_calls(tree, source_bytes, file_path, language, symbols)
            return _orig_calls(file_path, content, language, symbols)

        # Replace both the symbol_extractor module attributes and the indexer's
        # by-name bindings (the indexer calls them through its own namespace).
        _se.extract_symbols = _tsx_aware_symbols
        _se.extract_calls = _tsx_aware_calls
        _indexer.extract_symbols = _tsx_aware_symbols
        _indexer.extract_calls = _tsx_aware_calls
        return True
    except Exception as error:  # noqa: BLE001 - engine absent: keep the bridge loadable
        print(f"[codegraph bridge] tsx grammar patch not applied: {error}", file=sys.stderr)
        return False


_TSGRAMMAR_PATCHED = _install_tsx_grammar_patch()


def _install_function_like_patch() -> bool:
    """Recognize wrapped component definitions as symbols.

    The engine's _is_function_like_variable only treats a variable_declarator
    as a symbol when its value is a direct arrow_function or function_expression.
    A component defined as `export const X = memo(function X() {...})` (or
    forwardRef(...)) has a call_expression value, so it is not recognized and
    its symbol is missing from the graph. This patch extends the check to also
    accept a call_expression whose argument is a function (the memo/forwardRef
    wrapper pattern). It only adds recognition, never removes it.
    """
    try:
        import codegraph_rag.symbol_extractor as _se
        _orig = _se._is_function_like_variable

        def _patched(node: object) -> bool:
            if _orig(node):
                return True
            if node.type != "variable_declarator":
                return False
            value = _se._child(node, "value")
            if value is None or value.type != "call_expression":
                return False
            args = _se._child(value, "arguments")
            if args is None:
                return False
            return any(arg.type in {"arrow_function", "function_expression"} for arg in args.children)

        _se._is_function_like_variable = _patched
        return True
    except Exception as error:  # noqa: BLE001 - engine absent: keep the bridge loadable
        print(f"[codegraph bridge] function-like patch not applied: {error}", file=sys.stderr)
        return False


_FUNCTIONLIKE_PATCHED = _install_function_like_patch()


def _is_ignored_path(abs_path: str) -> bool:
    """Whether a file sits under an engine-ignored directory.

    Mirrors the indexer's _discover_files rules (directory names in the
    engine's _IGNORE_DIRS) plus the bridge's own self-isolation (its source
    dirs, by absolute path prefix), so single-file reindexes stay consistent
    with full builds: a file the full build would skip must not be written
    back by reindex.
    """
    if _is_self_excluded(abs_path):
        return True
    try:
        from codegraph_rag import indexer as _idx
        ignored = getattr(_idx, "_IGNORE_DIRS", None) or set()
    except Exception:  # noqa: BLE001 - engine absent: nothing is ignored
        ignored = set()
    if not ignored:
        return False
    return any(part in ignored for part in _os.path.normpath(abs_path).split(_os.sep))


def _apply_active_file_bias(results, active_file: str):
    """Soft-bias search results toward the active file without hard-filtering.

    The engine's stock active_file routing hard-filters every channel to the
    active file's language, which zeros out results when the query's natural
    matches live in another language (verified: a .py active file + a query
    whose matches are .ts returns nothing). A soft boost keeps the full
    candidate pool and merely re-ranks it: exact-file matches get a strong
    boost, same-directory matches a moderate one.
    """
    if not active_file or not results:
        return results
    active_norm = _os.path.normpath(active_file)
    active_dir = _os.path.dirname(active_norm)
    for r in results:
        fp = _os.path.normpath(r.file_path)
        if fp == active_norm:
            r.score += 0.5
        elif active_dir and _os.path.dirname(fp) == active_dir:
            r.score += 0.2
    results.sort(key=lambda r: r.score, reverse=True)
    return results


# ── shared embedding provider (one model instance per process) ──

_SHARED_PROVIDER_STATE = {"key": None, "provider": None, "lock": threading.Lock()}


def _install_shared_provider_patch() -> bool:
    """Share ONE embedding provider across every workspace engine.

    Each engine constructs its own EmbeddingCache via create_provider, and a
    fresh provider reloads the model — memory per workspace. This patch
    replaces the factory with a process-wide singleton (keyed by provider +
    model) wrapped in a lock, because workspace engines embed from their own
    index threads.
    """
    try:
        import codegraph_rag.embedding as _embedding

        class _LockedProvider:
            def __init__(self, inner: Any) -> None:
                self._inner = inner
                self._lock = threading.Lock()

            @property
            def dimension(self) -> int:
                return self._inner.dimension

            def embed(self, text: str):
                with self._lock:
                    return self._inner.embed(text)

            def embed_batch(self, texts: list[str]):
                with self._lock:
                    return self._inner.embed_batch(texts)

        _orig_create = _embedding.create_provider

        def _shared_create(config):
            if config.provider is None:
                return None
            key = (config.provider, config.model_name)
            with _SHARED_PROVIDER_STATE["lock"]:
                if _SHARED_PROVIDER_STATE["key"] != key:
                    inner = _orig_create(config)
                    _SHARED_PROVIDER_STATE["provider"] = _LockedProvider(inner) if inner is not None else None
                    _SHARED_PROVIDER_STATE["key"] = key
                return _SHARED_PROVIDER_STATE["provider"]

        _embedding.create_provider = _shared_create
        # The engine binds `create_provider` by name at import time
        # (`from .embedding import create_provider`), so the shared factory must
        # also replace the binding the indexer actually calls.
        import codegraph_rag.indexer as _indexer
        _indexer.create_provider = _shared_create
        return True
    except Exception as error:  # noqa: BLE001 - engine absent: keep the bridge loadable
        print(f"[codegraph bridge] shared provider patch not applied: {error}", file=sys.stderr)
        return False


_SHARED_PROVIDER_PATCHED = _install_shared_provider_patch()


def _install_progress_patches() -> bool:
    """Track per-file indexing progress without touching engine sources.

    The engine's index_workspace loops discover -> parse each file -> embed
    batches; wrapping its per-file hook and batch embedder lets status requests
    report live progress during the first (slow) full build. Progress is stored
    ON THE INDEXER INSTANCE (set by WorkspaceEngine.load_rag), so parallel
    builds in different workspaces never overwrite each other's numbers.
    """
    try:
        import codegraph_rag.indexer as _indexer

        _orig_discover = _indexer.CodeGraphIndexer._discover_files

        def _tracked_discover(self, root):
            files = _orig_discover(self, root)
            # Self-isolation: drop this bridge's own source (by absolute path
            # prefix), so its patch strings never hit bridge.py first.
            files = [f for f in files if not _is_self_excluded(str(f))]
            progress = getattr(self, "_bridge_progress", None)
            if progress is None:
                progress = {"phase": "idle", "files_done": 0, "files_total": 0}
                self._bridge_progress = progress
                self._bridge_progress_lock = threading.Lock()
            with self._bridge_progress_lock:
                progress["phase"] = "discover"
                progress["files_total"] = len(files)
                progress["files_done"] = 0
            return files

        _indexer.CodeGraphIndexer._discover_files = _tracked_discover

        _orig_index_file = _indexer.CodeGraphIndexer._index_file

        def _tracked_index_file(self, file_path):
            result = _orig_index_file(self, file_path)
            progress = getattr(self, "_bridge_progress", None)
            lock = getattr(self, "_bridge_progress_lock", None)
            if progress is not None and lock is not None:
                with lock:
                    progress["phase"] = "parse"
                    progress["files_done"] += 1
            return result

        _indexer.CodeGraphIndexer._index_file = _tracked_index_file

        _orig_embed = _indexer.CodeGraphIndexer.embed_files_incremental

        def _tracked_embed(self, file_paths, **kwargs):
            progress = getattr(self, "_bridge_progress", None)
            lock = getattr(self, "_bridge_progress_lock", None)
            if progress is not None and lock is not None:
                with lock:
                    progress["phase"] = "embed"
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
            sigs = {}
            for file_path in source_files:
                key = str(file_path)
                try:
                    st = _os.stat(file_path)
                    sig = [st.st_mtime_ns, st.st_size]
                except OSError:
                    sig = None
                sigs[key] = sig
                if snapshot.get(key) != sig:
                    changed_files.append(file_path)
                else:
                    # Unchanged since the last build: carry the signature
                    # forward so the file is not re-parsed.
                    next_snapshot[key] = sig

            for file_path in changed_files:
                key = str(file_path)
                try:
                    _chunks, _symbols, calls = self._index_file(file_path)
                except Exception as error:  # noqa: BLE001 - one bad file never stops the build
                    _indexer.logger.error(f"Failed to index {file_path}: {error}")
                    # Do NOT record the signature: a file that failed to index
                    # is retried on the next build instead of being skipped
                    # forever (a recorded signature would mark it unchanged).
                    continue
                next_snapshot[key] = sigs[key]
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
    # per workspace so status queries stay responsive during a slow build.
    return CodeGraphRAG(workspace, config=config, auto_index=False)


class WorkspaceEngine:
    """One workspace's engine instance, index thread, and status bookkeeping.

    Each workspace owns its state machine (idle -> indexing -> ready | error),
    progress counters, stats, and incremental-rebuild counters, so parallel
    projects never overwrite each other. The embedding provider is process-wide
    shared (see _install_shared_provider_patch).
    """

    def __init__(self, workspace: str, index_dir: str, embedding_provider: str, embedding_model: str) -> None:
        self.workspace = workspace
        self.index_dir = index_dir
        self.embedding_provider = embedding_provider
        self.embedding_model = embedding_model
        self.rag: Any = None
        self.index_thread: threading.Thread | None = None
        self.state = "idle"
        self.progress: dict = {"phase": "idle", "files_done": 0, "files_total": 0}
        self.stats: dict | None = None
        self.last_indexed_at: float | None = None
        self.last_error: str | None = None
        self.reindex_count = 0
        self.last_reindexed_at: float | None = None
        self.last_used = time.time()
        self._lock = threading.RLock()
        self._last_discover_check = 0.0

    def touch(self) -> None:
        self.last_used = time.time()

    def load_rag(self) -> Any:
        if self.rag is None:
            self.rag = _load_rag(self.workspace, self.index_dir, self.embedding_provider, self.embedding_model)
            # The progress patch reads per-instance state; hand it this
            # engine's counters so concurrent builds stay isolated.
            self.rag.indexer._bridge_progress = self.progress
            self.rag.indexer._bridge_progress_lock = self._lock
        return self.rag

    def _db_stats(self) -> dict:
        """Live coverage counts straight from the index DB.

        Full-build stats go stale once single-file reindexes land; the status
        snapshot therefore reports the database's current counts (files,
        chunks, symbols, calls). Cheap COUNTs on an idle connection.
        """
        try:
            conn = self.rag.indexer._storage._conn
            files = conn.execute("SELECT COUNT(DISTINCT file_path) FROM chunks").fetchone()[0]
            chunks = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
            symbols = conn.execute("SELECT COUNT(*) FROM symbols").fetchone()[0]
            calls = conn.execute("SELECT COUNT(*) FROM bridge_calls").fetchone()[0]
            return {"files": files, "chunks": chunks, "symbols": symbols, "calls": calls}
        except Exception:  # noqa: BLE001 - stats degrade to the build snapshot
            return {}

    def _maybe_discover_new_files(self) -> None:
        """Index files that appeared or CHANGED since the last build (throttled).

        A full build only covers what existed at build time; files added or
        edited afterwards (a freshly cloned project, manual edits outside the
        agent's edit tool, a new directory) would stay stale forever without a
        rebuild. On a slow cadence, re-scan the workspace, compare each file's
        mtime/size against the persisted snapshot (same signature the full
        build uses), and reindex every mismatch. Skipped directories stay
        skipped via _is_ignored_path. The snapshot is updated so a later full
        build does not re-parse these files.
        """
        now = time.time()
        if now - self._last_discover_check < 60 or self.rag is None:
            return
        self._last_discover_check = now
        with self._lock:
            if self.state == "indexing":
                # The running full build already diffs the snapshot.
                return
        try:
            indexer = self.rag.indexer
            meta_path = _os.path.join(self.index_dir, "file-snapshot.json")
            snapshot = {}
            try:
                with open(meta_path, "r", encoding="utf-8") as fh:
                    snapshot = json.load(fh)
            except Exception:  # noqa: BLE001 - missing/corrupt snapshot: treat all as new
                snapshot = {}
            changed = []
            for candidate in indexer._discover_files(self.workspace):
                key = str(candidate)
                if _is_ignored_path(key):
                    continue
                try:
                    st = _os.stat(candidate)
                    sig = [st.st_mtime_ns, st.st_size]
                except OSError:
                    continue
                if snapshot.get(key) == sig:
                    continue
                changed.append((key, sig))
            if not changed:
                return
            for key, sig in changed:
                try:
                    self.rag.reindex_file(key)
                    self.reindex_count += 1
                    snapshot[key] = sig
                except Exception:  # noqa: BLE001 - one file never breaks discovery
                    continue
            try:
                with open(meta_path, "w", encoding="utf-8") as fh:
                    json.dump(snapshot, fh)
            except Exception:  # noqa: BLE001 - snapshot loss only costs a rebuild
                pass
        except Exception:  # noqa: BLE001 - discovery must never break status
            pass

    def start_index(self) -> None:
        """Start a full index on a background thread unless one is running."""
        with self._lock:
            if self.state == "indexing" and self.index_thread is not None:
                return
            self.progress.update(phase="discover", files_done=0, files_total=0)
            self.state = "indexing"
            self.last_error = None
        rag = self.load_rag()

        def _run() -> None:
            try:
                stats = rag.index()
            except Exception as error:  # noqa: BLE001 - boundary: report to host
                with self._lock:
                    self.state = "error"
                    self.last_error = str(error)
                return
            finally:
                # A full build parses and embeds every file; Python/transformers
                # memory pools can keep the peak resident (observed ~12GB for
                # two concurrent builds vs ~2GB steady). Collect eagerly so the
                # RSS returns to the steady state while the engine stays warm.
                import gc as _gc
                _gc.collect()
            with self._lock:
                self.stats = stats
                self.last_indexed_at = time.time()
                self.progress["phase"] = "done"
                self.state = "ready"

        self.index_thread = threading.Thread(target=_run, name="codegraph-index", daemon=True)
        self.index_thread.start()

    def require_ready(self, allow_unready: bool = False) -> None:
        """Fail a data request while this workspace's index has not finished.

        allow_unready=True lets an idle (never-built) index pass through
        without starting a build, leaving the decision to the caller;
        indexing and error states still raise.
        """
        with self._lock:
            state = self.state
            progress = dict(self.progress)
        if state == "indexing":
            raise RuntimeError(
                f"codegraph index building ({progress['files_done']}/{progress['files_total']} files, "
                f"phase={progress['phase']}); query codegraph_index_status for progress and retry shortly"
            )
        if state == "error":
            raise RuntimeError(f"codegraph index failed: {self.last_error}")
        if state == "idle":
            if allow_unready:
                return
            # Never indexed: kick off the first build and tell the caller.
            self.start_index()
            raise RuntimeError(
                "codegraph index not built yet; first index started, query "
                "codegraph_index_status for progress and retry shortly"
            )

    def status_snapshot(self) -> dict:
        """Snapshot of this workspace's index state, progress, and stats."""
        with self._lock:
            progress = dict(self.progress)
            stats = self.stats
            if stats is not None:
                stats = {
                    "files": stats["files"],
                    "chunks": stats["chunks"],
                    "symbols": stats["symbols"],
                    "calls": stats["calls"],
                    "codeEmbeddings": stats.get("code_embeddings", 0),
                    "docEmbeddings": stats.get("doc_embeddings", 0),
                }
                # Live DB counts reflect single-file reindexes since the last
                # full build; the build snapshot alone goes stale (a project
                # that arrived after the build would read 0 files forever).
                if self.rag is not None:
                    live = self._db_stats()
                    if live:
                        stats.update(live)
            return {
                "initialized": self.rag is not None,
                "state": self.state,
                "progress": {
                    "phase": progress["phase"],
                    "filesDone": progress["files_done"],
                    "filesTotal": progress["files_total"],
                },
                "stats": stats,
                "lastIndexedAt": self.last_indexed_at,
                "lastError": self.last_error,
                "workspace": self.workspace,
                "indexDir": self.index_dir,
                "embeddingProvider": self.embedding_provider,
                "modelName": self.embedding_model,
                "reindexCount": self.reindex_count,
                "lastReindexedAt": self.last_reindexed_at,
                "alive": self.rag is not None,
            }

    def wait_idle(self) -> None:
        """Join a running index thread so close sees a stable engine."""
        thread = self.index_thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=30)

    def close(self) -> None:
        self.wait_idle()
        if self.rag is not None:
            self.rag.close()
            self.rag = None


class Bridge:
    """Multi-workspace bridge: engines are keyed by workspace path."""

    MAX_ENGINES = 4

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._engines: dict[str, WorkspaceEngine] = {}
        self._last_workspace: str | None = None

    def _engine_for(self, workspace: str, index_dir: str, provider: str, model: str) -> WorkspaceEngine:
        with self._lock:
            engine = self._engines.get(workspace)
            if engine is None:
                # LRU cap: evict the oldest idle engine so N projects do not
                # pile up engines (the shared model stays resident).
                if len(self._engines) >= self.MAX_ENGINES:
                    for old in sorted(self._engines.values(), key=lambda e: e.last_used):
                        if old.state != "indexing":
                            old.close()
                            del self._engines[old.workspace]
                            break
                engine = WorkspaceEngine(workspace, index_dir, provider, model)
                self._engines[workspace] = engine
            engine.touch()
            self._last_workspace = workspace
            return engine

    def _resolve_engine(self, params: dict) -> WorkspaceEngine:
        """Route a workspace-scoped request; falls back to the last workspace."""
        workspace = params.get("workspace") or self._last_workspace
        if workspace is None:
            raise RuntimeError("codegraph bridge not initialized")
        with self._lock:
            engine = self._engines.get(workspace)
            if engine is None:
                raise RuntimeError(f"codegraph bridge not initialized for workspace {workspace}")
            engine.touch()
            self._last_workspace = workspace
            return engine

    def dispatch(self, method: str, params: dict) -> Any:
        if method == "ping":
            return {"ok": True}
        if method == "init":
            # Create (or reuse) the workspace's engine. Engines are never torn
            # down by another workspace's init, so parallel projects keep their
            # progress.
            self._engine_for(
                params["workspace"],
                params["indexDir"],
                params.get("provider", "none"),
                params.get("modelName", "jinaai/jina-embeddings-v2-base-code"),
            )
            return {"ok": True}
        if method == "index":
            engine = self._resolve_engine(params)
            engine.start_index()
            return {"started": True}
        if method == "status":
            engine = self._resolve_engine(params)
            # Files that appeared since the last full build (a project cloned
            # into an empty workspace, a new directory) enter the index here.
            engine._maybe_discover_new_files()
            # Ambient warm-start: any status read kicks off the first build, so
            # a cold index cannot strand a search behind a trigger nobody knows
            # about. The state flips to "indexing" synchronously, so the very
            # first status read already reports the build running.
            if engine.state == "idle":
                engine.start_index()
            return engine.status_snapshot()
        if method == "search":
            engine = self._resolve_engine(params)
            engine.require_ready()
            active_file = params.get("activeFile")
            top_k = int(params.get("topK", 10))
            # Do NOT pass active_file to the engine: its language routing
            # hard-filters every channel to the active file's language, which
            # zeros out results when the query's natural matches are in another
            # language. Request a wider pool and apply a soft bias instead.
            pool_k = top_k * 3 if active_file else top_k
            results = engine.rag.search(
                params["query"],
                top_k=pool_k,
                language=params.get("language"),
                allow_cross_language=bool(params.get("allowCrossLanguage", False)),
            )
            if active_file:
                results = _apply_active_file_bias(results, active_file)[:top_k]
            return [_to_dict(r) for r in results]
        if method == "reindex":
            engine = self._resolve_engine(params)
            engine.require_ready()
            rel = params["file"]
            abs_path = rel if _os.path.isabs(rel) else _os.path.join(engine.workspace, rel)
            if _is_ignored_path(abs_path):
                # Ignored directories are excluded from the index by design
                # (the bridge package self-isolates its own sources); an
                # unconditional reindex would create ghost entries that the
                # next full build deletes again. Skip silently, mirroring
                # _discover_files.
                return {"skipped": True}
            result = engine.rag.reindex_file(params["file"])
            engine.reindex_count += 1
            engine.last_reindexed_at = time.time()
            return result
        if method == "impact":
            engine = self._resolve_engine(params)
            engine.require_ready()
            return self._impact(engine.rag, engine.workspace, params.get("symbol", ""))
        if method == "close":
            with self._lock:
                engines = list(self._engines.values())
                self._engines.clear()
                self._last_workspace = None
            for engine in engines:
                engine.close()
            return {"ok": True}
        raise RuntimeError("unknown method: " + method)

    def _impact(self, rag: Any, workspace: str, symbol: str) -> dict:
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
            root = workspace or ""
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
