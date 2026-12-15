import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/api', () => ({ default: { post: vi.fn() } }))

import api from '@/api'
import { commissionService } from '../commission.service'

const post = vi.mocked(api.post)

describe('comisiones de la lista de pagos', () => {
  beforeEach(() => {
    post.mockReset()
    // Como el servidor: sólo contesta los primeros 100 de cada petición.
    post.mockImplementation(async (_url, body) => ({
      data: { data: Object.fromEntries((body as { paymentIds: string[] }).paymentIds.slice(0, 100).map(id => [id, { netCommission: 1 }])) },
    }))
  })

  it('con más de 100 cobros pide por grupos y no pierde ninguno', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `p${i}`)
    expect(Object.keys(await commissionService.getCommissionsByPaymentIds('v1', ids))).toEqual(ids)
    expect(post).toHaveBeenCalledTimes(3)
  })

  it('con pocos manda una sola petición, y sin cobros ninguna', async () => {
    await commissionService.getCommissionsByPaymentIds('v1', ['p1'])
    expect(post).toHaveBeenCalledTimes(1)
    expect(await commissionService.getCommissionsByPaymentIds('v1', [])).toEqual({})
    expect(post).toHaveBeenCalledTimes(1)
  })
})
