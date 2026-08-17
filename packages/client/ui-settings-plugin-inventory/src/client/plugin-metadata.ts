/**
 * Catalog of the shipped plugin entries: category, one-line summary, and a
 * longer feature description. Entry ids come from the dsh-base / dsh-web-app
 * cordis patches; unknown or user-authored entries fall back to the `other`
 * category with a generic summary. Copy lives in the locale dictionaries
 * (`plugin.<id>.desc` / `plugin.<id>.detail`), so this table stays
 * language-neutral.
 */

import type { PluginInventoryLocaleKey } from './locales.ts'

/** UI grouping for one plugin entry. */
export type PluginCategory =
  | 'core'
  | 'tools'
  | 'skills'
  | 'goals'
  | 'data'
  | 'host'
  | 'ui'
  | 'other'

/** Category display order in the inventory. */
export const CATEGORY_ORDER: readonly PluginCategory[] = [
  'core', 'tools', 'skills', 'goals', 'data', 'host', 'ui', 'other',
]

/** Category label locale key (`category.<name>`). */
export type PluginCategoryKey = `category.${PluginCategory}`

/** One known entry: its UI category, one-line summary, and expanded description keys. */
export interface PluginMeta {
  readonly category: PluginCategory
  readonly description: PluginInventoryLocaleKey
  /** Longer feature description shown in the expanded card. */
  readonly detail: PluginInventoryLocaleKey
}

/** The shipped plugin catalog. */
export const KNOWN_PLUGINS: Readonly<Record<string, PluginMeta>> = {
  'agent': { category: 'core', description: 'plugin.agent.desc', detail: 'plugin.agent.detail' },
  'agent-loop': { category: 'core', description: 'plugin.agent-loop.desc', detail: 'plugin.agent-loop.detail' },
  'agent-default-model': { category: 'core', description: 'plugin.agent-default-model.desc', detail: 'plugin.agent-default-model.detail' },
  'agent-instructions': { category: 'core', description: 'plugin.agent-instructions.desc', detail: 'plugin.agent-instructions.detail' },
  'system-prompt': { category: 'core', description: 'plugin.system-prompt.desc', detail: 'plugin.system-prompt.detail' },
  'session': { category: 'core', description: 'plugin.session.desc', detail: 'plugin.session.detail' },
  'session-title': { category: 'core', description: 'plugin.session-title.desc', detail: 'plugin.session-title.detail' },
  'session-title-llm': { category: 'core', description: 'plugin.session-title-llm.desc', detail: 'plugin.session-title-llm.detail' },
  'session-checkpoint-policy': { category: 'core', description: 'plugin.session-checkpoint-policy.desc', detail: 'plugin.session-checkpoint-policy.detail' },
  'session-persistence-jsonl': { category: 'core', description: 'plugin.session-persistence-jsonl.desc', detail: 'plugin.session-persistence-jsonl.detail' },
  'session-projection': { category: 'core', description: 'plugin.session-projection.desc', detail: 'plugin.session-projection.detail' },
  'session-projection-cache': { category: 'core', description: 'plugin.session-projection-cache.desc', detail: 'plugin.session-projection-cache.detail' },
  'session-stats': { category: 'core', description: 'plugin.session-stats.desc', detail: 'plugin.session-stats.detail' },
  'session-telemetry-otel': { category: 'core', description: 'plugin.session-telemetry-otel.desc', detail: 'plugin.session-telemetry-otel.detail' },
  'commands': { category: 'core', description: 'plugin.commands.desc', detail: 'plugin.commands.detail' },
  'command-feedback': { category: 'core', description: 'plugin.command-feedback.desc', detail: 'plugin.command-feedback.detail' },
  'user-questions': { category: 'core', description: 'plugin.user-questions.desc', detail: 'plugin.user-questions.detail' },
  'approval': { category: 'core', description: 'plugin.approval.desc', detail: 'plugin.approval.detail' },
  'permission': { category: 'core', description: 'plugin.permission.desc', detail: 'plugin.permission.detail' },
  'timer': { category: 'core', description: 'plugin.timer.desc', detail: 'plugin.timer.detail' },
  'attachment-local': { category: 'core', description: 'plugin.attachment-local.desc', detail: 'plugin.attachment-local.detail' },
  'agent-presets': { category: 'core', description: 'plugin.agent-presets.desc', detail: 'plugin.agent-presets.detail' },
  'llm': { category: 'core', description: 'plugin.llm.desc', detail: 'plugin.llm.detail' },
  'llm-deepseek': { category: 'core', description: 'plugin.llm-deepseek.desc', detail: 'plugin.llm-deepseek.detail' },
  'llm-pi-ai': { category: 'core', description: 'plugin.llm-pi-ai.desc', detail: 'plugin.llm-pi-ai.detail' },
  'llm-retry': { category: 'core', description: 'plugin.llm-retry.desc', detail: 'plugin.llm-retry.detail' },
  'repeat-tool-reminder': { category: 'core', description: 'plugin.repeat-tool-reminder.desc', detail: 'plugin.repeat-tool-reminder.detail' },
  'timeout-policy': { category: 'core', description: 'plugin.timeout-policy.desc', detail: 'plugin.timeout-policy.detail' },
  'tools': { category: 'tools', description: 'plugin.tools.desc', detail: 'plugin.tools.detail' },
  'tool-bash': { category: 'tools', description: 'plugin.tool-bash.desc', detail: 'plugin.tool-bash.detail' },
  'tool-pwsh': { category: 'tools', description: 'plugin.tool-pwsh.desc', detail: 'plugin.tool-pwsh.detail' },
  'tool-fs': { category: 'tools', description: 'plugin.tool-fs.desc', detail: 'plugin.tool-fs.detail' },
  'tool-fs-search': { category: 'tools', description: 'plugin.tool-fs-search.desc', detail: 'plugin.tool-fs-search.detail' },
  'tool-str-replace-editor': { category: 'tools', description: 'plugin.tool-str-replace-editor.desc', detail: 'plugin.tool-str-replace-editor.detail' },
  'tool-todo': { category: 'tools', description: 'plugin.tool-todo.desc', detail: 'plugin.tool-todo.detail' },
  'tool-web': { category: 'tools', description: 'plugin.tool-web.desc', detail: 'plugin.tool-web.detail' },
  'tool-jobs': { category: 'tools', description: 'plugin.tool-jobs.desc', detail: 'plugin.tool-jobs.detail' },
  'tool-result-pruner': { category: 'tools', description: 'plugin.tool-result-pruner.desc', detail: 'plugin.tool-result-pruner.detail' },
  'sandbox': { category: 'tools', description: 'plugin.sandbox.desc', detail: 'plugin.sandbox.detail' },
  'sandbox-policy': { category: 'tools', description: 'plugin.sandbox-policy.desc', detail: 'plugin.sandbox-policy.detail' },
  'bash-sandbox': { category: 'tools', description: 'plugin.bash-sandbox.desc', detail: 'plugin.bash-sandbox.detail' },
  'pwsh-sandbox': { category: 'tools', description: 'plugin.pwsh-sandbox.desc', detail: 'plugin.pwsh-sandbox.detail' },
  'fs-sandbox': { category: 'tools', description: 'plugin.fs-sandbox.desc', detail: 'plugin.fs-sandbox.detail' },
  'fs-observation-policy': { category: 'tools', description: 'plugin.fs-observation-policy.desc', detail: 'plugin.fs-observation-policy.detail' },
  'subprocess': { category: 'tools', description: 'plugin.subprocess.desc', detail: 'plugin.subprocess.detail' },
  'shell-env': { category: 'tools', description: 'plugin.shell-env.desc', detail: 'plugin.shell-env.detail' },
  'spill-local': { category: 'tools', description: 'plugin.spill-local.desc', detail: 'plugin.spill-local.detail' },
  'spill-policy': { category: 'tools', description: 'plugin.spill-policy.desc', detail: 'plugin.spill-policy.detail' },
  'web': { category: 'tools', description: 'plugin.web.desc', detail: 'plugin.web.detail' },
  'skill': { category: 'skills', description: 'plugin.skill.desc', detail: 'plugin.skill.detail' },
  'skill-badge': { category: 'skills', description: 'plugin.skill-badge.desc', detail: 'plugin.skill-badge.detail' },
  'skill-filesystem': { category: 'skills', description: 'plugin.skill-filesystem.desc', detail: 'plugin.skill-filesystem.detail' },
  'tool-skill': { category: 'skills', description: 'plugin.tool-skill.desc', detail: 'plugin.tool-skill.detail' },
  'subagent': { category: 'skills', description: 'plugin.subagent.desc', detail: 'plugin.subagent.detail' },
  'subagent-fork-in-process': { category: 'skills', description: 'plugin.subagent-fork-in-process.desc', detail: 'plugin.subagent-fork-in-process.detail' },
  'subagent-spawn-in-process': { category: 'skills', description: 'plugin.subagent-spawn-in-process.desc', detail: 'plugin.subagent-spawn-in-process.detail' },
  'tool-subagent': { category: 'skills', description: 'plugin.tool-subagent.desc', detail: 'plugin.tool-subagent.detail' },
  'tool-subagent-control': { category: 'skills', description: 'plugin.tool-subagent-control.desc', detail: 'plugin.tool-subagent-control.detail' },
  'tool-subagent-fork': { category: 'skills', description: 'plugin.tool-subagent-fork.desc', detail: 'plugin.tool-subagent-fork.detail' },
  'tool-subagent-list-agents': { category: 'skills', description: 'plugin.tool-subagent-list-agents.desc', detail: 'plugin.tool-subagent-list-agents.detail' },
  'tool-subagent-report': { category: 'skills', description: 'plugin.tool-subagent-report.desc', detail: 'plugin.tool-subagent-report.detail' },
  'goal': { category: 'goals', description: 'plugin.goal.desc', detail: 'plugin.goal.detail' },
  'goal-round-driver': { category: 'goals', description: 'plugin.goal-round-driver.desc', detail: 'plugin.goal-round-driver.detail' },
  'command-goal': { category: 'goals', description: 'plugin.command-goal.desc', detail: 'plugin.command-goal.detail' },
  'tool-goal': { category: 'goals', description: 'plugin.tool-goal.desc', detail: 'plugin.tool-goal.detail' },
  'plan-mode': { category: 'goals', description: 'plugin.plan-mode.desc', detail: 'plugin.plan-mode.detail' },
  'tool-workflow': { category: 'goals', description: 'plugin.tool-workflow.desc', detail: 'plugin.tool-workflow.detail' },
  'workflow-worker-thread': { category: 'goals', description: 'plugin.workflow-worker-thread.desc', detail: 'plugin.workflow-worker-thread.detail' },
  'tool-ralph': { category: 'goals', description: 'plugin.tool-ralph.desc', detail: 'plugin.tool-ralph.detail' },
  'compaction-basic': { category: 'goals', description: 'plugin.compaction-basic.desc', detail: 'plugin.compaction-basic.detail' },
  'command-compact': { category: 'goals', description: 'plugin.command-compact.desc', detail: 'plugin.command-compact.detail' },
  'token-meter': { category: 'goals', description: 'plugin.token-meter.desc', detail: 'plugin.token-meter.detail' },
  'storage': { category: 'data', description: 'plugin.storage.desc', detail: 'plugin.storage.detail' },
  'storage-json': { category: 'data', description: 'plugin.storage-json.desc', detail: 'plugin.storage-json.detail' },
  'storage-domain': { category: 'data', description: 'plugin.storage-domain.desc', detail: 'plugin.storage-domain.detail' },
  'settings': { category: 'data', description: 'plugin.settings.desc', detail: 'plugin.settings.detail' },
  'credentials': { category: 'data', description: 'plugin.credentials.desc', detail: 'plugin.credentials.detail' },
  'message-feedback': { category: 'data', description: 'plugin.message-feedback.desc', detail: 'plugin.message-feedback.detail' },
  'session-log-download': { category: 'data', description: 'plugin.session-log-download.desc', detail: 'plugin.session-log-download.detail' },
  'session-query-sqlite': { category: 'data', description: 'plugin.session-query-sqlite.desc', detail: 'plugin.session-query-sqlite.detail' },
  'workspace': { category: 'data', description: 'plugin.workspace.desc', detail: 'plugin.workspace.detail' },
  'webserver': { category: 'host', description: 'plugin.webserver.desc', detail: 'plugin.webserver.detail' },
  'web-runtime': { category: 'host', description: 'plugin.web-runtime.desc', detail: 'plugin.web-runtime.detail' },
  'web-startup': { category: 'host', description: 'plugin.web-startup.desc', detail: 'plugin.web-startup.detail' },
  'api-gateway': { category: 'host', description: 'plugin.api-gateway.desc', detail: 'plugin.api-gateway.detail' },
  'connection': { category: 'host', description: 'plugin.connection.desc', detail: 'plugin.connection.detail' },
  'api-remotes': { category: 'host', description: 'plugin.api-remotes.desc', detail: 'plugin.api-remotes.detail' },
  'client-runtime': { category: 'host', description: 'plugin.client-runtime.desc', detail: 'plugin.client-runtime.detail' },
  'modules': { category: 'host', description: 'plugin.modules.desc', detail: 'plugin.modules.detail' },
  'typert': { category: 'host', description: 'plugin.typert.desc', detail: 'plugin.typert.detail' },
  'typert-gateway': { category: 'host', description: 'plugin.typert-gateway.desc', detail: 'plugin.typert-gateway.detail' },
  'typert-loader': { category: 'host', description: 'plugin.typert-loader.desc', detail: 'plugin.typert-loader.detail' },
  'plugin-inventory': { category: 'host', description: 'plugin.plugin-inventory.desc', detail: 'plugin.plugin-inventory.detail' },
  'cordis-host-runner': { category: 'host', description: 'plugin.cordis-host-runner.desc', detail: 'plugin.cordis-host-runner.detail' },
  'cordis-client-runner': { category: 'host', description: 'plugin.cordis-client-runner.desc', detail: 'plugin.cordis-client-runner.detail' },
  'code-runtime': { category: 'host', description: 'plugin.code-runtime.desc', detail: 'plugin.code-runtime.detail' },
  'directory-picker': { category: 'host', description: 'plugin.directory-picker.desc', detail: 'plugin.directory-picker.detail' },
  'hmr': { category: 'host', description: 'plugin.hmr.desc', detail: 'plugin.hmr.detail' },
  'client-hmr': { category: 'host', description: 'plugin.client-hmr.desc', detail: 'plugin.client-hmr.detail' },
  'web-search-deepseek': { category: 'host', description: 'plugin.web-search-deepseek.desc', detail: 'plugin.web-search-deepseek.detail' },
  'jobs': { category: 'host', description: 'plugin.jobs.desc', detail: 'plugin.jobs.detail' },
  'locale': { category: 'ui', description: 'plugin.locale.desc', detail: 'plugin.locale.detail' },
  'ui-theme': { category: 'ui', description: 'plugin.ui-theme.desc', detail: 'plugin.ui-theme.detail' },
  'ui-layout': { category: 'ui', description: 'plugin.ui-layout.desc', detail: 'plugin.ui-layout.detail' },
  'ui-sidebar': { category: 'ui', description: 'plugin.ui-sidebar.desc', detail: 'plugin.ui-sidebar.detail' },
  'ui-settings': { category: 'ui', description: 'plugin.ui-settings.desc', detail: 'plugin.ui-settings.detail' },
  'ui-settings-general': { category: 'ui', description: 'plugin.ui-settings-general.desc', detail: 'plugin.ui-settings-general.detail' },
  'ui-settings-models': { category: 'ui', description: 'plugin.ui-settings-models.desc', detail: 'plugin.ui-settings-models.detail' },
  'ui-settings-plugin-inventory': { category: 'ui', description: 'plugin.ui-settings-plugin-inventory.desc', detail: 'plugin.ui-settings-plugin-inventory.detail' },
  'ui-settings-plugins': { category: 'ui', description: 'plugin.ui-settings-plugins.desc', detail: 'plugin.ui-settings-plugins.detail' },
  'ui-conversation': { category: 'ui', description: 'plugin.ui-conversation.desc', detail: 'plugin.ui-conversation.detail' },
  'ui-tool': { category: 'ui', description: 'plugin.ui-tool.desc', detail: 'plugin.ui-tool.detail' },
  'ui-cordis': { category: 'ui', description: 'plugin.ui-cordis.desc', detail: 'plugin.ui-cordis.detail' },
  'ui-workflow-run': { category: 'ui', description: 'plugin.ui-workflow-run.desc', detail: 'plugin.ui-workflow-run.detail' },
  'ui-deliverables': { category: 'ui', description: 'plugin.ui-deliverables.desc', detail: 'plugin.ui-deliverables.detail' },
  'ui-workspace': { category: 'ui', description: 'plugin.ui-workspace.desc', detail: 'plugin.ui-workspace.detail' },
  'ui-jobs': { category: 'ui', description: 'plugin.ui-jobs.desc', detail: 'plugin.ui-jobs.detail' },
  'ui-goal': { category: 'ui', description: 'plugin.ui-goal.desc', detail: 'plugin.ui-goal.detail' },
  'ui-message-feedback': { category: 'ui', description: 'plugin.ui-message-feedback.desc', detail: 'plugin.ui-message-feedback.detail' },
  'ui-model-selection': { category: 'ui', description: 'plugin.ui-model-selection.desc', detail: 'plugin.ui-model-selection.detail' },
  'ui-permission': { category: 'ui', description: 'plugin.ui-permission.desc', detail: 'plugin.ui-permission.detail' },
  'ui-agent-preset': { category: 'ui', description: 'plugin.ui-agent-preset.desc', detail: 'plugin.ui-agent-preset.detail' },
  'ui-plan': { category: 'ui', description: 'plugin.ui-plan.desc', detail: 'plugin.ui-plan.detail' },
  'ui-user-questions': { category: 'ui', description: 'plugin.ui-user-questions.desc', detail: 'plugin.ui-user-questions.detail' },
  'ui-trajectory': { category: 'ui', description: 'plugin.ui-trajectory.desc', detail: 'plugin.ui-trajectory.detail' },
  'ui-input-trigger': { category: 'ui', description: 'plugin.ui-input-trigger.desc', detail: 'plugin.ui-input-trigger.detail' },
  'ui-commands': { category: 'ui', description: 'plugin.ui-commands.desc', detail: 'plugin.ui-commands.detail' },
  'ui-skill': { category: 'ui', description: 'plugin.ui-skill.desc', detail: 'plugin.ui-skill.detail' },
  'ui-subagent': { category: 'ui', description: 'plugin.ui-subagent.desc', detail: 'plugin.ui-subagent.detail' },
}

/**
 * Look up one entry by Loader id.
 * @param entryId - the Loader entry id of the plugin row.
 * @returns the plugin metadata, or undefined for unknown ids.
 */
export function pluginMetaOf(entryId: string): PluginMeta | undefined {
  return KNOWN_PLUGINS[entryId]
}
