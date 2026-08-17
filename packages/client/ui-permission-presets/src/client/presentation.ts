/** Machine value of the preset that requires an explicit GUI risk gate. */
export const FULL_ACCESS_PRESET = 'danger-full-access'

/** Locale keys for the three known permission preset labels. */
export type PermissionLabelKey =
  | 'permission.fullAccess'
  | 'permission.readOnly'
  | 'permission.workspaceWrite'

/**
 * Locale-aware label for the three known permission preset machine values;
 * other host-configured names fall through (caller falls back to title-case).
 * @param value - preset machine value.
 * @param t - locale seat bound to the permission namespace.
 * @returns the translated label, or undefined for unknown values.
 */
export function knownPermissionLabel(
  value: string,
  t: (key: PermissionLabelKey) => string,
): string | undefined {
  switch (value) {
    case 'read-only': return t('permission.readOnly')
    case 'workspace-write': return t('permission.workspaceWrite')
    case FULL_ACCESS_PRESET: return t('permission.fullAccess')
    default: return undefined
  }
}

/**
 * Convert conventional kebab-case preset names into user-facing title case.
 * @param name - host-supplied preset label or key.
 * @returns the title-cased conventional key, or a non-kebab label unchanged.
 */
export function displayPresetName(name: string): string {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name)) return name
  return name.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ')
}

/**
 * Data-layer permission preset label: title-cased conventional names, with
 * the Full access product label for the risk-gated preset. This helper has
 * no locale seat (settings-store runs label computation); render surfaces
 * override the three known preset labels through their permission.* locale
 * keys (完全访问 / 只读 / 工作区写入 in zh) while en keeps the product names.
 * @param value - preset machine value.
 * @param name - host-supplied preset name.
 * @returns the Full access product label or the conventional display name.
 */
export function displayPermissionPreset(value: string, name: string): string {
  return value === FULL_ACCESS_PRESET ? 'Full access' : displayPresetName(name)
}
