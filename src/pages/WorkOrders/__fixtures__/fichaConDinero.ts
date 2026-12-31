/** Un encargo con dinero en cada situación, para las pruebas de sus ventanas: como lo lee quien tiene todos los permisos. Escrita del contrato del SERVIDOR. */
import type { CotizacionVista, DineroVista, FichaVista, MovimientoVista } from '@/types/workOrder'

const aprobada = (total: number): CotizacionVista => ({
  number: 1,
  state: 'ACCEPTED',
  expired: false,
  ivaTratamiento: 'IVA_16',
  total,
  depositAmount: 300,
  validUntil: '2027-01-15',
  promisedOn: '2027-01-20',
  promisedTime: null,
  terms: null,
  sentAt: '2027-01-08T18:00:00.000Z',
  acceptedAt: '2027-01-08T20:00:00.000Z',
  acceptedVia: 'LINK',
  acceptedByName: 'Ana',
  pieces: [
    {
      itemId: 'i-mesa',
      title: 'Mesa',
      fields: [],
      photoIds: [],
      lines: [{ concept: 'Hechura', quantity: 1, unitPrice: total, satProductKey: null, satUnitKey: null, amount: total }],
      total,
    },
  ],
})

const movimiento = (id: string, amount: number, mas: Partial<MovimientoVista> = {}): MovimientoVista => ({
  id,
  kind: 'PAYMENT',
  at: '2027-01-09T17:12:00.000Z',
  amount,
  tip: 0,
  method: 'CASH',
  by: 'María',
  register: 'Caja principal',
  manual: true,
  correction: false,
  corrects: null,
  enteredAmount: amount,
  reopened: false,
  refundable: amount + (mas.tip ?? 0),
  refundWays: ['CASH', 'BANK_TRANSFER'],
  correctable: true,
  stillOwedAvailable: false,
  orderId: 'o1',
  ...mas,
})
const regreso = (id: string, amount: number, mas: Partial<MovimientoVista> = {}) =>
  movimiento(id, amount, { kind: 'REFUND', at: '2027-01-10T17:30:00.000Z', refundable: 0, refundWays: [], correctable: false, ...mas })

const cuenta = (total: number, remaining: number, mas: Partial<DineroVista['accounts'][number]> = {}): DineroVista['accounts'][number] => ({
  orderId: 'o1',
  folio: 'E-0142',
  additional: false,
  state: remaining ? 'OPEN' : 'PAID',
  total,
  remaining,
  saleOn: remaining ? null : '2027-01-09',
  ...mas,
})

const encargo = (
  money: Pick<DineroVista, 'agreed' | 'received' | 'remaining'> & Partial<DineroVista>,
  actions: FichaVista['actions'],
  mas: Partial<FichaVista> = {},
): FichaVista => ({
  id: 'w1',
  folio: 'E-0142',
  status: 'ACCEPTED',
  version: 7,
  createdAt: '2027-01-07T18:00:00.000Z',
  customer: { id: 'c1', name: 'Ana', phone: '+525500000001' },
  seller: null,
  ivaTratamiento: 'IVA_16',
  promisedOn: '2027-01-20',
  promisedTime: null,
  link: 'https://pay.example.test/encargo/abc',
  agreed: aprobada(money.agreed),
  pending: null,
  draft: null,
  items: [{ id: 'i-mesa', title: 'Mesa', stageId: 's1', ready: false }],
  photos: [],
  cancelledAt: null,
  cancelReason: null,
  costsVisible: true,
  ...(money.receivedBefore && { receivedBefore: money.receivedBefore }),
  money: {
    receivedBefore: 0,
    forgiven: 0,
    returned: 0,
    depositMissing: 0,
    deliveredAt: null,
    dueOn: null,
    terminal: { any: true, needsUpdate: 0 },
    atTerminal: null,
    accounts: [],
    movements: [],
    ...money,
  },
  actions,
  ...mas,
})

const TARJETA = { method: 'CREDIT_CARD', register: null, refundWays: ['SAME', 'CASH', 'BANK_TRANSFER'] } satisfies Partial<MovimientoVista>
const SIN_NADA_QUE_HACER = { refundWays: [], correctable: false } satisfies Partial<MovimientoVista>

export const fichaConDinero = {
  sinCuenta: encargo({ agreed: 1000, received: 0, remaining: 1000, depositMissing: 300 }, [
    'COLLECT',
    'TERMINAL',
    'DELIVER_OWING',
    'FORGIVE',
    'CANCEL',
    'RECEIVED_BEFORE',
  ]),
  /** El de tarjeta trae $20 de propina. */
  conDosAbonos: encargo(
    {
      agreed: 1000,
      received: 500,
      remaining: 500,
      accounts: [cuenta(1000, 500)],
      movements: [movimiento('p1', 300), movimiento('p2', 200, { ...TARJETA, tip: 20 })],
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
  pagadoConDevolucion: encargo(
    {
      agreed: 1000,
      received: 900,
      returned: 100,
      remaining: 0,
      accounts: [cuenta(1000, 0)],
      movements: [movimiento('p1', 1000, { refundable: 900 }), regreso('r1', 100, { stillOwedAvailable: true })],
    },
    ['DELIVER', 'CANCEL_WITH_MONEY'],
  ),
  /** Con $200 de antes de usar Avoqado: su cuenta abrió por los otros $800. */
  entregadoQueDebe: encargo(
    {
      agreed: 1000,
      receivedBefore: 200,
      received: 300,
      remaining: 500,
      deliveredAt: '2027-01-10T18:00:00.000Z',
      dueOn: '2027-01-12',
      accounts: [cuenta(800, 500)],
      movements: [movimiento('p1', 300, { method: 'BANK_TRANSFER', register: null })],
    },
    ['COLLECT', 'UNDO_DELIVERY', 'FORGIVE'],
    { status: 'DELIVERED' },
  ),
  enLaTerminal: encargo(
    {
      agreed: 1000,
      received: 300,
      remaining: 700,
      atTerminal: { since: '2027-01-10T17:12:00.000Z' },
      accounts: [cuenta(1000, 700)],
      movements: [movimiento('p1', 300, SIN_NADA_QUE_HACER)],
    },
    ['TERMINAL_REMOVE'],
  ),
  /** De $300 se regresaron $100. */
  canceladoConAlgo: encargo(
    {
      agreed: 1000,
      received: 200,
      returned: 100,
      remaining: 0,
      accounts: [cuenta(200, 0, { saleOn: '2027-01-10' })],
      movements: [movimiento('p1', 300, { refundable: 200, correctable: false }), regreso('r1', 100)],
    },
    [],
    { status: 'CANCELLED', cancelledAt: '2027-01-10T18:00:00.000Z', cancelReason: 'Ya no lo quiso' },
  ),
  /** Pagado en $1,000, el precio subió a $1,500. */
  conAdicional: encargo(
    {
      agreed: 1500,
      received: 1200,
      remaining: 300,
      accounts: [cuenta(1000, 0), cuenta(500, 300, { orderId: 'o2', folio: 'E-0142-2', additional: true })],
      movements: [movimiento('p1', 1000), movimiento('p2', 200, { orderId: 'o2', at: '2027-01-10T17:12:00.000Z' })],
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
} satisfies Record<string, FichaVista>
