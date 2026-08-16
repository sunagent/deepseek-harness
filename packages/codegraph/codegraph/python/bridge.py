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


def _load_rag(workspace: str, index_dir: str, provider: str, model_name: str):
    from codegraph_rag.api import CodeGraphRAG
    from codegraph_rag.config import CodeGraphConfig
    # The engine's hardcoded ignore list covers VCS/build dirs but not the
    # TypeScript/tsc output dir; without this the index would mix compiled
    # artifacts into every query. Patch the module-level set at load time.
    import codegraph_rag.indexer as _indexer
    _indexer._IGNORE_DIRS.update({"lib", "dist", "out", "coverage"})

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
