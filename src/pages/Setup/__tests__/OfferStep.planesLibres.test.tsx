/**
 * Planes libres D2: «Elige tu plan» del alta con los planes nuevos de la v2 que cobra (Codex D2 plan r1 y r2).
 *
 * 🔴 Lo que fija este archivo:
 *  - sin el interruptor del SERVIDOR (`planesLibresListos`), el alta de hoy: ni tarjetas nuevas ni comparación nueva (r1 #6);
 *  - con él, un plan con prueba sin tarjeta abre «Empezar mi prueba gratis» y uno con tarjeta abre la compra, con la liga sólo para su plan;
 *  - pagada la compra, el alta se cierra con ESA compra; y una compra ya pagada (otro aparato) cierra el alta al volver, UNA vez (r2 #1);
 *  - una oferta de otra versión que la del progreso no enseña nada nuevo: relee una vez y, si sigue, «Reintentar» (r1 #7, r2 #4);
 *  - la liga que ya no abre nada lo dice (r1 #8).
 */
import { ConQueryClient } from '@/test/conQueryClient'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { OfertaDePlanes } from '@/hooks/usePlanOffer'
import type { PlanPublico } from '@/services/planOffer.service'

const startLocalTrial = vi.fn()
vi.mock('@/services/setup.service', () => ({
  setupService: {
    activatePlan: vi.fn(),
    saveStep: vi.fn(),
    planSetupIntent: vi.fn().mockResolvedValue({ data: { data: { clientSecret: 'seti_secret' } } }),
    tarjetaDeLaPrueba: vi.fn().mockResolvedValue({ tarjeta: null }),
    retomarPago: vi.fn().mockResolvedValue({ estado: 'NADA' }),
    getProgress: vi.fn(),
    completeSetup: vi.fn(),
    acceptTerms: vi.fn(),
    attachLaunchCampaign: vi.fn(),
    startLocalTrial: (...a: unknown[]) => startLocalTrial(...a),
  },
}))
vi.mock('@/lib/gtag', () => ({ trackPurchase: vi.fn(), trackSignup: vi.fn() }))
vi.mock('@/lib/posthog', () => ({ track: vi.fn() }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('@/services/hybridBilling.service', () => ({ getPublicBasicPlan: vi.fn().mockResolvedValue(null) }))
vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('@stripe/stripe-js', () => ({ loadStripe: () => Promise.resolve({}) }))
vi.mock('@stripe/react-stripe-js', () => ({
  Elements: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  PaymentElement: () => <div data-testid="payment-element" />,
  useStripe: () => ({}),
  useElements: () => ({}),
}))
vi.mock('react-i18next', () => import('./traduccionesDePrueba'))
vi.mock('@/lib/plazoDeLaLanding', () => ({ leerPlazoDeLaLanding: () => 'monthly' }))

const liga = vi.hoisted(() => ({ valor: null as string | null }))
vi.mock('@/lib/ligaDelPlan', () => ({ leerLigaDelPlan: () => liga.valor, olvidarLigaDelPlan: vi.fn() }))

const ofertas = vi.hoisted(() => ({ global: { estado: 'cargando' } as unknown, conLiga: { estado: 'cargando' } as unknown }))
vi.mock('@/hooks/usePlanOffer', async () => {
  const f = await import('@/hooks/__tests__/planOfferFixtures')
  return f.moduloDelHookConOferta(((o?: { liga?: string | null }) => (o?.liga ? ofertas.conLiga : ofertas.global)) as () => OfertaDePlanes)
})

// La compra y su seguimiento tienen sus propias pruebas: aquí sólo qué se les pasa y qué hace el alta con lo que devuelven.
const compra = vi.hoisted(() => ({ props: null as null | Record<string, any> }))
vi.mock('@/pages/Settings/Billing/plan/ComprarPlan', () => ({
  ComprarPlan: (props: Record<string, any>) => {
    compra.props = props
    return props.plan ? <div data-testid="comprar-plan">{props.plan.planName}</div> : null
  },
}))
vi.mock('@/pages/Settings/Billing/plan/seguimientoDeCompra', () => ({
  CompraAbiertaDeTuPlan: ({ venueId }: { venueId: string }) => <div data-testid="compra-abierta">{venueId}</div>,
}))

// La comparación tiene sus propias pruebas: aquí sólo qué columnas le llegan.
const comparacion = vi.hoisted(() => ({ planes: 'sin-pintar' as unknown }))
vi.mock('@/components/billing/PlanComparison', () => ({
  PlanComparison: (props: { planes?: unknown }) => {
    comparacion.planes = props.planes
    return null
  },
}))

import { OfferStep } from '../steps/OfferStep'
import type { PlanQuote } from '../launchOffer.types'

const precio = { netCents: 49900, grossCents: 57884 }
const plan = (o: Partial<PlanPublico> & Pick<PlanPublico, 'id' | 'displayName' | 'rango'>): PlanPublico => ({
  features: ['CFDI'],
  usuarios: 3,
  monthly: precio,
  annual: precio,
  requiresCard: false,
  trialDays: 30,
  ...o,
})
const BASICO = plan({ id: 'BASICO_2', displayName: 'Básico', rango: 1 })
const DIARIO = plan({ id: 'DIARIO', displayName: 'Diario', rango: 4, requiresCard: true, trialDays: 0, usuarios: null })
const OCULTO = plan({ id: 'OCULTO', displayName: 'Socio', rango: 2 })
const PRO = plan({ id: 'PRO', displayName: 'Pro', rango: 2, requiresCard: true, trialDays: 14 })
const PREMIUM = plan({ id: 'PREMIUM', displayName: 'Premium', rango: 3, requiresCard: true, trialDays: 0 })

const ofertaV = (offerVersion: number, planes: PlanPublico[]) =>
  ({
    estado: 'servidor',
    offerVersion,
    FREE: { displayName: 'Gratis' },
    PRO: { displayName: 'Pro', onSale: true, requiresCard: true, trialDays: 14, monthly: precio, annual: precio },
    PREMIUM: { displayName: 'Premium', onSale: true, requiresCard: true, trialDays: 0, monthly: precio, annual: precio },
    planes,
  }) as OfertaDePlanes

const opcion = { quoteToken: 'tok', precioCents: 92684, netCents: 79900, firstChargeCents: 0, trialEndsAt: '2026-12-15T18:00:00.000Z' }
const QUOTE: PlanQuote = {
  currency: 'MXN',
  ivaIncluded: true,
  trialDays: 14,
  tiers: {
    PRO: { monthlyCents: 92684, annualCents: 926840, intro: null },
    PREMIUM: { monthlyCents: 197084, annualCents: 1970840, intro: null },
  },
  oferta: {
    versionNumber: 2,
    free: { displayName: 'Gratis' },
    planes: {
      PRO: { displayName: 'Pro', onSale: true, requiresCard: true, trialDays: 14, monthly: opcion, annual: opcion },
      PREMIUM: { displayName: 'Premium', onSale: true, requiresCard: true, trialDays: 0, monthly: opcion, annual: opcion },
    },
  },
} as PlanQuote

const onRefreshProgress = vi.fn()
const onFreePlan = vi.fn()

function pintar(props: Partial<React.ComponentProps<typeof OfferStep>> = {}) {
  return render(
    <OfferStep
      organizationId="org_1"
      venueId="venue_1"
      launchOffer={null}
      planQuote={QUOTE}
      onActivated={vi.fn()}
      onFinish={vi.fn()}
      onRefreshProgress={onRefreshProgress}
      onFreePlan={onFreePlan}
      planesLibresListos
      {...props}
    />,
    { wrapper: ConQueryClient },
  )
}
const tarjeta = (id: string) => document.querySelector<HTMLElement>(`[data-plan="${id}"]`)

beforeEach(() => {
  liga.valor = null
  ofertas.global = ofertaV(2, [BASICO, PRO, PREMIUM, DIARIO])
  ofertas.conLiga = { estado: 'cargando' }
  compra.props = null
  comparacion.planes = 'sin-pintar'
  startLocalTrial.mockReset().mockResolvedValue({ yaExistia: false, prueba: {} })
  onRefreshProgress.mockReset().mockResolvedValue(undefined)
  onFreePlan.mockReset().mockResolvedValue(true)
})

describe('planes libres D2: «Elige tu plan» con los planes nuevos', () => {
  it('🔴 r1 #6: sin el interruptor del SERVIDOR, el alta de hoy (ni Básico ni Diario)', () => {
    pintar({ planesLibresListos: false })
    expect(tarjeta('PRO')).not.toBeNull()
    expect(tarjeta('BASICO_2')).toBeNull()
    expect(tarjeta('DIARIO')).toBeNull()
  })

  it('con el interruptor, las tarjetas nuevas en el orden de la oferta', () => {
    pintar()
    const orden = [...document.querySelectorAll<HTMLElement>('article[data-plan]')].map(a => a.dataset.plan)
    expect(orden).toEqual(['BASICO_2', 'PRO', 'PREMIUM', 'DIARIO'])
    // El subtítulo, en el mismo orden que las tarjetas (recorrido temprano de D2).
    expect(
      screen.getByText('Básico: 30 días gratis, sin tarjeta · Pro: 14 días gratis · Premium: pagas hoy · Diario: pagas hoy'),
    ).toBeInTheDocument()
  })

  it('🔴 un plan con prueba sin tarjeta abre «Empezar mi prueba gratis»; al quedar, relee el progreso (el SERVIDOR ya cerró el alta)', async () => {
    const user = userEvent.setup()
    pintar()
    await user.click(within(tarjeta('BASICO_2')!).getByRole('button', { name: 'Elegir Básico' }))
    const ventana = await screen.findByRole('dialog')
    expect(within(ventana).getByText('Empieza tu prueba de Básico')).toBeInTheDocument()
    await user.click(within(ventana).getByRole('button', { name: 'Empezar mi prueba gratis' }))
    await waitFor(() => expect(onRefreshProgress).toHaveBeenCalled())
    expect(startLocalTrial).toHaveBeenCalledWith('org_1', expect.objectContaining({ planId: 'BASICO_2' }))
    expect(startLocalTrial.mock.calls[0][1]).not.toHaveProperty('ligaToken')
  })

  it('🔴 un plan con tarjeta abre la compra; pagada, el alta se cierra con ESA compra', async () => {
    const user = userEvent.setup()
    pintar()
    await user.click(within(tarjeta('DIARIO')!).getByRole('button', { name: 'Elegir Diario' }))
    expect(await screen.findByTestId('comprar-plan')).toHaveTextContent('Diario')
    expect(compra.props).toMatchObject({ venueId: 'venue_1', plan: { planId: 'DIARIO', planName: 'Diario', intervalo: 'MONTHLY' } })
    expect(compra.props!.ligaToken).toBeUndefined()
    await compra.props!.onPagada('compra_9')
    expect(onFreePlan).toHaveBeenCalledWith(expect.objectContaining({ tier: 'FREE', hybridPurchaseId: 'compra_9' }))
  })

  it('🔴 la liga sólo viaja con el plan que abrió, que lleva «Para ti» y es la primera tarjeta', async () => {
    const user = userEvent.setup()
    liga.valor = 'liga_123456'
    ofertas.conLiga = ofertaV(2, [BASICO, OCULTO, PRO, PREMIUM])
    pintar()
    expect(within(tarjeta('OCULTO')!).getByText('Para ti')).toBeInTheDocument()
    expect(document.querySelector('article[data-plan]')).toBe(tarjeta('OCULTO'))
    await user.click(within(tarjeta('OCULTO')!).getByRole('button', { name: 'Elegir Socio' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Empezar mi prueba gratis' }))
    await waitFor(() => expect(startLocalTrial).toHaveBeenCalledTimes(1))
    expect(startLocalTrial.mock.calls[0][1]).toMatchObject({ planId: 'OCULTO', ligaToken: 'liga_123456' })
  })

  it.each([
    ['en otro aparato (nada en el navegador), la guardada con la cuenta', null, 'liga_de_la_cuenta'],
    ['si este navegador abrió otra después, manda la suya', 'liga_abierta_despues', 'liga_abierta_despues'],
  ])('🔴 %s', async (_caso, enElNavegador, laQueVale) => {
    const user = userEvent.setup()
    liga.valor = enElNavegador
    ofertas.conLiga = ofertaV(2, [BASICO, OCULTO, PRO, PREMIUM])
    pintar({ data: { ligaDelPlan: 'liga_de_la_cuenta' } })
    expect(within(tarjeta('OCULTO')!).getByText('Para ti')).toBeInTheDocument()
    await user.click(within(tarjeta('OCULTO')!).getByRole('button', { name: 'Elegir Socio' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Empezar mi prueba gratis' }))
    await waitFor(() => expect(startLocalTrial).toHaveBeenCalledTimes(1))
    expect(startLocalTrial.mock.calls[0][1]).toMatchObject({ planId: 'OCULTO', ligaToken: laQueVale })
  })

  it('r1 #8: la liga que ya no abre nada lo dice', () => {
    liga.valor = 'liga_muerta_123'
    ofertas.conLiga = ofertaV(2, [BASICO, PRO, PREMIUM])
    pintar()
    expect(screen.getByTestId('liga-muerta')).toHaveTextContent(
      'Esta liga ya no abre un plan especial. Estos son los planes que puedes elegir.',
    )
  })

  it('🔴 r2 #1: una compra del alta ya pagada (otro aparato) cierra el alta al volver, UNA vez', async () => {
    const { rerender } = pintar({ compraDelAlta: { id: 'compra_7', status: 'COMPLETED' } })
    await waitFor(() => expect(onFreePlan).toHaveBeenCalledTimes(1))
    expect(onFreePlan).toHaveBeenCalledWith(expect.objectContaining({ tier: 'FREE', hybridPurchaseId: 'compra_7' }))
    rerender(
      <OfferStep
        organizationId="org_1"
        venueId="venue_1"
        launchOffer={null}
        planQuote={QUOTE}
        onActivated={vi.fn()}
        onFinish={vi.fn()}
        onRefreshProgress={onRefreshProgress}
        onFreePlan={onFreePlan}
        planesLibresListos
        compraDelAlta={{ id: 'compra_7', status: 'COMPLETED' }}
      />,
    )
    expect(onFreePlan).toHaveBeenCalledTimes(1)
  })

  it('una compra del alta abierta se retoma con su seguimiento', () => {
    pintar({ compraDelAlta: { id: 'compra_8', status: 'PAYMENT_PENDING' } })
    expect(screen.getByTestId('compra-abierta')).toHaveTextContent('venue_1')
    expect(onFreePlan).not.toHaveBeenCalled()
  })

  it('🔴 r1 #7 / r2 #4: una oferta de otra versión no enseña nada nuevo; relee una vez y, si sigue, «Reintentar»', async () => {
    ofertas.global = ofertaV(3, [BASICO, PRO, PREMIUM])
    pintar()
    expect(tarjeta('BASICO_2')).toBeNull()
    await waitFor(() => expect(onRefreshProgress).toHaveBeenCalledTimes(1))
    const reintentar = await screen.findByRole('button', { name: 'Reintentar' })
    expect(onRefreshProgress).toHaveBeenCalledTimes(1)
    await userEvent.click(reintentar)
    await waitFor(() => expect(onRefreshProgress).toHaveBeenCalledTimes(2))
  })

  // Codex D2 código r1 #5: la liga se queda con el plan elegido aunque después falle una lectura de la oferta.
  it('🔴 elegido el plan de la liga, una lectura fallida no le quita la liga a la ventana abierta', async () => {
    const user = userEvent.setup()
    liga.valor = 'liga_123456'
    ofertas.conLiga = ofertaV(2, [BASICO, OCULTO, PRO, PREMIUM])
    const { rerender } = pintar()
    await user.click(within(tarjeta('OCULTO')!).getByRole('button', { name: 'Elegir Socio' }))
    const ventana = await screen.findByRole('dialog')
    ofertas.conLiga = { estado: 'sinDato' }
    ofertas.global = { estado: 'sinDato' }
    rerender(
      <OfferStep
        organizationId="org_1"
        venueId="venue_1"
        launchOffer={null}
        planQuote={QUOTE}
        onActivated={vi.fn()}
        onFinish={vi.fn()}
        onRefreshProgress={onRefreshProgress}
        onFreePlan={onFreePlan}
        planesLibresListos
      />,
    )
    await user.click(within(ventana).getByRole('button', { name: 'Empezar mi prueba gratis' }))
    await waitFor(() => expect(startLocalTrial).toHaveBeenCalledTimes(1))
    expect(startLocalTrial.mock.calls[0][1]).toMatchObject({ planId: 'OCULTO', ligaToken: 'liga_123456' })
  })

  it('🔴 la oferta que no se pudo leer lo dice con «Reintentar» (no enseña Pro y Premium como si fueran todos)', async () => {
    ofertas.global = { estado: 'sinDato' }
    pintar()
    expect(screen.getByText('No pudimos cargar los planes.')).toBeInTheDocument()
    expect(tarjeta('PRO')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Comparar todo lo que incluye cada plan' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    await waitFor(() => expect(onRefreshProgress).toHaveBeenCalledTimes(1))
  })

  // Codex D2 código r1 #6: con la v2 leída mandan sus columnas; sin ningún plan de pago no hay nada que comparar.
  it('🔴 «Comparar» lleva las columnas de la v2 y, sin planes de pago, no se ofrece', async () => {
    pintar()
    await userEvent.click(screen.getByRole('button', { name: 'Comparar todo lo que incluye cada plan' }))
    expect((comparacion.planes as { id: string }[]).map(p => p.id)).toEqual(['BASICO_2', 'PRO', 'PREMIUM', 'DIARIO'])
  })

  it('sin ningún plan de pago en la v2, «Comparar» no se ofrece', () => {
    ofertas.global = ofertaV(2, [])
    pintar()
    expect(screen.queryByRole('button', { name: 'Comparar todo lo que incluye cada plan' })).toBeNull()
  })

  // Codex D2 código r2 #5: con «Comparar» abierta, una lectura que falla la cierra (no vuelve a Pro y Premium); mientras carga, no se ofrece.
  it('🔴 «Comparar» abierta se cierra si la oferta deja de poderse leer, y mientras carga no se ofrece', async () => {
    const { rerender } = pintar()
    await userEvent.click(screen.getByRole('button', { name: 'Comparar todo lo que incluye cada plan' }))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    ofertas.global = { estado: 'sinDato' }
    rerender(
      <OfferStep
        organizationId="org_1"
        venueId="venue_1"
        launchOffer={null}
        planQuote={QUOTE}
        onActivated={vi.fn()}
        onFinish={vi.fn()}
        onRefreshProgress={onRefreshProgress}
        onFreePlan={onFreePlan}
        planesLibresListos
      />,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(comparacion.planes).not.toBeUndefined()
  })

  it('mientras la oferta llega, «Cargando planes…» y sin «Comparar»', () => {
    ofertas.global = { estado: 'cargando' }
    pintar()
    expect(screen.getByText('Cargando planes…')).toBeInTheDocument()
    expect(tarjeta('PRO')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Comparar todo lo que incluye cada plan' })).toBeNull()
  })
})
