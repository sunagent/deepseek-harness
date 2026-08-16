/**
 * The codegraph card: read-only live index status for the workspace the Host
 * bridge is serving. Shows the build state, progress through the first full
 * index, and the coverage of the last completed build.
 */

import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type { CodeGraphIndexStatus } from '@deepseek-ai/dsh-codegraph/types'
import type { CodeGraphCardFace } from './codegraph-card-controller.ts'
import css from './CodeGraphCard.module.css'

/** Props the renderer binds for the codegraph card. */
export type CodeGraphCardProps =
  PropsRuntime<'settings.plugin.item'>
  & PropsLocale<'settings.plugins'>
  & InjectFace<CodeGraphCardFace>

/** Percentage through the current build, rounded; 0 when nothing is known yet. */
function percentOf(index: CodeGraphIndexStatus): number {
  const { filesTotal, filesDone } = index.progress
  if (filesTotal <= 0) return 0
  return Math.round((filesDone / filesTotal) * 100)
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

/**
 * Render the codegraph index status card.
 * @param props - locale copy and the live card snapshot.
 * @returns the card, or nothing when the Host has no codegraph bridge.
 */
export function CodeGraphCard({ t, useCodeGraphCard }: CodeGraphCardProps): React.ReactElement | null {
  const state = useCodeGraphCard(snapshot => snapshot)
  if (state.status === 'unavailable') return null
  const title = t('codeGraphTitle')
  return (
    <li className={css.card} data-codegraph-card>
      <div className={css.header}>
        <span className={css.headText}>
          <span className={css.name}>{title}</span>
          <span className={css.description}>{t('codeGraphDescription')}</span>
        </span>
        {state.status === 'ready' && state.index.state === 'indexing'
          ? <span className={css.badge} data-phase="indexing">{t('codeGraphIndexing')}</span>
          : null}
        {state.status === 'ready' && state.index.state === 'ready'
          ? <span className={css.badge} data-phase="ready">{t('codeGraphReady')}</span>
          : null}
        {state.status === 'error'
          ? <span className={css.badge} data-phase="error">{t('codeGraphError')}</span>
          : null}
      </div>
      <div className={css.body}>
        {state.status === 'loading' ? <p className={css.line}>{t('codeGraphLoading')}</p> : null}
        {state.status === 'error' ? <p className={css.line}>{t('codeGraphUnavailable')}</p> : null}
        {state.status === 'ready' && state.index.state === 'indexing' ? (
          <>
            <div className={css.progressTrack} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percentOf(state.index)}>
              <div className={css.progressFill} style={{ width: `${percentOf(state.index)}%` }} />
            </div>
            <p className={css.line}>
              {t('codeGraphProgress')} {state.index.progress.filesDone}/{state.index.progress.filesTotal} ({percentOf(state.index)}%)
            </p>
          </>
        ) : null}
        {state.status === 'ready' && state.index.state === 'ready' && state.index.stats !== null ? (
          <div className={css.stats}>
            <Stat label={t('codeGraphFiles')} value={String(state.index.stats.files)} />
            <Stat label={t('codeGraphChunks')} value={String(state.index.stats.chunks)} />
            <Stat label={t('codeGraphSymbols')} value={String(state.index.stats.symbols)} />
          </div>
        ) : null}
        {state.status === 'ready' && state.index.state === 'idle' ? (
          <p className={css.line}>{t('codeGraphIdle')}</p>
        ) : null}
        {state.status === 'ready' && state.index.state === 'error' ? (
          <p className={css.line}>{t('codeGraphFailed')}{state.index.lastError ? `: ${state.index.lastError}` : ''}</p>
        ) : null}
      </div>
    </li>
  )
}
