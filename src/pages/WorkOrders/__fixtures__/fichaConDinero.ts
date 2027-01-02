/** Un encargo con dinero en cada situación, para las pruebas de sus ventanas: como lo lee quien tiene todos los permisos. Escrita del contrato del SERVIDOR. */
import type { CotizacionVista, DineroVista, FichaVista, MovimientoVista } from '@/types/workOrder'
import ficha from './ficha.json' with { type: 'json' } // así también la lee Playwright

type Ancha<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends (infer U)[]
        ? Ancha<U>[]
        : T extends object
          ? { [K in keyof T]: Ancha<T[K]> }
          : T
/**
 * Una que contestó el SERVIDOR de verdad: `tests/__fixtures__/encargos/ficha.json` de avoqado-server, que escribe su `dinero.integration.test.ts`. Se
 * copia, no se edita. Si cambia el contrato, esta línea no compila.
 */
const contestada: Ancha<FichaVista> = ficha
export const fichaReal = contestada as FichaVista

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
  of: null,
  enteredAmount: amount,
  reopened: false,
  refundable: amount + (mas.tip ?? 0),
  refundWays: ['CASH', 'BANK_TRANSFER'],
  correctable: true,
  stillOwedAvailable: false,
  orderId: 'o1',
  ...mas,
})
const regreso = (id: string, of: string, amount: number, mas: Partial<MovimientoVista> = {}) =>
  movimiento(id, amount, {
    ...{ kind: 'REFUND', of, at: '2027-01-10T17:30:00.000Z', manual: false, refundable: 0, refundWays: [], correctable: false },
    ...mas,
  })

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

/** El mismo día que los demás abonos, más tarde. */
const MAS_TARDE = '2027-01-09T18:30:00.000Z'
const TARJETA = { method: 'CREDIT_CARD', register: null, refundWays: ['SAME'] } satisfies Partial<MovimientoVista>
/** La única que trae propina. Cobra todo lo que falta. */
const DE_LA_TERMINAL = { ...TARJETA, manual: false, correctable: false } satisfies Partial<MovimientoVista>
const SIN_NADA_QUE_HACER = { refundWays: [], correctable: false } satisfies Partial<MovimientoVista>
const LISTAS: FichaVista['items'] = [{ id: 'i-mesa', title: 'Mesa', stageId: null, ready: true }]

export const fichaConDinero = {
  /** Todavía sin aprobar, con $200 de antes de usar Avoqado. */
  porAprobar: encargo({ agreed: 1000, receivedBefore: 200, received: 0, remaining: 800 }, ['CANCEL', 'RECEIVED_BEFORE'], {
    status: 'QUOTED',
    agreed: null,
    pending: { ...aprobada(1000), state: 'SENT', acceptedAt: null, acceptedVia: null, acceptedByName: null },
    items: [],
    money: undefined,
  }),
  sinCuenta: encargo({ agreed: 1000, received: 0, remaining: 1000, depositMissing: 300 }, [
    'COLLECT',
    'TERMINAL',
    'DELIVER_OWING',
    'FORGIVE',
    'CANCEL',
    'RECEIVED_BEFORE',
  ]),
  conDosAbonos: encargo(
    {
      agreed: 1000,
      received: 500,
      remaining: 500,
      accounts: [cuenta(1000, 500)],
      movements: [movimiento('p2', 200, { ...TARJETA, at: MAS_TARDE }), movimiento('p1', 300)],
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
  /** El resto lo cobró la terminal, con $70 de propina. */
  listoYPagado: encargo(
    {
      agreed: 1000,
      received: 1000,
      remaining: 0,
      accounts: [cuenta(1000, 0)],
      movements: [movimiento('p2', 700, { ...DE_LA_TERMINAL, tip: 70, at: MAS_TARDE }), movimiento('p1', 300)],
    },
    ['DELIVER', 'CANCEL_WITH_MONEY'],
    { items: LISTAS },
  ),
  /** Sin pagarse completo, los $300 que se regresaron vuelven a deberse. */
  devueltoQueVuelveADeber: encargo(
    {
      agreed: 1000,
      received: 200,
      remaining: 800,
      depositMissing: 100,
      accounts: [cuenta(1000, 800)],
      movements: [regreso('r1', 'p1', 300, { reopened: true }), movimiento('p1', 500, { refundable: 200 })],
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
  /** Se anotaron $300 que eran $500, y $400 por transferencia que eran $100. */
  corregido: encargo(
    {
      agreed: 1000,
      received: 600,
      remaining: 400,
      accounts: [cuenta(1000, 400)],
      movements: [
        regreso('r1', 'p2', 300, { method: 'BANK_TRANSFER', register: null, correction: true, reopened: true }),
        movimiento('p3', 200, { correction: true, of: 'p1', correctable: false, at: '2027-01-10T16:00:00.000Z' }),
        movimiento('p2', 400, { method: 'BANK_TRANSFER', register: null, enteredAmount: 100, refundable: 100, at: MAS_TARDE }),
        movimiento('p1', 300, { enteredAmount: 500 }),
      ],
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
  /**
   * $300 que eran $500 y al final $400, como lo contesta el SERVIDOR (`dinero.integration.test.ts`, «$300 → $500 → $400»): las dos correcciones apuntan
   * al abono original, pero los $100 salen de la de $200, que fue lo último que se anotó.
   */
  corregidoDosVeces: encargo(
    {
      agreed: 1000,
      received: 400,
      remaining: 600,
      accounts: [cuenta(1000, 600)],
      movements: [
        regreso('r1', 'p1', 100, { correction: true, reopened: true }),
        movimiento('p2', 200, { correction: true, of: 'p1', correctable: false, refundable: 100, at: '2027-01-10T16:00:00.000Z' }),
        movimiento('p1', 300, { enteredAmount: 400 }),
      ],
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
  listoYDebe: encargo(
    { agreed: 1000, received: 300, remaining: 700, accounts: [cuenta(1000, 700)], movements: [movimiento('p1', 300)] },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
    { items: LISTAS },
  ),
  con25Abonos: encargo(
    {
      agreed: 3000,
      received: 2500,
      remaining: 500,
      accounts: [cuenta(3000, 500)],
      movements: Array.from({ length: 25 }, (_, i) => movimiento(`p${25 - i}`, 100, { at: `2027-01-09T17:${59 - i}:00.000Z` })),
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
  /** Pagó $700 y se le perdonaron $300: su cuenta cerró en $700. */
  perdonado: encargo(
    { agreed: 1000, received: 700, forgiven: 300, remaining: 0, accounts: [cuenta(700, 0)], movements: [movimiento('p1', 700)] },
    ['DELIVER', 'CANCEL_WITH_MONEY'],
  ),
  pagadoConDevolucion: encargo(
    {
      agreed: 1000,
      received: 900,
      returned: 100,
      remaining: 0,
      accounts: [cuenta(1000, 0)],
      movements: [regreso('r1', 'p1', 100, { stillOwedAvailable: true }), movimiento('p1', 1000, { refundable: 900 })],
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
    { status: 'DELIVERED', items: LISTAS },
  ),
  entregadoYPagado: encargo(
    {
      agreed: 1000,
      received: 1000,
      remaining: 0,
      deliveredAt: '2027-01-10T18:00:00.000Z',
      accounts: [cuenta(1000, 0)],
      movements: [movimiento('p1', 1000)],
    },
    ['UNDO_DELIVERY'],
    { status: 'DELIVERED', items: LISTAS },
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
  /** De $300 se regresaron $100 antes de cancelar: volvieron a deberse, y al cancelar ya nadie los debe. */
  canceladoConAlgo: encargo(
    {
      agreed: 1000,
      received: 200,
      returned: 100,
      remaining: 0,
      accounts: [cuenta(200, 0, { saleOn: '2027-01-10' })],
      movements: [regreso('r1', 'p1', 100, { reopened: true }), movimiento('p1', 300, { refundable: 200, correctable: false })],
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
      movements: [movimiento('p2', 200, { orderId: 'o2', at: '2027-01-10T17:12:00.000Z' }), movimiento('p1', 1000)],
    },
    ['COLLECT', 'TERMINAL', 'DELIVER_OWING', 'FORGIVE', 'CANCEL_WITH_MONEY'],
  ),
} satisfies Record<string, FichaVista>
