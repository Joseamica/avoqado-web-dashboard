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
  /** Lo recibido antes de usar Avoqado. Pide `work-orders:refund`. */
  receivedBefore?: number
  draft: BorradorInput
}

/** Las dos formas de regresar que siempre se escogen y `SAME`: por donde entró. */
export type ComoSeRegresa = 'CASH' | 'BANK_TRANSFER' | 'SAME'
/**
 * Abonar, corregir y regresar llevan `moneyKey`, la llave de su ventana (`useEnvioDeDinero`): con la misma, el SERVIDOR contesta la ficha de ahora sin
 * anotar otra vez. NO se llama `idempotencyKey`: el panel las sacaría de su «una sola vez» (`src/api.ts`). Lo demás que traen es lo que la persona
 * estaba viendo; si ya es otra cifra, 409 `WORK_ORDER_CHANGED`.
 */
export interface AbonoInput {
  moneyKey: string
  amount: number
  method: 'CASH' | 'BANK_TRANSFER' | 'CREDIT_CARD' | 'DEBIT_CARD'
  /** `register` de `GET /cash-registers`. Sólo en efectivo. */
  cashRegister?: string
  expectedRemaining: number
  note?: string
}
export interface CorreccionInput {
  moneyKey: string
  /** `enteredAmount` del abono. */
  seenAmount: number
  actualAmount: number
  dueOn?: string
}
export interface RegresoInput {
  moneyKey: string
  /** `refundable` del abono. */
  seenRefundable: number
  amount: number
  how: ComoSeRegresa
  cashRegister?: string
  dueOn?: string
}
/** `usesCash`: tuvo una caja abierta hace poco, aunque hoy no haya ninguna. */
export interface CajasAbiertas {
  open: { register: string; name: string; openedAt: string; openedBy: string | null }[]
  usesCash: boolean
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
  /** Lo recibido antes de usar Avoqado, sólo si hay. También antes de aprobar, cuando todavía no hay `money`. */
  receivedBefore?: number
  /** Desde que hay algo aprobado, aunque no se haya recibido nada. Aquí no se calcula ningún saldo. */
  money?: DineroVista
  /** Qué se puede hacer con el dinero y la entrega: ya cuenta el estado, la terminal y los permisos de quien la leyó. */
  actions?: (
    | 'COLLECT'
    | 'TERMINAL'
    | 'TERMINAL_REMOVE'
    | 'DELIVER'
    | 'DELIVER_OWING'
    | 'UNDO_DELIVERY'
    | 'FORGIVE'
    | 'CANCEL'
    | 'CANCEL_WITH_MONEY'
    | 'RECEIVED_BEFORE'
  )[]
}
export type AccionDeDinero = NonNullable<FichaVista['actions']>[number]

export interface DineroVista {
  agreed: number
  receivedBefore: number
  received: number
  forgiven: number
  /** Lo que salió y ya nadie debe. */
  returned: number
  remaining: number
  depositMissing: number
  deliveredAt: string | null
  dueOn: string | null
  /** `any`: alguna terminal de la sucursal puede cobrarlo. `needsUpdate`: cuántas podrían si actualizaran su app. */
  terminal: { any: boolean; needsUpdate: number }
  atTerminal: { since: string } | null
  /** La principal y, si el precio subió ya pagado, sus adicionales. */
  accounts: {
    orderId: string
    folio: string
    additional: boolean
    state: 'OPEN' | 'PAID' | 'VOID'
    total: number
    remaining: number
    saleOn: string | null
    /** Desde cuándo está marcada como «ya la facturó tu contador»: Avoqado no la vuelve a facturar. Un SERVIDOR anterior no lo manda. */
    invoicedOutsideAt?: string | null
    /** Esa marca se le puede poner o quitar: hay facturación, permiso, algo que facturar y ninguna factura de Avoqado. */
    canMarkInvoiced?: boolean
  }[]
  /** Del más nuevo al más viejo. */
  movements: MovimientoVista[]
}
export interface MovimientoVista {
  id: string
  kind: 'PAYMENT' | 'REFUND'
  at: string
  /** Sin propina y siempre positivo: `kind` dice si entró o salió. */
  amount: number
  tip: number
  method: string
  by: string | null
  register: string | null
  /** Lo anotó una persona; `false`: lo cobró la terminal. */
  manual: boolean
  /** La que escribió quien lo anotó. Es del negocio: no va en la liga del cliente. */
  note?: string
  /** Se anotó mal y se corrigió; `false` en una devolución: el cliente sí recibió dinero. */
  correction: boolean
  /** El cobro del que salió, en toda devolución y en toda corrección. */
  of: string | null
  /** Cuánto dice que entró, ya con sus correcciones. */
  enteredAmount: number
  /** Lo que se regresó volvió a deberse. */
  reopened: boolean
  /** Lo que todavía se puede regresar, con su propina. */
  refundable: number
  refundWays: ComoSeRegresa[]
  correctable: boolean
  stillOwedAvailable: boolean
  orderId: string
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
  remaining?: number
  dueOn?: string | null
  depositMissing?: boolean
}
/** `owed`: los entregados que deben. */
export type VistaDeLista = 'active' | 'today' | 'tomorrow' | 'overdue' | 'owed' | 'quoted' | 'cancelled' | 'all'
export interface ListaVista {
  items: RenglonDeLista[]
  total: number
  page: number
  pageSize: number
  counts: { today: number; tomorrow: number; overdue: number; owed?: number }
  /** Pesos de todo lo que encuentra «Por cobrar», también al buscar. */
  owedTotal?: number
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
  depositMissing?: boolean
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
