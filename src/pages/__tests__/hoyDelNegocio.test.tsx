/**
 * hz:5c5a6715:D6 — «hoy» es el día del NEGOCIO, no el de UTC. En Ciudad de México, desde las 6 p. m. UTC ya es mañana: un documento que
 * vencía ese día salía «Vencido», la barra de hoy dejaba de resaltarse y el reporte de liquidaciones se corría un día.
 */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import ManagersDashboard from '@/pages/playtelecom/Managers/ManagersDashboard'
import SettlementReport from '@/pages/Reports/SettlementReport'
import { StaffDocuments } from '@/pages/Team/components/StaffDocuments'

const m = vi.hoisted(() => ({ get: vi.fn(), zona: 'America/Mexico_City', semana: { days: [] as { date: string; actual: number }[] } }))

vi.mock('@/api', () => ({ default: { get: m.get, post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }))
vi.mock('@/context/AuthContext', () => ({
  useAuth: () => ({ activeVenue: { id: 'v1', timezone: m.zona }, user: { role: 'OWNER' }, staffInfo: { role: 'OWNER' } }),
}))
vi.mock('@/hooks/use-current-venue', () => ({ useCurrentVenue: () => ({ venueId: 'v1', venue: { id: 'v1', timezone: m.zona } }) }))
vi.mock('@/hooks/use-access', () => ({ useAccess: () => ({ can: () => true, role: 'OWNER' }) }))
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (k: string, o?: { date?: string }) => (o?.date ? `${k} ${o.date}` : k), i18n: { language: 'es' } }),
}))

const sinDatos = () => ({ data: undefined, isError: false, isFetching: false, isPaused: false, error: null, refetch: () => undefined })
vi.mock('@/hooks/useStoresAnalysis', () => ({
  useStoresOverview: () => sinDatos(),
  useStoresStockSummary: () => sinDatos(),
  useStoresAnomalies: () => sinDatos(),
  useStoresVenues: () => sinDatos(),
  useStoresRevenueVsTarget: () => ({ ...sinDatos(), data: m.semana }),
  useStoresStorePerformance: () => sinDatos(),
  useStoresStaffAttendance: () => sinDatos(),
}))
vi.mock('@/pages/playtelecom/Managers/components', () => ({
  ManagerKpiCards: () => null,
  ManagerCharts: ({ dailySales }: { dailySales: { day: string; value: number; isHighlight?: boolean }[] }) => (
    <p data-testid="resaltada">
      {dailySales
        .filter(d => d.isHighlight)
        .map(d => `${d.day} ${d.value}`)
        .join(',')}
    </p>
  ),
  AttendanceLog: () => null,
  PhotoEvidenceModal: () => null,
  LocationDialog: () => null,
  DepositApprovalDialog: () => null,
}))

vi.mock('@/pages/playtelecom/Supervisor/CreateStoreGoalDialog', () => ({ default: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))

const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
const enPantalla = (pantalla: React.ReactNode) => (
  <QueryClientProvider client={qc}>
    <MemoryRouter initialEntries={['/reports/settlement/tok']}>
      <Routes>
        <Route path="/reports/settlement/:token" element={pantalla} />
      </Routes>
    </MemoryRouter>
  </QueryClientProvider>
)
const abrir = (pantalla: React.ReactNode) => render(enPantalla(pantalla))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T01:00:00Z')) // 29-dic 19:00 en Ciudad de México
  m.zona = 'America/Mexico_City'
})
afterEach(() => {
  cleanup()
  qc.clear()
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Expediente: «Vencido»', () => {
  // El SERVIDOR guarda el vencimiento a mediodía UTC de ese día (`staffDocument.service.ts`).
  const conVencimiento = (dia: string) =>
    m.get.mockResolvedValue({
      data: [
        {
          id: 'd1',
          type: 'CONTRACT',
          label: null,
          fileName: 'contrato.pdf',
          expiresAt: `${dia}T12:00:00.000Z`,
          createdAt: '2026-01-05T18:00:00.000Z',
          uploadedBy: null,
        },
      ],
    })

  it('el que vence hoy no sale vencido a las 7 p. m.', async () => {
    conVencimiento('2026-12-29')
    abrir(<StaffDocuments venueId="v1" staffId="s1" />)
    expect(await screen.findByText(/^documents\.expires 29 dic/)).toBeInTheDocument()
    expect(screen.queryByText(/^documents\.expired/)).toBeNull()
  })

  it('el que venció ayer sí', async () => {
    conVencimiento('2026-12-28')
    abrir(<StaffDocuments venueId="v1" staffId="s1" />)
    expect(await screen.findByText(/^documents\.expired 28 dic/)).toBeInTheDocument()
  })

  it('usa la zona de la sucursal: a las 11 p. m. de Tijuana todavía no vence', async () => {
    m.zona = 'America/Tijuana'
    vi.setSystemTime(new Date('2026-12-30T07:00:00Z')) // en Ciudad de México ya es 30
    conVencimiento('2026-12-29')
    abrir(<StaffDocuments venueId="v1" staffId="s1" />)
    expect(await screen.findByText(/^documents\.expires 29 dic/)).toBeInTheDocument()
  })
})

describe('Ventas de la semana: la barra resaltada', () => {
  const resaltada = async () => (await screen.findByTestId('resaltada')).textContent
  beforeEach(() => {
    m.semana = { days: [28, 29, 30].map(d => ({ date: `2026-12-${d}T06:00:00.000Z`, actual: d })) }
  })

  it.each(['America/Mexico_City', 'America/Tijuana', 'UTC'])(
    'a las 7 p. m. del martes es la del martes, en una computadora con hora de %s',
    async tz => {
      vi.stubEnv('TZ', tz)
      abrir(<ManagersDashboard />)
      expect(await resaltada()).toBe('Mar 29')
    },
  )

  // El SERVIDOR arma la semana en hora de Ciudad de México: el sábado a las 10:30 p. m. de Tijuana ya mandó la del domingo.
  it('una tienda de Tijuana el sábado en la noche: la del día que está contando el SERVIDOR, no ninguna', async () => {
    m.zona = 'America/Tijuana'
    vi.setSystemTime(new Date('2027-01-03T06:30:00Z'))
    m.semana = { days: [3, 4, 5].map(d => ({ date: `2027-01-0${d}T06:00:00.000Z`, actual: d })) }
    abrir(<ManagersDashboard />)
    expect(await resaltada()).toBe('Dom 3')
  })

  it('con la pestaña abierta de un día para otro se mueve, aunque las ventas no cambien', async () => {
    const { rerender } = abrir(<ManagersDashboard />)
    expect(await resaltada()).toBe('Mar 29')
    vi.setSystemTime(new Date('2026-12-30T15:00:00Z'))
    rerender(enPantalla(<ManagersDashboard />))
    expect(await resaltada()).toBe('Mie 30')
  })
})

it('Liquidaciones con liga: abre con los 7 días anteriores y hoy, no mañana', async () => {
  const pedir = vi.fn().mockReturnValue(new Promise(() => {}))
  vi.stubGlobal('fetch', pedir)
  abrir(<SettlementReport />)
  await waitFor(() => expect(pedir).toHaveBeenCalled())
  expect(pedir.mock.calls[0][0]).toMatch(/\/reports\/settlement\/tok\?from=2026-12-22&to=2026-12-29$/)
})
