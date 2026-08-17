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
import { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-system-prompt'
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
          return this.withSessionWorkspace(await service.status(cwd), cwd)
        }
        break
      }
      // The session is not among the live agents (closed, or the registry
      // does not expose it to this context). Fall through to the default
      // workspace routing instead of reporting a blank snapshot: the view
      // should keep showing the engine it can actually reach, and a status
      // read is also what warms a cold engine into its first build.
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
          return this.withSessionWorkspace(await service.status(cwd), cwd)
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
export const inject = ['tools', 'systemPrompt']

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
 * Render the per-assembly system-prompt guidance line for one workspace.
 * The model sees exactly this text every turn, so it knows the index is ready
 * (or building with a text fallback) and routes structural queries to
 * codegraph_search instead of grep. Empty text contributes nothing.
 * @param status - the live index snapshot for the agent's workspace.
 * @param workspace - the workspace the snapshot serves.
 * @returns one or two guidance lines, or '' when nothing useful can be said.
 */
export function renderIndexGuidance(status: CodeGraphIndexStatus, workspace: string): string {
  const scope = workspace
  switch (status.state) {
    case 'ready': {
      const stats = status.stats
      if (stats === null) return `CodeGraph index ready for ${scope}.`
      return `CodeGraph index ready for ${scope} (${stats.files} files, ${stats.symbols} symbols, `
        + `${stats.calls} calls). Symbol/semantic/relation queries (definitions, "who calls X") -> `
        + 'codegraph_search; blast radius before editing a symbol -> codegraph_impact; plain '
        + 'string/pattern matching -> grep.'
    }
    case 'indexing':
      return `CodeGraph index building for ${scope} (${status.progress.filesDone}/${status.progress.filesTotal} files, `
        + `phase ${status.progress.phase}) — codegraph_search auto-falls back to text search until ready.`
    case 'error':
      return `CodeGraph index failed for ${scope}: ${status.lastError ?? 'unknown error'}. `
        + 'codegraph_search falls back to text search.'
    default:
      return `CodeGraph index not built yet for ${scope}; first search builds it — codegraph_search `
        + 'auto-falls back to text search until ready.'
  }
}

/** Escape one query into a ripgrep literal regex (text-fallback search). */
function escapeRegex(query: string): string {
  return query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Convert text-fallback grep matches into codegraph-shaped hits.
 * @param matches - grep tool matches ({path, lineNumber, line}).
 * @returns hits with no symbol/signature metadata and a neutral score.
 */
export function toTextFallbackHits(
  matches: Array<{ path: string; lineNumber: number; line: string }>,
): CodeGraphSearchHit[] {
  return matches.map(match => ({
    id: `text:${match.path}:${match.lineNumber}`,
    symbolName: null,
    qualifiedName: null,
    filePath: match.path,
    lineNumber: match.lineNumber,
    score: 1,
    signature: null,
    docstring: null,
    language: null,
    snippet: match.line,
  }))
}

/**
 * Text-fallback search: while the semantic index is building, run the same
 * query through the plain grep tool so a codegraph_search call always returns
 * something usable. Never throws — a failed fallback returns no hits.
 * @param ctx - registrant context (reads the tools service).
 * @param exec - the executing search call, whose agent/scope the grep borrows.
 * @param workspace - absolute workspace path to search.
 * @param query - the model's original query.
 * @param topK - maximum hits to return.
 * @returns text matches shaped as codegraph hits (empty on any failure).
 */
export async function textFallbackSearch(
  ctx: Context,
  exec: ToolRunContext,
  workspace: string,
  query: string,
  topK: number,
): Promise<CodeGraphSearchHit[]> {
  const tools = ctx.get('tools') as
    | {
      execute(input: {
        callId: unknown
        name: string
        arguments: unknown
        agent?: Agent
        signal?: unknown
      }): Promise<{ isError?: boolean; value?: unknown }>
    }
    | undefined
  if (tools === undefined) return []
  const pattern = escapeRegex(query.trim())
  if (pattern === '') return []
  try {
    const result = await tools.execute({
      callId: exec.callId,
      name: 'grep',
      arguments: { pattern, path: workspace },
      ...exec.agent === undefined ? {} : { agent: exec.agent },
      signal: exec.signal,
    })
    if (result.isError === true) return []
    const matches = (result.value as { matches?: Array<{ path: string; lineNumber: number; line: string }> } | undefined)?.matches
    if (matches === undefined) return []
    return toTextFallbackHits(matches).slice(0, topK)
  } catch {
    return []
  }
}

/** Messages that mean "the semantic index is not ready yet". */
const NOT_READY = /not built|index building|not initialized/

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

  // Model-visible readiness: one guidance line in every system prompt tells
  // the model the index is ready (or building with a text fallback), so
  // structural queries actually route to codegraph_search instead of grep.
  // Guidance is PER-WORKSPACE: the section provider reads the agent's own
  // session cwd and serves that workspace's cached status, so a session in a
  // second project sees ITS index state, not the most recently touched one.
  // The cache refreshes on a slow cadence and on demand; a miss falls back to
  // the not-built guidance and triggers a refresh for the next assembly.
  const guidanceCache = new Map<string, string>()
  const defaultGuidance = 'CodeGraph index status unknown; codegraph_search falls back to text search until the first build finishes.'
  const refreshGuidanceFor = async (workspace: string): Promise<void> => {
    const current = ctx.get('codeGraph') as CodeGraphService | undefined
    if (current === undefined) return
    try {
      guidanceCache.set(workspace, renderIndexGuidance(await current.status(workspace), workspace))
    } catch {
      guidanceCache.delete(workspace)
    }
  }
  void refreshGuidanceFor(service.currentWorkspace() ?? '')
  ctx.effect(() => {
    const id = setInterval(() => {
      const workspace = service.currentWorkspace()
      if (workspace !== null) void refreshGuidanceFor(workspace)
    }, 30_000)
    return () => { clearInterval(id) }
  }, 'tool-codegraph: index guidance refresh')
  ctx.systemPrompt.section({
    name: 'codegraph:index',
    order: 150,
    text: (context) => {
      const agent = (context as { agent?: { session: { header: { cwd?: string } } } }).agent
      const cwd = agent?.session.header.cwd
      if (typeof cwd !== 'string' || cwd === '') return ''
      const cached = guidanceCache.get(cwd)
      if (cached !== undefined) return cached
      void refreshGuidanceFor(cwd)
      return defaultGuidance
    },
  })

  ctx.tools.register(defineTool({
    name: 'codegraph_search',
    description:
      'Search the current workspace codebase by symbol, natural language, or call-graph relation. '
      + 'Use this for STRUCTURAL questions: where a behavior is implemented, who calls or is called by a '
      + 'symbol, and what a change would affect (blast-radius analysis is codegraph_impact). Plain string '
      + 'or pattern matching belongs to grep; this tool understands symbols, semantics, and relations. '
      + 'Returns ranked hits with file path, line number, symbol, signature, and a code snippet. '
      + 'While the index is building, the call auto-falls back to plain text matching and labels the '
      + 'results as TEXT FALLBACK — it always returns something usable, and the first call starts the build. '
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
        const payload = value as { hits?: unknown; fallback?: string }
        const hits = Array.isArray(payload.hits)
          ? payload.hits as unknown as CodeGraphSearchHit[]
          : []
        if (hits.length === 0) return [{ type: 'text', text: 'No matching code found.' }]
        const isRelation = /(?:who calls|callers? of|what does .* call|callees? of)/i.test(args.query)
        const isFallback = payload.fallback === 'text'
        const header = (isFallback ? 'TEXT FALLBACK (index building; semantic results follow):\n' : '')
          + (isRelation ? 'RELATION HITS (callers/callees):\n' : '')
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
      try {
        const hits = await service.search(workspace, args.query, {
          topK,
          ...activeFile === undefined ? {} : { activeFile },
        })
        return { hits: hits.map(hit => ({ ...hit })) }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        if (NOT_READY.test(message)) {
          // The index is building; still give the model usable results so the
          // call never feels wasted, and label them as text fallback.
          const fallbackHits = await textFallbackSearch(ctx, exec, workspace, args.query, topK)
          return { hits: fallbackHits.map(hit => ({ ...hit })), fallback: 'text' }
        }
        throw error
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'codegraph_impact',
    description:
      'ALWAYS run this BEFORE modifying a function, class, or exported symbol: it analyzes the blast '
      + 'radius of changing that symbol — every upstream caller and downstream callee (full-depth call '
      + 'graph) plus the affected-file total — so you can update all references instead of breaking '
      + 'callers. Complements codegraph_search relation queries, which only return the direct 1-hop '
      + 'neighbors; impact walks the complete call graph.',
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
      + 'completed index (files, chunks, symbols, calls). Query this at any time to check whether '
      + 'semantic search is ready; while building, codegraph_search itself falls back to text '
      + 'search, so there is no need to poll before searching. First index is slow (several '
      + 'minutes on a large workspace); this tool makes that wait observable.',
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
      void refreshGuidanceFor(workspace)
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
