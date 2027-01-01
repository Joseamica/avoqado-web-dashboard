/** Encargos: API del panel (`/api/v1/dashboard/venues/:venueId/work-orders`). El SERVIDOR contesta el objeto directo, sin `{ success, data }`. */
import api from '@/api'
import type { ConfigDeLectura } from '@/lib/reintentoSinPermiso'
import type {
  AbonoInput,
  AjustesInput,
  BorradorInput,
  CajasAbiertas,
  ColumnaDelTablero,
  CorreccionInput,
  CrearInput,
  EventoDeEncargo,
  FichaVista,
  ListaVista,
  PaginaDeColumna,
  RegresoInput,
  RespuestaDeAjustes,
  VistaDeLista,
} from '@/types/workOrder'

export interface FiltrosDeEncargos {
  view: VistaDeLista
  stageId?: string
  q?: string
}
type Pagina = { page: number; pageSize: number }

/** Lo escondido se contesta aquí, con 200 y `{ available: false }`; las demás rutas dan 404. `deFondo` (ver `api.ts`): la que pide el menú. */
export async function getWorkOrderSettings(venueId: string, opciones?: { deFondo?: true; timeout: number }): Promise<RespuestaDeAjustes> {
  return (await api.get(`/api/v1/dashboard/venues/${venueId}/work-orders/settings`, opciones)).data
}

export async function updateWorkOrderSettings(venueId: string, input: AjustesInput): Promise<RespuestaDeAjustes> {
  return (await api.put(`/api/v1/dashboard/venues/${venueId}/work-orders/settings`, input)).data
}

export async function listWorkOrders(venueId: string, filtros: FiltrosDeEncargos & Pagina, config?: ConfigDeLectura): Promise<ListaVista> {
  const { stageId, q, ...params } = filtros
  return (
    await api.get(`/api/v1/dashboard/venues/${venueId}/work-orders`, {
      ...config,
      params: { ...params, stageId: stageId || undefined, q: q || undefined },
    })
  ).data
}

export async function getWorkOrderBoard(
  venueId: string,
  config?: ConfigDeLectura,
): Promise<{ columns: ColumnaDelTablero[]; pageSize: number }> {
  return (await api.get(`/api/v1/dashboard/venues/${venueId}/work-orders/board`, config)).data
}

export async function getWorkOrderColumn(
  venueId: string,
  column: string,
  params: Pagina,
  config?: ConfigDeLectura,
): Promise<PaginaDeColumna> {
  return (await api.get(`/api/v1/dashboard/venues/${venueId}/work-orders/board/${column}`, { ...config, params })).data
}

export async function createWorkOrder(venueId: string, input: CrearInput): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders`, input)).data
}

export async function getWorkOrder(venueId: string, id: string, config?: ConfigDeLectura & { deFondo?: true }): Promise<FichaVista> {
  return (await api.get(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}`, config)).data
}

export async function getWorkOrderHistory(
  venueId: string,
  id: string,
  params: Pagina,
): Promise<{ events: EventoDeEncargo[]; total: number }> {
  return (await api.get(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/history`, { params })).data
}

export async function saveWorkOrderDraft(
  venueId: string,
  id: string,
  input: { expectedVersion: number; draft: BorradorInput },
): Promise<FichaVista> {
  return (await api.put(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/draft`, input)).data
}

export async function discardWorkOrderChange(venueId: string, id: string, expectedVersion: number): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/discard-change`, { expectedVersion })).data
}

export async function sendWorkOrder(venueId: string, id: string, expectedVersion: number): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/send`, { expectedVersion })).data
}

export async function approveWorkOrder(
  venueId: string,
  id: string,
  input: { expectedVersion: number; quoteNumber: number },
): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/approve`, input)).data
}

export async function moveWorkOrderDate(
  venueId: string,
  id: string,
  input: { expectedVersion: number; promisedOn: string | null; promisedTime: string | null },
): Promise<FichaVista> {
  return (await api.put(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/promised`, input)).data
}

export async function renewWorkOrderLink(venueId: string, id: string, expectedVersion: number): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/new-link`, { expectedVersion })).data
}

/** `keep`: lo que se queda el negocio, como lo leyó la persona (`money.received`). Sin él, el SERVIDOR entiende $0. */
export async function cancelWorkOrder(
  venueId: string,
  id: string,
  input: { expectedVersion: number; reason: string; keep?: number },
): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/cancel`, input)).data
}

/** `to`: el id de una etapa viva, o 'ready'. Gana el último destino: no lleva versión. */
export async function moveWorkOrderItem(venueId: string, id: string, itemId: string, to: string): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/items/${itemId}/move`, { to })).data
}

/**
 * `clientKey`: una por foto. Con la misma, el SERVIDOR contesta lo mismo sin guardarla dos veces, así que un corte de red se repite solo. Los 60 s son
 * de las dos vueltas juntas: un archivo no pasa por el guardado seguro del panel, y sin plazo un SERVIDOR mudo dejaba la pantalla sin salida.
 */
export async function uploadWorkOrderPhoto(
  venueId: string,
  id: string,
  itemId: string,
  photo: File,
  clientKey: string,
): Promise<{ photoId: string }> {
  const body = new FormData()
  body.append('photo', photo)
  body.append('clientKey', clientKey)
  return (
    await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/items/${itemId}/photos`, body, {
      repetible: true,
      signal: AbortSignal.timeout(60_000),
    })
  ).data
}

export async function deleteWorkOrderPhoto(venueId: string, id: string, photoId: string, expectedVersion: number): Promise<FichaVista> {
  return (await api.delete(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/photos/${photoId}`, { params: { expectedVersion } })).data
}

// ---------- Dinero y entrega ----------
// Sin `timeout`, `signal` ni otra configuración: con ella saldrían del guardado seguro (`esDeAqui`, `lib/guardadoSeguro.ts`), que es quien averigua si
// lo que se cortó sí se anotó. Se piden desde `useEnvioDeDinero`. Sólo «quitar de la terminal» va fuera: repetirlo no cambia nada.

export async function getCashRegisters(venueId: string, config?: ConfigDeLectura): Promise<CajasAbiertas> {
  return (await api.get(`/api/v1/dashboard/venues/${venueId}/work-orders/cash-registers`, config)).data
}

export async function addWorkOrderPayment(venueId: string, id: string, input: AbonoInput): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/payments`, input)).data
}

export async function correctWorkOrderPayment(venueId: string, id: string, paymentId: string, input: CorreccionInput): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/payments/${paymentId}/correct`, input)).data
}

export async function refundWorkOrderPayment(venueId: string, id: string, paymentId: string, input: RegresoInput): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/payments/${paymentId}/refund`, input)).data
}

/** Lo que se regresó vuelve a deberse. */
export async function markStillOwed(
  venueId: string,
  id: string,
  refundId: string,
  input: { expectedVersion: number; dueOn?: string },
): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/refunds/${refundId}/still-owed`, input)).data
}

/** `dueOn`: cuándo paga, si se entrega debiendo. */
export async function deliverWorkOrder(
  venueId: string,
  id: string,
  input: { expectedVersion: number; expectedRemaining: number; dueOn?: string },
): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/deliver`, input)).data
}

export async function undoDelivery(venueId: string, id: string, input: { expectedVersion: number }): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/undo-delivery`, input)).data
}

export async function forgiveWorkOrder(
  venueId: string,
  id: string,
  input: { expectedVersion: number; amount: number; reason: string },
): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/forgive`, input)).data
}

export async function sendToTerminal(
  venueId: string,
  id: string,
  input: { expectedVersion: number; expectedRemaining: number },
): Promise<FichaVista> {
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/terminal`, input)).data
}

/** Contesta la ficha de ahora, también si ya no estaba ahí o si ya se pagó. */
export async function removeFromTerminal(venueId: string, id: string): Promise<FichaVista> {
  const config = { repetible: true, timeout: 30_000 }
  return (await api.post(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/terminal/remove`, {}, config)).data
}

/** La facturó el contador por fuera, o ya no se dice. Sin versión: gana lo último que se pidió. */
export async function markInvoicedOutside(venueId: string, id: string, orderId: string, outside: boolean): Promise<FichaVista> {
  return (await api.put(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/accounts/${orderId}/invoiced-outside`, { outside })).data
}

/** Lo recibido antes de usar Avoqado; $0 lo quita. */
export async function setReceivedBefore(
  venueId: string,
  id: string,
  input: { expectedVersion: number; amount: number },
): Promise<FichaVista> {
  return (await api.put(`/api/v1/dashboard/venues/${venueId}/work-orders/${id}/received-before`, input)).data
}
