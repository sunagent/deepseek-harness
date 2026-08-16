#!/usr/bin/env python3
"""CodeGraph stdio JSON-RPC bridge for the dsh codegraph tool.

Line-delimited JSON over stdin/stdout: request lines {"id", "method",
"params"} in, response lines {"id", "result" | "error"} out. One persistent
CodeGraphRAG instance per workspace; the host spawns this script through the
configured python interpreter and manages its lifecycle.

Methods: ping / init / index / reindex / search / close.
"""

from __future__ import annotations

import json
import sys
import threading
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
        "snippet": result.snippet,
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
        _indexer._IGNORE_DIRS.update({"lib", "dist", "out", "coverage"})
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
            r"(?:who\s+calls?|callers?\s+of|referenced\s+by)\s+([A-Za-z_][A-Za-z0-9_]*)",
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

            def _resolve_node(symbol: str):
                if graph is None:
                    return None
                if symbol in graph._graph:
                    return symbol
                suffix = "." + symbol
                for node in graph._graph:
                    if node.endswith(suffix):
                        return node
                return None

            match = _RELATION_CALLERS.search(query)
            if match:
                symbol = match.group(1)
                resolved = _resolve_node(symbol)
                if resolved is not None:
                    hits = self._graph_engine.callers(resolved, depth=1)
                    if hits:
                        return hits[:top_k]
                return None  # exact node absent: normal search handles it
            match = _RELATION_CALLEES.search(query)
            if match:
                symbol = match.group(1)
                resolved = _resolve_node(symbol)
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


def _load_rag(workspace: str, index_dir: str, provider: str, model_name: str):
    from codegraph_rag.api import CodeGraphRAG
    from codegraph_rag.config import CodeGraphConfig

    config = CodeGraphConfig(enabled=True)
    config.embedding.provider = None if provider == "none" else provider
    if provider != "none":
        config.embedding.model_name = model_name
    config.storage.persist_directory = index_dir
    return CodeGraphRAG(workspace, config=config, auto_index=True)


class Bridge:
    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._rag: Any = None

    def dispatch(self, method: str, params: dict) -> Any:
        with self._lock:
            if method == "ping":
                return {"ok": True}
            if method == "init":
                if self._rag is not None:
                    self._rag.close()
                self._rag = _load_rag(
                    params["workspace"],
                    params["indexDir"],
                    params.get("provider", "none"),
                    params.get("modelName", "jinaai/jina-embeddings-v2-base-code"),
                )
                return {"ok": True}
            rag = self._rag
            if rag is None:
                raise RuntimeError("codegraph bridge not initialized")
            if method == "index":
                return rag.index()
            if method == "reindex":
                return rag.reindex_file(params["file"])
            if method == "search":
                results = rag.search(
                    params["query"],
                    top_k=int(params.get("topK", 10)),
                    active_file=params.get("activeFile"),
                    language=params.get("language"),
                    allow_cross_language=bool(params.get("allowCrossLanguage", False)),
                )
                return [_to_dict(r) for r in results]
            if method == "close":
                rag.close()
                self._rag = None
                return {"ok": True}
            raise RuntimeError("unknown method: " + method)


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
