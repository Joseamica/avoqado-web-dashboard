/**
 * D3 (hz:abdd85a0:D3): cada estado que el servidor guarda tiene su texto. Sin él la pantalla pinta el código crudo
 * («PARTIAL», «REFUNDED») o, peor, otro estado («Abierto» para un turno que se está cerrando).
 * Los valores son los enums de `avoqado-server/prisma/schema.prisma` (OrderStatus, PaymentStatus, ShiftStatus).
 */
import { describe, expect, it } from 'vitest'
import esOrders from '@/locales/es/orders.json'
import enOrders from '@/locales/en/orders.json'
import esShifts from '@/locales/es/shifts.json'
import enShifts from '@/locales/en/shifts.json'

const ESTADOS_DE_LA_CUENTA = ['PENDING', 'CONFIRMED', 'PREPARING', 'READY', 'COMPLETED', 'CANCELLED', 'DELETED']
const ESTADOS_DEL_PAGO = ['PENDING', 'PARTIAL', 'PAID', 'REFUNDED']

describe('detalle de Pedidos: cada estado tiene su texto', () => {
  for (const [idioma, json] of [
    ['es', esOrders],
    ['en', enOrders],
  ] as const) {
    it(idioma, () => {
      const statuses = json.detail.statuses as Record<string, string>
      for (const s of [...ESTADOS_DE_LA_CUENTA, ...ESTADOS_DEL_PAGO]) expect(statuses[s], s).toBeTruthy()
    })
  }
  it('español: el pago reembolsado y el parcial', () => {
    expect(esOrders.detail.statuses.REFUNDED).toBe('Reembolsado')
    expect(esOrders.detail.statuses.PARTIAL).toBe('Pago parcial')
  })
})

describe('detalle de Turnos: un turno cerrándose no dice «Abierto»', () => {
  it('es / en', () => {
    expect(esShifts.detail.statusClosing).toBe('Cerrándose')
    expect(enShifts.detail.statusClosing).toBe('Closing')
  })
})
