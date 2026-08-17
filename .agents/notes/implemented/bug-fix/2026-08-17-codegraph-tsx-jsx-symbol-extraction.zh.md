# Agent Note: 在 codegraph 桥接中恢复 .tsx/.jsx 与包装组件的符号

Status: implemented

[English](2026-08-17-codegraph-tsx-jsx-symbol-extraction.md) | 中文

## 问题

两个独立缺口让有效的 React 组件漏出 codegraph 调用图，第三个让一次失败的索引变成永久：

- **JSX 文件用错语法解析。** 引擎的 `_get_language` 把 `.ts` 和 `.tsx` 都映射到纯 TypeScript 语法（`language_typescript`），它无法解析 JSX。JSX 出现在顶层构造（JSX 值常量、组件的 `return`）里的 `.tsx` 文件会产生一个解析 `ERROR`，吞掉其后的声明，于是符号和调用提取返回空，该文件的调用边永远进不了图。`GenericToolCard.tsx` 就是观察到的例子：被切块了，但 0 符号 0 调用，`codegraph_search` 的 callers 和 `codegraph_impact` 都漏掉它。
- **包装组件不被识别为符号。** 定义为 `export const X = memo(function X() {...})`（或 `forwardRef(...)`）的组件，其值是 `call_expression`。引擎的 `_is_function_like_variable` 只接受直接的 `arrow_function` 或 `function_expression`，所以即使文件解析正常，组件符号也缺失。
- **失败的索引被永久跳过。** 增量构建在索引之前就记录了每个文件的 `[mtime, size]` 签名，于是索引抛异常的文件仍被标记为未变，永远不会重试。

## 决策

桥接在导入时应用两个引擎补丁（引擎侧修复的既有模式，因为 `codegraph_rag` 是复用的、未 vendored 的依赖）：

- `_install_tsx_grammar_patch` 用 `language_tsx`（`tree_sitter_typescript` 提供的唯一支持 JSX 的语法）重新解析 `.tsx`/`.jsx` 文件，并复用引擎的通用提取器，让 JSX 组件贡献其符号和调用。indexer 按名绑定 `extract_symbols`/`extract_calls`（`from ... import`），所以 `symbol_extractor` 和 `indexer` 两个模块引用都被替换。
- `_install_function_like_patch` 扩展 `_is_function_like_variable`，额外接受参数为函数的 `call_expression`（`memo`/`forwardRef` 包装模式）。只增加识别，从不删除。

增量构建现在只在索引成功后才记录文件签名；索引失败的文件会在下次构建重试，而不是被跳过。

## 考虑过的替代方案

**直接修引擎的语法映射。** 最正确，但引擎是复用的、未 vendored 的依赖；桥接改为在导入时应用引擎侧修复。

**为 `.jsx` 用专门的 `language_jsx` 语法。** 不可用——`tree_sitter_typescript` 只暴露 `language_tsx` 和 `language_typescript`；`language_tsx` 同时处理 TS 和 JSX，所以两个扩展都用它。

**不处理 `memo`/`forwardRef` 模式。** 最小改动，但会让约二十个组件文件缺符号，是调用图里的真实缺口。

## 后果

带顶层 JSX 的 `.tsx`/`.jsx` 文件和 `memo`/`forwardRef` 包装组件现在贡献其符号和调用边（已验证：十五个原本为空的文件恢复，包括 `GenericToolCard`）。索引失败的文件会在下次构建重试。两个补丁都是尽力而为：引擎或 tree-sitter 缺失时，桥接不带它们加载，保留原有行为。`language_tsx` 语法是纯 TS 的超集，所以用它解析 `.jsx` 是尽力适配，而非专门的 JS 语法。
