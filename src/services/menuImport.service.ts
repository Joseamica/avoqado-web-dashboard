// src/services/menuImport.service.ts

import api from '@/api'
import { hoyParaArchivo } from '@/lib/diasDeNegocio'
import Papa from 'papaparse'
import { quitarEscapeCsv, textoSeguroCsv } from '@/utils/textoSeguroCsv'
import { LEGACY_PRODUCT_TYPES, PRODUCT_TYPES_CANONICAL } from '@/lib/product-types'
import type { ProductType } from '@/services/inventory.service'
import { normalizarNumero } from '@/utils/leerNumero'
import { Currency } from '@/utils/currency'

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
/**
 * En qué fila del archivo está cada renglón con datos. Papa quita los vacíos antes de contar, y la fila que se señalaba era otra. Se lee
 * con el separador que ya se usó, para que las dos lecturas partan igual.
 */
const filasConDatos = (file: File, delimiter: string): Promise<number[]> =>
  new Promise((resolve, reject) => {
    Papa.parse<string[]>(file, {
      delimiter,
      complete: ({ data }) => resolve(data.flatMap((celdas, i) => (celdas.length === 1 && !celdas[0] ? [] : [i + 1])).slice(1)),
      error: reject,
    })
  })
/** Por qué no se pudo leer el archivo, en el idioma del panel. */
const errorDeLectura = (errores: Papa.ParseError[], t: Traductor, filas: number[]) =>
  new Error(
    errores
      .slice(0, 5)
      .map(e =>
        e.row === undefined
          ? t('validation.ilegible')
          : // Papa cuenta el encabezado en los errores de comillas, y en los de columnas no.
            e.type === 'FieldMismatch'
            ? t('validation.fila.columnas', { fila: filas[e.row] ?? e.row + 2 })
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
  /** El precio de hoy que enseñó la vista previa; con él, el server lo cambia sólo si sigue siendo ése (hz:2cf27d4c:D2). */
  expectedPrice?: number
}

/** El server manda hasta 50 ejemplos con el total (el «reemplazar» con una fila mala responde 400 con lo mismo en `details`). */
export interface FilasDeFamiliaRechazadas {
  total: number
  ejemplos: Array<{ sku: string; name: string; motivo: string }>
}

/** Un modificador que ya existe, con su precio de hoy y el que trae el archivo. */
export interface PrecioDeExtra {
  grupo: string
  extra: string
  precio: number
  precioDelArchivo: number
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
    /** Los que ya existían y se quedaron con su precio: alguien lo cambió después de la vista previa. Hasta 50 ejemplos. */
    extrasConOtroPrecio?: { total: number; ejemplos: PrecioDeExtra[] }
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
          filasConDatos(file, results.meta.delimiter).then(filas => reject(errorDeLectura(results.errors, t, filas)), reject)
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
 * Full parse of raw CSV data. `filas[i]` es la fila del archivo donde está `data[i]`.
 */
export function parseRawCSV(file: File, t: Traductor): Promise<{ data: any[]; filas: number[] }> {
  return new Promise((resolve, reject) => {
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header: string) => header.trim(),
      complete: results => {
        filasConDatos(file, results.meta.delimiter).then(filas => {
          if (results.errors.length > 0) reject(errorDeLectura(results.errors, t, filas))
          else resolve({ data: results.data, filas })
        }, reject)
      },
      error: () => {
        reject(new Error(t('validation.ilegible')))
      },
    })
  })
}

/**
 * El dinero de una celda, o `null` si no se lee con seguridad; entonces el archivo se detiene y dice la fila. El archivo no adivina
 * (founder, 29-dic, hz:274c81db:D1): «12,000» y «12.000» pueden ser 12 o doce mil. Tampoco lo que la base guardaría distinto: más de dos decimales o
 * más de 99,999,999.99.
 */
const dineroDeLaCelda = (celda: string): number | null => {
  const t = normalizarNumero(celda)
  return t === null || /\.\d{3}/.test(t) || Number(t) > 99999999.99 ? null : Number(t)
}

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

/** Otros nombres conocidos de cada columna: en español, de Shopify («Option1 Name») y de Square («Option Name 1»). */
const ALIAS: Partial<Record<(typeof SYSTEM_FIELDS)[number]['key'], string[]>> = {
  name: ['nombre', 'nombre del producto', 'item name'],
  sku: ['variant sku'],
  price: ['precio', 'variant price'],
  category: ['categoria', 'product category'],
  description: ['descripcion'],
  type: ['tipo'],
  modifier_groups: ['grupos de modificadores'],
  modifiers: ['modificadores'],
  family: ['familia'],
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
const normal = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[_\s]+/g, ' ')
    .trim()
    .toLowerCase()

/**
 * Qué columna del CSV va a cada campo, sólo por un nombre que conocemos (clave, etiqueta o alias). Por parecido, nunca (founder, 29-dic,
 * hz:274c81db:D1): «shipping_cost» se volvía el costo del producto. Lo demás lo elige la persona en «Asignar Columnas». Una columna se
 * asigna a un solo campo.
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
  return mapeo
}

/**
 * Las columnas del archivo que no van a entrar, para decirlas en «Asignar Columnas»: las que nadie asignó, las opciones si no hay «Familia»
 * (`familiaDe`) y los grupos de modificadores sin sus modificadores, o al revés.
 */
export function columnasSinImportar(headers: string[], mapeo: Record<string, string>): string[] {
  const conModificadores = !!mapeo.modifier_groups && !!mapeo.modifiers
  const entran = Object.entries(mapeo)
    .filter(([campo]) => (campo.startsWith('option') ? !!mapeo.family : campo.startsWith('modifier') ? conModificadores : true))
    .map(([, h]) => h)
  return headers.filter(h => h && !entran.includes(h))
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
 * Validate CSV structure. `filas`: la fila del archivo de cada renglón (`parseRawCSV`).
 */
export function validateCSV(data: AdvancedCSVRow[], t: Traductor, filas: number[] = []): { valid: boolean; errors: string[] } {
  const errors: string[] = []

  // Required fields for all templates
  const requiredFields = ['name', 'sku', 'price', 'category']

  // Track SKUs to detect duplicates within the CSV
  const skuMap = new Map<string, number>()
  /** El primer precio de cada modificador de cada grupo, y su fila. */
  const precios = new Map<string, { valor: number; fila: number }>()

  data.forEach((row, index) => {
    const rowNum = filas[index] ?? index + 2 // +2 because index starts at 0 and we skip header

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

    // Una columna que el archivo no trae ya se dijo en «Asignar Columnas» (`columnasSinImportar`); aquí, la celda que falta.
    if (row.modifier_groups !== undefined && row.modifiers !== undefined) {
      const { grupos, sinPareja, repetidos } = gruposDeLaFila(row)
      for (const grupo of sinPareja) errors.push(t('validation.fila.grupoSinPareja', { fila: rowNum, grupo }))
      for (const grupo of repetidos) errors.push(t('validation.fila.grupoRepetido', { fila: rowNum, grupo }))
      for (const { nombre: grupo, modificadores } of grupos) {
        let avisado = false
        for (const { nombre, precio } of modificadores) {
          // El precio de cada modificador, igual; sin precio vale 0
          const valor = precio ? dineroDeLaCelda(precio) : 0
          if (valor === null) {
            errors.push(t('validation.fila.modificador', { fila: rowNum, nombre, valor: precio }))
            continue
          }
          // El grupo es el mismo en todos los productos que lo traen: con dos precios se cobraría el de otro (hz:2cf27d4c:D2).
          const clave = JSON.stringify([grupo, nombre])
          const otro = precios.get(clave)
          if (!otro) precios.set(clave, { valor, fila: rowNum })
          else if (otro.valor !== valor && !avisado) {
            avisado = true
            const datos = { fila: rowNum, nombre, grupo, valor: Currency(valor), otro: Currency(otro.valor), otra: otro.fila }
            errors.push(t('validation.fila.dosPrecios', datos))
          }
        }
      }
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

/**
 * ¿El archivo trae las existencias de nuestra plantilla? No se importan (`SYSTEM_FIELDS` no las lee) y la vista previa lo dice
 * (hz:274c81db:D1). Las columnas de otro sistema salen en «Asignar Columnas», con las que no se importan.
 */
export const traeExistencias = (rawData: Array<Record<string, string>>) =>
  rawData.some(row => Object.entries(row).some(([h, celda]) => /^(current|min) stock$/.test(normal(h)) && !!celda?.trim()))

/** «a| b|» → ['a', 'b']. Celda vacía = `undefined`: no se toca. Quitarlas todas se hace en la ficha del producto. */
const lista = (celda = ''): string[] | undefined => {
  const valores = celda
    .split('|')
    .map(v => v.trim())
    .filter(Boolean)
  return valores.length ? valores : undefined
}

/**
 * «|» y «>» separan los modificadores en el archivo: dentro de un nombre viajan como en una página web («Porción &gt; 200 g»).
 * ponytail: un nombre que de verdad dijera «&gt;» regresaría como «>»; con «%3E» se alteraban nombres reales, como «Leche 2%250 ml».
 */
const enElArchivo = (nombre: string) => nombre.replace(/\|/g, '&vert;').replace(/>/g, '&gt;')
const delArchivo = (nombre: string) => nombre.replace(/&vert;/g, '|').replace(/&gt;/g, '>')

/** Los modificadores de un grupo: «Size>Small:0.00>Medium:2.00» (el primero es el nombre del grupo). El precio va tras los ÚLTIMOS dos puntos: «Extra: 2:15.00». */
const modificadoresDelGrupo = (grupo: string) =>
  grupo
    .split('>')
    .slice(1)
    .filter(mod => mod.trim() !== '')
    .map(mod => {
      const corte = mod.lastIndexOf(':')
      return corte < 0
        ? { nombre: delArchivo(mod.trim()), precio: '' }
        : { nombre: delArchivo(mod.slice(0, corte).trim()), precio: mod.slice(corte + 1).trim() }
    })

const igual = (a: string) => (b: string) => a.toLowerCase() === b.toLowerCase()

/**
 * Los grupos de una fila («Size:required:false:1:1|Toppings:optional:true:0:5») con sus modificadores («Size>Small:0.00>Medium:2.00|…»): los
 * de su mismo nombre, no los de su mismo lugar. `sinPareja`: los nombres que sólo están en una de las dos columnas.
 */
function gruposDeLaFila(row: AdvancedCSVRow) {
  const grupos = (lista(row.modifier_groups) ?? []).map(grupo => {
    // Los cuatro datos van al final: el nombre también puede traer dos puntos.
    const reglas = grupo.split(':')
    const nombre = delArchivo(
      reglas
        .splice(0, Math.max(1, reglas.length - 4))
        .join(':')
        .trim(),
    )
    return { nombre, reglas }
  })
  const bloques = (lista(row.modifiers) ?? []).map(bloque => ({
    nombre: delArchivo(bloque.split('>')[0].trim()),
    modificadores: modificadoresDelGrupo(bloque),
  }))
  const faltaEn = (otros: Array<{ nombre: string }>) => (x: { nombre: string }) => !otros.some(o => igual(o.nombre)(x.nombre))
  return {
    grupos: grupos.map(g => ({ ...g, modificadores: bloques.find(b => igual(b.nombre)(g.nombre))?.modificadores ?? [] })),
    sinPareja: [...grupos.filter(faltaEn(bloques)), ...bloques.filter(faltaEn(grupos))].map(x => x.nombre),
    repetidos: grupos.filter((g, i) => grupos.findIndex(o => igual(o.nombre)(g.nombre)) < i).map(g => g.nombre),
  }
}

const gruposParaEnviar = (row: AdvancedCSVRow): ParsedModifierGroup[] =>
  gruposDeLaFila(row).grupos.map(({ nombre, reglas: [required, allowMultiple, min, max], modificadores }) => ({
    name: nombre,
    required: required === 'required',
    allowMultiple: allowMultiple === 'true',
    minSelections: parseInt(min) || 0,
    maxSelections: max ? parseInt(max) : null,
    modifiers: modificadores.map(m => ({ name: m.nombre, price: dineroDeLaCelda(m.precio) ?? 0 })),
  }))

/** Los grupos y los productos del negocio, como los lee la ventana. */
type GrupoGuardado = {
  id: string
  name: string
  updatedAt?: string
  modifiers?: Array<{ id: string; name: string; price: number | string; active?: boolean }>
}
type ProductoGuardado = { sku?: string | null; productGroupId?: string | null; modifierGroups?: Array<{ groupId?: string }> }

/**
 * Los modificadores que ya existen y a los que el archivo les va a cambiar el precio, para enseñarlos antes de importar
 * (hz:2cf27d4c:D2). El grupo y el modificador se escogen igual que en `importMenu` del server: el grupo más reciente con ese nombre y su
 * modificador vivo. Una variante no toca los modificadores de su familia, así que su fila no cuenta.
 */
export function preciosPorCambiar(categorias: ParsedCategory[], guardados: GrupoGuardado[], productos: ProductoGuardado[]) {
  const variantes = new Set(productos.filter(p => p.productGroupId).map(p => p.sku))
  const grupoDe = new Map<string, GrupoGuardado>()
  for (const g of guardados) {
    const otro = grupoDe.get(g.name)
    if (!otro || (g.updatedAt ?? '') > (otro.updatedAt ?? '')) grupoDe.set(g.name, g)
  }
  const cambios = new Map<string, PrecioDeExtra & { productos: number }>()
  for (const producto of categorias.flatMap(c => c.products)) {
    if (producto.family || variantes.has(producto.sku)) continue
    for (const g of producto.modifierGroups ?? []) {
      const grupo = grupoDe.get(g.name)
      if (!grupo) continue
      for (const m of g.modifiers) {
        const vivo = (grupo.modifiers ?? [])
          .filter(x => x.active !== false && x.name === m.name)
          .reduce<NonNullable<GrupoGuardado['modifiers']>[number] | undefined>((a, b) => (a && a.id > b.id ? a : b), undefined)
        if (!vivo || Number(vivo.price) === m.price || cambios.has(vivo.id)) continue
        cambios.set(vivo.id, {
          grupo: g.name,
          extra: m.name,
          precio: Number(vivo.price),
          precioDelArchivo: m.price,
          productos: productos.filter(p => p.modifierGroups?.some(v => v.groupId === grupo.id)).length,
        })
      }
    }
  }
  return [...cambios.values()]
}

/** Lo que se manda: cada modificador que va a cambiar lleva el precio que la persona vio. */
export const conPrecioVisto = (categorias: ParsedCategory[], cambios: PrecioDeExtra[]): ParsedCategory[] => {
  const visto = new Map(cambios.map(c => [JSON.stringify([c.grupo, c.extra]), c.precio]))
  const marcar = (grupo: string, m: ParsedModifier) => {
    const expectedPrice = visto.get(JSON.stringify([grupo, m.name]))
    return expectedPrice === undefined ? m : { ...m, expectedPrice }
  }
  return categorias.map(c => ({
    ...c,
    products: c.products.map(p =>
      p.modifierGroups
        ? { ...p, modifierGroups: p.modifierGroups.map(g => ({ ...g, modifiers: g.modifiers.map(m => marcar(g.name, m)) })) }
        : p,
    ),
  }))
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
    if (row.modifier_groups?.trim() && row.modifiers?.trim()) product.modifierGroups = gruposParaEnviar(row)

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
              return `${enElArchivo(group.name)}:${group.required ? 'required' : 'optional'}:${group.allowMultiple}:${group.minSelections}:${group.maxSelections || ''}`
            })
            .filter(Boolean)
            .join('|')

          // Format: "Size>Small:0.00>Medium:2.00|Toppings>Cheese:1.50>Bacon:2.00"
          modifiersStr = productModifierGroups
            .map((pmg: any) => {
              const group = modifierGroups.find(mg => mg.id === pmg.groupId)
              if (!group) return ''
              // Un modificador archivado no va: al volver a subir el archivo regresaba a la venta.
              const modifiersForGroup = group.modifiers
                .filter((mod: any) => mod.active !== false)
                .map((mod: any) => `${enElArchivo(mod.name)}:${Number(mod.price).toFixed(2)}`)
                .join('>')
              return `${enElArchivo(group.name)}>${modifiersForGroup}`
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
