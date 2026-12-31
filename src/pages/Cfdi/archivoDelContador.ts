import type { Workbook, Worksheet } from 'exceljs'
import { DateTime } from 'luxon'
import cfdiService, { type FormaDelMes, type PaginaDelContador, type TasaDelMes, type VentaDelMes } from '@/services/cfdi.service'
import { ticketDeLaVenta } from './cfdiListFilters'

type T = (clave: string, opciones?: Record<string, unknown>) => string
const TASAS: TasaDelMes[] = ['IVA_16', 'IVA_8', 'IVA_0', 'EXENTO', 'NO_OBJETO']

/** El mes completo ya junto: lo que trae la primera página, con las sumas de todas. */
export type ArchivoDelContador = Omit<PaginaDelContador, 'siguiente'>

const sumar = <K extends string>(a: Record<K, number>, b: Record<K, number>) =>
  Object.fromEntries((Object.keys(b) as K[]).map(k => [k, (a?.[k] ?? 0) + b[k]])) as Record<K, number>

export function juntarPaginas(paginas: PaginaDelContador[]): ArchivoDelContador {
  const { siguiente: _s, ...primera } = paginas[0]
  const formas = new Map<string, FormaDelMes>()
  const productos = new Map<string, PaginaDelContador['productos'][number]>()
  for (const p of paginas) {
    for (const { forma, iva, ...n } of p.resumen) {
      const { forma: _f, iva: antes = {}, ...m } = formas.get(forma) ?? ({} as Partial<FormaDelMes>)
      const tasas = { ...antes }
      for (const t of TASAS) if (iva[t]) tasas[t] = sumar(tasas[t]!, iva[t]!)
      formas.set(forma, { forma, ...sumar(m as typeof n, n), iva: tasas })
    }
    for (const x of p.productos) {
      const llave = JSON.stringify([x.tasa, x.nombre])
      const y = productos.get(llave)
      productos.set(llave, y ? { ...x, cantidad: x.cantidad + y.cantidad, totalCents: x.totalCents + y.totalCents } : x)
    }
  }
  return {
    ...primera,
    ventas: paginas.flatMap(p => p.ventas).sort((a, b) => a.fecha.localeCompare(b.fecha)),
    resumen: [...formas.values()].sort((a, b) => a.forma.localeCompare(b.forma)),
    devueltas: paginas.map(p => p.devueltas).reduce(sumar),
    tarjetasDeRegalo: paginas.map(p => p.tarjetasDeRegalo).reduce(sumar),
    productos: [...productos.values()].sort((a, b) => b.totalCents - a.totalCents),
  }
}

/** Baja el mes página por página, todas con el mismo `corte`: lo que se cobre mientras tanto no se cuela a la mitad. */
export async function traerArchivoDelContador(
  venueId: string,
  emisorId: string,
  mes: string,
  { signal, onAvance }: { signal?: AbortSignal; onAvance?: (listas: number, total: number) => void } = {},
): Promise<ArchivoDelContador> {
  const paginas = [await cfdiService.getParaElContador(venueId, emisorId, { mes }, signal)]
  const { corte, total } = paginas[0]
  let listas = paginas[0].ventas.length
  for (let cursor = paginas[0].siguiente; cursor; cursor = paginas[paginas.length - 1].siguiente) {
    onAvance?.(listas, Math.max(total ?? 0, listas))
    paginas.push(await cfdiService.getParaElContador(venueId, emisorId, { mes, corte, cursor }, signal))
    listas += paginas[paginas.length - 1].ventas.length
  }
  return juntarPaginas(paginas)
}

export const nombreDelMes = (mes: string, idioma: string) =>
  DateTime.fromFormat(mes, 'yyyy-MM')
    .setLocale(idioma)
    .toFormat('LLLL yyyy')
    .replace(/^./, c => c.toUpperCase())

const DINERO = '"$"#,##0.00'
const pesos = (cents: number) => cents / 100

/** El libro. Los importes van como número (el contador los suma) y los nombres como texto: ninguno se vuelve fórmula. */
export async function libroDelContador(a: ArchivoDelContador, t: T, tFormas: T, idioma: string): Promise<Workbook> {
  const { default: ExcelJS } = await import('exceljs')
  const libro = new ExcelJS.Workbook()
  const x = (c: string, o?: Record<string, unknown>) => t(`paraElContador.archivo.${c}`, o)
  const fecha = (iso: string) => DateTime.fromISO(iso).setZone(a.zona).toFormat('yyyy-MM-dd HH:mm')
  // Las que un negocio puede poner en Tipos de pago tienen su nombre allá; el resto del catálogo del SAT, aquí.
  const formaDe = (clave: string) =>
    `${clave} ${tFormas(`form.satCodes.${clave}`, { defaultValue: '' }) || t(`paraElContador.archivo.formas.${clave}`, { defaultValue: '' })}`.trim()
  const tasas = TASAS.filter(q => a.resumen.some(r => r.iva[q]))
  // 16 y 8 llevan base e IVA; en las demás el IVA es $0 y basta el importe.
  const conIva = (q: TasaDelMes) => q === 'IVA_16' || q === 'IVA_8'
  const encabezadoDeTasas = tasas.flatMap(q => {
    const tasa = x(`tasas.${q}`)
    return conIva(q) ? [x('base', { tasa }), x('iva', { tasa })] : [x('importe', { tasa })]
  })
  const importesDeTasas = (de: (q: TasaDelMes) => { baseCents: number; ivaCents: number } | undefined) =>
    tasas.flatMap(q => (conIva(q) ? [pesos(de(q)?.baseCents ?? 0), pesos(de(q)?.ivaCents ?? 0)] : [pesos(de(q)?.baseCents ?? 0)]))

  /** `dinero`: columnas con formato de pesos, desde 1. */
  const tabla = (h: Worksheet, encabezado: string[], filas: (string | number)[][], dinero: (i: number) => boolean) => {
    h.addRow(encabezado).font = { bold: true }
    for (const f of filas)
      h.addRow(f).eachCell((c, i) => {
        if (dinero(i) && typeof c.value === 'number') c.numFmt = DINERO
      })
  }
  const anchos = (h: Worksheet) =>
    h.columns.forEach(c => {
      let ancho = 10
      c.eachCell?.(celda => (ancho = Math.max(ancho, String(celda.value ?? '').length + 2)))
      c.width = Math.min(ancho, 45)
    })

  const resumen = libro.addWorksheet(x('hojas.resumen'))
  resumen.addRow([x('titulo', { mes: nombreDelMes(a.mes, idioma) })]).font = { bold: true, size: 14 }
  resumen.addRow([x('rfc'), `${a.rfc} · ${a.razonSocial}`])
  resumen.addRow([x('sucursal'), x('soloSucursal', { nombre: a.sucursal })])
  resumen.addRow([x('sacado'), fecha(a.corte)])
  if (a.corte < a.hasta) resumen.addRow([x('mesEnCurso')]).font = { bold: true }
  resumen.addRow([])
  const total = (de: (r: FormaDelMes) => number) => a.resumen.reduce((s, r) => s + de(r), 0)
  const fila = (nombre: string, de: (f: (r: FormaDelMes) => number) => number) => [
    nombre,
    de(r => r.ventas),
    pesos(de(r => r.cobradoCents)),
    pesos(de(r => r.facturadoCents)),
    pesos(de(r => r.revisarCents)),
    de(r => r.faltan),
    pesos(de(r => r.faltaCents)),
    ...importesDeTasas(q => ({ baseCents: de(r => r.iva[q]?.baseCents ?? 0), ivaCents: de(r => r.iva[q]?.ivaCents ?? 0) })),
  ]
  tabla(
    resumen,
    [x('forma'), x('ventas'), x('cobrado'), x('facturado'), x('porRevisar'), x('ventasFaltan'), x('falta'), ...encabezadoDeTasas],
    [...a.resumen.map(r => fila(formaDe(r.forma), f => f(r))), fila(x('total'), total)],
    i => i > 2 && i !== 6,
  )
  resumen.lastRow!.font = { bold: true }
  resumen.addRow([])
  const aparte: [string, number, number][] = [
    ['devueltas', a.devueltas.ventas, a.devueltas.cents],
    ['regalo', a.tarjetasDeRegalo.ventas, a.tarjetasDeRegalo.cents],
  ]
  for (const [c, ventas, cents] of aparte) if (ventas) resumen.addRow([x(c), ventas, pesos(cents)]).getCell(3).numFmt = DINERO
  const adelantado = a.porAdelantado
  if (adelantado?.paquetesCents) resumen.addRow([x('paquetes'), '', pesos(adelantado.paquetesCents)]).getCell(3).numFmt = DINERO
  if (adelantado?.depositosCents) resumen.addRow([x('depositos'), '', pesos(adelantado.depositosCents)]).getCell(3).numFmt = DINERO
  if (adelantado?.otrasMonedas) resumen.addRow([x('otrasMonedas')])
  if (a.variosRfc && (adelantado?.paquetesCents || adelantado?.depositosCents)) resumen.addRow([x('adelantadoVariosRfc')])
  resumen.addRow([])
  for (const n of ['suma', 'despues', 'facturado', 'mes', 'abiertas', 'devoluciones']) resumen.addRow([x(`notas.${n}`)])
  anchos(resumen)
  resumen.getColumn(1).width = 40

  const hoja = (nombre: string, encabezado: string[], filas: (string | number)[][], dinero: (i: number) => boolean) => {
    const h = libro.addWorksheet(nombre, { views: [{ state: 'frozen', ySplit: 1 }] })
    tabla(h, encabezado, filas, dinero)
    h.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: encabezado.length } }
    anchos(h)
  }
  const comunes = (v: VentaDelMes) => [
    ticketDeLaVenta(v.folio) ?? '',
    v.folio,
    fecha(v.fecha),
    formaDe(v.forma),
    v.formas.length > 1 ? v.formas.map(f => `${formaDe(f.forma)} $${pesos(f.cents).toFixed(2)}`).join(' + ') : '',
  ]
  const encabezadoComun = [x('ticket'), x('folio'), x('fecha'), x('forma'), x('pagoCon')]
  hoja(
    x('hojas.ventas'),
    [...encabezadoComun, x('estado'), x('factura'), x('cobrado'), x('devuelto'), x('falta'), ...encabezadoDeTasas],
    a.ventas.map(v => [
      ...comunes(v),
      x(`estados.${v.estado}`),
      v.factura ?? '',
      pesos(v.cobradoCents),
      v.devueltoCents ? pesos(v.devueltoCents) : '',
      ...(v.estado === 'FALTA'
        ? [pesos(v.cobradoCents), ...importesDeTasas(q => v.iva.find(i => i.tasa === q))]
        : ['', ...encabezadoDeTasas.map(() => '')]),
    ]),
    i => i > 7,
  )
  hoja(
    x('hojas.productos'),
    [x('producto'), x('tasa'), x('cantidad'), x('falta')],
    a.productos.map(p => [
      p.nombre ?? x('sinDesglose'),
      x(`tasas.${p.tasa}`),
      Math.round(p.cantidad * 1000) / 1000 || '',
      pesos(p.totalCents),
    ]),
    i => i === 4,
  )
  const porRevisar = a.ventas.filter(v => v.estado === 'REVISAR')
  if (porRevisar.length)
    hoja(
      x('hojas.revisar'),
      [...encabezadoComun, x('cobrado'), x('devuelto'), x('motivo')],
      porRevisar.map(v => [...comunes(v), pesos(v.cobradoCents), pesos(v.devueltoCents), v.motivo ?? '']),
      i => i === 6 || i === 7,
    )
  return libro
}
