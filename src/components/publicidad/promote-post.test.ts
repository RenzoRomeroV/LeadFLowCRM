import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

const library = read('src/components/publicidad/post-library.tsx')
const dialog = read('src/components/publicidad/promote-post-dialog.tsx')
const insights = read('src/components/publicidad/post-insights-dialog.tsx')
const es = JSON.parse(read('messages/es.json'))
const en = JSON.parse(read('messages/en.json'))

// 2026-12-03: until Meta approves the ads permissions, the boost happens on
// Facebook; LeadFlow opens it, records the spend and shows the results.
describe('Promocionar a published post', () => {
  it('shows a Promocionar button on published posts that opens the dialog', () => {
    expect(library).toMatch(/<PromotePostDialog/)
    expect(library).toMatch(/setPromotePost\(p\)/)
    expect(library).toMatch(/t\("promote"\)/)
  })

  it('opens the post on Facebook (or the Meta ad center) in a new tab', () => {
    expect(dialog).toMatch(/facebookPostUrl\(/)
    expect(dialog).toMatch(/AD_CENTER_URL/)
    expect(dialog).toMatch(/target="_blank"/)
    expect(dialog).toMatch(/rel="noopener noreferrer"/)
  })

  it('records the spend under the post key Rendimiento uses (admins only)', () => {
    expect(dialog).toMatch(/postAdKey\(/)
    expect(dialog).toMatch(/\/api\/publicidad\/ad-spend/)
    expect(dialog).toMatch(/method: "PATCH"/)
    expect(dialog).toMatch(/useCan\("edit-settings"\)/)
  })

  it('explains the steps, the WhatsApp destination and where results show up', () => {
    for (const k of ['title', 'intro', 's1', 's2', 's3', 's4', 'whatsappTip', 'openFacebook', 'openAdCenter', 'spendLabel', 'spendHint', 'save', 'saved', 'resultsHint', 'adminOnly']) {
      expect(es.Publicidad.promote[k], k).toBeTruthy()
      expect(en.Publicidad.promote[k], k).toBeTruthy()
    }
    expect(es.Publicidad.library.promote).toBeTruthy()
    expect(en.Publicidad.library.promote).toBeTruthy()
  })

  it('says why the statistics are empty when Meta reports none', () => {
    expect(insights).toMatch(/needsPermission/)
    expect(es.Publicidad.insights.needsPermission).toBeTruthy()
    expect(en.Publicidad.insights.needsPermission).toBeTruthy()
  })

  // 2026-12-03: Facebook now reports views, reach, reactions, comments and
  // shares (Meta retired "engaged users").
  it('shows Facebook reactions, comments and shares', () => {
    expect(insights).not.toMatch(/engagedUsers/)
    for (const field of ['reactions', 'comments', 'shares']) {
      expect(insights).toMatch(new RegExp(`data\\.facebook\\.${field}`))
    }
    for (const k of ['views', 'reactions', 'comments', 'shares']) {
      expect(es.Publicidad.insights[k], k).toBeTruthy()
      expect(en.Publicidad.insights[k], k).toBeTruthy()
    }
  })
})
