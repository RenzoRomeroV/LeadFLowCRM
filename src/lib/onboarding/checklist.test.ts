import { describe, expect, it } from 'vitest'
import {
  buildChecklist,
  isAllowedAction,
  ONBOARDING_STEP_IDS,
  WHATSAPP_MANAGER_URL,
  type OnboardingState,
} from './checklist'

const empty: OnboardingState = {
  whatsappConnected: false,
  templateDelivered: false,
  hasApprovedTemplate: false,
  googleCalendarActive: false,
  facebookConnected: false,
  instagramConnected: false,
  aiAutoReplyOn: false,
  hasSocialPost: false,
  memberCount: 1,
}
const full: OnboardingState = {
  whatsappConnected: true,
  templateDelivered: true,
  hasApprovedTemplate: true,
  googleCalendarActive: true,
  facebookConnected: true,
  instagramConnected: true,
  aiAutoReplyOn: true,
  hasSocialPost: true,
  memberCount: 3,
}
const none = { dismissed: [], confirmed: [] }
const step = (c: ReturnType<typeof buildChecklist>, id: string) => c.steps.find((s) => s.id === id)!

describe('buildChecklist', () => {
  it('estado vacío: 7 pendientes y orden del spec', () => {
    const c = buildChecklist(empty, none)
    expect(c.pendingCount).toBe(7)
    expect(c.doneCount).toBe(0)
    expect(c.totalCount).toBe(7)
    expect(c.allDone).toBe(false)
    expect(c.steps.map((s) => s.id)).toEqual([
      'whatsapp', 'payment', 'template', 'google_calendar', 'facebook',
      'instagram', 'ai_agent', 'first_post', 'team',
    ])
    expect([...ONBOARDING_STEP_IDS]).toEqual(c.steps.map((s) => s.id))
  })

  it('todo listo', () => {
    const c = buildChecklist(full, none)
    expect(c.pendingCount).toBe(0)
    expect(c.allDone).toBe(true)
    expect(c.doneCount).toBe(7)
  })

  it('descartar pasos recomendados', () => {
    const c = buildChecklist(empty, { dismissed: ['google_calendar', 'ai_agent'], confirmed: [] })
    expect(c.pendingCount).toBe(5)
    expect(c.totalCount).toBe(5)
    expect(step(c, 'google_calendar').dismissed).toBe(true)
    expect(step(c, 'ai_agent').dismissed).toBe(true)
  })

  it('ignora descartar un paso no descartable', () => {
    const c = buildChecklist(empty, { dismissed: ['whatsapp'], confirmed: [] })
    expect(step(c, 'whatsapp').dismissed).toBe(false)
    expect(c.pendingCount).toBe(7)
  })

  it('un paso done no cuenta pendiente aunque esté descartado', () => {
    const c = buildChecklist({ ...empty, googleCalendarActive: true }, { dismissed: ['google_calendar'], confirmed: [] })
    expect(c.pendingCount).toBe(6)
  })

  it('done gana sobre descartado: cuenta como hecho', () => {
    const c = buildChecklist({ ...empty, googleCalendarActive: true }, { dismissed: ['google_calendar'], confirmed: [] })
    expect(step(c, 'google_calendar').done).toBe(true)
    expect(step(c, 'google_calendar').dismissed).toBe(false)
    expect(c.doneCount).toBe(1)
    expect(c.totalCount).toBe(7)
    expect(c.pendingCount).toBe(6)
  })

  it('payment done por confirmación o por plantilla entregada', () => {
    expect(step(buildChecklist(empty, { dismissed: [], confirmed: ['payment'] }), 'payment').done).toBe(true)
    expect(step(buildChecklist({ ...empty, templateDelivered: true }, none), 'payment').done).toBe(true)
    expect(step(buildChecklist(empty, none), 'payment').done).toBe(false)
  })

  it('confirmed solo cuando el pago se confirmó a mano', () => {
    const manual = step(buildChecklist(empty, { dismissed: [], confirmed: ['payment'] }), 'payment')
    expect(manual.done).toBe(true)
    expect(manual.confirmed).toBe(true)

    const auto = step(buildChecklist({ ...empty, templateDelivered: true }, none), 'payment')
    expect(auto.done).toBe(true)
    expect(auto.confirmed).toBe(false)

    expect(step(buildChecklist(empty, none), 'payment').confirmed).toBe(false)
  })

  it('confirmed es false en pasos que no se confirman, aunque estén en prefs', () => {
    const c = buildChecklist(full, { dismissed: [], confirmed: ['payment', 'whatsapp', 'google_calendar', 'team'] })
    for (const s of c.steps) {
      expect(s.confirmed).toBe(s.id === 'payment')
    }
  })

  it('team done con más de un miembro', () => {
    expect(step(buildChecklist({ ...empty, memberCount: 2 }, none), 'team').done).toBe(true)
  })

  it('canDismiss y canConfirm', () => {
    const c = buildChecklist(empty, none)
    for (const s of c.steps) {
      expect(s.canDismiss).toBe(!['whatsapp', 'template', 'payment'].includes(s.id))
      expect(s.canConfirm).toBe(s.id === 'payment')
    }
  })

  it('href y external', () => {
    const c = buildChecklist(empty, none)
    expect(step(c, 'payment').href).toBe(WHATSAPP_MANAGER_URL)
    expect(step(c, 'payment').external).toBe(true)
    const hrefs = Object.fromEntries(c.steps.filter((s) => s.id !== 'payment').map((s) => [s.id, s.href]))
    expect(hrefs).toEqual({
      whatsapp: '/settings?tab=whatsapp',
      template: '/settings?tab=templates',
      google_calendar: '/settings?tab=google',
      facebook: '/settings?tab=social',
      instagram: '/settings?tab=social',
      ai_agent: '/agents',
      first_post: '/publicidad',
      team: '/settings?tab=members',
    })
    expect(c.steps.filter((s) => s.external).map((s) => s.id)).toEqual(['payment'])
  })
})

describe('isAllowedAction', () => {
  it.each([
    ['payment', 'confirm', true],
    ['google_calendar', 'confirm', false],
    ['whatsapp', 'dismiss', false],
    ['first_post', 'dismiss', true],
    ['team', 'restore', true],
    ['nope', 'dismiss', false],
    ['payment', 'unconfirm', true],
  ])('%s/%s -> %s', (id, action, expected) => {
    expect(isAllowedAction(id, action)).toBe(expected)
  })
})
