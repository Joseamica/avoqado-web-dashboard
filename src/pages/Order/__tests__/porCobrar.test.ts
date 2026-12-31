import { describe, expect, it } from 'vitest'

import type { Order } from '@/types'
import { suSaldoEsDeuda } from '../porCobrar'

/** Una cuenta de «Pagar después» abierta y con saldo. */
const fiado = (cambio: Record<string, unknown> = {}) =>
  ({
    status: 'PENDING',
    paymentStatus: 'PENDING',
    remainingBalance: '69',
    payLater: true,
    ...cambio,
  }) as unknown as Order

describe('el saldo que es deuda: la misma regla que el reporte «Cuentas por cobrar» del servidor (hz:06682717:D1)', () => {
  it.each([
    ['«Pagar después» abierta', {}],
    ['con un abono', { paymentStatus: 'PARTIAL' }],
    ['ya entregada y sin pagar', { status: 'COMPLETED' }],
    ['una cuenta vieja, de antes de la marca', { payLater: null }],
    ['con un abono devuelto: vuelve a deberse completa', { refundState: 'FULL' }],
    ['un servidor anterior que no manda la marca', { payLater: undefined }],
  ])('sí: %s', (_n, cambio) => expect(suSaldoEsDeuda(fiado(cambio))).toBe(true))

  it.each([
    ['cancelada', { status: 'CANCELLED' }],
    ['cancelada con un abono', { status: 'CANCELLED', paymentStatus: 'PARTIAL' }],
    ['borrada', { status: 'DELETED' }],
    ['se iba a cobrar en el momento y no se cobró', { payLater: false }],
    ['pagada', { paymentStatus: 'PAID', remainingBalance: '0' }],
    ['sin saldo', { remainingBalance: '0' }],
  ])('no: %s', (_n, cambio) => expect(suSaldoEsDeuda(fiado(cambio))).toBe(false))
})
