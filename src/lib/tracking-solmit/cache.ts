/** Tiny in-memory TTL cache (per server process) with oldest-first eviction. */
export function createTtlCache<T>({
  ttlMs,
  max,
  now = Date.now,
}: {
  ttlMs: number
  max: number
  now?: () => number
}) {
  const entries = new Map<string, { value: T; expiresAt: number }>()
  return {
    get(key: string): T | undefined {
      const hit = entries.get(key)
      if (!hit) return undefined
      if (now() >= hit.expiresAt) {
        entries.delete(key)
        return undefined
      }
      return hit.value
    },
    set(key: string, value: T) {
      entries.delete(key)
      entries.set(key, { value, expiresAt: now() + ttlMs })
      while (entries.size > max) {
        const oldest = entries.keys().next().value
        if (oldest === undefined) break
        entries.delete(oldest)
      }
    },
    clear() {
      entries.clear()
    },
  }
}
