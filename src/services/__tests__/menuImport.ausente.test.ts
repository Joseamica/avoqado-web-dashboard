import { describe, expect, it } from 'vitest'
import { adivinarMapeo, remapData, traeExistencias, transformCSVData, validateCSV } from '../menuImport.service'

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

  it('reconoce las existencias aunque el encabezado venga en mayúsculas o con espacio', () => {
    expect(traeExistencias([{ ...base, CURRENT_STOCK: '5' }])).toBe(true)
    expect(traeExistencias([{ ...base, 'Min Stock': '9' }])).toBe(true)
  })

  it('una columna que sólo se parece no se toma como etiquetas ni alérgenos', () => {
    const p = importar({ ...base, contains_allergens: 'no', print_tags: 'yes' })
    expect(p).not.toHaveProperty('allergens')
    expect(p).not.toHaveProperty('tags')
  })

  it('el costo sale de «Costo» aunque antes venga otra columna parecida', () => {
    expect(importar({ ...base, shipping_cost: '99', Costo: '20' }).cost).toBe(20)
    expect(importar({ ...base, 'Cost per item': '21' }).cost).toBe(21)
  })

  it('«ninguno» quita las etiquetas y los alérgenos: en el panel no hay otra pantalla para hacerlo', () => {
    expect(importar({ ...base, tags: 'Ninguna', allergens: ' ninguno ' })).toMatchObject({ tags: [], allergens: [] })
    expect(importar({ ...base, allergens: 'none' }).allergens).toEqual([])
  })
})

describe('precio y costo del archivo: se leen completos o se dice la fila', () => {
  const errores = (extra: Record<string, string>) => {
    const fila = { ...base, ...extra }
    return validateCSV(remapData([fila], adivinarMapeo(Object.keys(fila))) as never, ((k: string) => k) as never).errors
  }

  it.each([
    ['1,234.56', 1234.56],
    ['1,500', 1500],
    ['$41.25', 41.25],
    ['41,25', 41.25],
    ['12.345', 12.345],
  ])('«%s» es %d, nunca sólo sus primeras cifras', (celda, valor) => {
    expect(errores({ price: celda, cost: celda })).toEqual([])
    expect(importar({ ...base, price: celda, cost: celda })).toMatchObject({ price: valor, cost: valor })
  })

  it.each(['41abc', '-12', 'abc'])('«%s» detiene el archivo y dice cuál fila', celda => {
    expect(errores({ cost: celda })).toEqual(['validation.fila.costo'])
    expect(errores({ price: celda })).toEqual(['validation.fila.precio'])
  })

  it('un costo con puros espacios es una celda vacía', () => {
    expect(errores({ cost: '   ' })).toEqual([])
  })
})
