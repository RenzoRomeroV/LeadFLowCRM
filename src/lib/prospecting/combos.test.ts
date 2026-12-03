import { describe, expect, it } from 'vitest'
import { MAX_COMBOS, buildCombos, comboQuery, estimatePages } from './combos'
import { RUBROS } from './rubros'
import { departments, districtsOf, findDistrict, provincesOf } from './ubigeo'

describe('ubigeo (archivo del usuario, 1,874 distritos)', () => {
  it('navigates department → province → districts', () => {
    expect(departments()).toHaveLength(25)
    expect(provincesOf('Lima').map((p) => p)).toContain('Lima')
    const lima = districtsOf('Lima', 'Lima')
    expect(lima).toHaveLength(43)
    expect(lima).toContainEqual({ code: '150117', name: 'Los Olivos' })
    expect(districtsOf('Nowhere', 'X')).toEqual([])
  })

  it('finds a district by its code', () => {
    expect(findDistrict('150131')).toEqual({ code: '150131', district: 'San Isidro', province: 'Lima', department: 'Lima' })
    expect(findDistrict('999999')).toBeNull()
  })
})

describe('RUBROS', () => {
  it('has around thirty short, distinct business types, no exceptions by sector', () => {
    expect(RUBROS.length).toBeGreaterThanOrEqual(28)
    expect(new Set(RUBROS).size).toBe(RUBROS.length)
    for (const r of ['restaurantes', 'cafeterías', 'clínicas dentales', 'academias', 'barberías']) expect(RUBROS).toContain(r)
    for (const r of RUBROS) expect(r.split(' ').length).toBeLessThanOrEqual(3)
  })
})

describe('buildCombos', () => {
  const codes = ['150117', '150131', '150122', '150110'] // Los Olivos, San Isidro, Miraflores, Comas

  it('crosses every rubro with every district', () => {
    const combos = buildCombos(['restaurantes', 'barberías'], codes)
    expect(combos).toHaveLength(8)
    expect(combos[0]).toEqual({ rubro: 'restaurantes', ubigeo: '150117', district: 'Los Olivos', province: 'Lima', department: 'Lima' })
  })

  it('drops unknown districts, blank or duplicated rubros, and trims', () => {
    const combos = buildCombos([' restaurantes ', 'restaurantes', '', 'x'.repeat(80)], ['150117', '000000', '150117'])
    expect(combos.map((c) => c.rubro)).toEqual(['restaurantes'])
  })

  it('never exceeds the per-search maximum', () => {
    expect(buildCombos(RUBROS, districtsOf('Lima', 'Lima').map((d) => d.code)).length).toBe(MAX_COMBOS)
  })

  it('asks Google in Spanish with district and province', () => {
    expect(comboQuery({ rubro: 'barberías', ubigeo: '150117', district: 'Los Olivos', province: 'Lima', department: 'Lima' })).toBe(
      'barberías en Los Olivos, Lima, Perú',
    )
  })

  it('estimates Google searches: one page per combo at least, three at most', () => {
    expect(estimatePages(120)).toEqual({ min: 120, max: 360 })
  })
})
