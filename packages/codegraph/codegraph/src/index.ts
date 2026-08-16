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
import { join } from 'node:path'
import { defaultDshHome } from '@deepseek-ai/dsh-home-paths'
import { CodeGraphService, type CodeGraphSearchHit } from './service.ts'

export { CodeGraphService } from './service.ts'
export type { CodeGraphSearchHit, CodeGraphBridgeConfig } from './service.ts'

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
  ctx.provide('codeGraph', () => service)

  ctx.tools.register(defineTool({
    name: 'codegraph_search',
    description:
      'Search the current workspace codebase by symbol, natural language, or call-graph relation. '
      + 'Combines symbol/call-graph structure with BM25 text retrieval (and local embeddings when configured). '
      + 'Use it to locate function/class definitions or answer "where is the code that does X" questions '
      + 'that plain grep cannot answer semantically. Returns ranked hits with file path, line number, symbol, '
      + 'signature, and a code snippet. '
      + 'RELATION QUERIES: to find who calls a function, ask exactly "callers of <symbol>" or "who calls <symbol>" '
      + '(returns the actual callers, not the definition). To find what a function calls, ask "what does <symbol> call" '
      + 'or "callees of <symbol>". Before modifying a function, always query its callers first to avoid breaking call sites.',
    parameters: {
      query: { type: 'string', required: true, description: 'Symbol name, natural-language description, code fragment, or a relation phrase like "callers of <symbol>" / "who calls <symbol>" / "what does <symbol> call".' },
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
}
