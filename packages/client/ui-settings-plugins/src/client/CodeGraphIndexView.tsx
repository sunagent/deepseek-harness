/**
 * The codegraph index view: a full per-session status panel rendered as its
 * own conversation view tab (like chat/trajectory). Shows the build state,
 * live progress through the first full index, the coverage of the last
 * completed build (including vector counts), the embedding configuration, the
 * engine liveness, and the incremental-rebuild activity. Read-only; the
 * snapshot store is the view's only state channel (the controller polls the
 * Host remote).
 */

import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { CodeGraphIndexStatus } from '@deepseek-ai/dsh-codegraph/types'
import type { CodeGraphCardFace } from './codegraph-card-controller.ts'
import type { PluginsSettingsLocaleKey } from './locales.ts'
import css from './CodeGraphIndexView.module.css'

/** Props the renderer binds for the codegraph index view. */
export type CodeGraphIndexViewProps =
  PropsRuntime<'conversation.view'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<CodeGraphCardFace>

/** Percentage through the current build, rounded; 0 when nothing is known yet. */
function percentOf(index: CodeGraphIndexStatus): number {
  const { filesTotal, filesDone } = index.progress
  if (filesTotal <= 0) return 0
  return Math.round((filesDone / filesTotal) * 100)
}

/** Human-readable build stage for the engine phase enum; unknown phases pass through. */
export function phaseLabel(t: (key: PluginsSettingsLocaleKey) => string, phase: string): string {
  switch (phase) {
    case 'discover': return t('codeGraphPhaseDiscover')
    case 'parse': return t('codeGraphPhaseParse')
    case 'embed': return t('codeGraphPhaseEmbed')
    case 'done': return t('codeGraphPhaseDone')
    default: return phase
  }
}

/** Human-readable embedding configuration; 'none' and unknown providers stay legible. */
export function embeddingText(t: (key: PluginsSettingsLocaleKey) => string, index: CodeGraphIndexStatus): string {
  // `== null` also tolerates a stale bridge response that omits the fields.
  if (index.embeddingProvider == null) return '—'
  if (index.embeddingProvider === 'none') return t('codeGraphEmbeddingOff')
  return index.modelName == null
    ? index.embeddingProvider
    : `${index.embeddingProvider} · ${index.modelName}`
}

/** Render one stat cell (label over value). */
function Stat({ label, value }: { label: string; value: string }): React.ReactElement {
  return (
    <span className={css.stat}>
      <span className={css.statLabel}>{label}</span>
      <span className={css.statValue}>{value}</span>
    </span>
  )
}

/** Total stored vectors (code + doc); '—' when the engine reported none. */
function vectorCount(stats: NonNullable<CodeGraphIndexStatus['stats']>): string {
  const { codeEmbeddings, docEmbeddings } = stats
  if (codeEmbeddings === undefined && docEmbeddings === undefined) return '—'
  return String((codeEmbeddings ?? 0) + (docEmbeddings ?? 0))
}

/**
 * Render the codegraph index view.
 * @param props - locale copy and the live status snapshot.
 * @returns the full status panel for the current workspace index.
 */
export function CodeGraphIndexView({ t, useCodeGraphCard }: CodeGraphIndexViewProps): React.ReactElement | null {
  const state = useCodeGraphCard(snapshot => snapshot)
  const title = t('codeGraphTitle')
  if (state.status === 'unavailable') {
    return (
      <section className={css.view} data-codegraph-view data-state="unavailable">
        <h2 className={css.heading}>{title}</h2>
        <p className={css.line}>{t('codeGraphUnavailable')}</p>
      </section>
    )
  }
  if (state.status === 'loading') {
    return (
      <section className={css.view} data-codegraph-view data-state="loading">
        <h2 className={css.heading}>{title}</h2>
        <p className={css.line}>{t('codeGraphLoading')}</p>
      </section>
    )
  }
  if (state.status === 'error') {
    return (
      <section className={css.view} data-codegraph-view data-state="error">
        <h2 className={css.heading}>{title}</h2>
        <p className={css.line}>{t('codeGraphUnavailable')}</p>
      </section>
    )
  }
  const index = state.index
  let badge: React.ReactElement | null = null
  let body: React.ReactElement | null = null
  if (index.state === 'indexing') {
    badge = <span className={css.badge} data-phase="indexing">{t('codeGraphIndexing')}</span>
    body = (
      <>
        <div className={css.progressTrack} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentOf(index)}>
          <div className={css.progressFill} style={{ width: `${percentOf(index)}%` }} />
        </div>
        <p className={css.line}>
          {t('codeGraphProgress')} {index.progress.filesDone}/{index.progress.filesTotal} ({percentOf(index)}%, {phaseLabel(t, index.progress.phase)})
        </p>
      </>
    )
  } else if (index.state === 'ready' && index.stats !== null) {
    badge = <span className={css.badge} data-phase="ready">{t('codeGraphReady')}</span>
    body = (
      <div className={css.stats}>
        <Stat label={t('codeGraphFiles')} value={String(index.stats.files)} />
        <Stat label={t('codeGraphChunks')} value={String(index.stats.chunks)} />
        <Stat label={t('codeGraphSymbols')} value={String(index.stats.symbols)} />
        <Stat label={t('codeGraphCalls')} value={String(index.stats.calls)} />
        <Stat label={t('codeGraphVectors')} value={vectorCount(index.stats)} />
      </div>
    )
  } else if (index.state === 'error') {
    badge = <span className={css.badge} data-phase="error">{t('codeGraphError')}</span>
    body = (
      <p className={css.line}>
        {t('codeGraphFailed')}{index.lastError !== null ? `: ${index.lastError}` : ''}
      </p>
    )
  } else {
    badge = <span className={css.badge} data-phase="idle">{t('codeGraphIdle')}</span>
    body = <p className={css.line}>{t('codeGraphIdle')}</p>
  }
  return (
    <section className={css.view} data-codegraph-view data-state={index.state}>
      <header className={css.header}>
        <h2 className={css.heading}>{title}</h2>
        {badge}
      </header>
      <div className={css.body}>{body}</div>
      <dl className={css.meta}>
        <div className={css.metaRow}>
          <dt>{t('codeGraphEngine')}</dt>
          <dd>{index.alive ? t('codeGraphEngineRunning') : t('codeGraphEngineDown')}</dd>
        </div>
        <div className={css.metaRow}>
          <dt>{t('codeGraphEmbedding')}</dt>
          <dd>{embeddingText(t, index)}</dd>
        </div>
        {index.workspace !== null ? (
          <div className={css.metaRow}>
            <dt>{t('codeGraphWorkspace')}</dt>
            <dd>{index.workspace}</dd>
          </div>
        ) : null}
        {index.workspace !== null && index.sessionWorkspace !== null && index.workspace !== index.sessionWorkspace ? (
          <div className={css.metaRow} data-workspace-mismatch>
            <dt>{t('codeGraphServingWorkspace')}</dt>
            <dd>
              {index.workspace} · {t('codeGraphSessionWorkspace')} {index.sessionWorkspace}
            </dd>
          </div>
        ) : null}
        {index.indexDir !== null ? (
          <div className={css.metaRow}>
            <dt>{t('codeGraphIndexDir')}</dt>
            <dd>{index.indexDir}</dd>
          </div>
        ) : null}
        {index.lastIndexedAt !== null ? (
          <div className={css.metaRow}>
            <dt>{t('codeGraphLastBuilt')}</dt>
            <dd>{new Date(index.lastIndexedAt * 1000).toLocaleString()}</dd>
          </div>
        ) : null}
        {index.reindexCount > 0 ? (
          <div className={css.metaRow}>
            <dt>{t('codeGraphReindexCount')}</dt>
            <dd>
              {index.reindexCount}
              {index.lastReindexedAt !== null ? ` · ${new Date(index.lastReindexedAt * 1000).toLocaleString()}` : ''}
            </dd>
          </div>
        ) : null}
      </dl>
    </section>
  )
}
