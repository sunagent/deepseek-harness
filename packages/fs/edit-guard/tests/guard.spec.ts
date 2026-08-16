// Read-before-edit guard behavior tests.

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'

/** Fake session with a stable id for guard lookups. */
function fakeSession(): { session: { id: string } } {
  return { session: { id: 'guard-test-session' } }
}

/** Minimal exec object shaped like a frozen ToolExecution. */
function execFor(
  toolName: string,
  args: Record<string, unknown>,
  agent: { session: { id: string } } | undefined,
): unknown {
  return { name: toolName, arguments: args, agent }
}

describe('edit-guard', () => {
  let guard: ((exec: unknown) => string | undefined) | undefined

  beforeEach(() => {
    // Install the plugin against a stub tools registry surface.
    const registry = {
      guard: (fn: (exec: unknown) => string | undefined) => {
        guard = fn
        return () => { guard = undefined }
      },
    }
    const stubCtx = {
      on: (event: string, cb: (exec: unknown, result: unknown) => void) => {
        if (event === 'tools/result') listeners.push(cb)
        return () => {}
      },
      tools: registry,
      effect: (fn: () => unknown) => fn(),
    }
    ;(apply as unknown as (c: unknown, cfg: unknown) => void)(stubCtx, { enabled: true })
  })

  const listeners: Array<(exec: unknown, result: unknown) => void> = []

  afterEach(() => {
    guard = undefined
  })

  it('rejects str_replace on a file the session never read', () => {
    const result = guard!(execFor('str_replace_editor', {
      command: 'str_replace', path: '/ws/a1.ts', old_str: 'x', new_str: 'y',
    }, fakeSession()))
    expect(result).toContain('without reading it first')
    expect(result).toContain('/ws/a1.ts')
  })

  it('allows str_replace after a successful read of the same path', () => {
    const session = fakeSession()
    listeners.forEach((cb) => { cb(execFor('read', { path: '/ws/a2.ts' }, session), { isError: false }) })
    const result = guard!(execFor('str_replace_editor', {
      command: 'str_replace', path: '/ws/a2.ts', old_str: 'x', new_str: 'y',
    }, session))
    expect(result).toBeUndefined()
  })

  it('does not count a failed read as evidence', () => {
    const session = fakeSession()
    listeners.forEach((cb) => { cb(execFor('read', { path: '/ws/a3.ts' }, session), { isError: true }) })
    const result = guard!(execFor('str_replace_editor', {
      command: 'str_replace', path: '/ws/a3.ts', old_str: 'x', new_str: 'y',
    }, session))
    expect(result).toContain('without reading it first')
  })

  it('treats a str_replace_editor view as read evidence', () => {
    const session = fakeSession()
    listeners.forEach((cb) => { cb(execFor('str_replace_editor', {
      command: 'view', path: '/ws/a4.ts',
    }, session), { isError: false }) })
    const result = guard!(execFor('str_replace_editor', {
      command: 'insert', path: '/ws/a4.ts', insert_line: 1, new_str: 'z',
    }, session))
    expect(result).toBeUndefined()
  })

  it('ignores non-edit commands and agent-less executions', () => {
    const result = guard!(execFor('str_replace_editor', {
      command: 'view', path: '/ws/a5.ts',
    }, fakeSession()))
    expect(result).toBeUndefined()
    const system = guard!(execFor('str_replace_editor', {
      command: 'str_replace', path: '/ws/a6.ts', old_str: 'x', new_str: 'y',
    }, undefined))
    expect(system).toBeUndefined()
  })
})
