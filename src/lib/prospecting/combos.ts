/**
 * A Captador search = every chosen rubro × every chosen district. Each
 * combination is one Google query (1 to 3 pages of 20 results).
 */
import { findDistrict } from './ubigeo'

export const MAX_COMBOS = 400
const RUBRO_MIN = 2
const RUBRO_MAX = 60

export interface Combo {
  rubro: string
  ubigeo: string
  district: string
  province: string
  department: string
}

export function buildCombos(rubros: string[], ubigeos: string[]): Combo[] {
  const seen = new Set<string>()
  const cleanRubros = rubros
    .map((r) => (typeof r === 'string' ? r.trim() : ''))
    .filter((r) => r.length >= RUBRO_MIN && r.length <= RUBRO_MAX)
    .filter((r) => (seen.has(r.toLowerCase()) ? false : (seen.add(r.toLowerCase()), true)))
  const districts = [...new Set(ubigeos)].map(findDistrict).filter((d): d is NonNullable<typeof d> => d !== null)
  const combos: Combo[] = []
  for (const rubro of cleanRubros) {
    for (const d of districts) {
      if (combos.length >= MAX_COMBOS) return combos
      combos.push({ rubro, ubigeo: d.code, district: d.district, province: d.province, department: d.department })
    }
  }
  return combos
}

export function comboQuery(c: Combo): string {
  return `${c.rubro} en ${c.district}, ${c.province}, Perú`
}

/** Google page requests: at least one per combo, at most three. */
export function estimatePages(combos: number): { min: number; max: number } {
  return { min: combos, max: combos * 3 }
}
