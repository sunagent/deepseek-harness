# DeepSeek Harness Web UI 中文化计划书

> 目标：把 DeepSeek Harness Web 前端中仍然显示的英文界面文案替换为简体中文。
> 范围：`packages/client/ui-*`、`packages/client/locale`、`apps/web` 等前端可见文案。
> 原则：优先复用现有 locale 体系；不改变英文文案；不破坏类型检查、测试和构建。

## 一、现状

- 项目已有完整 `zh` / `en` locale 体系，默认支持中文。
- 大部分核心界面已翻译，例如：
  - 对话区、侧边栏、命令面板
  - 模型设置、插件设置、权限设置
  - 工作区、子代理、目标、计划、轨迹等
- 仍存在以下类型残留：
  1. `zh` 字典里个别值仍写成英文
  2. 部分组件直接写死英文字符串，没有走 `t()`
  3. 部分术语保留英文，如 `Agent`、`Full access`、`plan mode`、`skill`、`Provider ID`
  4. 个别 UI 包缺少 locale 文件，存在内联英文

## 二、工作内容

### 1. 字典补漏（第一优先级，低风险）
扫描所有 `packages/client/ui-*/src/**/locales.ts`，把 `zh` 值中明显的英文改为中文：
- 轨迹视图：Duration / Turns / Calls / Expand / Collapse 等
- 模型选择：Default → 默认
- 计划模式：plan mode → 计划模式
- 技能：skill → 技能
- 权限：Full access → 完全访问
- Agent 预设：Agent → 智能体
- 模型设置：Provider ID → 提供方 ID
- 其他同类残留

### 2. 硬编码文案抽取
对没有使用 locale 的组件：
- 找出直接写在 JSX 里的英文字符串
- 抽成 locale key，补入对应 `locales.ts` 的 `zh` / `en`
- 组件改用 `t()` 渲染

### 3. 特殊场景处理
- 插值字符串：`{count}`、`{name}`、`{duration}` 等保持占位符一致
- 复数 / 单复数：保留现有 `one` / `other` 结构
- aria-label、title、placeholder 等无障碍文本一并汉化
- 不翻译代码标识符、命令名、文件名、协议名、品牌名

### 4. 验证
- `pnpm run typecheck`
- `pnpm run lint`
- `pnpm run test`
- `pnpm run build:web`
- 手动检查关键页面：设置、模型、对话、轨迹、工作区、插件列表

## 三、执行顺序

| 步骤 | 内容 | 预计耗时 |
|---|---|---|
| 1 | 全量扫描残留英文，建立清单 | 2–4h |
| 2 | 修复 `locales.ts` 中 zh 值为英文的问题 | 1–2h |
| 3 | 抽取组件硬编码英文到 locale | 3–6h |
| 4 | 处理特殊文案与无障碍文本 | 2–4h |
| 5 | 运行类型检查、测试、构建 | 1–2h |
| 6 | 回归检查 UI | 1–2h |

## 四、时间估算

- 最小可用：**0.5–1 天**（只做字典补漏）
- 推荐完整版：**1–2 天**
- 含全面测试与文档：**2–3 天**

## 五、验收标准

- Web UI 主要界面不再出现可见英文残留（品牌名、代码标识符除外）
- `zh` 与 `en` 字典 key 一一对应
- 类型检查、测试、构建通过
- 不改变英文版行为与样式

## 六、进度记录

- [x] 创建计划书
- [x] 扫描全部 locale 字典（第一轮）
- [x] 修复 zh 字典中的英文残留（第一轮：计划模式、技能、智能体预设、完全访问、API 密钥等）
- [x] 继续修复重复键/硬编码英文（轨迹视图、模型选择、权限确认等）——已完成：
  - 轨迹视图字典：Duration→时长、Turns→轮次、Calls→调用、Expand/Collapse→展开/折叠 等 9 项
  - 模型选择：Default→默认；权限确认：Full access→完全访问（zh 与 accessZh 两块）
  - 模型设置：Provider ID→提供方 ID（customRoute 无引号键）；Cordis 面板：Cordis Plugin→Cordis 插件、{count} running→运行中 {count}
- [x] 抽取组件硬编码英文（已完成）：
  - 轨迹视图 TrajectoryTable/Timeline：新增 105 个 key（table.*/timeline.*），t 透传至全部子组件，含时间线 tooltip（总计/TTFT/解码）与折叠摘要文案
  - 其余包：ReasoningRow Think→思考、SkillRow Skill/Inspect→技能/检查、CordisActionRow/RunRow Inspect→检查、SessionLog HeaderAction Session log→会话日志
  - 随附更新：zh 字典对应单测断言 6 文件 11 处、web e2e 断言 4 文件、zh golden 12 文件、预设 preset.yml 3 份与 README 示例
- [x] 删除临时文件 `_tmp_indent_test.txt`（已删除）
- [x] 删除临时文件 `_tmp_crlf_test.txt`（已删除）
- [x] 运行验证（已完成）：
  - typecheck：`tsc -b tsconfig.client.json` 通过（含全部测试）
  - lint：oxlint 全部改动包 0 错误
  - test:gui：272 文件 / 3757 测试通过
  - test：12799/12869 通过；8 处失败均为 Windows 沙箱环境问题（sandbox-windows-acl ×6、pwsh argv ×1、oxlint 契约 ×1），与汉化无关
  - build:lib:client（tsdown bundles）与 build:web 均成功；已确认新文案进入 bundle
- [ ] 回归检查（部分完成）：本机可跑的 zh web e2e 全部通过（access-confirmation 2/2、models-settings 10/10、settings-chrome 8/8、agent-preset-authoring 6/7——余 1 为 Windows 路径归一化环境问题）；其余 web e2e 在本 Windows 环境有基线失败（夹具 JSON 解析、无 bash、win32 平台限制等），需在 Linux CI 上以 DSH_SNAPSHOT=replay 复核
