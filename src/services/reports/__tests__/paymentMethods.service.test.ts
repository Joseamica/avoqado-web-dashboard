/**
 * D15 (Codex r1 #2): el adaptador de «Métodos de pago» reconstruía la respuesta del Resumen de ventas (`dateRange`, `methods`,
 * `totals`) y tiraba `legacyUnavailable`. La pantalla guardaba 5 min unas cifras parciales sin aviso.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getMock = vi.fn()
vi.mock('@/api', () => ({ default: { get: (...args: unknown[]) => getMock(...args) } }))

import { fetchPaymentMethods } from '@/services/reports/paymentMethods.service'

const RANGO = { venueId: 'v1', startDate: '2026-10-01T06:00:00.000Z', endDate: '2026-11-01T05:59:59.999Z' }
const resumen = (extra: Record<string, unknown> = {}) => ({
  data: {
    success: true,
    data: {
      dateRange: { startDate: RANGO.startDate, endDate: RANGO.endDate },
      summary: { refunds: 0, tips: 10, platformFees: 0, totalCollected: 110, transactionCount: 1 },
      byPaymentMethodDetailed: [{ bucket: 'CASH', amount: 110, count: 1, percentage: 100, tips: 10, refunds: 0, platformFees: 0 }],
      ...extra,
    },
  },
})

describe('fetchPaymentMethods', () => {
  beforeEach(() => getMock.mockReset())

  it('🔴 conserva la marca de cobros QR incompletos', async () => {
    getMock.mockResolvedValueOnce(resumen({ legacyUnavailable: true }))

    const reporte = await fetchPaymentMethods(RANGO)

    expect(reporte.legacyUnavailable).toBe(true)
    expect(reporte.totals.collected).toBe(110) // las cifras que sí llegaron siguen
  })

  // hz:52f90cc6:D2: el Total venía de `summary`, que es otra cuenta (ya sin comisión, reembolsos sin propina y sin contar devoluciones).
  it('el Total es la suma de los renglones, no el resumen del SERVIDOR', async () => {
    getMock.mockResolvedValueOnce(
      resumen({
        summary: { refunds: 239.9, tips: -19.98, platformFees: 9.86, totalCollected: 120.14, transactionCount: 6 },
        byPaymentMethodDetailed: [
          { bucket: 'CARD', amount: 110, count: 8, percentage: 84.6, tips: -19.98, refunds: 259.88, platformFees: 9.86 },
          { bucket: 'CASH', amount: 20.1, count: 1, percentage: 15.4, tips: 0.1, refunds: 0, platformFees: 0 },
          { bucket: 'OTHER', amount: 0.2, count: 1, percentage: 0, tips: 0.2, refunds: 0, platformFees: 0 },
        ],
      }),
    )

    const { totals } = await fetchPaymentMethods(RANGO)

    expect(totals).toEqual({ collected: 130.3, transactions: 10, tips: -19.68, refunds: 259.88, platformFees: 9.86 })
  })

  // Auditoría r1: el servidor manda la comisión con 4 decimales; $0.425 salía 0.42 en el renglón del CSV y 0.43 en el Total.
  it('cada renglón va al centavo antes de sumar: la comisión de medio centavo no separa al Total de sus renglones', async () => {
    const renglon = { count: 1, percentage: 50, tips: 0, refunds: 0, platformFees: 0.425 }
    getMock.mockResolvedValueOnce(
      resumen({
        byPaymentMethodDetailed: [
          {
            ...renglon,
            bucket: 'CARD',
            amount: 17,
            subBuckets: [{ type: 'CREDIT', amount: 17, count: 1, percentage: 100, platformFees: 0.425 }],
          },
          { ...renglon, bucket: 'OTHER', amount: 17 },
        ],
      }),
    )

    const { methods, totals } = await fetchPaymentMethods(RANGO)

    expect(methods.map(m => m.platformFees.toFixed(2))).toEqual(['0.43', '0.43'])
    expect(methods[0].subRows[0].platformFees.toFixed(2)).toBe('0.43')
    expect(totals.platformFees.toFixed(2)).toBe('0.86')
  })

  it('sin la marca, la respuesta queda como siempre', async () => {
    getMock.mockResolvedValueOnce(resumen())

    const reporte = await fetchPaymentMethods(RANGO)

    expect(reporte).not.toHaveProperty('legacyUnavailable')
    expect(reporte).toEqual({
      dateRange: { startDate: RANGO.startDate, endDate: RANGO.endDate },
      methods: [{ bucket: 'CASH', amount: 110, count: 1, percentage: 100, tips: 10, refunds: 0, platformFees: 0, subRows: [] }],
      totals: { collected: 110, transactions: 1, tips: 10, refunds: 0, platformFees: 0 },
    })
  })
})
