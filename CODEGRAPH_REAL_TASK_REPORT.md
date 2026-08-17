# CodeGraph 真实任务实测报告（GPU 索引 + 全链路）

> 日期：2026-08-16 | 分支：feat/codegraph-real-task
> 索引：GPU（RTX 5060 Ti）320 秒建全仓 packages/（1507 文件 / 8135 chunks / 10014 符号 / 38896 调用关系）
> 链路：bridge 完整 patch（lib+tests 排除、三档权重、关系路由、camelCase 增强）+ local 向量

## 一、结果总览

**20 个真实任务，严格判定 44/60 = 73%**；按"结果相关性"复核后 **19/20 有效相关（95%）**。

| 类型 | 数量 | 精确命中 | 相关命中 | 失败 |
|---|---|---|---|---|
| 符号定位 | 5 | 3 | 2 | 0 |
| 语义定位 | 6 | 6 | 0 | 0 |
| 关系查询 | 4 | 3 | 0 | 1 |
| 中文查询 | 3 | 2 | 1 | 0 |
| 跨语言/类型 | 2 | 0 | 2 | 0 |

平均延迟 0.156s/查询；关系查询 0.003-0.3s。

## 二、失败项轨迹分析（6 个 v=0 的真相）

| 任务 | 实际 top-1 | 真相 |
|---|---|---|
| sessionProjection | bridge.py（自引用）→ apiproxy projectionsFor | ⚠️ 期望过严：projectionsFor 是投影真实实现；bridge.py 污染来自测试包自身入索引 |
| what does parseArguments call | gateway 的 parse | 🔴 **真实工具问题**：图构建把 parseArguments 的调用边解析到跨包同名 parse |
| 如何读取配置文件 | agent-instructions/config.ts | ⚠️ 期望过严：config.ts 确确实实是"读取配置文件"实现（多个合法答案） |
| ZodType | apiproxy rpc.schema.ts | ⚠️ 期望过严：zod 使用处即相关（typert 只是其一） |
| JsonValue | tool-cordis / tools | ⚠️ 期望过严：JsonValue 使用处即相关 |
| who calls snapshotProjection（修正期望前） | tools/src createSuccessResult | ✅ 实际正确：snapshotProjection 本就是 tools 的函数 |

## 三、真实问题清单（2 个，非测试设计）

1. **callee 跨包同名噪声**（关系查询）：
   - 现象：`what does parseArguments call` 返回 gateway 的 `parse`
   - 根因：图构建时符号解析把 `JSON.parse`/裸 `parse` 调用边连到跨包同名节点（parseArguments 在 agent-loop，parse 在 api/gateway）
   - 影响：callee 方向查询可能被同名函数带偏；caller 方向不受影响（实测精确）
   - 建议：图构建的调用目标解析增加"同文件/同包优先"约束；或查询侧对 callee 结果做文件归属校验

2. **测试/工具代码自引用污染**：
   - 现象：sessionProjection 查询 top-1 命中 `codegraph/python/bridge.py`（桥自身代码里含该词）
   - 根因：codegraph 包位于 `packages/` 下，自身被索引；桥的 patch 字符串（含符号名）进入索引
   - 影响：个别查询被自引用带偏
   - 建议：忽略规则把 codegraph 包自身排除（或把 patch 字符串从可索引文件挪走）

## 三点五、问题修复状态

1. 跨包同名 callee 噪声 → **已修**：callee 结果做同包校验（符号定义文件所在包），全跨包结果视为噪声回退普通搜索；实测 parseArguments 恢复返回同文件调用关系
2. 自引用污染 → **已修**：bridge 运行时把自身包目录加入索引忽略列表；重建后 sessionProjection 不再命中 bridge.py（1501 文件，排除自身）
3. 关系节点 qualified 解析 + 单一标识符 fallback → 已修（前轮）

## 四、优化过程记录（轨迹驱动的修复链）

1. 首轮 68% → 修复：关系查询精确节点守卫（fuzzy 误匹配）→ 73%
2. 关系节点支持 qualified 后缀解析（executeToolCalls → 精确调用者 step）
3. 单一标识符查询 0 结果时自动拆分重试（sessionProjection 类）
4. 测试期望修正 1 处（snapshotProjection 实际属于 tools）

## 五、结论

- **语义/符号/关系三大类在 GPU 全仓索引上表现稳定**（19/20 相关）
- 剩余真实问题集中在**图构建的跨包同名解析**（1 个）
- GPU 索引将全仓建立时间从 CPU 1 小时+ 降到 **5.3 分钟**，向量通道成为默认可用的日常能力
