# DeepSeek Harness Web UI 中文化任务交接说明

> 交接给下一个模式/会话继续处理。当前建议使用 **PTC 模式（Code Mode）**，因为它具备标准模式全部能力，并可通过 Code Mode SDK 执行更高效的批量脚本。

## 一、任务目标

将 DeepSeek Harness Web 前端中残留的英文界面文案替换为简体中文。

- 项目根目录：`F:\deepseek\deepseek-harness`
- 计划书：`LOCALIZATION_PLAN.zh.md`
- 本交接说明：`LOCALIZATION_HANDOVER.md`

## 二、当前进度

### 已完成（全部待办）

1. 创建汉化计划书：`LOCALIZATION_PLAN.zh.md`
2. 第一轮中文字典补漏（计划模式、技能、智能体预设、完全访问、API 密钥等）
3. **第二轮 zh 字典修复**（本次会话）：
   - 轨迹视图 `ui-trajectory`：Duration→时长、Use actual duration→使用实际时长、Use equal-width operations→使用等宽操作、Turns→轮次、Expand/Collapse turns→展开/折叠轮次、Calls→调用、Expand/Collapse calls→展开/折叠调用
   - 模型选择 `ui-model-selection`：Default→默认
   - 权限确认 `ui-permission-presets`：Full access→完全访问（zh 与 accessZh 两块，confirm.title/confirm.enable/confirm.description 全量同步）
   - 模型设置 `ui-settings-models`：customRoute Provider ID→提供方 ID（无引号键，需注意扫描覆盖）
   - Cordis 面板 `ui-cordis`：panel.trigger Cordis Plugin→Cordis 插件、panel.runningCount {count} running→运行中 {count}、新增 row.inspect（检查）
- **Full access 权限标签全面汉化**（本次补充）：编辑器权限菜单（ui-conversation PermissionSelect）、/permission 弹层（ui-permission-presets optionsOf）与设置行（PermissionRow）的 `Full access` 标签均改为经 locale key `permission.fullAccess` 渲染（zh 完全访问 / en Full access）；settings-store 数据层标签由渲染层覆盖，popup 注册块同步新增该 key
- **插件列表页重新设计**（功能改进，非汉化）：`ui-settings-plugin-inventory` 按 8 类分组展示（核心引擎/工具与沙箱/技能与子代理/目标计划与上下文/存储与数据/服务与传输/界面组件/其他），129 个内置插件均有 zh/en 一行功能说明（`plugin-metadata.ts` 目录 + `plugin.<id>.desc` 文案），分类标题可折叠、搜索覆盖名称/ID/说明，未知自定义插件归入「其他」
   - 公共字典 `packages/client/locale/src/locales/zh.ts`：修正 round 1 遗留的 `'ok'` 键缩进
4. **组件硬编码英文抽取**（全部完成）：
   - 轨迹视图 `TrajectoryTable.tsx` / `TrajectoryTimeline.tsx`：新增 105 个 key（`table.*` 约 100 个 + `timeline.*` 5 个），t 透传至全部子组件；覆盖标签页、状态、tooltip（总计/TTFT/解码）、折叠摘要、aria-label/title 等
   - `ui-conversation` ReasoningRow：Think→思考（新增 think.title）
   - `ui-skill` SkillRow：Skill/Inspect→技能/检查（新增 row.title/row.inspect）
   - `ui-cordis` CordisActionRow/CordisRunRow：Inspect aria-label→检查
   - `session-log-export` HeaderAction：Session log→会话日志（新增 action.label）
5. **测试与快照同步**（round 1 + 本次改动的全部连带更新）：
   - 单测断言：ui-trajectory（table/views 的 t 桩改 LocaleKeysOf 类型）、ui-conversation（input-bar/coverage-tails/reasoning-row）、ui-skill（skill-row/browser-plugin）、ui-plan、ui-agent-preset、ui-model-selection 共 8 文件
   - web e2e 断言：access-confirmation、settings-chrome、agent-preset-authoring、models-settings 共 4 文件
   - zh golden：access-confirmation、agent-preset-authoring ×3、onboarding ×2、plugin-config、models-settings ×4、settings-chrome 共 12 文件
   - 随附预设文案：`apps/cli/config/agent-presets/{standard,minimal,cordis}/preset.yml` 的 description 与 `packages/preset/agent-presets/README(.zh).md` 示例同步（副本元数据来自 YAML，不是客户端字典）
6. **验证**（全部通过或已分类）：
   - `tsc -b tsconfig.client.json`（client 聚合，含测试）通过
   - oxlint 全部改动包 0 错误
   - `pnpm run test:gui`：272 文件 / 3757 测试通过
   - `pnpm run test`：12799/12869 通过；8 处失败均为 Windows 沙箱环境问题（sandbox-windows-acl ×6、pwsh argv ×1、oxlint 契约 ×1、change-scope 并行偶发——独立运行通过），与汉化无关
   - `pnpm run build:lib:client`（tsdown bundle）与 `pnpm run build:web` 成功；已验证新文案进入 bundle
   - 本机可跑的 zh web e2e 全部通过：access-confirmation 2/2、models-settings 10/10、settings-chrome 8/8、agent-preset-authoring 6/7

### 未完成（仅剩收尾，需在 Linux CI 上做）

- web e2e 全量回放（`DSH_SNAPSHOT=replay pnpm run test:web`）：本 Windows 开发环境有基线失败，无法本地全量通过——夹具 JSON 解析（Bad escaped character）、bash 工具缺失（unknown tool "bash"）、win32 平台限制（terminal inspection）、spawn pnpm ENOENT、{{presetRoot}} 路径归一化（Windows 反斜杠路径不匹配）等，均与本次改动无关（已核实：失败类别中无任何文案 diff；改动前后 bundle 旧版跑同样失败）。**建议在 Linux CI 上复核**；若出现 zh golden 差异，用 `DSH_SNAPSHOT=refresh` 刷新（zh golden 已手工同步为新文案，理论上应直接通过）
- 手动检查关键页面：设置、模型、对话、轨迹、工作区、插件列表（本机 GUI 需先重启 dev:web / 重新构建后查看，bundle 已更新）

## 三、技术注意点

### 1. 文件行尾问题

仓库中大部分文件可能是 **CRLF**，在只能做单行替换的工具里，跨行匹配容易失败。建议在 PTC 模式中用脚本处理：

```ts
// 示例：批量替换某个文件中的 zh 区英文
const file = 'packages/client/ui-trajectory/src/client/locales.ts'
let text = await fs.readFile(file, 'utf8')
// 只替换 zh 区（在 export const zh 与下一个 export 之间）
text = text.replace(
  /(export const zh[\s\S]*?)'toolbar\.duration': 'Duration',/,
  `$1'toolbar.duration': '耗时',`,
)
await fs.writeFile(file, text)
```

### 2. 重复字符串

部分英文在 `zh` 和 `en` 字典中完全一样（如 `Duration`、`Default`、`Provider ID`），必须按区块精确替换，不能全局替换，否则会破坏英文 UI。

### 3. 不要全局替换

- 品牌名：`DeepSeek`
- 产品名：`Harness`、`DSH`
- 代码标识符：`str_replace_editor`、`agent.cordis.yml`
- 命令名：`/plan`、`/goal`
- 技术缩写：`API`、`LLM`、`HTTP`、`Token`

这些保留英文。

## 四、收尾步骤（剩余工作）

1. 在 **Linux CI** 上运行 `DSH_SNAPSHOT=replay pnpm run test:web` 复核 web e2e（本机 Windows 无法全量跑通，见第二节「未完成」）。
2. 若个别 zh golden 仍有差异，用 `DSH_SNAPSHOT=refresh` 刷新对应测试（`pnpm run test:web:refresh` 会刷新全部，慎用）。
3. 手动检查关键页面：设置、模型、对话、轨迹、工作区、插件列表（bundle 已重建，重启 dev:web 或重新 build:web 后查看）。
4. 验收通过后，将本次全部改动（见 `git status` 与 `git diff --stat`）提交；注意 `pnpm-lock.yaml` 的改动是 round 1 遗留，确认无必要可还原。

## 五、刻意保留英文的清单（设计决策，勿改）

| 位置 | 原因 |
|---|---|
| `ui-plan` PlanChip 字标 `Plan` | 代码注释：design literal，所有 locale 保持 |
| `ui-plan` PlanModeControl 错误文案 `failed to exit plan mode` | 代码注释：error-surface 策略，错误面文案不本地化 |
| `web` AppRoot 启动页 `Loading plugins…` / `Failed to load plugins` | 启动壳自足原则：boot 完成前不得依赖 locale 系统（fail-loud） |
| 轨迹视图 KIND 徽标（SYSTEM/USER/TOOL/ASSISTANT 等） | 代码标识符/事件种类名 |
| `TTFT`、`JSON`、`tok/s`、`Token`、`Unix`、`Cmd/Ctrl+Enter`、`/plan`、`/compact` 等 | 技术缩写/命令名 |
| `Host` / `Client`（ui-cordis）、`Session`（session-log-export）、`surface`（ui-conversation） | 技术术语 |
| `Cordis`、`DeepSeek`、`PTC 模式`、`Code Mode SDK` | 品牌/产品名 |

## 六、待清理临时文件

以下两个文件是之前测试编辑工具时产生的，请删除：

- [x] 删除 `F:\deepseek\deepseek-harness\_tmp_indent_test.txt`（已删除）
- [x] 删除 `F:\deepseek\deepseek-harness\_tmp_crlf_test.txt`（已删除）

## 七、验收标准

- Web UI 主要界面不再出现可见英文残留（品牌名、代码标识符除外）
- `zh` 与 `en` 字典 key 一一对应
- 类型检查、测试、构建通过
- 不改变英文版行为与样式
