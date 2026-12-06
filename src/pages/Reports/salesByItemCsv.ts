/**
 * CSV de «Ventas por artículo». Se movió aquí, sin cambiar su salida, desde `handleExportCSV` de SalesByItem.tsx.
 * Puro: el componente sólo arma la descarga con lo que devuelve.
 */
import type { ItemSalesMetrics, SalesByItemResponse } from '@/services/reports/salesByItem.service'
import { centavosVisibles, importeVisible } from '@/utils/importeVisible'

export interface EncabezadosCsv {
  /** Etiqueta de la primera columna (Artículo, o la dimensión de «Mostrar por»). */
  primera: string
  /** Sólo con «Mostrar por: ninguno»: es cuando el reporte trae SKU, categoría y promociones. */
  producto?: { sku: string; categoria: string; promocion: string }
  unidad: string
  articulos: string
  unidades: string
  brutas: string
  descuentos: string
  /** Columna extra al final, sólo cuando `conFamilia`. */
  familia: string
  total: string
  /**
   * «Dentro de paquete» y el total de unidades (founder «B», 20-nov): dos columnas AL FINAL, sólo cuando se pasan (la pantalla las
   * pasa si el periodo trae extras ligados). Al final para que las columnas de siempre no cambien de lugar.
   */
  paquete?: { dentro: string; total: string }
  /**
   * «Mostrar por: Marca» (hz:5fad4f26:D18): los importes van con los centavos que enseña la pantalla (`importeVisible`) y, si por
   * centavos los renglones no suman el total del servidor, antes del total va el renglón del ajuste, como en la tabla. Sin esta llave
   * el archivo es el de siempre (con `toFixed`), así que los demás «Mostrar por» no cambian.
   */
  porMarca?: { ajuste: string }
}

/**
 * Lo que le falta (o le sobra) a la suma de los renglones, tal como se ven, para dar el total del SERVIDOR, en pesos. `null` = cuadran.
 * Mismo cálculo que «Ventas por categoría» con áreas: cada renglón se ve redondeado a centavos y el total se redondea una sola vez.
 */
export function ajusteDeRedondeo(
  filas: readonly Pick<ItemSalesMetrics, 'grossSales' | 'discounts'>[],
  totales: Pick<SalesByItemResponse['totals'], 'grossSales' | 'discounts'>,
): { grossSales: number; discounts: number } | null {
  const falta = (campo: 'grossSales' | 'discounts') =>
    centavosVisibles(totales[campo]) - filas.reduce((acc, f) => acc + centavosVisibles(f[campo]), 0)
  const grossSales = falta('grossSales')
  const discounts = falta('discounts')
  return grossSales === 0 && discounts === 0 ? null : { grossSales: grossSales / 100, discounts: discounts / 100 }
}

/** Devuelve el texto completo del archivo (con BOM para que Excel lea bien los acentos). */
export function csvDeVentas(
  filas: ItemSalesMetrics[],
  totales: SalesByItemResponse['totals'],
  encabezados: EncabezadosCsv,
  conFamilia: boolean,
): string {
  const rows: string[][] = []
  const importe = encabezados.porMarca ? importeVisible : (n: number) => n.toFixed(2)

  const headerRow = [encabezados.primera]
  if (encabezados.producto) {
    // La columna de promoción viaja al CSV: sin ella, exportar el mix pierde
    // justo el dato que explica por qué un producto trae descuento.
    headerRow.push(encabezados.producto.sku, encabezados.producto.categoria, encabezados.producto.promocion)
  }
  headerRow.push(encabezados.unidad, encabezados.articulos, encabezados.unidades, encabezados.brutas, encabezados.descuentos)
  // La familia va AL FINAL: así las columnas de siempre no cambian de lugar cuando el negocio empieza a usar familias.
  if (conFamilia) headerRow.push(encabezados.familia)
  if (encabezados.paquete) headerRow.push(encabezados.paquete.dentro, encabezados.paquete.total)
  rows.push(headerRow)

  // Plano: un renglón por variante (como Square), cada uno con el nombre de su venta.
  filas.forEach(item => {
    const dataRow = [item.productName]
    if (encabezados.producto) {
      dataRow.push(item.productSku || '', item.categoryName || '', (item.promotions ?? []).map(p => `${p.name} (${p.unitsSold})`).join(' · '))
    }
    dataRow.push(item.unit, item.itemsSold.toString(), item.unitsSold.toString(), importe(item.grossSales), importe(item.discounts))
    if (conFamilia) dataRow.push(item.productGroupName || '')
    if (encabezados.paquete) {
      dataRow.push(String(item.unitsInsidePackages ?? 0), String(item.totalUnits ?? item.unitsSold + (item.unitsInsidePackages ?? 0)))
    }
    rows.push(dataRow)
  })

  const ajuste = encabezados.porMarca ? ajusteDeRedondeo(filas, totales) : null
  if (encabezados.porMarca && ajuste) {
    const ajusteRow = [encabezados.porMarca.ajuste]
    if (encabezados.producto) ajusteRow.push('', '', '')
    ajusteRow.push('', '', '', importe(ajuste.grossSales), importe(ajuste.discounts))
    if (conFamilia) ajusteRow.push('')
    if (encabezados.paquete) ajusteRow.push('', '')
    rows.push(ajusteRow)
  }

  const totalsRow = [encabezados.total]
  if (encabezados.producto) totalsRow.push('', '', '')
  totalsRow.push('', totales.itemsSold.toString(), totales.unitsSold.toString(), importe(totales.grossSales), importe(totales.discounts))
  if (conFamilia) totalsRow.push('')
  if (encabezados.paquete) {
    const dentro = totales.unitsInsidePackages ?? 0
    totalsRow.push(String(dentro), String(totales.totalUnits ?? totales.unitsSold + dentro))
  }
  rows.push(totalsRow)

  // RFC 4180: una comilla dentro de la celda se duplica (antes, un nombre como Playera "Clásica" partía el renglón).
  return '\uFEFF' + rows.map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n')
}
