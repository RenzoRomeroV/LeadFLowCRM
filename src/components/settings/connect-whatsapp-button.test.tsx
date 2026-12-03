import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { NextIntlClientProvider } from 'next-intl'
import messages from '../../../messages/es.json'

// QUICK_CONNECT_AVAILABLE is read once at module load (Next inlines the
// NEXT_PUBLIC_* values at build time), so each case re-imports the module
// after stubbing the environment.
async function renderButton(hasExistingConnection = false) {
  vi.resetModules()
  const mod = await import('./connect-whatsapp-button')
  const html = renderToStaticMarkup(
    <NextIntlClientProvider locale="es" messages={messages}>
      <mod.ConnectWhatsAppButton
        onConnected={() => {}}
        hasExistingConnection={hasExistingConnection}
      />
    </NextIntlClientProvider>,
  )
  return { html, available: mod.QUICK_CONNECT_AVAILABLE }
}

// The first import transforms the component and its UI deps, which can take
// several seconds while the full suite loads the machine. Warm it once;
// resetModules keeps Vite's transform cache, so re-imports are fast.
beforeAll(async () => {
  await import('./connect-whatsapp-button')
}, 60000)

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('ConnectWhatsAppButton', { timeout: 20000 }, () => {
  it('renders nothing when the NEXT_PUBLIC_* variables are missing', async () => {
    vi.stubEnv('NEXT_PUBLIC_META_APP_ID', '')
    vi.stubEnv('NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID', '')
    const { html, available } = await renderButton()
    expect(available).toBe(false)
    expect(html).toBe('')
  })

  it('renders nothing when only one of the two variables is set', async () => {
    vi.stubEnv('NEXT_PUBLIC_META_APP_ID', '123')
    vi.stubEnv('NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID', '')
    const { html, available } = await renderButton()
    expect(available).toBe(false)
    expect(html).toBe('')
  })

  it('renders the idle one-click button when both variables are set', async () => {
    vi.stubEnv('NEXT_PUBLIC_META_APP_ID', '123')
    vi.stubEnv('NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID', '456')
    const { html, available } = await renderButton()
    expect(available).toBe(true)
    expect(html).toContain('Conectar WhatsApp')
    expect(html).toContain('Conectar con un clic')
    expect(html).not.toContain('Conectando')
    expect(html).not.toContain('Ya hay un número conectado')
  })

  it('keeps the button disabled until the Meta SDK has loaded', async () => {
    // Server render: the preload effect has not run, so the SDK is not
    // ready yet. The click must be able to call FB.login synchronously,
    // so the button cannot be clickable before then.
    vi.stubEnv('NEXT_PUBLIC_META_APP_ID', '123')
    vi.stubEnv('NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID', '456')
    const { html } = await renderButton()
    const button = html.match(/<button[^>]*>/)?.[0] ?? ''
    expect(button).toMatch(/\sdisabled(=""|\s|>)/)
  })

  it('shows the replace-connection warning while idle when a number is already connected', async () => {
    vi.stubEnv('NEXT_PUBLIC_META_APP_ID', '123')
    vi.stubEnv('NEXT_PUBLIC_META_WHATSAPP_CONFIG_ID', '456')
    const { html } = await renderButton(true)
    expect(html).toContain('Ya hay un número conectado')
  })
})

describe('quick-connect flow guards', () => {
  it('the flow is active while connecting, choosing a number, entering a PIN or submitting', async () => {
    const { isQuickFlowActive } = await import('./connect-whatsapp-button')
    expect(isQuickFlowActive('connecting', false)).toBe(true)
    expect(isQuickFlowActive('choosing', false)).toBe(true)
    expect(isQuickFlowActive('pin', false)).toBe(true)
    expect(isQuickFlowActive('idle', true)).toBe(true)
    expect(isQuickFlowActive('idle', false)).toBe(false)
    expect(isQuickFlowActive('done', false)).toBe(false)
  })

  it('the main button cannot start a new flow while choosing or in the PIN step', async () => {
    const { canStartQuickConnect } = await import('./connect-whatsapp-button')
    expect(canStartQuickConnect('choosing', false, true)).toBe(false)
    expect(canStartQuickConnect('pin', false, true)).toBe(false)
    expect(canStartQuickConnect('connecting', false, true)).toBe(false)
    expect(canStartQuickConnect('idle', false, false)).toBe(false)
    expect(canStartQuickConnect('idle', false, true)).toBe(true)
    expect(canStartQuickConnect('done', false, true)).toBe(true)
  })
})
