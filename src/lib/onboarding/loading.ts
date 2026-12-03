/**
 * Loading flag exposed by `useOnboarding`. With no data and no error yet
 * the first fetch is pending (or about to start), so it is loading even on
 * the render before the effect runs (e.g. `enabled` just flipped to true).
 */
export function deriveLoading(args: {
  enabled: boolean
  loading: boolean
  hasChecklist: boolean
  error: boolean
}): boolean {
  if (!args.enabled) return false
  if (!args.hasChecklist && !args.error) return true
  return args.loading
}

/** A reload shows the loading state only when there is nothing to show yet. */
export function loadingOnReload(hasChecklist: boolean): boolean {
  return !hasChecklist
}
