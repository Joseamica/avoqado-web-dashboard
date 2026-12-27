/**
 * hz:e9a77248:A (2-dic-2026): «Con productos anulados» viaja como `withVoids=1` en el listado y en el resumen, y sólo cuando está
 * prendido. Sin él, las peticiones quedan EXACTAMENTE como estaban (un SERVIDOR anterior no lo conoce).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockGet = vi.fn()
vi.mock('@/api', () => ({ default: { get: (...args: unknown[]) => mockGet(...args) } }))

import { getOrders, getOrdersSummary } from '@/services/order.service'

const paginacion = { pageIndex: 0, pageSize: 100 }
const parametros = () => (mockGet.mock.calls[mockGet.mock.calls.length - 1][1] as { params: Record<string, string> }).params

beforeEach(() => {
  mockGet.mockReset()
  mockGet.mockResolvedValue({ data: { data: { groups: [] } } })
})

describe('withVoids en el listado y el resumen de Pedidos', () => {
  it('prendido: manda withVoids=1 en los dos', async () => {
    await getOrders('v1', paginacion, { withVoids: true })
    expect(parametros().withVoids).toBe('1')
    await getOrdersSummary('v1', { withVoids: true }, {})
    expect(parametros().withVoids).toBe('1')
  })

  it('apagado o ausente: no manda la llave', async () => {
    await getOrders('v1', paginacion, { withVoids: false })
    expect('withVoids' in parametros()).toBe(false)
    await getOrders('v1', paginacion)
    expect('withVoids' in parametros()).toBe(false)
    await getOrdersSummary('v1', { withVoids: false }, {})
    expect('withVoids' in parametros()).toBe(false)
    await getOrdersSummary('v1', {}, {})
    expect('withVoids' in parametros()).toBe(false)
  })

  it('sólo la lectura conjunta del Historial deja de repetirse sola, y lleva tiempo máximo (Codex D2 r5 · H5 y H7)', async () => {
    const opciones = () => mockGet.mock.calls[mockGet.mock.calls.length - 1][1] as { repetible?: boolean; timeout?: number }
    await getOrders('v1', paginacion)
    expect(opciones()).toEqual({ params: expect.anything() })
    await getOrdersSummary('v1', {}, {})
    expect(opciones()).toEqual({ params: expect.anything() })
    await getOrders('v1', paginacion, {}, false)
    expect(opciones()).toMatchObject({ repetible: false, timeout: 30_000 })
    await getOrdersSummary('v1', {}, {}, false)
    expect(opciones()).toMatchObject({ repetible: false, timeout: 30_000 })
  })
})
