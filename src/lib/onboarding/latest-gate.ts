/** Descarta respuestas viejas: solo la última petición iniciada es vigente. */
export function createLatestGate() {
  let current = 0
  return {
    next(): number {
      current += 1
      return current
    },
    isCurrent(n: number): boolean {
      return n === current
    },
  }
}
