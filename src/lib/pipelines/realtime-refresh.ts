/**
 * Coalesces a burst of realtime change events into one refresh: the bot
 * creating a deal and logging its event, or a drag that also re-stamps
 * `updated_at`, arrive as several events within milliseconds.
 */
export function createCoalescedRefresh(refresh: () => void, quietMs = 400) {
  let timer: ReturnType<typeof setTimeout> | null = null
  return {
    trigger() {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        refresh()
      }, quietMs)
    },
    cancel() {
      if (timer) clearTimeout(timer)
      timer = null
    },
  }
}
