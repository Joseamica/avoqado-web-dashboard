import ExcelJS from 'exceljs'

import api from '@/api'
import { formatExcelDateUTC, normalizeHeader, readCellValue, readFileAsArrayBuffer } from '@/services/manualSale.service'

/**
 * hz:c222f6db:D1 · Importar clientas con su paquete desde un Excel. Aquí sólo se lee y se escribe el archivo; qué pasa con cada renglón lo decide el
 * SERVIDOR (`revisarRenglones`), y por eso una fecha escrita como texto viaja tal cual: `new Date('09/12/2026')` la leería como septiembre.
 */
export type RenglonDelExcel = {
  /** El renglón de Excel, para que la dueña lo encuentre. */
  fila: number
  nombre: string
  apellidos?: string
  telefono: string
  correo?: string
  paquete?: string
  fechaDeCompra?: string
  quedan?: string
  vence?: string
  nota?: string
}

export type AvisoDelRenglon = 'MISMO_NOMBRE' | 'OTROS_DATOS' | 'YA_TIENE_PAQUETE' | 'NOTA' | 'SIN_ESTRENAR' | 'NO_SE_PUEDE_USAR'

/** Lo que el SERVIDOR dice que va a pasar con un renglón. */
export type RenglonRevisado = {
  fila: number
  persona: string
  nombre: string
  estado: 'LISTA' | 'POR_REVISAR' | 'ERROR' | 'YA_ESTABA'
  clienta: 'NUEVA' | 'EXISTE' | null
  paquete: {
    nombre: string
    compradoEl: string
    venceEl: string | null
    desdeLaPrimera: boolean
    quedan: number | null
    de: number | null
    ilimitado: boolean
    /** hz:05efe1a4:D2: los tipos de lo que trae el paquete. Un SERVIDOR anterior no los manda. */
    productTypes?: string[]
  } | null
  sinPaquete?: 'VENCIDO' | 'SIN_CLASES'
  avisos: { codigo: AvisoDelRenglon; texto: string }[]
  error?: string
  huella: string
}

export type RenglonConfirmado = RenglonDelExcel & { huella: string; aceptados: AvisoDelRenglon[] }

export type ResultadoDelRenglon = {
  fila: number
  resultado: 'IMPORTADA' | 'YA_ESTABA' | 'CAMBIO' | 'ERROR'
  error?: string
  ahora?: RenglonRevisado
}

export const MAX_RENGLONES = 1000

type Campo = Exclude<keyof RenglonDelExcel, 'fila'>

/** Las columnas en su orden. La segunda línea del encabezado es una ayuda y no cuenta al leer. */
const COLUMNAS: { campo: Campo; titulo: string; ayuda?: string; ancho: number }[] = [
  { campo: 'nombre', titulo: 'Nombre(s) *', ancho: 22 },
  { campo: 'apellidos', titulo: 'Apellidos *', ancho: 24 },
  { campo: 'telefono', titulo: 'Teléfono *', ayuda: '(10 dígitos)', ancho: 18 },
  { campo: 'correo', titulo: 'Correo', ayuda: '(si lo tienes)', ancho: 30 },
  { campo: 'paquete', titulo: 'Paquete', ayuda: '(elige de la lista)', ancho: 32 },
  { campo: 'fechaDeCompra', titulo: 'Fecha de compra', ayuda: '(día/mes/año)', ancho: 20 },
  { campo: 'quedan', titulo: 'Clases que le quedan', ayuda: '(si no es ilimitado)', ancho: 24 },
  { campo: 'vence', titulo: 'Vence el', ayuda: '(sólo si le diste otra fecha)', ancho: 28 },
  { campo: 'nota', titulo: 'Notas', ancho: 34 },
]
const MOTIVO = 'Qué corregir'

/** «Teléfono *» con su ayuda en la segunda línea → «telefono». */
const llaveDelEncabezado = (texto: string) =>
  normalizeHeader(
    texto
      .split('\n')[0]
      .replace(/\(.*?\)/g, ' ')
      .replace(/\*/g, ' '),
  )
const CAMPO_POR_ENCABEZADO = new Map(COLUMNAS.map(c => [llaveDelEncabezado(c.titulo), c.campo]))

function textoDeLaCelda(valor: ExcelJS.CellValue): string {
  // Dos veces: la liga de un correo puede traer adentro un texto con formato.
  const v = readCellValue(readCellValue(valor) as ExcelJS.CellValue)
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return formatExcelDateUTC(v)
  if (typeof v === 'object') return 'error' in v ? String((v as { error: unknown }).error) : ''
  return String(v).trim()
}

function encabezadosDe(hoja: ExcelJS.Worksheet) {
  for (let fila = 1; fila <= Math.min(hoja.rowCount, 20); fila++) {
    const columnas = new Map<number, Campo>()
    const desconocidas: string[] = []
    hoja.getRow(fila).eachCell({ includeEmpty: false }, (celda, col) => {
      const texto = textoDeLaCelda(celda.value)
      if (!texto) return
      const campo = CAMPO_POR_ENCABEZADO.get(llaveDelEncabezado(texto))
      if (campo) columnas.set(col, campo)
      else if (llaveDelEncabezado(texto) !== llaveDelEncabezado(MOTIVO)) desconocidas.push(texto)
    })
    const campos = [...columnas.values()]
    if (campos.includes('nombre') && campos.includes('telefono')) return { fila, columnas, desconocidas }
  }
  return null
}

/** El mensaje del error es un código que la ventana traduce: SIN_ENCABEZADOS, NO_ES_EXCEL, VACIO o DEMASIADAS. */
export async function leerExcel(file: File): Promise<{ rows: RenglonDelExcel[]; unknownHeaders: string[] }> {
  const libro = new ExcelJS.Workbook()
  try {
    await libro.xlsx.load(await readFileAsArrayBuffer(file))
  } catch {
    throw new Error('NO_ES_EXCEL')
  }

  // La primera hoja con esos encabezados: la de instrucciones trae un ejemplo con los mismos y va después.
  const encontrada = libro.worksheets.map(hoja => ({ hoja, enc: encabezadosDe(hoja) })).find(h => h.enc)
  if (!encontrada?.enc) throw new Error('SIN_ENCABEZADOS')
  const { hoja, enc } = encontrada

  const rows: RenglonDelExcel[] = []
  for (let fila = enc.fila + 1; fila <= hoja.rowCount; fila++) {
    const leido: Partial<Record<Campo, string>> = {}
    enc.columnas.forEach((campo, col) => {
      // El SERVIDOR no acepta celdas de más de 500 letras: una nota larguísima no debe tumbar el archivo completo.
      const texto = textoDeLaCelda(hoja.getRow(fila).getCell(col).value).slice(0, 500)
      if (texto) leido[campo] = texto
    })
    if (Object.keys(leido).length === 0) continue
    rows.push({ fila, ...leido, nombre: leido.nombre ?? '', telefono: leido.telefono ?? '' })
    if (rows.length > MAX_RENGLONES) throw new Error('DEMASIADAS')
  }
  if (rows.length === 0) throw new Error('VACIO')
  return { rows, unknownHeaders: enc.desconocidas }
}

function hojaDeClientas(libro: ExcelJS.Workbook, extra: string[] = []) {
  const hoja = libro.addWorksheet('Clientes', { views: [{ state: 'frozen', ySplit: 1 }] })
  hoja.addRow([...COLUMNAS.map(c => (c.ayuda ? `${c.titulo}\n${c.ayuda}` : c.titulo)), ...extra])
  hoja.getRow(1).font = { bold: true }
  hoja.getRow(1).alignment = { wrapText: true, vertical: 'middle' }
  COLUMNAS.forEach((c, i) => {
    hoja.getColumn(i + 1).width = c.ancho
  })
  // Texto: Excel no le quita ceros al teléfono ni lo vuelve 5.5E+09.
  hoja.getColumn(3).numFmt = '@'
  hoja.getColumn(6).numFmt = 'dd/mm/yyyy'
  hoja.getColumn(8).numFmt = 'dd/mm/yyyy'
  return hoja
}

export async function crearFormato(paquetes: string[]): Promise<ExcelJS.Workbook> {
  const libro = new ExcelJS.Workbook()
  const hoja = hojaDeClientas(libro)
  if (paquetes.length > 0) {
    const lista = libro.addWorksheet('Paquetes')
    lista.addRow(['Paquete'])
    paquetes.forEach(p => lista.addRow([p]))
    lista.getColumn(1).width = 40
    for (let fila = 2; fila <= MAX_RENGLONES + 1; fila++) {
      hoja.getCell(fila, 5).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [`Paquetes!$A$2:$A$${paquetes.length + 1}`],
      }
    }
  }
  return libro
}

/** Los renglones que no entraron, con las mismas columnas para corregirlos y volver a subirlos. */
export async function crearFaltantes(faltan: { renglon: RenglonDelExcel; motivo: string }[]): Promise<ExcelJS.Workbook> {
  const libro = new ExcelJS.Workbook()
  const hoja = hojaDeClientas(libro, [MOTIVO])
  faltan.forEach(({ renglon, motivo }) => hoja.addRow([...COLUMNAS.map(c => renglon[c.campo] ?? ''), motivo]))
  hoja.getColumn(COLUMNAS.length + 1).width = 60
  return libro
}

export async function descargarLibro(libro: ExcelJS.Workbook, nombre: string): Promise<void> {
  const blob = new Blob([await libro.xlsx.writeBuffer()], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  const url = URL.createObjectURL(blob)
  const liga = document.createElement('a')
  liga.href = url
  liga.download = nombre
  liga.click()
  URL.revokeObjectURL(url)
}

/** Tandas de a lo más `max` renglones sin partir a una persona: el SERVIDOR guarda a cada persona completa o no la guarda. */
export function enTandas<T extends { persona: string }>(rows: T[], max: number): T[][] {
  const personas = new Map<string, T[]>()
  rows.forEach(r => personas.set(r.persona, [...(personas.get(r.persona) ?? []), r]))
  const tandas: T[][] = []
  for (const suyos of personas.values()) {
    const ultima = tandas[tandas.length - 1]
    if (ultima && ultima.length + suyos.length <= max) ultima.push(...suyos)
    else tandas.push([...suyos])
  }
  return tandas
}

export async function previewCustomerImport(venueId: string, rows: RenglonDelExcel[]): Promise<RenglonRevisado[]> {
  const { data } = await api.post(`/api/v1/dashboard/venues/${venueId}/customers/import/preview`, { rows })
  return data.rows
}

export async function importCustomerRows(venueId: string, rows: RenglonConfirmado[]): Promise<ResultadoDelRenglon[]> {
  // `repetible: false`: contesta 200 aunque no entre nadie, y «Seguir donde se quedó» ya lo revisa persona por persona.
  const { data } = await api.post(`/api/v1/dashboard/venues/${venueId}/customers/import`, { rows }, { repetible: false })
  return data.rows
}
