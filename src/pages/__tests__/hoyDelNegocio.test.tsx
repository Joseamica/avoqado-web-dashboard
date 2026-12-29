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

const m = vi.hoisted(() => ({ get: vi.fn(), zona: 'America/Mexico_City', dias: [] as { date: string; actual: number }[] }))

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
  useStoresRevenueVsTarget: () => ({ ...sinDatos(), data: { days: m.dias } }),
  useStoresStorePerformance: () => sinDatos(),
  useStoresStaffAttendance: () => sinDatos(),
}))
vi.mock('@/pages/playtelecom/Managers/components', () => ({
  ManagerKpiCards: () => null,
  ManagerCharts: ({ dailySales }: { dailySales: { value: number; isHighlight?: boolean }[] }) => (
    <p data-testid="resaltada">{dailySales.filter(d => d.isHighlight).map(d => d.value).join(',')}</p>
  ),
  AttendanceLog: () => null,
  PhotoEvidenceModal: () => null,
  LocationDialog: () => null,
  DepositApprovalDialog: () => null,
}))

vi.mock('@/pages/playtelecom/Supervisor/CreateStoreGoalDialog', () => ({ default: () => null }))
vi.mock('@/components/date-range-picker', () => ({ DateRangePicker: () => null }))

const abrir = (pantalla: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={['/reports/settlement/tok']}>
        <Routes>
          <Route path="/reports/settlement/:token" element={pantalla} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-30T01:00:00Z')) // 29-dic 19:00 en Ciudad de México
  m.zona = 'America/Mexico_City'
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('Expediente: «Vencido»', () => {
  // El SERVIDOR guarda el vencimiento a mediodía UTC de ese día (`staffDocument.service.ts`).
  const conVencimiento = (dia: string) =>
    m.get.mockResolvedValue({
      data: [{ id: 'd1', type: 'CONTRACT', label: null, fileName: 'contrato.pdf', expiresAt: `${dia}T12:00:00.000Z`, createdAt: '2026-01-05T18:00:00.000Z', uploadedBy: null }],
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

it('Ventas de la semana: a las 7 p. m. la barra resaltada sigue siendo la de hoy', async () => {
  m.dias = [
    { date: '2026-12-28T06:00:00.000Z', actual: 28 },
    { date: '2026-12-29T06:00:00.000Z', actual: 29 },
    { date: '2026-12-30T06:00:00.000Z', actual: 30 },
  ]
  abrir(<ManagersDashboard />)
  expect(await screen.findByTestId('resaltada')).toHaveTextContent(/^29$/)
})

it('Liquidaciones con liga: abre con los 7 días anteriores y hoy, no mañana', async () => {
  const pedir = vi.fn().mockReturnValue(new Promise(() => {}))
  vi.stubGlobal('fetch', pedir)
  abrir(<SettlementReport />)
  await waitFor(() => expect(pedir).toHaveBeenCalled())
  expect(pedir.mock.calls[0][0]).toMatch(/\/reports\/settlement\/tok\?from=2026-12-22&to=2026-12-29$/)
})
