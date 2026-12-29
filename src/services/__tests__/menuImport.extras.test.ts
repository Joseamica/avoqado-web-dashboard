/** hz:2cf27d4c:D2: el precio de cada extra es el del archivo, o el archivo se detiene y dice la fila. */
import { readFileSync } from 'node:fs'
import Papa from 'papaparse'
import { describe, expect, it, vi, afterEach } from 'vitest'
import {
  adivinarMapeo,
  conPrecioVisto,
  exportCurrentMenu,
  preciosPorCambiar,
  remapData,
  transformCSVData,
  validateCSV,
} from '../menuImport.service'

const t = (k: string, o?: Record<string, unknown>) => [k.replace('validation.fila.', ''), ...Object.values(o ?? {})].join('·')
const base = { name: 'Latte', sku: 'LAT', price: '60', category: 'Bebidas' }
type Fila = Record<string, string>
const leer = (filas: Fila[]) => remapData(filas, adivinarMapeo(Object.keys(Object.assign({}, ...filas))))
const errores = (...filas: Fila[]) => validateCSV(leer(filas.map((f, i) => ({ ...base, sku: `S${i}`, ...f }))), t as never).errors
const grupo = (nombre: string, extras: string) => ({ modifier_groups: `${nombre}:optional:false:0:1`, modifiers: `${nombre}>${extras}` })

describe('un archivo que se contradice no entra', () => {
  it('🔴 el mismo extra con dos precios: dice la fila, los dos precios y la otra fila', () => {
    expect(errores(grupo('Tamaño', 'Chico:0>Mediano:20'), grupo('Tamaño', 'Chico:0>Mediano:15'))).toEqual([
      'dosPrecios·3·Mediano·Tamaño·$15.00·$20.00·2',
    ])
  })

  it('un grupo que cambia todo dice un solo renglón por fila', () => {
    expect(errores(grupo('Tamaño', 'Mediano:20>Grande:30'), grupo('Tamaño', 'Mediano:15>Grande:25'))).toHaveLength(1)
  })

  it('con el mismo precio, o con otro nombre de grupo, pasa', () => {
    expect(errores(grupo('Tamaño', 'Mediano:20'), grupo('Tamaño', 'Mediano:20.00'), grupo('Tamaño papas', 'Mediano:15'))).toEqual([])
  })

  it('🔴 una fila con grupos y sin sus modificadores, o al revés, no los tira callado', () => {
    const { modifier_groups, modifiers } = grupo('Tamaño', 'Mediano:20')
    expect(errores({ modifier_groups, modifiers: ' ' })).toEqual(['grupoSinPareja·2·Tamaño'])
    expect(errores({ modifier_groups: '', modifiers })).toEqual(['grupoSinPareja·2·Tamaño'])
    expect(errores({ modifier_groups: '', modifiers: '' })).toEqual([])
  })

  it('una columna que el archivo no trae ya se dijo en «Asignar Columnas»: no detiene', () => {
    expect(errores({ modifier_groups: 'Tamaño:optional:false:0:1' })).toEqual([])
  })

  it('🔴 si falta el nombre del grupo en los modificadores, no se come el primero', () => {
    expect(errores({ modifier_groups: 'Tamaño:optional:false:0:1', modifiers: 'Chico:0>Mediano:20' })).toEqual([
      'grupoSinPareja·2·Tamaño',
      'grupoSinPareja·2·Chico:0',
    ])
  })

  it('el mismo grupo dos veces en una fila tampoco entra', () => {
    const { modifier_groups, modifiers } = grupo('Tamaño', 'Mediano:20')
    expect(errores({ modifier_groups: `${modifier_groups}|${modifier_groups}`, modifiers: `${modifiers}|${modifiers}` })).toEqual([
      'grupoRepetido·2·Tamaño',
    ])
  })

  it('🔴 el mismo grupo dos veces en la columna de los modificadores tampoco: ganaba el primero, callado (Codex r1 #1)', () => {
    const modifier_groups = 'Tamaño:optional:false:0:1'
    expect(errores({ modifier_groups, modifiers: 'Tamaño>Mediano:20|Tamaño>Mediano:15' })).toEqual(['grupoRepetido·2·Tamaño'])
  })

  it('🔴 un grupo sin ningún modificador se dice: «Reemplazar» apagaría los que tiene (Codex r1 #2)', () => {
    expect(errores({ modifier_groups: 'Tamaño:optional:false:0:1', modifiers: 'Tamaño>' })).toEqual(['grupoVacio·2·Tamaño'])
  })

  it('🔴 «Tamaño» y «tamaño» son dos grupos del negocio: su archivo entra, cada uno con los suyos (Codex r1 #4)', () => {
    const fila = {
      modifier_groups: 'Tamaño:optional:false:0:1|tamaño:optional:false:0:1',
      modifiers: 'Tamaño>Mediano:15|tamaño>Grande:20',
    }
    expect(errores(fila)).toEqual([])
    expect(transformCSVData(leer([{ ...base, ...fila }]))[0].products[0].modifierGroups?.map(g => g.modifiers[0].name)).toEqual([
      'Mediano',
      'Grande',
    ])
  })
})

it('🔴 cada grupo toma los modificadores de su nombre, aunque vengan en otro orden', () => {
  const [categoria] = transformCSVData(
    leer([
      {
        ...base,
        modifier_groups: 'Leche:optional:false:0:1|Tamaño:required:false:1:1',
        modifiers: 'Tamaño>Grande:20|Leche>Avena:10',
      },
    ]),
  )
  expect(categoria.products[0].modifierGroups?.map(g => [g.name, g.modifiers])).toEqual([
    ['Leche', [{ name: 'Avena', price: 10 }]],
    ['Tamaño', [{ name: 'Grande', price: 20 }]],
  ])
})

it('🔴 nuestra plantilla se puede importar: ningún extra trae dos precios', () => {
  const { data } = Papa.parse<Fila>(readFileSync('public/templates/menu-template-advanced.csv', 'utf8'), {
    header: true,
    skipEmptyLines: true,
  })
  expect(data.length).toBeGreaterThan(5)
  expect(validateCSV(leer(data), t as never).errors).toEqual([])
})

describe('los precios que van a cambiar', () => {
  const mediano = { id: 'm1', name: 'Mediano', price: '15.00', active: true }
  const tamano = { id: 'g1', name: 'Tamaño', updatedAt: '2026-12-01T00:00:00Z', modifiers: [mediano] }
  const usan = (...ids: string[]) => ids.map(id => ({ id, sku: id, modifierGroups: [{ groupId: 'g1' }] }))
  const archivo = (extras: string, ...skus: string[]) =>
    transformCSVData(leer((skus.length ? skus : ['A']).map(sku => ({ ...base, sku, ...grupo('Tamaño', extras) }))))

  it('🔴 dice el de hoy, el del archivo y cuántos productos lo usan; dos filas con el mismo extra son un cambio', () => {
    expect(preciosPorCambiar(archivo('Mediano:20>Nuevo:5', 'A', 'B'), [tamano], usan('A', 'B', 'C'))).toEqual([
      { id: 'm1', grupo: 'Tamaño', extra: 'Mediano', precio: 15, precioDelArchivo: 20, productos: 3 },
    ])
  })

  it('con el mismo precio no hay nada que decir', () => {
    expect(preciosPorCambiar(archivo('Mediano:15'), [tamano], [])).toEqual([])
  })

  it('mira el mismo grupo y el mismo extra que el SERVIDOR: el grupo más reciente y el extra vivo', () => {
    const viejo = { id: 'g0', name: 'Tamaño', updatedAt: '2026-01-01T00:00:00Z', modifiers: [{ ...mediano, id: 'm0', price: '99' }] }
    const archivado = { ...mediano, id: 'm9', price: '1', active: false }
    expect(preciosPorCambiar(archivo('Mediano:20'), [viejo, { ...tamano, modifiers: [mediano, archivado] }], [])).toMatchObject([
      { precio: 15 },
    ])
  })

  it('una variante no toca los extras de su familia: su fila no cuenta', () => {
    const [a] = usan('A')
    expect(preciosPorCambiar(archivo('Mediano:20'), [tamano], [{ ...a, productGroupId: 'fam' }])).toEqual([])
  })

  it('🔴 una fila con «Familia» que entra suelta sí cuenta: sin variantes en el plan, o si el producto ya existía suelto (Codex r1 #5)', () => {
    const fila = { ...base, ...grupo('Tamaño', 'Mediano:20'), family: 'Café' }
    const categorias = transformCSVData(leer([{ ...fila, sku: 'A' }]))
    expect(preciosPorCambiar(categorias, [tamano], [], true)).toEqual([])
    expect(preciosPorCambiar(categorias, [tamano], [], false)).toHaveLength(1)
    expect(preciosPorCambiar(categorias, [tamano], usan('A'), true)).toHaveLength(1)
  })

  it('🔴 dos opciones vivas con el mismo nombre salen las dos (Codex r1 #7)', () => {
    const otra = { ...mediano, id: 'm2', price: '18.00' }
    const categorias = archivo('Mediano:20')
    const cambios = preciosPorCambiar(categorias, [{ ...tamano, modifiers: [mediano, otra] }], [])
    expect(cambios.map(c => c.precio)).toEqual([15, 18])
    expect(conPrecioVisto(categorias, cambios)[0].products[0].modifierGroups?.[0].modifiers[0].expected).toEqual([
      { id: 'm1', price: 15 },
      { id: 'm2', price: 18 },
    ])
  })

  it('🔴 manda el precio que se vio sólo en los que cambian', () => {
    const categorias = archivo('Mediano:20>Nuevo:5')
    const enviados = conPrecioVisto(categorias, preciosPorCambiar(categorias, [tamano], []))
    expect(enviados[0].products[0].modifierGroups?.[0].modifiers).toEqual([
      { name: 'Mediano', price: 20, expected: [{ id: 'm1', price: 15 }] },
      { name: 'Nuevo', price: 5 },
    ])
  })
})

describe('exportar', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('🔴 un modificador archivado no sale en el archivo: al subirlo, volvía a la venta', async () => {
    const partes: string[] = []
    vi.stubGlobal(
      'Blob',
      class {
        constructor(p: string[]) {
          partes.push(...p)
        }
      },
    )
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined })
    const extras = [
      { name: 'Mediano', price: 12, active: false },
      { name: 'Mediano', price: 15, active: true },
    ]
    const g = { id: 'g1', name: 'Tamaño', required: false, allowMultiple: false, minSelections: 0, maxSelections: 1, modifiers: extras }
    const sinVivos = { ...g, id: 'g2', name: 'Leche', modifiers: [extras[0]] } // no ofrece nada: no va, o el archivo no volvería a entrar
    const p = { id: 'p1', name: 'Latte', sku: 'LAT', price: 60, categoryId: 'c1', modifierGroups: [{ groupId: 'g1' }, { groupId: 'g2' }] }
    await exportCurrentMenu('v1', [{ id: 'c1', name: 'Bebidas' }], [p], [g, sinVivos], 'advanced')
    const [fila] = Papa.parse<Fila>(partes.join(''), { header: true }).data
    expect(fila.modifiers).toBe('Tamaño>Mediano:15.00')
    expect(errores(fila)).toEqual([])
  })
})
