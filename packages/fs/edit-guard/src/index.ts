/**
 * Read-before-edit guard: refuses `str_replace_editor` `str_replace`/`insert`
 * edits on files the session has not read first. The guard tracks successful
 * reads (tool-fs `read` and the editor's own `view`) per session from the
 * `tools/result` stream, then blocks stale edits with an actionable denial.
 * Ported from the DeerFlow IDE read_id evidence gate.
 * @module @deepseek-ai/dsh-edit-guard
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
// Type-only: activates the dsh-tools Context.tools / Events['tools/result'] merges.
import type {} from '@deepseek-ai/dsh-tools'

export const name = 'edit-guard'
export const inject = ['tools']

/** Deployment configuration for the read-before-edit guard. */
export interface Config {
  /** Master switch; disable to restore unconditional editing. */
  enabled?: boolean
}

/** Schemastery configuration for the plugin row. */
export const Config: z<Config> = z.object({
  enabled: z.boolean().default(true),
})

/** Per-session set of absolute paths that were read successfully. */
const READ_PATHS = new Map<string, Set<string>>()

/** Record one successful read of an absolute path for a session. */
function recordRead(sessionId: string, path: string): void {
  if (path === '') return
  let paths = READ_PATHS.get(sessionId)
  if (paths === undefined) {
    paths = new Set()
    READ_PATHS.set(sessionId, paths)
  }
  paths.add(path)
}

/** Whether a session read the given path at some earlier point. */
function hasRead(sessionId: string, path: string): boolean {
  return READ_PATHS.get(sessionId)?.has(path) ?? false
}

/**
 * Register the read tracker and the edit guard.
 * @param ctx - registrant context carrying the tool registry.
 * @param config - deployment configuration.
 */
export function apply(ctx: Context, config: Config): void {
  if (config.enabled === false) return

  // Observe successful reads from both the dedicated tool and the editor's
  // view command; failures never count as evidence.
  ctx.on('tools/result', (exec, result) => {
    if (exec.agent === undefined || result.isError) return
    const sessionId = String(exec.agent.session.id)
    const args = exec.arguments as Record<string, unknown> | null | undefined
    if (typeof args !== 'object' || args === null) return
    if (exec.name === 'read' && typeof args.path === 'string') {
      recordRead(sessionId, args.path)
      return
    }
    if (exec.name === 'str_replace_editor' && args.command === 'view' && typeof args.path === 'string') {
      recordRead(sessionId, args.path)
    }
  })

  // Block edits on unread files. Agent-less executions are system-level and
  // pass; create-new-file paths are covered by the editor's own semantics
  // (statExisting requires an existing file for str_replace/insert anyway).
  const dispose = ctx.tools.guard((exec) => {
    if (exec.agent === undefined) return undefined
    if (exec.name !== 'str_replace_editor') return undefined
    const args = exec.arguments as Record<string, unknown> | null | undefined
    if (typeof args !== 'object' || args === null) return undefined
    if (args.command !== 'str_replace' && args.command !== 'insert') return undefined
    const path = typeof args.path === 'string' ? args.path : ''
    if (path === '') return undefined
    const sessionId = String(exec.agent.session.id)
    if (hasRead(sessionId, path)) return undefined
    return `Editing ${path} without reading it first: call read (or str_replace_editor view) on the file before editing, so old_str anchors match the current content instead of failing stale.`
  })
  ctx.effect(() => () => { dispose() }, 'edit-guard: read-before-edit')
}
