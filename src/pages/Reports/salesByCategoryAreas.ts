/**
 * Reporte «Ventas por categoría»: junta las categorías bajo su ÁREA de reportes, con un subtotal por área
 * (hz:5fad4f26:D1, founder 1-dic-2026). Puro: sin React ni red.
 *
 * El servidor manda `reportArea` en cada categoría sólo si ALGUNA categoría del negocio tiene área. Sin ese campo
 * (`hayAreas` = false) el reporte y su CSV son EXACTAMENTE los de siempre. El total general nunca se recalcula aquí: sale
 * del servidor.
 */
import type { CategorySalesMetrics, SalesByCategoryResponse } from '@/services/reports/salesByCategory.service'
import { centavosVisibles, importeVisible } from '@/utils/importeVisible'

export type CampoOrden = 'categoryName' | 'itemsSold' | 'unitsSold' | 'grossSales' | 'discounts'
export interface OrdenCategorias {
  field: CampoOrden
  direction: 'asc' | 'desc'
}

export interface GrupoDeArea {
  /** `null` = las categorías sin área (siempre el último grupo). */
  area: string | null
  categorias: CategorySalesMetrics[]
  subtotal: { itemsSold: number; unitsSold: number; grossSales: number; discounts: number; netSales: number }
}

/** ¿El negocio usa áreas? (alguna categoría del reporte trae una). Con `false`, el reporte se pinta como siempre. */
export function hayAreas(categorias: readonly CategorySalesMetrics[]): boolean {
  return categorias.some(c => typeof c.reportArea === 'string' && c.reportArea.trim() !== '')
}

/** El comparador de siempre de la tabla (texto con `localeCompare`; lo demás, numérico). */
function comparar(a: string | number, b: string | number, direction: 'asc' | 'desc'): number {
  if (typeof a === 'string' && typeof b === 'string') return direction === 'asc' ? a.localeCompare(b) : b.localeCompare(a)
  const numA = Number(a) || 0
  const numB = Number(b) || 0
  return direction === 'asc' ? numA - numB : numB - numA
}

/** Las categorías en el orden de la tabla. Es el orden que el reporte ya usaba, movido aquí sin cambiarlo. */
export function ordenarCategorias(categorias: readonly CategorySalesMetrics[], orden: OrdenCategorias): CategorySalesMetrics[] {
  return [...categorias].sort((a, b) => comparar(a[orden.field], b[orden.field], orden.direction))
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
    },
  }))

  return grupos.sort((a, b) => {
    if ((a.area === null) !== (b.area === null)) return a.area === null ? 1 : -1
    return orden.field === 'categoryName'
      ? comparar(a.area ?? '', b.area ?? '', orden.direction)
      : comparar(a.subtotal[orden.field], b.subtotal[orden.field], orden.direction)
  })
}

export interface EncabezadosCsv {
  categoria: string
  articulos: string
  unidades: string
  brutas: string
  descuentos: string
  participacion: string
  total: string
  /** Sólo se usan cuando el negocio tiene áreas. */
  area: string
  sinArea: string
  subtotal: string
}

const porcentaje = (parte: number, total: number) => `${(total > 0 ? (parte / total) * 100 : 0).toFixed(1)}%`

/**
 * El texto completo del CSV (con BOM para que Excel lea bien los acentos).
 *
 * Sin áreas es el archivo de siempre, celda por celda. Con áreas lleva una columna «Área» AL FINAL (las columnas de siempre no
 * cambian de lugar), las categorías van juntas por área y cada área cierra con su renglón de subtotal.
 *
 * En los dos modos una comilla dentro de una celda se duplica (RFC 4180, igual que «Ventas por artículo»): antes, una categoría o
 * un área llamada `Barra "Norte"` partía el renglón.
 *
 * Los importes llevan los centavos que enseña la pantalla (`importeVisible`): el archivo dice lo mismo que la tabla, renglón por
 * renglón, y cada subtotal es la suma de sus renglones. El total general es el del servidor.
 */
export function csvDeVentasPorCategoria(
  categorias: readonly CategorySalesMetrics[],
  totales: SalesByCategoryResponse['totals'],
  orden: OrdenCategorias,
  encabezados: EncabezadosCsv,
): string {
  const conAreas = hayAreas(categorias)
  const totalGross = totales.grossSales || 0
  const rows: string[][] = []

  const fila = (c: Pick<CategorySalesMetrics, 'itemsSold' | 'unitsSold' | 'grossSales' | 'discounts'>, nombre: string) => [
    nombre,
    c.itemsSold.toString(),
    c.unitsSold.toString(),
    importeVisible(c.grossSales),
    importeVisible(c.discounts),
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
  ])

  if (!conAreas) {
    ordenarCategorias(categorias, orden).forEach(cat => rows.push(fila(cat, cat.categoryName)))
  } else {
    for (const grupo of agruparPorArea(categorias, orden)) {
      const nombreDelArea = grupo.area ?? encabezados.sinArea
      grupo.categorias.forEach(cat => rows.push([...fila(cat, cat.categoryName), nombreDelArea]))
      rows.push([...fila(grupo.subtotal, encabezados.subtotal), nombreDelArea])
    }
  }

  rows.push([
    encabezados.total,
    totales.itemsSold.toString(),
    totales.unitsSold.toString(),
    importeVisible(totales.grossSales),
    importeVisible(totales.discounts),
    '100%',
    ...(conAreas ? [''] : []),
  ])

  return '\uFEFF' + rows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n')
}
