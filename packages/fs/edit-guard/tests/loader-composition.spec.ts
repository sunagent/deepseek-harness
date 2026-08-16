// REAL-composition test: the guard is wired into the tool registry through the
// real Loader, records reads from the real tools/result stream, and blocks
// unread edits through the real execute pipeline (guard denial before dispatch).
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import AgentRegistry, { Inbox } from '@deepseek-ai/dsh-agent'
import type { Agent } from '@deepseek-ai/dsh-agent'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import ToolRuntime, { defineTool, type ToolExecutionResult } from '@deepseek-ai/dsh-tools'
import * as EditGuard from '@deepseek-ai/dsh-edit-guard'
import { Session, SessionId } from '@deepseek-ai/dsh-session'
import { CallId } from '@deepseek-ai/dsh-llm'

let root: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (root !== undefined) await rm(root, { recursive: true, force: true })
  root = undefined
})

function agent(ctx: Context): Agent {
  const scope = ctx.plugin(() => {})
  const id = SessionId('guard-loader-agent')
  const session = Session.create(id)
  const value: Agent = {
    id, options: {}, session, inbox: new Inbox(session, { inserted: () => {}, discarded: () => {}, claimed: () => {} }),
    status: 'idle', ctx: scope.ctx,
    followup: () => {}, steer: () => {}, inject: () => {}, send: () => {}, cancel() {},
    runMaintenance: task => task(new AbortController().signal),
    whenIdle: () => Promise.resolve(),
  }
  ctx.agents.register(value)
  return value
}

async function boot(): Promise<Context> {
  root = await mkdtemp(join(tmpdir(), 'dsh-edit-guard-loader-'))
  const configPath = join(root, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-agent'",
    "- name: '@deepseek-ai/dsh-system-prompt'",
    "- name: '@deepseek-ai/dsh-tools'",
    "- name: '@deepseek-ai/dsh-edit-guard'",
    '',
  ].join('\n'))

  const ctx = new Context()
  context = ctx
  ctx.baseUrl = pathToFileURL(root).href + '/'
  await ctx.plugin(Loader)
  ctx.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-agent', AgentRegistry],
    ['@deepseek-ai/dsh-system-prompt', SystemPrompt],
    ['@deepseek-ai/dsh-tools', ToolRuntime],
    ['@deepseek-ai/dsh-edit-guard', EditGuard],
  ])
  ctx.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof ctx.loader.internal>
  await ctx.loader.create({ name: 'cordis:include', config: { path: pathToFileURL(configPath).href } })
  await ctx.loader.await()
  return ctx
}

/** Call a stub tool through the real registry pipeline (guard included). */
function call(ctx: Context, owner: Agent, name: string, args: Record<string, unknown>): Promise<ToolExecutionResult> {
  return ctx.tools.execute({
    signal: new AbortController().signal,
    callId: CallId(`loader-${name}-${Math.random().toString(36).slice(2)}`),
    name,
    arguments: args,
    agent: owner,
  })
}

function text(result: ToolExecutionResult): string {
  return result.content.filter(block => block.type === 'text').map(block => block.text).join('')
}

describe('edit-guard real Loader composition through cordis.yml', () => {
  it('denies str_replace on an unread file and allows it after a successful read', async () => {
    const ctx = await boot()
    // Stub tools that only exist to carry the guard's name checks.
    ctx.tools.register(defineTool({
      name: 'read',
      description: 'Read a file.',
      parameters: { path: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { content: { type: 'string', required: true } } },
        render: (_args, value) => [{ type: 'text', text: value.content }],
      },
      execute: async () => ({ content: 'file body' }),
    }))
    ctx.tools.register(defineTool({
      name: 'str_replace_editor',
      description: 'Edit a file with str_replace/insert/view.',
      parameters: { command: { type: 'string', required: true }, path: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true } } },
        render: (_args, value) => [{ type: 'text', text: value.ok ? 'edited' : 'failed' }],
      },
      execute: async () => ({ ok: true }),
    }))

    const owner = agent(ctx)
    const editArgs = { command: 'str_replace', path: '/ws/l1.ts', old_str: 'a', new_str: 'b' }

    // Unread: the guard denies before dispatch, so the stub never runs.
    const denied = await call(ctx, owner, 'str_replace_editor', editArgs)
    expect(denied.isError).toBe(true)
    expect(text(denied)).toContain('without reading it first')
    expect(text(denied)).toContain('/ws/l1.ts')

    // A successful read through the real pipeline records evidence...
    const read = await call(ctx, owner, 'read', { path: '/ws/l1.ts' })
    expect(read.isError).toBe(false)
    // ...and the same edit now dispatches to the stub.
    const allowed = await call(ctx, owner, 'str_replace_editor', editArgs)
    expect(allowed.isError).toBe(false)
    expect(text(allowed)).toBe('edited')
  }, 30_000)

  it('does not count a failed read as evidence', async () => {
    const ctx = await boot()
    ctx.tools.register(defineTool({
      name: 'read',
      description: 'Read a file.',
      parameters: { path: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { content: { type: 'string', required: true } } },
        render: (_args, value) => [{ type: 'text', text: value.content }],
      },
      execute: async () => { throw new Error('no such file') },
    }))
    ctx.tools.register(defineTool({
      name: 'str_replace_editor',
      description: 'Edit a file with str_replace/insert/view.',
      parameters: { command: { type: 'string', required: true }, path: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true } } },
        render: (_args, value) => [{ type: 'text', text: value.ok ? 'edited' : 'failed' }],
      },
      execute: async () => ({ ok: true }),
    }))

    const owner = agent(ctx)
    const failed = await call(ctx, owner, 'read', { path: '/ws/l2.ts' })
    expect(failed.isError).toBe(true)
    const denied = await call(ctx, owner, 'str_replace_editor', {
      command: 'str_replace', path: '/ws/l2.ts', old_str: 'a', new_str: 'b',
    })
    expect(denied.isError).toBe(true)
    expect(text(denied)).toContain('without reading it first')
  }, 30_000)

  it('treats a str_replace_editor view as read evidence for an insert', async () => {
    const ctx = await boot()
    ctx.tools.register(defineTool({
      name: 'str_replace_editor',
      description: 'Edit a file with str_replace/insert/view.',
      parameters: { command: { type: 'string', required: true }, path: { type: 'string', required: true } },
      output: {
        schema: { type: 'object', additionalProperties: false, properties: { ok: { type: 'boolean', required: true } } },
        render: (_args, value) => [{ type: 'text', text: value.ok ? 'edited' : 'failed' }],
      },
      execute: async () => ({ ok: true }),
    }))

    const owner = agent(ctx)
    const viewed = await call(ctx, owner, 'str_replace_editor', { command: 'view', path: '/ws/l3.ts' })
    expect(viewed.isError).toBe(false)
    const inserted = await call(ctx, owner, 'str_replace_editor', {
      command: 'insert', path: '/ws/l3.ts', insert_line: 1, new_str: 'z',
    })
    expect(inserted.isError).toBe(false)
  }, 30_000)
})
