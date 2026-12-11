import { describe, expect, it } from 'vitest'

import type { InterVenueTransferDetail, InterVenueTransferItem } from '@/services/interVenueTransfer.service'

import { pendingReceipt, receiptAvailable, varianceAvailable } from '../saldosDelTraslado'

// 0.600 kg pedidos, 0.400 enviados, 0.100 recibidos y 0.300 cerrados como perdidos (hz:b36914c8:D2).
const item = { id: 'i1', quantityRequested: '0.600', quantityDispatched: '0.400', quantityReceived: '0.100' } as InterVenueTransferItem
const conPerdida = (quantity: string) =>
  ({
    items: [item],
    varianceResolutions: [{ lines: [{ itemId: 'i1', quantity, reason: 'LOST_IN_TRANSIT' }] }],
  }) as unknown as InterVenueTransferDetail

describe('saldosDelTraslado (hz:b36914c8:D2)', () => {
  it('sin nada por recibir da 0 exacto, sin residuo de decimales', () => {
    expect(receiptAvailable(conPerdida('0.300'), item)).toBe(0)
    expect(varianceAvailable(conPerdida('0.300'), item, 'LOST_IN_TRANSIT')).toBe(0)
  })

  it('lo no despachado sigue abierto: 0.200', () => {
    expect(varianceAvailable(conPerdida('0.300'), item, 'NOT_DISPATCHED')).toBe(0.2)
  })

  it('con algo por recibir da el número limpio', () => {
    expect(pendingReceipt(item)).toBe(0.3)
    expect(receiptAvailable(conPerdida('0.100'), item)).toBe(0.2)
  })
})
