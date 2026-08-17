# Agent Note: Recover .tsx/.jsx and wrapped-component symbols in the codegraph bridge

Status: implemented

English | [中文](2026-08-17-codegraph-tsx-jsx-symbol-extraction.zh.md)

## Problem

Two independent gaps left valid React components out of the codegraph call graph, and a third made a failed index permanent:

- **JSX files parsed with the wrong grammar.** The engine's `_get_language` maps both `.ts` and `.tsx` to the plain TypeScript grammar (`language_typescript`), which cannot parse JSX. A `.tsx` file whose JSX sits in a top-level construct (a const of JSX values, a component's `return`) yields a parse `ERROR` that swallows the declarations after it, so symbol and call extraction return empty and the file's call edges never enter the graph. `GenericToolCard.tsx` was the observed case: chunked, but 0 symbols and 0 calls, so `codegraph_search` callers and `codegraph_impact` both missed it.
- **Wrapped components not recognized as symbols.** A component defined as `export const X = memo(function X() {...})` (or `forwardRef(...)`) has a `call_expression` value. The engine's `_is_function_like_variable` only accepts a direct `arrow_function` or `function_expression`, so the component's symbol is missing even though the file parses cleanly.
- **A failed index was skipped forever.** The incremental build recorded each file's `[mtime, size]` signature before indexing it, so a file whose index raised was still marked unchanged and never retried.

## Decision

The bridge applies two engine patches at import time (the established pattern for engine-side fixes, since `codegraph_rag` is a reused, non-vendored dependency):

- `_install_tsx_grammar_patch` re-parses `.tsx`/`.jsx` files with `language_tsx` — the only JSX-capable grammar `tree_sitter_typescript` provides — and reuses the engine's generic extractors, so JSX components contribute their symbols and calls. The indexer binds `extract_symbols`/`extract_calls` by name (`from ... import`), so both the `symbol_extractor` and `indexer` module references are replaced.
- `_install_function_like_patch` extends `_is_function_like_variable` to also accept a `call_expression` whose argument is a function (the `memo`/`forwardRef` wrapper pattern). It only adds recognition, never removes it.

The incremental build now records a file's signature only after a successful index; a file that fails to index is retried on the next build instead of being skipped.

## Alternatives considered

**Fix the engine's grammar mapping directly.** Most correct, but the engine is a reused, non-vendored dependency; the bridge applies engine-side fixes at import time instead.

**Use a dedicated `language_jsx` grammar for `.jsx`.** Not available — `tree_sitter_typescript` exposes only `language_tsx` and `language_typescript`; `language_tsx` handles both TS and JSX, so it is used for both extensions.

**Leave the `memo`/`forwardRef` pattern unhandled.** Minimal, but it leaves roughly twenty component files without symbols, a real gap in the call graph.

## Consequences

`.tsx`/`.jsx` files with top-level JSX and `memo`/`forwardRef`-wrapped components now contribute their symbols and call edges (verified: fifteen previously-empty files recover, including `GenericToolCard`). A file that fails to index is retried on the next build. Both patches are best-effort: if the engine or tree-sitter is absent, the bridge loads without them and the original behavior is preserved. The `language_tsx` grammar is a superset of plain TS, so a `.jsx` file parsed with it is a best-effort fit rather than a dedicated JS grammar.
