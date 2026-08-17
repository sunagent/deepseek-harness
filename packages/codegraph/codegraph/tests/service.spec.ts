// CodeGraph service integration tests against the real Python bridge.
// Skipped when DSH_CODEGRAPH_PYTHON / DSH_CODEGRAPH_SOURCE are not configured
// (CI has neither); the local development machine runs them.

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { CodeGraphService } from '../src/service.ts'

const PYTHON = process.env.DSH_CODEGRAPH_PYTHON
const SOURCE = process.env.DSH_CODEGRAPH_SOURCE
const configured = PYTHON !== undefined && SOURCE !== undefined && PYTHON !== '' && SOURCE !== ''

const run = configured ? describe : describe.skip

const SAMPLE = join(import.meta.dirname, '..', 'fixtures', 'sample')

run('CodeGraphService over the Python bridge', () => {
  let service: CodeGraphService
  let indexRoot: string

  beforeAll(async () => {
    indexRoot = mkdtempSync(join(tmpdir(), 'codegraph-test-'))
    service = new CodeGraphService(new Context(), {
      pythonPath: PYTHON!,
      sourcePath: SOURCE!,
      indexRoot,
      embeddingProvider: 'none',
      modelName: 'jinaai/jina-embeddings-v2-base-code',
    })
    try {
      await service.init(SAMPLE)
    } catch (error) {
      console.error('codegraph init failed:', error)
      throw error
    }
  })

  afterAll(async () => {
    await service.close()
    // The bridge child may still hold SQLite handles briefly after exit on Windows.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        rmSync(indexRoot, { recursive: true, force: true })
        break
      } catch {
        await new Promise(resolve => setTimeout(resolve, 200))
      }
    }
  })

  it('indexes the sample workspace and reports symbol/call counts', async () => {
    const stats = await service.index(SAMPLE)
    expect(stats.files).toBeGreaterThanOrEqual(2)
    expect(stats.symbols).toBeGreaterThan(0)
  })

  it('finds a symbol by name with file and line', async () => {
    const hits = await service.search(SAMPLE, 'parseCommandLine')
    expect(hits.length).toBeGreaterThan(0)
    const top = hits[0]!
    expect(top.filePath).toContain('alpha.ts')
    expect(top.symbolName).toBe('parseCommandLine')
    expect(top.lineNumber).toBeGreaterThan(0)
    expect(top.snippet).toContain('parseCommandLine')
  })

  it('finds a python symbol across languages', async () => {
    const hits = await service.search(SAMPLE, 'normalize_text')
    expect(hits.length).toBeGreaterThan(0)
    expect(hits[0]!.filePath).toContain('beta.py')
  })

  it('extracts symbols and calls from a .tsx file with top-level JSX', async () => {
    // gamma.tsx keeps JSX in a top-level const (like a component's icon
    // table); the plain TypeScript grammar cannot parse it, so only the
    // JSX-capable grammar extracts the component and its call edge to
    // toolRowModel. impact resolves the symbol and walks the call graph, so
    // it is the direct proof the edge entered the graph.
    const impact = await service.impact(SAMPLE, 'GammaCard')
    expect(impact.resolved).not.toBeNull()
    expect(impact.directCallees.items).toContain('toolRowModel')
  })

  it('reindexes one file after a change', async () => {
    const before = await service.search(SAMPLE, 'newlyAddedFunction')
    expect(before.length).toBe(0)
    // append a new function to alpha.ts, reindex, and expect it to appear
    const file = join(SAMPLE, 'alpha.ts')
    const { readFile, writeFile } = await import('node:fs/promises')
    const original = await readFile(file, 'utf8')
    await writeFile(file, original + '\nexport function newlyAddedFunction(): number { return 42 }\n')
    try {
      await service.reindex(SAMPLE, file)
      const after = await service.search(SAMPLE, 'newlyAddedFunction')
      expect(after.length).toBeGreaterThan(0)
      expect(after[0]!.symbolName).toBe('newlyAddedFunction')
    } finally {
      await writeFile(file, original)
      await service.reindex(SAMPLE, file)
    }
  })

  it('reports blast radius: upstream caller for normalize_text, unknown symbol resolves null', async () => {
    const impact = await service.impact(SAMPLE, 'normalize_text')
    expect(impact.resolved).not.toBeNull()
    // find_tokens calls normalize_text in beta.py, so find_tokens is upstream
    expect(impact.directCallers.items).toContain('find_tokens')
    expect(impact.affectedCount).toBeGreaterThanOrEqual(1)
    expect(impact.affectedFiles.total).toBeGreaterThanOrEqual(1)

    const missing = await service.impact(SAMPLE, 'noSuchSymbolEver')
    expect(missing.resolved).toBeNull()
    expect(missing.affectedCount).toBe(0)
  })

  it('reports index status: lazy init, indexing progress, then ready stats', async () => {
    // A fresh workspace (never indexed) starts its first build on the first
    // status read (ambient warm-start), so it reports indexing, not idle.
    const unknown = join(SAMPLE, '..', 'status-workspace')
    const warm = await service.status(unknown)
    expect(warm.initialized).toBe(true)
    expect(warm.state).toBe('indexing')
    expect(warm.stats).toBeNull()

    // search before the build finishes raises a clear "index building" error
    // instead of hanging or returning garbage.
    await expect(service.search(unknown, 'x')).rejects.toThrow(/index/i)

    // The warm-started build completes on its own; poll until it is ready.
    await service.index(unknown)
    const deadline = Date.now() + 30_000
    let ready
    do {
      ready = await service.status(unknown)
      if (ready.state === 'ready') break
      await new Promise(resolve => setTimeout(resolve, 200))
    } while (Date.now() < deadline)
    expect(ready.state).toBe('ready')
    expect(ready.stats).not.toBeNull()
    expect(ready.lastIndexedAt).toBeGreaterThan(0)
  })
})
