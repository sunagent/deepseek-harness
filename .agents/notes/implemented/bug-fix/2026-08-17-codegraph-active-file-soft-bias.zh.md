# Agent Note: codegraph 搜索对活跃文件软偏置而非硬过滤

Status: implemented

[English](2026-08-17-codegraph-active-file-soft-bias.md) | 中文

## 问题

`codegraph_search` 工具的 `activeFile` 参数原先传给引擎的 `search`，其 `context_routing_mode`（默认 `language`）会把所有检索通道硬过滤到活跃文件的语言。当查询的自然匹配在另一种语言时，这会清零结果：`.py` 活跃文件 + 匹配在 `.ts` 的查询返回空，且没有任何提示是过滤导致的。工具描述（"bias results toward it"）夸大了实际行为——那是语言限制，不是文件偏置。

## 决策

桥接不再把 `activeFile` 传给引擎。改为请求更宽的候选池（`topK * 3`），并在 `_apply_active_file_bias` 里应用软偏置：精确文件匹配给强加分，同目录匹配给中等加分，然后重排并截断到 `topK`。完整候选池被保留，所以跨语言查询仍返回结果，只是向活跃文件重排。

## 考虑过的替代方案

**修引擎的语言路由，改为优先而非排除。** 最正确，但引擎是复用的、未 vendored 的依赖；改其路由语义超出桥接范围。

**保留硬过滤并文档化。** 最小改动，但保留了清零结果的可用性缺陷。

## 后果

`activeFile` 现在向活跃文件重排结果，而不清零跨语言查询。显式的 `language` 参数仍硬过滤（它是显式用户请求，不是推断的上下文）。设置 `activeFile` 时更宽的候选池是微小的额外检索开销。
