/**
 * Test-only chainable Supabase fake for the prospecting routes and sender.
 * Every query records { table, op, filters, payload }; `respond` decides the
 * { data, error } it resolves to. Awaitable at any point of the chain.
 */
export interface FakeCall {
  table: string
  op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' | 'rpc'
  filters: [string, string, unknown][]
  payload?: unknown
  columns?: string
  single?: boolean
}

export type Respond = (call: FakeCall) => { data?: unknown; error?: { message: string } | null; count?: number } | undefined

export function fakeDb(respond: Respond = () => undefined) {
  const calls: FakeCall[] = []
  function builder(table: string): Record<string, unknown> {
    const call: FakeCall = { table, op: 'select', filters: [] }
    let recorded = false
    const record = () => {
      if (!recorded) {
        calls.push(call)
        recorded = true
      }
    }
    const result = () => {
      record()
      const r = respond(call) ?? {}
      return { data: r.data ?? null, error: r.error ?? null, count: r.count ?? null }
    }
    const chain: Record<string, unknown> = {}
    const filter = (kind: string) => (column: string, value?: unknown) => {
      call.filters.push([kind, column, value])
      return chain
    }
    for (const kind of ['eq', 'neq', 'in', 'gte', 'lte', 'lt', 'gt', 'is', 'not', 'or', 'order', 'limit', 'range', 'contains']) {
      chain[kind] = filter(kind)
    }
    chain.select = (columns?: string) => {
      if (call.op === 'select') call.columns = columns
      return chain
    }
    for (const op of ['insert', 'update', 'upsert', 'delete'] as const) {
      chain[op] = (payload?: unknown) => {
        call.op = op
        call.payload = payload
        return chain
      }
    }
    chain.single = () => {
      call.single = true
      return Promise.resolve(result())
    }
    chain.maybeSingle = chain.single
    chain.then = (resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) =>
      Promise.resolve(result()).then(resolve, reject)
    return chain
  }
  const db = {
    from: (table: string) => builder(table),
    rpc: (name: string, args: unknown) => {
      const call: FakeCall = { table: name, op: 'rpc', filters: [], payload: args }
      calls.push(call)
      const r = respond(call) ?? {}
      return Promise.resolve({ data: r.data ?? null, error: r.error ?? null })
    },
  }
  return { db, calls, find: (table: string, op: FakeCall['op']) => calls.filter((c) => c.table === table && c.op === op) }
}
