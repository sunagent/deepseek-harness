# Agent Note: 按路径前缀而非目录名排除 codegraph 包

Status: implemented

[English](2026-08-17-codegraph-self-isolation-path-prefix.md) | 中文

## 问题

桥接的自隔离通过把包目录名（`codegraph`）加入引擎的 `_IGNORE_DIRS` 来排除自身源码，而引擎按路径分量名剪枝。由于引擎匹配任意路径分量，这不仅排除了本包，还排除了工作区里任何名为 `codegraph` 的用户目录，并使本包自身源码无法通过 CodeGraph 搜索。

## 决策

自隔离改为按绝对路径前缀排除。`_PKG_ROOT` 是包根（`bridge.py` 的祖父目录），只排除其下的 `python/` 和 `src/` 两个目录（`_SELF_ISOLATION_DIRS`），由 `_is_self_excluded` 判定。排除整个包根会隐藏集成测试索引的 `fixtures/` 示例工作区，所以排除范围限定到桥接自身源码目录。`_tracked_discover` 丢弃这些目录下发现的文件，`_is_ignored_path` 对它们返回 true，使单文件 reindex 与全量构建保持一致。移除按目录名的 `_IGNORE_DIRS.add("codegraph")`。

## 考虑过的替代方案

**保留按目录名排除。** 最简单，但会误伤任何名为 `codegraph` 的用户目录，且无法限定到本包。

**排除含补丁字符串的具体文件。** 精确但脆弱：包内新增源码文件需手动加入列表。

## 后果

只排除桥接自身源码目录；用户项目里名为 `codegraph/` 的目录正常索引，包的 `fixtures/` 示例工作区也可索引。桥接自身源码仍无法通过 CodeGraph 搜索（预期的自隔离），但排除范围从目录名收窄到具体源码目录。
