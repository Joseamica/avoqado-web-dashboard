import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockUseAccess = vi.fn()
const mockUseCurrentVenue = vi.fn()
const mockUseQuery = vi.fn()

vi.mock('@/hooks/use-access', () => ({ useAccess: () => mockUseAccess() }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => mockUseCurrentVenue() }))
vi.mock('@tanstack/react-query', () => ({ useQuery: (options: unknown) => mockUseQuery(options) }))

import { planTierQueryKey, useTierFeatureAccess } from './use-tier-feature-access'

describe('useTierFeatureAccess entitlement resolution', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUseAccess.mockReturnValue({
      canFeature: vi.fn(() => false),
      role: 'OWNER',
      isWhiteLabelEnabled: false,
    })
    mockUseCurrentVenue.mockReturnValue({
      venueId: 'venue-1',
      venue: { id: 'venue-1', status: 'ACTIVE' },
    })
  })

  it('keeps existing fail-open access but does not mark an unresolved tier request as resolved', () => {
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[2] === 'planTier') {
        return { data: undefined, isLoading: false, isSuccess: false }
      }
      return { data: { activeFeatures: [] }, isLoading: false, isSuccess: true }
    })

    const { result } = renderHook(() => useTierFeatureAccess('CASH_RECONCILIATION'))

    expect(result.current.hasAccess).toBe(true)
    expect(result.current.isResolved).toBe(false)
  })

  it('reports a positive resolved denial for a normal FREE venue', () => {
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[2] === 'planTier') {
        return { data: { tier: 'FREE', exempt: false }, isLoading: false, isSuccess: true }
      }
      return { data: { activeFeatures: [] }, isLoading: false, isSuccess: true }
    })

    const { result } = renderHook(() => useTierFeatureAccess('CASH_RECONCILIATION'))

    expect(result.current.hasAccess).toBe(false)
    expect(result.current.isResolved).toBe(true)
    expect(result.current.requiredTier).toBe('PRO')
  })

  it('treats a demo bypass as positively resolved without issuing a tier request', () => {
    mockUseCurrentVenue.mockReturnValue({
      venueId: 'venue-demo',
      venue: { id: 'venue-demo', status: 'LIVE_DEMO' },
    })
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false, isSuccess: false })

    const { result } = renderHook(() => useTierFeatureAccess('CASH_RECONCILIATION'))

    expect(result.current.hasAccess).toBe(true)
    expect(result.current.isResolved).toBe(true)
  })
  // hz:0a8a6dbd:D4: la marca blanca no conoce los códigos del plan. Quien pregunta debe saber que ese «no» no lo dijo el plan.
  it.each([
    ['OWNER', 'ACTIVE', true],
    ['SUPERADMIN', 'ACTIVE', false],
    ['OWNER', 'LIVE_DEMO', false],
  ])('marca blanca: %s en un negocio %s → porMarcaBlanca = %s', (role, status, esperado) => {
    mockUseAccess.mockReturnValue({ canFeature: vi.fn(() => false), role, isWhiteLabelEnabled: true })
    mockUseCurrentVenue.mockReturnValue({ venueId: 'venue-1', venue: { id: 'venue-1', status } })
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false, isSuccess: false })

    const { result } = renderHook(() => useTierFeatureAccess('ADVANCED_REPORTS'))

    expect(result.current.porMarcaBlanca).toBe(esperado)
    expect(result.current.hasAccess).toBe(!esperado)
  })

  // hz:9b2c2411:D2: Descuentos y Reservaciones salían siempre con candado en marca blanca: preguntaban por `PROMOTIONS` y ella sólo
  // conoce `AVOQADO_PROMOTIONS`. Con su interruptor prendido decide el plan, como en el SERVIDOR.
  describe('marca blanca con sus interruptores', () => {
    const conPrendidas = (prendidas: string[], plan: object | undefined) => {
      mockUseAccess.mockReturnValue({ canFeature: (c: string) => prendidas.includes(c), role: 'OWNER', isWhiteLabelEnabled: true })
      mockUseQuery.mockImplementation((o: { queryKey: string[]; enabled: boolean }) =>
        o.queryKey[2] === 'planTier' && o.enabled
          ? { data: plan, isLoading: false, isSuccess: !!plan }
          : { data: undefined, isLoading: false, isSuccess: false },
      )
    }
    const PRO = { tier: 'PRO', exempt: false, grantedFeatureCodes: [] }
    const PREMIUM = { ...PRO, tier: 'PREMIUM' }
    const GRATIS = { ...PRO, tier: 'FREE' }
    const pregunta = (codigo: string) => renderHook(() => useTierFeatureAccess(codigo)).result.current.hasAccess

    it.each([
      ['PROMOTIONS', 'AVOQADO_PROMOTIONS', PRO],
      ['RESERVATIONS', 'AVOQADO_RESERVATIONS', PRO],
      ['LOYALTY_PROGRAM', 'AVOQADO_LOYALTY', PRO],
      ['COMMISSIONS', 'AVOQADO_COMMISSIONS', PREMIUM],
      ['INVENTORY_TRACKING', 'AVOQADO_INVENTORY', PREMIUM],
      ['AUTO_REORDER', 'AVOQADO_INVENTORY', PREMIUM],
      ['ADVANCED_REPORTS', 'AVOQADO_REPORTS', PRO],
    ])('🔴 %s con %s prendido: abre si el plan la trae, y con Gratis sale el candado', (codigo, interruptor, plan) => {
      conPrendidas([interruptor], plan)
      expect(pregunta(codigo)).toBe(true)
      conPrendidas([interruptor], GRATIS)
      expect(pregunta(codigo)).toBe(false)
    })

    it('un negocio exento la abre, y si el plan no se pudo leer también (el SERVIDOR decide)', () => {
      conPrendidas(['AVOQADO_PROMOTIONS'], { ...GRATIS, exempt: true })
      expect(pregunta('PROMOTIONS')).toBe(true)
      conPrendidas(['AVOQADO_PROMOTIONS'], undefined)
      expect(pregunta('PROMOTIONS')).toBe(true)
    })

    it('🔴 con el interruptor apagado sigue cerrada aunque el plan la traiga, y otro interruptor no la abre', () => {
      conPrendidas(['AVOQADO_RESERVATIONS'], { ...PREMIUM, exempt: true })
      expect(pregunta('PROMOTIONS')).toBe(false)
      expect(pregunta('CFDI')).toBe(false)
    })

    // «Saldo disponible» va con el mismo código del plan que los Reportes, pero la marca lo prende aparte (de fábrica, sólo al dueño).
    it('🔴 Reportes prendido no abre «Saldo disponible», y su propio interruptor sí', () => {
      const saldo = () => renderHook(() => useTierFeatureAccess('ADVANCED_REPORTS', undefined, 'AVOQADO_BALANCE')).result.current.hasAccess
      conPrendidas(['AVOQADO_REPORTS'], { ...PREMIUM, exempt: true })
      expect(saldo()).toBe(false)
      conPrendidas(['AVOQADO_BALANCE'], PRO)
      expect(saldo()).toBe(true)
      expect(pregunta('ADVANCED_REPORTS')).toBe(false)
      conPrendidas(['AVOQADO_BALANCE'], GRATIS)
      expect(saldo()).toBe(false)
      mockUseAccess.mockReturnValue({ canFeature: () => true, role: 'OWNER', isWhiteLabelEnabled: false })
      mockUseQuery.mockReturnValue({ data: PRO, isLoading: false, isSuccess: true })
      expect(saldo()).toBe(true)
    })

    it('las que la marca blanca nombra igual que el plan (UPSELL) las sigue decidiendo ella', () => {
      conPrendidas(['UPSELL'], GRATIS)
      expect(pregunta('UPSELL')).toBe(true)
    })

    // hz:8b989ab1:D1: «Campañas de correo» salía con «Mejora a Pro» a quien ya era Pro: la marca blanca no tiene cómo prenderla.
    it.each([
      ['CUSTOMER_CAMPAIGNS', PRO],
      ['BANK_RECONCILIATION', PRO],
      ['PRODUCT_VARIANTS', PRO],
      ['KITCHEN_DISPLAY', PRO],
      ['CASH_RECONCILIATION', PRO],
      ['DEVICE_MENUS', PRO],
      ['TRANSACTION_EXPORT', PREMIUM],
    ])('🔴 %s no tiene interruptor en la marca: la decide el plan, aunque no tenga ninguno prendido', (codigo, plan) => {
      conPrendidas([], plan)
      expect(pregunta(codigo)).toBe(true)
      conPrendidas([], GRATIS)
      expect(pregunta(codigo)).toBe(false)
      conPrendidas([], { ...GRATIS, exempt: true })
      expect(pregunta(codigo)).toBe(true)
    })

    it.each(['UPSELL', 'DELIVERY_CHANNELS', 'AGGREGATOR_PASSES', 'REFERRAL_PROGRAM', 'CFDI', 'VENUE_AUDIT_LOG', 'GIFT_CARDS', 'SERVICE_PAY', 'ONLINE_ORDERING'])(
      '🔴 %s sí la nombra la marca (o está fuera a propósito): sin prenderla sigue cerrada aunque el plan la traiga',
      codigo => {
        conPrendidas([], { ...PREMIUM, exempt: true })
        expect(pregunta(codigo)).toBe(false)
      },
    )

    it('🔴 Servicio de mesas vive en Configuración: sin ese interruptor sigue cerrado, y «Roles y permisos» no gana la categoría', () => {
      conPrendidas([], { ...PREMIUM, exempt: true })
      expect(pregunta('TABLE_SERVICE')).toBe(false)
      conPrendidas(['AVOQADO_SETTINGS'], PRO)
      expect(pregunta('TABLE_SERVICE')).toBe(true)
      conPrendidas(['AVOQADO_SETTINGS'], GRATIS)
      expect(pregunta('TABLE_SERVICE')).toBe(false)
    })
  })

  it('🔴 R4-8: con grantedFeatureCodes, una concesión vieja en la caché de /features NO gana', () => {
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[2] === 'planTier') {
        return { data: { tier: 'FREE', exempt: false, grantedFeatureCodes: [] }, isLoading: false, isSuccess: true }
      }
      // Caché de antes: la suelta de CFDI seguía activa. La consulta está deshabilitada, pero sus datos quedan.
      return { data: { activeFeatures: [{ feature: { code: 'CFDI' }, grantedByBasePlan: false }] }, isLoading: false, isSuccess: true }
    })

    const { result } = renderHook(() => useTierFeatureAccess('CFDI'))

    expect(result.current.hasAccess).toBe(false)
  })

  // E6a-fix F4 (hermano de useFeaturePrice): el mismo paywall lee estas listas; algo que no es arreglo no lo tumba.
  it('🔴 `activeFeatures` que no es arreglo no tumba el paywall: sin concesiones, decide el plan', () => {
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[2] === 'planTier') return { data: { tier: 'FREE', exempt: false }, isLoading: false, isSuccess: true }
      return { data: { activeFeatures: { CFDI: true } }, isLoading: false, isSuccess: true }
    })
    expect(renderHook(() => useTierFeatureAccess('CASH_RECONCILIATION')).result.current.hasAccess).toBe(false)
  })

  it('🔴 `grantedFeatureCodes` que no es arreglo no tumba el paywall ni concede algo por sus letras', () => {
    mockUseQuery.mockReturnValue({ data: { tier: 'FREE', exempt: false, grantedFeatureCodes: 'C' }, isLoading: false, isSuccess: true })
    expect(renderHook(() => useTierFeatureAccess('C')).result.current.hasAccess).toBe(false)
    mockUseQuery.mockReturnValue({
      data: { tier: 'FREE', exempt: false, grantedFeatureCodes: { CFDI: true } },
      isLoading: false,
      isSuccess: true,
    })
    expect(renderHook(() => useTierFeatureAccess('CFDI')).result.current.hasAccess).toBe(false)
  })

  it('🔴 R4-8: la clave del plan-tier cuelga de venueFeatures (invalidar compras o bajas la refresca)', () => {
    expect(planTierQueryKey('v1').slice(0, 2)).toEqual(['venueFeatures', 'v1'])
  })
})

it('uses the exact v1 snapshot without expanding its commercial tier into other features', () => {
  mockUseAccess.mockReturnValue({ canFeature: vi.fn(), role: 'MANAGER', isWhiteLabelEnabled: false })
  mockUseCurrentVenue.mockReturnValue({ venueId: 'v', venue: { status: 'ACTIVE' } })
  mockUseQuery.mockReturnValue({
    data: { tier: 'PREMIUM', exempt: false, accessSchemaVersion: 1, grantedFeatureCodes: ['CFDI'] },
    isLoading: false,
    isSuccess: true,
  })
  expect(renderHook(() => useTierFeatureAccess('INVENTORY_TRACKING')).result.current.hasAccess).toBe(false)
  expect(renderHook(() => useTierFeatureAccess('CFDI')).result.current.hasAccess).toBe(true)
})

describe('con las listas de funciones del servidor (planes editables, fase 2)', () => {
  const lista = (codes: string[]) => ({
    displayName: 'x',
    onSale: true,
    requiresCard: false,
    trialDays: 0,
    features: codes,
    monthly: { netCents: 1, grossCents: 1 },
    annual: { netCents: 1, grossCents: 1 },
  })
  const ofertaConReservasEn = (free: string[]) => ({
    offerVersion: 4,
    FREE: { displayName: 'Gratis', features: free },
    PRO: lista([...free, 'PROMOTIONS', 'RESERVATIONS']),
    PREMIUM: lista([...free, 'PROMOTIONS', 'RESERVATIONS', 'CFDI']),
    featureNames: {
      RESERVATIONS: { es: 'Reservas' },
      PROMOTIONS: { es: 'Promociones' },
      CFDI: { es: 'CFDI' },
      VARIABLE_WEIGHT_BARCODE: { es: 'Peso' },
    },
  })
  const consultas = (planOffer: unknown) =>
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) => {
      if (options.queryKey[0] === 'plan-offer') return { data: planOffer, isPending: false, isError: false }
      if (options.queryKey[2] === 'planTier')
        return { data: { tier: 'FREE', exempt: false, grantedFeatureCodes: [] }, isLoading: false, isSuccess: true }
      return { data: undefined, isLoading: false, isSuccess: false }
    })

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseAccess.mockReturnValue({ canFeature: vi.fn(() => false), role: 'OWNER', isWhiteLabelEnabled: false })
    mockUseCurrentVenue.mockReturnValue({ venueId: 'venue-1', venue: { id: 'venue-1', status: 'ACTIVE' } })
  })

  it('🔴 con Reservas abierta, sin recargar: al publicar RESERVATIONS en Gratis el candado se abre en la siguiente lectura (≤5 min)', () => {
    consultas(ofertaConReservasEn([]))
    const { result, rerender } = renderHook(() => useTierFeatureAccess('RESERVATIONS'))
    expect(result.current.hasAccess).toBe(false)
    expect(result.current.requiredTier).toBe('PRO')
    // Las dos lecturas que deciden el candado se refrescan solas cada 5 min con la pestaña visible, y al volver a ella.
    for (const key of [['plan-offer'], planTierQueryKey('venue-1')]) {
      const opts = mockUseQuery.mock.calls.map(c => c[0] as any).find(o => JSON.stringify(o.queryKey) === JSON.stringify(key))
      expect(opts.refetchInterval).toBeLessThanOrEqual(5 * 60_000)
      expect(opts.refetchIntervalInBackground).toBe(false)
      expect(opts.refetchOnWindowFocus).toBe(true)
    }
    consultas(ofertaConReservasEn(['RESERVATIONS']))
    rerender()
    expect(result.current.hasAccess).toBe(true)
    expect(result.current.requiredTier).toBe('FREE')
  })

  it('🔴 producción (accessSchemaVersion 1): la 2.ª lectura de /plan-tier trae RESERVATIONS concedida y el candado se abre sin recargar', () => {
    let concedidas: string[] = []
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) =>
      options.queryKey[0] === 'plan-offer'
        ? { data: ofertaConReservasEn([]), isPending: false, isError: false }
        : {
            data: { tier: 'FREE', exempt: false, accessSchemaVersion: 1, grantedFeatureCodes: concedidas },
            isLoading: false,
            isSuccess: true,
          },
    )
    const { result, rerender } = renderHook(() => useTierFeatureAccess('RESERVATIONS'))
    expect(result.current.hasAccess).toBe(false)
    concedidas = ['RESERVATIONS']
    rerender()
    expect(result.current.hasAccess).toBe(true)
  })

  it('una función que ya no trae ningún plan: requiredTier null y sin acceso aunque el negocio sea Premium', () => {
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) =>
      options.queryKey[0] === 'plan-offer'
        ? { data: ofertaConReservasEn([]), isPending: false, isError: false }
        : { data: { tier: 'PREMIUM', exempt: false, grantedFeatureCodes: [] }, isLoading: false, isSuccess: true },
    )
    const { result } = renderHook(() => useTierFeatureAccess('VARIABLE_WEIGHT_BARCODE'))
    expect(result.current.requiredTier).toBeNull()
    expect(result.current.hasAccess).toBe(false)
  })

  it('…pero si la compró suelta, la concesión gana', () => {
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) =>
      options.queryKey[0] === 'plan-offer'
        ? { data: ofertaConReservasEn([]), isPending: false, isError: false }
        : { data: { tier: 'FREE', exempt: false, grantedFeatureCodes: ['VARIABLE_WEIGHT_BARCODE'] }, isLoading: false, isSuccess: true },
    )
    expect(renderHook(() => useTierFeatureAccess('VARIABLE_WEIGHT_BARCODE')).result.current.hasAccess).toBe(true)
  })
})

// Planes libres (B2-D1): con una v2 vigente, /plan-tier dice qué plan trae cada función y su escalera; el cartel nombra ESE plan.
describe('planes libres: el plan que abre la función', () => {
  const escalera = [
    { id: 'FREE', nombre: 'Gratis', rango: 0 },
    { id: 'BASICO_2', nombre: 'Básico', rango: 1 },
    { id: 'PRO', nombre: 'Pro', rango: 2 },
  ]
  const conPlanTier = (planTier: Record<string, unknown>) =>
    mockUseQuery.mockImplementation((options: { queryKey: string[] }) =>
      options.queryKey[2] === 'planTier'
        ? { data: planTier, isLoading: false, isSuccess: true }
        : { data: undefined, isLoading: false, isSuccess: false, isPending: false, isError: false },
    )
  const v2 = { planId: 'FREE', planName: 'Gratis', planLadder: escalera }

  beforeEach(() => {
    vi.clearAllMocks()
    mockUseAccess.mockReturnValue({ canFeature: vi.fn(() => false), role: 'OWNER', isWhiteLabelEnabled: false })
    mockUseCurrentVenue.mockReturnValue({ venueId: 'venue-1', venue: { id: 'venue-1', status: 'ACTIVE' } })
  })

  it('un negocio Gratis: el plan que abre Inventario es Básico, y el acceso lo sigue decidiendo el SERVIDOR', () => {
    conPlanTier({
      tier: 'FREE',
      exempt: false,
      accessSchemaVersion: 1,
      grantedFeatureCodes: ['CFDI'],
      ...v2,
      planFeaturePlans: { INVENTORY_TRACKING: 'BASICO_2', CFDI: 'PRO' },
    })
    const inventario = renderHook(() => useTierFeatureAccess('INVENTORY_TRACKING')).result.current
    expect(inventario.requiredPlan).toEqual({ id: 'BASICO_2', nombre: 'Básico', rango: 1 })
    expect(inventario.hasAccess).toBe(false)
    // Concedida por el SERVIDOR: abierta aunque el mapa diga Pro.
    expect(renderHook(() => useTierFeatureAccess('CFDI')).result.current.hasAccess).toBe(true)
  })

  it("'NONE': ningún plan la trae → requiredPlan null y requiredTier null (aunque un plan viejo la tenga)", () => {
    conPlanTier({ tier: 'FREE', exempt: false, grantedFeatureCodes: [], ...v2, planFeaturePlans: { INVENTORY_TRACKING: 'NONE' } })
    const r = renderHook(() => useTierFeatureAccess('INVENTORY_TRACKING')).result.current
    expect(r.requiredPlan).toBeNull()
    expect(r.requiredTier).toBeNull()
  })

  it('regresión: sin campos v2, requiredPlan undefined y requiredTier el de hoy', () => {
    conPlanTier({ tier: 'FREE', exempt: false, grantedFeatureCodes: [] })
    const r = renderHook(() => useTierFeatureAccess('CASH_RECONCILIATION')).result.current
    expect(r.requiredPlan).toBeUndefined()
    expect(r.requiredTier).toBe('PRO')
  })

  it('un código que el mapa no trae, o un plan fuera de la escalera → undefined (se decide como hoy)', () => {
    conPlanTier({ tier: 'FREE', exempt: false, grantedFeatureCodes: [], ...v2, planFeaturePlans: { CFDI: 'PLUS_9' } })
    expect(renderHook(() => useTierFeatureAccess('CASH_RECONCILIATION')).result.current.requiredPlan).toBeUndefined()
    expect(renderHook(() => useTierFeatureAccess('CFDI')).result.current.requiredPlan).toBeUndefined()
  })
})
