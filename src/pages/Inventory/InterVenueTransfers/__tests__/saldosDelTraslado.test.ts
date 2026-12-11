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

describe('saldosDelTraslado con historial largo (Codex r1)', () => {
  // 999,999,910.701 enviados; un cierre de 999,999,900 y 10,700 de 0.001: falta exactamente 0.001.
  const grande = {
    id: 'g',
    quantityRequested: '999999910.701',
    quantityDispatched: '999999910.701',
    quantityReceived: '0',
  } as InterVenueTransferItem
  const lineas = [
    { itemId: 'g', quantity: '999999900', reason: 'LOST_IN_TRANSIT' },
    ...Array.from({ length: 10700 }, () => ({ itemId: 'g', quantity: '0.001', reason: 'DAMAGED' })),
  ]
  const transfer = { items: [grande], varianceResolutions: [{ lines: lineas }] } as unknown as InterVenueTransferDetail

  it('no esconde la milésima que sí falta', () => {
    expect(receiptAvailable(transfer, grande)).toBe(0.001)
    expect(varianceAvailable(transfer, grande, 'LOST_IN_TRANSIT')).toBe(0.001)
  })
})
