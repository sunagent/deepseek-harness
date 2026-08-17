// @vitest-environment jsdom
/**
 * CodeGraphIndexView: the full per-session index status panel rendered as a
 * conversation view tab. These specs pin every rendered state — bridge
 * absence, loading, remote error, indexing progress, ready stats (including
 * vectors), idle, failed build, and the engine/embedding/incremental metadata.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-web-react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { CodeGraphIndexStatus } from '@deepseek-ai/dsh-codegraph/types'
import type { CodeGraphCardState } from '../src/client/codegraph-card-controller.ts'
import {
  CodeGraphIndexView, embeddingText, phaseLabel, type CodeGraphIndexViewProps,
} from '../src/client/CodeGraphIndexView.tsx'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en): string => en[key]

const indexing = (): CodeGraphIndexStatus => ({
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
})

const ready = (): CodeGraphIndexStatus => ({
  initialized: true,
  state: 'ready',
  progress: { phase: 'done', filesDone: 10, filesTotal: 10 },
  stats: { files: 10, chunks: 42, symbols: 100, calls: 300, codeEmbeddings: 250, docEmbeddings: 50 },
  lastIndexedAt: 1700000000,
  lastError: null,
  workspace: 'w',
  indexDir: 'd',
  embeddingProvider: 'local',
  modelName: 'jina-model-ms',
  reindexCount: 3,
  lastReindexedAt: 1700000060,
  alive: true,
})

function renderView(state: CodeGraphCardState) {
  const store = createSnapshotStore(state)
  const props = { t, useCodeGraphCard: bindSnapshotSelector(store) } as unknown as CodeGraphIndexViewProps
  return render(<CodeGraphIndexView {...props} />)
}

describe('CodeGraphIndexView', () => {
  it('renders the unavailable hint when the bridge is absent', () => {
    const { container } = renderView({ status: 'unavailable' })
    const view = container.querySelector('[data-codegraph-view]')
    expect(view?.getAttribute('data-state')).toBe('unavailable')
    expect(container.textContent).toContain('unavailable')
  })

  it('renders the loading state while the first snapshot is pending', () => {
    const { container } = renderView({ status: 'loading' })
    expect(container.querySelector('[data-codegraph-view]')?.getAttribute('data-state')).toBe('loading')
    expect(container.textContent).toContain('Reading index status')
  })

  it('renders the error state when the remote call fails', () => {
    const { container } = renderView({ status: 'error' })
    expect(container.querySelector('[data-codegraph-view]')?.getAttribute('data-state')).toBe('error')
    expect(container.textContent).toContain('unavailable')
  })

  it('renders indexing progress with a human-readable stage', () => {
    const { container } = renderView({ status: 'ready', index: indexing() })
    const view = container.querySelector('[data-codegraph-view]')
    expect(view?.getAttribute('data-state')).toBe('indexing')
    expect(container.textContent).toContain('3/10')
    expect(container.textContent).toContain('30%')
    expect(container.textContent).toContain('Parsing code')
    expect(container.querySelector('[role="progressbar"]')).not.toBeNull()
  })

  it('renders ready stats with vectors plus engine, embedding and incremental metadata', () => {
    const { container } = renderView({ status: 'ready', index: ready() })
    const view = container.querySelector('[data-codegraph-view]')
    expect(view?.getAttribute('data-state')).toBe('ready')
    expect(container.textContent).toContain('Ready')
    expect(container.textContent).toContain('42')
    expect(container.textContent).toContain('100')
    expect(container.textContent).toContain('300')
    expect(container.textContent).toContain('300') // code 250 + doc 50 vectors
    expect(container.textContent).toContain('Engine')
    expect(container.textContent).toContain('Running')
    expect(container.textContent).toContain('Embedding')
    expect(container.textContent).toContain('local · jina-model-ms')
    expect(container.textContent).toContain('Workspace')
    expect(container.textContent).toContain('Index directory')
    expect(container.textContent).toContain('Incremental rebuilds')
    expect(container.textContent).toContain('3')
  })

  it('renders the engine and embedding metadata while idle', () => {
    const { container } = renderView({ status: 'ready', index: { ...indexing(), state: 'idle' } })
    expect(container.querySelector('[data-codegraph-view]')?.getAttribute('data-state')).toBe('idle')
    expect(container.textContent).toContain('No index yet')
    expect(container.textContent).toContain('Running')
    expect(container.textContent).toContain('local · m')
  })

  it('renders the failure message after a failed build', () => {
    const { container } = renderView({
      status: 'ready',
      index: { ...indexing(), state: 'error', lastError: 'boom' },
    })
    expect(container.querySelector('[data-codegraph-view]')?.getAttribute('data-state')).toBe('error')
    expect(container.textContent).toContain('failed')
    expect(container.textContent).toContain('boom')
  })

  it('renders the engine as unavailable when the bridge reports it dead', () => {
    const { container } = renderView({ status: 'ready', index: { ...ready(), alive: false } })
    expect(container.textContent).toContain('Unavailable')
  })

  it('renders a workspace mismatch notice when the session workspace differs', () => {
    const { container } = renderView({ status: 'ready', index: { ...ready(), sessionWorkspace: 'other' } })
    expect(container.querySelector('[data-workspace-mismatch]')).not.toBeNull()
    expect(container.textContent).toContain('Index serves')
    expect(container.textContent).toContain('this session')
  })

  it('omits the mismatch notice when the workspaces agree', () => {
    const { container } = renderView({ status: 'ready', index: { ...ready(), sessionWorkspace: 'w' } })
    expect(container.querySelector('[data-workspace-mismatch]')).toBeNull()
  })
})

describe('phaseLabel', () => {
  it.each([
    ['discover', 'Scanning files'],
    ['parse', 'Parsing code'],
    ['embed', 'Generating vectors'],
    ['done', 'Done'],
  ] as const)('maps the %s stage to a readable label', (phase, expected) => {
    expect(phaseLabel(t, phase)).toBe(expected)
  })

  it('passes unknown phases through unchanged', () => {
    expect(phaseLabel(t, 'mystery')).toBe('mystery')
  })
})

describe('embeddingText', () => {
  it('renders a dash when no provider is configured yet', () => {
    expect(embeddingText(t, { ...ready(), embeddingProvider: null, modelName: null })).toBe('—')
  })

  it('renders the off state for the none provider', () => {
    expect(embeddingText(t, { ...ready(), embeddingProvider: 'none' })).toBe('Off (graph + BM25 only)')
  })

  it('renders provider and model for a configured provider', () => {
    expect(embeddingText(t, ready())).toBe('local · jina-model-ms')
  })

  it('renders only the provider when the model is absent', () => {
    expect(embeddingText(t, { ...ready(), modelName: null })).toBe('local')
  })
})
