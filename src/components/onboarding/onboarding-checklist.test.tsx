import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'

import messages from '../../../messages/es.json'
import {
  buildChecklist,
  type OnboardingChecklist,
  type OnboardingPrefs,
  type OnboardingState,
  type OnboardingStepId,
} from '@/lib/onboarding/checklist'
import { OnboardingChecklistView } from './onboarding-checklist'

const EMPTY_STATE: OnboardingState = {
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
const NO_PREFS: OnboardingPrefs = { dismissed: [], confirmed: [] }

function render(
  checklist: OnboardingChecklist,
  busyStepId: OnboardingStepId | null = null,
): string {
  return renderToStaticMarkup(
    <NextIntlClientProvider
      locale="es"
      messages={messages}
      timeZone="America/Lima"
      now={new Date('2026-11-28T12:00:00Z')}
    >
      <OnboardingChecklistView checklist={checklist} onAction={() => {}} busyStepId={busyStepId} />
    </NextIntlClientProvider>,
  )
}

/** The `<li>` of one step: everything between its opening tag and the next `</li>`. */
function stepBlock(html: string, id: OnboardingStepId): string {
  const match = new RegExp(`<li[^>]*data-step-id="${id}"[\\s\\S]*?</li>`).exec(html)
  if (!match) throw new Error(`step ${id} not rendered`)
  return match[0]
}

function anchors(html: string): string[] {
  return html.match(/<a\b[^>]*>/g) ?? []
}

const count = (html: string, text: string) => html.split(text).length - 1

const TITLES = [
  'Conecta tu WhatsApp',
  'Agrega tu método de pago en WhatsApp Manager',
  'Consigue una plantilla aprobada',
  'Conecta Google Calendar',
  'Conecta tu página de Facebook',
  'Conecta tu Instagram',
  'Activa tu agente de IA',
  'Crea tu primera publicación',
  'Invita a tu equipo',
]

describe('OnboardingChecklistView', () => {
  const empty = buildChecklist(EMPTY_STATE, NO_PREFS)

  it('renders the 9 Spanish step titles and the 3 group headings', () => {
    const html = render(empty)
    for (const title of TITLES) expect(html).toContain(title)
    expect(html).toContain(messages.Onboarding.groups.essential)
    expect(html).toContain(messages.Onboarding.groups.recommended)
    expect(html).toContain(messages.Onboarding.groups.optional)
  })

  it('renders the payment action as an external link opening a new tab', () => {
    const block = stepBlock(render(empty), 'payment')
    const link = anchors(block).find((a) =>
      a.includes('href="https://business.facebook.com/wa/manage/home/"'),
    )
    expect(link).toBeDefined()
    expect(link).toContain('target="_blank"')
    expect(link).toContain('rel="noopener noreferrer"')
  })

  it('links the google_calendar action to the Google settings tab', () => {
    const block = stepBlock(render(empty), 'google_calendar')
    expect(anchors(block).some((a) => a.includes('href="/settings?tab=google"'))).toBe(true)
  })

  it('offers "No lo uso" on google_calendar but not on whatsapp', () => {
    const html = render(empty)
    expect(stepBlock(html, 'google_calendar')).toContain('No lo uso')
    expect(stepBlock(html, 'whatsapp')).not.toContain('No lo uso')
  })

  it('offers "Ya lo hice" only on payment', () => {
    const html = render(empty)
    expect(count(html, 'Ya lo hice')).toBe(1)
    expect(stepBlock(html, 'payment')).toContain('Ya lo hice')
  })

  it('shows "Deshacer" instead of "Ya lo hice" once payment is confirmed', () => {
    const html = render(buildChecklist(EMPTY_STATE, { dismissed: [], confirmed: ['payment'] }))
    const block = stepBlock(html, 'payment')
    expect(block).toContain('Deshacer')
    expect(block).not.toContain('Ya lo hice')
  })

  it('shows neither "Ya lo hice" nor "Deshacer" when payment is done via a delivered template', () => {
    const html = render(buildChecklist({ ...EMPTY_STATE, templateDelivered: true }, NO_PREFS))
    const block = stepBlock(html, 'payment')
    expect(block).not.toContain('Deshacer')
    expect(block).not.toContain('Ya lo hice')
  })

  it('shows "Deshacer" when payment is both confirmed and auto-done', () => {
    const html = render(
      buildChecklist({ ...EMPTY_STATE, templateDelivered: true }, { dismissed: [], confirmed: ['payment'] }),
    )
    expect(stepBlock(html, 'payment')).toContain('Deshacer')
  })

  it('shows the all-done title when allDone', () => {
    const allDone = buildChecklist(
      {
        ...EMPTY_STATE,
        whatsappConnected: true,
        templateDelivered: true,
        hasApprovedTemplate: true,
        googleCalendarActive: true,
        facebookConnected: true,
        instagramConnected: true,
        aiAutoReplyOn: true,
      },
      NO_PREFS,
    )
    expect(allDone.allDone).toBe(true)
    expect(render(allDone)).toContain(messages.Onboarding.allDoneTitle)
    expect(render(empty)).not.toContain(messages.Onboarding.allDoneTitle)
  })

  it('shows "Mostrar de nuevo" on a dismissed step and moves it to the end of its group', () => {
    const html = render(buildChecklist(EMPTY_STATE, { dismissed: ['google_calendar'], confirmed: [] }))
    const block = stepBlock(html, 'google_calendar')
    expect(block).toContain('Mostrar de nuevo')
    expect(block).not.toContain('No lo uso')
    expect(html.indexOf('data-step-id="google_calendar"')).toBeGreaterThan(
      html.indexOf('data-step-id="ai_agent"'),
    )
    expect(html.indexOf('data-step-id="google_calendar"')).toBeLessThan(
      html.indexOf('data-step-id="first_post"'),
    )
  })

  it('disables the buttons of the busy step only', () => {
    const html = render(empty, 'google_calendar')
    // Match the attribute, not Tailwind's `disabled:` class prefix.
    expect(stepBlock(html, 'google_calendar')).toMatch(/<button[^>]*\sdisabled=""/)
    expect(stepBlock(html, 'facebook')).not.toMatch(/<button[^>]*\sdisabled=""/)
  })

  it('renders a progress bar with doneCount/totalCount', () => {
    const html = render(buildChecklist({ ...EMPTY_STATE, whatsappConnected: true }, NO_PREFS))
    expect(html).toContain('role="progressbar"')
    expect(html).toContain('aria-valuenow="1"')
    expect(html).toContain('aria-valuemax="7"')
  })
})
