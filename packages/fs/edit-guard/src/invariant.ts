/**
 * Package-owned invariant companion for `@deepseek-ai/dsh-edit-guard`.
 * @module @deepseek-ai/dsh-edit-guard/invariant
 */

/* jscpd:ignore-start */
import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'

const PACKAGE_NAME = '@deepseek-ai/dsh-edit-guard'

/** Cordis companion plugin name. */
export const name = 'edit-guard-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: read-tracking is per-session in-memory state whose
 * lifecycle is covered by the session and the guard's disposer; this package
 * exposes no continuously observable in-process relation beyond it.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
/* jscpd:ignore-end */
