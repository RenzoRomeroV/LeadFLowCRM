import { beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let signedIn = true
let prefsRow: { onboarding_dismissed: string[]; onboarding_confirmed: string[] } = {
  onboarding_dismissed: [],
  onboarding_confirmed: [],
}
let readFails = false
let updateError: { message: string } | null = null
const updateCalls: Array<{ values: Record<string, unknown>; id: unknown }> = []

function makeSupabaseMock() {
  function builder(table: string) {
    const b: Record<string, unknown> = {}
    let selectedPrefs = false
    for (const m of ['in', 'limit']) b[m] = vi.fn(() => b)
    b.select = vi.fn((cols?: string) => {
      selectedPrefs = typeof cols === 'string' && cols.includes('onboarding_dismissed')
      return b
    })
    let pendingUpdate: Record<string, unknown> | null = null
    b.update = vi.fn((values: Record<string, unknown>) => {
      pendingUpdate = values
      return b
    })
    b.eq = vi.fn((col: string, val: unknown) => {
      if (pendingUpdate && col === 'id') {
        const values = pendingUpdate
        updateCalls.push({ values, id: val })
        const result = { data: null, error: updateError }
        return Promise.resolve(result)
      }
      return b
    })
    const single = async () =>
      table === 'profiles'
        ? { data: { account_id: 'acct-1', account_role: callerRole }, error: null }
        : table === 'accounts'
          ? readFails && selectedPrefs
            ? { data: null, error: { message: 'read failed' } }
            : { data: { id: 'acct-1', name: 'Acme', ...prefsRow }, error: null }
          : { data: null, error: null }
    b.single = vi.fn(single)
    b.maybeSingle = vi.fn(single)
    b.then = (resolve: (v: unknown) => unknown) => resolve({ count: 0, data: null, error: null })
    return b
  }
  return {
    auth: {
      getUser: vi.fn(async () =>
        signedIn
          ? { data: { user: { id: 'user-1' } }, error: null }
          : { data: { user: null }, error: { message: 'no session' } },
      ),
    },
    from: vi.fn((table: string) => builder(table)),
  }
}

let supabaseMock = makeSupabaseMock()
vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => supabaseMock),
}))

import { POST } from './route'

function post(body: unknown) {
  return POST(
    new Request('http://localhost/api/onboarding/steps', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  )
}

beforeEach(() => {
  callerRole = 'admin'
  signedIn = true
  prefsRow = { onboarding_dismissed: [], onboarding_confirmed: [] }
  readFails = false
  updateError = null
  updateCalls.length = 0
  supabaseMock = makeSupabaseMock()
})

describe('POST /api/onboarding/steps', () => {
  it('dismisses google_calendar and answers with the recalculated checklist', async () => {
    const res = await post({ stepId: 'google_calendar', action: 'dismiss' })
    const body = await res.json()
    expect(res.status).toBe(200)
    expect(updateCalls).toHaveLength(1)
    expect(updateCalls[0].id).toBe('acct-1')
    expect(updateCalls[0].values.onboarding_dismissed).toContain('google_calendar')
    const step = body.checklist.steps.find((s: { id: string }) => s.id === 'google_calendar')
    expect(step.dismissed).toBe(true)
  })

  it('does not duplicate an already dismissed step', async () => {
    prefsRow.onboarding_dismissed = ['google_calendar']
    const res = await post({ stepId: 'google_calendar', action: 'dismiss' })
    expect(res.status).toBe(200)
    expect(updateCalls[0].values.onboarding_dismissed).toEqual(['google_calendar'])
  })

  it('restores a dismissed step', async () => {
    prefsRow.onboarding_dismissed = ['google_calendar', 'facebook']
    const res = await post({ stepId: 'google_calendar', action: 'restore' })
    expect(res.status).toBe(200)
    expect(updateCalls[0].values.onboarding_dismissed).toEqual(['facebook'])
  })

  it('confirms payment', async () => {
    const res = await post({ stepId: 'payment', action: 'confirm' })
    expect(res.status).toBe(200)
    expect(updateCalls[0].values.onboarding_confirmed).toContain('payment')
  })

  it('unconfirms payment', async () => {
    prefsRow.onboarding_confirmed = ['payment']
    const res = await post({ stepId: 'payment', action: 'unconfirm' })
    expect(res.status).toBe(200)
    expect(updateCalls[0].values.onboarding_confirmed).toEqual([])
  })

  it('rejects confirm on google_calendar with 400 and no write', async () => {
    const res = await post({ stepId: 'google_calendar', action: 'confirm' })
    expect(res.status).toBe(400)
    expect(updateCalls).toHaveLength(0)
  })

  it('rejects dismiss on whatsapp with 400', async () => {
    const res = await post({ stepId: 'whatsapp', action: 'dismiss' })
    expect(res.status).toBe(400)
    expect(updateCalls).toHaveLength(0)
  })

  it('rejects an unknown stepId with 400', async () => {
    const res = await post({ stepId: 'nope', action: 'dismiss' })
    expect(res.status).toBe(400)
    expect(updateCalls).toHaveLength(0)
  })

  it('rejects a body without action with 400', async () => {
    const res = await post({ stepId: 'payment' })
    expect(res.status).toBe(400)
    expect(updateCalls).toHaveLength(0)
  })

  it('rejects malformed JSON with 400', async () => {
    const res = await post('{not json')
    expect(res.status).toBe(400)
  })

  it('refuses an agent with 403', async () => {
    callerRole = 'agent'
    const res = await post({ stepId: 'google_calendar', action: 'dismiss' })
    expect(res.status).toBe(403)
    expect(updateCalls).toHaveLength(0)
  })

  it('answers 500 when the update fails', async () => {
    updateError = { message: 'boom' }
    const res = await post({ stepId: 'google_calendar', action: 'dismiss' })
    expect(res.status).toBe(500)
    expect((await res.json()).error).toBeTruthy()
  })

  it('answers 500 and writes nothing when the prefs read fails', async () => {
    readFails = true
    const res = await post({ stepId: 'google_calendar', action: 'dismiss' })
    expect(res.status).toBe(500)
    expect(updateCalls).toHaveLength(0)
  })
})
