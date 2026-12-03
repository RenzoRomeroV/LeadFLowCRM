import { describe, it, expect } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  WhatsAppLogo,
  GoogleCalendarLogo,
  FacebookLogo,
  InstagramLogo,
} from './brand-icons'

const logos = [
  ['WhatsAppLogo', WhatsAppLogo],
  ['GoogleCalendarLogo', GoogleCalendarLogo],
  ['FacebookLogo', FacebookLogo],
  ['InstagramLogo', InstagramLogo],
] as const

describe('brand icons', () => {
  for (const [name, Logo] of logos) {
    it(`${name} renders an accessible svg and forwards className`, () => {
      const html = renderToStaticMarkup(
        React.createElement(Logo, { className: 'size-6 test-class' }),
      )
      expect(html.startsWith('<svg')).toBe(true)
      expect(html).toContain('role="img"')
      expect(html).toMatch(/aria-label="[^"]+"/)
      expect(html).toContain('viewBox="0 0 24 24"')
      expect(html).toContain('class="size-6 test-class"')
    })
  }

  it('uses brand colors', () => {
    expect(renderToStaticMarkup(React.createElement(WhatsAppLogo))).toContain('#25D366')
    expect(renderToStaticMarkup(React.createElement(FacebookLogo))).toContain('#0866FF')
  })
})
