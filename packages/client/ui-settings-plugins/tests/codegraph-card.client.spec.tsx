// @vitest-environment jsdom
/**
 * CodeGraphCard: read-only index status presentation. These specs pin the
 * rendered states — indexing progress, ready stats, error, and idle.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-web-react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { CodeGraphIndexStatus } from '@deepseek-ai/dsh-codegraph/types'
import type { CodeGraphCardState } from '../src/client/codegraph-card-controller.ts'
import { CodeGraphCard, type CodeGraphCardProps } from '../src/client/CodeGraphCard.tsx'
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
})

const ready = (): CodeGraphIndexStatus => ({
  initialized: true,
  state: 'ready',
  progress: { phase: 'done', filesDone: 10, filesTotal: 10 },
  stats: { files: 10, chunks: 42, symbols: 100, calls: 300 },
  lastIndexedAt: 1234567890,
  lastError: null,
  workspace: 'w',
  indexDir: 'd',
})

function renderCard(state: CodeGraphCardState) {
  const store = createSnapshotStore(state)
  const props = { t, useCodeGraphCard: bindSnapshotSelector(store) } as unknown as CodeGraphCardProps
  return render(<CodeGraphCard {...props} />)
}

describe('CodeGraphCard', () => {
  it('renders indexing state with a progress bar and counts', () => {
    const { container } = renderCard({ status: 'ready', index: indexing() })
    expect(container.querySelector('[data-codegraph-card]')).not.toBeNull()
    expect(container.textContent).toContain('Indexing')
    expect(container.textContent).toContain('3/10')
    expect(container.querySelector('[role="progressbar"]')).not.toBeNull()
  })

  it('renders ready stats', () => {
    const { container } = renderCard({ status: 'ready', index: ready() })
    expect(container.textContent).toContain('Ready')
    expect(container.textContent).toContain('10')
    expect(container.textContent).toContain('42')
    expect(container.textContent).toContain('100')
  })

  it('renders error state', () => {
    const { container } = renderCard({ status: 'error' })
    expect(container.textContent).toContain('unavailable')
  })

  it('renders nothing for an unavailable bridge', () => {
    const { container } = renderCard({ status: 'unavailable' })
    expect(container.querySelector('[data-codegraph-card]')).toBeNull()
  })

  it('renders idle hint before the first build', () => {
    const { container } = renderCard({ status: 'ready', index: { ...indexing(), state: 'idle' } })
    expect(container.textContent).toContain('No index yet')
  })

  it('renders the failure message after a failed build', () => {
    const { container } = renderCard({
      status: 'ready',
      index: { ...indexing(), state: 'error', lastError: 'boom' },
    })
    expect(container.textContent).toContain('failed')
    expect(container.textContent).toContain('boom')
  })
})
