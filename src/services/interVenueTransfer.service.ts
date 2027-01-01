import api from '@/api'
import { PLAZO_CON_LLAVE } from '@/lib/respuestaDudosa'

export type InterVenueTransferMode = 'PULL' | 'PUSH'
export type InterVenueTransferStatus =
  | 'REQUESTED'
  | 'APPROVED'
  | 'IN_TRANSIT'
  | 'PARTIALLY_RECEIVED'
  | 'COMPLETED'
  | 'COMPLETED_WITH_VARIANCE'
  | 'REJECTED'
  | 'CANCELLED'
export type InterVenueTransferVarianceReason =
  | 'NOT_DISPATCHED'
  | 'DAMAGED'
  | 'LOST_IN_TRANSIT'
  | 'QUANTITY_ERROR'
  | 'OTHER'

export interface TransferVenue {
  id: string
  name: string
  operationalRole: 'STORE' | 'CEDIS' | 'HYBRID'
  salesEnabled?: boolean
}

export interface InterVenueTransferListItem {
  id: string
  number: string
  externalReference: string | null
  mode: InterVenueTransferMode
  status: InterVenueTransferStatus
  sourceVenueId: string
  destinationVenueId: string
  sourceVenue: TransferVenue
  destinationVenue: TransferVenue
  requestedAt: string
  createdAt: string
  _count: { items: number; receipts: number }
}

export interface TransferAllocation {
  id: string
  quantityDispatched: string
  quantityReceived: string
  costPerUnit: string
  sourceReceivedDate: string
  expirationDate: string | null
  allocationOrder: number
  sourceBatch: { batchNumber: string }
  destinationBatch: { batchNumber: string } | null
}

export interface InterVenueTransferItem {
  id: string
  unit: string
  quantityRequested: string
  quantityDispatched: string
  quantityReceived: string
  quantityVarianceResolved: string
  dispatchShortfallReason: string | null
  notes: string | null
  /**
   * CEDIS fase 2 (hz:5e629f81:D4): «3 cajas» en lugar de kilos. Todo opcional: un SERVIDOR viejo no lo manda. El `name` del insumo ya
   * trae la presentación y el área («Huevo · caja · Pastelería»): no se repiten.
   */
  presentationName?: string | null
  /** Cuántas unidades base trae una. Congelada al crear el traslado. */
  presentationFactor?: string | null
  presentationQuantityRequested?: string | null
  /** `null` si lo que salió no es un número exacto de presentaciones (entonces vale `quantityDispatched`). */
  presentationQuantityDispatched?: string | null
  presentationQuantityReceived?: string | null
  /** Cuántas faltan por recibir, sólo si son un número exacto. */
  presentationQuantityPending?: string | null
  /** Precio de surtido por presentación e importe del renglón, en pesos con IVA. `null` = sin precio. Los calcula sólo el SERVIDOR. */
  unitPrice?: string | null
  amount?: string | null
  destinationArea?: string | null
  sourceRawMaterial: { id: string; name: string; sku: string; unit: string; storageLocation?: string | null }
  destinationRawMaterial: { id: string; name: string; sku: string; unit: string }
  allocations: TransferAllocation[]
}

export interface InterVenueTransferDetail extends Omit<InterVenueTransferListItem, '_count'> {
  organizationId: string
  /** Sube con cada acción de una persona. Viaja como `expectedVersion` para que una captura vieja no entre (hz:35560d5d:D1). */
  version: number
  notes: string | null
  requestedByStaffId: string
  requestedAt: string
  approvedByStaffId: string | null
  approvedAt: string | null
  rejectedAt: string | null
  rejectionReason: string | null
  cancelledAt: string | null
  cancellationReason: string | null
  dispatchedAt: string | null
  completedAt: string | null
  fiscalUuid: string | null
  fiscalReference: string | null
  /** Suma de los importes; `null` = ningún renglón con precio. Sin el campo, el SERVIDOR todavía no hace remisiones. */
  totalAmount?: string | null
  items: InterVenueTransferItem[]
  receipts: Array<{
    id: string
    receivedAt: string
    receivedByStaffId: string
    notes: string | null
    lines: Array<{ id: string; allocationId: string; quantity: string }>
  }>
  varianceResolutions: Array<{
    id: string
    resolvedAt: string
    resolvedByStaffId: string
    notes: string | null
    lines: Array<{
      id: string
      itemId: string
      quantity: string
      reason: InterVenueTransferVarianceReason
      costImpact: string | null
      notes: string | null
    }>
  }>
}

/** En la unidad base o en la presentación del renglón, nunca las dos: el SERVIDOR hace la cuenta. */
/** `amount` en pesos con IVA, a precio de surtido; null = sin precio. `missingPrice` = algo salió sin precio y el importe no lo cuenta. */
export interface SuppliedByArea {
  totalAmount: string | null
  missingPrice: boolean
  areas: Array<{
    destinationVenueId: string
    destinationVenueName: string
    area: string | null
    amount: string | null
    missingPrice: boolean
    items: Array<{ rawMaterialId: string; name: string; unit: string; quantity: string; amount: string | null; missingPrice: boolean }>
  }>
}

export type CantidadCapturada = { quantity: number } | { presentationQuantity: number }

export interface CreateInterVenueTransferInput {
  mode: InterVenueTransferMode
  sourceVenueId: string
  destinationVenueId: string
  externalReference?: string
  notes?: string
  items: Array<
    {
      sourceRawMaterialId: string
      destinationRawMaterialId: string
      destinationArea?: string
      notes?: string
    } & (
      | { quantity: number }
      /** Equivalencia y precio que vio quien capturó (`null` = sin precio): si algo ya cambió, el SERVIDOR contesta 409 `PRESENTATION_CHANGED`. */
      | { presentationName: string; presentationQuantity: number; presentationFactor?: number; presentationPrice?: number | null }
    )
  >
}

export interface ConsolidatedInventory {
  venues: Array<
    TransferVenue & {
      rawMaterials: Array<{
        id: string
        name: string
        sku: string
        unit: string
        currentStock: string
        reservedStock: string
        reorderPoint: string
      }>
    }
  >
}

const base = (venueId: string) => `/api/v1/dashboard/venues/${venueId}/inventory/inter-venue-transfers`
/**
 * hz:35560d5d:D1: la llave la pone quien llama, una por ventana abierta. Si cada envío inventara la suya, el reintento tras perder la
 * respuesta (o el doble clic) registraría dos veces una recepción parcial.
 */
const conLlave = (idempotencyKey: string) => ({ headers: { 'Idempotency-Key': idempotencyKey }, ...PLAZO_CON_LLAVE })

/**
 * Lo que vio quien capturó: la versión del traslado al abrir la ventana (si cambió, el SERVIDOR contesta 409 `TRANSFER_CHANGED` sin
 * escribir) y, en Recibir, «Sí, llegaron otras» tras el 409 `RECEIVE_LOOKS_REPEATED`.
 */
export type LoQueVio = { expectedVersion: number; confirmarRepetida?: boolean }

export const interVenueTransferService = {
  list: async (
    venueId: string,
    filters?: { status?: InterVenueTransferStatus; direction?: 'incoming' | 'outgoing'; search?: string; page?: number; pageSize?: number },
  ) => {
    const response = await api.get<{ success: boolean; data: { items: InterVenueTransferListItem[]; total: number; page: number; pageSize: number; totalPages: number } }>(
      base(venueId),
      { params: filters },
    )
    return response.data.data
  },

  get: async (venueId: string, transferId: string) => {
    const response = await api.get<{ success: boolean; data: InterVenueTransferDetail }>(`${base(venueId)}/${transferId}`)
    return response.data.data
  },

  /** Las áreas que ya usa esa tienda, para sugerirlas. Un SERVIDOR sin la ruta contesta 400 o 404. */
  destinationAreas: async (venueId: string, destinationVenueId: string) => {
    const response = await api.get<{ success: boolean; data: string[] }>(`${base(venueId)}/destination-areas`, { params: { destinationVenueId } })
    return response.data.data
  },

  /** Lo que salió de esta sucursal en esos días (AAAA-MM-DD, incluidos), por tienda, área e insumo. */
  suppliedByArea: async (venueId: string, from: string, to: string) => {
    const response = await api.get<{ success: boolean; data: SuppliedByArea }>(`${base(venueId)}/supplied-by-area`, { params: { from, to } })
    return response.data.data
  },

  /** La remisión en PDF, con lo que salió. Sólo existe después de despachar. */
  remission: async (venueId: string, transferId: string): Promise<Blob> => {
    const response = await api.get(`${base(venueId)}/${transferId}/remission`, { responseType: 'blob' })
    return response.data
  },

  create: async (venueId: string, input: CreateInterVenueTransferInput) => {
    const response = await api.post<{ success: boolean; data: InterVenueTransferDetail }>(base(venueId), input)
    return response.data.data
  },

  approve: async (venueId: string, transferId: string) => {
    const response = await api.post<{ success: boolean; data: InterVenueTransferDetail }>(`${base(venueId)}/${transferId}/approve`, {})
    return response.data.data
  },

  reject: async (venueId: string, transferId: string, reason: string) => {
    const response = await api.post<{ success: boolean; data: InterVenueTransferDetail }>(`${base(venueId)}/${transferId}/reject`, { reason })
    return response.data.data
  },

  cancel: async (venueId: string, transferId: string, reason: string) => {
    const response = await api.post<{ success: boolean; data: InterVenueTransferDetail }>(`${base(venueId)}/${transferId}/cancel`, { reason })
    return response.data.data
  },

  dispatch: async (
    venueId: string,
    transferId: string,
    items: Array<{ itemId: string; shortfallReason?: string } & CantidadCapturada>,
    idempotencyKey: string,
    vio: LoQueVio,
  ) => {
    const response = await api.post<{ success: boolean; data: InterVenueTransferDetail }>(
      `${base(venueId)}/${transferId}/dispatch`,
      { items, expectedVersion: vio.expectedVersion },
      conLlave(idempotencyKey),
    )
    return response.data.data
  },

  receive: async (
    venueId: string,
    transferId: string,
    input: { notes?: string; items: Array<{ itemId: string } & CantidadCapturada> },
    idempotencyKey: string,
    vio: LoQueVio,
  ) => {
    const response = await api.post<{ success: boolean; data: InterVenueTransferDetail }>(
      `${base(venueId)}/${transferId}/receive`,
      { ...input, expectedVersion: vio.expectedVersion, ...(vio.confirmarRepetida ? { confirmarRepetida: true } : {}) },
      conLlave(idempotencyKey),
    )
    return response.data.data
  },

  resolveVariance: async (
    venueId: string,
    transferId: string,
    input: {
      notes?: string
      items: Array<{ itemId: string; quantity: number; reason: InterVenueTransferVarianceReason; notes?: string }>
    },
    idempotencyKey: string,
    vio: LoQueVio,
  ) => {
    const response = await api.post<{ success: boolean; data: InterVenueTransferDetail }>(
      `${base(venueId)}/${transferId}/resolve-variance`,
      { ...input, expectedVersion: vio.expectedVersion },
      conLlave(idempotencyKey),
    )
    return response.data.data
  },

  consolidated: async (venueId: string, search?: string) => {
    const response = await api.get<{ success: boolean; data: ConsolidatedInventory }>(`${base(venueId)}/consolidated`, {
      params: { search: search || undefined },
    })
    return response.data.data
  },
}
