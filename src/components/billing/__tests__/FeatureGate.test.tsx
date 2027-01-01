// src/components/billing/__tests__/FeatureGate.test.tsx
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { FeatureGate } from '../FeatureGate'
import {
  OFERTA_V2_CON_CENTAVOS,
  OFERTA_CARGANDO,
  OFERTA_CON_LISTAS,
  OFERTA_SIN_DATO,
  OFERTA_V1,
  OFERTA_V2_PLUS,
  OFERTA_V3_PREMIUM_FUERA,
  ofertaActual,
} from '@/hooks/__tests__/planOfferFixtures'
import type { PlanState } from '@/services/features.service'

vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})

// ---------------------------------------------------------------------------
// i18n stub: renders keys as "key:interpolated-value" so assertions are stable
// ---------------------------------------------------------------------------
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, o?: Record<string, unknown>) => {
      // El nombre del plan sale del hook (B4): como el idioma real, «plan.tiers.premium.name» → «Premium».
      const nombre = /^plan\.tiers\.(\w+)\.name$/.exec(k)
      if (nombre) return nombre[1].charAt(0).toUpperCase() + nombre[1].slice(1)
      const partes = [k]
      if (o?.tier) partes.push(String(o.tier))
      if (o?.price) partes.push(String(o.price))
      return partes.join(':')
    },
  }),
}))

// ---------------------------------------------------------------------------
// useAccess mock — default values overridden per-test
// ---------------------------------------------------------------------------
const mockCanFeature = vi.fn()
const mockCan = vi.fn()
const mockUseAccess = vi.fn()
vi.mock('@/hooks/use-access', () => ({ useAccess: () => mockUseAccess() }))

// ---------------------------------------------------------------------------
// useCurrentVenue mock — overridable per-test (e.g. demo venue status)
// ---------------------------------------------------------------------------
const mockUseCurrentVenue = vi.fn()
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => mockUseCurrentVenue(),
}))

// ---------------------------------------------------------------------------
// react-router-dom stub
// ---------------------------------------------------------------------------
vi.mock('react-router-dom', () => ({
  useNavigate: () => vi.fn(),
}))

// ---------------------------------------------------------------------------
// features.service mock — getVenuePlan resolved via useQuery
// ---------------------------------------------------------------------------
vi.mock('@/services/features.service', () => ({
  getVenuePlan: vi.fn(),
  getVenuePlanTierInfo: vi.fn(),
  getVenueFeatures: vi.fn(),
}))

const mockToqueCerrado = vi.fn()
vi.mock('@/services/planesLibres.service', () => ({
  // `async`: una promesa nueva. La del propio `vi.fn` ya la atiende Vitest, y una falla que nadie atrapa no se notaría.
  planesLibres: { toqueCerrado: async (...args: unknown[]) => mockToqueCerrado(...args) },
}))

// ---------------------------------------------------------------------------
// Mock @tanstack/react-query's useQuery so we control planState without HTTP
// ---------------------------------------------------------------------------
const mockUseQuery = vi.fn()
vi.mock('@tanstack/react-query', async importOriginal => {
  const actual = await importOriginal<typeof import('@tanstack/react-query')>()
  return {
    ...actual,
    useQuery: (opts: Parameters<typeof actual.useQuery>[0]) => mockUseQuery(opts),
  }
})

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
// useVenueTier now makes TWO useQuery calls — ['venuePlanTier'] (reads .tier/.exempt) and
// ['venueFeatures'] (reads .activeFeatures). Our mockUseQuery returns the SAME object for both,
// so this helper produces one object that satisfies both: the PlanState fields PLUS the plan-tier
// gating signal (tier/grandfathered/exempt) and an empty activeFeatures list (no à-la-carte grants).
function makePlanState(planTier: PlanState['planTier'], overrides: Partial<PlanState> = {}): Record<string, unknown> {
  const grandfathered = overrides.grandfathered ?? false
  const tier = planTier === 'GRATIS' || planTier === null ? 'FREE' : planTier
  return {
    hasPlan: planTier !== null,
    state: planTier ? 'active' : 'none',
    planTier,
    planName: planTier,
    interval: 'month',
    price: null,
    trialEndsAt: null,
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    suspendedAt: null,
    gracePeriodEndsAt: null,
    paymentMethod: null,
    stripeSubscriptionId: null,
    retentionOfferEligible: false,
    grandfathered,
    // Plan-tier gating signal (read by useVenueTier from the all-roles ['venuePlanTier'] query):
    tier,
    exempt: grandfathered, // grandfathered → exempt; demo venues are handled via venue.status
    // Features query (['venueFeatures']) — no à-la-carte grants by default:
    activeFeatures: [],
    ...overrides,
  }
}

function renderGate(children = <div>secret content</div>) {
  // Wrap in a real QueryClientProvider (even though useQuery is mocked, the
  // QueryClientProvider is still expected in context by other hooks)
  const queryClient = new QueryClient()
  return render(
    <QueryClientProvider client={queryClient}>
      <FeatureGate feature="CFDI">{children}</FeatureGate>
    </QueryClientProvider>,
  )
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------
describe('FeatureGate', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ofertaActual.valor = OFERTA_V1
    mockToqueCerrado.mockResolvedValue(undefined)

    // Default useAccess: non-superadmin, non-white-label OWNER
    mockCanFeature.mockReturnValue(false)
    mockCan.mockReturnValue(true) // OWNER: puede ver facturación
    mockUseAccess.mockReturnValue({
      can: mockCan,
      canFeature: mockCanFeature,
      role: 'OWNER',
      isWhiteLabelEnabled: false,
    })
    // Default venue: normal ACTIVE venue
    mockUseCurrentVenue.mockReturnValue({
      venueId: 'venue-123',
      fullBasePath: '/venues/test-venue',
      venue: { id: 'venue-123', status: 'ACTIVE' },
    })
  })

  it('normal venue on FREE tier + CFDI feature (PREMIUM required) → shows paywall', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })

    renderGate()

    expect(screen.getByText('featureGate.upgrade:Premium')).toBeInTheDocument()
    // Children still present but blurred (aria-hidden teaser)
    expect(screen.getByText('secret content')).toBeInTheDocument()
  })

  // E6a-fix F7 (QA H2): el cartel iba `absolute inset-0` encima del contenido, así que con un contenido bajo (la tarjeta de 78 px
  // de Pago al personal) el contenedor medía 78 px y `overflow-hidden` cortaba el precio y «Mejora a Pro». En jsdom no hay
  // diseño: se prueba la estructura que garantiza el alto — el cartel va EN el flujo, en la misma celda de una cuadrícula que
  // el contenido borroso, y el contenedor mide lo que el más alto de los dos.
  it('🔴 el cartel no depende del alto del contenido: va en el flujo, en la misma celda que el contenido borroso', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
    renderGate(<div>tarjeta bajita</div>)
    const boton = screen.getByText('featureGate.upgrade:Premium')
    const contenedor = screen.getByText('tarjeta bajita').parentElement!.parentElement!
    const [teaser, capaDelCartel] = Array.from(contenedor.children)
    expect(capaDelCartel).toContainElement(boton)
    expect(capaDelCartel).toContainElement(screen.getByText('featureGate.planPrice:Premium:$1,699'))
    // Ninguna capa del cartel se saca del flujo (con `absolute` el contenedor no crece por ella).
    for (let el: HTMLElement | null = boton; el && el !== contenedor; el = el.parentElement) expect(el).not.toHaveClass('absolute')
    // Las dos capas en la misma celda de una cuadrícula de una columna que no se ensancha con el contenido.
    expect(contenedor).toHaveClass('grid', 'grid-cols-[minmax(0,1fr)]', 'overflow-clip')
    // hz:15ec4b14:D23: arriba y pegado al bajar. Centrado, con un contenido largo quedaba a media página; con `overflow-hidden` no se pega.
    expect(contenedor).not.toHaveClass('overflow-hidden')
    expect(capaDelCartel).toHaveClass('items-start')
    expect(capaDelCartel.firstElementChild).toHaveClass('sticky', 'top-4')
    for (const capa of [teaser, capaDelCartel]) expect(capa).toHaveClass('col-start-1', 'row-start-1')
    expect(teaser).toHaveAttribute('aria-hidden')
  })

  // E6a-fix2 C1 (full-testing E6a, regresión de F7): el contenido borroso lleva `opacity-50`, que lo pinta en la capa de los
  // POSICIONADOS; la capa del cartel, ya en el flujo (F7), se pintaba DEBAJO: el texto borroso pasaba encima del cartel y el
  // botón se veía gris, en las ~40 pantallas con candado. La capa del cartel tiene que ser posicionada y con su propio z.
  it('🔴 la capa del cartel se pinta ENCIMA del contenido borroso (posicionada y con z), sin salirse del flujo', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
    renderGate(<div>tarjeta bajita</div>)
    const contenedor = screen.getByText('tarjeta bajita').parentElement!.parentElement!
    const [teaser, capaDelCartel] = Array.from(contenedor.children)
    expect(teaser).toHaveClass('opacity-50')
    expect(capaDelCartel).toHaveClass('relative', 'z-10')
    expect(capaDelCartel).not.toHaveClass('absolute')
    expect(teaser).not.toHaveClass('z-10')
  })

  // hz:1931f580:D1: con el ratón no se podía tocar lo borroso, pero con Tab y Enter sí. jsdom no aplica `inert`: sólo se puede leer.
  it('🔴 lo de atrás del candado queda inerte (ni Tab ni lector de pantalla); el cartel y su botón no', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
    renderGate(<button type="button">botón de atrás</button>)

    expect(screen.getByText('botón de atrás').closest('[inert]')).not.toBeNull()
    expect(screen.getByText('featureGate.upgrade:Premium').closest('[inert]')).toBeNull()
  })

  it('normal venue on PREMIUM tier + CFDI feature → renders children without paywall', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('PREMIUM'), isLoading: false })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('normal venue on ENTERPRISE tier + CFDI feature → renders children without paywall', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('ENTERPRISE'), isLoading: false })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('LIVE_DEMO venue on FREE tier + CFDI feature (PREMIUM required) → renders children without paywall', () => {
    // Demo venues get EVERYTHING open (mirrors backend venueIsExemptFromPlanGating).
    // Regression: the live-demo Reservations calendar showed "Upgrade to Pro".
    mockUseCurrentVenue.mockReturnValue({
      venueId: 'venue-demo',
      fullBasePath: '/venues/demo-venue',
      venue: { id: 'venue-demo', status: 'LIVE_DEMO' },
    })
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('grandfathered FREE-tier venue + CFDI feature (PREMIUM required) → renders children without paywall', () => {
    // Legacy venue: planState.grandfathered=true exempts it from ALL tier paywalls.
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS', { grandfathered: true }), isLoading: false })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('plan-tier signal settled with no data (endpoint error) → renders children, NO wrongful paywall (fail-open)', () => {
    // Regression (prod incident 2026-06-13): a MANAGER at Mindform (grandfathered) was blocked from
    // editing inventory with "tienes que ser premium". Root cause: the gate read grandfathered/tier
    // from GET /plan (billing:subscriptions:read — ADMIN/OWNER only), which 403s for sub-ADMIN roles,
    // so the signal was lost and it fell through to FREE → Premium paywall. The accurate fix moves
    // the signal to an all-roles endpoint (so a MANAGER reads it normally — see the grandfathered &
    // FREE-tier tests, which now hold for every role). This test guards the remaining safety net:
    // if the plan-tier request EVER settles with no data (network error), the UX gate must fail OPEN.
    mockCan.mockReturnValue(false) // un MANAGER no tiene billing:subscriptions:read
    mockUseAccess.mockReturnValue({ can: mockCan, canFeature: mockCanFeature, role: 'MANAGER', isWhiteLabelEnabled: false })
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  // hz:0a8a6dbd:D4: la pantalla ya le preguntó al SERVIDOR; lo que el panel sabe del plan (o no sabe) no lo cambia.
  it('🔴 `cerrado` manda sobre el plan: con el plan sin leer pone el cartel, y abierto no tapa nada', () => {
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false, isError: true })
    const { rerender } = render(
      <FeatureGate feature="CFDI" cerrado>
        <div>secret content</div>
      </FeatureGate>,
    )
    expect(screen.getByText('featureGate.tierTag:Premium')).toBeInTheDocument()
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
    rerender(
      <FeatureGate feature="CFDI" cerrado={false}>
        <div>secret content</div>
      </FeatureGate>,
    )
    expect(screen.queryByText(/featureGate\.tierTag/)).toBeNull()
  })

  it('superadmin → renders children regardless of plan tier', () => {
    // useQuery should be disabled (enabled: false), but we stub it to return nothing
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false })
    mockUseAccess.mockReturnValue({
      can: mockCan,
      canFeature: mockCanFeature,
      role: 'SUPERADMIN',
      isWhiteLabelEnabled: false,
    })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('white-label venue with canFeature true → renders children', () => {
    mockCanFeature.mockReturnValue(true)
    mockUseAccess.mockReturnValue({
      can: mockCan,
      canFeature: mockCanFeature,
      role: 'OWNER',
      isWhiteLabelEnabled: true,
    })
    // useQuery disabled for white-label; stub anyway
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('white-label venue with canFeature false → shows paywall', () => {
    mockCanFeature.mockReturnValue(false)
    mockUseAccess.mockReturnValue({
      can: mockCan,
      canFeature: mockCanFeature,
      role: 'OWNER',
      isWhiteLabelEnabled: true,
    })
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: false })

    renderGate()

    expect(screen.getByText('featureGate.upgrade:Premium')).toBeInTheDocument()
  })

  it('plan still loading with no cached data → renders children optimistically (no paywall flash)', () => {
    mockUseQuery.mockReturnValue({ data: undefined, isLoading: true })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('plan loading but has stale cached FREE data → shows paywall (stale data is trusted)', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: true })

    renderGate()

    expect(screen.getByText('featureGate.upgrade:Premium')).toBeInTheDocument()
  })
  // -------------------------------------------------------------------------
  // El precio en el cartel (founder, 21-sep): «que no esconda la pestaña, que
  // salga que es una funcionalidad pro/premium o que cuesta $x».
  // -------------------------------------------------------------------------
  it('con permiso de facturación → el cartel dice el precio del plan Y el de la función suelta', () => {
    mockUseQuery.mockReturnValue({
      data: { ...makePlanState('GRATIS'), availableFeatures: [{ code: 'CFDI', monthlyPrice: 89, stripePriceId: 'price_cfdi' }] },
      isLoading: false,
    })

    renderGate()

    expect(screen.getByText('featureGate.planPrice:Premium:$1,699')).toBeInTheDocument()
    expect(screen.getByText('featureGate.alonePrice:$76.72')).toBeInTheDocument()
    expect(screen.getByText('featureGate.upgrade:Premium')).toBeInTheDocument()
  })

  it('un precio sin IVA que termina en cero se ve con dos decimales ($79 → $68.10)', () => {
    mockUseQuery.mockReturnValue({
      data: { ...makePlanState('GRATIS'), availableFeatures: [{ code: 'CFDI', monthlyPrice: 79, stripePriceId: 'price_cfdi' }] },
      isLoading: false,
    })
    renderGate()
    expect(screen.getByText('featureGate.alonePrice:$68.10')).toBeInTheDocument()
  })

  it('🔴 una oferta de 149 que no es de lista se anuncia con IVA incluido, tal cual', () => {
    mockUseQuery.mockReturnValue({
      data: {
        ...makePlanState('GRATIS'),
        availableFeatures: [{ code: 'CFDI', monthlyPrice: 0, stripePriceId: null }],
        entries: [
          {
            featureCode: 'CFDI',
            offer: { kind: 'FEATURES', includedFeatureCodes: ['CFDI'], price: 149, listPrice: 199, renewal: 'SAME_PRICE' },
          },
        ],
      },
      isLoading: false,
    })
    renderGate()
    expect(screen.getByText('featureGate.alonePriceIvaIncluido:$149.00')).toBeInTheDocument()
  })

  it('SIN permiso de facturación → sigue viéndose el cartel, pero sin precios ni botón', () => {
    mockCan.mockReturnValue(false)
    mockUseQuery.mockReturnValue({
      data: { ...makePlanState('GRATIS'), availableFeatures: [{ code: 'CFDI', monthlyPrice: 89, stripePriceId: 'price_cfdi' }] },
      isLoading: false,
    })

    renderGate()

    // La pantalla NUNCA se esconde: se sigue explicando de qué plan es.
    expect(screen.getByText('featureGate.tierTag:Premium')).toBeInTheDocument()
    expect(screen.getByText('featureGate.askOwner')).toBeInTheDocument()
    // Pero ni el precio (dato de facturación) ni un botón que lo mandaría a un 403.
    expect(screen.queryByText(/featureGate\.planPrice/)).not.toBeInTheDocument()
    expect(screen.queryByText(/featureGate\.alonePrice/)).not.toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
  })

  it('respuesta sin availableFeatures → no truena; sólo el precio del plan', () => {
    mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })

    renderGate()

    expect(screen.getByText('featureGate.planPrice:Premium:$1,699')).toBeInTheDocument()
    expect(screen.queryByText(/featureGate\.alonePrice/)).not.toBeInTheDocument()
  })
  // -------------------------------------------------------------------------
  // Auditoría de Codex del 21-sep sobre el cartel
  // -------------------------------------------------------------------------
  it('🔴 una función SIN precio de Stripe no se anuncia como «contrátala sola por $0»', async () => {
    // El seed de CFDI crea `monthlyPrice: 0` sin `stripePriceId`: no se puede contratar suelta.
    mockUseQuery.mockReturnValue({
      data: { ...makePlanState('GRATIS'), availableFeatures: [{ code: 'CFDI', monthlyPrice: 0, stripePriceId: null }] },
      isLoading: false,
    })

    renderGate()

    expect(screen.queryByText(/featureGate\.alonePrice/)).not.toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Venta suelta CERRADA (founder, 21-sep, opción A): se ve el precio, se contrata escribiéndonos
  // -------------------------------------------------------------------------
  it('🔴 junto al precio suelto, quien puede contratar ve «escríbenos» (la compra suelta es por soporte)', () => {
    mockUseQuery.mockReturnValue({
      data: { ...makePlanState('GRATIS'), availableFeatures: [{ code: 'CFDI', monthlyPrice: 89, stripePriceId: 'price_cfdi' }] },
      isLoading: false,
    })

    renderGate()

    const enlace = screen.getByRole('link', { name: 'featureGate.aloneContact' })
    expect(enlace.getAttribute('href')).toMatch(/^mailto:hola@avoqado\.io/)
  })

  it('quien sólo puede LEER facturación ve el precio suelto pero NO el «escríbenos»', () => {
    mockCan.mockImplementation((permiso: string) => permiso === 'billing:subscriptions:read')
    mockUseQuery.mockReturnValue({
      data: { ...makePlanState('GRATIS'), availableFeatures: [{ code: 'CFDI', monthlyPrice: 89, stripePriceId: 'price_cfdi' }] },
      isLoading: false,
    })

    renderGate()

    expect(screen.getByText('featureGate.alonePrice:$76.72')).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'featureGate.aloneContact' })).not.toBeInTheDocument()
  })

  it('🔴 quien sólo puede LEER facturación ve los precios pero NO el botón de contratar', async () => {
    // El backend le negaría la compra: mostrarle el botón es prometerle algo que no puede hacer.
    mockCan.mockImplementation((permiso: string) => permiso === 'billing:subscriptions:read')
    mockUseQuery.mockReturnValue({
      data: { ...makePlanState('GRATIS'), availableFeatures: [{ code: 'CFDI', monthlyPrice: 89, stripePriceId: 'price_cfdi' }] },
      isLoading: false,
    })

    renderGate()

    expect(screen.getByText('featureGate.planPrice:Premium:$1,699')).toBeInTheDocument()
    expect(screen.queryByText('featureGate.upgrade:Premium')).not.toBeInTheDocument()
    expect(screen.getByText('featureGate.askOwner')).toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Hallazgo #10 (Codex, 21-sep): el empleado veía «contrátala» sobre algo ya pagado
  // -------------------------------------------------------------------------
  it('🔴 un MANAGER sin permiso de facturación NO ve paywall sobre una función que el negocio pagó suelta', () => {
    // Sus compras sueltas sólo viajaban en /features (billing:subscriptions:read ⇒ 403 para él) y el
    // candado caía al tier FREE. Ahora llegan en /plan-tier, que lee todo rol.
    mockCan.mockReturnValue(false)
    mockUseAccess.mockReturnValue({ can: mockCan, canFeature: mockCanFeature, role: 'MANAGER', isWhiteLabelEnabled: false })
    mockUseQuery.mockReturnValue({ data: { ...makePlanState('GRATIS'), grantedFeatureCodes: ['CFDI'] }, isLoading: false })

    renderGate()

    expect(screen.getByText('secret content')).toBeInTheDocument()
    expect(screen.queryByText(/featureGate\.tierTag/)).not.toBeInTheDocument()
  })

  it('con los códigos en /plan-tier, el candado ya NO pide /features (a un empleado le daba 403 en cada pantalla)', () => {
    mockCan.mockReturnValue(false)
    mockUseQuery.mockReturnValue({ data: { ...makePlanState('GRATIS'), grantedFeatureCodes: [] }, isLoading: false })

    renderGate()

    const llamadasAFeatures = mockUseQuery.mock.calls.filter(
      ([opts]) => opts?.queryKey?.[0] === 'venueFeatures' && opts.queryKey[2] !== 'planTier',
    )
    expect(llamadasAFeatures.length).toBeGreaterThan(0)
    expect(llamadasAFeatures.every(([opts]) => opts.enabled === false)).toBe(true)
  })

  // B4 (planes editables): el nombre y el precio del plan salen de la oferta del SERVIDOR, nunca de un número guardado.
  describe('oferta vigente', () => {
    const renderPro = () => {
      mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
      return render(
        <QueryClientProvider client={new QueryClient()}>
          <FeatureGate feature="CFDI" requiredTier="PRO">
            <div>secret content</div>
          </FeatureGate>
        </QueryClientProvider>,
      )
    }

    it('v2 «Plus»: el cartel dice Plus y $799/mes + IVA', () => {
      ofertaActual.valor = OFERTA_V2_PLUS
      renderPro()
      expect(screen.getByText('featureGate.tierTag:Plus')).toBeInTheDocument()
      expect(screen.getByText('featureGate.planPrice:Plus:$799')).toBeInTheDocument()
      expect(screen.getByText('featureGate.upgrade:Plus')).toBeInTheDocument()
    })

    it.each([
      ['cargando', OFERTA_CARGANDO],
      ['sinDato', OFERTA_SIN_DATO],
    ])('con %s no hay línea de precio del plan (ni $999)', (_n, oferta) => {
      ofertaActual.valor = oferta
      renderPro()
      expect(screen.queryByText(/featureGate\.planPrice/)).not.toBeInTheDocument()
      expect(document.body.textContent).not.toMatch(/999/)
      expect(screen.getByText('featureGate.tierTag:Pro')).toBeInTheDocument()
    })

    it('M6: el precio del plan con centavos enseña «$799.50»; el redondo sigue «$999» (v1)', () => {
      ofertaActual.valor = OFERTA_V2_CON_CENTAVOS
      const { unmount } = renderPro()
      expect(screen.getByText('featureGate.planPrice:Plus:$799.50')).toBeInTheDocument()
      unmount()
      ofertaActual.valor = OFERTA_V1
      renderPro()
      expect(screen.getByText('featureGate.planPrice:Pro:$999')).toBeInTheDocument()
    })

    it('M3: fuera de venta y sin permiso de contratar, queda «pídesela al dueño» (no se deja sin guía)', () => {
      ofertaActual.valor = OFERTA_V3_PREMIUM_FUERA
      mockCan.mockImplementation((permiso: string) => permiso.endsWith(':read'))
      mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
      renderGate()
      expect(screen.getByText('featureGate.includedIn:Premium')).toBeInTheDocument()
      expect(screen.getByText('featureGate.askOwner')).toBeInTheDocument()
      expect(screen.queryByText(/featureGate\.upgrade/)).not.toBeInTheDocument()
    })

    it('v3: con Premium fuera de venta, ni precio ni «Mejora a Premium»; dice «Incluida en Premium» (r2 #8)', () => {
      ofertaActual.valor = OFERTA_V3_PREMIUM_FUERA
      mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
      renderGate()
      expect(screen.queryByText(/featureGate\.planPrice/)).not.toBeInTheDocument()
      expect(screen.queryByText(/featureGate\.upgrade/)).not.toBeInTheDocument()
      expect(screen.getByText('featureGate.includedIn:Premium')).toBeInTheDocument()
    })

    it('🔴 hz:83dff21c:D1: con el plan fuera de venta, la frase no invita a «mejorar»: dice «escríbenos para activarla»', () => {
      ofertaActual.valor = OFERTA_V3_PREMIUM_FUERA
      mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
      renderGate()
      expect(screen.getByText('featureGate.bodyNotOnSale:Premium')).toBeInTheDocument()
      expect(screen.queryByText('featureGate.body:Premium')).not.toBeInTheDocument()
    })

    it('con el plan a la venta, la frase de siempre («Mejora para empezar a usarla»)', () => {
      ofertaActual.valor = OFERTA_V2_PLUS
      renderPro()
      expect(screen.getByText('featureGate.body:Plus')).toBeInTheDocument()
      expect(screen.queryByText(/featureGate\.bodyNotOnSale/)).not.toBeInTheDocument()
    })

    it('fuera de venta y sin permiso de contratar, no se le dice «escríbenos» (se le dice «pídesela al dueño»)', () => {
      ofertaActual.valor = OFERTA_V3_PREMIUM_FUERA
      mockCan.mockImplementation((permiso: string) => permiso.endsWith(':read'))
      mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
      renderGate()
      expect(screen.queryByText(/featureGate\.bodyNotOnSale/)).not.toBeInTheDocument()
      expect(screen.getByText('featureGate.askOwner')).toBeInTheDocument()
    })
  })

  describe('con las listas de funciones del servidor', () => {
    const gate = (feature: string) =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <FeatureGate feature={feature}>
            <div>secret content</div>
          </FeatureGate>
        </QueryClientProvider>,
      )

    it('Promociones, quitada de Pro, pide Premium', () => {
      ofertaActual.valor = OFERTA_CON_LISTAS
      mockUseQuery.mockReturnValue({ data: makePlanState('PRO'), isLoading: false })
      gate('PROMOTIONS')
      expect(screen.getByText('featureGate.upgrade:Premium')).toBeInTheDocument()
    })

    it('Reservas, ya en Gratis, se abre sin plan', () => {
      ofertaActual.valor = OFERTA_CON_LISTAS
      mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
      gate('RESERVATIONS')
      expect(screen.queryByText(/featureGate\./)).not.toBeInTheDocument()
    })

    it('una función que ya no trae ningún plan dice «ya no se incluye en los planes: escríbenos», nunca «Mejora a Pro»', () => {
      ofertaActual.valor = OFERTA_CON_LISTAS
      mockUseQuery.mockReturnValue({ data: makePlanState('PREMIUM'), isLoading: false })
      gate('VARIABLE_WEIGHT_BARCODE')
      expect(screen.getByText('featureGate.notInPlans')).toBeInTheDocument()
      expect(screen.queryByText(/featureGate\.upgrade/)).not.toBeInTheDocument()
      expect(screen.queryByText(/featureGate\.planPrice/)).not.toBeInTheDocument()
    })

    it('si el plan que la abre es Gratis y aun así no hay acceso, no ofrece «Mejora a Gratis»: escríbenos', () => {
      ofertaActual.valor = OFERTA_CON_LISTAS
      // v1: el acceso es la foto exacta del SERVIDOR; RESERVATIONS todavía no viene en ella.
      mockUseQuery.mockReturnValue({
        data: makePlanState('GRATIS', { accessSchemaVersion: 1, grantedFeatureCodes: [] } as never),
        isLoading: false,
      })
      gate('RESERVATIONS')
      expect(screen.queryByText(/featureGate\.upgrade/)).not.toBeInTheDocument()
      expect(screen.queryByText(/featureGate\.planPrice/)).not.toBeInTheDocument()
      expect(screen.getByText('featureGate.bodyNotOnSale:Gratis')).toBeInTheDocument()
    })

    it('sin listas, la misma función decide como hoy (Pro por default)', () => {
      ofertaActual.valor = OFERTA_V1
      mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })
      gate('VARIABLE_WEIGHT_BARCODE')
      expect(screen.getByText('featureGate.upgrade:Pro')).toBeInTheDocument()
    })
  })

  // Planes libres (B2-D1): /plan-tier dice qué plan trae la función (Básico); su nombre y su precio salen de `oferta.planes`.
  describe('planes libres', () => {
    const escalera = [
      { id: 'FREE', nombre: 'Gratis', rango: 0 },
      { id: 'BASICO_2', nombre: 'Básico', rango: 1 },
    ]
    const conPlanNuevo = (planFeaturePlans: Record<string, string>) =>
      mockUseQuery.mockReturnValue({
        data: {
          ...makePlanState('GRATIS'),
          grantedFeatureCodes: [],
          planId: 'FREE',
          planName: 'Gratis',
          planLadder: escalera,
          planFeaturePlans,
        },
        isLoading: false,
      })
    const basico = {
      id: 'BASICO_2',
      displayName: 'Básico',
      rango: 1,
      features: ['CFDI'],
      usuarios: 3,
      monthly: { netCents: 49950, grossCents: 57942 },
      annual: { netCents: 499000, grossCents: 578840 },
      requiresCard: true,
      trialDays: null,
    }
    const gratis = {
      ...basico,
      id: 'FREE',
      displayName: 'Gratis',
      rango: 0,
      features: [],
      monthly: null,
      annual: null,
      requiresCard: false,
    }

    it('el cartel nombra Básico con su precio de la oferta pública', () => {
      conPlanNuevo({ CFDI: 'BASICO_2' })
      ofertaActual.valor = { ...OFERTA_V2_PLUS, planes: [gratis, basico] } as never
      renderGate()
      expect(screen.getByText('featureGate.tierTag:Básico')).toBeInTheDocument()
      expect(screen.getByText(/^featureGate\.planPrice:Básico:\$499\.5/)).toBeInTheDocument()
      expect(screen.getByText('featureGate.upgrade:Básico')).toBeInTheDocument()
    })

    it('🔴 Codex D1 código r1 #3: renombrado en la oferta y /plan-tier todavía viejo: nombre y precio de la MISMA lista', () => {
      conPlanNuevo({ CFDI: 'BASICO_2' })
      ofertaActual.valor = { ...OFERTA_V2_PLUS, planes: [gratis, { ...basico, displayName: 'Esencial' }] } as never
      renderGate()
      expect(screen.getByText(/^featureGate\.planPrice:Esencial:\$499\.5/)).toBeInTheDocument()
      expect(screen.getByText('featureGate.upgrade:Esencial')).toBeInTheDocument()
      expect(screen.queryByText(/Básico/)).not.toBeInTheDocument()
    })

    it('con una lista válida que ya no lo trae (oculto o retirado): fuera de venta, sin precio ni botón', () => {
      conPlanNuevo({ CFDI: 'BASICO_2' })
      ofertaActual.valor = { ...OFERTA_V2_PLUS, planes: [gratis] } as never
      renderGate()
      expect(screen.getByText('featureGate.includedIn:Básico')).toBeInTheDocument()
      expect(screen.queryByText(/planPrice/)).not.toBeInTheDocument()
      expect(screen.queryByText('featureGate.upgrade:Básico')).not.toBeInTheDocument()
    })

    it.each([
      ['cargando', OFERTA_CARGANDO],
      ['sin dato', OFERTA_SIN_DATO],
      ['sin la lista (SERVIDOR anterior)', OFERTA_V2_PLUS],
    ])('con la oferta %s: el nombre sí, pero ni precio ni «fuera de venta»', (_n, oferta) => {
      conPlanNuevo({ CFDI: 'BASICO_2' })
      ofertaActual.valor = oferta
      renderGate()
      expect(screen.getByText('featureGate.tierTag:Básico')).toBeInTheDocument()
      expect(screen.queryByText(/planPrice/)).not.toBeInTheDocument()
      expect(screen.queryByText(/includedIn/)).not.toBeInTheDocument()
    })

    it("'NONE': ningún plan la trae, aunque el catálogo de hoy diga Premium", () => {
      conPlanNuevo({ CFDI: 'NONE' })
      renderGate()
      expect(screen.getByText('secret content')).toBeInTheDocument()
      expect(screen.queryByText(/featureGate\.upgrade/)).not.toBeInTheDocument()
      expect(screen.getByText('featureGate.notInPlans')).toBeInTheDocument()
    })

    // D5 (hz:e5b93316:D6): con 3 toques en 30 días, el SERVIDOR sugiere «Sube a <plan>». Ninguna pantalla los mandaba.
    describe('el toque a una función cerrada', () => {
      const cerrada = (sinToque?: boolean) => (
        <QueryClientProvider client={new QueryClient()}>
          <FeatureGate feature="CFDI" sinToque={sinToque}>
            <div>secret content</div>
          </FeatureGate>
        </QueryClientProvider>
      )

      it('🔴 al salir el cartel se manda una vez; volver a pintarlo no lo repite', () => {
        conPlanNuevo({ CFDI: 'BASICO_2' })
        const { rerender } = render(cerrada())
        rerender(cerrada())
        expect(screen.getByText('featureGate.tierTag:Básico')).toBeInTheDocument()
        expect(mockToqueCerrado.mock.calls).toEqual([['venue-123', 'CFDI']])
      })

      it('🔴 si falla, nadie lo nota: el cartel sigue igual y no queda un error suelto', async () => {
        conPlanNuevo({ CFDI: 'BASICO_2' })
        mockToqueCerrado.mockRejectedValue(new Error('500'))
        render(cerrada())
        await act(async () => {})
        expect(mockToqueCerrado).toHaveBeenCalledTimes(1)
        expect(screen.getByText('featureGate.upgrade:Básico')).toBeInTheDocument()
      })

      it('🔴 un cartel de paso (`sinToque`) sale igual, con su botón, pero no cuenta como «quiso usarla»', () => {
        conPlanNuevo({ CFDI: 'BASICO_2' })
        render(cerrada(true))
        expect(screen.getByText('featureGate.upgrade:Básico')).toBeInTheDocument()
        expect(mockToqueCerrado).not.toHaveBeenCalled()
      })

      // En estas pantallas el candado es un pedazo: quien las abrió iba a otra cosa. Sin `sinToque`, tres visitas al Resumen de ventas
      // sugerían «Sube a …» sin que nadie hubiera querido usar la función.
      it.each([
        ['Resumen de ventas', 'Reports/SalesSummary.tsx', 'feature="ADVANCED_REPORTS"'],
        ['la lista de órdenes de compra', 'Inventory/PurchaseOrders/PurchaseOrdersPage.tsx', 'feature="CFDI"'],
        ['el detalle de una orden de compra', 'Inventory/PurchaseOrders/components/InvoiceSection.tsx', 'feature="CFDI"'],
        ['Google', 'Settings/GoogleIntegration.tsx', 'feature="GOOGLE_REVIEW_REDIRECT"'],
      ])('🔴 en %s el candado va con `sinToque`', (_pantalla, archivo, funcion) => {
        const codigo = readFileSync(resolve(__dirname, '../../../pages', archivo), 'utf8')
        const candados = [...codigo.matchAll(/<FeatureGate\b[^>]*>/g)].map(([candado]) => candado).filter(c => c.includes(funcion))
        expect(candados).toHaveLength(1)
        expect(candados[0]).toMatch(/\ssinToque[\s>]/)
      })

      it.each([
        ['ningún plan la trae', () => conPlanNuevo({ CFDI: 'NONE' })],
        ['la trae Gratis (no hay a qué subir)', () => conPlanNuevo({ CFDI: 'FREE' })],
        ['el SERVIDOR no manda su escalera', () => mockUseQuery.mockReturnValue({ data: makePlanState('GRATIS'), isLoading: false })],
        [
          'quien la abrió no puede ver precios',
          () => {
            conPlanNuevo({ CFDI: 'BASICO_2' })
            mockCan.mockReturnValue(false)
          },
        ],
        [
          'el negocio sí la tiene',
          () =>
            mockUseQuery.mockReturnValue({
              data: {
                ...makePlanState('GRATIS'),
                grantedFeatureCodes: ['CFDI'],
                planLadder: escalera,
                planFeaturePlans: { CFDI: 'BASICO_2' },
              },
              isLoading: false,
            }),
        ],
      ])('no se manda si %s', (_n, preparar) => {
        preparar()
        render(cerrada())
        expect(screen.getByText('secret content')).toBeInTheDocument()
        expect(mockToqueCerrado).not.toHaveBeenCalled()
      })
    })
  })
})
