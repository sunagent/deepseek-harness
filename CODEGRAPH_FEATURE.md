# CodeGraph 语义检索功能设计(完整版)

> 适用范围:DeepSeek Harness 本机部署(`F:\deepseek\deepseek-harness`)
> 状态:已实现并验证 | 关联文档:`NEW_FEATURES_FROM_DEERFLOW.md`(来源)、`F:\deepseek\重启交接说明.md`(运维)

---

## 0. 功能地图(一句话版)

| 面 | 功能 | 形态 |
|---|---|---|
| 模型工具 | `codegraph_search` | 语义/符号/关系检索,返回排序命中(文件/行/符号/签名/片段) |
| 模型工具 | `codegraph_impact` | 改符号前的爆炸半径:直接调用方/被调用方(可操作清单)+ 全深度波及文件(规模概况) |
| 模型工具 | `codegraph_index_status` | 索引状态:idle/indexing/ready/error + 实时进度 + 覆盖统计 |
| 浏览器 UI | 会话视图标签「索引」 | 与「对话」「轨迹」并列的完整状态面板(进度条/统计/元信息) |
| 浏览器 UI | 会话头部芯片 | 紧凑状态:索引中 X% / 就绪 · 文件数 / 未建 / 失败(与索引页同源) |

---

## 1. 系统架构

```
浏览器 (Client)
├─ CodeGraphIndexView   ← conversation.view 标签 'codegraph-index'(对话|轨迹|索引)
├─ CodeGraphStatusChip  ← conversation.session.header.utilities
└─ CodeGraphCardController(轮询, timer 服务, 注入 remote.codeGraphStatus)
        │ ctx.remote.codeGraphStatus.status()  每 2s,就绪/失败后停止
        ▼
宿主 (Host)
├─ CodeGraphStatusGateway (TypertRemoteService 'codeGraphStatus', @Remote('status'))
├─ CodeGraphService       (单例;spawn 常驻 Python 桥接,stdio 行分隔 JSON-RPC)
│    方法: init / index / reindex / search / status / impact / close
└─ 装配位置: packages/bundle/web-app/cordis.patch.yml 第 104-112 行(id: codegraph)
        ▼
Python 桥接 (packages/codegraph/codegraph/python/bridge.py, 548 行)
├─ 复用 DeerFlow 引擎 codegraph_rag(零改动,PYTHONPATH 指向旧仓库)
└─ monkey-patch 链(import 时安装):
   ├─ 忽略目录: lib/dist/out/coverage/.dist + tests/test/__tests__/__test__ + 包自隔离
   ├─ NL 三档融合权重(见 §3.3)
   ├─ 关系查询路由 callers()/callees()(见 §3.2)
   ├─ camelCase 拆分增强
   └─ 构建进度补丁(discover/parse/embed 阶段计数)
```

关键点:
- **工具与 UI 都走同一个桥接进程**,`codeGraph` 服务是进程单例(宿主平面),所有会话共享;
- **索引按工作区持久化**:`$DSH_HOME/codegraph/<sha1(工作区路径)[:12]>`,SQLite(`codegraph.db`,含符号/调用/向量,向量按内容哈希去重);
- 当前工作区 `F:\deepseek` → 索引目录 `C:\Users\Administrator\.dsh\codegraph\4de1f4a3d630`。

---

## 2. 桥接协议与索引状态机

请求:行分隔 JSON `{"id","method","params"}`(stdin);响应同格式(stdout)。

| method | 行为 |
|---|---|
| `init` | 按工作区创建引擎(幂等;已存在则不重置)。**所有工作区方法均携带 `workspace` 参数** |
| `index` | 该工作区后台线程全量构建(discover → parse → embed) |
| `reindex` | 该工作区单文件增量重建(chunk/符号/调用/向量,内容哈希去重) |
| `search` | 该工作区检索;**未就绪时自动触发首次构建并返回提示** |
| `impact` | 该工作区爆炸半径(直接邻居 + 全深度概况,清单上限 50) |
| `status` | 该工作区状态快照;**idle 时自动触发首次构建(Ambient warm-start)** |
| `close` | 关闭全部工作区引擎(各等待后台索引线程最多 30s) |

状态机(每工作区独立):`idle → indexing → ready | error`。

**多工作区模型(2026-08 版)**:桥接为每个工作区维护独立引擎(`WorkspaceEngine`:状态/进度/统计/索引线程全部分离),并行项目互不干扰;embedding 模型**进程级共享**(monkey-patch `create_provider` 返回单例 + 线程锁,一次加载多处使用);引擎 LRU 上限 4 个(挤出最旧空闲者)。网关 `status(sessionId?)` 按会话解析其工作区并路由,响应附 `sessionWorkspace` 供前端比对。

---

## 3. 核心机制

### 3.1 构建触发与冷启动自愈
- **首次触发**:任何 `search`/`impact`/`status` 调用在 idle 时都会自动拉起后台构建,并返回"构建中,请稍后重试"或进度;
- **状态自触发**:浏览器芯片/索引页每 2s 的轮询本身就是触发器——打开会话页面即开始构建,不再有"查状态→未建→放弃"的死角;
- **工具描述明确降级**:索引未就绪时模型被指示"不要等待,继续用 grep/glob,稍后重试"——**不强制使用**;
- 构建期间 `search` 返回 `index building (X/Y files, phase=…)`,可随时用状态查询看进度。

### 3.2 关系查询路由(callers/callees)
- 问句匹配 `who calls X` / `callers of X` / `what does X call` / `callees of X`(**符号前后允许可选反引号**)→ 直接走调用图 `callers()/callees()`;
- 符号解析:先精确匹配,再点分后缀匹配(`executeToolCalls` → `...agent.ts.executeToolCalls`);解析不到则回退普通检索;
- 跨包同名保护:callee 结果若全部落在符号所属包之外视为噪音丢弃。

### 3.3 融合权重(三档)
| 查询类型 | 图 / 向量 / BM25 | 说明 |
|---|---|---|
| issue/bug 报告 | 0.3 / 0.5 / 0.2 | 向量为主 |
| 普通自然语言 | 0.5 / 0.3 / 0.2 | 引擎默认给 NL 几乎忽略向量,此档让语义检索参与日常查询 |
| 代码/符号 | 0.9 / 0.05 / 0.05 | 图结构为主 |

权重可用环境变量 `DSH_CODEGRAPH_NL_WEIGHTS` 调整。

### 3.4 动态增量重建
- 监听 `tools/result`:**编辑/写入成功**(`edit`/`write`/`str_replace_editor` 的修改命令)且目标在工作区内 → 后台对该文件 `reindex`;
- 向量按内容哈希去重——未变化的块不重算 embedding;
- 索引未就绪/构建中时静默跳过(不打扰、不刷日志)。

### 3.5 索引持久化、缓存与增量(重启后秒级就绪)
- **数据持久化**:索引(符号/调用/chunk/向量)全部落盘 `codegraph.db`(按工作区哈希目录),跨进程保留;
- **向量缓存(老项目机制,已核实生效)**:`chunk_embedding_cache` 按内容哈希去重,`chunk_embeddings`/`chunk_doc_embeddings` 为 vec0 向量表——实测 9784 chunks 对应 9784×2 向量全部落库,重启后 embed 阶段不再重算;
- **文件级增量(本轮新增)**:bridge 构建前后维护 `file-snapshot.json`(每文件 mtime_ns+size 签名,原子写入)。重启后对比快照,**未变文件跳过 parse**,只索引变更/新增文件——重启后首次构建由 2-5 分钟降为秒级(首次部署或快照缺失时仍全量一次以建快照);
- **调用图持久化(本轮新增)**:引擎的 CallGraph 纯内存且 calls 无表——bridge 自建 `bridge_calls` 表(按文件更新、staleness 清理、WAL 提交),增量构建后从数据库恢复全量符号与调用边,`CallGraph` 完整重建(已用"新引擎实例模拟重启"验证:增量后图不残缺);
- **统计口径**:覆盖统计(文件/分块/符号/向量)从数据库实时 COUNT;`calls` 无对应表(引擎内存计算),从快照累计(近似);
- 冷启动自愈链路(重启后):索引页轮询 → 网关从活跃会话取工作区 → init 桥接 → Ambient warm-start → 增量构建 → ready,全程无需模型介入。

---

## 4. 配置与部署

装配(bundle 行):
```yaml
- id: codegraph
  name: '@deepseek-ai/dsh-codegraph'
  config:
    pythonPath: !!js process.env.DSH_CODEGRAPH_PYTHON ?? 'F:\\新建文件夹\\deer-flow-main\\backend\\.venv\\Scripts\\python.exe'
    sourcePath: !!js process.env.DSH_CODEGRAPH_SOURCE ?? 'F:\\新建文件夹\\deer-flow-main\\backend\\packages\\harness'
    embeddingProvider: !!js process.env.DSH_CODEGRAPH_EMBEDDING ?? 'local'
    modelName: !!js process.env.DSH_CODEGRAPH_MODEL ?? 'F:\\codex-cache\\jina-model-ms'
```

| 配置/环境变量 | 默认 | 说明 |
|---|---|---|
| `pythonPath` / `DSH_CODEGRAPH_PYTHON` | DeerFlow venv python | 必须能 import `codegraph_rag` |
| `sourcePath` / `DSH_CODEGRAPH_SOURCE` | DeerFlow 引擎目录 | 加入 PYTHONPATH |
| `indexRoot` | `$DSH_HOME/codegraph` | 索引根;工作区哈希子目录 |
| `embeddingProvider` | `local` | `none`=仅图+BM25;模型缺失安全降级 |
| `modelName` | 本地模型目录 | 本地 sentence-transformer 模型 |
| `DSH_CODEGRAPH_NL_WEIGHTS` | `0.5,0.3,0.2` | NL 查询融合权重 |
| `DSH_CODEGRAPH_INCLUDE_TESTS` | `0` | `1` 时把 tests 目录纳入索引 |

---

## 5. 客户端 UI 设计

- **索引视图**(`conversation.view`,id `codegraph-index`,order 20,标签「索引」):
  - 索引中:进度条 + `索引进度 X/Y (Z%, 阶段文案)`;
  - 就绪:徽章 + 统计五格(文件/分块/符号/调用/**向量**);
  - 元信息区(所有状态常驻):**引擎**(运行中/不可用)、**向量化**(provider · 模型,`none` 显示"未启用(仅图+BM25)")、工作区、索引目录、上次构建时间、**本次增量重建次数**(>0 时显示,含上次增量时间);
  - 未建/失败/加载/桥接不可用:对应提示(失败带 lastError)。
- **头部芯片**(`conversation.session.header.utilities`,id `codegraph`):紧凑单行,同源数据。
- **控制器**:`ctx.interval`(timer 服务)每 2s 轮询,`state != indexing` 即停止;启动竞态(命名空间未挂载)保持 loading 重试而非报错。
- **注入要求**(本轮修复的核心):访问 `remote.codeGraphStatus` 必须同时注入 `'remote'` **和** `'remote.codeGraphStatus'`(点分子服务),轮询必须走 timer 服务保持 fiber 上下文。

---

## 6. 已知问题与限制

| # | 限制 | 影响与缓解 |
|---|---|---|
| 1 | 重启后首次查询触发全量重建 | 约 2-5 分钟;芯片/索引页会自动开始并显示进度 |
| 2 | ~~桥接单工作区~~ ✅ **已解决(2026-08)**:多工作区引擎 + 模型共享 + LRU;索引页按会话路由并显示"索引服务于 X / 本会话为 Y"不一致提示 |
| 3 | 中文复杂语义查询不稳定 | 符号/关系查询稳定;复杂 NL 查询建议用符号名兜底 |
| 4 | 就绪后轮询停止 | 增量重建后统计需刷新页面更新(索引中状态仍实时) |
| 5 | Code Mode 会话(run_code)不走工具 | 属正常:代码模式直接驱动引擎/工作流 |
| 6 | `str_replace_editor` 的"最接近行提示"未移植到 `edit` 工具 | 极简模式独有;如需可补 `tool-fs` 错误路径 |
| 7 | bridge 包自身不索引(自隔离) | `packages/codegraph/codegraph/` 整目录被忽略,查询该目录符号(如 bridge.py 的 `require_ready`)请用 grep;这是设计(补丁字符串会干扰同名词条),reindex 已同步尊重忽略目录,不再产生幽灵条目 |
| 8 | 同一索引目录只能由一个进程的引擎使用 | 第二个引擎(诊断脚本、临时进程)对同一 indexDir 做全量重建会清理前一个引擎的增量条目并重写快照;排查时不要对 live 索引目录启动第二个 bridge |
| 9 | 空目录/新项目首次构建后新增文件不自动进索引(旧版) | 全量构建只发现构建时刻存在的文件;之后加入的项目(如先建会话后拷代码)永远不会被扫描,除非被编辑触发 reindex | ✅ **已修复(2026-08)**:status 节流 60s 增量 discover,新文件自动 reindex;stats 改为从 DB 实时统计(files/chunks/symbols/calls),增量后页面数字准确 |

---

## 7. 修复与排查手册(本轮沉淀)

| 现象 | 根因 | 修复 |
|---|---|---|
| 卡片/芯片一直"桥接服务不可用" | `remote.<namespace>` 是点分子服务,插件只注入 `'remote'` 漏了 `'remote.codeGraphStatus'`,任何访问被注入守卫拒绝;且原生 `setInterval` 回调不在插件 fiber 内 | ① 注入补点分项;② 轮询改 `ctx.interval`(timer 服务) |
| 新建「创造模式(技能增强)」会话失败:`inspect provider "Service" is already registered` | `tool-cordis` 把 Inspect Provider 注册进进程级单例,同族预设第二个挂载撞车 | 注册前检查已存在 id,同族复用第一个注册 |
| `callers of \`X\`` 反引号写法返回定义而非调用方 | bridge 关系正则不认反引号,静默回退模糊检索 | 正则容忍可选反引号;工具描述改为无反引号规范形式 |
| 关系结果尾部多一行 `null` | 图命中 snippet 为空被模板渲染成字面 `null` | `_to_dict` 中 `snippet or ""` |
| 索引混入 `website\.dist\` 构建产物 | 忽略补丁只有 `dist` 漏了 `.dist` | 忽略列表补 `.dist` |
| 被忽略目录的文件编辑后重新"出现"在索引里,下次全量又被删(幽灵条目) | `tools/result` 的 reindex 监听绕过忽略目录,把自隔离/忽略目录的文件写回 DB | bridge `reindex` 增加 `_is_ignored_path` 检查,与 `_discover_files` 同规则,跳过则返回 `{"skipped": true}` |
| 索引数据成批"消失" | 第二个引擎进程(诊断脚本等)对同一 indexDir 全量重建,`_remove_stale_indexed_files` 清理掉"不在当前文件列表"的条目 | 运维规则:同一索引目录只允许一个进程使用(见 §6-8);已删除的临时文件由全量重建自动清理 |
| 子代理报告"Python 符号搜不到" | 不是 Python 支持问题:bridge.py 所在目录被自隔离忽略(设计),其余 Python 文件(chunks/symbols 均在)检索正常 | 核实索引是否真的缺该文件:`SELECT * FROM symbols WHERE file_path LIKE '%文件名%'` |
| 索引页"就绪"但文件/分块/符号全 0 | 全量构建发生在目录为空/项目未就位时(先建会话后拷代码),stats 定格在构建值;reindex 不更新 stats | ① status 节流 60s 增量 discover 自动补索引新文件;② stats 从 DB 实时统计(files/chunks/symbols/calls),页面数字不再过期 |
| ~~卡片错误疑似 typert 清单未注册~~ | ❌ 红鲱鱼:网关是源模式发现(服务绑定)分发,与清单无关 | 无需修复(排查结论已记录) |

---

## 8. 验证记录

- 全库索引:当前覆盖 **1728 个源文件**(忽略测试/构建产物;早期一次构建 2298 文件含测试,差异源于忽略规则生效时机),符号/调用/向量统计见「索引」页;
- 关系查询实测:`callers of closestLineHints` → 唯一命中 `replaceInFile`(grep 真值核对 100% 吻合);`impact executeToolCalls` → Direct callers `[step]`、Direct callees 7 项,与 DeerFlow 实测记录一致;
- 组件测试:索引视图 7 项 + 芯片 7 项全部通过;
- 浏览器端注入守卫错误已用双端动态探针复现并验证修复路径。

---

## 9. 相关文件清单

| 路径 | 角色 |
|---|---|
| `packages/codegraph/codegraph/src/index.ts` | 宿主插件:服务/工具/网关/增量监听 |
| `packages/codegraph/codegraph/src/service.ts` | 桥接生命周期与请求序列化 |
| `packages/codegraph/codegraph/python/bridge.py` | Python 桥接 + 引擎 monkey-patch |
| `packages/codegraph/codegraph/lib/typert.host.js` | 生成:codeGraphStatus 宿主清单(自动重建) |
| `packages/client/ui-settings-plugins/src/client/CodeGraphIndexView.tsx` | 「索引」视图标签页 |
| `packages/client/ui-settings-plugins/src/client/CodeGraphStatusChip.tsx` | 会话头部芯片 |
| `packages/client/ui-settings-plugins/src/client/codegraph-card-controller.ts` | 轮询控制器(注入/定时器关键修复处) |
| `packages/bundle/web-app/cordis.patch.yml` | 装配行(104-112) |
| `packages/extensions/tool-cordis/src/index.ts` | 同族预设 Inspect Provider 去重修复 |

---

## 10. 产品评审:增删建议(产品经理视角)

评审原则:按"用户价值 / 使用频率 / 维护成本 / 与替代品的关系"打分;一切与 grep 免费重复的、低频且占认知空间的、输出对用户不可操作的功能,都是减法候选。

### 10.1 建议删除(多余 / 低价值)

| # | 功能 | 产品理由 | 落地成本 |
|---|---|---|---|
| D1 | **会话头部芯片**(CodeGraphStatusChip) | 与「索引」标签页完全同源重复。看索引状态是低频操作,头部空间应留给会话上下文;双入口制造认知噪音。**只保留「索引」标签页** | 低(删注册+组件+测试) |
| D2 | **impact 的全深度文件明细列表**(前 50 项 + "and 177 more") | 227~1453 个路径对模型和用户都**不可操作**——没人能"更新 1453 个文件"。全深度概况只保留**计数**(affectedCount),明细不输出;可操作清单=直接邻居,已足够 | 低(仅渲染端) |
| D3 | ~~工具多余参数~~ | 已核实:`codegraph_search` 模型面仅暴露 `query/topK/activeFile`——参数面已收敛,**无需动作**(activeFile 对编辑场景有真实价值,保留) | 无 |

### 10.2 建议保留(核心,不动)

`codegraph_search` / `codegraph_impact` / `codegraph_index_status` 三工具、「索引」标签页、冷启动自愈、动态增量重建、关系路由、三档权重与忽略补丁、索引持久化缓存。理由:前两者无 grep 替代,后两者是体验与成本的地基,删除均不划算。

### 10.3 建议增加(按优先级)

| # | 功能 | 用户价值 | 落地成本 |
|---|---|---|---|
| A1 | **就绪后统计低频刷新**(30s 一次轻量 status,或监听重建完成事件) | 消除"我改了代码,索引页数字为什么不变"的困惑;增量重建价值可被用户看见 | 低 |
| A2 | **构建阶段文案产品化**(discover/parse/embed → "扫描文件/解析代码/生成向量") | 首次构建 2-5 分钟,用户需要知道"在干什么、还要多久",而非裸枚举值 | 低 |
| A3 | **索引页工作区一致性提示**("索引服务于 X,当前会话为 Y") | 防误用:切工作区后索引仍是旧的,无提示等于埋雷 | 中(需取会话 cwd) |
| A4 | **「索引」页内搜索框**(用户直接输入查询 → 命中列表 → 点击定位) | 产品化核心闭环:目前检索只有模型能用,用户自己在 GUI 里搜不了代码——这是最大的价值缺口 | 高(二期) |
| A5 | **模型侧引导闭环**:把 `dsh-task-workflows` / `dsh-repair-rules` 挂到默认 PTC 预设(系统预设不可改,需复制为用户预设) | 默认预设缺技能引导,codegraph 实际使用≈0 的原因之一;标准模式已有,补默认即可 | 中 |

### 10.4 决策建议

- **本轮即可落地**:D1(删芯片)+ D2(收敛 impact 输出)+ A1 + A2 —— 合计小半天,风险低;
- **下轮**:A3(工作区提示)→ A5(默认预设技能);
- **二期立项**:A4(搜索框,需要命中列表 UI 与代码定位跳转)。

### 10.5 落地状态(2026-08-17)

- ✅ **D1 已落地**:芯片组件/注册/测试已删除,「索引」标签页为唯一入口;
- ✅ **D2 已落地**:`codegraph_impact` 不再输出全深度文件明细,首行保留总数(宿主侧,随下次重启生效);
- ✅ **A1 已落地**:控制器改为动态间隔——索引中/出错 2s 轮询,就绪/idle 30s 低频刷新,增量重建后的统计自动更新;
- ✅ **A2 已落地**:构建阶段文案产品化(扫描文件/解析代码/生成向量/完成),未知阶段原样透出;
- ✅ **A6 已落地(信息密度)**:桥接 status 扩展 `embeddingProvider` / `modelName` / `reindexCount` / `lastReindexedAt` / `alive`,统计扩展 `codeEmbeddings` / `docEmbeddings`(引擎本来就返回,桥接归一化后透出);索引页新增:向量统计、引擎存活、向量化配置、本次增量重建(宿主侧,随重启生效);模型侧 `codegraph_index_status` 就绪文本同步显示向量数;
- ✅ **A7 已落地(重启后秒级就绪)**:文件级 mtime 快照增量(见 §3.5),重启后首次构建跳过未变文件的 parse;
- ✅ **B1 已修复(冷启动短路)**:网关在桥接未初始化时从活跃会话取工作区并触发构建,索引页重启后不再卡"未建";
- ✅ **B2 已修复(本轮引入的回归)**:tool-cordis 的 Inspect Provider 查重按 platform 过滤(客户端清单的同名 provider 不再压制宿主注册)。
- ✅ **B3 已修复(增量 patch 的 graph 缺陷)**:calls 持久化到 `bridge_calls` 表(含 WAL 提交与 stale 清理),增量构建后从数据库恢复全量符号/调用边——"新引擎实例模拟重启"验证通过,重启后关系查询/impact 完整;
- ⏸ **P1 查询缓存(L1/L2/L3)放弃**:核实发现老项目的查询缓存只挂在 `search_with_scope`,而它依赖恒空的 dependency_layer,主搜索链路无缓存钩子——接线收益≈0,不做无用功。
- ⏳ A3(工作区一致性提示)、A5(默认预设技能引导)未排期;A4(搜索框)为二期立项。