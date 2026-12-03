import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The "Equipo" card showed a thick native horizontal scrollbar because the
// table (nowrap headers like "Mediana de respuesta") was wider than the card.
const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

describe('Equipo card fits its table', () => {
  it('team-card headers may wrap so the table fits the card', () => {
    const src = read('src/components/dashboard/team-card.tsx')
    expect(src).toMatch(/<TableHeader className="[^"]*\[&_th\]:whitespace-normal/)
  })

  it('long member names are truncated instead of widening the table', () => {
    const src = read('src/components/dashboard/team-card.tsx')
    expect(src).toMatch(/<span className="[^"]*max-w-\[[^\]]+\][^"]*truncate/)
  })
})

describe('table scrollbar, when a table still overflows', () => {
  it('globals.css defines a thin, subtle scrollbar-thin utility', () => {
    const css = read('src/app/globals.css')
    const start = css.indexOf('@utility scrollbar-thin')
    expect(start).toBeGreaterThan(-1)
    const block = css.slice(start, start + 500)
    expect(block).toMatch(/scrollbar-width:\s*thin/)
    expect(block).toMatch(/::-webkit-scrollbar-thumb/)
  })

  it('every Table container uses it', () => {
    const src = read('src/components/ui/table.tsx')
    expect(src).toMatch(/data-slot="table-container"\s+className="[^"]*scrollbar-thin/)
  })
})
