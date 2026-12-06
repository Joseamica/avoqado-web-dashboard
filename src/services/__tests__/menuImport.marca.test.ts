/**
 * Importación del menú — columna «Marca» (hz:5fad4f26:D18). La plantilla en español dice «Marca» y Shopify trae la marca en «Vendor».
 * Celda vacía = la marca del producto no se toca (el servidor tampoco la toca si no llega).
 */
import { describe, expect, it } from 'vitest'
import { adivinarMapeo, transformCSVData, type AdvancedCSVRow } from '@/services/menuImport.service'

const fila = (extra: Partial<AdvancedCSVRow>): AdvancedCSVRow => ({
  name: 'Papas 45 g',
  sku: 'SAB-45',
  price: '20',
  category: 'Botanas',
  ...extra,
})
const productos = (rows: AdvancedCSVRow[], avanzado = false) => transformCSVData(rows, avanzado).flatMap(c => c.products)

describe('adivinarMapeo — Marca', () => {
  it('«Marca» (plantilla en español), «Brand» y «Vendor» (Shopify) van a la marca', () => {
    expect(adivinarMapeo(['Nombre', 'SKU', 'Marca']).brand).toBe('Marca')
    expect(adivinarMapeo(['Title', 'Variant SKU', 'Brand']).brand).toBe('Brand')
    expect(adivinarMapeo(['Handle', 'Title', 'Vendor', 'Variant Price']).brand).toBe('Vendor')
  })

  it('REGRESIÓN — sin columna de marca no se asigna ninguna', () => {
    expect(adivinarMapeo(['name', 'sku', 'price', 'category', 'cost']).brand).toBeUndefined()
  })
})

describe('transformCSVData — Marca', () => {
  it('viaja limpia, en básico y en avanzado', () => {
    expect(productos([fila({ brand: '  Sabritas   ' })])[0].brand).toBe('Sabritas')
    expect(productos([fila({ brand: 'Coca  Cola' })], true)[0].brand).toBe('Coca Cola')
  })

  it('celda vacía o sin columna: no viaja `brand` (la marca del producto no se toca)', () => {
    const [vacia, sinColumna] = productos([fila({ brand: '   ' }), fila({ sku: 'X' })])
    expect(vacia).not.toHaveProperty('brand')
    expect(sinColumna).not.toHaveProperty('brand')
  })
})
