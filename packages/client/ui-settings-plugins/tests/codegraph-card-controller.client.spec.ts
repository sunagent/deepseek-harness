/**
 * CodeGraphCardController: polls the codeGraphStatus Remote while an index is
 * building, then stops. These specs pin the snapshot transitions and the
 * stop-on-settle behavior.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CodeGraphIndexStatus } from '@deepseek-ai/dsh-codegraph/types'
import { CodeGraphCardController } from '../src/client/codegraph-card-controller.ts'

const indexing = (overrides: Partial<CodeGraphIndexStatus> = {}): CodeGraphIndexStatus => ({
  initialized: true,
  state: 'indexing',
  progress: { phase: 'parse', filesDone: 3, filesTotal: 10 },
  stats: null,
  lastIndexedAt: null,
  lastError: null,
  workspace: 'w',
  indexDir: 'd',
  ...overrides,
})

const ready = (overrides: Partial<CodeGraphIndexStatus> = {}): CodeGraphIndexStatus => ({
  initialized: true,
  state: 'ready',
  progress: { phase: 'done', filesDone: 10, filesTotal: 10 },
  stats: { files: 10, chunks: 42, symbols: 100, calls: 300 },
  lastIndexedAt: 1234567890,
  lastError: null,
  workspace: 'w',
  indexDir: 'd',
  ...overrides,
})

type Script = {
  status?: () => Promise<unknown>
}

function fakeRemote(script: Script = {}) {
  const calls: { method: string }[] = []
  const remote = {
    codeGraphStatus: {
      status: () => {
        calls.push({ method: 'status' })
        const business = script.status === undefined
          ? Promise.resolve(indexing())
          : script.status()
        return business.then((v) => {
          const envelope = v as { ok?: boolean }
          return envelope.ok === false ? v : { ok: true, value: v }
        })
      },
    },
  } as never
  return { remote, calls }
}

describe('CodeGraphCardController', () => {
  afterEach(() => { vi.useRealTimers() })

  it('starts loading, then publishes the first status snapshot', async () => {
    vi.useFakeTimers()
    const { remote, calls } = fakeRemote({ status: () => Promise.resolve(indexing()) })
    const controller = new CodeGraphCardController(remote)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'loading' })

    await vi.advanceTimersByTimeAsync(0)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({
      status: 'ready',
      index: indexing(),
    })
    expect(calls).toEqual([{ method: 'status' }])
  })

  it('keeps polling while indexing', async () => {
    vi.useFakeTimers()
    let answer = indexing()
    const { remote, calls } = fakeRemote({ status: () => Promise.resolve(answer) })
    const controller = new CodeGraphCardController(remote)

    await vi.advanceTimersByTimeAsync(0)
    answer = indexing({ progress: { phase: 'parse', filesDone: 7, filesTotal: 10 } })
    await vi.advanceTimersByTimeAsync(2000)
    expect(calls).toHaveLength(2)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({
      status: 'ready',
      index: indexing({ progress: { phase: 'parse', filesDone: 7, filesTotal: 10 } }),
    })
  })

  it('stops polling once the index is ready', async () => {
    vi.useFakeTimers()
    let answer = indexing()
    const { remote, calls } = fakeRemote({ status: () => Promise.resolve(answer) })
    const controller = new CodeGraphCardController(remote)

    await vi.advanceTimersByTimeAsync(0)
    answer = ready()
    await vi.advanceTimersByTimeAsync(2000)
    const settledCalls = calls.length
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toHaveLength(settledCalls)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'ready', index: ready() })
  })

  it('publishes error when the Remote fails', async () => {
    vi.useFakeTimers()
    const { remote } = fakeRemote({
      status: () => Promise.resolve({ ok: false, error: { code: 'x', message: 'boom' } }),
    })
    const controller = new CodeGraphCardController(remote)
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'error' })
  })

  it('publishes error when the Remote rejects', async () => {
    vi.useFakeTimers()
    const { remote } = fakeRemote({ status: () => Promise.reject(new Error('down')) })
    const controller = new CodeGraphCardController(remote)
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'error' })
  })
})
