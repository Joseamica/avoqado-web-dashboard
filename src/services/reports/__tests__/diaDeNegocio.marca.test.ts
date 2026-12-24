/**
 * hz:117e7d39:D6 — la marca de versión. El SERVIDOR interpreta y agrupa por día de negocio (4:00 a. m.) sólo si la petición trae
 * `diaDeNegocio=1`; sin ella, como siempre (un panel viejo no se mueve). La mandan los reportes de la fase 1. Cada servicio de esta
 * lista lo usa sólo su pantalla de la fase 1 (se revisó quién los llama); lo que el SERVIDOR deja en calendario (antigüedad y
 * pendientes de tarjetas de regalo) no la lleva.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const getMock = vi.fn()
vi.mock('@/api', () => ({ default: { get: (...args: unknown[]) => getMock(...args) } }))

import { fetchAppliedDiscounts } from '@/services/reports/appliedDiscounts.service'
import { fetchClassAttendance } from '@/services/reports/classAttendance.service'
import { fetchKitchenHistory } from '@/services/reports/kitchenHistory.service'
import { fetchPaymentMethods } from '@/services/reports/paymentMethods.service'
import { fetchPromotionSales } from '@/services/reports/promotions.service'
import { fetchRefunds } from '@/services/reports/refunds.service'
import { fetchSalesByCategory } from '@/services/reports/salesByCategory.service'
import { fetchSalesByItem } from '@/services/reports/salesByItem.service'
import { fetchSalesSummary } from '@/services/reports/salesSummary.service'
import { getTenderCommissions } from '@/services/tenderType.service'
import { getGiftCardAging, getGiftCardSummary, listGiftCardPendingAccounting } from '@/services/giftCard.service'
import { upsellService } from '@/services/upsell.service'

const DESDE = '2026-12-05T10:00:00.000Z'
const HASTA = '2026-12-06T09:59:59.999Z'
const R = { venueId: 'v1', startDate: DESDE, endDate: HASTA }
/** Los params de la última petición (la respuesta fingida puede no servirle al adaptador: sólo importa lo que salió). */
const params = async (pedir: () => Promise<unknown>) => {
  await pedir().catch(() => undefined)
  const ultima = getMock.mock.calls[getMock.mock.calls.length - 1] // índice, no `.at(-1)`: el tsconfig usa lib ES2020
  return (ultima?.[1] as { params?: Record<string, unknown> } | undefined)?.params ?? {}
}

beforeEach(() => {
  getMock.mockReset()
  getMock.mockResolvedValue({ data: { success: true, data: { byPaymentMethodDetailed: [], items: [], summary: {}, dateRange: {} } } })
})

describe('los reportes de la fase 1 mandan diaDeNegocio=1', () => {
  it.each([
    ['Resumen de ventas', () => fetchSalesSummary(R)],
    ['Formas de pago', () => fetchPaymentMethods(R)],
    ['Ventas por producto', () => fetchSalesByItem(R)],
    ['Ventas por categoría', () => fetchSalesByCategory(R)],
    ['Reembolsos', () => fetchRefunds(R)],
    ['Promociones', () => fetchPromotionSales(R)],
    ['Descuentos aplicados', () => fetchAppliedDiscounts({ venueId: 'v1', from: DESDE, to: HASTA, page: 1 })],
    ['Historial de cocina', () => fetchKitchenHistory('v1', { from: DESDE, to: HASTA, page: 1 })],
    ['Asistencia a clases', () => fetchClassAttendance('v1', { from: DESDE, to: HASTA, page: 1 })],
    ['Tipos de pago: lo que te costaron', () => getTenderCommissions('v1')],
    ['Tarjetas de regalo: resumen del periodo', () => getGiftCardSummary('v1', { from: '2026-12-01', to: '2026-12-05' })],
    ['Sugerencias de venta: desempeño', () => upsellService.getPerformance('v1')],
  ] as Array<[string, () => Promise<unknown>]>)('%s', async (_nombre, pedir) => {
    const p = await params(pedir)
    expect(p.diaDeNegocio).toBe('1')
  })

  it('las fechas siguen saliendo tal cual (el instante de las 4:00 lo pone el selector, no el servicio)', async () => {
    expect(await params(() => fetchSalesSummary(R))).toMatchObject({ startDate: DESDE, endDate: HASTA })
  })

  it('tarjetas de regalo: la antigüedad y los pendientes contables siguen en calendario (Codex plan r2 #7): sin la marca', async () => {
    expect(await params(() => getGiftCardAging('v1', '2026-12-05'))).not.toHaveProperty('diaDeNegocio')
    expect(
      await params(() => listGiftCardPendingAccounting('v1', { page: 1, pageSize: 50, from: '2026-12-01', to: '2026-12-05' })),
    ).not.toHaveProperty('diaDeNegocio')
  })
})

describe('Sugerencias de venta: desempeño', () => {
  it('con fechas, las manda junto a la marca', async () => {
    expect(await params(() => upsellService.getPerformance('v1', '2026-11-01', '2026-11-30'))).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      diaDeNegocio: '1',
    })
  })
})
