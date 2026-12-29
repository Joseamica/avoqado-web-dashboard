/**
 * Exportar el menú de una sucursal e importarlo en otra (hz:b195e782:D1): las citas, las clases y los eventos entraban como comida, y
 * sin su duración. El archivo ya traía el tipo; el panel lo cambiaba por FOOD sin avisar.
 */
import Papa from 'papaparse'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PRODUCT_TYPES_CANONICAL, LEGACY_PRODUCT_TYPES } from '@/lib/product-types'
import {
  adivinarMapeo,
  exportCurrentMenu,
  parseRawCSV,
  previewCSV,
  remapData,
  resumenDeTipos,
  transformCSVData,
  validateCSV,
  type AdvancedCSVRow,
} from '@/services/menuImport.service'

const fila = (extra: Partial<AdvancedCSVRow>): AdvancedCSVRow => ({
  name: 'Corte',
  sku: 'COR-1',
  price: '350',
  category: 'Cabello',
  ...extra,
})
const productos = (rows: AdvancedCSVRow[]) => transformCSVData(rows, false).flatMap(c => c.products)
const t = (k: string, o?: Record<string, unknown>) => [k, ...Object.values(o ?? {})].join(':')
const errores = (row: Partial<AdvancedCSVRow>) => validateCSV([fila(row)], t).errors

afterEach(() => vi.unstubAllGlobals())

/** El texto del archivo que se descargaría. */
function exportar(
  products: Array<Record<string, unknown>>,
  formato: 'basic' | 'advanced',
  categorias: unknown[] = [{ id: 'c1', name: 'Cabello' }],
): string {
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
  exportCurrentMenu('v1', categorias, products, [], formato)
  return partes.join('')
}
const producto = (extra: Record<string, unknown>) => ({
  name: 'Corte',
  sku: 'COR-1',
  price: 350,
  categoryId: 'c1',
  type: 'REGULAR',
  ...extra,
})

describe('de una sucursal a otra: exportar y volver a importar', () => {
  it.each(['basic', 'advanced'] as const)('%s: cada cosa conserva su tipo y su duración', formato => {
    const csv = exportar(
      [
        producto({ sku: 'CITA', type: 'APPOINTMENTS_SERVICE', duration: 45 }),
        producto({ sku: 'CITA-SIN', type: 'APPOINTMENTS_SERVICE', duration: null }),
        // La app guarda los minutos en `durationMinutes`; la agenda lee `duration ?? durationMinutes`.
        producto({ sku: 'CLASE', type: 'CLASS', duration: null, durationMinutes: 60 }),
        producto({ sku: 'EVENTO', type: 'EVENT' }),
        producto({ sku: 'VIEJO', type: 'SERVICE', duration: 20 }),
        producto({ sku: 'SHAMPOO', type: 'REGULAR' }),
      ],
      formato,
    )
    const { data, meta } = Papa.parse<Record<string, string>>(csv, { header: true })
    const filas = remapData(data, adivinarMapeo(meta.fields!))
    expect(validateCSV(filas, t)).toEqual({ valid: true, errors: [] })
    expect(productos(filas).map(p => [p.sku, p.type, p.duration])).toEqual([
      ['CITA', 'APPOINTMENTS_SERVICE', 45],
      ['CITA-SIN', 'APPOINTMENTS_SERVICE', undefined],
      ['CLASE', 'CLASS', 60],
      ['EVENTO', 'EVENT', undefined],
      ['VIEJO', 'SERVICE', 20],
      ['SHAMPOO', 'REGULAR', undefined],
    ])
  })

  it.each(['basic', 'advanced'] as const)('%s: sin nada que se agende con duración, el archivo es el de siempre', formato => {
    expect(exportar([producto({ type: 'FOOD', durationMinutes: 10 })], formato).split('\n')[0]).not.toContain('duration')
  })
})

describe('lo que está en una subcategoría', () => {
  it.each(['basic', 'advanced'] as const)('%s: también sale en el archivo (Codex r1 #1)', formato => {
    const csv = exportar([producto({ categoryId: 'hija', sku: 'YOGA', type: 'CLASS' })], formato, [
      { id: 'c1', name: 'Bienestar', children: [{ id: 'hija', name: 'Yoga', children: [] }] },
    ])
    const { data } = Papa.parse<Record<string, string>>(csv, { header: true })
    expect(data.map(f => [f.sku, f.category])).toEqual([['YOGA', 'Yoga']])
  })
})

describe('un archivo que no se puede leer', () => {
  it('dice en qué fila y en el idioma del panel (Codex r1 #7)', async () => {
    const archivo = new File(['name,sku,price\nCorte,C-1,350\nTinte,T-1\n'], 'menu.csv')
    await expect(parseRawCSV(archivo, t)).rejects.toThrow('validation.fila.columnas:3')
    await expect(previewCSV(archivo, t)).rejects.toThrow('validation.fila.columnas:3')
  })

  it('con comillas sin cerrar señala esa fila, no la siguiente (Codex r2 #4)', async () => {
    const archivo = new File(['name,sku,price\nCorte,C-1,"350'], 'menu.csv')
    await expect(parseRawCSV(archivo, t)).rejects.toThrow(/^validation\.fila\.ilegible:2$/)
  })
})

describe('transformCSVData — tipo', () => {
  it.each([...PRODUCT_TYPES_CANONICAL, ...LEGACY_PRODUCT_TYPES])('«%s» llega tal cual', type => {
    expect(productos([fila({ type: ` ${type} ` })])[0].type).toBe(type)
  })

  it('el «Type» de Shopify es texto libre: «Event», «Class» u «Other» no son un evento, una clase ni «otro» (Codex r1 #3)', () => {
    const filas = ['Event', 'class', 'Other', 'Service', 'food'].map(type => fila({ type }))
    // Los viejos se aceptan en minúsculas, como siempre; los demás sólo como los escribe el panel.
    expect(productos(filas).map(p => p.type)).toEqual(['FOOD', 'FOOD', 'FOOD', 'SERVICE', 'FOOD'])
    expect(resumenDeTipos(filas).desconocidos.nombres).toEqual(['Event', 'class', 'Other'])
  })

  it('REGRESIÓN — sin tipo, o con uno que no existe, entra como FOOD', () => {
    expect(productos([fila({}), fila({ type: ' ' }), fila({ type: 'Blusas' })]).map(p => p.type)).toEqual(['FOOD', 'FOOD', 'FOOD'])
  })
})

describe('duración', () => {
  it('celda vacía o sin columna: no viaja (la del producto no se toca)', () => {
    for (const p of productos([fila({ type: 'CLASS' }), fila({ type: 'CLASS', duration: ' ' })])) expect(p).not.toHaveProperty('duration')
  })

  it.each(['0', '1441', '45.5', '1:00', '45 min', '-5'])(
    '«%s» se dice en la vista previa: el servidor rechazaría el archivo entero',
    duration => {
      expect(errores({ type: 'CLASS', duration })).toEqual([`validation.fila.duracion:2:${duration}`])
    },
  )

  it.each(['1', '45', ' 1440 ', '', undefined])('«%s» pasa', duration => {
    expect(errores({ type: 'CLASS', duration })).toEqual([])
  })

  it('REGRESIÓN — en lo que no se agenda no cuenta: «12 meses» de garantía no detiene el archivo ni viaja (Codex r1 #4)', () => {
    expect(errores({ duration: '12 meses' })).toEqual([])
    expect(productos([fila({ duration: '12' })])[0]).not.toHaveProperty('duration')
    expect(adivinarMapeo(['name', 'Warranty Duration'])).not.toHaveProperty('duration')
  })

  it('«Duración» y «Duration (min)» se reconocen solas', () => {
    expect(adivinarMapeo(['Nombre', 'Duración']).duration).toBe('Duración')
    expect(adivinarMapeo(['name', 'Duration (min)']).duration).toBe('Duration (min)')
  })
})

describe('resumenDeTipos — lo que dice la vista previa', () => {
  it('cuenta lo que se agenda, lo que no trae duración y los tipos que no existen', () => {
    expect(
      resumenDeTipos([
        fila({ type: 'APPOINTMENTS_SERVICE', duration: '30' }),
        fila({ type: 'CLASS' }),
        fila({ type: 'EVENT' }),
        fila({ type: 'Blusas' }),
        fila({ type: ' Blusas ' }),
        fila({ type: 'Cita' }),
        fila({ type: 'FOOD' }),
        fila({}),
      ]),
    ).toEqual({
      seAgendan: { APPOINTMENTS_SERVICE: 1, CLASS: 1, EVENT: 1 },
      citasSinDuracion: 0,
      desconocidos: { total: 3, nombres: ['Blusas', 'Cita'] },
    })
    expect(resumenDeTipos([fila({ type: 'APPOINTMENTS_SERVICE' })]).citasSinDuracion).toBe(1)
  })
})
