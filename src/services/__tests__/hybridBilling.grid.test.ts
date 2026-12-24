import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import { hybridBilling, parseFeatureGrid } from '@/services/hybridBilling.service'

vi.mock('@/api', () => ({ default: { post: vi.fn(), get: vi.fn() }, publicApi: { get: vi.fn() } }))

const offer = {
  publicationId: 'pub_1',
  campaignId: 'camp_1',
  name: 'Reservas',
  kind: 'FEATURES',
  planTier: null,
  price: 129,
  renewal: 'SAME_PRICE',
  renewalPrice: null,
  promotionCycles: null,
  includedFeatureCodes: ['RESERVATIONS'],
}
const grid = {
  catalogVersion: 'v1',
  purchasesEnabled: true,
  plans: { PRO: null, PREMIUM: null },
  entries: [
    {
      id: 'RESERVATIONS',
      featureCode: 'RESERVATIONS',
      names: { es: 'Reservas', en: 'Reservations', fr: 'Réservations' },
      description: 'Agenda',
      category: 'team',
      minimumTier: 'PRO',
      offering: 'CONFIGURABLE',
      access: { source: 'NONE', contractId: null, paidThrough: null, cancelAt: null },
      offer,
    },
  ],
}

beforeEach(() => {
  vi.mocked(api.get).mockResolvedValue({ data: { data: grid } } as never)
  vi.mocked(api.post).mockResolvedValue({ data: { data: {} } } as never)
})

describe('feature grid and hybrid writes', () => {
  it('reads and validates the feature grid', async () => {
    await expect(hybridBilling.featureGrid('venue')).resolves.toEqual(grid)
    expect(api.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/venue/hybrid-billing/feature-grid')
  })

  it('keeps the list price, the list alternative and the plan lists (fields a server before 2026-10 does not send)', () => {
    const list = { ...offer, publicationId: 'pub_list', price: 159, listPrice: 159 }
    const withLists = {
      ...grid,
      planListOffers: { PRO: { ...offer, kind: 'PLAN', planTier: 'PRO', price: 1158.84, listPrice: 1158.84 }, PREMIUM: null },
      entries: [{ ...grid.entries[0], offer: { ...offer, listPrice: 159 }, listOffer: list }],
    }
    expect(parseFeatureGrid(withLists)).toEqual(withLists)
    expect(parseFeatureGrid(grid)).toEqual(grid)
  })

  it('conserva que una función del plan ya sólo se tiene por los 3 días de después', () => {
    const access = { ...grid.entries[0].access, source: 'PLAN', soloPorLaGracia: true }
    const enLosTresDias = { ...grid, entries: [{ ...grid.entries[0], access }] }
    expect(parseFeatureGrid(enLosTresDias)).toEqual(enLosTresDias)
  })

  it('planes libres: conserva la oferta de cada plan por su id, con la versión de la titular y si ya no se vende', () => {
    const plan = {
      ...offer,
      kind: 'PLAN',
      planTier: null,
      name: 'Básico',
      price: 578.84,
      renewalPrice: null,
      includedFeatureCodes: ['CFDI'],
    }
    const conPlanes = {
      ...grid,
      planesDeLaOferta: {
        BASICO_2: plan,
        'PRO:YEARLY': {
          ...plan,
          name: 'Pro',
          price: 11588.4,
          suVersion: { ofertaNumero: 2, publicationId: 'pub_v2', price: 9990, includedFeatureCodes: ['CFDI'], usuarios: null },
          fueraDeVenta: true,
        },
        // El suyo que sólo se vende con su liga: sin `oculto`, la página diría «Ya no se vende».
        ESPECIAL: { ...plan, name: 'Especial', fueraDeVenta: true, oculto: true },
      },
    }
    expect(parseFeatureGrid(conPlanes)).toEqual(conPlanes)
    // Sin planes nuevos (interruptor apagado o la v1), la cuadrícula se lee igual que hoy, sin la llave.
    expect(parseFeatureGrid(grid)).not.toHaveProperty('planesDeLaOferta')
  })

  it('planes libres D3a: conserva versionesCompletas: false y el tope público de usuarios de cada plan', () => {
    const plan = {
      ...offer,
      kind: 'PLAN',
      planTier: null,
      name: 'Básico',
      price: 578.84,
      renewalPrice: null,
      includedFeatureCodes: ['CFDI'],
    }
    const incompleta = {
      ...grid,
      versionesCompletas: false,
      planesDeLaOferta: { BASICO: { ...plan, usuarios: 3 }, PRO: { ...plan, usuarios: null } },
    }
    expect(parseFeatureGrid(incompleta)).toEqual(incompleta)
    // Un servidor anterior no lo manda: la lectura no lo inventa.
    expect(parseFeatureGrid(grid)).not.toHaveProperty('versionesCompletas')
    expect(() => parseFeatureGrid({ ...incompleta, versionesCompletas: true })).toThrow()
  })

  it('rejects a grid this client does not understand', () => {
    expect(() => parseFeatureGrid({ ...grid, entries: [{ ...grid.entries[0], category: 'magic' }] })).toThrow()
  })

  it('a list price is a bounded amount like the price: never fractions of a cent or out of range', () => {
    const withList = (listPrice: number) => ({ ...grid, entries: [{ ...grid.entries[0], offer: { ...offer, listPrice } }] })
    expect(() => parseFeatureGrid(withList(159.999))).toThrow()
    expect(() => parseFeatureGrid(withList(-1))).toThrow()
    expect(() => parseFeatureGrid(withList(Number.POSITIVE_INFINITY))).toThrow()
    expect(parseFeatureGrid(withList(159.99))).toEqual(withList(159.99))
  })

  it('a contract cancellation carries the reason next to the observed revision', async () => {
    await hybridBilling.cancelContract('venue', 'hc_1', 3, { reason: 'TEMPORARY', comment: 'Cerramos agosto' })
    expect(api.post).toHaveBeenCalledWith(
      '/api/v1/dashboard/venues/venue/hybrid-billing/contracts/hc_1/cancel',
      {
        expectedRevision: 3,
        reason: 'TEMPORARY',
        comment: 'Cerramos agosto',
      },
      { repetible: true },
    ) // D6: el servidor devuelve la cancelación existente sin otro efecto
  })
})
