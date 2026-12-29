// src/services/menuImport.service.ts

import api from '@/api'
import { hoyParaArchivo } from '@/lib/diasDeNegocio'
import Papa from 'papaparse'
import { quitarEscapeCsv, textoSeguroCsv } from '@/utils/textoSeguroCsv'
import { LEGACY_PRODUCT_TYPES, PRODUCT_TYPES_CANONICAL } from '@/lib/product-types'
import type { ProductType } from '@/services/inventory.service'
import { leerImporte, leerNumero } from '@/utils/leerNumero'

/** Los tipos que guarda el server: los de hoy y los viejos. */
type TipoDeProducto = ProductType | (typeof LEGACY_PRODUCT_TYPES)[number]
const TIPOS: readonly string[] = [...PRODUCT_TYPES_CANONICAL, ...LEGACY_PRODUCT_TYPES]
/** Lo que entra a la agenda (hz:b195e782:D1). */
const SE_AGENDAN = ['APPOINTMENTS_SERVICE', 'CLASS', 'EVENT'] as const
/** `SERVICE` es el tipo viejo, que también se puede reservar. */
const CON_DURACION: readonly string[] = [...SE_AGENDAN, 'SERVICE']
/**
 * El tipo de una fila; `null` = trae uno que no existe. Sin tipo es comida, como siempre. Los viejos se aceptan en minúsculas, como siempre;
 * los demás sólo tal como los escribe el panel: el «Event» de un archivo de Shopify es texto libre y no un evento de la agenda.
 */
const tipoDeLaFila = (type?: string): TipoDeProducto | null => {
  const tipo = type?.trim() || 'FOOD'
  if (TIPOS.includes(tipo)) return tipo as TipoDeProducto
  return (LEGACY_PRODUCT_TYPES as readonly string[]).includes(tipo.toUpperCase()) ? (tipo.toUpperCase() as TipoDeProducto) : null
}
/** Los minutos de una fila que se agenda; en cualquier otra, una «duración» (de garantía, de una vela) no cuenta. */
const duracionDeLaFila = (row: { type?: string; duration?: string }): string =>
  CON_DURACION.includes(tipoDeLaFila(row.type) ?? '') ? (row.duration?.trim() ?? '') : ''

type Traductor = (clave: string, datos?: Record<string, unknown>) => string
/** Por qué no se pudo leer el archivo, en el idioma del panel. */
const errorDeLectura = (errores: Papa.ParseError[], t: Traductor) =>
  new Error(
    errores
      .slice(0, 5)
      .map(e =>
        e.row === undefined
          ? t('validation.ilegible')
          : // Papa cuenta el encabezado en los errores de comillas, y en los de columnas no.
            e.type === 'FieldMismatch'
            ? t('validation.fila.columnas', { fila: e.row + 2 })
            : t('validation.fila.ilegible', { fila: e.row + 1 }),
      )
      .join(' '),
  )

export interface BasicCSVRow {
  name: string
  sku: string
  price: string
  category: string
  description?: string
  type?: string
  /** Minutos de la cita, la clase o el evento. */
  duration?: string
}

export interface AdvancedCSVRow extends BasicCSVRow {
  cost?: string
  /** Marca del producto (hz:5fad4f26:D18): «Marca» en la plantilla, «Vendor» en Shopify. */
  brand?: string
  tags?: string
  allergens?: string
  track_inventory?: string
  unit?: string
  current_stock?: string
  min_stock?: string
  modifier_groups?: string
  modifiers?: string
  // Variantes (bloque 5, V8): la familia de la fila y hasta 3 opciones.
  family?: string
  option1Name?: string
  option1Value?: string
  option2Name?: string
  option2Value?: string
  option3Name?: string
  option3Value?: string
}

export interface ParsedCategory {
  name: string
  slug: string
  products: ParsedProduct[]
}

export interface ParsedProduct {
  name: string
  sku: string
  price: number
  cost?: number
  description?: string
  /** Marca (hz:5fad4f26:D18). Sin valor = la marca del producto no se toca. */
  brand?: string
  type: TipoDeProducto
  /** Minutos. Sin valor = la duración del producto no se toca. */
  duration?: number
  tags?: string[]
  allergens?: string[]
  modifierGroups?: ParsedModifierGroup[]
  /** Con PRODUCT_VARIANTS la fila es una variante de esta familia; sin el plan, el server la ignora y la fila entra suelta. */
  family?: { name: string; options: Array<{ name: string; value: string }> }
}

export interface ParsedModifierGroup {
  name: string
  required: boolean
  allowMultiple: boolean
  minSelections: number
  maxSelections: number | null
  modifiers: ParsedModifier[]
}

export interface ParsedModifier {
  name: string
  price: number
}

/** El server manda hasta 50 ejemplos con el total (el «reemplazar» con una fila mala responde 400 con lo mismo en `details`). */
export interface FilasDeFamiliaRechazadas {
  total: number
  ejemplos: Array<{ sku: string; name: string; motivo: string }>
}

export interface ImportResult {
  success: boolean
  message: string
  stats?: {
    categories: number
    products: number
    modifierGroups: number
    modifiers: number
    // Variantes (bloque 5): opcionales, un server viejo no los manda.
    familiasCreadas?: number
    tallasEnFamilias?: number
    filasConFamiliaSinPlan?: number
    sueltosQueYaExistian?: number
    variantesDeFamiliaReemplazada?: number
    filasDeFamiliaRechazadas?: FilasDeFamiliaRechazadas
  }
  errors?: string[]
}

export const CONTADORES_DE_FAMILIA = [
  'familiasCreadas',
  'tallasEnFamilias',
  'filasConFamiliaSinPlan',
  'sueltosQueYaExistian',
  'variantesDeFamiliaReemplazada',
] as const

/** Variantes (bloque 5): ¿el import tocó familias? Sin nada de familia, el diálogo cierra con el aviso de siempre. */
export const tieneFamilias = (stats?: ImportResult['stats']) =>
  !!stats && (CONTADORES_DE_FAMILIA.some(k => (stats[k] ?? 0) > 0) || (stats.filasDeFamiliaRechazadas?.total ?? 0) > 0)

/**
 * Parse CSV file and return structured data
 */
export function parseCSV(file: File): Promise<{ data: AdvancedCSVRow[]; isAdvanced: boolean }> {
  return new Promise((resolve, reject) => {
    Papa.parse<AdvancedCSVRow>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header: string) => header.trim(),
      complete: results => {
        if (results.errors.length > 0) {
          reject(new Error(`CSV parsing errors: ${results.errors.map(e => e.message).join(', ')}`))
          return
        }

        if (!results.data || results.data.length === 0) {
          reject(new Error('CSV file is empty'))
          return
        }

        // Detect if it's advanced or basic template
        const firstRow = results.data[0]
        const isAdvanced = 'modifier_groups' in firstRow || 'modifiers' in firstRow || 'cost' in firstRow

        resolve({ data: results.data, isAdvanced })
      },
      error: error => {
        reject(new Error(`Failed to parse CSV: ${error.message}`))
      },
    })
  })
}

/**
 * Parse CSV strictly for preview/mapping purposes
 */
export function previewCSV(file: File, t: Traductor): Promise<{ headers: string[]; data: any[] }> {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      preview: 5, // Only read first 5 rows for preview
      skipEmptyLines: true,
      transformHeader: (header: string) => header.trim(),
      complete: results => {
        if (results.errors.length > 0) {
          reject(errorDeLectura(results.errors, t))
          return
        }
        if (!results.meta.fields) {
          reject(new Error(t('validation.ilegible')))
          return
        }
        resolve({ headers: results.meta.fields, data: results.data })
      },
      error: () => {
        reject(new Error(t('validation.ilegible')))
      },
    })
  })
}

/**
 * Full parse of raw CSV data
 */
export function parseRawCSV(file: File, t: Traductor): Promise<any[]> {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header: string) => header.trim(),
      complete: results => {
        if (results.errors.length > 0) {
          reject(errorDeLectura(results.errors, t))
          return
        }
        resolve(results.data)
      },
      error: () => {
        reject(new Error(t('validation.ilegible')))
      },
    })
  })
}

/** Precio o costo de una celda, completo o `null`: `parseFloat('1,234.56')` daba 1 sin avisar (hz:274c81db:D1). */
const dineroDeLaCelda = (celda: string) => leerImporte(celda) ?? leerNumero(celda)

export const SYSTEM_FIELDS = [
  { key: 'name', label: 'Product Name', required: true, description: 'The name of the item' },
  { key: 'sku', label: 'SKU', required: true, description: 'Unique identifier code' },
  { key: 'price', label: 'Price', required: true, description: 'Selling price' },
  { key: 'category', label: 'Category', required: true, description: 'Menu category' },
  { key: 'description', label: 'Description', required: false, description: 'Item details' },
  { key: 'type', label: 'Type', required: false, description: 'FOOD, REGULAR, APPOINTMENTS_SERVICE, CLASS, etc.' },
  { key: 'duration', label: 'Duration', required: false, description: 'Minutes, for appointments and classes' },
  { key: 'cost', label: 'Cost', required: false, description: 'Item cost' },
  { key: 'brand', label: 'Brand', required: false, description: 'Product brand, e.g. Sabritas (not the supplier)' },
  { key: 'tags', label: 'Tags', required: false, description: 'Pipe separated tags' },
  { key: 'allergens', label: 'Allergens', required: false, description: 'Pipe separated allergens' },
  { key: 'modifier_groups', label: 'Modifier Groups', required: false, description: 'Complex modifier string' },
  { key: 'modifiers', label: 'Modifiers', required: false, description: 'Complex modifiers string' },
  { key: 'family', label: 'Family', required: false, description: 'Product with variants this row belongs to' },
  { key: 'option1Name', label: 'Option 1 Name', required: false, description: 'First option name, e.g. Size' },
  { key: 'option1Value', label: 'Option 1 Value', required: false, description: 'First option value, e.g. M' },
  { key: 'option2Name', label: 'Option 2 Name', required: false, description: 'Second option name' },
  { key: 'option2Value', label: 'Option 2 Value', required: false, description: 'Second option value' },
  { key: 'option3Name', label: 'Option 3 Name', required: false, description: 'Third option name' },
  { key: 'option3Value', label: 'Option 3 Value', required: false, description: 'Third option value' },
] as const

/** Los encabezados de familia de la plantilla en español, de Shopify («Option1 Name») y de Square («Option Name 1»). */
const ALIAS: Partial<Record<(typeof SYSTEM_FIELDS)[number]['key'], string[]>> = {
  family: ['familia'],
  // «Cost per item» de Shopify y «Default Unit Cost» de Square: por nombre, para que «shipping_cost» no les gane.
  cost: ['costo', 'cost per item', 'default unit cost'],
  tags: ['etiquetas'],
  allergens: ['alergenos'],
  duration: ['duracion', 'duration (min)', 'duracion (min)', 'duration (minutes)', 'duracion (minutos)'],
  // La «Marca» de la plantilla en español y el «Vendor» de Shopify (ahí es la marca, no el proveedor).
  brand: ['marca', 'vendor'],
  ...Object.fromEntries(
    [1, 2, 3].flatMap(n => [
      [`option${n}Name`, [`opcion ${n}`, `option${n} name`, `option name ${n}`]],
      [`option${n}Value`, [`valor ${n}`, `option${n} value`, `option value ${n}`]],
    ]),
  ),
}
/** Campos que sólo se adivinan por nombre exacto, nunca por parecido. */
const SOLO_NOMBRE_EXACTO = new Set<string>(['brand', 'duration', 'tags', 'allergens'])
const normal = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()

/**
 * Adivina qué columna del CSV va a cada campo: primero por nombre exacto (clave, etiqueta o alias), luego por parecido. Una columna se
 * asigna a un solo campo: sin esto, «Option1 Name» de Shopify también se volvía el nombre del producto.
 */
export function adivinarMapeo(headers: string[]): Record<string, string> {
  const mapeo: Record<string, string> = {}
  const usadas = new Set<string>()
  const tomar = (campo: string, h: string | undefined) => {
    if (!h) return
    mapeo[campo] = h
    usadas.add(h)
  }
  for (const f of SYSTEM_FIELDS) {
    // Por PRIORIDAD de nombre (clave, etiqueta, alias en su orden), no por el orden de las columnas: con «Vendor» antes que «Brand»,
    // gana «Brand» y «Vendor» queda de respaldo (Codex D18 #7).
    const nombres = [f.key, f.label, ...(ALIAS[f.key] ?? [])].map(normal)
    for (const nombre of nombres) {
      const h = headers.find(h => !usadas.has(h) && normal(h) === nombre)
      if (h) {
        tomar(f.key, h)
        break
      }
    }
  }
  for (const f of SYSTEM_FIELDS)
    // La marca sólo por nombre exacto: un encabezado parecido («brand_notes») se elige a mano (Codex D18 #7).
    if (!mapeo[f.key] && !SOLO_NOMBRE_EXACTO.has(f.key))
      tomar(
        f.key,
        headers.find(h => !usadas.has(h) && h.toLowerCase().includes(f.key.toLowerCase())),
      )
  return mapeo
}

/**
 * La familia de una fila, tal como viene: el server la valida y rechaza la incompleta con su motivo (nunca entra suelta), así que aquí no
 * se descarta nada. Las opciones se quedan en su posición (una «Opción 1» vacía antes de la 2 viaja vacía); sólo se quitan las del final.
 * Sólo con la columna «Familia» asignada (`remapData` deja la clave en `undefined` si no): columnas de opciones solas —el «Title /
 * Default Title» de Shopify— nunca vuelven familia una fila.
 */
function familiaDe(row: AdvancedCSVRow): ParsedProduct['family'] | undefined {
  if (row.family === undefined) return undefined
  const options = ([1, 2, 3] as const).map(n => ({
    name: (row[`option${n}Name`] ?? '').trim(),
    value: (row[`option${n}Value`] ?? '').trim(),
  }))
  while (options.length && !options[options.length - 1].name && !options[options.length - 1].value) options.pop()
  const name = (row.family ?? '').trim()
  return name || options.length ? { name, options } : undefined
}

/**
 * Remap raw CSV data to System format based on user mapping
 */
export function remapData(rawData: any[], mapping: Record<string, string>): AdvancedCSVRow[] {
  return rawData.map(row => {
    const newRow: any = {}
    Object.entries(mapping).forEach(([systemKey, csvHeader]) => {
      if (csvHeader && row[csvHeader] !== undefined) {
        newRow[systemKey] = row[csvHeader]
      }
    })
    return newRow as AdvancedCSVRow
  })
}

/**
 * Validate CSV structure
 */
export function validateCSV(data: AdvancedCSVRow[], t: Traductor): { valid: boolean; errors: string[] } {
  const errors: string[] = []

  // Required fields for all templates
  const requiredFields = ['name', 'sku', 'price', 'category']

  // Track SKUs to detect duplicates within the CSV
  const skuMap = new Map<string, number>()

  data.forEach((row, index) => {
    const rowNum = index + 2 // +2 because index starts at 0 and we skip header

    // Check required fields
    requiredFields.forEach(field => {
      if (!row[field as keyof AdvancedCSVRow]) {
        errors.push(t('validation.fila.falta', { fila: rowNum, campo: t(`mapping.fields.${field}.label`) }))
      }
    })

    // Check for duplicate SKUs within the CSV
    if (row.sku) {
      const sku = row.sku.trim()
      if (skuMap.has(sku)) {
        errors.push(t('validation.fila.skuRepetido', { fila: rowNum, sku, otra: skuMap.get(sku) }))
      } else {
        skuMap.set(sku, rowNum)
      }
    }

    // Validate price is a number
    if (row.price && dineroDeLaCelda(row.price) === null) {
      errors.push(t('validation.fila.precio', { fila: rowNum, valor: row.price }))
    }

    // Validate cost if present
    if (row.cost?.trim() && dineroDeLaCelda(row.cost) === null) {
      errors.push(t('validation.fila.costo', { fila: rowNum, valor: row.cost }))
    }

    // Minutos enteros, como los pide el server (1 a 1440): una mala rechazaría el archivo entero sin decir cuál.
    const duracion = duracionDeLaFila(row)
    if (duracion && !(/^\d+$/.test(duracion) && Number(duracion) >= 1 && Number(duracion) <= 1440)) {
      errors.push(t('validation.fila.duracion', { fila: rowNum, valor: duracion }))
    }

    // Validate stock if present
    if (row.current_stock && isNaN(parseInt(row.current_stock))) {
      errors.push(t('validation.fila.existencia', { fila: rowNum, valor: row.current_stock }))
    }

    if (row.min_stock && isNaN(parseInt(row.min_stock))) {
      errors.push(t('validation.fila.minimo', { fila: rowNum, valor: row.min_stock }))
    }
  })

  return {
    valid: errors.length === 0,
    errors,
  }
}

/**
 * Lo que la vista previa dice de los tipos del archivo (hz:b195e782:D1): qué entra a la agenda, qué citas no traen duración y qué tipos no
 * existen. Uno que no existe NO detiene el archivo: el «Type» de Shopify es texto libre («Blusas») y ese archivo sí se importa.
 */
export function resumenDeTipos(data: AdvancedCSVRow[]) {
  const seAgendan = { APPOINTMENTS_SERVICE: 0, CLASS: 0, EVENT: 0 }
  const nombres = new Set<string>()
  let citasSinDuracion = 0
  let desconocidos = 0
  for (const row of data) {
    const tipo = tipoDeLaFila(row.type)
    if (tipo === null) {
      desconocidos++
      nombres.add(row.type!.trim())
    } else if (tipo in seAgendan) seAgendan[tipo as (typeof SE_AGENDAN)[number]]++
    if (tipo === 'APPOINTMENTS_SERVICE' && !duracionDeLaFila(row)) citasSinDuracion++
  }
  return { seAgendan, citasSinDuracion, desconocidos: { total: desconocidos, nombres: [...nombres] } }
}

/** ¿El archivo trae existencias? No se importan (`SYSTEM_FIELDS` no las lee) y la vista previa lo dice (hz:274c81db:D1). */
export const traeExistencias = (rawData: Array<Record<string, string>>) =>
  rawData.some(row =>
    Object.entries(row).some(([h, celda]) => /^(current|min)[ _]stock$/.test(normal(h)) && !!celda?.trim()),
  )

/** «a| b|» → ['a', 'b']. Celda vacía = `undefined` (no se toca); «ninguno» = `[]` (se quitan): el panel no tiene otra pantalla para eso. */
const lista = (celda = ''): string[] | undefined => {
  if (/^(ningun[oa]s?|none)$/.test(normal(celda))) return []
  const valores = celda
    .split('|')
    .map(v => v.trim())
    .filter(Boolean)
  return valores.length ? valores : undefined
}

/**
 * Parse modifier groups from Advanced CSV format
 * Format: "Size:required:false:1:1|Toppings:optional:true:0:5"
 */
function parseModifierGroups(modifierGroupsStr: string, modifiersStr: string): ParsedModifierGroup[] {
  if (!modifierGroupsStr || !modifiersStr) return []

  const groups = modifierGroupsStr.split('|').map(g => g.trim())
  const modifiersByGroup = modifiersStr.split('|').map(m => m.trim())

  return groups.map((groupStr, index) => {
    const [name, requiredStr, allowMultipleStr, minStr, maxStr] = groupStr.split(':')

    // Parse modifiers for this group
    // Format: "Size>Small:0.00>Medium:2.00>Large:4.00"
    const groupModifiersStr = modifiersByGroup[index] || ''
    const [, ...modifierParts] = groupModifiersStr.split('>') // Skip group name, we already have it

    const modifiers: ParsedModifier[] = modifierParts.map(modStr => {
      const [modName, priceStr] = modStr.split(':')
      return {
        name: modName.trim(),
        price: parseFloat(priceStr) || 0,
      }
    })

    return {
      name: name.trim(),
      required: requiredStr === 'required',
      allowMultiple: allowMultipleStr === 'true',
      minSelections: parseInt(minStr) || 0,
      maxSelections: maxStr ? parseInt(maxStr) : null,
      modifiers,
    }
  })
}

/**
 * Transform CSV data to structured categories and products. Lo que la fila no trae (sin columna o celda vacía) no se manda, y el server
 * deja lo que el producto ya tenía: volver a importar precios no borra costo, etiquetas, alérgenos ni descripción (hz:274c81db:D1).
 */
export function transformCSVData(data: AdvancedCSVRow[]): ParsedCategory[] {
  const categoriesMap = new Map<string, ParsedCategory>()

  data.forEach(row => {
    const categoryName = row.category.trim()
    const categorySlug = categoryName.toLowerCase().replace(/\s+/g, '-')

    // Get or create category
    if (!categoriesMap.has(categorySlug)) {
      categoriesMap.set(categorySlug, {
        name: categoryName,
        slug: categorySlug,
        products: [],
      })
    }

    const category = categoriesMap.get(categorySlug)!

    // Parse product
    const product: ParsedProduct = {
      name: row.name.trim(),
      sku: row.sku.trim(),
      price: dineroDeLaCelda(row.price) ?? 0,
      // Uno que no existe entra como comida y la vista previa lo dice (`resumenDeTipos`).
      type: tipoDeLaFila(row.type) ?? 'FOOD',
    }
    const description = row.description?.trim()
    if (description) product.description = description
    const duracion = duracionDeLaFila(row)
    if (duracion) product.duration = Number(duracion)

    const family = familiaDe(row)
    if (family) product.family = family
    // Marca (hz:5fad4f26:D18): sólo si la celda trae algo; vacía = la marca del producto no se toca.
    // Un archivo exportado por nosotros protege con apóstrofo la marca que parece fórmula («'=X»): al volver a importarlo, se quita.
    const brand = row.brand === undefined ? undefined : quitarEscapeCsv(row.brand.replace(/\s+/g, ' ').trim())
    if (brand) product.brand = brand

    const cost = dineroDeLaCelda(row.cost ?? '')
    if (cost !== null) product.cost = cost
    const tags = lista(row.tags)
    if (tags) product.tags = tags
    const allergens = lista(row.allergens)
    if (allergens) product.allergens = allergens
    if (row.modifier_groups && row.modifiers) product.modifierGroups = parseModifierGroups(row.modifier_groups, row.modifiers)

    category.products.push(product)
  })

  return Array.from(categoriesMap.values())
}

/**
 * Import menu to backend
 */
export async function importMenu(
  venueId: string,
  categories: ParsedCategory[],
  mode: 'merge' | 'replace' = 'merge',
): Promise<ImportResult> {
  // Preserve the original Axios envelope. Callers need its stable code and
  // bounded per-row details to explain catalog governance failures; wrapping
  // it in a plain Error silently discarded both.
  const response = await api.post(`/api/v1/dashboard/venues/${venueId}/menu/import`, {
    mode,
    categories,
  })

  return response.data
}

/**
 * Download template file
 */
export function downloadTemplate(type: 'basic' | 'advanced') {
  const filename = type === 'basic' ? 'menu-template-basic.csv' : 'menu-template-advanced.csv'
  const link = document.createElement('a')
  link.href = `/templates/${filename}`
  link.download = filename
  link.click()
}

/** Las categorías y sus subcategorías, que el server manda dentro de `children`. */
const conHijas = (categorias: any[]): any[] => categorias.flatMap(c => [c, ...conHijas(c.children ?? [])])

/**
 * Export current menu to CSV
 */
export async function exportCurrentMenu(
  venueId: string,
  categories: any[],
  products: any[],
  modifierGroups: any[],
  type: 'basic' | 'advanced',
  zona?: string | null,
) {
  // Group products by category
  const productsByCategory = new Map<string, any[]>()
  products.forEach(product => {
    if (!productsByCategory.has(product.categoryId)) {
      productsByCategory.set(product.categoryId, [])
    }
    productsByCategory.get(product.categoryId)!.push(product)
  })

  const rows: string[][] = []
  // La duración va en su columna sólo si algo de la agenda la trae; sin eso el archivo es el de siempre. `duration ?? durationMinutes`
  // es como la lee la agenda.
  const duracionDe = (p: any): string => (CON_DURACION.includes(p.type) ? String((p.duration ?? p.durationMinutes) || '') : '')
  const conDuracion = products.some(p => duracionDe(p) !== '')

  if (type === 'basic') {
    // Basic template header
    rows.push(['name', 'sku', 'price', 'category', 'description', 'type', ...(conDuracion ? ['duration'] : [])])

    // Add products grouped by category
    conHijas(categories).forEach(category => {
      const categoryProducts = productsByCategory.get(category.id) || []
      categoryProducts.forEach(product => {
        rows.push([
          product.name,
          product.sku,
          Number(product.price).toFixed(2),
          category.name,
          product.description || '',
          product.type || 'FOOD',
          ...(conDuracion ? [duracionDe(product)] : []),
        ])
      })
    })
  } else {
    // Marca (hz:5fad4f26:D18): la columna va AL FINAL y sólo si algún producto tiene marca; sin marcas el archivo es el de siempre.
    const conMarca = products.some(p => typeof p.brand === 'string' && p.brand.trim() !== '')
    // Advanced template header
    rows.push([
      'name',
      'sku',
      'price',
      'cost',
      'category',
      'description',
      'type',
      'tags',
      'allergens',
      'track_inventory',
      'unit',
      'current_stock',
      'min_stock',
      'modifier_groups',
      'modifiers',
      ...(conMarca ? ['brand'] : []),
      ...(conDuracion ? ['duration'] : []),
    ])

    // Add products with full details
    conHijas(categories).forEach(category => {
      const categoryProducts = productsByCategory.get(category.id) || []
      categoryProducts.forEach(product => {
        // Get modifier groups for this product
        const productModifierGroups = product.modifierGroups || []
        let modifierGroupsStr = ''
        let modifiersStr = ''

        if (productModifierGroups.length > 0) {
          // Format: "Size:required:false:1:1|Toppings:optional:true:0:5"
          modifierGroupsStr = productModifierGroups
            .map((pmg: any) => {
              const group = modifierGroups.find(mg => mg.id === pmg.groupId)
              if (!group) return ''
              return `${group.name}:${group.required ? 'required' : 'optional'}:${group.allowMultiple}:${group.minSelections}:${group.maxSelections || ''}`
            })
            .filter(Boolean)
            .join('|')

          // Format: "Size>Small:0.00>Medium:2.00|Toppings>Cheese:1.50>Bacon:2.00"
          modifiersStr = productModifierGroups
            .map((pmg: any) => {
              const group = modifierGroups.find(mg => mg.id === pmg.groupId)
              if (!group) return ''
              const modifiersForGroup = group.modifiers.map((mod: any) => `${mod.name}:${Number(mod.price).toFixed(2)}`).join('>')
              return `${group.name}>${modifiersForGroup}`
            })
            .filter(Boolean)
            .join('|')
        }

        rows.push([
          product.name,
          product.sku,
          Number(product.price).toFixed(2),
          product.cost ? Number(product.cost).toFixed(2) : '',
          category.name,
          product.description || '',
          product.type || 'FOOD',
          (product.tags || []).join('|'),
          (product.allergens || []).join('|'),
          product.inventory ? 'true' : 'false',
          '', // unit - not stored in product
          product.inventory?.currentStock?.toString() || '',
          product.inventory?.minimumStock?.toString() || '',
          modifierGroupsStr,
          modifiersStr,
          // Texto que escribió alguien: si parece fórmula, con apóstrofo delante (Codex D18 #8). Re-importar lo quita.
          ...(conMarca ? [textoSeguroCsv(product.brand || '')] : []),
          ...(conDuracion ? [duracionDe(product)] : []),
        ])
      })
    })
  }

  // Convert to CSV string
  const csvContent = rows
    .map(row =>
      row
        .map(cell => {
          // Escape quotes and wrap in quotes if contains comma, quote, or newline
          const cellStr = String(cell)
          if (cellStr.includes(',') || cellStr.includes('"') || cellStr.includes('\n')) {
            return `"${cellStr.replace(/"/g, '""')}"`
          }
          return cellStr
        })
        .join(','),
    )
    .join('\n')

  // Download file
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const link = document.createElement('a')
  const url = URL.createObjectURL(blob)
  const date = hoyParaArchivo(zona)
  const filename = `menu-export-${type}-${date}.csv`

  link.setAttribute('href', url)
  link.setAttribute('download', filename)
  link.style.visibility = 'hidden'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
