# 插件列表页重新设计说明

> 对应提交：`ee89237 feat(client): redesign plugin inventory with categories and descriptions`
> 涉及包：`packages/client/ui-settings-plugin-inventory`

## 一、设计目标

原「插件列表」页（设置 → 插件 → 插件列表）把所有插件平铺成两列卡片，只显示插件短名 + 状态 + 启用标签。问题：

1. **无分类**——约 120 个插件混在一起，用户难以理解它们各自负责什么
2. **无功能说明**——卡片上只有 `ui-trajectory` 这样的短名，用户不知道它是干嘛的
3. **搜索能力弱**——只能按插件名/ID 匹配

本次重新设计解决这三个问题：**分类分组 + 每插件一行功能说明 + 搜索覆盖说明文本**。

## 二、分类体系设计

### 分类划分原则

按「**用户心智模型**」而非「代码目录结构」划分，遵循三条边界：

1. **宿主 vs 界面**：后台服务（host 平面）与浏览器界面（ui-*）分开——用户能感知的界面组件放「界面组件」，看不见的服务放各自功能域或「服务与传输」
2. **给智能体的能力 vs 给用户的功能**：`tool-*`（模型可调用的工具）归「工具与沙箱」或对应能力域；用户直接操作的界面归「界面组件」
3. **内聚优先**：围绕一个业务概念（目标、技能、子代理、存储）的插件尽量同组，即使它们在代码里属于不同 packages 组

### 八大分类

| 分类 | key | 定位 | 数量 | 占比 |
|---|---|---|---|---|
| 核心引擎 | core | 智能体、会话、模型、命令等「大脑与骨架」 | 28 | 21.7% |
| 工具与沙箱 | tools | 智能体可调用的工具 + 执行沙箱 | 21 | 16.3% |
| 技能与子代理 | skills | 技能目录与子代理生态 | 12 | 9.3% |
| 目标、计划与上下文 | goals | 目标、计划模式、工作流、上下文压缩 | 11 | 8.5% |
| 存储与数据 | data | 持久化、设置、凭据、检索 | 9 | 7.0% |
| 服务与传输 | host | Web 服务器、网关、传输层、运行时 | 20 | 15.5% |
| 界面组件 | ui | 浏览器可见的全部界面 | 28 | 21.7% |
| 其他 | other | 未识别/自定义插件（兜底） | 0* | — |

*当前 129 个内置插件全部有说明；用户通过 Cordis 面板动态定义的插件会出现在此组。

## 三、完整分布清单

### 核心引擎（28）

| 插件 | 功能说明 |
|---|---|
| agent / agent-loop | 会话智能体主体；主循环（模型调用→工具执行→推进轮次） |
| agent-default-model / agent-instructions | 默认模型解析；仓库级指令（AGENTS.md）注入 |
| system-prompt | 系统提示词组装 |
| session 系列（8 个） | 会话模型/事件流、标题生成（规则+LLM）、检查点、JSONL 持久化、投影、投影缓存、轮次统计、OTel 遥测 |
| commands / command-feedback | 斜杠命令注册；消息反馈命令 |
| user-questions / approval / permission | 提问交互；审批流程；权限预设服务 |
| timer / attachment-local | 定时调度；本地附件 |
| agent-presets | 智能体预设装配 |
| llm 系列（4 个） | LLM 抽象、DeepSeek/PI AI 提供方、重试回退 |
| repeat-tool-reminder / timeout-policy | 循环卫生：重复工具提醒、超时策略 |

### 工具与沙箱（21）

工具侧：tools（注册表）、tool-bash、tool-pwsh、tool-fs、tool-fs-search、tool-str-replace-editor、tool-todo、tool-web、tool-jobs、tool-result-pruner、web（搜索/抓取能力）
沙箱侧：sandbox、sandbox-policy、bash-sandbox、pwsh-sandbox、fs-sandbox、fs-observation-policy、subprocess、shell-env、spill-local、spill-policy

### 技能与子代理（12）

技能：skill、skill-badge、skill-filesystem、tool-skill
子代理：subagent、subagent-fork-in-process、subagent-spawn-in-process、tool-subagent、tool-subagent-control、tool-subagent-fork、tool-subagent-list-agents、tool-subagent-report

### 目标、计划与上下文（11）

目标：goal、goal-round-driver、command-goal、tool-goal
计划/工作流：plan-mode、tool-workflow、workflow-worker-thread、tool-ralph
上下文：compaction-basic、command-compact、token-meter

### 存储与数据（9）

storage、storage-json、storage-domain、settings、credentials、message-feedback、session-log-download、session-query-sqlite、workspace

### 服务与传输（20）

Web 层：webserver、web-runtime、web-startup
传输：api-gateway、connection、api-remotes、client-runtime、modules
RPC：typert、typert-gateway、typert-loader
生态：plugin-inventory（本页数据源）、cordis-host-runner、cordis-client-runner、code-runtime、directory-picker、hmr、client-hmr、web-search-deepseek、jobs

### 界面组件（28）

基础：locale、ui-theme、ui-layout、ui-sidebar
设置：ui-settings、ui-settings-general、ui-settings-models、ui-settings-plugin-inventory（本页）、ui-settings-plugins
会话：ui-conversation、ui-tool、ui-cordis、ui-workflow-run、ui-deliverables、ui-workspace、ui-jobs、ui-goal、ui-message-feedback、ui-trajectory
输入：ui-input-trigger、ui-commands、ui-skill、ui-subagent、ui-user-questions、ui-model-selection、ui-permission、ui-agent-preset、ui-plan

## 四、分布可视化

~~~
core  ████████████████████████████████████████ 28  21.7%
ui    ████████████████████████████████████████ 28  21.7%
tools █████████████████████████████████ 21  16.3%
host  ████████████████████████████████ 20  15.5%
skills██████████████████████ 12   9.3%
goals ████████████████████ 11   8.5%
data  ████████████████ 9    7.0%
other ░ 0    —
~~~

特点：core 与 ui 各占约 1/5（对称的两极：引擎 vs 界面），tools+host 构成中间的执行与连接层，其余为垂直能力域。分布符合「核心少量、界面同量、能力分散」的典型架构形态。

## 五、实现架构

~~~
PluginInventorySettingsTab.tsx       组件：搜索 → 过滤 → 按分类分组渲染（可折叠）
        │
        ├─ plugin-metadata.ts         目录表：129 个 id → { category, description key }
        │                             匹配：entryId 优先，回退模块短名；未知 → other
        │
        └─ locales.ts                 zh/en 双语：8 分类名 + 129 插件说明 + 兜底文案
                                     （156 key × 2，en 完整性由类型约束保证）
~~~

- **语言中立**：目录表只存 key，文案全部在 locale 字典，切英文界面自动变英文说明
- **零协议改动**：数据仍是 host 的 `plugin-inventory` Remote（entryId/moduleName/enabled/fiberPhase），分类与说明纯前端推导
- **兜底策略**：动态 Cordis 插件（entryId 形如 `cordis:<hash>`）查表失败 → 归「其他」+ 通用说明，不会漏显示
- **搜索**：名称 + ID + 说明（如搜「压缩」命中 compaction-basic）

## 六、使用说明

- **分类筛选 chips**：搜索框下方一排可点击的分类胶囊（全部 + 8 类），带每类插件数量；点击只显示该类，与搜索叠加生效，「全部」复位
- **分类图标**：每个分类一个 16px 线性语义图标（芯片=核心引擎、终端=工具、闪电=技能、靶心=目标、圆柱=存储、服务器=主机、窗口=界面、三点=其他），出现在筛选 chips 与分类标题左侧
- 分类标题可点击折叠/展开，折叠状态跨渲染保持（组件内 state）
- **两级说明**：卡片常显一行摘要；展开详情首行为「功能说明」段落（2-3 句：做什么、何时用），全部 129 个内置插件均有 zh/en 完整文案
- 每张卡片：插件名 + 一行摘要常显；点击展开看功能说明 / entryId / 配置状态 / Cordis 状态
- 搜索框按名称、ID、说明即时过滤，结果仍按分类分组，顶部计数实时更新

## 七、后续可做（未实现）

- 插件健康度聚合（某分类下 failed 数量角标）
- 说明文案随版本更新（新增插件时在 plugin-metadata.ts 补一行即可）
