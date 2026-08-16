/**
 * Catalog of the shipped plugin entries: category + one-line description key.
 * Entry ids come from the dsh-base / dsh-web-app cordis patches; unknown or
 * user-authored entries fall back to the `other` category with a generic
 * description. Description copy lives in the locale dictionaries
 * (`plugin.<id>.desc`), so this table stays language-neutral.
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

/** One known entry: its UI category and description locale key. */
export interface PluginMeta {
  readonly category: PluginCategory
  readonly description: PluginInventoryLocaleKey
}

/** The shipped plugin catalog. */
export const KNOWN_PLUGINS: Readonly<Record<string, PluginMeta>> = {
  'agent': { category: 'core', description: 'plugin.agent.desc' },
  'agent-loop': { category: 'core', description: 'plugin.agent-loop.desc' },
  'agent-default-model': { category: 'core', description: 'plugin.agent-default-model.desc' },
  'agent-instructions': { category: 'core', description: 'plugin.agent-instructions.desc' },
  'system-prompt': { category: 'core', description: 'plugin.system-prompt.desc' },
  'session': { category: 'core', description: 'plugin.session.desc' },
  'session-title': { category: 'core', description: 'plugin.session-title.desc' },
  'session-title-llm': { category: 'core', description: 'plugin.session-title-llm.desc' },
  'session-checkpoint-policy': { category: 'core', description: 'plugin.session-checkpoint-policy.desc' },
  'session-persistence-jsonl': { category: 'core', description: 'plugin.session-persistence-jsonl.desc' },
  'session-projection': { category: 'core', description: 'plugin.session-projection.desc' },
  'session-projection-cache': { category: 'core', description: 'plugin.session-projection-cache.desc' },
  'session-stats': { category: 'core', description: 'plugin.session-stats.desc' },
  'session-telemetry-otel': { category: 'core', description: 'plugin.session-telemetry-otel.desc' },
  'commands': { category: 'core', description: 'plugin.commands.desc' },
  'command-feedback': { category: 'core', description: 'plugin.command-feedback.desc' },
  'user-questions': { category: 'core', description: 'plugin.user-questions.desc' },
  'approval': { category: 'core', description: 'plugin.approval.desc' },
  'permission': { category: 'core', description: 'plugin.permission.desc' },
  'timer': { category: 'core', description: 'plugin.timer.desc' },
  'attachment-local': { category: 'core', description: 'plugin.attachment-local.desc' },
  'agent-presets': { category: 'core', description: 'plugin.agent-presets.desc' },
  'llm': { category: 'core', description: 'plugin.llm.desc' },
  'llm-deepseek': { category: 'core', description: 'plugin.llm-deepseek.desc' },
  'llm-pi-ai': { category: 'core', description: 'plugin.llm-pi-ai.desc' },
  'llm-retry': { category: 'core', description: 'plugin.llm-retry.desc' },
  'repeat-tool-reminder': { category: 'core', description: 'plugin.repeat-tool-reminder.desc' },
  'timeout-policy': { category: 'core', description: 'plugin.timeout-policy.desc' },
  'tools': { category: 'tools', description: 'plugin.tools.desc' },
  'tool-bash': { category: 'tools', description: 'plugin.tool-bash.desc' },
  'tool-pwsh': { category: 'tools', description: 'plugin.tool-pwsh.desc' },
  'tool-fs': { category: 'tools', description: 'plugin.tool-fs.desc' },
  'tool-fs-search': { category: 'tools', description: 'plugin.tool-fs-search.desc' },
  'tool-str-replace-editor': { category: 'tools', description: 'plugin.tool-str-replace-editor.desc' },
  'tool-todo': { category: 'tools', description: 'plugin.tool-todo.desc' },
  'tool-web': { category: 'tools', description: 'plugin.tool-web.desc' },
  'tool-jobs': { category: 'tools', description: 'plugin.tool-jobs.desc' },
  'tool-result-pruner': { category: 'tools', description: 'plugin.tool-result-pruner.desc' },
  'sandbox': { category: 'tools', description: 'plugin.sandbox.desc' },
  'sandbox-policy': { category: 'tools', description: 'plugin.sandbox-policy.desc' },
  'bash-sandbox': { category: 'tools', description: 'plugin.bash-sandbox.desc' },
  'pwsh-sandbox': { category: 'tools', description: 'plugin.pwsh-sandbox.desc' },
  'fs-sandbox': { category: 'tools', description: 'plugin.fs-sandbox.desc' },
  'fs-observation-policy': { category: 'tools', description: 'plugin.fs-observation-policy.desc' },
  'subprocess': { category: 'tools', description: 'plugin.subprocess.desc' },
  'shell-env': { category: 'tools', description: 'plugin.shell-env.desc' },
  'spill-local': { category: 'tools', description: 'plugin.spill-local.desc' },
  'spill-policy': { category: 'tools', description: 'plugin.spill-policy.desc' },
  'web': { category: 'tools', description: 'plugin.web.desc' },
  'skill': { category: 'skills', description: 'plugin.skill.desc' },
  'skill-badge': { category: 'skills', description: 'plugin.skill-badge.desc' },
  'skill-filesystem': { category: 'skills', description: 'plugin.skill-filesystem.desc' },
  'tool-skill': { category: 'skills', description: 'plugin.tool-skill.desc' },
  'subagent': { category: 'skills', description: 'plugin.subagent.desc' },
  'subagent-fork-in-process': { category: 'skills', description: 'plugin.subagent-fork-in-process.desc' },
  'subagent-spawn-in-process': { category: 'skills', description: 'plugin.subagent-spawn-in-process.desc' },
  'tool-subagent': { category: 'skills', description: 'plugin.tool-subagent.desc' },
  'tool-subagent-control': { category: 'skills', description: 'plugin.tool-subagent-control.desc' },
  'tool-subagent-fork': { category: 'skills', description: 'plugin.tool-subagent-fork.desc' },
  'tool-subagent-list-agents': { category: 'skills', description: 'plugin.tool-subagent-list-agents.desc' },
  'tool-subagent-report': { category: 'skills', description: 'plugin.tool-subagent-report.desc' },
  'goal': { category: 'goals', description: 'plugin.goal.desc' },
  'goal-round-driver': { category: 'goals', description: 'plugin.goal-round-driver.desc' },
  'command-goal': { category: 'goals', description: 'plugin.command-goal.desc' },
  'tool-goal': { category: 'goals', description: 'plugin.tool-goal.desc' },
  'plan-mode': { category: 'goals', description: 'plugin.plan-mode.desc' },
  'tool-workflow': { category: 'goals', description: 'plugin.tool-workflow.desc' },
  'workflow-worker-thread': { category: 'goals', description: 'plugin.workflow-worker-thread.desc' },
  'tool-ralph': { category: 'goals', description: 'plugin.tool-ralph.desc' },
  'compaction-basic': { category: 'goals', description: 'plugin.compaction-basic.desc' },
  'command-compact': { category: 'goals', description: 'plugin.command-compact.desc' },
  'token-meter': { category: 'goals', description: 'plugin.token-meter.desc' },
  'storage': { category: 'data', description: 'plugin.storage.desc' },
  'storage-json': { category: 'data', description: 'plugin.storage-json.desc' },
  'storage-domain': { category: 'data', description: 'plugin.storage-domain.desc' },
  'settings': { category: 'data', description: 'plugin.settings.desc' },
  'credentials': { category: 'data', description: 'plugin.credentials.desc' },
  'message-feedback': { category: 'data', description: 'plugin.message-feedback.desc' },
  'session-log-download': { category: 'data', description: 'plugin.session-log-download.desc' },
  'session-query-sqlite': { category: 'data', description: 'plugin.session-query-sqlite.desc' },
  'workspace': { category: 'data', description: 'plugin.workspace.desc' },
  'webserver': { category: 'host', description: 'plugin.webserver.desc' },
  'web-runtime': { category: 'host', description: 'plugin.web-runtime.desc' },
  'web-startup': { category: 'host', description: 'plugin.web-startup.desc' },
  'api-gateway': { category: 'host', description: 'plugin.api-gateway.desc' },
  'connection': { category: 'host', description: 'plugin.connection.desc' },
  'api-remotes': { category: 'host', description: 'plugin.api-remotes.desc' },
  'client-runtime': { category: 'host', description: 'plugin.client-runtime.desc' },
  'modules': { category: 'host', description: 'plugin.modules.desc' },
  'typert': { category: 'host', description: 'plugin.typert.desc' },
  'typert-gateway': { category: 'host', description: 'plugin.typert-gateway.desc' },
  'typert-loader': { category: 'host', description: 'plugin.typert-loader.desc' },
  'plugin-inventory': { category: 'host', description: 'plugin.plugin-inventory.desc' },
  'cordis-host-runner': { category: 'host', description: 'plugin.cordis-host-runner.desc' },
  'cordis-client-runner': { category: 'host', description: 'plugin.cordis-client-runner.desc' },
  'code-runtime': { category: 'host', description: 'plugin.code-runtime.desc' },
  'directory-picker': { category: 'host', description: 'plugin.directory-picker.desc' },
  'hmr': { category: 'host', description: 'plugin.hmr.desc' },
  'client-hmr': { category: 'host', description: 'plugin.client-hmr.desc' },
  'web-search-deepseek': { category: 'host', description: 'plugin.web-search-deepseek.desc' },
  'jobs': { category: 'host', description: 'plugin.jobs.desc' },
  'locale': { category: 'ui', description: 'plugin.locale.desc' },
  'ui-theme': { category: 'ui', description: 'plugin.ui-theme.desc' },
  'ui-layout': { category: 'ui', description: 'plugin.ui-layout.desc' },
  'ui-sidebar': { category: 'ui', description: 'plugin.ui-sidebar.desc' },
  'ui-settings': { category: 'ui', description: 'plugin.ui-settings.desc' },
  'ui-settings-general': { category: 'ui', description: 'plugin.ui-settings-general.desc' },
  'ui-settings-models': { category: 'ui', description: 'plugin.ui-settings-models.desc' },
  'ui-settings-plugin-inventory': { category: 'ui', description: 'plugin.ui-settings-plugin-inventory.desc' },
  'ui-settings-plugins': { category: 'ui', description: 'plugin.ui-settings-plugins.desc' },
  'ui-conversation': { category: 'ui', description: 'plugin.ui-conversation.desc' },
  'ui-tool': { category: 'ui', description: 'plugin.ui-tool.desc' },
  'ui-cordis': { category: 'ui', description: 'plugin.ui-cordis.desc' },
  'ui-workflow-run': { category: 'ui', description: 'plugin.ui-workflow-run.desc' },
  'ui-deliverables': { category: 'ui', description: 'plugin.ui-deliverables.desc' },
  'ui-workspace': { category: 'ui', description: 'plugin.ui-workspace.desc' },
  'ui-jobs': { category: 'ui', description: 'plugin.ui-jobs.desc' },
  'ui-goal': { category: 'ui', description: 'plugin.ui-goal.desc' },
  'ui-message-feedback': { category: 'ui', description: 'plugin.ui-message-feedback.desc' },
  'ui-model-selection': { category: 'ui', description: 'plugin.ui-model-selection.desc' },
  'ui-permission': { category: 'ui', description: 'plugin.ui-permission.desc' },
  'ui-agent-preset': { category: 'ui', description: 'plugin.ui-agent-preset.desc' },
  'ui-plan': { category: 'ui', description: 'plugin.ui-plan.desc' },
  'ui-user-questions': { category: 'ui', description: 'plugin.ui-user-questions.desc' },
  'ui-trajectory': { category: 'ui', description: 'plugin.ui-trajectory.desc' },
  'ui-input-trigger': { category: 'ui', description: 'plugin.ui-input-trigger.desc' },
  'ui-commands': { category: 'ui', description: 'plugin.ui-commands.desc' },
  'ui-skill': { category: 'ui', description: 'plugin.ui-skill.desc' },
  'ui-subagent': { category: 'ui', description: 'plugin.ui-subagent.desc' },
}

/** Look up one entry by Loader id; unknown ids return undefined. */
export function pluginMetaOf(entryId: string): PluginMeta | undefined {
  return KNOWN_PLUGINS[entryId]
}
