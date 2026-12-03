export type ConnectMode = 'quick' | 'manual'

/**
 * Which tab Settings → WhatsApp opens on. An account that already has a
 * saved config opens on manual so its screen looks exactly as before;
 * quick is the default only for a new account, and only when the two
 * NEXT_PUBLIC_* Embedded Signup variables are set.
 */
export function defaultConnectMode(args: {
  hasConfig: boolean
  quickAvailable: boolean
}): ConnectMode {
  if (!args.quickAvailable || args.hasConfig) return 'manual'
  return 'quick'
}
