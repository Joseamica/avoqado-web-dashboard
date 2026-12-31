/**
 * Reporte «Ventas por categoría»: junta las categorías bajo su ÁREA de reportes, con un subtotal por área
 * (hz:5fad4f26:D1, founder 1-dic-2026). Puro: sin React ni red.
 *
 * El servidor manda `reportArea` en cada categoría sólo si ALGUNA categoría del negocio tiene área. Sin ese campo
 * (`hayAreas` = false) el reporte y su CSV son EXACTAMENTE los de siempre. El total general nunca se recalcula aquí: sale
 * del servidor, y si por centavos no coincide con la suma de los subtotales se enseña la diferencia (`ajusteDeRedondeo`).
 */
import type { CategorySalesMetrics, CostoDeLoVendido, SalesByCategoryResponse } from '@/services/reports/salesByCategory.service'
import { centavosVisibles, importeVisible } from '@/utils/importeVisible'

export type CampoOrden = 'categoryName' | 'itemsSold' | 'unitsSold' | 'grossSales' | 'discounts' | 'cost' | 'grossProfit' | 'margin'
export interface OrdenCategorias {
  field: CampoOrden
  direction: 'asc' | 'desc'
}

export interface GrupoDeArea {
  /** `null` = las categorías sin área (siempre el último grupo). */
  area: string | null
  categorias: CategorySalesMetrics[]
  subtotal: CostoDeLoVendido & { itemsSold: number; unitsSold: number; grossSales: number; discounts: number; netSales: number }
}

/** ¿La respuesta trae el costo? (hz:5fad4f26:D19; el SERVIDOR lo manda sólo a quien ve el inventario). */
export function hayCosto(categorias: readonly CategorySalesMetrics[]): boolean {
  return categorias.some(c => 'cost' in c)
}

/**
 * Margen = ganancia / ventas netas de lo que TIENE costo, en porcentaje (hz:5fad4f26:D19). Lo vendido sin costo no entra ni a la
 * ganancia ni al margen, en renglón, subtotal y total por igual (Codex D19 #9). `null` si no hay costo o no hubo ventas: la
 * pantalla enseña «—», nunca un 100 % inventado.
 */
export function margen(c: Pick<CostoDeLoVendido, 'grossProfit' | 'netSalesWithCost'> & { netSales: number }): number | null {
  const base = c.netSalesWithCost ?? c.netSales
  if (c.grossProfit === null || c.grossProfit === undefined || !(base > 0)) return null
  return (c.grossProfit / base) * 100
}

/**
 * El costo de un grupo de categorías (subtotal de un área), con la misma regla de centavos de la pantalla: la suma de lo que se
 * ve en cada renglón. `null` sólo si NINGUNA categoría del grupo tiene costo.
 */
function costoDelGrupo(lista: readonly CategorySalesMetrics[]): CostoDeLoVendido {
  if (!hayCosto(lista)) return {}
  const conCosto = lista.filter(c => c.cost !== null && c.cost !== undefined)
  const visible = (campo: 'cost' | 'grossProfit' | 'estimatedCost' | 'netSalesWithCost', de: readonly CategorySalesMetrics[]) =>
    de.reduce((acc, c) => acc + centavosVisibles(c[campo] ?? 0), 0) / 100
  return {
    cost: conCosto.length ? visible('cost', conCosto) : null,
    estimatedCost: visible('estimatedCost', lista),
    itemsWithoutCost: lista.reduce((acc, c) => acc + (c.itemsWithoutCost ?? 0), 0),
    netSalesWithCost: visible('netSalesWithCost', conCosto),
    grossProfit: conCosto.length ? visible('grossProfit', conCosto) : null,
  }
}

/** ¿El negocio usa áreas? (alguna categoría del reporte trae una). Con `false`, el reporte se pinta como siempre. */
export function hayAreas(categorias: readonly CategorySalesMetrics[]): boolean {
  return categorias.some(c => typeof c.reportArea === 'string' && c.reportArea.trim() !== '')
}

/**
 * El comparador de siempre de la tabla (texto con `localeCompare`; lo demás, numérico). Un valor que no se conoce (`null`: «Sin
 * costo», margen «—») va AL FINAL en los dos sentidos: no es un cero (Codex D19 #11).
 */
function comparar(a: string | number | null | undefined, b: string | number | null | undefined, direction: 'asc' | 'desc'): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1
  if (typeof a === 'string' && typeof b === 'string') return direction === 'asc' ? a.localeCompare(b) : b.localeCompare(a)
  const numA = Number(a) || 0
  const numB = Number(b) || 0
  return direction === 'asc' ? numA - numB : numB - numA
}

/** Las categorías en el orden de la tabla. Es el orden que el reporte ya usaba, movido aquí sin cambiarlo. */
export function ordenarCategorias(categorias: readonly CategorySalesMetrics[], orden: OrdenCategorias): CategorySalesMetrics[] {
  return [...categorias].sort((a, b) => comparar(valorParaOrdenar(a, orden.field), valorParaOrdenar(b, orden.field), orden.direction))
}

/** Lo que se compara al ordenar: el margen con la misma cuenta que lo enseña; un costo o ganancia desconocidos, `null`. */
function valorParaOrdenar(
  c: Omit<CategorySalesMetrics, 'categoryName'> & { categoryName?: string },
  campo: CampoOrden,
): string | number | null | undefined {
  if (campo === 'margin') return margen(c)
  return c[campo]
}

/**
 * Las categorías bajo su área. El `orden` de la tabla aplica a las áreas (por su nombre o por su subtotal) y, dentro de cada
 * una, a sus categorías. «Sin área» va siempre al final, la tabla se ordene como se ordene.
 */
export function agruparPorArea(categorias: readonly CategorySalesMetrics[], orden: OrdenCategorias): GrupoDeArea[] {
  const porArea = new Map<string | null, CategorySalesMetrics[]>()
  for (const c of categorias) {
    const area = typeof c.reportArea === 'string' && c.reportArea.trim() !== '' ? c.reportArea : null
    const lista = porArea.get(area)
    if (lista) lista.push(c)
    else porArea.set(area, [c])
  }

  // El dinero del subtotal es la suma de lo que SE VE en cada renglón, con la MISMA regla de centavos de la pantalla
  // (`centavosVisibles`, la de `Currency`), en centavos enteros. Sumar primero y redondear después daba $2.01 con dos renglones
  // de $1.00 (ventas por peso). No se reparten centavos para empatar con el total general: ése sigue saliendo del servidor.
  const suma = (lista: CategorySalesMetrics[], campo: 'itemsSold' | 'unitsSold') => lista.reduce((acc, c) => acc + c[campo], 0)
  const dinero = (lista: CategorySalesMetrics[], campo: 'grossSales' | 'discounts' | 'netSales') =>
    lista.reduce((acc, c) => acc + centavosVisibles(c[campo]), 0) / 100
  const grupos: GrupoDeArea[] = [...porArea].map(([area, lista]) => ({
    area,
    categorias: ordenarCategorias(lista, orden),
    subtotal: {
      itemsSold: suma(lista, 'itemsSold'),
      unitsSold: suma(lista, 'unitsSold'),
      grossSales: dinero(lista, 'grossSales'),
      discounts: dinero(lista, 'discounts'),
      netSales: dinero(lista, 'netSales'),
      ...costoDelGrupo(lista),
    },
  }))

  return grupos.sort((a, b) => {
    if ((a.area === null) !== (b.area === null)) return a.area === null ? 1 : -1
    return orden.field === 'categoryName'
      ? comparar(a.area ?? '', b.area ?? '', orden.direction)
      : comparar(valorParaOrdenar(a.subtotal, orden.field), valorParaOrdenar(b.subtotal, orden.field), orden.direction)
  })
}

/**
 * Lo que le falta (o le sobra) a la suma de los renglones para dar el total del SERVIDOR, en pesos. Cada renglón se ve redondeado
 * a centavos y el total se redondea una sola vez, así que con ventas por peso pueden diferir por centavos (dos renglones de
 * $1.004 se ven $1.00 y $1.00 y el total, $2.01). `null` = cuadran. Con áreas va como un renglón propio, en la tabla y en la
 * descarga: renglones → subtotales → ajuste → total, y todo lo que se ve suma el total.
 */
export function ajusteDeRedondeo(
  categorias: readonly CategorySalesMetrics[],
  totales: SalesByCategoryResponse['totals'],
): { grossSales: number; discounts: number; cost?: number; grossProfit?: number } | null {
  const falta = (campo: 'grossSales' | 'discounts' | 'cost' | 'grossProfit') =>
    centavosVisibles(totales[campo] ?? 0) - categorias.reduce((acc, c) => acc + centavosVisibles(c[campo] ?? 0), 0)
  const grossSales = falta('grossSales')
  const discounts = falta('discounts')
  // Con costo (hz:5fad4f26:D19) el costo y la ganancia también se ven por renglón y se redondean una vez en el total (Codex D19 #9).
  const conCosto = hayCosto(categorias) && totales.cost !== null && totales.cost !== undefined
  const cost = conCosto ? falta('cost') : 0
  const grossProfit = conCosto ? falta('grossProfit') : 0
  if (grossSales === 0 && discounts === 0 && cost === 0 && grossProfit === 0) return null
  return {
    grossSales: grossSales / 100,
    discounts: discounts / 100,
    ...(conCosto ? { cost: cost / 100, grossProfit: grossProfit / 100 } : {}),
  }
}

export interface EncabezadosCsv {
  categoria: string
  articulos: string
  unidades: string
  brutas: string
  descuentos: string
  participacion: string
  total: string
  /** Sólo se usan cuando la respuesta trae el costo (hz:5fad4f26:D19). */
  costo?: string
  ganancia?: string
  margen?: string
  costoEstimado?: string
  articulosSinCosto?: string
  sinCosto?: string
  /** Sólo se usan cuando el negocio tiene áreas. */
  area: string
  sinArea: string
  subtotal: string
  ajuste: string
}

const porcentaje = (parte: number, total: number) => `${(total > 0 ? (parte / total) * 100 : 0).toFixed(1)}%`

/**
 * El texto completo del CSV (con BOM para que Excel lea bien los acentos).
 *
 * Sin áreas es el archivo de siempre, celda por celda, con sus importes como siempre (`toFixed`). Con áreas lleva una columna
 * «Área» AL FINAL (las columnas de siempre no cambian de lugar), las categorías van juntas por área y cada área cierra con su
 * renglón de subtotal.
 *
 * En los dos modos una comilla dentro de una celda se duplica (RFC 4180, igual que «Ventas por artículo»): antes, una categoría o
 * un área llamada `Barra "Norte"` partía el renglón.
 *
 * Con áreas los importes llevan los centavos que enseña la pantalla (`importeVisible`): el archivo dice lo mismo que la tabla,
 * renglón por renglón, y cada subtotal es la suma de sus renglones. El total general es el del servidor; si por centavos no es la
 * suma de los subtotales, antes de él va el renglón del ajuste de redondeo, como en la tabla.
 */
export function csvDeVentasPorCategoria(
  categorias: readonly CategorySalesMetrics[],
  totales: SalesByCategoryResponse['totals'],
  orden: OrdenCategorias,
  encabezados: EncabezadosCsv,
  /** Se lo acaban de quitar y el reporte abierto todavía los trae (hz:e255fb63:D1). */
  veCostos = true,
): string {
  const conAreas = hayAreas(categorias)
  const totalGross = totales.grossSales || 0
  const rows: string[][] = []
  // Un negocio sin áreas recibe el archivo de siempre también en sus centavos (1.005 → «1.00»). Si el negocio SÍ tiene áreas
  // (el servidor manda el campo `reportArea`, aunque en el periodo todas vengan en null) el Total llega con precisión decimal
  // y van los centavos de la pantalla: con `toFixed` 12.495 salía «12.49» junto a renglones que suman 12.50 (auditoría r5).
  const negocioConAreas = conAreas || categorias.some(c => 'reportArea' in c)
  const importe = negocioConAreas ? importeVisible : (n: number) => n.toFixed(2)
  // Costo, ganancia, margen, costo estimado y artículos sin costo (hz:5fad4f26:D19): columnas AL FINAL, sólo si la respuesta las
  // trae (las de siempre no se mueven), con los centavos de la pantalla. Sin costo el renglón lo dice con texto, no con $0. Lo
  // estimado y lo que no tiene costo van en su columna, como en la pantalla: el archivo no los presenta como cifras definitivas
  // (Codex D19 #10).
  const conCosto = veCostos && hayCosto(categorias)
  const columnasDelCosto = (c: CostoDeLoVendido & { netSales: number }): string[] => {
    if (!conCosto) return []
    const sinCosto = (c.itemsWithoutCost ?? 0).toString()
    if (c.cost === null || c.cost === undefined) return [encabezados.sinCosto ?? '', '', '', '', sinCosto]
    const m = margen(c)
    return [
      importeVisible(c.cost),
      importeVisible(c.grossProfit ?? 0),
      m === null ? '' : `${m.toFixed(1)}%`,
      importeVisible(c.estimatedCost ?? 0),
      sinCosto,
    ]
  }

  const fila = (c: Pick<CategorySalesMetrics, 'itemsSold' | 'unitsSold' | 'grossSales' | 'discounts'>, nombre: string) => [
    nombre,
    c.itemsSold.toString(),
    c.unitsSold.toString(),
    importe(c.grossSales),
    importe(c.discounts),
    porcentaje(c.grossSales, totalGross),
  ]

  rows.push([
    encabezados.categoria,
    encabezados.articulos,
    encabezados.unidades,
    encabezados.brutas,
    encabezados.descuentos,
    encabezados.participacion,
    ...(conAreas ? [encabezados.area] : []),
    ...(conCosto
      ? [
          encabezados.costo ?? '',
          encabezados.ganancia ?? '',
          encabezados.margen ?? '',
          encabezados.costoEstimado ?? '',
          encabezados.articulosSinCosto ?? '',
        ]
      : []),
  ])

  if (!conAreas) {
    ordenarCategorias(categorias, orden).forEach(cat => rows.push([...fila(cat, cat.categoryName), ...columnasDelCosto(cat)]))
  } else {
    for (const grupo of agruparPorArea(categorias, orden)) {
      const nombreDelArea = grupo.area ?? encabezados.sinArea
      grupo.categorias.forEach(cat => rows.push([...fila(cat, cat.categoryName), nombreDelArea, ...columnasDelCosto(cat)]))
      rows.push([...fila(grupo.subtotal, encabezados.subtotal), nombreDelArea, ...columnasDelCosto(grupo.subtotal)])
    }
    const ajuste = ajusteDeRedondeo(categorias, totales)
    if (ajuste)
      rows.push([
        encabezados.ajuste,
        '',
        '',
        importe(ajuste.grossSales),
        importe(ajuste.discounts),
        '',
        '',
        ...(conCosto
          ? [
              ajuste.cost !== undefined ? importeVisible(ajuste.cost) : '',
              ajuste.grossProfit !== undefined ? importeVisible(ajuste.grossProfit) : '',
              '',
              '',
              '',
            ]
          : []),
      ])
  }

  rows.push([
    encabezados.total,
    totales.itemsSold.toString(),
    totales.unitsSold.toString(),
    importe(totales.grossSales),
    importe(totales.discounts),
    '100%',
    ...(conAreas ? [''] : []),
    ...columnasDelCosto(totales),
  ])

  return '\uFEFF' + rows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n')
}
