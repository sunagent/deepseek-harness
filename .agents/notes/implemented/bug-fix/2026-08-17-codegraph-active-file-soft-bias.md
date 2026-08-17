# Agent Note: Soft-bias codegraph search toward the active file instead of hard-filtering

Status: implemented

English | [中文](2026-08-17-codegraph-active-file-soft-bias.zh.md)

## Problem

The `codegraph_search` tool's `activeFile` parameter was passed to the engine's `search`, whose `context_routing_mode` (default `language`) hard-filters every retrieval channel to the active file's language. When the query's natural matches live in another language, this zeros out the results: a `.py` active file plus a query whose matches are `.ts` returned nothing, with no indication that the filter was responsible. The tool description ("bias results toward it") overstated the actual behavior, which was a language restriction, not a file bias.

## Decision

The bridge no longer passes `activeFile` to the engine. Instead it requests a wider candidate pool (`topK * 3`) and applies a soft bias in `_apply_active_file_bias`: exact-file matches get a strong score boost, same-directory matches a moderate one, then the pool is re-ranked and truncated to `topK`. The full candidate pool is preserved, so a cross-language query still returns results, merely re-ranked toward the active file.

## Alternatives considered

**Fix the engine's language routing to prefer rather than exclude.** Most correct, but the engine is a reused, non-vendored dependency; changing its routing semantics is out of scope for the bridge.

**Keep the hard filter and document it.** Minimal, but it leaves the zero-result behavior in place, which is a usability defect.

## Consequences

`activeFile` now re-ranks results toward the active file without zeroing out cross-language queries. The explicit `language` parameter still hard-filters (it is an explicit user request, not an inferred context). The wider candidate pool when `activeFile` is set is a small extra retrieval cost.
