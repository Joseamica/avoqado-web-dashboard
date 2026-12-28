// src/pages/Settings/Billing/plan/__tests__/usePlanOperations.test.tsx
import type { ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPlanCheckoutSession, downgradeVenueToFree, getBillingPortalUrl } from '@/services/features.service'
import { hybridBilling } from '@/services/hybridBilling.service'
import { saveHybridAttempt } from '@/lib/hybridIntent'
import { serverCode, serverMessage, usePlanOperations } from '../usePlanOperations'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, params: Record<string, unknown> = {}) => [key, ...Object.entries(params).map(([k, v]) => `${k}=${v}`)].join('|'),
  }),
}))
const toast = vi.fn()
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }))
vi.mock('@/lib/hybridIntent', () => ({ saveHybridAttempt: vi.fn() }))
vi.mock('@/utils/datetime', () => ({ useVenueDateTime: () => ({ formatDate: (value: string) => value.slice(0, 10) }) }))
vi.mock('@/services/features.service', () => ({
  createPlanCheckoutSession: vi.fn(),
  downgradeVenueToFree: vi.fn(),
  getDowngradePreview: vi.fn(),
  reactivateVenuePlan: vi.fn(),
  getBillingPortalUrl: vi.fn(),
  applyRetentionOffer: vi.fn(),
}))
vi.mock('@/services/hybridBilling.service', () => ({ hybridBilling: { quote: vi.fn(), cancelContract: vi.fn() } }))

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>{children}</QueryClientProvider>
)
const body = { lines: [{ publicationId: 'pub_1', selectedFeatureCodes: [] }], replaceSubscriptionIds: [], dropFeatureCodes: [] }

beforeEach(() => {
  toast.mockReset()
})

describe('usePlanOperations', () => {
  it('saves the attempt BEFORE opening the checkout, so a lost answer never charges twice', async () => {
    const order: string[] = []
    vi.mocked(hybridBilling.quote).mockResolvedValue({ id: 'quote_1' } as never)
    vi.mocked(saveHybridAttempt).mockImplementation(() => void order.push('saved'))
    const open = vi.fn(() => void order.push('open'))
    const { result } = renderHook(() => usePlanOperations('venue', open), { wrapper })
    await act(() => result.current.hybridQuote.mutateAsync(body))
    expect(order).toEqual(['saved', 'open'])
    expect(saveHybridAttempt).toHaveBeenCalledWith('venue', { id: 'quote_1', clientKey: expect.any(String) })
  })

  it('the downgrade carries the reason; a refusal toasts the server message', async () => {
    vi.mocked(downgradeVenueToFree).mockResolvedValue({} as never)
    const { result } = renderHook(() => usePlanOperations('venue', vi.fn()), { wrapper })
    await act(() => result.current.downgrade.mutateAsync({ keep: ['sv-owner'], input: { reason: 'UNUSED' } }))
    expect(downgradeVenueToFree).toHaveBeenCalledWith('venue', ['sv-owner'], { reason: 'UNUSED' })
    vi.mocked(downgradeVenueToFree).mockRejectedValue({ response: { data: { message: 'El propietario debe conservar su acceso.' } } })
    await act(() => result.current.downgrade.mutateAsync({ keep: [], input: {} }).catch(() => undefined))
    expect(toast).toHaveBeenLastCalledWith({ title: 'El propietario debe conservar su acceso.', variant: 'destructive' })
  })

  it('the contract cancellation carries the reason and the observed revision', async () => {
    vi.mocked(hybridBilling.cancelContract).mockResolvedValue({} as never)
    const { result } = renderHook(() => usePlanOperations('venue', vi.fn()), { wrapper })
    await act(() => result.current.cancelContract.mutateAsync({ contractId: 'hc_1', revision: 3, input: { reason: 'TEMPORARY' } }))
    expect(hybridBilling.cancelContract).toHaveBeenCalledWith('venue', 'hc_1', 3, { reason: 'TEMPORARY' })
  })

  it('hz:126035cb:D19: cancelar una renovación sin cobrar dice cómo quedó: ya no se cobra, o el banco sí la había cobrado', async () => {
    const { result } = renderHook(() => usePlanOperations('venue', vi.fn()), { wrapper })
    const cancela = (unpaidName?: string) =>
      act(() => result.current.cancelContract.mutateAsync({ contractId: 'hc_1', revision: 3, input: {}, unpaidName }))
    const enUnMes = new Date(Date.now() + 30 * 86_400_000).toISOString()
    vi.mocked(hybridBilling.cancelContract).mockResolvedValue({ cancelAt: new Date().toISOString() })
    await cancela('Pro')
    expect(toast).toHaveBeenLastCalledWith({ title: 'plan.downgrade.owesToast' })
    vi.mocked(hybridBilling.cancelContract).mockResolvedValue({ cancelAt: enUnMes })
    await cancela('Pro')
    expect(toast).toHaveBeenLastCalledWith({ title: `hybrid.unpaidWasPaid|names=Pro|date=${enUnMes.slice(0, 10)}` })
    // Con su mes pagado, el aviso de siempre.
    await cancela()
    expect(toast).toHaveBeenLastCalledWith({ title: 'plan.page.contractCancelled' })
  })

  it('the classic checkout fails when the server returns no url, instead of navigating to "undefined"', async () => {
    vi.mocked(createPlanCheckoutSession).mockResolvedValue(undefined as never)
    const { result } = renderHook(() => usePlanOperations('venue', vi.fn()), { wrapper })
    let failure: unknown
    await act(() => result.current.classicCheckout.mutateAsync({ tier: 'PRO', interval: 'monthly' }).catch(value => void (failure = value)))
    expect(createPlanCheckoutSession).toHaveBeenCalledWith('venue', 'PRO', 'monthly')
    expect(failure).toBeInstanceOf(Error)
  })

  it('classicCheckout manda quoteToken y acceptanceId cuando vienen; sin ellos, createPlanCheckoutSession(venueId, tier, interval) como hoy', async () => {
    vi.mocked(createPlanCheckoutSession).mockResolvedValue('#stripe')
    const { result } = renderHook(() => usePlanOperations('venue', vi.fn()), { wrapper })
    await act(() => result.current.classicCheckout.mutateAsync({ tier: 'PRO', interval: 'annual' }))
    expect(createPlanCheckoutSession).toHaveBeenLastCalledWith('venue', 'PRO', 'annual')
    await act(() => result.current.classicCheckout.mutateAsync({ tier: 'PRO', interval: 'monthly', quoteToken: 'tok_v2' }))
    expect(createPlanCheckoutSession).toHaveBeenLastCalledWith('venue', 'PRO', 'monthly', { quoteToken: 'tok_v2' })
    await act(() => result.current.classicCheckout.mutateAsync({ tier: 'PREMIUM', interval: 'annual', acceptanceId: 'cacc1' }))
    expect(createPlanCheckoutSession).toHaveBeenLastCalledWith('venue', 'PREMIUM', 'annual', { acceptanceId: 'cacc1' })
    const FIN = '2026-12-10T17:00:00.000Z'
    await act(() =>
      result.current.classicCheckout.mutateAsync({ tier: 'PRO', interval: 'monthly', primerCobroAnunciado: FIN, quoteToken: 'tok_d' }),
    )
    expect(createPlanCheckoutSession).toHaveBeenLastCalledWith('venue', 'PRO', 'monthly', {
      primerCobroAnunciado: FIN,
      quoteToken: 'tok_d',
    })
  })

  it('«Poner mi tarjeta» abre el portal en el flujo de la tarjeta y vuelve a esta página con ?portal=tarjeta; «Actualizar método de pago» sigue con la llamada de hoy', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', {
      ...window.location,
      origin: 'https://dashboard.example.com',
      pathname: '/venues/v/settings/billing/subscriptions',
      search: '?x=1',
      href: 'https://dashboard.example.com/venues/v/settings/billing/subscriptions?x=1',
      assign,
    })
    try {
      vi.mocked(getBillingPortalUrl).mockResolvedValue({ url: 'https://billing.stripe.example/p/1' } as never)
      const { result } = renderHook(() => usePlanOperations('venue', vi.fn()), { wrapper })
      await act(() => result.current.cardPortal.mutateAsync())
      expect(getBillingPortalUrl).toHaveBeenLastCalledWith('venue', {
        flujo: 'PONER_TARJETA',
        returnUrl: 'https://dashboard.example.com/venues/v/settings/billing/subscriptions?portal=tarjeta',
      })
      expect(assign).toHaveBeenCalledWith('https://billing.stripe.example/p/1')
      await act(() => result.current.portal.mutateAsync())
      expect(getBillingPortalUrl).toHaveBeenLastCalledWith('venue')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reads the code and the message of a server refusal', () => {
    expect(serverCode({ response: { data: { code: 'PLAN_ABSORBE_SUELTA' } } })).toBe('PLAN_ABSORBE_SUELTA')
    expect(serverMessage({}, 'respaldo')).toBe('respaldo')
  })

  it("a server failure (5xx) shows our message, never the server's internal one in English", () => {
    const failure = (status: number, message: string) => ({ response: { status, data: { message } } })
    expect(serverMessage(failure(500, 'Feature PLAN_PRO not found or inactive'), 'respaldo')).toBe('respaldo')
    expect(serverMessage(failure(409, 'La oferta cambió o terminó.'), 'respaldo')).toBe('La oferta cambió o terminó.')
  })

  it('B2: los 503 que el SERVIDOR escribe para el dueño (PORTAL_NOT_CONFIGURED, PLAN_NOT_CONFIGURED) se enseñan tal cual; los demás 5xx no', () => {
    const failure = (code: string, message: string) => ({ response: { status: 503, data: { code, message } } })
    const portal = 'No pudimos abrir la página para poner tu tarjeta. Intenta en unos minutos.'
    expect(serverMessage(failure('PORTAL_NOT_CONFIGURED', portal), 'respaldo')).toBe(portal)
    const oferta = 'No pudimos activar tu plan por un problema nuestro de configuración. No se te cobró nada. Escríbenos y lo resolvemos.'
    expect(serverMessage(failure('PLAN_NOT_CONFIGURED', oferta), 'respaldo')).toBe(oferta)
    expect(serverMessage(failure('INTERNAL', 'Stripe exploded'), 'respaldo')).toBe('respaldo')
    const duda = 'No pudimos confirmar si se guardó.' // lo averiguó el panel (hz:dffff673:D9)
    expect(serverMessage(failure('GUARDADO_POR_CONFIRMAR', duda), 'respaldo')).toBe(duda)
  })

  it('a billing portal that answers without a link says so instead of doing nothing', async () => {
    vi.mocked(getBillingPortalUrl).mockResolvedValue({ url: '' } as never)
    const { result } = renderHook(() => usePlanOperations('venue', vi.fn()), { wrapper })
    await act(() => result.current.portal.mutateAsync().catch(() => undefined))
    expect(toast).toHaveBeenLastCalledWith({ title: 'currentPlan.toast.error', variant: 'destructive' })
  })
})
