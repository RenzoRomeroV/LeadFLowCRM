/** "Latest request wins" guard: only the most recently started task may apply its result. */
export function createLatestGuard() {
  let current = 0
  return {
    /** Start a new task; invalidates every earlier one. */
    next(): number {
      return ++current
    },
    isCurrent(token: number): boolean {
      return token === current
    },
    /** Invalidate all in-flight tasks (e.g. on unmount). */
    invalidate(): void {
      current++
    },
  }
}
