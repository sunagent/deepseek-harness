import { useEffect, useId, useMemo, useState, type ReactNode } from 'react'
import type { PluginInventorySnapshot } from '@deepseek-ai/dsh-api-remotes/client'
import {
  IconChevronDownOutline14,
  IconSearchOutline16,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import {
  CATEGORY_ORDER, pluginMetaOf, type PluginCategory,
} from './plugin-metadata.ts'
import type { PluginInventoryLocaleKey } from './locales.ts'
import css from './PluginInventorySettingsTab.module.css'

/** Registration-side Remote face used by the section. */
export interface PluginInventorySettingsTabInjected {
  /** Read a current Host inventory snapshot. */
  list: () => Promise<PluginInventorySnapshot>
}

type PluginInventoryEntry = PluginInventorySnapshot['entries'][number]
type PluginFiberPhase = PluginInventoryEntry['fiberPhase']

/** Full component props assembled by the Settings slot renderer. */
export type PluginInventorySettingsTabProps =
  PropsRuntime<'settings.plugins.tab'>
  & PropsLocale<'settings.pluginInventory'>
  & InjectFace<PluginInventorySettingsTabInjected>

type ViewState =
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly snapshot: PluginInventorySnapshot }

const PHASE_KEYS = {
  pending: 'pending',
  loading: 'loadingPhase',
  active: 'active',
  failed: 'failed',
  unloading: 'unloading',
} satisfies Record<Exclude<PluginFiberPhase, null>, PluginInventoryLocaleKey>

/** Localized accessible label for one root Fiber phase. */
function phaseLabel(
  phase: PluginFiberPhase,
  t: PluginInventorySettingsTabProps['t'],
): string {
  return phase === null ? t('unobserved') : t(PHASE_KEYS[phase])
}

/** Compact a module specifier without guessing whether its Loader id was generated. */
function moduleShortName(moduleName: string): string {
  const unscoped = moduleName.startsWith('@') ? moduleName.slice(moduleName.indexOf('/') + 1) : moduleName
  return unscoped
    .replace(/^cordis:/, '')
    .replace(/^cordis-plugin-/, '')
    .replace(/^dsh-(?:host-|client-)?/, '')
}

/**
 * Catalog lookup for one entry: the Loader entry id matches patch rows
 * directly; a generated entry id falls back to the compact module name.
 */
function metaOf(entry: PluginInventoryEntry) {
  return pluginMetaOf(entry.entryId) ?? pluginMetaOf(moduleShortName(entry.moduleName))
}

/** Whether an inventory row matches the local catalog query (id, name, or description). */
function matches(
  entry: PluginInventoryEntry,
  normalizedQuery: string,
  t: PluginInventorySettingsTabProps['t'],
): boolean {
  if (normalizedQuery.length === 0) return true
  const meta = metaOf(entry)
  const haystack = [
    entry.moduleName,
    entry.entryId,
    ...(meta === undefined ? [] : [t(meta.description)]),
  ].join('\u0000').toLocaleLowerCase()
  return haystack.includes(normalizedQuery)
}

/** Render the read-only current Loader inventory, grouped by catalog category. */
export function PluginInventorySettingsTab({ list, t }: PluginInventorySettingsTabProps): ReactNode {
  const catalogId = useId()
  const [request, setRequest] = useState(0)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<PluginInventoryEntry['entryId'] | null>(null)
  const [collapsed, setCollapsed] = useState<ReadonlySet<PluginCategory>>(new Set())
  const [state, setState] = useState<ViewState>({ status: 'loading' })

  useEffect(() => {
    let current = true
    void Promise.resolve().then(() => list()).then(
      (snapshot) => { if (current) setState({ status: 'ready', snapshot }) },
      () => { if (current) setState({ status: 'error' }) },
    )
    return () => { current = false }
  }, [list, request])

  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filteredEntries = useMemo(
    () => state.status === 'ready'
      ? state.snapshot.entries.filter(entry => matches(entry, normalizedQuery, t))
      : [],
    [normalizedQuery, state, t],
  )

  /** Filtered entries grouped by catalog category, in display order. */
  const groups = useMemo(() => {
    const byCategory = new Map<PluginCategory, PluginInventoryEntry[]>()
    for (const entry of filteredEntries) {
      const category = metaOf(entry)?.category ?? 'other'
      const list = byCategory.get(category)
      if (list === undefined) byCategory.set(category, [entry])
      else list.push(entry)
    }
    return CATEGORY_ORDER
      .map(category => ({ category, entries: byCategory.get(category) ?? [] }))
      .filter(group => group.entries.length > 0)
  }, [filteredEntries])

  useEffect(() => {
    if (expanded !== null && !filteredEntries.some(entry => entry.entryId === expanded)) {
      setExpanded(null)
    }
  }, [expanded, filteredEntries])

  const retry = (): void => {
    setState({ status: 'loading' })
    setRequest(value => value + 1)
  }

  const toggleCategory = (category: PluginCategory): void => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(category)) next.delete(category)
      else next.add(category)
      return next
    })
  }

  return (
    <div className={css.section} aria-busy={state.status === 'loading'}>
      {state.status === 'loading' ? <p className={css.status}>{t('loading')}</p> : null}
      {state.status === 'error' ? (
        <div className={css.failure}>
          <p role="alert">{t('error')}</p>
          <button type="button" onClick={retry}>{t('retry')}</button>
        </div>
      ) : null}
      {state.status === 'ready' ? (
        <div className={css.catalog}>
          <label className={css.search}>
            <IconSearchOutline16 aria-hidden="true" />
            <span className={css.visuallyHidden}>{t('search')}</span>
            <input
              type="search"
              value={query}
              placeholder={t('search')}
              aria-label={t('search')}
              onChange={(event) => { setQuery(event.currentTarget.value) }}
            />
          </label>
          <div className={css.catalogHeading}>
            <h3>{t('catalog')}</h3>
            <span data-plugin-count={filteredEntries.length}>{filteredEntries.length}</span>
          </div>
          {state.snapshot.entries.length === 0 ? <p className={css.status}>{t('empty')}</p> : null}
          {state.snapshot.entries.length > 0 && filteredEntries.length === 0
            ? <p className={css.status}>{t('emptySearch')}</p>
            : null}
          {groups.map(({ category, entries }) => {
            const categoryOpen = !collapsed.has(category)
            const categoryLabel = t(`category.${category}`)
            return (
              <section
                key={category}
                className={css.categoryGroup}
                data-category={category}
                aria-label={categoryLabel}
              >
                <button
                  type="button"
                  className={css.categoryHeading}
                  aria-expanded={categoryOpen}
                  onClick={() => { toggleCategory(category) }}
                >
                  <h4 className={css.categoryTitle}>{categoryLabel}</h4>
                  <span className={css.categoryCount} data-category-count>{entries.length}</span>
                  <IconChevronDownOutline14 className={css.categoryChevron} size={12} aria-hidden="true" />
                </button>
                {categoryOpen ? (
                  <ul className={css.cards}>
                    {entries.map((entry) => {
                      const status = phaseLabel(entry.fiberPhase, t)
                      const meta = metaOf(entry)
                      const title = moduleShortName(entry.moduleName)
                      const configuration = t(entry.enabled ? 'enabledTag' : 'disabledTag')
                      const open = expanded === entry.entryId
                      const detailId = `${catalogId}-details-${encodeURIComponent(entry.entryId)}`
                      return (
                        <li
                          className={css.card}
                          key={entry.entryId}
                          data-plugin-entry={entry.entryId}
                          data-open={open ? 'true' : undefined}
                        >
                          <button
                            className={css.cardContent}
                            type="button"
                            aria-expanded={open}
                            aria-controls={detailId}
                            aria-label={entry.enabled ? `${title}, ${status}, ${configuration}` : `${title}, ${configuration}`}
                            onClick={() => {
                              setExpanded(current => current === entry.entryId ? null : entry.entryId)
                            }}
                          >
                            <span className={css.cardMain}>
                              <strong className={css.cardTitle} title={entry.moduleName}>{title}</strong>
                              {meta !== undefined ? (
                                <span className={css.cardDescription}>{t(meta.description)}</span>
                              ) : null}
                            </span>
                            <span className={css.cardTrailing}>
                              {entry.enabled ? (
                                <span
                                  className={css.statusDot}
                                  data-phase={entry.fiberPhase ?? 'unobserved'}
                                  role="img"
                                  aria-label={status}
                                  title={status}
                                />
                              ) : null}
                              <span className={css.configTag} data-enabled={entry.enabled ? 'true' : 'false'}>
                                {configuration}
                              </span>
                              <IconChevronDownOutline14 className={css.chevron} size={12} aria-hidden="true" />
                            </span>
                          </button>
                          {open ? (
                            <div className={css.cardDetails} id={detailId}>
                              <code className={css.entryValue} data-loader-entry>{entry.entryId}</code>
                              <dl className={css.details}>
                                <div>
                                  <dt>{t('configuration')}</dt>
                                  <dd>{configuration}</dd>
                                </div>
                                {entry.enabled ? (
                                  <div>
                                    <dt>{t('cordis')}</dt>
                                    <dd>{status}</dd>
                                  </div>
                                ) : null}
                              </dl>
                            </div>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                ) : null}
              </section>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
