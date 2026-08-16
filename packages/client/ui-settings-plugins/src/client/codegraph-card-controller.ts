/**
 * The codegraph card's live index status over the codeGraphStatus Remote.
 *
 * The card is read-only: it polls the Host remote while an index is building
 * (the first full build is slow), then stops on ready/error so a settled
 * index does not keep the settings page on a timer. The snapshot store is the
 * card's only state channel; the card never talks to the Remote itself.
 */

import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import type { ClientRemote } from '@deepseek-ai/dsh-api-remotes/client'
import type { CodeGraphIndexStatus } from '@deepseek-ai/dsh-codegraph/types'

/** What the codegraph card renders. */
export type CodeGraphCardState =
  | { readonly status: 'unavailable' }
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly index: CodeGraphIndexStatus }

/** The registration-side face the codegraph card's slot entry injects. */
export interface CodeGraphCardFace {
  hooks: {
    /** Card snapshot bound by the renderer as useCodeGraphCard. */
    codeGraphCard: SnapshotStore<CodeGraphCardState>
  }
}

/** Poll cadence while an index build is in flight. */
const POLL_MS = 2000

/** Bridges the codeGraphStatus Remote onto the card's snapshot store. */
export class CodeGraphCardController {
  private readonly store: SnapshotStore<CodeGraphCardState> = createSnapshotStore<CodeGraphCardState>({ status: 'loading' })
  private timer: ReturnType<typeof setInterval> | undefined
  private running = false

  /**
   * @param remote - the client Remote face carrying the codeGraphStatus namespace.
   */
  constructor(private readonly remote: ClientRemote) {
    void this.refresh()
    this.running = true
    this.timer = setInterval(() => { void this.refresh() }, POLL_MS)
  }

  /** Poll once and publish the result; stops polling once the index settles. */
  private async refresh(): Promise<void> {
    try {
      const result = await this.remote.codeGraphStatus.status()
      if (!result.ok) {
        this.store.set({ status: 'error' })
        return
      }
      const index = result.value
      this.store.set({ status: 'ready', index })
      if (index.state !== 'indexing' && this.running) this.stop()
    } catch {
      this.store.set({ status: 'error' })
    }
  }

  /** Stop the polling timer; the last snapshot stays visible. */
  private stop(): void {
    this.running = false
    if (this.timer !== undefined) clearInterval(this.timer)
  }

  /** Build the face the card's slot registration injects. */
  inject(): CodeGraphCardFace {
    return { hooks: { codeGraphCard: this.store } }
  }
}
