import { beforeEach, describe, expect, it, vi } from 'vitest'

const post = vi.fn()
vi.mock('@/api', () => ({ default: { post: (...a: unknown[]) => post(...a) } }))

import { productInventoryApi, rawMaterialsApi } from '../inventory.service'

describe('ajustar existencias', () => {
  beforeEach(() => post.mockReset())

  it.each([
    ['un ingrediente', rawMaterialsApi.adjustStock],
    ['un producto', productInventoryApi.adjustStock],
  ])('🔴 %s: con el SERVIDOR colgado suelta a los 30 s, también la merma, que no lleva llave (hz:5b427945:D1, código r5 #8)', (_n, ajustar) => {
    void ajustar('v1', 'a1', { type: 'SPOILAGE', quantity: -1, idempotencyKey: 'folio' } as never)
    expect(post.mock.calls[0][2]).toEqual({ timeout: 30_000 })
    void ajustar('v1', 'a1', { type: 'PURCHASE', quantity: 1 } as never, 'llave')
    expect(post.mock.calls[1][2]).toEqual({ timeout: 30_000, headers: { 'Idempotency-Key': 'llave' } })
  })
})
