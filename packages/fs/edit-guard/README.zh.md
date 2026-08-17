# @deepseek-ai/dsh-edit-guard

[English](README.md) | 中文

先读后改守卫：拒绝会话未先读取文件的 `str_replace_editor` `str_replace`/`insert` 编辑，切断模型反复重试不再匹配的 `old_str` 造成的陈旧编辑循环。移植自 DeerFlow IDE 的 `read_id` 证据门禁。

## 行为

- 按会话从 `tools/result` 流跟踪成功读取：tool-fs 的 `read` 工具与编辑器自身的 `view` 命令都算证据；失败读取永远不算。
- 在对绝对路径执行 `str_replace`/`insert` 前，守卫检查会话的读取集合；未读文件以可操作消息拒绝（"call read ... before editing"）。
- `view`、`create`、无 agent 执行及其他工具放行。
- 在插件行中配置 `enabled: false` 可关闭。

## 模型体验

### 守卫拒绝

#### 模型看到的内容

被拒绝的编辑返回普通工具错误，指出文件名与纠正动作（先对文件调用 `read` 或 `str_replace_editor view`）。错误文本是唯一的模型可见面；不新增任何工具 schema 或提示词段。

#### Token 影响

正常路径零 token；一次拒绝增加一条短错误消息。

#### KV Cache 影响

无；拒绝消息追加在可复用请求前缀之后。

## 已知限制与暂缓事项

- 读取证据按进程存于内存；重启即清空（会话随后需要先重新读取一次才能编辑，这正是本门禁的意图）。
- 检查基于路径相等；`view_range`/部分读取与完整读取同等计数。
