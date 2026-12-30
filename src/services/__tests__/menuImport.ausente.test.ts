import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  adivinarMapeo,
  columnasSinImportar,
  exportCurrentMenu,
  parseRawCSV,
  remapData,
  traeExistencias,
  transformCSVData,
  validateCSV,
} from '../menuImport.service'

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

  it('«ninguno» es una etiqueta como cualquiera: se quitan en la ficha del producto, nunca por una palabra del archivo', () => {
    expect(importar({ ...base, tags: 'ninguno', allergens: 'none' })).toMatchObject({ tags: ['ninguno'], allergens: ['none'] })
  })

  it('🔴 no adivina por parecido: el costo de envío y la descripción de SEO se quedan sin asignar', () => {
    const p = importar({ ...base, shipping_cost: '99', shipping_description: 'Urgente', 'SEO Description': 'x', product_type_note: 'y' })
    expect(p).not.toHaveProperty('cost')
    expect(p).not.toHaveProperty('description')
    expect(adivinarMapeo(['Variant Compare At Price', 'Variant Price', 'Variant SKU'])).toEqual({
      price: 'Variant Price',
      sku: 'Variant SKU',
    })
  })

  it('reconoce los nombres en español, con guion bajo y los de Square', () => {
    expect(adivinarMapeo(['Nombre', 'SKU', 'Precio', 'Categoría', 'Descripción', 'Tipo'])).toEqual({
      name: 'Nombre',
      sku: 'SKU',
      price: 'Precio',
      category: 'Categoría',
      description: 'Descripción',
      type: 'Tipo',
    })
    expect(adivinarMapeo(['product_name', 'Modifier_Groups'])).toEqual({ name: 'product_name', modifier_groups: 'Modifier_Groups' })
    expect(adivinarMapeo(['Item Name', 'Default Unit Cost'])).toEqual({ name: 'Item Name', cost: 'Default Unit Cost' })
  })
})

describe('precio y costo del archivo: se leen completos o se dice la fila', () => {
  const errores = (extra: Record<string, string>) => {
    const fila = { ...base, ...extra }
    return validateCSV(remapData([fila], adivinarMapeo(Object.keys(fila))) as never, ((k: string) => k) as never).errors
  }

  it.each([
    ['1,234.56', 1234.56],
    ['1,234,567', 1234567],
    ['$41.25', 41.25],
    ['41,25', 41.25],
    ['12.50', 12.5],
  ])('«%s» es %d, nunca sólo sus primeras cifras', (celda, valor) => {
    expect(errores({ price: celda, cost: celda })).toEqual([])
    expect(importar({ ...base, price: celda, cost: celda })).toMatchObject({ price: valor, cost: valor })
  })

  it.each(['41abc', '-12', 'abc', '12.500', '12.000', '0,500', '1234,000', '1,500', '12,000', '12.345', '0.004', '100,000,000.00'])(
    '«%s» detiene el archivo y dice cuál fila',
    celda => {
      expect(errores({ cost: celda })).toEqual(['validation.fila.costo'])
      expect(errores({ price: celda })).toEqual(['validation.fila.precio'])
    },
  )

  it('un costo con puros espacios es una celda vacía', () => {
    expect(errores({ cost: '   ' })).toEqual([])
  })

  it.each(['1,500', '1.255', 'gratis'])('el precio «%s» de un modificador también detiene el archivo', celda => {
    const extra = { modifier_groups: 'Leche:optional:false:0:1', modifiers: `Leche>Entera:0.00>Avena:${celda}` }
    expect(errores(extra)).toEqual(['validation.fila.modificador'])
  })

  it('un modificador con precio claro o sin precio pasa, y se lee completo', () => {
    const extra = { modifier_groups: 'Leche:optional:false:0:1', modifiers: 'Leche>Entera>Avena:$1,250.50' }
    expect(errores(extra)).toEqual([])
    expect(importar({ ...base, ...extra }).modifierGroups?.[0].modifiers).toEqual([
      { name: 'Entera', price: 0 },
      { name: 'Avena', price: 1250.5 },
    ])
  })
})

describe('la fila que se señala es la del archivo, aunque haya renglones vacíos', () => {
  const t = ((k: string, d?: { fila?: number; otra?: number }) => [k, d?.fila, d?.otra].filter(Boolean).join(':')) as never
  const leer = async (texto: string) => {
    const { data, filas } = await parseRawCSV(new File([texto], 'm.csv'), t)
    return validateCSV(remapData(data, adivinarMapeo(Object.keys(data[0]))), t, filas).errors
  }

  it('cuenta los renglones vacíos antes y después de los encabezados', async () => {
    expect(await leer('name,sku,price,category,cost\n\nCafé,ABC,41abc,Bar,3\n\n\nTé,ABC,12,Bar,33zzz\n')).toEqual([
      'validation.fila.precio:3',
      'validation.fila.skuRepetido:6:3',
      'validation.fila.costo:6',
    ])
    expect(await leer('\nname,sku,price,category\nCafé,ABC,41abc,Bar\n')).toEqual(['validation.fila.precio:3'])
  })

  it('una fila con columnas de más o con comillas sin cerrar también', async () => {
    await expect(leer('name,sku,price,category\n\nCafé,ABC,12\n')).rejects.toThrow('validation.fila.columnas:3')
    await expect(leer('name,sku,price,category\n\n"Café,ABC,12,Bar\n')).rejects.toThrow('validation.fila.ilegible:3')
  })
})

describe('las columnas que no se importan se dicen todas', () => {
  it('opciones sin «Familia», y grupos de modificadores sin sus modificadores: asignadas, pero no entran', () => {
    const headers = ['Item Name', 'SKU', 'Price', 'Category', 'Option Name 1', 'Option Value 1', 'modifier_groups', '']
    expect(columnasSinImportar(headers, adivinarMapeo(headers))).toEqual(['Option Name 1', 'Option Value 1', 'modifier_groups'])
  })

  it('con «Familia» y con las dos de modificadores, sí entran', () => {
    const headers = ['name', 'sku', 'price', 'category', 'Familia', 'Opción 1', 'Valor 1', 'modifier_groups', 'modifiers', 'stock']
    expect(columnasSinImportar(headers, adivinarMapeo(headers))).toEqual(['stock'])
  })
})

it('un archivo de antes o escrito a mano: el «%» de un nombre se lee tal cual', () => {
  const [grupo] = importar({
    ...base,
    modifier_groups: 'Extras 50%25:optional:true:0:3',
    modifiers: 'Extras 50%25>Leche 2%250 ml:15.00>Crema %7C:5.00',
  } as never).modifierGroups!
  expect(grupo.name).toBe('Extras 50%25')
  expect(grupo.modifiers).toEqual([
    { name: 'Leche 2%250 ml', price: 15 },
    { name: 'Crema %7C', price: 5 },
  ])
})

describe('exportar y volver a subir los modificadores', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('🔴 un nombre con dos puntos, «|», «>» o «%» conserva su nombre y su precio', () => {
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
    const grupo = {
      id: 'g1',
      name: 'Extras: pan',
      required: false,
      allowMultiple: true,
      minSelections: 0,
      maxSelections: 3,
      modifiers: [
        { name: 'Extra: 2', price: 15 },
        { name: 'Salsa: roja', price: 0 },
        { name: 'Salsa roja | verde', price: 15 },
        { name: 'Porción > 200 g', price: 15 },
        { name: 'Leche 2%', price: 5 },
        { name: 'Leche 2%250 ml', price: 5 },
      ],
    }
    const producto = { id: 'p1', name: 'Latte', sku: 'LAT', price: 60, categoryId: 'c1', modifierGroups: [{ groupId: 'g1' }] }
    exportCurrentMenu('v1', [{ id: 'c1', name: 'Bebidas' }], [producto], [grupo], 'advanced')
    const [encabezados, celdas] = partes
      .join('')
      .split('\n')
      .map(l => l.split(','))
    const fila = Object.fromEntries(encabezados.map((h, i) => [h, celdas[i]]))
    expect(validateCSV([fila] as never, ((k: string) => k) as never).errors).toEqual([])
    expect(importar(fila).modifierGroups).toEqual([
      {
        name: 'Extras: pan',
        required: false,
        allowMultiple: true,
        minSelections: 0,
        maxSelections: 3,
        modifiers: [
          { name: 'Extra: 2', price: 15 },
          { name: 'Salsa: roja', price: 0 },
          { name: 'Salsa roja | verde', price: 15 },
          { name: 'Porción > 200 g', price: 15 },
          { name: 'Leche 2%', price: 5 },
          { name: 'Leche 2%250 ml', price: 5 },
        ],
      },
    ])
  })
})
