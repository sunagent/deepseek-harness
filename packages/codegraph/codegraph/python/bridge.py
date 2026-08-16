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
        return (0.5, 0.3, 0.2)          # plain NL: vector-weighted middle ground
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
        # Test directories dominate early results for NL queries (verified in
        # end-to-end runs); exclude them by default, opt back in via env.
        import os as _os
        if _os.environ.get("DSH_CODEGRAPH_INCLUDE_TESTS", "0") != "1":
            _indexer._IGNORE_DIRS.update({"tests", "test", "__tests__", "__test__"})
        import codegraph_rag.search as _search
        _search.SearchEngine._get_dynamic_weights = _nl_aware_dynamic_weights
        _original_search = _search.SearchEngine.search

        def _normalized_search(self, query: str, **kwargs):
            # camelCase/PascalCase words inside multi-word queries match poorly
            # in BM25; split them into space-separated terms. A single
            # identifier (executeToolCalls) stays untouched: splitting it
            # degrades the exact-symbol path (verified in end-to-end runs).
            import re as _re
            if _re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", query.strip()):
                return _original_search(self, query, **kwargs)
            normalized = _re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", query)
            normalized = _re.sub(r"(?<=[A-Z])(?=[A-Z][a-z])", " ", normalized)
            return _original_search(self, normalized, **kwargs)

        _search.SearchEngine.search = _normalized_search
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
