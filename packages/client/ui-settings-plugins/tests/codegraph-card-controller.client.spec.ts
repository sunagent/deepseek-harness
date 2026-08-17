// @vitest-environment jsdom
/**
 * CodeGraphCardController: polls the codeGraphStatus Remote fast while an
 * index is building, then settles into a low-frequency refresh once the index
 * is ready. These specs pin the snapshot transitions, the cadence switch, and
 * the dispose behavior.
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
  embeddingProvider: 'local',
  modelName: 'm',
  reindexCount: 0,
  lastReindexedAt: null,
  alive: true,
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
  embeddingProvider: 'local',
  modelName: 'm',
  reindexCount: 0,
  lastReindexedAt: null,
  alive: true,
  ...overrides,
})

type Script = {
  status?: () => Promise<unknown>
}

function fakeRemote(script: Script = {}) {
  const calls: { method: string; sessionId: string | null }[] = []
  const remote = {
    codeGraphStatus: {
      status: (sessionId?: string) => {
        calls.push({ method: 'status', sessionId: sessionId ?? null })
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

/**
 * Scheduler over vi fake timers; mirrors the timer SERVICE's repeating
 * interval (the real injection), so a controller that fails to normalize it
 * to a one-shot chain would re-register the interval on every refresh.
 */
function fakeSchedule() {
  const disposers: Array<() => void> = []
  const schedule = (callback: () => void, delay: number): (() => void) => {
    const id = setInterval(callback, delay)
    const dispose = (): void => { clearInterval(id) }
    disposers.push(dispose)
    return dispose
  }
  return { schedule, disposers }
}

function makeController(script: Script = {}, sessionId?: string) {
  const { remote, calls } = fakeRemote(script)
  const { schedule } = fakeSchedule()
  const controller = new CodeGraphCardController(remote, schedule, sessionId)
  return { controller, calls }
}

describe('CodeGraphCardController', () => {
  afterEach(() => { vi.useRealTimers() })

  it('starts loading, then publishes the first status snapshot', async () => {
    vi.useFakeTimers()
    const { controller, calls } = makeController({ status: () => Promise.resolve(indexing()) }, 'session-1')
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'loading' })

    await vi.advanceTimersByTimeAsync(0)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({
      status: 'ready',
      index: indexing(),
    })
    expect(calls).toEqual([{ method: 'status', sessionId: 'session-1' }])
  })

  it('keeps polling every 2s while indexing', async () => {
    vi.useFakeTimers()
    let answer = indexing()
    const { controller, calls } = makeController({ status: () => Promise.resolve(answer) })

    await vi.advanceTimersByTimeAsync(0)
    answer = indexing({ progress: { phase: 'parse', filesDone: 7, filesTotal: 10 } })
    await vi.advanceTimersByTimeAsync(2000)
    expect(calls).toHaveLength(2)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({
      status: 'ready',
      index: indexing({ progress: { phase: 'parse', filesDone: 7, filesTotal: 10 } }),
    })
  })

  it('settles to a 30s refresh once the index is ready', async () => {
    vi.useFakeTimers()
    let answer = indexing()
    const { controller, calls } = makeController({ status: () => Promise.resolve(answer) })

    await vi.advanceTimersByTimeAsync(0)
    answer = ready()
    await vi.advanceTimersByTimeAsync(2000)
    const fastCalls = calls.length
    // No fast poll while settled: the next tick is the 30s cadence.
    await vi.advanceTimersByTimeAsync(2000)
    expect(calls).toHaveLength(fastCalls)
    await vi.advanceTimersByTimeAsync(28000)
    expect(calls).toHaveLength(fastCalls + 1)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'ready', index: ready() })
  })

  it('publishes error when the Remote fails', async () => {
    vi.useFakeTimers()
    const { controller } = makeController({
      status: () => Promise.resolve({ ok: false, error: { code: 'x', message: 'boom' } }),
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'error' })
  })

  it('publishes error when the Remote rejects', async () => {
    vi.useFakeTimers()
    const { controller } = makeController({ status: () => Promise.reject(new Error('down')) })
    await vi.advanceTimersByTimeAsync(0)
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({ status: 'error' })
  })

  it('does not multiply polls when the injected scheduler repeats', async () => {
    vi.useFakeTimers()
    const { controller, calls } = makeController({ status: () => Promise.resolve(indexing()) })
    await vi.advanceTimersByTimeAsync(0)
    // One poll per 2s cadence. A leaky repeating interval would re-register
    // itself on every refresh and the poll count would grow super-linearly.
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toHaveLength(1 + Math.floor(10_000 / 2000))
    expect(controller.inject().hooks.codeGraphCard.getSnapshot()).toEqual({
      status: 'ready',
      index: indexing(),
    })
  })

  it('stops polling after dispose', async () => {
    vi.useFakeTimers()
    const { controller, calls } = makeController({ status: () => Promise.resolve(indexing()) })
    await vi.advanceTimersByTimeAsync(0)
    controller.dispose()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(calls).toHaveLength(1)
  })
})
