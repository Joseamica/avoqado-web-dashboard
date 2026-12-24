import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/api'
import {
  cancelVenuePlan,
  createPlanCheckoutSession,
  downgradeVenueToFree,
  getBillingPortalUrl,
  getVenueSeatStatus,
  parseVenuePlanTierInfo,
} from '@/services/features.service'

vi.mock('@/api', () => ({ default: { post: vi.fn(), get: vi.fn() } }))

beforeEach(() => {
  vi.mocked(api.post).mockResolvedValue({ data: { data: { state: 'canceling' } } } as never)
})

describe('plan cancel requests carry the owner reason', () => {
  it('cancel sends the reason, or an empty body', async () => {
    await cancelVenuePlan('v1', { reason: 'TOO_EXPENSIVE', comment: 'Caro' })
    expect(api.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/plan/cancel', { reason: 'TOO_EXPENSIVE', comment: 'Caro' })
    await cancelVenuePlan('v1')
    expect(api.post).toHaveBeenLastCalledWith('/api/v1/dashboard/venues/v1/plan/cancel', {})
  })

  it('downgrade keeps the selection and adds the reason', async () => {
    await downgradeVenueToFree('v1', ['sv1'], { reason: 'OTHER' })
    expect(api.post).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/plan/downgrade', { keepStaffVenueIds: ['sv1'], reason: 'OTHER' })
  })
})

// Planes editables (B2, Task 12): lo nuevo viaja sólo si viene; sin opciones, el cuerpo de hoy.
describe('el checkout de «Tu plan» y el portal mandan sólo lo que traen', () => {
  it('createPlanCheckoutSession: sin opciones, { tier, interval }; con comprobante o aceptación, también ésos', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { url: 'https://checkout.stripe.example/c/1' } } as never)
    await createPlanCheckoutSession('v1', 'PRO', 'monthly')
    expect(api.post).toHaveBeenLastCalledWith('/api/v1/dashboard/venues/v1/plan/checkout', { tier: 'PRO', interval: 'monthly' })
    await createPlanCheckoutSession('v1', 'PRO', 'annual', { quoteToken: 'tok_v2' })
    expect(api.post).toHaveBeenLastCalledWith('/api/v1/dashboard/venues/v1/plan/checkout', {
      tier: 'PRO',
      interval: 'annual',
      quoteToken: 'tok_v2',
    })
    await createPlanCheckoutSession('v1', 'PREMIUM', 'annual', { acceptanceId: 'cacc1' })
    expect(api.post).toHaveBeenLastCalledWith('/api/v1/dashboard/venues/v1/plan/checkout', {
      tier: 'PREMIUM',
      interval: 'annual',
      acceptanceId: 'cacc1',
    })
  })

  it('getBillingPortalUrl: sin opciones, el cuerpo de hoy (vuelve a esta página); con PONER_TARJETA, el flujo y su regreso', async () => {
    vi.mocked(api.post).mockResolvedValue({ data: { success: true, url: 'https://billing.stripe.example/p/1' } } as never)
    const TOPE = { timeout: 30_000 } // con el SERVIDOR colgado, a los 30 s sale el aviso y el botón regresa
    await getBillingPortalUrl('v1')
    expect(api.post).toHaveBeenLastCalledWith('/api/v1/dashboard/venues/v1/billing-portal', { returnUrl: window.location.href }, TOPE)
    const regreso = 'https://dashboard.example.com/venues/x/settings/billing/subscriptions?portal=tarjeta'
    await getBillingPortalUrl('v1', { flujo: 'PONER_TARJETA', returnUrl: regreso })
    expect(api.post).toHaveBeenLastCalledWith(
      '/api/v1/dashboard/venues/v1/billing-portal',
      { returnUrl: regreso, flujo: 'PONER_TARJETA' },
      TOPE,
    )
  })
})

describe('la lectura del cupo tiene tope (Codex c14 #1)', () => {
  it('pide el cupo con un tope de 15 s: una lectura colgada no se queda como la vigente', async () => {
    vi.mocked(api.get).mockResolvedValue({ data: { data: { allowed: true } } } as never)
    await getVenueSeatStatus('v1')
    expect(api.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/plan/seat-status', { timeout: 15_000 })
  })
})

// Planes libres (B2-D1): con una v2 vigente, /plan-tier agrega el plan del negocio, su nombre, la escalera y el plan de cada función.
describe('/plan-tier con planes libres', () => {
  const base = {
    tier: 'FREE',
    grandfathered: false,
    exempt: false,
    accessSchemaVersion: 1,
    accessObservedAt: '2026-12-20T10:00:00.000Z',
    grantedFeatureCodes: ['CFDI'],
  }
  const v2 = {
    planId: 'BASICO_2',
    planName: 'Básico',
    planFeaturePlans: { INVENTORY_TRACKING: 'BASICO_2', RESERVATIONS: 'NONE' },
    planLadder: [
      { id: 'FREE', nombre: 'Gratis', rango: 0 },
      { id: 'BASICO_2', nombre: 'Básico', rango: 1 },
    ],
  }

  it('conserva los cuatro campos', () => {
    expect(parseVenuePlanTierInfo({ ...base, ...v2 })).toMatchObject(v2)
  })

  it('sin ellos, la lectura es la de hoy', () => {
    const leida = parseVenuePlanTierInfo(base)
    expect(leida).toMatchObject(base)
    for (const k of Object.keys(v2)) expect(leida).not.toHaveProperty(k)
  })

  it.each([
    ['una escalera con un rango que no es número', { planLadder: [{ id: 'FREE', nombre: 'Gratis', rango: '0' }] }],
    ['un mapa con un plan que no es texto', { planFeaturePlans: { CFDI: 3 } }],
    ['un nombre del plan que no es texto', { planName: 7 }],
  ])('%s: se caen los CUATRO juntos y lo demás se lee igual (nunca truena la lectura)', (_n, malo) => {
    const leida = parseVenuePlanTierInfo({ ...base, ...v2, ...malo })
    expect(leida).toMatchObject(base)
    for (const k of Object.keys(v2)) expect(leida).not.toHaveProperty(k)
  })
})
