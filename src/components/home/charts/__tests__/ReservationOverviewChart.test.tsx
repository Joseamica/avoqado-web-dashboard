/**
 * hz:117e7d39:D3 — la gráfica «Resumen de Reservaciones» de Gráficas (Home).
 * Con traducciones REALES (es/en): cada estado sale con su nombre, nunca la clave cruda; sin reservas, el aviso de siempre; y
 * sin el permiso de Reservaciones (403 del servidor), el aviso de permiso, nunca «No hay reservaciones».
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen } from '@testing-library/react'
import i18next from 'i18next'
import { cloneElement, type ReactElement, type ReactNode } from 'react'
import { I18nextProvider, initReactI18next } from 'react-i18next'
import { afterEach, describe, expect, it, vi } from 'vitest'

import enCommon from '@/locales/en/common.json'
import enHome from '@/locales/en/home.json'
import esCommon from '@/locales/es/common.json'
import esHome from '@/locales/es/home.json'

const red = vi.hoisted(() => ({ get: vi.fn() }))
vi.mock('@/api', () => ({ default: { get: red.get } }))
vi.mock('@/hooks/use-intersection-observer', async original => ({
  ...(await original<typeof import('@/hooks/use-intersection-observer')>()),
  useProgressiveLoader: () => [{ current: null }, true],
}))
vi.mock('@/components/home/sections/DashboardMetrics', () => ({ DashboardMetrics: () => null }))
// En jsdom el contenedor de recharts mide 0×0 y no dibuja nada: se le da un tamaño fijo.
vi.mock('recharts', async original => ({
  ...(await original<typeof import('recharts')>()),
  ResponsiveContainer: ({ children }: { children: ReactElement }) => cloneElement(children, { width: 600, height: 300 } as never),
}))

import { DashboardRenderer } from '@/components/home/DashboardRenderer'
import { ReservationOverviewChart } from '@/components/home/charts/ReservationOverviewChart'
import { CHART_CATALOG } from '@/config/dashboard-engine/chart-catalog'

const ESTADOS = ['PENDING', 'CONFIRMED', 'CHECKED_IN', 'COMPLETED', 'CANCELLED', 'NO_SHOW'] as const
const RECURSOS = { es: { home: esHome, common: esCommon }, en: { home: enHome, common: enCommon } }

async function idioma(lng: 'es' | 'en') {
  const i18n = i18next.createInstance()
  await i18n
    .use(initReactI18next)
    .init({ lng, resources: RECURSOS, ns: ['home', 'common'], defaultNS: 'home', interpolation: { escapeValue: false } })
  return i18n
}

function conIdioma(i18n: Awaited<ReturnType<typeof idioma>>, ui: ReactNode) {
  return render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>)
}

afterEach(() => {
  cleanup()
  red.get.mockReset()
})

describe('ReservationOverviewChart', () => {
  it.each(['es', 'en'] as const)('con los 6 estados pinta las 6 etiquetas traducidas, ninguna clave cruda (%s)', async lng => {
    const i18n = await idioma(lng)
    const byStatus = Object.fromEntries(ESTADOS.map((estado, i) => [estado, i + 1]))
    conIdioma(i18n, <ReservationOverviewChart data={{ total: 21, byStatus, byChannel: {}, noShowRate: 28.6 }} />)

    const etiquetas = (lng === 'es' ? esHome : enHome).reservationStatus as Record<string, string>
    for (const estado of ESTADOS) {
      expect(etiquetas[estado], `falta reservationStatus.${estado} en ${lng}`).toBeTruthy()
      expect(screen.getAllByText(etiquetas[estado]).length).toBeGreaterThan(0)
    }
    expect(document.body.textContent).not.toContain('reservationStatus.')
    expect(screen.getByText('21')).toBeTruthy()
  })

  it('con total 0 sale el aviso «sin reservaciones», no un 0 con la gráfica vacía', async () => {
    const i18n = await idioma('es')
    conIdioma(i18n, <ReservationOverviewChart data={{ total: 0, byStatus: {}, byChannel: {}, noShowRate: 0 }} />)

    expect(screen.getByText(esHome.emptyChart.reservations)).toBeTruthy()
    expect(screen.queryByText('0')).toBeNull()
  })

  it('sin byStatus (servidor viejo) también sale el aviso', async () => {
    const i18n = await idioma('es')
    conIdioma(i18n, <ReservationOverviewChart data={{ reservations: [], summary: { total: 3 } }} />)

    expect(screen.getByText(esHome.emptyChart.reservations)).toBeTruthy()
  })

  it('con 403 (sin permiso de Reservaciones) dice que falta el permiso, nunca «No hay reservaciones»', async () => {
    red.get.mockRejectedValue(Object.assign(new Error('Request failed with status code 403'), { response: { status: 403, data: {} } }))
    const i18n = await idioma('es')
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
    const dashboardData = {
      venueId: 'v1',
      selectedRange: { from: new Date('2026-12-01T06:00:00.000Z'), to: new Date('2026-12-03T05:59:59.999Z') },
      activeVenue: { timezone: 'America/Mexico_City' },
    } as never
    const resolvedDashboard = {
      heroKpis: [],
      rows: [{ id: 'reservas', layout: 'full' as const, items: [CHART_CATALOG.reservation_overview] }],
    }

    conIdioma(
      i18n,
      <QueryClientProvider client={client}>
        <DashboardRenderer resolvedDashboard={resolvedDashboard} dashboardData={dashboardData} />
      </QueryClientProvider>,
    )

    expect(await screen.findByText(esCommon.loadFailure.forbidden)).toBeTruthy()
    expect(red.get).toHaveBeenCalledWith('/api/v1/dashboard/venues/v1/charts/reservation-overview', expect.anything())
    expect(screen.queryByText(esHome.emptyChart.reservations)).toBeNull()
    expect(screen.queryByRole('button', { name: esCommon.retry })).toBeNull()
  })
})
