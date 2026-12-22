import { describe, expect, it } from 'vitest'
import es from '@/locales/es/organization.json'
import en from '@/locales/en/organization.json'
import { actionTone, toDetailRows } from '../formatActivity'

type Bitacora = { activityLog: { actions: Record<string, string> } }

// Las 18 acciones de la tarjeta en línea (contrato del servidor, fase 2 de pedidos en línea).
const ALERTA = [
  'ONLINE_ORDER_CARD_CAPTURE_FAILED',
  'ONLINE_ORDER_CARD_CONFIRM_STUCK',
  'ONLINE_ORDER_CARD_CAPTURE_STUCK',
  'ONLINE_ORDER_CARD_RELEASE_STUCK',
  'ONLINE_ORDER_CARD_CAPTURED_OUTSIDE',
  'ONLINE_ORDER_CARD_DOUBLE_PAYMENT',
  'ONLINE_ORDER_CARD_REFUND_FAILED',
  'ONLINE_ORDER_CARD_REFUND_STUCK',
  'ONLINE_ORDER_CARD_REFUND_REVERSED',
  'ONLINE_ORDER_CARD_REFUND_STAMP_STUCK',
] as const
const NEUTRAS = [
  'ONLINE_ORDERING_CARD_TOGGLED',
  'ONLINE_ORDER_CARD_AUTHORIZED',
  'ONLINE_ORDER_CARD_CAPTURED',
  'ONLINE_ORDER_CARD_RELEASED',
] as const
// Las devoluciones se pintan como TODO reembolso de la bitácora (familia REFUND ⇒ «revisar»), igual que PAYMENT_REFUNDED.
const DEVOLUCIONES = [
  'ONLINE_ORDER_CARD_REFUNDED',
  'ONLINE_ORDER_CARD_REFUND_RESOLVED',
  'ONLINE_ORDER_CARD_REFUND_VIA_MCP',
  'ONLINE_ORDER_CARD_REFUND_RESOLVED_VIA_MCP',
] as const
const TODAS = [...ALERTA, ...NEUTRAS, ...DEVOLUCIONES]

describe('bitácora: tarjeta en línea de pedidos en línea', () => {
  it('son las 18 del contrato', () => {
    expect(new Set(TODAS).size).toBe(18)
  })

  for (const [lng, bundle] of [
    ['es', es],
    ['en', en],
  ] as const) {
    it(`${lng}: cada acción tiene su etiqueta`, () => {
      const { actions } = (bundle as unknown as Bitacora).activityLog
      for (const a of TODAS) expect(actions[a], a).toEqual(expect.stringMatching(/\S/))
    })
  }

  it('las etiquetas en español son las del contrato', () => {
    const { actions } = (es as unknown as Bitacora).activityLog
    expect(actions.ONLINE_ORDER_CARD_CAPTURED_OUTSIDE).toBe(
      'Tarjeta cobrada fuera de Avoqado (antes de ser pedido, o en un pedido rechazado/vencido/cancelado): reembolsarla',
    )
    expect(actions.ONLINE_ORDER_CARD_REFUND_REVERSED).toBe('El reembolso falló después: reembolsar por otro medio')
  })

  it('🔴 atorado, fallido, revertido, cobrado fuera y cobro doble se pintan en alerta (nunca neutro ni verde)', () => {
    for (const a of ALERTA) expect(['attention', 'destructive'], a).toContain(actionTone(a))
  })

  it('prender/apagar, apartar, cobrar y liberar la tarjeta son neutros', () => {
    for (const a of NEUTRAS) expect(actionTone(a), a).toBe('neutral')
  })

  it('las devoluciones, como cualquier reembolso de la bitácora', () => {
    for (const a of DEVOLUCIONES) expect(actionTone(a), a).toBe(actionTone('PAYMENT_REFUNDED'))
  })

  // D661 (tarjeta en «Nadie»): devolver a saldo a favor, cerrar el pedido como «Devuelto» y el «No lo recogió» del cierre del día.
  const D661 = ['ONLINE_ORDER_REFUNDED_TO_STORE_CREDIT', 'ONLINE_ORDER_CLOSED_AS_REFUNDED', 'ONLINE_ORDER_NOT_PICKED_UP'] as const

  it('D661: las acciones nuevas tienen su etiqueta en los dos idiomas; las de devolver se pintan como reembolso', () => {
    for (const bundle of [es, en]) {
      const { actions } = (bundle as unknown as Bitacora).activityLog
      for (const a of D661) expect(actions[a], a).toEqual(expect.stringMatching(/\S/))
    }
    expect((es as unknown as Bitacora).activityLog.actions.ONLINE_ORDER_REFUNDED_TO_STORE_CREDIT).toBe('Reembolsado como saldo a favor')
    for (const a of ['ONLINE_ORDER_REFUNDED_TO_STORE_CREDIT', 'ONLINE_ORDER_CLOSED_AS_REFUNDED'])
      expect(actionTone(a), a).toBe(actionTone('PAYMENT_REFUNDED'))
  })
})

describe('bitácora: pedido para la salida cerrado por el sistema (hz:a5bfc2b4:D1)', () => {
  it('ONLINE_ORDER_CANCELLED_CLASS tiene su texto en español y en inglés', () => {
    const [b, e] = [es, en].map(x => (x as unknown as Bitacora).activityLog.actions)
    expect(b.ONLINE_ORDER_CANCELLED_CLASS).toBe('Pedido para la salida cancelado: ya no tiene esa clase, o la barra no abre a esa hora')
    expect(e.ONLINE_ORDER_CANCELLED_CLASS).toEqual(expect.stringMatching(/\S/))
  })
})

describe('bitácora: el pedido para la salida que espera su hora (hz:a5bfc2b4:D1)', () => {
  it('ONLINE_ORDER_REOPENED (se pagó ya cerrado y vuelve a esperar) tiene su texto en español y en inglés', () => {
    const [b, e] = [es, en].map(x => (x as unknown as Bitacora).activityLog.actions)
    expect(b.ONLINE_ORDER_REOPENED).toBe('Pedido en línea reabierto: ya está pagado y espera su hora')
    expect(e.ONLINE_ORDER_REOPENED).toEqual(expect.stringMatching(/\S/))
    expect(actionTone('ONLINE_ORDER_REOPENED')).toBe('neutral')
  })

  const fila = (x: unknown, data: Record<string, unknown>) => {
    const { detailKeys } = (x as { activityLog: { detailKeys: Record<string, string> } }).activityLog
    return toDetailRows(
      data,
      k => detailKeys[k] ?? null,
      w => (w === 'yes' ? 'Sí' : w),
    )[0]
  }

  it('«Preparar ya» (ONLINE_ORDER_ACCEPTED con `yaMismo`) se lee «Adelantó la preparación: Sí»', () => {
    expect(fila(es, { yaMismo: true })).toEqual({ key: 'yaMismo', label: 'Adelantó la preparación', value: 'Sí' })
    expect(fila(en, { yaMismo: true }).label).not.toBe('yaMismo')
  })

  it('el que queda esperando (ONLINE_ORDER_ACCEPTED con `sale`) dice «Sale a preparar», no «sale»', () => {
    const data = { sale: '2026-12-21T23:45:00.000Z' }
    expect(fila(es, data).label).toBe('Sale a preparar')
    expect(fila(en, data).label).toBe('Goes to prep')
  })
})
