/**
 * Importación del menú — columna «Marca» (hz:5fad4f26:D18). La plantilla en español dice «Marca» y Shopify trae la marca en «Vendor».
 * Celda vacía = la marca del producto no se toca (el servidor tampoco la toca si no llega).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { adivinarMapeo, exportCurrentMenu, transformCSVData, type AdvancedCSVRow } from '@/services/menuImport.service'

const fila = (extra: Partial<AdvancedCSVRow>): AdvancedCSVRow => ({
  name: 'Papas 45 g',
  sku: 'SAB-45',
  price: '20',
  category: 'Botanas',
  ...extra,
})
const productos = (rows: AdvancedCSVRow[]) => transformCSVData(rows).flatMap(c => c.products)

describe('adivinarMapeo — Marca', () => {
  it('«Marca» (plantilla en español), «Brand» y «Vendor» (Shopify) van a la marca', () => {
    expect(adivinarMapeo(['Nombre', 'SKU', 'Marca']).brand).toBe('Marca')
    expect(adivinarMapeo(['Title', 'Variant SKU', 'Brand']).brand).toBe('Brand')
    expect(adivinarMapeo(['Handle', 'Title', 'Vendor', 'Variant Price']).brand).toBe('Vendor')
  })

  it('🔴 «Brand» o «Marca» GANAN a «Vendor» aunque «Vendor» venga antes; «Vendor» sólo de respaldo (Codex D18 #7)', () => {
    expect(adivinarMapeo(['Handle', 'Vendor', 'Brand']).brand).toBe('Brand')
    expect(adivinarMapeo(['Vendor', 'Marca']).brand).toBe('Marca')
    expect(adivinarMapeo(['Vendor', 'Title']).brand).toBe('Vendor')
  })

  it('🔴 un encabezado sólo PARECIDO («brand_notes») no se preselecciona: queda para elegirlo a mano (Codex D18 #7)', () => {
    expect(adivinarMapeo(['name', 'sku', 'brand_notes']).brand).toBeUndefined()
  })

  it('REGRESIÓN — sin columna de marca no se asigna ninguna', () => {
    expect(adivinarMapeo(['name', 'sku', 'price', 'category', 'cost']).brand).toBeUndefined()
  })
})

describe('transformCSVData — Marca', () => {
  it('viaja limpia, en básico y en avanzado', () => {
    expect(productos([fila({ brand: '  Sabritas   ' })])[0].brand).toBe('Sabritas')
    expect(productos([fila({ brand: 'Coca  Cola' })])[0].brand).toBe('Coca Cola')
  })

  it('celda vacía o sin columna: no viaja `brand` (la marca del producto no se toca)', () => {
    const [vacia, sinColumna] = productos([fila({ brand: '   ' }), fila({ sku: 'X' })])
    expect(vacia).not.toHaveProperty('brand')
    expect(sinColumna).not.toHaveProperty('brand')
  })
})

describe('exportCurrentMenu (avanzado) — la columna «brand» no sale como fórmula (Codex D18 #8)', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** El texto del archivo que se descargaría. */
  function exportar(products: Array<Record<string, unknown>>, veCostos?: boolean): string {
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
    exportCurrentMenu('v1', [{ id: 'c1', name: 'Botanas' }], products, [], 'advanced', null, veCostos)
    return partes.join('')
  }
  const producto = (brand: string) => ({ id: 'p1', name: 'Papas', sku: 'SAB-45', price: 20, categoryId: 'c1', brand })

  it.each(['=HYPERLINK("http://x")', '+52', '-Marca', '@SUMA', '\tMarca', '\rMarca'])('«%s» sale con apóstrofo delante', marca => {
    const lineas = exportar([producto(marca)]).split('\n')
    const ultima = lineas[1].split(',').pop()!.replace(/^"|"$/g, '').replace(/""/g, '"')
    expect(ultima.startsWith("'")).toBe(true)
    expect(ultima.slice(1)).toBe(marca)
  })

  it('una marca normal y el precio salen igual que siempre', () => {
    const lineas = exportar([producto('Sabritas')]).split('\n')
    expect(lineas[1]).toMatch(/^Papas,SAB-45,20\.00,/)
    expect(lineas[1].endsWith(',Sabritas')).toBe(true)
  })

  it('sin ver costos (hz:e255fb63:D1) el archivo no trae la columna `cost`: vacía parecería que nadie lo capturó', () => {
    const p = { ...producto('Sabritas'), cost: '8' }
    expect(exportar([p]).split('\n')[0]).toContain('price,cost,category')
    const [titulos, renglon] = exportar([p], false).split('\n')
    expect(titulos).toContain('price,category')
    expect(renglon).toMatch(/^Papas,SAB-45,20\.00,Botanas,/)
  })

  it('re-importar el archivo devuelve la marca SIN el apóstrofo', () => {
    expect(productos([fila({ brand: "'=Marca" })])[0].brand).toBe('=Marca')
    expect(productos([fila({ brand: "'Sabritas" })])[0].brand).toBe("'Sabritas")
  })
})
