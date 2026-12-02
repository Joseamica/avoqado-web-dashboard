// hz:117e7d39:D4 — un negocio con la zona guardada como «GMT-6» (altas viejas, no es IANA). Luxon da fechas inválidas con esa
// zona y el Inicio y Reportes › «Gráficas (Home)» tronaban al armar la llave de la consulta (`toISOString()`), antes de pedir
// nada. Sale igual que el selector de fechas y el SERVIDOR: la Ciudad de México.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getLast30Days, getLast7Days, getToday, getYesterday } from '@/utils/datetime'

const m = vi.hoisted(() => ({ rangos: [] as { from: Date; to: Date }[] }))
vi.mock('@/services/dashboard.progressive.service', () => ({
  DashboardProgressiveService: class {
    getBasicMetrics(rango: { from: Date; to: Date }) {
      m.rangos.push(rango)
      return Promise.resolve({ payments: [], reviews: [] })
    }
    getVentasDelInicio() {
      return Promise.resolve({ ventas: null })
    }
  },
}))
vi.mock('@/context/AuthContext', () => ({ useAuth: () => ({ activeVenue: { id: 'v1', timezone: 'GMT-6' } }) }))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1' }) }))
vi.mock('@/hooks/use-socket-events', () => ({ useSocketEvents: () => undefined }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k, i18n: { language: 'es' } }) }))

import { useDashboardData } from '../useDashboardData'

// 23-nov-2026 12:00 en la Ciudad de México (UTC-6): hoy empieza a las 06:00 UTC.
const AHORA = new Date('2026-11-23T18:00:00.000Z')

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AHORA)
  m.rangos = []
})
afterEach(() => vi.useRealTimers())

const valido = (r: { from: Date; to: Date }) => !Number.isNaN(r.from.getTime()) && !Number.isNaN(r.to.getTime())

describe('zona guardada como «GMT-6»', () => {
  it('🔴 los rangos del negocio salen válidos, con los días de la Ciudad de México', () => {
    expect(getToday('GMT-6').from.toISOString()).toBe('2026-11-23T06:00:00.000Z')
    expect(getYesterday('GMT-6').from.toISOString()).toBe('2026-11-22T06:00:00.000Z')
    expect(getLast7Days('GMT-6').from.toISOString()).toBe('2026-11-17T06:00:00.000Z')
    expect(getLast30Days('GMT-6').from.toISOString()).toBe('2026-10-25T06:00:00.000Z')
    expect(getToday('GMT-6')).toEqual(getToday('America/Mexico_City'))
  })

  it('🔴 useDashboardData (Inicio y «Gráficas (Home)») no truena y pide fechas válidas en cada filtro', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const envoltura = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useDashboardData(), { wrapper: envoltura })

    expect(result.current.selectedRange.from.toISOString()).toBe('2026-11-23T06:00:00.000Z')
    expect(valido(result.current.compareRange)).toBe(true)

    act(() => result.current.handleLast7Days())
    expect(result.current.selectedRange.from.toISOString()).toBe('2026-11-17T06:00:00.000Z')
    expect(valido(result.current.compareRange)).toBe(true)

    act(() => result.current.handleLast30Days())
    expect(result.current.selectedRange.from.toISOString()).toBe('2026-10-25T06:00:00.000Z')
    expect(valido(result.current.compareRange)).toBe(true)

    await vi.waitFor(() => expect(m.rangos.length).toBeGreaterThan(0))
    expect(m.rangos.every(valido)).toBe(true)
    client.clear()
  })
})
