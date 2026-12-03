// Base de datos en memoria mínima para probar los módulos de precios (solo tests).
type Row = Record<string, unknown>

export interface FakeDb {
  tables: Record<string, Row[]>
  inserts: { table: string; row: Row }[]
  updates: { table: string; patch: Row; matched: number }[]
  from: (table: string) => unknown
}

export function makeFakeDb(
  tables: Record<string, Row[]>,
  hooks: { onInsert?: (table: string, row: Row, all: Row[]) => { code: string } | null } = {},
): FakeDb {
  let seq = 0
  const db: FakeDb = {
    tables,
    inserts: [],
    updates: [],
    from(table: string) {
      const rows = (tables[table] ??= [])
      const filters: ((r: Row) => boolean)[] = []
      let op: 'select' | 'update' | 'insert' = 'select'
      let patch: Row = {}
      let inserted: Row[] = []
      let limit = Infinity
      const chain: Record<string, unknown> = {}
      const run = () => {
        if (op === 'insert') {
          for (const r of inserted) {
            const err = hooks.onInsert?.(table, r, rows)
            if (err) return { data: null, error: err }
            const row = { id: `id-${++seq}`, ...r }
            rows.push(row)
            db.inserts.push({ table, row })
          }
          return { data: inserted, error: null }
        }
        const matched = rows.filter((r) => filters.every((f) => f(r))).slice(0, limit)
        if (op === 'update') {
          for (const r of matched) Object.assign(r, patch)
          db.updates.push({ table, patch, matched: matched.length })
        }
        return { data: matched.map((r) => ({ ...r })), error: null }
      }
      chain.select = () => chain
      chain.eq = (c: string, v: unknown) => (filters.push((r) => r[c] === v), chain)
      chain.neq = (c: string, v: unknown) => (filters.push((r) => r[c] !== v), chain)
      chain.is = (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), chain)
      chain.in = (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), chain)
      chain.lte = (c: string, v: string) => (filters.push((r) => String(r[c]) <= v), chain)
      chain.not = (c: string) => (filters.push((r) => r[c] != null), chain)
      chain.order = () => chain
      chain.limit = (n: number) => ((limit = n), chain)
      chain.update = (p: Row) => ((op = 'update'), (patch = p), chain)
      chain.insert = (r: Row | Row[]) => ((op = 'insert'), (inserted = Array.isArray(r) ? r : [r]), chain)
      chain.maybeSingle = () => {
        const res = run()
        return Promise.resolve({ data: ((res.data as Row[] | null) ?? [])[0] ?? null, error: res.error })
      }
      chain.then = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) =>
        Promise.resolve(run()).then(res, rej)
      return chain
    },
  }
  return db
}
