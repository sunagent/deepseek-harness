/**
 * CodeGraph service: one persistent Python bridge per process, speaking
 * line-delimited JSON-RPC over stdio (see python/bridge.py). The bridge
 * reuses the DeerFlow codegraph_rag engine (symbol extraction, call graph,
 * BM25, optional local embeddings) with zero code changes; this side only
 * spawns, talks, and owns the child lifecycle.
 *
 * Requests are serialized through one promise chain: codegraph indexing is
 * single-threaded in the engine, so parallel tool calls queue naturally.
 * @module dsh-codegraph/service
 */

import { spawn } from 'node:child_process'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Service, type Context } from '@deepseek-ai/cordis'

/** One search hit returned by the bridge. */
export interface CodeGraphSearchHit {
  readonly id: string
  readonly symbolName: string | null
  readonly qualifiedName: string | null
  readonly filePath: string
  readonly lineNumber: number
  readonly score: number
  readonly signature: string | null
  readonly docstring: string | null
  readonly language: string | null
  readonly snippet: string
}

/** Bridge connection configuration (validated by the loader Config). */
export interface CodeGraphBridgeConfig {
  /** Python interpreter that can import codegraph_rag (e.g. a venv python). */
  readonly pythonPath: string
  /** Directory on PYTHONPATH that contains the codegraph_rag package. */
  readonly sourcePath: string
  /** Root directory for persisted indexes; per-workspace subdirectories hash the workspace path. */
  readonly indexRoot: string
  /** Embedding provider passed to the bridge: 'none' (graph+BM25 only), 'local', or a Jina provider name. */
  readonly embeddingProvider: string
  /** Sentence-transformer model name for the 'local' provider. */
  readonly modelName: string
}

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
}

/** Serialize one bridge request onto the shared child. */
export class CodeGraphService extends Service {
  /** The spawned bridge child, null before first use or after disposal. */
  readonly handle: { child: ChildProcessWithoutNullStreams | null } = { child: null }

  private readonly config: CodeGraphBridgeConfig
  private pending = new Map<number, PendingRequest>()
  private nextId = 1
  private tail: Promise<unknown> = Promise.resolve()
  private currentWorkspace: string | null = null

  constructor(ctx: Context, config: CodeGraphBridgeConfig) {
    super(ctx, 'codeGraph')
    this.config = config
  }

  /** Absolute path of the bundled bridge script (sibling of lib/ and src/). */
  private bridgePath(): string {
    return join(dirname(fileURLToPath(import.meta.url)), '..', 'python', 'bridge.py')
  }

  /** Index directory for one workspace: stable hash under the configured root. */
  private indexDirFor(workspace: string): string {
    const hash = createHash('sha1').update(workspace).digest('hex').slice(0, 12)
    return join(this.config.indexRoot, hash)
  }

  private ensureChild(): void {
    if (this.handle.child !== null) return
    const child = spawn(this.config.pythonPath, [this.bridgePath()], {
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PYTHONPATH: this.config.sourcePath,
        PYTHONIOENCODING: 'utf-8',
      },
    })
    this.handle.child = child
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      let newline = buffer.indexOf('\n')
      while (newline !== -1) {
        const line = buffer.slice(0, newline)
        buffer = buffer.slice(newline + 1)
        if (line.trim() !== '') this.dispatchLine(line)
        newline = buffer.indexOf('\n')
      }
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk: string) => {
      this.ctx.logger.warn(`codegraph bridge stderr: ${chunk.trimEnd()}`)
    })
    child.on('error', (error) => {
      this.ctx.logger.warn(`codegraph bridge spawn failed: ${error.message}`)
    })
    child.on('exit', (code, signal) => {
      this.handle.child = null
      const reason = `codegraph bridge exited (code=${code} signal=${signal ?? 'none'})`
      for (const pending of this.pending.values()) pending.reject(new Error(reason))
      this.pending.clear()
    })
  }

  private dispatchLine(line: string): void {
    let message: { id?: unknown; result?: unknown; error?: { message?: string } }
    try {
      message = JSON.parse(line) as typeof message
    } catch {
      this.ctx.logger.warn('codegraph bridge sent a non-JSON line')
      return
    }
    if (typeof message.id !== 'number') return
    const pending = this.pending.get(message.id)
    if (pending === undefined) return
    this.pending.delete(message.id)
    if (message.error !== undefined) {
      pending.reject(new Error(message.error.message ?? 'codegraph bridge error'))
    } else {
      pending.resolve(message.result)
    }
  }

  /** Queue one request; resolves with the bridge result. */
  private request(method: string, params: Record<string, unknown> = {}): Promise<unknown> {
    const run = (): Promise<unknown> => {
      this.ensureChild()
      const child = this.handle.child
      if (child === null) return Promise.reject(new Error('codegraph bridge unavailable'))
      const id = this.nextId++
      const payload = JSON.stringify({ id, method, params })
      return new Promise<unknown>((resolve, reject) => {
        this.pending.set(id, { resolve, reject })
        child.stdin.write(payload + '\n', (error) => {
          if (error !== null && error !== undefined) {
            this.pending.delete(id)
            reject(new Error(error.message))
          }
        })
      })
    }
    const queued = this.tail.then(run, run)
    this.tail = queued.catch(() => undefined)
    return queued
  }

  /**
   * Initialize (or re-initialize) the bridge on one workspace.
   * @param workspace - absolute workspace path whose index this bridge serves.
   */
  async init(workspace: string): Promise<void> {
    if (this.currentWorkspace === workspace) return
    await this.request('init', {
      workspace,
      indexDir: this.indexDirFor(workspace),
      provider: this.config.embeddingProvider,
      modelName: this.config.modelName,
    })
    this.currentWorkspace = workspace
  }

  /**
   * Build or refresh the workspace index.
   * @param workspace - absolute workspace path to index.
   * @returns engine stats (files indexed, chunks, symbols).
   */
  async index(workspace: string): Promise<Record<string, number>> {
    await this.init(workspace)
    return await this.request('index') as Record<string, number>
  }

  /**
   * Reindex one file after an edit.
   * @param workspace - absolute workspace path containing the file.
   * @param file - path of the changed file relative to the workspace.
   * @returns engine stats for the refreshed file.
   */
  async reindex(workspace: string, file: string): Promise<Record<string, number>> {
    await this.init(workspace)
    return await this.request('reindex', { file }) as Record<string, number>
  }

  /**
   * Search one workspace with ranked hits.
   * @param workspace - absolute workspace path to search.
   * @param query - symbol name, natural-language description, or relation phrase.
   * @param options - search tuning: topK, activeFile, language, allowCrossLanguage.
   * @returns ranked search hits with symbol/file metadata.
   */
  async search(
    workspace: string,
    query: string,
    options: { topK?: number; activeFile?: string; language?: string; allowCrossLanguage?: boolean } = {},
  ): Promise<CodeGraphSearchHit[]> {
    await this.init(workspace)
    return await this.request('search', {
      query,
      topK: options.topK ?? 10,
      ...options.activeFile === undefined ? {} : { activeFile: options.activeFile },
      ...options.language === undefined ? {} : { language: options.language },
      allowCrossLanguage: options.allowCrossLanguage ?? false,
    }) as CodeGraphSearchHit[]
  }

  /** Terminate the bridge child and await its exit. */
  async close(): Promise<void> {
    const child = this.handle.child
    this.handle.child = null
    if (child === null) return
    child.kill()
    await new Promise<void>((resolve) => {
      if (child.exitCode !== null || child.signalCode !== null) {
        resolve()
        return
      }
      child.once('exit', () => { resolve() })
    })
  }
}
