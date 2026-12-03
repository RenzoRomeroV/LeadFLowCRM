import { describe, expect, it } from 'vitest'
import { districtFromAddress, findDistrict } from './ubigeo'

const OLIVOS = findDistrict('150117')!
const ISIDRO = findDistrict('150131')!

describe('districtFromAddress', () => {
  it('reads the district Google puts at the end of the address', () => {
    expect(districtFromAddress('Platinos Mz G Lt. 1, San Martín de Porres 15109', OLIVOS)).toMatchObject({
      code: '150135',
      district: 'San Martin de Porres',
    })
    expect(districtFromAddress('Av. Juan Pardo de Zela 308, Lince 15046', ISIDRO)?.code).toBe('150116')
  })

  it('prefers the district of the searched province when the name repeats elsewhere', () => {
    // "Independencia" also exists outside Lima.
    expect(districtFromAddress('Av. Túpac Amaru 100, Independencia 15311', OLIVOS)?.code).toBe('150112')
  })

  it('finds a district of a neighbouring department (Callao)', () => {
    expect(districtFromAddress('Av. los Dominicos 490, Callao 07036', OLIVOS)?.code).toBe('070101')
  })

  it('ignores a trailing "LIMA" / "Perú" and reads Cercado de Lima', () => {
    expect(districtFromAddress('Av. Túpac Amaru 951, Comas LIMA 15311', OLIVOS)?.code).toBe('150110')
    expect(districtFromAddress('C. 13, Los Olivos 15307, Perú', ISIDRO)?.code).toBe('150117')
    expect(districtFromAddress('Jr. Cusco 200, Cercado de Lima 15001', OLIVOS)?.code).toBe('150101')
  })

  it('returns null when the address only says "Lima" or names no known district', () => {
    expect(districtFromAddress('Av. las Begonias 415, Lima 15046', ISIDRO)).toBeNull()
    expect(districtFromAddress('Calle Falsa 123, Argentina', ISIDRO)).toBeNull()
    expect(districtFromAddress(null, ISIDRO)).toBeNull()
    expect(districtFromAddress('', null)).toBeNull()
  })
})
