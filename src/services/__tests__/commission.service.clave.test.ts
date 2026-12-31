// ft-graves, D-D1: lo que crea algo en Comisiones manda `Idempotency-Key` cuando la pantalla le da una clave; sin clave, la
// petición es la de siempre (un servidor viejo no la necesita y un cliente viejo no la manda).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { commissionService } from '../commission.service'

const m = vi.hoisted(() => ({
  post: vi.fn(async (..._args: unknown[]) => ({ data: { id: 'x' } })),
  put: vi.fn(async (..._args: unknown[]) => ({ data: { id: 'x' } })),
}))
vi.mock('@/api', () => ({ default: { post: m.post, put: m.put } }))

const cabecera = (llamada = 0) => (m.post.mock.calls[llamada]?.[2] as { headers?: Record<string, string> } | undefined)?.headers

beforeEach(() => vi.clearAllMocks())

describe('commissionService: Idempotency-Key al crear', () => {
  it.each([
    ['createConfig', () => commissionService.createConfig('v1', { name: 'a' } as never, 'k1')],
    ['createOrgConfig', () => commissionService.createOrgConfig('v1', { name: 'a' } as never, 'k1')],
    ['createTier', () => commissionService.createTier('v1', 'c1', { tierLevel: 1 } as never, 'k1')],
    ['createTiersBatch', () => commissionService.createTiersBatch('v1', 'c1', [], 'k1')],
    ['createOverride', () => commissionService.createOverride('v1', 'c1', { staffId: 's1' } as never, 'k1')],
    ['createSalesGoal', () => commissionService.createSalesGoal('v1', { goal: 1 } as never, 'k1')],
  ])('🔴 %s manda la clave en la cabecera', async (_nombre, llamar) => {
    await llamar()
    expect(cabecera()).toEqual({ 'Idempotency-Key': 'k1' })
  })

  it('🔴 replaceConfig: UNA llamada a la copia con `replace: true`, los cambios y la clave (ft-graves, reemplazo atómico)', async () => {
    await commissionService.replaceConfig('v1', 'c1', { name: 'Nuevo', calcType: 'PERCENTAGE', defaultRate: 0.12 }, 'k9')
    expect(m.post).toHaveBeenCalledTimes(1)
    expect(m.post.mock.calls[0][0]).toBe('/api/v1/dashboard/commissions/venues/v1/configs/c1/copy')
    expect(m.post.mock.calls[0][1]).toEqual({ replace: true, name: 'Nuevo', calcType: 'PERCENTAGE', defaultRate: 0.12 })
    expect(cabecera()).toEqual({ 'Idempotency-Key': 'k9' })
  })

  it('sin clave, no manda cabecera (la petición de siempre)', async () => {
    await commissionService.createConfig('v1', { name: 'a' } as never)
    expect(m.post.mock.calls[0][2]).toBeUndefined()
  })

  it('🔴 editar un nivel y una excepción va por PUT: con PATCH el SERVIDOR contestaba 404 siempre (hz:15ec4b14:D15, D21)', async () => {
    await commissionService.updateTier('v1', 't1', { rate: 0.1, expectedUpdatedAt: 'x' }, 'k1')
    await commissionService.updateOverride('v1', 'o1', { customRate: 0.1, expectedUpdatedAt: 'x' }, 'k2')
    expect(m.put.mock.calls.map(c => c[0])).toEqual([
      '/api/v1/dashboard/commissions/venues/v1/tiers/t1',
      '/api/v1/dashboard/commissions/venues/v1/overrides/o1',
    ])
    // Con llave: si se pierde la respuesta, el reintento no se topa con la versión que él mismo acaba de guardar.
    expect(m.put.mock.calls.map(c => (c[2] as { headers: Record<string, string> }).headers['Idempotency-Key'])).toEqual(['k1', 'k2'])
  })
})
