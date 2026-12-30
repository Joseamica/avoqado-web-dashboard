import type { ReactNode } from 'react'
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query'
import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import i18n from '@/i18n'

const get = vi.hoisted(() => vi.fn())
vi.mock('@/api', () => ({ default: {}, publicApi: { get } }))

import { useNombreDelPlan, useNombresDelPlan, usePlanDeFuncion, usePlanOffer } from '../usePlanOffer'

const precio = { netCents: 100, grossCents: 116 }
const plan = (displayName: string) => ({ displayName, onSale: true, requiresCard: true, trialDays: 5, monthly: precio, annual: precio })
const oferta = (offerVersion: number | null, pro = 'Pro') => ({
  success: true,
  data: { offerVersion, FREE: { displayName: 'Gratis' }, PRO: plan(pro), PREMIUM: plan('Premium') },
})

const wrapper = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient()
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>
}

describe('usePlanOffer', () => {
  beforeEach(() => {
    get.mockReset()
    void i18n.changeLanguage('es')
  })

  it('200 con la v2: servidor con el nombre del editor', async () => {
    get.mockResolvedValue({ data: oferta(2, 'Plus') })
    const { result } = renderHook(() => usePlanOffer(), { wrapper })
    expect(result.current.estado).toBe('cargando')
    await waitFor(() => expect(result.current.estado).toBe('servidor'))
    expect(result.current).toMatchObject({ offerVersion: 2, PRO: { displayName: 'Plus' } })
  })

  it('200 con la v1: offerVersion null', async () => {
    get.mockResolvedValue({ data: oferta(null) })
    const { result } = renderHook(() => usePlanOffer(), { wrapper })
    await waitFor(() => expect(result.current.estado).toBe('servidor'))
    expect(result.current).toMatchObject({ offerVersion: null })
  })

  it('D1: un 200 seguido de un refetch que falla queda en sinDato (sin montos viejos)', async () => {
    get.mockResolvedValueOnce({ data: oferta(2, 'Plus') })
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => usePlanOffer(), { wrapper: w })
    await waitFor(() => expect(result.current.estado).toBe('servidor'))
    get.mockRejectedValue(new Error('Network Error'))
    await qc.refetchQueries({ queryKey: ['plan-offer'] })
    await waitFor(() => expect(result.current.estado).toBe('sinDato'), { timeout: 4000 })
  })

  it('D1: con enabled false no hay petición pública', async () => {
    renderHook(() => usePlanOffer({ enabled: false }), { wrapper })
    await new Promise(r => setTimeout(r, 30))
    expect(get).not.toHaveBeenCalled()
  })

  it.each([404, 503, 'red'])('error %s: sinDato', async codigo => {
    get.mockRejectedValue(codigo === 'red' ? new Error('Network Error') : { response: { status: codigo } })
    const { result } = renderHook(() => usePlanOffer(), { wrapper })
    await waitFor(() => expect(result.current.estado).toBe('sinDato'), { timeout: 4000 })
  })
})

describe('useNombreDelPlan', () => {
  it('v1 e inglés: «Free», no «Gratis»', async () => {
    await i18n.changeLanguage('en')
    get.mockResolvedValue({ data: oferta(null) })
    const { result } = renderHook(() => useNombreDelPlan('FREE'), { wrapper })
    await waitFor(() => expect(get).toHaveBeenCalled())
    expect(result.current).toBe('Free')
  })

  it('v2 «Plus»: el nombre del editor', async () => {
    get.mockResolvedValue({ data: oferta(2, 'Plus') })
    const { result } = renderHook(() => useNombreDelPlan('PRO'), { wrapper })
    await waitFor(() => expect(result.current).toBe('Plus'))
  })

  it('sin datos: el nombre localizado', async () => {
    await i18n.changeLanguage('es')
    get.mockImplementation(() => Promise.reject(new Error('Network Error')))
    const { result } = renderHook(() => ({ n: useNombreDelPlan('PREMIUM'), ...usePlanOffer() }), { wrapper })
    await waitFor(() => expect(result.current.estado).toBe('sinDato'), { timeout: 4000 })
    expect(result.current.n).toBe('Premium')
  })

  it('M5: un nivel desconocido cae al nombre localizado en vez de tronar (aunque haya v2)', async () => {
    get.mockResolvedValue({ data: oferta(2, 'Plus') })
    const { result } = renderHook(() => ({ oferta: usePlanOffer(), nombre: useNombresDelPlan() }), { wrapper })
    await waitFor(() => expect(result.current.oferta.estado).toBe('servidor'))
    expect(() => result.current.nombre('GRATIS')).not.toThrow()
    expect(result.current.nombre('PRO')).toBe('Plus')
  })
})

describe('listas de funciones y «¿desde qué plan?»', () => {
  beforeEach(() => get.mockReset())
  const conListas = (features: Record<'FREE' | 'PRO' | 'PREMIUM', string[]>, nombres: string[]) => {
    const base = oferta(2, 'Plus')
    return {
      success: true,
      data: {
        ...base.data,
        FREE: { ...base.data.FREE, features: features.FREE },
        PRO: { ...base.data.PRO, features: features.PRO },
        PREMIUM: { ...base.data.PREMIUM, features: features.PREMIUM },
        featureNames: Object.fromEntries(nombres.map(c => [c, { es: c, en: c, fr: c }])),
        destacadasPorGiro: { RESTAURANT: ['CFDI'] },
      },
    }
  }

  it('una respuesta sin `features` sigue validando', async () => {
    get.mockResolvedValue({ data: oferta(2) })
    const { result } = renderHook(() => usePlanOffer(), { wrapper })
    await waitFor(() => expect(result.current.estado).toBe('servidor'))
  })

  it('expone features, featureNames y destacadasPorGiro cuando el servidor los manda', async () => {
    get.mockResolvedValue({
      data: conListas({ FREE: ['RESERVATIONS'], PRO: ['RESERVATIONS'], PREMIUM: ['RESERVATIONS'] }, ['RESERVATIONS']),
    })
    const { result } = renderHook(() => usePlanOffer(), { wrapper })
    await waitFor(() => expect(result.current.estado).toBe('servidor'))
    expect(result.current).toMatchObject({
      FREE: { features: ['RESERVATIONS'] },
      featureNames: { RESERVATIONS: { es: 'RESERVATIONS' } },
      destacadasPorGiro: { RESTAURANT: ['CFDI'] },
    })
  })

  it('usePlanDeFuncion: con RESERVATIONS en Gratis dice FREE; con DEVICE_MENUS en ningún plan, null', async () => {
    get.mockResolvedValue({
      data: conListas({ FREE: ['RESERVATIONS'], PRO: ['RESERVATIONS'], PREMIUM: ['RESERVATIONS'] }, ['RESERVATIONS', 'DEVICE_MENUS']),
    })
    const { result } = renderHook(() => usePlanDeFuncion(), { wrapper })
    await waitFor(() => expect(result.current('RESERVATIONS')).toBe('FREE'))
    expect(result.current('DEVICE_MENUS')).toBeNull()
    expect(result.current('WHITE_LABEL_DASHBOARD')).toBe('ENTERPRISE')
  })

  it('usePlanDeFuncion: sin listas (cargando o servidor viejo) usa el mapa de hoy', async () => {
    get.mockResolvedValue({ data: oferta(2) })
    const { result } = renderHook(() => usePlanDeFuncion(), { wrapper })
    expect(result.current('RESERVATIONS')).toBe('PRO')
    await waitFor(() => expect(get).toHaveBeenCalled())
    await waitFor(() => expect(result.current('RESERVATIONS')).toBe('PRO'))
  })

  it('usePlanDeFuncion: si falta UNA de las tres listas, todo con el mapa de hoy (nunca una lista que falta como vacía)', async () => {
    const r = conListas({ FREE: ['RESERVATIONS'], PRO: ['RESERVATIONS'], PREMIUM: ['RESERVATIONS'] }, ['RESERVATIONS', 'CFDI'])
    delete (r.data.PRO as { features?: string[] }).features
    get.mockResolvedValue({ data: r })
    const { result } = renderHook(() => ({ planDe: usePlanDeFuncion(), oferta: usePlanOffer() }), { wrapper })
    await waitFor(() => expect(result.current.oferta.estado).toBe('servidor'))
    expect(result.current.planDe('RESERVATIONS')).toBe('PRO')
    expect(result.current.planDe('CFDI')).toBe('PREMIUM')
  })

  it('usePlanDeFuncion: la misma función entre renders mientras la oferta no cambie', async () => {
    get.mockResolvedValue({
      data: conListas({ FREE: ['RESERVATIONS'], PRO: ['RESERVATIONS'], PREMIUM: ['RESERVATIONS'] }, ['RESERVATIONS']),
    })
    const qc = new QueryClient()
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result, rerender } = renderHook(() => usePlanDeFuncion(), { wrapper: w })
    await waitFor(() => expect(result.current('RESERVATIONS')).toBe('FREE'))
    const antes = result.current
    rerender()
    expect(result.current).toBe(antes)
  })

  it('la consulta se refresca sola cada 5 min sólo con la pestaña visible', async () => {
    get.mockResolvedValue({ data: oferta(2) })
    const qc = new QueryClient()
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    renderHook(() => usePlanOffer(), { wrapper: w })
    await waitFor(() => expect(qc.getQueryCache().find({ queryKey: ['plan-offer'] })).toBeTruthy())
    const opts = qc.getQueryCache().find({ queryKey: ['plan-offer'] })!.options as any
    expect(opts.refetchInterval).toBe(5 * 60_000)
    expect(opts.refetchIntervalInBackground).toBe(false)
    expect(opts.refetchOnWindowFocus).toBe(true)
  })

  it('soloReciente (registro): con red se renueva sin parpadear; sin red, al minuto deja de dar el precio', async () => {
    vi.useFakeTimers()
    try {
      get.mockResolvedValue({ data: oferta(2) })
      const { result } = renderHook(() => ({ registro: usePlanOffer({ soloReciente: true }), panel: usePlanOffer() }), { wrapper })
      const pasan = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      await pasan(10)
      for (let i = 0; i < 18; i++) {
        expect(result.current.registro.estado).toBe('servidor')
        await pasan(10_000)
      }
      act(() => onlineManager.setOnline(false))
      await pasan(61_000)
      expect(result.current.registro.estado).toBe('sinDato')
      expect(result.current.panel.estado).toBe('servidor')
      get.mockResolvedValue({ data: oferta(3, 'Plus') })
      act(() => onlineManager.setOnline(true))
      await pasan(1_000)
      expect(result.current.registro).toMatchObject({ estado: 'servidor', PRO: { displayName: 'Plus' } })
    } finally {
      onlineManager.setOnline(true)
      vi.useRealTimers()
    }
  })
})

// Planes libres (B2-D1): la oferta abierta con la liga de un plan oculto vive en su propia llave; la global (la que leen los candados
// de todas las pantallas) nunca trae ese plan.
describe('usePlanOffer con liga', () => {
  beforeEach(() => get.mockReset())

  it('con liga consulta en ["plan-offer", liga] y no toca la llave global', async () => {
    get.mockResolvedValue({ data: oferta(2) })
    const qc = new QueryClient()
    const conCliente = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => usePlanOffer({ liga: 'tok_abc' }), { wrapper: conCliente })
    await waitFor(() => expect(result.current.estado).toBe('servidor'))
    expect(get).toHaveBeenCalledWith('/api/v1/public/plan-offer', { params: { liga: 'tok_abc' } })
    expect(qc.getQueryData(['plan-offer', 'tok_abc'])).toBeTruthy()
    expect(qc.getQueryData(['plan-offer'])).toBeUndefined()
  })

  it('liga null o ausente: la llave global de siempre', async () => {
    get.mockResolvedValue({ data: oferta(2) })
    const qc = new QueryClient()
    const conCliente = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    const { result } = renderHook(() => usePlanOffer({ liga: null }), { wrapper: conCliente })
    await waitFor(() => expect(result.current.estado).toBe('servidor'))
    expect(get).toHaveBeenCalledWith('/api/v1/public/plan-offer')
    expect(qc.getQueryData(['plan-offer'])).toBeTruthy()
  })
})
