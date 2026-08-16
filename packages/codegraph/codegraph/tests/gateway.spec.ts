// CodeGraph status gateway registration tests.
// The remote service must be MOUNTED (not merely defined): the browser card
// depends on ctx.get('codeGraphStatus') resolving through the typert gateway.

import { afterEach, describe, expect, it } from 'vitest'
import { Context, type Plugin } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import { CodeGraphStatusGateway } from '../src/index.ts'

const contexts: Context[] = []

afterEach(async () => {
  await Promise.all(contexts.splice(0).map(ctx => ctx.fiber.dispose()))
})

const activePlugin: Plugin.Function = () => {}

async function harness(): Promise<{ ctx: Context; gateway: CodeGraphStatusGateway }> {
  const ctx = new Context()
  contexts.push(ctx)
  await ctx.plugin(Loader)
  ctx.loader.builtins.active = activePlugin
  await ctx.plugin(CodeGraphStatusGateway)
  const gateway = ctx.get('codeGraphStatus') as CodeGraphStatusGateway
  return { ctx, gateway }
}

describe('CodeGraphStatusGateway', () => {
  it('publishes one direct status method under the codeGraphStatus namespace', async () => {
    const { gateway } = await harness()
    expect(gateway.typertRemote).toMatchObject({
      serviceKey: 'codeGraphStatus',
      namespace: 'codeGraphStatus',
    })
    expect(remoteMethods(gateway)).toEqual([
      { method: 'status', invocation: { kind: 'direct' } },
    ])
  })

  it('reports the bridge state without a live codegraph engine', async () => {
    const { gateway } = await harness()
    const status = await gateway.status()
    expect(status.initialized).toBe(false)
    expect(status.state).toBe('idle')
    expect(status.stats).toBeNull()
  })
})
