import api from '@/api'

// Impresoras y estaciones (print stations) — configuración FREE de ruteo de comandas
// cocina/barra. Cada endpoint responde { success, data } y aquí devolvemos res.data.data.
// Base: /api/v1/dashboard/venues/${venueId}/print-stations

const base = (venueId: string) => `/api/v1/dashboard/venues/${venueId}/print-stations`

// ── Tipos (espejo del backend) ────────────────────────────────────────────────

export type PrinterConnectionType = 'NETWORK' | 'BLUETOOTH' | 'USB_SPOOLER' | 'TERMINAL_INTERNAL' | 'POS_INTERNAL'

export interface Printer {
  id: string
  venueId: string
  name: string
  connectionType: PrinterConnectionType
  stableKey: string | null
  address: string | null
  paperWidthMm: number // 58 | 72 (80 mm de 42 columnas) | 80
  /** Corrimiento a la derecha en columnas (ESC/POS `GS L`). 0 = sin corrimiento. */
  leftMarginChars: number
  charset: string
  active: boolean
  lastStatus: string | null
  lastSeenAt: string | null
}

export interface PrintStation {
  id: string
  venueId: string
  name: string
  printerId: string | null
  copies: number
  isDefault: boolean
  /** ¿Aquí se empaca? Recibe el ticket consolidado del pedido de reparto. UNA por negocio. */
  isPacking: boolean
  /** «Se atiende con pantalla de cocina». Prender pasa por la puerta de lanzamiento y el plan Pro (etapa 3, servidor). */
  hasKitchenDisplay: boolean
  /** Desde cuándo la pantalla de esta estación enseña comandas: el servidor lo sella al prenderla (etapa 3). */
  kitchenDisplaySince?: string | null
  /**
   * `false` = «No lleva comanda»: lo ruteado aquí no imprime, no sale en pantalla y no avisa. Se elige AL CREAR y nunca
   * cambia; nunca lleva impresora, pantalla, empaque ni «por defecto». Un SERVIDOR viejo no lo manda ⇒ se lee como `true`.
   */
  sendsComanda?: boolean
  active: boolean
  displayOrder: number
  printer?: { id: string; name: string; active: boolean; lastStatus: string | null } | null
}

export interface Gateway {
  id: string
  venueId: string
  terminalId: string
  address: string | null
  active: boolean
  lastHeartbeat: string | null
}

export interface RoutingPagination {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export interface RoutingQuery {
  section: 'categories' | 'products' | 'summary'
  page?: number
  pageSize?: number
  search?: string
  categoryId?: string
}

export interface RoutingCategory {
  productCount?: number
  id: string
  name: string
  printStationId: string | null
  /** Aparatos claros: sus productos los vende una PC de un área de vales SIN comanda (sólo sacan vale). Un SERVIDOR viejo no lo manda. */
  areaTicketOnly?: boolean
}

export interface RoutingProduct {
  id: string
  name: string
  categoryId: string | null
  printStationId: string | null
  /** Variantes: si viene, es una variante de la familia; su impresora es del padre (el server rechaza cambiarla aquí). */
  productGroupId?: string | null
  productGroupName?: string | null
}

export interface RoutingData {
  pagination?: RoutingPagination
  categories: RoutingCategory[]
  products: RoutingProduct[]
  unroutedCategories: number
  hasDefault: boolean
  /** Aparatos claros: de las `unroutedCategories`, cuántas son «Sólo vale». Sólo viene si el negocio tiene alguna. */
  areaTicketOnlyUnrouted?: number
  /** Aparatos claros: las áreas sin comanda que dejan categorías «Sólo vale», por nombre. */
  areasWithoutComanda?: Array<{ id: string; name: string }>
}

export interface PreviewPlan {
  stationId: string | null
  stationName: string | null
  unrouted: boolean
  /** `false` = la estación «No lleva comanda»: el simulador lo dice en vez de un destino. */
  sendsComanda?: boolean
  lines: { productName: string; quantity: number }[]
}

export interface PreviewResult {
  plans: PreviewPlan[]
  unrouted: boolean
}

// ── Payloads ─────────────────────────────────────────────────────────────────

export interface CreatePrinterInput {
  name: string
  connectionType?: PrinterConnectionType
  address?: string
  stableKey?: string
  paperWidthMm?: number
  leftMarginChars?: number
  charset?: string
}
// `address: null` limpia la dirección — es lo que manda el form al convertir una
// impresora existente en POS_INTERNAL (la integrada no lleva dirección).
export type UpdatePrinterInput = Partial<Omit<CreatePrinterInput, 'address'>> & { address?: string | null; active?: boolean }

export interface CreateStationInput {
  name: string
  printerId?: string | null
  copies?: number
  isDefault?: boolean
  isPacking?: boolean
  displayOrder?: number
  /** Sólo al crear, y sólo `false` (sin impresora, empaque ni «por defecto»): el servidor no deja cambiar el tipo. */
  sendsComanda?: false
}
export type UpdateStationInput = Partial<Omit<CreateStationInput, 'sendsComanda'>> & { active?: boolean }

export interface UpdateGatewayInput {
  terminalId: string
  address?: string
  active?: boolean
}

export interface UpdateRoutingInput {
  categories?: { id: string; printStationId: string | null }[]
  products?: { id: string; printStationId: string | null }[]
}

// ── Estaciones ─────────────────────────────────────────────────────────────

export async function getPrintStations(venueId: string): Promise<PrintStation[]> {
  const res = await api.get(`${base(venueId)}/`)
  return res.data.data
}

export interface PrintStationsConfig {
  stations: PrintStation[]
  /**
   * Puerta de lanzamiento del servidor (`PANTALLA_ABIERTA_A_CLIENTES`, fase 3.6 de la pantalla de cocina). Un servidor
   * anterior a la etapa 3 no manda el campo ⇒ se lee como CERRADA: nunca se le ofrece al cliente algo que el servidor no
   * conoce.
   */
  kitchenDisplayOpenToClients: boolean
}

/** Estaciones + puerta de lanzamiento (misma ruta que `getPrintStations`). Clave: `['printStations', venueId, 'config']`. */
export async function getPrintStationsConfig(venueId: string): Promise<PrintStationsConfig> {
  const res = await api.get(`${base(venueId)}/`)
  return { stations: res.data.data, kitchenDisplayOpenToClients: res.data.kitchenDisplayOpenToClients === true }
}

export async function createPrintStation(venueId: string, body: CreateStationInput): Promise<PrintStation> {
  const res = await api.post(`${base(venueId)}/`, body)
  return res.data.data
}

export async function updatePrintStation(venueId: string, stationId: string, body: UpdateStationInput): Promise<PrintStation> {
  const res = await api.put(`${base(venueId)}/${stationId}`, body)
  return res.data.data
}

export async function setPrintStationKitchenDisplay(venueId: string, stationId: string, enabled: boolean): Promise<PrintStation> {
  const res = await api.put(`${base(venueId)}/${stationId}/kitchen-display`, { enabled })
  return res.data.data
}

export async function deletePrintStation(venueId: string, stationId: string): Promise<{ id: string; deleted: boolean }> {
  const res = await api.delete(`${base(venueId)}/${stationId}`)
  return res.data.data
}

// ── Impresoras ───────────────────────────────────────────────────────────────

export async function getPrinters(venueId: string): Promise<Printer[]> {
  const res = await api.get(`${base(venueId)}/printers`)
  return res.data.data
}

export async function createPrinter(venueId: string, body: CreatePrinterInput): Promise<Printer> {
  const res = await api.post(`${base(venueId)}/printers`, body)
  return res.data.data
}

export async function updatePrinter(venueId: string, printerId: string, body: UpdatePrinterInput): Promise<Printer> {
  const res = await api.put(`${base(venueId)}/printers/${printerId}`, body)
  return res.data.data
}

export async function deletePrinter(venueId: string, printerId: string): Promise<{ id: string; deleted: boolean }> {
  const res = await api.delete(`${base(venueId)}/printers/${printerId}`)
  return res.data.data
}

// ── Gateway ─────────────────────────────────────────────────────────────────

/** Una estación cuya impresora no está sacando comandas (hz:ffa5d034:D3). `stale` = el aparato que lo dijo dejó de reportar. */
export interface KitchenPendingAlert {
  key: string
  station: string
  since: string
  total: number
  stale: boolean
  lastSeenAt: string
  devices: { id: string; name: string | null }[]
  /** Hasta 20 por aparato; `total` es el número real. */
  tickets: { orderNumber: string; place: string | null; failedAt: string; items: { name: string; quantity: number }[] }[]
}

export async function getKitchenPending(venueId: string): Promise<KitchenPendingAlert[]> {
  const res = await api.get(`${base(venueId)}/kitchen-pending`)
  return res.data.data.alerts
}

export async function getGateway(venueId: string): Promise<Gateway | null> {
  const res = await api.get(`${base(venueId)}/gateway`)
  return res.data.data
}

export async function updateGateway(venueId: string, body: UpdateGatewayInput): Promise<Gateway> {
  const res = await api.put(`${base(venueId)}/gateway`, body)
  return res.data.data
}

// ── Ruteo ─────────────────────────────────────────────────────────────────

export async function getRouting(venueId: string, query: RoutingQuery): Promise<RoutingData> {
  const res = await api.get(`${base(venueId)}/routing`, { params: query })
  return res.data.data
}

export async function updateRouting(
  venueId: string,
  body: UpdateRoutingInput,
): Promise<{ categoriesUpdated: number; productsUpdated: number }> {
  const res = await api.put(`${base(venueId)}/routing`, body)
  return res.data.data
}

export async function previewRouting(venueId: string, body: { items: { productId: string; quantity: number }[] }): Promise<PreviewResult> {
  const res = await api.post(`${base(venueId)}/routing/preview`, body)
  return res.data.data
}
