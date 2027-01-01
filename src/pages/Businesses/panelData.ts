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

/** La que más vende primero, moneda por moneda (en el orden en que llegan, el de los totales): dólares y pesos no se comparan. */
function porVentas<T extends { name: string; currency: string; current: Cifras | null }>(filas: T[]): T[] {
  const monedas = [...new Set(filas.map(f => f.currency))]
  return monedas.flatMap(m =>
    mayorPrimero(
      filas.filter(f => f.currency === m),
      f => f.current?.netSales ?? null,
    ),
  )
}

/** Cuántas ventas: un abono es un cobro y todavía no una venta (hz:57ef22f9). Un SERVIDOR viejo no las manda: cuentan los cobros. */
export const ventasDe = (c: Cifras): number => c.salesCount ?? c.transactions

/** Suma en centavos. Con una sola sin leer no hay total: una suma corta mentiría. */
function sumar(lista: (Cifras | null)[]): Cifras | null {
  if (lista.some(c => !c)) return null
  const centavos = (cifra: (c: Cifras) => number) => lista.reduce((total, c) => total + Math.round(cifra(c) * 100), 0)
  const pesos = (cifra: (c: Cifras) => number) => centavos(cifra) / 100
  const transactions = lista.reduce((total, c) => total + c.transactions, 0)
  const ventas = lista.reduce((total, c) => total + ventasDe(c), 0)
  return {
    netSales: pesos(c => c.netSales),
    grossSales: pesos(c => c.grossSales),
    discounts: pesos(c => c.discounts),
    refunds: pesos(c => c.refunds),
    unpaid: pesos(c => c.unpaid),
    transactions,
    salesCount: ventas,
    collected: pesos(c => c.collected),
    // Se divide una sola vez, como el SERVIDOR: con las medias ya redondeadas, la del negocio no cuadraba con la del total.
    averageSale: ventas ? Math.round(centavos(c => c.salesAmount ?? c.collected) / ventas) / 100 : 0,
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
  return porVentas(negocios)
}

/** El nombre del negocio, si hay más de uno que distinguir. */
export const negocioDe = ({ organizations }: Pick<PanelDeNegocios, 'organizations'>, organizationId: string | undefined): string | null =>
  organizations.length > 1 ? (organizations.find(o => o.id === organizationId)?.name ?? null) : null

/** ¿Todas las que puede ver son de un negocio? No cambia al filtrar: lo dicen las del filtro, no sólo las que salen. */
export const deUnSoloNegocio = ({ organizations, venueOptions }: Pick<PanelDeNegocios, 'organizations' | 'venueOptions'>): boolean =>
  organizations.length < 2 && new Set(venueOptions.map(v => v.organizationName)).size < 2

/** ¿La ve sin ser su dueño? Lo dice el SERVIDOR. */
export const esAjena = ({ managed }: Pick<PanelDeNegocios, 'managed'>, venueId: string): boolean => !!managed?.includes(venueId)

/** Las sucursales de esa moneda que no se pudieron leer: su total no las trae. */
export const faltanDe = (panel: PanelDeNegocios, currency: string): RenglonDeSucursal[] =>
  panel.venues.filter(v => v.currency === currency && panel.incomplete.includes(v.venueId))

const seLlama = (texto: string) => (v: RenglonDeSucursal) => includesNormalized(v.name, texto.trim())

/** Las que nunca han vendido no se listan; quien busca una por su nombre tiene que saber que existe. */
export const porAbrirLlamadas = (venues: RenglonDeSucursal[], texto: string): RenglonDeSucursal[] =>
  venues.filter(v => !seLista(v)).filter(seLlama(texto))

// En negativo: «mayor primero» deja arriba el problema (la que más baja, la que lleva más sin vender).
const CIFRA_DEL_ORDEN: Record<Exclude<OrdenDeSucursales, 'sales'>, (v: RenglonDeSucursal) => number | null> = {
  change: v => {
    const cambio = cambioDeCifra(v.current?.netSales, v.compare?.netSales)
    return typeof cambio === 'number' ? -cambio : null // 'nuevo' (contra $0) no es una cifra comparable
  },
  lastSale: v => (v.lastSaleAt ? -Date.parse(v.lastSaleAt) : null),
}

export function ordenarYBuscar(venues: RenglonDeSucursal[], orden: OrdenDeSucursales, texto: string): RenglonDeSucursal[] {
  const filas = venues.filter(seLista).filter(seLlama(texto))
  if (orden === 'sales') return porVentas(filas)
  const ordenadas = mayorPrimero(filas, CIFRA_DEL_ORDEN[orden])
  // Arriba va el problema de hoy: una suspendida o cerrada va al final.
  return [...ordenadas.filter(v => v.state === 'open'), ...ordenadas.filter(v => v.state !== 'open')]
}
