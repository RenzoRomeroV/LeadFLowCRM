import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = join(__dirname, '..', '..', '..')
const read = (p: string) => readFileSync(join(root, p), 'utf8')

const sidebar = read('src/components/layout/sidebar.tsx')
const header = read('src/components/layout/header.tsx')
const page = read('src/app/(dashboard)/prospeccion/page.tsx')
const search = read('src/components/prospeccion/search-tab.tsx')
const whatsapp = read('src/components/prospeccion/whatsapp-tab.tsx')
const calls = read('src/components/prospeccion/calls-tab.tsx')
const campaigns = read('src/components/prospeccion/campaigns-tab.tsx')
const results = read('src/components/prospeccion/results-tab.tsx')
const es = JSON.parse(read('messages/es.json'))
const en = JSON.parse(read('messages/en.json'))

function keys(obj: Record<string, unknown>, prefix = ''): string[] {
  return Object.entries(obj).flatMap(([k, v]) =>
    v && typeof v === 'object' ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  )
}

describe('Captador de Clientes module', () => {
  it('has its own menu entry, only for the Solmit account', () => {
    expect(sidebar).toMatch(/href: "\/prospeccion", labelKey: "prospeccion"[^}]*prospecting: true/)
    expect(sidebar).toMatch(/!item\.prospecting \|\| !!account\?\.leads_web_user_id/)
    expect(header).toMatch(/"\/prospeccion": "prospeccion"/)
    expect(es.Sidebar.prospeccion).toBe('Captador de Clientes')
    expect(es.Header.prospeccion).toBe('Captador de Clientes')
  })

  it('has the five tabs', () => {
    for (const tab of ['search', 'whatsapp', 'calls', 'campaigns', 'results']) {
      expect(page).toMatch(new RegExp(`<TabsTrigger value="${tab}"`))
    }
  })

  // Fase 2: rubros × distritos (ubigeo) in the background, with an estimate.
  it('searches several rubros × several districts, shows the estimate and follows the background job', () => {
    expect(search).toMatch(/RUBROS/)
    expect(search).toMatch(/districtsOf\(/)
    expect(search).toMatch(/estimatePages\(/)
    expect(search).toMatch(/body: \{ rubros[^}]*ubigeos/)
    expect(search).toMatch(/\/api\/prospecting\/search\/\$\{/)
    expect(search).not.toMatch(/maxResults/)
  })

  it('shows a guide on every tab', () => {
    for (const [src, tab] of [[search, 'search'], [whatsapp, 'whatsapp'], [calls, 'calls'], [campaigns, 'campaigns'], [results, 'results']] as const) {
      expect(src).toMatch(new RegExp(`<TabGuide tab="${tab}"`))
    }
    for (const tab of ['search', 'whatsapp', 'calls', 'campaigns', 'results']) {
      for (const s of ['s1', 's2', 's3']) expect(es.Prospeccion.guides[tab][s]).toBeTruthy()
    }
  })

  it('maps prospects by district in Results (client-only map)', () => {
    expect(results).toMatch(/districtStats\(/)
    expect(results).toMatch(/dynamic\(\(\) => import\('\.\/district-map'\), \{\s*ssr: false/)
  })

  it('loads every prospect (paged) and keeps long lists light', () => {
    expect(page).toMatch(/\.range\(/)
    for (const src of [whatsapp, calls]) {
      expect(src).toMatch(/showMore/)
      expect(src).toMatch(/districtFilter/)
    }
    // Bulk actions go in chunks the API accepts (≤ 200 ids).
    expect(whatsapp).toMatch(/BULK_CHUNK = 200/)
  })

  it('wires each tab to its API', () => {
    expect(search).toMatch(/\/api\/prospecting\/search/)
    expect(search).toMatch(/\/api\/prospecting\/usage/)
    expect(whatsapp).toMatch(/\/api\/prospecting\/prospects"/)
    expect(calls).toMatch(/\/api\/prospecting\/prospects\/\$\{[^}]+\}\/call/)
    expect(campaigns).toMatch(/\/api\/prospecting\/campaigns/)
    expect(campaigns).toMatch(/\/api\/prospecting\/settings/)
    expect(campaigns).toMatch(/paused_reason/)
    expect(results).toMatch(/summarizeResults\(/)
  })

  it('previews the exact message and exports CSV', () => {
    expect(whatsapp).toMatch(/renderTemplateBody\(/)
    expect(whatsapp).toMatch(/text\/csv/)
  })

  // The banner renders t(`pauseReasons.${reason}`): every reason the sender
  // or the quality check can write needs its text.
  it('explains every automatic pause reason', () => {
    for (const reason of [
      'quality_yellow',
      'quality_red',
      'opt_out_rate',
      'send_errors',
      'whatsapp_unavailable',
      'template_unavailable',
      'meta_restricted',
    ]) {
      expect(es.Prospeccion.settings.pauseReasons[reason]).toBeTruthy()
    }
  })

  it('shows known error codes in words and keeps discarded rows out of the call list', () => {
    for (const code of ['duplicate_phone', 'no_phone', 'missing_rating', 'missing_data', 'missing_conversation']) {
      expect(es.Prospeccion.list.errors[code]).toBeTruthy()
    }
    expect(read('src/components/prospeccion/prospect-info.tsx')).toMatch(/list\.errors|errors\./)
    expect(calls).toMatch(/"discarded"/)
  })

  // 2026-12-02 feedback: combos instead of loose chips, say why Buscar is off.
  it('picks rubros and districts in multi-select combos and explains a disabled Buscar', () => {
    expect(search).toMatch(/<MultiSelect[\s\S]*rubrosLabel[\s\S]*<MultiSelect/)
    expect(search).toMatch(/onCreate=/)
    expect(search).toMatch(/blockedReason/)
    for (const k of ['noRubros', 'noDistricts', 'capReachedHint']) expect(es.Prospeccion.search.blocked[k]).toBeTruthy()
  })

  it('lets a mobile in the call list go back to WhatsApp and labels the phone type', () => {
    expect(calls).toMatch(/action: "to_whatsapp"/)
    expect(calls).toMatch(/phone_kind === "mobile"/)
    expect(es.Prospeccion.list.errors.out_of_area).toBeTruthy()
  })

  it('previews each business with the template of its offer and explains every action', () => {
    expect(whatsapp).toMatch(/templateForOffer\(/)
    for (const k of ['approve', 'discard', 'toCalls', 'setOffer']) expect(es.Prospeccion.whatsapp.help[k]).toBeTruthy()
  })

  // Checked in production: the form let "Página web" (which says "aún no
  // tiene página web") go to the Automatización offer (businesses WITH a web).
  it('suggests the template of the chosen offer and warns about a mismatch', () => {
    expect(campaigns).toMatch(/templateForOffer\(/)
    expect(campaigns).toMatch(/templateMismatch/)
    expect(es.Prospeccion.campaigns.templateMismatch).toBeTruthy()
  })

  it('does not ask to choose fewer rubros when no search is left this month', () => {
    expect(search).toMatch(/overCap && left > 0/)
  })

  it('shows interested districts in their own color, without a scrollbar, and says when there are none', () => {
    expect(results).toMatch(/scrollbar-none/)
    expect(results).toMatch(/noInterested/)
    // Colors go in pathOptions (color/fillColor): react-leaflet ignores a
    // pathOptions.className after creation, so the bubbles stayed Leaflet blue.
    const map = read('src/components/prospeccion/district-map.tsx')
    expect(map).toMatch(/fillColor:/)
    expect(map).toMatch(/INTERESTED_COLOR/)
    expect(map).not.toMatch(/className: /)
  })

  it('has every text in Spanish and English', () => {
    expect(es.Prospeccion).toBeTruthy()
    expect(keys(es.Prospeccion).sort()).toEqual(keys(en.Prospeccion).sort())
    expect(es.Prospeccion.pageTitle).toBe('Captador de Clientes')
  })
})
