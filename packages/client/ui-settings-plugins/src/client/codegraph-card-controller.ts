/**
 * The codegraph view's live index status over the codeGraphStatus Remote.
 *
 * The view is read-only: it polls the Host remote fast while an index is
 * building (the first full build is slow) and settles into a low-frequency
 * refresh once the index is ready, so incremental rebuilds stay visible
 * without keeping a hot timer on the conversation. The snapshot store is the
 * view's only state channel; the view never talks to the Remote itself.
 */

import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type { CodeGraphIndexStatus } from '@deepseek-ai/dsh-codegraph/types'

/** What the codegraph view renders. */
export type CodeGraphCardState =
  | { readonly status: 'unavailable' }
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly index: CodeGraphIndexStatus }

/** The registration-side face the codegraph view's slot entry injects. */
export interface CodeGraphCardFace {
  hooks: {
    /** View snapshot bound by the renderer as useCodeGraphCard. */
    codeGraphCard: SnapshotStore<CodeGraphCardState>
  }
}

/** Fast poll cadence while an index build is in flight or the call failed. */
const POLL_MS = 2000

/** Settled poll cadence: keeps stats fresh after incremental rebuilds. */
const SETTLED_POLL_MS = 30000

/**
 * Bridges the codeGraphStatus Remote onto the view's snapshot store.
 *
 * Polling rides the timer SERVICE (not a browser global): its callbacks stay
 * in the plugin fiber, so accessing the guarded `remote` proxy is allowed.
 * A raw `setInterval` callback runs outside any fiber and the Cordis Guard
 * rejects the Remote access, which surfaced as a permanent "bridge
 * unavailable" error on the card.
 */
export class CodeGraphCardController {
  private readonly store: SnapshotStore<CodeGraphCardState> = createSnapshotStore<CodeGraphCardState>({ status: 'loading' })
  private readonly ctx: ClientContext
  private cancelNext: () => void = () => {}

  /**
   * @param ctx - owning client context; its timer service drives the polls.
   * @param remote - the client Remote face carrying the codeGraphStatus namespace.
   */
  constructor(ctx: ClientContext, private readonly remote: ClientRemote) {
    this.ctx = ctx
    void this.refresh()
  }

  /** Poll once and schedule the next poll at the cadence the state calls for. */
  private async refresh(): Promise<void> {
    try {
      const namespace = this.remote.codeGraphStatus
      // The namespace mounts asynchronously at page boot; keep polling instead
      // of surfacing a transient absence as an error.
      if (namespace === undefined) {
        this.schedule(POLL_MS)
        return
      }
      const result = await namespace.status()
      if (!result.ok) {
        this.store.set({ status: 'error' })
        this.schedule(POLL_MS)
        return
      }
      const index = result.value
      if (index === undefined) {
        this.store.set({ status: 'error' })
        this.schedule(POLL_MS)
        return
      }
      this.store.set({ status: 'ready', index })
      this.schedule(index.state === 'indexing' ? POLL_MS : SETTLED_POLL_MS)
    } catch {
      this.store.set({ status: 'error' })
      this.schedule(POLL_MS)
    }
  }

  /** Chain the next poll through the timer service (fiber-preserving). */
  private schedule(delay: number): void {
    this.cancelNext = this.ctx.timeout(() => { void this.refresh() }, delay)
  }

  /** Release the pending poll timer (plugin teardown). */
  dispose(): void {
    this.cancelNext()
  }

  /** Build the face the view's slot registration injects. */
  inject(): CodeGraphCardFace {
    return { hooks: { codeGraphCard: this.store } }
  }
}
