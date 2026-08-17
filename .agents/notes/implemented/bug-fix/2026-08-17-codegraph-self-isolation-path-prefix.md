# Agent Note: Exclude the codegraph package by path prefix, not directory name

Status: implemented

English | [中文](2026-08-17-codegraph-self-isolation-path-prefix.zh.md)

## Problem

The bridge's self-isolation excluded its own source by adding the package's directory name (`codegraph`) to the engine's `_IGNORE_DIRS`, which the indexer prunes by name at every path component. Because the engine matches any path component, this excluded not only this package but any user directory named `codegraph` anywhere in the workspace, and it made the package's own source unsearchable through CodeGraph.

## Decision

Self-isolation now excludes by absolute path prefix. `_PKG_ROOT` is the package root (the grandparent of `bridge.py`); only its `python/` and `src/` dirs (`_SELF_ISOLATION_DIRS`) are excluded, tested by `_is_self_excluded`. A whole-package-root exclusion would hide the `fixtures/` sample workspace the integration tests index, so the exclusion is scoped to the bridge's own source dirs. `_tracked_discover` drops discovered files under them, and `_is_ignored_path` returns true for them so single-file reindexes stay consistent with full builds. The name-based `_IGNORE_DIRS.add("codegraph")` is removed.

## Alternatives considered

**Keep the name-based exclusion.** Simplest, but it wrongly excludes any user directory named `codegraph` and cannot be scoped to this package.

**Exclude the specific files containing the patch strings.** Precise but fragile: a new source file added to the package would need manual addition to the list.

## Consequences

Only the bridge's own source dirs are excluded; a user project with a `codegraph/` directory is indexed normally, and the package's `fixtures/` sample workspace stays indexable. The bridge's own source remains unsearchable through CodeGraph (the intended self-isolation), but the exclusion is now scoped to the source dirs rather than to the directory name.
