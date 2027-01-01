// Planes libres D3a: «Tu plan» que se ve, sin mover dinero (plan B2-B4, «D3a»; Codex d3 plan r1 #6–#10, r2 H5–H7, r3 H5 y H7).
import { cleanup, act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Subscriptions from '../Subscriptions'
import {
  createPlanCheckoutSession,
  downgradeVenueToFree,
  getBillingPortalUrl,
  getDowngradePreview,
  getVenuePlan,
  getVenuePlanTierInfo,
  reactivateVenuePlan,
} from '@/services/features.service'
import { hybridBilling } from '@/services/hybridBilling.service'
import { OFERTA_V1, OFERTA_V2_PLUS, ofertaActual } from '@/hooks/__tests__/planOfferFixtures'
import type { OfertaDePlanes } from '@/hooks/usePlanOffer'

vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(() => f.ofertaActual.valor)
})
const access = { manage: true, cards: true, role: 'OWNER' }
const toastSpy = vi.hoisted(() => vi.fn())
vi.mock('react-i18next', async () => {
  const { default: es } = await import('@/locales/es/billing.json')
  const lookup = (key: string) => key.split('.').reduce((node: any, part) => node?.[part], es)
  return {
    useTranslation: () => ({
      i18n: { language: 'es' },
      t: (key: string, params: Record<string, unknown> = {}) => {
        const plural = params.count != null ? lookup(`${key}_${params.count === 1 ? 'one' : 'other'}`) : undefined
        const value = plural ?? lookup(key) ?? params.defaultValue ?? key
        return String(value).replace(/\{\{(\w+)\}\}/g, (_, name) => String(params[name]))
      },
    }),
  }
})
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ staffInfo: { role: access.role } }) }))
vi.mock('@/context/SocketContext', () => ({ useSocket: () => ({ socket: null }) }))
vi.mock('@/hooks/use-current-venue', () => ({
  useCurrentVenue: () => ({ venueId: 'venue', venue: { timezone: 'America/Mexico_City', name: 'Un negocio' } }),
}))
vi.mock('@/hooks/use-access', () => ({
  useAccess: () => ({
    role: access.role,
    can: (permission: string) =>
      permission === 'billing:subscriptions:manage' ? access.manage : permission === 'billing:payment-methods:manage' ? access.cards : true,
  }),
}))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: toastSpy }) }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (value: string) => value.slice(0, 10) }) }))
vi.mock('@/lib/hybridIntent', () => ({
  saveHybridAttempt: vi.fn(),
  readHybridAttempt: () => null,
  readTarjetaPendiente: () => null,
  clearTarjetaPendiente: vi.fn(),
  readPagoAhora: () => null,
  clearHybridAttempt: vi.fn(),
}))
vi.mock('@/services/features.service', () => ({
  getVenuePlan: vi.fn(),
  getVenuePlanTierInfo: vi.fn(),
  createPlanCheckoutSession: vi.fn(),
  downgradeVenueToFree: vi.fn(),
  getDowngradePreview: vi.fn(),
  reactivateVenuePlan: vi.fn(),
  getBillingPortalUrl: vi.fn(),
  applyRetentionOffer: vi.fn(),
}))
vi.mock('@/services/hybridBilling.service', () => ({
  hybridBilling: {
    featureGrid: vi.fn(),
    replacements: vi.fn(),
    quote: vi.fn(),
    cancelContract: vi.fn(),
    current: vi.fn(),
    resume: vi.fn(),
    purchase: vi.fn(),
  },
}))
vi.mock('@/components/billing/HybridBillingPanel', () => ({
  HybridBillingPanel: ({
    soloFunciones,
    checkoutOpen,
    onCheckoutOpenChange,
    pasarAGratis,
    conservando,
  }: {
    soloFunciones?: boolean
    checkoutOpen?: boolean
    onCheckoutOpenChange?: (open: boolean) => void
    pasarAGratis?: { plan: string; gratis: string } | null
    conservando?: boolean
  }) => (
    <>
      <p>{soloFunciones ? 'panel de funciones sueltas' : 'panel de compras de hoy'}</p>
      {checkoutOpen && <p>compra abierta</p>}
      {pasarAGratis && <p>{`de ${pasarAGratis.plan} a ${pasarAGratis.gratis}${conservando ? ', conservando' : ''}`}</p>}
      <button onClick={() => onCheckoutOpenChange?.(false)}>cerrar compra</button>
      <button onClick={() => onCheckoutOpenChange?.(true)}>abrir la de siempre</button>
    </>
  ),
}))
vi.mock('../components/SuperadminBillingSection', () => ({ SuperadminBillingSection: () => null }))
vi.mock('@/components/AddPaymentMethodDialog', () => ({ AddPaymentMethodDialog: () => null }))
vi.mock('@/api', () => ({ default: { post: vi.fn(), get: vi.fn() } }))
vi.mock('@/components/billing/PlanUpgradeDialog', () => ({ PlanUpgradeDialog: () => null }))

const NO_ORIGIN = {
  kind: 'NONE',
  tier: null,
  price: null,
  interval: null,
  currentPeriodEnd: null,
  cancelAt: null,
  contractId: null,
  contractRevision: null,
  subscriptionId: null,
  paymentIssue: null,
}
const plan = (origin: object, extra: object = {}) => ({
  hasPlan: false,
  state: 'none',
  planTier: null,
  planName: null,
  interval: null,
  price: null,
  trialEndsAt: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  suspendedAt: null,
  gracePeriodEndsAt: null,
  paymentMethod: null,
  stripeSubscriptionId: null,
  retentionOfferEligible: false,
  grandfathered: false,
  origin: { ...NO_ORIGIN, ...origin },
  ...extra,
})
const planDeLaOferta = (name: string, price: number, codes: string[], extra: object = {}) => ({
  publicationId: `pub_${name}`,
  campaignId: `camp_${name}`,
  name,
  kind: 'PLAN',
  planTier: null,
  price,
  renewal: 'SAME_PRICE',
  renewalPrice: null,
  promotionCycles: null,
  includedFeatureCodes: codes,
  ...extra,
})
const entry = (code: string, nombre: string) => ({
  id: code,
  featureCode: code,
  names: { es: nombre, en: code, fr: code },
  description: '',
  category: 'sell',
  minimumTier: 'PRO',
  offering: 'CONFIGURABLE',
  access: { source: 'NONE', contractId: null, paidThrough: null, cancelAt: null },
  offer: null,
})
const ESCALERA = [
  { id: 'gratis', nombre: 'Gratis', rango: 0 },
  { id: 'basico', nombre: 'Básico', rango: 1 },
  { id: 'viejo', nombre: 'Clásico 2025', rango: 2 },
  { id: 'pro', nombre: 'Pro', rango: 3 },
]
const GRID_LIBRES = {
  catalogVersion: 'v',
  purchasesEnabled: true,
  plans: { PRO: null, PREMIUM: null },
  entries: [entry('RESERVATIONS', 'Reservas'), entry('LOYALTY_PROGRAM', 'Lealtad'), entry('CFDI', 'Facturación')],
  planesDeLaOferta: {
    basico: planDeLaOferta('Básico', 599, ['RESERVATIONS', 'CFDI'], {
      usuarios: 5,
      suVersion: { ofertaNumero: 2, publicationId: 'pub_b2', price: 499, includedFeatureCodes: ['LOYALTY_PROGRAM', 'CFDI'], usuarios: 3 },
    }),
    'basico:YEARLY': planDeLaOferta('Básico', 5990, ['RESERVATIONS', 'CFDI'], { usuarios: 5 }),
    viejo: planDeLaOferta('Clásico 2025', 899, ['CFDI'], { usuarios: null, fueraDeVenta: true, listPrice: 899 }),
    pro: planDeLaOferta('Pro', 999, ['RESERVATIONS', 'LOYALTY_PROGRAM', 'CFDI'], { usuarios: null }),
  },
}
const OFERTA_LIBRES = {
  ...OFERTA_V2_PLUS,
  planes: [
    {
      id: 'gratis',
      displayName: 'Gratis',
      rango: 0,
      features: ['RESERVATIONS'],
      usuarios: 2,
      monthly: null,
      annual: null,
      requiresCard: false,
      trialDays: null,
    },
  ],
  featureNames: { RESERVATIONS: { es: 'Reservas' } },
} as OfertaDePlanes
const LIBRES = {
  modoDelPlan: 'LIBRES',
  botones: ['YA_TE_PAGUE', 'HABLAR'],
  planId: 'basico',
  planName: 'Básico',
  pagadoHasta: '2027-01-05T00:00:00.000Z',
  planLocal: { tipo: 'PRUEBA', planId: 'basico', planName: 'Básico', hasta: '2027-01-05T00:00:00.000Z' },
  obligacion: {
    tipo: 'APUNTE',
    id: 'ap_1',
    revision: 1,
    planId: 'pro',
    planName: 'Pro',
    intervalo: 'MONTHLY',
    importeCents: 115884,
    estado: 'AL_DIA',
    seCobraEl: '2027-01-05T00:00:00.000Z',
    hasta: '2027-02-05T00:00:00.000Z',
  },
  mensajeDelCobro: 'Tu tarjeta ••4242 se cobrará al terminar tu plan, el 5 ene 2027',
  cobroFallido: null,
}

const CLASSIC_PRO = {
  kind: 'CLASSIC',
  tier: 'PRO',
  price: { base: 999, gross: 1158.84, currency: 'MXN' },
  interval: 'month',
  currentPeriodEnd: '2026-10-27T00:00:00.000Z',
  subscriptionId: 'sub_classic',
}
const PREVIEW = {
  required: true,
  cap: 2,
  currentActive: 3,
  keepMax: 2,
  staff: [
    { staffVenueId: 'sv-owner', staffId: 's1', name: 'Olivia', email: 'o@x.com', role: 'OWNER', isOwner: true, lastActiveAt: null },
    { staffVenueId: 'sv-ana', staffId: 's2', name: 'Ana', email: 'a@x.com', role: 'MANAGER', isOwner: false, lastActiveAt: null },
    { staffVenueId: 'sv-beto', staffId: 's3', name: 'Beto', email: 'b@x.com', role: 'WAITER', isOwner: false, lastActiveAt: null },
  ],
}

let client: QueryClient
const renderPage = (antes?: (client: QueryClient) => void, url = '/') => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } })
  antes?.(client)
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Subscriptions />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
const columna = (id: string) => document.getElementById(`tu-plan-${id}`) as HTMLElement
/** El precio de una tarjeta, como se lee de arriba a abajo: número y periodo, IVA y usuarios (y antes, «Tu versión» o «Hoy»). */
const precioEn = (tarjeta: Element) => [...tarjeta.querySelectorAll(':scope > div:first-child > p')].map(p => p.textContent).join(' · ')
const precioDe = (id: string) => precioEn(within(columna(id)).getByTestId('tu-plan-version'))
const aviso = 'No pudimos cargar tus planes.'

beforeEach(() => {
  ofertaActual.valor = OFERTA_LIBRES
  access.manage = true
  access.cards = true
  access.role = 'OWNER'
  toastSpy.mockClear()
  vi.mocked(getVenuePlan)
    .mockReset()
    .mockResolvedValue(plan({}, LIBRES) as never)
  vi.mocked(getVenuePlanTierInfo)
    .mockReset()
    .mockResolvedValue({ tier: 'FREE', exempt: false, planLadder: ESCALERA } as never)
  vi.mocked(hybridBilling.featureGrid)
    .mockReset()
    .mockResolvedValue(GRID_LIBRES as never)
  vi.mocked(hybridBilling.replacements).mockResolvedValue({ standaloneFeatureCodes: [], items: [] } as never)
  vi.mocked(hybridBilling.current).mockReset()
  vi.mocked(getBillingPortalUrl).mockReset()
  vi.mocked(getDowngradePreview).mockReset()
  vi.mocked(downgradeVenueToFree).mockReset()
  vi.mocked(reactivateVenuePlan).mockReset()
  vi.mocked(hybridBilling.cancelContract).mockReset()
  vi.mocked(hybridBilling.quote).mockReset()
})

describe('«Tu plan» con planes libres (LIBRES)', () => {
  it('encabezado: el plan por su nombre, su acceso de hoy y su suscripción en dos renglones, y el mensaje del cobro tal cual', async () => {
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Tu plan: Básico' })).toBeInTheDocument()
    // Su fin guardado es el primer instante SIN acceso (el 5 a las 0:00): se dice el último día con él, como en el SUPERADMIN.
    expect(screen.getByText('Tu acceso actual: Básico de prueba hasta el 2027-01-04')).toBeInTheDocument()
    expect(screen.getByText(/^Tu suscripción: Pro, se cobra el 2027-01-05 · \$1,158\.84$/)).toBeInTheDocument()
    expect(screen.getByText(LIBRES.mensajeDelCobro)).toBeInTheDocument()
    // Ni la fila clásica ni la compra de plan del panel.
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.getByText('panel de funciones sueltas')).toBeInTheDocument()
  })

  it('la tabla: columnas en el orden de la escalera; Gratis de la oferta pública con sus funciones y su tope', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    const titulos = within(document.querySelector('[data-tour="tu-plan-tabla"]') as HTMLElement)
      .getAllByRole('heading', { level: 3 })
      .map(h => h.textContent)
    expect(titulos).toEqual(['Gratis', 'Básico', 'Clásico 2025', 'Pro'])
    const gratis = columna('gratis')
    expect(precioEn(within(gratis).getByTestId('tu-plan-gratis'))).toBe('$0 · Para siempre · 2 usuarios')
    // Lo que traen todos los planes (no está en el editor), y lo que además traiga el suyo.
    expect(within(gratis).getByText('Menú y órdenes')).toBeInTheDocument()
    expect(within(gratis).getByText('Reservas')).toBeInTheDocument()
    // Gratis no es una compra, y con la renovación vigente no anuncia ninguna bajada (Codex d3a r1 H6).
    expect(within(gratis).queryByText(/Pasas a Gratis/)).toBeNull()
    expect(within(gratis).queryByRole('button')).toBeNull()
    expect(within(gratis).queryByRole('link')).toBeNull()
  })

  it('«Pasar a Gratis y conservar funciones» abre la compra para eso, con el nombre de su plan de antes; la de siempre, no', async () => {
    const pasarAGratis = {
      como: 'CAMBIAR',
      motivo: null,
      planName: null,
      subscriptionId: 'sub_classic',
      seRenueva: true,
      termina: '2026-10-27T00:00:00.000Z',
      eligeHasta: null,
    }
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(CLASSIC_PRO, { ...LIBRES, planId: 'pro', planName: 'Pro', planLocal: null, obligacion: null, pasarAGratis }) as never,
    )
    renderPage()
    const boton = await screen.findByRole('button', { name: 'Pasar a Gratis y conservar funciones' })
    expect(columna('gratis')).toContainElement(boton)
    expect(screen.getByText('de Plus a Gratis')).toBeInTheDocument()
    await userEvent.click(boton)
    expect(screen.getByText('compra abierta')).toBeInTheDocument()
    expect(screen.getByText('de Plus a Gratis, conservando')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'cerrar compra' }))
    await userEvent.click(screen.getByRole('button', { name: 'abrir la de siempre' }))
    expect(screen.getByText('compra abierta')).toBeInTheDocument()
    expect(screen.getByText('de Plus a Gratis')).toBeInTheDocument()
  })

  // Quien entró con la liga de un plan oculto ve cinco: Premium caía a otra fila y su «Elegir» quedaba dos pantallas abajo.
  // La rejilla mide SU caja y no la pantalla: en Ajustes hay dos menús a la izquierda.
  it('con cinco planes, los cinco en una fila donde caben; con cuatro, los cuatro', async () => {
    const tabla = () => columna('pro').parentElement as HTMLElement
    const { unmount } = renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(tabla().children).toHaveLength(4)
    expect(document.querySelector('[data-tour="tu-plan-tabla"]')).toHaveClass('@container')
    expect(tabla()).toHaveClass('@md:grid-cols-2', '@2xl:grid-cols-4')
    unmount()

    const planLadder = [...ESCALERA, { id: 'premium', nombre: 'Premium', rango: 4 }]
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({ tier: 'FREE', exempt: false, planLadder } as never)
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
      ...GRID_LIBRES,
      planesDeLaOferta: { ...GRID_LIBRES.planesDeLaOferta, premium: planDeLaOferta('Premium', 1999, ['CFDI'], { usuarios: null }) },
    } as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(tabla().children).toHaveLength(5)
    expect(tabla()).toHaveClass('@5xl:grid-cols-5')
    expect(tabla()).not.toHaveClass('@2xl:grid-cols-4')
  })

  it('su versión distinta: dos renglones con otro tope y otras funciones, y las que cambian marcadas; el actual dice «Tu plan»', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    const basico = columna('basico')
    expect(within(basico).getByText('Tu plan')).toBeInTheDocument()
    const suya = within(basico).getByTestId('tu-plan-version-suya')
    const hoy = within(basico).getByTestId('tu-plan-version-hoy')
    expect(precioEn(suya)).toBe('Tu versión · $499/mes · IVA incluido · 3 usuarios')
    expect(precioEn(hoy)).toBe('Hoy · $599/mes · IVA incluido · 5 usuarios')
    expect(within(within(suya).getByText('Lealtad').closest('li') as HTMLElement).getByText('cambia')).toBeInTheDocument()
    expect(within(within(hoy).getByText('Reservas').closest('li') as HTMLElement).getByText('cambia')).toBeInTheDocument()
    expect(within(within(hoy).getByText('Facturación').closest('li') as HTMLElement).queryByText('cambia')).toBeNull()
  })

  it('el precio de lista se anuncia «+ IVA», como la fila de hoy; una oferta sin lista, con IVA incluido', async () => {
    const conLista = {
      ...GRID_LIBRES,
      planesDeLaOferta: { ...GRID_LIBRES.planesDeLaOferta, pro: { ...GRID_LIBRES.planesDeLaOferta.pro, listPrice: 999 } },
    }
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue(conLista as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(precioDe('pro')).toBe('$861.21/mes · + IVA · Usuarios sin tope')
    expect(precioEn(within(columna('basico')).getByTestId('tu-plan-version-hoy'))).toBe('Hoy · $599/mes · IVA incluido · 5 usuarios')
  })

  it('al año: los precios de la llave :YEARLY, y «No disponible por ahora» si el plan no la trae', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    await userEvent.click(screen.getByRole('button', { name: /^Anual/ }))
    expect(precioDe('basico')).toMatch(/^\$5,990\/año/)
    expect(within(columna('pro')).getByText('No disponible por ahora')).toBeInTheDocument()
  })

  it('fuera de venta: «Ya no se vende»; si es el suyo, también «Se renueva igual»; nunca «Elegir»', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { ...LIBRES, planId: 'viejo', planName: 'Clásico 2025' }) as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Clásico 2025' })
    const viejo = columna('viejo')
    expect(within(viejo).getByText('Ya no se vende')).toBeInTheDocument()
    expect(within(viejo).getByText('Se renueva igual')).toBeInTheDocument()
    expect(within(viejo).queryByText('Elegir')).toBeNull()
  })

  it('🔴 H6: el suyo, oculto (entró con su liga): no dice «Ya no se vende» ni «Se renueva igual»; tampoco «Elegir»', async () => {
    const { viejo, ...otros } = GRID_LIBRES.planesDeLaOferta
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
      ...GRID_LIBRES,
      planesDeLaOferta: { ...otros, viejo: { ...viejo, oculto: true } },
    } as never)
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { ...LIBRES, planId: 'viejo', planName: 'Clásico 2025' }) as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Clásico 2025' })
    expect(precioDe('viejo')).toBe('$775/mes · + IVA · Usuarios sin tope')
    expect(screen.queryByText('Ya no se vende')).toBeNull()
    expect(screen.queryByText('Se renueva igual')).toBeNull()
    expect(within(columna('viejo')).queryByText('Elegir')).toBeNull()
  })

  it('«Elegir» lleva a HABLAR cuando el SERVIDOR no ofrece la compra; con la compra ofrecida, abre la compra de ESE plan (D3b)', async () => {
    const vista = renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    const elegir = within(columna('pro')).getByRole('link', { name: 'Elegir' })
    expect(elegir).toHaveAttribute('href', expect.stringContaining('https://wa.me/'))
    vista.unmount()

    vi.mocked(getVenuePlan).mockResolvedValue(
      plan({}, { ...LIBRES, botones: ['PAGAR_CON_TARJETA', 'HABLAR'], puedeElegirOtroPlan: true }) as never,
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    // Desde Gratis no hay plan que pagar arriba: «Elige tu plan» lleva a la tabla.
    expect(screen.getByRole('link', { name: 'Elige tu plan' })).toHaveAttribute('href', '#tu-plan-tabla')
    await userEvent.click(within(columna('pro')).getByRole('button', { name: 'Elegir' }))
    await waitFor(() => expect(getDowngradePreview).toHaveBeenCalledWith('venue', { planId: 'pro', intervalo: 'MONTHLY' }))
  })

  it('con su tarjeta guardada también: arriba no hay «Pagar con tarjeta» ni «Sube a…», y «Elegir» abre la compra', async () => {
    const conTarjeta = { ...LIBRES, botones: ['CAMBIAR_TARJETA', 'QUITAR_TARJETA', 'HABLAR'], puedeElegirOtroPlan: true }
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, conTarjeta) as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    await userEvent.click(within(columna('pro')).getByRole('button', { name: 'Elegir' }))
    await waitFor(() => expect(getDowngradePreview).toHaveBeenCalledWith('venue', { planId: 'pro', intervalo: 'MONTHLY' }))
  })

  describe('H13: «Elegir» va junto al precio, antes de la lista de funciones', () => {
    const DESDE_GRATIS = { ...LIBRES, planId: 'gratis', planName: 'Gratis', planLocal: null, obligacion: null, mensajeDelCobro: null }
    const abre = async (extra: object) => {
      vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { ...DESDE_GRATIS, ...extra }) as never)
      renderPage()
      await screen.findByRole('heading', { name: /^Tu plan: / })
    }
    const vaDespues = (antes: Element, despues: Element) =>
      expect(antes.compareDocumentPosition(despues) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    it.each([
      ['abre la compra', { puedeElegirOtroPlan: true }],
      ['dice cómo resolver su cobro', { puedeElegirOtroPlan: false, botones: ['PAGAR_AHORA', 'HABLAR'] }],
      ['abre WhatsApp', { puedeElegirOtroPlan: false, botones: ['HABLAR'] }],
    ])('🔴 %s: en cada columna que se puede elegir, después del precio y antes de la primera función', async (_, extra) => {
      await abre(extra)
      for (const [id, precio] of [
        ['basico', '$499'],
        ['pro', '$999'],
      ] as const) {
        const [elegir, ...otros] = columna(id).querySelectorAll('[data-tour="tu-plan-elegir"]')
        expect(elegir).toHaveTextContent('Elegir')
        expect(otros).toHaveLength(0)
        vaDespues(within(columna(id)).getByText(precio), elegir)
        vaDespues(elegir, columna(id).querySelector('li') as Element)
      }
      // Uno que ya no se vende sale con su precio (tuvo ese plan), pero no se elige.
      expect(within(columna('viejo')).queryByText('Elegir')).toBeNull()
    })

    it('🔴 con su versión y la de hoy, va en la suya: es la que le cotiza la compra', async () => {
      await abre({ puedeElegirOtroPlan: true })
      expect(within(within(columna('basico')).getByTestId('tu-plan-version-suya')).getByRole('button', { name: 'Elegir' })).toBeEnabled()
      expect(within(within(columna('basico')).getByTestId('tu-plan-version-hoy')).queryByText('Elegir')).toBeNull()
    })
  })

  it('el Básico híbrido de hoy (planName null, planId null): el nombre del Básico, nunca vacío; ninguna columna dice «Tu plan»', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(
        {},
        {
          ...LIBRES,
          planId: null,
          planName: null,
          planLocal: null,
          obligacion: null,
          mensajeDelCobro: null,
          basicPlan: { active: true, name: 'Plan Básico', price: null },
        },
      ) as never,
    )
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Tu plan: Plan Básico' })).toBeInTheDocument()
    expect(within(document.querySelector('[data-tour="tu-plan-tabla"]') as HTMLElement).queryByText('Tu plan')).toBeNull()
  })

  // Codex d3a r4 #4: como la página de hoy (PlanRow), un Básico híbrido que no da acceso no se presenta como su plan.
  it('el Básico híbrido de antes SIN acceso (renovación fallida): no dice «Tu plan: Plan Básico» y avisa que no da acceso hoy', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(
        {},
        {
          ...LIBRES,
          planId: null,
          planName: null,
          planLocal: null,
          obligacion: null,
          mensajeDelCobro: null,
          basicPlan: { active: false, name: 'Plan Básico', price: null },
        },
      ) as never,
    )
    renderPage()
    expect(await screen.findByText('Tu Plan Básico no da acceso hoy: revisa tus contrataciones más abajo.')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tu plan: Plan Básico' })).toBeNull()
  })

  // Codex d3a r5 #1: tras una prueba de Pro, el SERVIDOR conserva el nombre de ese Pro en `planName`; con el Básico híbrido de antes
  // (`planId: null`) manda el Básico, o Gratis si ya no da acceso.
  it.each([
    ['activo', true, 'Tu plan: Plan Básico'],
    ['sin acceso', false, 'Tu plan: Gratis'],
  ])('el Básico híbrido de antes %s después de una prueba de Pro: nunca «Tu plan: Plan Avoqado Pro»', async (_, active, titulo) => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(
        {},
        {
          ...LIBRES,
          planId: null,
          planName: 'Plan Avoqado Pro',
          planLocal: null,
          obligacion: null,
          mensajeDelCobro: null,
          basicPlan: { active, name: 'Plan Básico', price: null },
        },
      ) as never,
    )
    renderPage()
    expect(await screen.findByRole('heading', { name: titulo })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tu plan: Plan Avoqado Pro' })).toBeNull()
    // Codex d3a r6 #2: sin acceso está en Gratis, y la columna de Gratis lo dice; con el Básico activo, ninguna columna.
    expect(!!within(columna('gratis')).queryByText('Tu plan')).toBe(!active)
  })

  it('SUPERADMIN también ve la escalera (y la tabla)', async () => {
    access.role = 'SUPERADMIN'
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Tu plan: Básico' })).toBeInTheDocument()
    expect(columna('pro')).not.toBeNull()
    expect(getVenuePlanTierInfo).toHaveBeenCalledWith('venue')
  })

  it('un botón sin su permiso no se pinta: «Sube a…» pide gestionar suscripciones; HABLAR no llama a ninguna ruta', async () => {
    const conSube = { ...LIBRES, botones: ['HABLAR', 'SUBE_A'], subeA: { planId: 'pro', planName: 'Pro' } }
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, conSube) as never)
    const vista = renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(screen.getByRole('button', { name: 'Sube a Pro' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Habla con nosotros' })).toBeInTheDocument()
    vista.unmount()

    access.manage = false
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(screen.queryByRole('button', { name: /Sube a/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Elegir' })).toBeNull()
    expect(screen.getByRole('link', { name: 'Habla con nosotros' })).toBeInTheDocument()
  })
})

describe('«Tu plan» sin todas sus piezas: el aviso y ningún botón de compra', () => {
  const sinCompras = () => {
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByText('panel de funciones sueltas')).toBeNull()
    expect(screen.queryByText('panel de compras de hoy')).toBeNull()
    expect(screen.queryByRole('link', { name: 'Elegir' })).toBeNull()
  }

  it('DESCONOCIDO ⇒ «No pudimos cargar tus planes. Reintentar», y Reintentar vuelve a leer', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'DESCONOCIDO' }) as never)
    renderPage()
    expect(await screen.findByText(aviso)).toBeInTheDocument()
    sinCompras()
    const lecturas = vi.mocked(getVenuePlan).mock.calls.length
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(vi.mocked(getVenuePlan).mock.calls.length).toBeGreaterThan(lecturas))
  })

  it('versionesCompletas: false ⇒ el aviso', async () => {
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({ ...GRID_LIBRES, versionesCompletas: false } as never)
    renderPage()
    expect(await screen.findByText(aviso)).toBeInTheDocument()
    sinCompras()
  })

  it('sin la escalera ⇒ el aviso', async () => {
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({ tier: 'FREE', exempt: false } as never)
    renderPage()
    expect(await screen.findByText(aviso)).toBeInTheDocument()
    sinCompras()
  })

  it('sin la oferta pública (Gratis) ⇒ el aviso', async () => {
    ofertaActual.valor = OFERTA_V2_PLUS
    renderPage()
    expect(await screen.findByText(aviso)).toBeInTheDocument()
    sinCompras()
  })
})

describe('la página de hoy no cambia', () => {
  it('CLASICO ⇒ la fila clásica y el panel de hoy, sin leer la escalera', async () => {
    ofertaActual.valor = OFERTA_V1
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'CLASICO' }) as never)
    renderPage()
    expect(await screen.findByRole('radio', { name: /Gratis/ })).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText('panel de compras de hoy')).toBeInTheDocument()
    expect(screen.queryByText(aviso)).toBeNull()
    expect(getVenuePlanTierInfo).not.toHaveBeenCalled()
  })

  it('un SERVIDOR sin modoDelPlan ni botones (el de hoy) ⇒ la página de hoy', async () => {
    ofertaActual.valor = OFERTA_V1
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}) as never)
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({ ...GRID_LIBRES, planesDeLaOferta: undefined } as never)
    renderPage()
    expect(await screen.findByRole('radio', { name: /Gratis/ })).toBeInTheDocument()
    expect(screen.getByText('panel de compras de hoy')).toBeInTheDocument()
    expect(getVenuePlanTierInfo).not.toHaveBeenCalled()
  })

  it('al cambiar de modo con un diálogo abierto, el diálogo se cierra y se relee «Tu plan»', async () => {
    ofertaActual.valor = OFERTA_V1
    vi.mocked(getVenuePlan).mockResolvedValue(plan(CLASSIC_PRO, { modoDelPlan: 'CLASICO' }) as never)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar plan' }))
    expect(await screen.findByRole('dialog')).toBeInTheDocument()

    vi.mocked(getVenuePlan).mockResolvedValue(plan(CLASSIC_PRO, { modoDelPlan: 'DESCONOCIDO' }) as never)
    const lecturas = vi.mocked(getVenuePlan).mock.calls.length
    await client.invalidateQueries({ queryKey: ['venuePlan', 'venue'] })
    expect(await screen.findByText(aviso)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    // Una lectura por la invalidación y otra por el cambio de modo.
    await waitFor(() => expect(vi.mocked(getVenuePlan).mock.calls.length).toBeGreaterThanOrEqual(lecturas + 2))
  })
})

// Ensayo de la prueba final (23-dic): el SERVIDOR la rechazaba bien, pero la página se quedaba en «No pudimos cargar tus planes».
// B4 (ensayo, H3): decía «Cuando pagues, esta pantalla se actualiza sola», y sólo se quitaba el recuadro.
describe('la compra retomada se entrega con la página abierta', () => {
  it('🔴 «Tu plan: Gratis» pasa a «Tu plan: Pro» sin recargar', async () => {
    const compra = { id: 'q1', status: 'PAYMENT_PENDING', lastIssue: null, quote: { lines: [{ name: 'Pro' }] } }
    const SIN_PLAN = { modoDelPlan: 'LIBRES', botones: ['HABLAR'], planId: 'gratis', planName: 'Gratis' }
    vi.mocked(hybridBilling.current)
      .mockResolvedValueOnce(compra as never)
      .mockResolvedValue(null)
    vi.mocked(hybridBilling.resume).mockResolvedValue({
      purchaseId: 'q1',
      status: 'PAYMENT_PENDING',
      paymentUrl: 'https://invoice.stripe.com/i/q1',
    })
    vi.mocked(hybridBilling.purchase).mockResolvedValue({ ...compra, status: 'COMPLETED' } as never)
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, SIN_PLAN) as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Gratis' })
    const retomar = await screen.findByRole('button', { name: 'Retomar el pago' })
    // La paga en Stripe y el SERVIDOR la entrega: desde aquí ya contesta el plan nuevo.
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { ...SIN_PLAN, planId: 'pro', planName: 'Pro' }) as never)
    await userEvent.click(retomar)
    expect(await screen.findByRole('heading', { name: 'Tu plan: Pro' })).toBeInTheDocument()
    expect(screen.queryByText(/esperando el pago/)).toBeNull()
  })
})

describe('la primera oferta se publica con la página ya abierta', () => {
  const PRECIOS_DE_ANTES = { ...GRID_LIBRES, planesDeLaOferta: undefined }
  const mensaje = 'La oferta cambió. Revisa el precio antes de pagar. No se te cobró nada.'
  const abiertaDesdeAntes = async () => {
    ofertaActual.valor = OFERTA_V1
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'CLASICO' }) as never)
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue(PRECIOS_DE_ANTES as never)
    renderPage()
    await screen.findByRole('radio', { name: /Gratis/ })
    // Se publica: lo que se lea desde ahora ya es lo nuevo. Los precios tardan más que «Tu plan».
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, LIBRES) as never)
    let llegan: () => void = () => undefined
    vi.mocked(hybridBilling.featureGrid).mockReturnValue(
      new Promise(resolve => {
        llegan = () => {
          ofertaActual.valor = OFERTA_LIBRES
          resolve(GRID_LIBRES as never)
        }
      }),
    )
    return () => act(async () => llegan())
  }
  const soloFaltanLosPrecios = async () => {
    await waitFor(() => expect(getVenuePlanTierInfo).toHaveBeenCalled())
    await waitFor(() => expect(client.isFetching()).toBeLessThanOrEqual(1))
    await act(async () => undefined)
  }

  it('al querer pagar: no se cobra, salen los planes nuevos y el mensaje del SERVIDOR no se pierde', async () => {
    vi.mocked(createPlanCheckoutSession).mockRejectedValue({
      response: { status: 409, data: { code: 'OFFER_CHANGED', message: mensaje } },
    })
    const llegan = await abiertaDesdeAntes()
    await userEvent.click(screen.getByRole('radio', { name: /Pro/ }))
    await userEvent.click(document.querySelector('[data-tour="plan-review"]') as HTMLButtonElement)
    await soloFaltanLosPrecios()
    // Mientras llegan los precios se espera: ni el aviso rojo ni la página de antes.
    expect(screen.queryByText(aviso)).toBeNull()
    expect(screen.queryByRole('radio', { name: /Gratis/ })).toBeNull()
    await llegan()
    await waitFor(() => expect(columna('pro')).toBeInTheDocument())
    expect(screen.queryByText(aviso)).toBeNull()
    expect(toastSpy).toHaveBeenCalledWith({ title: mensaje })
  })

  it('al volver a la pestaña: espera los precios nuevos, sin el aviso rojo de por medio', async () => {
    const llegan = await abiertaDesdeAntes()
    act(() => void client.invalidateQueries())
    await soloFaltanLosPrecios()
    expect(screen.queryByText(aviso)).toBeNull()
    await llegan()
    await waitFor(() => expect(columna('pro')).toBeInTheDocument())
    expect(toastSpy).not.toHaveBeenCalled()
  })
})

describe('Codex d3a r1: lo que no se ve ni se compra con planes libres', () => {
  const sinPanel = () => {
    expect(screen.queryByText('panel de funciones sueltas')).toBeNull()
    expect(screen.queryByText('panel de compras de hoy')).toBeNull()
  }
  const errorDelPlan = 'No pudimos cargar tu plan. No cambió nada; intenta de nuevo en un momento.'

  it('H1: si «Tu plan» no se pudo leer, ningún panel de compra', async () => {
    vi.mocked(getVenuePlan).mockRejectedValue(new Error('network'))
    renderPage()
    expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()
    sinPanel()
  })

  it('H1: una relectura fallida de «Tu plan» no deja los precios de antes ni el panel', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    vi.mocked(getVenuePlan).mockRejectedValue(new Error('network'))
    await act(() => client.refetchQueries({ queryKey: ['venuePlan', 'venue'] }))
    expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Tu plan: Básico' })).toBeNull()
    expect(document.querySelector('[data-tour="tu-plan-tabla"]')).toBeNull()
    sinPanel()
  })

  it('H1: una relectura fallida de los precios tampoco los deja a la vista', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    vi.mocked(hybridBilling.featureGrid).mockRejectedValue(new Error('network'))
    await act(() => client.refetchQueries({ queryKey: ['featureGrid', 'venue'] }))
    expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()
    expect(document.querySelector('[data-tour="tu-plan-tabla"]')).toBeNull()
    sinPanel()
  })

  it('H1: la página clásica tampoco se queda con lo de antes', async () => {
    ofertaActual.valor = OFERTA_V1
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'CLASICO' }) as never)
    renderPage()
    await screen.findByRole('radio', { name: /Gratis/ })
    vi.mocked(getVenuePlan).mockRejectedValue(new Error('network'))
    await act(() => client.refetchQueries({ queryKey: ['venuePlan', 'venue'] }))
    expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()
    expect(screen.queryByRole('radio')).toBeNull()
    sinPanel()
  })

  it.each([
    ['«Elige quién se queda»', true],
    ['la baja sin elegir', false],
  ])('H4: la vista previa clásica que llega ya en LIBRES no abre %s', async (_, required) => {
    ofertaActual.valor = OFERTA_V1
    vi.mocked(getVenuePlan).mockResolvedValue(plan(CLASSIC_PRO, { modoDelPlan: 'CLASICO' }) as never)
    let answer: (value: unknown) => void = () => undefined
    vi.mocked(getDowngradePreview).mockReturnValue(new Promise(resolve => void (answer = resolve)) as never)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Cancelar plan' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByText('Es muy caro'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sí, cancelar mi plan' }))
    await waitFor(() => expect(getDowngradePreview).toHaveBeenCalled())

    ofertaActual.valor = OFERTA_LIBRES
    vi.mocked(getVenuePlan).mockResolvedValue(plan(CLASSIC_PRO, LIBRES) as never)
    await act(() => client.invalidateQueries({ queryKey: ['venuePlan', 'venue'] }))
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    await act(async () => answer({ ...PREVIEW, required }))
    expect(screen.queryByRole('heading', { name: 'Elige quién se queda' })).toBeNull()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(downgradeVenueToFree).not.toHaveBeenCalled()
  })

  it('H4: la cotización clásica que llega ya en LIBRES no abre la compra', async () => {
    ofertaActual.valor = OFERTA_V1
    const CFDI = {
      ...entry('CFDI', 'Facturación'),
      offer: {
        publicationId: 'pub_CFDI',
        campaignId: 'camp_CFDI',
        name: 'Facturación',
        kind: 'FEATURES',
        planTier: null,
        price: 249,
        renewal: 'SAME_PRICE',
        renewalPrice: null,
        promotionCycles: null,
        includedFeatureCodes: ['CFDI'],
      },
    }
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({ ...GRID_LIBRES, entries: [CFDI] } as never)
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'CLASICO' }) as never)
    let answer: (value: unknown) => void = () => undefined
    vi.mocked(hybridBilling.quote).mockReturnValue(new Promise(resolve => void (answer = resolve)) as never)
    renderPage()
    await userEvent.click(await screen.findByRole('checkbox', { name: /Marcar/ }))
    await userEvent.click(document.querySelector('[data-tour="plan-review"]') as HTMLButtonElement)
    await waitFor(() => expect(hybridBilling.quote).toHaveBeenCalled())

    ofertaActual.valor = OFERTA_LIBRES
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, LIBRES) as never)
    await act(() => client.invalidateQueries({ queryKey: ['venuePlan', 'venue'] }))
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    await act(async () => answer({ id: 'quote_1' }))
    expect(screen.getByText('panel de funciones sueltas')).toBeInTheDocument()
    expect(screen.queryByText('compra abierta')).toBeNull()
  })

  // Codex d3a r3 #2: el día en que pasa a Gratis lo dice el SERVIDOR (`pasaAGratisEl`, toda la cadena de periodos con su gracia).
  it('H6 (r3): sin renovación, Gratis dice el día que manda el SERVIDOR', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan({}, { ...LIBRES, obligacion: null, mensajeDelCobro: null, pasaAGratisEl: '2027-01-17T06:00:00.000Z' }) as never,
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(within(columna('gratis')).getByText('Pasas a Gratis el 2027-01-17 si no lo renuevas')).toBeInTheDocument()
  })

  it.each([
    ['null', null],
    ['sin el campo (un SERVIDOR de antes)', undefined],
  ])('H6 (r3): pasaAGratisEl %s ⇒ Gratis no anuncia ninguna bajada', async (_, pasaAGratisEl) => {
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { ...LIBRES, obligacion: null, mensajeDelCobro: null, pasaAGratisEl }) as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(within(columna('gratis')).queryByText(/Pasas a Gratis/)).toBeNull()
  })

  it('H6 (r3): el Básico híbrido de antes (planId null) también ve el día que manda el SERVIDOR', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(
        {},
        {
          ...LIBRES,
          planId: null,
          planName: null,
          planLocal: null,
          obligacion: null,
          mensajeDelCobro: null,
          basicPlan: { active: true, name: 'Plan Básico', price: null },
          pasaAGratisEl: '2027-01-17T06:00:00.000Z',
        },
      ) as never,
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Plan Básico' })
    expect(within(columna('gratis')).getByText('Pasas a Gratis el 2027-01-17 si no lo renuevas')).toBeInTheDocument()
  })

  it('H6 (r3): cortesía hasta el 14 y prepago desde el 16: dice el fin del prepago que manda el SERVIDOR, no el fin de la gracia', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(
        {},
        {
          ...LIBRES,
          planLocal: { tipo: 'CORTESIA', planId: 'basico', planName: 'Básico', hasta: '2027-01-14T06:00:00.000Z' },
          pagadoHasta: '2027-01-14T06:00:00.000Z',
          finDeGracia: '2027-01-17T06:00:00.000Z',
          obligacion: null,
          mensajeDelCobro: null,
          pasaAGratisEl: '2027-02-19T06:00:00.000Z',
        },
      ) as never,
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    const gratis = columna('gratis')
    expect(within(gratis).getByText('Pasas a Gratis el 2027-02-19 si no lo renuevas')).toBeInTheDocument()
    expect(within(gratis).queryByText(/2027-01-17/)).toBeNull()
  })

  describe('H8: arriba, hasta cuándo tiene su plan', () => {
    // Con el reloj de verdad: una fecha fija de la prueba dejaría de ser «vigente» al pasar ese día.
    const dentroDe = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString()
    const encabezado = () => within(document.querySelector('[data-tour="tu-plan-encabezado"]') as HTMLElement)
    const PASA_EL = dentroDe(3)
    const AVISO = `Pasas a Gratis el ${PASA_EL.slice(0, 10)} si no lo renuevas`
    const SIN_COBRO = { ...LIBRES, planLocal: null, obligacion: null, mensajeDelCobro: null, pasaAGratisEl: PASA_EL }
    const abre = async (extra: object = {}, origin: object = {}) => {
      vi.mocked(getVenuePlan).mockResolvedValue(plan(origin, { ...SIN_COBRO, ...extra }) as never)
      renderPage()
      await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    }

    it('🔴 en sus 3 días, ya sin tarjeta: lo dice arriba, no sólo en la columna de Gratis', async () => {
      await abre()
      expect(encabezado().getByText(AVISO)).toBeInTheDocument()
      expect(within(columna('gratis')).getByText(AVISO)).toBeInTheDocument()
    })

    it('🔴 en los 3 días de después de una prueba: el renglón de la prueba (un día que ya pasó) y, debajo, hasta cuándo', async () => {
      const terminoEl = dentroDe(-0.5)
      await abre({ planLocal: { ...LIBRES.planLocal, hasta: terminoEl } })
      const prueba = encabezado().getByText(/^Tu acceso actual: Básico de prueba hasta el /)
      expect(prueba.compareDocumentPosition(encabezado().getByText(AVISO)) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })

    it.each([
      ['su acceso, hasta su último día', { planLocal: { ...LIBRES.planLocal, hasta: dentroDe(0.01) } }, {}],
      ['el mensaje del cobro', { mensajeDelCobro: 'Pagado hasta el 5 ene 2027 · sin cobro automático.' }, {}],
      ['su suscripción', { obligacion: LIBRES.obligacion }, {}],
      ['el cobro que no pasó', { cobroFallido: { el: dentroDe(-1), hasta: dentroDe(2) } }, {}],
      ['un contrato de hoy que ya no se renueva', {}, { kind: 'CONTRACT', tier: 'PRO', contractId: 'hc_1', cancelAt: dentroDe(1) }],
      [
        'la suscripción de hoy que sigue cobrando',
        { planLocal: { ...LIBRES.planLocal, hasta: dentroDe(-0.5) } },
        { ...CLASSIC_PRO, currentPeriodEnd: dentroDe(10) },
      ],
    ])('si arriba ya lo dice %s, no se repite', async (_, extra, origin) => {
      await abre(extra, origin)
      expect(encabezado().queryByText(/Pasas a Gratis/)).toBeNull()
    })

    it('el contrato de hoy cuya fecha ya pasó no cuenta: se dice hasta cuándo', async () => {
      await abre({}, { kind: 'CONTRACT', tier: 'PRO', contractId: 'hc_1', cancelAt: dentroDe(-1) })
      expect(encabezado().getByText(AVISO)).toBeInTheDocument()
    })

    it('sin el día del SERVIDOR no se inventa', async () => {
      await abre({ pasaAGratisEl: null })
      expect(screen.queryByText(/Pasas a Gratis/)).toBeNull()
    })
  })

  it('H7: «Tu versión» igual a la de hoy es un solo renglón', async () => {
    const basico = GRID_LIBRES.planesDeLaOferta.basico
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
      ...GRID_LIBRES,
      planesDeLaOferta: {
        ...GRID_LIBRES.planesDeLaOferta,
        // El SERVIDOR también manda `suVersion` cuando es la misma publicación que se vende hoy.
        basico: {
          ...basico,
          suVersion: {
            ofertaNumero: 3,
            publicationId: basico.publicationId,
            price: 599,
            includedFeatureCodes: ['RESERVATIONS', 'CFDI'],
            usuarios: 5,
          },
        },
      },
    } as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    const columnaBasico = columna('basico')
    expect(within(columnaBasico).getByTestId('tu-plan-version')).toHaveTextContent('$599/mes')
    expect(within(columnaBasico).queryByTestId('tu-plan-version-suya')).toBeNull()
    expect(within(columnaBasico).queryByTestId('tu-plan-version-hoy')).toBeNull()
  })

  it('H7: el suyo que ya no se vende no se presenta como «Hoy»', async () => {
    const viejo = GRID_LIBRES.planesDeLaOferta.viejo
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
      ...GRID_LIBRES,
      planesDeLaOferta: {
        ...GRID_LIBRES.planesDeLaOferta,
        // El SERVIDOR arma la oferta de un plan retirado con la versión de su titular: la misma publicación.
        viejo: {
          ...viejo,
          suVersion: { ofertaNumero: 1, publicationId: viejo.publicationId, price: 899, includedFeatureCodes: ['CFDI'], usuarios: null },
        },
      },
    } as never)
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { ...LIBRES, planId: 'viejo', planName: 'Clásico 2025' }) as never)
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Clásico 2025' })
    const columnaViejo = columna('viejo')
    expect(within(columnaViejo).queryByText('Hoy')).toBeNull()
    expect(within(columnaViejo).getByTestId('tu-plan-version')).toBeInTheDocument()
    expect(within(columnaViejo).getByText('Ya no se vende')).toBeInTheDocument()
  })

  it('H8: una cortesía encima de la suscripción clásica: la suscripción que cobra se ve, y Gratis no anuncia una bajada', async () => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(CLASSIC_PRO, {
        ...LIBRES,
        state: 'active',
        botones: ['HABLAR'],
        planLocal: { tipo: 'CORTESIA', planId: 'basico', planName: 'Básico', hasta: '2027-01-05T00:00:00.000Z' },
        obligacion: null,
        mensajeDelCobro: null,
      }) as never,
    )
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(screen.getByText(/^Tu suscripción: .+, se cobra el 2026-10-27$/)).toBeInTheDocument()
    expect(within(columna('gratis')).queryByText(/Pasas a Gratis/)).toBeNull()
  })
})

describe('Codex d3a r2: «Tu plan» sin datos viejos', () => {
  const errorDelPlan = 'No pudimos cargar tu plan. No cambió nada; intenta de nuevo en un momento.'
  const sinCompras = () => {
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByText('panel de funciones sueltas')).toBeNull()
    expect(screen.queryByText('panel de compras de hoy')).toBeNull()
  }

  it('H1: mientras «Reintentar» vuelve a leer, el aviso se queda, su botón está ocupado y no vuelve la página clásica', async () => {
    ofertaActual.valor = OFERTA_V1
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'CLASICO' }) as never)
    renderPage()
    await screen.findByRole('radio', { name: /Gratis/ })
    vi.mocked(getVenuePlan).mockRejectedValue(new Error('network'))
    await act(() => client.refetchQueries({ queryKey: ['venuePlan', 'venue'] }))
    expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()

    vi.mocked(getVenuePlan).mockReturnValue(new Promise(() => undefined) as never)
    await userEvent.click(within(screen.getByRole('alert')).getByRole('button'))
    await waitFor(() => expect(vi.mocked(getVenuePlan).mock.calls.length).toBeGreaterThanOrEqual(3))
    expect(screen.getByText(errorDelPlan)).toBeInTheDocument()
    sinCompras()
    expect(within(screen.getByRole('alert')).getByRole('button')).toBeDisabled()
  })

  it.each([
    ['«Elige quién se queda»', true],
    ['la baja sin elegir', false],
  ])(
    'H4: si «Tu plan» no se puede leer con «Cancelar plan» abierto, se cierra y la vista previa que llega después no abre %s',
    async (_, required) => {
      ofertaActual.valor = OFERTA_V1
      vi.mocked(getVenuePlan).mockResolvedValue(plan(CLASSIC_PRO, { modoDelPlan: 'CLASICO' }) as never)
      let answer: (value: unknown) => void = () => undefined
      vi.mocked(getDowngradePreview).mockReturnValue(new Promise(resolve => void (answer = resolve)) as never)
      renderPage()
      await userEvent.click(await screen.findByRole('button', { name: 'Cancelar plan' }))
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByText('Es muy caro'))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sí, cancelar mi plan' }))
      await waitFor(() => expect(getDowngradePreview).toHaveBeenCalled())

      vi.mocked(getVenuePlan).mockRejectedValue(new Error('network'))
      await act(() => client.refetchQueries({ queryKey: ['venuePlan', 'venue'] }))
      expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

      await act(async () => answer({ ...PREVIEW, required }))
      expect(screen.queryByRole('heading', { name: 'Elige quién se queda' })).toBeNull()
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(downgradeVenueToFree).not.toHaveBeenCalled()
    },
  )

  it('#4: la escalera guardada se vuelve a leer al entrar; mientras no cuadra con los precios, ni la tabla con la mezcla', async () => {
    let responder: (value: unknown) => void = () => undefined
    vi.mocked(getVenuePlanTierInfo).mockReturnValue(new Promise(resolve => void (responder = resolve)) as never)
    renderPage(c =>
      // La escalera de hace un rato, todavía «fresca» en la caché, sin el Pro que ya traen los precios.
      guardadoAntes(c, ['venueFeatures', 'venue', 'planTier'], {
        tier: 'FREE',
        exempt: false,
        planLadder: ESCALERA.filter(p => p.id !== 'pro'),
      }),
    )
    await waitFor(() => expect(getVenuePlanTierInfo).toHaveBeenCalled())
    expect(document.querySelector('[data-tour="tu-plan-tabla"]')).toBeNull()
    sinCompras()

    await act(async () => responder({ tier: 'FREE', exempt: false, planLadder: ESCALERA }))
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(columna('pro')).not.toBeNull()
  })
})

// Codex d3a r5 #2: ya en la página, la escalera se relee (al volver a la pestaña) y falla: TanStack conserva la de antes y su nombre
// viejo se mezclaría con el «Tu plan» nuevo. Sale el aviso con «Reintentar», sin compras, como dice la promesa.
describe('Codex d3a r5: una escalera que no se pudo releer no decide', () => {
  it('la escalera releída falla ya en la página: «No pudimos cargar tus planes» y ningún botón de compra', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(columna('pro')).not.toBeNull()
    vi.mocked(getVenuePlanTierInfo).mockRejectedValue(new Error('red'))
    await act(async () => {
      await client.refetchQueries({ queryKey: ['venueFeatures', 'venue', 'planTier'] })
    })
    expect(await screen.findByText(aviso)).toBeInTheDocument()
    expect(document.querySelector('[data-tour="tu-plan-tabla"]')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  // Codex d3a r6 #1: sin conexión TanStack no marca error: deja la lectura en pausa con la escalera de antes.
  it('la escalera releída se queda en pausa sin conexión: tampoco decide', async () => {
    renderPage()
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    onlineManager.setOnline(false)
    try {
      await act(async () => {
        void client.refetchQueries({ queryKey: ['venueFeatures', 'venue', 'planTier'] })
      })
      expect(await screen.findByText(aviso)).toBeInTheDocument()
      expect(document.querySelector('[data-tour="tu-plan-tabla"]')).toBeNull()
    } finally {
      onlineManager.setOnline(true)
    }
  })
})

/** Lo que quedó en la caché de una visita de hace un minuto (antes de entrar a la página). */
function guardadoAntes(c: QueryClient, queryKey: unknown[], data: unknown) {
  c.setQueryDefaults(queryKey, { gcTime: 60_000 })
  c.setQueryData(queryKey, data, { updatedAt: Date.now() - 60_000 })
}

describe('Codex d3a r3: «Tu plan» con lo que llegó al entrar, y una baja descartada no regresa', () => {
  const errorDelPlan = 'No pudimos cargar tu plan. No cambió nada; intenta de nuevo en un momento.'
  const sinCompras = () => {
    expect(screen.queryByRole('radio')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Cancelar plan' })).toBeNull()
    expect(screen.queryByText('panel de funciones sueltas')).toBeNull()
    expect(screen.queryByText('panel de compras de hoy')).toBeNull()
  }

  it('#4: con «Tu plan» de antes (CLASICO) en la caché y el SERVIDOR ya en LIBRES, mientras relee no hay compras clásicas', async () => {
    let responder: (value: unknown) => void = () => undefined
    vi.mocked(getVenuePlan).mockReturnValue(new Promise(resolve => void (responder = resolve)) as never)
    renderPage(c => {
      guardadoAntes(c, ['venuePlan', 'venue'], plan(CLASSIC_PRO, { modoDelPlan: 'CLASICO' }))
      guardadoAntes(c, ['featureGrid', 'venue'], GRID_LIBRES)
    })
    await waitFor(() => expect(getVenuePlan).toHaveBeenCalled())
    sinCompras()

    await act(async () => responder(plan({}, LIBRES)))
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('#3: escalera nueva con un plan recién publicado y los precios de antes en la caché: espera los precios nuevos', async () => {
    const NUEVO = { id: 'nuevo', nombre: 'Nuevo', rango: 4 }
    vi.mocked(getVenuePlanTierInfo).mockResolvedValue({ tier: 'FREE', exempt: false, planLadder: [...ESCALERA, NUEVO] } as never)
    let responder: (value: unknown) => void = () => undefined
    vi.mocked(hybridBilling.featureGrid).mockReturnValue(new Promise(resolve => void (responder = resolve)) as never)
    renderPage(c => guardadoAntes(c, ['featureGrid', 'venue'], GRID_LIBRES))
    // La escalera nueva ya llegó; los precios nuevos todavía no.
    await waitFor(() => expect(client.getQueryState(['venueFeatures', 'venue', 'planTier'])?.status).toBe('success'))
    expect(screen.queryByText('No disponible por ahora')).toBeNull()
    expect(document.querySelector('[data-tour="tu-plan-tabla"]')).toBeNull()
    sinCompras()

    await act(async () =>
      responder({
        ...GRID_LIBRES,
        planesDeLaOferta: { ...GRID_LIBRES.planesDeLaOferta, nuevo: planDeLaOferta('Nuevo', 1299, ['CFDI'], { usuarios: null }) },
      }),
    )
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(within(columna('nuevo')).getByTestId('tu-plan-version')).toHaveTextContent('$1,299/mes')
    expect(screen.queryByText('No disponible por ahora')).toBeNull()
  })

  it('una visita normal con todo en la caché: relee las tres y enseña la página como hoy', async () => {
    renderPage(c => {
      guardadoAntes(c, ['venuePlan', 'venue'], plan({}, LIBRES))
      guardadoAntes(c, ['featureGrid', 'venue'], GRID_LIBRES)
      guardadoAntes(c, ['venueFeatures', 'venue', 'planTier'], { tier: 'FREE', exempt: false, planLadder: ESCALERA })
    })
    await screen.findByRole('heading', { name: 'Tu plan: Básico' })
    expect(getVenuePlan).toHaveBeenCalled()
    expect(hybridBilling.featureGrid).toHaveBeenCalled()
    expect(getVenuePlanTierInfo).toHaveBeenCalled()
    expect(screen.getByText('panel de funciones sueltas')).toBeInTheDocument()
    expect(document.querySelector('[data-tour="tu-plan-tabla"]')).not.toBeNull()
  })

  it.each([
    ['«Elige quién se queda»', true],
    ['la baja sin elegir', false],
  ])(
    'H4 (r3): la baja que una lectura fallida cerró no sigue tras «Reintentar», aunque vuelva la misma página (%s)',
    async (_, required) => {
      ofertaActual.valor = OFERTA_V1
      vi.mocked(getVenuePlan).mockResolvedValue(plan(CLASSIC_PRO, { modoDelPlan: 'CLASICO' }) as never)
      let answer: (value: unknown) => void = () => undefined
      vi.mocked(getDowngradePreview).mockReturnValue(new Promise(resolve => void (answer = resolve)) as never)
      renderPage()
      await userEvent.click(await screen.findByRole('button', { name: 'Cancelar plan' }))
      const dialog = await screen.findByRole('dialog')
      await userEvent.click(within(dialog).getByText('Es muy caro'))
      await userEvent.click(within(dialog).getByRole('button', { name: 'Sí, cancelar mi plan' }))
      await waitFor(() => expect(getDowngradePreview).toHaveBeenCalled())

      vi.mocked(getVenuePlan).mockRejectedValue(new Error('network'))
      await act(() => client.refetchQueries({ queryKey: ['venuePlan', 'venue'] }))
      expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

      vi.mocked(getVenuePlan).mockResolvedValue(plan(CLASSIC_PRO, { modoDelPlan: 'CLASICO' }) as never)
      await userEvent.click(within(screen.getByRole('alert')).getByRole('button'))
      await screen.findByRole('button', { name: 'Cancelar plan' })

      await act(async () => answer({ ...PREVIEW, required }))
      expect(screen.queryByRole('heading', { name: 'Elige quién se queda' })).toBeNull()
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(downgradeVenueToFree).not.toHaveBeenCalled()
    },
  )

  it('H4 (r3): la cotización que empezó antes de una lectura fallida no abre la compra tras «Reintentar»', async () => {
    ofertaActual.valor = OFERTA_V1
    const CFDI = {
      ...entry('CFDI', 'Facturación'),
      offer: {
        publicationId: 'pub_CFDI',
        campaignId: 'camp_CFDI',
        name: 'Facturación',
        kind: 'FEATURES',
        planTier: null,
        price: 249,
        renewal: 'SAME_PRICE',
        renewalPrice: null,
        promotionCycles: null,
        includedFeatureCodes: ['CFDI'],
      },
    }
    vi.mocked(hybridBilling.featureGrid).mockResolvedValue({ ...GRID_LIBRES, entries: [CFDI] } as never)
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'CLASICO' }) as never)
    let answer: (value: unknown) => void = () => undefined
    vi.mocked(hybridBilling.quote).mockReturnValue(new Promise(resolve => void (answer = resolve)) as never)
    renderPage()
    await userEvent.click(await screen.findByRole('checkbox', { name: /Marcar/ }))
    await userEvent.click(document.querySelector('[data-tour="plan-review"]') as HTMLButtonElement)
    await waitFor(() => expect(hybridBilling.quote).toHaveBeenCalled())

    vi.mocked(getVenuePlan).mockRejectedValue(new Error('network'))
    await act(() => client.refetchQueries({ queryKey: ['venuePlan', 'venue'] }))
    expect(await screen.findByText(errorDelPlan)).toBeInTheDocument()
    vi.mocked(getVenuePlan).mockResolvedValue(plan({}, { modoDelPlan: 'CLASICO' }) as never)
    await userEvent.click(within(screen.getByRole('alert')).getByRole('button'))
    await screen.findByText('panel de compras de hoy')

    await act(async () => answer({ id: 'quote_1' }))
    expect(screen.queryByText('compra abierta')).toBeNull()
  })
})

// Quien ya traía un plan de hoy (clásica, campaña o cortesía) conserva en «Tu plan» su fecha, su aviso y sus botones.
describe('«Tu plan» de quien trae un plan de hoy', () => {
  const deHoy = async (origin: object, extra: object = {}, url?: string) => {
    vi.mocked(getVenuePlan).mockResolvedValue(
      plan(origin, {
        ...LIBRES,
        botones: ['HABLAR'],
        planId: 'pro',
        planName: 'Pro',
        planLocal: null,
        obligacion: null,
        mensajeDelCobro: null,
        hasPlan: true,
        state: 'active',
        planTier: 'PRO',
        ...extra,
      }) as never,
    )
    renderPage(undefined, url)
    await screen.findByRole('heading', { name: 'Tu plan: Pro' })
  }
  const boton = (name: string) => screen.queryByRole('button', { name })

  it('al día: cuándo se renueva, cancelar y actualizar la tarjeta, prendidos', async () => {
    await deHoy(CLASSIC_PRO)
    expect(screen.getByText('Se renueva el 2026-10-27')).toBeInTheDocument()
    expect(boton('Cancelar plan')).toBeEnabled()
    expect(boton('Actualizar método de pago')).toBeEnabled()
  })

  it('«Cancelar plan» abre la ventana y manda la baja una sola vez', async () => {
    vi.mocked(getDowngradePreview).mockResolvedValue({ ...PREVIEW, required: false } as never)
    vi.mocked(downgradeVenueToFree).mockResolvedValue({} as never)
    await deHoy(CLASSIC_PRO)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar plan' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByText('Es muy caro'))
    await userEvent.dblClick(within(dialog).getByRole('button', { name: 'Sí, cancelar mi plan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(downgradeVenueToFree).toHaveBeenCalledTimes(1)
    expect(downgradeVenueToFree).toHaveBeenCalledWith('venue', [], { reason: 'TOO_EXPENSIVE' })
  })

  it('si hay que elegir, sale «quién se queda»', async () => {
    vi.mocked(getDowngradePreview).mockResolvedValue(PREVIEW as never)
    await deHoy(CLASSIC_PRO)
    await userEvent.click(screen.getByRole('button', { name: 'Cancelar plan' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByText('Es muy caro'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Sí, cancelar mi plan' }))
    expect(await screen.findByRole('heading', { name: 'Elige quién se queda' })).toBeInTheDocument()
    expect(downgradeVenueToFree).not.toHaveBeenCalled()
  })

  it('en prueba con tarjeta: el primer cobro', async () => {
    await deHoy(CLASSIC_PRO, { state: 'trial' })
    expect(screen.getByText('Tu primer cobro será el 2026-10-27.')).toBeInTheDocument()
  })

  // Aquí no hay «Tu selección» (la de hoy): lo que se cobrará al terminar la prueba y «Poner mi tarjeta» van en este renglón.
  describe('en prueba, con lo que Stripe dice de su tarjeta', () => {
    const SITIO = 'https://dashboard.example.com'
    const PAGINA = '/venues/mi-negocio/settings/billing/subscriptions'
    const FIN = '2027-01-20T06:00:00.000Z'
    const assign = vi.fn()
    const prueba = (estado: 'SIN_TARJETA' | 'CON_TARJETA' | 'TERMINADA', montoAlTerminarCents: number | null = 92684) => ({
      estado,
      tier: 'PRO',
      interval: 'monthly',
      trialEndsAt: FIN,
      tarjeta: estado === 'CON_TARJETA' ? { brand: 'visa', last4: '4242' } : null,
      montoAlTerminarCents,
    })
    const sinVenta = (displayName: string) => ({ displayName, vendible: false, monthly: null, annual: null })
    const enPrueba = (estadoDeLaPrueba?: ReturnType<typeof prueba>, extra: object = {}, url?: string) =>
      deHoy(
        { ...CLASSIC_PRO, currentPeriodEnd: FIN, ...(estadoDeLaPrueba?.estado === 'SIN_TARJETA' ? { faltaTarjeta: true } : {}) },
        {
          state: 'trial',
          trialEndsAt: FIN,
          cotizacion: { versionNumber: 2, planes: { PRO: sinVenta('Pro'), PREMIUM: sinVenta('Premium') }, estadoDeLaPrueba },
          ...extra,
        },
        url,
      )
    const renglon = () => document.querySelector('[data-tour="plan-status"]') as HTMLElement
    const dice = () => renglon().querySelector('p')?.textContent
    const botones = () =>
      within(renglon())
        .getAllByRole('button')
        .map(b => b.textContent)

    beforeEach(() => {
      assign.mockReset()
      vi.stubGlobal('location', { ...window.location, origin: SITIO, pathname: PAGINA, search: '', href: `${SITIO}${PAGINA}`, assign })
    })
    afterEach(() => {
      vi.unstubAllGlobals()
    })

    it('sin tarjeta: cuánto se cobra y cuándo, qué pasa si no la pone, y «Poner mi tarjeta» en lugar de «Actualizar método de pago»', async () => {
      await enPrueba(prueba('SIN_TARJETA'))
      expect(dice()).toBe(
        'Tu prueba termina el 2027-01-20. Con tu tarjeta, ese día se cobran $926.84 y nada antes. Si no pones tarjeta, ese día pasas a Gratis.',
      )
      expect(screen.getByText('Pondrás tu tarjeta en la página segura de Stripe y volverás aquí.')).toBeInTheDocument()
      expect(botones()).toEqual(['Poner mi tarjeta', 'Cancelar plan'])
    })

    it.each([
      [
        'sin tarjeta y sin el monto (Stripe no contestó)',
        prueba('SIN_TARJETA', null),
        {},
        'Tu prueba termina el 2027-01-20; pon tu tarjeta para seguir con Pro. Si no pones tarjeta, ese día pasas a Gratis.',
      ],
      [
        'con tarjeta',
        prueba('CON_TARJETA'),
        {},
        'Tu prueba termina el 2027-01-20; ese día se cobrarán $926.84 en tu tarjeta ••••4242. Puedes cambiarla o cancelar.',
      ],
      [
        'con tarjeta y sin el monto',
        prueba('CON_TARJETA', null),
        {},
        'Tu prueba termina el 2027-01-20; ese día se cobra tu plan en tu tarjeta ••••4242. Puedes cambiarla o cancelar.',
      ],
      ['sin esa lectura, lo de siempre', undefined, {}, 'Tu primer cobro será el 2027-01-20.'],
      ['terminada, lo de siempre', prueba('TERMINADA', null), {}, undefined],
      [
        'suspendida: manda su aviso, que no dice cuánto se cobrará',
        prueba('SIN_TARJETA'),
        { state: 'suspended' },
        'Tu pago está pendiente y el acceso de pago está en pausa. Actualiza tu método de pago para recuperarlo.',
      ],
    ])('%s: cancelar y actualizar la tarjeta, sin «Poner mi tarjeta»', async (_, estadoDeLaPrueba, extra, texto) => {
      await enPrueba(estadoDeLaPrueba, extra)
      expect(dice()).toBe(texto)
      expect(botones()).toEqual(['Cancelar plan', 'Actualizar método de pago'])
      expect(screen.queryByText(/página segura de Stripe/)).toBeNull()
    })

    it('«Poner mi tarjeta» abre la página de Stripe, que regresa a ésta; mientras abre, apagado y lo dice', async () => {
      let abrir: (value: { url: string }) => void = () => undefined
      vi.mocked(getBillingPortalUrl).mockReturnValue(new Promise(resolve => void (abrir = resolve)) as never)
      await enPrueba(prueba('SIN_TARJETA'))
      await userEvent.click(screen.getByRole('button', { name: 'Poner mi tarjeta' }))
      await waitFor(() => expect(boton('Abriendo Stripe…')).toBeDisabled())
      await act(async () => abrir({ url: 'https://billing.stripe.example/p/1' }))
      await waitFor(() => expect(assign).toHaveBeenCalledWith('https://billing.stripe.example/p/1'))
      expect(getBillingPortalUrl).toHaveBeenCalledTimes(1)
      expect(getBillingPortalUrl).toHaveBeenCalledWith('venue', { flujo: 'PONER_TARJETA', returnUrl: `${SITIO}${PAGINA}?portal=tarjeta` })
    })

    const NO_ABRIO = 'No pudimos abrir la página para poner tu tarjeta. Intenta en unos minutos.'
    it.each([
      ['el SERVIDOR dice por qué', { response: { status: 503, data: { code: 'PORTAL_NOT_CONFIGURED', message: NO_ABRIO } } }, NO_ABRIO],
      ['sin red', new Error('Network Error'), 'No pudimos completar la solicitud. Revisa tu conexión y retoma el mismo intento.'],
    ])('si Stripe no abre, sale el aviso y se queda aquí (%s)', async (_, error, title) => {
      vi.mocked(getBillingPortalUrl).mockRejectedValue(error)
      await enPrueba(prueba('SIN_TARJETA'))
      await userEvent.click(screen.getByRole('button', { name: 'Poner mi tarjeta' }))
      await waitFor(() => expect(toastSpy).toHaveBeenCalledWith({ title, variant: 'destructive' }))
      expect(assign).not.toHaveBeenCalled()
      expect(boton('Poner mi tarjeta')).toBeEnabled()
    })

    it('sin «Gestionar Métodos de Pago»: «Poner mi tarjeta» apagado, con su aviso', async () => {
      access.cards = false
      await enPrueba(prueba('SIN_TARJETA'))
      expect(boton('Poner mi tarjeta')).toBeDisabled()
      expect(boton('Cancelar plan')).toBeEnabled()
      expect(screen.getByText(/Para poner o cambiar la tarjeta del plan/)).toBeInTheDocument()
    })

    it('sin «Gestionar Suscripciones»: «Poner mi tarjeta» también apagado', async () => {
      access.manage = false
      await enPrueba(prueba('SIN_TARJETA'))
      expect(boton('Poner mi tarjeta')).toBeDisabled()
    })

    it.each([
      ['con la tarjeta puesta', 'CON_TARJETA', 'Listo: al terminar tu prueba se cobrarán $926.84 en tu tarjeta ••••4242.'],
      ['sin ponerla', 'SIN_TARJETA', 'Todavía no vemos tu tarjeta. Si la acabas de poner, recarga en unos segundos.'],
    ] as const)('de regreso de Stripe %s, lo dice', async (_, estado, title) => {
      await enPrueba(prueba(estado), {}, '/?portal=tarjeta')
      await waitFor(() => expect(toastSpy).toHaveBeenCalledWith({ title }))
    })
  })

  it('cobro fallido: el aviso con su fecha y la tarjeta', async () => {
    await deHoy(CLASSIC_PRO, { state: 'past_due', gracePeriodEndsAt: '2026-11-03T00:00:00.000Z' })
    expect(screen.getByRole('alert')).toHaveTextContent('antes del 2026-11-03')
    expect(boton('Actualizar método de pago')).toBeEnabled()
  })

  it('suspendido: su aviso y la tarjeta', async () => {
    await deHoy(CLASSIC_PRO, { state: 'suspended' })
    expect(screen.getByRole('alert')).toHaveTextContent('el acceso de pago está en pausa')
    expect(boton('Actualizar método de pago')).toBeEnabled()
  })

  it('ya cancelado: «Reanudar» reactiva y no sale «Cancelar plan»', async () => {
    vi.mocked(reactivateVenuePlan).mockResolvedValue({} as never)
    await deHoy({ ...CLASSIC_PRO, cancelAt: '2026-10-27T00:00:00.000Z' })
    expect(boton('Cancelar plan')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Reanudar' }))
    await waitFor(() => expect(reactivateVenuePlan).toHaveBeenCalledWith('venue'))
  })

  // A una cortesía de hoy el SERVIDOR le ofrece pagar con tarjeta sin decir de qué plan (`planDeLaTarjeta`): se elige en la tabla.
  const CORTESIA = { kind: 'COMP', tier: 'PRO', currentPeriodEnd: '2026-12-31T00:00:00.000Z' }
  const PARA_PAGAR = { botones: ['PAGAR_CON_TARJETA', 'HABLAR'], puedeElegirOtroPlan: true }

  it('cortesía: hasta cuándo, sin cancelar ni tarjeta; para pagar, «Elige tu plan» en la tabla o «Habla con nosotros»', async () => {
    await deHoy(CORTESIA, PARA_PAGAR)
    expect(screen.getByText('Tu plan Plus es de cortesía hasta el 2026-12-31.')).toBeInTheDocument()
    expect(boton('Cancelar plan')).toBeNull()
    expect(boton('Actualizar método de pago')).toBeNull()
    expect(boton('Pagar con tarjeta')).toBeNull()
    expect(screen.getByRole('link', { name: 'Elige tu plan' })).toHaveAttribute('href', '#tu-plan-tabla')
    expect(screen.getByRole('link', { name: 'Habla con nosotros' })).toBeInTheDocument()
    expect(within(columna('basico')).getByRole('button', { name: 'Elegir' })).toBeEnabled()
    expect(within(columna('pro')).queryByText('Elegir')).toBeNull()
  })

  it('un acceso nuevo encima de una cortesía de hoy: el encabezado no nombra también la cortesía vieja', async () => {
    await deHoy(
      { kind: 'COMP', tier: 'PRO', currentPeriodEnd: '2026-12-31T00:00:00.000Z' },
      { planLocal: { tipo: 'CORTESIA', planId: 'pro', planName: 'Pro', hasta: '2027-03-31T00:00:00.000Z' } },
    )
    expect(screen.getByText(/^Tu acceso actual: .*2027-03-30$/)).toBeInTheDocument()
    expect(screen.queryByText(/es de cortesía hasta el 2026-12-31/)).toBeNull()
  })

  it('un acceso nuevo encima de una suscripción clásica: conserva sus botones, que sigue cobrando', async () => {
    await deHoy(CLASSIC_PRO, { planLocal: { tipo: 'CORTESIA', planId: 'pro', planName: 'Pro', hasta: '2027-03-31T00:00:00.000Z' } })
    expect(boton('Cancelar plan')).toBeEnabled()
    expect(boton('Actualizar método de pago')).toBeEnabled()
  })

  it('contrato de campaña: «Cancelar renovación»', async () => {
    await deHoy({ kind: 'CONTRACT', tier: 'PRO', contractId: 'hc_1', contractRevision: 3 })
    expect(boton('Cancelar renovación')).toBeEnabled()
    expect(boton('Actualizar método de pago')).toBeNull()
  })

  it('contrato de un plan nuevo (con planId): ni «Cancelar renovación» ni la fila', async () => {
    await deHoy(
      { kind: 'CONTRACT', tier: 'PRO', planId: 'pro', contractId: 'hc_1', contractRevision: 3 },
      { botones: ['QUITAR_TARJETA'], obligacion: LIBRES.obligacion },
    )
    expect(boton('Cancelar renovación')).toBeNull()
    expect(document.querySelector('[data-tour="plan-status"]')).toBeNull()
  })

  describe('su columna dice lo que paga, no el precio de la oferta de hoy', () => {
    // Los ids de verdad (PRO, PREMIUM): Pro se vende hoy en $799 + IVA y Premium en $1,269 + IVA.
    const lista = (nombre: string, price: number) => planDeLaOferta(nombre, price, ['CFDI'], { usuarios: null, listPrice: price })
    beforeEach(() => {
      vi.mocked(getVenuePlanTierInfo).mockResolvedValue({
        tier: 'PRO',
        exempt: false,
        planLadder: [
          { id: 'gratis', nombre: 'Gratis', rango: 0 },
          { id: 'PRO', nombre: 'Pro', rango: 2 },
          { id: 'PREMIUM', nombre: 'Premium', rango: 3 },
        ],
      } as never)
      vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
        ...GRID_LIBRES,
        planesDeLaOferta: {
          PRO: lista('Pro', 926.84),
          'PRO:YEARLY': lista('Pro', 9036.4),
          PREMIUM: lista('Premium', 1472.04),
          'PREMIUM:YEARLY': lista('Premium', 14720.4),
        },
      } as never)
    })
    it('un precio de antes: el suyo, también con «Anual» elegido; los demás planes, el de hoy', async () => {
      await deHoy(CLASSIC_PRO, { planId: 'PRO' })
      expect(precioDe('PRO')).toBe('$999/mes · + IVA · Usuarios sin tope')
      expect(precioDe('PREMIUM')).toBe('$1,269/mes · + IVA · Usuarios sin tope')
      await userEvent.click(screen.getByRole('button', { name: 'Anual' }))
      expect(precioDe('PRO')).toBe('$999/mes · + IVA · Usuarios sin tope')
      expect(precioDe('PREMIUM')).toBe('$12,690/año · + IVA · Usuarios sin tope')
    })

    // Founder, 26-dic: con las 25 funciones de Pro y las 37 de Premium como etiquetas, «se ve horrible».
    describe('las tarjetas dicen lo que cambia de un plan a otro', () => {
      const PRO = [
        'LOYALTY_PROGRAM',
        'RESERVATIONS',
        'ADVANCED_REPORTS',
        'AI_ASSISTANT',
        'PROMOTIONS',
        'REFERRAL_PROGRAM',
        'ONLINE_ORDERING',
      ]
      const conFunciones = async (planId: string) => {
        vi.mocked(getVenuePlanTierInfo).mockResolvedValue({
          tier: 'FREE',
          exempt: false,
          planLadder: [
            { id: 'gratis', nombre: 'Gratis', rango: 0 },
            { id: 'BASICO_2', nombre: 'Básico', rango: 1 },
            { id: 'PRO', nombre: 'Pro', rango: 2 },
            { id: 'PREMIUM', nombre: 'Premium', rango: 3 },
          ],
        } as never)
        const con = (features: string[], oferta: object) => ({ ...oferta, includedFeatureCodes: features })
        vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
          ...GRID_LIBRES,
          planesDeLaOferta: {
            BASICO_2: con(PRO.slice(0, 2), lista('Básico', 578.84)),
            PRO: con(PRO, lista('Pro', 926.84)),
            PREMIUM: con([...PRO, 'CFDI'], lista('Premium', 1472.04)),
          },
        } as never)
        vi.mocked(getVenuePlan).mockResolvedValue(
          plan({}, { ...LIBRES, planId, planName: 'x', planLocal: null, obligacion: null, puedeElegirOtroPlan: true }) as never,
        )
        renderPage()
        await screen.findByRole('heading', { name: /^Tu plan: / })
      }
      const renglones = (id: string) => [...columna(id).querySelectorAll('li')].map(li => li.textContent)

      it('«Todo lo de Básico, más:» y sólo lo nuevo; con más de seis, cinco y cuántas quedan', async () => {
        await conFunciones('gratis')
        expect(within(columna('BASICO_2')).getByText('Todo lo de Gratis, más:')).toBeInTheDocument()
        expect(within(columna('PRO')).getByText('Todo lo de Básico, más:')).toBeInTheDocument()
        expect(renglones('PRO')).toHaveLength(5)
        expect(within(columna('PRO')).queryByText(/función(es)? más/)).toBeNull()
        expect(within(columna('PREMIUM')).getByText('Todo lo de Pro, más:')).toBeInTheDocument()
        expect(renglones('PREMIUM')).toHaveLength(1)
      })

      it('«Más popular» sólo si puede subir a Pro; en el suyo dice «Tu plan»', async () => {
        await conFunciones('gratis')
        expect(within(columna('PRO')).getByText('Más popular')).toBeInTheDocument()
        expect(screen.getAllByText('Más popular')).toHaveLength(1)
        cleanup()
        await conFunciones('PREMIUM')
        expect(screen.queryByText('Más popular')).toBeNull()
        expect(within(columna('PREMIUM')).getByText('Tu plan')).toBeInTheDocument()
      })

      it('la lista completa de cada plan está abajo, plegada, con las columnas de la escalera', async () => {
        await conFunciones('gratis')
        expect(screen.queryByRole('columnheader')).toBeNull()
        await userEvent.click(screen.getByRole('button', { name: 'Ver todo lo que incluye cada plan' }))
        const columnas = screen.getAllByRole('columnheader').map(th => th.textContent)
        expect(columnas.filter(Boolean)).toEqual(['Gratis', 'Básico', 'Pro', 'Premium'])
      })
    })

    it('paga al año: su precio del año, aunque la tabla esté en «Mensual»', async () => {
      await deHoy({ ...CLASSIC_PRO, interval: 'year', price: { base: 9990, gross: 11588.4, currency: 'MXN' } }, { planId: 'PRO' })
      expect(precioDe('PRO')).toBe('$9,990/año · + IVA · Usuarios sin tope')
    })

    it('con cupón: lo que paga con el descuento, con IVA incluido como su renglón de arriba', async () => {
      const discount = { gross: 694.84, percentOff: null, duration: 'repeating', endsAt: '2026-12-27T00:00:00.000Z' }
      await deHoy({ ...CLASSIC_PRO, discount }, { planId: 'PRO' })
      expect(precioDe('PRO')).toBe('$694.84/mes · IVA incluido · Usuarios sin tope')
    })

    it('una campaña de antes: lo que cobra su contrato, con IVA incluido', async () => {
      await deHoy(
        {
          kind: 'CONTRACT',
          tier: 'PRO',
          price: { base: 500, gross: 580, currency: 'MXN' },
          interval: 'month',
          contractId: 'hc_1',
          contractRevision: 3,
        },
        { planId: 'PRO' },
      )
      expect(precioDe('PRO')).toBe('$580/mes · IVA incluido · Usuarios sin tope')
    })

    it('una cortesía de otro plan encima: lo que paga sale en la columna de SU suscripción', async () => {
      await deHoy(CLASSIC_PRO, {
        planId: 'PREMIUM',
        planLocal: { tipo: 'CORTESIA', planId: 'PREMIUM', planName: 'Premium', hasta: '2027-03-31T00:00:00.000Z' },
      })
      expect(precioDe('PRO')).toBe('$999/mes · + IVA · Usuarios sin tope')
      expect(precioDe('PREMIUM')).toBe('$1,269/mes · + IVA · Usuarios sin tope')
    })

    it('su plan ya no se vende: lo que paga, nunca «No disponible por ahora»', async () => {
      vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
        ...GRID_LIBRES,
        planesDeLaOferta: { PREMIUM: lista('Premium', 1472.04) },
      } as never)
      await deHoy(CLASSIC_PRO, { planId: 'PRO' })
      expect(precioDe('PRO')).toBe('$999/mes · + IVA')
      expect(within(columna('PRO')).queryByText('No disponible por ahora')).toBeNull()
    })

    const encabezado = () => within(document.querySelector('[data-tour="tu-plan-encabezado"]') as HTMLElement)

    it.each([
      ['al mes', {}, 'Plus · $999.00/mes · + IVA'],
      ['al año', { interval: 'year', price: { base: 9990, gross: 11588.4, currency: 'MXN' } }, 'Plus · $9,990.00/año · + IVA'],
      [
        'con cupón',
        { discount: { gross: 694.84, percentOff: null, duration: 'forever', endsAt: null } },
        'Plus · $694.84/mes · IVA incluido',
      ],
    ])('suspendida y con su plan ya sin columna: lo que paga sale en el encabezado (%s)', async (_, origin, renglon) => {
      // La escalera sale del acceso (ya Gratis) y de lo que está a la venta: no trae Pro.
      vi.mocked(getVenuePlanTierInfo).mockResolvedValue({
        tier: 'FREE',
        exempt: false,
        planLadder: [
          { id: 'gratis', nombre: 'Gratis', rango: 0 },
          { id: 'PREMIUM', nombre: 'Premium', rango: 3 },
        ],
      } as never)
      vi.mocked(hybridBilling.featureGrid).mockResolvedValue({
        ...GRID_LIBRES,
        planesDeLaOferta: { PREMIUM: lista('Premium', 1472.04) },
      } as never)
      await deHoy({ ...CLASSIC_PRO, ...origin }, { planId: 'PRO', state: 'suspended' })
      expect(columna('PRO')).toBeNull()
      expect(encabezado().getByText(renglon)).toBeInTheDocument()
      expect(encabezado().getByRole('alert')).toHaveTextContent('el acceso de pago está en pausa')
    })

    it('suspendida pero con su columna: el precio sale ahí y no se repite en el encabezado', async () => {
      await deHoy(CLASSIC_PRO, { planId: 'PRO', state: 'suspended' })
      expect(precioDe('PRO')).toBe('$999/mes · + IVA · Usuarios sin tope')
      expect(encabezado().queryByText(/\$999/)).toBeNull()
    })

    it('cortesía de hoy, sin nada que pagar: el precio de la oferta, sin «Elegir» en el suyo', async () => {
      await deHoy(CORTESIA, { planId: 'PRO', ...PARA_PAGAR })
      expect(precioDe('PRO')).toBe('$799/mes · + IVA · Usuarios sin tope')
      expect(within(columna('PRO')).queryByText('Elegir')).toBeNull()
      expect(within(columna('PREMIUM')).getByRole('button', { name: 'Elegir' })).toBeEnabled()
    })
  })

  it('sin «Gestionar Suscripciones»: cancelar y tarjeta apagados', async () => {
    access.manage = false
    await deHoy(CLASSIC_PRO)
    expect(boton('Cancelar plan')).toBeDisabled()
    expect(boton('Actualizar método de pago')).toBeDisabled()
  })

  it('sin «Gestionar Métodos de Pago»: sólo la tarjeta apagada, con su aviso', async () => {
    access.cards = false
    await deHoy(CLASSIC_PRO)
    expect(boton('Cancelar plan')).toBeEnabled()
    expect(boton('Actualizar método de pago')).toBeDisabled()
    expect(screen.getByText(/Para poner o cambiar la tarjeta del plan/)).toBeInTheDocument()
  })
})
