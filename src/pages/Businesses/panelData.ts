// Las cuentas del panel de varios negocios, sin React ni red: sumar por negocio, ordenar y buscar sucursales.
import { cambioDeCifra } from '@/lib/cambioDeCifra'
import { includesNormalized } from '@/lib/utils'
import type { Cifras, PanelDeNegocios, RenglonDeSucursal } from '@/services/businessPanel.service'

export interface NegocioDelPanel {
  organizationId: string
  name: string
  /** Un negocio con dos monedas sale dos veces: la llave de un renglón es negocio + moneda. */
  currency: string
  /** Las sucursales que se listan: sin las que nunca han vendido. */
  venues: RenglonDeSucursal[]
  /** Cuántas nunca han vendido («por abrir»). */
  porAbrir: number
  /** `null` = N/D: a una de sus sucursales no se le pudo leer. */
  current: Cifras | null
  compare: Cifras | null
}

export type OrdenDeSucursales = 'sales' | 'change' | 'lastSale'

const seLista = (v: RenglonDeSucursal) => v.state !== 'never_sold'

/** De mayor a menor; sin cifra (`null`), al final; empata por nombre. */
function mayorPrimero<T extends { name: string }>(filas: T[], cifra: (fila: T) => number | null): T[] {
  return [...filas].sort((a, b) => {
    const x = cifra(a)
    const y = cifra(b)
    if (x === y) return a.name.localeCompare(b.name, 'es')
    if (x === null) return 1
    if (y === null) return -1
    return y - x
  })
}

const ventasNetas = (fila: { current: Cifras | null }) => fila.current?.netSales ?? null

/** Suma en centavos. Con una sola sin leer no hay total: una suma corta mentiría. */
function sumar(lista: (Cifras | null)[]): Cifras | null {
  if (lista.some(c => !c)) return null
  const pesos = (cifra: (c: Cifras) => number) => lista.reduce((total, c) => total + Math.round(cifra(c) * 100), 0) / 100
  const transactions = lista.reduce((total, c) => total + c.transactions, 0)
  // Aproximada: `Cifras` no trae lo cobrado, así que se rearma con medias ya redondeadas (Σ(media × cobros) / Σ cobros); puede
  // diferir un centavo de la del total.
  const cobrado = lista.reduce((total, c) => total + Math.round(c.averageSale * 100) * c.transactions, 0)
  return {
    netSales: pesos(c => c.netSales),
    grossSales: pesos(c => c.grossSales),
    discounts: pesos(c => c.discounts),
    refunds: pesos(c => c.refunds),
    unpaid: pesos(c => c.unpaid),
    transactions,
    averageSale: transactions ? Math.round(cobrado / transactions) / 100 : 0,
  }
}

export function renglonesPorNegocio(panel: PanelDeNegocios): NegocioDelPanel[] {
  const nombres = new Map(panel.organizations.map(o => [o.id, o.name]))
  const grupos = new Map<string, RenglonDeSucursal[]>()
  for (const v of panel.venues) {
    const llave = `${v.organizationId}:${v.currency}`
    const grupo = grupos.get(llave)
    if (grupo) grupo.push(v)
    else grupos.set(llave, [v])
  }
  const negocios = [...grupos.values()].map(suyas => ({
    organizationId: suyas[0].organizationId,
    name: nombres.get(suyas[0].organizationId) ?? '',
    currency: suyas[0].currency,
    venues: suyas.filter(seLista),
    porAbrir: suyas.filter(v => !seLista(v)).length,
    current: sumar(suyas.map(v => v.current)),
    compare: sumar(suyas.map(v => v.compare)),
  }))
  return mayorPrimero<NegocioDelPanel>(negocios, ventasNetas)
}

const CIFRA_DEL_ORDEN: Record<OrdenDeSucursales, (v: RenglonDeSucursal) => number | null> = {
  sales: ventasNetas,
  // 'change' y 'lastSale' van en negativo: «mayor primero» deja arriba el problema (la que más baja, la que lleva más sin vender).
  change: v => {
    const cambio = cambioDeCifra(v.current?.netSales, v.compare?.netSales)
    return typeof cambio === 'number' ? -cambio : null // 'nuevo' (contra $0) no es una cifra comparable
  },
  lastSale: v => (v.lastSaleAt ? -Date.parse(v.lastSaleAt) : null),
}

export function ordenarYBuscar(venues: RenglonDeSucursal[], orden: OrdenDeSucursales, texto: string): RenglonDeSucursal[] {
  const buscado = texto.trim()
  const filas = venues.filter(v => seLista(v) && includesNormalized(v.name, buscado))
  const ordenadas = mayorPrimero(filas, CIFRA_DEL_ORDEN[orden])
  if (orden === 'sales') return ordenadas
  // En «cambio» y «última venta» arriba va el problema de hoy: una suspendida o cerrada va al final.
  return [...ordenadas.filter(v => v.state === 'open'), ...ordenadas.filter(v => v.state !== 'open')]
}
