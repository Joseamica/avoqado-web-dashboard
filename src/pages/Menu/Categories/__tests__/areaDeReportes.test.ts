/**
 * «Área» de una categoría, sólo para reportes (hz:5fad4f26:D1). Lo que protege: dos nombres que sólo difieren en mayúsculas,
 * acentos o espacios son la MISMA área, para que no convivan «Panaderia» y «Panadería».
 */
import { describe, expect, it } from 'vitest'
import { AREA_MAX, areaElegida, areaEquivalente, areasDeLasCategorias, claveDeNombre, filtrarAreas, limpiarArea } from '../areaDeReportes'

describe('claveDeNombre', () => {
  it.each([
    ['Panadería', 'panaderia'],
    ['  PANADERIA  ', 'panaderia'],
    ['Bebidas   Calientes', 'bebidas calientes'],
    ['Año Nuevo', 'ano nuevo'],
  ])('%s → %s', (nombre, clave) => {
    expect(claveDeNombre(nombre)).toBe(clave)
  })
})

describe('limpiarArea', () => {
  it('quita los espacios de sobra y conserva mayúsculas y acentos', () => {
    expect(limpiarArea('  Panadería   Dulce ')).toBe('Panadería Dulce')
  })
  it.each([[''], ['   '], [null], [undefined]])('%s = sin área', valor => {
    expect(limpiarArea(valor)).toBeNull()
  })
})

describe('areaEquivalente / areaElegida', () => {
  const existentes = ['Cafetería', 'Panadería']

  it('encuentra la que ya existe aunque cambien mayúsculas, acentos o espacios', () => {
    expect(areaEquivalente('panaderia', existentes)).toBe('Panadería')
    expect(areaEquivalente('  PANADERÍA ', existentes)).toBe('Panadería')
    expect(areaEquivalente('Barra de jugos', existentes)).toBeNull()
    expect(areaEquivalente('   ', existentes)).toBeNull()
  })

  it('lo elegido es la existente; si no hay, lo escrito ya limpio; vacío = sin área', () => {
    expect(areaElegida('cafeteria', existentes)).toBe('Cafetería')
    expect(areaElegida('  Barra  de jugos ', existentes)).toBe('Barra de jugos')
    expect(areaElegida('', existentes)).toBeNull()
  })
})

describe('areasDeLasCategorias', () => {
  it('saca las áreas de las categorías y de sus subcategorías, sin repetir y en orden alfabético', () => {
    const categorias = [
      { reportArea: 'Panadería', children: [{ reportArea: 'Cafetería', children: [{ reportArea: 'Barra' }] }] },
      { reportArea: 'panaderia' },
      { reportArea: null },
      {},
    ]
    expect(areasDeLasCategorias(categorias)).toEqual(['Barra', 'Cafetería', 'Panadería'])
  })

  it('incluye la de la ficha abierta aunque la lista aún no la traiga, sin duplicarla', () => {
    expect(areasDeLasCategorias([{ reportArea: 'Panadería' }], 'Cafetería')).toEqual(['Cafetería', 'Panadería'])
    expect(areasDeLasCategorias([{ reportArea: 'Panadería' }], 'Panadería')).toEqual(['Panadería'])
  })

  it('🔴 suma las que manda el servidor con la ficha (las de categorías eliminadas), sin repetir las equivalentes (auditoría r3)', () => {
    expect(areasDeLasCategorias([{ reportArea: 'Cafetería' }], null, 'Panadería', 'cafeteria', 'Barra')).toEqual([
      'Barra',
      'Cafetería',
      'Panadería',
    ])
  })

  it('sin lista (cargando) o sin áreas da una lista vacía', () => {
    expect(areasDeLasCategorias(undefined)).toEqual([])
    expect(areasDeLasCategorias([{ reportArea: null }, { reportArea: '  ' }])).toEqual([])
  })
})

describe('filtrarAreas', () => {
  const areas = ['Cafetería', 'Panadería']
  it('filtra por lo escrito sin importar acentos ni mayúsculas; sin texto, todas', () => {
    expect(filtrarAreas(areas, 'PANADERI')).toEqual(['Panadería'])
    expect(filtrarAreas(areas, 'ería')).toEqual(['Cafetería', 'Panadería'])
    expect(filtrarAreas(areas, '')).toEqual(areas)
    expect(filtrarAreas(areas, 'xyz')).toEqual([])
  })
})

it('el tope es el mismo del servidor: 40', () => {
  expect(AREA_MAX).toBe(40)
})
