// Model-guidance and text-fallback unit tests: the system-prompt line the
// model sees every turn (renderIndexGuidance), the grep->hit shape conversion
// (toTextFallbackHits), and the fallback search orchestration
// (textFallbackSearch).

import { describe, expect, it } from 'vitest'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { renderIndexGuidance, textFallbackSearch, toTextFallbackHits } from '../src/index.ts'
import type { CodeGraphIndexStatus } from '../src/service.ts'

const baseStatus = (overrides: Partial<CodeGraphIndexStatus> = {}): CodeGraphIndexStatus => ({
  initialized: true,
  state: 'ready',
  progress: { phase: 'done', filesDone: 10, filesTotal: 10 },
  stats: { files: 10, chunks: 42, symbols: 100, calls: 300 },
  lastIndexedAt: 1,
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

const exec = {
  callId: 'call-1',
  agent: undefined,
  signal: new AbortController().signal,
} as unknown as ToolRunContext

describe('renderIndexGuidance', () => {
  it('tells the model the index is ready with coverage and routing', () => {
    const text = renderIndexGuidance(baseStatus(), 'F:/repo')
    expect(text).toContain('CodeGraph index ready for F:/repo')
    expect(text).toContain('10 files, 100 symbols, 300 calls')
    expect(text).toContain('codegraph_search')
    expect(text).toContain('codegraph_impact')
    expect(text).toContain('grep')
  })

  it('shortens the ready line when stats are missing', () => {
    expect(renderIndexGuidance(baseStatus({ stats: null }), 'F:/repo'))
      .toBe('CodeGraph index ready for F:/repo.')
  })

  it('reports an in-flight build with the text-fallback promise', () => {
    const text = renderIndexGuidance(baseStatus({
      state: 'indexing',
      progress: { phase: 'parse', filesDone: 3, filesTotal: 10 },
    }), 'F:/repo')
    expect(text).toContain('index building for F:/repo (3/10 files, phase parse)')
    expect(text).toContain('auto-falls back to text search until ready')
  })

  it('reports a failed build and the text fallback', () => {
    const text = renderIndexGuidance(baseStatus({ state: 'error', lastError: 'boom' }), 'F:/repo')
    expect(text).toContain('CodeGraph index failed for F:/repo: boom')
    expect(text).toContain('falls back to text search')
  })

  it('covers the never-built idle state', () => {
    const text = renderIndexGuidance(baseStatus({ state: 'idle', initialized: false, stats: null }), 'F:/repo')
    expect(text).toContain('CodeGraph index not built yet for F:/repo')
    expect(text).toContain('auto-falls back to text search until ready')
  })
})

describe('toTextFallbackHits', () => {
  it('shapes grep matches into codegraph hits without symbol metadata', () => {
    const hits = toTextFallbackHits([
      { path: 'src/a.ts', lineNumber: 7, line: 'export const x = 1' },
    ])
    expect(hits).toEqual([{
      id: 'text:src/a.ts:7',
      symbolName: null,
      qualifiedName: null,
      filePath: 'src/a.ts',
      lineNumber: 7,
      score: 1,
      signature: null,
      docstring: null,
      language: null,
      snippet: 'export const x = 1',
    }])
  })
})

describe('textFallbackSearch', () => {
  const toolsFor = (handler: () => Promise<unknown>) => ({
    get: (name: string) => name === 'tools' ? { execute: handler } : undefined,
  }) as unknown as Context

  it('returns grep matches shaped as hits on success', async () => {
    const ctx = toolsFor(async () => ({ isError: false, value: { matches: [
      { path: 'src/b.ts', lineNumber: 2, line: 'import { y }' },
    ] } }))
    const hits = await textFallbackSearch(ctx, exec, 'F:/repo', 'callers of y', 10)
    expect(hits).toHaveLength(1)
    expect(hits[0]?.filePath).toBe('src/b.ts')
    expect(hits[0]?.snippet).toBe('import { y }')
  })

  it('caps hits at topK', async () => {
    const ctx = toolsFor(async () => ({ isError: false, value: { matches: [
      { path: 'a', lineNumber: 1, line: 'x' },
      { path: 'b', lineNumber: 2, line: 'x' },
    ] } }))
    const hits = await textFallbackSearch(ctx, exec, 'F:/repo', 'x', 1)
    expect(hits).toHaveLength(1)
  })

  it('returns no hits when the grep dispatch failed', async () => {
    const ctx = toolsFor(async () => ({ isError: true, value: undefined }))
    expect(await textFallbackSearch(ctx, exec, 'F:/repo', 'x', 10)).toEqual([])
  })

  it('returns no hits when the dispatch throws', async () => {
    const ctx = toolsFor(async () => { throw new Error('down') })
    expect(await textFallbackSearch(ctx, exec, 'F:/repo', 'x', 10)).toEqual([])
  })

  it('returns no hits without a tools service', async () => {
    const ctx = { get: () => undefined } as unknown as Context
    expect(await textFallbackSearch(ctx, exec, 'F:/repo', 'x', 10)).toEqual([])
  })

  it('skips the dispatch for an empty query', async () => {
    let called = false
    const ctx = toolsFor(async () => { called = true; return { isError: false, value: { matches: [] } } })
    expect(await textFallbackSearch(ctx, exec, 'F:/repo', '   ', 10)).toEqual([])
    expect(called).toBe(false)
  })
})
