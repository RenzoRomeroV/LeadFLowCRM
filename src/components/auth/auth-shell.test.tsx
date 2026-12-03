import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import messages from '../../../messages/es.json'
import { AuthShell } from './auth-shell'

function render() {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="es" messages={messages} timeZone="America/Lima">
      <AuthShell>
        <p>contenido-del-formulario</p>
      </AuthShell>
    </NextIntlClientProvider>,
  )
}

describe('AuthShell', () => {
  it('renders the form children inside the light-forced panel', () => {
    const html = render()
    expect(html).toContain('contenido-del-formulario')
    // The form panel must stay light even when the app is in dark mode,
    // and use the LeadFlow accent (not the app theme accent).
    expect(html).toContain('force-light')
    expect(html).toContain('auth-brand')
  })

  it('shows the LeadFlow brand panel: team photo, logo and headline', () => {
    const html = render()
    expect(html).toContain('login-team.jpg')
    expect(html).toContain('alt="LeadFlow"')
    expect(html).toContain('Automatiza tu prospección con inteligencia.')
    expect(html).toContain('CRM impulsado por IA')
  })

  it('puts the form panel on the left and the photo on the right', () => {
    const html = render()
    // DOM order = visual order in the grid (and form h1 before brand h2).
    // (The image name can't be used: React hoists its <link rel=preload> to the top.)
    expect(html.indexOf('contenido-del-formulario')).toBeLessThan(
      html.indexOf('Automatiza tu prospección con inteligencia.'),
    )
    // Narrow fixed-width form column; the photo takes the rest of the screen.
    expect(html).toContain('lg:grid-cols-[30rem_1fr]')
  })

  it('puts the brand logo in the top-right corner of the photo', () => {
    const html = render()
    expect(html).toMatch(/<img[^>]*alt="LeadFlow"[^>]*class="[^"]*self-end/)
  })

  it('shows the Solmit logo at the top-left of the white form panel, above the form', () => {
    const html = render()
    const logo = html.indexOf('alt="Solmit"')
    expect(logo).toBeGreaterThan(html.indexOf('force-light'))
    expect(logo).toBeLessThan(html.indexOf('contenido-del-formulario'))
    expect(html).not.toContain('Desarrollado por')
  })

  it('shows the copyright with the current year, owned by Solmit S.A.C.', () => {
    const html = render()
    expect(html).toContain(
      `© ${new Date().getFullYear()} LeadFlow, un producto de Solmit S.A.C. Todos los derechos reservados.`,
    )
  })
})
