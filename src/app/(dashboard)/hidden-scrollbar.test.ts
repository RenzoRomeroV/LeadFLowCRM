import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The user asked to hide the scrollbar of the app's content area (and the
// sidebar menu): scrolling still works with wheel/trackpad/keyboard, only the
// bar itself is not drawn.
const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('hidden scrollbars in the dashboard', () => {
  it('globals.css defines a scrollbar-none utility for Firefox and WebKit', () => {
    const css = read('src/app/globals.css')
    const start = css.indexOf('@utility scrollbar-none')
    expect(start).toBeGreaterThan(-1)
    const block = css.slice(start, start + 200)
    expect(block).toMatch(/scrollbar-width:\s*none/)
    expect(block).toMatch(/::-webkit-scrollbar/)
  })

  it('the main content area scrolls without a visible scrollbar', () => {
    const src = read('src/app/(dashboard)/dashboard-shell.tsx')
    expect(src).toMatch(/<main className="[^"]*overflow-y-auto[^"]*scrollbar-none/)
  })

  // Absolutely positioned descendants (sr-only labels) whose nearest positioned
  // ancestor is <body> escape an overflow container that is not itself
  // positioned, stretching the document: a blank strip below the app.
  it('the main content area is the containing block of its absolute descendants', () => {
    const src = read('src/app/(dashboard)/dashboard-shell.tsx')
    expect(src).toMatch(/<main className="[^"]*\brelative\b[^"]*overflow-y-auto/)
  })

  it('Tracking Solmit inner scroll lists are positioned and hide their scrollbar', () => {
    const lists = [
      ...read('src/components/tracking-solmit/activity-card.tsx').match(/className="[^"]*overflow-y-auto[^"]*"/g)!,
      ...read('src/components/tracking-solmit/geo-card.tsx').match(/className="[^"]*overflow-y-auto[^"]*"/g)!,
    ]
    expect(lists.length).toBe(3)
    for (const cls of lists) {
      expect(cls).toMatch(/\brelative\b/)
      expect(cls).toMatch(/\bscrollbar-none\b/)
    }
  })

  it('the sidebar menu scrolls without a visible scrollbar', () => {
    const src = read('src/components/layout/sidebar.tsx')
    expect(src).toMatch(/<nav className="[^"]*overflow-y-auto[^"]*scrollbar-none/)
  })
})
