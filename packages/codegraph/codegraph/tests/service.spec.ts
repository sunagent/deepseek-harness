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

  it('auto-indexes an unknown workspace and returns an empty result instead of failing', async () => {
    const unknown = join(SAMPLE, '..', 'does-not-exist')
    const hits = await service.search(unknown, 'x')
    expect(hits).toEqual([])
  })
})
