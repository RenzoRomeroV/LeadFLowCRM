import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CHANNELS } from '@/lib/publicidad/ranking'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

const page = read('src/app/(dashboard)/publicidad/page.tsx')
const view = read('src/components/publicidad/ranking-view.tsx')
const es = JSON.parse(read('messages/es.json'))
const en = JSON.parse(read('messages/en.json'))

// 2026-12-03: "which post and which network sells the most, and when".
describe('Publicidad Ranking tab', () => {
  it('is its own tab in Publicidad', () => {
    expect(page).toMatch(/<TabsTrigger value="ranking"/)
    expect(page).toMatch(/<RankingView \/>/)
  })

  it('loads the ranking for the chosen period', () => {
    expect(view).toMatch(/\/api\/publicidad\/ranking\?/)
    expect(view).toMatch(/periodRange\(/)
    for (const p of ['month', 'lastMonth', 'days90', 'all']) {
      expect(es.Publicidad.ranking.periods[p]).toBeTruthy()
      expect(en.Publicidad.ranking.periods[p]).toBeTruthy()
    }
  })

  it('shows a podium of the top 3, a chart per network and the full list with dates', () => {
    expect(view).toMatch(/slice\(0, 3\)/)
    expect(view).toMatch(/<BarChart/)
    expect(view).toMatch(/byChannel/)
    expect(view).toMatch(/firstLeadAt/)
    expect(view).toMatch(/lastLeadAt/)
  })

  // Like a real podium: 2nd · 1st · 3rd, gold/silver/bronze trophies, the
  // winner's step the tallest.
  it('draws the top 3 as a podium with trophies', () => {
    expect(view).toMatch(/PODIUM_ORDER = \[1, 0, 2\]/)
    expect(view).toMatch(/<Trophy/)
    for (const level of ['gold', 'silver', 'bronze']) expect(view).toMatch(new RegExp(`${level}:`))
    for (const k of ['gold', 'silver', 'bronze']) {
      expect(es.Publicidad.ranking.levels[k]).toBeTruthy()
      expect(en.Publicidad.ranking.levels[k]).toBeTruthy()
    }
  })

  it('names every network in Spanish and English', () => {
    for (const c of CHANNELS) {
      expect(es.Publicidad.ranking.channels[c], c).toBeTruthy()
      expect(en.Publicidad.ranking.channels[c], c).toBeTruthy()
    }
    expect(es.Publicidad.tabs.ranking).toBe('Ranking')
  })
})
