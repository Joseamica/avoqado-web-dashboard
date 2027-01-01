// El panel de varios negocios: una sola respuesta con las cifras de todas las sucursales del dueño. Los tipos son los que contesta
// el SERVIDOR, con sus mismos nombres.
import api from '@/api'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'

export interface PanelQuery {
  period: 'today' | 'yesterday' | 'custom'
  /** 'YYYY-MM-DD', días de negocio; sólo viajan con `custom`. */
  from?: string
  to?: string
  venueIds?: string[]
}

export type PanelScope = { kind: 'ALL' } | { kind: 'ORGANIZATION'; organizationId: string }

export interface Cifras {
  netSales: number
  grossSales: number
  discounts: number
  refunds: number
  unpaid: number
  transactions: number
  /** Ventas: una pagada en varios cobros cuenta una vez. Ausente con un SERVIDOR viejo. */
  salesCount?: number
  /** `salesAmount` entre `salesCount`. */
  averageSale: number
  /** Lo cobrado. */
  collected: number
  /**
   * Lo de esas ventas (un encargo entra entero el día en que quedó pagado, no sus abonos): la media de varias sucursales sale de sumar
   * esto, no de sus medias. Ausente con un SERVIDOR viejo: es `collected`.
   */
  salesAmount?: number
}

export interface RenglonDeSucursal {
  venueId: string
  slug: string
  name: string
  organizationId: string
  currency: string
  timezone: string
  state: 'open' | 'suspended' | 'closed' | 'never_sold'
  /** `null` = no se pudo leer; nunca es 0. */
  current: Cifras | null
  compare: Cifras | null
  /** No viaja si no se pudo leer; `null` = nunca ha vendido. */
  lastSaleAt?: string | null
}

export type Cubeta = 'hour' | 'day' | 'month'

export interface TopProduct {
  organizationId: string
  name: string
  venues: number
  quantity: number
  revenue: number
  currency: string
}

export type PanelAlert =
  | { type: 'NO_SALES'; venueId: string; since: string; expected: number }
  /** `venues`: cuáles son, de la que lleva más tiempo sin vender a la que menos. */
  | { type: 'MANY_NO_SALES'; count: number; of: number; venues: { venueId: string; since: string }[] }
  | { type: 'TERMINAL_OFFLINE'; venueId: string; terminalName: string; since: string }

export interface PanelAlerts {
  /** Hasta 100. */
  items: PanelAlert[]
  total: number
}

interface AvisoDeUnDia {
  venueId: string
  /** Su día de negocio, `AAAA-MM-DD`. */
  day: string
}
interface AvisoDeCaja extends AvisoDeUnDia {
  sessionId: string
  /** Sólo si la sucursal tiene más de una caja. */
  registerName: string | null
}
interface AvisoDeVentas extends AvisoDeUnDia {
  staffId: string | null
  staffName: string | null
  /** Cuántas ventas, o cuántos reembolsos. */
  count: number
  amount: number
  /** Si quien lo ve puede abrir Actividad en esa sucursal. */
  activity: boolean
}

/** Lo de ayer que se salió de lo normal, y lo que está agotado (hz:fefe1a4f:D11). */
export type PanelReviewItem =
  | (AvisoDeCaja & { type: 'CASH_SHORT_AGAIN'; amount: number; times: number })
  /** `amount`: en `CASH_SHORT_BY_FLOAT` es el fondo; en los demás, negativo si faltó. */
  | (AvisoDeCaja & { type: 'CASH_SHORT_BY_FLOAT' | 'CASH_DIFFERENCE'; amount: number })
  | (AvisoDeCaja & { type: 'CASH_NOT_COUNTED' })
  /** Una venta puede estar en más de un tipo: `kinds` puede sumar más que `count`. */
  | (AvisoDeVentas & { type: 'VOIDS'; kinds: Record<'cancelled' | 'voided' | 'comped' | 'discounted', number> })
  | (AvisoDeVentas & { type: 'REFUNDS' })
  | { type: 'PRODUCTS_OUT' | 'SUPPLIES_OUT'; venueId: string; count: number }

export interface PanelReview {
  /** Hasta 100, en el orden en que se enseñan. */
  items: PanelReviewItem[]
  total: number
  /** Lo que no se pudo leer en alguna sucursal: no es «no hubo nada». */
  unread: ('sales' | 'cash' | 'stock')[]
  /** Las sucursales cuyo plan no trae esa revisión. */
  withoutPlan: { sales: string[]; cash: string[] }
}

/** A qué cuenta se cobró, en pesos. */
export interface PanelAccounts {
  /** De la que más cobró a la que menos. */
  accounts: {
    id: string
    name: string
    affiliation: string | null
    legalName: string | null
    collected: number
    transactions: number
    venueIds: string[]
  }[]
  /** Ya con `cashRounding`. */
  cash: number
  /** Con signo; informativo, ya va dentro de `cash`. */
  cashRounding: number
  online: number
  other: number
  total: number
  foreign: { currency: string; collected: number }[]
}

export interface PanelDeNegocios {
  asOf: string
  period: {
    kind: 'today' | 'yesterday' | 'custom'
    from: string
    to: string
    untilSameTime: boolean
    compareFrom: string
    compareTo: string
    compareMode: 'same_weekday' | 'previous_period'
    /** La zona de estas fechas: la de más sucursales suyas, contando las cerradas que no se ven. */
    timezone: string
  }
  /** `null` si no se leyó ninguna sucursal de esa moneda. */
  totals: { currency: string; current: Cifras | null; compare: Cifras | null }[]
  series: { unit: Cubeta; currency: string; points: { key: string; current: number; compare: number | null }[] }[]
  organizations: { id: string; name: string }[]
  venues: RenglonDeSucursal[]
  /** Todas las suyas, también las cerradas: no cambian con las fechas ni con las que se pidan. */
  venueOptions: { venueId: string; name: string; organizationName: string; closed: boolean }[]
  venuesTotal: number
  /** Las que ve sin ser su dueño. No viaja si todas son suyas. */
  managed?: string[]
  /** Cuántas más tendría si el plan de ésas las dejara ver juntas. No es `review.withoutPlan`. */
  withoutPlan?: { venues: number }
  truncated: boolean
  /** venueIds cuya cifra no se pudo leer. */
  incomplete: string[]
  /** No viaja si el periodo no es hoy. */
  alerts?: PanelAlerts | null
  /** Sólo con «Hoy». No viaja con un SERVIDOR anterior. */
  review?: PanelReview
  /** Su puesto no ve todo lo que se revisa (caja, existencias o terminales) en alguna que no es suya. Sólo viaja si es cierto. */
  alertsLimited?: true
  topProducts: TopProduct[] | null
  /** No viaja con un SERVIDOR anterior; `null` = no se pudo leer. */
  accounts?: PanelAccounts | null
}

export async function getBusinessPanel(
  scope: PanelScope,
  { period, from, to, venueIds }: PanelQuery,
  lectura?: ConfigDeLectura,
): Promise<PanelDeNegocios> {
  const config = {
    ...lectura,
    params: {
      period,
      ...(period === 'custom' && { from, to }),
      ...(venueIds?.length && { venueIds: venueIds.join(',') }),
    },
  }
  // Cada ruta va escrita en su llamada: así `check:endpoints` las ve.
  const response =
    scope.kind === 'ORGANIZATION'
      ? await api.get<{ data: PanelDeNegocios }>(`/api/v1/dashboard/organizations/${scope.organizationId}/panel`, config)
      : await api.get<{ data: PanelDeNegocios }>('/api/v1/dashboard/my-businesses/overview', config)
  return response.data.data
}
