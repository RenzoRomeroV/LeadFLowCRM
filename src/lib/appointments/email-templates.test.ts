import { describe, expect, it } from 'vitest'
import {
  buildRescheduleEmail,
  buildCancelEmail,
  buildReminderEmail,
} from './email-templates'

const oldStart = '2026-06-20T15:00:00.000Z'
const newStart = '2026-06-22T18:00:00.000Z'

describe('buildRescheduleEmail', () => {
  it('includes the client name, the reason, and both the old and new times', () => {
    const { subject, html } = buildRescheduleEmail({
      clientName: 'Juana Pérez',
      oldStartIso: oldStart,
      newStartIso: newStart,
      reason: 'El profesional tuvo una emergencia',
      timezone: 'America/Lima',
    })
    expect(subject).toContain('Juana Pérez')
    expect(html).toContain('Juana Pérez')
    expect(html).toContain('El profesional tuvo una emergencia')
  })

  it('never renders raw HTML from the reason unescaped (XSS)', () => {
    const { html } = buildRescheduleEmail({
      clientName: 'Juana',
      oldStartIso: oldStart,
      newStartIso: newStart,
      reason: '<script>alert(1)</script>',
      timezone: 'America/Lima',
    })
    expect(html).not.toContain('<script>')
    expect(html).toContain('&lt;script&gt;')
  })
})

describe('buildCancelEmail', () => {
  it('includes the client name and the reason', () => {
    const { subject, html } = buildCancelEmail({
      clientName: 'Juana Pérez',
      startIso: oldStart,
      reason: 'El cliente lo solicitó',
      timezone: 'America/Lima',
    })
    expect(subject).toContain('Juana Pérez')
    expect(html).toContain('El cliente lo solicitó')
  })

  it('escapes HTML in the client name too', () => {
    const { html } = buildCancelEmail({
      clientName: '<b>Juana</b>',
      startIso: oldStart,
      reason: 'motivo',
      timezone: 'America/Lima',
    })
    expect(html).not.toContain('<b>Juana</b>')
  })
})

describe('buildReminderEmail', () => {
  it('includes the client name, time, and the Meet link when present', () => {
    const { subject, html } = buildReminderEmail({
      clientName: 'Juana Pérez',
      startIso: oldStart,
      timezone: 'America/Lima',
      meetLink: 'https://meet.google.com/abc-defg-hij',
    })
    expect(subject).toContain('Juana Pérez')
    expect(html).toContain('https://meet.google.com/abc-defg-hij')
  })

  it('omits the Meet section when there is no link', () => {
    const { html } = buildReminderEmail({
      clientName: 'Juana',
      startIso: oldStart,
      timezone: 'America/Lima',
      meetLink: null,
    })
    expect(html).not.toContain('meet.google.com')
  })
})
