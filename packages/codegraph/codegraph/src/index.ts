/**
 * CodeGraph semantic code search plugin: registers the `codeGraph` service
 * (one persistent Python bridge per process) and the model-facing
 * `codegraph_search` tool over it. Search mixes symbol/call-graph structure
 * with BM25 text retrieval (and optional local embeddings when a model is
 * available), giving the agent a semantic alternative to plain grep.
 * @module @deepseek-ai/dsh-codegraph
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { isAbsolute, join, relative, sep } from 'node:path'
import { defaultDshHome } from '@deepseek-ai/dsh-home-paths'
import { CodeGraphService, type CodeGraphImpact, type CodeGraphImpactList, type CodeGraphIndexStatus, type CodeGraphSearchHit } from './service.ts'

export { CodeGraphService } from './service.ts'

/**
 * Remote gateway exposing the live index status to the browser client.
 * The gateway reads the shared CodeGraphService; the typert loader registers
 * the generated ./typert manifest and the ./remote client face from this
 * class, so the web GUI can poll index progress during first-time indexing.
 */
export class CodeGraphStatusGateway extends TypertRemoteService {
  // No static inject: the codeGraph service is registered by the sibling
  // apply body and read lazily via ctx.get, so mounting this plugin never
  // blocks on it (the browser card must resolve even mid-boot).
  constructor(ctx: Context) {
    super(ctx, 'codeGraphStatus')
  }

  /**
   * Read the current index status snapshot.
   * @param sessionId - the requesting session; its workspace is resolved from
   *   the live agents and attached as `sessionWorkspace` so the view can show
   *   "index serves X, this session is Y" when they differ.
   */
  @Remote('status')
  async status(sessionId?: string): Promise<CodeGraphIndexStatus> {
    const service = this.ctx.get('codeGraph') as CodeGraphService | undefined
    if (service === undefined) {
      // The view reads this snapshot; report absence as data, not an error.
      return this.idleSnapshot()
    }
    const agents = this.ctx.get('agents') as
      | { list(): Array<{ id: string; session: { header: { cwd?: string } } }> }
      | undefined

    // A session that names itself drives its OWN workspace: the engine is
    // created for it (multi-workspace bridge) and its first build starts.
    if (typeof sessionId === 'string' && sessionId !== '') {
      for (const agent of agents?.list() ?? []) {
        if (agent.id !== sessionId) continue
        const cwd = agent.session.header.cwd
        if (typeof cwd === 'string' && cwd !== '') {
          return await this.withSessionWorkspace(await service.status(cwd), cwd)
        }
        break
      }
      return this.idleSnapshot()
    }

    const workspace = service.currentWorkspace()
    if (workspace === null) {
      // Cold process: no tool call has initialized the bridge yet. Adopt the
      // first live agent's session cwd so the bridge spawns and the ambient
      // warm-start (a status read kicks off the first build) actually fires —
      // otherwise the index view would sit on "no index" forever after a
      // restart.
      for (const agent of agents?.list() ?? []) {
        const cwd = agent.session.header.cwd
        if (typeof cwd === 'string' && cwd !== '') {
          return await this.withSessionWorkspace(await service.status(cwd), cwd)
        }
      }
      return this.idleSnapshot()
    }
    return await service.status(workspace)
  }

  /** Attach the requesting session's workspace to a bridge snapshot. */
  private withSessionWorkspace(status: CodeGraphIndexStatus, sessionWorkspace: string): CodeGraphIndexStatus {
    return { ...status, sessionWorkspace }
  }

  /** Bridge-less snapshot: no engine, no stats, no configuration yet. */
  private idleSnapshot(): CodeGraphIndexStatus {
    return {
      initialized: false,
      state: 'idle',
      progress: { phase: 'idle', filesDone: 0, filesTotal: 0 },
      stats: null,
      lastIndexedAt: null,
      lastError: null,
      workspace: null,
      indexDir: null,
      embeddingProvider: null,
      modelName: null,
      reindexCount: 0,
      lastReindexedAt: null,
      alive: false,
      sessionWorkspace: null,
    }
  }
}

export type { CodeGraphSearchHit, CodeGraphImpact, CodeGraphImpactList, CodeGraphBridgeConfig, CodeGraphIndexStatus } from './service.ts'

export const name = 'tool-codegraph'
export const inject = ['tools']

/** Deployment configuration for the codegraph bridge and tool. */
export interface Config {
  /** Python interpreter that can import codegraph_rag (venv python path). */
  pythonPath: string
  /** Directory containing the codegraph_rag package, added to PYTHONPATH. */
  sourcePath: string
  /** Root for persisted indexes; defaults to $DSH_HOME/codegraph. */
  indexRoot?: string
  /** Embedding provider: 'none' (graph+BM25 only), 'local', or a Jina provider name. */
  embeddingProvider?: string
  /** Sentence-transformer model name for the 'local' provider. */
  modelName?: string
}

/** Schemastery configuration for the tool row. */
export const Config: z<Config> = z.object({
  pythonPath: z.string().required(),
  sourcePath: z.string().required(),
  indexRoot: z.string().default(join(defaultDshHome(), 'codegraph')),
  embeddingProvider: z.string().default('none'),
  modelName: z.string().default('jinaai/jina-embeddings-v2-base-code'),
})

/** One rendered search hit for the model-facing output. */
function renderHit(hit: CodeGraphSearchHit): string {
  const location = `${hit.filePath}:${hit.lineNumber}`
  const symbol = hit.symbolName === null ? '' : ` symbol=${hit.symbolName}`
  const signature = hit.signature === null ? '' : ` signature=${hit.signature}`
  const score = hit.score.toFixed(3)
  return `[${score}] ${location}${symbol}${signature}\n${hit.snippet}`
}


/** Render the index status snapshot as compact text for the model. */
function renderStatus(status: CodeGraphIndexStatus): string {
  const progress = status.progress
  const pct = progress.filesTotal > 0
    ? Math.round((progress.filesDone / progress.filesTotal) * 100)
    : 0
  const lines: string[] = []
  switch (status.state) {
    case 'indexing':
      lines.push(`Indexing in progress: ${progress.filesDone}/${progress.filesTotal} files (${pct}%, phase ${progress.phase}).`)
      lines.push('First index can take several minutes; retry codegraph_search shortly.')
      break
    case 'ready': {
      const stats = status.stats
      lines.push('Index ready.')
      if (stats !== null) {
        const vectors = stats.codeEmbeddings !== undefined || stats.docEmbeddings !== undefined
          ? `, ${stats.codeEmbeddings ?? 0} code + ${stats.docEmbeddings ?? 0} doc vectors`
          : ''
        lines.push(`Covers ${stats.files} files, ${stats.chunks} chunks, ${stats.symbols} symbols${vectors}.`)
      }
      break
    }
    case 'error':
      lines.push(`Index failed: ${status.lastError ?? 'unknown error'}.`)
      break
    default:
      lines.push('Index not built yet; first use builds it automatically.')
  }
  return lines.join('\n')
}

/**
 * Register the codeGraph service and the codegraph_search tool.
 * @param ctx - registrant context.
 * @param config - bridge deployment configuration.
 */
export function apply(ctx: Context, config: Config): void {
  const service = new CodeGraphService(ctx, {
    pythonPath: config.pythonPath,
    sourcePath: config.sourcePath,
    indexRoot: config.indexRoot ?? join(defaultDshHome(), 'codegraph'),
    embeddingProvider: config.embeddingProvider ?? 'none',
    modelName: config.modelName ?? 'jinaai/jina-embeddings-v2-base-code',
  })
  ctx.effect(() => () => { void service.close() }, 'tool-codegraph: bridge teardown')

  // Mount the status Remote as a plugin: the gateway must be INSTANTIATED
  // (not merely defined) to register under 'codeGraphStatus', otherwise the
  // browser card reports "bridge unavailable" (verified in the GUI).
  ctx.plugin(CodeGraphStatusGateway)

  ctx.tools.register(defineTool({
    name: 'codegraph_search',
    description:
      'Search the current workspace codebase by symbol, natural language, or call-graph relation. '
      + 'Prefer it over grep for structural questions: where a behavior is implemented, who calls or is '
      + 'called by a symbol, and what a change would affect (blast-radius analysis is codegraph_impact). '
      + 'Returns ranked hits with file path, line number, symbol, signature, and a code snippet. '
      + 'When the index is not ready yet, the call starts a background build and reports progress — do '
      + 'not wait for it: continue with grep/glob and retry the search later. '
      + 'RELATION QUERIES: to find who calls a function, ask exactly "callers of symbol" or "who calls symbol" '
      + '(returns the actual callers, not the definition). To find what a function calls, ask "what does symbol call" '
      + 'or "callees of symbol". Before modifying a function, always query its callers first to avoid breaking call sites.',
    parameters: {
      query: { type: 'string', required: true, description: 'Symbol name, natural-language description, code fragment, or a relation phrase like "callers of symbol" / "who calls symbol" / "what does symbol call".' },
      topK: { type: 'number', description: 'Maximum hits to return (default 10, max 50).' },
      activeFile: { type: 'string', description: 'Relative path of the file currently being edited, to bias results toward it.' },
    },
    output: {
      schema: { type: 'json' },
      render: (args, value) => {
        const payload = value as { hits?: unknown }
        const hits = Array.isArray(payload.hits)
          ? payload.hits as unknown as CodeGraphSearchHit[]
          : []
        if (hits.length === 0) return [{ type: 'text', text: 'No matching code found.' }]
        const isRelation = /(?:who calls|callers? of|what does .* call|callees? of)/i.test(args.query)
        const header = isRelation ? 'RELATION HITS (callers/callees):\n' : ''
        return [{ type: 'text', text: header + hits.map(renderHit).join('\n\n') }]
      },
    },
    async execute(args, exec) {
      const agent: Agent | undefined = exec.agent
      if (agent === undefined) throw new Error('codegraph_search requires an agent-backed session')
      const workspace = agent.session.header.cwd
      if (typeof workspace !== 'string' || workspace === '') {
        throw new Error('codegraph_search requires a session working directory')
      }
      const service = ctx.get('codeGraph') as CodeGraphService | undefined
      if (service === undefined) throw new Error('codegraph service unavailable')
      const topK = typeof args.topK === 'number' ? Math.min(Math.max(1, Math.floor(args.topK)), 50) : 10
      const activeFile = typeof args.activeFile === 'string' && args.activeFile !== ''
        ? join(workspace, args.activeFile)
        : undefined
      const hits = await service.search(workspace, args.query, {
        topK,
        ...activeFile === undefined ? {} : { activeFile },
      })
      return { hits: hits.map(hit => ({ ...hit })) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'codegraph_impact',
    description:
      'Analyze the blast radius of changing one symbol: every upstream caller and downstream '
      + 'callee (full-depth call graph) plus the affected files. Use this BEFORE modifying a '
      + 'function, class, or exported symbol to see how many files and call sites the change '
      + 'touches, so you can update all references instead of breaking callers. Complements '
      + 'codegraph_search relation queries, which only return the direct 1-hop neighbors; '
      + 'impact walks the complete call graph.',
    parameters: {
      symbol: { type: 'string', required: true, description: 'Symbol name to analyze (bare name or dotted qualified name).' },
    },
    output: {
      schema: { type: 'json' },
      render: (_args, value) => {
        const payload = value as { impact?: unknown }
        const impact = payload.impact as CodeGraphImpact | undefined
        if (impact === undefined) return [{ type: 'text', text: 'Impact analysis unavailable.' }]
        if (impact.resolved === null) {
          return [{ type: 'text', text: 'Symbol not found in the call graph: ' + impact.symbol }]
        }
        const lines: string[] = []
        lines.push(`Impact of changing ${impact.resolved}: ${impact.affectedCount} symbols across ${impact.affectedFiles.total} files.`)
        const renderList = (label: string, list: CodeGraphImpactList): void => {
          if (list.total === 0) return
          const suffix = list.truncated === true ? ' ... and ' + String(list.total - list.items.length) + ' more' : ''
          lines.push(label + ' (' + String(list.total) + '): ' + list.items.join(', ') + suffix)
        }
        renderList('Direct callers', impact.directCallers)
        renderList('Direct callees', impact.directCallees)
        // The full-depth affected-file list is not actionable (hundreds of
        // paths); the first line already reports the total across files.
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      const agent: Agent | undefined = exec.agent
      if (agent === undefined) throw new Error('codegraph_impact requires an agent-backed session')
      const workspace = agent.session.header.cwd
      if (typeof workspace !== 'string' || workspace === '') {
        throw new Error('codegraph_impact requires a session working directory')
      }
      const service = ctx.get('codeGraph') as CodeGraphService | undefined
      if (service === undefined) throw new Error('codegraph service unavailable')
      const impact = await service.impact(workspace, args.symbol)
      return { impact: { ...impact } }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'codegraph_index_status',
    description:
      'Report the current codegraph index status: state (idle/indexing/ready/error), live '
      + 'progress of the first full build (files done / total), and coverage stats of the last '
      + 'completed index (files, chunks, symbols). Use this when codegraph_search returns an '
      + '"index building" error or when the user asks about index progress. First index is slow '
      + '(several minutes on a large workspace); this tool makes that wait observable.',
    parameters: {},
    output: {
      schema: { type: 'json' },
      render: (_args, value) => {
        const payload = value as { status?: unknown }
        const status = payload.status as CodeGraphIndexStatus | undefined
        if (status === undefined) return [{ type: 'text', text: 'Index status unavailable.' }]
        return [{ type: 'text', text: renderStatus(status) }]
      },
    },
    async execute(_args, exec) {
      const agent: Agent | undefined = exec.agent
      if (agent === undefined) throw new Error('codegraph_index_status requires an agent-backed session')
      const workspace = agent.session.header.cwd
      if (typeof workspace !== 'string' || workspace === '') {
        throw new Error('codegraph_index_status requires a session working directory')
      }
      const service = ctx.get('codeGraph') as CodeGraphService | undefined
      if (service === undefined) throw new Error('codegraph service unavailable')
      const status = await service.status(workspace)
      return { status: { ...status } }
    },
  }))

  // Dynamic incremental refresh: a successful model edit re-indexes the
  // touched file so search results track the working tree without a full
  // rebuild. Fire-and-forget — the bridge serializes the request and refuses
  // it while the index is not ready (idle or building), which is expected and
  // silent, not a failure worth logging.
  ctx.on('tools/result', (exec, result) => {
    if (exec.agent === undefined || result.isError) return
    const args = exec.arguments as Record<string, unknown> | null | undefined
    if (typeof args !== 'object' || args === null) return
    let path: unknown
    if (exec.name === 'edit' || exec.name === 'write') path = args.file_path
    else if (exec.name === 'str_replace_editor' && typeof args.path === 'string'
      && (args.command === 'str_replace' || args.command === 'insert' || args.command === 'create')) {
      path = args.path
    }
    if (typeof path !== 'string' || path === '') return
    const workspace = exec.agent.session.header.cwd
    if (typeof workspace !== 'string' || workspace === '') return
    const abs = isAbsolute(path) ? path : join(workspace, path)
    if (abs !== workspace && !abs.startsWith(workspace + sep)) return
    const rel = relative(workspace, abs)
    void service.reindex(workspace, rel).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      if (!/not built|index building/.test(message)) {
        ctx.logger.warn(`codegraph reindex failed for ${rel}: ${message}`)
      }
    })
  })
}
