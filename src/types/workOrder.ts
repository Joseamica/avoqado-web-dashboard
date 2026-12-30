// Encargos: copia del contrato del SERVIDOR (`src/services/workOrders/tipos.ts`), con los mismos nombres. Importes en pesos como `number`; días
// 'YYYY-MM-DD'; horas 'HH:mm'; instantes ISO.

import type { ContactoOculto } from '@/components/ContactoOculto'

export type EstadoDeEncargo = 'QUOTED' | 'ACCEPTED' | 'DELIVERED' | 'CANCELLED'
export type TasaDeEncargo = 'IVA_16' | 'IVA_8' | 'IVA_0' | 'EXENTO'

export interface CampoDeAjustes {
  key: string
  label: string
  visibleToCustomer: boolean
}
/** Sólo las vivas (máximo 10). `pieces`: las que están ahí hoy. */
export interface EtapaVista {
  id: string
  name: string
  position: number
  pieces: number
}
export interface Plantilla {
  key: 'general' | 'jewelry' | 'bakery' | 'auto'
  itemNoun: string
  stages: string[]
  fields: Omit<CampoDeAjustes, 'key'>[]
}
export interface AjustesVista {
  configured: boolean
  enabled: boolean
  hasLive: boolean
  version: number
  preset: Plantilla['key']
  itemNoun: string
  depositPercent: number
  /** `null`: esta persona no puede ver costos. */
  markupPercent: number | null
  validityDays: number
  ivaTratamiento: TasaDeEncargo
  terms: string | null
  howToPay: string | null
  contactPhone: string | null
  satProductKey: string | null
  satUnitKey: string | null
  fields: CampoDeAjustes[]
  stages: EtapaVista[]
  presets: Plantilla[]
}
export type RespuestaDeAjustes = { available: false } | ({ available: true } & AjustesVista)
export interface AjustesInput extends Omit<
  AjustesVista,
  'configured' | 'hasLive' | 'version' | 'presets' | 'stages' | 'markupPercent' | 'fields'
> {
  /** Sin `key` = dato nuevo; el SERVIDOR se la pone. */
  fields: { key?: string; label: string; visibleToCustomer: boolean }[]
  expectedVersion: number
  markupPercent?: number
  /** En orden; la que falta se archiva. */
  stages: { id?: string; name: string }[]
}

export interface RenglonInput {
  concept: string
  quantity: number
  unitPrice: number
  satProductKey?: string | null
  satUnitKey?: string | null
}
export interface CostoInput {
  concept: string
  quantity: number
  unit: string
  unitCost: number
  extraPercent: number
}
export interface CostosInput {
  markupPercent: number
  lines: CostoInput[]
}
export interface PiezaInput {
  itemId?: string
  title: string
  /** `label` y `visibleToCustomer`: como los enseñó el Cotizador. */
  fields: { key: string; label: string; value: string; visibleToCustomer: boolean }[]
  lines: RenglonInput[]
  costs?: CostosInput
  /** Las que ve el cliente; sin mandar = igual que estaban. */
  photoIds?: string[]
}
export interface BorradorInput {
  ivaTratamiento: TasaDeEncargo
  pieces: PiezaInput[]
  depositAmount: number
  validUntil: string
  promisedOn: string | null
  promisedTime: string | null
  terms: string | null
}
export interface CrearInput {
  /** uuid que nace al abrir el Cotizador. NO se llama `clientKey`: el panel se saltaría su «una sola vez» (`src/api.ts`). */
  altaKey: string
  customerId: string
  sellerStaffId?: string | null
  draft: BorradorInput
}

export interface PiezaVista {
  itemId: string
  title: string
  fields: { key: string; label: string; value: string; visibleToCustomer: boolean }[]
  photoIds: string[]
  lines: (Required<RenglonInput> & { amount: number })[]
  total: number
  /** Sólo con permiso. */
  costs?: CostosInput
}
export interface CotizacionVista {
  number: number
  state: 'DRAFT' | 'SENT' | 'ACCEPTED' | 'REPLACED' | 'WITHDRAWN'
  expired: boolean
  ivaTratamiento: TasaDeEncargo
  total: number
  depositAmount: number
  validUntil: string
  promisedOn: string | null
  promisedTime: string | null
  terms: string | null
  sentAt: string | null
  acceptedAt: string | null
  acceptedVia: 'LINK' | 'STAFF' | null
  acceptedByName: string | null
  pieces: PiezaVista[]
}
export interface FichaVista {
  id: string
  folio: string
  status: EstadoDeEncargo
  version: number
  createdAt: string
  customer: { id: string; name: string; phone: string | null; contactoOculto?: ContactoOculto | null }
  seller: { id: string; name: string } | null
  ivaTratamiento: TasaDeEncargo
  promisedOn: string | null
  promisedTime: string | null
  link: string | null
  agreed: CotizacionVista | null
  pending: CotizacionVista | null
  draft: CotizacionVista | null
  /** Las vivas de lo aprobado. */
  items: { id: string; title: string; stageId: string | null; ready: boolean }[]
  /** `clientKey`: la que le puso el Cotizador que la subió. Con ella se sabe si una que se quedó sin respuesta sí entró. */
  photos: { id: string; itemId: string; clientKey: string; previewUrl: string; locked: boolean }[]
  cancelledAt: string | null
  cancelReason: string | null
  /** Quien la leyó ve costos: así una pieza sin `costs` es que no tiene, y no que se los callaron. Sin este dato cuenta como que no los ve. */
  costsVisible?: boolean
}

export interface RenglonDeLista {
  id: string
  folio: string
  status: EstadoDeEncargo
  customerName: string
  title: string
  pieces: number
  ready: number
  promisedOn: string | null
  promisedTime: string | null
  total: number
  changePending: boolean
  /** Se entrega hoy, o ya pasó su día y falta algo por terminar. Lo dice el SERVIDOR: aquí no se calcula. */
  when: 'today' | 'late' | null
  createdAt: string
}
export type VistaDeLista = 'active' | 'today' | 'tomorrow' | 'overdue' | 'quoted' | 'cancelled' | 'all'
export interface ListaVista {
  items: RenglonDeLista[]
  total: number
  page: number
  pageSize: number
  counts: { today: number; tomorrow: number; overdue: number }
}
export interface TarjetaDelTablero {
  /** Sólo en 'archived': de qué etapa viene. */
  stageName: string | null
  workOrderId: string
  itemId: string | null
  folio: string
  customerName: string
  title: string
  pieces: number
  promisedOn: string | null
  promisedTime: string | null
  changePending: boolean
  /** Como en la lista, pero de ESTA pieza: la que ya está en «Listo» no va tarde. */
  when: 'today' | 'late' | null
}
/** `key`: 'quoted' | el id de la etapa | 'archived' | 'ready'. */
export interface ColumnaDelTablero {
  key: string
  name: string | null
  total: number
  cards: TarjetaDelTablero[]
}
export interface PaginaDeColumna {
  cards: TarjetaDelTablero[]
  total: number
  page: number
  pageSize: number
}
export interface EventoDeEncargo {
  id: string
  action: string
  at: string
  by: string | null
  data: Record<string, unknown>
}
