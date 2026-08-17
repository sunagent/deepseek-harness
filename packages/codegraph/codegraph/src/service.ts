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


/** Live index progress reported while a full build is in flight. */
export type CodeGraphIndexProgress = {
  /** Engine stage: discover | parse | embed | done. */
  readonly phase: string
  /** Files whose parse pass finished (embedding may still run). */
  readonly filesDone: number
  /** Total source files discovered for the current build. */
  readonly filesTotal: number
}

/** Index status snapshot returned by the bridge (see python/bridge.py status). */
export type CodeGraphIndexStatus = {
  /** Whether the bridge has an initialized engine for a workspace. */
  readonly initialized: boolean
  /** idle (never indexed) | indexing | ready | error. */
  readonly state: string
  /** Progress of the current or last index build. */
  readonly progress: CodeGraphIndexProgress
  /** Stats of the last completed build, or null before the first build. */
  readonly stats: CodeGraphIndexStats | null
  /** Epoch seconds of the last completed build, or null. */
  readonly lastIndexedAt: number | null
  /** Message of the last failed build, or null. */
  readonly lastError: string | null
  /** Workspace the bridge is currently initialized for, or null. */
  readonly workspace: string | null
  /** Persist directory of the current index, or null. */
  readonly indexDir: string | null
  /** Embedding provider the bridge was initialized with, or null. */
  readonly embeddingProvider: string | null
  /** Embedding model the bridge was initialized with, or null. */
  readonly modelName: string | null
  /** Number of single-file incremental rebuilds in this bridge session. */
  readonly reindexCount: number
  /** Epoch seconds of the last incremental rebuild, or null. */
  readonly lastReindexedAt: number | null
  /** Whether the bridge process is alive and answering. */
  readonly alive: boolean
  /** The requesting session's own workspace (gateway-attached), or null. */
  readonly sessionWorkspace?: string | null
}

/** Coverage stats of the last completed index build. */
export type CodeGraphIndexStats = {
  readonly files: number
  readonly chunks: number
  readonly symbols: number
  readonly calls: number
  /** Stored code vectors; absent when the engine reported none. */
  readonly codeEmbeddings?: number
  /** Stored documentation vectors; absent when the engine reported none. */
  readonly docEmbeddings?: number
}

/** One capped list inside an impact report: first items plus the total. */
export type CodeGraphImpactList = {
  readonly items: string[]
  readonly total: number
  readonly truncated?: true
}

/** Blast-radius report for one symbol (lists capped at 50 by the bridge). */
export type CodeGraphImpact = {
  readonly symbol: string
  readonly resolved: string | null
  readonly directCallers: CodeGraphImpactList
  readonly directCallees: CodeGraphImpactList
  readonly affectedFiles: CodeGraphImpactList
  readonly affectedCount: number
}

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
  private currentWorkspaceValue: string | null = null
  private readonly initedWorkspaces = new Set<string>()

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
      // The bridge's engines died with the child; a later respawn starts with
      // an empty engine table, so every workspace must be re-initialized.
      this.initedWorkspaces.clear()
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
   * Ensure the bridge has an engine for one workspace. Multi-workspace: an
   * engine is created once per workspace and never torn down by another
   * workspace's traffic; every later request carries its own workspace.
   * @param workspace - absolute workspace path whose index this bridge serves.
   */
  async init(workspace: string): Promise<void> {
    if (this.initedWorkspaces.has(workspace)) {
      this.currentWorkspaceValue = workspace
      return
    }
    await this.request('init', {
      workspace,
      indexDir: this.indexDirFor(workspace),
      provider: this.config.embeddingProvider,
      modelName: this.config.modelName,
    })
    this.initedWorkspaces.add(workspace)
    this.currentWorkspaceValue = workspace
  }

  /**
   * Build or refresh the workspace index.
   * @param workspace - absolute workspace path to index.
   * @returns engine stats (files indexed, chunks, symbols).
   */
  async index(workspace: string): Promise<Record<string, number>> {
    await this.init(workspace)
    await this.request('index', { workspace })  // starts the background build
    // The build runs on a bridge thread; poll status until it lands.
    for (let attempt = 0; attempt < 600; attempt++) {
      const status = await this.request('status', { workspace }) as CodeGraphIndexStatus
      if (status.state === 'ready' && status.stats !== null) return status.stats
      if (status.state === 'error') {
        throw new Error(`codegraph index failed: ${status.lastError ?? 'unknown'}`)
      }
      await new Promise(resolve => setTimeout(resolve, 500))
    }
    throw new Error('codegraph index timed out')
  }

  /**
   * Reindex one file after an edit.
   * @param workspace - absolute workspace path containing the file.
   * @param file - path of the changed file relative to the workspace.
   * @returns engine stats for the refreshed file.
   */
  async reindex(workspace: string, file: string): Promise<Record<string, number>> {
    await this.init(workspace)
    return await this.request('reindex', { workspace, file }) as Record<string, number>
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
      workspace,
      query,
      topK: options.topK ?? 10,
      ...options.activeFile === undefined ? {} : { activeFile: options.activeFile },
      ...options.language === undefined ? {} : { language: options.language },
      allowCrossLanguage: options.allowCrossLanguage ?? false,
    }) as CodeGraphSearchHit[]
  }

  /**
   * Blast-radius analysis for one symbol: all upstream callers and downstream
   * callees (full-depth BFS) plus the affected files.
   * @param workspace - absolute workspace path whose index to query.
   * @param symbol - bare or qualified symbol name.
   * @returns capped upstream/downstream/affected lists with totals.
   */
  async impact(workspace: string, symbol: string): Promise<CodeGraphImpact> {
    await this.init(workspace)
    return await this.request('impact', { workspace, symbol }) as CodeGraphImpact
  }

  /** The workspace most recently touched, or null before any init. */
  currentWorkspace(): string | null {
    return this.currentWorkspaceValue
  }

  /**
   * Read the current index status: state, live progress, and last stats.
   * The bridge indexes on a background thread per workspace, so this stays
   * responsive during a slow first build.
   * @param workspace - absolute workspace path whose index status to report.
   * @returns the bridge status snapshot.
   */
  async status(workspace: string): Promise<CodeGraphIndexStatus> {
    await this.init(workspace)
    return await this.request('status', { workspace }) as CodeGraphIndexStatus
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
