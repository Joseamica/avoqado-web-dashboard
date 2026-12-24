import { describe, expect, it } from 'vitest'

import { accionesEnEspera, marcaDelPedido } from './marcaDelPedido'

const T = '2026-12-23T18:00:00.000Z'
const base = { requiresAcceptance: false }

describe('marcaDelPedido · pagado con la caja apagada (hz:be9ff982:D1)', () => {
  it('sin las fechas nuevas (servidor viejo o un pedido de siempre): sin marca', () => {
    expect(marcaDelPedido(base)).toBeNull()
    expect(marcaDelPedido({ ...base, notPickedUpAt: null, refundRequestedAt: null, refundedAt: null })).toBeNull()
  })

  it('espera su llegada: con su hora límite', () => {
    expect(marcaDelPedido({ ...base, pickupDeadlineAt: T, noArrivalAt: null })).toBe('awaitingArrival')
  })

  it('el detalle de la venta manda las dos fechas en `null` cuando no aplican: sin marca ni acciones', () => {
    const o = { ...base, pickupDeadlineAt: null, noArrivalAt: null, arrivedAt: null }
    expect(marcaDelPedido(o)).toBeNull()
    expect(accionesEnEspera(o)).toEqual({ reembolsar: false, entregar: false })
  })

  it('si ya llegó, ya no se espera su llegada, aunque vengan las fechas', () => {
    expect(marcaDelPedido({ ...base, pickupDeadlineAt: T, noArrivalAt: null, arrivedAt: T })).toBeNull()
    expect(marcaDelPedido({ ...base, pickupDeadlineAt: T, noArrivalAt: T, arrivedAt: T })).toBeNull()
    expect(accionesEnEspera({ ...base, pickupDeadlineAt: T, noArrivalAt: T, arrivedAt: T })).toEqual({ reembolsar: false, entregar: false })
  })

  it('venció sin llegar: «sin llegada registrada»', () => {
    expect(marcaDelPedido({ ...base, pickupDeadlineAt: T, noArrivalAt: T })).toBe('noArrival')
  })

  it('manda el dinero: devolviendo o devuelto ganan a la espera', () => {
    expect(marcaDelPedido({ ...base, pickupDeadlineAt: T, noArrivalAt: T, refundRequestedAt: T })).toBe('refunding')
    expect(marcaDelPedido({ ...base, pickupDeadlineAt: T, refundRequestedAt: T })).toBe('refunding')
    expect(marcaDelPedido({ ...base, pickupDeadlineAt: T, noArrivalAt: T, refundRequestedAt: T, refundedAt: T })).toBe('refunded')
  })

  it('el cierre del día: si llegó, «nadie marcó Entregado»; si no, «No lo recogió»', () => {
    expect(marcaDelPedido({ ...base, notPickedUpAt: T, arrivedAt: T })).toBe('arrivedNotDelivered')
    expect(marcaDelPedido({ ...base, notPickedUpAt: T, arrivedAt: null })).toBe('notPickedUp')
    expect(marcaDelPedido({ ...base, notPickedUpAt: T })).toBe('notPickedUp')
    // `arrivedAt` solo no es una marca: es un folio normal que ya llegó.
    expect(marcaDelPedido({ ...base, arrivedAt: T })).toBeNull()
  })

  it('las acciones salen de la misma marca', () => {
    expect(accionesEnEspera({ ...base, pickupDeadlineAt: T, noArrivalAt: null })).toEqual({ reembolsar: true, entregar: false })
    expect(accionesEnEspera({ ...base, pickupDeadlineAt: T, noArrivalAt: T })).toEqual({ reembolsar: true, entregar: true })
    expect(accionesEnEspera({ ...base, pickupDeadlineAt: T, noArrivalAt: T, refundRequestedAt: T })).toEqual({
      reembolsar: false,
      entregar: false,
    })
    expect(accionesEnEspera({ ...base, refund: { status: 'PENDING', medio: 'TARJETA' }, pickupDeadlineAt: T, noArrivalAt: T })).toEqual({
      reembolsar: false,
      entregar: false,
    })
  })
})
