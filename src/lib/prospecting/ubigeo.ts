/**
 * Peru's ubigeo (the user's list: 25 departments, 196 provinces, 1,874
 * districts), compiled to ubigeo-peru.json with display names
 * ("San Martin de Porres"). Pure lookups; safe on client and server.
 */
import data from './ubigeo-peru.json'

interface UbigeoData {
  departments: { name: string; provinces: { name: string; districts: [string, string][] }[] }[]
}

const UBIGEO = data as UbigeoData

export interface DistrictRef {
  code: string
  district: string
  province: string
  department: string
}

const BY_CODE = new Map<string, DistrictRef>()
for (const d of UBIGEO.departments) {
  for (const p of d.provinces) {
    for (const [code, name] of p.districts) BY_CODE.set(code, { code, district: name, province: p.name, department: d.name })
  }
}

export function departments(): string[] {
  return UBIGEO.departments.map((d) => d.name)
}

export function provincesOf(department: string): string[] {
  return UBIGEO.departments.find((d) => d.name === department)?.provinces.map((p) => p.name) ?? []
}

export function districtsOf(department: string, province: string): { code: string; name: string }[] {
  const p = UBIGEO.departments.find((d) => d.name === department)?.provinces.find((x) => x.name === province)
  return p ? p.districts.map(([code, name]) => ({ code, name })) : []
}

export function findDistrict(code: string): DistrictRef | null {
  return BY_CODE.get(code) ?? null
}

const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

const BY_NAME = new Map<string, DistrictRef[]>()
for (const ref of BY_CODE.values()) {
  const key = fold(ref.district)
  BY_NAME.set(key, [...(BY_NAME.get(key) ?? []), ref])
}

const ALIASES: Record<string, string> = { 'cercado de lima': '150101' }

/**
 * The district Google wrote at the end of a business address
 * ("…, San Martín de Porres 15109"). Text Search returns neighbours of the
 * searched district, so the address is the truth. `near` breaks ties between
 * districts that share a name (same province first, then department). Plain
 * "Lima" is ambiguous (Google uses it for any district): null.
 */
export function districtFromAddress(address: string | null, near: DistrictRef | null): DistrictRef | null {
  const parts = (address ?? '').split(',').map((p) => p.trim()).filter(Boolean)
  while (parts.length && /^per[uú]$/i.test(parts.at(-1)!)) parts.pop()
  const raw = fold((parts.at(-1) ?? '').replace(/\d+/g, ' '))
  if (ALIASES[raw]) return findDistrict(ALIASES[raw]!)
  const tail = raw.replace(/ lima$/, '')
  if (!tail || tail === 'lima') return null
  const candidates = BY_NAME.get(tail) ?? []
  if (candidates.length <= 1) return candidates[0] ?? null
  return (
    candidates.find((c) => near && c.province === near.province && c.department === near.department) ??
    candidates.find((c) => near && c.department === near.department) ??
    null
  )
}
