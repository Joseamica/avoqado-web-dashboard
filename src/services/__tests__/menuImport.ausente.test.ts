import { describe, expect, it } from 'vitest'
import { adivinarMapeo, remapData, traeExistencias, transformCSVData } from '../menuImport.service'

/** Lo que hace la ventana con un archivo: adivina las columnas, las asigna y arma lo que se manda. */
const importar = (fila: Record<string, string>) => transformCSVData(remapData([fila], adivinarMapeo(Object.keys(fila))))[0].products[0]
const base = { name: 'Latte', sku: 'LAT', price: '60', category: 'Bebidas' }

describe('volver a importar el menú no borra lo que el archivo no trae (hz:274c81db:D1)', () => {
  it('sin la columna no manda costo, etiquetas, alérgenos ni descripción', () => {
    const p = importar(base)
    for (const campo of ['cost', 'tags', 'allergens', 'description']) expect(p).not.toHaveProperty(campo)
  })

  it('con la celda vacía tampoco', () => {
    const p = importar({ ...base, cost: '', tags: ' ', allergens: '', description: '  ' })
    for (const campo of ['cost', 'tags', 'allergens', 'description']) expect(p).not.toHaveProperty(campo)
  })

  it('manda los alérgenos y las etiquetas aunque el archivo no traiga costo ni modificadores', () => {
    expect(importar({ ...base, tags: 'popular| frío ', allergens: 'dairy|nuts|' })).toMatchObject({
      tags: ['popular', 'frío'],
      allergens: ['dairy', 'nuts'],
    })
    expect(importar({ ...base, Alérgenos: 'dairy' }).allergens).toEqual(['dairy'])
  })

  it('un costo en 0 sí se manda', () => {
    expect(importar({ ...base, cost: '0' }).cost).toBe(0)
  })

  it('reconoce el archivo que trae existencias, que no se importan', () => {
    expect(traeExistencias([{ ...base, current_stock: '', min_stock: '' }])).toBe(false)
    expect(traeExistencias([{ ...base, current_stock: '12' }])).toBe(true)
    expect(traeExistencias([base])).toBe(false)
  })
})
