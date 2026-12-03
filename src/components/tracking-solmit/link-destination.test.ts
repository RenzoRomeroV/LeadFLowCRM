import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

import { linkDestination } from './format'

// Solmit's menu links are same-page anchors (href="#productos"); the site's
// tracker sends them as "https://www.solmitsac.net/#productos". Dropping the
// "#…" part showed every menu item as "/", as if it pointed to the home page.
describe('click destination label', () => {
  it('keeps the section anchor of a same-page link', () => {
    expect(linkDestination('https://www.solmitsac.net/#productos').label).toBe('/#productos')
  })

  it('shows the home page as "/"', () => {
    expect(linkDestination('https://www.solmitsac.net/').label).toBe('/')
  })

  it('hides a hash-router route, which is not a section of the page', () => {
    expect(linkDestination('https://www.solmitsac.net/AI-Native/#/Inicio').label).toBe('/AI-Native')
  })

  it('prefixes the host of a link outside the main site', () => {
    expect(linkDestination('https://koda.solmitservices.net/KODA/web').label).toBe('koda.solmitservices.net/KODA/web')
  })

  it('labels WhatsApp links and empty buttons', () => {
    expect(linkDestination('https://wa.me/51941438312').label).toBe('WhatsApp')
    expect(linkDestination(null)).toEqual({ label: '—', href: null })
  })
})

// The "most used links" table grew to every row it had and left a large
// empty area under the chart beside it; it shows 5 rows and scrolls.
describe('most used links table layout', () => {
  const src = readFileSync(join(__dirname, 'clicks-card.tsx'), 'utf8')

  it('shows 5 rows by default and scrolls the rest', () => {
    expect(src).toMatch(/VISIBLE_ROWS = 5\b/)
    expect(src).toMatch(/relative[^"]*overflow-auto[^"]*scrollbar-none/)
  })

  it('keeps the column headers visible while scrolling', () => {
    expect(src).toMatch(/<thead className="[^"]*\bsticky\b[^"]*\btop-0\b/)
  })
})
